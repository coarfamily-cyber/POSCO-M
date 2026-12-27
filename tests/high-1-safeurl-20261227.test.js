// 실행: NODE_PATH=node_modules node --test tests/high-1-safeurl-20261227.test.js
// 2026-12-27 수뽕 님 승인 — "TTS 작업 끝나면 High-1(WebGPU→WASM 폴백·타임아웃·Abort·temperature 분기)과
//   safeUrl/safeAttr만 반영·검증 후 배포해 주세요."
//   · 첨부 jisu-high-patch-kit 안 jisu-high-patches.js 에서 승인된 2개만 JISU/index.html 에 이식됐는지 검증.
//     ① High-1 — ensureLocalLlm() WebGPU(q4f16) 실패 → fallbackUsed=true + WASM(q4) 자동 폴백,
//        tryBrowserLocalLlm(systemText, userText, maxNewTokens, opts) — 기존 3인자 호환,
//        mode structured/numeric/json → {do_sample:false, temperature:0.0} · 그 외 → {do_sample:true, temperature:0.12},
//        timeoutMs 기본 12000 · AbortSignal 중단 시 null · 타이머 정리
//     ② High-3 일부 — safeUrl(raw, opts) · safeAttr(v) → window.jisuSafeHtml 로 노출, 기존 escHtml 3곳 불변
//   · 하지 않은 것: High-2 CleanupGuard 없음 · 스트리밍 onToken 없음.
// 순수 단위 테스트 — index.html 의 해당 스크립트 구간을 그대로 추출해 가짜 navigator/localStorage 에서 실행한다.
// 네트워크·운영 DB·Web Push·ntfy 로 나가지 않는다.
const fs = require('fs');
const path = require('path');
const assert = require('assert/strict');
const { test } = require('node:test');

const html = fs.readFileSync(path.join(__dirname, '..', 'JISU', 'index.html'), 'utf8');

/* ── ① High-1 코드 추출 (jisu-quota-shield-js 안 온디바이스 AI 레이어 B) ───────── */
const LLM_START = '    /* ── 자체 온디바이스 AI 레이어 B:';
const LLM_END = '    async function callSelfHostedAI(systemText, userText, maxTokens){';
const llmS = html.indexOf(LLM_START);
const llmE = html.indexOf(LLM_END);
const IMPORT_CALL = "await import('https://cdn.jsdelivr.net/npm/@huggingface/transformers@3.5.1')";
const llmOriginal = (llmS > -1 && llmE > llmS) ? html.slice(llmS, llmE) : '';
const llmSrc = llmOriginal.replace(IMPORT_CALL, 'await __qaImport()');

/* ── ② safeUrl / safeAttr 코드 추출 ──────────────────────────────────────────── */
const SAFE_START = '    /* 2026-12-27 High-3 일부 — safeUrl / safeAttr 유틸';
const SAFE_END = '    window.jisuQuotaShield = {';
const safeS = html.indexOf(SAFE_START);
const safeE = html.indexOf(SAFE_END, safeS);
const safeSrc = (safeS > -1 && safeE > safeS) ? html.slice(safeS, safeE) : '';

function bootSafe() {
  const win = {};
  new Function('window', safeSrc + '\n;return window.jisuSafeHtml;')(win);
  return win;
}

function bootLlm({ gpu, pipeline } = {}) {
  const timers = new Set();
  const _setTimeout = (fn, ms) => { const id = setTimeout(fn, ms); timers.add(id); return id; };
  const _clearTimeout = (id) => { timers.delete(id); clearTimeout(id); };
  const store = { 'jisu-local-llm-on-v1': '1' };
  const localStorage = {
    getItem: k => (Object.prototype.hasOwnProperty.call(store, k) ? store[k] : null),
    setItem: (k, v) => { store[k] = String(v); }
  };
  const nav = gpu ? { gpu } : {};
  const __qaImport = () => Promise.resolve({ pipeline });
  const factory = new Function(
    'navigator', 'localStorage', 'setTimeout', 'clearTimeout', '__qaImport',
    'var LLM_OPT_KEY = "jisu-local-llm-on-v1";\n' + llmSrc +
    '\n;return { ensureLocalLlm: ensureLocalLlm, tryBrowserLocalLlm: tryBrowserLocalLlm,' +
    ' localLlmState: localLlmState, localLlmDecodeProfile: localLlmDecodeProfile,' +
    ' setLocalLlmEnabled: setLocalLlmEnabled };'
  );
  return { api: factory(nav, localStorage, _setTimeout, _clearTimeout, __qaImport), timers, store };
}

const sleep = ms => new Promise(r => setTimeout(r, ms));
const makePipe = (captured, reply) => async (msgs, opts) => {
  if (captured) captured.push({ msgs, opts });
  return typeof reply === 'function' ? reply(msgs, opts) : reply;
};

/* ═══════════════════════ 정적 검사 ═══════════════════════ */
test('① 정적 — 승인된 2개만 이식(High-1 · safeUrl/safeAttr), High-2 CleanupGuard 없음, 기존 escHtml 3곳 불변', () => {
  assert.ok(llmOriginal.length > 1000, '온디바이스 LLM 레이어 B 구간을 찾지 못했다');
  assert.ok(llmOriginal.indexOf(IMPORT_CALL) > -1, 'transformers 동적 import 가 그대로가 아니다');
  assert.equal(html.split('async function ensureLocalLlm(){').length - 1, 1, 'ensureLocalLlm 정의가 1개가 아니다');
  assert.equal(html.split('async function tryBrowserLocalLlm(systemText, userText, maxNewTokens, opts){').length - 1, 1, 'tryBrowserLocalLlm 4인자 시그니처가 없다');
  /* High-1 요소 */
  assert.match(llmOriginal, /dtype: 'q4f16',\s*\n\s*device: 'webgpu'/, 'WebGPU q4f16 로드 블록이 없다');
  assert.match(llmOriginal, /localLlmState\.fallbackUsed = true;/, 'fallbackUsed=true 기록이 없다');
  assert.match(llmOriginal, /dtype: 'q4',\s*\n\s*device: 'wasm'/, 'WASM q4 폴백 로드가 없다');
  assert.match(llmOriginal, /mode === 'structured' \|\| mode === 'numeric' \|\| mode === 'json'/, 'mode 3종 분기가 없다');
  assert.match(llmOriginal, /do_sample: false, temperature: 0\.0/, '구조화 모드 temperature 0.0 / do_sample false 가 없다');
  assert.match(llmOriginal, /return \{ do_sample: true, temperature: 0\.12 \}/, '기본 temperature 0.12 / do_sample true 가 없다');
  assert.match(llmOriginal, /> 0 \? Number\(opts\.timeoutMs\) : 12000;/, 'timeoutMs 기본 12000 이 없다');
  assert.match(llmOriginal, /Promise\.race\(\[runPromise, timerPromise, abortPromise\]\)/, 'Promise.race 타임아웃·중단 경합이 없다');
  assert.match(llmOriginal, /clearTimeout\(timerId\)/, 'clearTimeout 정리가 없다');
  assert.match(llmOriginal, /signal\.addEventListener\('abort'/, 'AbortSignal 리스너가 없다');
  assert.match(llmOriginal, /signal\.removeEventListener\('abort'/, 'AbortSignal 리스너 해제가 없다');
  assert.match(llmOriginal, /var localLlmState = \{ status:'idle', progress:0, model:'onnx-community\/Qwen2\.5-0\.5B-Instruct', device:'auto'/, 'localLlmState 계약(status·progress·model·device)이 바뀌었다');
  /* 하지 않은 것 */
  assert.equal(html.indexOf('createCleanupGuard'), -1, 'High-2 CleanupGuard 가 들어가면 안 된다');
  assert.equal(html.indexOf('trackInterval'), -1, 'High-2 trackInterval 이 들어가면 안 된다');
  assert.equal(llmOriginal.indexOf('onToken'), -1, '승인 범위 밖 스트리밍 onToken 이 들어갔다');
  /* safeUrl/safeAttr */
  assert.ok(safeSrc.length > 200, 'safeUrl/safeAttr 구간을 찾지 못했다');
  assert.equal(html.split('function safeUrl(raw, opts){').length - 1, 1, 'safeUrl 정의가 1개가 아니다');
  assert.equal(html.split('function safeAttr(v){').length - 1, 1, 'safeAttr 정의가 1개가 아니다');
  assert.match(safeSrc, /window\.jisuSafeHtml = \{ safeUrl: safeUrl, safeAttr: safeAttr \}/, 'window.jisuSafeHtml 노출이 없다');
  /* 기존 escHtml 3곳은 그대로 */
  assert.equal((html.match(/function escHtml\s*\(/g) || []).length, 3, '기존 escHtml 3곳 외에 추가/삭제됐다');
  assert.ok(html.includes(`  function escHtml(s) {\n    return String(s == null ? "" : s).replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", "\\"": "&quot;", "'": "&#39;" }[c]));\n  }`), '인바운드 escHtml 이 바뀌었다');
});

/* ═══════════════════════ High-1 ═══════════════════════ */
test('② ensureLocalLlm — WebGPU(q4f16) 실패 → fallbackUsed=true · device=wasm · status=ready 로 자동 폴백', async () => {
  const calls = [];
  const pipeline = async (task, model, cfg) => {
    calls.push({ task, model, cfg });
    if (cfg.device === 'webgpu') throw new Error('GPU device lost');
    return makePipe(null, [{ generated_text: '폴백 정상' }]);
  };
  const { api } = bootLlm({ gpu: {}, pipeline });
  assert.equal(api.localLlmState.status, 'idle');
  assert.equal(api.localLlmState.fallbackUsed, false);
  const pipe = await api.ensureLocalLlm();
  assert.equal(typeof pipe, 'function', '폴백 파이프가 반환되지 않았다');
  assert.equal(calls.length, 2, 'WebGPU 시도 후 WASM 재시도가 아니다: ' + calls.length);
  assert.deepEqual(calls.map(c => c.cfg.device), ['webgpu', 'wasm']);
  assert.deepEqual(calls.map(c => c.cfg.dtype), ['q4f16', 'q4']);
  assert.equal(calls[0].task, 'text-generation');
  assert.equal(calls[0].model, 'onnx-community/Qwen2.5-0.5B-Instruct');
  assert.equal(typeof calls[0].cfg.progress_callback, 'function');
  const st = api.localLlmState;
  assert.equal(st.status, 'ready');
  assert.equal(st.device, 'wasm');
  assert.equal(st.fallbackUsed, true);
  assert.equal(st.progress, 100);
  assert.match(String(st.error), /^webgpu-fallback:?\s*GPU device lost/, '폴백 사유가 기록되지 않았다');
  /* 폴백 파이프로 실제 생성까지 이어진다 */
  const out = await api.tryBrowserLocalLlm('sys', 'usr', 64);
  assert.equal(out, '폴백 정상');
});

test('②-2 ensureLocalLlm — WebGPU 성공이면 폴백 없음 · GPU 없으면 처음부터 WASM · 둘 다 실패하면 error', async () => {
  /* WebGPU 성공 */
  const okCalls = [];
  const okPipe = makePipe(null, [{ generated_text: 'gpu 응답' }]);
  const a = bootLlm({ gpu: {}, pipeline: async (t, m, cfg) => { okCalls.push(cfg); return okPipe; } });
  await a.api.ensureLocalLlm();
  assert.equal(okCalls.length, 1);
  assert.equal(okCalls[0].device, 'webgpu');
  assert.equal(okCalls[0].dtype, 'q4f16');
  assert.equal(a.api.localLlmState.device, 'webgpu');
  assert.equal(a.api.localLlmState.fallbackUsed, false);
  assert.equal(a.api.localLlmState.status, 'ready');

  /* GPU 없음 → 바로 WASM(q4), 폴백 아님 */
  const noGpuCalls = [];
  const b = bootLlm({ pipeline: async (t, m, cfg) => { noGpuCalls.push(cfg); return makePipe(null, [{ generated_text: 'wasm 응답' }]); } });
  await b.api.ensureLocalLlm();
  assert.equal(noGpuCalls.length, 1);
  assert.equal(noGpuCalls[0].device, 'wasm');
  assert.equal(noGpuCalls[0].dtype, 'q4');
  assert.equal(b.api.localLlmState.fallbackUsed, false);
  assert.equal(b.api.localLlmState.device, 'wasm');
  assert.equal(b.api.localLlmState.status, 'ready');

  /* 둘 다 실패 → error, null */
  const c = bootLlm({ gpu: {}, pipeline: async () => { throw new Error('network down'); } });
  const p = await c.api.ensureLocalLlm();
  assert.equal(p, null);
  assert.equal(c.api.localLlmState.status, 'error');
  assert.equal(c.api.localLlmState.fallbackUsed, true);
  assert.match(String(c.api.localLlmState.error), /network down/);
});

test('③ tryBrowserLocalLlm — temperature/do_sample 분기: structured·numeric·json → 0.0/false, 일반 → 0.12/true (기존 3인자 호출 호환)', async () => {
  const captured = [];
  const pipe = makePipe(captured, [{ generated_text: [{ role: 'assistant', content: ' 응답 텍스트 ' }] }]);
  const { api } = bootLlm({ pipeline: async () => pipe });
  await api.ensureLocalLlm();

  /* 기존 3인자 호출 그대로 */
  const plainText = await api.tryBrowserLocalLlm('시스템', '질문', 100);
  assert.equal(plainText, '응답 텍스트', '배열 형식 generated_text 추출이 깨졌다');
  assert.equal(captured.length, 1);
  assert.equal(captured[0].opts.max_new_tokens, 100);
  assert.equal(captured[0].opts.temperature, 0.12, '기본 temperature 가 0.12 가 아니다');
  assert.equal(captured[0].opts.do_sample, true);
  assert.equal(captured[0].opts.return_full_text, false);
  assert.equal(captured[0].msgs[0].role, 'system');
  assert.equal(captured[0].msgs[1].role, 'user');

  for (const mode of ['structured', 'numeric', 'json']) {
    captured.length = 0;
    const out = await api.tryBrowserLocalLlm('s', 'u', 80, { mode });
    assert.equal(out, '응답 텍스트');
    assert.equal(captured[0].opts.temperature, 0.0, mode + ' temperature 가 0.0 이 아니다');
    assert.equal(captured[0].opts.do_sample, false, mode + ' do_sample 이 false 가 아니다');
  }
  for (const [label, opts] of [['undefined', {}], ['summary', { mode: 'summary' }], ['chat', { mode: 'chat' }]]) {
    captured.length = 0;
    await api.tryBrowserLocalLlm('s', 'u', 80, opts);
    assert.equal(captured[0].opts.temperature, 0.12, label + ' temperature 가 0.12 가 아니다');
    assert.equal(captured[0].opts.do_sample, true, label + ' do_sample 이 true 가 아니다');
  }
  /* 문자열 generated_text 도 기존처럼 */
  const cap2 = [];
  const b = bootLlm({ pipeline: async () => makePipe(cap2, [{ generated_text: '  문자열 응답  ' }]) });
  await b.api.ensureLocalLlm();
  assert.equal(await b.api.tryBrowserLocalLlm('s', 'u', 10), '문자열 응답');
});

test('④ tryBrowserLocalLlm — 타임아웃(단축 40ms) 시 null 반환 · 타이머 정리 · 늦게 끝난 응답은 무시', async () => {
  let resolveLate;
  const hangPipe = () => new Promise(res => { resolveLate = () => res([{ generated_text: '늦은 응답' }]); });
  const { api, timers } = bootLlm({ pipeline: async () => hangPipe });
  await api.ensureLocalLlm();
  const t0 = Date.now();
  const out = await api.tryBrowserLocalLlm('s', 'u', 64, { timeoutMs: 40 });
  const elapsed = Date.now() - t0;
  assert.equal(out, null, '타임아웃인데 값이 반환됐다');
  assert.ok(elapsed >= 30 && elapsed < 1500, '타임아웃 시간이 이상하다: ' + elapsed);
  assert.equal(timers.size, 0, '타임아웃 호출 뒤 살아 있는 타이머가 있다: ' + timers.size);
  /* 기본 12초 타이머도 성공 시 정리된다 */
  const { api: api2, timers: timers2 } = bootLlm({ pipeline: async () => makePipe(null, [{ generated_text: '빠른 응답' }]) });
  await api2.ensureLocalLlm();
  assert.equal(await api2.tryBrowserLocalLlm('s', 'u', 64), '빠른 응답');
  assert.equal(timers2.size, 0, '성공 호출 뒤 기본 12초 타이머가 정리되지 않았다: ' + timers2.size);
  /* 정적: 기본 타임아웃 12000ms */
  assert.match(llmOriginal, /> 0 \? Number\(opts\.timeoutMs\) : 12000;/);
  /* 늦게 끝난 응답이 console/unhandled 로 새지 않는다 */
  let unhandled = 0;
  const onUnhandled = () => { unhandled++; };
  process.on('unhandledRejection', onUnhandled);
  resolveLate();
  await sleep(30);
  process.off('unhandledRejection', onUnhandled);
  assert.equal(unhandled, 0, '타임아웃 뒤 늦은 응답이 unhandled rejection 을 냈다');
});

test('④-2 tryBrowserLocalLlm — AbortSignal 중단 시 깔끔하게 null · 이미 중단된 신호는 호출 없이 null · 리스너 정리', async () => {
  /* 진행 중 중단 */
  let called = 0;
  const hangPipe = () => { called++; return new Promise(() => { }); };
  const { api, timers } = bootLlm({ pipeline: async () => hangPipe });
  await api.ensureLocalLlm();
  const ac = new AbortController();
  const p = api.tryBrowserLocalLlm('s', 'u', 64, { timeoutMs: 5000, signal: ac.signal });
  await sleep(15);
  const t0 = Date.now();
  ac.abort();
  const out = await p;
  const elapsed = Date.now() - t0;
  assert.equal(out, null, '중단인데 값이 반환됐다');
  assert.ok(elapsed < 1000, '중단 반영이 느리다: ' + elapsed);
  assert.equal(called, 1, '파이프가 호출되지 않았다');
  assert.equal(timers.size, 0, '중단 뒤 타이머가 정리되지 않았다: ' + timers.size);

  /* 이미 중단된 신호 → 파이프 호출 없이 즉시 null */
  let called2 = 0;
  const pipe2 = async () => { called2++; return [{ generated_text: 'x' }]; };
  const { api: api2, timers: timers2 } = bootLlm({ pipeline: async () => pipe2 });
  await api2.ensureLocalLlm();
  const ac2 = new AbortController();
  ac2.abort();
  const out2 = await api2.tryBrowserLocalLlm('s', 'u', 64, { signal: ac2.signal });
  assert.equal(out2, null);
  assert.equal(called2, 0, '이미 중단된 신호인데 파이프를 호출했다');
  assert.equal(timers2.size, 0, '이미 중단된 신호인데 타이머가 생겼다: ' + timers2.size);

  /* 정상 신호는 값 반환 */
  const { api: api3 } = bootLlm({ pipeline: async () => makePipe(null, [{ generated_text: '정상' }]) });
  await api3.ensureLocalLlm();
  const ac3 = new AbortController();
  assert.equal(await api3.tryBrowserLocalLlm('s', 'u', 64, { signal: ac3.signal, timeoutMs: 5000 }), '정상');

  /* 정적: signal.aborted 선확인 */
  assert.match(llmOriginal, /if\(signal && signal\.aborted\) return null;/);
});

/* ═══════════════════════ High-3 일부 — safeUrl / safeAttr ═══════════════════════ */
test('⑤ safeUrl — javascript:·vbscript:·data: 차단, https:·http:·mailto:·상대경로 통과', () => {
  const win = bootSafe();
  const S = win.jisuSafeHtml;
  assert.ok(S && typeof S.safeUrl === 'function' && typeof S.safeAttr === 'function', 'window.jisuSafeHtml.safeUrl/safeAttr 가 없다');
  const { safeUrl } = S;
  /* 차단 */
  for (const bad of [
    'javascript:alert(1)', 'JavaScript:alert(1)', '  javascript:alert(1)  ',
    'vbscript:msgbox(1)', 'VBScript:msgbox(1)',
    'data:text/html,<script>alert(1)</script>', 'DATA:text/html;base64,AAAA'
  ]) {
    assert.equal(safeUrl(bad), '', '차단해야 할 스킴이 통과했다: ' + bad);
  }
  /* 허용 */
  assert.equal(safeUrl('https://github.com/coarfamily-cyber/POSCO-M'), 'https://github.com/coarfamily-cyber/POSCO-M');
  assert.equal(safeUrl('http://example.com/a?b=1#c'), 'http://example.com/a?b=1#c');
  assert.equal(safeUrl('mailto:someone@example.com'), 'mailto:someone@example.com');
  assert.equal(safeUrl('/POSCO-M/JISU/'), '/POSCO-M/JISU/');
  assert.equal(safeUrl('./mail-guide.md'), './mail-guide.md');
  assert.equal(safeUrl('../index.html'), '../index.html');
  assert.equal(safeUrl('#chiefBubble'), '#chiefBubble');
  assert.equal(safeUrl('  https://example.com/x  '), 'https://example.com/x', '앞뒤 공백 정리');
  /* 빈 값·기타 스킴 */
  assert.equal(safeUrl(''), '');
  assert.equal(safeUrl(null), '');
  assert.equal(safeUrl(undefined), '');
  assert.equal(safeUrl('ftp://example.com/x'), '');
  assert.equal(safeUrl('file:///etc/passwd'), '');
  /* opts.base 위임 */
  assert.equal(safeUrl('rel/path', { base: 'https://example.com/' }), 'rel/path');
});

test('⑤-2 safeAttr — < > " \' ` & 이스케이프, 전역 오염 없음', () => {
  const win = bootSafe();
  const { safeAttr } = win.jisuSafeHtml;
  assert.equal(safeAttr(`<img src=x onerror="alert('1')">`), '&lt;img src=x onerror=&quot;alert(&#39;1&#39;)&quot;&gt;');
  assert.equal(safeAttr('a`b"c\'d<e>f&g'), 'a&#96;b&quot;c&#39;d&lt;e&gt;f&amp;g');
  assert.equal(safeAttr(''), '');
  assert.equal(safeAttr(null), '');
  assert.equal(safeAttr(undefined), '');
  assert.equal(safeAttr(123), '123');
  /* 전역 safeUrl/safeAttr 는 만들지 않았다(기존 스크립트 스코프 보호) */
  assert.equal(typeof win.safeUrl, 'undefined');
  assert.equal(typeof win.safeAttr, 'undefined');
});
