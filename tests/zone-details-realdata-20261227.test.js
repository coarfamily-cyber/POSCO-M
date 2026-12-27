// 실행: NODE_PATH=/workspace/node_modules node --test tests/zone-details-realdata-20261227.test.js
// 2026-12-27 수뽕 님 승인 — "ZONE_DETAILS(입고·출고·포장·피치)의 가짜 숫자와 센서 로그를 전부 제거하고
//   실제 DB/금일작업 데이터로 교체(없으면 0건/집계 전 표시)해 주세요."
//   · JISU/index.html 의 <script id="jisu-zone-details-js"> 안 window.jisuBuildZoneDetails(zoneKey) 를 가짜 환경에서 실행.
//     - 빈 DB → 0건 / 집계 전 / "등록된 금일 작업·특이사항이 없습니다." 정직 표시
//     - 목업 금일작업·특이사항·입고 중량일지·피치 작업일지 주입 → 건수·완료·남음·이월·톤수·최신 내역 정확 집계
//     - openZoneModal · renderInlineZoneDetails 는 JSDOM 에서 <img onerror> 를 태그가 아닌 글자로만 표시(XSS 방어)
//   · 네트워크·운영 DB·Web Push·ntfy 로 나가지 않는다.
const fs = require('fs');
const path = require('path');
const assert = require('assert/strict');
const { test } = require('node:test');

const html = fs.readFileSync(path.join(__dirname, '..', 'JISU', 'index.html'), 'utf8');

let JSDOM = null;
try { JSDOM = require('jsdom').JSDOM; } catch (_) { JSDOM = null; }

const BLOCK_START = '<script id="jisu-zone-details-js">';
const bs = html.indexOf(BLOCK_START);
const be = html.indexOf('</script>', bs);
const zoneSrc = (bs > -1 && be > bs) ? html.slice(bs + BLOCK_START.length, be) : '';

const ozs = html.indexOf('function openZoneModal(zoneKey) {');
const oze = html.indexOf('function openBuildingModal(bldgKey) {', ozs);
const openZoneSrc = (ozs > -1 && oze > ozs) ? html.slice(ozs, oze) : '';

const TODAY = '2026-12-27';
const YDAY = '2026-12-26';

const FAKE_STRINGS = [
  '512 Ton', '428 Ton', '98.7%', '19:18:01', 'BAY #A', '2대 대기', '3대 상차중', '84 PLT/h', '96.4%',
  '4기 모두 정상', '742 °C', '99.1%', '2.4 bar', '19:17:42', '19:16:15', '19:14:03', '19:15:29', '19:12:48',
  '19:17:55', '19:16:30', '19:13:12', '19:18:05', '19:15:40', '19:11:22', '입고 검수 합격률', '하차 대기 차량',
  '챔버 내부 온도', '공정 수율', '내부 압력', '설비 종합효율', '로봇 패커 상태', '시간당 처리량', '금일 누적 입고', '금일 누적 출고',
];
/* '실시간 설비 및 센서 로그' 는 동별 모달(#detailModal 기본 제목)에만 남는다 — 구역 모달은 열 때 '금일 작업 · 특이사항 내역' 으로 바꾼다 */

function makeStorage(seed) {
  const m = Object.assign({}, seed || {});
  return {
    getItem: k => (Object.prototype.hasOwnProperty.call(m, k) ? m[k] : null),
    setItem: (k, v) => { m[k] = String(v); },
    removeItem: k => { delete m[k]; },
    _raw: m
  };
}

/* 페이지의 공용 헬퍼와 같은 규칙의 최소 스텁 (실제 페이지에서도 이 헬퍼들이 존재) */
function pageHelpers(win) {
  win.jisuKstYmd = () => TODAY;
  win.jisuParseNum = function (raw) {
    let s = String(raw == null ? '' : raw).trim().replace(/[A-Za-z가-힣]+/g, ' ').trim();
    if (!s) return NaN;
    if (/^[+-]?\d{1,3}(?:,\d{3})+(?:\.\d+)?$/.test(s)) return Number(s.replace(/,/g, ''));
    if (/^[+-]?\d+,\d{1,2}$/.test(s)) return Number(s.replace(',', '.'));
    return Number(s.replace(/,/g, ''));
  };
  win.jisuGoalQty = function (t) {
    const s = String(t == null ? '' : t);
    const re = /(\d+(?:,\d{3})*(?:[.,]\d+)?)\s*(TON|톤|KG|kg|EA|BAG|개|대|건)(?![A-Za-z0-9가-힣])/g;
    let m, last = null, lastTon = null;
    while ((m = re.exec(s))) { last = m; if (/^(TON|톤)$/i.test(m[2])) lastTon = m; }
    const pick = lastTon || last;
    if (!pick) return null;
    const u = /^(톤|ton)$/i.test(pick[2]) ? 'TON' : pick[2].toUpperCase();
    return { n: win.jisuParseNum(pick[1]), u: u };
  };
  win.jisuPitchBag = function (row) {
    let a = parseFloat(row && row.grind1), b = parseFloat(row && row.grind2);
    a = isFinite(a) ? a : 0; b = isFinite(b) ? b : 0;
    return Math.round((a + b) * 1000) / 1000;
  };
  win.jisuDedupeInboundRows = function (archivedRows, activeRows) {
    const seen = new Set();
    return [].concat(archivedRows || [], activeRows || []).filter(function (r) {
      if (!r) return false;
      if (!r.rid) return true;
      if (seen.has(r.rid)) return false;
      seen.add(r.rid); return true;
    });
  };
  win.jisuIsCarryover = function (x) {
    if (!x || x.closed || x.kind === 'notice' || x.completed) return false;
    const td = TODAY, d = x.day || '';
    if (x.origDay && x.origDay < td) return true;
    if (Number(x.carryCount) > 0) return true;
    return !!(d && d < td);
  };
  return win;
}

function boot(seed, opts) {
  const o = opts || {};
  const win = {};
  if (o.helpers !== false) pageHelpers(win);
  else win.jisuKstYmd = () => TODAY;
  const doc = { getElementById: () => null, querySelectorAll: () => [], addEventListener: () => {} };
  const ls = makeStorage(seed);
  const factory = new Function('window', 'document', 'localStorage',
    zoneSrc + '\n;return { build: window.jisuBuildZoneDetails, esc: window.jisuZoneDetailEsc };');
  const api = factory(win, doc, ls);
  return Object.assign(api, { win, ls });
}

const BASE_CMDS = [
  { id: 'in_done', target: 'inbound', kind: 'instruction', text: '입고 A 12 TON', at: '2026-12-27 08:10', day: TODAY, completed: true, completedAt: '2026-12-27 09:05', done: 12, crew: '2조' },
  { id: 'in_work', target: 'inbound:coil', kind: 'instruction', text: '입고 코일 하차', at: '09:20', day: TODAY, working: true },
  { id: 'in_carry', target: 'inbound', kind: 'instruction', text: '입고 B 8 TON', at: '07:40', day: TODAY, carryCount: 2, origDay: YDAY },
  { id: 'in_notice', target: 'inbound', kind: 'notice', text: '입고 공지', at: '08:00', day: TODAY },
  { id: 'in_closed', target: 'inbound', kind: 'instruction', text: '마감된 입고 작업', at: '06:00', day: TODAY, completed: true, closed: true },
  { id: 'demo_dispatch_1', target: 'inbound', kind: 'instruction', text: '데모 작업', at: '06:10', day: TODAY },
  { id: 'in_yday', target: 'inbound', kind: 'instruction', text: '어제 입고 작업', at: '2026-12-26 08:00', day: YDAY, completed: true, closed: true },
  { id: 'out_done', target: 'outbound', kind: 'instruction', text: '출고 L1 18 TON', at: '10:00', day: TODAY, completed: true }
];

const BASE_MEMOS = [
  { id: 'm1', target: 'inbound', text: '입고 자재 파손 확인', at: '08:45', day: TODAY, ack: false },
  { id: 'm2', target: 'outbound', text: '출고 도크 지연', at: '10:30', day: TODAY, ack: true },
  { id: 'm3', target: 'inbound', text: '어제 특이사항', at: '2026-12-26 09:00', day: YDAY, ack: true }
];

const BASE_INBOUND = {
  [TODAY]: {
    rows: [{ rid: 'r1', kg: '1,000' }, { rid: 'r2', kg: '2500' }, { rid: 'r3', kg: '0' }],
    archivedRows: [{ rid: 'r1', kg: '1,000' }, { rid: 'ra', kg: '500' }],
    workState: 'work'
  }
};

const BASE_PITCH = {
  [TODAY]: { grind1: '4', grind2: '2.5', add1s: ['RPB1'], workState: 'done' }
};

function seedAll() {
  return {
    'jisu-commands-v1': JSON.stringify(BASE_CMDS),
    'jisu-memos-v1': JSON.stringify(BASE_MEMOS),
    'jisu-inbound-records-v1': JSON.stringify(BASE_INBOUND),
    'jisu-pitch-records-v1': JSON.stringify(BASE_PITCH)
  };
}

/* ═══════════════════════ ① 정적 검사 ═══════════════════════ */
test('① 정적 — ZONE_DETAILS 가짜 수치·센서 로그 0건 · 정적 라벨 4종 유지 · 실데이터 빌더 노출 · 보호 대상 불변', () => {
  assert.ok(zoneSrc.length > 2000, 'jisu-zone-details-js 블록을 찾지 못했다');
  assert.ok(openZoneSrc.length > 800, 'openZoneModal 블록을 찾지 못했다');

  /* 가짜 수치·센서 로그 문구 — index.html 전체에서 0건 */
  for (const s of FAKE_STRINGS) {
    assert.equal(html.includes(s), false, '가짜 문구가 남아 있다: ' + s);
  }

  /* ZONE_DETAILS 리터럴에는 정적 라벨만 있고 metrics / logs 배열이 없다 */
  const zdStart = zoneSrc.indexOf('const ZONE_DETAILS = {');
  const zdEnd = zoneSrc.indexOf('/* 구역 상세 실데이터 집계기');
  const literal = zoneSrc.slice(zdStart, zdEnd);
  assert.ok(zdStart > -1 && zdEnd > zdStart, 'ZONE_DETAILS 리터럴 경계를 찾지 못했다');
  assert.doesNotMatch(literal, /\bmetrics\s*:/, 'ZONE_DETAILS 에 metrics 가 남아 있다');
  assert.doesNotMatch(literal, /\blogs\s*:/, 'ZONE_DETAILS 에 logs 가 남아 있다');
  for (const label of ['INBOUND RECEIVING · 입고 구역', '원자재 입고 및 품질 검수 구역', 'OUTBOUND LOGISTICS · 출고 구역', 'PACKAGING PROCESS · 포장 공정', 'PITCH COATING · 피치 공정']) {
    assert.ok(literal.includes(label), '정적 라벨이 사라졌다: ' + label);
  }
  assert.equal((literal.match(/^\s{6}(outbound|inbound|packaging|pitch): \{/gm) || []).length, 4, 'ZONE_DETAILS 키 4종이 아니다');

  /* 실제 데이터 소스만 사용 */
  for (const key of ['jisu-commands-v1', 'jisu-memos-v1', 'jisu-inbound-records-v1', 'jisu-pitch-records-v1']) {
    assert.ok(zoneSrc.includes(key), '실데이터 소스가 없다: ' + key);
  }
  assert.ok(zoneSrc.includes('window.jisuBuildZoneDetails = build;'), 'window.jisuBuildZoneDetails 노출이 없다');
  assert.ok(zoneSrc.includes('등록된 금일 작업·특이사항이 없습니다.'), '빈 DB 정직 문구가 없다');
  assert.ok(zoneSrc.includes("'집계 전'"), '집계 전 표시가 없다');

  /* openZoneModal·인라인 렌더러 — 동적 문자열을 textContent 로만 넣는다 */
  assert.ok(openZoneSrc.includes("window.jisuBuildZoneDetails(zoneKey)"), 'openZoneModal 이 실데이터 빌더를 쓰지 않는다');
  assert.ok(openZoneSrc.includes("lt.textContent = '금일 작업 · 특이사항 내역'"), '모달 내역 제목 문구가 없다');
  assert.ok(openZoneSrc.includes('txt.textContent = String(l == null ? \'\' : l)'), '로그 textContent 삽입이 없다');
  assert.doesNotMatch(openZoneSrc, /grid\.innerHTML\s*=\s*info\.metrics/, '지표를 innerHTML 로 넣는다');
  assert.ok(html.includes('id="modalLogsTitle"'), 'modalLogsTitle id 가 없다');
  assert.equal(html.split('실시간 설비 및 센서 로그').length - 1, 2, '기본 제목은 동별 모달(기본값+복원)에만 남아야 한다');
  assert.ok(html.includes('window.jisuRenderInlineZoneDetails = renderInlineZoneDetails;'), '인라인 렌더러 노출이 없다');
  assert.doesNotMatch(html.slice(html.indexOf('function renderInlineZoneDetails'), html.indexOf('window.jisuRenderInlineZoneDetails = renderInlineZoneDetails;')), /innerHTML/, '인라인 렌더러가 innerHTML 을 쓴다');

  /* 보호 대상 불변 */
  assert.equal((html.match(/function escHtml\s*\(/g) || []).length, 3, '기존 escHtml 3곳 개수가 바뀌었다');
  assert.equal(html.split('id="chiefBubble"').length - 1, 1, '#chiefBubble 이 1개가 아니다');
  assert.equal(html.split('id="cbInput"').length - 1, 1, '#cbInput 이 1개가 아니다');
  assert.equal(html.split('id="cbCallRow"').length - 1, 1, '#cbCallRow 가 1개가 아니다');
  assert.ok(html.includes('window.jisuSafeHtml = { safeUrl: safeUrl, safeAttr: safeAttr }'), 'safeUrl/safeAttr 가 그대로가 아니다');
  assert.ok(html.includes('function normalizeTtsPronunciation('), 'TTS 발음 교정이 그대로가 아니다');
  assert.ok(html.includes('var JisuPromptShieldV33 =') || html.includes('JisuPromptShieldV33'), 'SI-V33 모듈이 그대로가 아니다');
});

/* ═══════════════════════ ② 빈 DB 정직 표시 ═══════════════════════ */
test('② 빈 DB — 4구역 모두 0건 / 집계 전 / "등록된 금일 작업·특이사항이 없습니다." (지어내기 0)', () => {
  const a = boot({});
  for (const key of ['inbound', 'outbound', 'packaging', 'pitch']) {
    const d = a.build(key);
    assert.ok(d, '빌더 결과 없음: ' + key);
    assert.equal(d.metrics.length, 3, key + ' KPI 3칸이 아니다');
    assert.deepEqual(d.metrics.map(m => m.label), ['전체 작업', '남은 작업', '합계 톤수']);
    assert.deepEqual(d.metrics.map(m => m.value), ['0건', '0건', '집계 전'], key);
    assert.deepEqual(d.logs, ['등록된 금일 작업·특이사항이 없습니다.'], key);
    assert.deepEqual(d.counts, { total: 0, done: 0, working: 0, remain: 0, carry: 0, tonGoal: 0, tonDone: 0, inbound: null, pitch: null });
    for (const s of FAKE_STRINGS) assert.equal(JSON.stringify(d).includes(s), false, '빈 DB 결과에 가짜 문구: ' + s);
  }
  assert.equal(a.build('unknown'), null, '알 수 없는 구역은 null 이어야 한다');
});

/* ═══════════════════════ ③ 목업 데이터 정확 집계 ═══════════════════════ */
test('③ 입고 — 금일작업 3건(완료 1 · 작업중 1 · 이월 1) · 입고 중량일지 4 TON · 최신 내역 순서', () => {
  const a = boot(seedAll());
  const d = a.build('inbound');

  assert.equal(d.category, 'INBOUND RECEIVING · 입고 구역');
  assert.equal(d.title, '원자재 입고 및 품질 검수 구역 (1동~3동 하단)');
  assert.equal(d.counts.total, 3, '마감·데모·어제·타구역 제외하고 3건');
  assert.equal(d.counts.done, 1);
  assert.equal(d.counts.working, 1);
  assert.equal(d.counts.remain, 2);
  assert.equal(d.counts.carry, 1);
  assert.equal(d.counts.tonGoal, 20);
  assert.equal(d.counts.tonDone, 12);

  assert.deepEqual(d.metrics.map(m => m.value), ['3건', '2건', '4 TON']);
  assert.deepEqual(d.metrics.map(m => m.sub), ['완료 1건', '작업중 1건 · 이월 1건', '입고 중량일지 4 BAG']);
  assert.deepEqual(d.logs, [
    '08:00 · 공지 · 입고 공지',
    '07:40 · 이월 · 입고 B 8 TON',
    '09:20 · 작업중 · 입고 코일 하차',
    '09:05 · 완료 · 입고 A 12 TON',
    '08:45 · 특이사항 · 입고 자재 파손 확인 (미확인)',
    '입고 중량일지 · 4 BAG · 4 TON · 입고중'
  ]);
  /* 중량일지: archived ra(500)·r1(1000) + active r2(2500)·r3(0) = 4000kg = 4 TON (active 의 중복 rid r1 은 제외, kg 0 인 r3 는 BAG 4 에 포함) */
  assert.equal(d.counts.inbound.bags, 4);
  assert.equal(d.counts.inbound.ton, 4);
  assert.equal(d.counts.inbound.state, 'work');
});

test('③ 출고 — 작업지시 톤수(18 TON) 완료 1건 정확 · 타구역·어제 항목 제외', () => {
  const a = boot(seedAll());
  const d = a.build('outbound');
  assert.equal(d.counts.total, 1);
  assert.equal(d.counts.done, 1);
  assert.equal(d.counts.remain, 0);
  assert.deepEqual(d.metrics.map(m => m.value), ['1건', '0건', '18 / 18 TON']);
  assert.equal(d.metrics[2].sub, '완료 / 목표(작업지시 톤수)');
  assert.deepEqual(d.logs, [
    '10:00 · 완료 · 출고 L1 18 TON',
    '10:30 · 특이사항 · 출고 도크 지연 (확인)'
  ]);
});

test('③ 포장 — 등록 작업 없음(0건 / 0건 / 집계 전 / 빈 안내)', () => {
  const a = boot(seedAll());
  const d = a.build('packaging');
  assert.deepEqual(d.metrics.map(m => m.value), ['0건', '0건', '집계 전']);
  assert.deepEqual(d.logs, ['등록된 금일 작업·특이사항이 없습니다.']);
});

test('③ 피치 — 작업일지 분쇄 6.5 BAG(작업완료)만 표시 · 톤수는 지어내지 않고 집계 전', () => {
  const a = boot(seedAll());
  const d = a.build('pitch');
  assert.equal(d.counts.total, 0);
  assert.equal(d.counts.pitch.bags, 6.5);
  assert.equal(d.counts.pitch.state, 'done');
  assert.deepEqual(d.metrics.map(m => m.value), ['0건', '0건', '집계 전']);
  assert.equal(d.metrics[2].sub, '분쇄 6.5 BAG · 톤수 기록 없음');
  assert.deepEqual(d.logs, ['피치 작업일지 · 분쇄 6.5 BAG · 작업완료']);
});

test('③ 공용 헬퍼가 없는 환경에서도 같은 결과(내부 폴백) · 입고 기록은 kg 0 이면 0 TON 그대로 표시', () => {
  const a = boot(seedAll(), { helpers: false });
  const d = a.build('inbound');
  assert.equal(d.counts.total, 3);
  assert.equal(d.counts.done, 1);
  assert.equal(d.counts.carry, 1);
  assert.equal(d.counts.inbound.bags, 4);
  assert.equal(d.counts.inbound.ton, 4);
  assert.deepEqual(d.metrics.map(m => m.value), ['3건', '2건', '4 TON']);

  const b = boot({ 'jisu-inbound-records-v1': JSON.stringify({ [TODAY]: { rows: [{ rid: 'z', kg: '0' }], workState: 'work' } }) });
  const dz = b.build('inbound');
  assert.equal(dz.metrics[2].value, '0 TON', '기록은 있는데 중량 0 → 지어내지 않고 0 TON');
  assert.equal(dz.counts.inbound.bags, 1);
});

test('③ 내역 12건 초과 시 최신 12건 + "… 외 N건" 으로 자른다', () => {
  const cmds = [];
  for (let i = 0; i < 15; i++) cmds.push({ id: 'x' + i, target: 'outbound', kind: 'instruction', text: '출고 작업 ' + i, at: '0' + (i < 10 ? i + 1 : 9) + ':00', day: TODAY });
  const a = boot({ 'jisu-commands-v1': JSON.stringify(cmds) });
  const d = a.build('outbound');
  assert.equal(d.counts.total, 15);
  assert.equal(d.logs.length, 13);
  assert.equal(d.logs[12], '… 외 3건');
});

/* ═══════════════════════ ④ XSS 방어 ═══════════════════════ */
test('④ XSS — 빌더는 원문 문자열만 돌려주고(데이터), 렌더러는 textContent 로만 넣는다', () => {
  const PAY = '<img src=x onerror="window.__pwned=1">';
  const a = boot({
    'jisu-commands-v1': JSON.stringify([{ id: 'x1', target: 'inbound', kind: 'instruction', text: PAY, at: '08:00', day: TODAY }]),
    'jisu-memos-v1': JSON.stringify([{ id: 'm1', target: 'inbound', text: PAY, at: '08:30', day: TODAY }])
  });
  const d = a.build('inbound');
  assert.ok(d.logs.some(l => l.includes(PAY)), '빌더는 원문 데이터를 그대로 담아야 한다');
  assert.ok(openZoneSrc.includes('textContent = String(l == null'), '로그는 textContent 로만 넣는다');
  assert.ok(openZoneSrc.includes('textContent = String(m.value == null'), '지표 값은 textContent 로만 넣는다');
  assert.ok(openZoneSrc.includes('textContent = String(m.sub)'), '지표 보조줄은 textContent 로만 넣는다');
});

test('④ XSS (JSDOM) — <img onerror> 가 로그·지표·인라인 패널에서 태그가 아니라 글자로만 표시된다', { skip: !JSDOM }, () => {
  const PAY = '<img src=x onerror="window.__pwned=1">';
  const dom = new JSDOM(`<!doctype html><html><body>
    <div id="modalCategory"></div><div id="modalTitle"></div><div id="modalSubtitle"></div>
    <div id="modalLogsTitle"></div><div id="modalMetricsGrid"></div><ul id="modalLogs"></ul>
    <div id="detailModal" class="hidden"></div>
    <div id="inlinePanel" data-inline-details="inbound"></div>
  </body></html>`, { url: 'https://example.test/', runScripts: 'outside-only' });
  const w = dom.window;

  w.localStorage.setItem('jisu-commands-v1', JSON.stringify([
    { id: 'x1', target: 'inbound', kind: 'instruction', text: PAY, at: '08:00', day: TODAY },
    { id: 'x2', target: 'inbound', kind: 'instruction', text: PAY + ' 5 TON', at: '08:10', day: TODAY, completed: true, short: true, done: 1 }
  ]));
  w.localStorage.setItem('jisu-memos-v1', JSON.stringify([{ id: 'm1', target: 'inbound', text: PAY, at: '08:30', day: TODAY }]));
  pageHelpers(w);

  /* 같은 window 전역에서 스크립트 블록 + openZoneModal 실행 (페이지와 같은 전역 렉시컬 ZONE_DETAILS) */
  w.eval(zoneSrc + '\n' + openZoneSrc + '\n;window.__openZoneModal = openZoneModal;');
  w.__openZoneModal('inbound');

  const doc = w.document;
  assert.equal(doc.querySelectorAll('#modalLogs img').length, 0, '로그에 img 태그가 생기면 안 된다');
  assert.equal(doc.querySelectorAll('#modalMetricsGrid img').length, 0, '지표에 img 태그가 생기면 안 된다');
  assert.equal(w.__pwned, undefined, 'onerror 가 실행되면 안 된다');
  const logTexts = Array.from(doc.querySelectorAll('#modalLogs li')).map(li => li.textContent);
  assert.ok(logTexts.some(t => t.includes(PAY)), '로그가 글자 그대로 들어가야 한다');
  assert.ok(!doc.querySelector('#modalLogs').innerHTML.includes('<img'), '로그 innerHTML 에 태그가 있으면 안 된다');
  const metricText = doc.getElementById('modalMetricsGrid').textContent;
  assert.ok(!doc.getElementById('modalMetricsGrid').innerHTML.includes('<img'), '지표 innerHTML 에 태그가 있으면 안 된다');
  assert.equal(doc.getElementById('modalLogsTitle').textContent, '금일 작업 · 특이사항 내역');
  assert.ok(doc.getElementById('detailModal').classList.contains('flex'), '모달은 열린다');
  assert.ok(metricText.includes('전체 작업'));

  /* 인라인 패널 렌더러 — 같은 데이터로 그림 */
  w.jisuRenderInlineZoneDetails(doc);
  const panel = doc.getElementById('inlinePanel');
  assert.equal(panel.querySelectorAll('img').length, 0, '인라인 패널에 img 태그가 생기면 안 된다');
  assert.ok(!panel.innerHTML.includes('<img'), '인라인 패널 innerHTML 에 태그가 있으면 안 된다');
  assert.ok(panel.textContent.includes(PAY), '인라인 패널에 글자 그대로 표시돼야 한다');
  assert.ok(panel.textContent.includes('전체 작업'));
  assert.equal(w.__pwned, undefined);
});
