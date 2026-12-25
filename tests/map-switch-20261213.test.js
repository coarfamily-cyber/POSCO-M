// 실행: node --test tests/map-switch-20261213.test.js
// 2026-12-13 수뽕 님 지시: "지도만 바궈주고" — POSCO-M 지도를 마법공학(hextech) 조감도로 바꾸고,
//   하단 상태 범례(.state-legend) 옆에 지도 1안/2안 전환 버튼을 붙인다.
//   · 1안(기본) = assets/plant-map-hextech.webp (비·눈에도 이 한 장)
//   · 2안 = 기존 assets/plant-map.webp + 비 plant-map-rain.webp + 눈 plant-map-snow.webp (그대로 보존)
//   · 선택은 localStorage['jisu-map-style'] ('1'|'2') 에 남고, 저장값이 없으면 1안
//   · 대시보드 배경색·사이드바·카드 톤은 건드리지 않는다
//   · [2026-12-13 수뽕 님 "다 겹쳐보임 이상해짐"] 화면 전체 배경(body · forest-bg*.jpg)은 1안·2안 모두 기존 숲 판 그대로 —
//     지도 카드(img.map-bg)만 바뀐다. 배경까지 마법공학 지도로 덮으면 같은 그림이 두 번 겹쳐 보인다.
// jsdom + 가짜 Firebase + 가짜 IndexedDB. 네트워크·운영 DB·푸시 서버로 나가지 않는다.
const fs = require('fs');
const path = require('path');
const assert = require('assert/strict');
const { test } = require('node:test');
const { JSDOM, VirtualConsole } = require('jsdom');
const { makeFakeFirebase } = require('./integration/fakefb');
require('./integration/late-noise');
const quietWindow = require('./integration/quiet-window');

const ROOT = path.join(__dirname, '..', 'JISU');
const FILE = process.argv[2] && !process.argv[2].endsWith('.test.js') ? process.argv[2] : path.join(ROOT, 'index.html');
const html = fs.readFileSync(FILE, 'utf8');
const sw = fs.readFileSync(path.join(ROOT, 'sw.js'), 'utf8');
const BUILD = (html.match(/<meta name="jisu-build" content="(\d{12})">/) || [])[1];
const KEY = 'jisu-map-style';
const HEX = './assets/plant-map-hextech.webp?v=';
const OLD = './assets/plant-map.webp?v=';
const sleep = ms => new Promise(r => setTimeout(r, ms));

const cssBlock = id => (html.match(new RegExp('<style id="' + id + '">([\\s\\S]*?)</style>')) || [])[1] || '';
const jsBlock = id => (html.match(new RegExp('<script id="' + id + '">([\\s\\S]*?)</script>')) || [])[1] || '';

/* ── ① 에셋 ─────────────────────────────────────────────────────────────── */
function webpSize(file) {
  const b = fs.readFileSync(file);
  assert.equal(b.slice(0, 4).toString(), 'RIFF', file + ' 이 RIFF 가 아니다');
  assert.equal(b.slice(8, 12).toString(), 'WEBP', file + ' 이 WebP 가 아니다');
  if (b.slice(12, 16).toString() === 'VP8 ') {
    return { w: b.readUInt16LE(26) & 0x3fff, h: b.readUInt16LE(28) & 0x3fff, bytes: b.length };
  }
  if (b.slice(12, 16).toString() === 'VP8X') {
    const w = 1 + (b[24] | (b[25] << 8) | (b[26] << 16));
    const h = 1 + (b[27] | (b[28] << 8) | (b[29] << 16));
    return { w, h, bytes: b.length };
  }
  if (b.slice(12, 16).toString() === 'VP8L') {
    const bits = b.readUInt32LE(21);
    return { w: 1 + (bits & 0x3fff), h: 1 + ((bits >> 14) & 0x3fff), bytes: b.length };
  }
  throw new Error(file + ' 의 WebP 종류를 알 수 없다');
}

test('① 1안 마법공학 지도 에셋 — assets/plant-map-hextech.webp (2048×1152 · 700KB 이하)', () => {
  const f = path.join(ROOT, 'assets', 'plant-map-hextech.webp');
  assert.ok(fs.existsSync(f), 'plant-map-hextech.webp 가 없다');
  const s = webpSize(f);
  assert.deepEqual({ w: s.w, h: s.h }, { w: 2048, h: 1152 }, '마법공학 지도 크기가 2048×1152 가 아니다: ' + s.w + '×' + s.h);
  assert.ok(s.bytes > 120000 && s.bytes <= 700000, '지도 파일 크기가 균형(120~700KB)을 벗어났다: ' + s.bytes);
});

test('② 2안 기존 지도 3종(맑음·비·눈)은 그대로 남아 있다', () => {
  ['plant-map.webp', 'plant-map-rain.webp', 'plant-map-snow.webp'].forEach(n => {
    const f = path.join(ROOT, 'assets', n);
    assert.ok(fs.existsSync(f), n + ' 가 사라졌다');
    assert.ok(fs.statSync(f).size > 100000, n + ' 가 비었다');
  });
});

/* ── ② 소스 사양 ────────────────────────────────────────────────────────── */
test('③ 기본은 1안 — html data-map-style="1" · 지도 img 가 마법공학 지도 · 날씨 3종(2안)은 그대로', () => {
  assert.ok(BUILD, 'jisu-build 를 찾지 못했다');
  assert.match(html, /<html lang="ko" data-map-style="1">/, '기본 지도 상태(data-map-style="1")가 html 에 없다');
  assert.ok(html.includes('<img src="' + HEX + BUILD + '" alt="POSCO M 3D 공장 조감도" class="map-bg" />'),
    '지도 img 가 마법공학 지도(빌드 꼬리표 포함)가 아니다');
  ['clear', 'rain', 'snow'].forEach(k => {
    assert.ok(html.includes(k + ":'./assets/plant-map" + (k === 'clear' ? '' : '-' + k) + ".webp?v=" + BUILD + "'"),
      '2안 ' + k + ' 지도 경로/빌드 꼬리표가 다르다');
  });
  assert.match(jsBlock('map-style-early'), /jisu-map-style/, '초기 적용 스크립트에 저장 키가 없다');
  assert.match(jsBlock('map-style-early'), /plant-map\.webp\?v=\d{12}/, '초기 적용 스크립트가 2안 지도로 바꾸지 않는다');
});

test('④ 범례 옆 전환 버튼 — 범례(pointer-events:none) 안에서 버튼만 클릭을 받는다 · ?zone= 에서는 범례와 함께 숨김', () => {
  const css = cssBlock('jisu-map-style-css');
  assert.ok(css, 'jisu-map-style-css 블록이 없다');
  assert.match(css, /#jisuMapStyleBtn\{[\s\S]*pointer-events:auto !important/, '버튼이 클릭(pointer-events:auto)을 받지 않는다');
  assert.ok(!/html\[data-map-style="1"\][\s\S]{0,200}?body[^{]*\{[^}]*plant-map-hextech/.test(css),
    '1안에서 화면 전체 배경(body)을 마법공학 지도로 덮으면 지도 카드와 2중으로 겹쳐 보인다');
  /* 화면 배경(숲 판)은 1안·2안 모두 forest-bg*.jpg 그대로 — 지도 카드만 바뀐다 */
  assert.ok(!/body[^{]*\{[^}]*background[^}]*plant-map-hextech/.test(css), 'map-style CSS 가 body 배경을 지도로 바꾼다');
  assert.match(html, /--nv-forest\) url\('\.\/assets\/forest-bg\.jpg\?v=\d{12}'\) center center \/ cover no-repeat fixed !important/, '기본 화면 배경(숲 판)이 forest-bg.jpg 가 아니다');
  assert.match(html, /background-image:url\('\.\/assets\/forest-bg-rain\.jpg\?v=\d{12}'\) !important/, '비 화면 배경(숲 판)이 사라졌다');
  assert.match(html, /background-image:url\('\.\/assets\/forest-bg-snow\.jpg\?v=\d{12}'\) !important/, '눈 화면 배경(숲 판)이 사라졌다');
  /* 범례 자체는 그대로 pointer-events:none — 버튼은 범례 안에 붙는다 */
  assert.match(html, /\.state-legend\{[^}]*pointer-events:none/, '범례가 클릭을 받게 바뀌었다');
  assert.match(html, /html\.worker-zone-only \.state-legend,/, '?zone= 작업자 화면에서 범례를 숨기는 규칙이 없다');
  const js = jsBlock('jisu-map-style-js');
  assert.ok(js, 'jisu-map-style-js 블록이 없다');
  assert.match(js, /var KEY='jisu-map-style'/, '저장 키가 다르다');
  assert.match(js, /localStorage\.setItem\(KEY,v\)/, '선택이 localStorage 에 저장되지 않는다');
  assert.match(js, /btn\.id='jisuMapStyleBtn'/, '버튼 id 가 다르다');
  assert.match(js, /querySelector\('#mapStage \.state-legend'\)/, '범례를 찾지 않는다');
  assert.match(js, /btn\.className\s*=\s*'map-switch-chip'/, '버튼 클래스(map-switch-chip)가 없다');
  /* 범례 맨 앞에 둔다 — 오른쪽 끝은 폰 하단 앱 설치 배너(z 2147483400)가 덮어 클릭이 새는 자리(1920·1366 실측) */
  assert.match(js, /lg\.insertBefore\(btn, lg\.firstChild\)/, '전환 버튼을 범례 맨 앞에 넣지 않는다');
  assert.match(css, /order:\s*-1/, '범례 flex 줄에서 버튼을 맨 앞으로 보내는 규칙이 없다');
});

test('⑤ 빌드 꼬리표 — index·sw·login-gate·매니페스트가 이번 빌드다', () => {
  assert.match(sw, new RegExp('jisu-sw ' + BUILD), 'sw.js 머리말이 이번 빌드가 아니다');
  ['login-gate.js', 'manifest.webmanifest', 'manifest-outbound.webmanifest'].forEach(n => {
    const s = fs.readFileSync(path.join(ROOT, n), 'utf8');
    assert.ok(s.includes(BUILD), n + ' 이 이번 빌드가 아니다');
  });
});

/* ── ③ 실제 화면(jsdom) ─────────────────────────────────────────────────── */
async function loadPage({ seed, url = 'https://jisu.test/POSCO-M/JISU/index.html' } = {}) {
  const errors = [];
  const vc = new VirtualConsole();
  const envOnly = m => /Not implemented: HTMLCanvasElement\.prototype\.getContext/.test(m);
  vc.on('jsdomError', e => { const m = String(e.message || e); if (!envOnly(m)) errors.push('jsdom: ' + m.slice(0, 200)); });
  vc.on('error', (...a) => errors.push('error: ' + a.map(String).join(' ').slice(0, 200)));
  const fidb = require('fake-indexeddb');
  const fake = makeFakeFirebase();
  const dom = new JSDOM(html, {
    url, runScripts: 'dangerously', pretendToBeVisual: true, virtualConsole: vc,
    beforeParse(w) {
      quietWindow.install(w);
      w.firebase = fake.firebase;
      w.indexedDB = fidb.indexedDB;
      ['IDBKeyRange', 'IDBObjectStore', 'IDBIndex', 'IDBCursor', 'IDBCursorWithValue', 'IDBDatabase', 'IDBTransaction', 'IDBRequest', 'IDBOpenDBRequest', 'IDBFactory', 'IDBVersionChangeEvent'].forEach(n => { if (fidb[n]) w[n] = fidb[n]; });
      w.alert = () => {}; w.confirm = () => true;
      w.matchMedia = w.matchMedia || (() => ({ matches: false, addListener() {}, removeListener() {}, addEventListener() {}, removeEventListener() {} }));
      w.ResizeObserver = w.ResizeObserver || class { observe() {} unobserve() {} disconnect() {} };
      w.IntersectionObserver = w.IntersectionObserver || class { observe() {} unobserve() {} disconnect() {} };
      w.scrollTo = () => {};
      w.fetch = () => Promise.resolve({ ok: true, json: () => Promise.resolve({}), text: () => Promise.resolve('') });
      Object.entries(seed || {}).forEach(([k, v]) => w.localStorage.setItem(k, v));
    }
  });
  await sleep(1400);
  return { w: dom.window, dom, errors };
}

if (typeof test.after === 'function') test.after(async () => { await sleep(1500); quietWindow.closeAll(); await sleep(300); });

const mapSrc = w => (w.document.querySelector('#mapStage > img.map-bg') || {}).getAttribute
  ? w.document.querySelector('#mapStage > img.map-bg').getAttribute('src') : '';
const styleAttr = w => w.document.documentElement.getAttribute('data-map-style');
const btn = w => w.document.getElementById('jisuMapStyleBtn');

test('⑥ 처음 들어오면 1안(마법공학) · 버튼은 범례 안에서 "지도 1안 → 2안" · 누르면 2안(기존)으로 즉시 전환 · 다시 누르면 1안', async () => {
  const p = await loadPage();
  const w = p.w;
  try {
    assert.deepEqual(p.errors, [], 'JS 오류: ' + p.errors.join(' | '));
    assert.equal(styleAttr(w), '1', '기본이 1안이 아니다: ' + styleAttr(w));
    assert.ok(mapSrc(w).includes('plant-map-hextech.webp?v=' + BUILD), '처음 지도가 마법공학이 아니다: ' + mapSrc(w));
    assert.equal(w.localStorage.getItem(KEY), null, '저장값이 없는데 선택이 기록됐다');

    const b = btn(w);
    assert.ok(b, '전환 버튼이 없다');
    assert.equal(b.tagName, 'BUTTON', '버튼 요소가 아니다');
    assert.ok(b.closest('.state-legend') !== null || (b.parentNode && /state-legend/.test(b.parentNode.className)),
      '버튼이 하단 상태 범례 옆(안)에 있지 않다: ' + (b.parentNode && b.parentNode.className));
    assert.ok(/지도\s*1안/.test(b.textContent) && /2안/.test(b.textContent), '버튼 문구가 "지도 1안 → 2안" 이 아니다: ' + b.textContent);
    assert.equal(b.getAttribute('aria-pressed'), 'true');
    assert.match(b.getAttribute('aria-label'), /2안/, '버튼 설명에 전환 대상이 없다');

    b.click();
    await sleep(60);
    assert.ok(mapSrc(w).includes('assets/plant-map.webp?v=' + BUILD), '한 번 눌렀는데 2안 지도가 아니다: ' + mapSrc(w));
    assert.equal(w.localStorage.getItem(KEY), '2', '선택(2안)이 저장되지 않았다');
    assert.equal(styleAttr(w), '2');
    assert.ok(/지도\s*2안/.test(btn(w).textContent), '버튼 문구가 2안으로 바뀌지 않았다: ' + btn(w).textContent);
    assert.equal(btn(w).getAttribute('aria-pressed'), 'false');

    btn(w).click();
    await sleep(60);
    assert.ok(mapSrc(w).includes('plant-map-hextech.webp?v=' + BUILD), '다시 눌렀는데 1안으로 돌아오지 않는다: ' + mapSrc(w));
    assert.equal(w.localStorage.getItem(KEY), '1', '1안 선택이 저장되지 않았다');
    assert.equal(styleAttr(w), '1');
  } finally {
    quietWindow.stop(w);
  }
});

test('⑦ 새로고침해도 고른 지도가 유지된다 — 저장값 2안이면 첫 그림부터 기존 지도', async () => {
  const p = await loadPage({ seed: { [KEY]: '2' } });
  const w = p.w;
  try {
    assert.deepEqual(p.errors, [], 'JS 오류: ' + p.errors.join(' | '));
    assert.equal(styleAttr(w), '2', '저장된 2안이 html 에 반영되지 않았다');
    assert.ok(mapSrc(w).includes('assets/plant-map.webp?v=' + BUILD) && !mapSrc(w).includes('hextech'),
      '새로고침 뒤 지도가 2안이 아니다: ' + mapSrc(w));
    assert.ok(/지도\s*2안/.test(btn(w).textContent), '버튼이 2안 상태를 보여주지 않는다: ' + btn(w).textContent);
  } finally {
    quietWindow.stop(w);
  }
});

test('⑧ 날씨 연동 — 1안은 날씨별 진짜 그림(설경·빗속) · 2안은 기존 비·눈 사진', async () => {
  const a = await loadPage({ url: 'https://jisu.test/POSCO-M/JISU/index.html?weather=snow' });
  try {
    assert.deepEqual(a.errors, [], 'JS 오류(1안 눈): ' + a.errors.join(' | '));
    assert.equal(a.w.jisuWeatherFx.state(), 'snow');
    assert.ok(mapSrc(a.w).includes('plant-map-hextech-snow.webp?v=20261225snow'), '1안 눈인데 진짜 설경 지도가 아니다: ' + mapSrc(a.w));
    assert.ok(a.w.document.getElementById('mapStage').classList.contains('weather-snow'), '눈 효과 클래스가 없다');
  } finally { quietWindow.stop(a.w); }

  const ar = await loadPage({ url: 'https://jisu.test/POSCO-M/JISU/index.html?weather=rain' });
  try {
    assert.deepEqual(ar.errors, [], 'JS 오류(1안 비): ' + ar.errors.join(' | '));
    assert.equal(ar.w.jisuWeatherFx.state(), 'rain');
    assert.ok(mapSrc(ar.w).includes('plant-map-hextech-rain.webp?v=20261225rain'), '1안 비인데 진짜 빗속 지도가 아니다: ' + mapSrc(ar.w));
  } finally { quietWindow.stop(ar.w); }

  const b = await loadPage({ seed: { [KEY]: '2' }, url: 'https://jisu.test/POSCO-M/JISU/index.html?weather=snow' });
  try {
    assert.deepEqual(b.errors, [], 'JS 오류(2안 눈): ' + b.errors.join(' | '));
    assert.ok(mapSrc(b.w).includes('plant-map-snow.webp?v=' + BUILD), '2안 눈인데 기존 눈 지도가 아니다: ' + mapSrc(b.w));
  } finally { quietWindow.stop(b.w); }

  const c = await loadPage({ seed: { [KEY]: '2' }, url: 'https://jisu.test/POSCO-M/JISU/index.html?weather=rain' });
  try {
    assert.ok(mapSrc(c.w).includes('plant-map-rain.webp?v=' + BUILD), '2안 비인데 기존 비 지도가 아니다: ' + mapSrc(c.w));
  } finally { quietWindow.stop(c.w); }
});

test('⑨ 작업자 화면(?zone=)은 지도·범례·전환 버튼을 그리지 않는다', async () => {
  const p = await loadPage({ url: 'https://jisu.test/POSCO-M/JISU/index.html?zone=outbound' });
  const w = p.w;
  try {
    const root = w.document.documentElement;
    const zoneOnly = root.classList.contains('worker-zone-only') || w.document.body.classList.contains('worker-zone-only');
    assert.ok(zoneOnly, '?zone= 인데 작업자 전용 화면이 아니다');
    /* 버튼은 범례 안에 있으므로 범례가 숨는 규칙(html.worker-zone-only .state-legend{display:none})을 그대로 따른다 */
    assert.ok(html.includes('html.worker-zone-only .state-legend,'), '작업자 화면 범례 숨김 규칙이 없다');
    assert.ok(html.includes('html.worker-zone-only .map-stage > img'), '작업자 화면 지도 숨김 규칙이 없다');
  } finally {
    quietWindow.stop(w);
  }
});
