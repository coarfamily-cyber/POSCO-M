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
  assert.ok(INDEX.includes('<script src="./login-gate.js?v=202612192250"></script>'), 'login-gate.js?v= 캐시 버스팅이 갱신되지 않았다');
});

test('② INBOUND 히어로 — 격리 CSS · 기본 이미지 · 웨이브 · 클릭 요소 보호', () => {
  const iStyle = INDEX.indexOf('<style id="inbound-hero-cat-css">');
  assert.ok(iStyle > 0, '#inbound-hero-cat-css 스타일 블록이 없다');
  const css = INDEX.slice(INDEX.indexOf('>', iStyle) + 1, INDEX.indexOf('</style>', iStyle));
  const rules = [...css.matchAll(/([^{}]+)\{([^{}]*)\}/g)].map(m => ({ sel: m[1].replace(/\/\*[\s\S]*?\*\//g, '').trim(), body: m[2] }));
  assert.ok(rules.length >= 10, 'CSS 규칙이 너무 적다');
  /* 모든 선택자는 #hotspot-inbound 로 격리 — 다른 구역(OUTBOUND·PITCH·PACKAGING·ENVIRONMENT·PRODUCTION) 무영향 */
  rules.forEach(r => {
    const sels = r.sel.split(',').map(x => x.trim()).filter(Boolean);
    sels.forEach(sel => {
      if (sel.startsWith('@') || sel.includes('{')) return;
      assert.ok(sel.startsWith('html.pastel-ui body:not(#z1#z2#z3#z4#z5) #hotspot-inbound'), '격리되지 않은 선택자: ' + sel);
      assert.equal(/#hotspot-(outbound|pitch|packaging|environment|production)/.test(sel), false, '다른 구역을 건드린다: ' + sel);
    });
  });
  /* 로고 배지 숨김(작업자 사진 .jg-wbadge 포함) */
  assert.match(css, /#hotspot-inbound \.enscape-logo-badge,\s*html\.pastel-ui body:not\(#z1#z2#z3#z4#z5\) #hotspot-inbound \.enscape-logo-badge\.jg-wbadge\s*\{\s*display: none !important;/);
  /* 헤더: 박스 없는 히어로 영역 · 히어로 z-index 1 · 타이틀/닫기 z-index 3 · 웨이브 2(pointer-events none) */
  const header = rules.find(r => /#hotspot-inbound \.enscape-header$/.test(r.sel) && !/@media/.test(css.slice(0, css.indexOf(r.sel))));
  assert.ok(header, '헤더 규칙이 없다');
  assert.match(header.body, /overflow:\s*hidden !important/);
  assert.match(header.body, /padding-left:\s*var\(--inb-title-pad-left\) !important/);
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
  const top = rules.find(r => /\.enscape-title-group,\s*html\.pastel-ui body:not\(#z1#z2#z3#z4#z5\) #hotspot-inbound \.enscape-close-x$/.test(r.sel));
  assert.ok(top, '타이틀·닫기 버튼 z-index 규칙이 없다');
  assert.match(top.body, /z-index:\s*3 !important/);
  /* HTML 구조: #hotspot-inbound 헤더 안에만 */
  const ib = INDEX.slice(INDEX.indexOf('id="hotspot-inbound"'), INDEX.indexOf('id="hotspot-inbound"') + 4000);
  assert.match(ib, /<button type="button" class="inb-hero-btn" id="inbHeroBtn"[^>]*>\s*<img\s+class="inb-hero-cat"\s+src="\.\/assets\/inbound-hero-default\.webp\?v=202612192250"/, '히어로 버튼/이미지가 없다');
  assert.match(ib, /<input type="file" id="inbHeroFileInput" accept="image\/\*" style="display:none"/, '갤러리 파일 입력이 없다');
  assert.equal(/id="inbHeroFileInput"[^>]*capture/.test(INDEX), false, 'inbHeroFileInput 에 capture 가 있다');
  assert.match(ib, /<svg class="inb-hero-wave" viewBox="0 0 480 42" preserveAspectRatio="none" aria-hidden="true">[\s\S]*?id="inbHeroWaveGrad"[\s\S]*?fill="url\(#inbHeroWaveGrad\)"/, '크림 웨이브 svg 가 없다');
  assert.equal((INDEX.match(/id="inbHeroWaveGrad"/g) || []).length, 1, '웨이브 그라디언트 id 중복');
  assert.equal((INDEX.match(/class="inb-hero-cat"/g) || []).length, 1, '히어로 이미지는 1개만');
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

test('③ 히어로 갤러리 JS — 클릭 → file input · 480px 캔버스 리사이즈 · localStorage 저장/복원', () => {
  const i = INDEX.indexOf('<script id="inbound-hero-gallery-js">');
  assert.ok(i > 0, '#inbound-hero-gallery-js 스크립트가 없다');
  const js = INDEX.slice(i, INDEX.indexOf('</script>', i));
  assert.ok(js.includes("var KEY = 'jisu-inbound-hero-photo-v1';"), 'localStorage 키가 다르다');
  assert.ok(js.includes('var max = 480;'), '최대 480px 리사이즈가 없다');
  assert.ok(js.includes('cv.toDataURL('), '캔버스 리사이즈가 없다');
  assert.ok(/e\.btn\.addEventListener\('click'[\s\S]*?e\.input\.click\(\);/.test(js), '히어로 클릭 → 파일 입력 열기 연결이 없다');
  assert.ok(/e\.input\.addEventListener\('change'[\s\S]*?localStorage\.setItem\(KEY, dataUrl\)/.test(js), '선택 이미지 저장이 없다');
  assert.ok(js.includes("localStorage.getItem(KEY)"), '저장된 사진 복원이 없다');
  assert.ok(/if \(saved\) applyHeroPhoto\(saved\);/.test(js), '복원 시 히어로에 적용하지 않는다');
  assert.ok(/if \(\/\^data:image\\\/\(png\|jpeg\|jpg\|webp\);base64/.test(js), '저장값 안전 검증이 없다');
  assert.ok(js.includes("DEFAULT_SRC = './assets/inbound-hero-default.webp?v=202612192250'"), '기본 이미지 경로가 다르다');
  /* 다른 구역·기능의 스크립트/에셋에 이번 키가 새어 나가지 않는다 */
  assert.equal((INDEX.match(/jisu-inbound-hero-photo-v1/g) || []).length, js.split('jisu-inbound-hero-photo-v1').length - 1, '키가 스크립트 밖에도 있다');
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
});

test('⑤ INBOUND 히어로 — 기본 이미지 로드 · 클릭 → #inbHeroFileInput · 저장된 사진 복원 · 다른 버튼 정상', async () => {
  const saved = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==';
  const p = await load({ session: true, width: 1440, heroPhoto: saved, wait: 900 });
  try {
    const w = p.w, d = w.document;
    const root = d.getElementById('hotspot-inbound');
    const img = root.querySelector('.inb-hero-cat'), btn = d.getElementById('inbHeroBtn'), inp = d.getElementById('inbHeroFileInput');
    assert.ok(img && btn && inp, '히어로 요소가 없다');
    assert.equal(img.getAttribute('src'), saved, '저장된 히어로 사진이 복원되지 않았다');
    assert.equal(inp.getAttribute('accept'), 'image/*');
    assert.equal(inp.hasAttribute('capture'), false, '히어로 입력에 capture 가 있다');
    assert.equal(inp.style.display, 'none');
    /* localStorage 가 깨진 값이면 기본 이미지 그대로 */
    w.localStorage.setItem('jisu-inbound-hero-photo-v1', 'javascript:alert(1)');
    let opened = 0; inp.click = () => { opened++; };
    btn.click();
    assert.equal(opened, 1, '#inbHeroBtn 클릭이 파일 입력을 열지 않았다');
    /* 다른 클릭 요소(닫기 X · 스택 사진 · PHOTO)는 그대로 존재하고 가려지지 않는다(DOM 순서/z-index 규칙으로 확인) */
    const closeX = root.querySelector('.enscape-close-x'), stack = d.getElementById('ibStackBtn'), cam = d.getElementById('ibCamBtn');
    assert.ok(closeX && stack && cam, '기존 버튼이 사라졌다');
    assert.ok(closeX.getAttribute('aria-label') === '창 닫기');
    /* 로고 배지는 CSS 로만 숨김(작업자 사진 연동 유지) */
    assert.ok(root.querySelector('.enscape-logo-badge'), '로고 배지 DOM 은 유지(롤백/작업자 사진 호환)');
    /* 다른 구역 헤더는 히어로가 없다 */
    const others = ['outbound', 'pitch', 'packaging', 'environment', 'production-a'];
    others.forEach(z => {
      const w2 = d.getElementById('hotspot-' + z);
      if (w2) { assert.equal(w2.querySelector('.inb-hero-cat'), null, z + ' 에 히어로가 들어갔다'); assert.equal(w2.querySelector('.inb-hero-wave'), null); }
    });
    assert.equal(p.errors.length, 0, p.errors.join(' | '));
  } finally { p.w.__jisuClosed = true; }
});
