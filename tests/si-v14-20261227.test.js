// 실행: NODE_PATH=node_modules node --test tests/si-v14-20261227.test.js
// 2026-12-27 수뽕 님 승인 "바로 si-v14로 구현·전수검증(pageerror 0)·배포"
//   si-v14 (2026.12.27-si-v14) 핵심 3종 — 100% 브라우저 내 순수 JS · 유료 API·외부 통신 0 · UI 변경 0
//   ① 자기반성(Self-Critique) + 근거·신뢰도 — jisuCritiqueChief (confidence 0~100 · evidenceCount · contradictions[] · uncertainFlags[])
//      → verifyAndRepairChief 가 try/catch 로 얇게 연결해 res._critique · res._verification.critique · 감사 로그 critique 에 기록(점수·경고 계약 불변)
//   ② 규칙 충돌·노후 자동 정리 — jisuCompactSiRules (같은 키 다른 타깃 충돌 → 최신/고가중치 승자 · 패자는 deletedKeys tombstone · promotionCandidates)
//      → 순수 분석(auditRules/compactRules) + 로컬 정리(compactNow → jisuSiSave + jisuSiScheduleSync(600)) · 초기 로드 자동 DB 쓰기 0
//   ③ 실패 패턴 자동 회귀 감사 확장 — runSelfImproveAudit 29종 유지 + +8종 = 37종
//      (자기반성 · 규칙 충돌/압축 · 승격 후보 · 포/통/캔→BAG/DRUM/CAN + 144 EA 경계 · 오늘~모레/내일~글피 lo/hi · 연말 해넘김 · 엔진 메타 역호환 · trace 플래그)
//   · status().engineVersion === '2026.12.27-si-v14' · v14Features 6종 · selfAuditV7() 계약('2026.12.19-si-v7' · 3종) 그대로 유지
//   · window.JISU_FLAGS.enableTraceLog === true 일 때만 __jisuTrace 에 SI_V14_CRITIQUE · SI_V14_RULE_AUDIT 기록(기본 OFF no-op)
// jsdom + 가짜 Firebase + fetch 스텁. 운영 DB·Gemini·Web Push·ntfy 로 나가지 않는다.
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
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
const YR = Number(KST.slice(0, 4));
const MM = Number(KST.slice(5, 7));
const shiftYmd = n => new Date(Date.parse(KST + 'T00:00:00Z') + n * 86400000).toISOString().slice(0, 10);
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
async function load(extra, net, flags) {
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
        if (typeof net === 'function') return net(s, init || {});
        return Promise.resolve({ ok: false, status: 429, json: () => Promise.resolve({ error: { message: 'quota exceeded' } }) });
      };
      w.XMLHttpRequest = class { open() { } send() { } setRequestHeader() { } addEventListener() { } };
      w.__JISU_DEBATE_PACE = { type: 4, gap: 200 };
      w.__JISU_DEBATE_IGNORE_HOURS = true;
      w.localStorage.setItem('jisu-admin-session-v1', JSON.stringify({ role: 'admin', id: '7777', sid: 'si-v14', device: 'desktop', at: Date.now() }));
      if (flags) w.JISU_FLAGS = flags;
      Object.entries(extra || {}).forEach(([k, v]) => w.localStorage.setItem(k, v));
    }
  });
  await sleep(2400);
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
test('① si-v14 소스 사양 — engineVersion 2026.12.27-si-v14 · v14Features 6종 · v3~v13·llm·selfImprove·selfAuditV7 계약 유지', () => {
  const must = [
    [/function jisuCritiqueChief\(result, snap, userText, opts\)\{/, 'jisuCritiqueChief'],
    [/function jisuCompactSiRules\(input, opts\)\{/, 'jisuCompactSiRules'],
    [/function jisuSiCompactNow\(opts\)\{/, 'jisuSiCompactNow'],
    [/window\.jisuSelfImproveV14 = \{/, 'window.jisuSelfImproveV14'],
    [/critiqueChief: jisuCritiqueChief,\s*\n\s*compactSiRules: jisuCompactSiRules,/, 'quotaShield 공개 API'],
    [/__critiqueV14 = jisuCritiqueChief\(res, snap, userText, \{ source: 'verify-chief', strict: strict \}\);/, 'verifyAndRepairChief 연결'],
    [/if\(__critiqueV14\) res\._critique = __critiqueV14;/, 'res._critique 기록'],
    [/entry\.critique = \{\s*\n\s*confidence:/, 'recordAudit critique'],
    [/var cmpV14=cpV14\(\{learnedZoneRules:zone,learnedKindRules:kind,learnedUrgentRules:urgent,deletedKeys:del\}/, 'mergeRemote 압축 연동'],
    [/add\('si-v14-self-critique-contradiction', okC14,/, 'selfAudit ㉚'],
    [/add\('si-v14-rule-conflict-and-compact', okR14,/, 'selfAudit ㉛'],
    [/add\('si-v14-rule-promotion-candidates', okP14,/, 'selfAudit ㉜'],
    [/add\('si-v14-batch-field-units-144ea', okU14,/, 'selfAudit ㉝'],
    [/add\('si-v14-relative-range-lo-hi', okRr14,/, 'selfAudit ㉞'],
    [/add\('si-v14-year-rollover-range', okYr14,/, 'selfAudit ㉟'],
    [/add\('si-v14-engine-meta-and-backcompat', okMeta14,/, 'selfAudit ㊱'],
    [/add\('si-v14-trace-flag-integration', okTr14,/, 'selfAudit ㊲'],
    [/version: '2026\.12\.27-si-v14',/, 'selfAudit version'],
    [/engineVersion: '2026\.12\.27-si-v14',/, 'engineVersion si-v14'],
    [/v14Features: \['self-critique-confidence-evidence', 'rule-conflict-compact-tombstone', 'rule-promotion-candidates', 'batch-field-units-144ea-guard', 'relative-range-lo-hi-and-year-rollover', 'self-audit-37-checks'\]/, 'v14Features 6종'],
    [/return \{ version: '2026\.12\.19-si-v7', total: checks\.length, passed: passed, failed: checks\.length - passed, checks: checks \};/, 'selfAuditV7 계약'],
    [/startTrace\('SI_V14_CRITIQUE'/, 'SI_V14_CRITIQUE trace'],
    [/startTrace\('SI_V14_RULE_AUDIT'/, 'SI_V14_RULE_AUDIT trace']
  ];
  must.forEach(([re, name]) => assert.ok(re.test(html), name + ' 가 없다'));
  assert.equal(/engineVersion: '2026\.12\.27-si-v13'/.test(html), false, '옛 엔진 버전(si-v13)이 engineVersion 에 남아 있다');
  /* 기존 계약 유지 */
  [[/v3Features: \['date-aware-batch-recall'/, 'v3Features'], [/v4Features: \['move-work-id-rebind'/, 'v4Features'],
    [/v5Features: \['self-improve-audit'/, 'v5Features'], [/v6Features: \['chronic-first-reallocation-order'/, 'v6Features'],
    [/v7Upgrade: '2026\.12\.19-si-v7',/, 'v7Upgrade'], [/v7Features: \['si-longest-match-and-undo'/, 'v7Features'],
    [/v8Features: \['chief-move-newtarget-and-noop-guard'/, 'v8Features'], [/v9Features: \['chief-zero-underreport-guard'/, 'v9Features'],
    [/v10Features: \['chief-action-dedupe-and-done-guard'/, 'v10Features'], [/v11Features: \['chief-followup-dedupe-and-pct-guard'/, 'v11Features'],
    [/v12Features: \['chief-multiturn-context-carry'/, 'v12Features'],
    [/v13Features: \['chief-zone-carry-and-optimism-guard'/, 'v13Features'],
    [/llm: localLlmState,/, 'status().llm'], [/selfImprove: \{ learnedRules:/, 'status().selfImprove']]
    .forEach(([re, name]) => assert.ok(re.test(html), name + ' 유지 실패'));
  /* 보존 규칙 */
  assert.match(html, /JISU_AUTH_GATE/, '로그인 게이트 참조가 사라졌다');
  const row = html.slice(html.indexOf('id="cbCallRow"'), html.indexOf('<button type="button" class="cb-close"'));
  assert.equal((row.match(/🔊/g) || []).length, 1, '🔊 버튼이 1개가 아니다');
  assert.equal((row.match(/class="cb-live-btn/g) || []).length, 2, '통화 줄 버튼은 2개여야 한다');
  assert.equal((html.match(/<style/gi) || []).length, (html.match(/<\/style>/gi) || []).length, '<style> 태그 균형이 깨졌다');
});

/* ─────────────── ② 자기반성 ─────────────── */
test('② 자기반성 jisuCritiqueChief — 모순·불확실·신뢰도·근거 수 + verifyAndRepairChief 메타 연결 (기존 점수 계약 불변)', async () => {
  const { w, errors } = await load();
  assert.deepEqual(errors, [], errors.join(' | '));
  const sh = w.jisuQuotaShield;
  const v14 = w.jisuSelfImproveV14;
  assert.ok(v14 && typeof v14.critiqueChief === 'function', 'jisuSelfImproveV14.critiqueChief 가 없다');
  const snap = {
    totals: { total: 8, done: 2, working: 1, carried: 2, pending: 4, remaining: 6 },
    zones: [
      { key: 'outbound', label: '출고', total: 5, done: 1, working: 0, pending: 2, carried: 2, items: [{ text: 'L1 18 TON', status: '이월', urgent: true, carryCount: 2 }] },
      { key: 'inbound', label: '입고', total: 3, done: 1, working: 1, pending: 2, carried: 0, items: [{ text: '사각박스 640 EA', status: '대기' }] }
    ]
  };
  /* (1) 허위 낙관 응답 → 모순 다수 · confidence 하락 */
  const bad = plain(v14.critiqueChief({ reply: '출고 이월 없음, 전 구역 모두 완료되어 잔여 없습니다.', actions: [] }, snap, '이월 확인'));
  assert.ok(bad.contradictions.length >= 2, '모순 감지 부족: ' + JSON.stringify(bad.contradictions));
  assert.ok(bad.contradictions.some(c => /이월/.test(c)) && bad.contradictions.some(c => /완료/.test(c)), JSON.stringify(bad.contradictions));
  assert.ok(bad.confidence < 70, '모순 응답 신뢰도가 높다: ' + bad.confidence);
  assert.equal(typeof bad.evidenceCount, 'number');
  assert.equal(bad.bottleneckZone, 'outbound', '병목 구역 계산: ' + bad.bottleneckZone);
  assert.equal(typeof bad.deadlineMarginMin, 'number');
  /* (2) 정확한 응답 → 모순 0 · 근거 충분 · 높은 신뢰도 */
  const good = plain(v14.critiqueChief({ reply: '전체 잔여 6건, 이월 2건입니다.', actions: [] }, snap, '이월 확인'));
  assert.equal(good.contradictions.length, 0, '정확한 응답에 모순: ' + JSON.stringify(good.contradictions));
  assert.ok(good.evidenceCount >= 3, '근거 수가 적다: ' + good.evidenceCount);
  assert.ok(good.confidence >= 70, '신뢰도가 낮다: ' + good.confidence);
  assert.ok(good.confidence > bad.confidence);
  /* (3) 빈 스냅샷 → 낙관 주장을 모순으로 단정하지 않고 불확실로만 기록 */
  const empty = plain(v14.critiqueChief({ reply: '이월 0건입니다.', actions: [] }, { totals: { total: 0, done: 0, working: 0, carried: 0, pending: 0, remaining: 0 }, zones: [] }, '현황'));
  assert.equal(empty.contradictions.length, 0, '근거 없는 스냅샷에 모순 단정: ' + JSON.stringify(empty.contradictions));
  assert.ok(empty.uncertainFlags.length >= 1, '불확실 플래그가 없다');
  assert.ok(empty.confidence <= 55, '근거 없는 스냅샷 신뢰도가 높다: ' + empty.confidence);
  /* (4) 병목 구역 주장 불일치 모순 */
  const bn = plain(v14.critiqueChief({ reply: '병목 구역은 입고입니다.', actions: [] }, snap, '병목'));
  assert.ok(bn.contradictions.some(c => /병목 구역/.test(c)), '병목 불일치 모순이 없다: ' + JSON.stringify(bn.contradictions));
  /* (5) verifyAndRepairChief 연결 — _critique·_verification.critique·감사 로그 critique · 기존 점수·경고 계약 불변 */
  const fixBad = plain(sh.verifyAndRepairChief({ reply: '출고 이월 0건이며 전 구역 모두 완료되어 이월이 없습니다.', actions: [] }, '이월 확인', snap, 'v14-test'));
  assert.equal(fixBad._verification.score, 73, '기존 v13 점수 계약이 바뀌었다: ' + fixBad._verification.score);
  assert.ok(fixBad._critique && Array.isArray(fixBad._critique.contradictions) && fixBad._critique.contradictions.length >= 2, '_critique 메타가 없다');
  assert.ok(fixBad._verification.critique && typeof fixBad._verification.critique.confidence === 'number', '_verification.critique 요약이 없다');
  assert.equal(typeof fixBad._verification.confidence, 'number');
  assert.equal(typeof fixBad._verification.evidenceCount, 'number');
  const lg = plain(sh.auditLog()).filter(l => l.channel === 'chief' && l.engine === 'v14-test');
  assert.ok(lg.length >= 1 && lg[lg.length - 1].critique && typeof lg[lg.length - 1].critique.confidence === 'number', '감사 로그 critique 가 없다: ' + JSON.stringify(lg.slice(-1)));
  const fixOk = plain(sh.verifyAndRepairChief({ reply: '출고 이월 2건입니다.', actions: [] }, '이월 확인', snap, 'v14-test'));
  assert.equal(fixOk._verification.score, 100);
  assert.equal(fixOk._verification.warnings.length, 0, '정확한 보고에 경고: ' + JSON.stringify(fixOk._verification.warnings));
  assert.ok(fixOk._critique.contradictions.length === 0);
  noOutside(w);
  quietWindow.stop(w);
});

/* ─────────────── ③ 규칙 충돌·노후 정리 ─────────────── */
test('③ jisuCompactSiRules — 충돌 감지·최신/고가중치 승자·패자 tombstone·승격 후보·저장소 무변경(순수) · compactNow 적용 · mergeRemote 연동', async () => {
  const { w, errors } = await load();
  assert.deepEqual(errors, [], errors.join(' | '));
  const sh = w.jisuQuotaShield;
  const v14 = w.jisuSelfImproveV14;
  const si = w.jisuSelfImprove;
  assert.ok(v14 && typeof v14.compactRules === 'function' && typeof v14.auditRules === 'function' && typeof v14.compactNow === 'function');

  const beforeKey = w.localStorage.getItem(si.key);
  const beforeCount = si.count();

  /* (1) 같은 키(V14충돌키)에 다른 타깃 공존 — 가중치 5·최신 2000(pitch) 승자, 패자(inbound, 1000) tombstone */
  const store = {
    learnedZoneRules: [
      { key: 'V14충돌키', target: 'inbound', weight: 2, count: 2, updatedAt: 1000, sample: 'V14충돌키 5 EA' },
      { key: 'V14충돌키', target: 'pitch', weight: 5, count: 4, updatedAt: 2000, sample: 'V14충돌키 5 EA' },
      { key: 'V14안정키', target: 'outbound', weight: 1, count: 3, updatedAt: 1500, sample: 'V14안정키 2 TON' }
    ],
    learnedKindRules: [
      { key: 'kinddup', kind: 'notice', weight: 1, count: 1, updatedAt: 100 },
      { key: 'kinddup', kind: 'instruction', weight: 3, count: 3, updatedAt: 300 }
    ],
    learnedUrgentRules: [
      { key: 'urgdup', urgent: true, weight: 2, count: 2, updatedAt: 500 },
      { key: 'urgdup', urgent: false, weight: 2, count: 2, updatedAt: 900 }
    ],
    deletedKeys: { 'kind:기존키': 123 }
  };
  const res = plain(v14.compactRules(store, { now: 5000 }));
  assert.equal(res.ok, true);
  assert.equal(res.conflicts.length, 3, '충돌 3건 감지 실패: ' + JSON.stringify(res.conflicts.map(c => c.type + ':' + c.key)));
  const zc = res.conflicts.find(c => c.type === 'zone');
  assert.equal(zc.key, 'V14충돌키');
  assert.equal(zc.winner, 'pitch', '승자가 가중치 우선이 아니다: ' + JSON.stringify(zc));
  const wz = res.learnedZoneRules.filter(r => r.key === 'V14충돌키');
  assert.equal(wz.length, 1);
  assert.equal(wz[0].target, 'pitch');
  assert.equal(res.learnedZoneRules.length, 2, '승자+안정키 2건이어야 한다: ' + JSON.stringify(res.learnedZoneRules.map(r => r.key)));
  const tomb = Number(res.deletedKeys['zone:V14충돌키']);
  assert.ok(tomb >= 1000 && tomb > 0, '패자 tombstone 시각이 이상하다: ' + tomb);
  assert.ok(wz[0].updatedAt > tomb, '승자 updatedAt 이 tombstone 이하여서 병합에서 죽는다: ' + wz[0].updatedAt + ' <= ' + tomb);
  /* kind 충돌 — 가중치 3(instruction) 승자 · urgent 충돌 — 같은 가중치면 최신(900, false) 승자 */
  assert.equal(res.conflicts.find(c => c.type === 'kind').winner, 'instruction');
  assert.equal(res.conflicts.find(c => c.type === 'urgent').winner, false);
  assert.ok(res.deletedKeys['kind:KINDDUP'] > 0 && res.deletedKeys['urgent:URGDUP'] > 0);
  /* 기존 tombstone 보존 */
  assert.equal(Number(res.deletedKeys['kind:기존키']), 123, '기존 deletedKeys 가 보존되지 않았다');
  /* 승격 후보 — V14충돌키(count 4) · V14안정키(count 3) · kinddup(count 3) */
  const keys = res.promotionCandidates.map(p => p.type + ':' + p.key);
  assert.ok(keys.includes('zone:V14충돌키') && keys.includes('zone:V14안정키') && keys.includes('kind:KINDDUP'), '승격 후보 누락: ' + JSON.stringify(keys));
  assert.equal(res.changed, true);
  /* (2) 순수 함수 — 호출만으로 로컬 저장소·규칙 수가 변하지 않는다 */
  assert.equal(w.localStorage.getItem(si.key), beforeKey, '순수 함수가 localStorage 를 바꿨다');
  assert.equal(si.count(), beforeCount);
  /* (3) tombstoned 좀비 제거 — 이미 tombstone 이 지운 시각 이하 규칙 */
  const zombie = plain(v14.compactRules({ learnedZoneRules: [{ key: 'ZOMBIE', target: 'inbound', weight: 1, count: 1, updatedAt: 100 }], deletedKeys: { 'zone:ZOMBIE': 500 } }, { now: 900 }));
  assert.equal(zombie.learnedZoneRules.length, 0, '좀비 규칙이 남았다');
  assert.equal(zombie.zombiesRemoved, 1);
  /* (4) 충돌 없는 저장소 → changed false · no-op */
  const clean = plain(v14.auditRules({ learnedZoneRules: [{ key: 'OK1', target: 'inbound', weight: 1, count: 1, updatedAt: 10 }], deletedKeys: {} }));
  assert.equal(clean.changed, false);
  assert.equal(clean.conflicts.length, 0);
  assert.equal(clean.learnedZoneRules.length, 1);
  /* (5) compactNow — 로컬 저장소에 충돌 규칙을 넣고 정리 → 저장 + tombstone 기록 */
  si.setRules([
    { key: 'NOW충돌', target: 'inbound', weight: 1, count: 1, updatedAt: 100, sample: 'NOW충돌 1 EA' },
    { key: 'NOW충돌', target: 'environment', weight: 4, count: 4, updatedAt: 200, sample: 'NOW충돌 1 EA' }
  ]);
  const nowRes = plain(v14.compactNow({ now: 7000 }));
  assert.equal(nowRes.ok, true);
  assert.equal(nowRes.changed, true);
  const saved = plain(si.load());
  assert.equal(saved.learnedZoneRules.filter(r => r.key === 'NOW충돌').length, 1);
  assert.equal(saved.learnedZoneRules.filter(r => r.key === 'NOW충돌')[0].target, 'environment');
  assert.ok(Number(saved.deletedKeys['zone:NOW충돌']) > 0, 'compactNow 가 tombstone 을 저장하지 않았다');
  /* (6) mergeRemote 연동 — 원격 규칙과 합쳐진 결과에 같은 키 충돌이 생기면 정리해 저장 */
  const merged = plain(si.mergeRemote({ v: 2, learnedZoneRules: [{ key: 'NOW충돌', target: 'inbound', weight: 1, count: 1, updatedAt: 50 }] }));
  assert.equal(merged.ok, true);
  assert.equal(merged.zone.filter(r => r.key === 'NOW충돌').length, 1, '병합 결과에 충돌 중복이 남았다');
  assert.equal(merged.zone.filter(r => r.key === 'NOW충돌')[0].target, 'environment');
  noOutside(w);
  quietWindow.stop(w);
});

/* ─────────────── ④ 회귀 테스트(포/통/캔·144 EA·상대 범위·연말 해넘김) ─────────────── */
test('④ 회귀 — 포/통/캔→BAG/DRUM/CAN · 파렛트 144 EA 경계 · 오늘~모레/내일~글피(lo/hi) · 2026년 12월 1/2~1/4 해넘김', async () => {
  const { w, errors } = await load();
  assert.deepEqual(errors, [], errors.join(' | '));
  const sh = w.jisuQuotaShield;
  const parse = (t, d) => plain(w.jisuBatchApi.parse(t, d || 'inbound'));

  /* (1) 현장 단위 경계 */
  const b = plain(sh.verifyAndRepairBatch([
    { date: KST, kind: 'work', target: 'inbound', text: '바인더 5포' },
    { date: KST, kind: 'work', target: 'pitch', text: '오일 2통' },
    { date: KST, kind: 'work', target: 'inbound', text: '페인트 3캔' }
  ], '', 'v14-test'));
  const bt = b.items.map(x => x.text);
  assert.deepEqual(bt, ['바인더 5 BAG', '오일 2 DRUM', '페인트 3 CAN'], JSON.stringify(bt));
  /* (2) 파렛트 144 EA 경계 — 143 EA 유지 · 144 EA → 0.5대 · 288 EA → 1대 */
  const items = src => parse(src).flatMap(g => g.items);
  assert.match(items('입고 파렛트 143 EA')[0].text, /143 EA/, '143 EA 가 EA 유지되지 않았다');
  assert.match(items('입고 파렛트 144 EA')[0].text, /0\.5대/, '144 EA → 0.5대 환산 누락');
  assert.match(items('입고 파레트 288 EA')[0].text, /1대/, '288 EA → 1대 환산 누락');
  /* (3) 상대 날짜 범위 — lo/hi ReferenceError 없이 전개 */
  assert.deepEqual(parse('오늘~모레\n입고 PP 10톤').map(g => g.date), [shiftYmd(0), shiftYmd(1), shiftYmd(2)]);
  assert.deepEqual(parse('내일~글피\n입고 PP 10톤').map(g => g.date), [shiftYmd(1), shiftYmd(2), shiftYmd(3)]);
  assert.deepEqual(parse('글피~오늘\n입고 PP 10톤').map(g => g.date), [shiftYmd(0), shiftYmd(1), shiftYmd(2), shiftYmd(3)]);
  /* (4) 연말 해넘김 — 11~12월이면 1/2~1/4 → 다음 해 01-02~04 */
  const expYr = MM >= 11 ? YR + 1 : YR;
  assert.deepEqual(parse('1/2~1/4\n입고 PP 10톤').map(g => g.date), [expYr + '-01-02', expYr + '-01-03', expYr + '-01-04']);
  noOutside(w);
  quietWindow.stop(w);
});

/* ─────────────── ⑤ selfAudit 37종 ─────────────── */
test('⑤ selfAudit 37종 37/37 PASS — 기존 29종 유지 + si-v14 신규 8종 포함', async () => {
  const { w, errors } = await load();
  assert.deepEqual(errors, [], errors.join(' | '));
  const sh = w.jisuQuotaShield;
  const audit = plain(sh.selfAudit());
  assert.equal(audit.version, '2026.12.27-si-v14');
  assert.equal(audit.total, 37, '자가진단 항목 수가 37이 아니다: ' + audit.total);
  assert.equal(audit.failed, 0, '자가진단 실패: ' + JSON.stringify((audit.checks || []).filter(c => !c.ok)));
  assert.equal(audit.passed, 37);
  const ids = audit.checks.map(c => c.id);
  ['si-v14-self-critique-contradiction', 'si-v14-rule-conflict-and-compact', 'si-v14-rule-promotion-candidates',
    'si-v14-batch-field-units-144ea', 'si-v14-relative-range-lo-hi', 'si-v14-year-rollover-range',
    'si-v14-engine-meta-and-backcompat', 'si-v14-trace-flag-integration'].forEach(id => {
      const c = audit.checks.find(x => x.id === id);
      assert.ok(c && c.ok === true, 'v14 항목 실패/누락: ' + id + ' ' + JSON.stringify(c));
    });
  /* 기존 항목 유지 */
  ['chief-zone-carry-and-optimism-guard', 'si-v13-concentration-margin-and-batch-clean', 'chief-multiturn-and-compound', 'batch-multizone-and-serial-guard', 'mail-clean-signals-fingerprint', 'chief-zone-count-and-assist2-surface'].forEach(id => {
    assert.ok(ids.includes(id), '기존 항목 누락: ' + id);
  });
  assert.equal(audit.checks.length, 37);
  assert.ok(audit.lessons.some(l => /자기반성\(Self-Critique\)은 스냅샷 근거와 응답을 교차검증/.test(l)), 'v14 교훈 1 누락');
  assert.ok(audit.lessons.some(l => /규칙 충돌은 최신\/고가중치 우선/.test(l)), 'v14 교훈 2 누락');
  /* 기본 OFF — selfAudit(trace 프로브 포함)이 jisu_trace_v1 흔적을 남기지 않는다 */
  assert.equal(w.localStorage.getItem('jisu_trace_v1'), null, '기본 OFF(selfAudit 후)인데 jisu_trace_v1 이 남았다');
  assert.equal(w.JISU_FLAGS.enableTraceLog, false, 'trace 플래그가 OFF 로 복원되지 않았다');
  noOutside(w);
  quietWindow.stop(w);
});

/* ─────────────── ⑥ status()·역호환 ─────────────── */
test('⑥ status() — engineVersion 2026.12.27-si-v14 · v14Features 6종 · v14 요약 · selfAuditV7() 계약(2026.12.19-si-v7·3종) 유지', async () => {
  const { w, errors } = await load();
  assert.deepEqual(errors, [], errors.join(' | '));
  const sh = w.jisuQuotaShield;
  sh.verifyAndRepairChief({ reply: '전체 잔여 6건, 이월 2건입니다.', actions: [] }, '이월 확인', { totals: { total: 8, done: 2, working: 1, carried: 2, pending: 4, remaining: 6 }, zones: [] }, 'v14-status');
  const st = plain(sh.status());
  assert.equal(st.engineVersion, '2026.12.27-si-v14');
  assert.deepEqual(st.v14Features, ['self-critique-confidence-evidence', 'rule-conflict-compact-tombstone', 'rule-promotion-candidates', 'batch-field-units-144ea-guard', 'relative-range-lo-hi-and-year-rollover', 'self-audit-37-checks']);
  assert.equal(st.v13Features.length, 6); assert.equal(st.v12Features.length, 8); assert.equal(st.v11Features.length, 6);
  assert.equal(st.v10Features.length, 6); assert.equal(st.v9Features.length, 6); assert.equal(st.v8Features.length, 5);
  assert.equal(st.v7Features.length, 5); assert.equal(st.v6Features.length, 6); assert.equal(st.v5Features.length, 10);
  assert.equal(st.v4Features.length, 5); assert.equal(st.v3Features.length, 5);
  assert.equal(st.v7Upgrade, '2026.12.19-si-v7');
  assert.ok(st.llm && typeof st.llm === 'object');
  assert.ok(st.selfImprove && typeof st.selfImprove.learnedRules === 'number' && typeof st.selfImprove.failures === 'number');
  /* v14 요약 — status() 로 자기반성·규칙 감사 조회 */
  assert.ok(st.v14 && st.v14.version === '2026.12.27-si-v14');
  assert.ok(st.v14.lastCritique && typeof st.v14.lastCritique.confidence === 'number' && st.v14.lastCritique.contradictions === 0, 'v14.lastCritique: ' + JSON.stringify(st.v14.lastCritique));
  assert.ok(st.v14.ruleAudit && typeof st.v14.ruleAudit.conflicts === 'number' && typeof st.v14.ruleAudit.promotionCandidates === 'number', 'v14.ruleAudit: ' + JSON.stringify(st.v14.ruleAudit));
  /* selfAuditV7 계약 불변 — 버전 태그·3종 */
  const v7 = plain(sh.selfAuditV7());
  assert.equal(v7.version, '2026.12.19-si-v7', 'selfAuditV7 version 계약이 바뀌었다');
  assert.equal(v7.total, 3);
  assert.equal(v7.failed, 0, JSON.stringify(v7.checks));
  /* jisuSelfImproveV14 공개 API */
  const api = w.jisuSelfImproveV14;
  assert.equal(api.version, '2026.12.27-si-v14');
  ['critiqueChief', 'compactRules', 'auditRules', 'compactNow', 'getLastCritique'].forEach(k => assert.equal(typeof api[k], 'function', 'jisuSelfImproveV14.' + k));
  assert.ok(api.getLastCritique() === null || typeof api.getLastCritique() === 'object');
  noOutside(w);
  quietWindow.stop(w);
});

/* ─────────────── ⑦ trace 플래그 연동 ─────────────── */
test('⑦ enableTraceLog — OFF 기본 no-op(localStorage 흔적 0) · ON 일 때만 SI_V14_CRITIQUE · SI_V14_RULE_AUDIT 기록', async () => {
  /* (1) OFF 기본 — critique/compactRules 호출 후에도 jisu_trace_v1 없음 */
  const off = await load();
  assert.deepEqual(off.errors, [], off.errors.join(' | '));
  assert.equal(off.w.JISU_FLAGS.enableTraceLog, false);
  off.w.jisuSelfImproveV14.critiqueChief({ reply: '전체 잔여 3건입니다.', actions: [] }, { totals: { total: 4, done: 1, working: 0, carried: 1, pending: 2, remaining: 3 }, zones: [] }, 'off-probe');
  off.w.jisuSelfImproveV14.compactRules({ learnedZoneRules: [{ key: 'OFFK', target: 'inbound', weight: 1, count: 1, updatedAt: 1 }, { key: 'OFFK', target: 'pitch', weight: 2, count: 2, updatedAt: 2 }] }, { now: 10 });
  assert.equal(off.w.localStorage.getItem('jisu_trace_v1'), null, 'OFF 인데 jisu_trace_v1 이 기록됐다');
  assert.deepEqual(plain(off.w.__jisuTrace.getRecent(10)), []);
  noOutside(off.w);
  quietWindow.stop(off.w);

  /* (2) ON — SI_V14_CRITIQUE · SI_V14_RULE_AUDIT 기록 + 기존 SUPER_INTELLIGENCE 기록 유지 */
  const on = await load({}, null, { enableTraceLog: true });
  assert.deepEqual(on.errors, [], on.errors.join(' | '));
  assert.equal(on.w.JISU_FLAGS.enableTraceLog, true);
  on.w.jisuSelfImproveV14.critiqueChief({ reply: '전체 잔여 3건입니다.', actions: [] }, { totals: { total: 4, done: 1, working: 0, carried: 1, pending: 2, remaining: 3 }, zones: [] }, 'on-probe');
  on.w.jisuSelfImproveV14.compactRules({ learnedZoneRules: [{ key: 'ONK', target: 'inbound', weight: 1, count: 1, updatedAt: 1 }, { key: 'ONK', target: 'pitch', weight: 2, count: 2, updatedAt: 2 }] }, { now: 10 });
  const recs = plain(on.w.__jisuTrace.getRecent(200));
  const crit = recs.filter(r => r.operation === 'SI_V14_CRITIQUE');
  const rule = recs.filter(r => r.operation === 'SI_V14_RULE_AUDIT');
  assert.ok(crit.length >= 1, 'SI_V14_CRITIQUE 기록이 없다: ' + JSON.stringify(recs.map(r => r.operation).slice(-10)));
  assert.ok(rule.length >= 1, 'SI_V14_RULE_AUDIT 기록이 없다: ' + JSON.stringify(recs.map(r => r.operation).slice(-10)));
  assert.equal(crit[crit.length - 1].status, 'OK');
  assert.match(String(crit[crit.length - 1].rationale), /confidence=\d+/);
  assert.match(String(rule[rule.length - 1].rationale), /conflicts=1/);
  assert.ok(recs.some(r => r.operation === 'SUPER_INTELLIGENCE'), '기존 SUPER_INTELLIGENCE Trace 가 사라졌다');
  /* selfAudit 37/37 유지(ON 상태에서도) */
  const au = plain(on.w.jisuQuotaShield.selfAudit());
  assert.equal(au.total, 37);
  assert.equal(au.failed, 0, JSON.stringify(au.checks.filter(c => !c.ok)));
  noOutside(on.w);
  quietWindow.stop(on.w);
});

/* ─────────────── ⑧ 보존 파일 diff 0 ─────────────── */
test('⑧ 보존 파일 SHA256 불변(diff 0) — auth.js·signup.html·admin.html·lib/jisu-auth.js·database.rules.json·jisu-schedule.yml', () => {
  const expected = {
    'JISU/auth.js': '11c7640be19cab3c42a8b7449df505a097364561b1e81561f33da34b32636603',
    'JISU/signup.html': '554e24e4e9459e8fed74f2ed15de8a4a273fdb4124eb9f55c046aac485123237',
    'JISU/admin.html': 'e5e8e56b238dae8b8d879fd92cea9c1d11f8e1a56783ce8f55188bb507e379b4',
    'lib/jisu-auth.js': 'ba46992625b5b5eac79c2bff849d3fb07ac1c77b74d623024c2b6c7c0751c9cb',
    'database.rules.json': 'bf2a1d2dd12c0473e727d6db25fcae1791103d8cc1f1d26ba849cf89db74eaef',
    '.github/workflows/jisu-schedule.yml': '78d1e1f4a74ed1bd8aaa1f01cecc77283cf5ad6469805a833a0af5e0d399b7c2'
  };
  for (const [rel, sha] of Object.entries(expected)) {
    const fp = path.join(ROOT, rel);
    assert.ok(fs.existsSync(fp), '보존 파일이 없다: ' + rel);
    const got = crypto.createHash('sha256').update(fs.readFileSync(fp)).digest('hex');
    assert.equal(got, sha, '보존 파일이 바뀌었다: ' + rel);
  }
});
