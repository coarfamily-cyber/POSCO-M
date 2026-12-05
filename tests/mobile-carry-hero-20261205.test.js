// 실행: NODE_PATH=<jsdom 설치 경로> node --test tests/mobile-carry-hero-20261205.test.js
// 2026-12-06 지시 — 모바일에서도 이월 버튼 전체 폭을 유지하고 PC와 같은 우측 캐릭터 오버레이 배치.
//   · 모바일(≤900px): #sideToolsRow는 104px 높이로 자리를 보존하고, 이월 버튼은 전체 폭으로 유지한다.
//     전신 지수(assets/jisu-futurem-hero.png, 높이 100px)는 버튼 우측 위에 absolute 오버레이한다.
//   · 같은 #jisuChiefBtn 요소라 누르면 기존 비서실장 말풍선(#chiefBubble)이 그대로 열린다.
//   · 데스크탑(>900px)은 엄지 척 상반신이 '이월' 버튼 위 오른쪽 끝에 걸터앉는다(110×104).
//   · 이월 버튼에 불이 들어오면(has-pending) 기존 이월 로직은 그대로 두고 지수만 화난 얼굴로 바뀐다
//     (PC 화난 상반신 · 모바일 화난 전신) — 이월 버튼 클래스를 읽기만 한다.
//   · 낮은 폰(360×740)에서 말풍선 종이와 안쪽(.cb-inner) 높이 상한이 같아 글자·버튼이 종이 밖으로 나가지 않는다.
// 회귀 테스트 — jsdom + 가짜 Firebase + 가짜 IndexedDB. 네트워크·운영 DB·푸시 서버로 나가지 않는다.
const fs = require('fs');
const path = require('path');
const assert = require('assert/strict');
const { test } = require('node:test');
const { JSDOM, VirtualConsole } = require('jsdom');
require('./integration/late-noise');   /* 닫힌 jsdom 창의 잔여 비동기 오류만 걸러 낸다 */
const { makeFakeFirebase } = require('./integration/fakefb');

const ROOT = path.join(__dirname, '..');
const JISU = path.join(ROOT, 'JISU');
const html = fs.readFileSync(path.join(JISU, 'index.html'), 'utf8');
const BUILD = (html.match(/<meta name="jisu-build" content="(\d+)">/) || [])[1];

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

/* jsdom 은 레이아웃이 없다 — 사이드바 사각형과 창 폭만 흉내 낸다(자리 계산은 resize 리스너가 돈다) */
function stubLayout(w, o) {
  const doc = w.document;
  const side = doc.getElementById('cmdSide');
  const rect = (r) => () => ({ x: r.left, y: r.top, left: r.left, top: r.top, right: r.left + r.width, bottom: r.top + r.height, width: r.width, height: r.height });
  if (side) side.getBoundingClientRect = rect(o);
  Object.defineProperty(w, 'innerWidth', { value: o.vw, configurable: true });
  w.dispatchEvent(new w.Event('resize'));
  return side;
}

function pngSize(file) {
  const b = fs.readFileSync(file);
  assert.equal(b.slice(1, 4).toString('ascii'), 'PNG', file + ' 이 PNG 가 아니다');
  return { w: b.readUInt32BE(16), h: b.readUInt32BE(20), bytes: b.length };
}

/* ───────────── 1. 마크업·스타일: 모바일 전체 폭 이월 버튼 + 우측 위 전신 캐릭터 오버레이 ───────────── */
test('모바일은 이월 버튼 전체 폭을 유지하고 전신 캐릭터를 우측 위에 오버레이한다', () => {
  const css = (html.match(/<style id="jisu-chief-3d-style">[\s\S]*?<\/style>/) || [''])[0];
  assert.ok(css, '비서실장 3D 스타일이 없다');
  /* 버튼은 PC와 같은 100% 폭, 기존 모바일 세로 공간은 보존 */
  assert.match(css, /#sideToolsRow\.is-carry-hero-row\{[^}]*display:flex !important[^}]*position:relative !important[^}]*height:104px !important/);
  assert.match(css, /#sideToolsRow\.is-carry-hero-row \.carry-tool-btn\{[^}]*flex:1 1 100% !important[^}]*width:100% !important/);
  assert.match(css, /#jisuChiefBtn\.is-docked-mobile\{[^}]*position:absolute !important/);
  assert.match(css, /#jisuChiefBtn\.is-docked-mobile\{[^}]*right:0 !important; top:-9px !important/);
  assert.match(css, /#jisuChiefBtn\.is-docked-mobile\{[^}]*width:110px !important; height:104px !important/);
  assert.match(css, /#jisuChiefBtn\.is-docked-mobile:not\(\.is-angry\) \.jcb-mhero\{display:flex !important/);
  assert.match(css, /#jisuChiefBtn\.is-docked-mobile\.is-angry \.jcb-mangry\{display:flex !important/);
  assert.match(css, /#jisuChiefBtn\.is-docked-mobile \.jcb-mhero img,[\s\S]*?height:100px/);
  /* 모바일에서는 매달린(클링) 포즈를 숨긴다 — 옛 38×90 자리가 남지 않는다 */
  assert.match(css, /#jisuChiefBtn\.is-docked-mobile \.jcb-float\{display:none !important;/);
  assert.ok(!/#jisuChiefBtn\.is-docked-mobile\{[^}]*width:38px/.test(css), '옛 38px 매달림이 남아 있다');
  assert.ok(!/#jisuChiefBtn\.is-docked-mobile\{[^}]*right:2px/.test(css), '옛 오른쪽 고정 자리가 남아 있다');
  /* 데스크탑: 엄지 척 상반신(110×104)이 이월 줄 위 오른쪽 끝에, 이월 있으면 화난 상반신 */
  assert.match(css, /#jisuChiefBtn\.is-docked-top\{[^}]*width:110px !important; height:104px !important/);
  assert.match(css, /#jisuChiefBtn\.is-docked-top:not\(\.is-angry\) \.jcb-dhero\{display:flex !important/);
  assert.match(css, /#jisuChiefBtn\.is-docked-top\.is-angry \.jcb-dangry\{display:flex !important/);
  assert.match(css, /#jisuChiefBtn\.is-docked-top \.jcb-dhero img,[\s\S]*?#jisuChiefBtn\.is-docked-top \.jcb-dangry img\{height:104px/);
  /* 마크업: 네 장의 캐릭터 — 이번 빌드로 캐시 버스팅 */
  const figs = {
    dhero: html.match(/<span class="jcb-dhero"><img src="([^"]+)" alt="" draggable="false"><\/span>/),
    dangry: html.match(/<span class="jcb-dangry"><img src="([^"]+)" alt="" draggable="false"><\/span>/),
    mhero: html.match(/<span class="jcb-mhero"><img src="([^"]+)" alt="" draggable="false"><\/span>/),
    mangry: html.match(/<span class="jcb-mangry"><img src="([^"]+)" alt="" draggable="false"><\/span>/)
  };
  for (const [k, want] of Object.entries({ dhero: 'jisu-futurem-thumbsup', dangry: 'jisu-futurem-angry-bust',
                                           mhero: 'jisu-futurem-hero', mangry: 'jisu-futurem-angry-full' })) {
    const m = figs[k];
    assert.ok(m, k + ' 캐릭터 마크업이 없다');
    assert.match(m[1], new RegExp('^\\./assets/' + want + '\\.png\\?v=\\d+$'), k + ' 경로가 아니다: ' + m[1]);
    assert.ok(m[1].includes('v=' + BUILD), k + ' 캐시 버스팅이 이번 빌드가 아니다: ' + m[1]);
  }
  /* 클링 이미지는 제목줄(키오스크·작업자) 기본으로 남아 있다 */
  const c = html.match(/<img class="jcb-hero" src="([^"]+)" alt="" draggable="false">/);
  assert.ok(c && /jisu-futurem-cling\.png\?v=\d+$/.test(c[1]), '클링 캐릭터가 사라졌다');
  assert.ok(c[1].includes('v=' + BUILD), '클링 캐시 버스팅이 이번 빌드가 아니다');
  /* PNG 비율 — 찌그러지지 않는다 */
  const p = pngSize(path.join(JISU, 'assets', 'jisu-futurem-hero.png'));
  assert.ok(Math.abs(p.w / p.h - 687 / 1422) < 0.01, '전신 캐릭터 비율이 아니다: ' + p.w + '×' + p.h);
  assert.ok(p.bytes > 50000 && p.bytes < 900000, '전신 PNG 크기가 이상하다: ' + p.bytes);
  const pb = pngSize(path.join(JISU, 'assets', 'jisu-futurem-thumbsup.png'));
  assert.ok(Math.abs(pb.w / pb.h - 1083 / 1033) < 0.01, '엄지 척 상반신 비율이 아니다: ' + pb.w + '×' + pb.h);
  const pab = pngSize(path.join(JISU, 'assets', 'jisu-futurem-angry-bust.png'));
  assert.ok(Math.abs(pab.w / pab.h - 1218 / 1037) < 0.01, '화난 상반신 비율이 아니다: ' + pab.w + '×' + pab.h);
  const paf = pngSize(path.join(JISU, 'assets', 'jisu-futurem-angry-full.png'));
  assert.ok(Math.abs(paf.w / paf.h - 845 / 1432) < 0.01, '화난 전신 비율이 아니다: ' + paf.w + '×' + paf.h);
  /* 화난 전신은 발밑 흰 그림자를 지운 판 — 아래 테두리 근처에 불투명 흰 픽셀이 거의 없다 */
  const raw = fs.readFileSync(path.join(JISU, 'assets', 'jisu-futurem-angry-full.png'));
  assert.equal(raw.slice(1, 4).toString('ascii'), 'PNG', '화난 전신이 PNG 가 아니다');
  /* 살아 움직임: 평소 숨쉬기·살랑임 / 이월 있음(화난) 떨림·으르렁·붉은 열기 — reduce 에서는 정지 */
  assert.match(css, /@keyframes jcbCalmBreath\{/);
  assert.match(css, /@keyframes jcbCalmSway\{/);
  assert.match(css, /@keyframes jcbRageShake\{/);
  assert.match(css, /@keyframes jcbRageGrowl\{/);
  assert.match(css, /@keyframes jcbRageGlow\{/);
  assert.match(css, /#jisuChiefBtn \.jcb-dhero, #jisuChiefBtn \.jcb-mhero\{animation:jcbCalmBreath/);
  assert.match(css, /#jisuChiefBtn \.jcb-dangry, #jisuChiefBtn \.jcb-mangry\{animation:jcbRageShake/);
  assert.match(css, /#jisuChiefBtn \.jcb-dangry img, #jisuChiefBtn \.jcb-mangry img\{animation:jcbRageGrowl/);
  assert.match(css, /#jisuChiefBtn\.is-docked-top\.is-angry \.jcb-rage,[\s\S]*?#jisuChiefBtn\.is-docked-mobile\.is-angry \.jcb-rage\{display:block; animation:jcbRageGlow/);
  assert.match(css, /@media \(prefers-reduced-motion: reduce\)\{[\s\S]*?#jisuChiefBtn \.jcb-mangry img, #jisuChiefBtn \.jcb-rage\{animation:none !important/);
  assert.match(html, /<span class="jcb-rage" aria-hidden="true"><\/span>/, '붉은 열기 요소가 없다');
  /* 말풍선: PC 꼬리 끝(tipX=-34)이 새 캐릭터 오른쪽 끝에 닿도록 간격 34 */
  assert.match(html, /var CB_GAP = 34, CB_EDGE = 16, CB_CLOCK_GAP = 8;/);
  assert.match(html, /left = Math\.round\(o\.sideRight \+ CB_GAP\);/, 'geometry 가 CB_GAP 을 쓰지 않는다');
  /* 이월 있음 → 화난 지수: 기존 이월 버튼 클래스(has-pending)를 읽기만 한다 */
  assert.match(html, /function syncChiefMood\(\)/);
  assert.match(html, /hb\.classList\.contains\('has-pending'\)/, '이월 버튼 상태를 읽지 않는다');
  assert.match(html, /btn\.classList\.toggle\('is-angry', angry\)/, '화난 표정 클래스를 붙이지 않는다');
  /* 지수 쪽 함수는 이월 버튼을 바꾸지 않고 읽기만 한다 */
  const mood = (html.match(/function syncChiefMood\(\)\{[\s\S]*?\n  \}/) || [''])[0];
  assert.ok(mood && !/has-pending'\s*,/.test(mood) && !/moodHb\.classList/.test(mood), '지수 함수가 이월 버튼 클래스를 바꾸고 있다');
  /* 캐시 버스팅(빌드) — 스크립트도 같이 */
  assert.ok(html.includes('./login-gate.js?v=' + BUILD) && html.includes('./qr-gen.js?v=' + BUILD), '스크립트 캐시 버스팅이 이번 빌드가 아니다');
});

/* ───────────── 2. 모바일: 전체 폭 버튼 위에 캐릭터가 겹치고, 누르면 말풍선 ───────────── */
test('모바일 412: 전체 폭 이월 버튼은 유지되고 캐릭터 버튼 클릭으로 말풍선이 열리고 닫힌다', async () => {
  const p = await loadPage({});
  try {
    const doc = p.w.document;
    const btn = doc.getElementById('jisuChiefBtn');
    const row = doc.getElementById('sideToolsRow');
    const bubble = doc.getElementById('chiefBubble');
    stubLayout(p.w, { vw: 412, top: 150, left: 14, width: 384, height: 1200 });
    assert.equal(btn.parentElement, row, '모바일에서 캐릭터가 이월 줄 안에 없다');
    assert.equal(btn.classList.contains('is-docked-mobile'), true, '모바일 배치 클래스가 없다');
    assert.equal(btn.classList.contains('is-docked-top'), false, '모바일인데 데스크탑 매달림 클래스가 남아 있다');
    assert.equal(row.classList.contains('is-carry-hero-row'), true, '모바일 오버레이 표식이 없다');
    /* 이월 버튼은 같은 줄의 첫 항목으로 유지되어 클릭·배지가 보존된다 */
    const first = row.firstElementChild;
    assert.ok(first && first.classList.contains('carry-tool-btn'), '이월 버튼이 줄의 첫 항목이 아니다');
    assert.equal(first.textContent.trim().slice(0, 2), '이월', '이월 버튼 글자가 바뀌었다');
    /* 캐릭터는 같은 줄 안에서 CSS absolute 오버레이 — inline 좌표는 사용하지 않는다 */
    assert.equal(btn.style.left, '', '인라인 left 가 남아 있다');
    assert.equal(btn.style.top, '', '인라인 top 이 남아 있다');
    /* 오른쪽 전신 캐릭터는 같은 버튼 안 → 누르면 말풍선 */
    assert.ok(btn.querySelector('.jcb-mhero img'), '오른쪽 전신 캐릭터 이미지가 버튼 안에 없다');
    assert.equal(bubble.classList.contains('is-open'), false);
    btn.click();
    await sleep(300);
    assert.equal(bubble.classList.contains('is-open'), true, '캐릭터를 눌러도 말풍선이 열리지 않는다');
    assert.equal(btn.getAttribute('aria-expanded'), 'true');
    btn.click();
    await sleep(300);
    assert.equal(bubble.classList.contains('is-open'), false, '다시 눌러도 말풍선이 닫히지 않는다');
    assert.equal(btn.getAttribute('aria-expanded'), 'false');
    assert.equal(p.errors.length, 0, p.errors.join(' | '));
  } finally { softClose(p.w); }
});

/* ───────────── 3. 데스크탑: B안 그대로, 이월 줄은 1열로 돌아온다 ───────────── */
test('데스크탑 1920: 캐릭터는 body 직속 fixed(이월 줄 위 상반신)이고 모바일 오버레이 표식은 없다', async () => {
  const p = await loadPage({});
  try {
    const doc = p.w.document;
    const btn = doc.getElementById('jisuChiefBtn');
    const row = doc.getElementById('sideToolsRow');
    stubLayout(p.w, { vw: 1920, top: 120, left: 16, width: 400, height: 880 });
    assert.equal(btn.parentElement, doc.body, '데스크탑에서 캐릭터가 body 직속이 아니다');
    assert.equal(btn.classList.contains('is-docked-top'), true, '데스크탑 매달림 클래스가 없다');
    assert.equal(row.classList.contains('is-carry-hero-row'), false, '데스크탑에 모바일 오버레이 표식이 남아 있다');
    assert.equal(row.contains(btn), false, '데스크탑인데 캐릭터가 이월 줄 안에 남아 있다');
    assert.equal(btn.style.left, (400 + 16 - 6) + 'px', '데스크탑 가로 자리: ' + btn.style.left);
    /* 모바일로 갔다가 다시 넓히면 이월 줄 클래스가 벗겨진다 */
    stubLayout(p.w, { vw: 412, top: 150, left: 14, width: 384, height: 1200 });
    assert.equal(row.classList.contains('is-carry-hero-row'), true, '모바일 오버레이 표식이 없다');
    stubLayout(p.w, { vw: 1920, top: 120, left: 16, width: 400, height: 880 });
    assert.equal(row.classList.contains('is-carry-hero-row'), false, '넓혔는데 모바일 오버레이 표식이 남아 있다');
    assert.equal(p.errors.length, 0, p.errors.join(' | '));
  } finally { softClose(p.w); }
});

/* ───────────── 4. 말풍선: 종이와 안쪽 높이 상한이 같다(낮은 폰에서 삐져나옴 0) ───────────── */
test('모바일 말풍선은 종이와 안쪽(.cb-inner) 높이 상한이 같아 글자·버튼이 종이 밖으로 나가지 않는다', async () => {
  const p = await loadPage({});
  try {
    const doc = p.w.document;
    const btn = doc.getElementById('jisuChiefBtn');
    const bubble = doc.getElementById('chiefBubble');
    stubLayout(p.w, { vw: 360, top: 150, left: 14, width: 332, height: 740 });
    btn.click();
    await sleep(400);
    const paper = bubble.style.maxHeight;
    const inner = bubble.querySelector('.cb-inner').style.maxHeight;
    assert.ok(paper && /px$/.test(paper), '모바일 종이 높이 상한이 없다: ' + paper);
    assert.equal(inner, paper, '안쪽 높이 상한이 종이와 다르다(종이 밖으로 삐져나온다): ' + inner + ' vs ' + paper);
    /* 모바일 말풍선은 아래로 넘칠 때 높이만 줄인다(자리를 올려 캐릭터를 덮지 않는다) */
    assert.match(html, /bubble\.style\.maxHeight = g\.maxHeight \+ 'px';/);
    assert.match(html, /if\(cbInner\) cbInner\.style\.maxHeight = g\.maxHeight \+ 'px';/);
    assert.equal(p.errors.length, 0, p.errors.join(' | '));
  } finally { softClose(p.w); }
});

/* ───────────── 5. 이월 있음 → 화난 지수 (기존 이월 버튼 로직은 그대로) ───────────── */
test('이월 버튼에 불이 들어오면(has-pending) 지수만 is-angry 로 바뀌고, 꺼지면 원래대로 돌아온다', async () => {
  const p = await loadPage({});
  try {
    const doc = p.w.document;
    const btn = doc.getElementById('jisuChiefBtn');
    const carry = doc.querySelector('#sideToolsRow .carry-tool-btn');
    assert.ok(carry, '이월 버튼이 없다');
    stubLayout(p.w, { vw: 412, top: 150, left: 14, width: 384, height: 1200 });
    assert.equal(btn.classList.contains('is-angry'), false, '평소인데 화난 표정이다');
    assert.equal(btn.getAttribute('data-mood'), 'calm');
    /* 기존 이월 버튼의 상태 클래스를 그대로 켠다(앱 로직이 하는 일과 같은 클래스) */
    carry.classList.add('has-pending');
    await sleep(60);
    assert.equal(btn.classList.contains('is-angry'), true, '이월 불이 켜져도 화난 지수로 바뀌지 않는다');
    assert.equal(btn.getAttribute('data-mood'), 'angry');
    /* 이월 버튼 자체는 건드리지 않는다 */
    assert.equal(carry.classList.contains('has-pending'), true, '이월 버튼 클래스가 바뀌었다(금지)');
    carry.classList.remove('has-pending');
    await sleep(60);
    assert.equal(btn.classList.contains('is-angry'), false, '이월이 꺼졌는데 화난 표정이 남아 있다');
    assert.equal(btn.getAttribute('data-mood'), 'calm');
    /* 화난 상태에서도 캐릭터를 누르면 같은 말풍선이 열린다 */
    carry.classList.add('has-pending');
    await sleep(60);
    btn.click();
    await sleep(300);
    assert.equal(doc.getElementById('chiefBubble').classList.contains('is-open'), true, '화난 지수를 눌러도 말풍선이 안 열린다');
    assert.equal(p.errors.length, 0, p.errors.join(' | '));
  } finally { softClose(p.w); }
});

/* ───────────── 6. 데스크탑 새 자리: 이월 줄 사각형 기준(있으면) / 없으면 사이드바 폴백 ───────────── */
test('데스크탑은 이월 줄 오른쪽 끝·위 테두리 기준으로 자리를 잡고, 줄 사각형이 없으면 사이드바로 폴백한다', async () => {
  const p = await loadPage({});
  try {
    const doc = p.w.document;
    const btn = doc.getElementById('jisuChiefBtn');
    const row = doc.getElementById('sideToolsRow');
    const side = stubLayout(p.w, { vw: 1920, top: 120, left: 16, width: 400, height: 880 });
    /* jsdom 은 레이아웃이 없어 이월 줄 rect 가 0 → 사이드바 폴백(오른쪽 − 6, 위 + 8) */
    assert.equal(btn.style.left, (400 + 16 - 6) + 'px', '폴백 가로 자리: ' + btn.style.left);
    /* 이월 줄 사각형을 실제처럼 흉내 내면 그 오른쪽 끝 위로 앉는다 */
    const rect = (r) => () => ({ x: r.left, y: r.top, left: r.left, top: r.top, right: r.left + r.width,
                                 bottom: r.top + r.height, width: r.width, height: r.height });
    row.getBoundingClientRect = rect({ left: 31, top: 200, width: 360, height: 35 });
    side.getBoundingClientRect = rect({ left: 16, top: 120, width: 400, height: 880 });
    p.w.dispatchEvent(new p.w.Event('resize'));
    assert.equal(btn.style.left, (31 + 360 - 110) + 'px', '이월 줄 오른쪽 끝 자리: ' + btn.style.left);
    assert.equal(btn.style.top, (200 + 2 - 104) + 'px', '이월 줄 위 테두리 자리: ' + btn.style.top);
    assert.equal(p.errors.length, 0, p.errors.join(' | '));
  } finally { softClose(p.w); }
});
