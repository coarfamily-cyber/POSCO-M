// 실행: node --test tests/si-v3-patch-20261215.test.js   (node 20 / --test-force-exit 권장)
// 2026-12-15 수뽕 님 첨부 `Posco M Jisu 초지능 자가검증 업데이트 패치 20261215` (v3) 를
// 기준 커밋 369aecf(빌드 202612142200 → 이번 배포 202612151025)에 그대로 통합한 뒤의 검증.
//   ① 소스 사양 — Patch 1/1-B/2/3/3-B/4/4-B/4-C/5/6/6-B 11개 앵커 + 엔진 태그 + 보존 규칙(2버튼·인증·창고3D)
//   ② 초지능 v3 — whatIfMatrix 3단계 마감 시나리오 + 만성 병목 가중치(chronicBoost)
//   ③ 비서실장 자가검증 — 스냅샷 이월 건수 환각 교차검증(실제 0건 vs '이월 5건')
//   ④ 일괄처리 자가검증 — 다일(多日) 반복 작업 누락 복구(날짜 비교)
//   ⑤ 자유대화 자가검증 — 잘못된 구역키(t.zone)일 때 발언 본문(t.text)으로 구역 추론
//   ⑥ 일괄처리 AI — 404 데드 모델 제거·404 24시간 쿨다운(mark404)·성공 모델 기억(markSuccess)
//   ⑦ 비서실장 폴백 — API 한도·오프라인에서도 심층 질문은 자체 추론 코어 답변 + 자가검증
//   ⑧ 구역 자유대화 — 소장 개입·정기 순찰 자가검증 통합 + Gemini 2.5 thought 파트 제외·404/성공 학습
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

const SEED_CMD = [
  { id: 'w1', target: 'inbound', kind: 'instruction', text: '입고 HH 36 TON', at: '12. 15. 08:00', day: KST, urgent: true },
  { id: 'w2', target: 'inbound', kind: 'instruction', text: '입고 사각박스 576 EA', at: '12. 15. 08:10', day: KST },
  { id: 'w3', target: 'production-a', kind: 'instruction', text: 'A라인 생산 4 LOT', at: '12. 15. 08:20', day: KST },
  { id: 'w4', target: 'packaging', kind: 'instruction', text: '똥백 2 LOT', at: '12. 15. 08:30', day: KST },
  { id: 'w5', target: 'outbound', kind: 'instruction', text: '출고 L1 18 TON', at: '12. 15. 08:40', day: KST },
  { id: 'w6', target: 'outbound', kind: 'instruction', text: '출고 L5 10 TON', at: '12. 15. 08:50', day: KST, completed: true }
];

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
/* net: (url, init) => Promise<Response 모양>. 없으면 전부 429(무료 한도 소진) 로 답한다. */
async function load(extra, net) {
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
        w.__netCalls.push(s + ' ' + String((init && init.body) || '').slice(0, 80));
        if (typeof net === 'function') return net(s, init || {});
        return Promise.resolve({ ok: false, status: 429, json: () => Promise.resolve({ error: { message: 'quota exceeded' } }) });
      };
      w.XMLHttpRequest = class { open() { } send() { } setRequestHeader() { } addEventListener() { } };
      w.__JISU_DEBATE_PACE = { type: 4, gap: 200 };
      w.__JISU_DEBATE_IGNORE_HOURS = true;
      w.localStorage.setItem('jisu-admin-session-v1', JSON.stringify({ role: 'admin', id: '7777', sid: 'si-v3', device: 'desktop', at: Date.now() }));
      w.localStorage.setItem('jisu-commands-v1', JSON.stringify(SEED_CMD));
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
  await sleep(500);
});

let P0 = null;
async function page() { if (!P0) P0 = await load(); return P0; }

/* Gemini generateContent 요청에서 모델명을 뽑는다 */
const modelOf = u => (String(u).match(/\/models\/([^:]+):generateContent/) || [])[1] || '';
const gemOk = (text) => Promise.resolve({ ok: true, status: 200, json: () => Promise.resolve({ candidates: [{ content: { parts: [{ text }] } }] }) });
const gemStatus = (status, message) => Promise.resolve({ ok: false, status, json: () => Promise.resolve({ error: { message: message || ('HTTP ' + status) } }) });
const quotaLock = () => Promise.resolve({ ok: false, status: 429, json: () => Promise.resolve({ error: { message: 'quota exceeded' } }) });

/* ─────────────── ① 소스 사양 ─────────────── */
test('① v3 패치 11개 앵커·엔진 태그가 반영되고 보존 규칙(2버튼·인증·창고3D)이 그대로다', () => {
  const must = [
    [/const baseModels=\['gemini-2\.5-flash','gemini-2\.5-flash-lite'\];/, 'Patch 1 404 데드 모델 제거 모델 풀(2026-12-18 1905 패치로 2.0-flash 도 제거)'],
    [/isNotFoundErr\(r\.status,lastErr\)\)\{ failType='notfound'; shield\.mark404\(md\); continue; \}/, 'Patch 1-B 404 쿨다운(mark404)'],
    [/if\(shield&&typeof shield\.markSuccess==='function'\) shield\.markSuccess\(md\);/, 'Patch 1-B 성공 모델 학습(markSuccess)'],
    [/2026-12-24 자가검증 v10 — 스냅샷 이월·잔여·완료 총건수 양방향\(과대\+0건 축소\) 환각 교차검증/, 'Patch 2 이월 환각 교차검증 블록'],
    [/스냅샷 이월 건수\(' \+ actualCarry \+ '건\)와 응답 이월/, 'Patch 2 이월 불일치 경고'],
    [/누락 복구\(Recall Audit v3\)/, 'Patch 3 날짜 인지 누락 복구'],
    [/var sameDay = \(!baseIt\.date \|\| !o\.date\) \? true : \(o\.date === baseIt\.date\);/, 'Patch 3 날짜 일치 비교'],
    [/\(\(detectZone\(t\.zone\) \|\| detectZone\(t\.text\) \|\| \{\}\)\.key \|\| 'outbound'\)/, 'Patch 3-B zone→text 순 추론'],
    [/var chronicBoost = 0;/, 'Patch 4 만성 병목 가중치'],
    [/var chTarget = zMap\[learned\.chronicTop\.key\];/, 'Patch 4 chronicTop 대조'],
    [/var whatIfMatrix = \{/, 'Patch 4 What-If 매트릭스'],
    [/assist2: \{\s*\n\s*label: reallocation && reallocation\.from\.length > 1/, 'Patch 4 assist2 2구역 집중지원'],
    [/chronicBoost: chronicBoost,\s*\n\s*whatIfMatrix: whatIfMatrix,/, 'Patch 4-B 반환 객체 노출'],
    [/engineVersion: '2026\.12\.27-si-v13'/, 'Patch 4-C 엔진 버전 태그'],
    [/v3Features: \['date-aware-batch-recall'/, 'Patch 4-C v3 기능 목록'],
    [/classifyDeepIntent\(text\)[\s\S]{0,400}?Number\(deepCls\.score \|\| 0\) >= 4/, 'Patch 5 심층 의도 직결 라우팅'],
    [/verifyAndRepairDebate\(interjectOut, state, triggerType, ZONE_PERSONA, longOverdueZones\(state\), 'super-intel-v13'\)/, 'Patch 6 소장 개입 자가검증'],
    [/verifyAndRepairDebate\(patrolOut, state, triggerType, ZONE_PERSONA, longOverdueZones\(state\), 'super-intel-v13'\)/, 'Patch 6 정기 순찰 자가검증'],
    [/if\(resp\.status === 404\)\{ if\(shield && typeof shield\.mark404 === 'function'\) shield\.mark404\(md\); continue; \}/, 'Patch 6-B 404 모델 학습'],
    [/rawParts\.filter\(function\(p\)\{ return p && !p\.thought; \}\)/ , 'Patch 6-B thought 파트 제외']
  ];
  must.forEach(([re, name]) => assert.ok(re.test(html), name + ' 가 없다'));
  /* 보존 규칙 */
  assert.match(html, /JISU_AUTH_GATE/, '로그인 게이트 참조가 사라졌다');
  const row = html.slice(html.indexOf('id="cbCallRow"'), html.indexOf('<button type="button" class="cb-close"'));
  assert.equal((row.match(/🔊/g) || []).length, 1, '🔊 버튼이 1개가 아니다');
  assert.equal((row.match(/id="cbCallSpk"/g) || []).length, 1, '스피커 버튼이 없다');
  assert.equal((row.match(/id="cbCallStart"/g) || []).length, 1, '통화 버튼이 없다');
  assert.equal((row.match(/class="cb-live-btn/g) || []).length, 2, '통화 줄 버튼은 2개여야 한다');
  assert.ok(html.indexOf('warehouse-3d.html') > -1, '창고 3D 기능(280e072) 참조가 사라졌다');
  assert.equal(/2026\.12\.14-si-v2/.test(html), false, '옛 엔진 태그(si-v2)가 남아 있다');
  /* 무료 한도 가드 경로가 그대로다 — 유료 API 없음 */
  assert.equal(/generativelanguage\.googleapis\.com/.test(html), true);
});

/* ─────────────── ② What-If 3단계 · chronicBoost ─────────────── */
test('② 초지능 v3 — What-If 3단계 매트릭스와 만성 병목 가중치가 계산된다', async () => {
  const { w, errors } = await page();
  assert.deepEqual(errors, [], errors.join(' | '));
  const sh = w.jisuQuotaShield;
  const snap = w.buildChiefContextSnapshot();
  const si = plain(sh.diagnose(snap));

  /* What-If 3단계: keep(현상유지) / assist1(1구역 지원) / assist2(2구역 집중지원) */
  const wi = si.whatIfMatrix;
  assert.ok(wi && wi.keep && wi.assist1 && wi.assist2, 'What-If 3단계가 없다: ' + JSON.stringify(wi));
  assert.ok(wi.keep.label && wi.assist1.label && wi.assist2.label, '시나리오 이름이 비었다');
  assert.equal(wi.keep.prob, si.deadlineProb, '현상유지 확률이 마감 예측과 다르다');
  assert.equal(wi.keep.deltaPct, 0);
  const baseGain = (si.reallocation && Number(si.reallocation.gainPct)) ? Number(si.reallocation.gainPct) : (si.top3.length ? 8 : 0);
  assert.equal(wi.assist1.deltaPct, baseGain, 'assist1 상승폭 계산이 다르다');
  assert.equal(wi.assist1.prob, Math.min(99, si.deadlineProb + baseGain));
  assert.equal(wi.assist2.deltaPct, Math.round(baseGain * 1.45), 'assist2 는 1.45배 집중지원');
  assert.equal(wi.assist2.prob, Math.min(99, si.deadlineProb + Math.round(baseGain * 1.45)));
  assert.ok(wi.keep.prob <= wi.assist1.prob && wi.assist1.prob <= wi.assist2.prob, '지원이 늘수록 확률이 떨어졌다');
  assert.ok(wi.assist1.prob <= 99 && wi.assist2.prob <= 99);
  /* 학습 기록이 없으면 가중치는 0 */
  assert.equal(si.chronicBoost, 0, '기록이 없는데 만성 가중치가 붙었다: ' + si.chronicBoost);

  /* 만성 병목이 같은 구역에서 4회 관측 → 다음 진단에서 가중(v3). 기록 1건이 더 쌓여 5회 기준 */
  const topKey = (si.top3[0] || {}).key;
  assert.ok(topKey, '병목 구역이 없다');
  const p2 = await load({ 'jisu-si-memory-v1': JSON.stringify([
    { slot: '2026-12-14T09', pct: 40, rem: 6, top: topKey },
    { slot: '2026-12-14T10', pct: 42, rem: 6, top: topKey },
    { slot: '2026-12-14T11', pct: 45, rem: 5, top: topKey },
    { slot: '2026-12-14T12', pct: 48, rem: 5, top: topKey }
  ]) });
  const sh2 = p2.w.jisuQuotaShield;
  const snap2 = p2.w.buildChiefContextSnapshot();
  const si2 = plain(sh2.diagnose(snap2));
  assert.ok(si2.top3.length && si2.top3[0].key === topKey, '병목 1위가 바뀌었다: ' + JSON.stringify(si2.top3.map(m => m.key)));
  assert.ok(si2.chronicBoost > 0, '만성 병목 가중치가 붙지 않았다: ' + si2.chronicBoost);
  const learned = plain(sh2.status()).superIntelMemory;
  assert.deepEqual(learned.chronicTop, { key: topKey, count: 5 }, 'chronicTop 노출이 다르다: ' + JSON.stringify(learned.chronicTop));
  assert.equal(si2.chronicBoost, Math.min(2.5, Number((learned.chronicTop.count * 0.4).toFixed(1))), '가중치 계산식이 다르다');
  /* 같은 스냅샷에서 위험도가 가중치만큼 올라간다 */
  const before = (si.top3.find(m => m.key === topKey) || { totalRisk: 0 }).totalRisk;
  const after = si2.top3[0].totalRisk;
  assert.equal(Math.round((after - before) * 10) / 10, si2.chronicBoost, '위험도 가중이 반영되지 않았다: ' + before + ' -> ' + after);
  quietWindow.stop(p2.w);
});

/* ─────────────── ③ 비서실장 이월 건수 환각 교차검증 ─────────────── */
test('③ 비서실장 자가검증 — 응답의 이월 건수가 스냅샷과 어긋나면 경고·감점한다', async () => {
  const { w } = await page();
  const sh = w.jisuQuotaShield;
  const snap = w.buildChiefContextSnapshot();
  const actual = Number(plain(sh.snapshotView(snap)).totals.carried || 0);
  const falseClaim = actual + 5;
  const call = reply => plain(sh.verifyAndRepairChief({ reply, actions: [], followups: [] }, '지금 상황 알려줘', snap, 'gemini', { strict: false }));

  const bad = call('네, 확인했습니다. 이월 작업 ' + falseClaim + '건이 남아 있어 우선 처리하겠습니다.');
  assert.ok(bad._verification.warnings.some(x => /스냅샷 이월 건수\(/.test(x)),
    '이월 건수 환각 경고가 없다(실제 ' + actual + ' vs 주장 ' + falseClaim + '): ' + JSON.stringify(bad._verification.warnings));
  assert.match(bad._verification.warnings.join(' '), new RegExp('스냅샷 이월 건수\\(' + actual + '건\\)와 응답 이월\\(' + falseClaim + '건\\)'));

  /* 맞는 건수는 건드리지 않는다 */
  const ok = call('이월 작업 ' + actual + '건입니다. 마감까지 처리하겠습니다.');
  assert.equal(ok._verification.warnings.some(x => /이월 건수/.test(x)), false, '맞는 건수에 경고가 붙었다: ' + JSON.stringify(ok._verification.warnings));

  /* 3건 미만 차이는 경고하지 않는다(표현 여유) — 실제가 0 이면 1·2건도 환각으로 본다 */
  const near = plain(sh.verifyAndRepairChief({ reply: '이월 ' + (actual + 2) + '건 정도 있습니다.', actions: [] }, '상황', snap, 'gemini', { strict: false }));
  const nearWarn = near._verification.warnings.some(x => /이월 건수/.test(x));
  assert.equal(nearWarn, actual === 0, '실제 0건일 때만 1~2건도 환각이다: actual=' + actual + ' warn=' + nearWarn);
});

/* ─────────────── ④ 다일 반복 작업 누락 복구 ─────────────── */
test('④ 일괄처리 자가검증 — 같은 작업이 다른 날짜에 또 있으면 2일차를 복구한다', async () => {
  const { w } = await page();
  const sh = w.jisuQuotaShield;
  const raw = '12월 15일 출고 33 TON\n12월 16일 출고 33 TON\n12월 17일 출고 33 TON';
  const aiOnly1 = [{ date: '2026-12-15', kind: 'work', target: 'outbound', text: '출고 33 TON' }];
  const out = plain(sh.verifyAndRepairBatch(aiOnly1, raw, 'gemini'));
  const days = out.items.map(i => i.date).sort();
  assert.deepEqual(days, ['2026-12-15', '2026-12-16', '2026-12-17'], '다일 반복 작업이 복구되지 않았다: ' + JSON.stringify(out.items));
  assert.ok(out.verification.recoveredMissing >= 2, '누락 복구 건수: ' + out.verification.recoveredMissing);

  /* 같은 날짜·같은 작업이 이미 있으면 중복으로 보지 않는다(복구 0) */
  const all3 = ['2026-12-15', '2026-12-16', '2026-12-17'].map(d => ({ date: d, kind: 'work', target: 'outbound', text: '출고 33 TON' }));
  const same = plain(sh.verifyAndRepairBatch(all3, raw, 'gemini'));
  assert.equal(same.verification.recoveredMissing, 0, '이미 다 있는데 복구했다: ' + same.verification.recoveredMissing);
  assert.equal(same.items.length, 3);
});

/* ─────────────── ⑤ t.zone 오류 시 t.text 추론 ─────────────── */
test('⑤ 자유대화 자가검증 — 잘못된 구역키는 발언 본문으로 다시 찾는다', async () => {
  const { w } = await page();
  const sh = w.jisuQuotaShield;
  const d = w.__jisuZoneDebate;
  const state = d.collectZoneState();
  const out = plain(sh.verifyAndRepairDebate({
    turns: [
      { zone: 'outbound', text: '출고 L1 상차 지금 시작합니다.' },
      { zone: '???', text: '포장 2동 똥백 라벨 부착 마무리하고 넘길게.' },
      { zone: 'production', text: 'A라인 생산 4 LOT 계속 돕니다.' },
      { zone: 'environment', text: '환경 구역 오후 점검 다녀왔습니다.' }
    ],
    verdict: { headline: '출고와 포장 순서를 다시 잡아 마감을 맞추겠습니다.', actions: ['1순위: 출고', '2순위: 포장'], primaryZone: 'outbound' }
  }, state, 'warning', { outbound: { type: '주도형' } }, [], 'gemini'));
  const zones = out.turns.map(t => t.zone);
  assert.deepEqual(zones, ['outbound', 'packaging', 'production', 'environment'], '구역키 교정이 틀렸다: ' + JSON.stringify(zones));
  assert.ok(out._verification.repairs.some(r => /발언 구역키 교정\(packaging\)/.test(r)), '교정 기록이 없다: ' + JSON.stringify(out._verification.repairs));
});

/* ─────────────── ⑥ 일괄처리 404 데드 모델·성공 학습 ─────────────── */
test('⑥ 일괄처리 AI — 404 모델은 24시간 쿨다운, 성공 모델은 다음 호출 1순위', async () => {
  const calls = [];
  const gate = { batchOnly: false, first404: '' };
  const net = (u, init) => {
    if (!/generateContent/.test(u)) return quotaLock();
    const md = modelOf(u);
    const body = (() => { try { return JSON.parse(String(init.body || '{}')); } catch (_) { return {}; } })();
    if (!(body.generationConfig && body.generationConfig.responseMimeType === 'application/json')) return quotaLock();
    calls.push(md);
    /* 일괄처리는 첫 모델에서 404(없는 모델), 다음 모델에서 성공 */
    if (gate.batchOnly && !gate.first404) { gate.first404 = md; return gemStatus(404, 'models/' + md + ' is not found for API version v1beta'); }
    return gemOk('[{"date":"' + KST + '","kind":"work","target":"outbound","text":"출고 L1 18 TON"}]');
  };
  const { w } = await load({ 'jisu-gemini-key': 'TEST_KEY', 'jisu-chief-gemini-key': 'TEST_KEY' }, net);
  const biz = w.document.getElementById('czBatchText');
  biz.value = '오늘 출고 L1 18 TON 나갑니다';
  calls.length = 0; gate.batchOnly = true;   /* 일괄처리 호출만 따로 센다(로드 중 다른 자동 호출 제외) */
  const res = await w.jisuAiBatchAnalyze();
  gate.batchOnly = false;
  assert.ok(res && Array.isArray(res.items) && res.items.length >= 1, '분석 결과가 비었다: ' + JSON.stringify(res));
  assert.ok(gate.first404, '일괄처리가 AI 를 부르지 않았다: ' + calls.join(','));
  assert.ok(calls.length >= 2, '404 뒤 다음 모델로 넘어가지 않았다: ' + calls.join(','));
  assert.equal(calls[1] !== calls[0], true, '같은 모델을 두 번 불렀다');
  /* 없어진 모델(gemini-3.5-flash·gemini-3.1-flash)은 후보에 없다 */
  calls.forEach(m => assert.equal(/^gemini-(3\.5|3\.1)-flash/.test(m), false, '없는 모델을 불렀다: ' + m));
  /* 404 → 24시간 쿨다운 */
  const cd = JSON.parse(w.localStorage.getItem('jisu-quota-cd-v1') || '{}');
  assert.ok(cd[gate.first404] > Date.now() + 23 * 3600 * 1000, '404 쿨다운이 24시간이 아니다: ' + gate.first404 + ' ' + JSON.stringify(new Date(cd[gate.first404] || 0).toISOString()));
  /* 성공 모델 기억 → 다음 호출 1순위 */
  assert.equal(w.localStorage.getItem('jisu-ai-last-ok-model-v1'), calls[1], '성공 모델이 기억되지 않았다');
  const picked = w.jisuQuotaShield.pickModels(['gemini-2.0-flash', calls[1]]);
  assert.equal(picked[0], calls[1], '성공 모델이 1순위로 올라오지 않았다: ' + picked.join(','));
  /* 쿨다운 중인 404 모델은 후보에서 빠진다 */
  assert.equal(picked.indexOf(gate.first404), -1, '404 모델이 다시 후보에 들었다');
});

/* ─────────────── ⑦ 비서실장 폴백 — 심층 질문 직결 라우팅 ─────────────── */
test('⑦ API 한도·오프라인 폴백에서도 심층 질문은 자체 추론 코어가 답하고 자가검증을 거친다', async () => {
  const { w, errors } = await load({ 'jisu-chief-gemini-key': 'TEST_KEY' }, () => quotaLock());
  assert.deepEqual(errors, [], errors.join(' | '));
  const sh = w.jisuQuotaShield;
  const q = '출고 왜 밀리는지 원인 알려줘';
  const cls = plain(sh.classifyDeepIntent(q));
  assert.ok(cls.intent !== 'general' && cls.score >= 4, '심층 의도 점수가 기준(>=4)에 못 미친다: ' + JSON.stringify(cls));
  const deep = String(sh.deepChiefReply(q, w.buildChiefContextSnapshot()).reply || '');
  assert.ok(deep.length > 20, '심층 코어 답변이 없다');
  assert.equal(await w.jisuChief.ask(q), true, '폴백 답변에 실패했다');
  await sleep(400);
  const txt = String(w.document.getElementById('cbMsgs').textContent || '').replace(/\s+/g, ' ');
  const head = deep.replace(/\s+/g, ' ').slice(0, 24);
  assert.ok(txt.indexOf(head) > -1, '심층 코어 답변이 화면에 없다: 화면=' + txt.slice(-160) + ' / 기대=' + head);
  const logs = plain(sh.auditLog()).filter(l => l.channel === 'chief');
  assert.ok(logs.length >= 1 && logs[logs.length - 1].engine === 'super-intel-v13', '폴백 답변 엔진 표시: ' + JSON.stringify(logs.slice(-1)));

  /* 얕은 질문(의도 점수 4 미만)은 심층 코어로 보내지 않는다 */
  const shallow = plain(sh.classifyDeepIntent('일정표 보여줘'));
  assert.ok(!(shallow.intent !== 'general' && shallow.score >= 4), '얕은 질문이 심층 기준을 넘었다: ' + JSON.stringify(shallow));
});

/* ─────────────── ⑧ 개입·순찰 자가검증 + thought 파트 필터 ─────────────── */
test('⑧ 소장 개입·정기 순찰 대화도 자가검증을 거치고, thought 파트는 JSON 파싱에서 뺀다', async () => {
  const calls = [];
  const json = JSON.stringify({
    turns: [
      { zone: 'outbound', text: '출고 L1 상차부터 바로 들어가겠습니다.' },
      { zone: 'packaging', text: '포장 2동 똥백 먼저 정리하고 넘길게요.' },
      { zone: 'inbound', text: '입고 HH 하차는 10분 뒤 붙습니다.' },
      { zone: 'outbound', text: '좋아, 그 순서로 가자.' }
    ],
    verdict: { headline: '출고·포장 순서를 다시 잡아 18시 마감을 맞추겠습니다.', primaryZone: 'outbound', actions: ['1순위: 출고 상차', '2순위: 포장 똥백', '3순위: 입고 하차 순서 조정'] }
  });
  const net = (u, init) => {
    if (!/generateContent/.test(u)) return quotaLock();
    const md = modelOf(u);
    const body = (() => { try { return JSON.parse(String(init.body || '{}')); } catch (_) { return {}; } })();
    if (!(body.generationConfig && body.generationConfig.responseMimeType === 'application/json')) return quotaLock();
    calls.push(md);
    if (md === 'gemini-2.5-flash-lite') return gemStatus(404, 'not found for API version v1beta');
    /* Gemini 2.5 사고 파트(thought)가 먼저 오고 본문 JSON 이 뒤에 온다 */
    return Promise.resolve({ ok: true, status: 200, json: () => Promise.resolve({ candidates: [{ content: { parts: [{ thought: true, text: '생각 중... {"turns":[]}' }, { text: json }] } }] }) });
  };
  const { w } = await load({ 'jisu-gemini-key': 'TEST_KEY', 'jisu-chief-gemini-key': 'TEST_KEY' }, net);
  const d = w.__jisuZoneDebate;
  const state = d.collectZoneState();

  /* (1) 소장 개입·정기 순찰 로컬 폴백도 자가검증 결과(_verification)를 달고 나온다 */
  ['interject', 'patrol'].forEach(tp => {
    const out = plain(d.buildLocalFallback(state, tp));
    assert.ok(out && Array.isArray(out.turns) && out.turns.length >= 3, tp + ' 대화 턴이 부족하다');
    assert.ok(out._verification && typeof out._verification.score === 'number', tp + ' 자가검증이 붙지 않았다: ' + JSON.stringify(out._verification));
    assert.equal(out._verification.engine || 'local', 'local');
  });
  const engines = plain(w.jisuQuotaShield.auditLog()).filter(l => l.channel === 'debate').map(l => l.engine);
  assert.ok(engines.indexOf('super-intel-v13') > -1, '개입·순찰 감사 로그에 v13 엔진 표시가 없다: ' + JSON.stringify(engines));

  /* (2) thought 파트를 빼고 JSON 만 읽는다 + 404 모델은 쿨다운 */
  const res = plain(await d.requestDebateOnce(state, 'warning'));
  assert.ok(res && Array.isArray(res.turns) && res.turns.length >= 4, '토론 턴이 AI JSON 이 아니다: ' + JSON.stringify(res && res.turns));
  assert.equal(res.turns[0].text.indexOf('출고 L1 상차'), 0, 'AI 본문이 반영되지 않았다: ' + res.turns[0].text);
  assert.ok(!/생각 중/.test(JSON.stringify(res)), 'thought 파트가 본문에 섞였다');
  assert.equal(calls[0], 'gemini-2.5-flash-lite', '토론 1순위 모델이 다르다: ' + calls.join(','));
  assert.ok(calls.length >= 2, '404 뒤 다음 모델로 넘어가지 않았다');
  const cd = JSON.parse(w.localStorage.getItem('jisu-quota-cd-v1') || '{}');
  assert.ok(cd['gemini-2.5-flash-lite'] > Date.now() + 23 * 3600 * 1000, '토론 404 쿨다운이 24시간이 아니다');
  assert.equal(w.localStorage.getItem('jisu-ai-last-ok-model-v1'), calls[1], '토론 성공 모델이 기억되지 않았다');
  /* 외부로 나간 요청은 Gemini·세션뿐 — 운영 DB·푸시·ntfy 없음 */
  const bad = w.__netCalls.filter(u => /firebaseio|ntfy|api\/push/.test(u));
  assert.equal(bad.length, 0, '운영 DB·푸시로 나갔다: ' + JSON.stringify(bad.slice(0, 2)));
});
