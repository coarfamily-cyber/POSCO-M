// 실행: NODE_PATH=<jsdom 설치 경로> node --test tests/carry-alert-mute-20261216.test.js
// 2026-12-16 수뽕 님 지시 [#49725] "이월된건 알림 보내지마"
//   증상: 새벽 04:23 에 자정 자동 이월(rollover)이 어제 남은 작업 5건을 오늘 날짜 카드로 만들자,
//         대시보드가 그 카드를 '새 작업지시'로 보고 토스트·소리·진동·시스템 알림을 띄웠다.
//   규칙: 이월로 만들어진 카드(carryFrom·carryCount·carried·원래 날짜가 오늘보다 이전)는
//         · 화면 알림(jisuTriggerAlert: 토스트·차임벨·진동·showSystemNotification) 0
//         · 서버 푸시(jisuSendNtfy → POST /api/push: Web Push·ntfy) 0
//         · 오래 이월 독촉 푸시(maybeNotifyOverdue) 0
//   보존: 일반 신규 작업지시·긴급·공지 알림, 07:00/17:00 비서실장 통화, 08:00/18:00 정기 스케줄 푸시,
//         카드·배지·지도 핑크 이월 표시·이월 창은 예전 그대로.
// jsdom + 가짜 Firebase + 가짜 IndexedDB. 운영 DB·Web Push·ntfy 로 나가지 않는다(실제 알림 금지).
const fs = require('fs');
const path = require('path');
const assert = require('assert/strict');
const { test } = require('node:test');
const { JSDOM, VirtualConsole } = require('jsdom');
require('./integration/late-noise');
const quietWindow = require('./integration/quiet-window');
const { makeFakeFirebase } = require('./integration/fakefb');
const fidb = require('fake-indexeddb');

const ROOT = path.join(__dirname, '..');
const FILE = process.argv[2] && !process.argv[2].endsWith('.test.js') ? process.argv[2] : path.join(ROOT, 'JISU', 'index.html');
const html = fs.readFileSync(FILE, 'utf8');
const sw = fs.readFileSync(path.join(ROOT, 'JISU', 'sw.js'), 'utf8');
const KEY = 'jisu-commands-v1';
const BUILD = (html.match(/<meta name="jisu-build" content="(\d{12})">/) || [])[1];
const sleep = ms => new Promise(r => setTimeout(r, ms));
const today = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Seoul', year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date());
const NOW = today.slice(5, 7) + '. ' + today.slice(8, 10) + '. 09:00';
const yday = (() => { const d = new Date(); d.setDate(d.getDate() - 1); return new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Seoul', year: 'numeric', month: '2-digit', day: '2-digit' }).format(d); })();

/* ───────── ① 소스 사양(정적) ───────── */
test('① 소스 — 이월 판정 함수가 첫 스크립트에 있고, 알림 두 갈래(화면·서버)와 독촉 푸시가 모두 그 판정을 쓴다', () => {
  assert.ok(BUILD, 'jisu-build 를 찾지 못했다');
  assert.match(sw, new RegExp('jisu-sw ' + BUILD), 'sw.js 머리말이 이번 빌드가 아니다');
  /* 판정 함수 — 첫 <script>(KST 날짜 유틸) 안, 알림 함수들보다 앞 */
  const def = html.indexOf('window.jisuIsCarryAlertItem = function (x) {');
  const trig = html.indexOf('window.jisuTriggerAlert=function(item){');
  const ntfy = html.indexOf('window.jisuSendNtfy=function(rec){');
  const firstScriptEnd = html.indexOf('</script>');
  assert.ok(def > 0, 'window.jisuIsCarryAlertItem 이 없다');
  assert.ok(def < firstScriptEnd, '이월 판정 함수가 첫 스크립트 밖에 있다(다른 스크립트가 쓰기 전에 정의돼야 한다)');
  assert.ok(trig > def && ntfy > def, '이월 판정 함수가 알림 함수보다 뒤에 있다');
  ['carryFrom', 'carryCount', 'carried', 'origDay'].forEach(f => {
    assert.ok(html.slice(def, def + 1200).indexOf(f) > 0, '이월 판정에 ' + f + ' 가 없다');
  });
  /* ② 화면 알림 — jisuTriggerAlert 첫 줄에서 막는다 */
  const trigBody = html.slice(trig, html.indexOf('/* 무료 Web Push', trig));
  assert.match(trigBody, /if\(!item\) return;\s*\/\*[\s\S]*?\*\/\s*if\(window\.jisuIsCarryAlertItem && window\.jisuIsCarryAlertItem\(item\)\) return;/,
    'jisuTriggerAlert 가 이월 카드를 막지 않는다');
  /* ③ 서버 푸시 — jisuSendNtfy 첫 줄에서 막는다 */
  const ntfyBody = html.slice(ntfy, html.indexOf('})();', ntfy));
  assert.match(ntfyBody, /if\(!rec\) return;\s*\/\*[\s\S]*?\*\/\s*if\(window\.jisuIsCarryAlertItem && window\.jisuIsCarryAlertItem\(rec\)\) return;/,
    'jisuSendNtfy 가 이월 항목을 막지 않는다');
  assert.match(ntfyBody, /fetch\(VERCEL_PUSH_URL/, '정상 항목의 푸시 발송 경로가 사라졌다');
  /* ④ 새 카드 감지(renderCards) — 부르기 전에 한 번 더 본다 */
  assert.match(html, /const carryNoAlert=!!\(window\.jisuIsCarryAlertItem && window\.jisuIsCarryAlertItem\(x\)\);\s*\n\s*if\(matchZone && !carryNoAlert && window\.jisuTriggerAlert && !window\.jisuSuppressAlert\) window\.jisuTriggerAlert\(x\);/,
    'renderCards 새 카드 감지가 이월 카드를 걸러내지 않는다');
  /* ⑤ 오래 이월 독촉 푸시 — 보내지 않는다(지문 기억은 유지) */
  const s0 = html.indexOf('var OVERDUE_NOTIFY_FP_KEY');
  const s1 = html.indexOf('function clearAllTimers', s0);
  const block = html.slice(s0, s1);
  assert.ok(s0 > 0 && s1 > s0, 'maybeNotifyOverdue 블록을 찾지 못했다');
  assert.equal(block.indexOf('window.jisuSendNtfy('), -1, '오래 이월 독촉 푸시가 아직 나간다');
  assert.match(block, /rememberOverdueFp\(fp\);\s*\n\s*rememberSharedOverdueFp\(fp\);\s*\n\s*\/\*[\s\S]*?이월[\s\S]*?\*\/\s*\n\s*return;/,
    '독촉 푸시 자리에 "보내지 않는다" 규칙이 없다');
  /* 안전장치·유예·중복 판정은 그대로 */
  assert.match(block, /if\(!overdueNotifyAllowed\(\)\)\{/, '미동기화 기기 차단이 사라졌다');
  assert.match(block, /if\(Date\.now\(\) - OVERDUE_NOTIFY_BOOT_AT < OVERDUE_NOTIFY_WARMUP_MS\) return;/, '10초 유예가 사라졌다');
  /* ⑥ 보존 — 정상 등록 알림 경로와 예약 반영 알림은 그대로 */
  assert.match(html, /if\(window\.jisuSendNtfy\) window\.jisuSendNtfy\(_amPm\.length > 1 \? Object\.assign\(\{\}, rec, \{ text:norm \}\) : rec\);/, '직접 등록 알림이 사라졌다');
  assert.match(html, /window\.jisuApplySchedules=function\(today,opts\)\{ return apply\(today,Object\.assign\(\{\},opts\|\|\{\},\{notify:true\}\)\); \};/, '직접 등록 예약 반영 래퍼가 바뀌었다');
  /* 07/17시 통화·08/18시 스케줄 푸시가 쓰는 서버 경로는 손대지 않는다 */
  assert.match(sw, /self\.addEventListener\('push'/, 'sw.js 푸시 수신이 사라졌다');
  assert.ok(html.indexOf('cbCallStart') > 0, '비서실장 전화 버튼이 없다');
});

/* ───────── ② 판정 함수 자체 ───────── */
const opened = [];
function softClose(w) {
  try { w.__jisuClosed = true; } catch (_) { }
  try { (w.__jisuTimers || new Set()).forEach(id => { try { w.clearTimeout(id); w.clearInterval(id); } catch (_) { } }); } catch (_) { }
  try { (w.__jisuTimers || new Set()).clear(); } catch (_) { }
}
if (typeof test.after === 'function') test.after(async () => {
  opened.forEach(softClose); await sleep(150);
  opened.forEach(w => quietWindow.stop(w)); await sleep(100);
  quietWindow.closeAll(); await sleep(150);
});

function carryRec(id, target, text, extra) {
  return Object.assign({ id, target, kind: 'instruction', text, at: NOW, day: today, carryFrom: 'src-' + id, carryCount: 1, origDay: yday }, extra || {});
}
function plainRec(id, target, text, extra) {
  return Object.assign({ id, target, kind: 'instruction', text, at: NOW, day: today }, extra || {});
}

async function load(seedCmds) {
  const errors = [];
  const vc = new VirtualConsole();
  const envOnly = m => /Not implemented: (HTMLCanvasElement\.prototype\.getContext|window\.scrollTo)/.test(m);
  vc.on('jsdomError', e => { const m = String(e.message || e); if (!envOnly(m)) errors.push('jsdom: ' + m.slice(0, 200)); });
  vc.on('error', (...a) => { const m = a.map(String).join(' '); if (!envOnly(m)) errors.push('error: ' + m.slice(0, 200)); });
  const fake = makeFakeFirebase();
  const seed = {
    [KEY]: JSON.stringify(seedCmds),
    'jisu-memos-v1': '[]',
    'jisu-env-log-v1': '[]',
    'jisu-env-v1': JSON.stringify({ ack: {} })
  };
  const dom = new JSDOM(html, {
    url: 'https://jisu.test/POSCO-M/JISU/index.html',
    runScripts: 'dangerously', pretendToBeVisual: true, virtualConsole: vc,
    beforeParse(w) {
      quietWindow.install(w);
      w.firebase = fake.firebase;
      w.indexedDB = fidb.indexedDB;
      ['IDBKeyRange', 'IDBObjectStore', 'IDBIndex', 'IDBCursor', 'IDBCursorWithValue', 'IDBDatabase', 'IDBTransaction', 'IDBRequest', 'IDBOpenDBRequest', 'IDBFactory', 'IDBVersionChangeEvent'].forEach(n => { if (fidb[n]) w[n] = fidb[n]; });
      w.alert = () => { };
      w.confirm = () => true;
      w.matchMedia = w.matchMedia || (() => ({ matches: false, addListener() { }, removeListener() { }, addEventListener() { }, removeEventListener() { } }));
      w.ResizeObserver = w.ResizeObserver || class { observe() { } unobserve() { } disconnect() { } };
      w.IntersectionObserver = w.IntersectionObserver || class { observe() { } unobserve() { } disconnect() { } };
      w.scrollTo = () => { };
      w.URL.createObjectURL = () => 'blob:fake-url';
      w.URL.revokeObjectURL = () => { };
      /* 푸시 알림 — 실제 발송 없이 호출만 기록한다 */
      w.__notifs = [];
      class FakeNotification {
        constructor(title, opt) { w.__notifs.push({ title: String(title), body: String((opt && opt.body) || ''), at: Date.now() }); }
        static requestPermission() { return Promise.resolve('granted'); }
      }
      FakeNotification.permission = 'granted';
      w.Notification = FakeNotification;
      /* /api/push 호출 기록 — 네트워크로 나가지 않는다 */
      w.__pushCalls = [];
      w.fetch = (url, opt) => {
        try { if (String(url).indexOf('/api/push') >= 0) w.__pushCalls.push({ url: String(url), body: String((opt && opt.body) || '') }); } catch (_) { }
        return Promise.resolve({ ok: true, status: 200, json: () => Promise.resolve({}), text: () => Promise.resolve('') });
      };
      w.XMLHttpRequest = class { open() { } send() { } setRequestHeader() { } addEventListener() { } };
      w.JISU_SCHEDULE_APPLY_TIME = { hour: 23, minute: 59 };
      w.__jisuClosed = false; w.__jisuTimers = new Set();
      const _st = w.setTimeout.bind(w), _si = w.setInterval.bind(w);
      w.setTimeout = (fn, ms, ...a) => { const id = _st(() => { w.__jisuTimers.delete(id); if (!w.__jisuClosed) fn(...a); }, ms); w.__jisuTimers.add(id); return id; };
      w.setInterval = (fn, ms, ...a) => { const id = _si(() => { if (!w.__jisuClosed) fn(...a); }, ms); w.__jisuTimers.add(id); return id; };
      if (w.requestAnimationFrame) { const _raf = w.requestAnimationFrame.bind(w); w.requestAnimationFrame = fn => { const id = _raf(t => { w.__jisuTimers.delete(id); if (!w.__jisuClosed) fn(t); }); w.__jisuTimers.add(id); return id; }; }
      Object.entries(seed).forEach(([k, v]) => w.localStorage.setItem(k, v));
    }
  });
  opened.push(dom.window);
  await sleep(1700);
  return { w: dom.window, dom, errors };
}

const toast = w => w.document.getElementById('jisuAlertToast');
const toastText = w => (toast(w) ? toast(w).textContent.replace(/\s+/g, ' ').trim() : '');
const cmds = w => JSON.parse(w.localStorage.getItem(KEY) || '[]');
const pushCmd = (w, rec) => { const all = cmds(w); all.push(rec); w.localStorage.setItem(KEY, JSON.stringify(all)); };

test('② 이월 판정 — rollover·잔량 이월·날짜 변경으로 만든 카드만 true', async () => {
  const { w } = await load([plainRec('base1', 'outbound', '출고 RAS-2 10 TON')]);
  const f = w.jisuIsCarryAlertItem;
  assert.equal(typeof f, 'function', 'jisuIsCarryAlertItem 이 전역에 없다');
  /* 이월 카드 */
  assert.equal(f(carryRec('c1', 'outbound', '출고 RAS-2 4 TON')), true, 'carryFrom 이 있는 카드를 이월로 보지 않는다');
  assert.equal(f({ id: 'c2', target: 'inbound', kind: 'instruction', text: '입고 3 TON', day: today, carryCount: 2 }), true, 'carryCount 만 있는 카드를 이월로 보지 않는다');
  assert.equal(f({ id: 'c3', target: 'inbound', text: '입고 3 TON', day: today, carried: true }), true, 'carried 만 있는 카드를 이월로 보지 않는다');
  assert.equal(f({ id: 'c4', target: 'pitch', text: '피치 2 PLT', day: today, origDay: yday }), true, '원래 날짜가 어제인 카드를 이월로 보지 않는다');
  /* 일반 카드 — 공지·긴급·예약 반영 카드 포함 */
  assert.equal(f(plainRec('n1', 'outbound', '출고 10 TON')), false, '일반 작업지시를 이월로 본다');
  assert.equal(f({ id: 'n2', target: '*', kind: 'notice', text: '안전 공지', day: today }), false, '공지를 이월로 본다');
  assert.equal(f({ id: 'n3', target: 'outbound', text: '출고 1 TON', day: today, urgent: true }), false, '긴급 작업을 이월로 본다');
  assert.equal(f({ id: 'n4', target: 'outbound', text: '예약에서 온 작업', day: today, sched: today, origDay: today }), false, '오늘 예약에서 온 카드를 이월로 본다');
  assert.equal(f(null), false, 'null 에서 예외가 난다');
  assert.equal(f({}), false, '빈 객체를 이월로 본다');
});

test('③ jsdom — 이월 카드가 새로 들어와도 토스트·시스템 알림·푸시가 없고, 일반 작업지시는 예전처럼 알린다', async () => {
  const { w, errors } = await load([plainRec('base1', 'outbound', '출고 RAS-2 10 TON')]);
  /* 이 앱의 알림 함수가 실제로 불렸는지 세는 래퍼 */
  const real = w.jisuTriggerAlert;
  const calls = [];
  w.jisuTriggerAlert = function (item) { calls.push(item && item.id); return real.apply(this, arguments); };

  /* ── 이월 카드 5건(04:23 rollover 상황) ── */
  w.__notifs.length = 0; w.__pushCalls.length = 0; calls.length = 0;
  const oldToast = toast(w); if (oldToast) oldToast.remove();
  ['c_a', 'c_b', 'c_c', 'c_d', 'c_e'].forEach((id, i) => pushCmd(w, carryRec(id, ['outbound', 'inbound', 'packaging', 'production-a', 'environment'][i], '이월 잔량 ' + (i + 1) + ' TON')));
  w.jisuCmdRender();
  await sleep(120);
  assert.equal(calls.length, 0, '이월 카드에 jisuTriggerAlert 를 불렀다: ' + calls.join(','));
  assert.equal(toast(w), null, '이월 카드에 토스트가 떴다: ' + toastText(w));
  assert.equal(w.__notifs.length, 0, '이월 카드에 시스템 알림이 나갔다: ' + JSON.stringify(w.__notifs));
  assert.equal(w.__pushCalls.length, 0, '이월 카드에 서버 푸시가 나갔다: ' + JSON.stringify(w.__pushCalls));

  /* ── 일반 신규 작업지시 1건 ── */
  w.__notifs.length = 0; w.__pushCalls.length = 0; calls.length = 0;
  pushCmd(w, plainRec('new1', 'outbound', '출고 신규 6 TON'));
  w.jisuCmdRender();
  await sleep(200);
  assert.deepEqual(calls, ['new1'], '일반 신규 작업지시에 jisuTriggerAlert 를 부르지 않았다: ' + JSON.stringify(calls));
  assert.ok(toast(w), '일반 신규 작업지시에 토스트가 없다');
  assert.match(toastText(w), /새 작업지시/, '토스트 제목이 다르다: ' + toastText(w));
  assert.match(toastText(w), /출고 신규 6 TON/, '토스트 본문이 다르다: ' + toastText(w));
  assert.equal(w.__notifs.length, 1, '일반 신규 작업지시에 시스템 알림이 1건 나가지 않았다: ' + JSON.stringify(w.__notifs));
  assert.match(String(w.__notifs[0].title || ''), /새 작업지시/, '시스템 알림 제목이 다르다');

  /* ── 서버 푸시 — 이월 rec 은 0, 일반 rec 은 1 ── */
  w.__pushCalls.length = 0;
  w.jisuSendNtfy(carryRec('pc1', 'inbound', '입고 이월 3 TON'));
  w.jisuSendNtfy({ id: 'pc2', target: 'inbound', text: '입고 이월 3 TON', day: today, carryCount: 2, carryFrom: 'x' });
  await sleep(60);
  assert.equal(w.__pushCalls.length, 0, '이월 항목이 서버 푸시로 나갔다: ' + JSON.stringify(w.__pushCalls));
  w.jisuSendNtfy(plainRec('pn1', 'inbound', '입고 신규 5 TON'));
  await sleep(80);
  assert.equal(w.__pushCalls.length, 1, '일반 항목의 서버 푸시가 나가지 않았다: ' + JSON.stringify(w.__pushCalls));
  assert.match(w.__pushCalls[0].body, /입고 신규 5 TON/, '푸시 본문이 다르다: ' + w.__pushCalls[0].body);
  assert.match(w.__pushCalls[0].url, /posco-m\.vercel\.app\/api\/push/, '푸시 주소가 바뀌었다: ' + w.__pushCalls[0].url);

  assert.deepEqual(errors, [], '콘솔 오류: ' + errors.join(' | '));
});

test('④ jsdom — 예약 반영 경로에서 이월로 넘어온 카드는 푸시가 나가지 않는다', async () => {
  const { w } = await load([plainRec('base1', 'outbound', '출고 RAS-2 10 TON')]);
  w.__pushCalls.length = 0;
  /* [날짜 변경]으로 만든 예약(schToCmds 가 carryFrom·carryCount 를 승계)이 오늘로 반영되는 상황 */
  const sch = (id, carry) => Object.assign({ id, date: today, target: 'outbound', kind: 'instruction', text: '출고 잔량 이월 ' + id, created: NOW }, carry || {});
  w.localStorage.setItem('jisu-schedule-v1', JSON.stringify([
    sch('sc1', { carryFrom: 'src1', carryCount: 2, origDay: yday }),
    sch('sc2', {})
  ]));
  w.jisuApplySchedules(today, { immediateToday: true });
  await sleep(120);
  const pushed = w.__pushCalls.map(c => String(c.body));
  assert.equal(pushed.length, 1, '예약 반영 푸시가 ' + pushed.length + '건 나갔다(이월 1건은 빠지고 일반 1건만 나가야 한다): ' + JSON.stringify(pushed));
  assert.match(pushed[0], /출고 잔량 이월 sc2/, '일반 예약의 푸시가 나가지 않았다: ' + pushed[0]);
  assert.ok(!pushed[0].includes('sc1'), '이월 예약이 푸시로 나갔다: ' + pushed[0]);
});

test('⑤ 오래 이월 독촉 푸시 — 정상 세션이어도 보내지 않고, 지문만 남긴다', () => {
  const start = html.indexOf('var OVERDUE_NOTIFY_FP_KEY');
  const end = html.indexOf('function clearAllTimers', start);
  assert.ok(start > 0 && end > start, 'maybeNotifyOverdue 블록을 찾지 못했다');
  const block = html.slice(start, end);
  const sent = [];
  const store = {};
  const listeners = {};
  const clock = { t: 0 };
  const windowStub = {
    jisuSendNtfy: rec => sent.push(rec),
    addEventListener: (name, fn) => { listeners[name] = fn; },
    firebase: { auth: () => ({ currentUser: { uid: 'admin:jisu' }, onAuthStateChanged: () => () => { } }) },
    JISU_SYNC_STATE: { at: 1, denied: 0, units: 11, ready: 11, keys: { 'jisu-commands-v1': 1, 'jisu-env-v1': 1, 'jisu-env-log-v1': 1 } }
  };
  const api = new Function('localStorage', 'window', 'Date', 'console', block +
    ';return {maybeNotifyOverdue:maybeNotifyOverdue,FP_KEY:OVERDUE_NOTIFY_FP_KEY,SYNC_KEY:OVERDUE_NOTIFY_FP_SYNC_KEY};')(
    { getItem: k => (Object.prototype.hasOwnProperty.call(store, k) ? store[k] : null), setItem: (k, v) => { store[k] = String(v); }, removeItem: k => { delete store[k]; } },
    windowStub,
    { now: () => clock.t },
    { info: () => { }, warn: () => { }, log: () => { } });
  clock.t = 60000;
  api.maybeNotifyOverdue({ list: [{ key: 'outbound', name: '출고 (OUTBOUND)', level: 'danger', badge: '위험', text: '9일째 이월 · 12 TON 미처리' }] });
  assert.equal(sent.length, 0, '오래 이월 독촉 푸시가 아직 나간다: ' + JSON.stringify(sent));
  assert.ok(store[api.FP_KEY], '기기 지문을 남기지 않았다');
  assert.ok(store[api.SYNC_KEY], '공유 지문을 남기지 않았다');
  /* 같은 상태로 또 돌아도 조용하다 */
  api.maybeNotifyOverdue({ list: [{ key: 'outbound', name: '출고 (OUTBOUND)', level: 'danger', badge: '위험', text: '9일째 이월 · 12 TON 미처리' }] });
  assert.equal(sent.length, 0, '두 번째 호출에서 푸시가 나갔다');
});
