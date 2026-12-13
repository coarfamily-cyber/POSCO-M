// 실행: NODE_PATH=<jsdom 설치 경로> node --test tests/batch-non-inout-20261201.test.js
//        (개별 실행: NODE_PATH=<jsdom 설치 경로> node tests/batch-non-inout-20261201.test.js JISU/index.html)
// 2026-12-01 수뽕 님 승인 — 일괄등록 선택 등록 개선 3가지 회귀.
//   ① 비입고/비출고 안내 줄("… 입고 없을 예정입니다.")은 바로 위 날짜 작업으로 잡히지 않는다 (숫자·단위가 있어도)
//   ② 미리보기에서 지난 날짜 항목을 모두 체크 해제하면 '지난 날짜(0건)' 확인창이 뜨지 않는다
//   ③ 체크박스 18px · 항목 글자를 눌러도 체크가 토글된다(구역 select·체크박스는 이중 토글 없음)
// 가짜 Firebase + 가짜 IndexedDB + fetch 차단: 운영 DB·Web Push·ntfy 로 나가지 않는다(실제 알림 금지).
const fs = require('fs');
const path = require('path');
const assert = require('assert/strict');
const { test } = require('node:test');
const { JSDOM, VirtualConsole } = require('jsdom');
require('./integration/late-noise');   /* 닫힌 창의 잔여 타이머 오류는 앱 결함이 아니다 (2026-12-14) */
const { makeFakeFirebase } = require('./integration/fakefb');
const fidb = require('fake-indexeddb');

const FILE = process.argv[2] && !process.argv[2].endsWith('.test.js') ? process.argv[2] : path.join(__dirname, '..', 'JISU', 'index.html');
const html = fs.readFileSync(FILE, 'utf8');
const sleep = ms => new Promise(r => setTimeout(r, ms));
const kstToday = () => new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Seoul', year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date());
const TODAY = kstToday();
const Y = Number(TODAY.slice(0, 4));
/* 예전에는 11/30·12/1·12/2·12/3·12/9 로 날짜를 박아 두어 2026-12-02 이후 '지난 날짜' 건수가 달라졌다.
   오늘을 기준으로 하루 전·오늘·내일·모레·8일 뒤를 써서 언제 돌려도 같은 뜻이 되게 한다. */
function dayShift(n) {
  const t = new Date(TODAY + 'T00:00:00+09:00');
  t.setDate(t.getDate() + n);
  return new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Seoul', year: 'numeric', month: '2-digit', day: '2-digit' }).format(t);
}
const D = { prev: dayShift(-1), today: dayShift(0), next: dayShift(1), next2: dayShift(2), next8: dayShift(8) };
const mdOf = iso => Number(iso.slice(5, 7)) + '월' + Number(iso.slice(8, 10)) + '일';
const HAS_PAST = D.prev.slice(0, 4) === String(Y);   /* 1월 1~2일에는 올해 지난 날짜가 없다 */

async function load(opts = {}) {
  const errors = [];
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
      w.alert = () => {};
      const confirms = [];
      w.confirm = m => { confirms.push(String(m)); return opts.confirm === undefined ? true : opts.confirm; };
      w.__confirms = confirms;
      w.matchMedia = w.matchMedia || (() => ({ matches: false, addListener() {}, removeListener() {}, addEventListener() {}, removeEventListener() {} }));
      w.ResizeObserver = w.ResizeObserver || class { observe() {} unobserve() {} disconnect() {} };
      w.IntersectionObserver = w.IntersectionObserver || class { observe() {} unobserve() {} disconnect() {} };
      w.scrollTo = () => {};
      w.URL.createObjectURL = () => 'blob:fake-url';
      w.URL.revokeObjectURL = () => {};
      w.Tesseract = { recognize: () => Promise.resolve({ data: { text: '' } }) };
      w.fetch = () => Promise.resolve({ ok: true, status: 200, json: () => Promise.resolve({}), text: () => Promise.resolve('') });
      w.XMLHttpRequest = class { open() {} send() {} setRequestHeader() {} addEventListener() {} };
      /* 2026-12-14 — 08:00~18:00 에 이 화면을 열면 4초 뒤 '08시 일일보고서' 자동 확인창이 떠서,
         테스트가 끝난 뒤 비동기 활동(unhandledRejection)으로 잡혔다. 이 파일은 일괄등록만 보므로
         그 자동 질문을 '이미 물어봤음'으로 표시해 끈다(앱의 교대 표식과 같은 값). */
      try {
        const p2 = Object.fromEntries(new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Seoul', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', hour12: false }).formatToParts(new Date()).map(x => [x.type, x.value]));
        const hh2 = Number(p2.hour === '24' ? 0 : p2.hour);
        const day2 = p2.year + '-' + p2.month + '-' + p2.day;
        if (hh2 >= 8) w.sessionStorage.setItem('jisu-auto-excel-asked', day2 + (hh2 >= 18 ? '-pm' : '-am'));
      } catch (_) { }
    }
  });
  await sleep(opts.wait || 1500);
  dom.window.jisuSetBatchView(true);
  return { w: dom.window, dom, errors };
}

function preview(w, text) {
  const t = w.document.getElementById('czBatchText');
  t.value = text;
  t.dispatchEvent(new w.Event('input', { bubbles: true }));
  const data = JSON.parse(JSON.stringify(w.jisuBatchPreviewData() || []));
  const rows = data.flatMap(g => (g.items || []).map(it => ({ date: g.date, target: it.target, kind: it.kind, text: it.text, off: !!it._off })));
  return { rows, data, badge: w.document.getElementById('czBatchCountBadge').textContent };
}
const lines = p => p.rows.map(r => [r.date, r.target, r.kind, r.text].join(' | '));

/* 수뽕 님이 주신 실제 예시 (2026-12-01 붙여넣은 그대로) */
const SAMPLE = `주임님 금주 소모품 입고 내역 공유드립니다.
${mdOf(D.prev)}
골판지 1800ea(확인 완료)

${mdOf(D.today)}
사각박스 640set

${mdOf(D.next)}
알루미늄 파우치백 900ea
16kg 파렛트 576ea

${mdOf(D.next2)}
PP밴드 120ea

알루미늄 파우치백은 ${mdOf(D.next8)}은 입고 없을 예정입니다.

감사합니다.`;

test('A. 비입고 안내 줄은 바로 위 날짜 작업으로 잡히지 않는다 (수뽕 님 예시 원문)', async () => {
  const p = await load();
  const w = p.w;
  try {
    const r = preview(w, SAMPLE);
    /* 11/30 골판지 1건 · 12/1 사각박스 1건 · 12/2 파우치백+16kg 파렛트 2건 · 12/3 PP밴드 1건 = 5건 */
    assert.deepEqual(lines(r), [
      `${D.prev} | inbound | instruction | 골판지 1800 EA(확인 완료)`,
      `${D.today} | inbound | instruction | 사각박스 640 SET`,
      `${D.next} | inbound | instruction | 알루미늄 파우치백 900 EA`,
      `${D.next} | inbound | instruction | 16 KG 파렛트 2대`,
      `${D.next2} | inbound | instruction | PP밴드 120 EA`
    ], '12월9일 안내 문구가 12월 3일에 붙지 않는다');
    assert.equal(r.rows.filter(x => x.date === D.next8).length, 0, '안내한 날짜 항목이 생기지 않는다');
    assert.equal(r.rows.filter(x => /입고\s*없/.test(x.text)).length, 0, '안내 문구가 작업 글자로 남지 않는다');
    assert.match(r.badge, /^5건/);
    assert.deepEqual(JSON.parse(JSON.stringify(w.jisuBatchWarnings())), []);
    assert.deepEqual(p.errors, []);
  } finally { p.dom.window.close(); }
});

test('B. 숫자·단위가 섞인 안내 문구도 제외 · 특이사항/공지·실제 작업은 그대로', async () => {
  const p = await load();
  const w = p.w;
  try {
    const only = t => lines(preview(w, t));
    /* 숫자·단위(16kg)가 있는 안내 문구 — 단위 가드에 걸려 살아나면 안 된다 */
    assert.deepEqual(only(mdOf(D.next2) + '\nPP밴드 120ea\n16kg 파우치백은 ' + mdOf(D.next8) + '은 입고 없을 예정입니다.'),
      [`${D.next2} | inbound | instruction | PP밴드 120 EA`]);
    assert.deepEqual(only(mdOf(D.next2) + '\nPP밴드 120ea\n입고 없음'),
      [`${D.next2} | inbound | instruction | PP밴드 120 EA`]);
    assert.deepEqual(only(mdOf(D.next2) + '\nPP밴드 120ea\n입고 예정 없음'),
      [`${D.next2} | inbound | instruction | PP밴드 120 EA`]);
    assert.deepEqual(only(mdOf(D.next2) + '\nPP밴드 120ea\n출고 없을 예정'),
      [`${D.next2} | inbound | instruction | PP밴드 120 EA`]);
    assert.deepEqual(only(mdOf(D.next2) + '\nPP밴드 120ea\n출고 예정이 없습니다. 900ea'),
      [`${D.next2} | inbound | instruction | PP밴드 120 EA`]);
    /* '특이사항'·'공지'로 명시한 줄은 남는다 */
    let r = preview(w, mdOf(D.next2) + '\n[특이사항] ' + mdOf(D.next8) + ' 알루미늄 파우치백 입고 없음');
    assert.deepEqual(r.rows.map(x => [x.target, x.kind]), [['inbound', 'memo']]);
    assert.match(r.rows[0].text, /입고 없음/);
    r = preview(w, mdOf(D.next2) + '\n공지 ' + mdOf(D.next8) + ' 입고 예정 없음');
    assert.deepEqual(r.rows.map(x => [x.target, x.kind]), [['*', 'notice']]);
    assert.match(r.rows[0].text, /입고 예정 없음/);
    /* 실제 입고·출고 작업 줄은 그대로 */
    assert.deepEqual(only(mdOf(D.next2) + '\n입고 사각박스 640EA'), [`${D.next2} | inbound | instruction | 사각박스 640 EA`]);
    assert.deepEqual(only(mdOf(D.next2) + '\n출고 12가3456 20 TON'), [`${D.next2} | outbound | instruction | 12가3456 20 TON`]);
    assert.deepEqual(only(mdOf(D.next2) + '\n입고 후 잔량 없음 확인'), [`${D.next2} | inbound | instruction | 후 잔량 없음 확인`]);
    /* 안내 문구 뒤에 실제 수량·단위가 붙은 줄은 작업이다 — 오탐으로 버리지 않는다 */
    let keep = preview(w, mdOf(D.next2) + '\n출고 없이 입고 20 TON');
    assert.equal(keep.rows.length, 1, '안내 문구 + 실제 물량 줄은 살아 남는다');
    assert.match(keep.rows[0].text, /20 TON/);
    /* "12월9일 비입고" — 날짜만 남고 안내 글자가 작업이 되지 않는다 */
    assert.deepEqual(only(mdOf(D.next8) + ' 비입고'), []);
    assert.deepEqual(p.errors, []);
  } finally { p.dom.window.close(); }
});

test('C. 지난 날짜 항목을 모두 체크 해제하면 지난 날짜 확인창 없이 저장', { skip: HAS_PAST ? false : '1월 1~2일에는 올해 지난 날짜를 만들 수 없다' }, async () => {
  const p = await load({ confirm: false });   /* 확인창이 뜨면 저장이 취소된다 — 뜨지 않아야 통과 */
  const w = p.w, doc = w.document;
  try {
    preview(w, SAMPLE);
    /* 11/30(지난 날짜) 항목을 글자 클릭으로 제외 */
    const txt = [...doc.querySelectorAll('#czBatchPreview .cz-batch-txt')].find(el => /골판지/.test(el.textContent));
    assert.ok(txt, '11/30 골판지 항목 글자가 있다');
    txt.dispatchEvent(new w.MouseEvent('click', { bubbles: true }));
    assert.match(doc.getElementById('czBatchCountBadge').textContent, /^4건/, '글자 클릭으로 1건 빠진다');
    doc.getElementById('czBatchSaveBtn').click();
    assert.deepEqual(w.__confirms, [], '지난 날짜(0건) 확인창이 뜨지 않는다');
    const sch = JSON.parse(w.localStorage.getItem('jisu-schedule-v1') || '[]');
    assert.deepEqual(sch.map(x => x.date).sort(), [D.today, D.next, D.next, D.next2].sort());
    assert.equal(sch.filter(x => x.date === D.prev).length, 0, '체크 해제한 지난 날짜 항목은 저장되지 않는다');
    assert.deepEqual(p.errors, []);
  } finally { p.dom.window.close(); }
});

test('C-2. 지난 날짜 항목이 남아 있으면 예전처럼 확인창이 뜬다', { skip: HAS_PAST ? false : '1월 1~2일에는 올해 지난 날짜를 만들 수 없다' }, async () => {
  const p = await load({ confirm: false });
  const w = p.w;
  try {
    preview(w, SAMPLE);
    w.document.getElementById('czBatchSaveBtn').click();
    assert.equal(w.__confirms.length, 1, '지난 날짜 1건 → 확인창 1회');
    assert.match(w.__confirms[0], /지난 날짜\(1건\)/);
    assert.equal(JSON.parse(w.localStorage.getItem('jisu-schedule-v1') || '[]').length, 0, '확인을 거부하면 저장하지 않는다');
    assert.deepEqual(p.errors, []);
  } finally { p.dom.window.close(); }
});

test('D. 글자 클릭 토글 · 체크박스·구역 select 이중 토글 없음 · 체크박스 18px', async () => {
  const p = await load();
  const w = p.w, doc = w.document;
  try {
    const text = mdOf(D.next2) + '\n입고 사각박스 640EA\n출고 12가3456 20 TON\n포장 12EA';
    preview(w, text);
    const rows = () => [...doc.querySelectorAll('#czBatchPreview .cz-batch-item')];
    const txtOf = i => rows()[i].querySelector('.cz-batch-txt');
    /* 저장 결과 — 글자 클릭으로 뺀 항목은 저장되지 않는다 */
    txtOf(1).dispatchEvent(new w.MouseEvent('click', { bubbles: true }));
    assert.match(doc.getElementById('czBatchCountBadge').textContent, /^2건/);
    doc.getElementById('czBatchSaveBtn').click();
    const sch = JSON.parse(w.localStorage.getItem('jisu-schedule-v1') || '[]');
    assert.deepEqual(sch.map(x => x.target), ['inbound', 'packaging'], '글자 클릭으로 뺀 출고는 저장되지 않는다');

    /* 저장 뒤 편집 상태가 초기화된다 — 이어서 토글 동작을 본다 */
    preview(w, text);
    assert.match(doc.getElementById('czBatchCountBadge').textContent, /^3건/);
    /* 글자 클릭 → 제외, 다시 글자 클릭 → 포함 */
    txtOf(0).dispatchEvent(new w.MouseEvent('click', { bubbles: true }));
    assert.match(doc.getElementById('czBatchCountBadge').textContent, /^2건/);
    assert.equal(rows()[0].querySelector('.cz-batch-ck').checked, false);
    txtOf(0).dispatchEvent(new w.MouseEvent('click', { bubbles: true }));
    assert.match(doc.getElementById('czBatchCountBadge').textContent, /^3건/);
    assert.equal(rows()[0].querySelector('.cz-batch-ck').checked, true);
    /* 체크박스 클릭은 그 자체 change 로만 한 번 → 글자 클릭 핸들러가 두 번 토글하지 않는다 */
    const ck = rows()[1].querySelector('.cz-batch-ck');
    ck.dispatchEvent(new w.MouseEvent('click', { bubbles: true }));
    ck.checked = false;
    ck.dispatchEvent(new w.Event('change', { bubbles: true }));
    assert.match(doc.getElementById('czBatchCountBadge').textContent, /^2건/, '체크박스는 한 번만 빠진다');
    /* 구역 select(투명 배지) 클릭은 체크를 건드리지 않는다 */
    const before = doc.getElementById('czBatchCountBadge').textContent;
    rows()[2].querySelector('.cz-batch-zone').dispatchEvent(new w.MouseEvent('click', { bubbles: true }));
    assert.equal(doc.getElementById('czBatchCountBadge').textContent, before, '구역 select 클릭은 체크를 바꾸지 않는다');
    /* 체크박스 크기 18×18 · 글자 커서 pointer */
    const css = html.match(/\.cz-batch-ck\{[^}]*\}/);
    assert.ok(css && /width:\s*18px/.test(css[0]) && /height:\s*18px/.test(css[0]), '.cz-batch-ck 18px');
    const txtCss = html.match(/\.cz-batch-txt\{[^}]*cursor:\s*pointer[^}]*\}/);
    assert.ok(txtCss, '.cz-batch-txt cursor pointer');
    assert.deepEqual(p.errors, []);
  } finally { p.dom.window.close(); }
});
