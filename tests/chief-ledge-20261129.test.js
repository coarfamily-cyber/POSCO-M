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

/* ── 2026-12-06 보완: 아래 세 helper 가 파일에서 빠져 있어 3개 테스트가 '정의되지 않음'으로 실패했다.
   (운영 DB·네트워크로 나가지 않는다 — 사진 주소는 가짜 fetch 가 받는다) */
/* 사진 경로: 관리자 = /jisu/photos.json · 작업자 = /jisu/photos/{구역}.json */
const photoUrl = zone => DEFAULT_DB + '/jisu/' + (zone ? 'photos/' + encodeURIComponent(zone) + '.json' : 'photos.json');
/* 구역 사진 더미 — fake fetch 가 돌려줄 { 구역: { id: 사진 } } */
const zoneShots = zone => ({ [zone]: { p1: { id: 'p1', at: today + ' 09:10', day: today, name: zone + '_1.jpg', data: 'data:image/jpeg;base64,AAAA' } } });
/* jsdom 에는 캔버스 그리기가 없다 — 사진 합성 단계만 건너뛰게 한다(수집 결과에는 영향 없음) */
function stubImage(w) {
  try { w.HTMLCanvasElement.prototype.getContext = function () { return null; }; } catch (_) { }
}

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

/* ───────────────── 1. 배경 투명 WebP 캐릭터·공통 크기 ───────────────── */
test('투명 WebP 두 장과 157×129px 공통 배치를 사용하며 버튼은 제목줄에 있다', async () => {
  const p = await loadPage({});
  try {
    const doc = p.w.document;
    const btn = doc.getElementById('jisuChiefBtn');
    const css = doc.getElementById('jisu-chief-3d-style').textContent;
    const webpCss = css.slice(css.indexOf('/* === 배경 투명 WebP'));
    assert.ok(btn, '비서실장 버튼이 없다');
    assert.equal(btn.parentElement.classList.contains('jisu-chief-wrap'), true, '버튼이 기존 제목줄 래퍼를 벗어났다');
    assert.ok(btn.closest('.side-title-row'), '제목줄 안에 없다');
    assert.equal(btn.querySelectorAll('img').length, 3, '일반·이상감지·화난 WebP 세 장이 아니다');
    assert.match(btn.querySelector('.jcb-normal-img').getAttribute('src'), /mascot-normal\.webp\?v=\d{12}/);
    assert.match(btn.querySelector('.jcb-detect-img').getAttribute('src'), /mascot-detect\.webp\?v=\d{12}/);
    assert.match(btn.querySelector('.jcb-angry-img').getAttribute('src'), /mascot-angry\.webp\?v=\d{12}/);
    assert.equal(btn.querySelector('video'), null, 'MP4 요소가 남아 있다');
    assert.match(webpCss, /#jisuChiefBtn\{[\s\S]*?width:157px !important; height:129px !important/);
    assert.match(webpCss, /#jisuChiefBtn \.jcb-stage\{[^}]*width:157px !important; height:129px !important/);
    assert.match(webpCss, /object-fit:contain !important/);
    assert.match(webpCss, /#sideToolsRow \.carry-tool-btn\{[^}]*width:100% !important/);
    assert.equal(p.errors.length, 0, p.errors.join(' | '));
  } finally { softClose(p.w); }
});

/* ───────────────── 2. 뷰포트 변경에도 캐릭터는 도킹하지 않는다 ───────────── */
test('데스크톱·모바일 폭 변경에도 버튼은 제목줄 래퍼와 이월 버튼 폭을 유지한다', async () => {
  const p = await loadPage({});
  try {
    const doc = p.w.document;
    const btn = doc.getElementById('jisuChiefBtn');
    const home = btn.parentElement;
    const row = doc.getElementById('sideToolsRow');
    for (const vw of [1920, 1366, 900, 600, 412, 360]) {
      stubLayout(p.w, { vw, top: 120, left: 16, width: Math.min(vw - 24, 400), height: 880 });
      assert.equal(btn.parentElement, home, vw + 'px: 버튼이 제목줄에서 이동했다');
      assert.equal(btn.classList.contains('is-docked-top'), false, vw + 'px: PC 도킹 클래스');
      assert.equal(btn.classList.contains('is-docked-mobile'), false, vw + 'px: 모바일 도킹 클래스');
      assert.equal(btn.style.left, '', vw + 'px: 인라인 left가 남았다');
      assert.equal(btn.style.top, '', vw + 'px: 인라인 top이 남았다');
      assert.equal(row.classList.contains('is-carry-hero-row'), false, vw + 'px: 이월 행 오버레이 클래스가 남았다');
    }
    assert.equal(row.querySelector('.carry-tool-btn').style.width, '', '집계 버튼의 폭을 인라인으로 바꾸지 않는다');
    assert.equal(p.errors.length, 0, p.errors.join(' | '));
  } finally { softClose(p.w); }
});

/* ───────────────── 3. 화난 상태·말풍선 상호작용 유지 ──────────────────────── */
test('이월 상태는 캐릭터만 바꾸고 기존 비서실장 말풍선은 계속 열린다', async () => {
  const p = await loadPage({});
  try {
    const doc = p.w.document;
    const btn = doc.getElementById('jisuChiefBtn');
    const hb = doc.querySelector('#sideToolsRow .carry-tool-btn');
    const bubble = doc.getElementById('chiefBubble');
    hb.classList.add('has-pending');
    p.w.jisuChiefMoodSync();
    assert.equal(btn.classList.contains('is-angry'), true, '이월 상태에서 화난 WebP가 선택되지 않았다');
    assert.equal(hb.classList.contains('has-pending'), true, '이월 집계 클래스를 지웠다');
    hb.classList.remove('has-pending');
    p.w.jisuChiefMoodSync();
    assert.equal(btn.classList.contains('is-angry'), false, '이월 해제 후 평소 WebP로 돌아오지 않았다');
    btn.click();
    assert.equal(bubble.classList.contains('is-open'), true, '캐릭터 클릭으로 말풍선이 열리지 않았다');
    assert.equal(btn.getAttribute('aria-expanded'), 'true');
    btn.click();
    assert.equal(bubble.classList.contains('is-open'), false, '다시 눌러도 말풍선이 닫히지 않았다');
    assert.equal(btn.getAttribute('aria-expanded'), 'false');
    assert.equal(p.errors.length, 0, p.errors.join(' | '));
  } finally { softClose(p.w); }
});

/* ───────────────── 4. 키오스크·작업자 화면도 기존 제목줄 위치 유지 ───────── */
for (const [label, url] of [['키오스크 ?kiosk=1', 'https://jisu.test/POSCO-M/JISU/index.html?kiosk=1'],
                            ['작업자 ?zone=production-a', 'https://jisu.test/POSCO-M/JISU/index.html?zone=production-a']]) {
  test(label + ': 캐릭터 도킹 없이 제목줄 안에 남는다', async () => {
    const p = await loadPage({ url });
    try {
      const doc = p.w.document;
      const btn = doc.getElementById('jisuChiefBtn');
      stubLayout(p.w, { vw: 412, top: 120, left: 12, width: 388, height: 880 });
      assert.ok(btn.closest('.side-title-row'), label + ': 제목줄 안에 없다');
      assert.equal(btn.classList.contains('is-docked-top'), false, label + ': 데스크톱 도킹 클래스가 붙었다');
      assert.equal(btn.classList.contains('is-docked-mobile'), false, label + ': 모바일 도킹 클래스가 붙었다');
      assert.equal(btn.style.left, '', label + ': 인라인 좌표가 남았다');
      assert.equal(btn.style.top, '', label + ': 인라인 좌표가 남았다');
      assert.equal(p.errors.length, 0, p.errors.join(' | '));
    } finally { softClose(p.w); }
  });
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
