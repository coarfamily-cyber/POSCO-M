// 실행: node --test tests/local-super-intel-20261214.test.js
// 2026-12-14 수뽕 님 — "POSCO-M 자체 AI 초지능 추가 업그레이드"
//   ① 질문 의도 가중치 분류(현황·병목 원인·18시 마감·이월 위험·구역 집중·재배치·통합·환경호기·입고중량)
//   ② 비서실장 자체 AI 심층 답변 — 실제 작업명·수치·근거·실행 3순위 (기록 없으면 '기록 없음')
//   ③ 자가검증 게이트·무료 한도 가드 호환 (외부 API 호출 0회, 감사 로그 기록)
//   ④ 구역별 자유대화(buildChiefReactFallback) — 3턴·언급 구역 먼저·실제 상태·반복 회피
//   ⑤ 자율토론(localZoneDebate) — 4턴 이상·실제 작업명·이월·마감 확률·실행 3순위·반복 회피
//   ⑥ 키 없는 경로(localAnswer)도 심층 답변, 기존 얕은 질문 경로는 그대로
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
const html = fs.readFileSync(path.join(ROOT, 'JISU', 'index.html'), 'utf8');
const sleep = ms => new Promise(r => setTimeout(r, ms));
const KST = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Seoul', year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date());
const shift = n => new Date(Date.parse(KST + 'T00:00:00Z') + n * 86400000).toISOString().slice(0, 10);
const MD = KST.slice(5, 7) + '. ' + KST.slice(8, 10) + '.';

const CMDS = [
  { id: 'd1', target: 'packaging', kind: 'instruction', text: '똥백 2 LOT', at: MD + ' 08:00', day: KST, carryCount: 2, carryFrom: shift(-2) },
  { id: 'd2', target: 'packaging', kind: 'instruction', text: '포장 6 LOT', at: MD + ' 08:05', day: KST },
  { id: 'd3', target: 'outbound', kind: 'instruction', text: '출고 L1 18 TON', at: MD + ' 08:10', day: KST, urgent: true },
  { id: 'd4', target: 'outbound:L1', kind: 'instruction', text: 'L1 18 TON 상차', at: MD + ' 08:20', day: KST, completed: true, done: 18 },
  { id: 'd5', target: 'production-a', kind: 'instruction', text: 'A라인 생산 4 LOT', at: MD + ' 08:30', day: KST },
  { id: 'd6', target: 'pitch', kind: 'instruction', text: '피치 부원료 1호기 2 TON', at: MD + ' 08:40', day: KST },
  { id: 'd7', target: 'environment', kind: 'instruction', text: '메인통로 2호기 청소', at: MD + ' 08:50', day: KST, completed: true },
  { id: 'd8', target: 'inbound', kind: 'instruction', text: 'HH 원료 28.5 TON 입고', at: MD + ' 09:00', day: KST }
];
const MEMOS = [
  { id: 'dm1', target: 'environment', text: '메인통로 물기 주의', at: MD + ' 08:00', day: KST },
  { id: 'dm2', target: '*', text: '야적 재정리 지시', at: MD + ' 08:10', day: KST, urgent: true, ack: true }
];
const INREC = {}; INREC[KST] = { rows: [
  { rid: 'x1', lot: 'HH2401', kg: 18000, car: '11가1234' },
  { rid: 'x2', lot: 'HH2402', kg: 10500, car: '22나5678' },
  { rid: 'x3', lot: 'SH2401', kg: 16000, car: '33다9012' }
], archivedRows: [] };
const SCHED = [{ id: 'ds1', date: shift(1), target: 'outbound', text: 'L1 18 TON 출고', kind: 'instruction' }];
const ENV = { u: { '1,2': { subs: { '분체': { s: 'done' }, '충진기': { s: 'work' }, '포장기': { s: '' }, '소성로': { s: '' } } } }, a: { subs: { '2호기': { s: '' }, '3호기': { s: '' } } } };
const ENVLOG = [{ day: shift(-9), unit: '3,4', equip: '분체' }, { day: shift(-11), unit: '메인통로', equip: '2호기' }];
const PB = [{ id: 'dp1', cat: '포장·입고', rule: '똥백은 포장 2동으로 우선 배정한다', hits: 3, at: KST, updatedAt: KST }];
const SIMEM = [
  { slot: KST + 'T08', pct: 40, rem: 5, top: 'packaging' },
  { slot: KST + 'T09', pct: 50, rem: 4, top: 'packaging' },
  { slot: KST + 'T10', pct: 55, rem: 3, top: 'outbound' }
];

/* JISU/*.js 로컬 로더 — login-gate.js 가 있어야 관리자 판정(isAdminDashOpen)이 산다 */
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
async function load(opts) {
  opts = opts || {};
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
      w.URL.createObjectURL = () => 'blob:fake-url'; w.URL.revokeObjectURL = () => { };
      /* 외부 호출 계수 — 자체 AI 는 한 번도 나가면 안 된다 */
      w.__netCalls = [];
      w.fetch = (url) => {
        const u = String(url);
        if (/\/api\/session$/.test(u)) return Promise.resolve({ ok: true, status: 200, json: () => Promise.resolve({ ok: true, mode: 'admin', uid: 'admin:JISU', role: 'admin', token: 'h.p.s' }) });
        w.__netCalls.push(u);
        return Promise.resolve({ ok: false, status: 400, json: () => Promise.resolve({ error: { message: 'no key' } }) });
      };
      w.XMLHttpRequest = class { open() { } send() { } setRequestHeader() { } addEventListener() { } };
      w.__JISU_DEBATE_PACE = { type: 4, gap: 60 };
      w.__JISU_DEBATE_IGNORE_HOURS = true;
      w.localStorage.setItem('jisu-admin-session-v1', JSON.stringify({ role: 'admin', id: 'JISU', sid: 'deep-super', device: 'desktop', at: Date.now() }));
      if (opts.empty) {
        w.localStorage.setItem('jisu-commands-v1', JSON.stringify([]));
        w.localStorage.setItem('jisu-memos-v1', JSON.stringify([]));
        return;
      }
      w.localStorage.setItem('jisu-commands-v1', JSON.stringify(CMDS));
      w.localStorage.setItem('jisu-memos-v1', JSON.stringify(MEMOS));
      w.localStorage.setItem('jisu-inbound-records-v1', JSON.stringify(INREC));
      w.localStorage.setItem('jisu-schedule-v1', JSON.stringify(SCHED));
      w.localStorage.setItem('jisu-env-v1', JSON.stringify(ENV));
      w.localStorage.setItem('jisu-env-log-v1', JSON.stringify(ENVLOG));
      w.localStorage.setItem('jisu-playbook-v1', JSON.stringify(PB));
      w.localStorage.setItem('jisu-si-memory-v1', JSON.stringify(SIMEM));
      Object.entries(opts.extra || {}).forEach(([k, v]) => w.localStorage.setItem(k, v));
    }
  });
  await sleep(1900);
  const p = { w: dom.window, dom, errors };
  opened.push(p);
  return p;
}
if (typeof test.after === 'function') test.after(async () => {
  opened.forEach(p => { try { p.w.__jisuClosed = true; } catch (_) { } quietWindow.stop(p.w); });
  await sleep(800);
});
const plain = v => JSON.parse(JSON.stringify(v));
async function waitIdle(w, ms) {
  const until = Date.now() + (ms || 15000);
  while (Date.now() < until) {
    try { if (!w.__jisuZoneDebate.isRunning()) return true; } catch (_) { return true; }
    await sleep(120);
  }
  return false;
}

let P0 = null;
async function page() { if (!P0) P0 = await load(); return P0; }

/* ─────────────── ① 질문 의도 가중치 분류 ─────────────── */
test('① 질문 의도를 가중치로 분류한다 — 심층 질문 9종 + 얕은 질문 오분류 0', async () => {
  const { w } = await page();
  const sh = w.jisuQuotaShield;
  assert.equal(typeof sh.classifyDeepIntent, 'function', 'classifyDeepIntent 가 없다');
  const I = q => plain(sh.classifyDeepIntent(q)).intent;
  assert.equal(I('초지능 전체 진단해줘'), 'intel');
  assert.equal(I('오늘 전체 현황 보고해줘'), 'status');
  assert.equal(I('병목 원인 분석해줘'), 'cause');
  assert.equal(I('18시 마감 확률 예측해줘'), 'deadline');
  assert.equal(I('내일 이월 위험 예측해줘'), 'carry');
  assert.equal(I('인력 재배치 시뮬레이션 해줘'), 'realloc');
  assert.equal(I('포장 2동 집중 진단해줘'), 'zone');
  assert.equal(I('특이사항·일정·입고중량·환경호기 통합 조회해줘'), 'integrated');
  assert.equal(I('환경 호기 청소 상태 어때'), 'env');
  assert.equal(I('입고 중량 알려줘'), 'inbound');
  /* 얕은 질문은 자체 코어로 보내지 않는다(기존 코드 집계 경로 유지) */
  assert.equal(I('지금 제일 급한 구역 어디야?'), 'general');
  assert.equal(I('오늘 입고 몇개남음?'), 'general');
  assert.equal(I('포장이랑 출고 중에 뭐가 밀려'), 'general');
  assert.equal(I('이월 다 정리해줘'), 'general');
  const zi = plain(sh.classifyDeepIntent('포장 2동 집중 진단해줘'));
  assert.equal(zi.zone, 'packaging', '구역 이름을 못 잡았다: ' + JSON.stringify(zi));
});

/* ─────────────── ② 비서실장 자체 AI 심층 답변 ─────────────── */
test('② 심층 답변이 실제 작업명·수치·근거·실행 3순위를 담는다', async () => {
  const { w, errors } = await page();
  assert.deepEqual(errors, [], errors.join(' | '));
  const sh = w.jisuQuotaShield;
  const snap = w.buildChiefContextSnapshot();
  const call = q => (sh.deepChiefReply(q, snap) || {}).reply || '';

  const intel = call('초지능 전체 진단해줘');
  assert.match(intel, /18:00 마감 예측: 달성 확률 \d+%/, intel);
  assert.match(intel, /\[납기\]/); assert.match(intel, /\[공정\]/); assert.match(intel, /\[안전\]/);
  assert.match(intel, /인력 재배치|전 공정 부하/);
  assert.match(intel, /실행 제안[\s\S]*1순위:[\s\S]*2순위:[\s\S]*3순위:/, '실행 3순위가 없다');

  const cause = call('병목 원인 분석해줘');
  assert.match(cause, /직접 원인/, cause);
  assert.match(cause, /상류 유입|상류 구역에 남은 작업 없음/, cause);
  assert.match(cause, /시간 압박/);
  assert.match(cause, /똥백 2 LOT|출고 L1 18 TON/, '실제 작업명이 빠졌다: ' + cause);

  const dl = call('18시 마감 확률 예측해줘');
  assert.match(dl, /18:00 마감 예측: 달성 확률 \d+%/);
  assert.match(dl, /필요 [\d.]+건\/h, 현재 [\d.]+건\/h/);
  assert.match(dl, /이월 위험/);

  const carry = call('내일 이월 위험 예측해줘');
  assert.match(carry, /똥백 2 LOT/, carry);
  assert.match(carry, /이월 2회/);

  const zone = call('포장 2동 집중 진단해줘');
  assert.match(zone, /포장\(2동\)|포장 2동/, zone);
  assert.match(zone, /똥백 2 LOT/);
  assert.match(zone, /상·하류/);

  const re = call('인력 재배치 시뮬레이션 해줘');
  assert.match(re, /Before|After/);
  assert.match(re, /→|->/);

  const inb = call('입고 중량 알려줘');
  assert.match(inb, /44\.5t/, inb);
  assert.match(inb, /HH 28\.5t/);

  const env = call('환경 호기 청소 상태 어때');
  assert.match(env, /7일\+ 미청소/);
  assert.match(env, /3,4호기 9일|3,4호기\(9일\)/, env);

  const integ = call('특이사항·일정·입고중량·환경호기 통합 조회해줘');
  assert.match(integ, /특이사항:/); assert.match(integ, /일정:/); assert.match(integ, /입고 중량:/); assert.match(integ, /환경 호기:/);

  const status = call('오늘 전체 현황 보고해줘');
  assert.match(status, /총 8건 중 완료 2건\(25%\)/, status);
  assert.match(status, /위험 순위/);
  assert.match(status, /플레이북 1건/);
});

test('② 기록이 없으면 숫자를 만들지 않고 "기록 없음"으로 답한다', async () => {
  const p = await load({ empty: true });
  const w = p.w;
  const snap = w.buildChiefContextSnapshot();
  const status = String(w.jisuQuotaShield.localChiefReply('오늘 전체 현황 보고해줘', snap).reply || '');
  assert.match(status, /기록이 없습니다|기록 없음/, status);
  const inb = String(w.jisuQuotaShield.localChiefReply('입고 중량 알려줘', snap).reply || '');
  assert.match(inb, /기록이 없습니다|기록 없음/, inb);
  assert.equal(/44\.5t|62\.5t/.test(status + inb), false, '없는 숫자를 만들었다: ' + status + inb);
});

/* ─────────────── ③ 자가검증·무료 한도 호환 ─────────────── */
test('③ 자가검증 게이트·감사 로그와 호환되고 외부 호출이 0회다', async () => {
  const { w } = await page();
  const sh = w.jisuQuotaShield;
  const snap = w.buildChiefContextSnapshot();
  const before = w.__netCalls.filter(u => /generativelanguage|api\/push|ntfy/.test(u)).length;
  const rep = sh.localChiefReply('병목 원인 분석해줘', snap);
  const checked = plain(sh.verifyAndRepairChief({ reply: rep.reply, actions: rep.actions || [] }, '병목 원인 분석해줘', snap, 'super-intel', { strict: true }));
  assert.ok(checked.reply && checked.reply.length > 40, '자가검증을 통과한 답변이 비었다');
  assert.ok(checked._verification && checked._verification.score >= 70, JSON.stringify(checked._verification));
  const logs = plain(sh.auditLog()).filter(l => l.channel === 'chief');
  assert.ok(logs.length >= 1, '감사 로그가 없다');
  /* 빈 응답은 자체 코어가 다시 만든다 */
  const regen = plain(sh.verifyAndRepairChief({ reply: '   ' }, '오늘 전체 현황 보고해줘', snap, 'gemini'));
  assert.match(regen.reply, /전체 현황|18:00 마감/, '빈 응답 복구가 자체 코어 답변이 아니다: ' + regen.reply);
  const after = w.__netCalls.filter(u => /generativelanguage|api\/push|ntfy/.test(u)).length;
  assert.equal(after, before, '자체 AI 가 외부 API·푸시로 나갔다');
  /* 무료 한도(429) 상태여도 자체 코어는 그대로 답한다 */
  w.localStorage.setItem('jisu-quota-cd-v1', JSON.stringify({ 'gemini-3.1-flash-lite': Date.now() + 600000 }));
  const still = String(sh.localChiefReply('18시 마감 확률 예측해줘', snap).reply || '');
  assert.match(still, /18:00 마감 예측/);
});

/* ─────────────── ④ 구역별 자유대화 ─────────────── */
test('④ 자유 반응 3턴 — 언급 구역 먼저·실제 상태·같은 문구 반복 없음', async () => {
  const { w } = await page();
  const api = w.__jisuZoneDebate;
  const state = api.collectZoneState();
  const t1 = plain(api.buildChiefReactFallback(state, '출고 L1 어떻게 되고 있어?'));
  assert.equal(t1.length, 3, JSON.stringify(t1));
  assert.equal(t1[0].zone, 'outbound', '언급 구역이 먼저가 아니다');
  assert.match(t1[0].text, /방금 말씀 들었어/);
  t1.forEach(t => assert.ok(t.text.length > 6 && t.text.length <= 80, '문구 길이 이상: ' + t.text));
  const joined = t1.map(t => t.text).join(' ');
  assert.match(joined, /잔여 \d+건|잔여 0건/, '실제 잔여 건수가 빠졌다: ' + joined);
  assert.match(joined, /출고 L1 18 TON|똥백 2 LOT/, '실제 작업명이 빠졌다: ' + joined);
  /* 두 번째 호출은 같은 문구를 그대로 쓰지 않는다 */
  const t2 = plain(api.buildChiefReactFallback(state, '출고 L1 어떻게 되고 있어?'));
  assert.notDeepEqual(t2.map(t => t.text), t1.map(t => t.text), '같은 질문에 같은 문구를 반복했다');
  /* 입고 질문은 입고가 먼저 */
  const t3 = plain(api.buildChiefReactFallback(state, '입고 상태 알려줘'));
  assert.equal(t3[0].zone, 'inbound');
  assert.match(t3[0].text, /알겠어, 입고/);
});

/* ─────────────── ⑤ 자율토론 ─────────────── */
test('⑤ 자율토론 — 4턴 이상·실제 작업명·이월·마감 확률·실행 3순위·반복 회피', async () => {
  const { w } = await page();
  const sh = w.jisuQuotaShield;
  const api = w.__jisuZoneDebate;
  const state = api.collectZoneState();
  const persona = {
    outbound: { type: '주도형' }, inbound: { type: '안정형' }, production: { type: '분석형' },
    packaging: { type: '실용형' }, 'packaging-d': { type: '사교형' }, pitch: { type: '창의형' }, environment: { type: '공감형' }
  };
  const ov = api.longOverdueZones(state);
  const d1 = plain(sh.localZoneDebate(state, 'warning', persona, ov));
  assert.ok(d1.turns.length >= 4, '4턴 미만: ' + JSON.stringify(d1.turns));
  assert.ok(d1.verdict.actions.length >= 2, '실행 순위 부족');
  const body = d1.turns.map(t => t.text).join(' ') + ' ' + d1.verdict.headline;
  assert.match(body, /18시 마감 \d+%|18:00 마감 확률은 \d+%/, '마감 확률이 대화·결론에 없다: ' + body);
  assert.match(body, /똥백 2 LOT|출고 L1 18 TON|포장 6 LOT/, '실제 작업명이 빠졌다: ' + body);
  assert.match(body, /이월/, '이월 언급이 없다');
  d1.turns.forEach(t => assert.ok(t.text.trim().length >= 3, '빈 발언: ' + JSON.stringify(t)));
  /* 자가검증(턴 무결성)도 그대로 통과한다 */
  const fixed = plain(sh.verifyAndRepairDebate(d1, state, 'warning', persona, ov, 'super-intel'));
  assert.ok(fixed.turns.length >= 3, '검증 후 턴이 사라졌다');
  assert.ok(fixed.verdict.actions.length >= 2);
  /* 두 번째 토론은 다른 문구를 쓴다 */
  const d2 = plain(sh.localZoneDebate(state, 'warning', persona, ov));
  assert.notDeepEqual(d2.turns.map(t => t.text), d1.turns.map(t => t.text), '토론 문구가 그대로 반복됐다');
});

/* ─────────────── ⑥ 키 없는 경로 ─────────────── */
test('⑥ 키 없는 말풍선도 심층 답변, 얕은 질문은 기존 경로 유지', async () => {
  const { w } = await page();
  const snap = w.buildChiefContextSnapshot();
  const ans = q => String(w.jisuChiefTest.localAnswer(snap, q));
  const dl = ans('18시 마감 확률 예측해줘');
  assert.match(dl, /18:00 마감 예측/, dl);
  assert.match(dl, /<ul class="cb-plan">/, '말풍선 HTML 목록이 아니다');
  assert.match(dl, /실행 제안/);
  const cause = ans('병목 원인 분석해줘');
  assert.match(cause, /직접 원인|상류 유입/, cause);
  /* 기존 얕은 질문 경로 보존 */
  assert.match(ans('지금 제일 급한 구역 어디야?'), /가장 급한 구역은/);
  assert.match(ans('생산 몇 건이야?'), /생산 A~H 통합/);
  assert.match(ans('이월 다 정리해줘'), /이월 <b>1건<\/b>/);
});

/* ─────────────── ⑦ 화면·규칙 무변경 확인 ─────────────── */
test('⑦ 주소·빌드 태그·유료 API 금지 규칙이 그대로다', async () => {
  const build = (html.match(/<meta name="jisu-build" content="(\d{12})">/) || [])[1];
  assert.ok(build, '빌드 태그가 없다');
  assert.match(html, /<script id="jisu-quota-shield-js">/);
  assert.match(html, /deepChiefReply: deepChiefReply/);
  const deepStart = html.indexOf('[자체 초지능 v2 · 2026-12-14]');
  const deepEnd = html.indexOf('/* ── 자체 고성능 엔진 ①', deepStart);
  const block = html.slice(deepStart, deepEnd);
  assert.ok(block.length > 20000, '자체 코어 블록을 찾지 못했다');
  assert.equal(/fetch\(|XMLHttpRequest|generativelanguage|ntfy/i.test(block), false, '자체 코어가 외부 API를 부른다');
  assert.match(html, /https:\/\/coarfamily-cyber\.github\.io\/POSCO-M\/JISU\//, '라이브 주소 표기가 사라졌다');
});
