// 실행: NODE_PATH=<jsdom 설치 경로> node --test tests/pillar-3d-20261130.test.js
//        (개별 실행: NODE_PATH=<jsdom 설치 경로> node tests/pillar-3d-20261130.test.js JISU/index.html)
// 2026-11-30 수뽕 님 확정: 지도 구역 버튼 아래에 '2안 반투명 유리 3D 기둥'을 세운다.
//   · 완료 건수/비율만큼 기둥이 자라고 버튼이 그 위로 뜬다. 0건이면 기둥 없이 바닥.
//   · 완료 숫자는 기둥 위 배지가 아니라 버튼 캡슐 오른쪽 안쪽(.cmd-count, done/total).
//   · 기존 상태색(st-wait/st-part/st-work/st-done/st-urgent/st-flash-green) 규칙은 그대로.
//   · 3동 라벨은 2동과 같은 '건물 위쪽' 자리로 (place3 가 라벨을 따라가지 않게 분리).
//   · 전 해상도 최악 조건(전 구역 3/3) 겹침 0px 이 되도록 기둥 최대 높이를 실측으로 제한.
// jsdom + 가짜 Firebase + 가짜 IndexedDB. 네트워크·운영 DB·푸시 서버로 나가지 않는다.
const fs = require('fs');
const path = require('path');
const assert = require('assert/strict');
const { test } = require('node:test');
const { JSDOM, VirtualConsole } = require('jsdom');
const { makeFakeFirebase } = require('./integration/fakefb');

const FILE = process.argv[2] && !process.argv[2].endsWith('.test.js') ? process.argv[2] : path.join(__dirname, '..', 'JISU', 'index.html');
const html = fs.readFileSync(FILE, 'utf8');
const KEY = 'jisu-commands-v1';
const sleep = ms => new Promise(r => setTimeout(r, ms));
const today = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Seoul', year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date());
const md = today.slice(5, 7) + '. ' + today.slice(8, 10) + '.';
const nowHM = (() => { const p = Object.fromEntries(new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Seoul', hour: '2-digit', minute: '2-digit', hour12: false }).formatToParts(new Date()).map(x => [x.type, x.value])); return (p.hour === '24' ? '00' : p.hour) + ':' + p.minute; })();

/* 18시/08시 마감선 뒤에 완료된 카드라야 화면에 남는다(마감되면 closed 로 숨는다) */
const AT_DONE = md + ' ' + nowHM;
const AT_PLAN = md + ' 08:00';

const lateErrors = [];
process.on('unhandledRejection', e => lateErrors.push(String((e && e.message) || e).slice(0, 160)));

const opened = [];
function softClose(w) {
  try { w.__jisuClosed = true; } catch (_) { }
  try { (w.__jisuTimers || new Set()).forEach(id => { try { w.clearTimeout(id); w.clearInterval(id); } catch (_) { } }); } catch (_) { }
  try { (w.__jisuTimers || new Set()).clear(); } catch (_) { }
}
const finish = async () => { opened.forEach(softClose); await sleep(200); opened.forEach(w => { try { w.close(); } catch (_) { } }); await sleep(300); };
if (typeof test.after === 'function') test.after(finish);

/* 구역별 카드 만들기 — done/total/urgent */
function cards(spec) {
  const out = [];
  Object.keys(spec).forEach(z => {
    const [done, total, urg] = spec[z];
    for (let i = 0; i < total; i++) {
      const x = { id: 'p3_' + z + '_' + i, target: z, kind: 'instruction', text: z + ' 작업 ' + (i + 1), at: AT_PLAN, day: today };
      if (i < done) { x.completed = true; x.completedAt = AT_DONE; }
      if (urg && i >= done) x.urgent = true;
      out.push(x);
    }
  });
  return out;
}

const MIXED = {
  outbound: [4, 6, true], inbound: [3, 3, false], packaging: [2, 4, false], 'packaging-d': [1, 2, false],
  pitch: [1, 3, false], environment: [5, 5, false], 'production-a': [3, 3, false], 'production-b': [2, 3, false],
  'production-c': [0, 3, false], 'production-d': [3, 3, false], 'production-e': [1, 3, false],
  'production-f': [0, 3, false], 'production-g': [2, 3, false], 'production-h': [3, 3, false]
};
const ALL_MAX = Object.fromEntries(Object.keys(MIXED).map(k => [k, [3, 3, false]]));

async function loadPage(commands, { zoom } = {}) {
  const errors = [];
  const vc = new VirtualConsole();
  const envOnly = m => /Not implemented: HTMLCanvasElement\.prototype\.getContext|Not implemented: HTMLMediaElement\.prototype/.test(m);
  vc.on('jsdomError', e => { const m = String(e.message || e); if (!envOnly(m)) errors.push('jsdom: ' + m.slice(0, 200)); });
  vc.on('error', (...a) => errors.push('error: ' + a.map(String).join(' ').slice(0, 200)));
  const fidb = require('fake-indexeddb');
  const fake = makeFakeFirebase();
  const dom = new JSDOM(html, {
    url: 'https://jisu.test/POSCO-M/JISU/index.html',
    runScripts: 'dangerously', pretendToBeVisual: true, virtualConsole: vc,
    beforeParse(w) {
      w.firebase = fake.firebase;
      w.indexedDB = fidb.indexedDB;
      ['IDBKeyRange', 'IDBObjectStore', 'IDBIndex', 'IDBCursor', 'IDBCursorWithValue', 'IDBDatabase', 'IDBTransaction', 'IDBRequest', 'IDBOpenDBRequest', 'IDBFactory', 'IDBVersionChangeEvent'].forEach(n => { if (fidb[n]) w[n] = fidb[n]; });
      w.alert = () => { }; w.confirm = () => true;
      w.matchMedia = w.matchMedia || (() => ({ matches: false, addListener() { }, removeListener() { }, addEventListener() { }, removeEventListener() { } }));
      w.ResizeObserver = w.ResizeObserver || class { observe() { } unobserve() { } disconnect() { } };
      w.IntersectionObserver = w.IntersectionObserver || class { observe() { } unobserve() { } disconnect() { } };
      w.scrollTo = () => { };
      w.fetch = () => Promise.resolve({ ok: true, json: () => Promise.resolve({}), text: () => Promise.resolve('') });
      w.__jisuClosed = false;
      w.__jisuTimers = new Set();
      const _st = w.setTimeout.bind(w), _si = w.setInterval.bind(w);
      w.setTimeout = (fn, ms, ...a) => { const id = _st(() => { w.__jisuTimers.delete(id); if (!w.__jisuClosed) fn(...a); }, ms); w.__jisuTimers.add(id); return id; };
      w.setInterval = (fn, ms, ...a) => { const id = _si(() => { if (!w.__jisuClosed) fn(...a); }, ms); w.__jisuTimers.add(id); return id; };
      w.localStorage.setItem(KEY, JSON.stringify(commands));
      w.localStorage.setItem('jisu-memos-v1', '[]');
    }
  });
  opened.push(dom.window);
  await sleep(1200);
  if (zoom) dom.window.document.documentElement.style.setProperty('--ui-z', String(zoom));
  return { w: dom.window, dom, errors };
}

const zoneBtn = (w, k) => w.document.querySelector('#mapStage [data-toggle-zone="' + k + '"]');
const wrapOf = (w, k) => w.document.getElementById('hotspot-' + k) || (zoneBtn(w, k) && zoneBtn(w, k).closest('.hotspot-wrapper'));

/* jsdom 은 레이아웃이 없어 모든 rect 가 0 이다 — 412×915 에서 실측한 값을 그대로 넣어 렌더 경로를 검사한다. */
function fakeLayout(w, boxes) {
  const stage = w.document.getElementById('mapStage');
  const R = b => ({ left: b.x - b.w / 2, top: b.y - b.h / 2, right: b.x + b.w / 2, bottom: b.y + b.h / 2, width: b.w, height: b.h, x: b.x - b.w / 2, y: b.y - b.h / 2 });
  stage.getBoundingClientRect = () => R({ x: 100, y: 300, w: 400, h: 223 });   /* 지도 400×223 */
  Object.keys(boxes).forEach(k => {
    const b = boxes[k];
    const wrap = wrapOf(w, k), btn = zoneBtn(w, k);
    if (!wrap || !btn) return;
    wrap.getBoundingClientRect = () => R(b);              /* wrapper 중심 = 구역 기준점 */
    btn.getBoundingClientRect = () => R(b);
  });
}

/* 412 실측 배치 (지도 400×223 기준 상대좌표 → 화면좌표) */
function layout412() {
  const SX = 100, SY = 300;
  const z = {
    outbound: [90.9, 45.9, 74.5, 22.6], inbound: [97.6, 152.3, 49.8, 19.0],
    packaging: [157.0, 45.9, 49.8, 19.0], 'packaging-d': [152.2, 152.3, 49.8, 19.0],
    pitch: [210.8, 45.9, 49.8, 19.0], environment: [9.9, 152.3, 49.8, 19.0],
    'production-a': [88.1, 89.4, 55.8, 19.1], 'production-b': [149.9, 89.4, 55.8, 19.1],
    'production-c': [211.6, 89.4, 55.8, 19.1], 'production-d': [273.9, 89.4, 56.8, 19.1],
    'production-e': [80.0, 191.7, 55.8, 19.1], 'production-f': [141.8, 191.7, 55.8, 19.1],
    'production-g': [204.0, 191.7, 56.8, 19.1], 'production-h': [266.8, 191.7, 56.8, 19.1]
  };
  const out = {};
  Object.keys(z).forEach(k => { out[k] = { x: SX + z[k][0], y: SY + z[k][1], w: z[k][2], h: z[k][3] }; });
  return out;
}

test('2안 유리 기둥 — 완료 수만큼 자라고, 0건은 기둥이 없고, 숫자는 캡슐 안쪽(.cmd-count)에 붙는다', async () => {
  const p = await loadPage(cards(MIXED));
  const w = p.w;
  try {
    fakeLayout(w, layout412());
    w.jisuPillar.apply(true);
    assert.equal(p.errors.length, 0, p.errors.join(' | '));
    assert.ok(w.document.body.classList.contains('p3-view'), 'p3-view 클래스가 없다');
    const geo = w.p3Geo;
    assert.ok(geo && geo.narrow === true, 'geoT 이 좁은 화면으로 인식되지 않았다: ' + JSON.stringify(geo));
    assert.ok(geo.W > 6 && geo.W < 10, '기둥 폭(W)이 412 기준 6.5~9.5 범위가 아니다: ' + geo.W);
    assert.ok(geo.Hmax > 4 && geo.Hmax <= 13, '기둥 최대 높이가 412 기준을 벗어났다: ' + geo.Hmax);
    assert.ok(geo.liftCap > 0 && isFinite(geo.liftCap), 'lift 상한이 계산되지 않았다: ' + geo.liftCap);

    Object.keys(MIXED).forEach(k => {
      const [done, total] = MIXED[k];
      const wrap = wrapOf(w, k), btn = zoneBtn(w, k);
      const tower = wrap.querySelector('.p3-tower');
      const chip = btn.querySelector('.cmd-count');
      const h = parseFloat(wrap.dataset.p3h);
      const lift = parseFloat(wrap.style.getPropertyValue('--p3-lift') || '0');
      assert.ok(chip, k + ': 캡슐 안쪽에 완료 숫자(.cmd-count)가 없다');
      assert.equal(chip.textContent, done + '/' + total, k + ': 숫자가 done/total 형식이 아니다');
      assert.equal(chip.classList.contains('all-done'), done >= total, k + ': all-done 클래스가 틀렸다');
      if (done === 0) {
        assert.ok(!tower, k + ': 0건인데 기둥이 생겼다');
        assert.equal(h, 0, k + ': 0건인데 높이가 0이 아니다');
      } else {
        assert.ok(tower, k + ': 완료 건수가 있는데 기둥이 없다');
        assert.ok(tower.querySelector('.p3-frost'), k + ': 반투명 유리(프로스트) 층이 없다');
        assert.equal(tower.querySelectorAll('polygon.p3-face').length, 3, k + ': 기둥 3면이 아니다');
        assert.ok(h > 0.5 && h <= geo.Hmax + 0.05, k + ': 기둥 높이가 범위를 벗어났다: ' + h);
        assert.ok(lift > 0, k + ': 버튼이 기둥 위로 떠 있지 않다');
        /* 완료 비율^0.82 만큼만 자란다 */
        const want = Math.round(geo.Hmax * Math.pow(done / total, 0.82) * 10) / 10;
        assert.ok(Math.abs(h - want) < 0.11, k + ': 높이가 비율식과 다르다 ' + h + ' vs ' + want);
      }
    });

    /* 긴급 구역은 기둥도 빨강 계열 클래스 */
    assert.ok(wrapOf(w, 'outbound').querySelector('.p3-tower.p3-s-urgent'), '긴급 구역 기둥에 p3-s-urgent 가 없다');
    assert.ok(zoneBtn(w, 'outbound').classList.contains('st-urgent'), '긴급 상태색(st-urgent)이 사라졌다');
    assert.ok(zoneBtn(w, 'inbound').classList.contains('st-done'), '완료 상태색(st-done)이 사라졌다');
    assert.ok(zoneBtn(w, 'production-c').classList.contains('st-wait'), '대기 상태색(st-wait)이 사라졌다');
  } finally { softClose(w); }
});

test('최악 조건(전 구역 3/3)에서 (버튼+기둥) 상자끼리 겹치지 않는다 — 412·1366·1920 기하', async () => {
  const p = await loadPage(cards(ALL_MAX));
  const w = p.w;
  try {
    fakeLayout(w, layout412());
    w.jisuPillar.apply(true);
    assert.equal(p.errors.length, 0, p.errors.join(' | '));
    const geo = w.p3Geo;
    /* 실측값으로 만든 items 로 기하 계산을 다시 돌려, 예측 상자가 겹치지 않는지 확인 */
    const items = Object.keys(ALL_MAX).map(k => {
      const b = layout412()[k];
      return { zone: k, cx: b.x, cy: b.y, pw: b.w, ph: b.h, done: 3, total: 3, st: 'done' };
    });
    [['412', 400, 6.5, 13], ['1366', 1062, 15.9, 25], ['1920', 1493, 22.4, 35]].forEach(([name, sw, W, HmaxParam]) => {
      const g = { narrow: sw < 700, W: W, HmaxParam: HmaxParam, liftCap: Infinity, phMax: 0 };
      items.forEach(it => { g.phMax = Math.max(g.phMax, it.ph); });
      w.jisuPillar.fit(items, g, { top: 0, left: 0, width: sw, height: 223 });
      assert.ok(g.Hmax > 0 && g.Hmax <= HmaxParam, name + ': Hmax 범위 오류 ' + g.Hmax);
      const margin = g.narrow ? 2.5 : 3;
      const box = it => {
        const h = g.Hmax * Math.pow(it.done / it.total, 0.82);
        const lift = Math.min(it.ph / 2 + g.W + h + 3, g.liftCap);
        return { top: it.cy - it.ph / 2 - lift, bottom: it.cy, l: it.cx - Math.max(it.pw, 2 * g.W) / 2, r: it.cx + Math.max(it.pw, 2 * g.W) / 2 };
      };
      const boxes = items.map(it => ({ z: it.zone, b: box(it) }));
      for (let i = 0; i < boxes.length; i++) {
        for (let j = 0; j < boxes.length; j++) {
          if (i === j) continue;
          const A = boxes[i].b, B = boxes[j].b;
          if (A.bottom > B.bottom) continue;                       /* 위 구역 → 아래 구역 방향만 */
          if (B.l >= A.r || B.r <= A.l) continue;                  /* 가로로 떨어져 있으면 무관 */
          assert.ok(B.top >= A.bottom + margin - 0.51,
            name + ': ' + boxes[j].z + ' 상자가 위 구역 ' + boxes[i].z + ' 와 겹친다 (' + B.top.toFixed(1) + ' < ' + (A.bottom + margin).toFixed(1) + ')');
        }
      }
    });
  } finally { softClose(w); }
});

test('큰 화면 zoom(--ui-z) 만큼 올림 높이를 나눠 넣는다 — 버튼이 기둥보다 더 떠 보이지 않게', async () => {
  const p = await loadPage(cards(ALL_MAX), { zoom: 1.33 });
  const w = p.w;
  try {
    fakeLayout(w, layout412());
    w.jisuPillar.apply(true);
    const wrap = wrapOf(w, 'production-a');
    const lift = parseFloat(wrap.style.getPropertyValue('--p3-lift'));
    const geo = w.p3Geo;
    const ph = layout412()['production-a'].h;
    const h = parseFloat(wrap.dataset.p3h);
    const want = (ph / 2 + geo.W + h + 3) / 1.33;
    assert.ok(Math.abs(lift - want) < 0.6, 'zoom 보정이 틀렸다: ' + lift + ' vs ' + want.toFixed(1));
  } finally { softClose(w); }
});

test('3동 라벨 = 2동과 같은 건물 위쪽 자리 · 포장(3동) 버튼은 라벨을 따라가지 않는다', async () => {
  const p = await loadPage(cards(MIXED));
  const w = p.w;
  try {
    const d = w.document.querySelector('#mapStage .bldg-badge[data-bldg="D"]');
    const c = w.document.querySelector('#mapStage .bldg-badge[data-bldg="C"]');
    assert.ok(d && c, '2동·3동 라벨이 없다');
    const dStyle = d.getAttribute('style') || '';
    assert.match(dStyle, /left:\s*69\.9%/, '3동 라벨 가로 위치가 2동과 같은 자리(69.9%)가 아니다: ' + dStyle);
    assert.match(dStyle, /top:\s*66\.8%/, '3동 라벨이 건물 위쪽(66.8%)이 아니다: ' + dStyle);
    /* 2동 라벨은 그대로 (지붕 위쪽) */
    const cStyle = c.getAttribute('style') || '';
    assert.match(cStyle, /left:\s*69\.9%/, '2동 라벨 위치가 바뀌었다: ' + cStyle);
    /* 라벨 이동이 포장(3동) 버튼 위치를 끌고 가지 않도록 place3 가 라벨을 읽지 않는다 */
    const place3 = html.slice(html.indexOf('const place3='), html.indexOf('const place4='));
    assert.ok(place3.indexOf('dLbl') === -1 && place3.indexOf('style.top') === -1, 'place3 가 아직 3동 라벨로 세로 위치를 잡는다');
    const packD = w.document.getElementById('hotspot-packaging-d');
    assert.match(packD.getAttribute('style') || '', /top:\s*71\.5%/, '포장(3동) 기본 세로 위치가 71.5%가 아니다');
    /* 좁은 화면에서는 CSS 로 68.8% 에 놓는다 */
    assert.match(html, /#hotspot-packaging-d \{ top: 68\.8% !important; left: 61\.6% !important; \}/, '좁은 화면 포장(3동) 위치 규칙이 없다');
  } finally { softClose(w); }
});

test('기존 버튼 상태색·깜빡임 규칙은 그대로 (2안은 높이만 더한다)', async () => {
  const p = await loadPage(cards(MIXED));
  const w = p.w;
  try {
    const css = html;
    /* 상태 클래스 6종 + 긴급 + 특이사항·사진 10초 깜빡임 규칙 */
    ['st-none', 'st-wait', 'st-part', 'st-work', 'st-done', 'st-carry', 'st-urgent', 'st-flash-green'].forEach(c => {
      assert.ok(css.indexOf(c) > -1, c + ' 규칙이 사라졌다');
    });
    assert.match(css, /var FLASH_MS = 10000;/, '특이사항·사진 10초 깜빡임이 바뀌었다');
    assert.ok(css.indexOf("var CLS = 'st-flash-green'") > -1, '깜빡임 클래스(st-flash-green)가 사라졌다');
    /* 2안 CSS 는 transform(올림)만 건드리고 상태색 배경 규칙은 만들지 않는다 */
    const block = css.slice(css.indexOf('<style id="pillar3d-css">'), css.indexOf('<script id="pillar3d-js">'));
    assert.ok(block.indexOf('translateY') > -1, '기둥 CSS 에 버튼 올림(translateY)이 없다');
    assert.ok(!/\.st-(done|urgent|part|wait|work)[^{]*\{[^}]*background/.test(block), '2안 CSS 가 상태색 배경을 덮어쓴다');
    /* renderCards 는 이제 .cmd-count 를 지우지 않고 숫자를 넣는다 */
    const rc = css.slice(css.indexOf('function renderCards()'), css.indexOf('function renderCards()') + 400);
    assert.ok(rc.indexOf('jisuZoneCount') > -1 || css.indexOf('window.jisuZoneCount(b, done, work.length)') > -1, 'renderCards 가 완료 숫자를 넣지 않는다');
  } finally { softClose(w); }
});

test('카드가 없으면 기둥도 숫자도 없다 (0건 = 바닥)', async () => {
  const p = await loadPage([]);
  const w = p.w;
  try {
    fakeLayout(w, layout412());
    w.jisuPillar.apply(true);
    const stage = w.document.getElementById('mapStage');
    assert.equal(stage.querySelectorAll('.p3-tower').length, 0, '카드가 없는데 기둥이 생겼다');
    assert.equal(stage.querySelectorAll('button.hotspot-pill[data-toggle-zone] .cmd-count').length, 0, '카드가 없는데 숫자 칩이 생겼다');
    assert.equal(p.errors.length, 0, p.errors.join(' | '));
  } finally { softClose(w); }
});
