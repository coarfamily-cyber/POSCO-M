// 실행: NODE_PATH=node_modules node tests/levelup-20261222.test.js
// 2026-12-22 POSCO-M 지수 대시보드 4대 영역 전체 레벨업 검증
//   ① 정적 — 4대 영역 구현 마커 · 인라인 <script> 전체 문법 · <style> 중괄호 균형 · KPI 1~4조 라벨
//   ② 일괄등록 파서 일관성 — [전체공지] 메인/폴백 · 폴백 요일 범위(금주/차주/다다음주) 전개 = 메인과 같은 날짜
//   ③ 검색 디바운스(120ms)·같은 검색어 재렌더 가드
//   ④ 비서실장 오늘의 확인 1가지 '바로 확인하기' — 선정→동작 매핑 + 실제 실행(구역·이월·관리자·4조2교대·특이사항·KPI)
//   ⑤ 오프라인/RTDB 연결 상태 배지 · 재연결 배너
//   ⑥ 4조 2교대 교대별 완료율 요약(오늘/어제) · KPI 페이지 라벨이 lib/jisu-notify-core.js 와 일치
//   ⑦ saveParsedBatch — 같은 날짜·구역·내용 중복 방어 옵션(dedupeWithinBatch) · 현장 반복 줄 규칙 유지 · 당일 반영 실패 시 안내·예약 보관
// 운영 Firebase RTDB 쓰기·실제 푸시 없음(가짜 Firebase + fetch 스텁, firebaseio/ntfy/api/push 0건 검사).
'use strict';
const fs = require('fs');
const path = require('path');
const vm = require('vm');
const assert = require('assert/strict');
const { test } = require('node:test');
const { JSDOM, VirtualConsole, ResourceLoader } = require('jsdom');
const quietWindow = require('./integration/quiet-window');
const { makeFakeFirebase } = require('./integration/fakefb');
const fidb = require('fake-indexeddb');
const core = require('../lib/jisu-notify-core');

const ROOT = path.join(__dirname, '..');
const html = fs.readFileSync(path.join(ROOT, 'JISU', 'index.html'), 'utf8');
const kpiHtml = fs.readFileSync(path.join(ROOT, 'JISU', 'admin-kpi-kakao.html'), 'utf8');
const sleep = ms => new Promise(r => setTimeout(r, ms));
const plain = v => JSON.parse(JSON.stringify(v));

const KST = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Seoul', year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date());
const YR = Number(KST.slice(0, 4));
const MM = Number(KST.slice(5, 7));
const DD = Number(KST.slice(8, 10));
const shiftYmd = n => new Date(Date.parse(KST + 'T00:00:00Z') + n * 86400000).toISOString().slice(0, 10);
const DOW = { '일': 0, '월': 1, '화': 2, '수': 3, '목': 4, '금': 5, '토': 6 };
const curDow = new Date(KST + 'T00:00:00Z').getUTCDay();
const daysToNextMon = ((1 - curDow + 7) % 7) || 7;
const todayOff = curDow === 0 ? 6 : curDow - 1;
const off = d => (d === 0 ? 6 : d - 1);
const thisWeek = c => shiftYmd(off(DOW[c]) - todayOff);
const nextWeek = (c, extraWeeks) => shiftYmd(daysToNextMon + off(DOW[c]) + (extraWeeks || 0) * 7);
const rangeYmd = (a, b) => {
  const out = [];
  for (let t = Date.parse(a + 'T00:00:00Z'); t <= Date.parse(b + 'T00:00:00Z'); t += 86400000) out.push(new Date(t).toISOString().slice(0, 10));
  return out;
};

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
let sharedIndex = null;
let sharedKpi = null;

async function loadIndex() {
  if (sharedIndex) return sharedIndex;
  const errors = [];
  const vc = new VirtualConsole();
  const envOnly = m => /Not implemented: (HTMLCanvasElement\.prototype\.getContext|window\.scrollTo|navigation)/.test(m);
  vc.on('jsdomError', e => { const m = String(e.message || e); if (!envOnly(m)) errors.push('jsdom: ' + m.slice(0, 200)); });
  vc.on('error', (...a) => { const m = a.map(String).join(' '); if (!envOnly(m)) errors.push('error: ' + m.slice(0, 200)); });
  const fake = makeFakeFirebase();
  const dom = new JSDOM(html, {
    url: 'https://jisu.test/POSCO-M/JISU/index.html', runScripts: 'dangerously', pretendToBeVisual: true, virtualConsole: vc,
    resources: new LocalLoader(),
    beforeParse(w) {
      quietWindow.install(w);
      w.firebase = fake.firebase; w.indexedDB = fidb.indexedDB;
      ['IDBKeyRange', 'IDBObjectStore', 'IDBIndex', 'IDBCursor', 'IDBCursorWithValue', 'IDBDatabase', 'IDBTransaction', 'IDBRequest', 'IDBOpenDBRequest', 'IDBFactory', 'IDBVersionChangeEvent'].forEach(n => { if (fidb[n]) w[n] = fidb[n]; });
      w.alert = () => { }; w.confirm = () => true;
      w.matchMedia = w.matchMedia || (() => ({ matches: false, addListener() { }, removeListener() { }, addEventListener() { }, removeEventListener() { }, dispatchEvent() { return false; } }));
      w.ResizeObserver = w.ResizeObserver || class { observe() { } unobserve() { } disconnect() { } };
      w.IntersectionObserver = w.IntersectionObserver || class { observe() { } unobserve() { } disconnect() { } };
      w.scrollTo = () => { };
      w.URL.createObjectURL = () => 'blob:fake'; w.URL.revokeObjectURL = () => { };
      w.__netCalls = []; w.__opened = [];
      w.open = (u) => { w.__opened.push(String(u)); return {}; };
      w.fetch = (u) => { w.__netCalls.push(String(u)); return Promise.resolve({ ok: false, status: 429, json: () => Promise.resolve({ error: { message: 'quota exceeded' } }) }); };
      w.XMLHttpRequest = class { open() { } send() { } setRequestHeader() { } addEventListener() { } };
      w.localStorage.setItem('jisu-admin-session-v1', JSON.stringify({ role: 'admin', id: '7777', sid: 'levelup-20261222', device: 'desktop', at: Date.now() }));
      w.localStorage.setItem('jisu-commands-v1', JSON.stringify([
        { id: 'lv1', target: 'inbound', kind: 'instruction', text: '입고 자재 확인', at: '08:00', day: KST, completed: false, crew: '1조' },
        { id: 'lv2', target: 'outbound', kind: 'instruction', text: '출고 L1 18 TON', at: '09:00', day: KST, completed: true, crew: '1조' },
        { id: 'lv3', target: 'packaging', kind: 'instruction', text: '포장 10 LOT', at: '10:00', day: KST, completed: false, crew: '2조' },
        { id: 'lv4', target: 'pitch', kind: 'instruction', text: '피치 점검', at: '09:00', day: shiftYmd(-1), completed: true, crew: '3조' }
      ]));
      w.localStorage.setItem('jisu-memos-v1', JSON.stringify([{ id: 'lvm1', target: 'inbound', text: '바닥 물기 주의', at: '09:10', urgent: true, ack: false }]));
    }
  });
  await sleep(2400);
  sharedIndex = { w: dom.window, dom, errors };
  opened.push(sharedIndex);
  return sharedIndex;
}

async function loadKpi() {
  if (sharedKpi) return sharedKpi;
  const errors = [];
  const vc = new VirtualConsole();
  vc.on('jsdomError', e => { const m = String(e.message || e); if (!/Not implemented/.test(m)) errors.push(m.slice(0, 200)); });
  vc.on('error', (...a) => { const m = a.map(String).join(' '); if (!/Not implemented/.test(m)) errors.push(m.slice(0, 200)); });
  const dom = new JSDOM(kpiHtml, {
    url: 'https://jisu.test/POSCO-M/JISU/admin-kpi-kakao.html', runScripts: 'dangerously', pretendToBeVisual: true, virtualConsole: vc,
    beforeParse(w) {
      w.matchMedia = w.matchMedia || (() => ({ matches: false, addListener() { }, removeListener() { }, addEventListener() { }, removeEventListener() { } }));
      w.ResizeObserver = w.ResizeObserver || class { observe() { } unobserve() { } disconnect() { } };
      w.fetch = () => Promise.resolve({ ok: false, status: 0, json: () => Promise.resolve({}) });
    }
  });
  await sleep(1000);
  sharedKpi = { w: dom.window, dom, errors };
  opened.push(sharedKpi);
  return sharedKpi;
}

if (typeof test.after === 'function') test.after(async () => {
  opened.forEach(p => { try { p.w.__jisuClosed = true; } catch (_) { } try { quietWindow.stop(p.w); } catch (_) { } });
  await sleep(200);
  opened.forEach(p => { try { p.w.close(); } catch (_) { } });
});

/* 이 Node(18.4)에는 test.after 가 없어서, 7개 테스트가 모두 끝나면 열린 jsdom 창을 정리하고 종료한다 */
let __finished = 0, __failed = 0;
const __TOTAL = 7;
function runTest(name, fn) {
  test(name, async (t) => {
    try { await fn(t); }
    catch (e) { __failed += 1; throw e; }
    finally {
      __finished += 1;
      if (__finished >= __TOTAL) {
        setTimeout(() => {
          opened.forEach(p => { try { quietWindow.stop(p.w); } catch (_) { } try { p.w.close(); } catch (_) { } });
          process.exit(__failed > 0 ? 1 : 0);
        }, 400);
      }
    }
  });
}

const L = w => (t, d) => plain(w.jisuQuotaShield.localBatchItems(t, d || 'inbound'));
const P = w => (t, d) => plain(w.jisuBatchApi.parse(t, d || 'inbound')).map(g => ({
  date: g.date,
  items: (g.items || []).map(i => ({ target: i.target, kind: i.kind, text: i.text, urgent: !!i.urgent, tonText: i.tonText }))
}));

function assertNoNet(w) {
  const bad = (w.__netCalls || []).filter(u => /firebaseio|ntfy|api\/push/.test(u));
  assert.equal(bad.length, 0, '운영 DB·푸시로 나갔다: ' + JSON.stringify(bad.slice(0, 2)));
}

/* ─────────────── ① 정적 ─────────────── */
runTest('① 정적 — 4대 영역 구현 마커 · 인라인 스크립트 문법 0오류 · 스타일 중괄호 균형 · KPI 1~4조 라벨', () => {
  const must = [
    ['data-cdc-go="1"', '바로 확인하기 버튼'], ['바로 확인하기', '바로 확인하기 문구'],
    ['function jisuDailyCheckAction(plan){', '확인 동작 매핑'], ['function runDailyCheckAction(plan){', '확인 동작 실행'],
    ['window.jisuRunDailyCheckAction = runDailyCheckAction;', '확인 실행 공개'],
    ['\\[(?:전체\\s*)?공지(?:사항)?\\]', '메인 공지 정규식 전체공지 허용'],
    ['const SEARCH_DEBOUNCE_MS = 120;', '검색 디바운스 120ms'],
    ['if(opts.fromInput && panel.hidden === false && q === lastRenderQuery) return;', '검색 재렌더 가드'],
    ['window.jisuSearchStats = function(){', '검색 통계 훅'],
    ['#jisuNotifAsk.jisu-notif-inline{', '모바일 알림 알약 인라인 CSS'],
    ["pill.classList.add('jisu-notif-inline');", '모바일 알림 알약 사이드바 배치'],
    ['#jisuOfflineBanner{', '오프라인 배너 CSS'], ["el.id='jisuOfflineBanner';", '오프라인 배너 생성'],
    ['jisuOfflineRetry', '재연결 버튼'], ['DB 오프라인 · 재연결 중', '오프라인 배지 문구'], ['DB 재연결됨', '재연결 배지 문구'],
    ['window.jisuDbStatusPaint=paint;', '연결 상태 훅'],
    ['id="shiftCompletionSummary"', '교대별 완료율 요약 카드'],
    ['window.jisuShiftCompletionSummary = summarize;', '교대 완료율 집계 공개'],
    ['class="scs-kpi" href="./admin-kpi-kakao.html"', 'KPI 페이지 연결'],
    ['class="pf-kpi-link" id="pfKpiLink" href="./admin-kpi-kakao.html"', '실적 창 KPI 연결'],
    ['seen.add(dupKeyOf(rec.date, rec.target, rec.kind, rec.text));', '같은 배치 중복 차단'],
    ['partialFail', '일괄 저장 부분 실패 추적'], ['당일 반영 실패 ', '부분 실패 안내 문구'],
    ['if(!save(CKEY,cmds)){', 'apply 금일작업 저장 실패 가드']
  ];
  must.forEach(([needle, name]) => assert.ok(html.includes(needle), name + ' 이(가) 없다: ' + needle.slice(0, 70)));

  /* 2026-12-22 수뽕 님 "비서실장 말풍선에서 알려줘야지" — '오늘의 확인 1가지' 카드는 사이드바가 아니라
     비서실장 말풍선(#chiefBubble) 안 대화창(#cbMsgs) 맨 아래(bottom 고정)에 있고, 인사말 중복 줄은 없앴다. */
  const iBubble = html.indexOf('id="chiefBubble"');
  const iChips = html.indexOf('<div class="cb-chips">');
  const iMsgs = html.indexOf('<div class="cb-msgs" id="cbMsgs"');
  const iDaily = html.indexOf('id="chiefDailyCheck"');
  const iKey = html.indexOf('id="cbKeyBox"');
  assert.ok(iBubble > 0 && iChips > iBubble && iMsgs > iChips && iDaily > iMsgs && iKey > iDaily,
    '오늘의 확인 카드가 말풍선(#chiefBubble) 안 대화창(#cbMsgs) 안에 있지 않다: ' + JSON.stringify({ iBubble, iChips, iMsgs, iDaily, iKey }));
  assert.ok(/<div class="cb-msgs" id="cbMsgs"[^>]*>[\s\S]*?<div id="chiefDailyCheck"[^>]*><\/div>\s*<\/div>\s*<div class="cb-keybox"/.test(html),
    '#chiefDailyCheck 가 #cbMsgs 블록 안에 없다');
  const iSide = html.indexOf('id="cmdSide"');
  const iAsideEnd = html.indexOf('</aside>', iSide);
  assert.ok(iSide > 0 && iAsideEnd > iSide, '사이드바 경계를 찾지 못했다');
  assert.ok(!html.slice(iSide, iAsideEnd).includes('id="chiefDailyCheck"'), '사이드바에 #chiefDailyCheck 가 남아 있다');
  assert.ok(!html.slice(iSide, iAsideEnd).includes('chief-daily-check-css'), '사이드바에 오늘의 확인 카드 스타일이 남아 있다');
  assert.ok(!html.includes("extra += '<br>🗒️ '"), '인사말에 오늘의 확인 줄이 중복으로 남아 있다');
  assert.ok(html.includes('#jisuChiefBtn.has-cdc::after'), '비서실장 캐릭터 알림 점 스타일이 없다');
  assert.ok(html.includes('#chiefBubble.has-daily .cb-chips{display:none !important;}'), '좁은 PC에서 카드 표시 중 칩 숨김 규칙이 없다');

  /* KPI 페이지 — A조(주)~D조(야) 라벨 제거 · 실제 4조 2교대 명칭 */
  assert.ok(!/[ABCD]조\s*\([주야]\)/.test(kpiHtml), 'KPI 페이지에 A~D조 라벨이 남아 있다');
  assert.ok(kpiHtml.includes('const SHIFT_MULT = ['), 'SHIFT_MULT 없음');
  assert.ok(kpiHtml.includes('function currentShiftRows(nowMs, config) {'), 'currentShiftRows 없음');
  assert.ok(kpiHtml.includes('function crewLabelOf(crew, opDate, config) {'), 'crewLabelOf 없음');
  assert.ok(kpiHtml.includes('주주야야휴휴'), 'KPI 페이지 교대 패턴 표기 없음');
  ['1조', '2조', '3조', '4조'].forEach(c => assert.ok(kpiHtml.includes("id: '" + c + "'"), 'KPI 교대 목록에 ' + c + ' 없음'));

  /* 인라인 스크립트 전체 문법 + <style> 중괄호 균형 */
  [['JISU/index.html', html], ['JISU/admin-kpi-kakao.html', kpiHtml]].forEach(([name, src]) => {
    const re = /<script(?![^>]*\bsrc=)[^>]*>([\s\S]*?)<\/script>/gi;
    let m, scripts = 0;
    while ((m = re.exec(src))) {
      scripts += 1;
      new vm.Script(m[1], { filename: name + '#script' + scripts });
    }
    assert.ok(scripts >= 1, name + ' 인라인 스크립트 없음');
    const styles = [...src.matchAll(/<style[^>]*>([\s\S]*?)<\/style>/gi)];
    assert.ok(styles.length >= 1, name + ' 스타일 없음');
    styles.forEach((st, i) => {
      const open = (st[1].match(/{/g) || []).length, close = (st[1].match(/}/g) || []).length;
      assert.equal(open, close, name + ' style #' + (i + 1) + ' 중괄호 불균형 ' + open + '/' + close);
    });
  });
});

/* ─────────────── ② 일괄등록 파서 일관성 ─────────────── */
runTest('② 파서 일관성 — [전체공지] 메인/폴백 모두 전체 공지(*), 폴백 요일 범위 전개가 메인과 같은 날짜', async () => {
  const { w, errors } = await loadIndex();
  assert.deepEqual(errors, [], errors.join(' | '));
  const local = L(w), parse = P(w);

  /* [전체공지] · 【전체공지】 · (전체공지) · [전체 공지] — 메인 미리보기·폴백 모두 target '*' kind 'notice' */
  const notices = [
    ['[전체공지] 오늘 전체 교육', KST],
    ['【전체공지】 오늘 전체 교육', KST],
    ['(전체공지) 내일 점검', shiftYmd(1)],
    ['[전체 공지] 오늘 안전교육', KST]
  ];
  notices.forEach(([text, expDate]) => {
    const mp = parse(text);
    assert.equal(mp.length, 1, '메인 ' + text + ' → ' + JSON.stringify(mp));
    assert.equal(mp[0].date, expDate, '메인 ' + text + ' 날짜: ' + mp[0].date);
    assert.equal(mp[0].items[0].target, '*', '메인 ' + text + ' target: ' + JSON.stringify(mp[0].items[0]));
    assert.equal(mp[0].items[0].kind, 'notice', '메인 ' + text + ' kind: ' + JSON.stringify(mp[0].items[0]));
    const lc = local(text);
    assert.equal(lc.length, 1, '폴백 ' + text + ' → ' + JSON.stringify(lc));
    assert.equal(lc[0].target, '*', '폴백 ' + text + ' target: ' + JSON.stringify(lc[0]));
    assert.equal(lc[0].kind, 'notice', '폴백 ' + text + ' kind: ' + JSON.stringify(lc[0]));
  });

  /* 요일 범위(차주 화~목 · 금주 수~금 · 다다음주 월~수) — 폴백 localBatchItems 도 메인과 같은 날짜로 전개 */
  const cases = [
    ['차주 화~목 포장 2동 10 LOT', rangeYmd(nextWeek('화'), nextWeek('목')), 'packaging', /10 LOT/],
    ['금주 수~금 출고 L1 18 TON', rangeYmd(thisWeek('수'), thisWeek('금')), 'outbound:L1', /L1 18 TON/],
    ['다다음주 월~수 입고 PP 10톤', rangeYmd(nextWeek('월', 1), nextWeek('수', 1)), 'inbound', /PP 10 TON/]
  ];
  cases.forEach(([text, expDates, expTarget, expText]) => {
    const lc = local(text);
    assert.deepEqual(lc.map(x => x.date), expDates, '폴백 ' + text + ' 날짜 불일치: ' + JSON.stringify(lc.map(x => x.date)));
    assert.equal(lc.length, expDates.length, '폴백 ' + text + ' 건수: ' + lc.length);
    lc.forEach(x => {
      assert.equal(x.target, expTarget, '폴백 ' + text + ' target: ' + x.target);
      assert.match(x.text, expText, '폴백 ' + text + ' text: ' + x.text);
    });
    const mp = parse(text);
    assert.deepEqual(mp.map(g => g.date), expDates, '메인 ' + text + ' 날짜 불일치: ' + JSON.stringify(mp.map(g => g.date)));
    assert.deepEqual(mp.map(g => g.date), lc.map(x => x.date), '메인·폴백 날짜가 다르다: ' + text);
  });

  /* 단일 요일(차주 월요일) 기존 동작 유지 */
  const l1 = local('차주 월요일 출고 L1 18 TON');
  assert.equal(l1.length, 1); assert.equal(l1[0].date, nextWeek('월')); assert.equal(l1[0].target, 'outbound:L1');

  assertNoNet(w);
});

/* ─────────────── ③ 검색 디바운스·재렌더 가드 ─────────────── */
runTest('③ 검색 — 입력 디바운스(120ms) · 같은 검색어 재렌더 가드 동작', async () => {
  const { w, errors } = await loadIndex();
  assert.deepEqual(errors, [], errors.join(' | '));
  const d = w.document;
  const input = d.getElementById('hdrSearchInput'), panel = d.getElementById('hdrSearchPanel');
  const stats = () => plain(w.jisuSearchStats());
  assert.equal(stats().debounceMs, 120, '디바운스 120ms 가 아니다: ' + JSON.stringify(stats()));
  const before = stats().renders;
  input.value = '출고'; input.dispatchEvent(new w.Event('input', { bubbles: true }));
  await sleep(30);
  assert.equal(stats().renders, before, '30ms 만에 검색이 렌더됐다(디바운스 무동작)');
  assert.equal(panel.hidden, true, '디바운스 전에 패널이 열렸다');
  await sleep(170);
  assert.equal(stats().renders, before + 1, '디바운스 후 렌더 1회가 아니다: ' + JSON.stringify(stats()));
  assert.equal(panel.hidden, false, '검색 패널이 열리지 않았다');
  assert.ok(panel.querySelectorAll('.hdr-sr-item').length > 0, '검색 결과가 없다');
  assert.equal(stats().lastQuery, '출고');
  /* 같은 검색어(트림 동일)를 다시 입력해도 재렌더하지 않는다 */
  input.value = '출고 '; input.dispatchEvent(new w.Event('input', { bubbles: true }));
  await sleep(170);
  assert.equal(stats().renders, before + 1, '같은 검색어인데 재렌더했다: ' + JSON.stringify(stats()));
  /* 새 검색어는 다시 렌더 */
  input.value = '포장'; input.dispatchEvent(new w.Event('input', { bubbles: true }));
  await sleep(170);
  assert.equal(stats().renders, before + 2, '새 검색어가 렌더되지 않았다: ' + JSON.stringify(stats()));
  /* 지우기 → 초기화 */
  d.getElementById('hdrSearchClear').click();
  await sleep(50);
  assert.equal(input.value, '');
  assertNoNet(w);
});

/* ─────────────── ④ 비서실장 '바로 확인하기' ─────────────── */
runTest('④ 오늘의 확인 「바로 확인하기」 — 선정→동작 매핑과 실제 실행(구역·이월·관리자·4조2교대·특이사항·KPI)', async () => {
  const { w, errors } = await loadIndex();
  assert.deepEqual(errors, [], errors.join(' | '));
  const d = w.document;

  /* 카드는 비서실장 말풍선(#chiefBubble) 안에 있고 사이드바(#cmdSide)에는 없다 */
  const box = d.getElementById('chiefDailyCheck');
  assert.ok(box.closest('#chiefBubble'), '오늘의 확인 카드가 비서실장 말풍선 안에 없다');
  assert.ok(box.closest('#cbMsgs'), '오늘의 확인 카드가 말풍선 대화창(#cbMsgs) 안에 없다');
  assert.equal(box.closest('#cmdSide'), null, '오늘의 확인 카드가 아직 사이드바에 있다');
  assert.equal(d.querySelector('#cmdSide #chiefDailyCheck'), null, '사이드바에 #chiefDailyCheck 가 남아 있다');
  assert.ok(d.getElementById('jisuChiefBtn').classList.contains('has-cdc'), '확인 대기 중 비서실장 캐릭터 알림 점(has-cdc)이 없다');
  assert.equal(box.hidden, false, '오늘의 확인 카드가 보이지 않는다');
  const goBtn = box.querySelector('[data-cdc-go="1"]');
  assert.ok(goBtn && /바로 확인하기/.test(goBtn.textContent), '바로 확인하기 버튼이 없다');

  /* 말풍선을 처음 열면 인사말(.cb-msg)이 나오고, 카드는 대화창 맨 아래에 남는다
     (대화창 안에 카드가 먼저 들어 있어도 첫 열림을 놓치지 않는다) */
  assert.equal(d.querySelector('#cbMsgs .cb-msg'), null, '아직 말풍선을 열지 않았는데 메시지가 있다');
  d.getElementById('jisuChiefBtn').click();
  await sleep(250);
  assert.ok(d.getElementById('chiefBubble').classList.contains('is-open'), '말풍선이 열리지 않았다');
  assert.ok(d.querySelector('#cbMsgs .cb-msg'), '말풍선 첫 열림에 인사말이 나오지 않았다');
  assert.equal(d.querySelector('#cbMsgs').lastElementChild, box, '인사말 뒤에 카드가 마지막 줄로 오지 않았다');
  assert.ok(!/🗒️/.test(d.querySelector('#cbMsgs .cb-msg').textContent || ''), '인사말에 🗒️ 오늘의 확인 줄이 중복돼 있다');

  /* 선정 함수가 후보별 action 을 싣는다(5일 로테이션으로 모든 후보 확인) */
  const zones = [
    { zone: 'outbound', label: '출고', remaining: 1, items: [{ id: 'a', target: 'outbound', text: '출고 L1 18 TON', status: '이월', carried: true, carryCount: 4 }] },
    { zone: 'packaging', label: '포장', remaining: 1, items: [{ id: 'c', target: 'packaging', text: '포장 10 LOT', status: '완료', short: true, review: 'pending' }] }
  ];
  const full = {
    work: { total: 4, done: 1, remaining: 3, zones },
    memos: { unacked: 1, list: [{ urgent: true, ack: false }] }, photos: { unseen: 0 },
    pendingUsers: [{ name: '홍길동' }], tzPending: [{ id: 'r1' }],
    shift: { shiftDate: '2026-12-22', shift: 'day', workingCrews: ['1조'] }, unassignedWork: [{ id: 'u1', target: 'inbound' }]
  };
  const seen = {};
  for (let dd = 22; dd <= 26; dd += 1) {
    const p = w.jisuDailyCheckPlan(Object.assign({}, full, { day: '2026-12-' + dd }));
    const a = w.jisuDailyCheckAction(p);
    assert.ok(a && a.type, p.key + ' action 이 없다');
    seen[p.key] = a;
  }
  assert.equal(seen.carry_hot.type, 'carry');
  assert.equal(seen.carry_hot.zone, 'outbound');
  assert.equal(seen.review_pending.type, 'zone');
  assert.equal(seen.review_pending.zone, 'packaging');
  assert.deepEqual(plain(seen.approvals), { type: 'admin', tab: 'users' });
  assert.equal(seen.shift_zone.type, 'zone', '미완료 구역이 있으면 해당 구역으로 간다: ' + JSON.stringify(seen.shift_zone));
  assert.equal(seen.shift_zone.zone, 'outbound');
  assert.equal(seen.kpi_photo.type, 'memo', '긴급 미확인 특이사항이 있으면 특이사항 영역: ' + JSON.stringify(seen.kpi_photo));

  /* 조가 비면 4조 2교대 편성, 미완료 구역만 있으면 해당 구역, 아무 문제 없으면 KPI 페이지 */
  const noShift = w.jisuDailyCheckPlan({ day: '2026-12-22', work: { zones: [] }, shift: { workingCrews: [], shiftDate: '2026-12-22', shift: 'night' } });
  assert.equal(plain(w.jisuDailyCheckAction(noShift)).type, 'shift');
  const unassignedOnly = w.jisuDailyCheckPlan({ day: '2026-12-22', work: { zones: [] }, shift: { workingCrews: ['1조'], shiftDate: '2026-12-22', shift: 'day' }, unassignedWork: [{ id: 'u1', target: 'inbound' }] });
  assert.equal(unassignedOnly.key, 'shift_zone');
  assert.deepEqual(plain(w.jisuDailyCheckAction(unassignedOnly)), { type: 'zone', zone: 'inbound', reason: 'unassigned' });
  const onlyZone = w.jisuDailyCheckPlan({ day: '2026-12-22', work: { zones: [{ zone: 'inbound', label: '입고', remaining: 2, items: [] }] }, shift: { workingCrews: ['1조'], shiftDate: '2026-12-22', shift: 'day' } });
  assert.equal(w.jisuDailyCheckAction(onlyZone).type, 'zone');
  assert.equal(w.jisuDailyCheckAction(onlyZone).zone, 'inbound');
  const quietPlan = w.jisuDailyCheckPlan({ day: '2026-12-22', work: { total: 1, done: 1, zones: [] }, memos: { unacked: 0, list: [] }, photos: { unseen: 0 }, shift: { workingCrews: ['1조'], shiftDate: '2026-12-22', shift: 'day' } });
  assert.equal(quietPlan.key, 'kpi_photo');
  assert.equal(w.jisuDailyCheckAction(quietPlan).type, 'kpi');

  /* 실제 실행 */
  /* (1) 구역 */
  const rZone = w.jisuRunDailyCheckAction({ key: 'review_pending', action: { type: 'zone', zone: 'inbound', reason: 'review' } });
  await sleep(220);
  assert.equal(rZone, true);
  assert.ok(d.getElementById('hotspot-inbound').classList.contains('is-open'), '구역 카드가 열리지 않았다');
  /* (2) 이월 모달 */
  let carryCalled = 0; const origOpen = w.jisuOpenReview;
  w.jisuOpenReview = function () { carryCalled += 1; return origOpen.apply(this, arguments); };
  const rCarry = w.jisuRunDailyCheckAction({ key: 'carry_hot', action: { type: 'carry', zone: 'inbound' } });
  await sleep(120);
  assert.equal(rCarry, true); assert.equal(carryCalled, 1, '이월 모달(jisuOpenReview)이 열리지 않았다');
  w.jisuOpenReview = origOpen;
  const cm = d.getElementById('carryModal'); if (cm && !cm.hidden) { const cl = cm.querySelector('[data-rv-close]'); if (cl) cl.click(); }
  /* (3) 승인 대기 → #jgAdmin */
  const rAdmin = w.jisuRunDailyCheckAction({ key: 'approvals', action: { type: 'admin', tab: 'users' } });
  await sleep(260);
  assert.equal(rAdmin, true);
  assert.ok(d.getElementById('jgAdmin').classList.contains('on'), '#jgAdmin 이 열리지 않았다');
  assert.ok(d.querySelector('#jgAdmin [data-jg-tab="users"].on'), '가입 승인 탭이 아니다');
  /* (4) 4조 2교대 편성 → #jgAdmin + 4조 2교대 편성 섹션 펼침 */
  const rShift = w.jisuRunDailyCheckAction({ key: 'shift_zone', action: { type: 'shift', reason: 'no_crew' } });
  await sleep(420);
  assert.equal(rShift, true);
  const sd = d.querySelector('#jgAdmin .jg-shift-details');
  assert.ok(sd, '4조 2교대 편성 섹션이 없다');
  assert.equal(sd.open, true, '4조 2교대 편성 섹션이 펼쳐지지 않았다');
  assert.match(sd.querySelector('summary').textContent || '', /4조 2교대 편성/);
  try { w.JISU_LOGIN.closePanel(); } catch (_) { }
  await sleep(100);
  /* (5) 특이사항 영역 */
  const beforeOpen = w.__opened.length;
  const rMemo = w.jisuRunDailyCheckAction({ key: 'kpi_photo', action: { type: 'memo' } });
  await sleep(120);
  assert.equal(rMemo, true);
  const hm = d.querySelector('.home-memo');
  assert.ok(hm, '미확인 특이사항 영역(.home-memo)이 없다');
  assert.ok(hm.classList.contains('jisu-search-flash'), '특이사항 영역이 강조되지 않았다');
  assert.equal(w.__opened.length, beforeOpen, '특이사항 동작인데 KPI 창이 열렸다');
  /* (6) KPI 페이지 */
  const rKpi = w.jisuRunDailyCheckAction({ key: 'kpi_photo', action: { type: 'kpi', href: './admin-kpi-kakao.html' } });
  assert.equal(rKpi, true);
  assert.ok(w.__opened.some(u => /admin-kpi-kakao\.html/.test(u)), 'KPI 페이지가 열리지 않았다: ' + JSON.stringify(w.__opened));

  /* 확인 완료 → 말풍선 안 카드 숨김 + 당일 날짜 키 저장 + 캐릭터 점 제거 */
  box.querySelector('[data-cdc-done="1"]').click();
  assert.equal(box.hidden, true, '확인 완료를 눌러도 카드가 숨겨지지 않는다');
  assert.ok(w.localStorage.getItem('jisu-chief-daily-check-v1:' + KST), '당일 확인 완료 키가 저장되지 않았다');
  assert.equal(d.getElementById('jisuChiefBtn').classList.contains('has-cdc'), false, '확인 완료 후 캐릭터 점이 남아 있다');
  assertNoNet(w);
});

/* ─────────────── ⑤ 오프라인/재연결 배지·배너 ─────────────── */
runTest('⑤ 오프라인/RTDB 연결 상태 — 끊기면 상단 배너+재연결 버튼, 돌아오면 재연결됨 표시 후 숨김', async () => {
  const { w, errors } = await loadIndex();
  assert.deepEqual(errors, [], errors.join(' | '));
  const d = w.document;
  const badge = d.getElementById('jisuDbBadge');
  assert.equal(typeof w.jisuDbStatusPaint, 'function', '연결 상태 훅이 없다');
  const setOnline = v => { try { Object.defineProperty(w.navigator, 'onLine', { get: () => v, configurable: true }); } catch (_) { } };

  setOnline(true);
  w.jisuDbStatusPaint('off');
  const banner = d.getElementById('jisuOfflineBanner');
  assert.ok(banner, '오프라인 배너가 없다');
  assert.equal(banner.hidden, false, '오프라인인데 배너가 숨겨져 있다');
  assert.match(banner.textContent, /실시간 동기화 서버와 연결이 끊겼어요/);
  assert.ok(banner.querySelector('#jisuOfflineRetry'), '재연결 버튼이 없다');
  assert.match(badge.textContent, /DB 오프라인/);
  assert.equal(badge.style.display, 'inline-flex', '오프라인 배지가 보이지 않는다');
  assert.equal(banner.classList.contains('is-no-net'), false);

  /* 인터넷 자체가 끊긴 경우 */
  setOnline(false);
  w.jisuDbStatusPaint('off');
  assert.match(banner.textContent, /인터넷 연결이 끊겼어요/);
  assert.equal(banner.classList.contains('is-no-net'), true);
  assert.match(badge.textContent, /인터넷 끊김/);
  banner.querySelector('#jisuOfflineRetry').click();
  assert.match(banner.textContent, /인터넷 연결이 없어요/);

  /* 돌아오면: 배너 숨김 + 'DB 재연결됨' 잠깐 표시 */
  setOnline(true);
  w.jisuDbStatusPaint('on');
  assert.equal(banner.hidden, true, '연결이 돌아왔는데 배너가 남아 있다');
  assert.equal(badge.textContent, 'DB 재연결됨');
  assert.equal(badge.style.display, 'inline-flex');
  w.jisuDbStatusPaint('on');   /* 다음 on 상태(타이머 전)에는 유지, 타이머 후 숨김 */
  assert.equal(badge.style.display, 'inline-flex');
  await sleep(4300);
  assert.equal(badge.style.display, 'none', '재연결됨 배지가 계속 남아 있다');
  assertNoNet(w);
});

/* ─────────────── ⑥ 4조 2교대 교대별 완료율 + KPI 라벨 ─────────────── */
runTest('⑥ 4조 2교대 — 사이드바 오늘/어제 교대별 완료율 요약 · KPI 페이지 라벨이 core 와 일치', async () => {
  const { w, errors } = await loadIndex();
  assert.deepEqual(errors, [], errors.join(' | '));
  const d = w.document;
  assert.equal(typeof w.jisuShiftCompletionSummary, 'function', '교대 완료율 집계 훅이 없다');
  const sum = plain(w.jisuShiftCompletionSummary(KST));
  const c1 = sum.crews.find(c => c.crew === '1조'), c2 = sum.crews.find(c => c.crew === '2조');
  assert.equal(c1.total, 2, '1조 오늘 작업 수: ' + JSON.stringify(c1));
  assert.equal(c1.done, 1);
  assert.equal(c1.rate, 50);
  assert.equal(c2.total, 1); assert.equal(c2.done, 0); assert.equal(c2.rate, 0);
  /* 조별 상태 라벨이 lib/jisu-notify-core.js·JISU_SHIFT 와 같다 */
  ['1조', '2조', '3조', '4조'].forEach(cr => {
    const exp = core.crewShiftState(cr, KST).label;
    const got = sum.crews.find(c => c.crew === cr);
    assert.equal(got.state, exp, cr + ' 상태 라벨 불일치: ' + got.state + ' vs ' + exp);
  });
  const ySum = plain(w.jisuShiftCompletionSummary(shiftYmd(-1)));
  const c3 = ySum.crews.find(c => c.crew === '3조');
  assert.equal(c3.total, 1); assert.equal(c3.done, 1); assert.equal(c3.rate, 100);

  /* 사이드바 카드 DOM + KPI 링크 */
  w.jisuShiftCompletionRender();
  const card = d.getElementById('shiftCompletionSummary');
  assert.equal(card.hidden, false, '교대별 완료율 요약이 숨겨져 있다');
  const todayTxt = card.querySelector('[data-scs-day="today"]').textContent;
  assert.match(todayTxt, /1조\([주야휴]\d\) 1\/2 50%/);
  assert.match(todayTxt, /2조\([주야휴]\d\) 0\/1 0%/);
  const yestTxt = card.querySelector('[data-scs-day="yesterday"]').textContent;
  assert.match(yestTxt, /3조\([주야휴]\d\) 1\/1 100%/);
  const kpiLink = card.querySelector('a.scs-kpi');
  assert.ok(kpiLink && kpiLink.getAttribute('href') === './admin-kpi-kakao.html', '사이드바 KPI 링크가 없다');
  assert.equal(kpiLink.getAttribute('target'), '_blank');

  /* KPI 페이지 — 필터 옵션·차트 라벨·행 라벨이 core 와 같은 '1조 (주1)' 형식 */
  const kp = await loadKpi();
  assert.deepEqual(kp.errors, [], kp.errors.join(' | '));
  const kw = kp.w;
  const api = kw.KPI_ADMIN_API;
  assert.ok(api, 'KPI_ADMIN_API 없음');
  const bucket = api.getShiftBucket();
  const expRows = ['1조', '2조', '3조', '4조'].map(cr => cr + ' (' + core.crewShiftState(cr, bucket.opDate).label + ')');
  const rows = api.currentShiftRows();
  assert.deepEqual(plain(rows.map(r => r.id)), ['1조', '2조', '3조', '4조']);
  assert.deepEqual(plain(rows.map(r => r.label)), expRows, 'KPI 행 라벨이 core 와 다르다: ' + JSON.stringify(rows));
  const opts = [...kw.document.querySelectorAll('#filter-shift option')].map(o => [o.value, o.textContent]);
  assert.deepEqual(opts, [['ALL', '전체 교대'], ['1조', expRows[0]], ['2조', expRows[1]], ['3조', expRows[2]], ['4조', expRows[3]]]);
  const metrics = api.computeMetrics();
  assert.equal(metrics.live, false);
  assert.deepEqual(plain(metrics.shiftLabels), expRows, 'KPI 시뮬레이션 차트 라벨: ' + JSON.stringify(metrics.shiftLabels));
  assert.equal(metrics.shiftData.length, 4);
  assert.ok(metrics.shiftData.every(v => Number(v) > 0), '시뮬레이션 교대별 데이터 없음');
  assert.match(kw.document.getElementById('shift-sub').textContent, /주주야야휴휴/);
  assert.ok(!/A조|B조|C조|D조/.test(kw.document.body.textContent), 'KPI 화면에 A~D조 라벨 잔재');
  /* 교대 필터 선택 시 시뮬레이션 계산이 해당 조로 동작 */
  kw.document.getElementById('filter-shift').value = '1조';
  kw.document.getElementById('filter-shift').dispatchEvent(new kw.Event('change', { bubbles: true }));
  assert.equal(api.state.shift, '1조');
  kw.document.getElementById('filter-shift').value = 'ALL';
  kw.document.getElementById('filter-shift').dispatchEvent(new kw.Event('change', { bubbles: true }));
  assertNoNet(w);
});

/* ─────────────── ⑦ saveParsedBatch 중복 방어·부분 실패 ─────────────── */
runTest('⑦ 일괄 저장 — 기본은 반복 줄 유지 · dedupeWithinBatch 중복 필터 · 당일 반영 실패 시 안내+예약 보관', async () => {
  const { w, errors } = await loadIndex();
  assert.deepEqual(errors, [], errors.join(' | '));
  const d = w.document;
  const fut = shiftYmd(5);

  /* 기본(현장 규칙 12-07): 같은 붙여넣기 안의 반복 줄은 서로 다른 작업이므로 모두 저장 */
  const rKeep = plain(w.jisuBatchApi.save([{ date: fut, items: [
    { target: 'inbound', kind: 'instruction', text: '레벨업 반복줄시험 5 EA' },
    { target: 'inbound', kind: 'instruction', text: '레벨업 반복줄시험 5 EA' }
  ] }], { skipPastConfirm: true }));
  assert.equal(rKeep.ok, true); assert.equal(rKeep.addedCount, 2, '현장 반복 줄 규칙이 깨졌다: ' + JSON.stringify(rKeep));
  assert.equal(rKeep.dupCount, 0);

  /* 방어 옵션(dedupeWithinBatch:true): 같은 날짜·구역·내용이 배치 안에 두 번 → 1건만 저장(dup 1) */
  const rDup = plain(w.jisuBatchApi.save([{ date: shiftYmd(7), items: [
    { target: 'inbound', kind: 'instruction', text: '레벨업 중복시험 5 EA' },
    { target: 'inbound', kind: 'instruction', text: '레벨업 중복시험 5 EA' }
  ] }], { skipPastConfirm: true, dedupeWithinBatch: true }));
  assert.equal(rDup.ok, true); assert.equal(rDup.addedCount, 1, '같은 배치 중복이 걸러지지 않았다: ' + JSON.stringify(rDup));
  assert.equal(rDup.dupCount, 1);
  const sch1 = JSON.parse(w.localStorage.getItem('jisu-schedule-v1') || '[]');
  assert.equal(sch1.filter(x => x.text === '레벨업 중복시험 5 EA').length, 1);

  /* 같은 글자라도 날짜가 다르면(매일 반복) 둘 다 저장 */
  const rRep = plain(w.jisuBatchApi.save([
    { date: fut, items: [{ target: 'inbound', kind: 'instruction', text: '레벨업 반복시험 1 EA' }] },
    { date: shiftYmd(6), items: [{ target: 'inbound', kind: 'instruction', text: '레벨업 반복시험 1 EA' }] }
  ], { skipPastConfirm: true }));
  assert.equal(rRep.ok, true, JSON.stringify(rRep));
  assert.equal(rRep.addedCount, 2, '날짜가 다른 반복 작업이 합쳐졌다: ' + JSON.stringify(rRep));
  assert.equal(rRep.dupCount, 0);

  /* 오늘 항목 저장 중 금일작업(CKEY) 저장이 한 번 실패 → 부분 실패 안내 + 예약은 미적용으로 보관 */
  let thrown = 0;
  const proto = w.Storage.prototype;
  const origSet = proto.setItem;
  proto.setItem = function (key, val) {
    if (key === 'jisu-commands-v1' && thrown === 0) { thrown += 1; throw new Error('quota-test'); }
    return origSet.call(this, key, val);
  };
  let rPart;
  try {
    rPart = plain(w.jisuBatchApi.save([{ date: KST, items: [{ target: 'inbound', kind: 'instruction', text: '레벨업 부분실패 3 EA' }] }], { skipPastConfirm: true }));
  } finally {
    proto.setItem = origSet;
  }
  assert.ok(thrown >= 1, '테스트용 저장 실패가 유발되지 않았다');
  assert.equal(rPart.ok, false, '부분 실패인데 ok:true: ' + JSON.stringify(rPart));
  assert.equal(rPart.partialFail, 1, 'partialFail 카운트: ' + JSON.stringify(rPart));
  assert.equal(rPart.reason, 'partial');
  const sch2 = JSON.parse(w.localStorage.getItem('jisu-schedule-v1') || '[]');
  const left = sch2.filter(x => x.text === '레벨업 부분실패 3 EA');
  assert.equal(left.length, 1);
  assert.ok(!left[0].applied, '금일작업 저장 실패인데 예약이 적용됨으로 남았다(유령 등록)');
  assert.match(d.getElementById('czMsg').textContent, /당일 반영 실패 1건\(달력 예약에 보관\)/);
  const toast = d.getElementById('jisuBatchToast');
  assert.ok(toast && /당일 반영 실패 1건/.test(toast.textContent), '부분 실패 토스트가 없다');
  assert.match(toast.style.cssText, /rgba\(\s*248\s*,\s*113\s*,\s*113/, '부분 실패 토스트가 오류 색이 아니다: ' + toast.style.cssText);
  const cmds = JSON.parse(w.localStorage.getItem('jisu-commands-v1') || '[]');
  assert.ok(!cmds.some(x => x.text === '레벨업 부분실패 3 EA'), '저장에 실패했는데 금일작업에 들어갔다');

  /* 원상 복구 후 다시 반영되면 예약이 적용됨으로 넘어간다 */
  w.jisuCmdRender = w.jisuCmdRender;   /* no-op */
  const origNtfy = w.jisuSendNtfy; let pushCalls = 0;
  w.jisuSendNtfy = function () { pushCalls += 1; };   /* 실제 푸시 대신 호출만 기록 */
  let applied;
  try { applied = w.jisuApplySchedules && w.jisuApplySchedules(KST, { immediateToday: true }); }
  finally { w.jisuSendNtfy = origNtfy; }
  assert.equal(applied, true, '재시도 반영 실패');
  const sch3 = JSON.parse(w.localStorage.getItem('jisu-schedule-v1') || '[]');
  assert.ok(sch3.filter(x => x.text === '레벨업 부분실패 3 EA').every(x => x.applied), '재시도 뒤에도 예약이 미적용이다');
  assertNoNet(w);
});
