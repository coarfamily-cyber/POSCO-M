// 실행: NODE_PATH=/workspace/repos/POSCO-M/node_modules node --test tests/torn-wave-deckle-20261220.test.js
// 2026-12-20 POSCO-M — 큰 S자 물결(viewBox 0 0 480 80 · 14개 구역) 위 선명한 한지 찢김(deckle) 단면 밴드
//   ① 큰 S자 곡선 모양(채움 path)은 절대 변경하지 않는다 — 기존 480×80 경로 14개 그대로
//   ② 14개 구역 각각 SVG <path> 두 개 — ② .inb-torn-wave-fill(본문 채움: 주간 #faf7e6 · 야간 #07090d→#06070a)
//      + ① .inb-torn-wave-band(밝은 찢김 종이 단면 밴드: 주간 #ffffff→#f7f3ea · 야간 #e2e8f0→#cbd5e1 · 약 4~6px 두께)
//   ③ #inbDeckleEdge 필터(feTurbulence baseFrequency 0.055 0.26 · numOctaves 3 · seed 17 · feDisplacementMap scale 4.3) 1개
//   ④ #inbHeroBandGrad 그라디언트 1개(var(--ib-wave-band1/2, #ffffff/#f7f3ea)) · 야간 토큰 재정의
//   ⑤ CSS: fill·band 모두 filter url(#inbDeckleEdge) · band drop-shadow 변수 --ib-wave-band-shadow
//      · 좌우 끝 틈새 방지 left -6px / right -6px / width calc(100% + 12px) · html.svg-no-filter 폴백
const fs = require('fs');
const path = require('path');
const assert = require('assert/strict');
const { test } = require('node:test');
const { JSDOM } = require('jsdom');

const ROOT = path.join(__dirname, '..');
const INDEX = fs.readFileSync(path.join(ROOT, 'JISU', 'index.html'), 'utf8');
const BIG = 'M0,38 C55,54 110,63 175,64.5 C220,54 305,11 380,11 C415,11 455,22 480,34';
const FULL = BIG + ' L480,80 L0,80 Z';
const BAND = BIG + ' L480,42.5 C455,30.5 415,19.5 380,19.5 C305,19.5 220,63 175,73 C110,71.5 55,62.5 0,46.5 Z';
const ZONES = ['production-a', 'production-b', 'production-c', 'production-d', 'production-e', 'production-f', 'production-g', 'production-h',
  'environment', 'outbound', 'inbound', 'packaging', 'packaging-d', 'pitch'];

test('① #inbDeckleEdge 필터 1개 — feTurbulence/fractalNoise·baseFrequency 0.055 0.26·numOctaves 3·seed 17·feDisplacementMap scale 4.3', () => {
  assert.equal(INDEX.split('id="inbDeckleEdge"').length - 1, 1, '#inbDeckleEdge 필터가 없거나 중복이다');
  assert.match(INDEX, /<filter id="inbDeckleEdge" x="-3%" y="-30%" width="106%" height="160%" color-interpolation-filters="sRGB">\s*<feTurbulence type="fractalNoise" baseFrequency="0\.055 0\.26" numOctaves="3" seed="17" result="noise" \/>\s*<feDisplacementMap in="SourceGraphic" in2="noise" scale="4\.3" xChannelSelector="R" yChannelSelector="G" \/>\s*<\/filter>/, '데클 필터 정의가 가이드와 다르다');
  const iDefs = INDEX.indexOf('<filter id="inbDeckleEdge"');
  const iGrad = INDEX.indexOf('id="inbHeroWaveGrad"');
  assert.ok(iDefs < iGrad || INDEX.lastIndexOf('<defs>', iDefs) > INDEX.lastIndexOf('<defs>', iGrad), '필터는 INBOUND 웨이브 <defs> 안에 있어야 한다');
});

test('② 큰 S자 곡선 절대 보존 — viewBox 0 0 480 80 · 채움 path 14개 그대로 · 밝은 찢김 단면 밴드 14개 · 기존 얇은 림 제거', () => {
  assert.equal((INDEX.match(/class="inb-hero-wave" viewBox="0 0 480 80"/g) || []).length, 14, '큰 물결 viewBox 480×80 이 14개가 아니다');
  assert.equal((INDEX.match(new RegExp('<path class="inb-torn-wave-fill" d="' + FULL.replace(/[.*+?^${}()|[\]\\]/g, '\\$&') + '" fill="url\\(#inbHeroWaveGrad\\)" \\/>', 'g')) || []).length, 14, '메인 채움 path(큰 S자 원문 그대로)가 14개가 아니다');
  assert.equal((INDEX.match(new RegExp(FULL.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'g')) || []).length, 14, '큰 S자 경로 문자열이 14개(메인 채움)보다 많거나 적다');
  assert.equal((INDEX.match(new RegExp('<path class="inb-torn-wave-band" d="' + BAND.replace(/[.*+?^${}()|[\]\\]/g, '\\$&') + '" fill="url\\(#inbHeroBandGrad\\)" \\/>', 'g')) || []).length, 14, '찢김 단면 밴드 path 가 14개가 아니다');
  assert.equal((INDEX.match(/class="inb-torn-wave-band"/g) || []).length, 14, '밴드 마크업이 14개가 아니다');
  assert.equal(INDEX.includes('inb-torn-wave-rim'), false, '기존 얇은 림 path/규칙이 남아 있다');
  assert.equal(/0 0 480 46|M-6,18\.0 L12,19\.2|inb-torn-wave" viewBox="0 0 480 46/.test(INDEX), false, '가이드의 옛 480×46 납작한 찢김 path 가 섞였다');
  assert.equal((INDEX.match(/class="inb-torn-wave-fill"/g) || []).length, 14, '데클 필터 적용 채움 path 가 14개가 아니다');
});

test('③ 밴드 그라디언트 — #inbHeroBandGrad 1개 · 주간 #ffffff→#f7f3ea · 야간 변수(--ib-wave-band1/2) · DOM 순서(fill 다음 band)', () => {
  assert.equal(INDEX.split('id="inbHeroBandGrad"').length - 1, 1, '#inbHeroBandGrad 가 없거나 중복이다');
  assert.match(INDEX, /<linearGradient id="inbHeroBandGrad" x1="0" y1="0" x2="0" y2="1">\s*<stop offset="0%" style="stop-color: var\(--ib-wave-band1, #ffffff\);?" \/>\s*<stop offset="100%" style="stop-color: var\(--ib-wave-band2, #f7f3ea\);?" \/>\s*<\/linearGradient>/, '밴드 그라디언트 정의가 다르다');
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
    const band = wv.querySelector('path.inb-torn-wave-band');
    assert.ok(fill && fill.getAttribute('d') === FULL && fill.getAttribute('fill') === 'url(#inbHeroWaveGrad)', zone + ' 채움 path 가 다르다');
    assert.ok(band && band.getAttribute('d') === BAND && band.getAttribute('fill') === 'url(#inbHeroBandGrad)', zone + ' 밴드 path 가 다르다');
    const paths = [...wv.querySelectorAll(':scope > path')];
    assert.equal(paths.length, 2, zone + ' 웨이브 path 가 두 개가 아니다');
    assert.equal(paths[0], fill, zone + ' 첫 path 가 채움 층이 아니다');
    assert.equal(paths[1], band, zone + ' 둘째 path 가 찢김 단면 밴드가 아니다');
    assert.equal(wv.lastElementChild, band, zone + ' 밴드가 웨이브 마지막 자식이 아니다');
  });
  assert.equal((INDEX.match(/id="inbDeckleEdge"/g) || []).length, 1, '필터 id 중복');
  assert.equal((INDEX.match(/id="inbHeroWaveGrad"/g) || []).length, 1, '그라디언트 id 중복');
});

test('④ CSS — fill·band filter · band drop-shadow 변수 · 좌우 틈새 방지(-6px/+12px) · svg-no-filter 폴백 · 야간 단면/본문 토큰', () => {
  assert.equal(INDEX.split('<style id="inbound-torn-wave-css">').length - 1, 1, '#inbound-torn-wave-css 가 없거나 중복이다');
  const iS = INDEX.indexOf('<style id="inbound-torn-wave-css">');
  const css = INDEX.slice(INDEX.indexOf('>', iS) + 1, INDEX.indexOf('</style>', iS));
  assert.equal((css.match(/\{/g) || []).length, (css.match(/\}/g) || []).length, '데클 CSS 중괄호 불균형');
  const clean = css.replace(/\/\*[\s\S]*?\*\//g, '').trim();
  const rules = [...clean.matchAll(/([^{}]+)\{([^{}]*)\}/g)].map(m => ({ sel: m[1].trim(), body: m[2] }));
  rules.forEach(r => {
    r.sel.split(',').map(s => s.trim()).filter(Boolean).forEach(sel => {
      assert.ok(sel.includes('.hotspot-wrapper[id^="hotspot-"]'), '공통 범위가 아니다: ' + sel);
      assert.equal(/#hotspot-(inbound|outbound|pitch|environment|packaging|production)/.test(sel), false, '특정 구역 하드코딩: ' + sel);
      assert.ok(sel.startsWith('html.pastel-ui body') || sel.startsWith('html.svg-no-filter body'), '주간/폴백 스코프가 아니다: ' + sel);
    });
  });
  assert.match(css, /\.enscape-header \.inb-hero-wave\s*\{[^}]*left:\s*-6px !important;[^}]*right:\s*-6px !important;[^}]*width:\s*calc\(100% \+ 12px\) !important;/s, '좌우 틈새 방지 규칙(-6px / calc(100% + 12px))이 없다');
  assert.match(css, /\.inb-torn-wave-fill\s*\{\s*filter:\s*url\(#inbDeckleEdge\);\s*\}/, '채움 필터 적용 규칙이 없다');
  assert.match(css, /\.inb-torn-wave-band\s*\{\s*filter:\s*url\(#inbDeckleEdge\) drop-shadow\(0 1px 1\.4px var\(--ib-wave-band-shadow, rgba\(0, 0, 0, 0\.22\)\)\);\s*\}/, '밴드 필터/drop-shadow 규칙이 없다');
  assert.match(css, /html\.svg-no-filter body[^{]*\.inb-torn-wave-fill,\s*html\.svg-no-filter body[^{]*\.inb-torn-wave-band\s*\{\s*filter:\s*none !important;\s*\}/s, 'svg-no-filter 폴백이 없다');
  /* 야간 토큰 — 단면 밝은 회백색 · 본문 딥 블랙 · 밴드 그림자 */
  assert.match(INDEX, /html\.pastel-ui\.ib-night-glow\s*\{[^}]*--ib-wave-c1:\s*#07090d;[^}]*--ib-wave-c2:\s*#06070a;[^}]*--ib-wave-band1:\s*#e2e8f0;[^}]*--ib-wave-band2:\s*#cbd5e1;[^}]*--ib-wave-band-shadow:\s*rgba\(0, 0, 0, 0\.60\);/s, '야간 단면/본문 변수 값이 없다');
  /* 주간 기본은 CSS 변수 미정의 → fallback #ffffff/#f7f3ea · drop-shadow rgba(0,0,0,0.22) 사용 */
  assert.equal(/html\.pastel-ui\s*\{[^}]*(--ib-wave-band1|--ib-wave-band2|--ib-wave-band-shadow)/s.test(INDEX), false, '주간 전역에 밴드 변수를 새로 정의하면 다른 곳에 샐 수 있다');
});
