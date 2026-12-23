// 실행: node --test tests/night-header-brush-clip-20261223.test.js
// 2026-12-23 야간 구역 카드 헤더 붓터치 누끼 버그(모바일 신고: 중간에서 직선으로 잘림) 회귀 테스트
//   원인: 두 번째 마스크 레이어(찢김 곡선 SVG)의 mask-position y 값을 calc(100% - …) 로 주면
//         Chromium 이 둘째 레이어를 그리지 않아 붓터치가 layer1 끝(직선)에서 끊겼다.
//   수정: .inb-hero-wave 와 완전히 같은 상자(좌우 -10px · width 100%+20px · height var(--inb-wave-h) · bottom -1px)
//         를 bottom 기준 4값 위치(left -10px bottom -1px)로 고정하고, 같은 viewBox(0 0 480 80)·
//         preserveAspectRatio="none"·같은 찢김 곡선 path 를 사용한다.
const fs = require('fs');
const path = require('path');
const assert = require('node:assert/strict');
const { test } = require('node:test');

const ROOT = path.join(__dirname, '..');
const INDEX = fs.readFileSync(path.join(ROOT, 'JISU', 'index.html'), 'utf8');

function maskRule() {
  const sel = 'html.pastel-ui.ib-night-glow body:not(#z1#z2#z3#z4#z5):not(#zz) .hotspot-wrapper[id^="hotspot-"] .enscape-header .inb-hdr-brush-wrap {';
  const i = INDEX.indexOf(sel);
  assert.ok(i > 0, '야간(ib-night-glow) 헤더 붓터치 마스크 규칙이 없다');
  const open = i + sel.length - 1;
  const close = INDEX.indexOf('}', open);
  return INDEX.slice(open + 1, close);
}

test('① 마스크 규칙 — 둘째 레이어를 bottom 기준 4값 위치로 고정 (calc(100% - …) y 위치 제거)', () => {
  const rule = maskRule();
  assert.ok(rule.includes('-webkit-mask-position: 0 0, left -10px bottom -1px;'), 'webkit mask-position 이 bottom -1px 고정이 아니다');
  assert.ok(rule.includes('mask-position: 0 0, left -10px bottom -1px;'), 'mask-position 이 bottom -1px 고정이 아니다');
  assert.equal(/mask-position:[^;]*-10px\s+calc\(100%/.test(rule), false, 'Chromium 에서 둘째 레이어를 지우는 calc y 위치가 남아 있다');
});

test('② 마스크 크기·상자 — .inb-hero-wave 와 같은 좌표계(좌우 -10px · 100% + 20px · 높이 var(--inb-wave-h) · bottom -1px)', () => {
  const rule = maskRule();
  assert.ok(rule.includes('mask-size: 100% calc(100% - var(--inb-wave-h) + 2px), calc(100% + 20px) var(--inb-wave-h);'), 'mask-size 둘째 레이어가 웨이브 상자와 다르다');
  assert.ok(rule.includes('-webkit-mask-size: 100% calc(100% - var(--inb-wave-h) + 2px), calc(100% + 20px) var(--inb-wave-h);'), 'webkit mask-size 둘째 레이어가 웨이브 상자와 다르다');
  /* 웨이브 SVG 상자: 기본 규칙(bottom -1px · height var(--inb-wave-h)) + 좌우 -10px 블리드 규칙(width 100% + 20px) */
  const wi = INDEX.indexOf('.enscape-header .inb-hero-wave {');
  assert.ok(wi > 0, '웨이브 기본 규칙이 없다');
  const wave = INDEX.slice(wi, wi + 700);
  assert.ok(wave.includes('left: 0 !important;') && wave.includes('width: 100% !important;'));
  assert.ok(wave.includes('bottom: -1px !important;') && wave.includes('height: var(--inb-wave-h) !important;'));
  const bi = INDEX.indexOf('.enscape-header .inb-hero-wave {\n  left: -10px !important;');
  assert.ok(bi > 0, '웨이브 좌우 -10px 블리드 규칙이 없다');
  const bleed = INDEX.slice(bi, bi + 300);
  assert.ok(bleed.includes('left: -10px !important;') && bleed.includes('right: -10px !important;') && bleed.includes('width: calc(100% + 20px) !important;'), '웨이브 블리드 상자가 마스크와 다르다');
});

test('③ data-URI 마스크 SVG — 웨이브와 같은 viewBox·preserveAspectRatio=none·같은 찢김 곡선 path', () => {
  const rule = maskRule();
  const m = rule.match(/url\("data:image\/svg\+xml,([^"]+)"\)/);
  assert.ok(m, 'data-URI SVG 마스크가 없다');
  const svg = decodeURIComponent(m[1]);
  assert.ok(svg.includes("width='480' height='80'"), 'SVG 에 고유 크기(480×80)가 없다');
  assert.ok(svg.includes("viewBox='0 0 480 80'"), 'viewBox 가 웨이브(0 0 480 80)와 다르다');
  assert.ok(svg.includes("preserveAspectRatio='none'"), 'preserveAspectRatio="none" 이 없다');
  const dm = svg.match(/<path d='([^']+)'/);
  assert.ok(dm, '마스크 path 가 없다');
  /* 실제 웨이브 채움 path 의 위쪽 곡선과 같은 점들(역순)인지 확인 */
  const waveFill = (INDEX.match(/class="inb-torn-wave-fill" d="([^"]+)"/) || [])[1] || '';
  assert.ok(waveFill.startsWith('M0,38 C55,54 110,63 175,64.5 C220,54 305,11 380,11 C415,11 455,22 480,34'), '웨이브 채움 경로가 예상과 다르다');
  const expected = 'M0,0 H480 V34 C455,22 415,11 380,11 C305,11 220,54 175,64.5 C110,63 55,54 0,38 Z';
  assert.equal(dm[1], expected, '마스크 곡선이 찢김 웨이브의 위쪽 경계선과 다르다');
});
