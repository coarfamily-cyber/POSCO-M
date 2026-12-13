// 실행: NODE_PATH=<jsdom 설치 경로> node --test tests/proactive-chief-20261203.test.js
// 2026-12-03 능동형 비서실장 이식 — 수뽕 님 "능동형 비서실장까지 모두 배포해줘 … 에러나거나 버그생기거나 디자인 바뀌거나 하면 안된다 절대"
//   · 후속 제안 칩(.cb-followups · .cb-fu-btn) — AI 답변 아래에 최대 2개, 누르면 그 질문으로 이어서 대화
//   · 선제 질문 카드(.cb-proactive-tag) — 교대 40분 전 미완료 / 3시간 이상 지연 / 08:15 이후 미반영 예약
//   · 교대 대화형 인수인계 — 브리핑을 보여 준 직후 한 번만 묻는다(jisu-chief-proactive-seen-v1 로 하루 1회)
//   · 이식 범위: CSS/JS 만. Firebase 에 쓰는 원격 오류 기록기(errors_9m4k2p)는 이식하지 않는다.
const fs = require('fs');
const path = require('path');
const assert = require('assert/strict');
const { test } = require('node:test');
const { JSDOM } = require('jsdom');

const FILE = process.argv[2] && !process.argv[2].endsWith('.test.js') ? process.argv[2] : path.join(__dirname, '..', 'JISU', 'index.html');
const html = fs.readFileSync(FILE, 'utf8');
const doc = new JSDOM(html).window.document;
const RULES = [...doc.styleSheets].flatMap(s => { try { return [...s.cssRules]; } catch (e) { return []; } }).map(r => r.cssText);

test('CSS — 후속 제안 칩이 비서실장 말풍선 안에만 있고, 선제 질문 라벨(2026-12-04 제거)은 없다', () => {
  const fu = RULES.filter(r => r.includes('.cb-fu-btn'));
  assert.ok(fu.length > 0, '.cb-fu-btn 스타일이 없다');
  assert.ok(fu.every(r => /#chiefBubble/.test(r)), '말풍선(#chiefBubble) 밖으로 새는 칩 규칙이 있다');
  assert.ok(fu.some(r => /border-radius:\s*9999px/.test(r)), '칩이 알약(radius 9999px)이 아니다');
  assert.ok(fu.some(r => /\.cb-fu-btn\.is-dismiss/.test(r)), '닫기(is-dismiss) 칩 스타일이 없다');
  /* 2026-12-04 수뽕 님 "선제질문 이라는 텍스트는 빼줘" — 태그 칩은 화면에서 사라졌다 */
  const tag = RULES.filter(r => r.includes('.cb-proactive-tag'));
  assert.equal(tag.length, 0, '.cb-proactive-tag 스타일이 남아 있다');
  const wrap = RULES.filter(r => r.includes('.cb-followups'));
  assert.ok(wrap.some(r => /flex-wrap:\s*wrap/.test(r)), '후속 제안 줄이 줄바꿈(flex-wrap)되지 않는다');
});

test('프롬프트 — 되묻기·후속 제안(followups) 규칙과 응답 JSON', () => {
  assert.ok(html.includes('애매한 지시 되묻기'), '되묻기 규칙이 프롬프트에 없다');
  assert.ok(html.includes("'후속 제안(followups):"), '후속 제안 규칙이 프롬프트에 없다');
  /* 응답 JSON 예시에 followups 배열이 있어야 후속 제안 칩이 그려진다 */
  const q = '"';
  assert.ok(html.includes(q + 'actions' + q + ':[], ' + q + 'followups' + q + ':[]}'), '응답 JSON 예시에 followups 가 없다');
  /* 2026-12-08 빌드 2055 — 출력 토큰은 라우팅 티어(maxTokens)가 정한다(단순 1024 / 일괄 4096) */
  assert.match(html, /maxOutputTokens: route\.maxTokens/, '후속 제안까지 담을 출력 토큰이 라우팅 값이 아니다');
});

test('동작 코드 — 후속 제안 렌더·클릭, 선제 질문 3종, 인수인계 1회', () => {
  /* 응답 → 칩 */
  assert.ok(html.includes("fuWrap.className = 'cb-followups';"), '후속 제안 줄을 만드는 코드가 없다');
  assert.ok(html.includes("b.setAttribute('data-cb-followup', q);"), '칩 클릭 표식(data-cb-followup)이 없다');
  /* 클릭 3종: 이어 묻기 · 닫기 · 입력 포커스 */
  assert.ok(html.includes("closest('[data-cb-followup]')"), '후속 제안 클릭 처리기가 없다');
  assert.ok(html.includes("closest('[data-cb-dismiss]')"), '닫기 처리기가 없다');
  assert.ok(html.includes("closest('[data-cb-focus]')"), '입력 포커스 처리기가 없다');
  /* 선제 질문 */
  assert.ok(html.includes('function checkProactiveAlerts(opts)'), '선제 질문 검사 함수가 없다');
  /* 2026-12-13 수뽕 님 — 자동 선제 알림 카드는 중단(스위치·게이트가 있어야 한다) */
  assert.ok(html.includes('var PROACTIVE_AUTO_CARDS = false;'), '자동 선제 카드 중단 스위치가 없다');
  assert.ok(/function checkProactiveAlerts\(opts\)\{\s*\n\s*try\{\s*\n\s*if\(!PROACTIVE_AUTO_CARDS/.test(html), '자동 선제 카드 게이트가 없다');
  assert.ok(!html.includes('cb-proactive-tag">'), '선제 질문 라벨 칩이 화면에 남아 있다');
  assert.ok(!html.includes("histPush('m', '[선제 질문] '"), '대화 기록에 선제 질문 라벨이 남는다');
  assert.ok(html.includes("'교대 마감 40분 전'"), '교대 40분 전 경고가 없다');
  assert.ok(html.includes("'장시간 지연 감지'"), '3시간 지연 감지가 없다');
  assert.ok(html.includes("'미반영 예약 감지'"), '미반영 예약 감지가 없다');
  assert.ok(html.includes('setInterval(checkProactiveAlerts, 180000)'), '3분 주기 검사가 없다');
  /* 인수인계 — 하루 1회 */
  assert.ok(html.includes('function appendHandoverPrompt('), '인수인계 프롬프트가 없다');
  assert.ok(html.includes("var PROACTIVE_KEY = 'jisu-chief-proactive-seen-v1';"), '하루 1회 기억 키가 없다');
  assert.ok(/showBriefingMessage\(b\);\s*\n\s*try\{ appendHandoverPrompt\(b && b\.id\); \}/.test(html), '브리핑 뒤 인수인계 호출이 없다');
});

test('이식 범위 — Firebase 에 쓰는 원격 오류 기록기는 들어오지 않았다', () => {
  assert.equal(html.includes('errors_9m4k2p'), false, '원격 오류 기록기(errors_9m4k2p)가 함께 이식됐다 — Firebase 쓰기 금지');
  assert.equal(html.includes('jisu-error-logs-v1'), false, '원격 오류 기록기(localStorage 로그)가 함께 이식됐다');
});

test('격리 DOM — 말풍선의 후속 제안 칩을 눌러도 예외 없이 처리된다', async () => {
  const dom = new JSDOM(html, { runScripts: 'dangerously', pretendToBeVisual: true, url: 'https://example.test/JISU/' });
  const w = dom.window;
  w.matchMedia = w.matchMedia || (() => ({ matches: false, addListener() { }, removeListener() { }, addEventListener() { }, removeEventListener() { } }));
  const sleep = ms => new Promise(r => setTimeout(r, ms));
  try {
    await sleep(500);
    const bubble = w.document.getElementById('chiefBubble');
    assert.ok(bubble, '비서실장 말풍선이 없다');
    /* 닫기 칩 — 클릭하면 줄이 사라지고 안내 문구가 남는다(네트워크 없이 처리되는 경로) */
    const bar = w.document.createElement('div');
    bar.className = 'cb-followups';
    const b1 = w.document.createElement('button');
    b1.type = 'button'; b1.className = 'cb-fu-btn is-dismiss'; b1.setAttribute('data-cb-dismiss', '1'); b1.textContent = '확인했어';
    bar.appendChild(b1);
    bubble.appendChild(bar);
    b1.click();
    await sleep(100);
    assert.equal(w.document.querySelectorAll('#chiefBubble .cb-followups').length, 0, '닫기 칩을 눌러도 줄이 남아 있다');
    /* 이어 묻기 칩 — 키가 없으면 안내만 하고 예외가 나지 않는다 */
    const bar2 = w.document.createElement('div');
    bar2.className = 'cb-followups';
    const b2 = w.document.createElement('button');
    b2.type = 'button'; b2.className = 'cb-fu-btn'; b2.setAttribute('data-cb-followup', '오늘 남은 작업 요약'); b2.textContent = '남은 작업 요약';
    bar2.appendChild(b2);
    bubble.appendChild(bar2);
    b2.click();
    await sleep(300);
    assert.equal(w.document.querySelectorAll('#chiefBubble .cb-followups').length, 0, '이어 묻기 칩을 누르면 그 줄이 사라져야 한다');
  } finally {
    try { w.close(); } catch (e) { }
  }
});
