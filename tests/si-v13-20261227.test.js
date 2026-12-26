// 실행: NODE_PATH=node_modules node --test tests/si-v13-20261227.test.js
// 2026-12-27 수뽕 님 승인 "v13 패치 6개 블록을 반영하고 pageerror 0 전수 검증 후 배포해 주세요."
//   첨부 `Posco M Jisu 초지능 자가검증 업데이트 패치 20261227-14bdd5890aaa407281a45a784e1cecc3.md` (2026.12.27-si-v13, 6블록)
//   ① 소스 사양 — Patch 1~6 앵커 + engineVersion '2026.12.27-si-v13' + v13Features 6종 + 기존 v3~v12·llm·selfImprove 유지 + 보존 규칙
//   ② Patch 1 — verifyAndRepairChief: 구역별 이월 건수 교차검증(-7점) + 미완료/이월 잔존 시 허위 낙관 환각 차단(-10점)
//   ③ Patch 2 — verifyAndRepairBatch: 포/통/캔→BAG/DRUM/CAN · 미닫힘 괄호 자동 보정 · '---' 등 유령 항목 제거
//   ④ Patch 3 — runSuperIntelligence: bottleneckSharePct · deadlineMarginMin · dispatchStrategy(focus-single/parallel-split/steady-monitor)
//   ⑤ Patch 4 — selfAudit 29종 29/29 PASS(㉘·㉙ 포함)
//   ⑥ Patch 5 — status().engineVersion === '2026.12.27-si-v13' · v13Features · 기존 llm·selfImprove 계약 유지
//   ⑦ Patch 6 — 병목 집중·마감 여유·투입 전략·골든타임 질의 super-intel-v13 직결 라우팅
//   ⑧ 자유대화 감사 태그 통일 — verifyAndRepairDebate 3곳(interject·patrol·shRaw) super-intel-v13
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
      w.localStorage.setItem('jisu-admin-session-v1', JSON.stringify({ role: 'admin', id: '7777', sid: 'si-v13', device: 'desktop', at: Date.now() }));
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
test('① si-v13 소스 사양 — engineVersion 2026.12.27-si-v13 · v13Features 6종 · v3~v12·llm·selfImprove·보존 규칙 유지', () => {
  const must = [
    /* Patch 1 */
    [/\/\* 2026-12-27 자가검증 v13 — 구역별 이월 건수 교차검증 \*\//, 'Patch 1 구역별 이월 주석'],
    [/var mzCar = replyZ\.match\(new RegExp\(escL \+ '\\\\s\*\(\?:구역\)\?\\\\s\*\(\?:은\|는\|이\|가\|:\)\?\\\\s\*이월\\\\s\*\(\?:작업\|건수\)\?\\\\s\*\(\?:은\|는\|이\|가\|:\)\?\\\\s\*\(\\\\d\+\)\\\\s\*건'\)\);/, 'Patch 1 구역 이월 정규식'],
    [/warnings\.push\('구역 ' \+ zl \+ ' 이월 건수\(' \+ zCar \+ '건\)와 응답 이월\(' \+ cCar \+ '건\) 불일치'\);\s*\n\s*score -= 7;/, 'Patch 1 구역 이월 불일치 -7점'],
    [/\/\* 2026-12-27 자가검증 v13 — 미완료\/이월이 남아 있는데/, 'Patch 1 낙관 환각 차단 주석'],
    [/warnings\.push\('미완료 ' \+ actualRemAll \+ '건 잔존 상태에서 전체 완료\/잔여 없음 낙관 환각 감지'\);/, 'Patch 1 전체 완료 낙관 환각 경고'],
    [/warnings\.push\('실제 이월 ' \+ actualCarAll \+ '건 잔존 상태에서 이월 없음 낙관 환각 감지'\);/, 'Patch 1 이월 없음 낙관 환각 경고'],
    [/if\(actualRemAll > 0 && \/\(\?:전\\s\*구역\|전체\|모든\\s\*작업\)\\s\*\(\?:모두\\s\*\)\?\(\?:완료\|마감\\s\*완료\)\|남은\\s\*작업\(\?:이\|은\)\?\\s\*\(\?:전혀\\s\*\)\?없\/\.test\(replyZ\)\)\{[\s\S]{0,140}score -= 10;/, 'Patch 1 낙관 환각 -10점'],
    /* Patch 2 */
    [/\/\* 2026-12-26 자가검증 v11 \+ 2026-12-27 v13 — 선행 불릿·구두점·현장 단위\(포\/통\/캔\)·미닫힘 괄호·빈 유령 항목 상시 정제 \*\//, 'Patch 2 주석'],
    [/repairs\.push\('미닫힘 괄호 자동 보정'\);/, 'Patch 2 미닫힘 괄호 보정'],
    [/cleanedOut\.push\(it\);\s*\n\s*\}\);\s*\n\s*out = cleanedOut;/, 'Patch 2 cleanedOut 반영'],
    /* Patch 3 */
    [/\/\* 2026-12-27 초지능 v13 — 최상위 병목 집중도\(bottleneckSharePct\), 18:00 마감 여유\/초과 분\(deadlineMarginMin\), 투입 전략\(dispatchStrategy\) \*\//, 'Patch 3 주석'],
    [/var bottleneckSharePct = \(topBottleneck && sumTotalRisk > 0\)/, 'Patch 3 bottleneckSharePct'],
    [/var deadlineMarginMin = remItems <= 0\.1/, 'Patch 3 deadlineMarginMin'],
    [/var dispatchStrategy = !topBottleneck\s*\n\s*\? 'steady-monitor'\s*\n\s*: \(bottleneckSharePct >= 55 \? 'focus-single' : 'parallel-split'\);/, 'Patch 3 dispatchStrategy 분기'],
    [/deadlineMarginMin: deadlineMarginMin,\s*\n\s*bottleneckSharePct: bottleneckSharePct,\s*\n\s*dispatchStrategy: dispatchStrategy,/, 'Patch 3 반환 필드 3종'],
    [/잔여·이월 우선 점검\(리스크 집중도 ' \+ bottleneckSharePct \+ '%\)/, 'Patch 3 topCheck 집중도 표기'],
    /* Patch 4 */
    [/\/\* ㉘ 2026-12-27 초지능 v13 — 구역별 이월 건수 교차검증 & 미완료 잔존 시 전체 완료\/이월 없음 낙관 환각 차단 \*\//, 'selfAudit ㉘ 주석'],
    [/add\('chief-zone-carry-and-optimism-guard', hasZoneCar && hasOptRem,/, 'selfAudit ㉘ 항목'],
    [/\/\* ㉙ 2026-12-27 초지능 v13 — 병목 집중도·마감 마진·투입 전략 & 일괄처리 현장단위\(포\/통\/캔\)·유령항목 정제 \*\//, 'selfAudit ㉙ 주석'],
    [/add\('si-v13-concentration-margin-and-batch-clean', okSi13 && okB13,/, 'selfAudit ㉙ 항목'],
    [/구역별 완료·잔여·이월 건수는 구역 스냅샷과 교차검증하고 미완료 잔존 시 전체 완료 낙관 환각을 차단한다/, 'v13 교훈 1'],
    [/최상위 병목 집중도\(bottleneckSharePct\)·18시 마감 마진\(deadlineMarginMin\)으로 단일 집중 vs 분산 투입 전략을 자동 분기한다/, 'v13 교훈 2'],
    /* Patch 5 */
    [/engineVersion: '2026\.12\.27-si-v13'/, 'engineVersion si-v13'],
    [/v13Features: \['chief-zone-carry-and-optimism-guard', 'batch-korean-unit-and-ghost-filter', 'si-bottleneck-share-margin-strategy', 'chief-v13-strategy-direct-route', 'unified-v13-audit-tags', 'self-audit-29-checks'\]/, 'v13Features 6종'],
    [/v13Features: \[[^\n]+\],\s*\n\s*llmEnabled: isLocalLlmEnabled\(\),\s*\n\s*\/\* 2026-12-22 패치 5 After 블록에 빠진 기존 필드\(llm: localLlmState\) 복원 — 이전 상태 계약 유지 \*\/\s*\n\s*llm: localLlmState,/, 'Patch 5 보존 주석 + llm 계약'],
    /* Patch 6 */
    [/\/\* 2026-12-27 초지능 v13 — 원인·구역·브리핑 심층 질문은 deepChiefReply 직결 라우팅 \*\//, 'Patch 6 주석'],
    [/마감\\s\*\(확률\|예측\|시각\|여유\|마진\)\|예상\\s\*마감\|언제\\s\*끝\|이월\.\*줄\|속도\\s\*\(부족\|격차\)\|필요\\s\*속도\|준비도\|건강도\|병목\\s\*집중\|투입\\s\*전략\|골든타임\|2구역\\s\*지원/, 'Patch 6 직결 라우팅 정규식'],
    [/return Promise\.resolve\(verifyChief\(nlu, 'super-intel-v13', true\)\);/, 'Patch 6 nlu 라우팅 태그'],
    [/return Promise\.resolve\(verifyChief\(\{ reply: deepOut\.reply, actions: \[\], followups: deepOut\.followups \|\| \[\] \}, 'super-intel-v13', true\)\);/, 'Patch 6 deepChief 태그'],
    [/return verifyChief\(nlu, 'super-intel-v13', true\);\s*\n\s*\}\)\.catch\(function\(\)\{ return verifyChief\(nlu, 'super-intel-v13', true\); \}\);/, 'Patch 6 폴백 태그'],
    /* 2026-12-27 자유대화 감사 태그 통일 — verifyAndRepairDebate 3곳 super-intel-v13 */
    [/verifyAndRepairDebate\(interjectOut, state, triggerType, ZONE_PERSONA, longOverdueZones\(state\), 'super-intel-v13'\)/, '자유대화 interject 감사 태그 v13'],
    [/verifyAndRepairDebate\(patrolOut, state, triggerType, ZONE_PERSONA, longOverdueZones\(state\), 'super-intel-v13'\)/, '자유대화 patrol 감사 태그 v13'],
    [/verifyAndRepairDebate\(shRaw, state, triggerType, ZONE_PERSONA, longOverdueZones\(state\), 'super-intel-v13'\)/, '자유대화 일반 폴백 감사 태그 v13']
  ];
  /* Patch 2 현장 단위 정규화 3식 — 소스 문자열 그대로 존재 */
  [".replace(/(\\d+(?:[.,]\\d+)?)\\s*포(?=\\s|$|[,/)\\]])/g, '$1 BAG')",
   ".replace(/(\\d+(?:[.,]\\d+)?)\\s*통(?=\\s|$|[,/)\\]])/g, '$1 DRUM')",
   ".replace(/(\\d+(?:[.,]\\d+)?)\\s*캔(?=\\s|$|[,/)\\]])/g, '$1 CAN')"]
    .forEach(s => assert.ok(html.includes(s), 'Patch 2 단위 정규화 식이 없다: ' + s));
  assert.ok(html.includes("repairs.push('현장 단위 정규화(포/통/캔)');"), 'Patch 2 단위 정규화 repair 기록이 없다');
  assert.ok(html.includes("if(!cleaned || /^[\\d\\s\\-_/.,()]+$/.test(cleaned)){"), 'Patch 2 유령 항목 판별식이 없다');
  assert.ok(html.includes("repairs.push('내용 없는 유령 항목 제거');"), 'Patch 2 유령 항목 제거 repair 기록이 없다');
  must.forEach(([re, name]) => assert.ok(re.test(html), name + ' 가 없다'));
  assert.equal(/engineVersion: '2026\.12\.26-si-v12'/.test(html), false, '옛 엔진 버전(si-v12)이 engineVersion 에 남아 있다');
  assert.equal(/engineVersion: '2026\.12\.27-si-v13'/.test(html), true);
  assert.equal(/'super-intel-v12'/.test(html), false, '옛 자유대화 감사 태그(super-intel-v12)가 남아 있다');
  assert.equal((html.match(/verifyAndRepairDebate\([^\n]*, 'super-intel-v13'\)/g) || []).length, 3, 'verifyAndRepairDebate v13 감사 태그가 3곳이 아니다');
  /* 기존 계약 유지 */
  [[/v3Features: \['date-aware-batch-recall'/, 'v3Features'], [/v4Features: \['move-work-id-rebind'/, 'v4Features'],
    [/v5Features: \['self-improve-audit'/, 'v5Features'], [/v6Features: \['chronic-first-reallocation-order'/, 'v6Features'],
    [/v7Upgrade: '2026\.12\.19-si-v7',/, 'v7Upgrade'], [/v7Features: \['si-longest-match-and-undo'/, 'v7Features'],
    [/v8Features: \['chief-move-newtarget-and-noop-guard'/, 'v8Features'], [/v9Features: \['chief-zero-underreport-guard'/, 'v9Features'],
    [/v10Features: \['chief-action-dedupe-and-done-guard'/, 'v10Features'], [/v11Features: \['chief-followup-dedupe-and-pct-guard'/, 'v11Features'],
    [/v12Features: \['chief-multiturn-context-carry'/, 'v12Features'],
    [/llm: localLlmState,/, 'status().llm'], [/selfImprove: \{ learnedRules:/, 'status().selfImprove']]
    .forEach(([re, name]) => assert.ok(re.test(html), name + ' 유지 실패'));
  /* 보존 규칙 */
  assert.match(html, /JISU_AUTH_GATE/, '로그인 게이트 참조가 사라졌다');
  const row = html.slice(html.indexOf('id="cbCallRow"'), html.indexOf('<button type="button" class="cb-close"'));
  assert.equal((row.match(/🔊/g) || []).length, 1, '🔊 버튼이 1개가 아니다');
  assert.equal((row.match(/class="cb-live-btn/g) || []).length, 2, '통화 줄 버튼은 2개여야 한다');
  assert.equal((html.match(/<style/gi) || []).length, (html.match(/<\/style>/gi) || []).length, '<style> 태그 균형이 깨졌다');
});

/* ─────────────── ② Patch 1 ─────────────── */
test('② verifyAndRepairChief v13 — 구역별 이월 교차검증(-7점) + 미완료/이월 잔존 시 허위 낙관 환각 차단(-10점)', async () => {
  const { w, errors } = await load();
  assert.deepEqual(errors, [], errors.join(' | '));
  const sh = w.jisuQuotaShield;
  const snap = {
    totals: { total: 8, done: 2, working: 1, carried: 2, pending: 4, remaining: 6 },
    zones: [
      { key: 'outbound', label: '출고', total: 5, done: 1, working: 0, pending: 2, carried: 2, items: [{ text: 'L1 18 TON', status: '이월', urgent: true, carryCount: 2 }] },
      { key: 'inbound', label: '입고', total: 3, done: 1, working: 1, pending: 2, carried: 0, items: [] }
    ]
  };
  const fix = (reply) => plain(sh.verifyAndRepairChief({ reply: reply, actions: [] }, '이월 확인', snap, 'v13-test'));

  /* (1) 구역 이월 축소 환각 — 출고 이월 2건인데 0건 → 경고(-7) */
  const rZero = fix('출고 이월 0건입니다.');
  assert.ok(rZero._verification.warnings.some(x => /구역 출고 이월 건수\(2건\)와 응답 이월\(0건\) 불일치/.test(x)), JSON.stringify(rZero._verification.warnings));
  assert.equal(rZero._verification.score, 93, '구역 이월 감점(-7)이 다르다: ' + rZero._verification.score);

  /* (2) 정확한 구역 이월 보고는 무경고 · 100점 */
  const rOk = fix('출고 이월 2건입니다.');
  assert.equal(rOk._verification.warnings.length, 0, '정확한 이월 보고에 경고가 붙었다: ' + JSON.stringify(rOk._verification.warnings));
  assert.equal(rOk._verification.score, 100);

  /* (3) 구역 이월 과대 — 2건인데 5건 → |차|≥2 경고(-7) */
  const rOver = fix('출고 이월 5건입니다.');
  assert.ok(rOver._verification.warnings.some(x => /구역 출고 이월 건수\(2건\)와 응답 이월\(5건\) 불일치/.test(x)), JSON.stringify(rOver._verification.warnings));
  assert.equal(rOver._verification.score, 93);

  /* (4) 이월 없는 구역(입고 0건)인데 이월 1건이라 주장 → 경고(-7) */
  const rInb = fix('입고 이월 1건입니다.');
  assert.ok(rInb._verification.warnings.some(x => /구역 입고 이월 건수\(0건\)와 응답 이월\(1건\) 불일치/.test(x)), JSON.stringify(rInb._verification.warnings));
  assert.equal(rInb._verification.score, 93);

  /* (5) 미완료 6건 잔존인데 "전 구역 모두 완료" → 낙관 환각 (-10) */
  const rOpt1 = fix('전 구역 모두 완료되었습니다.');
  assert.ok(rOpt1._verification.warnings.some(x => /미완료 6건 잔존 상태에서 전체 완료\/잔여 없음 낙관 환각 감지/.test(x)), JSON.stringify(rOpt1._verification.warnings));
  assert.equal(rOpt1._verification.score, 90, '낙관 환각 감점(-10)이 다르다: ' + rOpt1._verification.score);

  /* (6) "남은 작업이 없습니다" 변형도 차단 (-10) */
  const rOpt2 = fix('남은 작업이 없습니다.');
  assert.ok(rOpt2._verification.warnings.some(x => /낙관 환각 감지/.test(x)), JSON.stringify(rOpt2._verification.warnings));
  assert.equal(rOpt2._verification.score, 90);

  /* (7) 실제 이월 2건 잔존인데 "이월은 없습니다" → 낙관 환각 (-10) */
  const rOpt3 = fix('이월은 없습니다.');
  assert.ok(rOpt3._verification.warnings.some(x => /실제 이월 2건 잔존 상태에서 이월 없음 낙관 환각 감지/.test(x)), JSON.stringify(rOpt3._verification.warnings));
  assert.equal(rOpt3._verification.score, 90);

  /* (8) selfAudit ㉘ 와 같은 복합 환각 문장 — 구역 이월(-7) + 전체 완료(-10) + 이월 없음(-10) = 73점 */
  const rBoth = fix('출고 이월 0건이며 전 구역 모두 완료되어 이월이 없습니다.');
  assert.ok(rBoth._verification.warnings.some(x => /구역 출고 이월 건수\(2건\)와 응답 이월\(0건\) 불일치/.test(x)), JSON.stringify(rBoth._verification.warnings));
  assert.ok(rBoth._verification.warnings.some(x => /미완료 6건 잔존 상태에서 전체 완료\/잔여 없음 낙관 환각 감지/.test(x)), JSON.stringify(rBoth._verification.warnings));
  assert.ok(rBoth._verification.warnings.some(x => /실제 이월 2건 잔존 상태에서 이월 없음 낙관 환각 감지/.test(x)), JSON.stringify(rBoth._verification.warnings));
  assert.equal(rBoth._verification.score, 73, '복합 환각 점수가 다르다: ' + rBoth._verification.score);

  /* (9) 실제로 전부 완료(잔여 0·이월 0)면 같은 문장도 오경고 없음 */
  const snapDone = {
    totals: { total: 2, done: 2, working: 0, carried: 0, pending: 0, remaining: 0 },
    zones: [{ key: 'outbound', label: '출고', total: 2, done: 2, working: 0, pending: 0, carried: 0, items: [] }]
  };
  const rDone = plain(sh.verifyAndRepairChief({ reply: '전 구역 모두 완료되었습니다. 이월은 없습니다.', actions: [] }, '완료 확인', snapDone, 'v13-test'));
  assert.equal(rDone._verification.warnings.length, 0, '실제 완료 상태에 오경고: ' + JSON.stringify(rDone._verification.warnings));
  assert.equal(rDone._verification.score, 100);
  noOutside(w);
  quietWindow.stop(w);
});

/* ─────────────── ③ Patch 2 ─────────────── */
test('③ verifyAndRepairBatch v13 — 포/통/캔→BAG/DRUM/CAN · 미닫힘 괄호 자동 보정 · "---" 등 유령 항목 제거', async () => {
  const { w, errors } = await load();
  assert.deepEqual(errors, [], errors.join(' | '));
  const sh = w.jisuQuotaShield;

  /* (1) 현장 단위 정규화 + 미닫힘 괄호 보정 + 유령 항목 제거 (selfAudit ㉙ 입력과 동일) */
  const b1 = plain(sh.verifyAndRepairBatch([
    { date: KST, kind: 'work', target: 'inbound', text: '바인더 5포 (1/2' },
    { date: KST, kind: 'work', target: 'pitch', text: '오일 2통' },
    { date: KST, kind: 'work', target: 'inbound', text: '---' }
  ], '', 'v13-test'));
  const t1 = b1.items.map(x => x.text);
  assert.deepEqual(t1, ['바인더 5 BAG (1/2)', '오일 2 DRUM'], '단위·괄호·유령 정제 결과: ' + JSON.stringify(t1));
  assert.equal(b1.items.length, 2, '유령 항목이 남았다: ' + JSON.stringify(b1.items));
  assert.ok((b1.verification.repairs || []).some(x => /현장 단위 정규화\(포\/통\/캔\)/.test(x)), JSON.stringify(b1.verification.repairs));
  assert.ok((b1.verification.repairs || []).some(x => /미닫힘 괄호 자동 보정/.test(x)), JSON.stringify(b1.verification.repairs));
  assert.ok((b1.verification.repairs || []).some(x => /내용 없는 유령 항목 제거/.test(x)), JSON.stringify(b1.verification.repairs));

  /* (2) 캔→CAN · 숫자·기호만 남은 유령((1/2) · 12 - 3)도 제거 · 괄호는 1~2개만 보정 */
  const b2 = plain(sh.verifyAndRepairBatch([
    { date: KST, kind: 'work', target: 'inbound', text: '페인트 3캔' },
    { date: KST, kind: 'work', target: 'inbound', text: '(1/2)' },
    { date: KST, kind: 'work', target: 'inbound', text: '12 - 3' },
    { date: KST, kind: 'work', target: 'outbound', text: 'L1 18 TON (긴급' }
  ], '', 'v13-test'));
  const t2 = b2.items.map(x => x.text);
  assert.ok(t2.includes('페인트 3 CAN'), '캔→CAN 누락: ' + JSON.stringify(t2));
  assert.ok(t2.includes('L1 18 TON (긴급)'), '미닫힘 괄호 1개 보정 누락: ' + JSON.stringify(t2));
  assert.equal(t2.includes('(1/2)'), false, '분수만 남은 유령이 남았다: ' + JSON.stringify(t2));
  assert.equal(t2.includes('12 - 3'), false, '숫자·기호만 남은 유령이 남았다: ' + JSON.stringify(t2));
  assert.equal(b2.items.length, 2, '유령 제거 후 항목 수: ' + JSON.stringify(t2));

  /* (3) 괄호가 3개 이상 열린 상태는 자동 보정하지 않는다(보정 범위 1~2개) */
  const b3 = plain(sh.verifyAndRepairBatch([
    { date: KST, kind: 'work', target: 'inbound', text: '사각박스 640 EA (((' }
  ], '', 'v13-test'));
  assert.equal(b3.items.length, 1);
  assert.equal(b3.items[0].text, '사각박스 640 EA (((', '괄호 3개 미닫힘을 임의 보정했다: ' + b3.items[0].text);
  assert.equal((b3.verification.repairs || []).some(x => /미닫힘 괄호 자동 보정/.test(x)), false);

  /* (4) 단위 표기가 공백·쉼표·괄호 뒤일 때만 정규화 — 단어 안 '포'는 건드리지 않는다 */
  const b4 = plain(sh.verifyAndRepairBatch([
    { date: KST, kind: 'work', target: 'inbound', text: '포장 2 LOT' },
    { date: KST, kind: 'work', target: 'outbound', text: 'L1 18 TON' }
  ], '', 'v13-test'));
  const t4 = b4.items.map(x => x.text);
  assert.ok(t4.includes('포장 2 LOT'), '단어 안 글자를 오변환: ' + JSON.stringify(t4));
  assert.ok(t4.includes('L1 18 TON'), JSON.stringify(t4));

  /* (5) 정제 후에도 점수가 60~100 범위이고 감사 기록이 남는다 */
  assert.ok(b1.verification.score >= 60 && b1.verification.score <= 100, 'batch score: ' + b1.verification.score);
  const logs = plain(sh.auditLog()).filter(l => l.channel === 'batch');
  assert.ok(logs.length >= 1, 'batch 감사 로그가 없다');
  noOutside(w);
  quietWindow.stop(w);
});

/* ─────────────── ④ Patch 3 ─────────────── */
test('④ runSuperIntelligence v13 — bottleneckSharePct · deadlineMarginMin · dispatchStrategy(focus-single/parallel-split/steady-monitor)', async () => {
  const { w, errors } = await load();
  assert.deepEqual(errors, [], errors.join(' | '));
  const sh = w.jisuQuotaShield;

  /* (1) 단일 구역 집중 — selfAudit ㉙ 스냅샷: 출고만 리스크 → focus-single · 집중도 ≥ 55% */
  const d1 = plain(sh.diagnose({
    totals: { total: 10, done: 3, working: 1, carried: 2, pending: 4, remaining: 7 },
    zones: [
      { key: 'outbound', label: '출고', total: 6, done: 1, working: 0, pending: 3, carried: 2, items: [{ text: 'L1 18 TON', status: '이월', urgent: true, carryCount: 2 }] },
      { key: 'environment', label: '환경', total: 4, done: 2, working: 0, pending: 0, carried: 0, items: [] }
    ]
  }));
  assert.equal(typeof d1.bottleneckSharePct, 'number', 'bottleneckSharePct 가 없다');
  assert.equal(typeof d1.deadlineMarginMin, 'number', 'deadlineMarginMin 이 없다');
  assert.ok(d1.bottleneckSharePct >= 55, '집중도가 55% 미만: ' + d1.bottleneckSharePct);
  assert.equal(d1.dispatchStrategy, 'focus-single', '단일 집중인데 전략이 다르다: ' + d1.dispatchStrategy);
  assert.match(d1.topCheck, /리스크 집중도 \d+%/, 'topCheck 집중도 표기 누락: ' + d1.topCheck);
  assert.ok(isFinite(d1.deadlineMarginMin), 'deadlineMarginMin: ' + d1.deadlineMarginMin);
  /* 리스크 보유 구역이 출고 하나뿐이므로 집중도는 100% */
  assert.equal(d1.bottleneckSharePct, 100, '단일 리스크 구역인데 집중도가 100%가 아니다: ' + d1.bottleneckSharePct);

  /* (2) 두 구역 분산 리스크 — 최상위 집중도 55% 미만(53%) → parallel-split */
  const d2 = plain(sh.diagnose({
    totals: { total: 10, done: 2, working: 0, carried: 4, pending: 4, remaining: 8 },
    zones: [
      { key: 'outbound', label: '출고', total: 5, done: 1, working: 0, pending: 2, carried: 2, items: [{ text: 'L1 18 TON', status: '이월', urgent: true, carryCount: 2 }] },
      { key: 'pitch', label: '피치', total: 5, done: 1, working: 0, pending: 2, carried: 2, items: [{ text: '피치 2통', status: '이월', urgent: true, carryCount: 2 }] }
    ]
  }));
  assert.equal(d2.bottleneckSharePct, 53, '분산 집중도가 다르다: ' + d2.bottleneckSharePct);
  assert.equal(d2.dispatchStrategy, 'parallel-split', '분산 리스크인데 전략이 다르다(share=' + d2.bottleneckSharePct + '): ' + d2.dispatchStrategy);
  assert.ok(d2.bottleneckSharePct < 55, '분산인데 집중도가 55% 이상: ' + d2.bottleneckSharePct);
  assert.ok(d2.top3.length === 2 && Math.round((d2.top3[0].totalRisk / (d2.top3[0].totalRisk + d2.top3[1].totalRisk)) * 100) <= 53);

  /* (3) 리스크 없는 균형 상태 — 최상위 병목 없음 → steady-monitor · 집중도 0 · 마감 마진은 남은 근무시간(분) */
  const d3 = plain(sh.diagnose({
    totals: { total: 4, done: 4, working: 0, carried: 0, pending: 0, remaining: 0 },
    zones: [{ key: 'outbound', label: '출고', total: 4, done: 4, working: 0, pending: 0, carried: 0, items: [] }]
  }));
  assert.equal(d3.dispatchStrategy, 'steady-monitor', '리스크 없음인데 전략이 다르다: ' + d3.dispatchStrategy);
  assert.equal(d3.bottleneckSharePct, 0, '리스크 없는데 집중도가 0이 아니다: ' + d3.bottleneckSharePct);
  assert.equal(d3.deadlineMarginMin, Math.round(d3.remainHrs * 60), '잔여 0일 때 마감 마진 = 남은 근무시간(분): ' + d3.deadlineMarginMin);
  assert.equal(typeof d3.dispatchStrategy, 'string');

  /* (4) 마감 마진 공식 — remItems(pending 4 + carried 2 + working 1×0.4 = 6.4)가 남아 있으면 (남은시간 - 잔여/유효속도)×60 분 */
  assert.equal(d1.deadlineMarginMin, Math.round((d1.remainHrs - (6.4 / Math.max(0.25, d1.curVelocity))) * 60), '마감 마진 공식이 다르다(remainHrs=' + d1.remainHrs + ', curVel=' + d1.curVelocity + '): ' + d1.deadlineMarginMin);
  assert.ok(d1.deadlineMarginMin > 0 && d1.deadlineMarginMin < Math.round(d1.remainHrs * 60), '잔여가 있으면 마감 마진은 남은 근무시간보다 작아야 한다: ' + d1.deadlineMarginMin);
  noOutside(w);
  quietWindow.stop(w);
});

/* ─────────────── ⑤ Patch 4 ─────────────── */
test('⑤ selfAudit 29종 29/29 PASS — ㉘ chief-zone-carry-and-optimism-guard · ㉙ si-v13-concentration-margin-and-batch-clean 포함', async () => {
  const { w, errors } = await load();
  assert.deepEqual(errors, [], errors.join(' | '));
  const sh = w.jisuQuotaShield;
  const audit = plain(sh.selfAudit());
  assert.equal(audit.total, 29, '자가진단 항목 수가 29가 아니다: ' + audit.total);
  assert.equal(audit.failed, 0, '자가진단 실패: ' + JSON.stringify((audit.checks || []).filter(c => !c.ok)));
  assert.equal(audit.passed, 29);
  const ids = audit.checks.map(c => c.id);
  ['chief-zone-carry-and-optimism-guard', 'si-v13-concentration-margin-and-batch-clean'].forEach(id => assert.ok(ids.includes(id), '자가진단 항목 누락: ' + id));
  const c28 = audit.checks.find(c => c.id === 'chief-zone-carry-and-optimism-guard');
  assert.equal(c28.ok, true, '㉘ 실패: ' + c28.detail);
  assert.match(c28.detail, /zoneCar=true \/ opt=true/, '㉘ detail: ' + c28.detail);
  const c29 = audit.checks.find(c => c.id === 'si-v13-concentration-margin-and-batch-clean');
  assert.equal(c29.ok, true, '㉙ 실패: ' + c29.detail);
  assert.match(c29.detail, /share=\d+% \/ strat=focus-single \/ b=바인더 5 BAG \(1\/2\) \| 오일 2 DRUM/, '㉙ detail: ' + c29.detail);
  /* 이전 v12 항목 ㉔~㉗ 도 그대로 통과·유지 */
  ['chief-multiturn-and-compound', 'batch-multizone-and-serial-guard', 'mail-clean-signals-fingerprint', 'chief-zone-count-and-assist2-surface'].forEach(id => {
    const c = audit.checks.find(x => x.id === id);
    assert.ok(c && c.ok === true, 'v12 항목 유지 실패: ' + id + ' ' + JSON.stringify(c));
  });
  /* 교훈 29종 확장 반영 */
  assert.ok(audit.lessons.some(l => /구역별 완료·잔여·이월 건수는 구역 스냅샷과 교차검증/.test(l)), 'v13 교훈(구역 이월) 누락');
  assert.ok(audit.lessons.some(l => /bottleneckSharePct.*deadlineMarginMin.*투입 전략/.test(l)), 'v13 교훈(병목 집중도·마감 마진) 누락');
  assert.ok(audit.lessons.some(l => /carryReduction2.*shiftReadiness/.test(l)), 'v11 교훈 유지 실패');
  assert.ok(audit.lessons.some(l => /메일 본문은 인용문·서명·HTML을 제거/.test(l)), 'v12 교훈 유지 실패');
  noOutside(w);
  quietWindow.stop(w);
});

/* ─────────────── ⑥ Patch 5 ─────────────── */
test('⑥ status() — engineVersion 2026.12.27-si-v13 · v13Features 6종 · llm·selfImprove·v3~v12 계약 유지', async () => {
  const { w, errors } = await load();
  assert.deepEqual(errors, [], errors.join(' | '));
  const sh = w.jisuQuotaShield;
  const st = plain(sh.status());
  assert.equal(st.engineVersion, '2026.12.27-si-v13');
  assert.deepEqual(st.v13Features, ['chief-zone-carry-and-optimism-guard', 'batch-korean-unit-and-ghost-filter', 'si-bottleneck-share-margin-strategy', 'chief-v13-strategy-direct-route', 'unified-v13-audit-tags', 'self-audit-29-checks']);
  assert.equal(st.v12Features.length, 8); assert.equal(st.v11Features.length, 6); assert.equal(st.v10Features.length, 6);
  assert.equal(st.v9Features.length, 6); assert.equal(st.v8Features.length, 5); assert.equal(st.v7Features.length, 5);
  assert.equal(st.v6Features.length, 6); assert.equal(st.v5Features.length, 10); assert.equal(st.v4Features.length, 5); assert.equal(st.v3Features.length, 5);
  assert.equal(st.v7Upgrade, '2026.12.19-si-v7');
  assert.ok(st.llm && typeof st.llm === 'object', 'status().llm 상태가 사라졌다');
  assert.ok(st.selfImprove && typeof st.selfImprove.learnedRules === 'number' && typeof st.selfImprove.failures === 'number', 'status().selfImprove 계약이 사라졌다');
  assert.equal(typeof st.llmEnabled, 'boolean');
  /* selfAudit 결과가 status().selfVerification.selfAudit 에 29종으로 반영 */
  sh.selfAudit();
  const st2 = plain(sh.status());
  assert.equal(st2.selfVerification.selfAudit.total, 29, 'status() selfAudit total: ' + st2.selfVerification.selfAudit.total);
  assert.equal(st2.selfVerification.selfAudit.failed, 0);
  noOutside(w);
  quietWindow.stop(w);
});

/* ─────────────── ⑦ Patch 6 ─────────────── */
test('⑦ 비서실장 fallbackSelfAI v13 — 병목 집중·마감 여유·투입 전략·골든타임 질의 super-intel-v13 직결 라우팅(자체 AI 경로 미경유)', async () => {
  const calls = [];
  const { w, errors } = await load({ 'jisu-chief-gemini-key': 'TEST_KEY' }, (u) => {
    if (/generateContent/.test(u)) { calls.push(u); return Promise.resolve({ ok: false, status: 401, json: () => Promise.resolve({ error: { message: 'API key not valid' } }) }); }
    return Promise.resolve({ ok: false, status: 429, json: () => Promise.resolve({ error: { message: 'quota' } }) });
  });
  assert.deepEqual(errors, [], errors.join(' | '));
  const sh = w.jisuQuotaShield;
  let selfHosted = 0;
  sh.callSelfHostedAI = () => { selfHosted++; return Promise.resolve({ text: '' }); };

  const qs = ['병목 집중도 알려줘', '18시 마감 여유 얼마나 돼?', '투입 전략 추천해줘', '오늘 골든타임은 언제야?'];
  for (const q of qs) {
    const before = calls.length;
    const okAsk = await w.jisuChief.ask(q);
    await sleep(250);
    assert.equal(okAsk, true, '질의 응답이 중단됐다: ' + q);
    const logs = plain(sh.auditLog()).filter(l => l.channel === 'chief');
    assert.ok(logs.length >= 1, '비서실장 감사 로그가 없다: ' + q);
    assert.equal(logs[logs.length - 1].engine, 'super-intel-v13', 'v13 직결 감사 태그가 아니다(' + q + '): ' + JSON.stringify(logs.slice(-1)));
    assert.ok(calls.length > before, 'Gemini 경로를 거치지 않았다(직결 라우팅은 폴백 안에서만 동작): ' + q);
  }
  assert.equal(selfHosted, 0, '직결 라우팅 질의가 자체 AI(callSelfHostedAI) 경로까지 내려갔다: ' + selfHosted);

  /* 대조군 — 키워드 없는 잡담은 직결 라우팅이 아니라 자체 AI 경로를 시도한다 */
  await w.jisuChief.ask('안녕 반가워 오늘 기분 어때?');
  await sleep(250);
  assert.ok(selfHosted >= 1, '일반 잡담이 직결 라우팅으로 빠졌다(selfHosted=' + selfHosted + ')');
  noOutside(w);
  quietWindow.stop(w);
});

/* ─────────────── ⑧ 자유대화 감사 태그 v13 통일 ─────────────── */
test('⑧ 자유대화 verifyAndRepairDebate 감사 태그 — interject·patrol·일반 폴백 모두 super-intel-v13 통일', async () => {
  const { w, errors } = await load();
  assert.deepEqual(errors, [], errors.join(' | '));
  const sh = w.jisuQuotaShield;
  const d = w.__jisuZoneDebate;
  const state = d.collectZoneState();
  for (const tt of ['interject', 'patrol', 'warning']) {
    const out = plain(d.buildLocalFallback(state, tt));
    assert.ok(out && Array.isArray(out.turns) && out.turns.length >= 3, tt + ' 폴백 턴이 부족하다');
    const lg = plain(sh.auditLog()).filter(l => l.channel === 'debate');
    assert.ok(lg.length >= 1, tt + ' 자유대화 감사 로그가 없다');
    assert.equal(lg[lg.length - 1].engine, 'super-intel-v13', tt + ' 감사 태그가 v13 이 아니다: ' + JSON.stringify(lg.slice(-1)));
  }
  noOutside(w);
  quietWindow.stop(w);
});
