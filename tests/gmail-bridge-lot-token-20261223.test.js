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
