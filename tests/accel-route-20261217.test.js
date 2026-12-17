// 실행: node --test tests/accel-route-20261217.test.js
// 2026-12-17 수뽕 님 — '지수 비서실장 추론가속' 배포 검증(빌드 꼬리표 202612161040 유지).
//   ① MODELS_PRO = ['gemini-2.5-flash', 'gemini-2.5-pro']  — Flash 1순위, Pro 폴백
//   ② classifyChiefQuery — normal 은 fast(768·thinking 0) · edit/deep/judge 는 pro(4096·1024) · batch 는 pro(4096·2048)
//   ③ callGemini — basePool = pro ? MODELS_PRO : (fast ? MODELS_FAST : MODELS_SMART), 전체 데드라인 pro 45초 / 그 외 25초
//   ④ 단건 조회는 MODELS_FAST(flash-lite 1순위)로 나가고 thinkingConfig 를 싣지 않는다
//   ⑤ 일괄·심층은 MODELS_PRO(flash → pro) 순서로 나가고, 첫 모델이 실패하면 두 번째 모델로 넘어간다
//   ⑥ 단건 조회에도 비서실장 컨텍스트(현장 숫자 설명서 MANUAL)가 그대로 붙는다 — 'debate'(짧은 요약)로 내려가지 않는다
// 가짜 Firebase + 가짜 fetch: 운영 DB·Gemini·Web Push·ntfy 로 나가지 않는다.
const fs = require('fs');
const path = require('path');
const assert = require('assert/strict');
const { test } = require('node:test');
const { JSDOM, VirtualConsole } = require('jsdom');
require('./integration/late-noise');
const quietWindow = require('./integration/quiet-window');
const { makeFakeFirebase } = require('./integration/fakefb');
const fidb = require('fake-indexeddb');

const FILE = process.argv[2] && !process.argv[2].endsWith('.test.js') ? process.argv[2] : path.join(__dirname, '..', 'JISU', 'index.html');
const html = fs.readFileSync(FILE, 'utf8');
const sleep = ms => new Promise(r => setTimeout(r, ms));
const plain = o => JSON.parse(JSON.stringify(o));

const opened = [];
function softClose(w) {
  try { w.__jisuClosed = true; } catch (_) { }
  try { (w.__jisuTimers || new Set()).forEach(id => { try { w.clearTimeout(id); w.clearInterval(id); } catch (_) { } }); } catch (_) { }
  try { (w.__jisuTimers || new Set()).clear(); } catch (_) { }
}
if (typeof test.after === 'function') test.after(async () => {
  opened.forEach(softClose); await sleep(150);
  opened.forEach(w => { try { w.close(); } catch (_) { } }); await sleep(200);
});

/* ───────── ① 소스 사양 ───────── */
test('① 소스 — MODELS_PRO 순서(Flash→Pro) · fast 풀 분기 · 데드라인 45/25초 · fast(768·0)/pro(1024)·batch(2048)', () => {
  assert.match(html, /var MODELS_PRO   = \['gemini-2\.5-flash', 'gemini-2\.5-pro'\];/, 'MODELS_PRO 가 Flash 1순위가 아니다');
  assert.match(html, /var MODELS_FAST  = \['gemini-2\.5-flash-lite', 'gemini-2\.5-flash'\];/, 'MODELS_FAST 가 바뀌었다(호환 유지해야 한다)');
  assert.match(html, /var MODELS_SMART = \['gemini-2\.5-flash', 'gemini-2\.5-flash-lite'\];/, 'MODELS_SMART 가 바뀌었다(호환 유지해야 한다)');
  assert.match(html, /var MODELS       = MODELS_FAST;/, 'MODELS 기본 풀(호환)이 사라졌다');
  assert.match(html, /var MODELS_ALL   = Array\.from\(new Set\(MODELS_PRO\.concat\(MODELS_SMART\)\)\);/, 'MODELS_ALL 이 사라졌다');
  assert.match(html, /var basePool = \(route\.tier === 'pro'\) \? MODELS_PRO : \(route\.tier === 'fast' \? MODELS_FAST : MODELS_SMART\);/,
    'fast 티어가 MODELS_FAST 풀을 쓰지 않는다');
  assert.match(html, /var totalDeadline = Date\.now\(\) \+ \(\(route\.tier === 'pro'\) \? 45000 : 25000\);/,
    '전체 데드라인이 pro 45초 / 그 외 25초가 아니다');
  assert.match(html, /return\s+\{ tier:'fast',\s+maxTokens:768,\s+thinkingBudget:0,\s+reason:'normal' \};/,
    '단건 조회가 fast(768·thinking 0)가 아니다');
  assert.match(html, /if\(isBatch\) return \{ tier:'pro',\s+maxTokens:4096, thinkingBudget:2048, reason:'batch' \};/,
    '일괄이 pro(4096·2048)가 아니다');
  assert.match(html, /if\(isEdit\) return \{ tier:'pro', maxTokens:4096, thinkingBudget:1024, reason:'edit' \};/,
    '수정 지시가 pro(4096·1024)가 아니다');
  assert.match(html, /\{ tier:'pro',\s+maxTokens:4096, thinkingBudget:1024, reason:'deep' \}/,
    '심층·판단 질문이 pro(4096·1024)가 아니다');
  /* 단건 조회도 비서실장 컨텍스트(chief)를 그대로 쓴다 */
  assert.match(html, /var ctxScope = \(route\.tier === 'debate'\) \? 'debate' : 'chief';/,
    'fast 티어가 컨텍스트를 debate(짧은 요약)로 내린다');
  assert.match(html, /var ctxLayer = \(typeof window\.jisuBuildContextPrompt === 'function'\) \? window\.jisuBuildContextPrompt\(ctxScope\) : '';/,
    '컨텍스트 주입 코드가 사라졌다');
});

/* ───────── ② 라우팅 실측 ───────── */
test('② 라우팅 — 단건 fast(768·0) · 심층/수정/일괄 pro(4096·1024/1024/2048)', async () => {
  const p = await load({});
  try {
    assert.deepEqual(p.errors, [], p.errors.join(' | '));
    const cls = p.w.jisuChiefTest.classifyChiefQuery;
    ['오늘 입고 현황', '오늘 출고 몇 건이야', '2동 몇 건 남았어?', '피치 재고 알려줘'].forEach(q => {
      const r = plain(cls(q, []));
      assert.deepEqual([r.tier, r.reason, r.maxTokens, r.thinkingBudget], ['fast', 'normal', 768, 0],
        '단건 조회가 fast(768·0)가 아니다: ' + q + ' → ' + JSON.stringify(r));
    });
    ['오늘 마감 괜찮을까', '이번 주 리스크 뭐야', '이월이 왜 이렇게 많은지 원인 분석해줘'].forEach(q => {
      const r = plain(cls(q, []));
      assert.deepEqual([r.tier, r.reason, r.maxTokens, r.thinkingBudget], ['pro', 'deep', 4096, 1024],
        '심층 질문 라우팅이 pro(4096·1024)가 아니다: ' + q + ' → ' + JSON.stringify(r));
    });
    const edit = plain(cls('아까 그거 3동으로 옮겨줘', []));
    assert.deepEqual([edit.tier, edit.reason, edit.maxTokens, edit.thinkingBudget], ['pro', 'edit', 4096, 1024],
      '수정 지시 라우팅: ' + JSON.stringify(edit));
    ['이 표 일괄등록 해줘', '12월 출하 계획 자동 분배해줘'].forEach(q => {
      const r = plain(cls(q, []));
      assert.equal(r.tier, 'pro', '일괄 질문이 pro 가 아니다: ' + q);
      assert.equal(r.thinkingBudget, 2048, '일괄 thinking 이 2048 이 아니다: ' + JSON.stringify(r));
      assert.equal(r.maxTokens, 4096, '일괄 토큰이 4096 이 아니다');
    });
  } finally { softClose(p.w); }
});

/* ───────── ③ 단건 조회 — flash-lite 1순위 · thinking 없음 ───────── */
test('③ 단건 조회 — MODELS_FAST(flash-lite 1순위)로 나가고 thinkingConfig 를 싣지 않는다', async () => {
  const p = await load({ 'jisu-chief-gemini-key': 'AIzaTESTKEY' });
  try {
    const w = p.w;
    w.__geminiReply = reply('지수 비서실장입니다. 오늘 입고는 3건입니다.');
    assert.equal(await w.jisuChief.ask('오늘 입고 현황'), true);
    await sleep(80);
    const reqs = chatReqs(p.gemini);
    assert.ok(reqs.length >= 1, 'Gemini 를 부르지 않았다');
    const g = reqs[0];
    assert.ok(g.url.indexOf('/models/gemini-2.5-flash-lite:') >= 0, '단건 조회 1순위가 flash-lite 가 아니다: ' + g.url);
    const body = bodyOf(g);
    assert.equal(body.generationConfig.maxOutputTokens, 768, '단건 조회 토큰이 768 이 아니다');
    assert.equal(body.generationConfig.thinkingConfig, undefined, '단건 조회에 thinkingConfig 가 실렸다');
    assert.ok(body.systemInstruction.parts[0].text.indexOf('현장 숫자 설명서') >= 0,
      '단건 조회에 현장 숫자 설명서(chief 컨텍스트)가 빠졌다');
    assert.deepEqual(p.errors, [], p.errors.join(' | '));
  } finally { softClose(p.w); }
});

/* ───────── ④ 일괄 — Flash 1순위 · Pro 폴백 ───────── */
test('④ 일괄등록 — MODELS_PRO 1순위 gemini-2.5-flash(4096·thinking 2048), 실패하면 gemini-2.5-pro 로 넘어간다', async () => {
  const p = await load({ 'jisu-chief-gemini-key': 'AIzaTESTKEY' });
  try {
    const w = p.w;
    w.__geminiHook = (u, opts, idx) => {
      if (idx === 1) return Promise.resolve({ ok: false, status: 500, json: () => Promise.resolve({ error: { message: 'internal error' } }) });
      return null;
    };
    w.__geminiReply = reply('지수 비서실장입니다. 3건을 등록할까요?', [{ type: 'open_batch' }]);
    const ask = '일괄등록 해줘\n2026-12-17 포장 2 LOT\n2026-12-18 출하준비\n2026-12-19 입고 20 TON';
    assert.equal(await w.jisuChief.ask(ask), true);
    await sleep(120);
    const reqs = chatReqs(p.gemini);
    assert.ok(reqs.length >= 2, '폴백이 일어나지 않았다: ' + reqs.length);
    assert.ok(reqs[0].url.indexOf('/models/gemini-2.5-flash:') >= 0, '일괄 1순위가 gemini-2.5-flash 가 아니다: ' + reqs[0].url);
    assert.ok(reqs[1].url.indexOf('/models/gemini-2.5-pro:') >= 0, '폴백이 gemini-2.5-pro 가 아니다: ' + reqs[1].url);
    const b0 = bodyOf(reqs[0]);
    assert.equal(b0.generationConfig.maxOutputTokens, 4096, '일괄 토큰이 4096 이 아니다');
    assert.equal(b0.generationConfig.thinkingConfig.thinkingBudget, 2048, '일괄 thinking 이 2048 이 아니다');
    assert.deepEqual(p.errors, [], p.errors.join(' | '));
  } finally { softClose(p.w); }
});

/* ───────── ⑤ 단건 조회 실패 — 같은 풀의 다음 모델로 ───────── */
test('⑤ 단건 조회 — flash-lite 가 실패하면 같은 풀의 gemini-2.5-flash 로 넘어간다', async () => {
  const p = await load({ 'jisu-chief-gemini-key': 'AIzaTESTKEY' });
  try {
    const w = p.w;
    w.__geminiHook = (u, opts, idx) => {
      if (idx === 1) return Promise.resolve({ ok: false, status: 500, json: () => Promise.resolve({ error: { message: 'internal error' } }) });
      return null;
    };
    w.__geminiReply = reply('지수 비서실장입니다. 남은 작업은 2건입니다.');
    assert.equal(await w.jisuChief.ask('2동 몇 건 남았어?'), true);
    await sleep(120);
    const reqs = chatReqs(p.gemini);
    assert.ok(reqs.length >= 2, '같은 풀 폴백이 일어나지 않았다');
    assert.ok(reqs[0].url.indexOf('/models/gemini-2.5-flash-lite:') >= 0, reqs[0].url);
    assert.ok(reqs[1].url.indexOf('/models/gemini-2.5-flash:') >= 0, reqs[1].url);
    assert.deepEqual(p.errors, [], p.errors.join(' | '));
  } finally { softClose(p.w); }
});

/* ── 도우미 ── */
function reply(text, actions) {
  return { candidates: [{ content: { parts: [{ text: JSON.stringify({ reply: text, actions: actions || [], followups: [] }) }] } }] };
}
function chatReqs(gemini) { return gemini.filter(g => g.url.indexOf('generativelanguage') >= 0 && g.url.indexOf(':generateContent') >= 0); }
function bodyOf(g) { return JSON.parse(g.body || '{}'); }

async function load(seedExtra) {
  const errors = [];
  const gemini = [];
  const vc = new VirtualConsole();
  const envOnly = m => /Not implemented: (HTMLCanvasElement\.prototype\.getContext|window\.scrollTo)/.test(m);
  vc.on('jsdomError', e => { const m = String(e.message || e); if (!envOnly(m)) errors.push('jsdom: ' + m.slice(0, 200)); });
  vc.on('error', (...a) => { const m = a.map(String).join(' '); if (!envOnly(m)) errors.push('error: ' + m.slice(0, 200)); });
  const fake = makeFakeFirebase();
  const seed = Object.assign({ 'jisu-commands-v1': '[]', 'jisu-memos-v1': '[]' }, seedExtra || {});
  const dom = new JSDOM(html, {
    url: 'https://jisu.test/POSCO-M/JISU/index.html',
    runScripts: 'dangerously', pretendToBeVisual: true, virtualConsole: vc,
    beforeParse(w) {
      quietWindow.install(w);
      w.firebase = fake.firebase;
      w.indexedDB = fidb.indexedDB;
      ['IDBKeyRange', 'IDBObjectStore', 'IDBIndex', 'IDBCursor', 'IDBCursorWithValue', 'IDBDatabase', 'IDBTransaction', 'IDBRequest', 'IDBOpenDBRequest', 'IDBFactory', 'IDBVersionChangeEvent'].forEach(n => { if (fidb[n]) w[n] = fidb[n]; });
      w.alert = () => { }; w.confirm = () => true;
      w.matchMedia = w.matchMedia || (() => ({ matches: false, addListener() { }, removeListener() { }, addEventListener() { }, removeEventListener() { } }));
      w.ResizeObserver = w.ResizeObserver || class { observe() { } unobserve() { } disconnect() { } };
      w.IntersectionObserver = w.IntersectionObserver || class { observe() { } unobserve() { } disconnect() { } };
      w.scrollTo = () => { };
      w.URL.createObjectURL = () => 'blob:fake-url';
      w.URL.revokeObjectURL = () => { };
      w.__geminiReply = null;
      w.__geminiHook = null;
      w.fetch = (url, opts) => {
        const u = String(url);
        if (u.indexOf('generativelanguage') >= 0) {
          gemini.push({ url: u, body: opts && opts.body ? String(opts.body) : '' });
          if (w.__geminiHook) { const r = w.__geminiHook(u, opts, gemini.length); if (r) return r; }
          if (w.__geminiReply) return Promise.resolve({ ok: true, status: 200, json: () => Promise.resolve(w.__geminiReply) });
          return Promise.resolve({ ok: false, status: 400, json: () => Promise.resolve({ error: { message: 'API key not valid' } }) });
        }
        return Promise.resolve({ ok: true, status: 200, json: () => Promise.resolve({}), text: () => Promise.resolve('') });
      };
      w.XMLHttpRequest = class { open() { } send() { } setRequestHeader() { } addEventListener() { } };
      w.JISU_SCHEDULE_APPLY_TIME = { hour: 23, minute: 59 };
      w.__jisuClosed = false; w.__jisuTimers = new Set();
      const _st = w.setTimeout.bind(w), _si = w.setInterval.bind(w);
      w.setTimeout = (fn, ms, ...a) => { const id = _st(() => { w.__jisuTimers.delete(id); if (!w.__jisuClosed) fn(...a); }, ms); w.__jisuTimers.add(id); return id; };
      w.setInterval = (fn, ms, ...a) => { const id = _si(() => { if (!w.__jisuClosed) fn(...a); }, ms); w.__jisuTimers.add(id); return id; };
      Object.entries(seed).forEach(([k, v]) => w.localStorage.setItem(k, v));
    }
  });
  opened.push(dom.window);
  await sleep(1700);
  return { w: dom.window, dom, errors, gemini };
}
