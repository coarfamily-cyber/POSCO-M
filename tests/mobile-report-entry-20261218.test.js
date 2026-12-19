// 실행: NODE_PATH=<jsdom 설치 경로> node --test tests/mobile-report-entry-20261218.test.js
// 2026-12-18 수뽕 님 지시 — 보고서·실적 개선 ③ 모바일 진입점 열기 → 같은 날 19시 추가 요청
//   (#53321 "모바일 데스크탑 둘다 액셀 ppt 버튼 다 안보이게 해줘"): 상단 헤더(.hdr-tools .xlsx-btn)·
//   실적 모달 PPT(#pfPptBtn)·관리자 창 보고서 버튼(.jg-quick)을 데스크탑·모바일 모두 display:none 으로 숨겼다.
// 2026-12-19 수뽕 님 선택 카드 "관리자 창 안에만 보이게 하기": 상단 헤더 버튼은 계속 숨기고,
//   관리자 창 보고서 버튼(.jg-quick)과 실적 모달 PPT(#pfPptBtn)는 다시 보이게 복원.
//   DOM id 와 내부 열기 로직은 유지한다.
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

test('③ 정적 — 상단 헤더 엑셀·실적 버튼은 숨김 유지, 관리자 창 보고서 버튼(.jg-quick)·실적 모달 PPT(#pfPptBtn)는 복원 (데스크탑·모바일 공통)', () => {
  assert.ok(HTML.includes('html:not(.kiosk) body:not(.worker-zone-only) .hdr-tools .xlsx-btn{display:none !important;}'), '상단 헤더의 모바일 숨김 규칙이 바뀌었다');
  assert.ok(HTML.includes('#xlsxDoneBtn, #perfBtn, .hdr-tools .xlsx-btn{display:none !important;}'), '상단 헤더 엑셀·실적 버튼 숨김 규칙이 없다');
  assert.ok(!HTML.includes('#xlsxDoneBtn, #perfBtn, .hdr-tools .xlsx-btn, #pfPptBtn{display:none !important;}'), '실적 모달 PPT 버튼 숨김 규칙이 남아 있다');
  assert.ok(!HTML.includes('#pfPptBtn{display:none !important;}'), '실적 모달 PPT 버튼 숨김 규칙이 남아 있다');
  assert.ok(HTML.includes('id="xlsxDoneBtn"') && HTML.includes('id="perfBtn"') && HTML.includes('id="pfPptBtn"'), '버튼 DOM id 가 사라졌다(내부 로직 참조 유지)');
  assert.ok(!GATE.includes('.jg-quick, .jg-quick button{display:none !important;}'), '관리자 창 보고서 바로 열기 버튼 영역 숨김 규칙이 남아 있다');
  assert.ok(GATE.includes("'.jg-quick{display:flex;gap:8px;margin-top:14px;flex-wrap:wrap;}'"), '관리자 창 보고서 바로 열기 버튼 영역 표시 규칙이 없다');
  assert.match(GATE, /id="jgQuickExcel" data-jg-act="open-excel">📊 엑셀 보고서<\/button>/, '관리자 창에 엑셀 보고서 버튼이 없다');
  assert.match(GATE, /id="jgQuickPerf" data-jg-act="open-perf">📈 주간\/월간 실적<\/button>/, '관리자 창에 주간/월간 실적 버튼이 없다');
  assert.match(GATE, /else if \(act === 'open-excel' \|\| act === 'open-perf'\) \{[\s\S]*?closePanel\(\);[\s\S]*?jisuOpenReportEntry\(kind\)/, '버튼 클릭 → 관리자 창 닫기 → 보고서 열기 연결이 없다');
  assert.match(HTML, /window\.jisuOpenReportEntry=function\(kind\)\{ const b=\$\(kind==='perf'\?'perfBtn':'xlsxDoneBtn'\); if\(b\)\{ b\.click\(\); return true; \} return false; \};/, 'jisuOpenReportEntry 창구가 없다');
});

test('③ jsdom(412px) — 상단 헤더 버튼만 숨겨지고, 관리자 창 보고서 버튼·실적 모달 PPT 버튼은 보이며 내부 열기 로직도 그대로 동작한다', async () => {
  const { w, errors } = await loadPage();
  try {
    assert.ok(w.JISU_LOGIN, 'login-gate.js 가 로드되지 않았다');
    const disp = el => w.getComputedStyle(el).display;
    /* 상단 헤더 버튼: 계속 숨김 */
    const hx = w.document.getElementById('xlsxDoneBtn'), hp = w.document.getElementById('perfBtn');
    assert.ok(hx && hp, '상단 엑셀·실적 버튼이 없다');
    assert.equal(disp(hx), 'none', '상단 엑셀 버튼이 보인다: ' + disp(hx));
    assert.equal(disp(hp), 'none', '상단 실적 버튼이 보인다: ' + disp(hp));
    /* 실적 모달 내부 PPT 버튼: 복원(보임) */
    const ppt = w.document.getElementById('pfPptBtn');
    assert.ok(ppt, 'PPT 버튼이 없다');
    assert.notEqual(disp(ppt), 'none', '실적 모달 PPT 버튼이 숨겨져 있다');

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
    const qx = w.document.getElementById('jgQuickExcel'), qp = w.document.getElementById('jgQuickPerf');
    assert.ok(qx && qp, '보고서 바로 열기 버튼이 없다');
    assert.notEqual(disp(qx), 'none', '관리자 창 엑셀 보고서 버튼이 숨겨져 있다: ' + disp(qx));
    assert.notEqual(disp(qp), 'none', '관리자 창 주간/월간 실적 버튼이 숨겨져 있다: ' + disp(qp));
    assert.notEqual(disp(qx.closest('.jg-quick')), 'none', '관리자 창 보고서 버튼 영역이 숨겨져 있다: ' + disp(qx.closest('.jg-quick')));
    assert.equal(adm.querySelectorAll('[data-jg-tab]').length, 2, '관리자 창 탭은 기존 2개 그대로여야 한다');

    /* 관리자 창 버튼 → 주간/월간 실적 모달 열기 + 모달 안 PPT 버튼 보임 */
    click(w, qp);
    await sleep(400);
    assert.equal(adm.classList.contains('on'), false, '실적 버튼 내부 연결이 끊겼다(관리자 창이 닫히지 않음)');
    const perf = w.document.getElementById('perfModal');
    assert.equal(perf.hidden, false, '실적 모달이 열리지 않았다');
    assert.equal(w.document.querySelectorAll('#pfSlide .jpr-sheet').length, 11, '실적 시트 11장이 그려지지 않았다');
    assert.ok(w.document.getElementById('pfLiveToggle'), '금일 진행분 포함 토글이 없다');
    assert.notEqual(disp(w.document.getElementById('pfPptBtn')), 'none', '실적 모달 PPT 버튼이 숨겨져 있다: ' + disp(w.document.getElementById('pfPptBtn')));
    w.document.getElementById('pfClose').click();
    await sleep(80);

    /* 관리자 창 버튼 → 엑셀 보고서 확인창 열기 */
    openPanel();
    await sleep(120);
    assert.ok(adm.classList.contains('on'), '관리자 창 재열기 실패');
    const qx2 = w.document.getElementById('jgQuickExcel');
    click(w, qx2);
    await sleep(400);
    assert.equal(adm.classList.contains('on'), false, '엑셀 버튼 내부 연결이 끊겼다(관리자 창이 닫히지 않음)');
    const dl = w.document.getElementById('dlConfirmModal');
    assert.ok(dl && dl.classList.contains('is-open'), '엑셀 보고서 다운로드 확인창이 열리지 않았다');
    assert.match(w.document.getElementById('dlConfirmTitle').textContent, /일일 보고서/);
    const cancel = w.document.getElementById('dlConfirmCancel'); if (cancel) cancel.click();
    await sleep(60);
    assert.deepEqual(errors, [], 'JS 오류: ' + errors.join(' | '));
  } finally {
    quietWindow.stop(w); quietWindow.closeAll();
  }
});
