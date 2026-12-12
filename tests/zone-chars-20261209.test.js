// 실행: node --test tests/zone-chars-20261209.test.js
//        (개별 실행: node tests/zone-chars-20261209.test.js JISU/index.html)
// 2026-12-09 수뽕 님 지시 — 세 번의 지시를 모두 반영한 최종본
//   [#42409] "생산도 통합으로해서 하나더 만들어야되"
//     → 사이드바 HOME 의 `⚠ 환경 청소 알림` 카드를 빼고, 그 자리에 '구역별 알림 · 상태' 7줄
//       (출고·입고·생산·포장 2동·포장 3동·피치·환경)을 둔다.
//       · 각 줄을 누르면 그 구역 목록으로 옮겨 간다 — 생산은 A~H 8개 라인 '통합' 목록.
//       · 경고 문구는 아직 규칙이 없어 getZoneAlertInfo() 훅이 { level:'idle', badge:'대기' } 를 돌려준다.
//   [#42441] "이걸로 바꿔줘 생산은 통합으로 별 모양으로 해서" (도형 캐릭터 시안)
//     → 3D PNG/WebP 는 취소. work/zone-chars-preview.html 의 도형 SVG 6종 + 생산(통합) 별 1종을
//       인라인 SVG 로 그린다(외부 이미지 파일 없음 · 그라데이션 id 는 랜더링마다 고유).
//   · homeEnv() 자체·jisuEnvAck·비서실장 propose_env_ack 은 그대로다(HOME 출력에서만 뺀다).
//   [2026-12-11 변경] 입고=왕관 구름 PNG(assets/inbound-character.png) · 포장3=헤드셋 제거 후 뿔테 안경 · 출고=흰 알약 눈(입 없음)
//   [2026-12-09 색상 변경] 생산 별 색을 코랄레드(#fb7185→#e11d48) → 아이스 화이트(#ffffff→#cbd5e1) 로,
//     눈은 #0f172a — 어두운 사이드바에서 별이 또렷하고 경고 색(빨강·주황)과 겹치지 않는다 (수뽕 님 1안 선택).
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
const ROOT = path.join(__dirname, '..', 'JISU');
const html = fs.readFileSync(FILE, 'utf8');
const sw = fs.readFileSync(path.join(ROOT, 'sw.js'), 'utf8');
const KEY = 'jisu-commands-v1';
const BUILD = (html.match(/<meta name="jisu-build" content="(\d{12})">/) || [])[1];
const sleep = ms => new Promise(r => setTimeout(r, ms));
const today = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Seoul', year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date());

/* 7구역 — 순서까지 고정한다 (출고 · 입고 · 생산 · 포장2 · 포장3 · 피치 · 환경) */
const ZONES = [
  { key: 'outbound', name: '출고 (OUTBOUND)', shape: 'ob', c1: '#38bdf8', eye: '#0f172a', eyeType: 'capsule' },
  { key: 'inbound', name: '입고 (INBOUND)', shape: 'ib', c1: '#34d399', eye: '#064e3b', eyeType: null },
  { key: 'production', name: '생산 (PRODUCTION)', shape: 'pr', c1: '#ffffff', eye: '#0f172a', eyeType: 'wink' },
  { key: 'packaging', name: '포장 2동 (PACKAGING · 2)', shape: 'p2', c1: '#fb923c', eye: '#431407', eyeType: 'happy' },
  { key: 'packaging-d', name: '포장 3동 (PACKAGING · 3)', shape: 'p3', c1: '#f472b6', eye: '#500724', eyeType: 'sparkle' },
  { key: 'pitch', name: '피치 (PITCH)', shape: 'pt', c1: '#a78bfa', eye: '#2e1065', eyeType: 'cool' },
  { key: 'environment', name: '환경 (ENVIRONMENT)', shape: 'ev', c1: '#fde047', eye: '#422006', eyeType: 'round_blush' }
];

const opened = [];
function softClose(w) {
  try { w.__jisuClosed = true; } catch (_) { }
  try { (w.__jisuTimers || new Set()).forEach(id => { try { w.clearTimeout(id); w.clearInterval(id); } catch (_) { } }); } catch (_) { }
  try { (w.__jisuTimers || new Set()).clear(); } catch (_) { }
}
if (typeof test.after === 'function') test.after(async () => {
  opened.forEach(softClose); await sleep(150);
  opened.forEach(w => quietWindow.stop(w)); await sleep(100);
  quietWindow.closeAll(); await sleep(150);
});

const NOW = today.slice(5, 7) + '. ' + today.slice(8, 10) + '. 09:00';
/* 완료 시각은 18:00 이후로 두다 — 18시·08시 마감(rollover)이 완료 카드를 closed 로 숨기지 않아야
   어떤 시각에 돌려도 테스트가 같은 결과가 된다(18시가 지난 뒤 돌리면 09:00 완료분은 마감됐다). */
const DONE_AT = today.slice(5, 7) + '. ' + today.slice(8, 10) + '. 19:00';
function seedItems() {
  return [
    { id: 'pa', target: 'production-a', kind: 'instruction', text: '생산A 성형 20 TON', at: NOW, day: today },
    { id: 'pc', target: 'production-c', kind: 'instruction', text: '생산C 소성 12 TON', at: NOW, day: today, completed: true, completedAt: DONE_AT },
    { id: 'ob', target: 'outbound', kind: 'instruction', text: '출고 RAS-2 10 TON', at: NOW, day: today },
    { id: 'ib', target: 'inbound', kind: 'instruction', text: '입고 SH 8 TON', at: NOW, day: today }
  ];
}
/* 환경 청소 알림이 '원래는 떠야 하는' 상태 — 1,2호기를 10일 전에 청소한 기록만 둔다.
   HOME 이 homeEnv() 를 그리지 않으면 이 카드는 사라져야 하고, 확인(jisuEnvAck)은 그대로 살아 있어야 한다. */
function seedEnv() {
  return {
    'jisu-env-log-v1': JSON.stringify([{ unit: '1,2', day: '2026-11-01' }]),
    'jisu-env-v1': JSON.stringify({ ack: {} })
  };
}

async function load(opt) {
  opt = opt || {};
  const errors = [];
  const vc = new VirtualConsole();
  const envOnly = m => /Not implemented: (HTMLCanvasElement\.prototype\.getContext|window\.scrollTo)/.test(m);
  vc.on('jsdomError', e => { const m = String(e.message || e); if (!envOnly(m)) errors.push('jsdom: ' + m.slice(0, 200)); });
  vc.on('error', (...a) => { const m = a.map(String).join(' '); if (!envOnly(m)) errors.push('error: ' + m.slice(0, 200)); });
  const fake = makeFakeFirebase();
  const seed = Object.assign({ [KEY]: JSON.stringify(opt.items || seedItems()), 'jisu-memos-v1': '[]' }, seedEnv(), opt.seed || {});
  const dom = new JSDOM(html, {
    url: 'https://jisu.test/POSCO-M/JISU/index.html',
    runScripts: 'dangerously', pretendToBeVisual: true, virtualConsole: vc,
    beforeParse(w) {
      quietWindow.install(w);
      w.firebase = fake.firebase;
      w.indexedDB = fidb.indexedDB;
      ['IDBKeyRange', 'IDBObjectStore', 'IDBIndex', 'IDBCursor', 'IDBCursorWithValue', 'IDBDatabase', 'IDBTransaction', 'IDBRequest', 'IDBOpenDBRequest', 'IDBFactory', 'IDBVersionChangeEvent'].forEach(n => { if (fidb[n]) w[n] = fidb[n]; });
      w.alert = () => { };
      w.__confirmCalls = []; w.confirm = m => { w.__confirmCalls.push(String(m)); return true; };
      w.matchMedia = w.matchMedia || (() => ({ matches: false, addListener() { }, removeListener() { }, addEventListener() { }, removeEventListener() { } }));
      w.ResizeObserver = w.ResizeObserver || class { observe() { } unobserve() { } disconnect() { } };
      w.IntersectionObserver = w.IntersectionObserver || class { observe() { } unobserve() { } disconnect() { } };
      w.scrollTo = () => { };
      w.URL.createObjectURL = () => 'blob:fake-url';
      w.URL.revokeObjectURL = () => { };
      w.fetch = () => Promise.resolve({ ok: true, status: 200, json: () => Promise.resolve({}), text: () => Promise.resolve('') });
      w.XMLHttpRequest = class { open() { } send() { } setRequestHeader() { } addEventListener() { } };
      w.JISU_SCHEDULE_APPLY_TIME = { hour: 23, minute: 59 };
      w.__jisuClosed = false; w.__jisuTimers = new Set();
      const _st = w.setTimeout.bind(w), _si = w.setInterval.bind(w);
      w.setTimeout = (fn, ms, ...a) => { const id = _st(() => { w.__jisuTimers.delete(id); if (!w.__jisuClosed) fn(...a); }, ms); w.__jisuTimers.add(id); return id; };
      w.setInterval = (fn, ms, ...a) => { const id = _si(() => { if (!w.__jisuClosed) fn(...a); }, ms); w.__jisuTimers.add(id); return id; };
      if (w.requestAnimationFrame) { const _raf = w.requestAnimationFrame.bind(w); w.requestAnimationFrame = fn => { const id = _raf(t => { w.__jisuTimers.delete(id); if (!w.__jisuClosed) fn(t); }); w.__jisuTimers.add(id); return id; }; }
      Object.entries(seed).forEach(([k, v]) => w.localStorage.setItem(k, v));
    }
  });
  opened.push(dom.window);
  await sleep(opt.wait || 1700);
  return { w: dom.window, dom, errors };
}

const rows = w => [...w.document.querySelectorAll('#cmdList .hz-row')];
const rowOf = (w, k) => w.document.querySelector('#cmdList .hz-row[data-zone-goto="' + k + '"]');
const click = (w, el) => el.dispatchEvent(new w.MouseEvent('click', { bubbles: true, cancelable: true }));
/* 2026-12-12 수뽕 님 지시 — '구역별 알림 · 상태' 줄은 모니터링 전용(누를 수 없음). 이동은 드롭다운·지도 핀으로. */
const gotoZone = (w, k) => { const s = w.document.getElementById('cmdTarget'); s.value = k; s.dispatchEvent(new w.Event('change', { bubbles: true })); };
const gotoProduction = w => w.jisuOpenZoneFromSidebar('production');
const txt = el => (el ? el.textContent.replace(/\s+/g, ' ').trim() : '');

/* ───────── 1. 인라인 SVG — 외부 이미지 파일 없이 7종 ───────── */
test('① 캐릭터는 인라인 SVG 7종(외부 zone-*.webp 없음) · 생산은 별 모양 아이스 화이트 · 빌드 표기 일치', () => {
  assert.ok(BUILD, 'jisu-build 를 찾지 못했다');
  /* 3D PNG/WebP 방식은 취소됐다 — assets 에 구역 캐릭터 파일이 남아 있으면 안 된다 */
  const leftover = fs.readdirSync(path.join(ROOT, 'assets')).filter(f => /^zone-.*\.(webp|png)$/i.test(f));
  assert.deepEqual(leftover, [], 'zone-*.webp/png 가 남아 있다: ' + leftover.join(', '));
  assert.doesNotMatch(html, /assets\/zone-[a-z-]+\.webp/, 'HTML 이 아직 외부 zone-*.webp 를 가리킨다');
  /* 미리보기(work/zone-chars-preview.html)의 6종 path/좌표가 그대로 들어와 있다 */
  assert.ok(html.indexOf('M17.4 5.5c1.2-2.1 4-2.1 5.2 0l12.2 21.8') >= 0, '출고(세모) 도형이 없다');
  /* 2026-12-11 수뽕 님 지시 — 입고는 민트 둥근네모 대신 직접 딴 왕관 구름 PNG(assets/inbound-character.png) */
  assert.match(html, /ZONE_CHAR\.ib=\{[^}]*img:'\.\/assets\/inbound-character\.png/, '입고 캐릭터가 왕관 구름 PNG 를 쓰지 않는다');
  assert.ok(fs.existsSync(path.join(ROOT, 'assets', 'inbound-character.png')), 'assets/inbound-character.png 가 없다');
  assert.equal(html.indexOf('<rect x="4" y="4" width="32" height="32" rx="10"'), -1, '입고 옛 초록 네모 도형이 남아 있다');
  assert.ok(html.indexOf('M12 31h16.5a7.5 7.5 0 0 0 1.2-14.9') >= 0, '포장2(구름) 도형이 없다');
  assert.ok(html.indexOf('<rect x="5" y="5" width="30" height="30" rx="11"') >= 0, '포장3(둥근네모) 도형이 없다');
  assert.ok(html.indexOf('M18.2 3.8a3.6 3.6 0 0 1 3.6 0l11.2 6.5') >= 0, '피치(육각형) 도형이 없다');
  assert.ok(html.indexOf('<circle cx="20" cy="20" r="16"') >= 0, '환경(동글) 도형이 없다');
  /* 생산(통합) — 5각 별 · 아이스 화이트 */
  assert.match(html, /shape:'pr'/, '생산 행이 별(pr) 도형을 쓰지 않는다');
  assert.match(html, /ZONE_CHAR\.pr=\{[^}]*c1:'#ffffff'[^}]*c2:'#cbd5e1'/, '생산 별 색이 아이스 화이트(#ffffff→#cbd5e1)가 아니다');
  assert.match(html, /ZONE_CHAR\.pr=\{[^}]*eye:'#0f172a'/, '생산 별 눈 색이 #0f172a 가 아니다 — 흰 별 위에서 눈이 보여야 한다');
  assert.doesNotMatch(html, /ZONE_CHAR\.pr=\{[^}]*#fb7185/, '생산 별에 옛 코랄레드(#fb7185)가 남아 있다');
  assert.match(html, /ZONE_CHAR\.pr=\{[^}]*round:true/, '생산 별이 둥근 모서리(round)가 아니다');
  const star = (html.match(/ZONE_CHAR\.pr=\{[\s\S]*?eyeType:'wink' \};/) || [''])[0];
  const nums = (star.match(/--|-?\d+\.?\d*/g) || []).length;
  assert.ok(nums > 8, '생산 별 path 좌표가 없다');
  /* 빌드 표기 */
  assert.match(html, new RegExp('<meta name="jisu-build" content="' + BUILD + '">'), 'jisu-build 가 이번 빌드가 아니다');
  assert.match(sw, new RegExp('jisu-sw ' + BUILD), 'sw.js 머리말이 이번 빌드가 아니다');
});

/* ───────── 2. 소스 구조 — homeEnv 는 남기고 HOME 출력에서만 뺀다 ───────── */
test('② homeSummary = homeZones + homeMemos + homeWork (homeEnv 제외, 오늘 전체 현황은 미확인 특이사항 밑) · homeEnv·jisuEnvAck 는 그대로', () => {
  assert.match(html, /function homeSummary\(\)\{ return homeZones\(\)\+homeMemos\(\)\+homeWork\(\); \}/, 'homeSummary 구성이 사양과 다르다');
  assert.doesNotMatch(html, /function homeSummary\(\)\{ return homeWork\(\)\+homeEnv\(\)/, 'homeSummary 가 아직 homeEnv 를 부른다');
  assert.match(html, /function homeEnv\(\)/, 'homeEnv() 함수가 사라졌다 — 다른 곳에서 쓰므로 남겨야 한다');
  assert.match(html, /window\.jisuEnvAck=ackAlert;/, '환경 청소 알림 [확인](jisuEnvAck) 연결이 사라졌다');
  assert.match(html, /function getZoneAlertInfo\(zoneKey,snap\)/, 'getZoneAlertInfo(zoneKey,snap) 가 없다');
  assert.match(html, /function buildZoneAlertSnapshot\(\)/, 'buildZoneAlertSnapshot() 이 없다 — 실시간 구역별 알림 계산');
  assert.match(html, /function normZoneRowKey\(target\)/, 'normZoneRowKey() 가 없다 — 하위품목·생산 A~H 를 7구역으로 집계');
  assert.match(html, /level:'idle', mood:'calm', badge:'대기', text:'등록된 작업 없음 · 대기 중'/, 'getZoneAlertInfo 빈 상태 기본값이 다르다');
  /* 그라데이션 id — 기본은 고정 id(gz-<shape>) + 문자열 캐시, uid 를 넘기면 gz-<shape>-<uid> */
  assert.match(html, /function zoneCharSvg\(shape,uid,mood\)/, 'zoneCharSvg(shape,uid,mood) 가 없다');
  assert.match(html, /const ZONE_CHAR_SVG_CACHE=Object\.create\(null\);/, 'ZONE_CHAR_SVG_CACHE 가 없다');
  assert.match(html, /const gid=\(uid==null\|\|uid===''\)\?\(\'gz-\'\+key\+\'-\'\+m\):\(\'gz-\'\+key\+\'-\'\+uid\);/, '그라데이션 id 규칙(gz-<shape>-<mood> / gz-<shape>-<uid>)이 다르다');
  /* 성능 최적화 — JSON 1회 파싱 캐시 · 같은 HTML 재쓰기 생략 · 레이아웃 격리 */
  assert.match(html, /const readJsonCached=\(k,def\)=>\{/, 'readJsonCached 가 없다');
  assert.match(html, /const setHtmlIfChanged=\(el,htmlStr\)=>\{/, 'setHtmlIfChanged 가 없다');
  assert.match(html, /\.home-zones\{[^}]*contain:layout style;/, 'home-zones 에 contain:layout style 이 없다');
  assert.match(html, /\.hz-row\{[^}]*contain:layout style;/, 'hz-row 에 contain:layout style 이 없다');
});

/* ───────── 3. HOME 렌더 — 7줄·순서·배지·실시간 문구, 환경 청소 알림 없음 ───────── */
/* base 시드(출고 1건·입고 1건·생산 A 1건+ C 완료 1건, 11-01 청소 기록)의 실시간 계산값 */
/* base 시드(출고 1·입고 1·생산 A 1 + C 완료, 11-01 청소 기록)의 mood — getZoneAlertInfo 반환값 */
const BASE_MOOD = { outbound: 'late', inbound: 'late', production: 'late', packaging: 'calm', 'packaging-d': 'calm', pitch: 'calm', environment: 'detect' };
const BASE_EXPECT = {
  outbound: ['late', '미완료 1', '오늘 작업 1건 중 0건 완료 · 시작 대기 1건'],
  inbound: ['late', '미완료 1', '오늘 작업 1건 중 0건 완료 · 시작 대기 1건'],
  production: ['late', '미완료 1', '오늘 작업 2건 중 1건 완료 · 시작 대기 1건'],
  packaging: ['idle', '대기', '등록된 작업 없음 · 대기 중'],
  'packaging-d': ['idle', '대기', '등록된 작업 없음 · 대기 중'],
  pitch: ['idle', '대기', '등록된 작업 없음 · 대기 중'],
  environment: ['danger', '청소지연 1', null]
};
test('③ HOME 사이드바: 구역별 알림 · 상태 7줄이 순서대로, 위험/경고 1/7 배지 · 각 줄 실시간 상태 문구, ⚠ 환경 청소 알림은 없다', async () => {
  const p = await load();
  const w = p.w;
  try {
    assert.deepEqual(p.errors, [], p.errors.join(' | '));
    const card = w.document.querySelector('#cmdList .home-zones');
    assert.ok(card, 'HOME 에 구역별 알림 · 상태 카드가 없다');
    assert.match(txt(card.querySelector('.hs-h')), /^구역별 알림 · 상태 1\/7$/, '카드 제목/배지(위험·경고 수)가 다르다: ' + txt(card.querySelector('.hs-h')));
    const list = rows(w);
    assert.equal(list.length, 7, '구역 행이 7개가 아니다: ' + list.length);
    assert.deepEqual(list.map(r => r.getAttribute('data-zone-goto')), ZONES.map(z => z.key), '구역 순서가 다르다');
    const gids = [], moods = [];
    list.forEach((r, i) => {
      const z = ZONES[i];
      const mood = w.jisuGetZoneAlertInfo(z.key).mood;
      moods.push(mood);
      /* 2026-12-12 수뽕 님 지시 — 줄은 모니터링 전용이라 button 이 아닌 div 로 그리고 포인터 반응이 없다 */
      assert.equal(r.tagName, 'DIV', z.key + ' 행이 div 가 아니다(버튼이면 눌린다)');
      assert.equal(w.getComputedStyle(r).pointerEvents, 'none', z.key + ' 행에 pointer-events:none 이 없다');
      const svg = r.querySelector('.hz-char svg');
      assert.ok(svg, z.key + ' 행에 인라인 SVG 캐릭터가 없다');
      /* 2026-12-09 액세서리: 좌표계를 -3 -3 46 46 으로 넓혀 헤드셋 밴드·이어컵이 44px 밖으로 잘리지 않게 했다 */
      assert.equal(svg.getAttribute('viewBox'), '-3 -3 46 46', z.key + ' SVG 좌표계가 다르다');
      assert.equal(svg.getAttribute('aria-hidden'), 'true', z.key + ' 캐릭터는 장식이라 aria-hidden 이어야 한다');
      assert.equal(r.querySelector('img'), null, z.key + ' 행에 아직 <img> 가 있다');
      /* 몸통 도형의 채움은 그라데이션 — 기본 호출 id 는 gz-<shape>-<mood> 이고 7개가 서로 다르다 */
      const gid = (svg.innerHTML.match(/linearGradient id="([^"]+)"/) || [])[1];
      assert.ok(gid, z.key + ' 그라데이션이 없다');
      assert.equal(gid, 'gz-' + z.shape + '-' + mood, z.key + ' 그라데이션 id 가 gz-' + z.shape + '-' + mood + ' 가 아니다: ' + gid);
      if (z.key === 'inbound') {
        /* 2026-12-11 — 입고는 왕관 구름 PNG 몸통: 그라데이션 채움 대신 <image> */
        const img = svg.querySelector('g.zc-core image.zc-img');
        assert.ok(img, '입고 행에 이미지 몸통(image.zc-img)이 없다');
        assert.match(img.getAttribute('href'), /^\.\/assets\/inbound-character\.png/, '입고 이미지 경로가 다르다: ' + img.getAttribute('href'));
        assert.equal(svg.innerHTML.indexOf('fill="url(#' + gid + ')"'), -1, '입고 캐릭터에 옛 그라데이션 몸통이 남아 있다');
      } else {
        assert.ok(svg.innerHTML.indexOf('fill="url(#' + gid + ')"') >= 0, z.key + ' 몸통이 그라데이션을 채우지 않는다');
        assert.ok(svg.innerHTML.indexOf('stop-color="' + z.c1 + '"') >= 0, z.key + ' 시작 색이 시안과 다르다');
      }
      gids.push(gid);
      assert.equal(txt(r.querySelector('.hz-name')), z.name, z.key + ' 구역명이 다르다: ' + txt(r.querySelector('.hz-name')));
      const ex = BASE_EXPECT[z.key];
      assert.ok(r.classList.contains('is-' + ex[0]), z.key + ' 행 level 클래스가 is-' + ex[0] + ' 가 아니다: ' + r.className);
      assert.equal(txt(r.querySelector('.hz-badge')), ex[1], z.key + ' 상태 배지가 다르다');
      if (ex[2] == null) assert.match(txt(r.querySelector('.hz-text')), /^5일\+ 미청소 1곳 \(최대 \d+일\)$/, z.key + ' 문구가 다르다: ' + txt(r.querySelector('.hz-text')));
      else assert.equal(txt(r.querySelector('.hz-text')), ex[2], z.key + ' 문구가 다르다');
      /* 2026-12-12 — 누를 수 없는 줄이라 '누르면 … 이동' 안내(title)를 두지 않는다 */
      assert.equal(r.getAttribute('title'), null, z.key + ' 행에 누르기 안내(title)가 남아 있다');
      /* 표정 — 2026-12-09 1935 패치 mood(calm|ok|late|angry|detect) 가 svg 클래스로 들어간다.
         calm(대기)일 때만 2안 '밝고 귀여운 표정 믹스' 눈(zc-eyes[data-eye]) 이 나온다. */
      assert.equal(svg.getAttribute('class'), 'zc-svg' + (z.key === 'inbound' ? ' zc-has-img' : '') + ' mood-' + mood, z.key + ' 캐릭터 mood 클래스가 다르다: ' + svg.getAttribute('class'));
      const eyeG = svg.querySelector('g.zc-eyes');
      if (z.key === 'inbound') {
        /* 입고 — calm 은 원본 PNG 그대로(눈 그룹·패치 없음), 알림 상태는 그림 눈 자리에 민트 패치 3겹 + 표정 */
        assert.equal(eyeG, null, '입고 상태(' + mood + ')에 2안 눈 그룹이 덧그려졌다');
        if (mood === 'calm') {
          assert.equal(svg.querySelectorAll('.zc-patch').length, 0, '입고 calm 에 민트 패치가 얹혔다(원본 그대로여야 한다)');
          assert.equal(svg.querySelectorAll('.zc-core .zc-eye').length, 0, '입고 calm 에 눈이 덧그려졌다');
        } else {
          assert.equal(svg.querySelectorAll('.zc-core .zc-patch').length, 3, '입고 ' + mood + ' 민트 패치(3겹)가 없다');
          assert.equal(svg.querySelectorAll('.zc-core .zc-eye').length, 2, '입고 ' + mood + ' 표정 눈이 두 개가 아니다');
        }
      } else if (mood === 'calm') {
        assert.ok(eyeG, z.key + ' calm 인데 2안 눈 그룹(g.zc-eyes)이 없다');
        assert.equal(eyeG.getAttribute('data-eye'), z.eyeType, z.key + ' calm 눈 표정이 ' + z.eyeType + ' 가 아니다: ' + eyeG.getAttribute('data-eye'));
        assert.ok(svg.querySelector('g.zc-core').contains(eyeG), z.key + ' 눈이 몸통 그룹(zc-core) 밖에 있다');
      } else {
        assert.equal(eyeG, null, z.key + ' 감정 표정(' + mood + ')인데 2안 눈 그룹이 남아 있다');
        /* 2026-12-11 — 상태별 표정은 눈 모양 자체가 달라진다(눈 2개는 모든 상태공통) */
        assert.equal(svg.querySelectorAll('g.zc-core .zc-eye').length, 2, z.key + ' ' + mood + ' 표정 눈이 두 개가 아니다');
        if (z.key === 'outbound') {
          [...svg.querySelectorAll('g.zc-core .zc-eye')].forEach(e => {
            assert.equal(e.getAttribute('fill'), '#ffffff', z.key + ' ' + mood + ' 눈이 흰색이 아니다');
          });
        }
      }
      /* 몸통·눈은 matrix(1.15 …) 그룹 안 — 46칸 좌표계에서도 44px 크기가 예전과 같다 */
      assert.equal(svg.querySelector('g.zc-core').getAttribute('transform'), 'matrix(1.15 0 0 1.15 -3 -3)', z.key + ' 몸통 그룹 변환이 다르다');
    });
    assert.deepEqual(gids, ZONES.map((z, i) => 'gz-' + z.shape + '-' + moods[i]), '한 화면 안 7개 그라데이션 id 가 gz-<shape>-<mood> 가 아니거나 겹친다: ' + gids.join(', '));
    assert.deepEqual(moods, Object.values(BASE_MOOD), '시드 데이터의 mood 계산이 다르다: ' + moods.join(','));
    /* 환경 청소 알림 카드·[확인] 버튼은 HOME 에서 사라진다 (10일 지난 호기 기록을 심었는데도) */
    assert.equal(w.document.querySelector('#cmdList .home-env'), null, 'HOME 에 ⚠ 환경 청소 알림 카드가 남아 있다');
    assert.equal(txt(w.document.getElementById('cmdList')).indexOf('환경 청소 알림'), -1, 'HOME 글자에 환경 청소 알림이 남아 있다');
    assert.equal(w.document.querySelector('#cmdList .he-ack'), null, 'HOME 에 환경 [확인] 버튼이 남아 있다');
    /* 환경 기록·확인 API 는 그대로 살아 있다 */
    assert.equal(typeof w.jisuEnvAck, 'function', 'jisuEnvAck 가 사라졌다');
    assert.equal(w.localStorage.getItem('jisu-env-log-v1'), JSON.stringify([{ unit: '1,2', day: '2026-11-01' }]), '환경 청소 기록이 바뀌었다');
    /* 오늘 전체 현황·미확인 특이사항은 그대로 */
    assert.match(txt(w.document.getElementById('cmdList')), /오늘 전체 현황/, '오늘 전체 현황 카드가 사라졌다');
    assert.match(txt(w.document.getElementById('cmdList')), /미확인 특이사항/, '미확인 특이사항 카드가 사라졌다');
  } finally { softClose(w); }
});

/* ───────── 4. getZoneAlertInfo — 빈 상태 기본값 + 시드 데이터 실시간 계산 ───────── */
test('④ getZoneAlertInfo — 작업 없는 구역은 idle(등록된 작업 없음 · 대기 중), 시드 데이터는 late/danger 로 실시간 계산', async () => {
  const p = await load();
  const w = p.w;
  try {
    assert.equal(typeof w.jisuGetZoneAlertInfo, 'function', 'window.jisuGetZoneAlertInfo 노출이 없다');
    /* 작업·특이사항이 없는 구역 — 빈 상태 기본값 */
    ['packaging', 'packaging-d', 'pitch'].forEach(k => {
      const info = w.jisuGetZoneAlertInfo(k);
      assert.equal(info.level, 'idle', k + ' level');
      assert.equal(info.badge, '대기', k + ' badge');
      assert.equal(info.text, '등록된 작업 없음 · 대기 중', k + ' text');
      assert.equal(info.zone, k, k + ' zone');
    });
    /* 미완료 작업이 남은 구역 — late(시작 대기) */
    [['outbound', 1, 0], ['inbound', 1, 0], ['production', 2, 1]].forEach(([k, total, done]) => {
      const info = w.jisuGetZoneAlertInfo(k);
      assert.equal(info.level, 'late', k + ' level');
      assert.equal(info.badge, '미완료 1', k + ' badge');
      assert.equal(info.text, '오늘 작업 ' + total + '건 중 ' + done + '건 완료 · 시작 대기 1건', k + ' text');
    });
    /* 3일+ 미청소 환경 — danger */
    const env = w.jisuGetZoneAlertInfo('environment');
    assert.equal(env.level, 'danger', 'environment level');
    assert.match(env.badge, /^청소지연 1$/, 'environment badge');
    assert.match(env.text, /^5일\+ 미청소 1곳 \(최대 \d+일\)$/, 'environment text');
    assert.equal(Array.from(w.jisuZoneRows).map(r => r.key).join(','), ZONES.map(z => z.key).join(','), 'window.jisuZoneRows 순서가 다르다');
  } finally { softClose(w); }
});

/* ───────── 5. 줄은 모니터링 전용 — 눌러도 이동하지 않는다 (2026-12-12 수뽕 님 지시) ───────── */
test('⑤ 출고 행을 눌러도 아무 일도 없다(모니터링 전용) · 이동은 드롭다운으로 (cmdTarget=outbound, 라벨 · 출고)', async () => {
  const p = await load();
  const w = p.w;
  try {
    assert.deepEqual(p.errors, [], p.errors.join(' | '));
    /* 줄은 div 이고 pointer-events:none — 눌러도 구역 이동이 일어나지 않는다 */
    assert.equal(rowOf(w, 'outbound').tagName, 'DIV', '구역 줄이 div 가 아니다(버튼이면 눌린다)');
    assert.equal(w.getComputedStyle(rowOf(w, 'outbound')).pointerEvents, 'none', '구역 줄에 pointer-events:none 이 없다');
    click(w, rowOf(w, 'outbound'));
    await sleep(120);
    assert.equal(w.document.getElementById('cmdTarget').value === 'outbound', false, '줄을 눌렀는데 출고로 이동했다');
    gotoZone(w, 'outbound');
    await sleep(120);
    assert.equal(w.document.getElementById('cmdTarget').value, 'outbound', '구역 선택이 출고로 바뀌지 않았다');
    assert.equal(txt(w.document.getElementById('cmdTargetLabel')), '· 출고', '사이드바 라벨이 다르다: ' + txt(w.document.getElementById('cmdTargetLabel')));
    assert.equal(w.document.querySelector('#cmdList .zone-group-h'), null, '일반 구역인데 생산 통합 머리말이 붙었다');
    assert.match(txt(w.document.getElementById('cmdList')), /출고 RAS-2 10 TON/, '출고 작업이 보이지 않는다');
    assert.doesNotMatch(txt(w.document.getElementById('cmdList')), /생산A 성형/, '다른 구역 작업이 섞였다');
  } finally { softClose(w); }
});

/* ───────── 6. 클릭 — 생산은 A~H 통합 목록 ───────── */
test('⑥ 생산 통합 보기 → 생산 A~H 통합 목록(구역별 머리말) · HOME 버튼으로 되돌아온다', async () => {
  const p = await load();
  const w = p.w;
  try {
    assert.deepEqual(p.errors, [], p.errors.join(' | '));
    const before = (rowOf(w, 'production').querySelector('linearGradient') || {}).id;
    gotoProduction(w);
    await sleep(120);
    const head = w.document.querySelector('#cmdList .zone-group-h');
    assert.ok(head, '생산 통합 머리말이 없다');
    assert.match(txt(head), /생산 A~H 통합 · 2건/, '통합 건수가 다르다: ' + txt(head));
    assert.equal(txt(w.document.getElementById('cmdTargetLabel')), '· 생산 (PRODUCTION)', '라벨이 다르다');
    const body = txt(w.document.getElementById('cmdList'));
    assert.match(body, /생산A/, '생산A 머리말이 없다');
    assert.match(body, /생산A 성형 20 TON/, '생산A 작업이 없다');
    assert.match(body, /생산C/, '생산C 머리말이 없다');
    assert.match(body, /생산C 소성 12 TON/, '생산C 완료 작업이 없다');
    assert.doesNotMatch(body, /출고 RAS-2/, '생산 통합에 다른 구역 작업이 섞였다');
    /* HOME 버튼 → 원래 HOME 화면(구역 7줄 + 오늘 전체 현황) · 다시 그려도 그라데이션 id 는 그대로(문자열 캐시) 이고 문서 안에서 중복되지 않는다 */
    click(w, w.document.querySelector('#cmdList [data-zone-home]'));
    await sleep(120);
    assert.equal(w.document.querySelector('#cmdList .zone-group-h'), null, 'HOME 으로 돌아오지 않았다');
    assert.equal(rows(w).length, 7, 'HOME 구역 7줄이 돌아오지 않았다');
    const after = (rowOf(w, 'production').querySelector('linearGradient') || {}).id;
    assert.equal(after, before, 'ZONE_CHAR_SVG_CACHE 로 캐시되는데 다시 그린 뒤 id 가 바뀌었다(' + before + ' → ' + after + ')');
    assert.equal(after, 'gz-pr-' + w.jisuGetZoneAlertInfo('production').mood, '생산 그라데이션 id 가 gz-pr-<mood> 가 아니다: ' + after);
    const allIds = [...w.document.querySelectorAll('#cmdList linearGradient')].map(g => g.id);
    assert.equal(new Set(allIds).size, allIds.length, '문서 안 그라데이션 id 가 중복된다: ' + allIds.join(', '));
    assert.match(txt(w.document.getElementById('cmdList')), /오늘 전체 현황/);
    assert.equal(txt(w.document.getElementById('cmdTargetLabel')), '· HOME');
    /* 통합 보기는 HOME 으로 나간 뒤 다른 구역을 고르면 깨끗하게 꺼진다 */
    gotoProduction(w);
    await sleep(80);
    click(w, w.document.querySelector('#cmdList [data-zone-home]'));
    await sleep(80);
    gotoZone(w, 'inbound');
    await sleep(120);
    assert.equal(w.document.querySelector('#cmdList .zone-group-h'), null, '구역 이동 뒤에도 생산 통합이 남았다');
    assert.match(txt(w.document.getElementById('cmdList')), /입고 SH 8 TON/, '입고 목록이 보이지 않는다');
  } finally { softClose(w); }
});

/* ───────── 7. 좁은 화면 — 말줄임 규칙(넘침·겹침 없이 한 줄) ───────── */
test('⑦ .hz-name · .hz-text 가 한 줄 말줄임(nowrap + ellipsis + min-width:0) · 400px 이하에서 캐릭터 40px', () => {
  const css = html;
  assert.match(css, /\.hz-name\{[^}]*white-space:nowrap[^}]*overflow:hidden[^}]*text-overflow:ellipsis/, '구역명 말줄임 규칙이 없다');
  assert.match(css, /\.hz-text\{[^}]*white-space:nowrap[^}]*overflow:hidden[^}]*text-overflow:ellipsis/, '경고 문구 말줄임 규칙이 없다');
  assert.match(css, /\.hz-main\{[^}]*min-width:0/, 'hz-main 에 min-width:0 이 없으면 말줄임이 동작하지 않는다');
  assert.match(css, /\.hz-row\{[^}]*width:100%[^}]*box-sizing:border-box/, '행이 사이드바 폭을 넘을 수 있다');
  assert.match(css, /\.hz-char svg\{display:block;width:44px;height:44px;overflow:visible;\}/, '캐릭터 SVG 크기(44px)·overflow:visible 규칙이 없다');
  assert.match(css, /@media \(max-width:400px\)\{ \.hz-char\{width:40px;height:40px;\} \.hz-char svg\{width:40px;height:40px;\}/, '모바일(≤400px) 캐릭터 크기 규칙이 없다');
  assert.match(css, /\.home-zones\{margin:0 0 10px[^}]*border-radius:14px[^}]*rgba\(255,255,255,\.04\)/, '카드 톤(다크 글래스)이 기존 사이드바와 다르다');
});

/* ───────── 8. 액세서리 — 출고 헤드셋 · 입고 뿔테 안경 · 포장3 붐 마이크 헤드셋 (포장2 는 제거) ───────── */
/* 2026-12-09 수뽕 님 [레퍼런스: 그록봇 캐릭터 사진] — "출고·입고·포장2·포장3 네 개에 귀여운 액세서리를 붙여라".
   2026-12-09 수뽕 님 재지시 — "포장 2동 안전모 빼라" → 포장2(p2)는 액세서리 없이 오렌지 구름 그대로,
   출고·입고·포장3 세 구역만 액세서리를 유지한다. 생산(별)·피치·환경도 그대로.
   액세서리는 넓힌 좌표계(-3 -3 46 46) 안에서 그려 44px 에서 잘리지 않는다. */
const ACC = {
  ob: { band: 'M10.6 14.6C10.6 2.3 13.7-0.7 20-0.7C26.3-0.7 29.4 2.3 29.4 14.6', cup: [10.6, 29.4] },
  p3: { frame: ['11.07', '20.73'], temple: 'M11.2 16.2 6.0 14.8M28.8 16.2 34.0 14.8' }
};

/* 포장2 안전모는 뺐다 — 보호모/챙 path 와 회색 챙 색이 소스에 다시 들어오면 실패.
   (#f8fafc 는 앱 전역 글자색으로도 쓰이므로 목록에 넣지 않고, ZONE_CHAR.p2 블록 안에서만 따로 본다) */
const P2_ACC_GONE = ['#c7d2de', 'M5.9 15.1C5.9 8.9 11.3 4.9', 'M3.9 14.9h27.4', 'h27.4a1.55']; 

test('⑧ 액세서리 1개 — 출고 헤드셋(앰버 링)만 / 입고·포장3·나머지 5구역은 없음(포장3 안경은 2026-12-11 제거)', async () => {
  const p = await load();
  const w = p.w;
  try {
    assert.deepEqual(p.errors, [], p.errors.join(' | '));
    const accOf = k => {
      const svg = rowOf(w, k).querySelector('.hz-char svg');
      return { svg: svg, g: svg.querySelector('.zc-acc') };
    };
    /* 몸통·눈이 먼저, 액세서리가 그 위(마지막 자식) — 눈을 가리거나 밴드가 뒤로 가면 안 된다 */
    ['outbound'].forEach(k => {
      const { svg, g } = accOf(k);
      assert.ok(g, k + ' 액세서리 그룹(.zc-acc)이 없다');
      assert.equal(svg.querySelector('g.zc-rig').lastElementChild, g, k + ' 액세서리가 리그(g.zc-rig) 마지막에 그려지지 않는다(몸통에 가린다)');
      assert.equal(svg.firstElementChild.tagName.toLowerCase(), 'defs', k + ' 그라데이션 defs 가 첫 자식이 아니다');
      assert.ok(svg.querySelector('g.zc-rig g.zc-core'), k + ' 몸통 그룹(.zc-core)이 .zc-rig 안에 없다');
    });
    /* ── 출고(ob): 다크 슬레이트 밴드 + 양쪽 이어컵 + 은은한 앰버 링 ── */
    {
      const g = accOf('outbound').g;
      assert.ok(g.classList.contains('zc-acc-ob'), '출고 액세서리 클래스가 다르다');
      const band = [...g.querySelectorAll('path')].filter(e => e.getAttribute('d') === ACC.ob.band);
      assert.equal(band.length, 2, '출고 헤드셋 밴드(밝은 테두리 + 어두운 속 2겹)가 2개가 아니다');
      assert.equal(band[1].getAttribute('stroke'), '#263344', '출고 밴드 색이 다크 슬레이트가 아니다');
      assert.ok(Number(band[1].getAttribute('stroke-width')) >= 3, '출고 밴드가 44px 에서 뭉개질 만큼 얇다');
      assert.equal(band[0].getAttribute('fill'), 'none', '출고 밴드가 선이 아니라 면으로 그려졌다');
      const cups = [...g.querySelectorAll('ellipse')].filter(e => e.getAttribute('fill') === '#263344');
      assert.equal(cups.length, 2, '출고 이어컵이 두 개가 아니다');
      assert.deepEqual(cups.map(e => Number(e.getAttribute('cx'))), ACC.ob.cup, '출고 이어컵 좌우 위치가 다르다');
      const amber = [...g.querySelectorAll('ellipse[stroke="#f59e0b"]')];
      assert.equal(amber.length, 4, '출고 이어컵 앰버 링(속 + 글로우)이 2×2개가 아니다');
      /* 밴드가 세모 꼭짓점(y≈0.9)보다 위로 넘어간다 — 꼭짓점을 가로지르면 안 된다 */
      assert.ok(band[1].getAttribute('d').indexOf('-0.7') > 0, '출고 밴드가 꼭짓점(y≈0.9) 위로 넘어가지 않는다');
    }
    /* ── 입고(ib): 2026-12-11 왕관 구름 PNG 로 교체 — 그림에 눈·입이 있어 액세서리(옛 뿔테 안경)를 그리지 않는다 ── */
    {
      assert.equal(accOf('inbound').g, null, '입고에 액세서리가 붙었다(이미지 몸통에는 그리지 않는다)');
    }
    /* ── 포장2(p2): 액세서리 없음 (2026-12-09 수뽕 님 "포장 2동 안전모 빼라") — ⑨ 에서 따로 검증 ── */
    {
      assert.equal(accOf('packaging').g, null, '포장2 에 액세서리가 붙었다(빼야 한다)');
    }
    /* ── 포장3(p3): 2026-12-11 "안경 없애라" — 액세서리 그룹 자체가 없다(렌즈·브릿지·다리·헤드셋 모두) ── */
    {
      assert.equal(accOf('packaging-d').g, null, '포장3에 액세서리(.zc-acc)가 남아 있다 — 안경을 빼야 한다');
      assert.doesNotMatch(html, /ZONE_CHAR\.p3=\{[^}]*acc:/, 'ZONE_CHAR.p3 에 아직 acc 가 붙어 있다');
      /* 뿔테 안경 조각(렌즈·브릿지·다리·하이라이트)이 소스 어디에도 남지 않는다 */
      ['M19.0 16.4q0.8-0.9 1.7 0', 'M11.2 16.2 6.0 14.8M28.8 16.2 34.0 14.8', '<rect x="11.07" y="12.9"', '<rect x="20.73" y="12.9"'].forEach(s => {
        assert.equal(html.indexOf(s), -1, '포장3 안경 조각(' + s + ')이 소스에 남아 있다');
      });
      /* 상태별 표정은 그대로 산다 — 5상태 모두 눈 2개 */
      ['calm', 'ok', 'late', 'angry', 'detect'].forEach(mood => {
        const box = w.document.createElement('div');
        box.innerHTML = w.jisuZoneCharSvg('p3', '', mood);
        const svg = box.querySelector('svg');
        assert.equal(svg.querySelector('.zc-acc'), null, '포장3 ' + mood + ' 에 액세서리가 붙었다');
        assert.equal(svg.querySelectorAll('.zc-eye').length, 2, '포장3 ' + mood + ' 눈이 두 개가 아니다');
      });
    }
    /* ── 나머지 4구역(생산·포장2·피치·환경)은 액세서리 없음 — 도형 그대로 ── */
    ['production', 'packaging', 'pitch', 'environment'].forEach(k => {
      const svg = rowOf(w, k).querySelector('.hz-char svg');
      assert.equal(svg.querySelector('.zc-acc'), null, k + ' 에 액세서리가 붙었다(그대로 유지해야 한다)');
      assert.equal(svg.firstElementChild.tagName.toLowerCase(), 'defs', k + ' 그라데이션 defs 가 첫 자식이 아니다');
      assert.ok(svg.querySelector('g.zc-rig > g.zc-core'), k + ' 몸통 그룹(.zc-core)이 .zc-rig 안에 없다');
      assert.equal(svg.querySelectorAll('.zc-acc').length, 0, k + ' 에 액세서리가 붙었다');
    });
    /* 액세서리 좌표는 넓힌 좌표계(-3~43) 안 — 44px 밖으로 잘리지 않는다 */
    ['outbound'].forEach(k => {
      const g = rowOf(w, k).querySelector('.zc-acc');
      [...g.children].forEach(el => {
        ['x', 'y', 'cx', 'cy'].forEach(a => {
          const v = el.getAttribute(a);
          if (v != null) assert.ok(Number(v) >= -3 && Number(v) <= 43, k + ' 액세서리 ' + a + '=' + v + ' 가 좌표계 밖이다');
        });
        ['rx', 'ry', 'width', 'height'].forEach(a => {
          const v = el.getAttribute(a);
          if (v != null) assert.ok(Number(v) > 0 && Number(v) <= 46, k + ' 액세서리 ' + a + '=' + v + ' 가 좌표계 밖이다');
        });
      });
    });
  } finally { softClose(w); }
});

/**
 * 포장2(p2) 액세서리 제거 검증 — 소스·DOM 양쪽
 */
test('⑨ 포장 2동(p2)은 흰 안전모 액세서리 없이 오렌지 구름 그대로 — 나머지 구역 액세서리는 유지', async () => {
  /* ① 소스: ZONE_CHAR.p2 블록에 acc 가 없고, 안전모 조각이 html 어디에도 남지 않는다 */
  assert.doesNotMatch(html, /ZONE_CHAR\.p2=\{[^}]*acc:/, 'ZONE_CHAR.p2 에 아직 acc 가 붙어 있다');
  P2_ACC_GONE.forEach(s => assert.equal(html.indexOf(s), -1, '포장2 안전모 조각(' + s + ')이 소스에 남아 있다'));
  /* 블록 끝은 `]] };` — 문장 끝(};)까지만 잘라낸다 (다음 구역까지 끌고 오지 않게) */
  const p2block = (html.match(/ZONE_CHAR\.p2=\{[\s\S]*?\};/) || [''])[0];
  assert.ok(p2block, 'ZONE_CHAR.p2 블록을 찾지 못했다');
  assert.equal(p2block.indexOf('#f8fafc'), -1, 'ZONE_CHAR.p2 에 안전모 흰색(#f8fafc)이 남아 있다');
  assert.equal(p2block.indexOf('stroke-linejoin'), -1, 'ZONE_CHAR.p2 에 안전모 path 가 남아 있다');
  /* ② DOM: 포장2 는 액세서리 그룹 없이 defs + 몸통 2자식, 눈 2개, 구름 path 그대로 */
  const p = await load();
  const w = p.w;
  try {
    assert.deepEqual(p.errors, [], p.errors.join(' | '));
    const svg = rowOf(w, 'packaging').querySelector('.hz-char svg');
    assert.ok(svg, '포장2 행에 SVG 캐릭터가 없다');
    assert.equal(svg.querySelector('.zc-acc'), null, '포장2 에 액세서리 그룹(.zc-acc)이 남아 있다');
    assert.equal(svg.firstElementChild.tagName.toLowerCase(), 'defs', '포장2 그라데이션 defs 가 첫 자식이 아니다');
    assert.ok(svg.querySelector('g.zc-rig > g.zc-core'), '포장2 몸통 그룹이 .zc-rig 안에 없다');
    /* 포장2 는 base 시드에서 calm — 2안 눈웃음(^ ^) */
    const p2mood = w.jisuGetZoneAlertInfo('packaging').mood;
    assert.equal(p2mood, 'calm', '포장2 가 calm 이 아니다: ' + p2mood);
    const p2eyes = svg.querySelector('g.zc-eyes');
    assert.equal(p2eyes.getAttribute('data-eye'), 'happy', '포장2 눈 표정이 눈웃음(happy)이 아니다');
    assert.equal(p2eyes.querySelectorAll('path.zc-eye').length, 2, '포장2 눈웃음(호)이 두 개가 아니다');
    assert.ok(svg.innerHTML.indexOf('M12 31h16.5a7.5 7.5 0 0 0 1.2-14.9') >= 0, '포장2 구름 도형이 사라졌다');
    assert.ok(svg.innerHTML.indexOf('stop-color="#fb923c"') >= 0 && svg.innerHTML.indexOf('stop-color="#ea580c"') >= 0, '포장2 그라데이션 색이 바뀌었다');
    assert.equal(svg.querySelector('g.zc-core').getAttribute('transform'), 'matrix(1.15 0 0 1.15 -3 -3)', '포장2 몸통 그룹 변환이 다르다');
    /* ③ 액세서리는 출고 하나만 남는다 */
    ['outbound'].forEach(k => {
      const g = rowOf(w, k).querySelector('.zc-acc');
      assert.ok(g, k + ' 액세서리가 함께 사라졌다(유지해야 한다)');
    });
    assert.equal(rowOf(w, 'packaging-d').querySelector('.zc-acc'), null, '포장3 액세서리가 아직 남아 있다');
  } finally { softClose(w); }
});

/* ───────── 10. 그라데이션 id — 고정 id 7개 + uid 하위호환 + 문자열 캐시 ───────── */
test('⑩ zoneCharSvg — 기본 호출은 gz-<shape>-<mood>(7개 고유·mood별 캐시), uid 를 넘기면 gz-<shape>-<uid>', async () => {
  const p = await load();
  const w = p.w;
  try {
    assert.deepEqual(p.errors, [], p.errors.join(' | '));
    assert.equal(typeof w.jisuZoneCharSvg, 'function', 'window.jisuZoneCharSvg 노출이 없다');
    /* 기본 호출 — 고정 id + 문자열 캐시(같은 문자열이 그대로 돌아온다) */
    const ob1 = w.jisuZoneCharSvg('ob');
    const ob2 = w.jisuZoneCharSvg('ob');
    assert.ok(ob1.indexOf('linearGradient id="gz-ob-calm"') >= 0, '기본 호출(mood 없음=calm) id 가 gz-ob-calm 이 아니다');
    assert.equal(ob1, ob2, '기본 호출이 캐시되지 않는다(ZONE_CHAR_SVG_CACHE)');
    /* mood 를 넘기면 그 mood 로 — 캐시 키가 (도형:상태)라 calm 과 angry 가 서로 다른 문자열 */
    const obAngry = w.jisuZoneCharSvg('ob', '', 'angry');
    assert.ok(obAngry.indexOf('linearGradient id="gz-ob-angry"') >= 0, 'mood 호출 id 가 gz-ob-angry 가 아니다');
    assert.ok(obAngry.indexOf('zc-svg mood-angry') >= 0, 'mood 호출 svg 클래스가 다르다');
    assert.notEqual(obAngry, ob1, 'mood 가 달라도 같은 캐시를 돌려준다');
    assert.equal(w.jisuZoneCharSvg('ob', '', 'zzz'), w.jisuZoneCharSvg('ob'), '모르는 mood 가 calm 으로 떨어지지 않는다');
    /* uid 를 넘기면 gz-<shape>-<uid> — 캐시하지 않는다 */
    const ob7 = w.jisuZoneCharSvg('ob', '7');
    assert.ok(ob7.indexOf('linearGradient id="gz-ob-7"') >= 0, 'uid 호출 id 가 gz-ob-7 이 아니다');
    assert.ok(ob7.indexOf('fill="url(#gz-ob-7)"') >= 0, 'uid 호출 몸통이 그 id 를 채우지 않는다');
    assert.notEqual(ob7, ob1, 'uid 호출이 기본 캐시를 돌려준다');
    /* 알 수 없는 shape 은 환경(ev) 도형으로 폴백하되 id 는 gz-ev */
    const unknown = w.jisuZoneCharSvg('zzz', '9');
    assert.ok(unknown.indexOf('linearGradient id="gz-ev-9"') >= 0, '알 수 없는 구역 폴백 id 규칙이 다르다');
    /* HOME 화면 7줄 — id 7개가 gz-<shape>-<mood> 로 서로 다르다 */
    const ids = [...w.document.querySelectorAll('#cmdList .hz-row linearGradient')].map(g => g.id);
    assert.deepEqual(ids, ZONES.map(z => 'gz-' + z.shape + '-' + w.jisuGetZoneAlertInfo(z.key).mood), 'HOME 7줄 그라데이션 id 가 다르다: ' + ids.join(', '));
    assert.equal(new Set(ids).size, 7, 'HOME 그라데이션 id 가 겹친다: ' + ids.join(', '));
  } finally { softClose(w); }
});

/* ───────── 11. 실시간 레벨 계산 — danger · warn · ok · late · idle ───────── */
test('⑪ getZoneAlertInfo — 긴급 danger · 이월/판단대기 warn · 작업중 ok · 미완료 late · 빈 구역 idle', async () => {
  const p = await load({
    seed: { 'jisu-env-log-v1': '[]' },           /* 환경 기록 없음 — 환경 구역은 idle */
    items: [
      { id: 'u', target: 'outbound', kind: 'instruction', text: '출고 긴급 5 TON', at: NOW, day: today, urgent: true },
      { id: 'c', target: 'inbound', kind: 'instruction', text: '입고 SH 8 TON', at: NOW, day: today, carryCount: 1, origDay: '2026-12-05' },
      { id: 'h', target: 'production-a', kind: 'instruction', text: '생산A 30 TON', at: NOW, day: today, carryCount: 3, origDay: '2026-12-01' },
      { id: 's', target: 'packaging', kind: 'instruction', text: '포장 10 TON', at: NOW, day: today, completed: true, completedAt: NOW, short: true, review: 'pending' },
      { id: 'w', target: 'packaging-d', kind: 'instruction', text: '포장3 20 TON', at: NOW, day: today, working: true },
      { id: 'q', target: 'pitch', kind: 'instruction', text: '피치 4PLT', at: NOW, day: today }
    ]
  });
  const w = p.w;
  try {
    assert.deepEqual(p.errors, [], p.errors.join(' | '));
    const info = k => w.jisuGetZoneAlertInfo(k);
    /* danger — 긴급 */
    assert.equal(info('outbound').level, 'danger', '긴급 구역 level');
    assert.equal(info('outbound').badge, '긴급 1', '긴급 구역 badge');
    assert.equal(info('outbound').text, '긴급 1건 · 미완료 1건', '긴급 구역 text');
    /* warn — 이월 (3회 미만) */
    assert.equal(info('inbound').level, 'warn', '이월 구역 level');
    assert.equal(info('inbound').badge, '이월 1', '이월 구역 badge');
    /* danger — 장기 이월(3회+)이 이월보다 먼저 */
    assert.equal(info('production').level, 'danger', '장기이월 구역 level');
    assert.equal(info('production').badge, '장기이월 1', '장기이월 구역 badge');
    /* warn — 부족 완료 판단 대기 */
    assert.equal(info('packaging').level, 'warn', '판단대기 구역 level');
    assert.equal(info('packaging').badge, '판단대기 1', '판단대기 구역 badge');
    /* ok — 작업중 */
    assert.equal(info('packaging-d').level, 'ok', '작업중 구역 level');
    assert.equal(info('packaging-d').badge, '작업중 1', '작업중 구역 badge');
    assert.equal(info('packaging-d').text, '작업중 1건 · 완료 0/1건', '작업중 구역 text');
    /* late — 미완료(시작 대기) */
    assert.equal(info('pitch').level, 'late', '미완료 구역 level');
    assert.equal(info('pitch').badge, '미완료 1', '미완료 구역 badge');
    assert.equal(info('pitch').text, '오늘 작업 1건 중 0건 완료 · 시작 대기 1건', '미완료 구역 text');
    /* idle — 등록된 작업 없음 */
    assert.equal(info('environment').level, 'idle', '빈 구역 level');
    assert.equal(info('environment').badge, '대기', '빈 구역 badge');
    assert.equal(info('environment').text, '등록된 작업 없음 · 대기 중', '빈 구역 text');
    /* 카드 배지 = 위험(danger)·경고(warn) 구역 수 / 전체 7 — 여기서는 긴급·이월·장기이월·판단대기 4개 */
    const head = txt(w.document.querySelector('#cmdList .home-zones .hs-h'));
    assert.match(head, /^구역별 알림 · 상태 4\/7$/, '카드 배지(위험·경고 수/전체)가 다르다: ' + head);
    /* 행 클래스도 level 과 같다 */
    ['outbound:danger', 'inbound:warn', 'production:danger', 'packaging:warn', 'packaging-d:ok', 'pitch:late', 'environment:idle']
      .forEach(pair => {
        const [k, lv] = pair.split(':');
        assert.ok(rowOf(w, k).classList.contains('is-' + lv), k + ' 행 클래스가 is-' + lv + ' 가 아니다: ' + rowOf(w, k).className);
      });
  } finally { softClose(w); }
});

/* ───────── 12. 눈 표정 2안(밝고 귀여운 표정 믹스) — 시안 work/zone-eyes-preview.html 의 drawEyes 와 같은 도형·좌표 ───────── */
/* 2026-12-09 수뽕 님 확정("[#42909] 2안으로 해줘"):
   출고 capsule(2026-12-11 흰 알약 눈) · 입고 이미지(왕관 구름 PNG) · 생산 wink · 포장2 happy · 포장3 sparkle · 피치 cool · 환경 round_blush.
   눈은 40칸 좌표계(zc-core 안)에서 그린다 — 넓힌 액세서리 좌표계와 섞이지 않는다. */
const EYE_STYLES = {
  capsule: { zone: 'outbound' },
  wink: { zone: 'production' },
  cool: { zone: 'pitch' },
  round_blush: { zone: 'environment' }
};

test('⑫ 눈 표정 2안 — 7구역 눈(capsule·wink·cool·round_blush + 입고 이미지) 도형·좌표·색', async () => {
  assert.match(html, /function zoneEyes\(d\)\{/, 'zoneEyes(d) 가 없다');
  assert.match(html, /window\.jisuZoneEyes=zoneEyes;/, 'window.jisuZoneEyes 노출이 없다');
  /* ZONE_CHAR 는 eyes 배열 대신 ex/ey/eyeType 을 쓴다 */
  assert.doesNotMatch(html, /ZONE_CHAR\.\w+=\{[^}]*eyes:\[/, 'ZONE_CHAR 에 옛 eyes 배열이 남아 있다');
  const TYPES = { ob: 'capsule', pr: 'wink', p2: 'happy', p3: 'sparkle', pt: 'cool', ev: 'round_blush' };
  Object.entries(TYPES).forEach(([k, t]) => {
    const block = (html.match(new RegExp('ZONE_CHAR\\.' + k + '=\\{[\\s\\S]*?\\};')) || ['0'])[0];
    assert.ok(block.indexOf("eyeType:'" + t + "'") >= 0, 'ZONE_CHAR.' + k + ' 의 eyeType 이 ' + t + ' 가 아니다');
    assert.match(block, /ex:\[\d+(?:\.\d+)?,\d+(?:\.\d+)?\], ey:\d+(?:\.\d+)?/, 'ZONE_CHAR.' + k + ' 의 눈 좌표(ex/ey)가 없다');
  });
  /* 입고(ib) — 2026-12-11: 그림 눈 좌표(ex/ey)를 두고, 알림 상태에서는 그 자리에 민트 패치 + 표정을 얹는다.
     그림에 눈이 이미 있으므로 calm 은 원본 그대로이고, 기본 눈 표정(eyeType)·액세서리(acc)는 두지 않는다. */
  {
    const ib = (html.match(/ZONE_CHAR\.ib=\{[\s\S]*?\};/) || ['0'])[0];
    assert.equal(ib.indexOf('eyeType'), -1, 'ZONE_CHAR.ib 에 eyeType 이 남아 있다(이미지 몸통)');
    assert.match(ib, /ex:\[\d+(?:\.\d+)?,\d+(?:\.\d+)?\], ey:\d+(?:\.\d+)?/, 'ZONE_CHAR.ib 에 그림 눈 좌표(ex/ey)가 없다');
    assert.match(ib, /patch:\['#[0-9a-f]{6}',[\d.]+,[\d.]+\]/, 'ZONE_CHAR.ib 에 민트 패치(patch:[색,가로,세로])가 없다');
    assert.equal(ib.indexOf('acc:'), -1, 'ZONE_CHAR.ib 에 액세서리가 붙었다');
    assert.equal(ib.indexOf("body:'"), -1, 'ZONE_CHAR.ib 에 SVG 몸통이 남아 있다');
    /* 그림 눈 중심(px 98.7·141.3 / 145.2·144.8)이 40칸 좌표계로 옮겨진 값인지 — 그림 상자(0.6+38.8·meet) 기준 ±0.6칸 안 */
    const m = ib.match(/ex:\[([\d.]+),([\d.]+)\], ey:([\d.]+)/);
    const sx = 0.6 + (38.8 - 38.8 * 243 / 288) / 2, sc = 38.8 / 288;
    assert.ok(Math.abs(Number(m[1]) - (sx + 98.7 * sc)) < 0.7, '입고 왼눈 x 좌표가 그림과 맞지 않는다: ' + m[1]);
    assert.ok(Math.abs(Number(m[2]) - (sx + 141.3 * sc)) < 0.7, '입고 오른눈 x 좌표가 그림과 맞지 않는다: ' + m[2]);
    assert.ok(Math.abs(Number(m[3]) - (0.6 + 145.0 * sc)) < 0.7, '입고 눈 y 좌표가 그림과 맞지 않는다: ' + m[3]);
  }
  const p = await load();
  const w = p.w;
  try {
    assert.deepEqual(p.errors, [], p.errors.join(' | '));
    /* calm(대기)일 때의 기본 눈 — HOME 줄의 현재 mood 와 무관하게 zoneCharSvg(shape,'','calm') 로 직접 그려 확인한다 */
    const box = w.document.createElement('div');
    box.id = 'calmProbe';
    w.document.body.appendChild(box);
    const calmSvg = k => {
      box.innerHTML = w.jisuZoneCharSvg(ZONES.find(z => z.key === k).shape, '', 'calm');
      const svg = box.querySelector('svg');
      assert.ok(svg && /zc-svg (?:zc-has-img )?mood-calm/.test(svg.getAttribute('class')), k + ' calm 캐릭터가 그려지지 않는다');
      return svg;
    };
    const eyeG = k => {
      const svg = calmSvg(k);
      /* 2안 눈에도 .zc-eye 가 붙어 mood-calm 의 zcBlink(깜빡임)가 그대로 걸린다 */
      assert.ok(svg.querySelectorAll('.zc-eye').length >= 2, k + ' calm 눈에 .zc-eye 클래스가 없다(깜빡임이 걸리지 않는다)');
      const g = svg.querySelector('g.zc-eyes');
      assert.ok(g, k + ' 눈 그룹이 없다');
      return g;
    };
    /* ── capsule(출고): 세로로 긴 흰색 알약 2개 · 입 없음 (2026-12-11 수뽕 님 지시) ── */
    {
      const g = eyeG('outbound');
      assert.equal(g.getAttribute('data-eye'), 'capsule', '출고 눈이 흰 알약 눈이 아니다');
      const el = [...g.querySelectorAll('rect.zc-eye')];
      assert.equal(el.length, 2, '출고 알약 눈이 두 개가 아니다');
      el.forEach(e => {
        assert.equal(e.getAttribute('fill'), '#ffffff', '출고 알약 눈이 흰색이 아니다');
        assert.ok(Number(e.getAttribute('height')) > Number(e.getAttribute('width')), '출고 눈이 세로로 길지 않다');
        assert.equal(e.getAttribute('rx'), String(Math.round(Number(e.getAttribute('width')) / 2 * 100) / 100), '출고 눈이 알약(둥근 끝) 모양이 아니다');
      });
      /* 입(입술) 없음 — calm 눈 문자열에 stroke(선)로 그린 입이 없다 */
      assert.equal(g.querySelectorAll('path').length, 0, '출고 calm 에 입(호)이 남아 있다');
    }
    /* ── sparkle(포장3): 큰 타원 2개 + 흰 하이라이트 2 + 작은 하이라이트 2 ── */
    ['packaging-d'].forEach(k => {
      const g = eyeG(k);
      assert.equal(g.getAttribute('data-eye'), 'sparkle', k + ' 눈이 반짝 눈이 아니다');
      const el = [...g.querySelectorAll('ellipse.zc-eye')];
      assert.equal(el.length, 2, k + ' 반짝 눈 타원이 두 개가 아니다');
      el.forEach(e => {
        assert.equal(e.getAttribute('rx'), '2.1', k + ' 반짝 눈 rx 가 2.1 이 아니다');
        assert.equal(e.getAttribute('ry'), '2.7', k + ' 반짝 눈 ry 가 2.7 이 아니다');
        assert.equal(e.getAttribute('fill'), ZONES.find(z => z.key === k).eye, k + ' 눈 색이 다르다');
      });
      const gl = [...g.querySelectorAll('circle.zc-eye-gl')];
      assert.equal(gl.length, 4, k + ' 반짝 눈 하이라이트가 4개가 아니다');
      assert.equal(gl.filter(c => c.getAttribute('r') === '0.85').length, 2, k + ' 큰 하이라이트가 두 개가 아니다');
      assert.equal(gl.filter(c => c.getAttribute('r') === '0.4' && c.getAttribute('opacity') === '.8').length, 2, k + ' 작은 하이라이트가 두 개가 아니다');
    });
    /* ── happy(포장2): ^ ^ 호 두 개 (Q, stroke-width 1.9) ── */
    ['packaging'].forEach(k => {
      const g = eyeG(k);
      assert.equal(g.getAttribute('data-eye'), 'happy', k + ' 눈이 눈웃음이 아니다');
      const paths = [...g.querySelectorAll('path.zc-eye')];
      assert.equal(paths.length, 2, k + ' 눈웃음 호가 두 개가 아니다');
      paths.forEach(pa => {
        assert.equal(pa.getAttribute('fill'), 'none', k + ' 눈웃음이 면으로 채워졌다');
        assert.equal(pa.getAttribute('stroke'), ZONES.find(z => z.key === k).eye, k + ' 눈웃음 색이 다르다');
        assert.equal(pa.getAttribute('stroke-width'), '1.9', k + ' 눈웃음 선 두께가 1.9 가 아니다');
        assert.match(pa.getAttribute('d'), /^M[\d.]+ [\d.]+ Q[\d.]+ [\d.]+ [\d.]+ [\d.]+$/, k + ' 눈웃음 path 구성이 다르다: ' + pa.getAttribute('d'));
      });
      /* 두 호가 같은 높이(y)에서 좌우 대칭 */
      const nums = paths.map(pa => (pa.getAttribute('d').match(/-?\d+(?:\.\d+)?/g) || []).map(Number));
      assert.equal(nums[0][1], nums[1][1], k + ' 좌우 눈웃음 높이가 다르다');
      assert.equal(nums[0][3], nums[1][3], k + ' 좌우 눈웃음 꼭대기가 다르다');
    });
    /* ── wink(생산): 왼쪽 반짝 타원 + 오른쪽 꺾쇠(>) ── */
    {
      const g = eyeG('production');
      assert.equal(g.getAttribute('data-eye'), 'wink', '생산 눈이 윙크가 아니다');
      const el = [...g.querySelectorAll('ellipse.zc-eye')];
      assert.equal(el.length, 1, '생산 윙크의 반짝 눈이 하나가 아니다');
      assert.equal(el[0].getAttribute('rx'), '2', '생산 반짝 눈 rx 가 2 가 아니다');
      assert.equal(el[0].getAttribute('ry'), '2.6', '생산 반짝 눈 ry 가 2.6 이 아니다');
      const pth = [...g.querySelectorAll('path.zc-eye')];
      assert.equal(pth.length, 1, '생산 윙크 꺾쇠가 하나가 아니다');
      assert.match(pth[0].getAttribute('d'), /^M[\d.]+ [\d.]+ L[\d.]+ [\d.]+ L[\d.]+ [\d.]+$/, '생산 윙크 꺾쇠 path 가 다르다');
      assert.equal(pth[0].getAttribute('stroke-width'), '1.8', '생산 윙크 선 두께가 1.8 이 아니다');
      assert.equal(g.querySelectorAll('circle.zc-eye-gl').length, 1, '생산 윙크 하이라이트가 하나가 아니다');
    }
    /* ── cool(피치): 윗부분 일자 반달 + 흰 점 ── */
    {
      const g = eyeG('pitch');
      assert.equal(g.getAttribute('data-eye'), 'cool', '피치 눈이 반달 눈이 아니다');
      const paths = [...g.querySelectorAll('path.zc-eye')];
      assert.equal(paths.length, 2, '피치 반달 눈이 두 개가 아니다');
      paths.forEach(pa => {
        assert.match(pa.getAttribute('d'), /^M[\d.]+ [\d.]+ h4\.4 a2\.2 2\.4 0 0 1 -4\.4 0z$/, '피치 반달 모양이 다르다: ' + pa.getAttribute('d'));
        assert.equal(pa.getAttribute('fill'), '#2e1065', '피치 눈 색이 다르다');
      });
      const gl = [...g.querySelectorAll('circle.zc-eye-gl')];
      assert.equal(gl.length, 2, '피치 하이라이트가 두 개가 아니다');
      gl.forEach(c => { assert.equal(c.getAttribute('r'), '0.55'); assert.equal(c.getAttribute('opacity'), '.75'); });
    }
    /* ── round_blush(환경): 볼터치 2 + 동그란 눈 2 + 하이라이트 2 ── */
    {
      const g = eyeG('environment');
      assert.equal(g.getAttribute('data-eye'), 'round_blush', '환경 눈이 동글+볼터치가 아니다');
      const bl = [...g.querySelectorAll('ellipse.zc-blush')];
      assert.equal(bl.length, 2, '환경 볼터치가 두 개가 아니다');
      bl.forEach(e => {
        assert.equal(e.getAttribute('fill'), '#fb7185', '볼터치 색이 다르다');
        assert.equal(e.getAttribute('opacity'), '.55', '볼터치 투명도가 다르다');
      });
      const eye = [...g.querySelectorAll('circle.zc-eye')];
      assert.equal(eye.length, 2, '환경 동글 눈이 두 개가 아니다');
      eye.forEach(c => { assert.equal(c.getAttribute('r'), '2'); assert.equal(c.getAttribute('fill'), '#422006'); });
      assert.equal(g.querySelectorAll('circle.zc-eye-gl').length, 2, '환경 눈 하이라이트가 두 개가 아니다');
    }
    /* 눈 그룹은 몸통(zc-core) 안, 액세서리(zc-acc)는 zc-rig 안 그 뒤 — 눈이 액세서리에 가리지 않는다
       (입고는 이미지 몸통이라 눈 그룹 대신 <image> 가 마지막 자식) */
    ['outbound'].forEach(k => {
      const svg = calmSvg(k);
      assert.equal(svg.querySelector('g.zc-core').lastElementChild.getAttribute('class'), 'zc-eyes', k + ' calm 눈 그룹 위치가 다르다');
      assert.ok(svg.querySelector('g.zc-rig').contains(svg.querySelector('.zc-acc')), k + ' 액세서리가 리그 밖에 있다');
    });
    /* 포장 3동은 2026-12-11 부터 액세서리(안경) 없이 눈 그룹만 남는다 */
    {
      const svg = calmSvg('packaging-d');
      assert.equal(svg.querySelector('.zc-acc'), null, '포장3에 액세서리가 남아 있다');
      assert.equal(svg.querySelector('g.zc-core').lastElementChild.getAttribute('class'), 'zc-eyes', '포장3 calm 눈 그룹 위치가 다르다');
    }
    {
      const svg = calmSvg('inbound');
      assert.equal(svg.querySelector('g.zc-core').lastElementChild.getAttribute('class'), 'zc-img', '입고 이미지가 몸통 그룹의 마지막 자식이 아니다');
      assert.equal(svg.querySelector('.zc-acc'), null, '입고에 액세서리가 붙었다');
    }
    box.remove();
    /* 표정이 없거나 모르는 값이면 반짝 눈으로 폴백 · 눈 문자열은 캐시와 무관하게 같다 */
    assert.match(w.jisuZoneEyes({ eye: '#000000' }), /data-eye="sparkle"/, 'eyeType 이 없을 때 반짝 눈으로 폴백하지 않는다');
    assert.match(w.jisuZoneEyes({ eye: '#000000', eyeType: 'zzz' }), /data-eye="sparkle"/, '모르는 eyeType 폴백이 반짝 눈이 아니다');
    assert.equal(w.jisuZoneCharSvg('ob'), w.jisuZoneCharSvg('ob'), 'ZONE_CHAR_SVG_CACHE 가 동작하지 않는다');
  } finally { softClose(w); }
});

/* ───────── 13. 감정 표정 mood(1935 패치) — calm·ok·late·angry·detect 와 CSS 애니메이션 ───────── */
/* 2026-12-09 수뽕 님 `1935` 패치 통합: getZoneAlertInfo 가 mood 를 돌려주고, homeZones 가
   zoneCharSvg(shape,'',mood) 로 캐릭터 표정을 바꾼다. calm 만 2안 기본 눈, 나머지는 감정 표정 + 애니메이션. */
test('⑬ mood — 긴급/장기이월/청소지연=detect·이월=angry·미완료=late·작업중/완료=ok·대기=calm · 표정·애니메이션 클래스', async () => {
  /* CSS — 애니메이션 정의와 mood 클래스 */
  ['zcBlink', 'zcAngryShake', 'zcSteamL', 'zcSteamR', 'zcDetectTilt', 'zcGlowPulse', 'zcBangPop', 'zcHappyHop', 'zcSweatDrop'].forEach(n => {
    assert.ok(html.indexOf('@keyframes ' + n + '{') >= 0, n + ' 키프레임이 없다');
  });
  /* 2026-12-11 "점선 원형 테두리(레이더 점선 링) 제거" — 점선 링·그 키프레임이 남아 있으면 실패 */
  assert.equal(html.indexOf('zc-radar'), -1, '점선 레이더 링(.zc-radar)이 소스에 남아 있다');
  assert.equal(html.indexOf('zcRadarPulse'), -1, '레이더 맥동 키프레임(zcRadarPulse)이 남아 있다');
  assert.match(html, /\.zc-svg \.zc-glow\{[^}]*zcGlowPulse/, '긴급 글로우 맥동 규칙이 없다');
  assert.match(html, /\.zc-svg\.mood-calm \.zc-eye\{animation:zcBlink 4\.6s/, 'calm 깜빡임 규칙이 없다');
  assert.match(html, /\.zc-svg\.mood-ok \.zc-rig\{[^}]*zcHappyHop/, 'ok 애니메이션 규칙이 없다');
  assert.match(html, /\.zc-svg\.mood-angry \.zc-rig\{[^}]*zcAngryShake/, 'angry 애니메이션 규칙이 없다');
  assert.match(html, /\.zc-svg\.mood-detect \.zc-rig\{[^}]*zcDetectTilt/, 'detect 애니메이션 규칙이 없다');
  assert.match(html, /\.zc-svg \.zc-sweat\{[^}]*zcSweatDrop/, 'late 땀방울 규칙이 없다');
  assert.match(html, /\.hz-char svg\{display:block;width:44px;height:44px;overflow:visible;\}/, 'overflow:visible(김구름·레이더 잘림 방지)이 없다');
  /* getZoneAlertInfo 가 mood 를 돌려준다 */
  assert.match(html, /mood:'detect', badge:'긴급 '/, '긴급 → detect 매핑이 없다');
  assert.match(html, /mood:'angry', badge:'장기이월 '/, '장기이월 → angry 매핑이 없다');
  assert.match(html, /mood:'angry', badge:'이월 '/, '이월 → angry 매핑이 없다');
  assert.match(html, /mood:'late', badge:'미완료 '/, '미완료 → late 매핑이 없다');
  assert.match(html, /mood:'ok', badge:'완료'/, '완료 → ok 매핑이 없다');
  assert.match(html, /mood:'calm', badge:'대기'/, '빈 구역 → calm 매핑이 없다');
  assert.match(html, /zoneCharSvg\(r\.shape,'',mood\)/, 'homeZones 가 mood 를 캐릭터에 넘기지 않는다');

  /* DOM — 상태별 표정이 실제로 그려진다 */
  const p = await load({
    seed: { 'jisu-env-log-v1': '[]' },
    items: [
      { id: 'u', target: 'outbound', kind: 'instruction', text: '출고 긴급 5 TON', at: NOW, day: today, urgent: true },
      { id: 'c', target: 'inbound', kind: 'instruction', text: '입고 SH 8 TON', at: NOW, day: today, carryCount: 1, origDay: '2026-12-05' },
      { id: 'h', target: 'production-a', kind: 'instruction', text: '생산A 30 TON', at: NOW, day: today, carryCount: 3, origDay: '2026-12-01' },
      { id: 's', target: 'packaging', kind: 'instruction', text: '포장 10 TON', at: NOW, day: today, completed: true, completedAt: DONE_AT, short: true, review: 'pending' },
      { id: 'w', target: 'packaging-d', kind: 'instruction', text: '포장3 20 TON', at: NOW, day: today, working: true },
      { id: 'q', target: 'pitch', kind: 'instruction', text: '피치 4PLT', at: NOW, day: today },
      { id: 'd', target: 'environment', kind: 'notice', text: '환경 공지', at: NOW, day: today }
    ]
  });
  const w = p.w;
  try {
    assert.deepEqual(p.errors, [], p.errors.join(' | '));
    const expect = { outbound: 'detect', inbound: 'angry', production: 'angry', packaging: 'detect', 'packaging-d': 'ok', pitch: 'late', environment: 'calm' };
    Object.entries(expect).forEach(([k, mood]) => {
      assert.equal(w.jisuGetZoneAlertInfo(k).mood, mood, k + ' mood 가 ' + mood + ' 가 아니다');
      const svg = rowOf(w, k).querySelector('.hz-char svg');
      assert.equal(svg.getAttribute('class'), 'zc-svg' + (k === 'inbound' ? ' zc-has-img' : '') + ' mood-' + mood, k + ' 행 캐릭터 클래스가 다르다: ' + svg.getAttribute('class'));
      assert.ok(svg.querySelector('g.zc-rig'), k + ' 리그(g.zc-rig)가 없다');
      if (k === 'inbound') {
        /* 이미지 몸통 — calm 은 그림 그대로, 알림 상태는 그림 눈 자리에 민트 패치 + 표정 */
        assert.ok(svg.querySelector('image.zc-img'), k + ' 에 이미지 몸통이 없다');
        assert.equal(svg.querySelector('g.zc-eyes'), null, k + ' 에 2안 눈이 덧그려졌다');
        if (mood === 'calm') {
          assert.equal(svg.querySelectorAll('.zc-patch').length, 0, k + ' calm 에 패치가 얹혔다');
          assert.equal(svg.querySelectorAll('.zc-core .zc-eye').length, 0, k + ' calm 에 눈이 덧그려졌다');
        } else {
          assert.equal(svg.querySelectorAll('.zc-core .zc-patch').length, 3, k + ' ' + mood + ' 에 민트 패치 3겹이 없다');
          assert.equal(svg.querySelectorAll('.zc-img-face .zc-eye').length, 2, k + ' ' + mood + ' 표정 눈이 두 개가 아니다');
        }
      } else if (mood === 'calm') {
        assert.ok(svg.querySelector('g.zc-eyes'), k + ' calm 인데 2안 눈이 없다');
      } else {
        assert.equal(svg.querySelector('g.zc-eyes'), null, k + ' 감정 표정인데 2안 눈이 남았다');
      }
    });
    /* 상태별 표정 요소 — detect 글로우·느낌표, angry 김구름·번개, late 땀방울, ok 눈웃음 호·입 */
    const svgOf = k => rowOf(w, k).querySelector('.hz-char svg');
    assert.ok(svgOf('outbound').querySelector('.zc-glow'), 'detect 글로우가 없다');
    assert.equal(svgOf('outbound').querySelector('.zc-radar'), null, 'detect 점선 레이더 링이 아직 그려진다');
    assert.ok(svgOf('outbound').querySelector('.zc-bang'), 'detect 느낌표가 없다');
    assert.ok(svgOf('inbound').querySelector('.zc-steam-l') && svgOf('inbound').querySelector('.zc-steam-r'), 'angry 김구름이 없다');
    assert.ok(svgOf('inbound').innerHTML.indexOf('M31.5 1.5 L33.5 3.8 L35.8 1.8') >= 0, 'angry 번개가 없다');
    assert.ok(svgOf('production').innerHTML.indexOf('fill="#ef4444" opacity=".46"') >= 0, 'angry 볼터치가 없다');
    assert.ok(svgOf('pitch').querySelector('.zc-sweat'), 'late 땀방울이 없다');
    /* ok — 눈웃음 호 2 + 채운 미소 입 1 */
    assert.equal(svgOf('packaging-d').querySelectorAll('g.zc-core path.zc-eye').length, 2, 'ok 눈웃음 호가 두 개가 아니다');
    assert.ok(svgOf('packaging-d').querySelector('.zc-mouth'), 'ok 미소 입이 없다');
    /* 상태 표정에는 눈이 두 개씩 있고, 입은 출고만 그리지 않는다 */
    ['production', 'pitch', 'packaging', 'packaging-d'].forEach(k => {
      assert.equal(svgOf(k).querySelectorAll('.zc-eye').length, 2, k + ' 감정 표정에 눈 두 개가 없다');
      assert.ok(svgOf(k).querySelector('.zc-mouth'), k + ' 에 입이 없다');
    });
    assert.ok(svgOf('outbound').querySelectorAll('g.zc-core .zc-eye').length === 2, 'outbound 감정 표정에 흰 눈이 두 개가 아니다');
    assert.equal(svgOf('outbound').querySelectorAll('.zc-mouth').length, 0, 'outbound 에 입이 생겼다( 입은 계속 그리지 않는다 )');
    assert.equal(svgOf('inbound').querySelectorAll('.zc-eye').length, 2, 'inbound angry 에 그림 위 표정 눈이 없다');
    /* 캐시 — mood 별로 따로 캐시되고 같은 mood 는 같은 문자열 */
    assert.equal(w.jisuZoneCharSvg('ob', '', 'angry'), w.jisuZoneCharSvg('ob', '', 'angry'), 'mood 별 캐시가 동작하지 않는다');
    assert.notEqual(w.jisuZoneCharSvg('ob', '', 'angry'), w.jisuZoneCharSvg('ob', '', 'detect'), 'mood 가 달라도 같은 캐릭터가 나온다');
  } finally { softClose(w); }
});
