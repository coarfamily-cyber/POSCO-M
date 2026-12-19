// 2026-12-18 지수 대시보드 — 반응형(데스크탑+모바일) 로그인/스플래시 V2(#jgSplashV2) 회귀 테스트
//   · 새 방문자: 스플래시(안전이 최고. · 캐릭터 3종 · 점 5개 · 크림 링 로그인 버튼)가 덮고,
//     버튼을 누르면 걷혀 기존 로그인 입력창이 열린다. (2026-12-18: OS 스플래시와 겹치는 HS 로고 제거)
//   · 기로그인 재방문자: 2초(2000ms) 뒤 저절로 걷힌다.
//   · ?kiosk=1(공장 화면) · ?enroll=1(구역 QR 가입) 은 스플래시 없이 기존 흐름이 즉시 열린다.
//   · 인증·세션·Firebase 토큰 로직(POST /api/session · adminSession · workerSession · jg-locked)은 그대로.
//   실행: NODE_PATH=<jsdom 경로> node --test tests/login-splash-v2-20261218.test.js
//   네트워크·운영 DB·푸시로 나가지 않는다 (가짜 Firebase + localStorage).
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
  await sleep(120);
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
  vc.on('jsdomError', e => { const m = String(e.message || e); if (!envOnly(m)) errors.push('jsdom: ' + m.slice(0, 240)); });
  vc.on('error', (...a) => errors.push('error: ' + a.map(String).join(' ').slice(0, 240)));
  const fidb = require('fake-indexeddb');
  const fake = makeFakeFirebase();
  const dom = new JSDOM(INDEX, {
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
      w.fetch = (url) => Promise.resolve({ ok: true, status: 200, json: () => Promise.resolve({}), text: () => Promise.resolve('') });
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
  return { w, errors };
}

const $ = id => id;
const splash = w => w.document.getElementById('jgSplashV2');
const gateOn = w => { const g = w.document.getElementById('jgGate'); return !!g && g.classList.contains('on'); };
const click = (w, el) => { assert.ok(el, '요소가 없다'); el.dispatchEvent(new w.MouseEvent('click', { bubbles: true, cancelable: true })); };
const chSrc = w => [...w.document.querySelectorAll('#jgSplashV2 .jsv2-ch')].map(i => i.getAttribute('src'));

const POOL = [
  './assets/chief-terrier.webp',
  './assets/zone-outbound.webp',
  './assets/zone-inbound.webp',
  './assets/zone-production.webp',
  './assets/zone-packaging.webp',
  './assets/zone-packaging-d.webp',
  './assets/zone-pitch.webp',
  './assets/zone-environment.webp',
  './assets/peeking-cat.webp'
];

/* ── 1. 정적: 캐시 버스팅 · 사양 ───────────────────────────────────────────── */
test('① index.html — login-gate.js?v=202612200030 (페이지 빌드 꼬리표·다른 에셋은 그대로)', () => {
  const tags = INDEX.match(/<script src="\.\/login-gate\.js\?v=(\d{12})"><\/script>/g) || [];
  assert.equal(tags.length, 1, 'login-gate.js 스크립트 태그가 하나가 아니다: ' + tags);
  assert.ok(tags[0].includes('?v=202612200030'), 'login-gate.js 캐시 버스팅이 202612192250 이 아니다: ' + tags[0]);
  assert.ok(INDEX.includes('<meta name="jisu-build" content="202612161040">'), '페이지 빌드 꼬리표가 바뀌었다(이번 배포는 login-gate.js 만 올린다)');
  assert.ok(INDEX.includes('<script src="./auth.js?v=202612161040"></script>'), 'auth.js 꼬리표가 바뀌었다');
});

test('② login-gate.js — V2 사양(HS 로고 없음 · 안전이 최고. 18px/800 · 9종 풀 · Fisher-Yates · 점 5개 · 2000ms · safe-area · 데스크탑 901px)', () => {
  assert.ok(GATE.includes("el.id = 'jgSplashV2'"), '#jgSplashV2 DOM 이 없다');
  assert.ok(GATE.includes("var JSV2_DURATION_MS = 2000;"), '2초(2000ms) 상수가 없다');
  const splashSrc = GATE.slice(GATE.indexOf('function ensureSplashV2('), GATE.indexOf('function dismissSplashV2('));
  assert.ok(splashSrc.length > 1000, 'ensureSplashV2 본문을 찾지 못했다');
  assert.equal(splashSrc.includes('hs-logo-clear'), false, '스플래시 안에 HS 로고가 남아 있다(OS 스플래시와 중복)');
  assert.equal(splashSrc.includes('jsv2-wm'), false, '스플래시 안에 .jsv2-wm(HS 로고 감싸개)이 남아 있다');
  assert.equal(GATE.includes('.jsv2-wm'), false, '.jsv2-wm 스타일이 남아 있다');
  assert.ok(splashSrc.includes('#jgSplashV2 .jsv2-copy{text-align:center;margin-bottom:30px;}'), 'jsv2-copy margin-bottom 30px 가 아니다');
  assert.ok(splashSrc.includes('#jgSplashV2 .jsv2-sub{font-size:18px;line-height:1.35;font-weight:800;color:#18181b;letter-spacing:-.025em;margin:0;}'), 'jsv2-sub 가 새 사양(18px/1.35/800/#18181b/-.025em)이 아니다');
  assert.ok(!splashSrc.includes('hs-logo.png'), '네이비 HS 로고가 섞여 있다');
  assert.ok(GATE.includes('안전이 최고.'), '서브 문구가 없다');
  assert.ok(GATE.includes("background:#f6f5f2"), '오프화이트(#f6f5f2) 배경이 아니다');
  assert.ok(GATE.includes('linear-gradient(180deg,#ede9dd 0%,#e4dfd0 100%)'), '크림 링(CTA halo)이 없다');
  assert.ok(GATE.includes('background:#09090b'), '블랙 필 버튼이 없다');
  assert.ok(GATE.includes('jsv2Blink'), '깜빡이는 눈 애니메이션이 없다');
  assert.ok(GATE.includes('env(safe-area-inset-top,0px)') && GATE.includes('env(safe-area-inset-bottom,0px)'), 'safe-area 여백이 없다');
  assert.ok(GATE.includes('@media (min-width:901px)'), '데스크탑(>900px) 레이아웃이 없다');
  assert.ok(GATE.includes('prefers-reduced-motion:reduce'), '움직임 최소화 대응이 없다');
  assert.ok(/function jsv2Shuffle\(arr\) \{/.test(GATE) && GATE.includes('Math.floor(Math.random() * (i + 1))'), 'Fisher-Yates 셔플이 없다');
  POOL.forEach(src => assert.ok(GATE.includes("'" + src + "' + v"), '캐릭터 풀에 ' + src + ' 가 없다'));
  assert.equal((GATE.match(/'\.\/assets\/[\w\-]+\.webp' \+ v/g) || []).length, 9, '캐릭터 풀이 9종이 아니다');
  assert.equal((GATE.match(/class="jsv2-dot[ "]/g) || []).length, 5, '점이 5개가 아니다');
});

test('③ 인증·세션 로직은 그대로 — POST /api/session · adminSession · workerSession · jg-locked', () => {
  /* 202612161040 판과 같은 줄 수 (V2 주석에서 이름을 한 번씩 더 부른 것 +1 · 2026-12-20 대근·지원 초대 승인 decideTempZoneRequest +1) */
  const counts = { '/api/session': 7, 'adminSession(': 15, 'workerSession(': 8, 'jg-locked': 5, 'setAdminSession(': 5, 'clearAdminSession(': 5 };
  Object.keys(counts).forEach(pat => {
    assert.equal((GATE.split(pat).length - 1), counts[pat], pat + ' 횟수가 달라졌다 — 인증 로직이 바뀌었다');
  });
  assert.ok(/function doAdminLogin\(/.test(GATE) && /function doWorkerLogin\(/.test(GATE), '로그인 함수가 없다');
  assert.ok(GATE.includes("SESSION_API"), 'POST /api/session 경로 상수가 없다');
  /* 스플래시는 화면만 덮는다 — 인증 함수 사이나 hideGate 의 잠금 해제 줄은 건드리지 않았다 */
  assert.ok(/document\.documentElement\.classList\.remove\('jg-locked'\);[\s\S]{0,80}dismissSplashV2\(JSV2_DURATION_MS\);/.test(GATE), 'hideGate 가 2초 뒤 스플래시를 걷지 않는다');
});

/* ── 2. 동작: 새 방문자 ───────────────────────────────────────────────────── */
test('④ 새 방문자(PC 1440) — 스플래시가 뜨고, 로그인 버튼을 누르면 걷혀 기존 입력창이 열린다', async () => {
  const p = await loadPage({ width: 1440, ua: 'Mozilla/5.0 (Windows NT 10.0) Chrome/120' });
  try {
    const w = p.w;
    const el = splash(w);
    assert.ok(el, '스플래시(#jgSplashV2)가 없다');
    assert.equal(el.getAttribute('data-jgv2'), '1');
    assert.equal(el.className, '');
    const imgs = chSrc(w);
    assert.equal(imgs.length, 3, '캐릭터 3종이 아니다');
    assert.equal(new Set(imgs).size, 3, '같은 캐릭터가 두 번 나온다: ' + imgs);
    imgs.forEach(s => assert.ok(POOL.some(p0 => s.startsWith(p0)), '풀에 없는 캐릭터: ' + s));
    assert.equal(w.document.querySelector('#jgSplashV2 .jsv2-wm'), null, '스플래시에 HS 로고(.jsv2-wm)가 남아 있다');
    assert.equal(w.document.querySelectorAll('#jgSplashV2 img').length, 3, '스플래시 그림은 캐릭터 3종뿐이어야 한다(HS 로고 없음)');
    assert.equal(w.document.querySelector('#jgSplashV2 .jsv2-copy').textContent.trim(), '안전이 최고.');
    assert.equal(w.document.querySelector('#jgSplashV2 .jsv2-sub').textContent, '안전이 최고.');
    assert.equal(w.document.querySelector('#jsv2LoginBtn').textContent, '로그인');
    assert.equal(w.document.querySelectorAll('#jgSplashV2 .jsv2-dot').length, 5);
    assert.equal(w.document.querySelector('#jgSplashV2 .jsv2-dot.on').getAttribute('data-i'), '0');
    assert.equal(gateOn(w), true, '뒤에 기존 로그인 게이트가 없다');
    assert.equal(w.JISU_LOGIN.gateMode(), 'admin');
    /* 점 클릭 → 조합 전환 */
    const before = chSrc(w);
    click(w, w.document.querySelector('#jsv2Dots .jsv2-dot[data-i="2"]'));
    await sleep(260);
    assert.notDeepEqual(chSrc(w), before, '점을 눌러도 캐릭터가 바뀌지 않는다');
    assert.equal(w.document.querySelector('#jgSplashV2 .jsv2-dot.on').getAttribute('data-i'), '2');
    /* 스와이프(왼쪽) → 다음 조합 */
    const trio = w.document.getElementById('jsv2Trio');
    const te = (type, x) => { const ev = new w.Event(type, { bubbles: true }); ev.touches = type === 'touchstart' ? [{ clientX: x }] : []; ev.changedTouches = type === 'touchend' ? [{ clientX: x }] : []; return ev; };
    trio.dispatchEvent(te('touchstart', 300)); trio.dispatchEvent(te('touchend', 120));
    await sleep(260);
    assert.equal(w.document.querySelector('#jgSplashV2 .jsv2-dot.on').getAttribute('data-i'), '3', '스와이프로 넘어가지 않는다');
    /* 로그인 버튼 → 페이드아웃 → 제거, 게이트는 남는다 */
    click(w, w.document.getElementById('jsv2LoginBtn'));
    await sleep(60);
    assert.ok(splash(w) === null || splash(w).classList.contains('is-hidden'), '버튼을 눌러도 스플래시가 걷히지 않는다');
    await sleep(700);
    assert.equal(splash(w), null, '스플래시가 DOM 에 남아 있다');
    assert.equal(gateOn(w), true, '스플래시를 걷자 로그인 게이트도 사라졌다');
    assert.ok(!!w.document.getElementById('jgCard'), '로그인 카드가 없다');
    assert.equal(p.errors.length, 0, p.errors.join(' | '));
  } finally { p.w.__jisuClosed = true; }
});

/* ── 3. 동작: 기로그인 재방문자 = 2초 뒤 자동 ─────────────────────────────── */
test('⑤ 기로그인 재방문자 — "연결 중..." 스플래시가 2초 뒤 저절로 걷히고 대시보드는 잠기지 않는다', async () => {
  const p = await loadPage({
    width: 412, ua: 'Mozilla/5.0 (Linux; Android 13; SM-S918N) Mobile',
    localSeed: { 'jisu-admin-session-v1': { role: 'dev', id: '7777', sid: 'dv_1', device: 'desktop', at: 1 } },
    wait: 900
  });
  try {
    const w = p.w;
    assert.ok(splash(w), '재방문자에게 스플래시가 없다');
    assert.equal(splash(w).className, 'is-returning', '재방문 표시(is-returning)가 없다');
    assert.equal(w.document.getElementById('jsv2LoginBtn').textContent, '연결 중...');
    assert.equal(gateOn(w), false, '재방문자인데 로그인 게이트가 떠 있다');
    /* 2000ms 유지 + 480ms 페이드아웃 → 2.6초쯤 뒤 DOM 에서 사라진다 */
    let hidden = false;
    for (let i = 0; i < 20 && !hidden; i++) { await sleep(100); hidden = !!splash(w) && splash(w).classList.contains('is-hidden'); }
    assert.ok(hidden, '2초 뒤 페이드아웃(is-hidden)이 시작되지 않았다');
    let gone = false;
    for (let i = 0; i < 12 && !gone; i++) { await sleep(100); gone = splash(w) === null; }
    assert.ok(gone, '2초가 지나도 스플래시가 걷히지 않는다');
    assert.equal(gateOn(w), false, '스플래시가 걷힌 뒤 게이트가 떠 있다');
    assert.equal(p.errors.length, 0, p.errors.join(' | '));
  } finally { p.w.__jisuClosed = true; }
});

/* ── 4. 예외: ?kiosk=1 · ?enroll=1 ─────────────────────────────────────────── */
test('⑥ ?kiosk=1 — 스플래시 없이 공장 화면이 바로 열린다', async () => {
  const p = await loadPage({ width: 1920, url: 'https://jisu.test/POSCO-M/JISU/index.html?kiosk=1' });
  try {
    const w = p.w;
    assert.equal(splash(w), null, '키오스크인데 스플래시가 떴다');
    assert.ok(w.document.documentElement.classList.contains('kiosk'), '키오스크 클래스가 없다');
    assert.equal(gateOn(w), true, '기존 잠금 흐름(로그인 게이트)이 열리지 않았다');
    assert.equal(w.JISU_LOGIN.gateMode(), 'admin');
    assert.equal(p.errors.length, 0, p.errors.join(' | '));
  } finally { p.w.__jisuClosed = true; }
});

test('⑦ ?zone=outbound&enroll=1 — 스플래시 없이 구역 가입 화면이 바로 열린다', async () => {
  const p = await loadPage({ width: 412, url: 'https://jisu.test/POSCO-M/JISU/index.html?zone=outbound&enroll=1' });
  try {
    const w = p.w;
    assert.equal(splash(w), null, '가입 주소인데 스플래시가 떴다');
    assert.equal(w.JISU_LOGIN.gateMode(), 'enroll', '가입 화면이 열리지 않았다: ' + w.JISU_LOGIN.gateMode());
    const card = (w.document.getElementById('jgCard') || { textContent: '' }).textContent.replace(/\s+/g, ' ');
    assert.match(card, /가입/, '가입 카드가 아니다: ' + card.slice(0, 60));
    assert.equal(p.errors.length, 0, p.errors.join(' | '));
  } finally { p.w.__jisuClosed = true; }
});

/* ── 5. 매 접속 랜덤 ──────────────────────────────────────────────────────── */
test('⑧ 접속할 때마다 9종에서 새로 섞인다(같은 조합이 고정되지 않는다)', async () => {
  const seen = new Set();
  for (let i = 0; i < 3; i++) {
    const p = await loadPage({ width: 412, wait: 1200 });
    try {
      const imgs = chSrc(p.w);
      assert.equal(imgs.length, 3);
      assert.equal(new Set(imgs).size, 3, '한 조합 안에 같은 캐릭터가 있다: ' + imgs);
      seen.add(imgs.map(s => s.replace(/\?v=\d+$/, '')).join('|'));
      assert.equal(p.errors.length, 0, p.errors.join(' | '));
    } finally { p.w.__jisuClosed = true; }
  }
  assert.ok(seen.size >= 2, '3번 접속했는데 조합이 하나뿐이다: ' + [...seen][0]);
});
