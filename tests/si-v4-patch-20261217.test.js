// 실행: node --test tests/si-v4-patch-20261217.test.js   (node 20 / --test-force-exit 권장)
// 2026-12-17 수뽕 님 승인 `Posco M Jisu 초지능 자가검증 업데이트 패치 20261217` (v4, 6건·Before/After 8블록)를
// JISU/index.html 에 적용한 뒤의 검증.
//   ① 소스 사양 — 패치 1~6(6-B·6-C 포함) 8블록 앵커 + engineVersion '2026.12.17-si-v4' + v4Features 5종 + 보존 규칙(2버튼·인증·창고3D)
//   ② 패치 1 — verifyAndRepairChief move_work: 없는 작업 ID → 실제 미완료 항목 자동 재연결 / 대상 없으면 안전 제외
//   ③ 패치 2 — verifyAndRepairChief: 스냅샷 잔여/미완료 총건수 환각 교차검증(이월 가드와 이중)
//   ④ 패치 3 — verifyAndRepairBatch: 다일 일정표 날짜 누락·오류 시 기준일(baseline) 앵커 우선 매칭
//   ⑤ 패치 4 — verifyAndRepairDebate: 과다 턴 6턴 상한 정규화 + 결론 액션 중복·마크다운 잔재 정리
//   ⑥ 패치 5 — runSuperIntelligence: 만성 병목 재정렬 + etaCloseKst + 3인 위원회 가중 합의 점수(납기 40·공정 35·안전 25)
//   ⑦ 패치 6 — status() v4 노출, 폴백·자유대화 감사 로그 태그 'super-intel-v4' 동기화 + 기존 동작 유지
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
      w.localStorage.setItem('jisu-admin-session-v1', JSON.stringify({ role: 'admin', id: '7777', sid: 'si-v4', device: 'desktop', at: Date.now() }));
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
const quotaLock = () => Promise.resolve({ ok: false, status: 429, json: () => Promise.resolve({ error: { message: 'quota exceeded' } }) });

/* ─────────────── ① 소스 사양 ─────────────── */
test('① v4 패치 8블록 앵커·엔진 태그(2026.12.17-si-v4)가 반영되고 보존 규칙(2버튼·인증·창고3D)이 그대로다', () => {
  const must = [
    /* 패치 1 */
    [/이동 작업 ID 자동 재연결\(' \+ mvRebound\.it\.id \+ '\)/, '패치 1 move_work ID 재연결'],
    [/var mvRebound = findBestOpenItem\(snap, String\(act\.text \|\| userText \|\| ''\), mvSrcHint\);/, '패치 1 최적 미완료 항목 탐색'],
    [/warnings\.push\('이동 대상 미완료 항목 없음 -> move_work 제외'\);/, '패치 1 대상 없음 안전 제외'],
    /* 패치 2 */
    [/2026-12-24 자가검증 v10 — 스냅샷 이월·잔여·완료 총건수 양방향\(과대\+0건 축소\) 환각 교차검증/, '패치 2 이중 교차검증 블록'],
    [/\(\?:잔여\|미완료\|남은\)\\s\*\(\?:작업\|건수\|물량\)\?/, '패치 2 잔여/미완료 정규식'],
    [/스냅샷 잔여 건수\(' \+ actualRem \+ '건\)와 응답 잔여\(' \+ claimedRem \+ '건\) 불일치/, '패치 2 잔여 불일치 경고'],
    /* 패치 3 */
    [/function matchBaselineDate\(segText, segTarget\)\{/, '패치 3 기준일 앵커 함수'],
    [/if\(ov >= 0\.62 && ov > bestOv\)\{ bestOv = ov; best = b\.date; \}/, '패치 3 0.62 유사도 기준'],
    [/다일 기준일 앵커 복원\(' \+ dt \+ '\)/, '패치 3 앵커 복원 수리 기록'],
    /* 패치 4 */
    [/else if\(cleanTurns\.length > 6\)\{/, '패치 4 6턴 상한'],
    [/과다 발언 턴 상한 정규화\(6턴\)/, '패치 4 상한 정규화 기록'],
    [/결론 액션 중복·공백 정리/, '패치 4 액션 중복 정리'],
    [/vd\.actions = dedupActs\.slice\(0, 4\);/, '패치 4 액션 최대 4개'],
    /* 패치 5 */
    [/var chTarget = zMap\[learned\.chronicTop\.key\];/, '패치 5 전 구역 만성도 재정렬'],
    [/var etaCloseKst = '즉시 마감 가능';/, '패치 5 etaCloseKst 초기값'],
    [/etaCloseKst = '익일 이월 위험 \(18:00 초과\)';/, '패치 5 익일 이월 위험'],
    [/var consensusScore = Math\.round\(deliveryScore \* 0\.4 \+ processScore \* 0\.35 \+ safetyScore \* 0\.25\);/, '패치 5 가중 합의 점수(40/35/25)'],
    [/votes: \{ delivery: deliveryScore, process: processScore, safety: safetyScore \},/, '패치 5 위원회 투표 노출'],
    [/etaCloseKst: etaCloseKst,/, '패치 5 반환 객체 etaCloseKst'],
    /* 패치 6 */
    [/engineVersion: '2026\.12\.27-si-v13'/, '패치 6 엔진 버전 태그'],
    [/v4Features: \['move-work-id-rebind', 'chief-remaining-hallucination-guard', 'batch-baseline-date-anchor', 'si-eta-close-and-council-score', 'debate-turn-cap-and-action-dedupe'\],/, '패치 6 v4 기능 5종'],
    /* 패치 6-B */
    [/if\(\(nlu && nlu\.actions && nlu\.actions\.length\) \|\| \/초지능\|자가검증\|마감\\s\*\(확률\|예측\|시각\|여유\|마진\)\|예상\\s\*마감\|언제\\s\*끝\|이월\.\*줄\|속도\\s\*\(부족\|격차\)\|필요\\s\*속도\|준비도\|건강도\|병목\\s\*집중\|투입\\s\*전략\|골든타임\|2구역\\s\*지원\|집중\\s\*지원\|연쇄\|시뮬레이션\|재배치\|병목\|위원회\/\.test\(String\(text \|\| ''\)\)\)\{/, '패치 6-B v4 질의 정규식'],
    [/return Promise\.resolve\(verifyChief\(nlu, 'super-intel-v13', true\)\);/, '패치 6-B 초지능 폴백 태그'],
    [/return Promise\.resolve\(verifyChief\(\{ reply: deepOut\.reply, actions: \[\], followups: deepOut\.followups \|\| \[\] \}, 'super-intel-v13', true\)\);/, '패치 6-B 심층 폴백 태그'],
    /* 패치 6-C */
    [/verifyAndRepairDebate\(interjectOut, state, triggerType, ZONE_PERSONA, longOverdueZones\(state\), 'super-intel-v13'\)/, '패치 6-C 소장 개입 태그'],
    [/verifyAndRepairDebate\(patrolOut, state, triggerType, ZONE_PERSONA, longOverdueZones\(state\), 'super-intel-v13'\)/, '패치 6-C 정기 순찰 태그'],
    [/verifyAndRepairDebate\(shRaw, state, triggerType, ZONE_PERSONA, longOverdueZones\(state\), 'super-intel-v13'\)/, '패치 6-C 자유대화 태그']
  ];
  must.forEach(([re, name]) => assert.ok(re.test(html), name + ' 가 없다'));
  /* 옛 엔진 태그 잔재 없음 */
  assert.equal(/2026\.12\.15-si-v3/.test(html), false, '옛 엔진 버전(si-v3)이 남아 있다');
  assert.equal(/super-intel-v3/.test(html), false, '옛 감사 태그(super-intel-v3)가 남아 있다');
  /* 보존 규칙 */
  assert.match(html, /JISU_AUTH_GATE/, '로그인 게이트 참조가 사라졌다');
  const row = html.slice(html.indexOf('id="cbCallRow"'), html.indexOf('<button type="button" class="cb-close"'));
  assert.equal((row.match(/🔊/g) || []).length, 1, '🔊 버튼이 1개가 아니다');
  assert.equal((row.match(/id="cbCallSpk"/g) || []).length, 1, '스피커 버튼이 없다');
  assert.equal((row.match(/id="cbCallStart"/g) || []).length, 1, '통화 버튼이 없다');
  assert.equal((row.match(/class="cb-live-btn/g) || []).length, 2, '통화 줄 버튼은 2개여야 한다');
  assert.ok(html.indexOf('warehouse-3d.html') > -1, '창고 3D 기능 참조가 사라졌다');
  assert.equal(/generativelanguage\.googleapis\.com/.test(html), true, 'Gemini 무료 경로가 사라졌다');
});

/* ─────────────── ② 패치 1 — move_work ID 자동 재연결 ─────────────── */
test('② 비서실장 자가검증 — 존재하지 않는 move_work 작업 ID 는 실제 미완료 항목으로 재연결, 대상이 없으면 제외', async () => {
  const { w, errors } = await page();
  assert.deepEqual(errors, [], errors.join(' | '));
  const sh = w.jisuQuotaShield;
  const snap = w.buildChiefContextSnapshot();
  const call = (actions, userText, s) => plain(sh.verifyAndRepairChief({ reply: '출고 L1 18 TON을 생산 A라인으로 이동하겠습니다.', actions, followups: [] }, userText || '출고 L1 18 TON 생산으로 옮겨줘', s || snap, 'gemini', { strict: false }));

  /* (1) 없는 ID → 실제 미완료 항목(w5 출고 L1 18 TON)으로 재연결 */
  const out = call([{ type: 'move_work', id: 'ghost-999', text: '출고 L1 18 TON', fromTarget: 'outbound', newTarget: 'production-a' }]);
  assert.equal(out.actions.length, 1, '이동 액션이 사라졌다: ' + JSON.stringify(out.actions));
  assert.equal(out.actions[0].id, 'w5', '실제 미완료 항목으로 재연결되지 않았다: ' + JSON.stringify(out.actions[0]));
  assert.ok(out._verification.repairs.some(r => /이동 작업 ID 자동 재연결\(w5\)/.test(r)), '재연결 수리 기록이 없다: ' + JSON.stringify(out._verification.repairs));
  assert.ok(out._verification.score <= 95, '재연결 감점이 없다: ' + out._verification.score);

  /* (2) 유효한 ID 는 건드리지 않는다 */
  const ok = call([{ type: 'move_work', id: 'w5', text: '출고 L1 18 TON', fromTarget: 'outbound', newTarget: 'production-a' }]);
  assert.equal(ok.actions[0].id, 'w5');
  assert.equal(ok._verification.repairs.some(r => /이동 작업/.test(r)), false, '정상 이동에 수리가 붙었다: ' + JSON.stringify(ok._verification.repairs));

  /* (3) 미완료 항목이 하나도 없는 스냅샷 → 안전 제외 */
  const emptySnap = { work: { zones: [], total: 0, done: 0, working: 0, carried: 0, pending: 0, remaining: 0 }, totals: { total: 0, done: 0, working: 0, carried: 0, pending: 0, remaining: 0 } };
  const none = call([{ type: 'move_work', id: 'ghost-999', text: '출고 L1 18 TON', newTarget: 'production-a' }], '이거 옮겨줘', emptySnap);
  assert.equal(none.actions.length, 0, '대상 없는 이동이 남았다: ' + JSON.stringify(none.actions));
  assert.ok(none._verification.warnings.some(x => /이동 대상 미완료 항목 없음 -> move_work 제외/.test(x)), '제외 경고가 없다: ' + JSON.stringify(none._verification.warnings));
});

/* ─────────────── ③ 패치 2 — 잔여 건수 환각 교차검증 ─────────────── */
test('③ 비서실장 자가검증 — 응답의 잔여/미완료 총건수가 스냅샷과 어긋나면 경고·감점한다(이월 가드와 이중)', async () => {
  const { w } = await page();
  const sh = w.jisuQuotaShield;
  const snap = w.buildChiefContextSnapshot();
  const tot = plain(sh.snapshotView(snap)).totals;
  const actual = Number(tot.remaining != null ? tot.remaining : ((tot.pending || 0) + (tot.carried || 0) + (tot.working || 0)));
  const falseClaim = actual + 5;
  const call = reply => plain(sh.verifyAndRepairChief({ reply, actions: [], followups: [] }, '지금 상황 알려줘', snap, 'gemini', { strict: false }));

  const bad = call('네, 확인했습니다. 현재 잔여 작업 ' + falseClaim + '건이 남아 있어 우선 처리하겠습니다.');
  assert.ok(bad._verification.warnings.some(x => /스냅샷 잔여 건수\(/.test(x)),
    '잔여 건수 환각 경고가 없다(실제 ' + actual + ' vs 주장 ' + falseClaim + '): ' + JSON.stringify(bad._verification.warnings));
  assert.match(bad._verification.warnings.join(' '), new RegExp('스냅샷 잔여 건수\\(' + actual + '건\\)와 응답 잔여\\(' + falseClaim + '건\\)'));

  /* 미완료·남은 표현도 같은 가드 */
  const bad2 = call('미완료 ' + falseClaim + '건을 바로 정리하겠습니다.');
  assert.ok(bad2._verification.warnings.some(x => /스냅샷 잔여 건수\(/.test(x)), '미완료 표현 가드가 없다: ' + JSON.stringify(bad2._verification.warnings));

  /* 맞는 건수는 건드리지 않는다 */
  const ok = call('잔여 작업 ' + actual + '건입니다. 마감까지 처리하겠습니다.');
  assert.equal(ok._verification.warnings.some(x => /잔여 건수/.test(x)), false, '맞는 건수에 경고가 붙었다: ' + JSON.stringify(ok._verification.warnings));

  /* 4건 미만 차이는 경고하지 않는다 — 실제가 0 이면 1건 이상도 환각 */
  const near = call('잔여 ' + (actual + 3) + '건 정도 있습니다.');
  const nearWarn = near._verification.warnings.some(x => /잔여 건수/.test(x));
  assert.equal(nearWarn, actual === 0, '실제 0건일 때만 3건 이하 차이도 환각이다: actual=' + actual + ' warn=' + nearWarn);

  /* 이월 가드(v3)도 그대로 살아 있다 — 이중 교차검증 */
  const carryFalse = Number(tot.carried || 0) + 5;
  const badCarry = call('이월 작업 ' + carryFalse + '건이 있습니다.');
  assert.ok(badCarry._verification.warnings.some(x => /스냅샷 이월 건수\(/.test(x)), '이월 가드가 사라졌다: ' + JSON.stringify(badCarry._verification.warnings));
});

/* ─────────────── ④ 패치 3 — 다일 일정표 기준일 앵커 ─────────────── */
test('④ 일괄처리 자가검증 — 날짜가 빠지거나 틀린 줄은 기준일(baseline) 앵커로 날짜를 먼저 복원한다', async () => {
  const { w } = await page();
  const sh = w.jisuQuotaShield;
  const raw = '12월 15일 출고 L1 20 TON\n12월 16일 입고 HH 36 TON\n12월 17일 포장 똥백 2 LOT';
  const base = plain(sh.localBatchItems(raw));
  assert.equal(base.length, 3, '기준일 파서 결과가 3건이 아니다: ' + JSON.stringify(base));
  /* AI 가 다일 항목의 날짜를 비우거나 잘못(작년 등) 보낸 상황 — 3일차는 아예 빠뜨림 */
  const aiItems = [
    Object.assign({}, base[0], { date: '' }),
    Object.assign({}, base[1], { date: '2019-01-01' })
  ];
  const out = plain(sh.verifyAndRepairBatch(aiItems, raw, 'gemini'));
  const byDate = d => out.items.find(i => i.date === d);
  const d15 = byDate('2026-12-15'), d16 = byDate('2026-12-16'), d17 = byDate('2026-12-17');
  assert.ok(d15 && /L1/.test(d15.text), '빈 날짜가 기준일로 복원되지 않았다: ' + JSON.stringify(out.items));
  assert.ok(d16 && /HH/.test(d16.text), '틀린 날짜가 기준일로 복원되지 않았다: ' + JSON.stringify(out.items));
  assert.ok(d17 && /똥백/.test(d17.text), '누락 3일차가 복구되지 않았다: ' + JSON.stringify(out.items));
  assert.ok(out.verification.repairs.some(r => /다일 기준일 앵커 복원\(2026-12-15\)/.test(r)), '15일 앵커 복원 기록이 없다: ' + JSON.stringify(out.verification.repairs));
  assert.ok(out.verification.repairs.some(r => /다일 기준일 앵커 복원\(2026-12-16\)/.test(r)), '16일 앵커 복원 기록이 없다: ' + JSON.stringify(out.verification.repairs));

  /* 같은 날짜·같은 내용이 이미 맞게 들어오면 앵커 수리 없음 */
  const good = base.map(x => Object.assign({}, x));
  const out2 = plain(sh.verifyAndRepairBatch(good, raw, 'gemini'));
  assert.equal(out2.verification.repairs.some(r => /다일 기준일 앵커 복원/.test(r)), false, '정상 날짜에 앵커 수리가 붙었다: ' + JSON.stringify(out2.verification.repairs));
  assert.equal(out2.items.length, 3, '정상 3건이 늘거나 줄었다: ' + out2.items.length);
});

/* ─────────────── ⑤ 패치 4 — 자유대화 6턴 상한·액션 정리 ─────────────── */
test('⑤ 자유대화 자가검증 — 6턴 초과 발언은 잘라내고 결론 액션의 중복·마크다운 잔재를 정리한다', async () => {
  const { w } = await page();
  const sh = w.jisuQuotaShield;
  const d = w.__jisuZoneDebate;
  const state = d.collectZoneState();
  const turns = [
    { zone: 'outbound', text: '출고 L1 상차 지금 바로 시작합니다.' },
    { zone: 'packaging', text: '포장 2동 똥백 라벨 부착 마무리하고 넘길게.' },
    { zone: 'inbound', text: '입고 HH 하차는 10분 뒤에 붙습니다.' },
    { zone: 'production', text: 'A라인 생산 4 LOT 계속 돌리고 있습니다.' },
    { zone: 'environment', text: '환경 구역 오후 점검 다녀왔습니다.' },
    { zone: 'outbound', text: '그럼 출고 먼저 치고 포장 순서로 가자.' },
    { zone: 'packaging', text: '좋아, 그 순서로 바로 붙을게.' },
    { zone: 'inbound', text: '하차 들어오면 바로 알려줄게.' }
  ];
  const out = plain(sh.verifyAndRepairDebate({
    turns,
    verdict: {
      headline: '출고와 포장 순서를 다시 잡아 18시 마감을 맞추겠습니다.',
      primaryZone: 'outbound',
      actions: ['**1순위: 출고 상차**', '1순위: 출고 상차', '`2순위: 포장 똥백 정리`', '2순위: 포장 똥백 정리', '3순위: 입고 하차 순서 조정']
    }
  }, state, 'warning', { outbound: { type: '주도형' } }, [], 'gemini'));
  assert.equal(out.turns.length, 6, '과다 턴이 6턴으로 잘리지 않았다: ' + out.turns.length);
  assert.deepEqual(out.turns.map(t => t.zone), ['outbound', 'packaging', 'inbound', 'production', 'environment', 'outbound'], '앞 6턴이 순서대로 유지되지 않았다');
  assert.ok(out._verification.repairs.some(r => /과다 발언 턴 상한 정규화\(6턴\)/.test(r)), '상한 정규화 기록이 없다: ' + JSON.stringify(out._verification.repairs));
  assert.deepEqual(out.verdict.actions, ['1순위: 출고 상차', '2순위: 포장 똥백 정리', '3순위: 입고 하차 순서 조정'], '액션 중복·마크다운이 정리되지 않았다: ' + JSON.stringify(out.verdict.actions));
  assert.ok(out._verification.repairs.some(r => /결론 액션 중복·공백 정리/.test(r)), '액션 정리 기록이 없다: ' + JSON.stringify(out._verification.repairs));

  /* 6턴 이하는 그대로 둔다 */
  const four = plain(sh.verifyAndRepairDebate({
    turns: turns.slice(0, 4),
    verdict: { headline: '출고와 포장 순서를 다시 잡아 18시 마감을 맞추겠습니다.', primaryZone: 'outbound', actions: ['1순위: 출고 상차', '2순위: 포장 정리', '3순위: 입고 하차'] }
  }, state, 'warning', { outbound: { type: '주도형' } }, [], 'gemini'));
  assert.equal(four.turns.length, 4);
  assert.equal(four._verification.repairs.some(r => /턴 상한/.test(r)), false, '4턴에 상한 정규화가 붙었다');
});

/* ─────────────── ⑥ 패치 5 — etaCloseKst·가중 합의 점수·만성 재정렬 ─────────────── */
test('⑥ 초지능 v4 — 예상 마감 시각(etaCloseKst), 3인 위원회 가중 합의 점수, 전 구역 만성 병목 재정렬이 계산된다', async () => {
  const { w, errors } = await page();
  assert.deepEqual(errors, [], errors.join(' | '));
  const sh = w.jisuQuotaShield;
  const snap = w.buildChiefContextSnapshot();
  const si = plain(sh.diagnose(snap));

  /* etaCloseKst */
  assert.equal(typeof si.etaCloseKst, 'string', 'etaCloseKst 가 없다');
  assert.ok(si.etaCloseKst.length > 0, 'etaCloseKst 가 비었다');
  const remItems = Number(plain(sh.snapshotView(snap)).totals.pending || 0);
  assert.ok(/즉시 마감 가능|약 \d{2}:\d{2} 완료 예상|약 \d{2}:\d{2} \(18:00 초과 예상\)|익일 이월 위험 \(18:00 초과\)/.test(si.etaCloseKst), 'etaCloseKst 형식이 다르다: ' + si.etaCloseKst);

  /* 3인 위원회 가중 합의 점수 — 납기 40% / 공정 35% / 안전 25% */
  const c = si.council;
  assert.ok(c && c.votes, '위원회 votes 가 없다: ' + JSON.stringify(c));
  assert.equal(typeof c.consensusScore, 'number');
  const v = c.votes;
  assert.ok(v.delivery >= 0 && v.delivery <= 100 && v.process >= 10 && v.process <= 100 && v.safety >= 20 && v.safety <= 100,
    '위원회 투표 범위가 이상하다: ' + JSON.stringify(v));
  assert.equal(v.delivery, Math.max(0, Math.min(100, si.deadlineProb)), '납기 점수 = 마감 확률');
  assert.equal(c.consensusScore, Math.round(v.delivery * 0.4 + v.process * 0.35 + v.safety * 0.25), '가중 합의 점수 계산식이 다르다: ' + c.consensusScore);
  assert.ok(c.delivery.indexOf(si.etaCloseKst) > -1 || c.delivery.indexOf('기준, 18시 마감 달성 확률 ' + si.deadlineProb + '%') > -1, '납기 의견에 예상 마감 시각이 없다: ' + c.delivery);
  assert.ok(c.delivery.indexOf(si.etaCloseKst) > -1, '납기 의견에 etaCloseKst 가 없다: ' + c.delivery);

  /* 기존 What-If 3단계는 그대로 */
  const wi = si.whatIfMatrix;
  assert.ok(wi && wi.keep && wi.assist1 && wi.assist2, 'What-If 3단계가 사라졌다');
  assert.equal(wi.keep.prob, si.deadlineProb);

  /* 만성 병목 재정렬 — chronicTop 구역이 1위가 아니어도 가중치가 반영돼 재정렬된다 */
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
  assert.ok(si2.chronicBoost > 0, '만성 병목 가중치가 붙지 않았다: ' + si2.chronicBoost);
  assert.equal(si2.top3[0].key, topKey, '만성 병목 1위가 재정렬되지 않았다: ' + JSON.stringify(si2.top3.map(m => [m.key, m.totalRisk])));
  assert.equal(si2.top3[0].totalRisk, Number((si.top3[0].totalRisk + si2.chronicBoost).toFixed(1)), '위험도 가중치가 1위에 반영되지 않았다: ' + si.top3[0].totalRisk + ' -> ' + si2.top3[0].totalRisk + ' (+' + si2.chronicBoost + ')');
  assert.equal(typeof si2.etaCloseKst, 'string');
  assert.equal(typeof si2.council.consensusScore, 'number');
  quietWindow.stop(p2.w);
});

/* ─────────────── ⑦ 패치 6 — status·폴백 태그 동기화 + 기존 동작 ─────────────── */
test('⑦ status() v4 노출·폴백 감사 태그 super-intel-v4 — 비서실장·일괄처리·자유대화가 v4 에서도 정상 동작한다', async () => {
  const { w, errors } = await load({ 'jisu-chief-gemini-key': 'TEST_KEY' }, () => quotaLock());
  assert.deepEqual(errors, [], errors.join(' | '));
  const sh = w.jisuQuotaShield;

  const st = plain(sh.status());
  assert.equal(st.engineVersion, '2026.12.27-si-v13', '엔진 버전이 si-v11 이 아니다: ' + st.engineVersion);
  assert.deepEqual(st.v4Features, ['move-work-id-rebind', 'chief-remaining-hallucination-guard', 'batch-baseline-date-anchor', 'si-eta-close-and-council-score', 'debate-turn-cap-and-action-dedupe'], 'v4 기능 목록이 다르다: ' + JSON.stringify(st.v4Features));
  assert.ok(Array.isArray(st.v3Features) && st.v3Features.length === 5, 'v3 기능 목록이 사라졌다');

  /* (1) 비서실장 — API 한도 폴백에서도 자체 초지능 답변 + 감사 태그 super-intel-v4 */
  const q = '초지능 전체 진단해줘';
  assert.equal(await w.jisuChief.ask(q), true, '폴백 답변에 실패했다');
  await sleep(400);
  const txt = String(w.document.getElementById('cbMsgs').textContent || '').replace(/\s+/g, ' ');
  assert.ok(txt.length > 20, '비서실장 답변이 화면에 없다');
  const chiefLogs = plain(sh.auditLog()).filter(l => l.channel === 'chief');
  assert.ok(chiefLogs.length >= 1 && chiefLogs[chiefLogs.length - 1].engine === 'super-intel-v13', '폴백 답변 엔진 태그: ' + JSON.stringify(chiefLogs.slice(-1)));

  /* (2) 구역 자유대화(소장 개입·정기 순찰·기본) — 로컬 폴백도 v4 태그로 감사 */
  const d = w.__jisuZoneDebate;
  const state = d.collectZoneState();
  ['interject', 'patrol'].forEach(tp => {
    const out = plain(d.buildLocalFallback(state, tp));
    assert.ok(out && Array.isArray(out.turns) && out.turns.length >= 3, tp + ' 대화 턴이 부족하다');
    assert.ok(out._verification && typeof out._verification.score === 'number', tp + ' 자가검증이 붙지 않았다');
  });
  const dTurns = plain(sh.verifyAndRepairDebate({ turns: [{ zone: 'outbound', text: '출고 L1 상차 지금 바로 시작합니다.' }, { zone: 'packaging', text: '포장 2동 똥백 마무리하고 넘길게.' }, { zone: 'inbound', text: '입고 HH 하차 10분 뒤 붙습니다.' }], verdict: { headline: '출고·포장 순서를 다시 잡아 마감을 맞추겠습니다.', primaryZone: 'outbound', actions: ['1순위: 출고 상차', '2순위: 포장 정리'] } }, state, 'warning', { outbound: { type: '주도형' } }, [], 'gemini'));
  assert.equal(dTurns._verification.repairs.some(r => /턴 상한/.test(r)), false, '3턴 정상 대화에 상한 수리가 붙었다');
  const eng = plain(sh.auditLog()).filter(l => l.channel === 'debate').map(l => l.engine);
  assert.ok(eng.indexOf('super-intel-v13') > -1, '자유대화 감사 로그에 v13 태그가 없다: ' + JSON.stringify(eng));

  /* (3) 일괄처리 자가검증 — 기존 정상 입력이 그대로 통과 */
  const rawB = '오늘 출고 L1 18 TON';
  const baseB = plain(sh.localBatchItems(rawB));
  const b = plain(sh.verifyAndRepairBatch(baseB, rawB, 'gemini'));
  assert.equal(b.items.length, 1, '일괄처리 결과가 달라졌다: ' + JSON.stringify(b.items));
  assert.equal(b.items[0].date, KST);
  assert.equal(b.items[0].target, 'outbound:L1');
  assert.ok(/L1 18 TON/.test(b.items[0].text), '품목 텍스트가 달라졌다: ' + b.items[0].text);
  assert.ok(b.verification.score >= 60);

  /* 외부로 나간 요청은 Gemini·세션뿐 — 운영 DB·푸시·ntfy 없음 */
  const bad = w.__netCalls.filter(u => /firebaseio|ntfy|api\/push/.test(u));
  assert.equal(bad.length, 0, '운영 DB·푸시로 나갔다: ' + JSON.stringify(bad.slice(0, 2)));
});
