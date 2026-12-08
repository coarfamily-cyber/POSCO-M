// 실행: node --test tests/patch-2212-openui-20261208.test.js
// 2026-12-08 수뽕 님 — 2212 패치(빌드 202612082212)의 '비서실장 OpenUI 생성형 화면'을 라이브에 병합했는지 검증한다.
//  ① 응답 스키마에 ui 배열, 시스템 프롬프트에 OpenUI 한 줄 문법 안내
//  ② buildLocalOpenUi()/renderOpenUiBlocks() 렌더러 + 로컬 폴백·AI 응답 두 경로에서 호출
//  ③ 크림 종이 말풍선(#jisuChiefCreamCss) 위에서 읽히는 색으로 바꿨는지 (2212 원본은 검정 유리 색)
//  ④ 실제로 카드·KPI·배너·표가 그려지고, [완료] 버튼이 작업완료 규칙으로 이어진다
// 가짜 Firebase + 가짜 IndexedDB + 가짜 fetch: 운영 DB·Web Push·ntfy·Gemini 로 나가지 않는다.
const fs = require('fs');
const path = require('path');
const assert = require('assert/strict');
const { test } = require('node:test');
const { JSDOM, VirtualConsole } = require('jsdom');
require('./integration/late-noise');
const quietWindow = require('./integration/quiet-window');
const { makeFakeFirebase } = require('./integration/fakefb');
const fidb = require('fake-indexeddb');

const FILE = process.argv[2] && !process.argv[2].endsWith('.test.js') ? process.argv[2] : path.join(__dirname, '..', 'JISU', 'index.html');
const html = fs.readFileSync(FILE, 'utf8');
const KEY = 'jisu-commands-v1';
const sleep = ms => new Promise(r => setTimeout(r, ms));
const today = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Seoul' }).format(new Date());
const NOW = '12. 08. 20:00';

const opened = [];
function softClose(w) {
  try { w.__jisuClosed = true; } catch (_) { }
  try { (w.__jisuTimers || new Set()).forEach(id => { try { w.clearTimeout(id); w.clearInterval(id); } catch (_) { } }); } catch (_) { }
  try { (w.__jisuTimers || new Set()).clear(); } catch (_) { }
}
if (typeof test.after === 'function') test.after(async () => {
  opened.forEach(softClose); await sleep(150);
  opened.forEach(w => quietWindow.stop(w)); await sleep(100);
  quietWindow.closeAll(); await sleep(150);
});

function seedItems() {
  return [
    { id: 'o1', target: 'outbound:RAS-2', kind: 'instruction', text: 'CN19G1 오창 20 TON', at: NOW, day: today },
    { id: 'o2', target: 'outbound:L1', kind: 'instruction', text: 'PAS-L1 8 TON', at: NOW, day: today, carryCount: 1, carryFrom: 'o0' },
    { id: 'o3', target: 'outbound:C3B', kind: 'instruction', text: 'C3B 남경 12 TON', at: NOW, day: today },
    { id: 'i1', target: 'inbound', kind: 'instruction', text: '사각박스 640 EA', at: NOW, day: today }
  ];
}

async function load(opt) {
  opt = opt || {};
  const errors = [];
  const vc = new VirtualConsole();
  const envOnly = m => /Not implemented: (HTMLCanvasElement\.prototype\.getContext|window\.scrollTo)/.test(m);
  vc.on('jsdomError', e => { const m = String(e.message || e); if (!envOnly(m)) errors.push('jsdom: ' + m.slice(0, 200)); });
  vc.on('error', (...a) => { const m = a.map(String).join(' '); if (!envOnly(m)) errors.push('error: ' + m.slice(0, 200)); });
  const fake = makeFakeFirebase();
  const seed = { [KEY]: JSON.stringify(opt.items || seedItems()), 'jisu-memos-v1': '[]' };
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
      w.URL.createObjectURL = () => 'blob:fake-url';
      w.URL.revokeObjectURL = () => { };
      w.fetch = () => Promise.resolve({ ok: true, status: 200, json: () => Promise.resolve({}), text: () => Promise.resolve('') });
      w.XMLHttpRequest = class { open() { } send() { } setRequestHeader() { } addEventListener() { } };
      w.JISU_SCHEDULE_APPLY_TIME = { hour: 23, minute: 59 };
      w.__jisuClosed = false; w.__jisuTimers = new Set();
      const _st = w.setTimeout.bind(w), _si = w.setInterval.bind(w);
      w.setTimeout = (fn, ms, ...a) => { const id = _st(() => { w.__jisuTimers.delete(id); if (!w.__jisuClosed) fn(...a); }, ms); w.__jisuTimers.add(id); return id; };
      w.setInterval = (fn, ms, ...a) => { const id = _si(() => { if (!w.__jisuClosed) fn(...a); }, ms); w.__jisuTimers.add(id); return id; };
      Object.entries(seed).forEach(([k, v]) => w.localStorage.setItem(k, v));
    }
  });
  opened.push(dom.window);
  await sleep(opt.wait || 1700);
  return { w: dom.window, dom, errors };
}

/* ───────── 1. 스키마·프롬프트 ───────── */
test('① 응답 스키마에 ui 배열이 있고, 시스템 프롬프트에 OpenUI 한 줄 문법 5종이 안내된다', () => {
  assert.match(html, /ui: \{\s*\n\s*type: 'ARRAY',\s*\n\s*items: \{ type: 'STRING' \}/, '응답 스키마에 ui 배열이 없다');
  assert.match(html, /OpenUI 생성형 화면\(선택 필드 ui\)/, '프롬프트에 OpenUI 안내가 없다');
  ['MetricRow', 'Banner', 'ShipTable', 'ZoneCard', 'CarryList'].forEach(k => {
    assert.ok(html.indexOf('"|' + k) >= 0 || html.indexOf(k + '|') >= 0 || new RegExp('· "' + k).test(html), k + ' 문법 안내가 없다');
  });
  assert.match(html, /\{"reply":"…","ui":\[\],"actions":\[\],"followups":\[\]\}/, '응답 JSON 예시에 ui 가 없다');
});

/* ───────── 2. 렌더러 연결 ───────── */
test('② buildLocalOpenUi·renderOpenUiBlocks 가 있고, 로컬 폴백과 AI 응답 두 경로에서 불린다', () => {
  assert.match(html, /function buildLocalOpenUi\(query, snap\)/, 'buildLocalOpenUi 가 없다');
  assert.match(html, /function renderOpenUiBlocks\(aiEl, uiLines, snap\)/, 'renderOpenUiBlocks 가 없다');
  assert.match(html, /renderOpenUiBlocks\(localEl, buildLocalOpenUi\(text, snap\), snap\);/, '로컬 폴백에서 OpenUI 를 그리지 않는다');
  assert.match(html, /renderOpenUiBlocks\(aiEl, uiBlocks, snap\);/, 'AI 응답에서 OpenUI 를 그리지 않는다');
  /* 표·이월 목록의 [완료] 버튼은 비서실장 실행 경로(bridge.complete)를 쓴다 */
  assert.match(html, /data-oui-complete/, '완료 버튼 표식이 없다');
  assert.match(html, /b\.complete\(id\)/, '완료 버튼이 비서실장 완료 경로로 이어지지 않는다');
});

/* ───────── 3. 크림 종이 위 색 (2212 원본의 검정 유리 색이 남아 있으면 안 된다) ───────── */
test('③ OpenUI 카드·배너·버튼 색이 크림 종이 테마로 바뀌었다 — 어두운 유리(rgba(15,23,42))·흰 글씨가 없다', () => {
  const css = html.slice(html.indexOf('/* ── OpenUI Generative UI Components'), html.indexOf('/* ── 긴 브리핑이 위에서 잘려'));
  assert.ok(css.length > 500, 'OpenUI CSS 블록을 찾지 못했다');
  assert.ok(!/rgba\(15,23,42/.test(css), '어두운 유리 배경(rgba(15,23,42))이 남아 있다');
  assert.ok(!/#bae6fd|#e2e8f0|#f8fafc|#7dd3fc|#94a3b8|#cbd5e1/.test(css), '어두운 배경용 밝은 글자색이 남아 있다');
  /* 종이 테마: 진한 청록·갈색 글자 + 흰 종이 카드 */
  assert.match(css, /#0B3B34/, '배너/칩의 진한 청록 글자가 없다');
  assert.match(css, /#231B15/, '표 글자의 진한 잉크색이 없다');
  assert.match(css, /background:rgba\(255,255,255,\.92\)/, '카드가 흰 종이가 아니다');
  assert.match(css, /#0F766E/, 'KPI 값·버튼의 청록색이 없다');
});

/* ───────── 4. 실제 렌더 — 현황 질문에 KPI·배너·표가 그려진다 ───────── */
test('④ 키 없는 로컬 폴백에서 "출고 현황" 질문에 OpenUI KPI·표 카드가 그려지고 글자가 읽힌다', async () => {
  const p = await load();
  const w = p.w;
  try {
    assert.deepEqual(p.errors, [], p.errors.join(' | '));
    await w.jisuChief.ask('오늘 출고 현황 보여줘');
    await sleep(200);
    const wraps = w.document.querySelectorAll('#cbMsgs .cb-oui-wrap');
    assert.ok(wraps.length >= 1, 'OpenUI 카드가 그려지지 않았다');
    const wrap = wraps[wraps.length - 1];
    assert.ok(wrap.querySelector('.cb-oui-metric'), 'KPI 카드가 없다');
    assert.ok(wrap.querySelector('.cb-oui-card .cb-oui-row'), '실시간 작업 표 행이 없다');
    /* 표 행: 구역 이름 + 작업 글자 + 완료 버튼 */
    const row = wrap.querySelector('.cb-oui-row');
    assert.match(row.textContent, /RAS-2|L1|C3B|출고/, '행에 구역 이름이 없다: ' + row.textContent);
    assert.ok(row.querySelector('[data-oui-complete]'), '행에 [완료] 버튼이 없다');
    /* 글자색은 어둡고(밝기 낮음) 배경은 밝다 — 크림 종이 위에서 읽힌다 */
    const txt = row.querySelector('.txt');
    const cs = w.getComputedStyle(txt);
    assert.equal(cs.color.replace(/\s/g, ''), 'rgb(35,27,21)', '표 글자색이 진한 잉크가 아니다: ' + cs.color);
  } finally { softClose(w); }
});

test('⑤ "이월" 질문에는 이월 배너·이월 목록이 그려지고, [완료]를 누르면 그 작업이 완료된다', async () => {
  const p = await load();
  const w = p.w;
  try {
    assert.deepEqual(p.errors, [], p.errors.join(' | '));
    await w.jisuChief.ask('이월 작업 점검해줘');
    await sleep(200);
    const wraps = w.document.querySelectorAll('#cbMsgs .cb-oui-wrap');
    assert.ok(wraps.length >= 1, '이월 OpenUI 가 그려지지 않았다');
    const wrap = wraps[wraps.length - 1];
    assert.ok(wrap.querySelector('.cb-oui-banner.danger'), '이월 위험 배너가 없다');
    const btn = wrap.querySelector('.cb-oui-card [data-oui-complete]');
    assert.ok(btn, '이월 목록에 [완료] 버튼이 없다');
    const id = btn.getAttribute('data-oui-complete');
    btn.dispatchEvent(new w.MouseEvent('click', { bubbles: true, cancelable: true }));
    await sleep(250);
    const it = JSON.parse(w.localStorage.getItem(KEY) || '[]').find(x => x.id === id);
    assert.ok(it, '작업이 사라졌다 — 완료 처리만 해야 한다');
    assert.equal(it.completed, true, '완료 버튼이 작업을 완료하지 않았다: ' + JSON.stringify(it));
    assert.equal(btn.disabled, true, '누른 버튼이 비활성으로 바뀌지 않았다');
  } finally { softClose(w); }
});
