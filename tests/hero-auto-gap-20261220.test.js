// 실행: NODE_PATH=/workspace/repos/POSCO-M/node_modules node tests/hero-auto-gap-20261220.test.js
// 2026-12-20 POSCO-M — 헤더 히어로 이미지·제목·(+) 간격 자동 맞춤 (수뽕 님 "첫 번째 이미지 간격처럼 … 너무 띄워져 있어")
//   ① CSS (#inbound-hero-cat-css): --inb-hero-gap:14px · --inb-hero-end-x 기본값(calc(--inb-title-pad-left - 14px) = 기존 시작선 폴백)
//      · .enscape-header padding-left: calc(var(--inb-hero-end-x) + var(--inb-hero-gap)) !important
//   ② JS (#jisu-hero-auto-gap-js): 캔버스 알파 채널(>=24) 최대 X 로 투명 컷아웃의 실제 오른쪽 끝 계산 ·
//      폴라로이드(.is-polaroid-hero / [data-hero-kind="photo"])는 회전 외곽 getBoundingClientRect().right ·
//      판독 불가 시 이미지 상자 오른쪽 끝 · load/src·class MutationObserver/ResizeObserver/resize 재계산 ·
//      헤더 --inb-hero-end-x 설정 · window.jisuRefitZoneTitles() 로 제목 재맞춤 · window.jisuHeroGap 훅
//   ③ jsdom 동작: 알파 경계(우측 투명 여백) 계산·캐시·src 변경 재계산·판독 불가 폴백·폴라로이드 회전 외곽·--inb-hero-end-x 설정
//   ④ fitZoneTitle: 관리자 모바일(알약 2행)에서 제목이 우측 ✕ 와 가로로 겹치면 ✕ 왼쪽 8px 앞에 들어오게 함께 축소
const fs = require('fs');
const path = require('path');
const assert = require('assert/strict');
const { test } = require('node:test');
const { JSDOM, VirtualConsole } = require('jsdom');

const ROOT = path.join(__dirname, '..');
const INDEX = fs.readFileSync(path.join(ROOT, 'JISU', 'index.html'), 'utf8');

function blockOf(id, tag) {
  const i = INDEX.indexOf('<' + tag + ' id="' + id + '">');
  assert.ok(i > 0, '#' + id + ' ' + tag + ' 블록이 없다');
  const start = INDEX.indexOf('>', i) + 1;
  const end = INDEX.indexOf('</' + tag + '>', i);
  return INDEX.slice(start, end);
}

test('① CSS — 히어로 실제 오른쪽 끝 기준 자동 간격 변수(--inb-hero-gap 14px · --inb-hero-end-x) · 헤더 padding-left calc · 기존 폴백 유지', () => {
  const css = blockOf('inbound-hero-cat-css', 'style');
  assert.equal((css.match(/\{/g) || []).length, (css.match(/\}/g) || []).length, 'CSS 중괄호 불균형');
  assert.match(css, /--inb-hero-gap:\s*14px;/, '--inb-hero-gap: 14px 가 없다');
  assert.match(css, /--inb-hero-end-x:\s*calc\(var\(--inb-title-pad-left\) - var\(--inb-hero-gap\)\);/, '--inb-hero-end-x 기본 폴백(기존 시작선)이 없다');
  assert.match(css, /\.enscape-header\s*\{[^}]*padding-left:\s*calc\(var\(--inb-hero-end-x\) \+ var\(--inb-hero-gap\)\) !important;/s, '헤더 padding-left 가 --inb-hero-end-x + --inb-hero-gap 이 아니다');
  assert.equal(/padding-left:\s*var\(--inb-title-pad-left\) !important/.test(css), false, '고정 padding-left 가 남아 있다');
  /* 기존 토큰 순서·값 유지(다른 테스트 호환) */
  assert.match(css, /--inb-bleed-x:\s*22px;[\s\S]*?--inb-bleed-y:\s*20px;[\s\S]*?--inb-cat-height:\s*138px;[\s\S]*?--inb-title-pad-left:\s*214px;/);
  assert.match(css, /--inb-pill-gap:\s*12px;/);
  /* 모바일 관리자 알약(2행 1열) · 작업자 알약(right:16px absolute) 규칙은 그대로 */
  assert.match(css, /\.enscape-header \.shift-avatar-pill\s*\{[^}]*position:\s*static !important;[^}]*grid-column:\s*1 !important;[^}]*grid-row:\s*2 !important;/s);
  assert.match(css, /body\.worker-zone-only:[^{]*\.enscape-header \.shift-avatar-pill\s*\{[^}]*position:\s*absolute !important;[^}]*right:\s*16px !important;/s);
});

test('② JS — #jisu-hero-auto-gap-js 1개 · 알파 스캔(>=24) · 폴라로이드 회전 외곽 · load/class/resize 재계산 · --inb-hero-end-x · 재맞춤 훅', () => {
  assert.equal(INDEX.split('<script id="jisu-hero-auto-gap-js">').length - 1, 1, '#jisu-hero-auto-gap-js 가 없거나 중복이다');
  const js = blockOf('jisu-hero-auto-gap-js', 'script');
  assert.match(js, /^\s*\(function \(\) \{/, 'IIFE 가 아니다');
  assert.ok(js.includes('ALPHA_MIN = 24'), '알파 임계(24)가 없다');
  assert.ok(js.includes('getContext') && js.includes('getImageData') && js.includes('drawImage'), '캔버스 알파 판독이 없다');
  assert.ok(js.includes('(maxX + 1) / sw'), '알파 최대 X → 비율 계산이 없다');
  assert.ok(js.includes('is-polaroid-hero') && js.includes('data-hero-kind') && js.includes("'photo'"), '폴라로이드 분기 판별이 없다');
  assert.ok(js.includes('btn.getBoundingClientRect()') && js.includes('img.getBoundingClientRect()') && js.includes('head.getBoundingClientRect()'), '실측 getBoundingClientRect 사용이 없다');
  assert.ok(js.includes("setProperty('--inb-hero-end-x'"), '--inb-hero-end-x 설정이 없다');
  assert.ok(js.includes("addEventListener('load'"), '이미지 load 재계산이 없다');
  assert.ok(js.includes('MutationObserver') && js.includes("attributeFilter: ['src', 'class', 'data-hero-kind']"), 'src/클래스 변경 감시가 없다');
  assert.ok(js.includes('ResizeObserver') && js.includes("addEventListener('resize'"), '크기 변화 재계산이 없다');
  assert.ok(js.includes('window.jisuRefitZoneTitles'), '제목 재맞춤(jisuRefitZoneTitles) 호출이 없다');
  assert.ok(js.includes('window.jisuHeroGap'), '점검용 훅이 없다');
  /* 전 구역 공통 — 특정 구역 하드코딩 0 */
  assert.equal(/#hotspot-(inbound|outbound|pitch|packaging|environment|production)/.test(js), false, '특정 구역을 하드코딩한다');
  /* 갤러리 스크립트가 refitAllZoneTitles 를 공개하고, fitZoneTitle 이 ✕ 겹침도 처리 */
  const gal = blockOf('inbound-hero-gallery-js', 'script');
  assert.ok(gal.includes('window.jisuRefitZoneTitles = refitAllZoneTitles;'), 'refitAllZoneTitles 공개가 없다');
  const fit = gal.slice(gal.indexOf('function fitZoneTitle(root)'), gal.indexOf('function refitAllZoneTitles()'));
  assert.ok(fit.includes("head.querySelector('.enscape-close-x')") && fit.includes('cb.left - tb.left - 8'), 'fitZoneTitle 의 ✕ 겹침 축소가 없다');
  assert.ok(fit.includes('pillRect.left - tb.left - 8'), 'fitZoneTitle 의 기존 알약 겹침 축소가 유지되지 않았다');
});

function loadGapDom() {
  const errors = [];
  const vc = new VirtualConsole();
  vc.on('jsdomError', e => { const m = String(e.message || e); if (!/Not implemented/.test(m)) errors.push(m.slice(0, 200)); });
  vc.on('error', (...a) => errors.push(a.map(String).join(' ').slice(0, 200)));
  const html = '<!doctype html><html><body>' +
    '<div class="hotspot-wrapper" id="hotspot-pitch"><div class="expand-card"><div class="enscape-header">' +
    '<button type="button" class="inb-hero-btn" data-zone-hero="pitch"><img class="inb-hero-cat" src="./assets/inbound-hero-default.webp?v=202612192250" alt=""></button>' +
    '<div class="enscape-title-group"><h3 class="enscape-title">PITCH</h3></div>' +
    '<button type="button" class="enscape-close-x">✕</button>' +
    '</div></div></div>' +
    '<script id="jisu-hero-auto-gap-js">' + blockOf('jisu-hero-auto-gap-js', 'script') + '</scr' + 'ipt>' +
    '</body></html>';
  const dom = new JSDOM(html, {
    url: 'https://jisu.test/POSCO-M/JISU/index.html',
    runScripts: 'dangerously', pretendToBeVisual: true, virtualConsole: vc,
    beforeParse(w) {
      w.ResizeObserver = class { observe() { } unobserve() { } disconnect() { } };
    }
  });
  return { dom, w: dom.window, d: dom.window.document, errors };
}

function rectOf(el, x, y, width, height) {
  el.getBoundingClientRect = () => ({ x, y, left: x, top: y, right: x + width, bottom: y + height, width, height, toJSON() { return this; } });
}

test('③ jsdom — 알파 우측 투명 여백 계산 · 캐시 · src 변경 재계산 · 판독 불가 폴백', () => {
  const { w, d } = loadGapDom();
  const head = d.querySelector('.enscape-header');
  const btn = d.querySelector('.inb-hero-btn');
  const img = d.querySelector('.inb-hero-cat');
  assert.ok(w.jisuHeroGap && typeof w.jisuHeroGap.endX === 'function', 'window.jisuHeroGap.endX 가 없다');
  /* 캔버스 스텁: naturalWidth 20 × naturalHeight 10, 알파는 opaqueCols 열까지 255 */
  let opaqueCols = 10;
  let throwRead = false;
  w.HTMLCanvasElement.prototype.getContext = function () {
    return {
      clearRect() { }, drawImage() { },
      getImageData(x, y, sw, sh) {
        if (throwRead) throw new Error('tainted');
        const data = new Uint8ClampedArray(sw * sh * 4);
        for (let yy = 0; yy < sh; yy++) for (let xx = 0; xx < sw; xx++) data[(yy * sw + xx) * 4 + 3] = xx < opaqueCols ? 255 : 0;
        return { data };
      }
    };
  };
  for (const el of [head, btn, img]) { rectOf(el, 0, 0, 0, 0); }
  Object.defineProperty(img, 'complete', { value: true, configurable: true });
  Object.defineProperty(img, 'naturalWidth', { value: 20, configurable: true });
  Object.defineProperty(img, 'naturalHeight', { value: 10, configurable: true });

  /* 알파 경계: 20열 중 10열만 불투명 → frac 0.5 */
  opaqueCols = 10;
  assert.equal(w.jisuHeroGap.alphaRightFraction(img), 0.5, '알파 최대 X 비율이 0.5 가 아니다');
  /* 캐시: 픽셀 값이 바뀌어도 같은 src 면 캐시 값 사용 */
  opaqueCols = 18;
  assert.equal(w.jisuHeroGap.alphaRightFraction(img), 0.5, '같은 src 에서 캐시가 동작하지 않는다');
  /* src 변경 → 재계산 (18/20 = 0.9) */
  img.setAttribute('src', 'data:image/png;base64,AAAA');
  assert.equal(w.jisuHeroGap.alphaRightFraction(img), 0.9, 'src 변경 후 재계산되지 않는다');
  /* 판독 불가(tainted) → null → heroEndX 는 이미지 상자 오른쪽 끝(frac 1) 폴백 */
  img.__jisuAlphaGapSrc = ''; throwRead = true;
  assert.equal(w.jisuHeroGap.alphaRightFraction(img), null, '판독 불가 시 null 이 아니다');

  /* 컷아웃: 헤더 왼쪽 100, 이미지 왼쪽 100·폭 200 → 실제 오른쪽 끝 = 100 + 200*0.5 = 200 → 헤더 기준 100 */
  rectOf(head, 100, 50, 480, 124);
  rectOf(img, 100, 50, 200, 138);
  rectOf(btn, 100, 50, 200, 138);
  btn.classList.add('is-cutout'); btn.setAttribute('data-hero-kind', 'cutout');
  img.__jisuAlphaGapSrc = '';
  img.setAttribute('src', 'data:image/png;base64,BBBB');
  opaqueCols = 10; throwRead = false;
  assert.equal(w.jisuHeroGap.endX('pitch'), 100, '컷아웃 알파 경계 기준 endX 가 100 이 아니다');
  /* recompute → 헤더 style --inb-hero-end-x = 100px */
  const vals = w.jisuHeroGap.recompute();
  assert.equal(vals[0], '100px', 'recompute 가 --inb-hero-end-x 를 100px 로 넣지 않았다');
  assert.equal(head.style.getPropertyValue('--inb-hero-end-x'), '100px');
  /* 판독 불가(tainted): frac 폴백 1 → 이미지 상자 오른쪽 끝 300 → 헤더 기준 200 */
  img.__jisuAlphaGapSrc = ''; throwRead = true;
  assert.equal(w.jisuHeroGap.endX('pitch'), 200, '판독 불가 폴백이 이미지 상자 오른쪽 끝이 아니다');
});

test('④ jsdom — 폴라로이드는 회전 외곽(버튼 rect right) 기준 · 클래스 전환 시 즉시 반영', () => {
  const { w, d } = loadGapDom();
  const head = d.querySelector('.enscape-header');
  const btn = d.querySelector('.inb-hero-btn');
  const img = d.querySelector('.inb-hero-cat');
  rectOf(head, 100, 50, 480, 124);
  rectOf(img, 116, 62, 82, 74);      /* 안쪽 사진 상자 오른쪽 끝 198 → 헤더 기준 98 */
  rectOf(btn, 105, 58, 92, 99);      /* 회전(-3deg) 외곽 오른쪽 끝 197.5 → 헤더 기준 97.5 */
  btn.getBoundingClientRect = () => ({ x: 105, y: 58, left: 105, top: 58, right: 210.5, bottom: 157, width: 105.5, height: 99, toJSON() { return this; } });
  img.getBoundingClientRect = () => ({ x: 116, y: 62, left: 116, top: 62, right: 198, bottom: 136, width: 82, height: 74, toJSON() { return this; } });
  /* 컷아웃 상태(기본)에서는 이미지 알파 기준 — complete=false 이므로 상자 폴백: 오른쪽 198 → 98 */
  btn.classList.add('is-cutout'); btn.setAttribute('data-hero-kind', 'cutout');
  assert.equal(w.jisuHeroGap.endX('pitch'), 98, '컷아웃(폴백) endX 가 이미지 상자 오른쪽 끝이 아니다');
  /* 폴라로이드로 전환 → 회전 외곽 210.5 → 헤더 기준 110.5 */
  btn.classList.remove('is-cutout'); btn.classList.add('is-polaroid-hero'); btn.setAttribute('data-hero-kind', 'photo');
  assert.equal(w.jisuHeroGap.endX('pitch'), 110.5, '폴라로이드 회전 외곽 기준 endX 가 110.5 가 아니다');
  const vals = w.jisuHeroGap.recompute();
  assert.equal(vals[0], '110.5px');
});
