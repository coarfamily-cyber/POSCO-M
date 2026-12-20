// 실행: NODE_PATH=/workspace/repos/POSCO-M/node_modules node --test tests/torn-wave-deckle-20261220.test.js
// 2026-12-20 POSCO-M — 큰 S자 물결(viewBox 0 0 480 80 · 14개 구역) 위 선명한 한지 찢김(deckle) 단면 밴드
//   ① 큰 S자 곡선 모양(채움 path)은 절대 변경하지 않는다 — 기존 480×80 경로 14개 그대로
//   ② 14개 구역 각각 SVG <path> 두 개 — ② .inb-torn-wave-fill(본문 채움: 주간 #faf7e6 · 야간 #07090d→#06070a)
//      + ① .inb-torn-wave-band(두께 4.6~10.4 viewBox 단위로 불규칙한 밝은 찢김 종이 단면 밴드: 주간 #ffffff→#f8f4ea · 야간 #f1f5f9→#cfd8e3)
//   ③ #inbDeckleEdge 3단 변위 필터(큰 덩어리 chunk 0.032 0.11·scale 5.4 → 섬유 fiber 0.21 0.52·scale 3.2 → 잔털 fuzz 0.55 0.95·scale 1.5) 1개
//      + 같은 변위에 feGaussianBlur 0.16 을 더한 단면 밴드 전용 #inbDeckleBand 1개
//   ④ #inbHeroBandGrad 그라디언트 1개(var(--ib-wave-band1/2, #ffffff/#f8f4ea)) · 야간 토큰 재정의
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
const BAND = 'M0,38 C55,54 110,63 175,64.5 C220,54 305,11 380,11 C415,11 455,22 480,34 L480,38.6 C477.3,38.2 469.3,37.3 464.0,36.1 C458.7,34.9 453.3,33.1 448.0,31.3 C442.7,29.6 437.3,27.4 432.0,25.7 C426.7,23.9 421.3,21.8 416.0,20.7 C410.7,19.7 405.3,20.2 400.0,19.5 C394.7,18.8 389.3,17.3 384.0,16.7 C378.7,16.1 373.3,15.6 368.0,15.9 C362.7,16.2 357.3,17.4 352.0,18.5 C346.7,19.6 341.3,21.2 336.0,22.6 C330.7,23.9 325.3,25.5 320.0,26.6 C314.7,27.7 309.3,27.4 304.0,29.2 C298.7,30.9 293.3,35.4 288.0,37.0 C282.7,38.7 277.3,38.0 272.0,38.9 C266.7,39.9 261.3,41.3 256.0,42.7 C250.7,44.1 245.3,45.2 240.0,47.2 C234.7,49.2 229.3,53.0 224.0,55.0 C218.7,57.0 213.3,57.4 208.0,59.3 C202.7,61.1 197.3,63.7 192.0,66.0 C186.7,68.3 181.3,71.8 176.0,73.1 C170.7,74.4 165.3,74.2 160.0,73.8 C154.7,73.3 149.3,71.5 144.0,70.6 C138.7,69.6 133.3,68.3 128.0,67.8 C122.7,67.3 117.3,68.5 112.0,67.7 C106.7,66.9 101.3,64.2 96.0,63.0 C90.7,61.9 85.3,61.5 80.0,60.7 C74.7,60.0 69.3,59.0 64.0,58.8 C58.7,58.6 53.3,60.6 48.0,59.7 C42.7,58.8 37.3,54.7 32.0,53.3 C26.7,51.9 21.3,52.2 16.0,51.1 C10.7,50.0 2.7,47.3 0.0,46.5 Z';
const ZONES = ['production-a', 'production-b', 'production-c', 'production-d', 'production-e', 'production-f', 'production-g', 'production-h',
  'environment', 'outbound', 'inbound', 'packaging', 'packaging-d', 'pitch'];

test('① #inbDeckleEdge·#inbDeckleBand 필터 각 1개 — 3단 변위(덩어리 5.4·섬유 3.2·잔털 1.5) + 밴드 전용 미세 블러 0.16', () => {
  assert.equal(INDEX.split('id="inbDeckleEdge"').length - 1, 1, '#inbDeckleEdge 필터가 없거나 중복이다');
  assert.equal(INDEX.split('id="inbDeckleBand"').length - 1, 1, '#inbDeckleBand 필터가 없거나 중복이다');
  const disp = (extra) => String.raw`<feTurbulence type="fractalNoise" baseFrequency="0.032 0.11" numOctaves="2" seed="17" result="chunk" />\s*`
    + String.raw`<feDisplacementMap in="SourceGraphic" in2="chunk" scale="5\.4" xChannelSelector="R" yChannelSelector="G" result="d1" />\s*`
    + String.raw`<feTurbulence type="fractalNoise" baseFrequency="0\.21 0\.52" numOctaves="2" seed="29" result="fiber" />\s*`
    + String.raw`<feDisplacementMap in="d1" in2="fiber" scale="3\.2" xChannelSelector="R" yChannelSelector="G" result="d2" />\s*`
    + String.raw`<feTurbulence type="fractalNoise" baseFrequency="0\.55 0\.95" numOctaves="1" seed="41" result="fuzz" />\s*`
    + String.raw`<feDisplacementMap in="d2" in2="fuzz" scale="1\.5" xChannelSelector="R" yChannelSelector="G"` + extra + String.raw`\s*/>\s*`;
  const reEdge = new RegExp(String.raw`<filter id="inbDeckleEdge" x="-3%" y="-30%" width="106%" height="160%" color-interpolation-filters="sRGB">\s*` + disp('') + '</filter>');
  const reBand = new RegExp(String.raw`<filter id="inbDeckleBand" x="-3%" y="-30%" width="106%" height="160%" color-interpolation-filters="sRGB">\s*` + disp(' result="d3"') + String.raw`<feGaussianBlur in="d3" stdDeviation="0\.16" />\s*</filter>`);
  assert.match(INDEX, reEdge, '데클 필터 정의(3단 변위)가 가이드와 다르다');
  assert.match(INDEX, reBand, '밴드 전용 필터(3단 변위 + 블러 0.16)가 가이드와 다르다');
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

test('③ 밴드 그라디언트 — #inbHeroBandGrad 1개 · 주간 #ffffff→#f8f4ea · 야간 변수(--ib-wave-band1/2) · DOM 순서(fill 다음 band)', () => {
  assert.equal(INDEX.split('id="inbHeroBandGrad"').length - 1, 1, '#inbHeroBandGrad 가 없거나 중복이다');
  assert.match(INDEX, /<linearGradient id="inbHeroBandGrad" x1="0" y1="0" x2="0" y2="1">\s*<stop offset="0%" style="stop-color: var\(--ib-wave-band1, #ffffff\);?" \/>\s*<stop offset="100%" style="stop-color: var\(--ib-wave-band2, #f8f4ea\);?" \/>\s*<\/linearGradient>/, '밴드 그라디언트 정의가 다르다');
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
  assert.match(css, /\.inb-torn-wave-band\s*\{\s*filter:\s*url\(#inbDeckleBand\) drop-shadow\(0 1px 1\.6px var\(--ib-wave-band-shadow, rgba\(0, 0, 0, 0\.26\)\)\);\s*\}/, '밴드 필터/drop-shadow 규칙이 없다');
  assert.match(css, /html\.svg-no-filter body[^{]*\.inb-torn-wave-fill,\s*html\.svg-no-filter body[^{]*\.inb-torn-wave-band\s*\{\s*filter:\s*none !important;\s*\}/s, 'svg-no-filter 폴백이 없다');
  /* 야간 토큰 — 단면 밝은 회백색 · 본문 딥 블랙 · 밴드 그림자 */
  assert.match(INDEX, /html\.pastel-ui\.ib-night-glow\s*\{[^}]*--ib-wave-c1:\s*#07090d;[^}]*--ib-wave-c2:\s*#06070a;[^}]*--ib-wave-band1:\s*#f1f5f9;[^}]*--ib-wave-band2:\s*#cfd8e3;[^}]*--ib-wave-band-shadow:\s*rgba\(0, 0, 0, 0\.65\);/s, '야간 단면/본문 변수 값이 없다');
  /* 주간 기본은 CSS 변수 미정의 → fallback #ffffff/#f8f4ea · drop-shadow rgba(0,0,0,0.26) 사용 */
  assert.equal(/html\.pastel-ui\s*\{[^}]*(--ib-wave-band1|--ib-wave-band2|--ib-wave-band-shadow)/s.test(INDEX), false, '주간 전역에 밴드 변수를 새로 정의하면 다른 곳에 샐 수 있다');
});
