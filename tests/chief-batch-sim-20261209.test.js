// 실행: node --test tests/chief-batch-sim-20261209.test.js
// 2026-12-09 수뽕 님 — "지수 비서실장 심화훈련·일괄처리 시뮬레이션 버그해결"
//   ① 일괄처리 현장 입력 시뮬레이션에서 찾은 버그 4건
//      · 카톡 복붙 인라인 머리말("[홍길동] [오후 2:10] 출고 …")이 구역 판정을 막아 입고로 떨어지고 "요청드립니다."가 카드가 되던 것
//      · "오전 출고 10 TON" 이 입고로 떨어지던 것 (오전/오후 라벨을 구역으로 오해)
//      · 외부 이송 한 줄("포항 → 세종2공장 12/10 08시 도착")이 '출발'로 적히고 도착지 이름이 "세종 / 2공장"으로 찢어지던 것
//      · 구역·교대가 붙은 톤수 줄이 '5열 톤수' 경고로 세어지던 것
//   ② 비서실장 심화 — 7구역 실시간 알림·상태(getZoneAlertInfo)와 생산 A~H 통합이 맥락·프롬프트·로컬 답변에 없어
//      "지금 제일 급한 구역"·"생산 몇 건"·"구역 알림 상태" 가 작업 목록만 나열하던 것을 고친 것
//   ③ 이월 모달 [확인]·[전체 확인] 과 같은 경로(carry_confirm)를 비서실장이 쓸 수 있게 한 것
//   ④ 기존 금지 규칙(동파·배관, 사다리 안내 금지)과 일괄처리 기존 규칙의 회귀 없음
// 가짜 Firebase + 가짜 IndexedDB + 가짜 fetch: 운영 DB·Web Push·Gemini 로 나가지 않는다.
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
/* 2026-12-10 — TODAY 를 고정 날짜('2026-12-09')로 두면 다음 날부터 '5일+ 미청소'·'지난 날짜 마감'이
   하루씩 밀려 이 파일이 날짜에 따라 실패했다. 기준일을 실행 당일(KST)로 두고 시드 날짜를 같이 옮긴다.
   검사하는 내용(장기이월·청소지연 19일·이월 확인)은 그대로다. */
const TODAY = new Date(Date.now() + 9 * 3600000).toISOString().slice(0, 10);
const TODAY_MD = TODAY.slice(5, 7) + '. ' + TODAY.slice(8, 10) + '.';
const dayShift = n => new Date(Date.parse(TODAY + 'T00:00:00Z') + n * 86400000).toISOString().slice(0, 10);
const sleep = ms => new Promise(r => setTimeout(r, ms));

const CMD = [
  { id: 'c1', target: 'outbound:C3B', kind: 'instruction', text: 'C3B 남경 12 TON', at: TODAY_MD + ' 09:00', day: TODAY },
  { id: 'c2', target: 'outbound:C3B', kind: 'instruction', text: 'C3B 남경 12 TON', at: TODAY_MD + ' 09:05', day: TODAY },
  { id: 'c3', target: 'outbound:L1', kind: 'instruction', text: 'PAS-L1 8 TON', at: TODAY_MD + ' 09:10', day: TODAY, completed: true, completedAt: TODAY_MD + ' 10:00' },
  { id: 'c4', target: 'inbound', kind: 'instruction', text: '사각박스 슬리브 960', at: TODAY_MD + ' 08:30', day: TODAY },
  { id: 'c5', target: 'inbound', kind: 'instruction', text: '캡 640', at: TODAY_MD + ' 08:35', day: TODAY, completed: true, short: true, review: 'pending', done: 400, goal: '640' },
  { id: 'c6', target: 'production-a', kind: 'instruction', text: '생산 A 10 TON', at: TODAY_MD + ' 07:50', day: TODAY },
  { id: 'c7', target: 'production-b', kind: 'instruction', text: '생산 B 5 TON', at: TODAY_MD + ' 07:55', day: TODAY, completed: true, completedAt: TODAY_MD + ' 11:00' },
  { id: 'c8', target: 'packaging', kind: 'instruction', text: '똥백 2 LOT', at: TODAY_MD + ' 08:10', day: TODAY, carried: true, carryFrom: dayShift(-1), carryCount: 3, origDay: dayShift(-1) },
  { id: 'c9', target: 'pitch', kind: 'instruction', text: '피치 입고 4 PLT', at: TODAY_MD + ' 08:20', day: TODAY, working: true },
  { id: 'c10', target: '*', kind: 'notice', text: '안전교육 실시', at: TODAY_MD + ' 07:00', day: TODAY },
  { id: 'c11', target: 'environment', kind: 'instruction', text: '3,4호기 청소', at: TODAY_MD + ' 07:10', day: TODAY },
  { id: 'c12', target: 'inbound', kind: 'instruction', text: '캡 320 이월', at: TODAY_MD + ' 08:40', day: TODAY, carried: true, carryFrom: dayShift(-1), carryCount: 1, origDay: dayShift(-1) },
  { id: 'c13', target: 'packaging', kind: 'instruction', text: '부족 완료 판단 대기 건', at: TODAY_MD + ' 08:45', day: TODAY, carried: true, carryFrom: dayShift(-1), carryCount: 2, origDay: dayShift(-1), completed: true, short: true, review: 'pending' }
];
const MEMOS = [
  { id: 'm1', target: '*', text: '파렛트 파손 보고', urgent: true, at: TODAY_MD + ' 08:00', day: TODAY },
  { id: 'm2', target: '출고', text: '도색 냄새', at: TODAY_MD + ' 09:30', day: TODAY, ack: true }
];

let P = null;
async function load(seedExtra) {
  if (P) return P;
  const errors = [];
  const vc = new VirtualConsole();
  const envOnly = m => /Not implemented: (HTMLCanvasElement\.prototype\.getContext|window\.scrollTo)/.test(m);
  vc.on('jsdomError', e => { const m = String(e.message || e); if (!envOnly(m)) errors.push('jsdom: ' + m.slice(0, 200)); });
  vc.on('error', (...a) => { const m = a.map(String).join(' '); if (!envOnly(m)) errors.push('error: ' + m.slice(0, 200)); });
  const fake = makeFakeFirebase();
  const seed = Object.assign({
    'jisu-commands-v1': JSON.stringify(CMD),
    'jisu-memos-v1': JSON.stringify(MEMOS),
    /* 청소 이력도 기준일 기준 10일·19일 전 — '5일+ 미청소 2곳 (최대 19일)' 검사가 날마다 같다 */
    'jisu-env-log-v1': JSON.stringify([{ unit: '3,4', day: dayShift(-10) }, { unit: '5,6', day: dayShift(-19) }])
  }, seedExtra || {});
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
      w.fetch = () => Promise.resolve({ ok: true, status: 200, json: () => Promise.resolve({}), text: () => Promise.resolve('') });
      w.XMLHttpRequest = class { open() { } send() { } setRequestHeader() { } addEventListener() { } };
      w.JISU_SCHEDULE_APPLY_TIME = { hour: 23, minute: 59 };
      Object.entries(seed).forEach(([k, v]) => w.localStorage.setItem(k, v));
    }
  });
  await sleep(1700);
  P = { w: dom.window, dom, errors };
  return P;
}
if (typeof test.after === 'function') test.after(async () => {
  if (P) { try { P.w.__jisuClosed = true; } catch (_) { } quietWindow.stop(P.w); }
  await sleep(120); quietWindow.closeAll(); await sleep(120);
});

/* jsdom 쪽 배열은 node:assert/strict 의 deepEqual 이 참조 비교로 본다 — 순수 JSON 으로 옮긴다 */
const plain = v => JSON.parse(JSON.stringify(v));
const flat = t => String(t).replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim();
function parse(w, text, def) {
  const gs = w.jisuBatchApi.parse(text, def || 'inbound') || [];
  return plain(gs.map(g => ({ date: g.date, items: (g.items || []).map(it => ({ target: it.target, kind: it.kind, text: it.text, urgent: !!it.urgent })) })));
}

/* ───────── ① 일괄처리 — 카톡 복붙 ───────── */
test('① 카톡 복붙 — 인라인 머리말·서술 어미가 구역 판정과 카드 수를 망치지 않는다', async () => {
  const p = await load(); const w = p.w;
  assert.deepEqual(p.errors, [], p.errors.join(' | '));
  const r = parse(w, '[홍길동] [오후 2:10] 출고 20 TON 상차 부탁드립니다.\n입고 사각박스 960개\n요청드립니다.');
  assert.equal(r.length, 1, '날짜 묶음이 1개가 아니다');
  const items = r[0].items;
  assert.equal(items.length, 2, '"요청드립니다." 가 카드가 됐거나 작업이 빠졌다: ' + JSON.stringify(items));
  assert.deepEqual(items.map(i => i.target), ['outbound', 'inbound'], '머리말 붙은 출고 줄이 구역을 못 읽었다: ' + JSON.stringify(items));
  assert.equal(items[0].text, '20 TON 상차', '부탁 문구·머리말이 카드 글자에 남았다: ' + items[0].text);
  assert.equal(items[1].text, '사각박스 960 EA');
  /* 시각만 붙은 머리말도 같은 규칙 */
  const r2 = parse(w, '[오전 9:05] 출고 C3B 12 TON');
  assert.deepEqual(r2[0].items.map(i => [i.target, i.text]), [['outbound:C3B', '12 TON']]);
  /* 구역명 대괄호는 머리말로 오인해 지우지 않는다 — 구역은 그대로, 품목은 하위 버튼으로 간다 */
  const r3 = parse(w, '[출고] [오후 2:10] C3B 12 TON');
  assert.deepEqual(r3[0].items.map(i => [i.target, i.text]), [['outbound:C3B', '12 TON']]);
  await sleep(40); quietWindow.stop(w);
});

/* ───────── ② 일괄처리 — 오전/오후 ───────── */
test('② "오전 출고 10 TON" 은 출고, "오후 입고 5 TON" 은 입고 — 교대 표기를 구역으로 읽지 않는다', async () => {
  const p = await load(); const w = p.w;
  const r = parse(w, '오전 출고 10 TON\n오후 입고 5 TON');
  const items = r[0].items;
  assert.deepEqual(items.map(i => i.target), ['outbound', 'inbound'], JSON.stringify(items));
  assert.deepEqual(items.map(i => i.text), ['오전 10 TON', '오후 5 TON'], '교대 표기가 글자에서 사라졌다: ' + JSON.stringify(items.map(i => i.text)));
  assert.equal(w.jisuBatchApi.warnings().length, 0, '구역·교대가 붙은 톤수 줄이 5열 톤수 경고로 세어졌다: ' + JSON.stringify(w.jisuBatchApi.warnings()));
  await sleep(40); quietWindow.stop(w);
});

/* ───────── ③ 일괄처리 — 외부 이송 한 줄 ───────── */
test('③ 외부 이송 한 줄 — 들어오는 물량은 "도착 필요", 도착지 이름(세종2공장)을 자르지 않는다', async () => {
  const p = await load(); const w = p.w;
  const r = parse(w, '포항 → 세종2공장 12/10 08시 도착');
  assert.equal(r.length, 1);
  assert.equal(r[0].date, '2026-12-10', '도착 날짜로 잡히지 않았다: ' + r[0].date);
  assert.equal(r[0].items[0].target, 'inbound');
  assert.match(r[0].items[0].text, /도착 필요/, '들어오는 물량이 "출발"로 적혔다: ' + r[0].items[0].text);
  assert.ok(r[0].items[0].text.indexOf('출발') < 0, '들어오는 물량에 "출발"이 붙었다: ' + r[0].items[0].text);
  assert.match(r[0].items[0].text, /포항 → 세종2공장/, '도착지 이름이 찢어졌다: ' + r[0].items[0].text);
  /* 나가는 물량은 그대로 출발 */
  const o = parse(w, '세종2공장 → 포항인조음극재 08시 출발');
  assert.equal(o[0].items[0].target, 'outbound');
  assert.match(o[0].items[0].text, /08시 출발/);
  assert.match(o[0].items[0].text, /세종2공장 → 포항인조음극재/, '출발지 이름이 찢어졌다: ' + o[0].items[0].text);
  await sleep(40); quietWindow.stop(w);
});

/* ───────── ④ 일괄처리 — 기존 규칙 회귀 ───────── */
test('④ 기존 일괄처리 규칙은 그대로 — 섹션 분배·월간 4종·똥백·표·공장간 이송·동일공장 경고', async () => {
  const p = await load(); const w = p.w;
  const sec = parse(w, '금일 소모품 입고내역\n사각박스 슬리브 960\n캡 640입니다.');
  assert.deepEqual(sec[0].items.map(i => [i.target, i.text]), [['inbound', '사각박스 슬리브 960'], ['inbound', '캡 640']], JSON.stringify(sec));
  const four = parse(w, 'C3B 12 TON\nCP3K 5 TON\nPAS-L1 8 TON\nCN19G1 6 TON');
  assert.deepEqual(four[0].items.map(i => i.target), ['outbound:C3B', 'outbound:CP3K', 'outbound:L1', 'outbound:RAS-2'], JSON.stringify(four));
  /* 2026-12-12 Patch 7 — 1공장 단독 행(2공장 언급·이송 화살표 없음)은 세종2공장 작업이 아니므로 카드로 만들지 않는다.
     조용히 사라지지 않도록 batchWarnings 에 "1공장 배차 N건 자동 제외" 를 남긴다. */
  const one = parse(w, '1공장 C3B 12 TON');
  assert.equal(one.length, 0, '1공장 단독 행이 카드가 됐다: ' + JSON.stringify(one));
  assert.ok(w.jisuBatchApi.warnings().some(t => /1공장 배차 1건/.test(t)), '1공장 제외 안내가 없다: ' + JSON.stringify(w.jisuBatchApi.warnings()));
  const dd = parse(w, '12/10 똥백?');
  assert.deepEqual([dd[0].date, dd[0].items[0].target], ['2026-12-10', 'packaging'], JSON.stringify(dd));
  const tb = parse(w, '| 12/9 | 출고 | 20 TON |\n| 12/10 | 입고 | 5 TON |');
  assert.deepEqual(tb.map(g => [g.date, g.items[0].target, g.items[0].text]), [['2026-12-09', 'outbound', '20 TON'], ['2026-12-10', 'inbound', '5 TON']], JSON.stringify(tb));
  const tr = parse(w, '2공장 → 1공장 20 TON');
  assert.equal(tr[0].items[0].target, 'outbound:2공장→1공장', JSON.stringify(tr));
  const same = parse(w, '세종2공장 → 세종2공장 이동 10 TON');
  assert.equal(same[0].items[0].target, 'inbound', '동일 공장 이동이 출고로 잡혔다');
  assert.ok(w.jisuBatchApi.warnings().some(t => /같은 공장 안 이동/.test(t)), '동일 공장 이동 경고가 없다');
  const urg = parse(w, '!출고 20 TON');
  assert.equal(urg[0].items[0].urgent, true, '긴급 표시가 사라졌다');
  await sleep(40); quietWindow.stop(w);
});

/* ───────── ⑤ 비서실장 맥락 — 구역 알림·생산 통합 ───────── */
test('⑤ 스냅샷에 7구역 실시간 알림과 생산 A~H 통합이 실리고, 가장 급한 구역을 고른다', async () => {
  const p = await load(); const w = p.w;
  const snap = w.jisuChief.buildSnapshot();
  assert.equal(Array.isArray(snap.zoneAlerts), true, 'zoneAlerts 가 없다');
  assert.equal(snap.zoneAlerts.length, 7, '7구역이 아니다: ' + JSON.stringify(snap.zoneAlerts));
  assert.deepEqual(plain(snap.zoneAlerts.map(z => z.name)), ['출고', '입고', '생산', '포장 2동', '포장 3동', '피치', '환경']);
  const pkg = snap.zoneAlerts.find(z => z.key === 'packaging');
  assert.equal(pkg.level, 'danger', '3회 이월 포장이 danger 가 아니다: ' + JSON.stringify(pkg));
  assert.match(pkg.badge, /장기이월/);
  const env = snap.zoneAlerts.find(z => z.key === 'environment');
  assert.equal(env.level, 'danger', '5일+ 미청소 환경이 danger 가 아니다: ' + JSON.stringify(env));
  assert.match(env.text, /5일\+ 미청소 2곳 \(최대 19일\)/, JSON.stringify(env));
  assert.equal(snap.worstZone && snap.worstZone.key, 'packaging', '가장 급한 구역이 포장 2동이 아니다: ' + JSON.stringify(snap.worstZone));
  /* 생산 A~H 통합 */
  assert.equal(snap.production.total, 2, '생산 통합 건수: ' + JSON.stringify(snap.production));
  assert.equal(snap.production.done, 1);
  assert.equal(snap.production.remaining, 1);
  /* 화면(HOME 구역별 알림)과 같은 함수를 쓴다 */
  assert.match(html, /window\.jisuZoneAlertSnapshot=buildZoneAlertSnapshot;/);
  /* 프롬프트에 실제로 실린다 */
  const brief = w.jisuChiefTest.snapshotBrief(snap, '지금 제일 급한 구역 어디야?', []);
  assert.match(brief, /■ 구역별 알림 · 상태\(사이드바 HOME 과 같은 실시간 판정\)/);
  assert.match(brief, /포장 2동: \[danger\]/);
  assert.match(brief, /※ 지금 가장 급한 구역: 포장 2동/);
  assert.match(brief, /■ 생산 A~H 통합\(사이드바 별 한 줄\): 전체 2건 · 완료 1 · 잔여 1/);
  /* 구역 알림 질문은 알림 섹션을 싣는다 */
  const c1 = w.jisuChiefTest.selectSmartContext('구역별 알림 상태 알려줘', snap, []);
  assert.ok(plain(c1.sections).indexOf('alerts') >= 0, '알림 섹션이 빠졌다: ' + JSON.stringify(c1));
  assert.ok(plain(c1.sections).indexOf('work') >= 0);
  await sleep(40); quietWindow.stop(w);
});

/* ───────── ⑥ 비서실장 로컬 답변 (키 없음) ───────── */
test('⑥ 키가 없어도 급한 구역·생산 통합·구역 건수·이월 확인을 정확히 답한다', async () => {
  const p = await load(); const w = p.w;
  const snap = w.jisuChief.buildSnapshot();
  const a1 = flat(w.jisuChiefTest.localAnswer(snap, '지금 제일 급한 구역 어디야?'));
  assert.match(a1, /가장 급한 구역은 포장 2동/, a1);
  assert.match(a1, /장기이월 1/, a1);
  const a2 = flat(w.jisuChiefTest.localAnswer(snap, '구역별 알림 상태 알려줘'));
  assert.match(a2, /청소지연 2/, a2);
  const a3 = flat(w.jisuChiefTest.localAnswer(snap, '생산 몇 건이야?'));
  assert.match(a3, /생산 A~H 통합 2건 중 완료 1 · 잔여 1/, a3);
  assert.match(a3, /생산A — 전체 1 · 완료 0 · 잔여 1/, a3);
  const a4 = flat(w.jisuChiefTest.localAnswer(snap, '입고 끝난 거 있어?'));
  assert.match(a4, /입고 전체 3건 · 완료 1 · 잔여 2/, a4);
  assert.match(a4, /캡 640/, a4);
  const a5 = flat(w.jisuChiefTest.localAnswer(snap, '이월 진행 중인 거 전체 확인해줘'));
  assert.match(a5, /\[확인\]·\[전체 확인\]/, a5);
  assert.match(a5, /삭제 아님/, a5);
  await sleep(40); quietWindow.stop(w);
});

/* ───────── ⑦ 프롬프트 규칙 ───────── */
test('⑦ 프롬프트 — 새 규칙(구역 알림·생산 통합·이월 확인)과 기존 금지 규칙이 함께 있다', async () => {
  const p = await load(); const w = p.w;
  const rules = w.jisuChiefTest.chiefSystemRules();
  assert.match(rules, /구역 알림 규칙/);
  assert.match(rules, /생산 통합/);
  assert.match(rules, /이월 확인: 이월 목록의 \[확인\]·\[전체 확인\]/);
  assert.match(rules, /carry_confirm/);
  /* 기존 금지 규칙 유지 */
  assert.match(rules, /동파·배관 동결 안내는 하지 말 것/);
  assert.match(rules, /사다리/);
  assert.ok(rules.indexOf('고소작업') < 0, '금지 문구 수를 늘리는 표현이 규칙에 들어갔다');
  assert.match(rules, /\[적용 확인\]을 누를 때 반영/);
  assert.match(rules, /batch_schedule/);
  /* 문자 프롬프트에도 같은 규칙 */
  assert.match(html, /'구역 알림 규칙: \[구역별 알림 · 상태\] 는 사이드바 HOME/);
  assert.match(html, /'생산 통합: 생산은 \[생산 A~H 통합\]/);
  assert.match(html, /'이월 확인: \[확인\]·\[전체 확인\]/);
  /* 고소 언급은 금지 두 줄뿐 (기존 회귀 규칙) */
  const hits = html.split('\n').filter(l => l.includes('고소'));
  assert.equal(hits.length, 2, '고소 언급이 금지 두 줄 외에 더 있다: ' + hits.join(' | '));
  await sleep(40); quietWindow.stop(w);
});

/* ───────── ⑧ 이월 [확인]·[전체 확인] ───────── */
test('⑧ 이월 [확인]·[전체 확인] — 부족 판단 대기 건은 빼고, 작업완료 + 그날 마감으로 목록에서 내린다', async () => {
  const p = await load(); const w = p.w;
  const snap = w.jisuChief.buildSnapshot();
  /* all:true → 이월 중이고 부족 판단 대기가 아닌 항목만 (c8 · c12), c13 은 제외 */
  const acts = plain(w.jisuChiefTest.normalizeActions([{ type: 'carry_confirm', all: true }], snap));
  assert.equal(acts.length, 1, JSON.stringify(acts));
  assert.deepEqual(acts[0].ids.slice().sort(), ['c12', 'c8'], '대상이 다르다: ' + JSON.stringify(acts[0]));
  assert.equal(acts[0].all, true);
  assert.match(w.jisuChiefTest.describeAction(acts[0]), /이월 확인\(작업완료 \+ 그날 마감\) — 2건 \(전체\)/);
  /* 건별 지정 — 이월이 아닌 카드는 무시한다 */
  const one = plain(w.jisuChiefTest.normalizeActions([{ type: 'carry_confirm', ids: ['c8', 'c1'] }], snap));
  assert.deepEqual(one[0].ids, ['c8'], JSON.stringify(one));
  /* 실행 — 모달 [전체 확인] 과 같은 함수(okConfirmAll)로 저장 1회 */
  let writes = 0;
  const proto = w.Storage.prototype;
  const orig = proto.setItem;
  proto.setItem = function (k, v) { if (k === 'jisu-commands-v1') writes++; return orig.call(this, k, v); };
  let ok = false;
  try { ok = w.__jisuChiefRunAction({ type: 'carry_confirm', ids: ['c8', 'c12'], all: true }); }
  finally { proto.setItem = orig; }
  assert.equal(ok, true, '이월 확인 실행이 실패했다');
  assert.equal(writes, 1, "'전체 확인' 이 저장을 " + writes + '회 했다 (1회여야 한다)');
  const all = JSON.parse(w.localStorage.getItem('jisu-commands-v1') || '[]');
  const byId = Object.fromEntries(all.map(x => [x.id, x]));
  ['c8', 'c12'].forEach(id => {
    assert.equal(byId[id].completed, true, id + ' 가 작업완료가 아니다');
    assert.equal(byId[id].closed, true, id + ' 가 마감되지 않아 목록에 남는다');
    assert.equal(byId[id].review, 'ok');
    assert.equal(byId[id].reviewNote, '이월 확인 완료');
  });
  assert.equal(byId.c13.closed, undefined, '부족 판단 대기 건까지 마감했다');
  assert.equal(byId.c13.review, 'pending', '부족 판단 대기 건의 판단 대기가 풀렸다');
  await sleep(40); quietWindow.stop(w);
});

/* ───────── ⑨ 일괄 저장 — 오늘 날짜 알림·중복 ───────── */
test('⑨ 오늘 날짜 일괄 저장은 등록 알림을 보내고(2건까지는 건별), 같은 내용 재저장은 중복으로 건너뛴다', async () => {
  const p = await load(); const w = p.w;
  const sent = [];
  w.jisuSendNtfy = rec => sent.push(rec);
  const before = JSON.parse(w.localStorage.getItem('jisu-commands-v1') || '[]').length;
  const res = plain(w.jisuBatchApi.applyText('금일 소모품 입고내역\n테이프 200\n장갑 300개', 'inbound', { skipPastConfirm: true }));
  assert.equal(res.ok, true, JSON.stringify(res));
  assert.equal(res.addedCount, 2, '2건이 등록되지 않았다: ' + JSON.stringify(res));
  const all = JSON.parse(w.localStorage.getItem('jisu-commands-v1') || '[]');
  assert.equal(all.length, before + 2);
  assert.ok(all.some(x => x.target === 'inbound' && x.text === '테이프 200'));
  assert.ok(all.some(x => x.target === 'inbound' && x.text === '장갑 300 EA'), '수량 정규화가 안 됐다: ' + JSON.stringify(all.slice(-2)));
  assert.equal(sent.length, 2, '오늘 등록 2건의 알림이 ' + sent.length + '회 나갔다 (2건까지는 건별 1회)');
  const sentTxt = sent.map(x => String(x && (x.text || x.body || ''))).join(' / ');
  assert.match(sentTxt, /테이프/, '알림 본문에 등록 내용이 없다: ' + sentTxt);
  assert.match(sentTxt, /장갑/, '알림 본문에 등록 내용이 없다: ' + sentTxt);
  /* 같은 내용 다시 저장 — 오늘 미마감 항목과 중복이라 새로 등록하지 않는다 (BUG-01) */
  const res2 = plain(w.jisuBatchApi.applyText('금일 소모품 입고내역\n테이프 200\n장갑 300개', 'inbound', { skipPastConfirm: true, allowRepeat: true })); /* 3초 동일 페이로드 가드(2026-12-20)를 건너뛰고 내용 중복을 본다 */
  assert.equal(res2.ok, true);
  assert.equal(res2.addedCount, 0, '같은 내용이 또 등록됐다: ' + JSON.stringify(res2));
  assert.equal(res2.dupCount, 2, '중복으로 세지 않았다: ' + JSON.stringify(res2));
  assert.equal(JSON.parse(w.localStorage.getItem('jisu-commands-v1') || '[]').length, before + 2);
  await sleep(40); quietWindow.stop(w);
});

/* ───────── ⑪ 일괄처리 퍼징 — 무작위 현장 입력 300건 ───────── */
test('⑩ 퍼징 300건 — 예외 0 · 날짜/구역/글자 불변식이 깨지지 않는다', async () => {
  const p = await load(); const w = p.w;
  let seed = 20261209;
  const rnd = () => { seed = (seed * 1103515245 + 12345) % 2147483648; return seed / 2147483648; };
  const pick = a => a[Math.floor(rnd() * a.length)];
  const ZONE = ['출고', '입고', '포장', '피치', '환경', '생산 A', '생산 B', '생산 H', '창고', '1동', '2동', '3동', '전체', '공지', '[출고]', '(입고)', '특이사항', '똥백', '출하준비'];
  const QTY = ['20 TON', '5 t', '2 LOT', '3 PLT', '960 EA', '640개', '1대', '576 EA', '파렛트 5개', '52.5', '0', '10톤', '12,000 KG', ''];
  const DATE = ['', '12/9 ', '12/10 ', '2026-12-11 ', '오늘 ', '내일 ', '월·수 ', '12월 12일 ', '1/1 ', '13/45 '];
  const SUP = ['', '상차 ', '하차 ', '부탁드립니다.', '입니다.', '요청드립니다.', '!', '[긴급] ', '※ 참고', '###', '김주임] [오후 2:10] '];
  const PLACE = ['', '2공장 → 1공장 ', '세종2공장 → 포항 ', '포항 → 세종2공장 ', 'C3B ', 'CP3K ', 'PAS-L1 ', 'CN19G1 ', '1, 2동 ', '09:00 ', '오전 ', '오후 '];
  const VALID = /^(?:\*|W|[1-4]|outbound|inbound|packaging|packaging-d|pitch|environment|production-[a-h]|(?:outbound|inbound):.+)$/;
  const bad = [];
  for (let i = 0; i < 300; i++) {
    const lines = [];
    const n = 1 + Math.floor(rnd() * 4);
    for (let j = 0; j < n; j++) lines.push((j === 0 ? pick(DATE) : '') + pick(SUP) + pick(PLACE) + pick(ZONE) + ' ' + pick(QTY));
    const text = lines.join('\n');
    let gs = [];
    try { gs = plain(w.jisuBatchApi.parse(text, 'inbound') || []); }
    catch (e) { bad.push({ kind: 'THROW', text, err: String(e && e.message) }); continue; }
    gs.forEach(g => {
      if (!/^\d{4}-\d{2}-\d{2}$/.test(g.date)) bad.push({ kind: 'DATE', text, date: g.date });
      (g.items || []).forEach(it => {
        if (!VALID.test(String(it.target))) bad.push({ kind: 'TARGET', text, target: it.target });
        if (!it.text || String(it.text).length > 400) bad.push({ kind: 'TEXT', text, it: it.text });
      });
    });
  }
  assert.deepEqual(bad.slice(0, 5), [], '퍼징 불변식 위반 ' + bad.length + '건');
  await sleep(40); quietWindow.stop(w);
});

/* ───────── ⑪ 빌드 동기화 ───────── */
test('⑪ 빌드 태그 — index.html meta · sw.js 머리말 · 캐시 버스팅이 같은 빌드다', async () => {
  const build = (html.match(/<meta name="jisu-build" content="(\d{12})">/) || [])[1];
  assert.ok(build, 'jisu-build meta 가 없다');
  const sw = fs.readFileSync(path.join(__dirname, '..', 'JISU', 'sw.js'), 'utf8');
  assert.ok(sw.indexOf('jisu-sw ' + build) >= 0, 'sw.js 머리말이 ' + build + ' 이 아니다');
  ['./qr-gen.js?v=' + build, 'plant-map.webp?v=' + build, 'plant-map-rain.webp?v=' + build, 'plant-map-snow.webp?v=' + build]
    .forEach(s => assert.ok(html.indexOf(s) >= 0, '캐시 버스팅이 이번 빌드가 아니다: ' + s));
  /* 2026-12-18: login-gate.js 만 별도 꼬리표(?v=202612181220)로 올렸다 — 페이지 빌드 꼬리표·다른 에셋은 그대로 */
  var _lgv = (html.match(/login-gate\.js\?v=(\d{12})/) || [])[1];
  assert.ok(_lgv && _lgv >= build, 'login-gate.js 캐시 버스팅이 빌드보다 뒤처졌다: ' + _lgv);
  /* 다른 자산(mascot·지도 등)의 ?v= 는 그 자산의 버전이라 건드리지 않는다 — 빌드 표식만 본다 */
  const metas = Array.from(html.matchAll(/name="jisu-build" content="(\d{12})"/g)).map(m => m[1]);
  assert.deepEqual(metas, [build], 'jisu-build meta 가 여러 개거나 다르다: ' + metas.join(','));
  const swBuilds = Array.from(sw.matchAll(/jisu-sw (\d{12})/g)).map(m => m[1]);
  assert.deepEqual(swBuilds, [build], 'sw.js 머리말 빌드 표식: ' + swBuilds.join(','));
  assert.ok(fs.readFileSync(path.join(__dirname, 'README.md'), 'utf8').indexOf(build) >= 0, 'tests/README.md 에 이번 빌드가 없다');
});
