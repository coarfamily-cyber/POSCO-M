// 실행: NODE_PATH=<jsdom 설치 경로> node --test tests/chief-batch-schedule.test.js
//        (개별 실행: NODE_PATH=<jsdom 설치 경로> node tests/chief-batch-schedule.test.js JISU/index.html)
// 2026-12-07 수뽕 님 지시 "지수 비서실장이 이작업 할수 있지? -> 일괄처리 -> 일괄처리 할수있게 하고 배포해"
//   · 사이드바 비서실장 말풍선에 일정표·여러 날짜 작업을 붙여넣거나 "12월 9일 포장 2LOT, 12월 10일 출하준비 등록해줘"라고
//     지시하면 batch_schedule 계획 1개를 세워 [적용 확인] 카드를 띄운다.
//   · [적용 확인]을 누르면 달력(jisu-schedule-v1)에 일괄등록 팝업과 100% 같은 규칙(saveParsedBatch)으로 저장된다.
//   · API 키가 없어도 로컬 파서가 여러 날짜 입력을 알아보고 같은 카드를 띄운다(안전한 폴백).
//   · "일괄등록 창 열어줘" 는 open_batch 로 달력의 일괄등록 화면을 연다.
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

const opened = [];
function softClose(w) {
  try { w.__jisuClosed = true; } catch (_) { }
  try { (w.__jisuTimers || new Set()).forEach(id => { try { w.clearTimeout(id); w.clearInterval(id); } catch (_) { } }); } catch (_) { }
  try { (w.__jisuTimers || new Set()).clear(); } catch (_) { }
}
if (typeof test.after === 'function') test.after(async () => {
  opened.forEach(softClose); await sleep(150);
  opened.forEach(w => { try { w.close(); } catch (_) { } }); await sleep(200);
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
      /* 12-01 로그인 게이트 뒤에도 비서실장만 보므로 개발자 세션을 깔아 둔다 */
      w.localStorage.setItem('jisu-admin-session-v1', JSON.stringify({ role: 'dev', id: '7777', sid: 'test-dev', device: 'desktop', at: Date.now() }));
    }
  });
  opened.push(dom.window);
  await sleep(opt.wait || 1800);
  return { w: dom.window, dom, errors, gemini };
}

/* 12월 일정표 57줄 + 5열 톤수 13행 = 70건 (tests/batch-sched-20261207.test.js 와 같은 표) */
const TABLE_57 = [
  '2026-12-07 | 출고 출하준비', '2026-12-07 | 출고 출하준비',
  '2026-12-09 | 포장 2 LOT', '2026-12-09 | 포장 8 LOT',
  '2026-12-08 | 출고 출하준비', '2026-12-08 | 출고 출하준비',
  '2026-12-09 | 포장 1 LOT', '2026-12-09 | 포장 2 LOT',
  '2026-12-10 | 포장 6 LOT',
  '2026-12-09 | 출고 출하준비', '2026-12-09 | 출고 출하준비',
  '2026-12-10 | 포장 1 LOT', '2026-12-10 | 포장 7 LOT',
  '2026-12-11 | 포장 1 LOT',
  '2026-12-10 | 출고 출하준비', '2026-12-10 | 출고 출하준비',
  '2026-12-11 | 포장 1 LOT', '2026-12-11 | 포장 8 LOT', '2026-12-11 | 포장 0.5 LOT',
  '2026-12-11 | 출고 출하준비', '2026-12-11 | 출고 출하준비',
  '2026-12-15 | 포장 8 LOT', '2026-12-15 | 포장 3 LOT', '2026-12-15 | 포장 4 LOT',
  '2026-12-16 | 포장 8 LOT',
  '2026-12-15 | 출고 출하준비', '2026-12-15 | 출고 출하준비',
  '2026-12-16 | 포장 2.5 LOT',
  '2026-12-17 | 포장 5 LOT',
  '2026-12-16 | 출고 출하준비', '2026-12-16 | 출고 출하준비',
  '2026-12-17 | 포장 6 LOT', '2026-12-17 | 포장 3 LOT',
  '2026-12-18 | 포장 4 LOT',
  '2026-12-17 | 출고 출하준비',
  '2026-12-18 | 포장 3 LOT', '2026-12-18 | 출고 출하준비',
  '2026-12-22 | 포장 7 LOT', '2026-12-22 | 포장 3.5 LOT',
  '2026-12-23 | 포장 5 LOT', '2026-12-23 | 포장 2 LOT', '2026-12-23 | 포장 L1 1 LOT',
  '2026-12-23 | 포장 구형화포장?',
  '2026-12-19 | 똥백?',
  '2026-12-22 | 출고 출하준비', '2026-12-22 | 출고 출하준비',
  '2026-12-29 | 포장 6 LOT',
  '2026-12-23 | 출고 출하준비',
  '2026-12-29 | 포장 4.5 LOT',
  '2026-12-30 | 포장 4 LOT', '2026-12-30 | 포장 3 LOT', '2026-12-30 | 포장 0.5 LOT',
  '2026-12-30 | 포장 3 LOT', '2026-12-30 | 포장 5 LOT',
  '2026-12-29 | 출고 출하준비', '2026-12-29 | 출고 출하준비',
  '2026-12-30 | 포장 2 LOT'
];
const TONS = [
  ['2026-12-04', '0'], ['2026-12-07', '52.5'], ['2026-12-08', '70'], ['2026-12-09', '70'],
  ['2026-12-10', '70'], ['2026-12-11', '52.5'], ['2026-12-15', '70'], ['2026-12-16', '52.5'],
  ['2026-12-17', '70'], ['2026-12-18', '35'], ['2026-12-22', '52.5 / L1 18t'], ['2026-12-23', '35'],
  ['2026-12-28', '0'], ['2026-12-29', '52.5'], ['2026-12-30', '52.5']
];
const TABLE_70 = TABLE_57.concat(TONS.map(([d, v]) => d + ' | 출고 | ' + v));

const replyOf = (text, actions) => ({ candidates: [{ content: { parts: [{ text: JSON.stringify({ reply: text, actions: actions || [], followups: [] }) }] } }] });
const sched = w => JSON.parse(w.localStorage.getItem(SCHED) || '[]');
const cards = w => [...w.document.querySelectorAll('#cbMsgs [data-cb-plan]')];
const chatCalls = list => list.filter(x => !/"responseModalities"/.test(x.body));

/* ───────── 1. 다리(bridge) — 파싱·저장 API 가 노출되고 표 70건을 그대로 읽는다 ───────── */
test('① jisuChiefBridge.parseBatch/applyBatchText/saveBatch 가 있고, 12월 표를 70건으로 읽는다', async () => {
  const p = await load();
  try {
    const w = p.w, b = w.jisuChiefBridge;
    assert.equal(typeof b.parseBatch, 'function', 'parseBatch 가 없다');
    assert.equal(typeof b.applyBatchText, 'function', 'applyBatchText 가 없다');
    assert.equal(typeof b.saveBatch, 'function', 'saveBatch 가 없다');
    const parsed = b.parseBatch(TABLE_70.join('\n'), 'inbound');
    const count = parsed.reduce((s, g) => s + (g.items || []).length, 0);
    assert.equal(count, 70, '다리 파서가 읽은 건수: ' + count);
    assert.equal(parsed[0].date, '2026-12-07');
    assert.equal(parsed[parsed.length - 1].date, '2026-12-30');
    /* 실제 저장 — 미리보기와 같은 규칙 */
    const r = b.applyBatchText(TABLE_70.join('\n'), 'inbound');
    assert.equal(r.ok, true, '저장 실패: ' + JSON.stringify(r));
    assert.equal(r.addedCount, 70, '저장 건수: ' + r.addedCount);
    assert.equal(sched(w).length, 70);
    assert.deepEqual(p.errors, []);
  } finally { softClose(p.w); }
});

/* ───────── 2. normalizeActions/describeAction — batch_schedule 1개, 다른 항목에 밀리지 않는다 ───────── */
test('② batch_schedule 은 1개 액션으로 70건·날짜 범위를 갖고, 앞의 다른 액션 5개에도 잘리지 않는다', async () => {
  const p = await load();
  try {
    const w = p.w;
    const T = w.jisuChiefTest;
    const snap = w.jisuChief.buildSnapshot();
    const many = [
      { type: 'add_work', target: 'outbound', text: 'A' },
      { type: 'add_work', target: 'outbound', text: 'B' },
      { type: 'add_notice', target: '*', text: 'C' },
      { type: 'add_memo', target: '*', text: 'D' },
      { type: 'add_work', target: 'inbound', text: 'E' },
      { type: 'batch_schedule', text: TABLE_70.join('\n'), summary: '12/7~12/30 포장·출고 70건' }
    ];
    const acts = T.normalizeActions(many, snap);
    const ba = acts.filter(a => a.type === 'batch_schedule');
    assert.equal(ba.length, 1, 'batch_schedule 액션이 ' + ba.length + '개');
    assert.equal(ba[0].count, 70, '건수: ' + ba[0].count);
    assert.equal(ba[0].from, '2026-12-07');
    assert.equal(ba[0].to, '2026-12-30');
    const desc = T.describeAction(ba[0]);
    assert.match(desc, /일괄등록/);
    assert.match(desc, /12\/7~12\/30 포장·출고 70건/);
    /* 요약이 없으면 범위·건수로 */
    const noSum = T.normalizeActions([{ type: 'batch_schedule', text: '2026-12-09 | 포장 2 LOT\n2026-12-10 | 출고 출하준비' }], snap)[0];
    assert.equal(noSum.count, 2);
    assert.match(T.describeAction(noSum), /12\/09~12\/10 · 2건 등록/);
    /* open_batch */
    const ob = T.normalizeActions([{ type: 'open_batch' }], snap);
    assert.deepEqual([ob.length, ob[0].type, T.describeAction(ob[0])], [1, 'open_batch', '일괄등록 화면 열기']);
    /* 읽을 항목이 없는 batch_schedule 은 카드로 만들지 않는다 */
    assert.equal(T.normalizeActions([{ type: 'batch_schedule', text: '오늘 뭐해' }], snap).length, 0);
    assert.deepEqual(p.errors, []);
  } finally { softClose(p.w); }
});

/* ───────── 3. runAction — [적용 확인] 실행 시 달력에 70건, 두 번째는 중복 건너뜀 ───────── */
test('③ runAction(batch_schedule) 이 달력에 70건을 등록하고, 같은 입력 재실행은 중복으로 건너뛴다', async () => {
  const p = await load();
  try {
    const w = p.w;
    const run = w.__jisuChiefRunAction;
    assert.equal(typeof run, 'function');
    const a = { type: 'batch_schedule', text: TABLE_70.join('\n'), summary: '' };
    assert.equal(run(a), true, '실행 실패: ' + (a.failReason || ''));
    assert.equal(a.result.addedCount, 70, '등록 건수: ' + a.result.addedCount);
    assert.equal(sched(w).length, 70);
    const ton = sched(w).find(x => x.date === '2026-12-22' && /TON/.test(x.text));
    assert.equal(ton.tonText, '52.5 TON / L1 18t');
    /* 같은 입력을 다시 — 이미 예약된 같은 날짜·구역·글자는 건너뛴다 */
    const b = { type: 'batch_schedule', text: '2026-12-09 | 포장 2 LOT\n2026-12-10 | 출고 출하준비' };
    assert.equal(run(b), true);
    assert.equal(b.result.addedCount, 0, '중복인데 ' + b.result.addedCount + '건 더 저장');
    assert.equal(b.result.dupCount, 2, '중복 건너뜀 수: ' + b.result.dupCount);
    assert.equal(sched(w).length, 70);
    /* 지난 날짜가 섞여도 [적용 확인] 뒤에는 확인창(confirm)을 다시 묻지 않는다 */
    let asked = 0; w.confirm = () => { asked++; return true; };
    const c = { type: 'batch_schedule', text: '2026-01-05 | 포장 1 LOT' };
    assert.equal(run(c), true);
    assert.equal(asked, 0, '비서실장 경로에서 확인창이 떴다');
    assert.deepEqual(p.errors, []);
  } finally { softClose(p.w); }
});

/* ───────── 4. open_batch — 달력의 일괄등록 화면을 연다 ───────── */
test('④ open_batch 가 달력 창과 일괄등록 화면을 연다', async () => {
  const p = await load();
  try {
    const w = p.w, doc = w.document;
    assert.equal(doc.getElementById('calModal').hidden, true, '처음부터 달력이 열려 있다');
    assert.equal(w.__jisuChiefRunAction({ type: 'open_batch' }), true);
    assert.equal(doc.getElementById('calModal').hidden, false, '달력이 열리지 않았다');
    assert.equal(doc.getElementById('czBatchView').style.display, 'flex', '일괄등록 화면이 아니다');
    assert.deepEqual(p.errors, []);
  } finally { softClose(p.w); }
});

/* ───────── 5. 키 없음(로컬 폴백) — 여러 날짜 입력이면 바로 [적용 확인] 카드 ───────── */
test('⑤ API 키가 없어도 "12월 9일 포장 2LOT, 12월 10일 출하준비 등록해줘" 가 일괄등록 카드가 된다', async () => {
  const p = await load();
  try {
    const w = p.w;
    assert.equal(w.localStorage.getItem(CHAT_KEY), null);
    await w.jisuChief.ask('12월 9일 포장 2LOT, 12월 10일 출하준비 등록해줘');
    await sleep(60);
    const list = cards(w);
    assert.equal(list.length, 1, '실행 계획 카드 수: ' + list.length);
    assert.match(list[0].textContent, /일괄등록/);
    assert.match(list[0].textContent, /2건/);
    assert.ok(list[0].querySelector('[data-cb-apply]'), '[적용 확인] 버튼이 없다');
    assert.match(w.document.getElementById('cbMsgs').textContent, /지수 비서실장입니다/);
    assert.match(w.document.getElementById('cbMsgs').textContent, /12월 9일~12월 10일 총 2건/);
    /* 적용 확인 → 달력에 2건 */
    list[0].querySelector('[data-cb-apply]').click();
    await sleep(200);
    const s = sched(w);
    assert.equal(s.length, 2, '등록 건수: ' + s.length);
    assert.deepEqual(s.map(x => x.date).sort(), ['2026-12-09', '2026-12-10']);
    assert.ok(s.some(x => x.target === 'packaging' && x.text === '2 LOT'));
    assert.ok(s.some(x => x.target === 'outbound' && x.text === '출하준비'));
    assert.match(w.document.getElementById('cbMsgs').textContent, /등록 2건/);
    assert.deepEqual(p.errors, []);
  } finally { softClose(p.w); }
});

/* ───────── 6. AI 경로 — batch_schedule 1개를 제안하면 카드 → 적용 확인 → 저장 ───────── */
test('⑥ 비서실장 AI 가 돌려준 batch_schedule 이 실행 계획 카드가 되어 저장된다', async () => {
  const p = await load();
  try {
    const w = p.w;
    w.localStorage.setItem(CHAT_KEY, 'AIzaTESTKEY');
    w.__geminiReply = replyOf('12월 9일~12월 23일 포장·출고 70건의 일괄등록을 준비했습니다.',
      [{ type: 'batch_schedule', text: TABLE_70.join('\n'), summary: '12/7~12/30 포장·출고 70건' }]);
    await w.jisuChief.ask('이 일정표 일괄등록해줘');
    await sleep(120);
    const call = chatCalls(p.gemini)[0];
    assert.ok(call, 'Gemini 요청이 없다');
    assert.match(call.body, /batch_schedule/, '프롬프트에 batch_schedule 규칙이 없다');
    assert.match(call.body, /open_batch/);
    const list = cards(w);
    assert.equal(list.length, 1, '실행 계획 카드 수: ' + list.length);
    assert.match(list[0].textContent, /12\/7~12\/30 포장·출고 70건/);
    list[0].querySelector('[data-cb-apply]').click();
    await sleep(250);
    assert.equal(sched(w).length, 70, '저장 건수: ' + sched(w).length);
    assert.match(w.document.getElementById('cbMsgs').textContent, /등록 70건/);
    assert.deepEqual(p.errors, []);
  } finally { softClose(p.w); }
});

/* ───────── 7. 기존 일괄등록 팝업 저장은 그대로 (공통 함수로 옮겨도 동작 차이 0) ───────── */
test('⑦ 팝업의 [일괄 저장] 버튼은 예전처럼 저장한다', async () => {
  const p = await load();
  try {
    const w = p.w, doc = w.document;
    w.jisuSetBatchView(true);
    const t = doc.getElementById('czBatchText');
    t.value = '2026-12-09 | 포장 2 LOT\n2026-12-10 | 포장 1 LOT';
    t.dispatchEvent(new w.Event('input', { bubbles: true }));
    assert.equal(doc.getElementById('czBatchCountBadge').textContent, '2건');
    doc.getElementById('czBatchSaveBtn').click();
    await sleep(200);
    assert.equal(sched(w).length, 2);
    assert.deepEqual(p.errors, []);
  } finally { softClose(p.w); }
});
