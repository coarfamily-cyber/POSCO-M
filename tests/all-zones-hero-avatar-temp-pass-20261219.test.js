// 실행: NODE_PATH=/workspace/repos/POSCO-M/node_modules node --test tests/all-zones-hero-avatar-temp-pass-20261219.test.js
// 2026-12-19 POSCO-M — 전 구역 히어로 헤더 통일 + 작업자 아바타 알약/관리자 전용 (+) + 1교대 임시 구역 권한(Temp Zone Pass) + 전환 칩
//   가이드: attachments/2026-12-19/Jisu Temp Zone Pass Guide 20261219 (1)
//   · 전 구역(.hotspot-wrapper[id^="hotspot-"]) 아바타 알약(.shift-avatar-pill) — 승인된 작업자 사진(없으면 첫 글자), 최대 3명 + "+N", 가짜 사진 0
//   · (+) 버튼(.shift-add-btn) · 근무자 선택 바텀시트(.shift-sheet) · grantTempZonePass 는 관리자(role admin|dev) 전용
//   · 비관리자(worker-zone-only / body:not(.is-jisu-admin))는 (+) 숨김 · 시트/발급 함수 가드 차단 · 아바타 스택 읽기 전용
//   · 1교대(KST 08:00/18:00) 자동 만료 · homeZone 불변 · database.rules.json shift_overrides/temp_zone_passes/temp_zone_audit 관리자 전용
//   · 전환 칩(#tzSwitchChip): 홈 화면 "OO 지원 중 · 바로 이동" / 임시 구역 "OO로 돌아가기" / 만료 시 숨김·홈 복귀 / 관리자 숨김
// jsdom + 가짜 Firebase/fetch. 운영 DB·네트워크로 나가지 않는다.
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
const RULES = JSON.parse(fs.readFileSync(path.join(ROOT, 'database.rules.json'), 'utf8'));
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

const PHOTO_A = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==';
const PHOTO_B = 'data:image/jpeg;base64,/9j/4AAQSkZJRgABAQAAAQABAAD/2wBDAA==';

/* KST 교대 키 — 스크립트와 같은 규칙(08:00~18:00 DAY · 그 외 NIGHT) */
function kstShiftKey(d) {
  const now = d || new Date();
  const kst = new Date(now.getTime() + 9 * 3600 * 1000);
  const p2 = n => String(n).padStart(2, '0');
  const ymd = x => x.getUTCFullYear() + '-' + p2(x.getUTCMonth() + 1) + '-' + p2(x.getUTCDate());
  const hh = kst.getUTCHours();
  if (hh < 8) return ymd(new Date(kst.getTime() - 86400000)) + '_NIGHT';
  return ymd(kst) + (hh >= 18 ? '_NIGHT' : '_DAY');
}

const USERS = {
  u_out1: { name: '김출고', zone: 'outbound', photo: PHOTO_A, status: 'approved', at: 1000, approvedAt: 1000 },
  u_pit1: { name: '이피치', zone: 'pitch', photo: PHOTO_B, status: 'approved', at: 2000, approvedAt: 2000 },
  u_pit2: { name: '박피치', zone: 'pitch', photo: '', status: 'approved', at: 2100, approvedAt: 2100 },
  u_pend: { name: '대기자', zone: 'inbound', photo: PHOTO_A, status: 'pending', at: 3000 }
};
const ADMIN_SESSION = { role: 'dev', id: '7777', sid: 'qa_shift_1', device: 'desktop', at: 1 };
const WORKER_OUT = { key: 'u_out1', name: '김출고', zone: 'outbound', at: 1000, loggedAt: 1000 };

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
      try { Object.defineProperty(w, 'innerWidth', { value: opt.width || 412, configurable: true, writable: true }); } catch (_) { }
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
        w.localStorage.setItem('jisu-auto-excel-shift', '2026-12-19-am');
        if (opt.admin) w.localStorage.setItem('jisu-admin-session-v1', JSON.stringify(opt.admin === true ? ADMIN_SESSION : opt.admin));
        if (opt.worker) w.localStorage.setItem('jisu-worker-session-v1', JSON.stringify(opt.worker));
        if (opt.users) w.localStorage.setItem('jisu-auth-users-v1', JSON.stringify(opt.users));
        if (opt.passes) w.localStorage.setItem('jisu-temp-zone-passes-v1', JSON.stringify(opt.passes));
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
  await sleep(opt.wait || 800);
  return { w: dom.window, fake, errors };
}

/* ── 1. 정적 사양 ─────────────────────────────────────────────────────────── */
test('① 정적 — 아바타 알약(.shift-avatar-pill) · 모두에게 노출되는 (+) · 초대 요청 · 전환 칩(#tzSwitchChip) · ZONE_LABELS 14개', () => {
  const iStyle = INDEX.indexOf('<style id="inbound-hero-cat-css">');
  const css = INDEX.slice(INDEX.indexOf('>', iStyle) + 1, INDEX.indexOf('</style>', iStyle));
  ['.shift-avatar-pill', '.shift-avatar-stack', '.shift-avatar-item', '.shift-add-btn'].forEach(c => {
    assert.ok(css.includes(c), 'CSS 에 ' + c + ' 가 없다');
  });
  /* 2026-12-20: 비관리자·작업자 화면에서도 (+) 를 똑같이 노출한다 — 숨김 규칙이 없어야 한다 */
  assert.equal(/body\.worker-zone-only[^{]*\.shift-add-btn[^{]*\{[^}]*display:\s*none !important/s.test(css), false, '작업자 (+) 숨김 CSS 가 남아 있다');
  assert.equal(/body:not\(\.is-jisu-admin\)[^{]*\.shift-add-btn[^{]*\{[^}]*display:\s*none !important/s.test(css), false, '비관리자 (+) 숨김 CSS 가 남아 있다');
  assert.equal(/\.shift-avatar-pill\.is-empty[^{]*\{[^}]*display:\s*none !important/s.test(css), false, 'is-empty 알약 숨김 규칙이 남아 있다');
  assert.match(css, /html\.pastel-ui body:not\(#z1#z2#z3#z4#z5\):not\(#zz\)[^{]*\.enscape-header \.shift-add-btn\s*\{[^}]*display:\s*inline-flex !important/s, '모두에게 (+) 노출하는 규칙이 없다');
  assert.match(css, /body:not\(\.is-jisu-admin\)[^{]*\.shift-avatar-stack\s*\{\s*cursor:\s*default !important/s, '읽기 전용 아바타 스택 CSS 가 없다');
  /* 2026-12-20: 알약과 ✕ 세로 중앙선 정렬(top:0·bottom:10px·margin auto) + ✕ 왼쪽 12px 간격(calc) */
  assert.match(css, /\.enscape-header \.shift-avatar-pill\s*\{[^}]*top:\s*0 !important;[^}]*bottom:\s*10px !important;[^}]*right:\s*calc\(var\(--inb-bleed-x\) \+ var\(--inb-close-w\) \+ var\(--inb-pill-gap\)\) !important;[^}]*margin:\s*auto 0 !important;/s, '알약 중앙선 정렬·간격 규칙이 없다');
  /* 2026-12-20 모바일(≤900px): 알약을 헤더 우상단에서 내려 구역 제목(작업자 화면은 제목+작업자명) 바로 아래 왼쪽 정렬로 배치
     · 헤더 2행 그리드(1행 제목 + 관리자 ✕ 우상단 원래 자리, 2행 알약 = 1열 시작선 정렬) · PC(>900px) 규칙은 위 그대로 */
  const iMob = css.indexOf('@media (max-width: 900px) {');
  assert.ok(iMob > 0, '모바일(≤900px) 레이아웃 블록이 없다');
  const mob = css.slice(iMob, css.indexOf('/* 9-0)', iMob));
  assert.match(mob, /\.enscape-header\s*\{[^}]*display:\s*grid !important;[^}]*grid-template-columns:\s*minmax\(0, 1fr\) auto !important;[^}]*grid-template-rows:\s*auto auto !important;/s, '모바일 헤더 2행 그리드 규칙이 없다');
  assert.match(mob, /\.enscape-header \.enscape-title-group\s*\{[^}]*grid-column:\s*1 !important;[^}]*grid-row:\s*1 !important;/s, '모바일 제목 블록 1행 1열 규칙이 없다');
  assert.match(mob, /\.enscape-header \.shift-avatar-pill\s*\{[^}]*position:\s*static !important;[^}]*grid-column:\s*1 !important;[^}]*grid-row:\s*2 !important;[^}]*justify-self:\s*start !important;/s, '모바일 알약 — 제목 아래 왼쪽 정렬 규칙이 없다');
  assert.match(mob, /body:not\(\.worker-zone-only\):not\(#z1#z2#z3#z4#z5\):not\(#zz\)[^{]*\.enscape-header \.enscape-close-x\s*\{[^}]*grid-column:\s*2 !important;[^}]*grid-row:\s*1 !important;[^}]*justify-self:\s*end !important;[^}]*margin:\s*4px 0 0 0 !important;/s, '관리자 모바일 ✕ 우상단 원래 자리 규칙이 없다');
  assert.match(mob, /body:not\(\.worker-zone-only\):not\(#z1#z2#z3#z4#z5\):not\(#zz\)[^{]*\.enscape-header\s*\{[^}]*grid-template-rows:\s*56px auto !important;/s, '관리자 모바일 1행 고정 높이 규칙이 없다');
  assert.match(mob, /body\.worker-zone-only:not\(#z1#z2#z3#z4#z5\):not\(#zz\)[^{]*\.enscape-header\s*\{[^}]*grid-template-columns:\s*minmax\(0, 1fr\) !important;[^}]*padding-top:\s*16px !important;/s, '작업자 모바일 1열 그리드·상단 패딩 규칙이 없다');
  /* 2026-12-20 2차 수뽕 님: 모바일 작업자 화면 알약(+ 버튼)은 제목 아래가 아니라 제목(INBOUND 등)과 같은 가로 라인 오른쪽
     (오른쪽 여백 right:16px · 제목 세로 중앙선 맞춤 top:11px · 높이 36px) — 관리자 모바일 2행 그리드 규칙은 위 그대로 */
  assert.match(mob, /body\.worker-zone-only:not\(#z1#z2#z3#z4#z5\):not\(#zz\)[^{]*\.enscape-header \.shift-avatar-pill\s*\{[^}]*position:\s*absolute !important;[^}]*grid-column:\s*auto !important;[^}]*grid-row:\s*auto !important;[^}]*top:\s*11px !important;[^}]*bottom:\s*auto !important;[^}]*left:\s*auto !important;[^}]*right:\s*16px !important;[^}]*margin:\s*0 !important;[^}]*height:\s*36px !important;/s, '작업자 모바일 알약 제목 라인 오른쪽(right:16px·top:11px) 규칙이 없다');
  assert.match(mob, /body\.worker-zone-only:not\(#z1#z2#z3#z4#z5\):not\(#zz\)[^{]*\.enscape-header \.enscape-title\s*\{[^}]*line-height:\s*26px !important;/s, '작업자 모바일 제목 줄 상자 고정(line-height 26px) 규칙이 없다');
  assert.match(mob, /body\.worker-zone-only:not\(#z1#z2#z3#z4#z5\):not\(#zz\)[^{]*\.enscape-header \.enscape-title-group \.jg-wname\s*\{[^}]*width:\s*fit-content !important;/s, '작업자명이 오른쪽 알약과 겹치지 않게 글자 폭만 쓰는 규칙이 없다');
  const i360 = css.indexOf('/* 9-0)', iMob);
  const mob360 = css.slice(i360, css.indexOf('/* 9)', i360));
  assert.ok(i360 > 0 && mob360.includes('grid-template-rows: 52px auto !important;'), '360px 관리자 1행 높이 규칙이 없다');
  assert.match(mob360, /body\.worker-zone-only:not\(#z1#z2#z3#z4#z5\):not\(#zz\)[^{]*\.enscape-header \.shift-avatar-pill\s*\{[^}]*top:\s*5px !important;/s, '360px 작업자 알약 top 보정이 없다');
  assert.match(mob360, /body\.worker-zone-only:not\(#z1#z2#z3#z4#z5\):not\(#zz\)[^{]*\.enscape-header \.enscape-title\s*\{[^}]*line-height:\s*22px !important;/s, '360px 작업자 제목 line-height 규칙이 없다');
  /* 히어로 꾸미기 잠김 커서 — 관리자·타 구역·비로그인은 클릭해도 갤러리가 안 열리고 화살표 커서도 띄우지 않는다 */
  assert.match(css, /\.hotspot-wrapper\[id\^="hotspot-"\] \.enscape-header \.inb-hero-btn\.is-hero-locked\s*\{\s*cursor:\s*default !important;\s*\}/, '잠김 히어로 버튼 cursor:default 규칙이 없다');
  assert.match(css, /\.hotspot-wrapper\[id\^="hotspot-"\] \.enscape-header \.inb-hero-btn\.is-hero-locked:focus-visible\s*\{\s*outline:\s*none !important;\s*\}/, '잠김 히어로 버튼 포커스 테두리 제거 규칙이 없다');
  /* 2026-12-20 2차: 히어로 꾸미기 권한 — 데스크탑 전원 잠금 · 모바일 관리자 전 구역 허용 · 작업자 본인 구역만 · resize 즉시 반영 */
  const iHeroPermJs = INDEX.indexOf('<script id="inbound-hero-gallery-js">');
  const heroPermJs = INDEX.slice(iHeroPermJs, INDEX.indexOf('</script>', iHeroPermJs));
  assert.ok(heroPermJs.includes('function isMobileHeroView()') && heroPermJs.includes("document.body.classList.contains('worker-zone-only')") && heroPermJs.includes('Number(window.innerWidth || 0) <= 900'), '히어로 모바일 화면 판정이 없다');
  assert.match(heroPermJs, /if \(isStrictAdmin\(\)\) return mobile;/, '모바일 관리자 허용·데스크탑 잠금 규칙이 없다');
  assert.match(heroPermJs, /if \(!mobile\) return false;[\s\S]*?return !!home && String\(home\) === String\(zone\);/, '작업자 본인 소속 구역만 허용하는 규칙이 없다');
  assert.ok(heroPermJs.includes('window.canEditZoneHero = canEditZoneHero;') && heroPermJs.includes("window.addEventListener('resize'"), '히어로 권한 공개·resize 재적용이 없다');
  /* 2026-12-20 2차: 헤더 상단 따뜻한 베이지·라떼 그라디언트 + 불투명 크림 웨이브(14개 구역 공통) */
  assert.match(css, /\.hotspot-wrapper\[id\^="hotspot-"\] \.enscape-header\s*\{[^}]*background:\s*linear-gradient\(180deg, #f3ebd3 0%, #f6f0dc 100%\) !important;/s, '헤더 베이지·라떼 그라디언트가 없다');
  assert.match(INDEX, /<linearGradient id="inbHeroWaveGrad"[^>]*>\s*<stop offset="0%" style="stop-color: var\(--ib-wave-c1, #faf7e6\);" stop-opacity="0\.94" \/>\s*<stop offset="26%" style="stop-color: var\(--ib-wave-c1, #faf7e6\);" stop-opacity="1" \/>/, '불투명 크림 웨이브 그라디언트가 없다');
  assert.match(css, /--inb-close-w:\s*32px;/);
  assert.match(css, /--inb-pill-gap:\s*12px;/);
  assert.match(css, /@media \(max-width: 900px\), \(pointer: coarse\)\s*\{[^}]*--inb-close-w:\s*36px;/s, '좁은 화면/터치 ✕ 36px 보정이 없다');
  /* 2026-12-20: 히어로는 카드 모서리에 꽉 차게(헤더 블리드) · 아래 절단선 제거 */
  assert.match(css, /--inb-bleed-x:\s*22px;[\s\S]*?--inb-bleed-y:\s*20px;[\s\S]*?--inb-cat-height:\s*138px;[\s\S]*?--inb-title-pad-left:\s*214px;/, '히어로 블리드 변수가 없다');
  assert.match(css, /\.enscape-header \.inb-hero-btn\s*\{[^}]*left:\s*0 !important;[^}]*top:\s*0 !important;[^}]*bottom:\s*auto !important;/s, '히어로가 왼쪽·위쪽 모서리에 붙지 않는다');
  assert.match(css, /\.enscape-header \.inb-hero-cat\s*\{[^}]*mask-image:\s*linear-gradient\(to bottom, #000 0%, #000 58%, rgba\(0, 0, 0, 0\.72\) 72%, rgba\(0, 0, 0, 0\.22\) 86%, transparent 96%\) !important;/s, '히어로 하단 페이드 마스크가 웨이브 영역으로 내려가지 않았다');

  /* 전환 칩 — 가이드 6절 그대로 */
  const iChip = INDEX.indexOf('<style id="temp-zone-switch-chip-css">');
  assert.ok(iChip > 0, '#temp-zone-switch-chip-css 가 없다');
  const chipCss = INDEX.slice(INDEX.indexOf('>', iChip) + 1, INDEX.indexOf('</style>', iChip));
  assert.match(chipCss, /\.tz-switch-chip\[hidden\] \{ display: none !important; \}/);
  assert.match(chipCss, /\.tz-switch-chip\.is-return\s*\{[^}]*background:\s*rgba\(239, 246, 255, 0\.94\)/s);
  assert.ok(INDEX.includes('<button type="button" id="tzSwitchChip" class="tz-switch-chip" hidden></button>'), '#tzSwitchChip 버튼이 없다');
  const iJs = INDEX.indexOf('<script id="temp-zone-switch-chip-js">');
  assert.ok(iJs > 0, '#temp-zone-switch-chip-js 가 없다');
  const chipJs = INDEX.slice(iJs, INDEX.indexOf('</script>', iJs));
  ['outbound', 'inbound', 'pitch', 'packaging', 'packaging-d', 'environment', 'production-a', 'production-b', 'production-c', 'production-d', 'production-e', 'production-f', 'production-g', 'production-h'].forEach(z => {
    assert.ok(chipJs.includes(z + ':') || chipJs.includes("'" + z + "':"), '전환 칩 ZONE_LABELS 에 ' + z + ' 가 없다');
  });
  ['생산A', '생산B', '생산C', '생산D', '생산E', '생산F', '생산G', '생산H'].forEach(l => assert.ok(chipJs.includes("'" + l + "'"), '생산 라벨 누락: ' + l));
  assert.ok(chipJs.includes("지원 중 · 바로 이동"), '홈 화면 칩 문구가 없다');
  assert.ok(chipJs.includes("'로 돌아가기'") || chipJs.includes('로 돌아가기'), '복귀 칩 문구가 없다');
  assert.ok(chipJs.includes("jisu-worker-session-v1") && chipJs.includes("jisu-admin-session-v1"), '세션 키 참조가 없다');
  assert.ok(chipJs.includes("temp_zone_passes"), 'RTDB temp_zone_passes 구독이 없다');

  /* 가짜 더미 인물 사진 하드코딩 0 — 아바타는 JISU_LOGIN.state.users 에서만 읽는다 */
  const iH = INDEX.indexOf('<script id="inbound-hero-gallery-js">');
  const js = INDEX.slice(iH, INDEX.indexOf('</script>', iH));
  assert.ok(js.includes('api.state && api.state.users'), '작업자 목록을 JISU_LOGIN.state.users 에서 읽지 않는다');
  assert.equal(/<img[^>]+(avatar|profile)[^>]+src="(https?:|\.\/assets\/)/i.test(INDEX), false, '가짜 인물 사진이 하드코딩돼 있다');
  assert.equal(/shift-avatar-item[^>]*>\s*<img[^>]+src="(?!data:)/.test(INDEX), false, '정적 더미 아바타가 있다');
  assert.ok(js.includes("'data:image/(png|jpeg|jpg|webp|gif);base64'") || js.includes('data:image\\/(png|jpeg|jpg|webp|gif);base64'), '사진 data URL 안전 검증이 없다');
  assert.ok(js.includes('.shift-avatar-pill') && js.includes('.shift-add-btn') && js.includes('근무자 선택'), '아바타 알약/시트 구성 코드가 없다');
  assert.ok(js.includes('대근 교체') && js.includes('임시 추가'), '대근 교체/임시 추가 모드가 없다');
  /* 2026-12-20 초대 요청 바텀시트 — 작업자 (+) → pending 요청만 등록 */
  assert.ok(js.includes('대근·지원 초대 요청') && js.includes('초대 요청 보내기'), '초대 요청 바텀시트 문구가 없다');
  assert.ok(js.includes("var K_REQS = 'jisu-temp-zone-requests-v1';"), '요청 로컬 캐시 키가 없다');
  assert.ok(js.includes('function submitTempZoneRequest(') && js.includes('function openInviteSheet('), '초대 요청 함수가 없다');
  assert.ok(js.includes('temp_zone_requests') && js.includes("status: 'pending'"), 'temp_zone_requests pending 등록이 없다');

  /* login-gate.js — 사용자/세션 변화 알림 훅 + 관리자 창 대근·지원 초대 승인 */
  assert.ok(GATE.includes("new CustomEvent('jisu-auth-changed')"), 'login-gate.js 에 아바타 갱신 알림이 없다');
  assert.ok(GATE.includes('function saveUsersLocal() { writeJson(K_USERS, S.users); notifyZoneAvatars(); }'), 'saveUsersLocal 알림이 없다');
  assert.ok(GATE.includes("var K_TZREQ = 'jisu-temp-zone-requests-v1';"), '관리자 창 요청 캐시 키가 없다');
  assert.ok(GATE.includes('대근·지원 초대 승인'), '관리자 창 초대 승인 섹션 제목이 없다');
  assert.ok(GATE.includes('function approveTempZoneRequest(') && GATE.includes('function rejectTempZoneRequest('), '승인/거절 함수가 없다');
  assert.ok(GATE.includes('grant(tzPassAdapter(), ROOT, shiftKey, s, worker, req.toZone, modeArg)'), '승인이 grantTempZonePass 로 발급하지 않는다');
  assert.ok(INDEX.includes('<script src="./login-gate.js?v=202612200030"></script>'), 'login-gate.js 캐시 버스팅이 갱신되지 않았다');
});

/* ── 2. database.rules.json ──────────────────────────────────────────────── */
test('② database.rules.json — shift_overrides · temp_zone_passes · temp_zone_audit 관리자 전용 규칙(기존 규칙 무파손)', () => {
  const j = RULES.rules.jisu;
  assert.deepEqual(j.shift_overrides, {
    '.read': "auth != null && (auth.token.role === 'admin' || auth.token.approved === true)",
    '.write': "auth != null && auth.token.role === 'admin'"
  });
  assert.deepEqual(j.temp_zone_passes, {
    '.read': "auth != null && (auth.token.role === 'admin' || auth.token.approved === true)",
    '.write': "auth != null && auth.token.role === 'admin'"
  });
  assert.deepEqual(j.temp_zone_audit, {
    '.read': "auth != null && auth.token.role === 'admin'",
    '.write': "auth != null && auth.token.role === 'admin'"
  });
  /* 2026-12-20: 대근·지원 초대 요청 temp_zone_requests — 승인 작업자 pending 생성 / admin 승인·관리 */
  const tzr = j.temp_zone_requests;
  assert.equal(tzr['.read'], "auth != null && (auth.token.role === 'admin' || auth.token.approved === true)");
  const cell = tzr['$shiftKey']['$reqId'];
  assert.match(cell['.write'], /auth != null && \(auth\.token\.role === 'admin' \|\| \(auth\.token\.approved === true && !data\.exists\(\) && newData\.exists\(\) && newData\.child\('status'\)\.val\(\) === 'pending'\)\)/);
  assert.match(cell['.validate'], /newData\.hasChildren\(\['status', 'fromZone', 'toZone', 'workerKey', 'workerName', 'requestedBy', 'mode', 'ts'\]\)/);
  assert.match(cell['.validate'], /matches\(\/\^\(pending\|approved\|rejected\)\$\/\)/);
  assert.match(cell['.validate'], /matches\(\/\^\(cover\|support\)\$\/\)/);
  ['status', 'fromZone', 'toZone', 'workerKey', 'workerName', 'requestedBy', 'requestedByName', 'mode', 'ts', 'reqId', 'decidedBy', 'decidedAt'].forEach(k => {
    assert.ok(cell['$k']['.validate'].includes("'" + k + "'"), '$k 허용 목록에 ' + k + ' 가 없다');
  });
  /* 기존 규칙 그대로 */
  assert.equal(j[".read"], "auth != null && auth.token.role === 'admin'");
  /* 2026-12-21 버그 2 — 홈 구역 조건은 그대로 두고 활성 임시 구역 패스(temp_zone_active)도 허용하도록 확장 */
  const TZ_ACTIVE = "auth.uid != null && root.child('jisu/temp_zone_active').child(auth.uid).child('active').val() === true && root.child('jisu/temp_zone_active').child(auth.uid).child('expiresAt').val() > now && root.child('jisu/temp_zone_active').child(auth.uid).child('toZone').val() === ";
  assert.equal(j.v2['$part']['.read'], "auth != null && auth.token.approved === true && (auth.token.zone === $part || (" + TZ_ACTIVE + "$part))");
  assert.equal(j.v2['$part']['.write'], "auth != null && auth.token.approved === true && (auth.token.zone === $part || (" + TZ_ACTIVE + "$part))");
  assert.equal(j.photos['$zone']['.read'], "auth != null && auth.token.approved === true && (auth.token.zone === $zone || (" + TZ_ACTIVE + "$zone))");
  assert.equal(j.photos['$zone']['.write'], "auth != null && auth.token.approved === true && (auth.token.zone === $zone || (" + TZ_ACTIVE + "$zone))");
  assert.ok(j.auth_users && j.zones && j.notices && j.push_subs, '기존 노드가 사라졌다');
});

/* ── 3. 가이드 4절 순수 함수 ─────────────────────────────────────────────── */
test('③ 가이드 함수 — canGrantTempPass · getShiftExpiresAt · canAccessZone · grantTempZonePass(mock db)', async () => {
  const p = await load({ width: 1440, wait: 400 });
  try {
    const w = p.w;
    ['getStrictAdminSession', 'isStrictAdmin', 'syncShiftAdminUI', 'canGrantTempPass', 'canAccessZone', 'getShiftExpiresAt',
      'openShiftSheetGuarded', 'grantTempZonePass', 'openShiftSheet', 'closeShiftSheet'].forEach(fn => {
      assert.equal(typeof w[fn], 'function', fn + ' 함수가 전역에 없다');
    });
    assert.equal(w.canGrantTempPass({ role: 'admin' }), true);
    assert.equal(w.canGrantTempPass({ role: 'dev' }), true);
    assert.equal(w.canGrantTempPass({ role: 'worker' }), false);
    assert.equal(w.canGrantTempPass({ role: 'leader' }), false);
    assert.equal(w.canGrantTempPass(null), false);

    /* getShiftExpiresAt — KST 08:00/18:00 경계 (epoch ms 정확) */
    const at = iso => new Date(iso);
    const exp = d => w.getShiftExpiresAt(d);
    assert.equal(exp(at('2026-12-19T07:59:00+09:00')), at('2026-12-19T08:00:00+09:00').getTime());
    assert.equal(exp(at('2026-12-19T08:00:00+09:00')), at('2026-12-19T18:00:00+09:00').getTime());
    assert.equal(exp(at('2026-12-19T17:59:59+09:00')), at('2026-12-19T18:00:00+09:00').getTime());
    assert.equal(exp(at('2026-12-19T18:00:00+09:00')), at('2026-12-20T08:00:00+09:00').getTime());
    assert.equal(exp(at('2026-12-19T23:30:00+09:00')), at('2026-12-20T08:00:00+09:00').getTime());
    assert.equal(w.shiftKeyOf(at('2026-12-19T07:30:00+09:00')), '2026-12-18_NIGHT');
    assert.equal(w.shiftKeyOf(at('2026-12-19T09:00:00+09:00')), '2026-12-19_DAY');
    assert.equal(w.shiftKeyOf(at('2026-12-19T19:00:00+09:00')), '2026-12-19_NIGHT');

    /* canAccessZone */
    const now = at('2026-12-19T10:00:00+09:00').getTime();
    assert.equal(w.canAccessZone({ role: 'admin' }, 'inbound', null, now).reason, 'admin');
    let rz = w.canAccessZone({ status: 'pending', zone: 'outbound' }, 'outbound', null, now);
    assert.equal(rz.allowed, false); assert.equal(rz.reason, 'denied');
    rz = w.canAccessZone({ status: 'approved', zone: 'outbound', key: 'k1' }, 'outbound', null, now);
    assert.equal(rz.allowed, true); assert.equal(rz.reason, 'home');
    assert.equal(w.canAccessZone({ status: 'approved', zone: 'outbound', key: 'k1' }, 'inbound', { k1: { active: true, toZone: 'inbound', expiresAt: now + 1 } }, now).reason, 'temp');
    assert.equal(w.canAccessZone({ status: 'approved', zone: 'outbound', key: 'k1' }, 'inbound', { k1: { active: true, toZone: 'inbound', expiresAt: now - 1 } }, now).allowed, false);
    assert.equal(w.canAccessZone({ status: 'approved', zone: 'outbound', key: 'k1' }, 'inbound', { k1: { active: false, toZone: 'inbound', expiresAt: now + 9999 } }, now).allowed, false);
    assert.equal(w.canAccessZone({ status: 'approved', zone: 'outbound', key: 'k1' }, 'pitch', { k1: { active: true, toZone: 'inbound', expiresAt: now + 9999 } }, now).allowed, false);
    assert.equal(w.canAccessZone(null, 'inbound', null, now).allowed, false);

    /* grantTempZonePass — 비관리자/미승인 차단 */
    const calls = [];
    const mockDb = { ref: () => ({ update: u => { calls.push(u); return Promise.resolve(); } }) };
    const actor = { role: 'admin', id: 'JISU' };
    const worker = { key: 'u_out1', name: '김출고', zone: 'outbound', status: 'approved' };
    assert.throws(() => w.grantTempZonePass(mockDb, 'jisu', '2026-12-19_DAY', { role: 'worker', id: 'x' }, worker, 'inbound', 'cover'), /관리자만 실행할 수 있습니다/);
    assert.throws(() => w.grantTempZonePass(mockDb, 'jisu', '2026-12-19_DAY', actor, { key: 'u_p', name: '대기', zone: 'inbound', status: 'pending' }, 'inbound', 'cover'), /승인된 작업자에게만/);
    assert.equal(calls.length, 0, '차단된 호출이 DB 에 쓰였다');
    await w.grantTempZonePass(mockDb, 'jisu', '2026-12-19_DAY', actor, worker, 'inbound', 'extra');
    assert.equal(calls.length, 1);
    const upd = calls[0];
    const passKey = Object.keys(upd).find(k => k.includes('/temp_zone_passes/'));
    const auditKey = Object.keys(upd).find(k => k.includes('/temp_zone_audit/'));
    assert.equal(passKey, 'jisu/temp_zone_passes/2026-12-19_DAY/u_out1');
    assert.match(auditKey, /^jisu\/temp_zone_audit\/\d+_u_out1$/);
    const pass = upd[passKey], audit = upd[auditKey];
    assert.equal(pass.workerKey, 'u_out1'); assert.equal(pass.fromZone, 'outbound'); assert.equal(pass.toZone, 'inbound');
    assert.equal(pass.mode, 'support'); assert.equal(pass.grantedBy, 'JISU'); assert.equal(pass.active, true);
    assert.equal(pass.expiresAt, w.getShiftExpiresAt(new Date(pass.grantedAt)));
    assert.equal(audit.actor, 'JISU'); assert.equal(audit.target, 'u_out1'); assert.equal(audit.fromZone, 'outbound');
    assert.equal(audit.toZone, 'inbound'); assert.equal(audit.shiftKey, '2026-12-19_DAY'); assert.equal(audit.mode, 'support'); assert.equal(audit.ts, pass.grantedAt);
    /* 원래 소속(homeZone)은 건드리지 않는다 — auth_users 쓰기 경로 없음 */
    assert.equal(Object.keys(upd).some(k => k.includes('auth_users')), false, 'homeZone 을 덮어쓴다');
    assert.equal(p.errors.length, 0, p.errors.join(' | '));
  } finally { p.w.__jisuClosed = true; }
});

/* ── 4. 관리자 화면 — 아바타 알약 + (+) + 근무자 선택 바텀시트 ─────────────── */
test('④ 관리자 — 14개 헤더 아바타 알약 + (+) 노출 · 시트에서 임시 추가 적용 → 로컬 패스 저장·알약 반영', async () => {
  const p = await load({ admin: true, users: USERS, width: 1440, wait: 1100 });
  try {
    const w = p.w, d = w.document;
    assert.equal(d.body.classList.contains('is-jisu-admin'), true, 'body.is-jisu-admin 이 없다');
    const roots = [...d.querySelectorAll('.hotspot-wrapper[id^="hotspot-"]')];
    assert.equal(roots.length, 14);
    roots.forEach(r => {
      const pill = r.querySelector('.enscape-header .shift-avatar-pill');
      assert.ok(pill, r.id + ' 아바타 알약이 없다');
      const add = pill.querySelector('.shift-add-btn');
      assert.ok(add, r.id + ' (+) 버튼이 없다');
      assert.equal(add.hidden, false); assert.equal(add.disabled, false);
      assert.equal(add.getAttribute('aria-hidden'), 'false');
      /* ✕ 는 여전히 헤더 마지막 자식 */
      const head = r.querySelector('.enscape-header');
      assert.equal(head.lastElementChild, head.querySelector('.enscape-close-x'), r.id + ' ✕ 마지막 자식 아님');
    });
    assert.ok(d.getElementById('inbShiftOpenBtn'), 'INBOUND (+) id 가 없다');
    /* OUTBOUND 알약 — 승인된 김출고 사진 1명, PITCH 알약 — 이피치(사진)+박피치(첫 글자) 2명, 미승인/타 구역 미포함 */
    const outPill = d.querySelector('#hotspot-outbound .shift-avatar-pill');
    const outAv = [...outPill.querySelectorAll('.shift-avatar-item')];
    assert.equal(outAv.length, 1, 'OUTBOUND 아바타 수가 다르다');
    assert.equal(outAv[0].querySelector('img').getAttribute('src'), PHOTO_A, 'OUTBOUND 승인 작업자 사진이 아니다');
    const pitAv = [...d.querySelectorAll('#hotspot-pitch .shift-avatar-item')];
    assert.equal(pitAv.length, 2, 'PITCH 아바타 수가 다르다');
    assert.ok(pitAv.some(x => x.classList.contains('shift-avatar-initial') && x.textContent === '박'), '사진 없는 작업자는 첫 글자 원형 뱃지여야 한다');
    assert.equal(d.querySelector('#hotspot-inbound .shift-avatar-item'), null, '미승인 작업자가 알약에 나왔다');
    /* 아바타 스택 클릭 → 작업자 목록 팝오버 */
    outPill.querySelector('.shift-avatar-stack').click();
    const pop = d.querySelector('.zone-av-pop');
    assert.ok(pop, '작업자 목록 팝오버가 없다');
    assert.ok(pop.textContent.includes('김출고'), '팝오버에 작업자 이름이 없다');
    d.body.click();
    assert.equal(d.querySelector('.zone-av-pop'), null, '바깥 클릭으로 팝오버가 닫히지 않는다');

    /* (+) 클릭 → 근무자 선택 바텀시트 (관리자) */
    outPill.querySelector('.shift-add-btn').click();
    let sheet = d.querySelector('.shift-sheet');
    assert.ok(sheet, '근무자 선택 바텀시트가 열리지 않았다');
    assert.equal(sheet.querySelector('.shift-sheet-title').textContent.trim(), '근무자 선택');
    const rows = [...sheet.querySelectorAll('.shift-worker-row')];
    assert.equal(rows.length, 2, '후보(다른 구역 승인 작업자) 수가 다르다: ' + rows.length);
    assert.ok(rows.every(r => r.getAttribute('data-worker-zone') === 'pitch'), '후보가 타 구역 승인 작업자가 아니다');
    const modes = [...sheet.querySelectorAll('.shift-mode-btn')].map(b => b.textContent.trim());
    assert.deepEqual(modes, ['대근 교체', '임시 추가']);
    const apply = sheet.querySelector('.shift-sheet-apply');
    assert.equal(apply.disabled, true, '선택 전 적용하기가 활성이다');
    /* 이피치 선택 + 임시 추가 → 적용하기 */
    const rowPit1 = rows.find(r => r.getAttribute('data-worker-key') === 'u_pit1');
    rowPit1.click();
    assert.equal(apply.disabled, false);
    sheet.querySelector('.shift-mode-btn[data-mode="extra"]').click();
    assert.equal(sheet.querySelector('.shift-mode-btn[data-mode="extra"]').getAttribute('aria-pressed'), 'true');
    apply.click();
    await sleep(300);
    assert.equal(d.querySelector('.shift-sheet'), null, '적용 후 시트가 닫히지 않았다');
    const cache = JSON.parse(w.localStorage.getItem('jisu-temp-zone-passes-v1') || '{}');
    const sk = kstShiftKey();
    const pass = cache[sk] && cache[sk].u_pit1;
    assert.ok(pass, '로컬 패스 캐시에 발급 기록이 없다');
    assert.equal(pass.toZone, 'outbound'); assert.equal(pass.fromZone, 'pitch'); assert.equal(pass.mode, 'support'); assert.equal(pass.active, true);
    assert.ok(pass.expiresAt > Date.now(), '만료 시각이 지났다');
    assert.equal(pass.grantedBy, '7777');
    /* 알약 즉시 반영 — OUTBOUND 아바타 2명(김출고 + 임시 이피치) */
    const outAv2 = [...d.querySelectorAll('#hotspot-outbound .shift-avatar-item')];
    assert.equal(outAv2.length, 2, '임시 작업자가 알약에 반영되지 않았다');
    assert.ok(outAv2.some(x => x.classList.contains('is-temp')), '임시 작업자 표시(is-temp)가 없다');
    assert.ok(d.querySelector('.shift-toast') && d.querySelector('.shift-toast').textContent.includes('임시추가'.replace('임시추가', 'support')), '감사 토스트가 없다');
    const ck = [...d.querySelectorAll('#hotspot-pitch .shift-avatar-item')];
    assert.equal(ck.length, 2, '원래 소속(PITCH) 알약은 그대로여야 한다');
    assert.equal(p.errors.length, 0, p.errors.join(' | '));
  } finally { p.w.__jisuClosed = true; }
});

/* ── 5. 작업자 화면 — (+) 노출 · 초대 요청 pending 등록만 · 발급 가드 차단 ───── */
test('⑤ 작업자 화면 — (+) 노출·클릭 → 대근·지원 초대 요청 바텀시트 → pending 요청만 등록(패스 발급 0)', async () => {
  const p = await load({ worker: WORKER_OUT, users: USERS, width: 412, url: 'https://jisu.test/POSCO-M/JISU/?zone=outbound', wait: 900 });
  try {
    const w = p.w, d = w.document;
    assert.equal(d.body.classList.contains('is-jisu-admin'), false, '작업자 화면에 is-jisu-admin 이 붙었다');
    assert.equal(d.documentElement.classList.contains('worker-zone-only'), true, '?zone= 작업자 화면이 아니다');
    /* 2026-12-20: (+) 는 작업자에게도 보이고 동작한다 */
    const adds = [...d.querySelectorAll('.shift-add-btn')];
    assert.equal(adds.length, 14, '(+) 버튼이 14개가 아니다');
    adds.forEach(b => {
      assert.equal(b.hidden, false, '작업자 (+) 가 hidden 이다');
      assert.equal(b.disabled, false, '작업자 (+) 가 disabled 이다');
      assert.equal(b.getAttribute('aria-hidden'), 'false');
    });
    const outAdd = d.querySelector('#hotspot-outbound .shift-add-btn');
    assert.notEqual(w.getComputedStyle(outAdd).display, 'none', '작업자 (+) 계산 스타일이 none 이다');
    assert.equal(w.getComputedStyle(d.querySelector('#hotspot-outbound .shift-avatar-stack')).cursor, 'default', '아바타 스택이 읽기 전용 모양이 아니다');
    /* 아바타 알약은 그대로 보인다 (김출고) */
    assert.equal(d.querySelectorAll('#hotspot-outbound .shift-avatar-item').length, 1);

    /* 발급·관리자 시트 가드는 그대로 차단 */
    assert.equal(w.isStrictAdmin(), false);
    assert.equal(w.canGrantTempPass(w.getStrictAdminSession()), false);
    let openedSheet = 0;
    w.openShiftSheetGuarded(() => { openedSheet++; });
    assert.equal(openedSheet, 0, 'openShiftSheetGuarded 가 작업자를 통과시켰다');
    w.openShiftSheet('outbound');
    assert.equal(d.querySelector('.shift-sheet'), null, 'openShiftSheet 직접 호출로 시트가 열렸다');
    assert.throws(() => w.grantTempZonePass({ ref: () => ({ update: () => Promise.resolve() }) }, 'jisu', '2026-12-19_DAY', w.getStrictAdminSession() || { role: 'worker' }, { key: 'u_out1', zone: 'outbound', status: 'approved' }, 'inbound', 'cover'), /관리자만/);

    /* (+) 클릭 → 대근·지원 초대 요청 바텀시트 */
    outAdd.click();
    let sheet = d.querySelector('.shift-sheet');
    assert.ok(sheet, '초대 요청 바텀시트가 열리지 않았다');
    assert.equal(sheet.querySelector('.shift-sheet-title').textContent.trim(), '대근·지원 초대 요청');
    assert.deepEqual([...sheet.querySelectorAll('.shift-mode-btn')].map(b => b.textContent.trim()), ['대근 요청', '지원 요청']);
    const rows = [...sheet.querySelectorAll('.shift-worker-row')];
    assert.equal(rows.length, 2, '후보(타 구역 승인 작업자) 수가 다르다: ' + rows.length);
    assert.ok(rows.every(r => r.getAttribute('data-worker-zone') === 'pitch'), '후보가 타 구역 승인 작업자가 아니다');
    const sendBtn = sheet.querySelector('.shift-sheet-apply');
    assert.equal(sendBtn.disabled, true, '선택 전 초대 요청 보내기가 활성이다');
    rows.find(r => r.getAttribute('data-worker-key') === 'u_pit1').click();
    assert.equal(sendBtn.disabled, false);
    sheet.querySelector('.shift-mode-btn[data-mode="support"]').click();
    assert.equal(sheet.querySelector('.shift-mode-btn[data-mode="support"]').getAttribute('aria-pressed'), 'true');
    sendBtn.click();
    await sleep(300);
    assert.equal(d.querySelector('.shift-sheet'), null, '요청 후 시트가 닫히지 않았다');
    /* pending 요청만 등록 — 즉시 패스 발급 0 */
    const sk = kstShiftKey();
    const reqs = JSON.parse(w.localStorage.getItem('jisu-temp-zone-requests-v1') || '{}');
    const bucket = reqs[sk] || {};
    const ids = Object.keys(bucket);
    assert.equal(ids.length, 1, 'pending 초대 요청 수가 다르다: ' + ids.length);
    const req = bucket[ids[0]];
    assert.equal(req.status, 'pending'); assert.equal(req.fromZone, 'pitch'); assert.equal(req.toZone, 'outbound');
    assert.equal(req.workerKey, 'u_pit1'); assert.equal(req.workerName, '이피치'); assert.equal(req.requestedBy, 'u_out1');
    assert.equal(req.mode, 'support'); assert.ok(typeof req.ts === 'number' && req.ts > 0);
    assert.equal(typeof req.reqId, 'string');
    const passCache = JSON.parse(w.localStorage.getItem('jisu-temp-zone-passes-v1') || '{}');
    assert.equal(Object.keys(passCache[sk] || {}).length, 0, '작업자 요청으로 패스가 바로 발급됐다');
    /* RTDB 있으면 temp_zone_requests 에도 저장된다 */
    const remote = p.fake.getServer('jisu/temp_zone_requests/' + sk + '/' + ids[0]);
    assert.ok(remote && remote.status === 'pending' && remote.workerKey === 'u_pit1', 'RTDB temp_zone_requests 에 pending 이 없다');
    /* 요청 후 (+) 에 대기 표시가 붙는다 */
    assert.equal(d.querySelector('#hotspot-outbound .shift-add-btn').classList.contains('has-req'), true, '(+) 에 대기 표시(has-req)가 없다');
    assert.ok(d.querySelector('.shift-toast') && d.querySelector('.shift-toast').textContent.includes('관리자 승인'), '요청 등록 토스트가 없다');
    assert.equal(p.errors.length, 0, p.errors.join(' | '));
  } finally { p.w.__jisuClosed = true; }
});

/* ── 5-2. 관리자 창(#jgAdmin) — 대근·지원 초대 승인 → temp_zone_passes 발급 ───── */
test('⑤-2 관리자 창 — 대기 초대 요청 표시 · 승인 시 grantTempZonePass 로 1교대 패스 발급 · 거절 시 rejected', async () => {
  const sk = kstShiftKey();
  const reqA = { status: 'pending', fromZone: 'pitch', toZone: 'outbound', workerKey: 'u_pit1', workerName: '이피치', requestedBy: 'u_out1', requestedByName: '김출고', mode: 'support', ts: Date.now() - 1000, reqId: 'reqA' };
  const reqB = { status: 'pending', fromZone: 'pitch', toZone: 'outbound', workerKey: 'u_pit2', workerName: '박피치', requestedBy: 'u_out1', requestedByName: '김출고', mode: 'cover', ts: Date.now() - 500, reqId: 'reqB' };
  const p = await load({ admin: true, users: USERS, width: 1440, storage: { 'jisu-temp-zone-requests-v1': { [sk]: { reqA, reqB } } }, wait: 1000 });
  try {
    const w = p.w, d = w.document;
    /* 로그인 버튼 배지에 대기 가입 1건 + 초대 요청 2건 = 3 */
    const badge = d.querySelector('#loginBtn .jg-badge');
    assert.ok(badge && badge.textContent === '3', '로그인 버튼 배지에 초대 요청 수가 없다: ' + (badge && badge.textContent));
    w.JISU_LOGIN.openPanel();
    const panel = d.getElementById('jgAdmin');
    assert.ok(panel && panel.classList.contains('on'), '관리자 창이 열리지 않았다');
    const card = d.getElementById('jgAdminCard');
    assert.ok(card.textContent.includes('대근·지원 초대 승인'), '관리자 창에 대근·지원 초대 승인 섹션이 없다');
    assert.equal(card.querySelectorAll('.jg-tzreq').length, 2, '대기 초대 요청이 2건으로 보여야 한다');
    assert.ok(card.textContent.includes('이피치') && card.textContent.includes('지원 요청'), '요청 내용이 표시되지 않는다');

    /* 승인 */
    const okBtn = card.querySelector('[data-jg-act="tz-ok"][data-jg-req="reqA"]');
    assert.ok(okBtn, '승인 버튼이 없다');
    okBtn.click();
    await sleep(400);
    const passCache = JSON.parse(w.localStorage.getItem('jisu-temp-zone-passes-v1') || '{}');
    const pass = passCache[sk] && passCache[sk].u_pit1;
    assert.ok(pass, '승인 후 temp_zone_passes 가 발급되지 않았다');
    assert.equal(pass.workerKey, 'u_pit1'); assert.equal(pass.fromZone, 'pitch'); assert.equal(pass.toZone, 'outbound');
    assert.equal(pass.mode, 'support'); assert.equal(pass.active, true); assert.equal(pass.grantedBy, '7777');
    assert.ok(pass.expiresAt > Date.now() && pass.expiresAt === w.getShiftExpiresAt(new Date(pass.grantedAt)), '만료 시각이 교대 경계가 아니다');
    const passRemote = p.fake.getServer('jisu/temp_zone_passes/' + sk + '/u_pit1');
    assert.ok(passRemote && passRemote.toZone === 'outbound' && passRemote.active === true, 'RTDB temp_zone_passes 에 발급되지 않았다');
    const reqsAfter = JSON.parse(w.localStorage.getItem('jisu-temp-zone-requests-v1') || '{}');
    assert.equal(reqsAfter[sk].reqA.status, 'approved', '요청이 approved 로 바뀌지 않았다');
    assert.equal(reqsAfter[sk].reqA.decidedBy, '7777');
    assert.equal(reqsAfter[sk].reqB.status, 'pending', '다른 요청이 같이 바뀌었다');
    assert.equal(p.fake.getServer('jisu/temp_zone_requests/' + sk + '/reqA/status'), 'approved');
    assert.equal(card.querySelectorAll('.jg-tzreq').length, 1, '승인한 요청이 목록에서 사라지지 않았다');

    /* 거절 */
    card.querySelector('[data-jg-act="tz-no"][data-jg-req="reqB"]').click();
    await sleep(300);
    const reqs2 = JSON.parse(w.localStorage.getItem('jisu-temp-zone-requests-v1') || '{}');
    assert.equal(reqs2[sk].reqB.status, 'rejected', '거절이 rejected 로 바뀌지 않았다');
    const passCache2 = JSON.parse(w.localStorage.getItem('jisu-temp-zone-passes-v1') || '{}');
    assert.equal(Object.keys(passCache2[sk] || {}).length, 1, '거절된 요청으로 패스가 발급됐다');
    assert.equal(card.querySelectorAll('.jg-tzreq').length, 0, '거절 후 목록이 비지 않았다');
    assert.ok(card.textContent.includes('대기 중인 대근·지원 초대 요청이 없습니다.'), '빈 목록 안내가 없다');
    /* 발급된 패스가 알약(OUTBOUND)에 임시 작업자로 보인다 */
    const outAv = [...d.querySelectorAll('#hotspot-outbound .shift-avatar-item')];
    assert.ok(outAv.some(x => x.classList.contains('is-temp')), '임시 작업자가 알약에 반영되지 않았다');
    assert.equal(p.errors.length, 0, p.errors.join(' | '));
  } finally { p.w.__jisuClosed = true; }
  await sleep(300);
});

/* ── 6. 전환 칩 ───────────────────────────────────────────────────────────── */
test('⑥ 전환 칩 — 홈 화면 "OO 지원 중 · 바로 이동"(주황) / 임시 구역 "OO로 돌아가기"(파랑) / 만료 숨김·홈 복귀 / 관리자 숨김', async () => {
  const sk = kstShiftKey();
  const pass = { u_out1: { workerKey: 'u_out1', fromZone: 'outbound', toZone: 'inbound', mode: 'support', grantedBy: '7777', grantedAt: Date.now(), expiresAt: Date.now() + 3600000, active: true } };
  /* 홈(OUTBOUND) 화면 */
  let p = await load({ worker: WORKER_OUT, users: USERS, passes: { [sk]: pass }, width: 412, url: 'https://jisu.test/POSCO-M/JISU/?zone=outbound', wait: 800 });
  try {
    const w = p.w, chip = w.document.getElementById('tzSwitchChip');
    assert.ok(chip && chip.className.includes('tz-switch-chip'), '#tzSwitchChip 이 없다');
    assert.equal(chip.hidden, false, '홈 화면에서 칩이 숨겨져 있다');
    assert.equal(chip.classList.contains('is-return'), false, '홈 화면 칩이 복귀 스타일이다');
    assert.equal(chip.textContent.trim(), '입고 지원 중 · 바로 이동');
    assert.equal(w.getComputedStyle(chip).backgroundColor, 'rgba(255, 247, 237, 0.94)');
    chip.click();
    assert.equal(w.jisuZoneSwitchChip.getLastGo(), 'inbound', '칩 클릭이 입고 화면으로 이동하지 않는다');
    assert.equal(p.errors.length, 0, p.errors.join(' | '));
  } finally { p.w.__jisuClosed = true; }

  /* 임시 구역(INBOUND) 화면 */
  p = await load({ worker: WORKER_OUT, users: USERS, passes: { [sk]: pass }, width: 412, url: 'https://jisu.test/POSCO-M/JISU/?zone=inbound', wait: 800 });
  try {
    const w = p.w, chip = w.document.getElementById('tzSwitchChip');
    assert.equal(chip.hidden, false, '임시 구역 화면에서 칩이 숨겨져 있다');
    assert.equal(chip.classList.contains('is-return'), true, '임시 구역 칩이 복귀 스타일이 아니다');
    assert.equal(chip.textContent.trim(), '출고로 돌아가기');
    assert.equal(w.getComputedStyle(chip).color, 'rgb(29, 78, 216)');
    chip.click();
    assert.equal(w.jisuZoneSwitchChip.getLastGo(), 'outbound', '칩 클릭이 홈으로 복귀하지 않는다');
    assert.equal(p.errors.length, 0, p.errors.join(' | '));
  } finally { p.w.__jisuClosed = true; }

  /* 만료된 패스 — 칩 숨김 · 임시 구역 URL 에 있으면 홈으로 자동 복귀 */
  const expired = { u_out1: { workerKey: 'u_out1', fromZone: 'outbound', toZone: 'inbound', mode: 'cover', grantedBy: '7777', grantedAt: Date.now() - 9000000, expiresAt: Date.now() - 1000, active: true } };
  p = await load({ worker: WORKER_OUT, users: USERS, passes: { [sk]: expired }, width: 412, url: 'https://jisu.test/POSCO-M/JISU/?zone=inbound', wait: 800 });
  try {
    const w = p.w, chip = w.document.getElementById('tzSwitchChip');
    assert.equal(chip.hidden, true, '만료 패스인데 칩이 보인다');
    assert.equal(w.jisuZoneSwitchChip.getLastGo(), 'outbound', '만료된 임시 구역 URL 에서 홈으로 자동 복귀하지 않는다');
    assert.equal(p.errors.length, 0, p.errors.join(' | '));
  } finally { p.w.__jisuClosed = true; }

  /* 패스 없음 — 홈 화면 칩 숨김, 홈 이동 없음 */
  p = await load({ worker: WORKER_OUT, users: USERS, width: 412, url: 'https://jisu.test/POSCO-M/JISU/?zone=outbound', wait: 800 });
  try {
    const w = p.w, chip = w.document.getElementById('tzSwitchChip');
    assert.equal(chip.hidden, true, '패스가 없는데 칩이 보인다');
    assert.equal(w.jisuZoneSwitchChip.getLastGo(), '', '패스가 없는데 이동했다');
    assert.equal(p.errors.length, 0, p.errors.join(' | '));
  } finally { p.w.__jisuClosed = true; }

  /* 관리자에게는 칩을 띄우지 않는다 */
  p = await load({ admin: true, users: USERS, passes: { [sk]: pass }, width: 1440, url: 'https://jisu.test/POSCO-M/JISU/?zone=outbound', wait: 800 });
  try {
    const w = p.w, chip = w.document.getElementById('tzSwitchChip');
    assert.equal(chip.hidden, true, '관리자에게 칩이 보인다');
    assert.equal(p.errors.length, 0, p.errors.join(' | '));
  } finally { p.w.__jisuClosed = true; }
  await sleep(400);
});
