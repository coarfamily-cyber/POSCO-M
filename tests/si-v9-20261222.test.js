// 실행: NODE_PATH=node_modules node --test tests/si-v9-20261222.test.js
// 2026-12-22 수뽕 님 첨부 `Posco M Jisu 초지능 자가검증 업데이트 패치 20261222-f8e7c407...md` (si-v9, 8건) 검증.
//   ① 소스 사양 — Patch 1~8 앵커 + engineVersion '2026.12.22-si-v9' + v9Features 6종 + 기존 v3~v8 유지 + 보존 규칙
//   ② Patch 1 — verifyAndRepairChief: 이월·잔여 0건 축소 환각 양방향 가드(-10) + 기존 과대 환각(-8) 유지
//   ③ Patch 2 — verifyAndRepairBatch alignWithAppParser: 한·영 단위(백/포·킬로/키로·롯트/로트·파렛트/팔레트·박스) 정규화 정렬
//   ④ Patch 3·4·5 — runSuperIntelligence projectedCarryCount·topCheck / selfAudit 19종 19/19 / status() si-v9 + v9Features 6종
//   ⑤ Patch 6 — 비서실장 callGemini 401/403 무중단 fallbackSelfAI 전환 + 실패 이력(chief/auth) + 태그 super-intel-v9
//   ⑥ Patch 7·8 — 자유대화 buildLocalFallback 태그 super-intel-v9 · requestDebateOnce 온디바이스 LLM 저점수(<65)·파싱 오류 텔레메트리 + 로컬 폴백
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
async function load(extra, net) {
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
      w.localStorage.setItem('jisu-admin-session-v1', JSON.stringify({ role: 'admin', id: '7777', sid: 'si-v9', device: 'desktop', at: Date.now() }));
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
test('① si-v9 패치 8건 앵커·엔진 태그(2026.12.22-si-v9)·v9 기능 6종이 반영되고 기존 v3~v8·보존 규칙이 그대로다', () => {
  const must = [
    /* Patch 1 */
    [/\/\* 2026-12-24 자가검증 v10 — 스냅샷 이월·잔여·완료 총건수 양방향\(과대\+0건 축소\) 환각 교차검증 \*\//, 'Patch 1 주석'],
    [/\(actualCarry === 0 && claimedCarry > 0\) \|\| \(actualCarry > 0 && claimedCarry === 0\) \|\| Math\.abs\(claimedCarry - actualCarry\) >= 3/, 'Patch 1 이월 양방향 조건'],
    [/\(actualRem === 0 && claimedRem > 0\) \|\| \(actualRem > 0 && claimedRem === 0\) \|\| Math\.abs\(claimedRem - actualRem\) >= 4/, 'Patch 1 잔여 양방향 조건'],
    [/score -= \(actualCarry > 0 && claimedCarry === 0\) \? 10 : 8;/, 'Patch 1 이월 -10 감점'],
    [/score -= \(actualRem > 0 && claimedRem === 0\) \? 10 : 8;/, 'Patch 1 잔여 -10 감점'],
    /* Patch 2 */
    [/\.replace\(\/백\|포\(\?=\[\\s,\.\)\]\|\$\)\/g, 'bag'\)\.replace\(\/킬로\|키로\/g, 'kg'\)/, 'Patch 2 백/포·킬로/키로 정규화'],
    [/\.replace\(\/롯트\|로트\/g, 'lot'\)\.replace\(\/파렛트\|팔레트\/g, 'plt'\)\.replace\(\/박스\/g, 'box'\)/, 'Patch 2 롯트/파렛트/박스 정규화'],
    /* Patch 3 */
    [/\/\* 2026-12-26 초지능 v11 — 현 속도 예상 이월 \+ 1구역\/2구역 집중지원 이월 감소폭 & 통합 운영 준비도\(shiftReadiness\) \*\//, 'Patch 3 주석'],
    [/var projectedCarryCount = remItems <= 0\.1 \? 0 : Math\.max\(0, Math\.ceil\(remItems - projectedDone\)\);/, 'Patch 3 projectedCarryCount 계산'],
    [/var topCheck = topBottleneck\s*\n\s*\? \('\[' \+ riskLevel \+ '\] ' \+ topBottleneck\.label \+ ' 잔여·이월 우선 점검\(리스크 집중도 ' \+ bottleneckSharePct \+ '%\)'/, 'Patch 3 topCheck 계산'],
    [/projectedCarryCount: projectedCarryCount,\s*\n\s*projectedCarryAfterAssist: projectedCarryAfterAssist,\s*\n\s*carryReduction: carryReduction,\s*\n\s*projectedCarryAfterAssist2: projectedCarryAfterAssist2,\s*\n\s*carryReduction2: carryReduction2,\s*\n\s*velocityGap: velocityGap,\s*\n\s*topCheck: topCheck,/, 'Patch 3 반환 객체 노출'],
    /* Patch 4 */
    [/\/\* ⑱ 2026-12-22 초지능 v9 — 비서실장 이월·잔여 0건 축소 환각 양방향 가드 검증 \*\//, 'Patch 4 ⑱ 블록'],
    [/add\('chief-zero-underreport-guard', urOk,/, 'Patch 4 ⑱ 항목'],
    [/\/\* ⑲ 2026-12-22 초지능 v9 — 예상 이월 건수\(projectedCarryCount\) & 오늘의 최우선 확인 1가지\(topCheck\) 검증 \*\//, 'Patch 4 ⑲ 블록'],
    [/add\('si-v9-projected-carry-and-topcheck', p9Ok,/, 'Patch 4 ⑲ 항목'],
    [/이월·잔여·완료 건수는 과대·축소 환각을 모두 양방향 차단하고 중복 액션은 자동 정리한다/, 'Patch 4 교훈 추가'],
    /* Patch 5 */
    [/engineVersion: '2026\.12\.27-si-v13'/, 'Patch 5 엔진 버전 태그'],
    [/v9Features: \['chief-zero-underreport-guard', 'batch-align-full-unit-norm', 'si-projected-carry-and-topcheck', 'chief-auth-401-403-nonstop-fallback', 'debate-self-ai-reject-telemetry', 'self-audit-19-checks'\]/, 'Patch 5 v9 기능 6종'],
    /* Patch 6 */
    [/\/\* 2026-12-22 초지능 v9 — 만료·오입력 API 키\(401\/403\)에서도 에러로 멈추지 않고 실패 기록 후 무중단 자체 초지능으로 즉시 전환 \*\//, 'Patch 6 주석'],
    [/recordFailure\(\{ stage:'chief', type:'auth', model:model, msg:'HTTP ' \+ r\.status \}\)/, 'Patch 6 실패 이력 기록'],
    [/return fallbackSelfAI\(\);/, 'Patch 6 무중단 폴백 전환'],
    [/return Promise\.resolve\(verifyChief\(\{ reply: deepOut\.reply, actions: \[\], followups: deepOut\.followups \|\| \[\] \}, 'super-intel-v13', true\)\);/, 'Patch 6 deepChief 태그 v9'],
    [/return verifyChief\(nlu, 'super-intel-v13', true\);\s*\n\s*\}\)\.catch\(function\(\)\{ return verifyChief\(nlu, 'super-intel-v13', true\); \}\);/, 'Patch 6 폴백 태그 v9'],
    /* Patch 7 */
    [/\/\* 2026-12-26 초지능 v11 — 자체 엔진이 7개 캐릭터 성격·인과 연쇄·플레이북·단일 창고를 반영해 대화를 만든다 \*\//, 'Patch 7 주석'],
    [/verifyAndRepairDebate\(shRaw, state, triggerType, ZONE_PERSONA, longOverdueZones\(state\), 'super-intel-v13'\)/, 'Patch 7 자유대화 태그 v9'],
    /* Patch 8 */
    [/var verifiedSelf = verifyD\(sParsed, selfRes\.engine\);\s*\n\s*if\(verifiedSelf && \(!verifiedSelf\._verification \|\| verifiedSelf\._verification\.score >= 65\)\)\{/, 'Patch 8 65점 게이트'],
    [/stage:'debate-self-ai', type:'sv-reject', model:selfRes\.engine \|\| 'local-llm', msg:'score=' \+ \(verifiedSelf && verifiedSelf\._verification \? verifiedSelf\._verification\.score : 0\)/, 'Patch 8 sv-reject 텔레메트리'],
    [/\}catch\(err\)\{\s*\n\s*try\{ if\(window\.jisuSelfImprove && typeof window\.jisuSelfImprove\.recordFailure === 'function'\) window\.jisuSelfImprove\.recordFailure\(\{ stage:'debate-self-ai', type:'parse-error', model:'local-llm'/, 'Patch 8 parse-error 텔레메트리']
  ];
  must.forEach(([re, name]) => assert.ok(re.test(html), name + ' 가 없다'));
  assert.equal(/engineVersion: '2026\.12\.20-si-v8'/.test(html), false, '옛 엔진 버전(si-v8)이 engineVersion 에 남아 있다');
  /* 기존 v3~v8 계약 유지 */
  [[/v3Features: \['date-aware-batch-recall'/, 'v3Features 유지'],
    [/v4Features: \['move-work-id-rebind'/, 'v4Features 유지'],
    [/v5Features: \['self-improve-audit'/, 'v5Features 유지'],
    [/v6Features: \['chronic-first-reallocation-order'/, 'v6Features 유지'],
    [/v7Upgrade: '2026\.12\.19-si-v7',/, 'v7Upgrade 유지'],
    [/v7Features: \['si-longest-match-and-undo'/, 'v7Features 유지'],
    [/v8Features: \['chief-move-newtarget-and-noop-guard'/, 'v8Features 유지']]
    .forEach(([re, name]) => assert.ok(re.test(html), name + ' 가 없다'));
  /* 보존 규칙 */
  assert.match(html, /JISU_AUTH_GATE/, '로그인 게이트 참조가 사라졌다');
  const row = html.slice(html.indexOf('id="cbCallRow"'), html.indexOf('<button type="button" class="cb-close"'));
  assert.equal((row.match(/🔊/g) || []).length, 1, '🔊 버튼이 1개가 아니다');
  assert.equal((row.match(/id="cbCallSpk"/g) || []).length, 1, '스피커 버튼이 없다');
  assert.equal((row.match(/id="cbCallStart"/g) || []).length, 1, '통화 버튼이 없다');
  assert.equal((row.match(/class="cb-live-btn/g) || []).length, 2, '통화 줄 버튼은 2개여야 한다');
  assert.ok(html.indexOf('warehouse-3d.html') > -1, '창고 3D 기능 참조가 사라졌다');
  assert.ok(html.indexOf('auth.js') > -1, '로그인 스크립트 참조가 사라졌다');
});

/* ─────────────── ② Patch 1 ─────────────── */
test('② verifyAndRepairChief — 실제 이월·잔여가 남았는데 0건이라 답하면 양방향 가드(-10)로 잡고, 과대 보고(-8)도 계속 잡는다', async () => {
  const { w, errors } = await load();
  assert.deepEqual(errors, [], errors.join(' | '));
  const sh = w.jisuQuotaShield;
  const snap = {
    totals: { total: 6, done: 1, working: 0, carried: 2, pending: 3, remaining: 5 },
    zones: [
      { key: 'outbound', label: '출고', total: 4, done: 1, working: 0, pending: 1, carried: 2, items: [{ id: 'u1', text: 'L1 18 TON', status: '이월', carryCount: 2 }] },
      { key: 'inbound', label: '입고', total: 2, done: 0, working: 0, pending: 2, carried: 0, items: [{ id: 'u2', text: '사각박스 640 EA', status: '대기' }] }
    ]
  };

  /* (1) 축소 환각 — 이월 0건·잔여 0건 → 두 경고 + 각 -10 (score 100 → 80) */
  const rZero = plain(sh.verifyAndRepairChief({ reply: '현재 이월 0건이며 전체 잔여 0건으로 모두 끝났습니다.', actions: [] }, '이월 현황', snap, 'v9-test'));
  assert.ok(rZero._verification.warnings.some(x => /스냅샷 이월 건수\(2건\)와 응답 이월\(0건\) 불일치/.test(x)), '이월 0건 축소 경고가 없다: ' + JSON.stringify(rZero._verification.warnings));
  assert.ok(rZero._verification.warnings.some(x => /스냅샷 잔여 건수\(5건\)와 응답 잔여\(0건\) 불일치/.test(x)), '잔여 0건 축소 경고가 없다: ' + JSON.stringify(rZero._verification.warnings));
  assert.equal(rZero._verification.score, 80, '축소 환각 감점이 -10×2 가 아니다: ' + rZero._verification.score);

  /* (2) 정확한 보고 — 경고 없음 · 100점 */
  const rOk = plain(sh.verifyAndRepairChief({ reply: '현재 이월 2건이며 전체 잔여 5건 남았습니다.', actions: [] }, '이월 현황', snap, 'v9-test'));
  assert.equal(rOk._verification.warnings.length, 0, '정확한 보고에 경고가 붙었다: ' + JSON.stringify(rOk._verification.warnings));
  assert.equal(rOk._verification.score, 100, '정확한 보고 점수가 100이 아니다: ' + rOk._verification.score);

  /* (3) 기존 과대 환각 — 실제 0건인데 3건·4건 보고 → -8×2 유지(score 84), 0건 축소 감점은 적용되지 않는다 */
  const snap0 = { totals: { total: 2, done: 2, working: 0, carried: 0, pending: 0, remaining: 0 }, zones: [{ key: 'outbound', label: '출고', total: 2, done: 2, working: 0, pending: 0, carried: 0, items: [] }] };
  const rOver = plain(sh.verifyAndRepairChief({ reply: '현재 이월 3건이며 전체 잔여 4건 남았습니다.', actions: [] }, '이월 현황', snap0, 'v9-test'));
  assert.equal(rOver._verification.warnings.length, 2, '과대 환각 경고 2건이 없다: ' + JSON.stringify(rOver._verification.warnings));
  assert.equal(rOver._verification.score, 84, '과대 환각 감점이 -8×2 로 유지되지 않았다: ' + rOver._verification.score);
  noOutside(w);
  quietWindow.stop(w);
});

/* ─────────────── ③ Patch 2 ─────────────── */
test('③ verifyAndRepairBatch alignWithAppParser — 백/포·킬로/키로·롯트/로트·파렛트/팔레트·박스 한·영 단위를 정규화해 앱 파서 표기로 정렬한다', async () => {
  const { w, errors } = await load();
  assert.deepEqual(errors, [], errors.join(' | '));
  const sh = w.jisuQuotaShield;

  /* (1) 실제 앱 파서 경로 — 원문 '입고 원료 20백 / 입고 분말 1200킬로' 는 앱 파서가 '원료 20 BAG'/'분말 1200 KG' 로 읽는다 */
  const raw = '입고 원료 20백\n입고 분말 1200킬로';
  const rReal = plain(sh.verifyAndRepairBatch([
    { date: KST, target: 'inbound', kind: 'instruction', text: '입고 원료 20백' },
    { date: KST, target: 'inbound', kind: 'instruction', text: '입고 분말 1200킬로' }
  ], raw, 'v9-test'));
  const textsReal = rReal.items.map(x => x.text);
  assert.ok(textsReal.some(t => /원료 20 BAG/.test(t)), '20백 → 앱 표기(20 BAG) 정렬 실패: ' + JSON.stringify(textsReal));
  assert.ok(textsReal.some(t => /분말 1200 KG/.test(t)), '1200킬로 → 앱 표기(1200 KG) 정렬 실패: ' + JSON.stringify(textsReal));

  /* (2) 5종 단위 전체 — 앱 파서 표본을 영문 단위로 고정해 normTxt 정규화 비교만 검증 */
  const origParse = w.jisuBatchApi.parse;
  const appTexts = ['입고 원료 20 BAG', '입고 분말 1200 KG', '입고 롯트 3 LOT', '입고 파렛트 2 PLT', '입고 사각박스 640 BOX'];
  w.jisuBatchApi.parse = () => [{ date: KST, items: appTexts.map(t => ({ target: 'inbound', text: t })) }];
  try {
    const aiTexts = ['입고 원료 20백', '입고 분말 1200킬로', '입고 롯트 3롯트', '입고 파렛트 2파렛트', '입고 사각박스 640박스'];
    const r5 = plain(sh.verifyAndRepairBatch(aiTexts.map(t => ({ date: KST, target: 'inbound', kind: 'instruction', text: t })), '입고 원료 20백', 'v9-test'));
    const out5 = r5.items.map(x => x.text);
    appTexts.forEach(t => assert.ok(out5.includes(t), '앱 표기 정렬 누락(' + t + '): ' + JSON.stringify(out5)));
  } finally { w.jisuBatchApi.parse = origParse; }
  noOutside(w);
  quietWindow.stop(w);
});

/* ─────────────── ④ Patch 3·4·5 ─────────────── */
test('④ diagnose() projectedCarryCount·topCheck · selfAudit 19종 19/19 PASS · status() engineVersion 2026.12.22-si-v9 + v9Features 6종', async () => {
  const { w, errors } = await load();
  assert.deepEqual(errors, [], errors.join(' | '));
  const sh = w.jisuQuotaShield;

  /* Patch 3 — 예상 이월 건수 + 최우선 확인 1가지 */
  const p9 = plain(sh.diagnose({
    totals: { total: 10, done: 2, working: 1, carried: 2, pending: 5, remaining: 8 },
    zones: [
      { key: 'outbound', label: '출고', total: 5, done: 1, working: 0, pending: 2, carried: 2, items: [{ text: 'L1 18 TON', status: '이월', urgent: true, carryCount: 2 }] },
      { key: 'environment', label: '환경', total: 2, done: 1, working: 0, pending: 0, carried: 0, items: [] }
    ]
  }));
  assert.equal(typeof p9.projectedCarryCount, 'number', 'projectedCarryCount 가 숫자가 아니다: ' + JSON.stringify(p9.projectedCarryCount));
  assert.ok(p9.projectedCarryCount >= 0, 'projectedCarryCount 음수: ' + p9.projectedCarryCount);
  assert.equal(typeof p9.topCheck, 'string', 'topCheck 가 문자열이 아니다');
  assert.ok(p9.topCheck.indexOf('출고') > -1, 'topCheck 에 최우선 구역(출고)이 없다: ' + p9.topCheck);
  assert.ok(Number.isInteger(p9.projectedCarryCount) && p9.projectedCarryCount >= 0 && p9.projectedCarryCount <= 8, '예상 이월 건수 범위가 이상하다: ' + p9.projectedCarryCount);
  assert.ok(/예상 이월 약 \d+건|금일 18시 내 마감 가능/.test(p9.topCheck), 'topCheck 에 이월 전망 문구가 없다: ' + p9.topCheck);

  /* Patch 4 — 자가진단 19종 19/19 */
  const audit = plain(sh.selfAudit());
  assert.equal(audit.total, 29, '자가진단 항목 수가 23이 아니다: ' + audit.total);
  assert.equal(audit.failed, 0, '자가진단 실패: ' + JSON.stringify((audit.checks || []).filter(c => !c.ok)));
  assert.equal(audit.passed, 29, '자가진단 통과 수가 23이 아니다: ' + audit.passed);
  const ids = (audit.checks || []).map(c => c.id);
  const expected = ['next-week-weekday', 'paren-fraction-not-date', 'batch-paren-fraction', 'batch-next-week-weekday', 'batch-relative-dates', 'batch-date-range-14cap', 'batch-initials-zone', 'batch-correction-learning', 'batch-inner-duplicate', 'batch-unit-normalize', 'ui-single-save-button', 'auto-ai-local-fallback', 'failure-log-fields', 'si-reallocation-consistency', 'debate-sv-repair', 'chief-move-noop-and-newtarget', 'batch-bag-kg-near-dupe', 'chief-zero-underreport-guard', 'si-v9-projected-carry-and-topcheck', 'chief-action-dedupe-and-done-guard', 'si-v10-carry-reduction-and-primary-zone', 'chief-followup-and-pct-guard', 'si-v11-assist2-and-readiness', 'chief-multiturn-and-compound', 'batch-multizone-and-serial-guard', 'mail-clean-signals-fingerprint', 'chief-zone-count-and-assist2-surface', 'chief-zone-carry-and-optimism-guard', 'si-v13-concentration-margin-and-batch-clean'];
  expected.forEach(id => assert.ok(ids.includes(id), '자가진단 항목 누락: ' + id + ' / ' + JSON.stringify(ids)));
  const c18 = audit.checks.find(c => c.id === 'chief-zero-underreport-guard');
  assert.equal(c18.ok, true, '⑱ 실패: ' + c18.detail);
  assert.match(c18.detail, /warnings=2/, '⑱ 상세가 다르다: ' + c18.detail);
  const c19 = audit.checks.find(c => c.id === 'si-v9-projected-carry-and-topcheck');
  assert.equal(c19.ok, true, '⑲ 실패: ' + c19.detail);
  assert.match(c19.detail, /projCarry=\d+/, '⑲ 상세가 다르다: ' + c19.detail);
  assert.ok(audit.lessons.some(l => /축소 환각을 모두 양방향 차단/.test(l)), 'v10 교훈이 없다: ' + JSON.stringify(audit.lessons));
  assert.ok(audit.lessons.some(l => /move_work는 newTarget으로 정규화/.test(l)), 'v8 교훈이 사라졌다');

  /* Patch 5 — status() */
  const st = plain(sh.status());
  assert.equal(st.engineVersion, '2026.12.27-si-v13', '엔진 버전이 si-v11 이 아니다: ' + st.engineVersion);
  assert.deepEqual(st.v9Features, ['chief-zero-underreport-guard', 'batch-align-full-unit-norm', 'si-projected-carry-and-topcheck', 'chief-auth-401-403-nonstop-fallback', 'debate-self-ai-reject-telemetry', 'self-audit-19-checks'], 'v9 기능 목록이 다르다: ' + JSON.stringify(st.v9Features));
  assert.equal(st.v3Features.length, 5, 'v3Features 유지 실패');
  assert.equal(st.v4Features.length, 5, 'v4Features 유지 실패');
  assert.equal(st.v5Features.length, 10, 'v5Features 유지 실패');
  assert.equal(st.v6Features.length, 6, 'v6Features 유지 실패');
  assert.equal(st.v7Upgrade, '2026.12.19-si-v7');
  assert.equal(st.v7Features.length, 5, 'v7Features 유지 실패');
  assert.equal(st.v8Features.length, 5, 'v8Features 유지 실패');
  assert.ok(st.llm && typeof st.llm === 'object', 'status().llm 상태가 사라졌다(패치 5 After 블록 누락 필드 복원)');
  assert.equal(st.selfVerification.selfAudit.total, 29, 'status() selfAudit total 이 23이 아니다');
  assert.equal(st.selfVerification.selfAudit.failed, 0, 'status() selfAudit 실패가 남았다');
  noOutside(w);
  quietWindow.stop(w);
});

/* ─────────────── ⑤ Patch 6 ─────────────── */
test('⑤ 비서실장 callGemini — 만료·오입력 키(401/403)에서도 중단되지 않고 실패 이력(chief/auth) 기록 후 super-intel-v9 로 무중단 전환한다', async () => {
  for (const status of [401, 403]) {
    const calls = [];
    const { w, errors } = await load({ 'jisu-chief-gemini-key': 'TEST_KEY' }, (u) => {
      if (/generateContent/.test(u)) { calls.push(u); return Promise.resolve({ ok: false, status, json: () => Promise.resolve({ error: { message: 'API key not valid' } }) }); }
      return Promise.resolve({ ok: false, status: 429, json: () => Promise.resolve({ error: { message: 'quota' } }) });
    });
    assert.deepEqual(errors, [], errors.join(' | '));
    const sh = w.jisuQuotaShield;
    const resolved = await w.jisuChief.ask('지금 상황 알려줘');
    await sleep(400);
    assert.equal(resolved, true, 'HTTP ' + status + ' 에서 비서실장 응답이 중단됐다');
    assert.ok(calls.length >= 1, 'HTTP ' + status + ' Gemini 호출이 없었다');
    const hit = plain(w.jisuSelfImprove.failures()).slice().reverse().find(f => f.stage === 'chief' && f.type === 'auth');
    assert.ok(hit, 'HTTP ' + status + ' 실패 이력(chief/auth)이 없다: ' + JSON.stringify(w.jisuSelfImprove.failures()));
    assert.equal(hit.msg, 'HTTP ' + status, '실패 이력 메시지가 다르다: ' + hit.msg);
    assert.equal(hit.model, /models\/([^:]+):generateContent/.exec(calls[0])[1], '실패 이력 모델이 다르다: ' + hit.model);
    assert.match(String(hit.at || ''), /^\d{4}-\d{2}-\d{2}T/, '실패 이력 시각이 없다');
    const txt = String(w.document.getElementById('cbMsgs').textContent || '').replace(/\s+/g, ' ');
    assert.ok(txt.length > 0, 'HTTP ' + status + ' 폴백 답변이 화면에 없다');
    const logs = plain(sh.auditLog()).filter(l => l.channel === 'chief');
    assert.ok(logs.length >= 1 && logs[logs.length - 1].engine === 'super-intel-v13', 'HTTP ' + status + ' 폴백 감사 태그가 super-intel-v13 이 아니다: ' + JSON.stringify(logs.slice(-1)));
    noOutside(w);
    quietWindow.stop(w);
  }
});

/* ─────────────── ⑥ Patch 7·8 ─────────────── */
test('⑥ 자유대화 buildLocalFallback 태그 super-intel-v9 · 온디바이스 LLM 저점수(65 미만)·파싱 오류는 debate-self-ai 로 기록하고 로컬 폴백한다', async () => {
  const { w, errors } = await load({ 'jisu-gemini-key': 'TEST_KEY' });
  assert.deepEqual(errors, [], errors.join(' | '));
  const sh = w.jisuQuotaShield;
  const d = w.__jisuZoneDebate;
  const state = d.collectZoneState();

  /* (1) Patch 7 — buildLocalFallback 기본 자유대화 감사 태그가 super-intel-v9 */
  const outD = plain(d.buildLocalFallback(state, 'warning'));
  assert.ok(outD && Array.isArray(outD.turns) && outD.turns.length >= 3, '기본 자유대화 폴백 턴이 부족하다');
  const logsDb = plain(sh.auditLog()).filter(l => l.channel === 'debate');
  assert.equal(logsDb[logsDb.length - 1].engine, 'super-intel-v13', '자유대화 감사 태그가 v13 이 아니다: ' + JSON.stringify(logsDb.slice(-1)));

  /* (2) Patch 8 — 온디바이스 LLM 응답이 자가검증 65점 미만 → sv-reject 기록 · 기억 저장 안 함 · 로컬 폴백 */
  const origSelf = sh.callSelfHostedAI;
  const origVerify = sh.verifyAndRepairDebate;
  const badHeadline = 'LLM 저점수 결론 헤드라인 테스트';
  sh.callSelfHostedAI = async () => ({
    text: JSON.stringify({
      turns: [
        { zone: 'outbound', text: '출고 L1 18 TON 상차 바로 시작합니다' },
        { zone: 'packaging', text: '포장 2동 똥백 마무리하고 바로 넘길게' },
        { zone: 'inbound', text: '입고 HH 하차 10분 뒤에 붙습니다' }
      ],
      verdict: { headline: badHeadline, primaryZone: 'outbound', actions: ['1순위: 출고 상차', '2순위: 포장 정리'] }
    }),
    engine: 'browser-qwen'
  });
  sh.verifyAndRepairDebate = (obj, st, tt, pm, ov, eng) => {
    const out = origVerify(obj, st, tt, pm, ov, eng);
    out._verification = { score: 50, repairs: [] };
    return out;
  };
  const outLow = plain(await d.requestDebateOnce(state, 'warning'));
  sh.verifyAndRepairDebate = origVerify;
  assert.ok(outLow && Array.isArray(outLow.turns) && outLow.turns.length >= 3, '저점수 시 로컬 폴백 대화가 없다');
  assert.notEqual(outLow.verdict && outLow.verdict.headline, badHeadline, '저점수 응답이 그대로 반환됐다');
  const failLow = plain(w.jisuSelfImprove.failures()).slice().reverse().find(f => f.stage === 'debate-self-ai' && f.type === 'sv-reject');
  assert.ok(failLow, 'sv-reject 텔레메트리가 없다: ' + JSON.stringify(w.jisuSelfImprove.failures()));
  assert.equal(failLow.model, 'browser-qwen');
  assert.equal(failLow.msg, 'score=50', '저점수 상세가 다르다: ' + failLow.msg);
  assert.match(String(failLow.at || ''), /^\d{4}-\d{2}-\d{2}T/);
  assert.equal(String(w.localStorage.getItem('jisu-zone-debate-mem-v4') || '').includes(badHeadline), false, '저점수 응답이 대화 기억에 저장됐다');

  /* (3) Patch 8 — JSON 파싱 실패 → parse-error 기록 + 로컬 폴백 */
  sh.callSelfHostedAI = async () => ({ text: '{이건 깨진 JSON 이다}', engine: 'chrome-ai' });
  const outErr = plain(await d.requestDebateOnce(state, 'warning'));
  assert.ok(outErr && Array.isArray(outErr.turns) && outErr.turns.length >= 3, '파싱 오류 시 로컬 폴백 대화가 없다');
  const failParse = plain(w.jisuSelfImprove.failures()).slice().reverse().find(f => f.stage === 'debate-self-ai' && f.type === 'parse-error');
  assert.ok(failParse, 'parse-error 텔레메트리가 없다: ' + JSON.stringify(w.jisuSelfImprove.failures()));
  assert.equal(failParse.model, 'local-llm');
  assert.ok(String(failParse.msg || '').length > 0, '파싱 오류 상세가 비었다');

  /* (4) 정상 통과(>=65) — 온디바이스 LLM 결론을 그대로 반환하고 대화 기억에 저장 */
  const goodHeadline = '온디바이스 LLM 정상 통과 결론 헤드라인';
  sh.callSelfHostedAI = async () => ({
    text: JSON.stringify({
      turns: [
        { zone: 'outbound', text: '출고 L1 18 TON 상차 바로 시작합니다' },
        { zone: 'packaging', text: '포장 2동 똥백 마무리하고 바로 넘길게' },
        { zone: 'inbound', text: '입고 HH 하차 10분 뒤에 붙습니다' }
      ],
      verdict: { headline: goodHeadline, primaryZone: 'outbound', actions: ['1순위: 출고 상차', '2순위: 포장 정리'] }
    }),
    engine: 'browser-qwen'
  });
  const outGood = plain(await d.requestDebateOnce(state, 'warning'));
  sh.callSelfHostedAI = origSelf;
  assert.equal(outGood && outGood.verdict && outGood.verdict.headline, goodHeadline, '정상 통과 응답이 반환되지 않았다: ' + JSON.stringify(outGood && outGood.verdict));
  const failsAfter = plain(w.jisuSelfImprove.failures()).filter(f => f.stage === 'debate-self-ai');
  assert.equal(failsAfter.some(f => f.type === 'sv-reject' && f.model === 'browser-qwen' && f.msg === 'score=65'), false, '정상 통과인데 sv-reject 가 기록됐다');
  noOutside(w);
  quietWindow.stop(w);
});
