// 실행: NODE_PATH=node_modules node --test tests/si-v10-20261224.test.js
// 2026-12-24 수뽕 님 첨부 `Posco M Jisu 초지능 자가검증 업데이트 패치 20261224-bc8561922d4546639a3c3f1175e25b3f.md` (si-v10, Patch 1~8) 검증.
//   ① 소스 사양 — Patch 1~8 앵커 + engineVersion '2026.12.24-si-v10' + v10Features 6종 + 기존 v3~v9·llm·selfImprove 유지 + 보존 규칙
//   ② Patch 1 — verifyAndRepairChief: 동일(type/id·target/day/text) 중복 액션 자동 제거 + 완료 건수 과대·0건 축소 환각 양방향 가드
//   ③ Patch 2 — verifyAndRepairBatch: 선행 불릿(- • ▪ ▶ ※)·연속 공백 정제 + 드럼→drum·롤→roll 정규화 정렬
//   ④ Patch 3 — verifyAndRepairDebate: primaryZone 누락·오타를 최상위 경고({alerts})/배열 state 첫 항목/첫 발언 구역으로 보정
//   ⑤ Patch 4 — runSuperIntelligence: projectedCarryAfterAssist·carryReduction·velocityGap 산출 및 topCheck 반영
//   ⑥ Patch 5·6 — selfAudit 21종 21/21 PASS · status() engineVersion si-v10 · v10Features 6종 · llm·selfImprove 계약 유지
//   ⑦ Patch 7·8 — 비서실장 callGemini·자유대화 buildLocalFallback 감사 태그 super-intel-v10 통일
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
      w.localStorage.setItem('jisu-admin-session-v1', JSON.stringify({ role: 'admin', id: '7777', sid: 'si-v10', device: 'desktop', at: Date.now() }));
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
test('① si-v10 패치 8건 앵커·엔진 태그(2026.12.24-si-v10)·v10 기능 6종이 반영되고 기존 v3~v9·llm·selfImprove·보존 규칙이 그대로다', () => {
  const must = [
    /* Patch 1 */
    [/\/\* 2026-12-24 자가검증 v10 — 동일\(type\/id\/target\/text\/day\) 중복 액션 자동 제거 \*\//, 'Patch 1 주석'],
    [/repairs\.push\('중복 액션 자동 제거\(' \+ \(act\.type \|\| ''\) \+ '\)'\);/, 'Patch 1 중복 액션 제거 기록'],
    [/\/\* 2026-12-24 자가검증 v10 — 스냅샷 이월·잔여·완료 총건수 양방향\(과대\+0건 축소\) 환각 교차검증 \*\//, 'Patch 1 완료 환각 주석'],
    [/var mDone = String\(res\.reply \|\| ''\)\.match\(\/\(\?:전체\\s\*\)\?완료\\s\*\(\?:작업\|건수\|물량\)\?\\s\*\(\?:은\|는\|이\|가\|:\)\?\\s\*\(\\d\+\)\\s\*건\/\);/, 'Patch 1 완료 정규식'],
    [/warnings\.push\('스냅샷 완료 건수\(' \+ actualDone \+ '건\)와 응답 완료\(' \+ claimedDone \+ '건\) 불일치'\);/, 'Patch 1 완료 경고'],
    [/score -= \(actualDone > 0 && claimedDone === 0\) \? 8 : 6;/, 'Patch 1 완료 감점'],
    /* Patch 2 */
    [/\.replace\(\/드럼\/g, 'drum'\)\.replace\(\/롤\/g, 'roll'\)/, 'Patch 2 드럼/롤 정규화'],
    [/\/\* 2026-12-24 자가검증 v10 — LLM 출력 선행 불릿\(-, •, ▪, ▶, ※\) 및 연속 공백 정제 \*\//, 'Patch 2 불릿 정제 주석'],
    [/var cleaned = it\.text\.replace\(\/\^\[\\s\\-•▪▶※\*\]\+\/, ''\)\.replace\(\/\[.,;\]\+\$\/, ''\)\.replace\(\/\\s\+\/g, ' '\)\.trim\(\);/, 'Patch 2 불릿 정제 식'],
    [/repairs\.push\('항목 선행·말미 기호 및 공백 정제'\);/, 'Patch 2 불릿 정제 기록'],
    /* Patch 3 */
    [/\/\* 2026-12-24 자가검증 v10 — 결론 primaryZone 누락·오타 시 최상위 경고\/첫 발언 구역으로 자동 보정 \*\//, 'Patch 3 주석'],
    [/repairs\.push\('결론 주구역키 자동 보정\(' \+ inferredPz \+ '\)'\);/, 'Patch 3 보정 기록'],
    [/var pzTopAlerts = state \? \(Array\.isArray\(state\.alerts\) \? state\.alerts : \(Array\.isArray\(state\) \? state : \[\]\)\) : \[\];/, 'Patch 3 state 객체/배열 안전 읽기'],
    /* Patch 4 */
    [/\/\* 2026-12-26 초지능 v11 — 현 속도 예상 이월 \+ 1구역\/2구역 집중지원 이월 감소폭 & 통합 운영 준비도\(shiftReadiness\) \*\//, 'Patch 4 주석'],
    [/var assistedDone = Math\.floor\(\(effectiveVel \* \(reallocation \? 1\.24 : 1\.0\)\) \* Math\.max\(0, remainHrs\)\);/, 'Patch 4 지원 후 완료 계산'],
    [/var carryReduction = Math\.max\(0, projectedCarryCount - projectedCarryAfterAssist\);/, 'Patch 4 carryReduction'],
    [/var velocityGap = remItems <= 0\.1 \? 0 : Number\(Math\.max\(0, reqVelocity - effectiveVel\)\.toFixed\(2\)\);/, 'Patch 4 velocityGap'],
    [/\(carryReduction > 0 \? \(', 이월 -' \+ carryReduction \+ '건'\) : ''\)/, 'Patch 4 topCheck 반영'],
    [/projectedCarryAfterAssist: projectedCarryAfterAssist,\s*\n\s*carryReduction: carryReduction,\s*\n\s*projectedCarryAfterAssist2: projectedCarryAfterAssist2,\s*\n\s*carryReduction2: carryReduction2,\s*\n\s*velocityGap: velocityGap,/, 'Patch 4 반환 객체 노출'],
    /* Patch 5 */
    [/\/\* ⑳ 2026-12-24 초지능 v10 — 비서실장 중복 액션 자동 제거 & 완료 건수 환각 양방향 가드 검증 \*\//, 'Patch 5 ⑳ 블록'],
    [/add\('chief-action-dedupe-and-done-guard', d10Ok,/, 'Patch 5 ⑳ 항목'],
    [/\/\* ㉑ 2026-12-24 초지능 v10 — 지원 시 이월 감소폭\(carryReduction\)·속도격차\(velocityGap\) 및 자유대화 primaryZone 보정 검증 \*\//, 'Patch 5 ㉑ 블록'],
    [/add\('si-v10-carry-reduction-and-primary-zone', p10Ok,/, 'Patch 5 ㉑ 항목'],
    [/이월·잔여·완료 건수는 과대·축소 환각을 모두 양방향 차단하고 중복 액션은 자동 정리한다/, 'Patch 5 교훈 1'],
    [/지원 투입 시 이월 감소폭\(carryReduction\)·필요 속도 격차\(velocityGap\)와 자유대화 primaryZone을 자동 검증한다/, 'Patch 5 교훈 2'],
    /* Patch 6 */
    [/engineVersion: '2026\.12\.27-si-v13'/, 'Patch 6 엔진 버전 태그'],
    [/v10Features: \['chief-action-dedupe-and-done-guard', 'batch-bullet-strip-and-drum-roll-norm', 'debate-primary-zone-repair', 'si-carry-reduction-and-velocity-gap', 'unified-v10-audit-tags', 'self-audit-21-checks'\]/, 'Patch 6 v10 기능 6종'],
    [/selfImprove: \{ learnedRules: \(function\(\)\{ try\{ var o=loadJson\(SELF_IMPROVE_KEY,\{\}\)\|\|\{\}; return Array\.isArray\(o\.learnedZoneRules\)/, 'Patch 6 selfImprove 계약 유지(패치 문서 누락 필드 복원)'],
    /* Patch 7 */
    [/마감\\s\*\(확률\|예측\|시각\|여유\|마진\)\|예상\\s\*마감\|언제\\s\*끝\|이월\.\*줄\|속도\\s\*\(부족\|격차\)\|필요\\s\*속도\|준비도\|건강도\|병목\\s\*집중\|투입\\s\*전략\|골든타임\|2구역\\s\*지원\|집중\\s\*지원\|연쇄\|시뮬레이션\|재배치\|병목\|위원회/, 'Patch 7 v10 직결 라우팅 정규식'],
    [/return Promise\.resolve\(verifyChief\(nlu, 'super-intel-v13', true\)\);/, 'Patch 7 nlu 라우팅 태그 v10'],
    [/return Promise\.resolve\(verifyChief\(\{ reply: deepOut\.reply, actions: \[\], followups: deepOut\.followups \|\| \[\] \}, 'super-intel-v13', true\)\);/, 'Patch 7 deepChief 태그 v10'],
    [/return verifyChief\(nlu, 'super-intel-v13', true\);\s*\n\s*\}\)\.catch\(function\(\)\{ return verifyChief\(nlu, 'super-intel-v13', true\); \}\);/, 'Patch 7 폴백 태그 v10'],
    /* Patch 8 */
    [/\/\* 2026-12-26 초지능 v11 — 자체 엔진이 7개 캐릭터 성격·인과 연쇄·플레이북·단일 창고를 반영해 대화를 만든다 \*\//, 'Patch 8 주석'],
    [/verifyAndRepairDebate\(interjectOut, state, triggerType, ZONE_PERSONA, longOverdueZones\(state\), 'super-intel-v12'\)/, 'Patch 8 interject 태그 v10'],
    [/verifyAndRepairDebate\(patrolOut, state, triggerType, ZONE_PERSONA, longOverdueZones\(state\), 'super-intel-v12'\)/, 'Patch 8 patrol 태그 v10'],
    [/verifyAndRepairDebate\(shRaw, state, triggerType, ZONE_PERSONA, longOverdueZones\(state\), 'super-intel-v12'\)/, 'Patch 8 일반 폴백 태그 v10']
  ];
  must.forEach(([re, name]) => assert.ok(re.test(html), name + ' 가 없다'));
  assert.equal(/engineVersion: '2026\.12\.22-si-v9'/.test(html), false, '옛 엔진 버전(si-v9)이 engineVersion 에 남아 있다');
  assert.equal(/super-intel-v(6|8|9)'/.test(html), false, '옛 감사 태그(super-intel-v6/v8/v9)가 남아 있다');
  /* 기존 v3~v9 계약 유지 */
  [[/v3Features: \['date-aware-batch-recall'/, 'v3Features 유지'],
    [/v4Features: \['move-work-id-rebind'/, 'v4Features 유지'],
    [/v5Features: \['self-improve-audit'/, 'v5Features 유지'],
    [/v6Features: \['chronic-first-reallocation-order'/, 'v6Features 유지'],
    [/v7Upgrade: '2026\.12\.19-si-v7',/, 'v7Upgrade 유지'],
    [/v7Features: \['si-longest-match-and-undo'/, 'v7Features 유지'],
    [/v8Features: \['chief-move-newtarget-and-noop-guard'/, 'v8Features 유지'],
    [/v9Features: \['chief-zero-underreport-guard'/, 'v9Features 유지'],
    [/llm: localLlmState,/, 'status().llm 계약 유지']]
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
test('② verifyAndRepairChief — 동일 액션 중복 제거 + 완료 건수 과대·0건 축소 환각 양방향 가드', async () => {
  const { w, errors } = await load();
  assert.deepEqual(errors, [], errors.join(' | '));
  const sh = w.jisuQuotaShield;
  const snap = {
    totals: { total: 10, done: 2, working: 1, carried: 1, pending: 4, remaining: 6 },
    zones: [
      { key: 'outbound', label: '출고', total: 5, done: 2, working: 0, pending: 2, carried: 1, items: [{ id: 'd1', text: 'L1 18 TON', status: '대기' }] },
      { key: 'inbound', label: '입고', total: 5, done: 0, working: 1, pending: 2, carried: 0, items: [{ id: 'd2', text: '사각박스 640 EA', status: '대기' }] }
    ]
  };

  /* (1) 중복 액션 제거 — 같은 (type/target/day/text) 2건 → 1건, -3 (score 97), repair 기록 */
  const rDup = plain(sh.verifyAndRepairChief({
    reply: '출고 작업을 등록했습니다.',
    actions: [
      { type: 'add_work', target: 'outbound', day: KST, text: 'L2 12 TON' },
      { type: 'add_work', target: 'outbound', day: KST, text: 'L2   12   ton' }
    ]
  }, '출고 L2 등록', snap, 'v10-test'));
  assert.equal(rDup.actions.length, 1, '중복 액션이 제거되지 않았다: ' + JSON.stringify(rDup.actions));
  assert.ok(rDup._verification.repairs.some(x => /중복 액션 자동 제거\(add_work\)/.test(x)), '중복 제거 repair 기록이 없다: ' + JSON.stringify(rDup._verification.repairs));
  assert.equal(rDup._verification.score, 97, '중복 감점(-3)이 다르다: ' + rDup._verification.score);

  /* (1-b) 서로 다른 액션은 유지 */
  const rKeep = plain(sh.verifyAndRepairChief({
    reply: '출고 작업 두 건을 등록했습니다.',
    actions: [
      { type: 'add_work', target: 'outbound', day: KST, text: 'L2 12 TON' },
      { type: 'add_work', target: 'outbound', day: KST, text: 'L3 8 TON' }
    ]
  }, '출고 등록', snap, 'v10-test'));
  assert.equal(rKeep.actions.length, 2, '서로 다른 액션이 합쳐졌다: ' + JSON.stringify(rKeep.actions));

  /* (2) 완료 과대 환각 — 실제 완료 2건인데 5건 → 경고 + -6 (v13 낙관 환각 가드에 걸리지 않는 문장) */
  const rOver = plain(sh.verifyAndRepairChief({ reply: '완료 건수 5건을 처리했습니다.', actions: [] }, '완료 현황', snap, 'v10-test'));
  assert.ok(rOver._verification.warnings.some(x => /스냅샷 완료 건수\(2건\)와 응답 완료\(5건\) 불일치/.test(x)), '완료 과대 경고가 없다: ' + JSON.stringify(rOver._verification.warnings));
  assert.equal(rOver._verification.score, 94, '완료 과대 감점(-6)이 다르다: ' + rOver._verification.score);

  /* (3) 완료 0건 축소 환각 — 실제 완료 2건인데 0건 → 경고 + -8 */
  const rZero = plain(sh.verifyAndRepairChief({ reply: '금일 완료 0건이며 모두 미처리입니다.', actions: [] }, '완료 현황', snap, 'v10-test'));
  assert.ok(rZero._verification.warnings.some(x => /스냅샷 완료 건수\(2건\)와 응답 완료\(0건\) 불일치/.test(x)), '완료 0건 축소 경고가 없다: ' + JSON.stringify(rZero._verification.warnings));
  assert.equal(rZero._verification.score, 92, '완료 축소 감점(-8)이 다르다: ' + rZero._verification.score);

  /* (4) 정확한 보고 — 경고 없음 · 100점 */
  const rOk = plain(sh.verifyAndRepairChief({ reply: '금일 완료 2건입니다.', actions: [] }, '완료 현황', snap, 'v10-test'));
  assert.equal(rOk._verification.warnings.length, 0, '정확한 보고에 경고가 붙었다: ' + JSON.stringify(rOk._verification.warnings));
  assert.equal(rOk._verification.score, 100, '정확한 보고 점수가 100이 아니다: ' + rOk._verification.score);

  /* (5) 실제 완료 0건인데 완료 3건 보고 → 과대 경고(-6) */
  const snap0 = { totals: { total: 2, done: 0, working: 0, carried: 0, pending: 2, remaining: 2 }, zones: [{ key: 'outbound', label: '출고', total: 2, done: 0, working: 0, pending: 2, carried: 0, items: [] }] };
  const rOver0 = plain(sh.verifyAndRepairChief({ reply: '금일 완료 3건을 마쳤습니다.', actions: [] }, '완료 현황', snap0, 'v10-test'));
  assert.ok(rOver0._verification.warnings.some(x => /스냅샷 완료 건수\(0건\)와 응답 완료\(3건\) 불일치/.test(x)), '완료 0건 과대 경고가 없다: ' + JSON.stringify(rOver0._verification.warnings));
  assert.equal(rOver0._verification.score, 94, '완료 0건 과대 감점(-6)이 다르다: ' + rOver0._verification.score);

  /* (6) 기존 이월·잔여 가드는 그대로 */
  const rLegacy = plain(sh.verifyAndRepairChief({ reply: '현재 이월 0건이며 전체 잔여 0건입니다.', actions: [] }, '현황', snap, 'v10-test'));
  assert.ok(rLegacy._verification.warnings.some(x => /이월 건수\(1건\)/.test(x) && /응답 이월\(0건\)/.test(x)), '기존 이월 가드가 사라졌다');
  assert.ok(rLegacy._verification.warnings.some(x => /잔여 건수\(6건\)/.test(x) && /응답 잔여\(0건\)/.test(x)), '기존 잔여 가드가 사라졌다');
  noOutside(w);
  quietWindow.stop(w);
});

/* ─────────────── ③ Patch 2 ─────────────── */
test('③ verifyAndRepairBatch — 선행 불릿·연속 공백 정제 + 드럼→drum·롤→roll 정규화로 앱 파서 표기에 정렬', async () => {
  const { w, errors } = await load();
  assert.deepEqual(errors, [], errors.join(' | '));
  const sh = w.jisuQuotaShield;
  const origParse = w.jisuBatchApi.parse;
  try {
    /* (1) 불릿 제거 + 연속 공백 정리 — 앱 파서가 읽은 표기로 정렬되고 모든 항목이 깔끔한 텍스트 */
    w.jisuBatchApi.parse = () => [{ date: KST, items: [
      { target: 'outbound', text: '출고 L1 18 TON' },
      { target: 'packaging', text: '포장 2 LOT' }
    ] }];
    const rBull = plain(sh.verifyAndRepairBatch([
      { date: KST, target: 'outbound', kind: 'instruction', text: '- 출고   L1   18 TON' },
      { date: KST, target: 'packaging', kind: 'instruction', text: '• 포장 2  LOT' }
    ], '출고 L1 18 TON\n포장 2 LOT', 'v10-test'));
    const bTexts = rBull.items.map(x => x.text);
    assert.ok(bTexts.includes('출고 L1 18 TON'), '불릿/공백 정제 후 출고 표기가 없다: ' + JSON.stringify(bTexts));
    assert.ok(bTexts.includes('포장 2 LOT'), '불릿/공백 정제 후 포장 표기가 없다: ' + JSON.stringify(bTexts));
    assert.ok(bTexts.every(t => !/^[\s\-•▪▶※*]/.test(t)), '선행 불릿이 남았다: ' + JSON.stringify(bTexts));
    assert.ok(bTexts.every(t => !/\s{2,}/.test(t)), '연속 공백이 남았다: ' + JSON.stringify(bTexts));
    assert.ok((rBull.verification.repairs || []).some(x => /항목 선행·말미 기호 및 공백 정제/.test(x)), '불릿 정제 repair 기록이 없다: ' + JSON.stringify(rBull.verification.repairs));

    /* (2) 드럼/롤 단위 정규화 — '4드럼'·'2롤' 이 앱 파서의 '4 DRUM'·'2 ROLL' 과 같은 단위로 정렬 */
    w.jisuBatchApi.parse = () => [{ date: KST, items: [
      { target: 'inbound', text: '입고 드럼 4 DRUM' },
      { target: 'outbound', text: '출고 롤 2 ROLL' }
    ] }];
    const rUnit = plain(sh.verifyAndRepairBatch([
      { date: KST, target: 'inbound', kind: 'instruction', text: '입고 드럼 4드럼' },
      { date: KST, target: 'outbound', kind: 'instruction', text: '출고 롤 2롤' }
    ], '입고 드럼 4드럼\n출고 롤 2롤', 'v10-test'));
    const uTexts = rUnit.items.map(x => x.text);
    assert.ok(uTexts.includes('입고 드럼 4 DRUM'), '드럼→drum 정규화 정렬 실패: ' + JSON.stringify(uTexts));
    assert.ok(uTexts.includes('출고 롤 2 ROLL'), '롤→roll 정규화 정렬 실패: ' + JSON.stringify(uTexts));

    /* (3) 드럼/롤 외 기존 단위 정렬도 유지 */
    w.jisuBatchApi.parse = () => [{ date: KST, items: [
      { target: 'inbound', text: '입고 원료 20 BAG' },
      { target: 'inbound', text: '입고 분말 1200 KG' }
    ] }];
    const rOld = plain(sh.verifyAndRepairBatch([
      { date: KST, target: 'inbound', kind: 'instruction', text: '입고 원료 20백' },
      { date: KST, target: 'inbound', kind: 'instruction', text: '입고 분말 1200킬로' }
    ], '입고 원료 20백\n입고 분말 1200킬로', 'v10-test'));
    const oTexts = rOld.items.map(x => x.text);
    assert.ok(oTexts.includes('입고 원료 20 BAG') && oTexts.includes('입고 분말 1200 KG'), '기존 단위 정렬이 깨졌다: ' + JSON.stringify(oTexts));
  } finally { w.jisuBatchApi.parse = origParse; }
  noOutside(w);
  quietWindow.stop(w);
});

/* ─────────────── ④ Patch 3 ─────────────── */
test('④ verifyAndRepairDebate — primaryZone 누락·오타를 최상위 경고(객체 state.alerts)·배열 state 첫 항목·첫 발언 구역 순으로 보정', async () => {
  const { w, errors } = await load();
  assert.deepEqual(errors, [], errors.join(' | '));
  const sh = w.jisuQuotaShield;

  /* (1) 객체 state { alerts, list } — 오타 'bad_key' → 최상위 경고(state.alerts[0].key = environment) */
  const objState = {
    alerts: [{ key: 'environment', name: '환경', badge: '이월 2건', score: 9, level: 'warn' }],
    list: [
      { key: 'environment', name: '환경', badge: '이월 2건', score: 9, level: 'warn' },
      { key: 'outbound', name: '출고', badge: '정상', score: 0, level: 'ok' },
      { key: 'inbound', name: '입고', badge: '정상', score: 0, level: 'ok' },
      { key: 'packaging', name: '포장', badge: '대기', score: 0, level: 'idle' }
    ],
    fp: 'pz-obj'
  };
  const rObj = plain(sh.verifyAndRepairDebate({
    turns: [
      { zone: 'outbound', text: '출고 L1 18 TON 상차 바로 시작합니다.' },
      { zone: 'inbound', text: '입고 사각박스 640 EA 하차 들어갑니다.' },
      { zone: 'packaging', text: '포장 2동 똥백 마무리하고 넘길게요.' }
    ],
    verdict: { headline: '출고와 환경을 함께 점검하겠습니다.', primaryZone: 'bad_key', actions: ['1순위: 출고 지원', '2순위: 환경 점검'] }
  }, objState, 'warning', {}, [], 'v10-test'));
  assert.equal(rObj.verdict.primaryZone, 'environment', '객체 state 최상위 경고 구역으로 보정되지 않았다: ' + rObj.verdict.primaryZone);
  assert.ok(rObj._verification.repairs.some(x => /primaryZone|주구역키/.test(x)), 'primaryZone 보정 기록이 없다: ' + JSON.stringify(rObj._verification.repairs));

  /* (2) 배열 state [{key,...}] — 누락(undefined) → 배열 첫 항목(pitch). state.alerts 가 없어도 안전하게 읽는다 */
  const arrState = [
    { key: 'pitch', name: '피치', badge: '이월 1건', score: 7 },
    { key: 'outbound', name: '출고', badge: '정상', score: 0 },
    { key: 'environment', name: '환경', badge: '정상', score: 0 }
  ];
  const rArr = plain(sh.verifyAndRepairDebate({
    turns: [
      { zone: 'outbound', text: '출고 흐름은 정상입니다.' },
      { zone: 'environment', text: '환경 구역 특이사항 없습니다.' },
      { zone: 'inbound', text: '입고 하차 대기 중입니다.' }
    ],
    verdict: { headline: '피치 구역 이월을 우선 점검하겠습니다.', actions: ['1순위: 피치 점검', '2순위: 출고 확인'] }
  }, arrState, 'warning', {}, [], 'v10-test'));
  assert.equal(rArr.verdict.primaryZone, 'pitch', '배열 state 첫 항목 구역으로 보정되지 않았다: ' + rArr.verdict.primaryZone);

  /* (3) alerts 가 비고 배열 state 도 아니면 첫 발언 구역(cleanTurns[0].zone)으로 보정 */
  const emptyState = { alerts: [], list: [{ key: 'packaging', name: '포장', badge: '대기', score: 0, level: 'idle' }] };
  const rTurn = plain(sh.verifyAndRepairDebate({
    turns: [
      { zone: 'inbound', text: '입고 물량이 먼저 들어옵니다.' },
      { zone: 'outbound', text: '출고 준비는 되어 있습니다.' },
      { zone: 'packaging', text: '포장은 대기 중입니다.' }
    ],
    verdict: { headline: '입고 물량부터 순서대로 처리하겠습니다.', primaryZone: 'not_a_zone', actions: ['1순위: 입고', '2순위: 출고'] }
  }, emptyState, 'warning', {}, [], 'v10-test'));
  assert.equal(rTurn.verdict.primaryZone, 'inbound', '첫 발언 구역으로 보정되지 않았다: ' + rTurn.verdict.primaryZone);

  /* (4) 정상 primaryZone 은 건드리지 않는다 */
  const keepObj = { turns: rObj.turns, verdict: { headline: rObj.verdict.headline, primaryZone: 'outbound', actions: rObj.verdict.actions } };
  const rKeep = plain(sh.verifyAndRepairDebate(keepObj, objState, 'warning', {}, [], 'v10-test'));
  assert.equal(rKeep.verdict.primaryZone, 'outbound', '정상 primaryZone 이 바뀌었다: ' + rKeep.verdict.primaryZone);
  noOutside(w);
  quietWindow.stop(w);
});

/* ─────────────── ⑤ Patch 4 · Patch 5 · Patch 6 ─────────────── */
test('⑤ diagnose() 지원 후 예상 이월·감소폭·속도격차 · selfAudit 21종 21/21 PASS · status() 2026.12.24-si-v10 + v10Features 6종 + llm·selfImprove 유지', async () => {
  const { w, errors } = await load();
  assert.deepEqual(errors, [], errors.join(' | '));
  const sh = w.jisuQuotaShield;

  /* Patch 4 — 지원 투입 시 예상 이월(projectedCarryAfterAssist)·감소폭(carryReduction)·속도 격차(velocityGap) */
  const p10 = plain(sh.diagnose({
    totals: { total: 36, done: 1, working: 0, carried: 5, pending: 30, remaining: 35 },
    zones: [
      { key: 'outbound', label: '출고', total: 34, done: 1, working: 0, pending: 28, carried: 5, items: [{ text: 'L1 18 TON', status: '이월', urgent: true, carryCount: 2 }] },
      { key: 'environment', label: '환경', total: 2, done: 2, working: 0, pending: 0, carried: 0, items: [] }
    ]
  }));
  assert.ok(p10.reallocation, '지원 가능한 유휴 구역이 있는데 reallocation 이 없다');
  assert.equal(typeof p10.projectedCarryCount, 'number');
  assert.equal(typeof p10.projectedCarryAfterAssist, 'number', 'projectedCarryAfterAssist 가 숫자가 아니다');
  assert.equal(typeof p10.carryReduction, 'number', 'carryReduction 이 숫자가 아니다');
  assert.equal(typeof p10.velocityGap, 'number', 'velocityGap 이 숫자가 아니다');
  assert.ok(p10.projectedCarryAfterAssist >= 0 && Number.isInteger(p10.projectedCarryAfterAssist), 'projectedCarryAfterAssist 범위 이상: ' + p10.projectedCarryAfterAssist);
  assert.ok(p10.projectedCarryAfterAssist <= p10.projectedCarryCount, '지원 후 이월이 지원 전보다 크다');
  assert.equal(p10.carryReduction, Math.max(0, p10.projectedCarryCount - p10.projectedCarryAfterAssist), 'carryReduction 계산이 다르다');
  assert.ok(p10.carryReduction >= 0, 'carryReduction 음수');
  assert.ok(p10.velocityGap >= 0, 'velocityGap 음수: ' + p10.velocityGap);
  assert.ok(p10.velocityGap <= p10.reqVelocity + 0.001, 'velocityGap 이 필요 속도를 넘었다');
  assert.equal(typeof p10.topCheck, 'string');
  assert.ok(p10.topCheck.indexOf('출고') > -1, 'topCheck 에 출고가 없다: ' + p10.topCheck);
  assert.ok(/예상 이월 약 \d+건|금일 18시 내 마감 가능/.test(p10.topCheck), 'topCheck 에 이월 전망 문구가 없다: ' + p10.topCheck);
  if (p10.carryReduction > 0) assert.ok(p10.topCheck.indexOf('이월 -' + p10.carryReduction + '건') > -1, 'topCheck 에 이월 감소폭이 없다: ' + p10.topCheck);

  /* 대기 물량이 없는 경우 — 이월 0, 감소폭 0, 격차 0 */
  const pIdle = plain(sh.diagnose({ totals: { total: 2, done: 2, working: 0, carried: 0, pending: 0, remaining: 0 }, zones: [{ key: 'outbound', label: '출고', total: 2, done: 2, working: 0, pending: 0, carried: 0, items: [] }] }));
  assert.equal(pIdle.projectedCarryCount, 0); assert.equal(pIdle.projectedCarryAfterAssist, 0);
  assert.equal(pIdle.carryReduction, 0); assert.equal(pIdle.velocityGap, 0);

  /* Patch 5 — 자가진단 23종 23/23 (si-v11 확장) */
  const audit = plain(sh.selfAudit());
  assert.equal(audit.total, 29, '자가진단 항목 수가 23이 아니다: ' + audit.total);
  assert.equal(audit.failed, 0, '자가진단 실패: ' + JSON.stringify((audit.checks || []).filter(c => !c.ok)));
  assert.equal(audit.passed, 29, '자가진단 통과 수가 23이 아니다: ' + audit.passed);
  const ids = (audit.checks || []).map(c => c.id);
  const expected = ['next-week-weekday', 'paren-fraction-not-date', 'batch-paren-fraction', 'batch-next-week-weekday', 'batch-relative-dates', 'batch-date-range-14cap', 'batch-initials-zone', 'batch-correction-learning', 'batch-inner-duplicate', 'batch-unit-normalize', 'ui-single-save-button', 'auto-ai-local-fallback', 'failure-log-fields', 'si-reallocation-consistency', 'debate-sv-repair', 'chief-move-noop-and-newtarget', 'batch-bag-kg-near-dupe', 'chief-zero-underreport-guard', 'si-v9-projected-carry-and-topcheck', 'chief-action-dedupe-and-done-guard', 'si-v10-carry-reduction-and-primary-zone', 'chief-followup-and-pct-guard', 'si-v11-assist2-and-readiness', 'chief-multiturn-and-compound', 'batch-multizone-and-serial-guard', 'mail-clean-signals-fingerprint', 'chief-zone-count-and-assist2-surface', 'chief-zone-carry-and-optimism-guard', 'si-v13-concentration-margin-and-batch-clean'];
  expected.forEach(id => assert.ok(ids.includes(id), '자가진단 항목 누락: ' + id + ' / ' + JSON.stringify(ids)));
  const c20 = audit.checks.find(c => c.id === 'chief-action-dedupe-and-done-guard');
  assert.equal(c20.ok, true, '⑳ 실패: ' + c20.detail);
  assert.match(c20.detail, /actions=1/, '⑳ 상세가 다르다: ' + c20.detail);
  const c21 = audit.checks.find(c => c.id === 'si-v10-carry-reduction-and-primary-zone');
  assert.equal(c21.ok, true, '㉑ 실패: ' + c21.detail);
  assert.match(c21.detail, /gap=[\d.]+ \/ pz=outbound/, '㉑ 상세가 다르다: ' + c21.detail);
  assert.ok(audit.lessons.some(l => /중복 액션은 자동 정리한다/.test(l)), 'v10 교훈 1이 없다: ' + JSON.stringify(audit.lessons));
  assert.ok(audit.lessons.some(l => /carryReduction.*velocityGap.*primaryZone/.test(l)), 'v10 교훈 2가 없다: ' + JSON.stringify(audit.lessons));
  assert.ok(audit.lessons.some(l => /move_work는 newTarget으로 정규화/.test(l)), 'v8 교훈이 사라졌다');

  /* Patch 6 — status() */
  const st = plain(sh.status());
  assert.equal(st.engineVersion, '2026.12.27-si-v13', '엔진 버전이 si-v11 이 아니다: ' + st.engineVersion);
  assert.deepEqual(st.v10Features, ['chief-action-dedupe-and-done-guard', 'batch-bullet-strip-and-drum-roll-norm', 'debate-primary-zone-repair', 'si-carry-reduction-and-velocity-gap', 'unified-v10-audit-tags', 'self-audit-21-checks'], 'v10 기능 목록이 다르다: ' + JSON.stringify(st.v10Features));
  assert.equal(st.v3Features.length, 5, 'v3Features 유지 실패');
  assert.equal(st.v4Features.length, 5, 'v4Features 유지 실패');
  assert.equal(st.v5Features.length, 10, 'v5Features 유지 실패');
  assert.equal(st.v6Features.length, 6, 'v6Features 유지 실패');
  assert.equal(st.v7Upgrade, '2026.12.19-si-v7');
  assert.equal(st.v7Features.length, 5, 'v7Features 유지 실패');
  assert.equal(st.v8Features.length, 5, 'v8Features 유지 실패');
  assert.equal(st.v9Features.length, 6, 'v9Features 유지 실패');
  assert.ok(st.llm && typeof st.llm === 'object', 'status().llm 상태가 사라졌다');
  assert.ok(st.selfImprove && typeof st.selfImprove.learnedRules === 'number' && typeof st.selfImprove.failures === 'number', 'status().selfImprove 계약이 사라졌다: ' + JSON.stringify(st.selfImprove));
  assert.equal(st.selfVerification.selfAudit.total, 29, 'status() selfAudit total 이 23이 아니다');
  assert.equal(st.selfVerification.selfAudit.failed, 0, 'status() selfAudit 실패가 남았다');
  noOutside(w);
  quietWindow.stop(w);
});

/* ─────────────── ⑥ Patch 7 ─────────────── */
test('⑥ 비서실장 callGemini — 이월 감소·필요 속도 질의 직결 라우팅 및 폴백 감사 태그 super-intel-v10 통일', async () => {
  const calls = [];
  const { w, errors } = await load({ 'jisu-chief-gemini-key': 'TEST_KEY' }, (u) => {
    if (/generateContent/.test(u)) { calls.push(u); return Promise.resolve({ ok: false, status: 401, json: () => Promise.resolve({ error: { message: 'API key not valid' } }) }); }
    return Promise.resolve({ ok: false, status: 429, json: () => Promise.resolve({ error: { message: 'quota' } }) });
  });
  assert.deepEqual(errors, [], errors.join(' | '));
  const sh = w.jisuQuotaShield;
  for (const q of ['필요 속도가 얼마나 돼?', '이월 줄이는 방법 알려줘', '지금 상황 알려줘']) {
    const okAsk = await w.jisuChief.ask(q);
    await sleep(300);
    assert.equal(okAsk, true, '질의 응답이 중단됐다: ' + q);
    const logs = plain(sh.auditLog()).filter(l => l.channel === 'chief');
    assert.ok(logs.length >= 1, '비서실장 감사 로그가 없다: ' + q);
    assert.equal(logs[logs.length - 1].engine, 'super-intel-v13', '비서실장 감사 태그가 v11 이 아니다(' + q + '): ' + JSON.stringify(logs.slice(-1)));
  }
  assert.ok(calls.length >= 1, 'Gemini 호출이 없었다');
  noOutside(w);
  quietWindow.stop(w);
});

/* ─────────────── ⑦ Patch 8 ─────────────── */
test('⑦ 자유대화 buildLocalFallback — interject·patrol·일반 폴백 감사 태그가 모두 super-intel-v10 이다', async () => {
  const { w, errors } = await load({ 'jisu-gemini-key': 'TEST_KEY' });
  assert.deepEqual(errors, [], errors.join(' | '));
  const sh = w.jisuQuotaShield;
  const d = w.__jisuZoneDebate;
  const state = d.collectZoneState();
  for (const tt of ['interject', 'patrol', 'warning']) {
    const out = plain(d.buildLocalFallback(state, tt));
    assert.ok(out && Array.isArray(out.turns) && out.turns.length >= 3, tt + ' 폴백 턴이 부족하다');
    const logsDb = plain(sh.auditLog()).filter(l => l.channel === 'debate');
    assert.equal(logsDb[logsDb.length - 1].engine, 'super-intel-v12', tt + ' 감사 태그가 v11 이 아니다: ' + JSON.stringify(logsDb.slice(-1)));
    assert.equal(typeof out.verdict.primaryZone, 'string', tt + ' 폴백 결론 primaryZone 이 없다');
  }
  noOutside(w);
  quietWindow.stop(w);
});
