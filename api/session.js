// 지수 대시보드 뒷단 자동 토큰 연결 (2026-12-11)
//   · 화면 로그인(login-gate.js)은 그대로 두고, 로그인에 성공하면 이 API 가 Firebase Custom Token 을
//     발급해 firebase.auth().signInWithCustomToken 으로 뒷단 인증을 맞춘다.
//   · DB 규칙을 잠근 뒤에도 작업자 가입 신청(worker_enroll)·승인 확인(worker_status)이 이 경로로 이어진다.
//   · 서비스 계정 키는 Vercel 환경변수 FIREBASE_SERVICE_ACCOUNT_JSON 에만 둔다(저장소 커밋 금지).
//
// 요청(mode)
//   admin         { id, pw }                     관리자 JISU/4321  (JISU_ADMIN_ID·JISU_ADMIN_PW 로 바꿀 수 있음)
//   dev           { id, pw }                     개발자 7777/7777  (JISU_DEV_ID·JISU_DEV_PW)
//   worker        { workerId }                   승인된 작업자 → 역할 worker · 구역 zone 클레임
//   worker_enroll { workerId, name, zone, photo, device }   구역 QR 가입 신청(승인 대기로 기록)
//   worker_status { workerId, device }           가입·승인 상태 조회
const crypto = require('crypto');
const { createCustomToken, dbGet, dbPut, ZONES, httpErr } = require('../lib/jisu-auth');

const ADMIN_ID = process.env.JISU_ADMIN_ID || 'JISU';
const ADMIN_PW = process.env.JISU_ADMIN_PW || '4321';
const DEV_ID = process.env.JISU_DEV_ID || '7777';
const DEV_PW = process.env.JISU_DEV_PW || '7777';

const WORKER_ID_RE = /^[A-Za-z0-9_-]{2,80}$/;
const AUTH_USERS = 'jisu/auth_users';
const MAX_PHOTO = 120000;          /* 160×160 JPEG(약 8KB) — 여유 있게 120KB 까지 */

/* 길이가 달라도 같은 시간이 걸리는 비교(비밀번호 추측 시간 차이를 없앤다) */
function sameText(a, b) {
  const x = Buffer.from(String(a == null ? '' : a), 'utf8');
  const y = Buffer.from(String(b == null ? '' : b), 'utf8');
  if (x.length !== y.length) return false;
  try { return crypto.timingSafeEqual(x, y); } catch (_) { return false; }
}

/* 화면과 같은 규칙: JISU/4321(관리자) · 7777/7777(개발자) — 둘 다 role 은 admin */
function checkAdmin(id, pw) {
  const i = String(id == null ? '' : id).trim();
  const p = String(pw == null ? '' : pw);
  if (i.toUpperCase() === String(ADMIN_ID).toUpperCase() && sameText(p, ADMIN_PW)) return 'admin';
  if (i === String(DEV_ID) && sameText(p, DEV_PW)) return 'dev';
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
    device: String(u.device || '')
  };
}

async function session(body) {
  /* 서비스 계정 키가 없으면 아무것도 발급하지 않는다 — 화면 로그인은 예전 그대로 동작한다(503) */
  if (!process.env.FIREBASE_SERVICE_ACCOUNT_JSON) throw httpErr(503, 'service_account_not_configured');

  const mode = String(body.mode || '');
  const device = String(body.device || '').slice(0, 60);

  if (mode === 'admin' || mode === 'dev') {
    const id = String(body.id == null ? '' : body.id).trim();
    if (!checkAdmin(id, body.pw)) throw httpErr(401, 'invalid_credentials');
    const uid = 'admin:' + id.toLowerCase();
    const token = createCustomToken(uid, { role: 'admin', approved: true });
    return { ok: true, mode: mode, uid: uid, role: 'admin', token: token, expiresIn: 3600 };
  }

  if (mode === 'worker') {
    const workerId = cleanWorkerId(body.workerId);
    const u = await dbGet(AUTH_USERS + '/' + workerId);
    const v = workerView(u);
    if (!v) throw httpErr(404, 'worker_not_found');
    if (!v.approved) throw httpErr(403, 'not_approved');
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
    const rec = { name: name, zone: zone, status: 'pending', at: Date.now(), device: device.slice(0, 60), via: 'api' };
    if (photo) rec.photo = photo;
    await dbPut(AUTH_USERS + '/' + workerId, rec);
    return { ok: true, status: 'pending' };
  }

  if (mode === 'worker_status') {
    const workerId = cleanWorkerId(body.workerId);
    const v = workerView(await dbGet(AUTH_USERS + '/' + workerId));
    if (!v) return { ok: true, status: 'none' };
    const out = { ok: true, status: v.status, name: v.name, zone: v.zone, at: v.at, approvedAt: v.approvedAt };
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
