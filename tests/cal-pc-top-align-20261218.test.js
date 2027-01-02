// 실행: node --test tests/cal-pc-top-align-20261218.test.js
// 2026-12-18 수뽕 님 지시(PC 달력 창 추가 수정):
//   ① PC 데스크탑에서 .cal-box 상단 모서리를 왼쪽 사이드바(aside.cmdSide) 상단 높이에 맞춤 —
//      아래쪽 끝은 그대로 두고 위로만 높이를 늘린다(모바일 ≤900px 레이아웃 불변).
//   ② 달력 창 오른쪽 위 모서리 닫기(×)를 스크롤해도 항상 보이게 고정하고, 헤더의 기존 × 는 PC 에서만 숨긴다.
const fs = require('fs');
const path = require('path');
const assert = require('assert/strict');
const { test } = require('node:test');

const ROOT = path.join(__dirname, '..');
const HTML = fs.readFileSync(path.join(ROOT, 'JISU', 'index.html'), 'utf8');
const STYLE = (HTML.match(/<style id="cal-pc-top-align-20261218">([\s\S]*?)<\/style>/) || [])[1] || '';

test('① PC 달력 상단 정렬 CSS — 사이드바 상단(--side-t)에 맞추고 아래 끝은 유지 · 모바일 미적용', () => {
  assert.equal(HTML.split('<style id="cal-pc-top-align-20261218">').length - 1, 1, 'PC 달력 정렬 스타일 블록이 없거나 중복');
  assert.ok(STYLE.includes('top: var(--side-t, var(--map-t)) !important;'), '달력 모달 top 을 사이드바 상단에 맞추지 않는다');
  assert.ok(STYLE.includes('height: calc(var(--map-t) + var(--map-h) - var(--side-t, var(--map-t))) !important;'), '아래 끝(--map-t + --map-h) 유지 계산이 없다');
  assert.ok(STYLE.includes('padding-top: 0 !important;'), '상단 패딩 제거가 없다');
  assert.ok(STYLE.includes('align-items: flex-start !important;'), '상단 정렬이 없다');
  assert.ok(STYLE.includes('max-height: calc((var(--map-t) + var(--map-h) - var(--side-t, var(--map-t)) - 12px) / var(--ui-z, 1)) !important;'), '.cal-box 최대 높이 계산이 없다');
  assert.ok(!/html body\.map-modals #calModal\.cal-modal\{[\s\S]*?top: var\(--side-t/.test(STYLE.replace(/@media \(min-width:901px\)\{[\s\S]*/g, '')), 'PC 미디어쿼리 밖에 적용되면 모바일 레이아웃이 바뀐다');
  assert.match(STYLE, /@media \(min-width:901px\)\{\s*html body\.map-modals #calModal\.cal-modal\{/, 'PC(≥901px) 미디어쿼리 안에서만 적용해야 한다');
});

test('① fit() 가 --side-t 를 사이드바 상단으로 설정', () => {
  assert.match(HTML, /const side=document\.getElementById\('cmdSide'\);[\s\S]*?root\.style\.setProperty\('--side-t',Math\.round\(sr\.top\)\+'px'\);/, 'fit() 에서 --side-t 를 설정하지 않는다');
});

test('② 오른쪽 위 모서리 닫기 × — PC 에서 스크롤해도 고정 · 기존 헤더 × 는 PC 에서만 숨김 · 클릭 연결', () => {
  assert.match(HTML, /<div id="calModal" class="cal-modal" hidden><div class="cal-box"[^>]*>\s*<!--[^>]*-->\s*<div class="cal-corner-wrap"><button type="button" class="cal-corner-close" id="calCornerClose" aria-label="달력 닫기" title="닫기">✕<\/button><\/div>\s*<div class="cal-head">/, '달력 창 첫 자식으로 모서리 닫기 버튼이 없다');
  assert.match(STYLE, /#calModal \.cal-corner-wrap\{\s*display:none; \}/, '기본(모바일)에서 모서리 버튼을 숨기지 않는다');
  assert.match(STYLE, /#calModal \.cal-corner-wrap\{\s*display:flex; position:sticky; top:10px; height:0; z-index:30;/, '모서리 버튼이 sticky 로 고정되지 않는다');
  assert.match(STYLE, /#calModal \.cal-corner-close\{[\s\S]*?color:#1e1b18 !important;[\s\S]*?background: #f5f2eb !important/, '차콜 × + 리넨 베이지 톤이 아니다');
  assert.match(STYLE, /#calModal \.cal-head \.cal-close\{ display:none !important; \}/, '헤더의 기존 × 를 PC 에서 숨기지 않아 두 개가 겹쳐 보인다');
  assert.match(HTML, /if\(\$\('calCornerClose'\)\) \$\('calCornerClose'\)\.addEventListener\('click',close\);/, '모서리 닫기 버튼에 기존 닫기(close)가 연결되지 않았다');
  assert.match(HTML, /\$\('calClose'\)\.addEventListener\('click',close\);/, '기존 헤더 닫기 버튼 연결이 깨졌다');
});
