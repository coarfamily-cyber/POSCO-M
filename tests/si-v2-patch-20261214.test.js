// 실행: node --test tests/si-v2-patch-20261214.test.js
// 2026-12-14 수뽕 님 첨부 `Posco M Jisu 초지능 자가검증 업데이트 패치 20261214` 를 현재 main(122e6a9 · 자체 초지능 v2)에 통합 적용한 뒤의 검증.
//   ① 소스 사양 — Patch 1-A/1-B/2-A/2-B/3/4-A/4-B/5 여덟 앵커가 모두 반영되고 금지 규칙(2버튼·무료 API)이 그대로다
//   ② `parseKoreanDate` — 연말(11~12월)→연초(1~2월) 자동 롤오버·2자리 연도·붙임 표기·다다음주/이번주 (고정 시계 샌드박스)
//   ③ `runSuperIntelligence` — 2-Hop 연쇄 경로(ripplePaths)·근무 위상(shiftPhase)·리스크 페널티(riskPenalty)·3인 위원회 등급/합의안
//   ④ `verifyAndRepairChief` — 빈 작업 차단 · 외부 모델(strict=false) 0.92 완전중복 차단 · 자체 엔진 0.85 차단
//   ⑤ `verifyAndRepairChief` — move_work 목적지 구역키 자동교정(앱 실행기 필드 newTarget 포함)
//   ⑥ `verifyAndRepairDebate` — 마크다운 기호 제거·180자 트림·primaryZone 교정
//   ⑦ `getLearnedPatterns` — 완료율 추세(trend)·피크 시간대(peakHour) 학습 + status() 노출
//   ⑧ `status()` — engineVersion(2026-12-20 v8 패치에서 '2026.12.20-si-v8' 로 갱신)·recentRepairs(최근 5건)
//   ⑨ 자체 심층 추론 코어(deepChiefReply) 연계 — 위원회 등급/합의안·리스크 페널티·2단 연쇄 경로·학습 추세
// jsdom + 가짜 Firebase + fetch 스텁(429). 운영 DB·Gemini·Web Push·ntfy 로 나가지 않는다.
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
const plain = v => JSON.parse(JSON.stringify(v));

/* ── 씨앗: 입고에 긴급·장기 이월이 몰리고 생산 A/B 라인이 돌아 포장·출고로 2단 연쇄가 서는 상태 ── */
const SEED_CMD = [
  { id: 'v1', target: 'inbound', kind: 'instruction', text: '입고 HH 36 TON', at: '12. 14. 08:00', day: KST, urgent: true },
  { id: 'v2', target: 'inbound', kind: 'instruction', text: '입고 사각박스 576 EA', at: '12. 14. 08:10', day: KST, carryCount: 3, carryFrom: '2026-12-11' },
  { id: 'v3', target: 'inbound', kind: 'instruction', text: '입고 캡 640 EA', at: '12. 14. 08:20', day: KST, carryCount: 2 },
  { id: 'v4', target: 'production-a', kind: 'instruction', text: 'A라인 생산 4 LOT', at: '12. 14. 08:30', day: KST, carryCount: 2 },
  { id: 'v5', target: 'production-b', kind: 'instruction', text: 'B라인 생산 3 LOT', at: '12. 14. 08:40', day: KST, urgent: true },
  { id: 'v6', target: 'packaging', kind: 'instruction', text: '똥백 2 LOT', at: '12. 14. 08:50', day: KST, carryCount: 2 },
  { id: 'v7', target: 'packaging', kind: 'instruction', text: '포장 2동 톤백 라벨 부착 지시 확인', at: '12. 14. 09:00', day: KST },
  { id: 'v8', target: 'outbound', kind: 'instruction', text: '출고 L1 18 TON', at: '12. 14. 09:10', day: KST },
  { id: 'v9', target: 'outbound', kind: 'instruction', text: '출고 L5 10 TON', at: '12. 14. 09:20', day: KST, completed: true }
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
      w.fetch = u => {
        const s = String(u);
        if (/\/api\/session$/.test(s)) return Promise.resolve({ ok: true, status: 200, json: () => Promise.resolve({ ok: true, mode: 'admin', uid: 'admin:JISU', role: 'admin', token: 'h.p.s' }) });
        w.__netCalls.push(s);
        return Promise.resolve({ ok: false, status: 429, json: () => Promise.resolve({ error: { message: 'quota exceeded' } }) });
      };
      w.XMLHttpRequest = class { open() { } send() { } setRequestHeader() { } addEventListener() { } };
      w.__JISU_DEBATE_PACE = { type: 4, gap: 200 };
      w.__JISU_DEBATE_IGNORE_HOURS = true;
      w.localStorage.setItem('jisu-admin-session-v1', JSON.stringify({ role: 'admin', id: '7777', sid: 'si-v2', device: 'desktop', at: Date.now() }));
      w.localStorage.setItem('jisu-commands-v1', JSON.stringify(SEED_CMD));
      Object.entries(extra || {}).forEach(([k, v]) => w.localStorage.setItem(k, v));
    }
  });
  await sleep(2000);
  const p = { w: dom.window, dom, errors };
  opened.push(p);
  return p;
}
if (typeof test.after === 'function') test.after(async () => {
  opened.forEach(p => { try { p.w.__jisuClosed = true; } catch (_) { } quietWindow.stop(p.w); });
  await sleep(800);
});

let P0 = null;
async function page() { if (!P0) P0 = await load(); return P0; }

/* ─────────────── ① 소스 사양 ─────────────── */
test('① 패치 8개 앵커가 모두 반영되고 금지 규칙(2버튼·무료 API)이 그대로다', () => {
  const must = [
    [/연말\(11~12월\)에 연초\(1~2월\) 날짜가 입력되면 다음 해로 자동 롤오버/, 'Patch 1-A 연말→연초 롤오버'],
    [/'production':\s*\['packaging','packaging-d','outbound'\]/, 'Patch 1-B production 인과 엣지'],
    [/내용 없는 빈 작업 등록 차단/, 'Patch 2-A 빈 작업 차단'],
    [/var dupCut = strict \? 0\.85 : 0\.92;/, 'Patch 2-A 외부 모델 0.92 완전중복 컷'],
    [/이동 목적지 구역키 자동교정/, 'Patch 2-B move_work 목적지 교정'],
    [/장문 발언 자동 트림/, 'Patch 3 장문 180자 트림'],
    [/핵심 구역\(primaryZone\) 보정/, 'Patch 3 primaryZone 교정'],
    [/peakHour: peakHr,\s*\n\s*trend: trend/, 'Patch 4-A trend/peakHour'],
    [/var ripplePaths = \[\];/, 'Patch 4-B 2-Hop 경로 추적'],
    [/shiftPhase: shiftPhase,/, 'Patch 4-B 근무 위상'],
    [/riskPenalty: riskPenalty,/, 'Patch 4-B 리스크 페널티'],
    [/level: riskLevel,\s*\n\s*consensusScore: consensusScore,/, 'Patch 4-B 위원회 등급·합의안'],
    [/engineVersion: '2026\.12\.24-si-v10'/, 'Patch 5 엔진 버전 태그'],
    [/recentRepairs: recentRepairs/, 'Patch 5 최근 수리 로그']
  ];
  must.forEach(([re, name]) => assert.ok(re.test(html), name + ' 가 없다'));
  /* 불변: 로그인 게이트·상단 🔊📞 2버튼·외부 유료 API 미사용 */
  assert.match(html, /JISU_AUTH_GATE/, '로그인 게이트 참조가 사라졌다');
  const row = html.slice(html.indexOf('id="cbCallRow"'), html.indexOf('<button type="button" class="cb-close"'));
  assert.equal(row.length > 0, true, '통화 줄을 찾지 못했다');
  assert.equal((row.match(/🔊/g) || []).length, 1, '🔊 버튼이 1개가 아니다');
  assert.equal((row.match(/id="cbCallSpk"/g) || []).length, 1, '스피커 버튼(cbCallSpk)이 없다');
  assert.equal((row.match(/id="cbCallStart"/g) || []).length, 1, '통화 버튼(cbCallStart)이 없다');
  assert.equal((row.match(/class="cb-live-btn/g) || []).length, 2, '통화 줄 버튼은 2개여야 한다');
  assert.equal(/generativelanguage\.googleapis\.com[^\n]*?key=(?!.*localStorage)/.test(html), true, 'Gemini 호출 경로 자체가 사라졌다(무료 한도 가드 경로 확인 불가)');
  /* 2-Hop 2차 감쇠 0.12 · 병렬 라인 중복 가산 금지(hop2Done) */
  assert.match(html, /srcLoad \* 0\.12/, '2차 감쇠 0.12 가 없다');
  assert.match(html, /if\(!hop2 \|\| hop2Done\[hop2Key\]\) return;/, '병렬 라인 중복 가산 방지가 없다');
});

/* ─────────────── ② parseKoreanDate ─────────────── */
test('② 연말→연초 롤오버·2자리 연도·붙임 표기·상대 요일(다다음주/이번주)', () => {
  const b = html.indexOf('function parseKoreanDate(text, fallbackYmd){');
  const e = html.indexOf('var ZONE_RULES = [');
  assert.ok(b > 0 && e > b, 'parseKoreanDate 구간을 찾지 못했다');
  const code = html.slice(b, e);
  const isValidYmd = ymd => {
    const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(ymd || ''));
    if (!m) return false;
    const d = new Date(Date.UTC(+m[1], +m[2] - 1, +m[3]));
    return d.getUTCFullYear() === +m[1] && d.getUTCMonth() + 1 === +m[2] && d.getUTCDate() === +m[3];
  };
  const at = base => {
    const baseMs = Date.parse(base + 'T00:00:00Z');
    const kstYmd = off => new Date(baseMs + (Number(off) || 0) * 86400000).toISOString().slice(0, 10);
    const kstNowDate = () => new Date(baseMs);
    const fn = new Function('isValidYmd', 'kstYmd', 'kstNowDate', code + '\nreturn parseKoreanDate;')(isValidYmd, kstYmd, kstNowDate);
    /* 그 날짜를 기준일(fallback)로 넘기는 헬퍼 — 실제 앱은 오늘을 fallback 으로 준다 */
    return (s, f) => fn(s, f === undefined ? base : f);
  };
  const dec = at('2026-12-14');   /* 월요일 · 연말 */
  const dec5 = at('2026-12-05');  /* 토요일 · 12월 */
  const jun = at('2026-06-10');   /* 수요일 · 연중 */
  const pick = (fn, s, f) => fn(s, f);

  /* 연말(12월)에 연초(1~2월) → 다음 해 자동 롤오버 */
  assert.equal(pick(dec, '1월 5일'), '2027-01-05', '12월에 "1월 5일" 이 다음 해로 넘어가지 않았다');
  assert.equal(pick(dec, '1/5'), '2027-01-05', '12월에 "1/5" 이 다음 해로 넘어가지 않았다');
  assert.equal(pick(dec, '2월 28일'), '2027-02-28', '2월도 롤오버 대상이어야 한다');
  assert.equal(pick(dec5, '1월 5일'), '2027-01-05', '11~12월이면 12월 5일 기준도 롤오버 대상이다');
  assert.equal(pick(dec, '3월 2일'), '2026-03-02', '롤오버는 1~2월만(패치 규칙)');
  assert.equal(pick(dec, '12월 20일'), '2026-12-20', '같은 해 12월 날짜는 그대로');
  /* "작년/지난해" 가 붙으면 롤오버하지 않는다 */
  assert.equal(pick(dec, '작년 1월 5일'), '2026-01-05', '"작년 1월 5일" 이 롤오버됐다');
  assert.equal(pick(dec, '내년 1월 5일'), '2027-01-05', '"내년" 이 롤오버되지 않았다');
  /* 연중에는 롤오버 없음 */
  assert.equal(pick(jun, '1월 5일'), '2026-01-05', '연중인데 다음 해로 넘어갔다');
  /* 2자리 연도 · 공백 없는 붙임 표기 */
  assert.equal(pick(dec, '26.12.15'), '2026-12-15', '2자리 연도 표기를 읽지 못했다');
  assert.equal(pick(dec, '12월15일'), '2026-12-15', '공백 없는 "12월15일" 을 읽지 못했다');
  assert.equal(pick(dec, '2027-01-05'), '2027-01-05', '4자리 연도 표기가 깨졌다');
  /* 상대 요일 — 월요일(2026-12-14) 기준 */
  assert.equal(pick(dec, '금요일'), '2026-12-18', '이번 주 금요일 계산이 틀렸다');
  assert.equal(pick(dec, '다음주 월요일'), '2026-12-21', '"다음주 월요일" 계산이 틀렸다');
  assert.equal(pick(dec, '다다음주 월요일'), '2026-12-28', '"다다음주 월요일" 계산이 틀렸다');
  assert.equal(pick(dec, '이번주 월요일'), '2026-12-14', '"이번주 월요일" 은 당일이다');
  /* 오늘·내일·모레·글피 */
  assert.equal(pick(dec, '오늘'), '2026-12-14');
  assert.equal(pick(dec, '내일'), '2026-12-15');
  assert.equal(pick(dec, '모레'), '2026-12-16');
  assert.equal(pick(dec, '글피'), '2026-12-17');
  /* 날짜가 없으면 fallback 그대로 */
  assert.equal(pick(dec, '알아서 해줘', '2026-12-20'), '2026-12-20', 'fallback 이 사라졌다');
});

/* ─────────────── ③ runSuperIntelligence V2 ─────────────── */
test('③ 초지능 V2 — 2-Hop 연쇄 경로·근무 위상·리스크 페널티·3인 위원회 등급/합의안', async () => {
  const { w, errors } = await page();
  assert.deepEqual(errors, [], errors.join(' | '));
  const sh = w.jisuQuotaShield;
  const snap = w.buildChiefContextSnapshot();
  const si = plain(sh.diagnose(snap));

  /* 근무 위상 — 지금 KST 시각과 일치해야 한다 */
  const hour = Number(new Intl.DateTimeFormat('en-GB', { timeZone: 'Asia/Seoul', hour: '2-digit', hour12: false }).format(new Date()));
  const phase = hour < 8 ? 'pre-shift' : (hour < 18 ? 'active' : 'post-close');
  assert.equal(si.shiftPhase, phase, '근무 위상이 시각과 다르다: ' + si.shiftPhase + ' vs ' + phase);
  if (si.shiftPhase === 'pre-shift') assert.equal(si.remainHrs, 10);
  if (si.shiftPhase === 'post-close') assert.equal(si.remainHrs, 0.25);
  if (si.shiftPhase === 'active') assert.ok(si.remainHrs > 0 && si.remainHrs <= 10, '잔여 시간: ' + si.remainHrs);

  /* 리스크 페널티 — 0~18 정수 */
  assert.equal(Number.isInteger(si.riskPenalty), true, 'riskPenalty 가 정수가 아니다');
  assert.ok(si.riskPenalty >= 0 && si.riskPenalty <= 18, 'riskPenalty 범위: ' + si.riskPenalty);

  /* 2-Hop 연쇄: 입고(>=6) → 생산 → 출고 경로가 추적된다 */
  const byKey = {};
  si.top3.forEach(m => { byKey[m.key] = m; });
  const inbound = byKey.inbound;
  assert.ok(inbound && inbound.baseLoad >= 6, '씨앗의 입고 부하가 6 미만이라 2-Hop 을 검증할 수 없다: ' + JSON.stringify(inbound));
  assert.ok(si.ripplePaths.length >= 1, '2-Hop 경로(ripplePaths)가 비었다: ' + JSON.stringify(si.ripplePaths));
  assert.ok(si.ripplePaths.some(p => /^입고 → .+ → 출고$/.test(p)), '입고→생산→출고 경로 문구가 없다: ' + JSON.stringify(si.ripplePaths));
  /* 병렬 라인(생산 A~D·통합 생산) 중복 가산 금지 — 포장이 받는 2차 유입은 출처당 한 번 */
  const packRip = Number((si.top3.find(m => m.key === 'packaging') || { rippleIn: 0 }).rippleIn) || 0;
  assert.ok(packRip <= Number((inbound.baseLoad * 0.12).toFixed(1)) + 0.3, '병렬 라인 경유 2차 유입이 중복 가산됐다: 포장 rippleIn ' + packRip);

  /* 3인 위원회 등급·합의안 */
  assert.ok(['정상', '주의', '경계', '위급'].includes(si.council.level), '위험 등급이 이상하다: ' + si.council.level);
  assert.ok(String(si.council.consensus).indexOf('[' + si.council.level + ']') === 0, '합의안이 등급으로 시작하지 않는다: ' + si.council.consensus);
  assert.match(si.council.consensus, /우선 해소|균형 유지/);
  assert.match(si.council.delivery, /출고 잔여 \d+건/);
  assert.match(si.council.process, /최대 리스크|부하 균형/);

  /* 마감 확률 = 시그모이드 원값 − 리스크 페널티 (5~99 클램프) */
  const tot = plain(sh.snapshotView(snap)).totals;
  const remItems = (tot.pending || 0) + (tot.carried || 0) + (tot.working || 0) * 0.4;
  const effVel = si.curVelocity > 0.2 ? si.curVelocity : Math.max(1.2, (tot.total || 1) / 8.5);
  const ratio = remItems <= 0.1 ? 3.0 : effVel / Math.max(0.1, si.reqVelocity);
  const rawProb = remItems <= 0.1 ? 99 : Math.round(100 / (1 + Math.exp(-2.1 * (ratio - 0.85))));
  const expect = remItems <= 0.1 ? 99 : Math.max(5, Math.min(99, rawProb - si.riskPenalty));
  assert.equal(si.deadlineProb, expect, '마감 확률 계산이 패치 규칙과 다르다(원값 ' + rawProb + ' · 페널티 ' + si.riskPenalty + ')');
  /* 재배치는 항상 개선폭 0 이상 */
  if (si.reallocation) {
    assert.ok(si.reallocation.afterProb >= si.reallocation.beforeProb, '재배치 후 확률이 떨어졌다');
    assert.equal(si.reallocation.gainPct, si.reallocation.afterProb - si.reallocation.beforeProb);
  }
  /* 학습 메모리 반환 — trend/peakHour 필드가 있다 */
  assert.ok(['improving', 'degrading', 'steady'].includes(si.learned.trend), 'trend 값: ' + si.learned.trend);
  assert.ok(si.learned.peakHour === null || /^\d{2}시$/.test(si.learned.peakHour), 'peakHour 값: ' + si.learned.peakHour);
});

/* ─────────────── ④ 비서실장 자가검증 — 빈 작업·중복 차단 ─────────────── */
test('④ 빈 작업 차단 + 자체 엔진 0.85·외부 모델 0.92 중복 차단', async () => {
  const { w } = await page();
  const sh = w.jisuQuotaShield;
  const snap = w.buildChiefContextSnapshot();
  const call = (actions, text, strict) => plain(sh.verifyAndRepairChief({ reply: '등록 준비합니다.', actions, followups: ['확인'] }, text || '등록해줘', snap, strict ? 'local' : 'gemini', { strict: !!strict }));

  /* 빈 작업·공백 작업은 등록하지 않는다 */
  const empty = call([{ type: 'add_work', target: 'inbound', text: '   ', day: KST }], '입고 등록', true);
  assert.equal(empty.actions.length, 0, '빈 작업이 남았다: ' + JSON.stringify(empty.actions));
  assert.ok(empty._verification.warnings.some(x => /빈 작업/.test(x)), '빈 작업 경고가 없다: ' + JSON.stringify(empty._verification.warnings));

  /* 완전 중복(1.0) — 자체 엔진·외부 모델 모두 차단 */
  [true, false].forEach(strict => {
    const out = call([{ type: 'add_work', target: 'inbound', text: '입고 HH 36 TON', day: KST }], '입고 또 등록', strict);
    assert.equal(out.actions.length, 0, (strict ? '자체 엔진' : '외부 모델') + ' 완전 중복이 남았다');
    assert.ok(out._verification.warnings.some(x => /중복 작업/.test(x)), '중복 경고가 없다');
  });

  /* 부분 중복(약 0.857) — 자체 엔진(0.85)은 차단, 외부 모델(0.92)은 통과 */
  const near = '포장 2동 톤백 라벨 부착 지시 검토';
  const own = call([{ type: 'add_work', target: 'packaging', text: near, day: KST }], '포장 지시 검토', true);
  assert.equal(own.actions.length, 0, '자체 엔진 0.85 컷이 동작하지 않았다');
  const ext = call([{ type: 'add_work', target: 'packaging', text: near, day: KST }], '포장 지시 검토', false);
  assert.equal(ext.actions.length, 1, '외부 모델의 0.857 유사 작업까지 지웠다(0.92 컷 위반)');
});

/* ─────────────── ⑤ move_work 목적지 구역키 자동교정 ─────────────── */
test('⑤ move_work 목적지 구역키를 자동교정한다(newTarget·toTarget 모두)', async () => {
  const { w } = await page();
  const sh = w.jisuQuotaShield;
  const snap = w.buildChiefContextSnapshot();
  const call = (act) => plain(sh.verifyAndRepairChief({ reply: '옮기겠습니다.', actions: [act] }, '포장 3동으로 옮겨줘', snap, 'gemini', { strict: false }));

  /* 앱 실행기 필드(newTarget) */
  const a1 = call({ type: 'move_work', id: 'v6', newTarget: '포장3동' });
  assert.equal(a1.actions.length, 1, 'move_work 가 사라졌다: ' + JSON.stringify(a1.actions));
  assert.equal(a1.actions[0].newTarget, 'packaging-d', 'newTarget 교정 실패: ' + a1.actions[0].newTarget);
  assert.ok(a1._verification.repairs.some(r => /이동 목적지 구역키 자동교정/.test(r)), '교정 기록이 없다');

  /* 외부 모델 표기(toTarget) */
  const a2 = call({ type: 'move_work', id: 'v6', toTarget: '출고' });
  assert.equal(a2.actions[0].toTarget, 'outbound', 'toTarget 교정 실패: ' + a2.actions[0].toTarget);

  /* 이미 정상인 구역키는 건드리지 않는다 */
  const a3 = call({ type: 'move_work', id: 'v6', newTarget: 'environment' });
  assert.equal(a3.actions[0].newTarget, 'environment');
  assert.equal(a3._verification.repairs.some(r => /이동 목적지/.test(r)), false, '정상 키를 교정했다');
});

/* ─────────────── ⑥ 자유대화 자가검증 — 마크다운/장문/primaryZone ─────────────── */
test('⑥ 자유대화 — 마크다운 제거·180자 트림·primaryZone 교정', async () => {
  const { w } = await page();
  const api = w.__jisuZoneDebate;
  const state = api.collectZoneState();
  const persona = { outbound: { type: '주도형' }, inbound: { type: '안정형' }, production: { type: '분석형' }, packaging: { type: '실용형' } };
  const long = '가'.repeat(240);
  const out = plain(w.jisuQuotaShield.verifyAndRepairDebate({
    turns: [
      { zone: 'outbound', text: '**출고** 먼저 갑니다 `코드` 제거' },
      { zone: 'inbound', text: long },
      { zone: 'packaging', text: '포장은 똥백부터 처리합니다' },
      { zone: 'environment', text: '환경은 오후에 점검합니다' }
    ],
    verdict: { headline: '출고와 포장 순서를 다시 잡아야 합니다', actions: ['1순위: 출고', '2순위: 포장'], primaryZone: 'nonsense' }
  }, state, 'warning', persona, [], 'gemini'));
  assert.equal(out.turns.length, 4, '턴 수가 달라졌다: ' + JSON.stringify(out.turns));
  out.turns.forEach(t => {
    assert.equal(/\*\*|__|`/.test(t.text), false, '마크다운 기호가 남았다: ' + t.text);
    assert.ok(t.text.length <= 180, '180자를 넘었다: ' + t.text.length);
  });
  assert.ok(/\.\.\.$/.test(out.turns[1].text), '장문이 트림 표기로 끝나지 않는다');
  assert.ok(out._verification.repairs.some(r => /장문 발언 자동 트림/.test(r)), '트림 기록이 없다');
  assert.ok(['outbound', 'inbound', 'packaging', 'packaging-d', 'production', 'pitch', 'environment'].includes(out.verdict.primaryZone), 'primaryZone 이 유효 구역이 아니다: ' + out.verdict.primaryZone);
  assert.ok(out._verification.repairs.some(r => /primaryZone/.test(r)), 'primaryZone 교정 기록이 없다');
});

/* ─────────────── ⑦ 자가학습 trend/peakHour ─────────────── */
test('⑦ 만성 병목 메모리에서 완료율 추세와 피크 시간대를 학습한다', async () => {
  /* 규칙 검증은 시계·앱 자동 기록과 무관한 샌드박스에서 한다(jsdom 안에서는 로드 중 스냅샷이 한 건 더 쌓여 표본 수가 흔들린다) */
  const b = html.indexOf('function getLearnedPatterns(){');
  const e = html.indexOf('function runSuperIntelligence(snap){');
  assert.ok(b > 0 && e > b, 'getLearnedPatterns 구간을 찾지 못했다');
  const code = html.slice(b, e);
  const ZONE_NAME_MAP = { inbound: '입고', packaging: '포장', outbound: '출고' };
  const mk = hist => new Function('loadJson', 'MEM_KEY', 'ZONE_NAME_MAP', code + '\nreturn getLearnedPatterns;')(() => hist, 'k', ZONE_NAME_MAP);
  const H = (hh, pct, top) => ({ slot: '2026-12-14T' + hh, pct: pct, rem: 3, top: (top === undefined ? 'inbound' : top) });

  /* 표본 0건 — 기본값 */
  assert.deepEqual(mk([])(), { samples: 0, chronicZone: null, chronicZoneKey: null, chronicHits: 0, chronicTop: null, avgPct: 0, peakHour: null, trend: 'steady' });

  /* 표본 3건 이하는 추세 판정 없음(steady) */
  assert.equal(mk([H('08', 30), H('09', 35), H('10', 70)])() .trend, 'steady', '표본 3건에서 추세를 단정했다');
  /* 4건 이상 — 최근 절반이 6%p 이상 높으면 improving, 낮으면 degrading */
  assert.equal(mk([H('08', 30), H('09', 35), H('10', 70), H('11', 80)])() .trend, 'improving');
  assert.equal(mk([H('13', 85), H('14', 80), H('15', 45), H('16', 40)])() .trend, 'degrading');
  assert.equal(mk([H('08', 60), H('09', 62), H('10', 63), H('11', 61)])() .trend, 'steady', '차이 3%p 는 추세 아님');

  /* 피크 시간대 — 가장 자주 병목이 선 시간, 동률이면 이른 시각(정수 키 정렬 함정 방지) */
  assert.equal(mk([H('08', 40), H('10', 50), H('10', 55), H('11', 60)])() .peakHour, '10시');
  assert.equal(mk([H('08', 40), H('10', 50), H('11', 60), H('12', 65)])() .peakHour, '08시', '동률이면 이른 시각이어야 한다');
  assert.equal(mk([H('09', 40), H('14', 50)])() .peakHour, '09시', '동률이면 이른 시각이어야 한다');
  /* 병목이 기록되지 않은 스냅샷은 시간 집계에서 빠진다 */
  assert.equal(mk([H('08', 40, ''), H('08', 40, ''), H('09', 50)])() .peakHour, '09시');
  /* 만성 병목 구역 — 이름·키·횟수 */
  const chron = mk([H('08', 40, 'outbound'), H('09', 45, 'outbound'), H('10', 50, 'inbound')])();
  assert.equal(chron.chronicZoneKey, 'outbound');
  assert.equal(chron.chronicZone, '출고');
  assert.equal(chron.chronicHits, 2);
  assert.deepEqual(chron.chronicTop, { key: 'outbound', count: 2 }, 'v3 chronicTop 노출');
  assert.equal(chron.avgPct, 45);

  /* 앱에서는 status() 로 그대로 노출된다 */
  const p1 = await load({
    'jisu-si-memory-v1': JSON.stringify([H('08', 30), H('08', 35), H('10', 70), H('11', 80)])
  });
  const mem = plain(p1.w.jisuQuotaShield.status()).superIntelMemory;
  assert.equal(mem.trend, 'improving', '개선 추세를 잡지 못했다: ' + mem.trend);
  assert.equal(mem.peakHour, '08시', '피크 시간대 오류: ' + mem.peakHour);
  assert.equal(mem.chronicZoneKey, 'inbound');
  assert.ok(mem.samples >= 4, '표본 수: ' + mem.samples);
  quietWindow.stop(p1.w);
});

/* ─────────────── ⑧ status() 엔진 버전·최근 수리 로그 ─────────────── */
test('⑧ status() 가 엔진 버전과 최근 5건 수리 로그를 돌려준다', async () => {
  const { w } = await page();
  const sh = w.jisuQuotaShield;
  const snap = w.buildChiefContextSnapshot();
  for (let i = 0; i < 7; i++) {
    sh.verifyAndRepairChief({ reply: '테스트 ' + i, actions: [{ type: 'add_work', target: '포장3동', text: '똥백 ' + i + ' LOT', day: KST }] }, '포장 등록', snap, 'gemini', { strict: false });
  }
  const st = plain(sh.status());
  assert.equal(st.engineVersion, '2026.12.24-si-v10', '엔진 버전 태그가 없다: ' + st.engineVersion);
  const rr = st.selfVerification.recentRepairs;
  assert.ok(Array.isArray(rr), 'recentRepairs 가 배열이 아니다');
  assert.ok(rr.length > 0 && rr.length <= 5, '최근 수리 로그는 1~5건이다: ' + rr.length);
  rr.forEach(r => {
    assert.equal(typeof r.ch, 'string');
    assert.equal(typeof r.score, 'number');
    assert.ok(Array.isArray(r.repairs) && r.repairs.length <= 3, '수리 로그는 최대 3개: ' + JSON.stringify(r));
  });
  assert.equal(st.selfVerification.totalAudits > 5, true, '감사 로그 누적이 안 됐다');
  /* 자가검증 감사 로그 상한(50건)은 그대로 */
  for (let i = 0; i < 55; i++) sh.verifyAndRepairChief({ reply: '반복 ' + i, actions: [] }, '테스트', snap, 'gemini', { strict: false });
  assert.equal(plain(sh.auditLog()).length, 50, '감사 로그 상한이 깨졌다');
});

/* ─────────────── ⑨ 자체 심층 추론 코어 연계 ─────────────── */
test('⑨ 자체 심층 추론 코어가 새 엔진 값(등급·페널티·2단 연쇄·추세)을 그대로 인용한다', async () => {
  const { w } = await page();
  const sh = w.jisuQuotaShield;
  const snap = w.buildChiefContextSnapshot();
  const si = plain(sh.diagnose(snap));
  const intel = String(sh.deepChiefReply('초지능 전체 진단해줘', snap).reply || '');
  assert.match(intel, /18:00 마감 예측: 달성 확률 \d+%/, intel);
  assert.match(intel, /\[납기\]/); assert.match(intel, /\[공정\]/); assert.match(intel, /\[안전\]/);
  assert.ok(intel.indexOf('• 위원회 등급: [' + si.council.level + ']') > -1, '[등급]/합의안 줄이 없다: ' + intel);
  assert.match(intel, /리스크 페널티 -\d+%p/, '리스크 페널티가 답변에 없다');
  if (si.ripplePaths.length) assert.ok(intel.indexOf('• 2단 연쇄 경로: ' + si.ripplePaths[0]) > -1, '2단 연쇄 경로가 답변에 없다: ' + intel);
  /* 전체 현황 답변은 학습 추세·피크를 인용한다 */
  const status = String(sh.deepChiefReply('오늘 전체 현황 보고해줘', snap).reply || '');
  assert.match(status, /위험 순위:/, status);
  if (si.learned.samples >= 2) assert.match(status, /추세 (개선|악화|유지)/, '학습 추세가 현황 답변에 없다: ' + status);
  /* 외부 호출 0 — 자체 코어는 네트워크로 나가지 않는다 */
  const net = w.__netCalls.filter(u => /generativelanguage|api\/push|ntfy/.test(u)).length;
  assert.equal(net, 0, '자체 코어가 외부 API·푸시로 나갔다: ' + JSON.stringify(w.__netCalls.slice(0, 3)));
});
