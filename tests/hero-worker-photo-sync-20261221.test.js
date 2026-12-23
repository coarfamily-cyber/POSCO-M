// 실행: NODE_PATH=/workspace/repos/POSCO-M/node_modules node tests/hero-worker-photo-sync-20261221.test.js
// 2026-12-21 POSCO-M — 구역 히어로 사진 ← 현재 근무자 프로필 사진 자동 연동
//   수뽕 님 "상단 왼쪽위에 사진있잖아 근무자 바뀔때마다 사진도 바뀌나?" → "ㅇㅇ"
//   ① 대표 근무자 우선순위 — ①이 화면을 보는 작업자 본인(그 구역 근무 중·사진 있음) ②임시 패스(대근/지원) 최근 발급순 ③소속 승인 최근 승인순
//   ② 대표 사진 없음(근무자 없음·전원 사진 없음) → 기존 수동 저장 사진 → 없으면 기본 강아지(DEFAULT_SRC)
//   ③ 갤러리 수동 선택은 같은 대표 근무자 지문(sig) 유지 동안만 우선 · 근무자 변경 시 새 근무자 사진으로 자동 전환(수동 사진은 폴백으로 남음)
//   ④ avSafePhoto 안전 검증(잘못된 src·javascript:·svg 제외) · img 로드 실패 시 재시도 없이 기본 이미지
//   ⑤ 히어로 src 변경 시 폴라로이드/컷아웃 자동 판별(jisuHeroKind.detect)·자동 간격(jisuHeroGap.recompute) 재평가 호출
// jsdom + 가짜 Firebase. 운영 DB·네트워크로 나가지 않는다.
const fs = require('fs');
const path = require('path');
const assert = require('assert/strict');
const { test } = require('node:test');
const { JSDOM, VirtualConsole, ResourceLoader } = require('jsdom');
require('./integration/late-noise');
const { makeFakeFirebase } = require('./integration/fakefb');

const ROOT = path.join(__dirname, '..');
const INDEX = fs.readFileSync(path.join(ROOT, 'JISU', 'index.html'), 'utf8');
const sleep = ms => new Promise(r => setTimeout(r, ms));

const opened = [];
if (typeof test.after === 'function') test.after(async () => {
  opened.forEach(w => { try { w.__jisuClosed = true; } catch (_) { } });
  opened.forEach(w => { try { (w.__jisuTimers || new Set()).forEach(id => { try { w.clearTimeout(id); w.clearInterval(id); } catch (_) { } }); } catch (_) { } });
  await sleep(150);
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

/* 안전한 data:image (서로 다른 값) · 잘못된 값 */
const PHOTO_A = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==';
const PHOTO_B = 'data:image/jpeg;base64,/9j/4AAQSkZJRgABAQAAAQABAAD/2wBDAA==';
const PHOTO_C = 'data:image/webp;base64,UklGRh4AAABXRUJQVlA4TBEAAAAvAAAAAAfQ//73v/+BiOh/AAA=';
const MANUAL_WEBP = 'data:image/webp;base64,UklGRh4AAABXRUJQVlA4TBEAAAAvAAAAAAfQ//8BiOh/TESTMANUAL=';
const DEFAULT_SRC = './assets/inbound-hero-default.webp?v=202612192250';
const ADMIN_SESSION = { role: 'dev', id: '7777', sid: 'qa_hero_worker_1', device: 'desktop', at: 1 };

function kstShiftKey(d) {
  const now = d || new Date();
  const kst = new Date(now.getTime() + 9 * 3600 * 1000);
  const p2 = n => String(n).padStart(2, '0');
  const ymd = x => x.getUTCFullYear() + '-' + p2(x.getUTCMonth() + 1) + '-' + p2(x.getUTCDate());
  const hh = kst.getUTCHours();
  if (hh < 8) return ymd(new Date(kst.getTime() - 86400000)) + '_NIGHT';
  return ymd(kst) + (hh >= 18 ? '_NIGHT' : '_DAY');
}

async function load(opt) {
  opt = opt || {};
  const errors = [];
  const vc = new VirtualConsole();
  const envOnly = m => /Not implemented: HTMLCanvasElement\.prototype\.getContext/.test(m) || /Not implemented: navigation/.test(m);
  vc.on('jsdomError', e => { const m = String(e.message || e); if (!envOnly(m)) errors.push('jsdom: ' + m.slice(0, 200)); });
  vc.on('error', (...a) => errors.push('error: ' + a.map(String).join(' ').slice(0, 200)));
  const fidb = require('fake-indexeddb');
  const fake = makeFakeFirebase();
  const dom = new JSDOM(INDEX, {
    url: opt.url || 'https://jisu.test/POSCO-M/JISU/index.html',
    runScripts: 'dangerously', pretendToBeVisual: true, virtualConsole: vc, resources: new LocalLoader(),
    beforeParse(w) {
      try { Object.defineProperty(w, 'innerWidth', { value: opt.width || 1440, configurable: true, writable: true }); } catch (_) { }
      w.firebase = fake.firebase;
      w.indexedDB = fidb.indexedDB;
      ['IDBKeyRange', 'IDBObjectStore', 'IDBIndex', 'IDBCursor', 'IDBCursorWithValue', 'IDBDatabase', 'IDBTransaction', 'IDBRequest', 'IDBOpenDBRequest', 'IDBFactory', 'IDBVersionChangeEvent'].forEach(n => { if (fidb[n]) w[n] = fidb[n]; });
      w.alert = () => { }; w.confirm = () => true;
      w.matchMedia = q => mm(w, q);
      w.ResizeObserver = w.ResizeObserver || class { observe() { } unobserve() { } disconnect() { } };
      w.IntersectionObserver = w.IntersectionObserver || class { observe() { } unobserve() { } disconnect() { } };
      w.scrollTo = () => { };
      w.fetch = () => Promise.resolve({ ok: true, status: 200, json: () => Promise.resolve({}), text: () => Promise.resolve('') });
      try {
        w.localStorage.setItem('jisu-auto-excel-shift', '2026-12-21-am');
        if (opt.admin) w.localStorage.setItem('jisu-admin-session-v1', JSON.stringify(opt.admin === true ? ADMIN_SESSION : opt.admin));
        if (opt.worker) w.localStorage.setItem('jisu-worker-session-v1', JSON.stringify(opt.worker));
        if (opt.users) w.localStorage.setItem('jisu-auth-users-v1', JSON.stringify(opt.users));
        if (opt.passes) w.localStorage.setItem('jisu-temp-zone-passes-v1', JSON.stringify(opt.passes));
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
  await sleep(opt.wait || 700);
  return { w: dom.window, errors, fake };
}

function heroOf(d, zone) {
  const root = d.getElementById('hotspot-' + zone);
  const img = root.querySelector('.inb-hero-cat');
  return {
    root, img,
    src: img.getAttribute('src'),
    source: root.getAttribute('data-hero-source'),
    worker: root.getAttribute('data-hero-worker')
  };
}
function fireAuthChanged(w) {
  w.document.dispatchEvent(new w.CustomEvent('jisu-auth-changed'));
}

/* ── ① 정적 사양 ─────────────────────────────────────────────────────────── */
test('① 정적 — #inbound-hero-gallery-js 안 자동 연동 블록 · 우선순위 함수 · 안전 검증 · 효과 재평가 · 공개 훅', () => {
  const i = INDEX.indexOf('<script id="inbound-hero-gallery-js">');
  assert.ok(i > 0, '#inbound-hero-gallery-js 가 없다');
  const js = INDEX.slice(i, INDEX.indexOf('</script>', i));
  [
    "var MANUAL_SIG_PREFIX = 'jisu-zone-hero-manual-sig-v1:';",
    'function heroPhotoSig(s)',
    'function heroSafeAutoPhoto(v)',
    'function readHeroManualSig(zone, key)',
    'function writeHeroManualSig(zone, key, sig)',
    'function zoneHeroRepWorker(zoneKey)',
    'function resolveZoneHeroPhoto(zoneKey)',
    'function reapplyHeroFx(img)',
    'function syncZoneHeroPhoto(root)',
    'function syncAllZoneHeroPhotos()',
    'function heroRepSig(zoneKey)'
  ].forEach(sig => assert.ok(js.includes(sig), '자동 연동 함수/상수가 없다: ' + sig));

  /* 우선순위 — 본인(rank 0) > 임시 패스(rank 1) > 소속 승인(rank 2) · 최근 시각(at) 내림차순 */
  const repFn = js.slice(js.indexOf('function zoneHeroRepWorker(zoneKey)'), js.indexOf('function resolveZoneHeroPhoto(zoneKey)'));
  assert.ok(repFn.includes('var rank = isTemp ? 1 : 2;'), '소속(2)·임시(1) 순위가 없다');
  assert.ok(repFn.includes('if (meKey && String(w.key) === meKey) rank = 0;'), '본인 우선(0) 규칙이 없다');
  assert.ok(repFn.includes('if (a.rank !== b.rank) return a.rank - b.rank;') && repFn.includes('if (b.at !== a.at) return b.at - a.at;'), '순위·최신 시각 정렬이 없다');
  assert.ok(repFn.includes('if (u && u.status === \'approved\' && String(u.zone || \'\') === zoneKey) return true;'), '소속 승인 작업자 판정이 없다');
  assert.ok(repFn.includes('p.active === true && Number(p.expiresAt || 0) > now && String(p.toZone || \'\') === zoneKey'), '이번 교대 임시 패스 판정이 없다');
  assert.ok(repFn.includes('if (!workingInZone(w)) continue;'), '실제 근무 중이 아닌 사람(타 구역 me 등) 제외가 없다');
  assert.ok(repFn.includes('if (!photo) continue;'), '사진 없는 근무자 제외가 없다');
  assert.ok(repFn.includes('heroSafeAutoPhoto(w.photo)'), '근무자 사진이 안전 검증을 거치지 않는다');
  assert.ok(repFn.includes('pick.sig = pick.key + \'|\' + heroPhotoSig(pick.photo);'), '대표 지문(sig) 계산이 없다');

  /* 폴백 — 대표 사진 없음 → 수동 저장 → 없으면 기본 */
  const resFn = js.slice(js.indexOf('function resolveZoneHeroPhoto(zoneKey)'), js.indexOf('/* 히어로 이미지가 바뀌면'));
  assert.ok(resFn.includes('if (rep && rep.photo) {'), '대표 근무자 사진 우선 분기가 없다');
  assert.ok(resFn.includes("if (manual && mSig && mSig === rep.sig)"), '수동 선택이 같은 근무자 지문일 때만 우선하는 규칙이 없다');
  assert.ok(resFn.includes("if (mSig) writeHeroManualSig(zoneKey, rKey, '');") && resFn.includes("return { src: rep.photo, mode: 'worker'"), '근무자 변경 시 자동 전환·수동 우선 해제가 없다');
  assert.ok(resFn.includes("if (manual) return { src: manual, mode: 'manual-fallback'"), '수동 사진 폴백 분기가 없다');
  assert.ok(resFn.includes('return { src: DEFAULT_SRC, mode: \'default\''), '기본 이미지 폴백 분기가 없다');

  /* 안전 검증 — avSafePhoto + data:image 허용 스킴만 */
  const safeFn = js.slice(js.indexOf('function heroSafeAutoPhoto(v)'), js.indexOf('function readHeroManualSig('));
  assert.ok(safeFn.includes('avSafePhoto(v)'), 'avSafePhoto 검증을 거치지 않는다');
  assert.ok(safeFn.includes('/^data:image\\/(png|jpeg|jpg|webp|gif);base64,[A-Za-z0-9+/=]+$/'), 'data:image 스킴 검증이 없다');
  assert.ok(safeFn.includes('/^https?:\\/\\//i.test(t)'), 'http(s) 경로 검증이 없다');
  assert.equal(/javascript:/i.test(safeFn), false, 'javascript: 를 허용한다');

  /* 효과 재평가 + DOM 표시 + 로드 실패 가드 */
  assert.ok(js.includes("window.jisuHeroKind && typeof window.jisuHeroKind.detect === 'function'"), '폴라로이드/컷아웃 자동 판별 재평가 호출이 없다');
  assert.ok(js.includes("window.jisuHeroGap && typeof window.jisuHeroGap.recompute === 'function'"), '자동 간격 재평가 호출이 없다');
  assert.ok(js.includes("root.setAttribute('data-hero-source', res.mode)"), '히어로 출처 표시가 없다');
  assert.ok(js.includes("root.setAttribute('data-hero-worker', res.key)"), '대표 근무자 키 표시가 없다');
  assert.ok(js.includes("if (res.src !== DEFAULT_SRC && e.img.dataset.inbFailedSrc === res.src) return false;"), '로드 실패 사진 재시도 가드가 없다');
  assert.ok(js.includes("e.img.dataset.inbFailedSrc = failed;"), '실패 src 기록이 없다');
  assert.ok(js.includes("writeHeroManualSig(e.zone, editorKey, heroRepSig(e.zone));"), '수동 선택 시 대표 지문 저장이 없다');

  /* renderZoneAvatars 안에서 근무자 목록 갱신 직후 히어로 동기화 */
  const rza = js.slice(js.indexOf('function renderZoneAvatars()'), js.indexOf('function initAll()'));
  assert.ok(/buildZoneAvPill\(pill, zoneKey, zoneWorkers\(zoneKey\)\);\s*\/\*[^*]*\*\/\s*syncZoneHeroPhoto\(root\);/.test(rza), 'renderZoneAvatars 가 히어로를 동기화하지 않는다');
  /* 구역 모달 열기 + 교대 경계(60초) 갱신 */
  const initAll = js.slice(js.indexOf('function initAll()'), js.indexOf("document.addEventListener('jisu-auth-changed'"));
  assert.ok(initAll.includes('syncAllZoneHeroPhotos();'), '구역 모달 열기 시 히어로 동기화가 없다');
  assert.ok(initAll.includes('if (k !== lastShiftSeen) { lastShiftSeen = k; renderZoneAvatars(); }'), '교대 경계 갱신이 없다');
  assert.ok(js.includes('window.jisuZoneHero = {'), '점검용 공개 훅이 없다');
  /* 자동 연동 블록은 구역 하드코딩 없는 공통 구현 */
  const blockStart = js.indexOf('function heroPhotoSig(s)');
  const blockEnd = js.indexOf('function applyHeroPermission(root)');
  assert.equal(/#hotspot-(inbound|outbound|pitch|environment|packaging|production)/.test(js.slice(blockStart, blockEnd)), false, '자동 연동 블록이 특정 구역을 하드코딩한다');
});

/* ── ② 관리자 — 구역별 대표 근무자 사진 자동 표시 + 폴백 ──────────────────── */
test('② 관리자 PC — 소속 승인 작업자 중 사진 있는 최근 승인자 → 히어로 자동 적용 · 사진 없음/잘못된 사진/미승인은 기본 유지', async () => {
  const users = {
    u_out1: { name: '김출고', zone: 'outbound', photo: PHOTO_A, status: 'approved', at: 1000, approvedAt: 1000 },
    u_pit0: { name: '최피치', zone: 'pitch', photo: PHOTO_A, status: 'approved', at: 1500, approvedAt: 1500 },
    u_pit1: { name: '이피치', zone: 'pitch', photo: PHOTO_B, status: 'approved', at: 2000, approvedAt: 2000 },
    u_pit2: { name: '박피치', zone: 'pitch', photo: '', status: 'approved', at: 2100, approvedAt: 2100 },
    u_pk1: { name: '정포장', zone: 'packaging', photo: '', status: 'approved', at: 1000, approvedAt: 1000 },
    u_env: { name: '한환경', zone: 'environment', photo: 'javascript:alert(1)', status: 'approved', at: 1000, approvedAt: 1000 },
    u_env2: { name: '오환경', zone: 'environment', photo: 'data:image/svg+xml;base64,PHN2Zz48L3N2Zz4=', status: 'approved', at: 1200, approvedAt: 1200 },
    u_pen: { name: '대기자', zone: 'production-a', photo: PHOTO_A, status: 'pending', at: 3000 }
  };
  const p = await load({ admin: true, users, width: 1440, wait: 900 });
  try {
    const d = p.w.document;
    /* OUTBOUND — u_out1 사진 */
    let h = heroOf(d, 'outbound');
    assert.equal(h.src, PHOTO_A, 'OUTBOUND 히어로가 대표 근무자 사진이 아니다');
    assert.equal(h.source, 'worker'); assert.equal(h.worker, 'u_out1');
    /* PITCH — 사진 없는 최신(u_pit2)은 건너뛰고 사진 있는 최근 승인자 u_pit1(PHOTO_B) */
    h = heroOf(d, 'pitch');
    assert.equal(h.src, PHOTO_B, 'PITCH 히어로가 사진 있는 최근 승인자(u_pit1) 사진이 아니다');
    assert.equal(h.source, 'worker'); assert.equal(h.worker, 'u_pit1');
    /* 사진 없는 근무자만 있는 구역 · 잘못된 사진(javascript:·svg)만 있는 구역 · 미승인만 있는 구역 → 기본 이미지 */
    ['packaging', 'environment', 'production-a', 'inbound'].forEach(z => {
      const hz = heroOf(d, z);
      assert.equal(hz.src, DEFAULT_SRC, z + ' 는 기본 이미지여야 한다');
      assert.equal(hz.source, 'default', z + ' data-hero-source 가 default 가 아니다');
      assert.equal(hz.worker, null, z + ' 에 data-hero-worker 가 남았다');
    });
    /* 근무자 정보에 이름 등은 img.src 로 새지 않는다 */
    assert.equal(heroOf(d, 'environment').src.includes('javascript'), false);
    assert.equal(p.errors.length, 0, p.errors.join(' | '));
  } finally { p.w.__jisuClosed = true; }
});

/* ── ③ 임시 패스(대근/지원) — 최신 발급 순 우선, 없으면 소속, 만료 시 원복 ─── */
test('③ 임시 패스 — 대근/지원으로 들어온 작업자 사진이 소속 근무자보다 우선(최신 발급 순) · 만료·사진 없음이면 소속/기본으로 폴백', async () => {
  const sk = kstShiftKey();
  const now = Date.now();
  const users = {
    u_out1: { name: '김출고', zone: 'outbound', photo: PHOTO_A, status: 'approved', at: 1000, approvedAt: 1000 },
    u_pit1: { name: '이피치', zone: 'pitch', photo: PHOTO_B, status: 'approved', at: 2000, approvedAt: 2000 },
    u_nopic: { name: '사진없음', zone: 'packaging', photo: '', status: 'approved', at: 2500, approvedAt: 2500 }
  };
  const passes = { [sk]: {
    u_pit1: { workerKey: 'u_pit1', fromZone: 'pitch', toZone: 'outbound', mode: 'cover', grantedBy: '7777', grantedAt: now - 5000, expiresAt: now + 3600000, active: true },
    u_nopic: { workerKey: 'u_nopic', fromZone: 'packaging', toZone: 'outbound', mode: 'support', grantedBy: '7777', grantedAt: now - 1000, expiresAt: now + 3600000, active: true }
  } };
  const p = await load({ admin: true, users, passes, width: 1440, wait: 900 });
  try {
    const w = p.w, d = w.document;
    /* OUTBOUND — 소속 u_out1(PHOTO_A) 보다 임시 패스 u_pit1(PHOTO_B) 우선. 사진 없는 더 최신 u_nopic 은 건너뜀 */
    let h = heroOf(d, 'outbound');
    assert.equal(h.src, PHOTO_B, '임시 패스 작업자 사진이 소속 근무자보다 우선하지 않는다');
    assert.equal(h.source, 'worker'); assert.equal(h.worker, 'u_pit1');
    /* PITCH — u_pit1 이 임시 이동했지만 소속 목록 기준: PITCH 대표는 여전히 u_pit1(PHOTO_B) (소속 승인자; 임시 패스는 outbound 에만 유효) */
    h = heroOf(d, 'pitch');
    assert.equal(h.src, PHOTO_B, 'PITCH 소속 대표 사진이 사라졌다');
    /* 더 최신 임시 패스(사진 A)를 추가하면 그 사람으로 전환 */
    const cache = JSON.parse(w.localStorage.getItem('jisu-temp-zone-passes-v1'));
    cache[sk] = cache[sk] || {};
    cache[sk].u_pit1 = Object.assign({}, cache[sk].u_pit1, { grantedAt: now - 3000 });
    /* u_out1 이 대근(cover)으로 inbound 에 — inbound 에 소속 없음 → u_out1 사진 */
    cache[sk].u_out1 = { workerKey: 'u_out1', fromZone: 'outbound', toZone: 'inbound', mode: 'cover', grantedBy: '7777', grantedAt: now - 500, expiresAt: now + 3600000, active: true };
    w.localStorage.setItem('jisu-temp-zone-passes-v1', JSON.stringify(cache));
    w.renderZoneAvatars();
    h = heroOf(d, 'inbound');
    assert.equal(h.src, PHOTO_A, '임시 패스로 들어온 작업자 사진이 빈 구역 히어로에 적용되지 않았다');
    assert.equal(h.worker, 'u_out1');
    /* 같은 구역에 더 늦게 발급된 지원 작업자(사진 없음→다른 사진 있는 사람)로 전환 */
    cache[sk].u_pit1 = Object.assign({}, cache[sk].u_pit1, { toZone: 'inbound', mode: 'support', grantedAt: now - 100 });
    w.localStorage.setItem('jisu-temp-zone-passes-v1', JSON.stringify(cache));
    w.renderZoneAvatars();
    h = heroOf(d, 'inbound');
    assert.equal(h.src, PHOTO_B, '더 최신 발급 임시 작업자로 전환되지 않았다');
    assert.equal(h.worker, 'u_pit1');
    /* 모든 패스 만료 → 기본 이미지 */
    Object.keys(cache[sk]).forEach(k => { cache[sk][k] = Object.assign({}, cache[sk][k], { expiresAt: now - 1000 }); });
    w.localStorage.setItem('jisu-temp-zone-passes-v1', JSON.stringify(cache));
    w.renderZoneAvatars();
    h = heroOf(d, 'inbound');
    assert.equal(h.src, DEFAULT_SRC, '만료된 임시 패스 사진이 남았다');
    assert.equal(h.source, 'default');
    /* OUTBOUND 도 만료 후 소속 u_out1 사진으로 복귀 */
    h = heroOf(d, 'outbound');
    assert.equal(h.src, PHOTO_A, '만료 후 소속 근무자 사진으로 복귀하지 않았다');
    assert.equal(h.worker, 'u_out1');
    assert.equal(p.errors.length, 0, p.errors.join(' | '));
  } finally { p.w.__jisuClosed = true; }
});

/* ── ④ 작업자 본인 우선 · 타 구역에 본인 사진이 새지 않음 ─────────────────── */
test('④ 작업자 화면 — 본인이 그 구역 근무 중이면 본인 사진 우선 · 타 구역(미근무)에는 본인 사진이 새지 않는다', async () => {
  const users = {
    u_pit1: { name: '이피치', zone: 'pitch', photo: PHOTO_B, status: 'approved', at: 2000, approvedAt: 2000 },
    u_pit2: { name: '박피치', zone: 'pitch', photo: PHOTO_A, status: 'approved', at: 2100, approvedAt: 2100 },
    u_out1: { name: '김출고', zone: 'outbound', photo: PHOTO_C, status: 'approved', at: 1000, approvedAt: 1000 }
  };
  /* (a) PITCH 소속 u_pit2(사진 A) 로그인 → 관리자 화면 기준 최신 승인자는 본인 → 본인 사진. OUTBOUND 는 u_out1(C) */
  let p = await load({ worker: { key: 'u_pit2', name: '박피치', zone: 'pitch', at: 2100, loggedAt: 2100 }, users, width: 412, url: 'https://jisu.test/POSCO-M/JISU/?zone=pitch', wait: 900 });
  try {
    const d = p.w.document;
    assert.equal(d.body.classList.contains('worker-zone-only'), true);
    let h = heroOf(d, 'pitch');
    assert.equal(h.src, PHOTO_A, '본인 구역 근무 중 본인 사진이 우선되지 않았다');
    assert.equal(h.source, 'worker'); assert.equal(h.worker, 'u_pit2');
    h = heroOf(d, 'outbound');
    assert.equal(h.src, PHOTO_C, 'OUTBOUND 히어로가 소속 근무자(u_out1) 사진이 아니다');
    assert.equal(h.worker, 'u_out1', '타 구역 OUTBOUND 에 본인(u_pit2)이 대표로 새었다');
    /* 근무자 없는 구역은 기본 이미지 — 본인 사진이 새지 않는다 */
    h = heroOf(d, 'inbound');
    assert.equal(h.src, DEFAULT_SRC, '본인 사진이 미근무 구역(INBOUND)에 새었다');
    assert.equal(p.errors.length, 0, p.errors.join(' | '));
  } finally { p.w.__jisuClosed = true; }
  /* (b) 본인 사진이 없는 작업자(u_pit2 사진 '') 로그인 → 본인 건너뛰고 소속 사진 있는 u_pit1(B) */
  const users2 = Object.assign({}, users, { u_pit2: { name: '박피치', zone: 'pitch', photo: '', status: 'approved', at: 2100, approvedAt: 2100 } });
  p = await load({ worker: { key: 'u_pit2', name: '박피치', zone: 'pitch', at: 2100, loggedAt: 2100 }, users: users2, width: 412, url: 'https://jisu.test/POSCO-M/JISU/?zone=pitch', wait: 900 });
  try {
    const h = heroOf(p.w.document, 'pitch');
    assert.equal(h.src, PHOTO_B, '사진 없는 본인을 건너뛰고 사진 있는 소속 근무자 사진이 적용되지 않았다');
    assert.equal(h.worker, 'u_pit1');
    assert.equal(p.errors.length, 0, p.errors.join(' | '));
  } finally { p.w.__jisuClosed = true; }
});

/* ── ⑤ 수동 선택 vs 자동 — 같은 근무자 유지 동안 우선 · 근무자 변경 시 전환 + 폴백 ── */
test('⑤ 수동 갤러리 선택 — 같은 대표 근무자 지문이면 수동 사진 유지 · 근무자 변경 시 새 근무자 사진 자동 전환 · 이후 사진 없으면 수동 사진 폴백', async () => {
  const users = {
    u_pit1: { name: '이피치', zone: 'pitch', photo: PHOTO_B, status: 'approved', at: 2000, approvedAt: 2000 },
    u_out1: { name: '김출고', zone: 'outbound', photo: PHOTO_A, status: 'approved', at: 1000, approvedAt: 1000 }
  };
  /* 모바일 관리자(412) — 갤러리에서 히어로 사진 선택 가능 */
  const p = await load({ admin: true, users, width: 412, wait: 900 });
  try {
    const w = p.w, d = w.document;
    let h = heroOf(d, 'pitch');
    assert.equal(h.src, PHOTO_B, '초기 PITCH 대표 사진이 아니다');
    assert.equal(w.canEditZoneHero('pitch'), true, '모바일 관리자 편집 권한이 없다');

    /* 갤러리 선택 시뮬레이션 — FileReader/Image/canvas 스텁 */
    const OrigFR = w.FileReader, OrigImg = w.Image;
    w.FileReader = class { readAsDataURL() { this.result = 'data:image/jpeg;base64,FAKEFILE'; if (this.onload) this.onload(); } };
    w.Image = class { set src(v) { this.naturalWidth = 10; this.naturalHeight = 10; if (this.onload) this.onload(); } };
    const origGetContext = w.HTMLCanvasElement.prototype.getContext;
    const origToDataURL = w.HTMLCanvasElement.prototype.toDataURL;
    w.HTMLCanvasElement.prototype.getContext = function () { return { clearRect() { }, drawImage() { } }; };
    w.HTMLCanvasElement.prototype.toDataURL = function () { return MANUAL_WEBP; };
    const input = d.getElementById('inbHeroFileInput-pitch');
    Object.defineProperty(input, 'files', { value: [{ type: 'image/jpeg', name: 'pick.jpg' }], configurable: true });
    input.dispatchEvent(new w.Event('change'));
    await sleep(60);
    /* 원복 */
    w.FileReader = OrigFR; w.Image = OrigImg;
    w.HTMLCanvasElement.prototype.getContext = origGetContext;
    w.HTMLCanvasElement.prototype.toDataURL = origToDataURL;

    h = heroOf(d, 'pitch');
    assert.equal(h.src, MANUAL_WEBP, '갤러리에서 고른 사진이 즉시 적용되지 않았다');
    assert.equal(h.source, 'manual');
    assert.equal(w.localStorage.getItem('jisu-zone-hero-photo-v1:pitch:admin:7777'), MANUAL_WEBP, '개인계정 키에 수동 사진이 저장되지 않았다');
    const repSig = w.jisuZoneHero.rep('pitch').sig;
    assert.ok(repSig && repSig.indexOf('u_pit1|') === 0, '대표 지문이 없다: ' + repSig);
    assert.equal(w.localStorage.getItem('jisu-zone-hero-manual-sig-v1:pitch:admin:7777'), repSig, '수동 사진에 대표 지문이 기록되지 않았다');

    /* 같은 근무자 유지 중 렌더 → 수동 사진 유지(자동이 덮지 않는다) */
    w.renderZoneAvatars();
    h = heroOf(d, 'pitch');
    assert.equal(h.src, MANUAL_WEBP, '같은 근무자인데 수동 사진이 자동 사진으로 덮였다');
    assert.equal(h.source, 'manual');
    assert.equal(w.localStorage.getItem('jisu-zone-hero-manual-sig-v1:pitch:admin:7777'), repSig);

    /* 근무자 변경 — u_pit1 사진 자체가 바뀜 → 새 사진으로 전환, 수동 우선 해제(수동 값은 폴백으로 남음) */
    w.JISU_LOGIN.state.users.u_pit1 = Object.assign({}, w.JISU_LOGIN.state.users.u_pit1, { photo: PHOTO_C });
    fireAuthChanged(w);
    h = heroOf(d, 'pitch');
    assert.equal(h.src, PHOTO_C, '근무자 변경 후 새 근무자 사진으로 전환되지 않았다');
    assert.equal(h.source, 'worker'); assert.equal(h.worker, 'u_pit1');
    assert.equal(w.localStorage.getItem('jisu-zone-hero-manual-sig-v1:pitch:admin:7777'), null, '소모된 수동 우선 지문이 해제되지 않았다');
    assert.equal(w.localStorage.getItem('jisu-zone-hero-photo-v1:pitch:admin:7777'), MANUAL_WEBP, '수동 사진 값이 폴백용으로 보존되지 않았다');

    /* 새 근무자가 사진을 잃으면(모두 사진 없음) 수동 사진 폴백 → 없으면 기본 */
    w.JISU_LOGIN.state.users.u_pit1 = Object.assign({}, w.JISU_LOGIN.state.users.u_pit1, { photo: '' });
    fireAuthChanged(w);
    h = heroOf(d, 'pitch');
    assert.equal(h.src, MANUAL_WEBP, '대표 사진이 없을 때 수동 저장 사진 폴백이 적용되지 않았다');
    assert.equal(h.source, 'manual-fallback');
    w.localStorage.removeItem('jisu-zone-hero-photo-v1:pitch:admin:7777');
    fireAuthChanged(w);
    h = heroOf(d, 'pitch');
    /* 2026-12-23 — RTDB 원격 동기화(jisu/state/zone_hero_photos)로 다른 기기도 같은 사진을 유지한다 */
    assert.equal(h.src, MANUAL_WEBP, '원격 동기화 사진이 남아 있어야 한다');
    w.localStorage.removeItem('jisu-zone-hero-photo-remote-v1');
    fireAuthChanged(w);
    h = heroOf(d, 'pitch');
    assert.equal(h.src, DEFAULT_SRC, '수동·원격 사진도 없을 때 기본 이미지로 돌아가지 않았다');
    assert.equal(h.source, 'default');
    assert.equal(p.errors.length, 0, p.errors.join(' | '));
  } finally { p.w.__jisuClosed = true; }
});

/* ── ⑥ 효과 재평가 훅 + 로드 실패 가드 ────────────────────────────────────── */
test('⑥ src 변경 시 폴라로이드 판별·자동 간격 재평가 호출 · 같은 src 면 재호출 0 · 로드 실패 사진은 재시도 없이 기본 이미지 유지', async () => {
  const users = {
    u_pit1: { name: '이피치', zone: 'pitch', photo: PHOTO_B, status: 'approved', at: 2000, approvedAt: 2000 }
  };
  const p = await load({ admin: true, users, width: 1440, wait: 900 });
  try {
    const w = p.w, d = w.document;
    let detectCalls = 0, gapCalls = 0;
    const origDetect = w.jisuHeroKind.detect, origRecompute = w.jisuHeroGap.recompute;
    w.jisuHeroKind.detect = function (img) { detectCalls++; return origDetect.call(this, img); };
    w.jisuHeroGap.recompute = function () { gapCalls++; return origRecompute.call(this); };
    /* 근무자 사진 변경 → src 변경 → 두 효과 재평가 호출 */
    w.JISU_LOGIN.state.users.u_pit1 = Object.assign({}, w.JISU_LOGIN.state.users.u_pit1, { photo: PHOTO_C });
    fireAuthChanged(w);
    assert.equal(heroOf(d, 'pitch').src, PHOTO_C);
    assert.ok(detectCalls >= 1, '폴라로이드/컷아웃 판별 재평가가 호출되지 않았다');
    assert.ok(gapCalls >= 1, '자동 간격 재평가가 호출되지 않았다');
    /* 같은 상태로 다시 렌더 → src 동일 → 재호출 없음 */
    detectCalls = 0; gapCalls = 0;
    w.renderZoneAvatars();
    assert.equal(detectCalls, 0, 'src 가 그대로인데 판별이 다시 호출됐다');
    assert.equal(gapCalls, 0, 'src 가 그대로인데 간격 재계산이 다시 호출됐다');

    /* 로드 실패 가드 — 깨진 https 사진을 대표가 가지면 src 로 시도되지만, error 시 기본 이미지 + 같은 src 재시도 금지 */
    w.JISU_LOGIN.state.users.u_pit1 = Object.assign({}, w.JISU_LOGIN.state.users.u_pit1, { photo: 'https://example.invalid/worker.jpg' });
    fireAuthChanged(w);
    const img = d.querySelector('#hotspot-pitch .inb-hero-cat');
    assert.equal(img.getAttribute('src'), 'https://example.invalid/worker.jpg', 'https 사진 경로가 히어로에 적용되지 않았다');
    img.dispatchEvent(new w.Event('error'));
    assert.equal(img.getAttribute('src'), DEFAULT_SRC, 'error 핸들러가 기본 이미지로 폴백하지 않았다');
    assert.equal(img.dataset.inbFailedSrc, 'https://example.invalid/worker.jpg');
    w.renderZoneAvatars();
    assert.equal(img.getAttribute('src'), DEFAULT_SRC, '로드 실패 사진을 무한 재시도했다');
    assert.equal(p.errors.length, 0, p.errors.join(' | '));
  } finally { p.w.__jisuClosed = true; }
});
