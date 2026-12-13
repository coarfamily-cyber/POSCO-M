// 실행: node --test tests/hz-no-scale-and-memos-20261212.test.js
// 2026-12-12 수뽕 님 지시 — POSCO-M 후속 3건
//   ① 구역별 알림 줄(.hz-row) 7개는 '순수 모니터링' 전용 — 누를 수 없고(클릭·이동 없음), hover/터치 때 확대(scale 1.12)·
//      테두리·그림자·배경 하이라이트가 전혀 없다(카드 overflow:hidden 밖으로 잘리던 문제도 함께 사라짐).
//      줄은 <div> 로 그리고 포인터 반응은 CSS(pointer-events:none·cursor:default)에서 막는다.
//   ② 구역별 알림에서 구역(출고·입고·생산·포장2동 …)을 눌러 들어가도 '미확인 특이사항' 박스(homeMemos)가
//      '구역별 알림 · 상태' 바로 아래에 계속 남는다(오늘 전체 현황 homeWork 는 HOME 에만).
//   ③ 새 기기·새 브라우저로 로그인할 때 '오래 이월된 작업' 전체 긴급 푸시가 같은 상태로 또 나가던 문제 →
//      페이지 로드 직후 10초는 쏘지 않고, STATE_KEYS 로 동기화되는 공유 지문으로 기기가 달라도 한 번만 보낸다.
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
const html = fs.readFileSync(FILE, 'utf8');
const KEY = 'jisu-commands-v1';
const BUILD = (html.match(/<meta name="jisu-build" content="(\d{12})">/) || [])[1];
const sleep = ms => new Promise(r => setTimeout(r, ms));
const today = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Seoul', year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date());
const NOW = today.slice(5, 7) + '. ' + today.slice(8, 10) + '. 09:00';

const ZONE_KEYS = ['outbound', 'inbound', 'production', 'packaging', 'packaging-d', 'pitch', 'environment'];

function seedItems() {
  return [
    { id: 'ob', target: 'outbound', kind: 'instruction', text: '출고 RAS-2 10 TON', at: NOW, day: today },
    { id: 'ib', target: 'inbound', kind: 'instruction', text: '입고 SH 8 TON', at: NOW, day: today },
    { id: 'pa', target: 'production-a', kind: 'instruction', text: '생산A 성형 20 TON', at: NOW, day: today },
    { id: 'pk', target: 'packaging', kind: 'instruction', text: '포장 2동 12 TON', at: NOW, day: today }
  ];
}
function seedMemos() {
  return [{ id: 'm1', target: 'pitch', text: '피치 롤러 소음', at: NOW, day: today, ack: false }];
}

/* ───────── ① 소스: 줄은 모니터링 전용(클릭·hover 반응 없음) ───────── */
test('① CSS·마크업 — .hz-row 는 div + pointer-events:none·cursor:default, hover/active 확대·테두리·그림자·배경 없음', () => {
  assert.ok(BUILD, 'jisu-build 를 찾지 못했다');
  /* div 로 그린다(button 이면 눌린다) + 닫는 태그도 div */
  assert.match(html, /return '<div class="hz-row is-'\+lvl/, '구역 줄이 <div> 로 그려지지 않는다');
  assert.match(html, /\+ '<span class="hz-text">'\+esc\(text\)\+'<\/span><\/span><\/div>';|\+'<span class="hz-text">'\+esc\(text\)\+'<\/span><\/span><\/div>';/,
    '구역 줄 닫는 태그가 </div> 가 아니다');
  assert.doesNotMatch(html, /<\/span><\/button>';\s*\}\)\.join/, '구역 줄에 </button> 닫는 태그가 남아 있다');
  /* 포인터 반응 차단 */
  const rowRule = (html.match(/\.hz-row\{[^}]*\}/) || [''])[0];
  assert.match(rowRule, /cursor:default/, '.hz-row 에 cursor:default 가 없다');
  assert.match(rowRule, /pointer-events:none/, '.hz-row 에 pointer-events:none 이 없다');
  assert.doesNotMatch(rowRule, /cursor:pointer/, '.hz-row 가 아직 cursor:pointer 다');
  /* hover/active 무반응 */
  assert.match(html, /\.hz-row:hover,\.hz-row:focus-visible,\.hz-row:active\{scale:1 !important;translate:0 0 !important;box-shadow:none !important;\}/,
    '구역 줄 hover/focus/active 무반응 규칙이 없다');
  assert.doesNotMatch(html, /\.hz-row:hover\{background/, '구역 줄에 hover 배경 하이라이트가 남아 있다');
  assert.doesNotMatch(html, /\.hz-row:active\{background/, '구역 줄에 active 배경 하이라이트가 남아 있다');
  assert.doesNotMatch(html, /\.hz-row:focus-visible\{outline/, '구역 줄에 focus 테두리가 남아 있다');
  /* 지금 보는 구역 표시는 2026-12-12 에 없앴다 — is-current 규칙이 하나도 남지 않는다 */
  assert.doesNotMatch(html, /\.hz-row\.is-current\b/, 'is-current 표시 규칙이 남아 있다');
  assert.doesNotMatch(html, /aria-current=/, 'aria-current 표시가 남아 있다');
  /* 줄을 눌러 이동하던 리스너·누르기 안내(title) 제거 */
  assert.doesNotMatch(html, /closest\('\[data-zone-goto\]'\)/, '구역 줄 클릭 이동 리스너가 남아 있다');
  assert.doesNotMatch(html, /title="누르면 '\+esc\(r\.name\)\+' 목록으로 이동"/, '구역 줄에 누르기 안내(title)가 남아 있다');
});

/* ───────── ② 소스: renderRest 두 분기에 homeMemos ───────── */
test('② renderRest — 구역·생산 통합 보기 모두 homeZones 뒤에 homeMemos(), HOME 은 homeSummary(homeWork 포함)', () => {
  assert.match(html, /\+homeZones\(normZoneRowKey\(t\)\)\+homeMemos\(\)\);/,
    '구역 목록 아래에 homeZones(normZoneRowKey(t))+homeMemos() 가 없다');
  assert.match(html, /생산 라인에 등록된 내용이 없습니다\.<\/div>'\)\+homeZones\('production'\)\+homeMemos\(\)\);/,
    '생산 A~H 통합 보기 아래에 homeZones(production)+homeMemos() 가 없다');
  assert.match(html, /function homeSummary\(\)\{ return homeZones\(\)\+homeMemos\(\)\+homeWork\(\); \}/,
    'HOME 요약 구성(homeZones+homeMemos+homeWork)이 바뀌었다');
  /* 오늘 전체 현황(homeWork)은 HOME 전용 — 구역/생산통합 분기에는 없다 */
  const zoneStmt = (html.match(/[^\n]*\+homeZones\(normZoneRowKey\(t\)\)\+homeMemos\(\)\);/) || [''])[0];
  assert.ok(zoneStmt.length > 20, '구역 분기 homeZones+homeMemos 줄을 찾지 못했다');
  assert.equal(zoneStmt.indexOf('homeWork('), -1, '구역 화면에 오늘 전체 현황(homeWork)이 붙었다');
  assert.ok(zoneStmt.indexOf('homeMemos()') >= 0, '구역 화면에 미확인 특이사항(homeMemos)이 없다');
  const prodStmt = (html.match(/[^\n]*\+homeZones\('production'\)\+homeMemos\(\)\);/) || [''])[0];
  assert.equal(prodStmt.indexOf('homeWork('), -1, '생산 통합 보기에 오늘 전체 현황(homeWork)이 붙었다');
});

/* ───────── ③ 소스: 오래 이월 푸시 중복 방지 ───────── */
test('③ maybeNotifyOverdue — 로드 직후 10초 유예 + STATE_KEYS 공유 지문으로 기기가 달라도 같은 이월 상태는 한 번만', () => {
  assert.match(html, /var OVERDUE_NOTIFY_FP_SYNC_KEY = 'jisu-overdue-ntfy-fp-v1';/, '공유 지문 키가 없다');
  assert.match(html, /var OVERDUE_NOTIFY_WARMUP_MS = 10000;/, '로드 직후 유예(10초)가 없다');
  assert.match(html, /if\(Date\.now\(\) - OVERDUE_NOTIFY_BOOT_AT < OVERDUE_NOTIFY_WARMUP_MS\) return;/, '유예 판정이 없다');
  assert.match(html, /if\(fp === lastOverdueFp\(\) \|\| fp === sharedOverdueFp\(\)\)\{ rememberOverdueFp\(fp\); return; \}/,
    '이 기기 기억 + 공유 지문 비교가 없다');
  /* 공유 지문 키가 동기화 목록에 등록돼 있어야 다른 기기에서도 같은 값을 본다 */
  const stateKeys = (html.match(/var STATE_KEYS=\[([^\]]*)\];/) || [])[1] || '';
  assert.ok(stateKeys.indexOf("'jisu-overdue-ntfy-fp-v1'") >= 0, 'jisu-overdue-ntfy-fp-v1 이 STATE_KEYS 에 없다');
  /* 2026-12-14 — V2_WHOLE 뒤에 비서실장 영구 기억·플레이북이 더 붙어도 통과하도록 끝 `};` 에 기대지 않는다 */
  assert.match(html, /'jisu-overdue-ntfy-fp-v1':'_admin'/, 'V2_WHOLE 에 _admin 묶음으로 등록되지 않았다');
});

/* ───────── ④ 실제 동작: maybeNotifyOverdue 샌드박스 ───────── */
function overdueSandbox(store) {
  const start = html.indexOf('var OVERDUE_NOTIFY_FP_KEY');
  const end = html.indexOf('function clearAllTimers', start);
  assert.ok(start > 0 && end > start, 'maybeNotifyOverdue 블록을 찾지 못했다');
  const block = html.slice(start, end);
  const sent = [];
  /* 2026-12-13 — maybeNotifyOverdue 가 'Firebase 로그인 + 서버 동기화'를 확인하므로 샌드박스에도 정상 세션을 준다.
     (그 판정 자체는 tests/overdue-push-guard-20261213.test.js 가 따로 검사한다) */
  const windowStub = {
    jisuSendNtfy: rec => sent.push(rec),
    firebase: { auth: () => ({ currentUser: { uid: 'sb' }, onAuthStateChanged: () => () => { } }) },
    JISU_SYNC_STATE: { at: 1, denied: 0, units: 3, ready: 3, keys: { 'jisu-commands-v1': 1, 'jisu-env-v1': 1, 'jisu-env-log-v1': 1 } },
    addEventListener: () => { }
  };
  const clock = { t: 0 };
  const DateStub = { now: () => clock.t };
  const ls = {
    getItem: k => (Object.prototype.hasOwnProperty.call(store, k) ? store[k] : null),
    setItem: (k, v) => { store[k] = String(v); },
    removeItem: k => { delete store[k]; }
  };
  const api = new Function('localStorage', 'window', 'Date', block +
    ';return {maybeNotifyOverdue:maybeNotifyOverdue,longOverdueZones:longOverdueZones,overdueFp:overdueFp,' +
    'FP_KEY:OVERDUE_NOTIFY_FP_KEY,SYNC_KEY:OVERDUE_NOTIFY_FP_SYNC_KEY,BOOT_AT:OVERDUE_NOTIFY_BOOT_AT};'
  )(ls, windowStub, DateStub);
  return { api, sent, clock, store };
}
const overdueState = () => ({ list: [
  { key: 'outbound', name: '출고 (OUTBOUND)', level: 'danger', badge: '위험', text: '9일째 이월 · 12 TON 미처리' }
] });

test('④ 페이지를 연 직후(10초 안)에는 DB 상태를 읽어오는 중이라 쏘지 않는다', () => {
  const sb = overdueSandbox({});
  sb.clock.t = 4000;                     /* BOOT_AT 0 + 4초 */
  sb.api.maybeNotifyOverdue(overdueState());
  assert.equal(sb.sent.length, 0, '로드 직후인데 푸시를 보냈다');
  assert.equal(sb.store[sb.api.SYNC_KEY], undefined, '로드 직후인데 공유 지문을 써버렸다');
});

test('⑤ 새 기기(로컬 기억 없음)라도 공유 지문이 같은 이월 상태면 다시 쏘지 않는다', () => {
  const fp = 'outbound:위험';
  const sb = overdueSandbox({ 'jisu-overdue-ntfy-fp-v1': JSON.stringify({ fp, at: 1734000000000 }) });
  sb.clock.t = 60000;
  sb.api.maybeNotifyOverdue(overdueState());
  assert.equal(sb.sent.length, 0, '다른 기기가 이미 보낸 이월 상태로 또 전체 푸시를 보냈다');
  assert.equal(sb.store[sb.api.FP_KEY], fp, '이 기기 기억에 같은 지문을 남기지 않았다');
  assert.equal(JSON.parse(sb.store[sb.api.SYNC_KEY]).fp, fp, '공유 지문을 그대로 두지 않았다');
});

test('⑥ 정말 새 이월 상태면 한 번 보내고, 그 지문을 공유해 다른 기기에서는 다시 보내지 않는다', () => {
  const sb = overdueSandbox({});
  sb.clock.t = 60000;
  sb.api.maybeNotifyOverdue(overdueState());
  assert.equal(sb.sent.length, 1, '새 이월 상태인데 푸시를 보내지 않았다');
  assert.equal(sb.sent[0].target, '*', '전체 대상이 아니다');
  assert.equal(sb.sent[0].urgent, true, '긴급이 아니다');
  assert.match(sb.sent[0].text, /오래 이월된 작업이 있습니다/);
  const fp = JSON.parse(sb.store[sb.api.SYNC_KEY]).fp;
  assert.equal(fp, 'outbound:위험', '공유 지문이 틀렸다: ' + fp);
  /* 두 번째 기기 — localStorage 는 비어 있고 공유 지문만 들어와 있다 */
  const other = overdueSandbox({ 'jisu-overdue-ntfy-fp-v1': sb.store[sb.api.SYNC_KEY] });
  other.clock.t = 90000;
  other.api.maybeNotifyOverdue(overdueState());
  assert.equal(other.sent.length, 0, '다른 기기에서 같은 이월 상태로 또 보냈다');
  /* 같은 기기에서 같은 상태를 또 돌려도 다시 보내지 않는다 */
  sb.clock.t = 120000;
  sb.api.maybeNotifyOverdue(overdueState());
  assert.equal(sb.sent.length, 1, '같은 기기에서 같은 상태로 두 번 보냈다');
});

test('⑦ 이월이 아니면(정상 구역만) 아무것도 하지 않는다', () => {
  const sb = overdueSandbox({});
  sb.clock.t = 60000;
  sb.api.maybeNotifyOverdue({ list: [
    { key: 'inbound', name: '입고 (INBOUND)', level: 'ok', badge: '진행', text: '8 TON 진행' }
  ] });
  assert.equal(sb.sent.length, 0, '이월이 아닌데 푸시를 보냈다');
  assert.equal(sb.store[sb.api.SYNC_KEY], undefined, '이월이 아닌데 공유 지문을 썼다');
});

/* ───────── ⑧ 실제 화면(jsdom): 구역을 눌러도 미확인 특이사항 유지 ───────── */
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

async function load() {
  const errors = [];
  const vc = new VirtualConsole();
  const envOnly = m => /Not implemented: (HTMLCanvasElement\.prototype\.getContext|window\.scrollTo)/.test(m);
  vc.on('jsdomError', e => { const m = String(e.message || e); if (!envOnly(m)) errors.push('jsdom: ' + m.slice(0, 200)); });
  vc.on('error', (...a) => { const m = a.map(String).join(' '); if (!envOnly(m)) errors.push('error: ' + m.slice(0, 200)); });
  const fake = makeFakeFirebase();
  const seed = {
    [KEY]: JSON.stringify(seedItems()),
    'jisu-memos-v1': JSON.stringify(seedMemos()),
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
      w.__confirmCalls = []; w.confirm = m => { w.__confirmCalls.push(String(m)); return true; };
      w.matchMedia = w.matchMedia || (() => ({ matches: false, addListener() { }, removeListener() { }, addEventListener() { }, removeEventListener() { } }));
      w.ResizeObserver = w.ResizeObserver || class { observe() { } unobserve() { } disconnect() { } };
      w.IntersectionObserver = w.IntersectionObserver || class { observe() { } unobserve() { } disconnect() { } };
      w.scrollTo = () => { };
      w.URL.createObjectURL = () => 'blob:fake-url';
      w.URL.revokeObjectURL = () => { };
      w.fetch = () => Promise.resolve({ ok: true, status: 200, json: () => Promise.resolve({}), text: () => Promise.resolve('') });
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
  const w = dom.window;
  opened.push(w);
  await sleep(1700);
  return { w, dom, errors };
}

const listEl = w => w.document.getElementById('cmdList');
const click = (w, el) => el.dispatchEvent(new w.MouseEvent('click', { bubbles: true, cancelable: true }));
const txt = el => (el ? el.textContent.replace(/\s+/g, ' ').trim() : '');
const rowOf = (w, k) => listEl(w).querySelector('.hz-row[data-zone-goto="' + k + '"]');
/* 2026-12-12 — 줄은 모니터링 전용이라 이동은 상단 대상 드롭다운/앱 내부 진입으로 한다 */
const gotoZone = (w, k) => { const s = w.document.getElementById('cmdTarget'); s.value = k; s.dispatchEvent(new w.Event('change', { bubbles: true })); };
const gotoProduction = w => w.jisuOpenZoneFromSidebar('production');

test('⑧ HOME → 출고: 목록 아래 [구역별 알림 · 상태][미확인 특이사항] 순서로 둘 다 남고, 오늘 전체 현황은 안 나온다', async () => {
  const p = await load();
  const w = p.w;
  try {
    assert.deepEqual(p.errors, [], p.errors.join(' | '));
    /* HOME 에는 셋 다 있다 */
    assert.equal(listEl(w).querySelectorAll('.home-zones').length, 1, 'HOME 에 구역별 알림이 없다');
    assert.equal(listEl(w).querySelectorAll('.home-memo').length, 1, 'HOME 에 미확인 특이사항이 없다');
    assert.equal(listEl(w).querySelectorAll('.home-sum').length, 1, 'HOME 에 오늘 전체 현황이 없다');
    gotoZone(w, 'outbound');
    await sleep(180);
    assert.equal(w.document.getElementById('cmdTarget').value, 'outbound', '출고로 이동하지 않았다');
    const memo = listEl(w).querySelector('.home-memo');
    const zonesCard = listEl(w).querySelector('.home-zones');
    assert.ok(zonesCard, '출고 화면에서 구역별 알림이 사라졌다');
    assert.ok(memo, '출고 화면에서 미확인 특이사항 박스가 사라졌다');
    /* 순서: 구역별 알림 → 미확인 특이사항 */
    assert.ok(zonesCard.compareDocumentPosition(memo) & w.Node.DOCUMENT_POSITION_FOLLOWING, '미확인 특이사항이 구역별 알림 아래가 아니다');
    assert.match(txt(memo.querySelector('.hs-h')), /^미확인 특이사항 \d+$/, '특이사항 제목이 다르다: ' + txt(memo.querySelector('.hs-h')));
    assert.ok(memo.querySelector('.hm-item'), '시드한 미확인 특이사항 항목이 보이지 않는다');
    assert.equal(listEl(w).querySelectorAll('.home-sum').length, 0, '구역 화면에 오늘 전체 현황이 붙었다');
    /* 목록은 그대로 위에 */
    assert.ok(txt(listEl(w)).indexOf('출고 RAS-2 10 TON') >= 0, '출고 작업 목록이 사라졌다');
  } finally { softClose(w); }
});

test('⑨ 출고 → 생산(통합 보기): 생산 A~H 목록 아래에도 구역별 알림 + 미확인 특이사항이 함께 남는다', async () => {
  const p = await load();
  const w = p.w;
  try {
    assert.deepEqual(p.errors, [], p.errors.join(' | '));
    gotoZone(w, 'outbound');
    await sleep(150);
    gotoProduction(w);
    await sleep(200);
    assert.match(txt(w.document.getElementById('cmdTargetLabel')), /생산 \(PRODUCTION\)/, '생산 통합 보기로 가지 않았다');
    assert.ok(listEl(w).querySelector('.home-zones'), '생산 통합 보기에서 구역별 알림이 사라졌다');
    assert.ok(listEl(w).querySelector('.home-memo'), '생산 통합 보기에서 미확인 특이사항이 사라졌다');
    assert.equal(listEl(w).querySelectorAll('.home-zones').length, 1, '구역별 알림 카드가 중복된다');
    assert.equal(listEl(w).querySelectorAll('.hz-row.is-current').length, 0, '생산 통합 보기에 현재 구역 강조(is-current)가 생겼다');
    assert.equal(listEl(w).querySelectorAll('.home-sum').length, 0, '생산 통합 보기에 오늘 전체 현황이 붙었다');
    /* 다른 구역으로 나가도 계속 유지 */
    gotoZone(w, 'pitch');
    await sleep(180);
    assert.ok(listEl(w).querySelector('.home-memo'), '피치 화면에서 미확인 특이사항이 사라졌다');
    assert.ok(listEl(w).querySelector('.home-zones'), '피치 화면에서 구역별 알림이 사라졌다');
  } finally { softClose(w); }
});

test('⑩ 구역별 알림 7줄은 그대로(개수·순서·캐릭터) — 미확인 특이사항을 붙여도 배치는 안 바뀐다', async () => {
  const p = await load();
  const w = p.w;
  try {
    assert.deepEqual(p.errors, [], p.errors.join(' | '));
    const rows = [...listEl(w).querySelectorAll('.hz-row')];
    assert.deepEqual(rows.map(r => r.getAttribute('data-zone-goto')), ZONE_KEYS, '구역 줄 순서가 바뀌었다');
    rows.forEach(r => assert.ok(r.querySelector('.hz-char svg'), '구역 캐릭터가 사라졌다'));
  } finally { softClose(w); }
});

test('⑪ 줄(.hz-row)을 눌러도 아무 동작이 없다 — div·pointer-events:none, cmdTarget·라벨·목록이 그대로', async () => {
  const p = await load();
  const w = p.w;
  try {
    assert.deepEqual(p.errors, [], p.errors.join(' | '));
    const rows = [...listEl(w).querySelectorAll('.hz-row')];
    assert.equal(rows.length, 7, '구역 줄이 7개가 아니다');
    rows.forEach(r => {
      assert.equal(r.tagName, 'DIV', r.getAttribute('data-zone-goto') + ' 줄이 div 가 아니다(버튼이면 눌린다)');
      assert.equal(w.getComputedStyle(r).pointerEvents, 'none', r.getAttribute('data-zone-goto') + ' 줄에 pointer-events:none 이 없다');
      assert.equal(w.getComputedStyle(r).cursor, 'default', r.getAttribute('data-zone-goto') + ' 줄 커서가 default 가 아니다');
      assert.equal(r.getAttribute('title'), null, r.getAttribute('data-zone-goto') + ' 줄에 누르기 안내가 남아 있다');
    });
    const before = { t: w.document.getElementById('cmdTarget').value, label: txt(w.document.getElementById('cmdTargetLabel')), head: txt(listEl(w)).slice(0, 60) };
    for (const r of rows) { click(w, r); await sleep(40); }
    assert.equal(w.document.getElementById('cmdTarget').value, before.t, '줄을 눌렀더니 대상이 바뀌었다');
    assert.equal(txt(w.document.getElementById('cmdTargetLabel')), before.label, '줄을 눌렀더니 라벨이 바뀌었다');
    assert.equal(txt(listEl(w)).slice(0, 60), before.head, '줄을 눌렀더니 목록이 바뀌었다');
    assert.equal(listEl(w).querySelectorAll('.home-zones').length, 1, '구역별 알림 카드 구성이 바뀌었다');
    assert.equal(listEl(w).querySelectorAll('.home-memo').length, 1, '미확인 특이사항이 사라졌다');
    /* 이동 수단(드롭다운)은 그대로 동작한다 */
    gotoZone(w, 'outbound');
    await sleep(150);
    assert.equal(w.document.getElementById('cmdTarget').value, 'outbound', '드롭다운 이동이 동작하지 않는다');
    assert.equal(listEl(w).querySelectorAll('.hz-row.is-current').length, 0, '출고 줄에 현재 구역 강조(is-current)가 생겼다');
  } finally { softClose(w); }
});
