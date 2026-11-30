// 실행: NODE_PATH=<jsdom 설치 경로> node --test tests/carry-img-20261130.test.js
//        (개별 실행: NODE_PATH=<jsdom 설치 경로> node tests/carry-img-20261130.test.js JISU/index.html)
// 2026-11-30 수뽕 님 지시: 작업 카드가 다음 날로 이월(carry-over)될 때 원본 카드/예약에 있던 사진(img)이
// 새 이월 카드에도 따라오게 한다. 사진 없이 이미 이월된 기존 카드(예: c_smwvgs2p0yhc00_2026-11-30)도
// 이월 사슬(carryFrom) → 원본 카드(originId) → 원본 달력 예약(jisu-schedule-v1, 카드 id 's'+예약 id) 순서로
// 찾아 화면에 보여준다(읽기 전용 — 저장소에 쓰지 않는다).
// 회귀 테스트 — jsdom + 가짜 Firebase + 가짜 IndexedDB. 네트워크·운영 DB·푸시 서버로 나가지 않는다.
const fs = require('fs');
const path = require('path');
const assert = require('assert/strict');
const { test } = require('node:test');
const { JSDOM, VirtualConsole } = require('jsdom');
const { makeFakeFirebase } = require('./integration/fakefb');

const FILE = process.argv[2] && !process.argv[2].endsWith('.test.js') ? process.argv[2] : path.join(__dirname, '..', 'JISU', 'index.html');
const html = fs.readFileSync(FILE, 'utf8');
const KEY = 'jisu-commands-v1';
const SKEY = 'jisu-schedule-v1';
const IMG = 'data:image/jpeg;base64,' + Buffer.from('carry-img-regression-fixture').toString('base64');
const IMG2 = 'data:image/jpeg;base64,' + Buffer.from('carry-img-second-fixture').toString('base64');
const sleep = ms => new Promise(r => setTimeout(r, ms));

const kst = ms => Object.fromEntries(new Intl.DateTimeFormat('en-CA', {
  timeZone: 'Asia/Seoul', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hourCycle: 'h23'
}).formatToParts(new Date(ms)).map(p => [p.type, p.value]));
const dayStr = off => { const p = kst(Date.now() + off * 864e5); return `${p.year}-${p.month}-${p.day}`; };
const stampOf = day => { const p = String(day).split('-'); return `${+p[1]}. ${+p[2]}. 08:00`; };
const today = dayStr(0), yday = dayStr(-1), d2 = dayStr(-2), d3 = dayStr(-3), tomorrow = dayStr(1);

const plain = x => JSON.parse(JSON.stringify(x));
const lateErrors = [];
process.on('unhandledRejection', e => lateErrors.push(String((e && e.message) || e).slice(0, 160)));

const opened = [];
function softClose(w) {
  try { w.__jisuClosed = true; } catch (_) { }
  try { (w.__jisuTimers || new Set()).forEach(id => { try { w.clearTimeout(id); w.clearInterval(id); } catch (_) { } }); } catch (_) { }
  try { (w.__jisuTimers || new Set()).clear(); } catch (_) { }
}
const finish = async () => { opened.forEach(softClose); await sleep(200); opened.forEach(w => { try { w.close(); } catch (_) { } }); await sleep(300); };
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
      w.firebase = fake.firebase;
      w.indexedDB = fidb.indexedDB;
      ['IDBKeyRange', 'IDBObjectStore', 'IDBIndex', 'IDBCursor', 'IDBCursorWithValue', 'IDBDatabase', 'IDBTransaction', 'IDBRequest', 'IDBOpenDBRequest', 'IDBFactory', 'IDBVersionChangeEvent'].forEach(n => { if (fidb[n]) w[n] = fidb[n]; });
      w.alert = () => { }; w.confirm = () => true;
      w.matchMedia = w.matchMedia || (() => ({ matches: false, addListener() { }, removeListener() { }, addEventListener() { }, removeEventListener() { } }));
      w.ResizeObserver = w.ResizeObserver || class { observe() { } unobserve() { } disconnect() { } };
      w.IntersectionObserver = w.IntersectionObserver || class { observe() { } unobserve() { } disconnect() { } };
      w.scrollTo = () => { };
      w.fetch = () => Promise.resolve({ ok: true, json: () => Promise.resolve({}), text: () => Promise.resolve('') });
      w.__jisuClosed = false; w.__jisuTimers = new Set();
      const _st = w.setTimeout.bind(w), _si = w.setInterval.bind(w);
      w.setTimeout = (fn, ms, ...a) => { const id = _st(() => { w.__jisuTimers.delete(id); if (!w.__jisuClosed) fn(...a); }, ms); w.__jisuTimers.add(id); return id; };
      w.setInterval = (fn, ms, ...a) => { const id = _si(() => { if (!w.__jisuClosed) fn(...a); }, ms); w.__jisuTimers.add(id); return id; };
      Object.entries(seed || {}).forEach(([k, v]) => w.localStorage.setItem(k, typeof v === 'string' ? v : JSON.stringify(v)));
    }
  });
  opened.push(dom.window);
  await sleep(1700);
  return { w: dom.window, dom, errors, fake };
}

const cards = w => JSON.parse(w.localStorage.getItem(KEY) || '[]');
const byId = (w, id) => cards(w).find(x => x && x.id === id) || null;
const cardImgs = (w, zone) => [...w.document.querySelectorAll('#hotspot-' + (zone || 'outbound') + ' .cmd-item.has-img img')].map(e => e.getAttribute('src'));
const stateBefore = w => w.localStorage.getItem(KEY);

/* ───────────── 1. 예약 → 금일작업 반영에서 사진이 유지된다 ───────────── */
test('예약(사진 있음)을 오늘 카드로 반영하면 사진·톤수가 그대로 온다', async () => {
  const sch = { id: 'sch1', date: today, target: 'outbound', kind: 'instruction', text: '배차 지시서', created: stampOf(today), img: IMG, tonText: '7대 · 73.92 TON' };
  const p = await loadPage({ [SKEY]: [sch], [KEY]: [] });
  try {
    p.w.jisuApplySchedules(today, { immediateToday: true });
    await sleep(300);
    const rec = byId(p.w, 'ssch1');
    assert.ok(rec, '예약 카드가 만들어지지 않았다: ' + JSON.stringify(cards(p.w).map(x => x.id)));
    assert.equal(rec.img, IMG, '예약의 사진이 카드로 오지 않았다');
    assert.equal(rec.tonText, '7대 · 73.92 TON', '톤수가 오지 않았다');
    assert.ok(cardImgs(p.w).includes(IMG), '카드에 사진이 그려지지 않았다: ' + JSON.stringify(cardImgs(p.w)));
    assert.equal(p.errors.length, 0, p.errors.join(' | '));
  } finally { softClose(p.w); }
});

/* ───────────── 2. 1회 이월 — 사진·톤수가 새 카드로 승계 ───────────── */
test('어제 카드가 오늘로 이월되면 사진·톤수가 새 카드에 승계된다', async () => {
  const src = { id: 'p1', target: 'outbound', kind: 'instruction', text: '배차 지시서', at: stampOf(yday), day: yday, img: IMG, tonText: '7대 · 73.92 TON' };
  const p = await loadPage({ [KEY]: [src] });
  try {
    p.w.jisuRollover();
    await sleep(400);
    const rec = byId(p.w, 'c_p1_' + today);
    assert.ok(rec, '이월 카드가 없다: ' + JSON.stringify(cards(p.w).map(x => x.id)));
    assert.equal(rec.img, IMG, '이월 카드에 사진이 없다');
    assert.equal(rec.tonText, '7대 · 73.92 TON', '이월 카드에 톤수가 없다');
    assert.equal(rec.day, today);
    assert.equal(rec.carryFrom, 'p1');
    assert.equal(byId(p.w, 'p1').closed, true, '원본 카드는 마감되어야 한다');
    assert.equal(byId(p.w, 'p1').img, undefined, '마감된 원본 카드의 사진은 정리된다(저장 공간)');
    assert.equal(p.w.jisuCmdImgOf(rec), IMG);
    assert.ok(cardImgs(p.w).includes(IMG), '화면 카드에 사진이 없다: ' + JSON.stringify(cardImgs(p.w)));
    assert.equal(cards(p.w).filter(x => x.id === 'c_p1_' + today).length, 1, '이월 카드가 중복 생성됐다');
    assert.equal(p.errors.length, 0, p.errors.join(' | '));
  } finally { softClose(p.w); }
});

/* ───────────── 3. 1·2·3회 이월 — 사슬 끝까지 사진 유지 ───────────── */
test('사진이 빠진 중간 이월 카드가 있어도 3회 이월 카드가 원본 사진을 가진다', async () => {
  const base = { id: 'sorig', target: 'outbound', kind: 'instruction', text: '배차 지시서', at: stampOf(d3), day: d3, img: IMG, closed: true, carried: true, carriedTo: 'c_sorig_' + d2 };
  const mid = { id: 'c_sorig_' + d2, originId: 'sorig', target: 'outbound', kind: 'instruction', text: '배차 지시서', at: stampOf(d2), day: d2, carryFrom: 'sorig', carryCount: 1, closed: true, carried: true, carriedTo: 'c_sorig_' + yday };
  const last = { id: 'c_sorig_' + yday, originId: 'sorig', target: 'outbound', kind: 'instruction', text: '배차 지시서', at: stampOf(yday), day: yday, carryFrom: 'c_sorig_' + d2, carryCount: 2, origDay: d3 };
  const p = await loadPage({ [KEY]: [base, mid, last] });
  try {
    p.w.jisuRollover();
    await sleep(400);
    const rec = byId(p.w, 'c_sorig_' + today);
    assert.ok(rec, '3회 이월 카드가 없다: ' + JSON.stringify(cards(p.w).map(x => x.id)));
    assert.equal(rec.img, IMG, '이월 사슬 끝에서 사진이 끊겼다');
    assert.equal(rec.carryCount, 3);
    assert.equal(rec.origDay, d3);
    assert.equal(cards(p.w).filter(x => x.id === 'c_sorig_' + today).length, 1, '이월 카드가 중복 생성됐다');
    assert.ok(cardImgs(p.w).includes(IMG), '화면 카드에 사진이 없다: ' + JSON.stringify(cardImgs(p.w)));
    assert.equal(p.errors.length, 0, p.errors.join(' | '));
  } finally { softClose(p.w); }
});

/* ───────────── 4. 이미 사진 없이 이월된 기존 카드 — 원본 예약에서 찾아 표시 ───────────── */
test('사진 없이 이월된 기존 카드(c_smwvgs2p0yhc00_…)가 원본 예약 사진을 보여준다(읽기 전용)', async () => {
  const sch = { id: 'mwvgs2p0yhc00', date: d3, target: 'outbound', kind: 'instruction', text: '배차 지시서', created: stampOf(d3), img: IMG, applied: true, appliedAt: stampOf(d3) };
  const base = { id: 'smwvgs2p0yhc00', target: 'outbound', kind: 'instruction', text: '배차 지시서', at: stampOf(d3), day: d3, sched: d3, origDay: d3, closed: true, carried: true, carriedTo: 'c_smwvgs2p0yhc00_' + d2 };
  const old = { id: 'c_smwvgs2p0yhc00_' + d2, originId: 'smwvgs2p0yhc00', target: 'outbound', kind: 'instruction', text: '배차 지시서', at: stampOf(d2), day: d2, carryFrom: 'smwvgs2p0yhc00', carryCount: 1, origDay: d3, review: 'ok', closed: true, carried: true, carriedTo: 'c_smwvgs2p0yhc00_' + yday };
  const cur = { id: 'c_smwvgs2p0yhc00_' + today, originId: 'smwvgs2p0yhc00', target: 'outbound', kind: 'instruction', text: '배차 지시서', at: stampOf(today), day: today, carryFrom: 'c_smwvgs2p0yhc00_' + yday, carryCount: 3, origDay: d3, review: 'ok' };
  const p = await loadPage({ [KEY]: [base, old, cur], [SKEY]: [sch] });
  try {
    const before = stateBefore(p.w);
    assert.equal(p.w.jisuCmdImgOf(byId(p.w, cur.id)), IMG, '원본 예약에서 사진을 찾지 못했다');
    assert.ok(cardImgs(p.w).includes(IMG), '화면 카드에 사진이 표시되지 않았다: ' + JSON.stringify(cardImgs(p.w)));
    const item = p.w.document.querySelector('#hotspot-outbound [data-cmd-img-open="' + cur.id + '"]');
    assert.ok(item, '카드에 사진 열기 버튼이 없다');
    /* 사진을 누르면 그 사진이 확대창으로 열린다 */
    const got = [];
    p.w.jisuOpenGallery = items => got.push(items);
    item.click();
    await sleep(120);
    assert.equal(got.length, 1, '확대창이 열리지 않았다');
    assert.equal(got[0][0].data, IMG, '확대창에 원본 예약 사진이 오지 않았다');
    /* 읽기 전용 — 표시만 하고 저장소에 사진을 새로 쓰지 않는다 */
    assert.equal(stateBefore(p.w), before, '표시용 조회가 저장소를 바꿨다');
    assert.deepEqual(cards(p.w).filter(x => x.img && x.id !== 'demo_dispatch_1').map(x => x.id), [], '카드에 사진이 새로 저장됐다');
    assert.equal(p.errors.length, 0, p.errors.join(' | '));
  } finally { softClose(p.w); }
});

/* ───────────── 5. 사슬이 끊겨도(중간 카드 삭제) originId 로 찾는다 ───────────── */
test('중간 이월 카드가 지워져도 originId 로 원본 예약 사진을 찾는다', async () => {
  const sch = { id: 'abc123', date: d3, target: 'outbound', kind: 'instruction', text: '배차 지시서', created: stampOf(d3), img: IMG2, applied: true };
  const cur = { id: 'c_sabc123_' + today, originId: 'sabc123', target: 'outbound', kind: 'instruction', text: '배차 지시서', at: stampOf(today), day: today, carryFrom: 'c_sabc123_없는카드', carryCount: 3, origDay: d3 };
  const p = await loadPage({ [KEY]: [cur], [SKEY]: [sch] });
  try {
    assert.equal(p.w.jisuCmdImgOf(byId(p.w, cur.id)), IMG2, '끊긴 사슬에서 원본 예약 사진을 찾지 못했다');
    assert.ok(cardImgs(p.w).includes(IMG2), '화면 카드에 사진이 없다: ' + JSON.stringify(cardImgs(p.w)));
    assert.equal(p.errors.length, 0, p.errors.join(' | '));
  } finally { softClose(p.w); }
});

/* ───────────── 6. 이월과 무관한 카드에는 엉뚱한 사진을 붙이지 않는다 ───────────── */
test('이월·예약에서 온 카드가 아니면 예약 사진을 붙이지 않는다', async () => {
  const sch = { id: 'xyz9', date: today, target: 'outbound', kind: 'instruction', text: '배차 지시서', created: stampOf(today), img: IMG, applied: true };
  const normal = { id: 'n1', target: 'outbound', kind: 'instruction', text: '출고 10 TON', at: stampOf(today), day: today };
  const p = await loadPage({ [KEY]: [normal], [SKEY]: [sch] });
  try {
    assert.equal(p.w.jisuCmdImgOf(byId(p.w, 'n1')), '', '일반 카드에 예약 사진이 붙었다');
    assert.equal(cardImgs(p.w).includes(IMG), false, '일반 카드에 예약 사진이 그려졌다');
    assert.equal(p.errors.length, 0, p.errors.join(' | '));
  } finally { softClose(p.w); }
});

/* ───────────── 7. [잔량 이월] 버튼으로 만든 이월 카드도 사진을 가진다 ───────────── */
test('[잔량 이월]로 만든 카드에도 사진·톤수가 따라온다', async () => {
  const mk = { id: 'mk', target: 'outbound', kind: 'instruction', text: '출고 20 TON', at: stampOf(today), day: today, img: IMG, tonText: '7대 · 73.92 TON', done: 8, completed: true, completedAt: stampOf(today), short: true, review: 'pending' };
  const p = await loadPage({ [KEY]: [mk] });
  try {
    const err = p.w.jisuCarryAct('mk', 'carry');
    assert.equal(err == null || err === undefined || err === '', true, '잔량 이월 실패: ' + err);
    await sleep(300);
    const rec = byId(p.w, 'c_mk_' + today);
    assert.ok(rec, '잔량 이월 카드가 없다: ' + JSON.stringify(cards(p.w).map(x => x.id)));
    assert.equal(rec.img, IMG, '잔량 이월 카드에 사진이 없다');
    assert.equal(rec.tonText, '7대 · 73.92 TON');
    assert.match(String(rec.text), /12\s*TON/);
    assert.equal(p.errors.length, 0, p.errors.join(' | '));
  } finally { softClose(p.w); }
});

/* ───────────── 8. [날짜 변경]으로 옮긴 예약에도 사진이 붙는다 ───────────── */
test('[날짜 변경] 예약에 사진·톤수가 함께 저장된다', async () => {
  const mv = { id: 'mv', target: 'outbound', kind: 'instruction', text: '출고 20 TON', at: stampOf(today), day: today, img: IMG, tonText: '7대 · 73.92 TON', done: 4, completed: true, completedAt: stampOf(today), short: true, review: 'pending' };
  const p = await loadPage({ [KEY]: [mv], [SKEY]: [] });
  try {
    p.w.jisuCarryAct('mv', 'move', tomorrow);
    await sleep(200);
    const sch = JSON.parse(p.w.localStorage.getItem(SKEY) || '[]');
    const s = sch.find(x => x && x.carryFrom === 'mv');
    assert.ok(s, '옮긴 예약이 없다: ' + JSON.stringify(sch));
    assert.equal(s.date, tomorrow);
    assert.equal(s.img, IMG, '옮긴 예약에 사진이 없다');
    assert.equal(s.tonText, '7대 · 73.92 TON');
    assert.equal(p.errors.length, 0, p.errors.join(' | '));
  } finally { softClose(p.w); }
});

/* ───────────── 9. 이미 만들어진 이월 카드에 사진이 빠져 있으면 보완한다 ───────────── */
test('오늘 이월 카드가 이미 있는데 사진이 없으면 이월 실행 시 원본 사진을 채운다(중복 카드 없음)', async () => {
  const src = { id: 'p9', target: 'outbound', kind: 'instruction', text: '배차 지시서', at: stampOf(yday), day: yday, img: IMG };
  const already = { id: 'c_p9_' + today, originId: 'p9', target: 'outbound', kind: 'instruction', text: '배차 지시서', at: stampOf(today), day: today, carryFrom: 'p9', carryCount: 1, review: 'ok' };
  const p = await loadPage({ [KEY]: [src, already] });
  try {
    p.w.jisuRollover();
    await sleep(400);
    assert.equal(cards(p.w).filter(x => x.id === 'c_p9_' + today).length, 1, '이월 카드가 중복됐다');
    assert.equal(byId(p.w, 'c_p9_' + today).img, IMG, '이미 있는 카드에 사진이 채워지지 않았다');
    assert.equal(byId(p.w, 'p9').closed, true);
    assert.equal(p.errors.length, 0, p.errors.join(' | '));
  } finally { softClose(p.w); }
});

/* ───────────── 10. 사진이 아예 없으면 예전과 똑같이 동작한다 ───────────── */
test('사진 없는 카드의 이월은 예전과 똑같다(불필요한 필드 없음)', async () => {
  const plainCard = { id: 'p10', target: 'inbound', kind: 'instruction', text: '입고 640 EA', at: stampOf(yday), day: yday };
  const p = await loadPage({ [KEY]: [plainCard], [SKEY]: [] });
  try {
    p.w.jisuRollover();
    await sleep(400);
    const rec = byId(p.w, 'c_p10_' + today);
    assert.ok(rec, '이월 카드가 없다');
    assert.equal(rec.img, undefined, '사진 없는 카드에 img 가 생겼다');
    assert.equal(rec.day, today);
    assert.equal(rec.text, '입고 640 EA');
    assert.equal(p.errors.length, 0, p.errors.join(' | '));
  } finally { softClose(p.w); }
});
