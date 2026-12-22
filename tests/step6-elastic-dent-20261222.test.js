// 실행: node --test tests/step6-elastic-dent-20261222.test.js
// 2026-12-22 수뽕 님 선택 "🌋 탄성 함몰 효과만 추가 적용·배포" — 가이드 5~6절만 현재 HEAD 에 통합.
//  ① 정적 사양 — #mapStage 안 숨은 SVG 필터 #step6DentFilter(feFlood 128 + feImage + feDisplacementMap) ·
//     buildDentDisplacementDataUrl · elasticDentFactor(0→220→2500→4200ms) · drawConcaveDentShading
//     (AO + 3D 오목 격자 forceFallbackGrid + 황금빛 반사광) · 4200ms 뒤 mapImg.style.filter='' 해제
//  ② 타이밍 곡선 elasticDentFactor 수치 — 급속 함몰(220ms 100%)→유지(2500ms 92%)→원복(4200ms 0%)
//  ③ 변위 맵 데이터 — 방사형 오목(가장자리 128 중립·안쪽 R/G 편차·alpha 255)
//  ④ 관리자 PC(Chrome 경로) — 트리거 즉시 mapImg.style.filter=url(#step6DentFilter)·scale>0·
//     feImage 중심이 버튼 중심 → 2.6s 폭발 캔버스 소멸 뒤에도 함몰 유지 → 4.2s 완전 해제(filter ''·scale 0)
//  ⑤ 지도 2안 — 이벤트·직접 호출 모두 미재생(필터·캔버스 0), 재생 중 2안 전환 시 즉시 해제
//  ⑥ Safari·모바일 폴백 — Canvas 폴백 캔버스(.step6-dent-fallback)가 0→4.2s 오목 셰이딩을 그리고 제거,
//     SVG 필터는 걸지 않는다
//  ⑦ prefers-reduced-motion: reduce — 이벤트·직접 호출 모두 미재생
// jsdom + 가짜 Firebase + 가짜 IndexedDB + 가짜 2D 캔버스 — 운영 DB·푸시 서버로 나가지 않는다.
'use strict';
const fs = require('fs');
const path = require('path');
const assert = require('assert/strict');
const { test } = require('node:test');
const { JSDOM, VirtualConsole, ResourceLoader } = require('jsdom');
const quietWindow = require('./integration/quiet-window');
const { makeFakeFirebase } = require('./integration/fakefb');
const fidb = require('fake-indexeddb');

const ROOT = path.join(__dirname, '..');
const html = fs.readFileSync(path.join(ROOT, 'JISU', 'index.html'), 'utf8');
const sleep = ms => new Promise(r => setTimeout(r, ms));
const waitFor = async (fn, timeout = 1800, step = 25) => {
  const end = Date.now() + timeout;
  while (Date.now() < end) {
    try { if (fn()) return true; } catch (_) { }
    await sleep(step);
  }
  try { return !!fn(); } catch (_) { return false; }
};
const plain = v => JSON.parse(JSON.stringify(v));
const SAFARI_UA = 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.4 Safari/605.1.15';

function makeFxFake() {
  const fake = makeFakeFirebase();
  const fx = { listeners: [], boundOn: [], offs: [], limit: [], pushes: [] };
  const baseDb = fake.firebase.database();
  function wrapRef(p) {
    if (p !== 'jisu/fx_events') return baseDb.ref(p);
    const api = {
      limitToLast(n) { fx.limit.push(n); return api; },
      on(ev, cb) { fx.boundOn.push(ev); fx.listeners.push({ ev, cb }); },
      off(ev, cb) {
        fx.offs.push(ev);
        const i = fx.listeners.findIndex(x => x.ev === ev && (!cb || x.cb === cb));
        if (i >= 0) fx.listeners.splice(i, 1);
      },
      push(v) { fx.pushes.push({ path: 'jisu/fx_events', v: plain(v) }); return Promise.resolve({ key: 'e' + fx.pushes.length }); },
      once() { return Promise.resolve({ key: null, val: () => null, exists: () => false }); },
      set(v) { fx.pushes.push({ path: p, v: plain(v) }); return Promise.resolve(); },
      update() { return Promise.resolve(); },
      transaction(fn, done) { const res = fn(null); if (done) done(null, true, { val: () => res }); return Promise.resolve(); }
    };
    return api;
  }
  const dbFn = function () { return { ref: wrapRef }; };
  dbFn.ServerValue = undefined;
  fake.firebase.database = dbFn;
  fx.deliver = (ev, key) => {
    const snap = { key: key || ('dent-' + Math.random().toString(36).slice(2)), val: () => plain(ev) };
    fx.listeners.filter(l => l.ev === 'child_added').forEach(l => l.cb(snap));
  };
  return { fake, fx };
}

class LocalLoader extends ResourceLoader {
  fetch(url) {
    try {
      const m = /\/POSCO-M\/JISU\/([\w.\-]+\.js)(?:\?.*)?$/.exec(String(url));
      if (m) return Promise.resolve(fs.readFileSync(path.join(ROOT, 'JISU', m[1])));
    } catch (_) { }
    return Promise.resolve(Buffer.from(''));
  }
}

/* 가짜 2D 컨텍스트 — jsdom 에는 canvas 구현이 없어 그리기 호출을 기록만 한다.
   drawConcaveDentShading(ellipse/clip/stroke/screen) 과 buildDentDisplacementDataUrl(putImageData/toDataURL) 을 기록 */
function installFakeCanvas(w) {
  w.HTMLCanvasElement.prototype.toDataURL = function () { return 'data:image/png;base64,FAKEDENTMAP'; };
  w.HTMLCanvasElement.prototype.getContext = function (type) {
    if (type !== '2d') return null;
    if (this.__ctx) return this.__ctx;
    if (!w.__fakeCtxs) w.__fakeCtxs = [];
    if (!w.__putImageData) w.__putImageData = [];
    const ctx = {
      fills: 0, ops: 0, gco: [], alpha: [], strokes: 0, clips: 0, ellipses: 0, lines: 0,
      globalAlpha: 1, fillStyle: '', strokeStyle: '', lineWidth: 1, globalCompositeOperation: 'source-over',
      setTransform() { ctx.ops++; }, clearRect() { ctx.ops++; },
      save() { ctx.ops++; }, restore() { ctx.ops++; },
      translate() { ctx.ops++; }, scale() { ctx.ops++; },
      beginPath() { ctx.ops++; }, closePath() { ctx.ops++; },
      moveTo() { ctx.ops++; }, lineTo() { ctx.lines++; ctx.ops++; }, quadraticCurveTo() { ctx.ops++; },
      arc() { ctx.ops++; }, ellipse() { ctx.ellipses++; ctx.ops++; }, clip() { ctx.clips++; ctx.ops++; },
      stroke() { ctx.strokes++; ctx.ops++; },
      fill() { ctx.ops++; ctx.fills++; },
      drawImage() { ctx.ops++; },
      createRadialGradient() { ctx.ops++; return { addColorStop() { } }; },
      createImageData(iw, ih) { const data = new Uint8ClampedArray(iw * ih * 4); return { width: iw, height: ih, data }; },
      putImageData(img) { w.__putImageData.push(img); ctx.ops++; }
    };
    Object.defineProperty(ctx, 'globalCompositeOperation', {
      get() { return ctx._gco || 'source-over'; },
      set(v) { ctx._gco = v; ctx.gco.push(v); }, configurable: true
    });
    this.__ctx = ctx;
    w.__fakeCtxs.push(ctx);
    return ctx;
  };
}

const opened = [];
async function load(extra, opts) {
  opts = opts || {};
  const errors = [];
  const vc = new VirtualConsole();
  const envOnly = m => /Not implemented: (HTMLCanvasElement\.prototype\.getContext|window\.scrollTo|navigation)/.test(m);
  vc.on('jsdomError', e => { const m = String(e.message || e); if (!envOnly(m)) errors.push('jsdom: ' + m.slice(0, 200)); });
  vc.on('error', (...a) => { const m = a.map(String).join(' '); if (!envOnly(m)) errors.push('error: ' + m.slice(0, 200)); });
  const { fake, fx } = makeFxFake();
  const url = 'https://jisu.test/POSCO-M/JISU/index.html' + (opts.query || '');
  const dom = new JSDOM(html, {
    url, runScripts: 'dangerously', pretendToBeVisual: true, virtualConsole: vc,
    resources: new LocalLoader(),
    beforeParse(w) {
      quietWindow.install(w);
      installFakeCanvas(w);
      w.firebase = fake.firebase; w.indexedDB = fidb.indexedDB;
      ['IDBKeyRange', 'IDBObjectStore', 'IDBIndex', 'IDBCursor', 'IDBCursorWithValue', 'IDBDatabase', 'IDBTransaction', 'IDBRequest', 'IDBOpenDBRequest', 'IDBFactory', 'IDBVersionChangeEvent'].forEach(n => { if (fidb[n]) w[n] = fidb[n]; });
      w.alert = () => { }; w.confirm = () => true;
      w.matchMedia = opts.reducedMotion
        ? (q => ({ matches: /prefers-reduced-motion/.test(String(q)), media: String(q), addListener() { }, removeListener() { }, addEventListener() { }, removeEventListener() { }, dispatchEvent() { return false; } }))
        : (w.matchMedia || (() => ({ matches: false, addListener() { }, removeListener() { }, addEventListener() { }, removeEventListener() { }, dispatchEvent() { return false; } })));
      w.ResizeObserver = class { observe() { } unobserve() { } disconnect() { } };
      w.IntersectionObserver = class { observe() { } unobserve() { } disconnect() { } };
      w.scrollTo = () => { };
      w.URL.createObjectURL = () => 'blob:fake'; w.URL.revokeObjectURL = () => { };
      w.fetch = () => Promise.resolve({ ok: false, status: 429, json: () => Promise.resolve({ error: { message: 'blocked in test' } }) });
      w.XMLHttpRequest = class { open() { } send() { } setRequestHeader() { } addEventListener() { } };
      if (opts.userAgent) Object.defineProperty(w.navigator, 'userAgent', { value: opts.userAgent, configurable: true });
      w.localStorage.setItem('jisu-admin-session-v1', JSON.stringify({ role: 'admin', id: '7777', sid: 'dent-test', device: 'desktop', at: Date.now() }));
      w.localStorage.setItem('jisu-user', '테스터');
      Object.entries(extra || {}).forEach(([k, v]) => w.localStorage.setItem(k, typeof v === 'string' ? v : JSON.stringify(v)));
    }
  });
  await sleep(opts.wait || 1400);
  const p = { w: dom.window, dom, errors, fx, fake };
  opened.push(p);
  return p;
}
if (typeof test.after === 'function') test.after(async () => {
  await sleep(300);
  opened.forEach(p => { try { p.w.__jisuClosed = true; } catch (_) { } quietWindow.stop(p.w); });
  await sleep(150); quietWindow.closeAll(); await sleep(200);
});

const blastCanvases = w => w.document.querySelectorAll('#mapStage > canvas:not(.weather-fx):not(.step6-dent-fallback)').length;
const fallbackCanvases = w => w.document.querySelectorAll('#mapStage > canvas.step6-dent-fallback').length;
const mapImgEl = w => w.document.querySelector('#mapStage > img.map-bg');

/* ───────── ① 정적 사양 ───────── */
test('① 정적 — SVG 필터 마크업·탄성 함몰 함수·타이밍 상수·해제 규칙', () => {
  const m = html.match(/<script id="step6-fx-sync-js">([\s\S]*?)<\/script>/);
  assert.ok(m, 'step6-fx-sync-js 스크립트 블록이 없다');
  const js = m[1];

  /* SVG 필터가 #mapStage 안에 정확히 1개 (가이드 5절) */
  const stage = html.slice(html.indexOf('<div class="map-stage" id="mapStage">'), html.indexOf('<script id="map-style-early">'));
  assert.match(stage, /<svg id="step6DentSvg"[^>]*aria-hidden="true"/, '#mapStage 안 숨은 SVG 필터 컨테이너 없음');
  assert.match(stage, /<filter id="step6DentFilter" filterUnits="userSpaceOnUse"[^>]*color-interpolation-filters="sRGB"/, 'step6DentFilter 정의 없음');
  assert.match(stage, /<feFlood[^>]*flood-color="rgb\(128,128,128\)"[^>]*result="baseMap"/, 'feFlood rgb(128,128,128) baseMap 없음');
  assert.match(stage, /<feImage id="step6DentImg"[^>]*preserveAspectRatio="none"[^>]*result="dentPatch"/, 'feImage step6DentImg 없음');
  assert.match(stage, /<feMerge result="fullMap">[\s\S]{0,120}<feMergeNode in="baseMap" \/>[\s\S]{0,120}<feMergeNode in="dentPatch" \/>/, 'feMerge fullMap 없음');
  assert.match(stage, /<feDisplacementMap id="step6DentDisp" in="SourceGraphic" in2="fullMap" scale="0" xChannelSelector="R" yChannelSelector="G" \/>/, 'feDisplacementMap step6DentDisp 없음');
  assert.equal((html.match(/<filter id="step6DentFilter"/g) || []).length, 1, 'step6DentFilter 가 중복됐다');

  /* 함수·상수 (가이드 5~6절) */
  ['buildDentDisplacementDataUrl', 'elasticDentFactor', 'drawConcaveDentShading', 'canUseSvgDentFilter', 'updateStep6DentFilter', 'clearStep6DentFilter']
    .forEach(n => assert.match(js, new RegExp('function ' + n + '\\s*\\('), n + ' 정의 없음'));
  assert.match(js, /STEP6_DENT_TOTAL_MS\s*=\s*4200/, '4200ms 상수 없음');
  assert.match(js, /STEP6_DENT_KEYS_MS\s*=\s*220/, '220ms 상수 없음');
  assert.match(js, /STEP6_DENT_HOLD_END_MS\s*=\s*2500/, '2500ms 상수 없음');
  assert.match(js, /if \(ageMs <= 0 \|\| ageMs >= STEP6_DENT_TOTAL_MS\) return 0;/, '범위 밖 0 처리 없음');
  assert.match(js, /Math\.pow\(1 - ageMs \/ STEP6_DENT_KEYS_MS, 3\.2\)/, '0→220ms 급속 함몰 곡선 없음');
  assert.match(js, /1\.0 - 0\.08 \*/, '220→2500ms 92~100% 유지 곡선 없음');
  assert.match(js, /0\.92 \* \(1 - \(1 - Math\.pow\(1 - t, 3\)\)\)/, '2500→4200ms 원복 곡선 없음');

  /* 변위 맵 생성 — 방사형 오목 · 원근 하방 침강 · 256px */
  assert.match(js, /var size = 256/, '변위 맵 256px 없음');
  assert.match(js, /Math\.sin\(r \* Math\.PI\) \* Math\.pow\(u, 0\.68\) \* Math\.exp\(-0\.55 \* r \* r\)/, '방사형 오목 프로파일 없음');
  assert.match(js, /slope \* 0\.16/, '원근 하방 침강 없음');
  assert.match(js, /128 \+ rx \* 124/, 'R 채널 인코딩 없음');
  assert.match(js, /128 \+ ry \* 124/, 'G 채널 인코딩 없음');

  /* Canvas 셰이딩 — AO + 오목 격자(forceFallbackGrid) + 황금빛 반사광 */
  assert.match(js, /function drawConcaveDentShading\(ctx, cx, cy, btnW, btnH, ageMs, scale, forceFallbackGrid\)/, 'drawConcaveDentShading 시그니처 불일치');
  assert.match(js, /rgba\(10, 7, 5, 0\.72\)/, '방향성 내벽 AO 없음');
  assert.match(js, /forceFallbackGrid \? 0\.30 : 0\.14/, 'forceFallbackGrid 격자 강도 분기 없음');
  assert.match(js, /ctx\.ellipse\(0, 0, rx \* 0\.92, ry \* 0\.92, 0, 0, Math\.PI \* 2\)/, '오목 격자 클립 ellipse 없음');
  assert.match(js, /Math\.cos\(rr \* Math\.PI \* 0\.5\)/, '오목 격자 warp 없음');
  assert.match(js, /rgba\(255, 240, 179, 0\.72\)/, '따뜻한 황금빛 반사광 #fff0b3 없음');
  assert.match(js, /rgba\(255, 157, 46, 0\.42\)/, '호박색 #ff9d2e 없음');
  assert.match(js, /globalCompositeOperation = 'screen'/, '반사광 screen 합성 없음');

  /* SVG 필터 적용·해제 규칙 */
  assert.match(js, /dispEl\.setAttribute\('scale', \(d2 \* 34 \* b2\.scale\)\.toFixed\(2\)\)/, 'feDisplacementMap scale 갱신 없음');
  assert.match(js, /mi\.style\.filter = 'url\(#step6DentFilter\)'/, '지도 이미지에 SVG 필터 적용 없음');
  assert.match(js, /mi\.style\.filter = ''/, 'mapImg.style.filter=\'\' 완전 해제 없음');
  assert.match(js, /disp\.setAttribute\('scale', '0'\)/, '해제 시 scale 0 초기화 없음');
  assert.match(js, /function canUseSvgDentFilter\(\)[\s\S]{0,400}Safari/i, 'Safari 폴백 판정 없음');
  assert.match(js, /function updateStep6DentFilter\(now\)[\s\S]{0,420}canPlayStep6Fx\(\)/, 'SVG 필터에도 지도 1안 가드 없음');
  assert.match(js, /function triggerStep6BlastVfx\([\s\S]{0,300}if \(isStep6ReducedMotion\(\)\) return false;/, 'reduced-motion 스킵 없음');

  /* 기존 스텝6 계약 유지 */
  assert.match(js, /var cx = W \/ 2, cy = H \/ 2, bh = rect\.height, TOTAL_MS = 2600;/, '폭발 2600ms 유지 안 됨');
  assert.match(js, /if \(age < TOTAL_MS\) requestAnimationFrame\(loop\);/, '폭발 루프 종료 유지 안 됨');
  assert.match(js, /cv\.remove\(\);/, '2.6s 폭발 캔버스 제거 유지 안 됨');
  assert.match(js, /__step6DentBursts\.push\(\{ t0: dentT0, cx: dentCx, cy: dentCy, btnW: rect\.width, btnH: bh, scale: dentScale \}\)/, '함몰 등록 없음');
  assert.match(js, /var dentCx = rect\.left - sRect\.left \+ rect\.width \/ 2, dentCy = rect\.top - sRect\.top \+ rect\.height \/ 2/, 'SVG 필터용 무대 좌표 버튼 중심 없음');
  assert.match(js, /spawnStep6FallbackDentCanvas\(stage,/, 'Safari/모바일 폴백 캔버스 호출 없음');

  /* 문서 규칙 무변경 확인(기존 규칙 파일 존재) */
  const rules = JSON.parse(fs.readFileSync(path.join(ROOT, 'database.rules.json'), 'utf8'));
  assert.ok(rules.rules.jisu.fx_events, 'fx_events 규칙은 그대로 있어야 한다');
});

/* ───────── ② 타이밍 곡선 ───────── */
test('② elasticDentFactor — 0→220ms 급속 함몰 · 2500ms 92% 유지 · 4200ms 0% 원복', async () => {
  const p = await load({}, { wait: 1300 });
  const w = p.w;
  assert.deepEqual(p.errors, [], p.errors.join(' | '));
  const f = w.jisuStep6Fx.elasticDentFactor;
  assert.equal(typeof f, 'function', 'elasticDentFactor 노출 없음');
  assert.equal(w.jisuStep6Fx.DENT_TOTAL_MS, 4200);
  assert.equal(f(0), 0);
  assert.equal(f(-10), 0);
  assert.equal(f(4200), 0);
  assert.equal(f(5000), 0);
  assert.ok(Math.abs(f(220) - 1) < 1e-9, '220ms 에서 100% 가 아니다: ' + f(220));
  assert.ok(Math.abs(f(110) - (1 - Math.pow(0.5, 3.2))) < 1e-9);
  /* 220→2500 유지: 100%에서 92%로 완만히 */
  const hold0 = f(221), hold1 = f(1360), hold2 = f(2499);
  assert.ok(hold0 <= 1 && hold0 > 0.99, '유지 구간 시작 ' + hold0);
  assert.ok(Math.abs(hold1 - (1 - 0.08 * (1140 / 2280))) < 1e-9, '유지 구간 중간 ' + hold1);
  assert.ok(hold2 > 0.91 && hold2 < 0.93, '유지 구간 끝 92% ' + hold2);
  /* 2500→4200 원복: 0.92 → 0 단조 감소 */
  assert.ok(Math.abs(f(2500) - 0.92) < 1e-9, '2500ms 92% ' + f(2500));
  assert.ok(Math.abs(f(3350) - 0.92 * Math.pow(0.5, 3)) < 1e-9, '중간 원복 ' + f(3350));
  let prev = f(2500);
  for (let t = 2600; t <= 4200; t += 100) {
    const v = f(t);
    assert.ok(v <= prev + 1e-12, '원복 구간이 단조 감소가 아니다 @' + t + ' ' + v + ' > ' + prev);
    prev = v;
  }
  assert.ok(f(4199) > 0 && f(4199) < 1e-6, '4200 직전 사실상 0 ' + f(4199));
});

/* ───────── ③ 변위 맵 데이터 ───────── */
test('③ buildDentDisplacementDataUrl — 방사형 오목 변위 맵(가장자리 128 중립 · 안쪽 편차 · alpha 255)', async () => {
  const p = await load({}, { wait: 1300 });
  const w = p.w;
  assert.equal(typeof w.jisuStep6Fx.buildDentDisplacementDataUrl, 'function');
  const url = w.jisuStep6Fx.buildDentDisplacementDataUrl();
  assert.equal(url, 'data:image/png;base64,FAKEDENTMAP', '변위 맵 데이터 URL 생성 실패');
  assert.equal(w.jisuStep6Fx.buildDentDisplacementDataUrl(), url, '변위 맵 캐시 안 됨');
  const put = (w.__putImageData || []);
  assert.ok(put.length >= 1, 'putImageData 호출 없음');
  const img = put[put.length - 1];
  assert.equal(img.width, 256); assert.equal(img.height, 256);
  const at = (x, y) => { const i = (y * 256 + x) * 4; return [img.data[i], img.data[i + 1], img.data[i + 2], img.data[i + 3]]; };
  /* 네 모서리(r>=1) = 중립 128,128,128 */
  [[0, 0], [255, 0], [0, 255], [255, 255]].forEach(([x, y]) => {
    assert.deepEqual(at(x, y), [128, 128, 128, 255], '모서리 중립 아님 ' + x + ',' + y);
  });
  /* 중심(r<0.001) = 중립 */
  assert.deepEqual(at(128, 128), [128, 128, 128, 255], '중심 중립 아님');
  /* 안쪽 고리(r≈0.45) — R·G 편차 존재, B=128 고정 */
  let devR = 0, devG = 0, alphaOk = true, blueOk = true;
  for (let y = 0; y < 256; y += 4) for (let x = 0; x < 256; x += 4) {
    const [r, g, b, a] = at(x, y);
    if (a !== 255) alphaOk = false;
    if (b !== 128) blueOk = false;
    devR = Math.max(devR, Math.abs(r - 128));
    devG = Math.max(devG, Math.abs(g - 128));
  }
  assert.ok(alphaOk, 'alpha 255 가 아닌 픽셀 있음');
  assert.ok(blueOk, 'B 채널이 128 이 아닌 픽셀 있음');
  assert.ok(devR > 30, 'R 채널 편차가 너무 작다: ' + devR);
  assert.ok(devG > 30, 'G 채널 편차가 너무 작다: ' + devG);
});

/* ───────── ④ 관리자 PC Chrome 경로 — SVG 필터 ───────── */
test('④ 관리자 PC — 트리거 즉시 필터·scale>0 → 2.6s 뒤에도 함몰 유지 → 4.2s 완전 해제', async () => {
  const p = await load({}, { wait: 1400 });
  const w = p.w;
  assert.deepEqual(p.errors, [], p.errors.join(' | '));
  const img = mapImgEl(w);
  assert.ok(img, '#mapStage > img.map-bg 없음');
  assert.equal(w.jisuStep6Fx.canUseSvgDentFilter(), true, '기본(Chrome/데스크톱) 경로가 SVG 필터가 아니다');
  assert.equal(w.document.getElementById('step6DentFilter').parentElement.tagName.toLowerCase(), 'defs');

  /* 초기 유휴 상태 — 필터 없음·scale 0·캔버스 0 */
  const idle = w.jisuStep6Fx.dentStatus();
  assert.equal(idle.filterOn, false, '유휴인데 filterOn');
  assert.equal(w.document.getElementById('step6DentDisp').getAttribute('scale'), '0', '유휴 scale 이 0 이 아니다');
  assert.equal(img.style.filter, '', '유휴 mapImg.style.filter 가 비어있지 않다');
  assert.equal(blastCanvases(w), 0);
  assert.equal(fallbackCanvases(w), 0);

  /* 이벤트 수신 → 재생 */
  p.fx.deliver({ zoneId: 'recv', type: 'cel', src: 'mobile', ts: Date.now() }, 'dent-1');
  const tStart = Date.now();
  assert.equal(blastCanvases(w), 1, '폭발 캔버스 없음');

  /* 트리거 즉시(같은 틱) SVG 필터가 걸리고 scale > 0 */
  let s = w.jisuStep6Fx.dentStatus();
  assert.equal(s.filterOn, true, '트리거 즉시 filterOn 이 아니다');
  assert.equal(img.style.filter, 'url(#step6DentFilter)', '트리거 즉시 mapImg.style.filter 가 아니다: ' + img.style.filter);
  assert.equal(s.mapFilter, 'url(#step6DentFilter)');
  const sc0 = parseFloat(w.document.getElementById('step6DentDisp').getAttribute('scale'));
  assert.ok(sc0 > 0, '트리거 즉시 feDisplacementMap scale 이 0 이다');
  assert.equal(img.style.transition, 'none', '함몰 중 filter transition 이 남아있다');
  const fImg = w.document.getElementById('step6DentImg');
  assert.equal(fImg.getAttribute('href'), 'data:image/png;base64,FAKEDENTMAP', 'feImage href 에 변위 맵이 없다');
  assert.ok(parseFloat(fImg.getAttribute('width')) >= 270, 'feImage width ' + fImg.getAttribute('width'));
  assert.ok(parseFloat(fImg.getAttribute('height')) > 0, 'feImage height ' + fImg.getAttribute('height'));
  const fEl = w.document.getElementById('step6DentFilter');
  assert.ok(parseFloat(fEl.getAttribute('width')) > 0 && parseFloat(fEl.getAttribute('height')) > 0, '필터 영역 크기 0');
  /* 버튼 중심(무대 좌표)이 feImage 중심과 일치 */
  const er = w.getZoneButtonEl('recv').getBoundingClientRect();
  const sr = w.document.getElementById('mapStage').getBoundingClientRect();
  const expCx = er.left - sr.left + er.width / 2;
  assert.ok(Math.abs((parseFloat(fImg.getAttribute('x')) + parseFloat(fImg.getAttribute('width')) / 2) - expCx) < 1.01, 'feImage 중심 x 불일치');
  /* 첫 프레임 — Canvas 공통 셰이딩(타원 격자 clip + stroke + screen)이 그려진다 */
  const bgCtx = w.document.querySelector('#mapStage > canvas:not(.weather-fx)').__ctx;
  assert.ok(bgCtx.ellipses >= 1 && bgCtx.clips >= 1 && bgCtx.strokes >= 2, 'Canvas 오목 격자 셰이딩 없음');
  assert.ok(bgCtx.gco.includes('screen'), 'Canvas 황금빛 반사광(screen) 없음');

  /* ~2.7s (실제 시각 기준) — 폭발 캔버스는 사라졌지만(2.6s) 함몰은 원복 중이라 필터 유지 */
  if (Date.now() - tStart < 2700) await sleep(2700 - (Date.now() - tStart));
  assert.equal(blastCanvases(w), 0, '2.6s 뒤 폭발 캔버스가 남았다');
  s = w.jisuStep6Fx.dentStatus();
  assert.equal(s.filterOn, true, '2.7s 에 함몰이 이미 사라졌다');
  assert.equal(img.style.filter, 'url(#step6DentFilter)');
  assert.ok(parseFloat(w.document.getElementById('step6DentDisp').getAttribute('scale')) > 0, '2.7s 원복 중 scale 이 0');

  /* 4.2s 경과 후 — filter '' 완전 해제 · scale 0 · 잔상 0 */
  if (Date.now() - tStart < 4550) await sleep(4550 - (Date.now() - tStart));
  s = w.jisuStep6Fx.dentStatus();
  assert.equal(s.active, 0, '4.2s 뒤에도 활성 함몰이 남았다');
  assert.equal(s.filterOn, false, '4.2s 뒤 filterOn 이 꺼지지 않았다');
  assert.equal(s.scale, '0', '4.2s 뒤 feDisplacementMap scale 이 0 이 아니다');
  assert.equal(img.style.filter, '', '4.2s 뒤 mapImg.style.filter 가 완전 해제되지 않았다: ' + img.style.filter);
  assert.equal(img.style.transition, '', 'mapImg transition 이 복원되지 않았다');
  assert.equal(blastCanvases(w), 0, '4.2s 뒤 캔버스 잔상');
  assert.equal(fallbackCanvases(w), 0);
  assert.equal(w.document.querySelectorAll('#mapStage > .step6-crack,#mapStage > .step6-ghost').length, 0, '균열·잔상 요소 0 원칙 위반');
  /* 유휴 상태에서 다시 렌더 비용 0 — rAF 드라이버 종료 */
  assert.equal(w.jisuStep6Fx.dentStatus().active, 0);
});

/* ───────── ⑤ 지도 2안 미재생 + 재생 중 2안 전환 시 즉시 해제 ───────── */
test('⑤ 지도 2안 — 이벤트·직접 호출 미재생, 재생 중 2안 전환하면 필터 즉시 해제', async () => {
  const p = await load({}, { wait: 1400 });
  const w = p.w;
  assert.deepEqual(p.errors, [], p.errors.join(' | '));
  const img = mapImgEl(w);
  const recvEl = w.getZoneButtonEl('recv');

  /* 2안으로 전환 → 이벤트·직접 호출 모두 0 */
  w.localStorage.setItem('jisu-map-style', '2');
  w.jisuMapStyle.apply();
  assert.equal(w.jisuStep6Fx.status().mapStyle, '2');
  p.fx.deliver({ zoneId: 'recv', type: 'cel', src: 'mobile', ts: Date.now() }, 'm2-1');
  await sleep(80);
  assert.equal(blastCanvases(w), 0, '지도 2안에서 폭발 캔버스가 생겼다');
  assert.equal(fallbackCanvases(w), 0, '지도 2안에서 폴백 캔버스가 생겼다');
  assert.equal(img.style.filter, '', '지도 2안에서 함몰 필터가 걸렸다');
  assert.equal(w.document.getElementById('step6DentDisp').getAttribute('scale'), '0');
  assert.equal(w.triggerStep6BlastVfx(recvEl, 'cel'), false, '지도 2안 직접 호출이 재생됐다');
  assert.equal(img.style.filter, '', '지도 2안 직접 호출에 필터가 걸렸다');
  assert.equal(w.jisuStep6Fx.dentStatus().active, 0);

  /* 1안 복귀 → 재생 시작 */
  w.localStorage.setItem('jisu-map-style', '1');
  w.jisuMapStyle.apply();
  assert.equal(w.triggerStep6BlastVfx(recvEl, 'cel'), true, '1안 복귀 뒤 재생 실패');
  const disp = w.document.getElementById('step6DentDisp');
  assert.equal(img.style.filter, 'url(#step6DentFilter)', '1안 복귀 뒤 필터가 없다');
  await waitFor(() => parseFloat(disp.getAttribute('scale')) > 5, 1500);
  assert.ok(parseFloat(disp.getAttribute('scale')) > 5, '1안 복귀 뒤 scale 0');

  /* 재생 도중 2안 전환 → 드라이버가 필터를 즉시 해제 */
  w.localStorage.setItem('jisu-map-style', '2');
  w.jisuMapStyle.apply();
  await waitFor(() => img.style.filter === '' && disp.getAttribute('scale') === '0', 800);
  assert.equal(img.style.filter, '', '재생 중 2안 전환 뒤 필터가 남았다');
  assert.equal(disp.getAttribute('scale'), '0', '재생 중 2안 전환 뒤 scale 이 남았다');
  await waitFor(() => w.jisuStep6Fx.dentStatus().active === 0, 5000);   /* 함몰 버스트 만료 — 드라이버 종료 */
  assert.equal(w.jisuStep6Fx.dentStatus().active, 0, '버스트가 만료되지 않았다');
  assert.equal(img.style.filter, '', '2안 유지 중 필터 잔상');
});

/* ───────── ⑥ Safari·모바일 폴백 — Canvas 셰이딩 ───────── */
test('⑥ Safari UA 폴백 — SVG 필터 대신 Canvas 오목 셰이딩이 0→4.2s 그리고 4.2s 뒤 제거', async () => {
  const p = await load({}, { wait: 1400, userAgent: SAFARI_UA });
  const w = p.w;
  assert.deepEqual(p.errors, [], p.errors.join(' | '));
  const img = mapImgEl(w);
  assert.equal(w.jisuStep6Fx.canUseSvgDentFilter(), false, 'Safari UA 인데 SVG 필터 경로로 갔다');

  p.fx.deliver({ zoneId: 'recv', type: 'cel', src: 'mobile', ts: Date.now() }, 'sf-1');
  const tStart = Date.now();
  assert.equal(blastCanvases(w), 1, '폭발 캔버스 없음');
  assert.equal(fallbackCanvases(w), 1, 'Safari 폴백 함몰 캔버스 없음');
  assert.equal(img.style.filter, '', 'Safari 폴백에서 SVG 필터가 걸렸다');
  assert.equal(w.document.getElementById('step6DentDisp').getAttribute('scale'), '0');
  const fcv = w.document.querySelector('#mapStage > canvas.step6-dent-fallback');
  assert.equal(fcv.style.pointerEvents, 'none');
  assert.equal(fcv.style.zIndex, '9998');
  assert.equal(fcv.style.width, '400px', '폴백 캔버스 폭은 버튼 폭+400');
  assert.equal(fcv.style.height, '400px');

  /* 200ms~ — 폴백 캔버스에 AO·격자(clip/stroke)·황금빛(screen) 셰이딩이 그려진다 */
  const dctx = fcv.__ctx;
  await waitFor(() => dctx.fills >= 2 && dctx.ellipses >= 1 && dctx.clips >= 1 && dctx.strokes >= 2 && dctx.gco.includes('screen'), 1500);
  assert.ok(dctx.fills >= 2, '폴백 AO/반사광 fill 없음: ' + dctx.fills);
  assert.ok(dctx.ellipses >= 1 && dctx.clips >= 1 && dctx.strokes >= 2, '폴백 오목 격자 없음');
  assert.ok(dctx.gco.includes('screen'), '폴백 반사광 screen 없음');

  /* ~2.7s — 폭발 캔버스는 제거, 폴백 함몰 캔버스는 유지 (4.2s 전까지) */
  if (Date.now() - tStart < 2700) await sleep(2700 - (Date.now() - tStart));
  assert.equal(blastCanvases(w), 0, '2.6s 뒤 폭발 캔버스가 남았다');
  if (Date.now() - tStart < 4100) assert.equal(fallbackCanvases(w), 1, 'Safari 폴백 함몰이 2.7s 에 사라졌다');
  assert.equal(img.style.filter, '');

  /* ~4.2s 경과 후 — 폴백 함몰 캔버스도 제거 · 잔상 0 */
  await waitFor(() => fallbackCanvases(w) === 0, 4000);
  assert.equal(fallbackCanvases(w), 0, '4.2s 뒤 Safari 폴백 캔버스가 남았다');
  assert.equal(blastCanvases(w), 0);
  assert.equal(w.document.querySelectorAll('#mapStage > canvas:not(.weather-fx)').length, 0, '4.2s 뒤 캔버스 잔상');
  assert.equal(img.style.filter, '', 'Safari 폴백 뒤 mapImg.style.filter 잔상');
  assert.equal(w.jisuStep6Fx.dentStatus().active, 0);
});

/* ───────── ⑦ prefers-reduced-motion: reduce ───────── */
test('⑦ prefers-reduced-motion: reduce — 이벤트·직접 호출 모두 스킵(필터·캔버스 0)', async () => {
  const p = await load({}, { wait: 1400, reducedMotion: true });
  const w = p.w;
  assert.deepEqual(p.errors, [], p.errors.join(' | '));
  const img = mapImgEl(w);
  p.fx.deliver({ zoneId: 'recv', type: 'cel', src: 'mobile', ts: Date.now() }, 'rm-dent-1');
  await sleep(80);
  assert.equal(blastCanvases(w), 0, '감소 모션인데 폭발 캔버스 생성');
  assert.equal(fallbackCanvases(w), 0, '감소 모션인데 폴백 캔버스 생성');
  assert.equal(img.style.filter, '', '감소 모션인데 함몰 필터 적용');
  assert.equal(w.document.getElementById('step6DentDisp').getAttribute('scale'), '0');
  assert.equal(w.triggerStep6BlastVfx(w.getZoneButtonEl('recv'), 'cel'), false, '감소 모션 직접 호출이 재생됐다');
  assert.equal(img.style.filter, '');
  assert.equal(blastCanvases(w), 0);
  assert.equal(fallbackCanvases(w), 0);
});
