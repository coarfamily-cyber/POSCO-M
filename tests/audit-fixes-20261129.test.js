// 실행: NODE_PATH=<jsdom 설치 경로> node --test tests/audit-fixes-20261129.test.js
//        (개별 실행: NODE_PATH=<jsdom 설치 경로> node tests/audit-fixes-20261129.test.js JISU/index.html)
// 2026-11-29 외부 감사 리포트 8건 수정 회귀 테스트 (수뽕 님 지시 "수정 배포해줘").
//   1. #cmdSubmit 카드 ID 랜덤 접미사 — 같은 ms 에 여러 건을 등록해도 ID 가 겹치지 않는다
//   2. 비서실장 addMemo() 화면 즉시 갱신 — 새로고침 없이 특이사항이 카드에 보인다
//   3. 엑셀 collectPhotos() 인증 토큰 연동 — 주소는 JISU_FIREBASE_CONFIG.databaseURL, 게이트가 켜지면 ?auth=
//   4. 비서실장 실행 계획 카드별 개별 바인딩 — 여러 계획·닫았다 열어도 자기 계획만 실행된다
//   5. submitCommandForm() 사이드바 폼 간섭 분리 — 작성 중 글·첨부 대기 사진을 건드리지 않는다
//   6. callGemini() 400/401/403 즉시 중단 — 다른 모델로 재요청하지 않는다(500 은 기존처럼 폴백)
//   7. .github/workflows/jisu-schedule.yml 푸시 시크릿
//   8. api/approve.js lookupByEmail 장애 시 502 (fail-open 방지)
//   + 수뽕 님 추가 지시: 'Flash-Lite' 모델명·무료 횟수 노출 문구 제거
// 회귀 테스트 — jsdom + 가짜 Firebase + 가짜 IndexedDB. 네트워크·운영 DB·푸시 서버로 나가지 않는다.
const fs = require('fs');
const path = require('path');
const assert = require('assert/strict');
const { test } = require('node:test');
const { JSDOM, VirtualConsole } = require('jsdom');
const { makeFakeFirebase } = require('./integration/fakefb');

const ROOT = path.join(__dirname, '..');
const FILE = process.argv[2] && !process.argv[2].endsWith('.test.js') ? process.argv[2] : path.join(ROOT, 'JISU', 'index.html');
const html = fs.readFileSync(FILE, 'utf8');

const sleep = ms => new Promise(r => setTimeout(r, ms));
const today = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Seoul', year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date());
const plain = x => JSON.parse(JSON.stringify(x));
const COMMANDS = 'jisu-commands-v1';
const MEMOS = 'jisu-memos-v1';
const DEFAULT_DB = 'https://posco-m-jisu-default-rtdb.asia-southeast1.firebasedatabase.app';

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

/* 페이지 하나 띄우기 — 밖으로 나가는 요청은 전부 가짜 응답(요청 주소는 urls 에 기록) */
async function loadPage(seed, opt) {
  opt = opt || {};
  const errors = [], urls = [];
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
      w.__geminiStatus = 0;          /* 0 이면 정상 응답, 숫자면 그 상태코드로 실패 */
      w.fetch = (url, opts) => {
        const u = String(url);
        urls.push(u);
        if (u.indexOf('generativelanguage') >= 0) {
          gemini.push({ url: u, body: opts && opts.body ? String(opts.body) : '' });
          const st = w.__geminiStatus;
          if (st) return Promise.resolve({ ok: false, status: st, json: () => Promise.resolve({ error: { message: 'status ' + st } }) });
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
    }
  });
  opened.push(dom.window);
  await sleep(opt.wait || 1700);
  return { w: dom.window, errors, gemini, fake, urls };
}

const reply = (text, actions) => ({ candidates: [{ content: { parts: [{ text: JSON.stringify({ reply: text, actions: actions || [] }) }] } }] });
const seedWork = (extra) => ({
  [COMMANDS]: JSON.stringify([{ id: 'w1', target: 'inbound', kind: 'instruction', text: '오전 HH 54 TON', day: today },
    { id: 'w2', target: 'pitch', kind: 'instruction', text: '오후 3동 20 TON', day: today }].concat(extra || []))
});
const dayOf = w => w.localStorage.getItem(COMMANDS);

/* ───────── 1. 같은 ms 에 여러 건을 등록해도 카드 ID 가 겹치지 않는다 ───────── */
test('감사①: 같은 ms 안에서 공지 2건을 한 번에 등록해도 ID 가 서로 다르다', async () => {
  const p = await loadPage({});
  try {
    const w = p.w;
    w.localStorage.setItem('jisu-chief-gemini-key', 'AIzaTESTKEY');
    w.jisuSendNtfy = () => { };            /* 실제 알림은 보내지 않는다 */
    w.__geminiReply = reply('두 건을 공지로 올릴까요?', [
      { type: 'add_notice', target: '*', text: '3동 출입문 점검' },
      { type: 'add_notice', target: '*', text: '4동 소화기 점검' }
    ]);
    await w.jisuChief.ask('3동·4동 점검을 공지로 올려줘');
    await sleep(120);
    const realNow = w.Date.now;
    w.Date.now = () => 1780000000000;      /* 같은 ms 로 고정 — 예전 코드라면 두 건이 같은 id 가 된다 */
    try {
      w.document.querySelector('[data-cb-apply]').click();
      await sleep(250);
    } finally { w.Date.now = realNow; }
    const all = JSON.parse(dayOf(w));
    const notices = all.filter(x => x.kind === 'notice');
    assert.equal(notices.length, 2, '공지 2건이 등록되지 않았다: ' + JSON.stringify(all));
    assert.notEqual(notices[0].id, notices[1].id, '같은 ms 에 등록된 두 건의 id 가 같다');
    assert.ok(/점검/.test(notices[0].text) && /점검/.test(notices[1].text));
    assert.deepEqual(notices.map(x => x.target), ['*', '*']);
    assert.equal(p.errors.length, 0, p.errors.join(' | '));
  } finally { softClose(p.w); }
});

/* ───────── 2. 비서실장 특이사항은 새로고침 없이 화면에 바로 보인다 ───────── */
test('감사②: 특이사항 등록 후 새로고침 없이 그 구역 카드에 바로 나타난다', async () => {
  const p = await loadPage(seedWork());
  try {
    const w = p.w;
    w.localStorage.setItem('jisu-chief-gemini-key', 'AIzaTESTKEY');
    const before = w.document.querySelector('.memo-box[data-memo-for="inbound"] .memo-text');
    assert.equal(before, null, '처음부터 특이사항이 보이면 안 된다');
    w.__geminiReply = reply('입고 구역 특이사항으로 남길까요?', [
      { type: 'add_memo', target: 'inbound', text: 'HH 하차 지연 — 11시 입고' }
    ]);
    await w.jisuChief.ask('HH 하차 지연을 입고 특이사항으로 남겨줘');
    await sleep(120);
    w.document.querySelector('[data-cb-apply]').click();
    await sleep(250);
    const saved = JSON.parse(w.localStorage.getItem(MEMOS) || '[]');
    assert.equal(saved.length, 1, '특이사항이 저장되지 않았다: ' + JSON.stringify(saved));
    assert.equal(saved[0].target, 'inbound');
    /* 새로고침(reload) 없이 바로 화면에 그려져야 한다 */
    const shown = w.document.querySelectorAll('.memo-box[data-memo-for="inbound"] .memo-text');
    assert.ok(shown.length >= 1, 'addMemo 후 화면이 갱신되지 않았다(새로고침 전까지 안 보임)');
    assert.ok(/HH 하차 지연/.test(shown[shown.length - 1].textContent), '카드에 글이 안 보인다: ' + shown[shown.length - 1].textContent);
    const badge = w.document.querySelector('.memo-count');
    assert.ok(badge && /\+1/.test(badge.textContent), '버튼 특이사항 배지가 갱신되지 않았다');
    assert.equal(p.errors.length, 0, p.errors.join(' | '));
  } finally { softClose(p.w); }
});

/* ───────── 3. 엑셀 사진 수집: 하드코딩 대신 CFG + 인증 토큰 ───────── */
test('감사③: 당일 사진은 JISU_FIREBASE_CONFIG.databaseURL 에서 읽고, 로그인 게이트가 켜지면 ?auth= 를 붙인다', async () => {
  const p = await loadPage(seedWork());
  try {
    const w = p.w;
    /* ① 게이트 꺼짐(지금 운영): 토큰 없이, 주소는 설정값 그대로 */
    w.jisuAuthInfo = () => Promise.resolve(null);
    await w.jisuDailyReport.collect(today);
    const offUrls = p.urls.filter(u => /photos\.json/.test(u));
    assert.ok(offUrls.length >= 1, '사진 주소를 부르지 않았다: ' + p.urls.filter(u => /firebase|firebasedatabase/.test(u)).join(' | '));
    assert.equal(offUrls[offUrls.length - 1], DEFAULT_DB + '/jisu/photos.json', '설정값 주소가 아니다: ' + offUrls[offUrls.length - 1]);

    /* ② 이관·인증 규칙 전환: 설정 주소를 바꾸면 그 주소로, 토큰이 있으면 ?auth= 로 */
    w.JISU_FIREBASE_CONFIG.databaseURL = 'https://jisu-migrate.test/db';
    w.jisuAuthInfo = () => Promise.resolve({ token: 'TOKEN-123', claims: {} });
    await w.jisuDailyReport.collect(today);
    const onUrls = p.urls.filter(u => /photos\.json/.test(u));
    assert.equal(onUrls[onUrls.length - 1], 'https://jisu-migrate.test/db/jisu/photos.json?auth=TOKEN-123',
      '인증 토큰·설정 주소가 붙지 않았다: ' + onUrls[onUrls.length - 1]);
    assert.equal(p.errors.length, 0, p.errors.join(' | '));
  } finally { softClose(p.w); }
});

/* ───────── 4. 실행 계획 카드별 개별 바인딩 ───────── */
test('감사④: 계획 카드가 두 장 쌓여도 각 카드의 [적용 확인]은 자기 계획만 실행한다', async () => {
  const p = await loadPage(seedWork());
  try {
    const w = p.w;
    w.localStorage.setItem('jisu-chief-gemini-key', 'AIzaTESTKEY');
    w.__geminiReply = reply('오전 HH 54 TON 을 완료 처리할까요?', [{ type: 'complete', id: 'w1' }]);
    await w.jisuChief.ask('오전 HH 완료 처리해줘');
    await sleep(120);
    w.__geminiReply = reply('오후 3동 20 TON 을 완료 처리할까요?', [{ type: 'complete', id: 'w2' }]);
    await w.jisuChief.ask('오후 3동도 완료 처리해줘');
    await sleep(120);
    const cards = [...w.document.querySelectorAll('[data-cb-plan]')];
    assert.equal(cards.length, 2, '계획 카드가 2장이 아니다: ' + cards.length);

    /* 첫 번째(예전) 카드의 적용 확인 → w1 만 완료 */
    cards[0].querySelector('[data-cb-apply]').click();
    await sleep(200);
    let all = JSON.parse(dayOf(w));
    assert.equal(all.find(x => x.id === 'w1').completed, true, '첫 카드가 자기 계획(w1)을 실행하지 않았다');
    assert.ok(!all.find(x => x.id === 'w2').completed, '첫 카드를 눌렀는데 다른 카드의 계획(w2)까지 실행됐다');

    /* 두 번째 카드 → w2 만 완료 */
    cards[1].querySelector('[data-cb-apply]').click();
    await sleep(200);
    all = JSON.parse(dayOf(w));
    assert.equal(all.find(x => x.id === 'w2').completed, true, '둘째 카드가 자기 계획(w2)을 실행하지 않았다');
    assert.equal(all.filter(x => x.id === 'w1').length, 1, '같은 항목이 복제됐다');
    assert.equal(p.errors.length, 0, p.errors.join(' | '));
  } finally { softClose(p.w); }
});

test('감사④-2: 말풍선을 닫았다 열어도 카드의 [적용 확인]·나중에 가 그대로 동작한다', async () => {
  const p = await loadPage(seedWork());
  try {
    const w = p.w;
    w.localStorage.setItem('jisu-chief-gemini-key', 'AIzaTESTKEY');
    w.__geminiReply = reply('완료 처리할까요?', [{ type: 'complete', id: 'w1' }]);
    await w.jisuChief.ask('오전 HH 완료 처리해줘');
    await sleep(120);
    w.jisuChief.open();
    await sleep(60);
    w.jisuChief.close();                       /* ✕ 로 닫으면 state.pending 이 비워진다 */
    await sleep(50);
    assert.equal(w.jisuChief.getPending(), null, '닫은 뒤 pending 이 남았다');
    w.jisuChief.open();
    await sleep(80);
    const card = w.document.querySelector('[data-cb-plan]');
    assert.ok(card, '카드가 사라졌다');
    card.querySelector('[data-cb-apply]').click();
    await sleep(200);
    assert.equal(JSON.parse(dayOf(w)).find(x => x.id === 'w1').completed, true, '닫았다 연 뒤 [적용 확인] 이 먹통이다');
    assert.equal(p.errors.length, 0, p.errors.join(' | '));
  } finally { softClose(p.w); }
});

/* ───────── 5. 비서실장 등록이 사이드바 작성 중 글·대기 사진을 건드리지 않는다 ───────── */
test('감사⑤: 비서실장이 작업·공지를 등록해도 사이드바 입력칸·대기 사진·대상 선택은 그대로다', async () => {
  const p = await loadPage(seedWork());
  try {
    const w = p.w, doc = w.document;
    const ta = doc.getElementById('cmdText'), sel = doc.getElementById('cmdTarget');
    const wrap = doc.getElementById('cmdImgWrap'), thumb = doc.getElementById('cmdImgThumb');
    const kindBtn = doc.querySelector('[data-cmd-kind="notice"]');
    const insBtn = doc.querySelector('[data-cmd-kind="instruction"]');
    assert.ok(ta && sel && wrap && thumb && kindBtn && insBtn, '사이드바 폼 요소를 찾지 못했다');
    /* 지수가 사이드바에 쓰던 중인 상태 */
    ta.value = '현장에서 쓰던 글 (지우면 안 됨)';
    sel.value = 'pitch';
    sel.dispatchEvent(new w.Event('change', { bubbles: true }));
    const targetBefore = sel.value;
    wrap.style.display = 'block';
    thumb.src = 'data:image/png;base64,AAAA';
    const imgBefore = thumb.src;
    const kindBefore = kindBtn.getAttribute('aria-pressed');

    w.localStorage.setItem('jisu-chief-gemini-key', 'AIzaTESTKEY');
    w.jisuSendNtfy = () => { };
    w.__geminiReply = reply('입고 구역 작업으로 등록할까요?', [
      { type: 'add_work', target: 'inbound', text: '오후 HH 30 TON' },
      { type: 'add_notice', target: '*', text: '안전모 착용' }
    ]);
    await w.jisuChief.ask('입고 작업과 공지를 등록해줘');
    await sleep(120);
    doc.querySelector('[data-cb-apply]').click();
    await sleep(250);

    /* 등록은 됐다 */
    const all = JSON.parse(dayOf(w));
    const work = all.find(x => x.target === 'inbound' && /HH 30 TON/.test(x.text));
    const notice = all.find(x => x.kind === 'notice' && /안전모/.test(x.text));
    assert.ok(work, '입고 작업이 등록되지 않았다: ' + JSON.stringify(all));
    assert.ok(notice, '공지가 등록되지 않았다');
    assert.equal(notice.target, '*');

    /* 사이드바는 손대지 않았다 */
    assert.equal(ta.value, '현장에서 쓰던 글 (지우면 안 됨)', '사이드바에 쓰던 글이 덮어써졌다');
    assert.equal(sel.value, targetBefore, '사이드바 대상 선택이 바뀌었다');
    assert.equal(thumb.src, imgBefore, '첨부 대기 사진이 지워졌다');
    assert.equal(wrap.style.display, 'block', '첨부 대기 사진 칸이 닫혔다');
    assert.equal(kindBtn.getAttribute('aria-pressed'), kindBefore, '공지/작업 종류 버튼이 바뀌었다');
    assert.ok(!all.some(x => /지우면 안 됨/.test(x.text)), '사이드바에 쓰던 글이 작업으로 등록됐다');
    assert.equal(p.errors.length, 0, p.errors.join(' | '));
  } finally { softClose(p.w); }
});

/* ───────── 6. 400·401·403 은 재시도하지 않고 바로 실패 ───────── */
/* 2026-12-01: 비서실장 음성이 Gemini TTS(generateContent · responseModalities AUDIO)를 쓰면서 같은 호스트로 나가므로,
   '대화 모델 재요청' 규칙은 TTS 호출을 빼고 센다(TTS 도 키 오류면 1회만 부른다). */
const chatCalls = calls => calls.filter(x => !/"responseModalities"/.test(x.body));
const ttsCalls = calls => calls.filter(x => /"responseModalities"/.test(x.body));

test('감사⑥: 403(키 오류)이면 다음 모델로 다시 부르지 않고 한 번에 끝낸다', async () => {
  const p = await loadPage({});
  try {
    const w = p.w;
    w.localStorage.setItem('jisu-chief-gemini-key', 'AIzaBAD');
    w.__geminiStatus = 403;
    await w.jisuChief.ask('오늘 남은 작업 요약');
    await sleep(200);
    assert.equal(chatCalls(p.gemini).length, 1, '403 뒤에 다른 모델로 재요청했다: ' + p.gemini.map(x => x.url).join(' | '));
    assert.ok(ttsCalls(p.gemini).length <= 1, '음성(Gemini TTS)도 키 오류에 여러 모델을 불렀다: ' + ttsCalls(p.gemini).length);
    const txt = w.document.getElementById('cbMsgs').textContent;
    assert.ok(/API 키/.test(txt), '키 오류 안내가 없다: ' + txt);
    assert.equal(p.errors.length, 0, p.errors.join(' | '));
  } finally { softClose(p.w); }
});

test('감사⑥-2: 500(서버 오류)은 기존처럼 다음 모델로 넘어가 답한다', async () => {
  const p = await loadPage({});
  try {
    const w = p.w;
    w.localStorage.setItem('jisu-chief-gemini-key', 'AIzaTESTKEY');
    w.__geminiStatus = 500;
    w.__geminiReply = reply('두 번째 모델이 답했습니다.');
    /* 첫 요청만 500 — 두 번째부터는 정상 */
    const orig = w.fetch;
    let n = 0;
    w.fetch = (url, opts) => { const m = /generativelanguage/.test(String(url)); if (m && n++ === 0) return orig(url, opts); w.__geminiStatus = 0; return orig(url, opts); };
    await w.jisuChief.ask('오늘 남은 작업 요약');
    await sleep(200);
    assert.equal(chatCalls(p.gemini).length, 2, '500 에서 폴백하지 않았다: ' + chatCalls(p.gemini).length);
    assert.ok(/두 번째 모델이 답했습니다/.test(w.document.getElementById('cbMsgs').textContent), '두 번째 모델 답이 화면에 없다');
    assert.equal(p.errors.length, 0, p.errors.join(' | '));
  } finally { softClose(p.w); }
});

test('감사⑥-3: 이미지 읽기(jisuGeminiReadImage)도 401 이면 한 번만 부르고 끝낸다', async () => {
  const p = await loadPage({});
  try {
    const w = p.w;
    w.__geminiStatus = 401;
    let err = null;
    try { await w.jisuGeminiReadImage('AIzaBAD', 'data:image/png;base64,iVBORw0KGgo='); } catch (e) { err = e; }
    await sleep(80);
    assert.ok(err, '401 인데 실패하지 않았다');
    assert.equal(chatCalls(p.gemini).length, 1, '401 뒤에 다른 모델로 재요청했다: ' + chatCalls(p.gemini).length);
    assert.equal(p.errors.length, 0, p.errors.join(' | '));
  } finally { softClose(p.w); }
});

/* ───────── 7. GitHub Actions 푸시 시크릿 ───────── */
test('감사⑦: jisu-schedule.yml 이 JISU_PUSH_AUTH_TOKEN 시크릿을 env 로 넘긴다', (t) => {
  const yml = fs.readFileSync(path.join(ROOT, '.github', 'workflows', 'jisu-schedule.yml'), 'utf8');
  const py = fs.readFileSync(path.join(ROOT, '.github', 'scripts', 'jisu_apply_schedule.py'), 'utf8');
  assert.ok(/JISU_PUSH_AUTH_TOKEN/.test(py), '스크립트가 쓰는 환경변수 이름과 다르다');
  /* 워크플로 파일은 GitHub App 에 workflow 권한이 없으면 올릴 수 없다(GitHub 가 커밋 자체를 거절).
     그때는 이 항목만 '대기'로 남기고 나머지 검사는 그대로 돈다 — 권한을 받아 한 줄을 넣는 순간 아래 검사가 켜진다. */
  if (!/JISU_PUSH_AUTH_TOKEN/.test(yml)) {
    t.skip('워크플로 env 한 줄은 GitHub workflow 권한 대기 — work/jisu-push-auth-token-workflow.patch 또는 수동 3줄 추가 후 이 검사가 켜진다');
    return;
  }
  assert.ok(/env:\s*\n(?:.*\n)*?\s*JISU_PUSH_AUTH_TOKEN:\s*\$\{\{\s*secrets\.JISU_PUSH_AUTH_TOKEN\s*\}\}/.test(yml),
    'JISU_PUSH_AUTH_TOKEN 시크릿이 env 에 없다:\n' + yml);
  assert.ok(/FIREBASE_SERVICE_ACCOUNT_JSON/.test(yml), '기존 서비스 계정 설정이 사라졌다');
});

/* ───────── 8. api/approve.js — 계정 조회 장애는 502 로 막는다 ───────── */
test('감사⑧: 관리자 계정 상태 조회가 실패하면 502 로 막는다(fail-open 금지)', async () => {
  const crypto = require('crypto');
  const pair = crypto.generateKeyPairSync('rsa', {
    modulusLength: 2048,
    publicKeyEncoding: { type: 'spki', format: 'pem' }, privateKeyEncoding: { type: 'pkcs8', format: 'pem' } });
  const KID = 'audit-kid', PROJECT = 'posco-m-jisu';
  process.env.FIREBASE_PROJECT_ID = PROJECT;
  process.env.ENROLL_SECRET = 'audit-secret';
  process.env.FIREBASE_SERVICE_ACCOUNT_JSON = JSON.stringify({ client_email: 'svc@x.iam', private_key: pair.privateKey });
  const lib = require('../lib/jisu-auth');
  const approveMod = require('../api/approve');
  lib.resetCache();
  const b64 = o => Buffer.from(JSON.stringify(o)).toString('base64url');
  const nowS = Math.floor(Date.now() / 1000);
  const h = b64({ alg: 'RS256', kid: KID, typ: 'JWT' });
  const pl = b64({ aud: PROJECT, iss: 'https://securetoken.google.com/' + PROJECT, sub: 'admin-uid', user_id: 'admin-uid',
    email: 'admin@jisu.local', role: 'admin', iat: nowS, exp: nowS + 3600 });
  const sig = crypto.createSign('RSA-SHA256').update(h + '.' + pl).sign(pair.privateKey).toString('base64url');
  const token = h + '.' + pl + '.' + sig;
  const res = () => ({ statusCode: 200, body: null, status(c) { this.statusCode = c; return this; }, json(o) { this.body = o; return this; }, setHeader() { }, end() { return this; } });
  const prevFetch = globalThis.fetch;
  globalThis.fetch = async (url) => {
    const u = String(url);
    if (u.includes('securetoken@system')) {
      return new Response(JSON.stringify({ [KID]: pair.publicKey }), { status: 200, headers: { 'content-type': 'application/json', 'cache-control': 'max-age=3600' } });
    }
    if (u === 'https://oauth2.googleapis.com/token') return new Response(JSON.stringify({ access_token: 'svc', expires_in: 3600 }), { status: 200 });
    if (u.endsWith('/accounts:lookup')) return new Response('boom', { status: 500 });   /* 계정 상태를 못 읽는 상황 */
    return new Response('not mocked', { status: 599 });
  };
  try {
    const r = res();
    await approveMod({ method: 'POST', body: { action: 'list' }, headers: { authorization: 'Bearer ' + token } }, r);
    assert.equal(r.statusCode, 502, '조회 장애인데 502 가 아니다: ' + r.statusCode + ' ' + JSON.stringify(r.body));
    assert.ok(r.body && !r.body.ok, '실패인데 ok 로 응답했다');
  } finally {
    globalThis.fetch = prevFetch;
  }
});

/* ───────── 9. 수뽕 님 추가 지시: 모델명·무료 횟수 노출 문구 제거 ───────── */
test('감사⑨(추가 지시): 화면 문구에 Flash-Lite 모델명·하루 500회 무료 횟수가 남아 있지 않다', () => {
  assert.ok(!/Flash-Lite/.test(html), '화면 문구에 Flash-Lite 모델명이 아직 남아 있다');
  assert.ok(!/하루\s*500회/.test(html), '무료 횟수(하루 500회) 문구가 남아 있다');
  assert.ok(/달력 일괄등록 Gemini AI 연동 안내/.test(html), '일괄등록 도움말 제목이 사라졌다');
  assert.ok(/<b>Gemini API<\/b>가 지시서 표에서/.test(html), '도움말이 Gemini API 안내로 정돈되지 않았다');
  assert.ok(!/무료 Flash-Lite 키/.test(html), '"무료 Flash-Lite 키" 안내가 남아 있다');
  /* 모델 ID(실제 API 이름)는 동작에 필요해 남는다 — 화면에 보이는 문구에서만 지운다 */
  const idLines = html.split('\n').filter(l => /flash-lite/i.test(l));
  /* 2026-12-08 빌드 2055 병합 — 비서실장 모델 풀이 FAST/SMART/PRO 로 나뉘어 모델 ID 줄이 4개가 됐다
     (사진 일괄등록 · 비서실장 FAST · 비서실장 PRO · 음성 TTS). 화면 문구가 아니라 동작용 상수다.
     2026-12-11 구역 자율토론 V3 — 같은 순서의 `MODELS_FAST` 사본을 따로 둔다(비서실장 모듈이 닫힌 스코프라 재사용 불가). */
  /* 2026-12-13 초지능 — 무료한도 회피 모델 풀(EXTRA_FREE_MODELS)과 일괄처리 flash 풀이 더해져 7줄이 됐다 */
  assert.equal(idLines.length, 7, '모델 ID 줄이 7개(사진 추출·비서실장 FAST·PRO·TTS·자율토론 FAST·EXTRA_FREE_MODELS·일괄처리 풀)가 아니다: ' + idLines.join(' | '));
  idLines.forEach(l => assert.ok((/(?:models|MODELS_(?:FAST|SMART|PRO|ALL))\s*=\s*\[/i.test(l) && !/>/.test(l)) || /^\s*'gemini-[\w.-]*flash-lite[\w.-]*',?/.test(l),
    '모델 ID 외의 자리에 flash-lite 가 남아 있다: ' + l.trim().slice(0, 120)));
});
