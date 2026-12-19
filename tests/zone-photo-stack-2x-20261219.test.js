// 실행: node --test tests/zone-photo-stack-2x-20261219.test.js
// 2026-12-19 지도 버튼 사진 썸네일 배지(.jisu-zone-photo-stack) 2배 — 수뽕 님 #54297 · #54315 "모든버튼에 적용해야되"
//   .jisu-zone-photo-stack 64×52 (top -36 · left -24) · .jisu-zps-card 48×44 (radius 11 · border 2px)
//   뒤 카드 translate 2배(12,-6 / 22,-12) · 모바일(≤768px)·worker-zone-only 숨김 그대로
//   .hotspot-pill overflow:visible 유지(배지가 버튼 밖으로 나와도 잘리지 않음) · 14개 구역 버튼 모두 대상.
// 2026-12-19 추가 — 수뽕 님 #54591 "모바일에서 1.5배로 해줘"
//   모바일 가로·터치 기기(769~1024px 또는 (hover:none) and (pointer:coarse)): 카드 36×33(1배 24×22의 1.5배)
//   스택 48×39 · top -27 · left -18 · radius 8 · border 1.5px rgba(255,255,255,0.78)
//   뒤 카드 translate(9,-4.5) / (16.5,-9) · PC 데스크탑은 위 2배(48×44) 그대로 · 세로 ≤768px 숨김 그대로.
const fs = require('fs');
const path = require('path');
const assert = require('assert/strict');
const { test } = require('node:test');

const FILE = path.join(__dirname, '..', 'JISU', 'index.html');
const html = fs.readFileSync(FILE, 'utf8');

test('① .jisu-zone-photo-stack 2배 크기·위치', () => {
  assert.match(html, /\.jisu-zone-photo-stack \{\s*position: absolute; top: -36px; left: -24px; width: 64px; height: 52px;/);
  assert.match(html, /\.jisu-zone-photo-stack \.jisu-zps-card \{\s*position: absolute; left: 0; top: 0; width: 48px; height: 44px;\s*border-radius: 11px; border: 2px solid rgba\(255,255,255,0\.78\);/);
  assert.ok(!/\.jisu-zone-photo-stack[^{]*\{[^}]*width:\s*32px/.test(html), '예전 32px 규격이 남아 있으면 안 된다');
  assert.ok(!/\.jisu-zps-card[^{]*\{[^}]*width:\s*24px/.test(html), '예전 24px 카드 규격이 남아 있으면 안 된다');
});

test('② 뒤 카드 겹침 transform 도 2배', () => {
  assert.match(html, /\.jisu-zone-photo-stack\.n2 \.jisu-zps-card\.i1 \{[^}]*transform: translate\(12px, -6px\) rotate\(8deg\);/);
  assert.match(html, /\.jisu-zone-photo-stack\.n3 \.jisu-zps-card\.i2 \{[^}]*transform: translate\(22px, -12px\) rotate\(13deg\);/);
  assert.match(html, /\.jisu-zone-photo-stack\.n3 \.jisu-zps-card\.i1 \{[^}]*transform: translate\(12px, -6px\) rotate\(6deg\);/);
  assert.match(html, /\.jisu-zone-photo-stack\.n2 \.jisu-zps-card\.i0 \{ z-index: 3; transform: rotate\(-5deg\); \}/);
  assert.match(html, /\.jisu-zone-photo-stack\.n3 \.jisu-zps-card\.i0 \{ z-index: 3; transform: rotate\(-6deg\); \}/);
});

test('③ 숨김 규칙(모바일 ≤768px · worker-zone-only) 유지 · overflow:visible 유지', () => {
  assert.ok(html.includes('html.worker-zone-only .jisu-zone-photo-stack { display: none !important; }'));
  assert.ok(html.includes('@media (max-width: 768px) { .jisu-zone-photo-stack { display: none !important; } }'));
  assert.ok(html.includes('.hotspot-pill { overflow: visible !important; }'));
  // 상위 컨테이너가 배지를 잘라내지 않도록 prod-grid·hotspot-wrapper 에 overflow:hidden 이 없다
  assert.ok(!/\.prod-grid\s*\{[^}]*overflow\s*:\s*hidden/.test(html), '.prod-grid 가 overflow:hidden 이면 안 된다');
  assert.ok(!/\.hotspot-wrapper\s*\{[^}]*overflow\s*:\s*hidden/.test(html), '.hotspot-wrapper 가 overflow:hidden 이면 안 된다');
});

test('④ 전 구역 .hotspot-pill[data-toggle-zone] 14개 버튼 (출고·입고·피치·환경·포장2/3·생산 A~H)', () => {
  const zones = [...html.matchAll(/<button[^>]*class="hotspot-pill[^"]*"[^>]*data-toggle-zone="([^"]+)"/g)].map(m => m[1]);
  const want = ['production-a', 'production-b', 'production-c', 'production-d', 'production-e', 'production-f', 'production-g', 'production-h',
    'environment', 'outbound', 'inbound', 'packaging', 'packaging-d', 'pitch'];
  want.forEach(z => assert.ok(zones.includes(z), '누락된 구역 버튼: ' + z));
  assert.equal(zones.length, 14, 'hotspot-pill[data-toggle-zone] 버튼이 14개가 아니다: ' + zones.length);
  // 배지 부착 스크립트가 모든 .hotspot-pill[data-toggle-zone] 를 순회한다
  assert.ok(html.includes("document.querySelectorAll('.hotspot-pill[data-toggle-zone]')"));
});

test('⑤ 모바일 가로·터치 기기 1.5배(36×33) 미디어 규칙 · PC 2배는 그대로', () => {
  const m = html.match(/@media \(hover: none\) and \(pointer: coarse\), \(min-width: 769px\) and \(max-width: 1024px\) \{([\s\S]*?)\n    \}/);
  assert.ok(m, '모바일 가로·터치 기기 미디어 블록이 있다');
  const block = m[1];
  assert.match(block, /\.jisu-zone-photo-stack \{\s*top: -27px; left: -18px; width: 48px; height: 39px;/);
  assert.match(block, /\.jisu-zone-photo-stack \.jisu-zps-card \{\s*width: 36px; height: 33px;\s*border-radius: 8px; border: 1\.5px solid rgba\(255,255,255,0\.78\);/);
  assert.match(block, /\.jisu-zone-photo-stack\.n2 \.jisu-zps-card\.i1 \{ transform: translate\(9px, -4\.5px\) rotate\(8deg\); \}/);
  assert.match(block, /\.jisu-zone-photo-stack\.n3 \.jisu-zps-card\.i2 \{ transform: translate\(16\.5px, -9px\) rotate\(13deg\); \}/);
  assert.match(block, /\.jisu-zone-photo-stack\.n3 \.jisu-zps-card\.i1 \{ transform: translate\(9px, -4\.5px\) rotate\(6deg\); \}/);
  // 1.5배 블록은 기본(2배) 규칙 뒤에, 숨김 규칙(≤768px) 앞에 온다
  const iBase = html.indexOf('.jisu-zone-photo-stack {\n      position: absolute; top: -36px; left: -24px; width: 64px; height: 52px;');
  const iMedia = html.indexOf('@media (hover: none) and (pointer: coarse), (min-width: 769px) and (max-width: 1024px)');
  const iHide768 = html.indexOf('@media (max-width: 768px) { .jisu-zone-photo-stack { display: none !important; } }');
  assert.ok(iBase >= 0 && iMedia > iBase && iHide768 > iMedia, '순서: 기본 2배 → 1.5배 미디어 → ≤768px 숨김');
  // 회전각·뒤 카드 불투명도는 바꾸지 않는다(1.5배 블록에 opacity 없음)
  assert.ok(!/opacity/.test(block));
});
