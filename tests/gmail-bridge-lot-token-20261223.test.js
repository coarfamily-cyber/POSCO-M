// 실행: node --test tests/gmail-bridge-lot-token-20261223.test.js
// 2026-12-23 12:16 메일(`FW: (12/21 기준) 음극재 12월 출하 일정 공유`) 실제 실행 로그에서 확인된 버그 2건:
//   ① 한 줄로 뭉친 포워딩 본문에서 LOT 번호 뒤에 표 텍스트('구분1주차합계12/1…')가 통째로 달라붙어
//      카드 한 장이 수천 자로 부풀던 문제 → 표/서명 경계·LOT 문자 경계에서 절단.
//   ② CFG.PUSH_TOKEN 이 비어 있으면 ScriptProperties('PUSH_TOKEN') 를 읽지 못해
//      mail-bridge / Web Push 가 401 로 튕기던 문제 → getPushToken_() 폴백.
// Gmail·DB·푸시·Firebase 로 나가지 않는다 — 파서 구간 + 스텁(PropertiesService·UrlFetchApp·Utilities)만 쓴다.
const fs = require('fs');
const path = require('path');
const assert = require('node:assert/strict');
const { test } = require('node:test');

const FILE = path.join(__dirname, '..', 'JISU', 'gmail-bridge.txt');
const src = fs.readFileSync(FILE, 'utf8');

function parserBlock(text) {
  const b = text.indexOf('// ==== PARSER-BEGIN ====');
  const e = text.indexOf('// ==== PARSER-END ====');
  assert.ok(b > 0 && e > b, 'PARSER-BEGIN/END 구간을 찾지 못했습니다');
  return text.slice(b, e);
}
const P = new Function(parserBlock(src) + '\n;return JISU_MAIL_PARSER;')();

/* ── 스텁 샌드박스 (PropertiesService·UrlFetchApp·Utilities·Logger) ───── */
function sandbox(opts) {
  opts = opts || {};
  const prelude = [
    'var __calls = [];',
    'var __logs = [];',
    'var __props = ' + JSON.stringify(opts.props || {}) + ';',
    'var __propsThrow = ' + (opts.propsThrow ? 'true' : 'false') + ';',
    'var __code = ' + (opts.code || 200) + ';',
    'var __body = ' + JSON.stringify(opts.body || '{"ok":true,"value":null,"etag":"\\"e1\\""}') + ';',
    'var Logger = { log: function (m) { __logs.push(String(m)); } };',
    'var console = { log: function (m) { __logs.push(String(m)); } };',
    'var PropertiesService = { getScriptProperties: function () {',
    '  if (__propsThrow) throw new Error("no script properties");',
    '  return { getProperty: function (k) { return Object.prototype.hasOwnProperty.call(__props, k) ? __props[k] : null; } };',
    '} };',
    'var Utilities = { sleep: function () {} };',
    'var UrlFetchApp = { fetch: function (url, o) { __calls.push({ url: url, opt: o || {} });',
    '  return { getResponseCode: function () { return __code; }, getContentText: function () { return __body; } };',
    '} };'
  ].join('\n');
  const tail = '\n;return { CFG: CFG, P: JISU_MAIL_PARSER, calls: __calls, logs: __logs,' +
    ' getPushToken_: getPushToken_, bridgeCall_: bridgeCall_, sendPush_: sendPush_ };';
  return new Function(prelude + '\n' + src + tail)();
}

/* 실제 12/23 12:16 메일 로그 모양 — LOT 바로 뒤에 표 텍스트가 붙은 한 줄 본문 */
function gluedMail(tail) {
  return 'Subject: FW: (12/21 기준) 음극재 12월 출하 일정 공유 안녕하십니까. 세종음극재공장입니다. ' +
    '◈ GS Yuasa ◆12/22 포스코인터 CP14G1450kg( 18 ton):015 26100 059 - 12 ~ 015 26100 063 -03' + tail +
    ' ◈ LG 에너지솔루션 ◆ 12/22 오창 C3B600kg(1.2ton): 001 2605240 045 B02D - 08~09 감사합니다. 홍관표';
}

test('① LOT 뒤에 붙은 표 텍스트(구분1주차합계12/1…)를 절단한다', () => {
  const r = P.parse(gluedMail('구분1주차합계12/1 12/2 12/3 12/4 12/7 12/8 12/9 12/10 12/14 12/15 12/16 12/17 12/18'), '2026-12-21');
  assert.equal(r.items.length, 2, JSON.stringify(r.items));
  const l1 = r.items.find(c => c.date === '2026-12-22' && c.target === 'outbound:L1');
  assert.ok(l1, JSON.stringify(r.items));
  assert.equal(l1.text, '출고 · L1 PAS-L1 18 TON (450 KG · LOT 01526100059-12~01526100063-03)');
  assert.ok(!/구분|합계|주차/.test(l1.text), '표 텍스트가 남았습니다: ' + l1.text);
  assert.ok(l1.text.length < 120, '카드가 비정상적으로 깁니다: ' + l1.text.length);
  const c3b = r.items.find(c => c.target === 'outbound:C3B');
  assert.match(c3b.text, /\(600 KG · LOT 0012605240045B02D-08~09\)$/);
});

test('② 표/서명 경계 — 합계·LG에너지·삼성SDI·SKON·Panasonic·GS Yuasa·감사합니다 에서 모두 끊는다', () => {
  const boundaries = [
    '구분2주차합계12/21',
    '합계12/21',
    'LG에너지솔루션',
    'LG 에너지솔루션',
    '삼성SDI',
    '삼성 SDI',
    'SKON',
    'Panasonic',
    'GS Yuasa',
    '감사합니다. 홍관표',
    '본 메일은 지정된 수신자만'
  ];
  for (const b of boundaries) {
    const r = P.parse(gluedMail(b + ' 12/22 12/23'), '2026-12-21');
    const l1 = r.items.find(c => c.date === '2026-12-22' && c.target === 'outbound:L1');
    assert.ok(l1, b + ' → ' + JSON.stringify(r.items));
    assert.ok(l1.text.endsWith('LOT 01526100059-12~01526100063-03)'), b + ' → ' + l1.text);
    assert.ok(!r.items.some(c => /12\/2[0-9]|삼성|LG에너지|Panasonic|Yuasa|감사합니다/.test(c.text)), b + ' → ' + JSON.stringify(r.items));
  }
});

test('③ LOT 에 쓸 수 없는 글자 경계에서도 끊는다 (오염된 LOT 번호 정리)', () => {
  const r = P.parse(gluedMail('가나다 12/22'), '2026-12-21');
  const l1 = r.items.find(c => c.target === 'outbound:L1');
  assert.ok(l1, JSON.stringify(r.items));
  assert.equal(l1.text, '출고 · L1 PAS-L1 18 TON (450 KG · LOT 01526100059-12~01526100063-03)');

  /* 정상 LOT 는 그대로 보존된다 (회귀) */
  const ok = P.parse('◈GS Yuasa\n◆12/22\n포스코인터 CP14G1 450kg (18ton) : 01526100059-12 ~ 01526100063-03', '2026-12-21');
  assert.equal(ok.items.length, 1);
  assert.equal(ok.items[0].text, '출고 · L1 PAS-L1 18 TON (450 KG · LOT 01526100059-12~01526100063-03)');
});

test('④ PUSH_TOKEN — CFG 가 비면 ScriptProperties.PUSH_TOKEN 을 사용하고 공백을 정리한다', () => {
  const box = sandbox({ props: { PUSH_TOKEN: '  TEST-PROP-TOKEN  ' } });
  assert.equal(box.CFG.PUSH_TOKEN, '');
  assert.equal(box.getPushToken_(), 'TEST-PROP-TOKEN');
});

test('⑤ bridgeCall_ 요청 본문에 ScriptProperties.PUSH_TOKEN 이 실린다', () => {
  const box = sandbox({ props: { PUSH_TOKEN: 'TEST-PROP-TOKEN' } });
  const out = box.bridgeCall_({ op: 'get', key: 'jisu-commands-v1' });
  assert.equal(out.ok, true);
  assert.equal(box.calls.length, 1);
  assert.equal(box.calls[0].url, box.CFG.BRIDGE_URL);
  const payload = JSON.parse(box.calls[0].opt.payload);
  assert.equal(payload.op, 'get');
  assert.equal(payload.token, 'TEST-PROP-TOKEN');
});

test('⑥ sendPush_ Authorization Bearer 헤더에 ScriptProperties.PUSH_TOKEN 이 실린다', () => {
  const box = sandbox({ props: { PUSH_TOKEN: 'TEST-PROP-TOKEN' } });
  const res = box.sendPush_('제목', '내용', 'tag');
  assert.equal(res.ok, true);
  assert.equal(box.calls.length, 1);
  assert.equal(box.calls[0].url, box.CFG.PUSH_URL);
  assert.equal(box.calls[0].opt.headers.Authorization, 'Bearer TEST-PROP-TOKEN');
});

test('⑦ CFG.PUSH_TOKEN 이 있으면 그 값이 우선하고, 둘 다 없으면 빈 문자열·헤더 없음', () => {
  const box = sandbox({ props: { PUSH_TOKEN: 'TEST-PROP-TOKEN' } });
  box.CFG.PUSH_TOKEN = ' TEST-CFG-TOKEN ';
  assert.equal(box.getPushToken_(), 'TEST-CFG-TOKEN');
  box.sendPush_('제목', '내용', 'tag');
  assert.equal(box.calls[0].opt.headers.Authorization, 'Bearer TEST-CFG-TOKEN');

  const none = sandbox({ props: {} });
  assert.equal(none.getPushToken_(), '');
  none.bridgeCall_({ op: 'get', key: 'jisu-commands-v1' });
  assert.equal(JSON.parse(none.calls[0].opt.payload).token, '');
  none.sendPush_('제목', '내용', 'tag');
  assert.ok(!('Authorization' in none.calls[1].opt.headers), JSON.stringify(none.calls[1].opt.headers));
});

test('⑧ PropertiesService 조회가 실패해도 예외 없이 빈 문자열 (조용한 폴백)', () => {
  const box = sandbox({ propsThrow: true });
  assert.equal(box.getPushToken_(), '');
  box.sendPush_('제목', '내용', 'tag');
  assert.ok(!('Authorization' in box.calls[0].opt.headers));
});

test('⑨ 소스 사양 — getPushToken_ 이 두 통로에 쓰이고 testAll_ 에 새 회귀 케이스가 있다', () => {
  assert.doesNotThrow(() => new Function(src));
  assert.match(src, /function getPushToken_\(\)/);
  assert.match(src, /getScriptProperties\(\)\.getProperty\('PUSH_TOKEN'\)/);
  assert.match(src, /req\.token = getPushToken_\(\);/);
  assert.match(src, /if \(pushToken\) headers\['Authorization'\] = 'Bearer ' \+ pushToken;/);
  assert.ok(!/req\.token = CFG\.PUSH_TOKEN/.test(src), 'bridgeCall_ 이 아직 CFG.PUSH_TOKEN 만 읽습니다');
  assert.match(src, /LOT 뒤 표 텍스트 절단\(구분1주차합계\)/);
  /* 시크릿 값이 코드에 박혀 있지 않다 */
  assert.equal((src.match(/PUSH_TOKEN:\s*'[^']+'/g) || []).length, 0);
});


/* ── 2026-12-23 14:05 실제 수신 메일(발신 인사~서명만 발췌 — 개인 연락처 제외) ──────────
   한 줄로 뭉친 본문 끝에 ◆`27.01/04 말련 · ◆`27.01/07 천진 CP1S 행과 12·1월 주차 표 전체가 붙어 온다. */
const REAL_JAN_MAIL = "안녕하십니까. 세종음극재공장 홍관표입니다. 12/23기준 세종음극재공장 출하일정 공유드립니다. (12/28 삼성SDI 천진 4ton 취소) ◈LG 에너지솔루션 ◆ 12/28 남경 (ESNJ) CP6L 600kg (1.2ton) : 008 2505190 154 B0510L -02,03 ◆ 12/29 오창 C3B600kg(12.6ton): 001 2608220 073 A92D ~ 001 2608220 076 A92D -03 ◈ 삼성 SDI ( 품질대기 ) ◆`27.01/04 삼성 SDI 말련 CP1S400kg(32ton): 0005 26120 269 72 0005 26120 271 72 0005 26120 280 72 ~ 0005 26120 287 72 ◆`27.01/07 삼성 SDI 천진 CP1S400kg(5.6ton): 0005 26120 268 72 -03~08 0005 26120 288 72 구분 1주차 합계 12/1 12/2 12/3 12/4 12/7 12/8 12/9 12/10 12/11 12/14 12/15 12/16 12/17 12/18 12/21 12/22 12/23 12/24 12/25 12/28 12/29 12/30 12/31 합 계 70.0 146.0 108.4 35.0 52.5 70.0 70.0 153.0 82.5 55.0 70.0 52.5 118.0 52.5 55.0 112.0 35.0 40.2 82.6 70.0 1,530.2 LG에너지솔루션 1.2 12.6 13.8 오창 C3B 12.6 12.6 CP6L 남경(ESNJ) C3B CP6L 1.2 1.2 남경(ESNA) C3B 남경(ESNB) C3B CP8L 폴란드(ESWA) C3B 삼성SDI 40.0 38.4 48.0 30.0 48.0 20.0 4.0 228.40 천안 CP1S 320kg 400kg 500kg 말련 1공장 (SDIEM PJ5C) CP1S 320kg 6.4 6.40 400kg 32.0 48.0 48.0 128.00 500kg 40.0 30.0 20.0 90.00 천진 (SDITB) CP1S 240kg 400kg 4.0 4.00 480kg SKON 20.0 41.5 61.5 서산 CP11C 600kg EUE 중국(SKOJ) 헝가리(SKOH2) 미국(SKBA) CP3K 600kg 포스코인터내셔널 중국(SKOJ) CP6K 500kg 20.0 41.5 61.5 Ultium Cells Ultium 1 (Ohio) CP6L 600kg 600kg Ultium 2 (Tennessee) CP6L 600kg 600kg Panasonic 70.0 70.0 70.0 35.0 52.5 70.0 70.0 105.0 52.5 35.0 70.0 52.5 70.0 52.5 35.0 52.5 35.0 35.0 70.0 70.0 1,172.5 PENA CN19G1 1공장 35.0 35.0 35.0 17.5 35.0 35.0 17.5 210.0 CN19G1 2공장 70.0 70.0 70.0 52.5 70.0 70.0 70.0 52.5 70.0 52.5 70.0 35.0 52.5 35.0 70.0 52.5 962.5 GS Yuasa 36.0 18.0 54.0 포스코인터 CP14G1(PAS-L1) 2공장 36.0 18.0 54.0 구분 1주차 2주차 3주차 4주차 합계 1/4 1/5 1/6 1/7 1/8 1/11 1/12 1/13 1/14 1/15 1/18 1/19 1/20 1/21 1/22 1/25 1/26 1/27 1/28 1/29 합 계 119.5 52.5 86.0 75.6 70.0 84.5 70.0 52.5 86.0 70.0 82.5 84.5 70.0 78.0 70.0 70.0 70.0 70.0 1,361.6 LG에너지솔루션 오창 C3B CP6L 남경(ESNJ) C3B CP6L 남경(ESNA) C3B 남경(ESNB) C3B CP8L 폴란드(ESWA) C3B 삼성SDI 32.0 16.0 5.6 32.0 16.0 32.0 48.0 181.60 천안 CP1S 320kg 400kg 500kg 말련 1공장 (SDIEM PJ5C) CP1S 320kg 400kg 32.0 16.0 32.0 16.0 32.0 48.0 176.00 500kg 천진 (SDITB) CP1S 240kg 400kg 5.6 5.60 480kg SKON 30.0 30.0 60.0 서산 CP11C 600kg EUE 중국(SKOJ) 헝가리(SKOH2) 미국(SKBA) CP3K 600kg 포스코인터내셔널 중국(SKOJ) CP6K 500kg 30.0 30.0 60.0 Ultium Cells Ultium 1 (Ohio) CP6L 600kg 600kg Ultium 2 (Tennessee) CP6L 600kg 600kg Panasonic 87.5 52.5 70.0 70.0 70.0 52.5 70.0 52.5 70.0 70.0 52.5 52.5 70.0 70.0 70.0 70.0 70.0 1,120.0 PENA CN19G1 1공장 35.0 17.5 52.5 CN19G1 2공장 52.5 52.5 70.0 70.0 70.0 35.0 70.0 52.5 70.0 70.0 52.5 52.5 70.0 70.0 70.0 70.0 70.0 1,067.5 GS Yuasa 포스코인터 CP14G1(PAS-L1) 2공장 감사합니다. 홍관표";

test('⑩ 실제 14:05 메일 — `27.01/07 삼성SDI 천진 → 2027-01-07 outbound(달력 예약), 표 텍스트 0·오늘 금일작업 0', () => {
  const r = P.parse(REAL_JAN_MAIL, '2026-12-23');
  assert.equal(r.warnings.length, 0, JSON.stringify(r.warnings));
  assert.equal(r.items.length, 3, JSON.stringify(r.items.map(c => [c.date, c.target, c.text.slice(0, 40)])));
  const jan = r.items.find(c => c.date === '2027-01-07');
  assert.ok(jan, JSON.stringify(r.items));
  assert.equal(jan.target, 'outbound');
  assert.equal(jan.text, '삼성 SDI 천진 CP1S400 KG(5.6 TON): 0005 26120 268 72 -03~08 0005 26120 288 72');
  assert.ok(!/구분|합계|주차|12\/1|C3B/.test(jan.text), '표/다른 고객사 텍스트가 남았습니다: ' + jan.text);
  const mal = r.items.find(c => c.date === '2027-01-04');
  assert.ok(mal, JSON.stringify(r.items));
  assert.equal(mal.target, 'outbound');
  assert.match(mal.text, /^삼성 SDI 말련 CP1S400 KG\(32 TON\): 0005 26120 269 72/);
  const c3b = r.items.find(c => c.date === '2026-12-29');
  assert.ok(c3b && c3b.target === 'outbound:C3B' && /0012608220073A92D~0012608220076A92D-03/.test(c3b.text), JSON.stringify(r.items));
  assert.ok(!r.items.some(c => c.date === '2026-12-23'), '오늘 날짜로 잘못 떨어졌습니다: ' + JSON.stringify(r.items));
  for (const c of r.items) {
    assert.ok(!/구분|주차|합 ?계/.test(c.text), '표 텍스트가 카드에 섞였습니다: ' + c.text.slice(0, 120));
    assert.ok(c.text.length < 150, '카드가 비정상적으로 깁니다(' + c.text.length + '): ' + c.text.slice(0, 120));
  }
  const built = P.build(r.items, '2026-12-23', '12. 23. 14:07');
  assert.equal(built.commands.length, 0, '오늘 금일작업으로 들어가면 안 됩니다: ' + JSON.stringify(built.commands));
  const sch = built.schedules.find(s => s.date === '2027-01-07');
  assert.ok(sch && sch.target === 'outbound' && sch.by === '지수-메일자동등록', JSON.stringify(built.schedules));
});

test('⑪ 백틱 + 2자리 연도 YY.MM/DD 날짜 파싱', () => {
  const d1 = P.leadDates('`27.01/07 삼성 SDI 천진 CP1S400 KG(5.6 TON): 0005', '2026-12-23');
  assert.ok(d1 && d1.dates.length === 1 && d1.dates[0] === '2027-01-07', JSON.stringify(d1));
  const d2 = P.leadDates('27.01.07 삼성 SDI 천진', '2026-12-23');
  assert.ok(d2 && d2.dates[0] === '2027-01-07', JSON.stringify(d2));
  const d3 = P.leadDates('`26.12.31 입고 20 TON', '2026-12-23');
  assert.ok(d3 && d3.dates[0] === '2026-12-31', JSON.stringify(d3));

  /* ◆ 표시 없이 백틱 날짜로 시작하는 한 줄도 2027-01-07 outbound 로 */
  const r = P.parse('`27.01/07 삼성 SDI 천진 CP1S400 KG(5.6 TON): 0005 26120 268 72 -03~08 0005 26120 288 72 구분 1주차 합계 12/1 12/2 12/3', '2026-12-23');
  assert.equal(r.items.length, 1, JSON.stringify(r.items));
  assert.equal(r.items[0].date, '2027-01-07');
  assert.equal(r.items[0].target, 'outbound');
  assert.ok(!/구분|합계/.test(r.items[0].text), r.items[0].text);
});

test('⑫ 표 머리글 전면 절단 — 모든 최종 카드 text 에서 구분·주차·합계 텍스트가 사라진다', () => {
  const r1 = P.parse('12/24 출고 오창 C3B 1.2 TON 구분 2주차 3주차 12/24 52.5 70.0', '2026-12-23');
  assert.equal(r1.items.length, 1, JSON.stringify(r1.items));
  assert.equal(r1.items[0].target, 'outbound:C3B');
  assert.ok(!/구분|주차|52\.5/.test(r1.items[0].text), r1.items[0].text);

  const r2 = P.parse('12/24 출고 CP3K 20 TON 구분 1주차 2주차 3주차 4주차 합계 1/4 1/5 1/6', '2026-12-23');
  assert.equal(r2.items.length, 1, JSON.stringify(r2.items));
  assert.equal(r2.items[0].target, 'outbound:CP3K');
  assert.ok(!/구분|주차|합계|1\/4/.test(r2.items[0].text), r2.items[0].text);

  /* 정상 카드 앞의 고객사 이름은 자르지 않는다 ("출고 LG에너지솔루션 C3B …") */
  const r3 = P.parse('12/24 출고 LG에너지솔루션 C3B 1.2 TON', '2026-12-23');
  assert.equal(r3.items.length, 1, JSON.stringify(r3.items));
  assert.equal(r3.items[0].target, 'outbound:C3B');
  assert.match(r3.items[0].text, /LG에너지솔루션 C3B 1\.2 TON/);
});

test('⑬ 삼성SDI 천진/CP1S 는 outbound:C3B 가 아니라 일반 outbound 로 매핑된다', () => {
  const r = P.parse('27.01/07 삼성 SDI 천진 CP1S400 KG(5.6 TON): 0005 26120 268 72 -03~08 0005 26120 288 72 C3B 오창', '2026-12-23');
  assert.equal(r.items.length, 1, JSON.stringify(r.items));
  assert.equal(r.items[0].target, 'outbound');
  assert.ok(!r.items.some(c => c.target === 'outbound:C3B'), JSON.stringify(r.items));
});

test('⑭ 표 날짜별 합계 카드("출하 합계 70 TON")는 표 절단에 지워지지 않는다 (회귀)', () => {
  const r = P.parse('12/29 출하 합계 70.0 TON', '2026-12-23');
  assert.equal(r.items.length, 1, JSON.stringify(r.items));
  assert.equal(r.items[0].target, 'outbound');
  assert.equal(r.items[0].text, '합계 70.0 TON');
  const r2 = P.parse('12/29 출하 합계 70.0 TON 구분 1주차 합계 12/1 12/2 12/3', '2026-12-23');
  assert.equal(r2.items.length, 1, JSON.stringify(r2.items));
  assert.equal(r2.items[0].text, '합계 70.0 TON');
});
