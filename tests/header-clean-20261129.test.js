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
require('./integration/late-noise');
const quietWindow = require('./integration/quiet-window');   /* 닫힌 jsdom 창의 잔여 비동기 오류만 걸러 낸다 (2026-12-02) */
const { makeFakeFirebase } = require('./integration/fakefb');

const ROOT = path.join(__dirname, '..');
const FILE = process.argv[2] && !process.argv[2].endsWith('.test.js') ? process.argv[2] : path.join(ROOT, 'JISU', 'index.html');
const html = fs.readFileSync(FILE, 'utf8');
const sleep = ms => new Promise(r => setTimeout(r, ms));

const opened = [];
function softClose(w) {
  try { w.__jisuClosed = true; } catch (_) { }
  try { quietWindow.stop(w); } catch (_) { }
  try { (w.__jisuTimers || new Set()).forEach(id => { try { w.clearTimeout(id); w.clearInterval(id); } catch (_) { } }); } catch (_) { }
  try { (w.__jisuTimers || new Set()).clear(); } catch (_) { }
}
if (typeof test.after === 'function') test.after(async () => {
  opened.forEach(softClose); await sleep(200);
  opened.forEach(w => quietWindow.stop(w)); await sleep(200); quietWindow.closeAll(); await sleep(200);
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
      quietWindow.install(w);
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

/* ─────────────── 2. 검색창은 말풍선 본체 좌·우 끝에 맞추고, 시계·로그인 칩은 침범하지 않는다 ─────────────── */
test('검색창 좌·우 끝 = 말풍선 본체 좌·우 끝 (1920·1366), 1280 은 시계 앞에서 멈춘다', async () => {
  const p = await loadPage({});
  try {
    const w = p.w, T = w.jisuChiefTest;
    /* 2026-11-29 20:53 반영: 검색창은 말풍선 본체의 왼쪽·오른쪽을 기준선으로 맞춘다
       (왼쪽 = 사이드바 오른쪽 + CB_GAP — 2026-12-05 캐릭터가 카드 안 '이월' 줄로 오면서 34).
       격리 Chromium 실측값(2026-11-30): 사이드바 오른쪽·검색창 자연 위치·시계 왼쪽·말풍선 폭. */
    const cases = [
      { vw: 1920, vh: 1080, sideRight: 409.59, boxLeft: 419.97, clockLeft: 1518.52, bubbleW: 541.25 },
      { vw: 1366, vh: 768, sideRight: 304, boxLeft: 413.9, clockLeft: 964.52, bubbleW: 436 },
      { vw: 1280, vh: 800, sideRight: 304, boxLeft: 406.16, clockLeft: 878.52, bubbleW: 436 }
    ];
    for (const c of cases) {
      const bubbleRight = T.bubbleRightFor(c.vw, c.sideRight, c.bubbleW);
      const bubbleLeft = Math.round(bubbleRight - c.bubbleW);
      assert.equal(bubbleLeft, Math.round(c.sideRight + T.bubbleGap()), c.vw + 'px 말풍선 왼쪽: ' + bubbleLeft);
      const fit = T.searchWidthFor({ vw: c.vw, boxLeft: c.boxLeft, bubbleLeft: bubbleLeft, bubbleRight: bubbleRight, clockLeft: c.clockLeft });
      assert.ok(fit, c.vw + 'px 폭 계산이 비었다');
      assert.equal(fit.left, bubbleLeft, c.vw + 'px 검색창 왼쪽: ' + fit.left);
      /* 검색창은 절대 시계·로그인 칩을 덮지 않는다 */
      assert.ok(c.clockLeft - fit.right >= 8, c.vw + 'px 시계·로그인 칩을 침범한다: ' + (c.clockLeft - fit.right).toFixed(2));
      if (bubbleRight <= c.clockLeft - 8) {
        assert.ok(Math.abs(fit.right - bubbleRight) < 0.5, c.vw + 'px 검색창 오른쪽 ' + fit.right.toFixed(2) + ' ≠ 말풍선 ' + bubbleRight.toFixed(2));
        assert.equal(fit.aligned, true, c.vw + 'px 에서 끝선이 맞지 않았다');
        assert.ok(Math.abs(fit.width - c.bubbleW) < 0.5, c.vw + 'px 검색창 폭이 말풍선 폭과 다르다: ' + fit.width);
      } else {
        /* 1280: 말풍선 오른쪽(884)이 시계(878.52)보다 오른쪽이라 검색창은 시계 앞에서 멈춘다 */
        assert.ok(Math.abs(fit.right - (c.clockLeft - 8)) < 0.5, c.vw + 'px 검색창 오른쪽 ' + fit.right.toFixed(2) + ' ≠ 시계 앞 ' + (c.clockLeft - 8));
        assert.equal(fit.aligned, false, c.vw + 'px 에서 시계를 덮는데 끝선이 맞다고 나온다');
        assert.ok(fit.width < c.bubbleW, c.vw + 'px 검색창이 시계를 덮는다: ' + fit.width);
      }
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

/* ─────────────── 4. 실제 배치(DOM): 엄지 척 상반신이 이월 줄 오른쪽 끝 위에 앉는다 ─────────────── */
test('1366·1920 폭: 캐릭터(엄지 척 상반신)가 이월 줄 오른쪽 끝 위에 앉고 제목 묶음·헤더 글씨와 겹치지 않는다', async () => {
  const p = await loadPage({});
  try {
    const doc = p.w.document;
    const btn = doc.getElementById('jisuChiefBtn');
    const side = doc.getElementById('cmdSide');
    const row = doc.getElementById('sideToolsRow');
    const hdr = doc.querySelector('body > header');
    const group = hdr.firstElementChild;
    assert.ok(hdr && group, '헤더·제목 묶음을 찾지 못했다');
    const stub = (vw, sideRect, rowRect, hdrRect, groupRight) => {
      Object.defineProperty(p.w, 'innerWidth', { value: vw, configurable: true });
      side.getBoundingClientRect = rectOf(sideRect);
      row.getBoundingClientRect = rectOf(rowRect);
      hdr.getBoundingClientRect = rectOf(hdrRect);
      group.getBoundingClientRect = () => ({ x: hdrRect.left, y: hdrRect.top, left: hdrRect.left, top: hdrRect.top, right: groupRight, bottom: hdrRect.top + 56, width: groupRight - hdrRect.left, height: 56 });
      p.w.dispatchEvent(new p.w.Event('resize'));
    };
    /* 2026-12-05 격리 Chromium 실측(1920): 사이드바 16~409.6 · 이월 줄 31~394.6(위 165.9) · 상자 110×104 */
    for (const [vw, sideRect, rowRect] of [
      [1366, { top: 86, left: 16, width: 288, height: 660 }, { top: 165.9, left: 31, width: 258, height: 35 }],
      [1920, { top: 86, left: 16, width: 393.59, height: 978 }, { top: 165.9, left: 31, width: 363.59, height: 35 }]
    ]) {
      stub(vw, sideRect, rowRect, { top: 0, left: 0, width: vw, height: 80 }, 275);
      assert.equal(btn.classList.contains('is-docked-top'), true, vw + 'px 데스크탑 걸침 클래스가 없다');
      assert.equal(btn.style.left, Math.round(rowRect.left + rowRect.width - 110) + 'px', vw + 'px 가로 자리: ' + btn.style.left);
      assert.equal(btn.style.top, Math.round(rowRect.top + 2 - 104) + 'px', vw + 'px 세로 자리: ' + btn.style.top);
      /* 머리는 카드 위로 살짝 나가도, 헤더 제목 글씨(아래 56)와는 세로로 겹치지 않는다 */
      assert.ok(parseInt(btn.style.top, 10) >= 56, vw + 'px 캐릭터 머리가 헤더 제목 줄을 덮는다: ' + btn.style.top);
      /* 상자 오른쪽 끝 = 이월 줄 오른쪽 끝 — 카드 밖으로 나가지 않는다 */
      assert.ok(Math.round(rowRect.left + rowRect.width) <= sideRect.left + sideRect.width + 1, vw + 'px 캐릭터가 카드 밖으로 나간다');
    }
    assert.equal(p.errors.length, 0, p.errors.join(' | '));
  } finally { softClose(p.w); }
});

/* ─────────────── 5. 데스크탑 말풍선은 상단 검색창 밑에서 열린다 ─────────────── */
/* 2026-11-29 수뽕 님: "데스크탑에서 검색창 가려지면 안된다 검색창 밑으로 나오게" */
test('데스크탑 말풍선은 검색창을 덮지 않고 그 밑(검색창 아래+10 · 헤더 아래+6 이상)에서 열린다', async () => {
  const p = await loadPage({});
  try {
    const w = p.w, T = w.jisuChiefTest, doc = w.document;
    /* 1920 실측: 검색창 아래 61.06 · 헤더 아래 80 · 캐릭터(엄지 척 상반신) 64~168 · 사이드바 오른쪽 409.59 */
    const g19 = T.geometry({ vw: 1920, vh: 1080, sideRight: 409.59, btnTop: 64, btnBottom: 168,
      boxBottom: 61.06, headerBottom: 80, bubbleW: 541.25, bubbleH: 404 });
    assert.ok(g19.top >= 61.06 + 10, '검색창을 덮는다: top=' + g19.top);
    assert.ok(g19.top >= 80 + 6, '헤더 아래로 내려오지 않았다: top=' + g19.top);
    assert.equal(g19.top, 86, '1920 말풍선 top: ' + g19.top);
    /* 꼬리 끝은 캐릭터(위 64~168) 안쪽을 가리킨다 — 각도가 어색하지 않다 */
    assert.ok(g19.tail.y >= 64 && g19.tail.y <= 168, '꼬리가 캐릭터를 벗어난다: y=' + g19.tail.y);
    /* 캐릭터 상자 = 이월 줄 오른쪽 끝 − 110px (1920 실측 284.6~394.6) — 꼬리 끝이 그 오른쪽 곁을 가리킨다 */
    const charRight = 394.59, charLeft = charRight - 110;
    assert.ok(g19.tail.x >= charLeft && g19.tail.x <= charRight + 40, '꼬리 x 가 캐릭터 밖이다: ' + g19.tail.x);
    assert.equal(g19.left, 444, '왼쪽 자리(사이드바 오른쪽 + CB_GAP 34): ' + g19.left);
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
    btn.getBoundingClientRect = rectOf({ top: 64, left: 284.59, width: 110, height: 104 });
    side.getBoundingClientRect = rectOf({ top: 86, left: 16, width: 393.59, height: 978 });
    hdr.getBoundingClientRect = rectOf({ top: 0, left: 0, width: 1920, height: 80 });
    box.getBoundingClientRect = rectOf({ top: 23.06, left: 419.97, width: 551.27, height: 38 });
    const placed = T.place();
    assert.equal(bubble.style.top, '86px', 'place() 가 말풍선을 검색창 밑으로 내리지 않았다: ' + bubble.style.top);
    assert.equal(bubble.style.left, '444px', '말풍선 왼쪽(사이드바 오른쪽 + 34): ' + bubble.style.left);
    assert.equal(placed.tail.y, 106, '꼬리 끝이 캐릭터 손 쪽이 아니다: ' + placed.tail.y);
    assert.equal(p.errors.length, 0, p.errors.join(' | '));
  } finally { softClose(p.w); }
});
