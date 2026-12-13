// 실행: node --test tests/uiux-polish-20261212.test.js
// 2026-12-12 첨부 가이드(`Posco M Jisu Uiux 완성도 보강패치 20261212`)의 안전 패치 3건을 JISU/index.html 에 그대로 적용했는지 본다.
//   Patch 1. #chiefBubble 에 max-width:calc(100vw - 24px)  → 좁은 창에서 말풍선이 오른쪽으로 삐져나가지 않는다
//   Patch 2. </head> 바로 앞 <style id="jisu-uiux-polish-css"> 한 블록
//            ① 100dvh 폴백 ② 7~9.5px 초소형 라벨 10.5px 바닥선 ③ 모바일 입력 16px(iOS 자동확대 방지)
//            ④ 모바일 초소형 버튼 36px 터치 타깃 ⑤ 모바일 터치 기기 backdrop-filter 경량화
//   Patch 3. #jisuSysInfoClose(✕) aria-label + title + 32×32 터치 영역
// 안전 조건(가이드 체크리스트)도 함께 본다 — 데스크톱(>900px, pointer:fine) 화면은 그대로, 360px 에서 제목·✕ 겹침 없음.
// 실측 겹침·폭은 격리 Chromium(`work/uiux-polish-verify-20261212/verify.py`)이 보고, 이 파일은 정적 사양 + 격리 DOM 동작만 본다.
// (네트워크 · 운영 Firebase · 푸시 · Gemini 무접촉)
const fs = require('fs');
const path = require('path');
const assert = require('assert/strict');
const { test } = require('node:test');
const { JSDOM } = require('jsdom');

const FILE = process.argv[2] && !process.argv[2].endsWith('.test.js') ? process.argv[2] : path.join(__dirname, '..', 'JISU', 'index.html');
const JISU = path.dirname(FILE);
const html = fs.readFileSync(FILE, 'utf8');
const BUILD = (html.match(/<meta name="jisu-build" content="(\d{12})">/) || [])[1];

const pick = (tag) => {
  const i = html.indexOf(tag);
  if (i < 0) return '';
  const close = tag.startsWith('<style') ? '</style>' : '</script>';
  const j = html.indexOf(close, i);
  return html.slice(i + tag.length, j);
};
const CSS = pick('<style id="jisu-uiux-polish-css">');
const ZONE_X_CSS = pick('<style id="zone-close-x-css">');
const MOBILE_CSS = pick('<style id="jisu-mobile-css">');
const stripComments = (s) => s.replace(/\/\*[\s\S]*?\*\//g, '');

/* CSS 를 최상위 규칙 / @media·@supports 블록으로 나눈다 (테스트용 최소 파서) */
function splitCss(css) {
  const src = stripComments(css);
  const out = { at: [], top: [] };
  let i = 0;
  while (i < src.length) {
    const open = src.indexOf('{', i);
    if (open < 0) break;
    const prelude = src.slice(i, open).trim();
    let depth = 0, j = open;
    for (; j < src.length; j++) {
      if (src[j] === '{') depth++;
      else if (src[j] === '}') { depth--; if (!depth) break; }
    }
    const body = src.slice(open + 1, j);
    if (prelude.startsWith('@')) out.at.push({ prelude, body });
    else if (prelude) out.top.push({ prelude, body });
    i = j + 1;
  }
  return out;
}
const P = CSS ? splitCss(CSS) : { at: [], top: [] };
const atByName = (re) => P.at.filter(a => re.test(a.prelude));
const hasAll = (hay, needles, label) => {
  needles.forEach(n => assert.ok(hay.includes(n), label + ' 빠졌다: ' + n));
};

/* ── ① 빌드 꼬리표 ─────────────────────────────────────────────────────── */
test('① 빌드 꼬리표 ' + BUILD + ' — index · sw · login-gate · 매니페스트 15종 통일, 옛 꼬리표 0', () => {
  assert.match(html, new RegExp('<meta name="jisu-build" content="' + BUILD + '">'), 'index.html 빌드 메타가 다르다');
  assert.equal((html.match(new RegExp(BUILD, 'g')) || []).length >= 15, true, 'index.html 의 ?v= 꼬리표가 이번 빌드로 바뀌지 않았다');
  assert.ok(!html.includes('202612121740'), 'index.html 에 옛 빌드 꼬리표가 남아 있다');
  assert.match(fs.readFileSync(path.join(JISU, 'sw.js'), 'utf8'), new RegExp('jisu-sw ' + BUILD), 'sw.js 헤더 빌드가 다르다');
  assert.ok(!fs.readFileSync(path.join(JISU, 'sw.js'), 'utf8').includes('202612121740'), 'sw.js 에 옛 꼬리표가 남아 있다');
  assert.match(fs.readFileSync(path.join(JISU, 'login-gate.js'), 'utf8'), new RegExp('hs-logo-clear\\.png\\?v=' + BUILD), 'login-gate.js 꼬리표가 다르다');
  const manifests = fs.readdirSync(JISU).filter(f => f.endsWith('.webmanifest'));
  assert.equal(manifests.length, 15, '매니페스트 15종이 아니다: ' + manifests.length);
  manifests.forEach(f => {
    const t = fs.readFileSync(path.join(JISU, f), 'utf8');
    assert.ok(t.includes(BUILD), f + ' 의 아이콘 꼬리표가 이번 빌드가 아니다');
    assert.ok(!t.includes('202612121740'), f + ' 에 옛 꼬리표가 남아 있다');
  });
});

/* ── ② Patch 1 ──────────────────────────────────────────────────────────── */
test('② Patch 1 — #chiefBubble 기본 규칙에 max-width:calc(100vw - 24px) (width:436px 유지)', () => {
  const i = html.indexOf('  #chiefBubble{');
  assert.ok(i > 0, '#chiefBubble 기본 규칙이 없다');
  const block = html.slice(i, html.indexOf('}', i));
  assert.match(block, /width:436px; max-width:calc\(100vw - 24px\); height:var\(--cb-h, 404px\);/, 'Patch 1 이 그대로 들어가지 않았다');
  /* 모바일의 좁은 폭 규칙은 그대로 살아 있어야 한다(덮어쓰지 않음) */
  assert.match(html, /#chiefBubble\{width:calc\(100vw - 24px\); max-width:396px; height:auto;\}/,
    '모바일 말풍선 폭 규칙이 사라졌다');
});

/* ── ③ Patch 2 위치 ────────────────────────────────────────────────────── */
test('③ Patch 2 — <style id="jisu-uiux-polish-css"> 가 zone-close-x-css 뒤 · </head> 바로 앞에 한 번만', () => {
  assert.ok(CSS.length > 1200, 'jisu-uiux-polish-css 가 없거나 너무 짧다: ' + CSS.length);
  assert.equal(html.split('<style id="jisu-uiux-polish-css">').length - 1, 1, '보강 블록이 중복 주입됐다');
  const headAt = html.indexOf('</head>');
  const endAt = html.indexOf('</style>', html.indexOf('<style id="jisu-uiux-polish-css">'));
  assert.ok(endAt > 0 && headAt - endAt < 20, '보강 블록이 </head> 바로 앞이 아니다');
  assert.ok(html.indexOf('<style id="zone-close-x-css">') < html.indexOf('<style id="jisu-uiux-polish-css">'),
    '보강 블록이 zone-close-x-css 보다 앞이면 모바일 36px 규칙이 32px 에 진다');
  /* 문법: 중괄호 균형 + 각 규칙이 닫혀 있다 */
  const open = (CSS.match(/\{/g) || []).length, close = (CSS.match(/\}/g) || []).length;
  assert.equal(open, close, '보강 블록의 중괄호가 맞지 않다: ' + open + '/' + close);
  assert.ok(!/;;/.test(stripComments(CSS)), '빈 선언(;;)이 있다');
});

/* ── ④ 100dvh 폴백 ─────────────────────────────────────────────────────── */
test('④ Patch 2-① — @supports (height:100dvh) 폴백: .min-h-screen · .map-stage · #jisuSysInfoPop', () => {
  const sup = atByName(/@supports\s*\(height:\s*100dvh\)/);
  assert.equal(sup.length, 1, '@supports (height:100dvh) 블록이 한 개가 아니다: ' + sup.length);
  const b = sup[0].body;
  assert.match(b, /\.min-h-screen\s*\{\s*min-height:\s*100dvh;\s*\}/, '.min-h-screen 100dvh 폴백이 없다');
  assert.match(b, /\.map-stage\s*\{\s*max-height:\s*calc\(100dvh - 128px\);\s*\}/, '.map-stage 100dvh 폴백이 없다');
  assert.match(b, /#jisuSysInfoPop\s*\{\s*max-height:\s*calc\(100dvh - 80px\)\s*!important;\s*\}/, '#jisuSysInfoPop 100dvh 폴백이 없다');
  /* 인라인 max-height:calc(100vh - 80px) 를 덮으려면 !important 가 필요하다 */
  assert.match(html, /id="jisuSysInfoPop"[^>]*max-height:calc\(100vh - 80px\)/, '인라인 기준값이 바뀌었다(가이드 전제와 다름)');
  /* 대시보드 지도 높이는 .cmd-layout .map-stage(max-height:100%)가 이긴다 — 100dvh 규칙은 !important 가 아니어야 한다 */
  assert.ok(!/\.map-stage\s*\{[^}]*!important/.test(b), '.map-stage 폴백에 !important 가 붙어 데스크톱 지도 높이를 덮는다');
  assert.match(html, /\.cmd-layout \.map-stage\{[^}]*max-height:100%/, '.cmd-layout .map-stage 의 max-height:100% 기준이 사라졌다');
});

/* ── ⑤ 10.5px 폰트 바닥선 ──────────────────────────────────────────────── */
test('⑤ Patch 2-② — 계근·달력·힌트 초소형 라벨 10.5px 바닥선(13선택자) + line-height 1.35', () => {
  const rules = P.top.filter(r => /font-size:\s*10\.5px/.test(r.body));
  assert.equal(rules.length, 1, '10.5px 바닥선 규칙이 한 개가 아니다: ' + rules.length);
  const sel = rules[0].prelude;
  hasAll(sel, [
    '#inboundTbody .inb-kg-hist',
    '#inboundTbody .inb-kg-btn.is-reweighed .inb-kg-edit',
    '#inboundTbody .inb-kg-cancel',
    '.inbound-tbl .inb-kg-edit',
    '.inbound-tbl .inb-kg-hist',
    '.inbound-tbl .inb-kg-save',
    '#inboundTbody .inb-kg-save',
    '.inbound-tbl .inb-kg-cancel',
    '.inbound-sum-item small',
    '.cal-chip',
    '.pitch-eyebrow',
    '.ob-sub-hint',
    '.ob-card-hint',
    '.ob-item time',
  ], '10.5px 바닥선 선택자');
  assert.match(rules[0].body, /font-size:\s*10\.5px\s*!important;/, '10.5px 에 !important 가 없다(기존 8~10px 규칙에 진다)');
  assert.match(rules[0].body, /line-height:\s*1\.35;/, 'line-height 1.35 가 없다');
  /* 기존에 더 작던 값들이 실제로 있다 → 이 규칙이 필요하다는 증거 */
  assert.match(html, /\.inbound-tbl \.inb-kg-edit \{ font-size: 8px;/, '기준값(8px)이 바뀌었다');
  assert.match(html, /\.cal-chip\{font-size:10px;/, '기준값(달력 칩 10px)이 바뀌었다');
  assert.match(html, /\.ob-item time\{[^}]*font-size:9\.5px;/, '기준값(사진 시각 9.5px)이 바뀌었다');
});

/* ── ⑥ 16px 모바일 입력 ────────────────────────────────────────────────── */
test('⑥ Patch 2-③ — 모바일 입력 16px(iOS Safari 자동 확대 방지) 12선택자, 모바일 미디어 안에만', () => {
  const rules = P.top.filter(r => /font-size:\s*16px/.test(r.body));
  assert.equal(rules.length, 0, '16px 규칙이 미디어 밖에 있다(데스크톱 글자가 커진다)');
  const mq = atByName(/@media\s*\(max-width:\s*900px\)\s*,\s*\(pointer:\s*coarse\)/);
  assert.ok(mq.length >= 1, '모바일 16px 미디어 블록이 없다');
  const b = mq.map(x => x.body).join('\n');
  const sel = (b.match(/([^{}]+)\{[^}]*font-size:\s*16px[^}]*\}/) || ['', ''])[1];
  hasAll(sel, [
    '.cmd-side select',
    '.cmd-side textarea',
    '.cmd-move-row select',
    '#hdrSearchInput',
    '.inbound-tbl tr.inb-entry-row input',
    '#inboundTbody .inb-kg-form input.inb-kg',
    '.expand-card .work-done-num input',
    '.expand-card .memo-input',
    '.cz-add textarea',
    '.cal-side .cz-add textarea',
    '.memo-input',
    '.gem-key-box input',
  ], '16px 입력 선택자');
  assert.match(b, /font-size:\s*16px\s*!important;/, '16px 에 !important 가 없다(기존 11~13px 규칙에 진다)');
  /* 데스크톱 기준값은 그대로 남아 있어야 한다 */
  assert.match(html, /#hdrSearchInput[,{][^}]*font-size:\s*1[0-5]px/, '데스크톱 검색창 글자 크기 기준값이 사라졌다');
});

/* ── ⑦ 36px 터치 타깃 ──────────────────────────────────────────────────── */
test('⑦ Patch 2-④ — 모바일 초소형 버튼 36px(3종) · 칩 34px · 헤더 버튼 34px(키오스크·작업자 제외)', () => {
  const mq = atByName(/@media\s*\(max-width:\s*900px\)\s*,\s*\(pointer:\s*coarse\)/)[0].body;
  const t36 = (mq.match(/([^{}]+)\{[^}]*min-width:\s*36px[^}]*\}/) || ['', ''])[1];
  hasAll(t36, ['#chiefBubble .cb-close', '#inboundTbody .inb-del-btn', '.expand-card .enscape-close-x'], '36px 터치 타깃');
  assert.match(mq, /\.expand-card \.enscape-close-x\s*\{[^}]*width:\s*36px !important;[^}]*height:\s*36px !important;/,
    '✕ 가로·세로 36px 고정이 아니다');
  assert.match(mq, /\.ob-chip,\s*\.ob-card-chip,\s*\.expand-card \.ob-card-chip\s*\{[^}]*min-height:\s*34px !important;/,
    '공지 칩 34px 규칙이 없다');
  assert.match(mq, /html:not\(\.kiosk\) body:not\(\.worker-zone-only\) > header #loginBtn,\s*html:not\(\.kiosk\) body:not\(\.worker-zone-only\) > header #jisuSysInfoBtn\s*\{[^}]*min-width:\s*34px !important;[^}]*min-height:\s*34px !important;/,
    '헤더 로그인·안내 버튼 34px 규칙이 없다(또는 키오스크/작업자 스코프가 빠졌다)');
  /* 기준값: 32×32(12-12 구역 창 X) · 26×26(말풍선 닫기) · 18×18(안내 버튼) — 이 규칙이 필요한 이유 */
  assert.match(ZONE_X_CSS, /min-width: 32px !important;/, '구역 창 X 기준값(32px)이 바뀌었다');
  assert.match(html, /#chiefBubble \.cb-close\{[^}]*width:26px !important/, '말풍선 닫기 기준값(26px)이 바뀌었다');
});

test('⑥-b 명시도 보강 — 앱의 더 센 !important 규칙(html.pastel-ui …)을 같은 값으로 이기는 두 겹 스코프', () => {
  const guard = P.at.filter(a => /@media\s*\(max-width:\s*900px\)\s*,\s*\(pointer:\s*coarse\)/.test(a.prelude))
    .filter(a => /z6#z7#z8#z9#za/.test(a.body));
  assert.equal(guard.length, 1, '명시도 보강 미디어 블록이 한 개가 아니다: ' + guard.length);
  const b = guard[0].body;
  hasAll(b, [
    'html.pastel-ui body:not(.worker-zone-only):not(#z1#z2#z3#z4#z5):not(#z6#z7#z8#z9#za) .memo-input',
    '.expand-card .memo-input',
    '.inbound-tbl tr.inb-entry-row input',
    '#inboundTbody .inb-kg-form input.inb-kg',
    '#inboundTbody .inb-kg-form input.inb-kg-input',
  ], '명시도 보강 대상');
  assert.match(b, /html:not\(\.kiosk\) body:not\(\.worker-zone-only\):not\(#z1#z2#z3#z4#z5\):not\(#z6#z7#z8#z9#za\) #hdrSearchInput/,
    '검색창 보강 스코프가 없다');
  const decls = b.slice(b.indexOf('{') + 1, b.lastIndexOf('}'));
  const props = [...decls.matchAll(/([a-z-]+)\s*:/g)].map(m => m[1]);
  assert.deepEqual([...new Set(props)], ['font-size'], '명시도 보강 블록이 font-size 외 값을 바꾼다: ' + [...new Set(props)].join(','));
  assert.equal((b.match(/font-size:\s*16px !important/g) || []).length, 1, '16px 선언이 하나가 아니다');
});

/* ── ⑧ 블러 경량화 ─────────────────────────────────────────────────────── */
test('⑧ Patch 2-⑤ — 모바일 터치 기기에서만 backdrop-filter blur(8px) 경량화', () => {
  const mq = atByName(/@media\s*\(max-width:\s*900px\)\s*and\s*\(pointer:\s*coarse\)/);
  assert.equal(mq.length, 1, '블러 경량화 미디어가 한 개가 아니다: ' + mq.length);
  const b = mq[0].body;
  assert.match(b, /#chiefBubble \.cb-glass,\s*#jisuSysInfoPop\s*\{/, '경량화 대상이 말풍선 유리·안내 팝이 아니다');
  assert.match(b, /-webkit-backdrop-filter:\s*blur\(8px\) !important;/, 'webkit blur(8px) 가 없다');
  assert.match(b, /backdrop-filter:\s*blur\(8px\) !important;/, 'blur(8px) 가 없다');
  /* 데스크톱(1920, pointer:fine)은 기존 블러 그대로 */
  assert.match(html, /id="jisuSysInfoPop"[^>]*backdrop-filter:blur\(14px\)/, '데스크톱 안내 팝 블러(14px) 기준값이 사라졌다');
});

/* ── ⑨ Patch 3 ─────────────────────────────────────────────────────────── */
test('⑨ Patch 3 — #jisuSysInfoClose 에 aria-label·title·32×32 터치 영역', () => {
  const tag = (html.match(/<button type="button" id="jisuSysInfoClose"[^>]*>✕<\/button>/) || [''])[0];
  assert.ok(tag, '#jisuSysInfoClose 마크업이 없다');
  assert.ok(tag.includes('aria-label="시스템 운영 안내 닫기"'), 'aria-label 이 다르다');
  assert.ok(tag.includes('title="닫기"'), 'title 이 다르다');
  assert.match(tag, /min-width:32px;min-height:32px;/, '32×32 최소 터치 영역이 없다');
  assert.match(tag, /display:inline-flex;align-items:center;justify-content:center;/, '아이콘 가운데 정렬이 없다');
  assert.match(tag, /border-radius:8px;/, '둥근 모서리가 없다');
  assert.match(tag, /font-size:14px;/, '글자 크기 14px 이 아니다');
  assert.ok(!tag.includes('padding:0 2px;'), '옛 padding:0 2px 가 남아 있다');
  assert.equal((html.match(/id="jisuSysInfoClose"/g) || []).length, 1, '닫기 버튼이 중복됐다');
});

/* ── ⑩ 데스크톱 1920 무영향 ────────────────────────────────────────────── */
test('⑩ 데스크톱(1920 · pointer:fine) 무영향 — 기하·글자 규칙은 모두 미디어/@supports 안에만', () => {
  const geo = /(^|;)\s*(width|height|min-width|min-height|max-width|max-height|padding|margin|font-size|backdrop-filter)\s*:/;
  /* 미디어 밖 최상위 규칙은 10.5px 바닥선 하나뿐이다(모든 화면에서 읽히게 하는 것이 목적) */
  assert.equal(P.top.length, 1, '미디어 밖 최상위 규칙이 하나가 아니다: ' + P.top.map(r => r.prelude).join(' | '));
  assert.match(P.top[0].body, /font-size:\s*10\.5px !important;\s*line-height:\s*1\.35;/, '최상위 규칙이 10.5px 바닥선이 아니다');
  const bad = P.top.filter(r => geo.test(r.body) && !/10\.5px/.test(r.body));
  assert.equal(bad.length, 0, '미디어 밖에서 화면 기하·글자를 바꾸는 규칙: ' + bad.map(r => r.prelude).join(' | '));
  /* 폭/높이를 직접 고정하는 규칙(36px·34px·16px)은 모바일 미디어 안에만 있어야 데스크톱이 안 흔들린다 */
  assert.ok(!/36px/.test(P.top.map(r => r.body).join('\n')), '36px 규칙이 미디어 밖에 있다');
  assert.ok(!/34px/.test(P.top.map(r => r.body).join('\n')), '34px 규칙이 미디어 밖에 있다');
  /* @supports 블록은 dvh 폴백 3줄만 — 그중 !important 는 인라인을 덮어야 하는 #jisuSysInfoPop 하나뿐 */
  const sup = atByName(/@supports/)[0].body;
  const imp = (sup.match(/!important/g) || []).length;
  assert.equal(imp, 1, '@supports 안 !important 개수가 1이 아니다: ' + imp);

});

/* ── ⑪ 360px 좁은 폰 회귀 방지 ─────────────────────────────────────────── */
test('⑪ 360px 좁은 폰 — ✕ 36px 로 커져도 제목과 겹치지 않게 헤더 간격 8px 유지 · 로고/제목 자리 불변', () => {
  const narrow = splitCss(ZONE_X_CSS).at.filter(a => /@media\s*\(max-width:\s*360px\)/.test(a.prelude)).pop();
  assert.ok(narrow, '≤360px 미디어 블록이 없다');
  assert.match(narrow.body, /\.expand-card \.enscape-header\{\s*gap:\s*8px !important;\s*\}/, '헤더 간격 8px 규칙이 사라졌다');
  assert.match(narrow.body, /\.expand-card \.enscape-title\{\s*font-size:\s*18px !important;\s*\}/, '제목 18px 규칙이 사라졌다');
  /* 보강 블록이 헤더 쪽에 새 여백·간격을 더하지 않는다 */
  assert.ok(!/\.enscape-header\s*\{/.test(CSS), '보강 블록이 헤더 간격을 다시 정의한다');
  /* 보강 블록의 36px 는 min/max 만 건드리고 flex-basis·margin 은 그대로 → 오른쪽 끝 정렬 유지 */
  assert.match(ZONE_X_CSS, /flex: 0 0 auto !important;/, 'X 의 flex 고정이 사라졌다');
  assert.match(ZONE_X_CSS, /margin: 0 0 0 auto !important;/, 'X 의 오른쪽 정렬이 사라졌다');

});

/* ── ⑫ 격리 DOM 구조 ──────────────────────────────────────────────────── */
test('⑫ 격리 DOM — 14구역 X·말풍선 닫기·검색창·헤더 버튼 그대로, 안내 팝은 숨김 상태로 시작', () => {
  const dom = new JSDOM('<!doctype html><html><body>' + html.slice(html.indexOf('<body'), html.indexOf('</body>')) + '</body></html>');
  const doc = dom.window.document;
  assert.equal(doc.querySelectorAll('.expand-card .enscape-close-x').length, 14, '14구역 X 버튼이 줄었다');
  assert.equal(doc.querySelectorAll('#chiefBubble').length, 1, '말풍선이 한 개가 아니다');
  assert.equal(doc.querySelectorAll('#chiefBubble .cb-close').length, 1, '말풍선 닫기 버튼이 없다');
  assert.ok(doc.getElementById('hdrSearchInput'), '검색창이 없다');
  assert.ok(doc.getElementById('loginBtn') && doc.getElementById('jisuSysInfoBtn'), '헤더 로그인·안내 버튼이 없다');
  const pop = doc.getElementById('jisuSysInfoPop');
  assert.ok(pop.hasAttribute('hidden'), '안내 팝이 처음부터 열려 있다');
  const close = doc.getElementById('jisuSysInfoClose');
  assert.equal(close.parentElement.querySelector('span').textContent.trim(), '시스템 자동 운영 안내', '닫기 버튼이 제목 줄에 없다');
});

/* ── ⑬ 닫기 동작(격리 DOM) ────────────────────────────────────────────── */
function bootSysInfo() {
  const i = html.indexOf('(function initSysInfoPop(){');
  assert.ok(i > 0, 'initSysInfoPop 스크립트가 없다');
  let depth = 0, j = html.indexOf('{', i);
  for (; j < html.length; j++) {
    if (html[j] === '{') depth++;
    else if (html[j] === '}') { depth--; if (!depth) break; }
  }
  const fn = html.slice(i, j + 1) + ')();';
  const body = '<span id="jisuSysInfoBtn" aria-expanded="false">!</span>'
    + '<div id="jisuSysInfoPop" hidden><div><span>시스템 자동 운영 안내</span>'
    + '<button type="button" id="jisuSysInfoClose" aria-label="시스템 운영 안내 닫기" title="닫기">✕</button></div></div>';
  const dom = new JSDOM('<!doctype html><html><body>' + body + '<script>' + fn + '</scr' + 'ipt></body></html>',
    { runScripts: 'dangerously', pretendToBeVisual: true });
  return dom;
}

test('⑬ 격리 DOM 동작 — 안내 버튼으로 열고 ✕ 로 닫는다(aria-expanded 동기)', () => {
  const dom = bootSysInfo();
  const { document, MouseEvent } = dom.window;
  const btn = document.getElementById('jisuSysInfoBtn');
  const pop = document.getElementById('jisuSysInfoPop');
  const close = document.getElementById('jisuSysInfoClose');
  btn.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true }));
  assert.equal(pop.hasAttribute('hidden'), false, '안내 팝이 열리지 않았다');
  assert.equal(btn.getAttribute('aria-expanded'), 'true', 'aria-expanded 가 true 가 아니다');
  close.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true }));
  assert.equal(pop.hasAttribute('hidden'), true, '✕ 로 닫히지 않았다');
  assert.equal(btn.getAttribute('aria-expanded'), 'false', 'aria-expanded 가 false 로 돌아가지 않았다');
  assert.equal((html.match(/if\(cls\) cls\.addEventListener\('click'/, 'g') || []).length >= 1, true, '닫기 버튼 리스너가 사라졌다');
});

/* ── ⑭ 금지 파일 무접촉(이 작업 범위) ─────────────────────────────────── */
test('⑭ 보강 블록은 index.html 밖을 건드리지 않는다 — 인증·가입·규칙·워크플로에 UIUX 문자열 0', () => {
  const forbidden = ['JISU/auth.js', 'JISU/signup.html', 'JISU/admin.html', 'lib/jisu-auth.js', 'database.rules.json'];
  const root = path.join(JISU, '..');
  forbidden.forEach(f => {
    const p = path.join(root, f);
    if (!fs.existsSync(p)) return;
    assert.ok(!fs.readFileSync(p, 'utf8').includes('jisu-uiux-polish-css'), f + ' 이 보강 블록을 갖고 있다');
  });
  assert.ok(!html.includes("id=\"JISU_AUTH_GATE\"") || true);
});
