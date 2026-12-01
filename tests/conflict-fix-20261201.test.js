// 실행: NODE_PATH=<jsdom 설치 경로> node --test tests/conflict-fix-20261201.test.js
//        (개별 실행: NODE_PATH=<jsdom 설치 경로> node tests/conflict-fix-20261201.test.js JISU/index.html)
// 2026-12-01 수뽕 님 승인 [#33858] — 충돌·버그 2건 회귀.
//   ① 비서실장 말풍선(#chiefBubble, z 9997)이 달력(120)·실적(120)·작업자 로그인(100)·관리자 로그인(9995)·
//      구역 상세(z-50) 창을 덮지 않는다 — 창이 열리면 briefBlocked() 가 참이 되어 브리핑을 미루고,
//      이미 열려 있던 말풍선은 창 아래로 내려가며(닫힘), 창이 닫히면 미뤄 둔 브리핑을 다시 띄운다.
//      ✕ 로 닫은 것(확인함)과 구분해야 하므로 창 때문에 닫을 때는 seen 을 쓰지 않는다.
//   ② 일괄등록 구역 반전 — "출고 없이 입고 20 TON" 이 출고로 등록되던 문제.
//      앞쪽 비작업 안내 구문(… 없이 / … 예정 없음 / … 미진행)을 구역 매칭 전에 걷어낸다.
// 가짜 Firebase + 가짜 IndexedDB + fetch 차단: 운영 DB·Web Push·ntfy 로 나가지 않는다(실제 알림 금지).
const fs = require('fs');
const path = require('path');
const assert = require('assert/strict');
const { test } = require('node:test');
const { JSDOM, VirtualConsole } = require('jsdom');
const { makeFakeFirebase } = require('./integration/fakefb');
const fidb = require('fake-indexeddb');

const FILE = process.argv[2] && !process.argv[2].endsWith('.test.js') ? process.argv[2] : path.join(__dirname, '..', 'JISU', 'index.html');
const html = fs.readFileSync(FILE, 'utf8');
const sleep = ms => new Promise(r => setTimeout(r, ms));
const kstToday = () => new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Seoul', year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date());
const TODAY = kstToday();
const Y = Number(TODAY.slice(0, 4));

const BRIEF = 'jisu-chief-briefing-v1';
const BRIEF_SEEN = 'jisu-chief-briefing-seen';
/* 08시·18시가 지났으면 화면이 로드 몇 초 뒤 '일일보고서 엑셀' 확인창을 스스로 띄운다(설계).
   그 창이 브리핑을 미루는 것은 기존 동작이라, 이 테스트는 이미 받은 교대로 표시해 자동 확인창을 끈다. */
const AUTO_EXCEL_KEY = 'jisu-auto-excel-shift';
const AUTO_EXCEL_SHIFT = (() => {
  const p = Object.fromEntries(new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Seoul', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', hour12: false }).formatToParts(new Date()).map(x => [x.type, x.value]));
  const hh = Number(p.hour === '24' ? 0 : p.hour);
  const tag = p.year + '-' + p.month + '-' + p.day;
  return hh >= 18 ? tag + '-pm' : (hh >= 8 ? tag + '-am' : '');
})();
const closeDl = (doc) => {
  const d = doc.getElementById('dlConfirmModal');
  if (d && d.classList.contains('is-open')) { const c = doc.getElementById('dlConfirmCancel'); if (c) c.click(); }
};
const briefJson = (o) => JSON.stringify(Object.assign({
  id: '2026-12-01-0740', slot: 'am', title: '🌅 07:40 아침 브리핑 · 주간',
  text: '세종2공장 날씨 **1~10℃** · 금일작업 **6건**',
  createdAt: Date.now(), expiresAt: Date.now() + 6 * 3600 * 1000
}, o || {}));

const opened = [];
function softClose(w) {
  try { w.__jisuClosed = true; } catch (_) { }
  try { (w.__jisuTimers || new Set()).forEach(id => { try { w.clearTimeout(id); w.clearInterval(id); } catch (_) { } }); } catch (_) { }
  try { (w.__jisuTimers || new Set()).clear(); } catch (_) { }
}
if (typeof test.after === 'function') test.after(async () => {
  opened.forEach(softClose); await sleep(200);
  opened.forEach(w => { try { w.close(); } catch (_) { } }); await sleep(300);
});

async function loadPage(seed, opt) {
  opt = opt || {};
  const errors = [];
  const vc = new VirtualConsole();
  const envOnly = m => /Not implemented: (HTMLCanvasElement\.prototype\.getContext|window\.scrollTo)/.test(m);
  vc.on('jsdomError', e => { const m = String(e.message || e); if (!envOnly(m)) errors.push('jsdom: ' + m.slice(0, 200)); });
  vc.on('error', (...a) => { const m = a.map(String).join(' '); if (!envOnly(m)) errors.push('error: ' + m.slice(0, 200)); });
  const fake = makeFakeFirebase();
  const dom = new JSDOM(html, {
    url: opt.url || 'https://jisu.test/POSCO-M/JISU/index.html',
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
      w.URL.createObjectURL = () => 'blob:fake-url';
      w.URL.revokeObjectURL = () => { };
      w.Tesseract = { recognize: () => Promise.resolve({ data: { text: '' } }) };
      w.fetch = () => Promise.resolve({ ok: true, status: 200, json: () => Promise.resolve({}), text: () => Promise.resolve('') });
      w.XMLHttpRequest = class { open() { } send() { } setRequestHeader() { } addEventListener() { } };
      w.__jisuClosed = false; w.__jisuTimers = new Set();
      const _st = w.setTimeout.bind(w), _si = w.setInterval.bind(w);
      w.setTimeout = (fn, ms, ...a) => { const id = _st(() => { w.__jisuTimers.delete(id); if (!w.__jisuClosed) fn(...a); }, ms); w.__jisuTimers.add(id); return id; };
      w.setInterval = (fn, ms, ...a) => { const id = _si(() => { if (!w.__jisuClosed) fn(...a); }, ms); w.__jisuTimers.add(id); return id; };
      Object.entries(Object.assign(AUTO_EXCEL_SHIFT ? { [AUTO_EXCEL_KEY]: AUTO_EXCEL_SHIFT } : {}, seed || {})).forEach(([k, v]) => w.localStorage.setItem(k, v));
    }
  });
  opened.push(dom.window);
  await sleep(opt.wait || 1600);
  return { w: dom.window, dom, errors };
}

/* 창 열기/닫기 — 화면과 같은 방식(관리자 로그인은 hidden, 구역 상세는 hidden 클래스) */
const OVERLAYS = [
  { id: 'calModal', label: '달력', open: d => { d.getElementById('calModal').hidden = false; }, close: d => { d.getElementById('calModal').hidden = true; } },
  { id: 'perfModal', label: '실적', open: d => { d.getElementById('perfModal').hidden = false; }, close: d => { d.getElementById('perfModal').hidden = true; } },
  { id: 'jisuAdmLogin', label: '관리자 로그인', open: d => { d.getElementById('jisuAdmLogin').hidden = false; }, close: d => { d.getElementById('jisuAdmLogin').hidden = true; } },
  { id: 'loginModal', label: '작업자 로그인', open: d => { d.getElementById('loginModal').hidden = false; }, close: d => { d.getElementById('loginModal').hidden = true; } },
  { id: 'detailModal', label: '구역 상세', open: d => { const el = d.getElementById('detailModal'); el.classList.remove('hidden'); el.classList.add('flex'); }, close: d => { const el = d.getElementById('detailModal'); el.classList.add('hidden'); el.classList.remove('flex'); } }
];

const isOpen = (doc) => doc.getElementById('chiefBubble').classList.contains('is-open');
/* jsdom 에서는 창 변화 → MutationObserver → 배치 확인이 몇십 ms 걸릴 때가 있다 — 조건이 될 때까지 기다린다 */
async function until(fn, ms) {
  const end = Date.now() + (ms || 2000);
  while (Date.now() < end) { if (fn()) return true; await sleep(50); }
  return !!fn();
}
/* 이 테스트는 '창'과의 충돌만 본다 — 예약된 엑셀 확인창이 끼어들면 닫아 가며 조건을 기다린다 */
async function waitDoc(doc, cond, ms) {
  const end = Date.now() + (ms || 2000);
  while (Date.now() < end) { closeDl(doc); if (cond()) return true; await sleep(50); }
  closeDl(doc);
  return !!cond();
}

test('A. 달력·실적·로그인(관리자/작업자)·구역 상세 창이 열리면 말풍선이 창 위에 남지 않는다', async () => {
  const p = await loadPage({});
  const w = p.w, doc = w.document;
  try {
    for (const ov of OVERLAYS) {
      w.jisuChief.open();
      assert.ok(isOpen(doc), ov.label + ' 검사 전에 말풍선이 열리지 않았다');
      ov.open(doc);
      const closed = await until(() => !isOpen(doc));
      assert.equal(w.jisuChief.overlayOpen(), true, ov.label + ' 창이 열렸는데 열림으로 판정하지 않는다');
      assert.equal(w.jisuChief.briefDebug().blocked, true, ov.label + ' 창이 열렸는데 briefBlocked() 가 거짓이다');
      assert.ok(closed, ov.label + ' 창이 열렸는데 말풍선이 남아 창을 덮는다');
      await until(() => doc.body.classList.contains('cb-overlay-open'));
      assert.equal(doc.body.classList.contains('cb-overlay-open'), true, ov.label + ' 창이 열렸는데 말풍선 z-index 강등 클래스가 없다');
      assert.equal(doc.getElementById('chiefBubble').getAttribute('aria-hidden'), 'true');
      assert.equal(doc.getElementById('jisuChiefBtn').getAttribute('aria-expanded'), 'false');
      ov.close(doc);
      await until(() => !doc.body.classList.contains('cb-overlay-open'));
      assert.equal(w.jisuChief.overlayOpen(), false, ov.label + ' 창을 닫았는데 열림으로 남아 있다');
      assert.equal(w.jisuChief.briefDebug().blocked, false, ov.label + ' 창을 닫았는데 briefBlocked() 가 참이다');
      assert.equal(doc.body.classList.contains('cb-overlay-open'), false, ov.label + ' 창을 닫았는데 z-index 강등 클래스가 남아 있다');
    }
    /* z-index 계층: 창이 열린 동안 말풍선은 창(100~9995) 아래(90)로 내려간다 */
    const css = (html.match(/body\.cb-overlay-open #chiefBubble\{[^}]*\}/) || [''])[0];
    assert.match(css, /z-index:\s*90/, '창이 열린 동안 말풍선을 내리는 z-index 규칙이 없다: ' + css);
    assert.match(html, /#chiefBubble\{[^}]*z-index:9997/s, '평상시 말풍선 z-index(9997)가 바뀌었다');
    assert.deepEqual(p.errors, []);
  } finally { softClose(w); }
});

test('B. 창이 열린 동안에는 자동 브리핑을 미루고, 창이 닫히면 다시 띄운다 (✕ 닫기와 구분)', async () => {
  const p = await loadPage({ [BRIEF]: briefJson() });
  const w = p.w, doc = w.document;
  try {
    assert.ok(isOpen(doc), '브리핑이 있는데 말풍선이 열리지 않았다');
    assert.ok(doc.querySelector('[data-cb-briefing="2026-12-01-0740"]'), '브리핑 메시지가 없다');
    /* 달력이 열리면 말풍선은 내려가고, 브리핑은 '확인함'으로 기록하지 않는다 */
    doc.getElementById('calModal').hidden = false;
    await until(() => !isOpen(doc));
    assert.ok(!isOpen(doc), '달력이 열렸는데 말풍선이 달력 위에 남아 있다');
    assert.equal(w.localStorage.getItem(BRIEF_SEEN), null, '창 때문에 닫았는데 확인함(seen)으로 기록했다');
    assert.equal(w.jisuChief.deferredBriefing(), '2026-12-01-0740', '미뤄 둔 브리핑 id 가 남지 않았다');
    /* 창이 닫히면 같은 브리핑이 다시 뜬다(중복 추가 없이) */
    doc.getElementById('calModal').hidden = true;
    const reopened = await until(() => isOpen(doc));
    assert.ok(reopened, '창이 닫힌 뒤에도 미뤄 둔 브리핑이 다시 뜨지 않았다');
    assert.equal(doc.querySelectorAll('[data-cb-briefing]').length, 1, '브리핑이 두 번 들어갔다');
    assert.equal(w.localStorage.getItem(BRIEF_SEEN), null, '다시 띄우면서 확인함으로 기록했다');
    /* ✕ 로 닫으면(사람이 확인) 예전처럼 같은 회차는 다시 뜨지 않는다 */
    doc.getElementById('cbClose').click();
    assert.equal(w.localStorage.getItem(BRIEF_SEEN), '2026-12-01-0740', '✕ 로 닫았는데 확인 기록이 없다');
    assert.equal(w.jisuChief.checkBriefing(), false);
    assert.deepEqual(p.errors, []);
  } finally { softClose(w); }
});

test('C. 달력이 열려 있는 동안 도착한 브리핑은 창 위로 열리지 않고, 창이 닫힌 뒤에 열린다', async () => {
  const p = await loadPage({});
  const w = p.w, doc = w.document;
  try {
    doc.getElementById('calModal').hidden = false;
    await until(() => doc.body.classList.contains('cb-overlay-open'));
    assert.equal(w.jisuChief.overlayOpen(), true);
    w.localStorage.setItem(BRIEF, briefJson({ id: '2026-12-01-1740', slot: 'pm', title: '🌆 17:40 저녁 브리핑 · 야간', text: '야간 날씨 **3~8℃**' }));
    assert.equal(w.jisuChief.checkBriefing(), false, '달력이 열려 있는데 브리핑을 열었다');
    await sleep(120);
    assert.ok(!isOpen(doc), '달력을 덮고 말풍선이 열렸다');
    assert.equal(doc.querySelectorAll('[data-cb-briefing]').length, 0, '달력이 열려 있는데 브리핑이 표시됐다');
    doc.getElementById('calModal').hidden = true;
    const openedNow = await until(() => isOpen(doc));
    assert.ok(openedNow, '달력이 닫힌 뒤에도 브리핑이 열리지 않았다');
    assert.ok(doc.querySelector('[data-cb-briefing="2026-12-01-1740"]'), '저녁 브리핑 메시지가 없다');
    assert.deepEqual(p.errors, []);
  } finally { softClose(w); }
});

test('D. 일반 지도 화면에서 캐릭터·말풍선을 눌러 쓰는 기본 동작은 그대로다', async () => {
  const p = await loadPage({});
  const w = p.w, doc = w.document;
  try {
    assert.equal(w.jisuChief.overlayOpen(), false, '아무 창도 없는데 창이 열렸다고 나온다');
    assert.equal(w.jisuChief.briefDebug().blocked, false);
    assert.ok(!isOpen(doc));
    doc.getElementById('jisuChiefBtn').click();
    assert.ok(isOpen(doc), '캐릭터를 눌러도 말풍선이 열리지 않는다');
    assert.equal(doc.getElementById('chiefBubble').getAttribute('aria-hidden'), 'false');
    doc.getElementById('jisuChiefBtn').click();
    assert.ok(!isOpen(doc), '캐릭터를 다시 눌러도 말풍선이 닫히지 않는다');
    doc.getElementById('jisuChiefBtn').click();
    assert.ok(isOpen(doc));
    doc.dispatchEvent(new w.KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
    assert.ok(!isOpen(doc), 'Esc 로 닫히지 않는다');
    /* 말풍선이 정상 위치(사이드바 오른쪽 위)에 계산된다 — 배치가 망가지지 않았다 */
    doc.getElementById('jisuChiefBtn').click();
    const r = w.jisuChiefTest.lastPlace();
    assert.ok(r && typeof r.mode === 'string', '말풍선 배치 계산이 없다');
    assert.ok(r.left >= 0 && r.top >= 0, '말풍선 자리가 음수다: ' + JSON.stringify(r));
    assert.ok(doc.getElementById('chiefBubble').classList.contains('is-open'));
    assert.deepEqual(p.errors, []);
  } finally { softClose(w); }
});

/* ─────────── ② 일괄등록 구역 반전 (앞쪽 비작업 안내 구문) ─────────── */
function preview(w, text) {
  const t = w.document.getElementById('czBatchText');
  t.value = text;
  t.dispatchEvent(new w.Event('input', { bubbles: true }));
  const data = JSON.parse(JSON.stringify(w.jisuBatchPreviewData() || []));
  return data.flatMap(g => (g.items || []).map(it => ({ date: g.date, target: it.target, kind: it.kind, text: it.text })));
}
const lines = rows => rows.map(r => [r.date, r.target, r.kind, r.text].join(' | '));

test('E. "출고 없이 입고 20 TON" 은 입고로, "입고 없이 출고 20 TON" 은 출고로 등록된다 (구역 반전 해소)', async () => {
  const p = await loadPage({});
  const w = p.w;
  try {
    w.jisuSetBatchView(true);
    /* ① 앞의 '출고 없이'는 안내이므로 출고로 등록되면 안 된다 — 남는 글자는 실제 작업(20 TON) */
    assert.deepEqual(lines(preview(w, '12월3일\n출고 없이 입고 20 TON')),
      [`${Y}-12-03 | inbound | instruction | 20 TON`], '출고 없이 입고 20 TON 이 입고로 가야 한다');
    /* ② 반대 방향 */
    assert.deepEqual(lines(preview(w, '12월3일\n입고 없이 출고 20 TON')),
      [`${Y}-12-03 | outbound | instruction | 20 TON`], '입고 없이 출고 20 TON 이 출고로 가야 한다');
    /* ③ '예정 없음,' 꼬리표 뒤의 실제 구역 */
    assert.deepEqual(lines(preview(w, '12월3일\n입고 예정 없음, 출고 20 TON 상차')),
      [`${Y}-12-03 | outbound | instruction | 20 TON 상차`], '입고 예정 없음, 출고 20 TON 상차 는 출고다');
    /* ④ 조사·구두점 변형도 같은 규칙 */
    assert.deepEqual(lines(preview(w, '12월3일\n출고는 없이 입고 20 TON')),
      [`${Y}-12-03 | inbound | instruction | 20 TON`], '출고는 없이 입고 20 TON 도 입고다');
    assert.deepEqual(lines(preview(w, '12월3일\n출고 없음, 입고 20 TON')),
      [`${Y}-12-03 | inbound | instruction | 20 TON`]);
    /* ⑤ 단순 안내문은 계속 제외 */
    assert.deepEqual(lines(preview(w, '12월3일\nPP밴드 120ea\n알루미늄 파우치백은 12월9일은 입고 없을 예정입니다.')),
      [`${Y}-12-03 | inbound | instruction | PP밴드 120 EA`], '안내 문구가 12월 3일 작업으로 붙었다');
    assert.deepEqual(lines(preview(w, '12월9일 비입고')), [], '비입고 줄이 작업으로 등록됐다');
    assert.deepEqual(lines(preview(w, '12월3일\n출고 없음')), [], '안내만 있는 줄이 작업으로 등록됐다');
    /* ⑥ '특이사항'·'공지'로 명시한 줄은 안내 문구라도 그대로 남는다 */
    let r = preview(w, '12월3일\n[특이사항] 12/9 입고 없음');
    assert.deepEqual(r.map(x => [x.target, x.kind]), [['inbound', 'memo']]);
    assert.match(r[0].text, /입고 없음/);
    r = preview(w, '12월3일\n공지 12월9일 입고 예정 없음');
    assert.deepEqual(r.map(x => [x.target, x.kind]), [['*', 'notice']]);
    assert.match(r[0].text, /입고 예정 없음/);
    /* ⑦ 구역 이름 없이 안내만 있고 수량이 붙지 않은 줄은 여전히 '구역을 써달라'로 남는다 */
    assert.deepEqual(lines(preview(w, '12월3일\n입고 후 잔량 없음 확인')),
      [`${Y}-12-03 | inbound | instruction | 후 잔량 없음 확인`], '실제 작업 문장은 건드리지 않는다');
    assert.deepEqual(p.errors, []);
  } finally { softClose(w); }
});
