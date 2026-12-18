// 실행: NODE_PATH=<jsdom 설치 경로> node --test tests/batch-sched-20261207.test.js
//        (개별 실행: NODE_PATH=<jsdom 설치 경로> node tests/batch-sched-20261207.test.js JISU/index.html)
// 2026-12-07 수뽕 님 최종 확정("합치면 안되 매일 반복작업이라서 톤수 넣어야되 똥백은 포장으로" + "출고 카드로 넣고 바로 배포") 회귀 테스트.
//  ① 일정표의 반복작업(같은 날짜·구역·글자)은 합치지 않고 각각 카드로 둔다 (12월 표 57항목 그대로)
//  ② 5열 톤수는 버리지 않고 그 행 날짜의 출고(outbound) 카드로 넣는다 — 0은 제외, '52.5 / L1 18t'는 '52.5 TON / L1 18t' (1대·18 TON 으로 바꾸지 않음)
//  ③ '똥백'·'똥백?' 은 2동 포장(packaging) 으로 자동 분류한다
//  ④ 칸 안 점 날짜('12. 9')·'포장 2 LOT'(라인 아님)·출하준비→출고 는 그대로 유지된다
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
const sw = fs.readFileSync(path.join(path.dirname(FILE), 'sw.js'), 'utf8');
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
const rowsOf = p => { const out = []; p.forEach(g => (g.items || []).forEach(it => out.push({ date: g.date, target: it.target, kind: it.kind, text: it.text, tonText: it.tonText, off: !!it._off }))); return out; };
const warnsOf = w => (w.jisuBatchWarnings ? w.jisuBatchWarnings() : []).slice();

/* 12월 일정표를 AI가 프롬프트 C 규칙대로 읽은 57줄 (칸 하나 = 항목 하나 · 반복작업 포함) */
const TABLE_57 = [
  '2026-12-07 | 출고 출하준비',
  '2026-12-07 | 출고 출하준비',
  '2026-12-09 | 포장 2 LOT',
  '2026-12-09 | 포장 8 LOT',
  '2026-12-08 | 출고 출하준비',
  '2026-12-08 | 출고 출하준비',
  '2026-12-09 | 포장 1 LOT',
  '2026-12-09 | 포장 2 LOT',
  '2026-12-10 | 포장 6 LOT',
  '2026-12-09 | 출고 출하준비',
  '2026-12-09 | 출고 출하준비',
  '2026-12-10 | 포장 1 LOT',
  '2026-12-10 | 포장 7 LOT',
  '2026-12-11 | 포장 1 LOT',
  '2026-12-10 | 출고 출하준비',
  '2026-12-10 | 출고 출하준비',
  '2026-12-11 | 포장 1 LOT',
  '2026-12-11 | 포장 8 LOT',
  '2026-12-11 | 포장 0.5 LOT',
  '2026-12-11 | 출고 출하준비',
  '2026-12-11 | 출고 출하준비',
  '2026-12-15 | 포장 8 LOT',
  '2026-12-15 | 포장 3 LOT',
  '2026-12-15 | 포장 4 LOT',
  '2026-12-16 | 포장 8 LOT',
  '2026-12-15 | 출고 출하준비',
  '2026-12-15 | 출고 출하준비',
  '2026-12-16 | 포장 2.5 LOT',
  '2026-12-17 | 포장 5 LOT',
  '2026-12-16 | 출고 출하준비',
  '2026-12-16 | 출고 출하준비',
  '2026-12-17 | 포장 6 LOT',
  '2026-12-17 | 포장 3 LOT',
  '2026-12-18 | 포장 4 LOT',
  '2026-12-17 | 출고 출하준비',
  '2026-12-18 | 포장 3 LOT',
  '2026-12-18 | 출고 출하준비',
  '2026-12-22 | 포장 7 LOT',
  '2026-12-22 | 포장 3.5 LOT',
  '2026-12-23 | 포장 5 LOT',
  '2026-12-23 | 포장 2 LOT',
  '2026-12-23 | 포장 L1 1 LOT',
  '2026-12-23 | 포장 구형화포장?',
  '2026-12-19 | 똥백?',
  '2026-12-22 | 출고 출하준비',
  '2026-12-22 | 출고 출하준비',
  '2026-12-29 | 포장 6 LOT',
  '2026-12-23 | 출고 출하준비',
  '2026-12-29 | 포장 4.5 LOT',
  '2026-12-30 | 포장 4 LOT',
  '2026-12-30 | 포장 3 LOT',
  '2026-12-30 | 포장 0.5 LOT',
  '2026-12-30 | 포장 3 LOT',
  '2026-12-30 | 포장 5 LOT',
  '2026-12-29 | 출고 출하준비',
  '2026-12-29 | 출고 출하준비',
  '2026-12-30 | 포장 2 LOT'
];

/* 표 5열 톤수 — 행 날짜 기준, 0은 카드가 아니다 (15칸 중 2칸이 0) */
const TONS = [
  ['2026-12-04', '0'],
  ['2026-12-07', '52.5'],
  ['2026-12-08', '70'],
  ['2026-12-09', '70'],
  ['2026-12-10', '70'],
  ['2026-12-11', '52.5'],
  ['2026-12-15', '70'],
  ['2026-12-16', '52.5'],
  ['2026-12-17', '70'],
  ['2026-12-18', '35'],
  ['2026-12-22', '52.5 / L1 18t'],
  ['2026-12-23', '35'],
  ['2026-12-28', '0'],
  ['2026-12-29', '52.5'],
  ['2026-12-30', '52.5']
];
const tonLines = TONS.map(([d, v]) => d + ' | 출고 | ' + v);
const TABLE_70 = TABLE_57.concat(tonLines);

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

/* ───────────────── ① 반복작업은 합치지 않는다 ───────────────── */
test('① 일정표 57항목 — 같은 날짜·구역·글자도 합치지 않고 57건 그대로 둔다', async () => {
  const p = await load();
  try {
    const rows = rowsOf(preview(p.w, TABLE_57.join('\n'), 'inbound'));
    assert.equal(rows.length, 57, '항목이 합쳐졌다: ' + rows.length);
    const cnt = (d, t) => rows.filter(x => x.date === d && x.text === t).length;
    assert.equal(cnt('2026-12-09', '2 LOT'), 2, '12/9 포장 2 LOT 는 두 번 적힌 그대로여야 한다');
    assert.equal(cnt('2026-12-07', '출하준비'), 2, '12/7 출하준비 두 줄 유지');
    assert.equal(cnt('2026-12-30', '3 LOT'), 2, '12/30 포장 3 LOT 두 줄 유지');
    assert.ok(!warnsOf(p.w).some(x => /같은 내용/.test(x)), '중복 병합 경고가 남아 있다');
    assert.equal(p.w.document.getElementById('czBatchCountBadge').textContent, '57건');
  } finally { quietWindow.stop(p.w); }
});

/* ───────────────── ② 5열 톤수 → 출고 카드 ───────────────── */
test('② 5열 톤수는 그 행 날짜의 출고 카드 (0 제외 · 52.5 TON / L1 18t 그대로)', async () => {
  const p = await load();
  try {
    const rows = rowsOf(preview(p.w, TABLE_70.join('\n'), 'inbound'));
    assert.equal(rows.length, 70, '57 + 톤수 13 = 70 이어야 한다: ' + rows.length);
    const tons = rows.filter(x => / TON/.test(x.text));
    assert.equal(tons.length, 13, '톤수 카드 수: ' + tons.length);
    assert.ok(tons.every(x => x.target === 'outbound'), '톤수 카드는 모두 출고: ' + JSON.stringify(tons.filter(x => x.target !== 'outbound')));
    const text = (d) => tons.filter(x => x.date === d).map(x => x.text);
    assert.deepEqual(text('2026-12-07'), ['52.5 TON']);
    assert.deepEqual(text('2026-12-08'), ['70 TON']);
    assert.deepEqual(text('2026-12-18'), ['35 TON']);
    assert.deepEqual(text('2026-12-22'), ['52.5 TON / L1 18t'], 'L1 18t 가 1대·18 TON 으로 바뀌면 안 된다');
    assert.deepEqual(text('2026-12-30'), ['52.5 TON'], '표에 칸이 없고 5열만 있는 12/29·12/30 행도 카드가 된다');
    /* 0 은 카드가 아니다 */
    assert.equal(rows.filter(x => x.date === '2026-12-04').length, 0, '0 톤수 행(12/4)에 카드가 생겼다');
    assert.equal(rows.filter(x => x.date === '2026-12-28' && /TON/.test(x.text)).length, 0, '0 톤수(12/28)는 제외');
    /* 숫자만 있는 카드·1대 오분류가 없다 */
    assert.equal(rows.filter(x => /^(?:0|52\.5|70|35)$/.test(x.text)).length, 0, '숫자만 있는 카드가 남아 있다');
    assert.ok(!rows.some(x => /1대/.test(x.text + ' ' + (x.tonText || ''))), '톤수 카드에 1대 표기가 붙었다');
    assert.ok(warnsOf(p.w).some(x => /톤수 13건/.test(x)), '톤수 13건 안내가 없다: ' + warnsOf(p.w).join(' | '));
    assert.equal(p.w.document.getElementById('czBatchCountBadge').textContent, '70건');
    assert.match(p.w.document.getElementById('czBatchSaveBtn').textContent, /70건/);
    assert.deepEqual(p.errors, []);
  } finally { quietWindow.stop(p.w); }
});

/* ───────────────── ③ 똥백 → 2동 포장 ───────────────── */
test('③ 똥백·똥백? 는 2동 포장(packaging) 으로 자동 분류', async () => {
  const p = await load();
  try {
    let rows = rowsOf(preview(p.w, '2026-12-19 | 똥백?', 'inbound'));
    assert.deepEqual([rows[0].target, rows[0].text], ['packaging', '똥백?']);
    rows = rowsOf(preview(p.w, '2026-12-19 | 똥백', 'outbound'));
    assert.deepEqual([rows[0].target, rows[0].text], ['packaging', '똥백'], '기본 대상이 출고여도 포장');
    rows = rowsOf(preview(p.w, '2026-12-19 | 포장 똥백?', 'inbound'));
    assert.deepEqual([rows[0].target, rows[0].text], ['packaging', '똥백?']);
  } finally { quietWindow.stop(p.w); }
});

/* ───────────────── ④ 점 날짜·LOT·출하준비 ───────────────── */
test('④ 칸 안 점 날짜(12. 9)·포장 2 LOT·출하준비→출고 가 그대로 살아 있다', async () => {
  const p = await load();
  try {
    const rows = rowsOf(preview(p.w, '12. 9 포장 2 LOT\n12. 15 출하준비\n12. 23 포장 L1 1 LOT', 'inbound'));
    assert.equal(rows[0].date.slice(5), '12-09', '점 날짜를 잃었다: ' + rows[0].date);
    assert.deepEqual([rows[0].target, rows[0].text], ['packaging', '2 LOT'], '2 LOT 가 라인으로 바뀌었다');
    assert.deepEqual([rows[1].date.slice(5), rows[1].target, rows[1].text], ['12-15', 'outbound', '출하준비']);
    assert.deepEqual([rows[2].target, rows[2].text], ['packaging', 'L1 1 LOT']);
    /* AI 형식(YYYY-MM-DD | …) 으로 와도 같다 */
    const ai = rowsOf(preview(p.w, '2026-12-09 | 포장 2 LOT', 'inbound'));
    assert.deepEqual([ai[0].date, ai[0].target, ai[0].text], ['2026-12-09', 'packaging', '2 LOT']);
  } finally { quietWindow.stop(p.w); }
});

/* ───────────────── ⑤ 저장 — 70건 그대로, 반복 카드도 각각 ───────────────── */
test('⑤ 일괄 저장은 미리보기 70건을 그대로 예약한다 (반복 카드 포함)', async () => {
  const p = await load();
  try {
    const w = p.w, doc = w.document;
    preview(w, TABLE_70.join('\n'), 'inbound');
    doc.getElementById('czBatchSaveBtn').click();
    await sleep(250);
    const sch = JSON.parse(w.localStorage.getItem('jisu-schedule-v1') || '[]');
    assert.equal(sch.length, 70, '저장 건수: ' + sch.length);
    const c = (d, t) => sch.filter(x => x.date === d && x.text === t).length;
    assert.equal(c('2026-12-09', '2 LOT'), 2, '저장에서 반복 카드가 합쳐졌다');
    assert.equal(c('2026-12-07', '출하준비'), 2);
    const ton22 = sch.find(x => x.date === '2026-12-22' && /TON/.test(x.text));
    assert.equal(ton22.tonText, '52.5 TON / L1 18t', '톤수 배지가 1대·18 TON 으로 바뀌었다: ' + ton22.tonText);
    assert.match(doc.getElementById('czMsg').textContent, /70건/);
    assert.deepEqual(p.errors, []);
  } finally { quietWindow.stop(p.w); }
});

/* ───────────────── ⑥ 미리보기 화면 — 70건이 겹치지 않고 그려진다 ───────────────── */
test('⑥ 미리보기 화면에 카드 70개가 그려지고, 같은 글자 하나만 체크 해제된다', async () => {
  const p = await load();
  try {
    const w = p.w, doc = w.document;
    preview(w, TABLE_70.join('\n'), 'inbound');
    const items = [...doc.querySelectorAll('#czBatchPreview .cz-batch-item')];
    assert.equal(items.length, 70, '화면 카드 수: ' + items.length);
    assert.equal(doc.querySelectorAll('#czBatchPreview .cz-batch-group').length, 14, '날짜 그룹 14개');
    assert.equal(doc.querySelectorAll('#czBatchPreview .cz-batch-ck').length, 70, '체크박스 키가 겹쳤다(같은 글자 카드가 함께 꺼진다)');
    /* 같은 글자(12/9 2 LOT) 중 하나만 체크 해제 → 69건 */
    const dup = [...doc.querySelectorAll('#czBatchPreview .cz-batch-item')].filter(el => el.textContent.includes('2 LOT'));
    const box = dup[0].querySelector('.cz-batch-ck');
    box.checked = false;
    box.dispatchEvent(new w.Event('change', { bubbles: true }));
    const after = rowsOf(JSON.parse(JSON.stringify(w.jisuBatchPreviewData())));
    assert.equal(after.filter(x => !x.off).length, 69, '같은 글자 카드가 하나만 빠져야 한다');
    assert.equal(doc.getElementById('czBatchCountBadge').textContent, '69건');
  } finally { quietWindow.stop(p.w); }
});

/* ───────────────── ⑦ L1 은 제품명 (2026-12-07 수뽕 님 추가 지시) ───────────────── */
test('⑦ L1 은 제품명 — L1 18t 가 1대·18 TON 으로 바뀌지 않고, L1 1 LOT 은 포장 카드', async () => {
  const p = await load();
  try {
    const w = p.w, doc = w.document;
    let rows = rowsOf(preview(w, '2026-12-22 | L1 18t\n2026-12-23 | 포장 L1 1 LOT', 'inbound'));
    /* 2026-12-08 빌드 2055 병합 — L1 은 출고 하위 버튼 '출고 · L1' 로 분배된다 (글자는 그대로) */
    assert.deepEqual([rows[0].target, rows[0].text], ['outbound:L1', 'L1 18t'], 'L1 18t 가 L1 제품 표기로 남지 않았다: ' + JSON.stringify(rows[0]));
    assert.equal(rows[0].tonText, 'L1 18t', '톤 배지가 1대·18 TON 으로 바뀌었다: ' + rows[0].tonText);
    assert.deepEqual([rows[1].target, rows[1].text], ['packaging', 'L1 1 LOT']);
    /* 저장 카드에도 L1 이 그대로 (톤 배지 포함) */
    doc.getElementById('czBatchText').value = '2026-12-22 | L1 18t';
    doc.getElementById('czBatchText').dispatchEvent(new w.Event('input', { bubbles: true }));
    doc.getElementById('czBatchSaveBtn').click();
    await sleep(250);
    const sch = JSON.parse(w.localStorage.getItem('jisu-schedule-v1') || '[]');
    const rec = sch.find(x => /L1 18t/.test(x.text));
    assert.ok(rec, 'L1 18t 카드가 저장되지 않았다: ' + JSON.stringify(sch));
    assert.equal(rec.text, 'L1 18t');
    assert.equal(rec.tonText, 'L1 18t', '저장 카드 톤 배지: ' + rec.tonText);
    assert.ok(!/1대|18 TON/.test(rec.text + ' ' + rec.tonText), '1대·18 TON 오분류가 남아 있다');
  } finally { quietWindow.stop(p.w); }
});

/* ───────────────── ⑦-2 구역 낱말이 붙은 제품 톤 표기 (2026-12-14) ─────────────────
   '출고 L1 18톤' 은 카드 글자를 원문 그대로 두고 톤 배지만 '18 TON' 으로 정규화한다.
   구역 낱말이 없는 5열 'L1 18t' 는 ⑦ 처럼 원문 표기를 그대로 둔다(1대 오분류 금지). */
test('⑦-2 출고 L1 18톤 — 카드 글자는 원문, 톤 배지는 18 TON (5열 L1 18t 는 원문 유지)', async () => {
  const p = await load();
  try {
    const w = p.w;
    const parse = (t) => w.jisuBatchApi.parse(t, 'inbound').reduce((s, g) => s.concat(g.items), []);
    const a = parse('12월 14일 출고 L1 18톤')[0];
    assert.ok(a, '출고 L1 18톤 카드가 없다');
    assert.equal(a.target, 'outbound:L1');
    assert.equal(a.text, 'L1 18톤', '카드 글자가 원문과 다르다: ' + a.text);
    assert.equal(a.tonText, '18 TON', '톤 배지가 정규화되지 않았다: ' + a.tonText);
    assert.ok(!/1대/.test(String(a.tonText)), '톤 배지에 1대가 붙었다');
    const b = parse('2026-12-22 | L1 18t')[0];
    assert.equal(b.tonText, 'L1 18t', '5열 원문 표기가 바뀌었다: ' + b.tonText);
  } finally { quietWindow.stop(p.w); }
});

/* ───────────────── ⑧ 일괄등록 입력칸 자동 대문자 제외 (2026-12-07) ───────────────── */
test('⑧ 일괄등록 입력칸은 자동 대문자 규칙에서 빠져 있다 — L1 18t · 2 lot 가 원래 글자로', async () => {
  const p = await load();
  try {
    const w = p.w;
    const html2 = require('fs').readFileSync(require('path').join(__dirname, '..', 'JISU', 'index.html'), 'utf8');
    const skip = html2.match(/const SKIP_UPPER_IDS=new Set\(([^)]*)\)/);
    const list = skip ? skip[1] : '';
    assert.ok(list.includes("'czBatchText'"), '일괄등록 입력칸이 자동 대문자 규칙에 걸린다: ' + list);
    /* 이미 대문자로 붙여 넣은 'L1 18T' 도 1대로 오인하지 않는다 */
    let rows = rowsOf(preview(w, '2026-12-22 | L1 18T', 'inbound'));
    assert.deepEqual([rows[0].target, rows[0].text], ['outbound:L1', 'L1 18T']);   /* 빌드 2055 — 출고 하위 '출고 · L1' */
    assert.equal(rows[0].tonText, 'L1 18T');
    /* 소문자 lot 도 LOT 로 */
    rows = rowsOf(preview(w, '2026-12-09 | 포장 2 lot', 'inbound'));
    assert.equal(rows[0].text, '2 LOT');
  } finally { quietWindow.stop(p.w); }
});
