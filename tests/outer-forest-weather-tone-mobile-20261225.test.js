// 실행: node --test tests/outer-forest-weather-tone-mobile-20261225.test.js
// 2026-12-25 수뽕 님 "지수대시보드 비오는효과시 지도 말고 주변도 어두워지지 같은색상으로 자연스럽게" → "ㅇㅇ 모바일도 모두 적용해줘"
//  · 폰(≤900px) 바깥 숲 배경(html·body 의 고정 숲 판)도 지도와 같은 비·눈 톤으로 —
//    <style id="outer-forest-weather-tone-mobile-css"> (@media (max-width:900px) 전용 · 1안/2안 × 비/눈 4규칙)
//  · PC 톤 블록(outer-forest-weather-tone-css)은 데스크탑 전용 그대로(테스트 ⑫ 가 지킨다)
//  · 보존: 맑음 그대로 · kiosk·worker-zone-only 제외 · filter 금지(글씨 선명도) · data-snow-disabled 롤백 3위치 · Protected 파일 무변경
'use strict';
const fs = require('fs');
const path = require('path');
const assert = require('assert/strict');
const { test } = require('node:test');
const { execFileSync } = require('child_process');

const ROOT = path.join(__dirname, '..');
const INDEX = fs.readFileSync(path.join(ROOT, 'JISU', 'index.html'), 'utf8');
const BASE = '1c81737';   // 이 작업 직전 커밋(origin/main)
const cssBlock = (id) => (INDEX.match(new RegExp('<style id="' + id + '">([\\s\\S]*?)</style>')) || [])[1] || '';
const strip = (s) => s.replace(/\/\*[\s\S]*?\*\//g, '');
const MOB = cssBlock('outer-forest-weather-tone-mobile-css');
const MOB_RAW = strip(MOB);

function ruleBody(selector) {
  const i = MOB_RAW.indexOf(selector);
  if (i < 0) return '';
  const a = MOB_RAW.indexOf('{', i);
  const b = MOB_RAW.indexOf('}', a);
  return MOB_RAW.slice(a, b + 1);
}

test('① 모바일 톤 블록 — outer-forest-weather-tone-css 뒤 · @media (max-width:900px) 전용', () => {
  assert.ok(MOB.length > 500, 'outer-forest-weather-tone-mobile-css 스타일 블록이 없다');
  assert.ok(INDEX.indexOf('id="outer-forest-weather-tone-mobile-css"') > INDEX.indexOf('id="outer-forest-weather-tone-css"'),
    'PC 톤 블록 뒤에 있지 않다(같은 특이도면 뒤가 이긴다)');
  assert.ok(INDEX.indexOf('id="forest-hextech-1an-css"') < INDEX.indexOf('id="outer-forest-weather-tone-mobile-css"'),
    '1안 모바일 맑음 규칙(forest-hextech-1an-css)보다 뒤에 있어야 이긴다');
  const m = MOB_RAW.match(/@media\s*\(max-width:\s*900px\)\s*\{/);
  assert.ok(m, '모바일 미디어 쿼리 안이 아니다');
  // 블록 전체가 @media 하나의 중괄호 안에 있다
  let depth = 0, outside = '';
  const start = MOB_RAW.indexOf(m[0]);
  for (let i = start; i < MOB_RAW.length; i++) {
    const ch = MOB_RAW[i];
    if (ch === '{') depth++;
    else if (ch === '}') depth--;
    if (i < start + m[0].length) continue;
    if (depth === 0) { outside = MOB_RAW.slice(i + 1).trim(); break; }
  }
  assert.equal(outside, '', '@media (max-width:900px) 밖에 규칙이 있다');
  // PC 톤 블록은 모바일 미디어를 섞지 않는다(기존 불변식)
  assert.ok(!/@media\s*\(max-width/.test(cssBlock('outer-forest-weather-tone-css')), 'PC 톤 블록에 모바일 미디어가 섞였다');
});

test('② 1안/2안 × 비/눈 4규칙 — 배경 layers 만 · filter 금지 · clear/kiosk/worker 제외', () => {
  const sels = [...MOB_RAW.matchAll(/([^{}]+)\{/g)].map((m) => m[1].trim()).filter((s) => !s.startsWith('@media'))
    .flatMap((s) => s.split(',').map((x) => x.trim()).filter(Boolean));
  assert.equal(sels.length, 8, '규칙 4개(1안 비·1안 눈·2안 비·2안 눈) × html/body 2선택자 = 8 이어야 한다: ' + sels.length);
  const rain = sels.filter((s) => /\.weather-rain/.test(s));
  const snow = sels.filter((s) => /\.weather-snow/.test(s));
  assert.equal(rain.length, 4, '비 선택자가 1안/2안 × html/body 4개가 아니다');
  assert.equal(snow.length, 4, '눈 선택자가 1안/2안 × html/body 4개가 아니다');
  for (const s of sels) {
    assert.match(s, /html\[data-map-style="[12]"\]/, '지도 1안/2안 한정이 아니다: ' + s.slice(0, 60));
    assert.match(s, /:not\(\.kiosk\)/, '키오스크 제외가 없다: ' + s.slice(0, 60));
    assert.match(s, /:not\(\.worker-zone-only\)/, '작업자 구역 제외가 없다: ' + s.slice(0, 60));
  }
  assert.ok(!/weather-clear|data-weather="clear"/.test(MOB), '맑음 상태를 건드리는 규칙이 있다');
  // 선언은 배경 레이어만 — filter 는 절대 금지(사이드바·헤더 글씨가 흐려진다)
  for (const [, sel, body] of MOB_RAW.matchAll(/([^{}]+)\{([^{}]*)\}/g)) {
    if (sel.trim().startsWith('@media')) continue;
    for (const decl of body.split(';').map((d) => d.trim()).filter(Boolean)) {
      const prop = decl.split(':', 1)[0].trim();
      assert.ok(['background-image', 'background-position', 'background-size'].includes(prop),
        '배경 레이어 말고 다른 속성을 바꾼다: ' + sel.trim().slice(0, 50) + ' { ' + decl.slice(0, 50) + ' }');
      assert.ok(!/filter\s*:/.test(decl), 'filter 를 쓰면 안 된다(글씨 선명도)');
    }
  }
  // position·size·z-index 등 레이아웃 속성 없음 — 자리·간격 그대로
  for (const forbidden of ['position', 'z-index', 'display', 'margin', 'padding', 'inset']) {
    assert.ok(!new RegExp('(^|[;{\\s])' + forbidden.replace('-', '\\-') + '\\s*:').test(MOB_RAW), '레이아웃 속성이 들어갔다: ' + forbidden);
  }
});

test('③ 1안 비/눈 — 진짜 날씨 그림(forest-bg-hextech-rain/snow) · 눈은 롤백 3위치', () => {
  const r1 = ruleBody('html[data-map-style="1"].weather-rain:not(.kiosk):not(.worker-zone-only),');
  const s1 = ruleBody('html[data-map-style="1"].weather-snow:not(.kiosk):not(.worker-zone-only):not([data-snow-disabled="true"]):not(:has(#mapStage[data-snow-disabled="true"])),');
  assert.ok(r1 && s1, '1안 비/눈 규칙을 찾지 못했다');
  assert.match(r1, /url\('\.\/assets\/forest-bg-hextech-rain\.webp\?v=20261225rain'\) !important;/, '1안 비가 진짜 빗속 숲이 아니다');
  assert.match(r1, /linear-gradient\(180deg, rgba\(72,104,148,\.16\)/, '슬레이트-블루 비네팅이 없다');
  assert.match(r1, /radial-gradient\(125% 125% at 50% 46%/, '비 비네팅(가장자리 어둡게)이 없다');
  assert.match(r1, /rgba\(6,14,24,\.30\) 0%, rgba\(6,14,24,\.46\) 100%\)/, '모바일 가독성 어두운 톤(PC brightness .80 대체)이 없다');
  assert.match(s1, /url\('\.\/assets\/forest-bg-hextech-snow\.webp\?v=20261225snow'\) !important;/, '1안 눈이 진짜 설경 숲이 아니다');
  assert.match(s1, /linear-gradient\(180deg, rgba\(232,245,255,\.08\)/, '1안 눈 옅은 서리가 없다(PC ⑫ 와 같은 톤)');
  // 눈 롤백: html · body · #mapStage(:has) 세 위치 모두
  assert.match(MOB, /:not\(\[data-snow-disabled="true"\]\):not\(:has\(#mapStage\[data-snow-disabled="true"\]\)\)/, 'html data-snow-disabled 롤백이 없다');
  assert.match(MOB, /body:not\(\.worker-zone-only\):not\(\[data-snow-disabled="true"\]\)\{/, 'body data-snow-disabled 롤백이 없다');
  assert.match(MOB, /:has\(#mapStage\[data-snow-disabled="true"\]\)/, '#mapStage data-snow-disabled(:has) 롤백이 없다');
  // 1안 눈이 롤백 조건 없이 걸리면(data-snow-disabled 무시) 안 된다 — html 줄·body 줄 모두 조건 포함
  const s1html = 'html[data-map-style="1"].weather-snow:not(.kiosk):not(.worker-zone-only):not([data-snow-disabled="true"]):not(:has(#mapStage[data-snow-disabled="true"])),';
  assert.ok(MOB.includes(s1html), '1안 눈 html 선택자에 롤백 조건(html/body/:has)이 모두 없다');
  assert.ok(MOB.includes('body:not(.worker-zone-only):not([data-snow-disabled="true"]){\n    background-image:\n      linear-gradient(180deg, rgba(232,245,255,.08)'), '1안 눈 body 선택자에 data-snow-disabled 롤백이 없다');
});

test('④ 2안 비/눈 — 실사 날씨 숲(forest-bg-rain/snow.jpg) 왼쪽 숲 구역만(auto 130% · 0% 50%)', () => {
  const r2 = ruleBody('html[data-map-style="2"].weather-rain:not(.kiosk):not(.worker-zone-only),');
  const s2 = ruleBody('html[data-map-style="2"].weather-snow:not(.kiosk):not(.worker-zone-only):not([data-snow-disabled="true"]):not(:has(#mapStage[data-snow-disabled="true"])),');
  assert.ok(r2 && s2, '2안 비/눈 규칙을 찾지 못했다');
  for (const [body, name, url] of [[r2, '비', "url('./assets/forest-bg-rain.jpg?v=202612161040')"], [s2, '눈', "url('./assets/forest-bg-snow.jpg?v=202612161040')"]]) {
    assert.ok(body.includes(url + ' !important;'), '2안 ' + name + ' 숲 판이 ' + url + ' 이 아니다');
    assert.match(body, /background-position: 0% 50% !important;/, '2안 ' + name + ' 위치(왼쪽 숲 구역)가 없다');
    assert.match(body, /background-size: auto 130% !important;/, '2안 ' + name + ' 크기(왼쪽 숲 구역만)가 없다');
  }
  assert.match(r2, /linear-gradient\(180deg, rgba\(88,120,162,\.22\)/, '2안 비 슬레이트-블루 비네팅이 없다');
  assert.match(s2, /linear-gradient\(180deg, rgba\(226,241,255,\.16\)/, '2안 눈 서리 그라데이션이 없다');
  // 2안 눈도 PC 톤 블록과 같이 롤백 조건을 html/body 두 줄 모두에 둔다
  assert.ok(MOB.includes('html[data-map-style="2"].weather-snow:not(.kiosk):not(.worker-zone-only):not([data-snow-disabled="true"]):not(:has(#mapStage[data-snow-disabled="true"])),'),
    '2안 눈 html 선택자에 롤백 조건이 없다');
  assert.ok(/html\[data-map-style="2"\]\.weather-snow[^\n]*body:not\(\.worker-zone-only\):not\(\[data-snow-disabled="true"\]\)\{/.test(MOB),
    '2안 눈 body 선택자에 롤백 조건이 없다');
  // 롤백 뒤 맑은 모습으로 돌아가는 기본 판은 그대로 남아 있다
  assert.ok(INDEX.includes("background:var(--nv-forest) url('./assets/forest-side.png') center top / cover no-repeat fixed !important;"),
    '2안 모바일 맑음 숲 띠(forest-side.png)가 바뀌었다');
  assert.ok(INDEX.includes("url('./assets/forest-bg-hextech.webp?v=202612161040') !important;"), '1안 모바일 맑음 숲이 바뀌었다');
});

test('⑤ 폰에서도 첫 전환에 깜박이지 않게 날씨 숲을 미리 받는다', () => {
  const m = INDEX.match(/\(function preloadForestWeather\(\)\{[\s\S]*?\}\)\(\);/);
  assert.ok(m, 'preloadForestWeather 가 없다');
  const body = m[0];
  assert.match(body, /\['forest-bg-rain\.jpg\?v=202612161040','forest-bg-snow\.jpg\?v=202612161040','forest-bg-hextech-snow\.webp\?v=20261225snow','forest-bg-hextech-rain\.webp\?v=20261225rain'/, '데스크탑 6장 미리 받기가 바뀌었다');
  assert.match(body, /window\.matchMedia\('\(min-width:901px\)'\)\.matches/, '데스크탑 분기가 없다');
  assert.match(body, /mapMode\(\)==='2'/, '폰 분기(지금 보는 지도 1안/2안)가 없다');
  assert.match(body, /'forest-bg-hextech-snow\.webp\?v=20261225snow','forest-bg-hextech-rain\.webp\?v=20261225rain'/, '폰 1안 날씨 숲 2장을 미리 받지 않는다');
  // 1안↔2안 전환 버튼도 폰에서 반대 판을 미리 받는다
  const pm = INDEX.match(/function preloadOtherBg\(mode\)\{[\s\S]*?\n  \}/);
  assert.ok(pm, 'preloadOtherBg 가 없다');
  assert.ok(!/min-width:901px/.test(pm[0]), 'preloadOtherBg 가 아직 데스크탑 전용이다');
  assert.ok(INDEX.includes('preloadOtherBg(mode);'), 'preloadOtherBg 호출이 없다');
});

test('⑥ 보호 파일·기준 무변경 — 운영 DB 쓰기/푸시 경로 수 동일', () => {
  const git = (args) => execFileSync('git', ['-C', ROOT].concat(args), { encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 });
  for (const rel of ['JISU/auth.js', 'JISU/signup.html', 'JISU/admin.html', 'lib/jisu-auth.js', 'database.rules.json', '.github/workflows/jisu-schedule.yml']) {
    const old = git(['show', BASE + ':' + rel]);
    const now = fs.readFileSync(path.join(ROOT, rel), 'utf8');
    assert.equal(now, old, rel + ' 가 바뀌었다');
  }
  const oldIndex = git(['show', BASE + ':JISU/index.html']);
  for (const pat of ['/api/push', 'ntfy.sh', 'firebaseio.com']) {
    assert.equal(INDEX.split(pat).length, oldIndex.split(pat).length, pat + ' 호출 수가 달라졌다');
  }
  // 코드 변경은 JISU/index.html 하나뿐(이 테스트 파일·테스트 폴더 제외)
  const changed = git(['diff', '--name-only', BASE]).trim().split('\n').filter(Boolean).filter((f) => !f.startsWith('tests/'));
  assert.deepEqual(changed, ['JISU/index.html'], '기준 커밋 대비 바뀐 코드 파일이 index.html 하나가 아니다: ' + changed.join(', '));
});
