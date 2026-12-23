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
  await sleep(500);
  const cnt = [...d.querySelectorAll('#shiftCrewBadge .scb-crew-btn')].find(b => b.getAttribute('data-crew') === crew);
  assert.equal(cnt.querySelector('.scb-cnt').textContent, '1', 'RTDB 실시간 병합이 배지 카운트에 반영되지 않았다');
  const merged = JSON.parse(w.localStorage.getItem('jisu-tbm-logs-v1') || '{}')[key];
  assert.equal(merged.updatedAt, remoteRec.updatedAt, 'RTDB 최신 기록이 로컬 캐시로 병합되지 않았다');
  assert.equal(merged.attendees[0].name, '박지수');

  /* DB 가 아직 없거나 실패해도 로컬 저장은 유지(오류 0) */
  assert.deepEqual(errors.filter(e => !/firebase|auth/i.test(e)), [], '예기치 않은 페이지 오류: ' + errors.join(' | '));
});

/* ── ③ 작업자 ?zone= 화면 상단 TBM 서명 필 버튼 ────────────────────────── */
test('③ 작업자 화면 — 상단 TBM 바(주간/야간 + 근무 조 필 버튼) · 헤더 바로 아래 · 클릭 시 모달 · 카운트/야간 갱신', async () => {
  const shiftConfig = { pattern: '주주야야휴휴', anchorDate: '2026-12-21', offsets: { '1조': 0, '2조': 2, '3조': 4, '4조': 5 } };
  const { w, d, errors } = await load({
    url: 'https://jisu.test/POSCO-M/JISU/index.html?zone=production-e',
    width: 412, worker: WORKER, users: WORKER_USERS, userName: '김민서', shiftConfig, admin: false
  });
  assert.ok(d.body.classList.contains('worker-zone-only'), '작업자 ?zone= 화면이 worker-zone-only 가 아니다');

  const bar = d.getElementById('workerTbmBar');
  assert.ok(bar, '작업자 화면 상단 TBM 바(#workerTbmBar)가 없다');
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
    assert.equal(b.querySelector('.wtbm-cnt').textContent, '0');
  });

  /* 저장된 서명이 있으면 버튼 카운트에 표시 */
  const firstCrew = working[0];
  const key = ctx.shiftDate + '_' + ctx.shift + '_' + firstCrew;
  const rec = { key, shiftDate: ctx.shiftDate, shift: ctx.shift, crew: firstCrew, dept: '한성', updatedAt: Date.now(), attendees: [{ name: '김민서', sig: PNG, at: Date.now(), atText: '10:30', uid: 'w_qa_1', slot: 0 }] };
  w.localStorage.setItem('jisu-tbm-logs-v1', JSON.stringify({ [key]: rec }));
  w.dispatchEvent(new w.StorageEvent('storage', { key: 'jisu-tbm-logs-v1' }));
  await sleep(80);
  const b0 = d.querySelector('#workerTbmBar .wtbm-crew-btn[data-wtbm-crew="' + firstCrew + '"]');
  assert.equal(b0.querySelector('.wtbm-cnt').textContent, '1', '작업자 바 카운트가 저장 기록을 반영하지 않는다');

  /* 버튼 클릭 → 그 조 모달 열림 */
  b0.dispatchEvent(new w.MouseEvent('click', { bubbles: true, cancelable: true }));
  await sleep(120);
  assert.equal(d.getElementById('tbmModal').hidden, false, '작업자 바 버튼으로 모달이 열리지 않았다');
  assert.equal(w.JISU_TBM.state().crew, firstCrew);
  assert.equal(w.JISU_TBM.state().shift, ctx.shift);
  assert.equal(w.JISU_TBM.state().shiftDate, ctx.shiftDate);
  const mmdd = ctx.shiftDate.split('-');
  assert.equal(d.getElementById('tbmDateInput').value, Number(mmdd[0]) + '년 ' + Number(mmdd[1]) + '월 ' + Number(mmdd[2]) + '일');
  assert.equal(d.getElementById('tbmDept').value, '한성', '부서명 기본값이 한성이 아니다');
  assert.ok(d.getElementById('tbmTbSub').textContent.includes(firstCrew));

  /* 조 전환 탭(같은 교대 다른 조)도 근무 조 기준 */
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

  /* 일반 화면(비 worker-zone)에는 작업자 바를 만들지 않는다 */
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
