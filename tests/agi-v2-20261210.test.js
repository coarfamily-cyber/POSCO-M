// 실행: NODE_PATH=<jsdom 설치 경로> node --test tests/agi-v2-20261210.test.js
// 2026-12-10 수뽕 님 — "비서실장이랑 일괄처리 지금보다 더 똑똑한 AGI 만들어줘" (2단계 고도화)
//   ① 실행력 확장 — edit_work(내용·구역·날짜·긴급) · move_work · delete_work · undo_batch(일괄 되돌리기)
//   ② 현장 장기 기억(buildChiefMemoryPrompt) ↔ 일괄등록 모달·사진 OCR 프롬프트 양방향 통합
//   ③ 자가 검증 — 미리보기의 [확인 필요] 표시(날짜 보정·구역 추정·단위 혼동·기존 중복)
//   ④ 연속 대화 맥락 — lastPlan·lastExec·lastBatch 컨텍스트 + 수정·삭제·되돌리기 Pro 라우팅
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
const BUILD = (html.match(/<meta name="jisu-build" content="(\d{12})">/) || [])[1];
const sleep = ms => new Promise(r => setTimeout(r, ms));
const KST = new Date(Date.now() + 9 * 3600000).toISOString().slice(0, 10);
const shift = n => new Date(Date.parse(KST + 'T00:00:00Z') + n * 86400000).toISOString().slice(0, 10);
const D1 = shift(1), D2 = shift(2);

let P = null;
const opened = [];
async function load(seedExtra) {
  const errors = [];
  const vc = new VirtualConsole();
  const envOnly = m => /Not implemented: (HTMLCanvasElement\.prototype\.getContext|window\.scrollTo)/.test(m);
  vc.on('jsdomError', e => { const m = String(e.message || e); if (!envOnly(m)) errors.push('jsdom: ' + m.slice(0, 200)); });
  vc.on('error', (...a) => { const m = a.map(String).join(' '); if (!envOnly(m)) errors.push('error: ' + m.slice(0, 200)); });
  const fake = makeFakeFirebase();
  const calls = [];
  const seed = Object.assign({}, seedExtra || {});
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
      w.fetch = (url, opts) => {
        const u = String(url);
        if (u.indexOf('generativelanguage') >= 0) {
          calls.push({ url: u, body: opts && opts.body ? String(opts.body) : '' });
          if (w.__geminiReply) return Promise.resolve({ ok: true, status: 200, json: () => Promise.resolve(w.__geminiReply) });
          return Promise.resolve({ ok: false, status: 400, json: () => Promise.resolve({ error: { message: 'API key not valid' } }) });
        }
        return Promise.resolve({ ok: true, status: 200, json: () => Promise.resolve({}), text: () => Promise.resolve('') });
      };
      w.XMLHttpRequest = class { open() { } send() { } setRequestHeader() { } addEventListener() { } };
      w.JISU_SCHEDULE_APPLY_TIME = { hour: 23, minute: 59 };
      w.localStorage.setItem('jisu-admin-session-v1', JSON.stringify({ role: 'dev', id: '7777', sid: 'test-dev', device: 'desktop', at: Date.now() }));
      Object.entries(seed).forEach(([k, v]) => w.localStorage.setItem(k, v));
    }
  });
  await sleep(1800);
  P = { w: dom.window, dom, errors, calls };
  opened.push(P);
  return P;
}
if (typeof test.after === 'function') test.after(async () => {
  opened.forEach(p => { try { p.w.__jisuClosed = true; } catch (_) { } quietWindow.stop(p.w); });
  await sleep(150); quietWindow.closeAll(); await sleep(200);
});

const plain = v => JSON.parse(JSON.stringify(v));
const cmds = w => JSON.parse(w.localStorage.getItem('jisu-commands-v1') || '[]');
const sched = w => JSON.parse(w.localStorage.getItem('jisu-schedule-v1') || '[]');
const cmdText = (w, id) => (cmds(w).find(x => x.id === id) || {}).text;
const replyOf = obj => ({ candidates: [{ content: { parts: [{ text: typeof obj === 'string' ? obj : JSON.stringify(obj) }] } }] });
const seedCmds = (list) => ({ 'jisu-commands-v1': JSON.stringify(list) });
const workItem = (id, target, text, extra) => Object.assign({ id, target, kind: 'instruction', text, at: '12. 10. 09:00', day: KST }, extra || {});

/* ───────── ① 스키마·라벨·프롬프트 규칙 ───────── */
test('① 스키마·라벨·프롬프트 — 수정·이동·삭제·되돌리기가 정식 액션으로 실린다', async () => {
  const p = await load(); const w = p.w;
  assert.deepEqual(p.errors, [], p.errors.join(' | '));
  const c = w.jisuChiefTest;
  const props = plain(c.responseSchema.properties.actions.items.properties);
  const en = plain(props.type.enum);
  ['edit_work', 'delete_work', 'move_work', 'undo_batch', 'carry_confirm'].forEach(t => assert.ok(en.includes(t), 'enum 에 없다: ' + t));
  ['ids', 'all', 'newTarget', 'newText', 'newDate', 'newUrgent', 'batchToken'].forEach(k => assert.equal(props[k].type, k === 'ids' ? 'ARRAY' : (k === 'all' || k === 'newUrgent' ? 'BOOLEAN' : 'STRING'), '스키마 필드: ' + k));
  const rules = c.chiefSystemRules();
  ['move_work', 'edit_work', 'delete_work', 'undo_batch', '직전 제안'].forEach(k => assert.match(rules, new RegExp(k), '규칙에 없다: ' + k));
  assert.match(rules, /현장 규칙 저장/);
  assert.match(html, new RegExp('meta name="jisu-build" content="' + BUILD + '"'), '빌드 태그가 ' + BUILD + ' 가 아니다');
  await sleep(30); quietWindow.stop(w);
});

/* ───────── ② edit_work — id 로 찾아 내용·구역·긴급을 고친다 ───────── */
test('② edit_work — 집계 id 로 기존 금일작업의 내용·구역·긴급을 고치고, 애매하면 실행하지 않는다', async () => {
  const w = (await load(seedCmds([
    workItem('c1', 'inbound', '캡 640'),
    workItem('c2', 'outbound', '출고 L1 18 TON'),
    workItem('c3', 'outbound', '출고 L1 18 TON'),
    workItem('c4', 'inbound', '테이프 10 EA')
  ]))).w;
  const T = w.jisuChiefTest;
  const snap = w.jisuChief.buildSnapshot();

  /* ① 내용·긴급 수정 */
  const a1 = plain(T.normalizeActions([{ type: 'edit_work', id: 'c1', newText: '캡 800', newUrgent: true }], snap));
  assert.equal(a1.length, 1, JSON.stringify(a1));
  assert.equal(a1[0].type, 'edit_work');
  assert.equal(a1[0].newText, '캡 800');
  assert.equal(a1[0].newUrgent, true);
  assert.match(T.describeAction(a1[0]), /캡 640 ⇒ 내용 → 캡 800/);
  assert.equal(w.__jisuChiefRunAction(a1[0]), true, '수정 실행 실패');
  assert.equal(cmdText(w, 'c1'), '캡 800');
  assert.equal(cmds(w).find(x => x.id === 'c1').urgent, true);

  /* ② 구역 수정(이동과 같은 저장 경로) */
  const a2 = plain(T.normalizeActions([{ type: 'edit_work', id: 'c2', newTarget: 'pitch' }], snap));
  assert.equal(a2.length, 1);
  assert.equal(w.__jisuChiefRunAction(a2[0]), true);
  assert.equal(cmds(w).find(x => x.id === 'c2').target, 'pitch');

  /* ③ 날짜 수정 — 미래 날짜는 달력 예약으로 옮긴다 */
  const a3 = plain(T.normalizeActions([{ type: 'edit_work', id: 'c1', newDate: '내일' }], snap));
  assert.equal(a3.length, 1, JSON.stringify(a3));
  assert.equal(a3[0].newDate, D1, '내일 → ' + D1);
  assert.equal(w.__jisuChiefRunAction(a3[0]), true);
  assert.ok(!cmds(w).some(x => x.id === 'c1'), '금일작업에서 빠지지 않았다');
  assert.ok(sched(w).some(s => s.date === D1 && s.text === '캡 800' && s.target === 'inbound'), '달력 예약으로 옮겨지지 않았다: ' + JSON.stringify(sched(w)));

  /* ④ 잘못된 구역·바꿀 값 없음 → 카드 없음 */
  assert.equal(plain(T.normalizeActions([{ type: 'edit_work', id: 'c2', newTarget: '없는구역' }], snap)).length, 0);
  assert.equal(plain(T.normalizeActions([{ type: 'edit_work', id: 'c2' }], snap)).length, 0);
  /* ⑤ 글자만으로는 2건이 걸리는 애매한 수정 → 실행하지 않는다 */
  const amb = plain(T.normalizeActions([{ type: 'edit_work', text: '출고 L1 18 TON', newText: '출고 L1 20 TON' }], snap));
  assert.equal(amb.length, 0, '애매한 수정을 실행했다: ' + JSON.stringify(amb));
  /* ⑥ 글자 매칭 — 같은 글자 2건이면 단정하지 않고, 1건뿐이면 그 항목으로 */
  const amb2 = plain(T.normalizeActions([{ type: 'edit_work', text: 'L1 18 TON', newText: 'L1 20 TON' }], snap));
  assert.equal(amb2.length, 0, '같은 글자 2건인데 1건으로 단정했다: ' + JSON.stringify(amb2));
  const one2 = plain(T.normalizeActions([{ type: 'edit_work', text: '테이프 10 EA', newText: '테이프 12 EA' }], snap));
  assert.equal(one2.length, 1, JSON.stringify(one2));
  assert.equal(one2[0].id, 'c4');
  assert.equal(w.__jisuChiefRunAction(one2[0]), true);
  assert.equal(cmdText(w, 'c4'), '테이프 12 EA');
  await sleep(30); quietWindow.stop(w);
});

/* ───────── ③ move_work · delete_work ───────── */
test('③ move_work·delete_work — 다른 구역으로 옮기고, 지시한 항목만 지운다', async () => {
  const w = (await load(seedCmds([
    workItem('m1', 'inbound', 'HH 36 TON'),
    workItem('m2', 'packaging', '포장 2 LOT'),
    workItem('m3', 'outbound', '출고 C3B 12 TON'),
    workItem('m4', 'outbound', '출고 L1 18 TON'),
    workItem('m5', 'outbound', '출고 L1 18 TON')
  ]))).w;
  const T = w.jisuChiefTest;
  const snap = w.jisuChief.buildSnapshot();
  const mv = plain(T.normalizeActions([{ type: 'move_work', id: 'm1', newTarget: 'environment' }], snap));
  assert.equal(mv.length, 1, JSON.stringify(mv));
  assert.match(T.describeAction(mv[0]), /입고.*→.*환경/);
  assert.equal(w.__jisuChiefRunAction(mv[0]), true);
  assert.equal(cmds(w).find(x => x.id === 'm1').target, 'environment');
  /* 목적지가 없거나 틀리면 이동 카드 없음 — 엉뚱한 구역으로 옮기지 않는다 */
  assert.equal(plain(T.normalizeActions([{ type: 'move_work', id: 'm2' }], snap)).length, 0);
  assert.equal(plain(T.normalizeActions([{ type: 'move_work', id: 'm2', newTarget: 'zzz' }], snap)).length, 0);
  /* 삭제 — 지정한 1건만 */
  const del = plain(T.normalizeActions([{ type: 'delete_work', id: 'm2' }], snap));
  assert.equal(del.length, 1, JSON.stringify(del));
  assert.equal(w.__jisuChiefRunAction(del[0]), true);
  assert.ok(!cmds(w).some(x => x.id === 'm2'), '삭제되지 않았다');
  assert.ok(cmds(w).some(x => x.id === 'm3') && cmds(w).some(x => x.id === 'm1'), '다른 작업까지 지웠다');
  /* all:true 없이 2건이 걸리면 실행하지 않고, all:true 면 둘 다 지운다 */
  assert.equal(plain(T.normalizeActions([{ type: 'delete_work', text: '출고 L1 18 TON' }], snap)).length, 0);
  const both = plain(T.normalizeActions([{ type: 'delete_work', text: '출고 L1 18 TON', all: true }], snap));
  assert.equal(both.length, 1, JSON.stringify(both));
  assert.equal(both[0].ids.length, 2, JSON.stringify(both[0].ids));
  assert.equal(w.__jisuChiefRunAction(both[0]), true);
  assert.ok(!cmds(w).some(x => x.id === 'm4') && !cmds(w).some(x => x.id === 'm5'), 'all:true 삭제 실패');
  await sleep(30); quietWindow.stop(w);
});

/* ───────── ④ 달력 예약 항목 수정·삭제 + undo_batch ───────── */
test('④ 달력 예약·일괄 되돌리기 — 예약 항목을 지우고, 방금 넣은 일괄등록만 정확히 되돌린다', async () => {
  const w = (await load({
    'jisu-schedule-v1': JSON.stringify([
      { id: 'p1', date: D1, target: 'packaging', kind: 'instruction', text: '포장 2 LOT' },
      { id: 'p2', date: D2, target: 'inbound', kind: 'instruction', text: '캡 640' }
    ]),
    'jisu-commands-v1': JSON.stringify([workItem('keep1', 'outbound', '출고 L1 18 TON')])
  })).w;
  const T = w.jisuChiefTest;
  const snap = w.jisuChief.buildSnapshot();
  /* 예약 항목 삭제 */
  const del = plain(T.normalizeActions([{ type: 'delete_work', ids: ['p1'] }], snap));
  assert.equal(del.length, 1, JSON.stringify(del));
  assert.ok(del[0].refs.some(r => r.kind === 'plan'));
  assert.equal(w.__jisuChiefRunAction(del[0]), true);
  assert.ok(!sched(w).some(s => s.id === 'p1'), '예약이 지워지지 않았다');
  assert.ok(sched(w).some(s => s.id === 'p2'));
  /* 예약 항목 날짜 변경 — undo_batch 를 지우지 않는다 */
  const ed = plain(T.normalizeActions([{ type: 'edit_work', ids: ['p2'], newDate: D1 }], snap));
  assert.equal(ed.length, 1, JSON.stringify(ed));
  assert.equal(w.__jisuChiefRunAction(ed[0]), true);
  assert.equal(sched(w).find(s => s.id === 'p2').date, D1);

  /* 일괄등록 실행 → 스냅샷 → 되돌리기 (Gemini 응답으로 계획을 만들고 [적용 확인] 경로까지) */
  w.localStorage.setItem('jisu-gemini-key', 'AIzaTESTKEY');
  const text = D1 + ' | 출고 20 TON\n' + D2 + ' | 입고 캡 640';
  w.__geminiReply = replyOf({ reply: '지수 비서실장입니다. 2일 2건 등록 예정입니다.', actions: [{ type: 'batch_schedule', text }], followups: [] });
  await w.jisuChief.ask('이거 다 등록해줘');
  await sleep(200);
  const pend = plain(w.jisuChief.getPending() || []);
  assert.equal(pend.length, 1, '계획이 없다: ' + JSON.stringify(pend));
  assert.equal(w.jisuChief.applyPlan(), true, '적용 실패');
  await sleep(200);
  assert.ok(sched(w).filter(s => s.date === D1 && s.text === '20 TON').length === 1, '등록되지 않았다: ' + JSON.stringify(sched(w)));
  const st = plain(w.jisuChiefAgent.state());
  assert.ok(st.batch && st.batch.schIds.length >= 2, '되돌리기 스냅샷이 없다: ' + JSON.stringify(st.batch));
  const token = st.batch.token;
  const before = sched(w).length;
  /* 되돌리기 — normalizeActions 가 카드를 만들고 실행하면 그 실행만 사라지고 기존 기록은 남는다 */
  const un = plain(T.normalizeActions([{ type: 'undo_batch', batchToken: token }], w.jisuChief.buildSnapshot()));
  assert.equal(un.length, 1, JSON.stringify(un));
  assert.match(T.describeAction(un[0]), /직전 일괄등록/);
  assert.equal(w.__jisuChiefRunAction(un[0]), true, '되돌리기 실행 실패');
  assert.ok(sched(w).length <= before - 2, '예약이 되돌려지지 않았다');
  assert.ok(!sched(w).some(s => s.date === D1 && s.text === '20 TON'), '방금 넣은 항목이 남았다');
  assert.ok(sched(w).some(s => s.id === 'p2'), '되돌리기가 다른 기록까지 지웠다');
  assert.ok(cmds(w).some(x => x.id === 'keep1'), '기존 금일작업까지 지웠다');
  /* 두 번 되돌리기는 카드도, 실행도 없다 */
  assert.equal(plain(T.normalizeActions([{ type: 'undo_batch', batchToken: token }], w.jisuChief.buildSnapshot())).length, 0);
  assert.equal(w.__jisuChiefRunAction({ type: 'undo_batch', batchToken: token }), false);
  await sleep(30); quietWindow.stop(w);
});

/* ───────── ⑤ 현장 기억 ↔ 일괄등록 모달·사진 OCR ───────── */
test('⑤ 현장 기억 — 채팅에서 가르친 규칙이 일괄등록 AI 정밀 분석·사진 OCR 프롬프트에 함께 실린다', async () => {
  const mem = JSON.stringify([{ id: 'm1', text: '앞으로 똥백은 포장으로 기억해', at: KST }, { id: 'm2', text: 'L1은 출고 제품명이야', at: KST }]);
  const p = await load({ 'jisu-chief-memory-v1': mem }); const w = p.w;
  assert.deepEqual(p.errors, [], p.errors.join(' | '));
  assert.match(w.jisuChiefMemoryBlock(), /똥백은 포장/);
  const ai = w.jisuBatchApi.aiPrompt('12/11 포장 작업');
  assert.match(ai, /현장 규칙/);
  assert.match(ai, /똥백은 포장으로 기억해/);
  assert.match(ai, /L1은 출고 제품명이야/);
  const ocr = w.__jisuBuildBatchPrompt();
  assert.match(ocr, /현장 규칙/);
  assert.match(ocr, /똥백은 포장으로 기억해/);
  assert.match(w.__jisuChiefMemoryBlock(), /똥백은 포장/);
  /* 규칙이 없으면 프롬프트에 빈 머리말도 남기지 않는다 */
  const w2 = (await load()).w;
  assert.ok(!/현장 규칙\(관리자가/.test(w2.jisuBatchApi.aiPrompt('12/11 포장 작업')), '규칙이 없는데 머리말이 붙었다');
  await sleep(30); quietWindow.stop(w); quietWindow.stop(w2);
});

/* ───────── ⑥ [확인 필요] 자가 검증 표시 ───────── */
test('⑥ [확인 필요] — 날짜 보정·구역 추정·단위 혼동·기존 중복을 미리보기에서 짚어 준다', async () => {
  const w = (await load(seedCmds([workItem('d1', 'outbound', '출고 L1 18 TON')]))).w;
  const doc = w.document;
  const chk = w.jisuBatchApi.checkScan([{ date: KST, items: [
    { target: 'inbound', kind: 'instruction', text: '캡 640' },                 /* 구역 추정 */
    { target: 'inbound', kind: 'instruction', text: 'HH 36 KG 12 TON' },        /* 단위 혼동 */
    { target: 'outbound', kind: 'instruction', text: '출고 L1 18 TON' }         /* 기존 중복 */
  ] }], '');
  assert.ok(chk.count >= 3, '확인 필요 건수: ' + JSON.stringify(chk));
  const reasons = chk.rows.reduce((s, r) => s.concat(r.why), []).join(' ');
  assert.match(reasons, /구역 추정/);
  assert.match(reasons, /단위 혼동/);
  assert.match(reasons, /중복/);
  assert.match(reasons, /원문 날짜 없음/);
  /* 미리보기 화면에 [확인 필요] 태그·줄이 실제로 그려지고, 저장 건수는 그대로다 */
  const ta = doc.getElementById('czBatchText');
  ta.value = KST + ' | 캡 640\n' + KST + ' | HH 36 KG 12 TON';
  ta.dispatchEvent(new w.Event('input', { bubbles: true }));
  await sleep(60);
  const box = doc.getElementById('czBatchPreview');
  assert.match(box.innerHTML, /cz-batch-chk/, '[확인 필요] 태그가 없다');
  assert.match(box.innerHTML, /확인 필요/, '태그 글자가 없다');
  assert.ok(w.jisuBatchChecks().count >= 2, '확인 필요 집계: ' + JSON.stringify(w.jisuBatchChecks()));
  const rows = plain(w.jisuBatchPreviewData());
  const items = rows.reduce((s, g) => s.concat(g.items), []);
  assert.equal(items.length, 2, '확인 표시가 저장 대상을 바꿨다: ' + JSON.stringify(items));
  assert.ok(items.some(x => Array.isArray(x._check) && x._check.length), '_check 가 항목에 없다');
  /* 정상 줄에는 표시가 붙지 않는다 */
  ta.value = KST + ' | 출고 캡 640';
  ta.dispatchEvent(new w.Event('input', { bubbles: true }));
  await sleep(60);
  assert.ok(!/cz-batch-chk/.test(doc.getElementById('czBatchPreview').innerHTML), '정상 줄에 확인 필요가 붙었다');
  await sleep(30); quietWindow.stop(w);
});

/* ───────── ⑦ 연속 지시 — lastPlan·lastExec·lastBatch 와 Pro 라우팅 ───────── */
test('⑦ 연속 지시 — 직전 계획·실행·일괄등록이 컨텍스트에 실리고 수정·삭제·되돌리기는 Pro 로 간다', async () => {
  const w = (await load()).w;
  const T = w.jisuChiefTest;
  /* 라우팅: 수정·이동·삭제·되돌리기·연속 지시 → pro(edit) */
  ['아까 그거 3동으로 옮겨줘', '2번 빼고 넣어줘', '방금 넣은 거 취소해', '그 작업 내용 바꿔줘', '이 작업 지워줘'].forEach(q => {
    const r = T.classifyChiefQuery(q, []);
    assert.equal(r.tier, 'pro', 'Pro 로 안 갔다: ' + q + ' → ' + JSON.stringify(r));
    assert.ok(['edit', 'batch', 'deep'].includes(r.reason), 'reason: ' + JSON.stringify(r));
  });
  ['오늘 입고 현황', '2동 몇 건 남았어?'].forEach(q => {
    /* 2026-12-17 추론가속 — 단건 조회는 fast(768·thinking 0), pro 가 아니다 */
    assert.equal(T.classifyChiefQuery(q, []).tier, 'fast', '단건 조회가 fast 가 아니다: ' + q);
  });
  /* 계획·실행을 만들고 컨텍스트 블록에 실린다 */
  w.localStorage.setItem('jisu-gemini-key', 'AIzaTESTKEY');
  w.__geminiReply = replyOf({ reply: '지수 비서실장입니다. 내일 2건 등록 예정입니다.', actions: [{ type: 'batch_schedule', text: D1 + ' | 출고 20 TON\n' + D1 + ' | 입고 캡 640' }], followups: [] });
  await w.jisuChief.ask('내일 작업 잡아줘');
  await sleep(200);
  const plan = plain(w.jisuChiefAgent.state()).plan;
  assert.ok(plan && plan.acts.length === 1 && plan.acts[0].type === 'batch_schedule', '직전 제안이 없다: ' + JSON.stringify(plan));
  assert.equal(w.jisuChief.applyPlan(), true);
  await sleep(200);
  const st = plain(w.jisuChiefAgent.state());
  assert.equal(st.exec.ok, 1, '직전 실행 결과: ' + JSON.stringify(st.exec));
  assert.ok(st.batch && st.batch.schIds.length === 2, '직전 일괄등록 스냅샷: ' + JSON.stringify(st.batch));
  const ctx = T.agentContextBlock();
  assert.match(ctx, /\[직전 제안\]/);
  assert.match(ctx, /\[직전 실행\]/);
  assert.match(ctx, /\[직전 일괄등록\]/);
  assert.match(ctx, new RegExp(st.batch.token));
  assert.match(ctx, /undo_batch/);
  /* 실제 요청 본문에도 실린다 (프롬프트 조립 확인) */
  const contents = plain(w.jisuChiefTest.buildContents('방금 넣은 거 되돌려줘', w.jisuChief.buildSnapshot(), []));
  const first = contents[0].parts[0].text;
  assert.match(first, /\[직전 일괄등록\]/);
  assert.match(first, /방금 넣은 거 되돌려줘/);
  await sleep(30); quietWindow.stop(w);
});

/* ───────── ⑧ 퍼징 — 무작위 수정·이동·삭제·되돌리기 300건 ───────── */
test('⑧ 퍼징 300건 — 없는 id·엉뚱한 구역·빈 글자로도 잘못 지우거나 옮기지 않는다', async () => {
  const seed = [workItem('f1', 'inbound', '캡 640'), workItem('f2', 'outbound', '출고 L1 18 TON'), workItem('f3', 'packaging', '포장 2 LOT')];
  const w = (await load(seedCmds(seed))).w;
  const T = w.jisuChiefTest;
  const snap = w.jisuChief.buildSnapshot();
  let s = 777;
  const rnd = () => { s = (s * 1103515245 + 12345) & 0x7fffffff; return s / 0x7fffffff; };
  const pick = a => a[Math.floor(rnd() * a.length)];
  const ids = ['f1', 'f2', 'f3', 'nope', '', 's1', 'p9', null, 'undefined'];
  const targets = ['outbound', 'inbound', 'packaging', 'pitch', 'environment', 'zzz', '', '*', 'outbound:L1'];
  const texts = ['', '캡', '출고', 'L1 18 TON', '!', '세종1공장 경기12가3456 1200 KG', null];
  const types = ['edit_work', 'move_work', 'delete_work', 'undo_batch'];
  for (let i = 0; i < 300; i++) {
    const t = pick(types);
    const act = { type: t };
    if (rnd() < 0.6) act.id = pick(ids);
    if (rnd() < 0.3) act.ids = [pick(ids), pick(ids)].filter(Boolean);
    if (rnd() < 0.5) act.newTarget = pick(targets);
    if (rnd() < 0.4) act.newText = pick(texts);
    if (rnd() < 0.3) act.newDate = pick([D1, '내일', '2026-02-30', '', '언젠가']);
    if (rnd() < 0.2) act.text = pick(texts);
    if (rnd() < 0.2) act.all = true;
    if (rnd() < 0.2) act.batchToken = pick(['', 'b1', 'zzz']);
    const before = JSON.stringify(cmds(w));
    const out = plain(T.normalizeActions([act], snap));
    if (!out.length) {
      assert.equal(JSON.stringify(cmds(w)), before, '실행 카드가 없는데 데이터가 바뀌었다: ' + JSON.stringify(act));
      continue;
    }
    out.forEach(a => {
      assert.ok(['edit_work', 'move_work', 'delete_work', 'undo_batch'].includes(a.type), '알 수 없는 액션: ' + JSON.stringify(a));
      if (a.type !== 'undo_batch') assert.ok(a.id || (a.ids && a.ids.length), 'id 없는 실행: ' + JSON.stringify(a));
      if (a.type === 'move_work') assert.ok(['outbound', 'inbound', 'packaging', 'pitch', 'environment', 'outbound:L1'].includes(a.newTarget), '잘못된 이동 목적지: ' + a.newTarget);
      const ok = w.__jisuChiefRunAction(a);
      assert.equal(typeof ok, 'boolean', '실행 결과가 boolean 이 아니다: ' + JSON.stringify(a));
    });
  }
  /* 퍼징 뒤에도 금일작업 목록은 항상 올바른 모양(id·target·text)이고 id 가 겹치지 않는다 */
  const all = cmds(w).filter(x => x && x.id !== 'demo_dispatch_1');
  const leftIds = all.map(x => String(x.id));
  assert.equal(new Set(leftIds).size, leftIds.length, 'id 가 중복됐다: ' + leftIds.join(','));
  all.forEach(x => {
    assert.ok(x.target, 'target 없는 작업: ' + JSON.stringify(x));
    assert.equal(typeof x.text, 'string', 'text 없는 작업: ' + JSON.stringify(x));
  });
  await sleep(30); quietWindow.stop(w);
});
