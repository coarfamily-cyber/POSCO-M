// 실행: node --test tests/mail-guide-chief-20261208.test.js
//        (개별 실행: node tests/mail-guide-chief-20261208.test.js JISU/index.html)
// 2026-12-08 수뽕 님 지시 [#41837] "그것까지 !에 가이드 해놔 다하고 메일연동했다고 말하면 끝나잖아?"
//   A. 상단 `!` → 📧 메일 자동 연동: "말만 해서는 구글 보안상 연결되지 않는다" 한 줄 + 4단계("메일 연동했어" 보고로 마무리)
//      · 기존 1~3단계·[📋 연동 스크립트 복사]·JISU/gmail-bridge.txt 는 그대로
//   B. 지수 비서실장: "메일 연동했어"(완료 보고) → 5분 자동 분배·등록·알림 안내로 마무리 (DB·푸시 무접촉)
//      "메일 연동 어떻게 해"(방법 질문) → `!` 1~3단계 설정 + "메일 연동했어" 보고 안내
//      Gemini 키가 없어도 바로 답하고, 키가 있어도 같은 안내(요청을 보내지 않는다)
//   C. 회귀: 실제 소모품 입고내역·운송 메일 본문은 연동 안내로 오인하지 않고 기존 일괄처리로 간다
// 가짜 Firebase + 가짜 IndexedDB + 가짜 fetch — 운영 DB·Gemini·Web Push·ntfy 로 나가지 않는다.
const fs = require('fs');
const path = require('path');
const assert = require('assert/strict');
const { test } = require('node:test');
const { JSDOM, VirtualConsole } = require('jsdom');
require('./integration/late-noise');
const { makeFakeFirebase } = require('./integration/fakefb');
const fidb = require('fake-indexeddb');

const ROOT = path.join(__dirname, '..');
const FILE = process.argv[2] && !process.argv[2].endsWith('.test.js') ? process.argv[2] : path.join(ROOT, 'JISU', 'index.html');
const html = fs.readFileSync(FILE, 'utf8');
const sw = fs.readFileSync(path.join(ROOT, 'JISU', 'sw.js'), 'utf8');
const bridgeTxt = fs.readFileSync(path.join(ROOT, 'JISU', 'gmail-bridge.txt'), 'utf8');
const guideMd = fs.readFileSync(path.join(ROOT, 'JISU', 'mail-guide.md'), 'utf8');
const sleep = ms => new Promise(r => setTimeout(r, ms));
const BUILD = (html.match(/<meta name="jisu-build" content="(\d{12})">/) || [])[1];

const opened = [];
function softClose(w) {
  try { w.__jisuClosed = true; } catch (_) { }
  try { (w.__jisuTimers || new Set()).forEach(id => { try { w.clearTimeout(id); w.clearInterval(id); } catch (_) { } }); } catch (_) { }
  try { (w.__jisuTimers || new Set()).clear(); } catch (_) { }
}
if (typeof test.after === 'function') test.after(async () => {
  opened.forEach(softClose); await sleep(150);
  opened.forEach(w => { try { w.close(); } catch (_) { } }); await sleep(200);
});

async function load(opt) {
  opt = opt || {};
  const errors = [], urls = [], bodies = [];
  const vc = new VirtualConsole();
  const envOnly = m => /Not implemented: (HTMLCanvasElement\.prototype\.getContext|window\.scrollTo)/.test(m);
  vc.on('jsdomError', e => { const m = String(e.message || e); if (!envOnly(m)) errors.push('jsdom: ' + m.slice(0, 200)); });
  vc.on('error', (...a) => { const m = a.map(String).join(' '); if (!envOnly(m)) errors.push('error: ' + m.slice(0, 200)); });
  const fake = makeFakeFirebase();
  const dom = new JSDOM(html, {
    url: 'https://jisu.test/POSCO-M/JISU/index.html',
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
      w.fetch = (url, opts) => {
        const u = String(url); urls.push(u); bodies.push(String((opts && opts.body) || ''));
        if (u.indexOf('generativelanguage') >= 0) return Promise.resolve({ ok: false, status: 400, json: () => Promise.resolve({ error: { message: 'API key not valid' } }) });
        return Promise.resolve({ ok: true, status: 200, json: () => Promise.resolve({}), text: () => Promise.resolve('') });
      };
      w.XMLHttpRequest = class { open() { } send() { } setRequestHeader() { } addEventListener() { } };
      w.JISU_SCHEDULE_APPLY_TIME = { hour: 23, minute: 59 };
      w.__jisuClosed = false; w.__jisuTimers = new Set();
      const _st = w.setTimeout.bind(w), _si = w.setInterval.bind(w);
      w.setTimeout = (fn, ms, ...a) => { const id = _st(() => { w.__jisuTimers.delete(id); if (!w.__jisuClosed) fn(...a); }, ms); w.__jisuTimers.add(id); return id; };
      w.setInterval = (fn, ms, ...a) => { const id = _si(() => { if (!w.__jisuClosed) fn(...a); }, ms); w.__jisuTimers.add(id); return id; };
      w.localStorage.setItem('jisu-admin-session-v1', JSON.stringify({ role: 'dev', id: '7777', sid: 'test-dev', device: 'desktop', at: Date.now() }));
      Object.entries(opt.seed || {}).forEach(([k, v]) => w.localStorage.setItem(k, v));
      if (opt.key) w.localStorage.setItem('jisu-chief-gemini-key', 'AIzaTESTKEY');
    }
  });
  opened.push(dom.window);
  await sleep(opt.wait || 1800);
  const sent = [];
  dom.window.jisuSendNtfy = rec => { sent.push(rec); };   /* 실제 알림 금지 — 호출 기록만 */
  return { w: dom.window, errors, urls, bodies, sent };
}

const lastAi = w => {
  const list = w.document.querySelectorAll('#cbMsgs .cb-bub');
  return list.length ? String(list[list.length - 1].textContent || '') : '';
};
const allText = w => String((w.document.getElementById('cbMsgs') || {}).textContent || '');
const norm = s => String(s).replace(/\s+/g, ' ');

/* ───────── A. 상단 `!` 팝업 — 말만 해서는 안 된다 + 4단계 ───────── */
test('A-1 `!` 팝업: 말만 해서는 지메일이 연결되지 않는다는 안내가 한 줄로 있다', async () => {
  const p = await load();
  try {
    const w = p.w;
    const warn = w.document.getElementById('jisuSysInfoMailWarn');
    assert.ok(warn, '안내 줄(#jisuSysInfoMailWarn)이 없다');
    const t = norm(warn.textContent);
    assert.match(t, /말만\s*해서는/, '말만 해서는 안 된다는 문구가 없다: ' + t);
    assert.match(t, /구글\s*보안/, '구글 보안 사유가 없다: ' + t);
    assert.match(t, /지메일/, '지메일 언급이 없다: ' + t);
    assert.match(t, /1~3단계|1~3 단계/, '직접 설정할 1~3단계 안내가 없다: ' + t);
    assert.deepEqual(p.errors, []);
  } finally { softClose(p.w); }
});

test('A-2 `!` 팝업: 1~3단계 아래 4단계 = "메일 연동했어" 보고로 마무리 + 5분 자동 분배·등록·알림', async () => {
  const p = await load();
  try {
    const w = p.w;
    const mail = w.document.getElementById('jisuSysInfoMail');
    assert.ok(mail, '메일 자동 연동 블록이 없다');
    const step4 = w.document.getElementById('jisuSysInfoMailStep4');
    assert.ok(step4, '4단계(#jisuSysInfoMailStep4)가 없다');
    const t = norm(step4.textContent);
    assert.match(t, /4단계/, '4단계 표기가 없다: ' + t);
    assert.match(t, /메일 연동했어/, '「메일 연동했어」 보고 문구가 없다: ' + t);
    assert.match(t, /연동 확인/, '연동 확인 안내가 없다: ' + t);
    assert.match(t, /5분마다/, '5분마다 자동 처리 안내가 없다: ' + t);
    assert.match(t, /분배/, '분배 안내가 없다: ' + t);
    /* 순서: 1 → 2 → 3 → 4단계 (안내 줄의 "1~3단계" 표기 대신 단계 항목으로 본다) */
    const body = norm(mail.textContent);
    const at = s => body.indexOf(s);
    assert.ok(at('• 1단계') >= 0 && at('• 2단계') > at('• 1단계') && at('• 3단계') > at('• 2단계') && at('• 4단계') > at('• 3단계'),
      '단계 순서가 1→2→3→4 가 아니다: ' + body.slice(0, 400));
    assert.deepEqual(p.errors, []);
  } finally { softClose(p.w); }
});

test('A-3 `!` 팝업: 기존 [📋 연동 스크립트 복사] 버튼과 gmail-bridge.txt 연동은 그대로다', async () => {
  const p = await load();
  try {
    const w = p.w;
    const btn = w.document.getElementById('jisuSysInfoCopyBridge');
    assert.ok(btn, '연동 스크립트 복사 버튼이 사라졌다');
    assert.match(norm(btn.textContent), /연동 스크립트 복사/);
    assert.ok(html.includes("'./gmail-bridge.txt?v='") || html.includes("'./gmail-bridge.txt"), 'gmail-bridge.txt 연결이 사라졌다');
    assert.match(bridgeTxt, /installTrigger5Min/, 'gmail-bridge.txt 에 installTrigger5Min 이 없다');
    assert.ok(bridgeTxt.length > 10000, 'gmail-bridge.txt 가 비정상적으로 짧다: ' + bridgeTxt.length);
    /* 스크립트 사본은 팝업 안내문과 같은 파일을 쓴다 */
    assert.ok(html.includes('jisuSysInfoMail') && html.includes('jisuSysInfoCopyBridge'), '팝업 마크업이 깨졌다');
    assert.deepEqual(p.errors, []);
  } finally { softClose(p.w); }
});

test('A-4 `!` 팝업: [📖 연동 가이드] 링크가 JISU/mail-guide.md 를 가리키고 가이드에 비밀값 단계가 있다', async () => {
  const p = await load();
  try {
    const w = p.w;
    const link = w.document.getElementById('jisuSysInfoGuideLink');
    assert.ok(link, '연동 가이드 링크(#jisuSysInfoGuideLink)가 없다');
    assert.match(link.getAttribute('href') || '', /JISU\/mail-guide\.md$/, '가이드 링크 주소가 다르다: ' + link.getAttribute('href'));
    assert.match(norm(link.textContent), /연동 가이드/);
    /* 가이드 본문: 포워딩·필터·비밀값 양쪽·재배포·트리거·테스트 순서가 모두 있다 */
    ['포워딩', 'POSCO-M-자동등록', 'PUSH_TOKEN', 'JISU_PUSH_AUTH_TOKEN', '재배포', 'installTrigger5Min', 'checkMail5Min'].forEach(k => {
      assert.ok(guideMd.includes(k), '가이드에 ' + k + ' 안내가 없다');
    });
    /* 팝업 2단계 키워드에 출하·피치·포장이 들어 있다 */
    const mail = w.document.getElementById('jisuSysInfoMail');
    assert.match(norm(mail.textContent), /출하 OR 피치 OR 포장/, '팝업 키워드에 출하·피치·포장이 없다');
    assert.deepEqual(p.errors, []);
  } finally { softClose(p.w); }
});

/* ───────── B. 지수 비서실장 — 완료 보고 / 방법 질문 ───────── */
test('B-1 비서실장(키 없음): "메일 연동했어" → 5분 자동 분배·등록·알림 안내로 마무리하고 아무것도 등록하지 않는다', async () => {
  const p = await load();
  try {
    const w = p.w;
    assert.ok(!w.localStorage.getItem('jisu-chief-gemini-key'), '키가 없어야 하는 시험이다');
    const before = (w.localStorage.getItem('jisu-commands-v1') || '');
    await w.jisuChief.ask('메일 연동했어');
    await sleep(200);
    const t = norm(lastAi(w));
    assert.match(t, /지수 비서실장입니다/, '비서실장 말투로 시작하지 않는다: ' + t);
    assert.match(t, /연동/, '연동 안내가 없다: ' + t);
    assert.match(t, /5분마다/, '5분마다 안내가 없다: ' + t);
    assert.match(t, /POSCO-M-자동등록/, 'POSCO-M-자동등록 라벨 안내가 없다: ' + t);
    assert.match(t, /테스트 메일/, '테스트 메일 권유가 없다: ' + t);
    assert.match(t, /입고|출고|운송/, '테스트 메일 제목 예시가 없다: ' + t);
    assert.equal(w.jisuChief.getPending(), null, '완료 보고에 실행 계획이 생겼다');
    assert.equal(w.document.querySelector('#cbMsgs [data-cb-apply]'), null, '[적용 확인] 카드가 생겼다');
    assert.equal((w.localStorage.getItem('jisu-commands-v1') || ''), before, '금일작업 저장소가 바뀌었다');
    assert.equal(p.sent.length, 0, '알림이 나갔다');
    assert.deepEqual(p.errors, []);
  } finally { softClose(p.w); }
});

test('B-2 비서실장(키 있음): "지메일 연동 어떻게 해" → 말만으로는 안 되고 `!` 1~3단계 뒤 "메일 연동했어" 보고로 안내한다(요청 미발생)', async () => {
  const p = await load({ key: true });
  try {
    const w = p.w;
    /* 말풍선이 붙으면 음성(TTS) 요청은 나갈 수 있다 — 여기서 보는 것은 대화 요청(systemInstruction)이다 */
    const gem = () => p.bodies.filter(b => b.indexOf('systemInstruction') >= 0).length;
    const before = gem();
    await w.jisuChief.ask('지메일 연동 어떻게 해?');
    await sleep(250);
    const t = norm(lastAi(w));
    assert.match(t, /말만\s*해서는/, '말만 해서는 안 된다는 안내가 없다: ' + t);
    assert.match(t, /구글\s*보안/, '구글 보안 사유가 없다: ' + t);
    assert.match(t, /!\s*버튼|'!'\s*버튼|!\s*>|! 버튼/, '`!` 버튼 안내가 없다: ' + t);
    assert.match(t, /1~3단계|1~3 단계/, '1~3단계 안내가 없다: ' + t);
    assert.match(t, /메일 연동했어/, '"메일 연동했어" 보고 안내가 없다: ' + t);
    assert.equal(gem(), before, '방법 질문에 Gemini 요청이 나갔다(로컬 안내여야 한다)');
    assert.equal(w.jisuChief.getPending(), null, '방법 질문에 실행 계획이 생겼다');
    assert.deepEqual(p.errors, []);
  } finally { softClose(p.w); }
});

test('B-3 변형 표현: 완료 보고 4종 / 방법 질문 4종을 모두 알아듣는다', async () => {
  const p = await load();
  try {
    const w = p.w;
    const doneCases = ['메일 연동했어', '지메일 연동 완료', '메일 연동 다했어', '연동했어'];
    for (const q of doneCases) {
      await w.jisuChief.ask(q);
      await sleep(80);
      const t = norm(lastAi(w));
      assert.match(t, /5분마다/, '"' + q + '" 가 완료 보고로 처리되지 않았다: ' + t);
    }
    const howCases = ['메일 연동 어디서 해', '메일 연동 방법', '지메일 연동해줘', '비서실장한테 말하면 연동'];
    for (const q of howCases) {
      await w.jisuChief.ask(q);
      await sleep(80);
      const t = norm(lastAi(w));
      assert.match(t, /말만\s*해서는/, '"' + q + '" 가 방법 안내로 처리되지 않았다: ' + t);
      assert.match(t, /1~3단계|1~3 단계/, '"' + q + '" 안내에 1~3단계가 없다: ' + t);
    }
    /* "메일 연동했어?" (물음) 은 확인 질문으로 보고 방법 안내를 준다 */
    await w.jisuChief.ask('메일 연동했어?');
    await sleep(80);
    assert.match(norm(lastAi(w)), /말만\s*해서는/, '물음 형태가 방법 안내로 가지 않았다');
    assert.deepEqual(p.errors, []);
  } finally { softClose(p.w); }
});

/* ───────── C. 회귀 — 실제 메일·일괄등록 자료는 오인하지 않는다 ───────── */
test('C-1 "금일 소모품 입고내역" 일괄등록은 연동 안내가 아니라 기존 [적용 확인] 카드로 간다', async () => {
  const p = await load();
  try {
    const w = p.w;
    await w.jisuChief.ask('금일 소모품 입고내역\n사각박스 슬리브 960\n캡 640입니다.');
    await sleep(400);
    const t = norm(allText(w));
    assert.doesNotMatch(t, /말만\s*해서는/, '일괄등록 자료가 메일 연동 질문으로 오인됐다: ' + t.slice(-300));
    assert.ok(w.document.querySelector('#cbMsgs [data-cb-apply]'), '[적용 확인] 카드가 없다: ' + t.slice(-300));
    const pend = w.jisuChief.getPending();
    assert.ok(Array.isArray(pend) && pend.length === 1 && pend[0].type === 'batch_schedule', '일괄등록 계획이 아니다: ' + JSON.stringify(pend));
    assert.match(JSON.stringify(pend), /사각박스 슬리브 960/, '품목이 계획에 없다: ' + JSON.stringify(pend));
    assert.deepEqual(p.errors, []);
  } finally { softClose(p.w); }
});

test('C-2 운송 요청 메일 본문(날짜·주소·수량)은 연동 안내로 오인하지 않는다', async () => {
  const p = await load();
  try {
    const w = p.w;
    const body = '1. 세종음극재2공장 → 포항인조음극재\n○ 출발\n- 일시: 12월9일(수) 08시 * 12시 도착 필요\n- 물품: 음극재\n- 수량: 20 TON';
    await w.jisuChief.ask(body);
    await sleep(400);
    const t = norm(allText(w));
    assert.doesNotMatch(t, /말만\s*해서는/, '운송 메일 본문이 연동 질문으로 오인됐다: ' + t.slice(-300));
    assert.ok(w.document.querySelector('#cbMsgs [data-cb-apply]'), '운송 메일이 [적용 확인] 카드로 가지 않았다: ' + t.slice(-300));
    assert.deepEqual(p.errors, []);
  } finally { softClose(p.w); }
});

test('C-3 짧은 무관한 말("오늘 남은 작업 요약")은 그대로 기존 집계 답변이다', async () => {
  const p = await load();
  try {
    const w = p.w;
    await w.jisuChief.ask('오늘 남은 작업 요약');
    await sleep(250);
    const t = norm(lastAi(w));
    assert.doesNotMatch(t, /말만\s*해서는|5분마다/, '무관한 질문이 메일 연동 안내로 갔다: ' + t);
    assert.match(t, /금일작업|지수 비서실장입니다/, '기존 집계 답변이 아니다: ' + t);
    assert.deepEqual(p.errors, []);
  } finally { softClose(p.w); }
});

/* ───────── 빌드 표기 ───────── */
test('빌드 — jisu-build · sw.js 머리말 · 보조 스크립트·지도 캐시 버스팅이 이번 빌드로 맞춰져 있다', () => {
  const build = (html.match(/<meta name="jisu-build" content="(\d{12})">/) || [])[1];
  assert.equal(build, BUILD, 'jisu-build 가 이번 빌드가 아니다: ' + build);
  assert.match(sw, new RegExp('^/\\* jisu-sw ' + BUILD), 'sw.js 머리말 버전이 이번 빌드가 아니다');
  assert.ok(html.includes('qr-gen.js?v=' + build), 'qr-gen.js 캐시 버스팅이 빌드와 다르다');
  /* 2026-12-18: login-gate.js 만 별도 꼬리표(?v=202612181220)로 올렸다 — 페이지 빌드 꼬리표·다른 에셋은 그대로 */
  var _lgv = (html.match(/login-gate\.js\?v=(\d{12})/) || [])[1];
  assert.ok(_lgv && _lgv >= build, 'login-gate.js 캐시 버스팅이 빌드보다 뒤처졌다: ' + _lgv);
  assert.ok(html.includes('src="./assets/plant-map-hextech.webp?v=' + build + '"'), '지도 1안(기본) 캐시 버스팅이 빌드와 다르다');
  assert.ok(html.includes('plant-map-rain.webp?v=' + build), '비 지도 캐시 버스팅이 빌드와 다르다');
  assert.ok(html.includes('plant-map-snow.webp?v=' + build), '눈 지도 캐시 버스팅이 빌드와 다르다');
});
