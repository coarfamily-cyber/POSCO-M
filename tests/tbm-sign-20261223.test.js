// 실행: NODE_PATH=/workspace/repos/POSCO-M/node_modules node --test tests/tbm-sign-20261223.test.js
// 2026-12-23 POSCO-M — TBM 활동·관리감독 일지 실서비스 배포(격리 미리보기 → 실서비스 전환)
//   · TBM_PREVIEW=false · 미리보기 전용 표기(칩/하단문구/토스트) 0
//   · Firebase RTDB jisu/state/tbm_logs/{shiftDate}_{shift}_{crewKey} 읽기(.on)·쓰기(.set)·실시간 병합
//   · 부서명 기본값 '한성'(사용자 수정 가능)
//   · 작업자 ?zone= 화면 상단 [주간/야간] + 근무 조 [3조 TBM n] [4조 TBM n] 필 버튼 → 모달 열기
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
const RULES = JSON.parse(fs.readFileSync(path.join(ROOT, 'database.rules.json'), 'utf8'));
const sleep = ms => new Promise(r => setTimeout(r, ms));

const PNG = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==';

const opened = [];
if (typeof afterEach === 'function') afterEach(async () => {
  opened.forEach(w => { try { w.__jisuClosed = true; } catch (_) { } });
  opened.forEach(w => { try { (w.__jisuTimers || new Set()).forEach(id => { try { w.clearTimeout(id); w.clearInterval(id); } catch (_) { } }); } catch (_) { } });
  await sleep(120);
});
if (typeof test.after === 'function') test.after(async () => {
  opened.forEach(w => { try { w.__jisuClosed = true; } catch (_) { } });
  opened.forEach(w => { try { (w.__jisuTimers || new Set()).forEach(id => { try { w.clearTimeout(id); w.clearInterval(id); } catch (_) { } }); } catch (_) { } });
  await sleep(400);
  opened.forEach(w => { try { w.close(); } catch (_) { } });
  await sleep(100);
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

const ADMIN_SESSION = { role: 'dev', id: '7777', sid: 'qa_tbm_1', device: 'desktop', at: 1 };
const WORKER = { key: 'w_qa_1', name: '김민서', zone: 'production-e', crew: '3조' };
const WORKER_USERS = { w_qa_1: { name: '김민서', zone: 'production-e', crew: '3조', status: 'approved', at: 1 } };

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
      if (opt.canvasStub) {
        const proto = w.HTMLCanvasElement.prototype;
        proto.getContext = function () {
          const cv = this;
          const base = {
            getImageData(x, y, ww, hh) {
              const W = Math.max(1, ww || cv.width || 64), H = Math.max(1, hh || cv.height || 64);
              const arr = new Uint8ClampedArray(W * H * 4);
              for (let i = 3; i < arr.length; i += 4) arr[i] = 255;
              return { data: arr, width: W, height: H };
            },
            drawImage() { }, measureText() { return { width: 10 }; },
            createLinearGradient() { return { addColorStop() { } }; },
            createRadialGradient() { return { addColorStop() { } }; }
          };
          return new Proxy(base, { get(t, k) { if (k in t) return t[k]; return function () { }; }, set(t, k, v) { t[k] = v; return true; } });
        };
        proto.toDataURL = function () { return PNG; };
        proto.getBoundingClientRect = function () { return { x: 0, y: 0, left: 0, top: 0, width: 300, height: 120, right: 300, bottom: 120, toJSON() { } }; };
      }
      if (opt.imageStub) {
        try {
          w.URL.createObjectURL = () => 'blob:jisu-test';
          w.URL.revokeObjectURL = () => { };
          w.Image = class {
            constructor() { this.naturalWidth = 1600; this.naturalHeight = 1200; this.width = 1600; this.height = 1200; }
            set src(v) { this._src = v; setTimeout(() => { if (typeof this.onload === 'function') this.onload(); }, 0); }
            get src() { return this._src; }
          };
        } catch (_) { }
      }
      w.indexedDB = fidb.indexedDB;
      ['IDBKeyRange', 'IDBObjectStore', 'IDBIndex', 'IDBCursor', 'IDBCursorWithValue', 'IDBDatabase', 'IDBTransaction', 'IDBRequest', 'IDBOpenDBRequest', 'IDBFactory', 'IDBVersionChangeEvent'].forEach(n => { if (fidb[n]) w[n] = fidb[n]; });
      w.alert = () => { }; w.confirm = () => true;
      if (opt.applyTime) { try { w.JISU_SCHEDULE_APPLY_TIME = opt.applyTime; } catch (_) { } }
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
        if (opt.userName) w.localStorage.setItem('jisu-user', opt.userName);
        if (opt.shiftConfig) w.localStorage.setItem('jisu-shift-config-v1', JSON.stringify(opt.shiftConfig));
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

function tbmRegion() {
  const a = INDEX.indexOf('<style id="jisu-tbm-css">');
  const b = INDEX.indexOf('</script>', INDEX.indexOf('<script id="jisu-tbm-js">'));
  assert.ok(a > 0 && b > a, 'TBM 스타일/스크립트 블록이 없다');
  return INDEX.slice(a, b);
}

/* ── ① 정적 사양 ─────────────────────────────────────────────────────────── */
test('① 정적 — TBM_PREVIEW=false · 미리보기 표기 0 · RTDB 경로/규칙 · 작업자 상단 바 마크업 · 스크립트 문법', () => {
  assert.ok(INDEX.includes('var TBM_PREVIEW = false;'), 'TBM_PREVIEW 가 false(실서비스)가 아니다');
  assert.ok(!INDEX.includes('var TBM_PREVIEW = true;'), '미리보기 플래그(true)가 남아 있다');
  assert.equal((INDEX.match(/id="jisu-tbm-js"/g) || []).length, 1, 'jisu-tbm-js 스크립트 블록이 정확히 1개가 아니다');
  assert.equal((INDEX.match(/id="jisu-tbm-css"/g) || []).length, 1, 'jisu-tbm-css 스타일 블록이 정확히 1개가 아니다');

  const reg = tbmRegion();
  ['격리 미리보기', '미리보기', 'DB 전송 없음', 'tbm-preview-pill', 'TBM_PREVIEW = true'].forEach(w => {
    assert.ok(!reg.includes(w), 'TBM 블록에 미리보기 전용 표기가 남아 있다: ' + w);
  });
  assert.ok(!INDEX.includes('tbm-preview-pill'), '미리보기 칩 스타일/요소가 남아 있다');
  assert.ok(reg.includes('저장한 TBM 일지는 실시간으로 동기화되며'), '하단 안내문구가 실서비스 문구로 바뀌지 않았다');
  assert.ok(reg.includes("toast('TBM 일지가 저장되었습니다.')"), '저장 토스트 실서비스 문구가 없다');
  assert.ok(reg.includes("toast('저장되었습니다.')"), '폴백 저장 토스트 문구가 없다');

  /* RTDB 경로 · 규칙 범위(state: admin 또는 approved) */
  assert.ok(reg.includes("db.ref(ROOT + '/state/tbm_logs/' + rec.key).set(payload)"), 'RTDB 쓰기 경로가 jisu/state/tbm_logs/{key} 가 아니다');
  assert.ok(reg.includes("db.ref(ROOT + '/state/tbm_logs').on('value'"), 'RTDB 실시간 읽기(.on value) 구독이 없다');
  assert.ok(reg.includes("var ROOT = String(window.JISU_DB_ROOT || 'jisu')"), 'ROOT 기본값 jisu 가 없다');
  assert.ok(reg.includes("var DEFAULT_DEPT = '한성';"), '부서명 기본값 한성이 없다');
  assert.equal(RULES.rules.jisu.state['.read'], "auth != null && (auth.token.role === 'admin' || auth.token.approved === true)");
  assert.equal(RULES.rules.jisu.state['.write'], "auth != null && (auth.token.role === 'admin' || auth.token.approved === true)");

  /* 작업자 ?zone= 화면 상단 TBM 바 */
  assert.ok(reg.includes('.wtbm-bar{'), '작업자 화면 상단 바 스타일이 없다');
  assert.ok(reg.includes('.wtbm-crew-btn{'), '작업자 화면 조 필 버튼 스타일이 없다');
  assert.ok(reg.includes("bar.id = 'workerTbmBar';"), 'workerTbmBar 요소 생성이 없다');
  assert.ok(reg.includes("card.insertBefore(bar, hdr.nextSibling)"), '구역 헤더 바로 아래에 바를 넣지 않는다');
  assert.ok(reg.includes("btn.setAttribute('data-wtbm-crew', crew)"), '조 버튼 data 속성이 없다');
  assert.ok(reg.includes("var wbtn = t.closest('.wtbm-crew-btn');"), '작업자 바 버튼 클릭 위임이 없다');
  assert.ok(reg.includes('renderWorkerBar(ctx, working);'), '배지 갱신 때 작업자 바 동기화가 없다');
  assert.ok(INDEX.includes('id="shiftCrewBadge"'), '기존 사이드바 배지가 없다');
  assert.ok(reg.includes("btn.className = 'scb-crew-btn'"), '기존 사이드바 각 조 버튼(미리보기 그대로)이 없다');

  /* 인라인 스크립트 문법 — TBM 스크립트 블록 */
  const jsStart = INDEX.indexOf('<script id="jisu-tbm-js">') + '<script id="jisu-tbm-js">'.length;
  const jsCode = INDEX.slice(jsStart, INDEX.indexOf('</script>', jsStart));
  assert.doesNotThrow(() => new vm.Script(jsCode), 'TBM 스크립트 문법 오류');
  /* <style> 태그 균형 */
  assert.equal((INDEX.match(/<style\b/g) || []).length, (INDEX.match(/<\/style>/g) || []).length, '<style> 태그 균형이 맞지 않는다');
});

/* ── ② 실서비스 RTDB 읽기·쓰기·실시간 동기화 (관리자 PC) ───────────────── */
test('② 실서비스 — preview=false · RTDB 구독 · 저장 시 jisu/state/tbm_logs/{key} 쓰기 · 실시간 병합 · 부서명 기본 한성', async () => {
  const { w, d, errors, fake } = await load({ admin: true });
  assert.ok(w.JISU_TBM, 'window.JISU_TBM 공개 API 가 없다');
  assert.equal(w.JISU_TBM.preview, false, '실서비스에서는 preview 가 false 여야 한다');

  /* remoteInit 구독 확인 */
  assert.ok(fake.state.listeners.some(l => l.path === 'jisu/state/tbm_logs'), 'RTDB jisu/state/tbm_logs 구독이 없다');

  /* 사이드바 배지 — 각 조 버튼 2개 */
  const btns = [...d.querySelectorAll('#shiftCrewBadge .scb-crew-btn')];
  assert.ok(btns.length >= 1, '사이드바 각 조 버튼이 없다');
  const first = btns[0];
  const crew = first.getAttribute('data-crew');
  const shiftDate = first.getAttribute('data-shift-date');
  const shift = first.getAttribute('data-shift');
  assert.ok(/^[1-4]조$/.test(crew), '조 버튼 data-crew 가 이상하다: ' + crew);
  assert.ok(/^\d{4}-\d{2}-\d{2}$/.test(shiftDate), 'data-shift-date 가 이상하다: ' + shiftDate);
  assert.ok(shift === 'day' || shift === 'night', 'data-shift 가 이상하다: ' + shift);

  /* 버튼 클릭 → 모달 열림 · 부서명 기본값 한성(수정 가능) */
  first.dispatchEvent(new w.MouseEvent('click', { bubbles: true, cancelable: true }));
  await sleep(150);
  assert.equal(d.getElementById('tbmModal').hidden, false, 'TBM 모달이 열리지 않았다');
  assert.equal(w.JISU_TBM.state().crew, crew);
  assert.equal(w.JISU_TBM.state().shift, shift);
  assert.equal(w.JISU_TBM.state().shiftDate, shiftDate);
  assert.equal(d.getElementById('tbmDept').value, '한성', '부서명 기본값이 한성이 아니다');
  assert.equal(d.getElementById('tbmDept').readOnly, false, '부서명이 수정 불가다');
  assert.equal(d.querySelectorAll('#tbmAttGrid .tbm-slot').length, 40, '참석자 서명표 40칸이 아니다');
  assert.equal(d.querySelector('.tbm-preview-pill'), null, '미리보기 칩 요소가 남아 있다');

  /* 입력 → 저장 버튼 → RTDB .set 경로 · payload · 토스트 */
  d.getElementById('tbmDept').value = '한성';
  d.getElementById('tbmLeader').value = '김민서';
  d.getElementById('tbmWork').value = '생산A 75 TON 배차';
  d.getElementById('tbmHazard').value = '지게차 동선 분리';
  d.getElementById('tbmEdu').value = '작업 전 스트레칭';
  d.getElementById('tbmResult').value = '양호';
  d.getElementById('tbmPlan').value = '당일 조치';
  d.getElementById('tbmSaveBtn').dispatchEvent(new w.MouseEvent('click', { bubbles: true, cancelable: true }));
  await sleep(200);

  const key = shiftDate + '_' + shift + '_' + crew;
  const setLog = fake.state.log.filter(x => x.op === 'set' && x.path === 'jisu/state/tbm_logs/' + key);
  assert.ok(setLog.length >= 1, 'RTDB jisu/state/tbm_logs/' + key + ' 로 set 하지 않았다');
  const server = fake.getServer('jisu/state/tbm_logs/' + key);
  assert.ok(server && typeof server === 'object', 'RTDB 에 일지가 저장되지 않았다');
  assert.equal(server.shiftDate, shiftDate);
  assert.equal(server.shift, shift);
  assert.equal(server.crew, crew);
  assert.equal(server.dept, '한성');
  assert.equal(server.leader, '김민서');
  assert.equal(server.timeStart, shift === 'night' ? '18:00' : '08:00');
  assert.equal(server.timeEnd, shift === 'night' ? '18:15' : '08:15');
  assert.equal(server.workContent, '생산A 75 TON 배차');
  assert.equal(server.risks.length, 5);
  assert.ok(server.updatedAt > 0 && server.updatedBy === 'admin:7777', 'updatedAt/updatedBy 가 없다');
  assert.ok(d.getElementById('tbmToast').textContent.includes('TBM 일지가 저장되었습니다.'), '저장 토스트 문구가 바르지 않다');
  assert.ok(d.getElementById('tbmSaveState').textContent.includes('저장됨'), '저장 상태 표시가 없다');
  assert.ok(!d.getElementById('tbmToast').textContent.includes('미리보기'), '토스트에 미리보기 문구가 남아 있다');
  /* localStorage 캐시에도 유지 */
  const cached = JSON.parse(w.localStorage.getItem('jisu-tbm-logs-v1') || '{}');
  assert.ok(cached[key], 'localStorage 캐시에 기록이 없다');

  /* 실시간 동기화 — 다른 기기가 RTDB 에 쓴 더 새 기록이 배지 카운트에 반영 */
  const remoteRec = JSON.parse(JSON.stringify(server));
  remoteRec.updatedAt = Date.now() + 5000;
  remoteRec.attendees = [{ name: '박지수', sig: PNG, at: Date.now(), atText: '10:30', uid: 'w_x', slot: 0 }];
  fake.setServer('jisu/state/tbm_logs/' + key, remoteRec);
  /* 가짜 Firebase 의 setServer 는 서버 값만 바꾸고 리스너를 깨우지 않으므로, 다른 기기 쓰기처럼 value 리스너에 알린다 */
  fake.state.listeners.slice().filter(l => l.path === 'jisu/state/tbm_logs').forEach(l => {
    const snapVal = fake.getServer(l.path);
    setTimeout(() => { try { l.cb({ key: 'tbm_logs', val: () => snapVal, exists: () => snapVal != null }); } catch (_) { } }, 0);
  });
  await sleep(500);
  const cnt = [...d.querySelectorAll('#shiftCrewBadge .scb-crew-btn')].find(b => b.getAttribute('data-crew') === crew);
  assert.equal(cnt.querySelector('.scb-cnt').textContent, '1/2', 'RTDB 실시간 병합이 배지 카운트(서명/명단)에 반영되지 않았다');
  const merged = JSON.parse(w.localStorage.getItem('jisu-tbm-logs-v1') || '{}')[key];
  assert.equal(merged.updatedAt, remoteRec.updatedAt, 'RTDB 최신 기록이 로컬 캐시로 병합되지 않았다');
  assert.equal(merged.attendees[0].name, '박지수');

  /* DB 가 아직 없거나 실패해도 로컬 저장은 유지(오류 0) */
  assert.deepEqual(errors.filter(e => !/firebase|auth/i.test(e)), [], '예기치 않은 페이지 오류: ' + errors.join(' | '));
});

/* ── ③ 일반 작업자 ?zone= 화면 — TBM 버튼·서명 바 미노출(관리자 전용) ─────── */
test('③ 일반 작업자 ?zone= 화면 — #workerTbmBar 생성 안 됨 · 사이드바 TBM 버튼 없음 · TBM API 열기 차단', async () => {
  const shiftConfig = { pattern: '주주야야휴휴', anchorDate: '2026-12-21', offsets: { '1조': 0, '2조': 2, '3조': 4, '4조': 5 } };
  const { w, d, errors } = await load({
    url: 'https://jisu.test/POSCO-M/JISU/index.html?zone=production-e',
    width: 412, worker: WORKER, users: WORKER_USERS, userName: '김민서', shiftConfig, admin: false
  });
  assert.ok(d.body.classList.contains('worker-zone-only'), '작업자 ?zone= 화면이 worker-zone-only 가 아니다');
  assert.equal(w.JISU_TBM.isAdmin(), false, '일반 작업자를 관리자로 판정한다');
  assert.equal(d.getElementById('workerTbmBar'), null, '일반 작업자 화면에 TBM 서명 바가 만들어졌다');
  assert.equal(d.querySelectorAll('#workerTbmBar .wtbm-crew-btn').length, 0, '작업자 화면에 TBM 조 버튼이 있다');
  assert.equal(d.querySelectorAll('#shiftCrewBadge .scb-crew-btn').length, 0, '일반 작업자 사이드바 배지에 TBM 버튼이 있다');
  const badge = d.getElementById('shiftCrewBadge');
  assert.ok(badge && badge.textContent.includes('근무') && !badge.textContent.includes('TBM'), '비관리자 배지 폴백 문구가 바르지 않다: ' + (badge && badge.textContent));
  /* API 직접 호출로도 모달이 열리지 않는다 */
  w.JISU_TBM.open({ shiftDate: '2026-12-23', shift: 'day', crew: '3조' });
  await sleep(80);
  assert.equal(d.getElementById('tbmModal').hidden, true, '비관리자가 API 로 TBM 모달을 열었다');
  /* 교대 변경·배지 갱신 후에도 TBM 바는 생기지 않는다 */
  w.JISU_SHIFT.saveConfig({ pattern: '주주야야휴휴', anchorDate: '2026-12-23', offsets: { '1조': 2, '2조': 3, '3조': 0, '4조': 1 } }, { localOnly: true });
  w.JISU_SHIFT.refreshBadge(new Date('2026-12-23T19:00:00+09:00'));
  await sleep(120);
  assert.equal(d.getElementById('workerTbmBar'), null, '교대 갱신 후 일반 작업자 화면에 TBM 바가 생겼다');
  assert.equal(d.querySelectorAll('#shiftCrewBadge .scb-crew-btn').length, 0, '교대 갱신 후 비관리자 배지에 TBM 버튼이 생겼다');
  assert.deepEqual(errors.filter(e => !/firebase|auth/i.test(e)), [], '예기치 않은 페이지 오류: ' + errors.join(' | '));
});

/* ── ③-b 관리자 ?zone= 화면 — 상단 TBM 서명 바 노출 · 클릭 시 모달 ───────── */
test('③-b 관리자 ?zone= 화면 — 상단 TBM 바(주간/야간 + 근무 조 0/2) · 헤더 바로 아래 · 클릭 시 모달 · 야간 갱신 · 로그아웃 시 제거', async () => {
  const shiftConfig = { pattern: '주주야야휴휴', anchorDate: '2026-12-21', offsets: { '1조': 0, '2조': 2, '3조': 4, '4조': 5 } };
  const { w, d, errors } = await load({
    url: 'https://jisu.test/POSCO-M/JISU/index.html?zone=production-e',
    width: 412, worker: WORKER, users: WORKER_USERS, userName: '김민서', shiftConfig, admin: true
  });
  assert.ok(d.body.classList.contains('worker-zone-only'), '관리자 ?zone= 화면이 worker-zone-only 가 아니다');
  assert.equal(w.JISU_TBM.isAdmin(), true, '관리자 세션을 관리자로 판정하지 않는다');
  const bar = d.getElementById('workerTbmBar');
  assert.ok(bar, '관리자 ?zone= 화면 상단 TBM 바(#workerTbmBar)가 없다');
  const card = d.querySelector('body.worker-zone-only .hotspot-wrapper.is-worker-zone > .expand-card');
  const hdr = card.querySelector('.enscape-header');
  assert.equal(bar.previousElementSibling, hdr, 'TBM 바가 구역 헤더 바로 아래에 있지 않다');
  assert.equal(bar.getAttribute('role'), 'region');
  const ctx = w.JISU_SHIFT.context(new Date());
  const working = Array.from(w.JISU_SHIFT.workingCrews(new Date()));
  assert.deepEqual(Array.from(bar.querySelectorAll('.wtbm-crew-btn')).map(b => b.getAttribute('data-wtbm-crew')), working, '근무 조 버튼이 현재 근무 조와 다르다');
  assert.equal(bar.getAttribute('data-shift'), ctx.shift);
  assert.equal(bar.getAttribute('data-shift-date'), ctx.shiftDate);
  assert.equal(bar.querySelector('.wtbm-shift').textContent, ctx.shift === 'night' ? '야간' : '주간');
  assert.ok(bar.textContent.includes('TBM 서명'), 'TBM 서명 라벨이 없다');
  working.forEach(cr => {
    const b = bar.querySelector('.wtbm-crew-btn[data-wtbm-crew="' + cr + '"]');
    assert.ok(b && b.textContent.includes(cr) && b.textContent.includes('TBM'), '조 필 버튼 문구가 없다: ' + cr);
    assert.equal(b.querySelector('.wtbm-cnt').textContent, '0/2');
  });
  /* 저장된 서명이 있으면 버튼 카운트에 표시 */
  const firstCrew = working[0];
  const key = ctx.shiftDate + '_' + ctx.shift + '_' + firstCrew;
  const rec = { key, shiftDate: ctx.shiftDate, shift: ctx.shift, crew: firstCrew, dept: '한성', updatedAt: Date.now(), attendees: [{ name: '김민서', sig: PNG, at: Date.now(), atText: '10:30', uid: 'w_qa_1', slot: 0 }] };
  w.localStorage.setItem('jisu-tbm-logs-v1', JSON.stringify({ [key]: rec }));
  w.dispatchEvent(new w.StorageEvent('storage', { key: 'jisu-tbm-logs-v1' }));
  await sleep(80);
  const b0 = d.querySelector('#workerTbmBar .wtbm-crew-btn[data-wtbm-crew="' + firstCrew + '"]');
  assert.equal(b0.querySelector('.wtbm-cnt').textContent, '1/2', '작업자 바 카운트가 저장 기록을 반영하지 않는다');
  /* 버튼 클릭 → 그 조 모달 열림 */
  b0.dispatchEvent(new w.MouseEvent('click', { bubbles: true, cancelable: true }));
  await sleep(120);
  assert.equal(d.getElementById('tbmModal').hidden, false, '관리자 바 버튼으로 모달이 열리지 않았다');
  assert.equal(w.JISU_TBM.state().crew, firstCrew);
  assert.equal(w.JISU_TBM.state().shift, ctx.shift);
  assert.equal(w.JISU_TBM.state().shiftDate, ctx.shiftDate);
  const mmdd = ctx.shiftDate.split('-');
  assert.equal(d.getElementById('tbmDateInput').value, Number(mmdd[0]) + '년 ' + Number(mmdd[1]) + '월 ' + Number(mmdd[2]) + '일');
  assert.equal(d.getElementById('tbmDept').value, '한성', '부서명 기본값이 한성이 아니다');
  assert.ok(d.getElementById('tbmTbSub').textContent.includes(firstCrew));
  const tabs = Array.from(d.querySelectorAll('.tbm-crew-tab')).map(x => x.getAttribute('data-tbm-crew-tab'));
  assert.deepEqual(tabs, working, '모달 조 전환 탭이 근무 조와 다르다');
  d.getElementById('tbmCloseBtn').dispatchEvent(new w.MouseEvent('click', { bubbles: true, cancelable: true }));
  await sleep(80);
  /* 야간 교대 전환 → 바도 야간 톤 · 야간 근무 조(1조, 2조)로 갱신 */
  w.JISU_SHIFT.saveConfig({ pattern: '주주야야휴휴', anchorDate: '2026-12-23', offsets: { '1조': 2, '2조': 3, '3조': 0, '4조': 1 } }, { localOnly: true });
  w.JISU_SHIFT.refreshBadge(new Date('2026-12-23T19:00:00+09:00'));
  await sleep(80);
  const bar2 = d.getElementById('workerTbmBar');
  assert.equal(bar2.getAttribute('data-shift'), 'night');
  assert.equal(bar2.querySelector('.wtbm-shift').textContent, '야간');
  assert.deepEqual(Array.from(bar2.querySelectorAll('.wtbm-crew-btn')).map(b => b.getAttribute('data-wtbm-crew')), ['1조', '2조']);
  /* 관리자 세션이 사라지면(로그아웃) 바가 제거된다 */
  w.localStorage.removeItem('jisu-admin-session-v1');
  w.JISU_SHIFT.refreshBadge(new Date('2026-12-23T19:00:00+09:00'));
  await sleep(120);
  assert.equal(d.getElementById('workerTbmBar'), null, '관리자 세션이 사라진 뒤에도 TBM 바가 남아 있다');
  assert.deepEqual(errors.filter(e => !/firebase|auth/i.test(e)), [], '예기치 않은 페이지 오류: ' + errors.join(' | '));
});

test('④ 일반 화면 — 작업자 전용 바 없음 · 사이드바 배지 버튼 미리보기 그대로', async () => {
  const { w, d } = await load({ admin: true });
  assert.equal(d.getElementById('workerTbmBar'), null, '일반 화면에 작업자 전용 바가 생겼다');
  const btns = [...d.querySelectorAll('#shiftCrewBadge .scb-crew-btn')];
  assert.ok(btns.length >= 1 && btns.length <= 2, '사이드바 조 버튼 수가 이상하다: ' + btns.length);
  btns.forEach(b => {
    assert.ok(b.classList.contains('scb-crew-btn') && b.querySelector('.scb-cnt'));
    assert.ok(/TBM/.test(b.textContent));
    assert.equal(b.getAttribute('data-tbm-crew-btn'), '1');
  });
  assert.equal(w.JISU_TBM.preview, false);
});

/* ── ⑤~⑧ 2026-12-23 추가: 고정 성명 명단 · 달력 예약 연동 · 파트 분리 · 1열 표 ── */
const SHIFT_CFG = { pattern: '주주야야휴휴', anchorDate: '2026-12-21', offsets: { '1조': 0, '2조': 2, '3조': 4, '4조': 5 } };

test('⑤ 고정 성명 명단 — 초기 윤성용·김민서 · 1열 표 · 서명/배지 0/2→1/2→2/2 · 명단 관리 추가/삭제 · RTDB 동기화', async () => {
  const { w, d, errors, fake } = await load({ admin: true, shiftConfig: SHIFT_CFG });
  const btn = d.querySelector('#shiftCrewBadge .scb-crew-btn');
  assert.ok(btn, '사이드바 조 버튼이 없다');
  const crew = btn.getAttribute('data-crew');
  const shiftDate = btn.getAttribute('data-shift-date');
  const shift = btn.getAttribute('data-shift');

  /* 초기 기본 명단 — 저장된 명단이 없을 때만 시드 */
  assert.deepEqual(Array.from(w.JISU_TBM.roster(crew)), ['윤성용', '김민서'], '초기 기본 고정 명단이 윤성용·김민서가 아니다');
  assert.deepEqual(Array.from(w.JISU_TBM.defaultRoster), ['윤성용', '김민서']);
  assert.equal(btn.querySelector('.scb-cnt').textContent, '0/2', '초기 배지가 0/2 형태가 아니다');

  /* 모달 열기 → 고정 명단 2명 + 빈 추가 2칸만 화면에 표시(1열) */
  btn.dispatchEvent(new w.MouseEvent('click', { bubbles: true, cancelable: true }));
  await sleep(150);
  assert.equal(d.getElementById('tbmModal').hidden, false, 'TBM 모달이 열리지 않았다');
  assert.equal(d.querySelectorAll('#tbmAttGrid .tbm-slot').length, 40, '참석자 서명표 40칸 DOM 이 아니다');
  const vis = [...d.querySelectorAll('#tbmAttGrid .tbm-slot:not(.is-tail)')];
  assert.equal(vis.length, 4, '화면에는 고정 명단 2 + 빈 추가 칸 2개만 보여야 한다: ' + vis.length);
  assert.equal(vis[0].querySelector('.tbm-slot-name').textContent, '윤성용');
  assert.equal(vis[1].querySelector('.tbm-slot-name').textContent, '김민서');
  assert.ok(vis[0].classList.contains('is-fixed') && vis[1].classList.contains('is-fixed'));
  assert.equal(vis[0].querySelector('.tbm-sig-cta').textContent, '서명', '고정 명단 미서명 칸에 서명 버튼이 없다');
  assert.ok(vis[2].querySelector('.tbm-plus'), '빈 추가 칸이 없다');
  const cols = d.querySelectorAll('#tbmAttGrid .tbm-paircol');
  assert.equal(cols.length, 4, '인쇄용 4쌍 컬럼 구조가 아니다');
  assert.equal(w.getComputedStyle(d.getElementById('tbmAttGrid')).display, 'block', '서명표 화면 레이아웃이 1열(block)이 아니다');
  assert.equal(w.getComputedStyle(cols[1].querySelector('.tbm-pair-h')).display, 'none', '두 번째 쌍 헤더가 화면에 보인다');
  assert.equal(w.getComputedStyle(vis[0]).display, 'grid');
  assert.equal(w.getComputedStyle(d.querySelector('#tbmAttGrid .tbm-slot.is-tail')).display, 'none', '초과 빈칸이 화면에 보인다');

  /* 고정 명단 칸 클릭 → 패드 성명 읽기 전용, 새 이름 칸 → 입력 가능 + 명단에 고정 기본 ON */
  vis[0].querySelector('.tbm-slot-sig').dispatchEvent(new w.MouseEvent('click', { bubbles: true, cancelable: true }));
  await sleep(80);
  assert.equal(d.getElementById('tbmPad').hidden, false);
  assert.equal(d.getElementById('tbmPadName').value, '윤성용');
  assert.equal(d.getElementById('tbmPadName').readOnly, true, '고정 성명 칸의 패드 성명이 수정 가능하다');
  assert.equal(d.getElementById('tbmPadFixWrap').hidden, true);
  d.getElementById('tbmPadCancel').dispatchEvent(new w.MouseEvent('click', { bubbles: true, cancelable: true }));
  await sleep(60);
  vis[2].querySelector('.tbm-slot-sig').dispatchEvent(new w.MouseEvent('click', { bubbles: true, cancelable: true }));
  await sleep(80);
  assert.equal(d.getElementById('tbmPadName').readOnly, false);
  assert.equal(d.getElementById('tbmPadFixWrap').hidden, false, '새 이름 서명에서 명단에 고정 체크박스가 보이지 않는다');
  assert.equal(d.getElementById('tbmPadFix').checked, true, '명단에 고정 체크박스가 기본 ON 이 아니다');
  d.getElementById('tbmPadCancel').dispatchEvent(new w.MouseEvent('click', { bubbles: true, cancelable: true }));
  await sleep(60);

  /* [명단 관리] — 추가(엔터) · 삭제(×) · 저장 → 로컬 + RTDB + 표 즉시 반영 */
  assert.ok(d.getElementById('tbmRosterOpen'), '[명단 관리] 버튼이 없다');
  d.getElementById('tbmRosterOpen').dispatchEvent(new w.MouseEvent('click', { bubbles: true, cancelable: true }));
  await sleep(60);
  assert.equal(d.getElementById('tbmRoster').hidden, false, '명단 관리 팝업이 열리지 않았다');
  assert.equal(d.querySelectorAll('#tbmRosterList .tbm-roster-row').length, 2);
  assert.ok(d.getElementById('tbmRosterList').textContent.includes('윤성용'));
  const inp = d.getElementById('tbmRosterName');
  inp.value = '박지수';
  inp.dispatchEvent(new w.KeyboardEvent('keydown', { key: 'Enter', bubbles: true, cancelable: true }));
  await sleep(40);
  assert.equal(d.querySelectorAll('#tbmRosterList .tbm-roster-row').length, 3, '엔터로 성명이 추가되지 않았다');
  d.querySelector('#tbmRosterList .tbm-roster-del').dispatchEvent(new w.MouseEvent('click', { bubbles: true, cancelable: true }));
  await sleep(40);
  assert.equal(d.querySelectorAll('#tbmRosterList .tbm-roster-row').length, 2, '× 삭제가 동작하지 않았다');
  d.getElementById('tbmRosterSave').dispatchEvent(new w.MouseEvent('click', { bubbles: true, cancelable: true }));
  await sleep(150);
  assert.equal(d.getElementById('tbmRoster').hidden, true);
  assert.deepEqual(Array.from(w.JISU_TBM.roster(crew)), ['김민서', '박지수'], '명단 저장 결과가 다르다');
  const savedRoster = JSON.parse(w.localStorage.getItem('jisu-tbm-roster-v1') || '{}');
  assert.deepEqual(savedRoster[crew].names, ['김민서', '박지수']);
  assert.ok(fake.state.log.some(x => x.op === 'set' && x.path === 'jisu/state/tbm_roster/' + crew), 'RTDB jisu/state/tbm_roster/{crew} 쓰기가 없다');
  const srvRoster = fake.getServer('jisu/state/tbm_roster/' + crew);
  assert.deepEqual(srvRoster.names, ['김민서', '박지수']);
  assert.ok(srvRoster.updatedAt > 0);
  const vis2 = [...d.querySelectorAll('#tbmAttGrid .tbm-slot:not(.is-tail)')];
  assert.equal(vis2[0].querySelector('.tbm-slot-name').textContent, '김민서');
  assert.equal(vis2[1].querySelector('.tbm-slot-name').textContent, '박지수');
  assert.ok(d.getElementById('tbmToast').textContent.includes('고정 명단이 저장되었습니다'));

  /* 서명 기록 매칭 · 배지 1/2 → 2/2 녹색 */
  const key = shiftDate + '_' + shift + '_' + crew;
  const mkRec = (names) => ({ key, shiftDate, shift, crew, dept: '한성', updatedAt: Date.now(), attendees: names.map((nm, i) => ({ name: nm, sig: PNG, at: Date.now(), atText: '10:30', uid: 'w_qa_1', slot: i })) });
  w.localStorage.setItem('jisu-tbm-logs-v1', JSON.stringify({ [key]: mkRec(['김민서']) }));
  w.dispatchEvent(new w.StorageEvent('storage', { key: 'jisu-tbm-logs-v1' }));
  await sleep(100);
  const b1 = [...d.querySelectorAll('#shiftCrewBadge .scb-crew-btn')].find(b => b.getAttribute('data-crew') === crew);
  assert.equal(b1.querySelector('.scb-cnt').textContent, '1/2', '서명 1명 배지가 1/2 가 아니다');
  assert.notEqual(b1.querySelector('.scb-cnt').getAttribute('data-done'), '1');
  w.localStorage.setItem('jisu-tbm-logs-v1', JSON.stringify({ [key]: mkRec(['김민서', '박지수']) }));
  w.dispatchEvent(new w.StorageEvent('storage', { key: 'jisu-tbm-logs-v1' }));
  await sleep(100);
  const b2 = [...d.querySelectorAll('#shiftCrewBadge .scb-crew-btn')].find(b => b.getAttribute('data-crew') === crew);
  assert.equal(b2.querySelector('.scb-cnt').textContent, '2/2');
  assert.equal(b2.querySelector('.scb-cnt').getAttribute('data-done'), '1', '명단 완료 배지가 녹색 강조(data-done)가 아니다');
  w.JISU_TBM.close(true); await sleep(60);
  w.JISU_TBM.open({ shiftDate, shift, crew }); await sleep(120);
  const vis3 = [...d.querySelectorAll('#tbmAttGrid .tbm-slot:not(.is-tail)')];
  assert.equal(vis3[0].querySelector('.tbm-slot-name').textContent, '김민서');
  assert.ok(vis3[0].querySelector('img.tbm-sig-img'), '고정 명단 성명에 서명 이미지가 매칭되지 않았다');
  assert.ok(vis3[1].querySelector('img.tbm-sig-img'));
  assert.equal(vis3[0].querySelector('.tbm-sig-cta'), null);

  /* 날짜·교대가 바뀌어도 성명은 고정, 서명은 비어 있음 */
  w.JISU_TBM.close(true); await sleep(60);
  const nextDate = '2026-12-25';
  w.JISU_TBM.open({ shiftDate: nextDate, shift: 'night', crew }); await sleep(120);
  const vis4 = [...d.querySelectorAll('#tbmAttGrid .tbm-slot:not(.is-tail)')];
  assert.equal(vis4[0].querySelector('.tbm-slot-name').textContent, '김민서', '날짜·교대가 바뀌면 고정 성명이 사라진다');
  assert.equal(vis4[1].querySelector('.tbm-slot-name').textContent, '박지수');
  assert.ok(vis4[0].querySelector('.tbm-sig-cta'));

  /* 명단보다 서명이 많으면 기존 숫자만 유지 */
  const overKey = nextDate + '_night_' + crew;
  w.localStorage.setItem('jisu-tbm-logs-v1', JSON.stringify({ [overKey]: { key: overKey, shiftDate: nextDate, shift: 'night', crew, dept: '한성', updatedAt: Date.now(), attendees: ['김민서', '박지수', '최현수'].map((nm, i) => ({ name: nm, sig: PNG, at: Date.now(), atText: '19:00', uid: 'w', slot: i })) } }));
  w.JISU_TBM.close(true); await sleep(60);
  w.dispatchEvent(new w.StorageEvent('storage', { key: 'jisu-tbm-logs-v1' }));
  await sleep(60);
  w.JISU_TBM.renderBadge(d.getElementById('shiftCrewBadge'), { shift: 'night', shiftDate: nextDate, today: nextDate }, [crew]);
  await sleep(60);
  assert.equal(d.querySelector('#shiftCrewBadge .scb-crew-btn .scb-cnt').textContent, '3', '명단보다 서명이 많을 때 기존 숫자만 유지해야 한다');

  /* RTDB 실시간 명단 병합 (다른 기기가 더 새 updatedAt 으로 쓴 것으로 시뮬레이션) */
  await w.firebase.database().ref('jisu/state/tbm_roster/' + crew).set({ names: ['이현수'], updatedAt: Date.now() + 100000, updatedBy: 'w_other' });
  await sleep(250);
  assert.deepEqual(Array.from(w.JISU_TBM.roster(crew)), ['이현수'], 'RTDB 고정 명단 실시간 병합이 반영되지 않았다');
  assert.ok(fake.state.listeners.some(l => l.path === 'jisu/state/tbm_roster'), 'RTDB tbm_roster 구독이 없다');
  assert.deepEqual(errors.filter(e => !/firebase|auth/i.test(e)), [], '예기치 않은 페이지 오류: ' + errors.join(' | '));
});

test('⑥ 금일작업내용 — 달력 예약(jisu-schedule-v1) 연동 · applied/closed/done/notice 제외 · 중복 제거 · 파트 분리(생산/포장/입출하/피치/전체)', async () => {
  const cmds = [
    { id: 'c1', target: 'production-a', kind: 'instruction', text: '생산A 75 TON 배차', at: '08:10', day: '2026-12-23' },
    { id: 'c2', target: 'packaging', kind: 'instruction', text: '2동 포장 12 LOT', at: '08:15', day: '2026-12-23' },
    { id: 'c3', target: 'packaging-d', kind: 'instruction', text: '창고 출고분 포장', at: '08:20', day: '2026-12-23' },
    { id: 'c4', target: 'outbound:L1', kind: 'instruction', text: 'L1 120 TON 상차', at: '08:25', day: '2026-12-23' },
    { id: 'c5', target: 'pitch', kind: 'instruction', text: '피치 3호기 투입', at: '08:30', day: '2026-12-23' },
    { id: 'c6', target: 'production-b', kind: 'notice', text: '생산B 공지 문구', at: '08:35', day: '2026-12-23' },
    { id: 'c7', target: 'production-c', kind: 'instruction', text: '완료된 생산C', closed: true, day: '2026-12-23' }
  ];
  const sch = [
    { id: 's1', date: '2026-12-23', target: 'inbound', kind: 'instruction', text: '입고 60 TON 하차' },
    { id: 's2', date: '2026-12-23', target: 'production-a', kind: 'instruction', text: '생산A 75 TON 배차' },
    { id: 's3', date: '2026-12-23', target: 'inbound', kind: 'instruction', text: '이미 반영된 입고', applied: true },
    { id: 's4', date: '2026-12-23', target: 'outbound', kind: 'instruction', text: '종료된 출고', closed: true },
    { id: 's5', date: '2026-12-23', target: 'packaging', kind: 'notice', text: '포장 공지' },
    { id: 's6', date: '2026-12-23', target: 'pitch', kind: 'instruction', text: '완료된 피치', done: true },
    { id: 's7', date: '2026-12-24', target: 'pitch', kind: 'instruction', text: '내일 피치 작업' },
    { id: 's8', date: '2026-12-23', target: 'environment', kind: 'instruction', text: '환경 정리' }
  ];
  const { w, d, errors, fake } = await load({ admin: true, shiftConfig: SHIFT_CFG, applyTime: { hour: 99, minute: 0 }, fixedNow: new Date('2026-12-23T10:00:00+09:00').getTime(), storage: { 'jisu-commands-v1': cmds, 'jisu-schedule-v1': sch } });
  const btn = d.querySelector('#shiftCrewBadge .scb-crew-btn');
  assert.ok(btn);
  const crew = btn.getAttribute('data-crew'), shiftDate = btn.getAttribute('data-shift-date'), shift = btn.getAttribute('data-shift');
  assert.equal(shiftDate, '2026-12-23');

  btn.dispatchEvent(new w.MouseEvent('click', { bubbles: true, cancelable: true }));
  await sleep(150);
  const work = d.getElementById('tbmWork').value;
  assert.ok(work.startsWith('[생산]\n[생산A] 생산A 75 TON 배차'), '전체 보기 첫 섹션이 생산이 아니다: ' + JSON.stringify(work));
  assert.ok(work.includes('[포장]\n[포장] 2동 포장 12 LOT\n[포장(3동)] 창고 출고분 포장'), work);
  assert.ok(work.includes('[입출하]'), work);
  assert.ok(work.includes('L1 120 TON 상차') && work.includes('[입고] 입고 60 TON 하차'), work);
  assert.ok(work.includes('[피치]\n[피치] 피치 3호기 투입'), work);
  assert.ok(work.includes('[기타]\n[환경] 환경 정리'), work);
  assert.ok(!work.includes('이미 반영된 입고'), 'applied 예약이 포함됐다');
  assert.ok(!work.includes('종료된 출고'), 'closed 예약이 포함됐다');
  assert.ok(!work.includes('포장 공지'), 'notice 예약이 포함됐다');
  assert.ok(!work.includes('완료된 피치'), 'done 예약이 포함됐다');
  assert.ok(!work.includes('내일 피치 작업'), '다른 날짜 예약이 포함됐다');
  assert.ok(!work.includes('생산B 공지 문구') && !work.includes('완료된 생산C'), '공지/종료 작업이 포함됐다');
  assert.equal(work.split('생산A 75 TON 배차').length - 1, 1, '금일작업+달력 예약 같은 내용이 중복됐다');

  /* 파트 탭 5개 + 탭 전환 시 해당 파트 작업내용만 */
  assert.deepEqual([...d.querySelectorAll('#tbmPartTabs [data-tbm-part-tab]')].map(b => b.textContent), ['전체', '생산', '포장', '입출하', '피치']);
  assert.equal(d.querySelector('#tbmPartTabs [aria-selected="true"]').getAttribute('data-tbm-part-tab'), 'all');
  d.querySelector('[data-tbm-part-tab="production"]').dispatchEvent(new w.MouseEvent('click', { bubbles: true, cancelable: true }));
  await sleep(80);
  assert.equal(w.JISU_TBM.state().part, 'production');
  assert.equal(w.JISU_TBM.state().key, shiftDate + '_' + shift + '_' + crew + '_production', '생산 파트 저장 키가 다르다');
  assert.equal(d.getElementById('tbmWork').value, '[생산A] 생산A 75 TON 배차');
  d.querySelector('[data-tbm-part-tab="packaging"]').dispatchEvent(new w.MouseEvent('click', { bubbles: true, cancelable: true }));
  await sleep(60);
  assert.equal(d.getElementById('tbmWork').value, '[포장] 2동 포장 12 LOT\n[포장(3동)] 창고 출고분 포장');
  d.querySelector('[data-tbm-part-tab="inout"]').dispatchEvent(new w.MouseEvent('click', { bubbles: true, cancelable: true }));
  await sleep(60);
  assert.equal(d.getElementById('tbmWork').value, 'L1 120 TON 상차\n[입고] 입고 60 TON 하차');
  d.querySelector('[data-tbm-part-tab="pitch"]').dispatchEvent(new w.MouseEvent('click', { bubbles: true, cancelable: true }));
  await sleep(60);
  assert.equal(d.getElementById('tbmWork').value, '[피치] 피치 3호기 투입');

  /* 피치 파트 편집 → 전체 탭 전환 시 파트별 별도 키로 저장, 전체 내용은 따로 유지 */
  d.getElementById('tbmWork').value = '[피치] 피치 3호기 투입\n추가 지시';
  d.getElementById('tbmWork').dispatchEvent(new w.Event('input', { bubbles: true }));
  d.querySelector('[data-tbm-part-tab="all"]').dispatchEvent(new w.MouseEvent('click', { bubbles: true, cancelable: true }));
  await sleep(80);
  const cached = JSON.parse(w.localStorage.getItem('jisu-tbm-logs-v1') || '{}');
  assert.ok(cached[shiftDate + '_' + shift + '_' + crew + '_pitch'], '피치 파트가 별도 키({날짜}_{교대}_{조}_pitch)로 저장되지 않았다');
  assert.ok(cached[shiftDate + '_' + shift + '_' + crew + '_pitch'].workContent.includes('추가 지시'));
  assert.ok(d.getElementById('tbmWork').value.startsWith('[생산]'), '전체 탭 내용이 파트와 따로 유지되지 않는다');
  d.querySelector('[data-tbm-part-tab="pitch"]').dispatchEvent(new w.MouseEvent('click', { bubbles: true, cancelable: true }));
  await sleep(60);
  assert.ok(d.getElementById('tbmWork').value.includes('추가 지시'), '파트별 저장 내용이 다시 불러와지지 않았다');
  d.getElementById('tbmSaveBtn').dispatchEvent(new w.MouseEvent('click', { bubbles: true, cancelable: true }));
  await sleep(200);
  assert.ok(fake.state.log.some(x => x.op === 'set' && x.path === 'jisu/state/tbm_logs/' + shiftDate + '_' + shift + '_' + crew + '_pitch'), '파트별 RTDB 저장 경로가 다르다');
  assert.equal(w.JISU_TBM.autoWorkText(shiftDate, 'pitch'), '[피치] 피치 3호기 투입');
  assert.ok(w.JISU_TBM.autoWorkText(shiftDate, 'all').includes('[생산]'));
  assert.deepEqual(errors.filter(e => !/firebase|auth/i.test(e)), [], '예기치 않은 페이지 오류: ' + errors.join(' | '));
});

test('⑧ 정적 — 고정 명단 기본값·명단 관리 UI·1열 서명표(인쇄 4쌍×10행)·파트 탭 마크업', () => {
  assert.ok(INDEX.includes("var TBM_ROSTER_KEY = 'jisu-tbm-roster-v1'"), '명단 localStorage 키가 없다');
  assert.ok(INDEX.includes("var DEFAULT_ROSTER = ['윤성용', '김민서'];"), '초기 기본 명단이 윤성용·김민서가 아니다');
  assert.ok(INDEX.includes("db.ref(ROOT + '/state/tbm_roster/' + crew).set(payload)"), 'RTDB 명단 쓰기 경로가 없다');
  assert.ok(INDEX.includes("db.ref(ROOT + '/state/tbm_roster').on('value'"), 'RTDB 명단 실시간 구독이 없다');
  assert.ok(INDEX.includes('id="tbmRosterOpen"') && INDEX.includes('id="tbmRoster"') && INDEX.includes('id="tbmRosterSave"'), '명단 관리 UI 가 없다');
  assert.ok(INDEX.includes('id="tbmPadFixWrap"') && INDEX.includes('id="tbmPadFix"'), '명단에 고정 체크박스가 없다');
  assert.ok(INDEX.includes('.tbm-att-grid{display:block;border:1.6px solid #111827;}'), '화면 1열 서명표 스타일이 없다');
  assert.ok(INDEX.includes('.tbm-paircol + .tbm-paircol .tbm-pair-h{display:none;}'), '2번째 쌍 헤더 숨김 스타일이 없다');
  assert.ok(INDEX.includes('.tbm-slot.is-tail{display:none;}'), '꼬리 빈칸 숨김 스타일이 없다');
  assert.ok(INDEX.includes('body.tbm-printing #tbmModal .tbm-att-grid{display:grid !important;grid-template-columns:repeat(4,1fr) !important;}'), '인쇄 4쌍 복원 스타일이 없다');
  assert.ok(INDEX.includes('body.tbm-printing #tbmModal .tbm-slot.is-tail{display:grid !important;}'), '인쇄 꼬리 빈칸 포함 스타일이 없다');
  assert.ok(INDEX.includes('body.tbm-printing #tbmModal .tbm-sig-cta{display:none !important;}'), '인쇄에서 서명 안내 숨김 스타일이 없다');
  assert.ok(INDEX.includes('id="tbmPartTabs"'), '파트 탭 컨테이너가 없다');
  assert.ok(INDEX.includes('var TBM_PARTS = ['), 'TBM_PARTS 정의가 없다');
  ['production', 'packaging', 'inout', 'pitch'].forEach(k => assert.ok(INDEX.includes("key: '" + k + "'"), '파트 정의 누락: ' + k));
  assert.ok(INDEX.includes("toast('고정 명단이 저장되었습니다."), '명단 저장 토스트가 없다');
  assert.ok(INDEX.includes('b.textContent = nm'), '명단 성명이 textContent 로 렌더되지 않는다');
  /* <style> / 스크립트 문법은 ① 에서 확인 */
  assert.ok(INDEX.includes('.tbm-slot-name,.tbm-slot-sig{border:0;'), '기존 서명 칸 스타일이 보존되지 않았다');
});

/* ── 2026-12-23 RTDB 실시간 연동 버그 회귀 테스트 ─────────────────────────
   · 규칙(database.rules.json)을 실제로 강제하는 가짜 Firebase — 비인증 구독은
     PERMISSION_DENIED 로 리스너가 중단되고, 로그인(claims) 후에만 읽기·쓰기가 허용된다. */
function makeRuleFake(opts) {
  opts = opts || {};
  const state = { tree: {}, listeners: [], log: [], failWrites: false, requireAuth: opts.requireAuth !== false };
  let currentUser = null;
  const authCbs = [];
  const clone = v => (v === undefined ? undefined : JSON.parse(JSON.stringify(v)));
  const parts = p => String(p || '').split('/').filter(Boolean);
  function getAt(p) { let cur = state.tree; for (const k of parts(p)) { if (!cur || typeof cur !== 'object') return undefined; cur = cur[k]; } return cur; }
  function setAt(p, v) {
    const ps = parts(p);
    if (!ps.length) { state.tree = clone(v) || {}; return; }
    let cur = state.tree;
    for (let i = 0; i < ps.length - 1; i++) { if (!cur[ps[i]] || typeof cur[ps[i]] !== 'object') cur[ps[i]] = {}; cur = cur[ps[i]]; }
    if (v === null || v === undefined) delete cur[ps[ps.length - 1]]; else cur[ps[ps.length - 1]] = clone(v);
  }
  function snap(p, v) { const val = clone(v === undefined ? null : v); return { key: parts(p).pop() || null, val: () => clone(val), exists: () => val !== null }; }
  function allowed(p) {
    if (!state.requireAuth) return true;
    const claims = currentUser && currentUser.claims;
    if (p === 'jisu/state' || p.startsWith('jisu/state/')) return !!claims && (claims.role === 'admin' || claims.approved === true);
    return true;
  }
  const related = (a, b) => { const A = parts(a).join('/'), B = parts(b).join('/'); return A === B || A.startsWith(B + '/') || B.startsWith(A + '/') || !A || !B; };
  function notify(changed) {
    state.listeners.slice().forEach(l => {
      if (related(l.path, changed)) setTimeout(() => { if (state.listeners.indexOf(l) >= 0) l.cb(snap(l.path, getAt(l.path))); }, 0);
    });
  }
  function ref(path) {
    const p = parts(path).join('/');
    return {
      on(ev, cb, errCb) {
        if (ev !== 'value') return cb;
        if (!allowed(p)) {
          state.log.push({ op: 'on-denied', path: p });
          setTimeout(() => { try { if (errCb) errCb({ code: 'PERMISSION_DENIED' }); } catch (_) { } }, 0);
          return cb;
        }
        state.listeners.push({ path: p, cb, errCb });
        state.log.push({ op: 'on', path: p });
        setTimeout(() => { if (state.listeners.some(l => l.cb === cb)) cb(snap(p, getAt(p))); }, 0);
        return cb;
      },
      off(ev, cb) {
        state.log.push({ op: 'off', path: p, cb: !!cb });
        for (let i = state.listeners.length - 1; i >= 0; i--) {
          const l = state.listeners[i];
          if (l.path === p && (!cb || l.cb === cb)) state.listeners.splice(i, 1);
        }
      },
      set(v) {
        state.log.push({ op: 'set', path: p });
        if (state.failWrites || !allowed(p)) return Promise.reject({ code: 'PERMISSION_DENIED' });
        setAt(p, v); notify(p);
        return Promise.resolve();
      }
    };
  }
  const db = { ref };
  const authApi = {
    get currentUser() { return currentUser; },
    onAuthStateChanged(cb) {
      authCbs.push(cb);
      setTimeout(() => { try { cb(currentUser); } catch (_) { } }, 0);
      return () => { const i = authCbs.indexOf(cb); if (i >= 0) authCbs.splice(i, 1); };
    },
    signIn(u) { currentUser = u; state.log.push({ op: 'signIn', uid: u && u.uid }); authCbs.slice().forEach(cb => setTimeout(() => cb(u), 0)); },
    signOut() { currentUser = null; state.log.push({ op: 'signOut' }); authCbs.slice().forEach(cb => setTimeout(() => cb(null), 0)); }
  };
  const firebase = { apps: [], initializeApp(cfg) { this.apps.push(cfg); return {}; }, database() { return db; } };
  if (opts.withAuth !== false) firebase.auth = () => authApi;
  return {
    firebase, state, authApi,
    setServer: (p, v) => { setAt(p, v); notify(p); },
    getServer: p => clone(getAt(p)),
    enableAuth() { firebase.auth = () => authApi; },
    killListeners(path) {
      state.listeners.filter(l => l.path === path).forEach(l => {
        const i = state.listeners.indexOf(l); if (i >= 0) state.listeners.splice(i, 1);
        try { if (l.errCb) l.errCb({ code: 'PERMISSION_DENIED' }); } catch (_) { }
      });
    }
  };
}

async function drawAndSaveSignature(w, d) {
  const cv = d.getElementById('tbmPadCanvas');
  cv.dispatchEvent(new w.MouseEvent('mousedown', { bubbles: true, cancelable: true, clientX: 20, clientY: 20, button: 0 }));
  cv.dispatchEvent(new w.MouseEvent('mousemove', { bubbles: true, cancelable: true, clientX: 160, clientY: 70 }));
  cv.dispatchEvent(new w.MouseEvent('mouseup', { bubbles: true, cancelable: true, clientX: 160, clientY: 70 }));
  await sleep(30);
  d.getElementById('tbmPadSave').dispatchEvent(new w.MouseEvent('click', { bubbles: true, cancelable: true }));
  await sleep(180);
}

test('⑦ RTDB 재연결 — SDK 지연 로드 · 초기 비인증 PERMISSION_DENIED 뒤 로그인 이벤트로 tbm_logs·tbm_roster 재구독 · 중복 리스너 방지(off→on)', async () => {
  const fake = makeRuleFake({ withAuth: false, requireAuth: true });
  const { w, d, errors } = await load({ admin: true, shiftConfig: SHIFT_CFG, fake, deferFirebase: true, wait: 500 });
  assert.equal(w.firebase, undefined, '지연 로드 시나리오인데 firebase 가 먼저 있다');
  assert.equal(fake.state.log.filter(x => x.op === 'on').length, 0, 'SDK 로드 전에 구독이 있었다');

  /* SDK 가 나중에 도착 → 재시도 타이머가 앱 초기화 + 비인증 구독 시도(PERMISSION_DENIED) */
  w.firebase = fake.firebase;
  await sleep(1400);
  assert.equal(fake.firebase.apps.length, 1, '지연 로드된 firebase 앱이 초기화되지 않았다');
  assert.ok(fake.state.log.some(x => x.op === 'on-denied' && x.path === 'jisu/state/tbm_logs'), '비인증 tbm_logs 구독 시도가 없다');
  assert.ok(fake.state.log.some(x => x.op === 'on-denied' && x.path === 'jisu/state/tbm_roster'), '비인증 tbm_roster 구독 시도가 없다');
  const lCount = p => fake.state.listeners.filter(l => l.path === p).length;
  assert.equal(lCount('jisu/state/tbm_logs'), 0, '비인증인데 리스너가 남아 있다');
  assert.equal(lCount('jisu/state/tbm_roster'), 0, '비인증인데 리스너가 남아 있다');

  /* 로그인 완료(role: admin) + jisu-auth-changed → 재구독 성공 */
  fake.enableAuth();
  fake.authApi.signIn({ uid: 'admin:jisu', claims: { role: 'admin', approved: true } });
  d.dispatchEvent(new w.CustomEvent('jisu-auth-changed'));
  await sleep(350);
  assert.equal(lCount('jisu/state/tbm_logs'), 1, '로그인 후 tbm_logs 재구독이 정확히 1개가 아니다');
  assert.equal(lCount('jisu/state/tbm_roster'), 1, '로그인 후 tbm_roster 재구독이 정확히 1개가 아니다');
  const logIdx = fake.state.log.findIndex(x => x.op === 'on' && x.path === 'jisu/state/tbm_logs');
  const deniedIdx = fake.state.log.findIndex(x => x.op === 'on-denied' && x.path === 'jisu/state/tbm_logs');
  assert.ok(logIdx > deniedIdx && deniedIdx >= 0, 'PERMISSION_DENIED 이후 tbm_logs 재구독 순서가 아니다');
  assert.ok(fake.state.log.findIndex(x => x.op === 'on' && x.path === 'jisu/state/tbm_roster') > fake.state.log.findIndex(x => x.op === 'on-denied' && x.path === 'jisu/state/tbm_roster'), 'PERMISSION_DENIED 이후 tbm_roster 재구독 순서가 아니다');

  /* 중복 방지 — 같은 로그인에서 이벤트를 여러 번 보내도 리스너는 1개 */
  for (let i = 0; i < 3; i++) d.dispatchEvent(new w.CustomEvent('jisu-auth-changed'));
  await sleep(180);
  assert.equal(lCount('jisu/state/tbm_logs'), 1);
  assert.equal(lCount('jisu/state/tbm_roster'), 1);
  assert.equal(fake.state.log.filter(x => x.op === 'on' && x.path === 'jisu/state/tbm_logs').length, 1, '중복 on 이 생겼다');

  /* 로그아웃(onAuthStateChanged null) → off · 다시 로그인(다른 uid) → off→on 재구독 */
  fake.authApi.signOut();
  await sleep(180);
  assert.equal(lCount('jisu/state/tbm_logs'), 0, '로그아웃 시 tbm_logs 구독이 해제되지 않았다');
  assert.equal(lCount('jisu/state/tbm_roster'), 0, '로그아웃 시 tbm_roster 구독이 해제되지 않았다');
  assert.ok(fake.state.log.some(x => x.op === 'off' && x.path === 'jisu/state/tbm_logs'), '로그아웃 off 가 없다');
  const mark = fake.state.log.length;
  fake.authApi.signIn({ uid: 'admin:jisu2', claims: { role: 'admin', approved: true } });
  await sleep(300);
  assert.equal(lCount('jisu/state/tbm_logs'), 1, 'onAuthStateChanged 재로그인 후 tbm_logs 재구독 실패');
  assert.equal(lCount('jisu/state/tbm_roster'), 1, 'onAuthStateChanged 재로그인 후 tbm_roster 재구독 실패');
  assert.ok(fake.state.log.slice(mark).some(x => x.op === 'on' && x.path === 'jisu/state/tbm_logs'), '재로그인 on 이 없다');

  /* 리스너가 PERMISSION_DENIED 로 죽은 뒤 jisu-auth-changed → off→on 으로 다시 붙는다 */
  const beforeKill = fake.state.log.filter(x => x.op === 'on' && x.path === 'jisu/state/tbm_logs').length;
  fake.killListeners('jisu/state/tbm_logs');
  assert.equal(lCount('jisu/state/tbm_logs'), 0);
  d.dispatchEvent(new w.CustomEvent('jisu-auth-changed'));
  await sleep(300);
  assert.equal(lCount('jisu/state/tbm_logs'), 1, '끊긴 리스너가 이벤트 후 다시 붙지 않았다');
  assert.equal(fake.state.log.filter(x => x.op === 'on' && x.path === 'jisu/state/tbm_logs').length, beforeKill + 1);

  /* 로그인 상태에서 타 기기 변경이 실제로 반영된다 */
  const btn = d.querySelector('#shiftCrewBadge .scb-crew-btn');
  assert.ok(btn, '사이드바 TBM 버튼이 없다');
  const crew = btn.getAttribute('data-crew'), shiftDate = btn.getAttribute('data-shift-date'), shift = btn.getAttribute('data-shift');
  const key = shiftDate + '_' + shift + '_' + crew;
  fake.setServer('jisu/state/tbm_logs/' + key, { shiftDate, shift, crew, dept: '한성', updatedAt: Date.now() + 5000, updatedBy: 'w_other', attendees: [{ name: '윤성용', sig: PNG, at: Date.now(), atText: '10:30', uid: 'w_other', slot: 0 }] });
  await sleep(300);
  const cnt = d.querySelector('#shiftCrewBadge .scb-crew-btn[data-crew="' + crew + '"] .scb-cnt');
  assert.equal(cnt.textContent, '1/2', '재구독된 tbm_logs 리스너가 타 기기 변경을 배지에 반영하지 않았다');
  assert.ok(!errors.filter(e => !/firebase|auth/i.test(e)).length, '예기치 않은 페이지 오류: ' + errors.join(' | '));
});

test('⑦-b 서명 완료 즉시 RTDB 쓰기(remoteWrite) · 실패 시 명확한 토스트 경고 · 로컬 저장 유지', async () => {
  const fake = makeRuleFake({ withAuth: false, requireAuth: false });
  const { w, d, errors } = await load({ admin: true, shiftConfig: SHIFT_CFG, fake, canvasStub: true });
  const btn = d.querySelector('#shiftCrewBadge .scb-crew-btn');
  const crew = btn.getAttribute('data-crew'), shiftDate = btn.getAttribute('data-shift-date'), shift = btn.getAttribute('data-shift');
  const key = shiftDate + '_' + shift + '_' + crew;

  btn.dispatchEvent(new w.MouseEvent('click', { bubbles: true, cancelable: true }));
  await sleep(150);
  d.querySelector('#tbmAttGrid .tbm-slot:not(.is-tail) .tbm-slot-sig').dispatchEvent(new w.MouseEvent('click', { bubbles: true, cancelable: true }));
  await sleep(100);
  assert.equal(d.getElementById('tbmPad').hidden, false, '서명 패드가 열리지 않았다');
  assert.equal(d.getElementById('tbmPadName').value, '윤성용');
  const setsBefore = fake.state.log.filter(x => x.op === 'set' && x.path === 'jisu/state/tbm_logs/' + key).length;
  await drawAndSaveSignature(w, d);

  /* 상단 저장 버튼을 따로 누르지 않아도 서명 완료 즉시 RTDB 로 set 된다 */
  const setsAfter = fake.state.log.filter(x => x.op === 'set' && x.path === 'jisu/state/tbm_logs/' + key);
  assert.equal(setsAfter.length, setsBefore + 1, '서명 완료 직후 RTDB 쓰기(remoteWrite)가 호출되지 않았다');
  const srv = fake.getServer('jisu/state/tbm_logs/' + key);
  assert.ok(srv && Array.isArray(srv.attendees) && srv.attendees.length === 1, '서명자가 RTDB 에 저장되지 않았다');
  assert.equal(srv.attendees[0].name, '윤성용');
  assert.ok(/^data:image\/png;base64,/.test(srv.attendees[0].sig));
  assert.ok(d.getElementById('tbmToast').textContent.includes('윤성용 님 서명이'), '서명 저장 안내 토스트가 없다');
  assert.ok(!d.getElementById('tbmToast').textContent.includes('DB 저장에 실패'), '성공했는데 실패 토스트가 떴다');
  assert.ok(d.getElementById('tbmSaveState').textContent.includes('저장됨'), '저장 상태가 저장됨이 아니다');

  /* 쓰기 실패(PERMISSION_DENIED 등) — 로컬 저장은 유지하고 실패 토스트를 분명히 띄운다 */
  fake.state.failWrites = true;
  d.querySelectorAll('#tbmAttGrid .tbm-slot:not(.is-tail) .tbm-slot-sig')[1].dispatchEvent(new w.MouseEvent('click', { bubbles: true, cancelable: true }));
  await sleep(100);
  assert.equal(d.getElementById('tbmPadName').value, '김민서');
  await drawAndSaveSignature(w, d);
  assert.ok(d.getElementById('tbmToast').textContent.includes('DB 저장에 실패했습니다'), '쓰기 실패 토스트가 없다: ' + d.getElementById('tbmToast').textContent);
  assert.ok(d.getElementById('tbmSaveState').textContent.includes('저장 실패'), '저장 상태에 실패가 표시되지 않았다: ' + d.getElementById('tbmSaveState').textContent);
  const cached = JSON.parse(w.localStorage.getItem('jisu-tbm-logs-v1') || '{}')[key];
  assert.equal(cached.attendees.length, 2, '쓰기 실패 시 로컬 저장이 유지되지 않았다');
  assert.ok(!errors.filter(e => !/firebase|auth/i.test(e)).length, '예기치 않은 페이지 오류: ' + errors.join(' | '));
});

test('⑦-c 타 기기 변경 수신 — 배지 0/2→1/2 · 열려 있는 모달 즉시 갱신 · 병합 기록 key 보장(rr.key=k)', async () => {
  const fake = makeRuleFake({ withAuth: false, requireAuth: false });
  const { w, d, errors } = await load({ admin: true, shiftConfig: SHIFT_CFG, fake });
  const btn = d.querySelector('#shiftCrewBadge .scb-crew-btn');
  const crew = btn.getAttribute('data-crew'), shiftDate = btn.getAttribute('data-shift-date'), shift = btn.getAttribute('data-shift');
  const key = shiftDate + '_' + shift + '_' + crew;
  assert.equal(btn.querySelector('.scb-cnt').textContent, '0/2', '초기 배지가 0/2 가 아니다');

  /* 모달을 열어 둔 상태 */
  btn.dispatchEvent(new w.MouseEvent('click', { bubbles: true, cancelable: true }));
  await sleep(150);
  assert.equal(d.getElementById('tbmModal').hidden, false);
  assert.ok(d.querySelector('#tbmAttGrid .tbm-slot:not(.is-tail) .tbm-sig-cta'), '처음엔 고정 성명 미서명 상태여야 한다');

  /* RTDB 원본에는 key 필드가 없다(실제 Firebase snap.val() 과 동일) */
  fake.setServer('jisu/state/tbm_logs/' + key, {
    shiftDate, shift, crew, dept: '한성', workContent: '타 기기에서 수정한 작업내용',
    updatedAt: Date.now() + 5000, updatedBy: 'w_other',
    attendees: [{ name: '윤성용', sig: PNG, at: Date.now(), atText: '10:30', uid: 'w_other', slot: 0 }]
  });
  await sleep(400);

  const cnt = d.querySelector('#shiftCrewBadge .scb-crew-btn[data-crew="' + crew + '"] .scb-cnt');
  assert.equal(cnt.textContent, '1/2', '타 기기 변경이 배지 1/2 로 반영되지 않았다');
  const merged = JSON.parse(w.localStorage.getItem('jisu-tbm-logs-v1') || '{}')[key];
  assert.equal(merged.key, key, 'RTDB 병합 기록에 key(rr.key=k)가 보장되지 않았다');
  assert.equal(merged.attendees[0].name, '윤성용');
  /* 열려 있는 모달 즉시 갱신 */
  const vis = [...d.querySelectorAll('#tbmAttGrid .tbm-slot:not(.is-tail)')];
  assert.ok(vis[0].querySelector('img.tbm-sig-img'), '열린 모달의 서명표에 타 기기 서명이 즉시 그려지지 않았다');
  assert.equal(vis[0].querySelector('.tbm-sig-cta'), null);
  assert.equal(d.getElementById('tbmWork').value, '타 기기에서 수정한 작업내용', '열린 모달의 작업내용이 즉시 갱신되지 않았다');
  assert.ok(d.getElementById('tbmSignCount').textContent.includes('서명 1'), '서명 카운트가 갱신되지 않았다');

  /* 원격 고정 명단 변경도 열린 모달에 즉시 반영 */
  fake.setServer('jisu/state/tbm_roster/' + crew, { names: ['김민서', '박지수'], updatedAt: Date.now() + 9000, updatedBy: 'w_other' });
  await sleep(300);
  const vis2 = [...d.querySelectorAll('#tbmAttGrid .tbm-slot:not(.is-tail)')];
  assert.equal(vis2[0].querySelector('.tbm-slot-name').textContent, '김민서');
  assert.equal(vis2[1].querySelector('.tbm-slot-name').textContent, '박지수');
  assert.ok(!errors.filter(e => !/firebase|auth/i.test(e)).length, '예기치 않은 페이지 오류: ' + errors.join(' | '));
});

test('⑧-2 TBM 현장 사진 — 서명표 아래·TBM 순서 위 배치 · PHOTO/갤러리 버튼 · 추가(압축)→localStorage+RTDB · 실시간 수신 · 갤러리 열기/삭제 · 인쇄 CSS', async () => {
  /* 정적 사양 */
  const idxAtt = INDEX.indexOf('id="tbmAttGrid"');
  const idxPhoto = INDEX.indexOf('id="tbmPhotoSec"');
  const idxOrder = INDEX.indexOf('<!-- TBM 순서 -->');
  assert.ok(idxAtt > 0 && idxPhoto > idxAtt && idxOrder > idxPhoto, 'TBM 사진 섹션이 참석자 서명표 아래·TBM 순서 위에 있지 않다');
  assert.ok(INDEX.includes('id="tbmPhotoCount"') && INDEX.includes('id="tbmPhotoStackBtn"') && INDEX.includes('id="tbmPhotoBtn"'));
  assert.ok(INDEX.includes('id="tbmPhotoInput" accept="image/*" capture="environment" multiple hidden'), 'PHOTO 파일 입력(capture=environment)이 없다');
  assert.ok(INDEX.includes('TBM_PHOTO_MAX_W = 1280') && INDEX.includes('TBM_PHOTO_QUALITY = 0.72'), '사진 리사이즈·압축 설정(1280px·0.72)이 없다');
  assert.ok(INDEX.includes("db.ref(ROOT + '/state/tbm_photos/' + key).set(payload)"), 'tbm_photos RTDB 쓰기 경로가 없다');
  assert.ok(INDEX.includes("db.ref(ROOT + '/state/tbm_photos').on('value'"), 'tbm_photos 실시간 구독이 없다');
  assert.ok(INDEX.includes('body.tbm-printing #tbmModal .tbm-photo-tools{display:none !important;}'), '인쇄에서 촬영/갤러리 버튼 숨김 규칙이 없다');
  assert.ok(INDEX.includes('body.tbm-printing #tbmModal .tbm-photo-sec.is-empty{display:none !important;}'), '인쇄에서 빈 사진 섹션 숨김 규칙이 없다');
  assert.ok(INDEX.includes('body.tbm-printing #tbmModal .tbm-photo-thumb{width:22mm !important;height:16.5mm !important;'), '인쇄 썸네일 규칙이 없다');

  const fake = makeRuleFake({ withAuth: false, requireAuth: false });
  const { w, d, errors } = await load({ admin: true, shiftConfig: SHIFT_CFG, fake, canvasStub: true, imageStub: true });
  const btn = d.querySelector('#shiftCrewBadge .scb-crew-btn');
  const crew = btn.getAttribute('data-crew'), shiftDate = btn.getAttribute('data-shift-date'), shift = btn.getAttribute('data-shift');
  const key = shiftDate + '_' + shift + '_' + crew;
  btn.dispatchEvent(new w.MouseEvent('click', { bubbles: true, cancelable: true }));
  await sleep(150);
  assert.equal(d.getElementById('tbmPhotoCount').textContent, 'TBM 현장 사진 (0장)');
  assert.equal(d.getElementById('tbmPhotoSec').classList.contains('is-empty'), true);
  assert.ok(d.getElementById('tbmPhotoStackBtn').querySelector('.ob-stack-card.c1'), '겹친 사진 스택 아이콘이 없다');
  assert.equal(d.getElementById('tbmPhotoBtn').textContent, 'PHOTO');
  assert.equal(d.getElementById('tbmPhotoStrip').hidden, true);

  /* PHOTO 입력(change) → 리사이즈·압축 → localStorage + RTDB jisu/state/tbm_photos/{key} */
  const input = d.getElementById('tbmPhotoInput');
  const f1 = new w.File(['fake-image-bytes'], 'tbm1.jpg', { type: 'image/jpeg' });
  Object.defineProperty(input, 'files', { configurable: true, value: [f1] });
  input.dispatchEvent(new w.Event('change', { bubbles: true }));
  await sleep(350);
  assert.ok(fake.state.log.some(x => x.op === 'set' && x.path === 'jisu/state/tbm_photos/' + key), '사진 추가 시 RTDB jisu/state/tbm_photos/{key} 쓰기가 없다');
  const srv = fake.getServer('jisu/state/tbm_photos/' + key);
  assert.equal(srv.photos.length, 1, 'RTDB 에 사진이 1장 저장되지 않았다');
  assert.equal(srv.photos[0].name, 'tbm1.jpg');
  assert.ok(/^data:image\/(jpeg|png|webp);base64,/.test(srv.photos[0].data));
  assert.equal(d.getElementById('tbmPhotoCount').textContent, 'TBM 현장 사진 (1장)');
  assert.equal(d.getElementById('tbmPhotoSec').classList.contains('is-empty'), false);
  assert.equal(d.getElementById('tbmPhotoStrip').hidden, false);
  assert.equal(d.querySelectorAll('#tbmPhotoStrip .tbm-photo-thumb').length, 1);
  assert.ok(d.querySelector('#tbmPhotoStackBtn .c1 img'), '스택 첫 카드에 최근 사진 미리보기가 없다');
  assert.ok(d.getElementById('tbmToast').textContent.includes('TBM 현장 사진이 저장되었습니다'), '사진 저장 토스트가 없다');
  const localMap = JSON.parse(w.localStorage.getItem('jisu-tbm-photos-v1') || '{}');
  assert.equal(localMap[key].photos.length, 1, 'localStorage 사진 캐시가 없다');

  /* 2장째 추가(API) → 갤러리(라이트박스) 열기 · 다음 · 개별 삭제 */
  w.JISU_TBM.addPhoto(PNG, 'second.png');
  await sleep(200);
  assert.equal(w.JISU_TBM.photos().length, 2);
  assert.equal(d.querySelectorAll('#tbmPhotoStrip .tbm-photo-thumb').length, 2);
  d.getElementById('tbmPhotoStackBtn').dispatchEvent(new w.MouseEvent('click', { bubbles: true, cancelable: true }));
  await sleep(120);
  const lb = d.getElementById('obLightbox');
  assert.ok(lb && lb.classList.contains('is-open'), '갤러리 라이트박스가 열리지 않았다');
  assert.equal(d.getElementById('obLbCount').textContent, '1 / 2');
  assert.ok(String(d.getElementById('obLbImg').src).startsWith('data:image/'), '라이트박스 이미지가 없다');
  d.getElementById('obLbNext').dispatchEvent(new w.MouseEvent('click', { bubbles: true, cancelable: true }));
  await sleep(60);
  assert.equal(d.getElementById('obLbCount').textContent, '2 / 2');
  d.getElementById('obLbDel').dispatchEvent(new w.MouseEvent('click', { bubbles: true, cancelable: true }));
  await sleep(300);
  assert.equal(w.JISU_TBM.photos().length, 1, '갤러리 개별 삭제가 반영되지 않았다');
  assert.equal(d.querySelectorAll('#tbmPhotoStrip .tbm-photo-thumb').length, 1);
  assert.equal(d.getElementById('tbmPhotoCount').textContent, 'TBM 현장 사진 (1장)');
  assert.ok(lb.classList.contains('is-open') && d.getElementById('obLbCount').textContent === '1 / 1', '삭제 후 라이트박스가 남은 사진으로 갱신되지 않았다');
  d.getElementById('obLbClose').dispatchEvent(new w.MouseEvent('click', { bubbles: true, cancelable: true }));
  await sleep(80);
  assert.ok(!lb.classList.contains('is-open'), '라이트박스 닫기가 동작하지 않았다');

  /* 타 기기 사진 추가 실시간 수신 */
  fake.setServer('jisu/state/tbm_photos/' + key, { photos: [{ id: 'p_remote', name: 'remote.jpg', data: PNG, at: Date.now(), atText: '11:00', uid: 'w_other' }], updatedAt: Date.now() + 5000, updatedBy: 'w_other' });
  await sleep(300);
  assert.equal(w.JISU_TBM.photos().length, 1, '타 기기 사진 실시간 병합이 반영되지 않았다');
  assert.equal(w.JISU_TBM.photos()[0].id, 'p_remote');
  assert.equal(d.querySelector('#tbmPhotoStrip .tbm-photo-thumb img').getAttribute('src'), PNG);

  /* 사진 쓰기 실패 시 실패 토스트 */
  fake.state.failWrites = true;
  w.JISU_TBM.addPhoto(PNG, 'fail.png');
  await sleep(200);
  assert.ok(d.getElementById('tbmToast').textContent.includes('DB 저장에 실패했습니다'), '사진 쓰기 실패 토스트가 없다: ' + d.getElementById('tbmToast').textContent);
  assert.equal(w.JISU_TBM.photos().length, 2, '쓰기 실패 시 로컬 사진이 유지되지 않았다');
  assert.ok(!errors.filter(e => !/firebase|auth/i.test(e)).length, '예기치 않은 페이지 오류: ' + errors.join(' | '));
});

/* ── ⑧-3 TBM 순서 바 오른쪽 저장 버튼 (2026-12-23 수뽕 님 지시) ─────────
   · TBM 순서 회색 헤더 바 오른쪽에 컴팩트 "저장" 버튼 · 상단 저장 버튼과 완전히 같은 저장 함수
   · A4 인쇄에서는 숨김 · PC/모바일 레이아웃 · 야간 색상 */
test('⑧-3 TBM 순서 바 오른쪽 저장 버튼 — 하단에서 바로 저장(상단 저장과 동일 함수·RTDB 경로·토스트) · 인쇄 숨김 · PC/모바일 스타일', async () => {
  const reg = tbmRegion();
  /* 정적 — 마크업 */
  assert.match(reg, /<div class="tbm-bar tbm-bar-order" id="tbmOrderBar">\s*<span>TBM 순서<\/span>\s*<button type="button" class="tbm-bar-save" id="tbmOrderSaveBtn"[^>]*>저장<\/button>/, 'TBM 순서 바 오른쪽 저장 버튼 마크업이 없다');
  const idxBar = INDEX.indexOf('id="tbmOrderBar"');
  const idxBtn = INDEX.indexOf('id="tbmOrderSaveBtn"');
  const idxOrderTbl = INDEX.indexOf('<table class="tbm-tbl tbm-order">');
  assert.ok(idxBar > 0 && idxBtn > idxBar && idxOrderTbl > idxBtn, '하단 저장 버튼이 TBM 순서 바 안(TBM 순서 표 위)에 있지 않다');
  /* 정적 — CSS (PC · 모바일 · 야간 · 인쇄) */
  assert.ok(reg.includes('.tbm-bar-order{position:relative;height:26px;padding:0 64px;}'), 'PC TBM 순서 바 상대 위치·높이 스타일이 없다');
  assert.ok(reg.includes('.tbm-bar-save{position:absolute;right:5px;top:0;bottom:0;margin-top:auto;margin-bottom:auto;height:20px;padding:0 10px;border:0;border-radius:6px;background:#DEFF3B;color:#0f172a;'), '하단 저장 버튼 우측 배치·세로 중앙(top/bottom+margin:auto)·라임 색상 스타일이 없다');
  /* 2026-12-23 위치 고정 — transform:translateY(-50%) 의존 제거 · 전역 버튼 hover/focus/active 규칙을 #tbmModal 로 덮어쓰기 */
  const barSaveCss = (reg.match(/\.tbm-bar-save[^{}]*\{[^{}]*\}/g) || []).join('\n');
  assert.ok(barSaveCss.length > 0, '하단 저장 버튼 CSS 규칙이 없다');
  assert.ok(!/translateY\(-50%\)/.test(barSaveCss), '하단 저장 버튼 CSS 에 translateY(-50%) 의존이 남아 있다');
  assert.ok(reg.includes('#tbmModal .tbm-bar-save{transition:background-color .16s ease,opacity .16s ease !important;transform:none !important;scale:1 !important;translate:none !important;}'), '하단 저장 버튼 전역 버튼 모션(scale/translate) 무력화·전환 제한 규칙이 없다');
  assert.ok(reg.includes('#tbmModal .tbm-bar-save:hover,#tbmModal .tbm-bar-save:focus-visible{transform:none !important;scale:1 !important;translate:none !important;box-shadow:inset 0 0 0 1px rgba(15,23,42,.16) !important;z-index:auto;}'), 'hover/focus-visible 위치 고정 규칙이 없다');
  assert.ok(reg.includes('#tbmModal .tbm-bar-save:focus{transform:none !important;scale:1 !important;translate:none !important;'), ':focus 위치 고정 규칙이 없다');
  assert.ok(reg.includes('#tbmModal .tbm-bar-save:active{transform:scale(.97) !important;scale:1 !important;translate:none !important;'), ':active 위치 고정(scale .97만) 규칙이 없다');
  assert.ok(!/\.tbm-bar-save:active\{transform:translateY/.test(reg), '구 :active translateY(-50%) 규칙이 남아 있다');
  /* 2026-12-23 사용자 지시 — 저장은 형광색으로: 주간·야간 모두 상단(#tbmSaveBtn)·하단(#tbmOrderSaveBtn) 형광 라임-옐로우(#DEFF3B / hover #ecff7a) */
  assert.ok(reg.includes('.tbm-modal[data-shift="night"] .tbm-tb-btn.primary{background:#DEFF3B;border-color:#DEFF3B;color:#0f172a;}'), '야간 상단 저장 버튼 형광색 규칙이 없다');
  assert.ok(reg.includes('.tbm-modal[data-shift="night"] .tbm-tb-btn.primary:hover{background:#ecff7a;}'), '야간 상단 저장 버튼 hover 형광색 규칙이 없다');
  assert.ok(reg.includes('.tbm-modal[data-shift="night"] .tbm-bar-save{background:#DEFF3B;color:#0f172a;}'), '야간 하단 저장 버튼 형광색 규칙이 없다');
  assert.ok(reg.includes('.tbm-modal[data-shift="night"] .tbm-bar-save:hover{background:#ecff7a;}'), '야간 하단 저장 버튼 hover 형광색 규칙이 없다');
  assert.equal(/#a5b4fc|#c7d2fe/.test((reg.match(/\.tbm-(tb-btn\.primary|bar-save)[^{}]*\{[^{}]*\}/g) || []).join('\n')), false, '저장 버튼에 야간 연보라(#a5b4fc/#c7d2fe) 규칙이 남아 있다');
  assert.ok(reg.includes('.tbm-tb-btn.primary{background:#DEFF3B;border-color:#DEFF3B;color:#0f172a;font-weight:900;}') && reg.includes('.tbm-tb-btn.primary:hover{background:#ecff7a;}'), '주간 상단 저장 버튼 형광색 규칙이 없다');
  assert.ok(reg.includes('.tbm-bar-order{height:36px;padding:0 72px;}') && reg.includes('.tbm-bar-save{right:5px;height:30px;min-width:54px;padding:0 14px;font-size:12px;border-radius:9px;}'), '모바일 412 하단 저장 버튼 터치 영역 스타일이 없다');
  assert.ok(reg.includes('body.tbm-printing #tbmModal .tbm-bar-save{display:none !important;}'), '인쇄에서 하단 저장 버튼 숨김 규칙이 없다');
  assert.ok(reg.includes('body.tbm-printing #tbmModal .tbm-bar-order{height:22px !important;padding:0 !important;}'), '인쇄 TBM 순서 바 높이 복원 규칙이 없다');
  /* 정적 — 같은 저장 함수에 바인딩 */
  assert.ok(reg.includes("var saveTbmNow = function () { commit({ remote: true, toast: true }); };"), '공용 저장 함수가 없다');
  assert.ok(reg.includes("els.saveBtn.addEventListener('click', saveTbmNow);"), '상단 저장 버튼이 공용 저장 함수에 연결되지 않았다');
  assert.ok(reg.includes("if (els.orderSaveBtn) els.orderSaveBtn.addEventListener('click', saveTbmNow);"), '하단 저장 버튼이 공용 저장 함수에 연결되지 않았다');
  assert.ok(reg.includes("els.orderSaveBtn = $('tbmOrderSaveBtn');"), '하단 저장 버튼 요소 참조가 없다');

  /* jsdom — 하단 버튼 클릭 → 상단 저장 버튼과 동일한 저장(로컬 + RTDB + 토스트) */
  const { w, d, errors, fake } = await load({ admin: true });
  const crewBtn = d.querySelector('#shiftCrewBadge .scb-crew-btn');
  assert.ok(crewBtn, '사이드바 조 버튼이 없다');
  const crew = crewBtn.getAttribute('data-crew'), shiftDate = crewBtn.getAttribute('data-shift-date'), shift = crewBtn.getAttribute('data-shift');
  crewBtn.dispatchEvent(new w.MouseEvent('click', { bubbles: true, cancelable: true }));
  await sleep(150);
  assert.equal(d.getElementById('tbmModal').hidden, false, 'TBM 모달이 열리지 않았다');
  const key = shiftDate + '_' + shift + '_' + crew;

  const ob = d.getElementById('tbmOrderSaveBtn');
  assert.ok(ob, '하단 저장 버튼 요소가 없다');
  assert.equal(ob.textContent.trim(), '저장');
  assert.equal(ob.getAttribute('type'), 'button');
  const bar = d.getElementById('tbmOrderBar');
  assert.ok(bar.contains(ob) && bar.classList.contains('tbm-bar'), '하단 저장 버튼이 TBM 순서 바 안에 없다');

  /* 1) 하단 저장 버튼 클릭 */
  d.getElementById('tbmLeader').value = '김민서';
  d.getElementById('tbmWork').value = '하단 저장 버튼 테스트';
  w.JISU_TBM.state(); /* 열림 확인 */
  d.getElementById('tbmWork').dispatchEvent(new w.Event('input', { bubbles: true }));
  assert.equal(w.JISU_TBM.state().dirty, true, '입력 후 dirty 가 아니다');
  const before = fake.state.log.filter(x => x.op === 'set' && x.path === 'jisu/state/tbm_logs/' + key).length;
  ob.dispatchEvent(new w.MouseEvent('click', { bubbles: true, cancelable: true }));
  await sleep(200);
  const afterBottom = fake.state.log.filter(x => x.op === 'set' && x.path === 'jisu/state/tbm_logs/' + key).length;
  assert.equal(afterBottom, before + 1, '하단 저장 버튼이 RTDB jisu/state/tbm_logs/' + key + ' 로 set 하지 않았다');
  const srvBottom = fake.getServer('jisu/state/tbm_logs/' + key);
  assert.equal(srvBottom.workContent, '하단 저장 버튼 테스트', '하단 저장 버튼 payload 가 다르다');
  assert.equal(srvBottom.leader, '김민서');
  assert.ok(d.getElementById('tbmToast').textContent.includes('TBM 일지가 저장되었습니다.'), '하단 저장 성공 토스트가 없다: ' + d.getElementById('tbmToast').textContent);
  assert.ok(d.getElementById('tbmSaveState').textContent.includes('저장됨'), '하단 저장 후 저장 상태 표시가 없다');
  assert.equal(w.JISU_TBM.state().dirty, false, '하단 저장 후 dirty 가 해제되지 않았다');
  const cachedBottom = JSON.parse(w.localStorage.getItem('jisu-tbm-logs-v1') || '{}');
  assert.equal(cachedBottom[key].workContent, '하단 저장 버튼 테스트', '하단 저장이 localStorage 캐시에 반영되지 않았다');

  /* 2) 상단 저장 버튼 클릭 — 완전히 같은 결과 */
  d.getElementById('tbmWork').value = '상단 저장 버튼 테스트';
  d.getElementById('tbmWork').dispatchEvent(new w.Event('input', { bubbles: true }));
  assert.equal(w.JISU_TBM.state().dirty, true);
  d.getElementById('tbmSaveBtn').dispatchEvent(new w.MouseEvent('click', { bubbles: true, cancelable: true }));
  await sleep(200);
  const afterTop = fake.state.log.filter(x => x.op === 'set' && x.path === 'jisu/state/tbm_logs/' + key).length;
  assert.equal(afterTop, afterBottom + 1, '상단 저장 버튼이 같은 경로로 set 하지 않았다');
  assert.equal(fake.getServer('jisu/state/tbm_logs/' + key).workContent, '상단 저장 버튼 테스트');
  assert.ok(d.getElementById('tbmToast').textContent.includes('TBM 일지가 저장되었습니다.'), '상단 저장 성공 토스트가 없다');
  assert.equal(w.JISU_TBM.state().dirty, false);
  assert.deepEqual(errors.filter(e => !/firebase|auth/i.test(e)), [], '예기치 않은 페이지 오류: ' + errors.join(' | '));
});

/* Node 18.4(node:test 에 after 가 없음)에서도 창을 정리해 프로세스가 끝나도록 */
test('ⓩ 테스트 창 정리', async () => {
  opened.forEach(w => { try { w.__jisuClosed = true; } catch (_) { } });
  opened.forEach(w => { try { (w.__jisuTimers || new Set()).forEach(id => { try { w.clearTimeout(id); w.clearInterval(id); } catch (_) { } }); } catch (_) { } });
  await sleep(60);
  opened.forEach(w => { try { w.close(); } catch (_) { } });
  opened.length = 0;
});
