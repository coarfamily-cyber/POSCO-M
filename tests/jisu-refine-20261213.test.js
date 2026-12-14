// 실행: node --test tests/jisu-refine-20261213.test.js
// 2026-12-13 수뽕 님 지시 [#47396 · #47460] — 세 가지 다듬기
//   ① "1. 이미지가 겹쳐보이는데." — 지수 캐릭터(assets/mascot-normal.webp)가 12프레임 애니메이션이라
//      엄지 척 ↔ 안경 만지기 두 포즈가 크로스페이드로 섞여 반투명 팔 잔상이 겹쳐 보였다.
//      → 잔상이 전혀 없는 0번 프레임(엄지 척) 하나만 단일 프레임 투명 WebP(280×280)로 다시 저장.
//   ② "2. 비서실장캐릭터가 너무작아 조금만 더 크기키워줘." (레퍼런스 10086…jpg "이미지준거정도 크기로")
//      → #chiefBubble .cb-live-orb PC 58→108px · 폰(≤900px) 46→92px · 초소형(≤400px·낮은 화면) 40→82px
//   ③ "3. 비오는날 눈오는날 … 적용이 제대로 안된거 같은데 … 지도에만 효과 적용"
//      → #mapStage 지도 사진에 비(어둡고 차가운 폭풍 톤)·눈(밝고 하얀 겨울 성에 톤) CSS 필터 +
//        대기 비네팅을 한 단계 진하게. 사이드바·구역 카드·화면 전체 배경(body)은 손대지 않는다.
// 파일·문자열만 본다(운영 Firebase·웹푸시·날씨 API 로 나가지 않는다).
const fs = require('fs');
const path = require('path');
const assert = require('assert/strict');
const { test } = require('node:test');

const ROOT = path.join(__dirname, '..', 'JISU');
const read = (p) => fs.readFileSync(path.join(ROOT, p), 'utf8');
const html = read('index.html');
const BUILD = (html.match(/<meta name="jisu-build" content="(\d{12})">/) || [])[1];
const ASSETS = path.join(ROOT, 'assets');

function block(startMarker, length = 1200) {
  const i = html.indexOf(startMarker);
  assert.notEqual(i, -1, '찾지 못함: ' + startMarker);
  return html.slice(i, i + length);
}

/* ── ① 지수 캐릭터: 잔상 없는 단일 프레임 ─────────────────────────────── */
test('① mascot-normal.webp — 잔상 겹침이 없는 단일 프레임(280×280 · 애니메이션 0)', () => {
  const b = fs.readFileSync(path.join(ASSETS, 'mascot-normal.webp'));
  assert.equal(b.slice(0, 4).toString(), 'RIFF', 'RIFF 헤더가 아니다');
  assert.equal(b.slice(8, 12).toString(), 'WEBP', 'WebP 가 아니다');

  // ANMF = 애니메이션 프레임 청크. 크로스페이드 프레임이 하나라도 있으면 잔상이 다시 겹친다.
  let frames = 0;
  for (let i = 0; i < b.length - 4; i++) if (b.toString('ascii', i, i + 4) === 'ANMF') frames++;
  assert.equal(frames, 0, '아직 여러 프레임이다 — 잔상 겹침 재발(프레임 ' + frames + '개)');

  // 캔버스 280×280 · 투명 배경(알파) 유지
  const fourcc = b.slice(12, 16).toString();
  let w, h;
  if (fourcc === 'VP8X') {
    w = b.readUIntLE(24, 3) + 1; h = b.readUIntLE(27, 3) + 1;
    assert.ok(b[20] & 0x10, '알파 플래그가 없다(투명 누끼 아님)');
  } else if (fourcc === 'VP8L') {
    const bits = b.readUInt32LE(21);
    w = (bits & 0x3fff) + 1; h = ((bits >> 14) & 0x3fff) + 1;
    assert.equal((bits >> 28) & 1, 1, 'VP8L 알파 비트가 없다(투명 누끼 아님)');
  } else {
    throw new Error('지원하지 않는 WebP 청크: ' + fourcc);
  }
  assert.deepEqual([w, h], [280, 280], '캔버스가 280×280 이 아니다: ' + w + '×' + h);

  // 단일 프레임이라도 화질이 무너지지 않을 만큼은 담겨 있어야 한다(빈 파일·깨진 파일 방지)
  assert.ok(b.length > 20000 && b.length < 200000, '파일 크기가 이상하다: ' + b.length);

  // 화면은 새 빌드 꼬리표로 이 파일을 가리킨다
  assert.ok(html.includes('assets/mascot-normal.webp?v=' + BUILD), 'mascot-normal 캐시 꼬리표가 이번 빌드가 아니다');
});

/* ── ② 비서실장 테리어 크기 ─────────────────────────────────────────── */
test('② 비서실장 테리어(#chiefBubble .cb-live-orb)가 레퍼런스 크기로 커졌다', () => {
  const pc = block('  #chiefBubble .cb-live-orb{\n', 400);
  assert.match(pc, /width:108px; height:108px;/, 'PC 크기가 108×108 이 아니다');
  assert.ok(!/width:58px; height:58px/.test(pc), '옛 58px 규칙이 남아 있다');

  const mob = block('    #chiefBubble .cb-live-orb{width:92px; height:92px;}', 60);
  assert.match(mob, /width:92px; height:92px;/, '폰(≤900px) 크기가 92×92 가 아니다');

  const small = block('  @media (max-width:400px){\n    #chiefBubble .cb-live-orb{width:82px; height:82px;}', 120);
  assert.match(small, /width:82px; height:82px;/, '초소형(≤400px) 크기가 82×82 가 아니다');

  const low = block('  @media (max-height:560px){\n    #chiefBubble .cb-live-orb{width:82px; height:82px;}', 120);
  assert.match(low, /width:82px; height:82px;/, '세로가 낮은 화면 크기가 82×82 가 아니다');
  assert.ok(!/cb-live-orb\{width:40px; height:40px;\}/.test(html), '옛 40px 규칙이 남아 있다');

  // 캐릭터는 테리어 그대로 — 오브 배경 규칙은 바뀌지 않았다
  assert.ok(html.includes('background:url("./assets/chief-terrier.webp?v=' + BUILD + '") center center / contain no-repeat'),
    '오브가 테리어 그림을 가리키지 않는다');
});

/* ── ③ 지도 전용 비·눈 톤 ───────────────────────────────────────────── */
test('③ 비·눈이면 지도 사진(#mapStage > img.map-bg)에만 톤 필터가 걸린다', () => {
  const css = block('    #mapStage > img.map-bg{ transition: filter .6s ease; }', 1100);
  assert.match(css, /html\[data-map-style="1"\] #mapStage\[data-weather="rain"\] > img\.map-bg\{\s*filter: brightness\(\.78\) contrast\(1\.08\) saturate\(\.86\);/,
    '비 폭풍 톤 필터(밝기 .78 · 대비 1.08 · 채도 .86)가 없다');
  assert.match(css, /html\[data-map-style="1"\] #mapStage\[data-weather="snow"\] > img\.map-bg\{\s*filter: brightness\(1\.06\) contrast\(\.95\) saturate\(\.72\);/,
    '눈 겨울 톤 필터(밝기 1.06 · 대비 .95 · 채도 .72)가 없다');
  assert.match(css, /html\[data-map-style="1"\] #mapStage\[data-weather="clear"\] > img\.map-bg\{ filter: none; \}/, '맑음에서 필터가 꺼지지 않는다');
  assert.match(css, /transition: filter \.6s ease/, '톤 전환이 부드럽지 않다');
  // 4K UHD 톤(#jisu-4k-uhd-css: 아이디 선택자)을 이기는지 — 비·눈 선택자 특정도가 더 높아야 한다
  assert.ok(html.indexOf('#mapStage > img.map-bg {\n    image-rendering: auto;') > 0, '4K UHD 톤 규칙이 사라졌다(회귀 확인 필요)');

  // 필터 대상은 지도 카드 안 사진 하나뿐 — body·사이드바·구역 카드에는 날씨 톤이 없다
  const weatherSelectors = [...html.matchAll(/([^{}]*\[data-weather[^{}]*)\{/g)].map((m) => m[1].trim())
    .filter((sel) => /^(html|\.|#)/.test(sel));   /* JS 주석·코드가 섞이지 않게 CSS 선택자만 본다 */
  assert.ok(weatherSelectors.length >= 5, '날씨 상태 선택자가 너무 적다(' + weatherSelectors.length + ')');
  weatherSelectors.forEach((sel) => {
    assert.ok(/^(html\[data-map-style="1"\] #mapStage|\.map-stage|#mapStage)(\[data-weather|\s*[>])/.test(sel),
      '지도 밖 요소에 날씨 상태가 걸렸다: ' + sel.slice(0, 120));
  });
  assert.ok(!/body\[data-weather|\.zone-card\[data-weather|\.cmd-side\[data-weather/.test(html),
    'body·구역 카드·사이드바에 날씨 상태가 붙었다');
  assert.match(html, /--nv-forest\) url\('\.\/assets\/forest-bg\.jpg\?v=\d{12}'\) center center \/ cover no-repeat fixed !important/,
    '화면 전체 배경(숲 판)이 그대로가 아니다');

  // 비·눈 비네팅은 전보다 진해졌다(비 가장자리 .52 → .66 / 눈 가장자리 .38 → .54)
  assert.match(html, /\.map-stage\[data-weather="rain"\] > \.atmo-overlay\{[\s\S]{0,240}?rgba\(2,10,24,\.66\)/,
    '비 비네팅이 진해지지 않았다');
  assert.match(html, /\.map-stage\[data-weather="snow"\] > \.atmo-overlay\{[\s\S]{0,320}?rgba\(240,249,255,\.54\)/,
    '눈 성에 비네팅이 진해지지 않았다');

  // 오버레이·캔버스·번개는 그대로 지도 안에서만, 클릭은 통과
  assert.match(html, /\.map-stage > \.weather-fx\{[\s\S]*?pointer-events: none; z-index: 3;/, '캔버스 클릭 통과/z 순서가 바뀌었다');
  assert.match(html, /\.map-stage > \.lightning-flash\{[\s\S]*?pointer-events: none; z-index: 4;/, '번개 클릭 통과/z 순서가 바뀌었다');
});

test('④ 1안·2안 모두 지도 그림은 그대로 — 톤은 필터로만 입힌다', () => {
  const js = block('  var PHOTO={ clear:', 900);
  assert.match(js, /var HEX='\.\/assets\/plant-map-hextech\.webp\?v=\d{12}';/, '1안 지도 경로가 바뀌었다');
  assert.match(js, /function photoOf\(mode,st\)\{ return mode==='1'\?HEX:\(PHOTO\[st\]\|\|PHOTO\.clear\); \}/,
    '1안은 한 장·2안은 3장 규칙이 깨졌다');
  // 2안 배경 숲 판은 비·눈 사진일 때만 바뀐다(1안 hextech 는 해당 없음)
  assert.match(html, /#mapStage > img\.map-bg\[src\*="plant-map-rain"\]/, '2안 비 배경 숲 판 규칙이 사라졌다');
  assert.match(html, /#mapStage > img\.map-bg\[src\*="plant-map-snow"\]/, '2안 눈 배경 숲 판 규칙이 사라졌다');
});

/* ── ⑤ 빌드 꼬리표 ─────────────────────────────────────────────────── */
test('⑤ 빌드 꼬리표가 meta·sw·login-gate·매니페스트에서 같다', () => {
  assert.match(BUILD || '', /^\d{12}$/, '빌드 태그가 12자리 숫자가 아니다: ' + BUILD);  /* 2026-12-14: 창고 3D 빌드부터 값 고정 대신 형식만 본다 */
  assert.ok(read('sw.js').includes('jisu-sw ' + BUILD), 'sw.js 빌드 태그 불일치');
  const gate = read('login-gate.js');
  [...gate.matchAll(/hs-logo-clear\.png\?v=(\d{12})/g)].forEach((m) => assert.equal(m[1], BUILD, 'login-gate 꼬리표 불일치'));
  for (const f of fs.readdirSync(ROOT).filter((n) => n.endsWith('.webmanifest'))) {
    [...read(f).matchAll(/\?v=(\d{12})/g)].forEach((m) => assert.equal(m[1], BUILD, f + ' 꼬리표 불일치'));
  }
  assert.equal(html.includes('202612131930'), false, 'index.html 에 이전 빌드 꼬리표가 남아 있다');
  assert.equal(html.includes('202612132100'), false, 'index.html 에 직전 빌드 꼬리표가 남아 있다');
});
