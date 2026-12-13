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
  assert.match(button, /class="jcb-hero jcb-normal-img" src="\.\/assets\/mascot-normal\.webp\?v=\d{12}"/);
  assert.match(button, /class="jcb-hero jcb-angry-img" src="\.\/assets\/mascot-angry\.webp\?v=\d{12}"/);
  assert.doesNotMatch(button, /<video\b|jcb-carry-video|jcb-dhero|jcb-mhero/);
  assert.match(webpCss, /\.jcb-angry-img\{display:none !important;\}/);
  assert.match(webpCss, /\.is-angry \.jcb-normal-img\{display:none !important;\}/);
  assert.match(webpCss, /\.is-angry \.jcb-angry-img\{display:block !important;/);
});

test('PC·모바일 캐릭터 버튼과 표시 이미지는 모두 157×129px이다', () => {
  assert.match(webpCss, /#jisuChiefBtn\{[\s\S]*?width:157px !important; height:129px !important;[\s\S]*?min-width:157px !important; min-height:129px !important;/);
  assert.match(webpCss, /#jisuChiefBtn \.jcb-stage\{[^}]*width:157px !important; height:129px !important/);
  assert.match(webpCss, /#jisuChiefBtn \.jcb-hero\{[\s\S]*?width:157px !important; height:129px !important;[\s\S]*?object-fit:contain !important/);
  assert.match(webpCss, /@media \(max-width:900px\), \(max-width:430px\)[\s\S]*?width:157px !important; height:129px !important/);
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

test('다운로드된 WebP 자산은 RIFF·WEBP 형식을 지키고, 화난 캐릭터는 애니메이션을 유지한다', () => {
  const normal = fs.readFileSync(path.join(JISU, 'assets', 'mascot-normal.webp'));
  const angry = fs.readFileSync(path.join(JISU, 'assets', 'mascot-angry.webp'));
  for (const [name, bytes] of [['normal', normal], ['angry', angry]]) {
    assert.equal(bytes.toString('ascii', 0, 4), 'RIFF', name + ' RIFF 헤더가 아니다');
    assert.equal(bytes.toString('ascii', 8, 12), 'WEBP', name + ' WEBP 형식이 아니다');
  }
  /* 2026-12-06 수뽕 님 지시 "이월 없을때 지수캐릭터 및 모션": 평소(이월 0건) 캐릭터를
     안경 올리는 모션(280×280 · 12프레임 · 6초 대기 → 1.4초 톡 올리기 반복)으로 교체했다. */
  /* 2026-12-13 수뽕 님 지시 — 구릿빛 피부 보정본으로 교체(프레임 12개 유지). 바이트 수는 고정하지 않는다. */
  /* 2026-12-13 수뽕 님 #47396 "이미지가 겹쳐보이는데" — 12프레임 중 1·2·4·7·9·10번이 엄지 척 ↔ 안경 만지기 두 포즈를
     크로스페이드로 섞어 반투명 팔 잔상이 겹쳐 보였다. 잔상이 전혀 없는 0번 프레임(엄지 척)만 단일 프레임으로 다시 저장했다
     (280×280·투명). 그래서 이제 ANMF(애니메이션) 청크가 0개이고 용량도 6만 바이트 아래로 내려간다. */
  assert.ok(normal.length > 20000 && normal.length < 200000, '평소 캐릭터 WebP 크기: ' + normal.length);
  let normalFrames = 0;
  for (let i = 0; i < normal.length - 4; i++) if (normal.toString('ascii', i, i + 4) === 'ANMF') normalFrames++;
  assert.equal(normalFrames, 0, '평소 캐릭터가 아직 여러 프레임이다(잔상 겹침 재발 위험, 프레임 ' + normalFrames + ')');
  /* 2026-12-06: 양쪽 귀 김 구름이 캔버스 좌우에서 직선으로 잘리던 것을 좌우 34px·상단 5px 투명 패딩
     (373×220)으로 풀어 다시 저장했다 — 크기는 늘고 프레임 수는 그대로(애니메이션 WebP). */
  assert.ok(angry.length > 200000 && angry.length < 3000000, '화난 캐릭터 WebP 크기: ' + angry.length);
  let frames = 0;
  for (let i = 0; i < angry.length - 4; i++) if (angry.toString('ascii', i, i + 4) === 'ANMF') frames++;
  assert.ok(frames >= 2, '화난 캐릭터가 애니메이션 WebP 가 아니다(프레임 ' + frames + ')');
});