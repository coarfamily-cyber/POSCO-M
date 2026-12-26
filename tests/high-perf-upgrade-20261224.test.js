// 실행: NODE_PATH=node_modules node tests/high-perf-upgrade-20261224.test.js
// 2026-12-24 수뽕 님 지시 "일괄처리,비서실장,이메일 읽는거 고성능업데이트해줘" 검증.
//   ① 소스 사양 — engineVersion 은 si-v10 그대로(가짜 버전 태그 금지) + 새 고성능 마커
//   ② 일괄처리 — 표 해 넘김(12월 표의 1/4 → 다음 해) · 한 줄 다중 작업 분리 · 파이프 표 5열 톤수 · [공지] 태그 정리 ·
//      LLM 상위 구역/기준 파서 하위 버튼(outbound vs outbound:L1) 중복 등록 차단 · 드럼/롤/박스 준중복 키
//   ③ 비서실장 — 품목 하위 타겟 중복 등록 차단 · 작업중/전체/역순("5건 완료") 환각 교차검증 · 구역별 건수 오경고 제외
//   ④ 초지능 — 실제 스냅샷의 pending 에 포함된 이월을 두 번 세던 remItems 과대 계산 수정(마감확률·필요속도 일치)
//   ⑤ 이메일 — [취소]·[변경] 태그 날짜 유지/등록 제외/경고 · 날짜 뒤 [출고] 대괄호 유지 · 요일 붙은 표 날짜 · 3열 합계 ·
//      문구만 다른 같은 항목 중복 처리·같은 품목 다른 톤수 변경 의심 · HTML 전용 본문 변환 · 27-01-07 두 자리 연도
//   ⑥ 이메일 내장 testAll_ 샌드박스 실행 0 실패
// jsdom + 가짜 Firebase + fetch 스텁. 운영 DB·Gemini·Web Push·ntfy·Gmail 로 나가지 않는다.
const fs = require('fs');
const path = require('path');
const assert = require('node:assert/strict');
const { test } = require('node:test');
const { JSDOM, VirtualConsole, ResourceLoader } = require('jsdom');
const quietWindow = require('./integration/quiet-window');
const { makeFakeFirebase } = require('./integration/fakefb');
const fidb = require('fake-indexeddb');

const ROOT = path.join(__dirname, '..');
const html = fs.readFileSync(path.join(ROOT, 'JISU', 'index.html'), 'utf8');
const bridgeSrc = fs.readFileSync(path.join(ROOT, 'JISU', 'gmail-bridge.txt'), 'utf8');
const pb = bridgeSrc.indexOf('// ==== PARSER-BEGIN ===='), pe = bridgeSrc.indexOf('// ==== PARSER-END ====');
const P = new Function(bridgeSrc.slice(pb, pe) + '\n;return JISU_MAIL_PARSER;')();
const sleep = ms => new Promise(r => setTimeout(r, ms));
const plain = v => JSON.parse(JSON.stringify(v));
const KST = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Seoul', year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date());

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
async function load() {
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
        w.__netCalls.push(s);
        return Promise.resolve({ ok: false, status: 429, json: () => Promise.resolve({ error: { message: 'quota exceeded' } }) });
      };
      w.XMLHttpRequest = class { open() { } send() { } setRequestHeader() { } addEventListener() { } };
      w.__JISU_DEBATE_PACE = { type: 4, gap: 200 };
      w.__JISU_DEBATE_IGNORE_HOURS = true;
      w.localStorage.setItem('jisu-admin-session-v1', JSON.stringify({ role: 'admin', id: '7777', sid: 'hp-upgrade', device: 'desktop', at: Date.now() }));
    }
  });
  await sleep(1500);
  const p = { w: dom.window, dom, errors };
  opened.push(p);
  return p;
}
if (typeof test.after === 'function') test.after(async () => {
  opened.forEach(p => { try { p.w.__jisuClosed = true; } catch (_) { } quietWindow.stop(p.w); });
  await sleep(200);
});
const noOutside = w => {
  const bad = (w.__netCalls || []).filter(u => /firebaseio|ntfy|api\/push/.test(u));
  assert.equal(bad.length, 0, '운영 DB·푸시로 나갔다: ' + JSON.stringify(bad.slice(0, 2)));
};

/* ─────────────── ① 소스 사양 ─────────────── */
test('① 고성능 업그레이드 마커 — engineVersion(si-v10) 유지·가짜 버전 없음·세 영역 새 코드 반영', () => {
  const must = [
    [/engineVersion: '2026\.12\.27-si-v13'/, 'engineVersion 유지'],
    [/function tryParseMatrixBatch\(rawLines, baseYmd\)/, '표 해 넘김 기준일 인자'],
    [/if\(diff < -180\) y \+= 1; else if\(diff > 180\) y -= 1;/, '표 날짜 해 넘김 보정'],
    [/var matrixItems = tryParseMatrixBatch\(rawLines, curDate\);/, '표 파서 호출 기준일'],
    [/var subPieces = \[\];/, '폴백 파서 다중 작업 분리'],
    [/var zBareTon = clean\.match/, '폴백 파서 구역+숫자 톤수'],
    [/function baseZoneOf\(t\)\{ return String\(t \|\| ''\)\.split\(':'\)\[0\]; \}/, '일괄처리 상위 구역 비교'],
    [/it\.target = f\.target;/, '세부 대상버튼 보정'],
    [/\.replace\(\/드럼\/g, 'drum'\)\.replace\(\/롤\/g, 'roll'\)\s*\.replace\(\/파렛트\|팔레트\/g, 'plt'\)\.replace\(\/박스\|상자\/g, 'box'\)/, '드럼/롤/박스 준중복 키'],
    [/var dupZoneKey = String\(act\.target \|\| ''\)\.split\(':'\)\[0\];/, '비서실장 하위 타겟 중복 비교'],
    [/var zoneScope = function\(idx\)\{/, '구역별 건수 오경고 제외'],
    [/var mDoneRev = String\(res\.reply \|\| ''\)\.match/, '역순 완료 건수 검증'],
    [/var mWork = String\(res\.reply \|\| ''\)\.match/, '작업중 건수 검증'],
    [/var mTotal = String\(res\.reply \|\| ''\)\.match/, '전체 건수 검증'],
    [/function siEffectivePending\(t, zObj\)\{/, '실제 스냅샷 이월 이중 계산 수정'],
    [/var remItems = siEffectivePending\(tot\) \+ \(tot\.carried \|\| 0\) \+ \(tot\.working \|\| 0\) \* 0\.4;/, 'remItems 보정 적용']
  ];
  must.forEach(([re, name]) => assert.ok(re.test(html), name + ' 가 없다'));
  assert.equal(/engineVersion: '2026\.12\.28-si-v14'/.test(html), false, '가짜 버전 태그가 생겼다');

  const bmust = [
    [/htmlToText: htmlToText,/, 'HTML 본문 변환 노출'],
    [/function htmlToText\(html\) \{/, 'HTML 본문 변환'],
    [/var LEAD_TAG_RE = /, '상태 태그 정규식'],
    [/out\.warnings\.push\('취소 표시 항목은 등록하지 않음\(' \+ it\.date \+ '\): ' \+ normText\(rawT\)\);/, '취소 항목 등록 제외 경고'],
    [/if \(!\/\\d\/\.test\(body\)\) \{/, 'HTML 전용 메일 폴백'],
    [/code === 401 \|\| code === 403/, '토큰 실패 즉시 중단'],
    [/if \(code >= 500 \|\| code === 429\) \{/, '일시 오류 재시도'],
    [/conflicts: conflicts/, '중복·변경 대조 반환']
  ];
  bmust.forEach(([re, name]) => assert.ok(re.test(bridgeSrc), name + ' 가 없다'));
});

/* ─────────────── ② 일괄처리 ─────────────── */
test('② 일괄처리 — 표 해 넘김·한 줄 다중 작업 분리·파이프 톤수·[공지] 태그·하위 버튼 중복 차단', async () => {
  const { w, errors } = await load();
  assert.deepEqual(errors, [], errors.join(' | '));
  const sh = w.jisuQuotaShield, api = w.jisuBatchApi;

  /* (1) 12월 표의 1월 날짜(1/4·1/7) — 작년이 아니라 다음 해로 */
  const mat = '구분\t12/24\t12/29\t1/4\t1/7\nC3B\t1.2\t2.0\t3.0\t4.0\n';
  const ml = plain(sh.localBatchItems(mat, 'outbound'));
  assert.deepEqual(ml.map(x => x.date), ['2026-12-24', '2026-12-29', '2027-01-04', '2027-01-07'], '표 해 넘김 실패: ' + JSON.stringify(ml));
  assert.ok(ml.every(x => x.target === 'outbound:C3B' && x.tonText), JSON.stringify(ml));

  /* (1-b) 요일 붙은 머리글 '12/24(수)' 도 같은 표로 읽는다 */
  const matWd = '구분\t12/24(수)\t12/29(월)\t1/4(월)\nC3B\t1.2\t2.0\t3.0\n';
  const mw = plain(sh.localBatchItems(matWd, 'outbound'));
  assert.deepEqual(mw.map(x => x.date), ['2026-12-24', '2026-12-29', '2027-01-04'], JSON.stringify(mw));

  /* (2) 한 줄 다중 작업 분리 — 폴백 파서가 메인 파서처럼 2건으로 나눈다 */
  const sp = plain(sh.localBatchItems('12/24 오전 입고 HH 36톤 오후 출고 L1 18톤', 'inbound'));
  assert.equal(sp.length, 2, '한 줄 다중 작업이 분리되지 않았다: ' + JSON.stringify(sp));
  assert.ok(sp.some(x => /오전 입고 HH 36 TON/.test(x.text) && x.target === 'inbound:HH'), JSON.stringify(sp));
  assert.ok(sp.some(x => /오후 출고 L1 18 TON/.test(x.text) && x.target === 'outbound:L1'), JSON.stringify(sp));
  const sp2 = plain(sh.localBatchItems('12/24 출고 20톤, 입고 10톤', 'inbound'));
  assert.equal(sp2.length, 2, JSON.stringify(sp2));

  /* (3) 파이프 표 5열 톤수 '12/24 | 출고 | 52.5' → '52.5 TON' 출고 카드 */
  const pp = plain(sh.localBatchItems('12/24 | 출고 | 52.5', 'inbound'));
  assert.ok(pp.length === 1 && pp[0].target === 'outbound' && pp[0].text === '52.5 TON' && pp[0].tonText === '52.5 TON', JSON.stringify(pp));

  /* (4) [공지] 머리표 — 유형은 notice, 본문에서 태그 제거 */
  const nt = plain(sh.localBatchItems('12/25 [공지] 오전 9시 안전교육', 'inbound'));
  assert.ok(nt.length === 1 && nt[0].kind === 'notice' && !/\[공지\]/.test(nt[0].text) && /안전교육/.test(nt[0].text), JSON.stringify(nt));

  /* (5) LLM 상위 구역(outbound) + 기준 파서 하위 버튼(outbound:L1) 중복 등록 차단 */
  const raw = '12/24 출고 L1 18톤';
  const vr = plain(sh.verifyAndRepairBatch([{ date: '2026-12-24', target: 'outbound', kind: 'instruction', text: '출고 L1 18 TON' }], raw, 'hp-test'));
  assert.equal(vr.items.length, 1, '같은 줄이 두 장으로 복구됐다: ' + JSON.stringify(vr.items));
  assert.equal(vr.items[0].target, 'outbound:L1', '세부 대상버튼으로 올라가지 않았다: ' + JSON.stringify(vr.items[0]));
  assert.equal(vr.verification.recoveredMissing, 0, '누락 복구가 중복을 만들었다');
  assert.ok(vr.verification.repairs.some(x => /세부 대상버튼 보정\(outbound:L1\)/.test(x)), JSON.stringify(vr.verification.repairs));

  /* (6) 기준 파서와 LLM 이 '같은 기타'인데 실패하지 않고 원래 다중 작업 줄도 앱 파서와 맞춘다 */
  const raw2 = '12/24 오전 입고 HH 36톤 오후 출고 L1 18톤';
  const parsed = api.parse(raw2, 'inbound');
  const flat = parsed.flatMap(g => g.items.map(i => ({ date: g.date, target: i.target, kind: i.kind || 'instruction', text: i.text })));
  const vr2 = plain(sh.verifyAndRepairBatch(flat, raw2, 'hp-test'));
  assert.equal(vr2.items.length, flat.length, '앱 파서와 합의한 건수에서 벗어났다: ' + JSON.stringify(vr2.items));
  noOutside(w);
  quietWindow.stop(w);
});

/* ─────────────── ③ 비서실장 ─────────────── */
test('③ 비서실장 — 하위 타겟 중복 차단 + 작업중/전체/역순 환각 교차검증 + 구역별 건수 오경고 제외', async () => {
  const { w, errors } = await load();
  assert.deepEqual(errors, [], errors.join(' | '));
  const sh = w.jisuQuotaShield;
  const snap = {
    totals: { total: 6, done: 1, working: 0, carried: 2, pending: 5, remaining: 5 },
    zones: [
      { key: 'outbound', label: '출고', total: 2, done: 1, working: 0, pending: 1, carried: 1, items: [
        { id: 'c1', text: '출고 L1 18 TON', target: 'outbound:L1', status: '완료' },
        { id: 'c2', text: '출고 C3B 12 TON', target: 'outbound:C3B', status: '이월', carried: true, carryCount: 2 }
      ] },
      { key: 'inbound', label: '입고', total: 2, done: 0, working: 0, pending: 2, carried: 1, items: [
        { id: 'c3', text: '입고 HH 36 TON', target: 'inbound:HH', status: '이월', carried: true, carryCount: 1 },
        { id: 'c6', text: '사각박스 640 EA', target: 'inbound', status: '대기' }
      ] }
    ]
  };

  /* (1) 품목 하위 타겟(outbound:C3B)으로 같은 작업 재등록 → 중복 감지·제외 */
  const rDup = plain(sh.verifyAndRepairChief({
    reply: '지수 비서실장입니다. 출고 C3B 작업을 등록했습니다.',
    actions: [{ type: 'add_work', target: 'outbound:C3B', day: KST, text: '출고 C3B 12 TON' }]
  }, '출고 C3B 12톤 등록', snap, 'hp-test'));
  assert.equal(rDup.actions.length, 0, '하위 타겟 중복이 걸러지지 않았다: ' + JSON.stringify(rDup.actions));
  assert.ok(rDup._verification.warnings.some(x => /동일 구역 중복 작업 감지·제외/.test(x)), JSON.stringify(rDup._verification.warnings));

  /* (2) 역순 완료 표기 "5건 완료" — 실제 1건 → 경고 */
  const rRev = plain(sh.verifyAndRepairChief({ reply: '지수 비서실장입니다. 금일 5건 완료했습니다.', actions: [] }, '완료', snap, 'hp-test'));
  assert.ok(rRev._verification.warnings.some(x => /스냅샷 완료 건수\(1건\)와 응답 완료\(5건\) 불일치/.test(x)), JSON.stringify(rRev._verification));

  /* (3) 작업중 4건 — 실제 0건 → 경고 */
  const rWork = plain(sh.verifyAndRepairChief({ reply: '지수 비서실장입니다. 작업중 4건입니다.', actions: [] }, '현황', snap, 'hp-test'));
  assert.ok(rWork._verification.warnings.some(x => /스냅샷 작업중 건수\(0건\)와 응답 작업중\(4건\) 불일치/.test(x)), JSON.stringify(rWork._verification));

  /* (4) 전체 10건 — 실제 6건 → 경고 */
  const rTot = plain(sh.verifyAndRepairChief({ reply: '지수 비서실장입니다. 전체 10건 중 3건 남았습니다.', actions: [] }, '현황', snap, 'hp-test'));
  assert.ok(rTot._verification.warnings.some(x => /스냅샷 전체 건수\(6건\)와 응답 전체\(10건\) 불일치/.test(x)), JSON.stringify(rTot._verification));

  /* (5) 구역별 건수("출고 완료 1건")는 전체 완료 가드에서 제외 — 오경고 0 */
  const rZone = plain(sh.verifyAndRepairChief({ reply: '지수 비서실장입니다. 출고 완료 1건입니다.', actions: [] }, '출고 현황', snap, 'hp-test'));
  assert.equal(rZone._verification.warnings.length, 0, '구역별 건수가 오경고됐다: ' + JSON.stringify(rZone._verification.warnings));
  assert.equal(rZone._verification.score, 100);
  noOutside(w);
  quietWindow.stop(w);
});

/* ─────────────── ④ 초지능 이월 이중 계산 수정 ─────────────── */
test('④ 초지능 — 실제 스냅샷(pending 에 이월 포함)과 분리 스냅샷의 필요속도·예상이월이 같아야 한다', async () => {
  const { w, errors } = await load();
  assert.deepEqual(errors, [], errors.join(' | '));
  const sh = w.jisuQuotaShield;
  const mkZones = outPending => [{ key: 'outbound', label: '출고', total: 34, done: 1, working: 0, pending: outPending, carried: 1, items: [
    { text: 'L1 18 TON', status: '이월', carried: true, carryCount: 2 },
    { text: '사각박스', status: '대기', carried: false }
  ] }, { key: 'environment', label: '환경', total: 2, done: 2, working: 0, pending: 0, carried: 0, items: [] }];
  /* A: 실제 buildChiefContextSnapshot 모양 — pending 이 이월을 포함(total=done+working+pending) */
  const snapIncl = { totals: { total: 36, done: 1, working: 0, carried: 1, pending: 35, remaining: 35 }, zones: mkZones(33) };
  /* B: 이월을 pending 에서 뺀(total=done+working+pending+carried) 동치 스냅샷 */
  const snapExcl = { totals: { total: 36, done: 1, working: 0, carried: 1, pending: 34, remaining: 35 }, zones: mkZones(32) };
  const a = plain(sh.diagnose(snapIncl));
  const b = plain(sh.diagnose(snapExcl));
  assert.equal(a.reqVelocity, b.reqVelocity, '이월 이중 계산으로 필요 속도가 달라졌다: ' + a.reqVelocity + ' vs ' + b.reqVelocity);
  assert.equal(a.projectedCarryCount, b.projectedCarryCount, '예상 이월이 달라졌다: ' + a.projectedCarryCount + ' vs ' + b.projectedCarryCount);
  assert.equal(a.deadlineProb, b.deadlineProb, '마감 확률이 달라졌다');
  assert.ok(a.council.delivery.indexOf('출고 잔여 33건') > -1, '출고 잔여 표시가 이월을 이중 계산했다: ' + a.council.delivery);
  assert.ok(b.council.delivery.indexOf('출고 잔여 33건') > -1, b.council.delivery);
  noOutside(w);
  quietWindow.stop(w);
});

/* ─────────────── ⑤ 이메일 파서 ─────────────── */
test('⑤ 이메일 — 취소·변경 태그·[출고] 대괄호·요일 표 날짜·중복/변경 대조·HTML 변환·2자리 연도', () => {
  const r = P.parse('12/24 오창 C3B 600kg (1.2ton) (변경)\n12/28 오창 C3B 600kg (1.2ton) (취소)\n[취소] 12/29 남경 CP3K 10 TON\n12/24 [출고] L1 18톤', '2026-12-23');
  assert.equal(r.items.length, 2, JSON.stringify(r.items));
  const chg = r.items.find(c => c.date === '2026-12-24' && c.target === 'outbound:C3B');
  assert.ok(chg && /\(변경\)$/.test(chg.text), '변경 표시가 없다: ' + JSON.stringify(chg));
  const l1 = r.items.find(c => c.target === 'outbound:L1');
  assert.ok(l1 && l1.text === 'L1 18 TON', '[출고] 대괄호 뒤 구역이 망가졌다: ' + JSON.stringify(r.items));
  assert.equal(r.warnings.filter(w => /취소 표시 항목은 등록하지 않음/.test(w)).length, 2, JSON.stringify(r.warnings));
  assert.ok(r.warnings.some(w => /2026-12-28/.test(w)) && r.warnings.some(w => /2026-12-29/.test(w)), '취소 줄 날짜가 앞 줄로 떨어졌다: ' + JSON.stringify(r.warnings));
  assert.ok(!r.items.some(c => /12-28|12-29/.test(c.date)), '취소 항목이 카드로 남았다: ' + JSON.stringify(r.items));

  /* 요일 붙은 표 날짜 + 3열 + '-' 빈칸 */
  const htmlT = '<table><tr><td>구분</td><td>12/24(수)</td><td>12/25(목)</td><td>12/26(금)</td></tr><tr><td>합계</td><td>1.2</td><td>-</td><td>5.6</td></tr></table>';
  const tot = P.extractScheduleTotals(htmlT, '2026-12-23');
  assert.deepEqual(tot, ['12/24 출하 합계 1.2 TON', '12/26 출하 합계 5.6 TON'], JSON.stringify(tot));

  /* 문구만 다른 같은 항목은 중복, 같은 품목 다른 톤수는 변경 의심 */
  const existing = [{ date: '2026-12-24', target: 'outbound:C3B', kind: 'instruction', text: '출고 · C3B 오창 1.2 TON (600 KG · LOT 001)' }];
  const incoming = [
    { date: '2026-12-24', target: 'outbound:C3B', kind: 'instruction', text: '출고 · C3B 오창 1.2 TON (변경)' },
    { date: '2026-12-24', target: 'outbound:C3B', kind: 'instruction', text: '출고 · C3B 오창 2.4 TON' }
  ];
  const d = P.dedupe(existing, incoming, '');
  assert.equal(d.dup, 1, JSON.stringify(d));
  assert.equal(d.kept.length, 1, JSON.stringify(d));
  assert.ok(d.conflicts.some(c => c.code === 'C3B' && c.same === false), '변경 의심 경고가 없다: ' + JSON.stringify(d.conflicts));

  /* HTML 전용 본문 → 줄 텍스트 */
  const ht = P.htmlToText('<div>12/24</div><table><tr><td>출고</td><td>20 TON</td></tr></table>');
  assert.ok(/12\/24[\s\S]*출고[\s\S]*20 TON/.test(ht), JSON.stringify(ht));

  /* 두 자리 연도 구분자 확장 */
  const d1 = P.leadDates('27-01-07 삼성SDI 천진', '2026-12-23');
  assert.ok(d1 && d1.dates[0] === '2027-01-07', JSON.stringify(d1));
});

/* ─────────────── ⑥ 내장 testAll_ ─────────────── */
test('⑥ gmail-bridge testAll_ 샌드박스 실행 — 전체 통과·실패 0', () => {
  const logs = [];
  const prelude = `
    var Logger = { log: function(m){ __logs.push(String(m)); } };
    var console = { log: function(m){ __logs.push(String(m)); } };
    var PropertiesService = { getScriptProperties: function(){ return { getProperty: function(){ return null; }, setProperty: function(){} }; } };
    var Utilities = { sleep: function(){} };
    var UrlFetchApp = { fetch: function(){ return { getResponseCode: function(){ return 200; }, getContentText: function(){ return JSON.stringify({ ok: true }); } }; } };
    var GmailApp = { getUserLabelByName: function(){ return null; } };
  `;
  const box = new Function('__logs', prelude + '\n' + bridgeSrc + '\n;return { testAll_: testAll_ };')(logs);
  const fails = box.testAll_();
  assert.equal(fails, 0, 'testAll_ 실패: ' + logs.filter(l => /^FAIL/.test(l)).join(' | '));
  assert.ok(logs.some(l => /전체 통과 \((?:4\d)건\)/.test(l)), logs.slice(-3).join(' | '));
});
