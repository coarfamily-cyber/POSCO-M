// 실행: node --test tests/batch-sim-20261206.test.js
//        (개별 실행: node tests/batch-sim-20261206.test.js JISU/index.html)
// 2026-12-06 수뽕 님 지시 "지수대시보드 전체코드 버그 및 에러 찾아봐 ... 일괄처리 다양하게 시뮬레이션 해서 에러 찾아서 수정 배포까지" 회귀 테스트.
// 이 파일이 지키는 실제 버그 6건:
//   ① 배차표 중량 4자리 잘림 — 1200 KG 가 '200 KG', 12000 KG 가 '000 KG' 으로 저장되던 것 (\d{1,3} 정규식)
//   ② 메신저·엑셀 표를 그대로 복사한 줄의 앞 파이프(|) — 날짜를 못 읽어 오늘 날짜·구역으로 잘못 등록되던 것,
//      표 머리글 줄('| 날짜 | 구역 | 내용 |')이 작업 카드가 되던 것
//   ③ 상대 날짜 범위 '오늘~모레' — 앞 날짜 하루치만 등록되던 것
//   ④ 요일 목록 '월·수' — 요일 글자가 작업 카드('월·수')로 등록되던 것 (월·수 두 날짜로 등록)
//   ⑤ 배차표 1공장 행 — 2공장 표 규칙대로 자동 제외되지 않던 것
//   ⑥ 작업자 ?zone=production-e·f·g·h — 3동 격자의 인라인 transform 때문에 카드가 화면 밖(-206,-394)에 놓여
//      빈 화면이 되던 것 (작업자 화면에서는 인라인 지도 배치를 지운다)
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
const sleep = ms => new Promise(r => setTimeout(r, ms));
const kstToday = () => new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Seoul', year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date());
function shift(ymd, n) { const p = String(ymd).split('-').map(Number); const d = new Date(p[0], p[1] - 1, p[2] + n); return d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0'); }
const md = ymd => Number(ymd.slice(5, 7)) + '/' + Number(ymd.slice(8, 10));
const TODAY = kstToday();
const D1 = shift(TODAY, 1), D2 = shift(TODAY, 2);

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
  if (!opts.noBatch && dom.window.jisuSetBatchView) dom.window.jisuSetBatchView(true);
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
const rowsOf = p => p.flatMap(g => (g.items || []).map(it => ({ date: g.date, target: it.target, kind: it.kind, text: it.text, urgent: !!it.urgent, off: !!it._off })));

/* ───────────────── ① 배차표 중량 4자리 ───────────────── */
test('① 배차표 중량은 네 자리도 잘리지 않는다 — 1200 KG · 12000 KG', async () => {
  const p = await load();
  const w = p.w;
  try {
    /* 상차지 열까지 있는 실제 표(7열): 예전에는 1200 KG → '200 KG', 12000 KG → '000 KG' 으로 저장됐다 */
    const table = '상차일\t차량번호\t중량\t팔렛트\t배차시간\t톤수\t상차지\n'
      + `${TODAY}\t경기12가3456\t1200 KG\t30 P\t오전 10시\t15 TON\t세종2공장\n`
      + `${TODAY}\t서울98나7654\t12000 KG\t20 P\t오후 2시\t11 TON\t세종2공장`;
    let r = rowsOf(preview(w, table));
    assert.equal(r.length, 2, JSON.stringify(r));
    assert.match(r[0].text, /1200 KG/, '1200 KG 가 잘렸다: ' + r[0].text);
    assert.match(r[1].text, /12000 KG/, '12000 KG 가 잘렸다: ' + r[1].text);
    assert.doesNotMatch(JSON.stringify(r), /·\s*200 KG|·\s*000 KG/, '중량 앞자리가 빠졌다: ' + JSON.stringify(r));

    /* 콤마 표기·P 환산 표기도 그대로 */
    r = rowsOf(preview(w, `${TODAY}\t부산96아2809\t1,200 KG / 16 P\t오전 9시\t11 TON\t세종2공장`));
    assert.match(r[0].text, /1200 KG \/ 16 P|1,200 KG \/ 16 P/, '콤마 표기가 망가졌다: ' + r[0].text);
    assert.deepEqual(p.errors, []);
  } finally { quietWindow.stop(p.w); }
});

/* ───────────────── ② 표 복사 앞 파이프 · 머리글 ───────────────── */
test('② 표를 그대로 복사한 줄(| 12/7 | 입고 | 20 TON |)도 날짜·구역이 맞고, 머리글 줄은 카드가 아니다', async () => {
  const p = await load();
  const w = p.w;
  try {
    let r = rowsOf(preview(w, `| ${md(D1)} | 입고 | 20 TON |`));
    assert.deepEqual(r.map(x => [x.date, x.target, x.text]), [[D1, 'inbound', '20 TON']], JSON.stringify(r));

    r = rowsOf(preview(w, `| 날짜 | 구역 | 내용 |\n| ${md(D1)} | 출고 | 10 TON |`));
    assert.deepEqual(r.map(x => [x.date, x.target, x.text]), [[D1, 'outbound', '10 TON']], '머리글 줄이 카드가 됐다: ' + JSON.stringify(r));

    /* 머리글 다음 날짜 헤더도 정상 */
    r = rowsOf(preview(w, `| ${md(D1)} |\n| 입고 | 20 TON |`));
    assert.deepEqual(r.map(x => [x.date, x.target, x.text]), [[D1, 'inbound', '20 TON']], JSON.stringify(r));
    assert.deepEqual(p.errors, []);
  } finally { quietWindow.stop(p.w); }
});

/* ───────────────── ③ 상대 날짜 범위 ───────────────── */
test('③ "오늘~모레" 는 사흘 모두 등록된다', async () => {
  const p = await load();
  const w = p.w;
  try {
    const r = rowsOf(preview(w, '오늘~모레\n입고 20 TON'));
    assert.deepEqual(r.map(x => [x.date, x.text]), [[TODAY, '20 TON'], [D1, '20 TON'], [D2, '20 TON']], JSON.stringify(r));
    /* 한 줄에 붙여 쓴 「내일 ~ 모레 출고 10 TON」 */
    const r2 = rowsOf(preview(w, '내일 ~ 모레 출고 10 TON'));
    assert.deepEqual(r2.map(x => [x.date, x.text]), [[D1, '10 TON'], [D2, '10 TON']], JSON.stringify(r2));
    assert.deepEqual(p.errors, []);
  } finally { quietWindow.stop(p.w); }
});

/* ───────────────── ④ 요일 목록 ───────────────── */
test('④ "월·수" 는 그 요일 날짜들로 등록되고, 요일 글자가 작업 카드가 되지 않는다', async () => {
  const p = await load();
  const w = p.w;
  try {
    /* 오늘(KST) 요일에서 앞으로 오는 월요일·수요일 */
    const t = TODAY.split('-').map(Number);
    const dow = new Date(t[0], t[1] - 1, t[2]).getDay();   /* 0=일 */
    const idx = { '월': 1, '화': 2, '수': 3, '목': 4, '금': 5, '토': 6, '일': 0 };
    const mon = shift(TODAY, (idx['월'] - dow + 7) % 7);
    const wed = shift(TODAY, (idx['수'] - dow + 7) % 7);
    const want = [mon, wed].sort();

    const r = rowsOf(preview(w, '월·수\n입고 20 TON'));
    assert.deepEqual(r.map(x => [x.date, x.text]), want.map(d => [d, '20 TON']), JSON.stringify(r));
    assert.ok(!r.some(x => /^월·수$/.test(x.text)), '요일 글자가 작업 카드가 됐다');

    /* 요일 글자만 있는 줄은 카드가 아니다 */
    assert.deepEqual(rowsOf(preview(w, '월·수')), []);
    assert.deepEqual(p.errors, []);
  } finally { quietWindow.stop(p.w); }
});

/* ───────────────── ⑤ 배차표 1공장 행 ───────────────── */
test('⑤ 배차표 1공장 행은 자동 제외되고 안내가 남는다', async () => {
  const p = await load();
  const w = p.w;
  try {
    const r = rowsOf(preview(w, `${TODAY} | 세종1공장 | 경기12가3456 | 1200 KG\n${TODAY} | 세종2공장 | 서울98나7654 | 800 KG`));
    assert.equal(r.length, 1, JSON.stringify(r));
    assert.ok(!/세종1공장|경기12가3456/.test(r[0].text + r[0].target), '1공장 행이 등록됐다: ' + JSON.stringify(r));
    assert.match(r[0].text, /서울98나7654/);
    assert.match(w.jisuBatchWarnings().join(' '), /1공장 배차 1건은 자동 제외/);

    /* 2공장→1공장 이동작업(차량번호 없음)은 그대로 둔다 */
    const mv = rowsOf(preview(w, `${md(D1)}\n2공장→1공장 이송 10 TON`));
    assert.deepEqual(mv.map(x => [x.target, x.text]), [['outbound:2공장→1공장', '2공장→1공장 이송 10 TON']], JSON.stringify(mv));
    assert.deepEqual(p.errors, []);
  } finally { quietWindow.stop(p.w); }
});

/* ───────────────── ⑥ 작업자 화면 3동(E~H) ───────────────── */
test('⑥ ?zone=production-e 작업자 화면은 3동 격자의 인라인 지도 배치를 지운다', async () => {
  const p = await load({ url: 'https://jisu.test/POSCO-M/JISU/index.html?zone=production-e', noBatch: true });
  const w = p.w;
  try {
    assert.ok(w.document.documentElement.classList.contains('worker-zone-only'), '작업자 화면 클래스가 없다');
    const g2 = w.document.querySelector('#mapStage .prod-grid.prod-grid-d');
    assert.ok(g2, '3동(E~H) 격자가 없다');
    const style = String(g2.getAttribute('style') || '');
    assert.doesNotMatch(style, /transform/, '인라인 transform 이 남아 카드가 화면 밖으로 밀린다: ' + style);
    assert.doesNotMatch(style, /left\s*:/, '인라인 left 가 남았다: ' + style);
    assert.deepEqual(p.errors, []);
  } finally { quietWindow.stop(p.w); }
});
