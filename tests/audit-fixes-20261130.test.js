// 실행: NODE_PATH=<jsdom 설치 경로> node tests/audit-fixes-20261130.test.js
//        (대상 파일 지정: NODE_PATH=<jsdom 설치 경로> node tests/audit-fixes-20261130.test.js JISU/index.html)
// 2026-11-30 전수 점검에서 실제 화면(격리 Chromium)으로 확인한 두 결함의 회귀 테스트.
//   ① 작업자 ?zone= 화면을 데스크탑 폭(>900px)으로 열면 지도 위 팝업 자리계산이 그대로 돌아
//      카드에 인라인 transform·width 가 붙고, 카드가 오른쪽으로 16px 밀려 가로 스크롤이 생겼다
//      (실측: 1920px 에서 document.scrollWidth 1936, 카드 오른쪽 1936).
//      → 작업자 화면에서는 폭과 상관없이 팝업 자리계산을 하지 않고 인라인 값을 모두 지운다(카드는 CSS 대로 한 장).
//   ② 달력(시계 → 작업 스케줄)을 열면 '오늘 스케줄' 입력칸에 포커스가 가며 브라우저가 그 칸을 보이게
//      스크롤해, 창이 아래로 밀려 월 제목·요일·앞 주가 화면 밖으로 사라졌다
//      (실측 1280×800: scrollTop 307 → 달력 머리 y=-154).
//      → 포커스는 preventScroll 로 주고 창 스크롤 위치는 건드리지 않는다.
//   ③ (참고 고정) 푸시 구독 zone — ?zone= 화면은 그 구역, 전체 관리자는 '*'.
//      같은 기기에서 ?zone=inbound 를 연 뒤 전체 대시보드를 열면 다시 '*' 로 등록된다(덮어쓰기 아님).
// 회귀 테스트 — jsdom + 가짜 Firebase + 가짜 IndexedDB. 네트워크·운영 DB·푸시 서버로 나가지 않는다.
const fs = require('fs');
const path = require('path');
const assert = require('assert/strict');
const { JSDOM, VirtualConsole } = require('jsdom');
require('./integration/late-noise');   /* 닫힌 jsdom 창의 잔여 비동기 오류만 걸러 낸다 (2026-12-02) */
const { makeFakeFirebase } = require('./integration/fakefb');

const ROOT = path.join(__dirname, '..');
const FILE = process.argv[2] && !process.argv[2].endsWith('.test.js') ? process.argv[2] : path.join(ROOT, 'JISU', 'index.html');
const html = fs.readFileSync(FILE, 'utf8');
const sleep = ms => new Promise(r => setTimeout(r, ms));

const results = [];
async function ok(name, fn) {
  try { await fn(); results.push('PASS ' + name); console.log('PASS ' + name); }
  catch (e) { results.push('FAIL ' + name + ' :: ' + ((e && e.message) || e)); console.log(results[results.length - 1]); }
}
const lateErrors = [];
process.on('unhandledRejection', e => lateErrors.push(String((e && e.message) || e).slice(0, 200)));

const opened = [];
function softClose(w) {
  try { w.__jisuClosed = true; } catch (_) { }
  try { (w.__jisuTimers || new Set()).forEach(id => { try { w.clearTimeout(id); w.clearInterval(id); } catch (_) { } }); } catch (_) { }
  try { (w.__jisuTimers || new Set()).clear(); } catch (_) { }
}

async function loadPage(opt) {
  opt = opt || {};
  const errors = [];
  const vc = new VirtualConsole();
  const envOnly = m => /Not implemented: HTMLCanvasElement\.prototype\.getContext/.test(m);
  vc.on('jsdomError', e => { const m = String(e.message || e); if (!envOnly(m)) errors.push('jsdom: ' + m.slice(0, 200)); });
  vc.on('error', (...a) => errors.push('error: ' + a.map(String).join(' ').slice(0, 200)));
  const fidb = require('fake-indexeddb');
  const fake = makeFakeFirebase();
  const dom = new JSDOM(html, {
    url: opt.url || 'https://jisu.test/POSCO-M/JISU/index.html',
    runScripts: 'dangerously', pretendToBeVisual: true, virtualConsole: vc,
    beforeParse(w) {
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
      w.__jisuClosed = false; w.__jisuTimers = new Set();
      const _st = w.setTimeout.bind(w), _si = w.setInterval.bind(w);
      w.setTimeout = (fn, ms, ...a) => { const id = _st(() => { w.__jisuTimers.delete(id); if (!w.__jisuClosed) fn(...a); }, ms); w.__jisuTimers.add(id); return id; };
      w.setInterval = (fn, ms, ...a) => { const id = _si(() => { if (!w.__jisuClosed) fn(...a); }, ms); w.__jisuTimers.add(id); return id; };
    }
  });
  opened.push(dom.window);
  await sleep(opt.wait || 600);
  return { w: dom.window, errors };
}

const rectOf = o => () => ({ x: o.left, y: o.top, left: o.left, top: o.top, right: o.left + o.width, bottom: o.top + o.height, width: o.width, height: o.height });

(async () => {
  /* ───────────── ① 작업자 ?zone= 화면: 데스크탑 폭에서도 카드는 한 장(팝업 자리계산 없음) ───────────── */
  {
    const p = await loadPage({ url: 'https://jisu.test/POSCO-M/JISU/index.html?zone=inbound', wait: 1200 });
    const { w } = p;
    await ok('작업자 ?zone= 카드: 데스크탑 폭에서도 인라인 팝업 자리(transform·width)가 붙지 않는다', async () => {
      const doc = w.document;
      const wrap = doc.getElementById('hotspot-inbound');
      const card = wrap.querySelector(':scope > .expand-card');
      assert.ok(card, '작업자 카드가 없다');
      Object.defineProperty(w, 'innerWidth', { value: 1920, configurable: true });
      doc.getElementById('mapStage').getBoundingClientRect = rectOf({ top: 120, left: 0, width: 1920, height: 860 });
      card.getBoundingClientRect = rectOf({ top: 0, left: 16, width: 1920, height: 1080 });
      wrap.classList.add('is-open');
      await sleep(350);
      const st = card.getAttribute('style') || '';
      assert.ok(!/transform/.test(st), '작업자 카드에 인라인 transform 이 붙었다: ' + st);
      assert.ok(!/(^|;)\s*width:/.test(st), '작업자 카드에 인라인 width 가 붙었다: ' + st);
      assert.ok(!/(^|;)\s*top:|bottom:|max-height:|margin-top:/.test(st), '작업자 카드에 팝업 자리 값이 붙었다: ' + st);
      assert.equal(p.errors.length, 0, p.errors.join(' | '));
      softClose(w);
    });
  }
  {
    const p = await loadPage({ wait: 1200 });
    const { w } = p;
    await ok('관리자 화면의 같은 카드는 지도 위 팝업으로 계속 열린다 (작업자 분기가 관리자를 건드리지 않는다)', async () => {
      const doc = w.document;
      const wrap = doc.getElementById('hotspot-outbound');
      const card = wrap.querySelector(':scope > .expand-card');
      Object.defineProperty(w, 'innerWidth', { value: 1920, configurable: true });
      doc.getElementById('mapStage').getBoundingClientRect = rectOf({ top: 120, left: 0, width: 1920, height: 860 });
      wrap.querySelector(':scope > button').getBoundingClientRect = rectOf({ top: 300, left: 900, width: 90, height: 34 });
      Object.defineProperty(card, 'offsetWidth', { value: 480, configurable: true });
      Object.defineProperty(card, 'offsetHeight', { value: 400, configurable: true });
      wrap.classList.add('is-open');
      await sleep(350);
      const st = card.getAttribute('style') || '';
      assert.ok(/transform/.test(st), '관리자 카드에 팝업 자리(transform)가 없다: ' + st);
      assert.equal(p.errors.length, 0, p.errors.join(' | '));
      softClose(w);
    });
  }

  /* ───────────── ② 달력: 포커스가 창 스크롤을 끌어내리지 않는다 ───────────── */
  {
    const p = await loadPage({ wait: 1200 });
    const { w } = p;
    await ok('달력을 열어도 오늘 스케줄 입력칸 포커스가 달력 창을 스크롤하지 않는다 (preventScroll)', async () => {
      const doc = w.document;
      const box = doc.querySelector('#calModal .cal-box');
      assert.ok(box, '달력 창이 없다');
      /* 브라우저가 포커스한 칸을 보이게 스크롤하는 동작을 흉내낸다 —
         preventScroll 이 없으면 이 값이 달력 머리 높이만큼 올라간다(실측 307px). */
      const czText = doc.getElementById('czText');
      const focusOpts = [];
      czText.focus = function (o) { focusOpts.push(o || null); if (!(o && o.preventScroll)) box.scrollTop = 307; };
      doc.getElementById('liveClock').click();
      await sleep(200);
      assert.ok(!doc.getElementById('calModal').hidden, '달력이 열리지 않았다');
      assert.ok(focusOpts.length >= 1, '오늘 스케줄 입력칸에 포커스가 가지 않았다');
      assert.ok(focusOpts.every(o => o && o.preventScroll === true), '포커스에 preventScroll 이 빠졌다: ' + JSON.stringify(focusOpts));
      assert.equal(box.scrollTop, 0, '달력 창이 아래로 스크롤됐다: scrollTop=' + box.scrollTop);
      assert.equal(p.errors.length, 0, p.errors.join(' | '));
      softClose(w);
    });
  }

  /* ───────────── ③ 푸시 구독 zone (참고 고정) ───────────── */
  function stubPush(w, puts) {
    const sub = { endpoint: 'https://push.example.test/sub-' + Math.random().toString(36).slice(2), toJSON() { return { endpoint: this.endpoint, keys: { p256dh: 'x', auth: 'y' } }; } };
    const reg = { pushManager: { getSubscription: async () => sub, subscribe: async () => sub } };
    Object.defineProperty(w.navigator, 'serviceWorker', {
      configurable: true,
      value: { getRegistration: async () => reg, register: async () => reg, ready: Promise.resolve(reg) }
    });
    Object.defineProperty(w, 'PushManager', { configurable: true, value: function () { } });
    Object.defineProperty(w, 'Notification', { configurable: true, value: { permission: 'granted' } });
    w.fetch = (url, opts) => {
      const u = String(url);
      if (/push_subs/.test(u) && opts && opts.method === 'PUT') {
        try { puts.push({ zone: JSON.parse(opts.body).zone, url: u }); } catch (_) { puts.push({ zone: '?', url: u }); }
      }
      return Promise.resolve({ ok: true, status: 200, json: () => Promise.resolve({}), text: () => Promise.resolve('') });
    };
  }
  for (const [label, url, expectZone] of [
    ['전체 관리자 화면', 'https://jisu.test/POSCO-M/JISU/index.html', '*'],
    ['작업자 ?zone=inbound 화면', 'https://jisu.test/POSCO-M/JISU/index.html?zone=inbound', 'inbound']
  ]) {
    const p = await loadPage({ url, wait: 900 });
    const { w } = p;
    await ok('푸시 구독 zone — ' + label + ' 는 ' + JSON.stringify(expectZone) + ' 로 등록한다', async () => {
      const puts = [];
      stubPush(w, puts);
      const r = await w.jisuEnsureWebPushSub();
      assert.ok(r && r.ok, '구독 실패: ' + JSON.stringify(r));
      assert.equal(puts.length, 1, 'PUT ' + puts.length + '건');
      assert.equal(puts[0].zone, expectZone, 'zone=' + puts[0].zone);
      assert.equal(p.errors.length, 0, p.errors.join(' | '));
      softClose(w);
    });
  }
  {
    const p = await loadPage({ wait: 900 });
    const { w } = p;
    await ok('로그인한 작업자(claims.zone)는 주소와 상관없이 자기 구역으로 등록한다', async () => {
      const puts = [];
      stubPush(w, puts);
      w.jisuAuthInfo = () => Promise.resolve({ token: 'TOK', claims: { role: 'staff', zone: 'environment' } });
      const r = await w.jisuEnsureWebPushSub();
      assert.ok(r && r.ok, '구독 실패: ' + JSON.stringify(r));
      assert.equal(puts[0].zone, 'environment', 'zone=' + puts[0].zone);
      assert.match(puts[0].url, /\?auth=TOK/, '토큰이 주소에 없다: ' + puts[0].url);
      assert.equal(p.errors.length, 0, p.errors.join(' | '));
      softClose(w);
    });
  }

  opened.forEach(softClose);
  await sleep(200);
  opened.forEach(w => { try { w.close(); } catch (_) { } });

  const pass = results.filter(r => r.startsWith('PASS')).length;
  const fail = results.filter(r => r.startsWith('FAIL')).length;
  if (lateErrors.length) console.log('늦은 거부(닫힌 페이지): ' + lateErrors.slice(0, 3).join(' | '));
  console.log('\nTOTAL ' + results.length + ' checks, PASS ' + pass + ', FAIL ' + fail);
  process.exit(fail ? 1 : 0);
})();
