// 실행: node --test tests/pwa-install-20261204.test.js
// 2026-12-04 수뽕 님 — "큐알찍을때 앱설치버튼 뜨게해서 설치하게하고 아이폰은 안내 카드 만들어서 보여주면될듯"
//   · QR 로 연 관리자 화면 + 모든 ?zone= 작업자 화면에서 (standalone 설치본·?kiosk=1 키오스크 제외)
//     안드로이드·PC 크롬 = [📱 앱 설치] 버튼(beforeinstallprompt → prompt()), 아이폰 = 3단계 안내 카드
//   · ✕ 닫으면 이 기기에서 오늘 하루 다시 안 뜬다 (localStorage · KST 날짜)
//   · 운영 DB·푸시에 아무것도 쓰지 않는다 — 이 테스트도 네트워크를 쓰지 않는다(jsdom + 가짜 이벤트).
const fs = require('fs');
const path = require('path');
const assert = require('assert/strict');
const { test } = require('node:test');
const { JSDOM, VirtualConsole } = require('jsdom');

const ROOT = path.join(__dirname, '..');
const FILE = process.argv[2] && !process.argv[2].endsWith('.test.js') ? process.argv[2] : path.join(ROOT, 'JISU', 'index.html');
const html = fs.readFileSync(FILE, 'utf8');
const ZONES = ['outbound', 'inbound', 'pitch', 'packaging', 'packaging-d', 'environment',
  'production-a', 'production-b', 'production-c', 'production-d', 'production-e', 'production-f', 'production-g', 'production-h'];
const DISMISS_KEY = 'jisu-pwa-install-dismiss-v1';
const kstToday = () => new Date(Date.now() + 9 * 3600e3).toISOString().slice(0, 10);

/* ── 1. 정적 검사: 마크업·스크립트·매니페스트 ─────────────────────────────── */
test('설치 신호는 화면 스크립트보다 먼저 잡는다 (beforeinstallprompt · preventDefault)', () => {
  const head = html.slice(0, html.indexOf('</head>'));
  assert.match(head, /addEventListener\('beforeinstallprompt'/, 'beforeinstallprompt 를 잡는 스크립트가 <head> 에 없다');
  assert.match(head, /__jisuDeferredPrompt/, '설치 이벤트를 담아 둘 자리(window.__jisuDeferredPrompt)가 없다');
  assert.match(head, /e\.preventDefault\(\)/, 'preventDefault 가 없으면 크롬 기본 미니 배너와 겹친다');
  assert.match(head, /__jisuPwaWant/, '알림 알약 자리 계산용 플래그(__jisuPwaWant)가 없다');
});

test('배너 공용 스크립트 — 관리자·전 구역 공통, 키오스크·설치본·오늘 닫음 제외', () => {
  const script = html.match(/<script id="jisu-pwa-install">([\s\S]*?)<\/script>/);
  assert.ok(script, '#jisu-pwa-install 공용 스크립트가 없다');
  const js = script[1];
  assert.match(js, /jisuPwaInstallReady/, '중복 실행 방지 플래그가 없다');
  assert.match(js, /function isKiosk\(\)/, '키오스크 판정이 없다');
  assert.match(js, /kiosk=1/, '?kiosk=1 을 판정하지 않는다');
  assert.match(js, /display-mode: standalone/, 'standalone(설치본) 판정이 없다');
  assert.match(js, /navigator\.standalone/, '아이폰 홈 화면 앱(navigator.standalone) 판정이 없다');
  assert.match(js, new RegExp(DISMISS_KEY), '오늘 하루 닫기 저장 키가 없다');
  assert.match(js, /localStorage\.setItem\(DISMISS_KEY,kstToday\(\)\)/, '닫을 때 날짜를 저장하지 않는다');
  /* 안드로이드 · PC */
  assert.match(js, /📱 앱 설치/, '[📱 앱 설치] 버튼 문구가 없다');
  assert.match(js, /e\.prompt\(\)/, '버튼을 눌러도 설치 창(prompt())을 열지 않는다');
  assert.match(js, /앱 설치 \/ 홈 화면에 추가/, 'beforeinstallprompt 가 없을 때 브라우저 메뉴(⋮) 안내가 없다');
  assert.match(js, /이미 설치되어 있거나, 브라우저 메뉴\(⋮\)에서 추가해 주세요/, '설치 신호가 없을 때의 안내 문구(이미 설치·메뉴에서 추가)가 없다');
  assert.doesNotMatch(js, /설치 버튼을 준비하고 있어요/, '「설치 버튼을 준비하고 있어요」 문구가 남아 있다(기다리다 헷갈린다)');
  assert.match(js, /앱 안 브라우저/, '카톡·네이버 앱 브라우저 안내가 없다');
  assert.match(js, /KAKAOTALK/, '카카오톡 인앱 브라우저 판정이 없다');
  assert.match(js, /NAVER\\\(inapp/, '네이버 인앱 브라우저 판정이 없다');
  /* 아이폰 */
  assert.match(js, /iPad\|iPhone\|iPod/, 'iOS 판정(iPhone|iPad|iPod)이 없다');
  assert.match(js, /MacIntel.*maxTouchPoints/, '아이패드(맥인텔+터치) 판정이 없다');
  assert.match(js, /📱 아이폰 앱 설치 안내/, '아이폰 안내 카드 제목이 없다');
  assert.match(js, /Safari\(사파리\)로 열기/, '1단계 Safari 안내가 없다');
  assert.match(js, /카톡·네이버 앱 안에서는 안 돼요/, '1단계 보충 설명이 없다');
  assert.match(js, /공유\(□↑\)/, '2단계 공유 버튼 안내가 없다');
  assert.match(js, /홈 화면에 추가/, '3단계 홈 화면에 추가 안내가 없다');
  /* 2027-01-02 감사 P1-2 — z-index 계층 정리: #jgGate(2147483300) > .tbm-pad(2147483260) >
     #jisuShiftMgrModal(2147483240) > #jisuWarehouse3dModal(2147483220) > #jisuPwaBanner(2147483180)
     (미인증 상태에서 게이트 위를 배너가 가리지 않게 게이트 아래로 내렸다) */
  const z = Number((js.match(/z-index:(\d+)/) || [])[1]);
  assert.equal(z, 2147483180, '배너 z-index 가 2027-01-02 계층(2147483180)과 다르다: ' + z);
  assert.ok(z < 2147483300, '배너 z-index 가 로그인 게이트(2147483300) 아래여야 한다: ' + z);
});

test('구역 QR 은 구역별 실제 매니페스트를 가리킨다 (data: URI 는 설치 대상이 아니다)', () => {
  assert.doesNotMatch(html, /data:application\/manifest\+json/, 'data: URI 매니페스트가 남아 있다(크롬이 설치 대상으로 보지 않는다)');
  assert.match(html, /manifest-outbound\.webmanifest/, '출고는 기존 매니페스트(설치 정체성 유지)를 쓰지 않는다');
  assert.match(html, /'\.\/manifest-zone-'\+z\+'\.webmanifest/, '구역별 매니페스트 경로가 없다');
  for (const z of ZONES) {
    if (z === 'outbound') continue;
    const p = path.join(ROOT, 'JISU', 'manifest-zone-' + z + '.webmanifest');
    assert.ok(fs.existsSync(p), z + ' 매니페스트 파일이 없다');
    const m = JSON.parse(fs.readFileSync(p, 'utf8'));
    assert.equal(m.start_url, './?zone=' + z, z + ' start_url 이 그 구역이 아니다');
    assert.equal(m.id, '/POSCO-M/JISU/?zone=' + z, z + ' id 가 그 구역이 아니다');
    assert.equal(m.scope, '/POSCO-M/JISU/', z + ' scope 가 대시보드 밖이다');
    assert.equal(m.display, 'standalone', z + ' display 가 standalone 이 아니다');
    assert.equal(m.icons.length, 2, z + ' 아이콘(192·512)이 없다');
  }
  const ob = JSON.parse(fs.readFileSync(path.join(ROOT, 'JISU', 'manifest-outbound.webmanifest'), 'utf8'));
  /* 2026-12-19 P1-4: 출고 매니페스트도 상대경로 id·scope 로 통일 — 매니페스트 URL 로 해석한 값이
     기존 절대경로와 같아야 이미 설치한 앱의 정체성이 유지된다 */
  const obBase = 'https://coarfamily-cyber.github.io/POSCO-M/JISU/manifest-outbound.webmanifest';
  const obId = new URL(ob.id, obBase);
  assert.equal(obId.pathname + obId.search, '/POSCO-M/JISU/?zone=outbound', '출고 매니페스트 id 가 바뀌었다(이미 설치한 앱이 중복 생성된다)');
  const obStart = new URL(ob.start_url, obBase);
  assert.equal(obStart.pathname + obStart.search, '/POSCO-M/JISU/?zone=outbound', '출고 start_url 이 출고 화면이 아니다');
  assert.equal(new URL(ob.scope, obBase).pathname, '/POSCO-M/JISU/', '출고 scope 가 대시보드 밖이다');
  assert.equal(ob.theme_color, '#102248', '출고 theme_color 가 나머지 14종과 다르다');
  assert.equal(ob.background_color, '#f6f5f2', '출고 background_color 가 오프화이트가 아니다');
  const mf = JSON.parse(fs.readFileSync(path.join(ROOT, 'JISU', 'manifest.webmanifest'), 'utf8'));
  assert.equal(new URL(mf.id, 'https://coarfamily-cyber.github.io/POSCO-M/JISU/manifest.webmanifest').pathname, '/POSCO-M/JISU/', '통합 매니페스트 id 가 없거나 대시보드 루트가 아니다');
});

/* ── 2. 동작 검사: jsdom 에서 실제로 배너를 띄워 본다 ─────────────────────── */
const UA_ANDROID = 'Mozilla/5.0 (Linux; Android 14; SM-S918N) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Mobile Safari/537.36';
const UA_IOS = 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_1 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.1 Mobile/15E148 Safari/604.1';

function load({ search = '', ua = UA_ANDROID, seed = {} } = {}) {
  const errors = [];
  const vc = new VirtualConsole();
  const envOnly = m => /Not implemented: HTMLCanvasElement\.prototype\.getContext|css parsing/i.test(m);
  vc.on('jsdomError', e => { const m = String(e.message || e); if (!envOnly(m)) errors.push('jsdom: ' + m.slice(0, 160)); });
  vc.on('error', (...a) => errors.push('error: ' + a.map(String).join(' ').slice(0, 160)));
  const dom = new JSDOM(html, {
    url: 'https://jisu.test/POSCO-M/JISU/index.html' + search,
    runScripts: 'dangerously', pretendToBeVisual: true, virtualConsole: vc,
    beforeParse(w) {
      Object.defineProperty(w.navigator, 'userAgent', { value: ua, configurable: true });
      w.fetch = () => Promise.resolve({ ok: true, json: () => Promise.resolve({}), text: () => Promise.resolve('') });
      w.alert = () => { }; w.confirm = () => true;
      w.matchMedia = q => ({ matches: false, media: q, addListener() { }, removeListener() { }, addEventListener() { }, removeEventListener() { } });
      w.ResizeObserver = w.ResizeObserver || class { observe() { } unobserve() { } disconnect() { } };
      w.IntersectionObserver = w.IntersectionObserver || class { observe() { } unobserve() { } disconnect() { } };
      w.scrollTo = () => { };
      Object.entries(seed).forEach(([k, v]) => w.localStorage.setItem(k, v));
    }
  });
  return { dom };
}

const wait = ms => new Promise(r => setTimeout(r, ms));

test('안드로이드: beforeinstallprompt 를 받으면 [📱 앱 설치] 가 뜨고, 누르면 prompt() 가 열린다', async () => {
  const { dom } = load({ search: '?zone=inbound' });
  await wait(900);
  const w = dom.window, d = w.document;
  const bar = d.getElementById('jisuPwaBanner');
  assert.ok(bar, '?zone=inbound 에서 설치 배너가 없다');
  assert.equal(d.getElementById('jisuPwaSteps'), null, '안드로이드인데 아이폰 안내 단계가 나온다');
  const btn = d.getElementById('jisuPwaBtn');
  assert.ok(btn, '[📱 앱 설치] 버튼이 없다');
  assert.equal(btn.style.display, 'none', '설치 신호 전에는 버튼을 내려 둬야 한다');

  /* 크롬의 beforeinstallprompt 를 흉내낸다 */
  let prompted = 0;
  const ev = new w.Event('beforeinstallprompt');
  ev.prompt = () => { prompted++; };
  ev.userChoice = Promise.resolve({ outcome: 'accepted' });
  w.dispatchEvent(ev);
  await wait(60);
  assert.equal(btn.style.display, 'block', '설치 신호를 받은 뒤에도 버튼이 보이지 않는다');
  btn.click();
  await wait(80);
  assert.equal(prompted, 1, '버튼을 눌러도 prompt() 가 불리지 않는다');
  assert.equal(d.getElementById('jisuPwaBanner'), null, '설치를 수락했는데 배너가 남아 있다');
  assert.equal(w.localStorage.getItem(DISMISS_KEY), kstToday(), '설치 뒤 오늘 하루 안 뜨게 기록하지 않았다');
  dom.window.close();
});

test('아이폰: 설치 버튼 대신 3단계 안내 카드가 뜬다', async () => {
  const { dom } = load({ search: '?zone=inbound', ua: UA_IOS });
  await wait(900);
  const d = dom.window.document;
  const bar = d.getElementById('jisuPwaBanner');
  assert.ok(bar, '아이폰에서 설치 안내 카드가 없다');
  assert.equal(bar.querySelector('.jp-title').textContent, '📱 아이폰 앱 설치 안내', '카드 제목이 다르다');
  assert.equal(d.getElementById('jisuPwaBtn'), null, '아이폰에 원클릭 설치 버튼이 있다(애플 정책상 동작하지 않는다)');
  const steps = [...bar.querySelectorAll('#jisuPwaSteps li')].map(li => li.textContent.replace(/\s+/g, ' ').trim());
  assert.equal(steps.length, 3, '안내 단계가 3개가 아니다');
  assert.match(steps[0], /Safari\(사파리\)로 열기/);
  assert.match(steps[1], /공유\(□↑\)/);
  assert.match(steps[2], /홈 화면에 추가/);
  assert.ok(d.getElementById('jisuPwaClose'), '아이폰 카드에 닫기(✕) 버튼이 없다');
  dom.window.close();
});

test('관리자 화면(zone 없음)에도 배너가 뜨고, ✕ 를 누르면 오늘은 다시 안 뜬다', async () => {
  const { dom } = load({ search: '' });
  await wait(900);
  const w = dom.window, d = w.document;
  const bar = d.getElementById('jisuPwaBanner');
  assert.ok(bar, '관리자 화면에 설치 배너가 없다');
  assert.match(bar.querySelector('.jp-title').textContent, /지수 대시보드 앱 설치/);
  d.getElementById('jisuPwaClose').click();
  assert.equal(d.getElementById('jisuPwaBanner'), null, '✕ 를 눌러도 배너가 사라지지 않는다');
  assert.equal(w.localStorage.getItem(DISMISS_KEY), kstToday(), '✕ 날짜를 저장하지 않는다');
  dom.window.close();

  /* 같은 날 다시 열면 안 뜬다 */
  const again = load({ search: '', seed: { [DISMISS_KEY]: kstToday() } });
  await wait(900);
  assert.equal(again.dom.window.document.getElementById('jisuPwaBanner'), null, '오늘 닫았는데 다시 떴다');
  again.dom.window.close();
});

test('키오스크(?kiosk=1)·이미 설치된 standalone 에서는 배너가 없다', async () => {
  const kiosk = load({ search: '?kiosk=1' });
  await wait(900);
  assert.equal(kiosk.dom.window.document.getElementById('jisuPwaBanner'), null, '키오스크에 배너가 떴다');
  kiosk.dom.window.close();

  const standalone = load({ search: '?zone=inbound' });
  await wait(900);
  const w = standalone.dom.window;
  /* 설치본(홈 화면 앱)으로 다시 열린 상황을 흉내낸다 */
  w.document.getElementById('jisuPwaBanner').remove();
  w.__jisuPwaInstallReady = false;
  Object.defineProperty(w.navigator, 'standalone', { value: true, configurable: true });
  w.document.dispatchEvent(new w.Event('DOMContentLoaded'));
  await wait(200);
  assert.equal(w.document.getElementById('jisuPwaBanner'), null, 'standalone 인데 배너가 다시 떴다');
  standalone.dom.window.close();
});

test('작업자 화면: 배너는 카드 흐름 안에 있어 특이사항 입력·전송 버튼을 덮지 않는다', async () => {
  const { dom } = load({ search: '?zone=inbound' });
  await wait(900);
  const d = dom.window.document;
  const bar = d.getElementById('jisuPwaBanner');
  const card = d.querySelector('.hotspot-wrapper.is-worker-zone');
  assert.ok(bar && card, '배너나 작업자 카드가 없다');
  assert.equal(bar.parentNode, card.parentNode, '배너가 작업자 카드와 같은 흐름에 있지 않다(고정 배너는 내용을 덮는다)');
  assert.ok(bar.classList.contains('jp-inflow'), '작업자 화면 배너에 흐름 배치 클래스(jp-inflow)가 없다');
  const css = [...d.styleSheets].flatMap(s => { try { return [...s.cssRules]; } catch (e) { return []; } }).map(r => r.cssText).join('\n');
  assert.match(css, /#jisuPwaBanner\.jp-inflow\s*\{[^}]*position:\s*relative/, '흐름 배치(position:relative) 규칙이 없다');
  assert.doesNotMatch(css, /#jisuPwaBanner\.jp-inflow\s*\{[^}]*position:\s*fixed/, '작업자 배너가 화면에 고정된다(내용을 덮는다)');
  assert.match(d.body.className, /jisu-pwa-on/, 'body 에 배너 표시 클래스가 없다');
  dom.window.close();
});
