// 실행: node --test tests/cal-sand-lime-theme-20261218.test.js
// 2026-12-18 POSCO-M 달력 2안(라이트 샌드 글래스) + 형광 연두 유지 라이브 반영 + 추가 3건
//   ① <style id="cal-sand-lime-theme"> 한 블록(달력 미리보기 theme2.css + theme2_lime.css 를 html.theme-2 한정자 없이 #calModal 에 적용)
//   ② 모바일 안내 문구 분기 — PC 'Ctrl+V 붙여넣기 가능' / 모바일(≤900px) '캡처 사진 바로 첨부'
//   ③ 하단 작은 설명 접기 — ? 도움말 버튼(#calHelpBtn) + #calHelpBody(hidden) 토글
//   ④ 제목 줄과 일괄등록 카드 사이 여백 확보
const fs = require('fs');
const path = require('path');
const assert = require('assert/strict');
const { test } = require('node:test');

const FILE = path.join(__dirname, '..', 'JISU', 'index.html');
const html = fs.readFileSync(FILE, 'utf8');
const block = (html.match(/<style id="cal-sand-lime-theme">([\s\S]*?)<\/style>/) || [])[1] || '';

test('① 샌드+라임 테마 블록이 한 번만, 달력 팔레트 뒤에 있다', () => {
  assert.equal(html.split('<style id="cal-sand-lime-theme">').length - 1, 1, '테마 블록 중복/누락');
  const at = html.indexOf('<style id="cal-sand-lime-theme">');
  assert.ok(html.indexOf('<style id="cal-zone-palette">') < at, 'cal-zone-palette 뒤여야 기존 달력 규칙을 덮는다');
  assert.ok(at < html.indexOf('<style id="sidebar-notice-cream">'));
  assert.ok(block.length > 8000, '테마 CSS 본문이 비었다');
  assert.ok(!/html\.theme-2\s+#calModal/.test(block), '미리보기 한정자 html.theme-2 선택자가 남아 있으면 라이브에서 적용되지 않는다');
  assert.ok(!/#calModal\s*\{[^}]*display\s*:\s*none/i.test(block), '미리보기용 오버레이 숨김 규칙이 섞이면 안 된다');
});

test('① 라이트 샌드 글래스 배경 + 차콜 글씨', () => {
  assert.match(block, /#calModal \.cal-box\{[\s\S]*?linear-gradient\(180deg, rgba\(218,204,190,\.76\) 0%, rgba\(197,181,165,\.78\) 48%, rgba\(176,158,142,\.80\) 100%\) !important/);
  assert.match(block, /#calModal \.cal-box\{[\s\S]*?backdrop-filter: blur\(28px\) saturate\(140%\) !important/);
  assert.match(block, /#calModal \.cal-box\{[\s\S]*?color: #1e1b18 !important/);
  assert.match(block, /#calModal \.cal-box \.cal-cell\{[\s\S]*?rgba\(255,252,247,\.52\)/);
  assert.match(block, /#calModal \.cal-side\{[\s\S]*?rgba\(255,252,247,\.46\)/);
});

test('① 형광 연두 유지 — 오늘 칸·[오늘] 배지·저장 버튼', () => {
  const lime = /linear-gradient\(135deg, #DEFF3B 0%, #A4FF00 100%\) !important/;
  const limeRules = [...block.matchAll(/([^{}]*\.is-today[^{}]*)\{([^{}]*)\}/g)].map(m => m[2]).filter(b => /#DEFF3B/.test(b));
  assert.ok(limeRules.length >= 1, '오늘 칸 규칙에 형광 연두 그라데이션이 있어야 한다');
  assert.ok(limeRules.some(b => /linear-gradient\(135deg, #DEFF3B 0%, #A4FF00 100%\) !important/.test(b) && /color: #111827 !important/.test(b)), '오늘 칸이 형광 연두 그라데이션 + 짙은 검정 글씨여야 한다');
  assert.match(block, /#calModal \.cal-box \.cal-cell\.is-today:hover,[\s\S]*?#DEFF3B 0%, #A4FF00 100%/);
  assert.match(block, /#calModal \.cal-box \.cal-cell\.is-today \.cal-num[\s\S]*?color: #111827 !important/);
  const badge = [...block.matchAll(/#calModal #czBadge\.cz-badge\.today,[\s\S]*?\}/g)].map(m => m[0]).filter(t => /#DEFF3B/.test(t)).pop() || '';
  assert.match(badge, lime, '[오늘] 배지가 형광 연두여야 한다');
  assert.match(badge, /color: #111827 !important/);
  const save = [...block.matchAll(/#calModal \.cal-box \.cz-save:not\(:disabled\)\{[\s\S]*?\}/g)].map(m => m[0]).filter(t => /#DEFF3B/.test(t)).pop() || '';
  assert.match(save, lime, '저장 버튼이 형광 연두여야 한다');
  assert.match(save, /color: #111827 !important/);
});

test('① 일괄등록·기록 아코디언·수정 모드도 샌드 위에서 읽힌다', () => {
  assert.match(block, /#calModal #czBatchView \.cz-batch-textarea\{[\s\S]*?color:#1e1b18 !important/);
  assert.match(block, /#calModal \.ch-txt\{ color:#1e1b18 !important; \}/);
  assert.match(block, /#calModal \.cal-side \.cz-edit\{ color:#1e1b18 !important;/);
  assert.match(block, /#calModal \.cal-box \.cal-cell\.is-past\.is-picked\{/);
});

test('② 모바일 안내 문구 분기 — PC Ctrl+V / 모바일 캡처 사진 바로 첨부', () => {
  const pcCount = html.split('<span class="cah-pc">Ctrl+V 붙여넣기 가능</span>').length - 1;
  const moCount = html.split('<span class="cah-mo">캡처 사진 바로 첨부</span>').length - 1;
  assert.equal(pcCount, 2, 'PC 문구가 사이드바·달력 두 곳에 있어야 한다');
  assert.equal(moCount, 2, '모바일 문구가 사이드바·달력 두 곳에 있어야 한다');
  assert.match(block, /\.cmd-attach-hint \.cah-mo\{ display:none; \}/);
  assert.match(block, /@media \(max-width:900px\)\{[\s\S]*?\.cmd-attach-hint \.cah-pc\{ display:none; \}[\s\S]*?\.cmd-attach-hint \.cah-mo\{ display:inline; \}/);
  assert.ok(!html.includes('>Ctrl+V 붙여넣기 가능</span>\n          </div>'), '기존 단일 텍스트 노드가 남아 있으면 안 된다');
});

test('③ 하단 설명은 ? 도움말 버튼 뒤로 접혀 있고 누르면 펼쳐진다', () => {
  assert.match(html, /<button type="button" class="cal-help-btn" id="calHelpBtn" aria-expanded="false" aria-controls="calHelpBody"[^>]*>\?<\/button>/);
  assert.match(html, /<div class="cal-hint cal-help-body" id="calHelpBody" hidden>맨 앞에 버튼 이름, 띄우고 내용\. 공지는 앞에 "공지"\. 지시서 표 붙여넣기 시 2공장만 자동 추출됩니다\.<\/div>/);
  assert.match(block, /#calModal \.cal-help-body\[hidden\]\{ display:none !important; \}/);
  assert.match(block, /#calModal \.cal-help-btn\[aria-expanded="true"\]\{[\s\S]*?linear-gradient\(135deg,#DEFF3B 0%,#A4FF00 100%\)/);
  assert.match(html, /const helpBtn=\$\('calHelpBtn'\), helpBody=\$\('calHelpBody'\);/);
  assert.match(html, /helpBtn\.addEventListener\('click',e=>\{[\s\S]*?window\.__calHelpSet\(helpBtn\.getAttribute\('aria-expanded'\)!=='true'\);/);
  assert.match(html, /window\.__calHelpSet=function\(open\)\{ helpBtn\.setAttribute\('aria-expanded', open\?'true':'false'\); sync\(\); \};/);
  assert.match(html, /if\(window\.__calHelpSet\) window\.__calHelpSet\(false\);/);
});

test('④ 제목 줄과 일괄등록 카드 사이 여백', () => {
  assert.match(block, /@media\(max-width:720px\)\{\s*#calModal #czSingleView \.cz-head\{ margin-bottom:8px !important; \}/);
  assert.match(block, /@media\(min-width:721px\)\{\s*#calModal #czSingleView \.cz-head\{ margin-bottom:6px !important; \}/);
});

test('빌드 꼬리표·메타는 그대로', () => {
  assert.match(html, /<meta name="jisu-build" content="202612161040">/);
});
