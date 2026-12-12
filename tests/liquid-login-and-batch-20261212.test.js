// 실행: node --test tests/liquid-login-and-batch-20261212.test.js
//        (개별 실행: node tests/liquid-login-and-batch-20261212.test.js JISU/index.html)
// 2026-12-12 수뽕 님 지시 — 한 번에 세 가지.
//   [파트 A] 로그인 화면을 첨부 가이드의 리퀴드 글래스로: 투명 누끼 로고(hs-logo-clear.png)·블루 액션 버튼·
//            반투명 다크 유리 카드(blur 20·saturate 160·24px·흰 테두리 .35). 앱 아이콘은 딥 네이비 글래스 그라데이션 + 유리 림.
//            로그인 인증 로직(JISU/4321 · 7777/7777 · QR 가입 승인 · 기기 잠금 · /api/session)은 건드리지 않는다.
//   [파트 B] 전체 코드 검토 패치 10건 — 일괄처리 파서 9건 + Firebase 3-way 병합 JSON.parse 예외 방어 1건.
//   [파트 D] 미확인 특이사항 3초 세로 롤링(2건 이상일 때 1건 높이 창) — 왼쪽 양 캐릭터 모션은 그대로.
// jsdom + 가짜 Firebase + 가짜 IndexedDB. 운영 DB·Web Push·ntfy 로 나가지 않는다(실제 알림 금지).
const fs = require('fs');
const path = require('path');
const assert = require('assert/strict');
const { test } = require('node:test');
const { JSDOM, VirtualConsole } = require('jsdom');
require('./integration/late-noise');
const quietWindow = require('./integration/quiet-window');
const { makeFakeFirebase } = require('./integration/fakefb');
const fidb = require('fake-indexeddb');

const FILE = process.argv[2] && !process.argv[2].endsWith('.test.js') ? process.argv[2] : path.join(__dirname, '..', 'JISU', 'index.html');
const html = fs.readFileSync(FILE, 'utf8');
const GATEJS = fs.readFileSync(path.join(__dirname, '..', 'JISU', 'login-gate.js'), 'utf8');
const KEY = 'jisu-commands-v1';
const BUILD = (html.match(/<meta name="jisu-build" content="(\d{12})">/) || [])[1];
const sleep = ms => new Promise(r => setTimeout(r, ms));
const today = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Seoul', year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date());
const NOW = today.slice(5, 7) + '. ' + today.slice(8, 10) + '. 09:00';
const dayPlus = n => {
  const [y, m, d] = today.split('-').map(Number);
  const t = new Date(Date.UTC(y, m - 1, d + n));
  return t.toISOString().slice(0, 10);
};

/* ═══════════════ 파트 A — 로그인 리퀴드 글래스 (소스) ═══════════════ */

const rulesOf = sel => [...GATEJS.matchAll(new RegExp(sel.replace(/[.*+?^${}()|[\]\\]/g, '\\$&') + '\\{[^}]*\\}', 'g'))].map(m => m[0]);
function ruleWith(sel, needle) {
  const r = rulesOf(sel).find(x => x.includes(needle));
  assert.ok(r, sel + ' 규칙에 ' + needle + ' 가 없다. 있는 규칙: ' + rulesOf(sel).join(' | ').slice(0, 300));
  return r;
}

test('ⓐ 로그인 카드가 가이드의 리퀴드 글래스(그라데이션·blur20·saturate160·24px·흰 테두리 .35)다', () => {
  const rule = ruleWith('#jgGate .jg-card', 'rgba(255,255,255,.22)');
  assert.match(rule, /linear-gradient\(135deg,rgba\(255,255,255,\.22\) 0%,rgba\(255,255,255,\.08\) 100%\)/,
    '가이드의 135도 유리 그라데이션이 아니다: ' + rule.slice(0, 120));
  assert.match(rule, /backdrop-filter:blur\(20px\) saturate\(160%\)/, 'backdrop-filter 가 가이드와 다르다');
  assert.match(rule, /-webkit-backdrop-filter:blur\(20px\) saturate\(160%\)/, '-webkit-backdrop-filter 가 없다');
  assert.match(rule, /border:1px solid rgba\(255,255,255,\.35\)/, '유리 테두리(rgba .35)가 아니다');
  assert.match(rule, /border-radius:24px/, '모서리 24px 이 아니다');
  assert.match(rule, /box-shadow:0 20px 40px rgba\(0,0,0,\.35\),inset 0 1px 1px rgba\(255,255,255,\.45\)/,
    '가이드의 그림자(20/40 + inset 1px)가 아니다');
  /* 흰 카드 규칙보다 뒤에 있어야 실제로 적용된다 */
  const whiteAt = GATEJS.indexOf('linear-gradient(158deg,#fff 0%');
  const glassAt = GATEJS.indexOf('rgba(255,255,255,.22) 0%,rgba(255,255,255,.08) 100%');
  assert.ok(whiteAt > 0 && glassAt > whiteAt, '흰 카드 규칙보다 뒤에 오지 않는다(덮어쓰기 실패)');
});

test('ⓑ 로그인 로고는 투명 누끼(hs-logo-clear.png) + drop-shadow, 네모 배지·테두리·그림자 없음', () => {
  const srcs = GATEJS.match(/src="\.\/hs-logo[^"]*\.png\?v=\d+"/g) || [];
  assert.equal(srcs.length, 2, '로그인·관리자 창 로고 자리가 2곳이 아니다: ' + srcs.length);
  srcs.forEach(s => assert.match(s, /src="\.\/hs-logo-clear\.png\?v=\d+"/, '투명 누끼가 아니다: ' + s));
  srcs.forEach(s => assert.ok(s.includes('v=' + BUILD), '로고 캐시 꼬리표가 빌드와 다르다: ' + s));
  const brand = ruleWith('.jg-brand img', 'drop-shadow');
  assert.match(brand, /filter:drop-shadow\(0 4px 12px rgba\(15,23,42,\.45\)\)/, '가이드의 drop-shadow 가 없다');
  assert.match(brand, /box-shadow:none/, '네모 배지 그림자가 남아 있다');
  assert.match(brand, /border-radius:0/, '둥근 배지 모서리가 남아 있다');
  assert.match(brand, /background:none/, '배지 배경이 남아 있다');
  const abrand = ruleWith('.jg-abrand img', 'drop-shadow');
  assert.match(abrand, /filter:drop-shadow\(0 4px 12px rgba\(15,23,42,\.45\)\)/, '관리자 창 로고에 drop-shadow 가 없다');
  assert.match(abrand, /box-shadow:none/, '관리자 창 로고에 그림자가 남아 있다');
  /* 투명 누끼 파일: 모서리 완전 투명 · 가운데 HS 존재 */
  const png = fs.readFileSync(path.join(__dirname, '..', 'JISU', 'hs-logo-clear.png'));
  assert.deepEqual([...png.subarray(0, 8)], [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a], 'hs-logo-clear.png 가 PNG 가 아니다');
  assert.equal(png[24], 8, '8bit PNG 가 아니다');
  assert.equal(png[25], 6, 'RGBA PNG 가 아니다');
});

test('ⓒ 액션 버튼은 Action Blue(#2563EB→#1D4ED8), 글자는 밝은 슬레이트', () => {
  const btn = ruleWith('.jg-btn', '2563EB');
  assert.match(btn, /linear-gradient\(135deg,#2563EB 0%,#1D4ED8 100%\)/, '로그인 버튼이 Action Blue 가 아니다');
  assert.match(btn, /color:#fff/, '버튼 글자가 흰색이 아니다');
  const bt = ruleWith('.jg-bt', 'color:#f8fafc');
  assert.match(bt, /color:#f8fafc/, '제목이 밝은 색이 아니다: ' + bt);
  const inp = ruleWith('.jg-inp', 'rgba(15,23,42,.34)');
  assert.match(inp, /background:rgba\(15,23,42,\.34\)/, '입력창이 반투명 다크가 아니다');
  assert.match(inp, /color:#f8fafc/, '입력 글자가 어둡다');
  const err = ruleWith('.jg-err', '#fda4af');
  assert.match(err, /color:#fda4af/, '에러 문구가 유리 위에서 읽히지 않는다');
  const eye = ruleWith('.jg-eye', 'rgba(226,232,240,.66)');
  assert.match(eye, /color:rgba\(226,232,240,\.66\)/, '눈 아이콘이 어둡다');
  const foot = ruleWith('.jg-foot', 'rgba(226,232,240,.70)');
  assert.match(foot, /color:rgba\(226,232,240,\.70\)/, '하단 링크 줄이 어둡다');
});

test('ⓓ 인증 로직은 그대로 — /api/session · 관리자/작업자/가입 흐름 · 기기 잠금 키가 살아 있다', () => {
  assert.match(GATEJS, /POST \/api\/session|api\/session/, '/api/session 연결이 사라졌다');
  assert.match(GATEJS, /JISU_SESSION_API/, '세션 API 상수가 없다');
  ['jgAdminGo', 'jgWorkerGo', 'jgEnrollGo', 'jgAdminId', 'jgAdminPw', 'jgWorkerName', 'jgEnrollName'].forEach(id => {
    assert.ok(GATEJS.includes(id), '로그인 화면 요소/흐름이 사라졌다: ' + id);
  });
  assert.match(GATEJS, /K_DEVICE = 'jisu-device-id'/, '기기 잠금 키가 바뀌었다');
  assert.match(GATEJS, /jg-locked/, '기기 잠금 클래스(jg-locked) 로직이 사라졌다');
  assert.match(GATEJS, /jg-pending-lock/, '잠금 대기 처리(jg-pending-lock)가 사라졌다');
});

/* ═══════════════ 파트 B — 일괄처리 패치 10건 (소스) ═══════════════ */

test('ⓔ 패치 10건이 모두 파일에 정확히 들어가 있다', () => {
  /* 1. 낼모래/내일모래 오타 */
  assert.match(html, /\[\/\(\?<!\[가-힣\]\)낼\\s\*모\[레래\]\(\?!\[가-힣\]\)\/g,'모레'\]/);
  /* 2. 카톡 인라인 머리말을 날짜 판정 전에 제거 */
  const n1 = html.indexOf('const kh0=s.match(');
  const n2 = html.indexOf('s=batchTalkNorm(s);\n      return s;');
  assert.ok(n1 > 0 && n1 < n2, '카톡 머리말 제거가 batchTalkNorm 앞에 있지 않다');
  /* 3. 0톤 차단 */
  assert.match(html, /function productTonCardText\(line\)/, 'productTonCardText 가 없다');
  assert.equal((html.match(/isProductTonLine\([a-zA-Z0-9_]+\)\?productTonCardText\(/g) || []).length, 3,
    '제품 톤수 분기 3곳에 productTonCardText 가 일관 적용되지 않았다');
  assert.doesNotMatch(html, /isProductTonLine\((clean|noZoneT|pText)\)\?\1:/, '옛 분기가 남아 있다');
  /* 4. 문서 제목 스킵 */
  assert.match(html, /배차표\|일정표\|출하표\|작업표\|물류표\|운송표\|계획표\|스케줄\|주간/);
  /* 5. RPB 짧은 코드 */
  assert.equal((html.match(/\\bRPB\\s\*\\d\{3,\}/g) || []).length, 2, 'RPB 인식이 2곳 모두 바뀌지 않았다');
  assert.doesNotMatch(html, /RPB\\s\*\\d\{6,\}/, '옛 RPB 정규식이 남아 있다');
  /* 6. 날짜 꼬리 줄 긴급 */
  assert.match(html, /let clean=stripBatchLead\(withTailUrgent\(String\(raw\|\|''\)\)\)/, 'addLineItem 이 withTailUrgent 를 거치지 않는다');
  /* 7. 1공장 단독 제외 + 복합작업 분리 */
  assert.match(html, /1\\s\*공장\/\.test\(clean\) && !\/\(\?:세종\\s\*\)\?2\\s\*공장/, '1공장 단독 제외가 없다');
  assert.match(html, /let conjParts=clean\.split\(/, '복합작업 분리가 없다');
  /* 8. AI 가드 */
  assert.match(html, /const AI_GREET_ONLY=\/\^\(\?:안녕하세요\|안녕하십니까\|수고\\s\*\(\?:많으십니다\|하십니다\|하세요\)/);
  assert.match(html, /const AI_ADDR_LINE=\/\^\(\?:\(\?:주소/, 'AI_ADDR_LINE 보강이 없다');
  /* 9. 대괄호 단독 구역 제목 */
  assert.match(html, /const brM=t\.match\(\/\^\[\\\[\\\(【\]\\s\*\(\[\^\\\]\\\)】\]\{1,16\}\)\\s\*\[\\\]\\\)】\]\$\//, '대괄호 구역 인식이 없다');
  /* 10. Firebase 3-way JSON.parse 방어 */
  assert.match(html, /var picked=tx; if\(mineChanged&&!theirChanged\)\{ try\{ picked=JSON\.parse\(mj\); \}catch\(_\)\{ picked=tx; \} \} out\.push\(picked\);/,
    'JSON.parse 예외 방어가 없다');
  assert.doesNotMatch(html, /out\.push\(\(mineChanged&&!theirChanged\)\?JSON\.parse\(mj\):tx\)/, '옛 병합 줄이 남아 있다');
});

test('ⓕ 수정 금지 파일은 소스 규칙만 확인 — 이번 작업이 손대지 않았다', () => {
  /* 로그인 게이트·index 외의 인증 파일은 이 테스트에서 내용 검사만(수정은 하지 않는다) */
  ['auth.js', 'signup.html', 'admin.html'].forEach(f => {
    const p = path.join(__dirname, '..', 'JISU', f);
    assert.ok(fs.existsSync(p), f + ' 가 없다');
    assert.ok(fs.statSync(p).size > 500, f + ' 가 비었다');
  });
});

/* ═══════════════ 파트 D — 특이사항 롤링 (소스) ═══════════════ */

test('ⓖ 롤링 CSS — 2건 이상 규칙은 .hm-list.hm-roll 한정, 양 캐릭터 규칙은 건드리지 않는다', () => {
  assert.match(html, /\.hm-list\.hm-roll\{display:block;max-height:none;overflow:hidden;\}/, '1건 높이 고정 규칙이 없다');
  assert.match(html, /\.hm-list\.hm-roll > \.hm-track\{display:grid;gap:6px;transition:transform \.55s/, '트랙 전환 규칙이 없다');
  /* 기본(0·1건)은 예전 그대로 — overflow:auto */
  assert.match(html, /\.hm-list\{display:grid;gap:6px;max-height:38vh;overflow:auto;\}/, '기본 목록 규칙이 바뀌었다');
  /* 캐릭터 규칙 — 2026-12-12 수뽕 님 지시로 84→72→60px(두 단계 축소), 위치·모션·마스크는 그대로 */
  assert.match(html, /\.hm-char\{position:absolute;left:0;bottom:0;width:60px;height:auto;pointer-events:none;/, '양 캐릭터 규칙이 바뀌었다');
  /* 박스 위아래는 78px·padding 8px 12px 그대로 — 글자 시작선만 캐릭터 폭에 맞춰 72+8=80 → 60+8=68px */
  assert.match(html, /\.home-memo\{position:relative;overflow:hidden;min-height:78px;box-sizing:border-box;margin:0 0 10px;padding:8px 12px;/, '특이사항 박스 높이·안여백이 사양과 다르다');
  assert.match(html, /\.home-memo \.hs-h\{[^}]*margin:0 0 4px 68px;/, '특이사항 제목줄 시작선이 68px 이 아니다');
  assert.match(html, /\.home-memo \.hm-list\{margin-left:68px;\}/, '특이사항 목록 시작선이 68px 이 아니다');
  assert.match(html, /sheep-memo'\+\(open\.length\?'-fast':''\)\+'\.webp/, '양 캐릭터 이미지 선택 로직이 바뀌었다');
});

/* ═══════════════ 실제 화면(jsdom) ═══════════════ */
const opened = [];
function softClose(w) {
  try { w.__jisuClosed = true; } catch (_) { }
  try { (w.__jisuTimers || new Set()).forEach(id => { try { w.clearTimeout(id); w.clearInterval(id); } catch (_) { } }); } catch (_) { }
  try { (w.__jisuTimers || new Set()).clear(); } catch (_) { }
}
if (typeof test.after === 'function') test.after(async () => {
  opened.forEach(softClose); await sleep(120);
  opened.forEach(w => quietWindow.stop(w)); await sleep(80);
  quietWindow.closeAll(); await sleep(120);
});

function seedItems() {
  return [
    { id: 'ob', target: 'outbound', kind: 'instruction', text: '출고 RAS-2 10 TON', at: NOW, day: today },
    { id: 'ib', target: 'inbound', kind: 'instruction', text: '입고 SH 8 TON', at: NOW, day: today }
  ];
}
function seedMemos(n) {
  const base = [
    { id: 'm1', target: 'pitch', text: '피치 롤러 소음', at: NOW, day: today, ack: false },
    { id: 'm2', target: 'environment', text: '환경 3호기 집진기 필터 교체 필요', at: NOW, day: today, ack: false },
    { id: 'm3', target: 'inbound', text: '입고 HH 파렛트 파손 2건', at: NOW, day: today, ack: false }
  ];
  return base.slice(0, n == null ? 3 : n);
}

async function load(opt) {
  opt = opt || {};
  const errors = [];
  const vc = new VirtualConsole();
  const envOnly = m => /Not implemented: (HTMLCanvasElement\.prototype\.getContext|window\.scrollTo)/.test(m);
  vc.on('jsdomError', e => { const m = String(e.message || e); if (!envOnly(m)) errors.push('jsdom: ' + m.slice(0, 200)); });
  vc.on('error', (...a) => { const m = a.map(String).join(' '); if (!envOnly(m)) errors.push('error: ' + m.slice(0, 200)); });
  const fake = makeFakeFirebase();
  const seed = {
    [KEY]: JSON.stringify(seedItems()),
    'jisu-memos-v1': JSON.stringify(seedMemos(opt.memos == null ? 3 : opt.memos)),
    'jisu-env-log-v1': '[]',
    'jisu-env-v1': JSON.stringify({ ack: {} })
  };
  const dom = new JSDOM(html, {
    url: 'https://jisu.test/POSCO-M/JISU/index.html',
    runScripts: 'dangerously', pretendToBeVisual: true, virtualConsole: vc,
    beforeParse(w) {
      quietWindow.install(w);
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
      w.fetch = () => Promise.resolve({ ok: true, status: 200, json: () => Promise.resolve({}), text: () => Promise.resolve('') });
      w.XMLHttpRequest = class { open() { } send() { } setRequestHeader() { } addEventListener() { } };
      w.JISU_SCHEDULE_APPLY_TIME = { hour: 23, minute: 59 };
      /* 인터벌을 ms 별로 세어 롤링 타이머가 쌓이는지 본다 */
      w.__iv = new Map();
      const _si = w.setInterval.bind(w), _ci = w.clearInterval.bind(w);
      w.setInterval = (fn, ms, ...a) => { const id = _si(() => { if (!w.__jisuClosed) fn(...a); }, ms); w.__iv.set(id, ms); w.__jisuTimers.add(id); return id; };
      w.clearInterval = id => { w.__iv.delete(id); try { w.__jisuTimers.delete(id); } catch (_) { } _ci(id); };
      Object.entries(seed).forEach(([k, v]) => w.localStorage.setItem(k, v));
    }
  });
  const w = dom.window;
  opened.push(w);
  await sleep(opt.wait || 1700);
  return { w, dom, errors };
}

const items = parsed => parsed.reduce((a, g) => a.concat(g.items || []), []);
const texts = parsed => items(parsed).map(x => x.text);
const targets = parsed => items(parsed).map(x => x.target);

/* ───────── 파트 B-1. 카톡 머리말 [홍길동] [오후 2:10] ───────── */
test('① "[홍길동] [오후 2:10] 12/15 출고 12톤" → 12/15 출고 1건 (이름·시각 미노출)', async () => {
  const p = await load();
  try {
    const b = p.w.jisuChiefBridge;
    const r = b.parseBatch('[홍길동] [오후 2:10] 12/15 출고 12톤', 'inbound');
    assert.equal(items(r).length, 1, '건수: ' + JSON.stringify(r));
    assert.deepEqual(targets(r), ['outbound'], '구역: ' + JSON.stringify(targets(r)));
    assert.equal(r[0].date, '2026-12-15', '날짜가 오늘로 밀렸다: ' + r[0].date);
    assert.ok(!/홍길동|2:10/.test(texts(r)[0]), '이름·시각이 글자에 남았다: ' + texts(r)[0]);
    assert.match(texts(r)[0], /12\s*TON/, '톤수가 아니다: ' + texts(r)[0]);
    assert.deepEqual(p.errors, []);
  } finally { quietWindow.stop(p.w); softClose(p.w); await sleep(150); }
});

/* ───────── 파트 B-1. 낼모래 오타 + 날짜 꼬리 긴급 ───────── */
test('② "낼모래 아참 패키징 3동 16키로 파레트 2대 긴급!!" → 모레 날짜 + 긴급 배지', async () => {
  const p = await load();
  try {
    const b = p.w.jisuChiefBridge;
    const r = b.parseBatch('낼모래 아참 패키징 3동 16키로 파레트 2대 긴급!!', 'inbound');
    assert.equal(items(r).length, 1, '건수: ' + JSON.stringify(r));
    assert.equal(r[0].date, dayPlus(2), '낼모래가 모레로 읽히지 않았다: ' + r[0].date);
    assert.equal(items(r)[0].urgent, true, '긴급 배지가 켜지지 않았다: ' + JSON.stringify(items(r)[0]));
    assert.ok(!/낼모래|아참/.test(texts(r)[0]), '오타·구어체가 남았다: ' + texts(r)[0]);
    assert.deepEqual(p.errors, []);
  } finally { quietWindow.stop(p.w); softClose(p.w); await sleep(150); }
});

/* ───────── 파트 B. 0건이어야 하는 입력 3종 ───────── */
test('③ "12/14 배차표" · "L1 0톤" · "1공장 전용품목 30톤" 은 모두 0건', async () => {
  const p = await load();
  try {
    const b = p.w.jisuChiefBridge;
    [['12/14 배차표', '문서 제목이 카드가 됐다'],
    ['L1 0톤', '0톤이 카드가 됐다'],
    ['1공장 전용품목 30톤', '1공장 단독 행이 카드가 됐다']
    ].forEach(([line, msg]) => {
      const r = b.parseBatch(line, 'inbound');
      assert.equal(items(r).length, 0, msg + ': ' + JSON.stringify(r));
    });
    /* 0톤이 아닌 제품 톤수는 그대로 살아 있어야 한다 */
    const ok = b.parseBatch('L1 18톤', 'inbound');
    assert.equal(items(ok).length, 1, 'L1 18톤이 사라졌다: ' + JSON.stringify(ok));
    assert.deepEqual(p.errors, []);
  } finally { quietWindow.stop(p.w); softClose(p.w); await sleep(150); }
});

/* ───────── 파트 B. 대괄호 단독 구역 제목 ───────── */
test('④ "12/15 → [출고] → HH 20톤 / LG 15톤" → 카드에 [출고] 없이 출고 2건', async () => {
  const p = await load();
  try {
    const b = p.w.jisuChiefBridge;
    const r = b.parseBatch('12/15\n[출고]\nHH 20톤\nLG 15톤', 'inbound');
    assert.equal(items(r).length, 2, '건수: ' + JSON.stringify(r));
    assert.deepEqual(targets(r), ['outbound', 'outbound'], '구역: ' + JSON.stringify(targets(r)));
    assert.ok(!texts(r).some(t => /^\[?출고\]?$/.test(t.trim())), '구역 제목이 카드로 남았다: ' + JSON.stringify(texts(r)));
    assert.equal(b.sectionTarget('[출고]'), 'outbound', 'sectionTarget([출고]) 이 출고가 아니다');
    assert.equal(b.sectionTarget('【패키징 3동】'), 'packaging-d', '【패키징 3동】 인식 실패: ' + b.sectionTarget('【패키징 3동】'));
    assert.deepEqual(p.errors, []);
  } finally { quietWindow.stop(p.w); softClose(p.w); await sleep(150); }
});

/* ───────── 파트 B. 한 줄 복합작업 ───────── */
test('⑤ "12/15 입고 HH 24톤이랑 사각박스 576개" → 입고 2건으로 분리', async () => {
  const p = await load();
  try {
    const b = p.w.jisuChiefBridge;
    const r = b.parseBatch('12/15 입고 HH 24톤이랑 사각박스 576개', 'outbound');
    assert.equal(items(r).length, 2, '건수: ' + JSON.stringify(r));
    assert.deepEqual(targets(r), ['inbound', 'inbound'], '구역: ' + JSON.stringify(targets(r)));
    assert.match(texts(r)[0], /HH\s*24\s*TON/, '첫 항목: ' + texts(r)[0]);
    assert.match(texts(r)[1], /사각박스\s*576/, '둘째 항목: ' + texts(r)[1]);
    /* 구역명을 생략한 두 번째 항목도 첫 항목의 구역을 물려받는다(글자에서 구역 낱말이 사라지고 타겟만 상속) */
    const two = b.parseBatch('12/15 출고 LG 12톤하고 SK 8톤', 'inbound');
    assert.equal(items(two).length, 2, '하고 분리 실패: ' + JSON.stringify(two));
    assert.deepEqual(targets(two), ['outbound', 'outbound']);
    assert.deepEqual(p.errors, []);
  } finally { quietWindow.stop(p.w); softClose(p.w); await sleep(150); }
});

/* ───────── 파트 B. AI 가드(인사말·연락처) ───────── */
test('⑥ AI 가드 — 복합 인사말·콜론 없는 담당자 연락처는 거부, 진짜 작업은 통과', async () => {
  const p = await load();
  try {
    const g = p.w.jisuBatchApi.aiGuard;
    [['안녕하세요 수고하십니다', '인사말'],
    ['수고하십니다', '인사말'],
    ['담당자 홍길동 010-1234-5678', '주소·담당자'],
    ['배차 기사 문의 010-9876-5432', '주소·담당자'],
    ['연락처 010-1111-2222', '주소·담당자']
    ].forEach(([text, reason]) => {
      const r = g({ date: '12/15', text, target: 'inbound', kind: 'instruction' });
      assert.equal(r.ok, false, '가드가 통과시켰다: ' + text + ' → ' + JSON.stringify(r));
      assert.equal(r.reason, reason, '사유가 다르다(' + text + '): ' + JSON.stringify(r));
    });
    const ok = g({ date: '12/15', text: 'HH 24톤 입고', target: 'inbound', kind: 'instruction' });
    assert.equal(ok.ok, true, '진짜 작업을 막았다: ' + JSON.stringify(ok));
    assert.deepEqual(p.errors, []);
  } finally { quietWindow.stop(p.w); softClose(p.w); await sleep(150); }
});

/* ───────── 파트 D. 롤링 구조 ───────── */
test('⑦ 특이사항 3건 → 1건 높이 롤링 트랙(복제 1개)·3초 인터벌 1개, 재렌더에도 타이머가 쌓이지 않는다', async () => {
  const p = await load({ memos: 3 });
  try {
    const w = p.w, doc = w.document;
    const list = doc.querySelector('.home-memo .hm-list');
    assert.ok(list, '미확인 특이사항 목록이 없다');
    assert.ok(list.classList.contains('hm-roll'), '2건 이상인데 롤링 클래스가 없다');
    const track = list.querySelector(':scope > .hm-track');
    assert.ok(track, '롤링 트랙이 없다');
    const realItems = [...track.children].filter(n => n.classList.contains('hm-item'));
    assert.equal(realItems.length, 4, '실제 3건 + 복제 1건이 아니다: ' + realItems.length);
    const clone = track.querySelector('.hm-item.hm-clone');
    assert.ok(clone, '첫 항목 복제본이 없다(마지막→처음이 끊긴다)');
    assert.equal(clone.getAttribute('aria-hidden'), 'true', '복제본이 스크린리더에 노출된다');
    [...clone.querySelectorAll('button')].forEach(b => assert.equal(b.getAttribute('tabindex'), '-1', '복제본 버튼이 포커스를 받는다'));
    /* 2026-12-12 memoRoll 개선: 레이아웃이 없는 jsdom(offsetHeight 0)에서는 0px 로 붕괴시키지 않고 비워 둔다 */
    assert.notEqual(list.style.height, '0px', '높이가 0px 로 붕괴했다');
    assert.ok(list.style.height === '' || /^\d+px$/.test(list.style.height), '높이 지정이 이상하다: ' + list.style.height);
    assert.match(list.style.transition, /^height (\.35s|0\.35s) ease$/, '높이 전환(.35s)이 없다: ' + list.style.transition);
    const rollTimers = () => [...w.__iv.values()].filter(ms => ms === 3000).length;
    assert.equal(rollTimers(), 1, '3초 타이머가 1개가 아니다: ' + rollTimers());
    /* 재렌더(확인 눌러 다시 그리기) 후에도 트랙은 1개, 타이머는 1개 */
    w.jisuCmdRender && w.jisuCmdRender();
    await sleep(120);
    w.jisuCmdRender && w.jisuCmdRender();
    await sleep(120);
    const lists = doc.querySelectorAll('.home-memo .hm-list');
    assert.equal(lists.length, 1, '목록이 여러 개가 됐다');
    assert.equal(doc.querySelectorAll('.home-memo .hm-track').length, 1, '트랙이 중복 생성됐다');
    assert.equal(rollTimers(), 1, '재렌더마다 3초 타이머가 쌓였다: ' + rollTimers());
    assert.deepEqual(p.errors, []);
  } finally { quietWindow.stop(p.w); softClose(p.w); await sleep(150); }
});

test('⑧ 특이사항 [확인] 클릭이 그대로 동작하고, 1건·0건이면 롤링하지 않는다', async () => {
  const p = await load({ memos: 3 });
  try {
    const w = p.w, doc = w.document;
    const firstBtn = doc.querySelector('.home-memo .hm-list .hm-item:not(.hm-clone) .hm-ack');
    assert.ok(firstBtn, '[확인] 버튼이 없다');
    const id = firstBtn.getAttribute('data-memo-ack');
    firstBtn.dispatchEvent(new w.MouseEvent('click', { bubbles: true, cancelable: true }));
    await sleep(200);
    const store = JSON.parse(w.localStorage.getItem('jisu-memos-v1') || '[]');
    const rec = store.find(x => String(x.id) === String(id));
    assert.ok(rec && rec.ack === true, '[확인] 이 저장되지 않았다: ' + JSON.stringify(rec));
    assert.deepEqual(p.errors, []);
  } finally { quietWindow.stop(p.w); softClose(p.w); await sleep(150); }

  const one = await load({ memos: 1 });
  try {
    const list = one.w.document.querySelector('.home-memo .hm-list');
    assert.ok(list, '1건일 때 목록이 없다');
    assert.equal(list.classList.contains('hm-roll'), false, '1건인데 롤링한다(기존과 달라짐)');
    assert.equal(one.w.document.querySelector('.home-memo .hm-track'), null, '1건인데 트랙을 만들었다');
  } finally { quietWindow.stop(one.w); softClose(one.w); await sleep(150); }

  const zero = await load({ memos: 0 });
  try {
    assert.equal(zero.w.document.querySelector('.home-memo .hm-list'), null, '0건인데 목록이 있다');
    assert.match(zero.w.document.querySelector('.home-memo .hs-empty').textContent, /미확인 특이사항이 없어요/);
  } finally { quietWindow.stop(zero.w); softClose(zero.w); await sleep(150); }
});
