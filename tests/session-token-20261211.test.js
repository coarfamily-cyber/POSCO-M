// 실행: node --test tests/session-token-20261211.test.js
// 2026-12-11 「2번: 기존 로그인 100% 유지 + 뒷단 자동 토큰 연결」
//   A. lib/jisu-auth.createCustomToken — Firebase Custom Token(RS256 JWT) 형식·서명·예약 클레임
//   B. api/session.js — admin/dev/worker/worker_enroll/worker_status · 503(서비스 계정 미설정) · CORS
//   C. JISU/login-gate.js — 화면은 그대로, 로그인 성공 시 조용히 Custom Token 연결 / 실패는 폴백
//      · DB 직접 접근이 PERMISSION_DENIED 면 worker_enroll·worker_status 로 이어진다
//   D. database.rules.json — state(승인자 읽기·쓰기) / auth_*(관리자만) / config(로그인만 읽기) 정비 확인
//      ※ 규칙은 아직 Firebase 에 배포하지 않는다(이 테스트는 파일 내용만 본다).
// 네트워크·운영 DB·푸시로 나가지 않는다(가짜 fetch · 가짜 Firebase · localStorage).
const fs = require('fs');
const path = require('path');
const assert = require('assert/strict');
const crypto = require('crypto');
const { test } = require('node:test');
const { JSDOM, VirtualConsole, ResourceLoader } = require('jsdom');
require('./integration/late-noise');
const quietWindow = require('./integration/quiet-window');

const ROOT = path.join(__dirname, '..');
const sleep = ms => new Promise(r => setTimeout(r, ms));
const B64 = o => Buffer.from(JSON.stringify(o)).toString('base64url');

/* ── 0. 공통: 서비스 계정 키(테스트용, 저장소에 없다) ───────────────────────── */
const pair = crypto.generateKeyPairSync('rsa', {
  modulusLength: 2048,
  publicKeyEncoding: { type: 'spki', format: 'pem' },
  privateKeyEncoding: { type: 'pkcs8', format: 'pem' }
});
const SA = { client_email: 'svc-test@posco-m-jisu.iam.gserviceaccount.com', private_key: pair.privateKey, project_id: 'posco-m-jisu' };
const PROJECT = 'posco-m-jisu';
process.env.FIREBASE_PROJECT_ID = PROJECT;
process.env.FIREBASE_SERVICE_ACCOUNT_JSON = JSON.stringify(SA);
/* 2026-12-11: 관리자·개발자 비밀번호는 서버 환경변수에만 있다(공개 코드에 평문 금지).
   테스트는 자기 시험용 값을 환경변수로 넣는다. */
process.env.JISU_ADMIN_ID = 'JISU';
process.env.JISU_ADMIN_PW = 'test-admin-pw';
process.env.JISU_DEV_ID = '7777';
process.env.JISU_DEV_PW = 'test-dev-pw';

const lib = require('../lib/jisu-auth');
const sessionMod = require('../api/session');
const session = sessionMod.session;

/* ── 가짜 Google / RTDB 서버 ───────────────────────────────────────────────── */
let db; let calls; let dbFails;
function reset() {
  lib.resetCache();
  db = {}; calls = []; dbFails = false;
}
function jsonRes(obj, status = 200) {
  return new Response(JSON.stringify(obj), { status, headers: { 'content-type': 'application/json' } });
}
function dbRead(p) {
  const parts = String(p).split('/').filter(Boolean);
  let cur = db;
  for (const k of parts) { if (cur == null || typeof cur !== 'object') return null; cur = cur[k]; }
  return cur === undefined ? null : cur;
}
function dbWrite(p, v) {
  const parts = String(p).split('/').filter(Boolean);
  let cur = db;
  for (let i = 0; i < parts.length - 1; i++) { if (!cur[parts[i]] || typeof cur[parts[i]] !== 'object') cur[parts[i]] = {}; cur = cur[parts[i]]; }
  if (v === null) delete cur[parts[parts.length - 1]]; else cur[parts[parts.length - 1]] = v;
}
const DB_BASE = 'https://posco-m-jisu-default-rtdb.asia-southeast1.firebasedatabase.app/';
globalThis.fetch = async (url, init = {}) => {
  calls.push({ url: String(url), init });
  const u = String(url);
  if (u === 'https://oauth2.googleapis.com/token') return jsonRes({ access_token: 'svc-access-token', expires_in: 3600 });
  if (u.startsWith(DB_BASE)) {
    if (dbFails) return jsonRes({ error: 'Permission denied' }, 401);
    const rel = u.slice(DB_BASE.length).replace(/\.json$/, '');
    const auth = (init.headers && init.headers.Authorization) || '';
    if (auth !== 'Bearer svc-access-token') return jsonRes({ error: 'Permission denied' }, 401);
    if ((init.method || 'GET') === 'PUT') { dbWrite(rel, JSON.parse(init.body)); return jsonRes(JSON.parse(init.body)); }
    return jsonRes(dbRead(rel));
  }
  return jsonRes({ error: 'not mocked' }, 599);
};
function mockRes() {
  return {
    statusCode: 200, body: null, headers: {},
    status(c) { this.statusCode = c; return this; },
    json(o) { this.body = o; return this; },
    setHeader(k, v) { this.headers[k.toLowerCase()] = v; },
    end() { return this; }
  };
}
async function callApi(body, opts = {}) {
  const res = mockRes();
  await sessionMod({ method: opts.method || 'POST', headers: opts.headers || {}, body }, res);
  return res;
}
function claimsOf(token) {
  const parts = String(token).split('.');
  assert.equal(parts.length, 3, 'JWT 는 3부분이어야 한다');
  const header = JSON.parse(Buffer.from(parts[0], 'base64url').toString('utf8'));
  const payload = JSON.parse(Buffer.from(parts[1], 'base64url').toString('utf8'));
  return { header, payload, parts };
}
function verifySig(token) {
  const { parts } = claimsOf(token);
  return crypto.createVerify('RSA-SHA256').update(parts[0] + '.' + parts[1]).verify(pair.publicKey, Buffer.from(parts[2], 'base64url'));
}

/* ══════════════════════════════════════════════════════════════════════════
   A. Custom Token
   ══════════════════════════════════════════════════════════════════════════ */
test('A-1 Custom Token — 필수 필드·서명·유효기간(1시간)', () => {
  reset();
  const now = Date.UTC(2026, 11, 11, 3, 32, 39);
  const tok = lib.createCustomToken('admin:jisu', { role: 'admin', approved: true }, { now });
  const { header, payload } = claimsOf(tok);
  assert.equal(header.alg, 'RS256');
  assert.equal(header.typ, 'JWT');
  assert.equal(payload.iss, SA.client_email);
  assert.equal(payload.sub, SA.client_email);
  assert.equal(payload.aud, 'https://identitytoolkit.googleapis.com/google.identity.identitytoolkit.v1.IdentityToolkit');
  assert.equal(payload.uid, 'admin:jisu');
  assert.equal(payload.iat, Math.floor(now / 1000));
  assert.equal(payload.exp, payload.iat + 3600);
  assert.deepEqual(payload.claims, { role: 'admin', approved: true });
  assert.equal(verifySig(tok), true, '서비스 계정 개인키 서명이 맞지 않는다');
});

test('A-2 Custom Token — 예약 클레임은 버리고, 잘못된 uid 는 400', () => {
  reset();
  const tok = lib.createCustomToken('worker:u_abc', { role: 'worker', approved: true, zone: 'pitch', sub: 'x', exp: 1 }, {});
  const { payload } = claimsOf(tok);
  assert.deepEqual(payload.claims, { role: 'worker', approved: true, zone: 'pitch' });
  assert.equal(payload.sub, SA.client_email, 'sub 는 서비스 계정이어야 한다(클레임으로 덮어쓰지 않는다)');
  assert.throws(() => lib.createCustomToken('', {}, {}), /bad uid/);
  assert.throws(() => lib.createCustomToken('a/b', {}, {}), /bad uid/);
});

/* ══════════════════════════════════════════════════════════════════════════
   B. api/session
   ══════════════════════════════════════════════════════════════════════════ */
test('B-1 서비스 계정 미설정 → 503 service_account_not_configured (화면은 그대로 쓸 수 있게)', async () => {
  reset();
  const keep = process.env.FIREBASE_SERVICE_ACCOUNT_JSON;
  delete process.env.FIREBASE_SERVICE_ACCOUNT_JSON;
  try {
    for (const body of [{ mode: 'admin', id: 'JISU', pw: 'test-admin-pw' }, { mode: 'worker', workerId: 'u_a' }, { mode: 'worker_status', workerId: 'u_a' }]) {
      const res = await callApi(body);
      assert.equal(res.statusCode, 503);
      assert.equal(res.body.ok, false);
      assert.equal(res.body.error, 'service_account_not_configured');
    }
    assert.equal(calls.length, 0, '설정이 없으면 외부 호출도 하지 않는다');
  } finally { process.env.FIREBASE_SERVICE_ACCOUNT_JSON = keep; }
});

test('B-2 관리자 계정 → admin 토큰 · 개발자 계정도 admin 역할 (비밀번호는 환경변수)', async () => {
  reset();
  const a = await callApi({ mode: 'admin', id: 'JISU', pw: 'test-admin-pw' });
  assert.equal(a.statusCode, 200);
  assert.equal(a.body.ok, true);
  assert.equal(a.body.uid, 'admin:jisu');
  const p1 = claimsOf(a.body.token).payload;
  assert.equal(p1.uid, 'admin:jisu');
  assert.deepEqual(p1.claims, { role: 'admin', approved: true });
  assert.equal(verifySig(a.body.token), true);

  const d = await callApi({ mode: 'dev', id: '7777', pw: 'test-dev-pw' });
  assert.equal(d.statusCode, 200);
  assert.equal(d.body.uid, 'admin:7777');
  assert.equal(claimsOf(d.body.token).payload.claims.role, 'admin');
});

test('B-3 관리자 비밀번호 틀림 → 401, 토큰 없음', async () => {
  reset();
  const bad = await callApi({ mode: 'admin', id: 'JISU', pw: '0000' });
  assert.equal(bad.statusCode, 401);
  assert.equal(bad.body.error, 'invalid_credentials');
  assert.equal(bad.body.token, undefined);
  const badDev = await callApi({ mode: 'dev', id: '7777', pw: '1234' });
  assert.equal(badDev.statusCode, 401);
});

test('B-4 작업자: 승인됨 → zone 클레임 토큰 · 미승인 403 · 없음 404 · 잘못된 id 400', async () => {
  reset();
  dbWrite('jisu/auth_users/u_ok', { name: '김민서', zone: 'pitch', status: 'approved', at: 1, approvedAt: 2 });
  dbWrite('jisu/auth_users/u_wait', { name: '박대기', zone: 'outbound', status: 'pending', at: 1 });
  const ok = await callApi({ mode: 'worker', workerId: 'u_ok' });
  assert.equal(ok.statusCode, 200);
  assert.equal(ok.body.uid, 'worker:u_ok');
  assert.equal(ok.body.zone, 'pitch');
  const p = claimsOf(ok.body.token).payload;
  assert.deepEqual(p.claims, { role: 'worker', approved: true, zone: 'pitch' });

  const wait = await callApi({ mode: 'worker', workerId: 'u_wait' });
  assert.equal(wait.statusCode, 403);
  assert.equal(wait.body.error, 'not_approved');

  const none = await callApi({ mode: 'worker', workerId: 'u_none' });
  assert.equal(none.statusCode, 404);

  const bad = await callApi({ mode: 'admin', id: 'x', pw: 'y', mode2: 1, ...{ mode: 'worker', workerId: 'a b/c' } });
  assert.equal(bad.statusCode, 400);
});

test('B-4b 작업자 QR 서명 — qr 이 오면 서명·구역을 검증하고, 없으면 등록 작업자 로그인은 그대로 (2026-12-14)', async () => {
  reset();
  dbWrite('jisu/auth_users/u_ok', { name: '김민서', zone: 'pitch', status: 'approved', at: 1, approvedAt: 2 });
  const secret = 'test-enroll-secret-123';
  process.env.ENROLL_SECRET = secret;
  try {
    /* qr 없는 기존 작업자 로그인 — 그대로 통과(호환) */
    const plain = await callApi({ mode: 'worker', workerId: 'u_ok' });
    assert.equal(plain.statusCode, 200, 'qr 없는 기존 로그인이 막혔다: ' + JSON.stringify(plain.body));

    /* 승인된 구역과 같은 QR — 통과 */
    const good = await callApi({ mode: 'worker', workerId: 'u_ok', qr: lib.makeQr('pitch', secret) });
    assert.equal(good.statusCode, 200);
    assert.equal(good.body.zone, 'pitch');

    /* 다른 구역 QR 재사용 — 거부 */
    const wrongZone = await callApi({ mode: 'worker', workerId: 'u_ok', qr: lib.makeQr('inbound', secret) });
    assert.equal(wrongZone.statusCode, 403);
    assert.equal(wrongZone.body.error, 'zone_mismatch');

    /* 서명 위조 — 거부 */
    const forged = await callApi({ mode: 'worker', workerId: 'u_ok', qr: 'pitch.AAAA' });
    assert.equal(forged.statusCode, 403);
    assert.equal(forged.body.error, 'invalid_zone_qr');

    /* 엄격 모드(WORKER_REQUIRE_QR=1): qr 없으면 거부, 맞는 qr 이면 통과 */
    process.env.WORKER_REQUIRE_QR = '1';
    const strictNo = await callApi({ mode: 'worker', workerId: 'u_ok' });
    assert.equal(strictNo.statusCode, 403);
    const strictOk = await callApi({ mode: 'worker', workerId: 'u_ok', qr: lib.makeQr('pitch', secret) });
    assert.equal(strictOk.statusCode, 200);

    /* 엄격 모드인데 ENROLL_SECRET 이 없으면 검증 불가 → 503 (기본 모드에서는 예전처럼 통과) */
    delete process.env.ENROLL_SECRET;
    const noSecret = await callApi({ mode: 'worker', workerId: 'u_ok', qr: 'whatever' });
    assert.equal(noSecret.statusCode, 503);
    assert.equal(noSecret.body.error, 'enroll_secret_not_configured');
    process.env.WORKER_REQUIRE_QR = '0';
    const looseNoSecret = await callApi({ mode: 'worker', workerId: 'u_ok' });
    assert.equal(looseNoSecret.statusCode, 200);
  } finally {
    delete process.env.WORKER_REQUIRE_QR;
    delete process.env.ENROLL_SECRET;
  }
});

test('B-5 worker_enroll — 승인 대기로 저장(서비스 계정 PUT) · 이미 승인 409 · 중복 신청은 그대로', async () => {
  reset();
  const photo = 'data:image/jpeg;base64,' + Buffer.from('tiny').toString('base64');
  const r1 = await callApi({ mode: 'worker_enroll', workerId: 'u_new', name: '홍길동', zone: 'inbound', photo, device: 'dv1' });
  assert.equal(r1.statusCode, 200);
  assert.equal(r1.body.status, 'pending');
  const saved = dbRead('jisu/auth_users/u_new');
  assert.equal(saved.name, '홍길동');
  assert.equal(saved.zone, 'inbound');
  assert.equal(saved.status, 'pending');
  const put = calls.find(c => c.url.startsWith(DB_BASE) && c.init.method === 'PUT');
  assert.ok(put, 'RTDB PUT 을 하지 않았다');
  assert.equal(put.init.headers.Authorization, 'Bearer svc-access-token');

  const r2 = await callApi({ mode: 'worker_enroll', workerId: 'u_new', name: '홍길동', zone: 'inbound', photo });
  assert.equal(r2.statusCode, 200);
  assert.equal(r2.body.existing, true);

  dbWrite('jisu/auth_users/u_done', { name: '이승인', zone: 'pitch', status: 'approved' });
  const r3 = await callApi({ mode: 'worker_enroll', workerId: 'u_done', name: '이승인', zone: 'pitch' });
  assert.equal(r3.statusCode, 409);

  const badZone = await callApi({ mode: 'worker_enroll', workerId: 'u_new2', name: '김테스트', zone: '없는구역' });
  assert.equal(badZone.statusCode, 400);
  const badPhoto = await callApi({ mode: 'worker_enroll', workerId: 'u_new2', name: '김테스트', zone: 'pitch', photo: 'http://evil/x.jpg' });
  assert.equal(badPhoto.statusCode, 400);
});

test('B-6 worker_status — 상태·이름·구역, 사진은 같은 기기일 때만 · 없는 이름은 none', async () => {
  reset();
  const photo = 'data:image/jpeg;base64,' + Buffer.from('tiny').toString('base64');
  dbWrite('jisu/auth_users/u_ok', { name: '김민서', zone: 'pitch', status: 'approved', device: 'dv1', photo, at: 5, approvedAt: 6 });
  const same = await callApi({ mode: 'worker_status', workerId: 'u_ok', device: 'dv1' });
  assert.equal(same.statusCode, 200);
  assert.equal(same.body.status, 'approved');
  assert.equal(same.body.name, '김민서');
  assert.equal(same.body.zone, 'pitch');
  assert.equal(same.body.photo, photo);

  const other = await callApi({ mode: 'worker_status', workerId: 'u_ok', device: 'dv2' });
  assert.equal(other.body.status, 'approved');
  assert.equal(other.body.photo, undefined, '다른 기기에는 사진을 주지 않는다');

  const none = await callApi({ mode: 'worker_status', workerId: 'u_none' });
  assert.equal(none.statusCode, 200);
  assert.equal(none.body.status, 'none');
});

test('B-7 CORS·메서드 — OPTIONS 204, GitHub Pages 출처만 허용, GET 405', async () => {
  reset();
  const opt = await callApi({}, { method: 'OPTIONS', headers: { origin: 'https://coarfamily-cyber.github.io' } });
  assert.equal(opt.statusCode, 204);
  assert.equal(opt.headers['access-control-allow-origin'], 'https://coarfamily-cyber.github.io');
  assert.equal(opt.headers['access-control-allow-methods'], 'POST, OPTIONS');

  const evil = await callApi({}, { method: 'OPTIONS', headers: { origin: 'https://evil.example' } });
  assert.equal(evil.headers['access-control-allow-origin'], undefined, '다른 출처에는 허용 헤더를 주지 않는다');

  const get = await callApi({}, { method: 'GET' });
  assert.equal(get.statusCode, 405);
});

test('B-8 잘못된 mode → 400', async () => {
  reset();
  const r = await callApi({ mode: 'nope' });
  assert.equal(r.statusCode, 400);
  assert.equal(r.body.error, 'bad_mode');
});

/* ══════════════════════════════════════════════════════════════════════════
   C. login-gate — 화면은 그대로, 뒷단 토큰만 조용히 연결
   ══════════════════════════════════════════════════════════════════════════ */
const LG = fs.readFileSync(path.join(ROOT, 'JISU', 'login-gate.js'), 'utf8');
/* login-gate.js 만 디스크에서 읽는다(바깥 CDN·폰트·Firebase SDK 로 나가지 않는다) */
class LocalLoader extends ResourceLoader {
  fetch(url) {
    try {
      const m = /\/POSCO-M\/JISU\/([\w.\-]+\.js)(?:\?.*)?$/.exec(String(url));
      if (m) return Promise.resolve(fs.readFileSync(path.join(ROOT, 'JISU', m[1])));
    } catch (_) { }
    return Promise.resolve(Buffer.from(''));
  }
}
const PAGE = '<!doctype html><html><head><meta charset="utf-8"></head><body>' +
  '<button id="loginBtn"><span id="loginLabel">로그인</span></button>' +
  '<script src="./login-gate.js"></script></body></html>';

/* 가짜 Firebase — auth.signInWithCustomToken / setPersistence / database 리스너(권한 거부 옵션) */
function makeFake(opt) {
  opt = opt || {};
  const log = { auth: [], signIn: [], persist: [], dbSet: [], denied: 0 };
  const authFn = function () { return auth; };
  authFn.Auth = { Persistence: { LOCAL: 'local', SESSION: 'session', NONE: 'none' } };
  const auth = {
    currentUser: null,
    setPersistence(p) { log.persist.push(p); return Promise.resolve(); },
    signInWithCustomToken(t) {
      log.signIn.push(t);
      if (opt.signInFails) return Promise.reject(Object.assign(new Error('bad token'), { code: 'auth/invalid-custom-token' }));
      auth.currentUser = { uid: opt.uid || 'u' };
      return Promise.resolve({ user: auth.currentUser });
    },
    onAuthStateChanged() { return function () { }; },
    signOut() { auth.currentUser = null; return Promise.resolve(); }
  };
  const tree = opt.tree || {};
  function getAt(p) { let cur = tree; for (const k of String(p).split('/').filter(Boolean)) { if (cur == null) return null; cur = cur[k]; } return cur === undefined ? null : cur; }
  function ref(p) {
    return {
      on(ev, cb, errCb) {
        setTimeout(() => {
          if (opt.deny && /\/auth_users$/.test(p)) { log.denied++; if (errCb) errCb({ code: 'PERMISSION_DENIED' }); return; }
          cb && cb({ val: () => getAt(p) });
        }, 0);
        return cb;
      },
      off() { },
      set(v) {
        if (opt.denyWrite) return Promise.reject({ code: 'PERMISSION_DENIED' });
        log.dbSet.push({ path: p, v });
        return Promise.resolve();
      },
      remove() { return Promise.resolve(); }
    };
  }
  const database = function () { return { ref }; };
  const firebase = { apps: [], initializeApp(cfg) { this.apps.push(cfg); return {}; }, database, auth: authFn };
  return { firebase, auth, log, tree };
}

function loadGate(opt) {
  opt = opt || {};
  const errors = [];
  const vc = new VirtualConsole();
  vc.on('jsdomError', e => { const m = String(e.message || e); if (!/Not implemented: HTMLCanvasElement/.test(m)) errors.push(m.slice(0, 200)); });
  vc.on('error', (...a) => errors.push(a.map(String).join(' ').slice(0, 200)));
  const fake = opt.fake || makeFake(opt);
  const apiCalls = [];
  const dom = new JSDOM(PAGE, {
    url: opt.url || 'https://jisu.test/POSCO-M/JISU/index.html',
    runScripts: 'dangerously', pretendToBeVisual: true, virtualConsole: vc,
    resources: new LocalLoader(),
    beforeParse(w) {
      if (opt.width) { try { Object.defineProperty(w, 'innerWidth', { value: opt.width, configurable: true, writable: true }); } catch (_) { } }
      try { Object.defineProperty(w.navigator, 'userAgent', { value: opt.ua || 'Mozilla/5.0 (Windows NT 10.0) Chrome/120', configurable: true }); } catch (_) { }
      try { w.localStorage.setItem('jisu-device-id', opt.device || 'dv-test'); } catch (_) { }
      if (opt.localSeed) Object.keys(opt.localSeed).forEach(k => {
        const v = opt.localSeed[k];
        try { w.localStorage.setItem(k, typeof v === 'string' ? v : JSON.stringify(v)); } catch (_) { }
      });
      w.firebase = fake.firebase;
      w.JISU_FIREBASE_CONFIG = { apiKey: 'k', authDomain: 'x.firebaseapp.com', databaseURL: 'https://x-default-rtdb.firebaseio.com', projectId: 'x' };
      w.JISU_SESSION_API = 'https://posco-m.test/api/session';
      w.fetch = (url, init) => {
        apiCalls.push({ url: String(url), body: JSON.parse((init && init.body) || '{}') });
        const r = opt.api ? opt.api(JSON.parse((init && init.body) || '{}')) : { status: 200, body: { ok: true } };
        return Promise.resolve({ status: r.status, json: () => Promise.resolve(r.body || {}) });
      };
      w.alert = () => { }; w.confirm = () => true;
      w.matchMedia = q => ({ matches: false, media: q, addEventListener() { }, removeEventListener() { }, addListener() { }, removeListener() { } });
      w.__jisuClosed = false; w.__jisuTimers = new Set();
      const _st = w.setTimeout.bind(w), _si = w.setInterval.bind(w);
      w.setTimeout = (fn, ms, ...a) => { const id = _st(() => { w.__jisuTimers.delete(id); if (!w.__jisuClosed) fn(...a); }, ms); w.__jisuTimers.add(id); return id; };
      w.setInterval = (fn, ms, ...a) => { const id = _si(() => { if (!w.__jisuClosed) fn(...a); }, ms); w.__jisuTimers.add(id); return id; };
    }
  });
  const w = dom.window;
  return sleep(opt.wait || 350).then(() => ({ w, fake, apiCalls, errors, dom }));
}
const gateOn = w => { const g = w.document.getElementById('jgGate'); return !!g && g.classList.contains('on'); };
const click = (w, id) => { const el = w.document.getElementById(id); assert.ok(el, '#' + id + ' 가 없다'); el.dispatchEvent(new w.MouseEvent('click', { bubbles: true, cancelable: true })); };
const setVal = (w, id, v) => { const el = w.document.getElementById(id); assert.ok(el, '#' + id + ' 가 없다'); el.value = v; el.dispatchEvent(new w.Event('input', { bubbles: true })); };
async function waitFor(fn, limit = 3000) { const end = Date.now() + limit; while (Date.now() < end) { try { if (fn()) return true; } catch (_) { } await sleep(20); } return false; }
const opened = [];
if (typeof test.after === 'function') test.after(async () => {
  opened.forEach(w => { try { w.__jisuClosed = true; } catch (_) { } });
  /* 남은 타이머를 모두 지운다 — 5초 상태 확인 주기가 살아 있으면 테스트 프로세스가 끝나지 않는다 */
  opened.forEach(w => { try { (w.__jisuTimers || new Set()).forEach(id => { try { w.clearTimeout(id); w.clearInterval(id); } catch (_) { } }); } catch (_) { } });
  await sleep(120);
  opened.forEach(w => { try { w.close(); } catch (_) { } });
  quietWindow.closeAll();
});

test('C-1 관리자(7777) 로그인 — 화면은 그대로, 뜨면서 /api/session 으로 Custom Token 연결', async () => {
  const token = 'h.p.s';
  const p = await loadGate({
    api: () => ({ status: 200, body: { ok: true, uid: 'admin:7777', role: 'admin', token } })
  });
  opened.push(p.w);
  const w = p.w;
  assert.ok(w.JISU_LOGIN, 'login-gate 가 로드되지 않았다');
  assert.equal(gateOn(w), true, '로그인 화면이 떠 있지 않다(기존 화면 그대로여야 한다)');
  assert.equal(w.JISU_LOGIN.gateMode(), 'admin');

  setVal(w, 'jgAdminId', '7777');
  setVal(w, 'jgAdminPw', 'test-dev-pw');
  click(w, 'jgAdminGo');
  assert.ok(await waitFor(() => p.fake.log.signIn.length === 1), 'signInWithCustomToken 이 호출되지 않았다');
  assert.equal(p.fake.log.signIn[0], token);
  assert.deepEqual(p.fake.log.persist, ['local'], 'setPersistence(LOCAL) 이 아니다');
  assert.equal(gateOn(w), false, '로그인 뒤에도 화면이 잠겨 있다');
  assert.equal(w.JISU_LOGIN.gateMode(), '');
  const call = p.apiCalls.find(c => c.url === 'https://posco-m.test/api/session');
  assert.ok(call, '/api/session 호출이 없다');
  assert.deepEqual(call.body, { mode: 'dev', id: '7777', pw: 'test-dev-pw' });
  await sleep(50);
  assert.equal(w.JISU_LOGIN.authState().link, 'linked');
  assert.equal(p.errors.length, 0, p.errors.join(' | '));
});

test('C-2 /api/session 503(환경변수 미설정) — 화면 코드에는 비밀번호가 없으므로 로그인은 열리지 않고 안내만, 재시도는 가능', async () => {
  const p = await loadGate({ api: () => ({ status: 503, body: { ok: false, error: 'service_account_not_configured' } }) });
  opened.push(p.w);
  const w = p.w;
  setVal(w, 'jgAdminId', '7777');
  setVal(w, 'jgAdminPw', 'test-dev-pw');
  click(w, 'jgAdminGo');
  assert.ok(await waitFor(() => p.apiCalls.length >= 1));
  assert.equal(gateOn(w), true, '서버가 확인하지 못했는데 화면이 열렸다');
  assert.equal(w.JISU_LOGIN.hasAdminAccess(), false, '서버 확인 없이 관리자 권한이 생겼다');
  assert.equal(p.fake.log.signIn.length, 0, '토큰이 없는데 signIn 을 시도했다');
  assert.ok(await waitFor(() => /서버/.test(String((w.document.getElementById('jgErr') || {}).textContent || ''))), '서버 확인 실패 안내가 없다');
  /* 503 은 그 순간만의 실패다 — 다시 누르면 다시 물어본다(로그인 경로는 일회성 호출) */
  click(w, 'jgAdminGo');
  await sleep(120);
  assert.ok(p.apiCalls.length >= 2, '재시도가 없다: ' + p.apiCalls.length);
  assert.equal(p.errors.length, 0, p.errors.join(' | '));
});

test('C-3 signInWithCustomToken 실패 — 화면·동기화는 그대로, 예외 없음', async () => {
  const p = await loadGate({ signInFails: true, api: () => ({ status: 200, body: { ok: true, uid: 'admin:7777', token: 'h.p.s' } }) });
  opened.push(p.w);
  const w = p.w;
  setVal(w, 'jgAdminId', '7777');
  setVal(w, 'jgAdminPw', 'test-dev-pw');
  click(w, 'jgAdminGo');
  assert.ok(await waitFor(() => p.fake.log.signIn.length === 1));
  await sleep(120);
  assert.equal(gateOn(w), false, '토큰 로그인 실패가 화면을 막았다');
  assert.equal(w.JISU_LOGIN.hasAdminAccess(), true);
  assert.equal(w.JISU_LOGIN.authState().link, 'skipped');
  assert.equal(p.errors.length, 0, p.errors.join(' | '));
});

test('C-4 구역 QR 가입 — RTDB 쓰기가 PERMISSION_DENIED 면 worker_enroll API 로 신청(화면 흐름 그대로)', async () => {
  const p = await loadGate({
    url: 'https://jisu.test/POSCO-M/JISU/index.html?zone=pitch&enroll=1',
    denyWrite: true,
    api: () => ({ status: 200, body: { ok: true, status: 'pending' } })
  });
  opened.push(p.w);
  const w = p.w;
  assert.equal(w.JISU_LOGIN.gateMode(), 'enroll', '가입 화면이 아니다');
  /* 가입 화면에서 이름을 넣고 제출 — 사진은 160×160 캔버스가 필요해 직접 상태값을 넣는다 */
  w.JISU_LOGIN.state.enrollZone = 'pitch';
  w.JISU_LOGIN.state.enrollPhoto = 'data:image/jpeg;base64,' + Buffer.from('tiny').toString('base64');
  const r = w.JISU_LOGIN.submitEnroll('김신규', w.JISU_LOGIN.state.enrollPhoto);
  assert.equal(r.ok, true);
  assert.ok(await waitFor(() => p.apiCalls.some(c => c.body.mode === 'worker_enroll')), 'worker_enroll 호출이 없다');
  const call = p.apiCalls.find(c => c.body.mode === 'worker_enroll');
  assert.equal(call.body.zone, 'pitch');
  assert.equal(call.body.name, '김신규');
  assert.ok(String(call.body.photo).startsWith('data:image/jpeg'));
  assert.equal(w.JISU_LOGIN.gateMode(), 'pending');
  await sleep(60);
  assert.equal(p.errors.length, 0, p.errors.join(' | '));
});

test('C-5 승인 대기 — DB 읽기가 권한 거부여도 worker_status 로 승인을 받아 자동 로그인·토큰 연결', async () => {
  let approved = false;
  const p = await loadGate({
    url: 'https://jisu.test/POSCO-M/JISU/index.html?zone=pitch',
    deny: true,
    localSeed: {
      'jisu-worker-pending-v1': { key: 'u_kim', name: '김대기', zone: 'pitch', at: 1 },
      'jisu-auth-users-v1': { u_kim: { name: '김대기', zone: 'pitch', status: 'pending', at: 1 } }
    },
    api: (body) => {
      if (body.mode === 'worker_status') {
        return approved
          ? { status: 200, body: { ok: true, status: 'approved', name: '김대기', zone: 'pitch', at: 1, approvedAt: 2 } }
          : { status: 200, body: { ok: true, status: 'pending' } };
      }
      if (body.mode === 'worker') return { status: 200, body: { ok: true, uid: 'worker:u_kim', token: 'w.t.k', zone: 'pitch' } };
      return { status: 200, body: { ok: true } };
    }
  });
  opened.push(p.w);
  const w = p.w;
  assert.equal(w.JISU_LOGIN.gateMode(), 'pending', '대기 화면이 아니다');
  await waitFor(() => p.apiCalls.some(c => c.body.mode === 'worker_status'));
  approved = true;
  /* 승인되면 다음 확인(5초 주기)에서 바로 로그인된다 — 여기서는 함수를 직접 한 번 더 부른다 */
  await w.JISU_LOGIN.syncMyStatus();
  assert.ok(await waitFor(() => w.JISU_LOGIN.workerSession() && w.JISU_LOGIN.workerSession().key === 'u_kim'), '승인 뒤 자동 로그인이 안 됐다');
  assert.ok(await waitFor(() => p.apiCalls.some(c => c.body.mode === 'worker')), '작업자 토큰 연결이 없다');
  assert.ok(await waitFor(() => p.fake.log.signIn.length === 1), 'signInWithCustomToken 이 없다');
  assert.equal(p.fake.log.signIn[0], 'w.t.k');
  assert.equal(gateOn(w), false, '승인 뒤에도 화면이 잠겨 있다');
  await sleep(60);
  assert.equal(p.errors.length, 0, p.errors.join(' | '));
});

test('C-6 저장된 작업자 세션으로 재접속 — 화면 그대로, 조용히 작업자 토큰만 다시 맞춘다', async () => {
  const p = await loadGate({
    url: 'https://jisu.test/POSCO-M/JISU/index.html?zone=pitch',
    localSeed: {
      'jisu-worker-session-v1': { key: 'u_kim', name: '김민서', zone: 'pitch', at: 1, loggedAt: 1 },
      'jisu-auth-users-v1': { u_kim: { name: '김민서', zone: 'pitch', status: 'approved', at: 1 } }
    },
    api: (body) => (body.mode === 'worker'
      ? { status: 200, body: { ok: true, uid: 'worker:u_kim', token: 'w.t.k', zone: 'pitch' } }
      : { status: 200, body: { ok: true, status: 'approved' } })
  });
  opened.push(p.w);
  const w = p.w;
  assert.equal(gateOn(w), false, '승인된 작업자 화면이 잠겨 있다');
  assert.ok(await waitFor(() => p.fake.log.signIn.length === 1), '재접속 시 토큰 연결이 없다');
  const call = p.apiCalls.find(c => c.body.mode === 'worker');
  assert.equal(call.body.workerId, 'u_kim');
  assert.equal(p.errors.length, 0, p.errors.join(' | '));
});

test('C-7 공개 코드에 평문 비밀번호 없음 — 관리자·개발자 로그인은 서버 확인을 거친다', () => {
  /* login-gate.js · index.html 어디에도 실제 비밀번호(4자리 숫자 계정 비번)가 남아 있지 않다 */
  const IDX = fs.readFileSync(path.join(ROOT, 'JISU', 'index.html'), 'utf8');
  assert.equal(/ADMIN_PW\s*=/.test(LG), false, 'login-gate 에 관리자 비밀번호 상수가 남아 있다');
  assert.equal(/DEV_PW\s*=/.test(LG), false, 'login-gate 에 개발자 비밀번호 상수가 남아 있다');
  assert.equal(/'4321'/.test(LG) || /'4321'/.test(IDX), false, "평문 '4321' 이 남아 있다");
  assert.equal(/DEV_PW\s*=\s*'7777'/.test(LG), false, "평문 개발자 비밀번호가 남아 있다");
  /* 화면은 서버 확인(POST /api/session)만 신뢰한다 */
  assert.ok(/sessionCall\(\{ mode: mode, id: i, pw: p \}, \{ force: true, noOff: true \}\)/.test(LG), '서버 확인 호출이 없다');
  assert.ok(/if \(r && r\.status === 401\) return \{ error: '아이디 또는 비밀번호가 맞지 않습니다\.' \};/.test(LG), '로그인 실패 문구가 바뀌었다');
  /* login-gate 는 JISU_AUTH_GATE 를 켜지 않는다(기본 꺼짐 유지) */
  assert.equal(/JISU_AUTH_GATE\s*=\s*true/.test(LG), false, 'login-gate 가 게이트를 켜고 있다');
  /* 성공 시 화면 처리(toast) 뒤에 토큰 연결이 온다 */
  const idx = LG.indexOf("toast('관리자(7777)로 로그인했습니다.');");
  assert.ok(idx > 0);
  assert.ok(LG.indexOf('applyAuthToken(v);', idx) > idx, '토큰 연결이 화면 처리 뒤에 와야 한다');
});

/* ══════════════════════════════════════════════════════════════════════════
   D. database.rules.json (배포하지 않음 — 파일 내용만 확인)
   ══════════════════════════════════════════════════════════════════════════ */
test('D-1 규칙 — state 는 관리자·승인자 읽기·쓰기, 계정 관리는 관리자만, config 는 로그인만 읽기', () => {
  const rules = JSON.parse(fs.readFileSync(path.join(ROOT, 'database.rules.json'), 'utf8')).rules.jisu;
  assert.equal(rules['.read'], "auth != null && auth.token.role === 'admin'");
  assert.equal(rules['.write'], "auth != null && auth.token.role === 'admin'");
  assert.equal(rules.state['.read'], "auth != null && (auth.token.role === 'admin' || auth.token.approved === true)");
  assert.equal(rules.state['.write'], "auth != null && (auth.token.role === 'admin' || auth.token.approved === true)");
  /* 2026-12-11 12-11 규칙 잠금: 작업자 이름·사진이 있는 auth_users 는 관리자만 */
  assert.equal(rules.auth_users['.read'], "auth != null && auth.token.role === 'admin'");
  assert.equal(rules.auth_users['.write'], "auth != null && auth.token.role === 'admin'");
  /* PC 승인 우편함(auth_admin·auth_desktop)은 로그인 전에도 읽힌다 — PC 로그인은 비밀번호를 넣은 뒤
     지수 폰의 승인을 받아야 열리므로, 그 왕복에만 쓰이는 기기ID·요청ID·시각만 담긴다(작업·사진·이름 없음). */
  assert.equal(rules.auth_admin['.read'], true);
  assert.equal(rules.auth_admin['.write'], "auth != null && auth.token.role === 'admin'");
  assert.equal(rules.auth_desktop['.read'], true);
  /* 2026-12-14 — 노드 통째 삭제·덮어쓰기 차단: 루트 .write 는 닫고 req·active 개별 경로에만 연다.
     화면(login-gate)도 auth_desktop/req · auth_desktop/active 만 쓰고 지운다. */
  assert.equal(rules.auth_desktop['.write'], false, 'auth_desktop 루트 쓰기가 열려 있다(통째 삭제 위험)');
  /* 2026-12-22 P0 — 미인증 PC 승인 자가승인·강제 로그아웃 차단: req 는 새 pending 생성만(기존 값 갱신은 admin),
     active 는 admin 토큰만 쓴다. */
  assert.ok(rules.auth_desktop.req['.write'].includes("!data.exists() && newData.exists() && newData.child('status').val() === 'pending'"), 'req 미인증 새 pending 제한이 없다');
  assert.ok(rules.auth_desktop.req['.write'].includes("auth != null && auth.token.role === 'admin'"), 'req admin 갱신 경로가 없다');
  assert.ok(rules.auth_desktop.req['.validate'].includes("hasChildren(['id', 'dev', 'at', 'status'])"));
  assert.ok(rules.auth_desktop.req['.validate'].includes("'pending'"));
  assert.equal(rules.auth_desktop.active['.write'], "auth != null && auth.token.role === 'admin'", 'active 쓰기는 admin 만 허용해야 한다');
  assert.ok(rules.auth_desktop.active['.validate'].includes("hasChildren(['id', 'at'])"));
  /* 우편함 객체에 다른 키를 쌓아 두는 것도 막는다(키 화이트리스트) */
  assert.ok(rules.auth_desktop.req.$k['.validate'].includes("'status'"));
  assert.ok(rules.auth_desktop.active.$k['.validate'].includes("'id'"));
  assert.equal(rules.config['.read'], 'auth != null');
  assert.equal(rules.config['.write'], undefined, 'config 는 읽기만 연다');
  /* v2·photos 는 승인자 규칙 그대로 */
  assert.ok(rules.v2.$part['.read'].includes("auth.token.zone === $part"));
  assert.ok(rules.photos.$zone['.write'].includes('approved'));
  /* 2026-12-22 P0 — 알림 구독(push_subs) 은 로그인(auth != null) + 관리자 또는 승인된 자기 구역만 저장.
     구독 구조 검증(sub.endpoint·zone·at)은 그대로다. */
  assert.ok(rules.push_subs.$key['.write'].includes('auth != null'));
  assert.ok(rules.push_subs.$key['.write'].includes('newData.exists()'));
  assert.ok(rules.push_subs.$key['.write'].includes("hasChildren(['sub', 'zone', 'at'])"));
  assert.ok(rules.push_subs.$key['.write'].includes("newData.child('sub').hasChild('endpoint')"));
  assert.ok(rules.push_subs.$key['.write'].includes("auth.token.role === 'admin'"));
  assert.ok(rules.push_subs.$key['.write'].includes("auth.token.approved === true && newData.child('zone').val() === auth.token.zone"));
  /* 2026-12-11 보완: 구역 복사본(zones·notices·zonesRev)은 승인자가 읽는다(쓰기는 관리자만 — 루트 규칙) */
  for (const k of ['zones', 'notices', 'zonesRev']) {
    assert.ok(rules[k], k + ' 규칙이 없다');
    assert.ok(rules[k]['.read'].includes('approved'), k + ' 읽기');
    assert.equal(rules[k]['.write'], undefined, k + ' 쓰기는 관리자만');
  }
});

test('D-2 index.html — 게이트가 꺼져 있어도 연결된 Firebase 로그인 토큰을 DB 직접 요청에 쓴다', () => {
  const html = fs.readFileSync(path.join(ROOT, 'JISU', 'index.html'), 'utf8');
  const fn = html.slice(html.indexOf('window.jisuAuthInfo = function(){'));
  assert.ok(fn.length > 0, 'jisuAuthInfo 가 없다');
  const body = fn.slice(0, 600);
  assert.ok(!/JISU_AUTH_GATE!==true&&\s*!window\.firebase|if\(window\.JISU_AUTH_GATE!==true\|\|/.test(body),
    'jisuAuthInfo 가 아직 JISU_AUTH_GATE 를 요구한다(연결된 토큰을 못 쓴다)');
  assert.match(body, /firebase\.auth\(\)\.currentUser/, '로그인이 없을 때 null 로 떨어지는 경로가 사라졌다');
  assert.match(body, /Promise\.resolve\(null\)/, '로그인 없음(null) 폴백이 사라졌다');
});
