// 실행: NODE_PATH=<jsdom 설치 경로> node --test tests/mobile-batch-photo-20261207.test.js
// 2026-12-07 수뽕 님 지시
//   "모바일에서 사진만 올려서 일괄처리를 하려는데 일괄등록 버튼이 없어서 못 들어간다"
//   "지수 비서실장 말풍선에서도 사진을 올려서 일괄등록 할 수 있게 해줘"
//   · 모바일(≤720px) 달력에 상시 [📋 일괄등록] 버튼 → 일괄등록 화면 → 사진 첨부 → 분석 → 저장
//   · 지수 비서실장 말풍선 🖼️ 사진 첨부 → 썸네일 → (Gemini | 무료 OCR) → [적용 확인] 카드 → 달력 저장
//   · 읽지 못하면 안내 + [📋 일괄등록 열기]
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
const swjs = fs.readFileSync(path.join(path.dirname(FILE), 'sw.js'), 'utf8');
const sleep = ms => new Promise(r => setTimeout(r, ms));
const SCHED = 'jisu-schedule-v1';
const CHAT_KEY = 'jisu-chief-gemini-key';
const BUILD = (html.match(/<meta name="jisu-build" content="(\d{12})">/) || [])[1];
const DATA_URL = 'data:image/jpeg;base64,/9j/4AAQSkZJRgABAQAAAQABAAD/2wBDAP//////////////////////////////////////////////////////////////////////////////////////2wBDAf//////////////////////////////////////////////////////////////////////////////////////wAARCAABAAEBAREA/8QAFAABAAAAAAAAAAAAAAAAAAAAA//EABQQAQAAAAAAAAAAAAAAAAAAAAD/2gAIAQEAAD8AN//Z';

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
      if (opt.mobile) {
        Object.defineProperty(w, 'innerWidth', { value: opt.mobile, configurable: true, writable: true });
        Object.defineProperty(w, 'innerHeight', { value: opt.height || 915, configurable: true, writable: true });
      }
      w.__jisuClosed = false; w.__jisuTimers = new Set();
      const _st = w.setTimeout.bind(w), _si = w.setInterval.bind(w);
      w.setTimeout = (fn, ms, ...a) => { const id = _st(() => { w.__jisuTimers.delete(id); if (!w.__jisuClosed) fn(...a); }, ms); w.__jisuTimers.add(id); return id; };
      w.setInterval = (fn, ms, ...a) => { const id = _si(() => { if (!w.__jisuClosed) fn(...a); }, ms); w.__jisuTimers.add(id); return id; };
      w.localStorage.setItem('jisu-admin-session-v1', JSON.stringify({ role: 'dev', id: '7777', sid: 'test-dev', device: 'desktop', at: Date.now() }));
    }
  });
  opened.push(dom.window);
  await sleep(opt.wait || 1800);
  return { w: dom.window, dom, errors, gemini };
}

const sched = w => JSON.parse(w.localStorage.getItem(SCHED) || '[]');
const plans = w => [...w.document.querySelectorAll('#cbMsgs [data-cb-plan]')];

/* ═════════ 1. 모바일 달력 — 상시 [📋 일괄등록] 버튼 ═════════ */
test('① 모바일 달력에 상시 [📋 일괄등록] 버튼이 있고, 누르면 일괄등록 화면이 열린다', async () => {
  const p = await load({ mobile: 412 });
  try {
    const w = p.w, doc = w.document;
    const bar = doc.getElementById('czMobileBatchBar');
    const btn = doc.getElementById('czOpenBatchMobileBtn');
    assert.ok(bar && btn, '모바일 일괄등록 버튼이 없다');
    assert.match(btn.textContent, /일괄등록/);
    /* 달력을 열기 전에도 마크업은 있고, 열면 cz-head 바로 아래에 보인다 */
    w.jisuCalOpenDay('2026-12-07');
    await sleep(150);
    assert.equal(doc.getElementById('calModal').hidden, false, '달력이 열리지 않았다');
    assert.equal(doc.getElementById('czBatchView').style.display, 'none', '처음부터 일괄등록 화면이 열려 있다');
    btn.click();
    await sleep(150);
    const bv = doc.getElementById('czBatchView');
    assert.equal(bv.style.display, 'flex', '일괄등록 화면이 열리지 않았다');
    assert.ok(bv.classList.contains('is-open-mobile'), 'is-open-mobile 이 없다');
    assert.ok(doc.querySelector('.cal-box').classList.contains('is-batch-mobile'), '달력이 일괄등록 전용 배치가 아니다');
    assert.equal(doc.getElementById('czSingleView').style.display, 'none');
    /* 닫기 → 다시 달력 */
    doc.getElementById('czBatchBackTopBtn').click();
    await sleep(80);
    assert.equal(bv.style.display, 'none');
    assert.equal(doc.getElementById('czSingleView').style.display, 'block');
    /* 취소 버튼도 같은 동선 */
    btn.click(); await sleep(80);
    assert.equal(bv.style.display, 'flex');
    doc.getElementById('czBatchCancelBtn').click(); await sleep(80);
    assert.equal(bv.style.display, 'none');
    assert.deepEqual(p.errors, []);
  } finally { softClose(p.w); }
});

/* ═════════ 2. PC(>720px)에서는 이 줄을 숨기고 오른쪽 일괄등록 칸이 늘 보인다 ═════════ */
test('② PC 에서는 #czMobileBatchBar 를 숨기고 #czBatchView 는 늘 보인다 (CSS·동작)', async () => {
  const p = await load({ wait: 1400 });
  try {
    const w = p.w, doc = w.document;
    /* CSS: 721px 이상에서 숨김 */
    assert.match(html, /@media\(min-width:721px\)\{\s*#czMobileBatchBar,#czOpenBatchMobileBtn\{display:none !important;\}/);
    /* PC 동작: 달력을 열면 오른쪽 일괄등록 칸이 보이고, 모바일 배치는 해제된다 */
    w.jisuCalOpenDay('2026-12-07');
    await sleep(120);
    const bv = doc.getElementById('czBatchView');
    assert.equal(bv.style.display, 'flex', 'PC 에서 일괄등록 칸이 보이지 않는다');
    assert.equal(bv.classList.contains('is-open-mobile'), false);
    assert.equal(doc.getElementById('czSingleView').style.display, 'flex');
    assert.equal(doc.querySelector('.cal-box').classList.contains('is-batch-mobile'), false);
    assert.deepEqual(p.errors, []);
  } finally { softClose(p.w); }
});

/* ═════════ 3. 모바일 일괄등록 화면에서 사진 첨부 → 리사이즈 → 미리보기 → 분석 → 저장 ═════════ */
test('③ 모바일 일괄등록 화면: 🖼️ 이미지 첨부 → 읽기 → 미리보기 2건 → [일괄 저장]', async () => {
  const p = await load({ mobile: 412 });
  try {
    const w = p.w, doc = w.document;
    let resized = 0;
    w.jisuResizeImageFile = () => { resized++; return Promise.resolve(DATA_URL); };
    w.Tesseract = { recognize: () => Promise.resolve({ data: { text: '2026-12-09 | 포장 2 LOT\n2026-12-10 | 포장 1 LOT' } }) };
    doc.getElementById('czOpenBatchMobileBtn').click();
    await sleep(120);
    const file = new w.File([new Uint8Array([1, 2, 3])], 'a.jpg', { type: 'image/jpeg' });
    const inp = doc.getElementById('czBatchImgInput');
    Object.defineProperty(inp, 'files', { value: { 0: file, length: 1 }, configurable: true });
    inp.dispatchEvent(new w.Event('change', { bubbles: true }));
    await sleep(250);
    assert.equal(resized, 1, '이미지 리사이즈(jisuResizeImageFile 1400/0.84)가 호출되지 않았다');
    assert.ok(doc.getElementById('czBatchImgThumb').src, '미리보기 썸네일이 없다');
    assert.notEqual(doc.getElementById('czBatchImgWrap').style.display, 'none', '사진 미리보기 칸이 숨겨져 있다');
    assert.match(doc.getElementById('czBatchText').value, /2026-12-09/);
    assert.equal(doc.getElementById('czBatchCountBadge').textContent, '2건');
    assert.equal(doc.getElementById('czBatchSaveBtn').disabled, false);
    doc.getElementById('czBatchSaveBtn').click();
    await sleep(250);
    const s = sched(w);
    assert.equal(s.length, 2, '저장 건수: ' + s.length);
    assert.deepEqual(s.map(x => x.date).sort(), ['2026-12-09', '2026-12-10']);
    /* 리사이즈한 사진이 작업 카드에도 함께 저장된다(1400px·q0.84) */
    assert.ok(s.some(x => x.img === DATA_URL), '카드에 리사이즈한 사진이 붙지 않았다');
    /* 저장 뒤에는 다시 달력으로 돌아오고 모바일 일괄등록 줄이 다시 보인다 */
    assert.equal(doc.getElementById('czBatchView').style.display, 'none');
    assert.equal(doc.getElementById('czSingleView').style.display, 'block');
    assert.deepEqual(p.errors, []);
  } finally { softClose(p.w); }
});

/* ═════════ 4. 말풍선 🖼️ — Gemini 경로: 썸네일 → [적용 확인] 카드 → 달력 저장 ═════════ */
test('④ 말풍선 🖼️: Gemini 가 일정표를 읽으면 썸네일 메시지 + [적용 확인] 카드 → 저장', async () => {
  const p = await load({ mobile: 412 });
  try {
    const w = p.w, doc = w.document;
    w.localStorage.setItem(CHAT_KEY, 'AIzaTESTKEY');
    w.jisuResizeImageFile = () => Promise.resolve(DATA_URL);
    w.__geminiReply = { candidates: [{ content: { parts: [{ text: '2026-12-09 | 포장 2 LOT\n2026-12-10 | 출고 출하준비' }] } }] };
    const btn = doc.getElementById('cbImgBtn');
    assert.ok(btn, '말풍선 사진 첨부 버튼이 없다');
    assert.ok(doc.getElementById('cbImgInput'), '말풍선 사진 input 이 없다');
    assert.equal(btn.getAttribute('type'), 'button');
    assert.ok(btn.closest('.cb-form'), '사진 버튼이 입력 영역(.cb-form) 안에 없다');
    btn.click();   /* 파일 선택 창 호출 — jsdom 에서는 no-op, 오류만 없으면 된다 */
    const file = new w.File([new Uint8Array([1, 2, 3])], 'schedule.jpg', { type: 'image/jpeg' });
    const inp = doc.getElementById('cbImgInput');
    Object.defineProperty(inp, 'files', { value: { 0: file, length: 1 }, configurable: true });
    inp.dispatchEvent(new w.Event('change', { bubbles: true }));
    await sleep(600);
    const chat = doc.getElementById('cbMsgs');
    assert.ok(chat.querySelector('.cb-shot img'), '채팅에 첨부 사진 썸네일이 없다');
    assert.equal(chat.querySelector('.cb-shot img').getAttribute('src'), DATA_URL);
    const call = p.gemini.filter(x => !/"responseModalities"/.test(x.body))[0];
    assert.ok(call, 'Gemini 이미지 요청이 없다');
    assert.match(call.body, /inline_data|inlineData/);
    const list = plans(w);
    assert.equal(list.length, 1, '실행 계획 카드 수: ' + list.length);
    assert.match(list[0].textContent, /일괄등록/);
    assert.match(list[0].textContent, /2건/);
    assert.match(chat.textContent, /12월 9일~12월 10일/);
    assert.ok(list[0].querySelector('[data-cb-apply]'), '[적용 확인] 버튼이 없다');
    list[0].querySelector('[data-cb-apply]').click();
    await sleep(250);
    const s = sched(w);
    assert.equal(s.length, 2, '등록 건수: ' + s.length);
    assert.ok(s.some(x => x.date === '2026-12-09' && x.target === 'packaging' && x.text === '2 LOT'));
    assert.ok(s.some(x => x.date === '2026-12-10' && x.target === 'outbound'));
    assert.match(chat.textContent, /등록 2건/);
    assert.deepEqual(p.errors, []);
  } finally { softClose(p.w); }
});

/* ═════════ 5. 키 없음/읽기 실패 — 안내 + [📋 일괄등록 열기] ═════════ */
test('⑤ 사진을 읽지 못하면 안내와 [📋 일괄등록 열기] 를 주고, 누르면 달력 일괄등록이 열린다', async () => {
  const p = await load({ mobile: 412 });
  try {
    const w = p.w, doc = w.document;
    assert.equal(w.localStorage.getItem(CHAT_KEY), null, '키가 없어야 하는 테스트다');
    w.jisuResizeImageFile = () => Promise.resolve(DATA_URL);
    w.jisuReadImageText = () => Promise.resolve({ ok: false, via: 'ocr', text: '', reason: '글자를 읽지 못했어요' });
    const file = new w.File([new Uint8Array([1, 2, 3])], 'blur.jpg', { type: 'image/jpeg' });
    const inp = doc.getElementById('cbImgInput');
    Object.defineProperty(inp, 'files', { value: { 0: file, length: 1 }, configurable: true });
    inp.dispatchEvent(new w.Event('change', { bubbles: true }));
    await sleep(400);
    const chat = doc.getElementById('cbMsgs');
    assert.match(chat.textContent, /글자를 읽지 못했어요/);
    const openBtn = chat.querySelector('[data-cb-open-batch]');
    assert.ok(openBtn, '[📋 일괄등록 열기] 버튼이 없다');
    assert.equal(plans(w).length, 0, '읽지 못했는데 [적용 확인] 카드가 생겼다');
    openBtn.click();
    await sleep(150);
    assert.equal(doc.getElementById('calModal').hidden, false, '달력이 열리지 않았다');
    assert.equal(doc.getElementById('czBatchView').style.display, 'flex', '일괄등록 화면이 열리지 않았다');
    assert.deepEqual(p.errors, []);
  } finally { softClose(p.w); }
});

/* ═════════ 6. 읽은 글자가 항목으로 잡히지 않아도 글자를 넘겨 주고 안내 ═════════ */
test('⑥ 읽은 글자를 파서가 못 잡아도 일괄등록 입력칸에 넣어 주고 [📋 일괄등록 열기]', async () => {
  const p = await load({ mobile: 412 });
  try {
    const w = p.w, doc = w.document;
    w.jisuResizeImageFile = () => Promise.resolve(DATA_URL);
    w.jisuReadImageText = () => Promise.resolve({ ok: true, via: 'ocr', text: '읽은 글자만 있고 날짜가 없는 안내문' });
    const file = new w.File([new Uint8Array([1])], 'note.jpg', { type: 'image/jpeg' });
    const inp = doc.getElementById('cbImgInput');
    Object.defineProperty(inp, 'files', { value: { 0: file, length: 1 }, configurable: true });
    inp.dispatchEvent(new w.Event('change', { bubbles: true }));
    await sleep(400);
    assert.match(doc.getElementById('cbMsgs').textContent, /일괄등록 항목을 확정하지 못했습니다/);
    assert.match(doc.getElementById('czBatchText').value, /읽은 글자만 있고/);
    assert.ok(doc.querySelector('#cbMsgs [data-cb-open-batch]'));
    assert.equal(plans(w).length, 0);
    assert.deepEqual(p.errors, []);
  } finally { softClose(p.w); }
});

/* ═════════ 7. 사진만 올려도 실제 읽기 함수가 Gemini 경로로 연결된다 ═════════ */
test('⑦ window.jisuReadImageText 가 Gemini 키가 있으면 이미지 프롬프트로 읽는다', async () => {
  const p = await load({ wait: 1400 });
  try {
    const w = p.w;
    assert.equal(typeof w.jisuReadImageText, 'function', 'jisuReadImageText 가 없다');
    w.localStorage.setItem('jisu-gemini-key', 'AIzaTESTKEY');
    w.__geminiReply = { candidates: [{ content: { parts: [{ text: '12. 9 포장 2 LOT\n12. 10 포장 1 LOT' }] } }] };
    const r = await w.jisuReadImageText(DATA_URL);
    assert.equal(r.ok, true, '읽기 실패: ' + JSON.stringify(r));
    assert.equal(r.via, 'gemini');
    assert.match(r.text, /2026-12-09/);
    const call = p.gemini[0];
    assert.match(call.body, /일정표/);
    assert.match(call.body, /inline_data|inlineData/);
    assert.deepEqual(p.errors, []);
  } finally { softClose(p.w); }
});

/* ═════════ 8. 빌드 표기 동기화 ═════════ */
test('⑧ jisu-build · sw.js 머리말 · 보조 스크립트·지도 캐시 버스팅이 이번 빌드로 맞춰져 있다', () => {
  const build = (html.match(/<meta name="jisu-build" content="(\d{12})">/) || [])[1];
  assert.equal(build, BUILD, 'jisu-build 가 이번 빌드가 아니다: ' + build);
  assert.match(swjs, new RegExp('^/\\* jisu-sw ' + BUILD), 'sw.js 머리말 버전이 이번 빌드가 아니다');
  assert.match(html, new RegExp('qr-gen\\.js\\?v=' + BUILD));
  /* 2026-12-18: login-gate.js 만 별도 꼬리표(?v=202612181220)로 올렸다 — 페이지 빌드 꼬리표는 그대로 */
  var _lgv = (html.match(/login-gate\.js\?v=(\d{12})/) || [])[1];
  assert.ok(_lgv && _lgv >= BUILD, 'login-gate.js 캐시 버스팅이 빌드보다 뒤처졌다: ' + _lgv);
  assert.match(html, new RegExp('plant-map\\.webp\\?v=' + BUILD));
});
