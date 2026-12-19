// 실행: NODE_PATH=<jsdom 설치 경로> node --test tests/zone-dot-green-keep-20261219.test.js
// 2026-12-19 수뽕 님 지시 (#54744):
//   "사진도 특이사항에 포함되서 녹색깜빡이잖아 그리고 각버튼앞에 점에도 녹색불 유지되게해줘
//    완료되면 버튼은 파란색 사진도있으면 버튼앞에점은 녹색 이런식으로"
//   · 사진 배지가 붙는 사진(유효 사진 ≥ 1장) 또는 미확인 특이사항(jisu-memos-v1 !ack && !closed)이 있는 구역은
//     10초 녹색 깜빡임(st-flash-green)이 끝난 뒤에도 버튼 앞 점(.pulse-ring)만 계속 녹색(st-green-dot, #22c55e).
//   · 버튼 본체 색(완료=파랑 st-done · 이월=핑크 st-carry · 긴급=빨강 st-urgent · 작업중=투명 유리)은 절대 덮지 않는다.
//   · 10초 깜빡임(st-flash-green)이 도는 동안에는 그 깜빡임이 위(:not(.st-flash-green)).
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
const sleep = ms => new Promise(r => setTimeout(r, ms));
const today = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Seoul', year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date());
const md = today.slice(5, 7) + '. ' + today.slice(8, 10) + '.';
const NOW = md + ' 20:10';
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

/* ── CSS 정적 검증 ─────────────────────────────────────────────────────── */
const styleBlock = (() => {
  const i = html.search(/<style id="nv-flash-dot">/);
  assert.ok(i >= 0, 'nv-flash-dot 스타일 블록이 있다');
  return html.slice(i, html.indexOf('</style>', i));
})();
const rules = [...styleBlock.matchAll(/([^{}]+)\{([^{}]*)\}/g)].map(m => ({ sel: m[1].replace(/\/\*[\s\S]*?\*\//g, '').trim(), body: m[2] }));

test('① CSS — st-green-dot 은 .pulse-ring 점만 #22c55e 녹색 유지, 버튼 본체 배경은 건드리지 않는다', () => {
  const dotRules = rules.filter(r => /st-green-dot/.test(r.sel));
  assert.ok(dotRules.length >= 2, 'st-green-dot 규칙(점 + ::after)이 없다');
  dotRules.forEach(r => {
    assert.match(r.sel, /\.pulse-ring(::after)?\s*$/, 'st-green-dot 규칙은 .pulse-ring 점에만 적용돼야 한다(버튼 본체 배경 금지): ' + r.sel);
    assert.ok(!/background\s*:/.test(r.body.replace(/background:/g, '')) || /\.pulse-ring(::after)?\s*$/.test(r.sel), '본체 배경 금지');
    assert.doesNotMatch(r.body, /rgba\(59,130,246/, '완료 파란색(st-done)을 덮지 않는다');
    assert.doesNotMatch(r.body, /rgba\(236,72,153/, '이월 핑크(st-carry)를 덮지 않는다');
  });
  const main = dotRules.find(r => /\.pulse-ring\s*$/.test(r.sel) && !/::after/.test(r.sel));
  assert.ok(main, '점 색 규칙이 있다');
  assert.match(main.sel, /^html body:not\(#zz\) #mapStage \[data-toggle-zone\]\.st-green-dot:not\(\.st-flash-green\) \.pulse-ring/, '기본 선택자(지시서 형식) 포함');
  assert.match(main.sel, /\.hotspot-pill\[data-toggle-zone\]\.st-green-dot:not\(\.st-flash-green\) \.pulse-ring/, '이월(5클래스)·긴급 특이도를 이기는 선택자 포함');
  assert.match(main.body, /background:#22c55e\s*!important/);
  assert.match(main.body, /color:#86efac\s*!important/);
  assert.match(main.body, /box-shadow:0 0 9px rgba\(34,197,94,\.95\)\s*!important/);
  assert.match(main.body, /animation:none\s*!important/);
  const after = dotRules.find(r => /\.pulse-ring::after\s*$/.test(r.sel));
  assert.ok(after, '::after 링 숨김 규칙이 있다');
  assert.match(after.body, /animation:none\s*!important/);
  assert.match(after.body, /opacity:0\s*!important/);
  /* 10초 깜빡임(st-flash-green) 규칙은 그대로 있고, 녹색 유지는 그보다 뒤(또는 :not(.st-flash-green)으로 양보) */
  assert.match(styleBlock, /\.st-flash-green \.pulse-ring\{[\s\S]*?animation:nvDotFlashGreen 1s ease-in-out 10 !important;/);
  assert.match(styleBlock, /\.st-carry:not\(\.st-urgent\):not\(\.st-flash-green\) \.pulse-ring\{/, '이월 핑크 점 규칙 유지');
  const iCarry = styleBlock.indexOf('.st-carry:not(.st-urgent):not(.st-flash-green) .pulse-ring{');
  const iGreen = styleBlock.indexOf('.st-green-dot');
  assert.ok(iGreen > iCarry, 'st-green-dot 규칙은 이월(st-carry) 점 규칙보다 뒤에 온다');
});

test('② JS — 사진 배지 갱신·지도 상태 갱신에서 st-green-dot 을 다시 칠한다', () => {
  assert.ok(html.includes("window.jisuZoneGreenDotRefresh = paintGreenDots;"), '지도 상태 갱신용 훅 노출');
  assert.ok(html.includes("if(typeof window.jisuZoneGreenDotRefresh==='function') window.jisuZoneGreenDotRefresh();"), 'jisuStateRefresh 에서 호출');
  assert.match(html, /btns\[i\]\.classList\.toggle\('st-green-dot', !!\(lastPhotoZones\[k\] \|\| memoZones\[k\]\)\)/, '사진 또는 미확인 특이사항이 있으면 클래스 부착');
  assert.match(html, /if \(!m \|\| m\.ack \|\| m\.closed\) return;/, '확인(ack)·마감(closed) 특이사항은 제외');
  assert.match(html, /var z = String\(m\.target \|\| ''\)\.split\(':'\)\[0\];/, '구역:품목 target 도 구역 앞부분으로 매칭');
  assert.ok(html.includes("if (window.innerWidth <= 768) return;"), '모바일·좁은 화면은 배지 스택 대신 점만 갱신');
});

/* ── 동작 검증 (jsdom) ──────────────────────────────────────────────────── */
function carry(id, target, text) {
  return { id, target, kind: 'instruction', text, at: NOW, day: today, carryCount: 2, carryFrom: 'src-' + id, origDay: yday };
}
function plain(id, target, text, extra) {
  return Object.assign({ id, target, kind: 'instruction', text, at: NOW, day: today }, extra || {});
}
function seedItems() {
  return [
    plain('p1', 'pitch', '피치 5 TON', { completed: true, completedAt: NOW }),            /* st-done */
    carry('c1', 'packaging', '포장 C3B 2 LOT'),                                          /* st-carry */
    plain('w1', 'production-a', 'A라인 75 TON', { working: true, startedAt: NOW }),       /* st-work */
    plain('x1', 'outbound', '출고 20 TON', { completed: true, completedAt: NOW })         /* st-done */
  ];
}
function seedMemos() {
  return [
    { id: 'm1', target: 'inbound:HH', tag: 'issue', text: '입고 특이사항(미확인)', at: NOW, day: today },
    { id: 'm2', target: 'outbound', tag: 'issue', text: '확인한 특이사항', at: NOW, day: today, ack: true, ackAt: NOW },
    { id: 'm3', target: 'production-a', tag: 'issue', text: '마감한 특이사항', at: NOW, day: today, closed: true }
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
  await sleep(2400);   /* 첫 사진 배지 refresh(DOMContentLoaded+400ms) 이후까지 대기 */
  return { w: dom.window, dom, errors };
}

const zoneBtn = (w, k) => w.document.querySelector('#mapStage [data-toggle-zone="' + k + '"]');
const greenZones = w => [...w.document.querySelectorAll('#mapStage .hotspot-pill[data-toggle-zone].st-green-dot')].map(e => e.getAttribute('data-toggle-zone')).sort();

/* 사진 등록 — 앱이 쓰는 통합 사진 저장소(jisu-zone-photos-v1 · photos)에 한 장 넣는다 */
const putPhoto = (w, zone, id, ts) => w.eval(`new Promise((res,rej)=>{
  const r=indexedDB.open('jisu-zone-photos-v1',1);
  r.onupgradeneeded=()=>{ if(!r.result.objectStoreNames.contains('photos')) r.result.createObjectStore('photos',{keyPath:'id'}); };
  r.onsuccess=()=>{ try{
    const db=r.result, t=db.transaction('photos','readwrite');
    t.objectStore('photos').put({id:${JSON.stringify(id)}, zone:${JSON.stringify(zone)}, data:'data:image/jpeg;base64,QUFB', ts:${Number(ts == null ? Date.now() : ts)}});
    t.oncomplete=()=>{ db.close(); res(1); }; t.onerror=()=>rej(t.error);
  }catch(e){ rej(String(e)); } };
  r.onerror=()=>rej(r.error);
})`);

const delPhoto = (w, id) => w.eval(`new Promise((res,rej)=>{
  const r=indexedDB.open('jisu-zone-photos-v1',1);
  r.onsuccess=()=>{ try{
    const db=r.result, t=db.transaction('photos','readwrite');
    t.objectStore('photos').delete(${JSON.stringify(id)});
    t.oncomplete=()=>{ db.close(); res(1); }; t.onerror=()=>rej(t.error);
  }catch(e){ rej(String(e)); } };
  r.onerror=()=>rej(r.error);
})`);

test('③ 미확인 특이사항만 있는 구역 = 점 녹색 · 확인(ack)하면 즉시 해제', async () => {
  const p = await loadPage({ [KEY]: JSON.stringify(seedItems()), [MKEY]: JSON.stringify(seedMemos()) });
  const w = p.w;
  try {
    assert.equal(p.errors.length, 0, p.errors.join(' | '));
    /* inbound: 구역:품목 target('inbound:HH') 도 앞부분으로 매칭 → 미확인 특이사항 있어 녹색 점 */
    assert.ok(zoneBtn(w, 'inbound').classList.contains('st-green-dot'), '미확인 특이사항(inbound:HH) 구역에 st-green-dot');
    /* outbound: 확인(ack)한 특이사항뿐 → 녹색 점 없음, 버튼은 완료 파란색(st-done) 그대로 */
    assert.ok(zoneBtn(w, 'outbound').classList.contains('st-done'));
    assert.ok(!zoneBtn(w, 'outbound').classList.contains('st-green-dot'), '확인한 특이사항은 녹색 점을 유지하지 않는다');
    /* production-a: 마감(closed) 특이사항뿐 → 녹색 점 없음 + 작업중 상태 유지 */
    assert.ok(zoneBtn(w, 'production-a').classList.contains('st-work'));
    assert.ok(!zoneBtn(w, 'production-a').classList.contains('st-green-dot'), '마감한 특이사항은 녹색 점을 유지하지 않는다');
    assert.deepEqual(greenZones(w), ['inbound'], '녹색 점은 미확인 특이사항이 있는 구역만');

    /* inbound 특이사항 확인(ack) → 즉시 녹색 점 해제 (사진 0장) */
    w.eval(`(()=>{
      var a=JSON.parse(localStorage.getItem('${MKEY}')||'[]');
      a[0].ack=true; a[0].ackAt='20:15';
      localStorage.setItem('${MKEY}',JSON.stringify(a));
      if(window.jisuStateRefresh) window.jisuStateRefresh();
    })()`);
    await sleep(100);
    assert.ok(!zoneBtn(w, 'inbound').classList.contains('st-green-dot'), 'ack 후에는 st-green-dot 이 떨어져야 한다');
    assert.ok(zoneBtn(w, 'inbound').classList.contains('st-none'), 'inbound 상태 등급 자체는 그대로(st-none)');
    assert.deepEqual(greenZones(w), []);
    assert.equal(p.errors.length, 0, p.errors.join(' | '));
  } finally {
    softClose(w);
  }
});

test('④ 완료(st-done)+사진 → 버튼은 파란색 유지, 앞 점만 녹색 / 이월(st-carry)+사진 → 버튼은 핑크 유지, 앞 점은 녹색', async () => {
  const p = await loadPage({ [KEY]: JSON.stringify(seedItems()), [MKEY]: '[]' });
  const w = p.w;
  try {
    assert.equal(p.errors.length, 0, p.errors.join(' | '));
    assert.deepEqual(greenZones(w), [], '사진·특이사항 둘 다 없으면 녹색 점 없음');

    /* 1) 완료(파랑) 구역 피치에 유효 사진 1장 → st-done 유지 + st-green-dot */
    await putPhoto(w, 'pitch', 'qa-photo-pitch-1');
    w.eval('window.jisuRefreshZonePhotoBadges()');
    await sleep(900);
    assert.ok(zoneBtn(w, 'pitch').classList.contains('st-done'), '버튼 본체는 완료 파란색(st-done) 유지');
    assert.ok(zoneBtn(w, 'pitch').classList.contains('st-green-dot'), '완료 구역에 사진이 있으면 앞 점 녹색(st-green-dot)');
    assert.ok(!zoneBtn(w, 'packaging').classList.contains('st-green-dot'), '사진 없는 이월 구역은 아직 녹색 점 없음');

    /* 2) 이월(핑크) 구역 포장에 사진 1장 → st-carry 유지 + st-green-dot */
    await putPhoto(w, 'packaging', 'qa-photo-pack-1');
    w.eval('window.jisuRefreshZonePhotoBadges()');
    await sleep(900);
    assert.ok(zoneBtn(w, 'packaging').classList.contains('st-carry'), '버튼 본체는 이월 핑크(st-carry) 유지');
    assert.ok(!zoneBtn(w, 'packaging').classList.contains('st-done'), '이월 구역이 완료 색으로 바뀌면 안 된다');
    assert.ok(zoneBtn(w, 'packaging').classList.contains('st-green-dot'), '이월 구역에 사진이 있으면 앞 점 녹색');

    /* 3) 작업중(투명 유리) 구역에 사진 → 작업중 상태 유지 + 녹색 점 */
    await putPhoto(w, 'production-a', 'qa-photo-pa-1');
    w.eval('window.jisuRefreshZonePhotoBadges()');
    await sleep(900);
    assert.ok(zoneBtn(w, 'production-a').classList.contains('st-work'));
    assert.ok(zoneBtn(w, 'production-a').classList.contains('st-green-dot'));
    assert.deepEqual(greenZones(w), ['packaging', 'pitch', 'production-a']);

    /* 4) 18시 마감 기준을 지난 옛 사진(3일 전 ts)은 '사진 배지가 붙는 사진'이 아니므로 녹색 점 없음 */
    await putPhoto(w, 'production-c', 'qa-photo-pc-old', Date.now() - 3 * 24 * 3600 * 1000);
    w.eval('window.jisuRefreshZonePhotoBadges()');
    await sleep(900);
    assert.ok(!zoneBtn(w, 'production-c').classList.contains('st-green-dot'), '기준 지난 옛 사진은 녹색 점을 붙이지 않는다');

    /* 5) 사진 삭제 → 완료 파란색은 그대로, 녹색 점만 해제 */
    await delPhoto(w, 'qa-photo-pitch-1');
    w.eval('window.jisuRefreshZonePhotoBadges()');
    await sleep(900);
    assert.ok(zoneBtn(w, 'pitch').classList.contains('st-done'), '사진이 지워져도 완료 파란색은 그대로');
    assert.ok(!zoneBtn(w, 'pitch').classList.contains('st-green-dot'), '사진을 지우면 녹색 점은 해제');

    assert.equal(p.errors.length, 0, p.errors.join(' | '));
  } finally {
    softClose(w);
  }
});

test('⑤ 새 특이사항 10초 깜빡임(st-flash-green)과 공존 — 깜빡임이 끝나도 녹색 점은 남는다', async () => {
  const p = await loadPage({ [KEY]: JSON.stringify(seedItems()), [MKEY]: '[]' });
  const w = p.w;
  try {
    assert.equal(p.errors.length, 0, p.errors.join(' | '));
    w.eval(`(()=>{
      var a=JSON.parse(localStorage.getItem('${MKEY}')||'[]');
      a.push({id:Date.now().toString(36),target:'production-b',tag:'issue',text:'방금 쓴 특이사항',at:'${NOW}',day:'${today}'});
      localStorage.setItem('${MKEY}',JSON.stringify(a));
      if(window.jisuStateRefresh) window.jisuStateRefresh();
    })()`);
    await sleep(150);
    const b = zoneBtn(w, 'production-b');
    assert.ok(b.classList.contains('st-flash-green'), '새 특이사항이면 기존 10초 녹색 깜빡임(st-flash-green)이 붙는다');
    assert.ok(b.classList.contains('st-green-dot'), '동시에 st-green-dot 도 붙어 10초 뒤에도 점이 남는다');
    /* CSS 상으로도 깜빡임 중에는 :not(.st-flash-green) 으로 기존 깜빡임 애니메이션이 위에 온다 */
    assert.match(styleBlock, /\.st-green-dot:not\(\.st-flash-green\) \.pulse-ring/);
    /* 10초 뒤 깜빡임 클래스가 떨어져도 녹색 점 클래스는 그대로 남는다 */
    b.classList.remove('st-flash-green');
    assert.ok(b.classList.contains('st-green-dot'), '10초 깜빡임이 끝나도 녹색 점은 유지');
    assert.equal(p.errors.length, 0, p.errors.join(' | '));
  } finally {
    softClose(w);
  }
});
