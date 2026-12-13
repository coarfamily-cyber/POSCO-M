// 실행: node --test tests/chief-zone-react-20261213.test.js
// 2026-12-13 수뽕 님 첨부 `…비서실장질문 구역캐릭터 자유반응 패치 20261213` 반영 검증.
//   ① 비서실장 답변 직후 `jisu:chief-asked`(AI·키 없음 두 경로)
//   ② 구역별 알림 캐릭터 자유 반응(폴백 3개·언급 구역 먼저·성격 문구)
//   ③ V4 무료 한도 보호(일일 상한·429 당일 회피·성공 1회 기록)
//   ④ 비서실장 말풍선에 중복 결론 카드 미생성
//   ⑤ 토론(playDebate)과 타이머·말풍선이 겹치지 않음 — 토론 중엔 보류, 끝난 뒤 1회
// jsdom + 가짜 Firebase + fetch 스텁. 운영 DB·Gemini·Web Push·ntfy 로 나가지 않는다.
const fs = require('fs');
const path = require('path');
const assert = require('assert/strict');
const { test } = require('node:test');
const { JSDOM, VirtualConsole, ResourceLoader } = require('jsdom');
require('./integration/late-noise');
const quietWindow = require('./integration/quiet-window');
const { makeFakeFirebase } = require('./integration/fakefb');
const fidb = require('fake-indexeddb');

const html = fs.readFileSync(path.join(__dirname, '..', 'JISU', 'index.html'), 'utf8');
const sleep = ms => new Promise(r => setTimeout(r, ms));
const KST = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Seoul', year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date());

const ROOT = path.join(__dirname, '..');
/* JISU/*.js 를 로컬 파일로 읽어 준다 — login-gate.js 가 있어야 관리자 세션 판정(isAdminDashOpen)이 산다 */
class LocalLoader extends ResourceLoader {
  fetch(url) {
    try {
      const m = /\/POSCO-M\/JISU\/([\w.\-]+\.js)(?:\?.*)?$/.exec(String(url));
      if (m) return Promise.resolve(fs.readFileSync(path.join(ROOT, 'JISU', m[1])));
    } catch (_) { }
    return Promise.resolve(Buffer.from(''));
  }
}

const opened = [];
async function load(extra, opt) {
  opt = opt || {};
  const errors = [];
  const vc = new VirtualConsole();
  const envOnly = m => /Not implemented: (HTMLCanvasElement\.prototype\.getContext|window\.scrollTo|navigation)/.test(m);
  vc.on('jsdomError', e => { const m = String(e.message || e); if (!envOnly(m)) errors.push('jsdom: ' + m.slice(0, 180)); });
  vc.on('error', (...a) => { const m = a.map(String).join(' '); if (!envOnly(m)) errors.push('error: ' + m.slice(0, 180)); });
  const fake = makeFakeFirebase();
  const dom = new JSDOM(html, {
    url: 'https://jisu.test/POSCO-M/JISU/index.html', runScripts: 'dangerously', pretendToBeVisual: true, virtualConsole: vc,
    resources: new LocalLoader(),
    beforeParse(w) {
      quietWindow.install(w);
      try { Object.defineProperty(w, 'innerWidth', { value: 1920, configurable: true, writable: true }); } catch (_) { }
      w.firebase = fake.firebase; w.indexedDB = fidb.indexedDB;
      ['IDBKeyRange', 'IDBObjectStore', 'IDBIndex', 'IDBCursor', 'IDBCursorWithValue', 'IDBDatabase', 'IDBTransaction', 'IDBRequest', 'IDBOpenDBRequest', 'IDBFactory', 'IDBVersionChangeEvent'].forEach(n => { if (fidb[n]) w[n] = fidb[n]; });
      w.alert = () => { }; w.confirm = () => true;
      w.matchMedia = w.matchMedia || (() => ({ matches: false, addListener() { }, removeListener() { }, addEventListener() { }, removeEventListener() { }, dispatchEvent() { return false; } }));
      w.ResizeObserver = w.ResizeObserver || class { observe() { } unobserve() { } disconnect() { } };
      w.IntersectionObserver = w.IntersectionObserver || class { observe() { } unobserve() { } disconnect() { } };
      w.scrollTo = () => { };
      w.URL.createObjectURL = () => 'blob:fake-url'; w.URL.revokeObjectURL = () => { };
      w.fetch = (url, init) => {
        const u = String(url);
        if (/\/api\/session$/.test(u)) {
          const mode = (/"7777"/.test(String(init && init.body || ''))) ? 'dev' : 'admin';
          return Promise.resolve({ ok: true, status: 200, json: () => Promise.resolve({ ok: true, mode: mode, uid: 'admin:7777', role: 'admin', token: 'h.p.s' }) });
        }
        if (opt.gem) return opt.gem(u, init);
        return Promise.resolve({ ok: false, status: 400, json: () => Promise.resolve({ error: { message: 'no key' } }) });
      };
      w.XMLHttpRequest = class { open() { } send() { } setRequestHeader() { } addEventListener() { } };
      w.__JISU_DEBATE_PACE = { type: 4, gap: 90 };
      w.__JISU_DEBATE_IGNORE_HOURS = true;
      w.localStorage.setItem('jisu-admin-session-v1', JSON.stringify({ role: 'admin', id: '7777', sid: 'react', device: 'desktop', at: Date.now() }));
      w.localStorage.setItem('jisu-commands-v1', JSON.stringify([
        { id: 'r1', target: 'packaging', kind: 'instruction', text: '똥백 2 LOT', at: '12. 13. 08:00', day: KST, carryCount: 2, carryFrom: '2026-12-11' },
        { id: 'r2', target: 'outbound', kind: 'instruction', text: '출고 L1 18 TON', at: '12. 13. 08:10', day: KST, urgent: true }
      ]));
      Object.entries(extra || {}).forEach(([k, v]) => w.localStorage.setItem(k, v));
    }
  });
  await sleep(1900);
  const p = { w: dom.window, dom, errors };
  opened.push(p);
  return p;
}
if (typeof test.after === 'function') test.after(async () => {
  opened.forEach(p => { try { p.w.__jisuClosed = true; } catch (_) { } quietWindow.stop(p.w); });
  await sleep(700);
});
const plain = v => JSON.parse(JSON.stringify(v));
/* 화면 로드 직후 자동 토론(경고 지문)이 돌 수 있다 — 끝난 뒤에 질문을 보낸다 */
async function waitIdle(w, ms) {
  const until = Date.now() + (ms || 12000);
  while (Date.now() < until) {
    try { if (!w.__jisuZoneDebate.isRunning()) return true; } catch (_) { return true; }
    await sleep(120);
  }
  return false;
}
const REACT_RE = /방금 말씀 들었어|알겠어, 입고|생산\(|오케이, 말 말고|방금 지시 떨어졌네|피치\(|다들 파이팅이야/;

test('① 소스 사양 — 이벤트·한도·중복 결론 금지가 코드에 있다', () => {
  assert.match(html, /CustomEvent\('jisu:chief-asked'/, 'jisu:chief-asked 발송이 없다');
  assert.match(html, /function emitChiefAsked\(/, 'emitChiefAsked 가 없다');
  const asked = (html.match(/emitChiefAsked\(/g) || []).length;
  assert.ok(asked >= 3, '답변 경로(AI·키 없음)에서 이벤트를 보내지 않는다: ' + asked);
  assert.match(html, /function requestChiefReactions\(/, 'requestChiefReactions 가 없다');
  assert.match(html, /q\.count >= DAILY_CAP/, 'DAILY_CAP 가드가 없다');
  assert.match(html, /q\.blocked\[models\[i\]\]/, '429 당일 회피가 없다');
  assert.match(html, /resp\.status === 429\)\{ markModel429/, '429 기록이 없다');
  assert.match(html, /recordApiCall\(\);\s+\/\* 무료 한도 1회 사용 기록 \*\//, '성공 시 한도 기록이 없다');
  /* 반응 엔진은 비서실장 결론 카드를 만들지 않는다 */
  const play = html.slice(html.indexOf('function playZoneReactionsOnly'), html.indexOf('async function requestChiefReactions'));
  assert.equal(/showChiefConclusion|conclusionHtml/.test(play), false, '구역 반응이 비서실장 결론 카드를 만든다');
  /* 토론과 겹치지 않게 보류·재개 배선 */
  assert.match(html, /if\(running\)\{ pendingChiefReact = \{ question:question, reply:reply \}; return; \}/, '토론 중 보류가 없다');
  assert.match(html, /if\(pendingChiefReact\)\{/, '토론 종료 뒤 재개가 없다');
  assert.match(html, /chiefReactGen\+\+;\s+\/\* 진행 중인 구역 자유 반응은 토론이 시작되면 멈춘다 \*\//, '토론 시작 시 반응 취소가 없다');
});

test('② 언급 구역 먼저 · 폴백 3개 · 성격 문구', async () => {
  const { w } = await load();
  const api = w.__jisuZoneDebate;
  assert.equal(typeof api.startChiefReactions, 'function', 'startChiefReactions 노출 없음');
  assert.deepEqual(plain(api.detectMentionedZones('출고 L1 어떻게 되고 있어?')), ['outbound']);
  assert.equal(plain(api.detectMentionedZones('포장 2동 먼저 처리해줘'))[0], 'packaging');
  const state = api.collectZoneState();
  const turns = plain(api.buildChiefReactFallback(state, '출고 L1 어떻게 되고 있어?'));
  assert.equal(turns.length, 3, JSON.stringify(turns));
  assert.equal(turns[0].zone, 'outbound', '언급 구역이 먼저가 아니다: ' + JSON.stringify(turns));
  assert.ok(/출고/.test(turns[0].text));
  turns.forEach(t => assert.ok(t.text && t.text.length <= 80, '문구 이상: ' + JSON.stringify(t)));
});

test('② 구역 캐릭터 자유 반응 말풍선이 실제로 그려지고 비서실장 말풍선에는 카드가 안 붙는다', async () => {
  const { w } = await load();
  await waitIdle(w, 15000);
  await sleep(200);
  const before = w.document.querySelectorAll('#cbMsgs .cb-msg').length;
  w.dispatchEvent(new w.CustomEvent('jisu:chief-asked', { detail: { question: '출고 L1 어떻게 되고 있어?', reply: '출고 잔여 확인하겠습니다.', hasPlan: false } }));
  let seen = false, text = '';
  for (let i = 0; i < 90; i++) {
    await sleep(80);
    const b = [...w.document.querySelectorAll('.home-zones .hz-debate-bubble')].find(x => REACT_RE.test(x.textContent));
    if (b && b.textContent.trim()) { seen = true; text = b.textContent.trim(); break; }
  }
  assert.ok(seen, '구역 반응 말풍선이 그려지지 않았다');
  assert.ok(/출고/.test(text), '반응 문구가 이상하다: ' + text);
  assert.ok(w.document.querySelector('.home-zones .hz-row.is-debate-speaking'), '말하는 구역 표시가 없다');
  const after = w.document.querySelectorAll('#cbMsgs .cb-msg').length;
  assert.equal(after, before, '비서실장 말풍선에 중복 카드가 붙었다');
});

test('③ 무료 한도(일일 상한)면 API 0회로 폴백한다', async () => {
  let calls = 0;
  const { w } = await load({ 'jisu-zone-debate-quota-v4': JSON.stringify({ day: KST, count: 30, lastAt: 0, blocked: {} }) }, { gem: () => { calls++; return Promise.resolve({ ok: false, status: 400, json: () => Promise.resolve({}) }); } });
  w.localStorage.setItem('jisu-gemini-key', 'test-key');
  await waitIdle(w, 15000);
  calls = 0;   /* 로드 직후 자동 토론의 호출은 빼고, 질문 반응의 호출만 센다 */
  w.dispatchEvent(new w.CustomEvent('jisu:chief-asked', { detail: { question: '입고 상태 알려줘', reply: '네.' } }));
  let seen = false;
  for (let i = 0; i < 70; i++) {
    await sleep(80);
    const b = [...w.document.querySelectorAll('.home-zones .hz-debate-bubble')].find(x => REACT_RE.test(x.textContent));
    if (b && b.textContent.trim()) { seen = true; break; }
  }
  assert.ok(seen, '한도 초과인데 반응이 없다(폴백이 안 돎)');
  assert.equal(calls, 0, '일일 상한인데 API를 호출했다');
});

test('③ 429 모델은 당일 건너뛰고 다음 모델로 넘어간다', async () => {
  const hits = [];
  const { w } = await load({ 'jisu-zone-debate-quota-v4': JSON.stringify({ day: KST, count: 1, lastAt: 0, blocked: { 'gemini-3.1-flash-lite': Date.now() } }) }, { gem: (u) => { hits.push(String(u)); return Promise.resolve({ ok: false, status: 500, json: () => Promise.resolve({}) }); } });
  w.localStorage.setItem('jisu-gemini-key', 'test-key');
  w.dispatchEvent(new w.CustomEvent('jisu:chief-asked', { detail: { question: '피치 상태 어때', reply: '네.' } }));
  await sleep(1200);
  assert.ok(hits.length > 0, 'API 시도가 없다');
  assert.equal(hits.some(u => /gemini-3\.1-flash-lite/.test(u)), false, '429 모델을 다시 호출했다: ' + JSON.stringify(hits));
});

test('⑤ 토론 중에는 반응을 보류하고, 토론이 끝나면 1회 이어서 보여 준다', async () => {
  const { w } = await load();
  await sleep(300);
  const api = w.__jisuZoneDebate;
  const p = api.maybeRunDebate('patrol');
  await sleep(80);
  assert.equal(api.isRunning(), true, '토론이 시작되지 않았다');
  w.dispatchEvent(new w.CustomEvent('jisu:chief-asked', { detail: { question: '출고 L1 어떻게 되고 있어?', reply: '네.' } }));
  await sleep(350);
  const t1 = [...w.document.querySelectorAll('.home-zones .hz-debate-bubble')].map(b => b.textContent).join(' ');
  assert.ok(!/방금 말씀 들었어/.test(t1), '토론 중에 자유 반응이 끼어들었다: ' + t1);
  /* 토론이 끝난 뒤 반응이 이어서 나온다 */
  let seen = false;
  for (let i = 0; i < 120; i++) {
    await sleep(100);
    if (!api.isRunning()) {
      const b = w.document.querySelector('.home-zones .hz-debate-bubble');
      if (b && /방금 말씀 들었어|방금 지시 떨어졌네|방금 말씀/.test(b.textContent)) { seen = true; break; }
    }
  }
  assert.ok(seen, '토론이 끝난 뒤 보류한 구역 반응이 이어지지 않았다');
  await p;
});
