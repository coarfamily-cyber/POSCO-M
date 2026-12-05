const fs = require('node:fs');
const path = require('node:path');
const assert = require('node:assert/strict');
const { test } = require('node:test');

const ROOT = path.join(__dirname, '..');
const JISU = path.join(ROOT, 'JISU');
const html = fs.readFileSync(path.join(JISU, 'index.html'), 'utf8');
const css = (html.match(/<style id="jisu-chief-3d-style">[\s\S]*?<\/style>/) || [''])[0];

test('평소에는 기존 웃는 이미지가 PC·모바일 기본으로 유지된다', () => {
  assert.match(html, /class="jcb-dhero"><img src="\.\/assets\/jisu-futurem-thumbsup\.png\?v=202612060035"/);
  assert.match(html, /class="jcb-mhero"><img src="\.\/assets\/jisu-futurem-hero\.png\?v=202612060035"/);
  assert.match(css, /#jisuChiefBtn\.is-docked-top:not\(\.is-angry\) \.jcb-dhero\{display:flex !important;\}/);
  assert.match(css, /#jisuChiefBtn\.is-docked-mobile:not\(\.is-angry\) \.jcb-mhero\{display:flex !important/);
});

test('이월 상태에는 제공 MP4를 음소거·반복·인라인 재생하고 기존 정지 angry 그림은 사용하지 않는다', () => {
  assert.match(html, /<video src="\.\/assets\/jisu-carry-over\.mp4\?v=20261206" muted loop playsinline preload="none"/);
  assert.match(css, /#jisuChiefBtn\.is-docked-top\.is-angry \.jcb-carry-video\{display:block !important;\}/);
  assert.match(css, /#jisuChiefBtn\.is-docked-mobile\.is-angry \.jcb-carry-video\{display:block !important;\}/);
  assert.doesNotMatch(html, /class="jcb-(?:d|m)angry"/);
});

test('캐리 영상 원본 MP4가 저장소에 그대로 있고 화면에서 캐릭터 영역만 크롭한다', () => {
  const mp4 = fs.readFileSync(path.join(JISU, 'assets', 'jisu-carry-over.mp4'));
  assert.equal(mp4.toString('ascii', 4, 8), 'ftyp', 'MP4 컨테이너가 아니다');
  assert.ok(mp4.length > 3_000_000, '원본보다 비정상적으로 작은 파일이다');
  assert.match(css, /\.jcb-carry-video video\{position:absolute; left:-180px; top:-35px; width:360px; height:640px/);
});

test('상태 전환은 이월 버튼 집계를 수정하지 않고 MP4 재생·정지를 동기화한다', () => {
  const mood = (html.match(/function syncChiefMood\(\)\{[\s\S]*?\n  \}/) || [''])[0];
  assert.match(mood, /hb\.classList\.contains\('has-pending'\)/);
  assert.match(mood, /btn\.classList\.toggle\('is-angry', angry\)/);
  assert.match(mood, /clip\.play\(\)/);
  assert.match(mood, /clip\.pause\(\)/);
  assert.doesNotMatch(mood, /hb\.classList\.(?:add|remove|toggle)/);
  assert.match(html, /window\.jisuCarryRefresh=refresh/);
});
