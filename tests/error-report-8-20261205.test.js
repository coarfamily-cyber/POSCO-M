// 실행: /workspace/.node/nodejs/bin/node --test tests/error-report-8-20261205.test.js
// 2026-12-05 수뽕 님 지시 — 외부 점검 리포트 8건을 실제 코드와 대조해 진짜 버그만 고친 회귀 테스트.
//   1) 프리커넥트 바이너리 setupComplete + 닫힌 소켓 미채택
//   2) 능동형 비서실장 완료 필터(completed) — 부분 진행 중 지연만 경고 · parseAtToMs 연말→연초
//   3) AI 하위 품목 타겟(inbound:HH, outbound:RAS-2) 유지 (특이사항·공지는 상위 구역)
//   4) 일괄등록 다중 날짜("12월 5일, 6일" · "12/5, 6일" · 해 넘김)
//   5) 일괄등록 없는 날짜("11/31") 경고
//   6) 일괄등록 특이사항 + 대괄호/괄호 구역
//   7) KST 날짜 헬퍼(window.jisuKstYmd) — 로케일 독립
//   8) PPT 10번 슬라이드 기준선 누적
// 운영 Firebase RTDB 쓰기·실제 push/ntfy 발송은 하지 않는다(가짜 Firebase·fetch 차단).
const fs = require('fs');
const path = require('path');
const assert = require('assert/strict');
const { test } = require('node:test');
const nodeTest = require('node:test');
const { JSDOM, VirtualConsole } = require('jsdom');
require('./integration/late-noise');
const quietWindow = require('./integration/quiet-window');
const { makeFakeFirebase } = require('./integration/fakefb');
const fidb = require('fake-indexeddb');

const FILE = process.argv[2] && !process.argv[2].endsWith('.test.js') ? process.argv[2] : path.join(__dirname, '..', 'JISU', 'index.html');
const html = fs.readFileSync(FILE, 'utf8');
const sleep = ms => new Promise(r => setTimeout(r, ms));
const q = '\'';

function kst(ms) { const d = new Date((ms == null ? Date.now() : ms) + 9 * 3600e3); return d; }
function mdhm(ms) {
  const d = kst(ms);
  const p = n => (n < 10 ? '0' : '') + n;
  return p(d.getUTCMonth() + 1) + '. ' + p(d.getUTCDate()) + '. ' + p(d.getUTCHours()) + ':' + p(d.getUTCMinutes());
}

function boot(opts = {}) {
  const errors = [];
  const vc = new VirtualConsole();
  const envOnly = m => /Not implemented: (HTMLCanvasElement\.prototype\.getContext|window\.scrollTo|HTMLMediaElement\.prototype\.play)/.test(m);
  vc.on('jsdomError', e => { const m = String(e.message || e); if (!envOnly(m)) errors.push('jsdom: ' + m.slice(0, 200)); });
  const fake = makeFakeFirebase();
  const dom = new JSDOM(html, {
    url: 'https://jisu.test/POSCO-M/JISU/index.html', runScripts: 'dangerously', pretendToBeVisual: true, virtualConsole: vc,
    beforeParse(w) {
      quietWindow.install(w);
      w.firebase = fake.firebase;
      w.indexedDB = fidb.indexedDB;
      ['IDBKeyRange', 'IDBObjectStore', 'IDBIndex', 'IDBCursor', 'IDBCursorWithValue', 'IDBDatabase', 'IDBTransaction', 'IDBRequest', 'IDBOpenDBRequest', 'IDBFactory', 'IDBVersionChangeEvent'].forEach(n => { if (fidb[n]) w[n] = fidb[n]; });
      w.alert = () => {}; w.confirm = () => true;
      w.matchMedia = () => ({ matches: false, addListener() {}, removeListener() {}, addEventListener() {}, removeEventListener() {} });
      w.ResizeObserver = class { observe() {} unobserve() {} disconnect() {} };
      w.IntersectionObserver = class { observe() {} unobserve() {} disconnect() {} };
      w.scrollTo = () => {};
      w.URL.createObjectURL = () => 'blob:fake-url'; w.URL.revokeObjectURL = () => {};
      w.Tesseract = { recognize: () => Promise.resolve({ data: { text: '' } }) };
      w.fetch = () => Promise.resolve({ ok: true, status: 200, json: () => Promise.resolve({}), text: () => Promise.resolve('') });
      try {
        Object.defineProperty(w.navigator, 'mediaDevices', { configurable: true, value: { getUserMedia: () => Promise.resolve({ getTracks: () => [{ stop() {} }] }) } });
      } catch (_) {}
      w.AudioContext = class {
        constructor() { this.state = 'running'; this.destination = {}; this.currentTime = 0; this.sampleRate = 24000; }
        resume() { return Promise.resolve(); } close() {}
        createMediaStreamSource() { return { connect() {}, disconnect() {} }; }
        createScriptProcessor() { return { connect() {}, disconnect() {} }; }
        createBuffer(ch, len) { return { duration: len / 24000, getChannelData: () => new Float32Array(len) }; }
        createBufferSource() { return { buffer: null, connect() {}, start() {}, stop() {}, onended: null }; }
      };
      try {
        w.localStorage.setItem('jisu-admin-session-v1', JSON.stringify({ role: 'admin', name: '지수', at: Date.now() }));
        w.localStorage.setItem('jisu-chief-gemini-key', 'test-key');
        w.localStorage.setItem('jisu-user', '지수');
        if (opts.store) Object.keys(opts.store).forEach(k => w.localStorage.setItem(k, JSON.stringify(opts.store[k])));
        if (opts.fixedNow) w.Date.now = () => opts.fixedNow;
      } catch (_) {}
      opts.beforeParse && opts.beforeParse(w);
    }
  });
  return { dom, w: dom.window, errors, fake };
}

function batchPreview(w, text, target) {
  const doc = w.document;
  if (target) doc.getElementById('czBatchTarget').value = target;
  const t = doc.getElementById('czBatchText');
  t.value = text;
  t.dispatchEvent(new w.Event('input', { bubbles: true }));
  const data = JSON.parse(JSON.stringify(w.jisuBatchPreviewData() || []));
  const warn = doc.querySelector('#czBatchPreview .cz-batch-warn');
  return { data, warn: warn ? warn.textContent : '' };
}

/* 파일이 끝나면 창을 한 번에 닫는다 (닫힌 창의 잔여 타이머 오류 방지) */
if (typeof nodeTest.after === 'function') nodeTest.after(() => { try { quietWindow.closeAll(); } catch (_) {} });

/* ══ 1) 프리커넥트 ══════════════════════════════════════════════════ */
test('1 — 프리커넥트가 ArrayBuffer 로 온 setupComplete 를 읽어 ready 가 된다', async () => {
  const sockets = [];
  const env = boot({
    beforeParse(w) {
      w.__CB_LIVE_FORCE_MOCK__ = false;
      w.TextDecoder = TextDecoder;
      w.WebSocket = class FakeWS {
        constructor(url) {
          this.url = url; this.readyState = 0; this.binaryType = 'blob'; this.sent = [];
          sockets.push(this);
          setTimeout(() => { if (this.readyState === 0) { this.readyState = 1; this.onopen && this.onopen(); } }, 20);
        }
        send(x) { this.sent.push(x); }
        close() { this.readyState = 3; this.onclose && this.onclose({ code: 1000 }); }
      };
    }
  });
  await sleep(1200);
  const w = env.w;
  assert.equal(typeof w.__cbLivePreconnect, 'function', '프리커넥트 함수가 없다');
  const ok = w.__cbLivePreconnect({ count: 1, digest: 'bin1', lines: ['입고 HH 미완료'], speech: '보고' });
  assert.equal(ok, true, '프리커넥트를 열지 않았다');
  await sleep(120);
  const ws = sockets[sockets.length - 1];
  assert.ok(ws && ws.sent.length >= 1, 'setup 을 보내지 않았다');
  assert.equal(w.__cbLivePreconnectDebug().ready, false, '아직 setupComplete 전이다');
  /* 실제 소켓은 binaryType='arraybuffer' — 바이너리 프레임으로 와도 잡아야 한다 */
  const bytes = new TextEncoder().encode('{"setupComplete":{}}');
  const ab = new w.Uint8Array(bytes.length); ab.set(bytes);
  ws.onmessage({ data: ab.buffer });
  await sleep(30);
  assert.equal(w.__cbLivePreconnectDebug().ready, true, 'ArrayBuffer setupComplete 를 인식하지 못했다');
  /* Blob 으로 와도 잡는다 */
  const env2 = boot({
    beforeParse(w2) {
      w2.__CB_LIVE_FORCE_MOCK__ = false;
      w2.TextDecoder = TextDecoder;
      w2.WebSocket = class FakeWS2 {
        constructor(url) { this.url = url; this.readyState = 0; this.sent = []; sockets.push(this); setTimeout(() => { this.readyState = 1; this.onopen && this.onopen(); }, 20); }
        send(x) { this.sent.push(x); } close() { this.readyState = 3; }
      };
    }
  });
  await sleep(1200);
  const w2 = env2.w;
  const before2 = sockets.length;
  w2.__cbLivePreconnect({ count: 1, digest: 'bin2', lines: ['x'], speech: 'y' });
  await sleep(120);
  const ws2 = sockets[before2];
  assert.ok(ws2 && ws2.sent.length >= 1, '두 번째 프리커넥트 소켓이 없다');
  ws2.onmessage({ data: new w2.Blob(['{"setupComplete":{}}'], { type: 'application/octet-stream' }) });
  await sleep(120);
  assert.equal(w2.__cbLivePreconnectDebug().ready, true, 'Blob setupComplete 를 인식하지 못했다');
  quietWindow.stop(env.w); quietWindow.stop(env2.w);
});

test('1 — 닫히는 중(readyState 3)인 프리커넥트 소켓은 이어받지 않고 새로 연결한다', async () => {
  const sockets = [];
  const CALL = {
    id: '2026-12-05-1900', slot: 'pm', kind: 'call', title: '📞 통화 보고',
    text: '12. 05. 19:00 기준 통화 보고',
    createdAt: Date.now(), expiresAt: Date.now() + 3600e3,
    call: { count: 1, lines: ['입고 **HH** 미완료'], summary: ['입고 HH 미완료'], speech: '지수 주민님, 입고 HH 가 미완료예요.', digest: 'closed1' }
  };
  const env = boot({
    store: { 'jisu-chief-briefing-v1': CALL },
    beforeParse(w) {
      w.__CB_LIVE_FORCE_MOCK__ = false;
      w.TextDecoder = TextDecoder;
      w.WebSocket = class FakeWS {
        constructor(url) {
          this.url = url; this.readyState = 0; this.sent = [];
          sockets.push(this);
          setTimeout(() => { if (this.readyState === 0) { this.readyState = 1; this.onopen && this.onopen(); } }, 10);
        }
        send(x) { this.sent.push(x); }
        close() { this.readyState = 3; this.onclose && this.onclose({ code: 1000 }); }
      };
    }
  });
  await sleep(1400);
  const w = env.w;
  let waited = 0;
  while (waited < 4000 && !(w.jisuChief.callDebug().open && w.jisuChief.callDebug().pre && w.jisuChief.callDebug().pre.built)) { await sleep(20); waited += 20; }
  const dbg0 = w.jisuChief.callDebug();
  assert.ok(dbg0.open, '수신 팝업이 열리지 않았다');
  assert.equal(dbg0.pre.built, 1, '프리커넥트를 만들지 않았다');
  const pre = sockets[sockets.length - 1];
  /* onclose 를 부르지 않고 readyState 만 닫힘으로 — adoptPreconnect 가 이 소켓을 잡으면 setupComplete 를 다시 못 받는다 */
  pre.readyState = 3;
  w.document.getElementById('chiefCallAccept').click();
  await sleep(600);
  const dbg = w.__cbLiveDebug();
  assert.equal(dbg.preconnect.adopted, 0, '닫힌 소켓을 이어받았다');
  assert.equal(dbg.preconnect.connections, 1, '닫힌 프리커넥트 대신 새 연결을 열지 않았다');
  quietWindow.stop(env.w);
});

/* ══ 2) 능동형 비서실장 ═════════════════════════════════════════════ */
test('2 — 완료된 무수량 작업은 지연 경고에서 빠지고, 부분 진행 중 지연 작업만 잡힌다', async () => {
  const started = mdhm(Date.now() - 5 * 3600e3);
  const env = boot({
    store: {
      'jisu-commands-v1': [
        { id: 'c_done_noqty', target: 'inbound', kind: 'instruction', text: 'HH 40톤 입고 완료건', at: started, startedAt: started, completed: true, completedAt: started },
        { id: 'c_partial_delay', target: 'inbound', kind: 'instruction', text: 'PP밴드 부분진행 지연건', at: started, startedAt: started, working: true, done: 12 },
        { id: 'c_closed_old', target: 'inbound', kind: 'instruction', text: '지난 마감건', at: started, startedAt: started, closed: true }
      ]
    }
  });
  await sleep(1400);
  const w = env.w;
  /* 2026-12-13 수뽕 님 — 자동 선제 카드는 중단됐다. 지연 감지 로직은 opts.force 로만 확인한다 */
  const ran = w.jisuChiefTest.checkProactiveAlerts({ force: true });
  const bubble = w.document.getElementById('chiefBubble');
  const txt = bubble ? bubble.textContent : '';
  let seen = {};
  try { seen = JSON.parse(w.localStorage.getItem('jisu-chief-proactive-seen-v1') || '{}'); } catch (_) {}
  assert.equal(ran, true, '지연 경고가 뜨지 않았다: ' + txt.slice(0, 200));
  assert.ok(seen['delay:c_partial_delay'], '부분 진행 중 지연 작업이 경고에 없다: ' + JSON.stringify(seen));
  assert.ok(!seen['delay:c_done_noqty'], '완료된 무수량 작업이 지연 경고로 잡혔다: ' + JSON.stringify(seen));
  assert.ok(!seen['delay:c_closed_old'], '마감된 작업이 지연 경고로 잡혔다');
  assert.match(txt, /부분진행 지연건/, '부분 진행 중 지연 작업이 말풍선에 없다');
  assert.doesNotMatch(txt, /입고 완료건/, '완료된 작업이 지연 경고 말풍선에 들어왔다');
  quietWindow.stop(env.w);
});

test('2 — parseAtToMs 는 1월에 본 "12. 31." 을 작년으로 보정한다', async () => {
  const fixed = Date.UTC(2027, 0, 2, 1, 0, 0);   /* 2027-01-02 10:00 KST */
  const env = boot({ fixedNow: fixed });
  await sleep(1200);
  const w = env.w;
  const got = w.jisuChiefTest.parseAtToMs('12. 31. 09:00');
  const want = Date.UTC(2026, 11, 31, 0, 0, 0);   /* 2026-12-31 09:00 KST */
  assert.equal(got, want, '연말→연초 보정이 없다: ' + got);
  assert.ok(got < fixed, '미래 날짜로 읽혔다');
  quietWindow.stop(env.w);
});

/* ══ 3) AI 하위 품목 타겟 ═══════════════════════════════════════════ */
test('3 — normalizeActions 가 inbound:HH · outbound:RAS-2 를 상위 구역으로 강등하지 않는다', async () => {
  const env = boot();
  await sleep(1200);
  const w = env.w;
  const T = w.jisuChiefTest;
  assert.equal(T.validTarget('inbound:HH'), true, 'inbound:HH 가 유효 타겟이 아니다');
  assert.equal(T.validTarget('outbound:RAS-2'), true, 'outbound:RAS-2 가 유효 타겟이 아니다');
  assert.equal(T.validTarget('inbound:NOPE'), false, '없는 품목이 유효 타겟이 됐다');
  const snap = { work: { zones: [] } };
  const out = JSON.parse(JSON.stringify(T.normalizeActions([
    { type: 'add_work', target: 'inbound:HH', text: 'HH 40톤 3톤입고' },
    { type: 'add_work', target: 'outbound:RAS-2', text: 'RAS-2 24톤 출고' },
    { type: 'add_memo', target: 'outbound:RAS-2', text: '도색 냄새' },
    { type: 'add_notice', target: 'inbound:HH', text: '오후 안전교육' }
  ], snap)));
  assert.equal(out.length, 4, '액션이 줄었다: ' + JSON.stringify(out));
  assert.equal(out[0].target, 'inbound:HH', '금일작업 품목 타겟이 강등됐다');
  assert.equal(out[1].target, 'outbound:RAS-2', '출고 품목 타겟이 강등됐다');
  assert.equal(out[2].target, 'outbound', '특이사항은 상위 구역으로 내려야 한다');
  assert.equal(out[3].target, 'inbound', '공지는 상위 구역으로 내려야 한다');
  quietWindow.stop(env.w);
});

/* ══ 4~6) 일괄등록 ═════════════════════════════════════════════════ */
test('4 — "12월 5일, 6일" · "12/5, 6일" 다중 날짜를 두 날짜로 등록한다', async () => {
  const env = boot();
  await sleep(1400);
  const w = env.w;
  w.jisuSetBatchView(true);
  for (const line of ['12월 5일, 6일 출고 RAS-2 24톤', '12/5, 6일 출고 RAS-2 24톤']) {
    const p = batchPreview(w, line);
    const dates = p.data.map(g => g.date);
    assert.equal(dates.length, 2, line + ' → 날짜 2개가 아니다: ' + JSON.stringify(dates));
    assert.deepEqual(dates, ['2026-12-05', '2026-12-06'], line + ' → 날짜가 다르다: ' + JSON.stringify(dates));
    const items = p.data.flatMap(g => g.items);
    assert.equal(items.length, 2, line + ' → 작업이 두 날짜에 복제되지 않았다');
    items.forEach(it => { assert.equal(it.target, 'outbound:RAS-2'); assert.doesNotMatch(it.text, /6일/); });   /* 빌드 2055 — RAS-2 출고 하위 버튼 */
  }
  const wrap = batchPreview(w, '2026/12/31, 1/1 출고 RAS-2 24톤');
  assert.deepEqual(wrap.data.map(g => g.date), ['2026-12-31', '2027-01-01'], '해 넘김 다중 날짜가 틀렸다');
  quietWindow.stop(env.w);
});

test('5 — "11/31 입고 …" 같은 없는 날짜를 경고하고 오늘 날짜로 넘긴다', async () => {
  const env = boot();
  await sleep(1400);
  const w = env.w;
  w.jisuSetBatchView(true);
  const p = batchPreview(w, '11/31 입고 잘못된날짜 10톤');
  assert.match(p.warn, /없는 날짜 11\/31/, '없는 날짜 경고가 없다');
  assert.equal(p.data.length, 1, '기준일 한 곳에만 등록해야 한다');
  assert.equal(p.data[0].items[0].text, '잘못된날짜 10 TON', '날짜가 작업 글자에 남았다');
  /* 분수·설비 표기는 그대로 작업이어야 한다 */
  const frac = batchPreview(w, '1/2호기 분체 청소');
  assert.equal(frac.warn, '', '분수 표기를 없는 날짜로 오인했다');
  quietWindow.stop(env.w);
});

test('6 — 특이사항 뒤 대괄호/괄호 구역을 구역 특이사항으로 잡는다', async () => {
  const env = boot();
  await sleep(1400);
  const w = env.w;
  w.jisuSetBatchView(true);
  const cases = [
    ['[특이사항] [출고] 도색 냄새', 'outbound', '도색 냄새', false],
    ['특이사항 [긴급] (입고) 파렛트 파손', 'inbound', '파렛트 파손', true],
    ['[특이사항] [전체] 바닥 물기 주의', '*', '바닥 물기 주의', false]
  ];
  for (const [line, target, text, urgent] of cases) {
    const p = batchPreview(w, line);
    const it = p.data[0] && p.data[0].items[0];
    assert.ok(it, line + ' → 특이사항이 만들어지지 않았다');
    assert.equal(it.kind, 'memo', line + ' → 특이사항이 아니다');
    assert.equal(it.target, target, line + ' → 구역이 틀렸다: ' + it.target);
    assert.equal(it.text, text, line + ' → 글자가 틀렸다: ' + it.text);
    assert.equal(!!it.urgent, urgent, line + ' → 긴급 표시가 틀렸다');
  }
  quietWindow.stop(env.w);
});

/* ══ 7) KST 날짜 헬퍼 ══════════════════════════════════════════════ */
test('7 — window.jisuKstYmd 는 로케일과 무관하게 KST 날짜(YYYY-MM-DD)를 준다', async () => {
  const env = boot();
  await sleep(1200);
  const w = env.w;
  assert.equal(typeof w.jisuKstYmd, 'function', 'jisuKstYmd 헬퍼가 없다');
  assert.equal(w.jisuKstYmd(new w.Date(Date.UTC(2026, 11, 5, 14, 59, 0))), '2026-12-05', 'UTC 14:59 는 KST 23:59');
  assert.equal(w.jisuKstYmd(new w.Date(Date.UTC(2026, 11, 5, 15, 0, 0))), '2026-12-06', 'UTC 15:00 은 KST 다음날 00:00');
  assert.equal(w.jisuKstYmd(new w.Date(Date.UTC(2027, 0, 1, 0, 0, 0))), '2027-01-01');
  assert.equal(w.jisuKstYmd(), w.jisuKstYmd(new w.Date()), '인자 없으면 지금');
  /* 날짜 전용 en-CA .format() 호출이 남아 있으면 로케일 미탑재 기기에서 깨질 수 있다 */
  const left = html.match(/new Intl\.DateTimeFormat\((['"])en-CA\1[\s\S]{0,200}?\.format\(/g) || [];
  assert.equal(left.length, 0, '날짜 전용 en-CA .format() 호출이 남아 있다: ' + left.join(' | '));
  quietWindow.stop(env.w);
});

/* ══ 8) PPT 기준선 누적 (V2 12장 · 06번 교대조 밸런스 슬라이드) ═══════════ */
test('8 — PPT 06번 슬라이드 기준선이 슬라이드 XML(s6)에 누적된다', async () => {
  /* 2026-12-14 — PPT V2(12장)에서 완료율·이월률 차트(기준선 zero)는 06번 슬라이드로 옴겼다. */
  assert.ok(html.includes("s6+=vline(nid(),zero,x0,x1,'1A1918',12700);"), '06번 슬라이드 기준선을 s6 에 더하지 않는다');
  assert.ok(!/^\s*vline\(nid\(\),/m.test(html), '반환값을 버리는 vline 호출이 남아 있다');
});
