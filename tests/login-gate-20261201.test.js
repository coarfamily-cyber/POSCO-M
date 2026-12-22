// 2026-12-01 지수 대시보드 로그인·가입 승인·구역 QR 게이트 — 회귀 테스트
//   계정: 관리자 JISU · 개발자 7777 (비밀번호는 서버에만 — POST /api/session 이 확인) · 작업자(이름만, 구역 QR 가입 → 관리자 승인)
//   규칙: 전체 대시보드는 관리자·개발자 로그인 기기에서만 / 관리자 폰 1대 / PC는 폰 승인 + 1대만
//   실행: NODE_PATH=<jsdom 경로> node --test tests/login-gate-20261201.test.js
//   네트워크·운영 DB·푸시로 나가지 않는다 (가짜 Firebase + localStorage).
const fs = require('fs');
const path = require('path');
const assert = require('assert/strict');
const { test } = require('node:test');
const { JSDOM, VirtualConsole, ResourceLoader } = require('jsdom');
require('./integration/late-noise');   /* 닫힌 jsdom 창의 잔여 비동기 오류만 걸러 낸다 (2026-12-02) */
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

/* JISU 폴더의 스크립트(qr-gen.js·login-gate.js 등)만 디스크에서 읽고, 바깥 CDN 은 빈 응답으로 막는다
   (격리 — 운영 DB·폰트·Firebase SDK 로 나가지 않는다). */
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

/* localSeed : 미리 넣어 둘 localStorage 값 (로그인 상태·사용자 등) */
async function loadPage(opt) {
  opt = opt || {};
  const errors = [];
  const vc = new VirtualConsole();
  const envOnly = m => /Not implemented: HTMLCanvasElement\.prototype\.getContext/.test(m) || /Not implemented: navigation/.test(m);
  vc.on('jsdomError', e => { const m = String(e.message || e); if (!envOnly(m)) errors.push('jsdom: ' + m.slice(0, 240)); });
  vc.on('error', (...a) => errors.push('error: ' + a.map(String).join(' ').slice(0, 240)));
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
      /* 2026-12-11: 관리자·개발자 비밀번호는 화면 코드에 없다 — 로그인 확인은 POST /api/session.
         테스트는 그 서버를 가짜로 세운다(비밀번호 값은 서버가 보므로 여기서는 보지 않는다). */
      w.fetch = (url, init) => {
        if (/\/api\/session$/.test(String(url))) {
          let b = {}; try { b = JSON.parse((init && init.body) || '{}'); } catch (_) { }
          const mode = (b.mode === 'dev' || String(b.id) === '7777') ? 'dev' : 'admin';
          return Promise.resolve({ ok: true, status: 200, json: () => Promise.resolve({ ok: true, mode: mode, uid: 'admin:' + String(b.id || '').toLowerCase(), role: 'admin', token: 'h.p.s' }) });
        }
        return Promise.resolve({ ok: true, status: 200, json: () => Promise.resolve({}), text: () => Promise.resolve('') });
      };
      w.JISU_SCHEDULE_APPLY_TIME = { hour: 23, minute: 59 };
      /* 저장값은 스크립트가 실행되기 전(beforeParse)에 넣어야 login-gate 가 읽는다 */
      try {
        if (opt.localSeed) Object.keys(opt.localSeed).forEach(k => {
          const v = opt.localSeed[k];
          w.localStorage.setItem(k, typeof v === 'string' ? v : JSON.stringify(v));
        });
        if (opt.deviceId) w.localStorage.setItem('jisu-device-id', opt.deviceId);
      } catch (_) { }
      w.__jisuClosed = false; w.__jisuTimers = new Set();
      const _st = w.setTimeout.bind(w), _si = w.setInterval.bind(w);
      w.setTimeout = (fn, ms, ...a) => { const id = _st(() => { w.__jisuTimers.delete(id); if (!w.__jisuClosed) fn(...a); }, ms); w.__jisuTimers.add(id); return id; };
      w.setInterval = (fn, ms, ...a) => { const id = _si(() => { if (!w.__jisuClosed) fn(...a); }, ms); w.__jisuTimers.add(id); return id; };
    }
  });
  const w = dom.window;
  opened.push(w);
  await sleep(opt.wait || 1500);
  return { w, errors, fake };
}

const gate = w => w.document.getElementById('jgGate');
const gateOn = w => !!gate(w) && gate(w).classList.contains('on');
const cardText = w => (w.document.getElementById('jgCard') || { textContent: '' }).textContent.replace(/\s+/g, ' ').trim();
const click = (w, el) => { assert.ok(el, '요소가 없다'); el.dispatchEvent(new w.MouseEvent('click', { bubbles: true, cancelable: true })); };
const setVal = (w, el, v) => { el.value = v; el.dispatchEvent(new w.Event('input', { bubbles: true })); return el; };
const put = (w, id, v) => setVal(w, w.document.getElementById(id), v);

/* ── 1. 잠금: 전체 대시보드 주소는 관리자 로그인 전에는 가려진다 ───────────── */
test('전체 대시보드 주소(PC) — 로그인 전에는 밝은 글래스 로그인 화면이 뜨고 대시보드가 잠긴다', async () => {
  const p = await loadPage({ width: 1920, ua: 'Mozilla/5.0 (Windows NT 10.0) Chrome/120' });
  try {
    const w = p.w;
    assert.ok(w.JISU_LOGIN, 'login-gate.js 가 로드되지 않았다');
    assert.equal(gateOn(w), true, '로그인 화면이 떠 있지 않다');
    assert.equal(w.JISU_LOGIN.gateMode(), 'admin');
    assert.ok(w.document.documentElement.classList.contains('jg-locked'), '대시보드 잠금 클래스가 없다');
    assert.ok(!w.document.documentElement.classList.contains('jg-pending-lock'), '첫 화면 감춤이 풀리지 않았다');
    const t = cardText(w);
    assert.ok(/아이디/.test(t) && /비밀번호/.test(t), '관리자 로그인 카드(아이디·비밀번호)가 아니다: ' + t);
    assert.ok(/가입이 필요하신가요/.test(t), '하단 QR 가입 안내가 없다');
    const card = w.document.querySelector('#jgCard');
    /* 2026-12-12 파트 A — 첨부 가이드의 리퀴드 글래스 카드는 24px 이다(옛 28px) */
    assert.equal(w.getComputedStyle(card).borderRadius, '24px', '카드 둥근 모서리가 24px 이 아니다');
    assert.ok(/backdrop-filter:blur\(20px\) saturate\(160%\)/.test(String(w.document.getElementById('jgStyle').textContent)), '리퀴드 글래스(blur 20 · saturate 160)가 없다');
    assert.equal(p.errors.length, 0, p.errors.join(' | '));
  } finally { p.w.__jisuClosed = true; }
});

test('전체 대시보드 주소(모바일 412) — 모바일에서도 같은 로그인 잠금', async () => {
  const p = await loadPage({ width: 412, ua: 'Mozilla/5.0 (Linux; Android 13; SM-S918N) Mobile' });
  try {
    const w = p.w;
    assert.equal(gateOn(w), true);
    assert.equal(w.JISU_LOGIN.gateMode(), 'admin');
    /* jsdom 은 미디어쿼리를 계산하지 않는다 → 규칙 원문으로 모바일 카드(26px) 확인 */
    assert.ok(/@media \(max-width:900px\)\{[\s\S]*?border-radius:26px/.test(w.document.getElementById('jgStyle').textContent), '모바일 카드 26px 규칙이 없다');
    assert.equal(p.errors.length, 0, p.errors.join(' | '));
  } finally { p.w.__jisuClosed = true; }
});

/* ── 2. 관리자 JISU 모바일: 최초 1대 등록 + 다른 폰 차단 ─────────────────── */
test('JISU 모바일 — 처음 로그인한 폰이 등록되고, 다른 폰은 "등록된 관리자 폰이 아닙니다"로 차단', async () => {
  const fake = makeFakeFirebase();
  const p1 = await loadPage({ width: 412, ua: 'Mozilla/5.0 (Linux; Android 13; SM-S918N) Mobile', deviceId: 'dv_phoneA', fake });
  try {
    const w = p1.w;
    put(w, 'jgAdminId', 'JISU'); put(w, 'jgAdminPw', 'test-pw');
    click(w, w.document.getElementById('jgAdminGo'));
    await sleep(120);
    const s = w.JISU_LOGIN.adminSession();
    assert.ok(s && s.role === 'admin' && s.device === 'mobile', '관리자 모바일 세션이 만들어지지 않았다');
    assert.equal(gateOn(w), false, '로그인했는데 게이트가 남아 있다');
    const reg = w.JISU_LOGIN.state.adminDev;
    assert.ok(reg && reg.deviceId === 'dv_phoneA', '관리자 폰이 등록되지 않았다');
    assert.equal(p1.errors.length, 0, p1.errors.join(' | '));

    /* 같은 브라우저(등록된 폰)는 새로 열어도 재로그인 없이 통과 */
    const again = await loadPage({ width: 412, ua: 'Mozilla/5.0 (Linux; Android 13; SM-S918N) Mobile', deviceId: 'dv_phoneA', fake, localSeed: { 'jisu-admin-session-v1': s, 'jisu-auth-admin-v1': reg } });
    assert.equal(gateOn(again.w), false, '영구 로그인이 유지되지 않는다');
    again.w.__jisuClosed = true;

    /* 다른 폰 */
    const p2 = await loadPage({ width: 412, ua: 'Mozilla/5.0 (Linux; Android 14; Pixel 8) Mobile', deviceId: 'dv_phoneB', fake, localSeed: { 'jisu-auth-admin-v1': reg } });
    put(p2.w, 'jgAdminId', 'JISU'); put(p2.w, 'jgAdminPw', 'test-pw');
    click(p2.w, p2.w.document.getElementById('jgAdminGo'));
    await sleep(120);
    assert.equal(p2.w.JISU_LOGIN.adminSession(), null, '다른 폰에서 관리자 로그인이 됐다');
    assert.match(cardText(p2.w), /등록된 관리자 폰이 아닙니다/, '차단 문구가 없다: ' + cardText(p2.w));
    assert.equal(p2.errors.length, 0, p2.errors.join(' | '));
    p2.w.__jisuClosed = true;
  } finally { p1.w.__jisuClosed = true; }
});

/* ── 3. 관리자 JISU 데스크탑: 폰 승인 → 새 PC 진입, 먼저 쓰던 PC 로그아웃 ─── */
test('JISU 데스크탑 — 폰 승인 전에는 열리지 않고, 승인하면 그 PC만 열리며 먼저 쓰던 PC는 로그아웃', async () => {
  const reg = { deviceId: 'dv_phoneA', at: 1 };
  const fake = makeFakeFirebase();
  const server = {
    'jisu/auth_admin/phone': reg,
    'jisu/auth_desktop/active': { id: 'ds_old', at: 1 }
  };
  /* 먼저 쓰던 PC(이미 로그인) */
  const oldDesk = await loadPage({
    width: 1920, ua: 'Mozilla/5.0 (Windows NT 10.0) Chrome/120', deviceId: 'dv_pcOld', fake, server,
    localSeed: { 'jisu-admin-session-v1': { role: 'admin', id: 'JISU', sid: 'ds_old', device: 'desktop', at: 1 } }
  });
  try {
    assert.equal(gateOn(oldDesk.w), false, '이미 로그인한 PC가 잠겼다');

    /* 새 PC */
    const p = await loadPage({ width: 1920, ua: 'Mozilla/5.0 (Windows NT 10.0) Chrome/120', deviceId: 'dv_pcNew', fake, server });
    const w = p.w;
    put(w, 'jgAdminId', 'JISU'); put(w, 'jgAdminPw', 'test-pw');
    click(w, w.document.getElementById('jgAdminGo'));
    await sleep(200);
    assert.equal(w.JISU_LOGIN.gateMode(), 'askdesk', 'PC 승인 대기 화면이 아니다: ' + w.JISU_LOGIN.gateMode());
    assert.match(cardText(w), /등록된 관리자 모바일에서 승인해 주세요/, '승인 대기 문구가 없다');
    assert.equal(w.JISU_LOGIN.adminSession(), null, '승인 전인데 PC 세션이 생겼다');

    /* 등록된 관리자 폰에서 승인 */
    const phone = await loadPage({
      width: 412, ua: 'Mozilla/5.0 (Linux; Android 13; SM-S918N) Mobile', deviceId: 'dv_phoneA', fake, server,
      localSeed: { 'jisu-admin-session-v1': { role: 'admin', id: 'JISU', sid: 'am_1', device: 'mobile', at: 1 } }
    });
    phone.w.JISU_LOGIN.openPanel();
    await sleep(120);
    const okBtn = phone.w.document.querySelector('[data-jg-act="desk-ok"]');
    assert.ok(okBtn, '관리자 폰 관리자 창에 PC 로그인 요청 카드가 없다');
    click(phone.w, okBtn);
    await sleep(400);
    const deskState = phone.w.JISU_LOGIN.state.desk;
    assert.equal(deskState.req.status, 'approved', '승인이 기록되지 않았다');
    assert.equal(deskState.active.id, deskState.req.id, '새 PC가 active 가 되지 않았다');

    /* 새 PC 진입 · 먼저 쓰던 PC 즉시 로그아웃 */
    await sleep(2400);
    assert.ok(w.JISU_LOGIN.adminSession() && w.JISU_LOGIN.adminSession().device === 'desktop', '승인 후 새 PC가 열리지 않았다');
    assert.equal(gateOn(w), false, '새 PC 게이트가 남아 있다');
    assert.equal(oldDesk.w.JISU_LOGIN.adminSession(), null, '먼저 쓰던 PC가 로그아웃되지 않았다');
    assert.equal(gateOn(oldDesk.w), true, '먼저 쓰던 PC가 로그인 화면으로 돌아가지 않았다');
    assert.match(cardText(oldDesk.w), /다른 기기에서 로그인되어 로그아웃되었습니다/, '로그아웃 안내가 없다');
    assert.equal(p.errors.length, 0, p.errors.join(' | '));
    phone.w.__jisuClosed = true;
  } finally { oldDesk.w.__jisuClosed = true; }
});

/* ── 4. 개발자 7777: 기기 승인 없이 PC·모바일 모두 ───────────────────────── */
test('개발자 7777 — PC·모바일 모두 승인 없이 전체 대시보드, 관리자 창·QR 발급도 사용', async () => {
  const p = await loadPage({ width: 1920, ua: 'Mozilla/5.0 (Windows NT 10.0) Chrome/120', deviceId: 'dv_pcDev' });
  try {
    const w = p.w;
    assert.equal(gateOn(w), true, '잠금이 아니다');
    put(w, 'jgAdminId', '7777'); put(w, 'jgAdminPw', 'test-pw');
    click(w, w.document.getElementById('jgAdminGo'));
    await sleep(120);
    const s = w.JISU_LOGIN.adminSession();
    /* 2026-12-22 P0 — 7777 은 개발자(role 'dev') 세션을 유지한다(예전 adminSession 이 admin 으로 덮어쓰던 버그 수정).
       관리자 권한·기기 제한 없음은 role admin|dev 모두 허용으로 그대로다. */
    assert.ok(s && s.role === 'dev' && s.id === '7777', '7777 개발자 세션이 아니다: ' + JSON.stringify(s));
    assert.equal(gateOn(w), false, '개발자 로그인 후에도 게이트가 남아 있다');
    assert.ok(w.document.getElementById('jgAdmin').classList.contains('on'), '관리자 창이 열리지 않았다');
    assert.ok(w.JISU_LOGIN.state.adminDev === null, '개발자 로그인이 관리자 폰을 등록했다');
    /* QR 탭 */
    click(w, w.document.querySelector('[data-jg-tab="qr"]'));
    await sleep(80);
    assert.ok(w.document.querySelectorAll('[data-jg-zone]').length === 14, '구역이 14개가 아니다');
    assert.ok(w.document.getElementById('jgQrCanvas'), 'QR 캔버스가 없다');
    /* 모바일 */
    const m = await loadPage({ width: 412, ua: 'Mozilla/5.0 (iPhone; CPU iPhone OS 17_0) Mobile', deviceId: 'dv_phoneDev' });
    put(m.w, 'jgAdminId', '7777'); put(m.w, 'jgAdminPw', 'test-pw');
    click(m.w, m.w.document.getElementById('jgAdminGo'));
    await sleep(120);
    assert.ok(m.w.JISU_LOGIN.adminSession() && m.w.JISU_LOGIN.adminSession().role === 'dev' && m.w.JISU_LOGIN.adminSession().id === '7777', '모바일 7777 로그인이 안 된다');
    assert.equal(p.errors.length, 0, p.errors.join(' | '));
    assert.equal(m.errors.length, 0, m.errors.join(' | '));
    m.w.__jisuClosed = true;
  } finally { p.w.__jisuClosed = true; }
});

/* ── 5. 작업자: 구역 QR 가입 → 승인 → 로그인 유지 → 삭제 ─────────────────── */
test('작업자 — 구역 QR 가입 요청 → 관리자 승인 → 로그인, 관리자 삭제 시 즉시 로그아웃', async () => {
  const p = await loadPage({ width: 412, ua: 'Mozilla/5.0 (Linux; Android 13; SM-S918N) Mobile', url: 'https://jisu.test/POSCO-M/JISU/?zone=inbound&enroll=1', fake: makeFakeFirebase() });
  try {
    const w = p.w;
    assert.equal(w.JISU_LOGIN.gateMode(), 'enroll', '가입 요청 화면이 아니다');
    const t = cardText(w);
    assert.ok(/입고 구역 가입/.test(t), '구역 배지가 없다: ' + t);
    assert.ok(/가입 요청/.test(t), '가입 요청 제목이 없다');
    /* 2026-12-19: 카메라 촬영 제거 — 갤러리 선택 버튼·입력만 남고 capture 속성은 없다 */
    assert.ok(w.document.getElementById('jgAlb') && w.document.getElementById('jgAlbInput'), '갤러리 선택 버튼/입력이 없다');
    assert.equal(w.document.getElementById('jgCam'), null, '카메라 버튼이 남아 있다');
    assert.equal(w.document.getElementById('jgCamInput'), null, '카메라 입력이 남아 있다');
    assert.equal(w.document.querySelector('#jgAlbInput').hasAttribute('capture'), false, '갤러리 입력에 capture 속성이 있으면 안 된다');
    assert.ok(/갤러리에서 사진 선택/.test(t), '갤러리 선택 버튼 문구가 없다: ' + t);
    /* 사진 없이 신청 → 막힌다 */
    put(w, 'jgEnrollName', '김민서');
    click(w, w.document.getElementById('jgEnrollGo'));
    assert.match(w.document.getElementById('jgErr').textContent, /사진/);
    /* 사진을 붙여 신청 */
    const r = w.JISU_LOGIN.submitEnroll('김민서', 'data:image/jpeg;base64,AAAA');
    assert.ok(r.ok, '가입 요청 실패: ' + JSON.stringify(r));
    assert.equal(w.JISU_LOGIN.gateMode(), 'pending', '승인 대기 화면이 아니다');
    const key = Object.keys(w.JISU_LOGIN.state.users)[0];
    assert.equal(w.JISU_LOGIN.state.users[key].status, 'pending');

    /* 관리자 승인 → 작업자 화면이 자동으로 열린다 */
    w.JISU_LOGIN.approve(key);
    await sleep(150);
    assert.equal(w.JISU_LOGIN.gateMode(), '', '승인 후에도 게이트가 남아 있다');
    const ws = w.JISU_LOGIN.workerSession();
    assert.ok(ws && ws.name === '김민서' && ws.zone === 'inbound', '작업자 세션이 없다');
    /* 2026-12-02 수뽕 님 지시 — 상단 흰색 바 없이, 카드 아이콘 자리에 사진 · 구역명 밑에 이름 */
    assert.equal(w.document.getElementById('jgWorkerTop'), null, '상단 흰색 작업자 바가 아직 남아 있다');
    assert.ok(!w.document.body.classList.contains('jg-wtop-on'), '상단 흰색 작업자 바가 켜져 있다');
    const card = w.document.querySelector('.hotspot-wrapper.is-worker-zone .expand-card');
    assert.ok(card, '작업자 구역 카드가 없다');
    const badge = card.querySelector('.enscape-logo-badge:not(.mx-auto)') || card.querySelector('.enscape-header .enscape-logo-badge');
    assert.ok(badge && badge.classList.contains('jg-wbadge'), '카드 아이콘 자리에 작업자 사진 상자가 없다');
    const ph = badge.querySelector('img.jg-wph');
    assert.ok(ph, '아이콘 박스 안에 작업자 사진이 없다');
    assert.equal(ph.getAttribute('src'), 'data:image/jpeg;base64,AAAA', '아이콘 박스 사진이 등록한 사진이 아니다');
    assert.equal(badge.getAttribute('role'), 'button', '사진을 눌러 크게 보기(로그아웃)로 갈 수 없다');
    /* 이름은 구역명(INBOUND) 바로 아래 줄 */
    const title = card.querySelector('.enscape-title');
    assert.equal(title.textContent.trim(), 'INBOUND');
    const nameLine = title.nextElementSibling;
    assert.ok(nameLine && nameLine.classList.contains('jg-wname'), '구역명 바로 밑에 이름 줄이 없다');
    assert.equal(nameLine.textContent.trim(), '김민서');
    assert.ok(!/김민서/.test(w.document.querySelector('body > header') ? w.document.querySelector('body > header').textContent : ''), '이름이 상단 헤더에도 남아 있다');
    /* 사진을 누르면 크게 보기 창에 로그아웃 경로가 있다 */
    click(w, badge);
    await sleep(60);
    assert.ok(w.document.getElementById('jgPhoto').classList.contains('on'), '사진 크게 보기 창이 열리지 않았다');
    assert.ok(w.document.getElementById('jgPhotoLogout'), '사진 창에 로그아웃 버튼이 없다');
    click(w, w.document.getElementById('jgPhotoLogout'));
    await sleep(120);
    assert.equal(w.JISU_LOGIN.workerSession(), null, '사진 창 로그아웃이 동작하지 않았다');
    /* 로그아웃하면 카드 아이콘·제목이 원래대로 (구역 아이콘 복원, 이름 줄 없음) */
    const badge2 = card.querySelector('.enscape-logo-badge:not(.mx-auto)') || card.querySelector('.enscape-header .enscape-logo-badge');
    assert.ok(badge2 && !badge2.classList.contains('jg-wbadge'), '로그아웃 후에도 사진 상자가 남아 있다');
    assert.ok(badge2.querySelector('svg'), '로그아웃 후 구역 아이콘이 돌아오지 않았다');
    assert.equal(card.querySelector('.jg-wname'), null, '로그아웃 후에도 이름 줄이 남아 있다');

    /* 다시 승인 상태로 되돌려, 관제 삭제 → 즉시 로그아웃 확인 */
    w.JISU_LOGIN.state.users[key].status = 'approved';
    w.JISU_LOGIN.loginWorker('김민서');
    await sleep(80);
    assert.ok(w.JISU_LOGIN.workerSession(), '다시 로그인되지 않았다');

    /* 관제 삭제 → 즉시 로그아웃 */
    w.JISU_LOGIN.removeUser(key);
    await sleep(150);
    assert.equal(w.JISU_LOGIN.workerSession(), null, '삭제 후에도 로그인 상태가 남아 있다');
    assert.equal(gateOn(w), true, '삭제 후 로그인 화면으로 돌아가지 않았다');
    assert.match(cardText(w), /삭제/);
    assert.equal(p.errors.length, 0, p.errors.join(' | '));
  } finally { p.w.__jisuClosed = true; }
});

test('작업자 — 전체 대시보드 주소로 들어오면 자기 구역으로 보낸다', async () => {
  const p = await loadPage({
    width: 412, ua: 'Mozilla/5.0 (Linux; Android 13) Mobile', fake: makeFakeFirebase(),
    server: { 'jisu/auth_users/u_test': { name: '김민서', zone: 'pitch', status: 'approved', at: 1 } },
    localSeed: {
      'jisu-worker-session-v1': { key: 'u_test', name: '김민서', zone: 'pitch', at: 1 },
      'jisu-auth-users-v1': { u_test: { name: '김민서', zone: 'pitch', status: 'approved', at: 1 } }
    }
  });
  try {
    assert.equal(p.w.JISU_LOGIN.state.redirectedTo, 'pitch', '구역으로 보내지 않았다');
    assert.equal(gateOn(p.w), true, '대시보드가 열렸다');
    assert.equal(p.errors.length, 0, p.errors.join(' | '));
  } finally { p.w.__jisuClosed = true; }
});

/* ── 6. QR — 구역별 가입 주소 · 실제 QR 모듈 ─────────────────────────────── */
test('QR — 구역마다 ?zone=…&enroll=1 주소가 다르고, QR 모듈(파인더·타이밍)이 만들어진다', async () => {
  const p = await loadPage({ width: 1920, ua: 'Mozilla/5.0 (Windows NT 10.0) Chrome/120' });
  try {
    const w = p.w, J = w.JISU_LOGIN;
    const a = J.enrollUrl('outbound'), b = J.enrollUrl('production-h');
    assert.match(a, /zone=outbound&enroll=1/);
    assert.match(b, /zone=production-h&enroll=1/);
    assert.notEqual(a, b);
    assert.equal(J.ZONES.length, 14);
    const q = J.qrMatrix(a);
    assert.ok(q, 'QR을 만들지 못했다');
    const n = q.getModuleCount();
    assert.ok(n >= 21, 'QR 모듈 수가 이상하다: ' + n);
    /* 파인더 패턴 3곳 (7×7) */
    const finder = (r0, c0) => {
      let ok = true;
      for (let r = 0; r < 7; r++) for (let c = 0; c < 7; c++) {
        const want = (r === 0 || r === 6 || c === 0 || c === 6 || (r >= 2 && r <= 4 && c >= 2 && c <= 4)) ? 1 : 0;
        if (q.isDark(r0 + r, c0 + c) !== !!want) ok = false;
      }
      return ok;
    };
    assert.ok(finder(0, 0) && finder(0, n - 7) && finder(n - 7, 0), 'QR 파인더 패턴이 없다');
    /* 타이밍 패턴: 6행이 한 칸씩 교대 */
    let alt = true;
    for (let c = 8; c < n - 8; c++) if (q.isDark(6, c) === q.isDark(6, c + 1)) alt = false;
    assert.ok(alt, 'QR 타이밍 패턴이 없다');
    assert.equal(p.errors.length, 0, p.errors.join(' | '));
  } finally { p.w.__jisuClosed = true; }
});

/* ── 7. 영구 로그인 · 로그아웃 ───────────────────────────────────────────── */
test('영구 로그인 — 관리자로 한 번 로그인하면 새로 열어도 게이트 없이 대시보드', async () => {
  const p = await loadPage({
    width: 1920, ua: 'Mozilla/5.0 (Windows NT 10.0) Chrome/120',
    localSeed: { 'jisu-admin-session-v1': { role: 'dev', id: '7777', sid: 'dv_1', device: 'desktop', at: 1 } }
  });
  try {
    assert.equal(gateOn(p.w), false, '저장된 로그인으로 열리지 않는다');
    assert.ok(!p.w.document.documentElement.classList.contains('jg-pending-lock'));
    /* 로그아웃 → 다시 게이트 */
    p.w.JISU_LOGIN.openPanel();
    click(p.w, p.w.document.getElementById('jgLogout'));
    await sleep(80);
    assert.equal(p.w.JISU_LOGIN.adminSession(), null);
    assert.equal(gateOn(p.w), true, '로그아웃 후 게이트가 없다');
    assert.equal(p.errors.length, 0, p.errors.join(' | '));
  } finally { p.w.__jisuClosed = true; }
});

/* ── 8. 헤더 로그인 버튼 · 대기 배지 ────────────────────────────────────── */
test('상단 로그인 버튼 — 로그인 상태면 관리자 창, 대기 요청 수가 빨간 배지로 보인다', async () => {
  const p = await loadPage({
    width: 1920, ua: 'Mozilla/5.0 (Windows NT 10.0) Chrome/120', fake: makeFakeFirebase(),
    server: {
      'jisu/auth_users/u_a': { name: '김종익', zone: 'packaging', status: 'pending', at: 1 },
      'jisu/auth_users/u_b': { name: '김민서', zone: 'pitch', status: 'pending', at: 2 }
    },
    localSeed: {
      'jisu-admin-session-v1': { role: 'dev', id: '7777', sid: 'dv_1', device: 'desktop', at: 1 },
      'jisu-auth-users-v1': { u_a: { name: '김종익', zone: 'packaging', status: 'pending', at: 1 }, u_b: { name: '김민서', zone: 'pitch', status: 'pending', at: 2 } }
    }
  });
  try {
    const w = p.w;
    const btn = w.document.getElementById('loginBtn');
    assert.ok(btn, '로그인 버튼이 없다');
    const badge = btn.querySelector('.jg-badge');
    assert.ok(badge && badge.classList.contains('on'), '대기 배지가 없다');
    assert.equal(badge.textContent, '2', '배지 숫자가 다르다: ' + badge.textContent);
    assert.match(w.document.getElementById('jgStyle').textContent, /#loginLabel\{display:inline/);
    click(w, btn);
    assert.ok(w.document.getElementById('jgAdmin').classList.contains('on'), '관리자 창이 열리지 않았다');
    assert.equal(p.errors.length, 0, p.errors.join(' | '));
  } finally { p.w.__jisuClosed = true; }
});

/* ── 9. 폴백 — 사진이 없거나(JISU·7777) 작업자가 아니면 기존 구역 아이콘이 그대로 ───────── */
test('폴백 — 로그인 전 작업자 화면은 구역 아이콘과 제목만 (이름 줄·사진 상자 없음)', async () => {
  const p = await loadPage({ width: 412, ua: 'Mozilla/5.0 (Linux; Android 13; SM-S918N) Mobile', url: 'https://jisu.test/POSCO-M/JISU/?zone=inbound' });
  try {
    const w = p.w;
    const card = w.document.querySelector('.hotspot-wrapper.is-worker-zone .expand-card');
    assert.ok(card, '작업자 구역 카드가 없다');
    assert.equal(card.querySelector('.jg-wname'), null, '로그인 전인데 이름 줄이 있다');
    const badge = card.querySelector('.enscape-header .enscape-logo-badge');
    assert.ok(badge && !badge.classList.contains('jg-wbadge'), '로그인 전인데 사진 상자가 있다');
    assert.ok(badge.querySelector('svg'), '구역 아이콘이 사라졌다');
    assert.equal(w.document.getElementById('jgWorkerTop'), null, '상단 흰색 바가 만들어졌다');
    assert.equal(p.errors.length, 0, p.errors.join(' | '));
  } finally { p.w.__jisuClosed = true; }
});

/* ── 10. 자기 구역 카드에만 — 승인 작업자가 다른 구역 주소를 열면 그 카드는 그대로 ───────── */
test('자기 구역 카드에만 사진·이름 — 입고 작업자가 ?zone=outbound 를 열면 출고 카드는 구역 아이콘 그대로', async () => {
  const photo = 'data:image/jpeg;base64,BBBB';
  const p = await loadPage({
    width: 412, ua: 'Mozilla/5.0 (Linux; Android 13; SM-S918N) Mobile',
    url: 'https://jisu.test/POSCO-M/JISU/?zone=outbound',
    localSeed: {
      'jisu-worker-session-v1': { key: 'u_kim', name: '김민서', zone: 'inbound', at: 1 },
      'jisu-auth-users-v1': { u_kim: { name: '김민서', zone: 'inbound', photo, status: 'approved', at: 1 } }
    }
  });
  try {
    const w = p.w;
    const card = w.document.querySelector('.hotspot-wrapper.is-worker-zone .expand-card');
    assert.ok(card, '출고 작업자 카드가 없다');
    assert.equal(card.querySelector('.jg-wname'), null, '다른 구역 카드에 이름이 붙었다');
    const badge = card.querySelector('.enscape-header .enscape-logo-badge');
    assert.ok(badge && !badge.classList.contains('jg-wbadge'), '다른 구역 카드에 사진이 붙었다');
    assert.ok(badge.querySelector('svg'), '출고 구역 아이콘이 사라졌다');
    assert.equal(p.errors.length, 0, p.errors.join(' | '));
  } finally { p.w.__jisuClosed = true; }
});
