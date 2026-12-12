// 실행: node --test tests/agi-v4-20261212.test.js
// 2026-12-12 수뽕 님 — "POSCO-M 전체 검토·개선 및 비서실장·일괄처리 AGI 고도화"
//   ① 일괄처리: 구역 약어(포2·포3·C동·D동·A라인)·줄바꿈 이어붙이기·복합 지시·요일/꼬리 날짜·카톡 이름표·전화번호 잡음
//   ② 수량 상식 점검과 원문 추적(src) — 저장 규칙은 그대로, 경고만
//   ③ 비서실장: 공정 흐름·병목 계산, 내일 아침 순서, 코드 집계 폴백, 응답 스키마 검증
//   ④ 즉석 비교표(구역 2곳 이상)와 날짜별 예약 표
// 가짜 Firebase + 가짜 IndexedDB + 가짜 fetch: 운영 DB·Gemini·Web Push·ntfy 로 나가지 않는다.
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
const KST = new Date(Date.now() + 9 * 3600000).toISOString().slice(0, 10);
const shift = n => new Date(Date.parse(KST + 'T00:00:00Z') + n * 86400000).toISOString().slice(0, 10);
const D1 = shift(1), D2 = shift(2);
/* 2026-12-12 는 토요일 — 금요일은 6일 뒤다 */
const NEXT_FRI = (() => { const d = new Date(KST + 'T00:00:00Z'); const delta = (5 - d.getUTCDay() + 7) % 7; return shift(delta); })();

const opened = [];
async function load(seed) {
  const errors = [];
  const vc = new VirtualConsole();
  const envOnly = m => /Not implemented: (HTMLCanvasElement\.prototype\.getContext|window\.scrollTo)/.test(m);
  vc.on('jsdomError', e => { const m = String(e.message || e); if (!envOnly(m)) errors.push('jsdom: ' + m.slice(0, 180)); });
  vc.on('error', (...a) => { const m = a.map(String).join(' '); if (!envOnly(m)) errors.push('error: ' + m.slice(0, 180)); });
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
      w.JISU_SCHEDULE_APPLY_TIME = { hour: 23, minute: 59 };
      w.localStorage.setItem('jisu-admin-session-v1', JSON.stringify({ role: 'dev', id: '7777', sid: 'agi-v4', device: 'desktop', at: Date.now() }));
      Object.entries(seed || {}).forEach(([k, v]) => w.localStorage.setItem(k, v));
    }
  });
  await sleep(1700);
  const p = { w: dom.window, dom, errors };
  opened.push(p);
  return p;
}
if (typeof test.after === 'function') test.after(async () => {
  /* 창을 닫은 뒤 늦게 도는 타이머가 예외를 던져 파일 단위 실패로 보이지 않게 충분히 정리한다 */
  /* 창을 닫지 않고 타이머만 끈다 — 닫으면 늦게 도는 약속이 document 없이 돌아 소음이 된다(quiet-window 규칙). */
  opened.forEach(p => { try { p.w.__jisuClosed = true; } catch (_) { } quietWindow.stop(p.w); });
  await sleep(800);
});

const plain = v => JSON.parse(JSON.stringify(v));
const rows = g => (g || []).reduce((a, x) => a.concat((x.items || []).map(it => ({ date: x.date, ...it }))), []);

let BP = null;
async function batchPage() {
  if (!BP) BP = await load();
  return BP.w;
}

/* ───────────────────────── ① 현장 표기 → 카드 ───────────────────────── */
test('① 구역 약어·줄임말 — 포2·포3·2동포장·C동·D동·피치분쇄·A라인/H호기·하차/반입/출하', async () => {
  const w = await batchPage();
  const P = t => rows(plain(w.jisuBatchApi.parse(t, 'inbound')));
  const one = t => { const r = P(t); assert.equal(r.length, 1, t + ' → ' + JSON.stringify(r)); return r[0]; };

  assert.equal(one('포2 20톤').target, 'packaging', '포2 → 포장 2동');
  assert.equal(one('포 3 4로트').target, 'packaging-d', '포3 → 포장 3동');
  assert.equal(one('2동포장 5LOT').target, 'packaging', '2동포장 → 포장 2동');
  assert.equal(one('포장 2동 3LOT').target, 'packaging');
  assert.equal(one('포장 3동 1LOT').target, 'packaging-d');
  assert.equal(one('피치분쇄 3톤').target, 'pitch', '피치분쇄 → 피치');
  assert.equal(one('피치 분쇄 3톤').target, 'pitch');
  assert.equal(one('A라인 10톤').target, 'production-a', 'A라인 → 생산A');
  assert.equal(one('H호기 5톤').target, 'production-h', 'H호기 → 생산H');
  assert.equal(one('C동 포장 2 LOT').target, 'packaging', 'C동 = 2동(포장)');
  assert.equal(one('D동 2로트').target, 'packaging-d', 'D동 = 3동(포장 3동)');
  assert.equal(one('하차 20톤').target, 'inbound');
  assert.equal(one('반입 10톤').target, 'inbound');
  assert.equal(one('출하 30톤').target, 'outbound', '출하 → 출고');
  /* 구역 낱말이 붙은 복합어는 찢지 않는다 — '하차지'는 하차 구역이 아니다 */
  assert.doesNotMatch(one('하차지 확인').text, /^지 /, '하차지가 하차 구역으로 찢겼다');
  assert.deepEqual(P('포장 2 LOT').map(x => x.target), ['packaging'], '"포장 2 LOT" 의 2는 LOT 수량이다');
});

/* ───────────────────────── ② 날짜 해석 ───────────────────────── */
test('② 날짜 — 낼/낼모레/모래·요일·꼬리 날짜·기간·없는 날짜', async () => {
  const w = await batchPage();
  const P = t => rows(plain(w.jisuBatchApi.parse(t, 'inbound')));
  assert.equal(P('내일 3동 포장 2LOT')[0].date, D1);
  assert.equal(P('낼모레 출고 24톤')[0].date, D2, '낼모레 → 모레');
  assert.equal(P('모래 입고 12톤')[0].date, D2, '모래(오타) → 모레');
  assert.equal(P('글피 피치 3톤')[0].date, shift(3));
  assert.equal(P('금요일 출고 10톤')[0].date, NEXT_FRI, '금요일 → 앞으로 오는 금요일');
  assert.equal(P('출고 L1 18톤 12/9')[0].date, '2026-12-09', '줄 끝 날짜를 그 날짜로');
  const range = P('12/9~12/11 포장 2LOT').map(x => x.date);
  assert.deepEqual(range, ['2026-12-09', '2026-12-10', '2026-12-11'], '기간 헤더');
  const bad = plain(w.jisuBatchApi.warnings());
  P('11/32 출고 10톤');
  assert.ok(plain(w.jisuBatchApi.warnings()).some(x => /없는 날짜/.test(x)), '없는 날짜 경고: ' + JSON.stringify(plain(w.jisuBatchApi.warnings())));
  void bad;
});

/* ───────────────────────── ③ 줄바꿈 이어붙이기 · 복합 지시 ───────────────────────── */
test('③ 줄바꿈으로 끊긴 수량 이어붙이기 · 쉼표/슬래시/더하기 복합 지시 분리', async () => {
  const w = await batchPage();
  const P = t => rows(plain(w.jisuBatchApi.parse(t, 'inbound')));

  const cont = P('입고 HH\n24 TON');
  assert.equal(cont.length, 1, 'HH 와 24 TON 이 한 카드가 아니다: ' + JSON.stringify(cont));
  assert.equal(cont[0].target, 'inbound');
  assert.match(cont[0].text, /HH 24 TON/, '이어붙인 글자: ' + cont[0].text);

  const prod = P('출고 L1\n18t');
  assert.equal(prod.length, 1);
  assert.equal(prod[0].target, 'outbound:L1');

  const c1 = P('출고 20톤, 입고 10톤');
  assert.deepEqual(c1.map(x => x.target), ['outbound', 'inbound'], '쉼표 복합: ' + JSON.stringify(c1));
  const c2 = P('출고 20톤 / 입고 10톤 + 포장 3LOT');
  assert.deepEqual(c2.map(x => x.target), ['outbound', 'inbound', 'packaging'], '슬래시·더하기 복합: ' + JSON.stringify(c2));
  const c3 = P('피치 2톤하고 포장 1로트');
  assert.deepEqual(c3.map(x => x.target), ['pitch', 'packaging']);
  const c4 = P('오전 출고 20톤 오후 입고 10톤');
  assert.deepEqual(c4.map(x => x.target), ['outbound', 'inbound'], '교대 복합: ' + JSON.stringify(c4));
  const c5 = P('사각박스 600개랑 캡 300개');
  assert.equal(c5.length, 2, '이랑 복합: ' + JSON.stringify(c5));
});

/* ───────────────────────── ④ 잡음·카톡·단위 ───────────────────────── */
test('④ 잡음 — 이름표·전화번호·인사말·표 머리글·비입고 안내는 카드가 아니다', async () => {
  const w = await batchPage();
  const P = t => rows(plain(w.jisuBatchApi.parse(t, 'inbound')));

  const named = P('홍길동: 내일 포장 2로트');
  assert.equal(named.length, 1);
  assert.equal(named[0].date, D1);
  assert.equal(named[0].target, 'packaging');
  assert.doesNotMatch(named[0].text, /홍길동/, '이름표가 남았다: ' + named[0].text);

  assert.equal(P('010-1234-5678').length, 0, '전화번호는 작업이 아니다');
  assert.equal(P('안녕하세요').length, 0);
  assert.equal(P('감사합니다').length, 0);
  assert.equal(P('12월 9일 비입고').length, 0);
  assert.equal(P('주소: 세종시 담당자: 홍길동').length, 0);
  assert.equal(P('캡 640입니다.\n이상입니다.').length, 1);
  const unit = P('입고 HH36톤');
  assert.equal(unit[0].text, 'HH36 TON', '단위 정규화: ' + unit[0].text);
  assert.equal(P('사각박스 960개')[0].text, '사각박스 960 EA');
  assert.equal(P('파렛트 288개')[0].text, '파렛트 1대');
});

/* ───────────────────────── ⑤ 가드레일 — 1공장·0톤·큰 수량 ───────────────────────── */
test('⑤ 1공장 단독 행은 제외하되 행선지가 우리 동이면 살린다 · 0톤 제외 · 큰 수량 경고', async () => {
  const w = await batchPage();
  const api = w.jisuBatchApi;
  const P = t => rows(plain(api.parse(t, 'inbound')));

  const f1 = P('1공장 C3B 32톤');
  assert.equal(f1.length, 0, '1공장 단독 행이 카드가 됐다: ' + JSON.stringify(f1));
  assert.ok(plain(api.warnings()).some(x => /1공장/.test(x)), '1공장 제외 안내가 없다');
  const f1Dest = P('1공장 C3B 32톤 3동 입고');
  assert.equal(f1Dest.length, 1, '행선지 3동 작업이 사라졌다: ' + JSON.stringify(f1Dest));
  const f1Mix = P('패키징 3동 4로트 긴급!! 낼모레 L1 18톤 모래 1공장 배차 경기12가3456 18톤');
  f1Mix.forEach(it => assert.doesNotMatch(it.text, /1\s*공장/, '1공장 글이 카드에 섞였다: ' + it.text));

  assert.equal(P('출고 0톤').length, 0, '0톤은 카드가 아니다');
  const huge = P('출고 2000톤');
  assert.equal(huge.length, 1);
  assert.ok(plain(api.warnings()).some(x => /수량이 너무 큰/.test(x)), '큰 수량 경고가 없다');

  const notices = P('[공지] 내일 안전점검 있습니다');
  assert.equal(notices[0].target, '*');
  assert.equal(notices[0].kind, 'notice');
  assert.match(notices[0].text, /내일 안전점검/, '공지 글자가 잘렸다: ' + notices[0].text);
  const memo = P('특이사항 도색 냄새 심함');
  assert.equal(memo[0].kind, 'memo');
});

/* ───────────────────────── ⑥ 원문 추적(src) ───────────────────────── */
test('⑥ 카드마다 원문 줄(src)을 남긴다 — 미리보기·저장 형식은 그대로', async () => {
  const w = await batchPage();
  const groups = plain(w.jisuBatchApi.parse('12/9\nA라인 10톤\n캡 640입니다.', 'inbound'));
  const items = rows(groups);
  assert.ok(items.length >= 2);
  items.forEach(it => assert.ok(typeof it.src === 'string' && it.src.length > 0, 'src 가 없다: ' + JSON.stringify(it)));
  const saved = plain(w.jisuBatchApi.save(groups, { skipPastConfirm: true }));
  assert.equal(saved && typeof saved, 'object');
});

/* ───────────────────────── ⑦ 퍼징 — 150건 구조 불변식 ───────────────────────── */
test('⑦ 퍼징 150건 — 엉뚱한 조합에도 날짜·구역·글자 규칙이 깨지지 않는다', async () => {
  const w = await batchPage();
  const api = w.jisuBatchApi;
  const heads = ['', '낼 ', '낼모레 ', '모래 ', '글피 ', '아침 ', '저녁 ', '12/11 ', '12/30 ', '오늘~모레 ', '금요일 ', '홍길동: '];
  const bodies = ['출고 24톤', '입고 HH 36t', '피치 12.345t', '포장 2로트', '패키징 3동 4로트 긴급!!', '파레트 300개', '16키로 파렛트 576개',
    '1공장 배차 경기12가3456 18톤', '알루미늄 파우치백 입고 없음', '사각박스 576개', '2공장 c3b 24톤이랑 사각박스 576개', '출고 24톤 내일',
    'L1 18톤', '똥백 2 LOT', '', '작업 다 잡아줘', '주소: 세종시 담당자: 홍길동', '포2 5LOT', 'C동 2로트', '출고 2000톤'];
  const defs = ['inbound', 'outbound', 'packaging', 'pitch', 'environment', 'memo', '*'];
  let s = 20261212;
  const rnd = () => { s = (s * 1103515245 + 12345) & 0x7fffffff; return s / 0x7fffffff; };
  const pick = a => a[Math.floor(rnd() * a.length)];
  let made = 0;
  for (let i = 0; i < 150; i++) {
    const n = 1 + Math.floor(rnd() * 3);
    const lines = [];
    for (let k = 0; k < n; k++) lines.push(pick(heads) + pick(bodies));
    const text = lines.join(rnd() < 0.5 ? '\n' : ' ');
    let groups;
    try { groups = plain(api.parse(w.jisuChiefTest.batchCleanText(text), pick(defs))); }
    catch (e) { assert.fail('파서 예외: ' + e.message + ' ← ' + JSON.stringify(text)); }
    rows(groups).forEach(it => {
      made++;
      assert.match(it.date, /^\d{4}-\d{2}-\d{2}$/, '날짜 형식: ' + JSON.stringify([text, it]));
      assert.ok(it.target, '타겟 없음: ' + JSON.stringify([text, it]));
      assert.ok(typeof it.text === 'string' && it.text.trim(), '빈 글자: ' + JSON.stringify(text));
      assert.ok(it.text.length <= 200, '너무 긴 글자: ' + it.text.slice(0, 40));
      assert.doesNotMatch(it.text, /<(?:script|img|iframe)/i, 'HTML 태그가 글자에 남았다: ' + it.text);
      assert.doesNotMatch(it.text, /(?:낼|낼모레|모래|아참|로트)(?![가-힣])/, '구어체가 남았다: ' + it.text);
      if (it.target !== '*') assert.ok(w.jisuChiefTest.validTarget(it.target) || /^(?:inbound|outbound):/.test(it.target), '모르는 타겟: ' + it.target);
    });
  }
  assert.ok(made > 100, '퍼징에서 만들어진 카드가 너무 적다: ' + made);
  assert.equal(rows(plain(api.parse('', 'inbound'))).length, 0);
});

/* ───────────────────────── ⑧ 비서실장 — 공정 흐름·병목 ───────────────────────── */
function wAt(id, target, text, extra) {
  return Object.assign({ id: id, target: target, kind: 'instruction', text: text, at: '12. 12. 09:00', day: KST }, extra || {});
}
function chiefSeed() {
  const cmds = [
    wAt('i1', 'inbound', 'HH 36 TON'), wAt('i2', 'inbound', '캡 640'), wAt('i3', 'inbound', '사각박스 960', { completed: true, completedAt: '12. 12. 10:00' }),
    wAt('p1', 'pitch', '피치 12 TON'), wAt('p2', 'pitch', '분쇄 3 TON'),
    wAt('a1', 'production-a', '성형 20 TON'), wAt('a2', 'production-a', '성형 5 TON'),
    wAt('a3', 'production-c', '소성 12 TON'), wAt('a4', 'production-h', '소성 3 TON'),
    wAt('k1', 'packaging', '포장 2 LOT'),
    wAt('o1', 'outbound', 'L1 18 TON'), wAt('o2', 'outbound', 'RAS-2 10 TON'), wAt('o3', 'outbound', 'C3B 5 TON', { carried: true, carryCount: 3, carryFrom: shift(-2) })
  ];
  const sch = [
    { id: 's1', date: D1, target: 'outbound', text: '출고 L1 18 TON', applied: false },
    { id: 's2', date: D1, target: 'inbound', text: '입고 SH 8 TON', applied: false, urgent: true }
  ];
  return { 'jisu-commands-v1': JSON.stringify(cmds), 'jisu-schedule-v1': JSON.stringify(sch), 'jisu-memos-v1': '[]', 'jisu-env-log-v1': '[]', 'jisu-env-v1': JSON.stringify({ ack: {} }) };
}

test('⑧ 공정 흐름 — 입고→피치→생산→포장→출고 잔여와 병목·연계 위험을 코드가 계산한다', async () => {
  const p = await load(chiefSeed());
  const w = p.w;
  try {
    assert.deepEqual(p.errors, [], p.errors.join(' | '));
    const snap = w.jisuChief.buildSnapshot();
    const F = w.jisuChiefTest.buildChiefFlowAnalysis(snap);
    assert.ok(F.stages.length >= 5, '공정 단계가 너무 적다: ' + JSON.stringify(F.stages.map(x => x.key)));
    const by = {}; F.stages.forEach(x => { by[x.key] = x; });
    assert.equal(by.inbound.pending, 2, '입고 잔여(완료 1건 제외): ' + by.inbound.pending);
    assert.equal(by.production.pending, 4, '생산 A~H 통합 잔여: ' + by.production.pending);
    assert.equal(by.outbound.pending, 3, '출고 잔여: ' + by.outbound.pending);
    assert.equal(by.outbound.carried, 1);
    assert.ok(F.bottleneck, '병목이 계산되지 않았다');
    assert.ok(F.lines.length >= 2);
    assert.ok(F.deps.some(d => /출고 잔여 3건 > 포장 잔여 1건/.test(d)), '출고>포장 연계 위험: ' + JSON.stringify(F.deps));
    assert.match(F.text, /^\[공정 흐름 · 병목\]/);
    assert.match(F.text, /입고 잔여 2건/);
    /* 프롬프트에도 같은 계산이 실린다 */
    const brief = w.jisuChiefTest.snapshotBrief(snap, '오늘 어디가 막혔어', []);
    assert.match(brief, /\[공정 흐름 · 병목\]/);
    /* 연계 위험이 없을 때는 지어내지 않는다 */
    assert.ok(!/병목 없음/.test(F.text) || F.bottleneck === null);
  } finally { try { w.__jisuClosed = true; } catch (_) { } }
});

test('⑨ 내일 아침 계획 — 달력 예약·이월·가장 급한 구역만으로 순서를 만든다', async () => {
  const p = await load(chiefSeed());
  const w = p.w;
  try {
    const snap = w.jisuChief.buildSnapshot();
    const T = w.jisuChiefTest;
    const plan = T.buildChiefTomorrowPlan(snap);
    assert.match(plan.text, /\[내일 아침 계획\]/);
    assert.match(plan.text, new RegExp('내일\\(' + D1 + '\\) 예약 2건'), '내일 예약 건수: ' + plan.text);
    assert.ok(plan.text.indexOf('입고 SH 8 TON') < plan.text.indexOf('출고 L1 18 TON'), '긴급이 먼저 오지 않았다: ' + plan.text);
    assert.match(plan.text, /이월 1건/, '이월 안내: ' + plan.text);
    const ans = String(T.localAnswer(snap, '내일 아침에 뭐부터 해야 해')).replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ');
    assert.match(ans, /내일 아침 순서/, '키 없음 내일 답변: ' + ans);
    assert.match(ans, /입고 SH 8 TON/);
    /* 예약이 없으면 0건이라고 말한다 */
    const empty = T.buildChiefTomorrowPlan({ day: KST, plans: { today: [], tomorrow: [], upcomingCount: 0, upcomingDays: [] }, work: { zones: [] } });
    assert.match(empty.text, /예약은 0건/);
  } finally { try { w.__jisuClosed = true; } catch (_) { } }
});

test('⑩ 응답 스키마 검증 — 빈 답·잘못된 형식은 실패로 돌리고 배열·길이를 정리한다', async () => {
  const p = await load();
  const w = p.w;
  try {
    const N = w.jisuChiefTest.normalizeChiefReply;
    assert.equal(N(null), null);
    assert.equal(N({ ui: [] }), null, 'reply 가 없으면 실패');
    assert.equal(N({ reply: '   ' }), null);
    assert.equal(N('문자열'), null);
    const ok = N({ reply: '  지수 비서실장입니다. 출고 3건입니다.  ', ui: ['MetricRow|a:1:x', 5], actions: [{ type: 'complete', id: 'o1' }, null, 'x'], followups: ['요약', '', 'a', 'b', 'c'] });
    assert.equal(ok.reply, '지수 비서실장입니다. 출고 3건입니다.');
    assert.deepEqual(ok.ui, ['MetricRow|a:1:x']);
    assert.equal(ok.actions.length, 1);
    assert.equal(ok.followups.length, 3);
    assert.ok(ok.reply.length <= 2400);
    const long = N({ reply: '가'.repeat(5000) });
    assert.equal(long.reply.length, 2400, '긴 답 길이 제한');
    assert.equal(N({ reply: '제어\u0001문자\u0007답' }).reply, '제어 문자 답');
  } finally { try { w.__jisuClosed = true; } catch (_) { } }
});

/* ───────────────────────── ⑪ 즉석 비교표 ───────────────────────── */
test('⑪ 구역 2곳 비교 질문이면 표를 자동으로 — 전체·완료·잔여·이월·상태', async () => {
  const p = await load(chiefSeed());
  const w = p.w;
  try {
    w.jisuChief.buildSnapshot();   /* window.jisuChiefSnap 채움 */
    const host = w.document.createElement('div');
    host.className = 'cb-msg ai';
    host.innerHTML = '<div class="cb-bub">본문</div>';
    w.document.body.appendChild(host);
    w.jisuRenderChiefVisual(host, null, '입고랑 출고 중에 어디가 더 많아 비교해줘', null, null);
    const box = host.querySelector('.cb-vis');
    assert.ok(box, '비교표가 붙지 않았다');
    assert.equal(host.querySelector('.cb-vis-title span').textContent, '구역 비교표');
    const th = [...host.querySelectorAll('.cb-vis-table th')].map(x => x.textContent);
    assert.deepEqual(th, ['구역', '전체', '완료', '잔여', '이월']);
    const cells = [...host.querySelectorAll('.cb-vis-table td')].map(x => x.textContent);
    assert.ok(cells.some(x => /입고/.test(x)), '입고 행이 없다: ' + JSON.stringify(cells));
    assert.ok(cells.some(x => /출고/.test(x)), '출고 행이 없다: ' + JSON.stringify(cells));
    assert.ok(host.querySelectorAll('.cb-vis-table tbody tr').length >= 2);
    /* 일반 질문에는 붙지 않는다 */
    const plainHost = w.document.createElement('div');
    plainHost.className = 'cb-msg ai';
    plainHost.innerHTML = '<div class="cb-bub">본문</div>';
    w.document.body.appendChild(plainHost);
    w.jisuRenderChiefVisual(plainHost, null, '출고 몇 건 남았어?', null, null);
    assert.equal(plainHost.querySelector('.cb-vis'), null, '단건 질문에 표가 붙었다');
  } finally { try { w.__jisuClosed = true; } catch (_) { } }
});
