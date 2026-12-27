// 실행: NODE_PATH=node_modules node --test tests/tts-pronunciation-20261227.test.js
// 2026-12-27 수뽕 님 승인 — "기존 비서실장 TTS에 비슷한 게 없으면 normalizeTtsPronunciationV64
//   발음 교정 10줄만 안전하게 추가해 주세요."
//   · 기존 비서실장 TTS 경로(withChiefSpeechPrefix → speakWithAiTts → splitSpeechChunks →
//     fetchGeminiTtsAudio / fetchChirp3Audio / startFallbackSpeech, prefetchChiefSpeech)에는
//     발음 교정이 없음을 확인하고, 원본 jisu-si-v67.js L7753 normalizeTtsPronunciationV64 와 같은
//     규칙의 normalizeTtsPronunciation 을 withChiefSpeechPrefix 안에서 부른다.
//   · 08:00→08시 · 14:30→14시 30분 · 75t→75톤 · 10.5kg→10.5킬로그램 · SOP→에스오피
//   · 안전 경계: URL·경로·비율(1:100)·긴 숫자(12:345)·24시 초과 값(96:60)·일반 문장은 그대로.
// jsdom + 가짜 Firebase + fetch 스텁. 운영 DB·Gemini·Web Push·ntfy 로 나가지 않는다.
const fs = require('fs');
const path = require('path');
const assert = require('assert/strict');
const { test } = require('node:test');
const { JSDOM, VirtualConsole } = require('jsdom');
const { makeFakeFirebase } = require('./integration/fakefb');

const html = fs.readFileSync(path.join(__dirname, '..', 'JISU', 'index.html'), 'utf8');
const sleep = ms => new Promise(r => setTimeout(r, ms));

const opened = [];
function softClose(w) {
  try { w.__jisuClosed = true; } catch (_) { }
  try { (w.__jisuTimers || new Set()).forEach(id => { try { w.clearTimeout(id); w.clearInterval(id); } catch (_) { } }); } catch (_) { }
}
const finish = async () => { opened.forEach(softClose); await sleep(150); opened.forEach(w => { try { w.close(); } catch (_) { } }); await sleep(150); };
if (typeof test.after === 'function') test.after(finish);

/* ── ① 정적 — normalizeTtsPronunciation 위치·규칙·연결 ─────────────────── */
test('① 정적 — normalizeTtsPronunciation 이 withChiefSpeechPrefix 안에서 불리고, speakChiefReply·prefetchChiefSpeech 공용 입구를 지난다', () => {
  const defPos = html.indexOf('function normalizeTtsPronunciation(text) {');
  const usePos = html.indexOf('function withChiefSpeechPrefix(text) {');
  assert.ok(defPos > -1, 'normalizeTtsPronunciation 정의가 없다');
  assert.ok(usePos > defPos, 'normalizeTtsPronunciation 이 withChiefSpeechPrefix 앞에 없다');
  const fnBody = html.slice(defPos, html.indexOf('\n    }', defPos));
  assert.ok(fnBody.length < 2600, 'normalizeTtsPronunciation 이 10줄 유틸 범위를 벗어나 크다: ' + fnBody.length);
  /* 원본 normalizeTtsPronunciationV64 규칙 */
  assert.match(fnBody, /\(\\d\+\):\(\\d\{2\}\)/, 'HH:MM 시간 규칙이 없다');
  assert.match(fnBody, /m === '00' \? h \+ '시' : h \+ '시 ' \+ m \+ '분'/, '시간 → 몇 시 몇 분 규칙이 다르다');
  assert.match(fnBody, /\\s\*t\(\?!\[a-zA-Z\]\)\/g, '\$1톤'/, '숫자 t → 톤 규칙이 없다');
  assert.match(fnBody, /\\s\*kg\(\?!\[a-zA-Z\]\)\/gi, '\$1킬로그램'/, '숫자 kg → 킬로그램 규칙이 없다');
  assert.match(fnBody, /\\bSOP\\b\/g, '에스오피'/, 'SOP → 에스오피 규칙이 없다');
  assert.match(fnBody, /\\s\*포\\b\/g, '\$1포'/, '숫자 포 규칙이 없다');
  assert.match(fnBody, /\\s\*동\\b\/g, '\$1동'/, '숫자 동 규칙이 없다');
  /* 안전 경계 — URL·경로 보호 + 숫자 경계 */
  assert.match(fnBody, /\[a-z\]\[a-z0-9\+\.-\]\*:\\\/\\\//, 'URL 보호 규칙이 없다');
  assert.match(fnBody, /\(\?<!\[\\d:\]\)/, '시간 앞 숫자·콜론 경계가 없다');
  assert.match(fnBody, /\(\?!\\d\)/, '시간 뒤 숫자 경계가 없다');
  /* 호출부 — 비서실장 발음 입구는 withChiefSpeechPrefix 하나 */
  assert.match(html, /const plain = normalizeTtsPronunciation\(String\(text == null \? '' : text\)/, 'withChiefSpeechPrefix 가 normalizeTtsPronunciation 을 부르지 않는다');
  assert.match(html, /const text = withChiefSpeechPrefix\(typeof element === 'string'/, 'speakChiefReply 가 withChiefSpeechPrefix 를 지나지 않는다');
  assert.match(html, /const spoken = withChiefSpeechPrefix\(String\(text == null \? '' : text\)/, 'prefetchChiefSpeech 가 withChiefSpeechPrefix 를 지나지 않는다');
  assert.match(html, /ttsNormalize: normalizeTtsPronunciation,/, 'jisuChiefVoice.ttsNormalize 공개가 없다');
  /* withChiefSpeechPrefix 는 여전히 한 곳(문구 규칙)에서만 정의되고, speakWithAiTts·splitSpeechChunks 는 손대지 않는다 */
  assert.equal(html.split('function normalizeTtsPronunciation(text) {').length - 1, 1, 'normalizeTtsPronunciation 정의가 중복이다');
  assert.match(html, /const chunks = splitSpeechChunks\(text\);/, 'speakWithAiTts 의 분할 경로가 바뀌었다');
});

/* ── ①-2 jsdom 격리 로더 (voice-single-20261201.test.js 와 같은 방식) ─────── */
function ttsHooks(reqs, plays) {
  return {
    fetch(url, init) {
      const u = String(url);
      if (u.indexOf('generativelanguage.googleapis.com') > -1 && u.indexOf(':generateContent') > -1) {
        let body = {};
        try { body = JSON.parse(String((init && init.body) || '{}')); } catch (_) { }
        reqs.push({ url: u, body: body });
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
      w.fetch = (hooks && hooks.fetch) ? hooks.fetch : (() => Promise.resolve({ ok: true, json: () => Promise.resolve({}), text: () => Promise.resolve('') }));
      if (hooks && typeof hooks.setup === 'function') hooks.setup(w);
      w.__jisuClosed = false;
      w.__jisuTimers = new Set();
      const _st = w.setTimeout.bind(w), _si = w.setInterval.bind(w);
      w.setTimeout = (fn, ms, ...a) => { const id = _st(() => { w.__jisuTimers.delete(id); if (!w.__jisuClosed) fn(...a); }, ms); w.__jisuTimers.add(id); return id; };
      w.setInterval = (fn, ms, ...a) => { const id = _si(() => { if (!w.__jisuClosed) fn(...a); }, ms); w.__jisuTimers.add(id); return id; };
      w.localStorage.setItem('jisu-commands-v1', '[]');
      w.localStorage.setItem('jisu-memos-v1', '[]');
      Object.keys(seed || {}).forEach(k => w.localStorage.setItem(k, seed[k]));
    }
  });
  opened.push(dom.window);
  await sleep(1300);
  return { w: dom.window, errors };
}

const ttsText = req => req.body.contents.map(c => (c.parts || []).map(p => p.text || '').join('\n')).join('\n');

/* ── ② 발음 교정 규칙 — 단위 + 경계 안전 ────────────────────────────────── */
test('② 발음 교정 — 08:00→08시 · 14:30→14시 30분 · 75t→75톤 · 10.5kg→10.5킬로그램 · SOP→에스오피 · URL·비율·일반 문장 무훼손', async () => {
  const p = await loadPage({});
  const w = p.w;
  try {
    assert.equal(p.errors.length, 0, p.errors.join(' | '));
    const voice = w.jisuChiefVoice;
    assert.ok(voice && typeof voice.ttsNormalize === 'function', 'jisuChiefVoice.ttsNormalize 가 없다');
    const n = voice.ttsNormalize;
    /* 승인된 5종 */
    assert.equal(n('08:00 회의'), '08시 회의', '08:00 → 08시');
    assert.equal(n('08:00'), '08시', '08:00');
    assert.equal(n('14:30 시작'), '14시 30분 시작', '14:30 → 14시 30분');
    assert.equal(n('오후 3:05'), '오후 3시 05분', '3:05 → 3시 05분');
    assert.equal(n('75t 적재'), '75톤 적재', '75t → 75톤');
    assert.equal(n('18 t 입고'), '18톤 입고', '18 t → 18톤');
    assert.equal(n('10.5kg'), '10.5킬로그램', '10.5kg → 10.5킬로그램');
    assert.equal(n('12 KG 시약'), '12킬로그램 시약', '12 KG → 12킬로그램');
    assert.equal(n('SOP 대로 확인'), '에스오피 대로 확인', 'SOP → 에스오피');
    assert.equal(n('SOP대로'), '에스오피대로', 'SOP 붙임');
    /* 기준과 같은 수량 단위 — 공백 제거만 */
    assert.equal(n('3포'), '3포', '3포');
    assert.equal(n('2동 라인'), '2동 라인', '2동 라인');
    assert.equal(n('10:00~12:00'), '10시~12시', '시간 범위');
    /* 안전 경계 — URL·경로·비율·긴 숫자·24시 초과 */
    assert.equal(n('https://example.com/a/14:30'), 'https://example.com/a/14:30', 'URL 경로의 시간을 건드렸다');
    assert.equal(n('http://127.0.0.1:8080/x'), 'http://127.0.0.1:8080/x', 'URL IP:포트를 건드렸다');
    assert.equal(n('www.a.com/12:00'), 'www.a.com/12:00', 'www 경로를 건드렸다');
    assert.equal(n('127.0.0.1:8080'), '127.0.0.1:8080', 'IP:포트를 건드렸다');
    assert.equal(n('비율 1:100'), '비율 1:100', '비율 1:100 을 건드렸다');
    assert.equal(n('12:345'), '12:345', '긴 숫자 12:345 를 건드렸다');
    assert.equal(n('96:60'), '96:60', '24시를 넘는 값을 건드렸다');
    assert.equal(n('링크 https://example.com/1:00 그리고 14:30 회의'), '링크 https://example.com/1:00 그리고 14시 30분 회의', 'URL 주변 문장의 시간을 못 고쳤다');
    /* 일반 문장·빈 값·공백 정리 */
    const plain = '지수 비서실장입니다. 오늘 출고는 3건이고 입고는 20톤입니다. 남은 작업은 5건이며 이월은 없습니다.';
    assert.equal(n(plain), plain, '일반 문장이 바뀌었다');
    assert.equal(n(''), '', '빈 값');
    assert.equal(n(null), '', 'null');
    assert.equal(n(undefined), '', 'undefined');
    assert.equal(n('오늘   출고   확인'), '오늘 출고 확인', '중복 공백 정리');
    /* 시작 멘트 입구도 같은 교정을 지난다 */
    assert.equal(voice.speechText('오늘 14:30에 75t 입고합니다.'), '지수 비서실장입니다. 오늘 14시 30분에 75톤 입고합니다.', 'speechText 가 발음 교정을 지나지 않는다');
    assert.equal(voice.speechText('08:00에 SOP 확인.'), '지수 비서실장입니다. 08시에 에스오피 확인.', 'speechText 08:00·SOP');
    assert.equal(p.errors.length, 0, p.errors.join(' | '));
  } finally { softClose(w); }
});

/* ── ③ 실제 TTS 요청·사전 준비(prefetch)까지 교정된 대사가 나간다 ──────── */
test('③ 실제 TTS 요청 본문과 prefetchSpeech 가 교정된 대사(14시 30분·75톤·10.5킬로그램·에스오피)를 보낸다', async () => {
  const reqs = [], plays = [];
  const p = await loadPage({ 'jisu-chief-gemini-key': 'TEST_KEY' }, ttsHooks(reqs, plays));
  const w = p.w;
  try {
    assert.equal(p.errors.length, 0, p.errors.join(' | '));
    const voice = w.jisuChiefVoice;
    const said = '지수 비서실장입니다. 오늘 14:30에 75t 입고, 10.5kg 시약, SOP 확인합니다.';
    voice.speak(said);
    await sleep(700);
    assert.equal(reqs.length, 1, 'TTS 요청이 1건이 아니다: ' + reqs.length);
    assert.equal(ttsText(reqs[0]), '지수 비서실장입니다. 오늘 14시 30분에 75톤 입고, 10.5킬로그램 시약, 에스오피 확인합니다.', 'TTS 요청 본문이 교정되지 않았다: ' + ttsText(reqs[0]));
    /* 통화 수신 팝업의 첫 보고 사전 준비(prefetchChiefSpeech)도 같은 규칙 */
    const pre = await voice.prefetchSpeech('08:00에 75t 출고 시작합니다.').promise;
    assert.equal(pre.ok, true, 'prefetchSpeech 실패: ' + JSON.stringify(pre));
    assert.equal(pre.text, '지수 비서실장입니다. 08시에 75톤 출고 시작합니다.', 'prefetchSpeech 대사가 교정되지 않았다: ' + pre.text);
    const last = reqs[reqs.length - 1];
    assert.equal(ttsText(last), pre.text, 'prefetch TTS 요청 본문이 다르다');
    assert.equal(p.errors.length, 0, p.errors.join(' | '));
  } finally { softClose(w); }
});
