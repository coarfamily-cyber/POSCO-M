// 실행: node --test tests/cal-no-rect-bg-20261219.test.js
// 2026-12-19 POSCO-M 달력 뒷면 지도 사각형 경계 제거
//   #calModal.cal-modal 배경 rgba(12,8,6,.30) → transparent (지도 사각형 영역만 30% 어두워지던 딤 제거)
//   .cal-box 라이트 샌드 글래스·모서리 닫기·사이드바 상단 정렬·모바일 레이아웃·다른 모달은 그대로.
const fs = require('fs');
const path = require('path');
const assert = require('assert/strict');
const { test } = require('node:test');

const FILE = path.join(__dirname, '..', 'JISU', 'index.html');
const html = fs.readFileSync(FILE, 'utf8');
const block = (html.match(/<style id="cal-sand-lime-theme">([\s\S]*?)<\/style>/) || [])[1] || '';

test('① #calModal.cal-modal 배경은 transparent — 딤 사각형 규칙 제거', () => {
  assert.equal(html.split('#calModal.cal-modal{ background: transparent !important; }').length - 1, 1, 'transparent 규칙이 정확히 1개여야 한다');
  assert.ok(block.includes('#calModal.cal-modal{ background: transparent !important; }'), 'cal-sand-lime-theme 블록 안에 있어야 한다');
  assert.ok(!/#calModal\.cal-modal\{[^}]*background:\s*rgba\(12,\s*8,\s*6,\s*\.30\)/.test(html), '예전 30% 딤 배경 규칙이 남아 있으면 안 된다');
  assert.ok(!/body\.map-modals\s+#calModal[^\{]*\{[^}]*background\s*:/i.test(html), 'map-modals 달력 규칙이 배경을 다시 칠하면 안 된다');
});

test('② .cal-box 라이트 샌드 글래스·달력 정렬·모바일 레이아웃은 그대로', () => {
  assert.match(block, /#calModal \.cal-box\{[\s\S]*?linear-gradient\(180deg, rgba\(218,204,190,\.76\) 0%, rgba\(197,181,165,\.78\) 48%, rgba\(176,158,142,\.80\) 100%\) !important/);
  assert.match(block, /#calModal \.cal-box\{[\s\S]*?backdrop-filter: blur\(28px\) saturate\(140%\) !important/);
  assert.match(block, /#calModal \.cal-box\{[\s\S]*?box-shadow:[\s\S]*?0 30px 70px rgba\(30,20,12,\.38\)/);
  assert.ok(html.includes('<style id="cal-pc-top-align-20261218">'), 'PC 상단 정렬 스타일 블록 유지');
  assert.match(html, /html body\.map-modals #calModal\.cal-modal\{\s*top: var\(--side-t, var\(--map-t\)\) !important;/);
  assert.match(html, /html body\.map-modals #calModal\.cal-modal > \.cal-box\{\s*max-height: calc\(\(var\(--map-t\) \+ var\(--map-h\) - var\(--side-t, var\(--map-t\)\) - 12px\) \/ var\(--ui-z, 1\)\) !important;/);
  assert.ok(html.includes('@media (min-width:901px){'), 'PC 미디어 쿼리 유지');
  assert.match(html, /#calModal \.cal-head \.cal-close\{ display:none !important; \}/, 'PC 헤더 × 숨김 유지');
  assert.match(html, /#calModal \.cal-corner-close\{[\s\S]*?pointer-events:auto; width:34px; height:34px;/);
});

test('③ 다른 모달·공통 map-modals 규칙은 건드리지 않았다', () => {
  assert.ok(html.includes('body.map-modals :is(#loginModal,#calModal,#detailModal,#jisuNote,.rv-modal,#perfModal){inset:auto !important;left:var(--map-l) !important;top:var(--map-t) !important;width:var(--map-w) !important;height:var(--map-h) !important;padding:12px !important;border-radius:var(--map-r,0px);overflow:hidden;}'));
  assert.ok(html.includes('.cal-modal{background:rgba(5,8,14,.32) !important;backdrop-filter:none !important;}'), '기본 .cal-modal(비 ID) 규칙은 그대로');
  // 다른 모달 배경은 cal-sand-lime-theme 블록에서 바뀌지 않는다
  assert.ok(!/#(loginModal|detailModal|jisuNote|perfModal)[^{}]*\{[^}]*background:\s*transparent/i.test(block), '다른 모달 배경을 transparent 로 바꾸지 않는다');
  assert.ok(!/\.rv-modal[^{}]*\{[^}]*background:\s*transparent/i.test(block));
});
