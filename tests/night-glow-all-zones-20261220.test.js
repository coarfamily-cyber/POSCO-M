// 실행: NODE_PATH=/workspace/repos/POSCO-M/node_modules node --test tests/night-glow-all-zones-20261220.test.js
// 2026-12-20 POSCO-M — 전 구역(14개) 야간 다크 글로우 테마 적용 (KST 18:00 ~ 05:59:59 자동 ON / 06:00 ~ 17:59:59 자동 OFF)
//   ① 큰 S자 물결 <path viewBox="0 0 480 80">·경로 14개 불변, #inbHeroWaveGrad stop 색만 CSS 변수
//      var(--ib-wave-c1 / --ib-wave-c2, 주간 크림 #faf7e6 / #f9f6e7) 로 연결, 야간(html.ib-night-glow) OLED 딥 블랙 #07090d / #06070a
//   ② <style id="inbound-night-glow-css"> — 모든 규칙 html.pastel-ui.ib-night-glow 하위 격리(주간 0px 변경)
//      14개 구역 공통 .hotspot-wrapper[id^="hotspot-"] (헤더·카드·타이틀·아바타 알약·cmd 카드 6색·작업완료/작업중·
//      특이사항·INBOUND 표/입력/저장/합계/임시저장·입고완료·ENVIRONMENT 호기/설비·PITCH 일지/입력/버튼)
//   ③ <script id="inbound-night-glow-js"> — Intl KST 18~05시 판정 · 즉시 적용 + 60초 + visibilitychange ·
//      window.setInboundTheme('night'|'day'|'auto') · localStorage 'jisu-inbound-theme-pref'
//   ④ sw.js / login-gate.js / 08·18시 마감 로직 무변경
// jsdom + 가짜 Firebase. 운영 DB·네트워크·푸시로 나가지 않는다.
const fs = require('fs');
const path = require('path');
const assert = require('assert/strict');
const { test } = require('node:test');
const { JSDOM, VirtualConsole, ResourceLoader } = require('jsdom');
require('./integration/late-noise');
const { makeFakeFirebase } = require('./integration/fakefb');

const ROOT = path.join(__dirname, '..');
const INDEX = fs.readFileSync(path.join(ROOT, 'JISU', 'index.html'), 'utf8');
const SW = fs.readFileSync(path.join(ROOT, 'JISU', 'sw.js'), 'utf8');
const GATE = fs.readFileSync(path.join(ROOT, 'JISU', 'login-gate.js'), 'utf8');
const sleep = ms => new Promise(r => setTimeout(r, ms));

const ZONES = ['production-a', 'production-b', 'production-c', 'production-d', 'production-e', 'production-f', 'production-g', 'production-h',
  'environment', 'outbound', 'inbound', 'packaging', 'packaging-d', 'pitch'];
const WAVE_PATH = 'M0,38 C55,54 110,63 175,64.5 C220,54 305,11 380,11 C415,11 455,22 480,34 L480,80 L0,80 Z';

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
function kstHourNow() {
  const h = parseInt(new Intl.DateTimeFormat('en-US', { timeZone: 'Asia/Seoul', hour: 'numeric', hour12: false }).format(new Date()), 10);
  return h % 24;
}
function isNightKstNow() { const h = kstHourNow(); return h >= 18 || h < 6; }

async function load(opt) {
  opt = opt || {};
  const errors = [];
  const vc = new VirtualConsole();
  const envOnly = m => /Not implemented: HTMLCanvasElement\.prototype\.getContext/.test(m) || /Not implemented: navigation/.test(m);
  vc.on('jsdomError', e => { const m = String(e.message || e); if (!envOnly(m)) errors.push('jsdom: ' + m.slice(0, 200)); });
  vc.on('error', (...a) => errors.push('error: ' + a.map(String).join(' ').slice(0, 200)));
  const fidb = require('fake-indexeddb');
  const fake = makeFakeFirebase();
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
        w.localStorage.setItem('jisu-auto-excel-shift', '2026-12-20-am');
        if (opt.session) w.localStorage.setItem('jisu-admin-session-v1', JSON.stringify({ role: 'dev', id: '7777', sid: 'night_1', device: 'desktop', at: 1 }));
        if (opt.themePref) w.localStorage.setItem('jisu-inbound-theme-pref', opt.themePref);
        const st = opt.storage || {};
        Object.keys(st).forEach(k => w.localStorage.setItem(k, typeof st[k] === 'string' ? st[k] : JSON.stringify(st[k])));
      } catch (_) { }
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

/* ── ① 정적 — 14개 구역 공통 야간 CSS · 격리 · 필수 셀렉터 ─────────────────── */
test('① 정적 — #inbound-night-glow-css 1개 · 모든 규칙 html.pastel-ui.ib-night-glow 격리 · 14개 구역 공통 셀렉터', () => {
  assert.equal(INDEX.split('<style id="inbound-night-glow-css">').length - 1, 1, '야간 CSS 블록이 없거나 중복이다');
  assert.equal(INDEX.split('<script id="inbound-night-glow-js">').length - 1, 1, '야간 JS 블록이 없거나 중복이다');
  const iCat = INDEX.indexOf('<style id="inbound-hero-cat-css">');
  const iNight = INDEX.indexOf('<style id="inbound-night-glow-css">');
  assert.ok(iCat > 0 && iNight > iCat, '야간 CSS 는 헤더 히어로 CSS 뒤에 있어야 한다');
  assert.ok(iNight < INDEX.indexOf('<script id="inbound-hero-gallery-js">'), '야간 CSS 는 히어로 갤러리 스크립트 앞이어야 한다');
  const css = INDEX.slice(INDEX.indexOf('>', iNight) + 1, INDEX.indexOf('</style>', iNight));
  assert.equal((css.match(/\{/g) || []).length, (css.match(/\}/g) || []).length, '야간 CSS 중괄호 균형이 맞지 않는다');
  const clean = css.replace(/\/\*[\s\S]*?\*\//g, '');
  const rules = [...clean.matchAll(/([^{}]+)\{([^{}]*)\}/g)].map(m => ({ sel: m[1].trim(), body: m[2] }));
  assert.ok(rules.length >= 80, '야간 CSS 규칙이 너무 적다: ' + rules.length);
  /* 모든 선택자(콤마 분리 포함)가 html.pastel-ui.ib-night-glow 하위 — 주간 화면 0px 변경 보장 */
  const allSels = [];
  rules.forEach(r => { r.sel.split(',').map(s => s.trim()).filter(Boolean).forEach(s => { allSels.push(s); assert.ok(s.startsWith('html.pastel-ui.ib-night-glow'), '야간 스코프 밖 선택자: ' + s); }); });
  assert.ok(allSels.length >= 100, '선택자 수가 너무 적다: ' + allSels.length);
  /* 14개 구역 공통 .hotspot-wrapper[id^="hotspot-"] 사용 — 특정 구역 하드코딩 0 */
  assert.equal(allSels.some(s => /#hotspot-(inbound|outbound|pitch|environment|packaging|production)/.test(s)), false, '특정 구역 ID 를 하드코딩하면 14개 구역 적용이 아니다');
  rules.forEach(r => {
    if (r.sel === 'html.pastel-ui.ib-night-glow') return; /* 토큰 선언 블록만 예외 */
    if (r.sel === 'html.pastel-ui.ib-night-glow body.worker-zone-only:not(#z1#z2#z3#z4#z5):not(#zz)') return; /* 작업자 풀스크린 바깥 배경 */
    r.sel.split(',').map(s => s.trim()).filter(Boolean).forEach(s => {
      assert.ok(s.includes('.hotspot-wrapper[id^="hotspot-"]'), 'hotspot 공통 범위가 아니다: ' + s);
    });
  });
  /* 토큰 · 웨이브 변수 */
  /* 2026-12-23 — 찢긴 종이 아래 검정 덩어리 제거: 낮은 알파 투명 톤 */
  assert.match(css, /html\.pastel-ui\.ib-night-glow\s*\{[^}]*--ib-wave-c1:\s*rgba\(7, 9, 13, 0\.20\);[^}]*--ib-wave-c2:\s*rgba\(6, 7, 10, 0\.04\);/s, '야간 웨이브 변수(투명 글래스 톤)가 없다');
  assert.match(css, /--pv-bg-top:\s*#07090d;/);
  assert.match(css, /--pv-bg-bottom:\s*#06070a;/);
  assert.match(css, /--pv-text:\s*#f1f5f9;/);
  /* 헤더 다크 그라디언트 · 카드 OLED 배경 */
  /* 2026-12-23 — 헤더는 찢긴 경계 위에만 남기고 아래는 투명하게 열어 지도가 비치게 한다 */
  assert.match(css, /\.enscape-header\s*\{[^}]*background:\s*transparent !important;/s, '야간 헤더 투명 배경이 없다');
  assert.match(css, /\.inb-hdr-brush-wrap\s*\{[^}]*mask-image:\s*linear-gradient\(#000, #000\), url\("data:image\/svg\+xml,/s, '야간 헤더 붓터치 레이어 찢김 경계 마스크가 없다');
  assert.match(css, /\.expand-card\s*\{[^}]*background:\s*radial-gradient\(circle at 18% 0%,\s*rgba\(45, 62, 92, 0\.30\) 0%,\s*rgba\(10, 12, 17, 0\.56\) 46%,\s*rgba\(6, 7, 10, 0\.76\) 100%\) !important;/s, '야간 카드 투명 글래스 배경이 없다');
  /* 필수 대상 셀렉터 커버리지 */
  ['.enscape-title', '.jg-wname', '.enscape-close-x', '.shift-avatar-pill', '.shift-avatar-item', '.shift-add-btn',
    '.cmd-in-card-h', '.ob-photo-sq-btn', '.ob-stack-card', '.maint-done-btn',
    '.cmd-item', '.cmd-item[data-pv-theme="pink"]', '.cmd-item[data-pv-theme="yellow"]', '.cmd-item[data-pv-theme="beige"]',
    '.cmd-item[data-pv-theme="sky"]', '.cmd-item[data-pv-theme="mint"]', '.cmd-item[data-pv-theme="purple"]',
    '.work-complete.is-done', '.work-progress.is-working', '.work-complete:not(.is-done)', '.work-progress:not(.is-working)',
    '.memo-box .memo-row', '.memo-box .memo-input', '.memo-box .memo-item', '.memo-box .memo-ack',
    '.inbound-log', '.inbound-tbl thead th', '#inboundTbody td', '.inb-save-row-btn', '.inbound-tbl-summary',
    '.inbound-work-btn', '#inboundSaveBtn', '#inboundCompleteBtn.is-active-done',
    '.env-units', '.env-unit', '.env-unit.work', '.env-unit.done', '.eu-eq', '.eu-back', '.eu-tip',
    '.pitch-log', '.pitch-section-title', '.pitch-row', '.pitch-input', '.pitch-work-btn', '#pitchSaveBtn', '#pitchCompleteBtn'
  ].forEach(sel => {
    assert.ok(allSels.some(s => s.includes(sel)), '야간 CSS 에 대상 셀렉터가 없다: ' + sel);
  });
});

/* ── ② 정적 — 큰 S자 물결 보존 + 그라디언트 변수 연결 ─────────────────────── */
test('② 큰 S자 물결 viewBox 480×80 · 경로 14개 절대 보존 · #inbHeroWaveGrad stop 색만 CSS 변수 연결(opacity 0.94/1/1)', () => {
  assert.equal((INDEX.match(/class="inb-hero-wave" viewBox="0 0 480 80"/g) || []).length, 14, '큰 물결 viewBox(0 0 480 80)가 14개가 아니다');
  assert.equal((INDEX.match(new RegExp(WAVE_PATH.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'g')) || []).length, 14, '큰 S자 물결 경로가 14개 그대로가 아니다');
  assert.equal((INDEX.match(/id="inbHeroWaveGrad"/g) || []).length, 1, '웨이브 그라디언트 id 가 1개가 아니다');
  assert.match(INDEX, /<linearGradient id="inbHeroWaveGrad" x1="0" y1="0" x2="0" y2="1">\s*<stop offset="0%" style="stop-color: var\(--ib-wave-c1, #faf7e6\);" stop-opacity="0\.94" \/>\s*<stop offset="26%" style="stop-color: var\(--ib-wave-c1, #faf7e6\);" stop-opacity="1" \/>\s*<stop offset="100%" style="stop-color: var\(--ib-wave-c2, #f9f6e7\);" stop-opacity="1" \/>\s*<\/linearGradient>/, '그라디언트 stop 3개의 변수 연결/opacity 가 다르다');
  assert.equal(/<stop[^>]*stop-color="#/.test(INDEX.slice(INDEX.indexOf('id="inbHeroWaveGrad"'), INDEX.indexOf('</linearGradient>', INDEX.indexOf('id="inbHeroWaveGrad"')))), false, 'stop 에 하드코딩 stop-color 가 남아 있다');
});

/* ── ③ 정적 — 자동 전환 JS 사양 + 무변경 경계 ─────────────────────────────── */
test('③ 자동 전환 JS — KST 18:00~05:59:59 · 60초 주기 · visibilitychange · setInboundTheme · 무영향 경계', () => {
  const i = INDEX.indexOf('<script id="inbound-night-glow-js">');
  assert.ok(i > 0, '#inbound-night-glow-js 스크립트가 없다');
  const js = INDEX.slice(i, INDEX.indexOf('</script>', i));
  assert.ok(js.includes("timeZone: 'Asia/Seoul'"), 'KST 타임존(Intl Asia/Seoul) 계산이 없다');
  assert.ok(js.includes('hour12: false'), '24시간제 계산이 없다');
  assert.ok(js.includes('return h >= 18 || h < 6;'), '18:00 ~ 05:59:59 야간 범위가 아니다');
  assert.ok(js.includes('setInterval(applyTheme, 60000)'), '60초 주기 자동 전환 타이머가 없다');
  assert.ok(js.includes("document.addEventListener('visibilitychange'"), '백그라운드 복귀 재계산(visibilitychange)이 없다');
  assert.ok(js.includes("window.setInboundTheme = function (mode)"), 'window.setInboundTheme 헬퍼가 없다');
  assert.ok(js.includes("var PREF_KEY = 'jisu-inbound-theme-pref';"), '테마 pref localStorage 키가 다르다');
  assert.ok(js.includes("pref === 'night' ? true : (pref === 'day' ? false : isNightKst())"), 'pref 우선순위(day/night/auto)가 다르다');
  assert.ok(js.includes("root.classList.toggle('ib-night-glow', night)"), 'html.ib-night-glow 토글이 없다');
  assert.ok(js.includes('applyTheme();'), '로드 즉시 적용이 없다');
  /* 무영향 경계: sw.js · login-gate.js · 야간 CSS/JS 와 폴라로이드 야간 규칙 CSS 밖에 야간 토큰이 새지 않는다 */
  assert.equal(SW.includes('ib-night-glow'), false, 'sw.js 가 야간 테마를 건드린다');
  assert.equal(GATE.includes('ib-night-glow'), false, 'login-gate.js 가 야간 테마를 건드린다');
  const nightCssBlock = INDEX.slice(INDEX.indexOf('<style id="inbound-night-glow-css">'), INDEX.indexOf('</style>', INDEX.indexOf('<style id="inbound-night-glow-css">')));
  const polCssStart = INDEX.indexOf('<style id="jisu-modal-polaroid-clip-css">');
  const polCssBlock = polCssStart >= 0 ? INDEX.slice(polCssStart, INDEX.indexOf('</style>', polCssStart)) : '';
  const outsideNight = INDEX.replace(js, '').replace(nightCssBlock, '').replace(polCssBlock, '');
  assert.equal(/ib-night-glow/.test(outsideNight), false, 'ib-night-glow 클래스가 야간 CSS/JS(및 폴라로이드 야간 규칙 CSS) 밖에도 있다');
});

/* ── ④ 동작 — setInboundTheme('night' | 'day' | 'auto') · 저장/복원 ───────── */
test('④ 동작 — setInboundTheme night/day/auto · localStorage 저장 · 로드 시 pref 복원 · 14개 구역 존재', async () => {
  const p = await load({ session: true, width: 1440, wait: 800 });
  try {
    const w = p.w, d = w.document, root = d.documentElement;
    assert.equal(typeof w.setInboundTheme, 'function', 'window.setInboundTheme 이 없다');
    assert.equal(typeof w.jisuInboundNightGlow.isNightKst, 'function', '야간 판정 헬퍼가 없다');
    assert.equal(w.jisuInboundNightGlow.isNightKst(), isNightKstNow(), 'KST 야간 판정이 현재 시각과 다르다');
    /* auto 기본 상태 = KST 시각 기준 */
    assert.equal(root.classList.contains('ib-night-glow'), isNightKstNow(), '로드 직후 auto 상태가 KST 시각과 다르다');
    /* night */
    assert.equal(w.setInboundTheme('night'), 'night');
    assert.equal(root.classList.contains('ib-night-glow'), true, 'night 설정 후 html.ib-night-glow 가 없다');
    assert.equal(w.localStorage.getItem('jisu-inbound-theme-pref'), 'night');
    /* day */
    assert.equal(w.setInboundTheme('day'), 'day');
    assert.equal(root.classList.contains('ib-night-glow'), false, 'day 설정 후 html.ib-night-glow 가 남아 있다');
    assert.equal(w.localStorage.getItem('jisu-inbound-theme-pref'), 'day');
    /* 잘못된 값 → auto */
    assert.equal(w.setInboundTheme('garbage'), 'auto');
    assert.equal(w.localStorage.getItem('jisu-inbound-theme-pref'), 'auto');
    assert.equal(root.classList.contains('ib-night-glow'), isNightKstNow(), 'auto 복귀가 KST 시각과 다르다');
    /* 14개 구역 전부 존재 · 야간 클래스와 무관하게 DOM 무손상 */
    ZONES.forEach(z => {
      const r = d.getElementById('hotspot-' + z);
      assert.ok(r, z + ' 구역이 없다');
      assert.ok(r.querySelector('.expand-card > .enscape-header'), z + ' 헤더가 없다');
      assert.ok(r.querySelector('svg.inb-hero-wave path[fill="url(#inbHeroWaveGrad)"]'), z + ' 물결이 없다');
    });
    assert.equal(d.querySelectorAll('.hotspot-wrapper[id^="hotspot-"]').length, 14);
    assert.equal(p.errors.length, 0, p.errors.join(' | '));
  } finally { p.w.__jisuClosed = true; }
  await sleep(300);
});

/* ── ⑤ 동작 — 저장된 pref 가 로드 즉시 적용된다 ───────────────────────────── */
test('⑤ 저장된 pref 복원 — jisu-inbound-theme-pref=night 로드 시 즉시 다크 · day 로드 시 즉시 주간', async () => {
  let p = await load({ session: true, width: 1440, themePref: 'night', wait: 700 });
  try {
    assert.equal(p.w.document.documentElement.classList.contains('ib-night-glow'), true, '저장된 night pref 가 로드 시 적용되지 않았다');
    /* auto 로 되돌리면 즉시 제거(현재가 주간이면) — 테스트 종료 전 원복 */
    p.w.setInboundTheme('auto');
    assert.equal(p.w.document.documentElement.classList.contains('ib-night-glow'), isNightKstNow(), 'auto 복귀 실패');
    assert.equal(p.errors.length, 0, p.errors.join(' | '));
  } finally { p.w.__jisuClosed = true; }
  await sleep(250);
  p = await load({ session: true, width: 1440, themePref: 'day', wait: 700 });
  try {
    assert.equal(p.w.document.documentElement.classList.contains('ib-night-glow'), false, '저장된 day pref 가 로드 시 적용되지 않았다');
    p.w.setInboundTheme('auto');
    assert.equal(p.errors.length, 0, p.errors.join(' | '));
  } finally { p.w.__jisuClosed = true; }
  await sleep(250);
});
