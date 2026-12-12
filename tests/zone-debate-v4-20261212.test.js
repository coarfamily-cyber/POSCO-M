// 실행: node --test tests/zone-debate-v4-20261212.test.js
// 2026-12-12 수뽕 님 지시 — 구역 캐릭터 자율토론 V4(무료 한도 최적화) 패치 반영.
//   V4-1 모델 우선순위 역전(gemini-3.1-flash-lite 1순위) + 일일 30회 예산 + 429 당일 회피 + 직전 토론 기억
//   V4-2 프롬프트(시간대 맥락·공정 연쇄·직전 기억·정기 순찰)
//   V4-3 requestDebateOnce 예산 가드·429 블랙리스트·기억 저장(maxOutputTokens 700)
//   V4-4 쿨다운(경고 12분·일괄 3분) + 하루 3회 정기 순찰(09:00·13:30·17:00)
// jsdom + 가짜 Firebase + 로컬 JISU 스크립트만. 운영 DB·Gemini·Web Push 로 나가지 않는다(실제 알림 금지).
const fs = require('fs');
const path = require('path');
const assert = require('assert/strict');
const { test } = require('node:test');
const { JSDOM, VirtualConsole, ResourceLoader } = require('jsdom');
require('./integration/late-noise');
const quietWindow = require('./integration/quiet-window');
const { makeFakeFirebase } = require('./integration/fakefb');
const fidb = require('fake-indexeddb');

const ROOT = path.join(__dirname, '..');
const FILE = process.argv[2] && !process.argv[2].endsWith('.test.js') ? process.argv[2] : path.join(ROOT, 'JISU', 'index.html');
const html = fs.readFileSync(FILE, 'utf8');
const sleep = ms => new Promise(r => setTimeout(r, ms));
const BUILD = (html.match(/<meta name="jisu-build" content="(\d{12})">/) || [])[1];
const today = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Seoul', year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date());
const NOW = today.slice(5, 7) + '. ' + today.slice(8, 10) + '. 09:00';

/* 시험용 고정 시각 — 2026-12-12 10:00 KST */
const BASE_MS = Date.UTC(2026, 11, 12, 1, 0, 0);
const KST = (h, m) => Date.UTC(2026, 11, 12, h - 9, m || 0, 0);

const opened = [];
function softClose(w) {
  try { w.__jisuClosed = true; } catch (_) { }
  try { (w.__jisuTimers || new Set()).forEach(id => { try { w.clearTimeout(id); w.clearInterval(id); } catch (_) { } }); } catch (_) { }
  try { (w.__jisuTimers || new Set()).clear(); } catch (_) { }
}
if (typeof test.after === 'function') test.after(async () => {
  opened.forEach(softClose); await new Promise(r => setTimeout(r, 150));
  opened.forEach(w => quietWindow.stop(w)); await new Promise(r => setTimeout(r, 100));
  quietWindow.closeAll(); await new Promise(r => setTimeout(r, 150));
});

class LocalLoader extends ResourceLoader {
  fetch(url) {
    try {
      const m = /\/POSCO-M\/JISU\/([\w.\-]+\.js)(?:\?.*)?$/.exec(String(url));
      if (m) return Promise.resolve(fs.readFileSync(path.join(ROOT, 'JISU', m[1])));
    } catch (_) { }
    return Promise.resolve(Buffer.from(''));
  }
}
function mm(w, q) {
  const min = /min-width:\s*(\d+)px/.exec(q || '');
  const max = /max-width:\s*(\d+)px/.exec(q || '');
  let m = true;
  if (min) m = m && w.innerWidth >= Number(min[1]);
  if (max) m = m && w.innerWidth <= Number(max[1]);
  return { matches: m, media: q || '', onchange: null, addListener() { }, removeListener() { }, addEventListener() { }, removeEventListener() { }, dispatchEvent() { return false; } };
}

const ADMIN_SESSION = { role: 'admin', id: '7777', sid: 'am_test', device: 'desktop', at: Date.now() };

function seedWarn() {
  return [
    { id: 'o', target: 'outbound', kind: 'instruction', text: '출고 RAS-2 10 TON', at: NOW, day: today, working: true, startedAt: NOW },
    { id: 'i', target: 'inbound', kind: 'instruction', text: '입고 SH 8 TON', at: NOW, day: today, urgent: true },
    { id: 'k', target: 'packaging-d', kind: 'instruction', text: '3동 포장 12 TON', at: NOW, day: today, carryCount: 3, origDay: '2026-12-08' }
  ];
}
function seedIdle() {
  return [{ id: 'o', target: 'outbound', kind: 'instruction', text: '출고 RAS-2 10 TON', at: NOW, day: today, working: true, startedAt: NOW }];
}

const GEM_OK = headline => JSON.stringify({
  turns: [
    { zone: 'outbound', text: '출고 먼저 빼자' },
    { zone: 'inbound', text: '원료 들어오면 바로 투입할게' },
    { zone: 'production', text: '수율부터 보자' },
    { zone: 'pitch', text: '우리는 지원 가능' }
  ],
  verdict: { headline: headline || '구역 협의 결과를 보고드립니다.', actions: ['1순위: 출고 우선', '2순위: 입고 투입', '3순위: 점검'] }
});

async function load(opt) {
  opt = opt || {};
  const errors = [];
  const vc = new VirtualConsole();
  const envOnly = m => /Not implemented: (HTMLCanvasElement\.prototype\.getContext|window\.scrollTo|navigation)/.test(m);
  vc.on('jsdomError', e => { const m = String(e.message || e); if (!envOnly(m)) errors.push('jsdom: ' + m.slice(0, 200)); });
  vc.on('error', (...a) => { const m = a.map(String).join(' '); if (!envOnly(m)) errors.push('error: ' + m.slice(0, 200)); });
  const fake = makeFakeFirebase();
  const seeds = Object.assign({
    'jisu-commands-v1': JSON.stringify(opt.idle ? seedIdle() : seedWarn()),
    'jisu-memos-v1': '[]',
    'jisu-env-log-v1': '[]',
    'jisu-env-v1': JSON.stringify({ ack: {} }),
    'jisu-gemini-key': 'test-gem-key',
    'jisu-admin-session-v1': JSON.stringify(ADMIN_SESSION)
  }, opt.seed || {});
  const dom = new JSDOM(html, {
    url: 'https://jisu.test/POSCO-M/JISU/index.html',
    runScripts: 'dangerously', pretendToBeVisual: true, virtualConsole: vc,
    resources: new LocalLoader(),
    beforeParse(w) {
      quietWindow.install(w);
      try { Object.defineProperty(w, 'innerWidth', { value: opt.width || 1920, configurable: true, writable: true }); } catch (_) { }
      w.__JISU_DEBATE_PACE = opt.pace || { type: 6, gap: 120 };
      w.__JISU_DEBATE_IGNORE_HOURS = opt.ignoreHours !== false;
      w.__JISU_DEBATE_HOUR = opt.hour == null ? 12 : opt.hour;
      /* 고정 시각 훅 — 쿨다운·기억·정기 순찰을 시험에서 결정적으로 만든다 */
      w.__JISU_DEBATE_NOW_MS = opt.nowMs || BASE_MS;
      /* 제미나이 호출 스파이 — 모델별 상태를 정할 수 있다 */
      w.__gemCalls = [];
      const gem = opt.gemini || {};
      const mkResp = st => {
        if (st === 429) return { ok: false, status: 429, json: () => Promise.resolve({}) };
        if (st === 500) return { ok: false, status: 500, json: () => Promise.resolve({}) };
        const text = typeof st === 'string' ? st : GEM_OK(opt.headline);
        return { ok: true, status: 200, json: () => Promise.resolve({ candidates: [{ content: { parts: [{ text }] } }] }) };
      };
      w.fetch = (url, init) => {
        const u = String(url);
        if (/\/api\/session$/.test(u)) {
          let b = {}; try { b = JSON.parse((init && init.body) || '{}'); } catch (_) { }
          const mode = (String(b.id) === '7777') ? 'dev' : 'admin';
          return Promise.resolve({ ok: true, status: 200, json: () => Promise.resolve({ ok: true, mode: mode, uid: 'admin:' + String(b.id || '').toLowerCase(), role: 'admin', token: 'h.p.s' }) });
        }
        if (/generativelanguage\.googleapis\.com/.test(u)) {
          const md = (/models\/([^:]+):generateContent/.exec(u) || [])[1] || '';
          w.__gemCalls.push({ md: md, body: init && init.body });
          const st = (md in gem) ? gem[md] : (opt.geminiAll || 200);
          return Promise.resolve(mkResp(st));
        }
        return Promise.resolve({ ok: true, status: 200, json: () => Promise.resolve({}), text: () => Promise.resolve('') });
      };
      w.XMLHttpRequest = class { open() { } send() { } setRequestHeader() { } addEventListener() { } };
      w.JISU_SCHEDULE_APPLY_TIME = { hour: 23, minute: 59 };
      w.firebase = fake.firebase;
      w.indexedDB = fidb.indexedDB;
      ['IDBKeyRange', 'IDBObjectStore', 'IDBIndex', 'IDBCursor', 'IDBCursorWithValue', 'IDBDatabase', 'IDBTransaction', 'IDBRequest', 'IDBOpenDBRequest', 'IDBFactory', 'IDBVersionChangeEvent'].forEach(n => { if (fidb[n]) w[n] = fidb[n]; });
      w.alert = () => { };
      w.__confirmCalls = []; w.confirm = m => { w.__confirmCalls.push(String(m)); return true; };
      w.matchMedia = q => mm(w, q);
      w.ResizeObserver = w.ResizeObserver || class { observe() { } unobserve() { } disconnect() { } };
      w.IntersectionObserver = w.IntersectionObserver || class { observe() { } unobserve() { } disconnect() { } };
      w.scrollTo = () => { };
      w.URL.createObjectURL = () => 'blob:fake-url';
      w.URL.revokeObjectURL = () => { };
      w.__jisuClosed = false; w.__jisuTimers = new Set();
      const _st = w.setTimeout.bind(w), _si = w.setInterval.bind(w);
      w.setTimeout = (fn, ms, ...a) => { const id = _st(() => { w.__jisuTimers.delete(id); if (!w.__jisuClosed) fn(...a); }, ms); w.__jisuTimers.add(id); return id; };
      w.setInterval = (fn, ms, ...a) => { const id = _si(() => { if (!w.__jisuClosed) fn(...a); }, ms); w.__jisuTimers.add(id); return id; };
      Object.entries(seeds).forEach(([k, v]) => w.localStorage.setItem(k, v));
    }
  });
  opened.push(dom.window);
  await sleep(opt.wait || 900);
  return { w: dom.window, dom, errors };
}

const dbg = w => w.__jisuZoneDebate;
const statsOf = w => (dbg(w) && dbg(w).stats()) || {};
const gemCalls = w => (w.__gemCalls || []).map(c => c.md);
const quotaOf = w => JSON.parse(w.localStorage.getItem('jisu-zone-debate-quota-v4') || 'null');
/* 토론이 끝날 때까지(running=false) 기다린다 — running 중에는 어떤 트리거도 시작하지 않는 설계 */
async function waitIdle(w, ms) {
  const end = Date.now() + (ms || 20000);
  while (Date.now() < end) {
    if (statsOf(w).running === false) return true;
    await sleep(80);
  }
  return false;
}
const memOf = w => JSON.parse(w.localStorage.getItem('jisu-zone-debate-mem-v4') || 'null');

/* ───────── ① 소스 사양(정적) ───────── */
test('① V4 소스 — 모델 1순위 역전·한도 키·상한 30·쿨다운·순찰 슬롯·maxOutputTokens 780(V5 상향)·429 회피·기억 저장', () => {
  assert.ok(BUILD, 'jisu-build 를 찾지 못했다');
  const i = html.indexOf('<script id="jisu-zone-debate-js">');
  assert.ok(i > 0, '자율토론 스크립트 블록이 없다');
  const block = html.slice(i, html.indexOf('</script>', i));
  assert.match(block, /var MODELS_FAST = \['gemini-3\.1-flash-lite', 'gemini-3\.5-flash-lite', 'gemini-2\.5-flash'\];/, '모델 우선순위가 V4 순서가 아니다');
  assert.match(block, /var QUOTA_KEY = 'jisu-zone-debate-quota-v4';/, 'QUOTA_KEY 가 없다');
  assert.match(block, /var MEM_KEY = 'jisu-zone-debate-mem-v4';/, 'MEM_KEY 가 없다');
  assert.match(block, /var PATROL_KEY = 'jisu-zone-debate-patrol-v4';/, 'PATROL_KEY 가 없다');
  assert.match(block, /var DAILY_CAP = 30;/, 'DAILY_CAP 이 30 이 아니다');
  assert.match(block, /var WARN_COOLDOWN_MS = 720000;/, '경고 쿨다운 12분이 아니다');
  assert.match(block, /var BATCH_COOLDOWN_MS = 180000;/, '일괄등록 쿨다운 3분이 아니다');
  /* requestDebateOnce — 예산 가드·429 회피·기록·기억 */
  const rdo = block.slice(block.indexOf('async function requestDebateOnce'));
  assert.match(rdo, /q\.count >= DAILY_CAP/, '일일 예산 가드가 없다');
  assert.match(rdo, /if\(q\.blocked && q\.blocked\[md\]\) continue;/, '429 모델 건너뛰기가 없다');
  assert.match(rdo, /resp\.status === 429\)\{ markModel429\(md\); continue; \}/, '429 처리·블랙리스트 등록이 없다');
  /* V5(2026-12-12)에서 결론 JSON(primaryZone·relation·promise)이 늘어 700→780 으로 상향됐다 */
  assert.match(rdo, /maxOutputTokens: 780/, 'maxOutputTokens 780 이 아니다');
  assert.match(rdo, /recordApiCall\(\);/, '호출 기록이 없다');
  assert.match(rdo, /saveDebateMem\(parsed\.verdict\.headline \|\| ''\);/, '결론 기억 저장이 없다');
  /* buildPrompt — 시간대·공정 흐름·직전 기억·순찰 */
  const bp = block.slice(block.indexOf('function buildPrompt'), block.indexOf('function pickDistinct'));
  assert.match(bp, /shiftPhaseLabel\(\)/, '시간대 맥락이 없다');
  assert.match(bp, /loadDebateMem\(\)/, '직전 기억을 읽지 않는다');
  assert.match(bp, /triggerType === 'patrol'/, '순찰 트리거 문구가 없다');
  assert.match(bp, /입고 → 생산 → 포장\(2동·3동\) → 출고/, '공정 연쇄 흐름이 없다');
  /* maybeRunDebate 쿨다운 + 순찰 인터벌 */
  const md = block.slice(block.indexOf('async function maybeRunDebate'), block.indexOf('function scheduleWarningCheck'));
  assert.match(md, /sinceLast < WARN_COOLDOWN_MS/, '경고 쿨다운 가드가 없다');
  assert.match(md, /triggerType === 'batch' && qNow\.lastAt && sinceLast < BATCH_COOLDOWN_MS/, '일괄등록 쿨다운 가드가 없다');
  assert.match(block, /if\(checkPatrolSlot\(\)\) return;/, '60초 인터벌에 순찰 체크가 없다');
  assert.match(block, /\{ id: '0900', min: 540 \}, \{ id: '1330', min: 810 \}, \{ id: '1700', min: 1020 \}/, '순찰 슬롯 3개가 아니다');
  /* V3 가드는 그대로 — 관리자 화면이 아니면 지문조차 찍지 않는다 */
  assert.ok(md.indexOf('if(!isAdminDashOpen())') < md.indexOf('rememberFp('), 'V3 관리자 가드가 사라졌다');
  /* 기존 시험 훅 보존 */
  ['__jisuZoneDebate', '__JISU_DEBATE_PACE', '__JISU_DEBATE_IGNORE_HOURS', '__JISU_DEBATE_HOUR', '__JISU_DEBATE_DEADLINE_MS'].forEach(h => {
    assert.ok(block.includes(h), '기존 시험 훅이 사라졌다: ' + h);
  });
});

/* ───────── ② 한도 헬퍼 ───────── */
test('② 한도 헬퍼 — 모델 순서 · DAILY_CAP 30 · 호출 카운트/날짜 넘김 리셋 · 429 당일 블랙리스트', async () => {
  const p = await load({});
  const w = p.w;
  try {
    assert.deepEqual(p.errors, [], p.errors.join(' | '));
    const d = dbg(w);
    assert.deepEqual(Array.from(d.modelsFast), ['gemini-3.1-flash-lite', 'gemini-3.5-flash-lite', 'gemini-2.5-flash'], '모델 순서가 V4 가 아니다');
    assert.equal(d.dailyCap, 30, 'DAILY_CAP 이 30 이 아니다');
    assert.equal(d.warnCooldownMs, 720000, '경고 쿨다운이 12분이 아니다');
    assert.equal(d.batchCooldownMs, 180000, '일괄등록 쿨다운이 3분이 아니다');
    /* 처음엔 오늘 날짜의 0회 */
    let q = d.loadQuota();
    assert.equal(q.count, 0, '처음 카운트가 0 이 아니다');
    assert.equal(q.day, w.jisuKstYmd(new Date(d.nowMs())), '한도 기준 날짜가 KST 오늘이 아니다');
    d.recordApiCall(); d.recordApiCall();
    q = d.loadQuota();
    assert.equal(q.count, 2, '호출 카운트가 늘지 않았다');
    assert.ok(q.lastAt > 0, '마지막 호출 시각이 없다');
    /* 429 → 그 모델만 당일 차단, 다른 모델은 살아 있다 */
    d.markModel429('gemini-3.1-flash-lite');
    q = d.loadQuota();
    assert.ok(q.blocked['gemini-3.1-flash-lite'], '429 모델이 차단되지 않았다');
    assert.ok(!q.blocked['gemini-3.5-flash-lite'], '다른 모델까지 차단됐다');
    /* 날짜가 바뀌면 카운트·차단 모두 초기화 */
    w.__JISU_DEBATE_NOW_MS = Date.UTC(2026, 11, 13, 1, 0, 0);
    q = d.loadQuota();
    assert.equal(q.count, 0, '날짜가 바뀌어도 카운트가 남아 있다');
    assert.deepEqual(Object.keys(q.blocked), [], '날짜가 바뀌어도 429 차단이 남아 있다');
  } finally { softClose(w); }
});

/* ───────── ③ 일일 예산 30회 ───────── */
test('③ 일일 30회를 다 쓰면 제미나이를 부르지 않고 로컬 폴백으로 넘어간다(API 0회)', async () => {
  const day = '2026-12-12';
  const p = await load({ seed: { 'jisu-zone-debate-quota-v4': JSON.stringify({ day: day, count: 30, lastAt: BASE_MS, blocked: {} }) }, idle: true });
  const w = p.w;
  try {
    assert.deepEqual(p.errors, [], p.errors.join(' | '));
    const d = dbg(w);
    const state = d.collectZoneState();
    const before = d.stats().fallbacks;
    const out = await d.requestDebateOnce(state, 'patrol', 0);
    assert.equal(gemCalls(w).length, 0, '예산을 다 썼는데 제미나이를 호출했다: ' + gemCalls(w).join(','));
    assert.ok(out && out.turns.length >= 3, '로컬 폴백 대화가 없다');
    assert.equal(d.stats().fallbacks, before + 1, '폴백 카운트가 늘지 않았다');
    /* 예산이 남아 있으면 다시 호출한다 */
    d.saveQuota({ day: day, count: 1, lastAt: 0, blocked: {} });
    w.__gemCalls.length = 0;
    const out2 = await d.requestDebateOnce(state, 'patrol', 0);
    assert.equal(gemCalls(w).length, 1, '예산이 남았는데 호출하지 않았다');
    assert.ok(out2 && out2.verdict, '정상 응답이 버려졌다');
    const q = quotaOf(w);
    assert.equal(q.count, 2, '성공 호출이 카운트되지 않았다');
  } finally { softClose(w); }
});

/* ───────── ④ 429 모델 당일 회피 ───────── */
test('④ 1순위가 429 면 그 모델만 당일 차단하고 2순위로 성공, 다음 호출은 1순위를 건너뛴다', async () => {
  const p = await load({
    idle: true,
    gemini: { 'gemini-3.1-flash-lite': 429, 'gemini-3.5-flash-lite': 200 },
    headline: '2순위 모델이 만든 결론입니다.'
  });
  const w = p.w;
  try {
    assert.deepEqual(p.errors, [], p.errors.join(' | '));
    const d = dbg(w);
    const state = d.collectZoneState();
    const out = await d.requestDebateOnce(state, 'patrol', 0);
    assert.deepEqual(gemCalls(w), ['gemini-3.1-flash-lite', 'gemini-3.5-flash-lite'], '429 뒤 2순위로 넘어가지 않았다: ' + gemCalls(w).join(','));
    assert.equal(out.verdict.headline, '2순위 모델이 만든 결론입니다.', '2순위 응답이 쓰이지 않았다');
    assert.ok(quotaOf(w).blocked['gemini-3.1-flash-lite'], '429 모델이 당일 차단되지 않았다');
    assert.equal(quotaOf(w).count, 1, '성공 1회만 카운트되어야 한다');
    /* 다음 호출 — 차단된 1순위는 아예 부르지 않는다 */
    w.__gemCalls.length = 0;
    await d.requestDebateOnce(state, 'patrol', 0);
    assert.deepEqual(gemCalls(w), ['gemini-3.5-flash-lite'], '차단된 모델을 다시 불렀다: ' + gemCalls(w).join(','));
    /* 기억도 한 번만 쌓인다 */
    assert.equal((memOf(w).items || []).length, 2, '결론 기억이 2회로 유지되지 않았다: ' + JSON.stringify(memOf(w)));
  } finally { softClose(w); }
});

/* ───────── ⑤ 직전 토론 기억 ───────── */
test('⑤ 직전 토론 기억 — 최근 2회만 남기고 프롬프트에 이어붙이며 날짜가 바뀌면 비운다', async () => {
  const p = await load({ idle: true });
  const w = p.w;
  try {
    assert.deepEqual(p.errors, [], p.errors.join(' | '));
    const d = dbg(w);
    assert.deepEqual(Array.from(d.loadDebateMem()), [], '처음부터 기억이 있다');
    d.saveDebateMem('첫 번째 결론');
    d.saveDebateMem('두 번째 결론');
    d.saveDebateMem('세 번째 결론');
    const items = Array.from(d.loadDebateMem());
    assert.equal(items.length, 2, '최근 2회로 유지되지 않았다');
    assert.ok(/두 번째 결론/.test(items[0]) && /세 번째 결론/.test(items[1]), '최근 2회가 아니다: ' + items.join(' / '));
    assert.match(items[0], /^\d{2}:\d{2} 결론: /, '시각이 붙지 않았다: ' + items[0]);
    /* 프롬프트에 직전 기억이 들어간다 */
    const prompt = d.buildPrompt(d.collectZoneState(), 'warning', 0);
    assert.match(prompt, /직전 토론 기억\(같은 말 반복 금지, 이어서 대화\)/, '프롬프트에 직전 기억 안내가 없다');
    assert.match(prompt, /세 번째 결론/, '프롬프트에 기억 내용이 없다');
    /* 날짜가 바뀌면 기억은 비운다 */
    w.__JISU_DEBATE_NOW_MS = Date.UTC(2026, 11, 13, 1, 0, 0);
    assert.deepEqual(Array.from(d.loadDebateMem()), [], '날짜가 바뀌어도 기억이 남아 있다');
  } finally { softClose(w); }
});

/* ───────── ⑥ 쿨다운 ───────── */
test('⑥ 쿨다운 — 경고는 12분, 일괄등록은 3분 안에 다시 시작하지 않는다', async () => {
  const p = await load({});
  const w = p.w;
  try {
    assert.deepEqual(p.errors, [], p.errors.join(' | '));
    const d = dbg(w);
    const day = w.jisuKstYmd(new Date(d.nowMs()));
    /* 방금 호출한 상태 — 경고(새 지문)도 12분 안이면 시작하지 않는다 */
    d.saveQuota({ day: day, count: 1, lastAt: d.nowMs() - 60000, blocked: {} });
    w.localStorage.setItem(d.fpKey, 'other-fp');
    let before = d.stats().started;
    await d.maybeRunDebate('warning', 0);
    assert.equal(d.stats().started, before, '쿨다운 12분 안인데 경고 토론이 시작됐다');
    /* 12분이 지나면 시작한다 */
    d.saveQuota({ day: day, count: 1, lastAt: d.nowMs() - (d.warnCooldownMs + 5000), blocked: {} });
    before = d.stats().started;
    await d.maybeRunDebate('warning', 0);
    assert.equal(d.stats().started, before + 1, '쿨다운이 지났는데 경고 토론이 시작되지 않았다');
    assert.ok(await waitIdle(w), '경고 토론이 끝나지 않았다');
    /* 일괄등록 — 3분 안이면 막고, 지나면 시작 */
    d.saveQuota({ day: day, count: 2, lastAt: d.nowMs() - 60000, blocked: {} });
    before = d.stats().started;
    await d.maybeRunDebate('batch', 2);
    assert.equal(d.stats().started, before, '쿨다운 3분 안인데 일괄등록 토론이 시작됐다');
    d.saveQuota({ day: day, count: 2, lastAt: d.nowMs() - (d.batchCooldownMs + 5000), blocked: {} });
    before = d.stats().started;
    await d.maybeRunDebate('batch', 2);
    assert.equal(d.stats().started, before + 1, '쿨다운이 지났는데 일괄등록 토론이 시작되지 않았다');
  } finally { softClose(w); }
});

/* ───────── ⑦ 정기 순찰 ───────── */
test('⑦ 정기 순찰 — 09:00·13:30·17:00 각 1회, 경고가 0건이어도 시작하고 같은 슬롯은 반복하지 않는다', async () => {
  const p = await load({ idle: true, nowMs: KST(9, 0) });
  const w = p.w;
  try {
    assert.deepEqual(p.errors, [], p.errors.join(' | '));
    const d = dbg(w);
    const st = d.collectZoneState();
    assert.equal(st.alerts.length, 0, '경고가 0건이어야 하는 시험이다');
    /* 관리자 화면이면 경고 0건에서도 순찰이 시작된다(막히지 않는다) */
    let before = d.stats().started;
    await d.maybeRunDebate('patrol', 0);
    assert.equal(d.stats().started, before + 1, '경고 0건일 때 순찰이 막혔다');
    assert.ok(await waitIdle(w), '순찰 토론이 끝나지 않았다');
    /* 09:00 슬롯 — 1회만 */
    w.__JISU_DEBATE_NOW_MS = KST(9, 3);
    const s1 = d.checkPatrolSlot();
    const patrol1 = JSON.parse(w.localStorage.getItem('jisu-zone-debate-patrol-v4') || '{}');
    assert.equal(s1, true, '09:00 슬롯이 잡히지 않았다');
    assert.ok(patrol1.done && patrol1.done['0900'], '09:00 완료 표시가 없다');
    assert.equal(patrol1.day, w.jisuKstYmd(new Date(KST(9, 3))), '순찰 기준 날짜가 다르다');
    /* 같은 슬롯은 다시 잡지 않는다 */
    assert.equal(d.checkPatrolSlot(), false, '같은 슬롯이 반복 실행됐다');
    assert.ok(await waitIdle(w), '09:00 순찰 토론이 끝나지 않았다');
    /* 13:30 슬롯은 따로 1회 */
    w.__JISU_DEBATE_NOW_MS = KST(13, 31);
    assert.equal(d.checkPatrolSlot(), true, '13:30 슬롯이 잡히지 않았다');
    assert.equal(d.checkPatrolSlot(), false, '13:30 슬롯이 반복됐다');
    assert.ok(await waitIdle(w), '13:30 순찰 토론이 끝나지 않았다');
    /* 17:00 슬롯 */
    w.__JISU_DEBATE_NOW_MS = KST(17, 2);
    assert.equal(d.checkPatrolSlot(), true, '17:00 슬롯이 잡히지 않았다');
    assert.equal(d.checkPatrolSlot(), false, '17:00 슬롯이 반복됐다');
    assert.ok(await waitIdle(w), '17:00 순찰 토론이 끝나지 않았다');
    /* 슬롯 밖(±10분 창 밖)은 잡지 않는다 */
    w.__JISU_DEBATE_NOW_MS = KST(13, 45);
    const saved = JSON.parse(w.localStorage.getItem('jisu-zone-debate-patrol-v4'));
    saved.done = {}; w.localStorage.setItem('jisu-zone-debate-patrol-v4', JSON.stringify(saved));
    assert.equal(d.checkPatrolSlot(), false, '슬롯 밖인데 순찰이 잡혔다');
    /* 날짜가 바뀌면 슬롯 기록은 초기화 */
    w.__JISU_DEBATE_NOW_MS = Date.UTC(2026, 11, 13, 0, 1, 0); /* 12-13 09:01 KST */
    assert.equal(d.checkPatrolSlot(), true, '다음 날 09:00 슬롯이 잡히지 않았다');
  } finally { softClose(w); }
});

/* ───────── ⑧ 순찰 폴백 문구 ───────── */
test('⑧ 순찰 폴백 — 경고 문구("터지기 직전") 대신 점검 어조로 채우고 결론도 순찰 보고다', async () => {
  const p = await load({ idle: true, nowMs: KST(13, 30) });
  const w = p.w;
  try {
    assert.deepEqual(p.errors, [], p.errors.join(' | '));
    const d = dbg(w);
    const st = d.collectZoneState();
    const out = d.buildLocalFallback(st, 'patrol');
    assert.ok(out.turns.length >= 4, '순찰 폴백 대화가 4턴 미만이다');
    const all = out.turns.map(t => t.text).join(' ');
    assert.equal(all.includes('터지기 직전'), false, '순찰인데 경고 문구가 나왔다');
    assert.match(out.verdict.headline, /정기 순찰/, '순찰 결론 문구가 아니다');
    assert.equal(out.verdict.actions.length, 3, '우선순위 3개가 아니다');
    /* 프롬프트도 순찰 문구를 쓴다 */
    const prompt = d.buildPrompt(st, 'patrol', 0);
    assert.match(prompt, /정기 순찰 체크 시점/, '순찰 프롬프트가 아니다');
    assert.match(prompt, /현재 시간대 맥락: 중간 점검/, '시간대 맥락(13:30 → 중간 점검)이 다르다');
  } finally { softClose(w); }
});
