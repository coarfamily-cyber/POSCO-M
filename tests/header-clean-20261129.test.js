// 실행: NODE_PATH=<jsdom 설치 경로> node --test tests/header-clean-20261129.test.js
//        (개별 실행: NODE_PATH=<jsdom 설치 경로> node tests/header-clean-20261129.test.js JISU/index.html)
// 2026-11-29 수뽕 님 지시 — "[#31959] Live 없애고 검색창도 오른쪽으로 조금만 줄여"
//   ① 상단 'LIVE' 배지 제거 — 마크업·전용 CSS 규칙 모두. (h1 + span 규칙을 남기면 뒤따르는
//      #jisuDbBadge 가 유리 칩 모양으로 덮여 DB 배지 색이 깨진다)
//   ② 상단 검색창 왼쪽 시작점을 20px 오른쪽으로 — LIVE 가 빠지며 줄어든 67px 을 되돌리고 +20px.
//      오른쪽 끝선은 syncSearchWidth() 가 말풍선 오른쪽 끝에 그대로 맞춘다(폭만 20px 줄어든다).
//   ③ 좁은 화면에서 캐릭터 머리가 제목('지수 통합 관제 상황실')·'!' 버튼을 가리지 않는다.
//      (제목 묶음과 가로로 겹치면 헤더 아래로 내려 사이드바 안쪽 위 테두리에 앉는다)
// 회귀 테스트 — jsdom + 가짜 Firebase + 가짜 IndexedDB. 네트워크·운영 DB·푸시 서버로 나가지 않는다.
const fs = require('fs');
const path = require('path');
const assert = require('assert/strict');
const { test } = require('node:test');
const { JSDOM, VirtualConsole } = require('jsdom');
const { makeFakeFirebase } = require('./integration/fakefb');

const ROOT = path.join(__dirname, '..');
const FILE = process.argv[2] && !process.argv[2].endsWith('.test.js') ? process.argv[2] : path.join(ROOT, 'JISU', 'index.html');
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

async function loadPage(opt) {
  opt = opt || {};
  const errors = [];
  const vc = new VirtualConsole();
  const envOnly = m => /Not implemented: HTMLCanvasElement\.prototype\.getContext/.test(m);
  vc.on('jsdomError', e => { const m = String(e.message || e); if (!envOnly(m)) errors.push('jsdom: ' + m.slice(0, 200)); });
  vc.on('error', (...a) => errors.push('error: ' + a.map(String).join(' ').slice(0, 200)));
  const fidb = require('fake-indexeddb');
  const fake = makeFakeFirebase();
  const dom = new JSDOM(html, {
    url: opt.url || 'https://jisu.test/POSCO-M/JISU/index.html',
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
      w.JISU_SCHEDULE_APPLY_TIME = { hour: 23, minute: 59 };
      w.__jisuClosed = false; w.__jisuTimers = new Set();
      const _st = w.setTimeout.bind(w), _si = w.setInterval.bind(w);
      w.setTimeout = (fn, ms, ...a) => { const id = _st(() => { w.__jisuTimers.delete(id); if (!w.__jisuClosed) fn(...a); }, ms); w.__jisuTimers.add(id); return id; };
      w.setInterval = (fn, ms, ...a) => { const id = _si(() => { if (!w.__jisuClosed) fn(...a); }, ms); w.__jisuTimers.add(id); return id; };
    }
  });
  opened.push(dom.window);
  await sleep(opt.wait || 1700);
  return { w: dom.window, errors };
}

/* jsdom 은 레이아웃이 없다 — 실제 화면에서 잰 사각형을 그대로 물린다 */
function rectOf(o) {
  return () => ({ x: o.left, y: o.top, left: o.left, top: o.top, right: o.left + o.width, bottom: o.top + o.height, width: o.width, height: o.height });
}

/* ─────────────── 1. 상단 LIVE 배지가 없다 (마크업·전용 규칙 모두) ─────────────── */
test('상단 LIVE 배지가 마크업에서 사라졌고, LIVE 전용 CSS 규칙도 남아 있지 않다', async () => {
  const p = await loadPage({});
  try {
    const doc = p.w.document;
    const hdr = doc.querySelector('body > header');
    assert.ok(hdr, '상단 헤더가 없다');
    /* 헤더 안 어떤 요소에도 LIVE 글자가 없다 */
    const liveTexts = [...hdr.querySelectorAll('*')].filter(e => /(^|\s)LIVE(\s|$)/.test(e.textContent || ''));
    assert.deepEqual(liveTexts.map(e => e.tagName + '.' + e.className), [], '헤더에 LIVE 글자가 남아 있다');
    /* 예전 자리(제목 바로 뒤)에는 DB 배지만 온다 — LIVE 칩이 되살아나면 여기가 span 이 된다 */
    const h1 = hdr.querySelector('h1');
    assert.equal(h1.textContent.trim(), '지수 통합 관제 상황실');
    const after = h1.nextElementSibling;
    assert.equal(after && after.id, 'jisuDbBadge', '제목 뒤 첫 요소가 DB 배지가 아니다: ' + (after && after.id));
    /* LIVE 칩은 bg-emerald-500/20 알약이었다 — 같은 모양이 헤더에 남아 있지 않다 */
    assert.equal(hdr.querySelector('.bg-emerald-500\\/20'), null, 'LIVE 알약 모양(.bg-emerald-500/20)이 남아 있다');
    /* LIVE 전용 규칙(h1 + span)은 지웠다 — 남기면 뒤따르는 #jisuDbBadge 를 유리 칩으로 덮어쓴다 */
    assert.ok(!/h1\s*\+\s*span\s*\{/.test(html), 'LIVE 전용 규칙(h1 + span)이 남아 있다 — DB 배지 색이 깨진다');
    assert.ok(!/LIVE\s*<\/span>/.test(html), 'LIVE 칩 마크업이 남아 있다');
    /* DB 배지 자체 규칙(인라인)은 그대로 */
    const db = doc.getElementById('jisuDbBadge');
    assert.ok(/display:\s*none/.test(db.getAttribute('style') || ''), 'DB 배지 기본 숨김이 바뀌었다');
    assert.equal(p.errors.length, 0, p.errors.join(' | '));
  } finally { softClose(p.w); }
});

/* ─────────────── 2. 검색창 왼쪽 여백 +20px · 오른쪽 끝선은 말풍선 끝선 그대로 ─────────────── */
test('검색창이 오른쪽에서 20px 줄고(왼쪽 +20px), 오른쪽 끝은 1920·1366·1280 모두 말풍선 끝선과 1px 안', async () => {
  const p = await loadPage({});
  try {
    const w = p.w, T = w.jisuChiefTest;
    /* CSS 의 왼쪽 여백식: clamp(95px, (100vw - 900px) * 0.09 + 87px, 135px) */
    const pad = vw => Math.min(135, Math.max(95, (vw - 900) * 0.09 + 87));
    assert.ok(Math.abs(pad(1920) - 135) < 1e-6, '1920 여백: ' + pad(1920));
    assert.ok(Math.abs(pad(1366) - 128.94) < 0.01, '1366 여백: ' + pad(1366));
    assert.ok(Math.abs(pad(1280) - 121.2) < 0.01, '1280 여백: ' + pad(1280));
    /* 격리 Chromium 실측(2026-11-29): LIVE 제거 뒤 검색창 랩 왼쪽 = 284.96~284.97,
       바뀌기 전 검색창 왼쪽·말풍선 오른쪽·시계 왼쪽 */
    const cases = [
      { vw: 1920, vh: 1080, wrapLeft: 284.97, before: 399.86, sideRight: 409.59, clockLeft: 1518.52, bubbleW: 541.25 },
      { vw: 1366, vh: 768, wrapLeft: 284.96, before: 393.8, sideRight: 304, clockLeft: 964.52, bubbleW: 436 },
      { vw: 1280, vh: 800, wrapLeft: 284.96, before: 386.05, sideRight: 304, clockLeft: 878.52, bubbleW: 436 }
    ];
    for (const c of cases) {
      const boxLeft = c.wrapLeft + pad(c.vw);
      assert.ok(Math.abs(boxLeft - (c.before + 20)) < 0.5,
        c.vw + 'px 검색창 왼쪽이 20px 만 오른쪽으로 가지 않았다: ' + boxLeft.toFixed(2) + ' (기대 ' + (c.before + 20).toFixed(2) + ')');
      const g = T.geometry({ vw: c.vw, vh: c.vh, sideRight: c.sideRight, btnTop: 80, btnBottom: 116, bubbleW: c.bubbleW, bubbleH: 404 });
      const bubbleRight = g.left + c.bubbleW;
      const fit = T.searchWidthFor({ vw: c.vw, boxLeft: boxLeft, bubbleRight: bubbleRight, clockLeft: c.clockLeft });
      assert.ok(fit, c.vw + 'px 폭 계산이 비었다');
      assert.ok(Math.abs((boxLeft + fit.width) - bubbleRight) < 0.5,
        c.vw + 'px 검색창 오른쪽 ' + (boxLeft + fit.width).toFixed(2) + ' ≠ 말풍선 ' + bubbleRight.toFixed(2));
      assert.ok(fit.aligned, c.vw + 'px 시계 때문에 끝선이 잘렸다');
      assert.ok(c.clockLeft - (boxLeft + fit.width) >= 8, c.vw + 'px 시계·로그인 칩을 침범한다');
      /* 검색창이 캐릭터(사이드바 오른쪽 − 6)보다 오른쪽에서 시작한다 */
      assert.ok(boxLeft >= c.sideRight - 6 + 15, c.vw + 'px 검색창이 캐릭터에 붙어 있다: ' + boxLeft.toFixed(2));
      /* 폭은 20px 줄었다 */
      const before = T.searchWidthFor({ vw: c.vw, boxLeft: c.before, bubbleRight: bubbleRight, clockLeft: c.clockLeft });
      assert.ok(Math.abs((before.width - fit.width) - 20) < 0.5, c.vw + 'px 폭이 20px 줄지 않았다: ' + (before.width - fit.width).toFixed(2));
    }
    assert.equal(p.errors.length, 0, p.errors.join(' | '));
  } finally { softClose(p.w); }
});

/* ─────────────── 3. 캐릭터가 제목을 가리지 않는다 (순수 함수) ─────────────── */
test('캐릭터 자리(chiefDockPos): 1920 은 그대로 걸치고, 1366·1280 은 제목 묶음과 겹치면 헤더 아래로 내린다', async () => {
  const p = await loadPage({});
  try {
    const T = p.w.jisuChiefTest;
    assert.equal(typeof T.chiefDockPos, 'function', 'chiefDockPos 가 테스트에 열려 있지 않다');
    /* 1920 실측: 사이드바 오른쪽 409.59 · 위 86 · 캐릭터 높이 105.38 · 제목 묶음 오른쪽 275 · 헤더 아래 80 */
    const d19 = T.chiefDockPos({ sideRight: 409.59, sideTop: 86, heroH: 105.38, leftGroupRight: 275, headerBottom: 80 });
    assert.equal(d19.left, 300, '1920 가로 자리: ' + d19.left);
    assert.equal(d19.top, 30, '1920 세로 자리: ' + d19.top);
    assert.equal(d19.onHeader, true, '1920 은 예전처럼 헤더에 걸쳐야 한다');
    /* 1366·1280 실측: 사이드바 오른쪽 304 · 캐릭터 높이 99 → 왼쪽 194 로 제목(끝 247)과 겹친다 */
    for (const vw of [1366, 1280]) {
      const d = T.chiefDockPos({ sideRight: 304, sideTop: 86, heroH: 99, leftGroupRight: 275, headerBottom: 80 });
      assert.equal(d.left, 194, vw + ' 가로 자리: ' + d.left);
      assert.equal(d.onHeader, false, vw + ' 에서 제목과 겹치는데 그대로 걸쳐 있다');
      assert.ok(d.top >= 80 + 2, vw + ' 캐릭터가 헤더 아래로 내려가지 않았다: top=' + d.top);
      /* 머리 끝(상자 위로 솟는 99−84=15)도 헤더 아래에 온다 */
      const heroTop = d.top - Math.max(0, 99 - 84);
      assert.ok(heroTop >= 80, vw + ' 캐릭터 머리가 아직 제목 줄에 걸린다: heroTop=' + heroTop);
      /* 사이드바를 크게 벗어나지 않는다(안쪽 위 테두리에 앉는다) */
      assert.ok(d.top + 84 <= 86 + 84 + 20, vw + ' 캐릭터가 사이드바 아래로 너무 내려갔다: ' + d.top);
    }
    /* 헤더 정보가 없으면(레이아웃 전) 예전 식 그대로 — 회귀 방지 */
    const dOld = T.chiefDockPos({ sideRight: 400, sideTop: 120, heroH: 108 });
    assert.equal(dOld.left, 400 - 104 - 6);
    assert.equal(dOld.top, Math.max(120 - 56, 108 - 76, 2));
    /* 넓은 화면에서 제목 묶음이 캐릭터보다 왼쪽이면 내리지 않는다 */
    const dWide = T.chiefDockPos({ sideRight: 409.59, sideTop: 86, heroH: 105.38, leftGroupRight: 280, headerBottom: 80 });
    assert.equal(dWide.top, 30, '넓은 화면인데 캐릭터를 내렸다: ' + dWide.top);
    assert.equal(p.errors.length, 0, p.errors.join(' | '));
  } finally { softClose(p.w); }
});

/* ─────────────── 4. 실제 배치(DOM): 1366 에서 캐릭터가 제목 줄 아래로 내려간다 ─────────────── */
test('1366 폭: 캐릭터가 제목 묶음과 겹치면 헤더 아래로 내려가고, 1920 에서는 걸친 자리 그대로다', async () => {
  const p = await loadPage({});
  try {
    const doc = p.w.document;
    const btn = doc.getElementById('jisuChiefBtn');
    const side = doc.getElementById('cmdSide');
    const hdr = doc.querySelector('body > header');
    const group = hdr.firstElementChild;
    assert.ok(hdr && group, '헤더·제목 묶음을 찾지 못했다');
    const stub = (vw, sideRect, hdrRect, groupRight) => {
      Object.defineProperty(p.w, 'innerWidth', { value: vw, configurable: true });
      side.getBoundingClientRect = rectOf(sideRect);
      hdr.getBoundingClientRect = rectOf(hdrRect);
      group.getBoundingClientRect = () => ({ x: hdrRect.left, y: hdrRect.top, left: hdrRect.left, top: hdrRect.top, right: groupRight, bottom: hdrRect.top + 56, width: groupRight - hdrRect.left, height: 56 });
      p.w.dispatchEvent(new p.w.Event('resize'));
    };
    /* 1366: 사이드바 오른쪽 304, 헤더 아래 80, 제목 묶음 오른쪽 275 → 왼쪽 194 로 겹친다 */
    stub(1366, { top: 86, left: 16, width: 288, height: 660 }, { top: 0, left: 0, width: 1366, height: 80 }, 275);
    assert.equal(btn.classList.contains('is-docked-top'), true, '데스크탑 걸침 클래스가 없다');
    assert.equal(btn.style.left, '194px', '1366 가로 자리: ' + btn.style.left);
    const top1366 = parseInt(btn.style.top, 10);
    assert.ok(top1366 >= 82, '1366 에서 캐릭터를 내리지 않았다: top=' + top1366);
    /* 캐릭터 상자(194~298)가 제목(끝 247)과 가로로 겹치므로, 머리 끝이 헤더(80) 아래여야 한다 */
    const heroH = 108; /* jsdom 은 캐릭터 이미지 높이 0 → 폴백 108 */
    assert.ok(top1366 - Math.max(0, heroH - 84) >= 80, '캐릭터 머리가 제목 줄에 남아 있다: top=' + top1366);
    /* 1920: 제목 묶음 오른쪽 275 < 캐릭터 왼쪽 300 → 예전처럼 헤더에 걸친다
       (jsdom 은 캐릭터 이미지 높이 0 → 폴백 108, 그래서 top = 108 − 76 = 32) */
    stub(1920, { top: 86, left: 16, width: 393.59, height: 978 }, { top: 0, left: 0, width: 1920, height: 80 }, 275);
    assert.equal(btn.style.left, '300px', '1920 가로 자리: ' + btn.style.left);
    assert.equal(btn.style.top, '32px', '1920 세로 자리: ' + btn.style.top);
    assert.equal(p.errors.length, 0, p.errors.join(' | '));
  } finally { softClose(p.w); }
});

/* ─────────────── 5. 데스크탑 말풍선은 상단 검색창 밑에서 열린다 ─────────────── */
/* 2026-11-29 수뽕 님: "데스크탑에서 검색창 가려지면 안된다 검색창 밑으로 나오게" */
test('데스크탑 말풍선은 검색창을 덮지 않고 그 밑(검색창 아래+10 · 헤더 아래+6 이상)에서 열린다', async () => {
  const p = await loadPage({});
  try {
    const w = p.w, T = w.jisuChiefTest, doc = w.document;
    /* 1920 실측: 검색창 아래 61.06 · 헤더 아래 80 · 캐릭터 위 30 · 사이드바 오른쪽 409.59 */
    const g19 = T.geometry({ vw: 1920, vh: 1080, sideRight: 409.59, btnTop: 30, btnBottom: 114,
      boxBottom: 61.06, headerBottom: 80, bubbleW: 541.25, bubbleH: 404 });
    assert.ok(g19.top >= 61.06 + 10, '검색창을 덮는다: top=' + g19.top);
    assert.ok(g19.top >= 80 + 6, '헤더 아래로 내려오지 않았다: top=' + g19.top);
    assert.equal(g19.top, 86, '1920 말풍선 top: ' + g19.top);
    /* 꼬리 끝은 캐릭터(위 30~114) 안쪽을 가리킨다 — 각도가 어색하지 않다 */
    assert.ok(g19.tail.y >= 86 && g19.tail.y <= 114, '꼬리가 캐릭터를 벗어난다: y=' + g19.tail.y);
    assert.ok(g19.tail.x <= 300 + 104 && g19.tail.x >= 300 - 8, '꼬리 x 가 캐릭터 밖이다: ' + g19.tail.x);
    assert.equal(g19.left, 430, '왼쪽 자리는 그대로: ' + g19.left);
    /* 1366 실측: 캐릭터 위 94(좁은 화면이라 내려앉음) → 기존 식 그대로면 90, 하한 86 */
    const g13 = T.geometry({ vw: 1366, vh: 768, sideRight: 304, btnTop: 94, btnBottom: 178,
      boxBottom: 61.06, headerBottom: 80, bubbleW: 436, bubbleH: 404 });
    assert.equal(g13.top, 90, '1366 말풍선 top: ' + g13.top);
    assert.ok(g13.top >= 71 && g13.top >= 86, '1366 에서 검색창을 덮는다: ' + g13.top);
    assert.ok(g13.top + 404 <= 768 - 12, '1366 에서 화면 아래로 넘친다');
    /* 검색창·헤더 정보가 없으면(레이아웃 전·기존 호출) 예전 식 그대로 */
    const gOld = T.geometry({ vw: 1920, vh: 1080, sideRight: 409.59, btnTop: 30, btnBottom: 114, bubbleW: 541.25, bubbleH: 404 });
    assert.equal(gOld.top, 26, '기존 식이 바뀌었다: ' + gOld.top);
    /* 모바일은 그대로 — 캐릭터 아래에서 열린다 */
    const gMob = T.geometry({ vw: 412, vh: 915, btnTop: 60, btnBottom: 130, btnCenterX: 346, bubbleW: 388, bubbleH: 430, boxBottom: 40, headerBottom: 60 });
    assert.equal(gMob.top, 158, '모바일 top 이 바뀌었다: ' + gMob.top);
    /* 실제 배치(DOM): place() 가 잰 검색창·헤더 아래 끝으로 top 을 정한다 */
    const btn = doc.getElementById('jisuChiefBtn'), side = doc.getElementById('cmdSide');
    const hdr = doc.querySelector('body > header'), box = doc.getElementById('hdrSearchBox');
    const bubble = doc.getElementById('chiefBubble');
    Object.defineProperty(w, 'innerWidth', { value: 1920, configurable: true });
    Object.defineProperty(w, 'innerHeight', { value: 1080, configurable: true });
    btn.getBoundingClientRect = rectOf({ top: 30, left: 300, width: 104, height: 84 });
    side.getBoundingClientRect = rectOf({ top: 86, left: 16, width: 393.59, height: 978 });
    hdr.getBoundingClientRect = rectOf({ top: 0, left: 0, width: 1920, height: 80 });
    box.getBoundingClientRect = rectOf({ top: 23.06, left: 419.97, width: 551.27, height: 38 });
    const placed = T.place();
    assert.equal(bubble.style.top, '86px', 'place() 가 말풍선을 검색창 밑으로 내리지 않았다: ' + bubble.style.top);
    assert.equal(bubble.style.left, '430px');
    assert.equal(placed.tail.y, 106, '꼬리 끝이 캐릭터 손 쪽이 아니다: ' + placed.tail.y);
    assert.equal(p.errors.length, 0, p.errors.join(' | '));
  } finally { softClose(p.w); }
});
