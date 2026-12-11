// 실행: node --test tests/zone-char-swap-20261211.test.js
// 2026-12-11 수뽕 님 지시 (POSCO-M 구역 캐릭터 교체)
//   ① "입고 캐릭터대신 이미지 딴걸로 캐릭터 교체해주고"
//      → 사이드바 `구역별 알림 · 상태` 의 입고(INBOUND) 몸통을 초록 둥근네모 SVG 대신
//        수뽕 님이 직접 배경을 딴 왕관 민트 구름 PNG(JISU/assets/inbound-character.png, 243×288)로 그린다.
//        · 그림에 눈·입이 이미 있어 눈 표정(zoneEyes)·액세서리(옛 뿔테 안경)는 그리지 않는다.
//        · 상태별(mood) 차이는 같은 리그 움직임 + 효과만: ok 통통 · late 땀방울 · angry 김구름/흔들림 ·
//          detect 레이더/느낌표 · calm 은 아주 약한 숨쉬기(zcImgBreathe — 이미지라 눈 깜빡임을 못 쓴다).
//   ② "포장3동 캐릭터 헤드셋 없애고 안경으로 교체해줘"
//      → 포장 3동(PACKAGING · 3)의 콜센터 헤드셋(헤드밴드·이어컵·붐 마이크)을 완전히 빼고,
//        입고가 쓰던 스타일(검은 뿔테 둥근 사각 렌즈 2 + 브릿지 + 양쪽 다리 + 흰 하이라이트)의 안경을 씌운다.
//        렌즈는 포장3 눈 중심(15.8·24.2 / ey 19 → 넓힌 좌표계 15.17·24.83 / 18.85)에 맞춰 눈이 렌즈 안에 또렷하게 남는다.
//   ③ (추가 지시) "출고(OUTBOUND) 눈모양 … 세로로 긴 흰색 알약(capsule) 모양 눈 2개로 바꾸고, 입술(입 모양)은 없애 주세요"
//      → 출고는 모든 상태에서 흰 알약 눈 2개만 쓴다(입·입술 없음). 헤드셋은 그대로.
//        상태 감정은 눈썹·김구름·땀·레이더·느낌표·움직임으로 전한다.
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
const ASSET = path.join(ROOT, 'assets', 'inbound-character.png');
const BUILD = (html.match(/<meta name="jisu-build" content="(\d{12})">/) || [])[1];
const sleep = ms => new Promise(r => setTimeout(r, ms));
const today = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Seoul', year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date());
const NOW = today.slice(5, 7) + '. ' + today.slice(8, 10) + '. 09:00';
const DONE_AT = today.slice(5, 7) + '. ' + today.slice(8, 10) + '. 19:00';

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

/* 다섯 상태를 모두 만드는 시드 — 입고는 긴급(detect), 포장3은 이월(angry), 출고는 작업중(ok),
   생산은 미완료(late), 나머지는 대기(calm) */
function seedMoods() {
  return [
    { id: 'o', target: 'outbound', kind: 'instruction', text: '출고 RAS-2 10 TON', at: NOW, day: today, working: true, startedAt: NOW },
    { id: 'i', target: 'inbound', kind: 'instruction', text: '입고 SH 8 TON', at: NOW, day: today, urgent: true },
    { id: 'p', target: 'production-a', kind: 'instruction', text: '생산A 성형 20 TON', at: NOW, day: today },
    { id: 'k', target: 'packaging-d', kind: 'instruction', text: '3동 포장 12 TON', at: NOW, day: today, carryCount: 1, origDay: '2026-12-08' }
  ];
}

async function load(opt) {
  opt = opt || {};
  const errors = [];
  const vc = new VirtualConsole();
  const envOnly = m => /Not implemented: (HTMLCanvasElement\.prototype\.getContext|window\.scrollTo)/.test(m);
  vc.on('jsdomError', e => { const m = String(e.message || e); if (!envOnly(m)) errors.push('jsdom: ' + m.slice(0, 200)); });
  vc.on('error', (...a) => { const m = a.map(String).join(' '); if (!envOnly(m)) errors.push('error: ' + m.slice(0, 200)); });
  const fake = makeFakeFirebase();
  const seed = Object.assign({
    'jisu-commands-v1': JSON.stringify(opt.items || seedMoods()),
    'jisu-memos-v1': '[]',
    'jisu-env-log-v1': '[]',
    'jisu-env-v1': JSON.stringify({ ack: {} })
  }, opt.seed || {});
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
      w.ResizeObserver = w.ResizeObserver || class { observe() { } unobserve() { } connect() { } disconnect() { } };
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

const rowOf = (w, k) => w.document.querySelector('#cmdList .hz-row[data-zone-goto="' + k + '"]');
const svgOf = (w, k) => rowOf(w, k).querySelector('.hz-char svg');
const probe = (w, shape, mood) => {
  const box = w.document.createElement('div');
  box.innerHTML = w.jisuZoneCharSvg(shape, '', mood);
  return box.querySelector('svg');
};
const blockOf = k => (html.match(new RegExp('ZONE_CHAR\\.' + k + '=\\{[\\s\\S]*?\\};')) || [''])[0];

/* ───────── 1. 자산·소스 ───────── */
test('① assets/inbound-character.png 가 저장소에 있고(투명 PNG) ZONE_CHAR.ib 가 img 몸통을 쓴다', () => {
  assert.ok(fs.existsSync(ASSET), 'JISU/assets/inbound-character.png 가 없다');
  const buf = fs.readFileSync(ASSET);
  assert.equal(buf.slice(1, 4).toString('latin1'), 'PNG', 'PNG 시그니처가 아니다');
  assert.equal(buf[25], 6, 'RGBA(컬러+알파) PNG 가 아니다 — 배경이 투명해야 한다');
  const w = buf.readUInt32BE(16), h = buf.readUInt32BE(20);
  assert.ok(w >= 200 && h >= 200, '원본이 너무 작다: ' + w + '×' + h);
  /* IHDR: 폭 16~19, 높이 20~23, 비트 깊이 24, 컬러 타입 25 (6 = RGBA) */
  assert.equal(buf[24], 8, '비트 깊이가 8이 아니다');

  const ib = blockOf('ib');
  assert.ok(ib, 'ZONE_CHAR.ib 블록을 찾지 못했다');
  assert.match(ib, /img:'\.\/assets\/inbound-character\.png\?v=\d{12}'/, 'ZONE_CHAR.ib.img 경로·캐시 꼬리표가 다르다');
  assert.match(ib, /imgBox:\[[\d.]+,[\d.]+,[\d.]+,[\d.]+\]/, 'ZONE_CHAR.ib.imgBox 가 없다');
  assert.equal(ib.indexOf("body:'"), -1, 'ZONE_CHAR.ib 에 옛 SVG 몸통이 남아 있다');
  assert.equal(ib.indexOf('acc:'), -1, 'ZONE_CHAR.ib 에 액세서리(옛 뿔테 안경)가 남아 있다');
  assert.equal(html.indexOf('<rect x="4" y="4" width="32" height="32" rx="10"'), -1, '입고 옛 초록 둥근네모 도형이 소스에 남아 있다');
  /* 빌드 꼬리표는 이번 빌드와 같다 */
  assert.ok(BUILD, 'jisu-build 를 찾지 못했다');
  assert.ok(ib.indexOf('v=' + BUILD) >= 0, '이미지 캐시 꼬리표가 이번 빌드(' + BUILD + ')가 아니다');
  assert.match(sw, new RegExp('jisu-sw ' + BUILD), 'sw.js 머리말이 이번 빌드가 아니다');
});

/* ───────── 2. 입고 — 다섯 상태 모두 이미지, 눈·액세서리 없음, 효과는 유지 ───────── */
test('② 입고 SVG — 5상태 모두 <image>(href·preserveAspectRatio) · 눈/액세서리 없음 · 상태 효과(김구름·땀·레이더·느낌표) 유지', async () => {
  const p = await load();
  const w = p.w;
  try {
    assert.deepEqual(p.errors, [], p.errors.join(' | '));
    const href = /ZONE_CHAR\.ib=\{[^}]*img:'([^']+)'/.exec(html)[1];
    ['calm', 'ok', 'late', 'angry', 'detect'].forEach(mood => {
      const svg = probe(w, 'ib', mood);
      assert.ok(svg, '입고 ' + mood + ' 캐릭터가 그려지지 않는다');
      assert.equal(svg.getAttribute('class'), 'zc-svg zc-has-img mood-' + mood, '입고 ' + mood + ' 클래스가 다르다: ' + svg.getAttribute('class'));
      assert.equal(svg.getAttribute('viewBox'), '-3 -3 46 46', '입고 ' + mood + ' 좌표계가 다르다');
      assert.equal(svg.getAttribute('aria-hidden'), 'true', '장식 캐릭터는 aria-hidden 이어야 한다');
      const img = svg.querySelector('g.zc-core image.zc-img');
      assert.ok(img, '입고 ' + mood + ' 에 이미지 몸통이 없다');
      assert.equal(img.getAttribute('href'), href, '입고 ' + mood + ' 이미지 경로가 다르다');
      assert.equal(img.getAttribute('xlink:href'), href, 'xlink:href 폴백이 없다(구형 WebView)');
      assert.equal(img.getAttribute('preserveAspectRatio'), 'xMidYMid meet', '비율 유지(xMidYMid meet)가 아니다 — 왕관이 잘린다');
      assert.ok(Number(img.getAttribute('width')) > 30 && Number(img.getAttribute('height')) > 30, '이미지 상자가 너무 작다');
      /* 상자는 몸통 좌표계(0~40) 안 — 44px 밖으로 넘치지 않는다 */
      [['x'], ['y'], ['width'], ['height']].forEach(([a]) => {
        const v = Number(img.getAttribute(a));
        assert.ok(v >= 0 && v <= 40, '이미지 상자 ' + a + '=' + v + ' 가 40칸 좌표계 밖이다');
      });
      /* 눈·입·액세서리를 덧그리지 않는다 */
      assert.equal(svg.querySelector('g.zc-eyes'), null, '입고 ' + mood + ' 에 눈 그룹이 덧그려졌다');
      assert.equal(svg.querySelectorAll('ellipse.zc-eye, rect.zc-eye, path.zc-eye').length, 0, '입고 ' + mood + ' 에 눈 도형이 덧그려졌다');
      assert.equal(svg.querySelector('.zc-acc'), null, '입고 ' + mood + ' 에 액세서리가 붙었다');
      /* 몸통 그룹 변환은 다른 구역과 같다(44px 크기 유지) */
      assert.equal(svg.querySelector('g.zc-core').getAttribute('transform'), 'matrix(1.15 0 0 1.15 -3 -3)', '입고 ' + mood + ' 몸통 변환이 다르다');
    });
    /* 상태 효과는 그대로 */
    assert.ok(probe(w, 'ib', 'angry').querySelector('.zc-steam-l'), '입고 angry 김구름(왼쪽)이 없다');
    assert.ok(probe(w, 'ib', 'angry').querySelector('.zc-steam-r'), '입고 angry 김구름(오른쪽)이 없다');
    assert.ok(probe(w, 'ib', 'angry').innerHTML.indexOf('M31.5 1.5 L33.5 3.8 L35.8 1.8') >= 0, '입고 angry 번개가 없다');
    assert.ok(probe(w, 'ib', 'late').querySelector('.zc-sweat'), '입고 late 땀방울이 없다');
    assert.ok(probe(w, 'ib', 'detect').querySelector('.zc-radar'), '입고 detect 레이더가 없다');
    assert.ok(probe(w, 'ib', 'detect').querySelector('.zc-bang'), '입고 detect 느낌표가 없다');
    /* 캐시 — 같은 상태는 같은 문자열, 상태가 다르면 다르다 */
    assert.equal(w.jisuZoneCharSvg('ib', '', 'calm'), w.jisuZoneCharSvg('ib', '', 'calm'), '입고 캐시가 동작하지 않는다');
    assert.notEqual(w.jisuZoneCharSvg('ib', '', 'calm'), w.jisuZoneCharSvg('ib', '', 'detect'), '입고 상태가 달라도 같은 문자열이다');
  } finally { softClose(w); }
});

/* ───────── 3. 포장 3동 — 헤드셋 제거 + 뿔테 안경 ───────── */
test('③ 포장3 — 헤드밴드·이어컵·붐 마이크가 없고, 검은 뿔테 안경(렌즈 2·브릿지·다리)이 눈을 감싼다', async () => {
  const p3 = blockOf('p3');
  assert.ok(p3, 'ZONE_CHAR.p3 블록을 찾지 못했다');
  ['M5.3 15.9V7C5.3 3.2', 'M5.6 21.2C5.9 25.2 8.4 27.1 11.9 27.2', 'rotate(-14 13.4 27.2)'].forEach(s => {
    assert.equal(html.indexOf(s), -1, '포장3 헤드셋 조각(' + s + ')이 소스에 남아 있다');
  });
  assert.match(p3, /acc:'<rect x="11\.07" y="12\.9" width="8\.2" height="10\.4" rx="2\.4" fill="none" stroke="'\+ZA_DARK/, '포장3 안경 왼쪽 렌즈가 없다');
  assert.match(p3, /stroke="'\+ZA_DARK\+'" stroke-width="2\.2"\/>'/, '포장3 안경테가 입고(2.2)와 다른 두께다');
  assert.match(p3, /<rect x="20\.73" y="12\.9" width="8\.2" height="10\.4" rx="2\.4"/, '포장3 안경 오른쪽 렌즈가 없다');
  assert.ok(p3.indexOf('q0.8-0.9 1.7 0') > 0, '포장3 안경 브릿지가 없다');
  assert.ok(p3.indexOf('M11.2 16.2 6.0 14.8M28.8 16.2 34.0 14.8') > 0, '포장3 안경다리가 없다');

  const p = await load();
  const w = p.w;
  try {
    assert.deepEqual(p.errors, [], p.errors.join(' | '));
    ['calm', 'ok', 'late', 'angry', 'detect'].forEach(mood => {
      const svg = probe(w, 'p3', mood);
      const g = svg.querySelector('.zc-acc-p3');
      assert.ok(g, '포장3 ' + mood + ' 안경 그룹이 없다');
      assert.equal(svg.querySelectorAll('.zc-acc ellipse').length, 0, '포장3 ' + mood + ' 에 이어컵/마이크 타원이 남아 있다');
      assert.equal(g.querySelectorAll('rect').length, 2, '포장3 ' + mood + ' 렌즈가 두 개가 아니다');
      [...g.querySelectorAll('path')].filter(pa => pa.getAttribute('opacity') !== '.45').forEach(pa => {
        assert.equal(pa.getAttribute('stroke'), '#263344', '포장3 안경 선 색이 검정(다크 슬레이트)이 아니다');
      });
      /* 리그 마지막 = 액세서리(눈 위에 그려짐) */
      assert.equal(svg.querySelector('g.zc-rig').lastElementChild, g, '포장3 ' + mood + ' 안경이 리그 마지막이 아니다');
    });
    /* 눈이 렌즈 안에 또렷하게 — calm(반짝 눈) 기준으로 실측(넓힌 좌표계 1.15x-3) */
    const svg = probe(w, 'p3', 'calm');
    const frames = [...svg.querySelectorAll('.zc-acc-p3 rect')].map(e => ({
      x: Number(e.getAttribute('x')), y: Number(e.getAttribute('y')),
      w: Number(e.getAttribute('width')), h: Number(e.getAttribute('height'))
    }));
    const eyes = [...svg.querySelectorAll('g.zc-eyes ellipse.zc-eye')];
    assert.equal(eyes.length, 2, '포장3 반짝 눈이 두 개가 아니다');
    eyes.forEach((e, i) => {
      const f = frames[i];
      const cx = 1.15 * Number(e.getAttribute('cx')) - 3, cy = 1.15 * Number(e.getAttribute('cy')) - 3;
      const rx = 1.15 * Number(e.getAttribute('rx')), ry = 1.15 * Number(e.getAttribute('ry'));
      assert.ok(f.x + 1.1 <= cx - rx && cx + rx <= f.x + f.w - 1.1, '포장3 눈(가로)이 안경알 밖으로 나간다');
      assert.ok(f.y + 1.1 <= cy - ry && cy + ry <= f.y + f.h - 1.1, '포장3 눈(세로)이 안경알 밖으로 나간다');
    });
    /* 액세서리는 넓힌 좌표계(-3~43) 안 — 44px 에서 잘리지 않는다 */
    [...svg.querySelector('.zc-acc').children].forEach(el => {
      ['x', 'y'].forEach(a => { const v = el.getAttribute(a); if (v != null) assert.ok(Number(v) >= -3 && Number(v) <= 43, '포장3 안경 ' + a + '=' + v + ' 가 좌표계 밖이다'); });
      ['width', 'height'].forEach(a => { const v = el.getAttribute(a); if (v != null) assert.ok(Number(v) > 0 && Number(v) <= 46, '포장3 안경 ' + a + '=' + v + ' 가 좌표계 밖이다'); });
    });
  } finally { softClose(w); }
});

/* ───────── 4. 출고 — 세로 흰 알약 눈 2개, 입 없음, 헤드셋 유지 ───────── */
test('④ 출고 — 5상태 모두 흰 알약(세로) 눈 2개 · 입/입술 없음 · 헤드셋 그대로', async () => {
  assert.match(html, /ZONE_CHAR\.ob=\{[^}]*eyeStyle:'capsule'/, 'ZONE_CHAR.ob 에 eyeStyle:capsule 이 없다');
  assert.match(html, /ZONE_CHAR\.ob=\{[^}]*eyeType:'capsule'/, 'ZONE_CHAR.ob 의 기본 eyeType 이 capsule 이 아니다');
  assert.match(html, /function zoneCapsuleEyes\(/, 'zoneCapsuleEyes() 가 없다');

  const p = await load();
  const w = p.w;
  try {
    assert.deepEqual(p.errors, [], p.errors.join(' | '));
    ['calm', 'ok', 'late', 'angry', 'detect'].forEach(mood => {
      const svg = probe(w, 'ob', mood);
      const eyes = [...svg.querySelectorAll('g.zc-core rect.zc-eye')];
      assert.equal(eyes.length, 2, '출고 ' + mood + ' 알약 눈이 두 개가 아니다');
      assert.equal(svg.querySelectorAll('.zc-eye').length, 2, '출고 ' + mood + ' 에 다른 눈 도형(.zc-eye)이 섞였다');
      eyes.forEach(e => {
        assert.equal(e.getAttribute('fill'), '#ffffff', '출고 ' + mood + ' 눈이 흰색이 아니다');
        assert.ok(Number(e.getAttribute('height')) > Number(e.getAttribute('width')) * 1.5, '출고 ' + mood + ' 눈이 세로로 길지 않다');
        assert.equal(Number(e.getAttribute('rx')), Number(e.getAttribute('width')) / 2, '출고 ' + mood + ' 눈이 알약(양 끝 반원)이 아니다');
      });
      /* 입(입술) 없음 — 눈 외에 얼굴 선(호)을 그리지 않는다. 눈썹(angry·late·detect)은 직선 L 로 그린다. */
      assert.equal(svg.querySelectorAll('.zc-mouth').length, 0, '출고 ' + mood + ' 에 입(입술, .zc-mouth)이 남아 있다');
      /* 헤드셋 유지 */
      const acc = svg.querySelector('.zc-acc-ob');
      assert.ok(acc, '출고 ' + mood + ' 헤드셋이 사라졌다');
      assert.equal([...acc.querySelectorAll('path')].filter(e => e.getAttribute('d') === 'M10.6 14.6C10.6 2.3 13.7-0.7 20-0.7C26.3-0.7 29.4 2.3 29.4 14.6').length, 2, '출고 ' + mood + ' 헤드밴드가 2겹이 아니다');
      assert.equal(acc.querySelectorAll('ellipse[stroke="#f59e0b"]').length, 4, '출고 ' + mood + ' 이어컵 앰버 링이 4개가 아니다');
    });
    /* 다른 구역의 입(입술)은 그대로 — 포장2 angry·생산 ok 의 입이 .zc-mouth 로 남아 있다 */
    assert.ok(probe(w, 'p2', 'angry').querySelector('.zc-mouth'), '포장2 angry 입이 사라졌다');
    assert.ok(probe(w, 'pr', 'ok').querySelector('.zc-mouth'), '생산 ok 입이 사라졌다');
    assert.ok(probe(w, 'p2', 'calm').querySelectorAll('g.zc-eyes path.zc-eye').length === 2, '포장2 눈웃음이 사라졌다');
  } finally { softClose(w); }
});

/* ───────── 5. 화면 렌더 — 사이드바 7줄이 실제로 새 캐릭터로 그려진다 ───────── */
test('⑤ 사이드바 렌더 — 입고=이미지 · 포장3=안경 · 출고=흰 알약 눈이 실제 DOM 에 들어간다', async () => {
  const p = await load();
  const w = p.w;
  try {
    assert.deepEqual(p.errors, [], p.errors.join(' | '));
    const rows = [...w.document.querySelectorAll('#cmdList .hz-row')];
    assert.equal(rows.length, 7, '구역 7줄이 아니다: ' + rows.length);
    /* 입고 행 */
    const ib = svgOf(w, 'inbound');
    assert.ok(ib.querySelector('g.zc-core image.zc-img'), '입고 행에 이미지 몸통이 없다');
    assert.match(ib.getAttribute('class'), /^zc-svg zc-has-img mood-\w+$/, '입고 행 클래스가 다르다: ' + ib.getAttribute('class'));
    assert.equal(rowOf(w, 'inbound').querySelectorAll('img').length, 0, '입고 행에 <img> 가 따로 있다(이미지는 SVG image 여야 한다)');
    /* 포장 3동 행 — 안경, 헤드셋 아님 */
    const p3 = svgOf(w, 'packaging-d');
    assert.ok(p3.querySelector('.zc-acc-p3 rect'), '포장3 행에 안경 렌즈가 없다');
    assert.equal(p3.querySelectorAll('.zc-acc ellipse').length, 0, '포장3 행에 이어컵이 남아 있다');
    /* 출고 행 — 흰 알약 눈 */
    const ob = svgOf(w, 'outbound');
    assert.equal(ob.querySelectorAll('g.zc-core rect.zc-eye').length, 2, '출고 행에 흰 알약 눈 2개가 없다');
    assert.ok(ob.querySelector('.zc-acc-ob'), '출고 행 헤드셋이 사라졌다');
    /* 나머지 4구역은 그대로 — 도형·그라데이션 몸통 */
    ['production', 'packaging', 'pitch', 'environment'].forEach(k => {
      const svg = svgOf(w, k);
      assert.equal(svg.querySelector('image'), null, k + ' 에 이미지가 섞였다');
      assert.ok(svg.innerHTML.indexOf('fill="url(#gz-') >= 0, k + ' 몸통 그라데이션이 사라졌다');
    });
    /* 크기 규칙 그대로(44px / ≤400px 40px) */
    assert.match(html, /\.hz-char svg\{display:block;width:44px;height:44px;overflow:visible;\}/, '캐릭터 44px 규칙이 바뀌었다');
    assert.match(html, /@media \(max-width:400px\)\{ \.hz-char\{width:40px;height:40px;\} \.hz-char svg\{width:40px;height:40px;\}/, '모바일 40px 규칙이 바뀌었다');
  } finally { softClose(w); }
});

/* ───────── 6. 애니메이션 — 이미지 calm 숨쉬기 외 기존 규칙 유지 ───────── */
test('⑥ 이미지용 calm 숨쉬기(zcImgBreathe) 추가 · 기존 상태 애니메이션(zcBlink·zcHappyHop·zcAngryShake·zcDetectTilt·zcSweatDrop) 유지', () => {
  assert.match(html, /\.zc-svg\.zc-has-img\.mood-calm \.zc-rig\{[^}]*zcImgBreathe/, '이미지 calm 숨쉬기 규칙이 없다');
  assert.ok(html.indexOf('@keyframes zcImgBreathe{') >= 0, 'zcImgBreathe 키프레임이 없다');
  ['zcBlink', 'zcHappyHop', 'zcAngryShake', 'zcDetectTilt', 'zcSweatDrop', 'zcSteamL', 'zcSteamR', 'zcRadarPulse', 'zcBangPop'].forEach(n => {
    assert.ok(html.indexOf('@keyframes ' + n + '{') >= 0, n + ' 키프레임이 사라졌다');
  });
  assert.match(html, /\.zc-svg\.mood-calm \.zc-eye\{animation:zcBlink/, 'calm 깜빡임 규칙이 사라졌다');
});
