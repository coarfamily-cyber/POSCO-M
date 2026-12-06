const fs = require('node:fs');
const path = require('node:path');
const assert = require('node:assert/strict');
const { test } = require('node:test');
const html = fs.readFileSync(path.join(__dirname, '..', 'JISU', 'index.html'), 'utf8');
const css = (html.match(/<style id="jisu-chief-3d-style">([\s\S]*?)<\/style>/) || ['', ''])[1];
const webpCss = css.slice(css.indexOf('/* === 배경 투명 WebP'));

test('PC·모바일에서 이월 버튼은 전체 폭, 캐릭터는 공통 크기를 유지한다', () => {
  assert.ok(webpCss, 'WebP 레이아웃 규칙을 찾지 못했다');
  assert.match(webpCss, /#sideToolsRow\{[^}]*display:grid !important; grid-template-columns:1fr !important; width:100% !important;\}/);
  assert.match(webpCss, /#sideToolsRow \.carry-tool-btn\{[^}]*width:100% !important/);
  /* 2026-12-06 수뽕 님 "안눌러도 커져있는 이미지 크기로 키워줘" — 136×112 → 157×129 로 올렸다
     (8c32c41). 이 테스트는 그 값을 따라간다 — PC·모바일이 같은 칸을 쓴다. */
  assert.match(webpCss, /#jisuChiefBtn\{[\s\S]*?width:157px !important; height:129px !important/);
  assert.match(webpCss, /#jisuChiefBtn \.jcb-stage\{[^}]*width:157px !important; height:129px !important/);
  assert.match(webpCss, /@media \(max-width:900px\), \(max-width:430px\)[\s\S]*?#sideToolsRow \.carry-tool-btn\{[^}]*width:100% !important/);
  const dock = (html.match(/function syncChiefDock\(\)\{[\s\S]*?\n  \}/) || [''])[0];
  assert.match(dock, /btnHomeWrap\.insertBefore\(btn, btnHomeWrap\.firstChild\)/);
  assert.doesNotMatch(dock, /rowEl\.appendChild\(btn\)|document\.body\.appendChild\(btn\)/);
});