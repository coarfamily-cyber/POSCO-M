// 실행: NODE_PATH=<jsdom 설치 경로> node --test tests/login-modal-20261129.test.js
//        (개별 실행: NODE_PATH=<jsdom 설치 경로> node tests/login-modal-20261129.test.js JISU/index.html)
// 2026-11-29 수뽕 님 지시 — "[#32287] 4번은 배포까지 해줘 아이디 비번은 아직등록못하게 하고
//                            데스크탑 로그인은 한개아이디 밖에 못하게"
//   ④ 시안(밝은 프로스트 글래스 관리자 로그인 카드)을 상단 오른쪽 👤 로그인 버튼에 연결한 회귀 검사.
//   · 기존 대시보드는 잠기지 않는다(JISU_AUTH_GATE 꺼짐 그대로, 처음부터 로그인 화면이 뜨지 않는다)
//   · 데스크탑(>900px): 카드가 열리고, ✕·배경 클릭·ESC 로 닫힌다
//   · 아이디 + 비밀번호(눈 아이콘 토글) + 검정 알약 '로그인'
//   · 가입·등록 버튼/링크 없음, 하단 문구 '관리자 단일 계정 전용 · 계정 등록/연동 준비 중'
//   · 로그인을 눌러도 실제 Firebase Auth 등록/변경 없이 안내 문구만 표시
//   · 모바일(≤900px)은 예전 👤 이름 로그인 창 그대로
// 회귀 테스트 — jsdom + 가짜 Firebase + 가짜 IndexedDB. 네트워크·운영 DB·푸시 서버로 나가지 않는다.
const fs = require('fs');
const path = require('path');
const assert = require('assert/strict');
const { test } = require('node:test');
const { JSDOM, VirtualConsole } = require('jsdom');
const { makeFakeFirebase } = require('./integration/fakefb');

const ROOT = path.join(__dirname, '..');
const FILE = process.argv[2] && !process.argv[2].endsWith('.test.js') ? process.argv[2] : path.join(ROOT, 'JISU', 'index.html');
const html = fs.readFileSync(FILE, 'utf8');
const sleep = ms => new Promise(r => setTimeout(r, ms));

const NOTE = '관리자 단일 계정 전용 · 계정 등록/연동 준비 중';
const NOT_READY = '아직 관리자 계정이 연결되지 않았습니다. (단일 계정 연동 준비 중)';

const opened = [];
function softClose(w) {
  try { w.__jisuClosed = true; } catch (_) { }
  try { (w.__jisuTimers || new Set()).forEach(id => { try { w.clearTimeout(id); w.clearInterval(id); } catch (_) { } }); } catch (_) { }
  try { (w.__jisuTimers || new Set()).clear(); } catch (_) { }
}
if (typeof test.after === 'function') test.after(async () => {
  opened.forEach(softClose); await sleep(200);
  opened.forEach(w => { try { w.close(); } catch (_) { } }); await sleep(300);
});

/* matchMedia 는 min-width / max-width 만 실제 폭으로 계산한다 (이 페이지는 그 두 가지만 쓴다) */
function mm(w, q) {
  const min = /min-width:\s*(\d+)px/.exec(q || '');
  const max = /max-width:\s*(\d+)px/.exec(q || '');
  let m = true;
  if (min) m = m && w.innerWidth >= Number(min[1]);
  if (max) m = m && w.innerWidth <= Number(max[1]);
  return {
    matches: m, media: q || '', onchange: null,
    addListener() { }, removeListener() { }, addEventListener() { }, removeEventListener() { },
    dispatchEvent() { return false; }
  };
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
      if (opt.width) { try { Object.defineProperty(w, 'innerWidth', { value: opt.width, configurable: true, writable: true }); } catch (_) { } }
      w.firebase = fake.firebase;
      w.indexedDB = fidb.indexedDB;
      ['IDBKeyRange', 'IDBObjectStore', 'IDBIndex', 'IDBCursor', 'IDBCursorWithValue', 'IDBDatabase', 'IDBTransaction', 'IDBRequest', 'IDBOpenDBRequest', 'IDBFactory', 'IDBVersionChangeEvent'].forEach(n => { if (fidb[n]) w[n] = fidb[n]; });
      w.alert = () => { }; w.confirm = () => true;
      w.matchMedia = q => mm(w, q);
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
  await sleep(opt.wait || 1700);
  return { w: dom.window, errors };
}

const ovEl = w => w.document.getElementById('jisuAdmLogin');
const isShown = (w, el) => !!el && !el.hidden && w.getComputedStyle(el).display !== 'none';
const click = (w, el) => el.dispatchEvent(new w.MouseEvent('click', { bubbles: true, cancelable: true }));
const esc = w => w.document.dispatchEvent(new w.KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true }));

/* ─────────────── 1. 카드가 있고, 처음에는 닫혀 있으며, 대시보드는 잠기지 않는다 ─────────────── */
test('관리자 로그인 카드가 마크업에 있고 처음엔 닫혀 있다 — 대시보드는 잠그지 않는다', async () => {
  const p = await loadPage({ width: 1920 });
  try {
    const w = p.w, doc = w.document, ov = ovEl(w);
    assert.ok(ov, '#jisuAdmLogin 카드가 없다');
    assert.equal(ov.hidden, true, '처음부터 로그인 카드가 떠 있다');
    assert.equal(isShown(w, ov), false, '로그인 카드가 화면에 보인다');
    /* 게이트는 꺼진 상태 — 기존 대시보드 기능을 그대로 쓴다 */
    assert.notEqual(w.JISU_AUTH_GATE, true, 'JISU_AUTH_GATE 가 켜져 대시보드가 잠겼다');
    const map = doc.getElementById('mapStage');
    assert.ok(map, '지도(#mapStage)가 없다');
    assert.notEqual(w.getComputedStyle(map).display, 'none', '지도가 가려져 있다');
    /* 예전 이름 로그인 창도 그대로 있고 닫혀 있다 */
    const nameModal = doc.getElementById('loginModal');
    assert.ok(nameModal, '작업자 이름 로그인 창이 사라졌다');
    assert.equal(nameModal.hidden, true);
    assert.equal(p.errors.length, 0, p.errors.join(' | '));
  } finally { softClose(p.w); }
});

/* ─────────────── 2. 문구·구성 — 시안 ④ 그대로 (단일 계정 · 가입/등록 없음) ─────────────── */
test('카드 문구·구성: HS 로고 + 제목 + 부제 + 아이디/비밀번호 + 검정 로그인 + 하단 안내, 가입·등록 링크 없음', async () => {
  const p = await loadPage({ width: 1920 });
  try {
    const w = p.w, doc = w.document, ov = ovEl(w);
    const title = doc.getElementById('admLoginTitle');
    const sub = doc.getElementById('admLoginSub');
    assert.equal(title.textContent.trim(), '지수 통합 관제 상황실');
    assert.equal(sub.textContent.trim(), 'POSCO-M · 관리자 로그인 (단일 계정)');
    const logo = ov.querySelector('.adm-logo');
    assert.ok(logo && /hs-logo\.png/.test(logo.getAttribute('src') || ''), 'HS 로고가 없다');
    /* 입력칸 2개: 아이디(text) + 비밀번호(password) */
    const id = doc.getElementById('admId'), pw = doc.getElementById('admPw');
    assert.ok(id && id.type === 'text', '아이디 입력칸이 없다');
    assert.ok(pw && pw.type === 'password', '비밀번호 입력칸이 없다');
    assert.ok(ov.querySelector('.adm-lb[for="admId"]'), '아이디 라벨이 없다');
    assert.ok(ov.querySelector('.adm-lb[for="admPw"]'), '비밀번호 라벨이 없다');
    assert.ok(doc.getElementById('admPwEye'), '비밀번호 눈 아이콘 토글이 없다');
    /* 진한 검정 알약 로그인 */
    const go = doc.getElementById('admLoginGo');
    assert.equal(go.textContent.trim(), '로그인');
    assert.match(w.getComputedStyle(go).backgroundColor, /rgb\(15,\s*23,\s*42\)/, '로그인 버튼이 진한 검정(#0f172a)이 아니다: ' + w.getComputedStyle(go).backgroundColor);
    assert.match(w.getComputedStyle(go).borderRadius, /999|50%/, '로그인 버튼이 알약형이 아니다: ' + w.getComputedStyle(go).borderRadius);
    /* 하단 안내 문구 */
    assert.equal(ov.querySelector('.adm-foot').textContent.trim(), NOTE);
    /* 가입·등록 버튼/링크 없음 — "아이디 비번은 아직 등록 못 하게" */
    assert.equal(ov.querySelectorAll('a').length, 0, '카드 안에 링크(a)가 있다');
    const txt = ov.textContent.replace(/\s+/g, ' ');
    ['회원가입', 'QR로 가입하기', '가입하기', '가입 요청', '계정 만들기', '등록하기'].forEach(bad => {
      assert.ok(!txt.includes(bad), '카드에 금지된 가입·등록 문구가 있다: ' + bad);
    });
    assert.equal(ov.querySelectorAll('input[type="file"]').length, 0, '사진·파일 등록 칸이 있다');
    assert.equal(p.errors.length, 0, p.errors.join(' | '));
  } finally { softClose(p.w); }
});

/* ─────────────── 3. 데스크탑에서 👤 로그인 버튼 → 카드가 화면 가운데에 열린다 ─────────────── */
test('데스크탑(1920) 👤 로그인 버튼을 누르면 카드가 화면 가운데 모달로 열린다 (예전 이름 창은 열리지 않는다)', async () => {
  const p = await loadPage({ width: 1920 });
  try {
    const w = p.w, doc = w.document, ov = ovEl(w);
    const btn = doc.getElementById('loginBtn');
    assert.ok(btn, '상단 로그인 버튼이 없다');
    assert.equal(btn.title, '관리자 로그인 (단일 계정)', '데스크탑 버튼 설명이 관리자 로그인이 아니다: ' + btn.title);
    click(w, btn);
    assert.equal(isShown(w, ov), true, '카드가 열리지 않았다');
    assert.equal(doc.getElementById('loginModal').hidden, true, '예전 이름 로그인 창이 함께 열렸다');
    /* 화면 전체를 덮는 고정 레이어 + 가운데 정렬 + 다른 확대창보다 위 */
    const cs = w.getComputedStyle(ov);
    assert.equal(cs.position, 'fixed');
    assert.equal(cs.display, 'flex');
    assert.equal(cs.alignItems, 'center');
    assert.equal(cs.justifyContent, 'center');
    assert.ok(Number(cs.zIndex) >= 9300, '다른 창보다 위에 뜨지 않는다: z=' + cs.zIndex);
    /* 지도 확대창(map-modals) 규칙에 끼어 지도 안으로 갇히지 않는다 */
    assert.ok(!/map-modals[^{]*\{[^}]*#jisuAdmLogin/.test(html), '카드가 지도 확대창 규칙에 들어가 있다');
    /* ✕ 버튼은 카드 안 다른 요소(브랜드 줄)보다 위에 있어야 실제로 눌린다 (격리 Chromium 에서 확인한 겹침) */
    assert.ok(/\.adm-close\{[^}]*z-index:3/.test(html), '✕ 닫기 버튼이 브랜드 줄에 가려진다 (z-index 없음)');
    /* 카드는 524px 밝은 글래스 */
    const card = ov.querySelector('.adm-card');
    const ccs = w.getComputedStyle(card);
    assert.match(ccs.borderRadius, /28px/, '카드 둥근 모서리가 28px 가 아니다: ' + ccs.borderRadius);
    /* jsdom 은 backdrop-filter 계산값을 주지 않는다 → 규칙 원문으로 확인 */
    assert.ok(/\.adm-card\{[^}]*backdrop-filter:blur\(38px\)/.test(html), '카드에 프로스트 글래스(backdrop-filter blur)가 없다');
    assert.match(ccs.boxShadow, /rgba?\(/, '카드 그림자가 없다');
    assert.equal(p.errors.length, 0, p.errors.join(' | '));
  } finally { softClose(p.w); }
});

/* ─────────────── 4. 닫기 3가지: ✕ / 배경 클릭 / ESC ─────────────── */
test('카드 닫기: 우측 상단 ✕ · 배경 클릭 · ESC 모두 동작한다', async () => {
  const p = await loadPage({ width: 1920 });
  try {
    const w = p.w, doc = w.document, ov = ovEl(w), btn = doc.getElementById('loginBtn');
    /* ✕ */
    click(w, btn); assert.equal(isShown(w, ov), true);
    click(w, doc.getElementById('admLoginClose'));
    assert.equal(isShown(w, ov), false, '✕ 로 닫히지 않았다');
    /* 배경(오버레이) 클릭 */
    click(w, btn); assert.equal(isShown(w, ov), true);
    click(w, ov);
    assert.equal(isShown(w, ov), false, '배경 클릭으로 닫히지 않았다');
    /* 카드 안을 눌러도 닫히지 않는다 */
    click(w, btn); assert.equal(isShown(w, ov), true);
    click(w, ov.querySelector('.adm-card'));
    assert.equal(isShown(w, ov), true, '카드 안을 눌렀는데 닫혔다');
    /* ESC */
    esc(w);
    assert.equal(isShown(w, ov), false, 'ESC 로 닫히지 않았다');
    /* 비밀번호 칸에 커서가 있어도 ESC 로 닫힌다 */
    click(w, btn);
    const pw = doc.getElementById('admPw');
    pw.dispatchEvent(new w.KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true }));
    assert.equal(isShown(w, ov), false, '입력칸에서 ESC 로 닫히지 않았다');
    assert.equal(p.errors.length, 0, p.errors.join(' | '));
  } finally { softClose(p.w); }
});

/* ─────────────── 5. 비밀번호 눈 아이콘 토글 ─────────────── */
test('비밀번호 눈 아이콘으로 보기/가리기 토글 (aria-pressed·type)', async () => {
  const p = await loadPage({ width: 1920 });
  try {
    const w = p.w, doc = w.document, ov = ovEl(w);
    click(w, doc.getElementById('loginBtn'));
    const pw = doc.getElementById('admPw'), eye = doc.getElementById('admPwEye');
    assert.equal(pw.type, 'password');
    pw.value = 'Admin!234';
    click(w, eye);
    assert.equal(pw.type, 'text', '눈 아이콘을 눌러도 비밀번호가 보이지 않는다');
    assert.equal(eye.getAttribute('aria-pressed'), 'true');
    assert.equal(eye.getAttribute('aria-label'), '비밀번호 가리기');
    click(w, eye);
    assert.equal(pw.type, 'password', '다시 눌러도 가려지지 않는다');
    assert.equal(eye.getAttribute('aria-pressed'), 'false');
    /* 다시 열면 항상 가려진 상태로 돌아온다 */
    click(w, eye); assert.equal(pw.type, 'text');
    click(w, doc.getElementById('loginBtn'));   /* 이미 열려 있으면 그대로 */
    esc(w); click(w, doc.getElementById('loginBtn'));
    assert.equal(isShown(w, ov), true);
    assert.equal(pw.type, 'password', '다시 열었는데 비밀번호가 보이는 상태로 남아 있다');
    assert.equal(p.errors.length, 0, p.errors.join(' | '));
  } finally { softClose(p.w); }
});

/* ─────────────── 6. 로그인 버튼 — 실제 등록·변경 없이 안내만 ─────────────── */
test('로그인을 눌러도 계정 등록·변경을 시도하지 않고, 카드 안에 안내 문구만 띄운다', async () => {
  const p = await loadPage({ width: 1920 });
  try {
    const w = p.w, doc = w.document, ov = ovEl(w);
    click(w, doc.getElementById('loginBtn'));
    const msg = doc.getElementById('admLoginMsg');
    assert.equal(msg.hidden, true, '누르기 전부터 안내가 떠 있다');
    /* 이 시점 이후 firebase.auth() 호출이 없어야 한다 (실제 로그인·등록 시도 금지) */
    const auth0 = w.firebase.auth;
    let authCalls = 0;
    w.firebase.auth = function () { authCalls++; return auth0.apply(this, arguments); };
    const before = { hrefRoom: w.location.href, keys: Object.keys(w.localStorage).sort().join(',') };
    doc.getElementById('admId').value = 'admin';
    doc.getElementById('admPw').value = 'pw';
    click(w, doc.getElementById('admLoginGo'));
    assert.equal(authCalls, 0, '로그인 버튼이 Firebase Auth 를 호출했다');
    assert.equal(msg.hidden, false, '안내 문구가 표시되지 않았다');
    assert.equal(msg.textContent.trim(), NOT_READY);
    assert.ok(ov.contains(msg), '안내 문구가 카드 밖에 있다');
    assert.equal(w.location.href, before.hrefRoom, '다른 화면으로 이동했다');
    assert.equal(Object.keys(w.localStorage).sort().join(','), before.keys, '로그인 버튼이 저장소를 바꿨다');
    /* 빈 칸으로 눌러도 같은 안내 (등록 화면으로 넘어가지 않는다) */
    doc.getElementById('admId').value = ''; doc.getElementById('admPw').value = '';
    click(w, doc.getElementById('admLoginGo'));
    assert.equal(msg.textContent.trim(), NOT_READY);
    /* ❌ 로 닫으면 안내도 지워진다 */
    click(w, doc.getElementById('admLoginClose'));
    assert.equal(msg.hidden, true, '닫은 뒤 안내 문구가 남아 있다');
    esc(w);
    assert.equal(p.errors.length, 0, p.errors.join(' | '));
  } finally { softClose(p.w); }
});

/* ─────────────── 7. 모바일(≤900px)은 예전 👤 이름 로그인 그대로 ─────────────── */
test('모바일(412·900)에서는 👤 버튼이 예전 작업자 이름 로그인 창을 연다 (관리자 카드는 열리지 않는다)', async () => {
  for (const width of [412, 900]) {
    const p = await loadPage({ width });
    try {
      const w = p.w, doc = w.document, ov = ovEl(w);
      const btn = doc.getElementById('loginBtn');
      assert.equal(btn.title, '작업자 로그인', width + 'px 버튼 설명: ' + btn.title);
      click(w, btn);
      assert.equal(doc.getElementById('loginModal').hidden, false, width + 'px 에서 이름 로그인 창이 열리지 않았다');
      assert.equal(isShown(w, ov), false, width + 'px 에서 관리자 카드가 열렸다');
      click(w, doc.getElementById('loginCancel'));
      /* 데스크탑에서 열어 둔 카드는 모바일 폭으로 줄면 닫힌다 */
      Object.defineProperty(w, 'innerWidth', { value: 1920, configurable: true });
      w.dispatchEvent(new w.Event('resize'));
      click(w, btn);
      assert.equal(isShown(w, ov), true, '넓은 폭에서 카드가 열리지 않았다');
      Object.defineProperty(w, 'innerWidth', { value: 412, configurable: true });
      w.dispatchEvent(new w.Event('resize'));
      assert.equal(isShown(w, ov), false, '폭이 줄어도 관리자 카드가 남아 있다');
      assert.equal(p.errors.length, 0, width + 'px: ' + p.errors.join(' | '));
    } finally { softClose(p.w); }
  }
});

/* ─────────────── 8. 아이디는 대문자로 바뀌지 않는다 (전역 대문자 변환 예외) ─────────────── */
test('아이디·비밀번호 입력칸은 전역 대문자 변환에서 빠진다 (admin → admin)', async () => {
  const p = await loadPage({ width: 1920 });
  try {
    const w = p.w, doc = w.document;
    click(w, doc.getElementById('loginBtn'));
    const id = doc.getElementById('admId'), pw = doc.getElementById('admPw');
    id.value = 'admin';
    id.dispatchEvent(new w.Event('input', { bubbles: true }));
    assert.equal(id.value, 'admin', '아이디가 대문자로 바뀌었다: ' + id.value);
    pw.value = 'pwTest';
    pw.dispatchEvent(new w.Event('input', { bubbles: true }));
    assert.equal(pw.value, 'pwTest', '비밀번호가 대문자로 바뀌었다: ' + pw.value);
    assert.equal(p.errors.length, 0, p.errors.join(' | '));
  } finally { softClose(p.w); }
});
