// 실행: node --test tests/zone-close-x-20261212.test.js
// 2026-12-12 수뽕 님 지시 — 지도 구역 창(.expand-card) 14곳 헤더 오른쪽 위에 X 닫기 버튼이 없다.
//   생산A~H · 환경 · 출고 · 입고 · 포장 2동 · 포장 3동 · 피치 = 14개 .enscape-header 모두에
//   .enscape-close-x 를 두고, 클릭하면 기존 '지도 배경 클릭 닫기'와 같은 상태 정리를 한다.
//   · 작업자 전용 화면(?zone= / html.worker-zone-only)은 창이 상시 열려 있어야 하므로 X 를 숨긴다.
//   · 헤더의 아이콘(.enscape-logo-badge)·제목(.enscape-title)·아래 요소 배치는 그대로 둔다.
// CSS/JS 텍스트 + 격리 DOM 동작만 본다(네트워크·Firebase·푸시 무접촉).
const fs = require('fs');
const path = require('path');
const assert = require('assert/strict');
const { test } = require('node:test');
const { JSDOM } = require('jsdom');

const FILE = process.argv[2] && !process.argv[2].endsWith('.test.js') ? process.argv[2] : path.join(__dirname, '..', 'JISU', 'index.html');
const html = fs.readFileSync(FILE, 'utf8');

const pick = (tag) => {
  const i = html.indexOf(tag);
  if (i < 0) return '';
  const close = tag.startsWith('<style') ? '</style>' : '</script>';
  const j = html.indexOf(close, i);
  return html.slice(i + tag.length, j);
};
const CSS = pick('<style id="zone-close-x-css">');
const JS = pick('<script id="zone-close-x-js">');
const MOBILE_CLOSE_JS = html.slice(html.indexOf("document.querySelectorAll('.expand-card .enscape-header').forEach(h => {") - 80,
  html.indexOf("document.querySelectorAll('.expand-card .enscape-header').forEach(h => {") + 900);

const ZONE_TITLES = ['PRODUCTION A', 'PRODUCTION B', 'PRODUCTION C', 'PRODUCTION D', 'PRODUCTION E', 'PRODUCTION F',
  'PRODUCTION G', 'PRODUCTION H', 'ENVIRONMENT', 'OUTBOUND', 'INBOUND', 'PACKAGING · 2', 'PACKAGING · 3', 'PITCH'];

/* ── ① 14개 헤더 모두에 X 버튼 ─────────────────────────────────────────── */
test('① 14개 구역 헤더 모두에 X 닫기 버튼(.enscape-close-x)이 한 개씩 있다', () => {
  const dom = new JSDOM('<!doctype html><html><body>' + html.slice(html.indexOf('<body'), html.indexOf('</body>')) + '</body></html>');
  const doc = dom.window.document;
  const headers = [...doc.querySelectorAll('.expand-card .enscape-header')];
  assert.equal(headers.length, 14, '.enscape-header 가 14개가 아니다: ' + headers.length);
  headers.forEach((h, i) => {
    const btns = h.querySelectorAll('.enscape-close-x');
    assert.equal(btns.length, 1, '헤더 #' + i + ' 의 X 버튼 개수가 1개가 아니다: ' + btns.length);
    const b = btns[0];
    assert.equal(b.tagName, 'BUTTON', '버튼이 아니다');
    assert.equal(b.getAttribute('type'), 'button', 'type=button 이 아니다');
    assert.equal(b.getAttribute('aria-label'), '창 닫기', 'aria-label 이 다르다');
    assert.equal(b.getAttribute('title'), '창 닫기', 'title 이 다르다');
    assert.equal(b.textContent.trim(), '✕', '아이콘이 ✕ 가 아니다: ' + b.textContent);
    /* X 는 헤더의 마지막 자식(오른쪽 끝)이어야 한다 */
    assert.equal(h.lastElementChild, b, '헤더 #' + i + ' 에서 X 가 마지막(오른쪽 끝) 요소가 아니다');
    /* 아이콘·제목 자리는 그대로 */
    assert.ok(h.querySelector('.enscape-logo-badge'), '로고 자리가 사라졌다');
    assert.ok(h.querySelector('.enscape-title'), '제목이 사라졌다');
  });
  /* 14구역 이름이 모두 남아 있다 */
  const titles = [...doc.querySelectorAll('.enscape-title')].map(t => t.textContent.trim());
  ZONE_TITLES.forEach(t => assert.ok(titles.includes(t), '구역 제목이 사라졌다: ' + t));
  /* 정적 마크업에 정확히 14개(주입 스크립트가 만드는 사본 제외) */
  assert.equal((html.match(/class="enscape-close-x"/g) || []).length, 14, '정적 마크업의 X 버튼이 14개가 아니다');
});

/* ── ② CSS ─────────────────────────────────────────────────────────────── */
test('② CSS — 32×32 터치 영역 · 반투명 유리 · 진한 슬레이트 ✕ · hover/active 피드백', () => {
  assert.ok(CSS.length > 500, 'zone-close-x-css 가 없거나 너무 짧다: ' + CSS.length);
  assert.equal(html.split('<style id="zone-close-x-css">').length - 1, 1, 'zone-close-x-css 가 중복 주입됐다');
  assert.match(CSS, /width: 32px !important/, '너비 32px 규칙이 없다');
  assert.match(CSS, /height: 32px !important/, '높이 32px 규칙이 없다');
  assert.match(CSS, /min-width: 32px !important/, '최소 너비 32px 규칙이 없다');
  assert.match(CSS, /min-height: 32px !important/, '최소 높이 32px 규칙이 없다');
  assert.match(CSS, /border-radius: 11px !important/, '둥근 모서리 규칙이 없다');
  assert.match(CSS, /linear-gradient\(180deg, rgba\(255, 255, 255, \.86\)/, '반투명 유리 배경이 없다');
  assert.match(CSS, /color: #1e293b !important/, '진한 슬레이트 ✕ 색이 없다');
  assert.match(CSS, /margin: 0 0 0 auto !important/, '오른쪽 끝 정렬(margin-left:auto) 규칙이 없다');
  assert.match(CSS, /\.enscape-close-x:hover\{/, 'hover 피드백이 없다');
  assert.match(CSS, /\.enscape-close-x:active\{/, 'active 피드백이 없다');
  assert.match(CSS, /scale: 1 !important;/, '앱 전체 버튼 hover 확대를 막는 규칙이 없다');
  assert.match(CSS, /z-index: 5/, 'z-index 가 없다');
});

test('③ CSS — 작업자 전용 화면(html/body.worker-zone-only)에서는 X 를 숨긴다', () => {
  assert.match(CSS, /html\.worker-zone-only[^{]*\.enscape-close-x[^{]*\{[^}]*display: none !important/,
    'html.worker-zone-only 숨김 규칙이 없다');
  assert.match(CSS, /body\.worker-zone-only[^{]*\.enscape-close-x/, 'body.worker-zone-only 숨김 규칙이 없다');
  /* ?zone= 은 html.worker-zone-only 를 붙인다(작업자 화면 잠금) */
  assert.match(html, /document\.documentElement\.classList\.add\('worker-zone-only'\)/, '?zone= 작업자 화면 잠금이 바뀌었다');
});

/* ── ④ JS ──────────────────────────────────────────────────────────────── */
test('④ JS — stopPropagation + 기존 닫기 상태 정리(열린 창·생산/창고 선택·chevron)', () => {
  assert.ok(JS.length > 400, 'zone-close-x-js 가 없거나 너무 짧다: ' + JS.length);
  assert.equal(html.split('<script id="zone-close-x-js">').length - 1, 1, 'zone-close-x-js 가 중복 주입됐다');
  assert.match(JS, /e\.stopPropagation\(\)/, 'stopPropagation 이 없다');
  assert.match(JS, /e\.preventDefault\(\)/, 'preventDefault 가 없다');
  assert.match(JS, /closest\('\.enscape-close-x'\)/, 'X 버튼 판별이 없다');
  assert.match(JS, /querySelectorAll\('\.hotspot-wrapper\.is-open'\)/, '열린 구역 창을 찾지 않는다');
  assert.match(JS, /classList\.remove\('is-open'\)/, 'is-open 을 닫지 않는다');
  assert.match(JS, /\[data-production-btn\],\[data-warehouse-btn\]/, '생산/창고 선택 해제 대상이 없다');
  assert.match(JS, /aria-pressed', 'false'/, 'aria-pressed 되돌리기가 없다');
  assert.match(JS, /\.chevron'\)\.forEach\(c => \{ c\.style\.transform = 'rotate\(0deg\)'/, 'chevron 되돌리기가 없다');
  assert.match(JS, /worker-zone-only/, '작업자 화면 가드가 없다');
  /* 기존 지도 배경 클릭 닫기와 같은 셋업을 쓴다 */
  assert.match(html, /Click anywhere outside an open card \(map background, empty page area\) to close it/, '기존 배경 클릭 닫기 로직이 사라졌다');
});

test('⑤ 옛 숨은 ✕(.mobile-card-close) 주입은 X 가 있는 헤더에서 건너뛴다', () => {
  assert.match(MOBILE_CLOSE_JS, /if\(h\.querySelector\('\.enscape-close-x'\)\) return;/, '옛 숨은 ✕ 주입 가드가 없다');
});

/* ── ⑥ 격리 DOM 동작 ───────────────────────────────────────────────────── */
function boot({ worker = false } = {}) {
  const body = `
    <div class="map-stage" id="mapStage">
      <div class="hotspot-wrapper is-open" id="hotspot-outbound">
        <button type="button" class="hotspot-pill" data-toggle-zone="outbound"><span>출고</span></button>
        <div class="expand-card p-3.5">
          <div class="enscape-header">
            <div class="enscape-logo-badge">A</div>
            <div class="enscape-title-group min-w-0 flex-1"><h3 class="enscape-title">OUTBOUND</h3></div>
            <button type="button" class="enscape-close-x" aria-label="창 닫기" title="창 닫기">✕</button>
          </div>
          <div class="cmd-slot"></div>
        </div>
      </div>
      <div class="hotspot-wrapper is-open" id="hotspot-inbound">
        <button type="button" class="hotspot-pill" data-toggle-zone="inbound"><span>입고</span></button>
        <div class="expand-card p-3.5">
          <div class="enscape-header">
            <div class="enscape-logo-badge">B</div>
            <div class="enscape-title-group min-w-0 flex-1"><h3 class="enscape-title">INBOUND</h3></div>
            <button type="button" class="enscape-close-x" aria-label="창 닫기" title="창 닫기">✕</button>
          </div>
        </div>
      </div>
      <button type="button" class="chevron" data-production-btn="A" aria-pressed="true"></button>
    </div>`;
  const cls = worker ? ' class="worker-zone-only"' : '';
  const dom = new JSDOM('<!doctype html><html' + cls + '><head></head><body>' + body +
    '<script>' + JS + '</scr' + 'ipt></body></html>', { runScripts: 'dangerously' });
  return dom;
}

test('⑥ X 클릭 → 열린 구역 창이 모두 닫히고, 생산/창고 선택·chevron 이 되돌아간다', () => {
  const dom = boot();
  const { document, MouseEvent } = dom.window;
  const btn = document.querySelector('#hotspot-outbound .enscape-close-x');
  const card = document.querySelector('#hotspot-outbound .expand-cell, #hotspot-outbound .expand-card');
  let cardSawClick = 0;
  card.addEventListener('click', () => { cardSawClick++; });
  btn.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true }));
  assert.equal(document.querySelectorAll('.hotspot-wrapper.is-open').length, 0, '구역 창이 닫히지 않았다');
  const prod = document.querySelector('[data-production-btn]');
  assert.equal(prod.classList.contains('is-selected'), false, '생산 버튼 선택이 남아 있다');
  assert.equal(prod.getAttribute('aria-pressed'), 'false', 'aria-pressed 가 false 로 돌아가지 않았다');
  assert.equal(document.querySelector('.chevron').style.transform, 'rotate(0deg)', 'chevron 이 되돌아가지 않았다');
  assert.equal(cardSawClick, 0, 'X 클릭이 카드 쪽 리스너로 번졌다(stopPropagation 실패)');
});

test('⑦ 작업자 화면(worker-zone-only)에서는 X 클릭이 창을 닫지 않는다', () => {
  const dom = boot({ worker: true });
  const { document, MouseEvent } = dom.window;
  document.querySelector('#hotspot-outbound .enscape-close-x')
    .dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true }));
  assert.equal(document.querySelectorAll('.hotspot-wrapper.is-open').length, 2, '작업자 화면인데 창이 닫혔다');
});

test('⑧ 지도 배경 클릭 닫기는 예전처럼 동작한다(회귀)', () => {
  const dom = boot();
  const { document, MouseEvent } = dom.window;
  /* index.html 의 배경 클릭 닫기 스크립트와 같은 동작을 하는 최소 사본 */
  document.addEventListener('click', e => {
    const t = e.target;
    if (!(t instanceof dom.window.Element)) return;
    if (document.body.classList.contains('worker-zone-only')) return;
    if (t.closest('.hotspot-wrapper, .cmd-side, #jisuAdmLogin, #detailModal, #loginModal')) return;
    const open = document.querySelectorAll('.hotspot-wrapper.is-open');
    if (!open.length) return;
    open.forEach(w => w.classList.remove('is-open'));
  });
  document.getElementById('mapStage').dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true }));
  assert.equal(document.querySelectorAll('.hotspot-wrapper.is-open').length, 0, '배경 클릭으로 닫히지 않는다');
});
