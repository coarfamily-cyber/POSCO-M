// 실행: NODE_PATH=/workspace/repos/POSCO-M/node_modules node --test tests/header-brush-20261220.test.js
// 2026-12-20 POSCO-M — 상단 헤더 전용 붓터치 배경 (Option A 무에셋 · 14개 구역 .enscape-header 공통)
//   ① 공유 SVG 필터 #inbBrushGrain 1개 — feTurbulence fractalNoise baseFrequency 0.014 0.16 · numOctaves 3 · seed 11 + feColorMatrix alpha 0.34
//   ② 14개 구역 .enscape-header 안에 .inb-hdr-brush-wrap(.inb-hdr-brush-wash + svg.inb-hdr-brush-svg rect filter=url(#inbBrushGrain)) — 헤더 바깥·본문 ZERO
//   ③ CSS: z-index 0(히어로 z1·웨이브 z2·타이틀 z3 뒤) · 헤더 overflow hidden 으로 디바이더 아래로 안 넘침 · 로고 배지 z3
//      · 주간 토큰(크림·피치·베이지 wash · blend multiply · opacity 0.44) / 야간 ib-night-glow 토큰(매트 블랙·차콜 wash · blend screen · opacity 0.22)
//      · html.svg-no-filter 폴백(그레인 SVG만 숨김)
//   ④ 큰 S자 물결 viewBox 480×80 · 14개 path 불변 유지
const fs = require('fs');
const path = require('path');
const assert = require('assert/strict');
const { test } = require('node:test');
const { JSDOM } = require('jsdom');

const ROOT = path.join(__dirname, '..');
const INDEX = fs.readFileSync(path.join(ROOT, 'JISU', 'index.html'), 'utf8');
const BIG = 'M0,38 C55,54 110,63 175,64.5 C220,54 305,11 380,11 C415,11 455,22 480,34';
const FULL = BIG + ' L480,80 L0,80 Z';
const ZONES = ['production-a', 'production-b', 'production-c', 'production-d', 'production-e', 'production-f', 'production-g', 'production-h',
  'environment', 'outbound', 'inbound', 'packaging', 'packaging-d', 'pitch'];

test('① #inbBrushGrain 필터 1개 — feTurbulence baseFrequency 0.014 0.16 · numOctaves 3 · seed 11 · feColorMatrix alpha 0.34', () => {
  assert.equal(INDEX.split('id="inbBrushGrain"').length - 1, 1, '#inbBrushGrain 필터가 없거나 중복이다');
  assert.match(INDEX, /<filter id="inbBrushGrain" x="0%" y="0%" width="100%" height="100%" color-interpolation-filters="sRGB">\s*<feTurbulence type="fractalNoise" baseFrequency="0\.014 0\.16" numOctaves="3" seed="11" result="strokes" \/>\s*<feColorMatrix type="matrix" in="strokes" result="mono" values="0\.33 0\.33 0\.33 0 0 0\.33 0\.33 0\.33 0 0 0\.33 0\.33 0\.33 0 0 0 0 0 0\.34 0" \/>\s*<\/filter>/, '붓터치 필터 정의가 가이드와 다르다');
  const iBrush = INDEX.indexOf('id="inbBrushGrain"');
  const iDeckle = INDEX.indexOf('id="inbDeckleEdge"');
  const iWave = INDEX.indexOf('class="inb-hero-wave" viewBox="0 0 480 80"');
  assert.ok(iDeckle > 0 && iBrush > 0, '필터가 없다');
  assert.ok(Math.abs(iBrush - iDeckle) < 4000, '붓터치 필터는 공유 defs(INBOUND 웨이브 defs 부근)에 1회만 있어야 한다');
});

test('② 14개 구역 .enscape-header 모두에 붓터치 레이어 — 헤더 바깥·본문에는 0개 · 큰 S자 웨이브 14개 불변', () => {
  assert.equal((INDEX.match(/class="inb-hdr-brush-wrap"/g) || []).length, 14, '붓터치 래퍼가 14개가 아니다');
  assert.equal((INDEX.match(/class="inb-hdr-brush-wash"/g) || []).length, 14, '붓터치 워시가 14개가 아니다');
  assert.equal((INDEX.match(/class="inb-hdr-brush-svg" viewBox="0 0 480 120" preserveAspectRatio="none"><rect width="480" height="120" filter="url\(#inbBrushGrain\)" \/><\/svg>/g) || []).length, 14, '붓터치 SVG(480×120 · rect filter #inbBrushGrain)가 14개가 아니다');
  assert.equal((INDEX.match(/class="inb-hero-wave" viewBox="0 0 480 80"/g) || []).length, 14, '큰 S자 웨이브 viewBox 480×80 이 14개가 아니다');
  assert.equal(INDEX.split(FULL).length - 1, 14, '큰 S자 path 가 변했다');
  const dom = new JSDOM('<!doctype html><html><body>' + INDEX.slice(INDEX.indexOf('<body'), INDEX.indexOf('</body>')) + '</body></html>');
  const doc = dom.window.document;
  const cards = [...doc.querySelectorAll('.hotspot-wrapper[id^="hotspot-"] > .expand-card')];
  assert.equal(cards.length, 14, '구역 카드가 14개가 아니다');
  cards.forEach(card => {
    const zone = card.parentElement.id.replace('hotspot-', '');
    assert.ok(ZONES.includes(zone), '알 수 없는 구역: ' + zone);
    const hdr = card.querySelector(':scope > .enscape-header');
    assert.ok(hdr, zone + ' 헤더가 없다');
    const wraps = hdr.querySelectorAll(':scope > .inb-hdr-brush-wrap');
    assert.equal(wraps.length, 1, zone + ' 헤더 붓터치 래퍼가 1개가 아니다');
    const w = wraps[0];
    assert.ok(w.querySelector(':scope > .inb-hdr-brush-wash'), zone + ' 워시가 없다');
    const svg = w.querySelector(':scope > svg.inb-hdr-brush-svg');
    assert.ok(svg && svg.getAttribute('viewBox') === '0 0 480 120' && svg.getAttribute('preserveAspectRatio') === 'none', zone + ' 붓터치 SVG 속성이 다르다');
    const rect = svg.querySelector('rect[width="480"][height="120"]');
    assert.ok(rect && rect.getAttribute('filter') === 'url(#inbBrushGrain)', zone + ' 붓터치 rect 필터가 다르다');
    /* 붓터치 래퍼는 헤더의 첫 자식(다른 내용 위에 덮지 않음) · 본문(cmd-slot·expand-card 직계 콘텐츠)에는 0개 */
    assert.equal(hdr.firstElementChild, w, zone + ' 붓터치 래퍼가 헤더 첫 자식이 아니다');
    assert.equal(card.querySelectorAll(':scope > .inb-hdr-brush-wrap, .cmd-slot .inb-hdr-brush-wrap, .memo-box .inb-hdr-brush-wrap').length, 0, zone + ' 본문에 붓터치 레이어가 샜다');
    assert.equal(w.querySelectorAll('.cmd-item, .inbound-log, .pitch-log, .env-units').length, 0, zone + ' 붓터치 안에 본문 요소가 들어 있다');
  });
  assert.equal(doc.querySelectorAll('.inb-hdr-brush-wrap').length, 14, '전체 붓터치 래퍼가 14개를 넘는다');
});

test('③ CSS — z-index 0(헤더 전용) · 주간/야간 토큰 · 로고 배지 z3 · svg-no-filter 폴백 · 14개 구역 공통 범위', () => {
  assert.equal(INDEX.split('<style id="inbound-header-brush-css">').length - 1, 1, '#inbound-header-brush-css 가 없거나 중복이다');
  const iS = INDEX.indexOf('<style id="inbound-header-brush-css">');
  const css = INDEX.slice(INDEX.indexOf('>', iS) + 1, INDEX.indexOf('</style>', iS));
  assert.equal((css.match(/\{/g) || []).length, (css.match(/\}/g) || []).length, '붓터치 CSS 중괄호 불균형');
  const clean = css.replace(/\/\*[\s\S]*?\*\//g, '').trim();
  const rules = [...clean.matchAll(/([^{}]+)\{([^{}]*)\}/g)].map(m => ({ sel: m[1].trim(), body: m[2] }));
  rules.forEach(r => {
    r.sel.split(',').map(s => s.trim()).filter(Boolean).forEach(sel => {
      if (sel === 'html.pastel-ui') return; /* 주간 토큰 루트 */
      assert.ok(sel.includes('.hotspot-wrapper[id^="hotspot-"]'), '공통 범위가 아니다: ' + sel);
      assert.equal(/#hotspot-(inbound|outbound|pitch|environment|packaging|production)/.test(sel), false, '특정 구역 하드코딩: ' + sel);
      assert.ok(sel.includes('.enscape-header'), '헤더 전용 범위가 아니다: ' + sel);
      assert.ok(sel.startsWith('html.pastel-ui body') || sel.startsWith('html.svg-no-filter body'), '스코프가 아니다: ' + sel);
    });
  });
  const body = css.replace(/\s+/g, ' ');
  assert.match(body, /\.inb-hdr-brush-wrap \{ position: absolute !important; inset: 0 !important; z-index: 0 !important; overflow: hidden !important; pointer-events: none !important; border-radius: inherit !important; \}/, 'brush-wrap 규칙(z0·overflow hidden)이 없다');
  assert.match(body, /\.inb-hdr-brush-wash \{ position: absolute !important; inset: 0 !important; background: var\(--ib-hdr-brush-bg\) !important; \}/, 'wash 규칙이 없다');
  assert.match(body, /\.inb-hdr-brush-svg \{[^}]*mix-blend-mode: var\(--ib-hdr-brush-blend\) !important;[^}]*opacity: var\(--ib-hdr-brush-opacity\) !important;[^}]*\}/, 'svg 규칙이 없다');
  assert.match(body, /\.enscape-header \.enscape-logo-badge \{ position: relative !important; z-index: 3 !important; \}/, '로고 배지 z3 규칙이 없다');
  assert.match(body, /html\.svg-no-filter body[^{]*\.inb-hdr-brush-svg \{ display: none !important; filter: none !important; \}/, 'svg-no-filter 폴백이 없다');
  /* 주간 토큰 (루트) */
  assert.match(body, /html\.pastel-ui \{ --ib-hdr-brush-bg: radial-gradient\([^;]*rgba\(252, 224, 198, 0\.72\)[^;]*rgba\(238, 223, 200, 0\.66\)[^;]*linear-gradient\(128deg, #faf2e1 0%, #f8e5cf 42%, #f1e6d2 74%, #faf7e6 100%\); --ib-hdr-brush-blend: multiply; --ib-hdr-brush-opacity: 0\.52; \}/, '주간 붓터치 토큰이 다르다');
  /* 야간 토큰 (야간 테마 루트 블록) */
  const nightTok = INDEX.match(/html\.pastel-ui\.ib-night-glow \{([\s\S]*?)\}/);
  assert.ok(nightTok, '야간 테마 토큰 블록이 없다');
  const nt = nightTok[1].replace(/\s+/g, ' ');
  assert.match(nt, /--ib-hdr-brush-bg: radial-gradient\(ellipse 66% 96% at 16% 24%, rgba\(56, 68, 86, 0\.42\) 0%, rgba\(16, 20, 28, 0\) 68%\), radial-gradient\(ellipse 58% 82% at 84% 26%, rgba\(44, 52, 66, 0\.38\) 0%, rgba\(12, 15, 21, 0\) 72%\), linear-gradient\(128deg, #0b0d12 0%, #171c26 42%, #11151d 72%, #07090d 100%\); --ib-hdr-brush-blend: screen; --ib-hdr-brush-opacity: 0\.32;/, '야간 붓터치 토큰이 다르다');
  /* 레이어 순서 — 히어로 z1 · 웨이브 z2 · 타이틀 z3 이 붓터치 z0 위 */
  assert.ok(/\.enscape-header \.inb-hero-btn \{[^}]*z-index: 1 !important;/s.test(clean + INDEX), '히어로 z1 규칙');
  assert.match(INDEX, /\.hotspot-wrapper\[id\^="hotspot-"\] \.enscape-header \.inb-hero-wave \{[^}]*z-index: 2 !important;/s, '웨이브 z2 규칙');
  assert.match(INDEX, /\.hotspot-wrapper\[id\^="hotspot-"\] \.enscape-title-group,[\s\S]{0,300}?z-index: 3 !important;/s, '타이틀 z3 규칙');
});
