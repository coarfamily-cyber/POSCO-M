/* 지수 대시보드 계정 서버 공용 모듈 (3단계)
   · 무료 플랜만 사용: Vercel 서버리스 + Firebase Auth REST (Admin 용 서비스 계정 키는 Vercel 환경변수에만 둠)
   · 환경변수
     - FIREBASE_PROJECT_ID          (기본 posco-m-jisu)
     - FIREBASE_SERVICE_ACCOUNT_JSON (서비스 계정 키 JSON 전체, 저장소에 올리지 않음)
     - ENROLL_SECRET                 (구역 QR 서명용 비밀값, 저장소에 올리지 않음)
   · 서버만 계정을 만들 수 있도록, Firebase 콘솔에서 "사용자 가입(공개 가입)"을 꺼 둬야 합니다. */
const crypto = require('crypto');

const PROJECT_ID = process.env.FIREBASE_PROJECT_ID || 'posco-m-jisu';
const CERTS_URL = 'https://www.googleapis.com/robot/v1/metadata/x509/securetoken@system.gserviceaccount.com';
const ID_ISS = 'https://securetoken.google.com/' + PROJECT_ID;
const IDT = 'https://identitytoolkit.googleapis.com/v1/projects/' + PROJECT_ID;
const TOKEN_URL = 'https://oauth2.googleapis.com/token';
/* Firebase Custom Token 의 aud (2026-12-11) */
const CUSTOM_TOKEN_AUD = 'https://identitytoolkit.googleapis.com/google.identity.identitytoolkit.v1.IdentityToolkit';
/* RTDB REST 기본 주소 — 현재 프로젝트(싱가포르). 다른 DB 면 FIREBASE_DB_URL 로 바꾼다. */
const RTDB_URL_DEFAULT = 'https://' + PROJECT_ID + '-default-rtdb.asia-southeast1.firebasedatabase.app';
/* Firebase 가 Custom Token 의 claims 에서 거부하는 예약 키 */
const RESERVED_CLAIMS = ['acr', 'amr', 'at_hash', 'aud', 'auth_time', 'azp', 'cnf', 'c_hash', 'custom_claims',
  'exp', 'fbase', 'firebase', 'iat', 'iss', 'jti', 'nbf', 'nonce', 'sub', 'user_id'];

// 구역 목록 (index.html 의 구역 키와 맞춤). 바뀌면 여기만 고칩니다.
// 대시보드 '대상 버튼'(#cmdTarget)과 같은 키. 대시보드 대상 목록이 바뀌면 여기도 맞춥니다.
// 창고(warehouse)와 1~4동 버튼은 작업 대상 버튼에 없어서 제외했습니다.
const ZONES = ['outbound', 'inbound', 'pitch', 'packaging', 'packaging-d', 'environment',
  'production-a', 'production-b', 'production-c', 'production-d', 'production-e', 'production-f', 'production-g', 'production-h'];

function httpErr(status, message) { const e = new Error(message); e.status = status; return e; }
function b64urlBuf(buf) { return Buffer.from(buf).toString('base64').replace(/=+$/, '').replace(/\+/g, '-').replace(/\//g, '_'); }
function b64urlStr(s) { return b64urlBuf(Buffer.from(s, 'utf8')); }
function b64urlToBuf(s) { return Buffer.from(String(s).replace(/-/g, '+').replace(/_/g, '/'), 'base64'); }
function jsonPart(s) { return JSON.parse(b64urlToBuf(s).toString('utf8')); }

/* ---------- 구역 QR 토큰: base64url(구역) . HMAC(비밀값, 구역) — 유효기간 없음, 비밀값을 바꾸면 전부 무효 ---------- */
function makeQr(zone, secret) {
  const z = b64urlStr(zone);
  const mac = b64urlBuf(crypto.createHmac('sha256', secret).update(zone).digest());
  return z + '.' + mac;
}
function verifyQr(token, secret) {
  const parts = String(token || '').split('.');
  if (parts.length !== 2) return null;
  let zone;
  try { zone = b64urlToBuf(parts[0]).toString('utf8'); } catch (_) { return null; }
  if (!ZONES.includes(zone)) return null;
  const expect = makeQr(zone, secret).split('.')[1];
  const a = Buffer.from(parts[1]), b = Buffer.from(expect);
  if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) return null;
  return zone;
}

/* ---------- 구글 공개키로 ID 토큰 검증 (서비스 계정 불필요) ---------- */
let certCache = { at: 0, certs: null, maxAge: 0 };
function resetCache() { certCache = { at: 0, certs: null, maxAge: 0 }; svcCache = {}; }
async function getCerts(fetchImpl, force) {
  if (!force && certCache.certs && Date.now() - certCache.at < certCache.maxAge) return certCache.certs;
  const r = await fetchImpl(CERTS_URL);
  if (!r.ok) throw httpErr(502, 'cert fetch failed');
  const certs = await r.json();
  const cc = (r.headers && r.headers.get && r.headers.get('cache-control')) || '';
  const m = cc.match(/max-age=(\d+)/);
  certCache = { at: Date.now(), certs, maxAge: m ? Number(m[1]) * 1000 : 3600000 };
  return certs;
}
async function verifyIdToken(idToken, opts) {
  const fetchImpl = (opts && opts.fetchImpl) || fetch;
  const now = (opts && opts.now) || Date.now();
  const parts = String(idToken || '').split('.');
  if (parts.length !== 3) throw httpErr(401, 'bad token');
  let header, payload;
  try { header = jsonPart(parts[0]); payload = jsonPart(parts[1]); } catch (_) { throw httpErr(401, 'bad token'); }
  const isObj = v => !!v && typeof v === 'object' && !Array.isArray(v);
  if (!isObj(header) || !isObj(payload)) throw httpErr(401, 'bad token');
  if (header.alg !== 'RS256' || !header.kid) throw httpErr(401, 'bad alg');
  /* kid 는 반드시 공개키 목록 '자기 이름'이어야 한다 — 'toString' 같은 프로토타입 키로 함수가 잡히지 않게 */
  const pick = (certs, kid) => (certs && typeof certs === 'object' && Object.prototype.hasOwnProperty.call(certs, kid)) ? certs[kid] : null;
  let certs = await getCerts(fetchImpl);
  let pem = pick(certs, header.kid);
  /* 구글 키 회전 직후 — 캐시에 없는 kid 는 공개키를 1회 강제로 다시 받아 본다 */
  if (!pem) { certs = await getCerts(fetchImpl, true); pem = pick(certs, header.kid); }
  if (!pem || typeof pem !== 'string') throw httpErr(401, 'unknown kid');
  const ok = crypto.createVerify('RSA-SHA256').update(parts[0] + '.' + parts[1]).verify(pem, b64urlToBuf(parts[2]));
  if (!ok) throw httpErr(401, 'bad signature');
  const t = Math.floor(now / 1000);
  if (payload.aud !== PROJECT_ID || payload.iss !== ID_ISS) throw httpErr(401, 'bad audience');
  if (!(payload.exp > t)) throw httpErr(401, 'expired');
  if (!(payload.iat <= t + 300)) throw httpErr(401, 'bad iat');
  if (!payload.sub) throw httpErr(401, 'no sub');
  return payload;
}

/* ---------- 서비스 계정으로 관리자 권한 호출 (Identity Toolkit Admin REST) ---------- */
let svcCache = {};
const SCOPE_ADMIN = 'https://www.googleapis.com/auth/cloud-platform';
const SCOPE_RTDB = 'https://www.googleapis.com/auth/firebase.database https://www.googleapis.com/auth/userinfo.email';
/* 서비스 계정 키(환경변수 FIREBASE_SERVICE_ACCOUNT_JSON)를 읽는다. 저장소에 파일로 두지 않는다. */
function serviceAccount() {
  let sa;
  try { sa = JSON.parse(process.env.FIREBASE_SERVICE_ACCOUNT_JSON || 'null'); } catch (_) { sa = null; }
  if (!sa || !sa.client_email || !sa.private_key) throw httpErr(500, 'service account not configured');
  return sa;
}

async function serviceToken(fetchImpl, now, scope) {
  scope = scope || SCOPE_ADMIN;
  const c = svcCache[scope];
  if (c && c.token && now < c.exp - 60000) return c.token;
  const sa = serviceAccount();
  const iat = Math.floor(now / 1000);
  const header = b64urlStr(JSON.stringify({ alg: 'RS256', typ: 'JWT' }));
  const claim = b64urlStr(JSON.stringify({
    iss: sa.client_email, scope,
    aud: TOKEN_URL, iat, exp: iat + 3600
  }));
  const sig = crypto.createSign('RSA-SHA256').update(header + '.' + claim).sign(sa.private_key);
  const body = new URLSearchParams({
    grant_type: 'urn:ietf:params:oauth:grant-type:jwt-bearer',
    assertion: header + '.' + claim + '.' + b64urlBuf(sig)
  });
  const r = await fetchImpl(TOKEN_URL, { method: 'POST', headers: { 'Content-Type': 'application/x-www-form-urlencoded' }, body });
  const j = await r.json().catch(() => ({}));
  if (!r.ok || !j.access_token) throw httpErr(500, 'token exchange failed');
  svcCache[scope] = { token: j.access_token, exp: now + (Number(j.expires_in) || 3600) * 1000 };
  return j.access_token;
}
async function idt(path, body, fetchImpl, now) {
  const tok = await serviceToken(fetchImpl, now);
  const r = await fetchImpl(IDT + path, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + tok },
    body: JSON.stringify(body)
  });
  const j = await r.json().catch(() => ({}));
  if (!r.ok) {
    const msg = (j.error && j.error.message) || 'identity toolkit error';
    throw httpErr(msg.includes('EMAIL_EXISTS') ? 409 : 502, msg);
  }
  return j;
}
async function createUser({ email, password, displayName }, opts) {
  const fetchImpl = (opts && opts.fetchImpl) || fetch;
  const now = (opts && opts.now) || Date.now();
  const j = await idt('/accounts', { email, password, displayName, emailVerified: true }, fetchImpl, now);
  return { localId: j.localId };
}
async function lookupByEmail(email, opts) {
  const fetchImpl = (opts && opts.fetchImpl) || fetch;
  const now = (opts && opts.now) || Date.now();
  const j = await idt('/accounts:lookup', { email: [email] }, fetchImpl, now);
  const u = j.users && j.users[0];
  if (u) {
    let claims = {};
    try { claims = JSON.parse(u.customAttributes || '{}') || {}; } catch (_) { claims = {}; }
    return { localId: u.localId, claims, disabled: !!u.disabled, displayName: u.displayName || '', validSince: Number(u.validSince) || 0 };
  }
  return null;
}
async function lookupById(localId, opts) {
  const fetchImpl = (opts && opts.fetchImpl) || fetch;
  const now = (opts && opts.now) || Date.now();
  const id = String(localId || '').trim();
  if (!id) return null;
  const j = await idt('/accounts:lookup', { localId: [id] }, fetchImpl, now);
  const u = j.users && j.users[0];
  if (!u) return null;
  let claims = {};
  try { claims = JSON.parse(u.customAttributes || '{}') || {}; } catch (_) { claims = {}; }
  return {
    localId: u.localId, email: u.email || '', claims, disabled: !!u.disabled,
    displayName: u.displayName || '', validSince: Number(u.validSince) || 0
  };
}
/* M-6: 토큰 발급 이후 사용 중지(disabled)되었거나 권한이 회수(validSince)된 계정을 가려낸다.
   · Firebase ID 토큰은 만료(약 1시간) 전까지 서명만으로 유효해서, 계정을 다시 조회하지 않으면
     관리자가 사용을 중지해도 그 창 동안은 통과한다. (구역 변경·사용 중지 시 approve.js 가 validSince 를 남긴다)
   · 이메일 클레임이 없는 토큰도 sub(로컬 ID)로 조회한다.
   · 계정 조회 자체가 실패하면 예외를 그대로 올린다(호출한 쪽이 막을지 정한다).
   · 2026-12-22 P0 — 계정이 삭제·미존재(found:false)면 호출부(api/approve · api/push)가 거부한다.
     (미만료 ID 토큰이라도 삭제된 계정은 통과하지 않는다) */
async function checkTokenAccount(payload, opts) {
  const fetchImpl = (opts && opts.fetchImpl) || fetch;
  const now = (opts && opts.now) || Date.now();
  const u = (payload && payload.sub) ? await lookupById(payload.sub, { fetchImpl, now }) : null;
  if (!u) return { account: null, found: false, disabled: false, stale: false };
  const vs = Number(u.validSince) || 0;
  const iat = Number(payload && payload.iat) || 0;
  return { account: u, found: true, disabled: !!u.disabled, stale: !!(vs && iat && iat < vs) };
}
async function setAccount(localId, claims, extra, opts) {
  const fetchImpl = (opts && opts.fetchImpl) || fetch;
  const now = (opts && opts.now) || Date.now();
  const body = Object.assign({ localId, customAttributes: JSON.stringify(claims) }, extra || {});
  return idt('/accounts:update', body, fetchImpl, now);
}

/* ---------- Firebase Custom Token (RS256 JWT) — Node 순수 crypto 만 사용 ----------
   · 대시보드 로그인(화면)은 그대로 두고, 뒤에서만 firebase.auth().signInWithCustomToken 으로 붙인다.
   · iss=sub=서비스 계정 client_email · aud=identitytoolkit · iat=now · exp=iat+3600 · uid · claims
   · 서비스 계정 키가 없으면 500 으로 실패한다(호출한 쪽은 조용히 건너뛴다). */
function createCustomToken(uid, claims, opts) {
  const sa = serviceAccount();
  const u = String(uid == null ? '' : uid);
  if (!u || u.length > 128) throw httpErr(400, 'bad uid');
  if (/[.#$\[\]\/]/.test(u)) throw httpErr(400, 'bad uid');
  const extra = {};
  Object.keys(claims || {}).forEach(function (k) {
    if (RESERVED_CLAIMS.indexOf(k) < 0) extra[k] = claims[k];
  });
  const now = (opts && opts.now) || Date.now();
  const iat = Math.floor(now / 1000);
  const exp = iat + (Number(opts && opts.expiresIn) || 3600);
  const header = b64urlStr(JSON.stringify({ alg: 'RS256', typ: 'JWT' }));
  const payload = b64urlStr(JSON.stringify({
    iss: sa.client_email, sub: sa.client_email, aud: CUSTOM_TOKEN_AUD,
    iat: iat, exp: exp, uid: u, claims: extra
  }));
  const sig = crypto.createSign('RSA-SHA256').update(header + '.' + payload).sign(sa.private_key);
  return header + '.' + payload + '.' + b64urlBuf(sig);
}

/* ---------- RTDB REST (서비스 계정 OAuth2 Bearer) — 규칙을 잠근 뒤에도 서버가 읽고 쓴다 ---------- */
function dbUrl() {
  /* 2026-12-22 — .env.example 기본 이름(FIREBASE_DATABASE_URL)과 기존 FIREBASE_DB_URL 둘 다 호환한다. */
  return String(process.env.FIREBASE_DB_URL || process.env.FIREBASE_DATABASE_URL || RTDB_URL_DEFAULT).replace(/\/+$/, '');
}
async function dbGet(path, opts) {
  const fetchImpl = (opts && opts.fetchImpl) || fetch;
  const now = (opts && opts.now) || Date.now();
  const tok = await rtdbToken(fetchImpl, now);
  const url = dbUrl() + '/' + String(path || '').replace(/^\/+/, '') + '.json';
  const r = await fetchImpl(url, { headers: { Authorization: 'Bearer ' + tok } });
  const j = await r.json().catch(function () { return null; });
  if (!r.ok) throw httpErr(r.status === 401 || r.status === 403 ? 403 : 502, 'db read failed');
  return j;
}
async function dbPut(path, value, opts) {
  const fetchImpl = (opts && opts.fetchImpl) || fetch;
  const now = (opts && opts.now) || Date.now();
  const tok = await rtdbToken(fetchImpl, now);
  const url = dbUrl() + '/' + String(path || '').replace(/^\/+/, '') + '.json';
  const r = await fetchImpl(url, {
    method: 'PUT',
    headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + tok },
    body: JSON.stringify(value === undefined ? null : value)
  });
  const j = await r.json().catch(function () { return null; });
  if (!r.ok) throw httpErr(r.status === 401 || r.status === 403 ? 403 : 502, 'db write failed');
  return j;
}

/* RTDB 호출용 토큰 — 키 미설정(503)과 OAuth2 교환 일시 실패(502)를 구분한다.
   (예전에는 둘 다 503 이 되어 '설정이 없다'와 '잠깐 실패했다'가 섞였다.) */
async function rtdbToken(fetchImpl, now) {
  if (!process.env.FIREBASE_SERVICE_ACCOUNT_JSON) throw httpErr(503, 'service_account_not_configured');
  try {
    const tok = await serviceToken(fetchImpl, now, SCOPE_RTDB);
    if (!tok) throw new Error('empty token');
    return tok;
  } catch (e) {
    if (e && e.status === 503) throw e;
    throw httpErr(502, 'rtdb auth failed');
  }
}

/* Realtime DB REST 용 서비스 계정 토큰. 설정이 없거나 실패하면 '' (호출한 쪽은 인증 없이 진행) */
async function dbAccessToken(opts) {
  const fetchImpl = (opts && opts.fetchImpl) || fetch;
  const now = (opts && opts.now) || Date.now();
  if (!process.env.FIREBASE_SERVICE_ACCOUNT_JSON) return '';
  try { return await serviceToken(fetchImpl, now, SCOPE_RTDB); } catch (_) { return ''; }
}
async function deleteAccount(localId, opts) {
  const fetchImpl = (opts && opts.fetchImpl) || fetch;
  const now = (opts && opts.now) || Date.now();
  return idt('/accounts:delete', { localId }, fetchImpl, now);
}
async function listAccounts(opts) {
  const fetchImpl = (opts && opts.fetchImpl) || fetch;
  const now = (opts && opts.now) || Date.now();
  const tok = await serviceToken(fetchImpl, now);
  /* M-5: maxResults=1000 한 번으로는 1,000명을 넘는 계정이 잘렸다 — nextPageToken 이 없을 때까지 이어 읽는다 */
  const out = [];
  let nextPageToken = '';
  for (let page = 0; page < 50; page++) {          /* 1,000 × 50 = 5만 명 상한(무한 루프 방지) */
    const url = IDT + '/accounts:batchGet?maxResults=1000'
      + (nextPageToken ? '&nextPageToken=' + encodeURIComponent(nextPageToken) : '');
    const r = await fetchImpl(url, { headers: { Authorization: 'Bearer ' + tok } });
    const j = await r.json().catch(() => ({}));
    if (!r.ok) throw httpErr(502, (j.error && j.error.message) || 'list failed');
    (j.users || []).forEach(u => {
      let claims = {};
      try { claims = JSON.parse(u.customAttributes || '{}') || {}; } catch (_) { claims = {}; }
      out.push({ localId: u.localId, email: u.email || '', displayName: u.displayName || '', disabled: !!u.disabled, claims });
    });
    nextPageToken = j.nextPageToken || '';
    if (!nextPageToken) break;
  }
  return out;
}

module.exports = {
  ZONES, PROJECT_ID, httpErr, makeQr, verifyQr, verifyIdToken,
  createUser, lookupByEmail, lookupById, checkTokenAccount, setAccount, deleteAccount, listAccounts, dbAccessToken, resetCache,
  serviceAccount, createCustomToken, dbUrl, dbGet, dbPut
};
