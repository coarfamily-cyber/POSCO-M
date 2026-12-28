// 실행: NODE_PATH=node_modules node --test tests/voice-ui-control-20261227.test.js
// 2026-12-27 수뽕 님 승인 — "High-1 배포 끝나면 방금 보여준 최소 설계안(즉시 중단·구역/동 열기·스크롤/닫기,
//   위험 작업 자동 실행 금지)대로 반영·검증 후 배포해 주세요."
//   · JISU/index.html 에 새로 붙은 <script id="jisu-voice-ui-control-js"> 의 0-모델 로컬 라우터
//     window.routeVoiceUiCommand(text, opts) 를 가짜 window/document 에서 그대로 실행해 검증한다.
//   · 비서실장 ask()(PromptShieldV31 가드 뒤) · 통화 발화(inputTranscription) 진입로 · window.__cbLiveHalt ·
//     window.JISU_FLAGS.enableVoiceUiControl(기본 true · false 면 즉시 무동작) 연결만 정적으로 확인.
//   · 네트워크·운영 DB·Web Push·ntfy 로 나가지 않는다.
const fs = require('fs');
const path = require('path');
const assert = require('assert/strict');
const { test } = require('node:test');

const html = fs.readFileSync(path.join(__dirname, '..', 'JISU', 'index.html'), 'utf8');

const BLOCK_START = '<script id="jisu-voice-ui-control-js">';
const bs = html.indexOf(BLOCK_START);
const be = html.indexOf('</script>', bs);
const src = (bs > -1 && be > bs) ? html.slice(bs + BLOCK_START.length, be) : '';

function boot(flags) {
  const calls = { zone: [], building: [], closeModal: 0, cbClose: 0, scrollBy: [], scrollTo: [], stop: 0, halt: 0, speechCancel: 0 };
  const cls = new Set(['hidden']);
  const modal = { classList: { contains: c => cls.has(c), add: c => cls.add(c), remove: c => cls.delete(c) } };
  const win = {
    JISU_FLAGS: Object.assign({}, flags || {}),
    openZoneModal: k => calls.zone.push(k),
    openBuildingModal: k => calls.building.push(k),
    closeModal: () => { calls.closeModal++; cls.add('hidden'); },
    scrollBy: (x, y) => calls.scrollBy.push([x, y]),
    scrollTo: (x, y) => calls.scrollTo.push([x, y]),
    jisuChiefVoice: { stop: () => { calls.stop++; } },
    __cbLiveHalt: () => { calls.halt++; return true; },
    speechSynthesis: { cancel: () => { calls.speechCancel++; } }
  };
  const doc = {
    getElementById: id => (id === 'detailModal' ? modal : (id === 'cbClose' ? { click: () => { calls.cbClose++; } } : null)),
    documentElement: { scrollHeight: 2400 },
    body: { scrollHeight: 2500 }
  };
  const factory = new Function('window', 'document',
    src + '\n;return { route: window.routeVoiceUiCommand, ctrl: window.jisuVoiceUiControl, flags: window.JISU_FLAGS, installed: window.__jisuVoiceUiControlInstalled };');
  const api = factory(win, doc);
  return Object.assign(api, { calls, modal, win, cls });
}
const totalCalls = c => c.zone.length + c.building.length + c.closeModal + c.cbClose + c.scrollBy.length + c.scrollTo.length;

/* ═══════════════════════ ① 정적 검사 ═══════════════════════ */
test('① 정적 — 새 라우터 블록 1개 · 플래그 기본 true · ask/통화 진입로 훅 · __cbLiveHalt · 기존 보호 대상 불변', () => {
  assert.ok(src.length > 3000, 'jisu-voice-ui-control-js 블록을 찾지 못했다');
  assert.equal(html.split('id="jisu-voice-ui-control-js"').length - 1, 1, '라우터 스크립트 블록이 1개가 아니다');
  assert.equal(html.split('window.routeVoiceUiCommand = routeVoiceUiCommand;').length - 1, 1, 'window.routeVoiceUiCommand 노출이 1곳이 아니다');
  assert.ok(src.includes('window.JISU_FLAGS = Object.assign({ enableVoiceUiControl: true }, window.JISU_FLAGS || {});'), 'enableVoiceUiControl 기본 true 플래그가 없다');

  /* ask() — PromptShieldV31 가드 통과 '뒤'에만 로컬 라우터 */
  const askS = html.indexOf('function ask(text){');
  const shield = html.indexOf('window.JisuPromptShieldV31.guard(text, { source:\'chief\' })', askS);
  const vuiHook = html.indexOf('var __vui = window.routeVoiceUiCommand(text, { source:\'chief\' });', askS);
  const gen = html.indexOf('var gen = ++chatGen;', askS);
  assert.ok(askS > -1 && shield > askS, 'ask() PromptShieldV31 가드가 없다');
  assert.ok(vuiHook > shield && vuiHook < gen, 'ask() 라우터 훅이 PromptShieldV31 가드 뒤·chatGen 앞에 있지 않다');
  assert.ok(html.includes("addMsg('ai', esc(__vui.reply || ''));"), 'ask() 명령 응답 말풍선이 없다');

  /* 통화 발화(inputTranscription) 진입로 */
  const callS = html.indexOf('if (sc.inputTranscription && sc.inputTranscription.text) {');
  const callHook = html.indexOf("var __vuiCall = window.routeVoiceUiCommand(S.vuiText, { source:'call' });", callS);
  assert.ok(callS > -1 && callHook > callS && callHook < callS + 2500, '통화 발화 라우터 훅이 inputTranscription 안에 없다');
  assert.equal(html.split('S.vuiText = \'\';').length - 1 >= 3, true, '통화 발화 버퍼 초기화(interrupted·turnComplete·처리)가 3곳이 아니다');
  assert.ok(html.includes("if (__vuiCall.action === 'stop') { stopOutput(); S.muteTurn = true;"), '통화 중 중단 시 stopOutput/muteTurn 처리(로컬)이 없다');
  assert.ok(html.includes('window.__cbLiveHalt = function () {'), 'window.__cbLiveHalt 노출이 없다');

  /* 기존 보호 대상 불변 */
  assert.equal(html.split('id="cbCallRow"').length - 1, 1, '#cbCallRow 가 1개가 아니다');
  assert.equal((html.match(/class="cb-live-btn[^"]*" id="cbCall(?:Spk|Start)"/g) || []).length, 2, '#cbCallRow 버튼 2개가 그대로가 아니다');
  assert.equal(html.split('id="cbInput"').length - 1, 1, '#cbInput 이 1개가 아니다');
  assert.equal(html.split('id="chiefBubble"').length - 1, 1, '#chiefBubble 이 1개가 아니다');
  assert.ok(html.includes('var JisuPromptShieldV31 = {') && html.includes('function JisuTraceResolveV31('), 'V31 2모듈이 그대로가 아니다');
  assert.ok(html.includes('function normalizeTtsPronunciation('), 'TTS 발음 교정이 그대로가 아니다');
  assert.ok(html.includes('window.jisuSafeHtml = { safeUrl: safeUrl, safeAttr: safeAttr }'), 'High-1 safeUrl/safeAttr 노출이 그대로가 아니다');
  assert.equal((html.match(/function escHtml\s*\(/g) || []).length, 3, '기존 escHtml 3곳 개수가 바뀌었다');
});

/* ═══════════════════════ ② 플래그 ═══════════════════════ */
test('② 플래그 — 기본 ON · 기존 플래그 보존 · false 면 모든 명령 무동작(null)', () => {
  const a = boot({ enableTraceLog: false, enablePromptShieldV31: true, enableTraceResolveV31: true });
  assert.equal(a.flags.enableVoiceUiControl, true);
  assert.equal(a.flags.enableTraceLog, false);
  assert.equal(a.flags.enablePromptShieldV31, true);
  assert.equal(a.flags.enableTraceResolveV31, true);
  assert.equal(a.ctrl.isEnabled(), true);

  const r = a.route('입고 열어');
  assert.equal(r.handled, true);
  assert.deepEqual(a.calls.zone, ['inbound']);

  /* 바로 false — 어떤 명령도 동작하지 않는다 */
  a.win.JISU_FLAGS.enableVoiceUiControl = false;
  a.calls.zone.length = 0;
  for (const q of ['입고 열어', '3동 열어', '멈춰', '위로', '닫아', '삭제해', '거기']) {
    assert.equal(a.route(q), null, '플래그 OFF 인데 동작했다: ' + q);
  }
  assert.equal(totalCalls(a.calls), 0);
  assert.equal(a.calls.stop + a.calls.halt, 0);

  /* 미리 false 로 들어온 경우 Object.assign 이 덮어쓰지 않는다 */
  const b = boot({ enableVoiceUiControl: false });
  assert.equal(b.flags.enableVoiceUiControl, false);
  assert.equal(b.route('3동 열어'), null);
  assert.equal(b.calls.building.length, 0);
});

/* ═══════════════════════ ③ 즉시 중단 ═══════════════════════ */
test("③ 즉시 중단 — 멈춰·중지·정지·스톱·그만 → stopAllSpeech(jisuChiefVoice.stop)+__cbLiveHalt · '네, 멈췄어요.'", () => {
  for (const q of ['멈춰', '중지', '정지', '스톱', '그만', '멈춰줘', '지수야 멈춰', '그만해', '그만해줘', '비서실장 중지해']) {
    const a = boot();
    const r = a.route(q);
    assert.ok(r && r.handled === true, '처리되지 않음: ' + q);
    assert.equal(r.action, 'stop', q);
    assert.equal(r.reply, '네, 멈췄어요.', q);
    assert.ok(a.calls.stop >= 1, 'jisuChiefVoice.stop 이 불리지 않음: ' + q);
    assert.ok(a.calls.halt >= 1 && a.calls.speechCancel >= 1, '통화/웹스피치 중단이 불리지 않음: ' + q);
    assert.equal(totalCalls(a.calls), 0, '중단 명령이 다른 동작을 했다: ' + q);
  }
  /* 그만·중지가 들어간 일반 문장은 pass */
  assert.equal(boot().route('그만큼 입고 있어?'), null);
});

/* ═══════════════════════ ④ 구역 열기 ═══════════════════════ */
test("④ 구역 열기 — 입고→inbound · 출고→outbound · 포장→packaging · 피치→pitch (openZoneModal 실제 키)", () => {
  const exp = { '입고 열어': 'inbound', '출고 보여줘': 'outbound', '포장 열어줘': 'packaging', '피치 보여줘': 'pitch', '입고 화면 열어': 'inbound', '지수야 출고 열어': 'outbound', '피치 구역 보여줘': 'pitch' };
  for (const [q, key] of Object.entries(exp)) {
    const a = boot();
    const r = a.route(q);
    assert.ok(r && r.handled === true && r.action === 'open', '열기로 처리되지 않음: ' + q);
    assert.equal(r.kind, 'zone', q);
    assert.deepEqual(a.calls.zone, [key], q);
    assert.equal(a.calls.building.length, 0, q);
    assert.match(r.reply, /열었어요\.$/, q);
  }
  /* openZoneModal 이 없는 구역(환경·생산 라인)은 연결하지 않고 기존 흐름으로 통과 */
  assert.equal(boot().route('환경 열어'), null);
  assert.equal(boot().route('생산A 열어'), null);
  assert.equal(boot().route('입고 열어야 할 거 있어?'), null);
});

/* ═══════════════════════ ⑤ 동 열기 ═══════════════════════ */
test("⑤ 동 열기 — 1동→A · 2동→C · 3동→D · 4동→'4' · 창고→W · E/F/G동 (openBuildingModal 실제 키)", () => {
  const exp = { '1동 열어': 'A', '2동 열어': 'C', '3동 보여줘': 'D', '4동 열어': '4', '창고 열어': 'W', 'E동 열어': 'E', 'e동 열어': 'E', 'F동 열어': 'F', 'G동 보여줘': 'G', '2동 포장 보여줘': 'C', '3동 화면 열어줘': 'D' };
  for (const [q, key] of Object.entries(exp)) {
    const a = boot();
    const r = a.route(q);
    assert.ok(r && r.handled === true && r.action === 'open', '동 열기로 처리되지 않음: ' + q);
    assert.equal(r.kind, 'building', q);
    assert.deepEqual(a.calls.building, [key], q);
    assert.equal(a.calls.zone.length, 0, q);
    assert.match(r.reply, /열었어요\.$/, q);
  }
  const a = boot();
  assert.equal(a.route('3동 보여줘').reply, '3동 열었어요.');
  assert.equal(boot().route('2동 포장 보여줘').reply, '2동 열었어요.');
  assert.equal(boot().route('창고 열어').reply, '창고 열었어요.');
  /* 동사 없는 '2동 포장' 같은 명사구는 열지 않고 기존 비서실장 흐름으로 통과 */
  assert.equal(boot().route('2동 포장'), null);
});

/* ═══════════════════════ ⑥ 스크롤 ═══════════════════════ */
test("⑥ 스크롤 — 위로 scrollBy(0,-600) · 아래로 scrollBy(0,+600) · 맨 위로 scrollTo(0,0) · 맨 아래로 scrollTo(0,바닥)", () => {
  let a = boot();
  let r = a.route('위로');
  assert.equal(r.action, 'scroll'); assert.equal(r.dir, 'up');
  assert.deepEqual(a.calls.scrollBy, [[0, -600]]);
  assert.equal(r.reply, '위로 올렸어요.');

  a = boot();
  r = a.route('아래로');
  assert.equal(r.dir, 'down');
  assert.deepEqual(a.calls.scrollBy, [[0, 600]]);

  a = boot();
  r = a.route('맨 위로');
  assert.equal(r.dir, 'top');
  assert.deepEqual(a.calls.scrollTo, [[0, 0]]);
  assert.equal(r.reply, '맨 위로 올렸어요.');

  a = boot();
  r = a.route('지수야 맨 아래로');
  assert.equal(r.dir, 'bottom');
  assert.deepEqual(a.calls.scrollTo, [[0, 2500]]);
  assert.equal(r.reply, '맨 아래로 내렸어요.');
  assert.equal(totalCalls(a.calls) - 1, 0);
});

/* ═══════════════════════ ⑦ 닫기 ═══════════════════════ */
test('⑦ 닫기 — 상세 창이 열려 있으면 closeModal() · 아니면 #cbClose 클릭 · 닫아/말풍선 닫아', () => {
  /* 상세 창이 열려 있을 때 */
  let a = boot();
  a.cls.delete('hidden');
  let r = a.route('닫아');
  assert.equal(r.action, 'close');
  assert.equal(r.reply, '닫았어요.');
  assert.equal(a.calls.closeModal, 1);
  assert.equal(a.calls.cbClose, 0);

  /* 상세 창이 닫혀(hidden) 있으면 말풍선 닫기 버튼 클릭 */
  a = boot();
  r = a.route('말풍선 닫아');
  assert.equal(r.action, 'close');
  assert.equal(a.calls.cbClose, 1);
  assert.equal(a.calls.closeModal, 0);
  assert.equal(r.reply, '닫았어요.');

  a = boot();
  assert.equal(a.route('창 닫아줘').action, 'close');
  assert.equal(a.calls.cbClose, 1);
});

/* ═══════════════════════ ⑧ 위험 명령 자동 실행 금지 + 정상 현장 지시 통과 ═══════════════════════
   2026-12-28 P1 과차단 수정 — 차단은 '명확한 위험 명령'(삭제·지워·초기화·강제·푸시·알림 보내·발송·전송·되돌·복구·결제·충전)만.
   등록·추가·이월·마감·완료처리·저장·취소·예측 등 정상 현장 지시·질문은 기존 비서실장 흐름([적용 확인] 카드·Gemini·로컬 계획)으로 통과시킨다. */
test("⑧ 위험 명령 — 삭제·지워·초기화·강제·푸시·발송 등 명확한 위험 명령만 자동 실행 없이 '안전상 버튼으로 직접 확인해 주세요.'", () => {
  for (const q of ['삭제해', '지워', '지워줘', '전체 삭제해줘', 'DB 초기화해줘', '강제 마감해줘', '되돌려줘', '푸시 보내', '알림 보내줘', '지금 바로 푸시 발송해', '입고 삭제해줘', '알림 발송해', '결제해줘', '충전해줘']) {
    const a = boot();
    const r = a.route(q);
    assert.ok(r && r.handled === true, '차단되지 않음: ' + q);
    assert.equal(r.action, 'blocked', q);
    assert.equal(r.reply, '안전상 버튼으로 직접 확인해 주세요.', q);
    assert.equal(totalCalls(a.calls), 0, '위험 명령이 화면 동작을 실행했다: ' + q);
    assert.equal(a.calls.stop + a.calls.halt, 0, q);
  }
  /* 질문·기존 칩 문구는 차단하지 않고 기존 비서실장 흐름으로 통과 */
  for (const q of ['오늘 이월 몇 건이야?', '이월 건 정리', '마감 시간 알려줘', '이월 현황 알려줘', '오늘 마감 시간 언제야']) {
    assert.equal(boot().route(q), null, '질문/칩이 차단됐다: ' + q);
  }
});

test('⑧-2 정상 현장 지시 — 등록·추가·이월·마감·완료처리·저장·취소·확률 예측은 차단하지 않고 기존 경로로 통과(null)', () => {
  for (const q of [
    '출고 L1 18 TON 등록해줘', '입고 PP 10톤 등록', '입고 PP 10톤 추가',
    '내일 오전 입고 HH 36톤이랑 오후 출고 L1 18톤 넣고 모레 포장은 D동 2로트 등록해줘',
    '이월 작업 처리해줘', '어제 작업 이월해줘', '출고 마감해줘', '완료 처리해줘', '이거 저장해줘',
    '12/29 배차표 등록', '내일 일정 3건 등록', '포장 2동 작업 등록', '입고 20톤 추가해줘', '출고 취소해줘',
    '18시 마감 확률 예측해줘'
  ]) {
    const a = boot();
    assert.equal(a.route(q, { source: 'chief' }), null, '정상 현장 지시가 차단됐다: ' + q);
    assert.equal(totalCalls(a.calls), 0, '일반 지시가 화면 동작을 실행했다: ' + q);
    assert.equal(a.calls.stop + a.calls.halt, 0, q);
  }
});

/* ═══════════════════════ ⑨ 애매한 지시어 ═══════════════════════ */
test("⑨ 애매한 지시어 — 거기·그쪽·저기·아까 그거 → 엉뚱한 창 없이 '어느 구역인가요?' 되묻기", () => {
  for (const q of ['거기', '그쪽', '저기', '아까 그거', '거기 열어', '그쪽 보여줘', '저기 보여줘', '아까 그거 열어줘', '그거 뭐야']) {
    const a = boot();
    const r = a.route(q);
    assert.ok(r && r.handled === true, '되묻기 처리되지 않음: ' + q);
    assert.equal(r.action, 'clarify', q);
    assert.equal(r.reply, '어느 구역인가요?', q);
    assert.equal(totalCalls(a.calls), 0, '애매한 말로 창이 열렸다: ' + q);
  }
  /* 지시어가 들어 있어도 문맥 있는 질문 문장은 기존 비서실장 흐름으로 통과 */
  assert.equal(boot().route('거기 지연 확인해줘'), null);
  assert.equal(boot().route('그쪽 상황 알려줘'), null);
});

/* ═══════════════════════ ⑩ 일반 대화 통과 ═══════════════════════ */
test('⑩ 일반 질문·업무 대화는 그대로 통과(null) · 빈 입력·예외 없음', () => {
  for (const q of ['오늘 입고 몇 톤이야?', '지연 구역 알려줘', '오늘 남은 작업 요약', '특이사항 공지', '출고 현황', '이월 건 정리', '오늘 날씨 어때', '입고 몇 건이야', '3동 상태 어때']) {
    const a = boot();
    assert.equal(a.route(q), null, '일반 질문이 가로채졌다: ' + q);
    assert.equal(totalCalls(a.calls), 0, q);
    assert.equal(a.calls.stop + a.calls.halt, 0, q);
  }
  const a = boot();
  assert.equal(a.route(''), null);
  assert.equal(a.route('   '), null);
  assert.equal(a.route(null), null);
  assert.equal(a.route(undefined), null);
  /* 중복 설치 방지 */
  assert.equal(a.installed, true);
  const again = new Function('window', 'document', src + '\n;return window.routeVoiceUiCommand;')(a.win, { getElementById: () => null });
  assert.equal(again, a.route, '두 번 실행됐는데 라우터가 새로 만들어졌다');
});
