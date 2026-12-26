// 실행: NODE_PATH=node_modules node --test tests/si-v11-20261226.test.js
// 2026-12-26 수뽕 님 첨부 `Posco M Jisu 초지능 자가검증 업데이트 패치 20261226-9f22313a482143e6a910a995a32241b0.md` (si-v11, 9블록) 검증.
//   ① 소스 사양 — Patch 1-A/1-B/2/3/4/5-A/5-B/6-A/6-B 앵커 + engineVersion '2026.12.27-si-v13' + v11Features 6종 + 기존 v3~v10·llm·selfImprove 유지 + 보존 규칙
//   ② Patch 1-A/B — verifyAndRepairChief: 후속질문(followups) 중복·선행 불릿·장문 정제 + 3개 캡 / 전체 진행률·완료율(%) 15%p 이상 환각 교차검증(단일 구역 문맥 제외)
//   ③ Patch 2 — verifyAndRepairBatch: 파렛트·팔레트→plt / 박스·상자→box / 세트·셋→set / 포대→bag 단위 정규화 정렬 + 선행 불릿·말미 구두점(.,;)·연속 공백 상시 정제
//   ④ Patch 3 — verifyAndRepairDebate: 대화 턴 양끝 따옴표 정제 + 결론 액션 중복·기호 정제 + 최대 3개 캡
//   ⑤ Patch 4 — runSuperIntelligence: 2구역 집중지원 예상 이월(projectedCarryAfterAssist2)·감소폭(carryReduction2) + 통합 운영 준비도(shiftReadiness, 5~100)
//   ⑥ Patch 5-A/B — selfAudit 23종 23/23 PASS(㉒ chief-followup-and-pct-guard · ㉓ si-v11-assist2-and-readiness) · status() engineVersion si-v11 · v11Features 6종
//   ⑦ Patch 6-A — 비서실장 fallbackSelfAI: 준비도·건강도·2구역 지원·집중 지원 직결 라우팅 + 감사 태그 super-intel-v13
//   ⑧ Patch 6-B — 자유대화 buildLocalFallback: interject·patrol·일반 폴백 감사 태그 super-intel-v13(2026-12-27 통일)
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
      w.localStorage.setItem('jisu-admin-session-v1', JSON.stringify({ role: 'admin', id: '7777', sid: 'si-v11', device: 'desktop', at: Date.now() }));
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
test('① si-v11 패치 9블록 앵커·엔진 태그(2026.12.27-si-v13)·v11 기능 6종이 반영되고 기존 v3~v10·llm·selfImprove·보존 규칙이 그대로다', () => {
  const must = [
    /* Patch 1-A */
    [/\/\* 2026-12-26 자가검증 v11 — 후속 추천 질문\(followups\) 중복·빈값·장문 정제 및 3개 캡 \*\//, 'Patch 1-A 주석'],
    [/repairs\.push\('후속 질문 중복·형식 정제\(' \+ cleanFu\.length \+ '건\)'\);/, 'Patch 1-A 정제 기록'],
    [/res\.followups = cleanFu\.slice\(0, 3\);/, 'Patch 1-A 3개 캡'],
    /* Patch 1-B */
    [/\/\* 2026-12-26 자가검증 v11 — 전체 진행률\/완료율\(%\) 15%p 이상 환각 교차검증 \*\//, 'Patch 1-B 주석'],
    [/var mPct = String\(res\.reply \|\| ''\)\.match\(\/\(\?:전체\\s\*\)\?\(\?:진행률\|완료율\)\\s\*\(\?:은\|는\|이\|가\|:\)\?\\s\*\(\\d\{1,3\}\)\\s\*%\/\);/, 'Patch 1-B 진행률 정규식'],
    [/warnings\.push\('스냅샷 진행률\(' \+ actualPct \+ '%\)과 응답 진행률\(' \+ claimedPct \+ '%\) 불일치'\);/, 'Patch 1-B 진행률 경고'],
    [/if\(isFinite\(claimedPct\) && claimedPct <= 100 && Math\.abs\(claimedPct - actualPct\) >= 15\)\{/, 'Patch 1-B 15%p 임계'],
    [/score -= 6;/, 'Patch 1-B 감점'],
    /* Patch 2 */
    [/\.replace\(\/파렛트\|팔레트\/g, 'plt'\)\.replace\(\/박스\|상자\/g, 'box'\)\s*\n\s*\.replace\(\/세트\|셋\/g, 'set'\)\.replace\(\/포대\/g, 'bag'\)/, 'Patch 2 현장 단위 정규화 4종'],
    [/var cleaned = it\.text\.replace\(\/\^\[\\s\\-•▪▶※\*\]\+\/, ''\)\.replace\(\/\[.,;\]\+\$\/, ''\)\.replace\(\/\\s\+\/g, ' '\)\.trim\(\);/, 'Patch 2 말미 구두점 정제 식'],
    [/repairs\.push\('항목 선행·말미 기호 및 공백 정제'\);/, 'Patch 2 정제 기록'],
    [/\/\* 2026-12-26 자가검증 v11 \+ 2026-12-27 v13 — 선행 불릿·구두점·현장 단위\(포\/통\/캔\)·미닫힘 괄호·빈 유령 항목 상시 정제 \*\//, 'Patch 2 상시 정제 주석(v13 확장)'],
    /* Patch 3 */
    [/\/\* 2026-12-26 자가검증 v11 — 자유대화 턴 마크다운·양끝 따옴표 정제 및 결론 액션 중복\/3개 캡 \*\//, 'Patch 3 주석'],
    [/repairs\.push\('대화 턴 서식 기호 정제'\);/, 'Patch 3 턴 서식 정제 기록'],
    [/repairs\.push\('결론 실행안 중복·기호 정제'\);/, 'Patch 3 액션 정제 기록'],
    [/vd\.actions = normActs\.slice\(0, 3\);/, 'Patch 3 액션 3개 캡'],
    /* Patch 4 */
    [/\/\* 2026-12-26 초지능 v11 — 현 속도 예상 이월 \+ 1구역\/2구역 집중지원 이월 감소폭 & 통합 운영 준비도\(shiftReadiness\) \*\//, 'Patch 4 주석'],
    [/var assisted2Done = Math\.floor\(\(effectiveVel \* \(reallocation \? 1\.38 : 1\.15\)\) \* Math\.max\(0, remainHrs\)\);/, 'Patch 4 2구역 지원 후 완료 계산'],
    [/var carryReduction2 = Math\.max\(0, projectedCarryCount - projectedCarryAfterAssist2\);/, 'Patch 4 carryReduction2'],
    [/var shiftReadiness = Math\.max\(5, Math\.min\(100, Math\.round\(consensusScore - urgencyPenalty - Math\.min\(10, rippleAffectedCount \* 2\)\)\)\);/, 'Patch 4 shiftReadiness 계산'],
    [/shiftReadiness: shiftReadiness,\s*\n\s*projectedCarryCount: projectedCarryCount,\s*\n\s*projectedCarryAfterAssist: projectedCarryAfterAssist,\s*\n\s*carryReduction: carryReduction,\s*\n\s*projectedCarryAfterAssist2: projectedCarryAfterAssist2,\s*\n\s*carryReduction2: carryReduction2,/, 'Patch 4 반환 객체 노출'],
    /* Patch 5-A */
    [/\/\* ㉒ 2026-12-26 초지능 v11 — 비서실장 후속질문 중복 정제 & 전체 진행률\(%\) 환각 교차검증 \*\//, 'Patch 5-A ㉒ 블록'],
    [/add\('chief-followup-and-pct-guard', hasPctWarn && fuCleanOk,/, 'Patch 5-A ㉒ 항목'],
    [/\/\* ㉓ 2026-12-26 초지능 v11 — 2구역 집중지원 이월 감소폭·운영 준비도\(shiftReadiness\) 및 자유대화 액션 정제 \*\//, 'Patch 5-A ㉓ 블록'],
    [/add\('si-v11-assist2-and-readiness', p11Ok,/, 'Patch 5-A ㉓ 항목'],
    [/비서실장 진행률\(%\) 환각·후속질문 중복과 2구역 집중지원 이월감소\(carryReduction2\)·운영 준비도\(shiftReadiness\)를 통합 검증한다/, 'Patch 5-A 교훈 추가'],
    /* Patch 5-B */
    [/engineVersion: '2026\.12\.27-si-v13'/, 'Patch 5-B 엔진 버전 태그'],
    [/v11Features: \['chief-followup-dedupe-and-pct-guard', 'batch-pallet-box-set-norm', 'debate-action-norm-and-quote-strip', 'si-assist2-carry-and-shift-readiness', 'unified-v11-audit-tags', 'self-audit-23-checks'\]/, 'Patch 5-B v11 기능 6종'],
    [/llm: localLlmState,/, 'Patch 5-B status().llm 계약 유지'],
    [/selfImprove: \{ learnedRules: \(function\(\)\{ try\{ var o=loadJson\(SELF_IMPROVE_KEY,\{\}\)\|\|\{\}; return Array\.isArray\(o\.learnedZoneRules\)/, 'Patch 5-B status().selfImprove 계약 유지'],
    /* Patch 6-A */
    [/마감\\s\*\(확률\|예측\|시각\|여유\|마진\)\|예상\\s\*마감\|언제\\s\*끝\|이월\.\*줄\|속도\\s\*\(부족\|격차\)\|필요\\s\*속도\|준비도\|건강도\|병목\\s\*집중\|투입\\s\*전략\|골든타임\|2구역\\s\*지원\|집중\\s\*지원\|연쇄\|시뮬레이션\|재배치\|병목\|위원회/, 'Patch 6-A 직결 라우팅 정규식'],
    [/return Promise\.resolve\(verifyChief\(nlu, 'super-intel-v13', true\)\);/, 'Patch 6-A nlu 라우팅 태그 v11'],
    [/return Promise\.resolve\(verifyChief\(\{ reply: deepOut\.reply, actions: \[\], followups: deepOut\.followups \|\| \[\] \}, 'super-intel-v13', true\)\);/, 'Patch 6-A deepChief 태그 v11'],
    [/return verifyChief\(nlu, 'super-intel-v13', true\);\s*\n\s*\}\)\.catch\(function\(\)\{ return verifyChief\(nlu, 'super-intel-v13', true\); \}\);/, 'Patch 6-A 폴백 태그 v11'],
    /* Patch 6-B */
    [/\/\* 2026-12-26 초지능 v11 — 자체 엔진이 7개 캐릭터 성격·인과 연쇄·플레이북·단일 창고를 반영해 대화를 만든다 \*\//, 'Patch 6-B 주석'],
    [/verifyAndRepairDebate\(interjectOut, state, triggerType, ZONE_PERSONA, longOverdueZones\(state\), 'super-intel-v13'\)/, 'Patch 6-B interject 태그 v11'],
    [/verifyAndRepairDebate\(patrolOut, state, triggerType, ZONE_PERSONA, longOverdueZones\(state\), 'super-intel-v13'\)/, 'Patch 6-B patrol 태그 v11'],
    [/verifyAndRepairDebate\(shRaw, state, triggerType, ZONE_PERSONA, longOverdueZones\(state\), 'super-intel-v13'\)/, 'Patch 6-B 일반 폴백 태그 v11']
  ];
  must.forEach(([re, name]) => assert.ok(re.test(html), name + ' 가 없다'));
  assert.equal(/engineVersion: '2026\.12\.24-si-v10'/.test(html), false, '옛 엔진 버전(si-v10)이 engineVersion 에 남아 있다');
  assert.equal(/'super-intel-v10'/.test(html), false, '옛 감사 태그(super-intel-v10)가 남아 있다');
  assert.equal(/파렛트\|팔레트\|파레트/.test(html.slice(html.indexOf('2026-12-26 자가검증 v11 + 2026-12-27 v13'), html.indexOf('2026-12-26 자가검증 v11 + 2026-12-27 v13') + 600)), false, 'Patch 2 중복 오타 정규식이 남아 있다');
  /* 기존 v3~v10 계약 유지 */
  [[/v3Features: \['date-aware-batch-recall'/, 'v3Features 유지'],
    [/v4Features: \['move-work-id-rebind'/, 'v4Features 유지'],
    [/v5Features: \['self-improve-audit'/, 'v5Features 유지'],
    [/v6Features: \['chronic-first-reallocation-order'/, 'v6Features 유지'],
    [/v7Upgrade: '2026\.12\.19-si-v7',/, 'v7Upgrade 유지'],
    [/v7Features: \['si-longest-match-and-undo'/, 'v7Features 유지'],
    [/v8Features: \['chief-move-newtarget-and-noop-guard'/, 'v8Features 유지'],
    [/v9Features: \['chief-zero-underreport-guard'/, 'v9Features 유지'],
    [/v10Features: \['chief-action-dedupe-and-done-guard', 'batch-bullet-strip-and-drum-roll-norm', 'debate-primary-zone-repair', 'si-carry-reduction-and-velocity-gap', 'unified-v10-audit-tags', 'self-audit-21-checks'\]/, 'v10Features 유지'],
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

/* ─────────────── ② Patch 1-A / 1-B ─────────────── */
test('② verifyAndRepairChief — 후속질문 중복·불릿·장문 정제 및 3개 캡 + 전체 진행률·완료율(%) 15%p 이상 환각 교차검증', async () => {
  const { w, errors } = await load();
  assert.deepEqual(errors, [], errors.join(' | '));
  const sh = w.jisuQuotaShield;
  const snap = {
    totals: { total: 10, done: 2, working: 1, carried: 1, pending: 6, remaining: 8 },
    zones: [{ key: 'outbound', label: '출고', total: 10, done: 2, working: 1, pending: 6, carried: 1, items: [] }]
  };

  /* (1) 후속질문 — 중복 제거 · 선행 불릿 제거 · 빈값 제외 · 40자 장문 자름 */
  const longQ = '이 질문은 마흔 글자를 넘기도록 아주 길게 만들어서 잘림을 확인하는 후속 추천 질문입니다 정말 깁니다';
  assert.ok(longQ.length > 40, '테스트용 장문 후속질문이 40자 이하다');
  const rFu = plain(sh.verifyAndRepairChief({
    reply: '금일 현황입니다.',
    actions: [],
    followups: ['병목 분석해줘', '병목 분석해줘', '- 마감 확률 예측해줘', '   ', longQ]
  }, '현황', snap, 'v11-test'));
  assert.deepEqual(rFu.followups.slice(0, 2), ['병목 분석해줘', '마감 확률 예측해줘'], '후속질문 정제 결과가 다르다: ' + JSON.stringify(rFu.followups));
  assert.equal(rFu.followups.length, 3, '후속질문이 3개로 캡되지 않았다: ' + JSON.stringify(rFu.followups));
  assert.ok(rFu.followups[2].length <= 40 && rFu.followups[2].length >= 30, '장문 후속질문이 40자로 잘리지 않았다: ' + rFu.followups[2].length);
  assert.ok(rFu._verification.repairs.some(x => /후속 질문 중복·형식 정제\(3건\)/.test(x)), '후속질문 정제 repair 기록이 없다: ' + JSON.stringify(rFu._verification.repairs));

  /* (2) 중복 없는 후속질문은 그대로 — repair 없음 */
  const rFuOk = plain(sh.verifyAndRepairChief({
    reply: '금일 현황입니다.', actions: [], followups: ['병목 분석해줘', '마감 확률 예측해줘']
  }, '현황', snap, 'v11-test'));
  assert.deepEqual(rFuOk.followups, ['병목 분석해줘', '마감 확률 예측해줘'], '정상 후속질문이 바뀌었다');
  assert.equal(rFuOk._verification.repairs.some(x => /후속 질문/.test(x)), false, '정상 후속질문에 정제 repair 가 붙었다: ' + JSON.stringify(rFuOk._verification.repairs));

  /* (3) 후속질문 5개 → 3개 캡 */
  const rCap = plain(sh.verifyAndRepairChief({
    reply: '금일 현황입니다.', actions: [], followups: ['하나', '둘둘', '셋셋', '넷넷', '다섯']
  }, '현황', snap, 'v11-test'));
  assert.equal(rCap.followups.length, 3, '후속질문 3개 캡 실패: ' + JSON.stringify(rCap.followups));

  /* (4) 진행률 환각 — 실제 20%인데 90% → 경고 + -6 */
  const rPct = plain(sh.verifyAndRepairChief({ reply: '전체 진행률 90%로 순조롭습니다.', actions: [] }, '전체 진행률 알려줘', snap, 'v11-test'));
  assert.ok(rPct._verification.warnings.some(x => /스냅샷 진행률\(20%\)과 응답 진행률\(90%\) 불일치/.test(x)), '진행률 환각 경고가 없다: ' + JSON.stringify(rPct._verification.warnings));
  assert.equal(rPct._verification.score, 94, '진행률 환각 감점(-6)이 다르다: ' + rPct._verification.score);

  /* (5) 경계 — 14%p 차이(34%)는 경고 없음 · 15%p 차이(35%)는 경고 */
  const rPctOk = plain(sh.verifyAndRepairChief({ reply: '전체 진행률 34%입니다.', actions: [] }, '전체 진행률 알려줘', snap, 'v11-test'));
  assert.equal(rPctOk._verification.warnings.some(x => /진행률/.test(x)), false, '14%p 차이에 경고가 붙었다: ' + JSON.stringify(rPctOk._verification.warnings));
  assert.equal(rPctOk._verification.score, 100, '14%p 차이 점수가 100이 아니다: ' + rPctOk._verification.score);
  const rPctEdge = plain(sh.verifyAndRepairChief({ reply: '전체 진행률 35%입니다.', actions: [] }, '전체 진행률 알려줘', snap, 'v11-test'));
  assert.ok(rPctEdge._verification.warnings.some(x => /스냅샷 진행률\(20%\)과 응답 진행률\(35%\) 불일치/.test(x)), '15%p 경계 경고가 없다: ' + JSON.stringify(rPctEdge._verification.warnings));
  assert.equal(rPctEdge._verification.score, 94, '15%p 경계 감점이 다르다: ' + rPctEdge._verification.score);

  /* (6) 완료율 표기도 같은 가드 · 정확한 보고는 경고 없음 */
  const rRate = plain(sh.verifyAndRepairChief({ reply: '전체 완료율 80%입니다.', actions: [] }, '완료율 알려줘', snap, 'v11-test'));
  assert.ok(rRate._verification.warnings.some(x => /스냅샷 진행률\(20%\)과 응답 진행률\(80%\) 불일치/.test(x)), '완료율 환각 경고가 없다: ' + JSON.stringify(rRate._verification.warnings));
  const rRateOk = plain(sh.verifyAndRepairChief({ reply: '전체 완료율 20%입니다.', actions: [] }, '완료율 알려줘', snap, 'v11-test'));
  assert.equal(rRateOk._verification.warnings.some(x => /진행률/.test(x)), false, '정확한 완료율에 경고가 붙었다: ' + JSON.stringify(rRateOk._verification.warnings));

  /* (7) 단일 구역 문맥('출고 구역 진행률 90%')은 오탐 제외 */
  const rZone = plain(sh.verifyAndRepairChief({ reply: '출고 구역 진행률 90%입니다.', actions: [] }, '출고 진행률 알려줘', snap, 'v11-test'));
  assert.equal(rZone._verification.warnings.some(x => /진행률/.test(x)), false, '단일 구역 진행률에 오탐 경고가 붙었다: ' + JSON.stringify(rZone._verification.warnings));

  /* (8) 전체 건수 0인 스냅샷 · 100 초과 표기는 가드 대상 아님 */
  const snap0 = { totals: { total: 0, done: 0, working: 0, carried: 0, pending: 0, remaining: 0 }, zones: [] };
  const rZeroTot = plain(sh.verifyAndRepairChief({ reply: '전체 진행률 90%입니다.', actions: [] }, '진행률', snap0, 'v11-test'));
  assert.equal(rZeroTot._verification.warnings.some(x => /진행률/.test(x)), false, '전체 0건 스냅샷에 진행률 경고가 붙었다');
  const rOver = plain(sh.verifyAndRepairChief({ reply: '전체 진행률 150%입니다.', actions: [] }, '진행률', snap, 'v11-test'));
  assert.equal(rOver._verification.warnings.some(x => /진행률/.test(x)), false, '100 초과 진행률에 경고가 붙었다');
  noOutside(w);
  quietWindow.stop(w);
});

/* ─────────────── ③ Patch 2 ─────────────── */
test('③ verifyAndRepairBatch — 파렛트·팔레트→plt · 박스·상자→box · 세트·셋→set · 포대→bag 정규화 정렬 + 선행 불릿·말미 구두점·연속 공백 상시 정제', async () => {
  const { w, errors } = await load();
  assert.deepEqual(errors, [], errors.join(' | '));
  const sh = w.jisuQuotaShield;
  const origParse = w.jisuBatchApi.parse;
  try {
    /* (1) 현장 단위 정규화 — LLM 표기가 앱 파서 표기와 같은 단위로 묶여 앱 표기로 정렬된다 */
    w.jisuBatchApi.parse = () => [{ date: KST, items: [
      { target: 'inbound', text: '입고 파렛트 4 PLT' },
      { target: 'inbound', text: '입고 박스 2 BOX' },
      { target: 'inbound', text: '입고 세트 3 SET' },
      { target: 'inbound', text: '입고 포대 5 BAG' }
    ] }];
    const rUnit = plain(sh.verifyAndRepairBatch([
      { date: KST, target: 'inbound', kind: 'instruction', text: '입고 팔레트 4파렛트' },
      { date: KST, target: 'inbound', kind: 'instruction', text: '입고 상자 2박스' },
      { date: KST, target: 'inbound', kind: 'instruction', text: '입고 셋 3세트' },
      { date: KST, target: 'inbound', kind: 'instruction', text: '입고 포대 5포대' }
    ], '입고 파렛트 4 PLT\n입고 박스 2 BOX\n입고 세트 3 SET\n입고 포대 5 BAG', 'v11-test'));
    const uTexts = rUnit.items.map(x => x.text);
    for (const wantTxt of ['입고 파렛트 4 PLT', '입고 박스 2 BOX', '입고 세트 3 SET', '입고 포대 5 BAG']) {
      assert.ok(uTexts.includes(wantTxt), wantTxt + ' 정렬 실패: ' + JSON.stringify(uTexts));
    }

    /* (2) 앱 파서가 비어도(jisuBatchApi 없음) 선행 불릿·말미 구두점(.,;)·연속 공백을 상시 정제한다 */
    w.jisuBatchApi.parse = () => [];
    const rPost = plain(sh.verifyAndRepairBatch([
      { date: KST, target: 'inbound', kind: 'instruction', text: '• 입고   파렛트 4파렛트.' },
      { date: KST, target: 'outbound', kind: 'instruction', text: '- 출고 L1 18 TON;' },
      { date: KST, target: 'packaging', kind: 'instruction', text: '※ 포장 2 LOT,' }
    ], '', 'v11-test'));
    const pTexts = rPost.items.map(x => x.text);
    assert.ok(pTexts.includes('입고 파렛트 4파렛트'), '불릿/공백 정제 실패: ' + JSON.stringify(pTexts));
    assert.ok(pTexts.includes('출고 L1 18 TON'), '말미 세미콜론 정제 실패: ' + JSON.stringify(pTexts));
    assert.ok(pTexts.includes('포장 2 LOT'), '말미 쉼표 정제 실패: ' + JSON.stringify(pTexts));
    assert.ok(pTexts.every(t => !/^[\s\-•▪▶※*]/.test(t) && !/[.,;]$/.test(t) && !/\s{2,}/.test(t)), '정제되지 않은 텍스트가 남았다: ' + JSON.stringify(pTexts));
    assert.ok((rPost.verification.repairs || []).some(x => /항목 선행·말미 기호 및 공백 정제/.test(x)), '상시 정제 repair 기록이 없다: ' + JSON.stringify(rPost.verification.repairs));

    /* (3) 기존 단위 정렬(드럼/롤/백/킬로)은 그대로 */
    w.jisuBatchApi.parse = () => [{ date: KST, items: [
      { target: 'inbound', text: '입고 드럼 4 DRUM' },
      { target: 'outbound', text: '출고 롤 2 ROLL' }
    ] }];
    const rOld = plain(sh.verifyAndRepairBatch([
      { date: KST, target: 'inbound', kind: 'instruction', text: '입고 드럼 4드럼' },
      { date: KST, target: 'outbound', kind: 'instruction', text: '출고 롤 2롤' }
    ], '입고 드럼 4드럼\n출고 롤 2롤', 'v11-test'));
    const oTexts = rOld.items.map(x => x.text);
    assert.ok(oTexts.includes('입고 드럼 4 DRUM') && oTexts.includes('출고 롤 2 ROLL'), '기존 드럼/롤 정렬이 깨졌다: ' + JSON.stringify(oTexts));
  } finally { w.jisuBatchApi.parse = origParse; }
  noOutside(w);
  quietWindow.stop(w);
});

/* ─────────────── ④ Patch 3 ─────────────── */
test('④ verifyAndRepairDebate — 대화 턴 양끝 따옴표 정제 + 결론 액션 중복·기호 정제 + 최대 3개 캡', async () => {
  const { w, errors } = await load();
  assert.deepEqual(errors, [], errors.join(' | '));
  const sh = w.jisuQuotaShield;
  const state = [
    { key: 'outbound', name: '출고', badge: '이월 4건', score: 12 },
    { key: 'inbound', name: '입고', badge: '정상', score: 0 },
    { key: 'packaging', name: '포장', badge: '정상', score: 0 }
  ];

  /* (1) 턴 양끝 따옴표 정제 */
  const rQ = plain(sh.verifyAndRepairDebate({
    turns: [
      { zone: 'outbound', text: '"출고 L1 18 TON 상차 바로 시작합니다."' },
      { zone: 'inbound', text: '“입고 사각박스 640 EA 하차 들어갑니다.”' },
      { zone: 'packaging', text: '포장 2동 똥백 마무리하고 넘길게요.' }
    ],
    verdict: { headline: '출고·입고·포장 순서를 맞춰 진행하겠습니다.', primaryZone: 'outbound', actions: ['1순위: 출고 상차', '2순위: 입고 하차'] }
  }, state, 'warning', {}, [], 'v11-test'));
  assert.equal(rQ.turns[0].text, '출고 L1 18 TON 상차 바로 시작합니다.', '턴 따옴표가 정제되지 않았다: ' + JSON.stringify(rQ.turns[0]));
  assert.equal(rQ.turns[1].text, '입고 사각박스 640 EA 하차 들어갑니다.', '턴 따옴표가 정제되지 않았다: ' + JSON.stringify(rQ.turns[1]));
  assert.ok(rQ._verification.repairs.some(x => /대화 턴 서식 기호 정제/.test(x)), '턴 서식 정제 기록이 없다: ' + JSON.stringify(rQ._verification.repairs));

  /* (2) 결론 액션 — 불릿 유무만 다른 중복을 합치고 기호를 벗긴다(-2 감점) */
  const rDup = plain(sh.verifyAndRepairDebate({
    turns: [
      { zone: 'outbound', text: '출고 이월 물량이 밀려서 바로 지원이 필요합니다.' },
      { zone: 'inbound', text: '입고 하차는 마무리 단계라 여유가 있습니다.' },
      { zone: 'packaging', text: '포장도 대기 상태라 지원 가능합니다.' }
    ],
    verdict: { headline: '출고에 우선 지원을 투입하겠습니다.', primaryZone: 'outbound', actions: ['- 1순위: 출고 지원', '1순위: 출고 지원', '2순위: 잔여 확인'] }
  }, state, 'warning', {}, [], 'v11-test'));
  assert.deepEqual(rDup.verdict.actions, ['1순위: 출고 지원', '2순위: 잔여 확인'], '액션 중복·기호 정제 결과가 다르다: ' + JSON.stringify(rDup.verdict.actions));
  assert.ok(rDup._verification.repairs.some(x => /결론 실행안 중복·기호 정제/.test(x)), '액션 정제 기록이 없다: ' + JSON.stringify(rDup._verification.repairs));

  /* (3) 액션 4개 → 3개 캡 */
  const rCap = plain(sh.verifyAndRepairDebate({
    turns: [
      { zone: 'outbound', text: '출고 흐름은 정상적으로 돌아가고 있습니다.' },
      { zone: 'inbound', text: '입고 물량은 예정대로 들어오고 있습니다.' },
      { zone: 'packaging', text: '포장은 대기 상태로 준비되어 있습니다.' }
    ],
    verdict: { headline: '네 구역을 순서대로 확인하겠습니다.', primaryZone: 'outbound', actions: ['1순위: 출고 지원', '2순위: 입고 확인', '3순위: 포장 정리', '4순위: 환경 점검'] }
  }, state, 'warning', {}, [], 'v11-test'));
  assert.equal(rCap.verdict.actions.length, 3, '액션이 3개로 캡되지 않았다: ' + JSON.stringify(rCap.verdict.actions));
  assert.deepEqual(rCap.verdict.actions, ['1순위: 출고 지원', '2순위: 입고 확인', '3순위: 포장 정리'], '액션 캡 결과가 다르다: ' + JSON.stringify(rCap.verdict.actions));
  noOutside(w);
  quietWindow.stop(w);
});

/* ─────────────── ⑤ Patch 4 ─────────────── */
test('⑤ diagnose() 2구역 집중지원 예상 이월·감소폭(carryReduction2) 및 통합 운영 준비도(shiftReadiness, 5~100)', async () => {
  const { w, errors } = await load();
  assert.deepEqual(errors, [], errors.join(' | '));
  const sh = w.jisuQuotaShield;

  const p11 = plain(sh.diagnose({
    totals: { total: 36, done: 1, working: 0, carried: 5, pending: 30, remaining: 35 },
    zones: [
      { key: 'outbound', label: '출고', total: 34, done: 1, working: 0, pending: 28, carried: 5, items: [{ text: 'L1 18 TON', status: '이월', urgent: true, carryCount: 2 }] },
      { key: 'environment', label: '환경', total: 2, done: 2, working: 0, pending: 0, carried: 0, items: [] }
    ]
  }));
  assert.ok(p11.reallocation, '지원 가능한 유휴 구역이 있는데 reallocation 이 없다');
  assert.equal(typeof p11.shiftReadiness, 'number', 'shiftReadiness 가 숫자가 아니다');
  assert.ok(Number.isInteger(p11.shiftReadiness) && p11.shiftReadiness >= 5 && p11.shiftReadiness <= 100, 'shiftReadiness 범위 이상: ' + p11.shiftReadiness);
  assert.equal(typeof p11.projectedCarryAfterAssist2, 'number', 'projectedCarryAfterAssist2 가 숫자가 아니다');
  assert.equal(typeof p11.carryReduction2, 'number', 'carryReduction2 가 숫자가 아니다');
  assert.ok(Number.isInteger(p11.projectedCarryAfterAssist2) && p11.projectedCarryAfterAssist2 >= 0, 'projectedCarryAfterAssist2 범위 이상: ' + p11.projectedCarryAfterAssist2);
  assert.ok(p11.projectedCarryAfterAssist2 <= p11.projectedCarryAfterAssist, '2구역 지원 후 이월이 1구역 지원 후보다 크다');
  assert.equal(p11.carryReduction2, Math.max(0, p11.projectedCarryCount - p11.projectedCarryAfterAssist2), 'carryReduction2 계산이 다르다');
  assert.ok(p11.carryReduction2 >= p11.carryReduction, '2구역 지원 감소폭이 1구역 지원보다 작다');
  assert.ok(p11.carryReduction2 <= p11.projectedCarryCount, 'carryReduction2 가 예상 이월보다 크다');
  /* shiftReadiness 공식 — 합의점수 - 긴급 감점(12/5/0) - 연쇄 영향(최대 10) */
  const urgencyPenalty = p11.deadlineUrgency === 'critical' ? 12 : (p11.deadlineUrgency === 'watch' ? 5 : 0);
  const expReady = Math.max(5, Math.min(100, Math.round(p11.council.consensusScore - urgencyPenalty - Math.min(10, p11.rippleAffectedCount * 2))));
  assert.equal(p11.shiftReadiness, expReady, 'shiftReadiness 계산이 공식과 다르다: ' + p11.shiftReadiness + ' vs ' + expReady);

  /* 대기 물량이 없는 경우 — 이월 0, 감소폭 0 */
  const pIdle = plain(sh.diagnose({ totals: { total: 2, done: 2, working: 0, carried: 0, pending: 0, remaining: 0 }, zones: [{ key: 'outbound', label: '출고', total: 2, done: 2, working: 0, pending: 0, carried: 0, items: [] }] }));
  assert.equal(pIdle.projectedCarryCount, 0); assert.equal(pIdle.projectedCarryAfterAssist2, 0);
  assert.equal(pIdle.carryReduction2, 0);
  assert.ok(pIdle.shiftReadiness >= 5 && pIdle.shiftReadiness <= 100, '유휴 스냅샷 shiftReadiness 범위 이상: ' + pIdle.shiftReadiness);
  noOutside(w);
  quietWindow.stop(w);
});

/* ─────────────── ⑥ Patch 5-A / 5-B ─────────────── */
test('⑥ selfAudit 23종 23/23 PASS(㉒·㉓) · status() 2026.12.27-si-v13 + v11Features 6종 + v3~v10·llm·selfImprove 유지', async () => {
  const { w, errors } = await load();
  assert.deepEqual(errors, [], errors.join(' | '));
  const sh = w.jisuQuotaShield;

  const audit = plain(sh.selfAudit());
  assert.equal(audit.total, 29, '자가진단 항목 수가 23이 아니다: ' + audit.total);
  assert.equal(audit.failed, 0, '자가진단 실패: ' + JSON.stringify((audit.checks || []).filter(c => !c.ok)));
  assert.equal(audit.passed, 29, '자가진단 통과 수가 23이 아니다: ' + audit.passed);
  const ids = (audit.checks || []).map(c => c.id);
  const expected = ['next-week-weekday', 'paren-fraction-not-date', 'batch-paren-fraction', 'batch-next-week-weekday', 'batch-relative-dates', 'batch-date-range-14cap', 'batch-initials-zone', 'batch-correction-learning', 'batch-inner-duplicate', 'batch-unit-normalize', 'ui-single-save-button', 'auto-ai-local-fallback', 'failure-log-fields', 'si-reallocation-consistency', 'debate-sv-repair', 'chief-move-noop-and-newtarget', 'batch-bag-kg-near-dupe', 'chief-zero-underreport-guard', 'si-v9-projected-carry-and-topcheck', 'chief-action-dedupe-and-done-guard', 'si-v10-carry-reduction-and-primary-zone', 'chief-followup-and-pct-guard', 'si-v11-assist2-and-readiness', 'chief-multiturn-and-compound', 'batch-multizone-and-serial-guard', 'mail-clean-signals-fingerprint', 'chief-zone-count-and-assist2-surface', 'chief-zone-carry-and-optimism-guard', 'si-v13-concentration-margin-and-batch-clean'];
  expected.forEach(id => assert.ok(ids.includes(id), '자가진단 항목 누락: ' + id + ' / ' + JSON.stringify(ids)));
  const c22 = audit.checks.find(c => c.id === 'chief-followup-and-pct-guard');
  assert.equal(c22.ok, true, '㉒ 실패: ' + c22.detail);
  assert.match(c22.detail, /warn=true, fu=2/, '㉒ 상세가 다르다: ' + c22.detail);
  const c23 = audit.checks.find(c => c.id === 'si-v11-assist2-and-readiness');
  assert.equal(c23.ok, true, '㉓ 실패: ' + c23.detail);
  assert.match(c23.detail, /ready=\d+ \/ red2=\d+/, '㉓ 상세가 다르다: ' + c23.detail);
  assert.ok(audit.lessons.some(l => /carryReduction2.*shiftReadiness/.test(l)), 'v11 교훈이 없다: ' + JSON.stringify(audit.lessons));
  assert.ok(audit.lessons.some(l => /진행률\(%\) 환각·후속질문 중복/.test(l)), 'v11 교훈(진행률)이 없다: ' + JSON.stringify(audit.lessons));
  assert.ok(audit.lessons.some(l => /carryReduction.*velocityGap.*primaryZone/.test(l)), 'v10 교훈이 사라졌다');
  assert.ok(audit.lessons.some(l => /move_work는 newTarget으로 정규화/.test(l)), 'v8 교훈이 사라졌다');

  const st = plain(sh.status());
  assert.equal(st.engineVersion, '2026.12.27-si-v13', '엔진 버전이 si-v11 이 아니다: ' + st.engineVersion);
  assert.deepEqual(st.v11Features, ['chief-followup-dedupe-and-pct-guard', 'batch-pallet-box-set-norm', 'debate-action-norm-and-quote-strip', 'si-assist2-carry-and-shift-readiness', 'unified-v11-audit-tags', 'self-audit-23-checks'], 'v11 기능 목록이 다르다: ' + JSON.stringify(st.v11Features));
  assert.deepEqual(st.v10Features, ['chief-action-dedupe-and-done-guard', 'batch-bullet-strip-and-drum-roll-norm', 'debate-primary-zone-repair', 'si-carry-reduction-and-velocity-gap', 'unified-v10-audit-tags', 'self-audit-21-checks'], 'v10Features 유지 실패');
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

/* ─────────────── ⑦ Patch 6-A ─────────────── */
test('⑦ 비서실장 fallbackSelfAI — 준비도·건강도·2구역 지원·집중 지원 직결 라우팅 + 폴백 감사 태그 super-intel-v13', async () => {
  const calls = [];
  const { w, errors } = await load({ 'jisu-chief-gemini-key': 'TEST_KEY' }, (u) => {
    if (/generateContent/.test(u)) { calls.push(u); return Promise.resolve({ ok: false, status: 401, json: () => Promise.resolve({ error: { message: 'API key not valid' } }) }); }
    return Promise.resolve({ ok: false, status: 429, json: () => Promise.resolve({ error: { message: 'quota' } }) });
  });
  assert.deepEqual(errors, [], errors.join(' | '));
  const sh = w.jisuQuotaShield;
  for (const q of ['지금 준비도 알려줘', '구역 건강도 어때?', '2구역 지원 가능해?', '집중 지원 필요해?', '초지능 전체 진단해줘']) {
    const okAsk = await w.jisuChief.ask(q);
    await sleep(250);
    assert.equal(okAsk, true, '질의 응답이 중단됐다: ' + q);
    const logs = plain(sh.auditLog()).filter(l => l.channel === 'chief');
    assert.ok(logs.length >= 1, '비서실장 감사 로그가 없다: ' + q);
    assert.equal(logs[logs.length - 1].engine, 'super-intel-v13', '비서실장 감사 태그가 v11 이 아니다(' + q + '): ' + JSON.stringify(logs.slice(-1)));
  }
  assert.ok(calls.length >= 1, 'Gemini 호출이 없었다');
  noOutside(w);
  quietWindow.stop(w);
});

/* ─────────────── ⑧ Patch 6-B ─────────────── */
test('⑧ 자유대화 buildLocalFallback — interject·patrol·일반 폴백 감사 태그가 모두 super-intel-v13 이다', async () => {
  const { w, errors } = await load({ 'jisu-gemini-key': 'TEST_KEY' });
  assert.deepEqual(errors, [], errors.join(' | '));
  const sh = w.jisuQuotaShield;
  const d = w.__jisuZoneDebate;
  const state = d.collectZoneState();
  for (const tt of ['interject', 'patrol', 'warning']) {
    const out = plain(d.buildLocalFallback(state, tt));
    assert.ok(out && Array.isArray(out.turns) && out.turns.length >= 3, tt + ' 폴백 턴이 부족하다');
    const logsDb = plain(sh.auditLog()).filter(l => l.channel === 'debate');
    assert.equal(logsDb[logsDb.length - 1].engine, 'super-intel-v13', tt + ' 감사 태그가 v13 이 아니다: ' + JSON.stringify(logsDb.slice(-1)));
    assert.equal(typeof out.verdict.primaryZone, 'string', tt + ' 폴백 결론 primaryZone 이 없다');
  }
  noOutside(w);
  quietWindow.stop(w);
});
