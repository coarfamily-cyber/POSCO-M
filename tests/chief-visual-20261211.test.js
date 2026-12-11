// 실행: node --test tests/chief-visual-20261211.test.js
// 2026-12-11 수뽕 님 지시 묶음 — ① 비서실장 즉석 표·막대 차트(.cb-vis) ② 현장 데이터 사전(JISU_FIELD_GLOSSARY)
//   ③ 평문 아이디·비번 서버 숨김(POST /api/session 만 확인) ④ 08시 파이썬 반 대(144 EA) 미만 환산 금지
// 네트워크·운영 DB·푸시로 나가지 않는다(페이지 스크립트 한 블록만 따로 실행한다).
const fs = require('fs');
const path = require('path');
const assert = require('assert/strict');
const { test } = require('node:test');
const { JSDOM } = require('jsdom');

const ROOT = path.join(__dirname, '..');
const html = fs.readFileSync(path.join(ROOT, 'JISU', 'index.html'), 'utf8');
const gate = fs.readFileSync(path.join(ROOT, 'JISU', 'login-gate.js'), 'utf8');
const apiSession = fs.readFileSync(path.join(ROOT, 'api', 'session.js'), 'utf8');
const py = fs.readFileSync(path.join(ROOT, '.github', 'scripts', 'jisu_apply_schedule.py'), 'utf8');

function visualScript() {
  const i = html.indexOf('<script id="jisu-chief-visual-js">');
  assert.ok(i > 0, '즉석 표·차트 스크립트 블록이 없다');
  const j = html.indexOf('</script>', i);
  return html.slice(i + '<script id="jisu-chief-visual-js">'.length, j);
}

/* 말풍선(.cb-bub) 하나를 가진 최소 문서에서 렌더러만 실행한다 */
function mount(stubs) {
  const dom = new JSDOM('<!doctype html><html><body><div id="m" class="cb-msg ai"><div class="cb-bub">본문</div></div></body></html>', {
    url: 'https://jisu.test/POSCO-M/JISU/index.html',
    runScripts: 'outside-only'
  });
  const w = dom.window;
  if (stubs) {
    if (stubs.rows) w.jisuZoneRows = stubs.rows;
    if (stubs.snapshot) w.jisuZoneAlertSnapshot = () => stubs.snapshot;
    if (stubs.info) w.jisuGetZoneAlertInfo = stubs.info;
  }
  w.eval(visualScript());
  return { w, el: w.document.getElementById('m') };
}

/* ── 1. 정적: CSS·스키마·사전·호출 연결 ───────────────────────────────── */
test('① 말풍선 즉석 표·차트 — CSS(.cb-vis) · 응답 스키마 visual · 호출 2곳 · </body> 위 스크립트', () => {
  ['.cb-vis{', '.cb-vis-table{', '.cb-vis-bars{', '.cb-vis-bar-fill.tone-danger', '.cb-vis-bar-track']
    .forEach(s => assert.ok(html.includes(s), 'CSS 조각이 없다: ' + s));
  /* 크림 말풍선 위에서도 읽히게 어두운 판 + 밝은 글자 */
  assert.ok(/#chiefBubble \.cb-vis\{[\s\S]{0,200}background:rgba\(15,23,38,\.78\)/.test(html), '표 판 색이 없다');
  assert.ok(/#chiefBubble \.cb-vis-table\{[\s\S]{0,120}color:#e2e8f0/.test(html), '표 글자색이 없다');

  /* CHIEF_SCHEMA — visual 은 선택 필드(required 에 넣지 않는다) */
  assert.ok(/visual: \{\s*\n\s*type: 'OBJECT',/.test(html), 'visual 스키마가 없다');
  assert.ok(/required: \['reply', 'actions', 'followups'\]/.test(html), 'required 가 바뀌었다(기존 응답 호환)');
  assert.ok(/bars: \{\s*\n\s*type: 'ARRAY',/.test(html), 'bars 스키마가 없다');

  /* 현장 데이터 사전 — 상수 + systemInstruction 주입 + 즉석 표·차트 규칙 1줄 */
  assert.ok(/var JISU_FIELD_GLOSSARY = \[/.test(html), 'JISU_FIELD_GLOSSARY 가 없다');
  assert.ok(/var CUSTOM_FIELD_NOTES = \[/.test(html), 'CUSTOM_FIELD_NOTES 가 없다');
  assert.ok(/\n      JISU_FIELD_GLOSSARY,\n      memBlock/.test(html), '사전이 systemInstruction 에 붙지 않는다');
  assert.ok(html.includes('즉석 표·차트(2026-12-11)'), '즉석 표·차트 규칙 줄이 없다');
  ['A=1동', 'C=2동', 'D=3동', '똥백', '288 EA = 1대'].forEach(k => assert.ok(html.includes(k), '사전 항목이 없다: ' + k));

  /* 호출 — 키 없음 폴백 · Gemini 응답 둘 다 */
  assert.ok(/window\.jisuRenderChiefVisual\(localEl, null, text, scrollEnd, refitSoon\);/.test(html), '키 없음 경로 연결이 없다');
  assert.ok(/window\.jisuRenderChiefVisual\(aiEl, res && res\.visual, text, scrollEnd, refitSoon\);/.test(html), 'Gemini 경로 연결이 없다');

  /* 스크립트는 </body> 바로 위 */
  const i = html.indexOf('<script id="jisu-chief-visual-js">');
  assert.ok(/<\/script>\s*<\/body>\s*<\/html>\s*$/.test(html.slice(i)), '스크립트가 </body> 바로 위에 있지 않다');
});

/* ── 2. 표 렌더 — 값이 글자로만 들어간다(innerHTML 미사용) ─────────────── */
test('② 즉석 표 — 셀 값이 텍스트로만 들어가고(주입 불가) 칸 수·행 수가 지켜진다', () => {
  const { w, el } = mount();
  w.jisuRenderChiefVisual(el, {
    type: 'table', title: '구역별 현황표', unit: '건',
    columns: ['구역', '상태', '상세'],
    rows: [['출고', '긴급 1', '<img src=x onerror=alert(1)>'], ['포장 2동', '대기', '없음']]
  }, '표로 보여줘');
  const box = el.querySelector('.cb-vis');
  assert.ok(box, '.cb-vis 상자가 없다');
  assert.equal(el.querySelector('.cb-vis-title span').textContent, '구역별 현황표');
  assert.equal(el.querySelector('.cb-vis-unit').textContent, '단위: 건');
  const th = [...el.querySelectorAll('.cb-vis-table th')].map(x => x.textContent);
  assert.deepEqual(th, ['구역', '상태', '상세']);
  const tds = [...el.querySelectorAll('.cb-vis-table td')].map(x => x.textContent);
  assert.deepEqual(tds, ['출고', '긴급 1', '<img src=x onerror=alert(1)>', '포장 2동', '대기', '없음']);
  assert.equal(el.querySelectorAll('.cb-vis-table img').length, 0, '셀 값이 HTML 로 해석됐다(XSS)');
  assert.ok(el.querySelector('.cb-bub .cb-vis'), '말풍선(.cb-bub) 안에 붙지 않았다');
});

/* ── 3. 막대 차트 — 비율·색·0 나눗셈 ──────────────────────────────────── */
test('③ 즉석 막대 차트 — 최대값 기준 비율, tone 색, 전부 0 일 때도 깨지지 않는다', () => {
  const { w, el } = mount();
  w.jisuRenderChiefVisual(el, {
    type: 'bar', title: '구역별 잔여 현황', unit: '건',
    bars: [{ label: '출고', value: 4, tone: 'danger' }, { label: '입고', value: 2, tone: 'warn' }, { label: '포장', value: 0 }]
  }, '막대그래프로');
  const rows = [...el.querySelectorAll('.cb-vis-bar-row')];
  assert.equal(rows.length, 3);
  assert.equal(rows[0].querySelector('.cb-vis-bar-val').textContent, '4건');
  assert.ok(rows[0].querySelector('.cb-vis-bar-fill').classList.contains('tone-danger'));
  assert.ok(rows[1].querySelector('.cb-vis-bar-fill').classList.contains('tone-warn'));
  assert.equal(rows[0].querySelector('.cb-vis-bar-fill').style.width, '100%');
  assert.equal(rows[1].querySelector('.cb-vis-bar-fill').style.width, '50%');
  assert.equal(rows[2].querySelector('.cb-vis-bar-fill').style.width, '0%');

  /* 모두 0 — NaN/Infinity 없이 0% */
  const m2 = mount();
  m2.w.jisuRenderChiefVisual(m2.el, { type: 'bar', bars: [{ label: 'A', value: 0 }] }, '차트');
  const f = m2.el.querySelector('.cb-vis-bar-fill');
  assert.ok(f && /^0%$/.test(f.style.width), '0 나눗셈 방어가 없다: ' + (f && f.style.width));
});

/* ── 4. 키 없음 로컬 폴백 — 스냅샷 실제 값(snap.by)을 쓴다 ─────────────── */
test('④ 키가 없어도 실데이터 표·차트 — 스냅샷({by})의 잔여·이월 수치로 만든다', () => {
  const rows = [
    { key: 'outbound', name: '출고 (OUTBOUND)' },
    { key: 'packaging', name: '포장 2동 (PACKAGING · 2)' }
  ];
  const snapshot = { by: { outbound: { pending: 3, carry: 2 }, packaging: { pending: 0, carry: 1 } }, env: {} };
  const info = (k) => (k === 'outbound' ? { level: 'warn', badge: '이월 2', text: '이월 2건 · 미완료 3건' } : { level: 'idle', badge: '대기', text: '등록된 작업 없음' });

  const t = mount({ rows, snapshot, info });
  t.w.jisuRenderChiefVisual(t.el, null, '구역별 현황 표로 보여줘');
  const cells = [...t.el.querySelectorAll('.cb-vis-table td')].map(x => x.textContent);
  assert.deepEqual(cells, ['출고', '이월 2', '이월 2건 · 미완료 3건', '포장 2동', '대기', '등록된 작업 없음']);

  const b = mount({ rows, snapshot, info });
  b.w.jisuRenderChiefVisual(b.el, null, '구역별 잔여 막대그래프로 보여줘');
  const vals = [...b.el.querySelectorAll('.cb-vis-bar-val')].map(x => x.textContent);
  assert.deepEqual(vals, ['3건', '0건'], 'snap.by 수치를 읽지 않았다: ' + vals.join(','));

  const c = mount({ rows, snapshot, info });
  c.w.jisuRenderChiefVisual(c.el, null, '구역별 이월 차트로');
  const carry = [...c.el.querySelectorAll('.cb-vis-bar-val')].map(x => x.textContent);
  assert.deepEqual(carry, ['2건', '1건'], '이월 수치가 아니다: ' + carry.join(','));
});

/* ── 5. 일반 질문에는 붙지 않는다 ─────────────────────────────────────── */
test('⑤ 일반 질문·"일정표"에는 표를 붙이지 않는다(시각화 요청일 때만)', () => {
  const rows = [{ key: 'outbound', name: '출고 (OUTBOUND)' }];
  const snapshot = { by: { outbound: { pending: 1, carry: 0 } }, env: {} };
  const info = () => ({ level: 'late', badge: '미완료 1', text: '시작 대기 1건' });
  ['출고 몇 건 남았어?', '오늘 일정표 보여줘', '점심 메뉴 추천해줘'].forEach(q => {
    const p = mount({ rows, snapshot, info });
    p.w.jisuRenderChiefVisual(p.el, null, q);
    assert.equal(p.el.querySelector('.cb-vis'), null, '일반 질문에 표가 붙었다: ' + q);
  });
  /* 모델이 직접 준 visual 은 문구와 무관하게 그린다 */
  const p = mount({ rows, snapshot, info });
  p.w.jisuRenderChiefVisual(p.el, { type: 'table', columns: ['A'], rows: [['1']] }, '뭐라도');
  assert.ok(p.el.querySelector('.cb-vis-table'), '모델이 준 visual 을 버렸다');
});

/* ── 6. 평문 비밀번호·서버 숨김 ──────────────────────────────────────── */
test('⑥ 평문 아이디·비번은 공개 코드에 없다 — 관리자·개발자 로그인은 POST /api/session 만 확인', () => {
  assert.equal(/ADMIN_PW\s*=/.test(gate), false, 'login-gate 에 ADMIN_PW 상수가 남아 있다');
  assert.equal(/DEV_PW\s*=/.test(gate), false, 'login-gate 에 DEV_PW 상수가 남아 있다');
  assert.equal(/'4321'/.test(gate) || /'4321'/.test(html), false, "평문 '4321' 이 남아 있다");
  assert.ok(/sessionCall\(\{ mode: mode, id: i, pw: p \}, \{ force: true, noOff: true \}\)/.test(gate), '서버 확인 호출이 없다');
  assert.ok(/doAdminLogin\(id, pw\) \{\n    return verifyAdmin\(id, pw\)/.test(gate), 'doAdminLogin 이 서버 확인을 거치지 않는다');

  /* 서버(api/session.js)도 평문 폴백을 두지 않는다 */
  assert.equal(/process\.env\.JISU_ADMIN_PW \|\|\s*'[^']+'/.test(apiSession), false, '서버에 평문 폴백이 남아 있다');
  assert.equal(/process\.env\.JISU_DEV_PW \|\|\s*'[^']+'/.test(apiSession), false, '서버에 개발자 평문 폴백이 남아 있다');
  assert.ok(/const ADMIN_PW = String\(process\.env\.JISU_ADMIN_PW \|\| ''\);/.test(apiSession), '환경변수만 쓰는 구조가 아니다');
  assert.ok(/if \(typeof a !== 'string' \|\| typeof b !== 'string'\) return false;/.test(apiSession), 'sameText 비문자열 거부가 없다');
  assert.ok(/if \(!a\.length \|\| !b\.length\) return false;/.test(apiSession), 'sameText 빈 문자열 거부가 없다');
});

/* ── 7. GitHub 크론 정리 · 08시 파이썬 가드 ───────────────────────────── */
test('⑦ GitHub 크론은 걷어내고 수동 실행만 · 08시 스크립트는 반 대(144 EA) 미만을 환산하지 않는다', (t) => {
  const yml = fs.readFileSync(path.join(ROOT, '.github', 'workflows', 'jisu-schedule.yml'), 'utf8');
  /* 워크플로 파일은 GitHub App 에 workflows 권한이 없으면 커밋 자체가 거절된다.
     그때는 work/jisu-schedule-cron-off-20261212.patch 로 남겨 두고 이 항목만 '대기'로 둔다. */
  if (/^\s*schedule:/m.test(yml)) {
    assert.ok(fs.existsSync(path.join(ROOT, 'work', 'jisu-schedule-cron-off-20261212.patch')), '크론 끄기 패치가 없다');
    t.skip('jisu-schedule.yml 크론 제거는 GitHub workflow 권한 대기 — work/jisu-schedule-cron-off-20261212.patch 또는 웹 편집으로 적용');
  } else {
    assert.ok(/workflow_dispatch/.test(yml), '수동 실행이 없다');
  }
  assert.ok(/_dae_text[\s\S]{0,400}n < PALLET_PER \/ 2/.test(py), '반 대 미만 환산 가드가 없다');
  assert.ok(/_PALLET_HEAD = re\.compile\(r"\(\?<!\[0-9\.,\]\)/.test(py), '_PALLET_HEAD 앞자리 가드가 없다');
  assert.ok(/for extra in \("carryFrom", "carryCount", "origGoal", "from", "to"\)/.test(py), '이월 필드 승계가 없다');
});
