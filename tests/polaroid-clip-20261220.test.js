// 실행: NODE_PATH=/workspace/repos/POSCO-M/node_modules node tests/polaroid-clip-20261220.test.js
// 2026-12-20 POSCO-M — 구역 모달 폴라로이드 액자 + 라운드 모서리 클리핑 + 투명 컷아웃 자동 보존
//   (Jisu Modal Polaroid Clip Guide 20261220 을 현재 DOM(.inb-hero-btn > img.inb-hero-cat)에 맞게 적용)
//   ① <style id="jisu-modal-polaroid-clip-css"> 1개 — 14개 구역 공통 .hotspot-wrapper[id^="hotspot-"] 격리
//      · 모달(≠ worker-zone-only) > .expand-card: overflow-x hidden · overflow-y auto · border-radius 26px · isolation isolate
//      · 불투명 사각 사진 .inb-hero-btn.is-polaroid-hero / [data-hero-kind="photo"]: rotate(-3deg) · #fffdf8(주간)/#eceae3(야간) · 하단 턱 두꺼운 padding(5px 5px 18px 5px) · 이미지 height 74px object-fit cover · mask none
//      · z-index 정리: 제목·✕·아바타 알약·금일작업·공지 z4 (position 은 건드리지 않음)
//      · 투명 컷아웃 .is-cutout / [data-hero-kind="cutout"]: padding 0 · border none · radius 0 · background transparent · shadow none · transform none
//      · ≤900px: 78px/58px · ≤360px: 66px/48px
//   ② <script id="jisu-polaroid-autodetect-js"> 1개 — 4개 모서리 알파(<200) 2개 이상 → is-cutout · 아니면 is-polaroid-hero · 기본 강아지 에셋은 컷아웃 · src 변경(MutationObserver+load)마다 재판별 · 판독 불가 시 폴라로이드 폴백
//   ③ DOM: 14개 구역 .inb-hero-btn > img.inb-hero-cat(기본 강아지 컷아웃) 구조 유지
//   ④ jsdom 동작: 기본 강아지=is-cutout · 불투명 사각 사진=is-polaroid-hero · 투명 커스텀 사진=is-cutout · 알파 판독 실패=폴라로이드 폴백 · 교체 시 클래스 전환
const fs = require('fs');
const path = require('path');
const assert = require('assert/strict');
const { test } = require('node:test');
const { JSDOM, VirtualConsole, ResourceLoader } = require('jsdom');
require('./integration/late-noise');
const { makeFakeFirebase } = require('./integration/fakefb');

const ROOT = path.join(__dirname, '..');
const INDEX = fs.readFileSync(path.join(ROOT, 'JISU', 'index.html'), 'utf8');
const ZONES = ['production-a', 'production-b', 'production-c', 'production-d', 'production-e', 'production-f', 'production-g', 'production-h',
  'environment', 'outbound', 'inbound', 'packaging', 'packaging-d', 'pitch'];
const sleep = ms => new Promise(r => setTimeout(r, ms));
const opened = [];
if (typeof test.after === 'function') test.after(async () => {
  opened.forEach(w => { try { w.__jisuClosed = true; } catch (_) { } });
  opened.forEach(w => { try { (w.__jisuTimers || new Set()).forEach(id => { try { w.clearTimeout(id); w.clearInterval(id); } catch (_) { } }); } catch (_) { } });
  await sleep(200);
  opened.forEach(w => { try { w.close(); } catch (_) { } });
});

function blockOf(id, tag) {
  const i = INDEX.indexOf('<' + tag + ' id="' + id + '">');
  assert.ok(i > 0, '#' + id + ' ' + tag + ' 블록이 없다');
  const start = INDEX.indexOf('>', i) + 1;
  const end = INDEX.indexOf('</' + tag + '>', i);
  return INDEX.slice(start, end);
}

test('① CSS — #jisu-modal-polaroid-clip-css 1개 · 모달 클리핑(26px) · 폴라로이드 액자(-3deg · #fffdf8/#eceae3) · 컷아웃 보존 · z-index 정리 · 모바일 축소', () => {
  assert.equal(INDEX.split('<style id="jisu-modal-polaroid-clip-css">').length - 1, 1, '#jisu-modal-polaroid-clip-css 가 없거나 중복이다');
  const css = blockOf('jisu-modal-polaroid-clip-css', 'style');
  assert.equal((css.match(/\{/g) || []).length, (css.match(/\}/g) || []).length, '폴라로이드 CSS 중괄호 불균형');
  const clean = css.replace(/\/\*[\s\S]*?\*\//g, '').trim();
  const rules = [...clean.matchAll(/([^{}]+)\{([^{}]*)\}/g)].map(m => ({ sel: m[1].trim(), body: m[2].replace(/\s+/g, ' ') }));
  assert.ok(rules.length >= 10, 'CSS 규칙이 너무 적다: ' + rules.length);
  const find = re => rules.find(r => r.sel.split(',').some(s => re.test(s.trim())));
  const bodyOf = re => rules.filter(r => re.test(r.sel.replace(/\s+/g, ' '))).map(r => r.body).join(' ');

  /* 모든 선택자 범위 — .hotspot-wrapper[id^="hotspot-"] 공통, 특정 구역 하드코딩 0 */
  rules.forEach(r => {
    r.sel.split(',').map(s => s.trim()).filter(Boolean).forEach(sel => {
      assert.ok(sel.includes('.hotspot-wrapper[id^="hotspot-"]'), '공통 범위가 아니다: ' + sel);
      assert.equal(/#hotspot-(inbound|outbound|pitch|environment|packaging|production)/.test(sel), false, '특정 구역 하드코딩: ' + sel);
    });
  });

  /* 1) 모달 외곽 클리핑 — worker-zone-only 전체 화면은 제외 */
  const clip = find(/> \.expand-card$/);
  assert.ok(clip, '> .expand-card 클리핑 규칙이 없다');
  assert.ok(/body:not\(#z1#z2#z3#z4#z5\):not\(\.worker-zone-only\):not\(#zz\)/.test(clip.sel), '모달(worker-zone-only 제외) 스코프가 아니다');
  assert.match(clip.body, /overflow-x: hidden !important/);
  assert.match(clip.body, /overflow-y: auto !important/);
  assert.match(clip.body, /border-radius: 26px !important/);
  assert.match(clip.body, /isolation: isolate !important/);

  /* 2) 폴라로이드 액자 — 불투명 사각 사진 (현재 DOM: .inb-hero-btn) */
  const pol = find(/\.inb-hero-btn\.is-polaroid-hero$/);
  assert.ok(pol, '폴라로이드 프레임 규칙이 없다');
  assert.ok(pol.sel.includes('.inb-hero-btn[data-hero-kind="photo"]'), 'data-hero-kind="photo" 선택자가 없다');
  assert.match(pol.body, /transform: rotate\(-3deg\) !important/);
  assert.match(pol.body, /background: #fffdf8 !important/);
  assert.match(pol.body, /border-radius: 6px !important/);
  assert.match(pol.body, /padding: 5px 5px 18px 5px !important/);
  assert.match(pol.body, /width: 92px !important/);
  assert.match(pol.body, /z-index: 3 !important/);
  assert.match(pol.body, /box-shadow: 0 6px 16px rgba\(0, 0, 0, 0\.20\) !important/);
  /* 호버/활성에도 기울기 유지 */
  assert.match(bodyOf(/\.inb-hero-btn\.is-polaroid-hero:hover/), /transform: rotate\(-3deg\) !important/);
  /* 안쪽 사진 — 정사각 크롭 · 하단 마스크 제거 */
  const polImg = find(/\.inb-hero-btn\.is-polaroid-hero \.inb-hero-cat$/);
  assert.ok(polImg, '폴라로이드 안 사진 규칙이 없다');
  assert.match(polImg.body, /height: 74px !important/);
  assert.match(polImg.body, /width: 100% !important/);
  assert.match(polImg.body, /object-fit: cover !important/);
  assert.match(polImg.body, /border-radius: 2px !important/);
  assert.match(polImg.body, /mask-image: none !important/);

  /* z-index 정리 — 제목 · ✕ · 아바타 알약 · 금일작업·공지 (position 은 건드리지 않는다) */
  const z4 = find(/\.enscape-title-group$/);
  assert.ok(z4, 'z-index 정리 규칙이 없다');
  assert.match(z4.body, /z-index: 4 !important/);
  assert.equal(/position\s*:/.test(z4.body), false, 'z-index 정리 규칙이 position 을 바꾸면 아바타 알약 absolute 가 깨진다');
  ['.enscape-close-x', '.shift-avatar-pill', '.ob-cmd-wrap'].forEach(sel => {
    assert.ok(z4.sel.includes(sel), 'z-index 4 대상 누락: ' + sel);
  });

  /* 3) 야간 모드 — 소프트 웜그레이 프레임 + 깊은 그림자 */
  const night = find(/ib-night-glow.*\.inb-hero-btn\.is-polaroid-hero$/);
  assert.ok(night, '야간 폴라로이드 규칙이 없다');
  assert.match(night.body, /background: #eceae3 !important/);
  assert.match(night.body, /box-shadow: 0 8px 20px rgba\(0, 0, 0, 0\.56\)/);
  assert.match(night.body, /border-color: rgba\(255, 255, 255, 0\.16\) !important/);

  /* 4) 투명 컷아웃 — 폴라로이드 프레임/기울기/그림자 없이 원형 보존 */
  const cut = find(/\.inb-hero-btn\.is-cutout$/);
  assert.ok(cut, '컷아웃 보존 규칙이 없다');
  assert.ok(cut.sel.includes('.inb-hero-btn[data-hero-kind="cutout"]'), 'data-hero-kind="cutout" 선택자가 없다');
  assert.match(cut.body, /padding: 0 !important/);
  assert.match(cut.body, /border: none !important/);
  assert.match(cut.body, /border-radius: 0 !important/);
  assert.match(cut.body, /background: transparent !important/);
  assert.match(cut.body, /box-shadow: none !important/);
  assert.match(cut.body, /transform: none !important/);
  assert.match(cut.body, /z-index: 1 !important/);
  assert.match(cut.body, /height: var\(--inb-cat-height\) !important/);

  /* 5) 좁은 화면 축소 */
  const m900 = clean.slice(clean.indexOf('@media (max-width: 900px)'), clean.indexOf('@media (max-width: 360px)'));
  const m360 = clean.slice(clean.indexOf('@media (max-width: 360px)'));
  assert.match(m900, /width: 78px !important/); assert.match(m900, /height: 58px !important/);
  assert.match(m360, /width: 66px !important/); assert.match(m360, /height: 48px !important/);
});

test('② JS — #jisu-polaroid-autodetect-js 1개 · 4개 모서리 알파(<200) 2개 이상 컷아웃 · src 변경 재판별 · 판독 불가 폴라로이드 폴백 · 기본 강아지 컷아웃', () => {
  assert.equal(INDEX.split('<script id="jisu-polaroid-autodetect-js">').length - 1, 1, '#jisu-polaroid-autodetect-js 가 없거나 중복이다');
  const js = blockOf('jisu-polaroid-autodetect-js', 'script');
  assert.ok(js.includes('inbound-hero-default\\.webp'), '기본 강아지 에셋 컷아웃 판별이 없다');
  assert.ok(js.includes('getContext') && js.includes('getImageData'), '알파 픽셀 판독이 없다');
  assert.ok(js.includes('a < 200') || js.includes('alphas[i] < 200') || /<\s*200/.test(js), '모서리 알파 임계(200)가 없다');
  assert.ok(js.includes('transparent >= 2'), '투명 모서리 2개 이상 판정이 없다');
  assert.ok(js.includes('is-cutout') && js.includes('is-polaroid-hero'), '분류 클래스가 없다');
  assert.ok(js.includes("setAttribute(MARK_ATTR, kind)"), 'data-hero-kind 속성 부여가 없다');
  assert.ok(js.includes('MutationObserver') && js.includes("attributeFilter: ['src']"), 'src 변경 감시가 없다');
  assert.ok(js.includes("addEventListener('load'"), 'load 재판별이 없다');
  assert.ok(js.includes("markKind(img, 'photo')"), '판독 불가 시 폴라로이드 폴백이 없다');
  assert.ok(js.includes('window.jisuHeroKind'), '점검용 훅이 없다');
  /* 다른 스크립트처럼 전역 오염 없이 IIFE */
  assert.match(js, /^\s*\(function \(\) \{/);
});

test('③ DOM — 14개 구역 .inb-hero-btn > img.inb-hero-cat(기본 강아지 컷아웃) 구조 · ✕ 마지막 자식 유지', () => {
  const dom = new JSDOM('<!doctype html><html><body>' + INDEX.slice(INDEX.indexOf('<body'), INDEX.indexOf('</body>')) + '</body></html>');
  const doc = dom.window.document;
  const headers = [...doc.querySelectorAll('.hotspot-wrapper[id^="hotspot-"] .expand-card > .enscape-header')];
  assert.equal(headers.length, 14, '구역 헤더가 14개가 아니다');
  headers.forEach(h => {
    const zone = h.closest('.hotspot-wrapper').id.replace('hotspot-', '');
    assert.ok(ZONES.includes(zone), '알 수 없는 구역: ' + zone);
    const btn = h.querySelector('.inb-hero-btn');
    const img = btn && btn.querySelector('img.inb-hero-cat');
    assert.ok(btn && btn.getAttribute('data-zone-hero') === zone, zone + ' 히어로 버튼이 없다');
    assert.ok(img && /^\.\/assets\/inbound-hero-default\.webp\?v=/.test(img.getAttribute('src') || ''), zone + ' 기본 히어로 이미지가 없다');
    assert.equal(h.lastElementChild, h.querySelector('.enscape-close-x'), zone + ' ✕ 가 마지막 자식이 아니다');
  });
  assert.equal(doc.querySelectorAll('.inb-hero-cat').length, 14, '히어로 이미지가 14개가 아니다');
});

/* ── ④ jsdom 동작 — 알파 판독 스텁으로 자동 분류 검증 ── */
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
async function load() {
  const errors = [];
  const vc = new VirtualConsole();
  const envOnly = m => /Not implemented: HTMLCanvasElement\.prototype\.getContext/.test(m) || /Not implemented: navigation/.test(m);
  vc.on('jsdomError', e => { const m = String(e.message || e); if (!envOnly(m)) errors.push('jsdom: ' + m.slice(0, 200)); });
  vc.on('error', (...a) => errors.push('error: ' + a.map(String).join(' ').slice(0, 200)));
  const fidb = require('fake-indexeddb');
  const fake = makeFakeFirebase();
  const dom = new JSDOM(INDEX, {
    url: 'https://jisu.test/POSCO-M/JISU/index.html',
    runScripts: 'dangerously', pretendToBeVisual: true, virtualConsole: vc, resources: new LocalLoader(),
    beforeParse(w) {
      try { Object.defineProperty(w, 'innerWidth', { value: 1440, configurable: true, writable: true }); } catch (_) { }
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
        w.localStorage.setItem('jisu-admin-session-v1', JSON.stringify({ role: 'dev', id: '7777', sid: 'pol_1', device: 'desktop', at: 1 }));
        w.localStorage.setItem('jisu-auto-excel-shift', '2026-12-20-am');
      } catch (_) { }
      w.__jisuClosed = false; w.__jisuTimers = new Set();
      const _st = w.setTimeout.bind(w), _si = w.setInterval.bind(w);
      w.setTimeout = (fn, ms, ...a) => { const id = _st(() => { w.__jisuTimers.delete(id); if (!w.__jisuClosed) fn(...a); }, ms); w.__jisuTimers.add(id); return id; };
      w.setInterval = (fn, ms, ...a) => { const id = _si(() => { if (!w.__jisuClosed) fn(...a); }, ms); w.__jisuTimers.add(id); return id; };
    }
  });
  opened.push(dom.window);
  await sleep(700);
  return { w: dom.window, errors, dom };
}

test('④ jsdom 동작 — 기본 강아지=is-cutout · 불투명 사각 사진=is-polaroid-hero · 투명 커스텀=is-cutout · 판독 불가 폴백 · 교체 시 전환', async () => {
  const p = await load();
  try {
    const w = p.w, d = w.document;
    assert.equal(p.errors.length, 0, p.errors.join(' | '));
    assert.ok(w.jisuHeroKind && typeof w.jisuHeroKind.detect === 'function', 'window.jisuHeroKind.detect 가 없다');
    const btns = [...d.querySelectorAll('.hotspot-wrapper[id^="hotspot-"] .inb-hero-btn')];
    assert.equal(btns.length, 14, '히어로 버튼이 14개가 아니다');
    /* 기본 강아지 14개 전부 컷아웃 — 폴라로이드 0 */
    btns.forEach(b => {
      assert.equal(b.classList.contains('is-cutout'), true, b.id + ' 기본 히어로가 컷아웃이 아니다');
      assert.equal(b.classList.contains('is-polaroid-hero'), false, b.id + ' 기본 히어로에 폴라로이드가 붙었다');
      assert.equal(b.getAttribute('data-hero-kind'), 'cutout', b.id + ' data-hero-kind 가 cutout 이 아니다');
      const img = b.querySelector('img.inb-hero-cat');
      assert.equal(img.classList.contains('is-cutout'), true);
      assert.equal(img.classList.contains('is-polaroid-hero'), false);
    });

    /* 알파 판독 스텁 — corners 알파 배열을 돌려준다 */
    let corner = [255, 255, 255, 255];
    let throwRead = false;
    /* 4개 모서리 순서대로 알파를 돌려주도록 getImageData 를 좌표 기반으로 재정의 */
    const alphaAt = (x, y) => {
      if (x === 0 && y === 0) return corner[0];
      if (x === 15 && y === 0) return corner[1];
      if (x === 0 && y === 15) return corner[2];
      return corner[3];
    };
    w.HTMLCanvasElement.prototype.getContext = function () {
      return {
        clearRect() { }, drawImage() { },
        getImageData(x, y) {
          if (throwRead) throw new Error('tainted');
          return { data: [0, 0, 0, alphaAt(x, y)] };
        }
      };
    };
    const pitchBtn = d.querySelector('#hotspot-pitch .inb-hero-btn');
    const pitchImg = pitchBtn.querySelector('img.inb-hero-cat');
    const fakePhoto = 'data:image/jpeg;base64,/9j/4AAQSkZJRgABAQAAAQABAAD/';
    Object.defineProperty(pitchImg, 'complete', { value: true, configurable: true });
    Object.defineProperty(pitchImg, 'naturalWidth', { value: 320, configurable: true });
    pitchImg.setAttribute('src', fakePhoto);

    /* 불투명 사각 사진 (모서리 알파 255 × 4) → 폴라로이드 */
    corner = [255, 255, 255, 255]; throwRead = false;
    assert.equal(w.jisuHeroKind.detect(pitchImg), 'photo');
    assert.equal(pitchBtn.classList.contains('is-polaroid-hero'), true, '불투명 사진에 is-polaroid-hero 가 없다');
    assert.equal(pitchBtn.classList.contains('is-cutout'), false);
    assert.equal(pitchBtn.getAttribute('data-hero-kind'), 'photo');
    assert.equal(pitchImg.getAttribute('data-hero-kind'), 'photo');
    assert.equal(pitchImg.classList.contains('is-polaroid-hero'), true);

    /* 투명 컷아웃 커스텀 사진 (모서리 3개 투명) → 컷아웃 */
    corner = [0, 12, 0, 255]; throwRead = false;
    assert.equal(w.jisuHeroKind.detect(pitchImg), 'cutout');
    assert.equal(pitchBtn.classList.contains('is-cutout'), true, '투명 커스텀 사진이 컷아웃으로 분류되지 않았다');
    assert.equal(pitchBtn.classList.contains('is-polaroid-hero'), false);
    assert.equal(pitchBtn.getAttribute('data-hero-kind'), 'cutout');
    assert.equal(pitchImg.classList.contains('is-cutout'), true);
    assert.equal(pitchImg.classList.contains('is-polaroid-hero'), false);

    /* 알파 판독 실패(CORS/tainted) → 폴라로이드로 안전 폴백 */
    throwRead = true;
    assert.equal(w.jisuHeroKind.detect(pitchImg), 'photo');
    assert.equal(pitchBtn.classList.contains('is-polaroid-hero'), true, '판독 실패 시 폴라로이드 폴백이 아니다');
    assert.equal(pitchBtn.classList.contains('is-cutout'), false);

    /* 기본 강아지로 되돌리면 다시 컷아웃 (교체·복원 전환) */
    throwRead = false;
    pitchImg.setAttribute('src', './assets/inbound-hero-default.webp?v=202612192250');
    assert.equal(w.jisuHeroKind.detect(pitchImg), 'cutout');
    assert.equal(pitchBtn.classList.contains('is-cutout'), true);
    assert.equal(pitchBtn.classList.contains('is-polaroid-hero'), false);

    /* INBOUND 는 기본 컷아웃 그대로 — 어떤 폴라로이드 클래스도 없다 */
    const inbBtn = d.querySelector('#hotspot-inbound .inb-hero-btn');
    assert.equal(inbBtn.classList.contains('is-cutout'), true);
    assert.equal(inbBtn.classList.contains('is-polaroid-hero'), false);
    assert.equal(d.querySelectorAll('.inb-hero-btn.is-polaroid-hero').length, 0, '기본 상태에서 폴라로이드 히어로가 남아 있다');
  } finally {
    p.w.__jisuClosed = true;
  }
  await sleep(250);
});
