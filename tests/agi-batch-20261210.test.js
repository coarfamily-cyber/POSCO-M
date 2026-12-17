// 실행: NODE_PATH=<jsdom 설치 경로> node --test tests/agi-batch-20261210.test.js
// 2026-12-10 수뽕 님 — "지수비서실장 일괄처리 AGI 성능으로 업스레이드 해줘"
//   ① 정규식 parseBatch(현장 규칙 가드레일) + AI 구조화 items 를 병합하는 하이브리드 일괄처리
//   ② 한 줄 입력창의 복합 지시(내일/모레·접속사)를 작업 단위로 나눠 날짜를 잃지 않는다
//   ③ 저장 전 중복 의심(금일작업·달력 예약) 계산
//   ④ 일괄등록 화면의 ✨ AI 정밀 분석 — 누락 보완, 키 없으면 100% 로컬 파서 그대로
//   ⑤ 자연어 일괄 지시 라우팅(pro/batch) + 프롬프트·스키마 items 규칙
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
const sleep = ms => new Promise(r => setTimeout(r, ms));
const KST = new Date(Date.now() + 9 * 3600000).toISOString().slice(0, 10);
const shift = n => new Date(Date.parse(KST + 'T00:00:00Z') + n * 86400000).toISOString().slice(0, 10);
const D1 = shift(1), D2 = shift(2);

/* 테스트마다 새 창 — 시드(localStorage)가 달라야 하는 검사가 있어 캐시하지 않는다 */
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
const flat = t => String(t).replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim();
const replyOf = obj => ({ candidates: [{ content: { parts: [{ text: typeof obj === 'string' ? obj : JSON.stringify(obj) }] } }] });
const sched = w => JSON.parse(w.localStorage.getItem('jisu-schedule-v1') || '[]');
const cmds = w => JSON.parse(w.localStorage.getItem('jisu-commands-v1') || '[]');

/* ───────── ① AI items 병합 — 빠진 항목만 보완, 가드레일 위반은 거른다 ───────── */
test('① batch_schedule(items) — 로컬 파서가 놓친 항목은 보완하고 1공장·비입고 안내·인사말은 거른다', async () => {
  const p = await load(); const w = p.w;
  assert.deepEqual(p.errors, [], p.errors.join(' | '));
  const snap = w.jisuChief.buildSnapshot();
  const text = D1 + ' | 출고 L1 18 TON\n' + D2 + ' | 포장 2 LOT';
  const items = [
    /* 로컬 파서가 이미 읽은 줄 — 중복이라 더하지 않는다 */
    { date: D1, target: 'outbound:L1', kind: 'instruction', text: 'L1 18 TON' },
    /* 빠진 항목 — 보완 */
    { date: D2, target: 'inbound:HH', kind: 'instruction', text: 'HH 36 TON' },
    /* 가드레일 위반 — 모두 버린다 */
    { date: D1, target: 'outbound', kind: 'instruction', text: '세종1공장 경기12가3456 1,200 KG' },
    { date: D1, target: 'inbound', kind: 'instruction', text: '알루미늄 파우치백은 입고 없을 예정입니다' },
    { date: D1, target: 'inbound', kind: 'instruction', text: '안녕하세요' },
    { date: D1, target: '없는구역', kind: 'instruction', text: '캡 640' },
    { date: '2026-13-40', target: 'inbound', kind: 'instruction', text: '캡 640' }
  ];
  const acts = plain(w.jisuChiefTest.normalizeActions([{ type: 'batch_schedule', text, items }], snap));
  assert.equal(acts.length, 1, JSON.stringify(acts));
  const a = acts[0];
  assert.equal(a.count, 3, '건수(로컬 2 + AI 보완 1): ' + JSON.stringify(a.parsed));
  assert.equal(a.aiAdded, 1, 'AI 보완 건수: ' + a.aiAdded);
  assert.ok(a.aiRejected >= 5, '가드레일 제외 건수: ' + a.aiRejected);
  const rows = a.parsed.reduce((s, g) => s.concat(g.items.map(it => [g.date, it.target, it.text])), []);
  assert.ok(rows.some(r => r[0] === D2 && r[1] === 'inbound:HH' && r[2] === 'HH 36 TON'), 'AI 보완 항목이 없다: ' + JSON.stringify(rows));
  assert.ok(!rows.some(r => /1공장|안녕하세요|없을 예정|없는구역/.test(r[2] + ' ' + r[1])), '가드레일이 뚫렸다: ' + JSON.stringify(rows));
  assert.match(w.jisuChiefTest.describeAction(a), /AI 보완 1건/);
  await sleep(30); quietWindow.stop(w);
});

/* ───────── ② 병합 함수 정밀 검증 ───────── */
test('② mergeAi — 같은 글자는 파서 결과를 우선하고, 잘못된 타겟·날짜·안내문은 이유와 함께 제외한다', async () => {
  const p = await load(); const w = p.w;
  const base = [{ date: D1, items: [{ target: 'outbound', kind: 'instruction', text: '출고 20 TON' }] }];
  const ai = [
    { date: D1, target: 'inbound', kind: 'instruction', text: '출고  20 TON' },     /* 같은 글자 → 중복 */
    { date: D1, target: 'packaging', kind: 'instruction', text: '포장 2 LOT' },      /* 보완 */
    { date: D1, target: 'production-z', kind: 'instruction', text: '생산 1 TON' },   /* 잘못된 타겟 */
    { date: '', target: 'inbound', kind: 'instruction', text: '캡 640' },            /* 날짜 없음 */
    { date: D1, target: 'inbound', kind: 'instruction', text: '출고 없이 입고 20 TON' } /* 안내문 아님 → 통과 */
  ];
  const m = plain(w.jisuBatchApi.mergeAi(base, ai, ''));
  assert.equal(m.added, 2, JSON.stringify(m));
  const all = m.groups.reduce((s, g) => s.concat(g.items), []);
  /* "출고 없이 입고 20 TON" 은 앞의 비작업 구문을 걷고 "입고 20 TON" 으로 보완된다 (parseBatch 와 같은 규칙) */
  assert.ok(all.some(x => x.text === '포장 2 LOT'), JSON.stringify(all));
  assert.ok(all.some(x => x.text === '입고 20 TON' && x.target === 'inbound'), JSON.stringify(all));
  assert.equal(all.filter(x => x.target === 'production-z').length, 0, '잘못된 타겟이 들어갔다');
  assert.ok(m.rejected.some(r => r.reason === '중복'), JSON.stringify(m.rejected));
  assert.ok(m.rejected.some(r => r.reason === '타겟'), JSON.stringify(m.rejected));
  assert.ok(m.rejected.some(r => r.reason === '날짜'), JSON.stringify(m.rejected));
  /* 특이사항·공지는 전체(*) 허용, 작업은 전체(*) 불가 */
  assert.equal(w.jisuBatchApi.aiGuard({ date: D1, kind: 'notice', text: '안전교육 실시' }).item.target, '*');
  assert.equal(w.jisuBatchApi.aiGuard({ date: D1, target: '*', kind: 'instruction', text: '캡 640' }).ok, false);
  await sleep(30); quietWindow.stop(w);
});

/* ───────── ③ 한 줄 복합 지시 분리 ───────── */
test('③ 한 줄 입력 — "내일 …이랑 … 넣고 모레 …" 이 날짜를 잃지 않고 작업 단위로 나뉜다', async () => {
  const p = await load(); const w = p.w;
  const T = w.jisuChiefTest;
  const one = '내일 오전 입고 HH 36톤이랑 오후 출고 L1 18톤 넣고 모레 포장은 D동 2로트 등록해줘';
  const out = T.batchCleanText(one);
  const lines = out.split('\n');
  assert.equal(lines.length, 3, '나뉜 줄 수: ' + JSON.stringify(out));
  assert.match(lines[0], /^내일 오전 입고 HH 36톤/);
  assert.match(lines[1], /^내일 오후 출고 L1 18톤/, '날짜가 생략된 뒷조각에 날짜가 붙지 않았다: ' + JSON.stringify(out));
  assert.match(lines[2], /^모레 /);
  /* 날짜·구역이 그대로 파싱된다 */
  const info = T.batchInfo(one);
  const rows = info.parsed.reduce((s, g) => s.concat(g.items.map(it => [g.date, it.target, it.text])), []);
  assert.ok(rows.some(r => r[0] === D1 && /HH/.test(r[2])), '내일 입고가 없다: ' + JSON.stringify(rows));
  assert.ok(rows.some(r => r[0] === D1 && (r[1] === 'outbound' || r[1] === 'outbound:L1')), '내일 출고가 없다: ' + JSON.stringify(rows));
  assert.ok(rows.some(r => r[0] === D2), '모레 항목이 없다: ' + JSON.stringify(rows));
  /* 일반 질문 문장은 건드리지 않는다 */
  ['오늘 입고 현황 알려줘', '이월 다 정리해줘', '지금 제일 급한 구역 어디야?', '2동 몇 건 남았어?'].forEach(q => {
    assert.equal(T.batchCleanText(q), q, '일반 문장을 나눴다: ' + q);
  });
  /* 여러 줄 입력(이미 줄이 있는 표)은 그대로 둔다 */
  const multi = D1 + ' | 출고 20 TON\n' + D2 + ' | 입고 5 TON';
  assert.equal(T.splitMultiInstructionLine(multi), multi);
  /* 키가 없어도(로컬 폴백) 같은 한 줄 지시가 일괄등록 [적용 확인] 카드가 된다 */
  await w.jisuChief.ask(one);
  await sleep(150);
  const pend = plain(w.jisuChief.getPending() || []);
  assert.equal(pend.length, 1, '로컬 폴백 계획: ' + JSON.stringify(pend));
  assert.equal(pend[0].type, 'batch_schedule');
  assert.ok(pend[0].count >= 3, '건수: ' + pend[0].count);
  const days = [...new Set(pend[0].parsed.map(g => g.date))].sort();
  assert.deepEqual(days, [D1, D2], '날짜: ' + JSON.stringify(days));
  await sleep(30); quietWindow.stop(w);
});

/* ───────── ④ 중복 의심 계산 ───────── */
test('④ 중복 의심 — 이미 금일작업·달력 예약에 같은 날짜·내용이 있으면 저장 전에 센다', async () => {
  const w = (await load({
    'jisu-commands-v1': JSON.stringify([{ id: 'x1', target: 'outbound', kind: 'instruction', text: '출고 L1 18 TON', at: '12. 10. 09:00', day: KST }]),
    'jisu-schedule-v1': JSON.stringify([{ id: 's1', date: D1, target: 'packaging', kind: 'instruction', text: '포장 2 LOT' }])
  })).w;
  const snap = w.jisuChief.buildSnapshot();
  const text = KST + ' | 출고 L1 18 TON\n' + D1 + ' | 포장 2 LOT\n' + D1 + ' | 입고 캡 640';
  const a = plain(w.jisuChiefTest.normalizeActions([{ type: 'batch_schedule', text }], snap))[0];
  assert.equal(a.dupCount, 2, '중복 의심 건수: ' + JSON.stringify(a));
  assert.equal(a.dupSamples.length, 2);
  assert.match(w.jisuChiefTest.describeAction(a), /중복 의심 2건/);
  /* 중복이 없으면 표시하지 않는다 */
  const b = plain(w.jisuChiefTest.normalizeActions([{ type: 'batch_schedule', text: D2 + ' | 포장 9 LOT\n' + D2 + ' | 입고 테이프 10 EA' }], snap))[0];
  assert.equal(b.dupCount, 0);
  assert.ok(!/중복 의심/.test(w.jisuChiefTest.describeAction(b)));
  await sleep(30); quietWindow.stop(w);
});

/* ───────── ⑤ 일괄등록 화면 ✨ AI 정밀 분석 (키 있음) ───────── */
test('⑤ 일괄등록 화면 — ✨ AI 정밀 분석이 누락을 보완하고 [AI] 배지로 보여 준다', async () => {
  const w = (await load({ 'jisu-gemini-key': 'AIzaTESTKEY' })).w;
  const doc = w.document;
  assert.ok(doc.getElementById('czBatchAiBtn'), '✨ AI 정밀 분석 버튼이 없다');
  const src = KST + ' | 출고 L1 18 TON';
  const ta = doc.getElementById('czBatchText');
  ta.value = src;
  ta.dispatchEvent(new w.Event('input', { bubbles: true }));
  /* AI 가 빠진 포장 항목을 보완 */
  w.__geminiReply = replyOf({ items: [{ date: KST, target: 'packaging', kind: 'instruction', text: '포장 2 LOT' }] });
  const before = plain(w.jisuBatchPreviewData());
  assert.equal(before.reduce((s, g) => s + g.items.length, 0), 1, '로컬 파서 미리보기: ' + JSON.stringify(before));
  doc.getElementById('czBatchAiBtn').click();
  for (let i = 0; i < 40 && !w.jisuBatchApi.aiState().added; i++) await sleep(50);
  const st = plain(w.jisuBatchApi.aiState());
  assert.equal(st.busy, false, '분석이 끝나지 않았다');
  assert.equal(st.armed, true, 'AI items 가 미리보기에 연결되지 않았다');
  assert.equal(st.added, 1, '보완 건수: ' + JSON.stringify(st));
  const after = plain(w.jisuBatchPreviewData());
  const rows = after.reduce((s, g) => s.concat(g.items), []);
  const aiRow = rows.find(x => x._ai);
  assert.ok(aiRow, 'AI 보완 항목이 미리보기에 없다: ' + JSON.stringify(rows));
  assert.equal(aiRow.text, '포장 2 LOT');
  /* 2026-12-14 — 화면 문구는 '자동 분배 완료 (N건)' 하나로 통일됐다(양자영감 Q-OmniBatch 자가검증은 내부에서 조용히 처리).
     보완 건수·[AI] 배지는 위에서 aiState().added·cal-tag ai 로 이미 확인한다. */
  assert.match(doc.getElementById('czBatchAiNote').textContent, /자동 분배 완료/);
  assert.match(doc.getElementById('czBatchPreview').innerHTML, /cal-tag ai/, '[AI] 배지가 없다');
  /* 저장 → AI 보완분까지 달력·금일작업에 들어간다 */
  doc.getElementById('czBatchSaveBtn').click();
  await sleep(250);
  const all = sched(w).concat(cmds(w));
  assert.ok(all.some(x => x.text === '포장 2 LOT' && x.target === 'packaging'), 'AI 보완분이 저장되지 않았다');
  await sleep(30); quietWindow.stop(w);
});

/* ───────── ⑥ 키가 없어도 자체 AI·로컬 파서로 무중단 (Gemini 호출 없음) ───────── */
test('⑥ 키가 없으면 Gemini 는 호출하지 않고, 자체 온디바이스 AI·로컬 미리보기로 무중단 처리한다', async () => {
  const before = P; P = null;              /* 키 없는 새 창 */
  const w = (await load()).w;
  const doc = w.document;
  const ta = doc.getElementById('czBatchText');
  ta.value = D1 + ' | 출고 20 TON\n' + D2 + ' | 입고 캡 640';
  ta.dispatchEvent(new w.Event('input', { bubbles: true }));
  const local = plain(w.jisuBatchPreviewData());
  assert.equal(local.reduce((s, g) => s + g.items.length, 0), 2, JSON.stringify(local));
  const calls = P ? P.calls.length : 0;
  doc.getElementById('czBatchAiBtn').click();
  await sleep(120);
  assert.equal(P.calls.filter(c => /generativelanguage/.test(c.url)).length, 0, '키가 없는데 Gemini 를 호출했다');
  /* 2026-12-14 — 키가 없어도 자체 온디바이스 AI·0.01초 도메인 파서로 끝까지 분배한다(무중단 설계).
     실패 문구("Gemini 키가 있어야")로 떨어지지 않고 완료 문구가 남는다. */
  assert.match(doc.getElementById('czBatchAiNote').textContent, /자동 분배 완료/);
  assert.deepEqual(plain(w.jisuBatchPreviewData()), local, '키 없이 미리보기가 달라졌다');
  await sleep(30); quietWindow.stop(w);
});

/* ───────── ⑦ runAction — items 를 넘겨도 저장 규칙은 그대로 ───────── */
test('⑦ [적용 확인] — items 가 함께 와도 저장은 팝업과 같은 함수, AI 보완분도 등록된다', async () => {
  const p = await load(); const w = p.w;
  const a = { type: 'batch_schedule', text: D1 + ' | 출고 20 TON', items: [{ date: D2, target: 'packaging', kind: 'instruction', text: '포장 3 LOT' }] };
  assert.equal(w.__jisuChiefRunAction(a), true, '실행 실패: ' + (a.failReason || ''));
  assert.equal(a.result.addedCount, 2, '등록 건수: ' + JSON.stringify(a.result));
  const all = sched(w).concat(cmds(w));
  assert.ok(all.some(x => x.date === D1 && x.text === '20 TON'));
  assert.ok(all.some(x => x.date === D2 && x.text === '포장 3 LOT'), 'AI 보완분이 저장되지 않았다');
  await sleep(30); quietWindow.stop(w);
});

/* ───────── ⑧ 라우팅·프롬프트·스키마 ───────── */
test('⑧ 자연어 일괄 지시는 pro(batch)로, 프롬프트·스키마에는 items 규칙이 실린다', async () => {
  const p = await load(); const w = p.w;
  const c = w.jisuChiefTest;
  ['이거 다 등록해줘', '정리해서 넣어줘', '아까 말한 거 반영해줘', '내일 모레 작업 다 잡아줘'].forEach(q => {
    const r = c.classifyChiefQuery(q, []);
    /* 2026-12-17 추론가속 — batch thinking 예산 4096 → 2048 */
    assert.deepEqual([r.tier, r.reason, r.thinkingBudget], ['pro', 'batch', 2048], '일괄 지시 라우팅 실패: ' + q + ' → ' + JSON.stringify(r));
  });
  ['오늘 입고 현황', '2동 몇 건 남았어?'].forEach(q => {
    const r = c.classifyChiefQuery(q, []);
    /* 2026-12-17 추론가속 — 단건 조회는 fast(768·thinking 0) */
    assert.equal(r.tier, 'fast', '단건 조회가 fast 가 아니다: ' + q + ' → ' + JSON.stringify(r));
  });
  const rules = c.chiefSystemRules();
  assert.match(rules, /일괄등록 구조화\(items\)/);
  assert.match(rules, /items 규칙/);
  assert.match(rules, /carry_confirm·add_memo/);
  const actionProps = plain(c.responseSchema.properties.actions.items.properties);
  assert.ok(actionProps.items, '스키마에 items 가 없다');
  assert.equal(actionProps.items.items.properties.date.type, 'STRING');
  assert.equal(actionProps.items.items.properties.tonText.type, 'STRING');
  assert.deepEqual(plain(actionProps.items.items.required), ['date', 'text']);
  assert.match(html, /batch_schedule 의 items\(구조화 배열\)도 함께/);
  /* AI 프롬프트(일괄등록 화면) — 기준일·구역 매핑이 실린다 */
  const pr = w.jisuBatchApi.aiPrompt('내일 오전 입고 HH 36톤');
  assert.match(pr, new RegExp(KST));
  assert.match(pr, /L1·RAS-2·C3B·CP3K → 출고/);
  assert.match(pr, /288 EA = 1대/);
  await sleep(30); quietWindow.stop(w);
});

/* ───────── ⑨ 퍼징 — 무작위 AI items 200건 ───────── */
test('⑨ 퍼징 200건 — 병합 결과에 잘못된 날짜·타겟·1공장 행이 절대 들어가지 않는다', async () => {
  const p = await load(); const w = p.w;
  let seed = 20261210;
  const rnd = () => { seed = (seed * 1103515245 + 12345) & 0x7fffffff; return seed / 0x7fffffff; };
  const pick = a => a[Math.floor(rnd() * a.length)];
  const targets = ['outbound', 'inbound', 'packaging', 'pitch', 'packaging-d', 'outbound:L1', 'inbound:HH', 'nope', 'production-z', '', '*', 'outbound:RAS-9'];
  const dates = [KST, D1, D2, '2026-12-31', '2026-02-30', '', '내일', '언젠가'];
  const texts = ['출고 20 TON', '캡 640', '세종1공장 경기12가3456 1200 KG', '안녕하세요', '입고 없을 예정입니다', '포장 2 LOT', '!', 'https://x.y', '담당자: 홍길동', '2026-12-31', '출고 내역'];
  const items = [];
  for (let i = 0; i < 200; i++) {
    items.push({ date: pick(dates), target: pick(targets), kind: pick(['instruction', 'memo', 'notice', 'x']), text: pick(texts), urgent: rnd() < 0.2 });
  }
  const m = plain(w.jisuBatchApi.mergeAi([], items, ''));
  const rows = m.groups.reduce((s, g) => s.concat(g.items.map(it => ({ date: g.date, ...it }))), []);
  rows.forEach(r => {
    assert.match(r.date, /^\d{4}-\d{2}-\d{2}$/, '잘못된 날짜가 들어갔다: ' + JSON.stringify(r));
    if (r.kind === 'instruction') assert.ok(r.target && r.target !== '*', '타겟 없는 작업이 들어갔다: ' + JSON.stringify(r));
    else assert.ok(r.target, '타겟 없는 메모·공지가 들어갔다: ' + JSON.stringify(r));
    assert.ok(r.target === '*' || ['outbound', 'inbound', 'packaging', 'packaging-d', 'pitch', 'environment'].some(t => r.target === t || r.target.indexOf(t + ':') === 0), '알 수 없는 타겟: ' + r.target);
    /* 작업(instruction)은 인사말·비입고 안내·구역 제목도 버리고, 메모·공지는 주소·담당자·1공장 행만 버린다 */
    const bad = /세종1공장|담당자:/.test(r.text) || (r.kind === 'instruction' && /안녕하세요|입고 없을 예정|^출고 내역$/.test(r.text));
    assert.ok(!bad, '가드레일 위반 글이 들어갔다: ' + JSON.stringify(r));
  });
  assert.ok(rows.length <= 200);
  assert.equal(m.added + m.rejected.length, 200, '모든 항목이 보완 또는 제외로 판정돼야 한다');
  await sleep(30); quietWindow.stop(w);
});
