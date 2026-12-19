// 실행: NODE_PATH=<jsdom 설치 경로> node --test tests/mobile-report-entry-20261218.test.js
// 2026-12-18 수뽕 님 지시 — 보고서·실적 개선 ③ 모바일 진입점 열기 → 같은 날 19시 추가 요청
//   (#53321 "모바일 데스크탑 둘다 액셀 ppt 버튼 다 안보이게 해줘"): 상단 헤더(.hdr-tools .xlsx-btn)·
//   실적 모달 PPT(#pfPptBtn)·관리자 창 보고서 버튼(.jg-quick)을 데스크탑·모바일 모두 display:none 으로 숨겼다.
// 2026-12-19 수뽕 님 선택 카드 "관리자 창 안에만 보이게 하기": 상단 헤더 버튼은 계속 숨기고,
//   관리자 창 보고서 버튼(.jg-quick)과 실적 모달 PPT(#pfPptBtn)는 다시 보이게 복원.
//   DOM id 와 내부 열기 로직은 유지한다.
// 2026-12-19 18:43 수뽕 님 #54462 "상단헤더 오른쪽에 숨기지말고 보이게해줘 관리자창에서는 빼고":
//   상단 헤더 오른쪽 엑셀(#xlsxDoneBtn)·실적(#perfBtn) 버튼 복원(마우스 올려야 보이던 투명 규칙도 제거),
//   관리자 창 보고서 바로 열기(.jg-quick)는 마크업·CSS·클릭 연결 모두 제거.
//   모바일(≤900px) 헤더 숨김 규칙과 실적 모달 PPT(#pfPptBtn)는 그대로 둔다.
// 2026-12-19 #54531 수뽕 님 "액셀 실적버튼 반투명으로 해줘":
//   상단 헤더 [액셀](#xlsxDoneBtn)·[실적](#perfBtn) 버튼을 진한 초록 그라데이션 → 은은한 반투명 글래스
//   (rgba(15,23,42,.36) + rgba(255,255,255,.16) 테두리 + rgba(241,245,249,.85) 글자 + backdrop blur(8px), hover 시 .54).
//   항상 반투명하게 보이되 투명(안 보임) 아님. 모바일 숨김·클릭·#pfPptBtn 그대로.
// jsdom + 가짜 Firebase + 가짜 IndexedDB. 네트워크·운영 DB·푸시 서버로 나가지 않는다.
const fs = require('fs');
const path = require('path');
const assert = require('assert/strict');
const { test } = require('node:test');
const { JSDOM, VirtualConsole, ResourceLoader } = require('jsdom');
const fidb = require('fake-indexeddb');
const quietWindow = require('./integration/quiet-window');
const { makeFakeFirebase } = require('./integration/fakefb');

const ROOT = path.join(__dirname, '..');
const HTML = fs.readFileSync(path.join(ROOT, 'JISU', 'index.html'), 'utf8');
const GATE = fs.readFileSync(path.join(ROOT, 'JISU', 'login-gate.js'), 'utf8');
const sleep = ms => new Promise(r => setTimeout(r, ms));

class LocalLoader extends ResourceLoader {
  fetch(url) {
    try {
      const m = /\/POSCO-M\/JISU\/([\w.\-]+\.js)(?:\?.*)?$/.exec(String(url));
      if (m) return Promise.resolve(fs.readFileSync(path.join(ROOT, 'JISU', m[1])));
    } catch (_) { }
    return Promise.resolve(Buffer.from(''));
  }
}
function mm(w, q) {
  const min = /min-width:\s*(\d+)px/.exec(q || '');
  const max = /max-width:\s*(\d+)px/.exec(q || '');
  let m = true;
  if (min) m = m && w.innerWidth >= Number(min[1]);
  if (max) m = m && w.innerWidth <= Number(max[1]);
  return { matches: m, media: q || '', onchange: null, addListener() { }, removeListener() { }, addEventListener() { }, removeEventListener() { }, dispatchEvent() { return false; } };
}

async function loadPage() {
  const errors = [];
  const vc = new VirtualConsole();
  vc.on('jsdomError', e => { const m = String(e.message || e); if (!/Not implemented|Could not load img/.test(m)) errors.push('jsdom: ' + m.slice(0, 200)); });
  vc.on('error', (...a) => errors.push('error: ' + a.map(String).join(' ').slice(0, 200)));
  const fake = makeFakeFirebase();
  const dom = new JSDOM(HTML, {
    url: 'https://jisu.test/POSCO-M/JISU/index.html',
    runScripts: 'dangerously', pretendToBeVisual: true, virtualConsole: vc, resources: new LocalLoader(),
    beforeParse(w) {
      quietWindow.install(w);
      Object.defineProperty(w, 'innerWidth', { value: 412, configurable: true, writable: true });
      w.firebase = fake.firebase;
      w.indexedDB = fidb.indexedDB;
      ['IDBKeyRange', 'IDBObjectStore', 'IDBIndex', 'IDBCursor', 'IDBCursorWithValue', 'IDBDatabase', 'IDBTransaction', 'IDBRequest', 'IDBOpenDBRequest', 'IDBFactory', 'IDBVersionChangeEvent'].forEach(n => { if (fidb[n]) w[n] = fidb[n]; });
      w.alert = () => { }; w.confirm = () => true;
      w.matchMedia = q => mm(w, q);
      w.ResizeObserver = w.ResizeObserver || class { observe() { } unobserve() { } disconnect() { } };
      w.IntersectionObserver = w.IntersectionObserver || class { observe() { } unobserve() { } disconnect() { } };
      w.scrollTo = () => { };
      w.TextEncoder = w.TextEncoder || TextEncoder; w.TextDecoder = w.TextDecoder || TextDecoder;
      w.URL.createObjectURL = () => 'blob:jisu-test'; w.URL.revokeObjectURL = () => { };
      w.HTMLAnchorElement.prototype.click = function () { };
      w.fetch = (url, init) => {
        if (/\/api\/session$/.test(String(url))) {
          let b = {}; try { b = JSON.parse((init && init.body) || '{}'); } catch (_) { }
          return Promise.resolve({ ok: true, status: 200, json: () => Promise.resolve({ ok: true, mode: b.mode === 'dev' || b.id === '7777' ? 'dev' : 'admin', uid: 'admin:test', role: 'admin', token: 'h.p.s' }) });
        }
        return Promise.resolve({ ok: true, status: 200, json: () => Promise.resolve({}), text: () => Promise.resolve('') });
      };
      try {
        w.localStorage.setItem('jisu-commands-v1', JSON.stringify([
          { id: 'm1', target: 'outbound:RAS-2', kind: 'instruction', text: 'RAS-2 10 TON 상차', at: '12. 18. 09:00', day: '2026-12-18', completed: true, done: 10, by: '김지수' }
        ]));
        w.localStorage.setItem('jisu-user', '김지수');
        const p = Object.fromEntries(new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Seoul', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', hour12: false }).formatToParts(new Date()).map(x => [x.type, x.value]));
        const hh = Number(p.hour === '24' ? 0 : p.hour);
        if (hh >= 8) w.sessionStorage.setItem('jisu-auto-excel-asked', p.year + '-' + p.month + '-' + p.day + (hh >= 18 ? '-pm' : '-am'));
      } catch (_) { }
    }
  });
  const w = dom.window;
  await sleep(2000);
  return { w, errors };
}
const click = (w, el) => { assert.ok(el, '요소가 없다'); el.dispatchEvent(new w.MouseEvent('click', { bubbles: true, cancelable: true })); };

test('③ 정적 — 상단 헤더 엑셀·실적 버튼 복원(투명 숨김 규칙 제거), 관리자 창 보고서 버튼(.jg-quick)은 마크업·CSS·연결 모두 제거, 모바일(≤900px) 숨김 유지', () => {
  assert.ok(HTML.includes('html:not(.kiosk) body:not(.worker-zone-only) .hdr-tools .xlsx-btn{display:none !important;}'), '상단 헤더의 모바일 숨김 규칙이 바뀌었다');
  assert.ok(!HTML.includes('#xlsxDoneBtn, #perfBtn, .hdr-tools .xlsx-btn{display:none !important;}'), '상단 헤더 엑셀·실적 버튼 숨김 규칙이 남아 있다');
  assert.ok(!HTML.includes('.hdr-tools .xlsx-btn{background:transparent !important;'), '상단 헤더 버튼을 마우스 올릴 때만 보이던 투명 규칙이 남아 있다');
  assert.ok(!HTML.includes('#xlsxDoneBtn, #perfBtn, .hdr-tools .xlsx-btn, #pfPptBtn{display:none !important;}'), '실적 모달 PPT 버튼 숨김 규칙이 남아 있다');
  assert.ok(!HTML.includes('#pfPptBtn{display:none !important;}'), '실적 모달 PPT 버튼 숨김 규칙이 남아 있다');
  assert.ok(HTML.includes('id="xlsxDoneBtn"') && HTML.includes('id="perfBtn"') && HTML.includes('id="pfPptBtn"'), '버튼 DOM id 가 사라졌다(내부 로직 참조 유지)');
  assert.ok(!GATE.includes('class="jg-quick"'), '관리자 창 보고서 바로 열기 영역(.jg-quick) 마크업이 남아 있다');
  assert.ok(!GATE.includes('jgQuickExcel') && !GATE.includes('jgQuickPerf'), '관리자 창 보고서 버튼이 남아 있다');
  assert.ok(!GATE.includes('.jg-quick{display:flex'), '관리자 창 보고서 버튼 CSS 가 남아 있다');
  assert.ok(!/open-excel|open-perf/.test(GATE), '관리자 창 보고서 버튼 클릭 연결이 남아 있다');
  assert.match(HTML, /window\.jisuOpenReportEntry=function\(kind\)\{ const b=\$\(kind==='perf'\?'perfBtn':'xlsxDoneBtn'\); if\(b\)\{ b\.click\(\); return true; \} return false; \};/, 'jisuOpenReportEntry 창구가 없다');
  /* 2026-12-19 #54531 "액셀 실적버튼 반투명으로 해줘" — 은은한 반투명 글래스(항상 보임) */
  assert.ok(!/\.xlsx-btn\{[^}]*linear-gradient\(135deg,#15803d,#166534\)/.test(HTML), '상단 헤더 엑셀·실적 버튼에 진한 초록 그라데이션이 남아 있다');
  assert.match(HTML, /\.xlsx-btn\{[^}]*background:rgba\(15,23,42,\.36\)/, '상단 헤더 버튼 반투명 슬레이트 배경이 없다');
  assert.match(HTML, /\.xlsx-btn\{[^}]*border:1px solid rgba\(255,255,255,\.16\)/, '상단 헤더 버튼 반투명 테두리가 없다');
  assert.ok(HTML.includes('box-shadow:inset 0 0 0 1px rgba(255,255,255,.16)'), '전역 border 리셋을 피하는 반투명 1px inset 링 테두리가 없다');
  assert.match(HTML, /\.xlsx-btn\{[^}]*color:rgba\(241,245,249,\.85\)/, '상단 헤더 버튼 소프트 화이트 글자색이 없다');
  assert.match(HTML, /\.xlsx-btn\{[^}]*backdrop-filter:blur\(8px\)/, '상단 헤더 버튼 blur 글래스가 없다');
  assert.ok(HTML.includes('> header .hdr-tools .xlsx-btn:is(#xlsxDoneBtn,#perfBtn):hover') && HTML.includes('border:1px solid rgba(255,255,255,.16) !important') && HTML.includes('background:rgba(15,23,42,.54) !important'), 'hover 시 조금 더 선명해지는 반투명 규칙(반투명 테두리 포함)이 없다');
  assert.ok(!HTML.includes('linear-gradient(135deg,#4f46e5,#4338ca) !important'), '실적 버튼 남색 hover 그라데이션이 남아 있다');
  assert.ok(HTML.includes('html:not(.kiosk) body:not(.worker-zone-only) .hdr-tools .xlsx-btn{display:none !important;}'), '모바일 숨김 규칙은 그대로여야 한다');
});

test('③ jsdom — 상단 헤더 엑셀·실적 버튼이 보이고 내부 열기 로직도 그대로 동작하며, 관리자 창에는 보고서 버튼이 없고 실적 모달 PPT 버튼은 보인다', async () => {
  const { w, errors } = await loadPage();
  try {
    assert.ok(w.JISU_LOGIN, 'login-gate.js 가 로드되지 않았다');
    const disp = el => w.getComputedStyle(el).display;
    /* 상단 헤더 버튼: 복원(보임) — jsdom 은 미디어쿼리를 평가하지 않으므로 데스크탑 계산값으로 본다 */
    const hx = w.document.getElementById('xlsxDoneBtn'), hp = w.document.getElementById('perfBtn');
    assert.ok(hx && hp, '상단 엑셀·실적 버튼이 없다');
    assert.notEqual(disp(hx), 'none', '상단 엑셀 버튼이 숨겨져 있다: ' + disp(hx));
    assert.notEqual(disp(hp), 'none', '상단 실적 버튼이 숨겨져 있다: ' + disp(hp));
    assert.ok(!/transparent|rgba\(0, 0, 0, 0\)/.test(w.getComputedStyle(hx).color), '상단 엑셀 버튼 글자가 투명(숨김)이다: ' + w.getComputedStyle(hx).color);
    assert.ok(!/transparent|rgba\(0, 0, 0, 0\)/.test(w.getComputedStyle(hp).color), '상단 실적 버튼 글자가 투명(숨김)이다: ' + w.getComputedStyle(hp).color);
    /* 2026-12-19 #54531 반투명 글래스 — 항상 반투명하게 보이되 완전 투명은 아니다 */
    for (const [nm, el] of [['엑셀', hx], ['실적', hp]]) {
      const cs = w.getComputedStyle(el);
      assert.ok(!/transparent|rgba\(0, 0, 0, 0\)/.test(cs.backgroundColor || ''), nm + ' 버튼 배경이 완전 투명이다: ' + cs.backgroundColor);
      assert.ok(/rgba\(15,\s*23,\s*42,\s*0?\.36\)/.test(cs.backgroundColor || ''), nm + ' 버튼 반투명 배경이 아니다: ' + cs.backgroundColor);
    }
    /* 실적 모달 내부 PPT 버튼: 복원(보임) */
    const ppt = w.document.getElementById('pfPptBtn');
    assert.ok(ppt, 'PPT 버튼이 없다');
    assert.notEqual(disp(ppt), 'none', '실적 모달 PPT 버튼이 숨겨져 있다');

    /* 상단 헤더 [실적] 클릭 → 실적 모달 열림 + 모달 안 PPT 버튼 보임 */
    click(w, hp);
    await sleep(400);
    const perf = w.document.getElementById('perfModal');
    assert.equal(perf.hidden, false, '실적 모달이 열리지 않았다');
    assert.equal(w.document.querySelectorAll('#pfSlide .jpr-sheet').length, 11, '실적 시트 11장이 그려지지 않았다');
    assert.ok(w.document.getElementById('pfLiveToggle'), '금일 진행분 포함 토글이 없다');
    assert.notEqual(disp(w.document.getElementById('pfPptBtn')), 'none', '실적 모달 PPT 버튼이 숨겨져 있다: ' + disp(w.document.getElementById('pfPptBtn')));
    w.document.getElementById('pfClose').click();
    await sleep(80);

    /* 상단 헤더 [액셀] 클릭 → 엑셀 보고서 확인창 열기 */
    click(w, hx);
    await sleep(400);
    const dl = w.document.getElementById('dlConfirmModal');
    assert.ok(dl && dl.classList.contains('is-open'), '엑셀 보고서 다운로드 확인창이 열리지 않았다');
    assert.match(w.document.getElementById('dlConfirmTitle').textContent, /일일 보고서/);
    const cancel = w.document.getElementById('dlConfirmCancel'); if (cancel) cancel.click();
    await sleep(60);

    /* 관리자 창 — 보고서 바로 열기(.jg-quick) 버튼이 없고 탭은 기존 2개 그대로 */
    const id = w.document.getElementById('jgAdminId'), pw = w.document.getElementById('jgAdminPw'), go = w.document.getElementById('jgAdminGo');
    assert.ok(id && pw && go, '로그인 입력칸이 없다');
    id.value = '7777'; pw.value = 'test-pw';
    click(w, go);
    await sleep(300);
    const openPanel = () => { if (w.JISU_LOGIN.openPanel) w.JISU_LOGIN.openPanel(); };
    if (!(w.document.getElementById('jgAdmin') || {}).classList || !w.document.getElementById('jgAdmin').classList.contains('on')) openPanel();
    await sleep(120);
    const adm = w.document.getElementById('jgAdmin');
    assert.ok(adm && adm.classList.contains('on'), '관리자 창이 열리지 않았다');
    assert.equal(adm.querySelector('.jg-quick'), null, '관리자 창에 보고서 바로 열기 영역(.jg-quick)이 남아 있다');
    assert.equal(w.document.getElementById('jgQuickExcel'), null, '관리자 창에 엑셀 보고서 버튼이 남아 있다');
    assert.equal(w.document.getElementById('jgQuickPerf'), null, '관리자 창에 주간/월간 실적 버튼이 남아 있다');
    assert.equal(adm.querySelectorAll('[data-jg-tab]').length, 2, '관리자 창 탭은 기존 2개 그대로여야 한다');
    assert.deepEqual(errors, [], 'JS 오류: ' + errors.join(' | '));
  } finally {
    quietWindow.stop(w); quietWindow.closeAll();
  }
});
