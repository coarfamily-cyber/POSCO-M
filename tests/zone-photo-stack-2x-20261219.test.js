// 실행: node --test tests/zone-photo-stack-2x-20261219.test.js
// 2026-12-19 지도 버튼 사진 썸네일 배지(.jisu-zone-photo-stack) 2배 — 수뽕 님 #54297 · #54315 "모든버튼에 적용해야되"
//   .jisu-zone-photo-stack 64×52 (top -36 · left -24) · .jisu-zps-card 48×44 (radius 11 · border 2px)
//   뒤 카드 translate 2배(12,-6 / 22,-12) · 모바일(≤768px)·worker-zone-only 숨김 그대로
//   .hotspot-pill overflow:visible 유지(배지가 버튼 밖으로 나와도 잘리지 않음) · 14개 구역 버튼 모두 대상.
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
