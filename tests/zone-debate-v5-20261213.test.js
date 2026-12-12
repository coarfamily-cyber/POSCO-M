// 실행: node --test tests/zone-debate-v5-20261213.test.js
// 2026-12-12 수뽕 님 지시 — 구역 캐릭터 자율토론 V5(추가 진화) 패치를 V4 위에 적층 반영.
//   V5-1 현장 실데이터 주입(핵심 미완료 작업·미확인 특이사항) · 캐릭터 관계도 메모리 · 약속 이행 추적
//   V5-2 buildPrompt(interject 지시·deepText·relText·promiseText·primaryZone/relation/promise JSON)
//   V5-3 requestDebateOnce(maxOutputTokens 780 · saveRelation · savePromise · primaryZone 보강)
//   V5-4 결론 카드 원클릭 버튼 [구역 열기]·[1순위 특이사항 저장] + #cbMsgs 위임 리스너
//   V5-5 window.jisuDebateInterject(쿨다운 건너뜀 · DAILY_CAP 엄수)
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
const BASE_MS = Date.UTC(2026, 11, 12, 1, 0, 0);   /* 2026-12-12 10:00 KST */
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

const GEM_JSON = extra => JSON.stringify(Object.assign({
  turns: [
    { zone: 'outbound', text: '출고 먼저 빼자' },
    { zone: 'inbound', text: '원료 들어오면 바로 투입할게' },
    { zone: 'production', text: '수율부터 보자' },
    { zone: 'pitch', text: '우리는 지원 가능' }
  ],
  verdict: { headline: '구역 협의 결과를 보고드립니다.', actions: ['1순위: 출고 L1 18t 마감 전 해소', '2순위: 입고 투입', '3순위: 점검'] }
}, extra || {}));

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
    'jisu-memos-v1': JSON.stringify(opt.memos || []),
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
      w.__JISU_DEBATE_NOW_MS = opt.nowMs || BASE_MS;
      w.__gemCalls = [];
      const gemResp = opt.gemResp || GEM_JSON(opt.gemExtra);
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
          return Promise.resolve({ ok: true, status: 200, json: () => Promise.resolve({ candidates: [{ content: { parts: [{ text: gemResp }] } }] }) });
        }
        return Promise.resolve({ ok: true, status: 200, json: () => Promise.resolve({}), text: () => Promise.resolve('') });
      };
      w.XMLHttpRequest = class { open() { } send() { } setRequestHeader() { } addEventListener() { } };
      w.JISU_SCHEDULE_APPLY_TIME = { hour: 23, minute: 59 };
      w.firebase = fake.firebase;
      w.indexedDB = fidb.indexedDB;
      ['IDBKeyRange', 'IDBObjectStore', 'IDBIndex', 'IDBCursor', 'IDBCursorWithValue', 'IDBDatabase', 'IDBTransaction', 'IDBRequest', 'IDBOpenDBRequest', 'IDBFactory', 'IDBVersionChangeEvent'].forEach(n => { if (fidb[n]) w[n] = fidb[n]; });
      w.alert = () => { };
      w.confirm = () => true;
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
const promptOf = w => { const c = (w.__gemCalls || [])[0]; if (!c) return ''; try { return JSON.parse(c.body).contents[0].parts[0].text; } catch (_) { return ''; } };
async function waitIdle(w, ms) {
  const end = Date.now() + (ms || 20000);
  while (Date.now() < end) {
    if (statsOf(w).running === false) return true;
    await sleep(80);
  }
  return false;
}

/* ───────── ① 소스 사양(정적) ───────── */
test('① V5 소스 — 실데이터·관계도·약속 헬퍼 · 프롬프트 확장 · 780토큰 · 결론 버튼 · 관리자 개입', () => {
  assert.ok(BUILD, 'jisu-build 를 찾지 못했다');
  const i = html.indexOf('<script id="jisu-zone-debate-js">');
  const block = html.slice(i, html.indexOf('</script>', i));
  ['var REL_KEY = \'jisu-zone-debate-rel-v5\';', 'var PROMISE_KEY = \'jisu-zone-debate-promise-v5\';', 'var pendingDirective = \'\';',
    'function normalizeZoneKey', 'function collectDeepContext', 'function loadRelations', 'function saveRelation',
    'function loadPromise', 'function savePromise', 'function evaluatePromise'].forEach(s => {
      assert.ok(block.includes(s), 'V5 헬퍼가 없다: ' + s);
    });
  /* 헬퍼는 shiftPhaseLabel 바로 뒤 */
  assert.ok(block.indexOf('var REL_KEY') > block.indexOf('function shiftPhaseLabel'), 'V5 헬퍼가 shiftPhaseLabel 뒤에 없다');
  /* V4 위 적층 — V4 요소가 그대로 */
  assert.match(block, /var MODELS_FAST = \['gemini-3\.1-flash-lite', 'gemini-3\.5-flash-lite', 'gemini-2\.5-flash'\];/, 'V4 모델 순서가 사라졌다');
  assert.match(block, /var DAILY_CAP = 30;/, 'V4 일일 상한이 사라졌다');
  /* buildPrompt V5 */
  const bp = block.slice(block.indexOf('function buildPrompt'), block.indexOf('function pickDistinct'));
  ['triggerType === \'interject\'', 'var deepText = collectDeepContext();', 'var relText =', 'var promiseText = evaluatePromise(state);',
    '"primaryZone":"outbound"', '"relation":{', '"promise":{'].forEach(s => assert.ok(bp.includes(s), 'V5 프롬프트 요소가 없다: ' + s));
  assert.match(bp, /if\(triggerType === 'interject'\) pendingDirective = '';/, '지시 문구를 한 번 쓴 뒤 비우지 않는다');
  /* requestDebateOnce V5 */
  const rdo = block.slice(block.indexOf('async function requestDebateOnce'), block.indexOf('function clearZoneBubbles'));
  assert.match(rdo, /maxOutputTokens: 780/, 'maxOutputTokens 780 이 아니다');
  assert.match(rdo, /saveRelation\(parsed\.relation\);/, '관계도 저장이 없다');
  assert.match(rdo, /savePromise\(parsed\.promise\);/, '약속 저장이 없다');
  assert.match(rdo, /parsed\.verdict\.primaryZone = state\.alerts\[0\]\.key;/, 'primaryZone 보강이 없다');
  assert.match(rdo, /q\.count >= DAILY_CAP/, 'DAILY_CAP 가드가 사라졌다');
  /* conclusionHtml + 위임 리스너 */
  const ch = block.slice(block.indexOf('var ZONE_KR'), block.indexOf('function overlayBusy'));
  assert.match(ch, /var ZONE_KR = \{/, 'ZONE_KR 이 없다');
  assert.match(ch, /data-debate-goto="/, '[구역 열기] 버튼이 없다');
  assert.match(ch, /data-debate-memo="/, '[1순위 특이사항 저장] 버튼이 없다');
  assert.match(ch, /function bindConclusionActions/, '위임 리스너가 없다');
  assert.match(ch, /getElementById\('cbMsgs'\)/, '#cbMsgs 에 붙지 않는다');
  /* 실제 앱 함수와 연결 */
  ['jisuOpenZoneFromSidebar', 'jisuMemoRender', 'jisuCmdRender', 'jisuStateRefresh'].forEach(fn => {
    assert.ok(ch.includes('window.' + fn), '결론 버튼이 앱 함수와 연결되지 않았다: ' + fn);
    assert.ok(html.includes('window.' + fn + '=') || html.includes('window.' + fn + ' ='), '앱에 없는 함수를 부른다: ' + fn);
  });
  /* 관리자 개입 + 진단 확장 */
  assert.match(block, /window\.jisuDebateInterject = function\(text\)\{/, 'window.jisuDebateInterject 가 없다');
  assert.match(block, /interject: window\.jisuDebateInterject,/, '__jisuZoneDebate.interject 가 없다');
  assert.match(block, /quota: loadQuota,/, '__jisuZoneDebate.quota 가 없다');
  assert.match(block, /relations: loadRelations,/, '__jisuZoneDebate.relations 가 없다');
  assert.match(block, /promise: loadPromise,/, '__jisuZoneDebate.promise 가 없다');
  assert.match(block, /interject\(관리자 한 줄 개입\)는 쿨다운을 건너뛰되/, '개입 쿨다운 예외 주석이 없다');
  assert.match(block, /pendingDirective = '';\s+\/\* 관리자 지시는 이번 토론 한 번만/, '토론 끝에 지시를 비우지 않는다');
});

/* ───────── ② 현장 실데이터 주입 ───────── */
test('② 현장 실데이터 — 긴급·이월 상위 3건과 미확인 특이사항 최신 2건이 프롬프트에 실제 문구로 들어간다', async () => {
  const p = await load({
    memos: [
      { id: 'm1', target: 'inbound', text: '입고 팔레트 파손', at: NOW, day: today, ack: false },
      { id: 'm2', target: 'pitch', text: '피치 롤러 소음', at: NOW, day: today, ack: false },
      { id: 'm3', target: 'outbound', text: '확인済み 건', at: NOW, day: today, ack: true }
    ]
  });
  const w = p.w;
  try {
    assert.deepEqual(p.errors, [], p.errors.join(' | '));
    const d = dbg(w);
    const deep = d.collectDeepContext();
    assert.match(deep, /핵심 미완료 작업:/, '핵심 미완료 작업 줄이 없다');
    assert.match(deep, /\[긴급\]inbound: 입고 SH 8 TON/, '긴급 작업이 그대로 들어가지 않았다: ' + deep);
    assert.match(deep, /이월3일/, '이월 일수가 표시되지 않았다: ' + deep);
    assert.match(deep, /미확인 특이사항:/, '미확인 특이사항 줄이 없다');
    assert.match(deep, /피치 롤러 소음/, '미확인 특이사항이 들어가지 않았다');
    assert.equal(deep.includes('확인済み 건'), false, '확인된 특이사항까지 들어갔다');
    const prompt = d.buildPrompt(d.collectZoneState(), 'warning', 0);
    assert.match(prompt, /핵심 미완료 작업:/, '프롬프트에 실데이터가 없다');
    assert.match(prompt, /미확인 특이사항:/, '프롬프트에 특이사항이 없다');
  } finally { softClose(w); }
});

/* ───────── ③ 관계도·약속 저장 ───────── */
test('③ 관계도 — 구역 별칭을 7구역으로 정규화해 쌓고 최근 2건만 프롬프트에 넣는다', async () => {
  const p = await load({});
  const w = p.w;
  try {
    assert.deepEqual(p.errors, [], p.errors.join(' | '));
    const d = dbg(w);
    assert.equal(d.normalizeZoneKey('production-a'), 'production', '생산 A~H 가 생산으로 정규화되지 않는다');
    assert.equal(d.normalizeZoneKey('outbound:inbound'), 'outbound', 'outbound: 하위 키가 정규화되지 않는다');
    assert.equal(d.normalizeZoneKey('nope'), '', '모르는 구역이 통과했다');
    d.saveRelation({ from: 'packaging', to: 'outbound', type: 'help', note: '포장 지원' });
    d.saveRelation({ from: 'inbound', to: 'inbound', type: 'help' });
    d.saveRelation({ from: 'pitch', to: 'production-h', type: 'clash', note: '라인 충돌' });
    d.saveRelation({ from: 'environment', to: 'packaging-d', type: 'help' });
    d.saveRelation({ from: 'packaging-d', to: 'production', type: 'help', note: '라인 지원' });
    const rels = Array.from(d.relations());
    assert.equal(rels.length, 2, '최근 2건만 남지 않았다: ' + rels.join(' / '));
    assert.match(rels[0], /^environment→packaging-d\(협조\)$/, '관계 표기가 다르다: ' + rels[0]);
    assert.match(rels[1], /^packaging-d→production\(협조: 라인 지원\)$/, '최신 관계가 아니다: ' + rels[1]);
    const relAll = JSON.parse(w.localStorage.getItem(d.relKey));
    assert.equal(relAll.items.length, 4, '저장은 최근 4건까지 유지해야 한다(같은 구역 건은 버림): ' + JSON.stringify(relAll));
    assert.equal(relAll.items.some(r => r.indexOf('inbound→inbound') >= 0), false, '같은 구역 관계가 저장됐다');
    const prompt = d.buildPrompt(d.collectZoneState(), 'warning', 0);
    assert.match(prompt, /최근 캐릭터 관계도\(팀워크·케미 반영\):/, '프롬프트에 관계도가 없다');
    assert.match(prompt, /environment→packaging-d\(협조\)/, '프롬프트에 최근 관계가 없다');
    assert.match(prompt, /packaging-d→production\(협조: 라인 지원\)/, '프롬프트에 최신 관계가 없다');
  } finally { softClose(w); }
});

/* ───────── ④ 약속 이행 추적 ───────── */
test('④ 약속 추적 — 저장한 약속을 구역 상태와 대조해 미해소(2단계 독촉)/달성(칭찬)을 가른다', async () => {
  const p = await load({});
  const w = p.w;
  try {
    assert.deepEqual(p.errors, [], p.errors.join(' | '));
    const d = dbg(w);
    const st = d.collectZoneState();
    assert.equal(d.promise(), null, '처음부터 약속이 있다');
    d.savePromise({ zone: 'inbound:x', goal: '오전 중 입고 8톤 하차 완료' });
    const pr = d.promise();
    assert.equal(pr.zone, 'inbound', '약속 구역이 정규화되지 않았다');
    assert.match(pr.goal, /오전 중 입고 8톤 하차 완료/, '약속 내용이 저장되지 않았다');
    assert.match(d.evaluatePromise(st), /직전 약속 미해소\(2단계 독촉 필요\)/, '경고 구역인데 미해소로 잡히지 않았다');
    /* 대기(idle) 구역 약속은 달성으로 본다 */
    d.savePromise({ zone: 'pitch', goal: '피치 잔량 정리' });
    assert.match(d.evaluatePromise(st), /직전 약속 달성\(칭찬·격려\)/, '대기 구역인데 달성으로 잡히지 않았다');
    const prompt = d.buildPrompt(st, 'warning', 0);
    assert.match(prompt, /직전 약속 달성\(칭찬·격려\)/, '프롬프트에 약속 점검이 없다');
    /* 날짜가 바뀌면 약속은 사라진다 */
    w.__JISU_DEBATE_NOW_MS = Date.UTC(2026, 11, 13, 1, 0, 0);
    assert.equal(d.promise(), null, '날짜가 바뀌어도 약속이 남아 있다');
  } finally { softClose(w); }
});

/* ───────── ⑤ primaryZone 보강 + 결론 카드 버튼 ───────── */
test('⑤ 결론 카드 — primaryZone 이 없으면 1순위 경고 구역으로 보강되고, 버튼 두 개가 실제로 동작한다', async () => {
  const p = await load({});
  const w = p.w;
  try {
    assert.deepEqual(p.errors, [], p.errors.join(' | '));
    const d = dbg(w);
    const st = d.collectZoneState();
    assert.ok(st.alerts.length > 0, '경고가 있어야 하는 시험이다');
    const out = await d.requestDebateOnce(st, 'warning', 0);
    assert.equal(out.verdict.primaryZone, st.alerts[0].key, 'primaryZone 이 1순위 경고 구역으로 보강되지 않았다');
    /* 결론 카드 HTML — 구역 열기 + 특이사항 저장 */
    const card = d.conclusionHtml(out.verdict);
    assert.match(card, /data-debate-goto="inbound"/, '구역 열기 버튼의 구역이 다르다: ' + card);
    assert.match(card, /입고 열기/, '구역 한글 이름 버튼이 아니다');
    assert.match(card, /data-debate-memo="출고 L1 18t 마감 전 해소"/, '1순위 문구가 버튼에 실리지 않았다');
    assert.match(card, /1순위 특이사항 저장/, '저장 버튼 이름이 없다');
    /* 실제 클릭 — 앱 함수 확인 */
    assert.equal(typeof w.jisuOpenZoneFromSidebar, 'function', '앱에 구역 이동 함수가 없다');
    assert.equal(typeof w.jisuMemoRender, 'function', '앱에 특이사항 렌더 함수가 없다');
    assert.equal(typeof w.jisuStateRefresh, 'function', '앱에 상태 갱신 함수가 없다');
    let openedZone = '';
    const origOpen = w.jisuOpenZoneFromSidebar;
    w.jisuOpenZoneFromSidebar = k => { openedZone = k; };
    const msgs = w.document.getElementById('cbMsgs');
    assert.ok(msgs, '#cbMsgs 가 없다');
    msgs.innerHTML = card;
    msgs.querySelector('[data-debate-goto]').dispatchEvent(new w.MouseEvent('click', { bubbles: true, cancelable: true }));
    assert.equal(openedZone, 'inbound', '[구역 열기] 가 구역 이동을 부르지 않았다');
    /* 특이사항 저장 */
    const before = JSON.parse(w.localStorage.getItem('jisu-memos-v1') || '[]').length;
    const btnMemo = msgs.querySelector('[data-debate-memo]');
    btnMemo.dispatchEvent(new w.MouseEvent('click', { bubbles: true, cancelable: true }));
    await sleep(60);
    const after = JSON.parse(w.localStorage.getItem('jisu-memos-v1') || '[]');
    assert.equal(after.length, before + 1, '특이사항이 저장되지 않았다');
    const rec = after[after.length - 1];
    assert.equal(rec.target, 'inbound', '저장된 특이사항 구역이 다르다');
    assert.match(rec.text, /^\[비서실장 결론\] 출고 L1 18t 마감 전 해소$/, '저장 문구가 다르다: ' + rec.text);
    assert.ok(rec.day && rec.at, '저장 기록에 날짜·시각이 없다');
    assert.equal(btnMemo.disabled, true, '저장 뒤 버튼이 잠기지 않았다');
    assert.match(btnMemo.textContent, /특이사항 저장됨/, '저장 완료 표시가 없다');
    /* 사이드바 미확인 특이사항(HOME)에도 바로 반영된다 */
    assert.ok(w.document.querySelector('#cmdList .home-memo'), '사이드바 미확인 특이사항 상자가 없다');
    assert.match(w.document.querySelector('#cmdList .home-memo').textContent, /비서실장 결론/, '사이드바에 저장한 특이사항이 보이지 않는다');
    w.jisuOpenZoneFromSidebar = origOpen;
  } finally { softClose(w); }
});

/* ───────── ⑥ 관리자 한 줄 개입 ───────── */
test('⑥ 한 줄 개입 — 쿨다운을 건너뛰고 즉시 재조정 토론, 지시는 한 번만 쓰고 비워진다', async () => {
  const p = await load({});
  const w = p.w;
  try {
    assert.deepEqual(p.errors, [], p.errors.join(' | '));
    const d = dbg(w);
    const day = w.jisuKstYmd(new Date(d.nowMs()));
    /* 방금 호출해 경고 쿨다운이 걸린 상태 */
    d.saveQuota({ day: day, count: 1, lastAt: d.nowMs() - 60000, blocked: {} });
    let before = d.stats().started;
    const ok = w.jisuDebateInterject('출고 L1 18t 오후 3시 전 최우선 처리');
    assert.equal(ok, true, 'jisuDebateInterject 가 false 를 돌려줬다');
    await sleep(200);
    assert.equal(d.stats().started, before + 1, '쿨다운 중인데 개입 토론이 시작되지 않았다');
    const prompt = promptOf(w);
    assert.match(prompt, /소장\(관리자\)의 즉시 지시가 내려졌습니다/, '개입 트리거 문구가 없다');
    assert.match(prompt, /출고 L1 18t 오후 3시 전 최우선 처리/, '지시 내용이 프롬프트에 없다');
    assert.equal(d.pendingDirective(), '', '지시가 프롬프트 뒤에도 남아 있다');
    /* 다음 경고 토론에는 지시가 새어들지 않는다 */
    assert.ok(await waitIdle(w), '개입 토론이 끝나지 않았다');
    w.__gemCalls.length = 0;
    d.saveQuota({ day: day, count: 2, lastAt: d.nowMs() - (d.warnCooldownMs + 5000), blocked: {} });
    w.localStorage.setItem(d.fpKey, 'other-fp');
    await d.maybeRunDebate('warning', 0);
    await sleep(120);
    const p2 = promptOf(w);
    assert.ok(p2, '경고 토론이 프롬프트를 만들지 않았다');
    assert.equal(p2.includes('최우선 처리'), false, '앞선 지시가 다음 토론에 새어들었다');
  } finally { softClose(w); }
});

/* ───────── ⑦ 개입도 DAILY_CAP 은 지킨다 ───────── */
test('⑦ 한 줄 개입도 일일 30회 상한은 지킨다 — 상한이면 API 0회로 로컬 폴백만 돌린다', async () => {
  const p = await load({ seed: { 'jisu-zone-debate-quota-v4': JSON.stringify({ day: '2026-12-12', count: 30, lastAt: BASE_MS, blocked: {} }) } });
  const w = p.w;
  try {
    assert.deepEqual(p.errors, [], p.errors.join(' | '));
    const d = dbg(w);
    const before = d.stats().started;
    const fb = d.stats().fallbacks;
    assert.equal(w.jisuDebateInterject('피치 잔량 오늘 안에 정리'), true, '개입 호출이 실패했다');
    await sleep(250);
    assert.equal(d.stats().started, before + 1, '상한이어도 토론(로컬 폴백)은 시작되어야 한다');
    assert.equal((w.__gemCalls || []).length, 0, '상한을 넘었는데 제미나이를 호출했다');
    assert.equal(d.stats().fallbacks, fb + 1, '로컬 폴백으로 넘어가지 않았다');
    const bubbles = w.document.querySelectorAll('.hz-debate-bubble');
    assert.ok(bubbles.length > 0, '개입 폴백 말풍선이 없다');
  } finally { softClose(w); }
});

/* ───────── ⑧ 토론 중 개입은 버리지 않고 끝난 뒤 이어서 실행 ───────── */
test('⑧ 한 줄 개입 — 이미 토론 중이면 지시를 보류했다가 그 토론이 끝난 뒤 재조정 토론을 이어서 한다', async () => {
  const p = await load({});
  const w = p.w;
  try {
    assert.deepEqual(p.errors, [], p.errors.join(' | '));
    const d = dbg(w);
    const day = w.jisuKstYmd(new Date(d.nowMs()));
    d.saveQuota({ day: day, count: 1, lastAt: d.nowMs() - (d.warnCooldownMs + 5000), blocked: {} });
    w.localStorage.setItem(d.fpKey, 'other-fp-2');
    const before = d.stats().started;
    const running = d.maybeRunDebate('warning', 0);
    await sleep(150);
    assert.equal(d.stats().running, true, '경고 토론이 시작되지 않았다');
    assert.equal(w.jisuDebateInterject('출고 3번 라인 먼저 비워줘'), true, '개입 호출이 실패했다');
    assert.equal(d.pendingInterjectQueued(), true, '진행 중인데 지시가 보류되지 않았다');
    assert.ok(await waitIdle(w), '경고 토론이 끝나지 않았다');
    /* drainTimer(900ms) 뒤 이어서 개입 토론 */
    const end = Date.now() + 8000;
    while (Date.now() < end && d.stats().started < before + 2) await sleep(100);
    assert.equal(d.stats().started, before + 2, '보류한 개입 토론이 이어서 시작되지 않았다');
    assert.equal(d.pendingInterjectQueued(), false, '보류 표시가 남아 있다');
    const prompts = (w.__gemCalls || []).map(c => { try { return JSON.parse(c.body).contents[0].parts[0].text; } catch (_) { return ''; } });
    assert.ok(prompts.some(t => /출고 3번 라인 먼저 비워줘/.test(t)), '보류한 지시가 프롬프트에 들어가지 않았다');
    await running;
  } finally { softClose(w); }
});
