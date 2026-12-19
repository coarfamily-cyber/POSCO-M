// 실행: node --test tests/zone-char-images-20261213.test.js
// 2026-12-13 수뽕 님 지시
//   ① "구역별 알림 캐릭 이걸로 교체하고 나머지 모션은 기존거 그대로 둬 캐릭만 바궈줘"
//      — 첨부 `POSCO-M 구역별 알림 캐릭터 미리보기` 의 7장(320×320 투명 WebP)을 JISU/assets/zone-*.webp 로 넣고,
//        사이드바 `구역별 알림 · 상태` 7줄 캐릭터를 그 그림으로 교체한다. 기존 모션(깜빡임·통통·흔들림·기울임·
//        김구름·땀방울·글로우·느낌표·말할 때 통통)과 줄 높이/여백·자율토론 말풍선은 그대로 둔다.
//   ② "모바일 스케줄(달력 모달 내 일괄등록 버튼 위)에 빼꼼 고양이(기본 90px·우측 정렬)를 반영해 달라"
//   ③ "PC 데스크탑 달력 모달에서도 빼꼼 고양이가 자연스럽게 보이고 클릭 말풍선 반응" (기본: 기본 크기 · '오늘 옆')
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

const ROOT = path.join(__dirname, '..', 'JISU');
const html = fs.readFileSync(path.join(ROOT, 'index.html'), 'utf8');
const sw = fs.readFileSync(path.join(ROOT, 'sw.js'), 'utf8');
const BUILD = (html.match(/<meta name="jisu-build" content="(\d{12})">/) || [])[1];
const sleep = ms => new Promise(r => setTimeout(r, ms));
const today = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Seoul', year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date());
const NOW = today.slice(5, 7) + '. ' + today.slice(8, 10) + '. 09:00';

/* 7구역 — 순서·에셋 매핑 (출고·입고·생산·포장2·포장3·피치·환경) */
const ZONES = [
  { key: 'outbound', shape: 'ob', asset: 'zone-outbound' },
  { key: 'inbound', shape: 'ib', asset: 'zone-inbound' },
  { key: 'production', shape: 'pr', asset: 'zone-production' },
  { key: 'packaging', shape: 'p2', asset: 'zone-packaging' },
  { key: 'packaging-d', shape: 'p3', asset: 'zone-packaging-d' },
  { key: 'pitch', shape: 'pt', asset: 'zone-pitch' },
  { key: 'environment', shape: 'ev', asset: 'zone-environment' }
];

/* VP8X 확장 헤더에서 캔버스 크기(24비트 LE, 값-1) 읽기 */
function webpSize(buf) {
  assert.equal(buf.slice(0, 4).toString(), 'RIFF', 'RIFF 가 아니다');
  assert.equal(buf.slice(8, 12).toString(), 'WEBP', 'WEBP 가 아니다');
  const fourcc = buf.slice(12, 16).toString();
  if (fourcc === 'VP8X') {
    return [buf.readUIntLE(24, 3) + 1, buf.readUIntLE(27, 3) + 1];
  }
  if (fourcc === 'VP8 ') {
    return [buf.readUInt16LE(26) & 0x3fff, buf.readUInt16LE(28) & 0x3fff];
  }
  throw new Error('지원하지 않는 WebP 청크: ' + fourcc);
}

const opened = [];
function softClose(w) {
  try { w.__jisuClosed = true; } catch (_) { }
  try { (w.__jisuTimers || new Set()).forEach(id => { try { w.clearTimeout(id); w.clearInterval(id); } catch (_) { } }); } catch (_) { }
  try { (w.__jisuTimers || new Set()).clear(); } catch (_) { }
}
if (typeof test.after === 'function') test.after(async () => {
  opened.forEach(softClose); await sleep(120);
  opened.forEach(w => quietWindow.stop(w)); await sleep(80);
  quietWindow.closeAll(); await sleep(80);
});

function seedItems() {
  return [
    { id: 'o', target: 'outbound', kind: 'instruction', text: '출고 RAS-2 10 TON', at: NOW, day: today, working: true, startedAt: NOW },
    { id: 'i', target: 'inbound', kind: 'instruction', text: '입고 SH 8 TON', at: NOW, day: today, urgent: true },
    { id: 'p', target: 'production-a', kind: 'instruction', text: '생산A 성형 20 TON', at: NOW, day: today },
    { id: 'k', target: 'packaging-d', kind: 'instruction', text: '3동 포장 12 TON', at: NOW, day: today, carryCount: 3, origDay: '2026-12-08' }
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
    'jisu-commands-v1': JSON.stringify(opt.items || seedItems()),
    'jisu-memos-v1': '[]', 'jisu-env-log-v1': '[]', 'jisu-env-v1': JSON.stringify({ ack: {} })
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
      w.confirm = () => true;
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
  await sleep(opt.wait || 1400);
  return { w: dom.window, dom, errors };
}

const rowOf = (w, k) => w.document.querySelector('#cmdList .hz-row[data-zone-goto="' + k + '"]');

/* ───────── 1. 에셋 — 7장 + 빼꼼 고양이(투명 WebP, 미리보기와 같은 원본 크기) ───────── */
test('① 7구역 캐릭터 WebP 7장(320×320) + 빼꼼 고양이(420×429) — 파일·크기·빌드 꼬리표', () => {
  assert.ok(BUILD, 'jisu-build 를 찾지 못했다');
  ZONES.forEach(z => {
    const fp = path.join(ROOT, 'assets', z.asset + '.webp');
    assert.ok(fs.existsSync(fp), 'assets/' + z.asset + '.webp 가 없다');
    const buf = fs.readFileSync(fp);
    assert.deepEqual(webpSize(buf), [320, 320], z.asset + '.webp 크기가 320×320 이 아니다');
    assert.ok(buf.length > 15000, z.asset + '.webp 가 너무 작다: ' + buf.length);
    const block = (html.match(new RegExp('ZONE_CHAR\\.' + z.shape + '=\\{[\\s\\S]*?\\};')) || [''])[0];
    if (z.shape === 'ev') {
      /* 2026-12-19 환경 캐릭터 이미지만 교체 — 이 에셋의 캐시 쿼리만 빌드 꼬리표보다 뒤(202612192230)로 올렸다 */
      const q = (block.match(/img:'\.\/assets\/zone-environment\.webp\?v=(\d{12})'/) || [])[1];
      assert.ok(q && q.length === 12 && Number(q) >= Number(BUILD), 'ZONE_CHAR.ev 캐시 쿼리가 빌드 꼬리표보다 뒤가 아니다: ' + q);
    } else {
      assert.ok(block.indexOf("img:'./assets/" + z.asset + ".webp?v=" + BUILD + "'") >= 0, 'ZONE_CHAR.' + z.shape + ' 가 ' + z.asset + '.webp(빌드 꼬리표)를 가리키지 않는다');
    }
  });
  const cat = fs.readFileSync(path.join(ROOT, 'assets', 'peeking-cat.webp'));
  assert.deepEqual(webpSize(cat), [420, 429], '빼꼼 고양이 원본 크기가 420×429 가 아니다');
  assert.ok(cat.length > 15000, '빼꼼 고양이 파일이 너무 작다');
  assert.match(html, new RegExp('id="czPeekCat" class="peeking-cat" src="\\./assets\\/peeking-cat\\.webp\\?v=' + BUILD + '"'), '빼꼼 고양이 <img>(빌드 꼬리표)가 없다');
  /* 옛 도형 몸통·눈·액세서리 조각이 소스에 남아 있지 않다 */
  assert.equal(/ZONE_CHAR\.\w+=\{[^}]*body:'/.test(html), false, '옛 SVG 몸통이 남아 있다');
  assert.equal(/ZONE_CHAR\.\w+=\{[^}]*acc:/.test(html), false, '옛 액세서리가 남아 있다');
  assert.equal(html.indexOf('zoneImgPatch('), -1, '옛 눈 패치(zoneImgPatch) 호출이 남아 있다');
});

/* ───────── 2. 모션 보존 — 기존 키프레임·규칙·줄 높이 그대로 ───────── */
test('② 기존 모션 100% 보존 — 깜빡임·통통·흔들림·기울임·김구름·땀·글로우·느낌표·숨쉬기 + 리그/줄 크기', () => {
  ['zcBlink', 'zcHappyHop', 'zcAngryShake', 'zcDetectTilt', 'zcSteamL', 'zcSteamR', 'zcGlowPulse', 'zcBangPop', 'zcSweatDrop', 'zcImgBreathe'].forEach(n => {
    assert.ok(html.indexOf('@keyframes ' + n + '{') >= 0, n + ' 키프레임이 사라졌다(모션 보존 위반)');
  });
  assert.match(html, /\.zc-svg\.mood-ok \.zc-rig\{[^}]*zcHappyHop/, 'ok 통통 규칙이 없다');
  assert.match(html, /\.zc-svg\.mood-angry \.zc-rig\{[^}]*zcAngryShake/, 'angry 흔들림 규칙이 없다');
  assert.match(html, /\.zc-svg\.mood-detect \.zc-rig\{[^}]*zcDetectTilt/, 'detect 기울임 규칙이 없다');
  assert.match(html, /\.zc-svg\.zc-has-img\.mood-calm \.zc-rig\{[^}]*zcImgBreathe/, 'calm 숨쉬기 규칙이 없다');
  assert.match(html, /\.zc-svg \.zc-steam-l\{[^}]*zcSteamL/, '김구름(왼쪽) 규칙이 없다');
  assert.match(html, /\.zc-svg \.zc-steam-r\{[^}]*zcSteamR/, '김구름(오른쪽) 규칙이 없다');
  assert.match(html, /\.zc-svg \.zc-sweat\{[^}]*zcSweatDrop/, '땀방울 규칙이 없다');
  assert.match(html, /\.zc-svg \.zc-glow\{[^}]*zcGlowPulse/, '긴급 글로우 규칙이 없다');
  assert.match(html, /\.zc-svg \.zc-bang\{[^}]*zcBangPop/, '느낌표 규칙이 없다');
  assert.match(html, /\.hz-row\.is-debate-speaking \.zc-svg \.zc-rig\{[^}]*zcHappyHop/, '말하는 중 통통 규칙이 없다');
  assert.match(html, /\.hz-char\{flex:0 0 auto;width:44px;height:44px;/, '캐릭터 자리(44px)가 바뀌었다');
  assert.match(html, /@media \(max-width:400px\)\{ \.hz-char\{width:40px;height:40px;\} \.hz-char svg\{width:40px;height:40px;\}/, '모바일 40px 규칙이 바뀌었다');
  assert.match(html, /\.hz-char svg\{display:block;width:44px;height:44px;overflow:visible;\}/, 'overflow:visible(김구름·느낌표 잘림 방지)이 없다');
  /* 모니터링 전용 규칙도 그대로 */
  assert.match(html, /\.hz-row\{[^}]*pointer-events:none/, '구역 줄 pointer-events:none 이 사라졌다');
  assert.match(html, /\.hz-debate-bubble\{/, '자율토론 말풍선 스타일이 사라졌다');
});

/* ───────── 3. zoneCharSvg — 7구역 × 5상태 모두 그림 1장 + 리그, 도형 눈/입/패치/액세서리 0 ───────── */
test('③ zoneCharSvg — 7구역 × 5상태 모두 <image> 1장 · zc-rig 1개 · 도형 눈/입/패치/액세서리 0', async () => {
  const p = await load();
  const w = p.w;
  try {
    assert.deepEqual(p.errors, [], p.errors.join(' | '));
    assert.equal(typeof w.jisuZoneCharSvg, 'function', 'window.jisuZoneCharSvg 노출이 없다');
    const box = w.document.createElement('div');
    w.document.body.appendChild(box);
    ['calm', 'ok', 'late', 'angry', 'detect'].forEach(mood => {
      ZONES.forEach(z => {
        box.innerHTML = w.jisuZoneCharSvg(z.shape, '', mood);
        const svg = box.querySelector('svg');
        const cls = svg.getAttribute('class');
        assert.ok(/(^| )zc-svg( |$)/.test(cls) && (' ' + cls + ' ').indexOf(' zc-has-img ') >= 0, z.shape + ' ' + mood + ' 그림 클래스가 없다: ' + cls);
        assert.ok((' ' + cls + ' ').indexOf(' mood-' + mood + ' ') >= 0, z.shape + ' ' + mood + ' mood 클래스가 다르다: ' + cls);
        assert.equal(svg.querySelectorAll('g.zc-rig').length, 1, z.shape + ' ' + mood + ' 리그가 하나가 아니다');
        const imgs = svg.querySelectorAll('g.zc-rig > g.zc-core image.zc-img');
        assert.equal(imgs.length, 1, z.shape + ' ' + mood + ' 그림 몸통이 한 장이 아니다');
        assert.match(imgs[0].getAttribute('href'), new RegExp('assets/' + z.asset + '\\.webp'), z.shape + ' 그림 경로가 다르다');
        assert.match(imgs[0].getAttribute('xlink:href'), new RegExp('assets/' + z.asset + '\\.webp'), z.shape + ' xlink:href 폴백이 없다');
        assert.equal(imgs[0].getAttribute('preserveAspectRatio'), 'xMidYMid meet', z.shape + ' 비율 유지가 아니다');
        assert.equal(svg.querySelectorAll('.zc-eye').length, 0, z.shape + ' ' + mood + ' 에 도형 눈이 덧그려졌다');
        assert.equal(svg.querySelectorAll('.zc-mouth').length, 0, z.shape + ' ' + mood + ' 에 입이 덧그려졌다');
        assert.equal(svg.querySelectorAll('.zc-img-face').length, 0, z.shape + ' ' + mood + ' 에 상태 표정이 덧그려졌다');
        assert.equal(svg.querySelectorAll('.zc-patch').length, 0, z.shape + ' ' + mood + ' 에 눈 패치가 얹혔다');
        assert.equal(svg.querySelectorAll('.zc-acc').length, 0, z.shape + ' ' + mood + ' 에 액세서리가 붙었다');
        /* 상태 효과는 그대로 — angry 김구름+번개 / late 땀방울 / detect 글로우+느낌표 */
        if (mood === 'angry') {
          assert.ok(svg.querySelector('.zc-steam-l') && svg.querySelector('.zc-steam-r'), z.shape + ' angry 김구름이 없다');
          assert.ok(svg.innerHTML.indexOf('M31.5 1.5 L33.5 3.8 L35.8 1.8') >= 0, z.shape + ' angry 번개가 없다');
        }
        if (mood === 'late') assert.ok(svg.querySelector('.zc-sweat'), z.shape + ' late 땀방울이 없다');
        if (mood === 'detect') assert.ok(svg.querySelector('.zc-glow') && svg.querySelector('.zc-bang'), z.shape + ' detect 글로우·느낌표가 없다');
      });
    });
  } finally { softClose(w); }
});

/* ───────── 4. 실제 HOME 7줄 — 그림·mood·리그가 실제 화면에서 그대로 ───────── */
test('④ HOME 7줄 — 3/7 경고 상태에서 7줄 모두 그림 캐릭터, 상태별 리그 클래스 유지', async () => {
  const p = await load();
  const w = p.w;
  try {
    assert.deepEqual(p.errors, [], p.errors.join(' | '));
    const rows = [...w.document.querySelectorAll('#cmdList .hz-row')];
    assert.equal(rows.length, 7, '구역 줄이 7개가 아니다: ' + rows.length);
    assert.deepEqual(rows.map(r => r.getAttribute('data-zone-goto')), ZONES.map(z => z.key), '구역 순서가 다르다');
    const moods = {};
    rows.forEach(r => {
      const key = r.getAttribute('data-zone-goto');
      const z = ZONES.find(x => x.key === key);
      const mood = w.jisuGetZoneAlertInfo(key).mood;
      moods[key] = mood;
      const svg = r.querySelector('.hz-char svg');
      assert.ok(svg, key + ' 줄에 캐릭터가 없다');
      assert.equal(svg.querySelectorAll('image.zc-img').length, 1, key + ' 줄 그림이 한 장이 아니다');
      assert.match(svg.querySelector('image.zc-img').getAttribute('href'), new RegExp(z.asset + '\\.webp'), key + ' 줄 그림 경로가 다르다');
      assert.ok((' ' + svg.getAttribute('class') + ' ').indexOf(' mood-' + mood + ' ') >= 0, key + ' 줄 mood 클래스가 다르다');
      assert.equal(svg.querySelectorAll('.zc-eye').length, 0, key + ' 줄에 도형 눈이 덧그려졌다');
      const rig = svg.querySelector('.zc-rig');
      assert.ok(rig, key + ' 줄 리그가 없다');
      /* 말하는 중 통통 — 이미지 캐릭터도 같은 리그라 함께 움직인다(규칙이 실제로 걸리는지) */
      if (key === 'pitch') r.classList.add('is-debate-speaking');
    });
    const pitchRig = rowOf(w, 'pitch').querySelector('.zc-rig');
    assert.match(pitchRig.getAttribute('class') || '', /zc-rig/, '피치 리그 클래스가 없다');
    assert.deepEqual(moods, { outbound: 'ok', inbound: 'detect', production: 'late', packaging: 'calm', 'packaging-d': 'angry', pitch: 'calm', environment: 'calm' },
      '시드 데이터의 mood 계산이 다르다: ' + JSON.stringify(moods));
  } finally { softClose(w); }
});

/* ───────── 5. 빼꼼 고양이 — 마크업·배치 CSS·클릭 반응·PC/모바일 이동 ───────── */
test('⑤ 빼꼼 고양이 — 모바일 90px 우측 14px(일괄등록 위) · PC 88px(입력칸 위) · catBob + 말풍선 + 이동 스크립트', () => {
  /* ① 마크업 — 한 마리를 두 자리(모바일 배너 / PC 입력칸) 사이로 옮겨 붙인다 */
  assert.match(html, /<div id="czMobileBatchBar">\s*<div id="czPeekCatWrap">\s*<div class="cat-tip" id="czPeekCatTip" role="status" aria-live="polite">사진 올리면 날짜별로 바로 등록해줄게!<\/div>/, '모바일 배너 안 고양이 마크업(말풍선 기본 문구)이 없다');
  assert.match(html, /<div id="czPeekCatPcAnchor" class="cz-text-anchor">\s*<textarea id="czText"/, 'PC 입력칸 앵커(.cz-text-anchor)가 없다');
  assert.match(html, /<div class="cz-add"><div id="czPeekCatPcAnchor"/, 'PC 앵커가 입력칸(.cz-add) 안에 없다');
  /* ② CSS — 미리보기 기본값 그대로 */
  assert.match(html, /\.peeking-cat\{\s*position:absolute; right:14px; bottom:calc\(100% - 20px\);\s*width:90px;/, '모바일 고양이 90px·우측 14px·발 20px 규칙이 다르다');
  assert.match(html, /\.peeking-cat\.peek-anim\{animation:catBob \.55s ease;\}/, 'peek-anim(catBob) 규칙이 없다');
  assert.match(html, /@keyframes catBob\{/, 'catBob 키프레임이 없다');
  assert.match(html, /#czMobileBatchBar\{padding-top:72px;\}/, '모바일 배너가 고양이 자리(72px)를 비워 두지 않는다');
  assert.match(html, /#czPeekCatPcAnchor \.peeking-cat\{width:88px; bottom:calc\(100% - 19px\);\}/, 'PC 고양이 88px·발 19px 규칙이 없다');
  assert.match(html, /@media\(min-width:721px\)\{\s*#czSingleView \.cz-head\{padding-right:104px;\}/, 'PC 제목 자리(padding-right 104px)를 비우지 않는다');
  assert.match(html, /\.cat-tip\{[^}]*opacity:0;[^}]*transition:opacity \.2s ease/, '말풍선 기본 숨김/전이 규칙이 없다');
  assert.match(html, /\.cat-tip\.show\{opacity:1; transform:translateY\(0\);\}/, '말풍선 표시(.show) 규칙이 없다');
  /* ③ 스크립트 — 화면 폭에 따라 옮겨 붙이고, 누르면 catBob + 말풍선 2.2초 */
  assert.match(html, /function mountPeekCat\(\)\{/, 'mountPeekCat() 이 없다');
  assert.match(html, /const a=mq\.matches\?mobAnchor:pcAnchor;/, '모바일/PC 앵커 선택 로직이 없다');
  assert.match(html, /a\.appendChild\(tip\); a\.appendChild\(cat\);/, '고양이·말풍선을 앵커로 옮겨 붙이지 않는다');
  assert.match(html, /mq\.addEventListener\?mq\.addEventListener\.bind\(mq,'change'\):mq\.addListener\.bind\(mq\)/, '화면 폭 변경(resize) 대응이 없다');
  assert.match(html, /cat\.classList\.remove\('peek-anim'\); void cat\.offsetWidth; cat\.classList\.add\('peek-anim'\);/, '클릭 시 catBob 재시작 로직이 없다');
  assert.match(html, /tm=setTimeout\(\(\)=>tip\.classList\.remove\('show'\),2200\);/, '말풍선 2.2초 자동 닫기가 없다');
  assert.match(html, /'사진 올리면 날짜별로 바로 등록해줄게!'/, '말풍선 문구가 없다');
  assert.match(html, /'일괄등록 누르면 지시서 자동 추출 완료!'/, '말풍선 두 번째 문구가 없다');
});

/* ───────── 6. jsdom — 달력 창에서 고양이가 실제 DOM 에 붙고, 클릭하면 말풍선이 뜬다 ───────── */
test('⑥ 달력 창 고양이 — DOM 부착·클릭 시 말풍선 표시·2.2초 뒤 숨김(PC 앵커)', async () => {
  const p = await load();
  const w = p.w;
  try {
    assert.deepEqual(p.errors, [], p.errors.join(' | '));
    const cat = w.document.getElementById('czPeekCat');
    const tip = w.document.getElementById('czPeekCatTip');
    assert.ok(cat, '#czPeekCat 이 없다');
    assert.ok(tip, '#czPeekCatTip 이 없다');
    /* jsdom 기본 matchMedia.matches=false → PC 앵커(입력칸 위)로 옮겨 붙는다 */
    assert.equal(cat.parentElement.id, 'czPeekCatPcAnchor', 'PC 에서 고양이가 입력칸 앵커에 붙지 않았다: ' + (cat.parentElement && cat.parentElement.id));
    assert.equal(tip.parentElement.id, 'czPeekCatPcAnchor', 'PC 에서 말풍선이 입력칸 앵커에 붙지 않았다');
    assert.equal(w.document.querySelectorAll('#czPeekCatPcAnchor img#czPeekCat').length, 1, '고양이가 두 마리 이상이다');
    cat.dispatchEvent(new w.MouseEvent('click', { bubbles: true, cancelable: true }));
    assert.ok(cat.classList.contains('peek-anim'), '클릭해도 peek-anim 이 붙지 않는다');
    assert.ok(tip.classList.contains('show'), '클릭해도 말풍선이 뜨지 않는다');
    assert.match(tip.textContent, /사진 올리면 날짜별로 바로 등록해줄게|일괄등록 누르면 지시서 자동 추출 완료|오늘 스케줄 놓친 거 없나/, '말풍선 문구가 미리보기와 다르다: ' + tip.textContent);
    await sleep(2400);
    assert.equal(tip.classList.contains('show'), false, '2.2초 뒤에도 말풍선이 사라지지 않는다');
  } finally { softClose(w); }
});
