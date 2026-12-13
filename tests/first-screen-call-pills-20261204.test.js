// 실행: node --test tests/first-screen-call-pills-20261204.test.js
// 2026-12-04 수뽕 님 최종 통합 지시(첨부 이미지 2장 · #36844 → #36871) —
//   채팅 말풍선과 통화 화면을 2개 화면으로 나누지 않고, 비서실장 말풍선 **하나**에 모두 합친다.
//   위에서부터: 연동 알약/닫기 → 오렌지 캐릭터+상태 한 줄 → 빠른 질문 칩 3개 → 대화창
//   (문자 답변·통화 자막·[적용 확인] 카드가 같은 곳에 쌓인다) → 입력창 → [🔊 스피커][📞 통화] 알약 2개 → 하단 줄.
//   · 따로 있던 🎧 실시간 통화 진입 줄, 별도 통화 오버레이(.cb-live-scr), 파란 🎙️ 마이크(Sulafat) 줄은 모두 없다.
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
const inner = () => doc.querySelector('#chiefBubble .cb-inner');

test('한 화면 — 테리어 비서실장·칩·대화창·입력창·🔊·📞 2버튼이 말풍선 안에 같이 있다', () => {
  const order = [...inner().children].map(el => el.id + ' ' + el.className);
  const pick = k => order.findIndex(x => x.split(' ').indexOf(k) > -1 || x.indexOf(k) > -1);
  assert.ok(pick('cbLiveStage') > -1, '비서실장 캐릭터 영역(#cbLiveStage)이 말풍선 안에 없다');
  assert.ok(pick('cbMsgs') > -1, '대화창(#cbMsgs)이 없다');
  /* 2026-12-13 수뽕 님 지시(#47084) — 🔊 스피커·📞 전화 버튼은 하단 알약에서 창 상단 우측 32×32 원형 2버튼으로 이동.
     버튼 줄 자체(#cbCallRow)와 두 버튼은 그대로 말풍선 안에 있다. */
  const row = doc.getElementById('cbCallRow');
  assert.ok(row, '스피커·전화 버튼 줄(#cbCallRow)이 없다');
  assert.ok(row.closest('.cb-head-right') && row.closest('.cb-head'), '#cbCallRow 가 창 상단 우측(.cb-head)으로 옮겨지지 않았다');
  assert.ok(doc.getElementById('cbCallSpk') && doc.getElementById('cbCallStart'), '🔊·📞 두 버튼이 없다');
  assert.equal(inner().children[0], doc.querySelector('#chiefBubble .cb-head'), '버튼 줄이 있는 상단 줄이 창 맨 위에 있지 않다');
  assert.ok(pick('cbLiveStage') < pick('cb-chips'), '캐릭터가 빠른 질문 칩보다 위에 있어야 한다');
  assert.ok(pick('cb-chips') < pick('cbMsgs'), '칩이 대화창 위에 있어야 한다');
  assert.ok(pick('cbMsgs') < pick('cbForm'), '대화창이 입력창 위에 있어야 한다');
  assert.ok(pick('cbForm') < pick('foot'), '입력창이 [새 대화·음성 설정·키 설정] 줄 위에 있어야 한다');
  assert.ok(doc.getElementById('cbLiveOrb'), '비서실장 캐릭터(#cbLiveOrb)가 없다');
  assert.ok(doc.getElementById('cbLiveSt'), '상태 한 줄(#cbLiveSt)이 없다');
  /* 2026-12-13 수뽕 님 #47460 — 58px 은 너무 작다는 지시로 PC 108px 로 키웠다(폰 92 · 초소형 82).
     말풍선 한 화면 구성(캐릭터 → 칩 → 대화창 → 입력창 → 하단 줄)은 그대로다. */
  assert.match(RULES.filter(r => /#chiefBubble \.cb-live-orb\s*\{/.test(r)).map(decl)[0] || '', /width:\s*108px; height:\s*108px/i, '캐릭터 크기가 108px 이 아니다');
  // 2026-12-13 — 오렌지 PNG → 테리어(투명 누끼) WebP
  assert.match(html, /chief-terrier\.webp/, '비서실장 테리어 이미지를 쓰지 않는다');
});

test('없앤 것 — 🎧 실시간 통화 줄 · 별도 통화 화면 · 파란 🎙️ 마이크(Sulafat) 줄', () => {
  assert.equal(doc.getElementById('cbLiveBar'), null, "🎧 '실시간 통화' 줄(#cbLiveBar)이 남아 있다");
  assert.equal(doc.getElementById('cbLiveOpen'), null, "'실시간 통화' 진입 버튼(#cbLiveOpen)이 남아 있다");
  assert.equal(doc.getElementById('cbLiveScr'), null, '별도 통화 오버레이(#cbLiveScr)가 남아 있다');
  assert.equal(doc.getElementById('cbLiveEnd'), null, '오버레이의 통화 종료 버튼(#cbLiveEnd)이 남아 있다');
  assert.equal(doc.getElementById('cbLiveSpeaker'), null, '오버레이의 스피커 버튼(#cbLiveSpeaker)이 남아 있다');
  assert.equal(doc.getElementById('voiceCommandBtn'), null, '파란 마이크 버튼(#voiceCommandBtn)이 남아 있다');
  /* #voiceStatus 는 2026-12-04 한 화면 통합 뒤 '음성 설정' 상자(#cbVoiceBox) 안의 상태 한 줄로만 남아 있다
     (Despina 미리듣기·저장 결과 표시). 예전처럼 말풍선에 따로 떠 있는 Sulafat 마이크 줄이 아니다. */
  const vs = doc.getElementById('voiceStatus');
  if (vs) assert.ok(vs.closest('#cbVoiceBox'), '#voiceStatus 가 음성 설정 상자 밖에 떠 있다');
  assert.doesNotMatch(html, /new SpeechRecognition\(\)/, '1회성 음성인식 코드가 남아 있다');
  assert.equal(html.indexOf('Sulafat'), -1, 'Sulafat 표기가 남아 있다');
});

test('하단 알약 2개 — [🔊 스피커] 왼쪽 · [📞 통화] 오른쪽(대기=연한 푸른색)', () => {
  const row = doc.getElementById('cbCallRow');
  const btns = [...row.querySelectorAll('button')];
  assert.equal(btns.length, 2, '알약이 2개가 아니다: ' + btns.map(b => b.id).join(','));
  assert.equal(btns[0].id, 'cbCallSpk', '왼쪽이 스피커 알약이 아니다');
  assert.equal(btns[1].id, 'cbCallStart', '오른쪽이 통화 알약이 아니다');
  assert.match(btns[0].textContent, /🔊/, '스피커 아이콘(🔊)이 없다');
  assert.equal(btns[0].getAttribute('aria-pressed'), 'false', '스피커가 음소거로 시작한다');
  assert.ok(btns[1].classList.contains('end'), '통화 알약 클래스(.end)가 없다');
  assert.ok(btns[1].querySelector('svg path'), '수화기 아이콘(SVG)이 없다');
  const endRule = RULES.filter(r => /#chiefBubble \.cb-live-btn\.end\s*\{/.test(r)).map(decl).pop() || '';
  assert.match(endRule, /linear-gradient\(180deg,\s*#EDF6FF/i, '대기 통화 알약이 연한 푸른색(#EDF6FF→#CFE6FF)이 아니다');
  assert.match(endRule, /color:\s*#17518F/i, '대기 수화기가 #17518F 가 아니다');
  const liveRule = RULES.filter(r => /#chiefBubble \.cb-live-btn\.end\.is-live\s*\{/.test(r)).map(decl).pop() || '';
  assert.match(liveRule, /linear-gradient\(180deg,\s*#FFF1F0\s+0%,\s*#FFD6D3\s+100%\)/i, '대화 중 알약이 연한 붉은색이 아니다');
  assert.match(liveRule, /color:\s*#B3261E/i, '대화 중 글자가 짙은 레드가 아니다');
  assert.match(RULES.filter(r => /#chiefBubble \.cb-live-btn\.end\.is-live \.cb-live-bicon svg\s*\{/.test(r)).map(decl).pop() || '', /fill:\s*#C62828/i, '대화 중 수화기가 #C62828 이 아니다');
});

function boot() {
  const vm = new VirtualConsole();
  vm.on('jsdomError', () => { });
  return new JSDOM(html, {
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
}

test('동작 — 통화 알약: 시작(연한 붉은색) → 종료(연한 푸른색), 자막은 같은 대화창에 쌓인다', async () => {
  const dom = boot();
  await new Promise(r => setTimeout(r, 900));
  const w = dom.window, d = w.document;
  const call = d.getElementById('cbCallStart');
  assert.ok(w.__cbLiveState && call, '통화 모듈이나 통화 알약이 없다');
  const before = d.getElementById('cbMsgs').children.length;
  call.click();
  assert.notEqual(w.__cbLiveState.st, 'idle', '통화 알약을 눌러도 세션이 시작되지 않는다');
  assert.ok(call.classList.contains('is-live'), '대화 중인데 알약이 연한 붉은색(is-live)이 아니다');
  assert.match(call.getAttribute('aria-label') || '', /종료/, '대화 중 알약 설명이 종료가 아니다');
  assert.equal(w.__cbLiveDebug().overlay, true, '말풍선이 통화 중 상태(cb-live-on)가 아니다');
  assert.ok(d.getElementById('cbMsgs').children.length > before, '통화 안내/자막이 같은 대화창에 쌓이지 않는다');
  call.click();
  assert.equal(w.__cbLiveState.st, 'idle', '통화 알약을 다시 눌러도 통화가 끝나지 않는다');
  assert.equal(call.classList.contains('is-live'), false, '통화를 끝냈는데 알약이 붉은색으로 남아 있다');
  assert.match(call.getAttribute('aria-label') || '', /시작/, '통화를 끝낸 뒤 알약 설명이 시작이 아니다');
  dom.window.close();
});

test('동작 — 스피커 알약: spkMuted 토글, 통화를 걸어도 음소거가 유지된다', async () => {
  const dom = boot();
  await new Promise(r => setTimeout(r, 900));
  const w = dom.window, d = w.document;
  const spk = d.getElementById('cbCallSpk'), ic = d.getElementById('cbCallSpkIc');
  assert.ok(spk && w.__cbLiveState, '통화 모듈이 붙지 않았다');
  spk.click();
  assert.equal(w.__cbLiveState.spkMuted, true, '스피커를 눌러도 음소거가 안 된다');
  assert.equal(spk.getAttribute('aria-pressed'), 'true', '눌림 상태가 표시되지 않는다');
  assert.match(ic.textContent, /🔇/, '음소거 아이콘(🔇)으로 바뀌지 않는다');
  d.getElementById('cbCallStart').click();
  assert.equal(w.__cbLiveState.spkMuted, true, '통화를 걸면 음소거가 풀린다');
  assert.match(ic.textContent, /🔇/, '통화를 걸어도 스피커 표시가 음소거로 남지 않는다');
  spk.click();
  assert.equal(w.__cbLiveState.spkMuted, false, '다시 눌러도 스피커가 켜지지 않는다');
  dom.window.close();
});
