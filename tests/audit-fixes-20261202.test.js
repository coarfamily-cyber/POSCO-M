// 실행: node --test tests/audit-fixes-20261202.test.js
//        (개별 실행: node tests/audit-fixes-20261202.test.js JISU/index.html)
// 2026-12-02 외부 코드검토 보고서(구 커밋 54c8823 기준)를 현재 코드와 대조해 실제로 남아 있던 것만 고친 회귀 테스트.
//   ① 자정 이월(rollover)이 기기 시계 대신 서버 시각(.info/serverTimeOffset 보정)을 쓴다
//      — 시계가 하루 이상 틀어진 기기 한 대가 전 기기의 금일 작업을 조기 마감하던 문제
//   ② 주·월간 실적 30초 setInterval 의 JSON.parse 예외 처리 (손상된 값이어도 예외 반복 없음)
//   ③ 입고완료 버튼: 엑셀 생성이 실패해도 버튼이 '엑셀 생성중…' 으로 잠긴 채 남지 않는다 (try/finally)
//   ④ 통합 엑셀(exportWork) 재진입 가드 — 두 번째 호출이 버튼 문구를 망가뜨리지 않는다
//   ⑤ 자동 엑셀 교대 표식(AUTO_KEY)은 실제로 만든 뒤에 기록한다
//   ⑥ 오전/오후로 나뉜 등록의 알림 본문에 원문(오후 포함)이 들어간다
//   ⑦ 지도가 숨은 화면(작업자 ?zone=)에서 이동동선 SVG 연산을 건너뛴다
//   ⑧ 사진 삭제 콜백이 스토어를 만드는 openStore 로 연다 (빈 v1 DB 생성 방지)
//   ⑨ 사이드바 글 입력칸 대문자 변환은 문서 리스너 하나로만 동작한다 (중복 리스너 제거)
// 가짜 Firebase + 가짜 IndexedDB — 운영 DB·Web Push·ntfy 로 나가지 않는다.
const fs = require('fs');
const path = require('path');
const assert = require('assert/strict');
const { JSDOM, VirtualConsole } = require('jsdom');
require('./integration/late-noise');   /* 닫힌 jsdom 창의 잔여 비동기 오류만 걸러 낸다 (2026-12-02) */
const { makeFakeFirebase } = require('./integration/fakefb');
const fidb = require('fake-indexeddb');

const ROOT = path.join(__dirname, '..');
const FILE = process.argv[2] && !process.argv[2].endsWith('.test.js') ? process.argv[2] : path.join(ROOT, 'JISU', 'index.html');
const html = fs.readFileSync(FILE, 'utf8');
const sleep = ms => new Promise(r => setTimeout(r, ms));

const results = [];
async function ok(name, fn) {
  try { await fn(); results.push('PASS ' + name); console.log('PASS ' + name); }
  catch (e) { results.push('FAIL ' + name + ' :: ' + ((e && e.message) || e)); console.log(results[results.length - 1]); }
}
const lateErrors = [];
process.on('unhandledRejection', e => lateErrors.push(String((e && e.message) || e).slice(0, 200)));

const opened = [];
function softClose(w) {
  try { w.__jisuClosed = true; } catch (_) { }
  try { (w.__jisuTimers || new Set()).forEach(id => { try { w.clearTimeout(id); w.clearInterval(id); } catch (_) { } }); } catch (_) { }
  try { (w.__jisuTimers || new Set()).clear(); } catch (_) { }
}

async function loadPage(opt) {
  opt = opt || {};
  const errors = [];
  const vc = new VirtualConsole();
  const envOnly = m => /Not implemented: (HTMLCanvasElement\.prototype\.getContext|window\.scrollTo)/.test(m);
  vc.on('jsdomError', e => { const m = String(e.message || e); if (!envOnly(m)) errors.push('jsdom: ' + m.slice(0, 200)); });
  vc.on('error', (...a) => { const m = a.map(String).join(' '); if (!envOnly(m)) errors.push('error: ' + m.slice(0, 200)); });
  const fake = makeFakeFirebase();
  const dom = new JSDOM(html, {
    url: 'https://jisu.test/POSCO-M/JISU/index.html',
    runScripts: 'dangerously', pretendToBeVisual: true, virtualConsole: vc,
    beforeParse(w) {
      w.firebase = fake.firebase;
      w.indexedDB = fidb.indexedDB;
      ['IDBKeyRange', 'IDBObjectStore', 'IDBIndex', 'IDBCursor', 'IDBCursorWithValue', 'IDBDatabase', 'IDBTransaction', 'IDBRequest', 'IDBOpenDBRequest', 'IDBFactory', 'IDBVersionChangeEvent'].forEach(n => { if (fidb[n]) w[n] = fidb[n]; });
      w.alert = () => { }; w.confirm = () => true;
      w.matchMedia = w.matchMedia || (() => ({ matches: false, addListener() { }, removeListener() { }, addEventListener() { }, removeEventListener() { } }));
      w.ResizeObserver = w.ResizeObserver || class { observe() { } unobserve() { } disconnect() { } };
      w.IntersectionObserver = w.IntersectionObserver || class { observe() { } unobserve() { } disconnect() { } };
      w.scrollTo = () => { };
      w.fetch = () => Promise.resolve({ ok: true, status: 200, json: () => Promise.resolve({}), text: () => Promise.resolve('') });
      w.__jisuClosed = false; w.__jisuTimers = new Set();
      const _st = w.setTimeout.bind(w), _si = w.setInterval.bind(w);
      w.setTimeout = (fn, ms, ...a) => { const id = _st(() => { w.__jisuTimers.delete(id); if (!w.__jisuClosed) fn(...a); }, ms); w.__jisuTimers.add(id); return id; };
      w.setInterval = (fn, ms, ...a) => { const id = _si(() => { if (!w.__jisuClosed) fn(...a); }, ms); w.__jisuTimers.add(id); return id; };
    }
  });
  opened.push(dom.window);
  await sleep(opt.wait || 1200);
  return { w: dom.window, errors };
}

function fnText(src, signature) {
  const i = src.indexOf(signature);
  if (i < 0) return '';
  /* 인자 목록의 중괄호(options={})는 건너뛰고 본문 첫 '{' 부터 짝을 맞춘다 */
  const start = src.indexOf('{', src.indexOf(')', i) + 1);
  if (start < 0) return src.slice(i);
  let depth = 0, started = false;
  for (let k = start; k < src.length; k++) {
    const ch = src[k];
    if (ch === '{') { depth++; started = true; }
    else if (ch === '}') { depth--; if (started && depth === 0) return src.slice(i, k + 1); }
  }
  return src.slice(i);
}

(async () => {
  /* ───────────── 소스 고정(구조 회귀) ───────────── */
  const rolloverSrc = fnText(html, 'function rollover(){');
  const exportWorkSrc = fnText(html, 'async function exportWork(options={}){');
  const drawMovesSrc = fnText(html, 'function drawMoves(){');

  await ok('① 자정 이월(rollover)은 서버 보정 시각(jisuServerNow)을 쓴다', async () => {
    assert.ok(rolloverSrc, 'rollover() 를 찾지 못했다');
    assert.match(rolloverSrc, /window\.jisuServerNow/, 'rollover 가 서버 시각을 쓰지 않는다');
    assert.ok(!/const today=kstToday\(\)/.test(rolloverSrc), 'rollover 가 아직 기기 시계(kstToday)로 오늘을 정한다');
    assert.match(html, /window\.jisuServerNow=nowStamp;/, '동기화 엔진이 서버 시각을 노출하지 않는다');
  });

  await ok('② 주·월간 실적 30초 setInterval 의 JSON.parse 예외 처리', async () => {
    assert.match(html, /setInterval\(\(\)=>\{ let had=false; try\{ const jv=JSON\.parse\(localStorage\.getItem\(CLOSE_KEY\)/, '실적 주기 검사에 try/catch 가 없다');
  });

  await ok('③ 입고완료 버튼: 엑셀 생성 실패에도 버튼이 잠기지 않는다 (try/finally)', async () => {
    const i = html.indexOf('completeBtn.textContent = "엑셀 생성중…"');
    assert.ok(i > 0, "'엑셀 생성중…' 지점을 찾지 못했다");
    const block = html.slice(i, i + 900);
    assert.match(block, /try \{/, 'try 가 없다');
    assert.match(block, /await exportInboundExcel\(\);/, 'exportInboundExcel 호출이 없다');
    assert.match(block, /\} finally \{/, 'finally 가 없다');
    assert.match(block, /completeBtn\.textContent = "입고완료";/, 'finally 에서 버튼 문구를 되돌리지 않는다');
  });

  await ok('④ 통합 엑셀(exportWork) 재진입 가드', async () => {
    assert.ok(exportWorkSrc, 'exportWork() 를 찾지 못했다');
    assert.match(exportWorkSrc, /if\(btn\.disabled\)/, '재진입 가드가 없다');
    assert.match(exportWorkSrc, /\{format:'busy'\}/, 'busy 반환이 없다');
  });

  await ok('⑤ 자동 엑셀 교대 표식은 실제로 만든 뒤에 기록한다', async () => {
    const i = html.indexOf('const made=await exportWork({auto:true');
    assert.ok(i > 0, '자동 엑셀 호출 지점을 찾지 못했다');
    const j = html.indexOf("localStorage.setItem(AUTO_KEY, shiftTag)", i);
    assert.ok(j > i, '표식 기록이 호출 뒤에 있지 않다');
    assert.match(html.slice(i, j), /made\.format==='busy'/, 'busy 일 때 표식을 남기지 않는 처리가 없다');
  });

  await ok('⑦ 지도가 숨은 화면에서 이동동선 연산을 건너뛴다', async () => {
    assert.ok(drawMovesSrc, 'drawMoves() 를 찾지 못했다');
    assert.match(drawMovesSrc, /if\(sr\.width<10\|\|sr\.height<10\) return;/, '숨은 지도 가드가 없다');
  });

  await ok('⑧ 사진 삭제 콜백은 스토어를 만드는 openStore 로 연다', async () => {
    const i = html.indexOf('var onDel=async function(cur){');
    assert.ok(i > 0, 'onDel 을 찾지 못했다');
    const block = html.slice(i, i + 700);
    assert.match(block, /openStore\(zone\)/, 'openStore(zone) 를 쓰지 않는다');
    assert.ok(!/indexedDB\.open\(s\[0\],1\)/.test(block), 'onupgradeneeded 없는 indexedDB.open 이 남아 있다');
  });

  /* ───────────── 실제 화면 동작 ───────────── */
  {
    const p = await loadPage({ wait: 1400 });
    const { w } = p;

    await ok('①-b 브라우저에서 window.jisuServerNow() 가 현재 시각을 돌려준다', async () => {
      assert.equal(typeof w.jisuServerNow, 'function', 'jisuServerNow 가 없다');
      const v = w.jisuServerNow();
      assert.equal(typeof v, 'number', '숫자가 아니다');
      assert.ok(Math.abs(v - Date.now()) < 60 * 1000, '현재 시각과 1분 이상 차이: ' + (v - Date.now()));
    });

    await ok('⑨ 사이드바 글 입력칸: 소문자가 대문자로 바뀐다 (문서 리스너 하나로 동작)', async () => {
      const doc = w.document;
      const ta = doc.getElementById('cmdText');
      assert.ok(ta, '#cmdText 가 없다');
      ta.value = 'abc 30 ton';
      ta.dispatchEvent(new w.Event('input', { bubbles: true }));
      assert.equal(ta.value, 'ABC 30 TON', '대문자 변환이 동작하지 않는다: ' + ta.value);
      assert.equal(doc.querySelectorAll('#cmdText').length, 1, '#cmdText 가 여러 개다');
    });

    await ok('⑥ 오전/오후로 나뉜 등록은 알림 본문에 원문(오후 포함)을 담는다', async () => {
      const sent = [];
      w.jisuSendNtfy = rec => sent.push(rec);
      assert.ok(w.jisuChiefBridge && w.jisuChiefBridge.addCommand, '등록 다리가 없다');
      const r = w.jisuChiefBridge.addCommand({ type: 'add_work', target: 'outbound', text: '오전 출고 30 TON, 오후 출고 20 TON' });
      assert.equal(r, true, '등록이 되지 않았다');
      const cards = JSON.parse(w.localStorage.getItem('jisu-commands-v1') || '[]').filter(x => x && x.target === 'outbound' && x.id !== 'demo_dispatch_1');
      assert.equal(cards.length, 2, '오전/오후 두 장으로 나뉘지 않았다: ' + cards.length);
      assert.equal(sent.length, 1, '알림이 ' + sent.length + '건 나갔다 (1건이어야 한다)');
      assert.match(String(sent[0].text), /오후/, '알림 본문에 오후 내용이 없다: ' + sent[0].text);
      assert.match(String(sent[0].text), /20 TON/, '알림 본문에 오후 수량이 없다: ' + sent[0].text);
    });

    await ok('⑦-b 지도가 보이면 이동동선이 다시 그려진다 (숨김 가드가 그리기를 막지 않는다)', async () => {
      const doc = w.document;
      const stage = doc.getElementById('mapStage');
      assert.ok(stage, '#mapStage 가 없다');
      /* 숨은 상태(0×0)에서는 그리지 않는다 */
      stage.getBoundingClientRect = () => ({ x: 0, y: 0, left: 0, top: 0, right: 0, bottom: 0, width: 0, height: 0 });
      w.dispatchEvent(new w.Event('resize'));
      await sleep(120);
      const svg0 = doc.getElementById('moveLayer');
      const before = svg0 ? svg0.querySelectorAll('path, polyline, line').length : 0;
      assert.equal(before, 0, '숨은 지도에서 이동동선을 그렸다: ' + before);
      /* 보이는 크기를 주고 다시 그리게 한다 */
      stage.getBoundingClientRect = () => ({ x: 0, y: 120, left: 0, top: 120, right: 1600, bottom: 980, width: 1600, height: 860 });
      w.jisuChiefBridge.addCommand({ type: 'add_work', target: 'outbound', text: 'A 에서 2동으로 30 TON 이동' });
      w.dispatchEvent(new w.Event('resize'));
      await sleep(700);
      const svg = doc.getElementById('moveLayer');
      const after = svg ? svg.querySelectorAll('path, polyline, line').length : 0;
      assert.ok(after > 0, '지도가 보이는데도 이동동선이 없다: ' + after);
      assert.equal(p.errors.length, 0, p.errors.join(' | '));
    });

    softClose(w);
  }

  opened.forEach(softClose);
  await sleep(200);
  opened.forEach(w => { try { w.close(); } catch (_) { } });

  const fails = results.filter(r => r.startsWith('FAIL'));
  console.log('\n' + results.length + ' checks · ' + fails.length + ' fail');
  if (lateErrors.length) console.log('lateErrors:', lateErrors.slice(0, 5));
  if (fails.length) process.exitCode = 1;
})();
