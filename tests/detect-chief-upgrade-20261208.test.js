// 실행: NODE_PATH=<jsdom 설치 경로> node --test tests/detect-chief-upgrade-20261208.test.js
//        (개별 실행: NODE_PATH=<jsdom 설치 경로> node tests/detect-chief-upgrade-20261208.test.js JISU/index.html)
// 2026-12-08 수뽕 님 지시 — 세 가지 패치를 한 번에 병합·검증한다.
//   ① 이상감지 캐릭터(assets/mascot-detect.webp) — 이월(is-angry) > 이상감지(is-detect) > 평소(calm)
//   ② 지수 비서실장 지능 고도화(A 동적 라우팅·systemInstruction·responseJsonSchema / B 과거 기간 상세 /
//      C 현장 영구 메모리 + save_memory / D 선제 이상 감지)
//   ③ 빌드 202612071845 패치 — 외부 공장 이송 입·출고 분류, 향후 31일 예약·오늘 등록 건수(isCreatedOnDay)
// 가짜 Firebase + 가짜 IndexedDB + 가짜 fetch: 운영 DB·Web Push·ntfy 로 나가지 않는다(실제 알림 금지).
const fs = require('fs');
const path = require('path');
const assert = require('assert/strict');
const { test } = require('node:test');
const { JSDOM, VirtualConsole } = require('jsdom');
require('./integration/late-noise');
const { makeFakeFirebase } = require('./integration/fakefb');
const fidb = require('fake-indexeddb');

const ROOT = path.join(__dirname, '..');
const FILE = process.argv[2] && !process.argv[2].endsWith('.test.js') ? process.argv[2] : path.join(ROOT, 'JISU', 'index.html');
const html = fs.readFileSync(FILE, 'utf8');
const sw = fs.readFileSync(path.join(ROOT, 'JISU', 'sw.js'), 'utf8');
const sleep = ms => new Promise(r => setTimeout(r, ms));
const today = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Seoul', year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date());
const addDays = (d, n) => new Date(Date.parse(d + 'T00:00:00Z') + n * 86400000).toISOString().slice(0, 10);
const plain = x => JSON.parse(JSON.stringify(x));
const COMMANDS = 'jisu-commands-v1';
const SCHED = 'jisu-schedule-v1';
const MEMKEY = 'jisu-chief-memory-v1';

const opened = [];
function softClose(w) {
  try { w.__jisuClosed = true; } catch (_) { }
  try { (w.__jisuTimers || new Set()).forEach(id => { try { w.clearTimeout(id); w.clearInterval(id); } catch (_) { } }); } catch (_) { }
  try { (w.__jisuTimers || new Set()).clear(); } catch (_) { }
}
if (typeof test.after === 'function') test.after(async () => {
  opened.forEach(softClose); await sleep(150);
  opened.forEach(w => { try { w.close(); } catch (_) { } }); await sleep(200);
});

async function load(seed, opt) {
  opt = opt || {};
  const errors = [];
  const vc = new VirtualConsole();
  const envOnly = m => /Not implemented: (HTMLCanvasElement\.prototype\.getContext|window\.scrollTo)/.test(m);
  vc.on('jsdomError', e => { const m = String(e.message || e); if (!envOnly(m)) errors.push('jsdom: ' + m.slice(0, 200)); });
  vc.on('error', (...a) => { const m = a.map(String).join(' '); if (!envOnly(m)) errors.push('error: ' + m.slice(0, 200)); });
  const fake = makeFakeFirebase();
  const gemini = [];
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
      w.URL.createObjectURL = () => 'blob:fake-url';
      w.URL.revokeObjectURL = () => { };
      w.__geminiReply = null;
      w.__geminiHook = null;
      w.fetch = (url, opts) => {
        const u = String(url);
        if (u.indexOf('generativelanguage') >= 0) {
          gemini.push({ url: u, body: opts && opts.body ? String(opts.body) : '' });
          if (w.__geminiHook) { const r = w.__geminiHook(u, opts, gemini.length); if (r) return r; }
          if (w.__geminiReply) return Promise.resolve({ ok: true, status: 200, json: () => Promise.resolve(w.__geminiReply) });
          return Promise.resolve({ ok: false, status: 400, json: () => Promise.resolve({ error: { message: 'API key not valid' } }) });
        }
        return Promise.resolve({ ok: true, status: 200, json: () => Promise.resolve({}), text: () => Promise.resolve('') });
      };
      w.XMLHttpRequest = class { open() { } send() { } setRequestHeader() { } addEventListener() { } };
      w.JISU_SCHEDULE_APPLY_TIME = { hour: 23, minute: 59 };
      w.__jisuClosed = false; w.__jisuTimers = new Set();
      const _st = w.setTimeout.bind(w), _si = w.setInterval.bind(w);
      w.setTimeout = (fn, ms, ...a) => { const id = _st(() => { w.__jisuTimers.delete(id); if (!w.__jisuClosed) fn(...a); }, ms); w.__jisuTimers.add(id); return id; };
      w.setInterval = (fn, ms, ...a) => { const id = _si(() => { if (!w.__jisuClosed) fn(...a); }, ms); w.__jisuTimers.add(id); return id; };
      w.localStorage.setItem('jisu-admin-session-v1', JSON.stringify({ role: 'dev', id: '7777', sid: 'test-dev', device: 'desktop', at: Date.now() }));
      Object.keys(seed || {}).forEach(k => w.localStorage.setItem(k, seed[k]));
    }
  });
  opened.push(dom.window);
  await sleep(opt.wait || 1800);
  return { w: dom.window, dom, errors, gemini };
}
const reply = (text, actions, followups) => ({ candidates: [{ content: { parts: [{ text: JSON.stringify({ reply: text, actions: actions || [], followups: followups || [] }) }] } }] });
const bodyOf = (g) => JSON.parse(g.body);
/* 채팅(JSON 답변) 요청만 — TTS·이미지 같은 다른 generateContent 호출은 빼고 센다 */
const chatReqs = (list) => list.filter(g => {
  try { const b = JSON.parse(g.body); return !!(b.generationConfig && b.generationConfig.responseMimeType === 'application/json'); } catch (_) { return false; }
});

/* ═════════ ① 빌드 표기 — meta · sw.js · 캐시 버스팅이 한 값으로 맞춰져 있다 ═════════ */
test('빌드 — jisu-build · sw.js 머리말 · 지도/보조 스크립트/이상감지 캐릭터 캐시 버스팅이 모두 같은 빌드다', () => {
  const build = (html.match(/<meta name="jisu-build" content="(\d{12})">/) || [])[1];
  assert.ok(build, 'jisu-build 메타가 없다');
  assert.match(sw, new RegExp('^/\\* jisu-sw ' + build), 'sw.js 머리말 버전이 이번 빌드가 아니다');
  ['qr-gen.js'].forEach(f => assert.ok(html.includes('./' + f + '?v=' + build), f + ' 캐시 버스팅이 빌드와 다르다'));
  /* 2026-12-18: login-gate.js 만 별도 꼬리표(?v=202612181220)로 올렸다 — 페이지 빌드 꼬리표는 그대로 */
  var _lgv = (html.match(/login-gate\.js\?v=(\d{12})/) || [])[1];
  assert.ok(_lgv && _lgv >= build, 'login-gate.js 캐시 버스팅이 빌드보다 뒤처졌다: ' + _lgv);
  assert.ok(html.includes('./assets/plant-map-hextech.webp?v=' + build), '지도 1안(기본) 캐시 버스팅이 빌드와 다르다');
  assert.ok(html.includes('rain:\'./assets/plant-map-rain.webp?v=' + build) && html.includes('snow:\'./assets/plant-map-snow.webp?v=' + build), '날씨별 지도 캐시 버스팅이 빌드와 다르다');
  assert.ok(html.includes('./assets/mascot-detect.webp?v=' + build), '이상감지 캐릭터 캐시 버스팅이 빌드와 다르다');
  assert.ok(fs.existsSync(path.join(ROOT, 'JISU', 'assets', 'mascot-detect.webp')), 'mascot-detect.webp 자산이 없다');
});

/* ═════════ ② 이상감지 캐릭터 — CSS·HTML·우선순위 ═════════ */
test('이상감지 캐릭터 — CSS 3규칙·img 태그가 있고, 이월(is-angry)이 이상감지보다 항상 우선한다', () => {
  assert.ok(html.includes('#jisuChiefBtn .jcb-detect-img{display:none !important;}'), '이상감지 기본 숨김 규칙이 없다');
  assert.ok(html.includes('#jisuChiefBtn.is-detect:not(.is-angry) .jcb-detect-img{display:block !important; filter:none;}'), '이상감지 표시 규칙이 없다');
  assert.ok(html.includes('#jisuChiefBtn.is-detect:not(.is-angry) .jcb-normal-img{display:none !important;}'), '평소 캐릭터 숨김 규칙이 없다');
  const hero = html.slice(html.indexOf('class="jcb-tilt"'), html.indexOf('class="jcb-shadow"'));
  assert.ok(/jcb-normal-img/.test(hero) && /jcb-detect-img/.test(hero) && /jcb-angry-img/.test(hero), 'jcb-tilt 안에 세 캐릭터가 나란히 있지 않다');
});

test('표정 3단계 — 미확인 긴급 특이사항·환경 7일+ 미청소면 is-detect, 이월이 있으면 화난 얼굴이 우선', async () => {
  const seed = {
    'jisu-memos-v1': JSON.stringify([{ id: 'm1', target: 'inbound', text: '파렛트 파손', urgent: true, at: '12. 08. 07:00', day: today }]),
    'jisu-env-log-v1': JSON.stringify([{ day: addDays(today, -10), unit: '3,4', equip: '분체', round: 1, td: '12. 08. 07:00' }])
  };
  const p = await load(seed);
  try {
    const w = p.w;
    const btn = w.document.getElementById('jisuChiefBtn');
    assert.ok(btn, '#jisuChiefBtn 이 없다');
    w.jisuChiefTest.moodSync();
    assert.equal(btn.classList.contains('is-detect'), true, '이상감지 표정이 켜지지 않았다');
    assert.equal(btn.classList.contains('is-angry'), false, '이월이 없는데 화난 표정이다');
    assert.equal(btn.getAttribute('data-mood'), 'detect');
    assert.match(btn.title, /이상감지/, 'title 에 이상감지 사유가 없다: ' + btn.title);
    assert.match(w.jisuChiefTest.detectReason(), /긴급 특이사항/, '이상감지 사유가 긴급 특이사항이 아니다: ' + w.jisuChiefTest.detectReason());

    /* 이월 버튼에 불이 들어오면(has-pending) 화난 얼굴이 우선 — is-detect 는 꺼진다 */
    const row = w.document.getElementById('sideToolsRow');
    let hb = row.querySelector('.carry-tool-btn');
    if (!hb) { hb = w.document.createElement('button'); hb.className = 'carry-tool-btn'; row.appendChild(hb); }
    hb.classList.add('has-pending');
    w.jisuChiefTest.moodSync();
    assert.equal(btn.classList.contains('is-angry'), true, '이월인데 화난 표정이 아니다');
    assert.equal(btn.classList.contains('is-detect'), false, '이월·이상감지가 동시에 켜졌다');
    assert.equal(btn.getAttribute('data-mood'), 'angry');

    /* 이월이 사라지면 다시 이상감지 → 특이사항을 확인하면 평소 */
    hb.classList.remove('has-pending');
    w.jisuChiefTest.moodSync();
    assert.equal(btn.getAttribute('data-mood'), 'detect');
    const memos = JSON.parse(w.localStorage.getItem('jisu-memos-v1'));
    memos[0].ack = true; memos[0].ackAt = '12. 08. 07:10';
    w.localStorage.setItem('jisu-memos-v1', JSON.stringify(memos));
    const log = JSON.parse(w.localStorage.getItem('jisu-env-log-v1'));
    log[0].day = today;      /* 3,4호기 오늘 청소 → 7일+ 조건 해제 */
    w.localStorage.setItem('jisu-env-log-v1', JSON.stringify(log));
    w.jisuChiefTest.moodSync();
    assert.equal(btn.getAttribute('data-mood'), 'calm', '확인 뒤에도 이상감지가 남아 있다: ' + btn.title);
    assert.equal(btn.classList.contains('is-detect'), false);
    assert.equal(p.errors.length, 0, p.errors.join(' | '));
  } finally { softClose(p.w); }
});

/* ═════════ ③ 패치 A — 질문 난이도·systemInstruction·스키마 ═════════ */
test('패치 A — 단순 조회는 fast(768·thinking 0), 일괄등록·복합 질문은 pro(4096·1024/2048) 로 나뉜다', async () => {
  const p = await load({});
  try {
    const w = p.w;
    const cls = w.jisuChiefTest.classifyChiefQuery;
    /* 2026-12-17 추론가속 — 단건 조회 fast(768·thinking 0), 심층 4096·1024, 일괄 4096·2048 */
    assert.deepEqual(plain(cls('2동 몇 건 남았어?')), { tier: 'fast', maxTokens: 768, thinkingBudget: 0, reason: 'normal' });
    const table = '12월 9일 포장 2 LOT\n12월 10일 출하준비\n12월 11일 입고 20 TON\n12월 12일 포장 3 LOT';
    const b = cls('이 표 일괄등록해줘\n' + table);
    assert.equal(b.tier, 'pro', '일괄등록이 pro 로 라우팅되지 않았다: ' + JSON.stringify(b));
    assert.equal(b.maxTokens, 4096, '일괄등록 토큰이 4096 이 아니다');
    const c = cls('이번 주 3동 반복 이슈 원인 분석해서 정리해줘');
    assert.equal(c.tier, 'pro', '복합 분석이 pro 가 아니다');
    assert.equal(c.maxTokens, 4096, '심층 분석 토큰이 4096 이 아니다');
    assert.equal(c.thinkingBudget, 1024, '심층 분석 thinking 이 1024 가 아니다');
    /* 여러 줄(3줄 이상)도 일괄로 본다 */
    assert.equal(cls('포장 1\n출고 2\n입고 3').tier, 'pro');
    assert.equal(p.errors.length, 0, p.errors.join(' | '));
  } finally { softClose(p.w); }
});

test('패치 A — 요청에 systemInstruction·responseJsonSchema 가 실리고, 스키마 400 이면 스키마만 빼고 같은 모델로 다시 부른다', async () => {
  const p = await load({ 'jisu-chief-gemini-key': 'AIzaTESTKEY' });
  try {
    const w = p.w;
    w.__geminiReply = reply('지수 비서실장입니다. 남은 작업은 1건입니다.');
    assert.equal(await w.jisuChief.ask('2동 몇 건 남았어?'), true);
    await sleep(60);
    const g1 = bodyOf(chatReqs(p.gemini)[0]);
    assert.ok(g1.systemInstruction && g1.systemInstruction.parts[0].text.indexOf('지수 비서실장') >= 0, 'systemInstruction 이 없다');
    assert.ok(g1.generationConfig.responseJsonSchema, 'responseJsonSchema 가 없다');
    assert.equal(g1.generationConfig.maxOutputTokens, 768);
    assert.equal(g1.generationConfig.thinkingConfig, undefined, '단건(fast)인데 thinkingConfig 가 실렸다');
    assert.ok(/2동/.test(g1.contents[g1.contents.length - 1].parts[0].text), '마지막 턴이 이번 질문이 아니다');

    /* 스키마를 모르는 API(400) → 스키마만 빼고 같은 모델 재시도 */
    let n = 0;
    w.__geminiReply = null;
    w.__geminiHook = (u, opts, idx) => {
      const body = JSON.parse(String(opts.body || '{}'));
      if (body.generationConfig && body.generationConfig.responseJsonSchema) {
        n++;
        return Promise.resolve({ ok: false, status: 400, json: () => Promise.resolve({ error: { message: 'Unknown name "responseJsonSchema": cannot find field.' } }) });
      }
      return Promise.resolve({ ok: true, status: 200, json: () => Promise.resolve(reply('지수 비서실장입니다. 재시도 성공입니다.')) });
    };
    const before = chatReqs(p.gemini).length;
    assert.equal(await w.jisuChief.ask('입고는?'), true, '스키마 400 뒤 재시도가 실패했다');
    await sleep(60);
    const tries = chatReqs(p.gemini).slice(before);
    assert.equal(n, 1, '스키마 거부 재시도가 한 번이 아니다: ' + n);
    assert.equal(tries.length, 2, '재시도 횟수가 다르다: ' + tries.length);
    assert.equal(bodyOf(tries[1]).generationConfig.responseJsonSchema, undefined, '재시도에 스키마가 남아 있다');
    assert.ok(tries[0].url.indexOf('gemini-2.5-flash') >= 0 && tries[1].url.indexOf('gemini-2.5-flash') >= 0, '같은 모델로 다시 부르지 않았다');
    assert.equal(p.errors.length, 0, p.errors.join(' | '));
  } finally { softClose(p.w); }
});

test('패치 A — 일괄등록 질문은 Pro 풀(flash → pro) 모델로 먼저 부르고 토큰이 늘어난다', async () => {
  const p = await load({ 'jisu-chief-gemini-key': 'AIzaTESTKEY' });
  try {
    const w = p.w;
    w.__geminiReply = reply('지수 비서실장입니다. 12/9~12/12 4건을 등록할까요?', [{ type: 'open_batch' }]);
    const ask = '일괄등록 해줘\n2026-12-09 포장 2 LOT\n2026-12-10 출하준비\n2026-12-11 입고 20 TON';
    assert.equal(await w.jisuChief.ask(ask), true);
    await sleep(60);
    const g = chatReqs(p.gemini)[0];
    /* 2026-12-17 추론가속 — MODELS_PRO 1순위가 flash, Pro 는 폴백 */
    assert.ok(g.url.indexOf('gemini-2.5-flash:') >= 0, 'pro 풀 1순위가 gemini-2.5-flash 가 아니다: ' + g.url);
    assert.equal(bodyOf(g).generationConfig.maxOutputTokens, 4096);
    assert.ok(bodyOf(g).generationConfig.thinkingConfig.thinkingBudget > 0, 'pro 인데 thinking 이 0 이다');
    assert.equal(bodyOf(g).generationConfig.thinkingConfig.thinkingBudget, 2048, '일괄 thinking 이 2048 이 아니다');
    assert.equal(p.errors.length, 0, p.errors.join(' | '));
  } finally { softClose(p.w); }
});

/* ═════════ ④ 패치 B — 과거 기간 상세 ═════════ */
test('패치 B — "어제 이월" 질문에 어제 날짜 상세(전체·완료·이월 항목)가 붙는다', async () => {
  const y = addDays(today, -1);
  const seed = {
    [COMMANDS]: JSON.stringify([
      { id: 'y1', target: 'outbound', kind: 'instruction', text: 'L1 18t', day: y, carried: true, carryCount: 2, carryFrom: '2026-12-06' },
      { id: 'y2', target: 'packaging', kind: 'instruction', text: '포장 2 LOT', day: y, completed: true },
      { id: 't1', target: 'inbound', kind: 'instruction', text: '입고 20 TON', day: today }
    ])
  };
  const p = await load(seed);
  try {
    const w = p.w;
    const snap = w.jisuChief.buildSnapshot();
    const extra = w.jisuChiefTest.buildPeriodDetail('어제 이월된 작업 뭐였어?', today);
    assert.match(extra, new RegExp('어제\\(' + y + '\\) 상세'), '어제 상세 제목이 없다: ' + extra);
    assert.match(extra, new RegExp(y + ': 전체 2 · 완료 1 · 이월 1'), '어제 집계가 틀렸다: ' + extra);
    assert.match(extra, /이월: \[출고\] L1 18/, '이월 항목이 없다: ' + extra);
    const brief = w.jisuChief.snapshotBrief(snap, '어제 이월된 작업 뭐였어?', []);
    assert.ok(brief.indexOf('어제(' + y + ') 상세') >= 0, 'snapshotBrief 에 기간 상세가 붙지 않았다');
    /* 날짜 없는 질문에는 붙지 않는다 */
    assert.equal(w.jisuChiefTest.buildPeriodDetail('오늘 남은 작업 요약', today), '', '기간 키워드가 없는데 상세가 붙었다');
    assert.equal(p.errors.length, 0, p.errors.join(' | '));
  } finally { softClose(p.w); }
});

/* ═════════ ⑤ 패치 C — 현장 영구 메모리 ═════════ */
test('패치 C — "기억해" 는 save_memory 계획으로 뜨고, [적용 확인] 뒤 localStorage 에 남아 다음 날도 규칙으로 들어간다', async () => {
  const p = await load({ 'jisu-chief-gemini-key': 'AIzaTESTKEY' });
  try {
    const w = p.w;
    w.__geminiReply = reply('지수 비서실장입니다. 앞으로 똥백은 포장으로 기억하겠습니다.', [{ type: 'save_memory', text: '똥백은 포장으로 기억' }]);
    assert.equal(await w.jisuChief.ask('앞으로 똥백은 포장으로 기억해'), true);
    await sleep(80);
    const plan = w.document.querySelector('[data-cb-plan]');
    assert.ok(plan, '실행 계획 카드가 없다');
    assert.match(plan.textContent, /현장 규칙 기억/, '계획 카드에 현장 규칙 기억이 없다: ' + plan.textContent);
    assert.equal(w.localStorage.getItem(MEMKEY), null, '[적용 확인] 전에 저장됐다');
    w.document.querySelector('[data-cb-apply]').click();
    await sleep(120);
    const mem = JSON.parse(w.localStorage.getItem(MEMKEY) || '[]');
    assert.equal(mem.length, 1, '저장된 현장 기억이 1개가 아니다: ' + JSON.stringify(mem));
    assert.equal(mem[0].text, '똥백은 포장으로 기억');
    assert.match(w.jisuChiefTest.buildChiefMemoryPrompt(), /똥백은 포장으로 기억/, '프롬프트에 현장 기억이 없다');
    /* 다음 질문의 systemInstruction·첫 턴 규칙에 기억이 들어간다 */
    w.__geminiReply = reply('지수 비서실장입니다. 기억하고 있습니다.');
    assert.equal(await w.jisuChief.ask('똥백 어디로?'), true);
    await sleep(60);
    const g = bodyOf(chatReqs(p.gemini)[chatReqs(p.gemini).length - 1]);
    assert.ok(/\[현장 영구 기억\]/.test(g.systemInstruction.parts[0].text), 'systemInstruction 에 현장 기억이 없다');
    assert.match(g.systemInstruction.parts[0].text, /똥백은 포장으로 기억/);
    assert.equal(p.errors.length, 0, p.errors.join(' | '));
  } finally { softClose(p.w); }
});

/* ═════════ ⑥ 패치 D — 선제 이상 감지 ═════════ */
test('패치 D — 이월·마감 임박·환경 7일+ 를 buildChiefProactiveAlerts 가 집계하고, 말풍선을 열면 카드로 먼저 보인다', async () => {
  const seed = {
    [COMMANDS]: JSON.stringify([
      { id: 'c1', target: 'outbound', kind: 'instruction', text: 'L1 18t', day: today, carried: true, carryCount: 1, carryFrom: '2026-12-07' },
      { id: 'c2', target: 'inbound', kind: 'instruction', text: '입고 20 TON', day: today }
    ]),
    'jisu-env-log-v1': JSON.stringify([{ day: addDays(today, -9), unit: '5,6', equip: '분체', round: 1, td: '12. 08. 07:00' }])
  };
  const p = await load(seed);
  try {
    const w = p.w;
    const snap = w.jisuChief.buildSnapshot();
    const alerts = plain(w.jisuChiefTest.buildChiefProactiveAlerts(snap));
    assert.ok(alerts.some(a => a.key === 'carry' && /이월 작업 1건/.test(a.title)), '이월 경고가 없다: ' + JSON.stringify(alerts));
    assert.ok(alerts.some(a => a.key === 'env' && /5,6호기/.test(a.title)), '환경 7일+ 경고가 없다: ' + JSON.stringify(alerts));
    /* 2026-12-13 수뽕 님 — 자동 선제 알림 카드는 더 띄우지 않는다(집계는 남고 화면 표시만 끈다) */
    w.jisuChief.open();
    await sleep(120);
    const texts = Array.from(w.document.querySelectorAll('#cbMsgs .cb-msg.ai .cb-bub')).map(el => el.textContent.trim()).join(' | ');
    assert.equal(/이월 작업이 1건/.test(texts), false, '자동 선제 카드가 말풍선에 붙었다: ' + texts);
    assert.equal(/청소가 7일 넘게/.test(texts), false, '자동 선제 카드가 말풍선에 붙었다: ' + texts);
    /* 같은 경고는 하루에 한 번만 — 다시 열어도 늘어나지 않는다 */
    const n1 = w.document.querySelectorAll('#cbMsgs .cb-msg.ai').length;
    w.jisuChief.close(); w.jisuChief.open();
    await sleep(120);
    assert.equal(w.document.querySelectorAll('#cbMsgs .cb-msg.ai').length, n1, '같은 경고가 다시 붙었다');
    assert.equal(p.errors.length, 0, p.errors.join(' | '));
  } finally { softClose(p.w); }
});

/* ═════════ ⑦ 빌드 202612071845 병합 — 외부 이송 입·출고 분류 ═════════ */
test('외부 공장 이송 — 세종2공장에서 나가면 출고, 들어오면 입고 (화살표는 →·⇒·->·=> 만)', async () => {
  const p = await load({});
  try {
    const w = p.w;
    const targetOf = (line) => {
      const g = plain(w.jisuBatchApi.parse(line, 'inbound') || []);
      const items = g.reduce((a, x) => a.concat(x.items || []), []);
      return items.map(it => it.target);
    };
    assert.deepEqual(targetOf('세종2공장 → 포항'), ['outbound'], '세종2공장 → 포항 이 출고가 아니다');
    assert.deepEqual(targetOf('세종음극재2공장 → 울주'), ['outbound'], '세종음극재2공장 → 울주 이 출고가 아니다');
    assert.deepEqual(targetOf('울주(세광) → 세종음극재2공장 20 TON'), ['inbound'], '울주 → 세종2공장 이 입고가 아니다');
    assert.deepEqual(targetOf('포항 -> 세종2공장 5 TON'), ['inbound'], '-> 화살표 입고가 아니다');
    /* 출고 줄은 입고로 읽지 않는다 (한글 \\b 미동작 보완) */
    assert.ok(!targetOf('출고 포항 → 세종2공장 3 TON').includes('inbound'), '출고 줄이 입고로 분류됐다');
    /* '>' 한 글자는 비교 문장이다 — 구역 낱말이 앞에 있으면 그 구역 그대로 두고 이송으로 읽지 않는다 */
    assert.ok(!targetOf('포장 수량 > 세종2공장 확인').includes('inbound'), '비교 문장이 입고로 분류됐다');
    assert.equal(p.errors.length, 0, p.errors.join(' | '));
  } finally { softClose(p.w); }
});

/* ═════════ ⑧ 빌드 2026121845 병합 — 향후 31일 예약·오늘 등록 건수 ═════════ */
test('예약 인지 — 향후 31일 전체와 오늘 등록 건수를 세고, 작년 같은 월·일 구데이터는 오늘 등록으로 세지 않는다', async () => {
  const seed = {
    [SCHED]: JSON.stringify([
      { id: 'a', date: addDays(today, 20), target: 'packaging', text: '포장 2 LOT', createdDay: today, created: '12. 08. 07:00' },
      /* 연도 없는 '12. 08. 07:00' 은 실행 날짜에 따라 '오늘'이 되기도 한다 — 오늘 날짜로 만든다(2026-12-09) */
      { id: 'b', date: '2025' + today.slice(4), target: 'outbound', text: '작년 출고', created: today.slice(5, 7) + '. ' + today.slice(8, 10) + '. 07:00' },
      { id: 'c', date: addDays(today, 3), target: 'inbound', text: '입고 20 TON', created: today + ' 07:10' },
      { id: 'd', date: addDays(today, 2), target: 'pitch', text: '피치 작업', created: addDays(today, -1).slice(5, 7) + '. ' + addDays(today, -1).slice(8, 10) + '. 20:00' },
      { id: 'e', date: '2025' + today.slice(4), target: 'packaging', text: '작년 포장', createdDay: '2025' + today.slice(4), created: today.slice(5, 7) + '. ' + today.slice(8, 10) + '. 07:00' }
    ])
  };
  const p = await load(seed);
  try {
    const w = p.w;
    const snap = plain(w.jisuChief.buildSnapshot());
    assert.equal(snap.plans.upcomingCount, 3, '향후 예약 건수가 다르다: ' + snap.plans.upcomingCount);
    assert.equal(snap.plans.addedToday, 2, '오늘 등록 건수가 다르다(작년 기록이 섞였거나 빠졌다): ' + snap.plans.addedToday + ' ' + JSON.stringify(snap.plans.addedTodayDates));
    assert.ok(snap.plans.upcomingDays.some(d => d.date === addDays(today, 20)), '향후 20일 뒤 예약이 목록에 없다');
    const s2 = w.jisuChief.snapshotBrief(w.jisuChief.buildSnapshot(), '이번 주 일정 알려줘', []);
    assert.match(s2, /향후 31일 총 3건/, '선별 요약에 향후 31일 건수가 없다: ' + s2);
    assert.equal(p.errors.length, 0, p.errors.join(' | '));
  } finally { softClose(p.w); }
});
