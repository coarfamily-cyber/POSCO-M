// 실행: NODE_PATH=<jsdom 설치 경로> node --test tests/zone-pastel-2plus1-20261203.test.js
// 2026-12-03 수뽕 님 승인 "배포해줘" — 미리보기 work/preview-2plus1-20261203/
//   (① 피치를 뺀 전 구역 파스텔 3D 유리, ② 금일작업 카드 "작은 2 + 긴 1" 순서, ③ 피치 구역 무변경)
//   를 라이브 JISU/index.html 에 옮긴 것의 회귀 검사.
//   · CSS: allzones-pastel-css(전 구역 파스텔 · :not(#hotspot-pitch)) + pv-2plus1-css(작은 칸/긴 칸 손질)
//   · JS : allzones-pastel-js(전 구역 장식 · 폭은 DOM 순서) + 입고 스크립트의 폭 판정도 순서식으로 교체
//   · 폭 규칙: wide = n % 3 === 2 || (마지막 카드 && n % 3 === 0) — 작은·작은·긴 반복, 홀로 남는 마지막은 긴 카드
//   · 피치(#hotspot-pitch)만 예전의 내용 판정(사진·공지·이동작업)을 그대로 쓴다
// CSS/JS 텍스트 + 격리 DOM 동작만 본다(네트워크·DB·푸시 무접촉).
const fs = require('fs');
const path = require('path');
const assert = require('assert/strict');
const { test } = require('node:test');
const { JSDOM } = require('jsdom');

const FILE = process.argv[2] && !process.argv[2].endsWith('.test.js') ? process.argv[2] : path.join(__dirname, '..', 'JISU', 'index.html');
const html = fs.readFileSync(FILE, 'utf8');

const pick = (tag) => {
  const i = html.indexOf(tag);
  if (i < 0) return '';
  const close = tag.startsWith('<style') ? '</style>' : '</script>';
  const j = html.indexOf(close, i);
  return html.slice(i + tag.length, j);
};
const CSS_ALL = pick('<style id="allzones-pastel-css">');
const CSS_RHYTHM = pick('<style id="pv-2plus1-css">');
const JS_ALL = pick('<script id="allzones-pastel-js">');
const JS_INB = pick('<script id="inbound-pastel-js">');
const ALLSEL = '.hotspot-wrapper[id^="hotspot-"]';


/* 장식 스크립트는 DOMContentLoaded 뒤에 돈다 — 격리 DOM 테스트는 load 를 기다린다 */
function booted(body) {
  const dom = new JSDOM('<!doctype html><html><head></head><body>' + body +
    '<script>' + JS_ALL + '</scr' + 'ipt></body></html>', { runScripts: 'dangerously' });
  return new Promise(resolve => {
    const done = () => setTimeout(() => resolve(dom), 120);
    if (dom.window.document.readyState === 'complete') done();
    else dom.window.addEventListener('load', done);
  });
}

test('전 구역 파스텔 유리 — allzones CSS/JS 와 2+1 리듬 CSS 가 한 벌씩 들어 있다', () => {
  assert.ok(CSS_ALL.length > 20000, 'allzones-pastel-css 가 없거나 너무 짧다: ' + CSS_ALL.length);
  assert.ok(CSS_RHYTHM.length > 2000, 'pv-2plus1-css 가 없거나 너무 짧다: ' + CSS_RHYTHM.length);
  assert.ok(JS_ALL.length > 1000, 'allzones-pastel-js 가 없다');
  /* 한 벌씩만 — 이중 주입이면 카드가 두 번 장식되어 폭이 흔들린다 */
  assert.equal(html.split('<style id="allzones-pastel-css">').length - 1, 1, 'allzones CSS 가 중복 주입됐다');
  assert.equal(html.split('<script id="allzones-pastel-js">').length - 1, 1, 'allzones JS 가 중복 주입됐다');
  assert.equal(html.split('<style id="pv-2plus1-css">').length - 1, 1, 'pv-2plus1 CSS 가 중복 주입됐다');
  /* 입고 전용 스크립트·CSS 는 그대로 남아 있다(입고는 예전처럼 이 벌이 장식) */
  assert.ok(CSS_ALL.includes(ALLSEL), '파스텔 규칙이 전 구역 선택자로 넓혀져 있지 않다');
  assert.ok(JS_INB.length > 1000, 'inbound-pastel-js 가 사라졌다');
});

test('피치(#hotspot-pitch)는 파스텔·2+1 규칙에서 빠진다', () => {
  /* 전 구역 CSS 는 #hotspot-inbound 를 전부 .hotspot-wrapper[id^="hotspot-"] 로 바꾼 사본이라
     피치까지 물들 수 있다 → 2+1 리듬 CSS 와 장식 스크립트가 피치를 명시적으로 제외하는지 본다 */
  assert.match(JS_ALL, /zone === 'pitch'/, '장식 스크립트에 피치 예외 분기가 없다');
  assert.match(JS_ALL, /:not\(#hotspot-inbound\)/, '장식 대상이 입고를 빼고 있지 않다');
  const rhythm = CSS_RHYTHM.replace(/\s+/g, ' ');
  assert.match(rhythm, /:not\(#hotspot-pitch\)/, '리듬 CSS 가 피치를 제외하지 않는다');
  /* 리듬 CSS 의 모든 규칙은 피치 제외 선택자를 달고 있어야 한다 */
  const rules = [...rhythm.matchAll(/([^{}]+)\{([^}]*)\}/g)].map(m => m[1].trim());
  const leaking = rules.filter(sel => /\.hotspot-wrapper\[id\^="hotspot-"\]/.test(sel) && !/:not\(#hotspot-pitch\)/.test(sel));
  assert.equal(leaking.length, 0, '피치에도 걸리는 리듬 규칙이 있다: ' + leaking.slice(0, 3).join(' | '));
});

test('폭 판정 — 입고·전 구역 모두 "작은·작은·긴" 순서식, 피치만 예전 내용 판정', () => {
  const norm = s => s.replace(/\s+/g, ' ');
  const inb = norm(JS_INB);
  const all = norm(JS_ALL);
  const formula = /n % 3 === 2 \|\| \(n === list\.length - 1 && n % 3 === 0\)/;
  assert.match(inb, formula, '입고 스크립트의 폭 판정이 순서식으로 바뀌지 않았다');
  assert.match(all, formula, '전 구역 스크립트에 순서식 폭 판정이 없다');
  /* 입고 스크립트는 더 이상 내용(사진·이동·공지)으로 폭을 정하지 않는다 */
  assert.doesNotMatch(inb, /var wide = el\.classList\.contains\('has-img'\)/, '입고 스크립트에 예전 내용 판정이 남아 있다');
  /* 전 구역 스크립트의 피치 분기는 내용 판정 유지 */
  assert.match(all, /zone === 'pitch' \? \(el\.classList\.contains\('has-img'\)/, '피치 분기가 내용 판정을 쓰지 않는다');
});

test('격리 DOM — 5장이면 작은·작은·긴·작은·작은 — 장식 스크립트 실제 실행 결과', async () => {
  const mk = (n) => {
    const items = Array.from({ length: n }, (_, i) =>
      '<div class="cmd-item"><div class="meta">12. 03. 08:00</div>' +
      '<div class="cmd-row"><div class="cmd-text">작업 ' + (i + 1) + '</div></div></div>').join('');
    return '<div class="hotspot-wrapper" id="hotspot-outbound"><div class="cmd-in-card">' + items + '</div></div>';
  };
  const dom = await booted(mk(5));
  const doc = dom.window.document;
  const items = [...doc.querySelectorAll('#hotspot-outbound .cmd-item')];
  assert.equal(items.length, 5);
  const wide = items.map(el => el.classList.contains('pv-wide'));
  assert.deepEqual(wide, [false, false, true, false, false], '5장 배치가 작은2·긴1·작은2 가 아니다: ' + wide.join(','));
  /* 작은 칸은 시간(meta)이 제목 아래로 내려간다 */
  assert.ok(items[0].classList.contains('pv-simple'), '작은 칸 카드가 pv-simple 이 아니다');
  assert.ok(items[0].querySelector('.cmd-row > .meta'), '작은 칸 카드의 시간이 제목 아래로 가지 않았다');
  /* 장식 도형(pv-accent)은 카드마다 하나 */
  assert.ok(items.every(el => el.querySelectorAll(':scope > .pv-accent').length === 1), '.pv-accent 가 없다/중복이다');
  dom.window.close();
});

test('격리 DOM — 마지막 한 장이 홀로 남으면(4·7장) 긴 카드로 마감한다', async () => {
  const build = (n) => {
    const items = Array.from({ length: n }, (_, i) =>
      '<div class="cmd-item"><div class="meta">12. 03. 08:00</div>' +
      '<div class="cmd-row"><div class="cmd-text">작업 ' + (i + 1) + '</div></div></div>').join('');
    return '<div class="hotspot-wrapper" id="hotspot-production-a"><div class="cmd-in-card">' + items + '</div></div>';
  };
  const run = async (n) => {
    const dom = await booted(build(n));
    const wide = [...dom.window.document.querySelectorAll('#hotspot-production-a .cmd-item')]
      .map(el => el.classList.contains('pv-wide'));
    dom.window.close();
    return wide;
  };
  assert.deepEqual(await run(4), [false, false, true, true], '4장: 작은2·긴1·긴1(마감) 이 아니다');
  assert.deepEqual(await run(7), [false, false, true, false, false, true, true], '7장 리듬이 다르다');
  assert.deepEqual(await run(3), [false, false, true], '3장: 작은2·긴1 이 아니다');
});

test('격리 DOM — 피치는 예전 그대로(내용 판정): 사진 카드는 긴 칸, 순서는 무시', async () => {
  const box =
    '<div class="cmd-item"><div class="meta">12. 03. 08:00</div><div class="cmd-row"><div class="cmd-text">일반</div></div></div>' +
    '<div class="cmd-item has-img"><div class="meta">12. 03. 08:00</div><div class="cmd-row">' +
    '<div class="cmd-text">사진 카드</div><div class="cmd-card-img-wrap"><div class="cmd-card-img-btn"></div></div></div></div>' +
    '<div class="cmd-item"><div class="meta">12. 03. 08:00</div><div class="cmd-row"><div class="cmd-text">일반2</div></div></div>';
  const dom = await booted('<div class="hotspot-wrapper" id="hotspot-pitch"><div class="cmd-in-card">' + box + '</div></div>');
  const wide = [...dom.window.document.querySelectorAll('#hotspot-pitch .cmd-item')]
    .map(el => el.classList.contains('pv-wide'));
  dom.window.close();
  /* 순서식이었다면 3번째(n=2)가 긴 칸 — 피치는 사진 카드만 긴 칸이어야 한다 */
  assert.deepEqual(wide, [false, true, false], '피치 구역이 순서 규칙에 휩쓸렸다: ' + wide.join(','));
});

test('보존 — 2+1 CSS 는 카드 모양·색 규칙을 건드리지 않고 배치만 손질한다', () => {
  const css = CSS_RHYTHM.replace(/\s+/g, ' ');
  /* 파스텔 색·그라데이션·테마 변수는 입고 CSS(allzones 사본)가 정한다 — 리듬 CSS 가 덮어쓰면 안 된다 */
  assert.doesNotMatch(css, /--pv-card-(pink|yellow|beige|sky|mint|purple)/, '리듬 CSS 가 카드 색을 다시 정의한다');
  assert.doesNotMatch(css, /--pv-(done|working|generator)\b(?!-glow)/, '리듬 CSS 가 상태색 변수를 덮어쓴다');
  /* 작은 칸/긴 칸 손질만 */
  assert.match(css, /\.cmd-item:not\(\.pv-wide\) \.cmd-row/, '작은 칸 손질 규칙이 없다');
  assert.match(css, /\.cmd-item\.pv-wide\.has-img \.cmd-card-img-btn/, '긴 칸 사진 카드 규칙이 없다');
});

test('보존 — 입고 카드 전체 클릭 토글·완료 pill 기준·빌드 번호는 그대로', () => {
  /* 카드 전체 클릭 = 작업완료 토글(2026-12-03 4ba6db7)이 살아 있다 */
  assert.match(html, /function applyCmdComplete\(/, '카드 즉시 반영(applyCmdComplete)이 사라졌다');
  assert.match(html, /toggleCmdComplete\(id, t\.closest&&t\.closest\('\.cmd-item'\)\)/, '카드 전체 클릭 토글이 사라졌다');
  /* 전송 버튼 폭 기준이 되는 작업완료 pill 규칙 */
  assert.match(html, /#hotspot-inbound \.cmd-item \.work-complete\s*\{[^}]*padding:\s*7px 14px/, '작업완료 pill 기준 규칙이 바뀌었다');
  /* 빌드 번호 12자리 · 캐시 버스팅 일치 */
  const m = html.match(/<meta name="jisu-build" content="(\d{12})">/);
  assert.ok(m, 'jisu-build 메타가 없다');
  /* 2026-12-18: login-gate.js 만 별도 꼬리표(?v=202612181220)로 올렸다 — 페이지 빌드 꼬리표는 그대로 */
  var _lgv = (html.match(/login-gate\.js\?v=(\d{12})/) || [])[1];
  assert.ok(_lgv && _lgv >= m[1], 'login-gate.js 캐시 버스팅이 빌드보다 뒤처졌다: ' + _lgv);
  assert.match(html, new RegExp('qr-gen\\.js\\?v=' + m[1]), 'qr-gen.js ?v= 가 빌드 번호와 다르다');
});
