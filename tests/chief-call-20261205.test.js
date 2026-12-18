// 실행: node --test tests/chief-call-20261205.test.js
// 2026-12-05 수뽕 님 승인·지시 — "오전 07시 오후 17시 확인후 관리자헌테 통화알림 보내줘"
//   · 스크립트(scheduled-actions/jisu-chief-call)가 jisu-chief-briefing-v1 에 kind:'call',
//     call:{count, lines[], summary[], speech} 을 남기면 관리자 화면이 크림 유리 수신 팝업을 띄운다.
//   · [통화 받기] → 말풍선 + Gemini 4 Live(Kore) 통화가 열리고 비서실장이 보고를 먼저 말한다.
//   · 말로 "3·4호기 알림 꺼줘" → propose_env_ack → [적용 확인] → jisuEnvAck(앱의 기존 [확인] 경로).
//   · ?zone= 작업자·?kiosk=1 키오스크 화면에는 뜨지 않는다.
const fs = require('fs');
const path = require('path');
const assert = require('assert/strict');
const { test } = require('node:test');
const { JSDOM, VirtualConsole } = require('jsdom');

const ROOT = path.join(__dirname, '..', 'JISU');
const FILE = process.argv[2] && !process.argv[2].endsWith('.test.js') ? process.argv[2] : path.join(ROOT, 'index.html');
const html = fs.readFileSync(FILE, 'utf8');
const swjs = fs.readFileSync(path.join(ROOT, 'sw.js'), 'utf8');
const doc = new JSDOM(html).window.document;
const RULES = [...doc.styleSheets].flatMap(s => { try { return [...s.cssRules]; } catch (e) { return []; } }).map(r => r.cssText);
const decl = r => { const m = r.match(/\{([\s\S]*)\}/); return m ? m[1] : ''; };

/* 2026-12-06: 날짜를 고정하면 다음 날부터 '알림 끄기(ack)' 기대값이 어긋난다.
   앱은 ack 에 오늘(KST) 날짜를 적으므로 테스트도 오늘을 쓴다. */
const TODAY = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Seoul', year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date());
const CALL = {
  id: '2026-12-05-0700', slot: 'am', kind: 'call', title: '📞 07:00 통화 보고 · 주간',
  text: '12. 05. 07:00 기준 · 12. 05.(토) 주간\n📋 금일작업 **3건** — 완료 **0** · 남음 **3**',
  createdAt: Date.now(), expiresAt: Date.now() + 3600e3, photos: [], photoIds: [],
  call: {
    count: 2,
    lines: ['환경 **3·4호기 알림** 7일 경과', '입고 **PP밴드** 미완료'],
    summary: ['환경 3·4호기 알림이 7일 지났는데 끌까요?', '입고 PP밴드 건도 아직 미완료예요.'],
    speech: '지수 주민님, 환경 3·4호기 알림이 7일 지났는데 끌까요? 입고 PP밴드 건도 아직 미완료예요.',
    units: ['3,4'], digest: 'test0001'
  }
};

function boot(opts = {}) {
  const vm = new VirtualConsole();
  vm.on('jsdomError', () => {});
  const url = opts.url || 'https://jisu.test/POSCO-M/JISU/index.html';
  return new JSDOM(html, {
    url, runScripts: 'dangerously', pretendToBeVisual: true, virtualConsole: vm,
    beforeParse(w) {
      w.__fetches = [];
      w.fetch = opts.fetch || (() => Promise.resolve({ ok: true, json: () => Promise.resolve({}), text: () => Promise.resolve('') }));
      w.alert = () => {}; w.confirm = () => true;
      w.matchMedia = q => ({ matches: opts.mobile ? /max-width:\s*720px/.test(String(q)) : false, media: q, addListener() {}, removeListener() {}, addEventListener() {}, removeEventListener() {} });
      w.ResizeObserver = w.ResizeObserver || class { observe() {} unobserve() {} disconnect() {} };
      w.IntersectionObserver = w.IntersectionObserver || class { observe() {} unobserve() {} disconnect() {} };
      w.scrollTo = () => {};
      w.__CB_LIVE_FORCE_MOCK__ = true;
      if (opts.mockFail) w.__CB_LIVE_MOCK_FAIL__ = true;
      /* jsdom 에는 createObjectURL·HTMLAudio 가 없다 — 사전 준비(1안) 검증용 최소 스텁(테스트 전용) */
      let urlSeq = 0;
      w.__urls = []; w.__audios = [];
      w.URL.createObjectURL = function () { const u = 'blob:jisu-test-' + (++urlSeq); w.__urls.push(u); return u; };
      w.URL.revokeObjectURL = function (u) { w.__urls = w.__urls.filter(x => x !== u); };
      w.Audio = class {
        constructor(src) { this.src = src; this.played = false; this.paused = true; this._t = 0; w.__audios.push(this); }
        play() { this.played = true; this.paused = false; if (opts.playFails) return Promise.reject(new Error('NotAllowedError')); return Promise.resolve(); }
        pause() { this.paused = true; }
        get currentTime() { return this._t; }
        set currentTime(v) { this._t = v; }
      };
      /* jsdom 에는 마이크·오디오가 없다 — 통화 모듈이 '마이크 없음'으로 세션을 끊지 않게 최소 스텁만 둔다(테스트 전용) */
      try {
        Object.defineProperty(w.navigator, 'mediaDevices', {
          configurable: true,
          value: { getUserMedia: () => Promise.resolve({ getTracks: () => [{ stop() {} }] }) }
        });
      } catch (e) {}
      w.AudioContext = class {
        constructor() { this.state = 'running'; this.destination = {}; this.currentTime = 0; this.sampleRate = 24000; }
        resume() { return Promise.resolve(); }
        close() {}
        createMediaStreamSource() { return { connect() {}, disconnect() {} }; }
        createScriptProcessor() { return { connect() {}, disconnect() {} }; }
        createBuffer(ch, len) { return { duration: len / 24000, getChannelData: () => new Float32Array(len) }; }
        createBufferSource() { return { buffer: null, connect() {}, start() {}, stop() {}, onended: null }; }
      };
      try {
        if (opts.geminiKey) w.localStorage.setItem('jisu-chief-gemini-key', opts.geminiKey);
        if (opts.call) w.localStorage.setItem('jisu-chief-briefing-v1', JSON.stringify(opts.call));
        w.localStorage.setItem('jisu-env-v1', JSON.stringify({ u: {}, a: { s: '' }, ack: {} }));
        w.localStorage.setItem('jisu-env-log-v1', JSON.stringify([{ day: '2026-11-28', unit: '3,4', equip: '분체' }]));
        if (opts.kiosk) w.localStorage.setItem('jisu-kiosk', '1');
      } catch (e) {}
    }
  });
}

const wait = ms => new Promise(r => setTimeout(r, ms));

const REPORT_LINE = '환경 3·4호기 알림이 7일 지났는데 끌까요';
/* 1안 잔재(TTS generateContent)를 부르지 않는지 확인하려고 호출만 기록하는 fetch 스텁 */
function ttsFetch() {
  const stub = (u) => { stub.calls.push({ url: String(u) }); return Promise.resolve({ ok: true, json: () => Promise.resolve({}), text: () => Promise.resolve('') }); };
  stub.calls = [];
  return stub;
}

/* ══ 2026-12-05 수뽕 님 지시(2안) — 수신 팝업에서 Gemini 4 Live 를 미리 연결(마이크 OFF)하고
      [통화 받기] 때 그 연결을 그대로 써서 같은 Kore 목소리로 첫 보고를 말한다 ══ */

test('2안 — 수신 팝업이 뜨면 실시간 통화 WebSocket 을 미리 열어 setupComplete 까지 받고, 마이크는 켜지 않는다', async () => {
  const dom = boot({ call: CALL, geminiKey: 'test-key' });
  await wait(1500);
  const w = dom.window;
  const st = w.jisuChief.callDebug();
  assert.ok(st.open, '수신 팝업이 열리지 않았다');
  assert.ok(st.pre, '프리커넥트 상태가 없다');
  assert.equal(st.pre.built, 1, '프리커넥트 연결을 만들지 않았다');
  assert.equal(st.pre.adopted, 0, '받지도 않았는데 연결을 넘겨받았다');
  assert.equal(st.pre.connections, 0, '팝업 단계에서 통화 연결을 새로 열었다');
  assert.equal(st.pre.sentSetup, true, 'setup 을 미리 보내지 않았다');
  assert.equal(st.pre.ready, true, 'setupComplete 를 받아 두지 않았다: ' + JSON.stringify(st.pre));
  assert.equal(st.pre.failed, false, '프리커넥트가 실패했다');
  const dbg = w.__cbLiveDebug();
  assert.equal(dbg.mic, false, '프리커넥트 단계에서 마이크를 켰다');
  const sent = (w.__cbLiveState.sentMock || []);
  assert.equal(sent.length, 1, 'setup 외에 다른 메시지를 보냈다: ' + JSON.stringify(sent));
  assert.ok(sent[0].setup, '보낸 메시지가 setup 이 아니다');
  assert.equal(sent.filter(m => m.clientContent).length, 0, '받기 전에 첫 보고를 보냈다');
  assert.equal(w.__audios.length, 0, '사전 TTS 오디오를 만들었다(1안 잔재)');
  dom.window.close();
});

test('2안 — [통화 받기] 는 프리커넥트 연결을 다시 열지 않고 그대로 써서 같은 목소리로 첫 보고를 즉시 말한다', async () => {
  const fetchStub = ttsFetch();
  const dom = boot({ call: CALL, geminiKey: 'test-key', fetch: fetchStub });
  await wait(1500);
  const w = dom.window, d = w.document;
  assert.equal(w.jisuChief.callDebug().pre.ready, true);
  d.getElementById('chiefCallAccept').click();
  await wait(700);
  const dbg = w.__cbLiveDebug();
  assert.notEqual(dbg.st, 'idle', '통화가 시작되지 않았다');
  assert.equal(dbg.mic, true, '통화를 받았는데 마이크가 꺼져 있다');
  assert.equal(dbg.preconnect.adopted, 1, '프리커넥트 연결을 이어받지 않았다');
  assert.equal(dbg.preconnect.connections, 0, '프리커넥트가 있는데 새 WebSocket 을 열었다');
  assert.equal(w.__audios.length, 0, '사전 TTS 오디오를 재생했다(1안 잔재)');
  assert.equal((fetchStub.calls || []).filter(c => /:generateContent/.test(c.url)).length, 0, 'TTS API 를 불렀다(1안 잔재)');
  /* 첫 보고는 실시간 통화(turnComplete:true)가 한 번만 — 같은 보고를 두 번 읽지 않는다 */
  const sent = (w.__cbLiveState.sentMock || []).filter(m => m.clientContent);
  assert.equal(sent.length, 1, '첫 요청이 하나가 아니다: ' + sent.length);
  assert.equal(sent[0].clientContent.turnComplete, true, '모델이 첫 보고를 말할 수 없다');
  const ctx = sent[0].clientContent.turns[0].parts[0].text;
  assert.match(ctx, /\[보고\]/, '[보고] 맥락이 없다');
  assert.match(ctx, /\[먼저 할 말\] 지수 주민님/, '[먼저 할 말] 이 없다');
  await wait(600);
  const txt = [...d.querySelectorAll('#cbMsgs .cb-bub')].map(e => e.textContent).join(' ');
  assert.equal(txt.split(REPORT_LINE).length - 1, 1, '첫 보고가 중복해서 들린다: ' + txt.slice(0, 200));
  assert.match(txt, /지수 비서실장입니다\. 환경 3·4호기/);
  dom.window.close();
});

test('2안 — 프리커넥트가 아직 연결 중일 때 받아도, setupComplete 되는 즉시 첫 보고를 보낸다', async () => {
  const dom = boot({ call: CALL, geminiKey: 'test-key' });
  const w = dom.window, d = w.document;
  /* 팝업이 열리는 순간(모의 WebSocket 이 열리기 전) 바로 받는다 — 새 연결을 열지 않고 이어받아야 한다 */
  let waited = 0;
  while (waited < 4000 && !w.jisuChief.callDebug().open) { await wait(5); waited += 5; }
  assert.ok(w.jisuChief.callDebug().open, '수신 팝업이 열리지 않았다');
  assert.equal(w.jisuChief.callDebug().pre.built, 1, '프리커넥트 연결을 만들지 않았다');
  assert.equal(w.jisuChief.callDebug().pre.ready, false, '이 시점에는 아직 setupComplete 전이어야 한다');
  d.getElementById('chiefCallAccept').click();
  await wait(1200);
  const dbg = w.__cbLiveDebug();
  assert.equal(dbg.preconnect.adopted, 1, '연결 중인 프리커넥트를 이어받지 않았다');
  assert.equal(dbg.preconnect.connections, 0, '연결 중인데 새 WebSocket 을 열었다');
  assert.equal(dbg.ready, true, 'setupComplete 뒤에도 준비되지 않았다');
  assert.equal(dbg.mic, true, '마이크가 켜지지 않았다');
  const sent = (w.__cbLiveState.sentMock || []).filter(m => m.clientContent);
  assert.equal(sent.length, 1, '첫 보고 요청이 하나가 아니다');
  assert.equal(sent[0].clientContent.turnComplete, true);
  dom.window.close();
});

test('2안 — [나중에] 로 닫으면 대기 중인 프리커넥트 연결을 깔끔히 정리한다', async () => {
  const dom = boot({ call: CALL, geminiKey: 'test-key' });
  await wait(1500);
  const w = dom.window, d = w.document;
  assert.equal(w.jisuChief.callDebug().pre.ready, true);
  d.getElementById('chiefCallLater').click();
  await wait(150);
  const st = w.jisuChief.callDebug();
  assert.equal(st.open, false, '팝업이 닫히지 않았다');
  assert.equal(st.pre.open, false, '닫았는데 프리커넥트 연결이 남아 있다');
  assert.equal(w.__cbLiveDebug().mic, false, '닫았는데 마이크가 켜졌다');
  dom.window.close();
});

test('2안 — 프리커넥트가 실패하면 창·알림 없이 조용히 두고, 받을 때 일반 연결로 폴백한다', async () => {
  const dom = boot({ call: CALL, geminiKey: 'test-key', mockFail: true });
  await wait(1500);
  const w = dom.window, d = w.document;
  const st = w.jisuChief.callDebug();
  assert.equal(st.open, true, '프리커넥트 실패가 수신 팝업을 닫았다');
  assert.equal(st.pre.failed, true, '실패가 조용히 남지 않았다: ' + JSON.stringify(st.pre));
  assert.equal(w.__cbLiveDebug().mic, false, '실패한 프리커넥트가 마이크를 켰다');
  const errBox = [...d.querySelectorAll('#cbMsgs .cb-bub')].map(e => e.textContent).join(' ');
  assert.doesNotMatch(errBox, /API 키|연결하지 못했습니다/, '팝업 단계에서 오류를 띄웠다');
  w.__CB_LIVE_MOCK_FAIL__ = false;          /* 이제 일반 연결은 성공한다 */
  d.getElementById('chiefCallAccept').click();
  await wait(900);
  const dbg = w.__cbLiveDebug();
  assert.equal(dbg.preconnect.adopted, 0, '실패한 연결을 이어받았다');
  assert.equal(dbg.preconnect.connections, 1, '일반 연결로 폴백하지 않았다');
  assert.notEqual(dbg.st, 'idle', '폴백 통화가 시작되지 않았다');
  dom.window.close();
});

test('회귀 — 첫 화면 [📞] 알약·말풍선 통화 버튼(인자 없음)은 인사 없이 바로 듣는다', async () => {
  const dom = boot({ call: CALL, geminiKey: 'test-key', fetch: ttsFetch() });
  await wait(1500);
  const w = dom.window;
  w.jisuChief.open();                 /* 첫 화면은 말풍선 안의 [📞] 알약 — 말풍선이 열린 상태에서 누른다 */
  await wait(60);
  w.__cbLiveStart();
  await wait(600);
  const dbg = w.__cbLiveDebug();
  assert.equal(dbg.callBrief, false, '인자 없는 시작에 통화 보고가 붙었다');
  const sent = (w.__cbLiveState.sentMock || []).filter(m => m.clientContent);
  assert.equal(sent.length, 0, '인사 프롬프트를 보냈다 — 바로 듣기여야 한다');
  dom.window.close();
});

test('빌드 — jisu-build 와 보조 스크립트 캐시 버스팅이 같은 시각으로 갱신된다', () => {
  const build = doc.querySelector('meta[name="jisu-build"]').content;
  assert.match(build, /^20\d{10}$/, '빌드 시각(12자리)이 아니다: ' + build);
  assert.ok(html.includes('qr-gen.js?v=' + build), 'qr-gen.js 캐시 버스팅이 빌드와 다르다');
  /* 2026-12-18: login-gate.js 만 별도 꼬리표(?v=202612181220)로 올렸다 — 페이지 빌드 꼬리표·다른 에셋은 그대로 */
  var _lgv = (html.match(/login-gate\.js\?v=(\d{12})/) || [])[1];
  assert.ok(_lgv && _lgv >= build, 'login-gate.js 캐시 버스팅이 빌드보다 뒤처졌다: ' + _lgv);
});

test('CSS — 크림 유리 수신 팝업이 #chiefCallModal 로만 스코프되고 기존 화면 규칙은 그대로', () => {
  const rules = RULES.filter(r => r.includes('.ccm'));
  assert.ok(rules.length > 0, '수신 팝업 스타일이 없다');
  assert.ok(rules.every(r => /#chiefCallModal|#chiefCallBg/.test(r)), '팝업 밖으로 새는 규칙이 있다');
  const card = RULES.filter(r => /#chiefCallModal \.ccm\s*\{/.test(r)).map(decl).join(' ');
  assert.match(card, /linear-gradient\(158deg,\s*#FDFBF7/i, '크림 유리 그라데이션이 아니다');
  assert.match(card, /border-radius:\s*26px/i, '카드 모서리(26px)가 시안과 다르다');
  const ok = RULES.filter(r => /#chiefCallModal \.ccm-ok\s*\{/.test(r)).map(decl).join(' ');
  assert.match(ok, /linear-gradient\(180deg,#22C99A 0%,#0F9E80 100%\)/i, '[통화 받기]가 초록 그라데이션이 아니다');
  /* 기존 말풍선·통화 알약 규칙은 그대로 살아 있다 */
  assert.ok(RULES.some(r => /#chiefBubble \.cb-live-btn\.end/.test(r)), '기존 통화 알약 스타일이 사라졌다');
});

test('마크업 — 팝업 요소·문구·버튼이 시안과 같고 처음엔 숨어 있다', () => {
  const modal = doc.getElementById('chiefCallModal');
  assert.ok(modal, '#chiefCallModal 이 없다');
  assert.equal(modal.hidden, true, '처음부터 팝업이 떠 있다');
  assert.equal(doc.getElementById('chiefCallBg').hidden, true, '배경이 처음부터 떠 있다');
  assert.match(modal.textContent, /지수 비서실장/, '이름이 없다');
  assert.match(modal.textContent, /통화를 받으면 비서실장이 먼저 말합니다/, '안내 문구가 없다');
  assert.equal(doc.getElementById('chiefCallAccept').textContent.replace(/\s+/g, ' ').trim(), '📞 통화 받기');
  assert.equal(doc.getElementById('chiefCallLater').textContent.trim(), '나중에');
  // 2026-12-13 수뽕 님 지시 — 오렌지 캐릭터 → 지수 비서실장 테리어 원형 아바타
  assert.match(doc.querySelector('#chiefCallModal .ccm-orb img').getAttribute('src'), /chief-terrier-portrait\.webp/);
});

test('서비스워커 — 통화 알림 푸시는 관리자 창에 바로 알리고, 클릭하면 팝업을 연다', () => {
  assert.match(swjs, /JISU_CHIEF_CALL/, '서비스워커가 통화 알림 메시지를 보내지 않는다');
  assert.match(swjs, /tag === 'jisu-chief-call'/, '통화 알림 태그 판별이 없다');
  assert.match(swjs, /chiefCallInClient/, '클릭 시 팝업을 여는 함수가 없다');
  assert.match(swjs, /searchParams\.get\('chiefCall'\) === '1'/, '?chiefCall=1 클릭 판별이 없다');
  assert.match(swjs, /if \(chiefCall && !cz\)/, '작업자 구역 창에 통화 알림을 띄우지 않는 가드가 없다');
});

test('동작 — kind:call 브리핑이 오면 말풍선 대신 수신 팝업이 뜬다', async () => {
  const dom = boot({ call: CALL });
  await wait(1500);
  const w = dom.window, d = w.document;
  assert.ok(w.jisuChief && w.jisuChief.callDebug, '비서실장 모듈이 없다');
  const st = w.jisuChief.callDebug();
  assert.equal(st.kind, 'call', '통화 보고로 인식하지 않는다: ' + JSON.stringify(st));
  assert.equal(st.open, true, '수신 팝업이 뜨지 않았다');
  assert.equal(d.getElementById('chiefBubble').classList.contains('is-open'), false, '말풍선이 먼저 열렸다');
  assert.equal(d.getElementById('chiefCallSub').textContent.trim(), '보고 2건 · 통화로 바로 확인');
  const rows = d.querySelectorAll('#chiefCallRows .ccm-row');
  assert.equal(rows.length, 2, '요약 줄이 2개가 아니다');
  assert.match(rows[0].innerHTML, /<em>3·4호기 알림<\/em>/, '핵심 강조(em)가 없다');
  dom.window.close();
});

test('동작 — ?zone= 작업자 화면에는 통화 알림이 뜨지 않는다', async () => {
  const dom = boot({ call: CALL, url: 'https://jisu.test/POSCO-M/JISU/index.html?zone=inbound' });
  await wait(1500);
  const st = dom.window.jisuChief.callDebug();
  assert.equal(st.admin, false, '작업자 화면인데 관리자로 판정된다');
  assert.equal(st.open, false, '작업자 화면에 통화 팝업이 떴다');
  dom.window.close();
});

test('동작 — [나중에] 는 이 회차를 다시 묻지 않고 보고는 말풍선에 남긴다', async () => {
  const dom = boot({ call: CALL });
  await wait(1500);
  const w = dom.window, d = w.document;
  d.getElementById('chiefCallLater').click();
  await wait(120);
  assert.equal(d.getElementById('chiefCallModal').hidden, true, '팝업이 닫히지 않았다');
  assert.equal(w.localStorage.getItem('jisu-chief-call-seen'), CALL.id, '이 회차를 본 것으로 기록하지 않았다');
  assert.equal(w.localStorage.getItem('jisu-chief-briefing-seen'), CALL.id, '브리핑 확인 기록이 없다');
  assert.ok(d.querySelector('[data-cb-briefing="' + CALL.id + '"]'), '보고 내용이 말풍선에 남아 있지 않다');
  assert.equal(d.getElementById('chiefBubble').classList.contains('is-open'), false, '[나중에]인데 말풍선이 열렸다');
  dom.window.close();
});

test('동작 — [통화 받기] → 말풍선 + 실시간 통화가 보고 내용으로 시작된다', async () => {
  const dom = boot({ call: CALL });
  await wait(1500);
  const w = dom.window, d = w.document;
  d.getElementById('chiefCallAccept').click();
  await wait(900);
  assert.equal(d.getElementById('chiefCallModal').hidden, true, '팝업이 닫히지 않았다');
  assert.ok(d.getElementById('chiefBubble').classList.contains('is-open'), '말풍선이 열리지 않았다');
  assert.ok(w.__cbLiveState, '실시간 통화 모듈이 없다');
  assert.notEqual(w.__cbLiveState.st, 'idle', '통화가 시작되지 않았다');
  const sent = (w.__cbLiveState.sentMock || []).filter(m => m.clientContent);
  assert.ok(sent.length >= 1, '통화 첫 요청이 없다');
  const first = JSON.stringify(sent[0]);
  assert.match(first, /\[보고\]/, '비서실장에게 보고 내용을 넘기지 않았다');
  assert.match(first, /3·4호기 알림이 7일 지났는데/, '보고 요약이 프롬프트에 없다');
  /* 모의 세션도 실제처럼 보고를 먼저 말한다 */
  const txt = [...d.querySelectorAll('#cbMsgs .cb-bub')].map(e => e.textContent).join(' ');
  assert.match(txt, /환경 3·4호기 알림이 7일 지났는데 끌까요/, '비서실장이 보고를 먼저 말하지 않았다: ' + txt.slice(0, 120));
  dom.window.close();
});

test('동작 — "3·4호기 알림 꺼줘" → propose_env_ack → [적용 확인] → 알림 끔(앱의 기존 확인 경로)', async () => {
  const dom = boot({ call: CALL });
  /* 실패해도 창을 닫는다 — 닫지 않으면 남은 타이머로 프로세스가 끝나지 않아 테스트가 240초에 매달린다 */
  try {
  await wait(1500);
  const w = dom.window, d = w.document;
  d.getElementById('chiefCallAccept').click();
  await wait(900);
  assert.ok(w.jisuChiefTest.normalizeActions([{ type: 'env_ack', units: ['3,4'] }], w.jisuChief.buildSnapshot()).length === 1,
    'env_ack 계획이 만들어지지 않는다');
  const plan = w.jisuChiefTest.normalizeActions([{ type: 'env_ack', units: ['3,4', '3,4', 'bogus'] }], w.jisuChief.buildSnapshot());
  assert.deepEqual(plan[0].units, ['3,4'], '호기 키 정규화(중복·오류 제거)가 안 된다');
  assert.match(w.jisuChiefTest.describeAction(plan[0]), /환경 3·4호기/, '설명에 호기가 없다');

  w.__cbLiveTest.emitToolCall('propose_env_ack', { units: ['3,4'] });
  await wait(300);
  const card = d.querySelector('#cbMsgs [data-cb-live-card]');
  assert.ok(card, '통화 중 [적용 확인] 카드가 없다');
  assert.match(card.textContent, /환경 3·4호기 알림 끄기/);
  card.querySelector('button.ok').click();
  await wait(400);
  const env = JSON.parse(w.localStorage.getItem('jisu-env-v1'));
  assert.equal(env.ack['3,4'], TODAY, '알림 끄기(ack)가 저장되지 않았다: ' + JSON.stringify(env.ack));
  assert.match(d.querySelector('#cbMsgs [data-cb-live-card]').textContent, /반영했습니다/);
  } finally { try { dom.window.close(); } catch (_) { } }
});

test('도구 — 실시간 통화에 propose_env_ack 이 등록되어 있고, 적용 전에는 저장하지 않는다', async () => {
  const dom = boot({ call: CALL });
  await wait(1500);
  const w = dom.window;
  const setup = w.__cbLiveTest.setupPayload();
  const names = (setup.tools || []).flatMap(t => t.functionDeclarations || []).map(f => f.name);
  assert.ok(names.includes('propose_env_ack'), 'propose_env_ack 도구가 없다: ' + names.join(','));
  assert.match(JSON.stringify(setup), /메인통로/, '호기 키 설명이 없다');
  dom.window.close();
});

test('회귀 — 전화형 알림이 아닌 평소 브리핑은 예전처럼 말풍선을 연다', async () => {
  const plain = { id: '2026-12-05-0740', slot: 'am', title: '🌅 07:40 아침 브리핑 · 주간', text: '평소 브리핑', createdAt: Date.now(), expiresAt: Date.now() + 3600e3 };
  const dom = boot({ call: plain });
  await wait(1500);
  const d = dom.window.document;
  assert.equal(d.getElementById('chiefCallModal').hidden, true, '평소 브리핑에 통화 팝업이 떴다');
  assert.ok(d.getElementById('chiefBubble').classList.contains('is-open'), '평소 브리핑이 말풍선을 열지 않는다');
  dom.window.close();
});

test('서비스워커 동작 — 통화 알림 푸시는 관리자 창에만 JISU_CHIEF_CALL 을 보낸다', async () => {
  const vm = require('vm');
  const handlers = {};
  const posted = [];
  const clients = [
    { url: 'https://x.test/POSCO-M/JISU/', postMessage: m => posted.push(['admin', m.type]), focus: () => Promise.resolve() },
    { url: 'https://x.test/POSCO-M/JISU/?zone=inbound', postMessage: m => posted.push(['zone', m.type]), focus: () => Promise.resolve() }
  ];
  let shown = null;
  const self = {
    location: { origin: 'https://x.test' },
    addEventListener: (t, fn) => { handlers[t] = fn; },
    registration: { showNotification: (t, o) => { shown = { t, o }; return Promise.resolve(); } },
    clients: { matchAll: () => Promise.resolve(clients), openWindow: () => Promise.resolve() },
    skipWaiting() {}
  };
  vm.runInContext(swjs, vm.createContext({ self, URL, Promise, console, navigator: {}, MessageChannel: class { constructor() { this.port1 = {}; this.port2 = {}; } } }));
  let waited = null;
  handlers.push({
    data: { json: () => ({ title: '📞 지수 비서실장 · 보고 2건', body: '환경 3·4호기 알림 7일 경과 외 1건 · 눌러서 통화로 확인하세요.', url: '/POSCO-M/JISU/?chiefCall=1', tag: 'jisu-chief-call', badge: 2 }) },
    waitUntil: p => { waited = p; }
  });
  await waited;
  assert.match(shown.t, /보고 2건/, '알림 제목이 그대로 뜨지 않는다');
  assert.equal(shown.o.tag, 'jisu-chief-call', '알림 태그가 다르다');
  assert.equal(shown.o.data.url, '/POSCO-M/JISU/?chiefCall=1', '클릭 주소가 ?chiefCall=1 이 아니다');
  assert.deepEqual(posted, [['admin', 'JISU_CHIEF_CALL']], '관리자 창에만 알리지 않았다: ' + JSON.stringify(posted));
});

test('서비스워커 동작 — 알림을 누르면 열린 관리자 창에 팝업 요청을 보내고, 못 받으면 그 창을 ?chiefCall=1 로 연다', async () => {
  const vm = require('vm');
  const run = async (ack) => {
    const handlers = {};
    const log = { posted: [], focus: 0, navigate: [] };
    let ch = null;
    class MC {
      constructor() {
        this.port1 = {};
        this.port2 = { ack: () => { try { this.port1.onmessage && this.port1.onmessage(); } catch (e) {} } };
        ch = this;
      }
    }
    const admin = {
      url: 'https://x.test/POSCO-M/JISU/',
      focus: () => { log.focus++; return Promise.resolve(); },
      navigate: (u) => { log.navigate.push(u); return Promise.resolve(); },
      postMessage: (m, ports) => { log.posted.push(m.type); if (ack && ports && ports[0] && ports[0].ack) setTimeout(() => ports[0].ack(), 20); }
    };
    const self = {
      location: { origin: 'https://x.test' },
      addEventListener: (t, fn) => { handlers[t] = fn; },
      registration: { showNotification: () => Promise.resolve() },
      clients: { matchAll: () => Promise.resolve([admin]), openWindow: () => Promise.resolve() },
      skipWaiting() {}
    };
    vm.runInContext(swjs, vm.createContext({ self, URL, Promise, console, navigator: {}, MessageChannel: MC, setTimeout }));
    let waited = null;
    handlers.notificationclick({
      notification: { close() {}, data: { url: 'https://x.test/POSCO-M/JISU/?chiefCall=1' } },
      waitUntil: p => { waited = p; }
    });
    await waited;
    if (!ack) await new Promise(r => setTimeout(r, 1100));
    return log;
  };
  const ok = await run(true);
  assert.deepEqual(ok.posted, ['JISU_CHIEF_CALL'], '클릭해도 팝업 요청을 보내지 않는다');
  assert.equal(ok.navigate.length, 0, '화면이 응답했는데 창을 새로 열었다');
  const fb = await run(false);
  assert.equal(fb.navigate.length, 1, '예전 화면(응답 없음)에서 ?chiefCall=1 로 열지 않는다');
  assert.match(fb.navigate[0], /chiefCall=1/, '이동 주소에 chiefCall 이 없다');
});

/* ══ 2026-12-09 수뽕 님 지시 [#42662] "지수 비서실장이 알림 주잖아 모바일에서는 알림주면 창안뜨게 해줘" ══
   모바일(≤720px)에서는 checkBriefing() 이 창(수신 팝업 #chiefCallModal · 말풍선 #chiefBubble)을
   저절로 열지 않고, 보고 내용만 말풍선 안(.cb-msgs)에 조용히 남기고 확인(seen) 처리한다.
   사용자가 지수 캐릭터 버튼(#jisuChiefBtn)을 직접 누르면 그대로 열려 내용이 보인다. */
const BRIEF = {
  id: '2026-12-09-0700', slot: 'am', kind: 'brief', title: '🌅 07:00 아침 브리핑',
  text: '12. 09. 07:00 기준 · 12. 09.(수) 오전\n📋 금일작업 **4건** — 완료 **1** · 남음 **3**',
  createdAt: Date.now(), expiresAt: Date.now() + 3600e3, photos: [], photoIds: []
};

test('[#42662] 모바일 — 전화형 통화 알림이 와도 수신 팝업을 스스로 띄우지 않고, 보고만 말풍선 안에 조용히 남긴다', async () => {
  const dom = boot({ call: CALL, mobile: true });
  await wait(1600);
  const w = dom.window, d = w.document;
  assert.equal(w.jisuChief.callDebug().open, false, '모바일인데 수신 팝업이 저절로 열렸다');
  assert.equal(d.getElementById('chiefCallModal').hidden, true, '모바일인데 #chiefCallModal 이 열려 있다');
  assert.equal(d.getElementById('chiefBubble').classList.contains('is-open'), false, '모바일인데 말풍선이 저절로 열렸다');
  /* 보고는 말풍선 안에 남아 있고, 버튼 배지 알림으로만 알린다 */
  const msg = d.querySelector('#cbMsgs [data-cb-briefing="' + CALL.id + '"]');
  assert.ok(msg, '모바일에서도 보고 메시지가 말풍선 안에 남아 있어야 한다');
  assert.match(msg.textContent, /07:00 통화 보고/, '보고 제목이 말풍선 안에 없다');
  assert.equal(w.localStorage.getItem('jisu-chief-call-seen'), CALL.id, '통화 알림 확인 처리가 안 됐다');
  assert.equal(w.localStorage.getItem('jisu-chief-briefing-seen'), CALL.id, '브리핑 확인 처리가 안 됐다');
  /* 사용자가 직접 열면 그대로 보인다 */
  d.getElementById('jisuChiefBtn').click();
  await wait(350);
  assert.equal(d.getElementById('chiefBubble').classList.contains('is-open'), true, '직접 눌러도 말풍선이 열리지 않는다');
  assert.ok(d.querySelector('#cbMsgs [data-cb-briefing="' + CALL.id + '"]'), '열었을 때 보고가 보이지 않는다');
  dom.window.close();
});

test('[#42662] 모바일 — 일반 브리핑도 말풍선 창을 스스로 열지 않고 안에만 넣어 두며, PC(>720px)에서는 예전처럼 팝업이 뜬다', async () => {
  const mob = boot({ call: BRIEF, mobile: true });
  await wait(1600);
  const mw = mob.window, md = mw.document;
  assert.equal(md.getElementById('chiefBubble').classList.contains('is-open'), false, '모바일인데 브리핑이 말풍선을 저절로 열었다');
  assert.equal(md.getElementById('chiefCallModal').hidden, true, '모바일 일반 브리핑에 통화 팝업이 떴다');
  assert.ok(md.querySelector('#cbMsgs [data-cb-briefing="' + BRIEF.id + '"]'), '모바일에서도 브리핑 본문이 말풍선 안에 남아 있어야 한다');
  assert.equal(mw.localStorage.getItem('jisu-chief-briefing-seen'), BRIEF.id, '브리핑 확인 처리가 안 됐다');
  mob.window.close();

  /* 같은 브리핑이라도 PC 폭에서는 창이 열린다 (기존 동작 그대로) */
  const pc = boot({ call: BRIEF });
  await wait(1600);
  const pd = pc.window.document;
  assert.equal(pd.getElementById('chiefBubble').classList.contains('is-open'), true, 'PC 에서는 브리핑이 말풍선을 열어야 한다');
  pc.window.close();
});
