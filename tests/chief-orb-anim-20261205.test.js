// 실행: node --test tests/chief-orb-anim-20261205.test.js
// 2026-12-05 수뽕 님 지시 — "오렌지 비서실장 캐릭터 1번(무료 CSS/SVG 살아 움직이는 애니메이션)"
//   · 말풍선 캐릭터(#cbLiveOrb .cb-live-orb b)와 통화 수신 팝업(.ccm-orb img)에 CSS 만으로
//     idle(숨쉬기+갸웃) / speaking(통통 튀기) / thinking(고민 리듬) 애니메이션을 넣는다.
//   · 눈은 PNG 에 그려져 있어 눈꺼풀 오버레이 대신 몸통 스쿼시&스트레치·기울임·발광으로 만든다.
//   · 크기·자리(58px / 46px / 40px, 88px 팝업)는 그대로 — 레이아웃 보존. prefers-reduced-motion 대응.
const fs = require('fs');
const path = require('path');
const assert = require('assert/strict');
const { test } = require('node:test');
const { JSDOM } = require('jsdom');

const FILE = process.argv[2] && !process.argv[2].endsWith('.test.js') ? process.argv[2] : path.join(__dirname, '..', 'JISU', 'index.html');
const html = fs.readFileSync(FILE, 'utf8');
const doc = new JSDOM(html).window.document;
const RULES = [...doc.styleSheets].flatMap(s => { try { return [...s.cssRules]; } catch (e) { return []; } }).map(r => r.cssText);
const rule = re => RULES.filter(r => re.test(r)).map(r => r.slice(r.indexOf('{') + 1, r.lastIndexOf('}'))).join('\n');

test('idle — 숨 쉬듯 위아래 + 미세한 갸웃(회전·스쿼시) 애니메이션이 붙어 있다', () => {
  const base = rule(/#chiefBubble \.cb-live-orb b\s*\{/);
  assert.match(base, /animation:\s*cbLiveOrbIdle\s+4\.6s\s+ease-in-out\s+infinite/, 'idle 애니메이션(cbLiveOrbIdle 4.6s)이 없다');
  assert.match(base, /transform-origin:\s*50% 90%/, '발밑(50% 90%)을 축으로 잡지 않아 스쿼시가 어색하다');
  /* 2026-12-13 — 이미지는 테리어로 바뀌었고 idle 애니메이션(cbLiveOrbIdle 4.6s)은 그대로다 */
  assert.match(base, /chief-terrier\.webp/, '비서실장 테리어 이미지가 그대로 있지 않다');
  const kf = rule(/@keyframes cbLiveOrbIdle\s*\{/);
  assert.match(kf, /translateY\(-1\.6px\)/, '위아래 둥실거림이 없다');
  assert.match(kf, /rotate\(-1\.5deg\)/, '미세한 갸웃거림(회전)이 없다');
  assert.match(kf, /scale\(1\.012,\.99\)/, '스쿼시&스트레치가 없다');
});

test('speaking — 대사에 맞춰 통통 튀고 고개를 까딱이는 경쾌한 리액션 + 발광', () => {
  const sp = rule(/#chiefBubble \.cb-live-orb\[data-st="speaking"\] b\s*\{/);
  assert.match(sp, /animation:\s*cbLiveOrbSpeak\s+\.86s/, '말할 때 애니메이션(cbLiveOrbSpeak)이 없다');
  const kf = rule(/@keyframes cbLiveOrbSpeak\s*\{/);
  assert.match(kf, /translateY\(-3px\)/, '통통 튀는 높이가 없다');
  assert.match(kf, /rotate\(1\.2deg\)/, '고개 까딱임이 없다');
  assert.match(kf, /scale\(1\.04,\.962\)/, '튀길 때 스쿼시가 없다');
  const aura = rule(/#chiefBubble \.cb-live-orb\[data-st="speaking"\]::after\s*\{/);
  assert.match(aura, /cbLiveOrbAuraSpeak/, '말할 때 부드러운 발광(aura)이 없다');
});

test('thinking — 고민하듯 리듬감 있는 좌우 흔들림', () => {
  const th = rule(/#chiefBubble \.cb-live-orb\[data-st="thinking"\] b\s*\{/);
  assert.match(th, /animation:\s*cbLiveOrbThink\s+2\.9s/, '생각 중 애니메이션(cbLiveOrbThink)이 없다');
  const kf = rule(/@keyframes cbLiveOrbThink\s*\{/);
  assert.match(kf, /rotate\(-4\.2deg\)/, '왼쪽 갸웃이 없다');
  assert.match(kf, /rotate\(3\.6deg\)/, '오른쪽 갸웃이 없다');
});

test('연결 중·오류도 같은 계열로 움직이고, 상태 값은 실제 setState 가 붙인다', () => {
  const conn = rule(/#chiefBubble \.cb-live-orb\[data-st="connecting"\] b\s*\{/);
  assert.match(conn, /cbLiveOrbIdle\s+1\.7s/, '연결 중이 빠른 숨쉬기로 바뀌지 않는다');
  const err = rule(/#chiefBubble \.cb-live-orb\[data-st="error"\] b\s*\{/);
  assert.match(err, /cbLiveOrbIdle\s+5\.2s/, '오류 상태 애니메이션이 없다');
  assert.match(html, /els\.orb\.setAttribute\('data-st', st\)/, '상태가 캐릭터 data-st 로 내려가지 않는다');
});

test('통화 수신 팝업 캐릭터(.ccm-orb img)도 같은 숨쉬기로 살아 있다', () => {
  const img = rule(/#chiefCallModal \.ccm-orb img\s*\{/);
  assert.match(img, /animation:\s*cbLiveOrbIdle\s+4\.6s/, '수신 팝업 캐릭터가 정지 화면이다');
  assert.match(img, /transform-origin:\s*50% 92%/, '수신 팝업 캐릭터 축이 다르다');
});

test('레이아웃 보존 — 캐릭터 크기와 DOM 구조는 그대로다', () => {
  /* [2026-12-13 수뽕 님 #47460 "비서실장 말풍선에서 보이는 크기 이미지준거정도 크기로"]
     오브 크기만 PC 58→108px · 폰(≤900px) 46→92px 로 키웠다(초소형 40→82px). 구조(<b> 1 + <i> 3)와
     수신 팝업(88px)은 그대로다. */
  assert.match(rule(/#chiefBubble \.cb-live-orb\s*\{/), /width:\s*108px;\s*height:\s*108px/, '데스크탑 캐릭터가 108px 이 아니다');
  assert.match(rule(/@media \(max-width:\s*900px\)[\s\S]*#chiefBubble \.cb-live-orb\s*\{/), /width:\s*92px;\s*height:\s*92px/, '모바일 캐릭터가 92px 이 아니다');
  assert.match(rule(/#chiefCallModal \.ccm-orb\s*\{/), /width:\s*88px;\s*height:\s*88px/, '수신 팝업 캐릭터가 88px 이 아니다');
  const orb = doc.getElementById('cbLiveOrb');
  assert.ok(orb, '#cbLiveOrb 가 없다');
  assert.equal(orb.querySelectorAll('b').length, 1, '캐릭터 <b> 가 1개가 아니다');
  assert.equal(orb.querySelectorAll('i').length, 3, '듣는 중 링 <i> 3개 구조가 바뀌었다');
  assert.equal(doc.querySelectorAll('#chiefCallModal .ccm-orb img').length, 1, '수신 팝업 이미지가 1개가 아니다');
});

test('prefers-reduced-motion: reduce — 움직임을 끈다', () => {
  const rm = RULES.filter(r => /@media \(prefers-reduced-motion: reduce\)/.test(r)).join('\n');
  assert.ok(rm, 'reduced-motion 블록이 없다');
  assert.match(rm, /#chiefBubble \.cb-live-orb b[\s\S]*animation:\s*none !important/, '캐릭터 애니메이션을 끄지 않는다');
  assert.match(rm, /#chiefCallModal \.ccm-orb img/, '수신 팝업 캐릭터를 끄지 않는다');
});
