// 실행: NODE_PATH=<jsdom 설치 경로> node --test tests/inbound-card-click-20261203.test.js
//        (개별 실행: NODE_PATH=<jsdom 설치 경로> node tests/inbound-card-click-20261203.test.js JISU/index.html)
// 2026-12-03 수뽕 님 지시 [#35261]
//   "작업완료버튼 누르는게 아니라 이미지 사각형 전체를 버튼으로 하고
//    버튼 누르면 왼쪽하단에 작업완료 불들어오게"
//   · #hotspot-inbound .cmd-item 파스텔 사각형 카드 어디를 눌러도 작업완료 ↔ 대기 토글
//   · 카드가 버튼임을 알 수 있게 cursor:pointer · :active 눌림 피드백(기존 확대/축소 규칙 유지)
//   · 카드 안의 다른 조작 요소(완료 수량 input · 작업중 · 삭제 · 수정 · 사진 · 잔량 이월)는
//     그 요소의 일만 하고 카드 완료를 같이 누르지 않는다
//   · 다른 구역 카드·자세히보기 창(#modalCmds) 카드는 예전 그대로 (pill 을 눌러야 완료)
// jsdom + 가짜 Firebase + 가짜 IndexedDB. 네트워크·운영 DB·푸시 서버로 나가지 않는다.
const fs = require('fs');
const path = require('path');
const assert = require('assert/strict');
const { test } = require('node:test');
const { JSDOM, VirtualConsole } = require('jsdom');
require('./integration/late-noise');
const quietWindow = require('./integration/quiet-window');   /* 닫힌 jsdom 창의 잔여 비동기 오류만 걸러 낸다 */
const { makeFakeFirebase } = require('./integration/fakefb');

const FILE = process.argv[2] && !process.argv[2].endsWith('.test.js') ? process.argv[2] : path.join(__dirname, '..', 'JISU', 'index.html');
const html = fs.readFileSync(FILE, 'utf8');
const KEY = 'jisu-commands-v1';
const MKEY = 'jisu-memos-v1';
const sleep = ms => new Promise(r => setTimeout(r, ms));
const today = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Seoul', year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date());
const md = today.slice(5, 7) + '. ' + today.slice(8, 10) + '.';
/* 완료 시각은 '지금(KST)' — 08시·18시 마감선보다 뒤라야 마감(closed)되지 않는다 */
const nowHM = (() => { const p = Object.fromEntries(new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Seoul', hour: '2-digit', minute: '2-digit', hour12: false }).formatToParts(new Date()).map(x => [x.type, x.value])); return (p.hour === '24' ? '00' : p.hour) + ':' + p.minute; })();
const NOW = md + ' ' + nowHM;

/* 첨부 사진과 같은 모양: 입고 단순 작업 카드(문구·시각·왼쪽 아래 작업완료 pill)
   + 이동작업 카드(완료 수량 input·작업중 버튼) + 다른 구역(출고) 카드 */
function items() {
  return [
    { id: 'ib1', target: 'inbound', kind: 'instruction', text: '알루미늄 파우치백은 12월9일은 입고 없을 예정입니다.', at: NOW, day: today },
    { id: 'ib2', target: 'inbound', kind: 'instruction', text: '1동→2동 30 TON', at: NOW, day: today, done: '' },
    { id: 'ob1', target: 'outbound', kind: 'instruction', text: '출고 10 TON', at: NOW, day: today }
  ];
}

const opened = [];
function softClose(w) {
  try { w.__jisuClosed = true; } catch (_) { }
  try { (w.__jisuTimers || new Set()).forEach(id => { try { w.clearTimeout(id); w.clearInterval(id); } catch (_) { } }); } catch (_) { }
  try { (w.__jisuTimers || new Set()).clear(); } catch (_) { }
}
const finish = async () => { opened.forEach(softClose); await sleep(200); opened.forEach(w => quietWindow.stop(w)); await sleep(200); quietWindow.closeAll(); await sleep(200); };
if (typeof test.after === 'function') test.after(finish);

async function loadPage(seed) {
  const errors = [];
  const vc = new VirtualConsole();
  const envOnly = m => /Not implemented: HTMLCanvasElement\.prototype\.getContext/.test(m);
  vc.on('jsdomError', e => { const m = String(e.message || e); if (!envOnly(m)) errors.push('jsdom: ' + m.slice(0, 200)); });
  vc.on('error', (...a) => errors.push('error: ' + a.map(String).join(' ').slice(0, 200)));
  const fidb = require('fake-indexeddb');
  const fake = makeFakeFirebase();
  const dom = new JSDOM(html, {
    url: 'https://jisu.test/POSCO-M/JISU/index.html',
    runScripts: 'dangerously', pretendToBeVisual: true, virtualConsole: vc,
    beforeParse(w) {
      quietWindow.install(w);
      w.firebase = fake.firebase;
      w.indexedDB = fidb.indexedDB;
      ['IDBKeyRange', 'IDBObjectStore', 'IDBIndex', 'IDBCursor', 'IDBCursorWithValue', 'IDBDatabase', 'IDBTransaction', 'IDBRequest', 'IDBOpenDBRequest', 'IDBFactory', 'IDBVersionChangeEvent'].forEach(n => { if (fidb[n]) w[n] = fidb[n]; });
      w.alert = () => {}; w.confirm = () => true;
      w.matchMedia = w.matchMedia || (() => ({ matches: false, addListener() {}, removeListener() {}, addEventListener() {}, removeEventListener() {} }));
      w.ResizeObserver = w.ResizeObserver || class { observe() {} unobserve() {} disconnect() {} };
      w.IntersectionObserver = w.IntersectionObserver || class { observe() {} unobserve() {} disconnect() {} };
      w.scrollTo = () => {};
      w.fetch = () => Promise.resolve({ ok: true, json: () => Promise.resolve({}), text: () => Promise.resolve('') });
      w.__jisuClosed = false;
      w.__jisuTimers = new Set();
      const _st = w.setTimeout.bind(w), _si = w.setInterval.bind(w);
      w.setTimeout = (fn, ms, ...a) => { const id = _st(() => { w.__jisuTimers.delete(id); if (!w.__jisuClosed) fn(...a); }, ms); w.__jisuTimers.add(id); return id; };
      w.setInterval = (fn, ms, ...a) => { const id = _si(() => { if (!w.__jisuClosed) fn(...a); }, ms); w.__jisuTimers.add(id); return id; };
      if (w.requestAnimationFrame) { const _raf = w.requestAnimationFrame.bind(w); w.requestAnimationFrame = fn => { const id = _raf(t => { w.__jisuTimers.delete(id); if (!w.__jisuClosed) fn(t); }); w.__jisuTimers.add(id); return id; }; }
      Object.entries(seed || {}).forEach(([k, v]) => w.localStorage.setItem(k, v));
    }
  });
  opened.push(dom.window);
  await sleep(1600);
  return { w: dom.window, dom, errors };
}

/* 카드·버튼은 renderCards() 때마다 새로 그려지므로 매번 다시 찾는다 */
const card = (w, zone, id) => w.document.querySelector('#hotspot-' + zone + ' .cmd-item [data-cmd-complete="' + id + '"]')?.closest('.cmd-item') || null;
const pill = (w, zone, id) => w.document.querySelector('#hotspot-' + zone + ' [data-cmd-complete="' + id + '"]');
const stored = (w, id) => (JSON.parse(w.localStorage.getItem(KEY) || '[]').find(x => x.id === id) || {});
function click(w, el) {
  assert.ok(el, '클릭할 요소가 없다');
  el.dispatchEvent(new w.MouseEvent('click', { bubbles: true, cancelable: true, view: w }));
}

test('입고 카드 전체 클릭 = 작업완료 토글 (파란불 점등·해제)', async () => {
  const p = await loadPage({ [KEY]: JSON.stringify(items()), [MKEY]: '[]' });
  const w = p.w;
  try {
    assert.equal(p.errors.length, 0, p.errors.join(' | '));
    const c1 = card(w, 'inbound', 'ib1');
    assert.ok(c1, '#hotspot-inbound 에 입고 카드(ib1)가 없다');
    assert.ok(c1.querySelector('.cmd-text'), '카드에 문구(.cmd-text)가 없다');
    assert.ok(c1.querySelector('[data-cmd-complete]').classList.contains('work-complete'), '작업완료 pill 이 없다');
    /* 시작 상태 = 대기(흰 pill '작업완료') */
    assert.equal(stored(w, 'ib1').completed, undefined, '처음부터 완료면 안 된다');
    assert.equal(pill(w, 'inbound', 'ib1').textContent.trim(), '작업완료');

    /* ① 카드 문구를 누르면 완료 — 왼쪽 아래 pill 이 파란불(is-done)·'완료됨'으로 바뀐다 */
    click(w, card(w, 'inbound', 'ib1').querySelector('.cmd-text'));
    assert.equal(stored(w, 'ib1').completed, true, '카드 문구 클릭으로 완료되지 않았다');
    const donePill = pill(w, 'inbound', 'ib1');
    assert.ok(donePill.classList.contains('is-done'), '완료 pill 에 is-done(파란불)이 없다: ' + donePill.className);
    assert.equal(donePill.textContent.trim(), '완료됨', '완료 pill 글자가 완료됨이 아니다');
    assert.ok(!!stored(w, 'ib1').completedAt, '완료 시각이 기록되지 않았다');

    /* ② 한 번 더 누르면 대기로 해제 */
    click(w, card(w, 'inbound', 'ib1').querySelector('.cmd-text'));
    assert.equal(stored(w, 'ib1').completed, false, '다시 눌러도 완료가 해제되지 않았다');
    assert.ok(!pill(w, 'inbound', 'ib1').classList.contains('is-done'), '해제 뒤에도 파란불이 남았다');
    assert.equal(pill(w, 'inbound', 'ib1').textContent.trim(), '작업완료');

    /* ③ 카드 빈 곳(카드 자신)·시각(meta)을 눌러도 같다 — 한 번만 토글(이중 토글 없음) */
    click(w, card(w, 'inbound', 'ib1').querySelector('.meta'));
    assert.equal(stored(w, 'ib1').completed, true, '시각(meta) 클릭으로 완료되지 않았다');
    click(w, card(w, 'inbound', 'ib1'));
    assert.equal(stored(w, 'ib1').completed, false, '카드 여백 클릭으로 해제되지 않았다 (이중 토글 의심)');

    /* ④ 작업완료 pill 자체를 눌러도 예전처럼 한 번만 토글 */
    click(w, pill(w, 'inbound', 'ib1'));
    assert.equal(stored(w, 'ib1').completed, true, 'pill 클릭이 깨졌다');
  } finally { softClose(w); }
});

test('카드 안 다른 조작 요소는 카드 완료를 같이 누르지 않는다', async () => {
  const p = await loadPage({ [KEY]: JSON.stringify(items()), [MKEY]: '[]' });
  const w = p.w;
  try {
    assert.equal(p.errors.length, 0, p.errors.join(' | '));
    const mv = card(w, 'inbound', 'ib2');
    assert.ok(mv, '이동작업 카드(ib2)가 없다');
    const inp = mv.querySelector('[data-cmd-progress="ib2"]');
    assert.ok(inp, '이동작업 카드에 완료 수량 input 이 없다');
    assert.ok(mv.querySelector('[data-cmd-working="ib2"]'), '이동작업 카드에 작업중 버튼이 없다');

    /* ① 완료 수량 input 클릭 → 완료 아님 (커서만 옮긴다) */
    click(w, inp);
    assert.ok(!stored(w, 'ib2').completed, '완료 수량 input 클릭으로 카드가 완료됐다');

    /* ② input 을 감싼 '완료 / 30 TON' 라벨 클릭 → 완료 아님 */
    click(w, card(w, 'inbound', 'ib2').querySelector('.work-done-num'));
    assert.ok(!stored(w, 'ib2').completed, '완료 수량 라벨 클릭으로 카드가 완료됐다');

    /* ③ 작업중 버튼 클릭 → 작업중만 켜지고 완료는 아님 */
    click(w, card(w, 'inbound', 'ib2').querySelector('[data-cmd-working="ib2"]'));
    assert.ok(!stored(w, 'ib2').completed, '작업중 버튼 클릭으로 카드가 완료됐다');
    assert.equal(stored(w, 'ib2').working, true, '작업중 버튼이 동작하지 않았다');

    /* ④ 카드 본문 클릭 → 완료(목표 30 TON 자동 채움) + 작업중 해제 */
    click(w, card(w, 'inbound', 'ib2').querySelector('.cmd-text'));
    const st = stored(w, 'ib2');
    assert.equal(st.completed, true, '이동작업 카드 본문 클릭으로 완료되지 않았다');
    assert.equal(st.working, false, '완료 시 작업중이 꺼지지 않았다');
    assert.equal(Number(st.done), 30, '완료 시 목표 수량(30)이 채워지지 않았다: ' + st.done);
    assert.ok(!st.short, '목표를 채운 완료인데 부족 완료가 됐다');
  } finally { softClose(w); }
});

test('이동작업 카드 — 완료 수량이 목표보다 적으면 예전처럼 부족 완료(판단 대기)', async () => {
  const seed = items();
  seed[1].done = '10';
  const p = await loadPage({ [KEY]: JSON.stringify(seed), [MKEY]: '[]' });
  const w = p.w;
  try {
    assert.equal(p.errors.length, 0, p.errors.join(' | '));
    click(w, card(w, 'inbound', 'ib2').querySelector('.cmd-text'));
    const st = stored(w, 'ib2');
    assert.equal(st.completed, true, '카드 클릭으로 완료되지 않았다');
    assert.equal(st.short, true, '10/30 인데 부족 완료로 표시되지 않았다');
    assert.equal(st.review, 'pending', '부족 완료는 판단 대기(review=pending)여야 한다');
    assert.equal(pill(w, 'inbound', 'ib2').textContent.trim(), '부족 완료', 'pill 글자가 부족 완료가 아니다');
  } finally { softClose(w); }
});

test('범위 한정 — 다른 구역 카드·자세히보기 창 카드는 예전 그대로(pill 로만 완료)', async () => {
  const p = await loadPage({ [KEY]: JSON.stringify(items()), [MKEY]: '[]' });
  const w = p.w;
  try {
    assert.equal(p.errors.length, 0, p.errors.join(' | '));
    /* ① 출고 카드 문구 클릭 → 완료 아님 (입고만 카드 전체 버튼) */
    const ob = card(w, 'outbound', 'ob1');
    assert.ok(ob, '출고 카드가 없다');
    click(w, ob.querySelector('.cmd-text'));
    assert.ok(!stored(w, 'ob1').completed, '출고 카드가 카드 전체 클릭으로 완료됐다 — 입고에만 적용해야 한다');
    /* 출고 pill 은 그대로 동작 */
    click(w, pill(w, 'outbound', 'ob1'));
    assert.equal(stored(w, 'ob1').completed, true, '출고 카드의 작업완료 pill 이 깨졌다');

    /* ② 자세히보기 창(#modalCmds) 카드 문구 클릭 → 완료 아님 */
    w.eval(`(()=>{ const b=window.jisuChiefBridge; if(b&&b.fillModal) b.fillModal('inbound'); })()`);
    await sleep(120);
    const modalCard = w.document.querySelector('#modalCmds .cmd-item [data-cmd-complete="ib1"]')?.closest('.cmd-item');
    assert.ok(modalCard, '자세히보기 창에 입고 카드가 그려지지 않았다');
    click(w, modalCard.querySelector('.cmd-text'));
    assert.ok(!stored(w, 'ib1').completed, '자세히보기 창 카드가 카드 전체 클릭으로 완료됐다 — #hotspot-inbound 만이어야 한다');
  } finally { softClose(w); }
});

test('삭제 버튼은 삭제만 — 카드 완료를 같이 누르지 않는다', async () => {
  const p = await loadPage({ [KEY]: JSON.stringify(items()), [MKEY]: '[]' });
  const w = p.w;
  try {
    assert.equal(p.errors.length, 0, p.errors.join(' | '));
    click(w, card(w, 'inbound', 'ib1').querySelector('.cmd-text'));   /* 먼저 완료 → 관리자 화면은 완료 카드에 삭제 버튼을 보여준다 */
    assert.equal(stored(w, 'ib1').completed, true);
    const delBtn = card(w, 'inbound', 'ib1')?.querySelector('[data-cmd-del="ib1"]');
    assert.ok(delBtn, '완료 카드에 삭제 버튼이 없다');
    click(w, delBtn);
    await sleep(60);
    assert.ok(!JSON.parse(w.localStorage.getItem(KEY) || '[]').some(x => x.id === 'ib1'), '삭제 버튼이 카드를 지우지 않았다', JSON.stringify(stored(w, 'ib1')));
    assert.ok(!card(w, 'inbound', 'ib1'), '삭제된 카드가 화면에 남았다');
  } finally { softClose(w); }
});

test('CSS — 입고 카드는 손가락 커서·눌림 피드백, 공지·수정 중 카드와 입력은 예외', async () => {
  const p = await loadPage({ [KEY]: JSON.stringify(items()), [MKEY]: '[]' });
  const w = p.w;
  try {
    /* jsdom 은 body:not(#…) 같은 복합 선택자의 계산 스타일을 못 내므로 규칙 자체를 확인한다
       (실제 렌더링 커서·눌림은 격리 Chromium 검증에서 확인). */
    const raw = [...w.document.styleSheets].flatMap(s => { try { return [...s.cssRules]; } catch (e) { return []; } })
      .map(r => r.cssText).join('\n');
    const has = (re, msg) => assert.ok(re.test(raw), msg);
    has(/#hotspot-inbound \.cmd-item\s*\{[^}]*cursor:\s*pointer/i,
      '입고 카드 cursor:pointer 규칙이 없다');
    has(/\.cmd-item\.is-notice[^{]*\{[^}]*cursor:\s*default/i,
      '공지 카드는 커서 기본값이어야 한다');
    has(/\.cmd-item\.is-editing[^{]*\{[^}]*cursor:\s*default/i,
      '수정 중 카드는 커서 기본값이어야 한다');
    has(/\.cmd-item\s*\.work-done-num input[^{]*\{[^}]*cursor:\s*text/i,
      '완료 수량 입력은 글자 커서(cursor:text)여야 한다');
    has(/#hotspot-inbound \.cmd-item:active\s*\{[^}]*transform:\s*scale\(0?\.96/i,
      '카드 눌림(:active) 피드백 규칙이 없다');
    /* 51e6718 그대로 — hover 들뜸은 마우스 기기에서만, 터치에서는 붙어 있게 */
    has(/@media \(hover: hover\)[^{]*\{[^}]*#hotspot-inbound \.cmd-item:hover[^}]*translateY\(-2px\)/i,
      '마우스 기기 전용 hover 규칙이 사라졌다');
  } finally { softClose(w); }
});
