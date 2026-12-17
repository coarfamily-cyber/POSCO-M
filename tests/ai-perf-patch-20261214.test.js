// 실행: node --test tests/ai-perf-patch-20261214.test.js
// 2026-12-14 AI 성능 개선 패치 8건(PERF-01~08) 적용 검증 (정적).
const fs = require('fs');
const path = require('path');
const assert = require('assert/strict');
const { test } = require('node:test');
const html = fs.readFileSync(path.join(__dirname, '..', 'JISU', 'index.html'), 'utf8');

test('PERF-01 404 차단·성공 모델 승격·모델 풀 정렬', () => {
  assert.match(html, /var NOT_FOUND_MS = 24 \* 60 \* 60 \* 1000;/);
  assert.match(html, /function mark404\(model\)/);
  assert.match(html, /function markSuccess\(model\)/);
  assert.match(html, /function pickModels\(baseList, maxCount\)/);
  assert.match(html, /isNotFoundErr: isNotFoundErr,\s*\n\s*mark429: mark429,\s*\n\s*mark404: mark404,\s*\n\s*markSuccess: markSuccess,/);
  assert.match(html, /var MODELS_FAST  = \['gemini-2\.5-flash-lite', 'gemini-2\.5-flash'\];/);
  assert.match(html, /var MODELS_SMART = \['gemini-2\.5-flash', 'gemini-2\.5-flash-lite'\];/);
  /* 2026-12-17 추론가속 — Pro 풀도 Flash 1순위, Pro 는 폴백 */
  assert.match(html, /var MODELS_PRO   = \['gemini-2\.5-flash', 'gemini-2\.5-pro'\];/);
  assert.equal(html.indexOf('gemini-3.1-flash'), -1, '미배포 3.1 모델이 남아 있다');
  assert.equal(html.indexOf('gemini-3.5-'), -1, '없는 3.5 모델이 남아 있다');
});

test('PERF-02 OCR QuotaShield 연동·페이로드 1회 직렬화·50초 데드라인·1600/0.82', () => {
  const fnStart = html.indexOf('async function runGeminiExtract');
  const fn = html.slice(fnStart, html.indexOf('window.jisuGeminiReadImage', fnStart));
  assert.match(fn, /shield\.pickModels\(baseModels,3\)/);
  assert.match(fn, /const payloadBody=JSON\.stringify\(/);
  assert.equal((fn.match(/JSON\.stringify/g) || []).length, 1, '루프 내 재직렬화가 남아 있다');
  assert.match(fn, /const deadline=Date\.now\(\)\+50000;/);
  assert.match(fn, /shield\.mark404\(md\)/);
  assert.match(html, /jisuResizeImageFile\(file,1600,0\.82\)/);
});

test('PERF-03 callGemini 모델별 옵션 격리·공유 데드라인·400 폴백', () => {
  const fn = html.slice(html.indexOf('function callGemini('), html.indexOf('/* ══ ③ 실행 계획'));
  assert.match(fn, /var totalDeadline = Date\.now\(\) \+ \(\(route\.tier === 'pro'\) \? 45000 : 25000\);/);
  assert.match(fn, /if\(curModelIdx !== i\)\{ curModelIdx = i; withThinking = true; withSchema = true; \}/);
  assert.match(fn, /shield\.mark404\(model\)/);
  assert.match(fn, /if\(r\.status === 401 \|\| r\.status === 403\)\{/);
  assert.equal(fn.indexOf('r.status === 400 || r.status === 401'), -1, '400 치명 처리가 남아 있다');
});

test('PERF-04 데이터 창고 이중 파싱 제거·3초 TTL 캐시', () => {
  assert.match(html, /const WH_TTL_MS = 3000;/);
  assert.match(html, /const rawCmds = loadJson\('jisu-commands-v1', \[\]\);/);
  assert.equal((html.match(/loadJson\('jisu-commands-v1'/g) || []).length, 2, '창고 밖 1곳 + 창고 1곳이어야 한다');
  assert.match(html, /window\.jisuInvalidateContextWarehouse = invalidateWarehouse;/);
  assert.match(html, /const kstHr = \(new Date\(now \+ 9 \* 3600 \* 1000\)\)\.getUTCHours\(\);/);
});

test('PERF-05 AudioWorklet 2048샘플 버퍼링·Blob URL 해제', () => {
  assert.match(html, /this\._buf=new Int16Array\(2048\)/);
  assert.match(html, /URL\.revokeObjectURL\(url\)/);
  assert.match(html, /var silent = S\.inCtx\.createGain\(\);/);
});

test('PERF-06 광역 옵저버 축소·백그라운드 폴링 제거', () => {
  assert.match(html, /var OVERLAY_IDS = \['calModal','perfModal','loginModal','jisuAdmLogin','detailModal','jisuNote'\];/);
  assert.equal(html.indexOf('setInterval(watchCmdList, 4000)'), -1, '4초 폴링이 남아 있다');
  assert.match(html, /\}, 10000\);   \/\* 놓친 변화를 위한 저빈도 안전망 \*\//);
});

test('PERF-07 TTS 미존재 모델 제거·LRU 캐시·429 기록', () => {
  assert.match(html, /const GEMINI_TTS_MODELS = \['gemini-2\.5-flash-preview-tts'\];/);
  assert.equal(html.indexOf('gemini-3.8-flash'), -1, '미존재 TTS 모델이 남아 있다');
  assert.match(html, /const ttsAudioCache = new Map\(\);/);
  assert.match(html, /const cachedBlob = getTtsCache\(cacheKey\);/);
  assert.match(html, /setTtsCache\(cacheKey, audioBlob\);/);
});

test('PERF-08 단순 조회 컨텍스트 경량화', () => {
  assert.match(html, /var ctxScope = \(route\.tier === 'debate'\) \? 'debate' : 'chief';/);
  assert.match(html, /window\.jisuBuildContextPrompt\(ctxScope\)/);
});
