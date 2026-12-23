// 실행: NODE_PATH=/workspace/repos/POSCO-M/node_modules node tests/p0-data-protect-20261223.test.js
// 2026-12-23 POSCO-M JISU 감사 리포트 P0 데이터 보호·핵심 버그 최소 안전 수정 묶음 회귀 테스트
//   C-06  gmail-bridge dbGet_ 손상된 값(JSON 파싱 실패·형식 오류)은 빈 배열로 덮어쓰지 않고 즉시 예외 중단 +
//         api/mail-bridge 빈 ETag PUT 차단(etag_required, if-match 필수)
//   H-01  api/kpi-rollup 빈 데이터(source none) 가드(0건으로 덮어쓰기 금지) + HTTP 500 내부 오류 문자열 노출 제거
//   H-02  lib/jisu-notify-core 미완료 작업 slaCompliant 제외 · byZone avgCycleMin 완료 작업만 · 24:00 익일 00:00
//   H-12  JISU/admin.html 로그인·로그아웃 시 #lpw 초기화 + act() 가 load() 를 기다림
//   C-04  JISU/auth.js hideForm:true 일 때 제목·안내문이 폼 밖에 있어 검은 빈 화면이 되지 않음
//   H-09  JISU/login-gate.js 마지막 작업자 삭제(빈 원격 목록) 반영 · 첫 빈 응답 1회는 캐시 유지(M-4 보존)
//   H-10  JISU/login-gate.js 가입 사진 렌더링에 safePhotoUrl 적용
//   C-07  JISU/index.html TBM remoteWrite 가 쓰기 직전 서버 최신 기록과 병합해 타 기기 서명·결재를 덮어쓰지 않음
// 가짜 Firebase·가짜 fetch 만 사용: 운영 RTDB·푸시·Gmail·Gemini 로 나가지 않는다.
'use strict';
const fs = require('fs');
const path = require('path');
const vm = require('vm');
const crypto = require('crypto');
const assert = require('assert/strict');
const { test } = require('node:test');
const { JSDOM, VirtualConsole, ResourceLoader } = require('jsdom');
const fidb = require('fake-indexeddb');

const ROOT = path.join(__dirname, '..');
const read = (p) => fs.readFileSync(path.join(ROOT, p), 'utf8');
const sleep = ms => new Promise(r => setTimeout(r, ms));
const PNG = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==';

class LocalLoader extends ResourceLoader {
  fetch(url) {
    try {
      const m = /\/POSCO-M\/JISU\/([\w.\-]+\.js)(?:\?.*)?$/.exec(String(url));
      if (m) return Promise.resolve(fs.readFileSync(path.join(ROOT, 'JISU', m[1])));
    } catch (_) { }
    return Promise.resolve(Buffer.from(''));
  }
}

async function waitFor(fn, limit = 4000) {
  const end = Date.now() + limit;
  while (Date.now() < end) { try { if (fn()) return true; } catch (_) { } await sleep(20); }
  return false;
}

function extractFn(src, head) {
  const i = src.indexOf(head);
  assert.ok(i >= 0, head + ' 를 찾지 못했습니다');
  let depth = 0, started = false;
  for (let k = i; k < src.length; k++) {
    const c = src[k];
    if (c === '{') { depth++; started = true; }
    else if (c === '}') { depth--; if (started && depth === 0) return src.slice(i, k + 1); }
  }
  throw new Error('끝을 찾지 못함: ' + head);
}

/* ══════════════════════ C-06: gmail-bridge / mail-bridge ══════════════════════ */
const GB_SRC = read('JISU/gmail-bridge.txt');
const P = new Function(GB_SRC.slice(GB_SRC.indexOf('// ==== PARSER-BEGIN ===='), GB_SRC.indexOf('// ==== PARSER-END ====')) + '\n;return JISU_MAIL_PARSER;')();

function gbSandbox(responses) {
  const prelude = [
    'var __calls = []; var __idx = 0;',
    'var __resps = ' + JSON.stringify(responses) + ';',
    'var Logger = { log: function () {} };',
    'var console = { log: function () {}, warn: function () {} };',
    'var PropertiesService = { getScriptProperties: function () { return { getProperty: function () { return null; }, setProperty: function () {} }; } };',
    'var Utilities = { sleep: function () {}, formatDate: function (d) { var dt = d || new Date(); var p = new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Seoul", year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", hour12: false }).formatToParts(dt); var o = {}; p.forEach(function (x) { o[x.type] = x.value; }); return o.year + "-" + o.month + "-" + o.day; } };',
    'var UrlFetchApp = { fetch: function (url, o) { __calls.push({ url: url, opt: o || {} }); var r = __resps[Math.min(__idx, __resps.length - 1)]; __idx++; return { getResponseCode: function () { return r.code; }, getContentText: function () { return r.body; } }; } };'
  ].join('\n');
  const tail = '\n;return { CFG: CFG, dbGet_: dbGet_, dbPut_: dbPut_, registerCards_: registerCards_, calls: __calls };';
  return new Function(prelude + '\n' + GB_SRC + tail)();
}
const okBody = (value, etag) => ({ code: 200, body: JSON.stringify({ ok: true, value: value, etag: etag || '"e1"' }) });

test('C-06 ① dbGet_ — JSON 파싱 실패/형식 손상이면 빈 배열을 돌려주지 않고 즉시 예외로 중단한다', () => {
  const badJson = gbSandbox([okBody({ v: '[{"id":"a"', t: 1 })]);
  assert.throws(() => badJson.dbGet_('jisu-commands-v1'), /JSON 파싱 실패/);
  assert.equal(badJson.calls.length, 1, '손상은 재시도하지 않고 즉시 중단한다');
  assert.equal(badJson.calls.filter(c => JSON.parse(c.opt.payload).op === 'put').length, 0);

  const badShape = gbSandbox([okBody({ v: { a: 1 }, t: 1 })]);
  assert.throws(() => badShape.dbGet_('jisu-commands-v1'), /형식 손상/);

  const notArr = gbSandbox([okBody({ v: '{"a":1}', t: 1 })]);
  assert.throws(() => notArr.dbGet_('jisu-commands-v1'), /배열이 아닙니다/);
});

test('C-06 ② dbGet_ — 정상 값·없는 값(신규 키)은 그대로 읽는다', () => {
  const good = gbSandbox([okBody({ v: '[{"id":"a"}]', t: 1 }, '"etag-9"')]);
  const r = good.dbGet_('jisu-commands-v1');
  assert.deepEqual(r.arr, [{ id: 'a' }]);
  assert.equal(r.etag, '"etag-9"');

  const empty = gbSandbox([okBody(null, 'null_etag')]);
  const e = empty.dbGet_('jisu-memos-v1');
  assert.deepEqual(e.arr, []);
  assert.equal(e.etag, 'null_etag');
});

test('C-06 ③ registerCards_ — DB 값이 손상되면 덮어쓰기(PUT) 없이 예외로 멈춘다', () => {
  const box = gbSandbox([okBody({ v: '{broken', t: 1 })]);
  const items = P.parse('12/23 입고 10 TON', '2026-12-23').items;
  assert.ok(items.length >= 1, '표본 파싱 실패');
  assert.throws(() => box.registerCards_(items), /JSON 파싱 실패|DB 읽기|형식/);
  const ops = box.calls.map(c => JSON.parse(c.opt.payload).op);
  assert.equal(ops.includes('put'), false, '손상된 DB 에 PUT 을 호출했다: ' + JSON.stringify(ops));
});

test('C-06 ④ api/mail-bridge — 빈 ETag PUT 은 400 etag_required 로 차단하고 if-match 없는 저장을 하지 않는다', async () => {
  const pair = crypto.generateKeyPairSync('rsa', {
    modulusLength: 2048,
    publicKeyEncoding: { type: 'spki', format: 'pem' },
    privateKeyEncoding: { type: 'pkcs8', format: 'pem' }
  });
  const saved = { sa: process.env.FIREBASE_SERVICE_ACCOUNT_JSON, tok: process.env.JISU_PUSH_AUTH_TOKEN };
  process.env.FIREBASE_SERVICE_ACCOUNT_JSON = JSON.stringify({ client_email: 'svc@posco-m-jisu.iam.gserviceaccount.com', private_key: pair.privateKey });
  process.env.JISU_PUSH_AUTH_TOKEN = 'bridge-secret';
  try {
    delete require.cache[require.resolve('../api/mail-bridge')];
    delete require.cache[require.resolve('../lib/jisu-auth')];
    const { mailBridge } = require('../api/mail-bridge');
    const puts = [];
    const fetchImpl = async (url, init) => {
      const u = String(url);
      const json = (o, st, headers) => new Response(JSON.stringify(o), { status: st || 200, headers: Object.assign({ 'content-type': 'application/json' }, headers || {}) });
      if (u === 'https://oauth2.googleapis.com/token') return json({ access_token: 'sa-token', expires_in: 3600 });
      if (!init || !init.method || init.method === 'GET') return json({ by: 'x', t: 1, v: '[{"id":"a"}]' }, 200, { etag: '"etag-1"' });
      if (init.method === 'PUT') { puts.push({ ifMatch: init.headers && init.headers['if-match'] }); return json(JSON.parse(init.body)); }
      return new Response('x', { status: 404 });
    };
    const value = { by: 'gmail-apps-script', t: 2, v: '[{"id":"b"}]' };
    await assert.rejects(mailBridge({ token: 'bridge-secret', op: 'put', key: 'jisu-commands-v1', value }, { fetchImpl }),
      (e) => e.status === 400 && e.message === 'etag_required');
    await assert.rejects(mailBridge({ token: 'bridge-secret', op: 'put', key: 'jisu-commands-v1', value, etag: '   ' }, { fetchImpl }),
      (e) => e.status === 400 && e.message === 'etag_required');
    assert.equal(puts.length, 0, '빈 ETag 인데 PUT 이 나갔다');

    const okRes = await mailBridge({ token: 'bridge-secret', op: 'put', key: 'jisu-commands-v1', value, etag: '"etag-1"' }, { fetchImpl });
    assert.equal(okRes.ok, true);
    assert.equal(puts.length, 1);
    assert.equal(puts[0].ifMatch, '"etag-1"', 'if-match 조건부 쓰기가 아니다');
  } finally {
    if (saved.sa === undefined) delete process.env.FIREBASE_SERVICE_ACCOUNT_JSON; else process.env.FIREBASE_SERVICE_ACCOUNT_JSON = saved.sa;
    if (saved.tok === undefined) delete process.env.JISU_PUSH_AUTH_TOKEN; else process.env.JISU_PUSH_AUTH_TOKEN = saved.tok;
  }
});

/* ══════════════════════ H-02: lib/jisu-notify-core ══════════════════════ */
const core = require('../lib/jisu-notify-core');

test('H-02 ① 미완료 작업(isCompleted=false)은 SLA 준수(slaCompliant)로 세지 않는다', () => {
  const s = core.aggregateDailyKpi([{ status: 'pending', zone: 'B구역', shift: 'C조(야)', slaLimitMin: 30 }], '2026-12-21', {});
  assert.equal(s.totalTasks, 1);
  assert.equal(s.completedTasks, 0);
  assert.equal(s.slaDelayed, 0);
  assert.equal(s.slaCompliant, 0, '완료 0건인데 slaCompliant 가 1(100%)로 왜곡됐다');
  assert.equal(s.slaComplianceRate, 0);

  const mix = core.aggregateDailyKpi([
    { status: 'completed', cycleTimeMin: 10, zone: 'A', shift: 'A조', slaLimitMin: 30 },
    { status: 'pending', zone: 'A', shift: 'A조', slaLimitMin: 30 }
  ], '2026-12-21', {});
  assert.equal(mix.completedTasks, 1);
  assert.equal(mix.slaCompliant, 1);
});

test('H-02 ② byZone.avgCycleMin 은 전체·교대 평균과 같이 완료 작업만 집계한다', () => {
  const s = core.aggregateDailyKpi([
    { status: 'pending', cycleTimeMin: 100, zone: 'Z', shift: 'A조', slaLimitMin: 30 },
    { status: 'completed', cycleTimeMin: 20, zone: 'Z', shift: 'A조', slaLimitMin: 30 }
  ], '2026-12-21', {});
  assert.equal(s.avgCycleMin, 20);
  assert.equal(s.byShift['A조'].avgCycleMin, 20);
  assert.equal(s.byZone.Z.avgCycleMin, 20, '미완료 작업의 cycleTimeMin 이 구역 평균에 섞였다');
});

test('H-02 ③ parseKstLocalTime — 24:00 은 익일 00:00(KST) 으로 보정한다', () => {
  /* 2026-12-21 24:00 KST = 2026-12-22 00:00 KST = 2026-12-21 15:00 UTC */
  assert.equal(core.parseKstLocalTime('12. 21. 24:00', '2026-12-21'), Date.UTC(2026, 11, 21, 15, 0));
  /* 월말·연말 넘김 */
  assert.equal(core.parseKstLocalTime('12. 31. 24:00', '2026-12-31'), Date.UTC(2026, 11, 31, 15, 0));
  assert.equal(core.toKstDateString(core.parseKstLocalTime('12. 31. 24:00', '2026-12-31')), '2027-01-01');
  assert.equal(core.parseKstLocalTime('2026. 12. 21. 24:00', null), Date.UTC(2026, 11, 21, 15, 0));
  /* 잘못된 24시·없는 날짜는 여전히 거부 */
  assert.equal(core.parseKstLocalTime('12. 21. 24:30', '2026-12-21'), null);
  assert.equal(core.parseKstLocalTime('2. 30. 10:00', '2026-12-21'), null);
  assert.equal(core.parseKstLocalTime('12. 21. 09:00', '2026-12-21'), Date.UTC(2026, 11, 21, 0, 0));
});

/* ══════════════════════ H-01: api/kpi-rollup ══════════════════════ */
const rollup = require('../api/kpi-rollup');
const jisuAuth = require('../lib/jisu-auth');
function makeRes() {
  const res = { statusCode: 200, body: null, headers: {} };
  res.setHeader = (k, v) => { res.headers[String(k).toLowerCase()] = v; };
  res.status = (c) => { res.statusCode = c; return res; };
  res.json = (j) => { res.body = j; return res; };
  res.end = () => res;
  return res;
}

test('H-01 ① 빈 데이터(source none)면 503 EMPTY_COMMAND_DATA 로 멈추고 kpi_daily 를 덮어쓰지 않는다', async () => {
  const secret = 'rollup-secret-1234567890abcdef';
  const dbBase = 'https://unit-test-db.firebaseio.com';
  const { privateKey } = crypto.generateKeyPairSync('rsa', { modulusLength: 1024 });
  const pem = privateKey.export({ type: 'pkcs8', format: 'pem' });
  const savedEnv = { JISU_NOTIFY_SECRET: process.env.JISU_NOTIFY_SECRET, FIREBASE_DATABASE_URL: process.env.FIREBASE_DATABASE_URL, FIREBASE_SERVICE_ACCOUNT_JSON: process.env.FIREBASE_SERVICE_ACCOUNT_JSON };
  const realFetch = global.fetch;
  const calls = [];
  process.env.JISU_NOTIFY_SECRET = secret;
  process.env.FIREBASE_DATABASE_URL = dbBase;
  process.env.FIREBASE_SERVICE_ACCOUNT_JSON = JSON.stringify({ type: 'service_account', client_email: 'unit@test.iam.gserviceaccount.com', private_key: pem });
  try {
    jisuAuth.resetCache();
    global.fetch = async (url, opts) => {
      const u = String(url); const method = (opts && opts.method) || 'GET';
      calls.push({ u, method });
      const json = (st, o) => ({ ok: st >= 200 && st < 300, status: st, json: async () => o });
      if (u === 'https://oauth2.googleapis.com/token') return json(200, { access_token: 'mock-token', expires_in: 3600 });
      return json(200, null);   /* 모든 RTDB 경로가 비어 있음 */
    };
    const res = makeRes();
    await rollup({ method: 'GET', headers: { 'x-jisu-secret': secret }, query: { date: '2026-12-21' } }, res);
    assert.equal(res.statusCode, 503);
    assert.equal(res.body.ok, false);
    assert.equal(res.body.error, 'EMPTY_COMMAND_DATA');
    assert.equal(res.body.skippedWrite, true);
    assert.equal(res.body.source, 'none');
    assert.equal(calls.some(c => c.u.startsWith(dbBase) && (c.method === 'PUT' || c.method === 'POST')), false, '빈 데이터인데 kpi_daily 를 덮어썼다');
  } finally {
    global.fetch = realFetch;
    Object.keys(savedEnv).forEach(k => { if (savedEnv[k] === undefined) delete process.env[k]; else process.env[k] = savedEnv[k]; });
  }
});

test('H-01 ② 내부 오류로 실패하면 HTTP 500 에 err.message 문자열을 노출하지 않는다', async () => {
  const secret = 'rollup-secret-1234567890abcdef';
  const dbBase = 'https://unit-test-db.firebaseio.com';
  const { privateKey } = crypto.generateKeyPairSync('rsa', { modulusLength: 1024 });
  const pem = privateKey.export({ type: 'pkcs8', format: 'pem' });
  const savedEnv = { JISU_NOTIFY_SECRET: process.env.JISU_NOTIFY_SECRET, FIREBASE_DATABASE_URL: process.env.FIREBASE_DATABASE_URL, FIREBASE_SERVICE_ACCOUNT_JSON: process.env.FIREBASE_SERVICE_ACCOUNT_JSON };
  const realFetch = global.fetch;
  process.env.JISU_NOTIFY_SECRET = secret;
  process.env.FIREBASE_DATABASE_URL = dbBase;
  process.env.FIREBASE_SERVICE_ACCOUNT_JSON = JSON.stringify({ type: 'service_account', client_email: 'unit@test.iam.gserviceaccount.com', private_key: pem });
  const commands = [{ id: 't1', target: 'inbound', kind: 'instruction', text: '입고', at: '12. 21. 09:00', day: '2026-12-21', completed: true, completedAt: '12. 21. 09:10', crew: '1조' }];
  try {
    jisuAuth.resetCache();
    global.fetch = async (url, opts) => {
      const u = String(url); const method = (opts && opts.method) || 'GET';
      const json = (st, o) => ({ ok: st >= 200 && st < 300, status: st, json: async () => o });
      if (u === 'https://oauth2.googleapis.com/token') return json(200, { access_token: 'mock-token', expires_in: 3600 });
      if (u.startsWith(dbBase + '/jisu/state/jisu-commands-v1.json')) return json(200, { v: JSON.stringify(commands), t: 1 });
      if (u.startsWith(dbBase + '/jisu/kpi_daily/') && method === 'PUT') return json(500, { error: 'secret-internal-detail' });
      return json(200, null);
    };
    const res = makeRes();
    await rollup({ method: 'GET', headers: { 'x-jisu-secret': secret }, query: { date: '2026-12-21' } }, res);
    assert.equal(res.statusCode, 500);
    assert.deepEqual(res.body, { ok: false, error: 'INTERNAL_ERROR' });
    assert.equal(/RTDB_500|secret-internal-detail/.test(JSON.stringify(res.body)), false);
  } finally {
    global.fetch = realFetch;
    Object.keys(savedEnv).forEach(k => { if (savedEnv[k] === undefined) delete process.env[k]; else process.env[k] = savedEnv[k]; });
  }
});

/* ══════════════════════ H-12: JISU/admin.html ══════════════════════ */
test('H-12 ① admin.html — act() 는 load() 를 기다리고 load() 는 비동기 결과를 return 한다 (정적)', () => {
  const html = read('JISU/admin.html');
  const actSrc = extractFn(html, 'function act(body)');
  assert.ok(actSrc.includes('return load();'), 'act() 가 load() 를 기다리지 않는다');
  const loadSrc = extractFn(html, 'function load()');
  assert.match(loadSrc, /return callApi\(\{ action: 'list' \}\)/);
  const lpwClears = html.match(/\$\('lpw'\)\.value = ''/g) || [];
  assert.ok(lpwClears.length >= 2, '로그인·로그아웃 #lpw 초기화가 부족하다: ' + lpwClears.length);
});

test('H-12 ② admin.html — 로그인·로그아웃 시 #lpw 입력값이 즉시 비워진다 (jsdom)', async () => {
  const html = read('JISU/admin.html');
  const listeners = [];
  let cur = null;
  const auth = {
    get currentUser() { return cur; },
    onAuthStateChanged(cb) { listeners.push(cb); setTimeout(() => cb(cur), 0); return () => { }; },
    signInWithEmailAndPassword() { return Promise.resolve({}); },
    signOut() { cur = null; listeners.forEach(cb => setTimeout(() => cb(null), 0)); return Promise.resolve(); }
  };
  const firebase = { apps: [], initializeApp() { return {}; }, auth: () => auth };
  const vc = new VirtualConsole();
  const dom = new JSDOM(html, {
    url: 'https://jisu.test/POSCO-M/JISU/admin.html', runScripts: 'dangerously', virtualConsole: vc,
    resources: new LocalLoader(),
    beforeParse(w) {
      w.firebase = firebase;
      w.fetch = () => Promise.resolve({ ok: true, status: 200, json: () => Promise.resolve({ ok: true, zones: ['pitch'], users: [] }) });
    }
  });
  const w = dom.window;
  try {
    await sleep(40);
    assert.equal(listeners.length, 1, 'onAuthStateChanged 등록');
    const lpw = w.document.getElementById('lpw');
    /* 로그아웃 상태(listener null) → 비밀번호 입력칸을 비운다 */
    lpw.value = 'secret-pw-1';
    listeners[0](null);
    await sleep(10);
    assert.equal(lpw.value, '', '로그아웃 뒤 비밀번호가 남아 있다');
    /* 로그인(관리자) → 비밀번호 입력칸을 비운다 */
    lpw.value = 'secret-pw-2';
    const adminUser = { email: 'admin@jisu.local', displayName: '관리자', getIdToken: () => Promise.resolve('tok'), getIdTokenResult: () => Promise.resolve({ claims: { role: 'admin' } }) };
    cur = adminUser;
    listeners[0](adminUser);
    assert.ok(await waitFor(() => w.document.getElementById('loginCard').classList.contains('hide')), '관리자 로그인 뒤 로그인 카드가 숨겨져야 한다');
    assert.equal(lpw.value, '', '로그인 뒤 비밀번호가 남아 있다');
  } finally {
    try { dom.window.close(); } catch (_) { }
  }
});

/* ══════════════════════ C-04: JISU/auth.js ══════════════════════ */
function makeAuthStub(user) {
  let cur = user || null;
  const listeners = [];
  const mk = (u) => u ? {
    email: u.email || '',
    getIdTokenResult: () => Promise.resolve({ claims: u.claims || {}, token: 't' }),
    getIdToken: () => Promise.resolve('t')
  } : null;
  const auth = {
    setPersistence() { return Promise.resolve(); },
    signInWithEmailAndPassword() { return Promise.reject({ code: 'auth/invalid-credential' }); },
    signOut() { cur = null; listeners.forEach(cb => setTimeout(() => cb(null), 0)); return Promise.resolve(); },
    onAuthStateChanged(cb) { listeners.push(cb); setTimeout(() => cb(mk(cur)), 0); return () => { }; },
    get currentUser() { return mk(cur); }
  };
  const firebase = { apps: [], initializeApp() { return {}; }, auth: () => auth };
  firebase.auth.Auth = { Persistence: { LOCAL: 'local' } };
  return firebase;
}
const AUTH_HARNESS = '<!doctype html><html><head><meta charset="utf-8"></head><body><div id="app">앱 화면</div><script src="./auth.js"></script></body></html>';
async function loadAuthGate(opts) {
  opts = opts || {};
  const errors = [];
  const vc = new VirtualConsole();
  vc.on('jsdomError', e => { const m = String(e.message || e); if (!/Not implemented: (HTMLCanvasElement|window\.scrollTo|navigation)/.test(m)) errors.push(m.slice(0, 200)); });
  vc.on('error', (...a) => errors.push(a.map(String).join(' ').slice(0, 200)));
  const dom = new JSDOM(AUTH_HARNESS, {
    url: 'https://jisu.test/POSCO-M/JISU/harness.html', runScripts: 'dangerously', pretendToBeVisual: true, virtualConsole: vc,
    resources: new LocalLoader(),
    beforeParse(w) {
      w.JISU_AUTH_GATE = true;
      w.firebase = makeAuthStub(opts.user);
      if (!opts.configMissing) w.JISU_FIREBASE_CONFIG = { apiKey: 'test-key', projectId: 'test-project' };
      w.alert = () => { }; w.confirm = () => true; w.scrollTo = () => { };
    }
  });
  await sleep(opts.wait || 200);
  return { w: dom.window, errors };
}

test('C-04 ① 연결 오류(hideForm:true)일 때도 제목·안내문이 폼 밖에 보인다 (검은 빈 화면 아님)', async () => {
  const p = await loadAuthGate({ configMissing: true });
  try {
    const d = p.w.document;
    const gate = d.getElementById('jisuAuthGate');
    assert.ok(gate && gate.classList.contains('is-open'));
    const form = d.getElementById('jisuAuthForm');
    assert.ok(form && form.style.display === 'none', '폼은 숨겨야 한다');
    const title = d.getElementById('jisuAuthTitle');
    const sub = d.getElementById('jisuAuthSub');
    assert.equal(title.textContent, '연결 오류');
    assert.match(sub.textContent, /인증 설정이 없습니다/);
    assert.equal(title.closest('#jisuAuthForm'), null, '제목이 숨겨진 form 안에 있다');
    assert.equal(sub.closest('#jisuAuthForm'), null, '안내문이 숨겨진 form 안에 있다');
    assert.ok(title.closest('.jag-box'), '제목이 카드 상자(.jag-box) 안에 있다');
    assert.deepEqual(p.errors, []);
  } finally { try { p.w.close(); } catch (_) { } }
});

test('C-04 ② 승인 대기(hideForm:true)에서도 "승인 대기 중" 제목·안내문이 보인다', async () => {
  const p = await loadAuthGate({ user: { email: '2002@jisu.local', claims: { approved: false } } });
  try {
    const d = p.w.document;
    assert.ok(await waitFor(() => d.getElementById('jisuAuthGate').classList.contains('is-open') && d.getElementById('jisuAuthForm').style.display === 'none'), '승인 대기 화면이 떠야 한다');
    const title = d.getElementById('jisuAuthTitle');
    const sub = d.getElementById('jisuAuthSub');
    assert.equal(title.textContent, '승인 대기 중');
    assert.match(sub.textContent, /2002.*관리자 승인/);
    assert.equal(title.closest('#jisuAuthForm'), null);
    assert.equal(sub.closest('#jisuAuthForm'), null);
    assert.deepEqual(p.errors, []);
  } finally { try { p.w.close(); } catch (_) { } }
});

/* ══════════════════════ H-09, H-10: JISU/login-gate.js ══════════════════════ */
const LG_PAGE = '<!doctype html><html><head><meta charset="utf-8"></head><body>' +
  '<button id="loginBtn"><span id="loginLabel">로그인</span></button>' +
  '<script src="./login-gate.js"></script></body></html>';

function makeLoginFake(opts) {
  opts = opts || {};
  const log = { signIn: [], dbListeners: [], dbSets: [] };
  const auth = {
    currentUser: null,
    setPersistence() { return Promise.resolve(); },
    signInWithCustomToken(t) { log.signIn.push(t); auth.currentUser = { uid: 'u' }; return Promise.resolve({ user: auth.currentUser }); },
    onAuthStateChanged() { return () => { }; },
    signOut() { auth.currentUser = null; return Promise.resolve(); }
  };
  const authFn = function () { return auth; };
  authFn.Auth = { Persistence: { LOCAL: 'local' } };
  const tree = opts.tree || {};
  function getAt(p) { let cur = tree; for (const k of String(p).split('/').filter(Boolean)) { if (cur == null) return null; cur = cur[k]; } return cur === undefined ? null : cur; }
  function ref(p) {
    return {
      on(ev, cb, errCb) {
        if (ev !== 'value') return cb;
        log.dbListeners.push({ path: p, cb });
        setTimeout(() => { try { cb && cb({ val: () => getAt(p) }); } catch (_) { } }, 0);
        return cb;
      },
      off() { },
      set(v) { log.dbSets.push({ path: p, v }); return Promise.resolve(); },
      remove() { return Promise.resolve(); }
    };
  }
  return { firebase: { apps: [], initializeApp() { return {}; }, database: () => ({ ref }), auth: authFn }, log, tree, auth };
}

async function loadGateOnly(opt) {
  opt = opt || {};
  const errors = [];
  const vc = new VirtualConsole();
  vc.on('jsdomError', e => { const m = String(e.message || e); if (!/Not implemented: (HTMLCanvasElement|window\.scrollTo|navigation)/.test(m)) errors.push(m.slice(0, 200)); });
  vc.on('error', (...a) => errors.push(a.map(String).join(' ').slice(0, 200)));
  const fake = opt.fake || makeLoginFake(opt);
  const dom = new JSDOM(LG_PAGE, {
    url: opt.url || 'https://jisu.test/POSCO-M/JISU/index.html?zone=pitch', runScripts: 'dangerously', pretendToBeVisual: true, virtualConsole: vc,
    resources: new LocalLoader(),
    beforeParse(w) {
      w.localStorage.setItem('jisu-device-id', 'dv-test');
      Object.keys(opt.localSeed || {}).forEach(k => { try { w.localStorage.setItem(k, JSON.stringify(opt.localSeed[k])); } catch (_) { } });
      w.firebase = fake.firebase;
      w.JISU_FIREBASE_CONFIG = { apiKey: 'k', authDomain: 'x.firebaseapp.com', databaseURL: 'https://x-default-rtdb.firebaseio.com', projectId: 'x' };
      w.JISU_SESSION_API = 'https://posco-m.test/api/session';
      w.fetch = (url, init) => {
        const body = JSON.parse((init && init.body) || '{}');
        const r = body.mode === 'worker'
          ? { status: 200, body: { ok: true, uid: 'worker:u_kim', token: 'w.t.k', zone: 'pitch' } }
          : { status: 200, body: { ok: true, status: 'approved' } };
        return Promise.resolve({ status: r.status, json: () => Promise.resolve(r.body) });
      };
      w.alert = () => { }; w.confirm = () => true;
      w.matchMedia = q => ({ matches: false, media: q, addEventListener() { }, removeEventListener() { }, addListener() { }, removeListener() { } });
    }
  });
  await sleep(opt.wait || 380);
  return { w: dom.window, fake, errors };
}
const gateShown = w => { const g = w.document.getElementById('jgGate'); return !!g && g.classList.contains('on'); };

test('H-09 ① 원격 목록을 받은 뒤 마지막 작업자가 삭제되면(빈 목록) 세션을 정리한다', async () => {
  const fake = makeLoginFake({ tree: { jisu: { auth_users: { u_kim: { name: '김민서', zone: 'pitch', status: 'approved', at: 1 } } } } });
  const p = await loadGateOnly({
    fake,
    localSeed: {
      'jisu-worker-session-v1': { key: 'u_kim', name: '김민서', zone: 'pitch', at: 1, loggedAt: 1 },
      'jisu-auth-users-v1': { u_kim: { name: '김민서', zone: 'pitch', status: 'approved', at: 1 } }
    }
  });
  const w = p.w;
  try {
    assert.ok(w.JISU_LOGIN, 'login-gate 로드');
    assert.equal(gateShown(w), false, '승인된 작업자 화면이 열려 있어야 한다');
    assert.ok(w.JISU_LOGIN.state.users.u_kim, '원격 목록 반영 전');
    /* 마지막 작업자 삭제 — jisu/auth_users 노드가 비어 null 로 온다 */
    delete fake.tree.jisu.auth_users;
    fake.log.dbListeners.filter(l => /auth_users$/.test(l.path)).forEach(l => l.cb({ val: () => null }));
    await sleep(60);
    assert.equal(w.JISU_LOGIN.state.users.u_kim, undefined, '빈 목록이 반영되지 않아 삭제된 작업자가 남았다');
    assert.equal(w.JISU_LOGIN.workerSession(), null, '삭제된 작업자 세션이 남아 있다');
    assert.equal(gateShown(w), true, '삭제된 작업자는 로그인 화면으로 나가야 한다');
    assert.deepEqual(p.errors, []);
  } finally { try { p.w.close(); } catch (_) { } }
});

test('H-09 ② 첫 원격 응답이 빈 목록 1회일 때는 로컬 캐시·세션을 지우지 않는다 (M-4 보존)', async () => {
  const fake = makeLoginFake({ tree: {} });   /* 아직 아무 목록도 받지 못한 상태 */
  const p = await loadGateOnly({
    fake,
    localSeed: {
      'jisu-worker-session-v1': { key: 'u_kim', name: '김민서', zone: 'pitch', at: 1, loggedAt: 1 },
      'jisu-auth-users-v1': { u_kim: { name: '김민서', zone: 'pitch', status: 'approved', at: 1 } }
    }
  });
  const w = p.w;
  try {
    assert.equal(gateShown(w), false, '첫 빈 응답 1회로 세션이 지워졌다');
    assert.ok(w.JISU_LOGIN.workerSession(), '작업자 세션이 유지돼야 한다');
  } finally { try { p.w.close(); } catch (_) { } }
});

test('H-10 가입 화면 사진은 safePhotoUrl 검증을 거쳐 렌더링된다', async () => {
  const p = await loadGateOnly({ fake: makeLoginFake({ tree: {} }), url: 'https://jisu.test/POSCO-M/JISU/index.html?zone=pitch&enroll=1' });
  const w = p.w, d = w.document;
  try {
    w.JISU_LOGIN.state.enrollPhoto = PNG + '" onerror="window.__jisuPwn=1';
    w.JISU_LOGIN.openEnroll('pitch');
    await sleep(30);
    assert.equal(d.querySelector('#jgUpThumb img'), null, '검증 없는 사진 주소가 img 로 들어갔다');
    assert.equal(d.getElementById('jgUpT1').textContent, '본인 사진을 등록해 주세요');
    assert.equal(w.__jisuPwn, undefined);
    /* 정상 data:image 는 그대로 표시 */
    w.JISU_LOGIN.state.enrollPhoto = PNG;
    w.JISU_LOGIN.openEnroll('pitch');
    await sleep(30);
    const img = d.querySelector('#jgUpThumb img');
    assert.ok(img && img.getAttribute('src') === PNG, '정상 가입 사진이 표시되지 않는다');
    assert.equal(d.getElementById('jgUpT1').textContent, '본인 사진 등록됨');
    assert.deepEqual(p.errors, []);
  } finally { try { p.w.close(); } catch (_) { } }
});

/* ══════════════════════ C-07: JISU/index.html TBM remoteWrite 병합 보호 ══════════════════════ */
const INDEX = read('JISU/index.html');

function makeIndexFake(opts) {
  opts = opts || {};
  const state = { tree: {}, listeners: [], log: [] };
  let currentUser = opts.user || { uid: 'admin:7777', claims: { role: 'admin', approved: true } };
  const authCbs = [];
  const clone = v => v === undefined ? undefined : JSON.parse(JSON.stringify(v));
  const parts = p => String(p || '').split('/').filter(Boolean);
  function getAt(p) { let cur = state.tree; for (const k of parts(p)) { if (!cur || typeof cur !== 'object') return undefined; cur = cur[k]; } return cur; }
  function setAt(p, v) {
    const ps = parts(p);
    if (!ps.length) { state.tree = clone(v) || {}; return; }
    let cur = state.tree;
    for (let i = 0; i < ps.length - 1; i++) { if (!cur[ps[i]] || typeof cur[ps[i]] !== 'object') cur[ps[i]] = {}; cur = cur[ps[i]]; }
    if (v === null || v === undefined) delete cur[ps[ps.length - 1]]; else cur[ps[ps.length - 1]] = clone(v);
  }
  function snap(p, v) { const val = clone(v === undefined ? null : v); return { key: parts(p).pop() || null, val: () => clone(val), exists: () => val !== null }; }
  const related = (a, b) => { const A = parts(a).join('/'), B = parts(b).join('/'); return A === B || A.startsWith(B + '/') || B.startsWith(A + '/') || !A || !B; };
  function notify(changed) {
    state.listeners.slice().forEach(l => {
      if (related(l.path, changed)) setTimeout(() => { if (state.listeners.indexOf(l) >= 0) l.cb(snap(l.path, getAt(l.path))); }, 0);
    });
  }
  function ref(path) {
    const p = parts(path).join('/');
    return {
      on(ev, cb, errCb) {
        if (ev !== 'value') return cb;
        state.listeners.push({ path: p, cb, errCb });
        state.log.push({ op: 'on', path: p });
        setTimeout(() => { if (state.listeners.some(l => l.cb === cb)) cb(snap(p, getAt(p))); }, 0);
        return cb;
      },
      off(ev, cb) {
        for (let i = state.listeners.length - 1; i >= 0; i--) {
          const l = state.listeners[i];
          if (l.path === p && (!cb || l.cb === cb)) state.listeners.splice(i, 1);
        }
      },
      once(ev) { return new Promise(r => setTimeout(() => r(snap(p, getAt(p))), 0)); },
      set(v) {
        state.log.push({ op: 'set', path: p });
        setAt(p, v); notify(p);
        return Promise.resolve();
      }
    };
  }
  const db = { ref };
  const authApi = {
    get currentUser() { return currentUser; },
    onAuthStateChanged(cb) { authCbs.push(cb); setTimeout(() => { try { cb(currentUser); } catch (_) { } }, 0); return () => { }; },
    signOut() { currentUser = null; authCbs.slice().forEach(cb => setTimeout(() => cb(null), 0)); }
  };
  const firebase = { apps: [], initializeApp(cfg) { this.apps.push(cfg || {}); return {}; }, database: () => db, auth: () => authApi };
  return {
    firebase, state,
    setServer: (p, v) => { setAt(p, v); notify(p); },
    getServer: p => clone(getAt(p))
  };
}

async function loadIndexPage(fake) {
  const errors = [];
  const vc = new VirtualConsole();
  vc.on('jsdomError', e => { const m = String(e.message || e); if (!/Not implemented: (HTMLCanvasElement|window\.print|navigation|window\.scrollTo)/.test(m)) errors.push(m.slice(0, 200)); });
  vc.on('error', (...a) => errors.push(a.map(String).join(' ').slice(0, 200)));
  const dom = new JSDOM(INDEX, {
    url: 'https://jisu.test/POSCO-M/JISU/index.html', runScripts: 'dangerously', pretendToBeVisual: true, virtualConsole: vc,
    resources: new LocalLoader(),
    beforeParse(w) {
      try { Object.defineProperty(w, 'innerWidth', { value: 1440, configurable: true, writable: true }); } catch (_) { }
      w.firebase = fake.firebase;
      w.indexedDB = fidb.indexedDB;
      ['IDBKeyRange', 'IDBObjectStore', 'IDBIndex', 'IDBCursor', 'IDBCursorWithValue', 'IDBDatabase', 'IDBTransaction', 'IDBRequest', 'IDBOpenDBRequest', 'IDBFactory', 'IDBVersionChangeEvent'].forEach(n => { if (fidb[n]) w[n] = fidb[n]; });
      w.alert = () => { }; w.confirm = () => true; w.scrollTo = () => { }; w.print = () => { };
      w.matchMedia = q => ({ matches: false, media: q, addEventListener() { }, removeEventListener() { }, addListener() { }, removeListener() { } });
      w.ResizeObserver = w.ResizeObserver || class { observe() { } unobserve() { } disconnect() { } };
      w.IntersectionObserver = w.IntersectionObserver || class { observe() { } unobserve() { } disconnect() { } };
      w.fetch = () => Promise.resolve({ ok: true, status: 200, json: () => Promise.resolve({}), text: () => Promise.resolve('') });
      try {
        w.localStorage.setItem('jisu-auto-excel-shift', '2026-12-23-am');
        w.localStorage.setItem('jisu-pwa-install-dismiss-v1', '2026-12-23');
        w.localStorage.setItem('jisu-admin-session-v1', JSON.stringify({ role: 'dev', id: '7777', sid: 'qa_p0', device: 'pc', at: Date.now() }));
        w.localStorage.setItem('jisu-user', '7777');
        w.localStorage.setItem('jisu-shift-config-v1', JSON.stringify({ pattern: '주주야야휴휴', anchorDate: '2026-12-21', offsets: { '1조': 0, '2조': 2, '3조': 4, '4조': 5 } }));
      } catch (_) { }
    }
  });
  await sleep(900);
  return { w: dom.window, d: dom.window.document, errors };
}

test('C-07 TBM remoteWrite — 편집 중 다른 기기에서 새로 서명한 참석자·결재를 덮어쓰지 않고 병합 저장하며, 내 삭제는 되살리지 않는다', async () => {
  const key = '2026-12-23_day_3조';
  const fake = makeIndexFake({});
  fake.setServer('jisu/state/tbm_logs/' + key, {
    shiftDate: '2026-12-23', shift: 'day', crew: '3조', part: 'all', dept: '한성', leader: '윤성용',
    timeStart: '08:00', timeEnd: '08:15', workContent: '원래 내용', hazards: '', education: '', result: '', plan: '',
    preEval: '', risks: [{ action: '', ox: '', key: false }, { action: '', ox: '', key: false }, { action: '', ox: '', key: false }, { action: '', ox: '', key: false }, { action: '', ox: '', key: false }],
    attendees: [{ name: '윤성용', sig: PNG, at: 1000, atText: '08:05', uid: 'w_1', slot: 0 }],
    approvals: { owner: { name: '팀장', sig: PNG, at: 1000, atText: '08:06', uid: 'admin:1' }, review: null, approve: null },
    updatedAt: 1000, updatedBy: 'w_1'
  });
  const p = await loadIndexPage(fake);
  const w = p.w, d = p.d;
  try {
    assert.ok(w.JISU_TBM, 'JISU_TBM 로드');
    assert.ok(fake.state.listeners.some(l => l.path === 'jisu/state/tbm_logs'), 'tbm_logs 구독');
    /* 모달 열기 */
    w.JISU_TBM.open({ shiftDate: '2026-12-23', shift: 'day', crew: '3조' });
    await sleep(120);
    assert.equal(d.getElementById('tbmModal').hidden, false);
    assert.equal(w.JISU_TBM.state().key, key);
    assert.equal(w.JISU_TBM.record().attendees.length, 1);
    /* 이 기기에서 본문을 편집 중(dirty) — 그사이 다른 기기가 참석자·검토 결재를 새로 서명 */
    const work = d.getElementById('tbmWork');
    work.value = '로컬 수정 내용';
    work.dispatchEvent(new w.Event('input', { bubbles: true }));
    assert.equal(w.JISU_TBM.state().dirty, true, '편집 상태(dirty)가 아니다');
    fake.setServer('jisu/state/tbm_logs/' + key, Object.assign({}, fake.getServer('jisu/state/tbm_logs/' + key), {
      attendees: [
        { name: '윤성용', sig: PNG, at: 1000, atText: '08:05', uid: 'w_1', slot: 0 },
        { name: '박지수', sig: PNG, at: 2000, atText: '09:10', uid: 'w_2', slot: 5 }
      ],
      approvals: {
        owner: { name: '팀장', sig: PNG, at: 1000, atText: '08:06', uid: 'admin:1' },
        review: { name: '검토자', sig: PNG, at: 2100, atText: '09:12', uid: 'admin:2' },
        approve: null
      },
      updatedAt: 2000, updatedBy: 'w_2'
    }));
    await sleep(80);
    /* 저장 → 쓰기 직전 서버 최신 값과 병합 */
    d.getElementById('tbmSaveBtn').dispatchEvent(new w.MouseEvent('click', { bubbles: true, cancelable: true }));
    await sleep(250);
    const saved = fake.getServer('jisu/state/tbm_logs/' + key);
    assert.equal(saved.workContent, '로컬 수정 내용', '이 기기 본문 편집이 저장되지 않았다');
    const names = saved.attendees.map(a => a.name).sort();
    assert.deepEqual(names, ['박지수', '윤성용'], '다른 기기의 서명이 덮어써져 사라졌다: ' + JSON.stringify(names));
    assert.ok(saved.approvals && saved.approvals.owner && saved.approvals.review, '다른 기기의 결재 서명이 사라졌다');
    assert.equal(w.JISU_TBM.record().attendees.length, 2, '병합된 서명이 이 기기 화면 상태에도 반영되어야 한다');

    /* 이 기기에서 윤성용 서명을 삭제 → 서버에 남은 같은 서명을 되살리지 않는다 */
    const row = d.querySelector('#tbmAttGrid [data-tbm-slot-open="0"]');
    assert.ok(row, '윤성용 서명 칸이 없다');
    row.dispatchEvent(new w.MouseEvent('click', { bubbles: true, cancelable: true }));
    await sleep(60);
    assert.equal(d.getElementById('tbmSigView').hidden, false, '서명 보기 열림');
    d.getElementById('tbmViewDelete').dispatchEvent(new w.MouseEvent('click', { bubbles: true, cancelable: true }));
    await sleep(250);
    const afterDel = fake.getServer('jisu/state/tbm_logs/' + key);
    assert.deepEqual(afterDel.attendees.map(a => a.name), ['박지수'], '삭제한 서명이 서버 값에서 다시 되살아났다');
    assert.ok(afterDel.approvals.owner && afterDel.approvals.review, '삭제 저장 후에도 결재 서명이 유지돼야 한다');
    assert.deepEqual(p.errors.filter(e => !/firebase|auth/i.test(e)), [], '예기치 않은 페이지 오류: ' + p.errors.join(' | '));
  } finally {
    try { w.__jisuClosed = true; } catch (_) { }
    await sleep(80);
    try { w.close(); } catch (_) { }
  }
});
