// 실행: node --test tests/chief-deep-reasoning-20261209.test.js
// 2026-12-09 수뽕 님 — '지수 비서실장 심층 추론' 고도화(빌드 202612090945) 검증.
//  ① 판단·리스크·마감·대비·원인 질문(classifyChiefQuery)이 pro(4096·thinking 1024)로 올라가고,
//     단건 개수 확인("2동 몇 건 남았어")은 fast(768·thinking 0)로 더 빠르게 나가는지 (2026-12-17 추론가속)
//  ② buildChiefCrossCheck() 가 중복 의심·장기 이월·부족 판단 대기·환경 7일+·날씨×입출고·미확인 긴급을
//     스냅샷에서 정확히 계산하는지(순수 함수 단위 검증)
//  ③ selectSmartContext() 가 심층 질문에서 교차 판단 섹션(work·inbound·memos·notices·plans·env)을 보존하는지
//  ④ chiefSystemRules() 에 기존 금지 규칙(동파·배관, 사다리)이 그대로 있고,
//     심층 추론·결론 우선·OpenUI 카드·[교차 점검] 규칙이 더해졌는지
//  ⑤ 키 없는 로컬 폴백에서도 점검 질문이 [교차 점검] 수치와 OpenUI 카드로 답하는지
// 가짜 Firebase + 가짜 IndexedDB + 가짜 fetch: 운영 DB·Web Push·ntfy·Gemini 로 나가지 않는다.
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
const KEY = 'jisu-commands-v1';
const sleep = ms => new Promise(r => setTimeout(r, ms));
const today = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Seoul' }).format(new Date());
const NOW = '12. 09. 09:30';
const BUILD = (html.match(/<meta name="jisu-build" content="(\d{12})">/) || [])[1];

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

/* ── 순수 함수용 가짜 스냅샷 — buildChiefContextSnapshot() 과 같은 모양 ── */
function fakeSnap(over) {
  const base = {
    day: '2026-12-09', weekday: '수', time: '09:30', shift: '주간', weather: '비',
    work: {
      total: 12, done: 4, remaining: 8, working: 2, pending: 6, carried: 2, zones: [
        {
          zone: 'outbound', label: '출고', total: 4, done: 1, remaining: 3, items: [
            { id: 'a', target: 'outbound:C3B', label: '출고 · C3B', status: '대기', text: 'C3B 남경 12 TON', carried: false, review: '', short: false, carryCount: 0 },
            { id: 'b', target: 'outbound:C3B', label: '출고 · C3B', status: '대기', text: 'C3B  남경 12 TON.', carried: false, review: '', short: false, carryCount: 0 },
            { id: 'c', target: 'outbound:L1', label: '출고 · L1', status: '이월', text: 'PAS-L1 8 TON', carried: true, review: '', short: false, carryCount: 2 },
            { id: 'd', target: 'outbound:CP3K', label: '출고 · CP3K', status: '이월', text: 'CP3K 4 TON', carried: true, review: '', short: false, carryCount: 1 }
          ]
        },
        {
          zone: 'inbound', label: '입고', total: 3, done: 1, remaining: 2, items: [
            { id: 'e', target: 'inbound:HH', label: '입고 · HH', status: '완료', text: '사각박스 640', completed: true, carried: false },
            { id: 'f', target: 'inbound:HH', label: '입고 · HH', status: '완료', text: '사각박스 640', completed: true, carried: false },
            { id: 'g', target: 'inbound:SH', label: '입고 · SH', status: '대기', text: '캡 320', goal: '4 박스', done: 2, carried: false, review: 'pending', short: true, carryCount: 0 }
          ]
        },
        { zone: 'packaging', label: '포장', total: 5, done: 2, remaining: 3, items: [] }
      ]
    },
    inbound: { tons: 12.4, rows: 3, bags: 120, lots: [] },
    memos: {
      total: 3, unacked: 2, list: [
        { target: '출고', text: '파렛트 파손', urgent: true, ack: false },
        { target: '전체', text: '안전 교육', urgent: false, ack: false },
        { target: '포장', text: '확인 완료 건', urgent: true, ack: true }
      ]
    },
    notices: [],
    env: {
      done: 5, total: 12, units: [
        { unit: '1,2호기', days: 2, equips: [{ equip: '분체', status: '완료' }] },
        { unit: '3,4호기', days: 9, equips: [{ equip: '분체', status: '대기' }] },
        { unit: '메인통로', days: 7, equips: [{ equip: '2호기', status: '완료' }] },
        { unit: '5,6호기', days: null, equips: [{ equip: '분체', status: '대기' }] }
      ]
    },
    plans: { today: [], tomorrow: [], upcomingCount: 0, upcomingDays: [], addedToday: 0 },
    history: {
      last30: { from: '2026-11-10', to: '2026-12-09', work: 0, done: 0, carry: 0, inboundTons: 0, inboundDays: 0 },
      month: { from: '2026-12-01', to: '2026-12-09', work: 0, done: 0, carry: 0, inboundTons: 0, inboundDays: 0 }
    }
  };
  return Object.assign(base, over || {});
}

/* ───────── 1. 라우팅 ───────── */
test('① 판단·리스크·마감·대비 질문은 pro(4096·thinking 1024), 단건 개수 확인은 fast(768·thinking 0)', async () => {
  const p = await load();
  const c = p.w.jisuChiefTest;
  try {
    assert.deepEqual(p.errors, [], p.errors.join(' | '));
    const judge = [
      '출고 어떻게 해', '이월 어때 괜찮을까', '오늘 마감 문제 없나', '내일 주의할 점 알려줘',
      '이번 주 리스크 뭐야', '오늘 뭐 남았어', '비 오는 날 입고해도 되나', '이월 왜 안 끝나',
      '2동 대신 해줘', '지금 상황 판단해줘', '오늘 브리핑 해줘'
    ];
    judge.forEach(q => {
      const r = c.classifyChiefQuery(q, []);
      /* 2026-12-17 추론가속 — 심층·판단 thinking 예산 3072 → 1024 */
      assert.deepEqual([r.tier, r.reason, r.maxTokens, r.thinkingBudget], ['pro', 'deep', 4096, 1024],
        '심층 라우팅 실패: ' + q + ' → ' + JSON.stringify(r));
    });
    /* 단건 개수·현황 조회는 fast(768·thinking 0)로 더 빠르게 */
    ['2동 몇 건 남았어?', '오늘 입고 현황', '오늘 출고 몇 건이야'].forEach(q => {
      const r = c.classifyChiefQuery(q, []);
      assert.deepEqual([r.tier, r.reason, r.maxTokens, r.thinkingBudget], ['fast', 'normal', 768, 0],
        '단건 조회가 fast(768·0)가 아니다: ' + q + ' → ' + JSON.stringify(r));
    });
    /* 일괄등록은 4096/2048 */
    const b = c.classifyChiefQuery('이 표 일괄등록 해줘', []);
    assert.deepEqual([b.tier, b.reason, b.maxTokens, b.thinkingBudget], ['pro', 'batch', 4096, 2048], '일괄 라우팅: ' + JSON.stringify(b));
    /* 요청 본문에도 상향된 thinking 이 실린다 */
    assert.match(html, /thinkingConfig = \{ thinkingBudget: route\.thinkingBudget \}/, 'thinkingConfig 가 라우팅 예산을 쓰지 않는다');
  } finally { softClose(p.w); }
});

/* ───────── 2. 교차 점검 계산 ───────── */
test('② buildChiefCrossCheck — 중복·장기 이월·부족 판단 대기·환경 7일+·날씨×입출고·미확인 긴급을 정확히 센다', async () => {
  const p = await load();
  const c = p.w.jisuChiefTest;
  try {
    assert.deepEqual(p.errors, [], p.errors.join(' | '));
    const cc = c.buildChiefCrossCheck(fakeSnap());
    assert.equal(cc.dup.groups.length, 1, '중복 의심 쌍이 1개가 아니다: ' + JSON.stringify(cc.dup));
    assert.equal(cc.dup.groups[0].zone, '출고');
    assert.equal(cc.dup.groups[0].count, 2);
    assert.match(cc.dup.groups[0].text, /C3B/, '중복 예시 글자가 없다');
    assert.equal(cc.dup.count, 2, '중복 건수가 2가 아니다(완료 건은 빼야 한다)');
    assert.equal(cc.carry.total, 2, '이월 건수가 2가 아니다: ' + JSON.stringify(cc.carry));
    assert.equal(cc.carry.long, 1, '2회 이상 장기 이월이 1건이 아니다');
    assert.equal(cc.carry.reviewPending, 1, '부족 판단 대기(short·review pending)가 1건이 아니다');
    assert.equal(cc.env.count, 2, '환경 7일+ 호기가 2개가 아니다: ' + JSON.stringify(cc.env));
    assert.equal(Array.from(cc.env.units, u => u.unit + ':' + u.days).join('|'), '3,4호기:9|메인통로:7');
    assert.equal(cc.weather.kind, '비');
    assert.equal(cc.weather.inbound, 2, '입고 잔여가 2가 아니다');
    assert.equal(cc.weather.outbound, 3, '출고 잔여가 3이 아니다');
    assert.match(cc.weather.note, /날씨\(비\)/, '날씨 주의 문구가 없다');
    assert.equal(cc.memo.unacked, 2, '미확인 특이사항이 2가 아니다');
    /* 2026-12-10 `1940` 패치 — 긴급은 '미확인' 건만 센다(확인한 긴급은 제외). 목록의 확인 완료 긴급 1건은 빠진다. */
    assert.equal(cc.memo.urgent, 1, '미확인 긴급이 1이 아니다: ' + JSON.stringify(cc.memo));
    assert.equal(cc.issues, 5, '이상 항목이 5개가 아니다: ' + JSON.stringify(cc.lines));
    assert.match(cc.text, /^\[교차 점검\]/);
    assert.match(cc.text, /중복 의심 1쌍/);
    assert.match(cc.text, /이월 2건 \(2회 이상 장기 1건\) · 부족 판단 대기 1건/);
    assert.match(cc.text, /환경 7일\+ 경과 2개 호기 — 3,4호기\(9일\) · 메인통로\(7일\)/);
    assert.match(cc.text, /입고 잔여 2건 · 출고 잔여 3건/);
    assert.match(cc.text, /미확인 특이사항 2건 \(긴급 1건\)/);
    /* 이상이 없으면 '이상 없음' 1줄만 — 없는 이상을 만들지 않는다 */
    const clean = c.buildChiefCrossCheck(fakeSnap({
      weather: '맑음',
      work: { total: 1, done: 0, remaining: 1, working: 0, pending: 1, carried: 0, zones: [{ zone: 'pitch', label: '피치', total: 1, done: 0, remaining: 1, items: [{ id: 'z', status: '대기', text: '피치 입고 3 TON' }] }] },
      memos: { total: 0, unacked: 0, list: [] }, env: { done: 1, total: 1, units: [{ unit: '1,2호기', days: 1 }] }
    }));
    assert.equal(clean.issues, 0, '이상이 없는데 항목이 생겼다');
    assert.match(clean.text, /이상 없음/);
    /* 정규화: 공백·기호·[긴급] 표식만 다른 글자는 같은 작업으로 본다 */
    assert.equal(c.normWorkText('[긴급] C3B  남경-12 TON.'), c.normWorkText('c3b남경12ton'));
  } finally { softClose(p.w); }
});

/* ───────── 3. 맥락 보존 ───────── */
test('③ selectSmartContext — 심층 판단 질문은 교차 섹션을 보존하고, 단건 질문은 좁게 유지한다', async () => {
  const p = await load();
  const c = p.w.jisuChiefTest;
  try {
    assert.deepEqual(p.errors, [], p.errors.join(' | '));
    const s = fakeSnap();
    const deep = c.selectSmartContext('출고 마감 괜찮을까', s, []);
    assert.equal(deep.mode, 'smart', '구역이 걸린 질문은 선별 모드여야 한다: ' + JSON.stringify(deep));
    assert.equal(deep.crossForced, true, '심층 질문인데 교차 섹션이 강제되지 않았다');
    ['work', 'inbound', 'memos', 'notices', 'plans', 'env'].forEach(k => {
      assert.ok(deep.sections.indexOf(k) >= 0, '심층 질문에서 ' + k + ' 섹션이 빠졌다: ' + JSON.stringify(deep.sections));
    });
    const weather = c.selectSmartContext('비 오는 날 입고해도 되나', s, []);
    assert.ok(weather.sections.indexOf('inbound') >= 0 && weather.sections.indexOf('work') >= 0, '비×입고 질문에 교차 섹션이 없다');
    const simple = c.selectSmartContext('오늘 출고 몇 건이야', s, []);
    assert.equal(simple.crossForced, false, '단건 질문까지 전체 맥락을 싣는다');
    assert.ok(simple.sections.indexOf('work') >= 0);
    assert.ok(simple.sections.indexOf('env') < 0, '단건 질문에 환경 섹션까지 실었다: ' + JSON.stringify(simple.sections));
    /* 스냅샷 프롬프트에 교차 점검이 실제로 붙는다 */
    const brief = p.w.jisuChief.snapshotBrief(s, '입고 마감 괜찮을까', []);
    assert.match(brief, /\[교차 점검\]/, '프롬프트에 [교차 점검] 이 없다');
    assert.match(brief, /중복 의심 1쌍/);
    assert.match(brief, /\[부족 판단 대기\]/, '작업 줄에 부족 판단 대기 표시가 없다');
  } finally { softClose(p.w); }
});

/* ───────── 4. 시스템 규칙 ───────── */
test('④ chiefSystemRules — 기존 금지 규칙 유지 + 심층 추론·결론 우선·OpenUI·[교차 점검] 규칙 추가', async () => {
  const p = await load();
  const w = p.w;
  try {
    assert.deepEqual(p.errors, [], p.errors.join(' | '));
    const rules = w.jisuChiefTest.chiefSystemRules();
    /* 기존 규칙 100% 유지 */
    assert.match(rules, /지수 비서실장입니다\./);
    assert.match(rules, /동파·배관 동결 안내는 하지 말 것/);
    assert.match(rules, /사다리/, '사다리 안내 금지 규칙이 사라졌다');
    assert.ok(rules.indexOf('고소작업') < 0, '금지 문구 수를 늘리는 고소작업 표현이 규칙에 들어갔다');
    assert.match(rules, /\[적용 확인\]을 누를 때 반영/, '실행 전 완료 금지 규칙이 사라졌다');
    assert.match(rules, /save_memory\(text\)/);
    assert.match(rules, /batch_schedule/);
    /* 새 심층 규칙 */
    assert.match(rules, /심층 질문 판별/);
    assert.match(rules, /심층 답변 형식\(최대 3~4문장\)/);
    assert.match(rules, /첫 문장에 핵심 결론과 원픽 추천/);
    assert.match(rules, /OpenUI 카드\(MetricRow·Banner·CarryList·ShipTable·ZoneCard\)/);
    assert.match(rules, /\[교차 점검\] 은 대시보드 코드가 계산한 사실입니다/);
    assert.match(rules, /결론 우선/);
    assert.match(rules, /심층 추론 규칙/);
    /* 문자 대화 프롬프트도 같은 지시를 싣는다 */
    const sys = w.jisuChiefTest.snapshotBrief(w.jisuChief.buildSnapshot(), '오늘 뭐 남았어', []);
    assert.ok(sys.length > 0);
    assert.match(html, /심층 답변 형식\(최대 3~4문장\)/);
    assert.match(html, /mailLinkIntent\(text\)/, '메일 연동 의도 처리 경로가 사라졌다');
  } finally { softClose(w); }
});

/* ───────── 5. 로컬 폴백 — [교차 점검] + OpenUI ───────── */
test('⑤ 키 없는 로컬 폴백에서도 점검 질문이 [교차 점검] 수치와 OpenUI 배너·KPI 로 답한다', async () => {
  const p = await load({
    [KEY]: JSON.stringify([
      { id: 'o1', target: 'outbound:C3B', kind: 'instruction', text: 'C3B 남경 12 TON', at: NOW, day: today },
      { id: 'o2', target: 'outbound:C3B', kind: 'instruction', text: 'C3B  남경 12 TON', at: NOW, day: today },
      { id: 'o3', target: 'outbound:L1', kind: 'instruction', text: 'PAS-L1 8 TON', at: NOW, day: today, carried: true, carryFrom: 'x', carryCount: 2 },
      { id: 'i1', target: 'inbound', kind: 'instruction', text: '사각박스 640 EA', at: NOW, day: today }
    ]),
    'jisu-memos-v1': JSON.stringify([
      { id: 'm1', target: '*', text: '파렛트 파손 보고', urgent: true, at: NOW, day: today },
      { id: 'm2', target: '*', text: '안전 교육 안내', at: NOW, day: today, ack: true }
    ]),
    'jisu-env-log-v1': JSON.stringify([{ unit: '3,4', day: '2026-11-29' }])
  });
  const w = p.w;
  try {
    assert.deepEqual(p.errors, [], p.errors.join(' | '));
    const snap = w.jisuChief.buildSnapshot();
    const cc = w.jisuChiefTest.buildChiefCrossCheck(snap);
    assert.ok(cc.dup.groups.length >= 1, '시드 데이터의 중복을 잡지 못했다: ' + JSON.stringify(cc.dup));
    assert.ok(cc.carry.total >= 1, '이월을 잡지 못했다');
    assert.ok(cc.memo.unacked >= 1, '미확인 특이사항을 잡지 못했다');
    assert.ok(cc.env.count >= 1, '환경 7일+ 를 잡지 못했다: ' + JSON.stringify(cc.env));
    const local = w.jisuChiefTest.localAnswer(snap, '오늘 리스크 점검해줘');
    assert.match(String(local), /교차 점검에서 이상 징후/);
    assert.match(String(local), /중복 의심/);
    assert.match(String(local), /환경 7일\+/);
    await w.jisuChief.ask('오늘 리스크 점검해줘');
    await sleep(250);
    const wraps = w.document.querySelectorAll('#cbMsgs .cb-oui-wrap');
    assert.ok(wraps.length >= 1, '로컬 폴백에서 OpenUI 카드가 그려지지 않았다');
    const wrap = wraps[wraps.length - 1];
    assert.ok(wrap.querySelector('.cb-oui-banner'), '교차 점검 배너가 없다');
    assert.match(wrap.textContent, /중복|이월|환경/, '배너에 교차 점검 내용이 없다: ' + wrap.textContent.slice(0, 120));
    assert.ok(wrap.querySelector('.cb-oui-metric'), '교차 점검 KPI 가 없다');
  } finally { softClose(w); }
});

/* ───────── 6. 빌드 동기화 ───────── */
test('⑥ 빌드 — jisu-build · sw.js 머리말 · 보조 스크립트·지도 캐시 버스팅이 이번 빌드로 맞춰져 있다', () => {
  const build = (html.match(/<meta name="jisu-build" content="(\d{12})">/) || [])[1];
  assert.equal(build, BUILD, 'jisu-build 가 이번 빌드가 아니다: ' + build);
  const sw = fs.readFileSync(path.join(__dirname, '..', 'JISU', 'sw.js'), 'utf8');
  assert.ok(sw.indexOf('jisu-sw ' + BUILD) >= 0, 'sw.js 머리말이 이번 빌드가 아니다');
  const all = html.match(/202612082300|202612090945/g) || [];
  assert.ok(all.every(v => v === BUILD), '옛 빌드 표기가 남아 있다');
  ['./qr-gen.js?v=' + BUILD, 'plant-map.webp?v=' + BUILD, 'plant-map-rain.webp?v=' + BUILD, 'plant-map-snow.webp?v=' + BUILD]
    .forEach(s => assert.ok(html.indexOf(s) >= 0, '캐시 버스팅이 이번 빌드가 아니다: ' + s));
  /* 2026-12-18: login-gate.js 만 별도 꼬리표(?v=202612181220)로 올렸다 — 페이지 빌드 꼬리표·다른 에셋은 그대로 */
  var _lgv = (html.match(/login-gate\.js\?v=(\d{12})/) || [])[1];
  assert.ok(_lgv && _lgv >= BUILD, 'login-gate.js 캐시 버스팅이 빌드보다 뒤처졌다: ' + _lgv);
  assert.ok(fs.readFileSync(path.join(__dirname, 'README.md'), 'utf8').indexOf(BUILD) >= 0, 'tests/README.md 에 이번 빌드가 없다');
});

/* ── JSDOM 로더 ── */
async function load(seedExtra) {
  const opt = {};
  const errors = [];
  const vc = new VirtualConsole();
  const envOnly = m => /Not implemented: (HTMLCanvasElement\.prototype\.getContext|window\.scrollTo)/.test(m);
  vc.on('jsdomError', e => { const m = String(e.message || e); if (!envOnly(m)) errors.push('jsdom: ' + m.slice(0, 200)); });
  vc.on('error', (...a) => { const m = a.map(String).join(' '); if (!envOnly(m)) errors.push('error: ' + m.slice(0, 200)); });
  const fake = makeFakeFirebase();
  const seed = Object.assign({ [KEY]: '[]', 'jisu-memos-v1': '[]' }, seedExtra || {});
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
      w.fetch = () => Promise.resolve({ ok: true, status: 200, json: () => Promise.resolve({}), text: () => Promise.resolve('') });
      w.XMLHttpRequest = class { open() { } send() { } setRequestHeader() { } addEventListener() { } };
      w.JISU_SCHEDULE_APPLY_TIME = { hour: 23, minute: 59 };
      w.__jisuClosed = false; w.__jisuTimers = new Set();
      const _st = w.setTimeout.bind(w), _si = w.setInterval.bind(w);
      w.setTimeout = (fn, ms, ...a) => { const id = _st(() => { w.__jisuTimers.delete(id); if (!w.__jisuClosed) fn(...a); }, ms); w.__jisuTimers.add(id); return id; };
      w.setInterval = (fn, ms, ...a) => { const id = _si(() => { if (!w.__jisuClosed) fn(...a); }, ms); w.__jisuTimers.add(id); return id; };
      Object.entries(seed).forEach(([k, v]) => w.localStorage.setItem(k, v));
    }
  });
  opened.push(dom.window);
  await sleep(1700);
  return { w: dom.window, dom, errors };
}
