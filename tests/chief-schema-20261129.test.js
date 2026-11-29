// 실행: NODE_PATH=<jsdom 설치 경로> node --test tests/chief-schema-20261129.test.js
// 2026-11-29 비서실장 Structured Output(JSON Schema) 회귀 테스트.
//   1. 요청 generationConfig 에 responseMimeType=application/json + responseJsonSchema 가 실린다
//      (reply·actions 필수, actions 최대 5개, type enum = complete|carry|add_work|add_notice|add_memo)
//   2. 스키마 응답을 그대로 읽어 [적용 확인] 실행 계획을 만든다 — 모르는 type 은 걸러진다
//   3. 모델이 스키마를 거절(400 + schema 메시지)하면 같은 모델로 스키마 없이 한 번만 다시 부르고,
//      그 세션의 다음 질문부터는 스키마 없이 보낸다
//   4. 키 오류 400('API key not valid')은 스키마 재시도 없이 기존처럼 한 번에 끝낸다
// jsdom + 가짜 Firebase + 가짜 IndexedDB. 네트워크·운영 DB·푸시 서버로 나가지 않는다.
const fs = require('fs');
const path = require('path');
const assert = require('assert/strict');
const { test } = require('node:test');
const { JSDOM, VirtualConsole } = require('jsdom');
const { makeFakeFirebase } = require('./integration/fakefb');

const ROOT = path.join(__dirname, '..');
const FILE = process.argv[2] && !process.argv[2].endsWith('.test.js') ? process.argv[2] : path.join(ROOT, 'JISU', 'index.html');
const html = fs.readFileSync(FILE, 'utf8');

const sleep = ms => new Promise(r => setTimeout(r, ms));
const today = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Seoul', year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date());
const plain = x => JSON.parse(JSON.stringify(x));
const COMMANDS = 'jisu-commands-v1';

const opened = [];
function softClose(w) {
  try { w.__jisuClosed = true; } catch (_) { }
  try { (w.__jisuTimers || new Set()).forEach(id => { try { w.clearTimeout(id); w.clearInterval(id); } catch (_) { } }); } catch (_) { }
  try { (w.__jisuTimers || new Set()).clear(); } catch (_) { }
}
if (typeof test.after === 'function') test.after(async () => {
  opened.forEach(softClose); await sleep(200);
  opened.forEach(w => { try { w.close(); } catch (_) { } }); await sleep(300);
});

/* 가짜 Gemini: __geminiHandler(body, url) 가 있으면 그 결과({status, json})로 응답 */
async function loadPage(seed) {
  const errors = [];
  const vc = new VirtualConsole();
  const envOnly = m => /Not implemented: HTMLCanvasElement\.prototype\.getContext/.test(m);
  vc.on('jsdomError', e => { const m = String(e.message || e); if (!envOnly(m)) errors.push('jsdom: ' + m.slice(0, 200)); });
  vc.on('error', (...a) => errors.push('error: ' + a.map(String).join(' ').slice(0, 200)));
  const fidb = require('fake-indexeddb');
  const fake = makeFakeFirebase();
  const gemini = [];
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
      w.__geminiHandler = null;
      w.fetch = (url, opts) => {
        const u = String(url);
        if (u.indexOf('generativelanguage') >= 0) {
          const bodyStr = opts && opts.body ? String(opts.body) : '';
          let body = null; try { body = JSON.parse(bodyStr); } catch (_) { }
          gemini.push({ url: u, body });
          const res = w.__geminiHandler ? w.__geminiHandler(body, u, gemini.length) : { status: 400, json: { error: { message: 'API key not valid' } } };
          const st = res.status || 200;
          return Promise.resolve({ ok: st >= 200 && st < 300, status: st, json: () => Promise.resolve(res.json) });
        }
        return Promise.resolve({ ok: true, json: () => Promise.resolve({}), text: () => Promise.resolve('') });
      };
      w.JISU_SCHEDULE_APPLY_TIME = { hour: 23, minute: 59 };
      w.__jisuClosed = false; w.__jisuTimers = new Set();
      const _st = w.setTimeout.bind(w), _si = w.setInterval.bind(w);
      w.setTimeout = (fn, ms, ...a) => { const id = _st(() => { w.__jisuTimers.delete(id); if (!w.__jisuClosed) fn(...a); }, ms); w.__jisuTimers.add(id); return id; };
      w.setInterval = (fn, ms, ...a) => { const id = _si(() => { if (!w.__jisuClosed) fn(...a); }, ms); w.__jisuTimers.add(id); return id; };
      Object.entries(seed || {}).forEach(([k, v]) => w.localStorage.setItem(k, v));
    }
  });
  opened.push(dom.window);
  await sleep(1700);
  return { w: dom.window, errors, gemini };
}

const okReply = obj => ({ status: 200, json: { candidates: [{ content: { parts: [{ text: JSON.stringify(obj) }] } }] } });
const seedWork = () => ({
  [COMMANDS]: JSON.stringify([{ id: 'w1', target: 'inbound', kind: 'instruction', text: '오전 HH 54 TON', day: today },
    { id: 'w2', target: 'pitch', kind: 'instruction', text: '오후 3동 20 TON', day: today }]),
  'jisu-chief-gemini-key': 'AIzaTESTKEY'
});

test('스키마①: 요청에 responseJsonSchema(reply·actions 필수, type enum, 최대 5개)가 실린다', async () => {
  const p = await loadPage(seedWork());
  try {
    const w = p.w;
    w.__geminiHandler = () => okReply({ reply: '남은 작업은 **2건**입니다.', actions: [] });
    await w.jisuChief.ask('오늘 남은 작업 요약');
    await sleep(150);
    assert.equal(p.gemini.length, 1, '요청 수: ' + p.gemini.length);
    const gc = p.gemini[0].body.generationConfig;
    assert.equal(gc.responseMimeType, 'application/json');
    const s = gc.responseJsonSchema;
    assert.ok(s && s.type === 'object', 'responseJsonSchema 가 없다: ' + JSON.stringify(gc));
    assert.deepEqual(plain(s.required).sort(), ['actions', 'reply']);
    assert.equal(s.properties.actions.maxItems, 5);
    assert.deepEqual(plain(s.properties.actions.items.properties.type.enum), ['complete', 'carry', 'add_work', 'add_notice', 'add_memo']);
    assert.equal(gc.responseSchema, undefined, 'responseSchema 와 responseJsonSchema 를 함께 보내면 안 된다');
    assert.ok(/남은 작업은/.test(w.document.getElementById('cbMsgs').textContent));
    assert.equal(p.errors.length, 0, p.errors.join(' | '));
  } finally { softClose(p.w); }
});

test('스키마②: 스키마 응답으로 실행 계획을 만들고, 모르는 type 은 걸러진다', async () => {
  const p = await loadPage(seedWork());
  try {
    const w = p.w;
    w.__geminiHandler = () => okReply({ reply: '입고 HH 작업을 완료 처리할까요?', actions: [
      { type: 'complete', id: 'w1' },
      { type: 'delete_everything', id: 'w2' }
    ] });
    await w.jisuChief.ask('입고 HH 끝났어');
    await sleep(150);
    const pending = plain(w.jisuChief.getPending() || []);
    assert.equal(pending.length, 1, '실행 계획: ' + JSON.stringify(pending));
    assert.equal(pending[0].type, 'complete');
    assert.equal(pending[0].id, 'w1');
    assert.ok(w.document.querySelector('[data-cb-apply]'), '[적용 확인] 버튼이 없다');
    /* coerceChief 단위 확인 */
    const c = plain(w.jisuChiefTest.coerceChief({ reply: 3, actions: [{ type: 'carry', id: 'x' }, null, { type: 'nope' }] }));
    assert.deepEqual(c, { reply: '3', actions: [{ type: 'carry', id: 'x' }] });
    assert.equal(w.jisuChiefTest.coerceChief({ reply: '', actions: [] }), null);
    assert.equal(w.jisuChiefTest.coerceChief([1, 2]), null);
    assert.equal(p.errors.length, 0, p.errors.join(' | '));
  } finally { softClose(p.w); }
});

test('스키마③: 스키마 거절(400) → 같은 모델로 스키마 없이 1회 재시도, 다음 질문도 스키마 없이', async () => {
  const p = await loadPage(seedWork());
  try {
    const w = p.w;
    w.__geminiHandler = (body) => {
      if (body.generationConfig.responseJsonSchema) {
        return { status: 400, json: { error: { message: 'Invalid JSON payload received. Unknown name "responseJsonSchema" at \'generation_config\'' } } };
      }
      return okReply({ reply: '예전 JSON 모드로 답했습니다.', actions: [] });
    };
    await w.jisuChief.ask('오늘 남은 작업 요약');
    await sleep(150);
    assert.equal(p.gemini.length, 2, '요청 수: ' + p.gemini.length);
    assert.equal(p.gemini[0].url, p.gemini[1].url, '스키마 재시도는 같은 모델이어야 한다');
    assert.ok(p.gemini[0].body.generationConfig.responseJsonSchema);
    assert.equal(p.gemini[1].body.generationConfig.responseJsonSchema, undefined);
    assert.equal(p.gemini[1].body.generationConfig.responseMimeType, 'application/json');
    assert.ok(/예전 JSON 모드로 답했습니다/.test(w.document.getElementById('cbMsgs').textContent));
    assert.equal(w.jisuChiefTest.schemaOff(), true);
    await w.jisuChief.ask('그럼 피치는?');
    await sleep(150);
    assert.equal(p.gemini.length, 3);
    assert.equal(p.gemini[2].body.generationConfig.responseJsonSchema, undefined, '스키마를 끈 뒤에도 다시 보냈다');
    assert.equal(p.errors.length, 0, p.errors.join(' | '));
  } finally { softClose(p.w); }
});

test('스키마④: 키 오류 400 은 스키마 재시도 없이 한 번에 끝낸다', async () => {
  const p = await loadPage(seedWork());
  try {
    const w = p.w;
    w.__geminiHandler = () => ({ status: 400, json: { error: { message: 'API key not valid. Please pass a valid API key.' } } });
    await w.jisuChief.ask('오늘 남은 작업 요약');
    await sleep(150);
    assert.equal(p.gemini.length, 1, '키 오류인데 다시 불렀다: ' + p.gemini.length);
    assert.equal(w.jisuChiefTest.schemaOff(), false, '키 오류로 스키마가 꺼지면 안 된다');
    assert.ok(/API 키/.test(w.document.getElementById('cbMsgs').textContent));
    assert.equal(p.errors.length, 0, p.errors.join(' | '));
  } finally { softClose(p.w); }
});
