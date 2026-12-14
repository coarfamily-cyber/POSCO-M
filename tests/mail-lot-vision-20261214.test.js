// 실행: node --test tests/mail-lot-vision-20261214.test.js
// 2026-12-14 수뽕 님 첨부 `Posco M Jisu 메일자동등록 Lot배정 인라인일정표이미지 파싱패치 20261214`
//   실제 한비로 메일(10950.jpg · 10952.jpg)을 gmail-bridge.txt 가 못 읽던 원인 4가지:
//     ① ◈고객사 / ◆M/D / 품목 LOT 배정 본문(출고·출하 낱말 없음)
//     ② 본문 하단 월간 출하 일정표가 인라인 이미지(<img>) ③ 제목에 출하·출고 없이 품목만
//     ④ 본문 LOT 와 이미지 표에 같은 건이 중복 기재
// 요구: 2공장 출하 4종(C3B·CP3K·PAS-L1·CN19G1 2공장)만 카드가 되고, 1공장·CP6L·CP8L·CP1S·CP11C·CP6K 는
//       제외, 줄바꿈된 LOT 번호가 '00052612026272 TON' 같은 가짜 카드가 되지 않으며, 본문+이미지
//       중복은 (날짜+품목+톤수) 기준 1건으로 병합된다.
// Gmail·DB·푸시·Gemini 로 나가지 않는다 — 파서 구간 + 스텁(PropertiesService·UrlFetchApp·Utilities)만 쓴다.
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

/* Guthub·Vercel 봇 차단 회귀용 CFG 값은 파일에서 그대로 읽는다 */
function cfgArray(name) {
  const m = src.match(new RegExp('\\b' + name + ':\\s*(\\[[^\\]]*\\])'));
  assert.ok(m, 'CFG.' + name + ' 를 찾지 못했습니다');
  return new Function('return ' + m[1])();
}
const CFG = { allowSenders: cfgArray('ALLOW_SENDERS'), subjectKeywords: cfgArray('SUBJECT_KEYWORDS') };

/* ── 실제 메일 본문(10950.jpg · 10952.jpg) ─────────────────────────────── */
const MAIL_10950 = [
  '◈LG에너지솔루션',
  '◆12/24',
  '오창 C3B 600kg (1.2ton) : 0012605240045B02D-08~09',
  '◆12/28',
  '남경(ESNJ) CP6L 600kg (1.2ton) :',
  '0082505190154B0510L-02,03',
  '◈삼성 SDI',
  '(품질대기)',
  '◆12/17',
  '삼성SDI 말련CP1S 400kg (48ton) : 00052612024972 ~',
  '00052612026272',
  '00052612026672',
  '◆12/21',
  '삼성SDI 말련CP1S 500kg (20ton) : 00052611023572-07 ~',
  '00052611023672',
  '00052612026372 ~',
  '00052612026572',
  '00052612027072-06',
  '◈SK온',
  '(품질대기)',
  '◆12/22',
  'SKOJ CP6K 500kg (41.5ton) : 01226110221A91S-06',
  '~01226110231A91S',
  '◈GS Yuasa',
  '◆12/22',
  '포스코인터 CP14G1 450kg (18ton) : 01526100059-12',
  '~ 01526100063-03'
].join('\n');

const MAIL_10952 = [
  '◈SK온',
  '(품질대기)',
  '◆12/22',
  'SKOJ CP6K 500kg (41.5ton) : 01226110221A91S-06',
  '~01226110231A91S',
  '◆12/28',
  'SKOJ CP6K 500kg (30ton) : 01226110232A91S ~',
  '01226120239A91S-04',
  '◈GS Yuasa',
  '◆12/22',
  '포스코인터 CP14G1 450kg (18ton) : 01526100059-12',
  '~ 01526100063-03'
].join('\n');

test('① 10950 메일 → 2공장 출하 2건만 (C3B 오창 · L1 PAS-L1)', () => {
  const r = P.parse(MAIL_10950, '2026-12-14');
  assert.equal(r.items.length, 2, JSON.stringify(r.items));
  const c3b = r.items.find(c => c.date === '2026-12-24');
  assert.ok(c3b, JSON.stringify(r.items));
  assert.equal(c3b.target, 'outbound:C3B');
  assert.match(c3b.text, /C3B 오창 1\.2 TON/);
  assert.match(c3b.text, /0012605240045B02D-08~09/);
  const l1 = r.items.find(c => c.date === '2026-12-22');
  assert.ok(l1, JSON.stringify(r.items));
  assert.equal(l1.target, 'outbound:L1');
  assert.match(l1.text, /L1 PAS-L1 18 TON/);
  assert.match(l1.text, /01526100059-12~01526100063-03/);
});

test('② 10952 메일 → GS Yuasa 1건만 (CP6K 제외)', () => {
  const r = P.parse(MAIL_10952, '2026-12-14');
  assert.equal(r.items.length, 1, JSON.stringify(r.items));
  assert.match(r.items[0].text, /L1 PAS-L1 18 TON/);
  assert.ok(!r.items.some(c => /CP6K/.test(c.text)), 'CP6K 가 카드로 남았습니다');
});

test('③ 줄바꿈된 LOT 번호가 가짜 TON 카드가 되지 않는다', () => {
  const r = P.parse(MAIL_10950, '2026-12-14');
  const fake = r.items.filter(c => /^0?\d{9,}\s*TON$/.test(c.text));
  assert.deepEqual(fake, [], '숫자 이어줄이 카드로 등록됩니다: ' + JSON.stringify(fake));
  assert.ok(!r.items.some(c => /CP1S|CP6L/.test(c.text)), '제외 품목이 카드로 남았습니다');
});

test('④ 2공장 4종 변환 형식 — CN19G1 은 2공장 행만, 1공장 제외', () => {
  const body = [
    '◈Panasonic',
    '◆12/26',
    '2공장 CN19G1 500kg (12ton) : 0159A125-01',
    '◆12/27',
    '1공장 CN19G1 500kg (2ton) : 0159A126-01',
    '◈SK온',
    '◆12/29',
    '헝가리 CP3K 500kg (20ton) : 01226110240A91S-01'
  ].join('\n');
  const r = P.parse(body, '2026-12-14');
  assert.equal(r.items.length, 2, JSON.stringify(r.items));
  const pan = r.items.find(c => c.date === '2026-12-26');
  assert.match(pan.text, /출고 · RAS-2 CN19G1 12 TON/);
  assert.equal(pan.target, 'outbound:RAS-2');
  assert.ok(!r.items.some(c => c.date === '2026-12-27'), '1공장 행이 등록됐습니다');
  const cp3k = r.items.find(c => c.date === '2026-12-29');
  assert.match(cp3k.text, /출고 · CP3K 헝가리 20 TON/);
  assert.equal(cp3k.target, 'outbound:CP3K');
});

test('⑤ ◈·◆ 표시가 없는 일반 메일 파싱은 그대로 (회귀)', () => {
  const r = P.parse('12/15 출고 20 TON 상차\n12/16 입고 18 TON', '2026-12-14');
  assert.equal(r.items.length, 2, JSON.stringify(r.items));
  assert.equal(r.items[0].target, 'outbound');
  assert.equal(r.items[1].target, 'inbound');
});

/* ── 스텁 샌드박스 (PropertiesService·UrlFetchApp·Utilities·Logger) ───── */
function sandbox(opts) {
  opts = opts || {};
  const calls = [];
  const prelude = [
    'var __calls = [];',
    'var __reply = ' + JSON.stringify(opts.reply || '') + ';',
    'var __code = ' + (opts.code || 200) + ';',
    'var __key = ' + (Object.prototype.hasOwnProperty.call(opts, 'key') ? JSON.stringify(opts.key) : '"AIza-TEST-KEY"') + ';',
    'var __logs = [];',
    'var Logger = { log: function (m) { __logs.push(String(m)); } };',
    /* log_ 은 console.log 를 쓴다(Apps Script 실행 로그) — 스텁 없이는 로그를 볼 수 없다 */
    'var console = { log: function (m) { __logs.push(String(m)); } };',
    'var PropertiesService = { getScriptProperties: function () {',
    '  if (__key === null) throw new Error("no script properties");',
    '  return { getProperty: function (k) { return k === "GEMINI_API_KEY" ? __key : null; } };',
    '} };',
    'var Utilities = { base64Encode: function (bytes) { return "B64:" + bytes.length; } };',
    'var UrlFetchApp = { fetch: function (url, o) { __calls.push({ url: url, opt: o });',
    '  return { getResponseCode: function () { return __code; },',
    '           getContentText: function () { return JSON.stringify({ candidates: [{ content: { parts: [{ text: __reply }] } }] }); } };',
    '} };'
  ].join('\n');
  const tail = '\n;return { CFG: CFG, P: JISU_MAIL_PARSER, calls: __calls, logs: __logs,' +
    ' key: getGeminiApiKey_, prompt: buildMatrixVisionPrompt_, extract: extractMatrixFromInlineImages_,' +
    ' merge: mergeLotAndMatrixCards_ };';
  const box = new Function(prelude + '\n' + src + tail)();
  box.blob = (ct, size) => ({ getContentType: () => ct, getBytes: () => new Uint8Array(size) });
  box.msg = (atts) => ({ getAttachments: () => atts });
  return box;
}

const VISION_REPLY = [
  '2026-12-24 | 출고 · C3B 오창 1.2 TON',
  '2026-12-26 | 출고 · RAS-2 CN19G1 0.5 TON (변경)',
  '2026-12-10 | 출고 · CP3K 헝가리 20 TON',
  '- 출고 · CP6L 남경 1.2 TON'
].join('\n');

test('⑥ Gemini 키 — CFG 비면 ScriptProperties, 둘 다 없으면 조용히 건너뜀', () => {
  const box = sandbox({ key: 'AIza-FROM-PROPS' });
  assert.equal(box.key(), 'AIza-FROM-PROPS');
  assert.equal(box.CFG.GEMINI_MODEL, 'gemini-2.5-flash');
  assert.equal(box.CFG.VISION_MIN_BYTES, 15 * 1024);
  assert.equal(box.CFG.VISION_MAX_IMAGES, 3);

  const none = sandbox({ key: null });
  assert.equal(none.key(), '');
  const out = none.extract(none.msg([none.blob('image/png', 30000)]), '2026-12-14');
  assert.deepEqual(out, [], '키가 없는데 이미지 판독을 시도했습니다');
  assert.equal(none.calls.length, 0, '키가 없는데 Gemini 를 호출했습니다');
});

test('⑦ 인라인 이미지 판독 — 15KB 미만·비이미지 제외, 최대 3장, 오늘 이전·마크다운 줄 무시', () => {
  const box = sandbox({ reply: VISION_REPLY });
  const atts = [
    box.blob('image/png', 8000),          // 서명 로고 — 스킵
    box.blob('application/pdf', 90000),   // 이미지 아님 — 스킵
    box.blob('image/png', 20000),
    box.blob('image/jpeg', 21000),
    box.blob('image/png', 22000),
    box.blob('image/png', 23000)          // 4장째 — VISION_MAX_IMAGES 로 제외
  ];
  const lines = box.extract(box.msg(atts), '2026-12-14');
  assert.equal(box.calls.length, 3, 'Gemini 호출 수: ' + box.calls.length);
  /* 같은 스텁 응답 3장이라 줄이 반복된다 — 내용 검사는 중복을 거른 뒤 한다 */
  const uniq = Array.from(new Set(lines));
  const url = box.calls[0].url;
  assert.match(url, /generativelanguage\.googleapis\.com\/v1beta\/models\/gemini-2\.5\-flash:generateContent\?key=AIza\-TEST\-KEY/);
  const payload = JSON.parse(box.calls[0].opt.payload);
  assert.equal(payload.contents[0].parts.length, 2);
  assert.equal(payload.contents[0].parts[1].inline_data.mime_type, 'image/png');
  assert.match(payload.contents[0].parts[0].text, /POSCO-M 세종 음극재 2공장 출하 일정표/);
  assert.match(payload.contents[0].parts[0].text, /2026-12-14/);
  assert.ok(uniq.length > 0, '판독 결과가 비었습니다');
  assert.ok(uniq.every(l => l.slice(0, 10) >= '2026-12-14'), '오늘 이전 날짜가 남았습니다: ' + JSON.stringify(uniq));
  assert.ok(uniq.every(l => !/^-\s/.test(l)), '마크다운 줄이 남았습니다: ' + JSON.stringify(uniq));
  assert.ok(uniq.some(l => /\(변경\)/.test(l)), '(변경) 표시가 사라졌습니다');
  assert.ok(uniq.every(l => l.indexOf(' | ') >= 10), '날짜|내용 구분자가 없습니다: ' + JSON.stringify(uniq));
});

test('⑧ Gemini 응답 오류(HTTP 429)면 조용히 빈 결과, 본문 파싱은 계속', () => {
  const box = sandbox({ reply: VISION_REPLY, code: 429 });
  const out = box.extract(box.msg([box.blob('image/png', 30000)]), '2026-12-14');
  assert.deepEqual(out, []);
  assert.ok(box.logs.some(l => /Gemini 응답 오류: HTTP 429/.test(l)), JSON.stringify(box.logs));
  /* 이미지 줄이 없어도 본문 LOT 파싱은 그대로 동작한다 */
  const r = box.P.parse(MAIL_10952, '2026-12-14');
  assert.equal(r.items.length, 1);
});

test('⑨ 이미지 표 줄이 본문 앞에 붙으면 2공장 4종 카드가 된다', () => {
  const box = sandbox({ reply: VISION_REPLY });
  const lines = box.extract(box.msg([box.blob('image/png', 30000)]), '2026-12-14');
  const body = lines.join('\n') + '\n' + '12/15 출고 20 TON';
  const r = box.P.parse(body, '2026-12-14');
  const prod = r.items.filter(c => /C3B|RAS-2|PAS-L1|CP3K/.test(c.text));
  assert.equal(prod.length, 2, JSON.stringify(r.items));
  assert.ok(r.items.some(c => c.date === '2026-12-24' && /^C3B 오창 1\.2 TON$/.test(c.text)), '이미지 카드 글자: ' + JSON.stringify(r.items));
  assert.ok(r.items.some(c => c.date === '2026-12-15' && /20 TON/.test(c.text)), JSON.stringify(r.items));
});

test('⑩ 본문 LOT + 이미지 표 중복은 (날짜+품목+톤수) 1건으로 병합', () => {
  const box = sandbox({});
  const cards = [
    { date: '2026-12-24', target: 'outbound', kind: 'instruction', text: '출고 · C3B 오창 1.2 TON (600 KG · LOT 0012605240045B02D-08~09)' },
    { date: '2026-12-24', target: 'outbound', kind: 'instruction', text: '출고 · C3B 오창 1.2 TON (변경)' },
    { date: '2026-12-20', target: 'outbound', kind: 'instruction', text: '출고 · CP3K 헝가리 20 TON (500 KG · LOT 01226110240A91S-01)' },
    { date: '2026-12-20', target: 'outbound', kind: 'instruction', text: '출고 · CP3K 헝가리 20 TON (변경)' },
    { date: '2026-12-22', target: 'outbound', kind: 'instruction', text: '출고 · L1 PAS-L1 18 TON' }
  ];
  const merged = box.merge(cards);
  assert.equal(merged.length, 3, JSON.stringify(merged));
  const c3b = merged.find(c => /C3B/.test(c.text));
  assert.match(c3b.text, /\(변경\)/);
  assert.match(c3b.text, /0012605240045B02D-08~09/);
  const cp3k = merged.find(c => /CP3K/.test(c.text));
  assert.match(cp3k.text, /\(변경\)/);
  assert.match(cp3k.text, /LOT 01226110240A91S-01/);
});

test('⑪ 제목에 출하·출고 없이 품목·고객사만 있어도 처리 (WORK_RE 확장)', () => {
  const ok = m => P.shouldProcess(m, CFG) === true;
  assert.equal(ok({ from: 'coar1004@hansungpm.com', subject: 'LG에너지솔루션 LOT 배정', body: MAIL_10950 }), true);
  assert.equal(ok({ from: 'coar1004@hansungpm.com', subject: '품질대기 해제', body: 'CP14G1 18ton' }), true);
  assert.equal(ok({ from: 'coar1004@hansungpm.com', subject: 'GS Yuasa 일정', body: '-' }), true);
  /* 광고·개발 알림 차단은 그대로 */
  assert.equal(P.shouldProcess({ from: 'promo@shop.com', subject: '[광고] 연말 할인 70%', body: '수신거부' }, CFG), false);
  assert.equal(P.shouldProcess({ from: 'POSCO-M <notifications@github.com>', subject: 'Re: [coarfamily-cyber/POSCO-M] 출하 일정표 등록 (PR #23)', body: '' }, CFG), false);
});

test('⑫ 스크립트 전체 구문 + 파서 구간 단독 실행', () => {
  assert.doesNotThrow(() => new Function(src));
  const block = parserBlock(src);
  assert.doesNotThrow(() => new Function(block + '\n;return JISU_MAIL_PARSER;'));
  /* Apps Script 내장 testAll_ 이 새 케이스를 포함한다 */
  assert.match(src, /LOT 본문 2공장 2건만 추출/);
  assert.match(src, /LOT 숫자 이어줄 가짜 카드 없음/);
  assert.match(src, /한 줄 뭉침 메일 2건·경고 0/);
  assert.match(src, /LOT·이미지 중복 병합 2건/);
});

/* ── 실제 수신 메일(2026-12-14 13:35 한비로 포워딩 · 제목 `FW: (12/14 기준) 음극재 12월 출하 일정 공유`) ──
   한비로가 text/plain 을 2,388자 '한 줄'로 보내 ◈◇◆ 로 시작하는 줄이 하나도 없었고,
   품목 코드 뒤에 kg 이 붙어(C3B600kg · CP14G1450kg) \b 경계도 실패해 0건이 나왔다.
   머리말·서명은 같은 모양이되 주소·전화는 가린 사본이다. */
const MAIL_BLOB = [
  '(주)한성 김지수 음극소재사업부/2공장 주임 Tel. 044-715-5015 Fax. 044-715-5016 Mobile. 010-8543-0527 E-mail. staff@example.com 본 메일은 지정된 수신자만을 위한 것이며 수신자외에는 공개, 복사, 배포하거나 다른 목적으로 활용할 수 없습니다. This e-mail and any attachments may contain confidential and/or privileged information.',
  'Date: 2026/12/14 13:35:50 From: "홍관표 " <sender@example.com> To: worker1@example.com,worker2@example.com Cc: worker3@example.com Subject: (12/14 기준) 음극재 12월 출하 일정 공유 안녕하십니까. 세종음극재공장 홍관표입니다. 12/14기준 세종음극재공장 출하일정 공유드립니다.',
  '◈LG 에너지솔루션 ◆ 12/24 오창 C3B600kg(1.2ton): 001 2605240 045 B02D - 08~09 ◆ 12/28 남경 (ESNJ) CP6L 600kg (1.2ton) : 008 2505190 154 B0510L -02,03 ◈ 삼성 SDI ( 품질대기 ) ◆12/17 삼성 SDI 말련 CP1S400kg(48ton): 0005 26120 249 72 ~ 0005 26120 262 72 0005 26120 266 72 ◆12/21 삼성 SDI 말련 CP1S 5 00kg(2 0 ton): 0005 26110 235 72- 07 ~ 0005 26110 236 72 0005 26120 263 72 ~ 0005 26120 265 72 0005 26120 270 72- 06 ◈SK 온 ( 품질대기 ) ◆ 12/22 SKOJ CP6K 500kg(41.5ton): 012 26110 221 A91S -06 ~ 012 26110 231 A91S ◆12/28 SKOJ CP6K 500kg(30ton): 012 26110 232 A91S ~ 012 26120 239 A91S- 04 ◈ GS Yuasa ◆12/22 포스코인터 CP14G1450kg( 18 ton):015 26100 059 - 12 ~ 015 26100 063 -03 감사합니다. 홍관표 세종음극재생산부 세종음극재공장/대리 T. M. 010-8800-2586 E. qkhob@poscofuturem.com * 포스코퓨처엠 미디어채널 : 포스코퓨처엠 NewsRoom , YouTube 포스코퓨처엠TV , Blog 포스코퓨처엠Story 본 메일과 첨부된 자료에는 기밀정보가 포함되어 있을 수 있습니다. 본 메일은 지정된 수신자만을 위한 것이며 수신자외에는 공개, 복사, 배포하거나 다른 목적으로 활용할 수 없습니다. If you have received this e-mail in error, please notify the sender immediately and delete this e-mail and any attachments from your system.'
].join(' ');

test('⑬ 한 줄로 뭉친 실제 메일 → 2건(C3B 오창 · L1 PAS-L1), 경고 0', () => {
  assert.ok(!/\n/.test(MAIL_BLOB), '픽스처가 한 줄이 아닙니다');
  const r = P.parse(MAIL_BLOB, '2026-12-14');
  assert.equal(r.items.length, 2, JSON.stringify(r.items));
  assert.deepEqual(r.warnings, [], '구역 없음 경고가 남았습니다: ' + JSON.stringify(r.warnings));

  const c3b = r.items.find(c => c.date === '2026-12-24');
  assert.ok(c3b, JSON.stringify(r.items));
  assert.equal(c3b.target, 'outbound:C3B');
  assert.match(c3b.text, /^출고 · C3B 오창 1\.2 TON/);
  assert.match(c3b.text, /600 KG/);
  assert.match(c3b.text, /0012605240045B02D-08~09/);

  const l1 = r.items.find(c => c.date === '2026-12-22');
  assert.ok(l1, JSON.stringify(r.items));
  assert.equal(l1.target, 'outbound:L1');
  assert.match(l1.text, /^출고 · L1 PAS-L1 18 TON/);
  assert.match(l1.text, /450 KG/);            /* CP14G1 + 450kg → 450 (1450 아님) */
  assert.ok(!/1450 KG/.test(l1.text), '코드 숫자를 kg 로 읽었습니다: ' + l1.text);
  assert.match(l1.text, /01526100059-12~01526100063-03/);   /* 띄어 쓴 LOT 도 붙여 읽는다 */

  assert.ok(!r.items.some(c => /CP6L|CP1S|CP6K|삼성/.test(c.text)), '제외 품목이 카드로 남았습니다: ' + JSON.stringify(r.items));
  assert.deepEqual(r.items.filter(c => /^0?\d{9,}\s*TON$/.test(c.text)), [], '가짜 TON 카드');
});

test('⑭ ▶ 불릿이 붙은 일반 작업 줄은 LOT 날짜로 삼키지 않는다', () => {
  const body = '◈GS Yuasa\n◆12/22 포스코인터 CP14G1 450kg (18ton) : 01526100059-12 ~ 01526100063-03\n▶ 12/23 출고 20 TON 상차';
  const r = P.parse(body, '2026-12-14');
  assert.equal(r.items.length, 2, JSON.stringify(r.items));
  assert.ok(r.items.some(c => /L1 PAS-L1 18 TON/.test(c.text)), JSON.stringify(r.items));
  assert.ok(r.items.some(c => c.date === '2026-12-23' && /20 TON/.test(c.text)), JSON.stringify(r.items));
});

test('⑮ 일반 줄의 2공장 4종도 출고 하위 버튼으로 — 대시보드 index.html 과 같은 키', () => {
  const T = (line) => {
    const r = P.parse(line, '2026-12-14');
    assert.ok(r.items.length, '카드가 없습니다: ' + line + ' / ' + JSON.stringify(r.warnings));
    return r.items[0];
  };
  assert.equal(T('12/15 출고 C3B 1.2 TON').target, 'outbound:C3B');
  assert.equal(T('12/15 출고 C3B600kg 1.2 TON').target, 'outbound:C3B');   /* 코드에 kg 이 붙어도 */
  assert.equal(T('12/15 출고 CP3K 20 TON').target, 'outbound:CP3K');
  assert.equal(T('12/15 CP3K 5 TON').target, 'outbound:CP3K');             /* 톤수만 있어도 */
  assert.equal(T('12/15 출고 PAS-L1 18 TON').target, 'outbound:L1');
  assert.equal(T('12/15 출고 CP14G1450kg 18 TON').target, 'outbound:L1');
  assert.equal(T('12/15 출고 RAS-2 10 TON').target, 'outbound:RAS-2');
  assert.equal(T('12/15 L1 18t').target, 'outbound:L1');
  /* 앞머리에 다른 구역을 적은 줄·입고 줄은 가로채지 않는다 */
  assert.equal(T('12/15 포장 CP3K 2 LOT').target, 'packaging');
  assert.equal(T('12/15 입고 CP3K 5 TON').target, 'inbound');
  assert.equal(T('12/15 출고 20 TON 상차').target, 'outbound');
});

test('⑯ 본문 LOT(outbound:C3B) + 이미지 판독(outbound) 병합은 하위 버튼을 지킨다', () => {
  const box = sandbox({});
  const merged = box.merge([
    { date: '2026-12-24', target: 'outbound', kind: 'instruction', text: '출고 · C3B 오창 1.2 TON' },
    { date: '2026-12-24', target: 'outbound:C3B', kind: 'instruction', text: '출고 · C3B 오창 1.2 TON (600 KG · LOT 0012605240045B02D-08~09)' }
  ]);
  assert.equal(merged.length, 1, JSON.stringify(merged));
  assert.equal(merged[0].target, 'outbound:C3B');
  assert.match(merged[0].text, /0012605240045B02D-08~09/);
});
