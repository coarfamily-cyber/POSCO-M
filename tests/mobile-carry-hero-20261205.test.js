const fs = require('node:fs');
const path = require('node:path');
const assert = require('node:assert/strict');
const { test } = require('node:test');
const html = fs.readFileSync(path.join(__dirname, '..', 'JISU', 'index.html'), 'utf8');
const css = (html.match(/<style id="jisu-chief-3d-style">([\s\S]*?)<\/style>/) || ['', ''])[1];
const webpCss = css.slice(css.indexOf('/* === 배경 투명 WebP'));
const button = (html.match(/<button[^>]*id="jisuChiefBtn"[\s\S]*?<\/button>/) || [''])[0];

test('모바일·데스크톱은 같은 투명 WebP 캐릭터 세 장(평소·이상감지·이월)을 사용한다', () => {
  assert.ok(button, '캐릭터 버튼이 없다');
  assert.match(button, /jcb-normal-img[^>]*mascot-normal\.webp/);
  assert.match(button, /jcb-detect-img[^>]*mascot-detect\.webp/);
  assert.match(button, /jcb-angry-img[^>]*mascot-angry\.webp/);
  assert.doesNotMatch(button, /<video\b|jisu-carry-over\.mp4/);
  assert.equal((button.match(/<img\b/g) || []).length, 3);
});

test('모든 화면 크기에서 버튼·스테이지·이미지가 157×129px로 고정된다', () => {
  assert.match(webpCss, /#jisuChiefBtn\{[\s\S]*?width:157px !important; height:129px !important/);
  assert.match(webpCss, /#jisuChiefBtn \.jcb-stage\{[^}]*width:157px !important; height:129px !important/);
  assert.match(webpCss, /#jisuChiefBtn \.jcb-hero\{[\s\S]*?object-fit:contain !important/);
  assert.match(webpCss, /@media \(max-width:900px\), \(max-width:430px\)[\s\S]*?width:157px !important; height:129px !important/);
});

test('이월 버튼 풀폭과 말풍선 접근성 연결을 유지한다', () => {
  assert.match(webpCss, /#sideToolsRow\{[^}]*width:100% !important/);
  assert.match(webpCss, /#sideToolsRow \.carry-tool-btn\{[^}]*width:100% !important/);
  assert.match(button, /aria-expanded="false"/);
  assert.match(button, /aria-controls="chiefBubble"/);
  assert.match(html, /#chiefBubble\{width:calc\(100vw - 24px\); max-width:396px; height:auto;\}/);
});

test('이월 수가 0보다 크면 화난 WebP가 보이고 0이면 평소 이미지로 돌아간다', () => {
  assert.match(webpCss, /\.jcb-angry-img\{display:none !important;\}/);
  assert.match(webpCss, /\.is-angry \.jcb-normal-img\{display:none !important;\}/);
  assert.match(webpCss, /\.is-angry \.jcb-angry-img\{display:block !important;/);
  assert.match(html, /cb\.classList\.toggle\('is-angry',q>0\)/);
  assert.match(html, /window\.jisuCarryRefresh=refresh/);
  const mood = (html.match(/function syncChiefMood\(\)\{[\s\S]*?\n  \}/) || [''])[0];
  assert.match(mood, /hb\.classList\.contains\('has-pending'\)/);
  assert.doesNotMatch(mood, /hb\.classList\.(?:add|remove|toggle)/);
});

test('캐릭터는 도킹되지 않고 원래 제목줄에 남아 말풍선을 연다', () => {
  const dock = (html.match(/function syncChiefDock\(\)\{[\s\S]*?\n  \}/) || [''])[0];
  assert.match(dock, /classList\.remove\('is-docked-top', 'is-docked-mobile'\)/);
  assert.match(dock, /btnHomeWrap\.insertBefore\(btn, btnHomeWrap\.firstChild\)/);
  assert.doesNotMatch(dock, /appendChild|classList\.add/);
  assert.match(button, /aria-label="지수 비서실장 열기"/);
});