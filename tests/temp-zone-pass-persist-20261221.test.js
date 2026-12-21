// 실행: NODE_PATH=/workspace/repos/POSCO-M/node_modules node --test tests/temp-zone-pass-persist-20261221.test.js
// 2026-12-21 POSCO-M — 관리자 (+) 근무자 선택 시트 persistDbAdapter: RTDB 성공 뒤에만 로컬 캐시 확정 + 호출부 ok 확인
//   · RTDB 쓰기 전에 로컬 캐시를 먼저 기록하던 구조 제거(tzPassAdapter 와 동일한 패턴)
//   · 실패·예외 시 로컬 캐시 불변 + {ok:false} 반환 → 시트 유지·실패 안내·성공 토스트/아바타/이벤트 없음
//   · 성공 시에만 로컬 캐시(K_PASSES) 기록·시트 닫힘·감사 토스트·아바타 반영
// jsdom + 가짜 Firebase — 운영 DB·푸시·ntfy 로 나가지 않는다.
'use strict';
const fs = require('fs');
const path = require('path');
const vm = require('vm');
const assert = require('assert/strict');
const { test } = require('node:test');
const { JSDOM, VirtualConsole, ResourceLoader } = require('jsdom');
const quietWindow = require('./integration/quiet-window');
const { makeFakeFirebase } = require('./integration/fakefb');
const fidb = require('fake-indexeddb');

const ROOT = path.join(__dirname, '..');
const html = fs.readFileSync(path.join(ROOT, 'JISU', 'index.html'), 'utf8');
const sleep = ms => new Promise(r => setTimeout(r, ms));
const plain = v => JSON.parse(JSON.stringify(v));

function kstShiftKey(d) {
  const now = d || new Date();
  const kst = new Date(now.getTime() + 9 * 3600 * 1000);
  const p2 = n => String(n).padStart(2, '0');
  const ymd = x => x.getUTCFullYear() + '-' + p2(x.getUTCMonth() + 1) + '-' + p2(x.getUTCDate());
  const hh = kst.getUTCHours();
  if (hh < 8) return ymd(new Date(kst.getTime() - 86400000)) + '_NIGHT';
  return ymd(kst) + (hh >= 18 ? '_NIGHT' : '_DAY');
}
const SK = kstShiftKey();

class LocalLoader extends ResourceLoader {
  fetch(url) {
    try {
      const m = /\/POSCO-M\/JISU\/([\w.\-]+\.js)(?:\?.*)?$/.exec(String(url));
      if (m) return Promise.resolve(fs.readFileSync(path.join(ROOT, 'JISU', m[1])));
    } catch (_) { }
    return Promise.resolve(Buffer.from(''));
  }
}

function extractFn(src, header) {
  const start = src.indexOf(header);
  assert.ok(start >= 0, header + ' 없음');
  let i = src.indexOf('{', start), depth = 0, q = null, lineC = false, blockC = false;
  for (; i < src.length; i++) {
    const c = src[i], n = src[i + 1];
    if (lineC) { if (c === '\n') lineC = false; continue; }
    if (blockC) { if (c === '*' && n === '/') { blockC = false; i++; } continue; }
    if (q) { if (c === '\\') { i++; continue; } if (c === q) q = null; continue; }
    if (c === '/' && n === '/') { lineC = true; i++; continue; }
    if (c === '/' && n === '*') { blockC = true; i++; continue; }
    if (c === "'" || c === '"' || c === '`') { q = c; continue; }
    if (c === '{') depth++;
    else if (c === '}') { depth--; if (depth === 0) return src.slice(start, i + 1); }
  }
  throw new Error('끝을 찾지 못함: ' + header);
}

/* ───────── ① 정적 사양 ───────── */
test('① 정적 — persistDbAdapter 는 RTDB 성공 뒤에만 로컬 캐시 확정, 호출부는 ok 확인 후에만 성공 처리', () => {
  const adStart = html.indexOf('function persistDbAdapter(live) {');
  assert.ok(adStart > 0, 'persistDbAdapter 없음');
  const adEnd = html.indexOf('function liveDbOrNull()', adStart);
  const adapter = html.slice(adStart, adEnd);
  assert.equal(/try \{ local\.ref\(\)\.update\(updates\); \} catch \(_\) \{\}\s*return live\.ref\(\)\.update\(updates\);/.test(adapter), false, '예전처럼 캐시를 먼저 쓰는 코드가 남아 있다');
  assert.match(adapter, /var p;\s*try \{ p = live\.ref\(\)\.update\(updates\); \} catch \(_\) \{ return Promise\.resolve\(\{ ok: false \}\); \}\s*return Promise\.resolve\(p\)\.then\(function \(\) \{\s*try \{ local\.ref\(\)\.update\(updates\); \} catch \(_\) \{\}\s*return \{ ok: true \};\s*\}, function \(\) \{ return \{ ok: false \}; \}\);/,
    'RTDB 성공 뒤에만 로컬 캐시를 확정하고 실패·예외 시 {ok:false} 를 돌려주는 구조가 아니다');
  const liveBranch = adapter.slice(adapter.indexOf('var p;'));
  assert.ok(liveBranch.length > 0, 'RTDB 분기(var p;)를 찾을 수 없다');
  assert.ok(liveBranch.indexOf('local.ref().update(updates)') > liveBranch.indexOf('live.ref().update(updates)'), '캐시 확정이 RTDB 쓰기보다 앞에 있다');
  assert.match(adapter, /if \(!live\) \{[\s\S]*?local\.ref\(\)\.update\(updates\)[\s\S]*?return \{ ok: true \};[\s\S]*?return Promise\.resolve\(\{ ok: false \}\);/,
    'RTDB 미연결 로컬 모드가 {ok:true}/{ok:false} 로 정규화되지 않는다');
  assert.ok(liveBranch.indexOf('local.ref().update(updates)') >= 0, '성공 분기에 로컬 캐시 확정이 없다');

  /* 호출부 — grantTempZonePass 결과 ok 확인 */
  const applyStart = html.indexOf("applyBtn.addEventListener('click', function (ev) {");
  assert.ok(applyStart > 0, 'applyBtn 핸들러 없음');
  const applyEnd = html.indexOf('foot.appendChild(msg);', applyStart);
  const call = html.slice(applyStart, applyEnd);
  assert.match(call, /if \(!out \|\| out\.ok !== true\) \{ msg\.textContent = saveErrMsg; restoreApply\(\); return; \}/, '호출부가 저장 결과 ok 를 확인하지 않는다');
  assert.ok(call.indexOf("shiftToast('[' + shiftKey + ']") > call.indexOf('out.ok !== true'), '성공 토스트가 ok 확인보다 앞에 있다');
  assert.ok(call.indexOf('closeShiftSheet();') > call.indexOf('out.ok !== true'), '시트 닫기가 ok 확인보다 앞에 있다');
  assert.match(call, /\}, function \(\) \{ msg\.textContent = saveErrMsg; restoreApply\(\); \}\);/, 'reject 핸들러가 실패 안내로 연결되지 않았다');
  assert.match(call, /var saveErrMsg = '저장하지 못했습니다\. 잠시 후 다시 시도해 주세요\.';/, '실패 안내 문구가 없다');

  /* grantTempZonePass 는 기존처럼 db.ref().update(updates) 반환 — 다른 경로(login-gate tzPassAdapter)와 공유 */
  assert.match(html, /return db\.ref\(\)\.update\(updates\);\s*\}\s*function syncShiftAdminUI\(\) \{/, 'grantTempZonePass 반환형이 바뀌었다');
});

/* ───────── ② persistDbAdapter 단위 (vm) ───────── */
test('② persistDbAdapter 단위 — 로컬 단독 / RTDB 성공 순서 / reject / 동기 throw 시 캐시 불변', async () => {
  const store = {};
  const win = {};
  const ctx = {
    ROOT: 'jisu',
    K_PASSES: 'jisu-temp-zone-passes-v1',
    localStorage: { getItem: k => (k in store ? store[k] : null), setItem: (k, v) => { store[k] = String(v); } },
    window: win, Promise, Object, JSON, String, Date, Number
  };
  vm.createContext(ctx);
  vm.runInContext(extractFn(html, 'function escapeRe(x) {') + ';\n' +
    extractFn(html, 'function readPassCache() {') + ';\n' +
    extractFn(html, 'function writePassCache(v) {') + ';\n' +
    extractFn(html, 'function localDbAdapter() {') + ';\n' +
    extractFn(html, 'function persistDbAdapter(live) {') + ';', ctx);

  const updates = { 'jisu/temp_zone_passes/2026-12-21_NIGHT/u_pit1': { workerKey: 'u_pit1', toZone: 'outbound', active: true, expiresAt: Date.now() + 60000 } };
  const cacheHas = () => {
    const c = JSON.parse(store['jisu-temp-zone-passes-v1'] || '{}');
    return !!(c['2026-12-21_NIGHT'] && c['2026-12-21_NIGHT'].u_pit1);
  };

  /* (1) RTDB 미연결(로컬 단독) — 로컬 캐시 기록 + {ok:true} */
  let out = plain(await vm.runInContext('persistDbAdapter(null).ref().update(U)', Object.assign(ctx, { U: updates })));
  assert.deepEqual(out, { ok: true });
  assert.equal(cacheHas(), true, '로컬 단독 모드에서 캐시가 기록되지 않았다');

  /* 초기화 */
  delete store['jisu-temp-zone-passes-v1'];

  /* (2) RTDB 성공 전에는 캐시가 비어 있고, 성공 후에만 확정 */
  let resolveLive;
  const liveOk = { ref: () => ({ update: () => new Promise(r => { resolveLive = r; }) }) };
  const pIdx = ctx.persistDbAdapter(liveOk).ref().update(updates);
  await sleep(10);
  assert.equal(cacheHas(), false, 'RTDB 응답 전에 로컬 캐시가 먼저 기록됐다');
  resolveLive({});
  out = plain(await pIdx);
  assert.deepEqual(out, { ok: true });
  assert.equal(cacheHas(), true, 'RTDB 성공 후 로컬 캐시가 확정되지 않았다');

  /* 초기화 */
  delete store['jisu-temp-zone-passes-v1'];

  /* (3) RTDB reject — 캐시 불변 + {ok:false} */
  const liveReject = { ref: () => ({ update: () => Promise.reject(new Error('PERMISSION_DENIED')) }) };
  out = plain(await ctx.persistDbAdapter(liveReject).ref().update(updates));
  assert.deepEqual(out, { ok: false });
  assert.equal(cacheHas(), false, 'RTDB 실패인데 로컬 캐시에 유령 패스가 남았다');

  /* (4) RTDB 동기 throw — 캐시 불변 + {ok:false} */
  const liveThrow = { ref: () => ({ update: () => { throw new Error('offline'); } }) };
  out = plain(await ctx.persistDbAdapter(liveThrow).ref().update(updates));
  assert.deepEqual(out, { ok: false });
  assert.equal(cacheHas(), false, '동기 예외인데 로컬 캐시에 유령 패스가 남았다');
  /* live.ref 자체가 throw */
  const liveRefThrow = { ref: () => { throw new Error('no ref'); } };
  out = plain(await ctx.persistDbAdapter(liveRefThrow).ref().update(updates));
  assert.deepEqual(out, { ok: false });
  assert.equal(cacheHas(), false);
});

/* ───────── ③ 관리자 (+) 시트 — jsdom 실패/성공 왕복 ───────── */
const opened = [];
async function load(opt) {
  opt = opt || {};
  const errors = [];
  const vc = new VirtualConsole();
  const envOnly = m => /Not implemented: (HTMLCanvasElement\.prototype\.getContext|window\.scrollTo|navigation)/.test(m);
  vc.on('jsdomError', e => { const m = String(e.message || e); if (!envOnly(m)) errors.push('jsdom: ' + m.slice(0, 200)); });
  vc.on('error', (...a) => { const m = a.map(String).join(' '); if (!envOnly(m)) errors.push('error: ' + m.slice(0, 200)); });
  const fake = makeFakeFirebase();
  const failTz = { v: false };
  const baseDb = fake.firebase.database;
  let wrapped = false;
  fake.firebase.database = function () {
    const db = baseDb.call(fake.firebase);
    if (!wrapped) {
      wrapped = true;
      const origRef = db.ref;
      db.ref = function (p) {
        const r = origRef(p);
        const origUpdate = r.update;
        r.update = function (obj) {
          if (failTz.v && obj && Object.keys(obj).some(k => /temp_zone_passes\//.test(String(k)))) {
            return Promise.reject(new Error('network offline'));
          }
          return origUpdate.call(r, obj);
        };
        return r;
      };
    }
    return db;
  };
  const dom = new JSDOM(html, {
    url: opt.url || 'https://jisu.test/POSCO-M/JISU/index.html',
    runScripts: 'dangerously', pretendToBeVisual: true, virtualConsole: vc,
    resources: new LocalLoader(),
    beforeParse(w) {
      quietWindow.install(w);
      w.firebase = fake.firebase; w.indexedDB = fidb.indexedDB;
      ['IDBKeyRange', 'IDBObjectStore', 'IDBIndex', 'IDBCursor', 'IDBCursorWithValue', 'IDBDatabase', 'IDBTransaction', 'IDBRequest', 'IDBOpenDBRequest', 'IDBFactory', 'IDBVersionChangeEvent'].forEach(n => { if (fidb[n]) w[n] = fidb[n]; });
      w.alert = () => { }; w.confirm = () => true;
      w.matchMedia = w.matchMedia || (() => ({ matches: false, addListener() { }, removeListener() { }, addEventListener() { }, removeEventListener() { }, dispatchEvent() { return false; } }));
      w.ResizeObserver = w.ResizeObserver || class { observe() { } unobserve() { } disconnect() { } };
      w.IntersectionObserver = w.IntersectionObserver || class { observe() { } unobserve() { } disconnect() { } };
      w.scrollTo = () => { };
      w.URL.createObjectURL = () => 'blob:fake'; w.URL.revokeObjectURL = () => { };
      w.fetch = () => Promise.resolve({ ok: false, status: 503, json: () => Promise.resolve({ error: 'service_account_not_configured' }), text: () => Promise.resolve('') });
      w.XMLHttpRequest = class { open() { } send() { } setRequestHeader() { } addEventListener() { } };
      try {
        w.localStorage.setItem('jisu-auto-excel-shift', '2026-12-21-am');
        if (opt.admin) w.localStorage.setItem('jisu-admin-session-v1', JSON.stringify(opt.admin));
        if (opt.users) w.localStorage.setItem('jisu-auth-users-v1', JSON.stringify(opt.users));
      } catch (_) { }
    }
  });
  const p = { w: dom.window, dom, errors, fake, failTz };
  opened.push(p);
  await sleep(opt.wait || 1200);
  return p;
}
if (typeof test.after === 'function') test.after(async () => {
  opened.forEach(p => { try { p.w.__jisuClosed = true; } catch (_) { } quietWindow.stop(p.w); });
  await sleep(150); quietWindow.closeAll(); await sleep(150);
});

test('③ 관리자 (+) 시트 — RTDB 실패 시 유령 패스·거짓 성공 토스트·아바타 반영 차단, 성공 시에만 반영', async () => {
  const PHOTO = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==';
  const users = {
    u_out1: { name: '김출고', zone: 'outbound', photo: PHOTO, status: 'approved', at: 1000, approvedAt: 1000 },
    u_pit1: { name: '이피치', zone: 'pitch', photo: PHOTO, status: 'approved', at: 2000, approvedAt: 2000 }
  };
  const admin = { role: 'dev', id: '7777', sid: 'qa-persist-20261221', device: 'desktop', at: 1 };
  const p = await load({ admin, users, wait: 1300 });
  const w = p.w, d = w.document;
  assert.deepEqual(p.errors, [], p.errors.join(' | '));

  /* 초기: OUTBOUND 알약은 김출고 1명 */
  assert.equal(d.querySelectorAll('#hotspot-outbound .shift-avatar-item').length, 1, '초기 아바타 수가 다르다');

  /* (+) → 시트 → 이피치 선택 → 임시 추가 → 적용하기 */
  d.querySelector('#hotspot-outbound .shift-add-btn').click();
  let sheet = d.querySelector('.shift-sheet');
  assert.ok(sheet, '근무자 선택 시트가 열리지 않았다');
  const row = sheet.querySelector('.shift-worker-row[data-worker-key="u_pit1"]');
  assert.ok(row, '후보 이피치가 없다');
  row.click();
  sheet.querySelector('.shift-mode-btn[data-mode="extra"]').click();
  const apply = sheet.querySelector('.shift-sheet-apply');
  assert.equal(apply.disabled, false);

  /* (1) RTDB 실패 — 오프라인/권한 오류 */
  p.failTz.v = true;
  apply.click();
  await sleep(350);
  const cache1 = JSON.parse(w.localStorage.getItem('jisu-temp-zone-passes-v1') || '{}');
  assert.equal((cache1[SK] || {}).u_pit1, undefined, 'RTDB 실패인데 로컬 캐시에 유령 패스가 남았다');
  assert.equal(p.fake.getServer('jisu/temp_zone_passes/' + SK + '/u_pit1'), null, 'RTDB 실패인데 패스가 저장됐다');
  assert.equal(p.fake.getServer('jisu/temp_zone_active/worker:u_pit1'), null, '실패인데 temp_zone_active 가 저장됐다');
  assert.equal(p.fake.getServer('jisu/temp_zone_audit/' + SK), null);
  sheet = d.querySelector('.shift-sheet');
  assert.ok(sheet, '실패인데 시트가 닫혔다');
  assert.match(sheet.querySelector('.shift-sheet-msg').textContent, /저장하지 못했습니다/, '실패 안내가 없다: ' + sheet.querySelector('.shift-sheet-msg').textContent);
  assert.equal(d.querySelector('.shift-toast'), null, '실패인데 성공 토스트가 떴다: ' + (d.querySelector('.shift-toast') || {}).textContent);
  assert.equal(d.querySelectorAll('#hotspot-outbound .shift-avatar-item').length, 1, '실패인데 아바타가 반영됐다');
  assert.equal(d.querySelectorAll('#hotspot-outbound .shift-avatar-item.is-temp').length, 0, '실패인데 임시 아바타가 생겼다');
  assert.equal(sheet.querySelector('.shift-sheet-apply').disabled, false, '실패 후 적용하기 버튼이 다시 활성화되지 않았다');
  assert.equal(sheet.querySelector('.shift-worker-row[data-worker-key="u_pit1"]').classList.contains('is-selected'), true, '실패 후 선택이 풀렸다');

  /* (2) 같은 시트에서 저장 성공 상태로 재시도 → 그때만 캐시·RTDB·토스트·아바타·시트 닫힘 */
  p.failTz.v = false;
  sheet.querySelector('.shift-sheet-apply').click();
  await sleep(400);
  assert.equal(d.querySelector('.shift-sheet'), null, '성공 후 시트가 닫히지 않았다');
  const cache2 = JSON.parse(w.localStorage.getItem('jisu-temp-zone-passes-v1') || '{}');
  const pass = (cache2[SK] || {}).u_pit1;
  assert.ok(pass, 'RTDB 성공인데 로컬 캐시에 패스가 없다');
  assert.equal(pass.toZone, 'outbound'); assert.equal(pass.fromZone, 'pitch'); assert.equal(pass.mode, 'support'); assert.equal(pass.active, true);
  assert.equal(pass.grantedBy, '7777');
  const passRemote = p.fake.getServer('jisu/temp_zone_passes/' + SK + '/u_pit1');
  assert.ok(passRemote && passRemote.toZone === 'outbound' && passRemote.active === true, 'RTDB temp_zone_passes 없음');
  const activeRemote = p.fake.getServer('jisu/temp_zone_active/worker:u_pit1');
  assert.ok(activeRemote && activeRemote.toZone === 'outbound' && activeRemote.active === true, 'RTDB temp_zone_active 인덱스 없음');
  const toastEl = d.querySelector('.shift-toast');
  assert.ok(toastEl, '성공 감사 토스트가 없다');
  assert.match(toastEl.textContent, /7777 → 이피치 \([^ ]+ → 출고 · support\)/, '감사 토스트 문구가 다르다: ' + toastEl.textContent);
  const av2 = [...d.querySelectorAll('#hotspot-outbound .shift-avatar-item')];
  assert.equal(av2.length, 2, '성공 후 아바타가 반영되지 않았다');
  assert.ok(av2.some(x => x.classList.contains('is-temp')), '성공 후 임시 아바타 표시가 없다');
  assert.equal(p.errors.length, 0, p.errors.join(' | '));
  quietWindow.stop(w);
});
