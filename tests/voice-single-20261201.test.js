// 실행: NODE_PATH=<jsdom 설치 경로> node --test tests/voice-single-20261201.test.js
// 2026-12-01 수뽕 님 지시 — 비서실장 목소리 단일 고정 회귀
//   ① 목소리는 'Sulafat · 따뜻·감미톤'(ko-KR-Chirp3-HD-Sulafat + sweet) 하나뿐.
//      다른 9개 목소리(Despina·Gacrux·Vindemiatrix·Aoede·Kore·Leda·Zephyr·Achernar·Autonoe),
//      톤 선택(섹시·도도·차분·발랄·커스텀)과 커스텀 톤 입력줄은 화면·코드 어디에도 없다.
//   ② 기기에 예전 목소리·톤이 저장돼 있어도 무조건 Sulafat + sweet 로 덮어쓴다.
//   ③ 답변은 '지수 비서실장입니다.' 로 시작한다(첫 인사·코드 집계 답변·AI 답변 모두).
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
const OTHER_VOICES = ['Despina', 'Gacrux', 'Vindemiatrix', 'Aoede', 'Kore', 'Leda', 'Zephyr', 'Achernar', 'Autonoe'];

const opened = [];
function softClose(w) {
  try { w.__jisuClosed = true; } catch (_) { }
  try { (w.__jisuTimers || new Set()).forEach(id => { try { w.clearTimeout(id); w.clearInterval(id); } catch (_) { } }); } catch (_) { }
}
const finish = async () => { opened.forEach(softClose); await sleep(150); opened.forEach(w => { try { w.close(); } catch (_) { } }); await sleep(150); };
if (typeof test.after === 'function') test.after(finish);

/* ── ① 정적: 화면·코드에 목소리·톤이 하나뿐인가 ─────────────────────────── */
test('목소리는 Sulafat · 따뜻·감미톤 하나 — 다른 목소리·톤 선택지가 화면에도 코드에도 없다', () => {
  /* 화면: 고정 라벨만, select·톤 선택·커스텀 입력줄 없음 */
  assert.match(html, /id="cbVoiceFixed"[^>]*>Sulafat · 따뜻·감미톤</, '고정 목소리 라벨이 없다');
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
  assert.match(html, /const DEFAULT_CHIRP_VOICE = 'ko-KR-Chirp3-HD-Sulafat';/, '기본 음성이 Sulafat 이 아니다');
  assert.match(html, /const DEFAULT_TONE = 'sweet';/, '기본 톤이 sweet 가 아니다');
  assert.match(html, /const CHIRP_VOICES = \['ko-KR-Chirp3-HD-Sulafat'\];/, 'CHIRP_VOICES 가 Sulafat 하나가 아니다');
  assert.match(html, /label: '따뜻·감미'/, 'sweet 톤 라벨(따뜻·감미)이 없다');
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
  /* 빌드 번호 */
  assert.match(html, /<meta name="jisu-build" content="202612011940">/, '빌드 번호가 갱신되지 않았다');
});

/* ── ② 실제 로드: 예전 기기 값 → 강제 고정, 첫 인사 시작 멘트 ───────────── */
async function loadPage(seed) {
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
      w.fetch = () => Promise.resolve({ ok: true, json: () => Promise.resolve({}), text: () => Promise.resolve('') });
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

test('예전 목소리·톤 저장값이 있는 기기에서도 Sulafat + sweet 로 덮어쓰고, 첫 인사는 "지수 비서실장입니다."로 시작한다', async () => {
  const p = await loadPage({
    'jisu-chief-tts-voice-v1': 'ko-KR-Chirp3-HD-Kore',
    'jisu-chief-tts-tone-v2': 'sexy',
    'jisu-chief-tts-custom-tone-v1': '낮고 나긋한 심야 라디오 톤'
  });
  const w = p.w;
  try {
    assert.equal(p.errors.length, 0, p.errors.join(' | '));
    /* 저장값이 고정값으로 덮어써짐 */
    assert.equal(w.localStorage.getItem('jisu-chief-tts-voice-v3'), 'ko-KR-Chirp3-HD-Sulafat', '음성이 Sulafat 으로 고정되지 않았다');
    assert.equal(w.localStorage.getItem('jisu-chief-tts-tone-v2'), 'sweet', '톤이 sweet 로 고정되지 않았다');
    assert.equal(w.localStorage.getItem('jisu-chief-tts-voice-v1'), null, '예전 음성 저장값이 남아 있다');
    assert.equal(w.localStorage.getItem('jisu-chief-tts-custom-tone-v1'), null, '예전 커스텀 톤이 남아 있다');
    /* 음성 API */
    const voice = w.jisuChiefVoice;
    assert.ok(voice && voice.selected && voice.settings, 'jisuChiefVoice 가 없다');
    assert.equal(voice.selected().name, 'ko-KR-Chirp3-HD-Sulafat', '목소리가 Sulafat 이 아니다');
    assert.equal(voice.selected().tone, 'sweet', '톤이 sweet 가 아니다');
    const st = voice.settings();
    assert.equal(JSON.stringify(st.voices), JSON.stringify(['ko-KR-Chirp3-HD-Sulafat']), '목소리 목록이 하나가 아니다');
    assert.equal(JSON.stringify(st.presets), JSON.stringify(['sweet']), '톤 프리셋이 sweet 하나가 아니다');
    voice.setVoice('ko-KR-Chirp3-HD-Despina');
    assert.equal(voice.selected().name, 'ko-KR-Chirp3-HD-Sulafat', 'setVoice 로 다른 목소리가 적용됐다');
    /* 화면: 고정 라벨만 */
    const box = w.document.getElementById('cbVoiceBox');
    const fixed = w.document.getElementById('cbVoiceFixed');
    assert.ok(box && fixed, '음성 설정 UI 가 없다');
    assert.equal(w.document.getElementById('cbVoiceSelect'), null, '목소리 select 가 남아 있다');
    assert.equal(w.document.querySelectorAll('#cbVoiceBox select').length, 0, '음성 상자에 select 가 남아 있다');
    assert.equal(fixed.textContent, 'Sulafat · 따뜻·감미톤', '고정 라벨 문구가 다르다: ' + fixed.textContent);
    w.document.getElementById('cbVoiceToggle').dispatchEvent(new w.Event('click', { bubbles: true }));
    assert.equal(box.classList.contains('is-on'), true, '음성 설정이 열리지 않는다');
    assert.equal(fixed.textContent, 'Sulafat · 따뜻·감미톤', '음성 설정을 열어도 라벨이 고정이 아니다');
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
