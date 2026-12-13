// 실행: NODE_PATH=<jsdom 설치 경로> node --test tests/voice-single-20261201.test.js
// 2026-12-01 수뽕 님 지시 — 비서실장 목소리 단일 고정 회귀
//   ① 목소리는 'Despina · 매끄러운톤'(ko-KR-Chirp3-HD-Despina + sweet) 하나뿐.
//      다른 9개 목소리(Despina·Gacrux·Vindemiatrix·Aoede·Kore·Leda·Zephyr·Achernar·Autonoe),
//      톤 선택(섹시·도도·차분·발랄·커스텀)과 커스텀 톤 입력줄은 화면·코드 어디에도 없다.
//   ② 기기에 예전 목소리·톤이 저장돼 있어도 무조건 Despina + sweet 로 덮어쓴다.
//   ③ 답변은 '지수 비서실장입니다.' 로 시작한다(첫 인사·코드 집계 답변·AI 답변 모두).
//   ④ (#34427, 빌드 202612012135) 음성인식은 중간 결과를 말하는 대로 보여 주고 확정되면 한 번만 자동 전송,
//      AI 답변은 성공한 모델을 기억(preferredChatModel)하고 maxOutputTokens 580 으로 부른다.
//      (2026-12-03 능동형 비서실장 — 답변 JSON 에 후속 제안(followups) 배열이 붙어 450 → 580 으로 늘었다.)
// 읽기 전용. 운영 Firebase·푸시로 나가지 않는다(가짜 Firebase + 모든 외부 요청 차단).
const fs = require('fs');
const path = require('path');
const assert = require('assert/strict');
const { test } = require('node:test');
const { JSDOM, VirtualConsole } = require('jsdom');
const { makeFakeFirebase } = require('./integration/fakefb');

const FILE = process.argv[2] && !process.argv[2].endsWith('.test.js') ? process.argv[2] : path.join(__dirname, '..', 'JISU', 'index.html');
const html = fs.readFileSync(FILE, 'utf8');
const sleep = ms => new Promise(r => setTimeout(r, ms));
const OTHER_VOICES = ['Sulafat', 'Gacrux', 'Vindemiatrix', 'Aoede', 'Kore', 'Leda', 'Zephyr', 'Achernar', 'Autonoe'];

const opened = [];
function softClose(w) {
  try { w.__jisuClosed = true; } catch (_) { }
  try { (w.__jisuTimers || new Set()).forEach(id => { try { w.clearTimeout(id); w.clearInterval(id); } catch (_) { } }); } catch (_) { }
}
const finish = async () => { opened.forEach(softClose); await sleep(150); opened.forEach(w => { try { w.close(); } catch (_) { } }); await sleep(150); };
if (typeof test.after === 'function') test.after(finish);

/* ── ① 정적: 화면·코드에 목소리·톤이 하나뿐인가 ─────────────────────────── */
test('목소리는 Despina · 매끄러운톤 하나 — 다른 목소리·톤 선택지가 화면에도 코드에도 없다', () => {
  /* 화면: 고정 라벨만, select·톤 선택·커스텀 입력줄 없음 */
  assert.match(html, /id="cbVoiceFixed"[^>]*>Despina · 매끄러운톤</, '고정 목소리 라벨이 없다');
  assert.equal(html.indexOf('id="cbVoiceSelect"'), -1, '목소리 선택 select(#cbVoiceSelect)가 남아 있다');
  assert.equal(html.indexOf('id="cbToneSelect"'), -1, '톤 선택(#cbToneSelect)이 남아 있다');
  assert.equal(html.indexOf('id="cbCustomToneRow"'), -1, '커스텀 톤 입력줄(#cbCustomToneRow)이 남아 있다');
  assert.equal(html.indexOf('id="cbCustomToneInput"'), -1, '커스텀 톤 입력칸이 남아 있다');
  /* 다른 목소리 이름·option 마크업 0건 */
  OTHER_VOICES.forEach(v => {
    assert.equal(html.indexOf('ko-KR-Chirp3-HD-' + v), -1, '다른 목소리 ' + v + ' 가 남아 있다');
    assert.equal(html.indexOf('<option value="ko-KR-Chirp3-HD-'), -1, '음성 option 마크업이 남아 있다');
  });
  /* 톤 프리셋: sweet 하나만 */
  assert.match(html, /const DEFAULT_CHIRP_VOICE = 'ko-KR-Chirp3-HD-Despina';/, '기본 음성이 Despina 이 아니다');
  assert.match(html, /const DEFAULT_TONE = 'smooth';/, '기본 톤이 smooth 가 아니다');
  assert.match(html, /const CHIRP_VOICES = \['ko-KR-Chirp3-HD-Despina'\];/, 'CHIRP_VOICES 가 Despina 하나가 아니다');
  assert.match(html, /label: '매끄러운'/, 'smooth 톤 라벨(따뜻·감미)이 없다');
  ['sexy', 'chic', 'bright', 'custom'].forEach(k => {
    assert.ok(!new RegExp("\\n\\s{6}" + k + ":\\s*\\{").test(html), '톤 프리셋 ' + k + ' 가 남아 있다');
  });
  assert.equal(html.indexOf('섹시·매혹'), -1, '섹시·매혹 톤이 남아 있다');
  assert.equal(html.indexOf('도도·시크'), -1, '도도·시크 톤이 남아 있다');
  /* 예전 저장값 무시 + 고정값 저장 */
  assert.match(html, /const TTS_VOICE_STORE = 'jisu-chief-tts-voice-v3';/, '음성 저장소가 v3 가 아니다');
  assert.match(html, /const TTS_TONE_STORE = 'jisu-chief-tts-tone-v2';/, '톤 저장소가 없다');
  assert.match(html, /const TTS_LEGACY_VOICE_STORE = 'jisu-chief-tts-voice-v1';/, '예전 음성 저장소 정리 코드가 없다');
  assert.match(html, /function purgeLegacyVoiceSettings\(\)/, '예전 목소리·톤 정리(purgeLegacyVoiceSettings)가 없다');
  assert.match(html, /function getChirpVoice\(\) \{\n\s+return DEFAULT_CHIRP_VOICE;\n\s+\}/, 'getChirpVoice 가 고정값을 돌려주지 않는다');
  assert.match(html, /function getToneKey\(\) \{\n\s+return DEFAULT_TONE;\n\s+\}/, 'getToneKey 가 고정값을 돌려주지 않는다');
  /* 시작 멘트 */
  assert.match(html, /var line = '지수 비서실장입니다\. 오늘\('/, '첫 인사가 "지수 비서실장입니다."로 시작하지 않는다');
  assert.match(html, /function ensureChiefPrefix\(s\)\{/, 'ensureChiefPrefix 가 없다');
  assert.match(html, /var local = ensureChiefPrefix\(localAnswer\(snap, text\)\);/, '코드 집계 답변에 시작 멘트가 없다');
  assert.match(html, /reply = ensureChiefPrefix\(reply\);/, 'AI 답변에 시작 멘트가 없다');
  assert.match(html, /모든 답변\(reply\)은 반드시 "지수 비서실장입니다\."로 시작/, '시스템 프롬프트의 시작 규칙이 없다');
  /* 빌드 번호 — 12자리 KST 이고, 캐시 버스팅(?v=)이 같은 빌드를 가리켜야 한다.
     (예전에는 202612021220 을 그대로 박아 두어 빌드를 올릴 때마다 이 파일을 고쳐야 했다) */
  const mBuild = html.match(/<meta name="jisu-build" content="(\d{12})">/);
  assert.ok(mBuild, '빌드 번호가 갱신되지 않았다');
  assert.match(html, new RegExp('login-gate\\.js\\?v=' + mBuild[1]), 'login-gate.js 캐시 버스팅이 빌드 번호와 다르다');
  assert.match(html, new RegExp('qr-gen\\.js\\?v=' + mBuild[1]), 'qr-gen.js 캐시 버스팅이 빌드 번호와 다르다');
});

/* ── ①-2 정적: TTS 요청 본문에 톤 지시문이 없다(#34282) ─────────────────── */
test('Gemini TTS 요청 본문에는 톤 지시문 없이 읽을 대사(textChunk)만 담는다', () => {
  const body = html.slice(html.indexOf('async function fetchGeminiTtsAudio'), html.indexOf('async function fetchChirp3Audio'));
  assert.ok(body.length > 200, 'fetchGeminiTtsAudio 본문을 찾을 수 없다');
  assert.match(body, /parts: \[\{ text: spokenText \}\]/, 'contents 에 읽을 대사만 넣지 않는다');
  assert.equal(body.indexOf('tonePrompt'), -1, '톤 지시문(tonePrompt)이 TTS 요청에 남아 있다');
  assert.equal(body.indexOf('promptText'), -1, '지시문+대사 합친 promptText 가 남아 있다');
  assert.equal(body.indexOf('systemInstruction'), -1, 'systemInstruction 을 넣으면 TTS 모델이 400 을 낸다');
  /* 호출부도 톤 지시문을 넘기지 않는다 */
  assert.equal(html.indexOf('fetchGeminiTtsAudio(chunk, geminiKey, shortName, tone.prompt'), -1, '호출부가 아직 톤 지시문을 넘긴다');
  assert.match(html, /fetchGeminiTtsAudio\(chunk, geminiKey, shortName, ctrl \? ctrl\.signal : undefined\)/, '호출부 인자가 맞지 않는다');
});

/* ── ①-3 정적: TTS 모델 1순위 = 실제 동작하는 2.5 (#34297) ─────────────── */
test('TTS 모델은 실제 동작하는 gemini-2.5-flash-preview-tts 가 1순위다', () => {
  const m = html.match(/const GEMINI_TTS_MODELS = \[([\s\S]*?)\];/);
  assert.ok(m, 'GEMINI_TTS_MODELS 가 없다');
  const ids = Array.from(m[1].matchAll(/'([^']+)'/g)).map(x => x[1]);
  assert.equal(ids[0], 'gemini-2.5-flash-preview-tts', '1순위가 2.5 preview-tts 가 아니다: ' + ids.join(', '));
  /* 문장을 끊지 않고 묶는 분할기 + 미리듣기/음성 시작 멘트 */
  assert.match(html, /function splitSpeechChunks\(text\)/, '음성 분할기(splitSpeechChunks)가 없다');
  assert.match(html, /const SPEECH_SINGLE_MAX = 220;/, '한 청크로 읽는 기준(SPEECH_SINGLE_MAX 220자)이 없다');
  assert.match(html, /const SPEECH_FIRST_MIN = 100;/, '긴 글 첫 청크 최소 길이(SPEECH_FIRST_MIN 100자)가 없다');
  assert.match(html, /const SPEECH_FIRST_MAX = 180;/, '긴 글 첫 청크 최대 길이(SPEECH_FIRST_MAX 180자)가 없다');
  assert.equal(html.indexOf('head.length < 12'), -1, '첫 청크를 12자에서 끊던 옛 규칙이 남아 있다(뜸 들이기 원인)');
  assert.match(html, /if \(source\.length <= SPEECH_SINGLE_MAX\) return \[source\];/, '220자 이하를 한 청크로 통째 보내지 않는다');
  assert.match(html, /const chunks = splitSpeechChunks\(text\);/, '음성 분할이 splitSpeechChunks 를 쓰지 않는다');
  assert.match(html, /function withChiefSpeechPrefix\(text\)/, '음성 시작 멘트 보정(withChiefSpeechPrefix)이 없다');
  assert.match(html, /speakChiefReply\('지수 비서실장입니다\. 안녕하세요, 대표님\./, '미리듣기 문구가 "지수 비서실장입니다."로 시작하지 않는다');
  /* 음성인식 결과는 100ms 대기 없이 바로 전송한다 */
  assert.equal(html.indexOf('}, 100);'), -1, '음성인식 결과 전송에 100ms 지연이 남아 있다');
});

/* ── ② 실제 로드: 예전 기기 값 → 강제 고정, 첫 인사 시작 멘트 ───────────── */
async function loadPage(seed, hooks) {
  const errors = [];
  const vc = new VirtualConsole();
  const envOnly = m => /Not implemented: HTMLCanvasElement\.prototype\.getContext|Not implemented: HTMLMediaElement\.prototype|Could not parse CSS/.test(m);
  vc.on('jsdomError', e => { const m = String(e.message || e); if (!envOnly(m)) errors.push('jsdom: ' + m.slice(0, 200)); });
  vc.on('error', (...a) => errors.push('error: ' + a.map(String).join(' ').slice(0, 200)));
  let fidb;
  try { fidb = require('fake-indexeddb'); } catch (_) { fidb = null; }
  const fake = makeFakeFirebase();
  const dom = new JSDOM(html, {
    url: 'https://jisu.test/POSCO-M/JISU/index.html',
    runScripts: 'dangerously', pretendToBeVisual: true, virtualConsole: vc,
    beforeParse(w) {
      w.firebase = fake.firebase;
      if (fidb) {
        w.indexedDB = fidb.indexedDB;
        ['IDBKeyRange', 'IDBObjectStore', 'IDBIndex', 'IDBCursor', 'IDBCursorWithValue', 'IDBDatabase', 'IDBTransaction', 'IDBRequest', 'IDBOpenDBRequest', 'IDBFactory', 'IDBVersionChangeEvent'].forEach(n => { if (fidb[n]) w[n] = fidb[n]; });
      }
      w.alert = () => { }; w.confirm = () => true;
      w.matchMedia = w.matchMedia || (() => ({ matches: false, addListener() { }, removeListener() { }, addEventListener() { }, removeEventListener() { } }));
      w.ResizeObserver = w.ResizeObserver || class { observe() { } unobserve() { } disconnect() { } };
      w.IntersectionObserver = w.IntersectionObserver || class { observe() { } unobserve() { } disconnect() { } };
      w.scrollTo = () => { };
      /* 모든 외부 요청 차단 — 응답이 오지 않는 척(테스트는 네트워크 값에 기대지 않는다) */
      w.fetch = (hooks && hooks.fetch) ? hooks.fetch : (() => Promise.resolve({ ok: true, json: () => Promise.resolve({}), text: () => Promise.resolve('') }));
      if (hooks && typeof hooks.setup === 'function') hooks.setup(w);
      w.__jisuClosed = false;
      w.__jisuTimers = new Set();
      const _st = w.setTimeout.bind(w), _si = w.setInterval.bind(w);
      w.setTimeout = (fn, ms, ...a) => { const id = _st(() => { w.__jisuTimers.delete(id); if (!w.__jisuClosed) fn(...a); }, ms); w.__jisuTimers.add(id); return id; };
      w.setInterval = (fn, ms, ...a) => { const id = _si(() => { if (!w.__jisuClosed) fn(...a); }, ms); w.__jisuTimers.add(id); return id; };
      w.localStorage.setItem('jisu-commands-v1', '[]');
      w.localStorage.setItem('jisu-memos-v1', '[]');
      /* 예전 기기: 다른 목소리·톤이 저장돼 있던 상태 */
      Object.keys(seed || {}).forEach(k => w.localStorage.setItem(k, seed[k]));
    }
  });
  opened.push(dom.window);
  await sleep(1300);
  return { w: dom.window, errors };
}

test('예전 목소리·톤 저장값이 있는 기기에서도 Despina + sweet 로 덮어쓰고, 첫 인사는 "지수 비서실장입니다."로 시작한다', async () => {
  const p = await loadPage({
    'jisu-chief-tts-voice-v1': 'ko-KR-Chirp3-HD-Kore',
    'jisu-chief-tts-tone-v2': 'sexy',
    'jisu-chief-tts-custom-tone-v1': '낮고 나긋한 심야 라디오 톤'
  });
  const w = p.w;
  try {
    assert.equal(p.errors.length, 0, p.errors.join(' | '));
    /* 저장값이 고정값으로 덮어써짐 */
    assert.equal(w.localStorage.getItem('jisu-chief-tts-voice-v3'), 'ko-KR-Chirp3-HD-Despina', '음성이 Despina 으로 고정되지 않았다');
    assert.equal(w.localStorage.getItem('jisu-chief-tts-tone-v2'), 'smooth', '톤이 smooth 로 고정되지 않았다');
    assert.equal(w.localStorage.getItem('jisu-chief-tts-voice-v1'), null, '예전 음성 저장값이 남아 있다');
    assert.equal(w.localStorage.getItem('jisu-chief-tts-custom-tone-v1'), null, '예전 커스텀 톤이 남아 있다');
    /* 음성 API */
    const voice = w.jisuChiefVoice;
    assert.ok(voice && voice.selected && voice.settings, 'jisuChiefVoice 가 없다');
    assert.equal(voice.selected().name, 'ko-KR-Chirp3-HD-Despina', '목소리가 Despina 이 아니다');
    assert.equal(voice.selected().tone, 'smooth', '톤이 smooth 가 아니다');
    const st = voice.settings();
    assert.equal(JSON.stringify(st.voices), JSON.stringify(['ko-KR-Chirp3-HD-Despina']), '목소리 목록이 하나가 아니다');
    assert.equal(JSON.stringify(st.presets), JSON.stringify(['smooth']), '톤 프리셋이 sweet 하나가 아니다');
    voice.setVoice('ko-KR-Chirp3-HD-Despina');
    assert.equal(voice.selected().name, 'ko-KR-Chirp3-HD-Despina', 'setVoice 로 다른 목소리가 적용됐다');
    /* 화면: 고정 라벨만 */
    const box = w.document.getElementById('cbVoiceBox');
    const fixed = w.document.getElementById('cbVoiceFixed');
    assert.ok(box && fixed, '음성 설정 UI 가 없다');
    assert.equal(w.document.getElementById('cbVoiceSelect'), null, '목소리 select 가 남아 있다');
    assert.equal(w.document.querySelectorAll('#cbVoiceBox select').length, 0, '음성 상자에 select 가 남아 있다');
    assert.equal(fixed.textContent, 'Despina · 매끄러운톤', '고정 라벨 문구가 다르다: ' + fixed.textContent);
    w.document.getElementById('cbVoiceToggle').dispatchEvent(new w.Event('click', { bubbles: true }));
    assert.equal(box.classList.contains('is-on'), true, '음성 설정이 열리지 않는다');
    assert.equal(fixed.textContent, 'Despina · 매끄러운톤', '음성 설정을 열어도 라벨이 고정이 아니다');
    /* 첫 인사: 말풍선을 열면 "지수 비서실장입니다." 로 시작한다 */
    w.document.getElementById('jisuChiefBtn').dispatchEvent(new w.Event('click', { bubbles: true }));
    await sleep(150);
    const aiBubs = Array.from(w.document.querySelectorAll('#cbMsgs .cb-msg.ai .cb-bub'));
    const greet = aiBubs.map(el => (el.textContent || '').replace(/\s+/g, ' ').trim()).filter(t => t.indexOf('금일작업') > -1).pop();
    assert.ok(greet, '첫 인사(금일작업 요약) 메시지가 없다');
    assert.ok(greet.startsWith('지수 비서실장입니다.'), '첫 인사가 시작 멘트로 시작하지 않는다: ' + greet.slice(0, 40));
    /* 시작 멘트 보정 함수 */
    const t = w.jisuChiefTest;
    assert.ok(t && typeof t.ensureChiefPrefix === 'function', 'jisuChiefTest.ensureChiefPrefix 가 없다');
    assert.equal(t.ensureChiefPrefix('출고 3건 남았습니다.'), '지수 비서실장입니다. 출고 3건 남았습니다.', '앞에 시작 멘트를 붙이지 않는다');
    assert.equal(t.ensureChiefPrefix('지수 비서실장입니다. 출고 3건 남았습니다.'), '지수 비서실장입니다. 출고 3건 남았습니다.', '시작 멘트가 두 번 붙었다');
    assert.equal(t.ensureChiefPrefix('**지수 비서실장입니다.** 출고 3건'), '**지수 비서실장입니다.** 출고 3건', '굵은 시작 멘트를 알아보지 못한다');
    assert.equal(t.ensureChiefPrefix(''), '지수 비서실장입니다.', '빈 답변 처리 규칙이 다르다');
    assert.equal(p.errors.length, 0, p.errors.join(' | '));
  } finally { softClose(w); }
});

/* ── ③ 실제 로드: TTS 요청 본문(지시문 0 · 대사만) + 첫 문장 먼저·프리페치 ── */
/* 가짜 TTS 응답 — 실제 Gemini 응답 모양(inlineData PCM) 그대로, 오디오 장치는 가짜로 바꾼다 */
function ttsHooks(reqs, plays) {
  return {
    fetch(url, init) {
      const u = String(url);
      if (u.indexOf('generativelanguage.googleapis.com') > -1 && u.indexOf(':generateContent') > -1) {
        let body = {};
        try { body = JSON.parse(String((init && init.body) || '{}')); } catch (_) { }
        reqs.push({ url: u, t: Date.now(), body: body });
        return Promise.resolve({
          ok: true,
          json: () => Promise.resolve({ candidates: [{ content: { parts: [{ inlineData: { data: 'AAAAAAAAAAA=', mimeType: 'audio/L16;rate=24000' } }] } }] })
        });
      }
      return Promise.resolve({ ok: true, json: () => Promise.resolve({}), text: () => Promise.resolve('') });
    },
    setup(w) {
      w.URL.createObjectURL = () => 'blob:test-audio';
      w.URL.revokeObjectURL = () => { };
      w.Audio = class FakeAudio {
        constructor(src) { this.src = src; this.onended = null; this.onerror = null; plays.push(Date.now()); }
        play() {
          const self = this;
          return new Promise(res => w.setTimeout(() => { try { if (self.onended) self.onended(); } catch (_) { } res(); }, 6));
        }
        pause() { }
      };
    }
  };
}
const ttsText = req => req.body.contents.map(c => (c.parts || []).map(p => p.text || '').join('\n')).join('\n');
const PREVIEW_LINE = '지수 비서실장입니다. 안녕하세요, 대표님. 오늘 일정과 현장 상황, 차분히 브리핑해 드릴게요.';
const INSTRUCTION = /따뜻하고|감미로우|지시문|비서실장 목소리로|나긋나긋|자연스럽게 말해|읽지 말고/;

test('미리듣기 음성 — 지시문 없이 "지수 비서실장입니다."부터 통째로 한 번에 읽고, 1순위 모델(2.5 preview-tts)로 부른다', async () => {
  const reqs = [], plays = [];
  const p = await loadPage({ 'jisu-chief-gemini-key': 'TEST_KEY' }, ttsHooks(reqs, plays));
  const w = p.w;
  try {
    assert.equal(p.errors.length, 0, p.errors.join(' | '));
    w.document.getElementById('cbVoiceTest').dispatchEvent(new w.Event('click', { bubbles: true }));
    await sleep(700);
    assert.ok(reqs.length >= 1, 'Gemini TTS 요청이 한 번도 가지 않았다');
    assert.ok(reqs[0].url.indexOf('gemini-2.5-flash-preview-tts') > -1, '1순위 모델로 부르지 않는다: ' + reqs[0].url);
    assert.equal(JSON.stringify(Object.keys(reqs[0].body).sort()), JSON.stringify(['contents', 'generationConfig']),
      'contents 밖의 필드(systemInstruction 등)가 섞였다: ' + Object.keys(reqs[0].body).join(', '));
    const first = ttsText(reqs[0]);
    assert.ok(!INSTRUCTION.test(first), '지시문이 TTS 요청에 섞였다: ' + first.slice(0, 90));
    assert.ok(first.startsWith('지수 비서실장입니다'), '첫 청크가 시작 멘트로 시작하지 않는다: ' + first);
    /* #34346 — 미리듣기는 쪼개지 않고 한 청크로 통째 읽는다("지수 비서실장입니다." 뒤 뜸 들이기 제거) */
    assert.equal(first, PREVIEW_LINE, '미리듣기가 한 청크로 통째 가지 않는다: ' + first);
    assert.equal(reqs.length, 1, '미리듣기가 여러 청크로 쪼개졌다(뜸 들이기): ' + reqs.length);
    assert.equal(reqs[0].body.contents.length, 1, 'contents 턴이 하나가 아니다');
    assert.equal(reqs[0].body.contents[0].role, 'user', 'contents role 이 user 가 아니다');
    reqs.forEach(r => {
      assert.ok(!INSTRUCTION.test(ttsText(r)), '지시문이 섞인 요청이 있다: ' + ttsText(r).slice(0, 90));
      assert.equal(r.body.generationConfig.speechConfig.voiceConfig.prebuiltVoiceConfig.voiceName, 'Despina', '목소리가 Despina 이 아니다');
    });
    assert.equal(p.errors.length, 0, p.errors.join(' | '));
  } finally { softClose(w); }
});

test('일반 답변(220자 이하)은 쪼개지 않고 한 청크로 통째 읽는다 — "지수 비서실장입니다." 뒤 뜸 들이기 없음(#34346)', async () => {
  const reqs = [], plays = [];
  const p = await loadPage({ 'jisu-chief-gemini-key': 'TEST_KEY' }, ttsHooks(reqs, plays));
  const w = p.w;
  try {
    assert.equal(p.errors.length, 0, p.errors.join(' | '));
    const voice = w.jisuChiefVoice;
    /* 2~4문장 보통 답변(75자) — 1청크 */
    const typical = '지수 비서실장입니다. 오늘 출고는 3건이고 입고는 20톤입니다. 남은 작업은 5건이며 이월은 없습니다. 환경 호기는 모두 완료됐습니다.';
    const one = voice.speechChunks(typical);
    assert.equal(one.length, 1, '보통 길이 답변이 여러 청크로 쪼개졌다: ' + one.length);
    assert.equal(one[0], typical, '보통 길이 답변이 통째로 한 청크가 아니다');
    /* 220자 경계 — 220자까지는 1청크, 221자부터 나뉜다 */
    const base = '지수 비서실장입니다. ' + '가나다라마바사아자차카타파하 열두글자입니다. '.repeat(20);
    assert.equal(voice.speechChunks(base.slice(0, 220)).length, 1, '220자 답변이 쪼개졌다');
    assert.ok(voice.speechChunks(base.slice(0, 221)).length >= 2, '221자 답변이 한 청크로 남았다');
    /* 실제 재생: 요청 1건에 시작 멘트 + 뒷문장이 함께 담긴다 */
    voice.speak(typical);
    await sleep(700);
    assert.equal(reqs.length, 1, '보통 답변인데 TTS 요청이 여러 번 갔다(뜸 들이기): ' + reqs.length);
    assert.equal(ttsText(reqs[0]), typical, '한 요청에 전체 대사가 담기지 않았다: ' + ttsText(reqs[0]));
    assert.equal(plays.length, 1, '오디오가 여러 번 끊어져 재생됐다: ' + plays.length);
    assert.equal(p.errors.length, 0, p.errors.join(' | '));
  } finally { softClose(w); }
});

test('긴 답변(220자 초과)은 시작 멘트 뒤 첫 몇 문장을 100~180자로 묶어 보내고, 재생하는 동안 다음 청크를 미리 받아 온다(prefetch)', async () => {
  const reqs = [], plays = [];
  const p = await loadPage({ 'jisu-chief-gemini-key': 'TEST_KEY' }, ttsHooks(reqs, plays));
  const w = p.w;
  try {
    assert.equal(p.errors.length, 0, p.errors.join(' | '));
    const voice = w.jisuChiefVoice;
    assert.ok(voice && typeof voice.speechText === 'function' && typeof voice.speechChunks === 'function', '음성 문구 규칙(speechText·speechChunks)이 없다');
    /* 시작 멘트 규칙 */
    assert.equal(voice.speechText('출고 3건 남았습니다.'), '지수 비서실장입니다. 출고 3건 남았습니다.', '음성 시작 멘트를 붙이지 않는다');
    assert.equal(voice.speechText('지수 비서실장입니다. 출고 3건 남았습니다.'), '지수 비서실장입니다. 출고 3건 남았습니다.', '시작 멘트가 두 번 붙었다');
    assert.equal(voice.speechText('**지수 비서실장입니다.** 출고 3건'), '**지수 비서실장입니다.** 출고 3건', '굵은 시작 멘트를 알아보지 못한다');
    /* 청크: 첫 청크는 시작 멘트 + 첫 몇 문장을 100~180자로 묶고, 대사는 빠짐없이 */
    const long = [
      '지수 비서실장입니다.',
      '오늘 출고는 3건이고 입고는 20톤입니다.',
      '남은 작업은 5건이며 이월은 없습니다.',
      '환경 호기는 모두 완료됐습니다.',
      '2동 라인은 오후 3시에 마감했고 3동은 정상 가동 중입니다.',
      '내일 오전 8시 마감 전까지 확인할 항목은 배차 2건과 환경 1건입니다.',
      '미완료 구역은 2동 포장과 3동 피치 두 곳입니다.',
      '배차는 오후 5시에 두 건 모두 마쳤습니다.',
      '특이사항은 없습니다.',
      '지게차 점검은 내일 오전에 예정돼 있습니다.'
    ].join(' ');
    assert.ok(long.length > 220, '테스트 문장이 220자를 넘지 않는다: ' + long.length);
    const parts = voice.speechChunks(long);
    assert.ok(parts.length >= 2, '긴 답변이 여러 청크로 나뉘지 않는다: ' + parts.length);
    assert.ok(parts[0].length >= 100, '첫 청크가 100자 미만이라 다음 청크를 기다리며 뜸을 들인다: ' + parts[0].length);
    assert.ok(parts[0].length <= 180, '첫 청크가 너무 길다: ' + parts[0].length);
    assert.ok(parts[0].startsWith('지수 비서실장입니다'), '첫 청크가 시작 멘트로 시작하지 않는다: ' + parts[0]);
    assert.match(parts[0], /^지수 비서실장입니다\.\s+\S/, '첫 청크가 "지수 비서실장입니다."에서 끊겼다(시작 멘트 뒤 문장이 같은 청크에 없다): ' + parts[0]);
    parts.forEach(c => assert.ok(c.length <= 220, '청크가 220자를 넘었다: ' + c.length));
    const norm = s => String(s).replace(/\s+/g, ' ').trim();
    assert.equal(norm(parts.join(' ')), norm(long), '청크를 합치면 원래 대사와 달라진다');
    /* 실제 재생: 두 번째 청크 요청이 첫 재생보다 먼저 시작됐는가 */
    voice.speak(long);
    await sleep(900);
    assert.ok(reqs.length >= 2, 'TTS 요청이 청크별로 가지 않았다: ' + reqs.length);
    assert.ok(ttsText(reqs[0]).startsWith('지수 비서실장입니다'), '첫 요청이 시작 멘트로 시작하지 않는다: ' + ttsText(reqs[0]));
    assert.ok(plays.length >= 1, '오디오 재생이 시작되지 않았다');
    assert.equal(ttsText(reqs[0]), parts[0], '첫 요청이 첫 청크와 다르다');
    assert.ok(reqs[1].t <= plays[0], '다음 청크 요청이 첫 재생 뒤에야 시작됐다(프리페치 없음)');
    reqs.forEach(r => assert.ok(!INSTRUCTION.test(ttsText(r)), '지시문이 섞인 요청이 있다: ' + ttsText(r).slice(0, 90)));
    assert.equal(p.errors.length, 0, p.errors.join(' | '));
  } finally { softClose(w); }
});

/* ══ ④ (#34493) AI 응답 속도 — 성공 모델 캐시 + 580토큰 ══════════════════════════════
   (2026-12-04 수뽕 님 지시로 말풍선 맨 아래 파란 🎙️ 마이크 줄과 1회성 음성인식(webkitSpeechRecognition)
    경로를 없앴다 — 음성 대화는 첫 화면 [📞 통화] 알약으로 여는 Gemini 4 Live 가 맡는다.
    그래서 이 테스트에는 음성인식 정적 검사가 없고, AI 응답 속도 검사만 남긴다.) */
test('정적 — AI 호출은 성공 모델 캐시 + 580토큰이고, 첫 화면 음성인식·마이크 줄은 없다', () => {
  assert.equal(html.indexOf('new SpeechRecognition()'), -1, '1회성 음성인식 코드가 남아 있다');
  assert.equal(html.indexOf('voiceCommandBtn'), -1, '파란 마이크 버튼(#voiceCommandBtn)이 남아 있다');
  assert.equal(html.indexOf('voice-command-container'), -1, '마이크 줄(.voice-command-container)이 남아 있다');
  /* AI 답변 생성 속도 (#34493 — localStorage 영구 캐시) · 2026-12-08 빌드 2055 병합으로 티어별 캐시(v2) */
  assert.match(html, /var CHAT_MODEL_STORE = 'jisu-chief-chat-model-v2';/, '채팅 모델 저장 키가 없다');
  assert.match(html, /function rememberChatModel\(tier, m\)\{/, '모델 기억 함수(rememberChatModel)가 없다');
  /* 2026-12-13 초지능 — 성공 응답도 자가검증 게이트를 거친 뒤 기억한다 */
  assert.match(html, /parsed = verifyChief\(parsed, model\);/, '성공 응답 자가검증 게이트가 없다');
  assert.match(html, /rememberChatModel\(route\.tier, model\); return parsed;/, '성공한 모델을 기억하지 않는다');
  assert.match(html, /if\(getPreferredModel\(route\.tier, basePool\) === model\) rememberChatModel\(route\.tier, null\);/, '실패한 모델을 캐시에서 비우지 않는다');
  const gm = html.slice(html.indexOf('function callGemini('), html.indexOf('/* ══ ③ 실행 계획'));
  assert.ok(gm.length > 500, 'callGemini 본문을 찾을 수 없다');
  assert.match(gm, /maxOutputTokens: route\.maxTokens/, 'maxOutputTokens 가 라우팅 티어 값이 아니다');
  assert.equal(gm.indexOf('maxOutputTokens:900'), -1, 'maxOutputTokens 900 이 남아 있다');
  assert.match(gm, /var order = pref\s*\? \[pref\]\.concat\(basePool\.filter/, '캐시된 모델을 1순위로 두지 않는다');
});

/* 가짜 Gemini — 채팅 호출만 세고, TTS 등 나머지는 조용히 실패시킨다(소리·네트워크 없음) */
function chatHooks(seen, opts) {
  const failList = (opts && opts.fail) || {};
  return {
    fetch(url, init) {
      const u = String(url);
      let body = {};
      try { body = JSON.parse(String((init && init.body) || '{}')); } catch (_) { }
      const gc = (body && body.generationConfig) || {};
      if (u.indexOf('generativelanguage.googleapis.com') > -1 && u.indexOf(':generateContent') > -1) {
        if (gc.responseModalities) return Promise.resolve({ ok: false, status: 503, json: () => Promise.resolve({ error: { message: 'tts off in test' } }) });
        if (gc.responseMimeType === 'application/json') {
          const m = u.match(/\/models\/([^:]+):generateContent/);
          const model = m ? m[1] : '';
          seen.push({ model: model, maxOutputTokens: gc.maxOutputTokens });
          const n = seen.length;
          if ((failList[model] || []).indexOf(n) > -1) {
            return Promise.resolve({ ok: false, status: 429, json: () => Promise.resolve({ error: { message: 'quota exceeded at ' + n } }) });
          }
          return Promise.resolve({
            ok: true, status: 200,
            json: () => Promise.resolve({ candidates: [{ content: { parts: [{ text: '{"reply":"지수 비서실장입니다. 테스트 답변입니다.","actions":[]}' }] } }] })
          });
        }
      }
      return Promise.resolve({ ok: true, json: () => Promise.resolve({}), text: () => Promise.resolve('') });
    }
  };
}

test('AI 답변 — 실패한 모델은 캐시에서 비우고, 성공한 모델을 다음 질문 1순위로 바로 부른다(maxOutputTokens 1024)', async () => {
  const seen = [];
  const p = await loadPage({ 'jisu-chief-gemini-key': 'TEST_KEY' }, chatHooks(seen, { fail: { 'gemini-3.5-flash': [1] } }));
  const w = p.w;
  try {
    assert.equal(p.errors.length, 0, p.errors.join(' | '));
    const ask = (t) => w.jisuChief.ask(t);
    /* 1번째 질문: smart 풀 1순위 3.5 실패 → 2.5 성공 (2026-12-08 빌드 2055 병합 풀) */
    assert.equal(await ask('오늘 출고 몇 건이야'), true, '첫 질문에 답하지 못했다');
    assert.equal(seen.length, 2, '첫 질문의 모델 시도 횟수가 다르다: ' + seen.map(x => x.model).join(' > '));
    assert.equal(seen[0].model, 'gemini-3.5-flash', '1순위 모델이 다르다');
    assert.equal(seen[1].model, 'gemini-2.5-flash', '실패 뒤 다음 모델로 넘어가지 않았다');
    /* 2번째 질문: 성공했던 2.5 를 곧바로 1순위로 — 3.5 를 다시 기다리지 않는다 */
    assert.equal(await ask('이번엔 입고는?'), true, '두 번째 질문에 답하지 못했다');
    assert.equal(seen.length, 3, '성공 모델을 1순위로 부르지 않았다: ' + seen.map(x => x.model).join(' > '));
    assert.equal(seen[2].model, 'gemini-2.5-flash', '두 번째 질문이 캐시된 모델로 시작하지 않았다');
    /* 3번째 질문: 캐시된 2.5 가 실패하면 캐시를 비우고 기본 순서(3.5)로 폴백 */
    const seen2 = [];
    const p2 = await loadPage({ 'jisu-chief-gemini-key': 'TEST_KEY' }, chatHooks(seen2, { fail: { 'gemini-3.5-flash': [1], 'gemini-2.5-flash': [4] } }));
    const w2 = p2.w;
    try {
      assert.equal(p2.errors.length, 0, p2.errors.join(' | '));
      assert.equal(await w2.jisuChief.ask('첫 질문'), true);
      assert.equal(await w2.jisuChief.ask('두 번째'), true);   /* 2.5 캐시 */
      assert.equal(await w2.jisuChief.ask('세 번째'), true);   /* 2.5 실패 → 3.5 성공 */
      const models = seen2.map(x => x.model);
      assert.equal(JSON.stringify(models.slice(0, 3)), JSON.stringify(['gemini-3.5-flash', 'gemini-2.5-flash', 'gemini-2.5-flash']), '앞 질문들의 모델 순서가 다르다: ' + models.join(' > '));
      /* 2026-12-13 초지능 — 429 를 받은 3.5-flash 는 15분 쿨다운에 들어가 다음 모델(3.1-flash)로 넘어간다 */
      assert.equal(JSON.stringify(models.slice(3)), JSON.stringify(['gemini-2.5-flash', 'gemini-3.1-flash']), '캐시 모델이 실패하면 쿨다운을 피해 다음 모델로 폴백하지 않는다: ' + models.join(' > '));
    } finally { softClose(w2); }
    /* 단순 조회는 smart 티어 토큰 1024 (2026-12-08 빌드 2055 — 이전 580) */
    seen.concat(seen2).forEach(x => assert.equal(x.maxOutputTokens, 1024, 'maxOutputTokens 가 1024 가 아니다: ' + x.model + ' ' + x.maxOutputTokens));
    /* 답변 문구 */
    const aiBubs = Array.from(w.document.querySelectorAll('#cbMsgs .cb-msg.ai .cb-bub')).map(el => (el.textContent || '').trim());
    assert.ok(aiBubs.some(t => t.indexOf('테스트 답변입니다') > -1), 'AI 답변이 화면에 없다');
    assert.equal(p.errors.length, 0, p.errors.join(' | '));
  } finally { softClose(w); }
});

/* ══ ⑤ (#34493) 모델 영구 캐시 · thinkingConfig ══════════════════════════════════ */
test('AI 답변 — 성공한 모델을 localStorage 에 남겨 새로고침 뒤 첫 질문도 그 모델로 바로 부른다', async () => {
  const seen = [];
  const p = await loadPage({ 'jisu-chief-gemini-key': 'TEST_KEY' }, chatHooks(seen, { fail: { 'gemini-3.5-flash': [1] } }));
  const w = p.w;
  let saved = '';
  try {
    assert.equal(p.errors.length, 0, p.errors.join(' | '));
    assert.equal(await w.jisuChief.ask('오늘 출고 몇 건이야'), true);
    /* 2026-12-08 빌드 2055 — 티어별 캐시(jisu-chief-chat-model-v2 · JSON) */
    saved = String(w.localStorage.getItem('jisu-chief-chat-model-v2') || '');
    assert.equal(JSON.parse(saved || '{}').smart, 'gemini-2.5-flash', '성공한 모델을 localStorage 에 저장하지 않았다: ' + saved);
  } finally { softClose(w); }
  /* 새로고침 뒤(같은 저장값) — 첫 질문부터 저장된 모델을 1순위로 부른다 */
  const seen2 = [];
  const p2 = await loadPage({ 'jisu-chief-gemini-key': 'TEST_KEY', 'jisu-chief-chat-model-v2': saved }, chatHooks(seen2));
  const w2 = p2.w;
  try {
    assert.equal(p2.errors.length, 0, p2.errors.join(' | '));
    assert.equal(await w2.jisuChief.ask('첫 질문'), true);
    assert.equal(seen2.length, 1, '첫 질문에서 모델을 여러 번 시도했다: ' + seen2.map(x => x.model).join(' > '));
    assert.equal(seen2[0].model, 'gemini-2.5-flash', '저장된 모델을 1순위로 부르지 않았다');
  } finally { softClose(w2); }
});

test('AI 답변 — thinkingConfig(thinkingBudget 0)를 싣고, 400 으로 거부되면 그것만 빼고 같은 모델로 다시 부른다', async () => {
  const seen = [];
  const hooks = {
    fetch(url, init) {
      const u = String(url);
      let body = {};
      try { body = JSON.parse(String((init && init.body) || '{}')); } catch (_) { }
      const gc = (body && body.generationConfig) || {};
      if (u.indexOf(':generateContent') > -1 && gc.responseMimeType === 'application/json') {
        seen.push({ thinking: gc.thinkingConfig || null, model: (u.match(/\/models\/([^:]+):/) || [])[1] || '' });
        if (gc.thinkingConfig) {
          return Promise.resolve({ ok: false, status: 400, json: () => Promise.resolve({ error: { message: 'Unknown name "thinkingConfig": cannot find field.' } }) });
        }
        return Promise.resolve({ ok: true, status: 200, json: () => Promise.resolve({ candidates: [{ content: { parts: [{ text: '{"reply":"지수 비서실장입니다. 테스트 답변입니다.","actions":[]}' }] } }] }) });
      }
      return Promise.resolve({ ok: true, json: () => Promise.resolve({}), text: () => Promise.resolve('') });
    }
  };
  const p = await loadPage({ 'jisu-chief-gemini-key': 'TEST_KEY' }, hooks);
  const w = p.w;
  try {
    assert.equal(p.errors.length, 0, p.errors.join(' | '));
    assert.equal(await w.jisuChief.ask('오늘 출고 몇 건이야'), true, 'thinkingConfig 거부 뒤 재시도가 실패했다');
    assert.equal(seen.length, 2, 'thinkingConfig 거부 뒤 한 번만 다시 부르지 않았다: ' + JSON.stringify(seen));
    assert.deepEqual(seen[0].thinking, { thinkingBudget: 256 }, '첫 요청에 thinkingBudget 256(smart) 이 없다');
    assert.equal(seen[1].thinking, null, '재시도에 thinkingConfig 가 남아 있다');
    assert.equal(seen[0].model, seen[1].model, '재시도가 같은 모델이 아니다');
    assert.equal(p.errors.length, 0, p.errors.join(' | '));
  } finally { softClose(w); }
});
