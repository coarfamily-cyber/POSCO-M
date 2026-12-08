// 실행: node --test tests/badge-and-zone-batch-confirm-20261208.test.js
//        (개별 실행: node tests/badge-and-zone-batch-confirm-20261208.test.js JISU/index.html)
// 2026-12-08 수뽕 님 지시 — 두 가지
//   [#41889] "모바일 알림1이 왜 떠있는거지?" — 홈 화면 앱 아이콘 빨간 배지 '1' 이 앱을 열어도 사라지지 않았다.
//            원인: JISU/sw.js 가 푸시에서 setAppBadge 만 하고 clearAppBadge 를 부르는 곳이 없었다.
//            → ① 알림 클릭(notificationclick)에서 clearAppBadge ② 앱 진입·focus·visibilitychange(보임)에서 clearAppBadge
//              ③ 보이는 동안은 renderCards 도 배지를 다시 켜지 않는다(백그라운드일 때만 미완료 수).
//   [#41914] 구역 작업 목록(INBOUND 등)에서 여러 작업을 한 번에 '확인(작업완료)' 처리하는 버튼.
//            → ① '금일작업 · 공지' 헤더 건수 배지 옆 [일괄 확인 N] — 미완료 2건 이상일 때만
//              ② 확인 창을 거친 뒤 ③ 단건 [작업완료] 와 같은 규칙(applyCmdComplete)으로 다건 완료
//              ④ 공지·이미 완료 항목은 그대로 ⑤ 저장은 한 번(로컬 1회 → RTDB 조건부 쓰기 1회)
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

const FILE = process.argv[2] && !process.argv[2].endsWith('.test.js') ? process.argv[2] : path.join(__dirname, '..', 'JISU', 'index.html');
const ROOT = path.join(__dirname, '..', 'JISU');
const html = fs.readFileSync(FILE, 'utf8');
const sw = fs.readFileSync(path.join(ROOT, 'sw.js'), 'utf8');
const KEY = 'jisu-commands-v1';
const BUILD = (html.match(/<meta name="jisu-build" content="(\d{12})">/) || [])[1];
const sleep = ms => new Promise(r => setTimeout(r, ms));
const today = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Seoul', year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date());
const nowHM = (() => {
  const p = Object.fromEntries(new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Seoul', hour: '2-digit', minute: '2-digit', hour12: false }).formatToParts(new Date()).map(x => [x.type, x.value]));
  return (p.hour === '24' ? '00' : p.hour) + ':' + p.minute;
})();
const NOW = today.slice(5, 7) + '. ' + today.slice(8, 10) + '. ' + nowHM;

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

/* 구역 작업 목록 시나리오
   inbound: 미완료 2건 + 완료 1건 + 공지 1건  → [일괄 확인 2], 공지·완료는 그대로
   outbound: 미완료 1건                      → 버튼 없음(단건 [작업완료] 로 충분) */
function seedItems() {
  return [
    { id: 'i1', target: 'inbound', kind: 'instruction', text: '입고 A 20 TON', at: NOW, day: today },
    { id: 'i2', target: 'inbound', kind: 'instruction', text: '입고 B 12 TON', at: NOW, day: today },
    { id: 'i3', target: 'inbound', kind: 'instruction', text: '입고 C 5 TON', at: NOW, day: today, completed: true, completedAt: NOW },
    { id: 'n1', target: 'inbound', kind: 'notice', text: '입고장 안전 공지', at: NOW, day: today },
    { id: 'o1', target: 'outbound', kind: 'instruction', text: '출고 10 TON', at: NOW, day: today }
  ];
}

async function load(opt) {
  opt = opt || {};
  const errors = [];
  const vc = new VirtualConsole();
  const envOnly = m => /Not implemented: (HTMLCanvasElement\.prototype\.getContext|window\.scrollTo)/.test(m);
  vc.on('jsdomError', e => { const m = String(e.message || e); if (!envOnly(m)) errors.push('jsdom: ' + m.slice(0, 200)); });
  vc.on('error', (...a) => { const m = a.map(String).join(' '); if (!envOnly(m)) errors.push('error: ' + m.slice(0, 200)); });
  const fake = makeFakeFirebase();
  const seed = { [KEY]: JSON.stringify(opt.items || seedItems()), 'jisu-memos-v1': '[]' };
  if (opt.user) seed['jisu-user'] = opt.user;
  const dom = new JSDOM(html, {
    url: 'https://jisu.test/POSCO-M/JISU/' + (opt.zone ? 'index.html?zone=' + opt.zone : 'index.html'),
    runScripts: 'dangerously', pretendToBeVisual: true, virtualConsole: vc,
    beforeParse(w) {
      quietWindow.install(w);
      w.firebase = fake.firebase;
      w.indexedDB = fidb.indexedDB;
      ['IDBKeyRange', 'IDBObjectStore', 'IDBIndex', 'IDBCursor', 'IDBCursorWithValue', 'IDBDatabase', 'IDBTransaction', 'IDBRequest', 'IDBOpenDBRequest', 'IDBFactory', 'IDBVersionChangeEvent'].forEach(n => { if (fidb[n]) w[n] = fidb[n]; });
      w.alert = () => { };
      w.__confirmCalls = []; w.__confirmAnswer = opt.confirm !== false;
      w.confirm = m => { w.__confirmCalls.push(String(m)); return w.__confirmAnswer; };
      w.matchMedia = w.matchMedia || (() => ({ matches: false, addListener() { }, removeListener() { }, addEventListener() { }, removeEventListener() { } }));
      w.ResizeObserver = w.ResizeObserver || class { observe() { } unobserve() { } disconnect() { } };
      w.IntersectionObserver = w.IntersectionObserver || class { observe() { } unobserve() { } disconnect() { } };
      w.scrollTo = () => { };
      w.URL.createObjectURL = () => 'blob:fake-url';
      w.URL.revokeObjectURL = () => { };
      w.fetch = () => Promise.resolve({ ok: true, status: 200, json: () => Promise.resolve({}), text: () => Promise.resolve('') });
      w.XMLHttpRequest = class { open() { } send() { } setRequestHeader() { } addEventListener() { } };
      /* 앱 아이콘 배지 호출 기록 — jsdom 에는 없는 API 라 여기서 흉내 낸다 */
      w.__badge = [];
      const nav = w.navigator;
      try {
        Object.defineProperty(nav, 'setAppBadge', { configurable: true, writable: true, value: n => { w.__badge.push(['set', n]); return Promise.resolve(); } });
        Object.defineProperty(nav, 'clearAppBadge', { configurable: true, writable: true, value: () => { w.__badge.push(['clear']); return Promise.resolve(); } });
      } catch (_) { }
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
  await sleep(opt.wait || 1700);
  return { w: dom.window, dom, errors };
}

const cmds = w => JSON.parse(w.localStorage.getItem(KEY) || '[]');
const byId = (w, id) => cmds(w).find(x => x.id === id);
const headerBtn = (w, zone) => w.document.querySelector('#hotspot-' + zone + ' [data-cmd-batch]');
const badgeText = (w, zone) => {
  const h = w.document.querySelector('#hotspot-' + zone + ' .cmd-in-card-h');
  return h ? h.textContent.replace(/\s+/g, ' ').trim() : '';
};

/* ───────── 1. sw.js — 알림을 누르면 홈 화면 배지를 지운다 ───────── */
test('① sw.js: notificationclick 에서 clearAppBadge 를 안전하게 호출하고, 푸시 배지 규칙은 그대로다', () => {
  const nc = sw.slice(sw.indexOf("addEventListener('notificationclick'"));
  assert.ok(nc.length > 200, 'notificationclick 핸들러를 찾지 못했다');
  assert.match(nc, /event\.waitUntil\(clearAppBadgeSafe\(\)\)/, '알림 클릭에서 배지를 지우지 않는다');
  assert.match(sw, /function clearAppBadgeSafe\(\)/, 'clearAppBadgeSafe 헬퍼가 없다');
  assert.match(sw, /typeof navigator\.clearAppBadge === 'function'/, 'clearAppBadge 존재 검사(안전 호출)가 없다');
  assert.match(sw, /return Promise\.resolve\(\);/, 'clearAppBadge 가 없을 때도 Promise 를 돌려주지 않는다');
  /* 푸시 알림 자체(제목·본문·setAppBadge)는 건드리지 않는다 */
  assert.match(sw, /showNotification\(payload\.title/, '푸시 알림 표시가 사라졌다');
  assert.match(sw, /navigator\.setAppBadge\(/, '푸시 수신 시 배지 표시가 사라졌다');
  assert.match(sw, new RegExp('jisu-sw ' + BUILD), 'sw.js 머리말 빌드가 ' + BUILD + ' 가 아니다');
});

/* ───────── 2. index.html — 앱에 들어오면 즉시 배지를 지운다 ───────── */
test('② index.html: 앱 진입(DOMContentLoaded)·focus·visibilitychange 에서 clearAppBadge, 보이는 동안은 배지를 켜지 않는다', async () => {
  assert.match(html, /function clearJisuAppBadge\(\)/, 'clearJisuAppBadge 헬퍼가 없다');
  assert.match(html, /document\.addEventListener\('visibilitychange',syncAppBadge\)/, 'visibilitychange 연결이 없다');
  assert.match(html, /window\.addEventListener\('focus',syncAppBadge\)/, 'focus 연결이 없다');
  assert.match(html, /if\(visState\(\)==='visible'\)\{ clearJisuAppBadge\(\); return; \}/, '보이는 동안 배지를 지우는 규칙이 없다');
  const p = await load();
  const w = p.w;
  try {
    assert.deepEqual(p.errors, [], p.errors.join(' | '));
    /* 앱을 열었으니(보임) 배지는 지워진 상태여야 한다 — 켜는 호출만 남아 있으면 실패 */
    assert.ok(w.__badge.some(x => x[0] === 'clear'), '앱을 열었는데 clearAppBadge 를 부르지 않았다: ' + JSON.stringify(w.__badge));
    const setsAfterLoad = w.__badge.filter(x => x[0] === 'set');
    assert.equal(setsAfterLoad.length, 0, '앱이 보이는데 홈 화면 배지를 다시 켰다: ' + JSON.stringify(setsAfterLoad));
    /* 백그라운드로 가면 미완료 작업 수를 배지로 보여 준다(기존 기능 유지) */
    Object.defineProperty(w.document, 'visibilityState', { configurable: true, get: () => 'hidden' });
    w.document.dispatchEvent(new w.Event('visibilitychange'));
    const sets = w.__badge.filter(x => x[0] === 'set');
    assert.equal(sets.length, 1, '백그라운드에서 미완료 수 배지가 없다: ' + JSON.stringify(w.__badge));
    assert.equal(sets[0][1], 3, '미완료 작업 수(3)와 다른 배지: ' + sets[0][1]);
    /* 다시 앱으로 돌아오면 즉시 지운다 */
    Object.defineProperty(w.document, 'visibilityState', { configurable: true, get: () => 'visible' });
    w.document.dispatchEvent(new w.Event('visibilitychange'));
    assert.equal(w.__badge[w.__badge.length - 1][0], 'clear', '앱으로 돌아왔는데 배지가 남아 있다: ' + JSON.stringify(w.__badge));
    /* focus 로 돌아와도 같은 규칙 */
    w.dispatchEvent(new w.Event('focus'));
    assert.equal(w.__badge[w.__badge.length - 1][0], 'clear', 'focus 에서 배지를 지우지 않는다');
  } finally { softClose(w); }
});

/* ───────── 3. 일괄 확인 버튼 — 미완료 2건 이상일 때만, 공지는 세지 않는다 ───────── */
test('③ [일괄 확인 2] 이 금일작업·공지 헤더에 붙고, 미완료 1건 구역에는 붙지 않는다', async () => {
  const p = await load();
  const w = p.w;
  try {
    assert.deepEqual(p.errors, [], p.errors.join(' | '));
    const btn = headerBtn(w, 'inbound');
    assert.ok(btn, '입고 구역 헤더에 [일괄 확인] 버튼이 없다');
    assert.equal(btn.getAttribute('data-cmd-batch'), 'inbound');
    assert.equal(btn.textContent.replace(/\s+/g, ''), '일괄확인2', '버튼 글자/건수가 다르다: ' + btn.textContent);
    assert.match(btn.getAttribute('title'), /미완료 작업 2건/, 'title 안내가 없다: ' + btn.getAttribute('title'));
    /* 헤더 안, 건수 배지 바로 뒤에 붙는다 */
    const h = w.document.querySelector('#hotspot-inbound .cmd-in-card-h');
    assert.equal(h.children[0].tagName, 'SPAN', '헤더 첫 요소가 건수 배지가 아니다');
    assert.equal(h.children[1], btn, '버튼이 건수 배지 바로 뒤가 아니다');
    assert.match(badgeText(w, 'inbound'), /^금일작업 · 공지 1\/3/, '헤더 건수 표시가 달라졌다: ' + badgeText(w, 'inbound'));
    /* 미완료 1건뿐인 출고 — 단건 [작업완료] 로 충분하므로 버튼 없음 */
    assert.equal(headerBtn(w, 'outbound'), null, '미완료 1건인 구역에도 일괄 확인 버튼이 붙었다');
    /* 공지 카드·이미 완료 카드는 그대로 */
    assert.equal(byId(w, 'n1').completed, undefined, '공지가 완료 처리됐다');
    assert.equal(byId(w, 'i3').completed, true);
    assert.equal(byId(w, 'i3').completedAt, NOW, '이미 완료된 카드의 완료 시각이 바뀌었다');
  } finally { softClose(w); }
});

/* ───────── 4. 자세히보기(#modalCmds) 헤더에도 같은 버튼 ───────── */
test('④ PC 자세히보기 창의 금일작업·공지 헤더에도 [일괄 확인 2] 이 있다', async () => {
  const p = await load();
  const w = p.w;
  try {
    assert.deepEqual(p.errors, [], p.errors.join(' | '));
    w.jisuChiefBridge.fillModal('inbound');
    const btn = w.document.querySelector('#modalCmds [data-cmd-batch="inbound"]');
    assert.ok(btn, '자세히보기 헤더에 일괄 확인 버튼이 없다');
    assert.equal(btn.textContent.replace(/\s+/g, ''), '일괄확인2');
    const heads = w.document.querySelectorAll('#modalCmds .cmd-in-card-h');
    assert.ok(heads.length >= 1);
    assert.match(heads[0].textContent.replace(/\s+/g, ' '), /1\/3/);
  } finally { softClose(w); }
});

/* ───────── 5. 클릭 → 확인 창 → 다건 완료(공지 제외) → 저장 1회 → 배지 정리 ───────── */
test('⑤ [일괄 확인] 클릭: 확인 창 뒤 미완료 2건이 completed/completedAt/doneBy 로 완료되고 공지는 그대로, 저장은 1회', async () => {
  const p = await load({ user: '지수' });
  const w = p.w;
  try {
    assert.deepEqual(p.errors, [], p.errors.join(' | '));
    /* localStorage 쓰기 횟수 세기 — 다건이어도 저장은 한 번이어야 한다 */
    const writes = [];
    const proto = w.Storage.prototype;
    const orig = proto.setItem;
    proto.setItem = function (k, v) { if (k === KEY) writes.push(1); return orig.call(this, k, v); };
    w.__badge.length = 0;
    const btn = headerBtn(w, 'inbound');
    btn.dispatchEvent(new w.MouseEvent('click', { bubbles: true, cancelable: true }));
    proto.setItem = orig;
    await sleep(300);
    assert.equal(w.__confirmCalls.length, 1, '확인 창을 띄우지 않았다: ' + JSON.stringify(w.__confirmCalls));
    assert.match(w.__confirmCalls[0], /미완료 작업 2건을 한 번에 확인\(작업완료\) 처리할까요/, '확인 문구가 다르다: ' + w.__confirmCalls[0]);
    assert.match(w.__confirmCalls[0], /공지와 이미 완료된 항목은 바뀌지 않습니다/);
    /* 다건 완료 */
    ['i1', 'i2'].forEach(id => {
      const it = byId(w, id);
      assert.equal(it.completed, true, id + ' 가 완료되지 않았다');
      assert.ok(it.completedAt && /\d\d:\d\d/.test(it.completedAt), id + ' 완료 시각이 없다: ' + it.completedAt);
      assert.equal(it.doneBy, '지수', id + ' 에 누가 확인했는지(doneBy)가 없다');
    });
    assert.equal(byId(w, 'n1').completed, undefined, '공지가 완료 처리됐다');
    assert.equal(byId(w, 'i3').completedAt, NOW, '이미 완료된 카드가 바뀌었다');
    assert.equal(byId(w, 'o1').completed, undefined, '다른 구역(출고) 작업이 완료 처리됐다');
    assert.equal(writes.length, 1, '저장이 ' + writes.length + '회 — 한 번에 저장해야 한다');
    assert.equal(w.__badge[w.__badge.length - 1][0], 'clear', '작업 확인 뒤 배지를 지우지 않았다');
    /* 화면도 같은 값으로 다시 그려진다 — 버튼은 사라지고 건수는 3/3 */
    await sleep(150);
    assert.equal(headerBtn(w, 'inbound'), null, '모두 완료됐는데 일괄 확인 버튼이 남았다');
    assert.match(badgeText(w, 'inbound'), /3\/3/, '헤더 건수가 3/3 으로 바뀌지 않았다: ' + badgeText(w, 'inbound'));
    assert.ok(w.document.querySelector('#jisuBatchToast'), '완료 안내 토스트가 없다');
  } finally { softClose(w); }
});

/* ───────── 6. 확인 창에서 취소하면 아무것도 바뀌지 않는다 ───────── */
test('⑥ 확인 창에서 취소하면 아무 작업도 완료되지 않고 저장도 하지 않는다', async () => {
  const p = await load({ confirm: false });
  const w = p.w;
  try {
    assert.deepEqual(p.errors, [], p.errors.join(' | '));
    const writes = [];
    const proto = w.Storage.prototype;
    const orig = proto.setItem;
    proto.setItem = function (k, v) { if (k === KEY) writes.push(1); return orig.call(this, k, v); };
    headerBtn(w, 'inbound').dispatchEvent(new w.MouseEvent('click', { bubbles: true, cancelable: true }));
    proto.setItem = orig;
    await sleep(200);
    assert.equal(w.__confirmCalls.length, 1);
    assert.equal(byId(w, 'i1').completed, undefined, '취소했는데 완료 처리됐다');
    assert.equal(byId(w, 'i2').completed, undefined, '취소했는데 완료 처리됐다');
    assert.equal(writes.length, 0, '취소했는데 저장했다');
    assert.ok(headerBtn(w, 'inbound'), '취소했는데 버튼이 사라졌다');
  } finally { softClose(w); }
});

/* ───────── 7. 작업자 구역 화면(?zone=inbound) — 같은 버튼·같은 규칙, 공지 카드는 그대로 ───────── */
test('⑦ ?zone=inbound 작업자 화면에도 일괄 확인 버튼이 있고, 눌러도 공지 카드는 남는다', async () => {
  const p = await load({ zone: 'inbound', user: '지수' });
  const w = p.w;
  try {
    assert.deepEqual(p.errors, [], p.errors.join(' | '));
    assert.ok(w.document.documentElement.classList.contains('worker-zone-only'), '작업자 화면(?zone=) 잠금이 걸리지 않았다');
    const btn = headerBtn(w, 'inbound');
    assert.ok(btn, '작업자 화면 헤더에 일괄 확인 버튼이 없다');
    assert.equal(btn.textContent.replace(/\s+/g, ''), '일괄확인2');
    btn.dispatchEvent(new w.MouseEvent('click', { bubbles: true, cancelable: true }));
    await sleep(300);
    assert.equal(byId(w, 'i1').completed, true);
    assert.equal(byId(w, 'i2').completed, true);
    const noticeCard = w.document.querySelector('#hotspot-inbound .cmd-notice-banner');
    assert.ok(noticeCard, '공지 카드가 사라졌다');
    assert.match(noticeCard.textContent, /입고장 안전 공지/, '공지 내용이 바뀌었다');
    /* 공지 카드는 완료 표시가 붙지 않는다 */
    assert.ok(!noticeCard.classList.contains('is-completed'), '공지 카드에 완료 표시가 붙었다');
    /* 백그라운드로 갔다 오면 배지 수가 줄어 있다(2건 완료 → 이 구역에 남은 미완료 0) */
    Object.defineProperty(w.document, 'visibilityState', { configurable: true, get: () => 'hidden' });
    w.document.dispatchEvent(new w.Event('visibilitychange'));
    const sets = w.__badge.filter(x => x[0] === 'set');
    assert.equal(sets.length, 0, '입고 미완료가 0건인데 배지를 켰다: ' + JSON.stringify(w.__badge));
    assert.equal(w.__badge[w.__badge.length - 1][0], 'clear', '배지가 지워지지 않았다');
  } finally { softClose(w); }
});

/* ───────── 8. 비서실장 선제 알림 버튼 — 크림 종이 위에서 읽히는 색인지(정적 검사) ───────── */
test('⑧ 비서실장 선제 알림 버튼(.cb-fu-btn)은 크림 말풍선에서 진한 글자색으로 덮인다', () => {
  /* 실제로 이기는 스타일 = 크림(#jisuChiefCreamCss) — 앞선 검정 유리 규칙보다 뒤에 있다 */
  const pick = id => {
    const at = html.indexOf('<style id="' + id + '">');
    assert.ok(at > 0, id + ' 스타일을 찾지 못했다');
    const rest = html.slice(at);
    return rest.slice(0, rest.indexOf('</style>'));
  };
  const cream = pick('jisuChiefCreamCss');
  assert.match(cream, /#chiefBubble \.cb-fu-btn\{[^}]*color:#0B3B34 !important/, '선제 알림 버튼 글자색 덮어쓰기가 없다');
  assert.match(cream, /#chiefBubble \.cb-fu-btn\.is-dismiss\{[^}]*color:#3F4A56 !important/, '[나중에] 계열 버튼 글자색 덮어쓰기가 없다');
  /* 크림 스타일 뒤에 오는 스타일(형광펜·4K)에 .cb-fu-btn 색을 되돌리는 규칙이 없다 —
     실제로 이기는 마지막 규칙이 진한 글자색이어야 한다. */
  const rules = [...html.matchAll(/#chiefBubble \.cb-fu-btn\{([^}]*)\}/g)].map(m => m[1]);
  assert.ok(rules.length >= 2, '앞선 유리 규칙·크림 규칙 둘 다 있어야 한다: ' + rules.length);
  assert.match(rules[rules.length - 1], /color:#0B3B34 !important/, '마지막 .cb-fu-btn 규칙이 진한 글자색이 아니다: ' + rules[rules.length - 1]);
  const dismiss = [...html.matchAll(/#chiefBubble \.cb-fu-btn\.is-dismiss\{([^}]*)\}/g)].map(m => m[1]);
  assert.match(dismiss[dismiss.length - 1], /color:#3F4A56 !important/, '마지막 [나중에] 규칙이 진한 회색이 아니다');
});
