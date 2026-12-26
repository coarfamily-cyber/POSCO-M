// 실행: NODE_PATH=node_modules node --test tests/batch-parser-range-comma-20261220.test.js
// 2026-12-20 수뽕 님 추가 패치 zip `posco-m-jisu-patch-20261220-30a8badc...` (JISU/index.html, 935c5f7 기반) —
// 일괄등록 로컬 폴백 파서(localBatchItems)에 추가된 4가지 개선을 검증한다.
//  ① 기간 범위 헤더 전개 — parseBatchDateRange('12/21~12/23', '12/29~1/2' 연말 해넘김, '12월 21일~23일', 최대 14일 상한)
//  ② 대괄호 태그 줄 섹션 헤더 오인 방지 — '[긴급] 포장3동 5 LOT' · '[공지] 내일 14시 안전교육' · '[긴급] 피치 점검' 등
//     뒤에 본문이 있는 줄은 헤더로 삼키지 않는다. 반대로 본문 없는 '[출고]' 같은 순수 대괄호 머리글은 섹션 헤더로 유지.
//  ③ 천 단위 쉼표 보호 — '1,200kg' · '18,000 EA' · '파렛트 1,152 EA(=4대)' · '12,345,678 EA' 가 쉼표에서 잘리지 않는다.
//  ④ 단위 정규화 — '3로트'→'3 LOT' · '10백'→'10 BAG' · '2파렛트'→'2 PLT'
// ⑤ 메인 미리보기 파서(jisuBatchApi.parse)도 같은 4케이스를 정상 처리하고, 운영 DB·푸시·ntfy 로 나가지 않는다.
// jsdom + 가짜 Firebase + fetch 스텁. 운영 DB·Gemini·Web Push·ntfy 로 나가지 않는다.
'use strict';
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
const YR = Number(KST.slice(0, 4));
const shiftYmd = n => new Date(Date.parse(KST + 'T00:00:00Z') + n * 86400000).toISOString().slice(0, 10);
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
      w.fetch = (u) => {
        const s = String(u);
        if (/\/api\/session$/.test(s)) return Promise.resolve({ ok: true, status: 200, json: () => Promise.resolve({ ok: true, mode: 'admin', uid: 'admin:JISU', role: 'admin', token: 'h.p.s' }) });
        w.__netCalls.push(s);
        return Promise.resolve({ ok: false, status: 429, json: () => Promise.resolve({ error: { message: 'quota exceeded' } }) });
      };
      w.XMLHttpRequest = class { open() { } send() { } setRequestHeader() { } addEventListener() { } };
      w.localStorage.setItem('jisu-admin-session-v1', JSON.stringify({ role: 'admin', id: '7777', sid: 'bp-range-comma-test', device: 'desktop', at: Date.now() }));
    }
  });
  await sleep(2200);
  const p = { w: dom.window, dom, errors };
  opened.push(p);
  return p;
}
if (typeof test.after === 'function') test.after(async () => {
  opened.forEach(p => { try { p.w.__jisuClosed = true; } catch (_) { } quietWindow.stop(p.w); });
  await sleep(400);
});

/* ─────────────── ① 소스 사양 — 패치 4곳 반영 + 다른 영역 보존 ─────────────── */
test('① 소스 사양 — 일괄파서 기간전개·대괄호 태그·천 단위 쉼표·단위 정규화 4곳 반영 · 다른 영역(초지능 v8·스텝6 등) 보존', () => {
  const must = [
    ['function parseBatchDateRange(lineStr){', '기간 범위 헤더 전개 parseBatchDateRange'],
    ['while(cur <= t2 && days.length < 14){', '기간 전개 최대 14일 상한'],
    ['var isPureBracketHdr = /^[【\\[][^\\]】]{1,20}[\\]】]\\s*$/.test(rawLine);', '순수 대괄호 머리글만 섹션 헤더로'],
    ['var isSymbolHdr = /^[❖■□▶▷]/.test(rawLine) && rawLine.length <= 24 && !/\\d+\\s*(톤|ton|kg|ea|set|lot|plt|bag)/i.test(rawLine);', '기호 머리글 plt/bag 제외'],
    ['if(isPureBracketHdr || isSymbolHdr){', '섹션 헤더 판정 결합'],
    ['|(?<!\\d),\\s*(?:그리고\\s*)?|,(?!\\d{3}(?!\\d))\\s*(?:그리고\\s*)?|', '천 단위 쉼표 분리 보호 정규식'],
    ['.replace(/(\\d+(?:,\\d{3})*(?:\\.\\d+)?)\\s*(?:롯트|로트|lot)/gi, \'$1 LOT\')', 'LOT 단위 정규화'],
    ['.replace(/(\\d+(?:,\\d{3})*(?:\\.\\d+)?)\\s*(?:백|bag)(?![가-힣A-Za-z])/gi, \'$1 BAG\')', 'BAG 단위 정규화'],
    ['.replace(/(\\d+(?:,\\d{3})*(?:\\.\\d+)?)\\s*(?:plt|파렛트|팔레트)(?![가-힣A-Za-z])/gi, \'$1 PLT\')', 'PLT 단위 정규화'],
    ['clean = clean.replace(/(파렛트|파레트|팔레트)\\s*([\\d,]+)\\s*EA/gi, function(m, pw, numStr){', '파렛트 288 EA 환산 천 단위 쉼표 지원'],
    ['var targetDates = explicitItemDate ? [explicitItemDate] : (curDates.length ? curDates : [curDate]);', '기간 전개 날짜별 항목 생성'],
  ];
  must.forEach(([needle, name]) => assert.ok(html.includes(needle), name + ' 가 없다'));
  /* 보존 — 다른 패치 영역이 덮어쓰이지 않았는지 확인 */
  ['engineVersion: \'2026.12.27-si-v13\'', 'v7Upgrade: \'2026.12.19-si-v7\',', 'function batchNormDedupKey(dt, tgt, txt){',
    'selfAuditV7: function(){', 'function triggerStep6BlastVfx(', 'function bindStep6FxListener(',
    'meta name="jisu-build" content="202612161040"', 'window.JISU_AUTH_GATE'].forEach(s => {
      assert.ok(html.includes(s), '기존 패치 영역이 사라졌다: ' + s);
    });
  /* 주석 마커 */
  assert.ok(html.includes('2026-12-20: 기간 범위 헤더 전개'), '기간 전개 마커 주석이 없다');
  assert.ok(html.includes('2026-12-20: 천 단위 쉼표'), '천 단위 쉼표 마커 주석이 없다');
  assert.ok(html.includes('대괄호 태그'), '대괄호 태그 헤더 방지 주석이 없다');
});

/* ─────────────── ② 런타임 — 로컬 폴백 파서(localBatchItems) 4가지 ─────────────── */
test('② 런타임 — localBatchItems: 기간 전개(연말 해넘김·14일 상한) · 대괄호 태그 줄 · 천 단위 쉼표 · 단위 정규화', async () => {
  const { w, errors } = await load();
  assert.deepEqual(errors, [], errors.join(' | '));
  const shield = w.jisuQuotaShield;
  assert.ok(shield && typeof shield.localBatchItems === 'function', 'jisuQuotaShield.localBatchItems 가 없다');
  const local = (t, d) => plain(shield.localBatchItems(t, d || 'inbound'));

  /* ① 기간 범위 헤더 전개 — 12/21~12/23 */
  const rA = local('12/21~12/23\n입고 PP 10톤\n출고 L1 18 TON');
  assert.deepEqual([...new Set(rA.map(x => x.date))], [YR + '-12-21', YR + '-12-22', YR + '-12-23'], '12/21~12/23 날짜 전개가 안 됐다: ' + JSON.stringify(rA));
  [YR + '-12-21', YR + '-12-22', YR + '-12-23'].forEach(d => {
    const on = rA.filter(x => x.date === d);
    assert.ok(on.some(x => x.target === 'inbound' && /PP 10 TON/.test(x.text)), d + ' 에 입고 항목이 없다: ' + JSON.stringify(on));
    assert.ok(on.some(x => x.target === 'outbound:L1' && /L1 18 TON/.test(x.text)), d + ' 에 출고 L1 항목이 없다: ' + JSON.stringify(on));
  });
  /* ① 연말 해넘김 — 12/29~1/2 → 5일(12/29·30·31·1/1·1/2) */
  const rB = local('12/29~1/2\n입고 PP 10톤');
  assert.deepEqual(rB.map(x => x.date), [YR + '-12-29', YR + '-12-30', YR + '-12-31', (YR + 1) + '-01-01', (YR + 1) + '-01-02'],
    '12/29~1/2 연말 해넘김 전개가 틀렸다: ' + JSON.stringify(rB));
  /* ① 한글 날짜 형식 · 장식 ◆ */
  const rC = local('12월 21일~23일\n입고 PP 10톤');
  assert.deepEqual([...new Set(rC.map(x => x.date))], [YR + '-12-21', YR + '-12-22', YR + '-12-23'], '12월 21일~23일 전개 실패: ' + JSON.stringify(rC));
  const rD = local('◆ 12/21~12/23\n입고 PP 10톤');
  assert.equal(new Set(rD.map(x => x.date)).size, 3, '◆ 장식이 붙은 기간 헤더 전개 실패: ' + JSON.stringify(rD));
  /* ① 14일 상한 — 12/1~12/31 은 14일(12/1~12/14)에서 끊는다 */
  const rCap = local('12/1~12/31\n입고 PP 10톤');
  assert.equal(rCap.length, 14, '14일 상한이 적용되지 않았다: ' + rCap.length + ' / ' + JSON.stringify(rCap.map(x => x.date)));
  assert.equal(rCap[0].date, YR + '-12-01');
  assert.equal(rCap[13].date, YR + '-12-14');

  /* ② 대괄호 태그 뒤에 본문이 있는 줄이 헤더로 삼켜지지 않는다 */
  const rUrg = local('[긴급] 포장3동 5 LOT');
  assert.equal(rUrg.length, 1, '[긴급] 줄이 사라졌다(헤더로 삼켜짐): ' + JSON.stringify(rUrg));
  assert.equal(rUrg[0].target, 'packaging-d', '포장3동 구역 분류 실패: ' + JSON.stringify(rUrg[0]));
  assert.equal(rUrg[0].urgent, true, '[긴급] 표시가 없다: ' + JSON.stringify(rUrg[0]));
  assert.match(rUrg[0].text, /5 LOT/);
  const rUrgK = local('[긴급] 포장3동 5 롯트');   /* 예전 코드는 영어 lot/숫자만 제외해서 이 줄을 헤더로 삼켰다 */
  assert.equal(rUrgK.length, 1, '[긴급] … 5 롯트 줄이 사라졌다: ' + JSON.stringify(rUrgK));
  assert.match(rUrgK[0].text, /5 LOT/, '롯트 단위 정규화 실패: ' + JSON.stringify(rUrgK[0]));
  const rNotice = local('[공지] 내일 14시 안전교육');
  assert.equal(rNotice.length, 1, '[공지] 줄이 사라졌다(헤더로 삼켜짐): ' + JSON.stringify(rNotice));
  assert.equal(rNotice[0].date, shiftYmd(1), '[공지] 내일 날짜가 내일이 아니다: ' + JSON.stringify(rNotice[0]));
  assert.equal(rNotice[0].target, '*');
  assert.equal(rNotice[0].kind, 'notice');
  assert.match(rNotice[0].text, /14시 안전교육/);
  const rPitch = local('[긴급] 피치 점검');
  assert.equal(rPitch.length, 1, '[긴급] 피치 줄이 사라졌다: ' + JSON.stringify(rPitch));
  assert.equal(rPitch[0].target, 'pitch');
  assert.equal(rPitch[0].urgent, true);
  assert.match(rPitch[0].text, /피치 점검/);
  /* 본문 없는 순수 대괄호 머리글은 그대로 섹션 헤더다 */
  const rHdr = local('[출고]\nL1 18 TON');
  assert.equal(rHdr.length, 1, '[출고] 순수 머리글 뒤 항목이 없거나 머리글이 항목이 됐다: ' + JSON.stringify(rHdr));
  assert.equal(rHdr[0].target, 'outbound:L1', '[출고] 섹션 헤더가 다음 줄 구역에 적용되지 않았다: ' + JSON.stringify(rHdr[0]));
  assert.equal(rHdr[0].text, 'L1 18 TON');

  /* ③ 천 단위 쉼표 보호 */
  const rKg = local('입고 1,200kg PP');
  assert.equal(rKg.length, 1);
  assert.match(rKg[0].text, /1,200 KG/, '1,200kg 이 쉼표에서 잘렸다: ' + JSON.stringify(rKg));
  const rEa = local('입고 18,000 EA');
  assert.equal(rEa.length, 1);
  assert.match(rEa[0].text, /18,000 EA/, '18,000 EA 가 쉼표에서 잘렸다: ' + JSON.stringify(rEa));
  const rPlt = local('출고 파렛트 1,152 EA');
  assert.equal(rPlt.length, 1);
  assert.match(rPlt[0].text, /파렛트 4대/, '파렛트 1,152 EA → 4대 환산이 안 됐다: ' + JSON.stringify(rPlt));   /* 1,152 / 288 = 4대 */
  assert.ok(!/1,152/.test(rPlt[0].text), '1,152 쉼표 수가 그대로 남았다: ' + rPlt[0].text);
  const rBig = local('입고 12,345,678 EA');
  assert.equal(rBig.length, 1);
  assert.match(rBig[0].text, /12,345,678 EA/, '여러 천 단위 쉼표가 잘렸다: ' + JSON.stringify(rBig));
  /* 항목 구분 쉼표는 여전히 나눈다 */
  const rTwo = local('입고 PP 10톤, 출고 L1 18 TON');
  assert.equal(rTwo.length, 2, '항목 구분 쉼표 분리가 안 됐다: ' + JSON.stringify(rTwo));
  assert.ok(rTwo.some(x => x.target === 'inbound' && /PP 10 TON/.test(x.text)));
  assert.ok(rTwo.some(x => x.target === 'outbound:L1' && /L1 18 TON/.test(x.text)));

  /* ④ 단위 정규화 */
  const rU = local('포장 3로트\n입고 10백\n출고 2파렛트');
  assert.equal(rU.length, 3, '단위 정규화 3줄이 모두 남아야 한다: ' + JSON.stringify(rU));
  const tU = rU.map(x => x.text);
  assert.ok(tU.some(t => /3 LOT/.test(t)), '3로트 → 3 LOT 실패: ' + JSON.stringify(tU));
  assert.ok(tU.some(t => /10 BAG/.test(t)), '10백 → 10 BAG 실패: ' + JSON.stringify(tU));
  assert.ok(tU.some(t => /2 PLT/.test(t)), '2파렛트 → 2 PLT 실패: ' + JSON.stringify(tU));
  assert.ok(!tU.some(t => /로트|백(?![가-힣])|파렛트/.test(t)), '한글 단위가 남았다: ' + JSON.stringify(tU));

  const bad = w.__netCalls.filter(u => /firebaseio|ntfy|api\/push/.test(u));
  assert.equal(bad.length, 0, '운영 DB·푸시로 나갔다: ' + JSON.stringify(bad.slice(0, 2)));
});

/* ─────────────── ③ 런타임 — 메인 미리보기 파서(jisuBatchApi.parse) 같은 4케이스 ─────────────── */
test('③ 런타임 — jisuBatchApi.parse(미리보기 파서)도 같은 4케이스를 정상 처리한다', async () => {
  const { w, errors } = await load();
  assert.deepEqual(errors, [], errors.join(' | '));
  const api = w.jisuBatchApi;
  assert.ok(api && typeof api.parse === 'function', 'jisuBatchApi.parse 가 없다');
  const P = (t, d) => plain(api.parse(t, d || 'inbound')).map(g => ({
    date: g.date,
    items: (g.items || []).map(i => ({ target: i.target, kind: i.kind, text: i.text, urgent: !!i.urgent }))
  }));

  /* ① 기간 전개 · 연말 해넘김 · 14일 상한 */
  const p1 = P('12/21~12/23\n입고 PP 10톤\n출고 L1 18 TON');
  assert.deepEqual(p1.map(g => g.date), [YR + '-12-21', YR + '-12-22', YR + '-12-23'], JSON.stringify(p1));
  p1.forEach(g => {
    assert.ok(g.items.some(i => i.target === 'inbound' && /PP 10 TON/.test(i.text)), g.date + ' 입고 누락: ' + JSON.stringify(g.items));
    assert.ok(g.items.some(i => i.target === 'outbound:L1' && /L1 18 TON/.test(i.text)), g.date + ' 출고 L1 누락: ' + JSON.stringify(g.items));
  });
  const p2 = P('12/29~1/2\n입고 PP 10톤');
  assert.deepEqual(p2.map(g => g.date), [YR + '-12-29', YR + '-12-30', YR + '-12-31', (YR + 1) + '-01-01', (YR + 1) + '-01-02'], JSON.stringify(p2));
  const pCap = P('12/1~12/31\n입고 PP 10톤');
  assert.equal(pCap.length, 14, '메인 파서 14일 상한 실패: ' + pCap.length);
  assert.match(pCap[0].date, /^\d{4}-12-01$/);
  assert.match(pCap[13].date, /^\d{4}-12-14$/);

  /* ② 대괄호 태그 줄이 사라지지 않는다 */
  const pUrg = P('[긴급] 포장3동 5 LOT');
  assert.equal(pUrg.length, 1);
  assert.equal(pUrg[0].items.length, 1, '[긴급] 줄이 사라졌다: ' + JSON.stringify(pUrg));
  assert.equal(pUrg[0].items[0].target, 'packaging-d');
  assert.equal(pUrg[0].items[0].urgent, true);
  assert.match(pUrg[0].items[0].text, /5 LOT/);
  const pUrgK = P('[긴급] 포장3동 5 롯트');
  assert.equal(pUrgK.length, 1);
  assert.equal(pUrgK[0].items.length, 1);
  assert.match(pUrgK[0].items[0].text, /5 LOT/);
  const pNotice = P('[공지] 내일 14시 안전교육');
  assert.ok(pNotice.length === 1 && pNotice[0].date === shiftYmd(1), '[공지] 내일 날짜 실패: ' + JSON.stringify(pNotice));
  assert.equal(pNotice[0].items[0].target, '*');
  assert.equal(pNotice[0].items[0].kind, 'notice');
  assert.match(pNotice[0].items[0].text, /14시 안전교육/);

  /* ③ 천 단위 쉼표 */
  assert.match(P('입고 1,200kg PP')[0].items[0].text, /1,200 KG/);
  assert.match(P('입고 18,000 EA')[0].items[0].text, /18,000 EA/);
  const pPlt = P('출고 파렛트 1,152 EA');
  assert.equal(pPlt.length, 1);
  assert.match(pPlt[0].items[0].text, /파렛트 4대/, '파렛트 1,152 EA → 4대 실패: ' + JSON.stringify(pPlt));
  assert.match(P('입고 12,345,678 EA')[0].items[0].text, /12,345,678 EA/);

  /* ④ 단위 정규화 */
  const pU = P('포장 3로트\n입고 10백\n출고 2파렛트');
  const allU = pU.flatMap(g => g.items);
  assert.equal(allU.length, 3, JSON.stringify(pU));
  assert.ok(allU.some(i => /3 LOT/.test(i.text)), '3로트 → 3 LOT 실패: ' + JSON.stringify(allU));
  assert.ok(allU.some(i => /10 BAG/.test(i.text)), '10백 → 10 BAG 실패: ' + JSON.stringify(allU));
  assert.ok(allU.some(i => /2 PLT/.test(i.text)), '2파렛트 → 2 PLT 실패: ' + JSON.stringify(allU));

  const bad = w.__netCalls.filter(u => /firebaseio|ntfy|api\/push/.test(u));
  assert.equal(bad.length, 0, '운영 DB·푸시로 나갔다: ' + JSON.stringify(bad.slice(0, 2)));
});
