// 실행: NODE_PATH=/workspace/repos/POSCO-M/node_modules node --test tests/four-crew-shift-20261221.test.js
// 2026-12-21 POSCO-M — 4조 2교대(주주휴휴야야 · 08:00/18:00) 편성 엔진 · 작업자 소속 조 · 근무조 자동 표시 · 기록 자동 태깅
//   · 편성 엔진(DEFAULT_SHIFT_CONFIG: pattern '주주휴휴야야', anchorDate '2026-12-21', offsets 1조0/2조2/3조4/4조5)
//   · KST 08/18시 교대 경계 · 00~08시는 전날 교대일 · 6일 주기 순환
//   · 관리자 #jgAdmin: 작업자 소속 조 변경 + 4조 2교대 탭(오늘 기준 상태 선택 → anchorDate/offsets 재계산)
//   · zoneWorkers/zoneHeroRepWorker: 현재 교대에 맞는 조만 표시 · 미지정 기존 작업자/임시 패스 호환
//   · 작업 등록/완료/이월 기록에 소속 조 자동 기록 → 보고서 4조 2교대 집계
// jsdom + 가짜 Firebase. 운영 DB·네트워크·푸시로 나가지 않는다.
const fs = require('fs');
const path = require('path');
const assert = require('assert/strict');
const { test, afterEach } = require('node:test');
const { JSDOM, VirtualConsole, ResourceLoader } = require('jsdom');
require('./integration/late-noise');
const { makeFakeFirebase } = require('./integration/fakefb');

const ROOT = path.join(__dirname, '..');
const INDEX = fs.readFileSync(path.join(ROOT, 'JISU', 'index.html'), 'utf8');
const GATE = fs.readFileSync(path.join(ROOT, 'JISU', 'login-gate.js'), 'utf8');
const RULES = JSON.parse(fs.readFileSync(path.join(ROOT, 'database.rules.json'), 'utf8'));
const sleep = ms => new Promise(r => setTimeout(r, ms));

const opened = [];
if (typeof afterEach === 'function') afterEach(async () => {
  /* 창은 파일 끝(test.after)에서 닫는다 — 각 테스트가 끝나면 그 창의 남은 타이머만 멈춘다(기존 테스트와 같은 방식) */
  opened.forEach(w => { try { w.__jisuClosed = true; } catch (_) { } });
  opened.forEach(w => { try { (w.__jisuTimers || new Set()).forEach(id => { try { w.clearTimeout(id); w.clearInterval(id); } catch (_) { } }); } catch (_) { } });
  await sleep(120);
});
if (typeof test.after === 'function') test.after(async () => {
  opened.forEach(w => { try { w.__jisuClosed = true; } catch (_) { } });
  opened.forEach(w => { try { (w.__jisuTimers || new Set()).forEach(id => { try { w.clearTimeout(id); w.clearInterval(id); } catch (_) { } }); } catch (_) { } });
  await sleep(500);
  opened.forEach(w => { try { w.close(); } catch (_) { } });
  await sleep(120);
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

const PHOTO_A = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==';
const PHOTO_B = 'data:image/jpeg;base64,/9j/4AAQSkZJRgABAQAAAQABAAD/2wBDAA==';
const PHOTO_C = 'data:image/webp;base64,UklGRh4AAABXRUJQVlA4TBEAAAAvAAAAAAfQ//73v/+BiOh/AAA=';
const ADMIN_SESSION = { role: 'dev', id: '7777', sid: 'qa_shift_crew_1', device: 'desktop', at: 1 };

function kstParts(d) {
  const x = new Date((d || new Date()).getTime() + 9 * 3600 * 1000);
  const p2 = n => String(n).padStart(2, '0');
  return { y: x.getUTCFullYear(), m: p2(x.getUTCMonth() + 1), d: p2(x.getUTCDate()), hh: x.getUTCHours(), ymd: x.getUTCFullYear() + '-' + p2(x.getUTCMonth() + 1) + '-' + p2(x.getUTCDate()) };
}
function addDays(ymd, n) { const d = new Date(Date.parse(ymd + 'T00:00:00Z') + n * 86400000); const p2 = x => String(x).padStart(2, '0'); return d.getUTCFullYear() + '-' + p2(d.getUTCMonth() + 1) + '-' + p2(d.getUTCDate()); }
function curShiftCtx(now) {
  const p = kstParts(now || FIXED_NOW);
  if (p.hh < 8) return { shiftDate: addDays(p.ymd, -1), shift: 'night', today: p.ymd };
  if (p.hh < 18) return { shiftDate: p.ymd, shift: 'day', today: p.ymd };
  return { shiftDate: p.ymd, shift: 'night', today: p.ymd };
}
/* 2026-12-25 — 현재 날짜·시각에 따라 결과가 흔들리지 않게 기준 시각을 고정한다(2026-12-21 10:00 KST = 주간). */
const FIXED_NOW = new Date('2026-12-21T10:00:00+09:00');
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
      w.fetch = () => Promise.resolve({ ok: true, status: 200, json: () => Promise.resolve({}), text: () => Promise.resolve('') });
      try {
        w.localStorage.setItem('jisu-auto-excel-shift', '2026-12-21-am');
        if (opt.admin) w.localStorage.setItem('jisu-admin-session-v1', JSON.stringify(opt.admin === true ? ADMIN_SESSION : opt.admin));
        if (opt.worker) w.localStorage.setItem('jisu-worker-session-v1', JSON.stringify(opt.worker));
        if (opt.users) w.localStorage.setItem('jisu-auth-users-v1', JSON.stringify(opt.users));
        if (opt.passes) w.localStorage.setItem('jisu-temp-zone-passes-v1', JSON.stringify(opt.passes));
        if (opt.shiftConfig) w.localStorage.setItem('jisu-shift-config-v1', JSON.stringify(opt.shiftConfig));
        if (opt.userName) w.localStorage.setItem('jisu-user', opt.userName);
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
  return { w: dom.window, errors, fake };
}

/* ── ① 정적 사양 ─────────────────────────────────────────────────────────── */
test('① 정적 — 편성 엔진(주주휴휴야야·08/18시·KST) · 관리자 UI · 가입 폼 소속 조 · 기록 자동 태깅 · RTDB 규칙', () => {
  assert.equal(RULES.rules.jisu.shift_config['.write'], "auth != null && auth.token.role === 'admin'");
  assert.ok(String(RULES.rules.jisu.shift_config['.read']).includes("auth != null"));

  const start = INDEX.indexOf('var SHIFT_CONFIG_KEY');
  assert.ok(start > 0, '4조 2교대 편성 엔진 블록이 없다');
  const eng = INDEX.slice(start, INDEX.indexOf('function canAccessZone(', start));
  [
    "var SHIFT_CONFIG_KEY = 'jisu-shift-config-v1';",
    "var SHIFT_CREWS = ['1조', '2조', '3조', '4조'];",
    "var SHIFT_STATE_LABELS = ['주1', '주2', '휴1', '휴2', '야1', '야2'];",
    "var DEFAULT_SHIFT_CONFIG = { pattern: '주주휴휴야야', anchorDate: '2026-12-21', offsets: { '1조': 0, '2조': 2, '3조': 4, '4조': 5 } };",
    'function shiftContext(nowDate)',
    'if (p.hh < 8) return { shiftDate: shiftDateAdd(today, -1), shift: \'night\'',
    'if (p.hh < 18) return { shiftDate: today, shift: \'day\'',
    'function shiftStateAt(config, crew, shiftDate)',
    'function shiftCrewStatus(crew, nowDate)',
    'var working = ctx.shift === \'day\' ? st.code === \'주\' : st.code === \'야\';',
    'function shiftWorkerOnDuty(u, nowDate)',
    'function shiftSaveFromTodayStates(states, nowDate, opts)',
    'anchorDate: ctx.shiftDate',
    "db.ref(ROOT + '/shift_config').set(norm)",
    "db.ref(ROOT + '/shift_config').on('value'",
    'function renderShiftCrewBadge(nowDate)'
  ].forEach(sig => assert.ok(eng.includes(sig), '편성 엔진 사양이 없다: ' + sig));
  assert.ok(INDEX.includes('window.JISU_SHIFT = {'), 'JISU_SHIFT 공개 API 가 없다');

  /* 근무조 필터 — zoneWorkers / zoneHeroRepWorker */
  assert.ok(INDEX.includes('if (!shiftWorkerOnDuty(u)) return;'), 'zoneWorkers 가 현재 교대 조만 표시하지 않는다');
  assert.ok(INDEX.includes('if (u && String(u.zone || \'\') === zoneKey && !shiftWorkerOnDuty(u, now)) return false;'), 'zoneHeroRepWorker 가 휴무·반대 교대 조를 제외하지 않는다');
  assert.ok(INDEX.includes("document.addEventListener('jisu-shift-config-changed'"), '관리자 조 설정 변경 즉시 갱신 리스너가 없다');
  assert.ok(INDEX.includes('try { shiftInitSync(); renderShiftCrewBadge(); } catch (_) {}'), 'initAll 에 편성 동기화·배지 갱신이 없다');
  assert.ok(INDEX.includes('<div id="shiftCrewBadge"'), '현재 근무조 배지 요소가 없다');

  /* 기록 자동 태깅 */
  assert.ok(INDEX.includes('const explicit=String((x&&x.crew)||\'\').match(/([1-4])\\s*조/);'), 'crewOf 가 명시 crew 필드를 우선하지 않는다');
  assert.ok(INDEX.includes("window.jisuAuthorBy=function()"), 'jisuAuthorBy 공용 태그 함수가 없다');
  assert.ok(INDEX.includes("window.jisuAuthorCrew=function()"), 'jisuAuthorCrew 공용 태그 함수가 없다');
  assert.ok(INDEX.includes("if(_ab)it.doneBy=_ab;if(_ac&&!it.crew)it.crew=_ac;"), '작업 완료 시 doneBy·crew 자동 기록이 없다');
  assert.ok(INDEX.includes("try{ const uc = (window.jisuAuthorCrew?window.jisuAuthorCrew():''); if(uc) rec.crew = uc; }catch(_){}"), '작업 등록 시 crew 자동 기록이 없다');

  /* login-gate: 가입 폼 소속 조 + 관리자 소속 조 변경 + 4조 2교대 탭 */
  [
    "var CREW_OPTS = ['1조', '2조', '3조', '4조'];",
    'id="jgEnrollCrew"',
    'function normCrew(v)',
    'crew: cr,',
    'crew: normCrew(u.crew),',
    "data-jg-crew=\"' + esc(key) + '\"",
    'function setUserCrew(key, crew)',
    'function shiftPanelHtml()',
    '4조 2교대 편성 · 오늘 기준',
    'data-jg-shift-opt="1"',
    'class="jg-shift-details"',
    "act === 'shift-save'",
    'SH.saveFromTodayStates(draft)'
  ].forEach(sig => assert.ok(GATE.includes(sig), 'login-gate 4조 2교대 사양이 없다: ' + sig));
});

/* ── ② 엔진 단위 계산 — KST 경계 · 주주휴휴야야 6일 순환 · 교대 일치 · 설정 재계산 · RTDB 동기화 ── */
test('② 편성 엔진 — KST 08/18시 경계, 00~08시 전날 야간, 6일 주기 순환, day→주/night→야 판정, 오늘 기준 재계산, RTDB 동기화', async () => {
  const { w, errors, fake } = await load({ admin: true });
  const SH = w.JISU_SHIFT;
  assert.ok(SH, 'window.JISU_SHIFT 공개 API 가 없다');
  const at = iso => new Date(iso);

  /* KST 경계: 07:59 → 전날 야간 / 08:00 → 당일 주간 / 17:59 → 당일 주간 / 18:00 → 당일 야간 */
  let c = SH.context(at('2026-12-20T22:59:00Z')); /* 2026-12-21 07:59 KST */
  assert.deepEqual([c.shiftDate, c.shift, c.today], ['2026-12-20', 'night', '2026-12-21']);
  c = SH.context(at('2026-12-20T23:00:00Z')); /* 2026-12-21 08:00 KST */
  assert.deepEqual([c.shiftDate, c.shift], ['2026-12-21', 'day']);
  c = SH.context(at('2026-12-21T08:59:00Z')); /* 17:59 KST */
  assert.deepEqual([c.shiftDate, c.shift], ['2026-12-21', 'day']);
  c = SH.context(at('2026-12-21T09:00:00Z')); /* 18:00 KST */
  assert.deepEqual([c.shiftDate, c.shift], ['2026-12-21', 'night']);
  c = SH.context(at('2026-12-21T14:59:00Z')); /* 23:59 KST */
  assert.deepEqual([c.shiftDate, c.shift], ['2026-12-21', 'night']);
  c = SH.context(at('2026-12-21T15:00:00Z')); /* 2026-12-22 00:00 KST */
  assert.deepEqual([c.shiftDate, c.shift, c.today], ['2026-12-21', 'night', '2026-12-22']);

  /* 기본 설정(2026-12-25 주주휴휴야야 교체): anchor 2026-12-21 — 1조 주1, 2조 휴1, 3조 야1, 4조 야2 · 1조 6일 순환 */
  const def = JSON.parse(JSON.stringify(SH.getConfig()));
  assert.deepEqual(def, { pattern: '주주휴휴야야', anchorDate: '2026-12-21', offsets: { '1조': 0, '2조': 2, '3조': 4, '4조': 5 } });
  const seq = ['2026-12-21', '2026-12-22', '2026-12-23', '2026-12-24', '2026-12-25', '2026-12-26', '2026-12-27'].map(d => SH.stateAt(def, '1조', d).label);
  assert.deepEqual(seq, ['주1', '주2', '휴1', '휴2', '야1', '야2', '주1']);
  assert.equal(SH.stateAt(def, '2조', '2026-12-21').label, '휴1');
  assert.equal(SH.stateAt(def, '2조', '2026-12-22').label, '휴2');
  assert.equal(SH.stateAt(def, '3조', '2026-12-21').label, '야1');
  assert.equal(SH.stateAt(def, '4조', '2026-12-21').label, '야2');
  /* 6일 주기에서 주간/야간/휴무 계산 — 휴1·휴2 뒤에 야1·야2가 온다 */
  assert.equal(SH.stateAt(def, '2조', '2026-12-23').label, '야1');
  assert.equal(SH.stateAt(def, '2조', '2026-12-25').label, '주1');

  /* 현재 교대 판정: 2026-12-21 주간 → 1조(주1)만 근무 · 야간 → 3조(야1)·4조(야2) 근무 · 휴1/휴2/반대 교대는 제외 */
  const dayNoon = at('2026-12-21T03:00:00Z'); /* 12:00 KST */
  const night = at('2026-12-21T12:00:00Z');   /* 21:00 KST */
  assert.equal(SH.crewStatus('1조', dayNoon).working, true);
  assert.equal(SH.crewStatus('2조', dayNoon).working, false);
  assert.equal(SH.crewStatus('3조', dayNoon).working, false);
  assert.equal(SH.crewStatus('1조', night).working, false);
  assert.equal(SH.crewStatus('2조', night).working, false);
  assert.equal(SH.crewStatus('3조', night).working, true);
  assert.equal(SH.crewStatus('4조', night).working, true);
  assert.deepEqual(Array.from(SH.workingCrews(dayNoon)), ['1조']);
  assert.deepEqual(Array.from(SH.workingCrews(night)), ['3조', '4조']);
  /* 미지정(조 없음) 기존 작업자는 항상 근무 표시(호환) */
  assert.equal(SH.workerOnDuty({ crew: '' }, dayNoon), true);
  assert.equal(SH.workerOnDuty({ crew: '미지정' }, night), true);
  assert.equal(SH.workerOnDuty({ crew: '2조' }, dayNoon), false);

  /* 관리자 재계산: 오늘 기준 각 조 상태를 주면 anchorDate=오늘(교대일), offsets=선택 상태 index */
  const before = w.localStorage.getItem('jisu-shift-config-v1');
  assert.equal(before, null);
  w.firebase.apps.push({}); /* RTDB 핸들 준비(가짜) */
  const saved = JSON.parse(JSON.stringify(SH.saveFromTodayStates({ '1조': '야1', '2조': '휴1', '3조': '주2', '4조': '휴2' }, dayNoon)));
  assert.equal(saved.anchorDate, '2026-12-21');
  /* 주주휴휴야야 순서: 주1=0, 주2=1, 휴1=2, 휴2=3, 야1=4, 야2=5 */
  assert.deepEqual(saved.offsets, { '1조': 4, '2조': 2, '3조': 1, '4조': 3 });
  assert.equal(SH.stateAt(SH.getConfig(), '1조', '2026-12-21').label, '야1');
  assert.equal(SH.stateAt(SH.getConfig(), '3조', '2026-12-22').label, '휴1'); /* 주2 다음날 휴1 */
  assert.equal(SH.stateAt(SH.getConfig(), '3조', '2026-12-24').label, '야1'); /* 주2 → 휴1 → 휴2 → 야1 */
  assert.deepEqual(JSON.parse(w.localStorage.getItem('jisu-shift-config-v1')), saved);
  /* RTDB(/jisu/shift_config) 동기화 호출 확인 — 가짜 Firebase 로그에 set 기록 */
  await sleep(20);
  assert.ok(fake.state.log.some(x => x.op === 'set' && x.path === 'jisu/shift_config'), 'RTDB /jisu/shift_config 동기화 set 이 없다');
  assert.equal(errors.length, 0, '콘솔 에러: ' + errors.join(' | '));
  try { w.__jisuClosed = true; } catch (_) { }
});

/* ── ③ 관리자 창 — 소속 조 변경 + 4조 2교대 탭 저장 → 즉시 반영 ─────────────── */
test('③ 관리자 창(#jgAdmin) — 작업자 소속 조 확인/변경 저장 + 4조 2교대 탭(오늘 기준 상태 선택 → 저장 즉시 반영)', async () => {
  const ctx = curShiftCtx();
  const users = {
    u_pend: { name: '신청자', zone: 'outbound', crew: '1조', photo: PHOTO_A, status: 'pending', at: 1000 },
    u_appr: { name: '기존자', zone: 'inbound', photo: PHOTO_B, status: 'approved', at: 2000, approvedAt: 2000 },
    u_appr2: { name: '삼조', zone: 'pitch', crew: '3조', photo: '', status: 'approved', at: 2100, approvedAt: 2100 }
  };
  const { w, errors, fake } = await load({ admin: true, users, fixedNow: FIXED_NOW.getTime() });
  const api = w.JISU_LOGIN;
  api.openPanel();
  await sleep(80);
  const card = w.document.getElementById('jgAdminCard');
  const selPend = card.querySelector('select[data-jg-crew="u_pend"]');
  const selAppr = card.querySelector('select[data-jg-crew="u_appr"]');
  const selAppr2 = card.querySelector('select[data-jg-crew="u_appr2"]');
  assert.ok(selPend && selAppr && selAppr2, '대기·승인 작업자 행에 소속 조 셀렉트가 없다');
  assert.equal(selPend.value, '1조');
  assert.equal(selAppr.value, '');
  assert.equal(selAppr2.value, '3조');
  assert.deepEqual(Array.from(selAppr.options).map(o => o.value), ['', '1조', '2조', '3조', '4조']);

  /* 기존 승인 작업자 소속 조 변경 → 저장(로컬 사용자 + 직렬화) */
  selAppr.value = '2조';
  selAppr.dispatchEvent(new w.Event('change', { bubbles: true }));
  await sleep(60);
  let stored = JSON.parse(w.localStorage.getItem('jisu-auth-users-v1'));
  assert.equal(stored.u_appr.crew, '2조');
  /* 미지정으로 되돌리기 */
  const selApprAfter = card.querySelector('select[data-jg-crew="u_appr"]');
  selApprAfter.value = '';
  selApprAfter.dispatchEvent(new w.Event('change', { bubbles: true }));
  await sleep(60);
  stored = JSON.parse(w.localStorage.getItem('jisu-auth-users-v1'));
  assert.equal(stored.u_appr.crew, '');

  /* 4조 2교대 편성 설정 — 가입 승인 탭 안 접이식 블록(관리자 창 탭은 기존 2개 유지) */
  assert.equal(card.querySelectorAll('[data-jg-tab]').length, 2, '관리자 창 탭은 기존 2개여야 한다');
  assert.ok(card.querySelector('.jg-shift-details'), '관리자 창에 4조 2교대 편성 설정 블록이 없다');
  assert.equal(card.querySelectorAll('.jg-shift-row').length, 4, '조별 설정 행 4개가 없다');
  assert.equal(card.querySelectorAll('.jg-shift-opt').length, 24, '조별 6상태 버튼 24개가 없다');
  SH_CHECK: {
    const SH = w.JISU_SHIFT;
    const curCfg = SH.getConfig();
    const curStates = {};
    SH.CREWS.forEach(cr => { curStates[cr] = SH.stateAt(curCfg, cr, ctx.shiftDate).label; });
    SH.CREWS.forEach(cr => {
      const on = card.querySelector('.jg-shift-row[data-crew="' + cr + '"] .jg-shift-opt.on');
      assert.ok(on, cr + ' 현재 상태 선택 표시가 없다');
      assert.equal(on.getAttribute('data-jg-shift-state'), curStates[cr]);
    });
  }
  /* 상태 클릭 → 선택 표시 즉시 변경 → 저장 */
  const pick = (cr, label) => card.querySelector('.jg-shift-opt[data-jg-shift-crew="' + cr + '"][data-jg-shift-state="' + label + '"]').click();
  pick('1조', '야1'); pick('2조', '야2'); pick('3조', '휴1'); pick('4조', '휴2');
  await sleep(30);
  assert.equal(card.querySelector('.jg-shift-row[data-crew="1조"] .jg-shift-opt.on').getAttribute('data-jg-shift-state'), '야1');
  /* 저장 버튼 */
  fake.firebase.apps.push({});
  card.querySelector('[data-jg-act="shift-save"]').click();
  await sleep(120);
  const saved = JSON.parse(w.localStorage.getItem('jisu-shift-config-v1'));
  assert.equal(saved.anchorDate, ctx.shiftDate);
  assert.deepEqual(saved.offsets, { '1조': 4, '2조': 5, '3조': 2, '4조': 3 });
  const SH = w.JISU_SHIFT;
  assert.equal(SH.stateAt(saved, '1조', ctx.shiftDate).label, '야1');
  /* 저장 후 실제 현재 교대 기준 근무조 = 선택 상태가 현재 교대와 맞는 조만 */
  const working = SH.CREWS.filter(cr => SH.crewStatus(cr).working);
  const expect = SH.CREWS.filter(cr => ctx.shift === 'day' ? savedStateIs(cr, '주') : savedStateIs(cr, '야'));
  function savedStateIs(cr, code) { return SH.stateAt(saved, cr, ctx.shiftDate).code === code; }
  assert.deepEqual(working, expect);
  /* 사이드바 근무조 배지 갱신 확인 */
  const badge = w.document.getElementById('shiftCrewBadge');
  assert.ok(badge, '근무조 배지가 없다');
  assert.equal(badge.getAttribute('data-shift'), ctx.shift);
  assert.equal(badge.getAttribute('data-crews'), expect.join(','));
  /* RTDB set 호출(가짜 Firebase 로그) */
  assert.ok(fake.state.log.some(x => x.op === 'set' && x.path === 'jisu/shift_config'), 'RTDB /jisu/shift_config 동기화가 없다');
  /* 탭 다시 그려도 저장값 유지 */
  assert.equal(errors.length, 0, '콘솔 에러: ' + errors.join(' | '));
  try { w.__jisuClosed = true; } catch (_) { }
});

/* ── ④ 가입 신청 폼 소속 조 선택 저장 ─────────────────────────────────────── */
test('④ 작업자 가입 신청 — 소속 조 선택(1조~4조)이 users/{key}.crew 로 저장된다', async () => {
  const { w, errors } = await load({ url: 'https://jisu.test/POSCO-M/JISU/index.html?zone=outbound&enroll=1' });
  const sel = w.document.getElementById('jgEnrollCrew');
  assert.ok(sel, '가입 신청 폼에 소속 조 선택이 없다');
  assert.deepEqual(Array.from(sel.options).map(o => o.textContent), ['조 선택 (미지정)', '1조', '2조', '3조', '4조']);
  /* 새 이름 + 소속 조 선택 → 사용자 객체에 crew 저장 */
  const nameInp = w.document.getElementById('jgEnrollName');
  if (nameInp) { nameInp.value = '박신규'; nameInp.dispatchEvent(new w.Event('input', { bubbles: true })); }
  sel.value = '2조';
  sel.dispatchEvent(new w.Event('change', { bubbles: true }));
  const r = w.JISU_LOGIN.submitEnroll('박신규', PHOTO_A, sel.value);
  assert.ok(r && r.ok, '가입 신청이 실패했다: ' + JSON.stringify(r));
  await sleep(80);
  const users = JSON.parse(w.localStorage.getItem('jisu-auth-users-v1') || '{}');
  const key = Object.keys(users)[0];
  assert.ok(key && users[key], '가입 사용자가 저장되지 않았다');
  assert.equal(users[key].crew, '2조');
  assert.equal(users[key].status, 'pending');
  /* 소속 조를 고르지 않으면(미지정) 빈 문자열로 저장 — 기존 호환 */
  w.JISU_LOGIN.submitEnroll('이미정', PHOTO_B);
  await sleep(60);
  const users2 = JSON.parse(w.localStorage.getItem('jisu-auth-users-v1') || '{}');
  const k2 = Object.keys(users2).find(k => users2[k].name === '이미정');
  assert.ok(k2, '미지정 신청 사용자가 없다');
  assert.equal(users2[k2].crew, '');
  assert.equal(errors.length, 0, '콘솔 에러: ' + errors.join(' | '));
  try { w.__jisuClosed = true; } catch (_) { }
});

/* ── ⑤ 근무조별 아바타·히어로 자동 필터링 + 교대/설정 변경 시 즉시 전환 ────────── */
test('⑤ 오늘 근무조만 아바타·히어로 표시 — 휴무·반대 교대 조 제외, 미지정·임시 패스 호환, 설정 변경 시 즉시 전환', async () => {
  const ctx = curShiftCtx();
  const workingLabel = ctx.shift === 'day' ? '주1' : '야1';
  const workingLabel2 = ctx.shift === 'day' ? '주2' : '야2';
  const offLabel = ctx.shift === 'day' ? '야1' : '주1';
  const cfg = { pattern: '주주야야휴휴', anchorDate: ctx.shiftDate, offsets: { '1조': 0, '2조': 2, '3조': 4, '4조': 1 } }; /* 1조 working, 2조 off, 3조 휴1 off, 4조 working */
  const sk = kstShiftKey(FIXED_NOW);
  const passes = { [sk]: { uTemp: { workerKey: 'uTemp', fromZone: 'pitch', toZone: 'outbound', mode: 'cover', grantedBy: 'admin', grantedAt: Date.now() - 1000, expiresAt: Date.now() + 3600000, active: true } } };
  const users = {
    uA: { name: '일조', zone: 'outbound', crew: '1조', photo: PHOTO_A, status: 'approved', at: 1000, approvedAt: 1000 },
    uB: { name: '이조', zone: 'outbound', crew: '2조', photo: PHOTO_B, status: 'approved', at: 2000, approvedAt: 2000 },
    uC: { name: '구작업자', zone: 'outbound', photo: PHOTO_C, status: 'approved', at: 1500, approvedAt: 1500 },
    uD: { name: '삼조', zone: 'outbound', crew: '3조', photo: PHOTO_A, status: 'approved', at: 3000, approvedAt: 3000 },
    uTemp: { name: '대근자', zone: 'pitch', crew: '2조', photo: PHOTO_B, status: 'approved', at: 2500, approvedAt: 2500 },
    uI1: { name: '입고일조', zone: 'inbound', crew: '1조', photo: PHOTO_A, status: 'approved', at: 4000, approvedAt: 4000 },
    uI2: { name: '입고이조', zone: 'inbound', crew: '2조', photo: PHOTO_C, status: 'approved', at: 5000, approvedAt: 5000 },
    uP: { name: '피치휴무', zone: 'pitch', crew: '3조', photo: PHOTO_A, status: 'approved', at: 6000, approvedAt: 6000 }
  };
  const { w, errors } = await load({ admin: true, users, passes, shiftConfig: cfg, fixedNow: FIXED_NOW.getTime() });
  await sleep(250);
  const zw = w.jisuZoneWorkers;
  const keys = z => zw(z).map(x => x.key);

  /* outbound: 1조(근무)·미지정(호환)·임시 패스(대근, 소속 조 무관)만 표시 · 2조/3조 휴무·반대 교대는 제외 */
  const out = keys('outbound');
  assert.ok(out.includes('uA'), '현재 근무조(1조) 작업자가 아바타 목록에 없다');
  assert.ok(out.includes('uC'), '소속 조 미지정 기존 작업자가 빠졌다');
  assert.ok(out.includes('uTemp'), '유효한 임시 패스 작업자가 빠졌다');
  assert.ok(!out.includes('uB'), '반대 교대 조(2조)가 표시됐다');
  assert.ok(!out.includes('uD'), '휴무 조(3조)가 표시됐다');
  /* inbound: 1조만(2조는 반대 교대) */
  assert.equal(keys('inbound').includes('uI1'), true);
  assert.equal(keys('inbound').includes('uI2'), false);
  /* pitch: 휴무 3조 + 임시 패스로 빠진 2조(uTemp 소속) → 남는 사람 없음 */
  assert.equal(keys('pitch').length, 0, '휴무 조만 있는 구역은 비어야 한다');

  /* 히어로 대표 근무자: inbound 는 1조 uI1(사진 A) → data-hero-worker 반영 */
  assert.equal(w.jisuZoneHero.rep('inbound').key, 'uI1');
  const inbRoot = w.document.getElementById('hotspot-inbound');
  assert.equal(inbRoot.getAttribute('data-hero-worker'), 'uI1');
  assert.equal(inbRoot.getAttribute('data-hero-source'), 'worker');
  /* outbound 는 임시 패스 uTemp 가 소속 근무자보다 우선(rank 1 vs 2) */
  assert.equal(w.jisuZoneHero.rep('outbound').key, 'uTemp');
  /* pitch 대표 없음(휴무 조) */
  assert.equal(w.jisuZoneHero.rep('pitch'), null);

  /* 관리자 설정 변경: 1조 휴1(휴무), 2조 근무 상태, 3조 휴2, 4조 휴2 → 즉시 아바타·히어로 전환 */
  w.JISU_SHIFT.saveFromTodayStates({ '1조': '휴1', '2조': workingLabel, '3조': '휴2', '4조': '휴2' }, FIXED_NOW, { localOnly: true });
  await sleep(250);
  const out2 = keys('outbound');
  assert.ok(!out2.includes('uA'), '설정 변경 후 휴무가 된 1조가 아바타에 남았다');
  assert.ok(out2.includes('uB'), '설정 변경 후 근무가 된 2조가 아바타에 없다');
  assert.ok(out2.includes('uC'), '미지정 기존 작업자가 유지되지 않았다');
  assert.ok(out2.includes('uTemp'), '임시 패스가 유지되지 않았다');
  assert.ok(!out2.includes('uD'));
  /* inbound 히어로: 1조는 휴무 → 2조 uI2(사진 C)로 자동 전환 */
  assert.equal(w.jisuZoneHero.rep('inbound').key, 'uI2');
  assert.equal(inbRoot.getAttribute('data-hero-worker'), 'uI2');
  /* 배지도 함께 갱신 */
  const badge = w.document.getElementById('shiftCrewBadge');
  assert.equal(badge.getAttribute('data-crews'), w.JISU_SHIFT.workingCrews().join(','));
  assert.equal(errors.length, 0, '콘솔 에러: ' + errors.join(' | '));
  try { w.__jisuClosed = true; } catch (_) { }
});

/* ── ⑥ 작업 등록·완료·이월 기록의 소속 조 자동 태깅 + 보고서 집계 ─────────────── */
test('⑥ 작업자 세션 소속 조 자동 태깅 — 등록(by/crew)·완료(doneBy/crew)·이월 + 주간/월간 보고서 4조 2교대 집계', async () => {
  const ctx = curShiftCtx();
  const worker = { key: 'u_w', name: '홍길동', zone: 'outbound', crew: '2조', at: 1000, loggedAt: 1000 };
  const users = { u_w: { name: '홍길동', zone: 'outbound', crew: '2조', photo: PHOTO_A, status: 'approved', at: 1000, approvedAt: 1000 } };
  const today = ctx.today;
  const seedCmds = [
    { id: 'c_keep', target: 'outbound', kind: 'instruction', text: '기존 작업 2 TON', at: '12. 21. 09:00', day: today, by: '김철수', crew: '3조', completed: false, closed: true },
    { id: 'c_doneby', target: 'inbound', kind: 'instruction', text: '완료자 기준 1 TON', at: '12. 21. 09:30', day: today, doneBy: '이영희 4조', completed: true, closed: true }
  ];
  const { w, errors } = await load({
    url: 'https://jisu.test/POSCO-M/JISU/index.html?zone=outbound',
    worker, users, userName: '홍길동',
    storage: { 'jisu-commands-v1': seedCmds },
    shiftConfig: { pattern: '주주휴휴야야', anchorDate: ctx.shiftDate, offsets: { '1조': 0, '2조': 0, '3조': 0, '4조': 0 } },
    fixedNow: FIXED_NOW.getTime()
  });
  await sleep(200);
  /* 공용 태그 헬퍼: 세션/사용자 레코드의 crew 를 읽어 by 에 '이름 2조' 로 붙인다 */
  assert.equal(w.jisuAuthorCrew(), '2조');
  assert.equal(w.jisuAuthorBy(), '홍길동 2조');
  const crewOf = w.jisuCrewOf || null;

  /* 작업 등록 — 비서실장 다리(addCommand) → commitCommand → by/crew 자동 기록 */
  assert.ok(w.jisuChiefBridge && typeof w.jisuChiefBridge.addCommand === 'function', '등록 다리가 없다');
  const okAdd = w.jisuChiefBridge.addCommand({ text: '출고 테스트 3 TON', target: 'outbound', type: 'add_command' });
  assert.equal(okAdd, true);
  await sleep(150);
  let cmds = JSON.parse(w.localStorage.getItem('jisu-commands-v1') || '[]');
  const added = cmds.find(x => x.text && x.text.includes('출고 테스트'));
  assert.ok(added, '작업 등록 기록이 없다');
  assert.equal(added.by, '홍길동 2조');
  assert.equal(added.crew, '2조');

  /* 작업 완료 — applyCmdComplete(카드 [작업완료] 와 같은 규칙) → doneBy/completedBy/crew 자동 기록 */
  assert.equal(typeof w.jisuApplyComplete, 'function');
  const doneRec = w.jisuApplyComplete(Object.assign({}, added), null);
  assert.equal(doneRec.completed, true);
  assert.equal(doneRec.doneBy, '홍길동 2조');
  assert.equal(doneRec.crew, '2조');

  /* 완료 저장: 같은 레코드를 완료 상태·닫힘으로 바꿔 저장 + 이월 카드가 원본 by/crew 를 승계하는 회귀 레코드 */
  const finalDone = Object.assign({}, doneRec, { closed: true });
  const carryRec = { id: 'c_carry_new', target: 'outbound', kind: 'instruction', text: '이월 테스트 2 TON', at: '12. 21. 13:00', day: today, carryFrom: finalDone.id, carryCount: 1, by: finalDone.by, crew: finalDone.crew, review: 'ok', completed: false, closed: true };
  cmds = JSON.parse(w.localStorage.getItem('jisu-commands-v1') || '[]').map(x => x.id === finalDone.id ? finalDone : x);
  cmds.push(carryRec);
  w.localStorage.setItem('jisu-commands-v1', JSON.stringify(cmds));

  /* 주간/월간 보고서 집계 — jisuPerfOpen() → jisuPerfDebug().crews */
  assert.equal(typeof w.jisuPerfOpen, 'function', '실적 보고서 열기 훅이 없다');
  w.jisuPerfOpen();
  await sleep(300);
  const dbg = w.jisuPerfDebug();
  assert.ok(dbg && Array.isArray(dbg.crews), '보고서 4조 2교대 집계가 없다');
  const c2 = dbg.crews.find(c => c.key === '2조');
  const c3 = dbg.crews.find(c => c.key === '3조');
  const c4 = dbg.crews.find(c => c.key === '4조');
  assert.ok(c2 && c2.n >= 2, '2조(완료+이월) 집계가 2건 미만이다: ' + JSON.stringify(dbg.crews));
  assert.ok(c2.done >= 1, '2조 완료 집계가 없다: ' + JSON.stringify(dbg.crews));
  assert.ok(c2.carry >= 1, '2조 이월 집계가 없다: ' + JSON.stringify(dbg.crews));
  assert.ok(c3 && c3.n >= 1, 'crew 필드만 있는 3조 기록이 집계되지 않았다');
  assert.ok(c4 && c4.n >= 1, 'doneBy 의 4조 기록이 집계되지 않았다');
  assert.equal(errors.length, 0, '콘솔 에러: ' + errors.join(' | '));
  await sleep(600);
  try { w.__jisuClosed = true; } catch (_) { }
});
