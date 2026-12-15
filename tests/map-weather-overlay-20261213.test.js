// 실행: node --test tests/map-weather-overlay-20261213.test.js
// 2026-12-13 수뽕 님 지시: "지도에만 적용해줘 날씨 눈 비 올때"
//   · 비·눈 대기 비네팅(.atmo-overlay)·은은한 번개(.lightning-flash)는 지도 영역(#mapStage) 안에만
//   · 사이드바(.cmd-side)·구역 카드·화면 전체 배경(body · forest-bg*.jpg)은 그대로
//   · 오버레이·플래시·캔버스는 모두 pointer-events:none 이고 구역 버튼(z 25)보다 아래
//   [2026-12-16] 비 오는 날 조명(.rain-lighting-overlay)을 z 3 에 넣어 빗줄기(4)·번개(5)를 한 칸씩 올렸다.
//   · prefers-reduced-motion 이면 번개·캔버스 애니메이션 없음
// 파일·문자열 + jsdom(가짜 Firebase)만 본다 — 운영 DB·푸시로 나가지 않는다.
const fs = require('fs');
const path = require('path');
const assert = require('assert/strict');
const { test } = require('node:test');
const { JSDOM, VirtualConsole } = require('jsdom');
const { makeFakeFirebase } = require('./integration/fakefb');
require('./integration/late-noise');
const quietWindow = require('./integration/quiet-window');

const ROOT = path.join(__dirname, '..', 'JISU');
const html = fs.readFileSync(path.join(ROOT, 'index.html'), 'utf8');
const BUILD = (html.match(/<meta name="jisu-build" content="(\d{12})">/) || [])[1];
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const cssBlock = (id) => (html.match(new RegExp('<style id="' + id + '">([\\s\\S]*?)</style>')) || [])[1] || '';

test('① 대기 비네팅·번개는 #mapStage 안에만 있다 (본문·사이드바 요소 없음)', () => {
  const stageStart = html.indexOf('<div class="map-stage" id="mapStage">');
  const stage = html.slice(stageStart, html.indexOf('id="weatherFx" aria-hidden="true"></canvas>', stageStart) + 40);
  assert.ok(stage.includes('<div class="atmo-overlay" id="mapAtmo"'), '#mapStage 안에 .atmo-overlay 가 없다');
  assert.ok(stage.includes('<div class="lightning-flash" id="mapFlash"'), '#mapStage 안에 .lightning-flash 가 없다');
  assert.equal((html.match(/class="atmo-overlay"/g) || []).length, 1, '.atmo-overlay 가 지도 밖에도 있다');
  assert.equal((html.match(/class="lightning-flash"/g) || []).length, 1, '.lightning-flash 가 지도 밖에도 있다');
  // 순서: 지도 사진 → 대기 → 번개 → 캔버스
  const iImg = stage.indexOf('class="map-bg"');
  const iAtmo = stage.indexOf('class="atmo-overlay"');
  const iFlash = stage.indexOf('class="lightning-flash"');
  const iCanvas = stage.indexOf('id="weatherFx"');
  assert.ok(iImg < iAtmo && iAtmo < iFlash && iFlash < iCanvas, '지도 위 레이어 순서가 뒤섞였다');
});

test('② 오버레이·번개 CSS — 지도 톤(비: 폭풍 / 눈: 성에) · 클릭 통과 · 구역 버튼보다 아래', () => {
  const atmoStart = html.indexOf('\n    .map-stage > .atmo-overlay{');
  const atmo = html.slice(atmoStart, html.indexOf('\n    .map-stage > .lightning-flash{', atmoStart));
  assert.match(atmo, /position: absolute; inset: 0; pointer-events: none; z-index: 2;/, '대기 비네팅이 클릭을 받거나 z-index 가 다르다');
  assert.match(atmo, /\.map-stage\[data-weather="rain"\] > \.atmo-overlay\{[\s\S]*?rgba\(2,10,24,\.66\)/, '비 폭풍 톤 비네팅이 없다');
  assert.match(atmo, /\.map-stage\[data-weather="snow"\] > \.atmo-overlay\{[\s\S]*?rgba\(240,249,255,\.54\)/, '눈 성에 비네팅이 없다');

  const flashStart = html.indexOf('\n    .map-stage > .lightning-flash{');
  const flash = html.slice(flashStart, html.indexOf('\n    .map-stage > .weather-fx{', flashStart));
  assert.match(flash, /pointer-events: none; z-index: 5;/, '번개가 클릭을 받거나 z-index 가 다르다');
  assert.match(html, /\.map-stage > \.weather-fx\{[\s\S]*?pointer-events: none; z-index: 4;/, '비·눈 캔버스가 z 4 / 클릭 통과가 아니다');
  // 2026-12-16 비 오는 날 조명 레이어 — 대기(2)와 빗줄기(4) 사이 z 3, 클릭 통과·screen 합성
  assert.match(html, /\.map-stage > \.rain-lighting-overlay\{[\s\S]*?z-index: 3;[\s\S]*?pointer-events: none;[\s\S]*?mix-blend-mode: screen;/, '조명 레이어가 z 3 / 클릭 통과 / screen 합성이 아니다');
  assert.ok(html.indexOf('class="atmo-overlay"') < html.indexOf('class="rain-lighting-overlay"'), '조명 레이어가 대기 비네팅보다 아래에 있다');
  assert.ok(html.indexOf('class="rain-lighting-overlay"') < html.indexOf('class="lightning-flash"'), '조명 레이어가 번개보다 위에 있다');
  // 구역 버튼(z 25)·동 표시(15)·이동 동선(22)보다 모두 아래
  assert.match(html, /\.hotspot-wrapper \{[\s\S]{0,80}?z-index:\s*25;/, '구역 버튼(핫스팟) z-index 기준(25)이 바뀌었다');
  ['z-index: 2', 'z-index: 3', 'z-index: 4', 'z-index: 5'].forEach((z) => assert.ok(html.includes(z), z + ' 가 없다'));
  // 전체 배경·사이드바는 건드리지 않는다
  assert.ok(!/\.atmo-overlay[\s\S]{0,120}body\s*\{/.test(html), '대기 비네팅이 body 배경을 건드린다');
  assert.ok(!/\.cmd-side[\s\S]{0,120}atmo-overlay/.test(html), '사이드바에 대기 비네팅이 붙었다');
  assert.match(html, /--nv-forest\) url\('\.\/assets\/forest-bg\.jpg\?v=\d{12}'\) center center \/ cover no-repeat fixed !important/, '화면 전체 배경(숲 판)이 그대로가 아니다');
});

test('③ prefers-reduced-motion — 번개·캔버스 애니메이션을 켜지 않는다', () => {
  const mStart = html.indexOf('@media (prefers-reduced-motion: reduce){', html.indexOf('.map-stage > .lightning-flash{'));
  const css = html.slice(mStart, mStart + 400);
  assert.match(css, /\.map-stage > \.lightning-flash\{ display: none !important; \}/, 'reduced-motion 에서 번개가 숨지 않는다');
  const js = html.slice(html.indexOf('function start(){'), html.indexOf('function stop(){'));
  assert.match(js, /if\(raf\|\|reduce\|\|!ctx\) return;/, 'reduced-motion 인데도 캔버스 애니메이션이 돈다');
  assert.match(html, /if\(state==='rain' && !reduce && flashEl\)/, '번개가 reduced-motion 을 확인하지 않는다');
});

test('④ ?weather=rain|snow 로 고정하면 #mapStage 에만 상태가 붙는다 (jsdom)', async () => {
  const run = async (w) => {
    const vc = new VirtualConsole();
    const errs = [];
    vc.on('jsdomError', (e) => errs.push(String(e.message || e).slice(0, 160)));
    const fake = makeFakeFirebase();
    const fidb = require('fake-indexeddb');
    const dom = new JSDOM(html, {
      url: 'https://jisu.test/POSCO-M/JISU/index.html?weather=' + w,
      runScripts: 'dangerously', pretendToBeVisual: true, virtualConsole: vc,
      beforeParse(win) {
        quietWindow.install(win);
        win.firebase = fake.firebase;
        win.indexedDB = fidb.indexedDB;
        win.alert = () => {}; win.confirm = () => true;
        win.matchMedia = win.matchMedia || (() => ({ matches: false, addListener() {}, removeListener() {}, addEventListener() {}, removeEventListener() {} }));
        win.ResizeObserver = win.ResizeObserver || class { observe() {} unobserve() {} disconnect() {} };
        win.fetch = () => Promise.resolve({ ok: true, json: () => Promise.resolve({}), text: () => Promise.resolve('') });
      }
    });
    await sleep(1500);
    const doc = dom.window.document;
    const stage = doc.getElementById('mapStage');
    const bodyBg = dom.window.getComputedStyle(doc.body).backgroundImage || '';
    const out = {
      attr: stage.getAttribute('data-weather'),
      atmo: !!stage.querySelector(':scope > .atmo-overlay'),
      flash: !!stage.querySelector(':scope > .lightning-flash'),
      bodyHasMap: /plant-map-hextech/.test(bodyBg),
      bodyHasForest: /forest-bg/.test(bodyBg),
      stageWeatherClass: stage.className
    };
    quietWindow.stop(dom.window);
    return out;
  };
  for (const w of ['rain', 'snow']) {
    const o = await run(w);
    assert.equal(o.attr, w, '?weather=' + w + ' 인데 #mapStage data-weather 가 ' + o.attr);
    assert.ok(o.atmo && o.flash, '대기·번개 레이어가 지도 안에 없다');
    assert.equal(o.bodyHasMap, false, '?weather=' + w + ' 에서 화면 전체 배경이 지도로 덮였다(2중 겹침)');
    if (w === 'snow') assert.match(o.stageWeatherClass, /weather-snow/, '지도에 눈 클래스(weather-snow)가 없다');
  }
  await sleep(300);
});

test('⑤ 빌드 꼬리표 — 이번 빌드로 갱신됐다', () => {
  assert.match(BUILD || '', /^\d{12}$/);
  assert.ok(fs.readFileSync(path.join(ROOT, 'sw.js'), 'utf8').includes('jisu-sw ' + BUILD));
  assert.ok(html.includes("assets/plant-map-hextech.webp?v=" + BUILD), '지도 1안이 이번 빌드 꼬리표가 아니다');
});
