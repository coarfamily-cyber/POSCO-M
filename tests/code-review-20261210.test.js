// 실행: NODE_PATH=<jsdom 설치 경로> node --test tests/code-review-20261210.test.js
// 2026-12-10 정적 코드 리뷰(`code-review-2026-12-10`)에서 확인된 7건 + 사용자 확정 정책 2건 회귀 테스트.
//   C-1 피치 3-way 병합 — savedAt 한글 날짜 문자열/ savedAtMs 비교로 나중 저장이 남는다
//   H-1 BAG 수 = 중량이 있는 행 수 (Bag No. 합산 금지) — 비서실장·엑셀·화면 같은 정의
//   H-2 주간·월간 실적/이력 = 입력 후 저장된(중량>0) 행 (완료 여부와 무관) — 사용자 확정 기준
//   H-5 빈 피치로 작업완료 금지
//   M-1 피치 분쇄량 소수점 3자리 입력 · 합계 부동소수점 정리
//   M-4 작업자 세션 조기 삭제 방지 (원격 목록 도착 전 · 빈 응답 1회)
//   M-7 비서실장 답변 텍스트 추출 — innerHTML 파싱/DOM 실행 없이
//   L-1 단위가 붙은 숫자("12,5 TON") 파싱
// 가짜 Firebase + 가짜 IndexedDB + 가짜 fetch: 운영 DB·Web Push·Gemini 로 나가지 않는다.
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
const shift = n => new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Seoul', year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date(Date.parse(KST + 'T00:00:00Z') + n * 86400000));
const Y1 = shift(-1);

const opened = [];
if (typeof test.after === 'function') test.after(async () => {
  opened.forEach(p => { try { p.w.__jisuClosed = true; } catch (_) { } quietWindow.stop(p.w); });
  await sleep(150); quietWindow.closeAll(); await sleep(200);
});

/* JISU 폴더 스크립트(qr-gen.js·login-gate.js)만 디스크에서 읽고, 바깥 CDN 은 빈 응답으로 막는다 */
class LocalLoader extends ResourceLoader {
  fetch(url) {
    try {
      const m = /\/POSCO-M\/JISU\/([\w.\-]+\.js)(?:\?.*)?$/.exec(String(url));
      if (m) return Promise.resolve(fs.readFileSync(path.join(ROOT, 'JISU', m[1])));
    } catch (_) { }
    return Promise.resolve(Buffer.from(''));
  }
}

async function load(seedExtra, opt) {
  opt = opt || {};
  const errors = [];
  const vc = new VirtualConsole();
  const envOnly = m => /Not implemented: (HTMLCanvasElement\.prototype\.getContext|window\.scrollTo|navigation)/.test(m);
  vc.on('jsdomError', e => { const m = String(e.message || e); if (!envOnly(m)) errors.push('jsdom: ' + m.slice(0, 200)); });
  vc.on('error', (...a) => { const m = a.map(String).join(' '); if (!envOnly(m)) errors.push('error: ' + m.slice(0, 200)); });
  const fake = makeFakeFirebase();
  if (opt.server) Object.keys(opt.server).forEach(p => fake.setServer(p, opt.server[p]));
  const seed = Object.assign({}, seedExtra || {});
  const dom = new JSDOM(html, {
    url: opt.url || 'https://jisu.test/POSCO-M/JISU/index.html',
    runScripts: 'dangerously', pretendToBeVisual: true, virtualConsole: vc,
    resources: new LocalLoader(),
    beforeParse(w) {
      quietWindow.install(w);
      w.firebase = fake.firebase;
      w.indexedDB = fidb.indexedDB;
      ['IDBKeyRange', 'IDBObjectStore', 'IDBIndex', 'IDBCursor', 'IDBCursorWithValue', 'IDBDatabase', 'IDBTransaction', 'IDBRequest', 'IDBOpenDBRequest', 'IDBFactory', 'IDBVersionChangeEvent'].forEach(n => { if (fidb[n]) w[n] = fidb[n]; });
      w.alert = () => { }; w.confirm = () => true;
      w.matchMedia = w.matchMedia || (() => ({ matches: false, addListener() { }, removeListener() { }, addEventListener() { }, removeEventListener() { } }));
      w.ResizeObserver = w.ResizeObserver || class { observe() { } unobserve() { } disconnect() { } };
      w.IntersectionObserver = w.IntersectionObserver || class { observe() { } unobserve() { } disconnect() { } };
      w.scrollTo = () => { };
      w.fetch = () => Promise.resolve({ ok: true, status: 200, json: () => Promise.resolve({}), text: () => Promise.resolve('') });
      w.JISU_SCHEDULE_APPLY_TIME = { hour: 23, minute: 59 };
      /* opt.fixedNow — 날짜에 기대는 검사(주간 범위 등)를 월요일에도 같게 돌리기 위한 고정 시계 (2026-12-14) */
      if (opt.fixedNow) {
        const RealDate = w.Date, ms = opt.fixedNow;
        function D(...a) { return a.length ? new RealDate(...a) : new RealDate(ms); }
        D.now = () => ms; D.parse = RealDate.parse; D.UTC = RealDate.UTC; D.prototype = RealDate.prototype;
        w.Date = D;
      }
      if (!opt.noDevLogin) w.localStorage.setItem('jisu-admin-session-v1', JSON.stringify({ role: 'dev', id: '7777', sid: 'test-dev', device: 'desktop', at: Date.now() }));
      Object.entries(seed).forEach(([k, v]) => w.localStorage.setItem(k, typeof v === 'string' ? v : JSON.stringify(v)));
    }
  });
  const p = { w: dom.window, dom, errors };
  opened.push(p);
  await sleep(opt.wait || 1600);
  return p;
}

const plain = v => JSON.parse(JSON.stringify(v));
const json = s => { try { return JSON.parse(s); } catch (_) { return null; } };

/* 헤드리스 검사에서 함수 본문을 그대로 떠서 페이지 안에서 평가한다(노출되지 않은 내부 함수 검사용) */
function extractFn(src, head) {
  const i = src.indexOf(head);
  if (i < 0) return null;
  let depth = 0, started = false;
  for (let k = i; k < src.length; k++) {
    const c = src[k];
    if (c === '{') { depth++; started = true; }
    else if (c === '}') { depth--; if (started && depth === 0) return src.slice(i, k + 1); }
  }
  return null;
}

/* ───────────────── C-1: 피치 3-way 병합 ───────────────── */
test('C-1 피치 병합 — 한글 savedAt 도 비교해 나중에 저장한 쪽이 남는다', async () => {
  const p = await load(); const w = p.w;
  try {
    assert.equal(typeof w.jisuMerge.pitch, 'function');
    const base = { d: { grind1: '1', workState: 'idle', savedAt: '2026. 12. 10. 오전 9:00:00' } };
    const mine = { d: { grind1: '2', workState: 'idle', savedAt: '2026. 12. 10. 오후 2:30:00' } };
    const theirs = { d: { grind1: '3', workState: 'idle', savedAt: '2026. 12. 10. 오전 11:10:00' } };
    const out = json(w.jisuMerge.pitch(JSON.stringify(base), JSON.stringify(mine), JSON.stringify(theirs)));
    assert.equal(out.d.grind1, '2', '나중에 저장한 내 편집이 사라졌다: ' + JSON.stringify(out.d));

    /* 서버 쪽이 더 나중이면 서버 값 */
    const out2 = json(w.jisuMerge.pitch(JSON.stringify(base), JSON.stringify(theirs), JSON.stringify(mine)));
    assert.equal(out2.d.grind1, '2', '더 나중인 서버 값을 버렸다: ' + JSON.stringify(out2.d));

    /* savedAtMs(숫자)가 있으면 문자열보다 우선 */
    const mineMs = { d: { grind1: '9', workState: 'idle', savedAtMs: Date.parse('2026-12-10T20:00:00+09:00'), savedAt: '2026. 12. 10. 오전 9:00:00' } };
    const theirsMs = { d: { grind1: '7', workState: 'idle', savedAt: '2026. 12. 10. 오후 6:00:00' } };
    const out3 = json(w.jisuMerge.pitch(JSON.stringify(base), JSON.stringify(mineMs), JSON.stringify(theirsMs)));
    assert.equal(out3.d.grind1, '9', 'savedAtMs 를 무시했다: ' + JSON.stringify(out3.d));

    /* 시각을 읽을 수 없어 같으면(둘 다 0) 내 편집을 남긴다 */
    const a = { d: { grind1: '5', workState: 'idle', savedAt: '언제인지 모름' } };
    const b = { d: { grind1: '6', workState: 'idle', savedAt: '알 수 없음' } };
    const out4 = json(w.jisuMerge.pitch('{}', JSON.stringify(a), JSON.stringify(b)));
    assert.equal(out4.d.grind1, '5', '비교 불가일 때 서버 값이 이겨 로컬 편집이 사라졌다');

    /* 숫자 savedAt(옛 테스트 경로)도 그대로 */
    const out5 = json(w.jisuMerge.pitch(JSON.stringify({ d: { grind1: '1', workState: 'idle', savedAt: 10 } }),
      JSON.stringify({ d: { grind1: '2', workState: 'idle', savedAt: 20 } }),
      JSON.stringify({ d: { grind1: '3', workState: 'idle', savedAt: 15 } })));
    assert.equal(out5.d.grind1, '2');
    assert.deepEqual(p.errors, [], p.errors.join(' | '));
  } finally { quietWindow.stop(w); }
});

test('C-1 저장할 때 savedAtMs(숫자)를 함께 남긴다', async () => {
  const p = await load(); const w = p.w;
  try {
    const before = Date.now();
    const btn = w.document.getElementById('pitchSaveBtn');
    assert.ok(btn, '피치 임시저장 버튼이 없다');
    const inp = w.document.querySelector('[data-pitch-field="grind2"]');
    assert.ok(inp, '피치 분쇄량 입력칸이 없다');
    inp.value = '4';
    inp.dispatchEvent(new w.Event('input', { bubbles: true }));
    await sleep(60);
    btn.click();
    await sleep(120);
    const rec = (json(w.localStorage.getItem('jisu-pitch-records-v1')) || {})[KST] || {};
    assert.ok(Number(rec.savedAtMs) >= before, 'savedAtMs 가 저장되지 않았다: ' + JSON.stringify(rec));
  } finally { quietWindow.stop(w); }
});

/* ───────────────── H-1: BAG = 중량이 있는 행 수 ───────────────── */
test('H-1 비서실장·화면 BAG — Bag No. 를 더하지 않고 중량이 있는 행 수를 센다', async () => {
  const seed = {
    'jisu-inbound-records-v1': {
      [KST]: {
        day: KST, workState: 'work', by: '김민서',
        rows: [
          { rid: 'a', lot: 'HH', bag: '12', kg: '2000', worker: '김민서' },
          { rid: 'b', lot: 'HH', bag: '15', kg: '1500', worker: '김민서' },
          { rid: 'c', lot: 'SH', bag: '문자', kg: '', worker: '김민서' }   /* 중량 없는 빈 행 */
        ],
        archivedRows: []
      }
    }
  };
  const p = await load(seed); const w = p.w;
  try {
    const snap = plain(w.buildChiefContextSnapshot(KST));
    assert.equal(snap.inbound.rows, 2, '중량 있는 행 수: ' + JSON.stringify(snap.inbound));
    assert.equal(snap.inbound.bags, 2, 'BAG 은 Bag No. 합(27)이 아니라 행 수여야 한다: ' + snap.inbound.bags);
    assert.equal(snap.inbound.tons, 3.5, 'tons=' + snap.inbound.tons);
    const lot = (snap.inbound.lots || []).find(g => g.code === 'HH');
    assert.ok(lot, 'HH 묶음이 없다: ' + JSON.stringify(snap.inbound.lots));
    assert.equal(lot.bags, 2, 'lot bags=' + lot.bags);

    /* 화면 합계도 같은 정의 — 중량 > 0 인 행만 센다 */
    assert.ok(/const kgVal = kgNum\(r\.kg\);\s*if \(kgVal > 0\) \{ totalKg \+= kgVal; count\+\+; \}/.test(html), '화면 BAG 합계 정의가 바뀌었다');

    /* 엑셀 합계도 같은 정의(중량 0 행은 BAG 으로 세지 않는다) — 원문 규칙 확인 */
    assert.ok(/const bagRows = rows\.filter\(r => \(window\.jisuParseNum\(r && r\.kg\) \|\| 0\) > 0\)\.length/.test(html), '엑셀 합계 BAG 정의가 바뀌지 않았다');
    assert.deepEqual(p.errors, [], p.errors.join(' | '));
  } finally { quietWindow.stop(w); }
});

/* ───────────────── H-2: 입력 후 저장된 행이 실적에 잡힌다 ───────────────── */
test('H-2 주간·월간 실적·이력 — 완료(done)가 아니어도 저장된 중량이 집계된다', async () => {
  /* 2026-12-14 — 날짜 픽스처 고정: 주간 범위는 월~일이라 월요일에 돌리면 '어제'(일요일)가 지난주로 빠져
     inT 가 4 만 나왔다. 시계를 수요일(2026-12-09 12:00 KST)로 고정해 실행 요일과 무관하게 같은 조건을 만든다. */
  const PIN = '2026-12-09', PIN_Y1 = '2026-12-08', PIN_MS = Date.UTC(2026, 11, 9, 3, 0, 0);
  const seed = {
    'jisu-inbound-records-v1': {
      [PIN_Y1]: { day: PIN_Y1, workState: 'work', by: '김민서', rows: [{ rid: 'y1', lot: 'L1', bag: '1', kg: '2000' }, { rid: 'y2', lot: 'L1', bag: '2', kg: '1500' }], archivedRows: [] },
      [PIN]: { day: PIN, workState: 'work', by: '김민서', rows: [{ rid: 't1', lot: 'HH', bag: '3', kg: '4000' }], archivedRows: [] }
    },
    'jisu-user': '김민서'
  };
  const p = await load(seed, { fixedNow: PIN_MS }); const w = p.w;
  try {
    /* history() — 어제 작업중 기록이 과거 실적에 잡힌다 */
    const snap = plain(w.buildChiefContextSnapshot(PIN));
    assert.ok(snap.history && snap.history.last30, 'history 집계가 없다');
    /* 어제 3.5 TON + 오늘 4 TON — 둘 다 작업중(work) 상태였는데도 실적에 잡힌다(예전에는 0) */
    assert.equal(snap.history.last30.inboundTons, 7.5, '작업중 기록이 실적에 없다: ' + JSON.stringify(snap.history.last30));
    assert.equal(snap.history.last30.inboundDays, 2, '일수=' + snap.history.last30.inboundDays);

    /* inboundLog()/volumeBetween() — 오늘 작업중 기록도 주간 물량에 잡힌다 */
    w.document.getElementById('perfBtn').click();
    await sleep(500);
    const dbg = w.jisuPerfDebug();
    assert.ok(dbg, 'jisuPerfDebug 가 없다');
    /* 어제 3.5 + 오늘 4 = 7.5 TON — 둘 다 작업중(work)이었지만 주간 입고 물량에 잡힌다(예전에는 0) */
    assert.equal(dbg.inT, 7.5, '작업중 입고가 주간 물량에 없다: inT=' + dbg.inT);

    /* dataFor() — 세 곳 모두 완료(done) 조건을 쓰지 않는다(원문 규칙) */
    assert.ok(!/r\.workState\s*===\s*'done'\s*:\s*r\.rows\s*:\s*\[\]/.test(html), 'done 조건이 남아 있다(주간·월간 dataFor/inboundLog/history)');
    assert.ok(!/r\.workState === 'done' \? r\.rows : \[\]/.test(html), 'done 조건이 남아 있다');
    assert.deepEqual(p.errors, [], p.errors.join(' | '));
  } finally { quietWindow.stop(w); }
});

/* ───────────────── H-5: 빈 피치 작업완료 금지 ───────────────── */
test('H-5 빈 피치에서는 작업완료 버튼이 잠기고, 강제 클릭도 막힌다', async () => {
  const p = await load(); const w = p.w;
  try {
    const done = w.document.getElementById('pitchCompleteBtn');
    const g1 = w.document.querySelector('[data-pitch-field="grind1"]');
    assert.ok(done && g1, '피치 버튼·입력칸이 없다');
    await sleep(100);
    assert.equal(done.disabled, true, '빈 피치인데 작업완료 버튼이 열려 있다');

    g1.value = '5';
    g1.dispatchEvent(new w.Event('input', { bubbles: true }));
    await sleep(60);
    assert.equal(done.disabled, false, '내용이 있는데 작업완료 버튼이 잠겨 있다');

    g1.value = '';
    g1.dispatchEvent(new w.Event('input', { bubbles: true }));
    await sleep(60);
    assert.equal(done.disabled, true, '내용을 지웠는데 버튼이 열려 있다');

    /* 버튼이 잠겨 있어도 스크립트·키보드 경로로 들어올 수 있으므로 action() 안에서도 막는다 */
    done.disabled = false;
    done.click();
    await sleep(200);
    const rec = (json(w.localStorage.getItem('jisu-pitch-records-v1')) || {})[KST] || {};
    assert.notEqual(rec.workState, 'done', '빈 피치가 작업완료로 저장됐다: ' + JSON.stringify(rec));
    assert.ok(!rec.completedAt, 'completedAt 이 남았다: ' + JSON.stringify(rec));
    assert.deepEqual(p.errors, [], p.errors.join(' | '));
  } finally { quietWindow.stop(w); }
});

/* ───────────────── M-1: 분쇄량 소수점 3자리 ───────────────── */
test('M-1 피치 분쇄량 — 소수점 3자리까지 받고, 4자리·두 번째 점은 잘라낸다', async () => {
  const p = await load(); const w = p.w;
  try {
    const g1 = w.document.querySelector('[data-pitch-field="grind1"]');
    assert.ok(g1, '분쇄량 입력칸이 없다');
    const type = v => { g1.value = v; g1.dispatchEvent(new w.Event('input', { bubbles: true })); return g1.value; };
    assert.equal(type('12.5'), '12.5', '소수점이 지워졌다(10배 오류)');
    assert.equal(type('12.345'), '12.345');
    assert.equal(type('12.3456'), '12.345', '소수 넷째 자리가 남았다');
    assert.equal(type('1.2.3'), '1.23', '소수점이 두 개 남았다');
    assert.equal(type('abc7.25'), '7.25', '글자가 남았다');
    /* 입력 UX 표기 */
    assert.equal(g1.getAttribute('inputmode'), 'decimal');
    assert.match(g1.getAttribute('pattern') || '', /\[0-9\]\*\(\[\.\]\[0-9\]\{0,3\}\)\?/);
    /* 합계 부동소수점 정리 */
    assert.equal(w.jisuPitchBag({ grind1: '12.345', grind2: '3.005' }), 15.35);
    assert.equal(w.jisuPitchBag({ grind1: '0.1', grind2: '0.2' }), 0.3);
    assert.deepEqual(p.errors, [], p.errors.join(' | '));
  } finally { quietWindow.stop(w); }
});

/* ───────────────── L-1: 단위 붙은 숫자 파싱 ───────────────── */
test('L-1 jisuParseNum — 단위·글자가 붙어도 NaN 이 되지 않는다', async () => {
  const p = await load(); const w = p.w;
  try {
    const n = v => w.jisuParseNum(v);
    assert.equal(n('12,5 TON'), 12.5);
    assert.equal(n('18,000 KG'), 18000);
    assert.equal(n('1,200'), 1200);
    assert.equal(n('3대'), 3);
    assert.equal(n(' 2.5ton '), 2.5);
    assert.equal(n('분쇄 45 BAG'), 45);
    assert.ok(Number.isNaN(n('')));
    assert.ok(Number.isNaN(n('abc')));
    /* 천 단위 쉼표와 유럽식 소수 구분은 그대로 */
    assert.equal(n('12,5'), 12.5);
    assert.equal(n('1,200,000'), 1200000);
    assert.deepEqual(p.errors, [], p.errors.join(' | '));
  } finally { quietWindow.stop(w); }
});

/* ───────────────── M-7: 비서실장 답변 텍스트 추출 ───────────────── */
test('M-7 plainChiefReply — innerHTML 로 풀지 않고 태그만 떼어 낸다', async () => {
  const p = await load(); const w = p.w;
  try {
    assert.ok(!/holder\.innerHTML\s*=\s*htmlText/.test(html), '아직 innerHTML 로 파싱한다');
    const src = extractFn(html, 'function plainChiefReply(htmlText)');
    assert.ok(src, 'plainChiefReply 본문을 찾지 못했다');
    assert.ok(!/innerHTML/.test(src), '본문에 innerHTML 이 남아 있다');
    const fn = w.eval('(' + src + ')');
    const out = fn('<b>출고</b> 20 TON<br><img src="x" onerror="window.__jisuXss=1"> 안녕&nbsp;하세요');
    assert.ok(!/[<>]/.test(out), '태그가 남았다: ' + out);
    assert.ok(/출고/.test(out) && /20 TON/.test(out) && /안녕 하세요/.test(out), '글자가 사라졌다: ' + out);
    await sleep(50);
    assert.equal(w.__jisuXss, undefined, 'onerror 가 실행됐다');
    assert.equal(fn(''), '');
    assert.equal(fn(null), '');
    assert.deepEqual(p.errors, [], p.errors.join(' | '));
  } finally { quietWindow.stop(w); }
});

/* ───────────────── M-4: 작업자 세션 조기 삭제 방지 ───────────────── */
test('M-4 승인된 작업자 세션 — 원격 목록이 오기 전/빈 응답 1회에는 지우지 않는다', async () => {
  const worker = { key: 'u_kim', name: '김민서', zone: 'pitch', at: Date.now() };
  /* (a) 로컬 사용자 캐시가 비어 있고 원격 응답 전(승인된 사용자는 서버에만 있음) — 세션 유지 */
  const approvedOnServer = { 'jisu/auth_users': { u_kim: { key: 'u_kim', name: '김민서', zone: 'pitch', status: 'approved' } } };
  const a = await load({ 'jisu-worker-session-v1': worker }, { url: 'https://jisu.test/POSCO-M/JISU/index.html?zone=pitch', noDevLogin: true, server: approvedOnServer, wait: 900 });
  try {
    assert.ok(a.w.JISU_LOGIN, 'login-gate.js 가 로드되지 않았다');
    assert.ok(a.w.JISU_LOGIN.workerSession(), '원격 목록 도착 전에 작업자 세션이 지워졌다');
  } finally { quietWindow.stop(a.w); }

  /* (b) 로컬 캐시에 승인된 사용자가 있는데 원격이 빈 응답 1회 — 세션 유지 */
  const b = await load({
    'jisu-worker-session-v1': worker,
    'jisu-auth-users-v1': { u_kim: { key: 'u_kim', name: '김민서', zone: 'pitch', status: 'approved' } }
  }, { url: 'https://jisu.test/POSCO-M/JISU/index.html?zone=pitch', noDevLogin: true, wait: 900 });
  try {
    assert.ok(b.w.JISU_LOGIN.workerSession(), '빈 원격 응답 한 번에 세션이 지워졌다');
  } finally { quietWindow.stop(b.w); }

  /* (c) 원격 목록이 실제로 도착해 삭제된 사용자면 그때는 로그아웃한다(관리자 삭제는 따라간다) */
  const server = { 'jisu/auth_users': { u_kim: { key: 'u_kim', name: '김민서', zone: 'pitch', status: 'deleted' } } };
  const c = await load({
    'jisu-worker-session-v1': worker,
    'jisu-auth-users-v1': { u_kim: { key: 'u_kim', name: '김민서', zone: 'pitch', status: 'approved' } }
  }, { url: 'https://jisu.test/POSCO-M/JISU/index.html?zone=pitch', noDevLogin: true, server, wait: 1200 });
  try {
    assert.equal(c.w.JISU_LOGIN.workerSession(), null, '원격에서 삭제된 작업자의 세션이 남아 있다');
  } finally { quietWindow.stop(c.w); }
});
