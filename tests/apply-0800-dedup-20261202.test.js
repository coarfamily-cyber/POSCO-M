// 실행: NODE_PATH=<jsdom 설치 경로> node --test tests/apply-0800-dedup-20261202.test.js
//        (개별 실행: NODE_PATH=<jsdom 설치 경로> node tests/apply-0800-dedup-20261202.test.js JISU/index.html)
// 2026-12-02 수뽕 님 지시 "[#34940] 08시 알림중복도 해결해줘":
//   08:00 달력 예약 자동 반영(apply())이 **브라우저 탭마다·열려 있는 기기마다** Web Push 와 ntfy.sh 를
//   또 쏘아, 서버(08:00 예약 반영 스크립트·GitHub Actions)가 보내는 요약 1건과 겹쳐 같은 알림이 여러 번 울렸다.
//   → 브라우저의 자동 반영(첫 로드·30초 주기·화면 복귀)은 데이터 반영·화면 갱신만 하고 알림을 보내지 않는다.
//     알림은 사용자가 직접 등록한 경로(opts.notify===true = window.jisuApplySchedules)에서만 나간다.
// 회귀 테스트 — jsdom + 가짜 Firebase + 가짜 IndexedDB. 네트워크·운영 DB·푸시 서버로 나가지 않는다.
const fs = require('fs');
const path = require('path');
const assert = require('assert/strict');
const { test } = require('node:test');
const { JSDOM, VirtualConsole } = require('jsdom');
require('./integration/late-noise');
const quietWindow = require('./integration/quiet-window');   /* 닫힌 jsdom 창의 잔여 비동기 오류만 걸러 낸다 */
const { makeFakeFirebase } = require('./integration/fakefb');

const FILE = process.argv[2] && !process.argv[2].endsWith('.test.js') ? process.argv[2] : path.join(__dirname, '..', 'JISU', 'index.html');
const html = fs.readFileSync(FILE, 'utf8');
const KEY = 'jisu-commands-v1';
const SKEY = 'jisu-schedule-v1';
const sleep = ms => new Promise(r => setTimeout(r, ms));

const H = 3600 * 1000;
const kstParts = ms => Object.fromEntries(new Intl.DateTimeFormat('en-CA', {
  timeZone: 'Asia/Seoul', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hourCycle: 'h23'
}).formatToParts(new Date(ms)).map(p => [p.type, p.value]));
const today = kstParts(Date.now()).year + '-' + kstParts(Date.now()).month + '-' + kstParts(Date.now()).day;
const stampOf = d => { const p = String(d).split('-'); return (+p[1]) + '. ' + (+p[2]) + '. 08:00'; };
/* 오늘 08:00:05 KST — 08시 자동 반영 순간을 고정한다 (테스트를 돌리는 시각과 무관하게 같은 조건) */
const at0800 = (() => {
  const p = kstParts(Date.now());
  return Date.UTC(+p.year, +p.month - 1, +p.day, 8, 0, 5) - 9 * H;
})();

/* 푸시·ntfy 로 나가는 요청만 골라 센다 (날씨·DB 등 다른 요청은 무시) */
const isAlertUrl = u => /ntfy\.sh/.test(String(u)) || /\/api\/push/.test(String(u));

function fixedDate(w, ms) {
  const RealDate = w.Date;
  function D(...a) { return a.length ? new RealDate(...a) : new RealDate(ms); }
  D.now = () => ms;
  D.parse = RealDate.parse;
  D.UTC = RealDate.UTC;
  D.prototype = RealDate.prototype;
  w.Date = D;
}

const opened = [];
function softClose(w) {
  try { (w.__jisuTimers || new Set()).forEach(id => { try { w.clearTimeout(id); w.clearInterval(id); } catch (_) { } }); } catch (_) { }
}
async function loadPage(seed, opts) {
  opts = opts || {};
  const errors = [];
  const vc = new VirtualConsole();
  const envOnly = m => /Not implemented: HTMLCanvasElement\.prototype\.getContext/.test(m);
  vc.on('jsdomError', e => { const m = String(e.message || e); if (!envOnly(m)) errors.push('jsdom: ' + m.slice(0, 200)); });
  vc.on('error', (...a) => errors.push('error: ' + a.map(String).join(' ').slice(0, 200)));
  const fidb = require('fake-indexeddb');
  const fake = makeFakeFirebase();
  const alerts = [];           /* 푸시·ntfy 로 나간 요청 */
  const dom = new JSDOM(html, {
    url: 'https://jisu.test/POSCO-M/JISU/index.html',
    runScripts: 'dangerously', pretendToBeVisual: true, virtualConsole: vc,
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
      w.requestAnimationFrame = () => 0; w.cancelAnimationFrame = () => { };
      w.__jisuAlerts = alerts;
      w.fetch = (u, o) => {
        const url = typeof u === 'string' ? u : (u && u.url) || '';
        if (isAlertUrl(url)) alerts.push({ url, body: (o && o.body) || '' });
        return Promise.resolve({ ok: true, status: 200, json: () => Promise.resolve({}), text: () => Promise.resolve('') });
      };
      if (opts.fix0800) fixedDate(w, at0800);
      Object.entries(seed || {}).forEach(([k, v]) => w.localStorage.setItem(k, typeof v === 'string' ? v : JSON.stringify(v)));
    }
  });
  opened.push(dom.window);
  await sleep(1500);
  return { w: dom.window, dom, errors, fake, alerts };
}
const cards = w => JSON.parse(w.localStorage.getItem(KEY) || '[]');
const ids = w => cards(w).map(x => x && x.id);

/* ───────────── 1. 코드 구조 — 자동 반영은 알림 없이, 직접 등록만 알림 ───────────── */
test('apply() 의 알림은 opts.notify===true 게이트 안에만 있고, 자동 호출 3곳은 조용히 부른다', () => {
  const i0 = html.indexOf('function apply(today, opts){');
  const i1 = html.indexOf('window.jisuApplySchedules=function', i0);
  assert.ok(i0 > 0 && i1 > i0, 'apply() 또는 자동 호출 줄을 찾지 못했다');
  const body = html.slice(i0, i1);
  const gate = body.indexOf('if(opts.notify===true){');
  const firstSend = body.indexOf('jisuSendNtfy');
  assert.ok(gate > 0, '알림 게이트(opts.notify===true)가 없다');
  assert.ok(firstSend > gate, 'jisuSendNtfy 호출이 게이트 밖에 있다');
  assert.ok(!/window\.jisuSendNtfy/.test(body.slice(0, gate)), '게이트 앞에서 알림을 보낸다');

  /* 직접 등록 경로는 알림까지 담당(기존 기능 보존) */
  const wrap = html.slice(i1, html.indexOf('\n', i1));
  assert.match(wrap, /window\.jisuApplySchedules=function\(today,opts\)/, '직접 등록 래퍼가 함수가 아니다');
  assert.match(wrap, /notify:true/, '직접 등록 래퍼가 알림을 켜지 않는다');

  /* 첫 로드 · 30초 주기 · 화면 복귀 = 전부 notify:false */
  const tail = html.slice(html.indexOf('\n', i1) + 1, html.indexOf('\n', i1) + 400);
  assert.match(tail, /apply\(undefined,\{notify:false\}\);/, '첫 로드 반영이 조용하지 않다');
  assert.match(tail, /setInterval\(\(\)=>apply\(undefined,\{notify:false\}\),30000\)/, '30초 주기 반영이 조용하지 않다');
  assert.match(tail, /visibilitychange[\s\S]*apply\(undefined,\{notify:false\}\)/, '화면 복귀 반영이 조용하지 않다');
});

/* ───────────── 2. 08:00 첫 로드 — 데이터는 반영, 알림은 0건 ───────────── */
test('08:00에 탭을 열면 오늘 예약이 금일작업으로 반영되고 푸시·ntfy는 0건이다', async () => {
  const sch = [
    { id: 'd1', date: today, target: 'outbound', kind: 'instruction', text: '12가3456 660 KG / 20 P', created: stampOf(today) },
    { id: 'd2', date: today, target: 'inbound', kind: 'instruction', text: '사각박스 640 EA', created: stampOf(today) }
  ];
  const p = await loadPage({ [SKEY]: sch, [KEY]: [] }, { fix0800: true });
  try {
    assert.ok(ids(p.w).includes('sd1'), '예약 카드가 만들어지지 않았다: ' + JSON.stringify(ids(p.w)));
    assert.ok(ids(p.w).includes('sd2'), '두 번째 예약 카드가 만들어지지 않았다: ' + JSON.stringify(ids(p.w)));
    const saved = JSON.parse(p.w.localStorage.getItem(SKEY) || '[]');
    assert.deepEqual(saved.map(s => !!s.applied), [true, true], '예약이 applied 로 표시되지 않았다');
    assert.equal(p.alerts.length, 0, '08시 자동 반영이 알림을 보냈다: ' + JSON.stringify(p.alerts.map(a => a.url)));
    assert.equal(p.errors.length, 0, p.errors.join(' | '));
  } finally { softClose(p.w); }
});

/* ───────────── 3. 30초 주기·화면 복귀 반영도 알림 0건 ───────────── */
test('화면 복귀(자동 반영)로 오늘 예약이 반영돼도 알림은 나가지 않는다', async () => {
  const p = await loadPage({ [SKEY]: [], [KEY]: [] }, { fix0800: true });
  try {
    const sch = [{ id: 'r1', date: today, target: 'packaging', kind: 'instruction', text: '12 EA 오전', created: stampOf(today) }];
    p.w.localStorage.setItem(SKEY, JSON.stringify(sch));
    p.w.document.dispatchEvent(new p.w.Event('visibilitychange'));
    await sleep(300);
    assert.ok(ids(p.w).includes('sr1'), '화면 복귀 반영이 카드를 만들지 않았다: ' + JSON.stringify(ids(p.w)));
    assert.equal(p.alerts.length, 0, '자동 반영이 알림을 보냈다: ' + JSON.stringify(p.alerts.map(a => a.url)));
    assert.equal(p.errors.length, 0, p.errors.join(' | '));
  } finally { softClose(p.w); }
});

/* ───────────── 4. 직접 등록 경로(jisuApplySchedules)는 예전처럼 알림을 보낸다 ───────────── */
test('직접 등록(jisuApplySchedules)으로 오늘 예약을 반영하면 알림이 나간다(기능 보존)', async () => {
  const p = await loadPage({ [SKEY]: [], [KEY]: [] }, { fix0800: true });
  try {
    const sch = [{ id: 'm1', date: today, target: 'environment', kind: 'instruction', text: '3호기 필터 교체', created: stampOf(today) }];
    p.w.localStorage.setItem(SKEY, JSON.stringify(sch));
    p.w.jisuApplySchedules(today, { immediateToday: true });
    await sleep(400);
    assert.ok(ids(p.w).includes('sm1'), '직접 등록 반영이 카드를 만들지 않았다: ' + JSON.stringify(ids(p.w)));
    assert.ok(p.alerts.length > 0, '직접 등록 경로의 알림이 사라졌다(기존 기능 회귀)');
    assert.ok(p.alerts.some(a => /ntfy\.sh/.test(a.url)), 'ntfy 알림이 나가지 않았다');
    assert.ok(p.alerts.some(a => /\/api\/push/.test(a.url)), 'Web Push 가 나가지 않았다');
    assert.equal(p.errors.length, 0, p.errors.join(' | '));
  } finally { softClose(p.w); }
});

test.after(async () => { opened.forEach(softClose); await sleep(150); opened.forEach(w => { try { w.close(); } catch (_) { } }); });
