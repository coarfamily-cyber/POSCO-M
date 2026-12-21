// 실행: NODE_PATH=/workspace/repos/POSCO-M/node_modules node --test tests/bugfix2-security-20261221.test.js
// 2026-12-21 POSCO-M — 실제 버그 2건 + 자잘한 보안·코드 보완 4건 수정 검증 (기준 HEAD ed2662e)
//   버그 1: 대근·지원 초대 승인 실패 은폐 — tzPassAdapter 가 RTDB 성공 뒤에만 로컬 캐시 확정, decideTempZoneRequest 가
//          {ok:false} 를 확인해 실패 시 승인 토스트·요청 approved·유령 패스가 남지 않는다
//   버그 2: 임시 구역 패스 데이터 권한 미연결 — partVisible·unitWritable·photoZones·사진 가드가 활성 패스(만료 전)의
//          toZone 을 허용, grantTempZonePass 가 RTDB 규칙용 인덱스(temp_zone_active/worker:{key})를 함께 저장,
//          database.rules.json v2/$part·photos/$zone 이 temp_zone_active 를 확인
//   보완 4건: 창고 postMessage 출처 검증 · saveParsedBatch 롤백/완료 토스트 실제 연결(batchToastDom) ·
//            jisuParseInputNum '-' 경계값 안전 처리 · isMobileWorkerContext 관리자 세션 제외
// jsdom + 가짜 Firebase + fake-indexeddb + fetch 스텁 — 운영 DB·푸시·ntfy 로 나가지 않는다.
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
const GATE = fs.readFileSync(path.join(ROOT, 'JISU', 'login-gate.js'), 'utf8');
const RULES = JSON.parse(fs.readFileSync(path.join(ROOT, 'database.rules.json'), 'utf8'));
const sleep = ms => new Promise(r => setTimeout(r, ms));
const plain = v => JSON.parse(JSON.stringify(v));

const V2_ZONES = ['outbound', 'inbound', 'pitch', 'packaging', 'packaging-d', 'environment', 'production-a', 'production-b', 'production-c', 'production-d', 'production-e', 'production-f', 'production-g', 'production-h'];
const ALL_ZONES = ['outbound', 'inbound', 'pitch', 'packaging', 'packaging-d', 'environment', 'warehouse', 'production-a', 'production-b', 'production-c', 'production-d', 'production-e', 'production-f', 'production-g', 'production-h'];

/* KST 교대 키 — index.html shiftKeyOf 와 같은 규칙(08:00~18:00 DAY · 그 외 NIGHT) */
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

const opened = [];
async function load(opt) {
  opt = opt || {};
  const errors = [];
  const vc = new VirtualConsole();
  const envOnly = m => /Not implemented: (HTMLCanvasElement\.prototype\.getContext|window\.scrollTo|navigation)/.test(m);
  vc.on('jsdomError', e => { const m = String(e.message || e); if (!envOnly(m)) errors.push('jsdom: ' + m.slice(0, 200)); });
  vc.on('error', (...a) => { const m = a.map(String).join(' '); if (!envOnly(m)) errors.push('error: ' + m.slice(0, 200)); });
  const fake = makeFakeFirebase();
  if (opt.server) Object.keys(opt.server).forEach(k => fake.setServer(k, opt.server[k]));
  const failTz = { v: false };
  if (opt.failTzUpdate) {
    /* temp_zone_passes 가 들어가는 update 만 실패시킨다 — 오프라인·권한 오류 재현 */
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
  }
  const fb = opt.claims ? fake.forDevice(opt.claims) : fake.firebase;
  const dom = new JSDOM(html, {
    url: opt.url || 'https://jisu.test/POSCO-M/JISU/index.html',
    runScripts: 'dangerously', pretendToBeVisual: true, virtualConsole: vc,
    resources: new LocalLoader(),
    beforeParse(w) {
      quietWindow.install(w);
      w.firebase = fb; w.indexedDB = fidb.indexedDB;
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
        if (opt.admin) w.localStorage.setItem('jisu-admin-session-v1', JSON.stringify(opt.admin === true ? { role: 'dev', id: '7777', sid: 'qa-bugfix2-20261221', device: 'desktop', at: 1 } : opt.admin));
        if (opt.worker) w.localStorage.setItem('jisu-worker-session-v1', JSON.stringify(opt.worker));
        if (opt.users) w.localStorage.setItem('jisu-auth-users-v1', JSON.stringify(opt.users));
        if (opt.gate) w.JISU_AUTH_GATE = true;
        const st = opt.storage || {};
        Object.keys(st).forEach(k => w.localStorage.setItem(k, typeof st[k] === 'string' ? st[k] : JSON.stringify(st[k])));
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

/* ───────── ① 정적 사양 ───────── */
test('① 정적 — 버그 1·2 수정 구조 · 보완 4건 · database.rules.json(temp_zone_active) 반영', () => {
  /* ── 버그 1 login-gate.js ── */
  assert.match(GATE, /function tzPassApplyLocal\(updates\) \{/, 'tzPassApplyLocal 없음');
  assert.match(GATE, /DB\.ref\(\)\.update\(updates\)\.then\(function \(\) \{\s*tzPassApplyLocal\(updates\);\s*return \{ ok: true \};\s*\}, function \(\) \{ return \{ ok: false \}; \}\)/, 'RTDB 성공 뒤에만 로컬 캐시를 확정하는 구조가 아니다');
  assert.match(GATE, /var ok = rs\.length > 0 && rs\.every\(function \(r\) \{ return r && r\.ok; \}\);\s*if \(ok\) tzPassApplyLocal\(updates\);\s*return \{ ok: ok \};/, 'REST 경로 전체 성공 시에만 캐시·ok:true 가 아니다');
  /* 캐시를 먼저 쓰던 예전 코드가 남아 있지 않다 */
  const adStart = GATE.indexOf('function tzPassAdapter() {');
  const adEnd = GATE.indexOf('function decideTempZoneRequest', adStart);
  const adapter = GATE.slice(adStart, adEnd);
  assert.equal(adapter.indexOf('writeJson(K_TZPASS') >= 0, false, 'tzPassAdapter 안에서 캐시를 먼저 쓴다');
  assert.ok(adapter.indexOf('tzPassApplyLocal(updates)') > adapter.indexOf('DB.ref().update(updates)'), '캐시 확정이 DB 쓰기보다 앞에 있다');
  assert.match(GATE, /if \(!res \|\| res\.ok !== true\) \{ approveFailed\(\); return; \}/, 'decideTempZoneRequest 가 발급 결과 ok 를 확인하지 않는다');
  assert.match(GATE, /var approveFailed = function \(\) \{ toast\('승인 저장에 실패했습니다\. 잠시 후 다시 시도해 주세요\.'\); \};/, '실패 안내 토스트가 없다');
  assert.match(GATE, /\}, approveFailed\);/, 'reject 핸들러가 실패 안내로 연결되지 않았다');

  /* ── 버그 2 index.html 데이터 권한 ── */
  ['function tempZonePassForMe(){', 'function tempPassAllowsPart(pt){', 'function zoneAccessAllowed(zone){'].forEach(s => assert.ok(html.includes(s), s + ' 없음'));
  assert.match(html, /function partVisible\(pt\)\{ return ROLE\.all \|\| pt===ROLE\.zone \|\| pt==='_notice' \|\| tempPassAllowsPart\(pt\); \}/, 'partVisible 이 임시 패스를 허용하지 않는다');
  assert.match(html, /function unitWritable\(u\)\{ var pt=partOf\(u\); return !pt \|\| ROLE\.all \|\| pt===ROLE\.zone \|\| tempPassAllowsPart\(pt\); \}/, 'unitWritable 이 임시 패스를 허용하지 않는다');
  assert.match(html, /function photoZones\(\)\{ if\(ROLE\.all\) return ALL_ZONES\.slice\(\); var zs=\[ROLE\.zone\]; var p=tempZonePassForMe\(\); if\(p&&ALL_ZONES\.indexOf\(String\(p\.toZone\|\|''\)\)>=0&&zs\.indexOf\(p\.toZone\)<0\) zs\.push\(p\.toZone\); return zs; \}/, 'photoZones 가 임시 패스 구역을 포함하지 않는다');
  assert.match(html, /if\(V2_ZONES\.indexOf\(pt\)<0\) return false;\s*\/\* 임시 패스는 구역 묶음만 — _admin 등은 절대 불가 \*\//, '임시 패스가 _admin 같은 비구역 묶음을 허용한다');
  assert.match(html, /Number\(p\.expiresAt\|\|0\)>now\); \};/, '패스 만료 검사가 없다');
  assert.match(html, /function pushPhoto\(zone,rec,opts\)\{[\s\S]{0,300}if\(!zoneAccessAllowed\(zone\)\) return;/, 'pushPhoto 가 임시 구역을 막는다');
  assert.match(html, /if\(!zoneAccessAllowed\(z\)\) continue;/, 'seedLocalPhotos(구역별) 가 임시 구역을 막는다');
  assert.match(html, /if\(!zoneAccessAllowed\(r2\.zone\)\) continue;/, 'seedLocalPhotos(통합) 가 임시 구역을 막는다');
  /* 전환 칩 스크립트 — 윈도우 훅 + 서버 패스 캐시 반영 */
  assert.match(html, /window\.jisuActiveTempPass = activeTempPass;/, 'window.jisuActiveTempPass 공개 없음');
  assert.match(html, /function persistRemotePass\(shiftKey, map\) \{/, 'persistRemotePass 없음');
  assert.match(html, /if \(remoteReady && passMap\) persistRemotePass\(getShiftKey\(\), passMap\);/, '서버 패스를 캐시에 남기지 않는다');
  /* RTDB 규칙용 인덱스 쓰기 */
  assert.match(html, /updates\[root \+ '\/temp_zone_passes\/' \+ shiftKey \+ '\/' \+ worker\.key\] = pass;[\s\S]{0,400}updates\[root \+ '\/temp_zone_active\/worker:' \+ worker\.key\] = pass;/, 'grantTempZonePass 가 temp_zone_active 인덱스를 쓰지 않는다');

  /* ── 보완 ①: 창고 postMessage 출처 검증 ── */
  const whBlock = html.slice(html.indexOf("/* 자식 창 → 부모 */"), html.indexOf("window.jisuWarehouse3d = { open: open, close: close, isOpen: isOpen };"));
  assert.ok(whBlock.includes('if (e.source !== frame.contentWindow) return;'), '창고 리스너 source 검증 누락');
  const iSrc = whBlock.indexOf('if (e.source !== frame.contentWindow) return;');
  const iOrig = whBlock.indexOf('if (e.origin !== location.origin) return;');
  assert.ok(iOrig > iSrc && iOrig - iSrc < 420, '창고 리스너 origin 검증이 source 검증 뒤에 없다');
  /* 창고 자식도 이미 같은 출처만 받는다(양방향 일관) */
  const WH = fs.readFileSync(path.join(ROOT, 'JISU', 'warehouse-3d.html'), 'utf8');
  assert.ok(WH.includes('if (ev.origin !== location.origin) return;'), '창고 iframe 의 origin 검증이 사라졌다');

  /* ── 보완 ②: saveParsedBatch 토스트 연결 ── */
  assert.match(html, /function batchToastDom\(msg,isErr\)\{/, 'batchToastDom 없음');
  assert.match(html, /if\(typeof toast==='function'\)\{ try\{ toast\(summaryText\); \}catch\(_\)\{\} \}\s*else \{ batchToastDom\(summaryText,false\); \}/, '완료 토스트 폴백 연결 없음');
  assert.match(html, /if\(typeof toast==='function'\)\{ try\{ toast\(errMsg\); \}catch\(_\)\{\} \}\s*else \{ batchToastDom\(errMsg,true\); \}/, '오류(롤백) 토스트 폴백 연결 없음');

  /* ── 보완 ③: jisuParseInputNum '-' 경계값 ── */
  const pnum = extractFn(html, 'window.jisuParseInputNum = function (raw) {');
  assert.match(pnum, /if \(s\.charAt\(0\) === '-'\) \{ neg = true; s = s\.slice\(1\); \}/, '맨 앞 부호 처리 없음');
  assert.match(pnum, /if \(!s \|\| s\.indexOf\('-'\) >= 0\) return null;/, "단독 '-'·중간 '-' 차단 없음");
  assert.match(pnum, /if \(!\/\[0-9\]\/\.test\(s\)\) return null;/, "'.'·',' 만 있는 입력 차단 없음");

  /* ── 보완 ④: isMobileWorkerContext 관리자 세션 제외 ── */
  const mwc = extractFn(html, 'function isMobileWorkerContext(){');
  assert.ok(mwc.includes("classList.contains('worker-zone-only')) return true;"), '작업자 화면(worker-zone-only) 우선 판정이 사라졌다');
  assert.ok(mwc.includes("classList.contains('is-jisu-admin')) return false;"), '관리자 화면 제외 없음');
  assert.ok(mwc.includes("localStorage.getItem('jisu-admin-session-v1')"), '관리자 세션 확인 없음');
  assert.match(mwc, /\/Android\|iPhone\|iPad\|iPod\|Mobile\/i/, '모바일 UA 판정 유지');
  assert.match(mwc, /window\.innerWidth <= 900/, 'innerWidth <= 900 판정 유지');

  /* ── database.rules.json ── */
  const j = RULES.rules.jisu;
  ['read', 'write'].forEach(op => {
    const v2r = j.v2['$part']['.' + op];
    assert.ok(v2r.includes("auth != null && auth.token.approved === true && (auth.token.zone === $part || ("), 'v2/$part 홈 구역 조건이 보존되지 않았다');
    assert.ok(v2r.includes("root.child('jisu/temp_zone_active').child(auth.uid).child('active').val() === true"), 'v2/$part ' + op + ' temp active 조건 없음');
    assert.ok(v2r.includes("root.child('jisu/temp_zone_active').child(auth.uid).child('expiresAt').val() > now"), 'v2/$part ' + op + ' 만료 조건 없음');
    assert.ok(v2r.includes("root.child('jisu/temp_zone_active').child(auth.uid).child('toZone').val() === $part"), 'v2/$part ' + op + ' toZone 조건 없음');
    const pr = j.photos['$zone']['.' + op];
    assert.ok(pr.includes("auth.token.zone === $zone || ("), 'photos/$zone 홈 구역 조건이 보존되지 않았다');
    assert.ok(pr.includes("root.child('jisu/temp_zone_active').child(auth.uid).child('active').val() === true"), 'photos/$zone ' + op + ' temp active 조건 없음');
    assert.ok(pr.includes("root.child('jisu/temp_zone_active').child(auth.uid).child('expiresAt').val() > now"), 'photos/$zone ' + op + ' 만료 조건 없음');
    assert.ok(pr.includes("root.child('jisu/temp_zone_active').child(auth.uid).child('toZone').val() === $zone"), 'photos/$zone ' + op + ' toZone 조건 없음');
  });
  const tza = j.temp_zone_active;
  assert.ok(tza, 'temp_zone_active 규칙 없음');
  assert.equal(tza['.read'], "auth != null && (auth.token.role === 'admin' || auth.token.approved === true)");
  const cell = tza['$workerUid'];
  assert.equal(cell['.write'], "auth != null && auth.token.role === 'admin'");
  ['workerKey', 'toZone', 'active', 'expiresAt'].forEach(k => assert.ok(cell['.validate'].includes("'" + k + "'"), 'temp_zone_active validate 에 ' + k + ' 없음'));
  /* 기존 노드 보존 */
  ['config', 'state', 'auth_users', 'auth_admin', 'auth_desktop', 'shift_config', 'shift_overrides', 'temp_zone_passes', 'temp_zone_audit', 'temp_zone_requests', 'zones', 'notices', 'zonesRev', 'push_subs', 'fx_events', 'self_improve'].forEach(k => assert.ok(j[k], '기존 규칙 누락: ' + k));
  assert.equal(j.temp_zone_passes['.write'], "auth != null && auth.token.role === 'admin'", 'temp_zone_passes 쓰기 규칙이 바뀌었다');

  /* 빌드 꼬리표 유지(sw.js 일치) */
  const build = (html.match(/<meta name="jisu-build" content="([^"]+)"/) || [])[1];
  assert.equal(build, '202612161040');
});

/* ───────── ② jisuParseInputNum 경계값 ───────── */
test('② jisuParseInputNum — 단독 "-"·중간 "-"·"," 만 입력은 null, 정상 숫자·소수·천단위 쉼표는 기존 그대로', () => {
  const w = {};
  const ctx = { window: w, Number, String, isFinite };
  vm.createContext(ctx);
  vm.runInContext(extractFn(html, 'window.jisuParseNum = function (raw) {') + ';\n' + extractFn(html, 'window.jisuParseInputNum = function (raw) {') + ';', ctx);
  const f = v => plain(w.jisuParseInputNum(v));
  /* 회귀 — 기존 정상값 */
  assert.equal(f('18,000'), 18000);
  assert.equal(f('1,234,567'), 1234567);
  assert.equal(f('18000'), 18000);
  assert.equal(f('12,5'), 12.5);
  assert.equal(f('12.5'), 12.5);
  assert.equal(f('1,2'), 1.2);
  assert.equal(f('12,5 TON'), 12.5);
  assert.equal(f(' 2.5ton '), 2.5);
  assert.equal(f('3대'), 3);
  assert.equal(f('0'), 0);
  assert.equal(f('0.0'), 0);
  /* 경계값 */
  assert.equal(f('-'), null, "단독 '-'");
  assert.equal(f(' - '), null, "' - '");
  assert.equal(f('--'), null, "'--'");
  assert.equal(f('1-2'), null, "'1-2'");
  assert.equal(f('5-'), null, "'5-'");
  assert.equal(f('-,5'), null, "'-,5'");
  assert.equal(f('-5'), -5, "'-5' 는 부호 보존");
  assert.equal(f('-0.5'), -0.5);
  assert.equal(f('-12,5'), -12.5);
  assert.equal(f('.'), null, "'.'");
  assert.equal(f(','), null, "',' (예전 0 오독)");
  assert.equal(f(',,,'), null);
  assert.equal(f(''), null);
  assert.equal(f(null), null);
  assert.equal(f(undefined), null);
  assert.equal(f('abc'), null);
  assert.equal(f('1.2.3'), null);
});

/* ───────── ③ 임시 구역 패스 데이터 권한 (단위) ───────── */
test('③ partVisible·unitWritable·photoZones — 활성 임시 패스(만료 전)의 toZone 만 추가 허용, _admin 는 불가', () => {
  const store = {};
  const win = { shiftKeyOf: () => SK };
  const ctx = {
    ROLE: { all: false, zone: 'outbound' },
    V2_ZONES, ALL_ZONES,
    localStorage: { getItem: k => (k in store ? store[k] : null), setItem: (k, v) => { store[k] = String(v); } },
    window: win, Date, Number, String, JSON, Object
  };
  vm.createContext(ctx);
  ['partOf', 'tempZonePassForMe', 'tempPassAllowsPart', 'zoneAccessAllowed', 'partVisible', 'photoZones', 'unitWritable'].forEach(n => {
    const h = n === 'unitWritable' ? 'function unitWritable(u){' : n === 'partOf' ? 'function partOf(u){' : 'function ' + n + (n === 'partVisible' ? '(pt){' : n === 'photoZones' ? '(){' : n === 'zoneAccessAllowed' ? '(zone){' : n === 'tempPassAllowsPart' ? '(pt){' : '(){');
    vm.runInContext(extractFn(html, h) + ';', ctx);
  });
  const run = code => plain(vm.runInContext(code, ctx));

  /* 작업자 세션 설정 + 패스 없음 */
  store['jisu-worker-session-v1'] = JSON.stringify({ key: 'u_out1', name: '김출고', zone: 'outbound' });
  assert.equal(run("partVisible('outbound')"), true);
  assert.equal(run("partVisible('_notice')"), true);
  assert.equal(run("partVisible('inbound')"), false);
  assert.equal(run("partVisible('_admin')"), false);
  assert.equal(run("unitWritable('jisu-commands-v1@outbound')"), true);
  assert.equal(run("unitWritable('jisu-commands-v1@inbound')"), false);
  assert.equal(run("unitWritable('jisu-schedule-v1@_admin')"), false);
  assert.deepEqual(run("photoZones()"), ['outbound']);

  /* 활성 패스 (outbound → inbound) */
  const good = { workerKey: 'u_out1', fromZone: 'outbound', toZone: 'inbound', mode: 'cover', grantedBy: 'JISU', grantedAt: Date.now(), expiresAt: Date.now() + 3600000, active: true };
  store['jisu-temp-zone-passes-v1'] = JSON.stringify({ [SK]: { u_out1: good } });
  assert.equal(run("partVisible('inbound')"), true, '활성 패스 구역 묶음이 보이지 않는다');
  assert.equal(run("partVisible('outbound')"), true, '홈 구역은 그대로');
  assert.equal(run("partVisible('pitch')"), false, '패스 대상이 아닌 구역');
  assert.equal(run("partVisible('_notice')"), true);
  assert.equal(run("unitWritable('jisu-commands-v1@inbound')"), true, '활성 패스 구역 쓰기 불가');
  assert.equal(run("unitWritable('jisu-pitch-records-v1@pitch')"), false);
  assert.equal(run("unitWritable('jisu-schedule-v1@_admin')"), false);
  assert.deepEqual(run("photoZones()"), ['outbound', 'inbound']);
  assert.equal(run("zoneAccessAllowed('inbound')"), true);
  assert.equal(run("zoneAccessAllowed('pitch')"), false);
  assert.equal(run("zoneAccessAllowed('')"), false);

  /* 만료된 패스 */
  store['jisu-temp-zone-passes-v1'] = JSON.stringify({ [SK]: { u_out1: Object.assign({}, good, { expiresAt: Date.now() - 1 }) } });
  assert.equal(run("partVisible('inbound')"), false, '만료 패스가 허용됐다');
  assert.equal(run("unitWritable('jisu-commands-v1@inbound')"), false);
  assert.deepEqual(run("photoZones()"), ['outbound']);

  /* active:false */
  store['jisu-temp-zone-passes-v1'] = JSON.stringify({ [SK]: { u_out1: Object.assign({}, good, { active: false }) } });
  assert.equal(run("partVisible('inbound')"), false, '비활성 패스가 허용됐다');

  /* 악의적/오류 toZone='_admin' → 비구역 묶음은 절대 허용하지 않는다 */
  store['jisu-temp-zone-passes-v1'] = JSON.stringify({ [SK]: { u_out1: Object.assign({}, good, { toZone: '_admin' }) } });
  assert.equal(run("partVisible('_admin')"), false, 'temp 패스로 _admin 이 열렸다');
  assert.equal(run("unitWritable('jisu-schedule-v1@_admin')"), false);
  assert.deepEqual(run("photoZones()"), ['outbound']);
  assert.equal(run("zoneAccessAllowed('_admin')"), false);

  /* window.jisuActiveTempPass 가 있으면 그것을 1순위로 (RTDB 실시간 패스) */
  store['jisu-temp-zone-passes-v1'] = JSON.stringify({ [SK]: { u_out1: good } });
  win.jisuActiveTempPass = k => (k === 'u_out1' ? { active: true, toZone: 'pitch', expiresAt: Date.now() + 1000 } : null);
  assert.equal(run("partVisible('pitch')"), true, 'jisuActiveTempPass 1순위 미적용');
  assert.equal(run("partVisible('inbound')"), false, '캐시 패스가 실시간 패스보다 우선했다');
  /* 관리자(ROLE.all) 는 패스와 무관하게 전부 허용 */
  ctx.ROLE = { all: true, zone: '' };
  assert.equal(run("partVisible('_admin')"), true);
  assert.equal(run("unitWritable('jisu-schedule-v1@_admin')"), true);
  assert.equal(run("photoZones().length"), ALL_ZONES.length);
  /* 작업자 세션이 없으면 임시 패스 권한 없음 */
  ctx.ROLE = { all: false, zone: 'outbound' };
  delete store['jisu-worker-session-v1'];
  assert.equal(run("partVisible('inbound')"), false);
});

/* ───────── ④ 버그 1 — 승인 실패 은폐 수정 (jsdom) ───────── */
test('④ 대근·지원 초대 승인 — RTDB 저장 실패 시 유령 패스·approved·승인 토스트 없음, 성공 시에만 반영', async () => {
  const users = {
    u_pit1: { name: '이피치', zone: 'pitch', photo: '', status: 'approved', at: 1000, approvedAt: 1000 }
  };
  const reqFail = { status: 'pending', fromZone: 'pitch', toZone: 'outbound', workerKey: 'u_pit1', workerName: '이피치', requestedBy: 'u_out1', requestedByName: '김출고', mode: 'support', ts: Date.now() - 1000, reqId: 'reqFail' };
  const p = await load({
    admin: true, users, failTzUpdate: true, wait: 1300,
    storage: { 'jisu-temp-zone-requests-v1': { [SK]: { reqFail } } },
    server: { ['jisu/temp_zone_requests/' + SK + '/reqFail']: reqFail }
  });
  const w = p.w, d = w.document;
  assert.deepEqual(p.errors, [], p.errors.join(' | '));
  assert.equal(typeof w.JISU_LOGIN.approveTempZoneRequest, 'function');

  /* (1) RTDB 실패 — 오프라인/권한 오류 */
  p.failTz.v = true;
  w.JISU_LOGIN.approveTempZoneRequest('reqFail', SK);
  await sleep(350);
  const cache1 = JSON.parse(w.localStorage.getItem('jisu-temp-zone-passes-v1') || '{}');
  assert.equal((cache1[SK] || {}).u_pit1, undefined, 'RTDB 실패인데 로컬 캐시에 유령 패스가 남았다');
  assert.equal(p.fake.getServer('jisu/temp_zone_passes/' + SK + '/u_pit1'), null, 'RTDB 실패인데 패스가 저장됐다');
  assert.equal(p.fake.getServer('jisu/temp_zone_active/worker:u_pit1'), null, '실패인데 temp_zone_active 가 저장됐다');
  const reqs1 = JSON.parse(w.localStorage.getItem('jisu-temp-zone-requests-v1') || '{}');
  assert.equal(reqs1[SK].reqFail.status, 'pending', '실패인데 요청이 approved 로 바뀌었다');
  const toastEl = d.getElementById('jgToast');
  assert.ok(toastEl, '#jgToast 없음');
  assert.match(toastEl.textContent, /승인 저장에 실패했습니다/, '실패 안내가 없다: ' + toastEl.textContent);
  assert.equal(/승인했습니다/.test(toastEl.textContent), false, '실패인데 승인 토스트가 떴다: ' + toastEl.textContent);
  assert.equal(p.fake.getServer('jisu/temp_zone_requests/' + SK + '/reqFail/status'), 'pending', 'RTDB 요청 상태가 approved 로 바뀌었다');

  /* (2) 같은 요청을 저장 성공 상태에서 다시 승인 → 그때만 패스 발급·approved */
  p.failTz.v = false;
  w.JISU_LOGIN.approveTempZoneRequest('reqFail', SK);
  await sleep(400);
  const cache2 = JSON.parse(w.localStorage.getItem('jisu-temp-zone-passes-v1') || '{}');
  const pass = (cache2[SK] || {}).u_pit1;
  assert.ok(pass, 'RTDB 성공인데 로컬 캐시에 패스가 없다');
  assert.equal(pass.toZone, 'outbound'); assert.equal(pass.fromZone, 'pitch'); assert.equal(pass.mode, 'support'); assert.equal(pass.active, true);
  const passRemote = p.fake.getServer('jisu/temp_zone_passes/' + SK + '/u_pit1');
  assert.ok(passRemote && passRemote.toZone === 'outbound' && passRemote.active === true, 'RTDB temp_zone_passes 없음');
  const activeRemote = p.fake.getServer('jisu/temp_zone_active/worker:u_pit1');
  assert.ok(activeRemote && activeRemote.toZone === 'outbound' && activeRemote.active === true && activeRemote.expiresAt === pass.expiresAt, 'RTDB temp_zone_active 인덱스 없음');
  const reqs2 = JSON.parse(w.localStorage.getItem('jisu-temp-zone-requests-v1') || '{}');
  assert.equal(reqs2[SK].reqFail.status, 'approved', '성공인데 요청이 approved 가 아니다');
  assert.match(d.getElementById('jgToast').textContent, /승인했습니다/, '성공 토스트가 없다');
  quietWindow.stop(w);
});

/* ───────── ⑤ 창고 postMessage 출처 검증 (jsdom) ───────── */
test('⑤ 창고 iframe 메시지 — 다른 출처(origin) SAVE 는 무시, 같은 출처만 저장된다', async () => {
  const p = await load({ admin: true, wait: 1200 });
  const w = p.w, d = w.document;
  assert.deepEqual(p.errors, [], p.errors.join(' | '));
  const frame = d.getElementById('jisuWarehouse3dFrame');
  assert.ok(frame && frame.contentWindow, '창고 iframe contentWindow 없음');
  const whWrites = () => p.fake.state.log.filter(x => String(x.path || '').includes('jisu-warehouse-3d-v1')).length;
  assert.equal(whWrites(), 0, '처음부터 창고 저장 기록이 있다');
  const fire = (origin, data) => {
    const ev = new w.MessageEvent('message', { data, origin, source: frame.contentWindow });
    w.dispatchEvent(ev);
  };
  fire('https://evil.example', { type: 'JISU_WAREHOUSE_3D_SAVE', data: '{"evil":1}' });
  await sleep(120);
  assert.equal(whWrites(), 0, '다른 출처 메시지가 창고 저장을 실행했다');
  fire(w.location.origin, { type: 'JISU_WAREHOUSE_3D_SAVE', data: '{"ok":1}' });
  await sleep(200);
  assert.ok(whWrites() >= 1, '같은 출처 메시지가 창고 저장으로 이어지지 않았다');
  const saved = p.fake.getServer('jisu/state/jisu-warehouse-3d-v1');
  assert.ok(saved && saved.v === '{"ok":1}', '같은 출처 메시지의 저장 값이 다르다: ' + JSON.stringify(saved));
  quietWindow.stop(w);
});

/* ───────── ⑥ 일괄 저장 토스트 실제 연결 (jsdom + vm) ───────── */
test('⑥ saveParsedBatch 토스트 — 페이지 전역 toast 가 없어도 batchToastDom 이 화면에 결과를 띄운다', async () => {
  const p = await load({ admin: true, users: {}, wait: 1200 });
  const w = p.w, d = w.document;
  assert.deepEqual(p.errors, [], p.errors.join(' | '));
  assert.equal(typeof w.toast, 'undefined', '전역 toast 가 생겼다 — 이 테스트의 전제 확인');
  const future = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Seoul', year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date(Date.now() + 5 * 86400000));
  const res = plain(w.jisuBatchApi.save([{ date: future, items: [{ target: 'inbound', kind: 'instruction', text: '토스트시험품목 10 EA' }] }], { skipPastConfirm: true }));
  assert.equal(res.ok, true, JSON.stringify(res));
  assert.equal(res.addedCount, 1);
  const el = d.getElementById('jisuBatchToast');
  assert.ok(el, '일괄 저장 완료 토스트(#jisuBatchToast)가 없다');
  assert.match(el.textContent, /일괄 저장 1건이 달력에 등록되었습니다!/, '토스트 문구가 다르다: ' + el.textContent);

  /* 오류용(isErr=true) 토스트 단위 확인 — 빨간 테두리·붉은 글자로 안내 */
  const created = [];
  const doc = {
    body: { appendChild(n) { created.push(n); } },
    getElementById: () => null,
    createElement: () => { const n = { id: '', style: { cssText: '' }, textContent: '', setAttribute() { }, parentNode: null }; return n; }
  };
  const ctx = { document: doc, setTimeout: () => 0, String };
  vm.createContext(ctx);
  vm.runInContext(extractFn(html, 'function batchToastDom(msg,isErr){') + ';', ctx);
  vm.runInContext("batchToastDom('일괄 저장 중 오류가 발생해 이전 상태로 되돌렸습니다.', true);", ctx);
  assert.equal(created.length, 1);
  assert.equal(created[0].id, 'jisuBatchToast');
  assert.match(created[0].textContent, /되돌렸습니다/);
  assert.ok(/rgba\(248,113,113/.test(created[0].style.cssText), '오류 토스트 빨간 테두리가 없다: ' + created[0].style.cssText);
  assert.ok(/fecaca/.test(created[0].style.cssText), '오류 토스트 글자색이 없다');
  quietWindow.stop(w);
});

/* ───────── ⑦ isMobileWorkerContext 범위 보완 (vm) ───────── */
test('⑦ isMobileWorkerContext — 현장 작업자 화면은 항상 true · 관리자 세션의 모바일/좁은 창은 false · 비관리 모바일 폴백 유지', () => {
  function runIn(opt) {
    const bodyCls = new Set(opt.bodyCls || []);
    const htmlCls = new Set(opt.htmlCls || []);
    const store = opt.admin ? { 'jisu-admin-session-v1': JSON.stringify(opt.admin) } : {};
    const ctx = {
      document: {
        body: { classList: { contains: c => bodyCls.has(c) } },
        documentElement: { classList: { contains: c => htmlCls.has(c) } }
      },
      navigator: { userAgent: opt.ua || 'Mozilla/5.0 (Windows NT 10.0) Chrome/120' },
      window: { innerWidth: opt.width == null ? 1440 : opt.width },
      localStorage: { getItem: k => (k in store ? store[k] : null) },
      JSON
    };
    vm.createContext(ctx);
    vm.runInContext(extractFn(html, 'function isMobileWorkerContext(){') + '; result = isMobileWorkerContext();', ctx);
    return ctx.result;
  }
  assert.equal(runIn({ htmlCls: ['worker-zone-only'], width: 1440 }), true, '?zone= 작업자 화면(PC 크기)도 작업자 문맥이어야 한다');
  assert.equal(runIn({ bodyCls: ['worker-zone-only'], width: 412, admin: { role: 'dev', id: '7777' } }), true, '작업자 화면은 관리자 세션과 무관하게 true');
  assert.equal(runIn({ width: 412, ua: 'Mozilla/5.0 (Linux; Android 14) Mobile' }), true, '비관리 모바일 폴백이 사라졌다');
  assert.equal(runIn({ width: 412, ua: 'Mozilla/5.0 (iPhone; CPU iPhone OS 17_0)' }), true, '비관리 iPhone 폴백이 사라졌다');
  assert.equal(runIn({ width: 412, admin: { role: 'admin', id: 'JISU' } }), false, '관리자 세션의 좁은 창이 작업자로 잡힌다');
  assert.equal(runIn({ width: 412, ua: 'Android Mobile', admin: { role: 'dev', id: '7777' } }), false, '관리자(dev) 모바일이 작업자로 잡힌다');
  assert.equal(runIn({ width: 412, bodyCls: ['is-jisu-admin'] }), false, '관리자 화면(is-jisu-admin)이 작업자로 잡힌다');
  assert.equal(runIn({ width: 1440 }), false, 'PC 관리자 화면이 작업자로 잡힌다');
});

/* ───────── ⑧ 임시 구역 패스 데이터 권한 — v2 동기화 유닛 실제 계산 (jsdom + 게이트 claims) ───────── */
test('⑧ v2 게이트 작업자 — 활성 임시 패스 구역의 묶음이 동기화 유닛에 포함되고, 만료·없음이면 빠진다', async () => {
  const claims = { role: 'worker', approved: true, zone: 'outbound' };
  const worker = { key: 'u_out1', name: '김출고', zone: 'outbound', at: 1000, loggedAt: 1000 };
  const good = { workerKey: 'u_out1', fromZone: 'outbound', toZone: 'inbound', mode: 'cover', grantedBy: 'JISU', grantedAt: Date.now(), expiresAt: Date.now() + 3600000, active: true };

  /* (1) 활성 패스 → inbound 묶음 포함 */
  let p = await load({
    claims, gate: true, worker, wait: 1600,
    storage: {
      'jisu-sync-mode': 'v2',
      'jisu-temp-zone-passes-v1': { [SK]: { u_out1: good } }
    }
  });
  assert.deepEqual(p.errors, [], p.errors.join(' | '));
  const role1 = plain(p.w.jisuDb.sync.role());
  assert.deepEqual(role1, { all: false, zone: 'outbound' }, '게이트 작업자 권한 계산이 다르다: ' + JSON.stringify(role1));
  const units1 = plain(p.w.jisuDb.sync.units());
  assert.ok(units1.includes('jisu-commands-v1@outbound'), '홈 구역 묶음 누락: ' + units1.join(','));
  assert.ok(units1.includes('jisu-commands-v1@inbound'), '활성 임시 패스 구역(inbound) 묶음이 동기화 유닛에 없다: ' + units1.join(','));
  assert.ok(units1.includes('jisu-inbound-records-v1@inbound'), '활성 임시 패스 구역(whole 키) 묶음 누락');
  assert.equal(units1.includes('jisu-commands-v1@pitch'), false, '패스 대상이 아닌 구역 묶음이 들어 있다');
  assert.equal(units1.includes('jisu-schedule-v1@_admin'), false, '_admin 묶음이 들어 있다');
  quietWindow.stop(p.w);

  /* (2) 만료된 패스 → inbound 빠짐 */
  p = await load({
    claims, gate: true, worker, wait: 1600,
    storage: {
      'jisu-sync-mode': 'v2',
      'jisu-temp-zone-passes-v1': { [SK]: { u_out1: Object.assign({}, good, { expiresAt: Date.now() - 1000 }) } }
    }
  });
  assert.deepEqual(p.errors, [], p.errors.join(' | '));
  let units2 = plain(p.w.jisuDb.sync.units());
  assert.ok(units2.includes('jisu-commands-v1@outbound'));
  assert.equal(units2.includes('jisu-commands-v1@inbound'), false, '만료 패스인데 inbound 묶음이 들어 있다');
  quietWindow.stop(p.w);

  /* (3) 패스 없음 → 홈 구역만 */
  p = await load({ claims, gate: true, worker, wait: 1600, storage: { 'jisu-sync-mode': 'v2' } });
  assert.deepEqual(p.errors, [], p.errors.join(' | '));
  const units3 = plain(p.w.jisuDb.sync.units());
  assert.ok(units3.includes('jisu-commands-v1@outbound'));
  assert.equal(units3.includes('jisu-commands-v1@inbound'), false, '패스 없는데 inbound 묶음이 들어 있다');
  quietWindow.stop(p.w);
});

/* ───────── ⑨ RTDB 서버 패스 → 기기 캐시 반영 + window.jisuActiveTempPass (jsdom) ───────── */
test('⑨ 서버(temp_zone_passes) 패스를 받으면 기기 캐시에 남고 jisuActiveTempPass 로 조회된다', async () => {
  const good = { workerKey: 'u_out1', fromZone: 'outbound', toZone: 'inbound', mode: 'support', grantedBy: 'JISU', grantedAt: Date.now(), expiresAt: Date.now() + 3600000, active: true };
  const p = await load({
    worker: { key: 'u_out1', name: '김출고', zone: 'outbound' }, wait: 1300,
    server: { ['jisu/temp_zone_passes/' + SK + '/u_out1']: good }
  });
  const w = p.w;
  assert.deepEqual(p.errors, [], p.errors.join(' | '));
  assert.equal(typeof w.jisuActiveTempPass, 'function', 'jisuActiveTempPass 공개 없음');
  const ap = plain(w.jisuActiveTempPass('u_out1'));
  assert.ok(ap && ap.toZone === 'inbound' && ap.active === true, 'jisuActiveTempPass 가 서버 패스를 돌려주지 않는다: ' + JSON.stringify(ap));
  const cache = JSON.parse(w.localStorage.getItem('jisu-temp-zone-passes-v1') || '{}');
  const cached = (cache[SK] || {}).u_out1;
  assert.ok(cached && cached.toZone === 'inbound' && cached.expiresAt === good.expiresAt, '서버 패스가 기기 캐시에 남지 않았다: ' + JSON.stringify(cache));
  /* 역할이 관리자(all) 가 아닌 일반 작업자 화면이어도(CSS 상 ?zone=) 패스는 그대로 보인다 */
  assert.equal(w.jisuActiveTempPass('nope'), null);
  quietWindow.stop(w);
  /* 만료된 서버 패스는 캐시에 남아도 돌려주지 않는다 */
  const p2 = await load({
    worker: { key: 'u_out1', name: '김출고', zone: 'outbound' }, wait: 1300,
    server: { ['jisu/temp_zone_passes/' + SK + '/u_out1']: Object.assign({}, good, { expiresAt: Date.now() - 1 }) }
  });
  assert.equal(p2.w.jisuActiveTempPass('u_out1'), null, '만료된 패스를 돌려줬다');
  quietWindow.stop(p2.w);
});
