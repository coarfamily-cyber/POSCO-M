// 실행: NODE_PATH=node_modules node --test tests/patch-20261226-evening.test.js
// 2026-12-26 수뽕 님 추가 패치 zip `POSCO-M_JISU_patch_20261226-d0740f20bc494dd0a27595eb4195f45e.zip` (JISU/index.html, si-v12 bed1533 기반)
// 6건 보강 + 패치에서 실수로 빠진 치명 버그 1줄(`const lo=Math.min(a,b), hi=Math.max(a,b);`) 복원을 검증한다.
//  ① 카카오톡 모바일·iOS·Mac 복사 헤더 제거 — 메인 파서(parseBatch)·일괄처리(localBatchItems) 양쪽
//     "2026. 12. 26. 오전 9:15, 홍길동 : 내용" / "홍길동, 2026. 12. 26. 오전 9:15 : 내용"
//  ② 상대 날짜 범위 '글피' 추가 — 오늘|금일|내일|명일|모레|글피 (isDateRangeHeader, dOf 글피→3) + lo/hi 복원
//  ③ 카카오톡 시스템 문구 필터 확장 — 사진/동영상/이모티콘/음성메시지/파일 + (을|를)? 보냈습니다 · …님이 들어왔습니다/나갔습니다/초대했습니다
//  ④ 연말 해넘김 — 11~12월에 1/2~1/4 입력 시 다음 해(2027-01)로 인식, 작년/지난해면 해넘김 안 함
//  ⑤ strippedDate 정규식 보강 — 26.12.27 · (월요일) · 차주/다다음주/이번주/금주 요일
//  ⑥ 파렛트 288 EA = 1대 환산 보강 — 파렛트|파레트|팔레트 · 144 EA 미만은 EA 유지(143 EA 유지·144 EA→0.5대·288 EA→1대)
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
const shiftYmd = n => new Date(Date.parse(KST + 'T00:00:00Z') + n * 86400000).toISOString().slice(0, 10);
const plain = v => JSON.parse(JSON.stringify(v));
const DOW = { '일': 0, '월': 1, '화': 2, '수': 3, '목': 4, '금': 5, '토': 6 };
const curDow = new Date(KST + 'T00:00:00Z').getUTCDay();
const daysToNextMon = ((1 - curDow + 7) % 7) || 7;
const off = d => (d === 0 ? 6 : d - 1);
const nextWeek = (c, extraWeeks) => shiftYmd(daysToNextMon + off(DOW[c]) + (extraWeeks || 0) * 7);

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
      w.localStorage.setItem('jisu-admin-session-v1', JSON.stringify({ role: 'admin', id: '7777', sid: 'patch-1226-evening-test', device: 'desktop', at: Date.now() }));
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

const isValidYmd = (y, m, d) => { if (typeof y === 'string' && m === undefined) { const p = y.split('-').map(Number); y = p[0]; m = p[1]; d = p[2]; } if (y < 2000 || y > 2100 || m < 1 || m > 12 || d < 1 || d > 31) return false; const dt = new Date(y, m - 1, d); return dt.getFullYear() === y && dt.getMonth() === m - 1 && dt.getDate() === d; };
const fmtYmd = (y, m, d) => y + '-' + String(m).padStart(2, '0') + '-' + String(d).padStart(2, '0');
const shiftYmdPure = (base, delta) => { const q = String(base).split('-').map(Number); const dt = new Date(q[0], q[1] - 1, q[2] + (delta || 0)); return fmtYmd(dt.getFullYear(), dt.getMonth() + 1, dt.getDate()); };

/* isDateRangeHeader 팩토리 — 기준일(kstToday)을 고정해 글피·lo/hi 를 검증 */
function rangeFactory(today) {
  const b = html.indexOf('function inferBatchYear(mo)');
  const e = html.indexOf('function isDateHeader(line)');
  assert.ok(b > 0 && e > b, '기간 파서 구간을 찾음');
  const code = html.slice(b, e);
  const factory = new Function('kstToday', 'isValidYmd', 'fmtYmd', 'shiftYmd', code + '\nreturn { isDateRangeHeader: isDateRangeHeader };');
  return factory(() => today, isValidYmd, fmtYmd, shiftYmdPure);
}

/* parseBatchDateRange 팩토리 — curDate 를 고정해 연말 해넘김을 검증 */
function rangeDateFactory(curDate) {
  const b = html.indexOf('function parseBatchDateRange(lineStr){');
  const e = html.indexOf('var out = [], seen = new Set();', b);
  assert.ok(b > 0 && e > b, 'parseBatchDateRange 구간을 찾음');
  const code = html.slice(b, e);
  const factory = new Function('curDate', 'isValidYmd', code + '\nreturn parseBatchDateRange;');
  return factory(curDate, isValidYmd);
}

/* ─────────────── ① 소스 사양 — 6건 반영 + lo/hi 복원 + 보존 영역 ─────────────── */
test('① 소스 사양 — 6건 반영 · lo/hi 복원(정확히 1줄) · si-v12 보존 영역 유지', () => {
  const must = [
    /* ① 카톡 모바일·iOS·Mac 헤더 — 메인 파서 + 일괄처리 양쪽 */
    [String.raw`const khMob1=s.match(/^\d{4}[.\-/]\s*\d{1,2}[.\-/]\s*\d{1,2}\.?\s*(?:오전|오후)?\s*\d{1,2}:\d{2},\s*[^:\n]{1,24}\s*[:：]\s*(.+)$/u);`, '메인 파서 모바일 헤더1'],
    [String.raw`if(khMob1) s=khMob1[1].trim();`, '메인 파서 모바일 헤더1 적용'],
    [String.raw`const khMob2=s.match(/^[^,\n]{1,24},\s*\d{4}[.\-/]\s*\d{1,2}[.\-/]\s*\d{1,2}\.?\s*(?:오전|오후)?\s*\d{1,2}:\d{2}\s*[:：]\s*(.+)$/u);`, '메인 파서 모바일 헤더2'],
    [String.raw`.replace(/^\d{4}[.\-/]\s*\d{1,2}[.\-/]\s*\d{1,2}\.?\s*(?:오전|오후)?\s*\d{1,2}:\d{2},\s*[^:\n]{1,24}\s*[:：]\s*/, '')`, '일괄처리 모바일 헤더1'],
    [String.raw`.replace(/^[^,\n]{1,24},\s*\d{4}[.\-/]\s*\d{1,2}[.\-/]\s*\d{1,2}\.?\s*(?:오전|오후)?\s*\d{1,2}:\d{2}\s*[:：]\s*/, '')`, '일괄처리 모바일 헤더2'],
    /* ② 글피 + lo/hi 복원 */
    [String.raw`s.replace(/^[~～\-]\s*(?:오늘|금일|내일|명일|모레|글피)\s*/,'');`, '기간 표기 제거 글피'],
    [String.raw`const rel=s.match(/^(오늘|금일|내일|명일|모레|글피)\s*(?:~|～|〜|∼|–|—|부터|to|-)\s*(오늘|금일|내일|명일|모레|글피)/);`, '상대 날짜 범위 글피 정규식'],
    [String.raw`const dOf=w=>((w==='오늘'||w==='금일')?0:((w==='내일'||w==='명일')?1:(w==='모레'?2:3)));`, 'dOf 글피→3'],
    [String.raw`const a=dOf(rel[1]), b=dOf(rel[2]);`, 'lo/hi 앞 범위값 계산'],
    /* ③ 카톡 시스템 문구 */
    [String.raw`if(/^(?:사진|동영상|이모티콘|음성메시지|파일)(?:을|를)?\s*보냈습니다\.?$/.test(line)) return true;`, '시스템 문구 보냈습니다 필터'],
    [String.raw`if(/^.{1,20}님이\s*(?:들어왔습니다|나갔습니다|초대했습니다)\.?$/.test(line)) return true;`, '시스템 문구 입퇴장·초대 필터'],
    /* ④ 연말 해넘김 */
    [String.raw`var baseMo = Number(curDate.slice(5, 7));`, '연말 해넘김 기준월'],
    [String.raw`var y1 = m[1] ? Number(m[1]) : ((baseMo >= 11 && mo1 <= 2 && !/작년|지난해/.test(s)) ? (baseYr + 1) : baseYr);`, '연말 해넘김 y1 보정'],
    /* ⑤ strippedDate */
    [String.raw`var strippedDate = rawLine.replace(/^[◆❖•]\s*/, '').replace(/(\d{4}[-./년]\s*\d{1,2}[-./월]\s*\d{1,2}일?|\d{2}[./-]\d{1,2}[./-]\d{1,2}|\d{1,2}\s*[./월]\s*\d{1,2}일?|\([일월화수목금토](?:요일)?\)|오늘|내일|모레|글피|금일|명일|(?:다다음\s*주|다음\s*주|차\s*주|이번\s*주|금\s*주)?\s*[일월화수목금토]요일)/g, '').trim();`, 'strippedDate 보강'],
    /* ⑥ 파렛트 환산 */
    [String.raw`clean = clean.replace(/(파렛트|파레트|팔레트)\s*([\d,]+)\s*EA/gi, function(m, pw, numStr){`, '파렛트·파레트·팔레트 환산'],
    [String.raw`if(!(n >= 144)) return m;`, '144 EA 미만 EA 유지'],
  ];
  must.forEach(([needle, name]) => assert.ok(html.includes(needle), name + ' 이(가) 없다: ' + needle.slice(0, 90)));

  /* lo/hi 복원 — 정확히 1줄, a/b 계산 바로 다음줄·dates 초기화 바로 앞줄 */
  const loLine = 'const lo=Math.min(a,b), hi=Math.max(a,b);';
  const loMatches = html.match(/const lo=Math\.min\(a,b\), hi=Math\.max\(a,b\);/g) || [];
  assert.equal(loMatches.length, 1, 'lo/hi 복원 줄이 정확히 1줄이 아니다: ' + loMatches.length);
  assert.ok(html.includes('const a=dOf(rel[1]), b=dOf(rel[2]);\n        ' + loLine + '\n        const dates=[];'), 'lo/hi 줄이 a/b 계산과 dates 사이에 없다');

  /* 보존 — si-v12·기존 패치 영역 */
  ["engineVersion: '2026.12.26-si-v12'", 'window.jisuBatchApi', 'window.jisuQuotaShield',
    'function parseBatch(text,defTarget){', 'function localBatchItems(rawText, defaultTargetOpt){',
    'function parseKoreanDate(text, fallbackYmd){', 'function isDateRangeHeader(line){', 'function parseBatchDateRange(lineStr){',
    'selfAuditV7: function(){', 'window.JISU_AUTH_GATE', 'meta name="jisu-build" content="202612161040"'].forEach(s => {
      assert.ok(html.includes(s), '기존 영역이 사라졌다: ' + s);
    });
  assert.ok(html.includes('2026-12-26 보강 — 카카오톡 모바일·iOS·Mac 복사 헤더'), '모바일 헤더 보강 마커 주석이 없다');
  assert.ok(html.includes('2026-12-26 글피 보강'), '글피 보강 마커 주석이 없다');
  assert.ok(html.includes('2026-12-26 버그수정 — 연말(11~12월)'), '연말 해넘김 마커 주석이 없다');
  assert.ok(html.includes('2026-12-26: 파레트 표기 포함'), '파렛트 보강 마커 주석이 없다');
});

/* ─────────────── ② 단위 — isDateRangeHeader 글피 + lo/hi (ReferenceError 없음) ─────────────── */
test('② 단위 — isDateRangeHeader: 오늘~모레 · 내일~글피 · 모레~글피 · 거꾸로(글피~오늘) lo/hi 정상 동작', () => {
  const f = rangeFactory('2026-12-26');
  const r1 = f.isDateRangeHeader('오늘~모레');
  assert.ok(r1, '오늘~모레 인식');
  assert.deepEqual(r1.dates, ['2026-12-26', '2026-12-27', '2026-12-28']);
  const r2 = f.isDateRangeHeader('내일~글피');
  assert.ok(r2, '내일~글피 인식');
  assert.deepEqual(r2.dates, ['2026-12-27', '2026-12-28', '2026-12-29']);
  const r3 = f.isDateRangeHeader('모레~글피');
  assert.ok(r3, '모레~글피 인식');
  assert.deepEqual(r3.dates, ['2026-12-28', '2026-12-29']);
  /* 거꾸로 쓴 범위도 lo/hi 로 바로잡는다 — lo/hi 줄이 빠지면 ReferenceError 가 난다 */
  const r4 = f.isDateRangeHeader('글피~오늘');
  assert.ok(r4, '글피~오늘 인식');
  assert.deepEqual(r4.dates, ['2026-12-26', '2026-12-27', '2026-12-28', '2026-12-29']);
  const r5 = f.isDateRangeHeader('글피 ~ 모레 출고 L1 18 TON');
  assert.ok(r5, '글피 ~ 모레 + 꼬리 인식');
  assert.deepEqual(r5.dates, ['2026-12-28', '2026-12-29']);
  assert.equal(r5.trailing, '출고 L1 18 TON');
  assert.equal(f.isDateRangeHeader('글피~글피'), null, '같은 날짜 범위는 null(일반 날짜 헤더로)');
  /* 한 번에 최대 14일 상한 유지(오늘~글피는 4일) */
  const r6 = f.isDateRangeHeader('오늘~글피');
  assert.equal(r6.dates.length, 4);
});

/* ─────────────── ③ 단위 — parseBatchDateRange 연말 해넘김 ─────────────── */
test('③ 단위 — parseBatchDateRange: 2026-12-26 기준 1/2~1/4 → 2027-01-02~04 · 작년/지난해는 해넘김 안 함', () => {
  const dec = rangeDateFactory('2026-12-26');
  assert.deepEqual(dec('1/2~1/4').dates, ['2027-01-02', '2027-01-03', '2027-01-04'], '12월 1/2~1/4 해넘김');
  assert.deepEqual(dec('1월 2일~4일').dates, ['2027-01-02', '2027-01-03', '2027-01-04'], '12월 1월 2일~4일 해넘김');
  assert.deepEqual(dec('작년 1/2~1/4').dates, ['2026-01-02', '2026-01-03', '2026-01-04'], '작년 1/2~1/4 는 해넘김 안 함');
  assert.deepEqual(dec('지난해 1/2~1/4').dates, ['2026-01-02', '2026-01-03', '2026-01-04'], '지난해 1/2~1/4 는 해넘김 안 함');
  assert.deepEqual(dec('12/29~1/2').dates, ['2026-12-29', '2026-12-30', '2026-12-31', '2027-01-01', '2027-01-02'], '12/29~1/2 해넘김 범위');
  assert.deepEqual(dec('2028-01-02~2028-01-04').dates, ['2028-01-02', '2028-01-03', '2028-01-04'], '명시 연도는 그 해 그대로');
  /* 11월부터 해넘김 · 10월 이하·1월은 해넘김 안 함 */
  assert.deepEqual(rangeDateFactory('2026-11-01')('1/2~1/4').dates, ['2027-01-02', '2027-01-03', '2027-01-04'], '11월 기준 해넘김');
  assert.deepEqual(rangeDateFactory('2026-10-05')('1/2~1/4').dates, ['2026-01-02', '2026-01-03', '2026-01-04'], '10월 기준 해넘김 안 함');
  assert.deepEqual(rangeDateFactory('2027-01-05')('1/2~1/4').dates, ['2027-01-02', '2027-01-03', '2027-01-04'], '1월 기준 같은 해');
  assert.equal(dec('1/4~1/2'), null, '거꾸로 범위는 null');
});

/* ─────────────── ④ 런타임 — 카톡 모바일·iOS·Mac 헤더 제거 (로컬+메인) ─────────────── */
test('④ 런타임 — 카톡 모바일·iOS·Mac 복사 헤더 2형식 제거: localBatchItems · jisuBatchApi.parse', async () => {
  const { w, errors } = await load();
  assert.deepEqual(errors, [], errors.join(' | '));
  const local = L(w), parse = P(w);

  /* 형식 1: 2026. 12. 26. 오전 9:15, 홍길동 : 내용 */
  const lines1 = [
    { line: '2026. 12. 26. 오전 9:15, 홍길동 : 12/27 출고 L1 18 TON', date: '2026-12-27', target: 'outbound:L1', text: /L1 18 TON/ },
    { line: '2026. 12. 26. 오후 2:30, 홍길동 : 입고 PP 10톤', date: KST, target: 'inbound', text: /PP 10 TON/ },
    { line: '2026.12.26 09:15, 홍길동 : 12/27 출고 L1 18 TON', date: '2026-12-27', target: 'outbound:L1', text: /L1 18 TON/ }
  ];
  lines1.forEach(({ line, date, target, text }) => {
    const rl = local(line);
    assert.equal(rl.length, 1, line + ' → ' + JSON.stringify(rl));
    assert.equal(rl[0].target, target, line);
    assert.match(rl[0].text, text);
    assert.ok(!/홍길동|9:15|2:30|2026\./.test(rl[0].text), '헤더가 본문에 남았다: ' + rl[0].text);
    assert.equal(rl[0].date, date, line + ' 날짜');
    const rp = parse(line).flatMap(g => g.items);
    assert.equal(rp.length, 1, '메인: ' + line + ' → ' + JSON.stringify(rp));
    assert.equal(rp[0].target, target);
    assert.match(rp[0].text, text);
    assert.ok(!/홍길동|9:15|2:30/.test(rp[0].text), '메인: 헤더가 본문에 남았다: ' + rp[0].text);
  });

  /* 형식 2: 홍길동, 2026. 12. 26. 오전 9:15 : 내용 */
  const lines2 = [
    { line: '홍길동, 2026. 12. 26. 오전 9:15 : 12/27 출고 L1 18 TON', date: '2026-12-27', target: 'outbound:L1', text: /L1 18 TON/ },
    { line: '홍길동, 2026. 12. 26. 오후 2:30 : 입고 PP 10톤', date: KST, target: 'inbound', text: /PP 10 TON/ },
    { line: '홍길동, 2026.12.26 09:15 : 12/27 출고 L1 18 TON', date: '2026-12-27', target: 'outbound:L1', text: /L1 18 TON/ }
  ];
  lines2.forEach(({ line, date, target, text }) => {
    const rl = local(line);
    assert.equal(rl.length, 1, line + ' → ' + JSON.stringify(rl));
    assert.equal(rl[0].target, target, line);
    assert.match(rl[0].text, text);
    assert.ok(!/홍길동|9:15|2:30|2026\./.test(rl[0].text), '헤더가 본문에 남았다: ' + rl[0].text);
    assert.equal(rl[0].date, date, line + ' 날짜');
    const rp = parse(line).flatMap(g => g.items);
    assert.equal(rp.length, 1, '메인: ' + line + ' → ' + JSON.stringify(rp));
    assert.equal(rp[0].target, target);
    assert.match(rp[0].text, text);
    assert.ok(!/홍길동|9:15|2:30/.test(rp[0].text), '메인: 헤더가 본문에 남았다: ' + rp[0].text);
  });

  /* 기존 PC 헤더([홍길동] [오전 10:23])·이름표(홍길동: …)는 그대로 동작 */
  const pc = local('[홍길동] [오전 10:23] 12/27 출고 L1 18 TON');
  assert.equal(pc.length, 1); assert.equal(pc[0].date, '2026-12-27'); assert.equal(pc[0].target, 'outbound:L1');
  const nm = parse('홍길동: 12/27 출고 L1 18 TON').flatMap(g => g.items);
  assert.equal(nm.length, 1); assert.equal(nm[0].target, 'outbound:L1'); assert.match(nm[0].text, /L1 18 TON/);
  const nmD = parse('홍길동: 12/27 출고 L1 18 TON')[0];
  assert.equal(nmD.date, '2026-12-27');
  assertNoNet(w);
});

/* ─────────────── ⑤ 런타임 — 상대 날짜 범위 글피 (메인 parseBatch 실제 경로) ─────────────── */
test('⑤ 런타임 — jisuBatchApi.parse: 오늘~모레 · 내일~글피 · 모레~글피 · 글피~오늘 전개(ReferenceError 없음)', async () => {
  const { w, errors } = await load();
  assert.deepEqual(errors, [], errors.join(' | '));
  const parse = P(w);
  const datesOf = src => parse(src + '\n입고 PP 10톤').map(g => g.date);

  assert.deepEqual(datesOf('오늘~모레'), [shiftYmd(0), shiftYmd(1), shiftYmd(2)], '오늘~모레');
  assert.deepEqual(datesOf('내일~글피'), [shiftYmd(1), shiftYmd(2), shiftYmd(3)], '내일~글피');
  assert.deepEqual(datesOf('모레~글피'), [shiftYmd(2), shiftYmd(3)], '모레~글피');
  assert.deepEqual(datesOf('글피~오늘'), [shiftYmd(0), shiftYmd(1), shiftYmd(2), shiftYmd(3)], '글피~오늘(lo/hi 역순 보정)');
  assert.deepEqual(datesOf('글피~모레'), [shiftYmd(2), shiftYmd(3)], '글피~모레(lo/hi 역순 보정)');
  assert.deepEqual(datesOf('오늘~글피'), [shiftYmd(0), shiftYmd(1), shiftYmd(2), shiftYmd(3)], '오늘~글피');
  parse('내일~글피\n입고 PP 10톤').forEach(g => {
    assert.equal(g.items.length, 1);
    assert.equal(g.items[0].target, 'inbound');
    assert.match(g.items[0].text, /PP 10 TON/);
  });
  assertNoNet(w);
});

/* ─────────────── ⑥ 런타임 — 카톡 시스템 문구 필터 확장 (로컬 폴백 파서) ─────────────── */
test('⑥ 런타임 — 카톡 시스템 문구: 사진을 보냈습니다 · 홍길동님이 들어왔습니다/나갔습니다/초대했습니다 등 무시', async () => {
  const { w, errors } = await load();
  assert.deepEqual(errors, [], errors.join(' | '));
  const local = L(w);
  const sysLines = [
    '사진을 보냈습니다', '사진 보냈습니다', '동영상을 보냈습니다', '동영상 보냈습니다',
    '이모티콘을 보냈습니다', '음성메시지를 보냈습니다', '파일을 보냈습니다', '파일 보냈습니다',
    '홍길동님이 들어왔습니다', '홍길동님이 나갔습니다', '홍길동님이 초대했습니다',
    '김철수님이 들어왔습니다.', '영희님이 초대했습니다.'
  ];
  const src = '[출고]\nL1 18 TON\n' + sysLines.join('\n');
  const rl = local(src);
  assert.equal(rl.length, 1, '시스템 문구가 항목으로 등록됐다: ' + JSON.stringify(rl));
  assert.equal(rl[0].target, 'outbound:L1');
  assert.equal(rl[0].text, 'L1 18 TON');

  /* 섹션 헤더 문맥이 있어도 시스템 문구는 등록되지 않는다 */
  const rSec = local('[포장]\n홍길동님이 들어왔습니다\n포장 2동 10 LOT');
  assert.equal(rSec.length, 1, JSON.stringify(rSec));
  assert.match(rSec[0].text, /10 LOT/);

  /* 단어 일부만 겹치는 실제 작업 줄은 그대로 남는다 */
  const rKeep = local('입고 사진 PP 10톤');
  assert.equal(rKeep.length, 1, JSON.stringify(rKeep));
  assert.equal(rKeep[0].target, 'inbound');
  assert.match(rKeep[0].text, /입고 사진 PP 10 TON/);
  const rKeep2 = local('동영상 검수 입고 PP 5톤');
  assert.equal(rKeep2.length, 1, JSON.stringify(rKeep2));
  assertNoNet(w);
});

/* ─────────────── ⑦ 런타임 — 연말 해넘김 (localBatchItems 실제 경로) ─────────────── */
test('⑦ 런타임 — localBatchItems: 1/2~1/4 → 다음 해 2027-01-02~04 · 작년 1/2~1/4 는 해넘김 안 함', async () => {
  const { w, errors } = await load();
  assert.deepEqual(errors, [], errors.join(' | '));
  const local = L(w);
  const nextYear = MM >= 11 ? YR + 1 : YR;
  const r1 = local('1/2~1/4\n입고 PP 10톤');
  assert.deepEqual(r1.map(x => x.date), [nextYear + '-01-02', nextYear + '-01-03', nextYear + '-01-04'], '1/2~1/4: ' + JSON.stringify(r1));
  r1.forEach(x => { assert.equal(x.target, 'inbound'); assert.match(x.text, /입고 PP 10 TON/); });
  const r2 = local('1월 2일~4일\n입고 PP 10톤');
  assert.deepEqual(r2.map(x => x.date), [nextYear + '-01-02', nextYear + '-01-03', nextYear + '-01-04'], '1월 2일~4일: ' + JSON.stringify(r2));
  const r3 = local('작년 1/2~1/4\n입고 PP 10톤');
  assert.deepEqual(r3.map(x => x.date), [YR + '-01-02', YR + '-01-03', YR + '-01-04'], '작년 1/2~1/4: ' + JSON.stringify(r3));
  const parse = P(w);
  const pr = parse('1/2~1/4\n입고 PP 10톤').map(g => g.date);
  assert.deepEqual(pr, [nextYear + '-01-02', nextYear + '-01-03', nextYear + '-01-04'], '메인 1/2~1/4: ' + JSON.stringify(pr));
  assertNoNet(w);
});

/* ─────────────── ⑧ 런타임 — strippedDate 보강 (26.12.27 · 차주 월요일) ─────────────── */
test('⑧ 런타임 — strippedDate 보강: 26.12.27 · 차주 월요일 날짜 제거 후 본문만 남는다(local+메인)', async () => {
  const { w, errors } = await load();
  assert.deepEqual(errors, [], errors.join(' | '));
  const local = L(w), parse = P(w);

  const l1 = local('26.12.27 입고 PP 10톤');
  assert.equal(l1.length, 1, JSON.stringify(l1));
  assert.equal(l1[0].date, '2026-12-27', '26.12.27 날짜: ' + l1[0].date);
  assert.equal(l1[0].target, 'inbound');
  assert.equal(l1[0].text, '입고 PP 10 TON', '26.12.27 날짜가 본문에 남았다: ' + l1[0].text);

  const l2 = local('차주 월요일 입고 PP 10톤');
  assert.equal(l2.length, 1, JSON.stringify(l2));
  assert.equal(l2[0].date, nextWeek('월'), '차주 월요일 날짜: ' + l2[0].date + ' (기대 ' + nextWeek('월') + ')');
  assert.equal(l2[0].text, '입고 PP 10 TON', '차주 월요일 접두사가 본문에 남았다: ' + l2[0].text);

  const l3 = local('다다음주 수요일 출고 L1 18 TON');
  assert.equal(l3.length, 1, JSON.stringify(l3));
  assert.equal(l3[0].date, nextWeek('수', 1), '다다음주 수요일 날짜: ' + l3[0].date);
  assert.ok(!/다다음주|수요일/.test(l3[0].text), l3[0].text);

  /* 날짜 머리글뿐인 줄(‘(월요일)’ · ‘차주 화요일’)은 strippedDate 보강으로 작업 카드가 되지 않는다 */
  assert.deepEqual(local('(월요일)'), [], '(월요일) 만 있는 줄이 카드가 됐다');
  assert.deepEqual(local('차주 화요일'), [], '차주 화요일 만 있는 줄이 카드가 됐다');
  const l4 = local('금주 목요일 입고 PP 10톤');
  assert.equal(l4.length, 1, JSON.stringify(l4));
  const todayOff = curDow === 0 ? 6 : curDow - 1;
  assert.equal(l4[0].date, shiftYmd(off(DOW['목']) - todayOff), '금주 목요일 날짜: ' + l4[0].date);
  assert.equal(l4[0].text, '입고 PP 10 TON', '금주 목요일 접두사가 본문에 남았다: ' + l4[0].text);

  const p1 = parse('26.12.27 입고 PP 10톤');
  assert.equal(p1.length, 1);
  assert.equal(p1[0].date, '2026-12-27');
  assert.equal(p1[0].items[0].text, 'PP 10 TON', '메인: 26.12.27 날짜가 본문에 남았다: ' + p1[0].items[0].text);

  const p2 = parse('차주 월요일 입고 PP 10톤');
  assert.equal(p2.length, 1);
  assert.equal(p2[0].date, nextWeek('월'));
  assert.equal(p2[0].items[0].text, 'PP 10 TON', '메인: 차주 월요일이 본문에 남았다: ' + p2[0].items[0].text);
  assertNoNet(w);
});

/* ─────────────── ⑨ 런타임 — 파렛트 288 EA = 1대 환산 보강 ─────────────── */
test('⑨ 런타임 — 파렛트 환산: 143 EA 유지 · 144 EA → 0.5대 · 파레트 288 EA → 1대 · 팔레트 432 EA → 1.5대', async () => {
  const { w, errors } = await load();
  assert.deepEqual(errors, [], errors.join(' | '));
  const local = L(w), parse = P(w);

  const l143 = local('입고 파렛트 143 EA');
  assert.equal(l143.length, 1); assert.equal(l143[0].text, '입고 파렛트 143 EA', '143 EA 는 EA 유지: ' + l143[0].text);
  const l100 = local('입고 파렛트 100 EA');
  assert.equal(l100[0].text, '입고 파렛트 100 EA', '100 EA 는 EA 유지: ' + l100[0].text);
  const l144 = local('입고 파렛트 144 EA');
  assert.equal(l144.length, 1); assert.equal(l144[0].text, '입고 파렛트 0.5대', '144 EA → 0.5대: ' + l144[0].text);
  const lPare = local('입고 파레트 288 EA');
  assert.equal(lPare.length, 1); assert.equal(lPare[0].text, '입고 파레트 1대', '파레트 288 EA → 1대: ' + lPare[0].text);
  const lPal = local('입고 팔레트 432 EA');
  assert.equal(lPal.length, 1); assert.equal(lPal[0].text, '입고 팔레트 1.5대', '팔레트 432 EA → 1.5대: ' + lPal[0].text);
  const lComma = local('입고 파렛트 1,152 EA');
  assert.equal(lComma.length, 1); assert.equal(lComma[0].text, '입고 파렛트 4대', '1,152 EA → 4대: ' + lComma[0].text);

  const p143 = parse('입고 파렛트 143 EA');
  assert.equal(p143[0].items[0].text, '파렛트 143 EA', '메인: 143 EA 유지: ' + p143[0].items[0].text);
  const p144 = parse('입고 파렛트 144 EA');
  assert.equal(p144[0].items[0].text, '파렛트 0.5대', '메인: 144 EA → 0.5대: ' + p144[0].items[0].text);
  const pPare = parse('입고 파레트 288 EA');
  assert.equal(pPare[0].items[0].text, '파렛트 1대', '메인: 파레트 288 EA → 1대: ' + pPare[0].items[0].text);
  assertNoNet(w);
});
