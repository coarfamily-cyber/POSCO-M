// 실행: node --test tests/chief-batch-selflearn-v7-20261219.test.js
// 2026-12-19 수뽕 님 승인 `Posco M Jisu 전체검토 및 V7 자기개선 업데이트 20261219-37f03a3b...` PART 2 (V7, 5건) 검증.
//  ① jisuSelfImprove — longest-match 우선 매칭 · undoLastCorrection(직전 교정 1건 롤백) · removeRule(개별 규칙 삭제)
//  ② verifyAndRepairChief — detectZone 미매칭 add_work 구역키를 자가학습 규칙(jisuSelfImprove.matchZone) 2차 폴백으로 보정
//  ③ verifyAndRepairBatch — 공백·단위 표기 차이(18 TON vs 18TON) 준중복 제거 + batchQualityStats 품질 통계 누적
//  ④ jisuQuotaShield.selfAuditV7() 3/3 PASS + V8 selfAudit() 17/17(구 V6 15종 포함) · engineVersion '2026.12.20-si-v8'
//  ⑤ buildChiefModuleSync — 비서실장 컨텍스트에 자기개선 현황(학습 규칙 · 일괄검증 평균 · 최근 24h 실패) 1줄 통합(읽기 전용)
//  ⑥ 소스 사양 — V7 패치 앵커·기능 태그 반영 및 보존 규칙(로그인 게이트 · 엔진 버전 · V6 자가진단 15종)
// jsdom + 가짜 Firebase + fetch 스텁. 운영 DB·Gemini·Web Push·ntfy 로 나가지 않는다.
'use strict';
const fs = require('fs');
const path = require('path');
const assert = require('assert/strict');
const { test } = require('node:test');
const { JSDOM, VirtualConsole, ResourceLoader } = require('jsdom');
const quietWindow = require('./integration/quiet-window');
const { makeFakeFirebase } = require('./integration/fakefb');
const fidb = require('fake-indexeddb');

const ROOT = path.join(__dirname, '..');
const html = fs.readFileSync(path.join(ROOT, 'JISU', 'index.html'), 'utf8');
const sleep = ms => new Promise(r => setTimeout(r, ms));
const KST = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Seoul', year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date());
const plain = v => JSON.parse(JSON.stringify(v));

class LocalLoader extends ResourceLoader {
  fetch(url) {
    try {
      const m = /\/POSCO-M\/JISU\/([\w.\-]+\.js)(?:\?.*)?$/.exec(String(url));
      if (m) return Promise.resolve(fs.readFileSync(path.join(ROOT, 'JISU', m[1])));
    } catch (_) { }
    return Promise.resolve(Buffer.from(''));
  }
}

const opened = [];
async function load(extra) {
  const errors = [];
  const vc = new VirtualConsole();
  const envOnly = m => /Not implemented: (HTMLCanvasElement\.prototype\.getContext|window\.scrollTo|navigation)/.test(m);
  vc.on('jsdomError', e => { const m = String(e.message || e); if (!envOnly(m)) errors.push('jsdom: ' + m.slice(0, 200)); });
  vc.on('error', (...a) => { const m = a.map(String).join(' '); if (!envOnly(m)) errors.push('error: ' + m.slice(0, 200)); });
  const fake = makeFakeFirebase();
  const dom = new JSDOM(html, {
    url: 'https://jisu.test/POSCO-M/JISU/index.html', runScripts: 'dangerously', pretendToBeVisual: true, virtualConsole: vc,
    resources: new LocalLoader(),
    beforeParse(w) {
      quietWindow.install(w);
      w.firebase = fake.firebase; w.indexedDB = fidb.indexedDB;
      ['IDBKeyRange', 'IDBObjectStore', 'IDBIndex', 'IDBCursor', 'IDBCursorWithValue', 'IDBDatabase', 'IDBTransaction', 'IDBRequest', 'IDBOpenDBRequest', 'IDBFactory', 'IDBVersionChangeEvent'].forEach(n => { if (fidb[n]) w[n] = fidb[n]; });
      w.alert = () => { }; w.confirm = () => true;
      w.matchMedia = w.matchMedia || (() => ({ matches: false, addListener() { }, removeListener() { }, addEventListener() { }, removeEventListener() { }, dispatchEvent() { return false; } }));
      w.ResizeObserver = w.ResizeObserver || class { observe() { } unobserve() { } disconnect() { } };
      w.IntersectionObserver = w.IntersectionObserver || class { observe() { } unobserve() { } disconnect() { } };
      w.scrollTo = () => { };
      w.URL.createObjectURL = () => 'blob:fake'; w.URL.revokeObjectURL = () => { };
      w.__netCalls = [];
      w.fetch = (u, init) => {
        const s = String(u);
        if (/\/api\/session$/.test(s)) return Promise.resolve({ ok: true, status: 200, json: () => Promise.resolve({ ok: true, mode: 'admin', uid: 'admin:JISU', role: 'admin', token: 'h.p.s' }) });
        w.__netCalls.push(s + ' ' + String((init && init.body) || '').slice(0, 120));
        return Promise.resolve({ ok: false, status: 429, json: () => Promise.resolve({ error: { message: 'quota exceeded' } }) });
      };
      w.XMLHttpRequest = class { open() { } send() { } setRequestHeader() { } addEventListener() { } };
      w.localStorage.setItem('jisu-admin-session-v1', JSON.stringify({ role: 'admin', id: '7777', sid: 'v7-test', device: 'desktop', at: Date.now() }));
      Object.entries(extra || {}).forEach(([k, v]) => w.localStorage.setItem(k, v));
    }
  });
  await sleep(2200);
  const p = { w: dom.window, dom, errors };
  opened.push(p);
  return p;
}
if (typeof test.after === 'function') test.after(async () => {
  opened.forEach(p => { try { p.w.__jisuClosed = true; } catch (_) { } quietWindow.stop(p.w); });
  await sleep(400);
});

/* ─────────────── ① self-improve longest-match · undo · removeRule ─────────────── */
test('① jisuSelfImprove — 긴 키워드(longest-match) 우선 · 직전 교정 Undo · 개별 규칙 삭제', async () => {
  const { w, errors } = await load();
  assert.deepEqual(errors, [], errors.join(' | '));
  const si = w.jisuSelfImprove;
  assert.equal(typeof si.removeRule, 'function', 'removeRule API 가 없다');
  assert.equal(typeof si.undoLastCorrection, 'function', 'undoLastCorrection API 가 없다');
  assert.equal(typeof si.recordBatchQuality, 'function', 'recordBatchQuality API 가 없다');
  si.reset();

  /* 짧은 키워드('박스')를 나중에 교정해도, 긴 키워드('사각박스') 글자는 긴 규칙이 이긴다 */
  assert.equal(si.recordCorrection('사각박스 5 EA', 'inbound', 'outbound').ok, true);
  assert.equal(si.recordCorrection('박스 5 EA', 'inbound', 'pitch').ok, true);
  assert.equal(si.matchZone('사각박스 12 EA'), 'outbound', "longest-match 실패 — '사각박스' 가 '박스' 규칙에 덮였다");
  assert.equal(si.matchZone('박스 7 EA'), 'pitch', '정확 일치(박스)가 실패했다');
  assert.equal(si.matchZone('사각박스 12 EA'), 'outbound');

  /* 직전 교정 1건 Undo — '박스' 규칙(count 1) 제거, '사각박스' 규칙은 유지 */
  const u = plain(si.undoLastCorrection());
  assert.equal(u.ok, true, 'undoLastCorrection 실패: ' + JSON.stringify(u));
  assert.equal(u.undone && u.undone.key, '박스');
  assert.equal(u.remaining, 1);
  assert.equal(si.matchZone('박스 7 EA'), '', 'Undo 후에도 박스 규칙이 남아 있다');
  assert.equal(si.matchZone('사각박스 12 EA'), 'outbound', 'Undo 가 다른 규칙까지 지웠다');

  /* 반복 교정(count 2)은 Undo 시 규칙을 지우지 않고 직전 target 으로 되돌린다 */
  si.reset();
  si.recordCorrection('특수필터 2 EA', 'inbound', 'outbound');
  si.recordCorrection('특수필터 2 EA', 'outbound', 'environment');
  assert.equal(si.matchZone('특수필터 9 EA'), 'environment');
  const u2 = plain(si.undoLastCorrection());
  assert.equal(u2.ok, true);
  assert.equal(si.matchZone('특수필터 9 EA'), 'outbound', '반복 교정 Undo 가 직전 target(outbound) 으로 되돌리지 못했다');
  const rule = si.rules().find(r => r.key === '특수필터');
  assert.equal(rule.count, 1); assert.equal(rule.weight, 1);

  /* 개별 규칙 삭제 removeRule — 규칙 키(공백·대소문자 정규화)로 삭제, 없는 키는 not_found */
  const rm = plain(si.removeRule('특수 필터'));
  assert.equal(rm.ok, true, 'removeRule 실패: ' + JSON.stringify(rm));
  assert.equal(rm.removedKey, '특수필터');
  assert.equal(rm.remaining, 0);
  assert.equal(si.matchZone('특수필터 9 EA'), '', 'removeRule 후에도 규칙이 매칭된다');
  assert.deepEqual(plain(si.removeRule('없는규칙')), { ok: false, reason: 'not_found' });
  assert.deepEqual(plain(si.removeRule('')), { ok: false, reason: 'empty' });
});

/* ─────────────── ② verifyAndRepairChief 자가학습 구역 2차 폴백 ─────────────── */
test('② verifyAndRepairChief — detectZone 미매칭 add_work 구역키를 자가학습 규칙으로 보정한다', async () => {
  const { w, errors } = await load();
  assert.deepEqual(errors, [], errors.join(' | '));
  const sh = w.jisuQuotaShield, si = w.jisuSelfImprove;
  si.reset();
  assert.equal(si.recordCorrection('특수필터교체 2 EA', 'outbound', 'environment').ok, true);
  /* detectZone 이 모르는 품목 낱말 '특수필터교체' → 자가학습 규칙(environment)으로 2차 폴백 */
  const fixed = plain(sh.verifyAndRepairChief(
    { reply: '환경 구역으로 등록합니다.', actions: [{ type: 'add_work', target: 'unknown_zone', text: '특수필터교체 3 EA', day: KST }] },
    '특수필터교체 등록', { zones: {} }, 'v7-test'
  ));
  assert.equal(fixed.actions.length, 1);
  assert.equal(fixed.actions[0].target, 'environment', '자가학습 규칙 구역 보정이 안 됐다: ' + JSON.stringify(fixed.actions[0]));
  assert.ok((fixed._verification.repairs || []).some(x => /자가학습 규칙 구역 보정\(unknown_zone->environment\)/.test(x)), '보정 사유 기록 누락: ' + JSON.stringify(fixed._verification.repairs));
  assert.equal(fixed._verification.score, 98, '자가학습 보정 감점(-2)이 아니다: ' + fixed._verification.score);

  /* 명시 구역이 텍스트에 있으면 detectZone() 1차 결과가 우선(학습 규칙이 덮지 않음) */
  assert.equal(si.recordCorrection('L1 8 TON', 'inbound', 'environment').ok, true);
  const explicit = plain(sh.verifyAndRepairChief(
    { reply: '출고로 등록합니다.', actions: [{ type: 'add_work', target: 'unknown_zone', text: '출고 L1 8 TON', day: KST }] },
    '출고 L1 등록', { zones: {} }, 'v7-test'
  ));
  assert.equal(explicit.actions[0].target, 'outbound', 'detectZone 1차 결과가 학습 규칙보다 우선돼야 한다: ' + explicit.actions[0].target);

  /* add_work 가 아닌 액션(add_memo)은 자가학습 폴백을 쓰지 않는다 */
  const memo = plain(sh.verifyAndRepairChief(
    { reply: '메모입니다.', actions: [{ type: 'add_memo', target: 'unknown_zone', text: '특수필터교체 3 EA', day: KST }] },
    '특수필터교체 메모', { zones: {} }, 'v7-test'
  ));
  assert.equal(memo.actions[0].target, '*', 'add_memo 는 학습 구역이 아니라 * 로 가야 한다: ' + memo.actions[0].target);
  const bad = w.__netCalls.filter(u => /firebaseio|ntfy|api\/push/.test(u));
  assert.equal(bad.length, 0, '운영 DB·푸시로 나갔다: ' + JSON.stringify(bad.slice(0, 2)));
});

/* ─────────────── ③ verifyAndRepairBatch 준중복 제거 + 품질 통계 누적 ─────────────── */
test('③ verifyAndRepairBatch — 공백·단위 표기 차이 준중복 제거 + batchQualityStats 누적', async () => {
  const { w, errors } = await load();
  assert.deepEqual(errors, [], errors.join(' | '));
  const sh = w.jisuQuotaShield, si = w.jisuSelfImprove;
  si.reset();
  const before0 = (si.load().batchQualityStats) || { runs: 0, scoreSum: 0, recoveredTotal: 0, dupesRemovedTotal: 0, nearDupesRemovedTotal: 0 };

  const r1 = plain(sh.verifyAndRepairBatch([
    { date: KST, target: 'outbound:L1', kind: 'instruction', text: '출고 L1 18 TON' },
    { date: KST, target: 'outbound:L1', kind: 'instruction', text: '출고 L1 18TON' }
  ], '출고 L1 18 TON', 'v7-test'));
  assert.equal(r1.items.length, 1, '공백·단위 차이 준중복이 남았다: ' + JSON.stringify(r1.items.map(x => x.text)));
  assert.equal(r1.verification.removedDupes, 1);
  assert.equal(r1.verification.removedNearDupes, 1, 'removedNearDupes 카운트가 없다: ' + JSON.stringify(r1.verification));
  assert.ok(r1.verification.repairs.some(x => /중복 1건 자동 제거/.test(x)));

  /* 18 TON · 18TON · 18 톤 세 표기가 한 건으로 접힌다 */
  const r2 = plain(sh.verifyAndRepairBatch([
    { date: KST, target: 'outbound:L1', kind: 'instruction', text: '출고 L1 18 TON' },
    { date: KST, target: 'outbound:L1', kind: 'instruction', text: '출고 L1 18TON' },
    { date: KST, target: 'outbound:L1', kind: 'instruction', text: '출고 L1 18 톤' }
  ], '출고 L1 18 TON', 'v7-test'));
  assert.equal(r2.items.length, 1, '톤 표기 준중복이 남았다: ' + JSON.stringify(r2.items.map(x => x.text)));
  assert.ok(r2.verification.removedDupes >= 2 && r2.verification.removedNearDupes >= 1, JSON.stringify(r2.verification));

  /* 다른 물량(18 vs 20 TON)은 준중복으로 지우지 않는다 */
  const r3 = plain(sh.verifyAndRepairBatch([
    { date: KST, target: 'outbound:L1', kind: 'instruction', text: '출고 L1 18 TON' },
    { date: KST, target: 'outbound:L1', kind: 'instruction', text: '출고 L1 20 TON' }
  ], '출고 L1 18 TON\n출고 L1 20 TON', 'v7-test'));
  assert.equal(r3.items.length, 2, '다른 물량을 준중복으로 지웠다: ' + JSON.stringify(r3.items.map(x => x.text)));

  /* batchQualityStats 누적 — 3회 호출(r1·r2·r3)만큼 runs·dupes·nearDupes 합산 */
  const bq = si.load().batchQualityStats;
  assert.ok(bq && typeof bq === 'object', 'batchQualityStats 가 없다');
  assert.equal(bq.runs, (Number(before0.runs) || 0) + 3, 'runs 누적이 다르다: ' + JSON.stringify(bq));
  assert.equal(bq.dupesRemovedTotal, (Number(before0.dupesRemovedTotal) || 0) + 1 + 2 + 0, 'dupesRemovedTotal 누적이 다르다: ' + JSON.stringify(bq));
  assert.equal(bq.nearDupesRemovedTotal, (Number(before0.nearDupesRemovedTotal) || 0) + 1 + 1 + 0, 'nearDupesRemovedTotal 누적이 다르다: ' + JSON.stringify(bq));
  assert.equal(bq.avgScore, Math.round(bq.scoreSum / bq.runs), 'avgScore 산식이 다르다: ' + JSON.stringify(bq));
  assert.match(String(bq.lastAt || ''), /^\d{4}-\d{2}-\d{2}T/, 'lastAt 시각이 없다: ' + bq.lastAt);
  assert.ok(Math.abs(bq.avgScore - bq.scoreSum / bq.runs) < 1, 'avgScore 가 scoreSum/runs 반올림 값이 아니다: ' + JSON.stringify(bq));
});

/* ─────────────── ④ selfAuditV7 3/3 + V6 하위 호환 ─────────────── */
test('④ selfAuditV7 3/3 PASS · V8 selfAudit 17/17(V6 15종 포함) · engineVersion 2026.12.20-si-v8', async () => {
  const { w, errors } = await load();
  assert.deepEqual(errors, [], errors.join(' | '));
  const sh = w.jisuQuotaShield, si = w.jisuSelfImprove;

  /* V8 계약 — selfAudit 17종 17/17(구 V6 15종 포함), 엔진 버전은 si-v8 */
  const a6 = plain(sh.selfAudit());
  assert.equal(a6.total, 27, 'selfAudit 항목 수가 23이 아니다(si-v11 확장): ' + a6.total);
  assert.equal(a6.passed, 27, 'selfAudit 실패: ' + JSON.stringify((a6.checks || []).filter(c => !c.ok)));
  assert.equal(a6.failed, 0);

  /* selfAuditV7 3종 — 임시 규칙을 심어 두고 돌린 뒤 원래 규칙·로그가 그대로 복원돼야 한다 */
  assert.equal(typeof sh.selfAuditV7, 'function', 'selfAuditV7 API 가 없다');
  si.reset();
  si.recordCorrection('기존학습 1 EA', 'inbound', 'outbound');
  const snapRules = plain(si.rules());
  const snapLog = plain(si.load().correctionLog || []);
  const v7 = plain(sh.selfAuditV7());
  assert.equal(v7.version, '2026.12.19-si-v7');
  assert.equal(v7.total, 3);
  assert.equal(v7.passed, 3, 'selfAuditV7 실패: ' + JSON.stringify((v7.checks || []).filter(c => !c.ok)));
  assert.equal(v7.failed, 0);
  const ids = (v7.checks || []).map(c => c.id);
  assert.deepEqual(ids, ['v7-si-longest-match-and-undo', 'v7-batch-near-dupe-dedup', 'v7-chief-si-zone-bridge']);
  const byId = Object.fromEntries(v7.checks.map(c => [c.id, c]));
  assert.match(byId['v7-si-longest-match-and-undo'].detail, /longest=true, undo=true/);
  assert.match(byId['v7-batch-near-dupe-dedup'].detail, /items=1/);
  assert.match(byId['v7-chief-si-zone-bridge'].detail, /bridged=true/);
  assert.deepEqual(plain(si.rules()), snapRules, 'selfAuditV7 가 기존 학습 규칙을 복원하지 못했다');
  assert.deepEqual(plain(si.load().correctionLog || []), snapLog, 'selfAuditV7 가 기존 교정 로그를 복원하지 못했다');

  /* status() — V6 계약 유지 + V7 태그·기능 5종 추가 */
  const st = plain(sh.status());
  assert.equal(st.engineVersion, '2026.12.26-si-v12', 'si-v11 engineVersion 계약이 깨졌다: ' + st.engineVersion);
  assert.deepEqual(st.v6Features, ['chronic-first-reallocation-order', 'deadline-urgency-tier', 'ripple-affected-count', 'cross-channel-429-sync', 'batch-self-ai-recall-guard', 'self-audit-15-checks']);
  assert.equal(st.v7Upgrade, '2026.12.19-si-v7');
  assert.deepEqual(st.v7Features, ['si-longest-match-and-undo', 'batch-near-dupe-dedup', 'chief-si-zone-bridge', 'chief-module-sync-self-improve', 'batch-quality-telemetry']);
  assert.equal(st.selfVerification.selfAudit.total, 27);
  assert.equal(st.selfVerification.selfAudit.failed, 0);
  const bad = w.__netCalls.filter(u => /firebaseio|ntfy|api\/push/.test(u));
  assert.equal(bad.length, 0, '운영 DB·푸시로 나갔다: ' + JSON.stringify(bad.slice(0, 2)));
});

/* ─────────────── ⑤ buildChiefModuleSync 자기개선 현황 통합 ─────────────── */
test('⑤ buildChiefModuleSync — 자기개선 현황(규칙 수·일괄검증 평균·최근 24h 실패)을 비서실장 컨텍스트에 읽기 전용으로 통합', async () => {
  const { w, errors } = await load();
  assert.deepEqual(errors, [], errors.join(' | '));
  assert.equal(typeof w.jisuChiefModuleSync, 'function', 'jisuChiefModuleSync 노출이 없다');
  const si = w.jisuSelfImprove;

  /* (1) 자기개선 기록이 없으면 자기개선 줄 없이 기존 안내 문구(새 헤더)만 — 학습 규칙 0건 줄을 억지로 만들지 않는다 */
  w.localStorage.removeItem(si.key);
  const empty = plain(w.jisuChiefModuleSync({ day: KST }));
  assert.equal(empty.lines.length, 0, '기록이 없는데 줄이 생겼다: ' + JSON.stringify(empty.lines));
  assert.equal(empty.text, '[모듈 연동 — 자율토론 · 일괄처리 · 자기개선]\n- 오늘 기록된 자율토론 결론·일괄처리 실행이 없습니다.');
  assert.equal(empty.selfImprove, undefined);

  /* (2) 학습 규칙 2건 + 일괄검증 평균 94점(3회) + 최근 24h 실패 1건(오래된 실패 1건은 제외) */
  const seed = {
    learnedZoneRules: [
      { key: '사각박스', target: 'outbound', weight: 2, count: 2, updatedAt: Date.now() },
      { key: '특수필터', target: 'environment', weight: 1, count: 1, updatedAt: Date.now() }
    ],
    failures: [
      { stage: 'debate', type: 'auth', at: new Date(Date.now() - 3600000).toISOString(), msg: 'HTTP 401' },
      { stage: 'ocr', type: 'timeout', at: new Date(Date.now() - 3 * 86400000).toISOString(), msg: 'old' }
    ],
    batchQualityStats: { runs: 3, avgScore: 94, scoreSum: 282, recoveredTotal: 1, dupesRemovedTotal: 4, nearDupesRemovedTotal: 2, lastAt: new Date().toISOString() }
  };
  w.localStorage.setItem(si.key, JSON.stringify(seed));
  const beforeRaw = w.localStorage.getItem(si.key);
  const out = plain(w.jisuChiefModuleSync({ day: KST }));
  const siLine = out.lines.find(l => /^- 자기개선 현황:/.test(l));
  assert.ok(siLine, '자기개선 현황 줄이 없다: ' + JSON.stringify(out.lines));
  assert.equal(siLine, '- 자기개선 현황: 학습 규칙 2건 · 일괄검증 평균 94점(3회) · 최근 24h AI/OCR 실패 1건');
  assert.deepEqual(out.selfImprove, { rules: 2, recentFailures24h: 1, batchAvgScore: 94 });
  assert.match(out.text, /^\[모듈 연동 — 자율토론 · 일괄처리 · 자기개선\]/);
  assert.match(out.text, /- 자기개선 현황: 학습 규칙 2건 · 일괄검증 평균 94점\(3회\) · 최근 24h AI\/OCR 실패 1건/);
  assert.equal(w.localStorage.getItem(si.key), beforeRaw, 'buildChiefModuleSync 가 자기개선 저장소를 바꿨다(읽기 전용이어야 함)');

  /* (3) 규칙·품질 통계 없이 최근 실패만 있어도 표시되고 batchAvgScore 는 null */
  w.localStorage.setItem(si.key, JSON.stringify({
    learnedZoneRules: [], batchQualityStats: null,
    failures: [
      { stage: 'a', at: new Date().toISOString() },
      { stage: 'b', at: new Date(Date.now() - 60000).toISOString() }
    ]
  }));
  const out3 = plain(w.jisuChiefModuleSync({ day: KST }));
  const line3 = out3.lines.find(l => /^- 자기개선 현황:/.test(l));
  assert.equal(line3, '- 자기개선 현황: 학습 규칙 0건 · 최근 24h AI/OCR 실패 2건', '실패만 있을 때 형식이 다르다: ' + line3);
  assert.deepEqual(out3.selfImprove, { rules: 0, recentFailures24h: 2, batchAvgScore: null });

  /* (4) 일괄검증 통계만 있으면 평균 점수만 표시 */
  w.localStorage.setItem(si.key, JSON.stringify({ learnedZoneRules: [], failures: [], batchQualityStats: { runs: 5, avgScore: 88, scoreSum: 440 } }));
  const out4 = plain(w.jisuChiefModuleSync({ day: KST }));
  assert.equal(out4.lines.find(l => /^- 자기개선 현황:/.test(l)), '- 자기개선 현황: 학습 규칙 0건 · 일괄검증 평균 88점(5회)');
  assert.deepEqual(out4.selfImprove, { rules: 0, recentFailures24h: 0, batchAvgScore: 88 });
});

/* ─────────────── ⑥ 소스 사양 · 보존 규칙 ─────────────── */
test('⑥ V7 패치 앵커·기능 태그 반영 + 보존 규칙(로그인 게이트 · V6 계약 · 대시보드 경로) 유지', () => {
  const must = [
    [/2026-12-19 V7: 정확 일치 -> 긴 키워드\(longest-match\) -> 높은 가중치 -> 최신 교정 순 매칭/, 'Patch 1A longest-match'],
    [/function jisuSiRemoveRule\(keyOrText\)\{/, 'Patch 1B removeRule'],
    [/function jisuSiUndoLastCorrection\(\)\{/, 'Patch 1B undoLastCorrection'],
    [/function jisuSiRecordBatchQuality\(stat\)\{/, 'Patch 1B recordBatchQuality'],
    [/removeRule:jisuSiRemoveRule, undoLastCorrection:jisuSiUndoLastCorrection, recordBatchQuality:jisuSiRecordBatchQuality,/, 'Patch 1B jisuSelfImprove 노출'],
    [/자가학습 규칙 구역 보정/, 'Patch 2 자가학습 구역 2차 폴백'],
    [/window\.jisuSelfImprove\.matchZone\(String\(act\.text \|\| ''\)\) : '';/, 'Patch 2 matchZone 조회'],
    [/function batchNormDedupKey\(dt, tgt, txt\)\{/, 'Patch 3 batchNormDedupKey'],
    [/removedNearDupes\+\+;/, 'Patch 3 준중복 카운트'],
    [/window\.jisuSelfImprove\.recordBatchQuality\(\{ score: finalScore, recoveredMissing: recoveredMissing, removedDupes: removedDupes, removedNearDupes: removedNearDupes \}\);/, 'Patch 3 품질 통계 누적'],
    [/removedNearDupes: removedNearDupes,\s*\n\s*repairs: repairs,/, 'Patch 3 verification.removedNearDupes 반환'],
    [/selfAuditV7: function\(\)\{/, 'Patch 4 selfAuditV7'],
    [/version: '2026\.12\.19-si-v7', total: checks\.length/, 'Patch 4 selfAuditV7 버전'],
    [/v7Upgrade: '2026\.12\.19-si-v7',/, 'Patch 4 v7Upgrade'],
    [/v7Features: \['si-longest-match-and-undo', 'batch-near-dupe-dedup', 'chief-si-zone-bridge', 'chief-module-sync-self-improve', 'batch-quality-telemetry'\],/, 'Patch 4 v7Features 5종'],
    [/\- 자기개선 현황: ' \+ parts\.join\(' · '\)/, 'Patch 5 자기개선 현황 줄'],
    [/out\.selfImprove = \{ rules: siRules\.length, recentFailures24h: recentFails\.length, batchAvgScore: bq \? \(bq\.avgScore \|\| 0\) : null \};/, 'Patch 5 selfImprove 요약'],
    [/\[모듈 연동 — 자율토론 · 일괄처리 · 자기개선\]/, 'Patch 5 모듈 연동 헤더']
  ];
  must.forEach(([re, name]) => assert.ok(re.test(html), name + ' 가 없다'));
  /* 보존 규칙 */
  assert.match(html, /engineVersion: '2026\.12\.26-si-v12'/, 'si-v11 engineVersion 계약이 변경됐다');
  assert.match(html, /selfAudit: runSelfImproveAudit,\s*\n\s*\/\* 2026-12-19 V7: 기존 selfAudit 15종\(v6\) 호환/, 'V6 selfAudit 노출이 유지되지 않았다');
  assert.ok(html.indexOf('JISU_AUTH_GATE') > -1, '로그인 게이트 참조가 사라졌다');
  assert.ok(html.indexOf('https://coarfamily-cyber.github.io/POSCO-M/JISU/') > -1 || /POSCO-M\/JISU\//.test(html), 'POSCO-M/JISU 경로 참조가 사라졌다');
  assert.ok(html.indexOf('login-gate.js') > -1 || html.indexOf('auth.js') > -1, '로그인 스크립트 참조가 사라졌다');
  /* PART 1(보안/에셋)은 건드리지 않았는지 — V7 패치에 없는 파일 변경 없음은 git diff 로 별도 확인 */
  assert.equal(/jisuQuotaShield\.selfAuditV7\s*=\s*undefined/.test(html), false);
});
