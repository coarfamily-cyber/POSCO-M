// 실행: node --test tests/security-gate-20261211.test.js
// 2026-12-10 코드 리뷰 중 보안 잠금(JISU_AUTH_GATE)과 함께 고치기로 남긴 6건의 회귀 테스트.
//   C-2  토큰 권한 확인 실패 시 로그인 화면에 갇히지 않는다 (캐시 토큰 승인 정보로 계속 사용 / 완전 실패만 잠금)
//   H-3  v2 묶음 병합이 항목을 id 로 맞춘다 (순서가 달라도 다른 항목이 들어가지 않는다)
//   H-4  게이트 켜짐 + state 모드에서 로그아웃하면 실시간 구독·폴링이 멈춘다 (다시 로그인하면 재개)
//   H-7  관리자 페이지: currentUser 가 null 이면 동기 예외 대신 안내 문구
//   M-5  Firebase 설정 누락·인증 초기화 실패 시 게이트를 그리고 이유를 보여 준다 (그냥 지나가지 않음)
//   M-6  사용 중지(disabled)·권한 회수(validSince)된 계정의 기존 토큰을 승인·푸시 API 가 거부한다
// 추가: 로그인 유지(persistence LOCAL) 설정, login-gate 세션과의 공존
// 가짜 Firebase + 가짜 IndexedDB: 운영 DB·Web Push·Gemini 로 나가지 않는다.
const fs = require('fs');
const path = require('path');
const assert = require('assert/strict');
const crypto = require('crypto');
const { test } = require('node:test');
const { JSDOM, VirtualConsole, ResourceLoader } = require('jsdom');
require('./integration/late-noise');
const quietWindow = require('./integration/quiet-window');
const { makeFakeFirebase } = require('./integration/fakefb');
const fidb = require('fake-indexeddb');

const ROOT = path.join(__dirname, '..');
const AUTH_JS = fs.readFileSync(path.join(ROOT, 'JISU', 'auth.js'), 'utf8');
const ADMIN_HTML = fs.readFileSync(path.join(ROOT, 'JISU', 'admin.html'), 'utf8');
const INDEX_HTML = fs.readFileSync(path.join(ROOT, 'JISU', 'index.html'), 'utf8');
const sleep = ms => new Promise(r => setTimeout(r, ms));
const opened = [];
if (typeof test.after === 'function') test.after(async () => {
  opened.forEach(p => { try { p.w.__jisuClosed = true; } catch (_) { } quietWindow.stop(p.w); });
  await sleep(150); quietWindow.closeAll(); await sleep(200);
});
async function waitFor(fn, limit = 8000) { const end = Date.now() + limit; while (Date.now() < end) { try { if (fn()) return true; } catch (_) { } await sleep(25); } return false; }

/* JISU 폴더 스크립트만 디스크에서 읽고, 바깥 CDN 은 빈 응답으로 막는다 */
class LocalLoader extends ResourceLoader {
  fetch(url) {
    try {
      const m = /\/POSCO-M\/JISU\/([\w.\-]+\.js)(?:\?.*)?$/.exec(String(url));
      if (m) return Promise.resolve(fs.readFileSync(path.join(ROOT, 'JISU', m[1])));
    } catch (_) { }
    return Promise.resolve(Buffer.from(''));
  }
}

/* ── 조작 가능한 가짜 Firebase Auth (firebase compat API 일부) ───────────────── */
function makeAuth(opts) {
  opts = opts || {};
  const S = { user: opts.user || null, currentUser: opts.user || null, signOuts: 0, persistence: [], signInCalls: 0, tokenCalls: 0 };
  const listeners = [];
  function fire(u) { listeners.slice().forEach(cb => setTimeout(() => cb(u), 0)); }
  function userObj(u) {
    return {
      email: u.email || '', displayName: '',
      getIdTokenResult(force) {
        S.tokenCalls++; S.lastForce = !!force;
        if ((force && u.failForced) || u.failAll) return Promise.reject(Object.assign(new Error('network'), { code: 'auth/network-request-failed' }));
        return Promise.resolve({ claims: u.claims || {}, token: 'tok' });
      },
      getIdToken() { return Promise.resolve('tok'); }
    };
  }
  const auth = {
    setPersistence(v) { S.persistence.push(v); return opts.persistThrows ? Promise.reject(new Error('blocked')) : Promise.resolve(); },
    signInWithEmailAndPassword(email) {
      S.signInCalls++;
      if (opts.signInFails) return Promise.reject({ code: 'auth/invalid-credential' });
      S.user = { email: email, claims: opts.signInClaims || {} };
      S.currentUser = S.user;
      fire(userObj(S.user));
      return Promise.resolve({ user: userObj(S.user) });
    },
    signOut() { S.signOuts++; S.currentUser = null; fire(null); return Promise.resolve(); },
    onAuthStateChanged(cb) { listeners.push(cb); setTimeout(() => cb(S.currentUser ? userObj(S.currentUser) : null), 0); return () => { }; },
    get currentUser() { return S.currentUser ? userObj(S.currentUser) : null; }
  };
  const firebase = {
    apps: [], initializeApp(cfg) { this.apps.push(cfg); return {}; },
    auth: function () { if (opts.authThrows) throw new Error('auth init failed'); return auth; }
  };
  firebase.auth.Auth = { Persistence: { LOCAL: 'local', SESSION: 'session', NONE: 'none' } };
  return { firebase, auth, S, fireNull: () => fire(null), fireUser: (u) => { S.user = u; S.currentUser = u; fire(userObj(u)); } };
}

const HARNESS = '<!doctype html><html><head><meta charset="utf-8"></head><body><div id="app">앱 화면</div><script src="./auth.js"></script></body></html>';

async function loadAuth(opts) {
  opts = opts || {};
  const errors = [], warns = [];
  const vc = new VirtualConsole();
  vc.on('jsdomError', e => { const m = String(e.message || e); if (!/Not implemented: (HTMLCanvasElement|window\.scrollTo|navigation)/.test(m)) errors.push(m.slice(0, 200)); });
  vc.on('error', (...a) => errors.push('error: ' + a.map(String).join(' ').slice(0, 200)));
  vc.on('warn', (...a) => warns.push(a.map(String).join(' ').slice(0, 200)));
  const a = makeAuth(opts);
  const html = opts.html || HARNESS;
  const dom = new JSDOM(html, {
    url: 'https://jisu.test/POSCO-M/JISU/harness.html', runScripts: 'dangerously', pretendToBeVisual: true, virtualConsole: vc,
    resources: new LocalLoader(),
    beforeParse(w) {
      quietWindow.install(w);
      if (opts.noFirebase !== true) w.firebase = a.firebase;
      w.JISU_AUTH_GATE = true;
      if (opts.configMissing !== true) w.JISU_FIREBASE_CONFIG = { apiKey: 'test-key', projectId: 'test-project' };
      w.alert = () => { }; w.confirm = () => true; w.scrollTo = () => { };
      w.matchMedia = w.matchMedia || (() => ({ matches: false, addListener() { }, removeListener() { }, addEventListener() { }, removeEventListener() { } }));
      w.ResizeObserver = w.ResizeObserver || class { observe() { } unobserve() { } disconnect() { } };
      w.IntersectionObserver = w.IntersectionObserver || class { observe() { } unobserve() { } disconnect() { } };
    }
  });
  const p = { w: dom.window, dom, errors, warns, a };
  opened.push(p);
  await sleep(opts.wait || 250);
  return p;
}
const gateOpen = w => { const g = w.document.getElementById('jisuAuthGate'); return !!(g && g.classList.contains('is-open')); };
const formShown = w => { const f = w.document.getElementById('jisuAuthForm'); return !!(f && f.style.display !== 'none'); };
const errText = w => { const e = w.document.getElementById('jisuAuthErr'); return e ? e.textContent : ''; };
const logoutShown = w => { const b = w.document.getElementById('jisuAuthLogout'); return !!(b && b.style.display === 'block'); };

/* ── C-2: 일시적 네트워크 오류 ─────────────────────────────────────────────── */
test('C-2 승인된 사용자: 강제 토큰 갱신이 실패해도 캐시 토큰의 승인 정보로 계속 사용한다', async () => {
  const p = await loadAuth({ user: { email: '1001@jisu.local', claims: { approved: true, zone: 'pitch', role: 'staff' }, failForced: true } });
  assert.ok(await waitFor(() => !gateOpen(p.w)), '게이트가 닫혀야 한다');
  assert.equal(errText(p.w), '', '오류 문구가 남지 않는다');
  assert.equal(logoutShown(p.w), true, '로그아웃 버튼은 보인다');
  assert.deepEqual(p.errors, [], '페이지 오류 없음');
  assert.ok(p.a.S.tokenCalls >= 2, '강제 갱신 실패 후 캐시 토큰으로 한 번 더 확인한다');
});

test('C-2 관리자(role=admin): 강제 갱신 실패 + 캐시에 role 만 있어도 계속 사용한다', async () => {
  const p = await loadAuth({ user: { email: 'admin@jisu.local', claims: { role: 'admin' }, failForced: true } });
  assert.ok(await waitFor(() => !gateOpen(p.w)), '게이트가 닫혀야 한다');
  assert.deepEqual(p.errors, []);
});

test('C-2 강제·캐시 모두 실패: 잠그되 로그인 폼과 로그아웃 버튼은 열려 있다 (갇히지 않는다)', async () => {
  const p = await loadAuth({ user: { email: '1001@jisu.local', claims: { approved: true }, failAll: true } });
  assert.ok(await waitFor(() => gateOpen(p.w) && formShown(p.w)), '로그인 폼이 보여야 한다');
  assert.match(errText(p.w), /권한 확인에 실패/);
  assert.equal(logoutShown(p.w), true, '로그아웃 버튼 유지');
  assert.ok(p.a.S.signOuts >= 1, '실패하면 로그아웃시켜 다시 로그인할 수 있게 한다');
  // 로그아웃 뒤에도 안내 문구가 지워지지 않는다 (onAuthStateChanged null 분기)
  await sleep(80);
  assert.match(errText(p.w), /권한 확인에 실패/);
  assert.equal(formShown(p.w), true, '로그인 폼은 계속 열려 있다');
  assert.deepEqual(p.errors, []);
});

test('C-2 잠금 뒤 같은 사번으로 로그인하면 다시 확인해 통과한다 (새로고침 없이 복구)', async () => {
  const p = await loadAuth({ user: { email: '1001@jisu.local', claims: { approved: true }, failAll: true }, signInClaims: { approved: true, zone: 'pitch' } });
  assert.ok(await waitFor(() => gateOpen(p.w) && formShown(p.w)));
  // 네트워크가 돌아온 상태에서 다시 로그인
  p.a.S.user = null; p.a.S.currentUser = null;
  p.w.document.getElementById('jisuAuthId').value = '1001';
  p.w.document.getElementById('jisuAuthPw').value = 'pw';
  p.w.document.getElementById('jisuAuthForm').dispatchEvent(new p.w.Event('submit', { bubbles: true, cancelable: true }));
  assert.ok(await waitFor(() => !gateOpen(p.w)), '다시 로그인하면 게이트가 닫힌다');
  assert.equal(p.a.S.signInCalls, 1);
  assert.deepEqual(p.errors, []);
});

test('C-2 승인 대기 계정: 캐시 토큰에도 승인 정보가 없으면 승인 대기를 보여 주고 로그아웃은 남긴다', async () => {
  const p = await loadAuth({ user: { email: '2002@jisu.local', claims: { approved: false }, failForced: true } });
  assert.ok(await waitFor(() => gateOpen(p.w) && !formShown(p.w)), '승인 대기 화면(폼 숨김)');
  assert.equal(logoutShown(p.w), true, '로그아웃 버튼으로 빠져나갈 수 있다');
  assert.deepEqual(p.errors, []);
});

/* ── 로그인 유지(persistence) ─────────────────────────────────────────────── */
test('로그인 유지: persistence 를 LOCAL 로 명시한다', async () => {
  const p = await loadAuth({});
  assert.ok(await waitFor(() => p.a.S.persistence.length > 0), 'setPersistence 호출');
  assert.deepEqual(p.a.S.persistence, ['local']);
  assert.ok(await waitFor(() => gateOpen(p.w) && formShown(p.w)), '로그인하지 않았으면 로그인 폼');
  assert.deepEqual(p.errors, []);
});

test('로그인 유지: 브라우저가 저장 방식을 막아도(거부) 로그인 화면은 정상 동작', async () => {
  const p = await loadAuth({ persistThrows: true });
  assert.ok(await waitFor(() => gateOpen(p.w) && formShown(p.w)));
  assert.deepEqual(p.errors, []);
});

/* ── M-5: 설정 누락·초기화 실패 ───────────────────────────────────────────── */
test('M-5 Firebase 설정이 없으면 게이트를 그리고 연결 오류를 보여 준다 (그냥 지나가지 않음)', async () => {
  const p = await loadAuth({ configMissing: true });
  assert.ok(await waitFor(() => gateOpen(p.w)), '게이트가 떠야 한다');
  const sub = p.w.document.getElementById('jisuAuthSub').textContent;
  assert.match(sub, /인증 설정이 없습니다/);
  assert.equal(formShown(p.w), false, '로그인할 수 없으므로 폼은 숨긴다');
  assert.deepEqual(p.errors, []);
});

test('M-5 firebase.auth() 가 예외를 내도 게이트에 이유를 보여 준다', async () => {
  const p = await loadAuth({ authThrows: true });
  assert.ok(await waitFor(() => gateOpen(p.w)));
  assert.match(p.w.document.getElementById('jisuAuthSub').textContent, /인증 모듈을 초기화하지 못했습니다/);
  assert.deepEqual(p.errors, []);
});

test('M-5 Firebase SDK 자체가 없으면 기존처럼 연결 오류 게이트', async () => {
  const p = await loadAuth({ noFirebase: true });
  assert.ok(await waitFor(() => gateOpen(p.w)));
  assert.match(p.w.document.getElementById('jisuAuthSub').textContent, /인증 모듈을 불러오지 못했습니다/);
  assert.deepEqual(p.errors, []);
});

/* ── H-4: 로그아웃 시 동기화 정리 (index.html 전체) ──────────────────────── */
function indexFirebase(fake, authApi) {
  const db = fake.firebase.database();
  const spy = { on: 0, off: 0, paths: [] };
  const dbWrap = {
    ref(p) {
      const r = db.ref(p);
      const on = r.on.bind(r), off = r.off.bind(r);
      r.on = function (ev, cb, err) { spy.on++; spy.paths.push(p + ':' + ev); return on(ev, cb, err); };
      r.off = function (ev, cb) { spy.off++; return off(ev, cb); };
      return r;
    }
  };
  return { apps: [], initializeApp(cfg) { this.apps.push(cfg); return {}; }, database() { return dbWrap; }, auth() { return authApi; } };
}

async function loadIndex(opts) {
  opts = opts || {};
  const errors = [];
  const vc = new VirtualConsole();
  const envOnly = m => /Not implemented: (HTMLCanvasElement\.prototype\.getContext|window\.scrollTo|navigation)/.test(m);
  vc.on('jsdomError', e => { const m = String(e.message || e); if (!envOnly(m)) errors.push('jsdom: ' + m.slice(0, 200)); });
  vc.on('error', (...a) => { const m = a.map(String).join(' '); if (!envOnly(m)) errors.push('error: ' + m.slice(0, 200)); });
  const fake = makeFakeFirebase();
  if (opts.server) Object.keys(opts.server).forEach(k => fake.setServer(k, opts.server[k]));
  const a = makeAuth({ user: opts.user });
  const fb = indexFirebase(fake, a.auth);
  const dom = new JSDOM(INDEX_HTML, {
    url: 'https://jisu.test/POSCO-M/JISU/index.html', runScripts: 'dangerously', pretendToBeVisual: true, virtualConsole: vc,
    resources: new LocalLoader(),
    beforeParse(w) {
      quietWindow.install(w);
      w.firebase = fb;
      w.JISU_AUTH_GATE = true;
      w.indexedDB = new fidb.IDBFactory();
      ['IDBKeyRange', 'IDBObjectStore', 'IDBIndex', 'IDBCursor', 'IDBCursorWithValue', 'IDBDatabase', 'IDBTransaction', 'IDBRequest', 'IDBOpenDBRequest', 'IDBFactory', 'IDBVersionChangeEvent'].forEach(n => { if (fidb[n]) w[n] = fidb[n]; });
      w.alert = () => { }; w.confirm = () => true; w.scrollTo = () => { };
      w.fetch = () => Promise.resolve({ ok: true, status: 200, json: () => Promise.resolve({}), text: () => Promise.resolve('') });
      w.matchMedia = w.matchMedia || (() => ({ matches: false, addListener() { }, removeListener() { }, addEventListener() { }, removeEventListener() { } }));
      w.ResizeObserver = w.ResizeObserver || class { observe() { } unobserve() { } disconnect() { } };
      w.IntersectionObserver = w.IntersectionObserver || class { observe() { } unobserve() { } disconnect() { } };
      w.JISU_SCHEDULE_APPLY_TIME = { hour: 23, minute: 59 };
      w.localStorage.setItem('jisu-admin-session-v1', JSON.stringify({ role: 'dev', id: '7777', sid: 'test-dev', device: 'desktop', at: Date.now() }));
      if (opts.local) Object.entries(opts.local).forEach(([k, v]) => w.localStorage.setItem(k, typeof v === 'string' ? v : JSON.stringify(v)));
    }
  });
  const p = { w: dom.window, dom, errors, fake, a, fb };
  opened.push(p);
  await sleep(opts.wait || 2200);
  return p;
}

test('H-4 게이트 + state: 로그아웃하면 실시간 구독을 모두 해제하고, 다시 로그인하면 재개한다', async () => {
  const p = await loadIndex({ user: { email: '1001@jisu.local', claims: { approved: true, zone: 'pitch', role: 'staff' } } });
  assert.ok(await waitFor(() => p.w.jisuDb && p.w.jisuDb.sync.subs() > 0), '로그인 상태에서는 구독이 있다');
  const before = p.w.jisuDb.sync.subs();
  assert.ok(before > 0, '구독 수 ' + before);
  // 로그아웃
  p.a.S.currentUser = null;
  p.a.fireNull();
  assert.ok(await waitFor(() => p.w.jisuDb.sync.subs() === 0), '로그아웃하면 구독 0 (현재 ' + p.w.jisuDb.sync.subs() + ')');
  assert.equal(p.w.jisuDb.sync.units().length, 0, '동기화 대상도 비운다');
  // 로그아웃 뒤 서버 값이 바뀌어도 로컬(=화면)로 들어오지 않는다
  const lsBefore = p.w.localStorage.getItem('jisu-commands-v1') || '';
  p.fake.setServer('jisu/state/jisu-commands-v1', { v: JSON.stringify([{ id: 'zz', target: 'pitch', kind: 'instruction', text: '로그아웃 뒤 서버 값', at: '12. 11. 09:00', day: '2026-12-11' }]), t: 9999 });
  await sleep(400);
  assert.equal(p.w.localStorage.getItem('jisu-commands-v1') || '', lsBefore, '로그아웃 뒤에는 서버 값이 반영되지 않는다');
  // 다시 로그인하면 동기화가 재개된다
  p.a.fireUser({ email: '1001@jisu.local', claims: { approved: true, zone: 'pitch', role: 'staff' } });
  assert.ok(await waitFor(() => p.w.jisuDb.sync.subs() > 0), '다시 로그인하면 구독이 다시 시작된다');
  assert.deepEqual(p.errors, []);
});

/* ── H-3: v2 병합이 id 로 맞춘다 ─────────────────────────────────────────── */
test('H-3 v2 병합: 서버 묶음 순서가 달라도 같은 id 의 항목끼리 바뀐다 (다른 항목이 들어가지 않음)', async () => {
  const today = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Seoul', year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date());
  const md = today.slice(5, 7) + '. ' + today.slice(8, 10) + '.';
  const local = [
    { id: 'a1', target: 'outbound', kind: 'instruction', text: 'A 로컬', at: md + ' 09:00', day: today },
    { id: 'b1', target: 'outbound', kind: 'instruction', text: 'B 로컬', at: md + ' 09:10', day: today },
    { id: 'c1', target: 'outbound', kind: 'instruction', text: 'C 로컬', at: md + ' 09:20', day: today },
    { id: 'p1', target: 'pitch', kind: 'instruction', text: '피치 로컬', at: md + ' 09:30', day: today },
    { id: 'n1', target: '*', kind: 'notice', text: '전체 공지', at: md + ' 09:40', day: today }
  ];
  // 서버 outbound 묶음: 순서를 뒤집고(b,c,a → c,a,b), b 는 서버에서 지워지고 d 가 새로 생긴 상태로 만든다
  const serverOut = [
    { id: 'c1', target: 'outbound', kind: 'instruction', text: 'C 서버', at: md + ' 09:20', day: today },
    { id: 'a1', target: 'outbound', kind: 'instruction', text: 'A 서버', at: md + ' 09:00', day: today },
    { id: 'd1', target: 'outbound', kind: 'instruction', text: 'D 서버(새 항목)', at: md + ' 09:50', day: today }
  ];
  const p = await loadIndex({
    wait: 2600,
    user: { email: 'admin@jisu.local', claims: { role: 'admin' } },
    server: {
      'jisu/config/syncMode': 'v2',
      'jisu/v2/outbound/jisu-commands-v1': { v: JSON.stringify(serverOut), t: 5000 }
    },
    local: { 'jisu-sync-mode': 'v2', 'jisu-commands-v1': local, 'jisu-memos-v1': [] }
  });
  await waitFor(() => {
    const cur = JSON.parse(p.w.localStorage.getItem('jisu-commands-v1') || '[]');
    return cur.some(x => x && x.id === 'a1' && x.text === 'A 서버');
  }, 8000);
  const cur = JSON.parse(p.w.localStorage.getItem('jisu-commands-v1') || '[]');
  const byId = {};
  cur.forEach(x => { if (x && x.id) byId[x.id] = x; });
  assert.equal(byId.a1 && byId.a1.text, 'A 서버', 'A 자리에는 A 서버 값');
  assert.equal(byId.c1 && byId.c1.text, 'C 서버', 'C 자리에는 C 서버 값');
  assert.equal(byId.b1, undefined, '서버에서 지워진 b1 은 남지 않는다');
  assert.equal(byId.d1 && byId.d1.text, 'D 서버(새 항목)', '새 서버 항목은 뒤에 붙는다');
  assert.equal(byId.p1 && byId.p1.text, '피치 로컬', '다른 묶음 항목은 그대로');
  assert.equal(byId.n1 && byId.n1.text, '전체 공지', '공지 항목은 그대로');
  assert.deepEqual(p.errors, []);
});

/* ── H-7: 관리자 페이지 currentUser null ─────────────────────────────────── */
test('H-7 관리자 페이지: 로그아웃 상태에서 새로고침해도 예외 없이 안내 문구', async () => {
  const errors = [];
  const vc = new VirtualConsole();
  vc.on('jsdomError', e => errors.push('jsdom: ' + String(e.message || e).slice(0, 200)));
  vc.on('error', (...a) => errors.push('error: ' + a.map(String).join(' ').slice(0, 200)));
  vc.on('pageerror', e => errors.push('pageerror: ' + String(e && e.message).slice(0, 200)));
  const a = makeAuth({ user: null });
  const dom = new JSDOM(ADMIN_HTML, {
    url: 'https://jisu.test/POSCO-M/JISU/admin.html', runScripts: 'dangerously', pretendToBeVisual: true, virtualConsole: vc,
    resources: new LocalLoader(),
    beforeParse(w) { w.firebase = a.firebase; w.fetch = () => Promise.resolve({ ok: false, status: 401, json: () => Promise.resolve({}) }); }
  });
  const p = { w: dom.window, dom };
  opened.push(p);
  await sleep(250);
  p.w.document.getElementById('reloadBtn').click();
  await sleep(150);
  assert.equal(p.w.document.getElementById('err').textContent, '로그인이 필요합니다.');
  assert.deepEqual(errors, [], '동기 예외(pageerror) 없음');
});

/* ── M-6: 사용 중지·권한 회수 계정의 기존 토큰 ──────────────────────────── */
const pair = crypto.generateKeyPairSync('rsa', {
  modulusLength: 2048,
  publicKeyEncoding: { type: 'spki', format: 'pem' },
  privateKeyEncoding: { type: 'pkcs8', format: 'pem' }
});
const KID = 'm6-kid';
const PROJECT = 'posco-m-jisu';
process.env.FIREBASE_PROJECT_ID = PROJECT;
process.env.FIREBASE_SERVICE_ACCOUNT_JSON = JSON.stringify({ client_email: 'svc@x.iam', private_key: pair.privateKey });
process.env.VAPID_PUBLIC_KEY = process.env.VAPID_PUBLIC_KEY || require('web-push').generateVAPIDKeys().publicKey;
process.env.VAPID_PRIVATE_KEY = process.env.VAPID_PRIVATE_KEY || require('web-push').generateVAPIDKeys().privateKey;
const lib = require('../lib/jisu-auth');
const approveMod = require('../api/approve');
const pushMod = require('../api/push');

let m6users, m6calls;
function m6reset() {
  m6users = new Map(); m6calls = [];
  lib.resetCache();
  const jr = (o, s = 200) => new Response(JSON.stringify(o), { status: s, headers: { 'content-type': 'application/json', 'cache-control': 'max-age=3600' } });
  globalThis.fetch = async (url, init = {}) => {
    m6calls.push({ url, init });
    if (url.includes('securetoken@system')) return jr({ [KID]: pair.publicKey });
    if (url === 'https://oauth2.googleapis.com/token') return jr({ access_token: 'svc-token', expires_in: 3600 });
    if (url.includes('/accounts:batchGet')) return jr({ users: [] });
    if (url.includes('/accounts:lookup')) {
      const b = JSON.parse(init.body || '{}');
      let u = null;
      if (Array.isArray(b.localId)) u = [...m6users.values()].find(x => x.localId === b.localId[0]) || null;
      else if (Array.isArray(b.email)) u = [...m6users.values()].find(x => x.email === b.email[0]) || null;
      return jr({ users: u ? [{ localId: u.localId, email: u.email, customAttributes: JSON.stringify(u.claims), disabled: !!u.disabled, displayName: u.displayName || '', validSince: u.validSince }] : [] });
    }
    return new Response('not mocked', { status: 599 });
  };
}
function m6seed(id, claims, extra) {
  m6users.set(id, Object.assign({ localId: id, email: id.replace(/^uid-/, '') + '@jisu.local', claims, disabled: false }, extra || {}));
  return id;
}
function token(claims, iatOffsetSec = 0) {
  const now = Math.floor(Date.now() / 1000) + iatOffsetSec;
  const b64 = o => Buffer.from(JSON.stringify(o)).toString('base64url');
  const h = b64({ alg: 'RS256', kid: KID, typ: 'JWT' });
  const p = b64(Object.assign({ aud: PROJECT, iss: 'https://securetoken.google.com/' + PROJECT, sub: claims.user_id || 'u', user_id: claims.user_id || 'u', iat: now, exp: now + 3600 }, claims));
  const sig = crypto.createSign('RSA-SHA256').update(h + '.' + p).sign(pair.privateKey).toString('base64url');
  return h + '.' + p + '.' + sig;
}
function mockRes() { return { statusCode: 200, body: null, status(c) { this.statusCode = c; return this; }, json(o) { this.body = o; return this; }, setHeader() { }, end() { return this; } }; }
async function callApiTest(handler, { method = 'POST', body = {}, headers = {} } = {}) {
  const res = mockRes();
  await handler({ method, body, headers }, res);
  return res;
}

test('M-6 승인 API: 이메일 클레임이 없는 토큰도 sub 로 조회해 사용 중지 계정을 거부한다', async () => {
  m6reset();
  m6seed('admin-uid', { role: 'admin' }, { disabled: true });
  const r = await callApiTest(approveMod, { body: { action: 'list' }, headers: { authorization: 'Bearer ' + token({ user_id: 'admin-uid', role: 'admin' }) } });
  assert.equal(r.statusCode, 403);
  assert.match(r.body.error, /사용이 중지된/);
});

test('M-6 승인 API: 권한 회수(validSince) 이후에 발급된 토큰만 통과한다', async () => {
  m6reset();
  const vs = Math.floor(Date.now() / 1000);
  m6seed('admin-uid', { role: 'admin' }, { validSince: String(vs) });
  m6seed('1001', { role: 'staff', zone: 'pitch', approved: false });
  // 회수 전에 발급된 토큰(10분 전) → 거부
  const old = await callApiTest(approveMod, { body: { action: 'list' }, headers: { authorization: 'Bearer ' + token({ user_id: 'admin-uid', role: 'admin' }, -600) } });
  assert.equal(old.statusCode, 403);
  assert.match(old.body.error, /권한이 변경되었습니다/);
  // 회수 뒤에 발급된 토큰 → 통과
  const fresh = await callApiTest(approveMod, { body: { action: 'list' }, headers: { authorization: 'Bearer ' + token({ user_id: 'admin-uid', role: 'admin' }, +1) } });
  assert.equal(fresh.statusCode, 200);
  assert.ok(Array.isArray(fresh.body.users));
});

test('M-6 승인 API: 계정 조회가 실패하면 통과시키지 않는다 (fail-closed)', async () => {
  m6reset();
  m6seed('admin-uid', { role: 'admin' });
  const base = globalThis.fetch;
  globalThis.fetch = async (url, init) => {
    if (String(url).includes('/accounts:lookup')) return new Response('boom', { status: 500 });
    return base(url, init);
  };
  const r = await callApiTest(approveMod, { body: { action: 'list' }, headers: { authorization: 'Bearer ' + token({ user_id: 'admin-uid', role: 'admin' }) } });
  assert.equal(r.statusCode, 502);
  globalThis.fetch = base;
});

test('M-6 푸시 API: PUSH_REQUIRE_AUTH=1 에서 사용 중지된 계정의 토큰은 403 (구독 목록을 읽기 전에 막는다)', async () => {
  m6reset();
  const keys = require('web-push').generateVAPIDKeys();
  process.env.VAPID_PUBLIC_KEY = keys.publicKey; process.env.VAPID_PRIVATE_KEY = keys.privateKey;
  process.env.PUSH_REQUIRE_AUTH = '1';
  m6seed('uid-1001', { role: 'staff', zone: 'pitch', approved: true }, { disabled: true });
  const before = m6calls.length;
  const r = await callApiTest(pushMod, { body: { target: 'pitch', payload: { title: 'x', body: 'y' } }, headers: { authorization: 'Bearer ' + token({ user_id: 'uid-1001', role: 'staff', zone: 'pitch', approved: true }) } });
  assert.equal(r.statusCode, 403);
  assert.match(r.body.error, /사용이 중지된/);
  assert.equal(m6calls.filter(c => /push/.test(c.url)).length, 0, 'DB 구독 목록을 읽지 않았다');
  assert.ok(m6calls.length > before);
  delete process.env.PUSH_REQUIRE_AUTH;
});

test('M-6 푸시 API: 승인된 정상 계정은 상태 확인을 통과해 다음 단계(구독 목록)로 간다', async () => {
  m6reset();
  const keys = require('web-push').generateVAPIDKeys();
  process.env.VAPID_PUBLIC_KEY = keys.publicKey;
  process.env.VAPID_PRIVATE_KEY = keys.privateKey;
  process.env.PUSH_REQUIRE_AUTH = '1';
  m6seed('uid-2002', { role: 'staff', zone: 'pitch', approved: true });
  const r = await callApiTest(pushMod, { body: { target: 'pitch', payload: { title: 'x', body: 'y' } }, headers: { authorization: 'Bearer ' + token({ user_id: 'uid-2002', role: 'staff', zone: 'pitch', approved: true }) } });
  // 상태 확인을 통과하면 구독 목록 읽기로 넘어간다(테스트 fetch 는 RTDB 를 흉내내지 않으므로 500 이지만, 403 은 아니다)
  assert.notEqual(r.statusCode, 403);
  delete process.env.PUSH_REQUIRE_AUTH;
});
