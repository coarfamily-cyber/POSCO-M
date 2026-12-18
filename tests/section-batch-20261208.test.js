// 실행: node --test tests/section-batch-20261208.test.js
//        (개별 실행: node tests/section-batch-20261208.test.js JISU/index.html)
// 2026-12-08 수뽕 님 지시 — 현장 입력
//   금일 소모품 입고내역
//   사각박스 슬리브 960
//   캡 640입니다.
//   를 일괄등록·지수 비서실장이 '입고 2건'으로 나눠야 한다.
//   ① 제목 줄(금일 소모품 입고내역)은 카드로 만들지 않고 아래 줄들의 기본 구역을 입고로 바꾼다.
//   ② 줄 자체에 구역(출고 …)·배차·공지가 있으면 그 줄의 판정이 우선한다.
//   ③ 줄 끝의 "입니다."/"입니다"/"임." 같은 서술 어미는 뗀다.
//   ④ API 키가 없는 비서실장 로컬 폴백도 같은 입력을 [적용 확인] 카드(2건)로 띄운다.
//   ⑤ 기존 일괄등록 동작(입고 20 TON·입고 없음·표 머리글·구역 하나뿐인 줄)은 그대로다.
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
const SCHED = 'jisu-schedule-v1';
const CHAT_KEY = 'jisu-chief-gemini-key';
const BUILD = (html.match(/<meta name="jisu-build" content="(\d{12})">/) || [])[1];
const INPUT = '금일 소모품 입고내역\n사각박스 슬리브 960\n캡 640입니다.';
/* 오늘(KST) — 파서는 날짜 없는 줄을 오늘로 등록한다 */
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

async function load(opt) {
  opt = opt || {};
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
    }
  });
  opened.push(dom.window);
  await sleep(opt.wait || 1800);
  return { w: dom.window, dom, errors };
}

const items = parsed => parsed.reduce((a, g) => a.concat(g.items || []), []);
const texts = parsed => items(parsed).map(x => x.text);
const targets = parsed => items(parsed).map(x => x.target);
const cards = w => [...w.document.querySelectorAll('#cbMsgs [data-cb-plan]')];
const sched = w => JSON.parse(w.localStorage.getItem(SCHED) || '[]');

/* ───────── 1. 기본 — 제목 줄은 카드가 되지 않고, 아래 두 줄이 입고 2건으로 간다 ───────── */
test('① "금일 소모품 입고내역 / 사각박스 슬리브 960 / 캡 640입니다." → 기본 대상이 출고여도 입고 2건', async () => {
  const p = await load();
  try {
    const b = p.w.jisuChiefBridge;
    const parsed = b.parseBatch(INPUT, 'outbound');
    assert.equal(parsed.length, 1, '날짜 묶음 수: ' + parsed.length);
    assert.equal(parsed[0].date, kstToday(), '오늘 날짜로 등록되지 않았다: ' + parsed[0].date);
    assert.equal(items(parsed).length, 2, '건수: ' + items(parsed).length);
    assert.deepEqual(targets(parsed), ['inbound', 'inbound'], '구역: ' + JSON.stringify(targets(parsed)));
    assert.deepEqual(texts(parsed), ['사각박스 슬리브 960', '캡 640'], '글자: ' + JSON.stringify(texts(parsed)));
    assert.ok(!texts(parsed).some(t => /소모품|입고내역/.test(t)), '제목 줄이 카드로 남았다');
    assert.ok(!texts(parsed).some(t => /입니다/.test(t)), '"입니다." 가 남았다');
    assert.deepEqual(p.errors, []);
  } finally { softClose(p.w); }
});

/* ───────── 2. 다른 구역 제목 줄 — 제목에 적힌 구역으로 바뀐다 ───────── */
test('② 출고내역·소모품 입고 내역·포장 작업내역·피치 입고현황 도 같은 규칙으로 구역이 바뀐다', async () => {
  const p = await load();
  try {
    const b = p.w.jisuChiefBridge;
    const one = (line, def) => {
      const r = b.parseBatch(line + '\n사각박스 슬리브 960\n캡 640입니다.', def);
      return { n: items(r).length, t: targets(r), x: texts(r) };
    };
    const out = one('금일 출고내역', 'inbound');
    assert.deepEqual([out.n, out.t], [2, ['outbound', 'outbound']], '출고내역: ' + JSON.stringify(out));
    const sp = one('소모품 입고 내역', 'outbound');
    assert.deepEqual([sp.n, sp.t], [2, ['inbound', 'inbound']], '소모품 입고 내역: ' + JSON.stringify(sp));
    const pk = one('포장 작업내역', 'inbound');
    assert.deepEqual([pk.n, pk.t], [2, ['packaging', 'packaging']], '포장 작업내역: ' + JSON.stringify(pk));
    const pt = one('피치 입고현황', 'outbound');
    assert.deepEqual([pt.n, pt.t], [2, ['pitch', 'pitch']], '피치 입고현황: ' + JSON.stringify(pt));
    /* 같은 함수가 비서실장 쪽에도 노출된다(로컬 폴백이 같은 규칙을 쓴다) */
    assert.equal(b.sectionTarget('금일 소모품 입고내역'), 'inbound');
    assert.equal(p.w.jisuBatchApi.sectionTarget('금일 출고내역'), 'outbound');
    assert.deepEqual(p.errors, []);
  } finally { softClose(p.w); }
});

/* ───────── 3. 줄 자체의 판정이 우선 — 명시 구역·배차·공지 ───────── */
test('③ 제목 아래라도 줄에 적힌 구역(출고 20 TON)·배차·공지가 그 줄의 판정으로 우선한다', async () => {
  const p = await load();
  try {
    const b = p.w.jisuChiefBridge;
    const mixed = b.parseBatch('금일 소모품 입고내역\n출고 20 TON\n캡 640입니다.', 'inbound');
    assert.deepEqual(targets(mixed), ['outbound', 'inbound'], '줄 판정 우선 실패: ' + JSON.stringify(targets(mixed)));
    assert.deepEqual(texts(mixed), ['20 TON', '캡 640']);
    const memo = b.parseBatch('금일 소모품 입고내역\n[특이사항] 파렛트 파손\n캡 640입니다.', 'outbound');
    assert.deepEqual(items(memo).map(x => x.kind), ['memo', 'instruction'], '특이사항 판정: ' + JSON.stringify(items(memo)));
    assert.equal(items(memo)[1].target, 'inbound');
    /* 제목이 '특이사항' 기본 대상을 덮어쓰지 않는다 — 특이사항 모드는 예전 그대로 두 줄 모두 특이사항 */
    const memoDefault = b.parseBatch('금일 소모품 입고내역\n도색 냄새', 'memo');
    assert.equal(items(memoDefault).length, 2);
    assert.deepEqual(items(memoDefault).map(x => x.kind), ['memo', 'memo']);
    assert.deepEqual(p.errors, []);
  } finally { softClose(p.w); }
});

/* ───────── 4. 기존 동작 보존 — 진짜 작업 줄·안내 줄·표 머리글·구역 낱말 하나 ───────── */
test('④ "입고 20 TON"·"입고 없음"·표 머리글·한 낱말 구역 줄은 예전 그대로다', async () => {
  const p = await load();
  try {
    const b = p.w.jisuChiefBridge;
    const ton = b.parseBatch('입고 20 TON', 'outbound');
    assert.deepEqual([items(ton).length, targets(ton)], [1, ['inbound']], '입고 20 TON: ' + JSON.stringify(ton));
    const none = b.parseBatch('금일 입고 없음\n입고 20 TON', 'outbound');
    assert.deepEqual(texts(none), ['20 TON'], '안내 줄 제거 실패: ' + JSON.stringify(texts(none)));
    const table = b.parseBatch('날짜 구역 내용\n2026-12-08 | 입고 | 20 TON', 'outbound');
    assert.deepEqual(texts(table), ['20 TON'], '표 머리글이 카드가 됐다: ' + JSON.stringify(texts(table)));
    const bare = b.parseBatch('12/5\n입고', 'outbound');
    assert.equal(items(bare).length, 0, '구역 낱말 하나가 카드가 됐다: ' + JSON.stringify(bare));
    /* 제목만 있는 입력은 등록할 작업이 없다 */
    assert.equal(items(b.parseBatch('금일 소모품 입고내역', 'outbound')).length, 0);
    /* 로트 수량이 붙은 포장 줄은 제목이 아니라 작업이다 */
    const lot = b.parseBatch('포장 작업내역\n포장 2 LOT', 'inbound');
    assert.deepEqual([texts(lot), targets(lot)], [['2 LOT'], ['packaging']], '포장 2 LOT: ' + JSON.stringify(lot));
    /* '입니다.' 정리 — 제목 없는 줄도 그대로 정리된다 */
    assert.deepEqual(texts(b.parseBatch('캡 640입니다.', 'inbound')), ['캡 640']);
    assert.deepEqual(p.errors, []);
  } finally { softClose(p.w); }
});

/* ───────── 5. 일괄등록 팝업 미리보기 — 기본 대상이 출고여도 입고 2건으로 나뉜다 ───────── */
test('⑤ 일괄등록 미리보기: 기본 대상이 출고여도 입고 2건으로 나뉜다', async () => {
  const p = await load();
  try {
    const w = p.w, doc = w.document;
    w.jisuSetBatchView(true);
    const sel = doc.getElementById('cmdTarget') && doc.getElementById('cmdTarget');
    const batchTarget = doc.getElementById('czBatchTarget');
    assert.ok(batchTarget, '#czBatchTarget 이 없다');
    batchTarget.value = 'outbound';
    const t = doc.getElementById('czBatchText');
    t.value = INPUT;
    t.dispatchEvent(new w.Event('input', { bubbles: true }));
    const preview = w.jisuBatchPreviewData();
    assert.equal(items(preview).length, 2, '미리보기 건수: ' + items(preview).length);
    assert.deepEqual(targets(preview), ['inbound', 'inbound'], '미리보기 구역: ' + JSON.stringify(targets(preview)));
    assert.deepEqual(texts(preview), ['사각박스 슬리브 960', '캡 640']);
    assert.equal(doc.getElementById('czBatchCountBadge').textContent, '2건');
    void sel;
    assert.deepEqual(p.errors, []);
  } finally { softClose(p.w); }
});

/* ───────── 6. 비서실장 로컬 폴백(키 없음) — [적용 확인] 카드 2건 → 달력 저장 ───────── */
test('⑥ API 키가 없어도 같은 입력이 [적용 확인] 카드(입고 2건)가 되고, 누르면 달력에 저장된다', async () => {
  const p = await load();
  try {
    const w = p.w;
    assert.equal(w.localStorage.getItem(CHAT_KEY), null);
    await w.jisuChief.ask(INPUT);
    await sleep(80);
    const list = cards(w);
    assert.equal(list.length, 1, '실행 계획 카드 수: ' + list.length);
    assert.match(list[0].textContent, /일괄등록/);
    assert.match(list[0].textContent, /2건/);
    assert.ok(list[0].querySelector('[data-cb-apply]'), '[적용 확인] 버튼이 없다');
    list[0].querySelector('[data-cb-apply]').click();
    await sleep(250);
    const s = sched(w);
    assert.equal(s.length, 2, '달력 등록 건수: ' + s.length);
    assert.deepEqual(s.map(x => x.target), ['inbound', 'inbound'], '저장 구역: ' + JSON.stringify(s.map(x => x.target)));
    assert.deepEqual(s.map(x => x.text), ['사각박스 슬리브 960', '캡 640']);
    assert.ok(s.every(x => x.date === kstToday()), '날짜: ' + JSON.stringify(s.map(x => x.date)));
    assert.deepEqual(p.errors, []);
  } finally { softClose(p.w); }
});

/* ───────── 7. 한 줄 입력(입력칸은 한 줄짜리) — 줄바꿈이 사라져도 같은 카드가 된다 ───────── */
test('⑥-2 한 줄로 붙여넣은 "금일 소모품 입고내역 사각박스 슬리브 960 캡 640입니다." 도 입고 2건 카드', async () => {
  const p = await load();
  try {
    const w = p.w;
    await w.jisuChief.ask('금일 소모품 입고내역 사각박스 슬리브 960 캡 640입니다.');
    await sleep(80);
    const list = cards(w);
    assert.equal(list.length, 1, '실행 계획 카드 수: ' + list.length + ' / ' + w.document.getElementById('cbMsgs').textContent.replace(/\s+/g, ' ').slice(-300));
    assert.match(list[0].textContent, /2건/);
    list[0].querySelector('[data-cb-apply]').click();
    await sleep(250);
    const s = sched(w);
    assert.equal(s.length, 2, '달력 등록 건수: ' + s.length);
    assert.deepEqual(s.map(x => x.target), ['inbound', 'inbound']);
    assert.deepEqual(s.map(x => x.text), ['사각박스 슬리브 960', '캡 640']);
    /* 구역 제목이 없는 한 줄 잡담은 일괄등록으로 잡지 않는다 */
    const before = cards(w).length;
    await w.jisuChief.ask('오늘 입고 얼마나 들어왔어');
    await sleep(150);
    assert.equal(cards(w).length, before, '일반 질문이 일괄등록 카드가 됐다');
    assert.deepEqual(p.errors, []);
  } finally { softClose(p.w); }
});

/* ───────── 7. 비서실장 프롬프트 — 구역 제목 규칙이 들어가고 기존 규칙은 남아 있다 ───────── */
test('⑦ 비서실장 규칙에 구역 제목 줄 안내가 있고, 기존 일괄등록 규칙은 그대로다', async () => {
  const p = await load();
  try {
    const rules = p.w.jisuChiefTest.chiefSystemRules();
    assert.match(rules, /구역 제목 규칙/);
    assert.match(rules, /금일 소모품 입고내역/);
    assert.match(rules, /입니다/);
    assert.match(rules, /batch_schedule/);
    assert.match(rules, /똥백은 포장으로 적고 L1은 유지, 0 톤은 제외합니다/);
    assert.match(rules, /지수 비서실장입니다\./);
    assert.match(html, /구역 제목 규칙: "금일 소모품 입고내역"·"소모품 입고 내역"·"금일 출고내역"/);
    assert.deepEqual(p.errors, []);
  } finally { softClose(p.w); }
});

/* ───────── 8. 빌드 표기 ───────── */
test('⑧ jisu-build · sw.js 머리말 · 보조 스크립트·지도 캐시 버스팅이 이번 빌드로 맞춰져 있다', () => {
  const build = (html.match(/<meta name="jisu-build" content="(\d{12})">/) || [])[1];
  assert.equal(build, BUILD, 'jisu-build 가 이번 빌드가 아니다: ' + build);
  assert.match(sw, new RegExp('^/\\* jisu-sw ' + BUILD), 'sw.js 머리말 버전이 이번 빌드가 아니다');
  assert.ok(html.includes('qr-gen.js?v=' + build), 'qr-gen.js 캐시 버스팅이 빌드와 다르다');
  /* 2026-12-18: login-gate.js 만 별도 꼬리표(?v=202612181220)로 올렸다 — 페이지 빌드 꼬리표·다른 에셋은 그대로 */
  var _lgv = (html.match(/login-gate\.js\?v=(\d{12})/) || [])[1];
  assert.ok(_lgv && _lgv >= build, 'login-gate.js 캐시 버스팅이 빌드보다 뒤처졌다: ' + _lgv);
  assert.ok(html.includes('src="./assets/plant-map-hextech.webp?v=' + build + '"'), '지도 1안(기본) 캐시 버스팅이 빌드와 다르다');
});
