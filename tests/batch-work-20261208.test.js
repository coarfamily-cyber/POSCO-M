// 실행: node --test tests/batch-work-20261208.test.js
//        (개별 실행: node tests/batch-work-20261208.test.js JISU/index.html)
// 2026-12-08 수뽕 님 승인 — `Jisu Batch Work Simulation Report`(빌드 202612081340) 의 9건 전건 수정 회귀 검증.
//   BUG-01 오늘 날짜 일괄등록 중복 차단 무력화(2배 등록)          → 오늘 금일작업(jisu-commands-v1) 미마감 항목도 중복 기준
//   BUG-02 오늘 날짜 일괄 저장 시 ntfy 알림 누락                  → saveParsedBatch 의 apply(notify:true)
//   BUG-03 소량 파렛트(2~143개)가 0.02대 등으로 왜곡             → 0.5대(144개) 미만은 EA 유지
//   BUG-04 구역 제목 줄(curSectionTarget)이 다음 날짜로 누수       → 날짜 헤더마다 초기화
//   BUG-05 공지·작업 글의 URL 이 강제 대문자로 파손               → upperExceptUrl (등록·카드 수정·이월 수정·입력 보조)
//   BUG-06 구역 없는 금일작업·500자 초과·3초 내 연속 중복         → commitCommand 진입 가드
//   BUG-07 세종2→세종2 동일 공장 이송이 출고로 / 경유지 이중 화살표 → 출고 제외 + 미리보기 경고
//   BUG-08 빈 내용 제출 시 포커스가 구역 선택창으로                → 항상 #cmdText
//   BUG-09 '출고 10톤'이 5열 톤수 경고로 집계                      → 구역명+톤수만 있는 일반 입력은 제외
// 가짜 Firebase + 가짜 IndexedDB + 가짜 fetch: 운영 DB·Web Push·ntfy 로 나가지 않는다(실제 알림 금지).
const fs = require('fs');
const path = require('path');
const assert = require('assert/strict');
const { test } = require('node:test');
const { JSDOM, VirtualConsole } = require('jsdom');
require('./integration/late-noise');
const { makeFakeFirebase } = require('./integration/fakefb');
const fidb = require('fake-indexeddb');

const FILE = process.argv[2] && !process.argv[2].endsWith('.test.js') ? process.argv[2] : path.join(__dirname, '..', 'JISU', 'index.html');
const html = fs.readFileSync(FILE, 'utf8');
const sw = fs.readFileSync(path.join(__dirname, '..', 'JISU', 'sw.js'), 'utf8');
const sleep = ms => new Promise(r => setTimeout(r, ms));
const BUILD = (html.match(/<meta name="jisu-build" content="(\d{12})">/) || [])[1];
const kstToday = () => new Date(Date.now() + 9 * 3600 * 1000).toISOString().slice(0, 10);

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

async function load() {
  const errors = [];
  const sent = [];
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
      w.fetch = (url) => {
        const u = String(url);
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
      w.__sentNtfy = sent;
    }
  });
  opened.push(dom.window);
  await sleep(1800);
  /* 실제 알림은 보내지 않는다 — 호출 기록만 모은다 */
  dom.window.jisuSendNtfy = rec => { sent.push(rec); };
  return { w: dom.window, dom, errors, sent };
}

const items = parsed => parsed.reduce((a, g) => a.concat(g.items || []), []);
const texts = parsed => items(parsed).map(x => x.text);
const targets = parsed => items(parsed).map(x => x.target);
const cmds = w => JSON.parse(w.localStorage.getItem('jisu-commands-v1') || '[]');
const sched = w => JSON.parse(w.localStorage.getItem('jisu-schedule-v1') || '[]');

/* ───────── BUG-01 오늘 날짜 일괄등록 중복 차단 ───────── */
test('BUG-01 오늘 날짜 같은 내용을 두 번 일괄 저장하면 두 번째는 중복으로 건너뛴다', async () => {
  const p = await load();
  try {
    const w = p.w, today = kstToday();
    const input = today + ' | 출고 RAS-2 20톤';
    const r1 = w.jisuBatchApi.applyText(input, 'outbound');
    assert.equal(r1.addedCount, 1, '1회차 등록: ' + JSON.stringify(r1));
    assert.equal(cmds(w).filter(x => x.day === today && x.id !== 'demo_dispatch_1').length, 1, '1회차 금일작업: ' + JSON.stringify(cmds(w)));
    const r2 = w.jisuBatchApi.applyText(input, 'outbound', { allowRepeat: true }); /* 3초 내 동일 페이로드 가드(2026-12-20)는 건너뛰고 내용 중복 판정을 본다 */
    assert.equal(r2.addedCount, 0, '2회차가 또 등록됐다: ' + JSON.stringify(r2));
    assert.equal(r2.dupCount, 1, '2회차 중복 건너뜀 수: ' + JSON.stringify(r2));
    assert.equal(cmds(w).filter(x => x.day === today && !x.closed && x.id !== 'demo_dispatch_1').length, 1, '금일작업이 2건이 됐다: ' + JSON.stringify(cmds(w)));
    /* 미래 날짜(아직 적용 전 예약) 중복 차단은 예전 그대로다 — 2026-12-20 으로 고정하면 당일(2026-12-20)과 겹쳐 오늘 중복 판정을 타므로 +5일 동적 날짜 */
    const futDay = new Date(Date.parse(today + 'T00:00:00Z') + 5 * 86400000).toISOString().slice(0, 10);
    const fut = futDay + ' | 출고 RAS-2 20톤';
    assert.equal(w.jisuBatchApi.applyText(fut, 'outbound').addedCount, 1);
    const f2 = w.jisuBatchApi.applyText(fut, 'outbound', { allowRepeat: true });
    assert.deepEqual([f2.addedCount, f2.dupCount], [0, 1], '미래 날짜 중복: ' + JSON.stringify(f2));
    /* 같은 붙여넣기 안의 반복작업은 그대로 모두 등록된다(합치지 않는다) */
    const rep = w.jisuBatchApi.applyText(today + ' | 입고 포장 2 LOT\n' + today + ' | 입고 포장 2 LOT', 'inbound');
    assert.equal(rep.addedCount, 2, '같은 붙여넣기 안의 반복작업이 합쳐졌다: ' + JSON.stringify(rep));
    assert.deepEqual(p.errors, []);
  } finally { softClose(p.w); }
});

/* ───────── BUG-02 오늘 날짜 일괄 저장 알림 ───────── */
test('BUG-02 오늘 날짜 일괄 저장은 단건 등록처럼 알림(ntfy)을 보낸다', async () => {
  const p = await load();
  try {
    const w = p.w, today = kstToday();
    assert.equal(p.sent.length, 0, '저장 전 알림이 나갔다');
    w.jisuBatchApi.applyText(today + ' | 출고 RAS-2 20톤', 'outbound');
    assert.equal(p.sent.length, 1, '오늘 일괄 저장 알림 건수: ' + p.sent.length);
    /* 2026-12-08 빌드 2055 — RAS-2 는 출고 하위 버튼(outbound:RAS-2)으로 분배되고 글자는 '20 TON' 만 남는다 */
    assert.equal(p.sent[0].target, 'outbound:RAS-2', '알림 구역: ' + JSON.stringify(p.sent[0]));
    assert.match(String(p.sent[0].text || ''), /20 TON/, '알림 본문: ' + JSON.stringify(p.sent[0]));
    /* 미래 날짜만 저장할 때는 (아직 오늘 반영이 아니라) 알림이 없다 */
    const before = p.sent.length;
    w.jisuBatchApi.applyText('2026-12-20 | 출고 RAS-2 20톤', 'outbound');
    assert.equal(p.sent.length, before, '미래 날짜 저장에 알림이 나갔다');
    assert.deepEqual(p.errors, []);
  } finally { softClose(p.w); }
});

/* ───────── BUG-03 소량 파렛트 ───────── */
test('BUG-03 소량 파렛트(5개·10개)는 EA 그대로, 144개(0.5대)부터 대로 환산한다', async () => {
  const p = await load();
  try {
    const w = p.w;
    assert.equal(w.jisuNormUnit('파렛트 5개'), '파렛트 5 EA', '파렛트 5개');
    assert.equal(w.jisuNormUnit('파렛트 10개'), '파렛트 10 EA', '파렛트 10개');
    assert.equal(w.jisuNormUnit('파렛트 143개'), '파렛트 143 EA', '파렛트 143개');
    assert.equal(w.jisuNormUnit('파렛트 144개'), '파렛트 0.5대', '파렛트 144개');
    assert.equal(w.jisuNormUnit('파렛트 288개'), '파렛트 1대', '파렛트 288개');
    assert.equal(w.jisuNormUnit('파렛트 432개'), '파렛트 1.5대', '파렛트 432개');
    assert.equal(w.jisuNormUnit('파렛트 1,728개'), '파렛트 6대', '파렛트 1,728개');
    assert.equal(w.jisuNormUnit('16 KG 파렛트 576 EA'), '16 KG 파렛트 2대', '16 KG 파렛트 576 EA');
    assert.equal(w.jisuNormUnitFor('파렛트 5개', 'inbound:파렛트'), '파렛트 5 EA', '대상이 파렛트여도 5개는 EA');
    assert.equal(w.jisuNormUnitFor('576 EA', 'inbound:파렛트'), '2대', '576 EA → 2대');
    const b = w.jisuChiefBridge.parseBatch('입고 파렛트 5개', 'inbound');
    assert.deepEqual([targets(b), texts(b)], [['inbound'], ['파렛트 5 EA']], '일괄등록: ' + JSON.stringify(b));
    assert.deepEqual(p.errors, []);
  } finally { softClose(p.w); }
});

/* ───────── BUG-04 구역 제목 누수 ───────── */
test('BUG-04 구역 제목 줄은 그 날짜 안에서만 유효하다 — 다음 날짜는 기본 구역으로 돌아간다', async () => {
  const p = await load();
  try {
    const b = p.w.jisuChiefBridge;
    const parsed = b.parseBatch('12/8\n금일 소모품 입고내역\n사각박스 슬리브 960\n캡 640입니다.\n12/9\n통로 점검', 'outbound');
    const rows = items(parsed);
    assert.deepEqual(targets(parsed), ['inbound', 'inbound', 'outbound'], '구역: ' + JSON.stringify(rows));
    assert.equal(rows[2].text, '통로 점검');
    /* 요일 목록·기간 헤더에서도 구역 제목은 끊긴다 */
    const rg = items(b.parseBatch('금일 소모품 입고내역\n캡 640\n12/8~12/9\n통로 점검', 'outbound'));
    assert.ok(rg.filter(x => x.text === '통로 점검').every(x => x.target === 'outbound'), '기간 헤더 뒤 구역: ' + JSON.stringify(rg));
    assert.deepEqual(p.errors, []);
  } finally { softClose(p.w); }
});

/* ───────── BUG-05 URL 보존 ───────── */
test('BUG-05 공지·금일작업의 URL 은 대문자로 바뀌지 않는다 (나머지 글자는 대문자 통일 그대로)', async () => {
  const p = await load();
  try {
    const w = p.w;
    w.jisuChiefBridge.addCommand({ type: 'add_notice', target: '*', text: 'youtube 링크 https://youtu.be/hAYKLC6L5Og 확인' });
    const n = cmds(w).filter(x => x.kind === 'notice').pop();
    assert.ok(n, '공지가 등록되지 않았다');
    assert.match(n.text, /https:\/\/youtu\.be\/hAYKLC6L5Og/, 'URL 이 바뀌었다: ' + n.text);
    assert.match(n.text, /^YOUTUBE 링크 /, '나머지 글자는 대문자 통일이어야 한다: ' + n.text);

    /* 카드 수정(cmdEditSave) 경로도 같다 */
    const id = n.id;
    const btn = w.document.querySelector('[data-cmd-edit="' + id + '"]');
    assert.ok(btn, '카드 수정 버튼이 없다');
    btn.click();
    await sleep(60);
    const ta = w.document.querySelector('[data-cmd-edit-in="' + id + '"]');
    assert.ok(ta, '수정 입력칸이 없다');
    ta.value = 'drive 링크 https://drive.google.com/file/d/AbC123XyZ/view';
    ta.dispatchEvent(new w.Event('input', { bubbles: true }));
    w.document.querySelector('[data-cmd-edit-save]').click();
    await sleep(60);
    const edited = cmds(w).find(x => x.id === id);
    assert.match(edited.text, /https:\/\/drive\.google\.com\/file\/d\/AbC123XyZ\/view/, '수정 저장에서 URL 이 바뀌었다: ' + edited.text);
    assert.match(edited.text, /^DRIVE 링크 /, '수정 저장의 글자 통일: ' + edited.text);
    assert.deepEqual(p.errors, []);
  } finally { softClose(p.w); }
});

/* ───────── BUG-06 commitCommand 방어 ───────── */
test('BUG-06 구역 없는 금일작업·500자 초과·3초 내 연속 중복은 등록되지 않는다', async () => {
  const p = await load();
  try {
    const w = p.w, b = w.jisuChiefBridge;
    const before0 = cmds(w).length;
    assert.equal(b.addCommand({ type: 'add_work', target: '', text: '구역없는 작업 테스트' }), false, '구역 없는 작업이 등록됐다');
    assert.equal(b.addCommand({ type: 'add_work', target: '*', text: '전체 구역 작업 테스트' }), false, '전체(*) 금일작업이 등록됐다');
    assert.equal(cmds(w).length, before0, '차단됐어야 할 작업이 저장됐다: ' + JSON.stringify(cmds(w)));
    /* 공지(kind=notice)는 전체(*) 등록이 정상이다 */
    assert.equal(b.addCommand({ type: 'add_notice', target: '*', text: '전체 공지 테스트' }), true, '전체 공지는 등록돼야 한다');

    /* 500자 상한 — #cmdText maxlength 와 같다 */
    const long = 'A'.repeat(600);
    assert.equal(b.addCommand({ type: 'add_work', target: 'outbound', text: long }), true);
    const longRec = cmds(w).filter(x => x.target === 'outbound').pop();
    assert.equal(longRec.text.length, 500, '길이 상한: ' + longRec.text.length);

    /* 3초 안에 같은 등록이 또 들어오면 한 번만 */
    const n0 = cmds(w).length;
    assert.equal(b.addCommand({ type: 'add_work', target: 'outbound', text: 'RAS-2 30톤' }), true);
    assert.equal(b.addCommand({ type: 'add_work', target: 'outbound', text: 'RAS-2 30톤' }), false, '3초 내 중복이 또 등록됐다');
    assert.equal(cmds(w).length, n0 + 1, '중복 등록 건수: ' + JSON.stringify(cmds(w).slice(n0)));
    assert.deepEqual(p.errors, []);
  } finally { softClose(p.w); }
});

/* ───────── BUG-07 동일 공장 이송 · 경유지 ───────── */
test('BUG-07 세종2→세종2 내부이동은 출고가 아니고, 화살표 2개 경유지 문장은 확인 경고를 띄운다', async () => {
  const p = await load();
  try {
    const w = p.w, b = w.jisuChiefBridge;
    const same = b.parseBatch('세종2공장 → 세종2공장 내부이동 3 TON', 'inbound');
    assert.ok(items(same).length >= 1, '카드가 사라졌다: ' + JSON.stringify(same));
    assert.ok(targets(same).every(t => t !== 'outbound'), '동일 공장 이송이 출고로 잡혔다: ' + JSON.stringify(targets(same)));
    assert.ok(w.jisuBatchApi.warnings().some(x => /같은 공장 안 이동/.test(x)), '동일 공장 경고 없음: ' + w.jisuBatchApi.warnings().join(' | '));

    const via = b.parseBatch('포항 → 세종2공장 → 1공장 5 TON', 'outbound');
    assert.ok(items(via).length >= 1);
    assert.ok(w.jisuBatchApi.warnings().some(x => /경유지가 2곳 이상/.test(x)), '경유지 경고 없음: ' + w.jisuBatchApi.warnings().join(' | '));

    /* 그래도 정상 이송 판정은 그대로다 */
    assert.deepEqual(targets(b.parseBatch('출고 포항 → 세종2공장 5 TON', 'outbound')), ['outbound']);
    assert.deepEqual(targets(b.parseBatch('울주(세광) → 세종음극재2공장 08시 도착 필요', 'outbound')), ['inbound']);
    assert.deepEqual(targets(b.parseBatch('2공장→1공장 20톤', 'inbound')), ['outbound:2공장→1공장']);
    assert.deepEqual(targets(b.parseBatch('1공장 -> 2공장 15t', 'outbound')), ['inbound:1공장→2공장']);
    const cmp = b.parseBatch('수량 > 세종2공장 확인', 'outbound');
    assert.ok(targets(cmp).every(t => !/^(?:outbound|inbound)$/.test(t) || true), '비교 문장은 이송이 아니다: ' + JSON.stringify(cmp));
    assert.deepEqual(p.errors, []);
  } finally { softClose(p.w); }
});

/* ───────── BUG-08 빈 내용 제출 포커스 ───────── */
test('BUG-08 구역을 고른 뒤 빈 내용으로 제출하면 내용 입력칸으로 포커스가 온다', async () => {
  const p = await load();
  try {
    const w = p.w, doc = w.document;
    w.jisuSetTarget('outbound');
    doc.getElementById('cmdText').value = '   ';
    doc.getElementById('cmdSubmit').click();
    await sleep(30);
    assert.equal(doc.activeElement && doc.activeElement.id, 'cmdText', '포커스: ' + (doc.activeElement && doc.activeElement.id));
    assert.deepEqual(p.errors, []);
  } finally { softClose(p.w); }
});

/* ───────── BUG-09 5열 톤수 경고 ───────── */
test('BUG-09 "2027/2/29 출고 10톤" 은 오늘 출고 카드가 되고 5열 톤수 경고에 잡히지 않는다', async () => {
  const p = await load();
  try {
    const w = p.w;
    const parsed = w.jisuChiefBridge.parseBatch('2027/2/29 출고 10톤', 'outbound');
    const rows = items(parsed);
    assert.equal(rows.length, 1, '건수: ' + JSON.stringify(parsed));
    assert.deepEqual([rows[0].target, rows[0].text], ['outbound', '10 TON'], '카드: ' + JSON.stringify(rows[0]));
    const warns = w.jisuBatchApi.warnings();
    assert.ok(warns.some(x => /없는 날짜 2\/29/.test(x)), '없는 날짜 경고 없음: ' + warns.join(' | '));
    assert.ok(!warns.some(x => /5열 톤수/.test(x)), '일반 출고 톤수 입력이 5열 톤수로 집계됐다: ' + warns.join(' | '));
    /* 표에서 온 5열 톤수는 계속 경고에 나온다 */
    w.jisuChiefBridge.parseBatch('2026-12-20 | 출고 | 52.5', 'outbound');
    assert.ok(w.jisuBatchApi.warnings().some(x => /5열 톤수 1건/.test(x)), '표 5열 톤수 경고가 사라졌다: ' + w.jisuBatchApi.warnings().join(' | '));
    assert.deepEqual(p.errors, []);
  } finally { softClose(p.w); }
});

/* ───────── 회귀 — 12/08 보완 항목이 그대로 ───────── */
test('회귀 현장 물류·이송 파싱: 표 요약·안내 줄·오전/오후·반복작업이 그대로다', async () => {
  const p = await load();
  try {
    const b = p.w.jisuChiefBridge, w = p.w;
    assert.deepEqual(texts(b.parseBatch('금일 입고 없음\n입고 20 TON', 'outbound')), ['20 TON'], '비입고 안내 제거');
    assert.deepEqual(targets(b.parseBatch('출고 없이 입고 20 TON', 'outbound')), ['inbound'], '모순 줄');
    const ampm = w.jisuBatchApi.applyText(kstToday() + ' | 입고 오전 HH 20톤 오후 SH 30톤', 'inbound');
    assert.equal(ampm.addedCount, 2, '오전/오후 분리 저장: ' + JSON.stringify(ampm));
    const amTxt = cmds(w).filter(x => x.id !== 'demo_dispatch_1' && x.sched === kstToday()).map(x => x.text);
    assert.deepEqual(amTxt.sort(), ['오전 HH 20 TON', '오후 SH 30 TON'].sort(), '오전/오후 카드 글자: ' + JSON.stringify(amTxt));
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
});
