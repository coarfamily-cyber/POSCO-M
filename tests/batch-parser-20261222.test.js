// 실행: NODE_PATH=node_modules node --test --test-force-exit tests/batch-parser-20261222.test.js
// 2026-12-22 수뽕 님 추가 패치 zip `work/posco-patch-20261222/JISU/index.html` — 일괄등록 파서 4가지 개선 검증.
//  ① parseBatch ignoreRes 확장 — 카톡 시스템 문구 '…을 보냈습니다' · 단독 시각(오전/오후 h:mm) · 읽음/안읽음 표시 무시
//  ② parseKoreanDate m2 오른쪽 경계에 '(' '[' 허용 — 12/23(수) · 12/23[긴급] 도 날짜로 인식
//  ③ localBatchItems 기간 범위 줄 앞 구두점 정리(rawLine 재할당) · ①-⑳ 글머리/[긴급] ① · 날짜 뒤 (수) 요일 괄호 정리
//  ④ localBatchItems 파렛트 환산 소수 대수 지원 — 432 EA -> 1.5대 (288 EA -> 1대 유지)
// jsdom + 가짜 Firebase + fetch 스텁. 운영 DB·Gemini·Web Push·ntfy 로 나가지 않는다.
'use strict';
const fs = require('fs');
const path = require('path');
const assert = require('assert/strict');
const { test, after } = require('node:test');
const { JSDOM, VirtualConsole, ResourceLoader } = require('jsdom');
const quietWindow = require('./integration/quiet-window');
const { makeFakeFirebase } = require('./integration/fakefb');
const fidb = require('fake-indexeddb');

const ROOT = path.join(__dirname, '..');
const html = fs.readFileSync(path.join(ROOT, 'JISU', 'index.html'), 'utf8');
const sleep = ms => new Promise(r => setTimeout(r, ms));
const KST = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Seoul', year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date());
const YR = Number(KST.slice(0, 4));
const plain = v => JSON.parse(JSON.stringify(v));

class LocalLoader extends ResourceLoader {
  fetch(url) {
    try {
      const m = /\/POSCO-M\/JISU\/([\w.\-]+\.js)(?:\?.*)?$/.exec(String(url));
      if (m) return Promise.resolve(fs.readFileSync(path.join(ROOT, 'JISU', m[1])));
    } catch (_) { }
    return Promise.resolve(Buffer.from(''));
  }
}

const opened = [];
let shared = null;
async function load() {
  if (shared) return shared;
  const errors = [];
  const vc = new VirtualConsole();
  const envOnly = m => /Not implemented: (HTMLCanvasElement\.prototype\.getContext|window\.scrollTo|navigation)/.test(m);
  vc.on('jsdomError', e => { const m = String(e.message || e); if (!envOnly(m)) errors.push('jsdom: ' + m.slice(0, 200)); });
  vc.on('error', (...a) => { const m = a.map(String).join(' '); if (!envOnly(m)) errors.push('error: ' + m.slice(0, 200)); });
  const fake = makeFakeFirebase();
  const dom = new JSDOM(html, {
    url: 'https://jisu.test/POSCO-M/JISU/index.html', runScripts: 'dangerously', pretendToBeVisual: true, virtualConsole: vc,
    resources: new LocalLoader(),
    beforeParse(w) {
      quietWindow.install(w);
      w.firebase = fake.firebase; w.indexedDB = fidb.indexedDB;
      ['IDBKeyRange', 'IDBObjectStore', 'IDBIndex', 'IDBCursor', 'IDBCursorWithValue', 'IDBDatabase', 'IDBTransaction', 'IDBRequest', 'IDBOpenDBRequest', 'IDBFactory', 'IDBVersionChangeEvent'].forEach(n => { if (fidb[n]) w[n] = fidb[n]; });
      w.alert = () => { }; w.confirm = () => true;
      w.matchMedia = w.matchMedia || (() => ({ matches: false, addListener() { }, removeListener() { }, addEventListener() { }, removeEventListener() { }, dispatchEvent() { return false; } }));
      w.ResizeObserver = w.ResizeObserver || class { observe() { } unobserve() { } disconnect() { } };
      w.IntersectionObserver = w.IntersectionObserver || class { observe() { } unobserve() { } disconnect() { } };
      w.scrollTo = () => { };
      w.URL.createObjectURL = () => 'blob:fake'; w.URL.revokeObjectURL = () => { };
      w.__netCalls = [];
      w.fetch = (u) => {
        const s = String(u);
        if (/\/api\/session$/.test(s)) return Promise.resolve({ ok: true, status: 200, json: () => Promise.resolve({ ok: true, mode: 'admin', uid: 'admin:JISU', role: 'admin', token: 'h.p.s' }) });
        w.__netCalls.push(s);
        return Promise.resolve({ ok: false, status: 429, json: () => Promise.resolve({ error: { message: 'quota exceeded' } }) });
      };
      w.XMLHttpRequest = class { open() { } send() { } setRequestHeader() { } addEventListener() { } };
      w.localStorage.setItem('jisu-admin-session-v1', JSON.stringify({ role: 'admin', id: '7777', sid: 'bp-20261222-test', device: 'desktop', at: Date.now() }));
    }
  });
  await sleep(2200);
  shared = { w: dom.window, dom, errors };
  opened.push(shared);
  return shared;
}
after(async () => {
  opened.forEach(p => { try { p.w.__jisuClosed = true; } catch (_) { } quietWindow.stop(p.w); });
  await sleep(400);
});

const L = w => (t, d) => plain(w.jisuQuotaShield.localBatchItems(t, d || 'inbound'));
const P = w => (t, d) => plain(w.jisuBatchApi.parse(t, d || 'inbound')).map(g => ({
  date: g.date,
  items: (g.items || []).map(i => ({ target: i.target, kind: i.kind, text: i.text, urgent: !!i.urgent, tonText: i.tonText }))
}));
function assertNoNet(w) {
  const bad = w.__netCalls.filter(u => /firebaseio|ntfy|api\/push/.test(u));
  assert.equal(bad.length, 0, '운영 DB·푸시로 나갔다: ' + JSON.stringify(bad.slice(0, 2)));
}

/* ─────────────── ① 소스 사양 — 이번 패치 4곳 + 기존 영역 보존 ─────────────── */
test('① 소스 사양 — 카톡 시스템 문구·단독 시각·읽음 무시, m2 경계 확장, 기간 범위 구두점·①·[긴급]①·(수) 정리, 파렛트 소수 대수 환산', () => {
  const must = [
    [String.raw`/^(?:사진|동영상|이모티콘|음성메시지|보이스톡|페이스톡|라이브톡|파일|지도|연락처|샵검색|카카오톡\s*프로필|삭제된\s*메시지(?:입니다)?|메시지가\s*삭제되었습니다)(?:[을를]\s*보냈습니다)?[.!~]*$/`, '카톡 보냈습니다 시스템 문구'],
    [String.raw`/^(?:오전|오후)\s*\d{1,2}:\d{2}$/`, '단독 시각(오전/오후 h:mm) 무시'],
    [String.raw`/^(?:안)?읽음\s*\d+$/`, '읽음/안읽음 표시 무시'],
    [String.raw`var m2 = s.match(/(?:^|[\s(\[])(\d{1,2})(?:[./월]\s*|월)(\d{1,2})일?(?:$|[\s()\]\[,~-])/);`, 'parseKoreanDate m2 오른쪽 경계에 ( [ 허용'],
    [String.raw`.replace(/^[\s,·:：\-]+/, '').trim();`, '기간 범위 제거 후 앞 구두점 정리'],
    [String.raw`rawLine = strippedRange;`, '기간 범위 뒤 본문을 rawLine 으로 재할당'],
    [String.raw`.replace(/^(?:[•\-*▪▫◆①-⑳]+|\d+[.)])\s*/, '')`, '①-⑳ 글머리 제거'],
    [String.raw`.replace(/^(?:(?:\[\s*긴급\s*\]|\(\s*긴급\s*\)|【\s*긴급\s*】)\s*)[①-⑳]+\s*/, '[긴급] ')`, '[긴급] ① 접두사 정리'],
    [String.raw`\d{1,2}\s*[./월]\s*\d{1,2}일?(?:\s*\([일월화수목금토](?:요일)?\))?)\s+/, '')`, '날짜 뒤 (수)·(수요일) 괄호 정리'],
    [String.raw`var d = Math.round((n / 288) * 100) / 100;`, '파렛트 소수 대수 계산(소수 2자리)'],
    [String.raw`return (d > 0) ? (pw + ' ' + d + '대') : m;`, '파렛트 432 EA -> 1.5대 환산'],
  ];
  must.forEach(([needle, name]) => assert.ok(html.includes(needle), name + ' 이(가) 없다: ' + needle.slice(0, 90)));
  /* 보존 — 12-21 패치·기존 영역 */
  ['2026-12-21 / 2026-12-26 — 카카오톡 시스템 문구', '2026-12-18/21 자가검증 보완', '2026-12-20: 기간 범위 헤더 전개',
    'function parseKoreanDate(text, fallbackYmd){', 'function localBatchItems(rawText, defaultTargetOpt){',
    'function parseBatch(text,defTarget){', 'window.jisuBatchApi', 'window.jisuQuotaShield'].forEach(s => {
    assert.ok(html.includes(s), '기존 패치 영역이 사라졌다: ' + s);
  });
});

/* ─────────────── ② 런타임 — 카톡 시스템 문구·시각·읽음 표시 무시 (parseBatch) ─────────────── */
test('② 런타임 — "사진을 보냈습니다"·"오후 2:10"·"읽음 3"·"안읽음 12" 등은 작업 카드가 되지 않는다', async () => {
  const { w, errors } = await load();
  assert.deepEqual(errors, [], errors.join(' | '));
  const parse = P(w);

  const ignore = ['사진을 보냈습니다', '동영상을 보냈습니다', '이모티콘을 보냈습니다', '파일을 보냈습니다',
    '오후 2:10', '오전 9:05', '오후 12:00', '오전 00:00', '읽음 3', '읽음 128', '안읽음 12'];
  const src = '[출고]\nL1 18 TON\n' + ignore.join('\n');
  const items = parse(src).flatMap(g => g.items);
  assert.equal(items.length, 1, '카톡 시스템 문구·시각·읽음 표시가 카드가 됐다: ' + JSON.stringify(items));
  assert.equal(items[0].target, 'outbound:L1');
  assert.match(items[0].text, /L1 18 TON/);

  /* 단독 시각·읽음이 아닌 실제 작업 줄은 그대로 남는다 */
  const keep = parse('오전 9:00 점심\n입고 PP 10톤').flatMap(g => g.items);
  assert.equal(keep.length, 2, JSON.stringify(keep));
  assert.ok(keep.some(i => /점심/.test(i.text)), '시각+내용 작업 줄이 사라졌다: ' + JSON.stringify(keep));
  assert.ok(keep.some(i => i.target === 'inbound' && /PP 10 TON/.test(i.text)), JSON.stringify(keep));

  /* 수량·단위가 붙은 줄은 ignoreRes 가드 밖이므로 유지된다 */
  const withQty = parse('입고 사진 10 EA').flatMap(g => g.items);
  assert.equal(withQty.length, 1, '수량 붙은 줄이 무시됐다: ' + JSON.stringify(withQty));

  assertNoNet(w);
});

/* ─────────────── ③ 런타임 — 12/23(수) · 12/23[긴급] 날짜 인식 (parseKoreanDate) ─────────────── */
test('③ 런타임 — 12/23(수) 헤더·12/23[긴급] 인라인 줄이 모두 12/23 날짜로 파싱된다', async () => {
  const { w, errors } = await load();
  assert.deepEqual(errors, [], errors.join(' | '));
  const local = L(w);
  const D23 = YR + '-12-23';

  /* 헤더 줄 12/23(수) 뒤 항목 날짜 */
  const h1 = local('12/23(수)\n출고 L1 18 TON');
  assert.equal(h1.length, 1, JSON.stringify(h1));
  assert.equal(h1[0].date, D23, '12/23(수) 헤더 날짜가 틀렸다: ' + h1[0].date + ' ' + JSON.stringify(h1));
  assert.match(h1[0].text, /L1 18 TON/);

  /* 헤더 줄 12/23 (수) — 공백 변형 */
  const h2 = local('12/23 (수)\n입고 PP 10톤');
  assert.equal(h2.length, 1, JSON.stringify(h2));
  assert.equal(h2[0].date, D23, '12/23 (수) 헤더 날짜가 틀렸다: ' + h2[0].date);

  /* 같은 줄 12/23[긴급] 출고 … — 날짜를 인식하고 긴급 배지도 켜진다 */
  const h3 = local('12/23[긴급] 출고 L1 18 TON');
  assert.equal(h3.length, 1, JSON.stringify(h3));
  assert.equal(h3[0].date, D23, '12/23[긴급] 줄 날짜가 틀렸다: ' + h3[0].date + ' ' + JSON.stringify(h3));
  assert.equal(h3[0].urgent, true, '긴급 표시가 켜지지 않았다: ' + JSON.stringify(h3));

  /* 기존 평범한 날짜 표기도 유지 */
  const h4 = local('12/23 출고 L1 18 TON');
  assert.equal(h4[0].date, D23, '12/23 기본 날짜 파싱 회귀: ' + h4[0].date);

  assertNoNet(w);
});

/* ─────────────── ④ 런타임 — 기간 범위 구두점·①/[긴급]①·날짜 뒤 (수) 정리 ─────────────── */
test('④ 런타임 — 기간 범위 앞 구두점 제거 · ①-⑳·[긴급] ① 글머리 제거 · 날짜 뒤 (수) 괄호 제거', async () => {
  const { w, errors } = await load();
  assert.deepEqual(errors, [], errors.join(' | '));
  const local = L(w);
  const R21 = YR + '-12-21', R22 = YR + '-12-22', R23 = YR + '-12-23';

  /* 기간 범위 헤더에 본문이 붙은 줄 — 앞의 '-'·',' 가 본문에 남지 않는다 */
  const rd = local('12/21~12/23 - 입고 PP 10톤');
  assert.deepEqual(rd.map(x => x.date), [R21, R22, R23], '기간 범위 전개 날짜: ' + JSON.stringify(rd.map(x => x.date)));
  rd.forEach(x => assert.equal(x.text, '입고 PP 10 TON', '기간 범위 '-' 정리 실패: ' + JSON.stringify(x.text)));
  const rc = local('12/21~12/23, 입고 PP 10톤');
  assert.deepEqual(rc.map(x => x.date), [R21, R22, R23], '쉼표 범위 날짜: ' + JSON.stringify(rc.map(x => x.date)));
  rc.forEach(x => assert.equal(x.text, '입고 PP 10 TON', '기간 범위 ',' 정리 실패: ' + JSON.stringify(x.text)));

  /* 날짜 헤더 아래 원문자 글머리 ①② */
  const ci = local('12/23\n① 출고 L1 18 TON\n② 포장 2동 3 LOT');
  assert.equal(ci.length, 2, JSON.stringify(ci));
  ci.forEach(x => assert.ok(!/[①②]/.test(x.text), '① 글머리가 본문에 남았다: ' + JSON.stringify(x.text)));
  assert.ok(ci.some(x => x.target === 'outbound:L1' && x.text === '출고 L1 18 TON'), JSON.stringify(ci));
  assert.ok(ci.some(x => /3 LOT/.test(x.text)), JSON.stringify(ci));

  /* [긴급] ① 출고 … → '[긴급] 출고 …' + urgent */
  const ui = local('12/23\n[긴급] ① 출고 L1 18 TON');
  assert.equal(ui.length, 1, JSON.stringify(ui));
  assert.equal(ui[0].text, '[긴급] 출고 L1 18 TON', '[긴급] ① 정리 실패: ' + JSON.stringify(ui[0]));
  assert.equal(ui[0].urgent, true, '긴급 배지가 꺼졌다: ' + JSON.stringify(ui[0]));

  /* 같은 줄 날짜 뒤 (수) 요일 괄호 — 본문에 남지 않는다 */
  const wd = local('12/23(수) 출고 L1 18 TON');
  assert.equal(wd.length, 1, JSON.stringify(wd));
  assert.equal(wd[0].date, R23, JSON.stringify(wd[0]));
  assert.equal(wd[0].text, '출고 L1 18 TON', '날짜 뒤 (수) 가 남았다: ' + JSON.stringify(wd[0]));

  const wd2 = local('12/23(수요일) 출고 L1 18 TON');
  assert.equal(wd2.length, 1, JSON.stringify(wd2));
  assert.equal(wd2[0].text, '출고 L1 18 TON', '날짜 뒤 (수요일) 이 남았다: ' + JSON.stringify(wd2[0]));

  assertNoNet(w);
});

/* ─────────────── ⑤ 런타임 — 파렛트 432 EA -> 1.5대 · 288 EA -> 1대 ─────────────── */
test('⑤ 런타임 — 파렛트 432 EA → 1.5대(소수 대수) · 288 EA → 1대 유지 · 576 EA → 2대', async () => {
  const { w, errors } = await load();
  assert.deepEqual(errors, [], errors.join(' | '));
  const local = L(w);

  const p432 = local('입고 파렛트 432 EA');
  assert.equal(p432.length, 1, JSON.stringify(p432));
  assert.equal(p432[0].text, '입고 파렛트 1.5대', '432 EA → 1.5대 실패: ' + JSON.stringify(p432[0]));

  const p432b = local('입고 팔레트 432 EA');
  assert.equal(p432b[0].text, '입고 팔레트 1.5대', '팔레트 432 EA → 1.5대 실패: ' + JSON.stringify(p432b[0]));

  const p288 = local('입고 파렛트 288 EA');
  assert.equal(p288.length, 1, JSON.stringify(p288));
  assert.equal(p288[0].text, '입고 파렛트 1대', '288 EA → 1대 유지 실패: ' + JSON.stringify(p288[0]));

  const p576 = local('입고 16 KG 파렛트 576 EA');
  assert.equal(p576.length, 1, JSON.stringify(p576));
  assert.equal(p576[0].text, '입고 16 KG 파렛트 2대', '576 EA → 2대 실패: ' + JSON.stringify(p576[0]));

  /* 파렛트가 아닌 EA 는 그대로 둔다 */
  const plainEa = local('입고 알루미늄 파우치백 600 EA');
  assert.equal(plainEa.length, 1, JSON.stringify(plainEa));
  assert.match(plainEa[0].text, /600 EA/, '파렛트 아닌 EA 가 변환됐다: ' + JSON.stringify(plainEa[0]));

  assertNoNet(w);
});
