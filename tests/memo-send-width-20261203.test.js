// 실행: NODE_PATH=<jsdom 설치 경로> node --test tests/memo-send-width-20261203.test.js
// 2026-12-03 수뽕 님 지시 — 특이사항(입고 카드) 파란 발광 유리 전송 버튼을 가리키며
//   "작업완료 버튼 길이만큼 늘려줘"
//   · #hotspot-inbound .memo-box .memo-send 폭 = 같은 카드의 작업완료 pill(#hotspot-inbound .cmd-item .work-complete) 폭
//   · 작업완료 pill 은 12px/700 · padding 7px 14px · border 1px → 글자 '작업완료' 폭 43.53 + 28 + 2 = 73.53px
//     (격리 Chromium 실측: 360·412·1920px 모두 73.53px — 2026-12-03)
//   · 높이 38px · radius 15px · 시안 발광 유리 배경/테두리/그림자 · 가운데 흰 종이비행기 ::before 아이콘은 그대로
//   · 다른 구역·다른 버튼은 건드리지 않는다 (#hotspot-inbound 로 한정)
// CSS 규칙 검사만 한다(네트워크·DB·푸시 무접촉).
const fs = require('fs');
const path = require('path');
const assert = require('assert/strict');
const { test } = require('node:test');
const { JSDOM } = require('jsdom');

const FILE = process.argv[2] && !process.argv[2].endsWith('.test.js') ? process.argv[2] : path.join(__dirname, '..', 'JISU', 'index.html');
const html = fs.readFileSync(FILE, 'utf8');
const doc = new JSDOM(html).window.document;
const RULES = [...doc.styleSheets].flatMap(s => { try { return [...s.cssRules]; } catch (e) { return []; } }).map(r => r.cssText);

const SEND = '#hotspot-inbound .memo-box .memo-send';
const sendRules = RULES.filter(t => t.replace(/\s+/g, ' ').includes(SEND + ' '));

test('특이사항 전송 버튼 폭 = 작업완료 pill 폭(73.53px) · 높이 38px 유지', () => {
  const decl = r => { const m = r.match(/\{([\s\S]*)\}/); return m ? m[1] : ''; };
  const px = (body, prop) => { const m = body.match(new RegExp('(?:^|[;\\s])' + prop + ':\\s*([0-9.]+)px', 'i')); return m ? Number(m[1]) : null; };

  /* ① 폭을 정하는 마지막 규칙(= 실제로 이기는 규칙)이 73.53px 이어야 한다 */
  const widthRules = sendRules.filter(r => /(?:^|[;\s])width:\s*[0-9.]+px/i.test(r));
  assert.ok(widthRules.length > 0, '전송 버튼 폭(px) 규칙이 없다 — width:auto 로 남아 있다');
  const last = widthRules[widthRules.length - 1];
  assert.equal(px(decl(last), 'width'), 73.53,
    '전송 버튼 폭이 작업완료 pill 실측 폭(73.53px)과 다르다: ' + last);
  assert.equal(px(decl(last), 'min-width'), 73.53, '전송 버튼 min-width 가 73.53px 이 아니다');

  /* ② 디자인은 그대로 — 높이 38px · radius 15px · 시안 발광 유리 배경·테두리·그림자 */
  const design = sendRules.find(r => /radial-gradient\(circle at 50% 45%, rgba\(125, 211, 252/i.test(r)) || '';
  assert.ok(design, '시안 발광 유리 배경 규칙이 사라졌다');
  const b = decl(design);
  assert.equal(px(b, 'height'), 38, '전송 버튼 높이가 38px 이 아니다');
  assert.equal(px(b, 'border-radius'), 15, '전송 버튼 radius 가 15px 이 아니다');
  assert.match(b, /border:\s*1\.5px solid rgba\(224, 242, 254, 0\.88\)/i, '시안 테두리가 사라졌다');
  assert.match(b, /0 0 12px rgba\(56, 189, 248, 0\.45\)/i, '시안 발광 그림자가 사라졌다');
  assert.match(b, /justify-content:\s*center/i, '아이콘이 가운데 정렬이 아니다');
  assert.match(b, /overflow:\s*hidden/i, '캡슐 밖 넘침 방지(overflow:hidden)가 사라졌다');

  /* ③ 가운데 흰 종이비행기 아이콘(::before, 18px) 유지 · ::after 없음 */
  const before = RULES.find(r => new RegExp(SEND.replace(/[.*+?^${}()|[\]\\]/g, '\\$&') + '::before').test(r)) || '';
  assert.ok(before, '전송 버튼 ::before 아이콘 규칙이 없다');
  assert.match(before, /width:\s*18px/i, '종이비행기 아이콘 크기(18px)가 바뀌었다');
  assert.match(before, /data:image\/svg\+xml/i, '종이비행기 SVG 아이콘이 사라졌다');
  const afters = RULES.filter(r => new RegExp(SEND.replace(/[.*+?^${}()|[\]\\]/g, '\\$&') + '::after').test(r));
  const after = afters[afters.length - 1] || '';   /* 마지막 규칙이 이긴다 */
  assert.match(after, /content:\s*none/i, 'Generate 글자(::after)가 되살아났다: ' + after);
});

test('폭 기준이 되는 작업완료 pill 규칙은 그대로 — 폰트/패딩이 바뀌면 실측을 다시 해야 한다', () => {
  const pill = RULES.find(r => /#hotspot-inbound \.cmd-item \.work-complete\s*\{/.test(r) && /padding:\s*7px 14px/i.test(r)) || '';
  assert.ok(pill, '작업완료 pill 기준 규칙(padding 7px 14px)이 없다 — 73.53px 실측 근거가 바뀌었다');
  assert.match(pill, /font-size:\s*12px/i, '작업완료 pill 글꼴 크기가 12px 이 아니다');
  assert.match(pill, /font-weight:\s*700/i, '작업완료 pill 글꼴 굵기가 700 이 아니다');
  /* 작업완료 pill 은 손대지 않았다(높이 30/34px 는 화면별 카드 규칙이 정한다) */
  assert.doesNotMatch(pill, /width:\s*73\.53px/i, '작업완료 pill 자체를 고정 폭으로 바꾸면 안 된다');
});

test('범위 한정 — 전송 버튼 폭 규칙은 입고(#hotspot-inbound) 또는 파스텔 전 구역(allzones) 안에만 있다', () => {
  /* 2026-12-03 "작은 2 + 긴 1" 배포: 전 구역 파스텔 유리(allzones-pastel-css)가 입고 규칙을
     .hotspot-wrapper[id^="hotspot-"] 로 넓히면서 이 전송 버튼 스타일도 모든 구역에 적용된다
     (수뽕 님이 승인한 미리보기 work/preview-2plus1-20261203 화면과 같은 모습 — 전 구역 파란 종이비행기 73.53px).
     여기서 막는 것은 파스텔 스코프 밖(전역)으로 새는 규칙뿐이다. */
  const scoped = r => /#hotspot-inbound/.test(r) || /\.hotspot-wrapper\[id\^="hotspot-"\]/.test(r);
  const bad = RULES.filter(r => /\.memo-send\b/.test(r) && /width:\s*73\.53px/.test(r) && !scoped(r));
  assert.equal(bad.length, 0, '파스텔 스코프 밖으로 새는 전송 버튼 폭 규칙이 있다: ' + bad.join(' | '));
});

test('빌드 번호 12자리 · 캐시 버스팅(?v=)이 같은 빌드를 가리킨다', () => {
  const m = html.match(/<meta name="jisu-build" content="(\d{12})">/);
  assert.ok(m, 'jisu-build 메타가 없다');
  /* 2026-12-18: login-gate.js 만 별도 꼬리표(?v=202612181220)로 올렸다 — 페이지 빌드 꼬리표는 그대로 */
  var _lgv = (html.match(/login-gate\.js\?v=(\d{12})/) || [])[1];
  assert.ok(_lgv && _lgv >= m[1], 'login-gate.js 캐시 버스팅이 빌드보다 뒤처졌다: ' + _lgv);
  assert.match(html, new RegExp('qr-gen\\.js\\?v=' + m[1]), 'qr-gen.js ?v= 가 빌드 번호와 다르다');
});
