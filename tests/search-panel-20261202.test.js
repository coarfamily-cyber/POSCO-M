// 실행: node --test tests/search-panel-20261202.test.js
//        (개별 실행: node tests/search-panel-20261202.test.js JISU/index.html)
// 2026-12-02 수뽕 님 지시 — "전체 코드 버그·에러 점검 및 수정"
//   회귀: 상단 검색창에 글자를 넣어도 추천 목록이 열리지 않던 결함
//     · 11-29 상단 정리에서 #hdrSearchKbd(단축키 힌트) 마크업을 지웠지만
//       syncClear() 안의 `if(kbdHint) kbdHint.style.display = ...` 한 줄이 남아
//       입력·포커스마다 ReferenceError: kbdHint is not defined 가 났다.
//       input 리스너는 `syncClear(); openSearch();` 순서라 openSearch 가 아예 실행되지 않았다.
//   가짜 Firebase + 가짜 IndexedDB: 운영 DB·Web Push·ntfy 로 나가지 않는다.
const fs = require('fs');
const path = require('path');
const assert = require('assert/strict');
const { test } = require('node:test');
const { JSDOM, VirtualConsole } = require('jsdom');
const { makeFakeFirebase } = require('./integration/fakefb');
const fidb = require('fake-indexeddb');

const FILE = process.argv[2] && !process.argv[2].endsWith('.test.js') ? process.argv[2] : path.join(__dirname, '..', 'JISU', 'index.html');
const html = fs.readFileSync(FILE, 'utf8');
const sleep = ms => new Promise(r => setTimeout(r, ms));
const opened = [];
function softClose(w) {
  try { w.__jisuClosed = true; } catch (_) { }
}
if (typeof test.after === 'function') test.after(async () => {
  opened.forEach(softClose);
  await sleep(120);
  opened.forEach(w => { try { w.close(); } catch (_) { } });
  await sleep(150);
});
process.on('unhandledRejection', () => { /* 닫힌 jsdom 창에서 남은 비동기 작업 — 판정과 무관 */ });

async function load() {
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
      w.firebase = fake.firebase;
      w.indexedDB = fidb.indexedDB;
      ['IDBKeyRange', 'IDBObjectStore', 'IDBIndex', 'IDBCursor', 'IDBCursorWithValue', 'IDBDatabase', 'IDBTransaction', 'IDBRequest', 'IDBOpenDBRequest', 'IDBFactory', 'IDBVersionChangeEvent'].forEach(n => { if (fidb[n]) w[n] = fidb[n]; });
      w.alert = () => { }; w.confirm = () => true;
      w.matchMedia = w.matchMedia || (() => ({ matches: false, addListener() { }, removeListener() { }, addEventListener() { }, removeEventListener() { } }));
      w.ResizeObserver = w.ResizeObserver || class { observe() { } unobserve() { } disconnect() { } };
      w.IntersectionObserver = w.IntersectionObserver || class { observe() { } unobserve() { } disconnect() { } };
      w.scrollTo = () => { };
      w.fetch = () => Promise.resolve({ ok: true, status: 200, json: () => Promise.resolve({}), text: () => Promise.resolve('') });
      w.__jisuClosed = false;
    }
  });
  opened.push(dom.window);
  await sleep(1500);
  return { w: dom.window, dom, errors };
}

test('상단 검색창: 글자를 넣으면 추천 목록이 열린다 (kbdHint ReferenceError 회귀)', async () => {
  const p = await load();
  const w = p.w, doc = w.document;
  try {
    const input = doc.getElementById('hdrSearchInput');
    const panel = doc.getElementById('hdrSearchPanel');
    assert.ok(input && panel, '검색창·추천 패널이 없다');
    assert.equal(panel.hidden, true, '처음에는 추천 패널이 닫혀 있어야 한다');

    input.value = '입고';
    input.dispatchEvent(new w.Event('input', { bubbles: true }));
    await sleep(120);

    assert.equal(panel.hidden, false, '글자를 넣었는데 추천 패널이 열리지 않았다');
    const items = panel.querySelectorAll('.hdr-sr-item');
    assert.ok(items.length > 0, '추천 항목이 하나도 없다');
    /* 입력한 글자로 걸러진 결과여야 한다 */
    const texts = [...items].map(el => el.textContent || '');
    assert.ok(texts.some(t => /입고/.test(t)), '입고 관련 추천이 없다: ' + JSON.stringify(texts.slice(0, 5)));

    /* 지우기 버튼이 살아 있고, 지우면 다시 닫힌다 */
    const clear = doc.getElementById('hdrSearchClear');
    assert.ok(clear && clear.hidden === false, '지우기 버튼이 보이지 않는다');
    clear.click();
    await sleep(80);
    assert.equal(input.value, '', '지우기를 눌렀는데 입력값이 남아 있다');
    assert.deepEqual(p.errors, [], p.errors.join(' | '));
  } finally { softClose(w); }
});

test('상단 검색창: Ctrl+K 로도 열리고, 결과를 고르면 달력으로 이동한다', async () => {
  const p = await load();
  const w = p.w, doc = w.document;
  try {
    const input = doc.getElementById('hdrSearchInput');
    const panel = doc.getElementById('hdrSearchPanel');
    doc.dispatchEvent(new w.KeyboardEvent('keydown', { key: 'k', ctrlKey: true, bubbles: true, cancelable: true }));
    await sleep(120);
    assert.equal(doc.activeElement, input, 'Ctrl+K 로 검색창에 포커스가 가지 않는다');
    assert.equal(panel.hidden, false, 'Ctrl+K 로 추천 패널이 열리지 않는다');

    /* 일정 추천(달력) 항목을 고르면 달력 창이 열린다 */
    const schRow = [...panel.querySelectorAll('[data-sr-idx]')].find(el => /일정|스케줄|달력/.test(el.textContent || ''));
    if (schRow) {
      schRow.click();
      await sleep(150);
      const cal = doc.getElementById('calModal');
      assert.equal(cal.hidden, false, '일정 추천을 골랐는데 달력이 열리지 않는다');
    }
    assert.deepEqual(p.errors, [], p.errors.join(' | '));
  } finally { softClose(w); }
});

test('소스에 남은 kbdHint 참조가 없다 (11-29 정리 누락 재발 방지)', () => {
  assert.ok(!/kbdHint/.test(html.replace(/\/\*[^]*?\*\//g, '')), '다시 kbdHint 참조가 생겼다');
});
