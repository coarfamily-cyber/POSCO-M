const fs = require('node:fs');
const path = require('node:path');
const assert = require('node:assert/strict');
const { test } = require('node:test');

const ROOT = path.join(__dirname, '..');
const JISU = path.join(ROOT, 'JISU');
const html = fs.readFileSync(path.join(JISU, 'index.html'), 'utf8');
const css = (html.match(/<style id="jisu-chief-3d-style">([\s\S]*?)<\/style>/) || ['', ''])[1];
const webpCss = css.slice(css.indexOf('/* === 배경 투명 WebP'));
const button = (html.match(/<button[^>]*id="jisuChiefBtn"[\s\S]*?<\/button>/) || [''])[0];

test('평소·이월 상태는 가이드의 투명 WebP 두 장을 쓴다', () => {
  assert.ok(button, '#jisuChiefBtn 마크업이 없다');
  assert.match(button, /class="jcb-hero jcb-normal-img" src="\.\/assets\/mascot-normal\.webp\?v=202612060224"/);
  assert.match(button, /class="jcb-hero jcb-angry-img" src="\.\/assets\/mascot-angry\.webp\?v=202612060224"/);
  assert.doesNotMatch(button, /<video\b|jcb-carry-video|jcb-dhero|jcb-mhero/);
  assert.match(webpCss, /\.jcb-angry-img\{display:none !important;\}/);
  assert.match(webpCss, /\.is-angry \.jcb-normal-img\{display:none !important;\}/);
  assert.match(webpCss, /\.is-angry \.jcb-angry-img\{display:block !important;/);
});

test('PC·모바일 캐릭터 버튼과 표시 이미지는 모두 124×102px이다', () => {
  assert.match(webpCss, /#jisuChiefBtn\{[\s\S]*?width:124px !important; height:102px !important;[\s\S]*?min-width:124px !important; min-height:102px !important;/);
  assert.match(webpCss, /#jisuChiefBtn \.jcb-stage\{[^}]*width:124px !important; height:102px !important/);
  assert.match(webpCss, /#jisuChiefBtn \.jcb-hero\{[\s\S]*?width:124px !important; height:102px !important;[\s\S]*?object-fit:contain !important/);
  assert.match(webpCss, /@media \(max-width:900px\), \(max-width:430px\)[\s\S]*?width:124px !important; height:102px !important/);
});

test('이월 새로고침은 기존 집계를 유지하면서 캐릭터 상태만 동기화한다', () => {
  const refresh = (html.match(/function refresh\(\)\{[^\n]*window\.jisuCarryRefresh=refresh/) || [''])[0];
  assert.match(html, /function refresh\(\)\{ const q=queue\(\)\.length\+openCarry\(\)\.length/);
  assert.match(html, /cb\.classList\.toggle\('is-angry',q>0\)/);
  assert.match(html, /window\.jisuCarryRefresh=refresh/);
  assert.ok(!refresh || refresh.includes('is-angry'));
  const mood = (html.match(/function syncChiefMood\(\)\{[\s\S]*?\n  \}/) || [''])[0];
  assert.match(mood, /hb\.classList\.contains\('has-pending'\)/);
  assert.match(mood, /btn\.classList\.toggle\('is-angry', angry\)/);
  assert.doesNotMatch(mood, /hb\.classList\.(?:add|remove|toggle)/);
  assert.doesNotMatch(mood, /\.play\(|\.pause\(/);
});

test('도킹은 해제되고 캐릭터 버튼·말풍선 접근성 연결은 유지된다', () => {
  const dock = (html.match(/function syncChiefDock\(\)\{[\s\S]*?\n  \}/) || [''])[0];
  assert.match(dock, /classList\.remove\('is-docked-top', 'is-docked-mobile'\)/);
  assert.match(dock, /btnHomeWrap\.insertBefore\(btn, btnHomeWrap\.firstChild\)/);
  assert.doesNotMatch(dock, /appendChild|classList\.add/);
  assert.match(button, /aria-label="지수 비서실장 열기"/);
  assert.match(button, /aria-controls="chiefBubble"/);
});

test('다운로드된 WebP 자산은 원본 크기와 RIFF·WEBP 형식을 유지한다', () => {
  const normal = fs.readFileSync(path.join(JISU, 'assets', 'mascot-normal.webp'));
  const angry = fs.readFileSync(path.join(JISU, 'assets', 'mascot-angry.webp'));
  for (const [name, bytes] of [['normal', normal], ['angry', angry]]) {
    assert.equal(bytes.toString('ascii', 0, 4), 'RIFF', name + ' RIFF 헤더가 아니다');
    assert.equal(bytes.toString('ascii', 8, 12), 'WEBP', name + ' WEBP 형식이 아니다');
  }
  assert.equal(normal.length, 12754);
  assert.equal(angry.length, 874692);
});