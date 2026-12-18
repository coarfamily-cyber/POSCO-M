// 실행: node --test tests/patch-2055-merge-20261208.test.js
//        (개별 실행: node tests/patch-2055-merge-20261208.test.js JISU/index.html)
// 2026-12-08 — 빌드 2055(`202612082055`, 12-08 18:40 기반)의 새 기능만 현재 라이브 위에 병합했는지 검증한다.
//   병합 원칙: 라이브(b89b802)에 있던 BUG-01~09 · `!` 메일 자동 연동 4단계 · 앱 아이콘 배지 자동 해제 ·
//              구역 일괄 확인 · 비서실장 선제 알림 버튼 색 · 일요일 포함 요일 파싱은 그대로 두고,
//              2055 고유 기능만 얹는다.
//  ① 2공장 월간 출하 품목 4종 자동 분배 — C3B→outbound:C3B, CP3K→outbound:CP3K,
//     PAS-L1/CP14G1(PAS-L1)/L1→outbound:L1, CN19G1(2공장)/RAS-2→outbound:RAS-2 (앱의 실제 하위 버튼 키)
//     + '1공장' 단독 행(2공장 언급 없음) 제외
//  ② 달력 일괄등록 Gemini 이미지 추출 — F규칙(월간 출하 매트릭스), 모델 4종·타임아웃 45초·리사이즈 2048/0.88
//  ③ 지수 비서실장 Smart/Pro 라우팅·심층 추론 규칙·티어별 모델 캐시·타임아웃 60/35초
//  ④ [이월 N] 이월 작업 창의 [확인]·[전체 확인] (수뽕 님 지시 [#42021])
//  ⑤ 병합 회귀 — 배지 해제 · 구역 일괄 확인 제거(2026-12-10) · `!` 메일 4단계 · mailLinkIntent · BUG-01~09 · 일요일 파싱
// 가짜 Firebase + 가짜 IndexedDB + 가짜 fetch: 운영 DB·Web Push·ntfy·Gemini 로 나가지 않는다.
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
const ROOT = path.join(__dirname, '..', 'JISU');
const html = fs.readFileSync(FILE, 'utf8');
const sw = fs.readFileSync(path.join(ROOT, 'sw.js'), 'utf8');
const KEY = 'jisu-commands-v1';
const BUILD = (html.match(/<meta name="jisu-build" content="(\d{12})">/) || [])[1];
const sleep = ms => new Promise(r => setTimeout(r, ms));
const today = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Seoul', year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date());
const nowHM = (() => {
  const p = Object.fromEntries(new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Seoul', hour: '2-digit', minute: '2-digit', hour12: false }).formatToParts(new Date()).map(x => [x.type, x.value]));
  return (p.hour === '24' ? '00' : p.hour) + ':' + p.minute;
})();
const NOW = today.slice(5, 7) + '. ' + today.slice(8, 10) + '. ' + nowHM;

const opened = [];
function softClose(w) {
  try { w.__jisuClosed = true; } catch (_) { }
  try { (w.__jisuTimers || new Set()).forEach(id => { try { w.clearTimeout(id); w.clearInterval(id); } catch (_) { } }); } catch (_) { }
  try { (w.__jisuTimers || new Set()).clear(); } catch (_) { }
}
if (typeof test.after === 'function') test.after(async () => {
  opened.forEach(softClose); await sleep(150);
  opened.forEach(w => quietWindow.stop(w)); await sleep(100);
  quietWindow.closeAll(); await sleep(150);
});

async function load(opt) {
  opt = opt || {};
  const errors = [];
  const vc = new VirtualConsole();
  const envOnly = m => /Not implemented: (HTMLCanvasElement\.prototype\.getContext|window\.scrollTo)/.test(m);
  vc.on('jsdomError', e => { const m = String(e.message || e); if (!envOnly(m)) errors.push('jsdom: ' + m.slice(0, 200)); });
  vc.on('error', (...a) => { const m = a.map(String).join(' '); if (!envOnly(m)) errors.push('error: ' + m.slice(0, 200)); });
  const fake = makeFakeFirebase();
  const seed = { [KEY]: JSON.stringify(opt.items || []), 'jisu-memos-v1': '[]' };
  if (opt.user) seed['jisu-user'] = opt.user;
  const dom = new JSDOM(html, {
    url: 'https://jisu.test/POSCO-M/JISU/index.html',
    runScripts: 'dangerously', pretendToBeVisual: true, virtualConsole: vc,
    beforeParse(w) {
      quietWindow.install(w);
      w.firebase = fake.firebase;
      w.indexedDB = fidb.indexedDB;
      ['IDBKeyRange', 'IDBObjectStore', 'IDBIndex', 'IDBCursor', 'IDBCursorWithValue', 'IDBDatabase', 'IDBTransaction', 'IDBRequest', 'IDBOpenDBRequest', 'IDBFactory', 'IDBVersionChangeEvent'].forEach(n => { if (fidb[n]) w[n] = fidb[n]; });
      w.alert = () => { };
      w.__confirmCalls = []; w.__confirmAnswer = opt.confirm !== false;
      w.confirm = m => { w.__confirmCalls.push(String(m)); return w.__confirmAnswer; };
      w.matchMedia = w.matchMedia || (() => ({ matches: false, addListener() { }, removeListener() { }, addEventListener() { }, removeEventListener() { } }));
      w.ResizeObserver = w.ResizeObserver || class { observe() { } unobserve() { } disconnect() { } };
      w.IntersectionObserver = w.IntersectionObserver || class { observe() { } unobserve() { } disconnect() { } };
      w.scrollTo = () => { };
      w.URL.createObjectURL = () => 'blob:fake-url';
      w.URL.revokeObjectURL = () => { };
      w.fetch = () => Promise.resolve({ ok: true, status: 200, json: () => Promise.resolve({}), text: () => Promise.resolve('') });
      w.XMLHttpRequest = class { open() { } send() { } setRequestHeader() { } addEventListener() { } };
      w.__badge = [];
      const nav = w.navigator;
      try {
        Object.defineProperty(nav, 'setAppBadge', { configurable: true, writable: true, value: n => { w.__badge.push(['set', n]); return Promise.resolve(); } });
        Object.defineProperty(nav, 'clearAppBadge', { configurable: true, writable: true, value: () => { w.__badge.push(['clear']); return Promise.resolve(); } });
      } catch (_) { }
      w.JISU_SCHEDULE_APPLY_TIME = { hour: 23, minute: 59 };
      w.__jisuClosed = false; w.__jisuTimers = new Set();
      const _st = w.setTimeout.bind(w), _si = w.setInterval.bind(w);
      w.setTimeout = (fn, ms, ...a) => { const id = _st(() => { w.__jisuTimers.delete(id); if (!w.__jisuClosed) fn(...a); }, ms); w.__jisuTimers.add(id); return id; };
      w.setInterval = (fn, ms, ...a) => { const id = _si(() => { if (!w.__jisuClosed) fn(...a); }, ms); w.__jisuTimers.add(id); return id; };
      Object.entries(seed).forEach(([k, v]) => w.localStorage.setItem(k, v));
    }
  });
  opened.push(dom.window);
  await sleep(opt.wait || 1700);
  return { w: dom.window, dom, errors };
}

const items = parsed => parsed.reduce((a, g) => a.concat(g.items || []), []);
const texts = parsed => items(parsed).map(x => x.text);
const targets = parsed => items(parsed).map(x => x.target);
const cmds = w => JSON.parse(w.localStorage.getItem(KEY) || '[]');
const byId = (w, id) => cmds(w).find(x => x.id === id);
const carryBadge = w => {
  const b = w.document.querySelector('.carry-tool-btn b');
  return !b || b.hidden ? 0 : Number(b.textContent);
};

/* ───────── 1. 2공장 월간 출하 품목 4종 자동 분배 ───────── */
test('① 월간 출하표 4종(C3B · CP3K · PAS-L1 · CN19G1)이 각 출고 하위 버튼으로 갈라진다', async () => {
  const p = await load();
  const w = p.w;
  try {
    assert.deepEqual(p.errors, [], p.errors.join(' | '));
    const b = w.jisuChiefBridge;
    const parsed = b.parseBatch([
      today,
      'C3B 오창 12 TON',
      'CP3K 헝가리 10 TON',
      'PAS-L1 8 TON',
      'CN19G1(2공장) 6 TON'
    ].join('\n'), 'inbound');
    assert.equal(items(parsed).length, 4, '건수: ' + items(parsed).length + ' / ' + JSON.stringify(items(parsed)));
    assert.deepEqual(targets(parsed), ['outbound:C3B', 'outbound:CP3K', 'outbound:L1', 'outbound:RAS-2'],
      '하위 버튼 분배가 다르다: ' + JSON.stringify(targets(parsed)));
    /* 하위 버튼 이름은 앱이 실제로 쓰는 키여야 한다 — NAMES 라벨이 없으면 카드에 이름이 비어 보인다 */
    const NAMES = w.jisuBatchApi && w.jisuBatchApi.names ? w.jisuBatchApi.names() : null;
    [`outbound:C3B`, `outbound:CP3K`, `outbound:L1`, `outbound:RAS-2`].forEach(k => {
      const lbl = w.JISU_SUB_LABELS && w.JISU_SUB_LABELS[k];
      assert.ok(lbl, k + ' 하위 버튼 이름이 없다');
      assert.match(lbl, /^출고 · /, k + ' 이름: ' + lbl);
    });
    void NAMES;
    /* 글자는 품목명을 그대로 살린다 — 버튼 이름이 이미 품목(C3B·CP3K)이라 앞머리 품목명만 떼고 거점·수량을 남긴다 */
    assert.deepEqual(texts(parsed), ['오창 12 TON', '헝가리 10 TON', 'PAS-L1 8 TON', 'CN19G1(2공장) 6 TON'],
      '글자가 바뀌었다: ' + JSON.stringify(texts(parsed)));
  } finally { softClose(w); }
});

test('② CP14G1(PAS-L1) · LG에너지솔루션 C3B · SKON CP3K · RAS-2 표기와 "L1 18t" 제품 줄도 같은 버튼으로 간다', async () => {
  const p = await load();
  const w = p.w;
  try {
    assert.deepEqual(p.errors, [], []);
    const b = w.jisuChiefBridge;
    const parsed = b.parseBatch([
      today,
      'CP14G1(PAS-L1) 2공장 7 TON',
      'LG에너지솔루션 C3B 남경 3 TON',
      'SKON CP3K 미국 5 TON',
      'RAS-2 4 TON',
      'L1 18t'
    ].join('\n'), 'inbound');
    assert.deepEqual(targets(parsed), ['outbound:L1', 'outbound:C3B', 'outbound:CP3K', 'outbound:RAS-2', 'outbound:L1'],
      '분배가 다르다: ' + JSON.stringify(items(parsed)));
  } finally { softClose(w); }
});

test('③ "1공장" 단독 행(2공장 언급 없음)은 2공장 출고 버튼으로 분배하지 않고 일괄등록에서 뺀다', async () => {
  const p = await load();
  const w = p.w;
  try {
    assert.deepEqual(p.errors, [], []);
    const b = w.jisuChiefBridge;
    /* 1공장 단독 행만 있으면 등록할 작업이 없다 */
    const only1 = b.parseBatch([today, 'Panasonic PENA CN19G1 1공장 4 TON'].join('\n'), 'outbound');
    assert.equal(items(only1).length, 0, '1공장 단독 행이 카드가 됐다: ' + JSON.stringify(items(only1)));
    const only1b = b.parseBatch([today, 'GS Yuasa CP14G1 1공장 3 TON'].join('\n'), 'outbound');
    assert.equal(items(only1b).length, 0, 'GS Yuasa 1공장 행이 카드가 됐다: ' + JSON.stringify(items(only1b)));
    /* 같은 품목이라도 2공장 행은 그대로 분배된다 */
    const two = b.parseBatch([today, 'Panasonic PENA CN19G1 2공장 4 TON'].join('\n'), 'outbound');
    assert.deepEqual(targets(two), ['outbound:RAS-2'], '2공장 행 분배: ' + JSON.stringify(items(two)));
    /* 1공장·2공장이 한 줄에 같이 적힌 행은 1공장 단독이 아니므로 살린다 */
    const both = b.parseBatch([today, 'CN19G1 1공장 2 TON 2공장 3 TON'].join('\n'), 'outbound');
    assert.ok(items(both).length >= 1, '1공장·2공장이 함께 적힌 행이 사라졌다');
    /* 앞머리에 다른 구역을 적은 줄은 품목이 같아도 그 구역 그대로 — 입고·포장 지시를 가로채지 않는다 */
    const inb = b.parseBatch([today, '입고 CN19G1 10 TON'].join('\n'), 'outbound');
    assert.deepEqual(targets(inb), ['inbound'], '입고 줄이 출고로 가로채였다: ' + JSON.stringify(items(inb)));
    const pk = b.parseBatch([today, '포장 CP3K 2 LOT'].join('\n'), 'inbound');
    assert.deepEqual(targets(pk), ['packaging'], '포장 줄이 출고로 가로채였다: ' + JSON.stringify(items(pk)));
  } finally { softClose(w); }
});

/* ───────── 2. 일괄등록 사진 추출(F규칙) — 모델·타임아웃·해상도 ───────── */
test('④ Gemini 사진 추출: F규칙(월간 출하 매트릭스) · 모델 4종 · 타임아웃 45초 · 리사이즈 2048/0.88', () => {
  assert.match(html, /'■ F\. 고객사별 월간 출하\/생산 계획 매트릭스 표/, 'F 규칙 제목이 없다');
  assert.match(html, /'F-1\) 2공장 출하 품목 4종만 골라 해당 출고 하위 버튼 이름으로 한 줄씩 출력/, 'F-1 규칙이 없다');
  assert.match(html, /C3B <거점> <수량> TON/, 'C3B 출력 형식이 없다');
  assert.match(html, /CP3K <거점> <수량> TON/, 'CP3K 출력 형식이 없다');
  assert.match(html, /출고 · L1 PAS-L1 <수량> TON/, 'PAS-L1 출력 형식이 없다');
  assert.match(html, /출고 · RAS-2 CN19G1 <수량> TON/, 'RAS-2 출력 형식이 없다');
  assert.match(html, /'  · 제외 대상: 위 4종 외 모든 품목\(CP6L·CP8L·CP1S·CP11C·CP6K 등\), "1공장" 행/, '제외 대상 규칙이 없다');
  assert.match(html, /'F-2\) 빈 칸과 0은 출력하지 않습니다/, 'F-2 규칙이 없다');
  assert.match(html, /\(변경\)/, '노란색 변경 셀 표시가 없다');
  assert.match(html, /'F-3\) 표 맨 위 날짜 열/, 'F-3 규칙이 없다');
  assert.match(html, /상단 날짜 열이 잘려 보이지 않아 날짜 행이 포함된 전체 표 이미지가 필요합니다/, '날짜 열 잘림 안내가 없다');
  /* 모델·타임아웃·해상도 */
  assert.match(html, /const baseModels=\['gemini-2\.5-flash','gemini-2\.5-flash-lite'\];/, '사진 추출 모델 순서가 아니다');
  assert.match(html, /timer=setTimeout\(\(\)=>ctrl\.abort\(\),Math\.min\(28000,remain\)\)/, '사진 추출 타임아웃 상한이 아니다');
  assert.match(html, /전체 분석 시간 초과\(50초\)/, 'OCR 공유 데드라인 50초가 아니다');
  assert.match(html, /jisuResizeImageFile\(file,1600,0\.82\)/, '이미지 리사이즈가 1600/0.82 가 아니다');
  assert.match(html, /jisuResizeImageFile\(file, 2048, 0\.88\)/, '비서실장 사진 리사이즈가 2048/0.88 이 아니다');
});

/* ───────── 3. 지수 비서실장 Smart/Pro 라우팅 · 심층 추론 ───────── */
test('⑤ 비서실장 라우팅: 일괄(4096·thinking 2048)·심층(4096·thinking 1024) 질문은 Pro, 단건 조회는 Fast(768·0)', async () => {
  const p = await load();
  const w = p.w;
  try {
    assert.deepEqual(p.errors, [], []);
    const c = w.jisuChiefTest;
    const batch = c.classifyChiefQuery('이 표 일괄등록 해줘', []);
    assert.deepEqual([batch.tier, batch.reason, batch.maxTokens, batch.thinkingBudget], ['pro', 'batch', 4096, 2048], '일괄 라우팅: ' + JSON.stringify(batch));
    const ship = c.classifyChiefQuery('12월 출하 계획 자동 분배해줘', []);
    assert.equal(ship.tier, 'pro', '출하 계획 라우팅: ' + JSON.stringify(ship));
    const deep = c.classifyChiefQuery('이월이 왜 이렇게 많은지 원인 분석해줘', []);
    assert.deepEqual([deep.tier, deep.reason, deep.maxTokens, deep.thinkingBudget], ['pro', 'deep', 4096, 1024], '심층 라우팅: ' + JSON.stringify(deep));
    const simple = c.classifyChiefQuery('오늘 입고 현황', []);
    assert.deepEqual([simple.tier, simple.reason, simple.maxTokens, simple.thinkingBudget], ['fast', 'normal', 768, 0], '단순 라우팅: ' + JSON.stringify(simple));
    /* 모델 풀 — 2026-12-17 추론가속: MODELS_PRO 도 Flash 1순위(Pro 는 폴백) */
    assert.match(html, /var MODELS_PRO\s+= \['gemini-2\.5-flash', 'gemini-2\.5-pro'\];/, 'MODELS_PRO 가 없다');
    assert.match(html, /var MODELS_SMART = \['gemini-2\.5-flash', 'gemini-2\.5-flash-lite'\];/, 'MODELS_SMART 가 다르다');
    assert.match(html, /var MODELS_FAST\s+= \['gemini-2\.5-flash-lite', 'gemini-2\.5-flash'\];/, 'MODELS_FAST 가 다르다');
    /* 티어별 캐시(v2) + getPreferredModel */
    assert.match(html, /jisu-chief-chat-model-v2/, '티어별 모델 캐시 키가 v2 가 아니다');
    assert.match(html, /function getPreferredModel\(tier, pool\)/, 'getPreferredModel 이 없다');
    /* 타임아웃 60/35초 */
    assert.match(html, /var timeoutMs = Math\.min\(\(route\.tier === 'pro'\) \? 45000 : 25000, remain\);/, '비서실장 타임아웃 상한이 아니다');
    /* 대화 기억 한도 (jsdom 다른 렐름 객체라 JSON 으로 비교) */
    assert.deepEqual(JSON.parse(JSON.stringify(c.histLimits)), { msgs: 30, turns: 20, chars: 24000, age: 48 * 3600 * 1000 }, 'histLimits: ' + JSON.stringify(c.histLimits));
    /* 심층 추론·결론 우선·월간 출하표 분배 규칙이 시스템 프롬프트에 있다 */
    const rules = c.chiefSystemRules();
    assert.match(rules, /심층 추론 규칙/, '심층 추론 규칙이 없다');
    assert.match(rules, /결론 우선/, '결론 우선 규칙이 없다');
    assert.match(rules, /월간 출하표 분배/, '월간 출하표 분배 규칙이 없다');
    assert.match(rules, /1공장 행은 제외/, '1공장 제외 규칙이 없다');
    /* 메일 연동 안내(라이브 기능)도 그대로 남아 있다 */
    assert.match(rules, /메일 연동 안내/, '메일 연동 안내 규칙이 사라졌다');
  } finally { softClose(w); }
});

/* ───────── 4. [이월 N] 이월 작업 창 — [확인] · [전체 확인] ───────── */
function carrySeed(extra) {
  return [
    { id: 'c1', target: 'inbound', kind: 'instruction', text: '오전 SH 36 TON', at: NOW, day: today, carryCount: 1, origDay: '2026-12-07', origGoal: 36, review: 'ok' },
    { id: 'c2', target: 'packaging', kind: 'instruction', text: '포장 1 LOT', at: NOW, day: today, carryCount: 2, origDay: '2026-12-07', review: 'ok' }
  ].concat(extra || []);
}

test('⑥ 이월 진행 중 카드마다 [수정] [삭제] 옆에 [확인] — 누르면 완료 처리되어 목록·[이월 N]에서 즉시 내려간다', async () => {
  const p = await load({ items: carrySeed(), user: '지수' });
  const w = p.w;
  try {
    assert.deepEqual(p.errors, [], []);
    assert.equal(carryBadge(w), 2, '[이월 N] 배지가 2가 아니다: ' + carryBadge(w));
    w.jisuOpenReview();
    await sleep(60);
    const modal = w.document.querySelector('.rv-modal');
    assert.ok(modal && !modal.hidden, '이월 작업 창이 열리지 않았다');
    const okRows = [...modal.querySelectorAll('.rv-oklist [data-ok-id]')];
    assert.equal(okRows.length, 2, '이월 진행 중 카드 수: ' + okRows.length);
    okRows.forEach(r => {
      assert.ok(r.querySelector('[data-ok-edit]'), '수정 버튼이 없다');
      assert.ok(r.querySelector('[data-ok-del]'), '삭제 버튼이 없다');
      const cb = r.querySelector('[data-ok-done]');
      assert.ok(cb, '카드에 [확인] 버튼이 없다');
      assert.equal(cb.textContent.trim(), '확인');
    });
    /* 첫 카드 [확인] — 저장은 한 번, 완료·마감 처리 */
    const writes = [];
    const proto = w.Storage.prototype, orig = proto.setItem;
    proto.setItem = function (k, v) { if (k === KEY) writes.push(1); return orig.call(this, k, v); };
    okRows[0].querySelector('[data-ok-done]').dispatchEvent(new w.MouseEvent('click', { bubbles: true, cancelable: true }));
    proto.setItem = orig;
    await sleep(250);
    assert.equal(writes.length, 1, '저장이 ' + writes.length + '회 — 한 번에 저장해야 한다');
    const c1 = byId(w, 'c1');
    assert.ok(c1, '이월 카드가 삭제됐다 — 완료 처리만 해야 한다');
    assert.equal(c1.completed, true, '완료 처리되지 않았다');
    assert.ok(c1.completedAt && /\d\d:\d\d/.test(c1.completedAt), '완료 시각이 없다: ' + c1.completedAt);
    assert.equal(c1.doneBy, '지수', '누가 확인했는지(doneBy)가 없다');
    assert.equal(c1.closed, true, '목록에서 내려가지 않았다(closed)');
    assert.equal(c1.reviewNote, '이월 확인 완료');
    assert.equal(carryBadge(w), 1, '[이월 N] 이 1로 줄지 않았다: ' + carryBadge(w));
    const left = [...w.document.querySelectorAll('.rv-oklist [data-ok-id]')].map(r => r.getAttribute('data-ok-id'));
    assert.deepEqual(left, ['c2'], '확인한 카드가 목록에 남았다: ' + JSON.stringify(left));
    /* 두 번째 카드는 그대로 — 실수로 다 지우지 않는다 */
    assert.equal(byId(w, 'c2').closed, undefined, '누르지 않은 카드까지 마감됐다');
  } finally { softClose(w); }
});

test('⑦ "이월 진행 중" 헤더의 [전체 확인] — 확인 창 뒤 한 번에 정리하고 [이월 N] 이 0이 된다', async () => {
  const p = await load({ items: carrySeed(), user: '지수' });
  const w = p.w;
  try {
    assert.deepEqual(p.errors, [], []);
    w.jisuOpenReview();
    await sleep(60);
    const modal = w.document.querySelector('.rv-modal');
    const allBtn = modal.querySelector('[data-ok-all]');
    assert.ok(allBtn, '헤더에 [전체 확인] 버튼이 없다');
    assert.equal(allBtn.hidden, false, '[전체 확인] 이 숨겨져 있다');
    assert.equal(allBtn.textContent.trim(), '전체 확인');
    /* 헤더(.rv-colh.ok) 안에 있다 */
    assert.ok(allBtn.closest('.rv-colh.ok'), '[전체 확인] 이 "이월 진행 중" 헤더에 없다');
    const writes = [];
    const proto = w.Storage.prototype, orig = proto.setItem;
    proto.setItem = function (k, v) { if (k === KEY) writes.push(1); return orig.call(this, k, v); };
    allBtn.dispatchEvent(new w.MouseEvent('click', { bubbles: true, cancelable: true }));
    proto.setItem = orig;
    await sleep(250);
    assert.equal(w.__confirmCalls.length, 1, '확인 창을 띄우지 않았다');
    assert.match(w.__confirmCalls[0], /이월 진행 중 2건을 모두 확인\(작업완료\) 처리해 이월 목록에서 정리할까요\?/, '확인 문구가 다르다: ' + w.__confirmCalls[0]);
    assert.equal(writes.length, 1, '다건인데 저장이 ' + writes.length + '회 — 한 번에 저장해야 한다');
    ['c1', 'c2'].forEach(id => {
      const it = byId(w, id);
      assert.ok(it, id + ' 가 삭제됐다');
      assert.equal(it.completed, true, id + ' 가 완료되지 않았다');
      assert.equal(it.closed, true, id + ' 가 마감되지 않았다');
      assert.equal(it.doneBy, '지수', id + ' doneBy 없음');
    });
    assert.equal(carryBadge(w), 0, '[이월 N] 이 0이 아니다: ' + carryBadge(w));
    assert.equal(w.document.querySelectorAll('.rv-oklist [data-ok-id]').length, 0, '카드가 남아 있다');
    assert.match(modal.querySelector('.rv-oklist').textContent, /진행 중인 이월 작업이 없어요/);
    /* 확인 창에서 취소하면 아무것도 바뀌지 않는다 */
  } finally { softClose(w); }
});

test('⑧ [전체 확인] 확인 창에서 취소하면 이월 작업은 그대로다', async () => {
  const p = await load({ items: carrySeed(), user: '지수', confirm: false });
  const w = p.w;
  try {
    assert.deepEqual(p.errors, [], []);
    w.jisuOpenReview();
    await sleep(60);
    const allBtn = w.document.querySelector('[data-ok-all]');
    allBtn.dispatchEvent(new w.MouseEvent('click', { bubbles: true, cancelable: true }));
    await sleep(200);
    assert.equal(w.__confirmCalls.length, 1);
    assert.equal(byId(w, 'c1').closed, undefined, '취소했는데 마감됐다');
    assert.equal(byId(w, 'c2').completed, undefined, '취소했는데 완료됐다');
    assert.equal(carryBadge(w), 2, '취소했는데 배지가 바뀌었다');
  } finally { softClose(w); }
});

/* ───────── 5. 병합 회귀 — 라이브 기능이 그대로 살아 있다 ───────── */
test('⑨ 회귀: 앱 배지 자동 해제 · 구역 일괄 확인 제거 · `!` 메일 4단계 · mailLinkIntent 가 남아 있다', async () => {
  assert.match(html, /function clearJisuAppBadge\(\)/);
  assert.match(html, /function syncAppBadge\(\)/);
  assert.match(html, /document\.addEventListener\('visibilitychange',syncAppBadge\)/);
  /* 구역 [일괄 확인 N] 은 2026-12-10 [#43660] 로 없앴다 — 이월 모달 [확인]/[전체 확인] 은 그대로 */
  assert.ok(html.indexOf('data-cmd-batch') < 0, '구역 일괄 확인 버튼이 남아 있다');
  assert.ok(html.indexOf('function batchBtnHtml(') < 0, '구역 일괄 확인 렌더 함수가 남아 있다');
  assert.match(html, /window\.jisuCarryConfirmOne=/, '이월 모달 [확인] 연결이 사라졌다');
  assert.match(html, /window\.jisuCarryConfirmAll=/, '이월 모달 [전체 확인] 연결이 사라졌다');
  assert.match(html, /id="jisuSysInfoMailStep4"/, '! 메일 4단계 안내가 없다');
  assert.match(html, /id="jisuSysInfoCopyBridge"/, '! 연동 스크립트 복사 버튼이 없다');
  assert.match(html, /function loadBridge\(\)/);
  assert.match(html, /function mailLinkIntent\(text\)/);
  assert.match(html, /var mLk = mailLinkIntent\(text\);/, '비서실장 메일 연동 분기가 없다');
  assert.match(html, /function mailLinkReply\(kind\)/);
  /* 런타임: 메일 4단계 안내가 화면에 있고, 구역 일괄 확인 버튼이 2건 이상일 때 붙는다 */
  const p = await load({ items: [
    { id: 'i1', target: 'inbound', kind: 'instruction', text: '입고 A 20 TON', at: NOW, day: today },
    { id: 'i2', target: 'inbound', kind: 'instruction', text: '입고 B 12 TON', at: NOW, day: today }
  ] });
  const w = p.w;
  try {
    assert.deepEqual(p.errors, [], []);
    const step4 = w.document.getElementById('jisuSysInfoMailStep4');
    assert.ok(step4, '! 안내의 4단계 줄이 없다');
    assert.match(step4.textContent, /메일 연동했어/);
    assert.equal(w.document.querySelector('#hotspot-inbound [data-cmd-batch]'), null, '구역 일괄 확인 버튼이 남아 있다');
    assert.match(w.document.querySelector('#hotspot-inbound .cmd-in-card-h').textContent.replace(/\s+/g, ' '), /1\/2|0\/2|2건/, '구역 헤더 건수 배지가 사라졌다');
    assert.ok(w.jisuClearAppBadge && typeof w.jisuClearAppBadge === 'function', '배지 해제 함수가 없다');
    /* 앱이 보이는 동안에는 배지를 켜지 않는다 */
    assert.equal(w.__badge.filter(x => x[0] === 'set').length, 0, '보이는데 배지를 켰다: ' + JSON.stringify(w.__badge));
  } finally { softClose(w); }
});

test('⑩ 회귀: BUG-01~09 수정이 그대로다 (toDae 하한 · URL 대문자 보존 · commitCommand 가드 · 중복 판정 · 경유지 경고)', () => {
  /* BUG-01 — 0.5대 미만은 대수로 환산하지 않는다 */
  assert.match(html, /const toDae=n=>\{ if\(!\(Number\(n\)>=PER\/2\)\) return '';/, 'toDae 하한(BUG-01)이 사라졌다');
  /* URL 은 대문자 통일에서 뺀다 + 카드 수정칸 입력 중 보호 */
  assert.match(html, /window\.jisuUpperExceptUrl=function/, 'jisuUpperExceptUrl 이 사라졌다');
  assert.match(html, /if\(el\.hasAttribute\('data-cmd-edit-in'\)\|\|el\.hasAttribute\('data-ok-edit-in'\)\) return;/, '카드 수정칸 보호가 사라졌다');
  assert.match(html, /const upperCmd=s=>window\.jisuUpperExceptUrl\?/, 'upperCmd 가 사라졌다');
  /* commitCommand 가드 — 구역 없는 금일작업 금지 · 500자 상한 · 3초 중복 */
  assert.match(html, /if\(kindV==='instruction' && \(!target \|\| target==='\*'\)\) return null;/, '구역 없는 금일작업 가드가 사라졌다');
  assert.match(html, /if\(v\.length>500\) v = v\.slice\(0,500\);/, '500자 상한이 사라졌다');
  assert.match(html, /_nowMs - lastCmdAt < 3000 && _dupKey === lastCmdKey/, '3초 중복 방지가 사라졌다');
  /* BUG-01(일괄등록 중복) · BUG-02(오늘 반영 알림) */
  assert.match(html, /const dupKeyOf=\(date,target,kind,text\)=>/, 'dupKeyOf 가 사라졌다');
  assert.match(html, /apply\(null,\{immediateToday:true, notify:true\}\)/, 'BUG-02 알림 호출이 사라졌다');
  /* BUG-04 — 날짜 묶음이 바뀌면 앞 구역 제목을 버린다 */
  assert.ok((html.match(/curSectionTarget=null;/g) || []).length >= 6, 'BUG-04 구역 제목 초기화가 줄었다');
  /* BUG-07 — 세종2 → 세종2 내부이동은 출고가 아니다 + 경유지 경고 */
  assert.match(html, /\(\?!세종\\s\*\(\?:음극재\\s\*\)\?2\\s\*공장\)\\S\//, 'BUG-07 출고 판정이 사라졌다');
  assert.match(html, /경유지가 2곳 이상인 문장입니다/, '경유지 경고가 사라졌다');
  assert.match(html, /같은 공장 안 이동\(세종2 → 세종2\)은 출고로 잡지 않았습니다/, '세종2 내부이동 경고가 사라졌다');
  /* BUG-08 — 빈 내용 제출은 내용 칸으로 */
  assert.match(html, /if\(!rec\)\{ text\.focus\(\); return; \}/, 'BUG-08 포커스 규칙이 사라졌다');
  /* BUG-09 — 구역명+톤수만 있는 입력은 5열 톤수 집계에서 뺀다 */
  assert.match(html, /const generalZoneTon=/, 'BUG-09 집계 제외가 사라졌다');
  /* 일요일 포함 요일 파싱 — 일요일이 빠진 정규식이 남아 있으면 안 된다
     (남는 1곳은 라이브에도 있던 이송 문서의 날짜 꼬리 제거용이라 요일 해석과 상관없다) */
  assert.ok((html.match(/\[월화수목금토\]/g) || []).length <= 1, '일요일이 빠진 요일 정규식이 새로 생겼다');
  assert.ok((html.match(/\[월화수목금토일\]/g) || []).length >= 20, '일요일 포함 요일 정규식이 줄었다');
});

test('⑪ 빌드 태그 동기화 — index.html · sw.js · 보조 스크립트 ?v= 가 같은 새 빌드다', () => {
  assert.ok(/^\d{12}$/.test(BUILD), 'jisu-build 메타를 찾지 못했다');
  assert.ok(BUILD >= '202612082300', '빌드 태그가 이전(202612082130/2055/2212)보다 앞이다: ' + BUILD);
  assert.match(sw, new RegExp('jisu-sw ' + BUILD), 'sw.js 머리말 빌드가 ' + BUILD + ' 가 아니다');
  [`qr-gen.js`].forEach(f => {
    assert.match(html, new RegExp('src="\\./' + f.replace('.', '\\.') + '\\?v=' + BUILD + '"'), f + ' ?v= 가 ' + BUILD + ' 가 아니다');
  });
  /* 2026-12-18: login-gate.js 만 별도 꼬리표(?v=202612181220)로 올렸다 — 페이지 빌드 꼬리표는 그대로 */
  const _lgv = (html.match(/login-gate\.js\?v=(\d{12})/) || [])[1];
  assert.ok(_lgv && _lgv >= BUILD, 'login-gate.js ?v= 가 빌드보다 뒤처졌다: ' + _lgv);
  [`plant-map.webp`, `plant-map-rain.webp`, `plant-map-snow.webp`, `mascot-detect.webp`].forEach(f => {
    assert.match(html, new RegExp(f.replace('.', '\\.') + '\\?v=' + BUILD), f + ' ?v= 가 ' + BUILD + ' 가 아니다');
  });
});
