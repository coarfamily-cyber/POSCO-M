// 실행: NODE_PATH=node_modules node tests/batch-parser-weekday-notice-20261221.test.js
// 2026-12-21 수뽕 님 추가 패치 zip `POSCO-M_JISU_패치_20261221-b4e8de6f...` (JISU/index.html, 25d69a5 기반) —
// 일괄등록 로컬 폴백 파서(localBatchItems)·날짜 파서(parseKoreanDate)·메인 미리보기 파서(parseBatch)에 추가된 4가지 개선을 검증한다.
//  ① 금주·차주·다다음주 요일/요일 범위 파싱 확장 (단일 요일은 localBatchItems·parseBatch 공통, 요일 범위는 parseBatch = jisuBatchApi.parse)
//  ② 단위 앞 분수 수량(1/2 톤 · 3/4 파렛트 · 1/2 t 등)을 날짜(1월 2일·3월 4일)로 오인하지 않음
//  ③ 카카오톡 시스템 문구(사진·이모티콘·삭제된 메시지 등)는 섹션 헤더 아래에서도 작업으로 오등록하지 않음
//  ④ [공지]·【공지】·(공지)·[공지사항]·[전체공지]·공지 공백 접두사 및 [특이사항]·【특이사항】·특이사항 공백 접두사 판별
//     + 요일 접두사 정리(clean 에서 '차주 월요일 ' 등 제거)
// 참고: zip 에서 실수로 빠진 톤 정규화 1줄(`톤|ton → TON`)은 HEAD 와 동일하게 복원했다(회귀 batch-parser-range-comma-20261220 유지).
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
const MM = Number(KST.slice(5, 7));
const DD = Number(KST.slice(8, 10));
const shiftYmd = n => new Date(Date.parse(KST + 'T00:00:00Z') + n * 86400000).toISOString().slice(0, 10);
const plain = v => JSON.parse(JSON.stringify(v));
const DOW = { '일': 0, '월': 1, '화': 2, '수': 3, '목': 4, '금': 5, '토': 6 };
const curDow = new Date(KST + 'T00:00:00Z').getUTCDay();
const daysToNextMon = ((1 - curDow + 7) % 7) || 7;
const todayOff = curDow === 0 ? 6 : curDow - 1;
const off = d => (d === 0 ? 6 : d - 1);
/* '금주 X요일' = 월요일 시작 이번 주의 그 요일(지난 요일이면 이번 주 지난 날짜) */
const thisWeek = c => shiftYmd(off(DOW[c]) - todayOff);
/* '차주/다음주 X요일' = 다음 주(월요일 시작)의 그 요일, '다다음주'는 그 +7일 */
const nextWeek = (c, extraWeeks) => shiftYmd(daysToNextMon + off(DOW[c]) + (extraWeeks || 0) * 7);
const rangeYmd = (a, b) => {
  const out = [];
  for (let t = Date.parse(a + 'T00:00:00Z'); t <= Date.parse(b + 'T00:00:00Z'); t += 86400000) out.push(new Date(t).toISOString().slice(0, 10));
  return out;
};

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
let shared = null;
async function load() {
  if (shared) return shared;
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
      w.localStorage.setItem('jisu-admin-session-v1', JSON.stringify({ role: 'admin', id: '7777', sid: 'bp-weekday-notice-test', device: 'desktop', at: Date.now() }));
    }
  });
  await sleep(2200);
  shared = { w: dom.window, dom, errors };
  opened.push(shared);
  return shared;
}
if (typeof test.after === 'function') test.after(async () => {
  opened.forEach(p => { try { p.w.__jisuClosed = true; } catch (_) { } quietWindow.stop(p.w); });
  await sleep(400);
});

const L = w => (t, d) => plain(w.jisuQuotaShield.localBatchItems(t, d || 'inbound'));
const P = w => (t, d) => plain(w.jisuBatchApi.parse(t, d || 'inbound')).map(g => ({
  date: g.date,
  items: (g.items || []).map(i => ({ target: i.target, kind: i.kind, text: i.text, urgent: !!i.urgent, tonText: i.tonText }))
}));
function assertNoNet(w) {
  const bad = w.__netCalls.filter(u => /firebaseio|ntfy|api\/push/.test(u));
  assert.equal(bad.length, 0, '운영 DB·푸시로 나갔다: ' + JSON.stringify(bad.slice(0, 2)));
}

/* ─────────────── ① 소스 사양 — 이번 패치 4곳 + 복원 1줄 + 기존 영역 보존 ─────────────── */
test('① 소스 사양 — 금주/차주/다다음주·분수 수량·카톡 시스템 문구·[공지]/[특이사항] 접두사 반영 · 톤 정규화 복원 · 기존 패치 보존', () => {
  const must = [
    [String.raw`const wdSrc=String(line||'').replace(/^(?:[•·▶▷►●○■□◆◇★☆※①-⑳➀-➉\-*]+|\d{1,2}[.)])\s*/u,'');`, '요일 앞 불릿·원문자 제거(2026-12-25 보강)'],
    [String.raw`const wdRange=wdSrc.match(/^(다다음\s*주\s*|이번\s*주\s*|금\s*주\s*|다음\s*주\s*|차\s*주\s*)?(월|화|수|목|금|토|일)`, '요일 범위 접두사 확장(다다음주·금주·차주)'],
    [String.raw`const wdDay=wdSrc.match(/^(다다음\s*주\s*|이번\s*주\s*|금\s*주\s*|다음\s*주\s*|차\s*주\s*)?(월|화|수|목|금|토|일)`, '요일 단일 접두사 확장'],
    [String.raw`const wkR=String(wdRange[1]||'').replace(/\s+/g,'');`, '요일 범위 주 접두사 공백 정리'],
    [String.raw`if(wkR==='다다음주' || wkR==='다음주' || wkR==='차주'){`, '요일 범위 차주·다다음주 판정'],
    [String.raw`startDelta=daysToNextMon+(wkR==='다다음주'?7:0)+sOff;`, '요일 범위 다다음주 +7일'],
    [String.raw`} else if(wkR==='이번주' || wkR==='금주'){`, '요일 범위 금주=이번주 동일 처리'],
    [String.raw`const wkW=String(wdDay[1]||'').replace(/\s+/g,'');`, '요일 단일 주 접두사 공백 정리'],
    [String.raw`if(wkW==='다다음주' || wkW==='다음주' || wkW==='차주'){`, '요일 단일 차주·다다음주 판정'],
    [String.raw`deltaW=daysToNextMonW+(wkW==='다다음주'?7:0)+offFromMonW;`, '요일 단일 다다음주 +7일'],
    [String.raw`curSectionTarget=null; curDates=null;` + '\n' + String.raw`            curDate=shiftYmd(dKstW,deltaW);`, '요일 단일 헤더가 이전 기간 범위·구역 문맥을 끊는다(HEAD 복원)'],
    [String.raw`} else if(wkW==='이번주' || wkW==='금주'){`, '요일 단일 금주=이번주 동일 처리'],
    [String.raw`var md = s.match(/(다다음\s*주|다음\s*주|차\s*주|이번\s*주|금\s*주)?\s*([일월화수목금토])요일/);`, 'parseKoreanDate 차주·금주 접두사'],
    [String.raw`if(wk === '다음주' || wk === '차주' || wk === '다다음주'){`, 'parseKoreanDate 차주 판정'],
    [String.raw`else if(wk === '이번주' || wk === '금주'){`, 'parseKoreanDate 금주 판정'],
    [String.raw`var afterM2 = s.slice((m2.index || 0) + m2raw.length);`, '단위 앞 분수 판별용 뒤 문자열 추출'],
    [String.raw`var qtyFrac = /\//.test(m2raw) && !/월|일/.test(m2raw) && mo < dy && mo <= 4 && dy <= 8`, '분수 수량 날짜 제외 조건'],
    [String.raw`&& /^\s*(?:톤|ton|t(?![A-Za-z가-힣])|파렛트|파레트|팔레트|plt|lot|롯트|로트|박스|box|백|bag|개|ea|포(?!장)대?|대|차|kg|키로|교대|분기|팀|조|반|번호?|회차?|차수|주차|단계|호기|라인|버전|ver\.?|v\d)/i.test(afterM2);`, '분수 수량 뒤 단위 목록(si-v12: 포장 오탐 차단·교대/분기 추가)'],
    [String.raw`if(!parenFrac && !qtyFrac){`, '괄호 분수·단위 앞 분수 모두 날짜 제외'],
    [String.raw`if(/^(?:사진|동영상|이모티콘|음성메시지|보이스톡|페이스톡|라이브톡|파일|지도|연락처|샵검색|카카오톡\s*프로필|삭제된\s*메시지(?:입니다)?|메시지가\s*삭제되었습니다)[.!~]*$/.test(line)) return true;`, '카카오톡 시스템 문구 무시'],
    [String.raw`if(/^(?:[\[(【]\s*(?:전체\s*)?공지(?:사항)?\s*[\])】]|(?:전체\s*)?공지(?:사항)?(?=[\s:：\/\-])|[※★]\s*공지)|전\s*구역.*공지|안전모|동파\s*주의|안전수칙|전달사항|안전\s*교육|조회\s*안내|공지\s*(올려|등록)/.test(s)){`, '대괄호·공백 공지 접두사 판별'],
    [String.raw`if(/^(?:[\[(【]\s*특이\s*사항\s*[\])】]|특이\s*사항(?=[\s:：\/\-])|메모\s*[:：])|인수인계|특이사항/.test(s)){`, '대괄호·공백 특이사항 접두사 판별'],
    /* 2026-12-22 패치가 이 줄 끝에 날짜 뒤 요일 괄호 `(?:\s*\([일월화수목금토](?:요일)?\))?` 를 덧붙였다 — 보강된 줄 그대로 검증 */
    [String.raw`.replace(/^(?:오늘|내일|모레|글피|금일|명일|(?:다다음\s*주|다음\s*주|차\s*주|이번\s*주|금\s*주)?\s*[일월화수목금토]요일|\d{1,2}\s*[./월]\s*\d{1,2}일?(?:\s*\([일월화수목금토](?:요일)?\))?)\s+/, '')`, '요일 접두사 정리 보강'],
    [String.raw`.replace(/(\d+(?:,\d{3})*(?:\.\d+)?)\s*(?:톤|ton)/gi, '$1 TON')`, '톤 정규화 1줄 복원(HEAD 동일)'],
  ];
  must.forEach(([needle, name]) => assert.ok(html.includes(needle), name + ' 이(가) 없다: ' + needle.slice(0, 80)));
  /* 보존 — 12-20 패치·기존 영역 */
  ['2026-12-20: 기간 범위 헤더 전개', '2026-12-20: 천 단위 쉼표', '대괄호 태그',
    "engineVersion: '2026.12.27-si-v13'", 'function batchNormDedupKey(dt, tgt, txt){',
    'function triggerStep6BlastVfx(', 'meta name="jisu-build" content="202612161040"', 'window.JISU_AUTH_GATE'].forEach(s => {
    assert.ok(html.includes(s), '기존 패치 영역이 사라졌다: ' + s);
  });
  assert.ok(html.includes('2026-12-21 / 2026-12-26 — 카카오톡 시스템 문구'), '카톡 시스템 문구 마커 주석이 없다');
  assert.ok(html.includes('2026-12-21: [공지]'), '공지 접두사 마커 주석이 없다');
  assert.ok(html.includes('2026-12-18/21 자가검증 보완'), '분수 수량 마커 주석이 없다');
});

/* ─────────────── ② 런타임 — 금주·차주·다다음주 요일 · 요일 범위 ─────────────── */
test('② 런타임 — 금주/차주/다다음주 요일(단일: 폴백+메인) · 요일 범위(메인 parseBatch) · 요일 접두사 정리', async () => {
  const { w, errors } = await load();
  assert.deepEqual(errors, [], errors.join(' | '));
  const local = L(w), parse = P(w);

  /* 단일 요일 — localBatchItems(parseKoreanDate) */
  const l1 = local('금주 수요일 입고 PP 10톤');
  assert.equal(l1.length, 1, JSON.stringify(l1));
  assert.equal(l1[0].date, thisWeek('수'), '금주 수요일 날짜가 틀렸다: ' + l1[0].date + ' (기대 ' + thisWeek('수') + ')');
  assert.match(l1[0].text, /입고 PP 10 TON/);
  assert.ok(!/요일/.test(l1[0].text), '요일 접두사가 본문에 남았다: ' + l1[0].text);

  const l2 = local('차주 월요일 출고 L1 18 TON');
  assert.equal(l2.length, 1, JSON.stringify(l2));
  assert.equal(l2[0].date, nextWeek('월'), '차주 월요일 날짜가 틀렸다: ' + l2[0].date + ' (기대 ' + nextWeek('월') + ')');
  assert.equal(l2[0].target, 'outbound:L1');
  assert.ok(!/요일/.test(l2[0].text), '차주 요일 접두사가 본문에 남았다: ' + l2[0].text);

  const l3 = local('다다음주 목요일 포장 3동 5LOT');
  assert.equal(l3.length, 1, JSON.stringify(l3));
  assert.equal(l3[0].date, nextWeek('목', 1), '다다음주 목요일 날짜가 틀렸다: ' + l3[0].date + ' (기대 ' + nextWeek('목', 1) + ')');
  assert.equal(l3[0].target, 'packaging-d');
  assert.match(l3[0].text, /5 LOT/);
  assert.ok(!/요일/.test(l3[0].text), '다다음주 요일 접두사가 본문에 남았다: ' + l3[0].text);

  const l4 = local('이번주 화요일 입고 PP 10톤');
  assert.equal(l4[0].date, thisWeek('화'), '이번주 화요일 날짜가 틀렸다: ' + l4[0].date);
  const l5 = local('다음주 일요일 출고 L1 18 TON');
  assert.equal(l5[0].date, nextWeek('일'), '다음주 일요일 날짜가 틀렸다: ' + l5[0].date);

  /* 단일 요일 — 메인 미리보기 파서 */
  const m1 = parse('금주 수요일 입고 PP 10톤');
  assert.equal(m1.length, 1, JSON.stringify(m1));
  assert.equal(m1[0].date, thisWeek('수'), '메인 금주 수요일 날짜가 틀렸다: ' + m1[0].date);
  const m2 = parse('차주 월요일 출고 L1 18 TON');
  assert.equal(m2.length, 1, JSON.stringify(m2));
  assert.equal(m2[0].date, nextWeek('월'), '메인 차주 월요일 날짜가 틀렸다: ' + m2[0].date);
  const m3 = parse('다다음주 월요일 출고 L1 18 TON');
  assert.equal(m3.length, 1, JSON.stringify(m3));
  assert.equal(m3[0].date, nextWeek('월', 1), '메인 다다음주 월요일 날짜가 틀렸다: ' + m3[0].date);

  /* 요일 범위 — 메인 parseBatch (차주·다다음주·금주·이번주) */
  const rg1 = parse('차주 화~목 포장 2동 10 LOT');
  assert.deepEqual(rg1.map(g => g.date), rangeYmd(nextWeek('화'), nextWeek('목')), '차주 화~목 범위가 틀렸다: ' + JSON.stringify(rg1.map(g => g.date)));
  rg1.forEach(g => assert.ok(g.items.some(i => i.target === 'packaging' && /10 LOT/.test(i.text)), g.date + ' 항목 누락: ' + JSON.stringify(g.items)));

  const rg2 = parse('다다음주 월~수 입고 PP 10톤');
  assert.deepEqual(rg2.map(g => g.date), rangeYmd(nextWeek('월', 1), nextWeek('수', 1)), '다다음주 월~수 범위가 틀렸다: ' + JSON.stringify(rg2.map(g => g.date)));

  const rg3 = parse('금주 월~수 출고 L1 18 TON');
  assert.deepEqual(rg3.map(g => g.date), rangeYmd(thisWeek('월'), thisWeek('수')), '금주 월~수 범위가 틀렸다: ' + JSON.stringify(rg3.map(g => g.date)));
  rg3.forEach(g => assert.ok(g.items.some(i => i.target === 'outbound:L1' && /L1 18 TON/.test(i.text)), g.date + ' 출고 L1 누락'));

  const rg4 = parse('다음주 월~금 입고 PP 10톤');
  assert.deepEqual(rg4.map(g => g.date), rangeYmd(nextWeek('월'), nextWeek('금')), '다음주 월~금 범위가 틀렸다: ' + JSON.stringify(rg4.map(g => g.date)));

  /* 기간 범위 헤더 뒤에 요일 헤더가 오면, 그 뒤 날짜 없는 항목은 요일 날짜에 붙어야 한다(이전 기간 범위 curDates 가 남으면 안 됨) */
  const rgSeq = parse('12/21~12/23\n입고 PP 10톤\n다음주 월요일 출고 L1 18 TON\n포장 2 LOT');
  const seqDates = [YR + '-12-21', YR + '-12-22', YR + '-12-23'];
  assert.deepEqual(rgSeq.map(g => g.date).slice(0, 3), seqDates, '기간 범위 12/21~12/23 이 깨졌다: ' + JSON.stringify(rgSeq.map(g => [g.date, g.items.map(i => i.text)])));
  seqDates.forEach(d => {
    const g = rgSeq.find(x => x.date === d);
    assert.ok(g && g.items.some(i => /PP 10 TON/.test(i.text)), d + ' 입고 누락: ' + JSON.stringify(g && g.items));
    assert.ok(g && !g.items.some(i => /2 LOT/.test(i.text)), d + ' 에 요일 헤더 후속 항목(2 LOT)이 이전 기간 범위로 새어 들어갔다: ' + JSON.stringify(g && g.items));
  });
  const seqMon = rgSeq.find(x => x.date === nextWeek('월'));
  assert.ok(seqMon, '요일 헤더(다음주 월요일) 날짜 그룹이 없다: ' + JSON.stringify(rgSeq.map(g => g.date)));
  assert.ok(seqMon.items.some(i => i.target === 'outbound:L1' && /L1 18 TON/.test(i.text)), '요일 헤더 항목 누락: ' + JSON.stringify(seqMon.items));
  assert.ok(seqMon.items.some(i => i.target === 'packaging' && /2 LOT/.test(i.text)), '요일 헤더 뒤 날짜 없는 항목이 요일 날짜에 붙지 않았다: ' + JSON.stringify(rgSeq.map(g => [g.date, g.items.map(i => i.text)])));

  assertNoNet(w);
});

/* ─────────────── ③ 런타임 — 단위 앞 분수 수량은 날짜가 아니다 ─────────────── */
test('③ 런타임 — 1/2 톤 · 3/4 파렛트 · 1/2 t 같은 분수 수량을 1월 2일·3월 4일로 읽지 않는다 (실제 날짜는 유지)', async () => {
  const { w, errors } = await load();
  assert.deepEqual(errors, [], errors.join(' | '));
  const local = L(w), parse = P(w);
  const hdr = MM + '/' + DD;   /* 오늘(KST) 날짜 헤더 */

  /* 폴백 파서 — 분수 수량 줄은 헤더 날짜(오늘)에 그대로 머문다 */
  const f1 = local(hdr + '\n포장 1/2 톤');
  assert.equal(f1.length, 1, JSON.stringify(f1));
  assert.equal(f1[0].date, KST, '1/2 톤이 날짜로 읽혔다: ' + f1[0].date + ' ' + JSON.stringify(f1));
  assert.match(f1[0].text, /1\/2 TON/);
  assert.equal(f1[0].kind, 'instruction');

  const f2 = local(hdr + '\n출고 3/4 파렛트');
  assert.equal(f2.length, 1, JSON.stringify(f2));
  assert.equal(f2[0].date, KST, '3/4 파렛트가 날짜로 읽혔다: ' + f2[0].date + ' ' + JSON.stringify(f2));
  assert.match(f2[0].text, /3\/4 PLT/);

  const f3 = local(hdr + '\n출고 1/2 t');
  assert.equal(f3.length, 1, JSON.stringify(f3));
  assert.equal(f3[0].date, KST, '1/2 t가 날짜로 읽혔다: ' + f3[0].date + ' ' + JSON.stringify(f3));
  assert.match(f3[0].text, /1\/2 TON/);

  const f4 = local(hdr + '\n출고 1/2 ton');
  assert.equal(f4[0].date, KST, '1/2 ton이 날짜로 읽혔다: ' + f4[0].date);
  const f5 = local(hdr + '\n입고 1/2 kg');
  assert.equal(f5[0].date, KST, '1/2 kg가 날짜로 읽혔다: ' + f5[0].date);

  /* 메인 미리보기 파서도 동일 */
  const p1 = parse(hdr + '\n포장 1/2 톤');
  assert.equal(p1.length, 1, JSON.stringify(p1));
  assert.equal(p1[0].date, KST, '메인: 1/2 톤이 날짜로 읽혔다: ' + p1[0].date);
  const p2 = parse(hdr + '\n출고 3/4 파렛트');
  assert.equal(p2[0].date, KST, '메인: 3/4 파렛트가 날짜로 읽혔다: ' + p2[0].date);

  /* 진짜 날짜(1/2 · 1월 2일)는 계속 날짜로 읽힌다 */
  const y2 = MM >= 11 ? YR + 1 : YR;
  const real1 = local(hdr + '\n1/2 출고 L1 18 TON');
  assert.equal(real1[0].date, y2 + '-01-02', '진짜 날짜 1/2 가 날짜로 읽히지 않았다: ' + real1[0].date);
  const real2 = local(hdr + '\n1월 2일 출고 L1 18 TON');
  assert.equal(real2[0].date, y2 + '-01-02', '진짜 날짜 1월 2일이 날짜로 읽히지 않았다: ' + real2[0].date);
  const real3 = parse(hdr + '\n1/2 출고 L1 18 TON');
  assert.equal(real3[0].date, y2 + '-01-02', '메인: 진짜 날짜 1/2 가 날짜로 읽히지 않았다: ' + real3[0].date);

  /* 괄호 분수(기존 12-18 보완)도 유지 */
  const pOld = parse('출고 L1 18 TON (1/2)');
  assert.equal(pOld[0].date, KST, '괄호 분수 (1/2) 가 날짜로 읽혔다: ' + pOld[0].date);

  assertNoNet(w);
});

/* ─────────────── ④ 런타임 — 카카오톡 시스템 문구 무시 ─────────────── */
test('④ 런타임 — 사진·이모티콘·삭제된 메시지 등 카톡 시스템 문구는 섹션 헤더 아래에서도 작업으로 등록되지 않는다', async () => {
  const { w, errors } = await load();
  assert.deepEqual(errors, [], errors.join(' | '));
  const local = L(w), parse = P(w);
  const sysLines = ['사진', '이모티콘', '삭제된 메시지입니다', '삭제된 메시지', '음성메시지', '동영상', '보이스톡', '페이스톡', '라이브톡', '파일', '지도', '연락처', '샵검색', '카카오톡 프로필', '메시지가 삭제되었습니다'];
  const src = '[출고]\nL1 18 TON\n' + sysLines.join('\n');

  const rl = local(src);
  assert.equal(rl.length, 1, '시스템 문구가 항목으로 등록됐다: ' + JSON.stringify(rl));
  assert.equal(rl[0].target, 'outbound:L1');
  assert.match(rl[0].text, /L1 18 TON/);

  const rp = parse(src).flatMap(g => g.items);
  assert.equal(rp.length, 1, '메인: 시스템 문구가 항목으로 등록됐다: ' + JSON.stringify(rp));
  assert.match(rp[0].text, /L1 18 TON/);

  /* 섹션 헤더 문맥(포장)이 있어도 '사진' 한 줄은 등록되지 않는다 */
  const rSec = local('[포장]\n사진\n포장 2동 10 LOT');
  assert.equal(rSec.length, 1, '섹션 문맥에서 사진 줄이 등록됐다: ' + JSON.stringify(rSec));
  assert.match(rSec[0].text, /10 LOT/);

  /* 시스템 문구가 아닌 실제 작업 줄은 그대로 남는다 */
  const rKeep = local('입고 사진 PP 10톤');
  assert.equal(rKeep.length, 1, '단어 일부만 겹치는 작업 줄이 사라졌다: ' + JSON.stringify(rKeep));
  assert.equal(rKeep[0].target, 'inbound');

  assertNoNet(w);
});

/* ─────────────── ⑤ 런타임 — [공지]·【공지】·[특이사항] 접두사 판별 ─────────────── */
test('⑤ 런타임 — [공지]·【공지】·(공지)·[공지사항]·[전체공지]·공지 공백 접두사는 전체 공지(*), [특이사항]·【특이사항】·특이사항 공백 접두사는 메모(memo)', async () => {
  const { w, errors } = await load();
  assert.deepEqual(errors, [], errors.join(' | '));
  const local = L(w), parse = P(w);

  /* 공지 접두사 — 폴백 파서(로컬 classifyBatchSegment) */
  const notices = [
    ['[공지] 내일 14시 안전교육', shiftYmd(1)],
    ['【공지】 오늘 안전교육', KST],
    ['(공지) 내일 점검', shiftYmd(1)],
    ['[공지사항] 모레 교육', shiftYmd(2)],
    ['[전체공지] 오늘 전체 교육', KST],
    ['공지 안전교육', KST],
    ['공지사항 모레 점검', shiftYmd(2)],
    ['※ 공지 12/24 긴급 점검', YR + '-12-24']
  ];
  notices.forEach(([text, expDate]) => {
    const r = local(text);
    assert.equal(r.length, 1, text + ' → ' + JSON.stringify(r));
    assert.equal(r[0].target, '*', text + ' 공지 target 이 * 가 아니다: ' + JSON.stringify(r[0]));
    assert.equal(r[0].kind, 'notice', text + ' kind 가 notice 가 아니다: ' + JSON.stringify(r[0]));
    assert.equal(r[0].date, expDate, text + ' 날짜가 틀렸다: ' + r[0].date + ' (기대 ' + expDate + ')');
  });

  /* 공지 접두사 — 메인 미리보기 파서(파서 자체 규칙, [전체공지] 제외) */
  [['[공지] 내일 14시 안전교육', shiftYmd(1)], ['【공지】 오늘 안전교육', KST], ['(공지) 내일 점검', shiftYmd(1)],
    ['[공지사항] 모레 교육', shiftYmd(2)], ['공지 안전교육', KST], ['공지사항 모레 점검', shiftYmd(2)]].forEach(([text, expDate]) => {
    const r = parse(text);
    assert.equal(r.length, 1, '메인 ' + text + ' → ' + JSON.stringify(r));
    assert.equal(r[0].date, expDate, '메인 ' + text + ' 날짜가 틀렸다: ' + r[0].date);
    assert.equal(r[0].items[0].target, '*', '메인 ' + text + ' target: ' + JSON.stringify(r[0].items[0]));
    assert.equal(r[0].items[0].kind, 'notice', '메인 ' + text + ' kind: ' + JSON.stringify(r[0].items[0]));
  });

  /* 특이사항 접두사 — 폴백 파서 */
  const memos = ['[특이사항] 오늘 설비 점검', '【특이사항】 위험 구역 접근 금지', '특이사항 점검 필요', '특이사항: 점검 필요'];
  memos.forEach(text => {
    const r = local(text);
    assert.equal(r.length, 1, text + ' → ' + JSON.stringify(r));
    assert.equal(r[0].target, 'memo', text + ' target 이 memo 가 아니다: ' + JSON.stringify(r[0]));
    assert.equal(r[0].kind, 'memo', text + ' kind 가 memo 가 아니다: ' + JSON.stringify(r[0]));
  });
  /* 특이사항 접두사 — 메인 파서(메인은 kind=memo, target 은 구역 기본값) */
  memos.forEach(text => {
    const r = parse(text);
    assert.equal(r.length, 1, '메인 ' + text + ' → ' + JSON.stringify(r));
    assert.equal(r[0].items[0].kind, 'memo', '메인 ' + text + ' kind 가 memo 가 아니다: ' + JSON.stringify(r[0].items[0]));
  });

  /* '공지'·'특이사항' 이 접두사가 아닌 낱말 안에 있는 줄은 공지/메모로 보지 않는다(접두사 lookahead) */
  const notNotice = local('공지문 작성');
  assert.ok(!notNotice.some(x => x.kind === 'notice'), '공지문 작성이 공지로 분류됐다: ' + JSON.stringify(notNotice));

  assertNoNet(w);
});
