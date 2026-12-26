// 실행: NODE_PATH=node_modules node --test tests/trace-log-20261227.test.js
// 2026-12-27 수뽕 님 승인 — "③ Trace 로그(traceId 링 버퍼)만 로컬 플래그 기본 false로 얇게 추가·검증해 주세요."
//   첨부 `Posco M Jisu 팔란티어식 Ai운영 업그레이드 가이드 20261227-cb1a3d4bba444353aca62e705b828369.md` 2.3 ③만 반영
//   ① 소스 사양 — window.JISU_FLAGS.enableTraceLog 기본 false · 전용 키 jisu_trace_v1 · maxEntries 200 · ③ 외 기능 없음
//   ② 플래그 OFF(기본) — startTrace no-op · localStorage 쓰기 0 · getRecent []
//   ③ 플래그 ON — traceId · step(durationMs) · finish(status/rationale/error) · 200건 링 버퍼 절삭 · clear()
//   ④ 격리 — 저장소 예외·훅 예외가 본 실행(runSuperIntelligence·fallbackSelfAI)을 막지 않는다 · 운영 키 무오염
//   ⑤ JSDOM 통합 — OFF/ON 양쪽에서 selfAudit 29/29 · #cbCallRow 2버튼 · 운영 DB 쓰기·실제 푸시 0
//   ⑥ 보존 파일 — auth.js·signup.html·admin.html·lib/jisu-auth.js·database.rules.json·jisu-schedule.yml SHA256 불변 + JISU_AUTH_GATE 불변
// jsdom + 가짜 Firebase + fetch 스텁. 운영 DB·Gemini·Web Push·ntfy 로 나가지 않는다.
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const assert = require('assert/strict');
const { test } = require('node:test');
const { JSDOM, VirtualConsole, ResourceLoader } = require('jsdom');
const quietWindow = require('./integration/quiet-window');
const { makeFakeFirebase } = require('./integration/fakefb');
const fidb = require('fake-indexeddb');

const ROOT = path.join(__dirname, '..');
const html = fs.readFileSync(path.join(ROOT, 'JISU', 'index.html'), 'utf8');
const sleep = ms => new Promise(r => setTimeout(r, ms));
const plain = v => JSON.parse(JSON.stringify(v));

/* ─────────────── ③ Trace 스크립트 추출 — 순수 단위 테스트용 ─────────────── */
const traceBlockMatch = /<script id="jisu-trace-js">([\s\S]*?)<\/script>/.exec(html);
const traceCode = traceBlockMatch ? traceBlockMatch[1] : '';

/* 저장소 스텁 — 키별 쓰기 횟수를 센다 */
function makeStorage(seed) {
  const map = new Map(Object.entries(seed || {}));
  const writes = [];
  return {
    map, writes,
    getItem(k) { return map.has(k) ? map.get(k) : null; },
    setItem(k, v) { writes.push(k); map.set(k, String(v)); },
    removeItem(k) { writes.push('rm:' + k); map.delete(k); }
  };
}

/* 추출한 Trace 스크립트를 가짜 window 에서 실행한다(네트워크·DOM 없음) */
function bootTrace(flags, storage, extraOpts) {
  const win = {};
  if (flags !== undefined) win.JISU_FLAGS = flags;
  if (storage) win.localStorage = storage;
  new Function('window', 'opts', traceCode + '\n;return window;')(win, extraOpts || null);
  return win;
}

/* ─────────────── JSDOM 격리 로더 (si-v13 테스트와 동일 방식) ─────────────── */
class LocalLoader extends ResourceLoader {
  fetch(url) {
    try {
      const m = /\/POSCO-M\/JISU\/([\w.\-]+\.js)(?:\?.*)?$/.exec(String(url));
      if (m) return Promise.resolve(fs.readFileSync(path.join(ROOT, 'JISU', m[1])));
    } catch (_) { }
    return Promise.resolve(Buffer.from(''));
  }
}

const opened = [];
async function load({ extra, net, flags } = {}) {
  const errors = [];
  const vc = new VirtualConsole();
  const envOnly = m => /Not implemented: (HTMLCanvasElement\.prototype\.getContext|window\.scrollTo|navigation)/.test(m);
  vc.on('jsdomError', e => { const m = String(e.message || e); if (!envOnly(m)) errors.push('jsdom: ' + m.slice(0, 200)); });
  vc.on('error', (...a) => { const m = a.map(String).join(' '); if (!envOnly(m)) errors.push('error: ' + m.slice(0, 200)); });
  const fake = makeFakeFirebase();
  const netCalls = [];
  const dom = new JSDOM(html, {
    url: 'https://jisu.test/POSCO-M/JISU/index.html', runScripts: 'dangerously', pretendToBeVisual: true, virtualConsole: vc,
    resources: new LocalLoader(),
    beforeParse(w) {
      quietWindow.install(w);
      w.firebase = fake.firebase; w.indexedDB = fidb.indexedDB;
      ['IDBKeyRange', 'IDBObjectStore', 'IDBIndex', 'IDBCursor', 'IDBCursorWithValue', 'IDBDatabase', 'IDBTransaction', 'IDBRequest', 'IDBOpenDBRequest', 'IDBFactory', 'IDBVersionChangeEvent'].forEach(n => { if (fidb[n]) w[n] = fidb[n]; });
      w.alert = () => { }; w.confirm = () => true;
      w.matchMedia = w.matchMedia || (() => ({ matches: false, addListener() { }, removeListener() { }, addEventListener() { }, removeEventListener() { }, dispatchEvent() { return false; } }));
      w.ResizeObserver = w.ResizeObserver || class { observe() { } unobserve() { } disconnect() { } };
      w.IntersectionObserver = w.IntersectionObserver || class { observe() { } unobserve() { } disconnect() { } };
      w.scrollTo = () => { };
      w.URL.createObjectURL = () => 'blob:fake'; w.URL.revokeObjectURL = () => { };
      w.__netCalls = [];
      w.fetch = (u, init) => {
        const s = String(u);
        if (/\/api\/session$/.test(s)) return Promise.resolve({ ok: true, status: 200, json: () => Promise.resolve({ ok: true, mode: 'admin', uid: 'admin:JISU', role: 'admin', token: 'h.p.s' }) });
        const rec = s + ' ' + String((init && init.body) || '').slice(0, 120);
        netCalls.push(rec); w.__netCalls.push(rec);
        if (typeof net === 'function') return net(s, init || {});
        return Promise.resolve({ ok: false, status: 429, json: () => Promise.resolve({ error: { message: 'quota exceeded' } }) });
      };
      w.XMLHttpRequest = class { open() { } send() { } setRequestHeader() { } addEventListener() { } };
      w.__JISU_DEBATE_PACE = { type: 4, gap: 200 };
      w.__JISU_DEBATE_IGNORE_HOURS = true;
      w.localStorage.setItem('jisu-admin-session-v1', JSON.stringify({ role: 'admin', id: '7777', sid: 'trace-20261227', device: 'desktop', at: Date.now() }));
      if (flags) w.JISU_FLAGS = flags;
      Object.entries(extra || {}).forEach(([k, v]) => w.localStorage.setItem(k, v));
    }
  });
  await sleep(2200);
  const p = { w: dom.window, dom, errors, netCalls };
  opened.push(p);
  return p;
}
if (typeof test.after === 'function') test.after(async () => {
  opened.forEach(p => { try { p.w.__jisuClosed = true; } catch (_) { } quietWindow.stop(p.w); });
  await sleep(500);
});

const noOutside = w => {
  const bad = w.__netCalls.filter(u => /firebaseio|ntfy|api\/push/.test(u));
  assert.equal(bad.length, 0, '운영 DB·푸시로 나갔다: ' + JSON.stringify(bad.slice(0, 2)));
};

/* ─────────────── ① 소스 사양 ─────────────── */
test('① 소스 사양 — JISU_FLAGS.enableTraceLog 기본 false · 전용 키 jisu_trace_v1 · 200건 · ③만 추가(①·②·④·⑤ 없음)', () => {
  assert.ok(traceBlockMatch, '<script id="jisu-trace-js"> 블록이 없다');
  assert.ok(html.includes('window.JISU_FLAGS = Object.assign({ enableTraceLog: false }, window.JISU_FLAGS || {});'), 'JISU_FLAGS 기본값 선언이 없다');
  assert.ok(html.indexOf('id="jisu-trace-js"') < html.indexOf('id="jisu-quota-shield-js"'), 'Trace 스크립트가 quota-shield 스크립트보다 뒤에 있다');
  assert.ok(traceCode.includes("var TRACE_STORAGE_KEY = 'jisu_trace_v1';"), '전용 localStorage 키 jisu_trace_v1 이 없다');
  assert.ok(traceCode.includes('var TRACE_MAX = 200;'), 'maxEntries 200 이 없다');
  assert.ok(/window\.createTraceLogger\s*=\s*createTraceLogger/.test(traceCode), 'createTraceLogger 노출이 없다');
  assert.ok(/window\.__jisuTrace\s*=\s*createTraceLogger/.test(traceCode), 'window.__jisuTrace 생성이 없다');
  assert.ok(/Object\.freeze\(\{[\s\S]*?step:\s*function\(\)\{\s*\},\s*finish:\s*function\(\)\{\s*return null;\s*\}/.test(traceCode), 'no-op Trace 핸들이 없다');
  /* ① 온톨로지 · ② 회귀평가 · ④ 알림 재확인 · ⑤ 확인 게이트는 추가하지 않았다 */
  assert.ok(!/createAlertGuard|sendAlertWithProspectiveCheck|jisu_eval_v1|runJisuEval|jisu-ontology|jisu-alert-guard/i.test(html), '③ 외 가이드 기능이 섞였다');
});

/* ─────────────── ② 플래그 OFF(기본) ─────────────── */
test('② 기본 OFF — enableTraceLog === false · startTrace no-op · localStorage 쓰기 0 · getRecent []', () => {
  const st = makeStorage({ 'jisu-commands-v1': '[{"id":"keep"}]' });
  const win = bootTrace(undefined, st);
  assert.equal(win.JISU_FLAGS.enableTraceLog, false, '기본값이 false 가 아니다: ' + win.JISU_FLAGS.enableTraceLog);
  const T = win.__jisuTrace;
  assert.equal(T.isEnabled(), false);
  const tr = T.startTrace('SUPER_INTELLIGENCE', { zones: 3 });
  assert.equal(tr.noop, true, 'OFF 인데 no-op 핸들이 아니다');
  assert.equal(tr.traceId, null, 'OFF 인데 traceId 가 발급됐다');
  tr.step('compute', 12, { ok: true });
  assert.equal(tr.finish('OK', { rationale: 'x' }), null, 'OFF 인데 finish 가 기록을 반환했다');
  assert.deepEqual(plain(T.getRecent(10)), [], 'OFF 인데 getRecent 가 비어 있지 않다');
  assert.equal(st.writes.length, 0, 'OFF 인데 localStorage 에 썼다: ' + JSON.stringify(st.writes));
  assert.equal(st.map.has('jisu_trace_v1'), false, 'OFF 인데 jisu_trace_v1 이 생겼다');
  assert.equal(st.map.get('jisu-commands-v1'), '[{"id":"keep"}]', '운영 키가 오염됐다');
  /* clear() 도 OFF 에서는 저장소를 건드리지 않는다 */
  assert.equal(T.clear(), false);
  assert.equal(st.writes.length, 0, 'OFF clear 가 저장소를 건드렸다: ' + JSON.stringify(st.writes));
});

/* ─────────────── ③ 플래그 ON ─────────────── */
test('③ 플래그 ON — traceId · step(durationMs) · finish(status/rationale/error) · jisu_trace_v1 저장 · clear()', async () => {
  const st = makeStorage({ 'jisu-commands-v1': '[{"id":"keep"}]' });
  const win = bootTrace({ enableTraceLog: true }, st);
  assert.equal(win.JISU_FLAGS.enableTraceLog, true);
  const T = win.__jisuTrace;
  assert.equal(T.isEnabled(), true);
  const tr = T.startTrace('SUPER_INTELLIGENCE', { zones: 2 });
  assert.equal(typeof tr.traceId, 'string');
  assert.match(tr.traceId, /^tr_\d+_[a-z0-9]+$/, 'traceId 형식이 다르다: ' + tr.traceId);
  tr.step('snapshot', 8, { zones: 2 });
  await sleep(5);
  tr.step('compute', 15, { strategy: 'focus-single' });
  const rec = tr.finish('OK', { rationale: 'strategy=focus-single' });
  assert.ok(rec && rec.traceId === tr.traceId, 'finish 반환 기록의 traceId 가 다르다');
  assert.equal(rec.status, 'OK');
  assert.equal(rec.rationale, 'strategy=focus-single');
  assert.equal(rec.error, null);
  assert.equal(rec.operation, 'SUPER_INTELLIGENCE');
  assert.equal(rec.steps.length, 2, '단계 수가 다르다');
  assert.equal(rec.steps[0].name, 'snapshot');
  assert.equal(rec.steps[0].durationMs, 8);
  assert.equal(rec.steps[1].durationMs, 15);
  assert.deepEqual(rec.steps[1].detail, { strategy: 'focus-single' });
  assert.ok(rec.totalMs >= 5 && Number.isFinite(rec.totalMs), 'totalMs 가 경과 시간이 아니다: ' + rec.totalMs);
  assert.ok(rec.startedAt && !isNaN(Date.parse(rec.startedAt)), 'startedAt ISO 시각이 없다');
  /* 저장은 전용 키 하나뿐 */
  assert.deepEqual(st.writes, ['jisu_trace_v1'], '저장 키가 jisu_trace_v1 하나가 아니다: ' + JSON.stringify(st.writes));
  const stored = JSON.parse(st.map.get('jisu_trace_v1'));
  assert.equal(stored.length, 1);
  assert.equal(stored[0].traceId, tr.traceId);
  assert.equal(st.map.get('jisu-commands-v1'), '[{"id":"keep"}]', '운영 키가 오염됐다');
  assert.equal(plain(T.getRecent(10)).length, 1);
  assert.equal(plain(T.getRecent(10))[0].traceId, tr.traceId);
  /* ERROR 상태 + error 메시지 */
  const tr2 = T.startTrace('CHIEF_SELF_AI_FALLBACK');
  tr2.finish('ERROR', { error: new Error('boom') });
  const recent = plain(T.getRecent(10));
  assert.equal(recent.length, 2);
  assert.equal(recent[1].status, 'ERROR');
  assert.equal(recent[1].error, 'boom');
  /* 중복 finish 는 무시 */
  assert.equal(tr2.finish('OK', { rationale: 'dup' }), null, '중복 finish 가 기록됐다');
  assert.equal(plain(T.getRecent(10)).length, 2);
  /* clear */
  assert.equal(T.clear(), true);
  assert.deepEqual(plain(T.getRecent(10)), []);
  assert.equal(st.map.has('jisu_trace_v1'), false, 'clear 가 jisu_trace_v1 을 지우지 않았다');
});

test('③ 200건 링 버퍼 — 250건 기록 시 최근 200건만 남고 오래된 것부터 절삭 · 저장소도 200건', () => {
  const st = makeStorage();
  const win = bootTrace({ enableTraceLog: true }, st);
  const T = win.__jisuTrace;
  const ids = [];
  for (let i = 0; i < 250; i++) {
    const tr = T.startTrace('OP', { i });
    tr.step('s', i % 7, { i });
    const r = tr.finish('OK', { rationale: 'r' + i });
    ids.push(r.traceId);
  }
  const all = plain(T.getRecent(1000));
  assert.equal(all.length, 200, '링 버퍼 상한이 200이 아니다: ' + all.length);
  assert.equal(all[0].meta.i, 50, '가장 오래 남은 항목이 50번째가 아니다: ' + all[0].meta.i);
  assert.equal(all[199].meta.i, 249, '가장 최근 항목이 249번째가 아니다: ' + all[199].meta.i);
  assert.equal(all[0].traceId, ids[50]);
  assert.equal(all[199].traceId, ids[249]);
  const stored = JSON.parse(st.map.get('jisu_trace_v1'));
  assert.equal(stored.length, 200, '저장된 항목 수가 200이 아니다: ' + stored.length);
  assert.equal(stored[0].meta.i, 50);
  /* getRecent(limit) 는 최근 limit 건 */
  const last5 = plain(T.getRecent(5));
  assert.equal(last5.length, 5);
  assert.equal(last5[0].meta.i, 245);
  assert.equal(last5[4].meta.i, 249);
  /* 새 로거 인스턴스가 저장소에서 이어 읽는다(재로드 지속) */
  const win2 = bootTrace({ enableTraceLog: true }, st);
  assert.equal(plain(win2.__jisuTrace.getRecent(1000)).length, 200, '재로드 시 저장된 링 버퍼를 읽지 않는다');
});

test('④ 격리 — 저장소 예외가 나도 finish 는 기록을 반환하고 예외를 밖으로 던지지 않는다 · startTrace 인자 누락 안전', () => {
  const st = makeStorage();
  st.setItem = () => { throw new Error('QuotaExceededError'); };
  st.getItem = () => { throw new Error('SecurityError'); };
  const win = bootTrace({ enableTraceLog: true }, st);
  const T = win.__jisuTrace;
  const tr = T.startTrace('OP');
  tr.step('s', 'not-a-number', null);
  const rec = tr.finish('OK', { rationale: 'ok' });
  assert.ok(rec && rec.traceId, '저장소 예외 때 finish 가 실패했다');
  assert.equal(rec.steps[0].durationMs, 0, '숫자가 아닌 durationMs 가 0 으로 보정되지 않았다');
  assert.equal(plain(T.getRecent(5)).length, 1);
  /* storage 자체가 없는 환경 */
  const winNoLs = bootTrace({ enableTraceLog: true }, null);
  const t2 = winNoLs.__jisuTrace.startTrace('OP2');
  assert.ok(t2.finish('OK', { rationale: 'no-storage' }));
  assert.equal(winNoLs.__jisuTrace.getRecent(5).length, 1);
  /* createTraceLogger 단독 생성(커스텀 isEnabled) */
  const st2 = makeStorage();
  const custom = winNoLs.createTraceLogger({ maxEntries: 3, storageKey: 'jisu_trace_v1', storage: st2, isEnabled: () => true });
  for (let i = 0; i < 5; i++) custom.startTrace('C' + i).finish('OK', { rationale: 'c' + i });
  assert.deepEqual(plain(custom.getRecent(10)).map(x => x.operation), ['C2', 'C3', 'C4']);
});

/* ─────────────── ⑤ JSDOM 통합 — OFF(기본) ─────────────── */
test('⑤-1 JSDOM 기본 OFF — 플래그 false · AI 실행 후에도 jisu_trace_v1 미생성 · selfAudit 29/29 · #cbCallRow 2버튼 · 운영 DB·푸시 0', async () => {
  const { w, errors } = await load();
  assert.deepEqual(errors, [], errors.join(' | '));
  assert.equal(w.JISU_FLAGS.enableTraceLog, false, '기본값이 false 가 아니다');
  assert.equal(w.__jisuTrace.isEnabled(), false);
  const sh = w.jisuQuotaShield;
  assert.ok(sh, 'jisuQuotaShield 가 없다');
  /* 핵심 AI 실행 경로(초지능 진단) */
  const d = plain(sh.diagnose({
    totals: { total: 10, done: 3, working: 1, carried: 2, pending: 4, remaining: 7 },
    zones: [
      { key: 'outbound', label: '출고', total: 6, done: 1, working: 0, pending: 3, carried: 2, items: [{ text: 'L1 18 TON', status: '이월', urgent: true, carryCount: 2 }] },
      { key: 'environment', label: '환경', total: 4, done: 2, working: 0, pending: 0, carried: 0, items: [] }
    ]
  }));
  assert.equal(d.dispatchStrategy, 'focus-single', 'OFF 에서 초지능 진단 결과가 달라졌다');
  const audit = plain(sh.selfAudit());
  assert.equal(audit.total, 29, 'selfAudit 항목 수: ' + audit.total);
  assert.equal(audit.failed, 0, 'selfAudit 실패: ' + JSON.stringify((audit.checks || []).filter(c => !c.ok)));
  assert.equal(audit.passed, 29);
  assert.equal(w.localStorage.getItem('jisu_trace_v1'), null, 'OFF 인데 jisu_trace_v1 이 기록됐다');
  assert.deepEqual(plain(w.__jisuTrace.getRecent(10)), []);
  const btns = Array.from(w.document.querySelectorAll('#cbCallRow .cb-live-btn')).map(b => b.id);
  assert.deepEqual(btns, ['cbCallSpk', 'cbCallStart'], '#cbCallRow 2버튼이 아니다: ' + JSON.stringify(btns));
  noOutside(w);
  quietWindow.stop(w);
});

/* ─────────────── ⑤ JSDOM 통합 — ON ─────────────── */
test('⑤-2 JSDOM 플래그 ON — runSuperIntelligence·fallbackSelfAI 가 jisu_trace_v1 에 기록 · 운영 키 무오염 · selfAudit 29/29', async () => {
  const extra = { 'jisu-qa-sentinel-v1': 'keep-me-untouched' };
  const calls = [];
  const { w, errors } = await load({
    flags: { enableTraceLog: true }, extra,
    net: (u) => {
      if (/generateContent/.test(u)) { calls.push(u); return Promise.resolve({ ok: false, status: 401, json: () => Promise.resolve({ error: { message: 'API key not valid' } }) }); }
      return Promise.resolve({ ok: false, status: 429, json: () => Promise.resolve({ error: { message: 'quota' } }) });
    }
  });
  assert.deepEqual(errors, [], errors.join(' | '));
  assert.equal(w.JISU_FLAGS.enableTraceLog, true);
  const sh = w.jisuQuotaShield;
  const T = w.__jisuTrace;
  /* 기준선 — 로드 직후의 운영 키 값(이후 Trace 동작이 건드리면 안 된다) */
  const opsBefore = {};
  for (let i = 0; i < w.localStorage.length; i++) { const k = w.localStorage.key(i); if (k !== 'jisu_trace_v1') opsBefore[k] = w.localStorage.getItem(k); }
  assert.equal(opsBefore['jisu-qa-sentinel-v1'], 'keep-me-untouched');
  /* 로드 직후 selfAudit 이 이미 SUPER_INTELLIGENCE Trace 를 남겼다 */
  const afterLoad = plain(T.getRecent(200));
  assert.ok(afterLoad.length >= 1, '로드 selfAudit 의 SUPER_INTELLIGENCE Trace 가 없다');
  assert.ok(afterLoad.every(r => /^tr_\d+_[a-z0-9]+$/.test(r.traceId)), 'traceId 형식 오류');
  assert.ok(afterLoad.some(r => r.operation === 'SUPER_INTELLIGENCE' && r.status === 'OK'), 'SUPER_INTELLIGENCE OK 기록이 없다');

  /* 1) runSuperIntelligence 직호출 — step(durationMs)·rationale·status */
  const before = plain(T.getRecent(200)).length;
  const d = plain(sh.diagnose({
    totals: { total: 10, done: 3, working: 1, carried: 2, pending: 4, remaining: 7 },
    zones: [
      { key: 'outbound', label: '출고', total: 6, done: 1, working: 0, pending: 3, carried: 2, items: [{ text: 'L1 18 TON', status: '이월', urgent: true, carryCount: 2 }] },
      { key: 'environment', label: '환경', total: 4, done: 2, working: 0, pending: 0, carried: 0, items: [] }
    ]
  }));
  assert.equal(d.dispatchStrategy, 'focus-single');
  const recs = plain(T.getRecent(200));
  const last = recs[recs.length - 1];
  assert.equal(last.operation, 'SUPER_INTELLIGENCE', 'runSuperIntelligence Trace 가 아니다: ' + last.operation);
  assert.equal(last.status, 'OK');
  assert.ok(last.steps.some(s => s.name === 'compute' && typeof s.durationMs === 'number'), 'compute 단계 durationMs 가 없다');
  assert.match(String(last.rationale), /strategy=focus-single/, 'rationale 에 전략 근거가 없다: ' + last.rationale);
  assert.ok(recs.some(r => r.steps.some(s => s.detail && s.detail.strategy === 'focus-single')), 'step detail 에 전략이 없다');
  assert.ok(recs.length >= before - 200 + 1 || recs.length === 200);

  /* 2) fallbackSelfAI 경로(비서실장 질의 → 폴백) */
  w.localStorage.setItem('jisu-chief-gemini-key', 'TEST_KEY');
  const okAsk = await w.jisuChief.ask('병목 집중도 알려줘');
  await sleep(350);
  assert.equal(okAsk, true, '비서실장 질의가 중단됐다');
  assert.ok(calls.length >= 1, 'Gemini 경로를 거치지 않았다');
  const recs2 = plain(T.getRecent(200));
  const fb = recs2.filter(r => r.operation === 'CHIEF_SELF_AI_FALLBACK');
  assert.ok(fb.length >= 1, 'fallbackSelfAI Trace 가 없다: ' + JSON.stringify(recs2.map(r => r.operation)));
  const lastFb = fb[fb.length - 1];
  assert.equal(lastFb.status, 'OK', 'fallbackSelfAI Trace 상태: ' + lastFb.status + ' ' + lastFb.error);
  assert.ok(lastFb.steps.some(s => s.name === 'self_reply' && typeof s.durationMs === 'number'), 'self_reply 단계가 없다');
  assert.match(String(lastFb.rationale), /engine=super-intel-v13/, 'fallbackSelfAI rationale: ' + lastFb.rationale);

  /* 3) 저장소 — 전용 키 jisu_trace_v1 만 새로 생기고, 안내 문구용 운영 키·세션 키는 값이 그대로다 */
  const stored = JSON.parse(w.localStorage.getItem('jisu_trace_v1') || '[]');
  assert.ok(Array.isArray(stored) && stored.length >= 2, 'jisu_trace_v1 저장 내용이 없다');
  assert.ok(stored.length <= 200, '저장 항목이 200건을 넘었다: ' + stored.length);
  assert.equal(w.localStorage.getItem('jisu-qa-sentinel-v1'), 'keep-me-untouched', '운영 키(센티널)가 오염됐다');
  assert.equal(w.localStorage.getItem('jisu-admin-session-v1'), opsBefore['jisu-admin-session-v1'], '세션 키가 오염됐다');
  assert.equal(w.localStorage.getItem('jisu-commands-v1'), opsBefore['jisu-commands-v1'], '작업 목록 키(jisu-commands-v1)가 Trace 동작으로 오염됐다');

  /* 4) selfAudit 29/29 · 2버튼 유지 */
  const audit = plain(sh.selfAudit());
  assert.equal(audit.total, 29);
  assert.equal(audit.failed, 0, JSON.stringify((audit.checks || []).filter(c => !c.ok)));
  const btns = Array.from(w.document.querySelectorAll('#cbCallRow .cb-live-btn')).map(b => b.id);
  assert.deepEqual(btns, ['cbCallSpk', 'cbCallStart']);
  noOutside(w);
  quietWindow.stop(w);
});

/* ─────────────── ④ 훅 예외 격리 — Trace 가 망가져도 본 실행 무영향 ─────────────── */
test('④ 훅 예외 격리 — __jisuTrace.startTrace/step/finish 가 던져도 runSuperIntelligence·fallbackSelfAI 결과는 그대로', async () => {
  const { w, errors } = await load({
    flags: { enableTraceLog: true },
    net: (u) => {
      if (/generateContent/.test(u)) return Promise.resolve({ ok: false, status: 401, json: () => Promise.resolve({ error: { message: 'API key not valid' } }) });
      return Promise.resolve({ ok: false, status: 429, json: () => Promise.resolve({ error: { message: 'quota' } }) });
    }
  });
  assert.deepEqual(errors, [], errors.join(' | '));
  const sh = w.jisuQuotaShield;
  const snap = {
    totals: { total: 10, done: 3, working: 1, carried: 2, pending: 4, remaining: 7 },
    zones: [
      { key: 'outbound', label: '출고', total: 6, done: 1, working: 0, pending: 3, carried: 2, items: [{ text: 'L1 18 TON', status: '이월', urgent: true, carryCount: 2 }] },
      { key: 'environment', label: '환경', total: 4, done: 2, working: 0, pending: 0, carried: 0, items: [] }
    ]
  };
  const base = plain(sh.diagnose(snap));
  /* 1) startTrace 가 던짐 */
  const origStart = w.__jisuTrace.startTrace;
  w.__jisuTrace.startTrace = () => { throw new Error('trace start exploded'); };
  const d1 = plain(sh.diagnose(snap));
  assert.equal(d1.dispatchStrategy, base.dispatchStrategy);
  assert.equal(d1.deadlineProb, base.deadlineProb);
  assert.equal(d1.topCheck, base.topCheck);
  /* 2) step·finish 가 던짐 */
  w.__jisuTrace.startTrace = () => ({ traceId: 'tr_x', step() { throw new Error('step exploded'); }, finish() { throw new Error('finish exploded'); } });
  const d2 = plain(sh.diagnose(snap));
  assert.equal(d2.dispatchStrategy, base.dispatchStrategy);
  assert.equal(d2.deadlineProb, base.deadlineProb);
  /* 3) fallbackSelfAI 경로에서 startTrace 가 던짐 */
  w.localStorage.setItem('jisu-chief-gemini-key', 'TEST_KEY');
  const okAsk = await w.jisuChief.ask('병목 집중도 알려줘');
  await sleep(300);
  assert.equal(okAsk, true, 'Trace 예외 때문에 비서실장 폴백이 멈췄다');
  const lg = plain(sh.auditLog()).filter(l => l.channel === 'chief');
  assert.ok(lg.length >= 1, 'Trace 예외 때문에 감사 로그가 사라졌다');
  w.__jisuTrace.startTrace = origStart;
  /* selfAudit 도 그대로 29/29 */
  const audit = plain(sh.selfAudit());
  assert.equal(audit.total, 29);
  assert.equal(audit.failed, 0);
  noOutside(w);
  quietWindow.stop(w);
});

/* ─────────────── ⑥ 보존 파일 diff 0 ─────────────── */
test('⑥ 보존 파일 SHA256 불변(diff 0) — auth.js·signup.html·admin.html·lib/jisu-auth.js·database.rules.json·jisu-schedule.yml · JISU_AUTH_GATE 불변', () => {
  const expected = {
    'JISU/auth.js': '11c7640be19cab3c42a8b7449df505a097364561b1e81561f33da34b32636603',
    'JISU/signup.html': '554e24e4e9459e8fed74f2ed15de8a4a273fdb4124eb9f55c046aac485123237',
    'JISU/admin.html': 'e5e8e56b238dae8b8d879fd92cea9c1d11f8e1a56783ce8f55188bb507e379b4',
    'lib/jisu-auth.js': 'ba46992625b5b5eac79c2bff849d3fb07ac1c77b74d623024c2b6c7c0751c9cb',
    'database.rules.json': 'bf2a1d2dd12c0473e727d6db25fcae1791103d8cc1f1d26ba849cf89db74eaef',
    '.github/workflows/jisu-schedule.yml': '78d1e1f4a74ed1bd8aaa1f01cecc77283cf5ad6469805a833a0af5e0d399b7c2'
  };
  for (const [rel, sha] of Object.entries(expected)) {
    const fp = path.join(ROOT, rel);
    assert.ok(fs.existsSync(fp), '보존 파일이 없다: ' + rel);
    const got = crypto.createHash('sha256').update(fs.readFileSync(fp)).digest('hex');
    assert.equal(got, sha, '보존 파일이 바뀌었다(diff 0 위반): ' + rel);
  }
  /* JISU_AUTH_GATE 참조/분기 불변 — index.html 안의 게이트 언급 9곳 그대로, auth.js 외부 게이트 설정 파일도 불변 */
  const gateRefs = (html.match(/JISU_AUTH_GATE/g) || []).length;
  assert.equal(gateRefs, 9, 'index.html 의 JISU_AUTH_GATE 언급 수가 바뀌었다: ' + gateRefs);
  /* 이번 추가로 바뀐 파일은 JISU/index.html 과 이 테스트뿐이다(git 이 있을 때만 확인) */
  try {
    const cp = require('child_process');
    const diff = cp.execSync('git diff --name-only 16421d5 -- JISU/auth.js JISU/signup.html JISU/admin.html lib/jisu-auth.js database.rules.json .github/workflows/jisu-schedule.yml', { cwd: ROOT, encoding: 'utf8' }).trim();
    assert.equal(diff, '', '보존 파일에 git diff 가 있다: ' + diff);
  } catch (e) {
    if (e && e.status === 128) return; /* git 저장소가 아닌 환경은 SHA256 검사로 충분 */
    if (String(e.message || '').includes('보존 파일에 git diff')) throw e;
  }
});
