// 실행: node --test tests/badge-and-zone-batch-confirm-20261208.test.js
//        (개별 실행: node tests/badge-and-zone-batch-confirm-20261208.test.js JISU/index.html)
// 2026-12-08 수뽕 님 지시 — 두 가지
//   [#41889] "모바일 알림1이 왜 떠있는거지?" — 홈 화면 앱 아이콘 빨간 배지 '1' 이 앱을 열어도 사라지지 않았다.
//            원인: JISU/sw.js 가 푸시에서 setAppBadge 만 하고 clearAppBadge 를 부르는 곳이 없었다.
//            → ① 알림 클릭(notificationclick)에서 clearAppBadge ② 앱 진입·focus·visibilitychange(보임)에서 clearAppBadge
//              ③ 보이는 동안은 renderCards 도 배지를 다시 켜지 않는다(백그라운드일 때만 미완료 수).
//   [#41914] 구역 [일괄 확인 N] 버튼은 2026-12-10 [#43660] "각버튼마다 있는 일괄확인 없애줘" 로 없앴다.
//            → 지도 카드·자세히보기(#modalCmds)·?zone= 어디에도 없다(③④⑤).
//              단건 [작업완료]·이월 모달 [확인]/[전체 확인]·앱 배지 자동 해제는 그대로다.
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
   inbound: 미완료 2건 + 완료 1건 + 공지 1건  → 일괄 확인 버튼 없음(①②는 배지·단건 규칙 검사)
   outbound: 미완료 1건                      → 버튼 없음 */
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

/* ───────── 3. [일괄 확인 N] 은 없앴다 — 코드·지도 카드 어디에도 없다 ─────────
   2026-12-10 수뽕 님 지시 [#43660] "각버튼마다 있는 일괄확인 없애줘"
   · '금일작업 · 공지' 헤더 건수 배지 옆 [일괄 확인 N] 버튼·스타일·실행 경로를 지웠다.
   · 이월 모달 [확인]·[전체 확인] 과 앱 배지 자동 해제(①②)는 그대로다. */
test('③ [일괄 확인 N] 버튼은 코드에서 사라졌고, 미완료 2건 구역 헤더에도 붙지 않는다', async () => {
  /* 정적: 버튼을 그리던 함수·속성·스타일·클릭 분기가 남아 있지 않다 */
  ['.cmd-batch-btn', 'data-cmd-batch', 'function batchBtnHtml(', 'function batchConfirmZone(',
   'function zonePendingWorks(', 'jisuBatchConfirmCss', 'jisuZoneBatchConfirm', 'jisuBatchToast']
    .forEach(k => assert.ok(html.indexOf(k) < 0, '지운 코드가 남아 있다: ' + k));
  const p = await load();
  const w = p.w;
  try {
    assert.deepEqual(p.errors, [], p.errors.join(' | '));
    /* 지도 구역 카드 — 미완료 2건이어도 버튼이 없다 */
    assert.equal(headerBtn(w, 'inbound'), null, '입고 구역 헤더에 [일괄 확인] 버튼이 남았다');
    assert.equal(headerBtn(w, 'outbound'), null, '출고 구역 헤더에 [일괄 확인] 버튼이 남았다');
    assert.equal(w.document.querySelectorAll('[data-cmd-batch]').length, 0, '화면 어딘가에 일괄 확인 버튼이 있다');
    /* 헤더는 건수 배지 그대로 — 기능 제거가 건수 표시를 건드리지 않았다 */
    const h = w.document.querySelector('#hotspot-inbound .cmd-in-card-h');
    assert.equal(h.querySelectorAll('button').length, 0, '헤더에 버튼이 남았다: ' + h.innerHTML);
    assert.equal(h.children.length, 1, '헤더에 배지 말고 다른 요소가 붙었다: ' + h.innerHTML);
    assert.equal(h.children[0].tagName, 'SPAN', '헤더 첫 요소가 건수 배지가 아니다');
    assert.match(badgeText(w, 'inbound'), /^금일작업 · 공지 1\/3/, '헤더 건수 표시가 달라졌다: ' + badgeText(w, 'inbound'));
    /* 공지 카드·이미 완료 카드·단건 [작업완료] 규칙은 그대로 */
    assert.ok(w.document.querySelector('#hotspot-inbound .cmd-notice-banner'), '공지 카드가 사라졌다');
    assert.equal(byId(w, 'n1').completed, undefined, '공지가 완료 처리됐다');
    assert.equal(byId(w, 'i3').completed, true);
    assert.equal(byId(w, 'i3').completedAt, NOW, '이미 완료된 카드의 완료 시각이 바뀌었다');
    /* 미완료 2건은 손대지 않는다 — 버튼이 업서 누를 것도 없다 */
    assert.equal(byId(w, 'i1').completed, undefined);
    assert.equal(byId(w, 'i2').completed, undefined);
  } finally { softClose(w); }
});

/* ───────── 4. PC 자세히보기(#modalCmds) 헤더에도 없다 ───────── */
test('④ PC 자세히보기 창의 금일작업·공지 헤더에도 [일괄 확인] 이 없다', async () => {
  const p = await load();
  const w = p.w;
  try {
    assert.deepEqual(p.errors, [], p.errors.join(' | '));
    w.jisuChiefBridge.fillModal('inbound');
    assert.equal(w.document.querySelector('#modalCmds [data-cmd-batch]'), null, '자세히보기 헤더에 일괄 확인 버튼이 남았다');
    const heads = w.document.querySelectorAll('#modalCmds .cmd-in-card-h');
    assert.ok(heads.length >= 1, '자세히보기 헤더가 없다');
    assert.match(heads[0].textContent.replace(/\s+/g, ' '), /1\/3/, '자세히보기 건수 표시가 달라졌다');
    assert.equal(heads[0].querySelectorAll('button').length, 0, '자세히보기 헤더에 버튼이 남았다');
    assert.equal(heads[0].children.length, 1, '자세히보기 헤더에 배지 말고 다른 요소가 붙었다');
  } finally { softClose(w); }
});

/* ───────── 5. ?zone= 작업자 화면 — 버튼 없이 단건 [작업완료] 는 예전 그대로 ───────── */
test('⑤ ?zone=inbound 작업자 화면에도 버튼이 없고, 단건 작업완료·공지 카드는 그대로 동작한다', async () => {
  const p = await load({ zone: 'inbound', user: '지수' });
  const w = p.w;
  try {
    assert.deepEqual(p.errors, [], p.errors.join(' | '));
    assert.ok(w.document.documentElement.classList.contains('worker-zone-only'), '작업자 화면(?zone=) 잠금이 걸리지 않았다');
    assert.equal(headerBtn(w, 'inbound'), null, '작업자 화면 헤더에 일괄 확인 버튼이 남았다');
    /* 단건 [작업완료] 는 그대로 — 한 건만 완료되고 공지는 그대로 */
    const one = w.document.querySelector('#hotspot-inbound [data-cmd-complete="i1"]');
    assert.ok(one, '단건 작업완료 버튼이 사라졌다');
    one.dispatchEvent(new w.MouseEvent('click', { bubbles: true, cancelable: true }));
    await sleep(250);
    assert.equal(byId(w, 'i1').completed, true, '단건 작업완료가 동작하지 않는다');
    assert.equal(byId(w, 'i2').completed, undefined, '누르지 않은 다른 작업까지 완료됐다');
    assert.equal(byId(w, 'i2').completedAt, undefined);
    const noticeCard = w.document.querySelector('#hotspot-inbound .cmd-notice-banner');
    assert.ok(noticeCard, '공지 카드가 사라졌다');
    assert.match(noticeCard.textContent, /입고장 안전 공지/, '공지 내용이 바뀌었다');
    assert.ok(!noticeCard.classList.contains('is-completed'), '공지 카드에 완료 표시가 붙었다');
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
