// 실행: node tests/bugfix-8-20261216.test.js
// 2026-12-16 수뽕 님 선택 — 첫 번째 버그 리포트(`Jisu Bug Fix Report`) 중 auth.js(2·3번)를 뺀
//   **안전한 8건(1·4·5·6·7·8·9·10번)** 만 수정·검증한 배포(빌드 202612161040)의 확인.
//   ① 1번  CSS  — `@media (hover: hover)` 닫는 중괄호 누락 → 모바일에서 :active·:focus-visible·
//                 자세히보기 창(#detailModal #modalCmds) 알약 규칙이 통째로 무시되던 것
//   ② 4번  Gemini — 생각(thought) 파트 제외 · 코드펜스 정규식 통일(/```json|JSON|언어태그 없음) ·
//                 fetch 예외 시 타이머(finally clearTimeout) · 404 mark404 · 성공 markSuccess
//   ③ 5번  tapEq/tapAisleSub — localStorage QuotaExceededError 에도 save(d)·draw() 가 멈추지 않는다
//   ④ 6번  window.jisuChief 중복 키(close/open) 제거
//   ⑤ 7번  auth.js 캐시 버스팅(?v=) + 빌드 꼬리표 18파일
//   ⑥ 8-1  login-gate.js paintBadge 중복 var s 제거(배지 계산은 그대로)
//   ⑦ 8-2  sw.js notificationclick waitUntil 단일화(URL 가드·탭 포커스 규칙 그대로)
//   ⑧ 10번 window.open('_blank','noopener,noreferrer')
//   ⑨ 불변 — auth.js·signup.html·admin.html·warehouse-3d.html·database.rules.json 무수정,
//            2버튼·라임 구름·이월 핑크·라임·라이브 주소 그대로, 운영 DB 쓰기/실제 푸시 0
// jsdom + 가짜 Firebase + fetch 스텁 + vm(서비스워커). 운영 DB·Gemini·Web Push·ntfy 로 나가지 않는다.
const fs = require('fs');
const path = require('path');
const vm = require('vm');
const assert = require('assert/strict');
const { test } = require('node:test');
const { JSDOM, VirtualConsole, ResourceLoader } = require('jsdom');
const quietWindow = require('./integration/quiet-window');
const { makeFakeFirebase } = require('./integration/fakefb');
const fidb = require('fake-indexeddb');

const ROOT = path.join(__dirname, '..');
const JISU = path.join(ROOT, 'JISU');
const html = fs.readFileSync(path.join(JISU, 'index.html'), 'utf8');
const sw = fs.readFileSync(path.join(JISU, 'sw.js'), 'utf8');
const gate = fs.readFileSync(path.join(JISU, 'login-gate.js'), 'utf8');
const BUILD = (html.match(/<meta name="jisu-build" content="(\d{12})">/) || [])[1];
const OLD_BUILD = '202612160835';
const sleep = ms => new Promise(r => setTimeout(r, ms));
const plain = v => JSON.parse(JSON.stringify(v));
const KST = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Seoul', year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date());

/* ─────────────── ① 1번 CSS — 미디어 블록이 제대로 닫혔는가 ─────────────── */
test('① 1번 CSS — @media (hover:hover) 는 :hover 만 감싸고, :active·:focus-visible·자세히보기 알약 규칙은 최상위다', () => {
  assert.ok(BUILD, 'jisu-build 를 찾지 못했다');
  const doc = new JSDOM(html).window.document;
  const top = [...doc.styleSheets].flatMap(s => { try { return [...s.cssRules]; } catch (_) { return []; } });
  const media = top.filter(r => r.type === 4 && /hover:\s*hover/.test(r.conditionText || r.media.mediaText || ''));
  assert.ok(media.length > 0, '@media (hover: hover) 블록이 사라졌다(호버 스타일 유지 필요)');
  const mediaText = media.map(r => r.cssText).join('\n');
  assert.ok(/\.cmd-work-pill:hover/.test(mediaText), '미디어 블록 안에 알약 :hover 규칙이 없다');
  assert.equal(/:active/.test(mediaText), false, ':active 규칙이 아직 @media(hover) 안에 갇혀 있다(모바일에서 무시됨)');
  assert.equal(/:focus-visible/.test(mediaText), false, ':focus-visible 규칙이 아직 @media(hover) 안에 갇혀 있다');
  assert.equal(/cmd-work-pill[^{:]*\{[^}]*border-radius: 999px/.test(mediaText), false, '자세히보기 창 알약 본체(22px 유리) 규칙이 @media(hover) 안에 갇혀 있다');
  /* 알약 :hover 규칙 6개는 전부 :hover 로 끝난다(다른 상태 선택자가 섞여 들어가지 않았다) */
  const pillHover = mediaText.split('\n').filter(l => /\.cmd-work-pill/.test(l) && /,?\s*$/.test(l) && /\{/.test(l) === false);
  pillHover.forEach(l => assert.match(l.trim(), /:hover(,$| \{)/, '알약 규칙에 :hover 가 아닌 선택자가 섞였다: ' + l.trim()));
  /* 최상위 규칙으로 살아 있다 */
  const flat = top.filter(r => r.type === 1).map(r => r.selectorText).join('\n');
  assert.match(flat, /#detailModal #modalCmds [^{]*\.cmd-work-pill:active/, '자세히보기 :active 규칙이 최상위에 없다');
  assert.match(flat, /#detailModal #modalCmds [^{]*\.cmd-work-pill:focus-visible/, '자세히보기 :focus-visible 규칙이 최상위에 없다');
  assert.match(flat, /\.cmd-work-pill:active/, '알약 :active 규칙이 최상위에 없다');
  /* 22px 유리 알약 본체 규칙(모바일에서도 적용돼야 하는 값)은 그대로 */
  const modal = top.filter(r => r.type === 1 && /#detailModal #modalCmds/.test(r.selectorText || '') && /border-radius:\s*999px/.test(r.cssText || ''));
  assert.ok(modal.length > 0, '자세히보기 알약 22px 규칙이 없다');
  assert.match(modal[0].cssText, /height:\s*22px/, '알약 높이 22px 규칙이 사라졌다');
  /* 중괄호 균형 — style 블록마다 { 와 } 개수가 같다 */
  const blocks = html.match(/<style[^>]*>[\s\S]*?<\/style>/g) || [];
  blocks.forEach((b, i) => {
    const css = b.replace(/^<style[^>]*>/, '').replace(/<\/style>$/, '');
    assert.equal((css.match(/\{/g) || []).length, (css.match(/\}/g) || []).length, (i + 1) + '번째 style 블록의 중괄호가 맞지 않는다');
  });
});

/* ─────────────── ② 4번 — 소스 사양(두 호출부) ─────────────── */
test('② 4번 Gemini — thought 제외·코드펜스 통일·finally 타이머·404/성공 학습이 두 호출부에 모두 있다', () => {
  /* thought 파트 제외 + 코드펜스 통일 — 토론 엔진·구역 반응 두 곳 */
  const filter = /var raw = rawParts\.filter\(function\(p\)\{ return p && !p\.thought; \}\)\.map\(function\(p\)\{ return p\.text \|\| ''; \}\)\.join\(''\)\.trim\(\);/g;
  assert.equal((html.match(filter) || []).length, 2, 'thought 파트 필터가 두 호출부에 있지 않다');
  const fenceStr = '(?:json)?\\s*|\\s*```$/gi';
  const cnt = sub => html.split(sub).length - 1;
  assert.equal(cnt(fenceStr), 3, '코드펜스 정규식 통일(/^```(?:json)?\\s*|\\s*```$/gi)이 3곳이 아니다');
  assert.equal(cnt('/^```json\\s*|\\s*```$/g'), 0, '옛 코드펜스 정규식(json 전용·g)이 남았다');
  /* 옛 파싱(parts[0].text 만) 흔적 없음 */
  assert.equal(/parts\[0\] && data\.candidates\[0\]\.content\.parts\[0\]\.text/.test(html), false, 'parts[0].text 만 읽는 옛 파싱이 남았다');
  /* 타이머 — try 밖 선언 + finally clearTimeout (두 곳 모두) */
  const cnt2 = sub => html.split(sub).length - 1;
  assert.equal(cnt2('var tid = ctrl ? setTimeout('), 0, 'try 안에서 선언하던 옛 타이머 구조가 남았다');
  assert.equal(cnt2('tid = ctrl ? setTimeout('), 2, 'try 밖 선언으로 바뀐 타이머가 두 곳이 아니다');
  assert.equal(cnt2('}catch(_){\n      }finally{\n        if(tid) clearTimeout(tid);'), 2, 'finally { if(tid) clearTimeout(tid) } 가 두 곳이 아니다');
  assert.equal(/if\(tid\) clearTimeout\(tid\);\n\s*if\(resp\.status === 429\)/.test(html), false, 'fetch 직후 clearTimeout 만 하던 옛 구조가 남았다(예외 시 누수)');
  /* 404·성공 학습 — 구역 반응 호출부에도 있다 */
  assert.match(html, /if\(resp\.status === 404\)\{ if\(shield && typeof shield\.mark404 === 'function'\) shield\.mark404\(models\[i\]\); continue; \}/, '구역 반응 404 mark404 가 없다');
  assert.match(html, /if\(parsed && Array\.isArray\(parsed\.turns\) && parsed\.turns\.length\)\{\s*\n\s*if\(shield && typeof shield\.markSuccess === 'function'\) shield\.markSuccess\(models\[i\]\);/, '구역 반응 성공 markSuccess 가 없다');
  /* 구역 반응은 여전히 자가검증을 거친다 */
  assert.match(html, /shield\.verifyAndRepairReaction\(parsed\.turns, 'gemini'\)/, '구역 반응 자가검증 경로가 사라졌다');
});

/* ─────────────── ③ 4번 — 실제 응답 파싱(thought + ```JSON 펜스) ─────────────── */
class LocalLoader extends ResourceLoader {
  fetch(url) {
    try {
      const m = /\/POSCO-M\/JISU\/([\w.\-]+\.js)(?:\?.*)?$/.exec(String(url));
      if (m) return Promise.resolve(fs.readFileSync(path.join(JISU, m[1])));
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
      w.__netCalls = [];
      w.fetch = (url, init) => {
        const u = String(url);
        if (/\/api\/session$/.test(u)) return Promise.resolve({ ok: true, status: 200, json: () => Promise.resolve({ ok: true, mode: 'admin', uid: 'admin:7777', role: 'admin', token: 'h.p.s' }) });
        w.__netCalls.push(u);
        if (opt.gem) return opt.gem(u, init || {});
        return Promise.resolve({ ok: false, status: 400, json: () => Promise.resolve({ error: { message: 'no key' } }) });
      };
      w.XMLHttpRequest = class { open() { } send() { } setRequestHeader() { } addEventListener() { } };
      w.__JISU_DEBATE_PACE = { type: 4, gap: 90 };
      w.__JISU_DEBATE_IGNORE_HOURS = true;
      w.localStorage.setItem('jisu-admin-session-v1', JSON.stringify({ role: 'admin', id: '7777', sid: 'bf8', device: 'desktop', at: Date.now() }));
      w.localStorage.setItem('jisu-commands-v1', JSON.stringify([
        { id: 'b1', target: 'outbound', kind: 'instruction', text: '출고 L1 18 TON', at: '12. 16. 08:10', day: KST, urgent: true },
        { id: 'b2', target: 'inbound', kind: 'instruction', text: '입고 HH 36 TON', at: '12. 16. 08:20', day: KST }
      ]));
      w.localStorage.setItem('jisu-gemini-key', 'TEST_KEY');
      Object.entries(extra || {}).forEach(([k, v]) => w.localStorage.setItem(k, v));
    }
  });
  await sleep(2000);
  const p = { w: dom.window, dom, errors };
  opened.push(p);
  return p;
}
if (typeof test.after === 'function') test.after(async () => {
  opened.forEach(p => { try { p.w.__jisuClosed = true; } catch (_) { } quietWindow.stop(p.w); });
  await sleep(500);
});
async function waitIdle(w, ms) {
  const until = Date.now() + (ms || 15000);
  while (Date.now() < until) {
    try { if (!w.__jisuZoneDebate.isRunning()) return true; } catch (_) { return true; }
    await sleep(120);
  }
  return false;
}

test('③ 4번 실제 파싱 — 생각(thought) 파트·대문자 ```JSON 펜스가 있어도 AI 본문을 읽고, 404 모델은 쿨다운·성공 모델은 기억한다', async () => {
  const AI_TEXT = '출고 L1 상차 바로 들어가겠습니다.';
  const json = JSON.stringify({ turns: [
    { zone: 'outbound', text: AI_TEXT },
    { zone: 'inbound', text: '입고 HH 하차 10분 뒤 붙습니다.' },
    { zone: 'packaging', text: '포장은 잠시 뒤에 붙을게요.' }
  ] });
  const hits = [];
  const modelOf = u => (String(u).match(/\/models\/([^:]+):generateContent/) || [])[1] || '';
  const gem = (u, init) => {
    const md = modelOf(u);
    hits.push(md);
    if (md === 'gemini-2.5-flash-lite') return Promise.resolve({ ok: false, status: 404, json: () => Promise.resolve({ error: { message: 'not found' } }) });
    /* Gemini 2.5 사고 파트가 먼저, 본문은 대문자 ```JSON 펜스로 감싸 온다 */
    return Promise.resolve({ ok: true, status: 200, json: () => Promise.resolve({ candidates: [{ content: { parts: [{ thought: true, text: '생각 중... {"turns":[]}' }, { text: '```JSON\n' + json + '\n```' }] } }] }) });
  };
  const { w } = await load({}, { gem });
  await waitIdle(w, 15000);
  await sleep(200);
  w.dispatchEvent(new w.CustomEvent('jisu:chief-asked', { detail: { question: '출고 L1 어떻게 되고 있어?', reply: '출고 잔여 확인하겠습니다.', hasPlan: false } }));
  let seen = '', all = '';
  for (let i = 0; i < 90; i++) {
    await sleep(80);
    const bubbles = [...w.document.querySelectorAll('.home-zones .hz-debate-bubble')].map(b => b.textContent.trim());
    all = bubbles.join(' | ');
    seen = bubbles.find(t => t.indexOf(AI_TEXT) > -1) || '';
    if (seen) break;
  }
  assert.ok(seen, 'AI 본문(thought·펜스 제거 뒤)이 말풍선에 없다 — 파싱 실패로 폴백했을 수 있다: ' + all);
  assert.equal(/생각 중/.test(all), false, 'thought 파트가 화면에 섞였다: ' + all);
  assert.equal(/```/.test(all), false, '코드펜스가 화면에 남았다: ' + all);
  /* 404 모델은 24시간 쿨다운, 성공 모델은 기억 */
  const cd = JSON.parse(w.localStorage.getItem('jisu-quota-cd-v1') || '{}');
  assert.ok(cd['gemini-2.5-flash-lite'] > Date.now() + 23 * 3600 * 1000, '404 모델 쿨다운이 24시간이 아니다: ' + JSON.stringify(cd));
  const lastOk = w.localStorage.getItem('jisu-ai-last-ok-model-v1');
  assert.ok(lastOk && lastOk !== 'gemini-2.5-flash-lite', '성공 모델 기억이 없다: ' + lastOk);
  assert.ok(hits.indexOf(lastOk) > -1, '기억한 모델(' + lastOk + ')이 실제로 호출된 모델이 아니다: ' + JSON.stringify(hits));
  /* 밖으로 나간 요청은 Gemini·세션뿐 — 운영 DB·푸시 0 */
  const bad = w.__netCalls.filter(u => /firebaseio|ntfy|\/api\/push/.test(u));
  assert.equal(bad.length, 0, '운영 DB·푸시로 나갔다: ' + JSON.stringify(bad.slice(0, 2)));
});

/* ─────────────── ④ 5번 — 저장 예외에도 상태 전환·저장·렌더가 계속된다 ─────────────── */
function envTapFns() {
  const start = html.indexOf('function saveLogSafe(lg){');
  const end = html.indexOf("/* [11-23] 사이드바 HOME", start);
  assert.ok(start > 0 && end > start, 'tapEq/tapAisleSub 블록을 찾지 못했다');
  const src = html.slice(start, end);
  const factory = new Function('localStorage', 'LOG', 'AISLE', 'load', 'save', 'draw', 'now', 'today',
    'subsOf', 'aisleSubs', 'sync', 'syncAisle', 'loadLog', 'window',
    src + '\nreturn { tapEq: tapEq, tapAisleSub: tapAisleSub };');
  return factory;
}

test('④ 5번 저장 예외(QuotaExceededError) — 기록 저장이 실패해도 설비·통로 상태는 저장되고 화면은 다시 그려진다', () => {
  const factory = envTapFns();
  const mk = () => {
    const st = { u: { '1호기': {} }, a: { s: '', subs: {} }, round: 1 };
    const c = { saved: 0, drawn: 0, logs: [] };
    const localStorage = {
      getItem() { const e = new Error('QuotaExceededError'); e.name = 'QuotaExceededError'; throw e; },
      setItem() { const e = new Error('QuotaExceededError'); e.name = 'QuotaExceededError'; throw e; }
    };
    const api = factory(localStorage, 'jisu-env-log-v1', '메인통로',
      () => st, () => { c.saved++; }, () => { c.drawn++; }, () => '09:10', () => '2026-12-16',
      x => x.subs || (x.subs = {}), a => a.subs || (a.subs = {}), () => { }, () => { },
      () => c.logs, {});
    return { st, c, api };
  };
  /* 대기 → 작업중 → 완료: 저장은 실패하지만 save·draw 는 그대로 불린다(예전에는 여기서 멈췄다) */
  const a = mk();
  assert.doesNotThrow(() => a.api.tapEq('1호기', '1호기-1'), 'setItem 예외가 밖으로 샜다');
  assert.equal(a.c.saved, 1, 'save(d) 가 불리지 않았다');
  assert.equal(a.c.drawn, 1, 'draw() 가 불리지 않았다');
  assert.equal(a.st.u['1호기'].subs['1호기-1'].s, 'work', '작업중으로 바뀌지 않았다');
  assert.doesNotThrow(() => a.api.tapEq('1호기', '1호기-1'), '완료 전환에서 예외가 샜다');
  assert.equal(a.st.u['1호기'].subs['1호기-1'].s, 'done', '작업완료로 바뀌지 않았다');
  assert.equal(a.st.u['1호기'].subs['1호기-1'].by, undefined, '기록에는 사용자 조회 실패가 섞이지 않아야 한다');
  assert.doesNotThrow(() => a.api.tapEq('1호기', '1호기-1'), '되돌리기에서 예외가 샜다');
  assert.equal(a.st.u['1호기'].subs['1호기-1'].s, '', '대기로 되돌아가지 않았다');
  assert.equal(a.c.saved, 3, 'save 호출 횟수가 3회가 아니다: ' + a.c.saved);
  /* 통로(메인통로 하위 2·3호기)도 같은 규칙 */
  const b = mk();
  assert.doesNotThrow(() => b.api.tapAisleSub('2호기'));
  assert.equal(b.st.a.subs['2호기'].s, 'work');
  assert.equal(b.c.saved, 1); assert.equal(b.c.drawn, 1);
  /* 저장이 되는 정상 기기에서는 기록이 그대로 남는다(by 는 로그인 사용자) */
  const st = { u: { '2호기': {} }, a: { s: '', subs: {} }, round: 1 };
  const store = {};
  const api = factory({ getItem: k => (k === 'jisu-user' ? '관리자' : store[k]), setItem: (k, v) => { store[k] = v; } },
    'jisu-env-log-v1', '메인통로', () => st, () => { }, () => { }, () => '09:10', () => '2026-12-16',
    x => x.subs || (x.subs = {}), a => a.subs || (a.subs = {}), () => { }, () => { },
    () => (store['jisu-env-log-v1'] ? JSON.parse(store['jisu-env-log-v1']) : []), {});
  api.tapEq('2호기', '2호기-2');
  api.tapEq('2호기', '2호기-2');
  const log = JSON.parse(store['jisu-env-log-v1']);
  assert.equal(log.length, 1, '정상 기기에서 기록이 1건 쌓이지 않았다');
  assert.equal(log[0].by, '관리자', '기록의 by(사용자) 가 비었다');
  assert.equal(log[0].equip, '2호기-2');
});

/* ─────────────── ⑤ 6번·7번·8-1번·10번 — 소스 사양 ─────────────── */
test('⑤ 6번 jisuChief 중복 키 제거 — close/open 은 한 번만, deferredBriefing 등 나머지는 그대로', () => {
  assert.equal((html.match(/deferredBriefing:function\(\)\{ return briefDeferred; \}, close:close, open:open,/g) || []).length, 0,
    '중복 선언(deferredBriefing 줄의 close/open)이 남았다');
  assert.equal((html.match(/deferredBriefing:function\(\)\{ return briefDeferred; \},/g) || []).length, 1, 'deferredBriefing 이 없다');
  const obj = html.slice(html.indexOf('window.jisuChief = {'), html.indexOf('window.jisuChief = {') + 3000);
  assert.equal((obj.match(/\bopen:open\b/g) || []).length, 1, 'open 키가 1개가 아니다');
  assert.equal((obj.match(/\bclose:close\b/g) || []).length, 1, 'close 키가 1개가 아니다');
  ['toggle:toggle', 'ask:ask', 'applyPlan:applyPlan', 'showCallPopup:showCallPopup'].forEach(k => {
    assert.ok(obj.indexOf(k) > 0, 'jisuChief 에서 ' + k + ' 가 사라졌다');
  });
});

test('⑥ 7번 auth.js 캐시 버스팅 + 빌드 꼬리표 18파일이 이번 빌드로 맞는다', () => {
  assert.ok(BUILD && BUILD !== OLD_BUILD, '빌드 번호가 갱신되지 않았다: ' + BUILD);
  assert.match(html, new RegExp('<script src="\\./auth\\.js\\?v=' + BUILD + '"></script>'), 'auth.js 에 ?v=빌드 가 없다');
  assert.match(html, new RegExp('<script src="\\./qr-gen\\.js\\?v=' + BUILD + '"></script>'));
  /* 2026-12-18: login-gate.js 만 별도 꼬리표(?v=202612181220)로 올렸다 — 페이지 빌드 꼬리표·다른 에셋은 그대로 */
  const lgv = (html.match(/login-gate\.js\?v=(\d{12})/) || [])[1];
  assert.ok(lgv && lgv >= BUILD, 'login-gate.js 캐시 버스팅이 빌드보다 뒤처졌다: ' + lgv);
  assert.equal(new RegExp(OLD_BUILD).test(html), false, 'index.html 에 옛 빌드 꼬리표(' + OLD_BUILD + ')가 남았다');
  const files = ['index.html', 'sw.js', 'login-gate.js'].concat(
    fs.readdirSync(JISU).filter(f => f.endsWith('.webmanifest')).sort());
  assert.equal(files.length, 18, '빌드 꼬리표 대상이 18파일이 아니다: ' + files.length);
  files.forEach(f => {
    const body = fs.readFileSync(path.join(JISU, f), 'utf8');
    assert.ok(body.indexOf(BUILD) > -1, f + ' 에 이번 빌드 꼬리표가 없다');
    assert.equal(body.indexOf(OLD_BUILD), -1, f + ' 에 옛 빌드 꼬리표가 남았다');
  });
});

test('⑦ 8-1 login-gate paintBadge — adminSession() 중복 선언 제거, 배지 계산(미결재 1건 가산)은 그대로', () => {
  const i = gate.indexOf('function paintBadge() {');
  assert.ok(i > 0, 'paintBadge 를 찾지 못했다');
  const body = gate.slice(i, gate.indexOf('\n  }', i));
  assert.equal((body.match(/var s = adminSession\(\);/g) || []).length, 1, 'adminSession() 선언이 1개가 아니다(중복 선언 남음)');
  assert.equal((body.match(/adminSession\(/g) || []).length, 1, 'adminSession() 호출이 2회 이상이다(중복 호출)');
  assert.match(body, /if \(S\.desk && S\.desk\.req && S\.desk\.req\.status === 'pending' && s && \(s\.role === 'dev' \|\| \(s\.role === 'admin' && s\.device === 'mobile'\)\)\) n \+= 1;/,
    '관리자 데스크 미결재 가산 로직이 사라졌다');
  assert.match(body, /lbl\.textContent = s \? '관리자' : '로그인';/, '버튼 이름표 갱신이 사라졌다');
  assert.match(body, /b\.textContent = n > 99 \? '99\+' : String\(n\);/, '배지 숫자 표시가 사라졌다');
  assert.match(body, /b\.classList\.toggle\('on', n > 0\);/, '배지 켜짐 표시가 사라졌다');
});

test('⑧ 10번 window.open — 새 탭이 opener 를 쥐지 않게 noopener,noreferrer 로 연다', () => {
  assert.match(html, /try\{ win=window\.open\(bridgeUrl\(\),'_blank','noopener,noreferrer'\); \}catch\(_\)\{ win=null; \}/, 'bridgeUrl window.open 에 noopener,noreferrer 가 없다');
  assert.equal(/'_blank'\)/.test(html), false, "opener 를 남기는 window.open(...,'_blank') 가 남았다");
  assert.match(html, /function bridgeUrl\(\)\{/, '다리(bridge) 주소 함수가 사라졌다');
});

/* ─────────────── ⑨ 8-2 서비스워커 notificationclick 단일 waitUntil ─────────────── */
function runSw(notificationUrl, clients) {
  const listeners = {};
  const waitUntils = [];
  const opened = [];
  const focused = [];
  const navigated = [];
  const posts = [];
  const navigator = { clearAppBadge: () => { navigator.__cleared = (navigator.__cleared || 0) + 1; return Promise.resolve(); }, setAppBadge: () => Promise.resolve() };
  const fakeClients = {
    matchAll: () => Promise.resolve(clients.map(c => ({
      url: c.url, focus: () => { focused.push(c.url); return Promise.resolve(); },
      navigate: u => { navigated.push(u); return Promise.resolve(); },
      postMessage: m => { posts.push(m); if (c.ack && m && m.type) setTimeout(() => { }, 0); }
    }))),
    openWindow: u => { opened.push(u); return Promise.resolve(); },
    claim: () => Promise.resolve()
  };
  const self = {
    location: { origin: 'https://coarfamily-cyber.github.io' },
    clients: fakeClients,
    registration: { showNotification: () => Promise.resolve() },
    addEventListener: (t, f) => { listeners[t] = f; },
    skipWaiting: () => Promise.resolve()
  };
  const sandbox = vm.createContext({ self, navigator, console, URL, Promise, setTimeout, MessageChannel, JSON, Object, Array, String, Number, Math, Date, RegExp, Error, isNaN, parseInt, encodeURIComponent, decodeURIComponent });
  vm.runInContext(sw, sandbox);
  assert.equal(typeof listeners.notificationclick, 'function', 'notificationclick 리스너가 없다');
  const event = {
    notification: { close: () => { }, data: { url: notificationUrl } },
    waitUntil: p => { waitUntils.push(p); }
  };
  listeners.notificationclick(event);
  return { waitUntils, opened, focused, navigated, posts, navigator };
}

test('⑨ 8-2 sw.js — 알림 클릭은 waitUntil 한 번(Promise.all)이고, 배지 삭제·URL 가드·탭 포커스 규칙은 그대로다', async () => {
  /* 소스: 이중 호출 없음 + 기존 가드 4종 유지 */
  const click = sw.slice(sw.indexOf("self.addEventListener('notificationclick'"), sw.indexOf('function openPhotoInClient') < 0 ? undefined : sw.length);
  assert.equal((click.match(/event\.waitUntil\(/g) || []).length, 1, 'notificationclick 안의 event.waitUntil 이 1회가 아니다');
  assert.match(click, /Promise\.all\(\[\s*\n\s*clearAppBadgeSafe\(\),/, 'Promise.all 첫 항목이 clearAppBadgeSafe() 가 아니다');
  assert.match(click, /if \(!client\.url\.includes\('\/POSCO-M\/JISU\/'\) \|\| !\('focus' in client\)\) continue;/, '같은 사이트 창만 고르는 가드가 사라졌다');
  assert.match(click, /if \(\/\\\/\(admin\|signup\)\\\.html\$\/\.test\(cu\.pathname\)\) continue;/, '관리자·가입 탭 제외 가드가 사라졌다');
  assert.match(click, /if \(chiefCall && !cz\) return chiefCallInClient\(client, targetUrl\);/, '통화 알림은 관리자 창에서만 여는 규칙이 사라졌다');
  assert.match(click, /if \(openPhoto \? !cz : \(targetZone \? cz === targetZone : !cz\)\) \{/, '사진·구역 창 선택 규칙이 사라졌다');
  assert.match(click, /const u = new URL\(String\(rawUrl\), self\.location\.origin\);\s*\n\s*targetUrl = \(u\.origin === self\.location\.origin\) \? u\.href : HOME;/, '깨진 주소·다른 사이트 방어가 사라졌다');

  /* 동작: 배지가 지워지고, 열린 대시보드 창이 있으면 새 창을 열지 않는다 */
  const r1 = runSw('/POSCO-M/JISU/?zone=outbound', [{ url: 'https://coarfamily-cyber.github.io/POSCO-M/JISU/?zone=outbound' }]);
  assert.equal(r1.waitUntils.length, 1, 'waitUntil 이 1회가 아니다: ' + r1.waitUntils.length);
  await r1.waitUntils[0];
  assert.equal(r1.navigator.__cleared, 1, '알림을 눌러도 홈 화면 배지를 지우지 않는다');
  assert.equal(r1.opened.length, 0, '이미 열린 구역 창이 있는데 새 창을 열었다');
  assert.equal(r1.focused.length, 1, '열린 창을 앞으로 가져오지 않는다');

  /* 열린 창이 없으면 주소 그대로 새 창 */
  const r2 = runSw('/POSCO-M/JISU/?zone=inbound', []);
  await r2.waitUntils[0];
  assert.equal(r2.opened.length, 1, '열린 창이 없을 때 새 창을 열지 않는다');
  assert.equal(r2.opened[0], 'https://coarfamily-cyber.github.io/POSCO-M/JISU/?zone=inbound');
  assert.equal(r2.navigator.__cleared, 1, '새 창을 여는 경우에도 배지를 지워야 한다');

  /* 관리자 승인 탭은 대시보드 창으로 오인하지 않는다 */
  const r3 = runSw('/POSCO-M/JISU/', [{ url: 'https://coarfamily-cyber.github.io/POSCO-M/JISU/admin.html' }]);
  await r3.waitUntils[0];
  assert.equal(r3.focused.length, 0, 'admin.html 탭을 대시보드 창으로 오인했다');
  assert.equal(r3.opened.length, 1, 'admin.html 만 열려 있을 때 대시보드를 새로 열지 않는다');

  /* 다른 사이트로 보내는 깨진 주소는 홈으로 */
  const r4 = runSw('https://evil.example/x', []);
  await r4.waitUntils[0];
  assert.equal(r4.opened[0], 'https://coarfamily-cyber.github.io/POSCO-M/JISU/', '다른 사이트 주소로 열었다: ' + r4.opened[0]);
});

/* ─────────────── ⑩ 불변 — 손대면 안 되는 것들 ─────────────── */
test('⑩ 불변 — auth.js(2·3번)·가입·관리자·창고 3D·규칙·라이브 주소·2버튼·라임 구름·이월 핑크 그대로', () => {
  const markers = ['saveLogSafe', 'currentUserSafe', 'noopener,noreferrer', 'Promise.all([\n      clearAppBadgeSafe()'];
  ['auth.js', 'signup.html', 'admin.html', 'warehouse-3d.html'].forEach(f => {
    const body = fs.readFileSync(path.join(JISU, f), 'utf8');
    markers.forEach(m => assert.equal(body.indexOf(m), -1, f + ' 가 이번 수정으로 바뀌었다(' + m + ')'));
  });
  const rules = fs.readFileSync(path.join(ROOT, 'database.rules.json'), 'utf8');
  markers.forEach(m => assert.equal(rules.indexOf(m), -1, 'database.rules.json 이 바뀌었다(' + m + ')'));
  /* auth.js 는 이번 빌드 꼬리표도 달지 않는다(무수정) */
  assert.equal(fs.readFileSync(path.join(JISU, 'auth.js'), 'utf8').indexOf(BUILD), -1, 'auth.js 가 수정됐다(빌드 꼬리표)');
  /* 화면 규칙 보존 */
  assert.match(html, /id="cbCallRow"/, '#cbCallRow(2버튼) 가 없다');
  assert.equal((html.match(/id="cbCallSpk"/g) || []).length, 1, '🔊 스피커 버튼이 1개가 아니다');
  assert.equal((html.match(/id="cbCallStart"/g) || []).length, 1, '📞 통화 버튼이 1개가 아니다');
  assert.ok(html.indexOf('chief-send-lime.webp') > 0, '라임 구름 전송 버튼이 없다');
  assert.ok(html.indexOf('st-carry') > 0, '이월 핑크 클래스가 없다');
  assert.ok(html.indexOf('/POSCO-M/JISU/') > 0, '라이브 주소가 바뀌었다');
  assert.ok(html.indexOf('warehouse-3d.html') > 0, '창고 3D 참조가 사라졌다');
  /* 무수정 약속: 두 번째 리포트의 리팩토링 후보(감시자 24곳·rId1 등)는 손대지 않는다 */
  assert.equal(/rId1/.test(html), /rId1/.test(fs.readFileSync(path.join(ROOT, 'JISU', 'index.html'), 'utf8')));
});
