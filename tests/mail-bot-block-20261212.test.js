// 실행: node --test tests/mail-bot-block-20261212.test.js
// 2026-12-12 수뽕 님 지시 "1" — gmail-bridge.txt 가 GitHub·Vercel 봇 알림 메일을
// 현장 작업 메일로 오인해 '📧 메일 확인 필요' 알림을 보내던 문제.
//   실제 메일: Re: [coarfamily-cyber/POSCO-M] 메일 연동: 출하를 출고 구역으로 분류 (PR #22)
//              Re: [coarfamily-cyber/POSCO-M] 메일 연동: 출하 일정표에서 날짜별 합계 등록 (PR #23)
// 요구: 보낸사람·제목이 개발·배포·봇 알림이면 라벨 유무·제목 키워드(출하·출고·일정표)와
//       무관하게 shouldProcess === false, 실제 한비로·사내 작업 메일은 그대로 true.
// Gmail·DB·푸시는 전혀 건드리지 않는다 — gmail-bridge.txt 의 파서 구간만 떼어 실행한다.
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

/* 실제 CFG 값을 파일에서 그대로 읽어 쓴다 (테스트와 배포본이 어긋나지 않게) */
function cfgArray(name) {
  const m = src.match(new RegExp('\\b' + name + ':\\s*(\\[[^\\]]*\\])'));
  assert.ok(m, 'CFG.' + name + ' 를 찾지 못했습니다');
  return new Function('return ' + m[1])();
}
const CFG = { allowSenders: cfgArray('ALLOW_SENDERS'), subjectKeywords: cfgArray('SUBJECT_KEYWORDS') };

const ok = (m) => P.shouldProcess(m, CFG);
const bot = (m) => P.shouldProcess(m, CFG) === false;

/* 실제로 문제였던 GitHub PR 알림 2건 */
const PR22 = {
  from: 'POSCO-M <notifications@github.com>',
  subject: 'Re: [coarfamily-cyber/POSCO-M] 메일 연동: 출하를 출고 구역으로 분류 (PR #22)',
  body: 'coarfamily-cyber merged pull request #22 from coarfamily-cyber/feat-mail-outbound'
};
const PR23 = {
  from: 'POSCO-M <notifications@github.com>',
  subject: 'Re: [coarfamily-cyber/POSCO-M] 메일 연동: 출하 일정표에서 날짜별 합계 등록 (PR #23)',
  body: 'coarfamily-cyber merged pull request #23'
};

test('① 실제 GitHub PR 알림 2건은 라벨이 붙어 있어도 무시', () => {
  assert.equal(bot(PR22), true, 'PR #22 제목이 처리 대상으로 남았습니다');
  assert.equal(bot(PR23), true, 'PR #23 제목이 처리 대상으로 남았습니다');
  assert.equal(bot({ ...PR22, hasSrcLabel: true }), true, 'POSCO-M-자동등록 라벨이 붙어도 무시해야 합니다');
  assert.equal(bot({ ...PR23, hasSrcLabel: true }), true);
  /* 제목에 출하·출고·일정표가 모두 있어도 마찬가지 */
  assert.deepEqual(CFG.subjectKeywords.filter(k => PR23.subject.indexOf(k) >= 0).sort(),
    ['일정표', '출하'].sort());
});

test('② 개발·배포 봇 발신자는 제목과 무관하게 무시', () => {
  const froms = [
    'POSCO-M <notifications@github.com>',
    'GitHub <noreply@github.com>',
    'vercel[bot] <notifications@github.com>',
    'Vercel <noreply@vercel.com>',
    'Firebase <noreply@firebase.com>',
    '"github-actions[bot]" <notifications@github.com>',
    'dependabot[bot] <support@github.com>',
    'Netlify <noreply@netlify.com>',
    'Sentry <noreply@sentry.io>'
  ];
  froms.forEach((from) => {
    const m = { from, subject: '출하 일정표 공유', body: '12/15 출하 20 TON' };
    assert.equal(bot(m), true, from + ' 가 막히지 않았습니다');
    assert.equal(bot({ ...m, hasSrcLabel: true }), true, from + ' 가 라벨 때문에 통과했습니다');
  });
});

test('③ 제목이 GitHub 알림 형식이면 발신자가 달라도 무시 (릴레이·전달본)', () => {
  const subjects = [
    'Re: [coarfamily-cyber/POSCO-M] 메일 연동: 출하 일정표에서 날짜별 합계 등록 (PR #23)',
    '[coarfamily-cyber/POSCO-M] Run failed: jisu-schedule',
    'Re: [coarfamily-cyber/POSCO-M] 출하를 출고 구역으로 분류 (#22)',
    'Fwd: [coarfamily-cyber/POSCO-M] 메일 연동 (Issue #24)',
    '[coarfamily-cyber/POSCO-M] 1 new commit to main: 20ac3f7'
  ];
  subjects.forEach((subject) => {
    assert.equal(bot({ from: 'coar1004@gmail.com', subject, body: '출하 20 TON' }), true, subject);
  });
});

test('④ 실제 한비로·사내 작업 메일은 그대로 통과', () => {
  const mails = [
    { from: 'coar1004@hansungpm.com', subject: '운송 요청', body: '1. 세종음극재2공장 → 포항인조음극재' },
    { from: '한비로 <mail@hanbiro.com>', subject: '[출하] 12월 출하 일정 공유', body: '아래와 같이 출하 일정 공유드립니다.' },
    { from: '김지수 <jisu@hansungpm.com>', subject: '소모품 입고내역', body: '입고 수량 24 TON' },
    { from: '물류팀 <logi@hanbiro.com>', subject: 'Re: 출고 일정표', body: '출고 18 TON 배차 요청' },
    { from: '한비로 <mail@hanbiro.com>', subject: '[긴급] 출하 취소 건', body: '출하 취소 요청드립니다' }
  ];
  mails.forEach((m) => {
    assert.equal(ok(m), true, m.from + ' / ' + m.subject + ' 이 잘못 차단됐습니다');
    assert.equal(ok({ ...m, hasSrcLabel: true }), true);
  });
});

test('⑤ 회사 메일이 본문에 GitHub 주소를 인용해도 차단하지 않는다', () => {
  assert.equal(ok({
    from: 'coar1004@hansungpm.com',
    subject: '출하 일정 확인 요청',
    body: '대시보드 참고: https://github.com/coarfamily-cyber/POSCO-M/pull/22\n출하 20 TON 12/15'
  }), true);
  assert.equal(P.isSystemBotMail('coar1004@hansungpm.com', '출하 일정 확인 요청'), false);
});

test('⑥ 광고·개인 메일 차단은 그대로 (회귀)', () => {
  assert.equal(P.shouldProcess({ from: 'promo@shop.com', subject: '[광고] 연말 할인 최대 70%', body: '지금 구매하세요 수신거부' }, {}) === false, true);
  assert.equal(P.shouldProcess({ from: 'promo@shop.com', subject: '[광고] 연말 할인 최대 70%', body: '수신거부', hasSrcLabel: true }, {}) === false, true);
  /* 관계없는 개인 메일 */
  assert.equal(P.shouldProcess({ from: 'friend@gmail.com', subject: '주말에 뭐해', body: '밥 먹자' }, CFG) === false, true);
});

test('⑦ 차단이 파싱보다 먼저 — 본문에 등록될 작업이 있어도 등록되지 않는다', () => {
  const body = '12/15 출하 20 TON\n12/16 입고 18 TON';
  const parsed = P.parse(body, '2026-12-12');
  assert.ok(parsed.items.length > 0, '표본 본문이 카드로 파싱되지 않으면 이 테스트가 의미를 잃습니다');
  assert.equal(bot({ ...PR23, body }), true, '본문에 작업 줄이 있어도 GitHub 알림은 무시해야 합니다');
});

test('⑧ 차단 규칙 노출·파서 구문', () => {
  assert.equal(typeof P.isSystemBotMail, 'function');
  assert.equal(P.isSystemBotMail('vercel[bot] <notifications@github.com>', 'Deployment ready'), true);
  assert.equal(P.isSystemBotMail('coar1004@hansungpm.com', '운송 요청'), false);
  /* 스크립트가 Apps Script 에서 그대로 문법 통과하는지 (파일 전체) */
  assert.doesNotThrow(() => new Function(src));
});
