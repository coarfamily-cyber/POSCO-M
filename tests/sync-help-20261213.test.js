// 실행: node --test tests/sync-help-20261213.test.js
// 2026-12-13 수뽕 님 지시 — "상단 ! 옆에다 설치해줘" · "?표로 해서"
//   · 상단 `!`(#jisuSysInfoBtn) 바로 옆에 같은 모양의 `?`(#jisuSyncHelpBtn) 버튼
//   · 누르면 PC 바탕화면 자동저장 안내 팝업(#jisuSyncHelpPop) — 제목·설명·ZIP 다운로드 버튼·설치 3단계
//   · 닫기: ✕ · 바깥 클릭 · ESC / 모바일·터치 기기에서는 `!` 와 함께 숨김
//   · ZIP 은 JISU 폴더에 함께 배포된다(JISU_대시보드_자동저장_설치.zip)
// 소스 사양 + 격리 DOM 동작만 본다(네트워크·Firebase·푸시 무접촉).
const fs = require('fs');
const path = require('path');
const assert = require('assert/strict');
const { test } = require('node:test');
const { JSDOM } = require('jsdom');

const FILE = process.argv[2] && !process.argv[2].endsWith('.test.js') ? process.argv[2] : path.join(__dirname, '..', 'JISU', 'index.html');
const html = fs.readFileSync(FILE, 'utf8');
const BUILD = (html.match(/<meta name="jisu-build" content="(\d{12})">/) || [])[1];
const ZIP = path.join(__dirname, '..', 'JISU', 'JISU_대시보드_자동저장_설치.zip');

function loadDom() {
  const bodyHtml = html.slice(html.indexOf('<body'), html.indexOf('</body>'));
  const dom = new JSDOM('<!doctype html><html><body>' + bodyHtml + '</body></html>', { runScripts: 'outside-only' });
  /* 스크립트 블록은 따로 실행하지 않고, 안내 스크립트만 그대로 돌린다 */
  const js = (html.match(/<script id="jisu-sync-help-js">([\s\S]*?)<\/script>/) || [])[1] || '';
  assert.ok(js.length > 200, '설치 안내 스크립트(jisu-sync-help-js)를 찾지 못했다');
  dom.window.eval(js);
  return dom;
}

test('① 버튼 — `!` 바로 옆, 같은 모양(18px 원형 유리 칩), ? 글자', () => {
  assert.ok(BUILD, 'jisu-build 를 찾지 못했다');
  const dom = loadDom();
  const doc = dom.window.document;
  const sys = doc.getElementById('jisuSysInfoBtn');
  const help = doc.getElementById('jisuSyncHelpBtn');
  assert.ok(sys && help, '? 버튼이 없다');
  /* 같은 부모(같은 span) 안에서 `!` 다음 형제 */
  assert.equal(help.parentElement, sys.parentElement, '? 버튼이 `!` 와 같은 자리에 없다');
  assert.equal(sys.nextElementSibling, help, '? 버튼이 `!` 바로 옆(다음 형제)이 아니다');
  assert.equal(help.textContent.trim(), '?', '? 글자가 아니다: ' + help.textContent);
  assert.equal(help.getAttribute('type'), 'button');
  assert.match(help.getAttribute('aria-label') || '', /자동저장/, 'aria-label 이 없다');
  const style = help.getAttribute('style') || '';
  assert.match(style, /width:18px;height:18px/, '크기가 18px 가 아니다');
  assert.match(style, /border-radius:9999px/, '원형이 아니다');
  assert.match(style, /margin-left:4px/, '간격이 없다');
  /* `!` 버튼의 모양 값과 같은 계열 */
  const sysStyle = sys.getAttribute('style') || '';
  assert.match(sysStyle, /width:18px;height:18px/);
  dom.window.close();
});

test('② 팝업 — 제목·설명·ZIP 다운로드 링크·설치 3단계', () => {
  const dom = loadDom();
  const doc = dom.window.document;
  const pop = doc.getElementById('jisuSyncHelpPop');
  assert.ok(pop, '안내 팝업이 없다');
  assert.ok(pop.hasAttribute('hidden'), '처음에 닫혀 있어야 한다');
  const txt = pop.textContent.replace(/\s+/g, ' ');
  assert.match(txt, /지수 PC 바탕화면 자동저장 안내/, '제목이 없다');
  assert.match(txt, /JISU 대시보드/, '폴더 이름 안내가 없다');
  assert.match(txt, /일일/, '일일 폴더 안내가 없다');
  assert.match(txt, /주간/, '주간 안내가 없다');
  assert.match(txt, /월간/, '월간 안내가 없다');
  assert.match(txt, /18시/, '18시 자동 저장 안내가 없다');
  const dl = doc.getElementById('jisuSyncHelpDl');
  assert.ok(dl, '다운로드 버튼이 없다');
  assert.equal(dl.getAttribute('href'), './JISU_대시보드_자동저장_설치.zip', 'ZIP 링크가 다르다');
  assert.ok(dl.hasAttribute('download'), 'download 속성이 없다');
  assert.match(dl.textContent, /설치파일 다운로드/, '버튼 문구가 없다');
  /* 3단계 */
  assert.match(txt, /1\).*ZIP/, '1단계 안내가 없다');
  assert.match(txt, /2\).*설치하기\.bat/, '2단계 안내가 없다');
  assert.match(txt, /3\).*비밀번호/, '3단계 안내가 없다');
  assert.ok(doc.getElementById('jisuSyncHelpClose'), '닫기(✕) 버튼이 없다');
  dom.window.close();
});

test('③ 동작 — 누르면 열리고 ✕·바깥 클릭·ESC 로 닫힌다', () => {
  const dom = loadDom();
  const w = dom.window, doc = w.document;
  const btn = doc.getElementById('jisuSyncHelpBtn');
  const pop = doc.getElementById('jisuSyncHelpPop');
  btn.click();
  assert.equal(pop.hasAttribute('hidden'), false, '눌러도 열리지 않는다');
  assert.equal(btn.getAttribute('aria-expanded'), 'true');
  doc.getElementById('jisuSyncHelpClose').click();
  assert.ok(pop.hasAttribute('hidden'), '✕ 로 닫히지 않는다');
  btn.click();
  assert.equal(pop.hasAttribute('hidden'), false);
  doc.body.click();                      /* 바깥 클릭 */
  assert.ok(pop.hasAttribute('hidden'), '바깥 클릭으로 닫히지 않는다');
  btn.click();
  doc.dispatchEvent(new w.KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
  assert.ok(pop.hasAttribute('hidden'), 'ESC 로 닫히지 않는다');
  /* 안쪽 클릭(다운로드 버튼)은 닫지 않는다 */
  btn.click();
  let closedByInner = false;
  doc.getElementById('jisuSyncHelpDl').addEventListener('click', e => { e.preventDefault(); closedByInner = pop.hasAttribute('hidden'); });
  doc.getElementById('jisuSyncHelpDl').click();
  assert.equal(closedByInner, false, '다운로드 버튼을 눌러도 팝업이 닫힌다');
  /* `!` 를 누르면 내 팝업은 닫힌다 */
  doc.getElementById('jisuSysInfoBtn').click();
  assert.ok(pop.hasAttribute('hidden'), '`!` 를 눌러도 내 팝업이 열려 있다');
  assert.equal(typeof w.jisuSyncHelp, 'object', 'window.jisuSyncHelp 창구가 없다');
  dom.window.close();
});

test('④ 모바일·터치 기기에서는 `!` 와 함께 숨김 + ZIP 파일이 저장소에 함께 배포된다', () => {
  const css = (html.match(/<style id="jisu-sync-help-style">([\s\S]*?)<\/style>/) || [])[1] || '';
  assert.ok(css.length > 100, '안내 버튼 전용 CSS 블록이 없다');
  assert.match(css, /html:not\(\.kiosk\) body:not\(\.worker-zone-only\) > header #jisuSyncHelpBtn\{[\s\S]*?width:20px !important; height:20px !important;/, '`!` 와 같은 유리 칩 규칙이 없다');
  assert.match(css, /@media \(max-width: 900px\), \(pointer: coarse\)\{[\s\S]*?#jisuSyncHelpBtn\{display:none !important;\}/, '모바일 숨김 규칙이 없다');
  /* `!` 를 숨기는 기존 규칙과 같은 스코프를 쓴다 */
  assert.match(css, /html:not\(\.kiosk\) body:not\(\.worker-zone-only\) > header #jisuSyncHelpBtn\{display:none !important;\}/);
  /* 배포 패키지 실체 */
  assert.ok(fs.existsSync(ZIP), 'JISU 폴더에 설치 ZIP 이 없다: ' + ZIP);
  const size = fs.statSync(ZIP).size;
  assert.ok(size > 5000, 'ZIP 이 너무 작다: ' + size);
  const head = fs.readFileSync(ZIP).subarray(0, 2).toString('hex');
  assert.equal(head, '504b', 'ZIP 시그니처가 아니다');
});
