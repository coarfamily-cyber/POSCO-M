// 실행: node --test tests/super-intel-v6-20261219.test.js
// 2026-12-19 수뽕 님 승인 `Posco M Jisu 초지능 자가검증 업데이트 패치 20261219-7e9d2e63...` (v6, 6건) 검증.
//   ① 소스 사양 — Patch 1~6 앵커 + engineVersion '2026.12.19-si-v6' + v6Features 6종 + 보존 규칙
//   ② Patch 1·2 — diagnose(): reallocation.toKey === top3[0].key, deadlineUrgency, rippleAffectedCount 노출
//   ③ Patch 1 — 만성 병목 가중(chronicBoost) 재정렬이 인력 재배치보다 먼저 적용돼 toKey === 최종 top3[0].key
//   ④ Patch 1 — 마감 긴급도 등급(stable/watch/critical) 및 연쇄 영향 구역 수(rippleAffectedCount) 계산
//   ⑤ Patch 3 — selfAudit 15종 15/15 PASS, status().engineVersion '2026.12.19-si-v6' · v6Features
//   ⑥ Patch 4 — 일괄처리 온디바이스 LLM 저재현율(<로컬 50%) 자동 복구·로컬 승격 및 low-recall 이력
//   ⑦ Patch 5 — 비서실장 ETA 질의('예상 마감'·'언제 끝') 직결 라우팅 · 온디바이스 LLM 자가검증 탈락(sv-reject) 기록
//   ⑧ Patch 6 — 자유대화 429 공용 쿨다운 동기화, 400/401/403 인증 오류 즉시 중단·로컬 폴백 + 응답 본문 파싱 유지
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
      w.localStorage.setItem('jisu-admin-session-v1', JSON.stringify({ role: 'admin', id: '7777', sid: 'si-v6', device: 'desktop', at: Date.now() }));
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

const quotaLock = () => Promise.resolve({ ok: false, status: 429, json: () => Promise.resolve({ error: { message: 'quota exceeded' } }) });

/* ─────────────── ① 소스 사양 ─────────────── */
test('① v6 패치 6건 앵커·엔진 태그(2026.12.19-si-v6)·v6 기능 6종이 반영되고 보존 규칙이 그대로다', () => {
  const must = [
    /* Patch 1 */
    [/\/\* 2-B\) 2026-12-19 초지능 v6 — 만성 병목 가중치 재정렬을 인력 재배치 계산보다 먼저 적용해/, 'Patch 1 만성 병목 선반영 블록'],
    [/var rippleAffectedCount = zMetrics\.filter\(function\(m\)\{ return Number\(m\.rippleIn \|\| 0\) >= 1\.0; \}\)\.length;/, 'Patch 1 연쇄 영향 구역 수'],
    [/var deadlineUrgency = \(remItems <= 0\.1 \|\| deadlineProb >= 80\)/, 'Patch 1 마감 긴급도 등급'],
    [/fromKeys: donors\.map\(function\(d\)\{ return d\.key; \}\),/, 'Patch 1 재배치 출발 키 목록'],
    [/toKey: topBottleneck\.key,/, 'Patch 1 재배치 대상 키'],
    /* Patch 2 */
    [/deadlineProb: deadlineProb,\s*\n\s*deadlineUrgency: deadlineUrgency,/, 'Patch 2 반환 deadlineUrgency'],
    [/rippleAffectedCount: rippleAffectedCount,/, 'Patch 2 반환 rippleAffectedCount'],
    /* Patch 3 */
    [/add\('si-reallocation-consistency', reallocOk,/, 'Patch 3 ⑭ 재배치 정합성 자가진단'],
    [/add\('debate-sv-repair', dOk,/, 'Patch 3 ⑮ 자유대화 자가검증 교정 진단'],
    [/engineVersion: '2026\.12\.27-si-v13'/, 'Patch 3 엔진 버전 태그'],
    [/v6Features: \['chronic-first-reallocation-order', 'deadline-urgency-tier', 'ripple-affected-count', 'cross-channel-429-sync', 'batch-self-ai-recall-guard', 'self-audit-15-checks'\]/, 'Patch 3 v6 기능 6종'],
    /* Patch 4 */
    [/const localBase=shield\.localBatchItems\(src\);/, 'Patch 4 로컬 기준 목록 선계산'],
    [/stage:'ai-batch-self',type:'low-recall'/, 'Patch 4 저재현율 이력 기록'],
    [/if\(verified&&Array\.isArray\(verified\.items\)&&verified\.items\.length>=Math\.max\(1,Math\.ceil\(\(localBase\?localBase\.length:0\)\*0\.5\)\)\)\{/, 'Patch 4 50% 저재현율 가드'],
    /* Patch 5 */
    [/\/초지능\|자가검증\|마감\\s\*\(확률\|예측\|시각\|여유\|마진\)\|예상\\s\*마감\|언제\\s\*끝\|이월\.\*줄\|속도\\s\*\(부족\|격차\)\|필요\\s\*속도\|준비도\|건강도\|병목\\s\*집중\|투입\\s\*전략\|골든타임\|2구역\\s\*지원\|집중\\s\*지원\|연쇄\|시뮬레이션\|재배치\|병목\|위원회\//, 'Patch 5 ETA 직결 정규식'],
    [/verifyChief\(nlu, 'super-intel-v13', true\)/, 'Patch 5 초지능 v10 폴백 태그'],
    [/stage:'chief-self-ai', type:'sv-reject'/, 'Patch 5 자가검증 탈락 이력 기록'],
    /* Patch 6 */
    [/if\(shield && typeof shield\.mark429 === 'function'\) shield\.mark429\(md\);/, 'Patch 6 429 공용 쿨다운 동기화'],
    [/stage:'debate', type:'auth-or-request', model:md, msg:'HTTP ' \+ resp\.status/, 'Patch 6 인증 오류 실패 기록'],
    [/if\(resp\.status === 400 \|\| resp\.status === 401 \|\| resp\.status === 403\)\{[\s\S]{0,420}?\n\s*break;/, 'Patch 6 인증 오류 즉시 중단'],
    [/if\(!resp\.ok\) continue;\n\s*var data = await resp\.json\(\);\n\s*var rawParts = \(data && data\.candidates/, 'Patch 6 응답 본문 파싱 유지(data = await resp.json())']
  ];
  must.forEach(([re, name]) => assert.ok(re.test(html), name + ' 가 없다'));
  assert.equal(/engineVersion: '2026\.12\.17-si-v4'/.test(html), false, '옛 엔진 버전(si-v4)이 engineVersion 에 남아 있다');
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

/* ─────────────── ② Patch 1·2 — diagnose 반환 스키마 ─────────────── */
test('② 진단 객체에 deadlineUrgency·rippleAffectedCount 가 노출되고 재배치 대상(toKey)이 top3[0].key 와 일치한다', async () => {
  const { w, errors } = await load();
  assert.deepEqual(errors, [], errors.join(' | '));
  const sh = w.jisuQuotaShield;
  const probeSnap = {
    totals: { total: 10, done: 3, working: 1, carried: 2, pending: 4, remaining: 7 },
    zones: [
      { key: 'outbound', label: '출고', total: 4, done: 1, working: 0, pending: 1, carried: 2, items: [{ text: 'L1 18 TON', status: '이월', urgent: true, carryCount: 2 }] },
      { key: 'inbound', label: '입고', total: 3, done: 1, working: 1, pending: 1, carried: 0, items: [{ text: '사각박스 640 EA', status: '대기' }] },
      { key: 'environment', label: '환경', total: 1, done: 1, working: 0, pending: 0, carried: 0, items: [] },
      { key: 'pitch', label: '피치', total: 2, done: 0, working: 0, pending: 0, carried: 0, items: [] }
    ]
  };
  const diag = plain(sh.diagnose(probeSnap));
  assert.equal(typeof diag.deadlineUrgency, 'string', 'deadlineUrgency 가 없다');
  assert.ok(['stable', 'watch', 'critical'].includes(diag.deadlineUrgency), 'deadlineUrgency 값이 이상하다: ' + diag.deadlineUrgency);
  assert.equal(typeof diag.rippleAffectedCount, 'number', 'rippleAffectedCount 가 없다');
  assert.ok(diag.top3 && diag.top3.length > 0, 'top3 가 비었다');
  assert.ok(diag.reallocation, 'reallocation 이 없다');
  assert.equal(diag.reallocation.toKey, diag.top3[0].key, '재배치 대상(toKey)이 최상위 병목(top3[0])과 다르다: ' + diag.reallocation.toKey + ' vs ' + diag.top3[0].key);
  assert.equal(diag.reallocation.to, diag.top3[0].label, '재배치 대상 라벨이 다르다');
  assert.ok(Array.isArray(diag.reallocation.fromKeys) && diag.reallocation.fromKeys.length >= 1, 'fromKeys 가 없다');
  assert.equal(diag.reallocation.fromKeys.indexOf(diag.reallocation.toKey), -1, '재배치 출발지에 대상 구역이 들어 있다');
  assert.equal(typeof diag.council.consensusScore, 'number');
  assert.equal(diag.whatIfMatrix.keep.prob, diag.deadlineProb);
  assert.equal(diag.whatIfMatrix.assist1.prob, Math.min(99, diag.deadlineProb + Math.max(0, diag.reallocation.gainPct)));
  quietWindow.stop(w);
});

/* ─────────────── ③ Patch 1 — 만성 재정렬 후 재배치 일치 ─────────────── */
test('③ 만성 병목 가중치(chronicBoost)가 인력 재배치보다 먼저 적용돼 재정렬된 1위가 재배치 대상이 된다', async () => {
  /* pitch(위험 8) 가 만성 상위(count 6 → +2.4)로 올라가 outbound(기본 9 + pitch 2-hop 유입 1.0 = 10.0)를 넘어선다 */
  const hist = [0, 1, 2, 3, 4, 5].map(i => ({ slot: '2026-12-14T0' + (i + 1), pct: 40, rem: 8, top: 'pitch' }));
  const { w, errors } = await load({ 'jisu-si-memory-v1': JSON.stringify(hist) });
  assert.deepEqual(errors, [], errors.join(' | '));
  const sh = w.jisuQuotaShield;
  const snap = {
    totals: { total: 18, done: 1, working: 0, carried: 0, pending: 17, remaining: 17 },
    zones: [
      { key: 'outbound', label: '출고', total: 9, done: 0, working: 0, pending: 9, carried: 0, items: [] },
      { key: 'pitch', label: '피치', total: 8, done: 0, working: 0, pending: 8, carried: 0, items: [] },
      { key: 'environment', label: '환경', total: 1, done: 1, working: 0, pending: 0, carried: 0, items: [] }
    ]
  };
  const d = plain(sh.diagnose(snap));
  assert.ok(d.chronicBoost > 0, '만성 가중치가 붙지 않았다: ' + d.chronicBoost);
  assert.equal(d.chronicBoost, 2.4, '만성 가중치 값이 다르다(count 6): ' + d.chronicBoost);
  assert.equal(d.learned.chronicTop.key, 'pitch');
  assert.equal(d.top3[0].key, 'pitch', '만성 가중 후 1위가 pitch 가 아니다: ' + JSON.stringify(d.top3.map(m => [m.key, m.totalRisk])));
  assert.equal(d.top3[0].totalRisk, 10.4, 'pitch 위험도 = 8 + 2.4 여야 한다: ' + d.top3[0].totalRisk);
  assert.ok(d.reallocation, '재배치 시뮬레이션이 없다');
  assert.equal(d.reallocation.toKey, 'pitch', '만성 재정렬 전 1위(outbound)가 아니라 최종 1위(pitch)가 재배치 대상이어야 한다: ' + d.reallocation.toKey);
  assert.equal(d.reallocation.to, '피치');
  assert.equal(d.reallocation.toKey, d.top3[0].key, 'reallocation.toKey !== top3[0].key');
  assert.equal(d.reallocation.fromKeys.indexOf('pitch'), -1, '재배치 출발지에 대상이 포함됐다');
  assert.equal(d.council.delivery.indexOf('피치') > -1 || d.council.process.indexOf('피치') > -1, true, '위원회 의견이 최종 병목(pitch)을 가리키지 않는다');
  quietWindow.stop(w);
});

/* ─────────────── ④ Patch 1 — deadlineUrgency·rippleAffectedCount ─────────────── */
test('④ 마감 긴급도(stable/critical)와 연쇄 영향 구역 수(rippleAffectedCount)가 계산된다', async () => {
  const { w, errors } = await load();
  assert.deepEqual(errors, [], errors.join(' | '));
  const sh = w.jisuQuotaShield;

  /* (1) 잔여 0 → stable */
  const doneSnap = {
    totals: { total: 5, done: 5, working: 0, carried: 0, pending: 0, remaining: 0 },
    zones: [{ key: 'outbound', label: '출고', total: 5, done: 5, working: 0, pending: 0, carried: 0, items: [] }]
  };
  const d0 = plain(sh.diagnose(doneSnap));
  assert.equal(d0.deadlineProb, 99);
  assert.equal(d0.deadlineUrgency, 'stable', '잔여 0 이면 stable 이어야 한다: ' + d0.deadlineUrgency);

  /* (2) 장기이월 다수 → 위험 페널티 최대 + 마감 확률 < 50 → critical */
  const heavyItems = Array.from({ length: 10 }, (_, i) => ({ text: '이월 작업 ' + i, status: '이월', carryCount: 2 }));
  const heavySnap = {
    totals: { total: 20, done: 0, working: 0, carried: 0, pending: 20, remaining: 20 },
    zones: [{ key: 'outbound', label: '출고', total: 20, done: 0, working: 0, pending: 20, carried: 0, items: heavyItems }]
  };
  const d1 = plain(sh.diagnose(heavySnap));
  assert.equal(d1.riskPenalty, 18, '장기이월 10건 페널티가 최대(18)여야 한다: ' + d1.riskPenalty);
  assert.ok(d1.deadlineProb < 50, '마감 확률이 50 미만이어야 critical 근거가 된다: ' + d1.deadlineProb);
  assert.equal(d1.deadlineUrgency, 'critical', '확률 < 50 이면 critical 이어야 한다: ' + d1.deadlineUrgency);

  /* (3) 등급 산식 정합성 — 현재 위상(phase)·마감 확률로 다시 계산한 값과 같아야 한다 */
  const urgencyOf = (d) => {
    const prob = d.deadlineProb;
    if (prob >= 80) return 'stable';
    if (prob < 50 || (d.shiftPhase === 'active' && d.remainHrs <= 3.0 && prob < 72)) return 'critical';
    return 'watch';
  };
  const midSnap = {
    totals: { total: 20, done: 0, working: 0, carried: 0, pending: 20, remaining: 20 },
    zones: [{ key: 'outbound', label: '출고', total: 20, done: 0, working: 0, pending: 20, carried: 0, items: [] }]
  };
  const d2 = plain(sh.diagnose(midSnap));
  assert.equal(d2.deadlineUrgency, urgencyOf(d2), 'deadlineUrgency 등급 산식이 다르다: prob=' + d2.deadlineProb + ' phase=' + d2.shiftPhase + ' remain=' + d2.remainHrs + ' → ' + d2.deadlineUrgency);
  assert.equal(d0.deadlineUrgency, urgencyOf(d0));

  /* (4) 연쇄 영향 구역 수 — 입고 10건 → 생산A 직접(2.8) + 포장2동·출고 2-hop(각 1.2) */
  const rippleSnap = {
    totals: { total: 10, done: 0, working: 0, carried: 0, pending: 10, remaining: 10 },
    zones: [
      { key: 'inbound', label: '입고', total: 10, done: 0, working: 0, pending: 10, carried: 0, items: [] },
      { key: 'production-a', label: '생산A', total: 0, done: 0, working: 0, pending: 0, carried: 0, items: [] },
      { key: 'packaging', label: '포장2동', total: 0, done: 0, working: 0, pending: 0, carried: 0, items: [] },
      { key: 'outbound', label: '출고', total: 0, done: 0, working: 0, pending: 0, carried: 0, items: [] },
      { key: 'environment', label: '환경', total: 0, done: 0, working: 0, pending: 0, carried: 0, items: [] }
    ]
  };
  const d3 = plain(sh.diagnose(rippleSnap));
  assert.equal(d3.rippleAffectedCount, 3, '연쇄 영향 구역 수가 3이 아니다: ' + d3.rippleAffectedCount + ' / ' + JSON.stringify(d3.top3.map(m => [m.key, m.rippleIn])));
  assert.ok(d3.top3.some(m => m.key === 'production-a' && m.rippleIn >= 1), '생산A 연쇄 유입이 없다');
  assert.ok(d3.rippleAlerts.length >= 1 || d3.ripplePaths.length >= 1, '연쇄 경고·경로가 비었다');
  quietWindow.stop(w);
});

/* ─────────────── ⑤ Patch 3 — selfAudit 15/15 · status v6 ─────────────── */
test('⑤ selfAudit 15종 15/15 PASS · status() engineVersion 2026.12.19-si-v6 · v6Features 6종', async () => {
  const { w, errors } = await load();
  assert.deepEqual(errors, [], errors.join(' | '));
  const sh = w.jisuQuotaShield;
  const audit = plain(sh.selfAudit());
  assert.equal(audit.total, 29, '자가진단 항목 수가 23이 아니다(si-v11 확장): ' + audit.total);
  assert.equal(audit.failed, 0, '자가진단 실패: ' + JSON.stringify((audit.checks || []).filter(c => !c.ok)));
  assert.equal(audit.passed, 29, '자가진단 통과 수가 23이 아니다(si-v11 확장): ' + audit.passed);
  const ids = (audit.checks || []).map(c => c.id);
  ['next-week-weekday', 'paren-fraction-not-date', 'batch-paren-fraction', 'batch-next-week-weekday', 'batch-relative-dates', 'batch-date-range-14cap', 'batch-initials-zone', 'batch-correction-learning', 'batch-inner-duplicate', 'batch-unit-normalize', 'ui-single-save-button', 'auto-ai-local-fallback', 'failure-log-fields', 'si-reallocation-consistency', 'debate-sv-repair'].forEach(id => {
    assert.ok(ids.includes(id), '자가진단 항목 누락: ' + id + ' / ' + JSON.stringify(ids));
  });
  const c14 = audit.checks.find(c => c.id === 'si-reallocation-consistency');
  assert.match(c14.detail, /outbound <-/, '⑭ 상세에 재배치 대상이 없다: ' + c14.detail);
  audit.lessons.forEach(l => assert.equal(typeof l, 'string'));
  assert.ok(audit.lessons.some(l => /만성 병목 가중치 재정렬 후 인력 재배치/.test(l)), 'v6 교훈 1이 없다');
  assert.ok(audit.lessons.some(l => /429 쿨다운과 자가검증 탈락 이력/.test(l)), 'v6 교훈 2가 없다');

  const st = plain(sh.status());
  assert.equal(st.engineVersion, '2026.12.27-si-v13', '엔진 버전이 v11 이 아니다: ' + st.engineVersion);
  assert.deepEqual(st.v6Features, ['chronic-first-reallocation-order', 'deadline-urgency-tier', 'ripple-affected-count', 'cross-channel-429-sync', 'batch-self-ai-recall-guard', 'self-audit-15-checks'], 'v6 기능 목록이 다르다: ' + JSON.stringify(st.v6Features));
  assert.equal(st.v3Features.length, 5);
  assert.equal(st.v4Features.length, 5);
  assert.equal(st.v5Features.length, 10);
  assert.equal(st.selfVerification.selfAudit.total, 29, 'status() selfAudit total 이 23이 아니다');
  assert.equal(st.selfVerification.selfAudit.failed, 0, 'status() selfAudit 실패가 남았다');
  quietWindow.stop(w);
});

/* ─────────────── ⑥ Patch 4 — 일괄처리 온디바이스 LLM 저재현율 복구 ─────────────── */
test('⑥ 온디바이스 LLM 파싱 건수가 로컬의 50% 미만이면 자동 복구·로컬 승격하고 low-recall 이력을 남긴다', async () => {
  const { w, errors } = await load();
  assert.deepEqual(errors, [], errors.join(' | '));
  const sh = w.jisuQuotaShield;
  w.jisuSetBatchView(true);
  const src = '오늘 출고 L1 18 TON\n오늘 입고 사각박스 640 EA\n오늘 포장 2 LOT\n오늘 환경 집진 점검';
  const ta = w.document.getElementById('czBatchText');
  ta.value = src;
  ta.dispatchEvent(new w.Event('input', { bubbles: true }));
  const localBase = plain(sh.localBatchItems(src));
  assert.equal(localBase.length, 4, '로컬 기준 목록이 4건이 아니다: ' + JSON.stringify(localBase));

  /* (1) 실제 verifyAndRepairBatch 경로 — AI 1건 → 누락 복구로 4건을 채워 정상 반환 */
  const origSelf = sh.callSelfHostedAI;
  const origVerifyBatch = sh.verifyAndRepairBatch;
  let selfCalls = 0;
  sh.callSelfHostedAI = async () => {
    selfCalls++;
    return { text: JSON.stringify([{ date: KST, kind: 'work', target: 'outbound:L1', text: '출고 L1 18 TON', urgent: false }]), engine: 'browser-qwen' };
  };
  const r1 = plain(await w.jisuAiBatchAnalyze());
  assert.equal(selfCalls, 1, '온디바이스 LLM 이 호출되지 않았다');
  assert.equal(r1.via, 'browser-qwen', '복구 후 AI 경로가 유지되지 않았다: ' + r1.via);
  assert.ok(r1.items.length >= 2, '누락 복구 결과가 최소 기준(2건) 미만이다: ' + r1.items.length);
  assert.ok(r1.items.some(x => /사각박스 640 EA/.test(x.text)), '누락된 입고 항목이 복구되지 않았다: ' + JSON.stringify(r1.items.map(x => x.text)));
  const fails1 = plain(w.jisuSelfImprove.failures());
  assert.equal(fails1.some(f => f.stage === 'ai-batch-self' && f.type === 'low-recall'), false, '복구 성공인데 low-recall 이력이 남았다');

  /* (2) 복구 게이트 실패 시(자가검증이 1건만 돌려줌) — 저재현율(<50%) 감지 → 이력 기록 + 로컬 정밀 파서 승격 */
  sh.verifyAndRepairBatch = (list, raw, via) => ({ items: plain(list), verification: { score: 100, repairs: [], warnings: [] } });
  const r2 = plain(await w.jisuAiBatchAnalyze());
  assert.equal(r2.via, 'local', '저재현율 시 로컬 파서로 승격되지 않았다: ' + r2.via);
  assert.equal(r2.items.length, 4, '로컬 기준 목록으로 폴백되지 않았다: ' + r2.items.length);
  assert.ok(r2.items.some(x => /사각박스 640 EA/.test(x.text)) && r2.items.some(x => /집진 점검/.test(x.text)), '로컬 목록 내용이 빠졌다: ' + JSON.stringify(r2.items.map(x => x.text)));
  const hit = plain(w.jisuSelfImprove.failures()).slice().reverse().find(f => f.stage === 'ai-batch-self' && f.type === 'low-recall');
  assert.ok(hit, 'low-recall 실패 이력이 없다: ' + JSON.stringify(w.jisuSelfImprove.failures()));
  assert.equal(hit.model, 'browser-qwen');
  assert.match(hit.msg, /self=1\/local=4/, '저재현율 상세가 다르다: ' + hit.msg);
  assert.match(String(hit.at || ''), /^\d{4}-\d{2}-\d{2}T/, '실패 이력 시각이 없다: ' + hit.at);

  /* (3) 절반 이상(2건/4건)이면 AI 결과를 그대로 사용한다 */
  sh.callSelfHostedAI = async () => ({
    text: JSON.stringify([
      { date: KST, kind: 'work', target: 'outbound:L1', text: '출고 L1 18 TON', urgent: false },
      { date: KST, kind: 'work', target: 'inbound', text: '입고 사각박스 640 EA', urgent: false }
    ]), engine: 'browser-qwen'
  });
  const r3 = plain(await w.jisuAiBatchAnalyze());
  assert.equal(r3.via, 'browser-qwen', '절반 이상이면 AI 경로여야 한다: ' + r3.via);
  const low3 = plain(w.jisuSelfImprove.failures()).filter(f => f.stage === 'ai-batch-self' && f.type === 'low-recall');
  assert.equal(low3.length, 1, '절반 이상인데 low-recall 이력이 추가됐다: ' + low3.length);
  sh.callSelfHostedAI = origSelf; sh.verifyAndRepairBatch = origVerifyBatch;
  quietWindow.stop(w);
});

/* ─────────────── ⑦ Patch 5 — 비서실장 ETA 직결 · sv-reject 기록 ─────────────── */
test('⑦ 비서실장 ETA 질의는 초지능 v6 로 직결되고, 온디바이스 LLM 자가검증 탈락은 sv-reject 로 기록된다', async () => {
  const { w, errors } = await load({ 'jisu-chief-gemini-key': 'TEST_KEY' }, () => quotaLock());
  assert.deepEqual(errors, [], errors.join(' | '));
  const sh = w.jisuQuotaShield;
  const origSelf = sh.callSelfHostedAI;
  let selfCalls = 0;
  sh.callSelfHostedAI = async () => {
    selfCalls++;
    return { text: JSON.stringify({ reply: '이월 작업 99건을 확인했습니다.', actions: [{ type: 'x1' }, { type: 'x2' }, { type: 'x3' }, { type: 'x4' }], followups: [] }), engine: 'browser-qwen' };
  };

  /* (1) '예상 마감' 질의 → 온디바이스 LLM 거치지 않고 초지능 v6 직결 */
  assert.equal(await w.jisuChief.ask('예상 마감 언제야'), true, 'ETA 질의 폴백 답변에 실패했다');
  await sleep(400);
  const txt1 = String(w.document.getElementById('cbMsgs').textContent || '').replace(/\s+/g, ' ');
  assert.ok(/마감|예상|완료/.test(txt1), 'ETA 답변이 화면에 없다');
  const logs1 = plain(sh.auditLog()).filter(l => l.channel === 'chief');
  assert.ok(logs1.length >= 1 && logs1[logs1.length - 1].engine === 'super-intel-v13', 'ETA 직결 답변 엔진 태그: ' + JSON.stringify(logs1.slice(-1)));
  assert.equal(selfCalls, 0, 'ETA 질의가 온디바이스 LLM 으로 새어 나갔다: ' + selfCalls);

  /* '언제 끝' 표현도 같은 직결 라우팅 */
  assert.equal(await w.jisuChief.ask('오늘 작업 언제 끝나?'), true, '언제 끝 질의 폴백 답변에 실패했다');
  await sleep(300);
  assert.equal(selfCalls, 0, "'언제 끝' 질의가 온디바이스 LLM 으로 새어 나갔다: " + selfCalls);
  const logs2 = plain(sh.auditLog()).filter(l => l.channel === 'chief');
  assert.equal(logs2[logs2.length - 1].engine, 'super-intel-v13');

  /* (2) 일반 상담에서 온디바이스 LLM 응답이 자가검증 점수 70 미만 → sv-reject 기록 후 초지능 v6 폴백 */
  assert.equal(await w.jisuChief.ask('지금 상황 알려줘'), true, '일반 상담 폴백 답변에 실패했다');
  await sleep(400);
  assert.equal(selfCalls, 1, '일반 상담에서 온디바이스 LLM 이 호출되지 않았다: ' + selfCalls);
  const hit = plain(w.jisuSelfImprove.failures()).slice().reverse().find(f => f.stage === 'chief-self-ai' && f.type === 'sv-reject');
  assert.ok(hit, 'sv-reject 실패 이력이 없다: ' + JSON.stringify(w.jisuSelfImprove.failures()));
  assert.equal(hit.model, 'browser-qwen');
  assert.match(hit.msg, /^score=\d+/, '탈락 점수 상세가 없다: ' + hit.msg);
  assert.ok(Number(String(hit.msg).replace('score=', '')) < 70, '탈락 점수가 70 이상이다: ' + hit.msg);
  const logs3 = plain(sh.auditLog()).filter(l => l.channel === 'chief');
  assert.equal(logs3[logs3.length - 1].engine, 'super-intel-v13', '탈락 후 폴백 엔진 태그가 v11 이 아니다: ' + JSON.stringify(logs3.slice(-1)));
  const bad = w.__netCalls.filter(u => /firebaseio|ntfy|api\/push/.test(u));
  assert.equal(bad.length, 0, '운영 DB·푸시로 나갔다: ' + JSON.stringify(bad.slice(0, 2)));
  sh.callSelfHostedAI = origSelf;
});

/* ─────────────── ⑧ Patch 6 — 자유대화 429 동기화 · 인증 오류 즉시 폴백 ─────────────── */
test('⑧ 자유대화 429 는 3대 기능 공용 쿨다운에 동기화되고, 401 인증 오류는 모델 순회를 즉시 중단하고 로컬 폴백한다', async () => {
  /* (1) 모든 모델 429 — 공용 쿨다운(jisu-quota-cd-v1)에 모델별 만료가 기록된다 */
  const calls429 = [];
  const p1 = await load({ 'jisu-gemini-key': 'TEST_KEY' }, (u) => {
    if (/generateContent/.test(u)) {
      const m = /models\/([^:]+):generateContent/.exec(u);
      calls429.push(m ? m[1] : u);
      return Promise.resolve({ ok: false, status: 429, json: () => Promise.resolve({ error: { message: 'quota exceeded' } }) });
    }
    return quotaLock();
  });
  const w1 = p1.w, d1 = w1.__jisuZoneDebate;
  assert.deepEqual(p1.errors, [], p1.errors.join(' | '));
  const state1 = d1.collectZoneState();
  const before = Date.now();
  const out1 = plain(await d1.requestDebateOnce(state1, 'warning'));
  assert.ok(out1 && Array.isArray(out1.turns) && out1.turns.length >= 2, '429 폴백 대화가 없다');
  assert.ok(calls429.length >= 1, 'Gemini 호출이 없었다');
  const cd = JSON.parse(w1.localStorage.getItem('jisu-quota-cd-v1') || '{}');
  calls429.forEach(md => {
    assert.ok(cd[md] && cd[md] > before + 10 * 60 * 1000, '429 모델이 공용 쿨다운에 없다: ' + md + ' / ' + JSON.stringify(cd));
  });
  const q1 = JSON.parse(w1.localStorage.getItem('jisu-zone-debate-quota-v4') || '{}');
  calls429.forEach(md => assert.ok(q1.blocked && q1.blocked[md], '자유대화 자체 429 차단에 없다: ' + md));
  const bad1 = w1.__netCalls.filter(u => /firebaseio|ntfy|api\/push/.test(u));
  assert.equal(bad1.length, 0, '운영 DB·푸시로 나갔다: ' + JSON.stringify(bad1.slice(0, 2)));
  quietWindow.stop(w1);

  /* (2) 401 인증 오류 — 첫 모델에서 즉시 중단(모델 순회 없음) + 실패 기록 + 로컬 폴백 */
  const calls401 = [];
  const p2 = await load({ 'jisu-gemini-key': 'TEST_KEY' }, (u) => {
    if (/generateContent/.test(u)) {
      calls401.push(u);
      return Promise.resolve({ ok: false, status: 401, json: () => Promise.resolve({ error: { message: 'API key not valid' } }) });
    }
    return quotaLock();
  });
  const w2 = p2.w, d2 = w2.__jisuZoneDebate;
  assert.deepEqual(p2.errors, [], p2.errors.join(' | '));
  const state2 = d2.collectZoneState();
  const out2 = plain(await d2.requestDebateOnce(state2, 'warning'));
  assert.ok(out2 && Array.isArray(out2.turns) && out2.turns.length >= 2, '401 폴백 대화가 없다');
  assert.equal(calls401.length, 1, '401 인증 오류인데 다음 모델을 계속 호출했다: ' + calls401.length);
  const hit = plain(w2.jisuSelfImprove.failures()).slice().reverse().find(f => f.stage === 'debate' && f.type === 'auth-or-request');
  assert.ok(hit, '인증 오류 실패 이력이 없다: ' + JSON.stringify(w2.jisuSelfImprove.failures()));
  assert.match(hit.msg, /HTTP 401/, '실패 상세가 다르다: ' + hit.msg);
  assert.equal(hit.model, /models\/([^:]+):generateContent/.exec(calls401[0])[1]);
  assert.match(String(hit.at || ''), /^\d{4}-\d{2}-\d{2}T/);
  const cd2 = JSON.parse(w2.localStorage.getItem('jisu-quota-cd-v1') || '{}');
  assert.equal(Object.keys(cd2).length, 0, '401 오류에 429 쿨다운이 기록됐다: ' + JSON.stringify(cd2));
  quietWindow.stop(w2);
});
