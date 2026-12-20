// 실행: node --test tests/step6-fx-sync-20261220.test.js
// 2026-12-20 수뽕 님 지시 — `Jisu Step6 Fx Sync Guide 20261220` + "지도가 1안일때만 효과적용 해줘"
//  ① 정적 사양 — 가이드 2~7절 상수·함수·가드·구역 ID 매핑·보안 규칙·기존 bindPassListener 유지·빌드 꼬리표
//  ② 구역 버튼 DOM 매핑(getZoneButtonEl) — ship/recv/pack2/pitch/wh/env/prodA~prodH/pack3
//  ③ 관리자 PC 수신(jsdom·가짜 Firebase) — 1안 재생(캔버스 생성→2.6s 소멸·단일 쉐이크 락·destination-out),
//     엄격 필터(src/type/ts/zoneId/id 중복), 1500ms 구역 쿨다운, document.hidden 스킵,
//     지도 2안 가드(이벤트 와도 캔버스·쉐이크 없음), 1안 복귀 시 재생
//  ④ 감소 모션(prefers-reduced-motion: reduce) 스킵(별도 로드)
//  ⑤ 모바일 작업자(?zone=inbound) — 수신 미바인딩·재생 0, 송신 가드(emitStep6MobileFx)와
//     작업완료 저장 성공 지점 연결(작업지시 완료·입고완료·피치 작업완료·환경 설비 완료)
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
const rules = JSON.parse(fs.readFileSync(path.join(ROOT, 'database.rules.json'), 'utf8'));
const sleep = ms => new Promise(r => setTimeout(r, ms));
const KST = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Seoul', year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date());
const plain = v => JSON.parse(JSON.stringify(v));
/* 앱의 currentShiftKey() 와 같은 규칙(KST 08:00/18:00 교대) — 입고 기록이 교대 넘김으로 보관되지 않게 */
function kstShiftKey() {
  const p = Object.fromEntries(new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Seoul', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', hour12: false }).formatToParts(new Date()).map(x => [x.type, x.value]));
  const day = p.year + '-' + p.month + '-' + p.day, h = +(p.hour === '24' ? 0 : p.hour);
  if (h >= 18) return day + '-pm';
  if (h >= 8) return day + '-am';
  return new Date(Date.parse(day + 'T00:00:00Z') - 86400000).toISOString().slice(0, 10) + '-pm';
}
const SHIFT = kstShiftKey();

/* 가짜 Firebase + `jisu/fx_events` 관찰용 래퍼 */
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
      push(v) {
        fx.pushes.push({ path: 'jisu/fx_events', v: plain(v) });
        try { fake.setServer('jisu/fx_events/e' + fx.pushes.length, v); } catch (_) { }
        return Promise.resolve({ key: 'e' + fx.pushes.length });
      },
      once() { return Promise.resolve({ key: null, val: () => null, exists: () => false }); },
      set(v) { fx.pushes.push({ path: p, v: plain(v) }); return Promise.resolve(); },
      update() { return Promise.resolve(); },
      transaction(fn, done) { const res = fn(null); if (done) done(null, true, { val: () => res }); return Promise.resolve(); }
    };
    return api;
  }
  const dbFn = function () { return { ref: wrapRef }; };
  dbFn.ServerValue = undefined;   // 테스트에서는 emitStep6MobileFx 가 Date.now() 로 ts 를 채운다
  fake.firebase.database = dbFn;
  fx.deliver = (ev, key) => {
    const snap = { key: key || ('evt-' + Math.random().toString(36).slice(2)), val: () => plain(ev) };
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

/* 가짜 2D 컨텍스트 — jsdom 에는 canvas 구현이 없어 그리기 호출을 기록만 한다 */
function installFakeCanvas(w) {
  w.HTMLCanvasElement.prototype.getContext = function (type) {
    if (type !== '2d') return null;
    if (this.__ctx) return this.__ctx;
    if (!w.__fakeCtxs) w.__fakeCtxs = [];
    const ctx = {
      fills: 0, ops: 0, gco: [], alpha: [],
      globalAlpha: 1, fillStyle: '', globalCompositeOperation: 'source-over',
      setTransform() { ctx.ops++; }, clearRect() { ctx.ops++; },
      save() { ctx.ops++; }, restore() { ctx.ops++; },
      translate() { ctx.ops++; }, scale() { ctx.ops++; },
      beginPath() { ctx.ops++; }, closePath() { ctx.ops++; },
      moveTo() { ctx.ops++; }, quadraticCurveTo() { ctx.ops++; },
      arc() { ctx.ops++; },
      fill() { ctx.ops++; ctx.fills++; },
      drawImage() { ctx.ops++; },
      createRadialGradient() { ctx.ops++; return { addColorStop() { } }; }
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
      w.localStorage.setItem('jisu-admin-session-v1', JSON.stringify({ role: 'admin', id: '7777', sid: 'step6-test', device: 'desktop', at: Date.now() }));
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
  await sleep(500);
  opened.forEach(p => { try { p.w.__jisuClosed = true; } catch (_) { } quietWindow.stop(p.w); });
  await sleep(200); quietWindow.closeAll(); await sleep(300);
});

const canvasCount = w => w.document.querySelectorAll('#mapStage > canvas:not(.weather-fx)').length;

/* ───────── ① 정적 사양 ───────── */
test('① 정적 — 가이드 사양(상수·가드·구역 ID·이펙트)·보안 규칙·bindPassListener 유지·빌드 꼬리표', () => {
  const m = html.match(/<script id="step6-fx-sync-js">([\s\S]*?)<\/script>/);
  assert.ok(m, 'step6-fx-sync-js 스크립트 블록이 없다');
  const js = m[1];

  /* 함수·전역 노출 */
  ['isMobileWorkerContext', 'emitStep6MobileFx', 'emitStep6MobileFxForTarget', 'bindStep6FxListener', 'triggerStep6BlastVfx', 'getZoneButtonEl']
    .forEach(n => assert.match(js, new RegExp('function ' + n + '\\s*\\('), n + ' 정의 없음'));
  assert.match(js, /window\.jisuStep6Fx\s*=/, 'jisuStep6Fx 점검 훅 없음');

  /* 구역 ID — ship, recv, pack2, pitch, wh, env, prodA~prodH, pack3 */
  ['ship', 'recv', 'pack2', 'pitch', 'wh', 'env', 'prodA', 'prodB', 'prodC', 'prodD', 'prodE', 'prodF', 'prodG', 'prodH', 'pack3']
    .forEach(z => assert.ok(js.includes(z), '구역 ID 누락: ' + z));
  const appMap = {
    outbound: 'ship', inbound: 'recv', packaging: 'pack2', 'packaging-d': 'pack3',
    pitch: 'pitch', warehouse: 'wh', environment: 'env',
    'production-a': 'prodA', 'production-b': 'prodB', 'production-c': 'prodC', 'production-d': 'prodD',
    'production-e': 'prodE', 'production-f': 'prodF', 'production-g': 'prodG', 'production-h': 'prodH'
  };
  Object.entries(appMap).forEach(([app, id]) => {
    assert.match(js, new RegExp("(?:'|\")?" + app.replace('-', '\\-') + "(?:'|\")?\\s*:\\s*'" + id + "'"), app + '→' + id + ' 매핑 누락');
  });

  /* 가이드 3절 송신 */
  assert.match(js, /ref\('jisu\/fx_events'\)\.push\(/, 'fx_events push 없음');
  assert.match(js, /zoneId:\s*zid[\s\S]{0,80}type:\s*'cel'[\s\S]{0,80}src:\s*'mobile'[\s\S]{0,80}ts:\s*ts/, '페이로드 규격 불일치');
  assert.match(js, /ServerValue[\s\S]{0,40}TIMESTAMP/, 'ServerValue.TIMESTAMP 없음');
  assert.match(js, /Android\|iPhone\|iPad\|iPod\|Mobile/, '모바일 UA 판정 없음');
  assert.match(js, /innerWidth\s*<=\s*900/, 'innerWidth <= 900 가드 없음');
  assert.match(js, /worker-zone-only/, 'worker-zone-only 가드 없음');

  /* 가이드 4절 수신 */
  assert.match(js, /limitToLast\(1\)/, 'limitToLast(1) 없음');
  assert.match(js, /MAX_AGE_MS\s*=\s*8000/, 'MAX_AGE_MS 8000 없음');
  assert.match(js, /seenIds\.size\s*>\s*120/, 'seenIds 최대 120 없음');
  assert.match(js, /ZONE_COOLDOWN_MS\s*=\s*1500/, '1500ms 쿨다운 없음');
  assert.match(js, /lastZoneFxAt/, 'lastZoneFxAt 없음');
  assert.match(js, /ev\.src\s*!==\s*'mobile'\s*\|\|\s*ev\.type\s*!==\s*'cel'/, '엄격 필터 없음');
  assert.match(js, /ev\.zoneId\.length\s*>\s*32/, 'zoneId 길이 가드 없음');
  assert.match(js, /document\.hidden/, 'document.hidden 스킵 없음');
  assert.match(js, /prefers-reduced-motion:\s*reduce/, 'reduced-motion 스킵 없음');
  assert.match(js, /\.on\('child_added'/, 'child_added 구독 없음');
  assert.match(js, /\.off\('child_added'/, '해제 함수 없음');

  /* 지도 1안 전용 가드(수뽕 님 조건) */
  assert.match(js, /window\.jisuMapStyle/, 'jisuMapStyle 판정 없음');
  assert.match(js, /localStorage\.getItem\('jisu-map-style'\)\s*!==\s*'2'/, 'jisu-map-style 기본 1안 판정 없음');
  assert.match(js, /jisuMapStyle\.get\(\)\s*===\s*'1'/, 'jisuMapStyle.get() === 1 판정 없음');
  assert.match(js, /function canPlayStep6Fx\(\)[\s\S]{0,220}isWorkerOnlyView\(\)[\s\S]{0,120}isMapStyle1\(\)/, '수신/재생 가드 순서 없음');
  assert.match(js, /function triggerStep6BlastVfx\([\s\S]{0,260}if \(!canPlayStep6Fx\(\)\) return false;/, 'trigger 지도 1안 가드 없음');

  /* 가이드 5절 이펙트 */
  assert.match(js, /__step6ShakeActive/, '단일 쉐이크 락 없음');
  assert.match(js, /TOTAL_MS\s*=\s*2600/, '2.6s 없음');
  assert.match(js, /34 \+ eOut4\(p\) \* 88/, '컴팩트 먼지링 반경 식 없음');
  assert.match(js, /rand\(12, 19\)/, '퍼프 12~19px 없음');
  assert.match(js, /globalCompositeOperation\s*=\s*'destination-out'/, 'destination-out 투과 창 없음');
  assert.match(js, /createRadialGradient\(cx, cy, bh \* 0\.18, cx, cy, pgR\)/, '중앙 투과 창 그라디언트 없음');
  assert.match(js, /if \(age < TOTAL_MS\) requestAnimationFrame\(loop\);/, 'rAF 루프·종료 없음');
  assert.match(js, /cv\.remove\(\)/, '2.6s 뒤 캔버스 제거 없음');
  assert.doesNotMatch(js, /toast|innerHTML|alert\(|console\.log/, '토스트·문구 표시 코드가 들어가면 안 된다');

  /* 저장 성공 지점 연결 */
  assert.match(html, /function toggleCmdComplete\(id,cardEl\)\{[\s\S]{0,900}emitStep6MobileFxForTarget/, '작업지시 완료 → 송신 연결 없음');
  assert.match(html, /function okConfirmOne\(id\)\{[\s\S]{0,700}emitStep6MobileFxForTarget/, '이월 확인(단건) → 송신 연결 없음');
  assert.match(html, /function okConfirmAll\(\)\{[\s\S]{0,1000}emitStep6MobileFxForTarget/, '이월 확인(전체) → 송신 연결 없음');
  assert.match(html, /const savedInbound = saveAllRecords\(all\);[\s\S]{0,260}emitStep6MobileFx\('recv'\)/, '입고완료 → recv 송신 연결 없음');
  assert.match(html, /function tapEq\(k,e\)\{[\s\S]{0,900}__step6JustDone[\s\S]{0,160}emitStep6MobileFx\('env'\)/, '환경 설비 완료 → env 송신 연결 없음');
  assert.match(html, /function tapAisleSub\(k\)\{[\s\S]{0,900}__step6JustDone[\s\S]{0,160}emitStep6MobileFx\('env'\)/, '환경 메인통로 완료 → env 송신 연결 없음');
  assert.match(html, /all\[active\]=row;localStorage\.setItem\(KEY,JSON\.stringify\(all\)\);try\{if\(typeof window\.emitStep6MobileFx==='function'\)window\.emitStep6MobileFx\('pitch'\);/, '피치 작업완료 → pitch 송신 연결 없음');

  /* 가이드 7절 — 직전 커밋 6a049d2 의 bindPassListener 해제 1줄 유지(중복 수정 금지) */
  assert.match(html, /if \(passRef && passCb\) \{ try \{ passRef\.off\('value', passCb\); \}/, 'bindPassListener 리스너 해제 1줄이 사라졌다');
  assert.equal((html.match(/passRef\.off\('value', passCb\)/g) || []).length, 1, 'bindPassListener .off 가 중복됐다');

  /* 가이드 6절 보안 규칙 — 기존 규칙 보존 + fx_events 추가 */
  const j = rules.rules.jisu;
  assert.ok(j.fx_events, 'jisu.fx_events 규칙 없음');
  assert.equal(j.fx_events['.read'], 'auth != null');
  assert.deepEqual(j.fx_events['.indexOn'], ['ts']);
  const w = j.fx_events.$pushId['.write'];
  assert.match(w, /auth != null/);
  assert.match(w, /newData\.child\('src'\)\.val\(\) === 'mobile'/);
  assert.match(w, /newData\.child\('type'\)\.val\(\) === 'cel'/);
  assert.match(w, /newData\.child\('zoneId'\)\.isString\(\)/);
  assert.match(w, /newData\.child\('zoneId'\)\.val\(\)\.length <= 32/);
  assert.match(w, /newData\.child\('ts'\)\.val\(\) === now/);
  assert.equal(j.fx_events.$pushId.$other['.validate'], false);
  /* 기존 규칙 보존 */
  ['config', 'state', 'auth_users', 'auth_admin', 'auth_desktop', 'v2', 'photos', 'shift_overrides', 'temp_zone_passes', 'temp_zone_audit', 'temp_zone_requests', 'zones', 'notices', 'zonesRev', 'push_subs']
    .forEach(k => assert.ok(j[k], '기존 규칙 누락: ' + k));

  /* 빌드 꼬리표 유지 */
  const build = (html.match(/<meta name="jisu-build" content="([^"]+)"/) || [])[1];
  const sw = fs.readFileSync(path.join(ROOT, 'JISU', 'sw.js'), 'utf8');
  assert.equal(build, '202612161040');
  assert.ok(sw.includes('jisu-sw 202612161040'), 'sw.js 버전 불일치');
});

/* ───────── ②~③ 관리자 PC 수신·필터·가드·이펙트 ───────── */
test('②③ 관리자 PC — 구역 버튼 매핑·1회 바인딩·재생/소멸·엄격 필터·쿨다운·2안 스킵·1안 복귀', async () => {
  const p = await load({}, { wait: 1600 });
  const w = p.w;
  assert.deepEqual(p.errors, [], p.errors.join(' | '));
  assert.equal(typeof w.jisuStep6Fx, 'object', 'jisuStep6Fx 훅 없음');

  /* 1회 바인딩 */
  const st0 = w.jisuStep6Fx.status();
  assert.equal(st0.bound, true, 'PC 관리자에서 리스너가 바인딩되지 않았다');
  assert.equal(st0.bindCount, 1, '바인딩 횟수가 1회가 아니다: ' + st0.bindCount);
  assert.deepEqual(p.fx.limit, [1], 'limitToLast(1) 로 구독하지 않았다');
  assert.deepEqual(p.fx.boundOn, ['child_added'], 'child_added 구독 없음');
  w.jisuStep6Fx.ensureBound(); w.jisuStep6Fx.ensureBound();
  assert.equal(w.jisuStep6Fx.status().bindCount, 1, '중복 바인딩 발생');
  assert.equal(p.fx.boundOn.length, 1, '중복 on 등록');

  /* 구역 버튼 DOM 매핑 */
  const map = w.jisuStep6Fx.ZONE_IDS.map(z => {
    const el = w.getZoneButtonEl(z);
    return { z, ok: !!el, zone: el ? (el.getAttribute('data-toggle-zone') || ('bldg:' + el.getAttribute('data-bldg'))) : null };
  });
  const expect = { ship: 'outbound', recv: 'inbound', pack2: 'packaging', pack3: 'packaging-d', pitch: 'pitch', env: 'environment', wh: 'bldg:W', prodA: 'production-a', prodB: 'production-b', prodC: 'production-c', prodD: 'production-d', prodE: 'production-e', prodF: 'production-f', prodG: 'production-g', prodH: 'production-h' };
  map.forEach(m => { assert.equal(m.ok, true, m.z + ' 버튼 없음'); assert.equal(m.zone, expect[m.z], m.z + ' → ' + m.zone); });
  assert.equal(w.jisuStep6Fx.getZoneButtonEl('outbound').getAttribute('data-toggle-zone'), 'outbound', '앱 키 별칭 미지원');
  assert.equal(w.getZoneButtonEl('nope'), null);
  const recvEl = w.getZoneButtonEl('recv');
  assert.ok(recvEl.closest('#mapStage'), 'recv 버튼이 #mapStage 안이 아니다');

  /* 1안 기본값 */
  assert.equal(w.document.documentElement.getAttribute('data-map-style'), '1');
  assert.equal(w.jisuStep6Fx.status().mapStyle, '1');
  assert.equal(w.jisuStep6Fx.canPlay(), true);

  /* 재생: 유효 이벤트 → 캔버스 생성 + 쉐이크 + 먼지/화염 + destination-out + 2.6s 소멸 */
  const ev = { zoneId: 'recv', type: 'cel', src: 'mobile', ts: Date.now() };
  p.fx.deliver(ev, 'evt-1');
  assert.equal(canvasCount(w), 1, '유효 이벤트에 캔버스가 생성되지 않았다');
  const cv = w.document.querySelector('#mapStage > canvas:not(.weather-fx)');
  const rect = recvEl.getBoundingClientRect();
  assert.equal(cv.style.width, (rect.width + 400) + 'px', '캔버스 폭 = 버튼 폭 + 400 이 아니다');
  assert.equal(cv.style.height, (rect.height + 400) + 'px');
  assert.equal(cv.style.pointerEvents, 'none');
  assert.equal(cv.style.zIndex, '9999');
  /* 첫 루프(age=0)가 동기 실행되고 락이 즉시 켜진다 — 타이밍 경합 없이 바로 확인 */
  assert.notEqual(w.document.getElementById('mapStage').style.transform, '', '지도 단일 쉐이크가 없다');
  assert.equal(w.__step6ShakeActive, true, '__step6ShakeActive 락이 켜지지 않았다');
  assert.equal(w.jisuStep6Fx.status().shakeActive, true);
  const c2 = cv.__ctx;
  assert.ok(c2.ops > 0 && c2.fills > 0, '캔버스에 먼지·연기·화염이 그려지지 않았다');
  assert.ok((w.__fakeCtxs || []).some(c => c.gco.includes('destination-out')), 'destination-out 투과 창이 적용되지 않았다');
  assert.ok((w.__fakeCtxs || []).some(c => c.gco.includes('source-over')), '투과 창 뒤 source-over 복귀 없음');
  assert.equal(w.document.querySelectorAll('#mapStage > .step6-crack,#mapStage > .step6-ghost').length, 0);

  /* 같은 키 중복·엄격 필터 — 캔버스 추가 생성 없음 */
  p.fx.deliver(ev, 'evt-1');                                   // seenIds 중복
  p.fx.deliver({ zoneId: 'pack2', type: 'cel', src: 'pc', ts: Date.now() }, 'evt-2');        // src
  p.fx.deliver({ zoneId: 'pack2', type: 'fire', src: 'mobile', ts: Date.now() }, 'evt-3');  // type
  p.fx.deliver({ zoneId: 'pack2', type: 'cel', src: 'mobile', ts: Date.now() - 9000 }, 'evt-4'); // 오래된 이벤트
  p.fx.deliver({ zoneId: 'pitch', type: 'cel', src: 'mobile', ts: 'now' }, 'evt-7');         // ts 타입
  p.fx.deliver({ zoneId: 'x'.repeat(33), type: 'cel', src: 'mobile', ts: Date.now() }, 'evt-5'); // 길이
  p.fx.deliver({ zoneId: 'unknown', type: 'cel', src: 'mobile', ts: Date.now() }, 'evt-6');  // 모르는 구역
  assert.equal(canvasCount(w), 1, '필터된 이벤트가 캔버스를 만들었다');

  /* 구역별 1500ms 쿨다운 + 단일 쉐이크 락 */
  p.fx.deliver({ zoneId: 'pitch', type: 'cel', src: 'mobile', ts: Date.now() }, 'evt-8');    // 허용
  assert.equal(canvasCount(w), 2, '새 구역(pitch) 이벤트가 재생되지 않았다');
  p.fx.deliver({ zoneId: 'pitch', type: 'cel', src: 'mobile', ts: Date.now() }, 'evt-9');    // 1500ms 내 같은 구역
  assert.equal(canvasCount(w), 2, '1500ms 쿨다운이 같은 구역 중복 폭발을 막지 못했다');
  /* 단일 쉐이크 락 — 두 번째 재생은 쉐이크를 소유하지 않는다 */
  assert.equal(w.jisuStep6Fx.status().shakeActive, true);

  /* document.hidden 스킵 */
  Object.defineProperty(w.document, 'hidden', { value: true, configurable: true });
  p.fx.deliver({ zoneId: 'prodA', type: 'cel', src: 'mobile', ts: Date.now() }, 'evt-10');
  assert.equal(canvasCount(w), 2, 'document.hidden 일 때 재생됐다');
  Object.defineProperty(w.document, 'hidden', { value: false, configurable: true });

  /* 2.6s 완전 소멸 */
  await sleep(2750);
  assert.equal(canvasCount(w), 0, '2.6s 뒤에도 캔버스가 남았다');
  assert.equal(w.document.getElementById('mapStage').style.transform, '', '쉐이크 transform 이 복원되지 않았다');
  assert.equal(w.__step6ShakeActive, false, '쉐이크 락이 풀리지 않았다');

  /* 지도 2안 가드 — 이벤트·직접 호출 모두 캔버스/쉐이크 0 */
  w.localStorage.setItem('jisu-map-style', '2');
  w.jisuMapStyle.apply();
  assert.equal(w.jisuStep6Fx.status().mapStyle, '2');
  assert.equal(w.jisuStep6Fx.canPlay(), false);
  p.fx.deliver({ zoneId: 'pack2', type: 'cel', src: 'mobile', ts: Date.now() }, 'evt-11');
  await sleep(60);
  assert.equal(canvasCount(w), 0, '지도 2안에서 이벤트가 캔버스를 만들었다');
  assert.equal(w.document.getElementById('mapStage').style.transform, '', '지도 2안에서 쉐이크가 일어났다');
  assert.equal(w.triggerStep6BlastVfx(recvEl, 'cel'), false, '지도 2안 직접 호출이 재생됐다');
  assert.equal(canvasCount(w), 0, '지도 2안 직접 호출이 캔버스를 만들었다');

  /* 1안 복귀 → 다시 재생 */
  w.localStorage.setItem('jisu-map-style', '1');
  w.jisuMapStyle.apply();
  assert.equal(w.jisuStep6Fx.status().mapStyle, '1');
  p.fx.deliver({ zoneId: 'pack2', type: 'cel', src: 'mobile', ts: Date.now() }, 'evt-12');
  assert.equal(canvasCount(w), 1, '1안 복귀 뒤 재생되지 않았다');
  await sleep(2720);
  assert.equal(canvasCount(w), 0);

  /* PC(비모바일)에서는 송신하지 않는다 */
  const pushesBefore = p.fx.pushes.length;
  assert.equal(w.emitStep6MobileFx('recv'), false, 'PC 에서 송신됐다');
  assert.equal(p.fx.pushes.length, pushesBefore);
});

/* ───────── ④ prefers-reduced-motion 스킵 ───────── */
test('④ prefers-reduced-motion: reduce — 이벤트가 와도 재생하지 않는다', async () => {
  const p = await load({}, { wait: 1500, reducedMotion: true });
  const w = p.w;
  assert.deepEqual(p.errors, [], p.errors.join(' | '));
  assert.equal(w.jisuStep6Fx.status().bound, true, '바인딩은 되어야 한다');
  p.fx.deliver({ zoneId: 'recv', type: 'cel', src: 'mobile', ts: Date.now() }, 'rm-1');
  await sleep(70);
  assert.equal(canvasCount(w), 0, '감소 모션 설정에서 재생됐다');
  assert.equal(w.document.getElementById('mapStage').style.transform, '');
  await sleep(350);
});

/* ───────── ⑤ 모바일 작업자(?zone=inbound) — 수신 0·송신 가드·저장 성공 지점 연결 ───────── */
test('⑤ 모바일 작업자 — 수신 미바인딩·재생 0, 송신 가드(zoneId 매핑)와 작업완료 저장 4경로 연결', async () => {
  const seed = {
    'jisu-commands-v1': [{ id: 'step6-cmd-1', target: 'inbound', kind: 'instruction', text: '테스트 작업지시', at: '12. 20. 10:00', day: KST, completed: false }],
    'jisu-inbound-records-v1': { [KST]: { day: KST, shiftKey: SHIFT, rows: [{ id: 'r1', lot: 'LOT-1', bag: '1', kg: '100', loc: 'A', worker: '테스터' }], archivedRows: [], workState: 'idle' } },
    'jisu-pitch-records-v1': { [KST]: { grind1: '3', add1s: ['RPB1'], add2s: ['RPB2'], moves: ['RPB3'], workState: 'idle' } }
  };
  const p = await load(seed, { wait: 1600, query: '?zone=inbound' });
  const w = p.w;
  assert.deepEqual(p.errors, [], p.errors.join(' | '));

  /* 작업자 화면 확인 — 수신 리스너 미바인딩, 이벤트 와도 재생 0 */
  assert.equal(w.isMobileWorkerContext(), true, 'worker-zone-only 인데 모바일 작업자 문맥이 아니다');
  assert.equal(w.document.documentElement.classList.contains('worker-zone-only'), true);
  const st = w.jisuStep6Fx.status();
  assert.equal(st.workerOnly, true);
  assert.equal(st.bound, false, '작업자 화면에서 수신 리스너가 바인딩됐다');
  assert.equal(p.fx.boundOn.length, 0, '작업자 화면에서 fx_events 구독이 생겼다');
  p.fx.deliver({ zoneId: 'recv', type: 'cel', src: 'mobile', ts: Date.now() }, 'w-1');
  await sleep(60);
  assert.equal(canvasCount(w), 0, '작업자 화면에서 이펙트가 재생됐다');
  assert.equal(w.triggerStep6BlastVfx(w.getZoneButtonEl('recv') || w.document.body, 'cel'), false, '작업자 화면 직접 호출이 재생됐다');

  /* 송신 가드 + 구역 ID 매핑 */
  const before = p.fx.pushes.length;
  const cases = [
    ['recv', 'recv'], ['ship', 'ship'], ['pack2', 'pack2'], ['pack3', 'pack3'], ['pitch', 'pitch'],
    ['env', 'env'], ['prodA', 'prodA'], ['prodH', 'prodH'], ['wh', 'wh'],
    ['outbound', 'ship'], ['inbound:SH', 'recv'], ['packaging', 'pack2'], ['packaging-d', 'pack3'],
    ['environment', 'env'], ['warehouse', 'wh'], ['W', 'wh'], ['production-a', 'prodA'], ['production-h', 'prodH']
  ];
  for (const [input, want] of cases) {
    const n = p.fx.pushes.length;
    assert.equal(w.emitStep6MobileFx(input), true, '송신 실패: ' + input);
    assert.equal(p.fx.pushes.length, n + 1, 'push 없음: ' + input);
    const v = p.fx.pushes[p.fx.pushes.length - 1].v;
    assert.equal(v.zoneId, want, input + ' → ' + v.zoneId + ' (기대 ' + want + ')');
    assert.equal(v.type, 'cel'); assert.equal(v.src, 'mobile'); assert.equal(typeof v.ts, 'number');
    assert.equal(p.fx.pushes[p.fx.pushes.length - 1].path, 'jisu/fx_events');
  }
  assert.equal(w.emitStep6MobileFx('unknown'), false, '모르는 구역이 송신됐다');
  assert.equal(w.emitStep6MobileFxForTarget('*'), false, '* 대상이 송신됐다');
  assert.equal(p.fx.pushes.length, before + cases.length);

  /* (a) 작업지시 [작업완료] → target inbound → recv */
  const cmdBtn = w.document.querySelector('[data-cmd-complete="step6-cmd-1"]');
  assert.ok(cmdBtn, '작업지시 [작업완료] 버튼이 없다');
  let n = p.fx.pushes.length;
  cmdBtn.click();
  assert.equal(p.fx.pushes.length, n + 1, '작업지시 완료 저장 뒤 fx_events 송신이 없다');
  assert.equal(p.fx.pushes[p.fx.pushes.length - 1].v.zoneId, 'recv');
  const savedCmds = JSON.parse(w.localStorage.getItem('jisu-commands-v1') || '[]');
  assert.equal(savedCmds.find(x => x.id === 'step6-cmd-1').completed, true, '작업완료 저장 실패');
  /* 완료 취소(완료→대기)는 송신하지 않는다 */
  n = p.fx.pushes.length;
  cmdBtn.click();
  assert.equal(p.fx.pushes.length, n, '완료 취소에 이펙트를 보냈다');

  /* (b) 입고완료 버튼 → recv */
  const inbBtn = w.document.getElementById('inboundCompleteBtn');
  assert.ok(inbBtn, '#inboundCompleteBtn 없음');
  n = p.fx.pushes.length;
  inbBtn.click();
  await sleep(60);
  assert.ok(p.fx.pushes.length > n, '입고완료 저장 뒤 fx_events 송신이 없다');
  assert.equal(p.fx.pushes[p.fx.pushes.length - 1].v.zoneId, 'recv');
  const inb = JSON.parse(w.localStorage.getItem('jisu-inbound-records-v1') || '{}')[KST];
  assert.equal(inb.workState, 'done', '입고완료 저장 실패');

  /* (c) 피치 작업완료 버튼 → pitch */
  const pitchBtn = w.document.getElementById('pitchCompleteBtn');
  assert.ok(pitchBtn, '#pitchCompleteBtn 없음');
  n = p.fx.pushes.length;
  pitchBtn.click();
  await sleep(80);
  const pitchPushes = p.fx.pushes.slice(n).filter(x => x.v && x.v.zoneId === 'pitch');
  assert.ok(pitchPushes.length >= 1, '피치 작업완료 저장 뒤 pitch 송신이 없다');
  const pr = JSON.parse(w.localStorage.getItem('jisu-pitch-records-v1') || '{}')[KST];
  assert.equal(pr.workState, 'done', '피치 작업완료 저장 실패');

  /* (d) 환경 설비 작업완료(대기→작업중→작업완료) → env */
  w.jisuEnvShowUnit('1,2');
  const eqBtn = w.document.querySelector('[data-env-eq="분체"]');
  assert.ok(eqBtn, '환경 설비 버튼 없음');
  n = p.fx.pushes.length;
  eqBtn.click();                                  // 대기 → 작업중 (송신 없음)
  assert.equal(p.fx.pushes.length, n, '환경 작업중에 이펙트를 보냈다');
  eqBtn.click();                                  // 작업중 → 작업완료 (송신)
  assert.equal(p.fx.pushes.length, n + 1, '환경 설비 완료 저장 뒤 env 송신이 없다');
  assert.equal(p.fx.pushes[p.fx.pushes.length - 1].v.zoneId, 'env');
  eqBtn.click();                                  // 작업완료 → 대기 (송신 없음)
  assert.equal(p.fx.pushes.length, n + 1, '환경 완료 해제에 이펙트를 보냈다');

  /* 메인통로 하위 2호기 완료도 env */
  w.jisuEnvShowUnit('메인통로');
  const aisleBtn = w.document.querySelector('[data-env-aisle="2호기"]');
  assert.ok(aisleBtn, '메인통로 2호기 버튼 없음');
  n = p.fx.pushes.length;
  aisleBtn.click(); aisleBtn.click();
  assert.equal(p.fx.pushes.length, n + 1, '메인통로 완료 저장 뒤 env 송신이 없다');
  assert.equal(p.fx.pushes[p.fx.pushes.length - 1].v.zoneId, 'env');
  await sleep(450);   /* 피치 완료 보관함 비동기 꼬리가 끝난 뒤 창을 닫는다 */
});
