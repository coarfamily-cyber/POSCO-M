// 실행: node --test tests/overdue-push-guard-20261213.test.js
// 2026-12-13 수뽕 님 지시 — "미동기화 기기 푸시 차단 안전장치" 배포.
//   12-13 08:00 사고: 12-11 보안 잠금 전에 로그인해 둔 기기가 Firebase 토큰 없이(구독 권한 거부)
//   옛 localStorage 상태로 `target:'*'` 긴급 푸시(포장 2동 이월 2건 · 환경 5일+ 미청소 7곳)를 보냈다.
//   실제 RTDB(`jisu-commands-v1`·`jisu-env-log-v1`)는 0건이었다.
//   → maybeNotifyOverdue 는 ① Firebase 로그인 토큰 ② 서버 RTDB 스냅샷(이월 판정에 쓰는 키)
//     ③ 그 뒤로 권한 거부 없음 ④ `jisu:auth-missing` 없음 — 네 가지가 모두 확인된 기기에서만 보낸다.
//      기존 10초 유예(OVERDUE_NOTIFY_WARMUP_MS)·기기 기억/공유 지문 중복 방지는 그대로.
// 2026-12-16 수뽕 님 지시 "이월된건 알림 보내지마" [#49725] — 위 네 조건을 모두 통과해도
//   이월 건 독촉 푸시 자체를 보내지 않는다(지문만 남긴다). 화면의 구역 경고·비서실장 결론은 그대로.
// jsdom + 가짜 Firebase + 로컬 JISU 스크립트만. 운영 DB·Gemini·Web Push 로 나가지 않는다(실제 알림 금지).
const fs = require('fs');
const path = require('path');
const assert = require('assert/strict');
const { test } = require('node:test');
const { JSDOM, VirtualConsole, ResourceLoader } = require('jsdom');
require('./integration/late-noise');
const quietWindow = require('./integration/quiet-window');
const { makeFakeFirebase } = require('./integration/fakefb');
const fidb = require('fake-indexeddb');

const ROOT = path.join(__dirname, '..');
const FILE = process.argv[2] && !process.argv[2].endsWith('.test.js') ? process.argv[2] : path.join(ROOT, 'JISU', 'index.html');
const html = fs.readFileSync(FILE, 'utf8');
const sleep = ms => new Promise(r => setTimeout(r, ms));
const BUILD = (html.match(/<meta name="jisu-build" content="(\d{12})">/) || [])[1];

/* ───────── ① 소스 사양(정적) ───────── */
test('① 소스 — 동기화 계층이 서버 스냅샷 시각을 남기고, maybeNotifyOverdue 가 그 기록 + Firebase 로그인을 먼저 본다', () => {
  assert.ok(BUILD, 'jisu-build 를 찾지 못했다');
  /* 동기화 계층: 기록만 하고 화면 동작은 그대로 */
  assert.match(html, /var SERVER_SYNC=\{ at:0, denied:0, units:0, ready:0, keys:\{\} \};/, 'SERVER_SYNC 기록 객체가 없다');
  assert.match(html, /try\{ window\.JISU_SYNC_STATE=SERVER_SYNC; \}catch\(_\)\{\}/, 'JISU_SYNC_STATE 로 노출되지 않는다');
  assert.match(html, /function markServerSync\(k\)\{[\s\S]{0,220}SERVER_SYNC\.keys\[kk\]=t;/, '스냅샷 키별 시각을 남기지 않는다');
  const syncBlock = html.slice(html.indexOf('SYNC-V2-BEGIN'), html.indexOf('/* ---------- 4) 사진'));
  assert.ok(syncBlock.length > 1000, '동기화 블록을 찾지 못했다');
  /* 값 스냅샷 콜백(첫 응답·이후 갱신)과 잠들었다 깬 뒤 재확인이 모두 기록한다 */
  assert.match(syncBlock, /listenDb\(db\.ref\(pathOf\(k\)\),'value',function\(snap\)\{\s*\n\s*markServerSync\(k\);/, 'startUnit 값 스냅샷이 기록하지 않는다');
  assert.match(syncBlock, /\.once\('value'\)\.then\(function\(snap\)\{\s*\n\s*markServerSync\(k\);/, 'recheckServer 재확인이 기록하지 않는다');
  assert.match(syncBlock, /markDbDenied\(err\); markServerDenied\(err\);/, '구독 실패에서 권한 거부를 기록하지 않는다');
  assert.match(syncBlock, /function markServerDenied\(err\)\{[\s\S]{0,260}PERMISSION_DENIED/, 'PERMISSION_DENIED 만 거부로 보지 않는다');
  assert.match(syncBlock, /SERVER_SYNC\.at=0; SERVER_SYNC\.units=0; SERVER_SYNC\.ready=0; SERVER_SYNC\.keys=\{\};/, '로그아웃(동기화 중지) 때 기록을 지우지 않는다');
  /* 안전장치 함수 */
  assert.match(html, /var OVERDUE_NOTIFY_SYNC_KEYS = \['jisu-commands-v1', 'jisu-env-v1', 'jisu-env-log-v1'\];/, '이월 판정 동기화 키 목록이 없다');
  assert.match(html, /function overdueSyncConfirmed\(\)\{/, 'overdueSyncConfirmed 가 없다');
  assert.match(html, /function overdueNotifyAllowed\(\)\{/, 'overdueNotifyAllowed 가 없다');
  assert.match(html, /if\(!user\) return false;/, 'Firebase 로그인(토큰) 없음 차단이 없다');
  assert.match(html, /if\(overdueAuthMissing\) return false;/, 'jisu:auth-missing 차단이 없다');
  assert.match(html, /window\.addEventListener\('jisu:auth-missing', function\(\)\{ overdueAuthMissing = true; \}\);/, 'jisu:auth-missing 을 듣지 않는다');
  assert.match(html, /if\(denied >= at\) return false;/, '마지막 스냅샷 뒤 권한 거부 차단이 없다');
  /* 순서 — 기존 10초 유예 다음, 지문 중복 판정 앞 */
  const warm = html.indexOf('if(Date.now() - OVERDUE_NOTIFY_BOOT_AT < OVERDUE_NOTIFY_WARMUP_MS) return;');
  const gate = html.indexOf('if(!overdueNotifyAllowed()){');
  const dedup = html.indexOf('if(fp === lastOverdueFp() || fp === sharedOverdueFp()){ rememberOverdueFp(fp); return; }');
  assert.ok(warm > 0 && gate > warm && dedup > gate, '유예 → 안전장치 → 지문 중복 순서가 아니다');
  /* 기존 로직 보존 */
  assert.match(html, /var OVERDUE_NOTIFY_WARMUP_MS = 10000;/, '10초 유예가 사라졌다');
  assert.match(html, /var OVERDUE_NOTIFY_FP_SYNC_KEY = 'jisu-overdue-ntfy-fp-v1';/, '공유 지문 키가 사라졌다');
  const stateKeys = (html.match(/var STATE_KEYS=\[([^\]]*)\];/) || [])[1] || '';
  assert.ok(stateKeys.indexOf("'jisu-overdue-ntfy-fp-v1'") >= 0, '공유 지문이 STATE_KEYS 에서 빠졌다');
  /* 진단 노출 */
  ['overdueNotifyAllowed: overdueNotifyAllowed,', 'overdueSyncConfirmed: overdueSyncConfirmed,', 'syncState: function(){ return window.JISU_SYNC_STATE; },'].forEach(s => {
    assert.ok(html.includes(s), '__jisuZoneDebate 진단에 없다: ' + s);
  });
  const swTag = (require('fs').readFileSync(require('path').join(__dirname, '..', 'JISU', 'sw.js'), 'utf8').match(/jisu-sw (\d{12})/) || [])[1];
  const metaTag = (html.match(/<meta name="jisu-build" content="(\d{12})">/) || [])[1];
  assert.ok(/^\d{12}$/.test(metaTag || ''), '빌드 꼬리표(meta)가 없다');
  assert.equal(metaTag, swTag, 'index.html 과 sw.js 빌드 꼬리표가 다르다');
});

/* ───────── ② 샌드박스: 차단/허용 판정 ───────── */
function guardSandbox(opt) {
  opt = opt || {};
  const start = html.indexOf('var OVERDUE_NOTIFY_FP_KEY');
  const end = html.indexOf('function clearAllTimers', start);
  assert.ok(start > 0 && end > start, 'maybeNotifyOverdue 블록을 찾지 못했다');
  const block = html.slice(start, end);
  const sent = [];
  const store = Object.assign({}, opt.store || {});
  const clock = { t: opt.bootAt || 0 };
  const listeners = {};
  const authState = { user: opt.user === undefined ? { uid: 'admin:jisu' } : opt.user, cb: null };
  const windowStub = {
    jisuSendNtfy: rec => sent.push(rec),
    addEventListener: (name, fn) => { listeners[name] = fn; },
    firebase: {
      auth: () => ({
        get currentUser() { return authState.user; },
        onAuthStateChanged: cb => { authState.cb = cb; return () => { }; }
      })
    }
  };
  if (opt.sync !== null) windowStub.JISU_SYNC_STATE = opt.sync === undefined
    ? { at: 1, denied: 0, units: 11, ready: 11, keys: { 'jisu-commands-v1': 1, 'jisu-env-v1': 1, 'jisu-env-log-v1': 1 } }
    : opt.sync;
  if (!windowStub.firebase) delete windowStub.firebase;
  const DateStub = { now: () => clock.t };
  const consoleStub = { info: () => { }, warn: () => { }, log: () => { } };
  const api = new Function('localStorage', 'window', 'Date', 'console', block +
    ';return {maybeNotifyOverdue:maybeNotifyOverdue,overdueNotifyAllowed:overdueNotifyAllowed,' +
    'overdueSyncConfirmed:overdueSyncConfirmed,longOverdueZones:longOverdueZones,overdueFp:overdueFp,' +
    'FP_KEY:OVERDUE_NOTIFY_FP_KEY,SYNC_KEY:OVERDUE_NOTIFY_FP_SYNC_KEY,BOOT_AT:OVERDUE_NOTIFY_BOOT_AT};'
  )({
    getItem: k => (Object.prototype.hasOwnProperty.call(store, k) ? store[k] : null),
    setItem: (k, v) => { store[k] = String(v); },
    removeItem: k => { delete store[k]; }
  }, windowStub, DateStub, consoleStub);
  return { api, sent, store, clock, listeners, authState, windowStub };
}
const overdueState = () => ({ list: [
  { key: 'outbound', name: '출고 (OUTBOUND)', level: 'danger', badge: '위험', text: '9일째 이월 · 12 TON 미처리' }
] });
const READY_SYNC = { at: 1, denied: 0, units: 11, ready: 11, keys: { 'jisu-commands-v1': 1, 'jisu-env-v1': 1, 'jisu-env-log-v1': 1 } };

test('② Firebase 로그인 토큰이 없는 기기(보안 잠금 전 세션·캐시 전용)는 옛 상태로 쏘지 않는다', () => {
  const sb = guardSandbox({ user: null, sync: READY_SYNC });
  sb.clock.t = 60000;
  assert.equal(sb.api.overdueNotifyAllowed(), false, '로그인 없이 허용됐다');
  sb.api.maybeNotifyOverdue(overdueState());
  assert.equal(sb.sent.length, 0, 'Firebase 로그인이 없는데 푸시를 보냈다');
  assert.equal(sb.store[sb.api.FP_KEY], undefined, '차단됐는데 기기 지문을 써버렸다');
  assert.equal(sb.store[sb.api.SYNC_KEY], undefined, '차단됐는데 공유 지문을 써버렸다(다른 기기 정상 알림까지 막힌다)');
});

test('③ 서버 RTDB 스냅샷을 한 번도 못 받은 기기(구독 거부)는 쏘지 않는다', () => {
  /* 동기화 계층 자체가 없는 경우 */
  const none = guardSandbox({ sync: null });
  none.clock.t = 60000;
  assert.equal(none.api.overdueNotifyAllowed(), false, '동기화 기록이 없는데 허용됐다');
  none.api.maybeNotifyOverdue(overdueState());
  assert.equal(none.sent.length, 0, '동기화 기록이 없는데 푸시를 보냈다');

  /* 스냅샷은 없고 권한 거부만 있는 경우(at 0) */
  const deniedOnly = guardSandbox({ sync: { at: 0, denied: 50000, units: 11, ready: 0, keys: {} } });
  deniedOnly.clock.t = 60000;
  assert.equal(deniedOnly.api.overdueSyncConfirmed(), false, '스냅샷 0건인데 동기화 확인됐다');
  deniedOnly.api.maybeNotifyOverdue(overdueState());
  assert.equal(deniedOnly.sent.length, 0, '권한 거부 기기가 푸시를 보냈다');
});

test('④ 마지막 스냅샷 뒤에 권한이 거부됐거나, 이월 판정 키를 못 받았으면 쏘지 않는다', () => {
  const deniedAfter = guardSandbox({ sync: { at: 1000, denied: 2000, units: 11, ready: 11, keys: READY_SYNC.keys } });
  deniedAfter.clock.t = 60000;
  assert.equal(deniedAfter.api.overdueNotifyAllowed(), false, '거부가 뒤인데 허용됐다');

  const partial = guardSandbox({ sync: { at: 1000, denied: 0, units: 11, ready: 11, keys: { 'jisu-commands-v1': 1000 } } });
  partial.clock.t = 60000;
  assert.equal(partial.api.overdueNotifyAllowed(), false, '환경 키를 못 받았는데 허용됐다');
  partial.api.maybeNotifyOverdue(overdueState());
  assert.equal(partial.sent.length, 0, '일부 키만 동기화됐는데 푸시를 보냈다');
});

test('⑤ 정상 세션(로그인 + 서버 동기화)에서도 오래 이월 알림은 보내지 않는다 — 2026-12-16 "이월된건 알림 보내지마"', () => {
  const sb = guardSandbox({ sync: READY_SYNC });
  sb.clock.t = 60000;
  assert.equal(sb.api.overdueNotifyAllowed(), true, '정상 세션이 차단됐다');
  sb.api.maybeNotifyOverdue(overdueState());
  /* 2026-12-16 수뽕 님 지시 — 오래 이월 독촉도 이월 건에 대한 알림이라 보내지 않는다(화면 경고·비서실장 결론은 그대로). */
  assert.equal(sb.sent.length, 0, '이월 건인데 독촉 푸시를 보냈다');
  assert.ok(sb.store[sb.api.FP_KEY], '기기 지문을 남기지 않았다');
  assert.ok(sb.store[sb.api.SYNC_KEY], '공유 지문을 남기지 않았다');
  sb.clock.t = 120000;
  sb.api.maybeNotifyOverdue(overdueState());
  assert.equal(sb.sent.length, 0, '같은 이월 상태로 또 보냈다');
});

test('⑥ jisu:auth-missing(동기화 인증 만료)이 오면 쏘지 않고, 다시 로그인하면 풀린다', () => {
  const sb = guardSandbox({ sync: READY_SYNC });
  sb.clock.t = 60000;
  assert.equal(sb.api.overdueNotifyAllowed(), true, '처음부터 차단됐다');
  assert.ok(typeof sb.listeners['jisu:auth-missing'] === 'function', 'auth-missing 리스너가 없다');
  sb.listeners['jisu:auth-missing']();
  assert.equal(sb.api.overdueNotifyAllowed(), false, 'auth-missing 뒤에도 허용됐다');
  sb.api.maybeNotifyOverdue(overdueState());
  assert.equal(sb.sent.length, 0, '인증 만료 기기가 푸시를 보냈다');
  /* 다시 로그인(onAuthStateChanged user) → 허용 */
  assert.ok(typeof sb.authState.cb === 'function', 'onAuthStateChanged 를 붙이지 않았다');
  sb.authState.cb({ uid: 'admin:jisu' });
  assert.equal(sb.api.overdueNotifyAllowed(), true, '다시 로그인했는데 차단이 남아 있다');
  sb.api.maybeNotifyOverdue(overdueState());
  /* 2026-12-16 — 허용된 세션이어도 이월 건 알림은 나가지 않는다 */
  assert.equal(sb.sent.length, 0, '다시 로그인한 세션에서 이월 독촉 푸시를 보냈다');
});

test('⑦ 페이지를 연 직후 10초 유예는 그대로 — 그 사이에는 지문도 쓰지 않는다', () => {
  const sb = guardSandbox({ sync: READY_SYNC });
  sb.clock.t = 4000;
  sb.api.maybeNotifyOverdue(overdueState());
  assert.equal(sb.sent.length, 0, '로드 직후인데 푸시를 보냈다');
  assert.equal(sb.store[sb.api.SYNC_KEY], undefined, '로드 직후인데 공유 지문을 썼다');
});

/* ───────── ③ 실제 화면(jsdom) ───────── */
const opened = [];
function softClose(w) {
  try { w.__jisuClosed = true; } catch (_) { }
  try { (w.__jisuTimers || new Set()).forEach(id => { try { w.clearTimeout(id); w.clearInterval(id); } catch (_) { } }); } catch (_) { }
  try { (w.__jisuTimers || new Set()).clear(); } catch (_) { }
}
if (typeof test.after === 'function') test.after(async () => {
  opened.forEach(softClose); await new Promise(r => setTimeout(r, 150));
  opened.forEach(w => quietWindow.stop(w)); await new Promise(r => setTimeout(r, 100));
  quietWindow.closeAll(); await new Promise(r => setTimeout(r, 150));
});

class LocalLoader extends ResourceLoader {
  fetch(url) {
    try {
      const m = /\/POSCO-M\/JISU\/([\w.\-]+\.js)(?:\?.*)?$/.exec(String(url));
      if (m) return Promise.resolve(fs.readFileSync(path.join(ROOT, 'JISU', m[1])));
    } catch (_) { }
    return Promise.resolve(Buffer.from(''));
  }
}

const today = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Seoul', year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date());
const NOW = today.slice(5, 7) + '. ' + today.slice(8, 10) + '. 09:00';
function seedOverdue() {
  return [
    { id: 'o', target: 'outbound', kind: 'instruction', text: '출고 RAS-2 10 TON', at: NOW, day: today, working: true, startedAt: NOW },
    { id: 'k', target: 'packaging-d', kind: 'instruction', text: '3동 포장 12 TON', at: NOW, day: today, carryCount: 3, origDay: '2026-12-08' }
  ];
}

/* 필요하면 RTDB 구독을 PERMISSION_DENIED 로 끊는 가짜 Firebase */
function firebaseFor(opt) {
  opt = opt || {};
  const fake = makeFakeFirebase();
  const baseRef = fake.firebase.database().ref;
  const deniedDb = {
    ref(p) {
      const r = baseRef(p);
      return {
        on(ev, cb, err) { if (err) setTimeout(() => err({ code: 'PERMISSION_DENIED', message: 'Permission denied' }), 0); return cb; },
        off() { },
        once() { return r.once(); },
        set(v) { return r.set(v); },
        update(o) { return r.update(o); },
        transaction(fn, done) { return r.transaction(fn, done); }
      };
    }
  };
  const db = opt.denied ? deniedDb : fake.firebase.database();
  const user = opt.user === undefined ? { email: 'u@jisu.local', uid: 'admin:jisu', getIdToken: () => Promise.resolve('tok'), getIdTokenResult: () => Promise.resolve({ claims: { role: 'admin' }, token: 'tok' }) } : opt.user;
  const auth = {
    get currentUser() { return user; },
    onAuthStateChanged(cb) { setTimeout(() => cb(user), 0); return () => { }; },
    signOut() { return Promise.resolve(); }
  };
  const fb = {
    apps: [], initializeApp(cfg) { this.apps.push(cfg); return {}; },
    database() { return db; }
  };
  if (!opt.noAuth) fb.auth = () => auth;
  return { firebase: fb, fake };
}

async function load(opt) {
  opt = opt || {};
  const errors = [];
  const vc = new VirtualConsole();
  const envOnly = m => /Not implemented: (HTMLCanvasElement\.prototype\.getContext|window\.scrollTo|navigation)/.test(m);
  vc.on('jsdomError', e => { const m = String(e.message || e); if (!envOnly(m)) errors.push('jsdom: ' + m.slice(0, 200)); });
  vc.on('error', (...a) => { const m = a.map(String).join(' '); if (!envOnly(m)) errors.push('error: ' + m.slice(0, 200)); });
  const seeds = Object.assign({
    'jisu-commands-v1': JSON.stringify(seedOverdue()),
    'jisu-memos-v1': '[]',
    'jisu-env-log-v1': '[]',
    'jisu-env-v1': JSON.stringify({ ack: {} }),
    'jisu-gemini-key': 'test-gem-key'
  }, opt.seed || {});
  const fb = firebaseFor(opt);
  const dom = new JSDOM(html, {
    url: 'https://jisu.test/POSCO-M/JISU/index.html',
    runScripts: 'dangerously', pretendToBeVisual: true, virtualConsole: vc,
    resources: new LocalLoader(),
    beforeParse(w) {
      quietWindow.install(w);
      try { Object.defineProperty(w, 'innerWidth', { value: 1920, configurable: true, writable: true }); } catch (_) { }
      w.__JISU_DEBATE_PACE = { type: 6, gap: 120 };
      w.__JISU_DEBATE_IGNORE_HOURS = true;
      w.__jisuCalls = [];
      w.fetch = (url) => {
        w.__jisuCalls.push(String(url));
        return Promise.resolve({ ok: true, status: 200, json: () => Promise.resolve({}), text: () => Promise.resolve('') });
      };
      w.XMLHttpRequest = class { open() { } send() { } setRequestHeader() { } addEventListener() { } };
      w.JISU_SCHEDULE_APPLY_TIME = { hour: 23, minute: 59 };
      w.firebase = fb.firebase;
      w.indexedDB = fidb.indexedDB;
      ['IDBKeyRange', 'IDBObjectStore', 'IDBIndex', 'IDBCursor', 'IDBCursorWithValue', 'IDBDatabase', 'IDBTransaction', 'IDBRequest', 'IDBOpenDBRequest', 'IDBFactory', 'IDBVersionChangeEvent'].forEach(n => { if (fidb[n]) w[n] = fidb[n]; });
      w.alert = () => { };
      w.confirm = () => true;
      w.matchMedia = q => ({ matches: false, media: q || '', onchange: null, addListener() { }, removeListener() { }, addEventListener() { }, removeEventListener() { }, dispatchEvent() { return false; } });
      w.ResizeObserver = w.ResizeObserver || class { observe() { } unobserve() { } disconnect() { } };
      w.IntersectionObserver = w.IntersectionObserver || class { observe() { } unobserve() { } disconnect() { } };
      w.scrollTo = () => { };
      w.URL.createObjectURL = () => 'blob:fake-url';
      w.URL.revokeObjectURL = () => { };
      w.__jisuClosed = false; w.__jisuTimers = new Set();
      const _st = w.setTimeout.bind(w), _si = w.setInterval.bind(w);
      w.setTimeout = (fn, ms, ...a) => { const id = _st(() => { w.__jisuTimers.delete(id); if (!w.__jisuClosed) fn(...a); }, ms); w.__jisuTimers.add(id); return id; };
      w.setInterval = (fn, ms, ...a) => { const id = _si(() => { if (!w.__jisuClosed) fn(...a); }, ms); w.__jisuTimers.add(id); return id; };
      Object.entries(seeds).forEach(([k, v]) => w.localStorage.setItem(k, v));
    }
  });
  opened.push(dom.window);
  await sleep(opt.wait || 900);
  return { w: dom.window, errors };
}

test('⑧ 정상 로그인 기기 — 서버 스냅샷 시각이 기록되고 안전장치가 허용한다', async () => {
  const p = await load({});
  const w = p.w;
  try {
    assert.deepEqual(p.errors, [], p.errors.join(' | '));
    const d = w.__jisuZoneDebate;
    const st = d.syncState();
    assert.ok(st && st.at > 0, '서버 스냅샷 시각이 기록되지 않았다: ' + JSON.stringify(st));
    ['jisu-commands-v1', 'jisu-env-v1', 'jisu-env-log-v1'].forEach(k => {
      assert.ok(Number(st.keys[k] || 0) > 0, '서버에서 받은 키 기록이 없다: ' + k);
    });
    assert.ok(Number(st.ready) >= 3, '첫 스냅샷 수가 기록되지 않았다');
    assert.equal(st.denied, 0, '정상 세션인데 권한 거부가 기록됐다');
    assert.equal(d.overdueSyncConfirmed(), true, '동기화 확인이 false 다');
    assert.equal(d.overdueNotifyAllowed(), true, '정상 세션이 차단됐다');
    /* 서버가 0건(이월 없음)이면 아무것도 안 쏜다 */
    const sent = [];
    w.jisuSendNtfy = rec => sent.push(rec);
    d.maybeNotifyOverdue({ list: [{ key: 'inbound', name: '입고', level: 'ok', badge: '진행', text: '8 TON 진행' }] });
    assert.equal(sent.length, 0, '이월이 아닌데 푸시를 보냈다');
  } finally { softClose(w); }
});

test('⑨ Firebase 로그인 모듈이 없는(미인증) 기기 — 서버를 읽어도 푸시는 차단', async () => {
  const p = await load({ noAuth: true });
  const w = p.w;
  try {
    assert.deepEqual(p.errors, [], p.errors.join(' | '));
    const d = w.__jisuZoneDebate;
    assert.equal(d.overdueNotifyAllowed(), false, 'Firebase 로그인이 없는데 허용됐다');
    const sent = [];
    w.jisuSendNtfy = rec => sent.push(rec);
    d.maybeNotifyOverdue({ list: [
      { key: 'outbound', name: '출고 (OUTBOUND)', level: 'danger', badge: '위험', text: '9일째 이월 · 12 TON 미처리' }
    ] });
    assert.equal(sent.length, 0, '미인증 기기가 옛 상태로 푸시를 보냈다');
    assert.equal(w.localStorage.getItem('jisu-overdue-ntfy-fp-v1'), null, '차단됐는데 공유 지문을 썼다');
  } finally { softClose(w); }
});

test('⑩ 구독이 PERMISSION_DENIED 로 끊긴 기기 — 로그인은 있어도 동기화 확인이 false', async () => {
  const p = await load({ denied: true });
  const w = p.w;
  try {
    assert.deepEqual(p.errors, [], p.errors.join(' | '));
    const d = w.__jisuZoneDebate;
    const st = d.syncState();
    assert.ok(st.denied > 0, '권한 거부가 기록되지 않았다: ' + JSON.stringify(st));
    assert.equal(st.at, 0, '거부된 구독인데 스냅샷이 기록됐다');
    assert.equal(d.overdueSyncConfirmed(), false, '동기화 확인이 true 다');
    assert.equal(d.overdueNotifyAllowed(), false, '권한 거부 기기가 허용됐다');
    const sent = [];
    w.jisuSendNtfy = rec => sent.push(rec);
    d.maybeNotifyOverdue({ list: [
      { key: 'packaging-d', name: '포장 3동', level: 'danger', badge: '위험', text: '이월 2건 · 미완료 2건' }
    ] });
    assert.equal(sent.length, 0, '권한 거부 기기가 푸시를 보냈다');
  } finally { softClose(w); }
});
