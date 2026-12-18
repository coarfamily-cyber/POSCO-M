// 실행: NODE_PATH=<jsdom 설치 경로> node --test tests/cmd-del-chip-20261203.test.js
// 2026-12-03 수뽕 님 지시 — 관리자 자세히보기 카드의 '삭제' 버튼을 가리키며 "삭제 버튼 좀 자연스럽게 만들어줘"
//   · 완료 카드의 [삭제] 가 브라우저 기본 회색 네모(border-radius 0 · rgb(239,239,239) · outset)로
//     파스텔 유리 카드 위에 떠 있던 것을 카드와 같은 반투명 프로스트 유리 알약(cmd-del-chip)으로 다듬는다.
//   · 자리: 시간 줄(.ci-right) 끝 — 좁은 2열 카드에서는 시간만 말줄임되고 칩은 카드 안에 남는다
//     (격리 Chromium 실측 360·412·1920, 7구역: 칩이 카드/시트 밖으로 나감 0 · 다른 요소와 겹침 0 · 가로 넘침 0)
//   · 동작: 기존 [data-cmd-del] 삭제 경로 그대로 — 칩을 눌러도 입고 카드 전체 클릭(완료 토글)은 함께 눌리지 않는다.
//   · 범위: 파스텔 카드(피치 포함) 전 구역 + 자세히보기 창(#modalCmds)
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

const PASTEL_CHIP = '.hotspot-wrapper[id^="hotspot-"] .cmd-item .meta .cmd-del-chip';
const chipRules = RULES.filter(r => r.includes(PASTEL_CHIP));
const decl = r => { const m = r.match(/\{([\s\S]*)\}/); return m ? m[1] : ''; };
const px = (body, prop) => { const m = body.match(new RegExp('(?:^|[; ])' + prop + ': *([0-9.]+)px', 'i')); return m ? Number(m[1]) : null; };

test('파스텔 카드 삭제 칩 — 둥근 반투명 유리 알약 (기본 회색 네모가 아니다)', () => {
  assert.ok(chipRules.length > 0, 'cmd-del-chip 스타일 규칙이 없다 — 브라우저 기본 회색 네모로 남아 있다');
  const main = chipRules.map(decl).find(b => /border-radius:\s*999px/i.test(b)) || '';
  assert.ok(main, '삭제 칩의 radius 999px(알약) 규칙이 없다');
  assert.equal(px(main, 'height'), 22, '삭제 칩 높이가 22px 이 아니다');
  assert.match(main, /background:[^;]*linear-gradient\(180deg, rgba\(255, 255, 255, 0\.9/i, '유리(반투명 흰색) 배경이 아니다');
  assert.match(main, /border:\s*1px solid rgba\(255, 255, 255, 0\.92\)/i, '유리 테두리(1px 흰색)가 아니다');
  assert.match(main, /backdrop-filter:\s*blur\(/i, '프로스트(backdrop-filter blur)가 없다');
  assert.match(main, /color:\s*#b4232f/i, '삭제 글자색이 카드 톤(로즈 #b4232f)이 아니다');
  assert.match(main, /box-shadow:[^;]*inset 0 1px 1px/i, '유리 반사광(inset 하이라이트)이 없다');
  /* 브라우저 기본 버튼 모양을 되살리는 선언이 없어야 한다 */
  chipRules.forEach(r => {
    const b = decl(r);
    assert.doesNotMatch(b, /(?:^|[;\s])background:\s*(?:rgb\(239,\s*239,\s*239\)|#efefef)/i, '기본 회색 배경이 남아 있다: ' + r);
    assert.doesNotMatch(b, /border-radius:\s*0(?:px)?\s*(?:!important)?\s*[;}]/i, 'radius 0(각진 네모) 규칙이 있다: ' + r);
  });
  /* 손가락/마우스 피드백 */
  const active = RULES.find(r => r.includes('.cmd-del-chip:active')) || '';
  assert.match(active, /transform:\s*scale\(0\.9/i, '누를 때 축소 피드백이 없다');
  const hover = RULES.find(r => r.includes('.cmd-del-chip:hover')) || '';
  assert.match(hover, /color:\s*#9f1239/i, '호버 색 변화가 없다');
});

test('자리 — 시간 줄 끝(.ci-right) 안, 절대 배치 아님(카드 밖으로 나가거나 다른 요소를 덮지 않는다)', () => {
  const main = chipRules.map(decl).find(b => /border-radius:\s*999px/i.test(b)) || '';
  assert.match(main, /flex:\s*0 0 auto/i, '칩이 줄어들 수 있게 되어 있다(시간이 길면 칩이 찌그러진다)');
  assert.doesNotMatch(main, /position:\s*absolute/i, '칩을 절대 배치하면 완료 버튼·수량 칸과 겹칠 수 있다');
  const right = RULES.filter(r => /\.ci-right\s*\{/.test(r) && /justify-content:\s*flex-end/i.test(r) && /\.hotspot-wrapper\[id\^="hotspot-"\]/.test(r));
  assert.ok(right.length > 0, '시간 줄을 오른쪽 정렬(flex-end)하는 규칙이 없다 — 칩이 왼쪽에 홀로 떨어진다');
  const when = RULES.filter(r => /\.ci-when\s*\{/.test(r) && /text-overflow:\s*ellipsis/i.test(r) && /\.hotspot-wrapper\[id\^="hotspot-"\]/.test(r));
  assert.ok(when.length > 0, '좁은 카드에서 시간이 카드 밖으로 잘리지 않게 말줄임하는 규칙이 없다');
});

test('범위 — 피치(#hotspot-pitch) 포함 전 구역 + 자세히보기 창(#modalCmds), 파스텔 밖으로 새지 않는다', () => {
  /* 전 구역(피치 포함): 칩 규칙 선택자에 :not(#hotspot-pitch) 가 없어야 한다 */
  const scoped = RULES.filter(r => r.includes('.cmd-del-chip'));
  assert.ok(scoped.length > 0);
  scoped.forEach(r => {
    assert.doesNotMatch(r, /:not\(#hotspot-pitch\)[^{]*\.cmd-del-chip/, '피치 구역이 삭제 칩에서 빠졌다: ' + r.slice(0, 120));
  });
  /* 파스텔 스코프(html.pastel-ui …) 또는 자세히보기 창(#detailModal #modalCmds) 안에만 있다 */
  const leaked = scoped.filter(r => !(/html\.pastel-ui/.test(r) && /\.hotspot-wrapper\[id\^="hotspot-"\]/.test(r)) && !/#detailModal #modalCmds/.test(r));
  assert.equal(leaked.length, 0, '파스텔 스코프 밖으로 새는 삭제 칩 규칙이 있다: ' + leaked.map(r => r.slice(0, 90)).join(' | '));
});

test('마크업 — 완료 카드의 삭제 버튼은 class="cmd-del-chip" + data-cmd-del 하나(삭제 경로 그대로)', () => {
  const line = html.split('\n').find(l => l.includes('const actsHtml=')) || '';
  assert.ok(line, 'itemHtml 의 actsHtml 줄이 없다');
  assert.match(line, /withDel\?'<button type="button" class="cmd-del-chip" data-cmd-del="'\+esc\(x\.id\)\+'"/,
    '완료 카드 삭제 버튼이 cmd-del-chip 클래스로 그려지지 않는다: ' + line.slice(0, 220));
  assert.match(line, /aria-label="이 작업지시 삭제"/, '삭제 버튼 접근성 이름이 없다');
  /* 관리자 수정/삭제 알약(ci-b del)은 그대로 — 사이드바 목록 모양 유지 */
  assert.match(line, /ci-b del" data-cmd-del=/, '관리자 수정·삭제 알약(ci-b del) 이 사라졌다');
  /* 입고 카드 전체 클릭 예외 목록에 [data-cmd-del] 이 남아 있어야 완료가 같이 눌리지 않는다 */
  const own = html.match(/var INBOUND_CARD_OWN='([^']*)'/);
  assert.ok(own, 'INBOUND_CARD_OWN 이 없다');
  assert.match(own[1], /\[data-cmd-del\]/, '입고 카드 전체 클릭 예외에서 [data-cmd-del] 이 빠졌다 — 칩을 누르면 완료도 함께 토글된다');
});

test('격리 DOM — 완료 카드에만 칩이 붙고, 문구 클릭과 삭제가 서로 섞이지 않는다', async () => {
  const { JSDOM } = require('jsdom');
  const dom = new JSDOM(html, { runScripts: 'dangerously', pretendToBeVisual: true, url: 'https://example.test/JISU/' });
  const w = dom.window;
  w.matchMedia = w.matchMedia || (() => ({ matches: false, addListener() { }, removeListener() { }, addEventListener() { }, removeEventListener() { } }));
  const sleep = ms => new Promise(r => setTimeout(r, ms));
  try {
    await sleep(400);
    assert.equal(typeof w.jisuCmdDelete, 'function', '삭제 경로(jisuCmdDelete)가 없다');
    /* 완료 카드 하나 + 미완료 카드 하나를 저장소에 넣고 다시 그린다 */
    const KEY = 'jisu-commands-v1';
    const items = [
      { id: 'd1', target: 'inbound', kind: 'instruction', text: '삭제 칩 테스트', at: '12. 03. 08:00', day: '2026-12-03', completed: true, completedAt: '12. 03. 10:00' },
      { id: 'd2', target: 'inbound', kind: 'instruction', text: '남는 카드', at: '12. 03. 08:00', day: '2026-12-03' }
    ];
    w.localStorage.setItem(KEY, JSON.stringify(items));
    w.localStorage.setItem('jisu-memos-v1', '[]');
    w.eval('(()=>{ const b=window.jisuChiefBridge; if(b&&b.render) b.render(); if(b&&b.fillModal) b.fillModal("inbound"); })()');
    await sleep(200);
    const chip = w.document.querySelector('.cmd-item [data-cmd-del="d1"]');
    assert.ok(chip, '완료 카드에 삭제 버튼이 그려지지 않았다');
    assert.match(chip.className, /cmd-del-chip/, '삭제 버튼에 cmd-del-chip 클래스가 없다(기본 회색 네모로 그려진다)');
    assert.equal(chip.textContent.trim(), '삭제', '삭제 버튼 글자가 바뀌었다');
    assert.ok(!w.document.querySelector('.cmd-item [data-cmd-del="d2"]'), '미완료 카드에 삭제 버튼이 붙었다(완료 카드에만 붙어야 한다)');
    /* 클릭 = 삭제 (완료 토글이 아니다) */
    chip.click();
    await sleep(120);
    const left = JSON.parse(w.localStorage.getItem(KEY) || '[]');
    assert.ok(!left.some(x => x.id === 'd1'), '삭제 버튼을 눌러도 카드가 지워지지 않았다');
    assert.ok(left.some(x => x.id === 'd2'), '다른 카드까지 지워졌다');
    assert.equal(left.find(x => x.id === 'd2').completed, undefined, '다른 카드의 완료 상태가 바뀌었다');
  } finally {
    try { w.close(); } catch (e) { }
  }
});

test('빌드 번호 12자리 · 캐시 버스팅(?v=)이 같은 빌드를 가리킨다', () => {
  const m = html.match(/<meta name="jisu-build" content="(\d{12})">/);
  assert.ok(m, 'jisu-build 메타가 없다');
  assert.ok(Number(m[1]) >= 202612031920, '빌드 번호가 이번 수정(202612031920)보다 낡았다: ' + m[1]);
  /* 2026-12-18: login-gate.js 만 별도 꼬리표(?v=202612181220)로 올렸다 — 페이지 빌드 꼬리표는 그대로 */
  var _lgv = (html.match(/login-gate\.js\?v=(\d{12})/) || [])[1];
  assert.ok(_lgv && _lgv >= m[1], 'login-gate.js 캐시 버스팅이 빌드보다 뒤처졌다: ' + _lgv);
  assert.match(html, new RegExp('qr-gen\\.js\\?v=' + m[1]), 'qr-gen.js ?v= 가 빌드 번호와 다르다');
});
