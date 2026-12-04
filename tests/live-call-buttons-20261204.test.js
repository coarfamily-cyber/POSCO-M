// 실행: node --test tests/live-call-buttons-20261204.test.js
// 2026-12-04 수뽕 님 — 통화 화면 하단 버튼은 **딱 2개**로 유지한다(첨부 사진 기준).
//   · 왼쪽: 스피커 알약(🔊 / 음소거 🔇) — 비서실장 음성 출력만 켜고 끈다(자막·대화 기록은 그대로)
//   · 오른쪽: 통화 알약 — 대기=연한 푸른색 「통화 시작」 / 대화 중=연한 붉은색 「통화 종료」
//   · [마이크]·[끼어들기] 버튼 없음. 말로 자동 끼어들기·종이 말풍선·[적용 확인] 게이트·Despina 목소리는 그대로.
// 2026-12-04 통합(#36871)으로 이 두 알약은 **말풍선 첫 화면 하단**(#cbCallRow)에 있다 — 별도 통화 화면은 없다.
const fs = require('fs');
const path = require('path');
const assert = require('assert/strict');
const { test } = require('node:test');
const { JSDOM, VirtualConsole } = require('jsdom');

const FILE = process.argv[2] && !process.argv[2].endsWith('.test.js') ? process.argv[2] : path.join(__dirname, '..', 'JISU', 'index.html');
const html = fs.readFileSync(FILE, 'utf8');
const doc = new JSDOM(html).window.document;
const RULES = [...doc.styleSheets].flatMap(s => { try { return [...s.cssRules]; } catch (e) { return []; } }).map(r => r.cssText);
const decl = r => { const m = r.match(/\{([\s\S]*)\}/); return m ? m[1] : ''; };
const row = doc.getElementById('cbCallRow');
const btns = row ? [...row.querySelectorAll('button')] : [];

test('하단 버튼은 딱 2개 — 스피커 + 통화(시작/종료)', () => {
  assert.ok(row, '하단 알약 줄(.cb-call-row)이 없다');
  assert.equal(btns.length, 2, '하단 버튼이 2개가 아니다: ' + btns.map(b => b.id).join(','));
  assert.equal(doc.getElementById('cbCallSpk') && doc.getElementById('cbCallStart') ? 2 : 0, 2, '스피커·통화 버튼이 없다');
  assert.equal(doc.getElementById('cbLiveMic'), null, '[마이크] 버튼이 남아 있다');
  assert.equal(doc.getElementById('cbLiveBarge'), null, '[끼어들기] 버튼이 남아 있다');
});

test('스피커 버튼 — 왼쪽, 🔊 표시, 눌림 상태(aria-pressed)로 음소거를 나타낸다', () => {
  const spk = doc.getElementById('cbCallSpk');
  assert.equal(btns[0].id, 'cbCallSpk', '스피커 버튼이 왼쪽이 아니다');
  assert.equal(spk.getAttribute('aria-pressed'), 'false', '기본이 음소거로 시작한다');
  assert.match(spk.textContent, /🔊/, '스피커 아이콘(🔊)이 없다');
  assert.match(spk.getAttribute('aria-label') || '', /스피커/, '스피커 버튼 설명(aria-label)이 없다');
});

test('통화 알약 — 대기에는 「통화 시작」, 대화 중에는 「통화 종료」로 바뀐다', () => {
  const call = doc.getElementById('cbCallStart');
  assert.equal(btns[1].id, 'cbCallStart', '통화 버튼이 오른쪽이 아니다');
  assert.ok(call.classList.contains('end'), '통화 버튼 클래스(.end)가 없다');
  const svg = call.querySelector('svg path');
  assert.ok(svg, '수화기 아이콘(SVG)이 없다');
  assert.match(call.getAttribute('aria-label') || '', /통화 시작/, '처음(대기)은 「통화 시작」이어야 한다');
  assert.match(html, /function updateCallBtn\(\)/, '상태에 따라 버튼을 바꾸는 updateCallBtn 이 없다');
  assert.match(html, /var live = \(S\.st === 'connecting' \|\| S\.st === 'listening' \|\| S\.st === 'speaking'/, 'idle/ended/error 와 대화 중을 나누지 않는다');
  assert.match(html, /classList\.toggle\('is-live', live\)/, '대화 중 표시(is-live)를 켜지 않는다');
  assert.match(html, /if \(S\.st === 'idle' \|\| S\.st === 'error'\) \{ if \(S\.st === 'error'\) S\.st = 'idle'; start\(\); return; \}/, '대기 상태에서 눌러도 통화가 시작되지 않는다');
});

test('모양 — 둥근 알약(radius 999px), 대기=연한 푸른색 · 대화 중=연한 붉은색, 스피커 눌림은 앰버', () => {
  const base = RULES.filter(r => /#chiefBubble \.cb-live-btn\s*\{/.test(r)).map(decl)[0] || '';
  assert.match(base, /border-radius:\s*999px/i, '알약(radius 999px)이 아니다');
  assert.match(base, /height:\s*42px/i, '알약 기본 높이가 42px 이 아니다');
  const endRule = RULES.filter(r => /#chiefBubble \.cb-live-btn\.end\s*\{/.test(r)).map(decl)[0] || '';
  assert.match(endRule, /linear-gradient\(180deg,\s*#EDF6FF/i, '대기 상태 버튼이 연한 푸른색이 아니다');
  assert.match(endRule, /color:\s*#17518F/i, '대기 상태 수화기가 푸른색이 아니다');
  const liveRule = RULES.filter(r => /#chiefBubble \.cb-live-btn\.end\.is-live\s*\{/.test(r)).map(decl)[0] || '';
  assert.match(liveRule, /linear-gradient\(180deg,\s*#FFF1F0\s+0%,\s*#FFD6D3\s+100%\)/i, '대화 중 버튼이 연한 붉은색(#FFF1F0→#FFD6D3)이 아니다');
  assert.doesNotMatch(liveRule, /#F2453C|#D4241E/i, '대화 중 버튼이 원색 빨강으로 남아 있다');
  assert.match(liveRule, /color:\s*#B3261E/i, '대화 중 글자가 짙은 레드가 아니다');
  assert.match(liveRule, /border:\s*1px solid rgba\(212,\s*36,\s*30,\s*\.28\)/i, '대화 중 테두리가 부드러운 붉은 틴트가 아니다');
  assert.match(liveRule, /box-shadow:[^;]*rgba\(212,\s*36,\s*30,\s*\.20\)/i, '대화 중 그림자가 부드러운 붉은 틴트가 아니다');
  const pressed = RULES.filter(r => /#chiefBubble \.cb-live-btn\[aria-pressed="true"\]\s*\{/.test(r)).map(decl)[0] || '';
  assert.match(pressed, /FDF1DF|F6DFC0/i, '스피커 음소거(눌림) 상태 색이 없다');
  const icon = RULES.filter(r => /#chiefBubble \.cb-live-bicon svg\s*\{/.test(r)).map(decl)[0] || '';
  assert.match(icon, /fill:\s*#17518F/i, '대기 상태 수화기 아이콘이 푸른색이 아니다');
  const liveIcon = RULES.filter(r => /#chiefBubble \.cb-live-btn\.end\.is-live \.cb-live-bicon svg\s*\{/.test(r)).map(decl)[0] || '';
  assert.match(liveIcon, /fill:\s*#C62828/i, '대화 중 수화기 아이콘이 짙은 레드(#C62828)가 아니다');
});

test('동작(jsdom) — 스피커를 누르면 음소거로 바뀌고 다시 누르면 돌아온다', async () => {
  const vm = new VirtualConsole();
  vm.on('jsdomError', () => { });
  const dom = new JSDOM(html, {
    url: 'https://jisu.test/POSCO-M/JISU/index.html', runScripts: 'dangerously', pretendToBeVisual: true, virtualConsole: vm,
    beforeParse(w) {
      w.fetch = () => Promise.resolve({ ok: true, json: () => Promise.resolve({}), text: () => Promise.resolve('') });
      w.alert = () => { }; w.confirm = () => true;
      w.matchMedia = q => ({ matches: false, media: q, addListener() { }, removeListener() { }, addEventListener() { }, removeEventListener() { } });
      w.ResizeObserver = w.ResizeObserver || class { observe() { } unobserve() { } disconnect() { } };
      w.IntersectionObserver = w.IntersectionObserver || class { observe() { } unobserve() { } disconnect() { } };
      w.scrollTo = () => { };
      w.__CB_LIVE_FORCE_MOCK__ = true;
    }
  });
  await new Promise(r => setTimeout(r, 1200));
  const w = dom.window, d = w.document;
  const spk = d.getElementById('cbCallSpk');
  const ic = d.getElementById('cbCallSpkIc');
  assert.ok(spk && w.__cbLiveState, '통화 모듈이 붙지 않았다');
  spk.click();
  assert.equal(w.__cbLiveState.spkMuted, true, '스피커를 눌러도 음소거가 안 된다');
  assert.equal(spk.getAttribute('aria-pressed'), 'true', '눌림 상태가 표시되지 않는다');
  assert.match(ic.textContent, /🔇/, '음소거 아이콘(🔇)으로 바뀌지 않는다');
  assert.equal(spk.title, '스피커 켜기', '음소거 상태 안내 문구가 없다');
  spk.click();
  assert.equal(w.__cbLiveState.spkMuted, false, '다시 눌러도 스피커가 켜지지 않는다');
  assert.match(ic.textContent, /🔊/, '스피커 아이콘(🔊)으로 돌아오지 않는다');
  dom.window.close();
});

test('유지 — 말로 자동 끼어들기·종이 말풍선·[적용 확인]·Despina 는 그대로', () => {
  assert.match(html, /function checkBarge\(rms\)/, '말로 자동 끼어들기(checkBarge)가 사라졌다');
  assert.match(html, /function localBarge\(\)/, '끼어들기 처리(localBarge)가 사라졌다');
  assert.match(html, /var VOICE = 'Despina'/, 'Despina 목소리 고정이 사라졌다');
  assert.match(html, /cb-live-card/, '[적용 확인] 카드가 사라졌다');
  assert.match(html, /#chiefBubble \.cb-live-stage\{/, '말풍선 안 오렌지 캐릭터 영역(.cb-live-stage)이 사라졌다');
});

test('대화 로그 — 통화 자막도 같은 대화창(#cbMsgs)에 문자 말풍선(.cb-msg/.cb-bub)으로 쌓인다', () => {
  assert.match(html, /function chatBubble\(role\)/, '대화창에 붙이는 chatBubble 이 없다');
  assert.match(html, /window\.jisuChief\.addMsg\(role, ''\)/, '문자 답변과 같은 addMsg 를 쓰지 않는다');
  assert.doesNotMatch(html, /cb-live-line/, '옛 통화 자막 줄(.cb-live-line)이 남아 있다');
  assert.match(html, /addMsg:addMsg,/, 'window.jisuChief.addMsg 공개가 없다');
});

test('상단 배지 제거 — 모델명(Gemini 4 Live)·데모 배지 없이 연동 알약과 닫기만 남는다', () => {
  assert.equal(doc.getElementById('cbLiveMode'), null, '데모(모의 세션) 배지가 남아 있다');
  assert.equal(doc.querySelector('#cbLiveScr .cb-live-pill'), null, 'Gemini 4 Live 배지가 남아 있다');
  const head = doc.querySelector('#chiefBubble .cb-head');
  assert.ok(head && head.querySelector('#cbClose'), '말풍선 닫기(X) 버튼이 없다');
  assert.match(head.textContent, /대시보드 연동/, '연동 알약이 없다');
  assert.doesNotMatch(html, /case 'connecting': return \['연결 중…', 'Gemini 4 Live/, '상태 안내에 모델명이 남아 있다');
});
