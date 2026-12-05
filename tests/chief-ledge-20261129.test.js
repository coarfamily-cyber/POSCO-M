// 실행: NODE_PATH=<jsdom 설치 경로> node --test tests/chief-ledge-20261129.test.js
//        (개별 실행: NODE_PATH=<jsdom 설치 경로> node tests/chief-ledge-20261129.test.js JISU/index.html)
// 2026-11-29 수뽕 님 지시 — tmp/patch-20261129-final 의 두 기능만 최신본에 병합한 회귀 테스트.
//   ① 캐릭터 팔·다리 걸침 배치 (syncChiefDock)
//      · 데스크탑(>900px): #cmdSide 는 overflow-y:auto 라 제목줄 안에 두면 머리가 잘린다
//        → #jisuChiefBtn 을 body 직속으로 옮겨 position:fixed, 사이드바 오른쪽 위 테두리에 건다.
//      · 모바일(≤900px): (2026-12-05 수뽕 님 변경) 카드 오른쪽 끝 38×90 매달림을 없애고
//        '이월' 버튼 줄(#sideToolsRow)을 2열 flex 로 — 왼쪽 이월 68%, 오른쪽 칸에 전신 지수(#jisuChiefBtn).
//        (2026-11-29 20:00 첨부 대시보드 반영본의 '화면 우측 fixed 매달림'은 12-05 에 문서 흐름으로 돌아왔다.)
//      · 키오스크(?kiosk=1)·작업자(?zone=) 화면은 예전처럼 제목줄 안(걸침 없음) — 걸침 클래스도 숨긴다.
//      · '비서실장' 글자·알약(.jisu-chief-label·.jisu-chief-pill-dock)은 넣지 않는다 — 3D 캐릭터만.
//   ② 엑셀 collectPhotos() 작업자 구역 사진 분기
//      · 인증 게이트에 작업자로 로그인(claims.role!=='admin' && claims.zone)했으면 /jisu/photos/{구역}.json 만 조회
//        (인증 규칙이 관리자용 /photos.json 전체 조회를 막는다). 토큰은 지금처럼 ?auth=, 주소는 JISU_FIREBASE_CONFIG.databaseURL.
// 회귀 테스트 — jsdom + 가짜 Firebase + 가짜 IndexedDB. 네트워크·운영 DB·푸시 서버로 나가지 않는다.
const fs = require('fs');
const path = require('path');
const assert = require('assert/strict');
const { test } = require('node:test');
const { JSDOM, VirtualConsole } = require('jsdom');
require('./integration/late-noise');   /* 닫힌 jsdom 창의 잔여 비동기 오류만 걸러 낸다 (2026-12-02) */
const { makeFakeFirebase } = require('./integration/fakefb');

const ROOT = path.join(__dirname, '..');
const FILE = process.argv[2] && !process.argv[2].endsWith('.test.js') ? process.argv[2] : path.join(ROOT, 'JISU', 'index.html');
const html = fs.readFileSync(FILE, 'utf8');

const sleep = ms => new Promise(r => setTimeout(r, ms));
const today = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Seoul', year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date());
const DEFAULT_DB = 'https://posco-m-jisu-default-rtdb.asia-southeast1.firebasedatabase.app';

const opened = [];
function softClose(w) {
  try { w.__jisuClosed = true; } catch (_) { }
  try { (w.__jisuTimers || new Set()).forEach(id => { try { w.clearTimeout(id); w.clearInterval(id); } catch (_) { } }); } catch (_) { }
  try { (w.__jisuTimers || new Set()).clear(); } catch (_) { }
}
if (typeof test.after === 'function') test.after(async () => {
  opened.forEach(softClose); await sleep(200);
  opened.forEach(w => { try { w.close(); } catch (_) { } }); await sleep(300);
});

/* 페이지 하나 띄우기 — 밖으로 나가는 요청은 전부 가짜 응답(사진 요청은 구역별 더미를 돌려준다) */
async function loadPage(opt) {
  opt = opt || {};
  const errors = [], urls = [];
  const photoJson = opt.photoJson || {};
  const vc = new VirtualConsole();
  const envOnly = m => /Not implemented: HTMLCanvasElement\.prototype\.getContext/.test(m);
  vc.on('jsdomError', e => { const m = String(e.message || e); if (!envOnly(m)) errors.push('jsdom: ' + m.slice(0, 200)); });
  vc.on('error', (...a) => errors.push('error: ' + a.map(String).join(' ').slice(0, 200)));
  const fidb = require('fake-indexeddb');
  const fake = makeFakeFirebase();
  const dom = new JSDOM(html, {
    url: opt.url || 'https://jisu.test/POSCO-M/JISU/index.html',
    runScripts: 'dangerously', pretendToBeVisual: true, virtualConsole: vc,
    beforeParse(w) {
      w.firebase = fake.firebase;
      w.indexedDB = fidb.indexedDB;
      ['IDBKeyRange', 'IDBObjectStore', 'IDBIndex', 'IDBCursor', 'IDBCursorWithValue', 'IDBDatabase', 'IDBTransaction', 'IDBRequest', 'IDBOpenDBRequest', 'IDBFactory', 'IDBVersionChangeEvent'].forEach(n => { if (fidb[n]) w[n] = fidb[n]; });
      w.alert = () => { }; w.confirm = () => true;
      w.matchMedia = w.matchMedia || (() => ({ matches: false, addListener() { }, removeListener() { }, addEventListener() { }, removeEventListener() { } }));
      w.ResizeObserver = w.ResizeObserver || class { observe() { } unobserve() { } disconnect() { } };
      w.IntersectionObserver = w.IntersectionObserver || class { observe() { } unobserve() { } disconnect() { } };
      w.scrollTo = () => { };
      w.fetch = (url, opts) => {
        const u = String(url);
        urls.push(u);
        const pathOnly = u.split('?')[0];
        let key = null;
        if (/\/photos\.json$/.test(pathOnly)) key = '_all';
        else { const m = /\/photos\/([^/]+)\.json$/.exec(pathOnly); if (m) key = decodeURIComponent(m[1]); }
        if (key !== null) {
          return Promise.resolve({ ok: true, status: 200, json: () => Promise.resolve(photoJson[key] || {}), text: () => Promise.resolve('') });
        }
        return Promise.resolve({ ok: true, status: 200, json: () => Promise.resolve({}), text: () => Promise.resolve('') });
      };
      w.JISU_SCHEDULE_APPLY_TIME = { hour: 23, minute: 59 };
      w.__jisuClosed = false; w.__jisuTimers = new Set();
      const _st = w.setTimeout.bind(w), _si = w.setInterval.bind(w);
      w.setTimeout = (fn, ms, ...a) => { const id = _st(() => { w.__jisuTimers.delete(id); if (!w.__jisuClosed) fn(...a); }, ms); w.__jisuTimers.add(id); return id; };
      w.setInterval = (fn, ms, ...a) => { const id = _si(() => { if (!w.__jisuClosed) fn(...a); }, ms); w.__jisuTimers.add(id); return id; };
    }
  });
  opened.push(dom.window);
  await sleep(opt.wait || 1700);
  return { w: dom.window, errors, urls };
}

/* jsdom 은 레이아웃이 없다 — 사이드바 사각형을 실제 화면처럼 흉내내 자리 계산을 검사한다 */
function stubLayout(w, o) {
  const doc = w.document;
  const side = doc.getElementById('cmdSide');
  const rect = (r) => () => ({ x: r.left, y: r.top, left: r.left, top: r.top, right: r.left + r.width, bottom: r.top + r.height, width: r.width, height: r.height });
  if (side) side.getBoundingClientRect = rect(o);
  Object.defineProperty(w, 'innerWidth', { value: o.vw, configurable: true });
  w.dispatchEvent(new w.Event('resize'));
  return side;
}

/* ───────────────── 1. 스타일·마크업: 걸침 CSS 는 있고, 글자 알약은 없다 ───────────────── */
test('걸침 스타일(고정·모바일·숨쉬기)이 들어 있고 비서실장 글자·알약은 없다', async () => {
  const p = await loadPage({});
  try {
    const doc = p.w.document;
    const cssEl = doc.getElementById('jisu-chief-3d-style');
    assert.ok(cssEl, '비서실장 3D 스타일이 없다');
    const css = cssEl.textContent;
    /* 위아래 둥둥(jcbFloat) 대신 걸친 자리에서 숨쉬는 회전(jcbLedgeBreath) */
    assert.ok(/#jisuChiefBtn \.jcb-float\{[^}]*animation:none/.test(css), '팔·다리 걸침에서 위아래 흔들림이 꺼지지 않았다');
    assert.ok(/@keyframes jcbLedgeBreath\{/.test(css), '걸침 숨쉬기 애니메이션(jcbLedgeBreath)이 없다');
    assert.ok(/@keyframes jcbLedgeBreath\{[\s\S]*?rotate\(-1\.5deg\)/.test(css), '숨쉬기 회전이 빠졌다');
    /* 데스크탑: body 직속 fixed, 머리 잘림 0 → 사이드바·헤더보다 위 */
    assert.ok(/#jisuChiefBtn\.is-docked-top\{[^}]*position:fixed/.test(css), '데스크탑 걸침이 fixed 가 아니다');
    assert.ok(/#jisuChiefBtn\.is-docked-top\{[^}]*z-index:9990/.test(css), '데스크탑 걸침 z-index 가 낮다(머리가 잘린다)');
    /* 2026-12-05 PC 새 배치: 매달린 클링 → 엄지 척 상반신이 '이월' 줄 위 오른쪽 끝에 걸턴앉는다(110×104) */
    assert.ok(/#jisuChiefBtn\.is-docked-top\{[^}]*width:110px !important; height:104px !important/.test(css), '데스크탑 상반신 상자(110×104)가 아니다');
    assert.ok(/#jisuChiefBtn\.is-docked-top:not\(\.is-angry\) \.jcb-dhero\{display:flex !important/.test(css), '평소 엄지 척 상반신 규칙이 없다');
    assert.ok(/#jisuChiefBtn\.is-docked-top\.is-angry \.jcb-dangry\{display:flex !important/.test(css), '이월 있음 화난 상반신 규칙이 없다');
    assert.ok(/#jisuChiefBtn\.is-docked-top \.jcb-dhero img,[\s\S]*?#jisuChiefBtn\.is-docked-top \.jcb-dangry img\{height:104px/.test(css), '상반신 높이가 104px 가 아니다');
    assert.ok(/#jisuChiefBtn\.is-docked-top \.jcb-float\{display:none/.test(css), '데스크탑에서 클링 포즈를 숨기지 않는다');
    assert.ok(/#jisuChiefBtn \.jcb-hero\{[^}]*width:auto; height:52px/.test(css), '제목줄(키오스크·작업자)용 기본 크기가 클링 비율이 아니다');
    /* 2026-12-05 수뽕 님: 모바일은 매달리지 않는다 — '이월' 버튼 줄 2열의 오른쪽 칸에 전신 캐릭터 */
    assert.ok(/@media \(max-width:900px\)[\s\S]*?#jisuChiefBtn\.is-docked-mobile\{[^}]*position:relative/.test(css), '모바일 캐릭터가 문서 흐름(relative)이 아니다');
    assert.ok(/#sideToolsRow\.is-carry-hero-row\{[^}]*display:flex/.test(css), '이월 줄이 2열 flex 가 아니다');
    assert.ok(/#sideToolsRow\.is-carry-hero-row \.carry-tool-btn\{[^}]*flex:0 1 68%/.test(css), '이월 버튼 폭이 68% 가 아니다');
    assert.ok(/#jisuChiefBtn\.is-docked-mobile:not\(\.is-angry\) \.jcb-mhero\{display:flex/.test(css), '모바일 평소 전신 캐릭터가 보이지 않는다');
    assert.ok(/#jisuChiefBtn\.is-docked-mobile\.is-angry \.jcb-mangry\{display:flex/.test(css), '모바일 화난 전신 캐릭터 규칙이 없다');
    assert.ok(/#jisuChiefBtn\.is-docked-mobile \.jcb-mhero img,[\s\S]*?height:100px/.test(css), '모바일 전신 캐릭터 높이가 100px 가 아니다');
    assert.ok(/#jisuChiefBtn\.is-docked-mobile \.jcb-float\{display:none/.test(css), '모바일에서 클링(매달린) 포즈가 숨겨지지 않는다');
    assert.ok(!/#jisuChiefBtn\.is-docked-mobile\{[^}]*right:-12px/.test(css), '모바일에서 12px 잘리던 옛 자리가 남아 있다');
    /* 키오스크에서는 걸침을 숨긴다 */
    assert.ok(/html\.kiosk #jisuChiefBtn\.is-docked-top/.test(css), '키오스크에서 걸침 캐릭터를 숨기지 않는다');
    /* 수뽕 님 지시: 글자·알약은 넣지 않는다 */
    assert.ok(!/\.jisu-chief-label\{/.test(css), "'비서실장' 글자 알약 스타일이 다시 들어왔다");
    assert.ok(!/\.jisu-chief-pill-dock\{/.test(css), '데스크탑용 비서실장 알약(.jisu-chief-pill-dock)이 들어왔다');
    const btn = doc.getElementById('jisuChiefBtn');
    assert.equal(btn.querySelector('.jisu-chief-label'), null, "'비서실장' 알약 요소가 생겼다");
    assert.equal(btn.textContent.trim(), '', '캐릭터 버튼에 글자가 생겼다: ' + btn.textContent.trim());
    assert.equal(doc.querySelector('.jisu-chief-pill-dock'), null, '데스크탑 알약 요소가 생겼다');
    /* 말풍선 상단 알약도 그대로 '대시보드 연동' — 무료 Flash-Lite 표기가 되살아나지 않았다 */
    assert.equal(doc.getElementById('chiefBubble').querySelector('.cb-badge').textContent.trim(), '대시보드 연동');
    assert.equal(p.errors.length, 0, p.errors.join(' | '));
  } finally { softClose(p.w); }
});

/* ───────────────── 2. 데스크탑: body 직속 fixed, 사이드바 오른쪽 위 테두리에 매달린다 ───────────────── */
test('데스크탑 1920: 캐릭터가 body 직속 fixed 로 사이드바 오른쪽 위 테두리에 매달린다', async () => {
  const p = await loadPage({});
  try {
    const doc = p.w.document;
    const btn = doc.getElementById('jisuChiefBtn');
    stubLayout(p.w, { vw: 1920, top: 120, left: 16, width: 400, height: 880 });
    assert.equal(btn.parentElement, doc.body, '사이드바 밖(body 직속)으로 옮겨지지 않았다 — overflow 에 머리가 잘린다');
    assert.equal(btn.classList.contains('is-docked-top'), true, '데스크탑 걸침 클래스가 없다');
    assert.equal(btn.classList.contains('is-docked-mobile'), false, '데스크탑인데 모바일 걸침 클래스가 붙었다');
    /* 2026-12-05 수뽕 님: PC 새 배치 — 상반신(110×104)이 이월 줄 오른쪽 끝 위에 걸턴앉는다.
       jsdom 은 레이아웃이 없어 이월 줄 사각형이 0 → 사이드바 기준 폴백 자리로 떨어진다. */
    assert.equal(btn.style.left, (400 + 16 - 6) + 'px', '가로 자리: ' + btn.style.left);
    assert.equal(btn.style.top, (120 + 8) + 'px', '세로 자리: ' + btn.style.top);
    /* 사이드바 위 끝이 화면 꼭대기에 가까우면 캐릭터 머리가 잘리지 않게 8px 아래로 막는다 */
    stubLayout(p.w, { vw: 1920, top: 0, left: 16, width: 400, height: 880 });
    const top = parseInt(btn.style.top, 10);
    assert.ok(top >= 8, '머리 잘림 방지로 내려가지 않았다(top=' + top + ')');
    assert.equal(p.errors.length, 0, p.errors.join(' | '));
  } finally { softClose(p.w); }
});

/* ───────────────── 3. 모바일: body 직속 fixed, 화면 오른쪽 끝에 매달린다 ───────────────── */
/* ───────────────── 3. 모바일: '이월' 줄 2열 오른쪽 칸으로 들어간다 ───────────────── */
test('모바일 412: 캐릭터가 이월 버튼 줄(sideToolsRow) 오른쪽 칸으로 옮겨지고 좌표 고정이 없다', async () => {
  const p = await loadPage({});
  try {
    const doc = p.w.document;
    const btn = doc.getElementById('jisuChiefBtn');
    const row = doc.getElementById('sideToolsRow');
    const side = stubLayout(p.w, { vw: 412, top: 150, left: 14, width: 384, height: 1200 });
    /* 2026-12-05 수뽕 님: 카드 오른쪽 끝 매달림 → '이월' 버튼 줄 2열의 오른쪽 칸 */
    assert.equal(btn.parentElement, row, '모바일에서 캐릭터가 이월 줄(sideToolsRow) 안에 없다');
    assert.equal(btn.classList.contains('is-docked-mobile'), true, '모바일 걸침 클래스가 없다');
    assert.equal(btn.classList.contains('is-docked-top'), false, '모바일인데 데스크탑 걸침 클래스가 남아 있다');
    assert.equal(row.classList.contains('is-carry-hero-row'), true, '이월 줄에 2열 클래스가 붙지 않았다');
    /* fixed 좌표로 매달리던 인라인 left/top 은 남기지 않는다(문서 흐름이 자리를 잡는다) */
    assert.equal(btn.style.left, '', '인라인 left 가 남아 있다: ' + btn.style.left);
    assert.equal(btn.style.top, '', '인라인 top 이 남아 있다: ' + btn.style.top);
    /* 이월 버튼이 줄의 첫 칸(왼쪽)에 그대로 있다 */
    assert.equal(row.firstElementChild && row.firstElementChild.classList.contains('carry-tool-btn'), true, '이월 버튼이 왼쪽 칸에 없다');
    assert.equal(p.errors.length, 0, p.errors.join(' | '));
  } finally { softClose(p.w); }
});

/* ───────────────── 4. 창 폭을 바꾸면 걸침 자리가 따라 바뀐다 ───────────────── */
test('창 폭을 바꾸면 데스크탑↔모바일 걸침이 따라 바뀐다 (새로고침 없이)', async () => {
  const p = await loadPage({});
  try {
    const doc = p.w.document;
    const btn = doc.getElementById('jisuChiefBtn');
    stubLayout(p.w, { vw: 1366, top: 110, left: 16, width: 300, height: 800 });
    assert.equal(btn.classList.contains('is-docked-top'), true);
    assert.equal(btn.parentElement, doc.body);
    stubLayout(p.w, { vw: 600, top: 100, left: 14, width: 572, height: 1000 });
    assert.equal(btn.classList.contains('is-docked-mobile'), true, '좁은 폭으로 바꿨는데 모바일 걸침이 아니다');
    assert.equal(btn.classList.contains('is-docked-top'), false);
    assert.equal(btn.parentElement, doc.getElementById('sideToolsRow'), '좁은 폭에서 이월 줄로 옮겨지지 않았다');
    assert.equal(doc.getElementById('sideToolsRow').classList.contains('is-carry-hero-row'), true, '이월 줄 2열 클래스가 없다');
    stubLayout(p.w, { vw: 1600, top: 100, left: 16, width: 330, height: 900 });
    assert.equal(btn.parentElement, doc.body, '넓은 폭으로 바꿨는데 body 직속이 아니다');
    assert.equal(btn.classList.contains('is-docked-top'), true);
    assert.equal(doc.getElementById('sideToolsRow').classList.contains('is-carry-hero-row'), false, '넓은 폭인데 이월 줄이 2열로 남아 있다');
    assert.equal(p.errors.length, 0, p.errors.join(' | '));
  } finally { softClose(p.w); }
});

/* ───────────────── 5. 키오스크·작업자 화면은 예전처럼 제목줄 안 (걸침 없음) ───────────────── */
for (const [label, url] of [['키오스크 ?kiosk=1', 'https://jisu.test/POSCO-M/JISU/index.html?kiosk=1'],
                            ['작업자 ?zone=production-a', 'https://jisu.test/POSCO-M/JISU/index.html?zone=production-a']]) {
  test(label + ': 걸침 없이 제목줄 안에 그대로 있고, 걸침 클래스·인라인 자리가 없다', async () => {
    const p = await loadPage({ url });
    try {
      const doc = p.w.document;
      const btn = doc.getElementById('jisuChiefBtn');
      stubLayout(p.w, { vw: 1920, top: 120, left: 16, width: 400, height: 880 });
      assert.ok(btn.closest('.side-title-row'), label + ': 제목줄 안에 없다');
      assert.equal(btn.classList.contains('is-docked-top'), false, label + ': 데스크탑 걸침 클래스가 붙었다');
      assert.equal(btn.classList.contains('is-docked-mobile'), false, label + ': 모바일 걸침 클래스가 붙었다');
      assert.equal(btn.style.left, '', label + ': 인라인 left 가 남아 있다');
      assert.equal(btn.style.top, '', label + ': 인라인 top 이 남아 있다');
      assert.equal(p.errors.length, 0, p.errors.join(' | '));
    } finally { softClose(p.w); }
  });
}

/* ───────────────── 6. 엑셀 사진: 작업자 구역 분기 (onlyZone) ───────────────── */
const photoUrl = (zoneKey) => zoneKey
  ? DEFAULT_DB + '/jisu/photos/' + encodeURIComponent(zoneKey) + '.json'
  : DEFAULT_DB + '/jisu/photos.json';
const zoneShots = (zone) => ({ [zone]: { 'p1': { id: 'p1', at: today + ' 09:10', day: today, name: '입고_1.jpg', data: 'data:image/jpeg;base64,AAAA' } } });
/* jsdom 은 이미지를 실제로 디코딩하지 않아 imgSize() 의 onload 가 영영 안 온다 —
   사진 크기 측정만 가짜 Image 로 대신한다(앱 코드는 그대로). */
function stubImage(w) {
  w.Image = class {
    constructor() { this.naturalWidth = 300; this.naturalHeight = 210; }
    set src(v) { this._src = v; if (this.onload) setTimeout(() => { try { this.onload(); } catch (_) { } }, 0); }
    get src() { return this._src; }
  };
}

test('작업자 로그인(claims.zone)이면 자기 구역 사진만 읽는다 — /photos/{구역}.json', async () => {
  const p = await loadPage({ photoJson: { inbound: { 'p1': { id: 'p1', at: today + ' 09:10', day: today, name: '입고_1.jpg', data: 'data:image/jpeg;base64,AAAA' } } } });
  try {
    const w = p.w;
    w.JISU_FIREBASE_CONFIG.databaseURL = DEFAULT_DB;
    w.jisuAuthInfo = () => Promise.resolve({ token: 'TOK-W', claims: { role: 'worker', zone: 'inbound' } });
    stubImage(w);
    const res = await w.jisuDailyReport.collect(today);
    const hits = p.urls.filter(u => /\/photos(\/|\.json)/.test(u));
    assert.ok(hits.length >= 1, '사진 주소를 부르지 않았다');
    assert.equal(hits[hits.length - 1], photoUrl('inbound') + '?auth=TOK-W', '작업자 조회 주소: ' + hits[hits.length - 1]);
    assert.ok(!hits.some(u => /\/photos\.json/.test(u)), '작업자인데 관리자용 전체(/photos.json)를 불렀다');
    const mine = (res.photos || []).filter(x => x.zone === 'inbound');
    assert.equal(mine.length, 1, '구역 사진이 보고서 사진 목록에 안 들어왔다: ' + JSON.stringify(res.photos));
    assert.equal(mine[0].name, '입고_1.jpg');
    assert.equal(p.errors.length, 0, p.errors.join(' | '));
  } finally { softClose(p.w); }
});

test('관리자 로그인은 예전처럼 전체 /photos.json 을 읽고, 토큰은 ?auth= 로 붙는다', async () => {
  const p = await loadPage({ photoJson: { _all: { inbound: zoneShots('inbound').inbound } } });
  try {
    const w = p.w;
    w.JISU_FIREBASE_CONFIG.databaseURL = DEFAULT_DB;
    w.jisuAuthInfo = () => Promise.resolve({ token: 'TOK-A', claims: { role: 'admin', zone: 'inbound' } });
    stubImage(w);
    const res = await w.jisuDailyReport.collect(today);
    const hits = p.urls.filter(u => /\/photos(\/|\.json)/.test(u));
    assert.equal(hits[hits.length - 1], photoUrl('') + '?auth=TOK-A', '관리자 조회 주소: ' + hits[hits.length - 1]);
    assert.ok(!hits.some(u => /\/photos\/inbound\.json/.test(u)), '관리자인데 구역 경로로 샜다');
    assert.equal((res.photos || []).length, 1, '전체 조회 사진이 안 들어왔다');
    assert.equal(p.errors.length, 0, p.errors.join(' | '));
  } finally { softClose(p.w); }
});

test('로그인 게이트가 꺼져 있으면(토큰·권한 없음) 지금처럼 전체를 토큰 없이 읽는다', async () => {
  const p = await loadPage({ photoJson: { _all: { inbound: zoneShots('inbound').inbound } } });
  try {
    const w = p.w;
    w.JISU_FIREBASE_CONFIG.databaseURL = DEFAULT_DB;
    w.jisuAuthInfo = () => Promise.resolve(null);
    stubImage(w);
    const res = await w.jisuDailyReport.collect(today);
    const hits = p.urls.filter(u => /\/photos(\/|\.json)/.test(u));
    assert.equal(hits[hits.length - 1], photoUrl(''), '게이트 꺼짐 주소: ' + hits[hits.length - 1]);
    assert.equal((res.photos || []).length, 1, '종전과 같이 전체 사진이 들어와야 한다');
    assert.equal(p.errors.length, 0, p.errors.join(' | '));
  } finally { softClose(p.w); }
});
