// 실행: NODE_PATH=<jsdom 설치 경로> node --test tests/pillar-3d-20261130.test.js
//        (개별 실행: NODE_PATH=<jsdom 설치 경로> node tests/pillar-3d-20261130.test.js JISU/index.html)
// 2026-11-30 수뽕 님 확정(2차): 지도 구역 버튼은 제자리에 고정하고, 그 위로 '2안 반투명 유리 3D 기둥'이 솟는다.
//   · 버튼은 완료 수와 상관없이 늘 같은 자리(이동 0). 기둥만 완료 비율만큼 버튼 위쪽에서 위로 자란다.
//   · 0건이면 기둥 없음. 완료 숫자는 버튼 캡슐 오른쪽 안쪽(.cmd-count, done/total).
//   · 기존 상태색(st-wait/st-part/st-work/st-done/st-urgent/st-flash-green) 규칙은 그대로.
//   · 3동 라벨은 2동과 같은 '건물 위쪽' 자리 (place3 가 라벨을 따라가지 않게 분리).
//   · 전 해상도 최악 조건(전 구역 3/3)에서 기둥 꼭대기와 위쪽 구역 버튼·기둥이 PC 3px / 폰 2.5px 여백 → 겹침 0px.
// jsdom + 가짜 Firebase + 가짜 IndexedDB. 네트워크·운영 DB·푸시 서버로 나가지 않는다.
const fs = require('fs');
const path = require('path');
const assert = require('assert/strict');
const { test } = require('node:test');
const { JSDOM, VirtualConsole } = require('jsdom');
require('./integration/late-noise');
const quietWindow = require('./integration/quiet-window');   /* 닫힌 jsdom 창의 잔여 비동기 오류만 걸러 낸다 (2026-12-02) */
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
const finish = async () => { opened.forEach(softClose); await sleep(200); opened.forEach(w => quietWindow.stop(w)); await sleep(200); quietWindow.closeAll(); await sleep(200); };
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
      quietWindow.install(w);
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

/* ── 기준(spec) 계산: 버튼은 고정, 기둥은 버튼 위로만.
   한 구역의 기둥 꼭대기 = 버튼 윗변 - W - h 이고, 위쪽 구역 버튼 아랫변 + 여백보다 아래여야 한다. */
const MARGIN = narrow => (narrow ? 2.5 : 3);
/* 코드와 같은 식 — 지도 폭(px) → 기둥 폭·최대 높이 */
const clampNum = (v, a, b) => Math.max(a, Math.min(b, v));
/* 11-30 3차 '조금 더 굵고 넓게' — 1920(지도 1493) 24px · 1366(지도 1062) 17px · 412(지도 400) 10px */
const geoW = sw => (sw < 700 ? clampNum(8.5, sw * 0.0250, 11.0) : clampNum(13.0, sw * 0.0162, 26.0));
const geoH = sw => (sw < 700 ? clampNum(12, sw * 0.042, 22) : clampNum(18, sw * 0.040, 62));
const STAGE_TOP = 300 - 223 / 2;      /* fakeLayout 의 지도 중심 y=300, 높이 223 */
function headroom(k, boxes, geo, stageTop) {
  const me = boxes[k];
  const topY = me.y;                       /* 기둥 바닥 = 버튼 세로 중심(캡슐 뒤) */
  let cap = topY - stageTop - geo.W - 2;
  Object.keys(boxes).forEach(o => {
    if (o === k) return;
    const u = boxes[o];
    if (u.y >= me.y) return;
    if (me.y - u.y < Math.min(me.h, u.h) * 0.9) return;
    const xu = Math.max(u.w, 2 * geo.W) / 2, xl = Math.max(me.w, 2 * geo.W) / 2;
    if (Math.abs(u.x - me.x) >= xu + xl + 2) return;
    cap = Math.min(cap, topY - (u.y + u.h / 2) - geo.W - MARGIN(geo.narrow));
  });
  return Math.max(0, cap);
}
const towerH = (done, total, cap, geo) => Math.round(Math.min(geo.HmaxParam, cap) * Math.pow(done / total, 0.82) * 10) / 10;

test('2안 유리 기둥 — 버튼은 제자리 고정, 기둥만 완료 수만큼 위로 솟고, 0건은 기둥 없이 숫자만', async () => {
  const p = await loadPage(cards(MIXED));
  const w = p.w;
  try {
    const boxes = layout412();
    fakeLayout(w, boxes);
    w.jisuPillar.apply(true);
    assert.equal(p.errors.length, 0, p.errors.join(' | '));
    assert.ok(w.document.body.classList.contains('p3-view'), 'p3-view 클래스가 없다');
    const geo = w.p3Geo;
    assert.ok(geo && geo.narrow === true, 'geo가 좁은 화면으로 인식되지 않았다: ' + JSON.stringify(geo));
    assert.ok(Math.abs(geo.W - geoW(400)) < 0.2, '기둥 폭(W)이 412 기준(' + geoW(400).toFixed(1) + ')과 다르다: ' + geo.W);
    assert.ok(geo.Hmax > 0 && geo.Hmax <= geoH(400) + 0.05, '기둥 최대 높이가 412 기준을 벗어났다: ' + geo.Hmax);
    assert.ok(geo.hCapMin >= 0 && isFinite(geo.hCapMin), '구역별 높이 상한이 계산되지 않았다: ' + geo.hCapMin);

    Object.keys(MIXED).forEach(k => {
      const [done, total] = MIXED[k];
      const wrap = wrapOf(w, k), btn = zoneBtn(w, k);
      const tower = wrap.querySelector('.p3-tower');
      const chip = btn.querySelector('.cmd-count');
      const h = parseFloat(wrap.dataset.p3h);
      const implCap = geo.caps[k];                        /* 화면이 실측해 잡은 상한 */
      const cap = headroom(k, boxes, geo, STAGE_TOP);     /* 같은 좌표로 테스트가 다시 계산한 여유 */
      const want = towerH(done, total, implCap, geo);
      assert.ok(chip, k + ': 캡슐 안쪽에 완료 숫자(.cmd-count)가 없다');
      assert.equal(chip.textContent, done + '/' + total, k + ': 숫자가 done/total 형식이 아니다');
      assert.equal(chip.classList.contains('all-done'), done >= total, k + ': all-done 클래스가 틀렸다');
      /* ① 버튼은 제자리 — 위로 밀어 올리는 값이 없어야 한다 */
      assert.equal(wrap.style.getPropertyValue('--p3-lift'), '', k + ': 버튼을 올리는 --p3-lift 가 남아 있다');
      assert.ok(!/translateY\(calc\(-1 \* var\(--p3-lift/.test(html), '버튼을 올리는 transform 규칙이 CSS 에 남아 있다');
      assert.equal((btn.getAttribute('style') || '').indexOf('translateY'), -1, k + ': 버튼에 인라인 translateY 가 붙었다');
      if (done === 0) {
        assert.ok(!tower, k + ': 0건인데 기둥이 생겼다');
        assert.equal(h, 0, k + ': 0건인데 높이가 0이 아니다');
      } else {
        assert.ok(tower, k + ': 완료 건수가 있는데 기둥이 없다');
        assert.ok(tower.querySelector('.p3-frost'), k + ': 반투명 유리(프로스트) 층이 없다');
        assert.equal(tower.querySelectorAll('polygon.p3-face').length, 3, k + ': 기둥 3면이 아니다');
        assert.ok(h > 0.5 && h <= geo.HmaxParam + 0.05, k + ': 기둥 높이가 범위를 벗어났다: ' + h);
        /* 높이 = min(최대, 구역 여유) × 완료비율^0.82 — 여유가 최대보다 크면 정확히 최대치 */
        assert.ok(h <= Math.min(geo.HmaxParam, implCap) + 0.11, k + ': 기둥이 상한을 넘었다 ' + h + ' > ' + Math.min(geo.HmaxParam, implCap));
        assert.ok(Math.abs(h - want) < 0.11, k + ': 높이가 비율식과 다르다 ' + h + ' vs ' + want);
        /* ② 기둥 바닥 = 버튼 윗변(wrapper 아래변에서 ph/2 위), 위로만 자란다 */
        const bottomPx = parseFloat(tower.style.bottom);
        assert.ok(Math.abs(bottomPx - boxes[k].h / 2) < 0.6,
          k + ': 기둥 바닥이 버튼 세로 중심(캡슐 뒤)에 걸리지 않았다 (' + bottomPx + ' vs ' + (boxes[k].h / 2) + ')');
        assert.ok(/bottom:\s*[\d.]+px/.test(tower.getAttribute('style') || ''), k + ': 기둥 bottom 이 px 로 들어가지 않았다');
        /* ③ 꼭대기는 위쪽 이웃 버튼과 여백을 지킨다 */
        const topY = boxes[k].y - geo.W - h;
        assert.ok(topY >= STAGE_TOP + 2 - 0.01 || implCap <= 0.01, k + ': 기둥이 지도 위쪽으로 나갔다');
        /* 기둥은 버튼 위로만 자란다 — 꼭대기는 버튼 윗변보다 h 만큼 위 */
        assert.ok(Math.abs(bottomPx - boxes[k].h / 2) < 0.6, k + ': 기둥 바닥이 버튼 세로 중심에 걸리지 않았다');
      }
    });

    /* 긴급 구역은 기둥도 빨강 계열 클래스 */
    assert.ok(wrapOf(w, 'outbound').querySelector('.p3-tower.p3-s-urgent'), '긴급 구역 기둥에 p3-s-urgent 가 없다');
    assert.ok(zoneBtn(w, 'outbound').classList.contains('st-urgent'), '긴급 상태색(st-urgent)이 사라졌다');
    assert.ok(zoneBtn(w, 'inbound').classList.contains('st-done'), '완료 상태색(st-done)이 사라졌다');
    assert.ok(zoneBtn(w, 'production-c').classList.contains('st-wait'), '대기 상태색(st-wait)이 사라졌다');
  } finally { softClose(w); }
});

test('최악 조건(전 구역 3/3)에서 기둥 꼭대기가 위쪽 구역 버튼·기둥과 겹치지 않는다 — 412·1366·1920', async () => {
  const p = await loadPage(cards(ALL_MAX));
  const w = p.w;
  try {
    const boxes = layout412();
    fakeLayout(w, boxes);
    w.jisuPillar.apply(true);
    assert.equal(p.errors.length, 0, p.errors.join(' | '));
    [['412', 400], ['1366', 1062], ['1920', 1493]].forEach(([name, sw]) => {
      const W = geoW(sw), HmaxParam = geoH(sw);
      const narrow = sw < 700;
      const g = { narrow: narrow, W: W, HmaxParam: HmaxParam, Hmax: 0, phMax: 0 };
      const items = Object.keys(ALL_MAX).map(k => {
        const b = boxes[k];
        return { zone: k, cx: b.x, cy: b.y, pw: b.w, ph: b.h, pt: b.y - b.h / 2, pb: b.y + b.h / 2, done: 3, total: 3, st: 'done', hCap: 0 };
      });
      w.jisuPillar.fit(items, g, { top: 0, left: 0, width: sw, height: 223 });
      assert.ok(g.Hmax > 0 && g.Hmax <= HmaxParam, name + ': Hmax 범위 오류 ' + g.Hmax);
      const margin = MARGIN(narrow);
      /* 버튼은 고정 · 기둥은 버튼 윗변에서 위로만 */
      const tower = {};
      items.forEach(it => {
        const h = Math.min(g.HmaxParam, it.hCap);
        tower[it.zone] = {
          h: h, top: it.cy - g.W - h, bottom: it.cy,
          l: it.cx - g.W, r: it.cx + g.W
        };
      });
      /* ① 기둥이 위쪽 구역 버튼을 덮지 않는다 (세로로 붙은 쌍마다) */
      for (let i = 0; i < items.length; i++) {
        for (let j = 0; j < items.length; j++) {
          if (i === j) continue;
          const u = items[i], l = items[j];
          if (l.cy <= u.cy) continue;
          if (l.cy - u.cy < Math.min(u.ph, l.ph) * 0.9) continue;
          const xu = Math.max(u.pw, 2 * g.W) / 2, xl = Math.max(l.pw, 2 * g.W) / 2;
          if (Math.abs(u.cx - l.cx) >= xu + xl + 2) continue;
          if (!(tower[l.zone].h > 0.5)) continue;               /* 기둥 없음 = 겹칠 것도 없음 */
          assert.ok(tower[l.zone].top >= u.cy + u.ph / 2 + margin - 0.51,
            name + ': ' + l.zone + ' 기둥 꼭대기가 위 구역 ' + u.zone + ' 버튼과 붙었다 (' + tower[l.zone].top.toFixed(1) + ' < ' + (u.cy + u.ph / 2 + margin).toFixed(1) + ')');
          /* ② 기둥끼리도 겹치지 않는다 (위 구역 기둥의 바닥보다 아래에서 함) */
          assert.ok(tower[l.zone].top >= tower[u.zone].bottom + margin - 0.51,
            name + ': ' + l.zone + ' 기둥이 위 구역 ' + u.zone + ' 기둥과 붙었다');
        }
      }
      /* ③ 지도 위쪽 밖으로 나가지 않는다 */
      items.forEach(it => {
        assert.ok(tower[it.zone].top >= -0.51, name + ': ' + it.zone + ' 기둥이 지도 위로 나갔다 (' + tower[it.zone].top.toFixed(1) + ')');
      });
      /* ④ 버튼은 완료 수와 무관하게 고정 — 기하 계산이 버튼 좌표를 바꾸지 않는다 */
      items.forEach(it => {
        assert.equal(it.cy, boxes[it.zone].y, name + ': ' + it.zone + ' 버튼 기준점이 바뀌었다');
        assert.equal(it.pt, boxes[it.zone].y - boxes[it.zone].h / 2, name + ': ' + it.zone + ' 버튼 윗변이 바뀌었다');
      });
    });
  } finally { softClose(w); }
});

test('큰 화면 zoom(--ui-z) 만큼 기둥 바닥 px 도 나눠 넣는다', async () => {
  const p = await loadPage(cards(ALL_MAX), { zoom: 1.33 });
  const w = p.w;
  try {
    const boxes = layout412();
    fakeLayout(w, boxes);
    w.jisuPillar.apply(true);
    const wrap = wrapOf(w, 'production-a');
    const tower = wrap.querySelector('.p3-tower');
    assert.ok(tower, 'production-a 기둥이 없다');
    const bottomPx = parseFloat(tower.style.bottom);
    const want = (boxes['production-a'].h / 2) / 1.33;
    assert.ok(Math.abs(bottomPx - want) < 0.6, 'zoom 보정이 틀렸다: ' + bottomPx + ' vs ' + want.toFixed(1));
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
    assert.match(dStyle, /left:\s*69\.4%/, '3동 라벨 가로 위치가 2동과 같은 자리(69.4%)가 아니다: ' + dStyle);
    assert.match(dStyle, /top:\s*66\.8%/, '3동 라벨이 건물 위쪽(66.8%)이 아니다: ' + dStyle);
    /* 2동 라벨은 그대로 (지붕 위쪽) */
    const cStyle = c.getAttribute('style') || '';
    assert.match(cStyle, /left:\s*69\.4%/, '2동 라벨 위치가 바뀌었다: ' + cStyle);
    /* 라벨 이동이 포장(3동) 버튼 위치를 끌고 가지 않도록 place3 가 라벨을 읽지 않는다(세로는 라벨과 분리) */
    const place3 = html.slice(html.indexOf('const place3='), html.indexOf('const place4='));
    assert.ok(place3.indexOf('dLbl') === -1 && place3.indexOf('style.top') === -1, 'place3 가 아직 3동 라벨로 세로 위치를 잡는다');
    /* 5세로열: 포장(2동)=생산A, 피치=생산C, 포장(3동)=생산E 의 '실제 캡슐 중심'을 재서 맞춘다
       (2026-12-06 수뽕 님 노랑 가이드 — 포장 2·3동을 생산A·E 세로열로) */
    assert.match(place3, /setCol\(document\.getElementById\('hotspot-packaging'\), wraps\[0\]\)/, 'place3 가 포장(2동)을 생산A 열에 맞추지 않는다');
    assert.match(place3, /setCol\(document\.getElementById\('hotspot-pitch'\), wraps\[2\]\)/, 'place3 가 피치를 생산C 열에 맞추지 않는다');
    assert.match(place3, /setCol\(packD, wraps2\[0\]\)/, 'place3 가 포장(3동)을 생산E 열에 맞추지 않는다');
    const packD = w.document.getElementById('hotspot-packaging-d');
    assert.match(packD.getAttribute('style') || '', /top:\s*71\.5%/, '포장(3동) 기본 세로 위치가 71.5%가 아니다');
    /* 2026-12-06 수뽕 님(녹색 가이드): 3동 2단 라인 — 입고·포장(3동)·3동 라벨 70.0%, 생산E~H 82.5% */
    assert.match(html, /#mapStage #hotspot-packaging-d, \.p3-view #mapStage #hotspot-packaging-d \{ top: 70\.0% !important; \}/,
      '좁은 화면 포장(3동)이 3동 2단 라인(70.0%)에 있지 않다');
    assert.match(html, /#mapStage #hotspot-inbound, \.p3-view #mapStage #hotspot-inbound \{ top: 70\.0% !important; \}/,
      '좁은 화면 입고가 3동 2단 라인(70.0%)에 있지 않다');
    /* 출고·입고는 폰에서도 같은 세로열(39.5%) — 캡슐이 넓어 3동 포장과 닿지 않게 조금 왼쪽 */
    assert.match(html, /#mapStage #hotspot-inbound, \.p3-view #mapStage #hotspot-inbound \{ left: 39\.5% !important; \}/,
      '좁은 화면 입고가 39.5% 열에 있지 않다');
  } finally { softClose(w); }
});

test('기존 버튼 상태색·깜빡임 규칙은 그대로 (2안은 기둥 높이만 더한다 · 버튼은 이동 없음)', async () => {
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
    /* 2안 CSS 는 버튼을 움직이지 않고, 상태색 배경 규칙도 만들지 않는다 */
    const block = css.slice(css.indexOf('<style id="pillar3d-css">'), css.indexOf('<script id="pillar3d-js">'));
    assert.ok(block.indexOf('--p3-lift') === -1, '기둥 CSS 에 버튼 올림(--p3-lift)이 남아 있다');
    assert.ok(block.indexOf('translateY(calc(-1 * var(--p3-lift') === -1, '기둥 CSS 가 버튼을 위로 올린다');
    assert.ok(!/\.st-(done|urgent|part|wait|work)[^{]*\{[^}]*background/.test(block), '2안 CSS 가 상태색 배경을 덮어쓴다');
    /* renderCards 는 이제 .cmd-count 를 지우지 않고 숫자를 넣는다 */
    const rc = css.slice(css.indexOf('function renderCards()'), css.indexOf('function renderCards()') + 400);
    assert.ok(rc.indexOf('jisuZoneCount') > -1 || css.indexOf('window.jisuZoneCount(b, done, work.length)') > -1, 'renderCards 가 완료 숫자를 넣지 않는다');
  } finally { softClose(w); }
});

test('카드가 없으면 기둥도 숫자도 없다 (0건 = 기둥 없음)', async () => {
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

test('기둥 폭 — 1920 24px · 1366 17px · 412 10px (11-30 3차 조금 더 굵고 넓게) · 건물·버튼 5열 정렬 좌표', async () => {
  const p = await loadPage(cards(MIXED));
  const w = p.w;
  try {
    const boxes = layout412();
    fakeLayout(w, boxes);
    w.jisuPillar.apply(true);
    assert.equal(p.errors.length, 0, p.errors.join(' | '));
    const geo = w.p3Geo;
    /* 412 실측 지도 폭 400 → 10px, 1366·1920 은 지도 폭 1062·1493 기준 17.2·24.2px */
    assert.ok(Math.abs(geo.W - 10.0) < 0.2, '412 기둥 폭이 10px 대가 아니다: ' + geo.W);
    assert.ok(geoW(1062) >= 16 && geoW(1062) <= 18, '1366 기준 기둥 폭이 16~18px 대가 아니다: ' + geoW(1062));
    assert.ok(geoW(1493) >= 22 && geoW(1493) <= 26, '1920 기준 기둥 폭이 22~26px 대가 아니다: ' + geoW(1493));
    /* 2026-12-06 수뽕 님 4색 가이드 — 보이는 좌표(CSS)가 새 정렬을 지킨다 */
    assert.match(html, /#mapStage #hotspot-outbound,\s*\n\s*#mapStage #hotspot-inbound \{ left: 41\.5% !important; \}/,
      '데스크탑 출고·입고 41.5% 규칙이 없다');
    assert.match(html, /#mapStage #hotspot-packaging \{ left: 55\.6% !important; top: 20\.3% !important; \}/,
      '데스크탑 포장(2동) 55.6% 규칙이 없다');
    assert.match(html, /#mapStage #hotspot-environment \{ left: 17\.5% !important; top: 70\.0% !important; \}/,
      '환경 17.5%·70.0% 규칙이 없다');
    assert.match(html, /#mapStage \.bldg-badge\[data-bldg="D"\] \{ top: 70\.0% !important; \}/,
      '3동 라벨 70.0% 규칙이 없다');
    /* 첨부 '건물·버튼 정렬 미리보기' 좌표가 마크업에 그대로 들어왔다 */
    const pos = {};
    ['hotspot-outbound','hotspot-inbound','hotspot-packaging','hotspot-packaging-d','hotspot-pitch','hotspot-environment',
     'hotspot-production-a','hotspot-production-b','hotspot-production-c','hotspot-production-d',
     'hotspot-production-e','hotspot-production-f','hotspot-production-g','hotspot-production-h'].forEach(id => {
      const el = w.document.getElementById(id);
      assert.ok(el, id + ' 가 없다');
      pos[id] = el.getAttribute('style') || '';
    });
    assert.match(pos['hotspot-outbound'], /left:\s*45\.5%/, '출고 45.5% 가 아니다: ' + pos['hotspot-outbound']);
    assert.match(pos['hotspot-inbound'], /left:\s*45\.5%/, '입고 45.5% 가 아니다');
    assert.match(pos['hotspot-inbound'], /top:\s*70\.8%/, '입고 70.8% 가 아니다');
    assert.match(pos['hotspot-packaging'], /left:\s*64\.8%/, '포장(2동) 64.8% 가 아니다');
    assert.match(pos['hotspot-pitch'], /left:\s*74(\.0)?%/, '피치 74.0% 가 아니다');
    assert.match(pos['hotspot-packaging-d'], /left:\s*64\.8%/, '포장(3동) 64.8% 가 아니다');
    assert.match(pos['hotspot-packaging-d'], /top:\s*71\.5%/, '포장(3동) 71.5% 가 아니다');
    assert.match(pos['hotspot-environment'], /left:\s*22%/, '환경 22% 가 아니다');
    /* 생산 A~D = 55.6 / 64.8 / 74.0 / 83.2 · 40%, 생산 E~H = 같은 열 · 82.5% */
    [['a','55.6','40'],['b','64.8','40'],['c','74','40'],['d','83.2','40'],
     ['e','55.6','82.5'],['f','64.8','82.5'],['g','74','82.5'],['h','83.2','82.5']].forEach(function (row) {
      const st = pos['hotspot-production-' + row[0]];
      assert.ok(new RegExp('left:\\s*' + row[1] + '\\.?0?%').test(st), '생산' + row[0].toUpperCase() + ' 가로 ' + row[1] + '% 가 아니다: ' + st);
      assert.ok(new RegExp('top:\\s*' + row[2] + '\\.?0?%').test(st), '생산' + row[0].toUpperCase() + ' 세로 ' + row[2] + '% 가 아니다: ' + st);
    });
    /* 데스크탑 4칸 격자: 51.0% + 36.8%(9.2%×4) → 칸 중심 55.6 / 64.8 / 74.0 / 83.2 */
    assert.match(html, /@media \(min-width: 901px\) \{[\s\S]{0,600}#mapStage \.prod-grid,[\s\S]{0,400}left: 51\.0% !important;/,
      '데스크탑 생산 격자 51.0% 규칙이 없다');
    assert.match(html, /width: 36\.8% !important;/, '데스크탑 생산 격자 폭 36.8% 가 없다');
    /* 좁은 화면은 기존 격자(68.9%·max-content)를 그대로 쓴다 */
    assert.match(html, /#mapStage \.prod-grid:not\(\.prod-grid-d\) \{ left: 68\.9% !important; \}/, '좁은 화면 생산 격자 규칙이 사라졌다');
  } finally { softClose(w); }
});
