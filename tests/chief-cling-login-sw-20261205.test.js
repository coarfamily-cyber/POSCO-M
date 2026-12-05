// 실행: NODE_PATH=<jsdom 설치 경로> node --test tests/chief-cling-login-sw-20261205.test.js
// 2026-12-05 수뽕 님 지시 배포 회귀 — 한 번에 넣은 네 가지를 고정한다.
//   ① B안: #jisuChiefBtn 의 옛 3D base64 캐릭터를 퓨처엠 유니폼 캐릭터로 교체
//      (PC 2026-12-05: '이월' 줄 위 오른쪽 끝에 엄지 척 상반신 110×104 · 모바일은 '이월' 줄 오른쪽 칸의 전신)
//   ② 2안: 로그인 게이트 카드 왼쪽(PC)/위(모바일)에 전신 캐릭터 + '어서 오세요!' 말풍선
//   ③ 모바일 말풍선: 고정 430px → 내용 높이. 내용이 종이(클립패스) 밖으로 삐져나오지 않는다
//   ④ 알림: showNotification icon 없음(오른쪽 회사 마크 없음) + 접속 즉시 reg.update() 로 sw.js 갱신
const fs = require('fs');
const path = require('path');
const assert = require('assert/strict');
const { test } = require('node:test');

const ROOT = path.join(__dirname, '..');
const JISU = path.join(ROOT, 'JISU');
const html = fs.readFileSync(path.join(JISU, 'index.html'), 'utf8');
const gate = fs.readFileSync(path.join(JISU, 'login-gate.js'), 'utf8');
const swjs = fs.readFileSync(path.join(JISU, 'sw.js'), 'utf8');
const BUILD = (html.match(/<meta name="jisu-build" content="(\d+)">/) || [])[1];

function pngSize(file) {
  const b = fs.readFileSync(file);
  assert.equal(b.slice(1, 4).toString('ascii'), 'PNG', file + ' 이 PNG 가 아니다');
  return { w: b.readUInt32BE(16), h: b.readUInt32BE(20), bytes: b.length };
}

/* ── ① B안: 매달린 퓨처엠 유니폼 캐릭터 ─────────────────────────────────────── */
test('관제 캐릭터가 퓨처엠 유니폼 클링 PNG 로 바뀌었고 옛 3D base64 는 남지 않았다', () => {
  const m = html.match(/<img class="jcb-hero" src="([^"]+)" alt="" draggable="false">/);
  assert.ok(m, '.jcb-hero 이미지를 찾지 못했다');
  assert.match(m[1], /^\.\/assets\/jisu-futurem-cling\.png\?v=\d+$/, 'B안 캐릭터 경로가 아니다: ' + m[1]);
  assert.ok(m[1].includes('v=' + BUILD), '캐릭터 캐시 버스팅이 이번 빌드가 아니다: ' + m[1]);
  assert.equal((html.match(/jcb-hero" src="data:image\/png;base64/g) || []).length, 0, '옛 base64 캐릭터가 남아 있다');
  const p = pngSize(path.join(JISU, 'assets', 'jisu-futurem-cling.png'));
  const ratio = p.w / p.h;
  assert.ok(Math.abs(ratio - 531 / 1263) < 0.01, '클링 비율이 아니다(인물이 찌그러진다): ' + p.w + '×' + p.h);
  assert.ok(p.bytes > 20000 && p.bytes < 600000, '클링 PNG 크기가 이상하다: ' + p.bytes);
});

test('데스크탑은 이월 줄 위 오른쪽 끝의 엄지 척 상반신, 모바일은 전체 폭 버튼 위에 전신 캐릭터가 겹친다', () => {
  assert.match(html, /#jisuChiefBtn\.is-docked-top\{[^}]*width:110px !important; height:104px !important/);
  assert.match(html, /#jisuChiefBtn\.is-docked-top:not\(\.is-angry\) \.jcb-dhero\{display:flex !important/);
  assert.match(html, /#jisuChiefBtn\.is-docked-top\.is-angry \.jcb-dangry\{display:flex !important/);
  assert.match(html, /#jisuChiefBtn\.is-docked-top \.jcb-float\{display:none !important/);
  /* 모바일도 이월 버튼은 PC와 같은 전체 폭, 캐릭터는 우측 위 absolute 오버레이 */
  assert.match(html, /#sideToolsRow\.is-carry-hero-row\{[^}]*position:relative !important[^}]*height:104px !important/);
  assert.match(html, /#sideToolsRow\.is-carry-hero-row \.carry-tool-btn\{[^}]*flex:1 1 100% !important[^}]*width:100% !important/);
  assert.match(html, /#jisuChiefBtn\.is-docked-mobile\{[^}]*position:absolute !important/);
  assert.match(html, /#jisuChiefBtn\.is-docked-mobile\{[^}]*right:0 !important; top:-9px !important/);
  assert.match(html, /#jisuChiefBtn\.is-docked-mobile \.jcb-mhero img,[\s\S]*?height:100px/, '모바일 전신 캐릭터 높이가 100px 가 아니다');
  assert.ok(!/#jisuChiefBtn\.is-docked-mobile\{[^}]*right:-12px/.test(html), '12px 잘리던 옛 자리가 남아 있다');
  /* 이월 줄 사각형이 있으면 그 오른쪽 끝 위에 앉는다(스크롤해도 다시 잡음) */
  assert.match(html, /btn\.style\.left = Math\.round\(rr\.right - boxW\) \+ 'px'/, 'PC 가로 자리가 이월 줄 기준이 아니다');
  assert.match(html, /btn\.style\.top = Math\.max\(6, Math\.round\(rr\.top \+ 2 - boxH\)\) \+ 'px'/, 'PC 세로 자리가 이월 줄 위가 아니다');
  /* 모바일은 문서 흐름 — 인라인 좌표(left/top)를 남기지 않는다 */
  assert.match(html, /btn\.style\.left = '';\s*btn\.style\.top = '';/, '모바일에서 인라인 좌표를 지우지 않는다');
  assert.match(html, /is-carry-hero-row/, '이월 줄 2열 클래스가 없다');
});

/* ── ② 2안: 로그인 카드 반김 캐릭터 ─────────────────────────────────────────── */
test('로그인 게이트에 전신 캐릭터 + 어서 오세요 말풍선이 들어 있고 클릭을 막지 않는다', () => {
  assert.match(gate, /id="jgMascot"/, '로그인 캐릭터 요소가 없다');
  assert.match(gate, /assets\/jisu-futurem-hero\.png\?v=\d+/, '로그인 캐릭터 이미지 경로가 없다');
  assert.ok(gate.includes('어서 오세요!') && gate.includes('오늘도 안전제일, 지수예요'), '말풍선 문구가 없다');
  assert.match(gate, /#jgGate \.jg-mascot\{position:absolute;[^}]*right:calc\(50% \+ 304px\)[^}]*pointer-events:none/,
    'PC 배치(카드 왼쪽 · 클릭 통과)가 아니다');
  assert.match(gate, /@media \(max-width:900px\)[\s\S]*?#jgGate \.jg-mascot\{position:relative;[\s\S]*?height:auto/,
    '모바일 배치(카드 위)가 아니다');
  assert.match(gate, /#jgGate \.jg-mfig\{height:clamp\(120px,21vh,190px\)/, '모바일 캐릭터 높이가 190px 대가 아니다');
  assert.match(gate, /#jgGate \.jg-mbub::after\{content:""/, '말풍선 꼬리가 없다');
  assert.match(gate, /@media \(max-width:900px\) and \(max-height:760px\)/, '낮은 화면 대비 규칙이 없다');
  const p = pngSize(path.join(JISU, 'assets', 'jisu-futurem-hero.png'));
  assert.ok(Math.abs(p.w / p.h - 687 / 1422) < 0.01, '전신 캐릭터 비율이 아니다: ' + p.w + '×' + p.h);
  assert.ok(p.bytes > 50000 && p.bytes < 900000, '전신 PNG 크기가 이상하다: ' + p.bytes);
});

/* ── ③ 모바일 말풍선: 내용 높이 + 종이 다시 그리기 ──────────────────────────── */
test('모바일 말풍선은 430px 고정이 아니라 내용 높이고, 남는 화면 높이를 상한으로 쓴다', () => {
  const css = (html.match(/<style id="jisu-chief-style">[\s\S]*?<\/style>/) || [''])[0];
  assert.match(css, /@media \(max-width:900px\)\{[\s\S]*?#chiefBubble\{width:calc\(100vw - 24px\); max-width:396px; height:auto;\}/,
    '모바일 말풍선이 내용 높이가 아니다');
  assert.match(css, /#chiefBubble \.cb-in\{position:relative; inset:auto;\}/, '.cb-in 이 절대배치라 높이가 0 이 된다');
  assert.match(css, /#chiefBubble \.cb-inner\{position:relative; left:auto; right:auto; top:auto; bottom:auto; inset:auto;\}/);
  assert.match(html, /bubble\.style\.maxHeight = g\.maxHeight \+ 'px'/, '모바일 maxHeight 가 남는 화면 높이가 아니다');
  assert.ok(!/Math\.min\(bubble\.offsetHeight \|\| g\.maxHeight, g\.maxHeight\)/.test(html), '옛 offsetHeight 상한이 남아 있다');
});

test('말풍선 크기가 바뀌면 종이(클립패스)를 다시 그린다', () => {
  assert.match(html, /function refitBubble\(\)\{[\s\S]*?place\(\);[\s\S]*?buildPaths\(\);/, 'refitBubble 이 종이를 다시 그리지 않는다');
  assert.match(html, /function refitSoon\(\)\{/, 'refitSoon 이 없다');
  assert.match(html, /refitSoon\(\);      \/\* 인사·이전 대화·키 안내가 붙은 뒤/, 'open() 이 다시 맞추지 않는다');
  assert.match(html, /new ResizeObserver\(function\(\)\{[\s\S]*?\}\)\.observe\(bubble\)/, '말풍선 ResizeObserver 가 없다');
});

/* ── ④ 알림: 오른쪽 회사 마크 없음 + 접속 즉시 sw.js 갱신 ──────────────────── */
test('알림은 icon 없이 badge 만 — 페이지가 직접 띄우는 알림도 같다', () => {
  assert.ok(!/await reg\.showNotification\(title,\{body,icon:/.test(html), '페이지 알림에 icon 이 남아 오른쪽 마크가 또 뜬다');
  assert.match(html, /await reg\.showNotification\(title,\{body,badge:'\.\/icon-192\.png\?v=/, '페이지 알림 badge 가 없다');
  assert.ok(!/new Notification\(title,\{body,icon:/.test(html), 'new Notification 폴백에 icon 이 남아 있다');
  assert.ok(!/icon:\s*payload\.icon/.test(swjs), 'sw.js 가 payload icon 을 그린다');
  assert.match(swjs, /^\/\* jisu-sw \d{12} /, 'sw.js 버전 주석이 없다');
  const v = Number((swjs.match(/^\/\* jisu-sw (\d{12}) /) || [])[1]);
  assert.ok(v >= 202612051832, 'sw.js 버전 주석이 옛 값이다: ' + v);
  assert.equal((swjs.match(/icon-192\.png\?v=/g) || []).length, 1, 'sw.js 에 icon-192 참조가 2곳 이상이다');
});

test('접속하면 reg.update() 로 sw.js 를 즉시 갱신하고, 화면 복귀 때도 확인한다', () => {
  assert.match(html, /navigator\.serviceWorker\.register\('\.\/sw\.js',\{scope:'\.\/'\}\)\.then\(function\(reg\)\{\s*try\{ reg\.update\(\); \}catch\(_\)\{\}/,
    '등록 직후 reg.update() 가 없다');
  assert.match(html, /visibilitychange[\s\S]{0,220}navigator\.serviceWorker\.getRegistration\('\.\/'\)\.then\(function\(reg\)\{ if\(reg\) reg\.update\(\); \}\)/,
    '화면 복귀 시 갱신이 없다');
});

/* ── ⑤ 이번 빌드·캐시 버스팅·기존 규칙 유지 ───────────────────────────────── */
test('빌드 태그와 스크립트 캐시 버스팅이 이번 빌드로 맞춰져 있다', () => {
  assert.ok(BUILD && /^20261206\d{4}$/.test(BUILD), 'jisu-build 가 2026-12-06 빌드가 아니다: ' + BUILD);
  assert.ok(html.includes('qr-gen.js?v=' + BUILD), 'qr-gen.js 캐시 버스팅이 안 맞는다');
  assert.ok(html.includes('login-gate.js?v=' + BUILD), 'login-gate.js 캐시 버스팅이 안 맞는다');
});

test('기존 규칙 유지 — Despina 단일 목소리 · Sulafat 없음 · 고소작업 안내 금지 · 오렌지 비서실장', () => {
  assert.match(html, /Despina/);
  assert.ok(!/Sulafat/.test(html), 'Sulafat 이 되살아났다');
  const aerial = html.match(/고소작업/g) || [];
  assert.ok(aerial.length <= 2, '고소작업 문구가 늘었다: ' + aerial.length);
  assert.match(html, /고소작업\(사다리·고소차 등\) 안내는 하지 말 것/, '고소작업 금지 지시가 사라졌다');
  assert.match(html, /assets\/chief-live-orange\.png/, '오렌지 비서실장 애니메이션이 사라졌다');
  assert.match(html, /jcbLedgeBreath/, '캐릭터 숨쉬기 애니메이션이 사라졌다');
});
