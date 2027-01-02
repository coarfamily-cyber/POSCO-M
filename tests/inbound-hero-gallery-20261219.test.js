// 실행: NODE_PATH=/workspace/repos/POSCO-M/node_modules node --test tests/inbound-hero-gallery-20261219.test.js
// 2026-12-19 수뽕 님 지시 (POSCO-M 가입 갤러리 선택 + INBOUND 히어로 교체)
//   ① 작업자 가입 화면: 카메라 촬영 버튼(#jgCam)·capture 입력 제거 → 갤러리 선택 단일 버튼(#jgAlb, "갤러리에서 사진 선택")과
//      capture 없는 #jgAlbInput 만 남긴다. 썸네일(#jgUpThumb) 클릭도 갤러리를 연다.
//      안내 문구 "얼굴이 잘 보이는 사진으로 갤러리에서 선택해 주세요".
//   ② INBOUND 헤더: 박스/테두리 없는 히어로 컷아웃(.inb-hero-cat, 기본 assets/inbound-hero-default.webp) + 하단 크림 웨이브(.inb-hero-wave)
//      · #hotspot-inbound 전용으로만 격리 · 기존 .enscape-logo-badge 숨김 · 다른 구역 무영향
//      · 히어로 자리(#inbHeroBtn) 클릭 → #inbHeroFileInput(accept=image/*, capture 없음) → 캔버스 최대 480px 리사이즈 →
//        즉시 img.src 반영 + localStorage['jisu-inbound-hero-photo-v1'] 저장/복원
//      · ✕ 닫기·INBOUND 타이틀·#ibStackBtn·#ibCamBtn 등 다른 클릭 요소를 가리지 않는다(히어로 z-index 1 < 타이틀/닫기 3)
// jsdom + 가짜 Firebase. 네트워크·운영 DB·푸시로 나가지 않는다.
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
        if (opt.session) w.localStorage.setItem('jisu-admin-session-v1', JSON.stringify({ role: 'dev', id: '7777', sid: 'hero_1', device: 'desktop', at: 1 }));
        w.localStorage.setItem('jisu-auto-excel-shift', '2026-12-19-am');
        if (opt.heroPhoto) w.localStorage.setItem('jisu-inbound-hero-photo-v1', opt.heroPhoto);
        if (opt.zonePhotos) Object.keys(opt.zonePhotos).forEach(z => w.localStorage.setItem('jisu-zone-hero-photo-v1:' + z, opt.zonePhotos[z]));
        if (opt.worker) w.localStorage.setItem('jisu-worker-session-v1', JSON.stringify(opt.worker));
        if (opt.users) w.localStorage.setItem('jisu-auth-users-v1', JSON.stringify(opt.users));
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
  await sleep(opt.wait || 700);
  return { w: dom.window, errors };
}

/* ── 정적 검증 ───────────────────────────────────────────────────────────── */
test('① 가입 화면 — 카메라 제거 · 갤러리 선택 단일 버튼 · capture 없음 · 안내 문구', () => {
  const eStart = GATE.indexOf("} else if (S.gateMode === 'enroll') {");
  assert.ok(eStart > 0, '가입 화면 분기를 찾지 못했다');
  const enroll = GATE.slice(eStart, GATE.indexOf("S.gateMode === 'pending'", eStart));
  assert.ok(enroll.length > 500, '가입 화면 템플릿을 찾지 못했다');
  assert.equal(/#jgCam['"<]/.test(enroll) || /id="jgCam"/.test(enroll), false, '카메라 버튼 #jgCam 이 남아 있다');
  assert.equal(enroll.includes('jgCamInput'), false, '카메라 입력 #jgCamInput 이 남아 있다');
  assert.equal(/capture\s*=/.test(enroll), false, '가입 화면에 capture 속성이 남아 있다(갤러리 전용이어야 함)');
  assert.match(enroll, /id="jgAlb"/, '갤러리 버튼 #jgAlb 이 없다');
  assert.match(enroll, /id="jgAlb"[^>]*>[\s\S]*?갤러리에서 사진 선택<\/button>/, '갤러리 버튼 문구가 "갤러리에서 사진 선택" 이 아니다');
  assert.match(enroll, /<input type="file" id="jgAlbInput" accept="image\/\*" style="display:none">/, '갤러리 입력 #jgAlbInput(accept=image/*, capture 없음)이 없다');
  assert.ok(enroll.includes('얼굴이 잘 보이는 사진으로 갤러리에서 선택해 주세요'), '안내 문구가 맞지 않는다');
  /* bindEnroll: 카메라 바인딩 제거 · 앨범 버튼과 썸네일 모두 갤러리 입력을 연다 */
  const bind = GATE.slice(GATE.indexOf('function bindEnroll()'), GATE.indexOf('/* ── 사진 주소 검증'));
  assert.equal(/jgCam|jgCamInput/.test(bind), false, 'bindEnroll 에 카메라 바인딩이 남아 있다');
  assert.match(bind, /var albBtn = \$\('jgAlb'\), albIn = \$\('jgAlbInput'\), thumb = \$\('jgUpThumb'\)/);
  assert.match(bind, /if \(albBtn\) albBtn\.addEventListener\('click', openGallery\);/);
  assert.match(bind, /if \(thumb\) thumb\.addEventListener\('click', openGallery\);/);
  assert.match(bind, /if \(albIn\) albIn\.click\(\)/);
  /* index.html 캐시 버스팅 */
  assert.ok(INDEX.includes('<script src="./login-gate.js?v=202612200030"></script>'), 'login-gate.js?v= 캐시 버스팅이 갱신되지 않았다');
});

const ALL_ZONES = ['production-a', 'production-b', 'production-c', 'production-d', 'production-e', 'production-f', 'production-g', 'production-h',
  'environment', 'outbound', 'inbound', 'packaging', 'packaging-d', 'pitch'];

test('② 전 구역 히어로 — 공통 CSS(.hotspot-wrapper[id^="hotspot-"]) · 14개 헤더 구조 · ✕ 마지막 자식 유지', () => {
  const iStyle = INDEX.indexOf('<style id="inbound-hero-cat-css">');
  assert.ok(iStyle > 0, '#inbound-hero-cat-css 스타일 블록이 없다');
  const css = INDEX.slice(INDEX.indexOf('>', iStyle) + 1, INDEX.indexOf('</style>', iStyle));
  const rules = [...css.matchAll(/([^{}]+)\{([^{}]*)\}/g)].map(m => ({ sel: m[1].replace(/\/\*[\s\S]*?\*\//g, '').trim(), body: m[2] }));
  assert.ok(rules.length >= 20, 'CSS 규칙이 너무 적다');
  /* 히어로·알약 규칙은 모두 .hotspot-wrapper[id^="hotspot-"] 로 공통 적용(구역별 하드코딩 0)
     — body 에 붙는 팝오버(.zone-av-pop)·바텀시트(.shift-sheet)·토스트(.shift-toast)·임시패스 표시만 전역 허용 */
  const globalOk = sel => /^(\.zone-av-pop|\.shift-sheet|\.shift-toast|\.shift-mode-btn|\.shift-worker)/.test(sel);
  rules.forEach(r => {
    const sels = r.sel.split(',').map(x => x.trim()).filter(Boolean);
    sels.forEach(sel => {
      if (sel.startsWith('@') || sel.includes('{')) return;
      if (globalOk(sel)) return;
      assert.ok(sel.startsWith('html.pastel-ui body') && sel.includes(':not(#z1#z2#z3#z4#z5)'), '공통 파스텔 격리 선택자가 아니다: ' + sel);
      assert.ok(sel.includes('.hotspot-wrapper[id^="hotspot-"]'), 'hotspot 공통 범위가 아니다: ' + sel);
      assert.equal(/#hotspot-(outbound|pitch|packaging|environment|production|inbound)/.test(sel), false, '특정 구역을 하드코딩한다: ' + sel);
    });
  });
  /* 로고 배지 숨김(작업자 사진 .jg-wbadge 포함) */
  assert.match(css, /\.hotspot-wrapper\[id\^="hotspot-"\] \.enscape-logo-badge,\s*html\.pastel-ui body:not\(#z1#z2#z3#z4#z5\):not\(#zz\) \.hotspot-wrapper\[id\^="hotspot-"\] \.enscape-logo-badge\.jg-wbadge\s*\{\s*display: none !important;/);
  /* 헤더: 박스 없는 히어로 영역 · 히어로 z-index 1 · 타이틀/닫기 z-index 3 · 웨이브 2(pointer-events none) */
  const header = rules.find(r => /\.hotspot-wrapper\[id\^="hotspot-"\] \.enscape-header$/.test(r.sel) && r.body.includes('padding-left'));
  assert.ok(header, '공통 헤더 규칙이 없다');
  assert.match(header.body, /overflow:\s*hidden !important/);
  /* 2026-12-20 자동 간격: 제목 시작선 = 히어로 실제 오른쪽 끝(--inb-hero-end-x) + 14px (JS 전에는 --inb-title-pad-left 로 폴백) */
  assert.match(header.body, /padding-left:\s*calc\(var\(--inb-hero-end-x\) \+ var\(--inb-hero-gap\)\) !important/);
  assert.match(css, /--inb-hero-gap:\s*14px;/);
  assert.match(css, /--inb-hero-end-x:\s*calc\(var\(--inb-title-pad-left\) - var\(--inb-hero-gap\)\);/);
  /* 2026-12-20 2차(수뽕 님): 물결 위 헤더는 본문(#faf7e6)보다 한 톤 따뜻한 베이지·라떼 그라디언트 — 14개 구역 공통 */
  assert.match(header.body, /background:\s*linear-gradient\(180deg, #f3ebd3 0%, #f6f0dc 100%\) !important/, '헤더 상단 따뜻한 베이지·라떼 그라디언트가 없다');
  const btn = rules.find(r => /\.inb-hero-btn$/.test(r.sel));
  assert.ok(btn, '.inb-hero-btn 규칙이 없다');
  assert.match(btn.body, /position:\s*absolute !important/);
  assert.match(btn.body, /background:\s*transparent !important/);
  assert.match(btn.body, /z-index:\s*1 !important/);
  const cat = rules.find(r => /\.inb-hero-cat$/.test(r.sel));
  assert.ok(cat, '.inb-hero-cat 규칙이 없다');
  assert.match(cat.body, /background:\s*transparent !important/);
  assert.match(cat.body, /border:\s*none !important/);
  assert.match(cat.body, /border-radius:\s*0 !important/);
  assert.match(cat.body, /box-shadow:\s*none !important/);
  assert.match(cat.body, /pointer-events:\s*none !important/);
  const wave = rules.find(r => /\.inb-hero-wave$/.test(r.sel));
  assert.ok(wave, '.inb-hero-wave 규칙이 없다');
  assert.match(wave.body, /pointer-events:\s*none !important/);
  assert.match(wave.body, /z-index:\s*2 !important/);
  /* 물결은 불투명 크림(#faf7e6)에 가깝게 — 헤더 베이지와의 S자 물결 경계가 살아나고 히어로 하단을 뒤로 덮는다 */
  /* 2026-12-20 야간 다크 글로우: stop 색만 CSS 변수(var(--ib-wave-c1 / c2, 크림 fallback))로 연결 — 주간 크림·야간 다크 차콜, opacity 유지 */
  assert.match(INDEX, /<linearGradient id="inbHeroWaveGrad" x1="0" y1="0" x2="0" y2="1">\s*<stop offset="0%" style="stop-color: var\(--ib-wave-c1, #faf7e6\);" stop-opacity="0\.94" \/>\s*<stop offset="26%" style="stop-color: var\(--ib-wave-c1, #faf7e6\);" stop-opacity="1" \/>\s*<stop offset="100%" style="stop-color: var\(--ib-wave-c2, #f9f6e7\);" stop-opacity="1" \/>\s*<\/linearGradient>/, '불투명 크림 웨이브 그라디언트가 없다');
  const top = rules.find(r => /\.enscape-title-group,\s*html\.pastel-ui body.*\.hotspot-wrapper\[id\^="hotspot-"\] \.enscape-close-x$/.test(r.sel));
  assert.ok(top, '타이틀·닫기 버튼 z-index 규칙이 없다');
  assert.match(top.body, /z-index:\s*3 !important/);
  /* 작업자 아바타 알약 · 관리자 전용 + 버튼(비관리자 숨김) */
  assert.match(css, /\.shift-avatar-pill\s*\{[^}]*position:\s*absolute !important/s, '.shift-avatar-pill 규칙이 없다');
  /* 2026-12-20: (+) 는 작업자 화면에도 똑같이 노출 · 작업자는 초대 요청(pending)만 등록(docs: tests/all-zones-hero-avatar-temp-pass-20261219) */
  assert.equal(/body:not\(\.is-jisu-admin\)[^{]*\.shift-add-btn[^{]*\{[^}]*display:\s*none !important/s.test(css), false, '비관리자 + 숨김 규칙이 남아 있다');
  assert.match(css, /html\.pastel-ui body:not\(#z1#z2#z3#z4#z5\):not\(#zz\)[^{]*\.enscape-header \.shift-add-btn\s*\{[^}]*display:\s*inline-flex !important/s, '모두에게 + 노출 규칙이 없다');
  assert.match(css, /body:not\(\.is-jisu-admin\)[^{]*\.shift-avatar-stack\s*\{\s*cursor:\s*default !important/, '비관리자 읽기 전용 아바타 스택 규칙이 없다');

  /* HTML 구조: 14개 구역 헤더 모두에 히어로 버튼 · 기본 이미지 · 파일 입력 · 웨이브, ✕ 는 마지막 자식 */
  const dom = new JSDOM('<!doctype html><html><body>' + INDEX.slice(INDEX.indexOf('<body'), INDEX.indexOf('</body>')) + '</body></html>');
  const doc = dom.window.document;
  const headers = [...doc.querySelectorAll('.hotspot-wrapper[id^="hotspot-"] .enscape-header')];
  assert.equal(headers.length, 14, '구역 헤더가 14개가 아니다: ' + headers.length);
  headers.forEach(h => {
    const root = h.closest('.hotspot-wrapper');
    const zone = root.id.replace('hotspot-', '');
    assert.ok(ALL_ZONES.includes(zone), '알 수 없는 구역: ' + zone);
    const hb = h.querySelector('.inb-hero-btn');
    assert.ok(hb && hb.getAttribute('data-zone-hero') === zone, zone + ' 히어로 버튼/ data-zone-hero 가 없다');
    assert.ok(hb.querySelector('img.inb-hero-cat[src="./assets/inbound-hero-default.webp?v=202612192250"]'), zone + ' 기본 히어로 이미지가 없다');
    const fi = h.querySelector('input.inb-hero-file[type="file"]');
    assert.ok(fi && fi.getAttribute('accept') === 'image/*' && !fi.hasAttribute('capture') && !fi.hasAttribute('multiple'), zone + ' 갤러리 입력(accept=image/*, capture 없음)이 없다');
    assert.ok(fi.style.display === 'none', zone + ' 파일 입력이 숨겨져 있지 않다');
    const wv = h.querySelector('svg.inb-hero-wave');
    assert.ok(wv && wv.querySelector('path[fill="url(#inbHeroWaveGrad)"]'), zone + ' 크림 웨이브가 없다');
    const cx = h.querySelector('.enscape-close-x');
    assert.ok(cx, zone + ' ✕ 닫기 버튼이 없다');
    assert.equal(h.lastElementChild, cx, zone + ' 에서 ✕ 가 헤더 마지막 자식이 아니다');
  });
  /* INBOUND 웨이브에 공유 그라디언트 1개만 정의 */
  assert.equal((INDEX.match(/id="inbHeroWaveGrad"/g) || []).length, 1, '웨이브 그라디언트 id 중복/누락');
  assert.equal((INDEX.match(/class="inb-hero-cat"/g) || []).length, 14, '히어로 이미지가 14개가 아니다');
  assert.equal((INDEX.match(/class="inb-hero-btn"/g) || []).length, 14, '히어로 버튼이 14개가 아니다');
  assert.equal((INDEX.match(/class="inb-hero-wave"/g) || []).length, 14, '히어로 웨이브가 14개가 아니다');
  /* 2026-12-20 큰 S자 물결(레퍼런스 12168): viewBox 480×80 · 14개 구역 공통 큰 S 곡선 · PC 60px/≤900 52px/≤360 46px */
  assert.equal((INDEX.match(/class="inb-hero-wave" viewBox="0 0 480 80"/g) || []).length, 14, '큰 물결 viewBox(0 0 480 80)가 14개가 아니다');
  assert.match(wave.body, /height:\s*var\(--inb-wave-h\) !important/, '웨이브 높이가 --inb-wave-h 가 아니다');
  assert.match(css, /--inb-wave-h:\s*60px;/, 'PC 큰 물결 높이(--inb-wave-h: 60px)가 없다');
  assert.match(css, /@media \(max-width: 900px\)[\s\S]*?--inb-wave-h:\s*52px;/, '모바일 큰 물결 높이(--inb-wave-h: 52px)가 없다');
  assert.match(css, /@media \(max-width: 360px\)[\s\S]*?--inb-wave-h:\s*46px;/, '초소형 폰 큰 물결 높이(--inb-wave-h: 46px)가 없다');
  assert.equal((INDEX.match(/M0,38 C55,54 110,63 175,64\.5 C220,54 305,11 380,11 C415,11 455,22 480,34 L480,80 L0,80 Z/g) || []).length, 14, '큰 S자 물결 곡선 path 가 14개 구역에 통일되지 않았다');
  assert.equal(/0 0 480 42|M0,18 C90,4 165,36 270,22/.test(INDEX), false, '예전 납작한 물결(viewBox 480 42)이 남아 있다');
  assert.equal(/class="inb-hero-file"[^>]*capture/.test(INDEX), false, '히어로 파일 입력에 capture 가 있다');
  /* 파스텔 카드 배경 공유 확인 — 웨이브 색상이 모든 구역 카드에 맞는다 */
  /* 2027-01-02 수뽕 님 "아니 달력 배경색으로" — 주간 카드 배경 = 달력 모달 리넨 베이지(#ece8dc → #e0d6c6) */
  assert.ok(/html\.pastel-ui\s*\{[^}]*--pv-bg-top:\s*#ece8dc;/.test(INDEX), '--pv-bg-top #ece8dc 토큰이 없다');
  assert.ok(/html\.pastel-ui\s*\{[^}]*--pv-bg-bottom:\s*#e0d6c6;/.test(INDEX), '--pv-bg-bottom #e0d6c6 토큰이 없다');
  assert.ok(INDEX.includes('.hotspot-wrapper[id^="hotspot-"] > .expand-card {\n  background: linear-gradient(180deg, var(--pv-bg-top) 0%, var(--pv-bg-bottom) 100%) !important;'), '전 구역 카드 공통 배경 그라디언트 규칙이 없다');
  /* 기본 이미지: 480px 투명 WebP */
  const buf = fs.readFileSync(path.join(ROOT, 'JISU', 'assets', 'inbound-hero-default.webp'));
  assert.equal(buf.slice(0, 4).toString(), 'RIFF'); assert.equal(buf.slice(8, 12).toString(), 'WEBP');
  const vp8x = buf.indexOf(Buffer.from('VP8X'));
  assert.ok(vp8x > 0, '확장 WebP(VP8X, 알파)가 아니다');
  assert.ok((buf[vp8x + 8] & 0x10) !== 0, '알파 채널 플래그가 없다');
  const w = 1 + buf.readUIntLE(vp8x + 12, 3), h = 1 + buf.readUIntLE(vp8x + 15, 3);
  assert.equal(w, 480, '기본 이미지 폭이 480px 이 아니다: ' + w);
  assert.ok(h > 200 && h < 480, '기본 이미지 높이가 이상하다: ' + h);
  assert.ok(buf.length < 120 * 1024, '기본 이미지가 너무 크다: ' + buf.length);
});

test('③ 히어로 갤러리 JS — 구역별 키 저장/복원 · 480px 캔버스 리사이즈 · 임시 구역 패스 가드 함수', () => {
  const i = INDEX.indexOf('<script id="inbound-hero-gallery-js">');
  assert.ok(i > 0, '#inbound-hero-gallery-js 스크립트가 없다');
  const js = INDEX.slice(i, INDEX.indexOf('</script>', i));
  assert.ok(js.includes("var KEY_PREFIX = 'jisu-zone-hero-photo-v1:';"), '개인계정별 localStorage 키 접두사가 다르다');
  assert.ok(js.includes("var LEGACY_KEY = 'jisu-inbound-hero-photo-v1';"), 'INBOUND 기존 키 호환 상수가 없다');
  assert.ok(js.includes("var LEGACY_ZONE = 'inbound';"), 'INBOUND 레거시 구역 상수가 없다');
  /* 2026-12-20 권한 분리: 저장 키는 개인계정별 jisu-zone-hero-photo-v1:<zone>:<workerKey>, 기존 공용 키는 읽기 호환만 */
  assert.ok(js.includes("localStorage.getItem(KEY_PREFIX + zone + ':' + workerKey)"), '개인계정별 키 복원이 없다');
  assert.ok(js.includes("localStorage.setItem(KEY_PREFIX + zone + ':' + workerKey, dataUrl)"), '개인계정별 키 저장이 없다');
  assert.ok(js.includes('localStorage.getItem(KEY_PREFIX + zone)'), '기존 공용 구역 키 읽기 호환이 없다');
  assert.ok(js.includes('localStorage.getItem(LEGACY_KEY)'), 'INBOUND 기존 키 읽기 호환이 없다');
  assert.equal(js.includes('localStorage.setItem(LEGACY_KEY'), false, 'INBOUND 기존 공용 키에 쓰기가 남아 있다(개인계정 분리 위반)');
  assert.equal(js.includes('localStorage.setItem(KEY_PREFIX + zone, dataUrl)'), false, '공용 구역 키에 쓰기가 남아 있다(개인계정 분리 위반)');
  assert.ok(js.includes('var max = 480;'), '최대 480px 리사이즈가 없다');
  assert.ok(js.includes('cv.toDataURL('), '캔버스 리사이즈가 없다');
  /* 2026-12-20 2차 권한 분리(수뽕 님): 데스크탑(>900px·worker-zone-only 아님)은 관리자·작업자 누구든 차단 ·
     모바일(≤900px 또는 worker-zone-only)은 관리자 전 구역 허용(admin:<who> 키) · 개인계정 작업자는 본인 소속 구역만 */
  assert.ok(js.includes('function canEditZoneHero(zone)') && js.includes('function heroEditorKey(zone)') && js.includes('function applyHeroPermission(root)'), '히어로 권한 함수가 없다');
  assert.ok(js.includes('function isMobileHeroView()') && js.includes("document.body.classList.contains('worker-zone-only')") && js.includes('Number(window.innerWidth || 0) <= 900'), '모바일 화면 판정(≤900px · worker-zone-only)이 없다');
  assert.ok(/function canEditZoneHero\(zone\) \{\s*if \(!zone\) return false;\s*var mobile = isMobileHeroView\(\);\s*if \(isStrictAdmin\(\)\) return mobile;/.test(js), '데스크탑 잠금 · 모바일 관리자 허용 규칙이 없다');
  assert.ok(/if \(!mobile\) return false;\s*var home = heroWorkerHomeZone\(w\);\s*return !!home && String\(home\) === String\(zone\);/.test(js), '작업자 모바일 본인 소속 구역만 허용하는 규칙이 없다');
  assert.ok(js.includes('function heroAdminKey()') && js.includes("return who ? ('admin:' + who) : 'admin';"), '관리자 저장 키(admin:<who>)가 없다');
  assert.ok(/function heroEditorKey\(zone\) \{\s*if \(!canEditZoneHero\(zone\)\) return '';\s*if \(isStrictAdmin\(\)\) return heroAdminKey\(\);/.test(js), '관리자 편집자 키 반환이 없다');
  assert.ok(/if \(!heroEditorKey\(e\.zone\)\) return;\s*e\.input\.click\(\);/.test(js), '히어로 클릭 권한 가드가 없다');
  assert.ok(/e\.input\.addEventListener\('change'[\s\S]*?writeHeroPhoto\(e\.zone, dataUrl, editorKey\)/.test(js), '개인계정별 저장 호출이 없다');
  assert.ok(/function restoreHeroPhoto\(e\) \{\s*var saved = readHeroPhoto\(e\.zone, heroRestoreKey\(\)\);\s*if \(saved\) applyHeroPhoto\(e, saved\);/.test(js), '개인계정/관리자별 복원이 히어로에 적용되지 않는다');
  assert.ok(/function heroRestoreKey\(\) \{\s*if \(isStrictAdmin\(\)\) return heroAdminKey\(\);/.test(js), '관리자 복원 키가 없다');
  assert.ok(js.includes("window.addEventListener('resize', function () { try { refreshAllHeroPermissions(); } catch (_) {} });"), '화면 폭 변경(resize) 시 권한 재적용이 없다');
  assert.ok(js.includes("window.matchMedia('(max-width: 900px)')"), 'matchMedia(≤900px) 권한 재적용이 없다');
  assert.ok(js.includes("window.canEditZoneHero = canEditZoneHero;"), '권한 판정 공개 API 가 없다');
  assert.ok(js.includes("e.btn.classList.toggle('is-hero-locked', !allowed)"), '잠김 클래스 표시가 없다');
  assert.ok(/if \(\/\^data:image\\\/\(png\|jpeg\|jpg\|webp\);base64/.test(js), '저장값 안전 검증이 없다');
  assert.ok(js.includes("DEFAULT_SRC = './assets/inbound-hero-default.webp?v=202612192250'"), '기본 이미지 경로가 다르다');
  /* 가이드 4절 함수(관리자 전용 가드) 존재 */
  ['function canGrantTempPass(actor)', 'function canAccessZone(user, zoneId, tempPassMap, nowMs)', 'function getShiftExpiresAt(nowDate)',
    'function openShiftSheetGuarded(openSheetFn)', 'function grantTempZonePass(db, root, shiftKey, actor, worker, toZone, mode)',
    'function getStrictAdminSession()', 'function isStrictAdmin()', 'function syncShiftAdminUI()'].forEach(sig => {
    assert.ok(js.includes(sig), '가이드 함수가 없다: ' + sig);
  });
  assert.ok(js.includes("throw new Error('임시 구역 권한 및 대근 설정은 관리자만 실행할 수 있습니다.')"), '비관리자 발급 차단 오류가 없다');
  assert.ok(js.includes("throw new Error('승인된 작업자에게만 임시 구역 권한을 부여할 수 있습니다.')"), '미승인 작업자 차단 오류가 없다');
  assert.ok(js.includes("window.canGrantTempPass = canGrantTempPass;") && js.includes("window.grantTempZonePass = grantTempZonePass;"), '공개 API 노출이 없다');
  /* 다른 구역·기능의 스크립트/에셋에 이번 키가 새어 나가지 않는다 */
  assert.equal((INDEX.match(/jisu-inbound-hero-photo-v1/g) || []).length, js.split('jisu-inbound-hero-photo-v1').length - 1, '키가 스크립트 밖에도 있다');
  assert.equal((INDEX.match(/jisu-zone-hero-photo-v1/g) || []).length, js.split('jisu-zone-hero-photo-v1').length - 1, '구역별 키가 스크립트 밖에도 있다');
});

/* ── 동작 검증 (jsdom) ───────────────────────────────────────────────────── */
test('④ ?enroll=1 가입 화면 — 카메라 없음 · 갤러리 버튼/썸네일 클릭이 #jgAlbInput 을 연다', async () => {
  const p = await load({ url: 'https://jisu.test/POSCO-M/JISU/?zone=inbound&enroll=1', width: 412, wait: 700 });
  try {
    const w = p.w, d = w.document;
    assert.equal(w.JISU_LOGIN.gateMode(), 'enroll');
    assert.equal(d.getElementById('jgCam'), null, '#jgCam 이 아직 있다');
    assert.equal(d.getElementById('jgCamInput'), null, '#jgCamInput 이 아직 있다');
    assert.equal(d.querySelector('#jgCard [capture]') || d.querySelector('.jg-card [capture]'), null, '가입 화면 안에 capture 입력이 있다');
    assert.equal(d.querySelectorAll('#jgCard input[type="file"]').length + d.querySelectorAll('.jg-card input[type="file"]').length >= 1, true, '가입 화면에 파일 입력이 없다');
    const alb = d.getElementById('jgAlb'), albIn = d.getElementById('jgAlbInput'), thumb = d.getElementById('jgUpThumb');
    assert.ok(alb && albIn && thumb, '갤러리 버튼·입력·썸네일이 없다');
    assert.equal(albIn.getAttribute('accept'), 'image/*');
    assert.equal(albIn.hasAttribute('capture'), false);
    assert.match(alb.textContent, /갤러리에서 사진 선택/);
    assert.match(d.body.textContent, /얼굴이 잘 보이는 사진으로 갤러리에서 선택해 주세요/);
    let opened = 0;
    albIn.click = () => { opened++; };
    alb.click();
    assert.equal(opened, 1, '갤러리 버튼 클릭이 파일 입력을 열지 않았다');
    thumb.click();
    assert.equal(opened, 2, '썸네일 클릭이 파일 입력을 열지 않았다');
    assert.equal(p.errors.length, 0, p.errors.join(' | '));
  } finally { p.w.__jisuClosed = true; }
  await sleep(500);
});

test('⑤ 관리자 데스크탑(1440×900) — 히어로 클릭 차단(갤러리 안 열림) · 기존 저장 사진 복원 호환 · 다른 요소 정상 · ✕ 마지막 자식', async () => {
  const saved = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==';
  const p = await load({ session: true, width: 1440, heroPhoto: saved, wait: 900 });
  try {
    const w = p.w, d = w.document;
    assert.equal(w.isStrictAdmin(), true, '관리자 세션이 아니다');
    assert.equal(w.canEditZoneHero('inbound'), false, '데스크탑 관리자에게 히어로 편집이 허용됐다');
    /* INBOUND 기존 키 호환 복원 */
    const root = d.getElementById('hotspot-inbound');
    const img = root.querySelector('.inb-hero-cat'), btn = d.getElementById('inbHeroBtn'), inp = d.getElementById('inbHeroFileInput');
    assert.ok(img && btn && inp, 'INBOUND 히어로 요소가 없다');
    assert.equal(img.getAttribute('src'), saved, 'INBOUND 기존 키 저장 사진이 복원되지 않았다');
    assert.equal(inp.getAttribute('accept'), 'image/*');
    assert.equal(inp.hasAttribute('capture'), false, '히어로 입력에 capture 가 있다');
    assert.equal(inp.style.display, 'none');
    /* 관리자는 클릭해도 갤러리(파일 입력)가 열리지 않는다 — 데스크탑·모바일 모두 */
    let opened = 0; inp.click = () => { opened++; };
    btn.click();
    assert.equal(opened, 0, '관리자 #inbHeroBtn 클릭으로 파일 입력이 열렸다');
    assert.equal(btn.classList.contains('is-hero-locked'), true, '관리자 히어로에 잠김 표시가 없다');
    assert.equal(btn.getAttribute('aria-disabled'), 'true');
    assert.equal(root.getAttribute('data-hero-edit'), '0');
    assert.equal(btn.hasAttribute('title'), false, '잠긴 히어로에 바꾸기 안내 title 이 남아 있다');
    assert.equal(w.getComputedStyle(btn).cursor, 'default', '잠긴 히어로 커서가 default 가 아니다');
    /* 14개 구역 모두 관리자 클릭 차단 · ✕ 는 헤더 마지막 자식 · 로고 배지 DOM 유지(롤백/작업자 사진 호환) */
    const zones = ['outbound', 'inbound', 'pitch', 'packaging', 'packaging-d', 'environment', 'production-a', 'production-h'];
    zones.forEach(z => {
      const r = d.getElementById('hotspot-' + z);
      assert.ok(r.querySelector('.inb-hero-cat'), z + ' 에 히어로 이미지가 없다');
      assert.ok(r.querySelector('svg.inb-hero-wave'), z + ' 에 웨이브가 없다');
      assert.ok(r.querySelector('.enscape-logo-badge'), z + ' 로고 배지 DOM 이 사라졌다');
      const cx = r.querySelector('.enscape-close-x');
      assert.equal(cx.parentNode.lastElementChild, cx, z + ' ✕ 가 헤더 마지막 자식이 아니다');
      const b2 = r.querySelector('.inb-hero-btn'), i2 = r.querySelector('.inb-hero-file');
      assert.ok(b2 && i2, z + ' 히어로 버튼/입력이 없다');
      let o2 = 0; i2.click = () => { o2++; };
      b2.click();
      assert.equal(o2, 0, z + ' 관리자 히어로 클릭이 파일 입력을 열었다');
      assert.equal(b2.classList.contains('is-hero-locked'), true, z + ' 관리자 히어로가 잠기지 않았다');
      assert.equal(r.getAttribute('data-hero-edit'), '0');
    });
    /* 기존 공용 구역 키 복원 호환 — OUTBOUND 에 저장된 사진은 OUTBOUND 히어로에만 적용된다 */
    const p2 = await load({ session: true, width: 1440, zonePhotos: { outbound: saved }, wait: 900 });
    try {
      const d2 = p2.w.document;
      assert.equal(d2.querySelector('#hotspot-outbound .inb-hero-cat').getAttribute('src'), saved, 'OUTBOUND 기존 구역 키가 복원되지 않았다');
      assert.equal(d2.querySelector('#hotspot-pitch .inb-hero-cat').getAttribute('src'), './assets/inbound-hero-default.webp?v=202612192250', 'PITCH 에 다른 구역 사진이 새었다');
    } finally { p2.w.__jisuClosed = true; }
    /* 저장값이 깨진 값이면 무시하고 기본 이미지 유지 */
    const p3 = await load({ session: true, width: 1440, zonePhotos: { pitch: 'javascript:alert(1)' }, wait: 900 });
    assert.equal(p3.w.document.querySelector('#hotspot-pitch .inb-hero-cat').getAttribute('src'), './assets/inbound-hero-default.webp?v=202612192250', '깨진 저장값이 적용됐다');
    p3.w.__jisuClosed = true;
    /* 작업자 메뉴얼: 기존 닫기·스택·PHOTO 버튼 유지 */
    assert.ok(root.querySelector('.enscape-close-x') && d.getElementById('ibStackBtn') && d.getElementById('ibCamBtn'), '기존 버튼이 사라졌다');
    assert.equal(root.querySelector('.enscape-close-x').getAttribute('aria-label'), '창 닫기');
    assert.equal(p.errors.length, 0, p.errors.join(' | '));
  } finally { p.w.__jisuClosed = true; }
  await sleep(500);
});

const PERSONAL_SAVED = 'data:image/webp;base64,UklGRh4AAABXRUJQVlA4TBEAAAAvAAAAAAfQ//73v/+BiOh/AAA=';
const HERO_USERS = {
  u_inb1: { name: '최입고', zone: 'inbound', photo: '', status: 'approved', at: 3000, approvedAt: 3000 },
  u_inb2: { name: '한입고', zone: 'inbound', photo: '', status: 'approved', at: 3100, approvedAt: 3100 },
  u_out1: { name: '김출고', zone: 'outbound', photo: '', status: 'approved', at: 2000, approvedAt: 2000 }
};
const WORKER_INB1 = { key: 'u_inb1', name: '최입고', zone: 'inbound', at: 3000, loggedAt: 3000 };

test('⑥ 작업자 개인계정 — 본인 소속 구역(homeZone) 히어로만 클릭해 갤러리 열림 · 타 구역 차단 · 개인계정별 키 복원', async () => {
  const p = await load({
    worker: WORKER_INB1, users: HERO_USERS, width: 412, url: 'https://jisu.test/POSCO-M/JISU/?zone=inbound', wait: 900,
    storage: { 'jisu-zone-hero-photo-v1:inbound:u_inb1': PERSONAL_SAVED, 'jisu-zone-hero-photo-v1:outbound:u_out1': PERSONAL_SAVED }
  });
  try {
    const w = p.w, d = w.document;
    assert.equal(w.isStrictAdmin(), false, '작업자 화면이 관리자로 판정됐다');
    assert.equal(d.body.classList.contains('worker-zone-only'), true, '작업자 화면이 아니다');
    assert.equal(w.canEditZoneHero('inbound'), true, '본인 소속 구역(inbound) 히어로 편집이 허용되지 않았다');
    assert.equal(w.canEditZoneHero('outbound'), false, '타 구역(outbound) 히어로 편집이 허용됐다');
    assert.equal(w.canEditZoneHero('inbound'), true);
    /* 본인 구역(INBOUND): 클릭 → 갤러리(파일 입력) 열림 · 개인계정 키 사진 복원 */
    const root = d.getElementById('hotspot-inbound');
    const btn = d.getElementById('inbHeroBtn'), inp = d.getElementById('inbHeroFileInput');
    assert.equal(root.querySelector('.inb-hero-cat').getAttribute('src'), PERSONAL_SAVED, '개인계정 키(inbound:u_inb1) 사진이 복원되지 않았다');
    assert.equal(btn.classList.contains('is-hero-locked'), false, '본인 구역 히어로에 잠김 표시가 붙었다');
    assert.equal(btn.getAttribute('aria-disabled'), 'false');
    assert.equal(root.getAttribute('data-hero-edit'), '1');
    assert.equal(w.getComputedStyle(btn).cursor, 'pointer', '본인 구역 히어로 커서가 pointer 가 아니다');
    let opened = 0; inp.click = () => { opened++; };
    btn.click();
    assert.equal(opened, 1, '본인 소속 구역 히어로 클릭이 파일 입력을 열지 않았다');
    /* 타 구역(OUTBOUND): 클릭해도 갤러리 안 열림 · 다른 작업자 개인 사진이 새어 나오지 않는다 */
    const outRoot = d.getElementById('hotspot-outbound');
    const outBtn = d.getElementById('inbHeroBtn-outbound'), outInp = d.getElementById('inbHeroFileInput-outbound');
    assert.equal(w.getComputedStyle(outBtn).cursor, 'default', '타 구역 히어로 커서가 default 가 아니다');
    let o2 = 0; outInp.click = () => { o2++; };
    outBtn.click();
    assert.equal(o2, 0, '타 구역 히어로 클릭으로 파일 입력이 열렸다');
    assert.equal(outBtn.classList.contains('is-hero-locked'), true, '타 구역 히어로가 잠기지 않았다');
    assert.equal(outRoot.getAttribute('data-hero-edit'), '0');
    assert.equal(outRoot.querySelector('.inb-hero-cat').getAttribute('src'), './assets/inbound-hero-default.webp?v=202612192250', '다른 작업자(u_out1)의 개인 사진이 OUTBOUND 에 표시됐다');
    /* 다른 개인계정(같은 구역 u_inb2)은 u_inb1 의 개인 사진을 보지 못하고 자기 키만 본다 */
    const p2 = await load({
      worker: { key: 'u_inb2', name: '한입고', zone: 'inbound', at: 3100, loggedAt: 3100 }, users: HERO_USERS, width: 412,
      url: 'https://jisu.test/POSCO-M/JISU/?zone=inbound', wait: 900,
      storage: { 'jisu-zone-hero-photo-v1:inbound:u_inb1': PERSONAL_SAVED }
    });
    try {
      const w2 = p2.w, d2 = w2.document;
      assert.equal(d2.querySelector('#hotspot-inbound .inb-hero-cat').getAttribute('src'), './assets/inbound-hero-default.webp?v=202612192250', 'u_inb1 개인 사진이 u_inb2 에게 보였다');
      assert.equal(w2.canEditZoneHero('inbound'), true);
      let o3 = 0; const i3 = d2.getElementById('inbHeroFileInput'); i3.click = () => { o3++; };
      d2.getElementById('inbHeroBtn').click();
      assert.equal(o3, 1, 'u_inb2 본인 구역 히어로 클릭이 파일 입력을 열지 않았다');
      assert.equal(p2.errors.length, 0, p2.errors.join(' | '));
    } finally { p2.w.__jisuClosed = true; }
    assert.equal(p.errors.length, 0, p.errors.join(' | '));
  } finally { p.w.__jisuClosed = true; }
  await sleep(400);
});

test('⑦ 비로그인 · 임시 이동(타 구역) · 미승인 계정 — 히어로 편집 차단', async () => {
  /* 비로그인(작업자 세션 없음) */
  let p = await load({ users: HERO_USERS, width: 412, url: 'https://jisu.test/POSCO-M/JISU/?zone=inbound', wait: 800 });
  try {
    const w = p.w, d = w.document;
    assert.equal(w.canEditZoneHero('inbound'), false, '비로그인에게 히어로 편집이 허용됐다');
    const btn = d.getElementById('inbHeroBtn'), inp = d.getElementById('inbHeroFileInput');
    let o = 0; inp.click = () => { o++; };
    btn.click();
    assert.equal(o, 0, '비로그인 히어로 클릭으로 파일 입력이 열렸다');
    assert.equal(btn.classList.contains('is-hero-locked'), true);
  } finally { p.w.__jisuClosed = true; }
  /* 임시 지원으로 INBOUND 에 들어온 OUTBOUND 작업자 — 지금 보는 구역(inbound) != homeZone(outbound) → 차단 */
  p = await load({ worker: { key: 'u_out1', name: '김출고', zone: 'outbound', at: 2000, loggedAt: 2000 }, users: HERO_USERS, width: 412, url: 'https://jisu.test/POSCO-M/JISU/?zone=inbound', wait: 800 });
  try {
    const w = p.w, d = w.document;
    assert.equal(w.canEditZoneHero('inbound'), false, '임시 이동 구역(inbound)이 편집 허용됐다');
    assert.equal(w.canEditZoneHero('outbound'), true, '본인 소속(outbound)이 차단됐다');
    const btn = d.getElementById('inbHeroBtn'), inp = d.getElementById('inbHeroFileInput');
    let o = 0; inp.click = () => { o++; };
    btn.click();
    assert.equal(o, 0, '임시 이동 구역에서 히어로 클릭으로 파일 입력이 열렸다');
    assert.equal(d.getElementById('hotspot-inbound').getAttribute('data-hero-edit'), '0');
  } finally { p.w.__jisuClosed = true; }
  /* 관리자 + 작업자 세션이 함께 있어도 관리자 우선 — 모바일(412)은 관리자 권한으로 허용, 데스크탑(1440)은 차단 */
  p = await load({ session: true, worker: WORKER_INB1, users: HERO_USERS, width: 412, url: 'https://jisu.test/POSCO-M/JISU/?zone=inbound', wait: 800 });
  try {
    const w = p.w, d = w.document;
    assert.equal(w.canEditZoneHero('inbound'), true, '모바일 관리자+작업자 세션에서 관리자 권한이 허용되지 않았다');
    const btn = d.getElementById('inbHeroBtn'), inp = d.getElementById('inbHeroFileInput');
    let o = 0; inp.click = () => { o++; };
    btn.click();
    assert.equal(o, 1, '모바일 관리자+작업자 세션에서 히어로 클릭으로 파일 입력이 열리지 않았다');
    assert.equal(btn.classList.contains('is-hero-locked'), false);
    assert.equal(d.getElementById('hotspot-inbound').getAttribute('data-hero-edit'), '1');
  } finally { p.w.__jisuClosed = true; }
  p = await load({ session: true, worker: WORKER_INB1, users: HERO_USERS, width: 1440, url: 'https://jisu.test/POSCO-M/JISU/index.html', wait: 800 });
  try {
    const w = p.w, d = w.document;
    assert.equal(w.canEditZoneHero('inbound'), false, '데스크탑 관리자+작업자 세션에서 편집이 허용됐다');
    const btn = d.getElementById('inbHeroBtn'), inp = d.getElementById('inbHeroFileInput');
    let o = 0; inp.click = () => { o++; };
    btn.click();
    assert.equal(o, 0, '데스크탑 관리자+작업자 세션에서 히어로 클릭으로 파일 입력이 열렸다');
  } finally { p.w.__jisuClosed = true; }
  /* 미승인(pending) 계정 → 차단 */
  const pendUsers = Object.assign({}, HERO_USERS, { u_wait: { name: '대기자', zone: 'inbound', photo: '', status: 'pending', at: 100 } });
  p = await load({ worker: { key: 'u_wait', name: '대기자', zone: 'inbound', at: 100, loggedAt: 100 }, users: pendUsers, width: 412, url: 'https://jisu.test/POSCO-M/JISU/?zone=inbound', wait: 800 });
  try {
    const w = p.w, d = w.document;
    assert.equal(w.canEditZoneHero('inbound'), false, '미승인 계정에 히어로 편집이 허용됐다');
    const btn = d.getElementById('inbHeroBtn'), inp = d.getElementById('inbHeroFileInput');
    let o = 0; inp.click = () => { o++; };
    btn.click();
    assert.equal(o, 0, '미승인 계정 히어로 클릭으로 파일 입력이 열렸다');
  } finally { p.w.__jisuClosed = true; }
  await sleep(400);
});

const ADMIN_SHOT = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==';

test('⑤-2 모바일(412×915) 관리자 — ?zone=inbound · 일반 관리자 팝업 모두 히어로 클릭 → 갤러리 열림 · admin:<id> 저장 사진 복원', async () => {
  /* (a) ?zone=inbound 작업자 링크를 모바일 관리자 세션으로 연 경우 — 모든 구역 허용 */
  const p = await load({ session: true, width: 412, url: 'https://jisu.test/POSCO-M/JISU/?zone=inbound', wait: 900 });
  try {
    const w = p.w, d = w.document;
    assert.equal(w.isStrictAdmin(), true);
    assert.equal(d.body.classList.contains('worker-zone-only'), true, '?zone=inbound 작업자 화면이 아니다');
    ['inbound', 'outbound', 'pitch', 'packaging-d', 'environment', 'production-a', 'production-h'].forEach(z => {
      assert.equal(w.canEditZoneHero(z), true, '모바일 관리자에게 ' + z + ' 히어로 편집이 불허됐다');
    });
    const root = d.getElementById('hotspot-inbound');
    const btn = d.getElementById('inbHeroBtn'), inp = d.getElementById('inbHeroFileInput');
    assert.equal(root.getAttribute('data-hero-edit'), '1');
    assert.equal(btn.classList.contains('is-hero-locked'), false, '모바일 관리자 히어로에 잠김 표시가 붙었다');
    assert.equal(btn.getAttribute('aria-disabled'), 'false');
    assert.equal(btn.hasAttribute('title'), true, '모바일 관리자 히어로에 바꾸기 안내 title 이 없다');
    assert.equal(w.getComputedStyle(btn).cursor, 'pointer', '모바일 관리자 히어로 커서가 pointer 가 아니다');
    let opened = 0; inp.click = () => { opened++; };
    btn.click();
    assert.equal(opened, 1, '모바일 관리자(?zone=inbound) 히어로 클릭이 파일 입력을 열지 않았다');
    assert.equal(p.errors.length, 0, p.errors.join(' | '));
  } finally { p.w.__jisuClosed = true; }
  /* (b) 일반 관리자 팝업 화면(no ?zone, 412) — 지도에서 구역 창을 열면 그 구역 히어로 클릭으로 갤러리 열림 */
  const p2 = await load({ session: true, width: 412, url: 'https://jisu.test/POSCO-M/JISU/index.html', wait: 900 });
  try {
    const w = p2.w, d = p2.w.document;
    assert.equal(d.body.classList.contains('worker-zone-only'), false, '일반 관리자 화면이 작업자 화면으로 잠겼다');
    assert.equal(w.canEditZoneHero('inbound'), true);
    assert.equal(w.canEditZoneHero('outbound'), true);
    const tgl = d.querySelector('#mapStage [data-toggle-zone="outbound"]');
    assert.ok(tgl, 'OUTBOUND 지도 버튼이 없다');
    tgl.click();
    await sleep(80);
    const root = d.getElementById('hotspot-outbound');
    const btn = d.getElementById('inbHeroBtn-outbound'), inp = d.getElementById('inbHeroFileInput-outbound');
    assert.equal(root.getAttribute('data-hero-edit'), '1', '일반 관리자 팝업 OUTBOUND 히어로가 잠겨 있다');
    assert.equal(btn.classList.contains('is-hero-locked'), false);
    let opened = 0; inp.click = () => { opened++; };
    btn.click();
    assert.equal(opened, 1, '모바일 관리자 팝업 히어로 클릭이 파일 입력을 열지 않았다');
    assert.equal(p2.errors.length, 0, p2.errors.join(' | '));
  } finally { p2.w.__jisuClosed = true; }
  /* (c) 관리자 개인 키(jisu-zone-hero-photo-v1:<zone>:admin:<id>) 저장 사진 복원 */
  const p3 = await load({ session: true, width: 412, url: 'https://jisu.test/POSCO-M/JISU/?zone=inbound', wait: 900, storage: { 'jisu-zone-hero-photo-v1:inbound:admin:7777': ADMIN_SHOT } });
  try {
    const d3 = p3.w.document;
    assert.equal(d3.querySelector('#hotspot-inbound .inb-hero-cat').getAttribute('src'), ADMIN_SHOT, '관리자 개인 키(inbound:admin:7777) 사진이 복원되지 않았다');
    assert.equal(d3.querySelector('#hotspot-outbound .inb-hero-cat').getAttribute('src'), './assets/inbound-hero-default.webp?v=202612192250', '관리자 사진이 다른 구역에 새었다');
    assert.equal(p3.errors.length, 0, p3.errors.join(' | '));
  } finally { p3.w.__jisuClosed = true; }
  await sleep(400);
});

test('⑧ 화면 폭 전환(resize) 즉시 반영 — 관리자 데스크탑(1440) 잠김 ↔ 모바일(412) 허용 · 작업자 데스크탑 차단 · worker-zone-only 넓은 창은 모바일 규칙', async () => {
  const p = await load({ session: true, width: 1440, url: 'https://jisu.test/POSCO-M/JISU/index.html', wait: 900 });
  try {
    const w = p.w, d = w.document;
    const btn = d.getElementById('inbHeroBtn'), root = d.getElementById('hotspot-inbound'), inp = d.getElementById('inbHeroFileInput');
    assert.equal(w.canEditZoneHero('inbound'), false, '데스크탑 관리자 차단이 안 됐다');
    assert.equal(btn.classList.contains('is-hero-locked'), true);
    let opened = 0; inp.click = () => { opened++; };
    btn.click();
    assert.equal(opened, 0, '데스크탑 관리자 클릭으로 파일 입력이 열렸다');
    /* 모바일 폭으로 줄이면 resize 이벤트만으로 즉시 허용 */
    w.innerWidth = 412;
    w.dispatchEvent(new w.Event('resize'));
    assert.equal(w.canEditZoneHero('inbound'), true, 'resize 후 모바일 관리자 허용으로 바뀌지 않았다');
    assert.equal(btn.classList.contains('is-hero-locked'), false, 'resize 후 잠김 클래스가 풀리지 않았다');
    assert.equal(btn.getAttribute('aria-disabled'), 'false');
    assert.equal(root.getAttribute('data-hero-edit'), '1');
    btn.click();
    assert.equal(opened, 1, 'resize 후 모바일 관리자 클릭이 파일 입력을 열지 않았다');
    /* 다시 데스크탑 폭으로 넓히면 즉시 차단 */
    w.innerWidth = 1440;
    w.dispatchEvent(new w.Event('resize'));
    assert.equal(w.canEditZoneHero('inbound'), false, 'resize 후 데스크탑 관리자 차단으로 돌아가지 않았다');
    assert.equal(btn.classList.contains('is-hero-locked'), true);
    assert.equal(root.getAttribute('data-hero-edit'), '0');
    assert.equal(p.errors.length, 0, p.errors.join(' | '));
  } finally { p.w.__jisuClosed = true; }
  /* 작업자 데스크탑(worker-zone-only 아님) → 본인 구역도 차단 */
  let pw = await load({ worker: WORKER_INB1, users: HERO_USERS, width: 1440, url: 'https://jisu.test/POSCO-M/JISU/index.html', wait: 800 });
  try {
    const w = pw.w, d = w.document;
    assert.equal(d.body.classList.contains('worker-zone-only'), false);
    assert.equal(w.canEditZoneHero('inbound'), false, '데스크탑 작업자에게 히어로 편집이 허용됐다');
    const btn = d.getElementById('inbHeroBtn'), inp = d.getElementById('inbHeroFileInput');
    assert.equal(btn.classList.contains('is-hero-locked'), true);
    let o = 0; inp.click = () => { o++; };
    btn.click();
    assert.equal(o, 0, '데스크탑 작업자 클릭으로 파일 입력이 열렸다');
    assert.equal(pw.errors.length, 0, pw.errors.join(' | '));
  } finally { pw.w.__jisuClosed = true; }
  /* worker-zone-only 화면은 넓은 창이어도 모바일 규칙 — 본인 소속 구역만 허용, 타 구역 차단 */
  pw = await load({ worker: WORKER_INB1, users: HERO_USERS, width: 1440, url: 'https://jisu.test/POSCO-M/JISU/?zone=inbound', wait: 800 });
  try {
    const w = pw.w, d = w.document;
    assert.equal(d.body.classList.contains('worker-zone-only'), true);
    assert.equal(w.canEditZoneHero('inbound'), true, 'worker-zone-only 넓은 창에서 본인 소속 구역이 차단됐다');
    assert.equal(w.canEditZoneHero('outbound'), false, 'worker-zone-only 넓은 창에서 타 구역이 허용됐다');
    assert.equal(pw.errors.length, 0, pw.errors.join(' | '));
  } finally { pw.w.__jisuClosed = true; }
  await sleep(400);
});
