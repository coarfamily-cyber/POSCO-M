// 실행: node --test tests/self-improve-upgrade-20261220.test.js
// 2026-12-20 수뽕 님 승인 "#56722 모두 적용해줘 잘부탁한다잉" — POSCO-M 자기개선 5종 업그레이드 검증
//   ① 품목 토큰 학습(jisuSiTokens) — 2자 이상 토큰 겹침 매칭, 정확/긴 문자열 일치가 항상 우선
//   ② 학습 규칙 관리 UI — 🧠 학습 N 배지 클릭 → 모달 목록 · 규칙별 삭제(jisuSiRemoveRule) · 전체 초기화 · 닫기
//   ③ 구역 외 교정(유형·긴급) 학습 — learnedKindRules/learnedUrgentRules · 명시 [공지]/[긴급] 항상 우선 · Undo/삭제/초기화
//   ④ 실패 로그 기반 모델 자동 우회 — pickModels 가 최근 30분 실패 통계로 실패 많은 모델을 뒤로(전부 실패면 기본 순서)
//   ⑤ 기기 간 RTDB 학습 규칙 동기화 — database.rules.json jisu/self_improve · updatedAt 병합 · RTDB 오류 시 조용히 localStorage 폴백
// jsdom + 가짜 Firebase + fetch 스텁. 운영 DB·Gemini·Web Push·ntfy 로 나가지 않는다.
'use strict';
const fs = require('fs');
const path = require('path');
const assert = require('assert/strict');
const { test } = require('node:test');
const { JSDOM, VirtualConsole } = require('jsdom');
const quietWindow = require('./integration/quiet-window');
const { makeFakeFirebase } = require('./integration/fakefb');
const fidb = require('fake-indexeddb');

const ROOT = path.join(__dirname, '..');
const html = fs.readFileSync(path.join(ROOT, 'JISU', 'index.html'), 'utf8');
const rulesJson = JSON.parse(fs.readFileSync(path.join(ROOT, 'database.rules.json'), 'utf8'));
const sleep = ms => new Promise(r => setTimeout(r, ms));
const plain = v => JSON.parse(JSON.stringify(v));
const KST = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Seoul', year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date());

const opened = [];
async function load(extra, hook) {
  const errors = [];
  const vc = new VirtualConsole();
  const envOnly = m => /Not implemented: (HTMLCanvasElement\.prototype\.getContext|window\.scrollTo|navigation)/.test(m);
  vc.on('jsdomError', e => { const m = String(e.message || e); if (!envOnly(m)) errors.push('jsdom: ' + m.slice(0, 200)); });
  vc.on('error', (...a) => { const m = a.map(String).join(' '); if (!envOnly(m)) errors.push('error: ' + m.slice(0, 200)); });
  const fake = makeFakeFirebase();
  const dom = new JSDOM(html, {
    url: 'https://jisu.test/POSCO-M/JISU/index.html', runScripts: 'dangerously', pretendToBeVisual: true, virtualConsole: vc,
    beforeParse(w) {
      quietWindow.install(w);
      w.firebase = fake.firebase; w.indexedDB = fidb.indexedDB;
      ['IDBKeyRange', 'IDBObjectStore', 'IDBIndex', 'IDBCursor', 'IDBCursorWithValue', 'IDBDatabase', 'IDBTransaction', 'IDBRequest', 'IDBOpenDBRequest', 'IDBFactory', 'IDBVersionChangeEvent'].forEach(n => { if (fidb[n]) w[n] = fidb[n]; });
      w.alert = () => { }; w.confirm = () => true;
      w.matchMedia = w.matchMedia || (() => ({ matches: false, addListener() { }, removeListener() { }, addEventListener() { }, removeEventListener() { }, dispatchEvent() { return false; } }));
      w.ResizeObserver = w.ResizeObserver || class { observe() { } unobserve() { } disconnect() { } };
      w.IntersectionObserver = w.IntersectionObserver || class { observe() { } unobserve() { } disconnect() { } };
      w.scrollTo = () => { }; w.URL.createObjectURL = () => 'blob:fake'; w.URL.revokeObjectURL = () => { };
      w.__netCalls = [];
      w.fetch = (u, init) => {
        w.__netCalls.push(String(u) + ' ' + String((init && init.body) || '').slice(0, 80));
        return Promise.resolve({ ok: false, status: 429, json: () => Promise.resolve({ error: { message: 'quota exceeded' } }) });
      };
      w.XMLHttpRequest = class { open() { } send() { } setRequestHeader() { } addEventListener() { } };
      w.localStorage.setItem('jisu-admin-session-v1', JSON.stringify({ role: 'admin', id: '7777', sid: 'si-upgrade-test', device: 'desktop', at: Date.now() }));
      Object.entries(extra || {}).forEach(([k, v]) => w.localStorage.setItem(k, v));
      if (typeof hook === 'function') hook(w, fake);
    }
  });
  await sleep(2300);
  const p = { w: dom.window, dom, errors, fake };
  opened.push(p);
  return p;
}
if (typeof test.after === 'function') test.after(async () => {
  opened.forEach(p => { try { p.w.__jisuClosed = true; } catch (_) { } quietWindow.stop(p.w); });
  await sleep(150); quietWindow.closeAll(); await sleep(200);
});
const flatOf = data => plain(data).flatMap(g => (g.items || []).map(it => Object.assign({ date: g.date }, it)));
const flat = w => flatOf(w.jisuBatchPreviewData());
function preview(w, text) {
  const doc = w.document, ta = doc.getElementById('czBatchText');
  ta.value = text; ta.dispatchEvent(new w.Event('input', { bubbles: true }));
  return w.jisuBatchPreviewData();
}

/* ───────── ① 품목 토큰 학습 ───────── */
test('① jisuSiTokens·토큰 겹침 매칭 — 뒷말이 바뀌어도 핵심 품목 토큰으로 매칭 · 정확/긴 문자열 우선', async () => {
  const { w, errors } = await load();
  assert.deepEqual(errors, [], errors.join(' | '));
  const si = w.jisuSelfImprove;
  si.reset();

  /* 토큰 추출: 수량·단위·구역명·일반 작업어 제외, 2자 이상만 */
  assert.deepEqual(plain(si.tokensOf('사각박스 반입 확인 5 EA')), ['사각박스']);
  assert.deepEqual(plain(si.tokensOf('사각박스 긴급 점검 10 EA')), ['사각박스']);
  assert.deepEqual(plain(si.tokensOf('L1 18 TON 출고')), ['L1']);
  const oneChar = plain(si.tokensOf('A 5 EA'));
  assert.ok(oneChar.length === 0, '1자 토큰이 남았다: ' + JSON.stringify(oneChar));

  /* 브리프 예시: "사각박스 반입 확인 5 EA" → pitch 학습 후 "사각박스 긴급 점검 10 EA" 도 pitch */
  assert.equal(si.recordCorrection('사각박스 반입 확인 5 EA', 'inbound', 'pitch').ok, true);
  assert.equal(si.matchZone('사각박스 긴급 점검 10 EA'), 'pitch', '토큰 겹침 매칭이 안 됐다');
  assert.equal(si.matchZone('사각박스 반입 확인 5 EA'), 'pitch', '같은 문장이 매칭되지 않았다');

  /* 정확 일치·긴 문자열 일치가 토큰 겹침보다 항상 우선 */
  assert.equal(si.recordCorrection('사각박스', 'inbound', 'outbound').ok, true);   // 짧은 정확 키
  assert.equal(si.matchZone('사각박스'), 'outbound', '정확 일치가 토큰 겹침에 밀렸다');
  assert.equal(si.recordCorrection('사각박스대형', 'inbound', 'environment').ok, true);   // 긴 부분 일치
  assert.equal(si.matchZone('사각박스대형 3 EA'), 'environment', '긴 문자열 일치가 우선하지 않았다');
  assert.equal(si.matchZone('사각박스 긴급 점검 10 EA'), 'outbound', '2자 토큰(사각박스)이 긴 부분 일치보다 앞서면 안 된다');

  /* 겹치는 토큰이 없으면 매칭하지 않는다 */
  assert.equal(si.matchZone('완전다른품목 5 EA'), '');
  assert.ok(Array.isArray(si.rules().find(r => r.key === '사각박스대형').tokens), '규칙에 tokens 가 저장되지 않았다');
});

/* ───────── ② 학습 규칙 관리 UI ───────── */
test('② 🧠 학습 N 배지 클릭 → 모달 목록(키워드·대상·횟수·샘플) · 규칙별 삭제 · 전체 초기화 · 닫기', async () => {
  const { w, errors } = await load();
  assert.deepEqual(errors, [], errors.join(' | '));
  const doc = w.document, si = w.jisuSelfImprove;
  si.reset();
  si.recordCorrection('사각박스 640 EA', 'inbound', 'pitch');
  si.recordKindCorrection('안전교육 공지사항', 'instruction', 'notice');
  si.recordUrgentCorrection('긴급점검 대상', 'inbound' && false, true);
  w.jisuSetBatchView(true);
  preview(w, '사각박스 640 EA');

  const badge = doc.getElementById('czBatchLearnBadge');
  assert.match(badge.textContent, /학습 3/, '배지 숫자가 전체 학습 규칙 수를 세지 않는다: ' + badge.textContent);
  assert.equal(w.getComputedStyle(badge).cursor, 'pointer');
  const modal = doc.getElementById('czLearnModal');
  assert.ok(modal && modal.hidden, '모달이 처음부터 열려 있다');

  badge.click();
  assert.equal(modal.hidden, false, '배지 클릭으로 모달이 열리지 않았다');
  assert.equal(si.count(), 3, '배지 클릭만으로 규칙이 초기화됐다 (개별 삭제가 불가능해진다)');
  const items = [...doc.querySelectorAll('#czLearnList .cz-learn-item')];
  assert.equal(items.length, 3, '학습 규칙 3종이 모두 표시되지 않았다');
  assert.match(doc.getElementById('czLearnSummary').textContent, /총 3개 · 구역 1 · 유형 1 · 긴급 1/);
  const itemText = doc.getElementById('czLearnList').textContent;
  assert.match(itemText, /사각박스/); assert.match(itemText, /피치/); assert.match(itemText, /1회/);
  assert.match(itemText, /최근 예: 사각박스 640 EA/);
  assert.match(itemText, /공지사항/); assert.match(itemText, /긴급/);

  /* 규칙별 삭제 — 구역 규칙만 골라 지우면 유형·긴급 규칙은 남는다 */
  const delZone = doc.querySelector('#czLearnList [data-si-del-type="zone"]');
  assert.ok(delZone, '구역 규칙 삭제 버튼이 없다');
  delZone.click();
  assert.equal(si.rules().length, 0, '구역 규칙이 삭제되지 않았다');
  assert.equal(si.kindRules().length, 1, '구역 삭제가 유형 규칙까지 지웠다');
  assert.equal(si.urgentRules().length, 1, '구역 삭제가 긴급 규칙까지 지웠다');
  assert.equal(doc.querySelectorAll('#czLearnList .cz-learn-item').length, 2, '삭제 후 목록이 갱신되지 않았다');

  /* 닫기 버튼 */
  doc.getElementById('czLearnClose').click();
  assert.equal(modal.hidden, true, '닫기 버튼이 모달을 닫지 못했다');
  badge.click();
  assert.equal(modal.hidden, false);

  /* 전체 초기화 */
  doc.getElementById('czLearnResetAll').click();
  assert.equal(si.count(), 0, '전체 초기화 후 규칙이 남았다');
  assert.match(doc.getElementById('czLearnList').textContent, /학습된 규칙이 없습니다/);
  assert.match(doc.getElementById('czBatchLearnBadge').textContent, /학습 0/);
  assert.equal(si.matchZone('사각박스 5 EA'), '');
});

/* ───────── ③ 유형·긴급 교정 학습 ───────── */
test('③ 미리보기 유형(지시↔공지)·긴급 토글 교정 → learnedKindRules/learnedUrgentRules 저장·다음 파싱 반영 · 명시 표식 우선 · Undo/삭제/초기화', async () => {
  const { w, errors } = await load();
  assert.deepEqual(errors, [], errors.join(' | '));
  const doc = w.document, si = w.jisuSelfImprove;
  si.reset();
  w.jisuSetBatchView(true);

  /* 유형 토글: 지시 → 공지 */
  preview(w, '안전교육 실시\n[공지] 안전교육 실시');
  let rows = flat(w);
  assert.equal(rows[0].kind, 'instruction');
  assert.equal(rows[1].kind, 'notice');
  const kindBtns = doc.querySelectorAll('#czBatchPreview .cz-batch-kindbtn');
  assert.equal(kindBtns.length, 2, '유형 토글 버튼이 항목마다 없다');
  kindBtns[0].click();
  rows = flat(w);
  assert.equal(rows[0].kind, 'notice', '유형 토글이 공지로 바뀌지 않았다');
  assert.equal(si.kindRules().length, 1, '유형 학습 규칙이 저장되지 않았다');
  assert.equal(si.kindRules()[0].kind, 'notice');
  assert.ok(si.kindRules()[0].count >= 1 && si.kindRules()[0].sample);
  assert.match(doc.getElementById('czBatchLearnNote').textContent, /학습 저장/);

  /* 다음 파싱: 명시 [공지] 표식 없는 같은 키워드 줄에 자동 반영 */
  rows = flatOf(preview(w, '안전교육 실시'));
  assert.equal(rows[0].kind, 'notice', '학습된 유형이 다음 파싱에 반영되지 않았다');
  assert.equal(rows[0].target, '*', '공지 유형은 전체(*) 대상이어야 한다');
  assert.equal(rows[0]._learnedKind, true, '학습 유형 적용 표시가 없다');

  /* 명시적 [긴급] 표식은 항상 우선 (학습이 덮지 않음) */
  si.recordUrgentCorrection('안전교육 실시', false, true);
  rows = flatOf(preview(w, '[긴급] 안전교육 실시'));
  assert.equal(rows[0].urgent, true);
  assert.equal(rows[0]._learnedUrgent, false, '명시 [긴급] 줄에 학습 규칙이 덮었다');

  /* 긴급 토글: 일반 → 긴급 */
  si.reset();
  preview(w, '집진기 점검');
  let urgentBtn = doc.querySelector('#czBatchPreview .cz-batch-urgbtn');
  assert.ok(urgentBtn && urgentBtn.getAttribute('aria-pressed') === 'false', '긴급 토글 버튼이 없다');
  urgentBtn.click();
  rows = flat(w);
  assert.equal(rows[0].urgent, true, '긴급 토글이 켜지지 않았다');
  assert.equal(si.urgentRules().length, 1, '긴급 학습 규칙이 저장되지 않았다');
  assert.equal(si.urgentRules()[0].urgent, true);
  rows = flatOf(preview(w, '집진기 점검'));
  assert.equal(rows[0].urgent, true, '학습된 긴급 규칙이 다음 파싱에 반영되지 않았다');
  assert.equal(rows[0]._learnedUrgent, true);
  /* 명시 [긴급] 없는 줄이라도 학습이 꺼짐(false)이면 해제, 표식 있는 줄에는 덮지 않는다 */
  urgentBtn = doc.querySelector('#czBatchPreview .cz-batch-urgbtn');
  urgentBtn.click();
  assert.equal(flatOf(preview(w, '집진기 점검'))[0].urgent, false, '긴급 끄기 학습이 반영되지 않았다');
  assert.equal(flatOf(preview(w, '[긴급] 집진기 점검'))[0].urgent, true, '명시 [긴급] 표식이 학습에 밀렸다');

  /* Undo — 직전 교정(긴급 끄기) 롤백 */
  let u = plain(si.undoLastCorrection());
  assert.equal(u.ok, true); assert.equal(u.type, 'urgent');
  assert.equal(si.matchUrgent('집진기 점검'), true, '긴급 Undo 후 규칙이 롤백되지 않았다');

  /* 개별 삭제 — 타입별 삭제 지원 */
  si.recordKindCorrection('안전교육 실시', 'instruction', 'notice');
  si.recordZoneCorrection ? null : null;
  si.recordCorrection('안전교육 실시', 'inbound', 'pitch');
  const rm = plain(si.removeRule('안전교육실시', 'kind'));
  assert.equal(rm.ok, true);
  assert.deepEqual(rm.removedTypes, ['kind']);
  assert.equal(si.kindRules().length, 0, '유형 규칙이 삭제되지 않았다');
  assert.equal(si.rules().length, 1, '타입별 삭제가 구역 규칙까지 지웠다');
  assert.equal(si.urgentRules().length, 1, '타입별 삭제가 긴급 규칙까지 지웠다');

  /* 초기화는 세 규칙을 모두 지운다 */
  si.reset();
  assert.equal(si.rules().length + si.kindRules().length + si.urgentRules().length, 0);
  assert.equal(JSON.parse(w.localStorage.getItem(si.key) || '{}').correctionLog.length, 0);
  assert.ok(JSON.parse(w.localStorage.getItem(si.key) || '{}').learnedResetAt > 0, 'learnedResetAt 이 저장되지 않았다');
});

/* ───────── ④ 실패 로그 기반 모델 자동 우회 ───────── */
test('④ pickModels — 최근 30분 실패 많은 모델 뒤로 · 전부 실패면 기본 순서 유지 · 30분 지난 실패는 무시', async () => {
  const { w, errors } = await load();
  assert.deepEqual(errors, [], errors.join(' | '));
  const si = w.jisuSelfImprove, sh = w.jisuQuotaShield;
  si.save({ failures: [] });
  const base = ['gemini-2.5-flash-lite', 'gemini-2.5-flash'];

  /* 실패 없음 → 기본 순서 */
  assert.deepEqual(plain(sh.pickModels(base, 4)).slice(0, 2), base);

  /* flash-lite 최근 연속 실패 3회 → 뒤로 내려간다 */
  for (let i = 0; i < 3; i++) si.recordFailure({ stage: 'ai-batch', type: '429', model: 'gemini-2.5-flash-lite', msg: '429' });
  let models = plain(sh.pickModels(base, 4));
  assert.equal(models[0], 'gemini-2.5-flash', '실패 많은 모델이 앞에 남았다: ' + JSON.stringify(models));
  assert.ok(models.indexOf('gemini-2.5-flash-lite') > models.indexOf('gemini-2.5-flash'));
  assert.ok(models.includes('gemini-2.5-flash-lite'), '모델을 후보에서 완전히 빼버렸다');

  /* 모든 후보 모델이 최근 실패 이력이 있으면 기존 기본 순서 유지 */
  si.save({ failures: [] });
  si.recordFailure({ stage: 'ai-batch', type: '429', model: 'gemini-2.5-flash-lite', msg: '429' });
  si.recordFailure({ stage: 'ai-batch', type: '429', model: 'gemini-2.5-flash', msg: '429' });
  models = plain(sh.pickModels(base, 4));
  assert.deepEqual(models.slice(0, 2), base, '전부 실패했을 때 기본 순서를 유지하지 않았다: ' + JSON.stringify(models));

  /* 30분보다 오래된 실패는 반영하지 않는다 */
  const oldAt = new Date(Date.now() - 45 * 60 * 1000).toISOString();
  si.save({ failures: [
    { stage: 'ai-batch', type: '429', model: 'gemini-2.5-flash-lite', at: oldAt, msg: 'old' },
    { stage: 'ai-batch', type: '429', model: 'gemini-2.5-flash-lite', at: oldAt, msg: 'old' }
  ] });
  models = plain(sh.pickModels(base, 4));
  assert.deepEqual(models.slice(0, 2), base, '30분 지난 실패로 모델 순서가 바뀌었다: ' + JSON.stringify(models));
});

/* ───────── ⑤ RTDB 학습 규칙 동기화 ───────── */
test('⑤ database.rules.json jisu/self_improve · updatedAt 병합 · RTDB 오류 시 조용히 localStorage 폴백', async () => {
  /* 규칙 파일 사양 */
  const siRule = rulesJson.rules.jisu.self_improve;
  assert.ok(siRule, 'database.rules.json 에 jisu.self_improve 규칙이 없다');
  assert.match(siRule['.read'], /auth != null/); assert.match(siRule['.write'], /auth != null/);
  assert.match(siRule['.read'], /role === 'admin'/);
  assert.ok(siRule.rules && siRule.rules['.validate'], 'self_improve/rules validate 규칙이 없다');
  assert.match(html, /JISU_SI_RTDB_PATH='jisu\/self_improve\/rules'/);
  assert.match(html, /learnedKindRules/); assert.match(html, /learnedUrgentRules/);
  /* 기존 V7 앵커 유지 */
  assert.match(html, /function jisuSiRemoveRule\(keyOrText\)\{/);
  assert.match(html, /function jisuSiUndoLastCorrection\(\)\{/);
  assert.match(html, /removeRule:jisuSiRemoveRule, undoLastCorrection:jisuSiUndoLastCorrection, recordBatchQuality:jisuSiRecordBatchQuality,/);

  /* updatedAt 기준 병합 — 원격이 더 최신이면 원격 채택, 로컬이 더 최신이면 로컬 유지 */
  const p = await load();
  const { w, errors, fake } = p;
  assert.deepEqual(errors, [], errors.join(' | '));
  const si = w.jisuSelfImprove;
  si.reset();
  const now = Date.now();
  si.save({ learnedZoneRules: [
    { key: '로컬최신', target: 'outbound', weight: 2, count: 2, updatedAt: now + 5000, sample: '로컬최신 1 EA' },
    { key: '원격최신', target: 'inbound', weight: 1, count: 1, updatedAt: now - 5000, sample: '원격최신 1 EA' }
  ], learnedKindRules: [], learnedUrgentRules: [], learnedResetAt: 0 });
  const merged = plain(si.mergeRemote({
    v: 2, updatedAt: now, learnedResetAt: 0,
    learnedZoneRules: [
      { key: '원격최신', target: 'pitch', weight: 3, count: 4, updatedAt: now + 9000, sample: '원격최신 1 EA' },
      { key: '원격신규', target: 'environment', weight: 1, count: 1, updatedAt: now, sample: '원격신규 1 EA' }
    ],
    learnedKindRules: [], learnedUrgentRules: []
  }));
  assert.equal(merged.ok, true);
  assert.equal(si.matchZone('원격최신 1 EA'), 'pitch', '원격 최신 규칙이 채택되지 않았다');
  assert.equal(si.matchZone('로컬최신 1 EA'), 'outbound', '로컬 최신 규칙이 원격에 덮였다');
  assert.equal(si.matchZone('원격신규 1 EA'), 'environment', '원격 신규 규칙이 병합되지 않았다');
  /* 원격 resetAt 이 더 최신이면 그 이전 로컬 규칙은 지운다 (resetAt 은 현재 시각 기준 — 이후 새 교정은 유지) */
  const oldRules = si.rules().map(r => Object.assign({}, r, { updatedAt: Date.now() - 5000 }));
  si.setRules(oldRules);
  const resetAt = Date.now() - 1000;
  si.mergeRemote({ v: 2, updatedAt: resetAt, learnedResetAt: resetAt, learnedZoneRules: [], learnedKindRules: [], learnedUrgentRules: [] });
  assert.equal(si.rules().length, 0, '원격 초기화(resetAt)가 로컬 규칙을 지우지 않았다');

  /* 실제 RTDB 경로 읽기/쓰기 — 가짜 Firebase 로 확인 */
  const remoteTs = Date.now() + 30000;
  fake.setServer('jisu/self_improve/rules', { v: 2, updatedAt: remoteTs, learnedResetAt: 0,
    learnedZoneRules: [{ key: '서버규칙', target: 'packaging', weight: 1, count: 2, updatedAt: remoteTs, sample: '서버규칙 2 LOT' }],
    learnedKindRules: [], learnedUrgentRules: [], correctionLog: [] });
  let synced = false;
  for (let i = 0; i < 15 && !synced; i++) { synced = !!si.syncRtdb(); if (!synced) await sleep(60); }
  assert.equal(synced, true, 'syncRtdb 가 시작되지 않았다');
  await sleep(120);
  assert.ok(si.rules().some(r => r.key === '서버규칙'), 'RTDB 원격 규칙이 localStorage 로 병합되지 않았다: ' + JSON.stringify(si.rules()));
  /* 로컬에 새 규칙을 만들면 RTDB 로 올라간다 */
  si.recordCorrection('업로드품목 3 EA', 'inbound', 'pitch');
  let srv = null;
  for (let i = 0; i < 40; i++) {
    await sleep(100);
    const cur = fake.getServer('jisu/self_improve/rules');
    if (cur && Array.isArray(cur.learnedZoneRules) && cur.learnedZoneRules.some(r => r.key === '업로드품목')) { srv = cur; break; }
  }
  assert.ok(srv && Array.isArray(srv.learnedZoneRules) && srv.learnedZoneRules.some(r => r.key === '업로드품목'), '로컬 교정이 RTDB 로 올라가지 않았다: ' + JSON.stringify(fake.getServer('jisu/self_improve/rules')));
  const bad = w.__netCalls.filter(u => /firebaseio|ntfy|\/api\/push/.test(u));
  assert.equal(bad.length, 0, '운영 DB·푸시로 실제 요청이 나갔다: ' + JSON.stringify(bad.slice(0, 2)));
  await sleep(30); quietWindow.stop(w);

  /* RTDB 가 PERMISSION_DENIED 로 실패해도 localStorage 는 즉시 정상 동작하고 에러 없음 */
  const p2 = await load({}, (w2) => {
    const rejectRef = { once: () => Promise.reject(Object.assign(new Error('PERMISSION_DENIED'), { code: 'PERMISSION_DENIED' })), set: () => Promise.reject(Object.assign(new Error('PERMISSION_DENIED'), { code: 'PERMISSION_DENIED' })) };
    w2.firebase = { apps: [{}], initializeApp() { }, database: () => ({ ref: () => rejectRef }) };
  });
  assert.deepEqual(p2.errors, [], p2.errors.join(' | '));
  const si2 = p2.w.jisuSelfImprove;
  si2.reset();
  const r = si2.recordCorrection('오프라인품목 5 EA', 'inbound', 'pitch');
  assert.equal(r.ok, true, 'RTDB 권한 거부 시 로컬 학습이 실패했다');
  await sleep(750);
  assert.equal(si2.matchZone('오프라인품목 9 EA'), 'pitch', 'RTDB 실패 시 localStorage 폴백이 깨졌다');
  assert.deepEqual(p2.errors, [], 'RTDB 실패가 페이지 에러로 새어 나왔다: ' + p2.errors.join(' | '));
  await sleep(30); quietWindow.stop(p2.w);
});
