// 실행: NODE_PATH=/workspace/repos/POSCO-M/node_modules node --test tests/torn-wave-deckle-20261220.test.js
// 2026-12-20 POSCO-M — 큰 S자 물결(viewBox 0 0 480 80 · 14개 구역)에 경량 미세 한지/찢김(deckle) 질감 추가
//   ① 큰 S자 곡선 모양(path)은 절대 변경하지 않는다 — 기존 480×80 경로 14개 그대로
//   ② #inbDeckleEdge 필터(feTurbulence baseFrequency 0.065 0.14 · numOctaves 2 · seed 17 · feDisplacementMap scale 1.9) 1개
//   ③ 14개 구역 .inb-hero-wave 메인 채움 path 에 class="inb-torn-wave-fill" · 곡선 상단 경계 림 path class="inb-torn-wave-rim"
//   ④ CSS: fill filter url(#inbDeckleEdge) · rim stroke var(--ib-wave-edge, rgba(255,255,255,0.85)) + filter · opacity .9
//      · 야간 html.pastel-ui.ib-night-glow --ib-wave-edge: rgba(148, 163, 184, 0.28)
//      · 좌우 끝 틈새 방지 left -4px / right -4px / width calc(100% + 8px)
//      · html.svg-no-filter 폴백 filter: none !important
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

test('① #inbDeckleEdge 필터 1개 — feTurbulence/fractalNoise·baseFrequency 0.065 0.14·numOctaves 2·seed 17·feDisplacementMap scale 1.9', () => {
  assert.equal(INDEX.split('id="inbDeckleEdge"').length - 1, 1, '#inbDeckleEdge 필터가 없거나 중복이다');
  assert.match(INDEX, /<filter id="inbDeckleEdge" x="-2%" y="-25%" width="104%" height="150%" color-interpolation-filters="sRGB">\s*<feTurbulence type="fractalNoise" baseFrequency="0\.065 0\.14" numOctaves="2" seed="17" result="noise" \/>\s*<feDisplacementMap in="SourceGraphic" in2="noise" scale="1\.9" xChannelSelector="R" yChannelSelector="G" \/>\s*<\/filter>/, '데클 필터 정의가 가이드와 다르다');
  const iDefs = INDEX.indexOf('<filter id="inbDeckleEdge"');
  const iGrad = INDEX.indexOf('id="inbHeroWaveGrad"');
  assert.ok(iDefs < iGrad || INDEX.lastIndexOf('<defs>', iDefs) > INDEX.lastIndexOf('<defs>', iGrad), '필터는 INBOUND 웨이브 <defs> 안에 있어야 한다');
});

test('② 큰 S자 곡선 절대 보존 — viewBox 0 0 480 80 · 경로 14개 그대로(480×46·납작 path 로 되돌리지 않음)', () => {
  assert.equal((INDEX.match(/class="inb-hero-wave" viewBox="0 0 480 80"/g) || []).length, 14, '큰 물결 viewBox 480×80 이 14개가 아니다');
  assert.equal((INDEX.match(new RegExp('<path class="inb-torn-wave-fill" d="' + FULL.replace(/[.*+?^${}()|[\]\\]/g, '\\$&') + '" fill="url\\(#inbHeroWaveGrad\\)" \\/>', 'g')) || []).length, 14, '메인 채움 path(큰 S자 원문 그대로)가 14개가 아니다');
  assert.equal((INDEX.match(new RegExp(FULL.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'g')) || []).length, 14, '큰 S자 경로 문자열이 14개(메인 채움)보다 많거나 적다');
  assert.equal(/0 0 480 46|M-6,18\.0 L12,19\.2|inb-torn-wave" viewBox="0 0 480 46/.test(INDEX), false, '가이드의 옛 480×46 납작한 찢김 path 가 섞였다');
  assert.equal((INDEX.match(/class="inb-torn-wave-fill"/g) || []).length, 14, '데클 필터 적용 채움 path 가 14개가 아니다');
  assert.equal((INDEX.match(/class="inb-torn-wave-rim"/g) || []).length, 14, '데클 림 경로가 14개가 아니다');
});

test('③ 림 path — 큰 S자 곡선 상단 경계(M0,38 … 480,34) · fill=none · stroke-width 1.35 · round', () => {
  const rim = '<path class="inb-torn-wave-rim" d="' + BIG + '" fill="none" stroke-width="1.35" stroke-linecap="round" />';
  assert.equal(INDEX.split(rim).length - 1, 14, '림 path 14개가 곡선 경계와 다르다');
  /* DOM: 14개 구역 모두 필터 적용 path + 림 path 가 같은 SVG 안에 있다 */
  const dom = new JSDOM('<!doctype html><html><body>' + INDEX.slice(INDEX.indexOf('<body'), INDEX.indexOf('</body>')) + '</body></html>');
  const doc = dom.window.document;
  const headers = [...doc.querySelectorAll('.hotspot-wrapper[id^="hotspot-"] .enscape-header')];
  assert.equal(headers.length, 14, '구역 헤더가 14개가 아니다');
  headers.forEach(h => {
    const zone = h.closest('.hotspot-wrapper').id.replace('hotspot-', '');
    assert.ok(ZONES.includes(zone), '알 수 없는 구역: ' + zone);
    const wv = h.querySelector('svg.inb-hero-wave[viewBox="0 0 480 80"]');
    assert.ok(wv, zone + ' 큰 물결이 없다');
    const fill = wv.querySelector('path.inb-torn-wave-fill');
    const rim = wv.querySelector('path.inb-torn-wave-rim');
    assert.ok(fill && fill.getAttribute('d') === FULL && fill.getAttribute('fill') === 'url(#inbHeroWaveGrad)', zone + ' 필터 채움 path 가 다르다');
    assert.ok(rim && rim.getAttribute('d') === BIG && rim.getAttribute('fill') === 'none' && rim.getAttribute('stroke-width') === '1.35', zone + ' 림 path 가 다르다');
    assert.equal(wv.lastElementChild, rim, zone + ' 림이 웨이브 마지막 자식이 아니다');
  });
  assert.equal((INDEX.match(/id="inbDeckleEdge"/g) || []).length, 1, '필터 id 중복');
  assert.equal((INDEX.match(/id="inbHeroWaveGrad"/g) || []).length, 1, '그라디언트 id 중복');
});

test('④ CSS — fill/rim filter · rim stroke 변수(주간 rgba(255,255,255,0.85) / 야간 rgba(148,163,184,0.28)) · 좌우 틈새 방지 · svg-no-filter 폴백', () => {
  assert.equal(INDEX.split('<style id="inbound-torn-wave-css">').length - 1, 1, '#inbound-torn-wave-css 가 없거나 중복이다');
  const iS = INDEX.indexOf('<style id="inbound-torn-wave-css">');
  const css = INDEX.slice(INDEX.indexOf('>', iS) + 1, INDEX.indexOf('</style>', iS));
  assert.equal((css.match(/\{/g) || []).length, (css.match(/\}/g) || []).length, '데클 CSS 중괄호 불균형');
  const clean = css.replace(/\/\*[\s\S]*?\*\//g, '').trim();
  const rules = [...clean.matchAll(/([^{}]+)\{([^{}]*)\}/g)].map(m => ({ sel: m[1].trim(), body: m[2] }));
  /* 모든 규칙이 14개 구역 공통 .hotspot-wrapper[id^="hotspot-"] + html.pastel-ui (svg-no-filter 폴백은 html.svg-no-filter) */
  rules.forEach(r => {
    r.sel.split(',').map(s => s.trim()).filter(Boolean).forEach(sel => {
      assert.ok(sel.includes('.hotspot-wrapper[id^="hotspot-"]'), '공통 범위가 아니다: ' + sel);
      assert.equal(/#hotspot-(inbound|outbound|pitch|environment|packaging|production)/.test(sel), false, '특정 구역 하드코딩: ' + sel);
      assert.ok(sel.startsWith('html.pastel-ui body') || sel.startsWith('html.svg-no-filter body'), '주간/폴백 스코프가 아니다: ' + sel);
    });
  });
  assert.match(css, /\.enscape-header \.inb-hero-wave\s*\{[^}]*left:\s*-4px !important;[^}]*right:\s*-4px !important;[^}]*width:\s*calc\(100% \+ 8px\) !important;/s, '좌우 틈새 방지 규칙(-4px / calc(100% + 8px))이 없다');
  assert.match(css, /\.inb-torn-wave-fill\s*\{\s*filter:\s*url\(#inbDeckleEdge\);\s*\}/, '필터 적용 규칙이 없다');
  assert.match(css, /\.inb-torn-wave-rim\s*\{[^}]*stroke:\s*var\(--ib-wave-edge, rgba\(255, 255, 255, 0\.85\)\) !important;[^}]*filter:\s*url\(#inbDeckleEdge\).*?;[^}]*opacity:\s*0\.9;/s, '림 규칙(stroke 변수·filter·opacity)이 없다');
  assert.match(css, /html\.svg-no-filter body[^{]*\.inb-torn-wave-fill,\s*html\.svg-no-filter body[^{]*\.inb-torn-wave-rim\s*\{\s*filter:\s*none !important;\s*\}/s, 'svg-no-filter 폴백이 없다');
  /* 야간 웨이브 엣지 색 */
  assert.match(INDEX, /html\.pastel-ui\.ib-night-glow\s*\{[^}]*--ib-wave-c1:\s*#0c0f15;[^}]*--ib-wave-c2:\s*#0a0d13;[^}]*--ib-wave-edge:\s*rgba\(148, 163, 184, 0\.28\);/s, '야간 --ib-wave-edge 값이 없다');
  /* 주간 기본은 CSS 변수 미정의 → fallback rgba(255,255,255,0.85) 사용 (주간 화면 다른 변화 없음) */
  assert.equal(/html\.pastel-ui\s*\{[^}]*--ib-wave-edge/s.test(INDEX), false, '주간 전역에 --ib-wave-edge 를 새로 정의하면 다른 곳에 샐 수 있다');
});
