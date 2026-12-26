// 실행: node --test tests/quota-shield-sv-si-20261213.test.js
// 2026-12-13 수뽕 님 첨부 `…무료한도초과 무중단 3대기능 업데이트 패치 20261213` 반영 검증.
//   ① <script id="jisu-quota-shield-js"> 신설(비서실장 스크립트 바로 앞) · window.jisuQuotaShield 창구
//   ② 3대 연결 — 비서실장(callGemini 429 회피 + verifyChief + fallbackSelfAI)
//                일괄처리(callAiBatchItems verifyAndRepairBatch · #czBatchAiBtn)
//                구역 자유대화(buildLocalFallback/requestDebateOnce verifyAndRepairDebate)
//                + 구역 캐릭터 자유 반응(requestChiefReactions 429 회피·턴 무결성)
//   ③ 실행 — 자가검증 자동교정(구역키·날짜·없는 ID) · 감사 로그 jisu-sv-audit-v1(최근 50건)
//   ④ 실행 — 일괄처리 누락 자동복구·중복 제거
//   ⑤ 실행 — 초지능(18시 마감 확률·연쇄 병목·인력 재배치·3인 위원회·자가학습 메모리)
//   ⑥ 실행 — 무중단 폴백(모든 모델 429 → 자체 초지능 답변 + 감사 기록)
// jsdom + 가짜 Firebase + fetch 스텁. 운영 DB·Gemini·Web Push·ntfy 로 나가지 않는다.
const fs = require('fs');
const path = require('path');
const assert = require('assert/strict');
const { test } = require('node:test');
const { JSDOM, VirtualConsole, ResourceLoader } = require('jsdom');
require('./integration/late-noise');
const quietWindow = require('./integration/quiet-window');
const { makeFakeFirebase } = require('./integration/fakefb');
const fidb = require('fake-indexeddb');

const ROOT = path.join(__dirname, '..');
const FILE = process.argv[2] && !process.argv[2].endsWith('.test.js') ? process.argv[2] : path.join(ROOT, 'JISU', 'index.html');
const html = fs.readFileSync(FILE, 'utf8');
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

const SEED_CMD = [
  /* 입고에 긴급·장기 이월이 몰려 상류 → 출고 연쇄 경보가 서야 한다 */
  { id: 'q1', target: 'inbound', kind: 'instruction', text: '입고 HH 36 TON', at: '12. 13. 08:00', day: KST, urgent: true },
  { id: 'q2', target: 'inbound', kind: 'instruction', text: '입고 사각박스 576 EA', at: '12. 13. 08:10', day: KST, carryCount: 3, carryFrom: '2026-12-10' },
  { id: 'q3', target: 'inbound', kind: 'instruction', text: '입고 캡 640 EA', at: '12. 13. 08:20', day: KST, carryCount: 2 },
  { id: 'q4', target: 'outbound', kind: 'instruction', text: '출고 L1 18 TON', at: '12. 13. 08:30', day: KST },
  { id: 'q5', target: 'outbound', kind: 'instruction', text: '출고 L5 10 TON', at: '12. 13. 08:40', day: KST, completed: true },
  { id: 'q6', target: 'packaging', kind: 'instruction', text: '똥백 2 LOT', at: '12. 13. 08:50', day: KST, carryCount: 2 },
  { id: 'q7', target: 'pitch', kind: 'instruction', text: '피치 4 PLT', at: '12. 13. 09:00', day: KST },
  { id: 'q8', target: 'packaging', kind: 'instruction', text: '똥백 1 LOT', at: '12. 13. 09:10', day: KST, urgent: true, carryCount: 2 }
];

const opened = [];
async function load(extra, opt) {
  opt = opt || {};
  const errors = [];
  const vc = new VirtualConsole();
  const envOnly = m => /Not implemented: (HTMLCanvasElement\.prototype\.getContext|window\.scrollTo|navigation)/.test(m);
  vc.on('jsdomError', e => { const m = String(e.message || e); if (!envOnly(m)) errors.push('jsdom: ' + m.slice(0, 180)); });
  vc.on('error', (...a) => { const m = a.map(String).join(' '); if (!envOnly(m)) errors.push('error: ' + m.slice(0, 180)); });
  const dom = new JSDOM(html, {
    url: 'https://jisu.test/POSCO-M/JISU/index.html', runScripts: 'dangerously', pretendToBeVisual: true, virtualConsole: vc,
    resources: new LocalLoader(),
    beforeParse(w) {
      quietWindow.install(w);
      try { Object.defineProperty(w, 'innerWidth', { value: 1920, configurable: true, writable: true }); } catch (_) { }
      w.firebase = makeFakeFirebase().firebase; w.indexedDB = fidb.indexedDB;
      ['IDBKeyRange', 'IDBObjectStore', 'IDBIndex', 'IDBCursor', 'IDBCursorWithValue', 'IDBDatabase', 'IDBTransaction', 'IDBRequest', 'IDBOpenDBRequest', 'IDBFactory', 'IDBVersionChangeEvent'].forEach(n => { if (fidb[n]) w[n] = fidb[n]; });
      w.alert = () => { }; w.confirm = () => true;
      w.matchMedia = w.matchMedia || (() => ({ matches: false, addListener() { }, removeListener() { }, addEventListener() { }, removeEventListener() { }, dispatchEvent() { return false; } }));
      w.ResizeObserver = w.ResizeObserver || class { observe() { } unobserve() { } disconnect() { } };
      w.IntersectionObserver = w.IntersectionObserver || class { observe() { } unobserve() { } disconnect() { } };
      w.scrollTo = () => { };
      w.URL.createObjectURL = () => 'blob:fake'; w.URL.revokeObjectURL = () => { };
      w.fetch = (url, init) => {
        const u = String(url);
        if (/\/api\/session$/.test(u)) return Promise.resolve({ ok: true, status: 200, json: () => Promise.resolve({ ok: true, mode: 'admin', token: 'h.p.s' }) });
        if (opt.gem) return opt.gem(u, init);
        /* 기본: 어떤 모델이든 429(무료 한도 초과) — 자체 엔진 폴백 경로만 탄다 */
        return Promise.resolve({ ok: false, status: 429, json: () => Promise.resolve({ error: { message: 'quota exceeded' } }) });
      };
      w.XMLHttpRequest = class { open() { } send() { } setRequestHeader() { } addEventListener() { } };
      w.__JISU_DEBATE_PACE = { type: 4, gap: 90 };
      w.__JISU_DEBATE_IGNORE_HOURS = true;
      w.localStorage.setItem('jisu-admin-session-v1', JSON.stringify({ role: 'admin', id: '7777', sid: 'qs', device: 'desktop', at: Date.now() }));
      w.localStorage.setItem('jisu-commands-v1', JSON.stringify(SEED_CMD));
      w.localStorage.setItem('jisu-playbook-v1', JSON.stringify([
        { id: 'p1', cat: '출하·물량', rule: '출고 상차는 항상 최우선으로 처리해', at: KST }
      ]));
      Object.entries(extra || {}).forEach(([k, v]) => w.localStorage.setItem(k, v));
    }
  });
  await sleep(1900);
  const p = { w: dom.window, dom, errors };
  opened.push(p);
  return p;
}
if (typeof test.after === 'function') test.after(async () => {
  opened.forEach(p => { try { p.w.__jisuClosed = true; } catch (_) { } quietWindow.stop(p.w); });
  await sleep(700);
});

/* ───────────────── ① 소스 사양 ───────────────── */
test('① 자가검증·초지능 엔진 스크립트가 비서실장 스크립트 바로 앞에 있고 창구를 노출한다', () => {
  const iShield = html.indexOf('<script id="jisu-quota-shield-js">');
  const iChief = html.indexOf('<script id="jisu-chief-js">');
  const iCtx = html.indexOf('<script id="jisu-context-layer-js">');
  assert.ok(iShield > 0, 'jisu-quota-shield-js 가 없다');
  assert.ok(iChief > iShield, '엔진이 비서실장 스크립트 앞에 있지 않다');
  assert.ok(iCtx > 0, 'Context Layer 가 사라졌다');
  const body = html.slice(iShield, iChief);
  ['window.jisuQuotaShield = {', 'verifyAndRepairChief', 'verifyAndRepairBatch', 'verifyAndRepairDebate',
    'verifyAndRepairReaction', 'localChiefReply', 'localBatchItems', 'localZoneDebate', 'callSelfHostedAI',
    'runSuperIntelligence', 'jisu-sv-audit-v1', 'jisu-si-memory-v1', 'jisu-quota-cd-v1'].forEach(k => {
      assert.ok(body.indexOf(k) > -1 || html.indexOf(k) > -1, k + ' 가 없다');
    });
  /* 외부 API 가입·키 0개 — 자체 레이어 3단(Chrome 내장 AI -> 브라우저 LLM -> 도메인 NLU) */
  assert.match(body, /window\.LanguageModel/, 'Chrome 내장 AI 레이어가 없다');
  assert.match(body, /Qwen2\.5-0\.5B-Instruct/, '브라우저 LLM 레이어가 없다');
  assert.match(body, /function runSuperIntelligence\(/, '초지능 추론 코어가 없다');
  assert.match(body, /CAUSAL_EDGES/, '인과 연쇄 그래프가 없다');
  assert.match(body, /reallocation/, '인력 재배치 시뮬레이터가 없다');
  assert.match(body, /council/, '3인 위원회가 없다');
  /* 제외 영역(인증·규칙·워크플로)은 이 패치에서 손대지 않는다 */
  assert.equal(/JISU_AUTH_GATE\s*=\s*true/.test(html), false, '인증 게이트 기본값이 바뀌었다');
});

test('② 3대 연결 소스 — 비서실장·일괄처리·구역 자유대화 + 구역 반응', () => {
  /* 비서실장 */
  assert.match(html, /var shield = window\.jisuQuotaShield \|\| null;/, '비서실장 shield 연결이 없다');
  assert.match(html, /if\(shield && typeof shield\.pickModels === 'function'\) order = shield\.pickModels\(order, 4\);/, '429 회피 모델 선택이 없다');
  assert.match(html, /if\(shield && typeof shield\.isQuotaErr === 'function' && shield\.isQuotaErr\(r\.status, lastErr\)\)\{/, '429 감지가 없다');
  assert.match(html, /function fallbackSelfAI\(\)/, '무중단 자체 엔진 폴백이 없다');
  assert.match(html, /if\(!key \|\| i >= order\.length\) return fallbackSelfAI\(\);/, '모델 소진 시 폴백이 연결되지 않았다');
  assert.match(html, /parsed = verifyChief\(parsed, model\);/, '비서실장 자가검증 게이트가 없다');
  /* 일괄처리 */
  const batch = html.slice(html.indexOf('    async function callAiBatchItems(key,src){'), html.indexOf('/* ── 지수 비서실장 공통 일괄등록 다리'));
  assert.match(batch, /shield\.pickModels\(baseModels\)/, '일괄처리 429 회피가 없다');
  assert.match(batch, /shield\.verifyAndRepairBatch\(list,src,via\)/, '일괄처리 자가검증이 없다');
  assert.match(batch, /const localBase=shield\.localBatchItems\(src\);/, '키·한도 없이 로컬 파서로 무중단이 아니다');
  assert.match(batch, /return wrapVerified\(localBase,'local'\);/, '키·한도 없이 로컬 파서로 무중단이 아니다(폴백 반환)');
  assert.match(html, /✨ 자동 분배 완료 \('\+res\.items\.length\+'건\)/, '상태창이 조용한 자동 분배 결과를 보여 주지 않는다');
  assert.match(html, /✨ 일괄 분배 처리 중\.\.\./, '분석 중 안내 문구가 없다');
  /* 구역 자유대화 */
  assert.match(html, /window\.jisuQuotaShield\.verifyAndRepairDebate\(shRaw, state, triggerType, ZONE_PERSONA, longOverdueZones\(state\), 'super-intel-v12'\)/, '자유대화 자가검증 연결이 없다');
  assert.match(html, /var models = \(shield && typeof shield\.pickModels === 'function'\) \? shield\.pickModels\(MODELS_FAST\) : MODELS_FAST;/, '자유대화 429 회피가 없다');
  assert.match(html, /return verifyD\(parsed, 'gemini'\);/, '자유대화 턴 검증이 없다');
  /* 구역 캐릭터 자유 반응(추가 시너지) */
  assert.match(html, /shield\.verifyAndRepairReaction\(parsed\.turns, 'gemini'\)/, '자유 반응 턴 검증이 없다');
  assert.match(html, /window\.jisuQuotaShield\.verifyAndRepairReaction\(fbTurns, 'local'\)/, '자유 반응 폴백 검증이 없다');
  assert.match(html, /window\.jisuQuotaShield\.mark429\(md\)/, '429 쿨다운이 비서실장·일괄처리와 공유되지 않는다');
});

/* ───────────────── ③ 자가검증 — 비서실장 ───────────────── */
test('③ 비서실장 자가검증 — 구역키·날짜·없는 ID 자동교정 + 감사 로그(점수·최근 50건)', async () => {
  const { w, errors } = await load();
  try {
    assert.deepEqual(errors, [], errors.join(' | '));
    const q = w.jisuQuotaShield;
    const snap = w.buildChiefContextSnapshot();
    const out = q.verifyAndRepairChief({
      reply: '포장 3동 똥백 2 LOT를 내일 등록하겠습니다.',
      actions: [
        { type: 'add_work', target: '포장3동', text: '똥백 2톤', day: '2026-13-99' },
        { type: 'complete', id: 'NOPE', target: '출고', text: '출고 L1 18 TON' },
        { type: 'self_destruct', target: 'outbound' }
      ],
      followups: []
    }, '포장 3동 똥백 등록하고 출고 L1 완료해줘', snap, 'gemini');
    assert.equal(out.actions.length, 2, '허용되지 않은 액션 타입이 남았다: ' + JSON.stringify(out.actions));
    const addW = out.actions.find(a => a.type === 'add_work');
    assert.equal(addW.target, 'packaging-d', '포장3동 → packaging-d 교정이 안 됐다: ' + addW.target);
    assert.match(addW.day, /^\d{4}-\d{2}-\d{2}$/, '날짜가 보정되지 않았다: ' + addW.day);
    assert.match(addW.text, /TON|LOT|EA/, '단위가 정규화되지 않았다: ' + addW.text);
    const comp = out.actions.find(a => a.type === 'complete');
    assert.ok(comp && comp.id === 'q4', '없는 ID 가 실제 미완료 항목으로 재연결되지 않았다: ' + JSON.stringify(out.actions));
    assert.ok(out._verification && out._verification.score < 100, '신뢰도 점수가 감점되지 않았다');
    assert.ok(out._verification.repairs.length >= 2, '교정 내역이 없다: ' + JSON.stringify(out._verification.repairs));
    const logs = plain(q.auditLog());
    assert.ok(logs.length >= 1, '감사 로그가 없다');
    const last = logs[logs.length - 1];
    assert.equal(last.channel, 'chief');
    assert.equal(last.engine, 'gemini');
    assert.ok(typeof last.score === 'number');
    assert.equal(last.ctx.pb, 1, '플레이북 참조가 감사 로그에 없다');
    assert.equal(last.ctx.wh, 1, '단일 데이터 창고 참조가 감사 로그에 없다');
    /* 최근 50건까지만 남긴다 */
    for (let i = 0; i < 60; i++) q.verifyAndRepairChief({ reply: '테스트 ' + i, actions: [] }, '테스트', snap, 'gemini');
    assert.equal(plain(q.auditLog()).length, 50, '감사 로그 상한(50건)이 아니다');
    /* 플레이북 우선규칙 → 긴급 자동 지정 */
    const urgentOut = q.verifyAndRepairChief({ reply: '등록 준비', actions: [{ type: 'add_work', target: 'outbound', text: '출고 상차 12 TON', day: KST }] }, '출고 상차 등록해줘', snap, 'local');
    assert.equal(urgentOut.actions[0].urgent, true, '플레이북 우선규칙이 긴급으로 반영되지 않았다');
  } finally { quietWindow.stop(w); }
});

test('③ 빈 응답은 초지능 엔진으로 재생성한다', async () => {
  const { w } = await load();
  try {
    const snap = w.buildChiefContextSnapshot();
    const out = w.jisuQuotaShield.verifyAndRepairChief({ reply: '   ', actions: [] }, '18시 마감 확률 예측해줘', snap, 'gemini');
    assert.ok(out.reply && out.reply.length > 20, '빈 응답이 복구되지 않았다');
    assert.match(out.reply, /마감|확률/, '초지능 답변으로 재생성되지 않았다: ' + out.reply);
    assert.equal(out._verification.repairs.indexOf('빈 응답 자동 복구') > -1, true, '복구 내역이 없다');
  } finally { quietWindow.stop(w); }
});

/* ───────────────── ④ 자가검증 — 일괄처리 ───────────────── */
test('④ 일괄처리 자가검증 — 누락 자동복구·중복 제거·날짜/구역 교정', async () => {
  const { w, errors } = await load();
  try {
    assert.deepEqual(errors, [], errors.join(' | '));
    const src = [
      '12월 14일 포장 3동 똥백 2 LOT',
      '12월 14일 출고 L1 18톤',
      '12월 14일 입고 HH 36톤'
    ].join('\n');
    /* AI 가 1줄만 읽고, 중복 1건을 더 넣은 상황 */
    const vr = w.jisuQuotaShield.verifyAndRepairBatch([
      { date: '2026-12-14', kind: 'work', target: 'packaging-d', text: '똥백 2 LOT', urgent: false },
      { date: '2026-12-14', kind: 'work', target: 'packaging-d', text: '똥백 2 LOT', urgent: false },
      { date: '2026-13-40', kind: 'work', target: '출하', text: '출고 L1 18톤', urgent: false }
    ], src, 'gemini');
    assert.ok(vr.verification.recoveredMissing >= 1, '누락 복구가 없다: ' + JSON.stringify(vr.verification));
    assert.ok(vr.verification.removedDupes >= 1, '중복 제거가 없다: ' + JSON.stringify(vr.verification));
    assert.equal(vr.verification.score <= 100 && vr.verification.score >= 60, true, '점수 범위가 이상하다');
    vr.items.forEach(it => {
      assert.ok(String(it.text).trim().length >= 2, '빈 글자: ' + it.text);
      /* 2026-12-07 원문 유지 규칙 — 글자(text)는 앱 파서 표기(원문)를 그대로 두고,
         톤수 배지는 tonText 에 정규화된 값("18 TON")을 넣는다. (12-14 이전 기대값은 글자 자체를 "18 TON" 으로 바꿔야 한다고 봤다) */
      if (it.tonText) assert.match(String(it.tonText), /^\d+(?:\.\d+)?\s*TON$/, '톤수 표기가 정규화되지 않았다: ' + it.tonText);
      assert.ok(/^2026-12-1[0-9]$/.test(it.date), '날짜 교정 실패: ' + it.date);
      assert.ok(!/출하|포장3동/.test(it.target), '구역키가 정규화되지 않았다: ' + it.target);
    });
    /* 앱 파서가 같은 줄을 이미 읽었다면 글자를 앱 표기로 맞춰 이중 등록을 막는다 */
    const mergedOnce = plain(w.jisuBatchApi.mergeAi(w.jisuBatchApi.parse(src, 'inbound') || [], vr.items, src));
    const mergedCount = (mergedOnce.groups || []).reduce((a, g) => a + (g.items || []).length, 0);
    assert.ok(mergedCount <= vr.items.length, '같은 줄이 두 장으로 갈라졌다: ' + mergedCount);
    const logs = plain(w.jisuQuotaShield.auditLog()).filter(l => l.channel === 'batch');
    assert.ok(logs.length >= 1, '일괄처리 감사 로그가 없다');
    /* 로컬 파서도 키 없이 같은 규칙으로 읽는다 */
    const loc = plain(w.jisuQuotaShield.verifyAndRepairBatch(w.jisuQuotaShield.localBatchItems(src), src, 'local'));
    assert.equal(loc.items.length, 3, '로컬 파서 결과가 3건이 아니다: ' + JSON.stringify(loc.items));
  } finally { quietWindow.stop(w); }
});

/* ───────────────── ⑤ 초지능 추론 코어 ───────────────── */
test('⑤ 초지능 — 18시 마감 확률·연쇄 병목·인력 재배치·3인 위원회·자가학습 메모리', async () => {
  const { w, errors } = await load();
  try {
    assert.deepEqual(errors, [], errors.join(' | '));
    const si = plain(w.jisuQuotaShield.diagnose());
    assert.ok(si.deadlineProb >= 5 && si.deadlineProb <= 99, '마감 확률 범위: ' + si.deadlineProb);
    assert.ok(si.remainHrs > 0 && si.remainHrs <= 18, '잔여 시간: ' + si.remainHrs);
    assert.ok(si.curVelocity >= 0 && si.reqVelocity >= 0, '처리 속도 계산 오류');
    assert.ok(si.top3.length >= 1, '병목 순위가 없다');
    assert.equal(si.top3[0].key, 'inbound', '긴급·장기 이월이 몰린 입고가 1순위가 아니다: ' + JSON.stringify(si.top3[0]));
    assert.ok(si.top3.some(m => m.rippleIn > 0), '연쇄 유입이 더해지지 않았다: ' + JSON.stringify(si.top3));
    assert.ok(si.rippleAlerts.length >= 1, '상류 → 출고 연쇄 경보가 없다');
    assert.ok(si.reallocation && si.reallocation.afterProb >= si.reallocation.beforeProb, '인력 재배치 시뮬레이션 오류: ' + JSON.stringify(si.reallocation));
    assert.ok(/출고 잔여/.test(si.council.delivery), '[납기] 관점이 없다');
    assert.ok(si.council.process && si.council.safety, '[공정]/[안전] 관점이 없다');
    assert.match(si.council.safety, /플레이북 1건/, '플레이북 기준이 위원회에 반영되지 않았다');
    /* 자가학습 메모리 기록 */
    const mem = JSON.parse(w.localStorage.getItem('jisu-si-memory-v1'));
    assert.ok(Array.isArray(mem) && mem.length >= 1, '자가학습 스냅샷이 없다');
    assert.ok(mem[mem.length - 1].top, '병목 구역이 기록되지 않았다');
    /* 비서실장 채팅 문구 — 3인 위원회 종합 진단 */
    const rep = w.jisuQuotaShield.localChiefReply('초지능 전체 진단해줘', w.buildChiefContextSnapshot());
    assert.match(rep.reply, /18:00 마감 예측: 달성 확률 \d+%/);
    assert.match(rep.reply, /\[납기\]/);
    assert.match(rep.reply, /\[공정\]/);
    assert.match(rep.reply, /\[안전\]/);
    assert.match(rep.reply, /인력 재배치|전 공정 부하/);
    /* 7구역 통합 키(production)도 유효 구역으로 본다 */
    assert.ok(w.jisuQuotaShield.snapshotView({ work: { zones: [{ zone: 'production', items: [] }] } }).zones.production, '생산 통합 키가 사라졌다');
  } finally { quietWindow.stop(w); }
});

/* ───────────────── ⑥ 무중단 폴백 ───────────────── */
test('⑥ 모든 모델이 429 여도 비서실장이 자체 초지능 답변으로 무중단 응답한다', async () => {
  const seen = [];
  const { w, errors } = await load({ 'jisu-chief-gemini-key': 'TEST_KEY' }, {
    gem: (u, init) => {
      const body = (() => { try { return JSON.parse(String((init && init.body) || '{}')); } catch (_) { return {}; } })();
      const gc = body.generationConfig || {};
      if (String(u).indexOf(':generateContent') > -1 && gc.responseMimeType === 'application/json') {
        seen.push((String(u).match(/\/models\/([^:]+):generateContent/) || [])[1]);
        return Promise.resolve({ ok: false, status: 429, json: () => Promise.resolve({ error: { message: 'quota exceeded' } }) });
      }
      return Promise.resolve({ ok: true, status: 200, json: () => Promise.resolve({}), text: () => Promise.resolve('') });
    }
  });
  try {
    assert.deepEqual(errors, [], errors.join(' | '));
    assert.equal(await w.jisuChief.ask('18시 마감 확률 예측해줘'), true, '무중단 답변에 실패했다');
    await sleep(300);
    const txt = w.document.getElementById('cbMsgs').textContent;
    assert.match(txt, /초지능|마감 예측/, '초지능 답변이 화면에 없다: ' + txt.slice(-200));
    assert.ok(seen.length >= 2, '여러 모델을 시도하지 않았다: ' + seen.join(','));
    const logs = plain(w.jisuQuotaShield.auditLog()).filter(l => l.channel === 'chief');
    assert.ok(logs.length >= 1, '폴백 답변도 자가검증 감사에 남지 않았다');
    assert.equal(logs[logs.length - 1].engine, 'super-intel-v12', '자체 초지능 엔진 표시가 아니다: ' + logs[logs.length - 1].engine);   /* 2026-12-26 v11 패치가 엔진 라벨을 super-intel-v12 로 올렸다 */
    /* 429 모델은 15분 쿨다운에 들어간다(비서실장·일괄처리 공유) */
    const cd = plain(w.jisuQuotaShield.status().cooldowns);
    assert.ok(Object.keys(cd).length >= 1, '429 쿨다운이 기록되지 않았다');
  } finally { quietWindow.stop(w); }
});

/* ───────────────── ⑦ 구역 자유대화·자유 반응 턴 무결성 ───────────────── */
test('⑦ 자유대화 자가검증 — 없는 구역키·연속 중복·빈 결론을 교정하고 7구역으로 정규화한다', async () => {
  const { w, errors } = await load();
  try {
    assert.deepEqual(errors, [], errors.join(' | '));
    const q = w.jisuQuotaShield;
    const state = w.__jisuZoneDebate.collectZoneState();
    const persona = { outbound: { type: '주도형' }, inbound: { type: '안정형' }, production: { type: '분석형' } };
    const raw = q.localZoneDebate(state, 'warning', persona, []);
    assert.ok(raw.turns.length >= 4, '자체 엔진 대화가 4턴 미만이다');
    const fixed = q.verifyAndRepairDebate({
      turns: [
        { zone: 'outbound', text: '출고 먼저 간다' },
        { zone: 'outbound', text: '출고 먼저 간다' },
        { zone: '생산', text: '생산 라인 수치부터 보자' },
        { zone: 'nonsense', text: '' },
        { zone: 'pitch', text: '피치도 순서를 바꾸자' }
      ],
      verdict: { headline: '', actions: [] }
    }, state, 'warning', persona, [], 'gemini');
    assert.equal(fixed.turns.length, 3, '턴 정리 결과가 다르다: ' + JSON.stringify(fixed.turns));
    assert.equal(fixed.turns[0].zone, 'outbound');
    assert.equal(fixed.turns.filter(t => t.zone === 'outbound').length, 1, '연속 중복 발언이 남았다');
    assert.equal(fixed.turns[1].zone, 'production', '생산 → production 정규화가 안 됐다: ' + fixed.turns[1].zone);
    /* 구조가 깨진 대화(1턴)는 자체 초지능 7성격 엔진으로 복구하고 모든 구역키가 유효하다 */
    const broken = q.verifyAndRepairDebate({ turns: [{ zone: '???', text: 'x' }] }, state, 'warning', persona, [], 'gemini');
    const VALID = ['outbound', 'inbound', 'production', 'packaging', 'packaging-d', 'pitch', 'environment'];
    assert.ok(broken.turns.length >= 3, '깨진 대화가 복구되지 않았다');
    broken.turns.forEach(t => assert.ok(VALID.indexOf(t.zone) > -1, '없는 구역키: ' + t.zone));
    assert.ok(fixed.verdict.headline.length >= 8, '빈 결론이 보강되지 않았다');
    assert.equal(fixed.verdict.actions.length >= 2, true, '실행 우선순위가 보강되지 않았다');
    fixed.turns.forEach(t => { assert.ok(t.text.trim().length >= 3, '빈 발언: ' + JSON.stringify(t)); });
    /* 자유 반응(사이드바 말풍선) — 구역을 알 수 없는 발언은 버리고 유효 턴만 남긴다 */
    const turns = q.verifyAndRepairReaction([
      { zone: 'outbound', text: '출고 쪽 내가 챙길게' },
      { zone: 'outbound', text: '출고 쪽 내가 챙길게' },
      { zone: 'bogus', text: '???' },
      { zone: 'production', text: '생산 수치 확인했어' }
    ], 'gemini');
    assert.equal(turns.length, 2, '턴 정리가 이상하다: ' + JSON.stringify(turns));
    assert.equal(turns[0].zone, 'outbound');
    assert.equal(turns[1].zone, 'production');
    assert.ok(plain(q.auditLog()).some(l => l.channel === 'react'), '자유 반응 감사 로그가 없다');
  } finally { quietWindow.stop(w); }
});

/* ───────────────── ⑧ 초지능 Omni-Batch 라우터 — 27개 실제 버튼 자동분배 ───────────────── */
test('⑧ 27개 대상 버튼 라우터 — 품목 서브타겟·생산라인·포장2/3동·창고·동·공지·특이사항을 가중치로 고른다', async () => {
  const { w, errors } = await load();
  try {
    assert.deepEqual(errors, [], errors.join(' | '));
    /* 27개 = 기본/구역 21(select 옵션) + 품목 서브타겟 6 */
    const targets = ['inbound', 'inbound:HH', 'inbound:SH', 'outbound', 'outbound:L1', 'outbound:RAS-2', 'outbound:C3B', 'outbound:CP3K',
      'packaging', 'packaging-d', 'pitch', 'environment', 'production-a', 'production-b', 'production-c', 'production-d',
      'production-e', 'production-f', 'production-g', 'production-h', '1', '2', '3', '4', 'W', '*', 'memo'];
    assert.equal(targets.length, 27, '대상 버튼이 27개가 아니다');
    const html2 = fs.readFileSync(FILE, 'utf8');
    const blk = html2.slice(html2.indexOf('var ALL_BATCH_TARGETS = {'), html2.indexOf('function isBatchBoilerplate'));
    targets.forEach(t => assert.ok(blk.indexOf("'" + t + "'") > -1, 'ALL_BATCH_TARGETS 에 ' + t + ' 가 없다'));
    /* 실제 분배 결과 */
    const route = t => {
      const out = plain(w.jisuQuotaShield.localBatchItems(t, 'inbound'));
      assert.ok(out.length >= 1, '카드가 없다: ' + t);
      return out[0].target + '/' + out[0].kind;
    };
    const cases = [
      ['12월 14일 출고 L1 18톤', 'outbound:L1/instruction'],
      ['12월 14일 출고 RAS-2 12톤', 'outbound:RAS-2/instruction'],
      ['12월 14일 출고 CP3K 8톤', 'outbound:CP3K/instruction'],
      ['12월 14일 출고 C3B 6톤', 'outbound:C3B/instruction'],
      ['12월 14일 입고 HH 36톤', 'inbound:HH/instruction'],
      ['12월 14일 입고 SH 24톤', 'inbound:SH/instruction'],
      ['12월 14일 포장 3동 똥백 2 LOT', 'packaging-d/instruction'],
      ['12월 14일 포장 2동 똥백 2 LOT', 'packaging/instruction'],
      ['12월 14일 생산 C라인 12톤', 'production-c/instruction'],
      ['12월 14일 피치 4 PLT', 'pitch/instruction'],
      ['12월 14일 환경 집진기 점검', 'environment/instruction'],
      ['12월 14일 창고 자재 정리', 'W/instruction'],
      ['12월 14일 3동 자재 정리', '3/instruction'],
      ['12월 14일 전체 공지: 내일 안전교육 있습니다', '*/notice'],
      ['12월 14일 특이사항: 3동 냉각수 누수', 'memo/memo']
    ];
    cases.forEach(([line, want]) => {
      const got = route(line);
      assert.equal(got, want, line + ' → ' + got + ' (기대 ' + want + ')');
    });
  } finally { quietWindow.stop(w); }
});

/* ───────────────── ⑨ Omni-Batch 파서 — 실제 메일·카톡·매트릭스·피치 바코드 ───────────────── */
test('⑨ 실제 메일·카톡·매트릭스·피치 바코드 — 보일러플레이트 필터·날짜 열 표·1공장 제외·288 EA 환산', async () => {
  const { w, errors } = await load();
  try {
    assert.deepEqual(errors, [], errors.join(' | '));
    const items = t => plain(w.jisuQuotaShield.localBatchItems(t, 'inbound'));
    /* ① 메일 머리말·서명·법적 고지 줄은 카드가 되지 않는다 */
    const mail = items(['From: 한성pm <a@b.co>', 'Date: 2026-12-13', '주임님 안녕하세요', '12월 14일 출고 L1 18톤',
      '12월 14일 입고 사각박스 576ea', '본 메일은 지정된 수신자에게만 발송됩니다.', '이상입니다.'].join('\n'));
    assert.equal(mail.length, 2, '메일에서 카드가 2건이 아니다: ' + JSON.stringify(mail));
    assert.equal(mail[0].target, 'outbound:L1');
    assert.equal(mail[1].target, 'inbound');
    assert.match(mail[1].text, /576 EA/);
    /* ② 카카오톡 타임스탬프 머리말 제거 */
    const kakao = items('[김주임] [오전 10:23] 12월 15일 포장 3동 똥백 2 LOT\n[김주임] [오전 10:25] 12월 15일 출고 C3B 20톤');
    assert.equal(kakao.length, 2, JSON.stringify(kakao));
    assert.equal(kakao[0].target, 'packaging-d');
    assert.equal(kakao[1].target, 'outbound:C3B');
    assert.equal(kakao[1].date, '2026-12-15');
    /* ③ 날짜 열이 있는 매트릭스 표 — 행 라벨 + 날짜별 톤수 */
    const mx = items(['품목\t12/14\t12/15', 'L1\t18\t20', 'RAS-2\t12\t0', '합계\t30\t20'].join('\n'));
    assert.equal(mx.length, 3, '매트릭스 카드 수: ' + JSON.stringify(mx));
    assert.equal(mx[0].target, 'outbound:L1');
    assert.equal(mx[0].date, '2026-12-14');
    assert.equal(mx[1].date, '2026-12-15');
    assert.equal(mx[2].target, 'outbound:RAS-2');
    assert.ok(mx.every(x => !/합계/.test(x.text)), '합계 행이 카드가 됐다');
    /* ④ 피치 바코드 변경 블록 — 수정 전/후 1건 병합, 1공장 단독 블록 제외 */
    const pitch = items(['2공장 피치분쇄1호기 톤백갈이', '수정 전', 'AA12345', '수정 후', 'BB67890',
      '1공장 피치분쇄2호기 톤백갈이', '수정 후', 'CC11111'].join('\n'));
    assert.equal(pitch.length, 1, '피치 바코드 카드: ' + JSON.stringify(pitch));
    assert.equal(pitch[0].kind, 'memo');
    assert.equal(pitch[0].target, 'pitch');
    assert.match(pitch[0].text, /AA12345/);
    assert.match(pitch[0].text, /BB67890/);
    assert.equal(/CC11111/.test(JSON.stringify(pitch)), false, '1공장 배터리가 들어왔다');
    /* ⑤ 파렛트 288 EA = 1대 환산 */
    const pal = items('12월 14일 입고 16kg 파렛트 576ea');
    assert.match(pal[0].text, /파렛트 2대/, '파렛트 환산이 안 됐다: ' + pal[0].text);
  } finally { quietWindow.stop(w); }
});

/* ───────────────── ⑩ 자가검증 결과가 앱 저장 규칙(aiGuard)을 그대로 통과한다 ───────────────── */
test('⑩ 자가검증이 고친 항목은 앱 저장 가드(aiGuard)를 전부 통과한다 — 품목 서브타겟·특이사항 target 정규화', async () => {
  const { w, errors } = await load();
  try {
    assert.deepEqual(errors, [], errors.join(' | '));
    const q = w.jisuQuotaShield;
    const src = [
      '12월 14일 출고 L1 18톤',
      '12월 14일 포장 3동 똥백 2 LOT',
      '12월 14일 입고 HH 36톤',
      '12월 14일 특이사항: 3동 냉각수 누수'
    ].join('\n');
    /* AI 가 엉뚱한 대상 버튼으로 읽은 상황 */
    const vr = plain(q.verifyAndRepairBatch([
      { date: '2026-12-14', kind: 'instruction', target: '출하', text: '출고 L1 18톤', urgent: false },
      { date: '2026-12-14', kind: 'work', target: '포장3동', text: '똥백 2 LOT', urgent: false },
      { date: '2026-12-14', kind: 'instruction', target: 'memo', text: '3동 냉각수 누수', urgent: false }
    ], src, 'gemini'));
    assert.ok(vr.items.some(x => x.target === 'outbound:L1'), '품목 서브타겟(outbound:L1)으로 교정되지 않았다: ' + JSON.stringify(vr.items));
    assert.ok(vr.items.some(x => x.target === 'packaging-d'), '포장3동 → packaging-d 교정이 없다');
    assert.ok(vr.items.some(x => x.tonText === '18 TON'), '톤수(tonText)가 채워지지 않았다');
    const guarded = vr.items.map(it => plain(w.jisuBatchApi.aiGuard(it)));
    const bad = guarded.map((g, i) => (g.ok ? '' : (vr.items[i].target + ':' + g.reason))).filter(Boolean);
    assert.deepEqual(bad, [], '앱 저장 가드가 거부한 항목: ' + bad.join(', '));
    /* 특이사항은 target 'memo' 그대로 두지 않는다(앱은 구역 또는 '*') */
    vr.items.forEach(it => assert.notEqual(it.target, 'memo', 'target memo 가 그대로 남았다'));
    /* 저장 병합까지 실제로 통과해 카드로 올라간다 */
    const mg = plain(w.jisuBatchApi.mergeAi(w.jisuBatchApi.parse(src, 'inbound') || [], vr.items, src));
    const total = (mg.groups || []).reduce((a, g) => a + (g.items || []).length, 0);
    assert.ok(mg && total >= 3, '병합된 카드가 3건 미만이다: ' + JSON.stringify(mg));
    assert.ok(total <= vr.items.length, '같은 작업이 두 장으로 갈라졌다: ' + total + ' > ' + vr.items.length);
  } finally { quietWindow.stop(w); }
});

/* ───────────────── ⑪ 일괄처리 양자영감 자가검증 (Q-OmniBatch) ───────────────── */
test('⑪ Q-OmniBatch — Born 확률진폭·QEC 신드롬·SQA 전역 최적화·무관한 줄 제외를 내부에서 조용히 처리한다', async () => {
  const { w, errors } = await load();
  try {
    assert.deepEqual(errors, [], errors.join(' | '));
    const q = w.jisuQuotaShield;
    const src = ['12월 14일 출고 L1 18톤', '12월 14일 포장 3동 똥백 2 LOT', '12월 14일 입고 HH 36톤'].join('\n');
    const vr = plain(q.verifyAndRepairBatch([
      { date: '2026-12-14', kind: 'instruction', target: '출하', text: '출고 L1 18톤' },
      { date: '2026-12-14', kind: 'instruction', target: '포장3동', text: '똥백 2 LOT' },
      { date: '2026-12-14', kind: 'instruction', target: '???', text: '안녕하세요 반갑습니다' },
      { date: '2026-12-14', kind: 'instruction', target: 'memo', text: '특이사항: 3동 냉각수 누수' }
    ], src, 'gemini'));
    /* ① 어느 버튼에도 붙지 않는 줄은 기본 버튼에 억지로 넣지 않고 제외한다 */
    assert.equal(vr.items.some(x => /반갑습니다/.test(x.text)), false, '무관한 줄이 카드가 됐다: ' + JSON.stringify(vr.items.map(x => x.text)));
    /* ② 모든 항목이 양자 메타(qecStatus·bornProb·superposition)를 갖는다 */
    vr.items.forEach(it => {
      assert.ok(['LOCKED', 'HEALED', 'SQA-TUNNELED'].indexOf(it.qecStatus) > -1, 'qecStatus: ' + it.qecStatus);
      assert.ok(it.bornProb >= 0 && it.bornProb <= 100, 'bornProb 범위: ' + it.bornProb);
      assert.match(String(it.superposition), /^\|/, 'superposition 표기: ' + it.superposition);
    });
    const l1 = vr.items.find(x => x.target === 'outbound:L1');
    assert.ok(l1 && l1.bornProb > 50, '확실한 품목코드의 확률진폭이 낮다: ' + JSON.stringify(l1));
    assert.match(l1.superposition, /outbound/);
    /* ③ 특이사항 줄은 memo 로 남고 target 은 앱 규칙('*' 또는 구역) */
    const memo = vr.items.find(x => x.kind === 'memo');
    assert.ok(memo, '특이사항(kind memo)이 사라졌다');
    assert.notEqual(memo.target, 'memo');
    /* ④ quantum 요약 메타 */
    const qm = vr.verification.quantum;
    assert.ok(qm && typeof qm.qecLocked === 'number' && typeof qm.qecHealed === 'number', 'quantum 요약이 없다: ' + JSON.stringify(qm));
    assert.ok(typeof qm.sqaRefined === 'number' && typeof qm.avgEntropy === 'number');
    assert.equal(qm.qecLocked + qm.qecHealed, vr.items.length, 'QEC 집계가 항목 수와 다르다');
    assert.ok(qm.avgEntropy >= 0, '엔트로피가 음수다');
    /* ⑤ 로컬 파서도 같은 규칙 — 인사말 줄은 카드가 되지 않는다 */
    const loc = plain(q.localBatchItems('12월 14일 출고 L1 18톤\n안녕하세요 수고하십니다\n12월 14일 포장 3동 똥백 2 LOT', 'inbound'));
    assert.equal(loc.length, 2, '로컬 파서 카드 수: ' + JSON.stringify(loc.map(x => x.text)));
    assert.equal(loc.some(x => /수고하십니다/.test(x.text)), false, '인사말이 카드가 됐다');
    /* ⑥ 화면에는 기술 용어를 노출하지 않는다(내부 조용 처리) */
    const seg = html.slice(html.indexOf("aiBatchNoteSet('✨ 일괄 분배 처리 중"), html.indexOf("aiBatchNoteSet('✨ 일괄 분배 처리 중") + 900);
    const noteStrs = Array.from(seg.matchAll(/aiBatchNoteSet\('([^']*)'/g)).map(m => m[1]);
    assert.ok(noteStrs.length >= 2, '분석 안내 문구를 찾지 못했다');
    assert.equal(noteStrs.some(t => /QEC|양자|Born|SQA/i.test(t)), false, '상태창에 기술 용어가 노출된다: ' + JSON.stringify(noteStrs));
  } finally { quietWindow.stop(w); }
});

/* ───────────────── ⑫ 자동 선제 알림 카드 중단 (2026-12-13 수뽕 님) ───────────────── */
test('⑫ 자동 선제 알림 카드 — 비서실장 창에 저절로 뜨지 않고, 직접 물으면 그대로 답한다', async () => {
  const { w, errors } = await load();
  try {
    assert.deepEqual(errors, [], errors.join(' | '));
    /* 자동 검사는 아무 카드도 만들지 않는다 */
    assert.equal(w.jisuChiefTest.checkProactiveAlerts(), false, '자동 선제 알림이 아직 돈다');
    const before = w.document.querySelectorAll('#cbMsgs .cb-msg.ai').length;
    w.jisuChief.open();
    await sleep(150);
    const texts = Array.from(w.document.querySelectorAll('#cbMsgs .cb-msg.ai .cb-bub')).map(el => el.textContent.trim()).join(' | ');
    assert.equal(/청소가 7일 넘게|3시간 넘게 완료되지|교대 40분 전|미반영 예약|다음 교대에 넘길/.test(texts), false, '선제 알림 카드가 떴다: ' + texts.slice(0, 200));
    w.jisuChief.close(); w.jisuChief.open();
    await sleep(120);
    assert.ok(w.document.querySelectorAll('#cbMsgs .cb-msg.ai').length <= before + 2, '열 때마다 카드가 붙는다');
    /* 직접 물으면 그대로 답한다(집계·초지능 답변은 살아 있다) */
    const snap = w.buildChiefContextSnapshot();
    const rep = w.jisuQuotaShield.localChiefReply('18시 마감 확률 예측해줘', snap);
    assert.match(rep.reply, /18:00 마감 예측/);
    /* 수단은 남아 있다 — 07·17시 통화 브리핑·구역 자율토론·집계 함수 */
    assert.ok(/setInterval\(checkProactiveAlerts, 180000\)/.test(html), '자동 검사 주기 코드가 사라졌다');
    assert.ok(/function buildChiefProactiveAlerts\(/.test(html), '선제 경고 집계 함수가 사라졌다');
    assert.ok(/function scheduleBriefCheck\(/.test(html), '07·17시 브리핑 경로가 사라졌다');
    assert.ok(/window\.__jisuZoneDebate = \{/.test(html), '구역 자율토론이 사라졌다');
    assert.ok(/var PROACTIVE_AUTO_CARDS = false;/.test(html), '자동 카드 중단 스위치가 없다');
  } finally { quietWindow.stop(w); }
});
