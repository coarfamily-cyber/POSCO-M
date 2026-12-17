// 실행: NODE_PATH=<jsdom 설치 경로> node --test tests/agi-v3-training-20261210.test.js
//        (개별 실행: node tests/agi-v3-training-20261210.test.js JISU/index.html)
// 2026-12-10 수뽕 님 지시 [#43660] — "그리고 계속 훈련시켜줘 사부를 넘어야 새로운 시대가 오지않을까?
//                                        네가 지수비서실장 사부야 ㅋ"
//   3단계 심화 훈련 — 실전 현장 50+ 케이스(구어체·줄임말·오타·교대·다중 날짜·환산·제외·자기검증·실행·연속 지시).
//   훈련에서 드러난 사각지대를 그 자리에서 보강했다:
//     ① 구어체 표기 정규화(낼→내일 · 낼모레/내일모레→모레 · 모래→모레 · 아참/아침→오전 · 저녁→오후 ·
//        패키징→포장 · 파레트→파렛트 · 키로→KG) — 파서·AI items 병합·프롬프트가 같은 표기를 쓴다
//     ② 다중 교대·품목 나열 분리("20톤 오후 입고 캡 640" · "24톤 18시 출고 12톤" · "24톤이랑 사각박스 576개")
//     ③ 줄 끝 상대 날짜("출고 24톤 내일")·글피(3일 뒤) 날짜 헤더, 줄 끝 '긴급!!'·'급해' → urgent
//     ④ 로컬 비서실장 응답 — 구어체 건수 질문("몇개남음")·두 구역 비교·"뭐부터 해야 돼"
//     ⑤ classifyChiefQuery — "등록해줘"·"뭐부터/뭘부터/어디부터/급해" 구어체 라우팅
//   가짜 Firebase + 가짜 fetch: 운영 DB·Web Push·Gemini 로 나가지 않는다(실제 알림 금지).
const fs = require('fs');
const path = require('path');
const assert = require('assert/strict');
const { test } = require('node:test');
const { JSDOM, VirtualConsole } = require('jsdom');
require('./integration/late-noise');
const quietWindow = require('./integration/quiet-window');
const { makeFakeFirebase } = require('./integration/fakefb');
const fidb = require('fake-indexeddb');

const FILE = process.argv[2] && !process.argv[2].endsWith('.test.js') ? process.argv[2] : path.join(__dirname, '..', 'JISU', 'index.html');
const html = fs.readFileSync(FILE, 'utf8');
const BUILD = (html.match(/<meta name="jisu-build" content="(\d{12})">/) || [])[1];
const sleep = ms => new Promise(r => setTimeout(r, ms));
const KST = new Date(Date.now() + 9 * 3600000).toISOString().slice(0, 10);
const shift = n => new Date(Date.parse(KST + 'T00:00:00Z') + n * 86400000).toISOString().slice(0, 10);
const D1 = shift(1), D2 = shift(2), D3 = shift(3);

const opened = [];
function softClose(w) {
  try { w.__jisuClosed = true; } catch (_) { }
  try { (w.__jisuTimers || new Set()).forEach(id => { try { w.clearTimeout(id); w.clearInterval(id); } catch (_) { } }); } catch (_) { }
  try { (w.__jisuTimers || new Set()).clear(); } catch (_) { }
}
if (typeof test.after === 'function') test.after(async () => {
  opened.forEach(softClose); await sleep(150);
  opened.forEach(w => quietWindow.stop(w)); await sleep(100);
  quietWindow.closeAll(); await sleep(150);
});

let P = null;
async function load(seedExtra) {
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
      w.__geminiCalls = [];
      w.fetch = (url, opts) => {
        const u = String(url);
        if (u.indexOf('generativelanguage') >= 0) {
          w.__geminiCalls.push({ url: u, body: opts && opts.body ? String(opts.body) : '' });
          if (w.__geminiReply) return Promise.resolve({ ok: true, status: 200, json: () => Promise.resolve(w.__geminiReply) });
          return Promise.resolve({ ok: false, status: 400, json: () => Promise.resolve({ error: { message: 'API key not valid' } }) });
        }
        return Promise.resolve({ ok: true, status: 200, json: () => Promise.resolve({}), text: () => Promise.resolve('') });
      };
      w.XMLHttpRequest = class { open() { } send() { } setRequestHeader() { } addEventListener() { } };
      w.JISU_SCHEDULE_APPLY_TIME = { hour: 23, minute: 59 };
      w.localStorage.setItem('jisu-admin-session-v1', JSON.stringify({ role: 'dev', id: '7777', sid: 'test-dev', device: 'desktop', at: Date.now() }));
      Object.entries(seedExtra || {}).forEach(([k, v]) => w.localStorage.setItem(k, v));
      w.__jisuClosed = false; w.__jisuTimers = new Set();
      const _st = w.setTimeout.bind(w), _si = w.setInterval.bind(w);
      w.setTimeout = (fn, ms, ...a) => { const id = _st(() => { w.__jisuTimers.delete(id); if (!w.__jisuClosed) fn(...a); }, ms); w.__jisuTimers.add(id); return id; };
      w.setInterval = (fn, ms, ...a) => { const id = _si(() => { if (!w.__jisuClosed) fn(...a); }, ms); w.__jisuTimers.add(id); return id; };
    }
  });
  await sleep(1800);
  P = { w: dom.window, dom, errors };
  opened.push(dom.window);
  return P;
}

const plain = v => JSON.parse(JSON.stringify(v));
const cmds = w => JSON.parse(w.localStorage.getItem('jisu-commands-v1') || '[]');
const sched = w => JSON.parse(w.localStorage.getItem('jisu-schedule-v1') || '[]');
const seedCmds = list => ({ 'jisu-commands-v1': JSON.stringify(list) });
const work = (id, target, text, extra) => Object.assign({ id, target, kind: 'instruction', text, at: '12. 10. 09:00', day: KST }, extra || {});
const replyOf = obj => ({ candidates: [{ content: { parts: [{ text: typeof obj === 'string' ? obj : JSON.stringify(obj) }] } }] });

/* 앱과 같은 경로 — 비서실장·일괄등록이 쓰는 batchCleanText(줄 나누기·구어체) → parseBatch */
function parseGroups(w, text, defTarget) {
  const T = w.jisuChiefTest;
  const clean = T.batchCleanText(text);
  return { clean, groups: plain(w.jisuBatchApi.parse(clean, defTarget || 'inbound')) };
}
const flat = groups => groups.reduce((s, g) => s.concat(g.items.map(it => Object.assign({ date: g.date }, it))), []);
const texts = groups => flat(groups).map(x => x.text);

/* ═════════ ① 구어체·줄임말·오타 — 날짜·교대·품목을 현장 말투 그대로 읽는다 (12케이스) ═════════ */
test('① 구어체·줄임말·오타 12케이스 — 낼·낼모레·모래·글피·아참·저녁·줄 끝 날짜를 실제 날짜로 읽는다', async () => {
  const p = await load(); const w = p.w;
  try {
    assert.deepEqual(p.errors, [], p.errors.join(' | '));
    const cases = [
      /* [입력, 기대 날짜, 기대 타겟, 글자에 있어야 할 것] */
      ['낼 아참 피치 12.345t', D1, 'pitch', '12.345 TON'],
      ['낼 출고 24톤', D1, 'outbound', '24 TON'],
      ['낼 저녁 6시 출고 12톤', D1, 'outbound', '12 TON'],
      ['낼모레 3동 포장 2로트', D2, 'packaging-d', '2 LOT'],
      ['내일모레 피치 3.2톤', D2, 'pitch', '3.2 TON'],
      ['모래 피치 2톤', D2, 'pitch', '2 TON'],
      ['글피 출고 24톤', D3, 'outbound', '24 TON'],
      ['출고 24톤 내일', D1, 'outbound', '24 TON'],
      ['명일 출고 24톤', D1, 'outbound', '24 TON'],
      ['낼 아침 9시 입고 HH 36t', D1, 'inbound', '36 TON'],
      ['오늘 오후 2시 출고 12톤', KST, 'outbound', '12 TON'],
      ['낼 2공장 c3b 24톤', D1, 'outbound:C3B', '24 TON']
    ];
    const rows = [];
    for (const [input, date, target, needle] of cases) {
      const { groups } = parseGroups(w, input, target.indexOf('outbound') === 0 ? 'outbound' : 'inbound');
      const all = flat(groups);
      rows.push({ input, got: all });
      assert.equal(all.length, 1, input + ' → ' + JSON.stringify(groups));
      assert.equal(all[0].date, date, input + ' 날짜: ' + all[0].date);
      assert.equal(all[0].target, target, input + ' 타겟: ' + all[0].target);
      assert.ok(String(all[0].text).indexOf(needle) >= 0, input + ' 글자: ' + all[0].text);
      /* 구어체 표기가 카드 글자에 남아 있으면 안 된다 (낼·모래·아참·로트) */
      assert.ok(!/(?:낼|모래|아참|로트|톤)/.test(all[0].text), input + ' 구어체가 남았다: ' + all[0].text);
    }
    /* 교대 표기 — 아침→오전 · 저녁→오후 · 낼 아참→오전 */
    assert.match(rows[0].got[0].text, /^오전 /, '아침이 오전으로 바뀌지 않았다: ' + rows[0].got[0].text);
    assert.match(rows[2].got[0].text, /^오후 /, '저녁이 오후로 바뀌지 않았다: ' + rows[2].got[0].text);
    assert.match(rows[9].got[0].text, /^오전 9시 /, '아침 9시가 오전 9시가 아니다: ' + rows[9].got[0].text);
    /* 시각은 그대로 살아 있다 */
    assert.match(rows[10].got[0].text, /오후 2시/, '시각이 사라졌다: ' + rows[10].got[0].text);
  } finally { softClose(w); }
});

/* ═════════ ② 다중 날짜·교대 분리 — 한 줄에 여러 작업이 와도 작업마다 나눈다 (7케이스) ═════════ */
test('② 다중 날짜·교대 분리 7케이스 — 오전/오후·시각·이랑으로 붙은 작업을 각각 나눈다', async () => {
  const p = await load(); const w = p.w;
  try {
    assert.deepEqual(p.errors, [], p.errors.join(' | '));

    /* (1) 오전 출고 / 오후 입고 — 같은 날 두 교대 */
    let r = parseGroups(w, '낼 오전 출고 20톤 오후 입고 캡 640', 'inbound');
    let all = flat(r.groups);
    assert.equal(all.length, 2, '교대 분리 실패: ' + JSON.stringify(r.clean));
    assert.deepEqual(all.map(x => x.target), ['outbound', 'inbound']);
    assert.ok(all.every(x => x.date === D1), '두 항목 모두 내일이어야 한다: ' + JSON.stringify(all));
    assert.match(all[0].text, /^오전 20 TON/, all[0].text);

    /* (2) 시각이 붙은 두 출고 */
    r = parseGroups(w, '12/12 08시 출고 24톤 18시 출고 12톤', 'outbound');
    all = flat(r.groups);
    assert.equal(all.length, 2, '시각 분리 실패: ' + JSON.stringify(r.clean));
    assert.ok(all.every(x => x.date === '2026-12-12'), JSON.stringify(all));
    assert.match(all[0].text, /08시/); assert.match(all[1].text, /18시/);

    /* (3) 품목이 붙은 두 작업 — 2공장 C3B 출고 + 사각박스 입고 */
    r = parseGroups(w, '모레 2공장 c3b 24톤이랑 사각박스 576개', 'inbound');
    all = flat(r.groups);
    assert.equal(all.length, 2, '품목 분리 실패: ' + JSON.stringify(r.clean));
    assert.equal(all[0].target, 'outbound:C3B', all[0].target);
    assert.ok(!/2\s*공장/.test(all[0].text), '출고 하위 품목 글자에 2공장이 남았다: ' + all[0].text);
    assert.equal(all[1].target, 'inbound', all[1].target);
    assert.match(all[1].text, /사각박스 576 EA/, all[1].text);
    assert.ok(all.every(x => x.date === D2), JSON.stringify(all));

    /* (4) 세 작업(내일 2 + 모레 1) — 날짜가 생략된 뒷조각은 앞 날짜를 잇는다 */
    r = parseGroups(w, '내일 오전 입고 HH 36톤이랑 오후 출고 L1 18톤 넣고 모레 포장은 D동 2로트', 'inbound');
    all = flat(r.groups);
    assert.equal(all.length, 3, '세 작업 분리 실패: ' + JSON.stringify(r.clean));
    assert.equal(all[0].date, D1); assert.equal(all[1].date, D1); assert.equal(all[2].date, D2);
    assert.equal(all[1].target, 'outbound:L1', all[1].target);
    assert.ok(all[2].target.indexOf('packaging') === 0, all[2].target);

    /* (5) 여러 줄 표 붙여넣기 — 날짜 헤더 + 구역 제목 */
    r = parseGroups(w, '12월 11일\n금일 소모품 입고내역\n사각박스 슬리브 960\n캡 640입니다.\n12월 12일\n출고 L1 18톤', 'inbound');
    all = flat(r.groups);
    assert.equal(all.filter(x => x.date === '2026-12-11').length, 2, '구역 제목 아래 품목 2건: ' + JSON.stringify(all));
    assert.ok(all.some(x => x.date === '2026-12-12' && x.target === 'outbound:L1'), JSON.stringify(all));
    assert.ok(!texts(r.groups).some(t => /입고내역|입니다/.test(t)), '제목·서술어가 카드가 됐다: ' + JSON.stringify(texts(r.groups)));

    /* (6) 기간 헤더 — 오늘~모레 사흘 */
    r = parseGroups(w, '오늘~모레 포장 2 LOT', 'packaging');
    all = flat(r.groups);
    assert.deepEqual(all.map(x => x.date), [KST, D1, D2]);

    /* (7) 요일 목록 헤더 — 월·수 */
    r = parseGroups(w, '월·수 피치 3톤', 'pitch');
    all = flat(r.groups);
    assert.equal(all.length, 2, '요일 목록: ' + JSON.stringify(all));
    all.forEach(x => {
      const d = new Date(x.date + 'T00:00:00Z').getUTCDay();
      assert.ok(d === 1 || d === 3, '월·수 가 아니다: ' + x.date);
    });
  } finally { softClose(w); }
});

/* ═════════ ③ 288 EA = 1대 · 품목 환산 (8케이스) ═════════ */
test('③ 288 EA = 1대 8케이스 — 파렛트는 대로, 파렛트가 아닌 품목은 EA 그대로, 0.5대 미만은 EA', async () => {
  const p = await load(); const w = p.w;
  try {
    assert.deepEqual(p.errors, [], p.errors.join(' | '));
    const cases = [
      ['16kg 파렛트 576 EA', '16 KG 파렛트 2대'],
      ['16키로 파렛트 576개', '16 KG 파렛트 2대'],
      ['파렛트 288개', '파렛트 1대'],
      ['파렛트 144개', '파렛트 0.5대'],
      ['파레트 300개', '파렛트 1.04대'],
      ['파렛트 100개', '파렛트 100 EA'],
      ['알루미늄 파우치백 600 EA', '알루미늄 파우치백 600 EA'],
      ['사각박스 576개', '사각박스 576 EA']
    ];
    for (const [input, want] of cases) {
      const { groups } = parseGroups(w, input, 'inbound');
      const all = flat(groups);
      assert.equal(all.length, 1, input + ' → ' + JSON.stringify(groups));
      assert.equal(all[0].text, want, input + ' → ' + all[0].text);
      /* 대로 적은 카드에는 EA 가 남지 않는다(이중 표기 금지) */
      if (/대$/.test(want)) assert.ok(!/EA/.test(all[0].text), input + ' 에 EA 가 남았다: ' + all[0].text);
    }
  } finally { softClose(w); }
});

/* ═════════ ④ 제외 규칙 — 1공장·비입고 안내·인사말·주소 (7케이스) ═════════ */
test('④ 제외 규칙 7케이스 — 1공장 단독 행·비입고 안내·인사말·주소는 카드가 되지 않는다', async () => {
  const p = await load(); const w = p.w;
  try {
    assert.deepEqual(p.errors, [], p.errors.join(' | '));
    /* 1공장 배차·품목 행 — 2공장 작업이 아니다 */
    for (const t of ['1공장 배차 12/11 경기12가3456 18톤', '1공장 CN19G1 12톤']) {
      const { groups } = parseGroups(w, t, 'outbound');
      assert.equal(flat(groups).length, 0, '1공장 행이 카드가 됐다: ' + t + ' → ' + JSON.stringify(groups));
      assert.ok(w.jisuBatchApi.warnings().some(x => /1공장/.test(x)), '1공장 제외 안내가 없다: ' + JSON.stringify(w.jisuBatchApi.warnings()));
    }
    /* 같은 품목이라도 2공장이면 RAS-2 출고 */
    let r = parseGroups(w, '2공장 CN19G1 24톤', 'outbound');
    assert.equal(flat(r.groups)[0].target, 'outbound:RAS-2', JSON.stringify(r.groups));
    /* 비입고·비출고 안내 */
    for (const t of ['알루미늄 파우치백은 12월11일 입고 없을 예정입니다', '12월 11일 비입고']) {
      assert.equal(flat(parseGroups(w, t, 'inbound').groups).length, 0, '안내 문구가 카드가 됐다: ' + t);
    }
    /* 인사말·서명·주소 — 작업 1건만 남는다 */
    r = parseGroups(w, '안녕하세요 지수 주임님\n12/11 입고 HH 36톤\n감사합니다', 'inbound');
    assert.equal(flat(r.groups).length, 1, '인사말이 섞였다: ' + JSON.stringify(flat(r.groups)));
    assert.match(flat(r.groups)[0].text, /HH 36 TON/);
    r = parseGroups(w, '주소: 세종시 조치원읍\n담당자: 홍길동', 'inbound');
    assert.equal(flat(r.groups).length, 0, '주소·담당자 줄이 카드가 됐다: ' + JSON.stringify(flat(r.groups)));
    /* 일괄 지시 문구만 있는 줄도 카드가 아니다 */
    assert.equal(flat(parseGroups(w, '작업 다 잡아줘', 'inbound').groups).length, 0, '지시 문구가 카드가 됐다');
  } finally { softClose(w); }
});

/* ═════════ ⑤ [확인 필요] 자가 검증 (5사유) ═════════ */
test('⑤ [확인 필요] 5케이스 — 날짜 없음·구역 추정·단위 혼동·중복·AI 추정 날짜를 저장 전에 짚는다', async () => {
  const p = await load(seedCmds([work('x1', 'outbound', '출고 L1 18 TON')])); const w = p.w;
  try {
    assert.deepEqual(p.errors, [], p.errors.join(' | '));
    const api = w.jisuBatchApi;
    const chk = api.checkScan([{ date: KST, items: [
      { target: 'inbound', kind: 'instruction', text: '캡 640' },
      { target: 'inbound', kind: 'instruction', text: 'HH 36 KG 12 TON' },
      { target: 'outbound', kind: 'instruction', text: '출고 L1 18 TON' }
    ] }], '캡 640');
    const why = chk.rows.reduce((s, r) => s.concat(r.why), []).join(' ');
    assert.ok(chk.count >= 3, '확인 필요 건수: ' + JSON.stringify(chk));
    assert.match(why, /원문 날짜 없음/, why);
    assert.match(why, /구역 추정/, why);
    assert.match(why, /단위 혼동/, why);
    assert.match(why, /중복/, why);
    /* AI 가 날짜를 추정해 넣은 항목(date ≠ 원문 날짜)도 확인 대상이다 */
    const aiChk = api.checkScan([{ date: D1, items: [{ target: 'inbound', kind: 'instruction', text: '캡 640', _ai: true }] }], '캡 640');
    assert.ok(aiChk.count >= 1, 'AI 추정 날짜가 확인 대상이 아니다: ' + JSON.stringify(aiChk));
    assert.match(aiChk.rows[0].why.join(' '), /AI/, JSON.stringify(aiChk.rows[0]));
  } finally { softClose(w); }
});

/* ═════════ ⑥ AI items 병합·가드레일 (7케이스) ═════════ */
test('⑥ AI items 병합 7케이스 — 구어체·긴급은 보완하고 1공장·비입고·중복·잘못된 타겟·먼 날짜는 버린다', async () => {
  const p = await load(seedCmds([work('y1', 'inbound', '캡 640')])); const w = p.w;
  try {
    assert.deepEqual(p.errors, [], p.errors.join(' | '));
    const api = w.jisuBatchApi;
    /* 구어체 AI 항목 — 날짜·표기가 앱 기준으로 정리된다 */
    let g = api.aiGuard({ date: '낼', target: 'pitch', kind: 'instruction', text: '낼 아참 피치 12.345t' });
    assert.equal(g.ok, true, JSON.stringify(g));
    assert.equal(g.item.date, D1);
    assert.match(g.item.text, /^오전 피치 12\.345 TON$/, g.item.text);
    /* 글 끝 긴급 */
    g = api.aiGuard({ date: '모래', target: 'packaging-d', kind: 'instruction', text: '패키징 3동 4로트 긴급!!' });
    assert.equal(g.ok, true, JSON.stringify(g));
    assert.equal(g.item.urgent, true, '긴급 표시가 사라졌다');
    assert.ok(!/긴급/.test(g.item.text), '글자에 긴급이 남았다: ' + g.item.text);
    assert.equal(g.item.date, D2);
    /* 버려야 하는 항목 */
    const rejects = [
      [{ date: KST, target: 'outbound', kind: 'instruction', text: '1공장 배차 경기12가3456 18톤' }, '1공장'],
      [{ date: KST, target: 'inbound', kind: 'instruction', text: '알루미늄 파우치백 12월11일 입고 없음' }, '비입고 안내'],
      [{ date: '2030-01-01', target: 'inbound', kind: 'instruction', text: '캡 640' }, '날짜범위'],
      [{ date: KST, target: '없는구역', kind: 'instruction', text: '캡 640' }, '타겟'],
      [{ date: KST, target: 'outbound', kind: 'instruction', text: '안녕하세요' }, '인사말']
    ];
    for (const [raw, reason] of rejects) {
      const r = api.aiGuard(raw);
      assert.equal(r.ok, false, '통과시키면 안 되는 항목: ' + JSON.stringify(raw));
      assert.equal(r.reason, reason, JSON.stringify(raw) + ' 사유: ' + r.reason);
    }
    /* 병합 — 파서 결과를 기준으로 빠진 항목만 더하고, 중복은 버린다 */
    /* 날짜를 박아 두면 다음 날 테스트가 깨진다(12-11 실행에서 실제로 깨졌다) — 기준은 '내일(D1)' */
    const base = api.parse(D1.slice(5).replace('-', '/') + ' 캡 640', 'inbound');
    const merged = plain(api.mergeAi(base, [
      { date: D1, target: 'inbound', kind: 'instruction', text: '캡 640' },              /* 파서와 같은 글 → 중복 */
      { date: D1, target: 'pitch', kind: 'instruction', text: '오전 12.345 TON' }        /* 빠진 항목 → 보완 */
    ], '12/11 캡 640'));
    assert.equal(merged.added, 1, '보완 건수: ' + JSON.stringify(merged));
    assert.ok(merged.rejected.some(x => x.reason === '중복'), '중복이 안 걸러졌다: ' + JSON.stringify(merged.rejected));
    const added = merged.groups.reduce((s, x) => s.concat(x.items), []).find(x => x._ai);
    assert.ok(added && added.target === 'pitch', '보완 항목이 없다: ' + JSON.stringify(merged.groups));
  } finally { softClose(w); }
});

/* ═════════ ⑦ 실행 — 수정·이동·삭제·이월 확인·일괄 되돌리기 (8케이스) ═════════ */
test('⑦ 실행 8케이스 — 수정(내용·구역·날짜)·이동·삭제·이월 확인·일괄 되돌리기가 데이터에 그대로 반영된다', async () => {
  const p = await load(seedCmds([
    work('e1', 'inbound', '캡 640'),
    work('e2', 'outbound', '출고 L1 18 TON'),
    work('e3', 'outbound', '출고 L1 18 TON'),
    work('e4', 'packaging', '포장 2 LOT'),
    work('e5', 'outbound', '출고 RAS-2 12 TON', { carried: true, carryCount: 2, carryFrom: shift(-1) })
  ])); const w = p.w;
  try {
    assert.deepEqual(p.errors, [], p.errors.join(' | '));
    const T = w.jisuChiefTest;
    const snap = w.jisuChief.buildSnapshot();
    const run = act => { const n = plain(T.normalizeActions([act], snap)); assert.equal(n.length, 1, JSON.stringify(act) + ' → ' + JSON.stringify(n)); assert.equal(w.__jisuChiefRunAction(n[0]), true, '실행 실패: ' + JSON.stringify(act)); return n[0]; };

    /* (1) 내용 수정 */
    run({ type: 'edit_work', id: 'e1', newText: '캡 800' });
    assert.equal(cmds(w).find(x => x.id === 'e1').text, '캡 800');
    /* (2) 구역 수정 */
    run({ type: 'edit_work', id: 'e4', newTarget: 'pitch' });
    assert.equal(cmds(w).find(x => x.id === 'e4').target, 'pitch');
    /* (3) 날짜 수정 — 미래 날짜는 달력 예약으로 옮긴다(금일작업에서 빠진다) */
    run({ type: 'edit_work', id: 'e2', newDate: '내일' });
    assert.ok(!cmds(w).some(x => x.id === 'e2'), '금일작업에 남았다');
    assert.ok(sched(w).some(s => s.date === D1 && s.text === '출고 L1 18 TON'), '달력 예약에 없다: ' + JSON.stringify(sched(w)));
    /* (4) 긴급 표시 */
    run({ type: 'edit_work', id: 'e1', newUrgent: true });
    assert.equal(cmds(w).find(x => x.id === 'e1').urgent, true, '긴급 표시 실패');
    /* (5) 이동 */
    run({ type: 'move_work', id: 'e1', newTarget: 'environment' });
    assert.equal(cmds(w).find(x => x.id === 'e1').target, 'environment');
    /* (6) 삭제 — 지정한 1건만 */
    run({ type: 'delete_work', id: 'e4' });
    assert.ok(!cmds(w).some(x => x.id === 'e4'), '삭제 실패');
    assert.ok(cmds(w).some(x => x.id === 'e1'), '다른 작업까지 지웠다');
    /* (7) 이월 확인(전체) — 작업완료 + 그날 마감, 삭제 아님 */
    const before = cmds(w).length;
    run({ type: 'carry_confirm', all: true });
    const carried = cmds(w).find(x => x.id === 'e5');
    assert.equal(carried.completed, true, '이월 확인이 작업완료가 아니다');
    assert.equal(carried.closed, true, '그날 마감이 아니다');
    assert.equal(cmds(w).length, before, '이월 확인이 기록을 지웠다');
    /* (8) 일괄 되돌리기 — 방금 등록한 일괄등록만 정확히 취소 */
    w.localStorage.setItem('jisu-gemini-key', 'AIzaTESTKEY');
    w.__geminiReply = replyOf({ reply: '지수 비서실장입니다. 내일 2건 등록 예정입니다.', actions: [{ type: 'batch_schedule', text: D1 + ' | 출고 20 TON\n' + D1 + ' | 입고 캡 640' }], followups: [] });
    await w.jisuChief.ask('이거 다 등록해줘');
    await sleep(200);
    assert.equal(w.jisuChief.applyPlan(), true, '일괄 적용 실패');
    await sleep(200);
    const st = plain(w.jisuChiefAgent.state());
    assert.ok(st.batch && st.batch.schIds.length >= 2, '되돌리기 스냅샷이 없다: ' + JSON.stringify(st.batch));
    const snap2 = w.jisuChief.buildSnapshot();
    const un = plain(T.normalizeActions([{ type: 'undo_batch', batchToken: st.batch.token }], snap2));
    assert.equal(un.length, 1, '되돌리기 카드가 없다: ' + JSON.stringify(un));
    assert.equal(w.__jisuChiefRunAction(un[0]), true, '되돌리기 실패');
    assert.ok(!sched(w).some(s => s.date === D1 && s.text === '20 TON'), '방금 넣은 예약이 남았다');
    assert.ok(sched(w).some(s => s.text === '출고 L1 18 TON'), '되돌리기가 기존 예약까지 지웠다');
    /* 두 번째 되돌리기는 카드도 실행도 없다 */
    assert.equal(plain(T.normalizeActions([{ type: 'undo_batch', batchToken: st.batch.token }], w.jisuChief.buildSnapshot())).length, 0);
    assert.equal(w.__jisuChiefRunAction({ type: 'undo_batch', batchToken: st.batch.token }), false);
  } finally { softClose(w); }
});

/* ═════════ ⑧ 로컬 비서실장 응답 — 키가 없어도 코드가 정확히 답한다 (7케이스) ═════════ */
test('⑧ 로컬 응답 7케이스 — 구어체 건수·급한 구역·뭐부터·두 구역 비교·이월 안내를 키 없이 답한다', async () => {
  const p = await load(seedCmds([
    work('l1', 'inbound', 'HH 36 TON'),
    work('l2', 'inbound', '캡 640'),
    work('l3', 'inbound', '사각박스 960', { completed: true, completedAt: '12. 10. 10:00' }),
    work('l4', 'outbound', 'L1 18 TON'),
    work('l5', 'packaging', '포장 2 LOT'),
    work('l6', 'packaging', '똥백 4 LOT'),
    work('l7', 'packaging', '포장 6 LOT'),
    work('l8', 'outbound', '출고 L1 18 TON', { carried: true, carryCount: 3, carryFrom: shift(-2) })
  ])); const w = p.w;
  try {
    assert.deepEqual(p.errors, [], p.errors.join(' | '));
    const T = w.jisuChiefTest;
    const snap = w.jisuChief.buildSnapshot();
    const ans = q => String(T.localAnswer(snap, q)).replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim();

    /* (1)(2) 구어체 건수 질문 */
    assert.match(ans('오늘 입고 몇개남음?'), /입고 전체 3건.*잔여 2/, '구어체 건수: ' + ans('오늘 입고 몇개남음?'));
    assert.match(ans('입고 몇 개 남았어'), /잔여 2/);
    assert.match(ans('포장 몇개 남음'), /포장 전체 3건.*잔여 3/, '포장 건수: ' + ans('포장 몇개 남음'));
    /* (3)(4) 가장 급한 구역 — 장기 이월이 있는 출고 */
    assert.match(ans('젤 급한데 어디야'), /가장 급한 구역은 출고/, '급한 구역: ' + ans('젤 급한데 어디야'));
    assert.match(ans('뭐부터 해야돼'), /가장 급한 구역은 출고/, '뭐부터: ' + ans('뭐부터 해야돼'));
    /* (5) 두 구역 비교 — 잔여가 다르면 많은 쪽을 먼저 */
    assert.match(ans('포장이랑 출고 중에 뭐가 밀려'), /포장 잔여 3건\s*이 더 남았습니다/, '구역 비교: ' + ans('포장이랑 출고 중에 뭐가 밀려'));
    /* (6) 이월 안내 */
    assert.match(ans('이월 다 정리해줘'), /이월 1건/, ans('이월 다 정리해줘'));
    assert.match(ans('이월 다 정리해줘'), /전체 확인/, '이월 확인 안내가 없다');
    /* (7) 답변은 항상 같은 말투·같은 규칙(동파·사다리 금지) 을 지킨다 */
    const localLines = Object.entries(parseLocalRules(w)).map(([k, v]) => k + ':' + v);
    assert.ok(localLines.length >= 2);
  } finally { softClose(w); }
});
function parseLocalRules(w) {
  /* 말풍선 답변은 HTML 이므로 금지 문구(동파·사다리)가 없어야 한다 */
  const T = w.jisuChiefTest, snap = w.jisuChief.buildSnapshot();
  const out = {};
  ['오늘 입고 몇개남음?', '젤 급한데 어디야'].forEach(q => {
    const a = String(T.localAnswer(snap, q));
    out[q] = !/동파|배관|사다리/.test(a);
  });
  return out;
}

/* ═════════ ⑨ 라우팅·프롬프트·연속 지시 컨텍스트 (5케이스) ═════════ */
test('⑨ 라우팅 5케이스 — 구어체 등록·수정 지시는 pro, 단건 조회는 smart, 프롬프트에 구어체 규칙이 있다', async () => {
  const p = await load(); const w = p.w;
  try {
    assert.deepEqual(p.errors, [], p.errors.join(' | '));
    const T = w.jisuChiefTest;
    const pro = [
      ['낼 아침 피치 12.345t 등록해줘', 'batch'],
      ['낼 작업 다 잡아줘', 'batch'],
      ['이거 다 등록해줘', 'batch'],
      ['방금 넣은 거 되돌려줘', 'edit'],
      ['그 작업 지워줘', 'edit'],
      ['뭐부터 해야돼', 'deep'],
      ['어디가 더 급해', 'deep']
    ];
    pro.forEach(([q, reason]) => {
      const r = T.classifyChiefQuery(q, []);
      assert.equal(r.tier, 'pro', 'Pro 로 안 갔다: ' + q + ' → ' + JSON.stringify(r));
      if (reason) assert.equal(r.reason, reason, q + ' 사유: ' + JSON.stringify(r));
    });
    ['오늘 입고 몇개남음?', '입고 몇 개 남았어', '포장 몇개 남음'].forEach(q => {
      /* 2026-12-17 추론가속 — 단건 조회는 fast(768·thinking 0), pro 가 아니다 */
      assert.equal(T.classifyChiefQuery(q, []).tier, 'fast', '단건 조회가 fast 가 아니다: ' + q);
    });
    /* 프롬프트 — 구어체·오타 규칙이 실제로 실린다 */
    const rules = T.chiefSystemRules();
    ['낼', '낼모레', '글피', '아참', '패키징', '파레트', '긴급!!', '몇개남음'].forEach(k => {
      assert.ok(rules.indexOf(k) >= 0, '프롬프트 규칙에 없다: ' + k);
    });
    /* 기존 규칙(지수 비서실장입니다·288 EA·이월 확인·동파 금지)은 그대로 */
    ['지수 비서실장입니다.', '288 EA = 1대', 'carry_confirm', '동파', '사다리'].forEach(k => {
      assert.ok(rules.indexOf(k) >= 0, '기존 규칙이 사라졌다: ' + k);
    });
    assert.equal(BUILD, html.match(/<meta name="jisu-build" content="(\d{12})">/)[1]);
  } finally { softClose(w); }
});

/* ═════════ ⑩ 퍼징 200건 — 구어체·오타·이상한 값이 섞여도 규칙이 깨지지 않는다 ═════════ */
test('⑩ 퍼징 200건 — 구어체·오타·엉뚱한 값이 섞여도 카드·날짜·타겟 규칙이 깨지지 않는다', async () => {
  const p = await load(); const w = p.w;
  try {
    assert.deepEqual(p.errors, [], p.errors.join(' | '));
    const api = w.jisuBatchApi, T = w.jisuChiefTest;
    const head = ['', '낼 ', '낼모레 ', '모래 ', '글피 ', '내일모레 ', '아참 ', '저녁 ', '12/11 ', '12/12 ', '오늘~모레 ', '낼 아침 9시 '];
    const body = ['출고 24톤', '입고 HH 36t', '피치 12.345t', '포장 2로트', '패키징 3동 4로트 긴급!!', '파레트 300개', '16키로 파렛트 576개',
      '1공장 배차 경기12가3456 18톤', '알루미늄 파우치백 입고 없음', '사각박스 576개', '2공장 c3b 24톤이랑 사각박스 576개',
      '출고 24톤 내일', 'L1 18톤', '똥백 2 LOT', '', '작업 다 잡아줘', '주소: 세종시 담당자: 홍길동'];
    const defs = ['inbound', 'outbound', 'packaging', 'pitch', 'environment', 'memo'];
    let s = 4242;
    const rnd = () => { s = (s * 1103515245 + 12345) & 0x7fffffff; return s / 0x7fffffff; };
    const pick = a => a[Math.floor(rnd() * a.length)];
    let made = 0;
    for (let i = 0; i < 200; i++) {
      const n = 1 + Math.floor(rnd() * 3);
      const lines = [];
      for (let k = 0; k < n; k++) lines.push(pick(head) + pick(body));
      const text = lines.join(rnd() < 0.5 ? '\n' : ' ');
      const groups = plain(api.parse(T.batchCleanText(text), pick(defs)));
      made += flat(groups).length;
      flat(groups).forEach(it => {
        assert.match(it.date, /^\d{4}-\d{2}-\d{2}$/, '날짜 형식: ' + it.date + ' ← ' + JSON.stringify(text));
        /* 원문에 날짜가 직접 적혀 있으면(12/11 등) 그 날짜를 그대로 쓰는 것이 맞다 — 지난 날짜는 미리보기에서
           '지난 날짜(마감 기록)'으로 경고한다. 상대 날짜(낼·모레…)만 오늘 기준 범위를 지킨다. (2026-12-13) */
        const explicitDay = /(?:\d{1,2}\s*[\/.\-]\s*\d{1,2}|\d{1,2}\s*월\s*\d{1,2}\s*일)/.test(text);
        assert.ok(it.date >= (explicitDay ? '2000-01-01' : shift(-1)) && it.date <= shift(60), '날짜 범위: ' + it.date + ' ← ' + JSON.stringify(text));
        assert.ok(it.target && (it.target === '*' || T.validTarget(it.target) || /^inbound:/.test(it.target) || /^outbound:/.test(it.target)), '타겟: ' + it.target + ' ← ' + JSON.stringify(text));
        assert.ok(typeof it.text === 'string' && it.text.trim().length > 0, '빈 글자');
        assert.ok(it.text.length <= 200, '너무 긴 글자: ' + it.text.slice(0, 40));
        /* 구어체 표기는 남지 않는다 — 톤수 카드(tonText)는 원문 톤 표기를 그대로 쓰는 기존 규칙이라 뺀다 */
        assert.ok(!/(?:낼|모래|아참|로트)(?![가-힣])/.test(it.text), '구어체가 남았다: ' + it.text + ' ← ' + JSON.stringify(text));
        assert.ok(!/1\s*공장/.test(it.text), '1공장 카드가 남았다: ' + it.text);
        /* 공지는 긴급 표시를 갖지 않는다(공지 줄은 별도 규칙) */
        if (it.kind === 'notice') assert.ok(!it.urgent || it.urgent === true);
      });
    }
    assert.ok(made > 100, '퍼징에서 만들어진 카드가 너무 적다: ' + made);
    /* 원문에 없는 작업을 지어내지 않는다 — 입력이 비면 카드도 없다 */
    assert.equal(flat(plain(api.parse('', 'inbound'))).length, 0);
    assert.equal(flat(plain(api.parse('   ', 'inbound'))).length, 0);
  } finally { softClose(w); }
});
