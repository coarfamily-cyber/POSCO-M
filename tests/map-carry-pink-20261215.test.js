// 실행: NODE_PATH=<jsdom 설치 경로> node --test tests/map-carry-pink-20261215.test.js
// 2026-12-15 수뽕 님 확정(1안): 지도 구역 버튼에 **미완료 이월 작업**이 1건이라도 있으면
//   버튼 전체가 핑크빛(rgba(236,72,153,.60)) + 앞 점 핑크(#ec4899) = 완료(파랑)·긴급(빨강)처럼 한눈에 보인다.
//   · 이월은 기본 상태(st-wait·st-work·st-part) 위에 함께 붙는 겹침 클래스 — 버튼 전체 색은 하나만 칠한다.
//   · 완료(st-done)·긴급(st-urgent)·10초 녹색(st-flash-green)이 이월보다 위. 정비(st-warn)는 노란 깜빡임을 유지하며 바탕만 핑크.
//   · 완료된 이월 카드는 이월로 치지 않는다(파란불 그대로).
// jsdom + 가짜 Firebase + 가짜 IndexedDB. 네트워크·운영 DB·푸시 서버로 나가지 않는다.
const fs = require('fs');
const path = require('path');
const assert = require('assert/strict');
const { test } = require('node:test');
const { JSDOM, VirtualConsole } = require('jsdom');
require('./integration/late-noise');
const quietWindow = require('./integration/quiet-window');
const { makeFakeFirebase } = require('./integration/fakefb');
const FILE = process.argv[2] && !process.argv[2].endsWith('.test.js') ? process.argv[2] : path.join(__dirname, '..', 'JISU', 'index.html');
const html = fs.readFileSync(FILE, 'utf8');
const KEY = 'jisu-commands-v1';
const MKEY = 'jisu-memos-v1';
const ST = ['st-none', 'st-wait', 'st-part', 'st-work', 'st-done', 'st-carry'];
const sleep = ms => new Promise(r => setTimeout(r, ms));
const today = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Seoul', year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date());
const md = today.slice(5, 7) + '. ' + today.slice(8, 10) + '.';
const nowHM = (() => { const p = Object.fromEntries(new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Seoul', hour: '2-digit', minute: '2-digit', hour12: false }).formatToParts(new Date()).map(x => [x.type, x.value])); return (p.hour === '24' ? '00' : p.hour) + ':' + p.minute; })();
const NOW = md + ' ' + nowHM;
/* 어제 날짜(이월 표시의 기준) */
const yday = (() => { const d = new Date(); d.setDate(d.getDate() - 1); return new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Seoul', year: 'numeric', month: '2-digit', day: '2-digit' }).format(d); })();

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

/* 이월 판정은 파일의 기존 isCarryover 를 그대로 쓴다 —
   {carryCount, carryFrom, origDay(어제)} 또는 day 가 어제 이전인 미완료 카드. */
function carry(id, target, text, extra) {
  return Object.assign({ id, target, kind: 'instruction', text, at: NOW, day: today, carryCount: 2, carryFrom: 'src-' + id, origDay: yday }, extra || {});
}
function plain(id, target, text, extra) {
  return Object.assign({ id, target, kind: 'instruction', text, at: NOW, day: today }, extra || {});
}
/* 구역별 시나리오
   outbound       : 이월 1건(미완료)                  → st-wait + st-carry (핑크)
   inbound        : 이월 1건 완료 + 일반 1건 미완료    → st-part (이월 아님, 파란 점)
   packaging      : 이월 1건 + 작업중 1건              → st-work + st-carry (핑크)
   packaging-d    : 일반 1건 미완료                    → st-wait (이월 아님)
   pitch          : 이월 1건 + 긴급 1건                → st-urgent (빨강이 이김)
   production-a   : 전부 완료                          → st-done (파랑)
   production-b   : 이월 1건 완료만                     → st-done (핑크 아님)
   production-c   : 이월 1건 + 일부 완료(1/2)           → st-part + st-carry (핑크)
   environment    : 이월 1건                            → st-wait + st-carry (핑크)
*/
function items() {
  return [
    carry('c1', 'outbound', '출고 C3B 20 TON'),
    carry('i1', 'inbound', '입고 L1 18 TON', { completed: true, completedAt: NOW }),
    plain('i2', 'inbound', '입고 RAS-2 5 TON'),
    carry('k1', 'packaging', '포장 C3B 2 LOT'),
    plain('k2', 'packaging', '포장 잔량 정리', { working: true, startedAt: NOW }),
    plain('d1', 'packaging-d', '3동 포장 5 TON'),
    carry('t1', 'pitch', '피치 자재 이월'),
    plain('t2', 'pitch', '피치 1호기 긴급', { urgent: true }),
    plain('a1', 'production-a', 'A라인 75 TON', { completed: true, completedAt: NOW }),
    carry('b1', 'production-b', 'B라인 60 TON', { completed: true, completedAt: NOW }),
    carry('h1', 'production-c', 'C라인 10 TON'),
    plain('h2', 'production-c', 'C라인 20 TON', { completed: true, completedAt: NOW }),
    carry('e1', 'environment', '환경 3호기 청소')
  ];
}

async function loadPage(seed) {
  const errors = [];
  const vc = new VirtualConsole();
  const envOnly = m => /Not implemented: HTMLCanvasElement\.prototype\.getContext/.test(m);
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
      w.alert = () => {}; w.confirm = () => true;
      w.matchMedia = w.matchMedia || (() => ({ matches: false, addListener() {}, removeListener() {}, addEventListener() {}, removeEventListener() {} }));
      w.ResizeObserver = w.ResizeObserver || class { observe() {} unobserve() {} disconnect() {} };
      w.IntersectionObserver = w.IntersectionObserver || class { observe() {} unobserve() {} disconnect() {} };
      w.scrollTo = () => {};
      w.fetch = () => Promise.resolve({ ok: true, json: () => Promise.resolve({}), text: () => Promise.resolve('') });
      w.__jisuClosed = false;
      w.__jisuTimers = new Set();
      const _st = w.setTimeout.bind(w), _si = w.setInterval.bind(w);
      w.setTimeout = (fn, ms, ...a) => { const id = _st(() => { w.__jisuTimers.delete(id); if (!w.__jisuClosed) fn(...a); }, ms); w.__jisuTimers.add(id); return id; };
      w.setInterval = (fn, ms, ...a) => { const id = _si(() => { if (!w.__jisuClosed) fn(...a); }, ms); w.__jisuTimers.add(id); return id; };
      if (w.requestAnimationFrame) { const _raf = w.requestAnimationFrame.bind(w); w.requestAnimationFrame = fn => { const id = _raf(t => { w.__jisuTimers.delete(id); if (!w.__jisuClosed) fn(t); }); w.__jisuTimers.add(id); return id; }; }
      Object.entries(seed || {}).forEach(([k, v]) => w.localStorage.setItem(k, v));
    }
  });
  opened.push(dom.window);
  await sleep(1600);
  return { w: dom.window, dom, errors };
}

const zoneBtn = (w, k) => w.document.querySelector('#mapStage [data-toggle-zone="' + k + '"]');
const sideBtn = (w, k) => w.document.querySelector('[data-zone-btn="' + k + '"]');
const baseState = el => ST.filter(c => c !== 'st-carry').filter(c => el.classList.contains(c));

test('미완료 이월이 있는 구역만 st-carry(핑크) — 완료·긴급·일부완료·작업중 우선순위', async () => {
  const p = await loadPage({ [KEY]: JSON.stringify(items()), [MKEY]: '[]' });
  const w = p.w;
  try {
    assert.equal(p.errors.length, 0, p.errors.join(' | '));

    const expectCarry = { outbound: 1, packaging: 1, 'production-c': 1, environment: 1 };
    /* 긴급+이월(pitch)은 클래스 둘 다 붙지만 CSS 에서 빨강이 이긴다 — 여기선 클래스 존재만 확인한다 */
    const expectNoCarry = { inbound: 1, 'packaging-d': 1, 'production-a': 1, 'production-b': 1 };
    Object.keys(expectCarry).forEach(k => {
      const b = zoneBtn(w, k);
      assert.ok(b, k + ' 지도 버튼이 없다');
      assert.ok(b.classList.contains('st-carry'), k + ': 미완료 이월이 있는데 st-carry 가 없다: ' + b.className);
      assert.ok(b.classList.contains('has-carry'), k + ': has-carry 보조 클래스가 없다: ' + b.className);
      assert.ok(!b.classList.contains('st-done'), k + ': 완료(파랑)와 이월(핑크)이 같이 붙었다: ' + b.className);
      const sb = sideBtn(w, k);
      if (sb) assert.ok(sb.classList.contains('st-carry'), k + ': 사이드바 버튼에 st-carry 가 없다: ' + sb.className);
    });
    Object.keys(expectNoCarry).forEach(k => {
      const b = zoneBtn(w, k);
      assert.ok(b, k + ' 지도 버튼이 없다');
      assert.ok(!b.classList.contains('st-carry'), k + ': 이월이 아닌데 핑크가 붙었다: ' + b.className);
    });

    /* 기본 상태는 그대로 — 이월은 겹침 클래스다 */
    assert.deepEqual(baseState(zoneBtn(w, 'outbound')), ['st-wait'], 'outbound 기본 상태: ' + zoneBtn(w, 'outbound').className);
    assert.deepEqual(baseState(zoneBtn(w, 'packaging')), ['st-work'], 'packaging 기본 상태: ' + zoneBtn(w, 'packaging').className);
    assert.deepEqual(baseState(zoneBtn(w, 'production-c')), ['st-part'], 'production-c 기본 상태: ' + zoneBtn(w, 'production-c').className);
    assert.deepEqual(baseState(zoneBtn(w, 'inbound')), ['st-part'], 'inbound 기본 상태: ' + zoneBtn(w, 'inbound').className);
    assert.deepEqual(baseState(zoneBtn(w, 'production-b')), ['st-done'], '완료된 이월만 있는 구역은 파랑: ' + zoneBtn(w, 'production-b').className);
    assert.ok(zoneBtn(w, 'pitch').classList.contains('st-urgent'), 'pitch: 긴급은 그대로: ' + zoneBtn(w, 'pitch').className);
    assert.ok(zoneBtn(w, 'pitch').classList.contains('st-carry'), 'pitch: 이월 클래스도 함께 붙어야 한다(색은 긴급이 이김): ' + zoneBtn(w, 'pitch').className);

    /* 이월 카드를 완료하면 핑크가 즉시 꺼지고 파란불로 넘어간다 */
    w.eval(`(()=>{const a=JSON.parse(localStorage.getItem('${KEY}')||'[]');const it=a.find(x=>x.id==='c1');it.completed=true;it.completedAt='${NOW}';localStorage.setItem('${KEY}',JSON.stringify(a));if(window.jisuStateRefresh)window.jisuStateRefresh();})()`);
    await sleep(120);
    assert.ok(!zoneBtn(w, 'outbound').classList.contains('st-carry'), '완료 뒤에도 핑크: ' + zoneBtn(w, 'outbound').className);
    assert.ok(zoneBtn(w, 'outbound').classList.contains('st-done'), '완료 뒤 파란불이 아니다: ' + zoneBtn(w, 'outbound').className);

    /* 다시 미완료로 돌리면 핑크가 돌아온다 */
    w.eval(`(()=>{const a=JSON.parse(localStorage.getItem('${KEY}')||'[]');const it=a.find(x=>x.id==='c1');delete it.completed;delete it.completedAt;localStorage.setItem('${KEY}',JSON.stringify(a));if(window.jisuStateRefresh)window.jisuStateRefresh();})()`);
    await sleep(120);
    assert.ok(zoneBtn(w, 'outbound').classList.contains('st-carry'), '되돌린 뒤 핑크가 없다: ' + zoneBtn(w, 'outbound').className);

    assert.equal(p.errors.length, 0, p.errors.join(' | '));
    if (lateErrors.length) console.log('닫힌 페이지의 늦은 거부(무시): ' + lateErrors.length + '건');
  } finally {
    softClose(w);
    await sleep(120);
    quietWindow.stop(w);
  }
});

test('CSS — 이월은 투명 목록에서 빠지고, 정비 뒤·긴급 앞에서 핑크로 칠한다', async () => {
  /* 1) '항상 맑은 투명 유리' 목록에 st-carry 가 남아 있으면 핑크를 덮는다 */
  const listStart = html.indexOf('/* 캡슐 색 규칙 (2026-11-26');
  assert.ok(listStart > 0, '투명 유리 목록 주석을 찾지 못했다');
  const list = html.slice(listStart, html.indexOf('}', listStart));
  assert.ok(!/\.st-carry/.test(list), '투명 목록에 st-carry 가 남아 있다(이월 전체 핑크불을 덮는다)');
  assert.ok(list.includes('.st-part') && list.includes('.st-work') && list.includes('.st-none'), '투명 목록에서 다른 상태가 빠졌다');

  /* 2) 핑크 규칙: 배경·글씨·점·숫자 배지 */
  const carryAt = html.indexOf('body:not(#zz) #mapStage button.hotspot-pill[data-toggle-zone].st-carry:not(.st-urgent):not(.st-flash-green){');
  assert.ok(carryAt > 0, '이월 전체 핑크불 규칙이 없다');
  const carryBlock = html.slice(carryAt, html.indexOf('}', carryAt));
  assert.ok(/background:rgba\(236,72,153,\.60\) !important/.test(carryBlock), '이월 배경이 rgba(236,72,153,.60) 이 아니다: ' + carryBlock);
  assert.ok(/color:#fff !important/.test(carryBlock), '이월 글씨색이 #fff 가 아니다: ' + carryBlock);
  assert.ok(/0 0 16px 2px rgba\(236,72,153,\.72\)/.test(carryBlock), '이월 글로우(0 0 16px 2px)가 없다: ' + carryBlock);
  assert.ok(/#mapStage \[data-toggle-zone\]\.st-carry \.pulse-ring\{[^}]*#ec4899/.test(html), '이월 점 색(#ec4899) 규칙이 없다');
  assert.ok(/\[data-zone-btn\]\.st-carry > span\.rounded-full\{[^}]*#ec4899/.test(html), '사이드바 이월 점 규칙이 없다');
  assert.ok(new RegExp('button\\.hotspot-pill\\[data-toggle-zone\\]\\.st-carry \\.cmd-count\\{background:rgba\\(255,255,255,\\.92\\) !important;color:#be185d').test(html), '이월 숫자 배지(흰 바탕·#be185d) 규칙이 없다');

  /* 3) 순서: 정비(노랑) < 이월(핑크) < 긴급(빨강) */
  const warnAt = html.indexOf('body:not(#zz) #mapStage button.hotspot-pill[data-toggle-zone].st-warn{');
  const urgentAt = html.indexOf('body:not(#zz) #mapStage button.hotspot-pill[data-toggle-zone].st-urgent{');
  assert.ok(warnAt > 0 && urgentAt > 0, '정비·긴급 규칙을 찾지 못했다');
  assert.ok(carryAt > warnAt, '이월 규칙이 정비 규칙보다 앞이면 노란 깜빡임에 덮인다');
  assert.ok(urgentAt > carryAt, '긴급 규칙이 이월 규칙보다 뒤에 있어야 빨강이 이긴다');

  /* 4) 이월 + 정비 = 바탕 핑크 + 노란 테두리 깜빡임 유지 */
  assert.ok(/\.st-carry\.st-warn:not\(\.st-urgent\):not\(\.st-flash-green\)\{[^}]*nv-warn-glow/.test(html), '이월+정비는 노란 깜빡임을 유지해야 한다');

  /* 5) 10초 녹색 깜빡임은 이월보다 위 (겹침 규칙에서 :not(.st-flash-green) + 뒤쪽 규칙) */
  assert.ok(/\.st-carry:not\(\.st-urgent\):not\(\.st-flash-green\)/.test(html), '이월 규칙이 10초 녹색 깜빡임을 덮는다');
  assert.ok(html.indexOf('html body:not(#zz) #mapStage button.hotspot-pill[data-toggle-zone].st-flash-green.st-flash-green') > carryAt,
    '10초 녹색 규칙이 이월 규칙보다 뒤에 있어야 이긴다');

  /* 6) 작업중 회색 점(②)보다 이월 핑크 점이 뒤에 있어야 한다 */
  const workDotAt = html.indexOf('html body:not(#zz) #mapStage [data-toggle-zone].st-work:not(.st-flash-green) .pulse-ring,');
  const carryDotAt = html.indexOf('html body:not(#zz) #mapStage [data-toggle-zone].st-carry:not(.st-urgent):not(.st-flash-green) .pulse-ring{');
  assert.ok(workDotAt > 0 && carryDotAt > 0, '작업중·이월 점 규칙을 찾지 못했다');
  assert.ok(carryDotAt > workDotAt, '이월 핑크 점이 작업중 회색 점보다 앞이면 회색에 덮인다');

  /* 7) 범례는 일곱 색 그대로 — 이월(i.c) 핑크 */
  assert.ok(/\.state-legend i\.c\{background:#ec4899;\}/.test(html), '범례 이월 점이 핑크가 아니다');
  const lg = html.match(/lg\.innerHTML='([^']+)'/);
  assert.ok(lg && ['작업 없음', '일부 완료', '완료', '긴급', '정비', '이월', '특이사항·사진(10초)'].every(t => lg[1].includes(t)), '범례 7종이 모두 있지 않다');

  /* 8) 보존 규칙 — 인증·규칙 파일은 이 작업에서 건드리지 않는다 */
  ['JISU/auth.js', 'JISU/signup.html', 'JISU/admin.html', 'lib/jisu-auth.js', 'database.rules.json', 'JISU/warehouse-3d.html'].forEach(f => {
    assert.ok(fs.existsSync(path.join(__dirname, '..', f)), f + ' 가 없다');
  });
});
