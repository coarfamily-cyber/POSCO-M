// 실행: node --test tests/photo-push-zone-cooldown-20261219.test.js
// 2026-12-19 수뽕 님 승인 (#54215): POSCO-M 사진 등록 푸시(notifyNewPhoto) 구역별 5분 쿨다운.
//  · 같은 사진 id 세션 중복 차단(notifiedPhoto)은 그대로
//  · 같은 구역은 5분(300,000ms)에 1회만 POST https://posco-m.vercel.app/api/push
//  · 마지막 발송 시각은 localStorage['jisu-photo-push-cd-v1'] = { [zone]: ms }
//  · 페이지를 다시 열어도(새 컨텍스트·같은 localStorage) 5분 쿨다운 유지, 구역끼리는 독립
//  · localStorage 예외 시 메모리 map 폴백
// 네트워크·운영 DB·푸시 서버로 나가지 않는다(fetch 는 전부 가짜).
const fs = require('fs');
const path = require('path');
const vm = require('vm');
const assert = require('assert/strict');
const { test } = require('node:test');

const FILE = path.join(__dirname, '..', 'JISU', 'index.html');
const HTML = fs.readFileSync(FILE, 'utf8');

const START = 'var PHOTO_PUSH_URL=';
const STOP = 'function removePhotoRemote(';
const i0 = HTML.indexOf(START);
const i1 = HTML.indexOf(STOP, i0);
assert.ok(i0 > 0 && i1 > i0, 'notifyNewPhoto 블록을 찾지 못했습니다');
const BLOCK = HTML.slice(i0, i1);

const CD_KEY = 'jisu-photo-push-cd-v1';

function makeStorage(seed) {
  const data = Object.assign({}, seed || {});
  return {
    data,
    getItem(k) { return Object.prototype.hasOwnProperty.call(data, k) ? data[k] : null; },
    setItem(k, v) { data[k] = String(v); },
    removeItem(k) { delete data[k]; }
  };
}

/* 페이지 하나 = vm 컨텍스트 하나. localStorage 는 인자로 넘긴 저장소를 공유한다(새로고침 시뮬레이션). */
function openPage(storage, nowRef, opts) {
  const calls = [];
  const win = {
    localStorage: storage,
    JISU_AUTH_GATE: false
  };
  if (opts && opts.brokenStorage) {
    Object.defineProperty(win, 'localStorage', { get() { throw new Error('denied'); } });
  }
  const ctx = {
    window: win,
    localStorage: storage,
    fetch(url, init) { calls.push({ url, method: init && init.method, body: init && init.body }); return Promise.resolve({ ok: true }); },
    Date: { now: () => nowRef.t },
    Intl, JSON, Object, String, Number, isFinite, encodeURIComponent, Promise,
    console
  };
  vm.createContext(ctx);
  vm.runInContext(BLOCK + '\n; this.__notify = notifyNewPhoto;', ctx);
  return { notify: ctx.__notify, calls, win };
}

test('① 정적: 쿨다운 키·5분·저장 지점·기존 notifyNewPhoto 규칙 유지', () => {
  assert.match(BLOCK, /PHOTO_PUSH_CD_KEY\s*=\s*'jisu-photo-push-cd-v1'/);
  assert.match(BLOCK, /PHOTO_PUSH_CD_MS\s*=\s*300000/);
  assert.match(BLOCK, /if\(notifiedPhoto\[key\]\) return;/);
  assert.match(BLOCK, /localStorage\.setItem\(PHOTO_PUSH_CD_KEY/);
  assert.match(BLOCK, /now-last<PHOTO_PUSH_CD_MS\) return;/);
  /* 쿨다운 검사는 fetch 보다 앞, 발송 시각 저장은 fetch 보다 먼저 */
  const cdIdx = BLOCK.indexOf('now-last<PHOTO_PUSH_CD_MS');
  const storeIdx = BLOCK.indexOf('photoPushCdStore(cd)');
  const fetchIdx = BLOCK.indexOf('fetch(PHOTO_PUSH_URL');
  assert.ok(cdIdx > 0 && storeIdx > cdIdx && fetchIdx > storeIdx, '순서: 쿨다운 검사 → 시각 저장 → fetch');
});

test('② 같은 구역(inbound) 서로 다른 사진 100장 연속 → fetch 1회 · 타임스탬프 저장', () => {
  const store = makeStorage();
  const nowRef = { t: 1790000000000 };
  const p = openPage(store, nowRef);
  for (let i = 0; i < 100; i++) p.notify('inbound', 'photo-' + i);
  assert.equal(p.calls.length, 1);
  assert.equal(p.calls[0].url, 'https://posco-m.vercel.app/api/push');
  const saved = JSON.parse(store.getItem(CD_KEY));
  assert.deepEqual(saved, { inbound: 1790000000000 });
  const body = JSON.parse(p.calls[0].body);
  assert.equal(body.target, 'master');
  assert.match(body.payload.title, /입고/);
  assert.match(body.payload.tag, /^jisu-photo-inbound-/);
});

test('③ 새로고침(새 페이지, 같은 localStorage) 후 4분 → 같은 구역 0회 (쿨다운 유지)', () => {
  const store = makeStorage();
  const t0 = 1790000000000;
  const p1 = openPage(store, { t: t0 });
  p1.notify('inbound', 'a1');
  assert.equal(p1.calls.length, 1);
  const nowRef = { t: t0 + 240000 };
  const p2 = openPage(store, nowRef);   /* 새 컨텍스트 = 새로고침 */
  for (let i = 0; i < 10; i++) p2.notify('inbound', 'b' + i);
  assert.equal(p2.calls.length, 0);
});

test('④ 다른 구역(outbound) → 1회 발송 (구역 독립)', () => {
  const store = makeStorage();
  const nowRef = { t: 1790000000000 };
  const p = openPage(store, nowRef);
  p.notify('inbound', 'a1');
  assert.equal(p.calls.length, 1);
  p.notify('outbound', 'o1');
  assert.equal(p.calls.length, 2);
  assert.match(JSON.parse(p.calls[1].body).payload.title, /출고/);
  const saved = JSON.parse(store.getItem(CD_KEY));
  assert.deepEqual(saved, { inbound: 1790000000000, outbound: 1790000000000 });
  /* outbound 도 따로 5분 잠김 */
  p.notify('outbound', 'o2');
  assert.equal(p.calls.length, 2);
});

test('⑤ 5분(300,000ms) 경계: 299,999ms 0회 → 300,000ms 1회 발송 + 시각 갱신', () => {
  const store = makeStorage();
  const t0 = 1790000000000;
  const p1 = openPage(store, { t: t0 });
  p1.notify('inbound', 'a1');
  assert.equal(p1.calls.length, 1);

  const nowRef = { t: t0 + 299999 };
  const p2 = openPage(store, nowRef);
  p2.notify('inbound', 'a2');
  assert.equal(p2.calls.length, 0);

  nowRef.t = t0 + 300000;
  p2.notify('inbound', 'a3');
  assert.equal(p2.calls.length, 1);
  assert.deepEqual(JSON.parse(store.getItem(CD_KEY)), { inbound: t0 + 300000 });

  /* 갱신된 시각 기준으로 다시 5분 잠김 */
  p2.notify('inbound', 'a4');
  assert.equal(p2.calls.length, 1);
});

test('⑥ 같은 사진 id 는 5분이 지나도 세션 중복 차단(notifiedPhoto 유지)', () => {
  const store = makeStorage();
  const nowRef = { t: 1790000000000 };
  const p = openPage(store, nowRef);
  p.notify('inbound', 'same');
  assert.equal(p.calls.length, 1);
  nowRef.t += 600000;
  p.notify('inbound', 'same');
  assert.equal(p.calls.length, 1);
});

test('⑦ localStorage 예외 → 메모리 map 폴백으로도 5분 쿨다운 유지', () => {
  const nowRef = { t: 1790000000000 };
  const store = makeStorage();
  const p = openPage(store, nowRef, { brokenStorage: true });
  p.notify('inbound', 'a1');
  assert.equal(p.calls.length, 1);
  p.notify('inbound', 'a2');
  assert.equal(p.calls.length, 1);
  p.notify('outbound', 'o1');
  assert.equal(p.calls.length, 2);
  nowRef.t += 300000;
  p.notify('inbound', 'a3');
  assert.equal(p.calls.length, 3);
});

test('⑧ 손상된 localStorage 값(비 JSON·음수/문자)은 기록 없음으로 안전 처리', () => {
  const store = makeStorage({ [CD_KEY]: '{broken' });
  const nowRef = { t: 1790000000000 };
  const p = openPage(store, nowRef);
  p.notify('inbound', 'a1');
  assert.equal(p.calls.length, 1);
  assert.deepEqual(JSON.parse(store.getItem(CD_KEY)), { inbound: 1790000000000 });

  const store2 = makeStorage({ [CD_KEY]: JSON.stringify({ inbound: 'x', outbound: -1 }) });
  const p2 = openPage(store2, nowRef);
  p2.notify('inbound', 'b1');
  p2.notify('outbound', 'b2');
  assert.equal(p2.calls.length, 2);
});
