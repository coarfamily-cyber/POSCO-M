// 실행: NODE_PATH=node_modules node tests/tbm-cream-20261224.test.js
// 2026-12-24 — TBM 크림 테마(첨부 가이드) + TBM 부족점 보완(서명 되돌리기·저장 실패 보호·DB 재시도·이동 전 dirty 보호) 검증
const fs = require('fs');
const path = require('path');
const assert = require('node:assert/strict');
const { test } = require('node:test');
const ROOT = path.join(__dirname, '..');
const html = fs.readFileSync(path.join(ROOT, 'JISU', 'index.html'), 'utf8');
const cssM = html.match(/<style id="jisu-tbm-css">([\s\S]*?)<\/style>/);
const css = cssM ? cssM[1] : '';
const t0 = css.indexOf('2026-12-24 수뽕 님 첨부 「Jisu Tbm Cream Theme Guide 20261224」');
const t1 = css.lastIndexOf('}\n', css.length);
const cream = t0 >= 0 ? css.slice(t0) : '';
const scrI = cream.indexOf('@media screen{');
const printI = cream.indexOf('@media print{');

test('① 크림 테마 — 가이드 토큰 8종 + TBM 루트 스코프(#tbmModal/#tbmPad/#tbmSigView/#tbmRoster) 한정', () => {
  assert.ok(t0 >= 0, '크림 테마 블록이 없다');
  assert.ok(scrI >= 0 && (printI < 0 || printI > scrI), '크림 테마는 @media screen 안에 있어야 인쇄(@media print)에 닿지 않는다');
  const tokens = {
    '--tbm-bg-top:#faf7e6': '배경 상단', '--tbm-bg-bottom:#f9f8e6': '배경 하단', '--tbm-surface:#ffffff': '표면',
    '--tbm-border:#e8e3cd': '경계', '--tbm-text:#1f1d1a': '본문 글자', '--tbm-text-muted:#4a453c': '보조 글자',
    '--tbm-badge-lavender:#eadcf5': '배지', '--tbm-shadow-card:0 2px 10px rgba(31,29,26,.05)': '카드 그림자'
  };
  Object.keys(tokens).forEach(k => assert.ok(css.includes(k), '가이드 토큰 누락: ' + k));
  ['#tbmModal:not([data-tbm-cream="off"])', '#tbmPad:not([data-tbm-cream="off"])', '#tbmSigView:not([data-tbm-cream="off"])', '#tbmRoster:not([data-tbm-cream="off"])']
    .forEach(sel => assert.ok(cream.includes(sel), 'TBM 루트 스코프 누락: ' + sel));
  assert.ok(/color-scheme:light !important/.test(cream), '라이트 스킴 고정이 없다');
  assert.ok(/background:linear-gradient\(180deg,var\(--tbm-bg-top\) 0%,var\(--tbm-bg-bottom\) 100%\) !important/.test(cream), '크림 그라데이션 배경이 없다');
  assert.ok(/\.tbm-paper\{[^}]*background-color:var\(--tbm-surface\) !important; background-image:none !important/.test(cream), '종이 유화 배경 제거·순백 표면이 없다');
  assert.ok(/\.tbm-shell\{[^}]*background-image:linear-gradient\(180deg,var\(--tbm-bg-top\) 0%,var\(--tbm-bg-bottom\) 100%\) !important/.test(cream), '쉘 크림 배경이 없다');
  /* 전역 오염 금지 — 크림 블록의 모든 규칙은 TBM 루트로 시작한다(토큰 :root 선언 예외) */
  const body = cream.slice(scrI).replace(/\/\*[\s\S]*?\*\//g, '').replace(/^@media screen\{/, '');
  const rules = body.split('}').map(r => r.trim()).filter(r => r.includes('{'));
  const stray = rules.map(r => r.slice(0, r.indexOf('{')).trim())
    .flatMap(sel => { let z = sel; for (let i = 0; i < 8 && /\([^()]*\)/.test(z); i++) z = z.replace(/\([^()]*\)/g, 'X'); return z.split(',').map(x => x.trim()).filter(Boolean); })
    .filter(sel => !/^(#tbmModal|#tbmPad|#tbmSigView|#tbmRoster)/.test(sel));
  assert.deepEqual(stray, [], 'TBM 밖 전역에 닿는 셀렉터: ' + JSON.stringify(stray.slice(0, 5)));
  assert.ok(rules.length >= 30, '크림 규칙 수가 너무 적다: ' + rules.length);
});

test('② 기존 TBM 규칙·인쇄·#DEFF3B 저장 버튼 보존 + 크림 테마 예외 보호', () => {
  /* 기존 TBM 야간 유화 배경 규칙·저장 버튼 규칙은 지우지 않고 그대로 남긴다 */
  assert.ok(css.includes('.tbm-modal{position:fixed;inset:0;z-index:2147483200;background:linear-gradient(180deg,rgba(4,7,11,.80) 0%,rgba(2,4,8,.92) 100%),url(\'./assets/inbound-hdr-brush-night.webp?v=20261220\')'), '기존 TBM 모달 야간 배경 규칙이 사라졌다');
  assert.ok(css.includes('.tbm-modal[data-shift="night"] .tbm-tb-btn.primary{background:#DEFF3B;border-color:#DEFF3B;color:#0f172a;}'), '야간 저장 버튼 형광 규칙이 사라졌다');
  assert.ok(css.includes('body.tbm-printing #tbmModal .tbm-paper{width:210mm !important;min-height:297mm !important;height:297mm;transform:none !important;box-shadow:none !important;border:0 !important;border-radius:0 !important;padding:8mm 8mm 6mm !important;margin:0 auto !important;overflow:hidden;background:#fff !important;background-image:none !important;color:#111827 !important;}'), 'A4 인쇄 흰 종이 규칙이 변형됐다');
  /* 크림 테마가 저장 버튼·포인트 색을 보호한다 */
  assert.ok(/\.tbm-tb-btn\.primary\{ background:#DEFF3B !important; border-color:#DEFF3B !important; color:#0f172a !important; \}/.test(cream), '크림 테마의 저장 버튼 #DEFF3B 보호가 없다');
  assert.ok(/:is\(button,\.btn,\.badge,\[class\*="primary"\],\[class\*="tbm-tb-btn"\]\) :is\(span,strong\)\{ color:inherit !important; \}/.test(cream), '버튼·배지 내부 글자색 예외가 없다');
  assert.ok(/\.tbm-red\{ color:#dc2626 !important; \}/.test(cream) && /\.tbm-blue\{ color:#1d4ed8 !important; \}/.test(cream), '오렌지·파랑 포인트 글자 보호가 없다');
  assert.ok(/:-webkit-autofill\{ -webkit-box-shadow:0 0 0 1000px var\(--tbm-surface\) inset !important; -webkit-text-fill-color:var\(--tbm-text\) !important; \}/.test(cream), 'autofill 배경/글자 보정이 없다');
  assert.ok(css.includes('#tbmModal .tbm-bar-save{transition:background-color .16s ease,opacity .16s ease !important;transform:none !important;scale:1 !important;translate:none !important;}'), '하단 저장 버튼 모션 무력화 규칙이 사라졌다');
  /* 모바일 412용 반응형 규칙 유지 */
  assert.ok(css.includes('.tbm-paper{width:100%;padding:12px 9px 14px;border-width:7px;border-radius:12px;font-size:11px;}'), '모바일 종이 규칙이 사라졌다');
});

test('③ TBM 기능 보완 — 서명 되돌리기 버튼·스냅샷 스택·저장 실패 보호·DB 자동 재시도·탭 이동 dirty 보호', () => {
  assert.ok(html.includes('<button type="button" id="tbmPadUndo" title="마지막 획을 지웁니다">되돌리기</button>'), '서명 패드 되돌리기 버튼이 없다');
  assert.ok(html.includes('var padUndoStack = [];'), '되돌리기 스냅샷 스택 선언이 없다');
  assert.ok(html.includes('padUndoStack.push(padCtx.getImageData(0, 0, cv.width, cv.height))'), '획 긋기 전 스냅샷 캡처가 없다');
  assert.ok(html.includes('function undoPad() {') && html.includes("els.padUndo.addEventListener('click', undoPad);"), 'undoPad 결선이 없다');
  /* 로컬 저장 실패를 성공으로 넘기지 않는다 */
  assert.ok(html.includes("if (!ok && (!opts.remote || TBM_PREVIEW)) {"), '로컬 저장 실패 보호 분기가 없다');
  assert.ok(html.includes("setSaveState('로컬 저장 실패 — 저장 공간 부족', true);"), '로컬 저장 실패 상태 표시가 없다');
  /* DB 저장 실패·오프라인 자동 재시도(최대 8회) + online 즉시 재시도 */
  assert.ok(html.includes('function flushPendingRemote() {') && html.includes('function schedulePendingRemote() {'), 'DB 재시도 함수가 없다');
  assert.ok(html.includes("window.addEventListener('online', function () {"), '온라인 복귀 재시도 리스너가 없다');
  assert.ok(html.includes('if (pendingRemoteTries >= 8) {'), '재시도 상한(8회)이 없다');
  /* 조·파트 탭 이동 전 dirty 자동 저장 실패 시 이동 차단 */
  const guards = html.match(/if \(state\.dirty\) \{ var sc[CP S] = commit\(\{ remote: false \}\); if \(!sc[CP S] \|\| sc[CP S]\.ok === false\)/g) || [];
  assert.equal(guards.length, 3, '탭 이동 dirty 보호가 3곳(조 탭·파트 탭·setPart)에 다 있지 않다: ' + guards.length);
  /* 서명 패드 터치 스크롤 차단 유지 */
  assert.ok(html.includes('#tbmPadCanvas{display:block;width:100%;height:100%;touch-action:none;'), '서명 캔버스 touch-action:none 이 사라졌다');
});

test('④ TBM 크림 사양 문서 — 첨부 가이드 파일과 토큰이 일치한다', () => {
  const g = '/workspace/attachments/2026-12-24/Jisu Tbm Cream Theme Guide 20261224-e49135b2502e479bb8f01e8d5d24e7f5.md';
  if (!fs.existsSync(g)) { assert.ok(true, '첨부 가이드 파일 없음 — 토큰 검사는 ①에서 수행'); return; }
  const guide = fs.readFileSync(g, 'utf8');
  ['--tbm-bg-top', '#faf7e6', '--tbm-bg-bottom', '#f9f8e6', '--tbm-surface', '#ffffff', '--tbm-border', '#e8e3cd', '--tbm-text', '#1f1d1a', '--tbm-text-muted', '#4a453c', '--tbm-badge-lavender', '#eadcf5'].forEach(tok => {
    assert.ok(guide.includes(tok), '가이드에 토큰이 없나? ' + tok);
    assert.ok(css.includes(tok), 'index.html 크림 토큰 누락: ' + tok);
  });
});
