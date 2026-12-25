// 실행: NODE_PATH=node_modules node tests/jisu-shift-tbm-status-push-20261225.test.js
// 2026-12-25 POSCO-M 묶음 검증
//  ① 4조 2교대 기본 패턴 주주휴휴야야 (라벨 순서·6일 순환·기존 저장 설정 존중·기본값 검증)
//  ② 관리자 ?zone= 구독 보호 — 관리자/기존 master 기기의 push_subs zone·role 이 구역으로 덮이지 않음
//  ③ TBM 주·월간 서명 현황 — 고정 명단 대비 최근 7일/이번 달 집계 · 일자별/조별 누락 · 미서명자 이름 · DB 추가 쓰기 0
//  ④ .github/workflows/jisu-schedule.yml 시크릿 env 2줄
// jsdom + 가짜 Firebase. 운영 DB·네트워크·푸시로 나가지 않는다.
const fs = require('fs');
const path = require('path');
const vm = require('vm');
const assert = require('assert/strict');
const { test, afterEach } = require('node:test');
const { JSDOM, VirtualConsole, ResourceLoader } = require('jsdom');
require('./integration/late-noise');
const { makeFakeFirebase } = require('./integration/fakefb');

const ROOT = path.join(__dirname, '..');
const INDEX = fs.readFileSync(path.join(ROOT, 'JISU', 'index.html'), 'utf8');
const GATE = fs.readFileSync(path.join(ROOT, 'JISU', 'login-gate.js'), 'utf8');
const KPI_HTML = fs.readFileSync(path.join(ROOT, 'JISU', 'admin-kpi-kakao.html'), 'utf8');
const NOTIFY_CORE = fs.readFileSync(path.join(ROOT, 'lib', 'jisu-notify-core.js'), 'utf8');
const YML = fs.readFileSync(path.join(ROOT, '.github', 'workflows', 'jisu-schedule.yml'), 'utf8');
const sleep = ms => new Promise(r => setTimeout(r, ms));

const PNG = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==';
const ADMIN_SESSION = { role: 'dev', id: '7777', sid: 'qa_bundle_1', device: 'desktop', at: 1 };

const opened = [];
if (typeof afterEach === 'function') afterEach(async () => {
  opened.forEach(w => { try { w.__jisuClosed = true; } catch (_) { } });
  opened.forEach(w => { try { (w.__jisuTimers || new Set()).forEach(id => { try { w.clearTimeout(id); w.clearInterval(id); } catch (_) { } }); } catch (_) { } });
  await sleep(100);
});
if (typeof test.after === 'function') test.after(async () => {
  opened.forEach(w => { try { w.__jisuClosed = true; } catch (_) { } });
  await sleep(300);
  opened.forEach(w => { try { w.close(); } catch (_) { } });
  await sleep(80);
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
      if (!opt.deferFirebase) w.firebase = fake.firebase;
      if (opt.fixedNow != null) {
        const RealDate = w.Date;
        const fixedMs = new RealDate(opt.fixedNow).getTime();
        function FrozenDate(...args) {
          if (!(this instanceof FrozenDate)) return new RealDate(fixedMs).toString();
          if (args.length === 0) return new RealDate(fixedMs);
          return new RealDate(...args);
        }
        FrozenDate.prototype = RealDate.prototype;
        FrozenDate.now = () => fixedMs;
        FrozenDate.parse = RealDate.parse;
        FrozenDate.UTC = RealDate.UTC;
        w.Date = FrozenDate;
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
        if (opt.shiftConfig) w.localStorage.setItem('jisu-shift-config-v1', JSON.stringify(opt.shiftConfig));
        if (opt.roster) w.localStorage.setItem('jisu-tbm-roster-v1', JSON.stringify(opt.roster));
        if (opt.logs) w.localStorage.setItem('jisu-tbm-logs-v1', JSON.stringify(opt.logs));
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

/* ── ① 4조 2교대 기본 패턴 주주휴휴야야 ─────────────────────────────────── */
test('① 기본 패턴 주주휴휴야야 — 라벨 순서·기본 설정·기존 저장 설정 존중·하드코딩 문구 정리', async () => {
  assert.ok(INDEX.includes("var SHIFT_STATE_LABELS = ['주1', '주2', '휴1', '휴2', '야1', '야2'];"), 'SHIFT_STATE_LABELS 순서가 주주휴휴야야와 다르다');
  assert.ok(INDEX.includes("var DEFAULT_SHIFT_CONFIG = { pattern: '주주휴휴야야', anchorDate: '2026-12-21', offsets: { '1조': 0, '2조': 2, '3조': 4, '4조': 5 } };"), 'DEFAULT_SHIFT_CONFIG 기본 패턴이 주주휴휴야야가 아니다');
  ['JISU/index.html', 'JISU/login-gate.js', 'JISU/admin-kpi-kakao.html', 'lib/jisu-notify-core.js'].forEach(f => {
    const src = fs.readFileSync(path.join(ROOT, f), 'utf8');
    assert.ok(!src.includes('주주야야휴휴'), f + ' 에 옛 패턴(주주야야휴휴) 문구가 남아 있다');
  });
  assert.ok(KPI_HTML.includes("const SHIFT_DEFAULT = { pattern: '주주휴휴야야'"), 'KPI 페이지 기본 패턴이 다르다');
  assert.ok(NOTIFY_CORE.includes("pattern: '주주휴휴야야'"), 'notify-core 기본 패턴이 다르다');
  assert.ok(GATE.includes('주주휴휴야야'), 'login-gate 안내 문구가 갱신되지 않았다');

  /* 저장된 설정이 없으면 기본값 주주휴휴야야 + 6일 순환 계산 */
  const a = await load({ admin: true });
  const SH1 = a.w.JISU_SHIFT;
  assert.equal(SH1.DEFAULT_CONFIG.pattern, '주주휴휴야야');
  assert.deepEqual(Array.from(SH1.STATE_LABELS), ['주1', '주2', '휴1', '휴2', '야1', '야2']);
  const cfg1 = SH1.getConfig();
  assert.equal(cfg1.pattern, '주주휴휴야야');
  assert.deepEqual(['2026-12-21', '2026-12-22', '2026-12-23', '2026-12-24', '2026-12-25', '2026-12-26'].map(d => SH1.stateAt(cfg1, '1조', d).label),
    ['주1', '주2', '휴1', '휴2', '야1', '야2']);
  assert.equal(SH1.stateAt(cfg1, '3조', '2026-12-21').label, '야1');
  assert.equal(SH1.stateAt(cfg1, '4조', '2026-12-21').label, '야2');

  /* 기존 localStorage 설정(옛 패턴)은 그대로 존중 */
  const b = await load({ admin: true, shiftConfig: { pattern: '주주야야휴휴', anchorDate: '2026-12-21', offsets: { '1조': 0, '2조': 2, '3조': 4, '4조': 5 } } });
  const SH2 = b.w.JISU_SHIFT;
  assert.equal(SH2.getConfig().pattern, '주주야야휴휴', '기존 저장 설정의 패턴을 덮어썼다');
  assert.equal(SH2.stateAt(SH2.getConfig(), '2조', '2026-12-21').label, '야1');
  assert.deepEqual(Array.from(SH2.STATE_LABELS), ['주1', '주2', '휴1', '휴2', '야1', '야2']);
  assert.deepEqual(a.errors.filter(e => !/firebase|auth/i.test(e)), []);
  assert.deepEqual(b.errors.filter(e => !/firebase|auth/i.test(e)), []);
});

/* ── ② 관리자 ?zone= 구독 보호 ──────────────────────────────────────────── */
test('② 관리자·기존 master 기기 ?zone= 구독 보호 — jisuPushSubTarget + jisuEnsureWebPushSub PUT payload', async () => {
  const { w, errors } = await load({ admin: true, url: 'https://jisu.test/POSCO-M/JISU/index.html?zone=production-e' });
  const T = w.jisuPushSubTarget;
  assert.equal(typeof T, 'function', 'jisuPushSubTarget 이 없다');

  const plain = o => JSON.parse(JSON.stringify(o));
  /* 관리자(claims role admin)는 ?zone= 과 무관하게 master('*') · role admin */
  let r = T({ urlZone: 'production-e', claims: { role: 'admin', approved: true }, prev: { zone: 'production-e' } });
  assert.deepEqual(plain(r), { zone: '*', role: 'admin', keepMaster: true });
  /* 기존 값이 master 면 master 유지 */
  r = T({ urlZone: 'production-e', claims: { role: 'admin' }, prev: { zone: 'master' } });
  assert.equal(r.zone, 'master'); assert.equal(r.keepMaster, true);
  /* 로컬 dev 세션(claims 없음)도 master · role dev */
  r = T({ urlZone: 'inbound', claims: {}, localRole: 'dev', prev: null });
  assert.deepEqual(plain(r), { zone: '*', role: 'dev', keepMaster: true });
  /* 이미 master('*'/'master')로 구독된 기기는(비관리자여도) 구역으로 덮지 않는다 */
  r = T({ urlZone: 'outbound', claims: { role: 'worker', zone: 'inbound' }, prev: { zone: '*', role: 'master' } });
  assert.equal(r.zone, '*'); assert.equal(r.keepMaster, true);
  r = T({ urlZone: 'outbound', claims: {}, prev: { zone: 'master' } });
  assert.equal(r.zone, 'master'); assert.equal(r.keepMaster, true);
  /* 일반 작업자는 자기 구역만 (?zone= 무시) */
  r = T({ urlZone: 'outbound', claims: { role: 'worker', zone: 'inbound' }, prev: null });
  assert.deepEqual(plain(r), { zone: 'inbound', role: 'worker', keepMaster: false });
  /* 비로그인은 기존처럼 URL ?zone= 값 */
  r = T({ urlZone: 'pitch', claims: {}, prev: null });
  assert.deepEqual(plain(r), { zone: 'pitch', role: '', keepMaster: false });

  /* 실제 구독 함수 — GET(기존 레코드) 뒤 PUT payload 의 zone/role 확인 */
  function stubPush(swSub) {
    w.Notification = { permission: 'granted' };
    w.PushManager = function () { };
    Object.defineProperty(w.navigator, 'serviceWorker', {
      configurable: true,
      value: {
        getRegistration: async () => ({
          pushManager: {
            getSubscription: async () => (swSub ? { toJSON: () => swSub } : null),
            subscribe: async () => ({ toJSON: () => swSub })
          }
        }),
        register: async () => ({}),
        ready: Promise.resolve()
      }
    });
  }
  const SUB = { endpoint: 'https://push.example/abc', keys: { p256dh: 'x', auth: 'y' } };
  const calls = [];
  w.fetch = async (url, opts) => {
    calls.push({ url: String(url), method: (opts && opts.method) || 'GET', body: opts && opts.body });
    if ((opts && opts.method) === 'GET') return { ok: true, status: 200, json: async () => ({ zone: 'production-e', at: 1 }) };
    return { ok: true, status: 200, json: async () => ({}) };
  };
  stubPush(SUB);
  w.jisuAuthInfo = async () => ({ token: 'tok-admin', claims: { role: 'admin', approved: true } });
  w.JISU_LOGIN = Object.assign({}, w.JISU_LOGIN, { adminSession: () => ({ role: 'dev', id: '7777' }) });
  let res = await w.jisuEnsureWebPushSub();
  assert.ok(res && res.ok, '관리자 구독 실패: ' + JSON.stringify(res));
  let puts = calls.filter(c => c.method === 'PUT');
  assert.equal(puts.length, 1, 'PUT 이 1회가 아니다');
  let body = JSON.parse(puts[0].body || '{}');
  assert.equal(body.zone, '*', '관리자가 ?zone= 화면에서 구독하면 zone 이 * 가 아니다');
  assert.equal(body.role, 'admin', '관리자 구독 role 이 admin 이 아니다');
  assert.ok(/tok-admin/.test(puts[0].url), 'PUT 에 auth 토큰이 붙지 않았다');
  assert.ok(calls.some(c => c.method === 'GET'), '기존 구독 레코드 GET 확인이 없다');

  /* 작업자(claims zone inbound) — ?zone=outbound 여도 자기 구역 inbound 로 저장 */
  calls.length = 0;
  w.fetch = async (url, opts) => {
    calls.push({ url: String(url), method: (opts && opts.method) || 'GET', body: opts && opts.body });
    if ((opts && opts.method) === 'GET') return { ok: false, status: 403, json: async () => ({ error: 'Permission denied' }) };
    return { ok: true, status: 200, json: async () => ({}) };
  };
  w.jisuAuthInfo = async () => ({ token: 'tok-worker', claims: { role: 'worker', approved: true, zone: 'inbound' } });
  w.JISU_LOGIN = Object.assign({}, w.JISU_LOGIN, { adminSession: () => null });
  res = await w.jisuEnsureWebPushSub();
  assert.ok(res && res.ok);
  puts = calls.filter(c => c.method === 'PUT');
  body = JSON.parse(puts[0].body || '{}');
  assert.equal(body.zone, 'inbound', '작업자 구독 zone 이 자기 구역이 아니다');
  assert.equal(body.role, 'worker');
  assert.deepEqual(errors.filter(e => !/firebase|auth/i.test(e)), []);
});

/* ── ③ TBM 주·월간 서명 현황 ───────────────────────────────────────────── */
function recOf(date, shift, crew, names) {
  return {
    key: date + '_' + shift + '_' + crew, shiftDate: date, shift, crew, part: 'all', dept: '한성',
    updatedAt: 1000,
    attendees: names.map((nm, i) => ({ name: nm, sig: PNG, at: 1000, atText: '08:10', uid: 'w', slot: i }))
  };
}

test('③ TBM 서명 현황 — 최근 7일/이번 달 완료율·조별 누락·일자별 미서명자 이름 · 읽기 전용(DB 쓰기 0) · UI 동작', async () => {
  const ROSTER = {
    '1조': { names: ['김민서', '박지수'], updatedAt: 1 },
    '2조': { names: ['이조일', '이조이'], updatedAt: 1 },
    '3조': { names: ['최현수', '정하늘'], updatedAt: 1 },
    '4조': { names: ['한서준', '오지훈'], updatedAt: 1 }
  };
  const LOGS = {};
  const add = (date, shift, crew, names) => { const r = recOf(date, shift, crew, names); LOGS[r.key] = r; };
  /* 1조 (근무: 12-19야, 12-20야, 12-21주, 12-22주) — 전부 완료 */
  add('2026-12-19', 'night', '1조', ['김민서', '박지수']);
  add('2026-12-20', 'night', '1조', ['김민서', '박지수']);
  add('2026-12-21', 'day', '1조', ['김민서', '박지수']);
  add('2026-12-22', 'day', '1조', ['김민서', '박지수']);
  /* 2조 (12-17야, 12-18야, 12-19주, 12-20주) — 12-19주 1명만, 12-20주 기록 없음 */
  add('2026-12-17', 'night', '2조', ['이조일', '이조이']);
  add('2026-12-18', 'night', '2조', ['이조일', '이조이']);
  add('2026-12-19', 'day', '2조', ['이조일']);
  /* 3조 (12-17주, 12-18주, 12-21야, 12-22야, 12-23주) — 12-17주 1명만, 12-23주 완료 */
  add('2026-12-17', 'day', '3조', ['최현수']);
  add('2026-12-23', 'day', '3조', ['최현수', '정하늘']);
  /* 4조 (12-17주, 12-20야, 12-21야, 12-22주, 12-23주) — 기록 없음 */

  const FIXED = new Date('2026-12-23T10:00:00+09:00').getTime();   /* 12-23 주간(08~18시) */
  const CFG = { pattern: '주주휴휴야야', anchorDate: '2026-12-21', offsets: { '1조': 0, '2조': 2, '3조': 4, '4조': 5 } };
  const { w, d, errors, fake } = await load({ admin: true, fixedNow: FIXED, shiftConfig: CFG, roster: ROSTER, logs: LOGS });
  assert.ok(w.JISU_TBM, 'JISU_TBM API 가 없다');

  const wk = w.JISU_TBM.statusData('week', new Date('2026-12-23T10:00:00+09:00'));
  assert.equal(wk.start, '2026-12-17');
  assert.equal(wk.end, '2026-12-23');
  assert.equal(wk.dueShifts, 18, '최근 7일 대상 교대 수가 다르다: ' + wk.dueShifts);
  assert.equal(wk.totalSlots, 36, '대상 명분(2명×18교대)이 다르다');
  assert.equal(wk.signedSlots, 16, '서명 명분이 다르다: ' + wk.signedSlots);
  assert.equal(wk.rate, 44.4, '완료율이 다르다: ' + wk.rate);
  assert.equal(wk.incompleteShifts, 11, '미완료 교대 수가 다르다: ' + wk.incompleteShifts);
  assert.equal(wk.missing.length, 11, '일자별 미서명자 건수가 다르다: ' + wk.missing.length);

  const c1 = wk.crews.find(c => c.crew === '1조');
  const c2 = wk.crews.find(c => c.crew === '2조');
  const c3 = wk.crews.find(c => c.crew === '3조');
  const c4 = wk.crews.find(c => c.crew === '4조');
  assert.deepEqual([c1.shifts, c1.signed, c1.total, c1.missing], [4, 8, 8, 0]);
  assert.deepEqual([c2.shifts, c2.signed, c2.total, c2.missing], [4, 5, 8, 3]);
  assert.deepEqual([c3.shifts, c3.signed, c3.total, c3.missing], [5, 3, 10, 7]);
  assert.deepEqual([c4.shifts, c4.signed, c4.total, c4.missing], [5, 0, 10, 10]);
  assert.equal(c1.roster, 2); assert.equal(c3.roster, 2);

  /* 일자별/조별 누락 · 미서명자 이름 · 기록 없음 구분 */
  const m17 = wk.missing.find(m => m.date === '2026-12-17' && m.crew === '3조');
  assert.ok(m17, '12-17 3조 누락이 없다');
  assert.equal(m17.shift, 'day'); assert.deepEqual(Array.from(m17.names), ['정하늘']); assert.equal(m17.noRecord, false);
  const m18 = wk.missing.find(m => m.date === '2026-12-18' && m.crew === '3조');
  assert.ok(m18 && m18.noRecord === true && m18.names.join(',') === '최현수,정하늘', '기록 없음 항목이 바르지 않다: ' + JSON.stringify(m18));
  /* 오늘(12-23 주간) 야간 교대는 아직 시작 전 — 2조 야1(12-23 야간)은 대상 아님 */
  assert.ok(!wk.missing.some(m => m.date === '2026-12-23' && m.shift === 'night' && m.crew === '2조'), '아직 시작 전인 오늘 야간 교대가 누락으로 잡혔다');
  assert.ok(!wk.missing.some(m => m.date === '2026-12-23' && m.crew === '1조' && m.shift === 'night'), '휴무 조가 대상에 들어갔다');
  /* 최신 날짜가 먼저 정렬 */
  assert.ok(wk.missing[0].date >= wk.missing[wk.missing.length - 1].date, '미서명자 목록이 최신순이 아니다');

  /* 이번 달 — 12-01 ~ 12-23, 같은 캐시로 집계(서명 16명분 유지) */
  const mo = w.JISU_TBM.statusData('month', new Date('2026-12-23T10:00:00+09:00'));
  assert.equal(mo.start, '2026-12-01');
  assert.equal(mo.end, '2026-12-23');
  assert.ok(mo.dueShifts > 18, '이번 달 대상 교대가 최근 7일보다 많아야 한다: ' + mo.dueShifts);
  assert.equal(mo.totalSlots, mo.dueShifts * 2);
  assert.equal(mo.signedSlots, 16);
  assert.ok(mo.missing.every(m => m.date >= '2026-12-01'), '이번 달 범위 밖 누락이 있다');

  /* UI — 현황 버튼 → 패널 · 조별 표 4행 · 미서명자 11건 · 기간 탭 · 닫기 · DB 추가 쓰기 0 */
  w.JISU_TBM.open({ shiftDate: '2026-12-23', shift: 'day', crew: '3조' });
  await sleep(120);
  const statusBtn = d.getElementById('tbmStatusBtn');
  assert.ok(statusBtn && statusBtn.textContent.trim() === '현황', 'TBM 툴바 현황 버튼이 없다');
  const logLen = fake.state.log.length;
  statusBtn.dispatchEvent(new w.MouseEvent('click', { bubbles: true, cancelable: true }));
  await sleep(60);
  const st = d.getElementById('tbmStatus');
  assert.equal(st.hidden, false, '현황 패널이 열리지 않았다');
  assert.equal(st.getAttribute('data-period'), 'week');
  assert.equal(d.querySelectorAll('#tbmStatusBody .tbm-status-table tbody tr').length, 4, '조별 현황 4행이 아니다');
  assert.equal(d.querySelectorAll('#tbmStatusBody .tbm-status-miss').length, 11, '미서명자 목록 건수가 다르다');
  const row3 = d.querySelector('#tbmStatusBody tr[data-tbm-status-crew="3조"]');
  assert.ok(row3 && row3.textContent.includes('3/10') && row3.textContent.includes('7명분'), '3조 행 표시가 다르다: ' + (row3 && row3.textContent));
  assert.ok(d.getElementById('tbmStatusBody').textContent.includes('44.4%'), '완료율 표시가 없다');
  assert.ok(d.getElementById('tbmStatusBody').textContent.includes('정하늘'), '미서명자 이름이 없다');
  assert.ok(d.getElementById('tbmStatusBody').textContent.includes('기록 없음'), '기록 없음 표시가 없다');
  /* 기간 탭 → 이번 달 */
  d.querySelector('#tbmStatus [data-tbm-status-period="month"]').dispatchEvent(new w.MouseEvent('click', { bubbles: true, cancelable: true }));
  await sleep(50);
  assert.equal(st.getAttribute('data-period'), 'month');
  assert.ok(d.getElementById('tbmStatusSub').textContent.includes('2026-12-01'), '월간 범위 표시가 없다');
  /* 닫기 */
  d.querySelector('#tbmStatus .tbm-pad-x').dispatchEvent(new w.MouseEvent('click', { bubbles: true, cancelable: true }));
  await sleep(40);
  assert.equal(st.hidden, true, '현황 패널이 닫히지 않았다');
  /* 읽기 전용 — 열기/탭/닫기 동안 TBM 관련 RTDB 쓰기 0 (다른 배경 동기화는 제외) */
  const writes = fake.state.log.slice(logLen).filter(x => /tbm/.test(String(x.path || '')) && (x.op === 'set' || x.op === 'update' || x.op === 'tx'));
  assert.deepEqual(writes, [], '현황 패널이 TBM RTDB 에 쓰기를 했다: ' + JSON.stringify(writes));
  /* 현황 집계 함수 구간에 DB 쓰기 코드가 없다(정적) */
  const s0 = INDEX.indexOf('function buildTbmStatusData(');
  const s1 = INDEX.indexOf('function openStatusPanel()', s0);
  const statusSrc = INDEX.slice(s0, s1);
  assert.ok(statusSrc.length > 500 && !/db\.ref\(|remoteWrite|\.set\(/.test(statusSrc), '현황 집계 코드에 DB 쓰기 경로가 섞여 있다');
  assert.deepEqual(errors.filter(e => !/firebase|auth/i.test(e)), []);
});

/* ── ④ 워크플로 시크릿 env + TBM 현황 정적 요건 ────────────────────────── */
test('④ jisu-schedule.yml 시크릿 env 2줄(또는 적용 대기 패치) + TBM 현황 크림 테마/인쇄 숨김/스타일 균형', () => {
  assert.match(YML, /FIREBASE_SERVICE_ACCOUNT_JSON:\s*\$\{\{\s*secrets\.FIREBASE_SERVICE_ACCOUNT_JSON\s*\}\}/, '기존 서비스 계정 env 가 사라졌다');
  const ymlHasPush = /JISU_PUSH_AUTH_TOKEN:\s*\$\{\{\s*secrets\.JISU_PUSH_AUTH_TOKEN\s*\}\}/.test(YML);
  const ymlHasNtfy = /JISU_NTFY_PREFIX:\s*\$\{\{\s*secrets\.JISU_NTFY_PREFIX\s*\}\}/.test(YML);
  if (ymlHasPush && ymlHasNtfy) {
    /* env 블록 안에 두 줄이 함께 있어야 한다 */
    const envBlock = /예약 반영 실행[\s\S]*?env:\s*\n([\s\S]*?)run:/.exec(YML);
    assert.ok(envBlock, '예약 반영 실행 step env 블록을 찾지 못했다');
    assert.ok(/JISU_PUSH_AUTH_TOKEN:/.test(envBlock[1]) && /JISU_NTFY_PREFIX:/.test(envBlock[1]), 'env 블록에 시크릿 두 줄이 함께 있지 않다');
  } else {
    /* Pickle GitHub App 에 workflows 권한이 없으면 .github/workflows 푸시가 거절된다 → 같은 변경의 적용 대기 패치 확인 */
    const patch = fs.readFileSync(path.join(ROOT, 'work', 'jisu-schedule-secrets-workflow-20261222.patch'), 'utf8');
    assert.ok(patch.includes('+          JISU_PUSH_AUTH_TOKEN: ${{ secrets.JISU_PUSH_AUTH_TOKEN }}'), '패치에 JISU_PUSH_AUTH_TOKEN env 가 없다');
    assert.ok(patch.includes('+          JISU_NTFY_PREFIX: ${{ secrets.JISU_NTFY_PREFIX }}'), '패치에 JISU_NTFY_PREFIX env 가 없다');
  }

  /* TBM 현황 패널 — 크림 테마 토큰·인쇄 숨김·툴바 버튼·스타일 균형 */
  assert.ok(INDEX.includes('id="tbmStatusBtn"'), '현황 버튼이 없다');
  assert.ok(INDEX.includes('id="tbmStatus"') && INDEX.includes('id="tbmStatusBody"'), '현황 패널 마크업이 없다');
  assert.ok(INDEX.includes('#tbmStatus[hidden]{display:none !important;}'), '현황 패널 hidden 규칙이 없다');
  const tbmCss = (INDEX.match(/<style id="jisu-tbm-css">([\s\S]*?)<\/style>/) || [])[1] || '';
  assert.ok(tbmCss.includes('#tbmStatus .tbm-status-sheet{') && tbmCss.includes('background-color:#faf7e6') && tbmCss.includes('linear-gradient(180deg,#faf7e6 0%,#f9f8e6 100%)'), '현황 패널 크림 배경이 없다');
  assert.ok(tbmCss.includes('#tbmStatus .tbm-status-table{') && tbmCss.includes('background:#ffffff') && tbmCss.includes('color:#1f1d1a'), '현황 패널 흰 표면/검정 글자가 없다');
  assert.ok(tbmCss.includes('#tbmStatus .tbm-status-tab[aria-selected="true"]{background:#DEFF3B;'), '현황 선택 탭 #DEFF3B 강조가 없다');
  assert.ok(INDEX.includes('@media print{body.tbm-printing > #tbmStatus{display:none !important;}}'), '현황 패널 A4 인쇄 숨김이 없다');
  /* 인라인 스크립트 문법 + <style> 균형 (전체) */
  const scripts = INDEX.match(/<script(?![^>]*\bsrc=)[^>]*>[\s\S]*?<\/script>/g) || [];
  scripts.forEach((s, i) => {
    const code = s.replace(/^<script[^>]*>/, '').replace(/<\/script>$/, '');
    assert.doesNotThrow(() => new vm.Script(code), '인라인 스크립트 문법 오류 #' + i);
  });
  assert.equal((INDEX.match(/<style\b/g) || []).length, (INDEX.match(/<\/style>/g) || []).length, '<style> 태그 균형 불일치');
  /* 옛 미사용 QA 스크립트 정리 */
  assert.equal(fs.existsSync(path.join(ROOT, 'work', 'brush_torn_preview_20261220.py')), false);
  assert.equal(fs.existsSync(path.join(ROOT, 'work', 'tbm_order_save_fixed_qa_20261223.py')), false);
});
