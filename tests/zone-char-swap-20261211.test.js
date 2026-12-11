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

/* ───────── 2. 입고 — calm 은 원본 PNG, 알림 상태는 그림 눈 위에 민트 패치 + 표정 ───────── */
test('② 입고 SVG — 5상태 <image> · calm=원본 그대로 · ok/late/angry/detect=민트 패치 3겹+눈 2·눈썹·입 · 점선 레이더 링 없음', async () => {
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
      assert.equal(svg.querySelector('.zc-acc'), null, '입고 ' + mood + ' 에 액세서리가 붙었다');
      /* 점선(레이더) 테두리가 어떤 상태에도 없다 */
      assert.equal(svg.querySelector('[stroke-dasharray]'), null, '입고 ' + mood + ' 에 점선(레이더) 테두리가 남아 있다');
      assert.equal(svg.innerHTML.indexOf('zc-radar'), -1, '입고 ' + mood + ' 에 레이더 링이 남아 있다');
      /* 몸통 그룹 변환은 다른 구역과 같다(44px 크기 유지) */
      assert.equal(svg.querySelector('g.zc-core').getAttribute('transform'), 'matrix(1.15 0 0 1.15 -3 -3)', '입고 ' + mood + ' 몸통 변환이 다르다');
      if (mood === 'calm') {
        /* 원본 PNG 그대로 — 그림에 눈·입이 있으므로 아무것도 덧그리지 않는다 */
        assert.equal(svg.querySelector('g.zc-eyes'), null, '입고 calm 에 2안 눈 그룹이 생겼다');
        assert.equal(svg.querySelectorAll('.zc-patch').length, 0, '입고 calm 에 민트 패치가 얹혔다(원본 그대로여야 한다)');
        assert.equal(svg.querySelectorAll('.zc-eye').length, 0, '입고 calm 에 눈이 덧그려졌다');
        assert.equal(svg.querySelectorAll('.zc-mouth').length, 0, '입고 calm 에 입이 덧그려졌다');
        assert.equal(svg.querySelector('g.zc-core').lastElementChild.getAttribute('class'), 'zc-img', '입고 calm 은 이미지가 마지막 자식이어야 한다');
      } else {
        /* 그림 눈 자리에 민트 패치 3겹 + 상태 표정(눈 2 · 눈썹 · 입) */
        const face = svg.querySelector('g.zc-core g.zc-img-face');
        assert.ok(face, '입고 ' + mood + ' 에 표정 그룹(zc-img-face)이 없다');
        assert.equal(svg.querySelectorAll('.zc-patch').length, 3, '입고 ' + mood + ' 민트 패치가 3겹이 아니다');
        assert.equal(svg.querySelectorAll('.zc-img-face .zc-eye').length, 2, '입고 ' + mood + ' 눈이 두 개가 아니다');
        assert.ok(svg.querySelector('.zc-img-face .zc-mouth'), '입고 ' + mood + ' 에 입이 없다');
        /* ok 는 눈웃음+미소로, late·angry·detect 는 눈썹까지 갖춰 상태를 전한다 */
        assert.equal(svg.querySelectorAll('.zc-img-face .zc-brow').length, mood === 'ok' ? 0 : 2, '입고 ' + mood + ' 눈썹 수가 다르다');
        /* 패치가 그림의 눈을 덮는다 — 중심은 그림 눈 중심(40칸 19.8·20.1)에서 ±0.6칸 */
        const patch = [...svg.querySelectorAll('.zc-patch')].pop();
        const pcx = Number(patch.getAttribute('cx')), pcy = Number(patch.getAttribute('cy'));
        assert.ok(Math.abs(pcx - 19.8) < 0.6 && Math.abs(pcy - 20.1) < 0.6, '입고 패치 중심이 그림 눈 중심과 다르다: ' + pcx + ',' + pcy);
        assert.ok(Number(patch.getAttribute('rx')) >= 5 && Number(patch.getAttribute('ry')) >= 3, '입고 패치가 그림 두 눈을 덮기엔 작다');
        /* 표정 눈도 그림 눈 자리(16.9·22.7)에 붙는다 */
        const eyes = [...svg.querySelectorAll('.zc-img-face .zc-eye')];
        [16.9, 22.7].forEach((ex, i) => {
          const e = eyes[i];
          const cx = e.getAttribute('cx');
          const nums = (e.getAttribute('d') || '').match(/-?\d+(?:\.\d+)?/g) || [];
          const x = cx != null ? Number(cx) : (nums.length >= 3 ? (Number(nums[0]) + Number(nums[2])) / 2 : NaN);
          assert.ok(Math.abs(x - ex) < 1.6, '입고 ' + mood + ' 눈 x 가 그림 눈(' + ex + ')에서 너무 멀다: ' + x);
        });
      }
    });
    /* 상태 효과는 그대로 — 무서움은 김구름·번개, 지연은 땀, 긴급은 느낌표 + 은은한 글로우 */
    assert.ok(probe(w, 'ib', 'angry').querySelector('.zc-steam-l'), '입고 angry 김구름(왼쪽)이 없다');
    assert.ok(probe(w, 'ib', 'angry').querySelector('.zc-steam-r'), '입고 angry 김구름(오른쪽)이 없다');
    assert.ok(probe(w, 'ib', 'angry').innerHTML.indexOf('M31.5 1.5 L33.5 3.8 L35.8 1.8') >= 0, '입고 angry 번개가 없다');
    assert.ok(probe(w, 'ib', 'late').querySelector('.zc-sweat'), '입고 late 땀방울이 없다');
    assert.ok(probe(w, 'ib', 'detect').querySelector('.zc-bang'), '입고 detect 느낌표가 없다');
    assert.ok(probe(w, 'ib', 'detect').querySelector('.zc-glow'), '입고 detect 글로우가 없다');
    assert.equal(probe(w, 'ib', 'detect').querySelector('.zc-radar'), null, '입고 detect 에 점선 레이더 링이 남아 있다');
    /* 캐시 — 같은 상태는 같은 문자열, 상태가 다르면 다르다 */
    assert.equal(w.jisuZoneCharSvg('ib', '', 'calm'), w.jisuZoneCharSvg('ib', '', 'calm'), '입고 캐시가 동작하지 않는다');
    assert.notEqual(w.jisuZoneCharSvg('ib', '', 'calm'), w.jisuZoneCharSvg('ib', '', 'detect'), '입고 상태가 달라도 같은 문자열이다');
  } finally { softClose(w); }
});

/* ───────── 3. 포장 3동 — 안경·헤드셋 없이 표정만 ───────── */
test('③ 포장3 — 액세서리(안경·헤드셋) 완전 제거 · 5상태 모두 눈 2개만 남는다', async () => {
  const p3 = blockOf('p3');
  assert.ok(p3, 'ZONE_CHAR.p3 블록을 찾지 못했다');
  assert.equal(p3.indexOf('acc:'), -1, 'ZONE_CHAR.p3 에 아직 acc(안경)가 붙어 있다');
  /* 2026-12-11 두 번째 지시 — 방금 넣은 뿔테 안경(렌즈·브릿지·다리·하이라이트)도, 옛 헤드셋도 소스에 없다 */
  ['<rect x="11.07" y="12.9"', '<rect x="20.73" y="12.9"', 'M19.0 16.4q0.8-0.9 1.7 0',
    'M11.2 16.2 6.0 14.8M28.8 16.2 34.0 14.8', 'M5.3 15.9V7C5.3 3.2', 'M5.6 21.2C5.9 25.2 8.4 27.1 11.9 27.2'].forEach(s => {
    assert.equal(html.indexOf(s), -1, '포장3 액세서리 조각(' + s + ')이 소스에 남아 있다');
  });
  assert.match(p3, /body:'<rect x="5" y="5" width="30" height="30" rx="11"'/, '포장3 핑크 둥근네모 몸통이 바뀌었다');

  const p = await load();
  const w = p.w;
  try {
    assert.deepEqual(p.errors, [], p.errors.join(' | '));
    ['calm', 'ok', 'late', 'angry', 'detect'].forEach(mood => {
      const svg = probe(w, 'p3', mood);
      assert.equal(svg.querySelector('.zc-acc'), null, '포장3 ' + mood + ' 에 액세서리가 붙었다');
      assert.equal(svg.querySelectorAll('.zc-eye').length, 2, '포장3 ' + mood + ' 눈이 두 개가 아니다');
      assert.equal(svg.querySelector('g.zc-rig').lastElementChild.className.baseVal || svg.querySelector('g.zc-rig').lastElementChild.getAttribute('class'), 'zc-core', '포장3 ' + mood + ' 리그 마지막이 몸통이 아니다');
    });
    /* 상태별 표정이 서로 다르다 — 같은 캐릭터라도 상태마다 얼굴이 바뀐다 */
    const shapes = ['calm', 'ok', 'late', 'angry', 'detect'].map(m => probe(w, 'p3', m).querySelector('.zc-core').innerHTML);
    assert.equal(new Set(shapes).size, 5, '포장3 5상태 중 얼굴이 겹치는 상태가 있다');
    /* 핑크 몸통 위 눈 색은 그대로(#500724) */
    ['ok', 'late', 'angry', 'detect'].forEach(m => {
      const eyes = [...probe(w, 'p3', m).querySelectorAll('.zc-eye')];
      eyes.forEach(e => assert.equal(e.getAttribute('fill'), '#500724', '포장3 ' + m + ' 눈 색이 다르다'));
    });
  } finally { softClose(w); }
});

/* ───────── 4. 출고 — 흰 눈 모양 자체가 상태별로 달라진다(입 없음) ───────── */
test('④ 출고 — calm 흰 알약 / ok ∩ 눈웃음 / late 처진 반달 / angry 기운 눈 / detect 크게 뜬 눈 · 입 없음 · 헤드셋 유지', async () => {
  assert.match(html, /ZONE_CHAR\.ob=\{[^}]*eyeStyle:'capsule'/, 'ZONE_CHAR.ob 에 eyeStyle:capsule 이 없다');
  assert.match(html, /ZONE_CHAR\.ob=\{[^}]*eyeType:'capsule'/, 'ZONE_CHAR.ob 의 기본 eyeType 이 capsule 이 아니다');
  assert.match(html, /function zoneCapsuleEyes\(/, 'zoneCapsuleEyes() 가 없다');
  assert.match(html, /function zoneMoodFace\(m,o\)/, 'zoneMoodFace(m,o) 상태 표정 함수가 없다');

  const p = await load();
  const w = p.w;
  try {
    assert.deepEqual(p.errors, [], p.errors.join(' | '));
    const eyesOf = mood => [...probe(w, 'ob', mood).querySelectorAll('g.zc-core .zc-eye')];
    ['calm', 'ok', 'late', 'angry', 'detect'].forEach(mood => {
      const svg = probe(w, 'ob', mood);
      const eyes = eyesOf(mood);
      assert.equal(eyes.length, 2, '출고 ' + mood + ' 눈이 두 개가 아니다');
      eyes.forEach(e => assert.equal(e.getAttribute('fill'), '#ffffff', '출고 ' + mood + ' 눈이 흰색이 아니다'));
      assert.equal(svg.querySelectorAll('.zc-mouth').length, 0, '출고 ' + mood + ' 에 입(입술)이 생겼다 — 입은 그리지 않는다');
      /* 헤드셋 유지 */
      const acc = svg.querySelector('.zc-acc-ob');
      assert.ok(acc, '출고 ' + mood + ' 헤드셋이 사라졌다');
      assert.equal([...acc.querySelectorAll('path')].filter(e => e.getAttribute('d') === 'M10.6 14.6C10.6 2.3 13.7-0.7 20-0.7C26.3-0.7 29.4 2.3 29.4 14.6').length, 2, '출고 ' + mood + ' 헤드밴드가 2겹이 아니다');
      assert.equal(acc.querySelectorAll('ellipse[stroke="#f59e0b"]').length, 4, '출고 ' + mood + ' 이어컵 앰버 링이 4개가 아니다');
    });
    /* calm — 세로 흰 알약(rect) 2개 */
    const calm = eyesOf('calm');
    calm.forEach(e => {
      assert.equal(e.tagName.toLowerCase(), 'rect', '출고 calm 눈이 알약(rect)이 아니다');
      assert.ok(Number(e.getAttribute('height')) > Number(e.getAttribute('width')) * 1.5, '출고 calm 눈이 세로로 길지 않다');
      assert.equal(Number(e.getAttribute('rx')), Number(e.getAttribute('width')) / 2, '출고 calm 눈이 알약(양 끝 반원)이 아니다');
    });
    /* ok — ∩ 눈웃음(위로 볼록한 호를 채운 반달) 두 개, 둘의 가운데가 비어 있다 */
    const ok = eyesOf('ok');
    ok.forEach(e => assert.match(e.getAttribute('d'), /^M[\d.]+ [\d.]+ Q[\d.]+ [\d.]+ [\d.]+ [\d.]+ Q[\d.]+ [\d.]+ [\d.]+ [\d.]+z$/, '출고 ok 눈이 ∩ 호 모양이 아니다: ' + e.getAttribute('d')));
    {
      /* 왼눈 오른쪽 끝 < 오른눈 왼쪽 끝 (d 의 시작 M x 와 Q 끝 x) */
      const xr = e => { const v = (e.getAttribute('d').match(/-?\d+(?:\.\d+)?/g) || []).map(Number); return { l: v[0], r: v[2] }; };
      assert.ok(xr(ok[0]).r < xr(ok[1]).l, '출고 ok 두 눈이 붙어 있다: ' + xr(ok[0]).r + ' / ' + xr(ok[1]).l);
    }
    /* late — 위가 비스듬한 눈꺼풀, 아래가 둥근 반달 */
    eyesOf('late').forEach(e => assert.match(e.getAttribute('d'), /^M[\d.]+ [\d.]+ L[\d.]+ [\d.]+ a/, '출고 late 눈이 반쯤 감긴 반달이 아니다'));
    /* angry — 타원을 안쪽으로 기울인 눈(+ / -22도) */
    const angry = eyesOf('angry');
    assert.match(angry[0].getAttribute('transform'), /^rotate\(22 /, '출고 angry 왼눈이 안쪽으로 기울지 않았다');
    assert.match(angry[1].getAttribute('transform'), /^rotate\(-22 /, '출고 angry 오른눈이 안쪽으로 기울지 않았다');
    /* detect — 크게 뜬 타원 + 번쩍이는 halo 링 */
    const detectSvg = probe(w, 'ob', 'detect');
    eyesOf('detect').forEach(e => {
      assert.equal(e.tagName.toLowerCase(), 'ellipse', '출고 detect 눈이 크게 뜬 타원이 아니다');
      assert.ok(Number(e.getAttribute('rx')) > 2, '출고 detect 눈이 calm 보다 크지 않다');
    });
    assert.equal(detectSvg.querySelectorAll('.zc-eye-gl').length, 2, '출고 detect 번쩍 halo 링이 두 개가 아니다');
    /* 5상태 눈 모양이 모두 다르다 */
    const sig = ['calm', 'ok', 'late', 'angry', 'detect'].map(m => eyesOf(m).map(e => e.tagName.toLowerCase() + '|' + (e.getAttribute('d') || e.getAttribute('transform') || 'rect')).join(','));
    assert.equal(new Set(sig).size, 5, '출고 5상태 중 눈 모양이 같은 상태가 있다');
    /* 다른 구역의 입은 그대로 — 포장2 angry·생산 ok 의 입이 .zc-mouth 로 남아 있다 */
    assert.ok(probe(w, 'p2', 'angry').querySelector('.zc-mouth'), '포장2 angry 입이 사라졌다');
    assert.ok(probe(w, 'pr', 'ok').querySelector('.zc-mouth'), '생산 ok 입이 사라졌다');
    assert.ok(probe(w, 'p2', 'calm').querySelectorAll('g.zc-eyes path.zc-eye').length === 2, '포장2 눈웃음이 사라졌다');
  } finally { softClose(w); }
});

/* ───────── 5. 화면 렌더 — 사이드바 7줄이 실제로 새 캐릭터로 그려진다 ───────── */
test('⑤ 사이드바 렌더 — 입고=이미지(상태엔 패치+표정) · 포장3=액세서리 없음 · 출고=흰 눈이 실제 DOM 에 들어간다', async () => {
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
    /* 포장 3동 행 — 액세서리 없음(안경 제거) */
    const p3 = svgOf(w, 'packaging-d');
    assert.equal(p3.querySelector('.zc-acc'), null, '포장3 행에 액세서리가 남아 있다');
    assert.equal(p3.querySelectorAll('.zc-eye').length, 2, '포장3 행에 눈 2개가 없다');
    /* 출고 행 — 흰 눈 */
    const ob = svgOf(w, 'outbound');
    assert.equal(ob.querySelectorAll('g.zc-core .zc-eye').length, 2, '출고 행에 흰 눈 2개가 없다');
    assert.ok(ob.querySelector('.zc-acc-ob'), '출고 행 헤드셋이 사라졌다');
    /* 나머지 4구역은 그대로 — 도형·그라데이션 몸통 */
    ['production', 'packaging', 'pitch', 'environment'].forEach(k => {
      const svg = svgOf(w, k);
      assert.equal(svg.querySelector('image'), null, k + ' 에 이미지가 섞였다');
      assert.ok(svg.innerHTML.indexOf('fill="url(#gz-') >= 0, k + ' 몸통 그라데이션이 사라졌다');
      assert.equal(svg.querySelector('.zc-acc'), null, k + ' 에 액세서리가 붙었다');
    });
    /* 크기 규칙 그대로(44px / ≤400px 40px) */
    assert.match(html, /\.hz-char svg\{display:block;width:44px;height:44px;overflow:visible;\}/, '캐릭터 44px 규칙이 바뀌었다');
    assert.match(html, /@media \(max-width:400px\)\{ \.hz-char\{width:40px;height:40px;\} \.hz-char svg\{width:40px;height:40px;\}/, '모바일 40px 규칙이 바뀌었다');
  } finally { softClose(w); }
});

/* ───────── 6. 애니메이션 — 글로우 맥동 추가, 레이더 제거, 나머지 유지 ───────── */
test('⑥ 이미지 calm 숨쉬기 + 긴급 글로우 맥동 · 레이더 맥동(zcRadarPulse) 제거 · 기존 상태 애니메이션 유지', () => {
  assert.match(html, /\.zc-svg\.zc-has-img\.mood-calm \.zc-rig\{[^}]*zcImgBreathe/, '이미지 calm 숨쉬기 규칙이 없다');
  assert.ok(html.indexOf('@keyframes zcImgBreathe{') >= 0, 'zcImgBreathe 키프레임이 없다');
  ['zcBlink', 'zcHappyHop', 'zcAngryShake', 'zcSweatDrop', 'zcSteamL', 'zcSteamR', 'zcGlowPulse', 'zcBangPop'].forEach(n => {
    assert.ok(html.indexOf('@keyframes ' + n + '{') >= 0, n + ' 키프레임이 사라졌다');
  });
  assert.equal(html.indexOf('zcRadarPulse'), -1, '레이더 점선 링 키프레임(zcRadarPulse)이 남아 있다');
  assert.match(html, /\.zc-svg\.mood-calm \.zc-eye\{animation:zcBlink/, 'calm 깜빡임 규칙이 사라졌다');
  assert.match(html, /\.zc-svg \.zc-glow\{[^}]*zcGlowPulse/, '긴급 글로우 맥동 규칙이 없다');
});
