// 실행: NODE_PATH=/workspace/repos/POSCO-M/node_modules node --test tests/zone-hero-sync-tbm-night-tabs-20261223.test.js
// 2026-12-23 POSCO-M — 수뽕 님 요청 4종 (실서비스)
//  ① 구역 히어로 사진(폴라로이드) Firebase RTDB 실시간 동기화
//     · jisu/state/zone_hero_photos/{zone} = { src, by, kind, updatedAt, sig }
//     · 폰에서 바꾼 사진이 데스크탑(편집 차단)에서도 같은 사진으로 표시 · 로컬 캐시 + DOM 갱신
//     · onAuthStateChanged / jisu-auth-changed 재구독(idempotent) · 실패 토스트 · 120KB 초과 품질 하향
//  ② TBM 일지 모달 배경 = 야간 구역 카드 상단 어두운 유화(inbound-hdr-brush-night.webp) · 종이/서명 가독성 유지 · A4 인쇄 흰 종이
//  ③ TBM 저장 버튼(상단 #tbmSaveBtn · 하단 #tbmOrderSaveBtn) 주간·야간 모두 형광 라임-옐로우 #DEFF3B / hover #ecff7a
//  ④ 일일 엑셀 18시트 탭 색(tabColor) = 대시보드 달력 상단 배지 색 1:1 (openpyxl·zipfile 실측)
//  ⑤ 야간 찢긴 종이 아래 검정 덩어리 제거 — 웨이브 본문 낮은 알파 투명 + 헤더 마스크 + 카드 글래스(지도 비침)
// jsdom + 가짜 Firebase. 운영 DB·네트워크·푸시로 나가지 않는다.
const fs = require('fs');
const os = require('os');
const path = require('path');
const vm = require('vm');
const assert = require('assert/strict');
const { execFileSync } = require('child_process');
const { test } = require('node:test');
const { JSDOM, VirtualConsole, ResourceLoader } = require('jsdom');
require('./integration/late-noise');
const { makeFakeFirebase } = require('./integration/fakefb');

const ROOT = path.join(__dirname, '..');
const INDEX = fs.readFileSync(path.join(ROOT, 'JISU', 'index.html'), 'utf8');
const sleep = ms => new Promise(r => setTimeout(r, ms));

const ADMIN_SESSION = { role: 'dev', id: '7777', sid: 'qa_hero_sync_1', device: 'desktop', at: 1 };
const PHOTO_A = 'data:image/webp;base64,UklGRh4AAABXRUJQVlA4TBEAAAAvAAAAAAfQ//8BiOh/TESTAAA=';
const PHOTO_B = 'data:image/webp;base64,UklGRh4AAABXRUJQVlA4TBEAAAAvAAAAAAfQ//8BiOh/TESTBBB=';

const opened = [];
if (typeof test.after === 'function') test.after(async () => {
  opened.forEach(w => { try { w.__jisuClosed = true; } catch (_) { } });
  opened.forEach(w => { try { (w.__jisuTimers || new Set()).forEach(id => { try { w.clearTimeout(id); w.clearInterval(id); } catch (_) { } }); } catch (_) { } });
  await sleep(200);
  opened.forEach(w => { try { w.close(); } catch (_) { } });
});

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

async function load(opt) {
  opt = opt || {};
  const errors = [];
  const vc = new VirtualConsole();
  const envOnly = m => /Not implemented: HTMLCanvasElement\.prototype\.getContext/.test(m) || /Not implemented: navigation/.test(m) || /Not implemented: window\.print/.test(m);
  vc.on('jsdomError', e => { const m = String(e.message || e); if (!envOnly(m)) errors.push('jsdom: ' + m.slice(0, 200)); });
  vc.on('error', (...a) => { const m = a.map(String).join(' '); if (!envOnly(m)) errors.push('error: ' + m.slice(0, 200)); });
  const fidb = require('fake-indexeddb');
  const fake = opt.fake || makeFakeFirebase();
  const dom = new JSDOM(INDEX, {
    url: opt.url || 'https://jisu.test/POSCO-M/JISU/index.html',
    runScripts: 'dangerously', pretendToBeVisual: true, virtualConsole: vc, resources: new LocalLoader(),
    beforeParse(w) {
      try { Object.defineProperty(w, 'innerWidth', { value: opt.width || 1440, configurable: true, writable: true }); } catch (_) { }
      if (opt.firebase) w.firebase = opt.firebase; else if (!opt.noFirebase) w.firebase = fake.firebase;
      if (opt.canvasStub) {
        const proto = w.HTMLCanvasElement.prototype;
        proto.getContext = function () { return { clearRect() { }, drawImage() { } }; };
        proto.toDataURL = function (type, q) { return opt.canvasStub(type, q); };
      }
      w.indexedDB = fidb.indexedDB;
      ['IDBKeyRange', 'IDBObjectStore', 'IDBIndex', 'IDBCursor', 'IDBCursorWithValue', 'IDBDatabase', 'IDBTransaction', 'IDBRequest', 'IDBOpenDBRequest', 'IDBFactory', 'IDBVersionChangeEvent'].forEach(n => { if (fidb[n]) w[n] = fidb[n]; });
      w.alert = () => { }; w.confirm = () => true;
      w.matchMedia = q => mm(w, q);
      w.ResizeObserver = w.ResizeObserver || class { observe() { } unobserve() { } disconnect() { } };
      w.IntersectionObserver = w.IntersectionObserver || class { observe() { } unobserve() { } disconnect() { } };
      w.scrollTo = () => { };
      w.print = () => { };
      w.fetch = () => Promise.resolve({ ok: true, status: 200, json: () => Promise.resolve({}), text: () => Promise.resolve('') });
      try {
        w.localStorage.setItem('jisu-auto-excel-shift', '2026-12-23-am');
        w.localStorage.setItem('jisu-pwa-install-dismiss-v1', '2026-12-23');
        if (opt.admin) w.localStorage.setItem('jisu-admin-session-v1', JSON.stringify(opt.admin === true ? ADMIN_SESSION : opt.admin));
        if (opt.worker) w.localStorage.setItem('jisu-worker-session-v1', JSON.stringify(opt.worker));
        if (opt.users) w.localStorage.setItem('jisu-auth-users-v1', JSON.stringify(opt.users));
        if (opt.themePref) w.localStorage.setItem('jisu-inbound-theme-pref', opt.themePref);
        const st = opt.storage || {};
        Object.keys(st).forEach(k => w.localStorage.setItem(k, typeof st[k] === 'string' ? st[k] : JSON.stringify(st[k])));
      } catch (_) { }
      w.__jisuClosed = false; w.__jisuTimers = new Set();
      const _st = w.setTimeout.bind(w), _si = w.setInterval.bind(w);
      w.setTimeout = (fn, ms, ...a) => { const id = _st(() => { w.__jisuTimers.delete(id); if (!w.__jisuClosed) fn(...a); }, ms); w.__jisuTimers.add(id); return id; };
      w.setInterval = (fn, ms, ...a) => { const id = _si(() => { if (!w.__jisuClosed) fn(...a); }, ms); w.__jisuTimers.add(id); return id; };
    }
  });
  opened.push(dom.window);
  await sleep(opt.wait || 800);
  return { w: dom.window, d: dom.window.document, errors, fake };
}

function heroSrc(d, zone) {
  const root = d.getElementById('hotspot-' + zone);
  return { src: root.querySelector('.inb-hero-cat').getAttribute('src'), mode: root.getAttribute('data-hero-source') };
}
function pickHeroPhoto(w, zone, toDataURL) {
  /* 갤러리 선택 시뮬레이션 — FileReader/Image/canvas 스텁 */
  const OrigFR = w.FileReader, OrigImg = w.Image;
  w.FileReader = class { readAsDataURL() { this.result = 'data:image/jpeg;base64,FAKEFILE'; if (this.onload) this.onload(); } };
  w.Image = class { set src(v) { this.naturalWidth = 10; this.naturalHeight = 10; if (this.onload) this.onload(); } };
  const proto = w.HTMLCanvasElement.prototype;
  const origGet = proto.getContext, origTo = proto.toDataURL;
  proto.getContext = function () { return { clearRect() { }, drawImage() { } }; };
  if (toDataURL !== null) proto.toDataURL = toDataURL || function () { return PHOTO_A; };
  const input = w.document.getElementById(zone === 'inbound' ? 'inbHeroFileInput' : 'inbHeroFileInput-' + zone);
  Object.defineProperty(input, 'files', { value: [{ type: 'image/jpeg', name: 'pick.jpg' }], configurable: true });
  input.dispatchEvent(new w.Event('change'));
  return () => { w.FileReader = OrigFR; w.Image = OrigImg; proto.getContext = origGet; proto.toDataURL = origTo; };
}

/* ── ① 정적 사양 ─────────────────────────────────────────────────────────── */
test('① 정적 — 히어로 RTDB 경로·형식·재구독/토스트/품질 · TBM 야간 유화 배경 · 저장 형광색 · 엑셀 탭 색 매핑', () => {
  const i = INDEX.indexOf('<script id="inbound-hero-gallery-js">');
  const heroJs = INDEX.slice(i, INDEX.indexOf('</script>', i));
  assert.ok(heroJs.includes("var HERO_REMOTE_PATH = '/state/zone_hero_photos';"), '히어로 원격 경로 상수가 없다');
  assert.ok(heroJs.includes("db.ref(ROOT + HERO_REMOTE_PATH + '/' + zone).set(payload)"), 'RTDB set 경로가 jisu/state/zone_hero_photos/{zone} 이 아니다');
  assert.ok(heroJs.includes("db.ref(ROOT + HERO_REMOTE_PATH)"), 'RTDB 실시간 구독(.on value) 경로가 없다');
  assert.ok(heroJs.includes("var payload = { src: rec.src, by: rec.by, kind: rec.kind || 'manual', updatedAt: rec.updatedAt };"), '원격 payload 형식이 { src, by, kind, updatedAt } 가 아니다');
  assert.ok(heroJs.includes("ref.on('value', cb, errCb)"), 'on(value) 구독이 없다');
  assert.ok(heroJs.includes("heroRemote.ref.off('value', heroRemote.cb)"), 'idempotent off 후 on 재구독이 없다');
  assert.ok(heroJs.includes("document.addEventListener('jisu-auth-changed'") && heroJs.includes('ensureHeroRemote(false)'), 'jisu-auth-changed 재구독이 없다');
  assert.ok(heroJs.includes('onAuthStateChanged') && heroJs.includes('ensureHeroRemote(changedUser)'), 'onAuthStateChanged 재구독이 없다');
  assert.ok(heroJs.includes('DB 동기화에 실패했습니다'), '저장 실패 토스트 문구가 없다');
  assert.ok(heroJs.includes('DB에 연결되지 않아 다른 기기로 전송되지 않았습니다'), 'DB 미연결 토스트 문구가 없다');
  assert.ok(heroJs.includes('HERO_MAX_PHOTO_CHARS') && heroJs.includes('var qs = [0.86, 0.74, 0.64, 0.56, 0.48]'), '120KB 초과 품질 하향 로직이 없다');
  assert.ok(heroJs.includes('function applyRemoteHeroPhotos(v)') && heroJs.includes('syncAllZoneHeroPhotos();'), '원격 수신 후 DOM 동기화가 없다');
  assert.doesNotThrow(() => new vm.Script(heroJs.slice(heroJs.indexOf('(function ()'), heroJs.lastIndexOf('})();') + 5)), '히어로 스크립트 문법 오류');

  /* TBM 야간 유화 배경 · 서명/종이 가독성 · 인쇄 흰 종이 */
  const tbmStart = INDEX.indexOf('<style id="jisu-tbm-css">');
  const tbmCss = INDEX.slice(INDEX.indexOf('>', tbmStart) + 1, INDEX.indexOf('</style>', tbmStart));
  assert.ok(tbmCss.includes(".tbm-shell{") && /\.tbm-shell\{[^}]*url\('\.\/assets\/inbound-hdr-brush-night\.webp\?v=20261220'\)/.test(tbmCss), 'TBM 쉘 배경에 야간 유화 붓터치가 없다');
  assert.ok(/\.tbm-paper\{[^}]*url\('\.\/assets\/inbound-hdr-brush-night\.webp\?v=20261220'\)/.test(tbmCss), 'TBM 종이 프레임에 야간 유화 붓터치가 없다');
  assert.ok(/\.tbm-paper\{[^}]*background-image:linear-gradient\(180deg,#fdfdfb 0%,#f7f4ec 100%\)/.test(tbmCss), 'TBM 종이 본문이 밝은 아이보리 톤이 아니다(검은 서명 가독성)');
  assert.ok(tbmCss.includes('body.tbm-printing #tbmModal .tbm-paper{width:210mm !important;min-height:297mm !important;height:297mm;transform:none !important;box-shadow:none !important;border:0 !important;'), 'A4 인쇄에서 종이 테두리 제거·흰 종이 복원이 없다');
  assert.ok(tbmCss.includes('background:#fff !important;background-image:none !important;color:#111827 !important;'), 'A4 인쇄 흰 배경·검은 글자 복원이 없다');
  /* PHOTO/갤러리 크림 버튼 유지 */
  assert.ok(tbmCss.includes(".tbm-photo-btn{width:54px;height:54px;") && tbmCss.includes("inbound-hdr-brush-day.webp?v=20261220"), 'PHOTO 버튼 크림·유화 톤 유지가 깨졌다');

  /* 저장 버튼 형광색 (주간·야간 · 상단/하단) */
  assert.ok(tbmCss.includes('.tbm-tb-btn.primary{background:#DEFF3B;border-color:#DEFF3B;color:#0f172a;'), '상단 저장 버튼 주간 형광색이 없다');
  assert.ok(tbmCss.includes('.tbm-tb-btn.primary:hover{background:#ecff7a;}'), '상단 저장 hover 형광색이 없다');
  assert.ok(tbmCss.includes('.tbm-modal[data-shift="night"] .tbm-tb-btn.primary{background:#DEFF3B;border-color:#DEFF3B;color:#0f172a;}'), '야간 상단 저장 형광색이 없다');
  assert.ok(tbmCss.includes('.tbm-modal[data-shift="night"] .tbm-tb-btn.primary:hover{background:#ecff7a;}'), '야간 상단 저장 hover 형광색이 없다');
  assert.ok(tbmCss.includes('.tbm-modal[data-shift="night"] .tbm-bar-save{background:#DEFF3B;color:#0f172a;}'), '야간 하단 저장 형광색이 없다');
  assert.ok(tbmCss.includes('.tbm-modal[data-shift="night"] .tbm-bar-save:hover{background:#ecff7a;}'), '야간 하단 저장 hover 형광색이 없다');
  const saveBlocks = (tbmCss.match(/\.tbm-(?:tb-btn\.primary|bar-save)[^{}]*\{[^{}]*\}/g) || []).join('\n');
  assert.equal(/#a5b4fc|#c7d2fe/.test(saveBlocks), false, '저장 버튼에 야간 연보라(#a5b4fc/#c7d2fe) 덮어쓰기가 남아 있다');

  /* 야간 찢긴 종이 아래 투명화 (②-2) */
  assert.ok(INDEX.includes('--ib-wave-c1: rgba(7, 9, 13, 0.20);') && INDEX.includes('--ib-wave-c2: rgba(6, 7, 10, 0.04);'), '야간 웨이브 낮은 알파 토큰이 없다');
  assert.ok(INDEX.includes('.inb-hdr-brush-wrap {\n  -webkit-mask-image: linear-gradient(#000, #000), url("data:image/svg+xml,'), '야간 헤더 붓터치 찢김 마스크가 없다');
  assert.ok(INDEX.includes('rgba(10, 12, 17, 0.56) 46%, rgba(6, 7, 10, 0.76) 100%'), '야간 카드 반투명 글래스 배경이 없다');

  /* 엑셀 탭 색 = 달력 상단 배지(--zc) 1:1 */
  const legend = {};
  for (const m of INDEX.matchAll(/\.c-(outbound|inbound|pack|prod|env|pitch|memo|notice|urgent|rec)\{--zc:(#[0-9A-Fa-f]{6});/g)) legend[m[1]] = m[2].toUpperCase();
  assert.equal(legend.outbound, '#FF8A00'); assert.equal(legend.inbound, '#0686EF'); assert.equal(legend.pack, '#CBD5E1');
  assert.equal(legend.prod, '#EC4899'); assert.equal(legend.env, '#059669'); assert.equal(legend.pitch, '#9A5219');
  assert.equal(legend.memo, '#7C3AED'); assert.equal(legend.notice, '#FBF6D3');
  const m = INDEX.match(/var SHEET_TAB_COLORS = \{([\s\S]*?)\};/);
  assert.ok(m, 'SHEET_TAB_COLORS 매핑이 없다');
  const map = {};
  for (const mm2 of m[1].matchAll(/'([^']+)':\s*'FF([0-9A-Fa-f]{6})'/g)) map[mm2[1]] = '#' + mm2[2].toUpperCase();
  assert.equal(map['출고'], legend.outbound); assert.equal(map['입고'], legend.inbound); assert.equal(map['피치'], legend.pitch);
  assert.equal(map['포장(2동)'], legend.pack); assert.equal(map['포장(3동)'], legend.pack); assert.equal(map['환경'], legend.env);
  ['생산A', '생산B', '생산C', '생산D', '생산E', '생산F', '생산G', '생산H'].forEach(s => assert.equal(map[s], legend.prod, s + ' 탭 색이 생산 배지 색과 다르다'));
  assert.equal(map['공지·예정'], legend.notice); assert.equal(map['특이사항'], legend.memo);
  assert.equal(map['TBM'], '#DEFF3B'); assert.ok(map['일일 요약'] && map['일일 요약'] !== '#FFFFFF');
  assert.ok(INDEX.includes("'4조_교대_KPI': 'FF334155'") && INDEX.includes("'TBM': 'FFDEFF3B'"), '신규 시트 탭 색 정의가 없다');
});

/* ── ② 히어로 사진 RTDB 실시간 동기화 (폰 → 데스크탑) ─────────────────────── */
test('② 히어로 사진 동기화 — 폰(412) 갤러리 선택 → RTDB set → 데스크탑(1440, 편집 차단) 동일 표시 · 실시간 원격 갱신', async () => {
  const fake = makeFakeFirebase();
  const phone = await load({ admin: true, width: 412, fake, wait: 900 });
  const w = phone.w, d = phone.d;
  assert.equal(w.canEditZoneHero('inbound'), true, '모바일 관리자 편집 권한이 없다');
  /* 초기 구독 확인 */
  assert.ok(fake.state.listeners.some(l => l.path === 'jisu/state/zone_hero_photos'), 'RTDB jisu/state/zone_hero_photos 구독이 없다');

  const restore = pickHeroPhoto(w, 'inbound');
  await sleep(120);
  restore();
  const srv = fake.getServer('jisu/state/zone_hero_photos/inbound');
  assert.ok(srv && typeof srv === 'object', 'RTDB 에 히어로 사진이 저장되지 않았다');
  assert.equal(srv.src, PHOTO_A);
  assert.equal(srv.by, 'admin:7777');
  assert.equal(srv.kind, 'manual');
  assert.ok(srv.updatedAt > 0);
  assert.ok(fake.state.log.some(x => x.op === 'set' && x.path === 'jisu/state/zone_hero_photos/inbound'), 'set 경로가 jisu/state/zone_hero_photos/inbound 가 아니다');
  assert.equal(heroSrc(d, 'inbound').src, PHOTO_A, '폰 화면에 선택한 사진이 없다');
  await sleep(80);
  const toastEl = d.getElementById('jisuHeroToast');
  assert.ok(toastEl && toastEl.textContent.includes('동기화'), '저장 성공 토스트가 없다: ' + (toastEl && toastEl.textContent));

  /* 데스크탑(1440) — 편집은 막혀 있지만 원격 사진은 그대로 표시 */
  const desktop = await load({ admin: true, width: 1440, fake, wait: 1000 });
  const w2 = desktop.w, d2 = desktop.d;
  assert.equal(w2.canEditZoneHero('inbound'), false, '데스크탑 히어로 편집이 열려 있다');
  assert.equal(heroSrc(d2, 'inbound').src, PHOTO_A, '데스크탑에 폰에서 바꾼 사진이 동기화되지 않았다');
  const cached = JSON.parse(w2.localStorage.getItem('jisu-zone-hero-photo-remote-v1') || '{}');
  assert.equal(cached.inbound.src, PHOTO_A, '데스크탑 로컬 캐시에 원격 사진이 없다');
  assert.equal(w2.localStorage.getItem('jisu-zone-hero-photo-v1:inbound:admin:7777'), PHOTO_A, '데스크탑 즉시 표시용 로컬 캐시 키가 갱신되지 않았다');

  /* 다른 기기에서 원격 사진이 바뀌면 두 기기 모두 실시간 반영 */
  await fake.firebase.database().ref('jisu/state/zone_hero_photos/inbound').set({ src: PHOTO_B, by: 'w_in1', kind: 'manual', updatedAt: Date.now() + 5000, sig: '' });
  await sleep(400);
  assert.equal(heroSrc(d, 'inbound').src, PHOTO_B, '폰에 원격 변경이 실시간 반영되지 않았다');
  assert.equal(heroSrc(d2, 'inbound').src, PHOTO_B, '데스크탑에 원격 변경이 실시간 반영되지 않았다');

  /* auth-changed 재구독은 중복 리스너 없이 안전 */
  const before = fake.state.listeners.length;
  d2.dispatchEvent(new w2.CustomEvent('jisu-auth-changed'));
  await sleep(150);
  assert.ok(fake.state.listeners.length <= before + 1, 'jisu-auth-changed 마다 리스너가 중복으로 늘어난다');
  assert.equal(heroSrc(d2, 'inbound').src, PHOTO_B);
  assert.deepEqual(phone.errors.filter(e => !/firebase|auth/i.test(e)), [], phone.errors.join(' | '));
  assert.deepEqual(desktop.errors.filter(e => !/firebase|auth/i.test(e)), [], desktop.errors.join(' | '));
});

/* ── ③ 히어로 저장 실패 토스트 · 120KB 초과 품질 하향 ─────────────────────── */
test('③ 히어로 저장 실패 토스트 · 큰 사진은 품질을 낮춰 재인코딩 · DB 없으면 미연결 토스트', async () => {
  /* 실패 파이어베이스 (set reject) */
  const failFb = (() => {
    const listeners = [];
    const ref = p => ({
      on(ev, cb) { listeners.push({ p, cb }); if (ev === 'value') setTimeout(() => cb({ val: () => null }), 0); return cb; },
      off() { },
      set() { return Promise.reject(new Error('PERMISSION_DENIED')); }
    });
    return { apps: [], initializeApp() { this.apps.push({}); return {}; }, database() { return { ref }; } };
  })();
  const p = await load({ admin: true, width: 412, firebase: failFb, wait: 800 });
  const restore = pickHeroPhoto(p.w, 'inbound');
  await sleep(250);
  restore();
  const t = p.d.getElementById('jisuHeroToast');
  assert.ok(t && t.textContent.includes('실패'), 'DB 저장 실패 토스트가 없다: ' + (t && t.textContent));
  assert.equal(heroSrc(p.d, 'inbound').src, PHOTO_A, '실패해도 로컬 화면에는 적용되어야 한다');

  /* 큰 사진 품질 하향 */
  const big = 'A'.repeat(200000);
  const calls = [];
  const p2 = await load({
    admin: true, width: 412, wait: 800,
    canvasStub: (type, q) => { calls.push(q); return q > 0.7 ? ('data:image/webp;base64,' + big) : 'data:image/webp;base64,SMALL'; }
  });
  const r2 = pickHeroPhoto(p2.w, 'inbound', null);
  await sleep(120);
  r2();
  assert.ok(calls.length >= 2, '큰 사진인데 품질 하향 재인코딩이 없다: ' + JSON.stringify(calls));
  assert.ok(calls.some(q => q <= 0.7), '품질이 낮아지지 않았다: ' + JSON.stringify(calls));
  assert.ok(heroSrc(p2.d, 'inbound').src.endsWith('SMALL'), '최종 사진이 조정된 품질 결과가 아니다');

  /* DB 없음 — 미연결 토스트 (로컬은 적용) */
  const p3 = await load({ admin: true, width: 412, noFirebase: true, wait: 800 });
  const r3 = pickHeroPhoto(p3.w, 'inbound');
  await sleep(120);
  r3();
  const t3 = p3.d.getElementById('jisuHeroToast');
  assert.ok(t3 && t3.textContent.includes('연결되지 않아'), 'DB 미연결 토스트가 없다: ' + (t3 && t3.textContent));
});

/* ── ④ TBM 모달 계산 스타일 — 야간 유화 배경 · 형광 저장 버튼 · 서명 가독성 ── */
test('④ TBM 모달 — 야간에도 상단·하단 저장 형광 라임(#DEFF3B) · 유화 배경 적용 · 서명칸 흰 배경 · 인쇄 규칙', async () => {
  const { w, d, errors } = await load({ admin: true, width: 1440, wait: 900 });
  w.JISU_TBM.open({ shiftDate: '2026-12-23', shift: 'day', crew: '3조' });
  await sleep(150);
  assert.equal(d.getElementById('tbmModal').hidden, false, 'TBM 모달이 열리지 않았다');
  const top = d.getElementById('tbmSaveBtn'), bot = d.getElementById('tbmOrderSaveBtn');
  assert.equal(w.getComputedStyle(top).backgroundColor, 'rgb(222, 255, 59)', '주간 상단 저장 버튼이 형광색이 아니다');
  assert.equal(w.getComputedStyle(bot).backgroundColor, 'rgb(222, 255, 59)', '주간 하단 저장 버튼이 형광색이 아니다');

  w.JISU_TBM.open({ shiftDate: '2026-12-23', shift: 'night', crew: '3조' });
  await sleep(150);
  assert.equal(d.getElementById('tbmModal').getAttribute('data-shift'), 'night');
  assert.equal(w.getComputedStyle(top).backgroundColor, 'rgb(222, 255, 59)', '야간 상단 저장 버튼이 형광색이 아니다');
  assert.equal(w.getComputedStyle(bot).backgroundColor, 'rgb(222, 255, 59)', '야간 하단 저장 버튼이 형광색이 아니다');
  assert.equal(w.getComputedStyle(top).color, 'rgb(15, 23, 42)', '야간 상단 저장 버튼 글자색이 #0f172a 가 아니다');
  assert.equal(w.getComputedStyle(bot).color, 'rgb(15, 23, 42)', '야간 하단 저장 버튼 글자색이 #0f172a 가 아니다');
  /* 기존 서명 가독성 — 서명칸은 흰 배경 + 진한 글자 */
  const sigCell = d.querySelector('#tbmAttGrid .tbm-slot-sig');
  const sigBg = w.getComputedStyle(sigCell).backgroundColor;
  assert.ok(sigBg === 'rgb(255, 255, 255)' || sigBg === 'rgb(250, 250, 250)', '서명칸이 밝은(흰) 배경이 아니다: ' + sigBg);
  assert.equal(w.getComputedStyle(sigCell).color, 'rgb(17, 24, 39)', '서명칸 글자가 진하지 않다');
  const paper = w.getComputedStyle(d.getElementById('tbmPaper'));
  /* 2026-12-24 17:47 수뽕 님 지시 — TBM 전용 주간·야간 공통 크림 테마 적용으로 화면의 야간 유화 배경은 제거되고
     크림 그라데이션 + 순백 종이로 바뀌었다. 기존 야간 유화 규칙은 소스에 남아 있고 data-tbm-cream="off" 1줄 롤백 시 복원된다. */
  assert.equal(paper.backgroundImage, 'none', '크림 테마에서 종이 야간 유화 배경이 제거되지 않았다: ' + paper.backgroundImage.slice(0, 120));
  const shellBgImg = w.getComputedStyle(d.querySelector('#tbmModal .tbm-shell')).backgroundImage;
  assert.ok(!/inbound-hdr-brush-night\.webp/.test(shellBgImg) && /linear-gradient/.test(shellBgImg), '모달 쉘이 크림 그라데이션으로 바뀌지 않았다: ' + shellBgImg.slice(0, 120));
  /* jsdom 은 var() border-color 를 계산하지 못하므로 프레임 두께 규격은 소스로 확인한다(실브라우저 실측은 tbm-cream-20261224-qa.py) */
  assert.ok(INDEX.includes('.tbm-paper{width:794px;flex:0 0 auto;color:#111827;padding:18px 22px 14px;border:10px solid transparent;'), '종이 프레임 10px solid 규격이 변형됐다');
  d.getElementById('tbmModal').setAttribute('data-tbm-cream', 'off');
  assert.ok(/inbound-hdr-brush-night\.webp/.test(w.getComputedStyle(d.getElementById('tbmPaper')).backgroundImage), '롤백(data-tbm-cream=off) 시 종이 프레임 야간 유화가 돌아오지 않는다');
  assert.ok(/inbound-hdr-brush-night\.webp/.test(w.getComputedStyle(d.querySelector('#tbmModal .tbm-shell')).backgroundImage), '롤백(data-tbm-cream=off) 시 모달 쉘 야간 유화가 돌아오지 않는다');
  d.getElementById('tbmModal').removeAttribute('data-tbm-cream');
  assert.equal(w.getComputedStyle(d.getElementById('tbmPhotoBtn')).backgroundImage.includes('inbound-hdr-brush-day.webp'), true, 'PHOTO 버튼 크림 유화 톤이 깨졌다');
  assert.equal(w.getComputedStyle(bot).position, 'absolute', '하단 저장 버튼 위치 고정(position:absolute)이 깨졌다');
  assert.deepEqual(errors.filter(e => !/firebase|auth/i.test(e)), [], errors.join(' | '));
});

/* ── ⑤ 일일 엑셀 18시트 탭 색 — openpyxl·zipfile 실측 ─────────────────────── */
test('⑤ 일일 엑셀 18시트 tabColor — 달력 배지 색 1:1 (openpyxl ws.sheet_properties.tabColor.rgb 실측)', async () => {
  const DAY = '2026-12-23';
  const EXPECT = {
    '일일 요약': 'FF1E293B', '출고': 'FFFF8A00', '입고': 'FF0686EF', '피치': 'FF9A5219',
    '포장(2동)': 'FFCBD5E1', '포장(3동)': 'FFCBD5E1', '환경': 'FF059669',
    '생산A': 'FFEC4899', '생산B': 'FFEC4899', '생산C': 'FFEC4899', '생산D': 'FFEC4899',
    '생산E': 'FFEC4899', '생산F': 'FFEC4899', '생산G': 'FFEC4899', '생산H': 'FFEC4899',
    '공지·예정': 'FFFBF6D3', '4조_교대_KPI': 'FF334155', 'TBM': 'FFDEFF3B'
  };
  const { w, errors } = await load({ admin: false, width: 1440, wait: 900 });
  assert.ok(w.jisuDailyReport && typeof w.jisuDailyReport.collect === 'function', 'jisuDailyReport 가 없다');
  const model = await w.jisuDailyReport.collect(DAY);
  const res = w.jisuDailyReport.build(model);
  assert.ok(res.bytes && res.bytes.length > 20000, 'xlsx 가 만들어지지 않았다');
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'jisu-tabs-'));
  const xlsx = path.join(tmp, 'tabs.xlsx');
  fs.writeFileSync(xlsx, Buffer.from(res.bytes));
  const py = String.raw`
import sys, json, zipfile, re
path = sys.argv[1]
z = zipfile.ZipFile(path)
wb = z.read('xl/workbook.xml').decode('utf-8')
rels = z.read('xl/_rels/workbook.xml.rels').decode('utf-8')
rmap = dict(re.findall(r'Id="([^"]+)"[^>]*Target="([^"]+)"', rels))
xml_tabs = {}
for name, rid in re.findall(r'<sheet name="([^"]+)"[^>]*r:id="([^"]+)"', wb):
    tgt = rmap[rid]
    sp = 'xl/' + tgt.lstrip('/')
    if sp not in z.namelist(): sp = 'xl/worksheets/' + tgt.split('/')[-1]
    sx = z.read(sp).decode('utf-8')
    m = re.search(r'<sheetPr\b[^>]*>[\s\S]*?<tabColor\b[^>]*rgb="([0-9A-Fa-f]{8})"', sx)
    xml_tabs[name] = m.group(1).upper() if m else None
out = {'xml': xml_tabs, 'openpyxl': {}, 'openpyxl_err': None, 'bad_xml': 0}
import xml.etree.ElementTree as ET
for n in z.namelist():
    if n.endswith('.xml') or n.endswith('.rels'):
        try: ET.fromstring(z.read(n))
        except Exception: out['bad_xml'] += 1
try:
    import openpyxl
    wbx = openpyxl.load_workbook(path)
    for ws in wbx.worksheets:
        tc = ws.sheet_properties.tabColor
        out['openpyxl'][ws.title] = tc.rgb if tc is not None else None
except Exception as e:
    out['openpyxl_err'] = str(e)
print(json.dumps(out, ensure_ascii=False))
`;
  const pyFile = path.join(tmp, 'tabs.py');
  fs.writeFileSync(pyFile, py);
  const raw = execFileSync('python3', [pyFile, xlsx], { maxBuffer: 32 * 1024 * 1024 }).toString();
  const out = JSON.parse(raw);
  fs.rmSync(tmp, { recursive: true, force: true });
  assert.equal(out.openpyxl_err, null, 'openpyxl 열기 오류: ' + out.openpyxl_err);
  assert.equal(out.bad_xml, 0, 'xlsx XML 오류');
  assert.deepEqual(Object.keys(out.openpyxl), Object.keys(EXPECT), '시트 구성이 바뀌었다: ' + Object.keys(out.openpyxl).join(','));
  Object.keys(EXPECT).forEach(name => {
    assert.equal(out.openpyxl[name], EXPECT[name], 'openpyxl tabColor 불일치: ' + name + ' = ' + out.openpyxl[name]);
    assert.equal(out.xml[name], EXPECT[name], 'sheetPr/tabColor XML 불일치: ' + name + ' = ' + out.xml[name]);
  });
  assert.deepEqual(errors.filter(e => !/firebase|auth/i.test(e)), [], errors.join(' | '));
});
