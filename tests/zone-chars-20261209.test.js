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
  { key: 'outbound', name: '출고 (OUTBOUND)', shape: 'ob', c1: '#38bdf8' },
  { key: 'inbound', name: '입고 (INBOUND)', shape: 'ib', c1: '#34d399' },
  { key: 'production', name: '생산 (PRODUCTION)', shape: 'pr', c1: '#ffffff' },
  { key: 'packaging', name: '포장 2동 (PACKAGING · 2)', shape: 'p2', c1: '#fb923c' },
  { key: 'packaging-d', name: '포장 3동 (PACKAGING · 3)', shape: 'p3', c1: '#f472b6' },
  { key: 'pitch', name: '피치 (PITCH)', shape: 'pt', c1: '#a78bfa' },
  { key: 'environment', name: '환경 (ENVIRONMENT)', shape: 'ev', c1: '#fde047' }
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
function seedItems() {
  return [
    { id: 'pa', target: 'production-a', kind: 'instruction', text: '생산A 성형 20 TON', at: NOW, day: today },
    { id: 'pc', target: 'production-c', kind: 'instruction', text: '생산C 소성 12 TON', at: NOW, day: today, completed: true, completedAt: NOW },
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
  const seed = Object.assign({ [KEY]: JSON.stringify(opt.items || seedItems()), 'jisu-memos-v1': '[]' }, seedEnv());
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
  assert.ok(html.indexOf('<rect x="4" y="4" width="32" height="32" rx="10"') >= 0, '입고(둥근네모) 도형이 없다');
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
  const star = (html.match(/ZONE_CHAR\.pr=\{[\s\S]*?eyes:\[\[[^\]]*\],\[[^\]]*\]\] \};/) || [''])[0];
  const nums = (star.match(/--|-?\d+\.?\d*/g) || []).length;
  assert.ok(nums > 8, '생산 별 path 좌표가 없다');
  /* 빌드 표기 */
  assert.match(html, new RegExp('<meta name="jisu-build" content="' + BUILD + '">'), 'jisu-build 가 이번 빌드가 아니다');
  assert.match(sw, new RegExp('jisu-sw ' + BUILD), 'sw.js 머리말이 이번 빌드가 아니다');
});

/* ───────── 2. 소스 구조 — homeEnv 는 남기고 HOME 출력에서만 뺀다 ───────── */
test('② homeSummary = homeWork + homeZones + homeMemos (homeEnv 제외) · homeEnv·jisuEnvAck 는 그대로', () => {
  assert.match(html, /function homeSummary\(\)\{ return homeWork\(\)\+homeZones\(\)\+homeMemos\(\); \}/, 'homeSummary 구성이 사양과 다르다');
  assert.doesNotMatch(html, /function homeSummary\(\)\{ return homeWork\(\)\+homeEnv\(\)/, 'homeSummary 가 아직 homeEnv 를 부른다');
  assert.match(html, /function homeEnv\(\)/, 'homeEnv() 함수가 사라졌다 — 다른 곳에서 쓰므로 남겨야 한다');
  assert.match(html, /window\.jisuEnvAck=ackAlert;/, '환경 청소 알림 [확인](jisuEnvAck) 연결이 사라졌다');
  assert.match(html, /function getZoneAlertInfo\(zoneKey\)/, 'getZoneAlertInfo 훅이 없다');
  assert.match(html, /function homeZones\(\)/, 'homeZones() 가 없다');
  assert.match(html, /level:'idle', badge:'대기', text:'추후 경고 문구 표시 예정 · 대기 중'/, 'getZoneAlertInfo 기본값이 다르다');
  /* 그라데이션 id 유일성 장치 — 랜더링마다 uid 를 붙인다 */
  assert.match(html, /function zoneCharSvg\(shape,uid\)/, 'zoneCharSvg(shape,uid) 가 없다');
  assert.match(html, /const gid='gz-'\+shape\+'-'\+uid/, '그라데이션 id 에 uid 가 붙지 않는다');
});

/* ───────── 3. HOME 렌더 — 7줄·순서·배지·문구, 환경 청소 알림 없음 ───────── */
test('③ HOME 사이드바: 구역별 알림 · 상태 7줄이 순서대로, 배지 7 · 각 줄 SVG 캐릭터 + 대기 문구, ⚠ 환경 청소 알림은 없다', async () => {
  const p = await load();
  const w = p.w;
  try {
    assert.deepEqual(p.errors, [], p.errors.join(' | '));
    const card = w.document.querySelector('#cmdList .home-zones');
    assert.ok(card, 'HOME 에 구역별 알림 · 상태 카드가 없다');
    assert.match(txt(card.querySelector('.hs-h')), /^구역별 알림 · 상태 7$/, '카드 제목/개수 배지가 다르다: ' + txt(card.querySelector('.hs-h')));
    const list = rows(w);
    assert.equal(list.length, 7, '구역 행이 7개가 아니다: ' + list.length);
    assert.deepEqual(list.map(r => r.getAttribute('data-zone-goto')), ZONES.map(z => z.key), '구역 순서가 다르다');
    const gids = [];
    list.forEach((r, i) => {
      const z = ZONES[i];
      assert.equal(r.tagName, 'BUTTON', z.key + ' 행이 button 이 아니다');
      assert.equal(r.getAttribute('type'), 'button', z.key + ' 행 type 이 button 이 아니다');
      const svg = r.querySelector('.hz-char svg');
      assert.ok(svg, z.key + ' 행에 인라인 SVG 캐릭터가 없다');
      /* 2026-12-09 액세서리: 좌표계를 -3 -3 46 46 으로 넓혀 헤드셋 밴드·이어컵이 44px 밖으로 잘리지 않게 했다 */
      assert.equal(svg.getAttribute('viewBox'), '-3 -3 46 46', z.key + ' SVG 좌표계가 다르다');
      assert.equal(svg.getAttribute('aria-hidden'), 'true', z.key + ' 캐릭터는 장식이라 aria-hidden 이어야 한다');
      assert.equal(r.querySelector('img'), null, z.key + ' 행에 아직 <img> 가 있다');
      /* 몸통 도형의 채움은 그라데이션 — id 는 gz-<shape>-<uid> 이고 문서 안에서 유일하다 */
      const gid = (svg.innerHTML.match(/linearGradient id="([^"]+)"/) || [])[1];
      assert.ok(gid, z.key + ' 그라데이션이 없다');
      assert.ok(gid.indexOf('gz-' + z.shape + '-') === 0, z.key + ' 그라데이션 id 접두사가 다르다: ' + gid);
      assert.ok(svg.innerHTML.indexOf('fill="url(#' + gid + ')"') >= 0, z.key + ' 몸통이 그라데이션을 채우지 않는다');
      assert.ok(svg.innerHTML.indexOf('stop-color="' + z.c1 + '"') >= 0, z.key + ' 시작 색이 시안과 다르다');
      gids.push(gid);
      assert.equal(txt(r.querySelector('.hz-name')), z.name, z.key + ' 구역명이 다르다: ' + txt(r.querySelector('.hz-name')));
      assert.equal(txt(r.querySelector('.hz-badge')), '대기', z.key + ' 상태 배지가 다르다');
      assert.equal(txt(r.querySelector('.hz-text')), '추후 경고 문구 표시 예정 · 대기 중', z.key + ' 경고 문구 자리가 다르다');
      assert.match(r.getAttribute('title'), /누르면 .* 목록으로 이동/, z.key + ' 행 title 안내가 없다');
      /* 눈 두 개 — 다른 6종과 같은 스타일(ellipse 2개) */
      /* 눈은 .zc-eye 로 구분한다 — 액세서리(이어컵·안경 렌즈)도 ellipse 라 전체 개수로는 셀 수 없다 */
      assert.equal(svg.querySelectorAll('ellipse.zc-eye').length, 2, z.key + ' 눈(ellipse)이 두 개가 아니다');
      /* 몸통·눈은 matrix(1.15 …) 그룹 안 — 46칸 좌표계에서도 44px 크기가 예전과 같다 */
      assert.equal(svg.querySelector('g.zc-core').getAttribute('transform'), 'matrix(1.15 0 0 1.15 -3 -3)', z.key + ' 몸통 그룹 변환이 다르다');
    });
    assert.equal(new Set(gids).size, 7, '한 화면 안에서 그라데이션 id 가 겹친다: ' + gids.join(', '));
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

/* ───────── 4. getZoneAlertInfo 훅 ───────── */
test('④ getZoneAlertInfo(7구역) 가 모두 { level:idle, badge:대기, text:추후… } 를 돌려준다', async () => {
  const p = await load();
  const w = p.w;
  try {
    assert.equal(typeof w.jisuGetZoneAlertInfo, 'function', 'window.jisuGetZoneAlertInfo 노출이 없다');
    ZONES.forEach(z => {
      const info = w.jisuGetZoneAlertInfo(z.key);
      assert.equal(info.level, 'idle', z.key + ' level');
      assert.equal(info.badge, '대기', z.key + ' badge');
      assert.equal(info.text, '추후 경고 문구 표시 예정 · 대기 중', z.key + ' text');
      assert.equal(info.zone, z.key, z.key + ' zone');
    });
    assert.equal(Array.from(w.jisuZoneRows).map(r => r.key).join(','), ZONES.map(z => z.key).join(','), 'window.jisuZoneRows 순서가 다르다');
  } finally { softClose(w); }
});

/* ───────── 5. 클릭 — 일반 구역은 그 구역 목록으로 ───────── */
test('⑤ 출고 행 클릭 → 사이드바가 출고 목록으로 (cmdTarget=outbound, 라벨 · 출고)', async () => {
  const p = await load();
  const w = p.w;
  try {
    assert.deepEqual(p.errors, [], p.errors.join(' | '));
    click(w, rowOf(w, 'outbound'));
    await sleep(120);
    assert.equal(w.document.getElementById('cmdTarget').value, 'outbound', '구역 선택이 출고로 바뀌지 않았다');
    assert.equal(txt(w.document.getElementById('cmdTargetLabel')), '· 출고', '사이드바 라벨이 다르다: ' + txt(w.document.getElementById('cmdTargetLabel')));
    assert.equal(w.document.querySelector('#cmdList .zone-group-h'), null, '일반 구역인데 생산 통합 머리말이 붙었다');
    assert.match(txt(w.document.getElementById('cmdList')), /출고 RAS-2 10 TON/, '출고 작업이 보이지 않는다');
    assert.doesNotMatch(txt(w.document.getElementById('cmdList')), /생산A 성형/, '다른 구역 작업이 섞였다');
  } finally { softClose(w); }
});

/* ───────── 6. 클릭 — 생산은 A~H 통합 목록 ───────── */
test('⑥ 생산 행 클릭 → 생산 A~H 통합 목록(구역별 머리말) · HOME 버튼으로 되돌아온다', async () => {
  const p = await load();
  const w = p.w;
  try {
    assert.deepEqual(p.errors, [], p.errors.join(' | '));
    const before = (rowOf(w, 'production').querySelector('linearGradient') || {}).id;
    click(w, rowOf(w, 'production'));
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
    /* HOME 버튼 → 원래 HOME 화면(구역 7줄 + 오늘 전체 현황) · 다시 그려도 그라데이션 id 가 겹치지 않는다 */
    click(w, w.document.querySelector('#cmdList [data-zone-home]'));
    await sleep(120);
    assert.equal(w.document.querySelector('#cmdList .zone-group-h'), null, 'HOME 으로 돌아오지 않았다');
    assert.equal(rows(w).length, 7, 'HOME 구역 7줄이 돌아오지 않았다');
    const after = (rowOf(w, 'production').querySelector('linearGradient') || {}).id;
    assert.ok(before && after && before !== after, '다시 그렸는데 그라데이션 id 가 같다(' + before + ') — 화면에 두 벌이 겹치면 색이 엇갈린다');
    const allIds = [...w.document.querySelectorAll('#cmdList linearGradient')].map(g => g.id);
    assert.equal(new Set(allIds).size, allIds.length, '문서 안 그라데이션 id 가 중복된다: ' + allIds.join(', '));
    assert.match(txt(w.document.getElementById('cmdList')), /오늘 전체 현황/);
    assert.equal(txt(w.document.getElementById('cmdTargetLabel')), '· HOME');
    /* 통합 보기는 HOME 으로 나간 뒤 다른 구역을 고르면 깨끗하게 꺼진다 */
    click(w, rowOf(w, 'production'));
    await sleep(80);
    click(w, w.document.querySelector('#cmdList [data-zone-home]'));
    await sleep(80);
    click(w, rowOf(w, 'inbound'));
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
  assert.match(css, /\.hz-char svg\{display:block;width:44px;height:44px;\}/, '캐릭터 SVG 크기(44px) 규칙이 없다');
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
  ib: { frame: ['9.8', '20.6'], temple: 'M9.9 15.8 5.2 14.4M30.1 15.8 34.8 14.4' },
  p3: { band: 'M5.3 15.9V7C5.3 3.2 11.9 0.3 20 0.3C28.1 0.3 34.7 3.2 34.7 7V15.9', cup: [5.4, 34.6], boom: 'M5.6 21.2C5.9 25.2 8.4 27.1 11.9 27.2' }
};

/* 포장2 안전모는 뺐다 — 보호모/챙 path 와 회색 챙 색이 소스에 다시 들어오면 실패.
   (#f8fafc 는 앱 전역 글자색으로도 쓰이므로 목록에 넣지 않고, ZONE_CHAR.p2 블록 안에서만 따로 본다) */
const P2_ACC_GONE = ['#c7d2de', 'M5.9 15.1C5.9 8.9 11.3 4.9', 'M3.9 14.9h27.4', 'h27.4a1.55']; 

test('⑧ 액세서리 3개 — 출고 헤드셋(앰버 링) · 입고 뿔테 안경 · 포장3 붐 마이크 헤드셋 / 나머지 4구역은 없음', async () => {
  const p = await load();
  const w = p.w;
  try {
    assert.deepEqual(p.errors, [], p.errors.join(' | '));
    const accOf = k => {
      const svg = rowOf(w, k).querySelector('.hz-char svg');
      return { svg: svg, g: svg.querySelector('.zc-acc') };
    };
    /* 몸통·눈이 먼저, 액세서리가 그 위(마지막 자식) — 눈을 가리거나 밴드가 뒤로 가면 안 된다 */
    ['outbound', 'inbound', 'packaging-d'].forEach(k => {
      const { svg, g } = accOf(k);
      assert.ok(g, k + ' 액세서리 그룹(.zc-acc)이 없다');
      assert.equal(svg.lastElementChild, g, k + ' 액세서리가 마지막에 그려지지 않는다(몸통에 가린다)');
      assert.equal(svg.firstElementChild.tagName.toLowerCase(), 'defs', k + ' 그라데이션 defs 가 첫 자식이 아니다');
      assert.ok(svg.querySelector('g.zc-core'), k + ' 몸통 그룹(.zc-core)이 없다');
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
    /* ── 입고(ib): 검은 뿔테 안경 — 둥근 사각 프레임 2개 + 브릿지 + 양쪽 안경다리, 눈은 안경알 안 ── */
    {
      const g = accOf('inbound').g;
      assert.ok(g.classList.contains('zc-acc-ib'), '입고 액세서리 클래스가 다르다');
      const frames = [...g.querySelectorAll('rect')];
      assert.equal(frames.length, 2, '입고 안경 프레임이 두 개가 아니다');
      assert.deepEqual(frames.map(e => e.getAttribute('x')), ACC.ib.frame, '입고 안경 프레임 좌우 위치가 다르다');
      frames.forEach(f => {
        assert.equal(f.getAttribute('stroke'), '#263344', '입고 안경테가 검정이 아니다');
        assert.equal(f.getAttribute('fill'), 'none', '입고 안경알이 채워져 눈이 가린다');
        assert.ok(Number(f.getAttribute('width')) >= 9, '입고 안경알이 눈보다 작다');
      });
      const paths = [...g.querySelectorAll('path')].map(e => e.getAttribute('d'));
      assert.ok(paths.some(d => d === 'M19.4 16.1h1.2'), '입고 안경 브릿지가 없다');
      assert.ok(paths.includes(ACC.ib.temple), '입고 안경다리(양쪽)가 없다');
      assert.equal(g.querySelectorAll('ellipse[stroke="#f59e0b"]').length, 0, '입고에 앰버 장식이 섞였다');
      /* 눈이 안경알 안에 들어온다 — 프레임 안쪽(테 두께 1.1)이 눈 범위를 감싼다 */
      const eyes = [...accOf('inbound').svg.querySelectorAll('ellipse.zc-eye')].map(e => ({
        x: Number(e.getAttribute('cx')), y: Number(e.getAttribute('cy')), rx: Number(e.getAttribute('rx')), ry: Number(e.getAttribute('ry'))
      }));
      eyes.forEach((e, i) => {
        /* frame 좌표는 넓힌 좌표계, 눈 좌표는 40칸 좌표계 → matrix(1.15,-3) 로 변환해 비교 */
        const ex = 1.15 * e.x - 3, ey = 1.15 * e.y - 3, erx = 1.15 * e.rx, ery = 1.15 * e.ry;
        const f = frames[i];
        const fx = Number(f.getAttribute('x')), fy = Number(f.getAttribute('y'));
        const fw = Number(f.getAttribute('width')), fh = Number(f.getAttribute('height'));
        assert.ok(fx + 1.1 <= ex - erx && ex + erx <= fx + fw - 1.1, '입고 눈(가로)이 안경알 밖으로 나간다');
        assert.ok(fy + 1.1 <= ey - ery && ey + ery <= fy + fh - 1.1, '입고 눈(세로)이 안경알 밖으로 나간다');
      });
    }
    /* ── 포장2(p2): 액세서리 없음 (2026-12-09 수뽕 님 "포장 2동 안전모 빼라") — ⑨ 에서 따로 검증 ── */
    {
      assert.equal(accOf('packaging').g, null, '포장2 에 액세서리가 붙었다(빼야 한다)');
    }
    /* ── 포장3(p3): 헤드밴드 + 양쪽 이어컵 + 입 쪽 얇은 붐 마이크 ── */
    {
      const g = accOf('packaging-d').g;
      assert.ok(g.classList.contains('zc-acc-p3'), '포장3 액세서리 클래스가 다르다');
      const band = [...g.querySelectorAll('path')].filter(e => e.getAttribute('d') === ACC.p3.band);
      assert.equal(band.length, 2, '포장3 헤드밴드가 2겹이 아니다');
      const cups = [...g.querySelectorAll('ellipse[fill="#263344"][ry="4"]')];   /* 캡슐(ry 1.15)과 구분 */
      assert.deepEqual(cups.map(e => Number(e.getAttribute('cx'))), ACC.p3.cup, '포장3 이어컵 좌우 위치가 다르다');
      const boom = [...g.querySelectorAll('path')].filter(e => e.getAttribute('d') === ACC.p3.boom);
      assert.equal(boom.length, 2, '포장3 붐 마이크가 2겹이 아니다');
      assert.ok(Number(boom[1].getAttribute('stroke-width')) <= 1.6, '포장3 붐 마이크가 너무 두껍다(얇은 붐이어야 한다)');
      const mic = [...g.querySelectorAll('ellipse[transform]')];
      assert.equal(mic.length, 1, '포장3 마이크 캡슐이 없다');
      assert.match(mic[0].getAttribute('transform'), /^rotate\(-14 13\.4 27\.2\)$/, '포장3 마이크 캡슐 각도가 다르다');
      assert.equal(g.querySelectorAll('ellipse[stroke="#f59e0b"]').length, 0, '포장3 에 앰버 장식이 섞였다');
    }
    /* ── 나머지 4구역(생산·포장2·피치·환경)은 액세서리 없음 — 도형 그대로 ── */
    ['production', 'packaging', 'pitch', 'environment'].forEach(k => {
      const svg = rowOf(w, k).querySelector('.hz-char svg');
      assert.equal(svg.querySelector('.zc-acc'), null, k + ' 에 액세서리가 붙었다(그대로 유지해야 한다)');
      assert.equal(svg.children.length, 2, k + ' SVG 자식(defs + 몸통) 구성이 바뀌었다');
    });
    /* 액세서리 좌표는 넓힌 좌표계(-3~43) 안 — 44px 밖으로 잘리지 않는다 */
    ['outbound', 'inbound', 'packaging-d'].forEach(k => {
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
    assert.equal(svg.children.length, 2, '포장2 SVG 자식(defs + 몸통) 구성이 바뀌었다');
    assert.equal(svg.firstElementChild.tagName.toLowerCase(), 'defs', '포장2 그라데이션 defs 가 첫 자식이 아니다');
    assert.equal(svg.querySelectorAll('ellipse.zc-eye').length, 2, '포장2 눈이 두 개가 아니다');
    assert.ok(svg.innerHTML.indexOf('M12 31h16.5a7.5 7.5 0 0 0 1.2-14.9') >= 0, '포장2 구름 도형이 사라졌다');
    assert.ok(svg.innerHTML.indexOf('stop-color="#fb923c"') >= 0 && svg.innerHTML.indexOf('stop-color="#ea580c"') >= 0, '포장2 그라데이션 색이 바뀌었다');
    assert.equal(svg.querySelector('g.zc-core').getAttribute('transform'), 'matrix(1.15 0 0 1.15 -3 -3)', '포장2 몸통 그룹 변환이 다르다');
    /* ③ 나머지 3곳은 그대로 */
    ['outbound', 'inbound', 'packaging-d'].forEach(k => {
      const g = rowOf(w, k).querySelector('.zc-acc');
      assert.ok(g, k + ' 액세서리가 함께 사라졌다(유지해야 한다)');
    });
  } finally { softClose(w); }
});
