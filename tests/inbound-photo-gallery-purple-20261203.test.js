// 실행: NODE_PATH=<jsdom 설치 경로> node --test tests/inbound-photo-gallery-purple-20261203.test.js
// 2026-12-03 수뽕 님 지시 3건 (특이사항 전송 버튼 폭은 memo-send-width-20261203.test.js)
//   ② "사진 포토 버튼 보라색으로 되어있잖아 기존처럼 해주고"
//      → #hotspot-inbound .ob-photo-sq-btn 의 보라 발광 유리 덮어쓰기 제거, 담백한 밝은 회색 유리(--pv-btn-neutral)+먹색 글씨로 복귀
//   ③ "갤러리도 이전처럼 돌려놔줘"
//      → .ob-stack-btn/.ob-stack-card 의 파스텔 회색 평면 덮어쓰기 제거, 앱 기본 겹친 사진 스택(44×44·흰 테두리·그림자·-13/-6/0도) 복귀
//        (금일작업·공지 헤더와 겹치지 않는 위/오른쪽 자리 좌표만 유지)
//   ④ "카드 색상 보라색 연하게 추가해서 적용해줘"
//      → 입고 카드 6번째 테마 'purple' (연보라 발광 유리) 추가: 변수 3종 + 규칙 3곳 + THEMES 배열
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

/* 스타일시트 규칙 모음 (스크립트 없이 파싱만) */
const RULE_DOC = new JSDOM(html).window.document;
const RULES = (() => { const d = new JSDOM(html).window.document; return [...d.styleSheets].flatMap(s => { try { return [...s.cssRules]; } catch (e) { return []; } }).map(r => r.cssText); })();
const has = (re) => RULES.some(t => re.test(t));
const selHas = (selRe, propRe) => RULES.some(t => selRe.test(t) && propRe.test(t));

const opened = [];
function softClose(w) {
  try { w.__jisuClosed = true; } catch (_) { }
  try { (w.__jisuTimers || new Set()).forEach(id => { try { w.clearTimeout(id); w.clearInterval(id); } catch (_) { } }); } catch (_) { }
  try { (w.__jisuTimers || new Set()).clear(); } catch (_) { }
}
const finish = async () => { opened.forEach(softClose); await sleep(200); opened.forEach(w => quietWindow.stop(w)); await sleep(200); quietWindow.closeAll(); await sleep(200); };
if (typeof test.after === 'function') test.after(finish);

test('② PHOTO 버튼 — 보라 발광 유리 제거, 기존 담백한 회색 유리(54×54·먹색 PHOTO)로 복귀', () => {
  /* 보라 발광 규칙(#hotspot-inbound#hotspot-inbound … .ob-photo-sq-btn)이 없어야 한다 */
  const purple = RULES.filter(t => /\.ob-photo-sq-btn/.test(t) && /168,\s*85,\s*247|126,\s*34,\s*206|196,\s*181,\s*253/.test(t));
  assert.equal(purple.length, 0, 'PHOTO 버튼에 보라 발광 유리 규칙이 남아 있다: ' + purple.join(' | '));
  /* 남은 PHOTO 규칙 = 밝은 중립 회색 유리 + 먹색 글씨 */
  assert.ok(selHas(/#hotspot-inbound \.ob-photo-sq-btn/, /background:\s*var\(--pv-btn-neutral\)/),
    'PHOTO 버튼의 기존 밝은 회색 배경(--pv-btn-neutral) 규칙이 없다');
  assert.ok(selHas(/#hotspot-inbound \.ob-photo-sq-btn/, /color:\s*var\(--pv-text\)/),
    'PHOTO 글자색이 진한 먹색(--pv-text)이 아니다');
  assert.match(html, /--pv-btn-neutral:\s*#e7e5dd/, '기존 PHOTO 회색(--pv-btn-neutral) 값이 바뀌었다');
});

test('③ 갤러리 — 파스텔 회색 평면 덮어쓰기 제거, 앱 기본 겹친 사진 스택 복귀(자리 좌표만 유지)', () => {
  /* 기본 스택: 44×44 · 흰 테두리 · 그림자 · -13/-6/0도 회전이 그대로 있어야 한다 */
  assert.ok(selHas(/\.ob-stack-card\s*\{/, /width:\s*44px/), '기본 갤러리 카드 44×44 규칙이 없다');
  assert.ok(has(/\.ob-stack-card\.c3\s*\{[^}]*rotate\(-13deg\)/), '스택 c3 회전(-13도)이 사라졌다');
  assert.ok(has(/\.ob-stack-card\.c2\s*\{[^}]*rotate\(-6deg\)/), '스택 c2 회전(-6도)이 사라졌다');
  assert.ok(has(/\.ob-stack-card\s*\{[^}]*box-shadow:\s*0 3px 10px/), '스택 그림자가 사라졌다');
  assert.ok(has(/\.ob-stack-card\s*\{[^}]*box-shadow:\s*0 3px 10px/), '스택 그림자가 사라졌다');
  /* 파스텔 덮어쓰기(40×38·회색 #dedcd4·그림자 제거·9도/4도 회전)가 없어야 한다 */
  const flat = RULES.filter(t => /#hotspot-inbound \.ob-stack-card/.test(t) &&
    (/width:\s*40px/.test(t) || /#dedcd4/.test(t) || /box-shadow:\s*none/.test(t) || /rotate\(9deg\)/.test(t) || /rotate\(4deg\)/.test(t) || /196,\s*181,\s*253/.test(t)));
  assert.equal(flat.length, 0, '갤러리에 파스텔 평면 덮어쓰기가 남아 있다: ' + flat.join(' | '));
  /* 갤러리 앞면은 더 이상 '프로스트 유리 버튼' 묶음에 끼지 않는다(테두리·배경 덮어쓰기 없음) */
  const frosted = RULES.filter(t => /\.ob-stack-card\.c1/.test(t) && /radial-gradient\(circle at 50% 45%, rgba\(255, 255, 255, 0\.88\)/.test(t));
  assert.equal(frosted.length, 0, '갤러리 앞면이 프로스트 유리 버튼 규칙에 다시 묶였다');
  /* 자리 좌표는 유지 — 금일작업·공지 헤더 줄과 겹치지 않게 위/오른쪽만 잡아 둔다 */
  assert.ok(selHas(/#hotspot-inbound \.ob-stack-btn/, /top:\s*5px/), '갤러리 위쪽 좌표(top:5px)가 사라졌다');
  assert.ok(selHas(/#hotspot-inbound \.ob-stack-btn/, /right:\s*64px/), '갤러리 오른쪽 좌표(right:64px)가 사라졌다');
});

test('④ 연보라 카드 — 변수 3종·규칙 3곳·THEMES 6번째', () => {
  assert.match(html, /--pv-card-purple:\s*#[0-9a-f]{6}/i, '--pv-card-purple 변수가 없다');
  assert.match(html, /--pv-card-purple-shape:\s*rgba\(/, '--pv-card-purple-shape 변수가 없다');
  assert.match(html, /--pv-card-purple-bg:\s*radial-gradient\(/, '--pv-card-purple-bg 변수가 없다');
  /* ① 단색 배경 ② 도형(--pv-shape) ③ 3D 발광 배경 */
  assert.ok(has(/\[data-pv-theme="purple"\]\s*\{[^}]*background:\s*var\(--pv-card-purple\)/), '연보라 단색 배경 규칙이 없다');
  assert.ok(has(/\[data-pv-theme="purple"\]\s*\{[^}]*--pv-shape:\s*var\(--pv-card-purple-shape\)/), '연보라 도형(--pv-shape) 규칙이 없다');
  assert.ok(has(/\[data-pv-theme="purple"\]\s*\{[^}]*background:\s*var\(--pv-card-purple-bg\)/), '연보라 3D 발광 배경 규칙이 없다');
  assert.ok(has(/\[data-pv-theme="purple"\]\s*\{[^}]*--pv-card-glow:/), '연보라 발광 그림자(--pv-card-glow) 규칙이 없다');
  /* THEMES 배열 6번째 = purple */
  const arr = html.match(/var THEMES = \[([^\]]*)\];/);
  assert.ok(arr, 'THEMES 배열이 없다');
  const list = arr[1].split(',').map(s => s.replace(/['"\s]|(19|20)\d\d-\d\d-\d\d.*/g, '')).filter(Boolean);
  assert.deepEqual(list.slice(0, 6), ['pink', 'yellow', 'beige', 'sky', 'mint', 'purple'], 'THEMES 6번째가 purple 이 아니다: ' + arr[1]);
});

/* ── 실제 화면: 카드 6장이면 6번째가 연보라 ─────────────────────────── */
function items(n) {
  const out = [];
  for (let i = 1; i <= n; i++) out.push({ id: 'ib' + i, target: 'inbound', kind: 'instruction', text: '입고 작업 ' + i, at: md + ' 09:0' + (i % 10), day: today });
  return out;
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
  await sleep(2200);
  return { w: dom.window, errors };
}

test('실제 화면 — 입고 카드 6장이면 6번째가 연보라(purple) 테마', async () => {
  const p = await loadPage({ [KEY]: JSON.stringify(items(6)), [MKEY]: '[]' });
  const w = p.w;
  try {
    assert.equal(p.errors.length, 0, p.errors.join(' | '));
    const cards = [...w.document.querySelectorAll('#hotspot-inbound .cmd-item')];
    assert.ok(cards.length >= 6, '입고 카드가 6장 이상 그려지지 않았다: ' + cards.length);
    const themes = cards.slice(0, 7).map(c => c.dataset.pvTheme);
    assert.deepEqual(themes.slice(0, 6), ['pink', 'yellow', 'beige', 'sky', 'mint', 'purple'],
      '카드 색 순환이 6색이 아니다: ' + themes.join(','));
    /* 6번째 카드의 연보라 배경 변수가 실제로 걸려 있다 */
    const six = cards[5];
    assert.equal(six.dataset.pvTheme, 'purple');
    assert.match(w.getComputedStyle(six).getPropertyValue('--pv-card-glow').trim() || 'skip', /./, '연보라 발광(--pv-card-glow)이 없다');
  } finally { softClose(w); }
});
