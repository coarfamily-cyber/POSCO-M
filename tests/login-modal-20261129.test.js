// 실행: NODE_PATH=<jsdom 설치 경로> node --test tests/login-modal-20261129.test.js
// 2026-11-29 시안 ④(밝은 프로스트 글래스 로그인 카드) → 2026-12-01 계정 연결 회귀 검사.
//   12-01 수뽕 님 지시: 전체 대시보드는 관리자(JISU/4321)·개발자(7777/7777) 로그인 기기에서만 열린다.
//     · 로그인 전에는 상단 로그인 버튼이 아니라 '밝은 글래스 로그인 화면'(게이트)이 먼저 뜬다
//     · 아이디 + 비밀번호(눈 아이콘 토글) + 진한 검정 알약 [로그인]
//     · 틀리면 카드 안에 안내, 맞으면 관리자 창(가입 승인 요청 · 구역 QR 발급)이 열린다
//     · 가입·등록 링크는 없다(작업자 가입은 구역 QR로만)
// 회귀 테스트 — jsdom + 가짜 Firebase + 가짜 IndexedDB. 네트워크·운영 DB·푸시 서버로 나가지 않는다.
const fs = require('fs');
const path = require('path');
const assert = require('assert/strict');
const { test } = require('node:test');
const { JSDOM, VirtualConsole, ResourceLoader } = require('jsdom');
const { makeFakeFirebase } = require('./integration/fakefb');

const ROOT = path.join(__dirname, '..');
const FILE = process.argv[2] && !process.argv[2].endsWith('.test.js') ? process.argv[2] : path.join(ROOT, 'JISU', 'index.html');
const html = fs.readFileSync(FILE, 'utf8');
const sleep = ms => new Promise(r => setTimeout(r, ms));

const opened = [];
if (typeof test.after === 'function') test.after(async () => {
  opened.forEach(w => { try { w.__jisuClosed = true; } catch (_) { } });
  opened.forEach(w => { try { (w.__jisuTimers || new Set()).forEach(id => { try { w.clearTimeout(id); w.clearInterval(id); } catch (_) { } }); } catch (_) { } });
  await sleep(150);
  opened.forEach(w => { try { w.close(); } catch (_) { } });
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

async function loadPage(opt) {
  opt = opt || {};
  const errors = [];
  const vc = new VirtualConsole();
  const envOnly = m => /Not implemented: HTMLCanvasElement\.prototype\.getContext/.test(m) || /Not implemented: navigation/.test(m);
  vc.on('jsdomError', e => { const m = String(e.message || e); if (!envOnly(m)) errors.push('jsdom: ' + m.slice(0, 220)); });
  vc.on('error', (...a) => errors.push('error: ' + a.map(String).join(' ').slice(0, 220)));
  const fidb = require('fake-indexeddb');
  const fake = opt.fake || makeFakeFirebase();
  if (opt.server) Object.keys(opt.server).forEach(p => fake.setServer(p, opt.server[p]));
  const dom = new JSDOM(html, {
    url: opt.url || 'https://jisu.test/POSCO-M/JISU/index.html',
    runScripts: 'dangerously', pretendToBeVisual: true, virtualConsole: vc,
    resources: new LocalLoader(),
    beforeParse(w) {
      if (opt.width) { try { Object.defineProperty(w, 'innerWidth', { value: opt.width, configurable: true, writable: true }); } catch (_) { } }
      if (opt.ua) { try { Object.defineProperty(w.navigator, 'userAgent', { value: opt.ua, configurable: true }); } catch (_) { } }
      w.firebase = fake.firebase;
      w.indexedDB = fidb.indexedDB;
      ['IDBKeyRange', 'IDBObjectStore', 'IDBIndex', 'IDBCursor', 'IDBCursorWithValue', 'IDBDatabase', 'IDBTransaction', 'IDBRequest', 'IDBOpenDBRequest', 'IDBFactory', 'IDBVersionChangeEvent'].forEach(n => { if (fidb[n]) w[n] = fidb[n]; });
      w.alert = () => { }; w.confirm = () => true;
      w.matchMedia = q => mm(w, q);
      w.ResizeObserver = w.ResizeObserver || class { observe() { } unobserve() { } disconnect() { } };
      w.IntersectionObserver = w.IntersectionObserver || class { observe() { } unobserve() { } disconnect() { } };
      w.scrollTo = () => { };
      /* 2026-12-11: 관리자·개발자 비밀번호는 서버에만 있다 — 로그인 확인(POST /api/session)을 가짜로 세운다.
         시험용 비밀번호는 test-pw 하나뿐이고, 다른 값은 401 로 돌려준다. */
      w.fetch = (url, init) => {
        if (/\/api\/session$/.test(String(url))) {
          let b = {}; try { b = JSON.parse((init && init.body) || '{}'); } catch (_) { }
          if (String(b.pw) !== 'test-pw') return Promise.resolve({ ok: false, status: 401, json: () => Promise.resolve({ ok: false, error: 'invalid_credentials' }) });
          const mode = (String(b.id) === '7777') ? 'dev' : 'admin';
          return Promise.resolve({ ok: true, status: 200, json: () => Promise.resolve({ ok: true, mode: mode, uid: 'admin:' + String(b.id || '').toLowerCase(), role: 'admin', token: 'h.p.s' }) });
        }
        return Promise.resolve({ ok: true, status: 200, json: () => Promise.resolve({}), text: () => Promise.resolve('') });
      };
      w.JISU_SCHEDULE_APPLY_TIME = { hour: 23, minute: 59 };
      w.__jisuClosed = false; w.__jisuTimers = new Set();
      const _st = w.setTimeout.bind(w), _si = w.setInterval.bind(w);
      w.setTimeout = (fn, ms, ...a) => { const id = _st(() => { w.__jisuTimers.delete(id); if (!w.__jisuClosed) fn(...a); }, ms); w.__jisuTimers.add(id); return id; };
      w.setInterval = (fn, ms, ...a) => { const id = _si(() => { if (!w.__jisuClosed) fn(...a); }, ms); w.__jisuTimers.add(id); return id; };
      try { if (opt.deviceId) w.localStorage.setItem('jisu-device-id', opt.deviceId); } catch (_) { }
    }
  });
  const w = dom.window;
  opened.push(w);
  await sleep(opt.wait || 1600);
  return { w, errors };
}

const click = (w, el) => el.dispatchEvent(new w.MouseEvent('click', { bubbles: true, cancelable: true }));
const shown = w => { const g = w.document.getElementById('jgGate'); return !!g && g.classList.contains('on'); };
const card = w => w.document.getElementById('jgCard');
const txt = w => (card(w) ? card(w).textContent.replace(/\s+/g, ' ').trim() : '');

/* ── 1. 첫 화면은 밝은 글래스 로그인 카드 ───────────────────────────────── */
test('로그인 전 첫 화면 — HS 로고 + 제목 + 아이디/비밀번호 + 검정 알약 [로그인] + QR 가입 안내', async () => {
  const p = await loadPage({ width: 1920, ua: 'Mozilla/5.0 (Windows NT 10.0) Chrome/120' });
  try {
    const w = p.w, c = card(w);
    assert.ok(shown(w), '로그인 화면이 떠 있지 않다');
    assert.match(c.querySelector('.jg-bt').textContent, /지수 통합 관제 상황실/);
    assert.match(c.querySelector('.jg-bs').textContent, /POSCO-M · 관리자 로그인/);
    assert.ok(/hs-logo(-clear)?\.png/.test(c.querySelector('.jg-brand img').getAttribute('src')));
    const id = w.document.getElementById('jgAdminId'), pw = w.document.getElementById('jgAdminPw');
    assert.equal(id.type, 'text');
    assert.equal(pw.type, 'password');
    assert.ok(w.document.getElementById('jgAdminEye'), '비밀번호 눈 아이콘이 없다');
    const go = w.document.getElementById('jgAdminGo');
    assert.equal(go.textContent.trim(), '로그인');
    /* 2026-12-12 파트 A — 가이드의 Action Blue(#2563EB~#1D4ED8) 그라데이션 버튼 */
    const goCss = w.getComputedStyle(go);
    assert.match((goCss.backgroundImage || '') + ' ' + goCss.backgroundColor, /37,\s*99,\s*235|41,\s*78,\s*216|2563EB|1D4ED8/i,
      '로그인 버튼이 Action Blue 가 아니다: ' + goCss.backgroundImage + ' / ' + goCss.backgroundColor);
    assert.match(w.getComputedStyle(go).borderRadius, /999|50%/);
    assert.match(txt(w), /가입이 필요하신가요\? 관리자 화면의 구역 QR로 가입/);
    assert.equal(c.querySelectorAll('a').length, 0, '카드 안에 링크(a)가 있다');
    assert.equal(c.querySelectorAll('input[type="file"]').length, 0, '관리자 로그인에 사진 등록 칸이 있다');
    assert.equal(p.errors.length, 0, p.errors.join(' | '));
  } finally { p.w.__jisuClosed = true; }
});

/* ── 2. 틀린 비밀번호 / 맞는 계정 ───────────────────────────────────────── */
test('틀린 비밀번호는 카드 안에서 막고, 맞는 관리자 계정은 (등록된 관리자 폰이 있으면) PC 승인 대기로 넘어간다', async () => {
  const p = await loadPage({
    width: 1920, ua: 'Mozilla/5.0 (Windows NT 10.0) Chrome/120', deviceId: 'dv_pc1',
    server: { 'jisu/auth_admin/phone': { deviceId: 'dv_phoneA', at: 1 } }
  });
  try {
    const w = p.w;
    w.document.getElementById('jgAdminId').value = 'JISU';
    w.document.getElementById('jgAdminPw').value = '0000';
    click(w, w.document.getElementById('jgAdminGo'));
    await sleep(80);
    assert.match(w.document.getElementById('jgErr').textContent, /아이디 또는 비밀번호가 맞지 않습니다/);
    assert.equal(w.JISU_LOGIN.adminSession(), null);

    w.document.getElementById('jgAdminPw').value = 'test-pw';
    click(w, w.document.getElementById('jgAdminGo'));
    await sleep(120);
    /* 등록된 관리자 폰이 없는 PC 는 폰 승인 대기 화면으로 간다 */
    assert.equal(w.JISU_LOGIN.gateMode(), 'askdesk');
    assert.match(txt(w), /등록된 관리자 모바일에서 승인해 주세요/);
    assert.equal(p.errors.length, 0, p.errors.join(' | '));
  } finally { p.w.__jisuClosed = true; }
});

/* ── 3. 비밀번호 눈 아이콘 ──────────────────────────────────────────────── */
test('비밀번호 눈 아이콘으로 보기/가리기 토글', async () => {
  const p = await loadPage({ width: 1920, ua: 'Mozilla/5.0 (Windows NT 10.0) Chrome/120' });
  try {
    const w = p.w, pw = w.document.getElementById('jgAdminPw'), eye = w.document.getElementById('jgAdminEye');
    assert.equal(pw.type, 'password');
    click(w, eye);
    assert.equal(pw.type, 'text');
    assert.equal(eye.getAttribute('aria-pressed'), 'true');
    click(w, eye);
    assert.equal(pw.type, 'password');
    assert.equal(eye.getAttribute('aria-pressed'), 'false');
    assert.equal(p.errors.length, 0, p.errors.join(' | '));
  } finally { p.w.__jisuClosed = true; }
});

/* ── 4. 관리자 창 — 탭 1 가입 승인 · 탭 2 구역 QR ───────────────────────── */
test('관리자 창 — 탭 1 가입 승인 요청 / 탭 2 구역 QR 발급 14개 구역', async () => {
  const p = await loadPage({
    width: 1920, ua: 'Mozilla/5.0 (Windows NT 10.0) Chrome/120', deviceId: 'dv_pcDev2',
    fake: makeFakeFirebase()
  });
  try {
    const w = p.w;
    w.document.getElementById('jgAdminId').value = '7777';
    w.document.getElementById('jgAdminPw').value = 'test-pw';
    click(w, w.document.getElementById('jgAdminGo'));
    await sleep(120);
    const adm = w.document.getElementById('jgAdmin');
    assert.ok(adm.classList.contains('on'), '관리자 창이 열리지 않았다');
    const tabs = w.document.querySelectorAll('[data-jg-tab]');
    assert.equal(tabs.length, 2, '탭이 2개가 아니다');
    assert.match(tabs[0].textContent, /가입 승인 요청/);
    assert.match(tabs[1].textContent, /구역 QR 발급/);
    assert.match(w.document.getElementById('jgAdminCard').textContent, /승인 대기 중인 가입 요청이 없습니다/);
    click(w, tabs[1]);
    await sleep(80);
    assert.equal(w.document.querySelectorAll('[data-jg-zone]').length, 14, '구역 칩이 14개가 아니다');
    assert.ok(w.document.getElementById('jgQrCanvas'), 'QR 캔버스가 없다');
    assert.match(w.document.getElementById('jgAdminCard').textContent, /PNG 저장/);
    assert.match(w.document.getElementById('jgAdminCard').textContent, /크게 보기/);
    assert.equal(p.errors.length, 0, p.errors.join(' | '));
  } finally { p.w.__jisuClosed = true; }
});

/* ── 5. 계정 입력칸은 대문자 변환에서 빠진다 ─────────────────────────────── */
test('아이디·비밀번호 입력칸은 전역 대문자 변환에서 빠진다 (admin → admin)', async () => {
  const p = await loadPage({ width: 1920, ua: 'Mozilla/5.0 (Windows NT 10.0) Chrome/120' });
  try {
    const w = p.w;
    const el = w.document.getElementById('jgAdminId');
    assert.ok(el, '아이디 입력칸이 없다');
    el.value = 'admin';
    el.dispatchEvent(new w.Event('input', { bubbles: true }));
    assert.equal(el.value, 'admin');
    assert.equal(p.errors.length, 0, p.errors.join(' | '));
  } finally { p.w.__jisuClosed = true; }
});
