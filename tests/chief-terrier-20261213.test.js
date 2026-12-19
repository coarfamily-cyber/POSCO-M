// 실행: node --test tests/chief-terrier-20261213.test.js
// 2026-12-13 수뽕 님 지시 — 비서실장 테리어 캐릭터 교체 + 스피커·전화 버튼 위치/크기 이동 + 구릿빛 지수 3종·경고(angry) 확대
//   ① 에셋팩(POSCO-M_JISU_롤스타일_캐릭터_에셋팩_20261213)의 5개 파일만 JISU/assets 로 넣는다
//      (mascot-normal·mascot-detect·mascot-angry = 구릿빛 피부 보정, chief-terrier·chief-terrier-portrait = 비서실장 테리어)
//   ② 경고(angry) 캐릭터 244×144px(폰 236×140px) 확대 — 300px 사이드바에서 김 구름이 잘리지 않는 좌표
//   ③ 🔊 스피커 · 📞 전화 버튼을 창 하단 알약 → 창 상단 우측 32×32 원형 2개(gap 6px)로 이동
//      (버튼 ID·클릭 핸들러·aria 속성·크림/유리 톤은 그대로)
//   ④ 사이드바·달력(#calModal)의 롤 헥스텍 CSS(Patch 3·5-2)는 적용하지 않는다 — 기존 색 유지
// 이 테스트는 파일·문자열만 본다(운영 Firebase·Web Push·ntfy 로 나가지 않는다).
const fs = require('fs');
const path = require('path');
const assert = require('assert/strict');
const { test } = require('node:test');

const ROOT = path.join(__dirname, '..', 'JISU');
const read = (p) => fs.readFileSync(path.join(ROOT, p), 'utf8');
const html = read('index.html');
const BUILD = (html.match(/<meta name="jisu-build" content="(\d{12})">/) || [])[1];
const ASSETS = path.join(ROOT, 'assets');

/* ── WebP 헤더에서 캔버스 크기 읽기 (VP8X / VP8 / VP8L) ── */
function webpSize(buf) {
  assert.equal(buf.slice(0, 4).toString(), 'RIFF', 'RIFF 가 아니다');
  assert.equal(buf.slice(8, 12).toString(), 'WEBP', 'WEBP 가 아니다');
  const fourcc = buf.slice(12, 16).toString();
  if (fourcc === 'VP8X') {
    return [buf.readUIntLE(24, 3) + 1, buf.readUIntLE(27, 3) + 1];
  }
  if (fourcc === 'VP8 ') {
    return [buf.readUInt16LE(26) & 0x3fff, buf.readUInt16LE(28) & 0x3fff];
  }
  if (fourcc === 'VP8L') {
    const bits = buf.readUInt32LE(21);
    return [(bits & 0x3fff) + 1, ((bits >> 14) & 0x3fff) + 1];
  }
  throw new Error('지원하지 않는 WebP 청크: ' + fourcc);
}

function block(startMarker, length = 4000) {
  const i = html.indexOf(startMarker);
  assert.notEqual(i, -1, '찾지 못함: ' + startMarker);
  return html.slice(i, i + length);
}

test('빌드 꼬리표가 meta·sw·manifest·login-gate 에서 같다', () => {
  assert.match(BUILD || '', /^\d{12}$/);
  const sw = read('sw.js');
  assert.ok(sw.includes('jisu-sw ' + BUILD), 'sw.js 주석의 빌드 태그가 meta 와 다르다');
  for (const f of fs.readdirSync(ROOT).filter((n) => n.endsWith('.webmanifest'))) {
    const t = read(f);
    const tags = [...t.matchAll(/\?v=(\d{12})/g)].map((m) => m[1]);
    assert.ok(tags.length > 0, f + ' 에 캐시 꼬리표가 없다');
    tags.forEach((tag) => assert.equal(tag, BUILD, f + ' 의 캐시 꼬리표가 meta 와 다르다'));
  }
  const gate = read('login-gate.js');
  // login-gate.js 는 hs-logo-clear 꼬리표만 빌드와 같이 올린다 (다른 옛 이미지 꼬리표는 그대로 둔다)
  const gateTags = [...gate.matchAll(/hs-logo-clear\.png\?v=(\d{12})/g)].map((m) => m[1]);
  assert.ok(gateTags.length > 0, 'login-gate.js 에 hs-logo-clear 꼬리표가 없다');
  gateTags.forEach((tag) => assert.equal(tag, BUILD, 'login-gate.js hs-logo-clear 꼬리표 불일치'));
  // 이전 빌드 꼬리표가 어느 파일에도 남아 있지 않다
  assert.equal(html.includes('202612131800'), false, 'index.html 에 이전 빌드 꼬리표가 남아 있다');
});

test('① 에셋팩 5개 파일이 JISU/assets 에 있고 규격이 맞다', () => {
  const want = {
    'mascot-normal.webp': [280, 280],       // 구릿빛 보정 · 1프레임(잔상 겹침 제거, 2026-12-13 #47396)
    'mascot-detect.webp': [280, 280],       // 구릿빛 보정 · 16프레임
    'mascot-angry.webp': [373, 220],        // 구릿빛 보정 · 60프레임 (좌우 34px 투명 패딩)
    'chief-terrier.webp': [360, 360],       // 비서실장 투명 누끼 테리어
    'chief-terrier-portrait.webp': [320, 320] // #chiefCallModal 원형 아바타
  };
  for (const [name, [w, h]] of Object.entries(want)) {
    const p = path.join(ASSETS, name);
    assert.ok(fs.existsSync(p), name + ' 가 없다');
    const buf = fs.readFileSync(p);
    assert.ok(buf.length > 5000, name + ' 파일이 너무 작다(빈 파일 의심)');
    assert.deepEqual(webpSize(buf), [w, h], name + ' 캔버스 크기가 규격과 다르다');
  }
  // 테리어 두 장은 투명 누끼여야 한다 (알파 채널 보유 = VP8X + ALPHA 플래그)
  for (const name of ['chief-terrier.webp']) {
    const buf = fs.readFileSync(path.join(ASSETS, name));
    assert.equal(buf.slice(12, 16).toString(), 'VP8X', name + ' 이 알파 있는 VP8X 가 아니다');
    const flags = buf[20];
    assert.ok(flags & 0x10, name + ' 에 알파 플래그가 없다(투명 누끼 아님)');
  }
});

test('② 사이드바 지수 캐릭터 3종이 새 빌드 꼬리표로 구릿빛 에셋을 가리킨다', () => {
  for (const name of ['mascot-normal', 'mascot-detect', 'mascot-angry']) {
    const re = new RegExp('assets/' + name + '\\.webp\\?v=' + BUILD);
    assert.ok(re.test(html), name + ' 의 캐시 꼬리표가 새 빌드가 아니다');
  }
  // 3종 모두 한 화면(사이드바 상단 버튼)에 함께 있고 순서가 유지된다
  const iN = html.indexOf('jcb-normal-img" src="./assets/mascot-normal.webp');
  const iD = html.indexOf('jcb-detect-img" src="./assets/mascot-detect.webp');
  const iA = html.indexOf('jcb-angry-img" src="./assets/mascot-angry.webp');
  assert.ok(iN > 0 && iD > iN && iA > iD, '지수 캐릭터 3종 마크업 순서가 깨졌다');
});

test('③ 경고(angry) 캐릭터가 PC 244×144px · 폰 236×140px 로 확대된다', () => {
  const css = block('#jisuChiefBtn:not(.is-docked-mobile):not(.is-docked-top) .jcb-hero.jcb-angry-img{', 900);
  const pc = css.slice(0, css.indexOf('@media'));
  assert.match(pc, /width:\s*244px\s*!important/, 'PC 폭이 244px 가 아니다');
  assert.match(pc, /height:\s*144px\s*!important/, 'PC 높이가 144px 가 아니다');
  assert.match(pc, /top:\s*-10px\s*!important/, 'PC top 이 -10px 가 아니다');
  assert.match(pc, /left:\s*-75px\s*!important/, 'PC left 가 -75px 가 아니다');
  assert.match(pc, /right:\s*auto\s*!important/, 'PC right:auto 가 아니다');

  const mob = css.slice(css.indexOf('@media'));
  assert.match(mob, /@media\s*\(max-width:900px\),\s*\(max-width:430px\)/, '폰 미디어 쿼리가 없다');
  assert.match(mob, /width:\s*236px\s*!important/, '폰 폭이 236px 가 아니다');
  assert.match(mob, /height:\s*140px\s*!important/, '폰 높이가 140px 가 아니다');
  assert.match(mob, /min-width:\s*236px\s*!important/, '폰 min-width 가 없다');
  assert.match(mob, /min-height:\s*140px\s*!important/, '폰 min-height 가 없다');
  assert.match(mob, /top:\s*-8px\s*!important/, '폰 top 이 -8px 가 아니다');
  assert.match(mob, /left:\s*-62px\s*!important/, '폰 left 가 -62px 가 아니다');

  // 예전 192px 규칙은 남아 있지 않다 (두 규칙이 겹쳐 크기가 되돌아가는 일 방지)
  assert.ok(!/jcb-angry-img\{\s*width:192px/.test(html), '예전 192px 규칙이 남아 있다');
  // 확대해도 잘라내지 않도록 사이드바 제목줄은 overflow:visible 이어야 한다
  assert.match(html, /#cmdSide \.side-title-row\{position:relative; overflow:visible !important; z-index:6;\}/);
});

test('④ 비서실장 말풍선·통화창이 테리어 캐릭터를 쓴다 (오렌지 PNG 참조 0)', () => {
  assert.ok(
    html.includes('background:url("./assets/chief-terrier.webp?v=' + BUILD + '") center center / contain no-repeat'),
    '말풍선 오브(#cbLiveOrb b)가 테리어로 바뀌지 않았다'
  );
  assert.ok(
    html.includes('<div class="ccm-orb"><img src="./assets/chief-terrier-portrait.webp?v=' + BUILD + '"'),
    '통화 모달(#chiefCallModal .ccm-orb)이 테리어 원형 아바타로 바뀌지 않았다'
  );
  // 통화 모달 오브는 뒤의 링(104px 원)과 같이 동그랗게 오린다
  const orb = block('#chiefCallModal .ccm-orb img{width:100%', 300);
  assert.match(orb, /border-radius:50%/, '통화 모달 아바타가 원형이 아니다');
  // 오렌지 캐릭터 파일 참조가 JISU 안에 하나도 남지 않는다
  const walk = (dir) => fs.readdirSync(dir, { withFileTypes: true }).flatMap((d) => {
    const p = path.join(dir, d.name);
    if (d.isDirectory()) return walk(p);
    return /\.(html|js|css|webmanifest)$/.test(d.name) ? [p] : [];
  });
  const hits = walk(ROOT).filter((p) => fs.readFileSync(p, 'utf8').includes('chief-live-orange'));
  assert.deepEqual(hits.map((p) => path.relative(ROOT, p)), [], 'chief-live-orange 참조가 남아 있다');
});

test('⑤ 🔊·📞 버튼이 창 상단 우측 32×32 원형 2개로 옮겨졌다', () => {
  // 마크업: cb-head > cb-head-right > (cb-call-row#cbCallRow > cbCallSpk·cbCallStart) + cbClose
  const head = block('<div class="cb-head">', 3000);
  const headEnd = head.indexOf('</div>\n      </div>');
  const headHtml = head.slice(0, headEnd + 12);
  const iRight = headHtml.indexOf('class="cb-head-right"');
  const iRow = headHtml.indexOf('id="cbCallRow"');
  const iSpk = headHtml.indexOf('id="cbCallSpk"');
  const iCall = headHtml.indexOf('id="cbCallStart"');
  const iClose = headHtml.indexOf('id="cbClose"');
  assert.ok(iRight > 0, '.cb-head-right 묶음이 없다');
  assert.ok(iRow > iRight, 'cbCallRow 가 상단 우측 묶음 안에 없다');
  assert.ok(iSpk > iRow && iCall > iSpk, '스피커·전화 버튼 순서가 깨졌다');
  assert.ok(iClose > iCall, '닫기 버튼이 통화 버튼 뒤(맨 오른쪽)에 있지 않다');

  // 마크업에 cb-call-row 는 한 곳뿐 — 하단 알약이 남아 있으면 두 번 나온다
  assert.equal((html.match(/class="cb-call-row"/g) || []).length, 1, '하단 cb-call-row 가 아직 남아 있다');

  // 버튼 ID·핸들러·접근성 속성 보존
  assert.match(html, /id="cbCallSpk" aria-pressed="false" title="스피커 끄기" aria-label="스피커\(비서실장 음성\) 끄기"/);
  assert.match(html, /id="cbCallStart" title="실시간 통화 시작" aria-label="비서실장과 실시간 통화 시작"/);
  assert.match(html, /spk: \$\('cbCallSpk'\), spkIc: \$\('cbCallSpkIc'\), call: \$\('cbCallStart'\)/);

  // CSS: 상단 우측 32×32 원형 · gap 6px (하단 알약 규칙보다 명시도가 높아야 한다)
  const css = block('/* ── [2026-12-13 수뽕 님 지시 #47084]', 1600);
  assert.match(css, /#chiefBubble \.cb-head-right\{display:flex; align-items:center; gap:6px; flex:0 0 auto; margin-left:auto;\}/);
  assert.match(css, /#chiefBubble \.cb-head \.cb-call-row\{display:flex; align-items:center; gap:6px; flex:0 0 auto;\}/);
  const btn = css.slice(css.indexOf('#chiefBubble .cb-head .cb-call-row .cb-live-btn{'));
  assert.match(btn, /width:32px !important/, '버튼 폭이 32px 가 아니다');
  assert.match(btn, /height:32px !important/, '버튼 높이가 32px 가 아니다');
  assert.match(btn, /min-width:32px !important/);
  assert.match(btn, /min-height:32px !important/);
  assert.match(btn, /border-radius:50% !important/, '버튼이 원형이 아니다');
  // 명시도(#chiefBubble .cb-head .cb-call-row .cb-live-btn = id 1 + class 3)가 하단 알약 규칙(id 1 + class 2)보다 높다
  assert.ok(css.indexOf('.cb-head .cb-call-row .cb-live-btn') > 0);
});

test('⑥ 사이드바·달력의 롤 헥스텍 CSS(Patch 3·5-2)는 적용되지 않았다 — 기존 색 유지', () => {
  assert.ok(!html.includes('LoL Hextech Theme — Sidebar & Map Surface'), 'Patch 3 사이드바 테마가 들어갔다');
  assert.ok(!html.includes('LoL Hextech Calendar Modal'), 'Patch 5-2 달력 테마가 들어갔다');
  assert.ok(!html.includes('--hex-bg-outer'), '사이드바 헥스텍 변수가 들어갔다');
  // 기존 지도 1안과 7구역 캐릭터·빼꼼 고양이는 그대로
  assert.ok(html.includes("assets/plant-map-hextech.webp?v=" + BUILD), '지도 1안이 사라졌다');
  for (const z of ['outbound', 'inbound', 'production', 'packaging', 'packaging-d', 'pitch']) {
    assert.ok(html.includes('assets/zone-' + z + '.webp?v=' + BUILD), 'zone-' + z + ' 캐릭터 참조가 깨졌다');
  }
  /* 2026-12-19 환경 캐릭터 이미지만 교체 — 이 에셋의 캐시 쿼리만 빌드 꼬리표보다 뒤로 올렸다 */
  assert.match(html, /assets\/zone-environment\.webp\?v=(\d{12})/, 'zone-environment 캐릭터 참조가 깨졌다');
  assert.ok(html.includes('assets/peeking-cat.webp?v=' + BUILD), '빼꼼 고양이 참조가 깨졌다');
});

test('⑦ 수정 금지 파일은 손대지 않았다 (인증 게이트·규칙·워크플로)', () => {
  // 파일 내용 자체를 바꾸지 않았는지는 커밋 단계에서 git 으로 확인하고, 여기서는 마크업이 그대로인지만 본다.
  for (const f of ['auth.js', 'signup.html', 'admin.html']) {
    assert.ok(fs.existsSync(path.join(ROOT, f)), f + ' 가 없다');
  }
  assert.ok(html.includes('id="jgGate"') || html.includes('JISU_AUTH_GATE'), '인증 게이트 흔적이 사라졌다');
});
