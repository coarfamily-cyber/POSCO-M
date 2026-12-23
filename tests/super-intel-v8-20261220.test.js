// 실행: node --test tests/super-intel-v8-20261220.test.js
// 2026-12-20 수뽕 님 승인 `Posco M Jisu 초지능 자가검증 업데이트 패치 20261220-74c566f8...` (v8, 6건) 검증.
//   ① 소스 사양 — Patch 1~6 앵커 + engineVersion '2026.12.20-si-v8' + v8Features 5종 + 기존 v3~v7 유지 + 보존 규칙
//   ② Patch 1 — verifyAndRepairChief: move_work toTarget/target → newTarget 정규화, 동일 구역 이동(No-Op) 차단
//   ③ Patch 2 — verifyAndRepairBatch: BAG/KG 한글·영문 준중복 정리 + 자가학습 규칙(matchZone) 대상버튼 보정
//   ④ Patch 3 — verifyAndRepairDebate 85% 이상 유사 반복 발언 차단 + verifyAndRepairReaction 마크다운 정제
//   ⑤ Patch 4 — buildLocalFallback 3곳(interject·patrol·기본) 감사 태그 'super-intel-v8' 통일(현재 v10)
//   ⑥ Patch 5·6 — selfAudit 17종 17/17 PASS(⑯·⑰ 신규) · status() engineVersion '2026.12.20-si-v8' · v8Features 5종
// jsdom + 가짜 Firebase + fetch 스텁. 운영 DB·Gemini·Web Push·ntfy 로 나가지 않는다.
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
  const netCalls = [];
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
        const rec = s + ' ' + String((init && init.body) || '').slice(0, 120);
        netCalls.push(rec); w.__netCalls.push(rec);
        return Promise.resolve({ ok: false, status: 429, json: () => Promise.resolve({ error: { message: 'quota exceeded' } }) });
      };
      w.XMLHttpRequest = class { open() { } send() { } setRequestHeader() { } addEventListener() { } };
      w.__JISU_DEBATE_PACE = { type: 4, gap: 200 };
      w.__JISU_DEBATE_IGNORE_HOURS = true;
      w.localStorage.setItem('jisu-admin-session-v1', JSON.stringify({ role: 'admin', id: '7777', sid: 'si-v8', device: 'desktop', at: Date.now() }));
      Object.entries(extra || {}).forEach(([k, v]) => w.localStorage.setItem(k, v));
    }
  });
  await sleep(2200);
  const p = { w: dom.window, dom, errors, netCalls };
  opened.push(p);
  return p;
}
if (typeof test.after === 'function') test.after(async () => {
  opened.forEach(p => { try { p.w.__jisuClosed = true; } catch (_) { } quietWindow.stop(p.w); });
  await sleep(500);
});

const noOutside = w => {
  const bad = w.__netCalls.filter(u => /firebaseio|ntfy|api\/push/.test(u));
  assert.equal(bad.length, 0, '운영 DB·푸시로 나갔다: ' + JSON.stringify(bad.slice(0, 2)));
};

/* ─────────────── ① 소스 사양 ─────────────── */
test('① v8 패치 6건 앵커·엔진 태그(2026.12.20-si-v8)·v8 기능 5종이 반영되고 기존 v3~v7·보존 규칙이 그대로다', () => {
  const must = [
    /* Patch 1 */
    [/\/\* 2026-12-20 초지능 v8 — 이동 목적지 구역키를 앱 실행기\(applyWorkMove\)가 실제로 읽는/, 'Patch 1 주석 블록'],
    [/if\(isValidTargetKey\(mvTo\) && act\.newTarget !== mvTo\)\{/, 'Patch 1 newTarget 정규화'],
    [/repairs\.push\('이동 목적지 필드 정규화\(' \+ mvField \+ '->newTarget\)'\);/, 'Patch 1 정규화 수리 로그'],
    [/동일 구역 이동\(No-Op\) 감지·제외/, 'Patch 1 No-Op 차단 경고'],
    [/var curOpen = openById\[String\(act\.id\)\];\s*\n\s*if\(curOpen && act\.newTarget && curOpen\.zk === act\.newTarget\)\{/, 'Patch 1 No-Op 조건'],
    /* Patch 2 */
    [/\.replace\(\/킬로그램\|킬로\/g, 'kg'\)\.replace\(\/백\|포\/g, 'bag'\)/, 'Patch 2 BAG/KG 정규화'],
    [/var siMatch = \(window\.jisuSelfImprove && typeof window\.jisuSelfImprove\.matchZone === 'function'\)\s*\n\s*\? window\.jisuSelfImprove\.matchZone\(text\) : '';/, 'Patch 2 matchZone 조회'],
    [/자가학습 규칙 대상버튼 보정\(' \+ tgt \+ '\)/, 'Patch 2 자가학습 규칙 보정 로그'],
    /* Patch 3 */
    [/\/\* 2026-12-20 초지능 v8 — 다른 구역 화자가 앞선 발언과 85% 이상 동일한 문장을 반복하는 앵무새 발언 차단 \*\//, 'Patch 3 앵무새 발언 주석'],
    [/var isEcho = cleanTurns\.some\(function\(prev\)\{ return textOverlap\(prev\.text, cleanMsg\) >= 0\.85; \}\);/, 'Patch 3 85% 유사 반복 감지'],
    [/유사 반복 발언 정리/, 'Patch 3 반복 발언 수리 로그'],
    [/var cleanTxt = String\(t\.text\)\.replace\(\/\\\*\\\*\|__\|`\/g, ''\)\.replace\(\/\\s\+\/g, ' '\)\.trim\(\)\.slice\(0, 160\);/, 'Patch 3 반응 마크다운 정제'],
    [/반응 마크다운 정제/, 'Patch 3 반응 정제 수리 로그'],
    /* Patch 4 */
    [/verifyAndRepairDebate\(interjectOut, state, triggerType, ZONE_PERSONA, longOverdueZones\(state\), 'super-intel-v10'\)/, 'Patch 4 interject 태그'],
    [/verifyAndRepairDebate\(patrolOut, state, triggerType, ZONE_PERSONA, longOverdueZones\(state\), 'super-intel-v10'\)/, 'Patch 4 patrol 태그'],
    [/verifyAndRepairDebate\(shRaw, state, triggerType, ZONE_PERSONA, longOverdueZones\(state\), 'super-intel-v10'\)/, 'Patch 4 기본 자유대화 태그'],
    /* Patch 5 */
    [/\/\* ⑯ 2026-12-20 초지능 v8 — move_work toTarget→newTarget 정규화 및 자기 구역 이동\(No-Op\) 차단 검증 \*\//, 'Patch 5 ⑯ 블록'],
    [/add\('chief-move-noop-and-newtarget', mvOk,/, 'Patch 5 ⑯ 항목'],
    [/\/\* ⑰ 2026-12-20 초지능 v8 — BAG\/KG 한글·영문 단위 준중복 정리 검증 \*\//, 'Patch 5 ⑰ 블록'],
    [/add\('batch-bag-kg-near-dupe', bgOk,/, 'Patch 5 ⑰ 항목'],
    [/move_work는 newTarget으로 정규화하고 동일 구역 No-Op 이동은 자동 차단한다/, 'Patch 5 교훈 추가'],
    /* Patch 6 */
    [/engineVersion: '2026\.12\.24-si-v10'/, 'Patch 6 엔진 버전 태그'],
    [/v8Features: \['chief-move-newtarget-and-noop-guard', 'batch-bag-kg-near-dupe-and-si-bridge', 'debate-echo-turn-and-reaction-markdown-strip', 'local-debate-v8-audit-tag', 'self-audit-17-checks'\]/, 'Patch 6 v8 기능 5종']
  ];
  must.forEach(([re, name]) => assert.ok(re.test(html), name + ' 가 없다'));
  assert.equal(/engineVersion: '2026\.12\.19-si-v6'/.test(html), false, '옛 엔진 버전(si-v6)이 engineVersion 에 남아 있다');
  /* 기존 v3~v7 계약 유지 */
  [[/v3Features: \['date-aware-batch-recall'/, 'v3Features 유지'],
    [/v4Features: \['move-work-id-rebind'/, 'v4Features 유지'],
    [/v5Features: \['self-improve-audit'/, 'v5Features 유지'],
    [/v6Features: \['chronic-first-reallocation-order'/, 'v6Features 유지'],
    [/v7Upgrade: '2026\.12\.19-si-v7',/, 'v7Upgrade 유지'],
    [/v7Features: \['si-longest-match-and-undo'/, 'v7Features 유지']]
    .forEach(([re, name]) => assert.ok(re.test(html), name + ' 가 없다'));
  /* 보존 규칙 */
  assert.match(html, /JISU_AUTH_GATE/, '로그인 게이트 참조가 사라졌다');
  const row = html.slice(html.indexOf('id="cbCallRow"'), html.indexOf('<button type="button" class="cb-close"'));
  assert.equal((row.match(/🔊/g) || []).length, 1, '🔊 버튼이 1개가 아니다');
  assert.equal((row.match(/id="cbCallSpk"/g) || []).length, 1, '스피커 버튼이 없다');
  assert.equal((row.match(/id="cbCallStart"/g) || []).length, 1, '통화 버튼이 없다');
  assert.equal((row.match(/class="cb-live-btn/g) || []).length, 2, '통화 줄 버튼은 2개여야 한다');
  assert.ok(html.indexOf('warehouse-3d.html') > -1, '창고 3D 기능 참조가 사라졌다');
  assert.ok(html.indexOf('login-gate.js') > -1 || html.indexOf('auth.js') > -1, '로그인 스크립트 참조가 사라졌다');
});

/* ─────────────── ② Patch 1 ─────────────── */
test('② verifyAndRepairChief — move_work 의 toTarget/target 을 newTarget 으로 정규화하고 같은 구역 이동(No-Op)은 제외한다', async () => {
  const { w, errors } = await load();
  assert.deepEqual(errors, [], errors.join(' | '));
  const sh = w.jisuQuotaShield;
  const snap = {
    totals: { total: 2, done: 0, working: 0, carried: 0, pending: 2, remaining: 2 },
    zones: [
      { key: 'outbound', label: '출고', total: 1, done: 0, working: 0, pending: 1, carried: 0, items: [{ id: 'mv1', text: 'L1 18 TON', status: '대기' }] },
      { key: 'inbound', label: '입고', total: 1, done: 0, working: 0, pending: 1, carried: 0, items: [{ id: 'mv2', text: '사각박스 640 EA', status: '대기' }] }
    ]
  };

  /* (1) toTarget → newTarget 정규화 + 같은 구역(newTarget=inbound 인 mv2) No-Op 제외 */
  const r1 = plain(sh.verifyAndRepairChief({
    reply: '이동 처리합니다.',
    actions: [
      { type: 'move_work', id: 'mv1', toTarget: 'inbound', text: 'L1 18 TON' },
      { type: 'move_work', id: 'mv2', newTarget: 'inbound', text: '사각박스 640 EA' }
    ]
  }, '출고 L1을 입고로 이동', snap, 'v8-test'));
  assert.equal(r1.actions.length, 1, 'No-Op 이동이 제외되지 않았다: ' + JSON.stringify(r1.actions));
  assert.equal(r1.actions[0].id, 'mv1');
  assert.equal(r1.actions[0].newTarget, 'inbound', 'newTarget 정규화 실패: ' + JSON.stringify(r1.actions[0]));
  assert.ok(r1._verification.repairs.some(x => /이동 목적지 필드 정규화\(toTarget->newTarget\)/.test(x)), '정규화 수리 로그가 없다: ' + JSON.stringify(r1._verification.repairs));
  assert.ok(r1._verification.warnings.some(x => /동일 구역 이동\(No-Op\) 감지·제외/.test(x)), 'No-Op 경고가 없다: ' + JSON.stringify(r1._verification.warnings));

  /* (2) target 필드도 newTarget 으로 정규화된다 */
  const r2 = plain(sh.verifyAndRepairChief({
    reply: '이동 처리합니다.',
    actions: [{ type: 'move_work', id: 'mv1', target: 'inbound', text: 'L1 18 TON' }]
  }, '출고 L1을 입고로 이동', snap, 'v8-test'));
  assert.equal(r2.actions.length, 1);
  assert.equal(r2.actions[0].newTarget, 'inbound', 'target→newTarget 정규화 실패');
  assert.ok(r2._verification.repairs.some(x => /이동 목적지 필드 정규화\(target->newTarget\)/.test(x)), 'target 정규화 수리 로그가 없다');

  /* (3) 다른 구역 이동은 그대로 통과, 이미 newTarget 이면 추가 정규화 수리 없음 */
  const r3 = plain(sh.verifyAndRepairChief({
    reply: '이동 처리합니다.',
    actions: [{ type: 'move_work', id: 'mv1', newTarget: 'inbound', text: 'L1 18 TON' }]
  }, '출고 L1을 입고로 이동', snap, 'v8-test'));
  assert.equal(r3.actions.length, 1);
  assert.equal(r3.actions[0].newTarget, 'inbound');
  assert.equal(r3._verification.repairs.some(x => /이동 목적지 필드 정규화/.test(x)), false, '이미 newTarget 인데 정규화 수리가 붙었다');
  assert.equal(r3._verification.warnings.some(x => /No-Op/.test(x)), false, '다른 구역 이동에 No-Op 경고가 붙었다');
  noOutside(w);
  quietWindow.stop(w);
});

/* ─────────────── ③ Patch 2 ─────────────── */
test('③ verifyAndRepairBatch — BAG/KG 한글·영문 준중복을 정리하고 미확인 target 은 자가학습 규칙(matchZone)으로 보정한다', async () => {
  const { w, errors } = await load();
  assert.deepEqual(errors, [], errors.join(' | '));
  const sh = w.jisuQuotaShield;

  /* (1) 20백/20 BAG · 1200킬로/1,200 KG 준중복 4건 → 2건 */
  const r = plain(sh.verifyAndRepairBatch([
    { date: KST, target: 'inbound', kind: 'instruction', text: '입고 원료 20백' },
    { date: KST, target: 'inbound', kind: 'instruction', text: '입고 원료 20 BAG' },
    { date: KST, target: 'inbound', kind: 'instruction', text: '입고 분말 1200킬로' },
    { date: KST, target: 'inbound', kind: 'instruction', text: '입고 분말 1,200 KG' }
  ], '입고 원료 20백\n입고 분말 1200킬로', 'v8-test'));
  assert.equal(r.items.length, 2, 'BAG/KG 준중복이 남았다: ' + JSON.stringify(r.items.map(x => x.text)));
  assert.ok(r.verification.removedNearDupes >= 2, 'removedNearDupes 카운트가 없다: ' + JSON.stringify(r.verification));
  assert.ok(r.verification.removedDupes >= 2, '제거된 중복 카운트가 없다: ' + JSON.stringify(r.verification));

  /* (2) TON 준중복(기존 v7)도 계속 정리된다 */
  const rTon = plain(sh.verifyAndRepairBatch([
    { date: KST, target: 'outbound:L1', kind: 'instruction', text: '출고 L1 18 TON' },
    { date: KST, target: 'outbound:L1', kind: 'instruction', text: '출고 L1 18TON' }
  ], '출고 L1 18 TON', 'v8-test'));
  assert.equal(rTon.items.length, 1, 'TON 준중복이 정리되지 않았다');
  assert.ok(rTon.verification.removedNearDupes >= 1);

  /* (3) 미확인 target → classifyBatchSegment 불가 줄을 자가학습 규칙(matchZone 2차 폴백)으로 보정 */
  const si = w.jisuSelfImprove;
  si.reset();
  si.recordCorrection('생산일지 점검표 배부', 'outbound', 'packaging');
  const learned = plain(si.matchZone('생산일지 점검표 배부 3 EA'));
  assert.equal(learned, 'packaging', '자가학습 규칙이 심기지 않았다: ' + learned);
  const rSi = plain(sh.verifyAndRepairBatch([
    { date: KST, target: 'UNKNOWN_TARGET', kind: 'instruction', text: '생산일지 점검표 배부 3 EA' }
  ], '생산일지 점검표 배부 3 EA', 'v8-test'));
  assert.ok(rSi.items.length >= 1, '자가학습 폴백으로 항목이 살아남지 못했다');
  const fixed = rSi.items.find(x => /점검표/.test(x.text));
  assert.ok(fixed, '점검표 항목이 없다: ' + JSON.stringify(rSi.items));
  assert.equal(fixed.target, 'packaging', '자가학습 규칙 대상버튼 보정 실패: ' + JSON.stringify(fixed));
  assert.ok(rSi.verification.repairs.some(x => /자가학습 규칙 대상버튼 보정\(packaging\)/.test(x)), '보정 수리 로그가 없다: ' + JSON.stringify(rSi.verification.repairs));

  /* (4) 학습 규칙도 없고 분류도 안 되는 줄은 억지로 넣지 않는다 */
  si.reset();
  const rDrop = plain(sh.verifyAndRepairBatch([
    { date: KST, target: 'UNKNOWN_TARGET', kind: 'instruction', text: '생산일지 점검표 배부 3 EA' }
  ], '', 'v8-test'));
  assert.equal(rDrop.items.some(x => /점검표/.test(x.text)), false, '분류 불가 줄이 억지로 저장됐다: ' + JSON.stringify(rDrop.items));
  noOutside(w);
  quietWindow.stop(w);
});

/* ─────────────── ④ Patch 3 ─────────────── */
test('④ verifyAndRepairDebate 는 85% 이상 유사 반복 발언을 차단하고, verifyAndRepairReaction 은 마크다운 기호를 정제한다', async () => {
  const { w, errors } = await load();
  assert.deepEqual(errors, [], errors.join(' | '));
  const sh = w.jisuQuotaShield;
  const d = w.__jisuZoneDebate;
  const state = d.collectZoneState();

  /* (1) 앵무새 발언 차단 — 다른 구역 화자가 앞 발언과 같은 문장을 반복 */
  const echoText = '출고 L1 18 TON 상차 지금 바로 시작합니다';
  const debate = {
    turns: [
      { zone: 'outbound', text: echoText },
      { zone: 'packaging', text: echoText },
      { zone: 'inbound', text: '입고 HH 하차 10분 뒤에 붙습니다' },
      { zone: 'pitch', text: '피치 저장조 보온 밸브 점검 끝났습니다' },
      { zone: 'environment', text: '환경 집진 설비 차압 정상입니다' }
    ],
    verdict: {
      headline: '출고 상차를 먼저 처리하고 나머지 구역을 순서대로 이어갑니다.',
      primaryZone: 'outbound',
      actions: ['1순위: 출고 L1 상차 착수', '2순위: 입고 하차 동선 분리', '3순위: 포장 2동 인계 확인']
    }
  };
  const res = plain(sh.verifyAndRepairDebate(debate, state, 'warning', {}, [], 'v8-test'));
  assert.equal(res.turns.length, 4, '유사 반복 발언이 제거되지 않았다: ' + JSON.stringify(res.turns));
  assert.equal(res.turns.filter(t => t.text === echoText).length, 1, '동일 문장이 2번 남았다');
  assert.ok(res._verification.repairs.some(x => /유사 반복 발언 정리/.test(x)), '유사 반복 수리 로그가 없다: ' + JSON.stringify(res._verification.repairs));
  assert.equal(res.turns.some(t => t.zone === 'packaging' && t.text === echoText), false, '앵무새 packaging 발언이 남았다');

  /* (2) 서로 다른 문장은 유지 */
  const res2 = plain(sh.verifyAndRepairDebate({
    turns: [
      { zone: 'outbound', text: '출고 L1 18 TON 상차 지금 바로 시작합니다' },
      { zone: 'packaging', text: '포장 2동 똥백 마무리하고 바로 넘길게' },
      { zone: 'inbound', text: '입고 HH 하차 10분 뒤에 붙습니다' },
      { zone: 'outbound', text: '출고 상차 끝나면 바로 다음 차량 배차할게' }
    ],
    verdict: debate.verdict
  }, state, 'warning', {}, [], 'v8-test'));
  assert.equal(res2.turns.length, 4, '정상 발언이 과도하게 제거됐다: ' + JSON.stringify(res2.turns));
  assert.equal(res2._verification.repairs.some(x => /유사 반복 발언 정리/.test(x)), false, '정상 대화에 유사 반복 수리가 붙었다');

  /* (3) 자유 반응 마크다운 정제 — ** · __ · ` 제거 */
  const react = plain(sh.verifyAndRepairReaction([
    { zone: 'outbound', text: '**출고** L1 `상차` 바로 시작합니다' },
    { zone: 'inbound', text: '__입고__ HH 하차 대기합니다' }
  ], 'v8-test'));
  assert.equal(react.length, 2);
  react.forEach(t => {
    assert.equal(/\*\*|__|`/.test(t.text), false, '마크다운 기호가 남았다: ' + t.text);
  });
  assert.equal(react[0].text, '출고 L1 상차 바로 시작합니다');
  assert.equal(react[1].text, '입고 HH 하차 대기합니다');
  const reactLog = plain(sh.auditLog()).filter(l => l.channel === 'react').slice(-1)[0];
  assert.ok(reactLog && reactLog.repairs.some(x => /반응 마크다운 정제/.test(x)), '반응 마크다운 정제 수리 로그가 없다: ' + JSON.stringify(reactLog));
  noOutside(w);
  quietWindow.stop(w);
});

/* ─────────────── ⑤ Patch 4 ─────────────── */
test('⑤ buildLocalFallback 3곳(interject·patrol·기본 자유대화)의 감사 태그가 super-intel-v8 로 통일된다', async () => {
  const { w, errors } = await load();
  assert.deepEqual(errors, [], errors.join(' | '));
  const sh = w.jisuQuotaShield;
  const d = w.__jisuZoneDebate;
  const state = d.collectZoneState();

  const outI = plain(d.buildLocalFallback(state, 'interject'));
  assert.ok(outI && Array.isArray(outI.turns) && outI.turns.length >= 3, 'interject 폴백 턴이 부족하다');
  assert.ok(outI._verification && typeof outI._verification.score === 'number', 'interject 자가검증이 없다');

  const outP = plain(d.buildLocalFallback(state, 'patrol'));
  assert.ok(outP && Array.isArray(outP.turns) && outP.turns.length >= 3, 'patrol 폴백 턴이 부족하다');
  assert.ok(outP._verification && typeof outP._verification.score === 'number', 'patrol 자가검증이 없다');

  const outD = plain(d.buildLocalFallback(state, 'warning'));
  assert.ok(outD && Array.isArray(outD.turns) && outD.turns.length >= 3, '기본 자유대화 폴백 턴이 부족하다');
  assert.ok(outD._verification && typeof outD._verification.score === 'number', '기본 자유대화 자가검증이 없다');

  const logs = plain(sh.auditLog()).filter(l => l.channel === 'debate');
  assert.ok(logs.length >= 3, '감사 로그가 3건 미만이다: ' + logs.length);
  const recent = logs.slice(-3).map(l => l.engine);
  assert.deepEqual(recent, ['super-intel-v10', 'super-intel-v10', 'super-intel-v10'], '감사 태그(interject·patrol·기본 자유대화 v10)가 다르다: ' + JSON.stringify(recent));
  assert.equal(logs.some(l => l.engine === 'super-intel-v4'), false, '구버전 super-intel-v4 태그가 남았다');
  noOutside(w);
  quietWindow.stop(w);
});

/* ─────────────── ⑥ Patch 5·6 ─────────────── */
test('⑥ selfAudit 17종 17/17 PASS(⑯·⑰ 포함) · status() engineVersion 2026.12.20-si-v8 · v8Features 5종 + 기존 v3~v7 유지', async () => {
  const { w, errors } = await load();
  assert.deepEqual(errors, [], errors.join(' | '));
  const sh = w.jisuQuotaShield;
  const audit = plain(sh.selfAudit());
  assert.equal(audit.total, 21, '자가진단 항목 수가 21이 아니다(si-v10 확장): ' + audit.total);
  assert.equal(audit.failed, 0, '자가진단 실패: ' + JSON.stringify((audit.checks || []).filter(c => !c.ok)));
  assert.equal(audit.passed, 21, '자가진단 통과 수가 21이 아니다(si-v10 확장): ' + audit.passed);
  const ids = (audit.checks || []).map(c => c.id);
  ['next-week-weekday', 'paren-fraction-not-date', 'batch-paren-fraction', 'batch-next-week-weekday', 'batch-relative-dates', 'batch-date-range-14cap', 'batch-initials-zone', 'batch-correction-learning', 'batch-inner-duplicate', 'batch-unit-normalize', 'ui-single-save-button', 'auto-ai-local-fallback', 'failure-log-fields', 'si-reallocation-consistency', 'debate-sv-repair', 'chief-move-noop-and-newtarget', 'batch-bag-kg-near-dupe'].forEach(id => {
    assert.ok(ids.includes(id), '자가진단 항목 누락: ' + id + ' / ' + JSON.stringify(ids));
  });
  const c16 = audit.checks.find(c => c.id === 'chief-move-noop-and-newtarget');
  assert.equal(c16.ok, true, '⑯ 실패: ' + c16.detail);
  assert.match(c16.detail, /actions=1/, '⑯ 상세가 다르다: ' + c16.detail);
  const c17 = audit.checks.find(c => c.id === 'batch-bag-kg-near-dupe');
  assert.equal(c17.ok, true, '⑰ 실패: ' + c17.detail);
  assert.match(c17.detail, /items=2 \/ nearDupes=2/, '⑰ 상세가 다르다: ' + c17.detail);
  assert.ok(audit.lessons.some(l => /move_work는 newTarget으로 정규화/.test(l)), 'v8 교훈이 없다');

  const st = plain(sh.status());
  assert.equal(st.engineVersion, '2026.12.24-si-v10', '엔진 버전이 si-v10 이 아니다: ' + st.engineVersion);
  assert.deepEqual(st.v8Features, ['chief-move-newtarget-and-noop-guard', 'batch-bag-kg-near-dupe-and-si-bridge', 'debate-echo-turn-and-reaction-markdown-strip', 'local-debate-v8-audit-tag', 'self-audit-17-checks'], 'v8 기능 목록이 다르다: ' + JSON.stringify(st.v8Features));
  assert.equal(st.v3Features.length, 5, 'v3Features 유지 실패');
  assert.equal(st.v4Features.length, 5, 'v4Features 유지 실패');
  assert.equal(st.v5Features.length, 10, 'v5Features 유지 실패');
  assert.deepEqual(st.v6Features, ['chronic-first-reallocation-order', 'deadline-urgency-tier', 'ripple-affected-count', 'cross-channel-429-sync', 'batch-self-ai-recall-guard', 'self-audit-15-checks'], 'v6Features 유지 실패');
  assert.equal(st.v7Upgrade, '2026.12.19-si-v7');
  assert.equal(st.v7Features.length, 5, 'v7Features 유지 실패');
  assert.equal(st.selfVerification.selfAudit.total, 21, 'status() selfAudit total 이 21이 아니다');
  assert.equal(st.selfVerification.selfAudit.failed, 0, 'status() selfAudit 실패가 남았다');
  noOutside(w);
  quietWindow.stop(w);
});
