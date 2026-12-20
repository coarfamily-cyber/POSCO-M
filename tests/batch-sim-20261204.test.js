// 실행: node --test tests/batch-sim-20261204.test.js
//        (개별 실행: node tests/batch-sim-20261204.test.js JISU/index.html)
// 2026-12-04 수뽕 님 지시 "일괄처리 전체 시뮬레이션·버그 수정 및 배포" 회귀 테스트.
// 실제 JISU/index.html 을 jsdom 으로 띄워 일괄등록(미리보기·선택/해제·구역 변경·저장·즉시 반영·08시 반영)을 검증한다.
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
const D1 = shift(TODAY, 1), D2 = shift(TODAY, 2), D3 = shift(TODAY, 3);

async function load(opts = {}) {
  const errors = [];
  const vc = new VirtualConsole();
  const envOnly = m => /Not implemented: (HTMLCanvasElement\.prototype\.getContext|window\.scrollTo)/.test(m);
  vc.on('jsdomError', e => { const m = String(e.message || e); if (!envOnly(m)) errors.push('jsdom: ' + m.slice(0, 200)); });
  vc.on('error', (...a) => { const m = a.map(String).join(' '); if (!envOnly(m)) errors.push('error: ' + m.slice(0, 200)); });
  const fake = makeFakeFirebase();
  const dom = new JSDOM(html, {
    url: 'https://jisu.test/POSCO-M/JISU/index.html',
    runScripts: 'dangerously', pretendToBeVisual: true, virtualConsole: vc,
    beforeParse(w) {
      quietWindow.install(w);
      w.firebase = fake.firebase;
      w.indexedDB = fidb.indexedDB;
      ['IDBKeyRange', 'IDBObjectStore', 'IDBIndex', 'IDBCursor', 'IDBCursorWithValue', 'IDBDatabase', 'IDBTransaction', 'IDBRequest', 'IDBOpenDBRequest', 'IDBFactory', 'IDBVersionChangeEvent'].forEach(n => { if (fidb[n]) w[n] = fidb[n]; });
      w.alert = () => {}; w.confirm = opts.confirm === undefined ? true : opts.confirm;
      w.matchMedia = w.matchMedia || (() => ({ matches: false, addListener() {}, removeListener() {}, addEventListener() {}, removeEventListener() {} }));
      w.ResizeObserver = w.ResizeObserver || class { observe() {} unobserve() {} disconnect() {} };
      w.IntersectionObserver = w.IntersectionObserver || class { observe() {} unobserve() {} disconnect() {} };
      w.scrollTo = () => {};
      w.URL.createObjectURL = () => 'blob:fake-url';
      w.URL.revokeObjectURL = () => {};
      w.Tesseract = { recognize: () => Promise.resolve({ data: { text: '' } }) };
      w.fetch = () => Promise.resolve({ ok: true, status: 200, json: () => Promise.resolve({}), text: () => Promise.resolve('') });
      w.XMLHttpRequest = class { open() {} send() {} setRequestHeader() {} addEventListener() {} };
    }
  });
  await sleep(opts.wait || 1400);
  dom.window.jisuSetBatchView(true);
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
function read(w, k) { try { return JSON.parse(w.localStorage.getItem(k) || '[]'); } catch (_) { return []; } }

/* ───────────────── 1. 구역 이름만 있는 줄·날짜 이름표·경고 잔존 (2026-12-04 수정) ───────────────── */
test('1. 구역만 있는 줄은 카드가 되지 않는다 · 날짜 이름표 · 경고 잔존 없음', async () => {
  const p = await load();
  const w = p.w;
  try {
    for (const line of ['입고', '출고', '포장', '전체', '공지', '특이사항', '1동']) {
      const r = preview(w, `${md(D1)}\n${line}`);
      assert.deepEqual(rowsOf(r), [], `'${line}' 만 있는 줄은 등록하지 않는다`);
    }
    // 구역 이름 + 내용은 그대로 등록
    let r = preview(w, `${md(D1)}\n입고 20 TON`);
    assert.deepEqual(rowsOf(r).map(x => [x.target, x.text]), [['inbound', '20 TON']]);

    // "날짜: 11/26" · "일자 11/26" 은 날짜 헤더로 읽는다 (예전에는 그 줄이 작업 카드가 됐다)
    for (const head of ['날짜:', '일자:', '작업일']) {
      r = preview(w, `${head} ${md(D1)}\n입고 사각박스 640EA`);
      assert.deepEqual(rowsOf(r).map(x => [x.date, x.target, x.text]), [[D1, 'inbound', '사각박스 640 EA']], head);
    }

    // 경고는 입력을 바꾸면 사라진다 (표 입력 뒤에도 '없는 날짜' 경고가 남지 않는다)
    preview(w, '11/31\n입고 사각박스 640EA');
    assert.match(w.jisuBatchWarnings().join(' '), /없는 날짜/);
    preview(w, '11/26\t12가3456  세종2공장 윙바디\t660 KG / 20 P');
    assert.equal(w.jisuBatchWarnings().length, 0, '표로 바꾸면 이전 경고가 남지 않는다');
    assert.equal(w.document.querySelector('#czBatchPreview .cz-batch-warn'), null);

    assert.deepEqual(p.errors, []);
  } finally { quietWindow.stop(p.w); }
});

/* ───────────────── 2. 배차표 — 머리글·다른 공장 행이 카드가 되지 않는다 ───────────────── */
test('2. 배차표 머리글·2공장 없는 표가 일반 작업 카드로 되살아나지 않는다', async () => {
  const p = await load();
  const w = p.w;
  try {
    // 공장 열이 없는 표(2공장 행 없음) → 표 머리글·행을 카드로 만들지 않는다
    let r = preview(w, '상차일\t차량번호\t수량\t중량\n11/26\t12가3456\t20\t660 KG\n11/26\t34나5678\t15\t495 KG');
    assert.deepEqual(rowsOf(r), [], '표는 일반 작업으로 되살아나지 않는다');
    assert.match(w.document.querySelector('#czBatchPreview .cz-empty').textContent, /2공장 배차 내역이 없습니다/);

    // 표 + 일반 줄: 표 행은 빠지고 나머지 줄(공지)만 등록 (2026-12-19 tagRel — '공지 내일 휴무'는 내일 날짜로, 글자에서 '내일' 제거)
    r = preview(w, '상차일\t차량번호\t수량\t중량\n11/26\t12가3456\t20\t660 KG\n공지 내일 휴무');
    assert.deepEqual(rowsOf(r).map(x => [x.target, x.kind, x.text]), [['*', 'notice', '휴무']]);

    // 진짜 2공장 표는 그대로 추출 (차종·구간·하차지 제거, 1공장 자동 제외)
    r = preview(w, `차량번호\t수량\t공장\t비고
12가3456  660 KG / 20 P  세종2공장  윙바디  창원
99가9999  100 KG / 2 P  세종1공장  카고`);
    const out = rowsOf(r);
    assert.equal(out.length, 1, JSON.stringify(out));
    assert.equal(out[0].target, 'outbound');
    assert.match(out[0].text, /12가3456/);
    assert.doesNotMatch(out[0].text, /윙바디|창원/);

    assert.deepEqual(p.errors, []);
  } finally { quietWindow.stop(p.w); }
});

/* ───────────────── 3. 맨 앞 시각·파이프·구역 접두 ───────────────── */
test('3. 맨 앞 시각은 구역 이름이 아니다 · 앞 파이프 제거', async () => {
  const p = await load();
  const w = p.w;
  try {
    let r = preview(w, `${md(D1)}\n09:00 입고 20 TON`);
    assert.deepEqual(rowsOf(r).map(x => [x.target, x.text]), [['inbound', '09:00 20 TON']]);

    r = preview(w, `내일 오전 10시 피치 4PLT 차량 2대 진행`);
    assert.deepEqual(rowsOf(r).map(x => [x.target, x.text]), [['pitch', '오전 10시 4PLT 차량 2대 진행']]);

    // 시각으로 시작해도 구역을 못 찾으면 기본 대상 그대로 (글자 손실 없음)
    r = preview(w, `${md(D1)}\n09:00 정기회의`, 'environment');
    assert.deepEqual(rowsOf(r).map(x => [x.target, x.text]), [['environment', '09:00 정기회의']]);

    r = preview(w, `${md(D1)} | 입고 | 사각박스 | 640EA`);
    assert.deepEqual(rowsOf(r).map(x => x.text), ['사각박스 | 640 EA']);

    assert.deepEqual(p.errors, []);
  } finally { quietWindow.stop(p.w); }
});

/* ───────────────── 4. 저장 — 건수 일치·오늘 즉시 반영·미래 예약·08시 반영 ───────────────── */
test('4. 저장 건수 = 미리보기 건수 · 오늘 즉시 반영 · 08시 반영은 한 번만', async () => {
  const p = await load();
  const w = p.w, doc = w.document;
  try {
    const text = `${md(D1)}\n입고 사각박스 640EA\n출고 12가3456 660 KG / 20 P\n공지 안전점검\n특이사항 2동 소음\n오늘\n입고 라스톤백 400EA`;
    const prev = preview(w, text);
    const n = rowsOf(prev).filter(x => !x.off).length;
    assert.equal(n, 5);
    assert.equal(doc.getElementById('czBatchCountBadge').textContent, '5건');
    doc.getElementById('czBatchSaveBtn').click();

    let sch = read(w, 'jisu-schedule-v1');
    assert.equal(sch.length, n, '미리보기 건수와 예약 건수가 같다');
    assert.equal(sch.filter(x => x.date === TODAY).every(x => x.applied), true, '오늘 것은 즉시 적용');
    assert.equal(sch.filter(x => x.date === D1).every(x => !x.applied), true, '미래는 예약으로 남는다');

    const cmds = () => read(w, 'jisu-commands-v1').filter(x => x.id !== 'demo_dispatch_1');
    const todayCmds = cmds().filter(x => x.day === TODAY);
    assert.equal(todayCmds.length, 1, '오늘 입고가 금일작업에 들어간다: ' + JSON.stringify(todayCmds));
    assert.equal(todayCmds[0].target, 'inbound');
    assert.ok(read(w, 'jisu-memos-v1').some(m => m.day === D1 && /소음/.test(m.text)) === false, '미래 특이사항은 아직 메모로 옮기지 않는다');

    // 08시(예약 반영 시각) 반영 — 반영 시각을 00:00 으로 낮춰 같은 경로를 실행한다
    w.JISU_SCHEDULE_APPLY_TIME = { hour: 0, minute: 0 };
    const before = cmds().length;
    const changed = w.jisuApplySchedules(D1, { notify: false });
    assert.equal(changed, true);
    const after = cmds().filter(x => x.day === D1);
    assert.equal(after.length, 3, '입고·출고·공지 세 건이 반영: ' + JSON.stringify(after.map(x => x.text)));
    assert.deepEqual(after.map(x => x.kind).sort(), ['instruction', 'instruction', 'notice']);
    assert.ok(read(w, 'jisu-memos-v1').some(m => m.day === D1 && /소음/.test(m.text)), '특이사항은 메모로 옮긴다');
    assert.equal(cmds().length, before + 3);
    assert.equal(w.jisuApplySchedules(D1, { notify: false }), false, '같은 예약을 두 번 반영하지 않는다');
    assert.equal(cmds().length, before + 3);

    assert.deepEqual(p.errors, []);
  } finally { quietWindow.stop(p.w); }
});

/* ───────────────── 5. 선택 해제·구역 변경·중복·더블클릭 ───────────────── */
test('5. 체크 해제·구역 변경이 저장에 반영 · 재저장 중복 없음 · 연타 방어', async () => {
  const p = await load();
  const w = p.w, doc = w.document;
  try {
    const text = `${md(D1)}\n입고 사각박스 640EA\n출고 12가3456 20 TON\n포장 12EA`;
    preview(w, text);
    const boxes = [...doc.querySelectorAll('#czBatchPreview .cz-batch-ck')];
    assert.equal(boxes.length, 3);
    boxes[1].checked = false;
    boxes[1].dispatchEvent(new w.Event('change', { bubbles: true }));
    const sel = [...doc.querySelectorAll('#czBatchPreview .cz-batch-zone')][2];
    sel.value = 'pitch';
    sel.dispatchEvent(new w.Event('change', { bubbles: true }));
    assert.equal(doc.getElementById('czBatchCountBadge').textContent, '2건');

    /* 연타: 한 번에 두 번 눌러도 두 벌이 쌓이지 않는다 */
    doc.getElementById('czBatchSaveBtn').click();
    doc.getElementById('czBatchSaveBtn').click();
    let sch = read(w, 'jisu-schedule-v1');
    assert.equal(sch.length, 2, JSON.stringify(sch.map(x => [x.target, x.text])));
    assert.deepEqual(sch.map(x => x.target).sort(), ['inbound', 'pitch']);
    assert.deepEqual(sch.map(x => x.text).sort(), ['12 EA', '사각박스 640 EA']);
    assert.equal(doc.getElementById('czBatchSaveBtn').disabled, true, '저장 뒤 버튼은 다시 잠긴다');
    assert.equal(doc.getElementById('czBatchSaveBtn').textContent, '일괄 저장');

    // 같은 입력을 다시 저장해도 이미 예약된 항목은 두 번 쌓이지 않는다
    // (구역 변경·체크 해제는 저장 뒤 초기화되므로 새로 살아난 항목만 추가된다)
    preview(w, text);
    doc.getElementById('czBatchSaveBtn').click();
    sch = read(w, 'jisu-schedule-v1');
    assert.equal(sch.filter(x => x.target === 'inbound' && x.text === '사각박스 640 EA').length, 1, '이미 예약된 항목은 한 번만');
    assert.match(doc.getElementById('czMsg').textContent, /일괄 저장 2건이 달력에 등록되었습니다! \(중복 1건 건너뜀\)/);

    assert.deepEqual(p.errors, []);
  } finally { quietWindow.stop(p.w); }
});

/* ───────────────── 6. 저장 중 예외 — 버튼이 '저장 중' 에 잠기지 않는다 ───────────────── */
test('6. 저장 중 예외가 나도 버튼이 풀리고 안내가 뜬다', async () => {
  const p = await load();
  const w = p.w, doc = w.document;
  try {
    preview(w, `${md(shift(TODAY, -2))}\n입고 사각박스 640EA`);
    w.confirm = () => { throw new Error('boom-confirm'); };
    doc.getElementById('czBatchSaveBtn').click();
    await sleep(30);
    const btn = doc.getElementById('czBatchSaveBtn');
    assert.equal(btn.disabled, false, '예외 뒤 버튼이 다시 눌릴 수 있다');
    assert.match(btn.textContent, /1건/);
    assert.match(doc.getElementById('czBatchMsg').textContent, /오류/);
    assert.equal(read(w, 'jisu-schedule-v1').length, 0, '예외 시 아무것도 저장되지 않는다');
    // 다시 누르면 정상 저장
    w.confirm = () => true;
    btn.click();
    assert.equal(read(w, 'jisu-schedule-v1').length, 1);
    assert.deepEqual(p.errors, []);
  } finally { quietWindow.stop(p.w); }
});

/* ───────────────── 7. 저장 공간 부족 — 입력이 지워지지 않는다 ───────────────── */
test('7. 저장 공간 부족이면 안내하고 입력을 지우지 않는다', async () => {
  const p = await load();
  const w = p.w, doc = w.document;
  try {
    preview(w, `${md(D1)}\n입고 사각박스 640EA`);
    const proto = Object.getPrototypeOf(w.localStorage);
    const orig = proto.setItem;
    let failed = false;
    proto.setItem = function (k, v) {
      if (!failed && k === 'jisu-schedule-v1') { failed = true; const e = new Error('QuotaExceededError'); e.name = 'QuotaExceededError'; throw e; }
      return orig.call(this, k, v);
    };
    doc.getElementById('czBatchSaveBtn').click();
    proto.setItem = orig;
    assert.match(doc.getElementById('czBatchMsg').textContent, /저장 공간/);
    assert.equal(doc.getElementById('czBatchText').value, `${md(D1)}\n입고 사각박스 640EA`, '입력은 그대로 남는다');
    assert.equal(read(w, 'jisu-schedule-v1').length, 0);
    assert.equal(doc.getElementById('czBatchSaveBtn').disabled, false);
    assert.deepEqual(p.errors, []);
  } finally { quietWindow.stop(p.w); }
});

/* ───────────────── 8. 다건 동시 등록·긴 목록·XSS ───────────────── */
test('8. 다건 등록(40날짜·60줄)·XSS 글자 안전', async () => {
  const p = await load();
  const w = p.w, doc = w.document;
  try {
    const many = Array.from({ length: 40 }, (_, i) => `${shift(TODAY, i + 1)}\n입고 품목${i + 1} 10EA`).join('\n');
    const t0 = Date.now();
    const r = preview(w, many);
    const ms = Date.now() - t0;
    assert.equal(r.length, 40);
    assert.equal(rowsOf(r).length, 40);
    assert.ok(ms < 3000, '미리보기 계산이 3초를 넘지 않는다: ' + ms + 'ms');
    doc.getElementById('czBatchSaveBtn').click();
    assert.equal(read(w, 'jisu-schedule-v1').length, 40);
    assert.deepEqual(p.errors, []);

    const p2 = await load();
    try {
      const w2 = p2.w, d2 = w2.document;
      const text = Array.from({ length: 60 }, (_, i) => `입고 품목${i + 1} ${(i + 1) * 10}EA`).join('\n');
      const r2 = preview(w2, text);
      assert.equal(rowsOf(r2).length, 60);
      d2.getElementById('czBatchSaveBtn').click();
      assert.equal(read(w2, 'jisu-schedule-v1').length, 60);

      preview(w2, `${md(D2)}\n입고 <img src=x onerror="window.__xss=1"> 640EA`);
      assert.equal(d2.querySelector('#czBatchPreview img'), null);
      assert.deepEqual(p2.errors, []);
    } finally { quietWindow.stop(p2.w); }
  } finally { quietWindow.stop(p.w); }
});

test.after(async () => { await sleep(300); quietWindow.closeAll(); });
