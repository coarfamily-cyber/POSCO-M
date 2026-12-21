// 실행: node --test tests/self-improve-20261218.test.js
// 2026-12-18 수뽕 님 — "버그 에러 찾아서 수정하고 자기개선 업데이트해줘" + "✨ AI 정밀 분석 버튼 없애줘" 검증
//   ① 정적 사양: ✨ AI 정밀 분석 버튼 화면 숨김(DOM·클릭 로직 유지) · 날짜별 일괄 저장 버튼이 한 줄을 채움
//      · 자동 정밀 분석 훅(붙여넣기·OCR·디바운스·같은 글자 1회) · 자기개선 자가진단 게이트
//   ② 버그수정: 다음주 요일(다음 주 월요일 시작 기준) · 괄호 안 분수((1/2)·(3/4))는 날짜가 아님
//   ③ jsdom: 키 있을 때 자동 분석 1회·디바운스·같은 글자 재호출 없음 / 키 없으면 Gemini 호출 0 / 자가진단 전건 PASS
// 가짜 Firebase + 가짜 IndexedDB + 가짜 fetch — 운영 DB·네트워크·Gemini 로 나가지 않는다.
const fs = require('fs');
const path = require('path');
const assert = require('assert/strict');
const { test } = require('node:test');
const { JSDOM, VirtualConsole } = require('jsdom');
require('./integration/late-noise');
const quietWindow = require('./integration/quiet-window');
const { makeFakeFirebase } = require('./integration/fakefb');
const fidb = require('fake-indexeddb');

const ROOT = path.join(__dirname, '..');
const HTML = fs.readFileSync(path.join(ROOT, 'JISU', 'index.html'), 'utf8');
const sleep = ms => new Promise(r => setTimeout(r, ms));
const KST = new Date(Date.now() + 9 * 3600000).toISOString().slice(0, 10);
const shift = n => new Date(Date.parse(KST + 'T00:00:00Z') + n * 86400000).toISOString().slice(0, 10);
const DOW = ['일', '월', '화', '수', '목', '금', '토'];
const curDow = new Date(KST + 'T00:00:00Z').getUTCDay();
const daysToNextMon = ((1 - curDow + 7) % 7) || 7;
const NEXT_MON = shift(daysToNextMon);

const opened = [];
async function load(seedExtra) {
  const errors = [];
  const vc = new VirtualConsole();
  const envOnly = m => /Not implemented: (HTMLCanvasElement\.prototype\.getContext|window\.scrollTo|navigation)/.test(m);
  vc.on('jsdomError', e => { const m = String(e.message || e); if (!envOnly(m)) errors.push('jsdom: ' + m.slice(0, 200)); });
  vc.on('error', (...a) => { const m = a.map(String).join(' '); if (!envOnly(m)) errors.push('error: ' + m.slice(0, 200)); });
  const fake = makeFakeFirebase();
  const calls = [];
  const seed = Object.assign({}, seedExtra || {});
  const dom = new JSDOM(HTML, {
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
      w.__geminiReply = null;
      w.fetch = (url, opts) => {
        const u = String(url);
        if (u.indexOf('generativelanguage') >= 0) {
          calls.push({ url: u, body: opts && opts.body ? String(opts.body) : '' });
          if (w.__geminiReply) return Promise.resolve({ ok: true, status: 200, json: () => Promise.resolve(w.__geminiReply) });
          return Promise.resolve({ ok: false, status: 400, json: () => Promise.resolve({ error: { message: 'API key not valid' } }) });
        }
        return Promise.resolve({ ok: true, status: 200, json: () => Promise.resolve({}), text: () => Promise.resolve('') });
      };
      w.XMLHttpRequest = class { open() { } send() { } setRequestHeader() { } addEventListener() { } };
      w.JISU_SCHEDULE_APPLY_TIME = { hour: 23, minute: 59 };
      w.localStorage.setItem('jisu-admin-session-v1', JSON.stringify({ role: 'dev', id: '7777', sid: 'test-dev', device: 'desktop', at: Date.now() }));
      Object.entries(seed).forEach(([k, v]) => w.localStorage.setItem(k, v));
    }
  });
  await sleep(1900);
  const P = { w: dom.window, dom, errors, calls };
  opened.push(P);
  return P;
}
if (typeof test.after === 'function') test.after(async () => {
  opened.forEach(p => { try { p.w.__jisuClosed = true; } catch (_) { } quietWindow.stop(p.w); });
  await sleep(150); quietWindow.closeAll(); await sleep(200);
});

const plain = v => JSON.parse(JSON.stringify(v));
const replyOf = obj => ({ candidates: [{ content: { parts: [{ text: typeof obj === 'string' ? obj : JSON.stringify(obj) }] } }] });

/* ───────── ① 정적 사양 ───────── */
test('① 정적 — AI 정밀 분석 버튼은 화면에서만 숨김(로직 유지) · 저장 버튼이 한 줄을 채움 · 자동 분석·자가진단 훅', () => {
  assert.match(HTML, /#czBatchAiBtn\{\s*display:none !important;\s*\}/, 'AI 정밀 분석 버튼 화면 숨김 규칙이 없다');
  assert.match(HTML, /\.cz-batch-actions > #czBatchSaveBtn\{\s*flex:1 1 100%;\s*width:100%;/, '날짜별 일괄 저장 버튼이 한 줄 가로 100%를 채우는 규칙이 없다');
  assert.match(HTML, /#czBatchCancelBtn\{\s*display:none !important;\s*\}/, '취소 (달력으로) 버튼 화면 숨김 규칙이 없다');
  assert.match(HTML, /id="czBatchCancelBtn"/, '취소 버튼 DOM 이 사라졌다');
  /* 버튼 DOM·클릭 로직은 그대로 (기존 테스트·비서실장 연동 유지) */
  assert.match(HTML, /id="czBatchAiBtn"/, 'AI 정밀 분석 버튼 DOM 이 사라졌다');
  assert.match(HTML, /batchAiBtn\.addEventListener\('click'/, 'AI 정밀 분석 버튼 클릭 로직이 사라졌다');
  /* 자동 실행 훅 */
  assert.match(HTML, /window\.__jisuBatchAutoAi=\{/, '자동 정밀 분석 훅이 없다');
  assert.match(HTML, /batchText\.addEventListener\('input',\(\)=>scheduleAutoAiBatch\('input',1100\)\)/, '입력 디바운스 훅이 없다');
  assert.match(HTML, /batchText\.addEventListener\('paste',\(\)=>scheduleAutoAiBatch\('paste',700\)\)/, '붙여넣기 자동 분석 훅이 없다');
  assert.match(HTML, /__jisuBatchAutoAi\.schedule\('ocr',600\)/, 'OCR 뒤 자동 분석 훅이 없다');
  assert.ok((HTML.match(/__jisuBatchAutoAi\.schedule\('ocr',600\)/g) || []).length >= 2, 'OCR 자동 분석 훅이 Gemini·무료 OCR 두 경로에 다 없다');
  assert.match(HTML, /if\(!aiBatchKey\(\)\) return false;/, '키가 없을 때 자동 호출을 막는 가드가 없다');
  assert.match(HTML, /if\(t===batchAutoAiLast\) return false;/, '같은 글자 재호출 방지 가드가 없다');
  /* 자기개선 자가진단 게이트 */
  assert.match(HTML, /function runSelfImproveAudit\(\)\{/, '자기개선 자가진단 함수가 없다');
  assert.match(HTML, /selfAudit: runSelfImproveAudit,/, '자가진단 창구가 없다');
  assert.match(HTML, /v5Features: \['self-improve-audit'/, 'v5 기능 목록이 없다');
  assert.match(HTML, /daysToNextMon = \(\(1 - curDow \+ 7\) % 7\) \|\| 7;/, '다음주 월요일 기준 계산이 없다');
  /* 2026-12-21 패치: 단위 앞 분수 수량(1/2 톤 등)도 날짜로 읽지 않도록 가드가 `!parenFrac && !qtyFrac` 로 확장됐다 */
  assert.ok(HTML.includes('var parenFrac =') && /if\(!parenFrac(?: && !qtyFrac)?\)\{/.test(HTML), '괄호 분수 가드가 없다');
});

/* ───────── ② 버그수정 — 다음주 요일·괄호 분수 ───────── */
test('② 다음주 요일(다음 주 월요일 시작 기준) · 괄호 안 분수는 날짜가 아니다', async () => {
  const { w, errors } = await load();
  assert.deepEqual(errors, [], errors.join(' | '));
  const api = w.jisuBatchApi;
  /* 다음주 월요일 = 다음 주의 월요일 (금요일이면 3일 뒤, 월요일이면 7일 뒤) */
  const g = api.parse('다음주 월요일 출고 L1 18 TON', 'inbound');
  assert.equal(g[0].date, NEXT_MON, '다음주 월요일 계산이 틀렸다 (오늘 ' + KST + ' ' + DOW[curDow] + ' → ' + NEXT_MON + ' 기대, 실제 ' + g[0].date + ')');
  /* 일반 다음주 수요일도 다음 주 안(월요일 +2)에 있어야 한다 */
  const gWed = api.parse('다음주 수요일 포장 2 LOT', 'inbound');
  assert.equal(gWed[0].date, shift(daysToNextMon + 2), '다음주 수요일 계산이 틀렸다');
  /* 괄호 안 분수 (1/2)·(3/4) 는 날짜(1월 2일·3월 4일)가 아니라 오늘로 남는다 */
  const gFrac = api.parse('출고 L1 18 TON (1/2)', 'inbound');
  assert.equal(gFrac[0].date, KST, '(1/2)가 다른 날짜로 읽혔다: ' + gFrac[0].date);
  const gFrac2 = api.parse('포장 2동 (3/4) 100 EA', 'inbound');
  assert.equal(gFrac2[0].date, KST, '(3/4)가 다른 날짜로 읽혔다: ' + gFrac2[0].date);
  /* 진짜 괄호 날짜 (12/20) 은 그대로 날짜로 읽힌다 */
  const gReal = api.parse('출고 L1 18 TON (12/20)', 'inbound');
  assert.match(gReal[0].date, /^2026-12-20$|^\d{4}-12-20$/, '진짜 괄호 날짜가 깨졌다: ' + gReal[0].date);

  /* 자기개선 자가진단 게이트 — 전건 PASS */
  const audit = w.jisuQuotaShield.selfAudit();
  assert.ok(audit && audit.total >= 4, '자가진단 항목이 부족하다: ' + JSON.stringify(audit));
  assert.equal(audit.failed, 0, '자가진단 실패: ' + JSON.stringify(audit.checks.filter(c => !c.ok)));
  const st = plain(w.jisuQuotaShield.status());
  assert.equal(st.selfVerification.selfAudit.failed, 0, 'status() 에 자가진단 결과가 남지 않았다');
  assert.ok(st.v5Features.includes('self-improve-audit'));
  assert.deepEqual(errors, [], '페이지 오류: ' + errors.join(' | '));
  await sleep(30); quietWindow.stop(w);
});

/* ───────── ③ 자동 AI 정밀 분석 — 키 있을 때 1회, 디바운스, 같은 글자 재호출 없음 / 키 없으면 0회 ───────── */
test('③ 자동 정밀 분석 — 붙여넣기/복합 입력 1회 자동 실행 · 디바운스 · 같은 글자 재호출 없음 · 키 없으면 호출 0', async () => {
  const p = await load({ 'jisu-gemini-key': 'AIzaTESTKEY' });
  const w = p.w, doc = w.document;
  assert.deepEqual(p.errors, [], p.errors.join(' | '));
  const btn = doc.getElementById('czBatchAiBtn');
  assert.equal(w.getComputedStyle(btn).display, 'none', 'AI 정밀 분석 버튼이 화면에서 보인다');
  const cancelBtn = doc.getElementById('czBatchCancelBtn');
  assert.equal(w.getComputedStyle(cancelBtn).display, 'none', '취소 (달력으로) 버튼이 화면에서 보인다');
  assert.equal(w.getComputedStyle(doc.getElementById('czBatchSaveBtn')).display, 'inline-block', '날짜별 일괄 저장 버튼이 화면에서 숨겨졌다');
  const ta = doc.getElementById('czBatchText');
  w.__geminiReply = replyOf({ items: [{ date: KST, target: 'packaging', kind: 'instruction', text: '포장 2 LOT' }] });
  /* 디바운스: 300ms 안에 두 번 바꿔도 마지막 글자로 1회만 호출 */
  ta.value = KST + ' | 출고 L1 18 TON';
  ta.dispatchEvent(new w.Event('input', { bubbles: true }));
  await sleep(250);
  ta.value = KST + ' | 출고 L1 18 TON\n' + KST + ' | 입고 캡 640 EA';
  ta.dispatchEvent(new w.Event('paste', { bubbles: true }));
  await sleep(1100);
  assert.equal(p.calls.length, 1, '자동 분석이 1회만 호출되지 않았다: ' + p.calls.length);
  assert.ok(p.calls[0].body.includes('입고 캡 640 EA'), '마지막 입력으로 호출되지 않았다');
  const st = plain(w.jisuBatchApi.aiState());
  assert.equal(st.busy, false, '자동 분석이 끝나지 않았다');
  assert.equal(st.armed, true, '자동 분석 결과가 미리보기에 연결되지 않았다');
  assert.equal(st.added, 1, '자동 분석 보완 건수: ' + JSON.stringify(st));
  assert.match(doc.getElementById('czBatchAiNote').textContent, /자동 분배 완료/);
  /* 같은 글자로 다시 input 이벤트가 와도 재호출하지 않는다 */
  ta.dispatchEvent(new w.Event('input', { bubbles: true }));
  await sleep(1300);
  assert.equal(p.calls.length, 1, '같은 글자로 다시 호출했다: ' + p.calls.length);
  await sleep(30); quietWindow.stop(w);

  /* 키가 없으면 자동 호출 0 (로컬 파서 미리보기는 그대로) */
  const p2 = await load();
  const w2 = p2.w, doc2 = w2.document;
  const ta2 = doc2.getElementById('czBatchText');
  ta2.value = KST + ' | 출고 L1 18 TON\n' + KST + ' | 입고 캡 640 EA';
  ta2.dispatchEvent(new w2.Event('input', { bubbles: true }));
  await sleep(1300);
  assert.equal(p2.calls.length, 0, '키가 없는데 Gemini 를 호출했다: ' + p2.calls.length);
  const before = plain(w2.jisuBatchPreviewData());
  assert.equal(before.reduce((s, g) => s + g.items.length, 0), 2, '로컬 미리보기가 깨졌다: ' + JSON.stringify(before));
  await sleep(30); quietWindow.stop(w2);
});
