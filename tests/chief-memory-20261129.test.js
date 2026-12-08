// 실행: NODE_PATH=<jsdom 설치 경로> node --test tests/chief-memory-20261129.test.js
//        (개별 실행: NODE_PATH=<jsdom 설치 경로> node tests/chief-memory-20261129.test.js JISU/index.html)
// 2026-11-29 수뽕 님 선택 ③: 지수 비서실장 '연속 대화 기억(최근 5~10턴)'.
//   · 질문·답변을 최대 10턴(16메시지)·24시간·8,000자로 유지하고 Gemini contents 에
//     user/model 교대 턴으로 보낸다 → "그거 3동으로 옮겨줘" 같은 후속 질문을 알아듣는다.
//   · 07:40·17:40 자동 브리핑도 model 턴으로 들어가 브리핑 꼬리 질문을 읽는다.
//   · 새로고침·닫아도 localStorage(jisu-chief-history-v1)에서 이어지고, '새 대화'로 비운다.
//   · 숫자는 언제나 이번에 새로 계산한 [집계]가 우선한다.
// 회귀 테스트 — jsdom + 가짜 Firebase + 가짜 IndexedDB. 네트워크·운영 DB·푸시 서버로 나가지 않는다.
const fs = require('fs');
const path = require('path');
const assert = require('assert/strict');
const { test } = require('node:test');
const { JSDOM, VirtualConsole } = require('jsdom');
const { makeFakeFirebase } = require('./integration/fakefb');

const FILE = process.argv[2] && !process.argv[2].endsWith('.test.js') ? process.argv[2] : path.join(__dirname, '..', 'JISU', 'index.html');
const html = fs.readFileSync(FILE, 'utf8');

const sleep = ms => new Promise(r => setTimeout(r, ms));
const today = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Seoul', year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date());
const plain = x => JSON.parse(JSON.stringify(x));
const COMMANDS = 'jisu-commands-v1';
const HIST = 'jisu-chief-history-v1';
const BRIEF = 'jisu-chief-briefing-v1';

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

/* 페이지 하나 띄우기 — 밖으로 나가는 요청은 전부 가짜 응답 */
async function loadPage(seed, opt) {
  opt = opt || {};
  const errors = [];
  const vc = new VirtualConsole();
  const envOnly = m => /Not implemented: HTMLCanvasElement\.prototype\.getContext/.test(m);
  vc.on('jsdomError', e => { const m = String(e.message || e); if (!envOnly(m)) errors.push('jsdom: ' + m.slice(0, 200)); });
  vc.on('error', (...a) => errors.push('error: ' + a.map(String).join(' ').slice(0, 200)));
  const fidb = require('fake-indexeddb');
  const fake = makeFakeFirebase();
  const gemini = [];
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
      w.__geminiReply = null;
      w.fetch = (url, opts) => {
        const u = String(url);
        if (u.indexOf('generativelanguage') >= 0) {
          gemini.push({ url: u, body: opts && opts.body ? String(opts.body) : '' });
          if (w.__geminiReply) return Promise.resolve({ ok: true, json: () => Promise.resolve(w.__geminiReply) });
          return Promise.resolve({ ok: false, status: 400, json: () => Promise.resolve({ error: { message: 'API key not valid' } }) });
        }
        return Promise.resolve({ ok: true, json: () => Promise.resolve({}), text: () => Promise.resolve('') });
      };
      w.JISU_SCHEDULE_APPLY_TIME = { hour: 23, minute: 59 };
      w.__jisuClosed = false; w.__jisuTimers = new Set();
      const _st = w.setTimeout.bind(w), _si = w.setInterval.bind(w);
      w.setTimeout = (fn, ms, ...a) => { const id = _st(() => { w.__jisuTimers.delete(id); if (!w.__jisuClosed) fn(...a); }, ms); w.__jisuTimers.add(id); return id; };
      w.setInterval = (fn, ms, ...a) => { const id = _si(() => { if (!w.__jisuClosed) fn(...a); }, ms); w.__jisuTimers.add(id); return id; };
      Object.entries(seed || {}).forEach(([k, v]) => w.localStorage.setItem(k, v));
      /* 2026-12-01 로그인 게이트 이후: 관리자로 들어오지 않으면 게이트·관리자 창이 떠 있어
         자동 브리핑을 미룬다(BLOCKING_OVERLAYS). 이 파일은 비서실장 기억만 보므로 개발자 세션을 깔아 둔다. */
      if (!(seed || {})['jisu-admin-session-v1']) {
        w.localStorage.setItem('jisu-admin-session-v1', JSON.stringify({ role: 'dev', id: '7777', sid: 'test-dev', device: 'desktop', at: Date.now() }));
      }
    }
  });
  opened.push(dom.window);
  await sleep(opt.wait || 1700);
  return { w: dom.window, errors, gemini, fake };
}

const reply = (text, actions) => ({ candidates: [{ content: { parts: [{ text: JSON.stringify({ reply: text, actions: actions || [] }) }] } }] });
/* 2026-12-01: 비서실장 음성(Gemini TTS)도 generativelanguage 로 나가므로 '대화 모델' 요청만 센다 */
const chat = calls => calls.filter(x => !/"responseModalities"/.test(x.body));
const bodyAt = (p, i) => JSON.parse(chat(p.gemini)[i].body);
const texts = c => c.contents.map(x => x.parts[0].text);
const rolesAlt = (c) => {
  for (let i = 1; i < c.contents.length; i++) {
    assert.notEqual(c.contents[i].role, c.contents[i - 1].role,
      'contents 가 user/model 교대가 아니다: ' + c.contents.map(x => x.role).join(','));
  }
  assert.equal(c.contents[0].role, 'user', '첫 턴은 user([규칙+집계])여야 한다');
  assert.equal(c.contents[c.contents.length - 1].role, 'user', '마지막 턴은 이번 질문(user)이어야 한다');
};
const seedWork = (extra) => ({
  [COMMANDS]: JSON.stringify([{ id: 'w1', target: 'inbound:HH', kind: 'instruction', text: '오전 HH 54 TON', day: today }].concat(extra || []))
});

/* ───────── 1. 연속 질문: 직전 user/model 턴이 순서대로 함께 간다 ───────── */
test('연속 질문: 두 번째 요청의 contents 에 직전 질문·답변이 순서대로 들어가고, 마지막은 새 질문이다', async () => {
  const p = await loadPage(seedWork());
  try {
    const w = p.w;
    w.localStorage.setItem('jisu-chief-gemini-key', 'AIzaTESTKEY');
    w.__geminiReply = reply('금일작업 1건 중 완료 0 · 남음 1건입니다.');
    await w.jisuChief.ask('오늘 남은 작업 요약');
    await sleep(80);
    w.__geminiReply = reply('아까 말한 오전 HH 54 TON 건이군요. 3동으로 옮겨 등록할까요?');
    await w.jisuChief.ask('그거 3동으로 옮겨서 등록해줘');
    await sleep(80);
    assert.equal(chat(p.gemini).length, 2, '두 번 질문했는데 요청이 ' + chat(p.gemini).length + '번');

    /* 첫 질문은 대화가 없으니 예전과 같은 한 덩어리(user 1개) */
    const c1 = bodyAt(p, 0);
    assert.equal(c1.contents.length, 1, '첫 요청에 이전 대화가 섞였다: ' + c1.contents.map(x => x.role).join(','));
    assert.ok(/\[집계\]/.test(texts(c1)[0]) && /■ 금일작업( 상세[^:]*)?: 전체 1건/.test(texts(c1)[0]), '규칙+집계가 첫 메시지에 없다');

    /* 두 번째 요청: [규칙+집계] → 준비 답 → 질문1 → 답1 → 질문2 */
    const c2 = bodyAt(p, 1);
    rolesAlt(c2);
    const t = texts(c2);
    assert.ok(/\[집계\]/.test(t[0]), '집계가 빠졌다');
    const iq1 = t.findIndex(x => /오늘 남은 작업 요약/.test(x));
    const ia1 = t.findIndex(x => /남음 1건입니다/.test(x));
    const iq2 = t.findIndex(x => /3동으로 옮겨서 등록해줘/.test(x));
    assert.ok(iq1 > 0, '직전 질문이 없다: ' + JSON.stringify(t));
    assert.ok(ia1 > iq1, '직전 답변이 질문 뒤에 없다');
    assert.ok(iq2 > ia1, '이번 질문이 답변 뒤에 없다');
    assert.equal(c2.contents[c2.contents.length - 1].parts[0].text.indexOf('[사용자]'), 0, '마지막 턴이 이번 질문이 아니다');
    assert.ok(/\[집계\]를 우선/.test(t[t.length - 1]), '이전 숫자보다 [집계]를 우선하라는 줄이 없다');
    assert.equal(p.errors.length, 0, p.errors.join(' | '));
  } finally { softClose(p.w); }
});

test('[적용 확인] 결과도 기억에 남아 다음 질문에서 이어 묻는다', async () => {
  const p = await loadPage(seedWork());
  try {
    const w = p.w;
    w.localStorage.setItem('jisu-chief-gemini-key', 'AIzaTESTKEY');
    w.__geminiReply = reply('오전 HH 54 TON 을 완료 처리할까요?', [{ type: 'complete', id: 'w1' }]);
    await w.jisuChief.ask('오전 HH 완료 처리해줘');
    await sleep(80);
    w.document.querySelector('[data-cb-apply]').click();
    await sleep(200);
    const hist = plain(w.jisuChief.history());
    assert.ok(hist.some(m => m.r === 'm' && /\[적용 결과\] 1\/1건 반영/.test(m.t)), '적용 결과가 기억에 없다: ' + JSON.stringify(hist));
    w.__geminiReply = reply('네, 방금 1건 반영됐습니다.');
    await w.jisuChief.ask('그거 다 됐어?');
    await sleep(80);
    const t = texts(bodyAt(p, chat(p.gemini).length - 1));
    assert.ok(t.some(x => /제안한 실행 — 사용자 확인 대기/.test(x)), '제안한 실행이 맥락에 없다');
    assert.ok(t.some(x => /\[적용 결과\]/.test(x)), '적용 결과가 맥락에 없다');
  } finally { softClose(p.w); }
});

/* ───────── 2. 자동 브리핑 → 꼬리 질문 ───────── */
const BRIEF_AM = '2026-11-29-0740';
const briefJson = () => JSON.stringify({
  id: BRIEF_AM, slot: 'am', title: '🌅 07:40 아침 브리핑 · 주간',
  text: '📋 금일작업 **6건** — 남음 **5**\n📦 **입고 중량 중복 의심** — 코드 **HH** · LOT **HH1234** · **20 TON × 2건**',
  createdAt: Date.now(), expiresAt: Date.now() + 6 * 3600 * 1000
});

test('07:40 브리핑이 뜬 직후 질문하면 브리핑 요지가 model 턴으로 함께 간다', async () => {
  const p = await loadPage(Object.assign(seedWork(), { [BRIEF]: briefJson() }));
  try {
    const w = p.w, doc = w.document;
    assert.ok(doc.querySelector('[data-cb-briefing="' + BRIEF_AM + '"]'), '브리핑이 말풍선에 없다');
    w.localStorage.setItem('jisu-chief-gemini-key', 'AIzaTESTKEY');
    w.__geminiReply = reply('브리핑에서 말한 HH1234 20 TON 2건 중복 건입니다.');
    await w.jisuChief.ask('아까 브리핑에서 말한 중복 입고 건 다시 알려줘');
    await sleep(80);
    const c = bodyAt(p, 0);
    rolesAlt(c);
    const t = texts(c);
    const ib = t.findIndex(x => /아침 브리핑/.test(x));
    const iq = t.findIndex(x => /아까 브리핑에서 말한 중복 입고 건/.test(x));
    assert.ok(ib > 0, '브리핑이 맥락에 없다: ' + JSON.stringify(t).slice(0, 400));
    assert.ok(/HH1234/.test(t[ib]), '브리핑 본문(중복 건)이 맥락에 없다');
    assert.ok(iq > ib, '브리핑이 질문보다 뒤에 있다');
    /* 같은 브리핑이 두 번 들어가지 않는다 */
    assert.equal(t.filter(x => /07:40 아침 브리핑/.test(x)).length, 1, '브리핑이 중복 저장됐다');
    assert.ok(/맥락 1턴/.test(doc.getElementById('cbMem').textContent), '기억 표시가 없다: ' + doc.getElementById('cbMem').textContent);
  } finally { softClose(p.w); }
});

/* ───────── 3. 최대 턴/메시지 제한 ───────── */
/* 2026-12-08 빌드 2055 병합 — 비서실장 대화 기억 한도가 20턴·30메시지·24,000자·48시간으로 늘었다 */
test('20턴·30메시지 제한: 넘치면 오래된 질문부터 정리된다', async () => {
  const p = await loadPage(seedWork());
  try {
    const w = p.w;
    w.localStorage.setItem('jisu-chief-gemini-key', 'AIzaTESTKEY');
    for (let i = 1; i <= 20; i++) {
      w.__geminiReply = reply('답 ' + i);
      await w.jisuChief.ask('질문 ' + i);
      await sleep(20);
    }
    const h = plain(w.jisuChief.history());
    const users = h.filter(m => m.r === 'u');
    assert.ok(h.length <= 30, '메시지가 30개를 넘었다: ' + h.length);
    assert.equal(users.length, 15, '남은 질문 턴이 15가 아니다: ' + users.length);
    assert.ok(!h.some(m => /^질문 1$/.test(m.t)), '가장 오래된 질문이 남아 있다');
    assert.ok(h.some(m => /^질문 20$/.test(m.t)), '최신 질문이 사라졌다');
    assert.ok(h.filter(m => m.r === 'm').length <= 15, 'model 턴이 15개를 넘었다');
    /* 마지막 요청 본문에도 오래된 질문은 없다 */
    const t = texts(bodyAt(p, chat(p.gemini).length - 1));
    assert.ok(!t.some(x => /^\[사용자\]\n질문 1$/m.test(x)), '오래된 질문이 요청에 남았다');
    assert.ok(/맥락 15턴/.test(w.document.getElementById('cbMem').textContent), '기억 표시: ' + w.document.getElementById('cbMem').textContent);
  } finally { softClose(p.w); }
});

test('48시간 지난 대화는 자동으로 버리고, 최근 것만 남긴다', async () => {
  const old = Date.now() - 49 * 3600 * 1000;
  const seed = Object.assign(seedWork(), {
    [HIST]: JSON.stringify({ v: 1, at: old, msgs: [
      { r: 'u', t: '어제 물어본 질문', at: old },
      { r: 'm', t: '어제의 답', at: old + 1000 },
      { r: 'u', t: '방금 물어본 질문', at: Date.now() - 60000 },
      { r: 'm', t: '방금의 답', at: Date.now() - 59000 }
    ] })
  });
  const p = await loadPage(seed);
  try {
    const w = p.w;
    const h = plain(w.jisuChief.history());
    assert.ok(!h.some(m => /어제 물어본 질문/.test(m.t)), '49시간 지난 대화가 남아 있다');
    assert.ok(h.some(m => /방금 물어본 질문/.test(m.t)), '최근 대화가 사라졌다');
    assert.equal(h.length, 2);
    assert.ok(/맥락 1턴/.test(w.document.getElementById('cbMem').textContent));
  } finally { softClose(p.w); }
});

/* ───────── 4. 새 대화(초기화) ───────── */
test("'새 대화' 버튼: 저장된 맥락과 화면을 비우고, 다음 질문에 이전 대화가 안 들어간다", async () => {
  const p = await loadPage(seedWork());
  try {
    const w = p.w, doc = w.document;
    w.localStorage.setItem('jisu-chief-gemini-key', 'AIzaTESTKEY');
    w.__geminiReply = reply('첫 번째 답입니다.');
    await w.jisuChief.ask('첫 번째 질문');
    await sleep(80);
    w.__geminiReply = reply('두 번째 답입니다.');
    await w.jisuChief.ask('두 번째 질문');
    await sleep(80);
    assert.ok(w.localStorage.getItem(HIST), '대화가 저장되지 않았다');
    assert.ok(/맥락 2턴/.test(doc.getElementById('cbMem').textContent));

    doc.getElementById('cbNewChat').click();
    await sleep(60);
    assert.equal(w.localStorage.getItem(HIST), null, '새 대화를 눌러도 저장된 맥락이 남아 있다');
    assert.equal(w.jisuChief.turns(), 0);
    assert.equal(doc.getElementById('cbMem').hidden, true, '기억 표시가 남아 있다');
    assert.ok(!/첫 번째 질문/.test(doc.getElementById('cbMsgs').textContent), '화면에 이전 대화가 남아 있다');
    assert.ok(/금일작업/.test(doc.getElementById('cbMsgs').textContent), '새 대화 뒤 인사가 없다');

    w.__geminiReply = reply('새 답입니다.');
    await w.jisuChief.ask('세 번째 질문');
    await sleep(80);
    const t = texts(bodyAt(p, chat(p.gemini).length - 1));
    assert.equal(t.length, 1, '초기화 뒤에도 이전 대화가 요청에 들어갔다: ' + JSON.stringify(t).slice(0, 300));
    assert.ok(!/첫 번째 질문|첫 번째 답/.test(t[0]), '이전 대화 글자가 요청에 남았다');
  } finally { softClose(p.w); }
});

/* ───────── 5. 새로고침해도 이어진다 ───────── */
test('새로고침해도 최근 대화를 되살려 이어 보고, 다음 질문도 그 맥락으로 간다', async () => {
  const p1 = await loadPage(seedWork());
  let hist;
  try {
    const w = p1.w;
    w.localStorage.setItem('jisu-chief-gemini-key', 'AIzaTESTKEY');
    w.__geminiReply = reply('RAS-2 20 TON 은 출고 대기중입니다.');
    await w.jisuChief.ask('출고 남은 거 뭐야?');
    await sleep(80);
    hist = plain(w.jisuChief.history());
    assert.equal(hist.length, 2, '질문·답 저장 실패');
  } finally { softClose(p1.w); }

  const p2 = await loadPage(Object.assign(seedWork(), { [HIST]: JSON.stringify({ v: 1, at: Date.now(), msgs: hist }) }));
  try {
    const w = p2.w, doc = w.document;
    doc.getElementById('jisuChiefBtn').click();
    await sleep(120);
    const txt = doc.getElementById('cbMsgs').textContent;
    assert.ok(/출고 남은 거 뭐야/.test(txt), '새로고침 뒤 이전 질문이 보이지 않는다: ' + txt.slice(0, 200));
    assert.ok(/RAS-2 20 TON 은 출고 대기중입니다/.test(txt), '새로고침 뒤 이전 답변이 보이지 않는다');
    assert.ok(/이전 대화/.test(txt), '이어 보는 중이라는 안내가 없다');
    assert.ok(!/할 일을 말하면 확인 후 처리하겠습니다/.test(txt), '이전 대화가 있는데 처음 인사를 다시 한다');
    assert.ok(/맥락 1턴/.test(doc.getElementById('cbMem').textContent), '기억 표시가 없다');

    w.localStorage.setItem('jisu-chief-gemini-key', 'AIzaTESTKEY');
    w.__geminiReply = reply('그 RAS-2 20 TON 입니다.');
    await w.jisuChief.ask('그거 다시 알려줘');
    await sleep(80);
    const t = texts(bodyAt(p2, 0));
    assert.ok(t.some(x => /출고 남은 거 뭐야/.test(x)) && t.some(x => /출고 대기중입니다/.test(x)),
      '복원한 대화가 요청에 들어가지 않았다');
    assert.equal(p2.errors.length, 0, p2.errors.join(' | '));
  } finally { softClose(p2.w); }
});

/* ───────── 6. 기존 안전장치 유지 ───────── */
test('대화 기억이 쌓여도 기록 밖 DB 변경은 [적용 확인] 전에는 일어나지 않는다', async () => {
  const p = await loadPage(seedWork());
  try {
    const w = p.w;
    w.localStorage.setItem('jisu-chief-gemini-key', 'AIzaTESTKEY');
    const before = w.localStorage.getItem(COMMANDS);
    w.__geminiReply = reply('완료 처리할까요?', [{ type: 'complete', id: 'w1' }]);
    await w.jisuChief.ask('오전 HH 완료 처리해줘');
    await sleep(80);
    w.__geminiReply = reply('방금 것은 적용하지 않았습니다.');
    await w.jisuChief.ask('그거 그냥 두자');
    await sleep(80);
    assert.equal(w.localStorage.getItem(COMMANDS), before, '대화가 이어지면서 [적용 확인] 전에 DB 가 바뀌었다');
    const h = plain(w.jisuChief.history());
    assert.ok(h.some(m => /사용자 확인 대기/.test(m.t)), '계획이 기억에 남지 않았다');
  } finally { softClose(p.w); }
});
