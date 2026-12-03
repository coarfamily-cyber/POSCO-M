// 실행: NODE_PATH=<jsdom 설치 경로> node --test tests/move-work-pill-20261203.test.js
// 2026-12-03 수뽕 님 지시 — 이동작업 카드의 [작업중] 을 [삭제] 왼쪽에 붙여 카드 길이를 줄인다
//   "작업중 알림버튼을 삭제 왼쪽에 균형있게 맞춰서 두면 버튼 길이도 줄고 훨씬 좋을것 같은데 카드가 너무 길어"
//   · 모양: 삭제 칩과 같은 22px 유리 알약(.cmd-work-pill · radius 999px · 10px/800) — 작업 중이면 앰버 유리
//   · 자리: ①관리자 완료 카드(삭제 칩 있음) = 시간 줄(.ci-right)의 [삭제] 바로 왼쪽
//           ②미완료 카드·작업자 화면(삭제 없음) = 본문 버튼 줄의 [작업완료/완료됨] 왼쪽
//   · 카드마다 [data-cmd-working] 은 하나(중복 렌더 없음), 동작은 기존 [data-cmd-working] 경로 그대로
// CSS·마크업·격리 DOM 동작만 본다(네트워크·DB·푸시 무접촉).
const fs = require('fs');
const path = require('path');
const assert = require('assert/strict');
const { test } = require('node:test');
const { JSDOM } = require('jsdom');

const FILE = process.argv[2] && !process.argv[2].endsWith('.test.js') ? process.argv[2] : path.join(__dirname, '..', 'JISU', 'index.html');
const html = fs.readFileSync(FILE, 'utf8');
const doc = new JSDOM(html).window.document;
const RULES = [...doc.styleSheets].flatMap(s => { try { return [...s.cssRules]; } catch (e) { return []; } }).map(r => r.cssText);

const PILL = '.cmd-work-pill';
const pillRules = RULES.filter(r => r.includes(PILL));
const decl = r => { const m = r.match(/\{([\s\S]*)\}/); return m ? m[1] : ''; };
const pxc = (body, prop) => { const m = body.match(new RegExp('(?:^|[; ])' + prop + ': *([0-9.]+)(px)?', 'i')); return m ? Number(m[1]) : null; };

test('CSS — 삭제 칩과 같은 22px 컴팩트 유리 알약(기본 알약 크기로 되돌아가지 않는다)', () => {
  assert.ok(pillRules.length > 0, 'cmd-work-pill 스타일 규칙이 없다');
  const main = pillRules.map(decl).find(b => /border-radius:\s*999px/i.test(b)) || '';
  assert.ok(main, '알약(radius 999px) 규칙이 없다');
  assert.equal(pxc(main, 'height'), 22, '작업중 알약 높이가 22px(삭제 칩과 같음)이 아니다');
  assert.equal(pxc(main, 'min-width'), 0, 'min-width 0 이 아니다 — 좁은 카드에서 알약이 줄지 않고 밀려난다');
  assert.equal(pxc(main, 'font-size'), 10, '알약 글자 크기가 10px 이 아니다');
  assert.match(main, /backdrop-filter:\s*blur\(/i, '프로스트(backdrop-filter blur)가 없다');
  assert.match(main, /box-shadow:[^;]*inset 0 1px 1px/i, '유리 반사광(inset 하이라이트)이 없다');
  /* 작업 중 = 앰버 유리(주황불 느낌 유지) */
  const work = pillRules.map(decl).find(b => /color:\s*#b45309/i.test(b)) || '';
  assert.ok(work, '작업 중(.is-working) 앰버 색 규칙이 없다');
  assert.match(work, /animation:\s*cmdWorkPillPulse/i, '작업 중 맥동 애니메이션이 없다');
  /* 범위: 파스텔 카드 전 구역(피치 포함) + 자세히보기 창 */
  assert.ok(pillRules.some(r => /#hotspot-pitch/.test(r)), '피치 구역 규칙이 없다');
  assert.ok(pillRules.some(r => /#detailModal #modalCmds/.test(r)), '자세히보기 창(#modalCmds) 규칙이 없다');
  const leaked = pillRules.filter(r => !/html\.pastel-ui/.test(r) && !/#detailModal #modalCmds/.test(r));
  assert.equal(leaked.length, 0, '파스텔 스코프 밖으로 새는 알약 규칙이 있다: ' + leaked.map(r => r.slice(0, 80)).join(' | '));
});

test('마크업 — 알약은 카드마다 하나, 관리자 완료 카드는 [삭제] 왼쪽 / 그 밖은 본문 버튼 줄', () => {
  assert.ok(html.includes('class="work-complete work-progress cmd-work-pill'), '작업중 버튼에 cmd-work-pill 클래스가 없다');
  const right = html.split('\n').find(l => l.includes('+(isMove&&!pillInMeta ? workPill')) || '';
  assert.ok(right, '본문 버튼 줄에 작업중 알약을 넣는 분기(isMove&&!pillInMeta)가 없다');
  assert.ok(html.includes('let pillInMeta=false;') && html.includes('pillInMeta=withDel&&!adminEdit;'),
    'pillInMeta 판정(삭제 칩이 보이는 카드만 시간 줄로)이 없다');
  const meta = html.split('\n').find(l => l.includes("(workPill&&pillInMeta?'<span class=\"ci-pair\">'")) || '';
  assert.ok(meta, '시간 줄(.ci-right)에서 [작업중][삭제] 를 한 덩어리(ci-pair)로 넣는 분기가 없다');
  /* 예전처럼 work-ctrl 안에 그대로 남은 작업중 버튼이 없어야 중복 렌더가 없다 */
  const dup = /\+\(isMove \? '<button type="button" class="work-complete work-progress'\+/.test(html);
  assert.equal(dup, false, 'work-ctrl 안에 옛 작업중 버튼 렌더가 남아 있다(알약이 두 번 그려진다)');
});

test('격리 DOM — 완료 카드: 알약이 삭제 칩 바로 왼쪽(시간 줄), 카드당 알약 1개', async () => {
  const dom = new JSDOM(html, { runScripts: 'dangerously', pretendToBeVisual: true, url: 'https://example.test/JISU/' });
  const w = dom.window;
  w.matchMedia = w.matchMedia || (() => ({ matches: false, addListener() { }, removeListener() { }, addEventListener() { }, removeEventListener() { } }));
  const sleep = ms => new Promise(r => setTimeout(r, ms));
  try {
    await sleep(400);
    const KEY = 'jisu-commands-v1';
    const items = [
      { id: 'm1', target: 'inbound', kind: 'instruction', text: '입고 이동 JH2604005 8 BAG', at: '12. 03. 08:00', day: '2026-12-03', completed: true, completedAt: '12. 03. 10:40', done: '8' },
      { id: 'm2', target: 'inbound', kind: 'instruction', text: '입고 이동 JH2604006 12 BAG', at: '12. 03. 08:00', day: '2026-12-03', working: true, startedAt: '12. 03. 09:50', done: '3' }
    ];
    w.localStorage.setItem(KEY, JSON.stringify(items));
    w.localStorage.setItem('jisu-memos-v1', '[]');
    w.eval('(()=>{ const b=window.jisuChiefBridge; if(b&&b.render) b.render(); if(b&&b.fillModal) b.fillModal("inbound"); })()');
    await sleep(300);
    const cards = [...w.document.querySelectorAll('#hotspot-inbound .cmd-item')].filter(c => /이동/.test(c.textContent));
    assert.ok(cards.length >= 2, '이동작업 카드가 그려지지 않았다');
    const done = cards.find(c => c.querySelector('[data-cmd-del="m1"]'));
    const open = cards.find(c => c.querySelector('[data-cmd-working="m2"]'));
    assert.ok(done, '완료 이동작업 카드가 없다');
    assert.ok(open || cards.length, '미완료 이동작업 카드가 없다');
    /* 카드마다 작업중 알약은 정확히 1개 */
    cards.forEach(c => {
      const n = c.querySelectorAll('[data-cmd-working]').length;
      assert.equal(n, 1, '카드 하나에 작업중 버튼이 ' + n + '개 그려졌다(중복 렌더)');
    });
    /* 완료 카드: 알약이 .meta .ci-right 안, 삭제 칩 바로 앞(형제) */
    const pill = done.querySelector('.cmd-work-pill');
    assert.ok(pill, '완료 카드에 작업중 알약이 없다');
    assert.ok(pill.closest('.ci-right'), '완료 카드의 알약이 시간 줄(.ci-right) 안에 없다');
    assert.equal(pill.nextElementSibling && pill.nextElementSibling.className.indexOf('cmd-del-chip') >= 0, true,
      '알약 바로 오른쪽이 삭제 칩이 아니다 — [작업중] [삭제] 순서가 아니다');
    assert.equal(done.querySelector('.work-ctrl .cmd-work-pill'), null, '완료 카드 본문에도 알약이 또 있다(중복)');
    /* 미완료 카드의 작업중 클릭 = 작업중만 토글(카드 완료 클릭과 섞이지 않는다) */
    const openPill = open.querySelector('[data-cmd-working="m2"]');
    assert.ok(openPill, '미완료 카드에 작업중 알약이 없다');
    openPill.click();
    await sleep(150);
    const after = JSON.parse(w.localStorage.getItem(KEY)).find(x => x.id === 'm2');
    assert.equal(after.completed, undefined, '작업중 알약 클릭으로 카드 완료가 같이 바뀌었다');
    assert.equal(after.working, false, '작업중 알약이 작업중을 끄지 못했다(토글 동작)');
  } finally {
    try { w.close(); } catch (e) { }
  }
});

test('빌드 번호', () => {
  const m = html.match(/<meta name="jisu-build" content="(\d{12})">/);
  assert.ok(m, 'jisu-build 메타가 없다');
  assert.ok(Number(m[1]) >= 202612032030, '빌드 번호가 이번 수정(202612032030)보다 낡았다: ' + m[1]);
});
