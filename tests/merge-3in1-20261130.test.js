// 실행: NODE_PATH=<jsdom 설치 경로> node --test tests/merge-3in1-20261130.test.js
// 2026-11-30 3종 병합 회귀 — ①Chirp 3 HD 음성 ②Smart Context ③4K UHD 지도/스타일
//   · zip 으로 받은 세 기능을 aaf1b27(2안 유리 기둥) 위에 '선별 병합'했을 때만 통과해야 한다.
//   · Chirp 3 HD: Google Cloud TTS(v1/text:synthesize · MP3 · SSML 없음) + 키 없으면 브라우저 음성 폴백.
//   · Smart Context: 질문 키워드로 필요한 구역·기간만 싣고 나머지는 1줄 요약. 기존 규칙(동파·배관 금지 등)은 그대로.
//   · 4K UHD: 3840 폭 지도 3장 + #jisu-4k-uhd-css(2400/3200px) + DPR 상한 3 + 캐시 버스팅.
// 읽기 전용. 운영 DB·푸시 서버로 나가지 않는다.
const fs = require('fs');
const path = require('path');
const assert = require('assert/strict');
const { test } = require('node:test');
const { JSDOM, VirtualConsole } = require('jsdom');
const { makeFakeFirebase } = require('./integration/fakefb');

const FILE = process.argv[2] && !process.argv[2].endsWith('.test.js') ? process.argv[2] : path.join(__dirname, '..', 'JISU', 'index.html');
const html = fs.readFileSync(FILE, 'utf8');
const ASSETS = path.join(__dirname, '..', 'JISU', 'assets');
const sleep = ms => new Promise(r => setTimeout(r, ms));

/* 이미지 파일에서 가로·세로 픽셀만 읽는다 (외부 라이브러리 없이 JPEG·WebP 헤더만 파싱) */
function jpegSize(buf) {
  let i = 2;
  while (i < buf.length) {
    if (buf[i] !== 0xFF) { i++; continue; }
    const m = buf[i + 1];
    if (m === 0xD8 || m === 0xD9 || (m >= 0xD0 && m <= 0xD7)) { i += 2; continue; }
    const len = buf.readUInt16BE(i + 2);
    if (m >= 0xC0 && m <= 0xCF && m !== 0xC4 && m !== 0xC8 && m !== 0xCC) {
      return { h: buf.readUInt16BE(i + 5), w: buf.readUInt16BE(i + 7) };
    }
    i += 2 + len;
  }
  return null;
}
/* WebP: RIFF....WEBP + (VP8X 확장폭/높이 또는 VP8/VP8L 프레임 머리) — 2026-11-30 4차 지도 3종이 webp */
function webpSize(buf) {
  if (buf.length < 30 || buf.toString('ascii', 0, 4) !== 'RIFF' || buf.toString('ascii', 8, 12) !== 'WEBP') return null;
  const kind = buf.toString('ascii', 12, 16);
  if (kind === 'VP8X') {
    return { w: 1 + buf.readUIntLE(24, 3), h: 1 + buf.readUIntLE(27, 3) };
  }
  if (kind === 'VP8 ') {
    return { w: buf.readUInt16LE(26) & 0x3FFF, h: buf.readUInt16LE(28) & 0x3FFF };
  }
  if (kind === 'VP8L') {
    const b = buf.readUInt32LE(21);
    return { w: (b & 0x3FFF) + 1, h: ((b >> 14) & 0x3FFF) + 1 };
  }
  return null;
}
function imageSize(p) {
  const buf = fs.readFileSync(p);
  return /\.[Ww][Ee][Bb][Pp]$/.test(p) ? webpSize(buf) : jpegSize(buf);
}

const opened = [];
function softClose(w) {
  try { w.__jisuClosed = true; } catch (_) { }
  try { (w.__jisuTimers || new Set()).forEach(id => { try { w.clearTimeout(id); w.clearInterval(id); } catch (_) { } }); } catch (_) { }
}
const finish = async () => { opened.forEach(softClose); await sleep(150); opened.forEach(w => { try { w.close(); } catch (_) { } }); await sleep(150); };
if (typeof test.after === 'function') test.after(finish);

/* ── ① Chirp 3 HD (정적) ───────────────────────────────────────────────────── */
test('Chirp 3 HD — 단일 목소리(Despina · 매끄러운톤) UI·Google Cloud TTS 요청·브라우저 음성 폴백이 함께 들어왔다', () => {
  /* 2026-12-01 수뽕 님 지시: 목소리는 'Despina · 매끄러운톤' 하나로 고정 — 다른 목소리·톤 선택지는 없다 */
  assert.match(html, /id="cbVoiceToggle"[^>]*>음성 설정</, '"음성 설정" 버튼이 없다');
  assert.match(html, /<div class="cb-voicebox" id="cbVoiceBox">/, '음성 설정 상자(cbVoiceBox)가 없다');
  assert.match(html, /\.cb-voicebox\.is-on\{display:flex;\}|#chiefBubble \.cb-voicebox\.is-on\{display:flex;\}/, '음성 상자 열림 규칙이 없다');
  assert.match(html, /id="cbVoiceFixed"[^>]*>Despina · 매끄러운톤</, '고정 목소리 라벨(Despina · 매끄러운톤)이 없다');
  assert.match(html, /id="cbVoiceTest">미리듣기</, '미리듣기 버튼이 없다');
  assert.match(html, /id="cbTtsKeyInput"[^>]*placeholder="별도 TTS 키/, '별도 TTS 키 입력칸이 없다');
  /* 요청: Cloud TTS v1 text:synthesize · MP3 · SSML/speakingRate 없음 */
  assert.match(html, /https:\/\/texttospeech\.googleapis\.com\/v1\/text:synthesize\?key=/, 'Cloud TTS 엔드포인트가 없다');
  assert.match(html, /audioConfig: \{ audioEncoding: 'MP3' \}/, 'MP3 출력 설정이 없다');
  assert.match(html, /input: \{ text: textChunk \}/, '순수 text 입력(SSML 아님)이 아니다');
  assert.ok(!/speakingRate\s*:/.test(html), 'Chirp 3 HD 에 없는 speakingRate 를 보낸다');
  assert.ok(!/pitch\s*:/.test(html.slice(html.indexOf('async function fetchChirp3Audio'), html.indexOf('function playAudioUrl'))), 'Chirp 3 HD 요청에 pitch 를 넣었다');
  assert.ok(html.indexOf('<speak>') === -1, 'SSML 을 보낸다');
  /* 폴백: 키가 없거나 실패하면 브라우저 음성 */
  assert.match(html, /function startFallbackSpeech\(/, '브라우저 음성 폴백이 없다');
  assert.match(html, /API 키가 없어 브라우저 기본 음성으로 재생합니다\./, '키 없음 안내 문구가 없다');
  assert.match(html, /function splitChunks\(text, maxLen\)/, '문장 나누기(splitChunks)가 없다');
  assert.match(html, /function stopAllSpeech\(/, '재생 중지(stopAllSpeech)가 없다');
  /* 저장소 키 · 외부 노출 */
  assert.match(html, /const TTS_KEY_STORE = 'jisu-chief-tts-key-v1';/, 'TTS 키 저장소 이름이 없다');
  assert.match(html, /const TTS_VOICE_STORE = 'jisu-chief-tts-voice-v3';/, '음성 저장소 이름이 없다');
  assert.match(html, /setVoice: setChirpVoice,/, 'jisuChiefVoice.setVoice 가 없다');
});

/* ── ② Smart Context (정적) ────────────────────────────────────────────────── */
test('Smart Context — 질문별 선별 함수·전체 스냅샷·기존 규칙 유지가 모두 있다', () => {
  assert.match(html, /var lastCtxStats = \{ mode:'full'/, 'lastCtxStats 초기값이 없다');
  assert.match(html, /function selectSmartContext\(query, s, hist\)\{/, 'selectSmartContext 가 없다');
  assert.match(html, /function snapshotBriefFull\(s\)\{/, 'snapshotBriefFull 이 없다');
  assert.match(html, /function snapshotBrief\(s, query, hist\)\{/, 'snapshotBrief(s, query, hist) 시그니처가 아니다');
  /* 선별 규칙: 구역·기간 키워드 */
  ['wantWork', 'wantInbound', 'wantMemos', 'wantNotices', 'wantEnv', 'wantPlans', 'wantHistory', 'matchedZones'].forEach(k => {
    assert.ok(html.indexOf(k) > -1, k + ' 판별이 없다');
  });
  /* 항상 1줄 전체 요약은 유지 */
  assert.match(html, /'■ 전체 한눈에: 작업 ' \+ s\.work\.total/, '스마트 모드의 1줄 전체 요약이 없다');
  /* systemPrompt 가 질문·대화를 넘겨받아 선별 스냅샷을 쓴다 */
  assert.match(html, /function systemPrompt\(snap, query, hist\)\{/, 'systemPrompt 가 질문을 받지 않는다');
  assert.match(html, /snapshotBrief\(snap, query, hist\)/, 'systemPrompt 가 선별 스냅샷을 쓰지 않는다');
  assert.match(html, /systemPrompt\(snap, text, msgsIn\)/, 'AI 호출이 질문·대화를 넘기지 않는다');
  /* 기존 규칙 보존 */
  assert.ok(html.indexOf('동파·배관 어는 얘기 등 설비 동결 관련 안내는 하지 말 것') > -1, '동파·배관 금지 규칙이 사라졌다');
  assert.ok(html.indexOf('파렛트는 288 EA = 1대') > -1, '파렛트 규칙이 사라졌다');
  assert.ok(html.indexOf('[적용 확인]') > -1, '[적용 확인] 규칙이 사라졌다');
  assert.match(html, /selectSmartContext:selectSmartContext, snapshotBrief:snapshotBrief,/, '테스트용 노출이 없다');
});

/* ── ③ 4K UHD 지도·스타일 ──────────────────────────────────────────────────── */
test('지도 3종(맑음·비·눈) — 새 공장 사진 2048×1143 + 전용 CSS + DPR 상한 3 + 캐시 버스팅', () => {
  /* 2026-12-06: 수뽕 님 새 공장 사진(2048×1143) 원본 해상도 그대로 3종(맑음·비·눈) 교체.
     (2026-11-30 의 3840 은 같은 그림을 업스케일한 4K 판이었다 — 원본 해상도로 되돌린다.) */
  ['plant-map.webp', 'plant-map-rain.webp', 'plant-map-snow.webp'].forEach(f => {
    const p = path.join(ASSETS, f);
    assert.ok(fs.existsSync(p), f + ' 가 없다');
    const size = imageSize(p);
    assert.ok(size && size.w === 2048, f + ' 가 2048 폭이 아니다: ' + JSON.stringify(size));
    assert.ok(size.h === 1143, f + ' 세로가 1143 이 아니다: ' + JSON.stringify(size));
  });
  /* webp 실제 픽셀: 맑음·비·눈 모두 2048×1143 (같은 프레임 — 구역 좌표 이동 0) */
  assert.deepEqual(imageSize(path.join(ASSETS, 'plant-map.webp')), { w: 2048, h: 1143 }, '맑은 지도가 2048×1143 이 아니다');
  assert.deepEqual(imageSize(path.join(ASSETS, 'plant-map-rain.webp')), { w: 2048, h: 1143 }, '비 지도가 2048×1143 이 아니다');
  assert.deepEqual(imageSize(path.join(ASSETS, 'plant-map-snow.webp')), { w: 2048, h: 1143 }, '눈 지도가 2048×1143 이 아니다');
  assert.match(html, /<style id="jisu-4k-uhd-css">/, '4K 전용 CSS 블록이 없다');
  assert.match(html, /@media \(min-width: 2400px\)/, '2400px 이상 최적화 규칙이 없다');
  assert.match(html, /@media \(min-width: 3200px\)/, '3200px 이상 규칙이 없다');
  assert.match(html, /#mapStage > img\.map-bg \{/, '지도 배경 이미지 규칙이 없다');
  assert.match(html, /DPR=Math\.min\(3, window\.devicePixelRatio\|\|1\);/, 'DPR 상한이 3이 아니다');
  const build = (html.match(/<meta name="jisu-build" content="(\d{12})">/) || [])[1];
  assert.ok(build, 'jisu-build 메타가 없다');
  assert.ok(html.includes('src="./assets/plant-map-hextech.webp?v=' + build + '"'), '지도 1안(기본) 캐시 버스팅이 빌드와 다르다: ' + build);
  assert.ok(html.includes("clear:'./assets/plant-map.webp?v=" + build + "'") &&
            html.includes("rain:'./assets/plant-map-rain.webp?v=" + build + "'") &&
            html.includes("snow:'./assets/plant-map-snow.webp?v=" + build + "'"),
    '날씨별 지도 3장의 캐시 버스팅이 빌드와 다르다');
});

/* ── 실제 렌더 경로 (jsdom 1회 로드) ───────────────────────────────────────── */
async function loadPage(commands) {
  const errors = [];
  const vc = new VirtualConsole();
  const envOnly = m => /Not implemented: HTMLCanvasElement\.prototype\.getContext|Not implemented: HTMLMediaElement\.prototype|Could not parse CSS/.test(m);
  vc.on('jsdomError', e => { const m = String(e.message || e); if (!envOnly(m)) errors.push('jsdom: ' + m.slice(0, 200)); });
  vc.on('error', (...a) => errors.push('error: ' + a.map(String).join(' ').slice(0, 200)));
  const fidb = require('fake-indexeddb');
  const fake = makeFakeFirebase();
  const dom = new JSDOM(html, {
    url: 'https://jisu.test/POSCO-M/JISU/index.html',
    runScripts: 'dangerously', pretendToBeVisual: true, virtualConsole: vc,
    beforeParse(w) {
      w.firebase = fake.firebase;
      w.indexedDB = fidb.indexedDB;
      ['IDBKeyRange', 'IDBObjectStore', 'IDBIndex', 'IDBCursor', 'IDBCursorWithValue', 'IDBDatabase', 'IDBTransaction', 'IDBRequest', 'IDBOpenDBRequest', 'IDBFactory', 'IDBVersionChangeEvent'].forEach(n => { if (fidb[n]) w[n] = fidb[n]; });
      w.alert = () => { }; w.confirm = () => true;
      w.matchMedia = w.matchMedia || (() => ({ matches: false, addListener() { }, removeListener() { }, addEventListener() { }, removeEventListener() { } }));
      w.ResizeObserver = w.ResizeObserver || class { observe() { } unobserve() { } disconnect() { } };
      w.IntersectionObserver = w.IntersectionObserver || class { observe() { } unobserve() { } disconnect() { } };
      w.scrollTo = () => { };
      w.fetch = () => Promise.resolve({ ok: true, json: () => Promise.resolve({}), text: () => Promise.resolve('') });
      w.__jisuClosed = false;
      w.__jisuTimers = new Set();
      const _st = w.setTimeout.bind(w), _si = w.setInterval.bind(w);
      w.setTimeout = (fn, ms, ...a) => { const id = _st(() => { w.__jisuTimers.delete(id); if (!w.__jisuClosed) fn(...a); }, ms); w.__jisuTimers.add(id); return id; };
      w.setInterval = (fn, ms, ...a) => { const id = _si(() => { if (!w.__jisuClosed) fn(...a); }, ms); w.__jisuTimers.add(id); return id; };
      w.localStorage.setItem('jisu-commands-v1', JSON.stringify(commands));
      w.localStorage.setItem('jisu-memos-v1', '[]');
    }
  });
  opened.push(dom.window);
  await sleep(1300);
  return { w: dom.window, errors };
}

test('Smart Context — 실제 집계로 질문별 선별·압축되고 통계가 남는다', async () => {
  const today = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Seoul', year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date());
  const md = today.slice(5, 7) + '. ' + today.slice(8, 10) + '.';
  const cmds = [
    { id: 'sc1', target: 'outbound', kind: 'instruction', text: '출고 L1 파렛트 3대', at: md + ' 08:00', day: today },
    { id: 'sc2', target: 'outbound', kind: 'instruction', text: '출고 CP3K 2대', at: md + ' 08:00', day: today, completed: true, completedAt: md + ' 20:00' },
    { id: 'sc3', target: 'inbound', kind: 'instruction', text: '입고 HH 24 TON', at: md + ' 08:00', day: today },
    { id: 'sc4', target: 'production-a', kind: 'instruction', text: '생산A 작업', at: md + ' 08:00', day: today },
    { id: 'sc5', target: 'environment', kind: 'instruction', text: '환경 1호기 정비', at: md + ' 08:00', day: today }
  ];
  const p = await loadPage(cmds);
  const w = p.w;
  try {
    assert.equal(p.errors.length, 0, p.errors.join(' | '));
    const t = w.jisuChiefTest;
    assert.ok(t && typeof t.selectSmartContext === 'function', 'jisuChiefTest.selectSmartContext 가 없다');
    const s = w.buildChiefContextSnapshot();
    assert.ok(s && s.work && s.work.zones, '집계 스냅샷을 만들지 못했다');

    /* 전체/브리핑 질문 → full */
    assert.equal(t.selectSmartContext('전체 브리핑 해줘', s, []).mode, 'full', '전체 질문이 full 모드가 아니다');
    assert.equal(t.selectSmartContext('', s, []).mode, 'full', '빈 질문이 full 모드가 아니다');
    /* 구역·기간 질문 → smart + 해당 섹션 */
    const outQ = t.selectSmartContext('출고 구역 남은 작업 몇 건이야?', s, []);
    assert.equal(outQ.mode, 'smart', '출고 질문이 smart 모드가 아니다');
    assert.ok(outQ.sections.indexOf('work') > -1, '작업 섹션이 빠졌다');
    assert.ok(outQ.zones.indexOf('출고') > -1, '출고 구역이 선별되지 않았다: ' + JSON.stringify(outQ.zones));
    const inQ = t.selectSmartContext('이번 달 입고 중량 얼마야?', s, []);
    assert.ok(inQ.sections.indexOf('inbound') > -1 && inQ.sections.indexOf('history') > -1, '입고·실적 섹션이 빠졌다');
    assert.equal(inQ.sections.indexOf('env'), -1, '묻지 않은 환경 섹션까지 실었다');
    /* 짧은 후속 질문은 직전 대화로 맥락을 잇는다 */
    const follow = t.selectSmartContext('그거 더 자세히', s, [{ r: 'u', t: '포장 구역 남은 작업?' }, { r: 'm', t: '포장 2건 남았습니다.' }]);
    assert.equal(follow.mode, 'smart', '후속 질문이 smart 가 아니다');
    assert.ok(follow.zones.length > 0 || follow.sections.indexOf('work') > -1, '후속 질문 맥락이 반영되지 않았다');

    /* 압축: 전문(full)보다 짧고, 1줄 전체 요약은 남는다 */
    const full = t.snapshotBrief(s, null);
    const smart = t.snapshotBrief(s, '이번 달 입고 중량 얼마야?');
    assert.ok(full.length > smart.length, '선별본이 전문보다 짧지 않다 ' + smart.length + ' / ' + full.length);
    assert.match(smart, /■ 전체 한눈에: 작업 \d+/, '선별본에 1줄 전체 요약이 없다');
    const stats = t.lastContextStats();
    assert.equal(stats.mode, 'smart', '통계 모드가 smart 가 아니다');
    assert.ok(stats.savedPct > 0, '압축률이 0 이다');
    assert.equal(stats.fullChars, full.length, 'fullChars 가 전문 길이와 다르다');
    assert.equal(stats.sentChars, smart.length, 'sentChars 가 보낸 길이와 다르다');
  } finally { softClose(w); }
});

test('Chirp 3 HD — 단일 목소리 설정 UI 가 열리고, 예전 저장값이 있어도 Despina·매끄러운톤만 쓴다', async () => {
  const p = await loadPage([]);
  const w = p.w;
  try {
    assert.equal(p.errors.length, 0, p.errors.join(' | '));
    const box = w.document.getElementById('cbVoiceBox');
    const toggle = w.document.getElementById('cbVoiceToggle');
    const fixed = w.document.getElementById('cbVoiceFixed');
    assert.ok(box && toggle && fixed, '음성 설정 UI 가 없다');
    assert.equal(w.document.getElementById('cbVoiceSelect'), null, '목소리 선택 select 가 남아 있다');
    assert.equal(box.classList.contains('is-on'), false, '음성 설정이 처음부터 열려 있다');
    toggle.dispatchEvent(new w.Event('click', { bubbles: true }));
    assert.equal(box.classList.contains('is-on'), true, '"음성 설정" 을 눌러도 열리지 않는다');
    assert.equal(fixed.textContent, 'Despina · 매끄러운톤', '고정 목소리 라벨이 다르다: ' + fixed.textContent);
    const voice = w.jisuChiefVoice;
    assert.ok(voice && voice.selected, 'jisuChiefVoice 가 없다');
    assert.equal(voice.selected().engine, 'gemini-tts', '엔진 표기가 Gemini TTS 가 아니다');
    assert.equal(voice.selected().name, 'ko-KR-Chirp3-HD-Despina', '목소리가 Despina 이 아니다');
    assert.equal(voice.selected().tone, 'smooth', '톤이 smooth 가 아니다');
    /* 예전 기기 값(Kore)이 남아 있어도 무시하고 고정값으로 덮어쓴다 */
    w.localStorage.setItem('jisu-chief-tts-voice-v1', 'ko-KR-Chirp3-HD-Kore');
    voice.setVoice('ko-KR-Chirp3-HD-Kore');
    assert.equal(voice.selected().name, 'ko-KR-Chirp3-HD-Despina', '다른 목소리가 적용됐다');
    assert.equal(w.localStorage.getItem('jisu-chief-tts-voice-v3'), 'ko-KR-Chirp3-HD-Despina', '고정 음성이 저장되지 않는다');
    assert.equal(w.localStorage.getItem('jisu-chief-tts-tone-v2'), 'smooth', '고정 톤이 저장되지 않는다');
    /* 키가 없을 때: 재생을 시도해도 예외 없이 폴백 안내만 (jsdom 은 소리 없음) */
    assert.doesNotThrow(() => voice.setKey(''), 'setKey 가 예외를 던진다');
    assert.equal(p.errors.length, 0, p.errors.join(' | '));
  } finally { softClose(w); }
});
