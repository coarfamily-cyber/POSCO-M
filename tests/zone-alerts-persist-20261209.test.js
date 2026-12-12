// 실행: node --test tests/zone-alerts-persist-20261209.test.js
//        (개별 실행: node tests/zone-alerts-persist-20261209.test.js JISU/index.html)
// 2026-12-09 수뽕 님 지시 [#42805] "구역 클릭하면 이동되는건 좋은데 구역알림 모두 안보이게되네 유지되게 해줘"
//   → 사이드바 '구역별 알림 · 상태'(homeZones)가 HOME 뿐 아니라
//     · 특정 구역(출고·입고·포장2동·포장3동·피치·환경 및 출고/입고 하위품목) 목록 아래에도,
//     · 생산 A~H 통합 보기(groupTarget==='production') 아래에도
//     그대로 남고, 지금 보고 있는 구역 줄만 은은하게 is-current 로 표시된다.
// 2026-12-12 수뽕 님 지시 "지도에서 버튼누르면 구역별알림에 표시되던데 표시안나오게해줘 모니터링만 되게할거야"
//   → is-current·aria-current(현재 구역 하이라이트)를 없앴다. 지도·드롭다운·통합 보기 어느 진입로로 들어가도
//     '구역별 알림 · 상태' 7줄은 HOME 과 완전히 같은 모습(순수 모니터링)이다. 카드 유지·알림 계산은 그대로.
//   기존 기능(구역 이동 openZoneFromSidebar · 생산 통합 HOME 버튼 · 실시간 알림 계산)은 그대로.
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
const sw = fs.readFileSync(path.join(__dirname, '..', 'JISU', 'sw.js'), 'utf8');
const KEY = 'jisu-commands-v1';
const BUILD = (html.match(/<meta name="jisu-build" content="(\d{12})">/) || [])[1];
const sleep = ms => new Promise(r => setTimeout(r, ms));
const today = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Seoul', year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date());
const NOW = today.slice(5, 7) + '. ' + today.slice(8, 10) + '. 09:00';
/* 완료 시각은 18:00 이후 — 08·18시 마감(rollover)이 어떤 시각에 돌아도 완료 카드를 숨기지 않게 한다 */
const DONE_AT = today.slice(5, 7) + '. ' + today.slice(8, 10) + '. 19:00';

const ZONE_KEYS = ['outbound', 'inbound', 'production', 'packaging', 'packaging-d', 'pitch', 'environment'];
/* 시드 기준 mood — 출고3중1완료=late · 입고2=late · 생산2=late · 포장1=late · 포장3 완료=ok · 피치 긴급=detect · 환경 없음=calm */
const ZONE_MOODS = ['late', 'late', 'late', 'late', 'ok', 'detect', 'calm'];
const ZONE_NAMES = ['출고 (OUTBOUND)', '입고 (INBOUND)', '생산 (PRODUCTION)', '포장 2동 (PACKAGING · 2)', '포장 3동 (PACKAGING · 3)', '피치 (PITCH)', '환경 (ENVIRONMENT)'];

function seedItems() {
  return [
    { id: 'ob', target: 'outbound', kind: 'instruction', text: '출고 RAS-2 10 TON', at: NOW, day: today },
    { id: 'obs', target: 'outbound:RAS-2', kind: 'instruction', text: '출고 RAS-2 2 LOT', at: NOW, day: today },
    { id: 'ib', target: 'inbound', kind: 'instruction', text: '입고 SH 8 TON', at: NOW, day: today },
    { id: 'ibs', target: 'inbound:SH', kind: 'instruction', text: '입고 SH 3 LOT', at: NOW, day: today },
    { id: 'pa', target: 'production-a', kind: 'instruction', text: '생산A 성형 20 TON', at: NOW, day: today },
    { id: 'ph', target: 'production-h', kind: 'instruction', text: '생산H 소성 6 TON', at: NOW, day: today },
    { id: 'pk', target: 'packaging', kind: 'instruction', text: '포장 2동 12 TON', at: NOW, day: today },
    { id: 'pk3', target: 'packaging-d', kind: 'instruction', text: '포장 3동 4 TON', at: NOW, day: today, completed: true, completedAt: DONE_AT },
    { id: 'pt', target: 'pitch', kind: 'instruction', text: '피치 4 PLT', at: NOW, day: today, urgent: true }
  ];
}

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
  opened.push(dom.window);
  await sleep(1700);
  return { w: dom.window, dom, errors };
}

const listEl = w => w.document.getElementById('cmdList');
const zones = w => [...listEl(w).querySelectorAll('.home-zones')];
const rows = w => [...listEl(w).querySelectorAll('.hz-row')];
const rowOf = (w, k) => listEl(w).querySelector('.hz-row[data-zone-goto="' + k + '"]');
const curRow = w => listEl(w).querySelector('.hz-row.is-current'); /* 2026-12-12 부터는 항상 null 이어야 한다 */
/* 현재 구역 표시가 어디에도 없다 — is-current 0개 · aria-current 0개 · HOME 과 배경·테두리·모서리 동일 */
function assertNoCurrent(w, where, homeStyle) {
  assert.equal(listEl(w).querySelectorAll('.hz-row.is-current').length, 0, where + ': is-current 줄이 남아 있다');
  assert.equal(listEl(w).querySelectorAll('.hz-row[aria-current]').length, 0, where + ': aria-current 가 붙은 줄이 있다');
  assert.equal(curRow(w), null, where + ': is-current 줄이 있다');
  if (homeStyle) {
    rows(w).forEach(r => {
      const cs = w.getComputedStyle(r), k = r.getAttribute('data-zone-goto');
      assert.equal(cs.backgroundColor, homeStyle.bg, where + ': ' + k + ' 줄 배경이 HOME 과 다르다');
      assert.equal(cs.boxShadow, homeStyle.shadow, where + ': ' + k + ' 줄 테두리·그림자가 HOME 과 다르다');
      assert.equal(cs.borderRadius, homeStyle.radius, where + ': ' + k + ' 줄 모서리가 HOME 과 다르다');
    });
  }
}
const rowStyle = w => {
  const cs = w.getComputedStyle([...listEl(w).querySelectorAll('.hz-row')][0]);
  return { bg: cs.backgroundColor, shadow: cs.boxShadow, radius: cs.borderRadius };
};
const click = (w, el) => el.dispatchEvent(new w.MouseEvent('click', { bubbles: true, cancelable: true }));
/* 2026-12-12 수뽕 님 지시 — '구역별 알림 · 상태' 줄(.hz-row)은 모니터링 전용이라 눌러서 이동하지 않는다.
   이동은 상단 대상 드롭다운(#cmdTarget change)과 지도 핀·대상 버튼으로 하고, 생산 A~H 통합 보기는
   앱 내부 진입(jisuOpenZoneFromSidebar('production'))만 남았다. */
const gotoZone = (w, k) => { const s = w.document.getElementById('cmdTarget'); s.value = k; s.dispatchEvent(new w.Event('change', { bubbles: true })); };
const gotoProduction = w => w.jisuOpenZoneFromSidebar('production');
const txt = el => (el ? el.textContent.replace(/\s+/g, ' ').trim() : '');
const label = w => txt(w.document.getElementById('cmdTargetLabel'));

/* HOME → 구역 → 다른 구역 이동을 한 번에: 항상 '구역별 알림 · 상태' 7줄이 살아 있는지 본다 */
function assertPersist(w, where) {
  const cards = zones(w);
  assert.equal(cards.length, 1, where + ': 구역별 알림 · 상태 카드가 정확히 1개가 아니다(' + cards.length + ')');
  assert.match(txt(cards[0].querySelector('.hs-h')), /^구역별 알림 · 상태 \d\/7$/, where + ': 카드 제목/배지가 다르다: ' + txt(cards[0].querySelector('.hs-h')));
  const r = rows(w);
  assert.equal(r.length, 7, where + ': 구역 행이 7개가 아니다(' + r.length + ')');
  assert.deepEqual(r.map(x => x.getAttribute('data-zone-goto')), ZONE_KEYS, where + ': 구역 순서가 다르다');
  r.forEach((x, i) => {
    assert.equal(txt(x.querySelector('.hz-name')), ZONE_NAMES[i], where + ': ' + ZONE_KEYS[i] + ' 구역명이 다르다');
    assert.ok(x.querySelector('.hz-char svg'), where + ': ' + ZONE_KEYS[i] + ' 캐릭터가 없다');
    assert.ok(txt(x.querySelector('.hz-badge')), where + ': ' + ZONE_KEYS[i] + ' 상태 배지가 없다');
  });
  /* 한 화면에 캐릭터가 두 벌 겹치지 않는다 — 그라데이션 id 중복 0 */
  const ids = [...listEl(w).querySelectorAll('linearGradient')].map(g => g.id);
  assert.equal(new Set(ids).size, ids.length, where + ': 그라데이션 id 가 중복된다: ' + ids.join(', '));
}

/* ───────── 1. 소스 구조 — 구역·생산 통합 분기에 homeZones 가 붙어 있다 ───────── */
test('① renderRest — 구역 목록·생산 A~H 통합 목록 아래에 homeZones(activeKey), HOME 은 homeSummary 그대로', () => {
  assert.ok(BUILD, 'jisu-build 를 찾지 못했다');
  assert.match(sw, new RegExp('jisu-sw ' + BUILD), 'sw.js 머리말이 이번 빌드가 아니다');
  assert.match(html, /function homeZones\(activeKey\)\{/, 'homeZones(activeKey) 시그니처가 아니다');
  /* 2026-12-12 — 현재 구역 하이라이트(is-current·aria-current)는 완전히 빠졌다 (주석을 뺀 코드에서 본다) */
  const CODE = html.replace(/\/\*[\s\S]*?\*\//g, '');
  assert.doesNotMatch(CODE, /isCur/, 'homeZones 에 isCur 계산이 남아 있다');
  assert.equal(CODE.indexOf('is-current'), -1, 'is-current 클래스·CSS 규칙이 남아 있다');
  assert.equal(html.indexOf('aria-current="true"'), -1, '지금 보는 구역 줄에 aria-current 가 남아 있다');
  /* 구역 분기 — 목록(또는 빈 안내) 뒤에 homeZones(normZoneRowKey(t))+homeMemos() (2026-12-12: 미확인 특이사항 유지) */
  assert.match(html, /\+homeZones\(normZoneRowKey\(t\)\)\+homeMemos\(\)\);/, '구역 목록 아래에 homeZones(+미확인 특이사항) 가 붙어 있지 않다');
  /* 생산 A~H 통합 분기 — 통합 목록 뒤에 homeZones('production')+homeMemos() */
  assert.match(html, /생산 라인에 등록된 내용이 없습니다\.<\/div>'\)\+homeZones\('production'\)\+homeMemos\(\)\);/, '생산 통합 보기 아래에 homeZones(+미확인 특이사항) 가 붙어 있지 않다');
  /* HOME 은 예전 그대로 homeSummary(homeZones+homeMemos+homeWork — 2026-12-12 오늘 전체 현황을 미확인 특이사항 밑으로) */
  assert.match(html, /function homeSummary\(\)\{ return homeZones\(\)\+homeMemos\(\)\+homeWork\(\); \}/, 'HOME 요약 구성이 바뀌었다');
  /* 현재 구역 표시는 없어졌다 — 그 자리에 선택/현재 구역 배경·테두리 규칙이 하나도 없다 */
  assert.doesNotMatch(html, /\.hz-row\.is-current\b/, 'is-current 스타일 규칙이 남아 있다');
  /* 구역 행 클릭·HOME 버튼·실시간 계산은 그대로 */
  assert.match(html, /function openZoneFromSidebar\(k\)\{/, 'openZoneFromSidebar 가 없다');
  assert.match(html, /function buildZoneAlertSnapshot\(\)/, 'buildZoneAlertSnapshot 이 없다');
  assert.match(html, /function getZoneAlertInfo\(zoneKey,snap\)/, 'getZoneAlertInfo 가 없다');
  assert.match(html, /if\(k==='production'\)\{ setTarget\(''\); groupTarget='production'; render\(\); return; \}/, '생산 통합 보기 진입이 바뀌었다');
  /* 2026-12-12 수뽕 님 지시 — 줄은 <button> 이 아니라 <div> 이고, 포인터 반응(확대·테두리·커서)이 없다 */
  assert.match(html, /return '<div class="hz-row is-'\+lvl/, '구역 줄이 div 로 그려지지 않는다(버튼이면 눌린다)');
  assert.match(html, /\.hz-row\{[^}]*cursor:default;pointer-events:none/, '구역 줄에 cursor:default·pointer-events:none 이 없다');
  assert.match(html, /\.hz-row:hover,\.hz-row:focus-visible,\.hz-row:active\{scale:1 !important;translate:0 0 !important;box-shadow:none !important;\}/,
    '구역 줄 hover/active 무반응 규칙이 없다');
  assert.doesNotMatch(html, /\.hz-row:hover\{background/, '구역 줄에 hover 배경 하이라이트가 남아 있다');
  assert.doesNotMatch(html, /closest\('\[data-zone-goto\]'\)/, '구역 줄 클릭 이동 리스너가 남아 있다');
});

/* ───────── 2. HOME → 출고 이동: 출고 내역 아래에 7줄 유지 + 출고 줄 is-current ───────── */
test('② HOME → 출고(outbound) 드롭다운 이동: 출고 내역이 보이고 그 아래에 구역별 알림 · 상태 7줄이 그대로 · 출고 줄도 강조 없음', async () => {
  const p = await load();
  const w = p.w;
  try {
    assert.deepEqual(p.errors, [], p.errors.join(' | '));
    assertPersist(w, 'HOME');
    assert.equal(curRow(w), null, 'HOME 에서는 is-current 줄이 없어야 한다');
    const homeBadges = rows(w).map(r => txt(r.querySelector('.hz-badge')));
    const homeStyle = rowStyle(w);

    gotoZone(w, 'outbound');
    await sleep(150);
    assert.equal(w.document.getElementById('cmdTarget').value, 'outbound', '출고로 이동하지 않았다');
    assert.equal(label(w), '· 출고', '라벨이 다르다: ' + label(w));
    assertPersist(w, '출고');
    /* 목록이 먼저, 카드가 그 아래 */
    const body = listEl(w);
    const firstZoneRow = body.querySelector('.hz-row');
    assert.ok(body.textContent.indexOf('출고 RAS-2 10 TON') >= 0, '출고 작업이 보이지 않는다');
    assert.ok(body.textContent.indexOf('출고 RAS-2 2 LOT') >= 0, '출고 하위품목 작업이 보이지 않는다');
    assert.ok(firstZoneRow && body.textContent.indexOf('출고 RAS-2 10 TON') < body.textContent.indexOf('구역별 알림 · 상태'), '구역별 알림 카드가 목록보다 위에 있다');
    /* 지도·드롭다운으로 출고에 들어가도 현재 구역 강조는 없다 (2026-12-12) */
    assertNoCurrent(w, '출고', homeStyle);
    /* 상태 배지는 HOME 과 같은 실시간 값 — 구역에 들어와도 알림 계산이 그대로 */
    assert.deepEqual(rows(w).map(r => txt(r.querySelector('.hz-badge'))), homeBadges, '구역 이동 뒤 알림 배지가 달라졌다');
    /* 다른 구역 작업은 섞이지 않는다 */
    assert.equal(body.textContent.indexOf('입고 SH 8 TON'), -1, '출고 화면에 입고 작업이 섞였다');
  } finally { softClose(w); }
});

/* ───────── 3. 출고 → 생산: 생산 A~H 통합 목록 아래에도 7줄 유지 ───────── */
test('③ 출고 상태에서 생산(production) 통합 보기: 생산 A~H 통합 목록 아래에도 7줄 유지 · 생산 줄 강조 없음 · HOME 버튼 동작', async () => {
  const p = await load();
  const w = p.w;
  try {
    assert.deepEqual(p.errors, [], p.errors.join(' | '));
    gotoZone(w, 'outbound');
    await sleep(120);
    gotoProduction(w);
    await sleep(150);
    assert.equal(label(w), '· 생산 (PRODUCTION)', '라벨이 다르다: ' + label(w));
    const head = listEl(w).querySelector('.zone-group-h');
    assert.ok(head, '생산 통합 머리말이 없다');
    assert.match(txt(head), /생산 A~H 통합 · 2건/, '통합 건수가 다르다: ' + txt(head));
    assertPersist(w, '생산 통합');
    assertNoCurrent(w, '생산 통합');
    const body = listEl(w).textContent;
    assert.ok(body.indexOf('생산A 성형 20 TON') >= 0 && body.indexOf('생산H 소성 6 TON') >= 0, '생산 A~H 작업이 보이지 않는다');
    assert.ok(body.indexOf('생산 A~H 통합') < body.indexOf('구역별 알림 · 상태'), '통합 목록 아래에 카드가 있지 않다');
    /* HOME 버튼 → HOME (is-current 없음) */
    click(w, listEl(w).querySelector('[data-zone-home]'));
    await sleep(150);
    assert.equal(listEl(w).querySelector('.zone-group-h'), null, 'HOME 으로 돌아오지 않았다');
    assert.equal(label(w), '· HOME');
    assertPersist(w, 'HOME 복귀');
    assert.equal(curRow(w), null, 'HOME 에 is-current 가 남았다');
  } finally { softClose(w); }
});

/* ───────── 4. 구역 사이 재이동 — 매번 7줄 유지 + is-current 가 따라간다 ───────── */
test('④ 구역 사이를 계속 옮겨도 7줄 유지 — 입고·포장2동·포장3동·피치·환경 어디서나 강조 없음, 작업도 그 구역 것만', async () => {
  const p = await load();
  const w = p.w;
  try {
    assert.deepEqual(p.errors, [], p.errors.join(' | '));
    const seq = [
      ['inbound', '입고 SH 8 TON', '· 입고'],
      ['packaging', '포장 2동 12 TON', '· 포장'],
      ['packaging-d', '포장 3동 4 TON', '· 포장(3동)'],
      ['pitch', '피치 4 PLT', '· 피치'],
      ['environment', '등록된 내용이 없습니다.', '· 환경']
    ];
    for (const [k, text, lab] of seq) {
      assert.ok(rowOf(w, k), k + ' 줄이 없다');
      gotoZone(w, k);
      await sleep(150);
      assertPersist(w, k + ' 이동 후');
      assertNoCurrent(w, k + ' 이동 후');
      assert.equal(label(w), lab, k + ' 라벨이 다르다: ' + label(w));
      assert.ok(listEl(w).textContent.indexOf(text) >= 0, k + ' 화면에 ' + text + ' 가 없다');
    }
    /* 환경 화면에서 출고로 되돌아오기 — 한 번 더 재이동 */
    gotoZone(w, 'outbound');
    await sleep(150);
    assertPersist(w, '환경 → 출고');
    assert.equal(curRow(w), null, '재이동 뒤 is-current 줄이 생겼다');
  } finally { softClose(w); }
});

/* ───────── 5. 하위품목(출고:RAS-2·입고:SH)에서도 카드 유지 · 현재 구역 강조는 없음 ───────── */
test('⑤ 출고 하위품목(outbound:RAS-2) · 입고 하위품목(inbound:SH)에서도 7줄 유지, 강조 없음', async () => {
  const p = await load();
  const w = p.w;
  try {
    assert.deepEqual(p.errors, [], p.errors.join(' | '));
    w.jisuSetTarget('outbound:RAS-2');
    await sleep(150);
    assert.equal(w.document.getElementById('cmdTarget').value, 'outbound', '하위품목 선택이 출고로 잡히지 않았다');
    assertPersist(w, '출고:RAS-2');
    assert.equal(curRow(w), null, '하위품목(출고) 화면에 is-current 줄이 생겼다');
    assert.ok(listEl(w).textContent.indexOf('출고 RAS-2 2 LOT') >= 0, '하위품목 작업이 보이지 않는다');

    w.jisuSetTarget('inbound:SH');
    await sleep(150);
    assertPersist(w, '입고:SH');
    assert.equal(curRow(w), null, '하위품목(입고) 화면에 is-current 줄이 생겼다');
    assert.ok(listEl(w).textContent.indexOf('입고 SH 3 LOT') >= 0, '입고 하위품목 작업이 보이지 않는다');
  } finally { softClose(w); }
});

/* ───────── 6. 상단 구역 버튼/dropdown 으로 이동해도 유지 (다른 진입로) ───────── */
test('⑥ 드롭다운(#cmdTarget change)·구역 버튼으로 이동해도 7줄 유지 · 현재 구역 강조 없음', async () => {
  const p = await load();
  const w = p.w;
  try {
    assert.deepEqual(p.errors, [], p.errors.join(' | '));
    const sel = w.document.getElementById('cmdTarget');
    sel.value = 'pitch';
    sel.dispatchEvent(new w.Event('change', { bubbles: true }));
    await sleep(150);
    assertPersist(w, '드롭다운 → 피치');
    assert.equal(curRow(w), null, '드롭다운으로 이동한 구역에 is-current 가 붙었다');
    assert.equal(label(w), '· 피치', '라벨이 다르다: ' + label(w));
    /* 전체(*) 칩/빈 값 → HOME */
    sel.value = '';
    sel.dispatchEvent(new w.Event('change', { bubbles: true }));
    await sleep(150);
    assertPersist(w, '드롭다운 → HOME');
    assert.equal(curRow(w), null, 'HOME 에 is-current 가 남았다');
  } finally { softClose(w); }
});

/* ───────── 7. 상태 배지(위험/경고 수)도 구역 화면에서 그대로 계산된다 ───────── */
test('⑦ 구역 화면의 카드 배지 = HOME 과 같은 실시간 계산(긴급 danger 포함) · 카드는 1개만', async () => {
  const p = await load();
  const w = p.w;
  try {
    assert.deepEqual(p.errors, [], p.errors.join(' | '));
    const headHome = txt(listEl(w).querySelector('.home-zones .hs-h'));
    assert.match(headHome, /^구역별 알림 · 상태 1\/7$/, 'HOME 카드 배지가 다르다: ' + headHome);
    assert.ok(rowOf(w, 'pitch').classList.contains('is-danger'), '긴급(피치) 줄이 danger 가 아니다');
    gotoZone(w, 'inbound');
    await sleep(150);
    assert.equal(txt(listEl(w).querySelector('.home-zones .hs-h')), headHome, '구역 화면 카드 배지가 HOME 과 다르다');
    assert.ok(rowOf(w, 'pitch').classList.contains('is-danger'), '구역 화면에서 긴급 줄 계산이 달라졌다');
    assert.equal(w.jisuGetZoneAlertInfo('pitch').level, 'danger', 'getZoneAlertInfo 가 구역 화면에서 다른 값을 준다');
  } finally { softClose(w); }
});
