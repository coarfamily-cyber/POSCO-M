// 실행: node --test tests/hz-no-current-20261212.test.js
//        (개별 실행: node tests/hz-no-current-20261212.test.js JISU/index.html)
// 2026-12-12 수뽕 님 지시 "지도에서 버튼누르면 구역별알림에 표시되던데 표시안나오게해줘 모니터링만 되게할거야"
//   → 사이드바 '구역별 알림 · 상태'(homeZones) 7줄에서 '지금 보는 구역' 표시(is-current 클래스 · aria-current 속성 ·
//     파란 배경 rgba(56,189,248,.10) · 안쪽 1px 선 · 구역명 #e0f2fe)을 완전히 없앴다.
//     지도 구역 핀·상단 드롭다운·대상 버튼·생산 A~H 통합 보기 어느 진입로로 들어가도 7줄의 모양은 HOME 과 똑같고,
//     상태(대기·정상·주의·지연·긴급) 계산·배지·캐릭터·토론 말풍선만 그대로 남는다(순수 모니터링).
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
const DONE_AT = today.slice(5, 7) + '. ' + today.slice(8, 10) + '. 19:00'; /* 08·18시 마감 뒤에도 완료 카드 유지 */

const ZONE_KEYS = ['outbound', 'inbound', 'production', 'packaging', 'packaging-d', 'pitch', 'environment'];
const ZONE_NAMES = ['출고 (OUTBOUND)', '입고 (INBOUND)', '생산 (PRODUCTION)', '포장 2동 (PACKAGING · 2)', '포장 3동 (PACKAGING · 3)', '피치 (PITCH)', '환경 (ENVIRONMENT)'];

function seedItems() {
  return [
    { id: 'ob', target: 'outbound', kind: 'instruction', text: '출고 RAS-2 10 TON', at: NOW, day: today },
    { id: 'obs', target: 'outbound:RAS-2', kind: 'instruction', text: '출고 RAS-2 2 LOT', at: NOW, day: today },
    { id: 'ib', target: 'inbound', kind: 'instruction', text: '입고 SH 8 TON', at: NOW, day: today },
    { id: 'pa', target: 'production-a', kind: 'instruction', text: '생산A 성형 20 TON', at: NOW, day: today },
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

async function load(memos) {
  const errors = [];
  const vc = new VirtualConsole();
  const envOnly = m => /Not implemented: (HTMLCanvasElement\.prototype\.getContext|window\.scrollTo)/.test(m);
  vc.on('jsdomError', e => { const m = String(e.message || e); if (!envOnly(m)) errors.push('jsdom: ' + m.slice(0, 200)); });
  vc.on('error', (...a) => { const m = a.map(String).join(' '); if (!envOnly(m)) errors.push('error: ' + m.slice(0, 200)); });
  const fake = makeFakeFirebase();
  const seed = {
    [KEY]: JSON.stringify(seedItems()),
    'jisu-memos-v1': JSON.stringify(memos || []),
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
const rows = w => [...listEl(w).querySelectorAll('.hz-row')];
const rowOf = (w, k) => listEl(w).querySelector('.hz-row[data-zone-goto="' + k + '"]');
const click = (w, el) => el.dispatchEvent(new w.MouseEvent('click', { bubbles: true, cancelable: true }));
const txt = el => (el ? el.textContent.replace(/\s+/g, ' ').trim() : '');
const label = w => txt(w.document.getElementById('cmdTargetLabel'));
const gotoZone = (w, k) => { const s = w.document.getElementById('cmdTarget'); s.value = k; s.dispatchEvent(new w.Event('change', { bubbles: true })); };
const mapPin = (w, k) => w.document.querySelector('#mapStage button.hotspot-pill[data-toggle-zone="' + k + '"]');
/* 7줄의 배경·테두리(그림자)·모서리 — HOME 값과 비교해 '현재 구역'만 다르게 칠해지지 않았는지 본다 */
const rowStyles = w => rows(w).map(r => {
  const cs = w.getComputedStyle(r);
  return { k: r.getAttribute('data-zone-goto'), bg: cs.backgroundColor, shadow: cs.boxShadow, radius: cs.borderRadius };
});
function assertNoCurrent(w, where, homeStyles) {
  assert.equal(listEl(w).querySelectorAll('.hz-row.is-current').length, 0, where + ': is-current 줄이 남아 있다');
  assert.equal(listEl(w).querySelectorAll('[aria-current]').length, 0, where + ': aria-current 가 붙은 요소가 있다');
  assert.equal(w.document.querySelectorAll('.hz-row.is-current').length, 0, where + ': 문서 어디에도 is-current 줄이 있다');
  const st = rowStyles(w);
  assert.equal(st.length, 7, where + ': 구역 줄이 7개가 아니다(' + st.length + ')');
  if (homeStyles) {
    st.forEach((s, i) => {
      const h = homeStyles[i];
      assert.equal(s.k, h.k, where + ': 줄 순서가 HOME 과 다르다');
      assert.equal(s.bg, h.bg, where + ': ' + s.k + ' 줄 배경이 HOME 과 다르다(' + s.bg + ' vs ' + h.bg + ')');
      assert.equal(s.shadow, h.shadow, where + ': ' + s.k + ' 줄 테두리·그림자가 HOME 과 다르다(' + s.shadow + ' vs ' + h.shadow + ')');
      assert.equal(s.radius, h.radius, where + ': ' + s.k + ' 줄 모서리가 HOME 과 다르다');
    });
  }
}

/* ───────── ① 소스: is-current·aria-current 표시가 완전히 빠졌다 ───────── */
test('① 소스 — homeZones 에 isCur/is-current/aria-current 가 없고, CSS 의 is-current 규칙도 0개', () => {
  assert.ok(BUILD, 'jisu-build 를 찾지 못했다');
  assert.match(sw, new RegExp('jisu-sw ' + BUILD), 'sw.js 머리말이 이번 빌드가 아니다');
  /* 주석은 "없앴다"는 설명을 답으므로, 주석을 뺀 코드에서만 본다 */
  const CODE = html.replace(/\/\*[\s\S]*?\*\//g, '');
  const fnStart = CODE.indexOf('function homeZones(activeKey){');
  const fn = fnStart < 0 ? '' : CODE.slice(fnStart, CODE.indexOf('\n    }', fnStart));
  assert.ok(fn.length > 300, 'homeZones 본문을 찾지 못했다');
  assert.doesNotMatch(fn, /isCur/, 'homeZones 안에 isCur 계산이 남아 있다');
  assert.doesNotMatch(fn, /is-current/, 'homeZones 안에 is-current 클래스가 남아 있다');
  assert.equal(CODE.indexOf('aria-current'), -1, '코드에 aria-current 가 남아 있다');
  /* 상태 단계 클래스(대기·정상·주의·지연·긴급)는 그대로 — 순수 모니터링 표시 */
  assert.match(fn, /'<div class="hz-row is-'\+lvl/, '상태 클래스(is-<level>)로 줄을 그리지 않는다');
  assert.match(fn, /zoneCharSvg\(r\.shape,'',mood\)/, '구역 캐릭터가 빠졌다');
  assert.match(fn, /hz-badge/, '상태 배지가 빠졌다');
  assert.match(fn, /hz-text/, '상태 문구가 빠졌다');
  /* 토론 말풍선이 줄을 찾는 데 쓰는 data-zone-goto 는 유지 */
  assert.match(fn, /data-zone-goto="'\+esc\(r\.key\)\+'"/, 'data-zone-goto 가 빠져 구역 토론 말풍선이 붙지 못한다');
  /* CSS — 현재 구역 하이라이트 규칙이 하나도 없다 */
  assert.equal(CODE.indexOf('is-current'), -1, '코드·CSS 에 is-current 가 남아 있다');
  /* 상태 색 규칙은 그대로 남아 있다 */
  ['.hz-row.is-ok .hz-badge', '.hz-row.is-late .hz-badge', '.hz-row.is-warn .hz-badge', '.hz-row.is-danger .hz-badge'].forEach(sel => {
    assert.ok(html.indexOf(sel + '{') >= 0, '상태 색 규칙이 사라졌다: ' + sel);
  });
  /* 빌드 꼬리표 동기화 — 보조 스크립트·매니페스트·아이콘 캐시 버스팅 */
  /* 2026-12-18: login-gate.js 만 별도 꼬리표(?v=202612181220)로 올렸다 — 페이지 빌드 꼬리표는 그대로 */
  var _lgv = (html.match(/login-gate\.js\?v=(\d{12})/) || [])[1];
  assert.ok(_lgv && _lgv >= BUILD, 'login-gate.js 캐시 버스팅이 빌드보다 뒤처졌다: ' + _lgv);
  assert.match(html, new RegExp('qr-gen\\.js\\?v=' + BUILD), 'qr-gen.js 캐시 버스팅이 이번 빌드가 아니다');
  const manifest = fs.readFileSync(path.join(__dirname, '..', 'JISU', 'manifest.webmanifest'), 'utf8');
  assert.match(manifest, new RegExp('icon-192\\.png\\?v=' + BUILD), 'manifest 아이콘 버전이 이번 빌드가 아니다');
  const gate = fs.readFileSync(path.join(__dirname, '..', 'JISU', 'login-gate.js'), 'utf8');
  assert.match(gate, new RegExp('hs-logo-clear\\.png\\?v=' + BUILD), 'login-gate.js 자체 버전이 이번 빌드가 아니다');
});

/* ───────── ② HOME: 7줄이 상태 표시만 갖는다 ───────── */
test('② HOME — 7줄 · 순서 · 구역명 그대로, is-current 없음', async () => {
  const p = await load();
  const w = p.w;
  try {
    assert.deepEqual(p.errors, [], p.errors.join(' | '));
    assert.equal(listEl(w).querySelectorAll('.home-zones').length, 1, 'HOME 에 구역별 알림 카드가 1개가 아니다');
    assertNoCurrent(w, 'HOME');
    assert.deepEqual(rows(w).map(r => r.getAttribute('data-zone-goto')), ZONE_KEYS, '구역 순서가 바뀌었다');
    rows(w).forEach((r, i) => {
      const cls = [...r.classList];
      assert.equal(txt(r.querySelector('.hz-name')), ZONE_NAMES[i], ZONE_KEYS[i] + ' 구역명이 다르다');
      assert.equal(cls.filter(c => c === 'is-current').length, 0, ZONE_KEYS[i] + ' 줄에 is-current 가 붙었다');
      assert.equal(r.getAttribute('aria-current'), null, ZONE_KEYS[i] + ' 줄에 aria-current 가 붙었다');
      assert.ok(cls.some(c => /^is-(idle|ok|late|warn|danger)$/.test(c)), ZONE_KEYS[i] + ' 줄에 상태 클래스가 없다: ' + cls.join(' '));
      assert.ok(r.querySelector('.hz-char svg'), ZONE_KEYS[i] + ' 캐릭터가 없다');
      assert.ok(txt(r.querySelector('.hz-badge')), ZONE_KEYS[i] + ' 배지가 없다');
    });
  } finally { softClose(w); }
});

/* ───────── ③ 지도 구역 핀 클릭 — 표시가 생기지 않는다 (수뽕 님 지시 원문) ───────── */
test('③ 지도에서 출고 핀 클릭 — 사이드바 7줄에 is-current 0개, 배경·테두리·모서리가 HOME 과 동일', async () => {
  const p = await load();
  const w = p.w;
  try {
    assert.deepEqual(p.errors, [], p.errors.join(' | '));
    const homeStyles = rowStyles(w);
    const homeBadges = rows(w).map(r => txt(r.querySelector('.hz-badge')));
    const pin = mapPin(w, 'outbound');
    assert.ok(pin, '지도에 출고 핀(button.hotspot-pill[data-toggle-zone="outbound"])이 없다');
    click(w, pin);
    await sleep(250);
    /* 지도 핀은 지도 위 구역 창과 함께 사이드바 대상도 그 구역으로 바꾼다 */
    assert.equal(w.document.getElementById('cmdTarget').value, 'outbound', '지도 핀 클릭이 사이드바 대상을 출고로 바꾸지 않았다');
    assert.equal(label(w), '· 출고', '라벨이 다르다: ' + label(w));
    assert.ok(txt(listEl(w)).indexOf('출고 RAS-2 10 TON') >= 0, '출고 작업 목록이 보이지 않는다');
    assert.equal(listEl(w).querySelectorAll('.home-zones').length, 1, '구역 화면에서 구역별 알림 카드가 1개가 아니다');
    assertNoCurrent(w, '지도 핀 → 출고', homeStyles);
    /* 알림 계산은 그대로 — 배지가 HOME 과 같다 */
    assert.deepEqual(rows(w).map(r => txt(r.querySelector('.hz-badge'))), homeBadges, '지도 핀으로 들어간 뒤 알림 배지가 달라졌다');
    /* 다른 지도 핀(입고·피치)도 같은 결과 */
    for (const k of ['inbound', 'pitch']) {
      const b = mapPin(w, k);
      assert.ok(b, '지도에 ' + k + ' 핀이 없다');
      click(w, b);
      await sleep(200);
      assertNoCurrent(w, '지도 핀 → ' + k, homeStyles);
    }
  } finally { softClose(w); }
});

/* ───────── ④ 드롭다운·대상 버튼·생산 통합 보기 — 어디서도 표시가 없다 ───────── */
test('④ 드롭다운 이동(출고→입고→포장3동→피치→환경)·생산 A~H 통합 보기에서도 is-current 없음', async () => {
  const p = await load();
  const w = p.w;
  try {
    assert.deepEqual(p.errors, [], p.errors.join(' | '));
    const homeStyles = rowStyles(w);
    for (const [k, lab] of [['outbound', '· 출고'], ['inbound', '· 입고'], ['packaging-d', '· 포장(3동)'], ['pitch', '· 피치'], ['environment', '· 환경']]) {
      gotoZone(w, k);
      await sleep(180);
      assert.equal(label(w), lab, k + ' 라벨이 다르다: ' + label(w));
      assertNoCurrent(w, '드롭다운 → ' + k, homeStyles);
    }
    /* 지도 대상 빠른 버튼(data-zone-btn) */
    const quick = w.document.querySelector('[data-zone-btn="outbound"]');
    if (quick) {
      click(w, quick);
      await sleep(180);
      assertNoCurrent(w, '대상 버튼 → 출고', homeStyles);
    }
    /* 생산 A~H 통합 보기 — 예전엔 생산 줄에 is-current 가 붙던 자리 */
    w.jisuOpenZoneFromSidebar('production');
    await sleep(220);
    assert.match(label(w), /생산 \(PRODUCTION\)/, '생산 통합 보기로 가지 않았다');
    assert.ok(listEl(w).querySelector('.zone-group-h'), '생산 통합 머리말이 없다');
    assertNoCurrent(w, '생산 A~H 통합', homeStyles);
    /* HOME 복귀 — 여전히 없음 */
    click(w, listEl(w).querySelector('[data-zone-home]'));
    await sleep(200);
    assert.equal(label(w), '· HOME', 'HOME 으로 돌아오지 않았다');
    assertNoCurrent(w, 'HOME 복귀', homeStyles);
  } finally { softClose(w); }
});

/* ───────── ⑥ 미확인 특이사항 박스 — 캐릭터만 한 단계 더 축소(78px·60px·68px), 롤링·[확인]은 그대로 ───────── */
test('⑥ 미확인 특이사항 — 박스 높이/안여백·양 캐릭터·글자 시작선이 축소값이고, 2건 롤링과 [확인]이 그대로 동작한다', async () => {
  const memos = [
    { id: 'm1', target: 'pitch', text: '피치 롤러 소음', at: NOW, day: today, ack: false },
    { id: 'm2', target: 'outbound', text: '출고 팔레트 파손', at: NOW, day: today, ack: false }
  ];
  const p = await load(memos);
  const w = p.w;
  try {
    assert.deepEqual(p.errors, [], p.errors.join(' | '));
    const card = listEl(w).querySelector('.home-memo');
    assert.ok(card, 'HOME 에 미확인 특이사항 박스가 없다');
    const cs = w.getComputedStyle(card);
    assert.equal(cs.minHeight, '78px', '박스 최소 높이가 78px 이 아니다: ' + cs.minHeight);
    assert.equal(cs.paddingTop, '8px', '박스 위 여백이 8px 이 아니다: ' + cs.paddingTop);
    assert.equal(cs.paddingBottom, '8px', '박스 아래 여백이 8px 이 아니다: ' + cs.paddingBottom);
    assert.equal(cs.paddingLeft, '12px', '박스 좌우 여백이 12px 이 아니다: ' + cs.paddingLeft);
    const char = card.querySelector('.hm-char');
    assert.ok(char, '양 캐릭터 이미지가 없다');
    assert.equal(w.getComputedStyle(char).width, '60px', '양 캐릭터 폭이 60px 이 아니다');
    assert.equal(w.getComputedStyle(char).position, 'absolute', '양 캐릭터 위치 방식이 바뀌었다');
    assert.equal(w.getComputedStyle(card.querySelector('.hs-h')).marginLeft, '68px', '제목줄 시작선이 68px 이 아니다');
    /* 2건 이상 — 3초 롤링 장치가 그대로 붙는다(트랙 + 1건 높이 고정 + 클론) */
    const list = card.querySelector('.hm-list');
    assert.ok(list, '특이사항 목록이 없다');
    await sleep(120);
    assert.ok(list.classList.contains('hm-roll'), '2건 이상인데 롤링(.hm-roll)이 걸리지 않았다');
    const track = list.querySelector('.hm-track');
    assert.ok(track, '롤링 트랙이 없다');
    assert.equal(track.querySelectorAll('.hm-item').length, 3, '본문 2건 + 클론 1건이 아니다');
    assert.ok(track.querySelector('.hm-item.hm-clone'), '이어붙일 클론 항목이 없다');
    /* 2026-12-12 memoRoll 개선: 레이아웃이 없는 jsdom(offsetHeight 0)에서는 0px 붕괴 대신 비워 둔다 */
    assert.notEqual(list.style.height, '0px', '높이가 0px 로 붕괴했다');
    assert.ok(list.style.height === '' || /^\d+px$/.test(list.style.height), '1건 높이 고정값이 이상하다: ' + list.style.height);
    /* [확인] 버튼은 본문 버튼과 형제로 그대로 — 누르면 그 건만 목록에서 빠진다 */
    const acks = [...card.querySelectorAll('.hm-item:not(.hm-clone) .hm-ack')];
    assert.equal(acks.length, 2, '[확인] 버튼이 2개가 아니다');
    assert.equal(card.querySelectorAll('.hm-item:not(.hm-clone) .hm-body').length, 2, '본문 버튼(.hm-body)이 2개가 아니다');
    click(w, acks[0]);
    await sleep(200);
    assert.equal(listEl(w).querySelector('.home-memo .hs-h span').textContent, '1', '[확인] 뒤 건수 배지가 1 이 아니다');
  } finally { softClose(w); }
});

/* ───────── ⑦ 상태 표시는 깨지지 않는다 — 축소 뒤에도 7줄·캐릭터·배지 유지 ───────── */
test('⑦ 박스 축소 뒤에도 HOME 구성(구역별 알림 7줄 → 미확인 특이사항 → 오늘 전체 현황)과 is-current 없음이 그대로', async () => {
  const p = await load([{ id: 'm1', target: 'pitch', text: '피치 롤러 소음', at: NOW, day: today, ack: false }]);
  const w = p.w;
  try {
    assert.deepEqual(p.errors, [], p.errors.join(' | '));
    assert.equal(listEl(w).querySelectorAll('.home-zones').length, 1, '구역별 알림 카드가 없다');
    assert.equal(listEl(w).querySelectorAll('.home-memo').length, 1, '미확인 특이사항이 없다');
    assertNoCurrent(w, 'HOME');
    gotoZone(w, 'outbound');
    await sleep(200);
    assert.ok(listEl(w).querySelector('.home-memo'), '구역 화면에서 미확인 특이사항이 사라졌다');
    assertNoCurrent(w, '출고');
  } finally { softClose(w); }
});

/* ───────── ⑤ 모니터링 표시는 그대로 — 상태·배지·문구·캐릭터가 HOME 과 같다 ───────── */
test('⑤ 모니터링은 그대로 — 구역 화면 7줄의 상태 클래스·배지·문구가 HOME 과 완전히 같다', async () => {
  const p = await load();
  const w = p.w;
  try {
    assert.deepEqual(p.errors, [], p.errors.join(' | '));
    const snap = ws => rows(ws).map(r => ({
      k: r.getAttribute('data-zone-goto'),
      lvl: [...r.classList].filter(c => /^is-/.test(c)).join(','),
      badge: txt(r.querySelector('.hz-badge')),
      text: txt(r.querySelector('.hz-text')),
      char: r.querySelector('.hz-char svg') ? r.querySelector('.hz-char svg').getAttribute('class') : ''
    }));
    const home = snap(w);
    home.forEach(s => assert.ok(s.badge && s.text, s.k + ' 상태 표시가 비었다'));
    assert.ok(home.some(s => s.lvl.indexOf('is-danger') >= 0), '긴급(피치) 상태가 계산되지 않는다');
    const head = txt(listEl(w).querySelector('.home-zones .hs-h'));
    gotoZone(w, 'outbound');
    await sleep(200);
    assert.deepEqual(snap(w), home, '구역 화면에서 상태 표시가 HOME 과 달라졌다');
    assert.equal(txt(listEl(w).querySelector('.home-zones .hs-h')), head, '카드 제목/건수 배지가 HOME 과 다르다');
    assert.equal(w.jisuGetZoneAlertInfo('pitch').level, 'danger', '구역 화면에서 알림 계산이 달라졌다');
  } finally { softClose(w); }
});
