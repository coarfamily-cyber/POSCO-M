// 실행: node --test tests/login-firstpaint-splash-20261219.test.js
// 2026-12-19 데스크탑 첫 진입 깜빡임 제거 — 수뽕 님 #54339
//   "처음 들어갈 때 상황실이 잠깐 보였다가 로그인 V2 이미지 화면이 나온다. 처음부터 바로 이미지 화면이 보이게"
//   · <head> 부트: ?kiosk=1 · ?enroll=1 이 아니면 로그인 세션 유무와 무관하게 첫 페인트부터 html.jg-pending-lock
//   · html.jg-pending-lock 배경 #f6f5f2 (어두운 숲 아님) · body opacity 0 !important · 6초 안전 해제 유지
//   · login-gate.js boot(): ensureSplashV2(hasSession) 로 #jgSplashV2 를 붙인 '다음에' jg-pending-lock 제거
//   · ?kiosk=1 · ?enroll=1 은 기존처럼 즉시 열림(잠금·스플래시 없음)
const fs = require('fs');
const path = require('path');
const assert = require('assert/strict');
const { test } = require('node:test');
const { JSDOM, VirtualConsole, ResourceLoader } = require('jsdom');
require('./integration/late-noise');
const { makeFakeFirebase } = require('./integration/fakefb');

const ROOT = path.join(__dirname, '..');
const INDEX = fs.readFileSync(path.join(ROOT, 'JISU', 'index.html'), 'utf8');
const GATE = fs.readFileSync(path.join(ROOT, 'JISU', 'login-gate.js'), 'utf8');
const sleep = ms => new Promise(r => setTimeout(r, ms));

const opened = [];
if (typeof test.after === 'function') test.after(async () => {
  opened.forEach(w => { try { w.__jisuClosed = true; } catch (_) { } });
  await sleep(80);
  opened.forEach(w => { try { w.close(); } catch (_) { } });
});

test('① head 부트 — kiosk/enroll 이 아니면 세션 유무와 무관하게 jg-pending-lock', () => {
  const bootBlock = (INDEX.match(/<script>\s*\(function\(\)\{[\s\S]*?jg-pending-lock[\s\S]*?<\/script>/) || [''])[0];
  assert.ok(bootBlock.length > 100, 'head 부트 스크립트를 찾지 못했다');
  assert.ok(!/okAdmin|okWorker|jisu-admin-session-v1|jisu-worker-session-v1/.test(bootBlock), 'head 부트가 로그인 세션을 보고 잠금을 건너뛰면 상황실이 먼저 보인다');
  assert.match(bootBlock, /if\(q\.get\('kiosk'\)!=='1' && q\.get\('enroll'\)!=='1'\) document\.documentElement\.classList\.add\('jg-pending-lock'\);/);
  assert.match(bootBlock, /setTimeout\(function\(\)\{ try\{ if\(!window\.JISU_LOGIN\) document\.documentElement\.classList\.remove\('jg-pending-lock'\); \}catch\(_\)\{\} \},6000\);/);
});

test('② head 스타일 — 잠금 중 오프화이트 #f6f5f2 + body opacity 0 !important', () => {
  assert.ok(INDEX.includes('html.jg-pending-lock{background:#f6f5f2 !important;}'));
  assert.ok(INDEX.includes('html.jg-pending-lock body{opacity:0 !important;}'));
  // 숲 배경(html:not(.kiosk):not(.worker-zone-only), 날씨 판)보다 선택자가 세야 한다
  assert.ok(/html\.jg-pending-lock\.jg-pending-lock\.jg-pending-lock:not\(\.kiosk\):not\(\.worker-zone-only\)\{background:#f6f5f2 !important;\}/.test(INDEX));
});

test('③ login-gate.js boot() — ensureSplashV2 가 jg-pending-lock 해제보다 먼저', () => {
  const boot = GATE.slice(GATE.indexOf('function boot() {'), GATE.indexOf('/* 화면이 살아 있는지'));
  const iSplash = boot.indexOf('ensureSplashV2(hasSession)');
  const iRemove = boot.indexOf("document.documentElement.classList.remove('jg-pending-lock')");
  assert.ok(iSplash > 0, 'boot 에서 ensureSplashV2 호출이 없다');
  assert.ok(iRemove > 0, 'boot 에서 jg-pending-lock 해제가 없다');
  assert.ok(iSplash < iRemove, 'ensureSplashV2 보다 jg-pending-lock 해제가 먼저다 — 상황실이 먼저 보인다');
  assert.ok(boot.includes("if (!kioskUrl && !enrollUrl) {"), 'kiosk/enroll 분기가 없다');
  // kiosk/enroll 은 여전히 스플래시를 만들지 않는다
  assert.ok(/if \(!kioskUrl && !enrollUrl\) \{[\s\S]*?ensureSplashV2\(hasSession\);/.test(boot));
});

test('④ 캐시 버전 갱신 — login-gate.js?v=202612200030', () => {
  const tags = INDEX.match(/<script src="\.\/login-gate\.js\?v=(\d{12})"><\/script>/g) || [];
  assert.equal(tags.length, 1);
  assert.ok(tags[0].includes('?v=202612200030'), tags[0]);
});

class LocalLoader extends ResourceLoader {
  fetch(url) {
    try {
      const m = /\/POSCO-M\/JISU\/([\w.\-]+\.js)(?:\?.*)?$/.exec(String(url));
      if (m) return Promise.resolve(fs.readFileSync(path.join(ROOT, 'JISU', m[1])));
    } catch (_) { }
    return Promise.resolve(Buffer.from(''));
  }
}
function mm(w, q) {
  const min = /min-width:\s*(\d+)px/.exec(q || '');
  const max = /max-width:\s*(\d+)px/.exec(q || '');
  let m = true;
  if (min) m = m && w.innerWidth >= Number(min[1]);
  if (max) m = m && w.innerWidth <= Number(max[1]);
  return { matches: m, media: q || '', onchange: null, addListener() { }, removeListener() { }, addEventListener() { }, removeEventListener() { }, dispatchEvent() { return false; } };
}

async function load(opt) {
  opt = opt || {};
  const errors = [];
  const vc = new VirtualConsole();
  const envOnly = m => /Not implemented: HTMLCanvasElement\.prototype\.getContext/.test(m) || /Not implemented: navigation/.test(m);
  vc.on('jsdomError', e => { const m = String(e.message || e); if (!envOnly(m)) errors.push('jsdom: ' + m.slice(0, 200)); });
  vc.on('error', (...a) => errors.push('error: ' + a.map(String).join(' ').slice(0, 200)));
  const fidb = require('fake-indexeddb');
  const fake = makeFakeFirebase();
  const probe = {};
  const dom = new JSDOM(INDEX, {
    url: opt.url || 'https://jisu.test/POSCO-M/JISU/index.html',
    runScripts: 'dangerously', pretendToBeVisual: true, virtualConsole: vc, resources: new LocalLoader(),
    beforeParse(w) {
      try { Object.defineProperty(w, 'innerWidth', { value: opt.width || 1440, configurable: true, writable: true }); } catch (_) { }
      w.firebase = fake.firebase;
      w.indexedDB = fidb.indexedDB;
      ['IDBKeyRange', 'IDBObjectStore', 'IDBIndex', 'IDBCursor', 'IDBCursorWithValue', 'IDBDatabase', 'IDBTransaction', 'IDBRequest', 'IDBOpenDBRequest', 'IDBFactory', 'IDBVersionChangeEvent'].forEach(n => { if (fidb[n]) w[n] = fidb[n]; });
      w.alert = () => { }; w.confirm = () => true;
      w.matchMedia = q => mm(w, q);
      w.ResizeObserver = w.ResizeObserver || class { observe() { } unobserve() { } disconnect() { } };
      w.IntersectionObserver = w.IntersectionObserver || class { observe() { } unobserve() { } disconnect() { } };
      w.scrollTo = () => { };
      w.fetch = () => Promise.resolve({ ok: true, status: 200, json: () => Promise.resolve({}), text: () => Promise.resolve('') });
      try {
        if (opt.session) w.localStorage.setItem('jisu-admin-session-v1', JSON.stringify({ role: 'dev', id: '7777', sid: 'fp_1', device: 'desktop', at: 1 }));
        w.localStorage.setItem('jisu-auto-excel-shift', '2026-12-19-am');
      } catch (_) { }
      w.__jisuClosed = false; w.__jisuTimers = new Set();
      const _st = w.setTimeout.bind(w), _si = w.setInterval.bind(w);
      w.setTimeout = (fn, ms, ...a) => { const id = _st(() => { w.__jisuTimers.delete(id); if (!w.__jisuClosed) fn(...a); }, ms); w.__jisuTimers.add(id); return id; };
      w.setInterval = (fn, ms, ...a) => { const id = _si(() => { if (!w.__jisuClosed) fn(...a); }, ms); w.__jisuTimers.add(id); return id; };
      /* login-gate.js 보다 먼저 등록 → DOMContentLoaded 시점(= boot 실행 전) 상태를 잡는다 */
      w.document.addEventListener('DOMContentLoaded', () => {
        probe.atDclPending = w.document.documentElement.classList.contains('jg-pending-lock');
        probe.atDclSplash = !!w.document.getElementById('jgSplashV2');
        probe.atDclBody = !!w.document.body;
      });
    }
  });
  opened.push(dom.window);
  await sleep(opt.wait || 900);
  return { w: dom.window, errors, probe };
}

test('⑤ 기로그인(관리자 세션) 첫 로드 — DOMContentLoaded 전 잠금 → boot 뒤 스플래시·잠금 해제', async () => {
  const p = await load({ session: true, wait: 500 });
  try {
    assert.equal(p.probe.atDclPending, true, 'DOMContentLoaded(boot 전)에 jg-pending-lock 이 없다');
    assert.equal(p.probe.atDclSplash, false, 'DOMContentLoaded(boot 전)에 스플래시가 먼저 붙어 있다?');
    assert.ok(p.w.document.getElementById('jgSplashV2'), '기로그인 첫 화면에 #jgSplashV2 가 없다');
    assert.equal(p.w.document.documentElement.classList.contains('jg-pending-lock'), false, '잠금이 풀리지 않았다');
    assert.equal(p.w.document.getElementById('jgSplashV2').className, 'is-returning');
    assert.equal(p.errors.length, 0, p.errors.join(' | '));
    await sleep(400); /* 2026-12-19: 인라인 스크립트 증가로 outbound 사진 IDB 렌더가 늦게 끝나는 것을 기다림 */
  } finally { p.w.__jisuClosed = true; }
});

test('⑥ 비로그인 첫 로드 — 대기 잠금 → 스플래시 + 뒤에 로그인 게이트', async () => {
  const p = await load({ session: false, wait: 500 });
  try {
    assert.equal(p.probe.atDclPending, true, '비로그인인데 DOMContentLoaded 전 잠금이 없다');
    assert.ok(p.w.document.getElementById('jgSplashV2'), '비로그인 첫 화면에 #jgSplashV2 가 없다');
    assert.equal(p.w.document.documentElement.classList.contains('jg-pending-lock'), false);
    const gate = p.w.document.getElementById('jgGate');
    assert.ok(gate && gate.classList.contains('on'), '뒤에 로그인 게이트가 없다');
    assert.equal(p.errors.length, 0, p.errors.join(' | '));
    await sleep(400);
  } finally { p.w.__jisuClosed = true; }
});

test('⑦ ?kiosk=1 · ?zone=outbound&enroll=1 — 잠금·스플래시 없이 기존처럼 즉시', async () => {
  for (const [url, wantMode] of [['https://jisu.test/POSCO-M/JISU/index.html?kiosk=1', 'admin'], ['https://jisu.test/POSCO-M/JISU/index.html?zone=outbound&enroll=1', 'enroll']]) {
    const p = await load({ url, width: 412, wait: 500 });
    try {
      assert.equal(p.probe.atDclPending, false, url + ' 에서 pending-lock 이 걸렸다');
      assert.equal(p.w.document.getElementById('jgSplashV2'), null, url + ' 에서 스플래시가 떴다');
      assert.equal(p.w.JISU_LOGIN.gateMode(), wantMode, url + ' 게이트 모드: ' + p.w.JISU_LOGIN.gateMode());
      assert.equal(p.errors.length, 0, p.errors.join(' | '));
      await sleep(400);
    } finally { p.w.__jisuClosed = true; }
  }
});
