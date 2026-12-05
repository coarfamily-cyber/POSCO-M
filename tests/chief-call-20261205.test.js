// 실행: node --test tests/chief-call-20261205.test.js
// 2026-12-05 수뽕 님 승인·지시 — "오전 07시 오후 17시 확인후 관리자헌테 통화알림 보내줘"
//   · 스크립트(scheduled-actions/jisu-chief-call)가 jisu-chief-briefing-v1 에 kind:'call',
//     call:{count, lines[], summary[], speech} 을 남기면 관리자 화면이 크림 유리 수신 팝업을 띄운다.
//   · [통화 받기] → 말풍선 + Gemini 4 Live(Despina) 통화가 열리고 비서실장이 보고를 먼저 말한다.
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

const TODAY = '2026-12-05';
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
      w.matchMedia = q => ({ matches: false, media: q, addListener() {}, removeListener() {}, addEventListener() {}, removeEventListener() {} });
      w.ResizeObserver = w.ResizeObserver || class { observe() {} unobserve() {} disconnect() {} };
      w.IntersectionObserver = w.IntersectionObserver || class { observe() {} unobserve() {} disconnect() {} };
      w.scrollTo = () => {};
      w.__CB_LIVE_FORCE_MOCK__ = true;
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

/* ── 1안 사전 준비(Despina TTS) 검증용 — Gemini TTS 응답을 흉내 낸다 ────────────── */
const TTS_PCM = Buffer.alloc(480).toString('base64');   /* 240샘플(약 10ms) 무음 */
function ttsFetch(o = {}) {
  const stub = (u, init) => {
    const url = String(u);
    stub.calls.push({ url, init });
    if (/:generateContent/.test(url)) {
      if (o.never) return new Promise(() => {});
      if (o.fail) return Promise.resolve({ ok: false, status: 429, json: () => Promise.resolve({ error: { message: 'quota exceeded' } }), text: () => Promise.resolve('') });
      return Promise.resolve({
        ok: true, status: 200,
        json: () => Promise.resolve({ candidates: [{ content: { parts: [{ inlineData: { data: TTS_PCM, mimeType: 'audio/L16;rate=24000' } }] } }] }),
        text: () => Promise.resolve('')
      });
    }
    return Promise.resolve({ ok: true, json: () => Promise.resolve({}), text: () => Promise.resolve('') });
  };
  stub.calls = [];
  return stub;
}
const ttsCallOf = stub => stub.calls.find(c => /:generateContent/.test(c.url));
const REPORT_LINE = '환경 3·4호기 알림이 7일 지났는데 끌까요';

/* ══ 2026-12-05 수뽕 님 승인(1안) — 수신 팝업에서 첫 보고 음성을 미리 만들고 즉시 재생 ══ */

test('1안 — 수신 팝업이 뜨면 첫 보고 음성을 Despina 로 미리 받아 캐시한다(아직 재생하지 않는다)', async () => {
  const fetchStub = ttsFetch();
  const dom = boot({ call: CALL, geminiKey: 'test-key', fetch: fetchStub });
  await wait(1500);
  const w = dom.window;
  const st = w.jisuChief.callDebug();
  assert.ok(st.pre, '사전 준비 상태가 없다');
  assert.equal(st.pre.state, 'ready', '첫 보고 음성이 준비되지 않았다: ' + JSON.stringify(st.pre));
  assert.equal(st.pre.hasAudio, true, '오디오 주소가 없다');
  assert.equal(st.prePlaying, false, '팝업이 뜨자마자 소리를 낸다');
  assert.equal(w.__audios.length, 0, '팝업 단계에서 Audio 를 만들었다');
  /* Despina 목소리 · 읽을 대사만(톤 지시문 없음) · 스트리밍 생성 API 가 아니다 */
  const req = ttsCallOf(fetchStub);
  assert.ok(req, 'Gemini TTS 요청이 없다');
  assert.match(req.url, /gemini-2\.5-flash-preview-tts:generateContent/);
  const body = JSON.parse(req.init.body);
  assert.equal(body.generationConfig.speechConfig.voiceConfig.prebuiltVoiceConfig.voiceName, 'Despina', 'Despina 목소리가 아니다');
  const spoken = body.contents[0].parts[0].text;
  assert.match(spoken, /^지수 비서실장입니다\./, '읽기 규칙(지수 비서실장입니다.)으로 시작하지 않는다');
  assert.match(spoken, /환경 3·4호기 알림이 7일 지났는데/);
  assert.doesNotMatch(spoken, /매끄러운|지시문은/, '톤 지시문이 대사에 섞였다');
  dom.window.close();
});

test('1안 — [통화 받기] 를 누르면 받아 둔 오디오가 즉시 재생되고, 동시에 실시간 통화가 연결된다', async () => {
  const fetchStub = ttsFetch();
  const dom = boot({ call: CALL, geminiKey: 'test-key', fetch: fetchStub });
  await wait(1500);
  const w = dom.window, d = w.document;
  const ready = w.jisuChief.callDebug().pre;
  assert.equal(ready.state, 'ready');
  d.getElementById('chiefCallAccept').click();
  await wait(500);
  /* 1) 미리 받은 오디오를 클릭 이벤트 안에서 바로 재생 */
  assert.equal(w.__audios.length, 1, '미리 받은 오디오를 재생하지 않았다');
  assert.equal(w.__audios[0].played, true, 'play() 가 호출되지 않았다');
  /* 2) 통화는 preSpoken 으로 시작하고, 같은 보고를 다시 읽지 않게 turnComplete:false 로 맥락만 넘긴다 */
  const dbg = w.__cbLiveDebug();
  assert.equal(dbg.preSpoken, true, 'preSpoken 으로 시작하지 않았다');
  assert.notEqual(dbg.st, 'idle', '통화가 시작되지 않았다');
  const sent = (w.__cbLiveState.sentMock || []).filter(m => m.clientContent);
  assert.equal(sent.length, 1, '첫 요청이 하나가 아니다');
  assert.equal(sent[0].clientContent.turnComplete, false, '같은 보고를 다시 말하게 요청했다(turnComplete:true)');
  const ctx = sent[0].clientContent.turns[0].parts[0].text;
  assert.match(ctx, /\[보고\]/, '[보고] 맥락이 없다');
  assert.match(ctx, /이미 음성으로 전달/);
  assert.match(ctx, /propose_env_ack|도구/, '이어지는 대화 안내가 없다');
  /* 3) 첫 보고 자막은 한 번만 — 모델이 같은 보고를 다시 말하지 않는다 */
  await wait(500);
  const txt = [...d.querySelectorAll('#cbMsgs .cb-bub')].map(e => e.textContent).join(' ');
  assert.equal(txt.split(REPORT_LINE).length - 1, 1, '첫 보고가 중복해서 들린다: ' + txt.slice(0, 200));
  assert.match(txt, /지수 비서실장입니다\. 지수 주민님, 환경 3·4호기/, '즉시 재생 자막이 말풍선에 없다');
  dom.window.close();
});

test('1안 폴백 — 팝업 직후 눌러 음성이 아직 없거나 TTS 가 실패하면 preSpoken 없이 예전처럼 보고부터 말한다', async () => {
  const fetchStub = ttsFetch({ fail: true });
  const dom = boot({ call: CALL, geminiKey: 'test-key', fetch: fetchStub });
  await wait(1500);
  const w = dom.window, d = w.document;
  const st = w.jisuChief.callDebug();
  assert.equal(st.pre.state, 'failed', 'TTS 실패가 조용히 실패로 남지 않았다: ' + JSON.stringify(st.pre));
  assert.equal(w.__audios.length, 0, '실패했는데 재생을 시도했다');
  d.getElementById('chiefCallAccept').click();
  await wait(900);
  const dbg = w.__cbLiveDebug();
  assert.equal(dbg.preSpoken, false, '실패했는데 preSpoken 으로 시작했다');
  const sent = (w.__cbLiveState.sentMock || []).filter(m => m.clientContent);
  assert.equal(sent[0].clientContent.turnComplete, true, '폴백인데 모델이 말할 수 없다');
  assert.match(JSON.stringify(sent[0]), /\[먼저 할 말\] 지수 주민님/);
  const txt = [...d.querySelectorAll('#cbMsgs .cb-bub')].map(e => e.textContent).join(' ');
  assert.match(txt, /환경 3·4호기 알림이 7일 지났는데 끌까요/, '폴백에서 비서실장이 보고를 말하지 않았다');
  dom.window.close();
});

test('1안 폴백 — 브라우저가 재생을 막으면 실시간 통화가 보고를 대신 말한다', async () => {
  const fetchStub = ttsFetch();
  const dom = boot({ call: CALL, geminiKey: 'test-key', fetch: fetchStub, playFails: true });
  await wait(1500);
  const w = dom.window, d = w.document;
  assert.equal(w.jisuChief.callDebug().pre.state, 'ready');
  d.getElementById('chiefCallAccept').click();
  await wait(1200);
  assert.equal(w.__audios[0].played, true);
  assert.equal(w.__cbLiveDebug().preSpoken, false, '재생 실패 뒤에도 preSpoken 으로 남았다');
  const sent = (w.__cbLiveState.sentMock || []).filter(m => m.clientContent);
  assert.equal(sent[0].clientContent.turnComplete, true, '재생 실패 폴백이 보고를 말하게 하지 않는다');
  const txt = [...d.querySelectorAll('#cbMsgs .cb-bub')].map(e => e.textContent).join(' ');
  assert.match(txt, /환경 3·4호기 알림이 7일 지났는데 끌까요/);
  dom.window.close();
});

test('1안 — [나중에] 로 닫으면 미리 받던 요청·오디오를 정리한다', async () => {
  const fetchStub = ttsFetch({ never: true });
  const dom = boot({ call: CALL, geminiKey: 'test-key', fetch: fetchStub });
  await wait(1500);
  const w = dom.window, d = w.document;
  const st = w.jisuChief.callDebug();
  assert.equal(st.pre.state, 'pending', '사전 준비가 시작되지 않았다');
  const req = ttsCallOf(fetchStub);
  assert.ok(req && req.init.signal, '중단할 수 있는 요청이 아니다');
  d.getElementById('chiefCallLater').click();
  await wait(150);
  assert.equal(w.jisuChief.callDebug().pre, null, '닫았는데 사전 준비가 남아 있다');
  assert.equal(req.init.signal.aborted, true, '진행 중이던 TTS 요청을 중단하지 않았다');
  dom.window.close();
});

test('1안 — 사전 재생 중에 사용자가 말을 걸면 첫 보고 오디오가 바로 멈춘다', async () => {
  const fetchStub = ttsFetch();
  const dom = boot({ call: CALL, geminiKey: 'test-key', fetch: fetchStub });
  await wait(1500);
  const w = dom.window, d = w.document;
  d.getElementById('chiefCallAccept').click();
  await wait(500);
  const audio = w.__audios[0];
  assert.ok(audio && audio.played && !audio.paused, '첫 보고 오디오가 재생 중이 아니다');
  w.__cbLiveState.ws._emit({ serverContent: { inputTranscription: { text: '어' } } });
  await wait(80);
  assert.equal(audio.paused, true, '사용자가 말을 걸었는데 첫 보고 오디오가 계속 난다');
  dom.window.close();
});

test('1안 — 스피커를 꺼 둔 통화는 첫 보고 오디오를 울리지 않고 예전처럼 자막으로만 진행한다', async () => {
  const fetchStub = ttsFetch();
  const dom = boot({ call: CALL, geminiKey: 'test-key', fetch: fetchStub });
  await wait(1500);
  const w = dom.window, d = w.document;
  assert.equal(w.jisuChief.callDebug().pre.state, 'ready');
  w.__cbLiveState.spkMuted = true;
  d.getElementById('chiefCallAccept').click();
  await wait(500);
  assert.equal(w.__audios.length, 0, '스피커를 껐는데 첫 보고를 재생했다');
  assert.equal(w.__cbLiveDebug().preSpoken, false);
  dom.window.close();
});

test('회귀 — 첫 화면 [📞] 알약·말풍선 통화 버튼(인자 없음)은 예전과 같이 인사로 시작한다', async () => {
  const dom = boot({ call: CALL, geminiKey: 'test-key', fetch: ttsFetch() });
  await wait(1500);
  const w = dom.window;
  w.jisuChief.open();                 /* 첫 화면은 말풍선 안의 [📞] 알약 — 말풍선이 열린 상태에서 누른다 */
  await wait(60);
  w.__cbLiveStart();
  await wait(600);
  const dbg = w.__cbLiveDebug();
  assert.equal(dbg.preSpoken, false, '인자 없는 시작이 preSpoken 으로 동작한다');
  assert.equal(dbg.callBrief, false, '인자 없는 시작에 통화 보고가 붙었다');
  const sent = (w.__cbLiveState.sentMock || []).filter(m => m.clientContent);
  assert.match(JSON.stringify(sent[0]), /짧게 인사하고/, '예전 인사 프롬프트가 아니다');
  dom.window.close();
});

test('빌드 — jisu-build 와 보조 스크립트 캐시 버스팅이 같은 시각으로 갱신된다', () => {
  const build = doc.querySelector('meta[name="jisu-build"]').content;
  assert.match(build, /^20261205(0[5-9]|1[0-9]|2[0-3])\d{2}$/, '빌드 시각이 2026-12-05 작업 시각이 아니다: ' + build);
  assert.ok(html.includes('qr-gen.js?v=' + build), 'qr-gen.js 캐시 버스팅이 빌드와 다르다');
  assert.ok(html.includes('login-gate.js?v=' + build), 'login-gate.js 캐시 버스팅이 빌드와 다르다');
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
  assert.match(doc.querySelector('#chiefCallModal .ccm-orb img').getAttribute('src'), /chief-live-orange\.png/);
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
  dom.window.close();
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
