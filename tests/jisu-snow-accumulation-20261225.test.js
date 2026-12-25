// 실행: node --test tests/jisu-snow-accumulation-20261225.test.js
// 2026-12-25 수뽕 님 "바닥에 눈쌓이는것만 추가로 적용해줘" → 같은 날 "지붕에도 적용해야지" + "현실감있게" 범위 확장.
//  ① 정적 사양 — #mapStage 안 SVG 적설 레이어(지도 사진 바로 다음 · z 2 · pointer-events:none) ·
//     바닥(야드·도로·주차장·통로) 패치 · 바퀴 자국 마스크 · Night 톤 보정 ·
//     data-snow-disabled 롤백 · reduced-motion 전환 없음 · 작업자 구역 숨김
//  ①-b 주변 나무(#jisuSnowTrees) · 건물 지붕/채광창(#jisuSnowRoofs) 적설 — 2안용 정밀 RGBA 텍스처(에셋 2장) ·
//     적설량(--snow-deep) 지연 연동 · 1안은 진짜 설경 지도 이미지로 대체(SVG 레이어 숨김) · 롤백/override 연동
//  ①-c 2026-12-25 4차 — 1안 진짜 설경·빗속 교체: photoOf 1안 snow/rain/clear · 바깥 숲 4장 · preload ·
//     data-snow-disabled 롤백(맑은 1안 지도·숲) · 2안 기존 3종 유지 · 비 연출(조명·색온도·비네팅·번개·빗줄기) 유지
//  ② 레이어 계층 — 지도(1) < 적설(2) < 비 조명(3) < 날씨 캔버스(4) < 동 표시(15)·구역 버튼(25), 범례(30/데스크탑 5)보다 아래
//  ③ window.JisuSnow 상태 머신 — 쌓임(25분·snowRate) / 녹음(45분) / override 4단계 / localStorage / 새로고침 해빙 /
//     hidden 절전 / reduced-motion / 기존 updateSnowParticles 훅
//  ④ 실시간 날씨 연동 — apply('snow') · met.no(symbol_code+precipitation_amount) · wttr.in(stateOfWwo) 확인값만 연결
//  ⑤ 지도 1안↔2안 전환 뒤에도 적설 레이어·적설량이 그대로 유지된다
// jsdom + 가짜 Firebase + 가짜 IndexedDB — 운영 DB·푸시 서버로 나가지 않는다.
'use strict';
const fs = require('fs');
const path = require('path');
const assert = require('assert/strict');
const { test } = require('node:test');
const { JSDOM, VirtualConsole } = require('jsdom');
const quietWindow = require('./integration/quiet-window');
const { makeFakeFirebase } = require('./integration/fakefb');
const fidb = require('fake-indexeddb');

const ROOT = path.join(__dirname, '..', 'JISU');
const html = fs.readFileSync(path.join(ROOT, 'index.html'), 'utf8');
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const cssBlock = (id) => (html.match(new RegExp('<style id="' + id + '">([\\s\\S]*?)</style>')) || [])[1] || '';

const SNOW_CSS = cssBlock('jisu-snow-accumulation-css');
const CTRL_JS = (html.match(/<script id="jisu-snow-accumulation-js">([\s\S]*?)<\/script>/) || [])[1] || '';
const SNOW_SVG = (html.match(/<svg id="jisuSnowOverlay"[\s\S]*?<\/svg>/) || [])[0] || '';
const WEATHER_JS = (html.match(/<script>\s*\/\* ══ 실시간 날씨 효과[\s\S]*?<\/script>/) || [])[0] || '';

/* ── 가짜 시계·최소 DOM 으로 컨트롤러만 단독 실행 ─────────────────────────── */
const ctrlDoms = [];
function loadController(opts) {
  opts = opts || {};
  const T0 = opts.now || 1766640000000;
  const clock = { t: T0 };
  const vc = new VirtualConsole();
  const errs = [];
  vc.on('jsdomError', (e) => errs.push(String(e.message || e).slice(0, 200)));
  const dom = new JSDOM('<!doctype html><html><body><div class="map-stage" id="mapStage"></div></body></html>', {
    url: 'https://jisu.test/POSCO-M/JISU/index.html',
    runScripts: 'outside-only', pretendToBeVisual: true, virtualConsole: vc
  });
  const w = dom.window;
  quietWindow.install(w);
  w.Date.now = () => clock.t;
  w.matchMedia = () => ({
    matches: !!opts.reduce,
    addEventListener() {}, removeEventListener() {}, addListener() {}, removeListener() {}
  });
  if (opts.saved !== undefined) {
    w.localStorage.setItem('jisu_snow_accumulation_v1', JSON.stringify(opts.saved));
  }
  if (opts.particles) {
    w.updateSnowParticles = (info) => { opts.particles.push(info); };
  }
  const doc = w.document;
  if (opts.hidden) {
    let hid = true;
    Object.defineProperty(doc, 'hidden', { configurable: true, get: () => hid });
    doc.__setHidden = (v) => { hid = !!v; };
  }
  w.eval(CTRL_JS);
  ctrlDoms.push(dom);
  const stage = doc.getElementById('mapStage');
  const tick = (ms) => {
    clock.t += ms;
    doc.dispatchEvent(new w.Event('visibilitychange'));
  };
  return { dom, w, doc, stage, clock, errs, tick };
}

function stopCtrl(c) {
  try { if (c.w.JisuSnow && c.w.JisuSnow.stop) c.w.JisuSnow.stop(); } catch (_) {}
  try { quietWindow.stop(c.w); } catch (_) {}
}

/* ── ① 정적 사양 ───────────────────────────────────────────────────────────── */
test('① 적설 CSS — z 2 · pointer-events:none · opacity=--snow-level · Night 보정 · 롤백 · reduced-motion', () => {
  assert.ok(SNOW_CSS.length > 400, 'jisu-snow-accumulation-css 스타일 블록이 없다');
  const layer = (SNOW_CSS.match(/#mapStage > \.jisu-snow-layer\{[\s\S]*?\}/) || [])[0] || '';
  assert.match(layer, /position:absolute; inset:0; z-index:2;/, '레이어가 mapStage 안 absolute z 2 가 아니다');
  assert.match(layer, /pointer-events:none;/, '적설 레이어가 클릭을 받는다');
  assert.match(layer, /opacity:calc\(var\(--snow-level, 0\) \* 0\.66\);/, '적설량(--snow-level)과 opacity(자연스러운 최대치 0.66)가 연결되지 않았다');
  assert.match(layer, /transition: opacity 1\.2s ease, filter \.8s ease;/, '부드러운 전환(1.2s)이 없다');
  // 이 블록의 모든 z-index 는 2 이하 — 버튼(25)·동 표시(15)·범례(30/5)·Step 6 캔버스보다 아래
  const zs = [...SNOW_CSS.matchAll(/z-index:\s*(-?\d+)/g)].map((m) => Number(m[1]));
  assert.ok(zs.length >= 1 && zs.every((z) => z <= 2), '적설 CSS 에 z-index>2 가 있다: ' + zs.join(','));
  // Night 테마(이 대시보드의 실제 야간 클래스 ib-night-glow) 미세 톤 보정
  assert.match(SNOW_CSS, /html\.ib-night-glow #mapStage > \.jisu-snow-layer[\s\S]{0,260}?filter: brightness\(0\.80\) saturate\(0\.86\) hue-rotate\(-10deg\);/,
    'Night 테마 적설 톤 보정(brightness .80 · saturate .86 · 푸른 기운 hue-rotate -10deg)이 없다');
  // 1줄 롤백 — 루트/body/스테이지
  assert.match(SNOW_CSS, /html\[data-snow-disabled="true"\] #mapStage > \.jisu-snow-layer,/, '루트 롤백 셀렉터가 없다');
  assert.match(SNOW_CSS, /#mapStage\[data-snow-disabled="true"\] > \.jisu-snow-layer\{ display:none !important; \}/, '스테이지 롤백 셀렉터가 없다');
  // reduced-motion — 전환 없음
  const rm = SNOW_CSS.indexOf('@media (prefers-reduced-motion: reduce){');
  assert.ok(rm > 0, 'reduced-motion 미디어 쿼리가 없다');
  assert.match(SNOW_CSS.slice(rm, rm + 400), /transition:none !important;/, 'reduced-motion 에서 전환이 꺼지지 않는다');
  // 작업자 구역(?zone=)은 기존 날씨 효과처럼 숨김
  assert.match(SNOW_CSS, /html\.worker-zone-only #mapStage > \.jisu-snow-layer\{ display:none !important; \}/, '작업자 구역 숨김이 없다');
  // 단계 그룹(cap/dust) 도 --snow-level 계열 변수와 연결
  assert.match(SNOW_CSS, /#mapStage \.jisu-snow-cap\{ opacity:var\(--snow-deep,/, '두터운 덧판(cap)이 --snow-deep 과 연결되지 않았다');
  assert.match(SNOW_CSS, /#mapStage \.jisu-snow-dust\{ opacity:var\(--snow-dust,/, '첫 눈(dust)이 --snow-dust 와 연결되지 않았다');
});

test('② 적설 SVG — #mapStage 안 지도 사진 바로 다음 · 바닥 패치 · 바퀴 자국 마스크 (3차 나무/지붕은 ⑪)', () => {
  assert.ok(SNOW_SVG.length > 3000, 'jisuSnowOverlay SVG 가 없다');
  const stageStart = html.indexOf('<div class="map-stage" id="mapStage">');
  const iImg = html.indexOf('class="map-bg"', stageStart);
  const iSnow = html.indexOf('<svg id="jisuSnowOverlay"', stageStart);
  const iAtmo = html.indexOf('<div class="atmo-overlay" id="mapAtmo"', stageStart);
  const iCanvas = html.indexOf('id="weatherFx"', stageStart);
  assert.ok(iImg > 0 && iImg < iSnow && iSnow < iAtmo && iAtmo < iCanvas, '지도 사진 → 적설 SVG → 대기 → 날씨 캔버스 순서가 아니다');
  assert.ok(iSnow < html.indexOf('id="step6DentSvg"', stageStart), '적설 SVG 가 Step 6 함몰 필터보다 뒤에 있다');
  assert.match(SNOW_SVG, /class="jisu-snow-layer jisu-snow-svg"/, '적설 SVG 에 jisu-snow-layer 클래스가 없다');
  assert.match(SNOW_SVG, /viewBox="0 0 2048 1143"/, '지도 스테이지 비율(2048/1143) viewBox 가 아니다');
  assert.match(SNOW_SVG, /preserveAspectRatio="none"/, '스테이지에 꽉 채우지 않는다');
  assert.match(SNOW_SVG, /aria-hidden="true"/, '장식 요소에 aria-hidden 이 없다');
  // 구성 그룹 — 3차(2026-12-25)로 나무/지붕 그룹은 #jisuSnowTrees·#jisuSnowRoofs 로 추가됐고 ⑪ 에서 검증한다
  assert.ok(!/jisuRoofEdges|jisuSkylightFrost/.test(SNOW_SVG), '옛 가이드의 지붕 능선/채광창 서리 그리기 그룹이 그대로 들어갔다');
  assert.match(SNOW_SVG, /<g class="jisu-snow-ground" mask="url\(#jisuSnowGroundMask\)"/, '바닥 기본 적설 그룹이 없다');
  assert.match(SNOW_SVG, /<g class="jisu-snow-cap" mask="url\(#jisuSnowGroundMask\)"/, '두터운 덧판(cap) 그룹이 없다');
  assert.match(SNOW_SVG, /<g class="jisu-snow-dust"/, '첫 눈(dust) 그룹이 없다');
  // 실제 지도 좌표 패치 — 야드·도로·주차장·통로
  ['yard', 'bottomLeft', 'bottomCenter', 'bottomRight', 'topRoad', 'leftRoad', 'rightRoad', 'midAlley'].forEach((k) => {
    assert.ok(SNOW_SVG.includes('id="jisuSnowGround-' + k + '"'), '바닥 패치 누락: ' + k);
  });
  // 마스크: 바퀴 자국(검은 스트로크) + 자재 더미(회색) 절감
  const mask = (SNOW_SVG.match(/<mask id="jisuSnowGroundMask"[\s\S]*?<\/mask>/) || [])[0] || '';
  assert.ok(mask.length > 200, '바퀴 자국 마스크가 없다');
  assert.match(mask, /<rect x="0" y="0" width="2048" height="1143" fill="#ffffff"\/>/, '마스크 기본(전체 표시)이 없다');
  assert.match(mask, /stroke="#000000"/, '바퀴 자국(투명 절삭) 스트로크가 없다');
  assert.match(mask, /fill="#8c8c8c"/, '자재 더미 부분 절감(회색)이 없다');
  assert.ok((mask.match(/stroke-width="/g) || []).length >= 3, '바퀴 자국 경로가 너무 적다');
  // 모든 좌표가 스테이지 안(0..2048 × 0..1143)
  const ds = [...SNOW_SVG.matchAll(/ d="([^"]+)"/g)].map((m) => m[1]);
  assert.ok(ds.length >= 15, '패스 수가 너무 적다: ' + ds.length);
  const nums = [...SNOW_SVG.matchAll(/ d="M([^"]+)"/g)].flatMap((m) => (m[1].match(/-?\d+(\.\d+)?/g) || []).map(Number));
  // Catmull-Rom 곡선 제어점이 가장자리 밖으로 1% 안팎 넘칠 수 있다(SVG 레이어 overflow:hidden 이 잘라냄)
  assert.ok(nums.every((n) => n >= -30 && n <= 2078), 'viewBox 밖 좌표가 있다');
  assert.ok(ds.every((d) => d.startsWith('M')), '패스가 M 으로 시작하지 않는다');
});

test('③ 레이어 계층 — 기존 지도(1)·날씨(4·5)·배지(15)·버튼(25)·범례보다 아래', () => {
  assert.match(html, /\.map-stage > img\.map-bg\{ position: relative; z-index: 1; \}/, '기본 지도 z 1 규칙이 바뀌었다');
  assert.match(html, /\.map-stage > \.weather-fx\{[\s\S]*?pointer-events: none; z-index: 4;/, '기존 날씨 캔버스 z 4 규칙이 바뀌었다');
  assert.match(html, /\.map-stage > \.lightning-flash\{[\s\S]*?pointer-events: none; z-index: 5;/, '번개 z 5 규칙이 바뀌었다');
  assert.match(html, /\.hotspot-wrapper \{[\s\S]{0,80}?z-index:\s*25;/, '구역 버튼 z 25 기준이 바뀌었다');
  assert.match(html, /\.state-legend\{position:absolute;[^}]*z-index:30;/, '범례 z 30 기준이 바뀌었다');
  assert.match(html, /#mapStage \.state-legend\{[\s\S]{0,600}?z-index:5 !important;/, '데스크탑 범례 z 5 규칙이 바뀌었다');
  const layer = (SNOW_CSS.match(/#mapStage > \.jisu-snow-layer\{[\s\S]*?\}/) || [])[0] || '';
  const z = Number((layer.match(/z-index:(\d+)/) || [])[1]);
  assert.ok(z === 2 && z > 1 && z < 4, '적설 레이어 z-index 가 지도 위·날씨 캔버스 아래(z 2)가 아니다: ' + z);
  // #mapStage 자체에 isolation 을 새로 주지 않는다(is-open 핫스팟 z 70 → 사이드바 z 50 겹침 보존)
  assert.ok(!/#mapStage\s*\{[^}]*isolation/.test(html), '#mapStage 에 isolation 이 추가됐다');
});

test('④ 컨트롤러·날씨 연동 정적 사양 — 키·기본 시간·API·확인 필드만', () => {
  assert.ok(CTRL_JS.length > 2000, 'jisu-snow-accumulation-js 스크립트가 없다');
  assert.ok(html.indexOf('id="jisu-snow-accumulation-js"') < html.indexOf('/* ══ 실시간 날씨 효과'), '컨트롤러가 날씨 스크립트보다 먼저 로드되지 않는다');
  assert.match(CTRL_JS, /STORAGE_KEY = 'jisu_snow_accumulation_v1'/, 'localStorage 키가 가이드와 다르다');
  assert.match(CTRL_JS, /accumulateMinutes: 25/, '쌓임 기본 25분이 아니다');
  assert.match(CTRL_JS, /meltMinutes: 45/, '녹음 기본 45분이 아니다');
  assert.match(CTRL_JS, /VALID_OVERRIDES = \{ auto: 1, '0': 1, '0\.35': 1, '0\.7': 1, '1': 1 \}/, 'override 단계가 가이드와 다르다');
  ['setWeather', 'setOverride', 'getState', 'start', 'stop'].forEach((k) => {
    assert.ok(new RegExp('\\b' + k + '\\s*:').test(CTRL_JS), 'JisuSnow.' + k + ' 공개 API 가 없다');
  });
  assert.match(CTRL_JS, /if \(doc && doc\.hidden\) return;/, 'document.hidden 절전 처리가 없다');
  assert.match(CTRL_JS, /prefers-reduced-motion: reduce/, 'reduced-motion 확인이 없다');
  assert.match(CTRL_JS, /visibilitychange/, 'visibilitychange 복귀 보정이 없다');
  // 날씨 스크립트 → JisuSnow (확인된 상태만)
  assert.ok(WEATHER_JS.length > 5000, '날씨 스크립트를 찾지 못했다');
  assert.match(WEATHER_JS, /window\.JisuSnow\.setWeather\(\{ isSnowing: next==='snow', snowRate: next==='snow' \? snowRateFromMm\(lastSnowMm\) : 0 \}\);/,
    'apply() 가 JisuSnow.setWeather 로 확인된 날씨 상태를 넘기지 않는다');
  assert.match(WEATHER_JS, /if\(code\.indexOf\('snow'\)>=0\|\|code\.indexOf\('sleet'\)>=0\)\{ lastSnowMm=mm; return 'snow'; \}/, 'met.no 확인 필드(symbol_code·precipitation_amount)가 연결되지 않았다');
  assert.match(WEATHER_JS, /if\(kind==='snow'\) lastSnowMm=mm;/, 'wttr.in 확인 강수량이 연결되지 않았다');
  // 새 강설 효과(별도 캔버스/파티클)를 만들지 않는다 — 기존 #weatherFx 하나뿐
  assert.equal((html.match(/id="weatherFx"/g) || []).length, 1, '날씨 캔버스가 복제됐다');
  assert.equal((html.match(/class="weather-fx"/g) || []).length, 1, 'weather-fx 캔버스가 복제됐다');
  assert.ok(!/jisuSnowCanvas|jisu-snow-canvas/.test(html), '두 번째 눈발 캔버스가 추가됐다');
});

/* ── ③ 상태 머신 (최소 DOM · 가짜 시계) ───────────────────────────────────── */
test('⑤ 쌓임 — 눈(rate 1.0) 25분에 0→1, dt 는 120초 상한, override 중엔 자동 변화 없음', () => {
  const c = loadController({ now: 1766640000000, saved: { level: 0, override: 'auto', updatedAt: 1766640000000 } });
  const S = c.w.JisuSnow;
  assert.ok(S && typeof S.getState === 'function', 'JisuSnow 가 없다');
  S.setWeather({ isSnowing: true, snowRate: 1.0 });
  assert.equal(S.getState().isSnowing, true);
  assert.equal(S.getState().phase, 'accumulating');
  // 1시간을 건너뛰어도 step 의 dt 상한(120초): 120/1500 = 0.08
  c.tick(3600 * 1000);
  assert.ok(Math.abs(S.getState().level - 0.08) < 0.002, 'dt 상한 120초 보정이 아니다: ' + S.getState().level);
  // 남은 1380초 = 11.5틱 → 12틱 더 → 1.0 포화
  for (let i = 0; i < 12; i++) c.tick(120 * 1000);
  assert.ok(Math.abs(S.getState().level - 1) < 1e-6, '30분 눈인데 1.0 이 되지 않았다: ' + S.getState().level);
  assert.equal(c.stage.dataset.snowPhase, 'accumulating');
  assert.equal(c.stage.style.getPropertyValue('--snow-level'), '1.000');
  // override 중에는 자동 쌓임/녹음 없음
  S.setOverride('0.7');
  const lv = S.getState().level;
  c.tick(120 * 1000);
  assert.equal(S.getState().level, lv, 'override 중에 자동 적설량이 변했다');
  // 약한 눈(rate 0.3)은 더 천천히
  S.setOverride('auto'); S.setWeather({ isSnowing: true, snowRate: 0.3 });
  S.stop();
  assert.equal(c.errs.length, 0, '컨트롤러 오류: ' + c.errs.join(' | '));
  stopCtrl(c);
});

test('⑥ 녹음 — 눈 그침 후 45분에 1→0, 새로고침 뒤 경과 시간만큼 자동 해빙', () => {
  const T = 1766640000000;
  const c = loadController({ now: T, saved: { level: 1, override: 'auto', updatedAt: T } });
  const S = c.w.JisuSnow;
  S.setWeather({ isSnowing: false, snowRate: 0 });
  assert.equal(S.getState().phase, 'melting');
  // 22틱 × 120초 = 2640초 (45분=2700초) → 0.022 남음
  for (let i = 0; i < 22; i++) c.tick(120 * 1000);
  const lv = S.getState().level;
  assert.ok(lv > 0 && lv < 0.03, '녹음 속도가 45분 기준이 아니다: ' + lv);
  c.tick(120 * 1000);
  assert.equal(S.getState().level, 0, '45분 뒤 완전히 녹지 않았다');
  assert.equal(c.stage.dataset.snowPhase, 'clear');

  // 새로고침: 20분 지난 level 1 → 1 - 1200/2700 = 0.5556
  const c2 = loadController({ now: T, saved: { level: 1, override: 'auto', updatedAt: T - 20 * 60 * 1000 } });
  const st2 = c2.w.JisuSnow.getState();
  assert.ok(Math.abs(st2.level - (1 - 1200 / 2700)) < 0.003, '새로고침 해빙(20분) 계산이 다르다: ' + st2.level);
  assert.equal(st2.phase, 'melting');
  // 새로고침: 45분 지났으면 0
  const c3 = loadController({ now: T, saved: { level: 1, override: 'auto', updatedAt: T - 45 * 60 * 1000 } });
  assert.equal(c3.w.JisuSnow.getState().level, 0, '45분 지난 잔설이 남아 있다');
  assert.equal(c3.w.JisuSnow.getState().phase, 'clear');
  assert.equal(c3.stage.style.getPropertyValue('--snow-level'), '0.000');
  // 새로고침: 저장 override '0.7' 은 그대로 복원(manual)
  const c4 = loadController({ now: T, saved: { level: 0.2, override: '0.7', updatedAt: T - 99 * 60 * 1000 } });
  assert.equal(c4.w.JisuSnow.getState().override, '0.7');
  assert.equal(c4.w.JisuSnow.getState().effectiveLevel, 0.7);
  assert.equal(c4.stage.dataset.snowPhase, 'manual');
  [c, c2, c3, c4].forEach(stopCtrl);
});

test('⑦ setOverride — 0 / 0.35 / 0.7 / 1 단계별 --snow-level·--snow-deep·localStorage·기존 훅', () => {
  const T = 1766640000000;
  const particles = [];
  const c = loadController({ now: T, saved: { level: 0, override: 'auto', updatedAt: T }, particles });
  const S = c.w.JisuSnow;
  const expectDeep = (l) => Math.max(0, Math.min(1, (l - 22 / 100) / 0.78)).toFixed(3);
  for (const v of ['0', '0.35', '0.7', '1']) {
    const ret = S.setOverride(v);
    assert.equal(ret, v, 'setOverride 반환값');
    const st = S.getState();
    assert.equal(st.override, v);
    assert.equal(st.effectiveLevel, Number(v), 'effectiveLevel(' + v + ')');
    assert.equal(st.phase, 'manual');
    assert.equal(c.stage.style.getPropertyValue('--snow-level'), Number(v).toFixed(3), '--snow-level(' + v + ')');
    assert.equal(c.stage.style.getPropertyValue('--snow-deep'), expectDeep(Number(v)), '--snow-deep(' + v + ')');
    assert.equal(c.stage.dataset.snowPhase, 'manual');
    const saved = JSON.parse(c.w.localStorage.getItem('jisu_snow_accumulation_v1'));
    assert.equal(saved.override, v, 'localStorage override(' + v + ')');
    ['level', 'override', 'lastSnowAt', 'updatedAt'].forEach((k) => assert.ok(k in saved, '저장 키 누락: ' + k));
  }
  // 잘못된 값은 auto 로
  assert.equal(S.setOverride('2'), 'auto');
  assert.equal(S.setOverride('abc'), 'auto');
  assert.equal(S.getState().override, 'auto');
  // 기존 눈발 훅(updateSnowParticles) — 새 강설 효과를 만들지 않고 상태만 알린다
  S.setOverride('0.7');
  const last = particles[particles.length - 1];
  assert.equal(last.enabled, true, 'override>0 인데 enabled 가 false');
  assert.ok(Math.abs(last.accumulation - 0.7) < 1e-6, 'accumulation 전달');
  S.setOverride('0');
  assert.equal(particles[particles.length - 1].enabled, false, 'override 0 인데 enabled 가 true');
  stopCtrl(c);
});

test('⑧ document.hidden 절전 · reduced-motion 표시', () => {
  const T = 1766640000000;
  const c = loadController({ now: T, saved: { level: 0.2, override: 'auto', updatedAt: T }, hidden: true });
  const S = c.w.JisuSnow;
  S.setWeather({ isSnowing: true, snowRate: 1.0 });
  const before = S.getState().level;
  c.tick(120 * 1000);            // hidden 이라 step 이 건너뜀
  assert.equal(S.getState().level, before, '탭이 숨은 동안 적설량이 변했다(절전 위반)');
  c.doc.__setHidden(false);
  c.tick(120 * 1000);            // 복귀 → 120초 보정
  assert.ok(S.getState().level > before, '탭 복귀 뒤 적설량이 보정되지 않았다');

  const c2 = loadController({ now: T, reduce: true, saved: { level: 0.5, override: 'auto', updatedAt: T } });
  assert.equal(c2.stage.dataset.snowReduced, 'true', 'reduced-motion 표시가 없다');
  assert.equal(c2.stage.style.getPropertyValue('--snow-level'), '0.500');
  stopCtrl(c); stopCtrl(c2);
});

/* ── ④ 전체 페이지 통합 (jsdom · 가짜 Firebase · 가짜 fetch) ──────────────── */
function makePage(opts) {
  const T = opts.now || 1766640000000;
  const vc = new VirtualConsole();
  const errs = [];
  vc.on('jsdomError', (e) => errs.push(String(e.message || e).slice(0, 160)));
  const fake = makeFakeFirebase();
  let clockT = T;
  const dom = new JSDOM(html, {
    url: 'https://jisu.test/POSCO-M/JISU/index.html' + (opts.query || ''),
    runScripts: 'dangerously', pretendToBeVisual: true, virtualConsole: vc,
    beforeParse(win) {
      quietWindow.install(win);
      win.Date.now = () => clockT;
      win.firebase = fake.firebase;
      win.indexedDB = fidb.indexedDB;
      win.alert = () => {}; win.confirm = () => true;
      win.matchMedia = win.matchMedia || (() => ({ matches: false, addListener() {}, removeListener() {}, addEventListener() {}, removeEventListener() {} }));
      win.ResizeObserver = win.ResizeObserver || class { observe() {} unobserve() {} disconnect() {} };
      win.HTMLCanvasElement.prototype.getContext = () => null;
      try {
        win.localStorage.setItem('jisu-admin-session-v1', JSON.stringify({ role: 'dev', id: '7777', sid: 'qa-snow', device: 'desktop', at: 1 }));
        win.localStorage.setItem('jisu-user', '김지수');
        win.localStorage.setItem('jisu-auth-users-v1', '{}');
        win.localStorage.setItem('jisu-pwa-install-dismiss-v1', '2026-12-25');
        win.localStorage.setItem('jisu-commands-v1', '[]');
        win.localStorage.setItem('jisu-memos-v1', '[]');
        win.localStorage.setItem('jisu-schedule-v1', '[]');
        win.localStorage.setItem('jisu-inbound-theme-pref', 'day');
        win.sessionStorage.setItem('jisu-auto-excel-asked', '2026-12-25-am');
        if (opts.saved) win.localStorage.setItem('jisu_snow_accumulation_v1', JSON.stringify(opts.saved));
      } catch (_) {}
      if (opts.fetch) win.fetch = opts.fetch(clockT);
      else win.fetch = () => Promise.resolve({ ok: true, json: () => Promise.resolve({}), text: () => Promise.resolve('') });
    }
  });
  dom.__clock = { get: () => clockT, set: (v) => { clockT = v; } };
  return { dom, errs };
}
const liveDoms = [];


test('⑨ ?weather=snow — 1안 진짜 설경 지도·JisuSnow 상태 전달·2안 전환 유지·data-snow-disabled 롤백', async () => {
  const T = 1766640000000;
  const page = makePage({ now: T, query: '?weather=snow', saved: { level: 0, override: 'auto', updatedAt: T } });
  liveDoms.push(page.dom);
  const w = page.dom.window;
  try {
    await sleep(1600);
    const doc = w.document;
    const stage = doc.getElementById('mapStage');
    assert.equal(stage.getAttribute('data-weather'), 'snow', '?weather=snow 가 적용되지 않았다');
    assert.ok(stage.classList.contains('weather-snow'), 'weather-snow 클래스가 없다');
    const S = w.JisuSnow;
    assert.ok(S && S.setWeather, 'window.JisuSnow 가 없다');
    const st = S.getState();
    assert.equal(st.isSnowing, true, '날씨 스크립트가 JisuSnow.setWeather(isSnowing:true) 를 호출하지 않았다');
    assert.ok(Math.abs(st.snowRate - 0.7) < 1e-6, 'override 강제 눈의 기본 강도(0.7)가 아니다: ' + st.snowRate);
    assert.equal(st.phase, 'accumulating');
    assert.equal(stage.dataset.snowPhase, 'accumulating');
    // 1안 눈 = 진짜 설경 지도 이미지 (2026-12-25 4차)
    const img1 = stage.querySelector(':scope > img.map-bg');
    assert.equal(img1.getAttribute('src'), './assets/plant-map-hextech-snow.webp?v=20261225snow',
      '1안 눈 지도가 진짜 설경 이미지가 아니다: ' + img1.getAttribute('src'));
    // 적설 SVG 는 2안 용도로 DOM 에 남아 있고(지도 사진 바로 다음), 1안에서는 CSS 로 숨긴다
    const svg1 = stage.querySelector(':scope > svg.jisu-snow-layer#jisuSnowOverlay');
    assert.ok(svg1, '#mapStage 직계 자식 적설 SVG 가 없다');
    assert.equal(svg1.previousElementSibling.tagName, 'IMG', '적설 SVG 가 지도 사진 바로 다음이 아니다');
    assert.match(SNOW_CSS, /html\[data-map-style="1"\] #mapStage > #jisuSnowOverlay\{ display:none !important; \}/,
      '1안에서 SVG 적설 레이어를 숨기지 않는다');
    // 적설량 override 유지 확인용
    S.setOverride('0.7');
    // 지도 1안 → 2안 전환: 기존 실사 눈 지도 + 적설 SVG 그대로
    const btn = doc.getElementById('jisuMapStyleBtn');
    assert.ok(btn, '지도 전환 버튼이 없다');
    btn.click();
    await sleep(200);
    assert.equal(doc.documentElement.getAttribute('data-map-style'), '2', '지도 2안 전환이 안 됐다');
    assert.equal(img1.getAttribute('src'), './assets/plant-map-snow.webp?v=202612161040', '2안·눈 날씨 사진이 아니다: ' + img1.getAttribute('src'));
    const svg2 = stage.querySelector(':scope > svg.jisu-snow-layer#jisuSnowOverlay');
    assert.ok(svg2 && svg2 === svg1, '지도 전환 뒤 적설 SVG 가 사라지거나 바뀌었다');
    assert.equal(stage.style.getPropertyValue('--snow-level'), '0.700', '지도 전환 뒤 적설량이 초기화됐다');
    // 2안 → 1안 복귀: 다시 진짜 설경 지도
    btn.click();
    await sleep(150);
    assert.equal(doc.documentElement.getAttribute('data-map-style'), '1');
    assert.equal(img1.getAttribute('src'), './assets/plant-map-hextech-snow.webp?v=20261225snow', '1안 복귀 뒤 설경 지도가 아니다');
    assert.ok(stage.querySelector(':scope > svg.jisu-snow-layer#jisuSnowOverlay') === svg1);
    // 1줄 롤백: data-snow-disabled="true" → 눈일 때도 맑은 1안 지도 (스테이지·html 두 위치)
    stage.setAttribute('data-snow-disabled', 'true');
    await sleep(120);
    assert.equal(img1.getAttribute('src'), './assets/plant-map-hextech.webp?v=202612161040', '롤백(스테이지)인데 맑은 1안 지도가 아니다: ' + img1.getAttribute('src'));
    stage.removeAttribute('data-snow-disabled');
    await sleep(120);
    assert.equal(img1.getAttribute('src'), './assets/plant-map-hextech-snow.webp?v=20261225snow', '롤백 해제 뒤 설경 지도로 돌아오지 않았다');
    doc.documentElement.setAttribute('data-snow-disabled', 'true');
    await sleep(120);
    assert.equal(img1.getAttribute('src'), './assets/plant-map-hextech.webp?v=202612161040', '롤백(html)인데 맑은 1안 지도가 아니다');
    doc.documentElement.removeAttribute('data-snow-disabled');
    await sleep(120);
    assert.equal(img1.getAttribute('src'), './assets/plant-map-hextech-snow.webp?v=20261225snow', '롤백(html) 해제 뒤 설경 지도로 돌아오지 않았다');
    assert.equal(page.errs.length, 0, '페이지 오류: ' + page.errs.join(' | '));
  } finally {
    quietWindow.stop(w); w.close();
  }
});

test('⑪ 2안 주변 나무·지붕 적설 SVG · 1안은 진짜 설경 이미지로 대체 · 임시 1안 마스크 정리', async () => {
  // ① 2안용 나무·지붕 그룹이 오버레이 안 바닥 그룹 뒤에 순서대로 있고, 1안용(s1) 마스크는 제거됐다
  const iTrees = SNOW_SVG.indexOf('<g id="jisuSnowTrees" class="jisu-snow-trees" aria-hidden="true">');
  const iRoofs = SNOW_SVG.indexOf('<g id="jisuSnowRoofs" class="jisu-snow-roofs" aria-hidden="true">');
  const iGrain = SNOW_SVG.indexOf('class="jisu-snow-grain"');
  assert.ok(iTrees > iGrain && iRoofs > iTrees, '나무·지붕 그룹이 바닥 적설 그룹 뒤에 순서대로 없다');
  assert.ok(SNOW_SVG.indexOf('</svg>') > iRoofs, '나무·지붕 그룹이 #jisuSnowOverlay 바깥에 있다');
  assert.ok(!/jisu-snow-(trees|roofs)-s1/.test(SNOW_SVG), '1안용 임시 마스크 참조가 SVG 에 남아 있다');
  const treeGroup = (SNOW_SVG.match(/<g id="jisuSnowTrees"[\s\S]*?<\/g>/) || [])[0] || '';
  const roofGroup = (SNOW_SVG.match(/<g id="jisuSnowRoofs"[\s\S]*?<\/g>/) || [])[0] || '';
  for (const [label, g, base] of [['나무', treeGroup, 'jisu-snow-trees'], ['지붕', roofGroup, 'jisu-snow-roofs']]) {
    assert.equal((g.match(/<image /g) || []).length, 1, label + ' 그룹에 2안 텍스처 이미지 1장이 아니다');
    assert.match(g, new RegExp('<image href="\\./assets/' + base + '-s2\\.webp\\?v=20261225" x="0" y="0" width="2048" height="1143" preserveAspectRatio="none"/>'),
      label + ' 2안 이미지 경로·크기·채움 속성');
  }
  // ② 에셋 2장(2안용): 실제 파일 · WebP · 가볍게(각 130KB 미만 · 합 300KB 미만) / 1안용 s1·바깥 숲 텍스처는 삭제
  const assetsDir = path.join(ROOT, 'assets');
  let total = 0;
  for (const f of ['jisu-snow-trees-s2.webp', 'jisu-snow-roofs-s2.webp']) {
    const p = path.join(assetsDir, f);
    assert.ok(fs.existsSync(p), '눈 텍스처 에셋 누락: ' + f);
    const buf = fs.readFileSync(p);
    assert.equal(buf.slice(0, 4).toString('ascii'), 'RIFF', f + ' 가 WebP(RIFF) 가 아니다');
    assert.equal(buf.slice(8, 12).toString('ascii'), 'WEBP', f + ' 가 WebP 가 아니다');
    assert.ok(buf.length > 5000 && buf.length < 130000, f + ' 용량이 비정상: ' + buf.length);
    total += buf.length;
  }
  assert.ok(total < 300000, '눈 텍스처 에셋 합계가 너무 크다: ' + total);
  for (const gone of ['jisu-snow-trees-s1.webp', 'jisu-snow-roofs-s1.webp', 'jisu-snow-outer-s1.webp']) {
    assert.ok(!fs.existsSync(path.join(assetsDir, gone)), '안 쓰는 임시 마스크가 남아 있다: ' + gone);
    assert.ok(!html.includes(gone.slice(0, -'.webp'.length)), '안 쓰는 임시 마스크 참조가 남아 있다: ' + gone);
  }
  // ③ CSS — level 연동(나무/지붕은 --snow-deep) · 1안 SVG 숨김 · reduced-motion · 롤백은 레이어 숨김 상속
  assert.match(SNOW_CSS, /#mapStage \.jisu-snow-trees\{ opacity:calc\(0\.64 \+ 0\.36 \* var\(--snow-deep, 0\)\); transition: opacity 1\.6s ease; \}/, '나무 적설 opacity 가 --snow-deep(level) 와 연결되지 않았다');
  assert.match(SNOW_CSS, /#mapStage \.jisu-snow-roofs\{ opacity:calc\(0\.56 \+ 0\.44 \* var\(--snow-deep, 0\)\); transition: opacity 1\.6s ease; \}/, '지붕 적설 opacity 가 --snow-deep(level) 와 연결되지 않았다');
  assert.match(SNOW_CSS, /#mapStage \.jisu-snow-trees image,\n    #mapStage \.jisu-snow-roofs image\{ pointer-events:none; \}/, '나무/지붕 이미지가 클릭을 받는다');
  assert.match(SNOW_CSS, /html\[data-map-style="1"\] #mapStage > #jisuSnowOverlay\{ display:none !important; \}/, '1안에서 SVG 적설 레이어를 숨기지 않는다');
  assert.ok(!/jisu-snow-for-/.test(SNOW_CSS), '1안·2안 전환용 옛 이미지 토글 규칙이 남아 있다');
  assert.match(SNOW_CSS, /#mapStage > \.jisu-snow-layer,\n      #mapStage \.jisu-snow-trees,\n      #mapStage \.jisu-snow-roofs,\n      #mapStage \.jisu-snow-cap,/, 'reduced-motion 에서 나무/지붕 전환이 꺼지지 않는다');
  assert.match(SNOW_CSS, /#mapStage\[data-snow-disabled="true"\] > \.jisu-snow-layer\{ display:none !important; \}/, '롤백이 레이어 전체(나무/지붕 포함)를 숨기지 않는다');
  // ④ override·level 상태 머신은 그대로 (1안에서도 JisuSnow 는 무해하게 유지)
  const T = 1766640000000;
  const c = loadController({ now: T, saved: { level: 0, override: 'auto', updatedAt: T } });
  try {
    for (const v of ['0', '0.35', '0.7', '1']) {
      c.w.JisuSnow.setOverride(v);
      const deep = Math.max(0, Math.min(1, (Number(v) - 0.22) / 0.78)).toFixed(3);
      assert.equal(c.stage.style.getPropertyValue('--snow-level'), Number(v).toFixed(3), 'override ' + v + ' --snow-level');
      assert.equal(c.stage.style.getPropertyValue('--snow-deep'), deep, 'override ' + v + ' --snow-deep');
      assert.equal(c.stage.dataset.snowPhase, 'manual');
    }
  } finally { stopCtrl(c); }
  // ⑤ 실제 페이지 통합 — override 0.7 · 1안↔2안 전환 · 롤백 속성
  const page = makePage({ now: T, query: '?weather=snow', saved: { level: 0, override: '0.7', updatedAt: T } });
  liveDoms.push(page.dom);
  const w = page.dom.window;
  try {
    await sleep(1500);
    const doc = w.document;
    const stage = doc.getElementById('mapStage');
    const overlay = doc.getElementById('jisuSnowOverlay');
    assert.ok(overlay.querySelector('#jisuSnowTrees.jisu-snow-trees'), '페이지에 #jisuSnowTrees 그룹이 없다');
    assert.ok(overlay.querySelector('#jisuSnowRoofs.jisu-snow-roofs'), '페이지에 #jisuSnowRoofs 그룹이 없다');
    assert.equal(overlay.querySelectorAll('g image').length, 2, '2안 눈 텍스처 이미지가 2장(나무·지붕)이 아니다');
    assert.equal(stage.style.getPropertyValue('--snow-level'), '0.700');
    assert.equal(stage.style.getPropertyValue('--snow-deep'), '0.615');
    w.JisuSnow.setOverride('0');
    assert.equal(stage.style.getPropertyValue('--snow-level'), '0.000');
    stage.setAttribute('data-snow-disabled', 'true');
    assert.equal(stage.getAttribute('data-snow-disabled'), 'true');
    stage.removeAttribute('data-snow-disabled');
    w.JisuSnow.setOverride('0.7');
    const btn = doc.getElementById('jisuMapStyleBtn');
    assert.ok(btn, '지도 전환 버튼이 없다');
    btn.click(); await sleep(200);
    assert.equal(doc.documentElement.getAttribute('data-map-style'), '2', '지도 2안 전환 실패');
    assert.ok(overlay.querySelector('#jisuSnowTrees') && overlay.querySelector('#jisuSnowRoofs'), '지도 전환 뒤 나무/지붕 그룹이 사라졌다');
    assert.equal(overlay.querySelectorAll('g image').length, 2, '지도 전환 뒤 텍스처 이미지가 바뀌었다');
    assert.equal(stage.style.getPropertyValue('--snow-level'), '0.700', '지도 전환 뒤 적설량이 초기화됐다');
    btn.click(); await sleep(150);
    assert.equal(doc.documentElement.getAttribute('data-map-style'), '1');
    assert.equal(page.errs.length, 0, '페이지 오류: ' + page.errs.join(' | '));
  } finally {
    quietWindow.stop(w); w.close();
  }
});

test('⑩ 실시간 날씨(met.no 눈 symbol_code + precipitation_amount) → JisuSnow snowRate', async () => {
  const T = 1766640000000;
  const fetchStub = (clockT) => (url) => {
    const u = String(url);
    if (u.indexOf('api.met.no') >= 0) {
      return Promise.resolve({ ok: true, json: () => Promise.resolve({ properties: { timeseries: [
        { time: new Date(clockT + 60000).toISOString(), data: { next_1_hours: { summary: { symbol_code: 'lightsnow_day' }, details: { precipitation_amount: 1.0 } } } }
      ] } }) });
    }
    return Promise.resolve({ ok: false, json: () => Promise.resolve(null) });
  };
  const page = makePage({ now: T, query: '', saved: { level: 0, override: 'auto', updatedAt: T }, fetch: fetchStub });
  liveDoms.push(page.dom);
  const w = page.dom.window;
  await sleep(1600);
  const stage = w.document.getElementById('mapStage');
  assert.equal(stage.getAttribute('data-weather'), 'snow', 'met.no 눈 응답이 눈 상태로 적용되지 않았다');
  const st = w.JisuSnow.getState();
  assert.equal(st.isSnowing, true);
  // snowRateFromMm(1.0) = 0.3 + 1.0*0.55 = 0.85 — 확인된 precipitation_amount 에서만 계산
  assert.ok(Math.abs(st.snowRate - 0.85) < 1e-6, 'met.no 강수량 1.0mm → snowRate 0.85 가 아니다: ' + st.snowRate);
  assert.equal(page.errs.length, 0, '페이지 오류: ' + page.errs.join(' | '));
  quietWindow.stop(w); w.close();
});

test('⑫ PC 바깥 숲·지도 1안 진짜 설경·빗속 교체 — body::before 전용 · 4장 에셋 · preload · data-weather · 롤백 · 비 연출 유지', async () => {
  const OUTER_CSS = cssBlock('outer-forest-weather-tone-css');
  const FOREST_CSS = cssBlock('forest-hextech-1an-css');
  assert.ok(OUTER_CSS.length > 1500, 'outer-forest-weather-tone-css 스타일 블록이 없다');
  assert.ok(html.indexOf('id="outer-forest-weather-tone-css"') > html.indexOf('id="forest-hextech-1an-css"'), '바깥 숲 톤 CSS 가 1안 숲 규칙 뒤에 있다');
  const rm = OUTER_CSS.indexOf('@media (min-width:901px){');
  assert.ok(rm >= 0, '데스크탑(min-width:901px) 미디어 쿼리 안에 있지 않다');
  assert.ok(!/@media\s*\(max-width/.test(OUTER_CSS), '모바일 미디어 쿼리가 섞였다');
  const SEL_CSS = OUTER_CSS.replace(/\/\*[\s\S]*?\*\//g, '');
  const sels = [...SEL_CSS.matchAll(/([^{}]+)\{/g)].map((m) => m[1].trim()).filter((s) => !s.startsWith('@media'));
  assert.equal(sels.length, 4, '바깥 숲 톤 규칙이 4개(눈 1안·2안 / 비 1안·2안)가 아니다: ' + sels.length);
  for (const s of sels) {
    assert.match(s, /::before$/, '배경 레이어(body::before)가 아닌 선택자가 있다: ' + s.slice(0, 80));
    assert.match(s, /:not\(\.kiosk\)/, '키오스크 제외가 없다');
    assert.match(s, /:not\(\.worker-zone-only\)/, '작업자 구역 제외가 없다');
  }
  const snowSels = sels.filter((s) => /\.weather-snow/.test(s));
  const rainSels = sels.filter((s) => /\.weather-rain/.test(s));
  assert.equal(snowSels.length, 2, '눈 규칙이 1안·2안 2개가 아니다');
  assert.equal(rainSels.length, 2, '비 규칙이 1안·2안 2개가 아니다');
  assert.ok(!/weather-clear|data-weather="clear"/.test(OUTER_CSS), '맑음 상태를 건드리는 규칙이 있다');
  const bodyOf = (sel) => (SEL_CSS.match(new RegExp(sel.replace(/[.*+?^${}()|[\]\\]/g, '\\$&') + '\\{[\\s\\S]*?\\}')) || [])[0] || '';
  // 1안 눈: 진짜 설경 숲 원본(blur 1px·채도 유지) + 옅은 서리 + 롤백 3위치
  const s1 = snowSels.find((s) => s.includes('data-map-style="1"'));
  assert.ok(s1, '1안 눈 규칙이 없다');
  assert.match(s1, /:not\(\[data-snow-disabled="true"\]\)/, 'html data-snow-disabled 롤백이 없다');
  assert.match(s1, /body:not\(\.worker-zone-only\):not\(\[data-snow-disabled="true"\]\)::before/, 'body data-snow-disabled 롤백이 없다');
  assert.match(s1, /:not\(:has\(#mapStage\[data-snow-disabled="true"\]\)\)/, '#mapStage data-snow-disabled 롤백(:has)이 없다');
  const s1body = bodyOf(s1);
  assert.match(s1body, /linear-gradient\(180deg, rgba\(232,245,255,\.08\)/, '옅은 서리 그라데이션이 없다');
  assert.match(s1body, /url\('\.\/assets\/forest-bg-hextech-snow\.webp\?v=20261225snow'\)/, '1안 눈 규칙이 진짜 설경 숲 이미지를 쓰지 않는다');
  assert.ok(!/jisu-snow-outer-s1|saturate\(\.32\)|blur\(3\.5px\)/.test(s1body), '1안 눈 규칙에 옛 회색 필터/임시 텍스처가 남아 있다');
  assert.match(s1body, /filter: blur\(1px\) brightness\(1\.01\) contrast\(1\.01\) saturate\(1\.02\);/, '1안 눈 필터가 원본 설경 톤을 살리지 못한다');
  // 2안 눈: 기존 실사 눈 숲 사진 + 같은 서리
  const s2 = snowSels.find((s) => s.includes('data-map-style="2"'));
  assert.ok(s2, '2안 눈 규칙이 없다');
  const s2body = bodyOf(s2);
  assert.match(s2body, /url\('\.\/assets\/forest-bg-snow\.jpg\?v=202612161040'\)/, '2안 눈 숲 판이 없다');
  assert.match(s2body, /saturate\(\.74\)/, '2안 눈 채도 조정이 없다');
  // 비 1안: 진짜 빗속 숲 + 조금 어둡게(brightness .80 · contrast 1.06) + 슬레이트-블루 비네팅
  const r1 = rainSels.find((s) => s.includes('data-map-style="1"'));
  const r2 = rainSels.find((s) => s.includes('data-map-style="2"'));
  assert.ok(r1 && r2, '비 1안/2안 규칙이 없다');
  const r1body = bodyOf(r1);
  const r2body = bodyOf(r2);
  assert.match(r1body, /url\('\.\/assets\/forest-bg-hextech-rain\.webp\?v=20261225rain'\)/, '비 1안 규칙이 진짜 빗속 숲 이미지를 쓰지 않는다');
  assert.match(r1body, /filter: blur\(1px\) brightness\(\.80\) contrast\(1\.06\) saturate\(\.94\);/, '비 1안 필터(어둡게·대비)가 다르다');
  assert.ok(!/blur\(5px\)|brightness\(\.70\)/.test(r1body), '비 1안에 옛 과한 블러/어두운 필터가 남아 있다');
  assert.match(r2body, /url\('\.\/assets\/forest-bg-rain\.jpg\?v=202612161040'\)/, '비 2안 숲 판이 없다');
  assert.match(r2body, /brightness\(\.88\) contrast\(1\.05\) saturate\(\.80\)/, '비 2안 필터(8b34897)가 바뀌었다');
  // forest-hextech-1an-css: 1안 직접 body 배경도 날씨별 진짜 그림 + 눈 롤백은 맑은 1안 숲
  assert.match(FOREST_CSS, /weather-rain:not\(\.kiosk\):not\(\.worker-zone-only\)[\s\S]{0,200}?forest-bg-hextech-rain\.webp\?v=20261225rain/, '1안 비 직접 배경이 빗속 숲이 아니다');
  assert.match(FOREST_CSS, /weather-snow[\s\S]{0,400}?forest-bg-hextech-snow\.webp\?v=20261225snow/, '1안 눈 직접 배경이 설경 숲이 아니다');
  assert.match(FOREST_CSS, /data-snow-disabled="true"[\s\S]{0,500}?forest-bg-hextech\.webp\?v=202612161040/, '1안 눈 롤백 규칙이 맑은 1안 숲으로 되돌리지 않는다');
  // 지도 1안 필터: 비는 조금 어둡게(밝기 .80 · 대비 1.06), 눈은 원본 톤 유지
  assert.match(html, /html\[data-map-style="1"\] #mapStage\[data-weather="rain"\] > img\.map-bg\{\s*filter: brightness\(\.80\) contrast\(1\.06\) saturate\(\.98\);/, '1안 비 지도 필터가 다르다');
  assert.match(html, /html\[data-map-style="1"\] #mapStage\[data-weather="snow"\] > img\.map-bg\{\s*filter: brightness\(1\.01\) contrast\(1\.01\) saturate\(1\.02\);/, '1안 눈 지도 필터가 다르다');
  assert.match(html, /html\[data-map-style="1"\] #mapStage\[data-weather="clear"\] > img\.map-bg\{ filter: none; \}/, '맑음 필터 규칙이 사라졌다');
  // 기존 비 연출(색온도·조명·비네팅·번개·빗줄기)은 그대로 1안 비에서 켜진다
  assert.match(html, /html\[data-map-style="1"\] #mapStage\[data-weather="rain"\] > \.rain-tint-overlay\{ opacity: 1; \}/, '비 색온도 판 규칙이 사라졌다');
  assert.match(html, /html\[data-map-style="1"\] #mapStage\[data-weather="rain"\] > \.rain-lighting-overlay\{ opacity: 1; \}/, '비 조명 레이어 규칙이 사라졌다');
  const iStage = html.indexOf('class="map-stage" id="mapStage"');
  const iAtmo = html.indexOf('class="atmo-overlay"', iStage);
  const iTint = html.indexOf('class="rain-tint-overlay"', iStage);
  const iLight = html.indexOf('class="rain-lighting-overlay"', iStage);
  const iFlash = html.indexOf('class="lightning-flash"', iStage);
  const iFx = html.indexOf('class="weather-fx"', iStage);
  assert.ok(iStage > 0 && iAtmo > iStage && iTint > iAtmo && iLight > iTint && iFlash > iLight && iFx > iFlash, '비 비네팅·색온도·조명·번개·빗줄기 캔버스가 지도 안에 순서대로 없다');
  // 에셋 4장 — 실제 파일 · WebP · 해상도(2048×1152 / 1920×1200) · 용량 균형
  function webpSize(buf) {
    if (buf.slice(12, 16).toString() === 'VP8 ') return { w: buf.readUInt16LE(26) & 0x3fff, h: buf.readUInt16LE(28) & 0x3fff };
    if (buf.slice(12, 16).toString() === 'VP8X') return { w: 1 + (buf[24] | (buf[25] << 8) | (buf[26] << 16)), h: 1 + (buf[27] | (buf[28] << 8) | (buf[29] << 16)) };
    if (buf.slice(12, 16).toString() === 'VP8L') { const bits = buf.readUInt32LE(21); return { w: 1 + (bits & 0x3fff), h: 1 + ((bits >> 14) & 0x3fff) }; }
    return null;
  }
  for (const [f, w, h] of [
    ['plant-map-hextech-snow.webp', 2048, 1152], ['plant-map-hextech-rain.webp', 2048, 1152],
    ['forest-bg-hextech-snow.webp', 1920, 1200], ['forest-bg-hextech-rain.webp', 1920, 1200]
  ]) {
    const p = path.join(ROOT, 'assets', f);
    assert.ok(fs.existsSync(p), '1안 날씨 에셋 누락: ' + f);
    const buf = fs.readFileSync(p);
    assert.equal(buf.slice(0, 4).toString('ascii'), 'RIFF', f + ' RIFF 아님');
    assert.equal(buf.slice(8, 12).toString('ascii'), 'WEBP', f + ' WEBP 아님');
    const sz = webpSize(buf);
    assert.ok(sz && sz.w === w && sz.h === h, f + ' 크기가 ' + w + '×' + h + ' 가 아니다: ' + JSON.stringify(sz));
    assert.ok(buf.length > 250000 && buf.length < 700000, f + ' 용량이 균형(250~700KB)을 벗어났다: ' + buf.length);
  }
  // 날씨 스크립트: photoOf · html data-weather 동기화 · 4장 미리 받기 · 롤백 observer
  assert.match(WEATHER_JS, /function photoOf\(mode,st\)\{/, 'photoOf 가 사라졌다');
  assert.match(WEATHER_JS, /var HEX_SNOW='\.\/assets\/plant-map-hextech-snow\.webp\?v=20261225snow';/, '1안 설경 지도 경로가 없다');
  assert.match(WEATHER_JS, /var HEX_RAIN='\.\/assets\/plant-map-hextech-rain\.webp\?v=20261225rain';/, '1안 빗속 지도 경로가 없다');
  assert.match(WEATHER_JS, /if\(st==='snow'\) return snowDisabled\(\)\?HEX:HEX_SNOW;/, '1안 눈 photoOf 분기가 다르다');
  assert.match(WEATHER_JS, /if\(st==='rain'\) return HEX_RAIN;/, '1안 비 photoOf 분기가 다르다');
  assert.match(WEATHER_JS, /docEl\.setAttribute\('data-weather', next\);/, 'apply() 가 html data-weather 를 동기화하지 않는다');
  assert.match(WEATHER_JS, /docEl\.classList\.toggle\('weather-snow', next==='snow'\);/, '기존 weather-snow 클래스 토글이 사라졌다');
  for (const f of ['plant-map-hextech-snow.webp?v=20261225snow', 'plant-map-hextech-rain.webp?v=20261225rain', 'forest-bg-hextech-snow.webp?v=20261225snow', 'forest-bg-hextech-rain.webp?v=20261225rain']) {
    assert.ok(WEATHER_JS.includes(f), '1안 날씨 에셋을 미리 받지 않는다: ' + f);
  }
  assert.ok(!/jisu-snow-outer-s1/.test(WEATHER_JS), '옛 바깥 숲 텍스처를 미리 받는다');
  assert.match(WEATHER_JS, /new MutationObserver\(syncSnowRollback\)/, '롤백 속성 변경을 감지하지 않는다');
  // 통합 — 1안 clear/rain/snow 지도 사진 교체 + html·body 속성 일치 + 비 연출 DOM
  const T = 1766640000000;
  const expect1 = { snow: './assets/plant-map-hextech-snow.webp?v=20261225snow', rain: './assets/plant-map-hextech-rain.webp?v=20261225rain', clear: './assets/plant-map-hextech.webp?v=202612161040' };
  for (const w of ['snow', 'rain', 'clear']) {
    const page = makePage({ now: T, query: '?weather=' + w, saved: { level: 0, override: 'auto', updatedAt: T } });
    liveDoms.push(page.dom);
    const win = page.dom.window;
    try {
      await sleep(1200);
      const h = win.document.documentElement;
      const img = win.document.querySelector('#mapStage > img.map-bg');
      assert.equal(h.getAttribute('data-weather'), w, w + ': html data-weather 불일치');
      assert.equal(win.document.getElementById('mapStage').getAttribute('data-weather'), w, w + ': #mapStage data-weather 불일치');
      assert.equal(h.classList.contains('weather-snow'), w === 'snow', w + ': weather-snow 클래스');
      assert.equal(h.classList.contains('weather-rain'), w === 'rain', w + ': weather-rain 클래스');
      assert.equal(img.getAttribute('src'), expect1[w], w + ': 1안 지도 사진 불일치: ' + img.getAttribute('src'));
      assert.equal(page.errs.length, 0, w + ' 페이지 오류: ' + page.errs.join(' | '));
      if (w === 'rain') {
        assert.ok(win.document.querySelector('#mapStage > .rain-tint-overlay'), '비 색온도 레이어가 없다');
        assert.ok(win.document.querySelector('#mapStage > .rain-lighting-overlay'), '비 조명 레이어가 없다');
        assert.ok(win.document.querySelector('#mapStage > .atmo-overlay'), '대기 비네팅이 없다');
        assert.ok(win.document.getElementById('weatherFx'), '빗줄기 캔버스가 없다');
        assert.ok(win.document.getElementById('mapFlash'), '번개 레이어가 없다');
        assert.equal(win.document.querySelector('#mapStage > .rain-lighting-overlay').children.length > 0, true, '비 조명 요소가 비었다');
      }
    } finally { quietWindow.stop(win); win.close(); }
  }
  // 2안은 기존 3종 그대로 (눈·비)
  for (const [w, src] of [['snow', './assets/plant-map-snow.webp?v=202612161040'], ['rain', './assets/plant-map-rain.webp?v=202612161040']]) {
    const page = makePage({ now: T, query: '?weather=' + w, saved: { level: 0, override: 'auto', updatedAt: T } });
    liveDoms.push(page.dom);
    const win = page.dom.window;
    try {
      await sleep(1200);
      const btn = win.document.getElementById('jisuMapStyleBtn');
      assert.ok(btn, '지도 전환 버튼이 없다');
      btn.click(); await sleep(200);
      assert.equal(win.document.documentElement.getAttribute('data-map-style'), '2');
      assert.equal(win.document.querySelector('#mapStage > img.map-bg').getAttribute('src'), src, '2안 ' + w + ' 지도가 기존 지도가 아니다');
      assert.equal(page.errs.length, 0, '2안 ' + w + ' 페이지 오류: ' + page.errs.join(' | '));
    } finally { quietWindow.stop(win); win.close(); }
  }
});
