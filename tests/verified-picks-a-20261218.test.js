// 실행: node --test tests/verified-picks-a-20261218.test.js
// 2026-12-18 POSCO-M 현장 편의 A(3종) 검증 — Additive-only
//   ① 한글 초성 검색: 상단 통합 검색(index.html) + 창고 목록/하이라이트(warehouse-3d.html)
//      — 기존 문자열 포함 비교는 그대로 두고 유니코드 한글 19자 초성 추출 OR 만 추가.
//      — ㅊㄱ→출고 · ㅍㅈ→포장 · ㅂㅈ→봉지 · ㅌㅂ→톤백 매칭, 일반 LOT 번호 비오매칭/기존 검색 유지.
//   ② 현장 사진 라이트박스 확대(#obLbImg · #lbImg): 휠 줌·드래그 이동, 닫기·사진 전환 때 reset,
//      닫힌 상태에서 격리(메인 지도·스크롤과 무관).
//   ③ 아이폰 .heic/.heif 업로드 폴백: 빈 MIME 허용, heic2any 지연 로드·JPEG 변환,
//      로드 실패 시 안전 폴백, 일반 JPEG 무영향.
// 가짜 Firebase + 가짜 IndexedDB — 운영 DB·네트워크·푸시로 나가지 않는다.
const fs = require('fs');
const path = require('path');
const assert = require('assert/strict');
const { test } = require('node:test');
const { JSDOM, VirtualConsole } = require('jsdom');
require('./integration/late-noise');
const quietWindow = require('./integration/quiet-window');
const { makeFakeFirebase } = require('./integration/fakefb');
const fidb = require('fake-indexeddb');

const ROOT = path.join(__dirname, '..');
const INDEX = fs.readFileSync(path.join(ROOT, 'JISU', 'index.html'), 'utf8');
const WH = fs.readFileSync(path.join(ROOT, 'JISU', 'warehouse-3d.html'), 'utf8');
const sleep = ms => new Promise(r => setTimeout(r, ms));
const opened = [];

if (typeof test.after === 'function') test.after(async () => {
  opened.forEach(p => { try { p.w.__jisuClosed = true; } catch (_) { } quietWindow.stop(p.w); });
  await sleep(150); quietWindow.closeAll(); await sleep(200);
});

function makeVC(errors) {
  const vc = new VirtualConsole();
  const envOnly = m => /Not implemented: (HTMLCanvasElement\.prototype\.getContext|window\.scrollTo|navigation)/.test(m);
  vc.on('jsdomError', e => { const m = String(e.message || e); if (!envOnly(m)) errors.push('jsdom: ' + m.slice(0, 220)); });
  vc.on('error', (...a) => { const m = a.map(String).join(' '); if (!envOnly(m)) errors.push('error: ' + m.slice(0, 220)); });
  return vc;
}

async function loadIndex(seedExtra) {
  const errors = [];
  const fake = makeFakeFirebase();
  const dom = new JSDOM(INDEX, {
    url: 'https://jisu.test/POSCO-M/JISU/index.html',
    runScripts: 'dangerously', pretendToBeVisual: true, virtualConsole: makeVC(errors),
    beforeParse(w) {
      quietWindow.install(w);
      w.firebase = fake.firebase;
      w.indexedDB = fidb.indexedDB;
      ['IDBKeyRange', 'IDBObjectStore', 'IDBIndex', 'IDBCursor', 'IDBCursorWithValue', 'IDBDatabase', 'IDBTransaction', 'IDBRequest', 'IDBOpenDBRequest', 'IDBFactory', 'IDBVersionChangeEvent'].forEach(n => { if (fidb[n]) w[n] = fidb[n]; });
      w.alert = () => { }; w.confirm = () => true;
      w.matchMedia = w.matchMedia || (() => ({ matches: false, addListener() { }, removeListener() { }, addEventListener() { }, removeEventListener() { } }));
      w.ResizeObserver = w.ResizeObserver || class { observe() { } unobserve() { } disconnect() { } };
      w.IntersectionObserver = w.IntersectionObserver || class { observe() { } unobserve() { } disconnect() { } };
      w.scrollTo = () => { };
      w.URL.createObjectURL = () => 'blob:fake-url';
      w.URL.revokeObjectURL = () => { };
      w.fetch = () => Promise.resolve({ ok: true, status: 200, json: () => Promise.resolve({}), text: () => Promise.resolve('') });
      w.XMLHttpRequest = class { open() { } send() { } setRequestHeader() { } addEventListener() { } };
      w.JISU_SCHEDULE_APPLY_TIME = { hour: 23, minute: 59 };
      w.localStorage.setItem('jisu-admin-session-v1', JSON.stringify({ role: 'dev', id: '7777', sid: 'test-dev', device: 'desktop', at: Date.now() }));
      Object.entries(seedExtra || {}).forEach(([k, v]) => w.localStorage.setItem(k, v));
    }
  });
  await sleep(1900);
  const P = { w: dom.window, dom, errors };
  opened.push(P);
  return P;
}

async function loadWarehouse() {
  const errors = [];
  const dom = new JSDOM(WH, {
    url: 'https://jisu.test/POSCO-M/JISU/warehouse-3d.html',
    runScripts: 'dangerously', pretendToBeVisual: true, virtualConsole: makeVC(errors),
    beforeParse(w) {
      quietWindow.install(w);
      w.matchMedia = w.matchMedia || (() => ({ matches: false, addListener() { }, removeListener() { }, addEventListener() { }, removeEventListener() { } }));
      w.ResizeObserver = w.ResizeObserver || class { observe() { } unobserve() { } disconnect() { } };
      w.IntersectionObserver = w.IntersectionObserver || class { observe() { } unobserve() { } disconnect() { } };
      w.scrollTo = () => { };
      w.requestAnimationFrame = fn => setTimeout(() => fn(Date.now()), 0);
      w.fetch = () => Promise.resolve({ ok: true, status: 200, json: () => Promise.resolve({}), text: () => Promise.resolve('') });
      w.XMLHttpRequest = class { open() { } send() { } setRequestHeader() { } addEventListener() { } };
      Object.defineProperty(w.navigator, 'userAgent', { value: 'Mozilla/5.0 (qa) jsdom', configurable: true });
    }
  });
  await sleep(500);
  const P = { w: dom.window, dom, errors };
  opened.push(P);
  return P;
}

const CMD_SEED = [
  { id: 'qa1', target: 'z1', kind: 'cmd', text: '출고 L1 18 TON', by: 'QA', at: '12-18 22:00' },
  { id: 'qa2', target: 'z1', kind: 'cmd', text: '포장 2동 5 LOT', by: 'QA', at: '12-18 22:01' },
  { id: 'qa3', target: 'z1', kind: 'cmd', text: '봉지 정리 20 BAG', by: 'QA', at: '12-18 22:02' },
  { id: 'qa4', target: 'z1', kind: 'cmd', text: '톤백 보관 정리', by: 'QA', at: '12-18 22:03' },
  { id: 'qa5', target: 'z1', kind: 'cmd', text: 'LOT 20261218-AB 야적', by: 'QA', at: '12-18 22:04' }
];

/* ───────── ① 정적 사양 ───────── */
test('① 정적 — 초성 헬퍼(오프라인 19자) · 라이트박스 줌 바인딩/reset · HEIC 지연 폴백 (index·warehouse)', () => {
  /* index: 초성 */
  assert.match(INDEX, /const CHOSEONG_19 = 'ㄱㄲㄴㄷㄸㄹㅁㅂㅃㅅㅆㅇㅈㅉㅊㅋㅌㅍㅎ';/, 'index 초성 19자표가 없다');
  assert.match(INDEX, /it\.search\.includes\(t\) \|\| getChoseong\(it\.search\)\.includes\(t\)/, '기존 includes 를 유지한 OR 초성 비교가 없다');
  assert.match(INDEX, /function frameUrl\(\) \{ return '\.\/warehouse-3d\.html\?v=\d{12}&variant='/, '창고 iframe 캐시 꼬리표 유지');
  /* index: 라이트박스 */
  assert.match(INDEX, /im\.addEventListener\('wheel',e=>\{/, 'index 라이트박스 휠 줌이 없다');
  assert.match(INDEX, /im\.addEventListener\('touchstart',e=>\{/, 'index 라이트박스 핀치 줌이 없다');
  assert.match(INDEX, /im\.addEventListener\('mousedown',e=>\{/, 'index 라이트박스 드래그가 없다');
  assert.match(INDEX, /lbZoomReset\(\);\s*\n\s*const setRot/, 'index 사진 전환(renderLb) 때 reset 이 없다');
  assert.match(INDEX, /if\(img\) img\.classList\.remove\('is-rotated'\);\s*\n\s*lbZoomReset\(\);\s*\n\s*lbItems=null/, 'index 닫기(closeLb) 때 reset 이 없다');
  /* index: HEIC */
  assert.match(INDEX, /function jisuIsHeicFile\(file\)\{/, 'index HEIC 파일 판별이 없다');
  assert.match(INDEX, /cdn\.jsdelivr\.net\/npm\/heic2any@/, 'index heic2any 지연 로드 URL 이 없다');
  assert.match(INDEX, /if\(!mime\.startsWith\('image\/'\) && !heic\)/, '빈 MIME .heic 허용 가드가 없다');
  assert.match(INDEX, /jisuConvertHeicToJpeg\(file\)\.then\(jpg=>run\(jpg,false\)\)\.catch\(rej\)/, '디코드 실패 시 JPEG 변환 후 재시도 경로가 없다');
  /* warehouse: 초성 */
  assert.match(WH, /var CHOSEONG_19 = 'ㄱㄲㄴㄷㄸㄹㅁㅂㅃㅅㅆㅇㅈㅉㅊㅋㅌㅍㅎ';/, 'warehouse 초성 19자표가 없다');
  assert.ok((WH.match(/hay\.indexOf\(q\) >= 0 \|\| getChoseong\(hay\)\.indexOf\(q\) >= 0/g) || []).length >= 2, 'warehouse searchIds·renderList 둘 다 OR 초성 비교가 있어야 한다');
  /* warehouse: 라이트박스 */
  assert.match(WH, /function lbZoomReset\(\)/, 'warehouse lbZoomReset 이 없다');
  assert.match(WH, /function openLightbox\(src\) \{\s*lbZoomReset\(\);/, 'warehouse openLightbox 에서 reset 이 없다');
  assert.match(WH, /function closeLightbox\(\) \{\s*lbZoomReset\(\);/, 'warehouse closeLightbox 에서 reset 이 없다');
  assert.match(WH, /\$\('lbClose'\)\.addEventListener\('click', closeLightbox\);/, 'lbClose 가 closeLightbox 를 쓰지 않는다');
  assert.match(WH, /if \(!\$\('lightbox'\)\.hidden\) \{ closeLightbox\(\); return; \}/, 'Escape 닫기도 reset 경로를 써야 한다');
  /* warehouse: HEIC */
  assert.match(WH, /function isHeicFile\(file\)/, 'warehouse HEIC 판별이 없다');
  assert.match(WH, /function compress\(file, cb, tried\)/, 'warehouse compress 재시도 가드가 없다');
  assert.match(WH, /compress\(jpg, cb, true\)/, 'warehouse HEIC 변환 후 1회 재시도가 없다');
  assert.match(WH, /cdn\.jsdelivr\.net\/npm\/heic2any@/, 'warehouse heic2any 지연 로드 URL 이 없다');
  assert.match(WH, /img\.onerror = failOrConvert;/, 'warehouse img.onerror HEIC 폴백이 없다');
});

/* ───────── ② 초성 검색 — index jsdom ───────── */
test('② 초성 검색(ㅊㄱ·ㅍㅈ·ㅂㅈ·ㅌㅂ) — 매칭 · 일반 LOT 비오매칭 · 기존 포함 검색 유지', async () => {
  const { w, errors } = await loadIndex({ 'jisu-commands-v1': JSON.stringify(CMD_SEED) });
  assert.deepEqual(errors, [], errors.join(' | '));
  assert.equal(typeof w.getChoseong, 'function', 'window.getChoseong 이 노출되지 않았다');
  /* 오프라인 헬퍼 직접 검증 */
  assert.equal(w.getChoseong('출고'), 'ㅊㄱ');
  assert.equal(w.getChoseong('포장'), 'ㅍㅈ');
  assert.equal(w.getChoseong('봉지'), 'ㅂㅈ');
  assert.equal(w.getChoseong('톤백'), 'ㅌㅂ');
  assert.equal(w.getChoseong('Abc123'), 'abc123');

  const doc = w.document;
  const input = doc.getElementById('hdrSearchInput');
  const panel = doc.getElementById('hdrSearchPanel');
  assert.ok(input && panel, '상단 검색창이 없다');
  const search = async q => {
    input.value = q;
    input.dispatchEvent(new w.Event('input', { bubbles: true }));
    await sleep(120);
    return [...panel.querySelectorAll('.hdr-sr-item')].map(el => el.textContent || '');
  };

  const r1 = await search('ㅊㄱ');
  assert.ok(r1.length > 0, 'ㅊㄱ 결과가 없다');
  assert.ok(r1.some(t => /출고 L1 18 TON/.test(t)), 'ㅊㄱ → 출고 매칭 실패: ' + JSON.stringify(r1));
  assert.ok(!r1.some(t => /포장 2동|봉지 정리|톤백 보관|20261218-AB/.test(t)), 'ㅊㄱ 이 다른 항목에도 걸렸다: ' + JSON.stringify(r1));

  const r2 = await search('ㅍㅈ');
  assert.ok(r2.some(t => /포장 2동 5 LOT/.test(t)), 'ㅍㅈ → 포장 매칭 실패: ' + JSON.stringify(r2));
  assert.ok(!r2.some(t => /출고 L1|톤백 보관/.test(t)), 'ㅍㅈ 오매칭: ' + JSON.stringify(r2));

  const r3 = await search('ㅂㅈ');
  assert.ok(r3.some(t => /봉지 정리 20 BAG/.test(t)), 'ㅂㅈ → 봉지 매칭 실패: ' + JSON.stringify(r3));
  assert.ok(!r3.some(t => /출고 L1|톤백 보관/.test(t)), 'ㅂㅈ 오매칭: ' + JSON.stringify(r3));

  const r4 = await search('ㅌㅂ');
  assert.ok(r4.some(t => /톤백 보관 정리/.test(t)), 'ㅌㅂ → 톤백 매칭 실패: ' + JSON.stringify(r4));
  assert.ok(!r4.some(t => /출고 L1|포장 2동/.test(t)), 'ㅌㅂ 오매칭: ' + JSON.stringify(r4));

  /* 일반 LOT 번호 검색 — 그대로 찾는다 / 초성 검색이 LOT 에 걸리지 않는다 */
  const r5 = await search('20261218-ab');
  assert.equal(r5.length, 1, 'LOT 번호 검색 결과 수: ' + r5.length);
  assert.match(r5[0], /LOT 20261218-AB 야적/);
  const r6 = await search('ㅊㄱ');
  assert.ok(!r6.some(t => /20261218-AB/.test(t)), '초성 ㅊㄱ 이 일반 LOT 문자열에 걸렸다');

  /* 기존 문자열 포함 검색 회귀 없음 */
  const r7 = await search('출고');
  assert.ok(r7.some(t => /출고 L1 18 TON/.test(t)), '기존 포함 검색이 깨졌다');
  const r8 = await search('ㄴㄷㄹ');
  assert.equal(panel.querySelectorAll('.hdr-sr-item').length, 0, '없는 초성에 결과가 나왔다');
  assert.ok(panel.querySelector('.hdr-sr-empty'), '빈 결과 안내가 없다');

  /* 다중 토큰 — 초성 + 일반어 AND */
  const r9 = await search('ㅌㅂ 정리');
  assert.ok(r9.some(t => /톤백 보관 정리/.test(t)), '초성+일반어 AND 검색 실패: ' + JSON.stringify(r9));
});

/* ───────── ③ 라이트박스 확대/reset — index jsdom ───────── */
test('③ index 라이트박스 — 닫힌 상태 격리 · 휠/드래그 확대 · 사진 전환/닫기 reset', async () => {
  const { w, errors } = await loadIndex();
  assert.deepEqual(errors, [], errors.join(' | '));
  const doc = w.document;
  const lb = doc.getElementById('obLightbox');
  const img = doc.getElementById('obLbImg');
  assert.ok(lb && img, '출고 라이트박스 DOM 이 없다');

  const wheel = dy => img.dispatchEvent(new w.WheelEvent('wheel', { deltaY: dy, clientX: 0, clientY: 0, bubbles: true, cancelable: true }));

  /* 닫힌 상태 — 휠을 보내도 배율이 바뀌지 않는다(격리) */
  wheel(-100);
  assert.equal(w.jisuLbZoomState().scale, 1, '닫힌 라이트박스에서 확대가 걸렸다');

  const dataUrl = 'data:image/jpeg;base64,AAAA';
  const ok = w.jisuOpenGallery([
    { id: 'p1', at: '12-18 22:00', name: 'a.jpg', data: dataUrl },
    { id: 'p2', at: '12-18 22:01', name: 'b.jpg', data: dataUrl }
  ], 0, null);
  assert.equal(ok, true, 'jisuOpenGallery 실패');
  assert.ok(lb.classList.contains('is-open'), '라이트박스가 열리지 않았다');

  /* 휠 줌 인 */
  wheel(-100);
  const z1 = w.jisuLbZoomState();
  assert.ok(z1.scale > 1.1 && z1.scale <= 5, '휠 줌 인 실패: ' + JSON.stringify(z1));
  assert.match(img.style.transform, /scale\(/, 'transform 에 scale 이 없다');
  /* 드래그 이동 */
  img.dispatchEvent(new w.MouseEvent('mousedown', { clientX: 100, clientY: 100, bubbles: true, cancelable: true }));
  w.dispatchEvent(new w.MouseEvent('mousemove', { clientX: 140, clientY: 125, bubbles: true }));
  w.dispatchEvent(new w.MouseEvent('mouseup', { bubbles: true }));
  const z2 = w.jisuLbZoomState();
  assert.ok(Math.abs((z2.x - z1.x) - 40) < 1.5 && Math.abs((z2.y - z1.y) - 25) < 1.5, '드래그 이동이 반영되지 않았다: ' + JSON.stringify([z1, z2]));

  /* 휠 줌 아웃 → 1배 복귀 */
  wheel(100);
  const z3 = w.jisuLbZoomState();
  assert.equal(z3.scale, 1, '휠 줌 아웃 후 1배 복귀 실패: ' + JSON.stringify(z3));
  assert.equal(img.style.transform, '', '1배 복귀 시 transform 이 남아 있다');

  /* 확대 상태에서 다음 사진으로 전환 → reset */
  wheel(-100);
  assert.ok(w.jisuLbZoomState().scale > 1);
  doc.getElementById('obLbNext').click();
  assert.equal(w.jisuLbZoomState().scale, 1, '사진 전환(reset) 실패');
  assert.equal(img.style.transform, '', '사진 전환 후 transform 이 남아 있다');

  /* 확대 상태에서 닫기 → reset + 닫힘 */
  wheel(-100);
  assert.ok(w.jisuLbZoomState().scale > 1);
  doc.getElementById('obLbClose').click();
  await sleep(80);
  assert.equal(lb.classList.contains('is-open'), false, '닫기 실패');
  assert.equal(w.jisuLbZoomState().scale, 1, '닫기(reset) 실패');
  assert.equal(img.style.transform, '', '닫기 후 transform 이 남아 있다');

  /* 다시 열면 1배로 시작 */
  w.jisuOpenGallery([{ id: 'p1', at: '', name: 'a.jpg', data: dataUrl }], 0, null);
  assert.equal(w.jisuLbZoomState().scale, 1, '다시 열었을 때 배율이 남아 있다');
  doc.getElementById('obLbClose').click();
  await sleep(60);
  assert.deepEqual(errors, [], errors.join(' | '));
});

/* ───────── ④ HEIC 폴백 — index jsdom ───────── */
test('④ index HEIC — 빈 MIME .heic 허용 · 일반 JPEG 무영향 · heic2any 변환/실패 폴백', async () => {
  const { w, errors } = await loadIndex();
  assert.deepEqual(errors, [], errors.join(' | '));

  assert.equal(w.jisuIsHeicFile(new w.File(['x'], 'IMG_0001.HEIC', { type: '' })), true, '빈 MIME .HEIC 판별 실패');
  assert.equal(w.jisuIsHeicFile(new w.File(['x'], 'photo.heif', { type: '' })), true, '.heif 판별 실패');
  assert.equal(w.jisuIsHeicFile(new w.File(['x'], 'a.heic', { type: 'image/heic' })), true, 'image/heic 판별 실패');
  assert.equal(w.jisuIsHeicFile(new w.File(['x'], 'a.jpg', { type: 'image/jpeg' })), false, '일반 JPEG 을 HEIC 으로 판별했다');
  assert.equal(w.jisuIsHeicFile(new w.File(['x'], 'note.txt', { type: 'text/plain' })), false);

  /* 일반 이미지가 아닌 텍스트는 기존처럼 즉시 거절 */
  await assert.rejects(w.jisuResizeImageFile(new w.File(['hello'], 'note.txt', { type: 'text/plain' }), 1400, 0.84), /not image/, '텍스트 파일이 거절되지 않았다');

  /* .heic(빈 MIME)은 타입 게이트에서 거절되지 않는다 — 리더로 넘어가 대기(jsdom 은 이미지 디코드 안 함) */
  let state = 'pending';
  w.jisuResizeImageFile(new w.File([new Uint8Array([0, 1, 2])], 'IMG_0002.HEIC', { type: '' }), 1400, 0.84)
    .then(() => { state = 'resolved'; }, e => { state = 'rejected:' + e.message; });
  await sleep(150);
  assert.notEqual(state, 'rejected:not image', '빈 MIME .heic 이 not image 로 거절됐다');
  assert.ok(state === 'pending' || state === 'resolved', 'heic 이 타입 게이트에서 걸렸다: ' + state);

  /* 일반 JPEG 경로 — 게이트 통과 · heic2any 호출 0 */
  const calls = [];
  w.heic2any = opts => { calls.push(opts); return Promise.resolve(new w.Blob(['jpegbytes'], { type: 'image/jpeg' })); };
  let jpState = 'pending';
  w.jisuResizeImageFile(new w.File([new Uint8Array([0xff, 0xd8, 0xff])], 'photo.jpg', { type: 'image/jpeg' }), 1400, 0.84)
    .then(() => { jpState = 'resolved'; }, e => { jpState = 'rejected:' + e.message; });
  await sleep(150);
  assert.notEqual(jpState, 'rejected:not image', '일반 JPEG 이 거절됐다');
  assert.equal(calls.length, 0, '일반 JPEG 에서 heic2any 가 호출됐다');

  /* heic2any 변환 — JPEG Blob 반환 · toType image/jpeg */
  const heicFile = new w.File([new Uint8Array([1, 2, 3])], 'IMG_0003.HEIC', { type: '' });
  const jpg = await w.jisuConvertHeicToJpeg(heicFile);
  assert.equal(calls.length, 1, 'heic2any 가 호출되지 않았다');
  assert.equal(calls[0].blob, heicFile, 'heic2any 에 원본 파일이 그대로 전달되지 않았다');
  assert.equal(calls[0].toType, 'image/jpeg');
  assert.equal(jpg && jpg.type, 'image/jpeg', '변환 결과가 JPEG Blob 이 아니다');
  assert.ok(jpg.size > 0, '변환 결과 Blob 이 비어 있다');

  /* 변환 라이브러리 로드 실패 시 안전하게 reject (기존 '사진을 불러오지 못했습니다' 안내 경로) */
  delete w.heic2any;
  const origAppend = w.document.head.appendChild.bind(w.document.head);
  let injected = null;
  w.document.head.appendChild = el => { injected = el; setTimeout(() => { if (el && typeof el.onerror === 'function') el.onerror(new w.Event('error')); }, 0); return el; };
  await assert.rejects(w.jisuConvertHeicToJpeg(new w.File(['x'], 'IMG_0004.heic', { type: '' })), /heic2any/, '라이브러리 로드 실패가 안전하게 거절되지 않았다');
  assert.ok(injected && /heic2any@/.test(injected.src), 'heic2any 스크립트가 지연 주입되지 않았다');
  w.document.head.appendChild = origAppend;
  assert.deepEqual(errors, [], errors.join(' | '));
});

/* ───────── ⑤ 창고 초성 검색 · 라이트박스 — warehouse-3d jsdom ───────── */
test('⑤ warehouse — 초성 ㅌㅂ/ㅍㅈ 검색 · 라이트박스 확대/reset(닫기 버튼·Escape)', async () => {
  const { w, errors } = await loadWarehouse();
  assert.deepEqual(errors, [], errors.join(' | '));
  assert.ok(w.__wh3d && w.__wh3d.ready, '창고 화면 초기화 실패');
  assert.equal(typeof w.getChoseong, 'function', 'warehouse getChoseong 미노출');
  assert.equal(w.getChoseong('톤백'), 'ㅌㅂ');

  const doc = w.document;
  const inp = doc.getElementById('search');
  const list = doc.getElementById('listBody');
  const search = q => { inp.value = q; inp.dispatchEvent(new w.Event('input', { bubbles: true })); };

  /* ㅌㅂ → 톤백 칸만 목록·하이라이트 */
  search('ㅌㅂ');
  const names = [...list.querySelectorAll('.li .nm')].map(el => el.textContent || '');
  assert.ok(names.length > 0, 'ㅌㅂ 창고 결과 없음');
  assert.ok(names.every(n => /톤백/.test(n)), 'ㅌㅂ 이 톤백 외 항목에 걸렸다: ' + JSON.stringify(names.slice(0, 8)));
  assert.ok(doc.querySelectorAll('.is-find').length > 0, '지도·정면도 하이라이트가 없다');

  /* ㅍㅈ → '포장'이 들어간 품목/메모(흰 포장 톤백·비닐 포장 자재·노란 스트랩 코일의 메모 '노란 비닐 포장') */
  search('ㅍㅈ');
  const names2 = [...list.querySelectorAll('.li .nm')].map(el => el.textContent || '');
  assert.ok(names2.some(n => /흰 포장 톤백/.test(n)) && names2.some(n => /비닐 포장 자재/.test(n)), 'ㅍㅈ → 포장 매칭 실패: ' + JSON.stringify(names2));
  assert.ok(!names2.some(n => /화이트 톤백|갈색 박스|목재 상자/.test(n)), 'ㅍㅈ 오매칭: ' + JSON.stringify(names2));

  /* 기존 문자열 검색 유지 */
  search('화이트 톤백');
  const names3 = [...list.querySelectorAll('.li .nm')].map(el => el.textContent || '');
  assert.ok(names3.length > 0 && names3.every(n => /화이트 톤백/.test(n)), '기존 문자열 검색이 깨졌다');
  search('');

  /* 라이트박스 — 사진 등록된 칸 선택 → 사진 클릭으로 열기 */
  const dataUrl = 'data:image/jpeg;base64,AAAA';
  const bay = w.__wh3d.data().bays.find(b => b.id === 'A-1-1');
  bay.photos = [dataUrl];
  w.__wh3d.select('A-1-1');
  await sleep(60);
  const phImg = doc.querySelector('#photoRow .ph img');
  assert.ok(phImg, '사진 썸네일이 렌더되지 않았다');
  phImg.click();
  const lb = doc.getElementById('lightbox');
  const lbImg = doc.getElementById('lbImg');
  assert.equal(lb.hidden, false, '창고 라이트박스가 열리지 않았다');

  const wheel = dy => lbImg.dispatchEvent(new w.WheelEvent('wheel', { deltaY: dy, bubbles: true, cancelable: true }));
  wheel(-100);
  assert.ok(w.jisuLbZoomState().scale > 1.1, '창고 라이트박스 휠 줌 실패: ' + JSON.stringify(w.jisuLbZoomState()));
  assert.match(lbImg.style.transform, /scale\(/);

  /* 닫기 버튼 → 닫힘 + reset */
  doc.getElementById('lbClose').click();
  assert.equal(lb.hidden, true, '창고 라이트박스 닫기 실패');
  assert.equal(w.jisuLbZoomState().scale, 1, '창고 닫기 reset 실패');
  assert.equal(lbImg.style.transform, '');

  /* 다시 열고 확대 → Escape → 닫힘 + reset */
  phImg.click();
  wheel(-100);
  assert.ok(w.jisuLbZoomState().scale > 1);
  w.dispatchEvent(new w.KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));
  assert.equal(lb.hidden, true, '창고 Escape 닫기 실패');
  assert.equal(w.jisuLbZoomState().scale, 1, '창고 Escape reset 실패');
  assert.equal(lbImg.style.transform, '');

  /* 닫힌 상태 격리 — 휠 무시 */
  wheel(-100);
  assert.equal(w.jisuLbZoomState().scale, 1, '닫힌 창고 라이트박스에서 확대가 걸렸다');
  assert.deepEqual(errors, [], errors.join(' | '));
});
