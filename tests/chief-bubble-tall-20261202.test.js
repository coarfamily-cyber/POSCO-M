// 실행: NODE_PATH=<jsdom 설치 경로> node --test tests/chief-bubble-tall-20261202.test.js
// 2026-12-02 수뽕 님 지시: "분홍색 선 그은데까지 내려줘 위에 글씨가 바로안보이네 스크롤 내려야되네"
//  ① 데스크탑 말풍선 높이를 지도 아래쪽 '1동·환경' 버튼 바로 위(22px)까지 — 버튼 겹침 0px
//     · 좁은 데스크탑(1366×768)은 남는 세로가 적어 그만큼 줄인다(그래도 겹침 0px)
//     · 모바일(≤900px)은 기존 430px 규칙 그대로
//  ② 브리핑을 열면 첫 줄(비서실장 이름표 + 🌅 제목)이 잘리지 않고 바로 보이게 메시지 영역을 위로 붙인다
//     (글꼴·사진이 늦게 붙어 다시 밀리는 경우까지 몇 번 더 맞춘다)
const fs = require('fs');
const path = require('path');
const assert = require('assert/strict');
const { test } = require('node:test');
const { JSDOM, VirtualConsole } = require('jsdom');
const { makeFakeFirebase } = require('./integration/fakefb');

const FILE = process.argv[2] && !process.argv[2].endsWith('.test.js') ? process.argv[2] : path.join(__dirname, '..', 'JISU', 'index.html');
const html = fs.readFileSync(FILE, 'utf8');
const sleep = ms => new Promise(r => setTimeout(r, ms));

const opened = [];
function softClose(w) {
  try { w.__jisuClosed = true; } catch (_) { }
  try { (w.__jisuTimers || new Set()).forEach(id => { try { w.clearTimeout(id); w.clearInterval(id); } catch (_) { } }); } catch (_) { }
  try { (w.__jisuTimers || new Set()).clear(); } catch (_) { }
}
if (typeof test.after === 'function') test.after(async () => {
  opened.forEach(softClose); await sleep(200);
  opened.forEach(w => { try { w.close(); } catch (_) { } }); await sleep(300);
});

async function loadPage(seed, opt) {
  opt = opt || {};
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
      w.JISU_SCHEDULE_APPLY_TIME = { hour: 23, minute: 59 };
      w.__jisuClosed = false; w.__jisuTimers = new Set();
      const _st = w.setTimeout.bind(w), _si = w.setInterval.bind(w);
      w.setTimeout = (fn, ms, ...a) => { const id = _st(() => { w.__jisuTimers.delete(id); if (!w.__jisuClosed) fn(...a); }, ms); w.__jisuTimers.add(id); return id; };
      w.setInterval = (fn, ms, ...a) => { const id = _si(() => { if (!w.__jisuClosed) fn(...a); }, ms); w.__jisuTimers.add(id); return id; };
      Object.entries(seed || {}).forEach(([k, v]) => w.localStorage.setItem(k, v));
    }
  });
  opened.push(dom.window);
  await sleep(opt.wait || 1500);
  return { w: dom.window, errors };
}

/* ── ① 높이: CSS 가 고정값이 아니라 자리계산이 넣는 --cb-h 를 쓴다 ── */
test('말풍선 높이가 고정 404px 이 아니라 --cb-h(자리계산) 를 쓴다', async () => {
  const css = (fs.readFileSync(FILE, 'utf8').match(/<style id="jisu-chief-style">[\s\S]*?<\/style>/) || [''])[0];
  const rule = (css.match(/#chiefBubble\{[^}]*\}/) || [''])[0];
  assert.ok(/height:var\(--cb-h,\s*404px\)/.test(rule), '데스크탑 높이가 --cb-h 로 바뀌지 않았다: ' + rule.slice(0, 160));
  /* 모바일은 고정 430px 이 아니라 내용 높이(2026-12-05 수뽕 님 "모바일에서 창이 제대로 안 보여") */
  assert.ok(/@media\s*\(max-width:\s*900px\)\{[\s\S]*?#chiefBubble\{[^}]*height:auto/.test(css), '모바일 내용 높이 규칙이 사라졌다');
  assert.ok(/@media\s*\(max-width:\s*900px\)\{[\s\S]*?#chiefBubble \.cb-in\{position:relative/.test(css), '모바일에서 .cb-in 이 흐름에 있지 않아 말풍선 높이가 0 이 된다');
});

/* ── ② 순수 함수: 뷰포트별 높이 = 1동·환경 윗변 − 22 − 위 y ── */
test('데스크탑 높이 = 1동·환경 버튼 윗변 − 22px (1920·1440·1366 실측값)', async () => {
  const p = await loadPage({});
  try {
    const H = (o) => p.w.jisuChiefTest.chiefBubbleHeight(o);
    /* 실측(격리 Chromium 2026-12-02): 1920×1080 환경 버튼 top 671 · 1440×900 548 · 1366×768 477, 말풍선 top 90 */
    assert.equal(H({ top: 90, anchor: 671, vh: 1080 }).h, 559, '1920 에서 1동·환경 위까지 내려오지 않는다');
    assert.equal(H({ top: 90, anchor: 548, vh: 900 }).h, 436, '1440 높이');
    assert.equal(H({ top: 90, anchor: 477, vh: 768 }).h, 365, '1366 은 남는 세로가 적어 그만큼 줄인다');
    for (const c of [{ top: 90, anchor: 671, vh: 1080 }, { top: 90, anchor: 548, vh: 900 }, { top: 90, anchor: 477, vh: 768 }]) {
      const r = H(c);
      assert.ok(r.h <= r.anchor - r.gap - c.top, 'v' + c.vh + ': 말풍선 하단이 버튼을 덮는다(겹침 발생)');
      assert.equal(r.gap, 22, '버튼과의 여백');
    }
    /* 버튼을 못 찾는 화면(작업자·키오스크)은 예전 고정 높이 */
    assert.equal(H({ top: 90, anchor: 0, vh: 1080 }).h, 404, '1동·환경을 못 찾으면 예전 404px');
    /* 아주 낮은 창 — 남는 만큼(188px) 내려오되 최소 120px 아래로는 안 내려간다 */
    assert.equal(H({ top: 90, anchor: 300, vh: 600 }).h, 188, '낮은 창에서 남는 높이');
    assert.equal(H({ top: 90, anchor: 200, vh: 600 }).h, 120, '너무 낮은 창에서 최소 높이');
    /* 상한 = 화면 높이의 78% */
    assert.equal(H({ top: 60, anchor: 1200, vh: 1000 }).h, 780, '화면 높이 78% 상한');
    assert.equal(p.w.jisuChiefTest.pillGap(), 22);
  } finally { softClose(p.w); }
});

/* ── ③ 실제 place(): 지도 버튼 자리를 읽어 --cb-h 를 넣는다 ── */
test('place() 가 지도 1동·환경 버튼 자리를 읽어 --cb-h 를 넣는다', async () => {
  const p = await loadPage({});
  try {
    const w = p.w, doc = w.document;
    const btn = doc.getElementById('jisuChiefBtn');
    const bubble = doc.getElementById('chiefBubble');
    const badge = doc.querySelector('#mapStage .bldg-badge[data-bldg="A"]');
    const env = doc.querySelector('#mapStage .hotspot-pill[data-toggle-zone="environment"]');
    assert.ok(badge && env, '지도에 1동 배지·환경 버튼이 없다');
    const rect = (t, b, l, r, ww, hh) => ({ top: t, bottom: b, left: l, right: r, width: ww, height: hh, x: l, y: t });
    /* 레이아웃이 없는 jsdom — 실측값(1366×768)을 그대로 꽂는다 */
    w.innerWidth = 1366; w.innerHeight = 768;
    btn.getBoundingClientRect = () => rect(94, 178, 300, 404, 104, 84);   /* 실측 btn.top 94 */
    doc.getElementById('cmdSide').getBoundingClientRect = () => rect(80, 700, 0, 400, 400, 620);
    doc.querySelector('body > header').getBoundingClientRect = () => rect(0, 80, 0, 1366, 1366, 80);
    doc.getElementById('hdrSearchBox').getBoundingClientRect = () => rect(23, 61, 620, 1240, 620, 38);
    badge.getBoundingClientRect = () => rect(477, 503, 425, 492, 67, 26);
    env.getBoundingClientRect = () => rect(477, 504, 500, 567, 67, 26);
    w.jisuChiefTest.place();
    assert.equal(bubble.style.getPropertyValue('--cb-h'), '365px', '1366 에서 1동·환경 위까지 내려온 높이가 아니다: ' + bubble.style.getPropertyValue('--cb-h'));
    assert.equal(bubble.style.top, '90px', '말풍선 위 자리: ' + bubble.style.top);
    /* 버튼을 옮기면(넓은 화면) 높이도 따라 늘어난다 */
    w.innerWidth = 1920; w.innerHeight = 1080;
    badge.getBoundingClientRect = () => rect(671, 708, 597, 664, 67, 37);
    env.getBoundingClientRect = () => rect(671, 708, 700, 794, 94, 37);
    w.jisuChiefTest.place();
    assert.equal(bubble.style.getPropertyValue('--cb-h'), '559px', '1920 에서 높이: ' + bubble.style.getPropertyValue('--cb-h'));
    /* 모바일은 내용 높이 — --cb-h 를 지우고, 남는 화면 높이를 maxHeight 상한으로 쓴다 */
    w.innerWidth = 412; w.innerHeight = 915;
    w.jisuChiefTest.place();
    assert.equal(bubble.style.getPropertyValue('--cb-h'), '', '모바일에서 --cb-h 가 남았다');
    assert.equal(bubble.style.maxHeight, (915 - parseInt(bubble.style.top, 10) - 12) + 'px',
      '모바일 maxHeight 가 남는 화면 높이가 아니다: ' + bubble.style.maxHeight);
    assert.equal(p.errors.length, 0, p.errors.join(' | '));
  } finally { softClose(p.w); }
});

/* ── ④ 브리핑 스크롤: 첫 줄이 잘리지 않게 위로 붙인다 ── */
test('브리핑을 표시하면 메시지 영역이 브리핑 첫 줄에 맞춰진다(맨 아래로 쏠리지 않는다)', async () => {
  const src = fs.readFileSync(FILE, 'utf8');
  /* showBriefingMessage 가 정렬 함수를 부르고, 늦게 붙는 글꼴·사진 뒤에 한 번 더 부른다 */
  const fn = (src.match(/function showBriefingMessage\(b\)\{[\s\S]*?\n  \}/) || [''])[0];
  assert.ok(/alignBriefTop\(el, id\)/.test(fn), 'showBriefingMessage 가 첫 줄 정렬을 부르지 않는다');
  assert.ok(/document\.fonts\.ready\.then\(re\)/.test(fn), '글꼴이 늦게 붙은 뒤 다시 맞추지 않는다');
  assert.ok(/requestAnimationFrame\(re\)/.test(fn) && /setTimeout\(re, 220\)/.test(fn), '다시 맞추는 시점이 없다');
  /* 다시 열 때도 브리핑이 마지막 메시지면 제목부터 보이게 */
  const openFn = (src.match(/var animTimer = null;\n  function open\(\)\{[\s\S]*?\n  \}/) || [''])[0];
  assert.ok(/alignBriefTop\(bel, state\.briefing\)/.test(openFn), '다시 열 때 브리핑 제목부터 보이게 하지 않는다');

  /* 동작: 브리핑 요소가 영역 위로 밀려 있으면 그만큼 올려 맨 위(+2px)에 붙인다 */
  const p = await loadPage({});
  try {
    const w = p.w, doc = w.document;
    const msgs = doc.getElementById('cbMsgs');
    const el = doc.createElement('div');
    el.className = 'cb-msg ai';
    msgs.appendChild(el);
    msgs.getBoundingClientRect = () => ({ top: 177, bottom: 469, left: 0, right: 500, width: 500, height: 292 });
    el.getBoundingClientRect = () => ({ top: 300, bottom: 700, left: 0, right: 500, width: 500, height: 400 });
    /* jsdom 은 레이아웃이 없어 scrollTop 이 늘 0 으로 되돌아간다 — 넣은 값을 보려고 setter 를 잡아 둔다 */
    let st = 100, sets = [];
    Object.defineProperty(msgs, 'scrollTop', { configurable: true,
      get: () => st, set: v => { st = v; sets.push(v); } });
    w.jisuChiefTest.alignBriefTop(el, null);
    assert.deepEqual(sets, [100 + (300 - 177 - 2)], '브리핑 첫 줄이 영역 맨 위(+2px)로 오지 않는다: ' + JSON.stringify(sets));
    /* 이미 맞은 뒤에는 더 건드리지 않는다 */
    el.getBoundingClientRect = () => ({ top: 179, bottom: 579, left: 0, right: 500, width: 500, height: 400 });
    const before = sets.length;
    w.jisuChiefTest.alignBriefTop(el, null);
    assert.equal(sets.length, before, '이미 맞았는데 스크롤을 또 움직인다');
    assert.equal(p.errors.length, 0, p.errors.join(' | '));
  } finally { softClose(p.w); }
});
