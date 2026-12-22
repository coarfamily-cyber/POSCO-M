// 지수 대시보드 뒷단 자동 토큰 연결 (2026-12-11)
//   · 화면 로그인(login-gate.js)은 그대로 두고, 로그인에 성공하면 이 API 가 Firebase Custom Token 을
//     발급해 firebase.auth().signInWithCustomToken 으로 뒷단 인증을 맞춘다.
//   · DB 규칙을 잠근 뒤에도 작업자 가입 신청(worker_enroll)·승인 확인(worker_status)이 이 경로로 이어진다.
//   · 서비스 계정 키는 Vercel 환경변수 FIREBASE_SERVICE_ACCOUNT_JSON 에만 둔다(저장소 커밋 금지).
//
// 요청(mode)
//   admin         { id, pw }                     관리자·개발자 로그인 확인 — 비밀번호는 환경변수에만 있다
//                                                (JISU_ADMIN_ID·JISU_ADMIN_PW · JISU_DEV_ID·JISU_DEV_PW)
//                                                화면 코드에는 평문 비밀번호가 없다(2026-12-11 "서버에 숨겨").
//   worker        { workerId }                   승인된 작업자 → 역할 worker · 구역 zone 클레임
//   worker_enroll { workerId, name, zone, photo, device }   구역 QR 가입 신청(승인 대기로 기록)
//   worker_status { workerId, device }           가입·승인 상태 조회
const crypto = require('crypto');
const { createCustomToken, dbGet, dbPut, verifyQr, ZONES, httpErr } = require('../lib/jisu-auth');

/* 평문 폴백 금지 — 환경변수가 비어 있으면 그 계정은 로그인되지 않는다(공개 저장소에 비밀번호를 두지 않는다) */
const ADMIN_ID = String(process.env.JISU_ADMIN_ID || '');
const ADMIN_PW = String(process.env.JISU_ADMIN_PW || '');
const DEV_ID = String(process.env.JISU_DEV_ID || '');
const DEV_PW = String(process.env.JISU_DEV_PW || '');

const WORKER_ID_RE = /^[A-Za-z0-9_-]{2,80}$/;
const AUTH_USERS = 'jisu/auth_users';
const MAX_PHOTO = 120000;          /* 160×160 JPEG(약 8KB) — 여유 있게 120KB 까지 */

/* 길이가 달라도 같은 시간이 걸리는 비교(비밀번호 추측 시간 차이를 없앤다)
   · 문자열이 아니거나 빈 값이면 무조건 false — '' 끼리 같다고 통과하지 않게 한다. */
function sameText(a, b) {
  if (typeof a !== 'string' || typeof b !== 'string') return false;
  if (!a.length || !b.length) return false;
  const x = Buffer.from(a, 'utf8');
  const y = Buffer.from(b, 'utf8');
  if (x.length !== y.length) return false;
  try { return crypto.timingSafeEqual(x, y); } catch (_) { return false; }
}

/* 관리자·개발자 확인 — 환경변수로만 비교한다. 환경변수가 비어 있으면 그 계정은 막힌다.
   반환: 'admin' | 'dev' | '' */
function checkAdmin(id, pw) {
  const i = String(id == null ? '' : id).trim();
  const p = String(pw == null ? '' : pw);
  if (!i || typeof pw !== 'string' || !p) return '';
  if (ADMIN_ID && ADMIN_PW && i.toUpperCase() === ADMIN_ID.toUpperCase() && sameText(p, ADMIN_PW)) return 'admin';
  if (DEV_ID && DEV_PW && i === DEV_ID && sameText(p, DEV_PW)) return 'dev';
  return '';
}

function cleanWorkerId(v) {
  const id = String(v == null ? '' : v).trim();
  if (!WORKER_ID_RE.test(id)) throw httpErr(400, 'bad_worker_id');
  return id;
}

function workerView(u) {
  if (!u || typeof u !== 'object') return null;
  const approved = u.approved === true || u.status === 'approved';
  return {
    name: String(u.name || '').slice(0, 20),
    zone: String(u.zone || ''),
    status: approved ? 'approved' : (u.status === 'pending' ? 'pending' : String(u.status || 'pending')),
    approved: approved,
    at: Number(u.at) || 0,
    approvedAt: Number(u.approvedAt) || 0,
    device: String(u.device || ''),
    crew: /^[1-4]조$/.test(String(u.crew || '')) ? String(u.crew) : ''
  };
}

async function session(body) {
  /* 서비스 계정 키가 없으면 아무것도 발급하지 않는다 — 화면 로그인은 예전 그대로 동작한다(503) */
  if (!process.env.FIREBASE_SERVICE_ACCOUNT_JSON) throw httpErr(503, 'service_account_not_configured');

  const mode = String(body.mode || '');
  const device = String(body.device || '').slice(0, 60);

  if (mode === 'admin' || mode === 'dev') {
    const id = String(body.id == null ? '' : body.id).trim();
    /* 어느 계정으로 통과했는지는 서버가 정한다 — 화면은 mode:'admin' 하나만 보내면 된다 */
    const kind = checkAdmin(id, body.pw);
    if (!kind) throw httpErr(401, 'invalid_credentials');
    const uid = 'admin:' + id.toLowerCase();
    const token = createCustomToken(uid, { role: 'admin', approved: true });
    return { ok: true, mode: kind, uid: uid, role: 'admin', token: token, expiresIn: 3600 };
  }

  if (mode === 'worker') {
    const workerId = cleanWorkerId(body.workerId);
    const u = await dbGet(AUTH_USERS + '/' + workerId);
    const v = workerView(u);
    if (!v) throw httpErr(404, 'worker_not_found');
    if (!v.approved) throw httpErr(403, 'not_approved');
    /* 2026-12-14 — 구역 QR 서명 토큰이 함께 오면 가입 때와 같은 ENROLL_SECRET HMAC 으로 검증한다.
       · qr 이 있으면: 서명이 유효하고 그 구역이 승인된 구역과 같아야 토큰을 준다(남의 구역 QR 재사용 차단).
       · qr 이 없는 기존 작업자 로그인은 그대로 허용한다(등록 작업자 호환).
       · WORKER_REQUIRE_QR=1 을 켜면 qr 이 필수가 된다 — 화면(login-gate)이 ?qr= 값을 같이 보내야 한다.
         ENROLL_SECRET 이 없으면 서명을 만들 수도 검증할 수도 없으므로, 엄격 모드에서는 503 으로 막고
         기본 모드에서는 예전처럼 통과시킨다(설정 없는 배포가 로그인을 막지 않게). */
    const strictQr = String(process.env.WORKER_REQUIRE_QR || '') === '1';
    const qr = String(body.qr || body.qrToken || '').trim();
    if (qr || strictQr) {
      const secret = String(process.env.ENROLL_SECRET || '').trim();
      if (!secret) {
        if (strictQr) throw httpErr(503, 'enroll_secret_not_configured');
      } else {
        const qrZone = verifyQr(qr, secret);
        if (!qrZone) throw httpErr(403, 'invalid_zone_qr');
        if (v.zone && qrZone !== v.zone) throw httpErr(403, 'zone_mismatch');
      }
    }
    const uid = 'worker:' + workerId;
    const token = createCustomToken(uid, { role: 'worker', approved: true, zone: v.zone || '' });
    return { ok: true, mode: mode, uid: uid, role: 'worker', zone: v.zone || '', name: v.name, token: token, expiresIn: 3600 };
  }

  if (mode === 'worker_enroll') {
    const workerId = cleanWorkerId(body.workerId);
    const name = String(body.name == null ? '' : body.name).trim();
    const zone = String(body.zone || '');
    const photo = String(body.photo || '');
    if (name.length < 2 || name.length > 20) throw httpErr(400, 'bad_name');
    if (ZONES.indexOf(zone) < 0) throw httpErr(400, 'bad_zone');
    if (photo && (!/^data:image\/(jpeg|png|webp);base64,[A-Za-z0-9+/=]+$/.test(photo) || photo.length > MAX_PHOTO)) {
      throw httpErr(400, 'bad_photo');
    }
    const cur = workerView(await dbGet(AUTH_USERS + '/' + workerId));
    if (cur && cur.approved) throw httpErr(409, 'already_approved');
    if (cur && cur.status === 'pending') return { ok: true, status: 'pending', existing: true };
    const crewRaw = String(body.crew || '').trim();
    const crew = /^[1-4]조$/.test(crewRaw) ? crewRaw : '';
    const rec = { name: name, zone: zone, status: 'pending', at: Date.now(), device: device.slice(0, 60), via: 'api' };
    if (crew) rec.crew = crew;
    if (photo) rec.photo = photo;
    await dbPut(AUTH_USERS + '/' + workerId, rec);
    return { ok: true, status: 'pending' };
  }

  if (mode === 'worker_status') {
    const workerId = cleanWorkerId(body.workerId);
    const v = workerView(await dbGet(AUTH_USERS + '/' + workerId));
    if (!v) return { ok: true, status: 'none' };
    const out = { ok: true, status: v.status, name: v.name, zone: v.zone, at: v.at, approvedAt: v.approvedAt };
    if (v.crew) out.crew = v.crew;
    /* 사진은 그 기기(가입할 때 쓴 기기)에만 돌려준다 — 이름만 아는 사람에게 얼굴 사진이 새지 않게 */
    if (v.device && device && v.device === device) {
      const raw = await dbGet(AUTH_USERS + '/' + workerId + '/photo');
      if (typeof raw === 'string' && raw) out.photo = raw;
    }
    return out;
  }

  throw httpErr(400, 'bad_mode');
}

const ALLOWED_ORIGIN = 'https://coarfamily-cyber.github.io';
function setCors(req, res) {
  const origin = req.headers && req.headers.origin;
  if (origin === ALLOWED_ORIGIN) {
    res.setHeader('Access-Control-Allow-Origin', ALLOWED_ORIGIN);
    res.setHeader('Vary', 'Origin');
  }
  res.setHeader('Access-Control-Allow-Methods', 'POST, OPTIONS');
  res.setHeader('Access-Control-Allow-Headers', 'Content-Type, Authorization');
}

module.exports = async function handler(req, res) {
  setCors(req, res);
  if (req.method === 'OPTIONS') return res.status(204).end();
  if (req.method !== 'POST') return res.status(405).json({ ok: false, error: 'Method not allowed' });
  let body = req.body;
  if (typeof body === 'string') { try { body = JSON.parse(body); } catch (_) { body = {}; } }
  body = body || {};
  try {
    return res.status(200).json(await session(body));
  } catch (e) {
    const status = e.status || 500;
    return res.status(status).json({ ok: false, error: status === 500 ? 'server_error' : e.message });
  }
};
module.exports.session = session;
module.exports.checkAdmin = checkAdmin;
