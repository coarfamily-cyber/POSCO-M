// 실행: node --test tests/drive-patch-20261207.test.js
//        (개별 실행: node tests/drive-patch-20261207.test.js JISU/index.html)
// 2026-12-07 수뽕 님 승인("ㅇㅇ") — Google Drive 패치(posco-m-jisu-patch-202612062000.zip) 3건 반영 회귀 테스트.
//  ① 키오스크(html.kiosk)·작업자(body.worker-zone-only) 화면에서 비서실장 버튼(#jisuChiefBtn)을 숨긴다
//  ② 일괄등록 콤마 목록("2027-03-01, 3/5") · 범위("2027-03-01 ~ 3/5")에서 뒤 날짜가 앞 날짜의 연도를 이어받는다
//     (예전에는 inferBatchYear 로 연도를 따로 추정해 2027-05-01, 6/5 가 2026-06-05 로 되돌아갔다)
//  ③ 이월(refresh) 때 window.jisuChiefMoodSync() 로 비서실장 표정을 함께 갱신한다
// 가짜 Firebase + 가짜 IndexedDB + fetch 차단: 운영 DB·Web Push·ntfy 로 나가지 않는다(실제 알림 금지).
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
const swPath = path.join(path.dirname(FILE), 'sw.js');
const sw = fs.readFileSync(swPath, 'utf8');
const sleep = ms => new Promise(r => setTimeout(r, ms));

const BUILD = (html.match(/<meta name="jisu-build" content="(\d{12})">/) || [])[1];

async function load(opts = {}) {
  const errors = [];
  const vc = new VirtualConsole();
  const envOnly = m => /Not implemented: (HTMLCanvasElement\.prototype\.getContext|window\.scrollTo)/.test(m);
  vc.on('jsdomError', e => { const m = String(e.message || e); if (!envOnly(m)) errors.push('jsdom: ' + m.slice(0, 200)); });
  vc.on('error', (...a) => { const m = a.map(String).join(' '); if (!envOnly(m)) errors.push('error: ' + m.slice(0, 200)); });
  const fake = makeFakeFirebase();
  const dom = new JSDOM(html, {
    url: opts.url || 'https://jisu.test/POSCO-M/JISU/index.html',
    runScripts: 'dangerously', pretendToBeVisual: true, virtualConsole: vc,
    beforeParse(w) {
      quietWindow.install(w);
      w.firebase = fake.firebase;
      w.indexedDB = fidb.indexedDB;
      ['IDBKeyRange', 'IDBObjectStore', 'IDBIndex', 'IDBCursor', 'IDBCursorWithValue', 'IDBDatabase', 'IDBTransaction', 'IDBRequest', 'IDBOpenDBRequest', 'IDBFactory', 'IDBVersionChangeEvent'].forEach(n => { if (fidb[n]) w[n] = fidb[n]; });
      w.alert = () => { }; w.confirm = () => true;
      w.matchMedia = w.matchMedia || (() => ({ matches: false, addListener() { }, removeListener() { }, addEventListener() { }, removeEventListener() { } }));
      w.ResizeObserver = w.ResizeObserver || class { observe() { } unobserve() { } disconnect() { } };
      w.IntersectionObserver = w.IntersectionObserver || class { observe() { } unobserve() { } disconnect() { } };
      w.scrollTo = () => { };
      w.URL.createObjectURL = () => 'blob:fake-url';
      w.URL.revokeObjectURL = () => { };
      w.fetch = () => Promise.resolve({ ok: true, status: 200, json: () => Promise.resolve({}), text: () => Promise.resolve('') });
      w.XMLHttpRequest = class { open() { } send() { } setRequestHeader() { } addEventListener() { } };
    }
  });
  await sleep(opts.wait || 1400);
  if (dom.window.jisuSetBatchView) dom.window.jisuSetBatchView(true);
  return { w: dom.window, dom, errors };
}

function preview(w, text, target) {
  const doc = w.document;
  if (target) doc.getElementById('czBatchTarget').value = target;
  const t = doc.getElementById('czBatchText');
  t.value = text;
  t.dispatchEvent(new w.Event('input', { bubbles: true }));
  return JSON.parse(JSON.stringify(w.jisuBatchPreviewData() || []));
}
const datesOf = p => p.map(g => g.date);

/* ───────────────── 빌드 표기 ───────────────── */
test('빌드 — jisu-build · sw.js 머리말 · 보조 스크립트·지도 캐시 버스팅이 이번 빌드로 맞춰져 있다', () => {
  const build = (html.match(/<meta name="jisu-build" content="(\d{12})">/) || [])[1];
  assert.equal(build, BUILD, 'jisu-build 가 이번 빌드가 아니다: ' + build);
  assert.match(sw, new RegExp('^/\\* jisu-sw ' + BUILD), 'sw.js 머리말 버전이 이번 빌드가 아니다');
  assert.ok(html.includes('qr-gen.js?v=' + build), 'qr-gen.js 캐시 버스팅이 빌드와 다르다');
  /* 2026-12-18: login-gate.js 만 별도 꼬리표(?v=202612181220)로 올렸다 — 페이지 빌드 꼬리표·다른 에셋은 그대로 */
  var _lgv = (html.match(/login-gate\.js\?v=(\d{12})/) || [])[1];
  assert.ok(_lgv && _lgv >= build, 'login-gate.js 캐시 버스팅이 빌드보다 뒤처졌다: ' + _lgv);
  assert.ok(html.includes('src="./assets/plant-map-hextech.webp?v=' + build + '"'), '지도 1안(기본) 캐시 버스팅이 빌드와 다르다');
  assert.ok(html.includes("rain:'./assets/plant-map-rain.webp?v=" + build + "'") &&
            html.includes("snow:'./assets/plant-map-snow.webp?v=" + build + "'"), '날씨별 지도 캐시 버스팅이 빌드와 다르다');
});

/* ───────────────── ① 키오스크·작업자 화면 비서실장 버튼 숨김 ───────────────── */
test('① 키오스크·작업자 화면에서 #jisuChiefBtn 을 숨기는 규칙이 있고, 관리자 화면은 건드리지 않는다', () => {
  const rules = [];
  const styleRe = /<style[^>]*>([\s\S]*?)<\/style>/g;
  let m;
  while ((m = styleRe.exec(html))) {
    for (const line of m[1].split(/\r?\n/)) if (line.includes('jisuChiefBtn') && line.includes('display:none')) rules.push(line.trim());
  }
  const hideAll = rules.filter(l => /html\.kiosk #jisuChiefBtn\s*,\s*body\.worker-zone-only #jisuChiefBtn\s*\{/i.test(l));
  assert.equal(hideAll.length, 1, '#jisuChiefBtn 키오스크·작업자 숨김 규칙이 정확히 1개가 아니다: ' + JSON.stringify(rules));
  /* 그 규칙의 선택자 전부가 키오스크·작업자 화면으로만 한정된다(관리자 화면은 대상이 아니다) */
  const sel = hideAll[0].slice(0, hideAll[0].indexOf('{')).trim();
  sel.split(',').map(s => s.trim()).forEach(s => {
    assert.match(s, /^(html\.kiosk|body\.worker-zone-only) #jisuChiefBtn$/, '관리자 화면까지 숨기는 선택자가 있다: ' + s);
  });
  assert.match(hideAll[0], /display:\s*none\s*!important/, 'display:none !important 가 아니다');
  /* 화면 클래스를 붙이는 규칙 밖에서 #jisuChiefBtn 자체를 숨기는 규칙은 없다 */
  assert.ok(!rules.some(l => /(^|[,{}])\s*#jisuChiefBtn\s*\{[^}]*display:\s*none/.test(l)), '관리자 화면까지 숨기는 규칙이 있다');
  /* ?zone= · ?kiosk=1 이 실제로 그 클래스를 html/body 에 붙인다 */
  assert.ok(html.includes("document.documentElement.classList.add('worker-zone-only')"), '작업자 html 클래스 부여 코드가 없다');
  assert.ok(html.includes("document.body.classList.add('worker-zone-only')"), '작업자 body 클래스 부여 코드가 없다');
  assert.ok(html.includes("q.get('kiosk')==='1'") && html.includes("classList.add('kiosk')"), '?kiosk=1 클래스 부여 코드가 없다');
});

test('①-2 ?zone= 작업자 화면에서도 규칙이 적용된다(html·body 모두 worker-zone-only)', async () => {
  const p = await load({ url: 'https://jisu.test/POSCO-M/JISU/index.html?zone=production-e', wait: 1600 });
  try {
    assert.ok(p.w.document.documentElement.classList.contains('worker-zone-only'), 'html 에 worker-zone-only 가 없다');
    assert.ok(p.w.document.body.classList.contains('worker-zone-only'), 'body 에 worker-zone-only 가 없다');
  } finally { p.dom.window.close(); }
});

test('①-3 ?kiosk=1 화면은 html.kiosk 클래스를 얻는다', async () => {
  const p = await load({ url: 'https://jisu.test/POSCO-M/JISU/index.html?kiosk=1', wait: 1600 });
  try {
    assert.ok(p.w.document.documentElement.classList.contains('kiosk'), 'html 에 kiosk 가 없다');
  } finally { p.dom.window.close(); }
});

/* ───────────────── ② 일괄등록 뒤 날짜 연도 이어받기 ───────────────── */
test('② 콤마 목록 — "2027-05-01, 6/5" 의 뒤 날짜가 앞 연도(2027)를 이어받는다', async () => {
  const p = await load();
  try {
    const d = datesOf(preview(p.w, '2027-05-01, 6/5\n입고 20 TON', 'inbound'));
    assert.deepEqual(d, ['2027-05-01', '2027-06-05'], '뒤 날짜 연도가 앞 날짜를 이어받지 않았다: ' + JSON.stringify(d));
  } finally { p.dom.window.close(); }
});

test('② 범위 — "2027-05-25 ~ 6/5" 가 2027년 5/25~6/5 로 등록된다(2026 으로 되돌아가지 않음)', async () => {
  const p = await load();
  try {
    const d = datesOf(preview(p.w, '2027-05-25 ~ 6/5\n입고 20 TON', 'inbound'));
    assert.equal(d[0], '2027-05-25', '시작 날짜가 다르다: ' + d[0]);
    assert.equal(d[d.length - 1], '2027-06-05', '끝 날짜가 다르다: ' + d[d.length - 1]);
    assert.equal(d.length, 12, '범위 일수가 12일이 아니다: ' + d.length);
    assert.ok(d.every(x => x.startsWith('2027-')), '2027년이 아닌 날짜가 섞였다: ' + JSON.stringify(d));
  } finally { p.dom.window.close(); }
});

test('② 회귀 — 해를 넘기는 "12/31, 1/1" 은 예전대로 다음 해 1/1 로 넘어간다', async () => {
  const p = await load();
  try {
    const d = datesOf(preview(p.w, '12/31, 1/1\n입고 20 TON', 'inbound'));
    assert.equal(d.length, 2, '두 날짜가 아니다: ' + JSON.stringify(d));
    assert.ok(d[0].endsWith('-12-31') && d[1].endsWith('-01-01'), '12/31·1/1 이 아니다: ' + JSON.stringify(d));
    assert.equal(Number(d[1].slice(0, 4)), Number(d[0].slice(0, 4)) + 1, '해가 넘어가지 않았다: ' + JSON.stringify(d));
  } finally { p.dom.window.close(); }
});

test('② 회귀 — 명시 연도가 없는 목록("11/26, 11/27")은 같은 해 두 날짜 그대로', async () => {
  const p = await load();
  try {
    const d = datesOf(preview(p.w, '11/26, 11/27\n입고 20 TON', 'inbound'));
    assert.equal(d.length, 2, '두 날짜가 아니다: ' + JSON.stringify(d));
    assert.ok(d[0].endsWith('-11-26') && d[1].endsWith('-11-27'), '11/26·11/27 이 아니다: ' + JSON.stringify(d));
    assert.equal(d[0].slice(0, 4), d[1].slice(0, 4), '같은 해가 아니다: ' + JSON.stringify(d));
  } finally { p.dom.window.close(); }
});

/* ───────────────── ③ 이월 refresh 의 비서실장 표정 동기화 ───────────────── */
test('③ 이월(refresh) 가 window.jisuChiefMoodSync() 를 호출하고, 그 함수가 실제로 정의돼 있다', async () => {
  const p = await load();
  try {
    const w = p.w;
    assert.equal(typeof w.jisuChiefMoodSync, 'function', 'window.jisuChiefMoodSync 가 없다');
    let called = 0;
    const orig = w.jisuChiefMoodSync;
    w.jisuChiefMoodSync = function () { called++; return orig.apply(this, arguments); };
    assert.equal(typeof w.jisuCarryRefresh, 'function', 'window.jisuCarryRefresh 가 없다');
    w.jisuCarryRefresh();
    assert.equal(called, 1, '이월 refresh 가 jisuChiefMoodSync 를 부르지 않았다');
    /* 그 함수가 없어도(예전 화면 캐시) 이월 갱신은 계속 돈다 */
    w.jisuChiefMoodSync = undefined;
    assert.doesNotThrow(() => w.jisuCarryRefresh(), 'jisuChiefMoodSync 가 없을 때 이월 갱신이 던졌다');
  } finally { p.dom.window.close(); }
});
