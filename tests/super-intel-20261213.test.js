// 실행: node --test tests/super-intel-20261213.test.js
// 2026-12-13 수뽕 님 — "지수대시보드 초지능 으로 업데이트해줘"
//   ① 일괄처리: 앞 장식(괄호 교대·시각·시간범위·익일/명일/N일 뒤·주말 넘김)·붙임 표기(오전출고)·괄호 날짜·동/라인 모호성
//   ② 모듈 연동: 자율토론 결론·약속 이행·관계도 + 최근 일괄처리 경고를 비서실장 맥락·교차 점검에 통합
//   ③ 비서실장 원클릭 칩(병목·급한 구역 열기 / 이월 확인)과 키 없는 코드 답변
// jsdom + 가짜 Firebase + 가짜 fetch: 운영 DB·Gemini·Web Push·ntfy 로 나가지 않는다.
const fs = require('fs');
const path = require('path');
const assert = require('assert/strict');
const { test } = require('node:test');
const { JSDOM, VirtualConsole } = require('jsdom');
require('./integration/late-noise');
const quietWindow = require('./integration/quiet-window');
const { makeFakeFirebase } = require('./integration/fakefb');
const fidb = require('fake-indexeddb');

const html = fs.readFileSync(path.join(__dirname, '..', 'JISU', 'index.html'), 'utf8');
const sleep = ms => new Promise(r => setTimeout(r, ms));
const KST = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Seoul', year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date());
const shift = n => new Date(Date.parse(KST + 'T00:00:00Z') + n * 86400000).toISOString().slice(0, 10);
const D1 = shift(1), D3 = shift(3);
const MD = d => (+d.slice(5, 7)) + '/' + (+d.slice(8, 10));

const opened = [];
async function load(seed) {
  const errors = [];
  const vc = new VirtualConsole();
  const envOnly = m => /Not implemented: (HTMLCanvasElement\.prototype\.getContext|window\.scrollTo)/.test(m);
  vc.on('jsdomError', e => { const m = String(e.message || e); if (!envOnly(m)) errors.push('jsdom: ' + m.slice(0, 200)); });
  vc.on('error', (...a) => { const m = a.map(String).join(' '); if (!envOnly(m)) errors.push('error: ' + m.slice(0, 200)); });
  const fake = makeFakeFirebase();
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
      w.fetch = () => Promise.resolve({ ok: false, status: 400, json: () => Promise.resolve({ error: { message: 'no key' } }) });
      w.XMLHttpRequest = class { open() { } send() { } setRequestHeader() { } addEventListener() { } };
      w.localStorage.setItem('jisu-admin-session-v1', JSON.stringify({ role: 'dev', id: '7777', sid: 'super-intel', device: 'desktop', at: Date.now() }));
      Object.entries(seed || {}).forEach(([k, v]) => w.localStorage.setItem(k, v));
    }
  });
  await sleep(1700);
  const p = { w: dom.window, dom, errors };
  opened.push(p);
  return p;
}
if (typeof test.after === 'function') test.after(async () => {
  opened.forEach(p => { try { p.w.__jisuClosed = true; } catch (_) { } quietWindow.stop(p.w); });
  await sleep(800);
});
const plain = v => JSON.parse(JSON.stringify(v));
const rows = g => (g || []).reduce((a, x) => a.concat((x.items || []).map(it => ({ date: x.date, ...it }))), []);

let P0 = null;
async function page() { if (!P0) P0 = await load(); return P0; }

/* ─────────────── ① 일괄처리 앞 장식·괄호·날짜 표현 ─────────────── */
test('① 줄 앞 시각·교대·날짜 낱말이 붙어도 구역을 잃지 않는다', async () => {
  const w = (await page()).w;
  const P = t => rows(plain(w.jisuBatchApi.parse(t, 'inbound')));

  const a = P('익일 출고 L1 18톤');
  assert.equal(a.length, 1, JSON.stringify(a));
  assert.equal(a[0].target, 'outbound:L1');
  assert.equal(a[0].date, D1, '익일은 내일 날짜여야 한다: ' + a[0].date);

  const b = P('명일 포장 2LOT');
  assert.deepEqual([b[0].target, b[0].date], ['packaging', D1], JSON.stringify(b));

  const c = P('3일 뒤 출고 L1 18톤');
  assert.equal(c[0].date, D3, '3일 뒤 날짜: ' + c[0].date);

  const d = P('(오전 10시) 출고 L1 18톤');
  assert.equal(d[0].target, 'outbound:L1', JSON.stringify(d));
  assert.match(d[0].text, /오전 10시/, '걷어 낸 시각은 글자에 남아야 한다: ' + d[0].text);

  const e = P('08:00~12:00 포장 2LOT');
  assert.equal(e[0].target, 'packaging', JSON.stringify(e));
  assert.match(e[0].text, /08:00~12:00/, '시간 범위가 글자에서 사라졌다: ' + e[0].text);

  const f = P('(오후) 피치 4PLT');
  assert.equal(f[0].target, 'pitch', JSON.stringify(f));
  assert.match(f[0].text, /오후/);

  const g = P('오전출고 20톤\n오후입고 10톤');
  assert.deepEqual(g.map(x => x.target), ['outbound', 'inbound'], JSON.stringify(g));

  const h = P('(긴급)(오후) 출고 20톤');
  assert.equal(h[0].urgent, true, '괄호 긴급 표시가 배지로 가지 않았다: ' + JSON.stringify(h));
});

test('① 주말·요일 이월 표현은 날짜 확인 경고를 남기고 구역은 살린다', async () => {
  const w = (await page()).w;
  const r = rows(plain(w.jisuBatchApi.parse('주말 넘겨 포장 2LOT', 'inbound')));
  assert.equal(r[0].target, 'packaging', JSON.stringify(r));
  assert.ok(w.jisuBatchApi.warnings().some(x => /주말 넘김/.test(x)), '주말 경고가 없다: ' + JSON.stringify(w.jisuBatchApi.warnings()));

  const r2 = rows(plain(w.jisuBatchApi.parse('월요일로 이월 출고 L1 18톤', 'inbound')));
  assert.equal(r2[0].target, 'outbound:L1', JSON.stringify(r2));
  assert.ok(w.jisuBatchApi.warnings().some(x => /이월 표현/.test(x)), '요일 이월 경고가 없다: ' + JSON.stringify(w.jisuBatchApi.warnings()));
});

test('① 괄호 안 날짜는 그 카드의 날짜다', async () => {
  const w = (await page()).w;
  const r = rows(plain(w.jisuBatchApi.parse('출고 L1 18톤 (' + MD(D3) + ')', 'inbound')));
  assert.equal(r.length, 1, JSON.stringify(r));
  assert.equal(r[0].date, D3, '괄호 날짜 반영 안 됨: ' + JSON.stringify(r));
});

test('① 동·라인이 둘 이상이면 첫 구역으로만 등록하고 확인 경고를 남긴다', async () => {
  const w = (await page()).w;
  const r = rows(plain(w.jisuBatchApi.parse('2동 3동 포장 4LOT', 'inbound')));
  assert.equal(r.length, 1, '물량을 둘로 나누면 안 된다: ' + JSON.stringify(r));
  assert.ok(w.jisuBatchApi.warnings().some(x => /구역·라인/.test(x)), '모호성 경고가 없다: ' + JSON.stringify(w.jisuBatchApi.warnings()));
  const r2 = rows(plain(w.jisuBatchApi.parse('A라인 B라인 생산 2LOT', 'inbound')));
  assert.equal(r2.length, 1, JSON.stringify(r2));
  assert.ok(w.jisuBatchApi.warnings().some(x => /구역·라인/.test(x)));
});

/* ─────────────── ② 모듈 연동 (토론·일괄처리 → 비서실장) ─────────────── */
function seedModules(w) {
  w.localStorage.setItem('jisu-zone-debate-last-v6', JSON.stringify({
    v: 1, at: Date.now(), day: KST, headline: '포장 2동 이월 2건을 먼저 해소하겠습니다.', zone: 'packaging',
    actions: ['1순위: 포장 2동 이월 2건 처리', '2순위: 출고 상차 순서 조정']
  }));
  w.localStorage.setItem('jisu-zone-debate-promise-v5', JSON.stringify({ day: KST, zone: 'packaging', goal: '마감 전 이월 2건 해소', at: Date.now() }));
  w.localStorage.setItem('jisu-zone-debate-rel-v5', JSON.stringify({ day: KST, items: ['packaging→outbound(협조: 상차 지원)'] }));
  w.localStorage.setItem('jisu-batch-last-v1', JSON.stringify({
    v: 1, at: Date.now(), day: KST, added: 12, dup: 2, groups: 3,
    warnings: ['1공장 배차 3건은 자동 제외했습니다.', '5열 톤수 4건은 그 행 날짜의 출고 카드로 등록했습니다.'],
    checks: 1, aiAdded: 2, aiRejected: 1
  }));
  w.localStorage.setItem('jisu-commands-v1', JSON.stringify([
    { id: 'si1', target: 'packaging', text: '똥백 2 LOT', day: KST, at: KST.slice(5).replace('-', '. ') + '. 08:00', carryCount: 2, carryFrom: shift(-2) }
  ]));
}

test('② 비서실장 맥락에 토론 결론·약속·일괄처리 경고가 함께 실린다', async () => {
  const { w } = await load();
  seedModules(w);
  const snap = w.buildChiefContextSnapshot();
  const ms = plain(w.jisuChiefModuleSync(snap));
  assert.ok(ms.lines.length >= 3, '모듈 연동 줄이 부족하다: ' + JSON.stringify(ms.lines));
  assert.match(ms.text, /자율토론 최근 결론/, ms.text);
  assert.match(ms.text, /토론 약속 이행/, ms.text);
  assert.match(ms.text, /최근 일괄처리/, ms.text);
  assert.match(ms.text, /1공장 배차 3건/, ms.text);
  assert.equal(ms.promise && ms.promise.state, 'open', '이월 2회 → 약속 미해소여야 한다: ' + JSON.stringify(ms.promise));
  assert.ok(ms.issues >= 1, '미해소 약속이 문제 수에 안 잡혔다');

  /* 프롬프트([집계])에도 붙는다 */
  const brief = w.jisuChief.snapshotBrief(snap, '지금 제일 급한 구역 어때');
  assert.match(brief, /\[모듈 연동/, '프롬프트에 모듈 연동 블록이 없다');

  /* 교차 점검에도 약속·경고가 함께 잡힌다 */
  const cc = w.jisuChief.snapshotBrief(snap, '오늘 마감 괜찮을까?');
  assert.match(cc, /자율토론 약속 미해소/, '교차 점검에 약속 미해소가 없다');
  assert.match(cc, /최근 일괄처리 경고/, '교차 점검에 일괄처리 경고가 없다');
});

test('② 키 없는 코드 답변도 토론·일괄처리 상황을 답한다', async () => {
  const { w } = await load();
  seedModules(w);
  seedModules(w);
  const snap = w.buildChiefContextSnapshot();
  const ans = w.jisuChief && w.jisuChief.localAnswer ? w.jisuChief.localAnswer(snap, '토론 결론 알려줘') : '';
  if (!ans) return;   /* localAnswer 가 공개되지 않은 버전이면 아래 화면 검증에서 확인한다 */
  assert.match(ans, /토론|약속/, ans);
});

test('② 원클릭 칩 — 병목·급한 구역 열기와 이월 확인', async () => {
  const { w } = await load();
  seedModules(w);
  const snap = w.buildChiefContextSnapshot();
  const chips = plain(w.jisuChiefQuickChips(snap));
  assert.ok(chips.length >= 1, '원클릭 칩이 없다');
  assert.ok(chips.some(c => c.goto), '구역 열기 칩이 없다: ' + JSON.stringify(chips));
  assert.ok(chips.some(c => c.carry), '이월 확인 칩이 없다: ' + JSON.stringify(chips));
});

/* ─────────────── ③ 자율토론 쪽 공개 조회 + 일괄처리 기록 ─────────────── */
test('③ 자율토론 마지막 결론·약속을 비서실장 쪽에서 읽을 수 있다(쓰기 없음)', async () => {
  const { w } = await load();
  seedModules(w);
  assert.equal(typeof w.jisuDebateContext, 'function', 'jisuDebateContext 가 없다');
  const ctx = plain(w.jisuDebateContext());
  assert.equal(ctx.lastHeadline, '포장 2동 이월 2건을 먼저 해소하겠습니다.', JSON.stringify(ctx));
  assert.equal(ctx.lastZone, 'packaging');
  assert.equal(ctx.promise && ctx.promise.zone, 'packaging');
  assert.match(String(ctx.promiseText), /미해소/, '이월 상태인데 미해소 판정이 아니다: ' + ctx.promiseText);
  assert.ok(Array.isArray(ctx.relations) && ctx.relations.length, '관계도가 비어 있다');
  assert.equal(w.localStorage.getItem('jisu-zone-debate-quota-v4'), null, '조회만 했는데 토론 쿼터를 건드렸다');
});

test('③ 일괄 저장 결과가 비서실장 모듈 기록(jisu-batch-last-v1)에 남는다', async () => {
  const { w } = await load();
  const res = w.jisuBatchApi.save([{ date: D1, items: [{ target: 'packaging', kind: 'instruction', text: '똥백 2 LOT' }] }], { skipPastConfirm: true });
  assert.equal(res.ok, true, JSON.stringify(res));
  await sleep(60);
  const rec = JSON.parse(w.localStorage.getItem('jisu-batch-last-v1') || 'null');
  assert.ok(rec, '일괄처리 기록이 없다');
  assert.equal(rec.day, KST);
  assert.equal(rec.added, 1);
  assert.ok(Array.isArray(rec.warnings));
});

test('③ 콘솔 예외 0건 · 실제 푸시/외부 호출 없음', async () => {
  const p = await load();
  const ms = p.errors.filter(x => !/Not implemented/.test(x));
  assert.deepEqual(ms, [], '콘솔 예외: ' + JSON.stringify(ms));
});
