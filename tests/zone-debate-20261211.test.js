// 실행: node --test tests/zone-debate-20261211.test.js
// 2026-12-11 수뽕 님 지시 — 구역 캐릭터 자율토론 V3 패치 반영("검토후 반영해줘 버그 에러 안된다") + 보완안 승인("ㅇㅇ")
//   ① V3 3곳: 구역 말풍선 CSS · 일괄등록 저장 `jisu:batch-saved` 훅 · `<script id="jisu-zone-debate-js">` 모듈
//   ② 보완(승인): 관리자 메인 화면 가드 — 작업자(?zone=)·키오스크(?kiosk=1)·로그인 잠금/미인증에서는
//      토론도, 경고 지문(localStorage) 기록도, 비서실장 창(#chiefBubble) 열기도 하지 않는다.
//      로그인이 풀리면 다시 확인해 그때 시작한다(로그인 전에 지문을 찍지 않는다).
//   ③ R-1(#cmdList MutationObserver) · R-2(구역 화이트리스트) · R-3(전용 drainTimer) · 보완2(18초 공유 데드라인)
// jsdom + 가짜 Firebase + 로컬 JISU 스크립트만 로드. 운영 DB·Gemini·Web Push 로 나가지 않는다(실제 알림 금지).
const fs = require('fs');
const path = require('path');
const assert = require('assert/strict');
const { test } = require('node:test');
const { JSDOM, VirtualConsole, ResourceLoader } = require('jsdom');
require('./integration/late-noise');
const quietWindow = require('./integration/quiet-window');
const { makeFakeFirebase } = require('./integration/fakefb');
const fidb = require('fake-indexeddb');

const ROOT = path.join(__dirname, '..');
const FILE = process.argv[2] && !process.argv[2].endsWith('.test.js') ? process.argv[2] : path.join(ROOT, 'JISU', 'index.html');
const html = fs.readFileSync(FILE, 'utf8');
const sleep = ms => new Promise(r => setTimeout(r, ms));
const BUILD = (html.match(/<meta name="jisu-build" content="(\d{12})">/) || [])[1];
const today = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Seoul', year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date());
const NOW = today.slice(5, 7) + '. ' + today.slice(8, 10) + '. 09:00';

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

/* JISU 폴더의 스크립트(qr-gen.js·login-gate.js)만 디스크에서 읽고 바깥 CDN 은 빈 응답으로 막는다(격리) */
class LocalLoader extends ResourceLoader {
  fetch(url) {
    try {
      const m = /\/POSCO-M\/JISU\/([\w.\-]+\.js)(?:\?.*)?$/.exec(String(url));
      if (m) return Promise.resolve(fs.readFileSync(path.join(ROOT, 'JISU', m[1])));
    } catch (_) { }
    return Promise.resolve(Buffer.from(''));
  }
}
function mm(w, q) {
  const min = /min-width:\s*(\d+)px/.exec(q || '');
  const max = /max-width:\s*(\d+)px/.exec(q || '');
  let m = true;
  if (min) m = m && w.innerWidth >= Number(min[1]);
  if (max) m = m && w.innerWidth <= Number(max[1]);
  return { matches: m, media: q || '', onchange: null, addListener() { }, removeListener() { }, addEventListener() { }, removeEventListener() { }, dispatchEvent() { return false; } };
}

const ADMIN_SESSION = { role: 'admin', id: '7777', sid: 'am_test', device: 'desktop', at: Date.now() };

/* 경고 4종이 생기는 시드 — 입고 긴급(danger) · 포장3 장기이월(danger) · 생산 미완료(late) · 출고 작업중(ok) */
function seedWarn() {
  return [
    { id: 'o', target: 'outbound', kind: 'instruction', text: '출고 RAS-2 10 TON', at: NOW, day: today, working: true, startedAt: NOW },
    { id: 'i', target: 'inbound', kind: 'instruction', text: '입고 SH 8 TON', at: NOW, day: today, urgent: true },
    { id: 'p', target: 'production-a', kind: 'instruction', text: '생산A 성형 20 TON', at: NOW, day: today },
    { id: 'k', target: 'packaging-d', kind: 'instruction', text: '3동 포장 12 TON', at: NOW, day: today, carryCount: 3, origDay: '2026-12-08' }
  ];
}

async function load(opt) {
  opt = opt || {};
  const errors = [];
  const vc = new VirtualConsole();
  const envOnly = m => /Not implemented: (HTMLCanvasElement\.prototype\.getContext|window\.scrollTo|navigation)/.test(m);
  vc.on('jsdomError', e => { const m = String(e.message || e); if (!envOnly(m)) errors.push('jsdom: ' + m.slice(0, 200)); });
  vc.on('error', (...a) => { const m = a.map(String).join(' '); if (!envOnly(m)) errors.push('error: ' + m.slice(0, 200)); });
  const fake = makeFakeFirebase();
  const seed = Object.assign({
    'jisu-commands-v1': JSON.stringify(opt.items || seedWarn()),
    'jisu-memos-v1': '[]',
    'jisu-env-log-v1': '[]',
    'jisu-env-v1': JSON.stringify({ ack: {} })
  }, opt.admin ? { 'jisu-admin-session-v1': JSON.stringify(ADMIN_SESSION) } : {}, opt.seed || {});
  const dom = new JSDOM(html, {
    url: opt.url || 'https://jisu.test/POSCO-M/JISU/index.html',
    runScripts: 'dangerously', pretendToBeVisual: true, virtualConsole: vc,
    resources: new LocalLoader(),
    beforeParse(w) {
      quietWindow.install(w);
      try { Object.defineProperty(w, 'innerWidth', { value: opt.width || 1920, configurable: true, writable: true }); } catch (_) { }
      if (opt.deadline) w.__JISU_DEBATE_DEADLINE_MS = opt.deadline;
      /* jsdom 은 느려서 말풍선 타이핑·턴 간격을 시험용으로만 줄인다(화면 기본값 26ms/1900ms) */
      w.__JISU_DEBATE_PACE = opt.pace || { type: 6, gap: 150 };
      /* 2026-12-12 — 토론 시간대(08~20시)는 실제 시계를 따른다. 밤에 돌려도 같은 결과가 나오게 시험에서만 무시.
         단 데드라인 시험(⑧)은 '처음 시작된 토론이 빨리 정리되는지'를 보므로 시간대 판정을 실제대로 둔다. */
      w.__JISU_DEBATE_IGNORE_HOURS = true;
      /* 토론 시간대(08~20시)를 낮 12시로 고정 — 밤에 돌려도 같은 결과가 나온다(⑧ 데드라인 시험 포함) */
      w.__JISU_DEBATE_HOUR = 12;
      w.firebase = fake.firebase;
      w.indexedDB = fidb.indexedDB;
      ['IDBKeyRange', 'IDBObjectStore', 'IDBIndex', 'IDBCursor', 'IDBCursorWithValue', 'IDBDatabase', 'IDBTransaction', 'IDBRequest', 'IDBOpenDBRequest', 'IDBFactory', 'IDBVersionChangeEvent'].forEach(n => { if (fidb[n]) w[n] = fidb[n]; });
      w.alert = () => { };
      w.__confirmCalls = []; w.confirm = m => { w.__confirmCalls.push(String(m)); return true; };
      w.matchMedia = q => mm(w, q);
      w.ResizeObserver = w.ResizeObserver || class { observe() { } unobserve() { } disconnect() { } };
      w.IntersectionObserver = w.IntersectionObserver || class { observe() { } unobserve() { } disconnect() { } };
      w.scrollTo = () => { };
      w.URL.createObjectURL = () => 'blob:fake-url';
      w.URL.revokeObjectURL = () => { };
      /* 2026-12-11: 관리자 비밀번호는 서버에만 있다 — 로그인 확인(POST /api/session)을 가짜로 세운다 */
      w.fetch = opt.fetch || ((url, init) => {
        if (/\/api\/session$/.test(String(url))) {
          let b = {}; try { b = JSON.parse((init && init.body) || '{}'); } catch (_) { }
          const mode = (String(b.id) === '7777') ? 'dev' : 'admin';
          return Promise.resolve({ ok: true, status: 200, json: () => Promise.resolve({ ok: true, mode: mode, uid: 'admin:' + String(b.id || '').toLowerCase(), role: 'admin', token: 'h.p.s' }) });
        }
        return Promise.resolve({ ok: true, status: 200, json: () => Promise.resolve({}), text: () => Promise.resolve('') });
      });
      w.XMLHttpRequest = class { open() { } send() { } setRequestHeader() { } addEventListener() { } };
      w.JISU_SCHEDULE_APPLY_TIME = { hour: 23, minute: 59 };
      w.__jisuClosed = false; w.__jisuTimers = new Set();
      const _st = w.setTimeout.bind(w), _si = w.setInterval.bind(w);
      w.setTimeout = (fn, ms, ...a) => { const id = _st(() => { w.__jisuTimers.delete(id); if (!w.__jisuClosed) fn(...a); }, ms); w.__jisuTimers.add(id); return id; };
      w.setInterval = (fn, ms, ...a) => { const id = _si(() => { if (!w.__jisuClosed) fn(...a); }, ms); w.__jisuTimers.add(id); return id; };
      if (w.requestAnimationFrame) { const _raf = w.requestAnimationFrame.bind(w); w.requestAnimationFrame = fn => { const id = _raf(t => { w.__jisuTimers.delete(id); if (!w.__jisuClosed) fn(t); }); w.__jisuTimers.add(id); return id; }; }
      Object.entries(seed).forEach(([k, v]) => w.localStorage.setItem(k, v));
    }
  });
  opened.push(dom.window);
  await sleep(opt.wait || 1500);
  return { w: dom.window, dom, errors };
}

const dbg = w => w.__jisuZoneDebate;
const statsOf = w => (dbg(w) && dbg(w).stats()) || {};
async function waitFor(w, fn, ms, label) {
  const end = Date.now() + (ms || 4000);
  while (Date.now() < end) {
    if (w.__jisuClosed) break;
    let ok = false;
    try { ok = !!fn(); } catch (_) { ok = false; }
    if (ok) return true;
    await sleep(60);
  }
  if (label) assert.fail('기다려도 나타나지 않음: ' + label);
  return false;
}
const bubbles = w => w.document.querySelectorAll('.hz-debate-bubble');
const fpOf = w => { try { return w.localStorage.getItem('jisu-zone-debate-last-fp-v1'); } catch (_) { return null; } };

/* ───────── 1. 패치 3곳이 정확히 들어갔는가 (정적) ───────── */
test('① V3 3곳 — 말풍선 CSS · 일괄등록 저장 훅 · 자율토론 `<script>` 블록 · 형광/메타 UI 없음', () => {
  assert.ok(BUILD, 'jisu-build 를 찾지 못했다');
  /* CSS */
  const css = html.slice(html.indexOf('.hz-row.is-debate-speaking'), html.indexOf('@keyframes hzDebateIn'));
  assert.ok(css.length > 200, '.hz-row.is-debate-speaking CSS 가 없다');
  ['.hz-debate-bubble', '.hz-row.is-debate-speaking .zc-svg .zc-rig', 'zcHappyHop', 'hzDebateIn'].forEach(s => {
    assert.ok(html.includes(s), '말풍선 CSS 조각이 없다: ' + s);
  });
  assert.ok(html.includes('transform-box:fill-box'), '리그 변환 기준(transform-box)이 없어 흔들림이 어긋난다');
  /* 일괄등록 저장 훅 — setBatchView(false) 바로 뒤, addedCount>0 일 때만 */
  const iSet = html.indexOf('setBatchView(false);\n        /* 일괄등록 저장 완료');
  assert.ok(iSet > 0, '일괄등록 저장 훅이 setBatchView(false) 뒤에 없다');
  const hook = html.slice(iSet, iSet + 400);
  assert.match(hook, /if\(addedCount>0\)\{/, 'addedCount>0 조건이 없다');
  assert.match(hook, /new CustomEvent\('jisu:batch-saved'/, 'jisu:batch-saved 이벤트가 없다');
  assert.match(hook, /addedIds:addedIds/, 'addedIds 가 실리지 않았다');
  /* 스크립트 블록 — </body> 바로 위 */
  const iScript = html.indexOf('<script id="jisu-zone-debate-js">');
  assert.ok(iScript > 0, '자율토론 스크립트 블록이 없다');
  const tail = html.slice(iScript);
  assert.ok(/<\/script>\s*<\/body>\s*<\/html>\s*$/.test(tail), '스크립트 블록이 </body> 바로 위에 있지 않다');
  assert.ok(iScript > html.lastIndexOf('<script src="./login-gate.js'), 'login-gate.js 보다 뒤(마지막)에 있어야 한다');
  /* 구역 화이트리스트 7종 */
  const known = /var KNOWN_ZONES = \{([\s\S]*?)\};/.exec(html)[1];
  ['outbound', 'inbound', 'production', 'packaging', "'packaging-d'", 'pitch', 'environment'].forEach(k => {
    assert.ok(known.includes(k.replace(/'/g, '')) || known.includes(k), '화이트리스트에 ' + k + ' 가 없다');
  });
  /* 금지 UI — 형광 테두리 라벨·라운드 표기·전체 티키타카 버튼·실시간 대화록 피드 */
  assert.equal(html.includes('jisu-debate-feed'), false, '실시간 대화록 피드가 생겼다');
  /* 가드가 지문 기록보다 먼저 */
  const fn = html.slice(html.indexOf('async function maybeRunDebate'));
  const iGuard = fn.indexOf('if(!isAdminDashOpen())');
  const iFp = fn.indexOf('rememberFp(');
  assert.ok(iGuard > 0 && iFp > iGuard, '가드보다 경고 지문 기록이 먼저다 — 로그인 전에 지문이 찍힌다');
});

/* ───────── 2. 로그인 잠금 — 지문·말풍선·비서실장 창 모두 0, 로그인 풀리면 시작 ───────── */
test('② 로그인 전에는 아무것도 하지 않고(지문 0 · 말풍선 0 · 비서실장 창 닫힘), 관리자 창을 닫아 로그인이 풀리면 그때 시작한다', async () => {
  const p = await load({ wait: 2600 });
  const w = p.w;
  try {
    assert.deepEqual(p.errors, [], p.errors.join(' | '));
    assert.ok(w.JISU_LOGIN, 'login-gate.js 가 로드되지 않았다');
    assert.equal(w.document.documentElement.classList.contains('jg-locked'), true, '로그인 잠금이 걸리지 않았다');
    assert.equal(statsOf(w).started, 0, '로그인 전에 토론이 시작됐다');
    assert.ok(statsOf(w).blocked > 0, '가드가 로그인 전 실행을 막지 않았다');
    assert.equal(fpOf(w), null, '로그인 전에 경고 지문(FP_KEY)이 찍혔다');
    assert.equal(bubbles(w).length, 0, '로그인 전에 구역 말풍선이 생겼다');
    assert.equal(w.document.getElementById('chiefBubble').classList.contains('is-open'), false, '로그인 전에 비서실장 창이 열렸다');

    /* 7777 로그인 → 관리자 창이 열려 화면은 아직 잠금(대시보드가 보이지 않는다) */
    /* 서버 확인을 거치므로 Promise 로 온다 */
    const r = await w.JISU_LOGIN.loginAdmin('7777', 'test-pw');
    assert.ok(r && r.ok, '개발자 로그인이 실패했다: ' + JSON.stringify(r));
    await sleep(1900);
    assert.equal(statsOf(w).started, 0, '관리자 창이 떠 있는 동안(화면 잠금) 토론이 시작됐다');
    assert.equal(fpOf(w), null, '관리자 창이 떠 있는 동안 지문이 찍혔다');

    /* 관리자 창 닫기 → 잠금 해제 → 다시 확인해 1회 시작 */
    const close = w.document.getElementById('jgClose');
    assert.ok(close, '관리자 창 닫기 버튼이 없다');
    close.dispatchEvent(new w.MouseEvent('click', { bubbles: true, cancelable: true }));
    await waitFor(w, () => w.JISU_LOGIN.adminSession() && !w.document.documentElement.classList.contains('jg-locked'), 3000, '잠금 해제');
    await waitFor(w, () => statsOf(w).started >= 1, 5000, '로그인 뒤 자동 시작');
    await waitFor(w, () => bubbles(w).length > 0, 4000, '첫 말풍선');
    assert.ok(fpOf(w), '시작했는데 경고 지문이 비어 있다');
    assert.equal(w.document.getElementById('chiefBubble').classList.contains('is-open'), false, '토론이 끝나기 전에 비서실장 창이 열렸다');
    assert.deepEqual(p.errors, [], p.errors.join(' | '));
  } finally { softClose(w); }
});

/* ───────── 3. 경고 트리거 1회 · 지문 중복 스킵 · 결론 카드는 맨 아래 ───────── */
test('③ 새 경고 지문 1회만 · 같은 지문은 다시 실행하지 않음 · 끝나면 비서실장 결론 카드(.cb-msg.is-bot)가 대화 맨 아래', async () => {
  const p = await load({ admin: true, wait: 1500 });
  const w = p.w;
  try {
    assert.deepEqual(p.errors, [], p.errors.join(' | '));
    await waitFor(w, () => statsOf(w).started >= 1, 5000, '경고 토론 시작');
    const first = statsOf(w).started;
    assert.equal(first, 1, '경고 1건에 토론이 여러 번 시작됐다: ' + first);
    const fp = fpOf(w);
    assert.ok(fp && fp.includes('inbound'), '지문이 경고 상태를 담지 않았다: ' + fp);

    /* 끝날 때까지 (로컬 폴백: 4턴 · 약 8~12초) */
    await waitFor(w, () => statsOf(w).running === false, 30000, '토론 끝');
    await waitFor(w, () => w.document.querySelector('#cbMsgs .cb-msg.is-bot'), 6000, '결론 카드');
    const card = w.document.querySelector('#cbMsgs .cb-msg.is-bot');
    assert.ok(card, '비서실장 결론 카드(.cb-msg.is-bot)가 없다');
    /* 다운로드 확인창이 떠 있으면 그 창을 덮지 않는다 — 카드는 붙여 두고, 창을 닫은 뒤 열면 맨 아래에 보인다 */
    const chief = w.document.getElementById('chiefBubble');
    if (dbg(w).overlayBusy()) {
      assert.equal(chief.classList.contains('is-open'), false, '다운로드 확인창을 덮어 비서실장 창을 열었다');
      const cancelDl = w.document.getElementById('dlConfirmCancel');
      if (cancelDl) cancelDl.dispatchEvent(new w.MouseEvent('click', { bubbles: true, cancelable: true }));
      await waitFor(w, () => dbg(w).overlayBusy() === false, 3000, '다운로드 확인창 닫힘');
      /* 창이 닫히면 미뤄 둔 결론 창을 이어서 연다(최대 2초 주기) */
      await waitFor(w, () => chief.classList.contains('is-open'), 6000, '창이 닫힌 뒤 결론 창 열림');
    }
    assert.equal(w.document.getElementById('cbMsgs').lastElementChild, card, '결론 카드가 대화 맨 아래가 아니다');
    if (!chief.classList.contains('is-open')) w.jisuChief.open();
    await sleep(120);
    assert.equal(chief.classList.contains('is-open'), true, '결론 카드가 있는데 비서실장 창이 열리지 않는다');
    assert.ok(card.classList.contains('ai') && card.querySelector('.cb-bub'), '결론 카드가 기존 대화(.cb-msg.ai > .cb-bub) 모양이 아니다');
    assert.match(card.querySelector('.cb-bub').textContent, /보고드립니다/, '결론이 존댓말 보고가 아니다: ' + card.textContent.slice(0, 80));
    assert.ok(card.querySelectorAll('.cb-debate-li').length >= 3, '우선순위 실행안 3개가 없다');
    assert.equal(bubbles(w).length, 0, '토론이 끝났는데 말풍선이 남아 있다');
    assert.equal(w.document.querySelectorAll('.hz-row.is-debate-speaking').length, 0, '말하는 표시가 남아 있다');

    /* 같은 지문 — 다시 실행하지 않는다 */
    dbg(w).maybeRunDebate('warning', 0);
    await sleep(400);
    assert.equal(statsOf(w).started, first, '같은 경고 지문에서 토론이 다시 시작됐다');

    /* 지문이 바뀌면(새 경고) 다시 1회 */
    const info = w.jisuGetZoneAlertInfo;
    w.jisuGetZoneAlertInfo = function (k, snap) {
      if (k === 'inbound') return { level: 'danger', badge: '긴급 9', text: '긴급 9건' };
      return info(k, snap);
    };
    dbg(w).maybeRunDebate('warning', 0);
    await waitFor(w, () => statsOf(w).started === first + 1, 4000, '새 지문 토론');
    w.jisuGetZoneAlertInfo = info;
    assert.deepEqual(p.errors, [], p.errors.join(' | '));
  } finally { softClose(w); }
});

/* ───────── 4. 진행 중 저장 → 보류 후 이어서 (M-2 + R-3) ───────── */
test('④ 토론 진행 중 일괄등록 저장은 보류했다가 끝난 뒤 이어서 1회 실행된다(R-3 전용 drainTimer)', async () => {
  const p = await load({ admin: true, wait: 1600 });
  const w = p.w;
  try {
    assert.deepEqual(p.errors, [], p.errors.join(' | '));
    /* 첫 자동 토론은 로컬 폴백(API 키 없음)으로 실제 재생된다 */
    await waitFor(w, () => statsOf(w).started >= 1, 8000, '첫 토론 시작');
    await waitFor(w, () => statsOf(w).running === false, 30000, '첫 토론 끝');
    const base = statsOf(w).started;

    /* 진행 중에 일괄등록 저장 2건 — 같은 순간에 두 번 불러 확실히 '진행 중' 상태에서 큐에 쌓는다 */
    const p1 = dbg(w).maybeRunDebate('batch', 1);
    dbg(w).maybeRunDebate('batch', 2);
    assert.equal(statsOf(w).running, true, '토론이 진행 중이 아니다');
    assert.equal(statsOf(w).pendingBatch, 2, '진행 중 저장이 보류 큐에 쌓이지 않았다');
    assert.equal(statsOf(w).started, base + 1, '진행 중인데 새 토론이 겹쳐 시작됐다');

    /* 끝나면 전용 drainTimer 로 900ms 뒤 이어서 1회 (clearAllTimers 에 지워지지 않는다) */
    await waitFor(w, () => statsOf(w).running === false && statsOf(w).drainTimer === true, 30000, '끝난 뒤 보류 타이머');
    await waitFor(w, () => statsOf(w).started === base + 2, 6000, '보류분 토론 시작');
    assert.equal(statsOf(w).pendingBatch, 0, '보류 큐가 비지 않았다');
    await p1;
    await waitFor(w, () => statsOf(w).running === false, 30000, '두 번째 토론 끝');
    await waitFor(w, () => w.document.querySelectorAll('#cbMsgs .cb-msg.is-bot').length >= 2, 6000, '두 번째 결론 카드');
    assert.deepEqual(p.errors, [], p.errors.join(' | '));
  } finally { softClose(w); }
});

/* ───────── 5. 실제 일괄등록 저장 경로가 이벤트를 쏜다 (Patch 2 원본 실행) ───────── */
test('⑤ 실제 일괄등록 저장(jisuBatchApi.applyText)이 jisu:batch-saved 를 1회 쏘고 addedCount 를 싣는다', async () => {
  const p = await load({ admin: true, wait: 1600 });
  const w = p.w;
  try {
    assert.deepEqual(p.errors, [], p.errors.join(' | '));
    const got = [];
    w.addEventListener('jisu:batch-saved', e => got.push({ n: e.detail && e.detail.addedCount, ids: e.detail && e.detail.addedIds }));
    const r = w.jisuBatchApi.applyText('입고 SH 8 TON', 'inbound');
    assert.ok(r && r.ok, '일괄 저장이 실패했다: ' + JSON.stringify(r));
    assert.ok(r.addedCount >= 1, 'addedCount 가 없다: ' + JSON.stringify(r));
    await waitFor(w, () => got.length >= 1, 2000, 'batch-saved 이벤트');
    assert.equal(got.length, 1, '이벤트가 여러 번 나갔다: ' + got.length);
    assert.equal(got[0].n, r.addedCount, 'addedCount 가 저장 결과와 다르다');
    assert.deepEqual(got[0].ids, r.addedIds, 'addedIds 가 저장 결과와 다르다');
    /* 중복 저장(같은 글자)으로 addedCount=0 이면 이벤트도 없다 */
    const r2 = w.jisuBatchApi.applyText('입고 SH 8 TON', 'inbound');
    if (r2 && r2.ok && r2.addedCount === 0) {
      await sleep(600);
      assert.equal(got.length, 1, '저장 0건인데 이벤트가 나갔다');
    }
    assert.deepEqual(p.errors, [], p.errors.join(' | '));
  } finally { softClose(w); }
});

/* ───────── 6. R-1 — #cmdList 직접 관찰 (단건 등록 즉시 감지) ───────── */
test('⑥ R-1 · #cmdList 에 변화가 생기면 약 1초 안에 다시 확인한다(MutationObserver)', async () => {
  const p = await load({ admin: true, wait: 1500 });
  const w = p.w;
  try {
    assert.deepEqual(p.errors, [], p.errors.join(' | '));
    const list = w.document.getElementById('cmdList');
    assert.ok(list, '#cmdList 가 없다');
    /* 화면이 목록을 다시 그려 노드가 갈려도 관찰이 다시 붙는지 */
    dbg(w).watchCmdList();
    assert.equal(dbg(w).obsHost(), w.document.getElementById('cmdList'), '#cmdList 관찰이 붙어 있지 않다');
    const before = statsOf(w);
    list.appendChild(w.document.createElement('div'));
    await waitFor(w, () => statsOf(w).obsHits > before.obsHits, 4000, 'MutationObserver 감지');
    await waitFor(w, () => statsOf(w).scheduled > before.scheduled, 4000, '재확인 예약');
    assert.deepEqual(p.errors, [], p.errors.join(' | '));
  } finally { softClose(w); }
});

/* ───────── 7. R-2 — 비정상 zone 문자열 방어 + 생산 A~H 별칭 ───────── */
test('⑦ R-2 · 비정상 turn.zone 은 버리고(예외 0) 생산 A~H 는 생산 줄로 붙인다', async () => {
  const p = await load({ admin: true, wait: 1500 });
  const w = p.w;
  try {
    assert.deepEqual(p.errors, [], p.errors.join(' | '));
    /* 자동 토론이 먼저 끝난 뒤에 손으로 재생한다(겹치면 서로의 타이머를 지운다) */
    await waitFor(w, () => statsOf(w).started >= 1, 10000, '자동 토론 시작');
    await waitFor(w, () => statsOf(w).running === false, 30000, '자동 토론 끝');
    assert.equal(dbg(w).isAdminDashOpen(), true, '시험 화면이 관리자 화면으로 판정되지 않는다');
    const seen = [];
    const mo = new w.MutationObserver(muts => muts.forEach(m => {
      const t = m.target;
      if (m.attributeName === 'class' && t.classList && t.classList.contains('hz-row') && t.classList.contains('is-debate-speaking')) {
        seen.push(t.getAttribute('data-zone-goto'));
      }
    }));
    /* 구역 카드가 다시 그려져도 놓치지 않게 문서 전체를 본다 */
    mo.observe(w.document.getElementById('cmdList') || w.document.body, { attributes: true, subtree: true, attributeFilter: ['class'] });

    let threw = null;
    try {
      dbg(w).playDebate({
        turns: [
          { zone: 'x"][name="q', text: '이건 버려져야 한다' },
          { zone: 'production-a', text: '생산 지원 가능' },
          { zone: 'outbound', text: '출고 먼저 간다' }
        ],
        verdict: { headline: '결론 검증', actions: ['1순위: 가', '2순위: 나', '3순위: 다'] }
      });
    } catch (e) { threw = e; }
    assert.equal(threw, null, '비정상 zone 에서 예외가 났다: ' + (threw && threw.message));
    await waitFor(w, () => seen.includes('outbound'), 12000, '말하는 구역 표시');
    await waitFor(w, () => w.document.querySelector('#cbMsgs .cb-msg.is-bot'), 12000, '결론 카드');
    await waitFor(w, () => statsOf(w).running === false, 4000, '끝');
    assert.ok(seen.includes('production'), '생산 A~H 가 생산 줄로 붙지 않았다: ' + JSON.stringify(seen));
    assert.equal(seen.includes('x"][name="q'), false, '비정상 zone 이 줄로 붙었다');
    assert.equal(seen.length, 2, '화이트리스트에 없는 구역이 말하는 표시를 받았다: ' + JSON.stringify(seen));
    assert.deepEqual(p.errors, [], p.errors.join(' | '));
  } finally { softClose(w); }
});

/* ───────── 8. 보완2 — 18초 공유 데드라인 안에 로컬 폴백 (fetch·res.json 모두 abort) ───────── */
test('⑧ 보완2 · API 가 응답하지 않으면 공유 데드라인 안에 로컬 폴백으로 넘어간다(최악 18초 보장)', async () => {
  const hangFetch = (w, mode) => (url, opts) => new Promise((resolve, reject) => {
    const abort = () => reject(Object.assign(new Error('aborted'), { name: 'AbortError' }));
    if (opts && opts.signal) { if (opts.signal.aborted) return abort(); opts.signal.addEventListener('abort', abort); }
    if (mode === 'json') resolve({ ok: true, status: 200, json: () => new Promise(() => { }) });
    /* mode === 'never' → 영원히 응답 없음 */
  });
  const p = await load({ admin: true, wait: 1500, deadline: 300, seed: { 'jisu-gemini-key': 'test-key-not-real' }, fetch: null });
  const w = p.w;
  try {
    assert.deepEqual(p.errors, [], p.errors.join(' | '));
    assert.equal(dbg(w).deadlineMs, 300, '시험용 데드라인 설정이 먹지 않았다');
    await waitFor(w, () => statsOf(w).running === false, 8000, '첫 토론 정리');

    const runOne = async (mode) => {
      w.fetch = hangFetch(w, mode);
      const t0 = Date.now();
      const before = statsOf(w).fallbacks;
      await dbg(w).maybeRunDebate('batch', 1);
      const took = Date.now() - t0;
      assert.ok(statsOf(w).fallbacks > before, mode + ': 로컬 폴백으로 넘어가지 않았다');
      assert.ok(took < 3000, mode + ': 데드라인(' + dbg(w).deadlineMs + 'ms)을 넘겨 ' + took + 'ms 걸렸다');
      await waitFor(w, () => statsOf(w).running === false, 20000, mode + ': 폴백 토론 끝');
    };
    await runOne('never');   /* fetch 자체가 응답 없음 → AbortController 로 끊는다 */
    await runOne('json');    /* 응답 헤더는 왔는데 res.json() 이 멈춤 → 같은 컨트롤러로 끊는다 */
    assert.deepEqual(p.errors, [], p.errors.join(' | '));
  } finally { softClose(w); }
});

/* ───────── 9. 작업자(?zone=)·키오스크(?kiosk=1) 화면에서는 실행하지 않는다 ───────── */
test('⑨ 작업자 구역 화면(?zone=) · 키오스크(?kiosk=1) 에서는 토론도 비서실장 창도 움직이지 않는다', async () => {
  for (const [url, label] of [
    ['https://jisu.test/POSCO-M/JISU/index.html?zone=inbound', '?zone=inbound'],
    ['https://jisu.test/POSCO-M/JISU/index.html?kiosk=1', '?kiosk=1']
  ]) {
    const p = await load({ admin: true, url, wait: 2100 });
    const w = p.w;
    try {
      /* 첫 예약 확인(1.5초)이 돌았는지 먼저 기다린다 — 느린 환경에서 2초 시점엔 아직 안 돌 수 있다 */
      await waitFor(w, () => statsOf(w).blocked > 0 || statsOf(w).started > 0, 10000, label + ' 첫 확인');
      assert.equal(statsOf(w).started, 0, label + ' 에서 토론이 시작됐다');
      assert.ok(statsOf(w).blocked > 0, label + ' 에서 가드가 막지 않았다');
      assert.equal(fpOf(w), null, label + ' 에서 경고 지문이 찍혔다');
      assert.equal(bubbles(w).length, 0, label + ' 에서 말풍선이 생겼다');
      const opened = w.document.getElementById('chiefBubble').classList.contains('is-open');
      assert.equal(opened, false, label + ' 에서 비서실장 창이 열렸다');
      /* 직접 불러도 막힌다 */
      await dbg(w).maybeRunDebate('batch', 3);
      assert.equal(statsOf(w).started, 0, label + ' — 직접 호출에도 실행됐다');
      assert.equal(w.document.querySelectorAll('#cbMsgs .cb-msg.is-bot').length, 0, label + ' — 결론 카드가 생겼다');
      assert.deepEqual(p.errors, [], p.errors.join(' | '));
    } finally { softClose(w); }
  }
});
