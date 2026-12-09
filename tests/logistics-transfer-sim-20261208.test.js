// 실행: NODE_PATH=<jsdom 설치 경로> node --test tests/logistics-transfer-sim-20261208.test.js
//        (개별 실행: node tests/logistics-transfer-sim-20261208.test.js JISU/index.html)
// 2026-12-08 수뽕 님 지시 — 현장 자료 4종(공장간 이송 요청+상세 표 · 외부 운송 요청 메일 · 12월 일정표 · 소모품/카톡 변형)을
// 일괄등록·지수 비서실장에 넣어 미인식·오분류를 잡는다. 이 파일이 지키는 것:
//   ① 사진1 "차주 화요일(8일) 오전 10시 … 2공장 → 1공장 이송" + Bag(BL…)·원료(RPB…) 표
//      → 요약 1건(출고 · 공장간이송, 12/8 오전 10시, 백 4개 1,250kg · 원료 6건 6,960kg). 표 행·머리글·합계는 카드가 아니다.
//   ② 표만 붙여넣으면(방향 없음) 잡음 카드 대신 경고 한 줄.
//   ③ 1공장 → 2공장·하차는 입고, 날짜 표기(12/8(화)·12월 15일)도 그 날짜로.
//   ④ 운송 메일 블록(1. 출발지 → 도착지 … ○ 출발 / - 일시 / - 물품 / - 수량)은 번호 블록 1개 = 1건.
//      세종2공장에서 나가면 출발 일시 기준 출고, 들어오면 "도착 필요" 날짜 기준 입고. 주소·담당자·전화번호 카드 금지.
//   ⑤ 기존 규칙 보존 — "2공장→1공장 20 TON"·"2공장 → 1공장 이동"·공지 줄·배차표·소모품·똥백.
//   ⑥ 비서실장 🖼️ 사진 → [적용 확인] → 등록 카드에 원본 사진이 붙는다 (수뽕 님 지시 "사진으로 작업지시에 넣으면 되").
// 가짜 Firebase + 가짜 IndexedDB + 가짜 fetch: 운영 DB·Web Push·ntfy 로 나가지 않는다(실제 알림 금지).
const fs = require('fs');
const path = require('path');
const assert = require('assert/strict');
const { test } = require('node:test');
const { JSDOM, VirtualConsole } = require('jsdom');
require('./integration/late-noise');
const { makeFakeFirebase } = require('./integration/fakefb');
const fidb = require('fake-indexeddb');

const FILE = process.argv[2] && !process.argv[2].endsWith('.test.js') ? process.argv[2] : path.join(__dirname, '..', 'JISU', 'index.html');
const html = fs.readFileSync(FILE, 'utf8');
const sleep = ms => new Promise(r => setTimeout(r, ms));
const SCHED = 'jisu-schedule-v1';
const CHAT_KEY = 'jisu-chief-gemini-key';
/* 본문 '차주 화요일(8일)' 은 실행 날짜 기준 '다가오는 8일' 로 읽힌다 — 8일이 지났으면 다음 달 8일.
   (2026-12-08 작성 당시에는 2026-12-08 이었고, 12-09 실행부터는 2027-01-08 이다) */
const today0 = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Seoul' }).format(new Date());
const day8 = (function(){
  let y = Number(today0.slice(0, 4)), m = Number(today0.slice(5, 7));
  if(Number(today0.slice(8, 10)) > 8){ m += 1; if(m > 12){ m = 1; y += 1; } }
  return y + '-' + ('0' + m).slice(-2) + '-08';
})();
const DATA_URL = 'data:image/jpeg;base64,/9j/4AAQSkZJRgABAQAAAQABAAD/2wBDAP//////////////////////////////////////////////////////////////////////////////////////2wBDAf//////////////////////////////////////////////////////////////////////////////////////wAARCAABAAEBAREA/8QAFAABAAAAAAAAAAAAAAAAAAAAA//EABQQAQAAAAAAAAAAAAAAAAAAAAD/2gAIAQEAAD8AN//Z';

/* ── 현장 자료 원문 ───────────────────────────────────────────── */
const BODY1 = '차주 화요일(8일) 오전 10시 배차로 하기 백 2공장 → 1공장 이송예정이오니 상차 부탁드립니다.\n감사합니다.';
const TAB1 = [
  '저장창고\t저장CELL번호\tBag번호\t바코드\t중량(Kg)',
  '2공장 2자동창고\t00040801620\tBL01326010003A04-11\tBL01326010003A04-11\t312.5',
  '2공장 2자동창고\t00040801320\tBL01326010003A04-12\tBL01326010003A04-12\t312.5',
  '2공장 2자동창고\t00030601320\tBL01326010003A04-13\tBL01326010003A04-13\t312.5',
  '2공장 2자동창고\t00040801420\tBL01326010003A04-14\tBL01326010003A04-14\t312.5',
].join('\n');
const TAB2 = [
  'NO\t원료재료번호\t저장창고\t원료진행\t원료진도\t단중\t단위',
  '1\tRPB20250722-034\t2공장 2자동창고\t재고\t사용대기\t1,160\tKg',
  '2\tRPB20250722-035\t2공장 2자동창고\t재고\t사용대기\t1,160\tKg',
  '3\tRPB20250722-037\t2공장 2자동창고\t재고\t사용대기\t1,160\tKg',
  '4\tRPB20250722-038\t2공장 2자동창고\t재고\t사용대기\t1,160\tKg',
  '5\tRPB20250722-039\t2공장 2자동창고\t재고\t사용대기\t1,160\tKg',
  '6\tRPB20250722-040\t2공장 2자동창고\t재고\t사용대기\t1,160\tKg',
  '\t\t\t\t\t6,960\t',
].join('\n');
const PHOTO1 = BODY1 + '\n\n' + TAB1 + '\n\n' + TAB2;
const MAIL12 = [
  '1. 세종음극재2공장 → 포항인조음극재',
  '○ 출발',
  '  - 일시: 12월9일(수) 08시   * 12시 도착 필요',
  '  - 주소: 세종시 소정면 매실로 294',
  '  - 출입등록 / 담당자: 생산기술섹션 강민우 차장 (010-9505-3438)',
  '- 물품: 인조흑연',
  '  - 수량: 약 1톤 (톤백 2개)',
  '○ 도착',
  '  - 주소: 포항시 남구 동해면 블루밸리동로 282',
  '  - 수령 담당자: 생산기술섹션 김환준 과장 010-5688-3640',
  '  - 출입등록 담당자: 포항음극재생산부 전인옥 사원 010-2248-8233',
  '',
  '2. 세종음극재2공장 → 울주(세광)   * 12시 도착 필요',
  '○ 출발',
  '  - 일시: 12월9일(수) 08시',
  '  - 주소: 세종시 소정면 매실로 294',
  '  - 출입등록 / 담당자: 생산기술섹션 강민우 차장 (010-9505-3438)',
  '- 물품: 인조흑연',
  '  - 수량: 약 5톤 (Pallet 5개)   * 공파레트 6개, 톤백 5개 포함',
  '○ 도착',
  '  - 주소: 울산 울주군 두서면 활천산업로 176',
  '  - 담당자: (주)세광 권오석 부장 010-5547-0416',
].join('\n');
const MAIL45 = [
  '4. 울주(세광) → 세종음극재2공장',
  '○ 출발',
  '- 일시: 12월9일(수) 18시   * 12/10(목) 08시 도착 필요',
  '- 주소: 울산 울주군 두서면 활천산업로 176',
  '- 담당자: 생산기술섹션 김환준 과장 010-5688-3640',
  '- 물품: 인조흑연',
  '  - 수량: 약 5톤 (Pallet 5개)',
  '○ 도착',
  '- 주소: 세종시 소정면 매실로 294',
  '- 수령 담당자: 생산기술섹션 강민우 차장 010-9505-3438',
  '- 출입등록 / 담당자: 생산기술섹션 강민우 차장 010-9505-3438',
  '',
  '5. 포항음극재 → 세종음극재2공장',
  '○ 출발',
  '- 일시: 12월10일(목) 18시   12/11(금) 08시 도착 필요',
  '- 주소: 세종시 소정면 매실로 294',
  '- 출입등록 / 담당자: 생산기술섹션 김환준 과장 010-5688-3640',
  '- 물품: 인조흑연',
  '  - 수량: 약 5톤 (Pallet 5개)',
  '○ 도착',
  '- 주소: 세종시 소정면 매실로 294',
  '- 출입등록 / 담당자: 생산기술섹션 강민우 차장 010-9505-3438',
].join('\n');

const opened = [];
function softClose(w) {
  try { w.__jisuClosed = true; } catch (_) { }
  try { (w.__jisuTimers || new Set()).forEach(id => { try { w.clearTimeout(id); w.clearInterval(id); } catch (_) { } }); } catch (_) { }
  try { (w.__jisuTimers || new Set()).clear(); } catch (_) { }
}
if (typeof test.after === 'function') test.after(async () => {
  opened.forEach(softClose); await sleep(120);
  opened.forEach(w => { try { w.close(); } catch (_) { } }); await sleep(160);
});

async function load(opt) {
  opt = opt || {};
  const errors = [];
  const vc = new VirtualConsole();
  const envOnly = m => /Not implemented: (HTMLCanvasElement\.prototype\.getContext|window\.scrollTo)/.test(m);
  vc.on('jsdomError', e => { const m = String(e.message || e); if (!envOnly(m)) errors.push('jsdom: ' + m.slice(0, 200)); });
  vc.on('error', (...a) => { const m = a.map(String).join(' '); if (!envOnly(m)) errors.push('error: ' + m.slice(0, 200)); });
  const fake = makeFakeFirebase();
  const gemini = [];
  const dom = new JSDOM(html, {
    url: 'https://jisu.test/POSCO-M/JISU/index.html',
    runScripts: 'dangerously', pretendToBeVisual: true, virtualConsole: vc,
    beforeParse(w) {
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
      w.__geminiReply = null;
      w.fetch = (url, opts) => {
        const u = String(url);
        if (u.indexOf('generativelanguage') >= 0) {
          gemini.push({ url: u, body: opts && opts.body ? String(opts.body) : '' });
          if (w.__geminiReply) return Promise.resolve({ ok: true, status: 200, json: () => Promise.resolve(w.__geminiReply) });
          return Promise.resolve({ ok: false, status: 400, json: () => Promise.resolve({ error: { message: 'API key not valid' } }) });
        }
        return Promise.resolve({ ok: true, status: 200, json: () => Promise.resolve({}), text: () => Promise.resolve('') });
      };
      w.XMLHttpRequest = class { open() { } send() { } setRequestHeader() { } addEventListener() { } };
      w.JISU_SCHEDULE_APPLY_TIME = { hour: 23, minute: 59 };
      w.__jisuClosed = false; w.__jisuTimers = new Set();
      const _st = w.setTimeout.bind(w), _si = w.setInterval.bind(w);
      w.setTimeout = (fn, ms, ...a) => { const id = _st(() => { w.__jisuTimers.delete(id); if (!w.__jisuClosed) fn(...a); }, ms); w.__jisuTimers.add(id); return id; };
      w.setInterval = (fn, ms, ...a) => { const id = _si(() => { if (!w.__jisuClosed) fn(...a); }, ms); w.__jisuTimers.add(id); return id; };
      w.localStorage.setItem('jisu-admin-session-v1', JSON.stringify({ role: 'dev', id: '7777', sid: 'test-dev', device: 'desktop', at: Date.now() }));
    }
  });
  opened.push(dom.window);
  await sleep(opt.wait || 1800);
  if (dom.window.jisuSetBatchView) dom.window.jisuSetBatchView(true);
  await sleep(120);
  return { w: dom.window, dom, errors, gemini };
}

function preview(w, text) {
  const doc = w.document;
  const t = doc.getElementById('czBatchText');
  t.value = text;
  t.dispatchEvent(new w.Event('input', { bubbles: true }));
  const data = JSON.parse(JSON.stringify(w.jisuBatchPreviewData() || []));
  return { rows: data.flatMap(g => (g.items || []).map(it => ({ date: g.date, target: it.target, kind: it.kind, text: it.text }))), warnings: w.jisuBatchWarnings() };
}
const sched = w => JSON.parse(w.localStorage.getItem(SCHED) || '[]');

/* ═════════ 1. 사진1 — 이송 요청 + Bag·원료 표 = 요약 1건 ═════════ */
test('① 사진1(2공장 → 1공장 이송 + Bag·원료 표)은 요약 1건으로 등록되고 표 행이 카드가 되지 않는다', async () => {
  const p = await load();
  try {
    const w = p.w;
    const { rows } = preview(w, PHOTO1);
    assert.equal(rows.length, 1, '카드 수: ' + rows.length + ' → ' + JSON.stringify(rows));
    assert.equal(rows[0].date, day8, '날짜가 본문의 (8일)로 잡히지 않았다');
    assert.equal(rows[0].target, 'outbound:2공장→1공장', '구역이 출고·공장간이송이 아니다: ' + rows[0].target);
    assert.match(rows[0].text, /오전 10시/);
    assert.match(rows[0].text, /2공장 → 1공장 이송 상차/);
    assert.match(rows[0].text, /백 4개 1,250kg/);
    assert.match(rows[0].text, /원료 6건 6,960kg/);
    /* 표의 행·머리글·합계가 카드로 새지 않는다 */
    const all = rows.map(r => r.text).join(' | ');
    assert.ok(!/BL0132/.test(all), 'Bag번호 행이 카드가 됐다');
    assert.ok(!/RPB2025/.test(all), '원료재료번호 행이 카드가 됐다');
    assert.ok(!/1,160/.test(all), '단중(1,160)이 카드가 됐다');
    assert.ok(!/6,960 TON/.test(all), '합계가 톤수 카드가 됐다');
    assert.ok(!/감사합니다/.test(all), '인사말이 카드가 됐다');
    assert.deepEqual(p.errors, []);
  } finally { softClose(p.w); }
});

/* ═════════ 2. 표만 붙여넣으면 방향을 알 수 없다 ═════════ */
test('② 상세 표만 붙여넣으면 잡음 카드 대신 경고 한 줄', async () => {
  const p = await load();
  try {
    const w = p.w;
    const { rows, warnings } = preview(w, TAB1 + '\n' + TAB2);
    assert.equal(rows.length, 0, '표만 있는데 카드가 생겼다: ' + JSON.stringify(rows));
    assert.ok(warnings.some(x => /방향을 알 수 없습니다/.test(x)), '경고가 없다: ' + JSON.stringify(warnings));
    assert.ok(warnings.some(x => /백 4개 1,250kg/.test(x) && /원료 6건 6,960kg/.test(x)), '표 요약이 경고에 없다');
    assert.deepEqual(p.errors, []);
  } finally { softClose(p.w); }
});

/* ═════════ 3. 한 줄·요청문만 — 비서실장 입력칸에서도 같은 결과 ═════════ */
test('③ 요청문만/한 줄로 붙여넣어도 1건(12/8 오전 10시 2공장 → 1공장 상차)', async () => {
  const p = await load();
  try {
    const w = p.w;
    for (const text of [BODY1, '차주 화요일(8일) 오전 10시 배차로 하기 백 2공장 → 1공장 이송예정이오니 상차 부탁드립니다.']) {
      const out = w.jisuBatchApi.parse(text, 'inbound');
      const rows = out.flatMap(g => g.items.map(it => ({ date: g.date, target: it.target, text: it.text })));
      assert.equal(rows.length, 1, JSON.stringify(rows));
      assert.equal(rows[0].date, day8);
      assert.equal(rows[0].target, 'outbound:2공장→1공장');
      assert.equal(rows[0].text, '오전 10시 2공장 → 1공장 이송 상차');
    }
    assert.deepEqual(p.errors, []);
  } finally { softClose(p.w); }
});

/* ═════════ 4. 방향·날짜 변형 ═════════ */
test('④ 1공장 → 2공장·하차는 입고, 날짜 표기(12/8(화)·12월 15일)도 그 날짜로', async () => {
  const p = await load();
  try {
    const w = p.w;
    const one = t => { const o = JSON.parse(JSON.stringify(w.jisuBatchApi.parse(t, 'inbound'))); return o.flatMap(g => g.items.map(it => ({ date: g.date, target: it.target, text: it.text }))); };
    let r = one('12월 9일(수) 오후 2시 1공장 → 2공장 이송예정이오니 하차 부탁드립니다.');
    assert.deepEqual(r.map(x => [x.date, x.target]), [['2026-12-09', 'inbound:1공장→2공장']], JSON.stringify(r));
    assert.match(r[0].text, /오후 2시 1공장 → 2공장 이송 하차/);
    r = one('12/8(화) 오전 10시 2공장 → 1공장 이송 상차 부탁드립니다.');
    assert.deepEqual(r.map(x => [x.date, x.target]), [['2026-12-08', 'outbound:2공장→1공장']], JSON.stringify(r));
    r = one('12월 15일(화) 오전 9시 2공장 → 1공장 이송예정이오니 상차 부탁드립니다.');
    assert.equal(r[0].date, '2026-12-15');
    assert.deepEqual(p.errors, []);
  } finally { softClose(p.w); }
});

/* ═════════ 5. 운송 메일 1·2번 — 출발 일시 기준 출고 2건 ═════════ */
test('⑤ 운송 메일 1·2번 블록 → 12/9 출고 2건, 주소·담당자·전화번호 카드 없음', async () => {
  const p = await load();
  try {
    const w = p.w;
    const { rows } = preview(w, MAIL12);
    assert.equal(rows.length, 2, '카드 수: ' + rows.length + ' → ' + JSON.stringify(rows));
    assert.ok(rows.every(r => r.date === '2026-12-09'), JSON.stringify(rows));
    assert.ok(rows.every(r => r.target === 'outbound'), JSON.stringify(rows));
    assert.match(rows[0].text, /08시 출발/);
    assert.match(rows[0].text, /세종음극재2공장 → 포항인조음극재/);
    assert.match(rows[0].text, /인조흑연 약 1톤 \(톤백 2개\)/);
    assert.match(rows[0].text, /12시 도착/);
    assert.match(rows[1].text, /세종음극재2공장 → 울주\(세광\)/);
    assert.match(rows[1].text, /약 5톤 \(Pallet 5개\)/);
    assert.match(rows[1].text, /공파레트 6개, 톤백 5개 포함/);
    const all = rows.map(r => r.text).join(' | ');
    assert.ok(!/주소/.test(all), '주소 줄이 카드가 됐다');
    assert.ok(!/담당자/.test(all), '담당자 줄이 카드가 됐다');
    assert.ok(!/010-/.test(all), '전화번호가 카드 글자에 들어갔다');
    assert.ok(!/^출발$|^도착$/.test(all), '출발/도착 표지가 카드가 됐다');
    assert.deepEqual(p.errors, []);
  } finally { softClose(p.w); }
});

/* ═════════ 6. 운송 메일 4·5번 — "도착 필요" 날짜 기준 입고 2건 ═════════ */
test('⑥ 운송 메일 4·5번 블록 → 도착 필요 날짜(12/10·12/11) 기준 입고 2건', async () => {
  const p = await load();
  try {
    const w = p.w;
    const { rows } = preview(w, MAIL45);
    assert.equal(rows.length, 2, '카드 수: ' + rows.length + ' → ' + JSON.stringify(rows));
    assert.deepEqual(rows.map(r => [r.date, r.target]), [['2026-12-10', 'inbound'], ['2026-12-11', 'inbound']], JSON.stringify(rows));
    assert.match(rows[0].text, /08시 도착 필요/);
    assert.match(rows[0].text, /울주\(세광\) → 세종음극재2공장/);
    assert.match(rows[0].text, /출발 12\/9 18시/);
    assert.match(rows[1].text, /포항음극재 → 세종음극재2공장/);
    assert.match(rows[1].text, /출발 12\/10 18시/);
    assert.deepEqual(p.errors, []);
  } finally { softClose(p.w); }
});

/* ═════════ 7. 메일 4블록 한 번에 ═════════ */
test('⑦ 메일 1·2·4·5 를 한 번에 붙여도 출고 2(12/9)·입고 2(12/10·12/11)로 나뉜다', async () => {
  const p = await load();
  try {
    const w = p.w;
    const { rows } = preview(w, MAIL12 + '\n\n' + MAIL45);
    assert.equal(rows.length, 4, '카드 수: ' + rows.length + ' → ' + JSON.stringify(rows));
    assert.deepEqual(rows.map(r => [r.date, r.target]), [
      ['2026-12-09', 'outbound'], ['2026-12-09', 'outbound'],
      ['2026-12-10', 'inbound'], ['2026-12-11', 'inbound']
    ], JSON.stringify(rows));
    assert.deepEqual(p.errors, []);
  } finally { softClose(p.w); }
});

/* ═════════ 8. 기존 규칙 보존 ═════════ */
test('⑧ 기존 표기·다른 입력 회귀 — 2공장→1공장 20 TON·이동 줄·공지·배차표·소모품·똥백', async () => {
  const p = await load();
  try {
    const w = p.w;
    const one = t => { const o = JSON.parse(JSON.stringify(w.jisuBatchApi.parse(t, 'inbound'))); return o.flatMap(g => g.items.map(it => ({ target: it.target, kind: it.kind, text: it.text }))); };
    let r = one('12/9\n2공장→1공장 20 TON');
    assert.deepEqual(r.map(x => [x.target, x.text]), [['outbound:2공장→1공장', '2공장→1공장 20 TON']], JSON.stringify(r));
    r = one('12/9\n2공장 → 1공장 이동');
    assert.deepEqual(r.map(x => [x.target, x.text]), [['outbound:2공장→1공장', '2공장 → 1공장 이동']], JSON.stringify(r));
    r = one('12/9\n[공지] 윙바디 차량 2공장 → 1공장 이동');
    assert.deepEqual(r.map(x => [x.target, x.kind]), [['*', 'notice']], JSON.stringify(r));
    r = one('12/9\t경기12가3456\t1200 KG\t30 P\t오전 10시\t15 TON\t세종2공장');
    assert.equal(r.length, 1, JSON.stringify(r));
    assert.equal(r[0].target, 'outbound');
    assert.match(r[0].text, /경기12가3456/);
    r = one('금일 소모품 입고내역\n사각박스 슬리브 960\n캡 640입니다.');
    assert.deepEqual(r.map(x => [x.target, x.text]), [['inbound', '사각박스 슬리브 960'], ['inbound', '캡 640']], JSON.stringify(r));
    r = one('12/18 똥백?\n12/18 L1 1 LOT');
    assert.deepEqual(r.map(x => [x.target, x.text]), [['packaging', '똥백?'], ['inbound', 'L1 1 LOT']], JSON.stringify(r));
    assert.deepEqual(p.errors, []);
  } finally { softClose(p.w); }
});

/* ═════════ 9. 비서실장 로컬 판별 — 물류 문서는 한 줄·1건이어도 일괄등록 후보 ═════════ */
test('⑨ 물류 문서는 항목 1건·날짜 1개여도 일괄등록 후보로 잡힌다 (logisticsDoc)', async () => {
  const p = await load();
  try {
    const w = p.w;
    assert.equal(w.jisuBatchApi.logisticsDoc(BODY1).cards, 1, '이송 요청문이 물류 문서로 잡히지 않는다');
    assert.equal(w.jisuBatchApi.logisticsDoc(MAIL12).cards, 2, '운송 메일 블록이 물류 문서로 잡히지 않는다');
    assert.ok(w.jisuBatchApi.logisticsDoc(TAB1 + '\n' + TAB2).warn >= 1, '표만 있는 입력이 경고로 잡히지 않는다');
    assert.equal(w.jisuBatchApi.logisticsDoc('12/9\n입고 사각박스 640 SET').cards, 0, '일반 작업이 물류 문서로 오인됐다');
    assert.deepEqual(p.errors, []);
  } finally { softClose(p.w); }
});

/* ═════════ 10. 비서실장 🖼️ 사진 → [적용 확인] → 카드에 원본 사진 ═════════ */
test('⑩ 말풍선 🖼️ 사진(이송 요청) → [적용 확인] → 등록 1건에 원본 사진이 붙는다', async () => {
  const p = await load();
  try {
    const w = p.w, doc = w.document;
    assert.equal(w.localStorage.getItem(CHAT_KEY), null, '키가 없어야 하는 테스트다(무료 OCR 경로)');
    w.jisuResizeImageFile = () => Promise.resolve(DATA_URL);
    w.jisuReadImageText = () => Promise.resolve({ ok: true, via: 'ocr', text: PHOTO1 });
    const file = new w.File([new Uint8Array([1, 2, 3])], 'transfer.jpg', { type: 'image/jpeg' });
    const inp = doc.getElementById('cbImgInput');
    assert.ok(inp, '말풍선 사진 input 이 없다');
    Object.defineProperty(inp, 'files', { value: { 0: file, length: 1 }, configurable: true });
    inp.dispatchEvent(new w.Event('change', { bubbles: true }));
    await sleep(500);
    const chat = doc.getElementById('cbMsgs');
    assert.ok(chat.querySelector('.cb-shot img'), '채팅에 첨부 사진 썸네일이 없다');
    const plan = chat.querySelector('[data-cb-plan]');
    assert.ok(plan, '[적용 확인] 카드가 없다');
    assert.match(plan.textContent, /1건/, '계획 카드가 1건이 아니다: ' + plan.textContent);
    plan.querySelector('[data-cb-apply]').click();
    await sleep(350);
    const s = sched(w);
    assert.equal(s.length, 1, '등록 건수: ' + s.length);
    assert.equal(s[0].date, day8);
    assert.equal(s[0].target, 'outbound:2공장→1공장');
    assert.match(s[0].text, /2공장 → 1공장 이송 상차/);
    assert.equal(s[0].img, DATA_URL, '등록 카드에 원본 사진이 붙지 않았다');
    assert.deepEqual(p.errors, []);
  } finally { softClose(p.w); }
});
