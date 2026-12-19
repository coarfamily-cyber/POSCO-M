// 실행: node --test tests/batch-parser-20261219.test.js
// 2026-12-19 수뽕 님 추가 패치 zip `posco-m-jisu-patch-20261219-fd0b1050...` (JISU/index.html, 01f9ea7 기반) —
// zip에 새로 추가된 일괄등록 파서 개선 6곳을 V7 패치·모바일 사진 배지 1.5배 CSS(f9e5cd2)와 합친 뒤 검증한다.
//  ① SECTION_TAIL 에 일정표? · 계획 · 배차표 · 작업표 추가
//  ② outbound:L1 인식 regex 확장 — (?:^|[\s·•\/|:\-])L1(?![A-Za-z0-9])
//  ③ production- 구역 접두어 뒤 라인|호기|동|LINE 제거
//  ④ 교대 전환 분할(conjParts)에 t|롯트|백 및 C3B|CP3K|RAS-?2|PAS-?L1|L1|SH|HH / 한글·영숫자 확장
//  ⑤ 날짜 헤더 뒤 trailing 이 섹션 제목이면 카드가 아니라 curSectionTarget 으로 설정
//  ⑥ tagRel — '공지: 내일 14시 안전교육' · '[특이사항] 모레 피치 점검' 머리말 뒤 상대 날짜 인식
//  ⑦ 보존 확인 — 모바일 가로·터치 1.5배 CSS(f9e5cd2) · V7 패치 마커 · 다른 파일 변경 없음(운영 DB·푸시 0)
// jsdom + 가짜 Firebase + fetch 스텁. 운영 DB·Gemini·Web Push·ntfy 로 나가지 않는다.
'use strict';
const fs = require('fs');
const path = require('path');
const assert = require('assert/strict');
const { test } = require('node:test');
const { JSDOM, VirtualConsole, ResourceLoader } = require('jsdom');
const quietWindow = require('./integration/quiet-window');
const { makeFakeFirebase } = require('./integration/fakefb');
const fidb = require('fake-indexeddb');

const ROOT = path.join(__dirname, '..');
const html = fs.readFileSync(path.join(ROOT, 'JISU', 'index.html'), 'utf8');
const sleep = ms => new Promise(r => setTimeout(r, ms));
const KST = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Seoul', year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date());
const shiftYmd = n => new Date(Date.parse(KST + 'T00:00:00Z') + n * 86400000).toISOString().slice(0, 10);
const mdOf = ymd => Number(ymd.slice(5, 7)) + '/' + Number(ymd.slice(8, 10));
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
async function load() {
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
      w.localStorage.setItem('jisu-admin-session-v1', JSON.stringify({ role: 'admin', id: '7777', sid: 'bp-test', device: 'desktop', at: Date.now() }));
    }
  });
  await sleep(2200);
  const p = { w: dom.window, dom, errors };
  opened.push(p);
  return p;
}
if (typeof test.after === 'function') test.after(async () => {
  opened.forEach(p => { try { p.w.__jisuClosed = true; } catch (_) { } quietWindow.stop(p.w); });
  await sleep(400);
});

/* ─────────────── ① 소스 사양 — 파서 개선 6곳 + 보존 규칙 ─────────────── */
test('① 소스 사양 — 일괄파서 개선 6곳 반영 · 모바일 1.5배 CSS(f9e5cd2) · V7 패치 보존', () => {
  const must = [
    ["const SECTION_TAIL=/(?:작업)?(?:내역|현황|목록|리스트|일정표?|계획|배차표|작업표)$/;", "① SECTION_TAIL 일정표·배차표·작업표"],
    ["} else if(/(?:CP14G1\\s*\\(\\s*PAS-?L1\\s*\\)|PAS-?L1)(?![A-Za-z0-9])/i.test(obStrip) || /(?:^|[\\s·•\\/|:\\-])L1(?![A-Za-z0-9])/i.test(obStrip)){", "② outbound:L1 확장 regex"],
    ["if(String(k).indexOf('production-')===0){\n            const prTrim=rest.replace(/^(?:라인|호기|동|LINE)\\s*[:：\\-/|]?\\s*/i,'').trim();\n            if(prTrim) rest=prTrim;", "③ production- 접두어 뒤 라인|호기|동|LINE 제거"],
    ["let conjParts=clean.split(/(?<=\\d\\s*(?:TON|톤|t|EA|LOT|로트|롯트|KG|kg|PLT|BAG|백|박스|개|대|SET|set))\\s+(?=(?:오전|오후)\\s*(?:입고|출고|출하|포장|피치|환경|생산|C3B|CP3K|RAS-?2|PAS-?L1|L1|SH|HH|[A-Za-z0-9가-힣]))/i);", "④ conjParts 교대 분할 확장"],
    ["if(dh.trailing){\n            const secTrail=!memoMode && batchSectionTarget(dh.trailing);\n            if(secTrail) curSectionTarget=secTrail;\n            else addLineItem(curDate,dh.trailing);\n          }", "⑤ 날짜 헤더 trailing 이 섹션 제목이면 curSectionTarget"],
    ["const tagRel=line.match(/^((?:\\[\\s*(?:공지(?:사항)?|특이\\s*사항)\\s*\\]|\\(\\s*(?:공지(?:사항)?|특이\\s*사항)\\s*\\)|(?:공지(?:사항)?|특이\\s*사항))\\s*[:：\\/\\-]?)\\s*(오늘|금일|내일|명일|모레|글피)(?:\\s*에|\\s*은|\\s*는)?\\s+(.+)$/u);\n        if(tagRel){\n          const rDelta=(tagRel[2]==='오늘'||tagRel[2]==='금일')?0:((tagRel[2]==='내일'||tagRel[2]==='명일')?1:(tagRel[2]==='모레'?2:3));", "⑥ tagRel 상대 날짜 머리말"],
  ];
  must.forEach(([needle, name]) => assert.ok(html.includes(needle), name + ' 가 없다'));
  /* 보존 — f9e5cd2 모바일 가로·터치 1.5배 CSS */
  assert.ok(html.includes('@media (hover: none) and (pointer: coarse), (min-width: 769px) and (max-width: 1024px) {'), '모바일 가로·터치 1.5배 CSS 미디어쿼리가 빠졌다');
  assert.ok(/\.jisu-zone-photo-stack \.jisu-zps-card \{\s*\n\s*width: 36px; height: 33px;/.test(html), '사진 배지 1.5배(36×33) 규칙이 빠졌다');
  /* 보존 — V7 패치 */
  ['function jisuSiRemoveRule(keyOrText){', 'function batchNormDedupKey(dt, tgt, txt){', 'selfAuditV7: function(){', "v7Upgrade: '2026.12.19-si-v7',"].forEach(s => assert.ok(html.includes(s), 'V7 패치가 사라졌다: ' + s));
  /* 보존 — V6 계약·로그인 게이트 */
  assert.match(html, /engineVersion: '2026\.12\.20-si-v8'/);
  assert.ok(html.indexOf('JISU_AUTH_GATE') > -1, '로그인 게이트 참조가 사라졌다');
});

/* ─────────────── ② 런타임 — 파서 개선 6곳 동작 ─────────────── */
test('② 런타임 — 일괄파서 개선 6곳이 실제 parse() 결과에 반영된다', async () => {
  const { w, errors } = await load();
  assert.deepEqual(errors, [], errors.join(' | '));
  const api = w.jisuBatchApi;
  const P = (t, d) => plain(api.parse(t, d)).map(g => ({ date: g.date, items: (g.items || []).map(i => ({ target: i.target, kind: i.kind, text: i.text })) }));

  /* ① SECTION_TAIL 확장 — 일정표·배차표·작업표도 구역 제목으로 인식 */
  assert.equal(api.sectionTarget('금일 출고 일정표'), 'outbound');
  assert.equal(api.sectionTarget('출고 배차표'), 'outbound');
  assert.equal(api.sectionTarget('입고 작업표'), 'inbound');
  assert.equal(api.sectionTarget('포장 계획'), 'packaging');
  const p1 = P('출고 일정표\nL1 18 TON');
  assert.equal(p1.length, 1);
  assert.equal(p1[0].items.length, 1, '제목 줄이 카드로 등록됐다: ' + JSON.stringify(p1[0].items));
  assert.equal(p1[0].items[0].target, 'outbound:L1');
  assert.equal(p1[0].items[0].text, 'L1 18 TON');

  /* ② outbound:L1 인식 — L1 앞 구분자가 있어도 L1 품목으로 */
  const p2a = P('출고 2공장 L1 18 TON');
  assert.equal(p2a[0].items[0].target, 'outbound:L1', '출고 2공장 L1 이 outbound:L1 로 인식되지 않았다: ' + JSON.stringify(p2a));
  assert.equal(p2a[0].items[0].text, 'L1 18 TON');
  const p2b = P('출고 HH · L1 18 TON');
  assert.equal(p2b[0].items[0].target, 'outbound:L1', 'HH · L1 구분자 뒤 L1 인식 실패: ' + JSON.stringify(p2b));

  /* ③ production- 접두어 뒤 라인·호기·동·LINE 제거 */
  const p3a = P('생산A 호기 5호기 점검');
  assert.equal(p3a[0].items[0].target, 'production-a');
  assert.equal(p3a[0].items[0].text, '5호기 점검', '호기 접두어가 남았다: ' + p3a[0].items[0].text);
  assert.equal(P('생산A 라인 3호기 점검')[0].items[0].text, '3호기 점검', '라인 접두어가 남았다');
  assert.equal(P('생산A LINE 2호기 점검')[0].items[0].text, '2호기 점검', 'LINE 접두어가 남았다');

  /* ④ 교대 전환 분할 — t/롯트/백 단위 + HH·C3B 등 구역 약어 */
  const p4a = P('출고 18t 오후 HH 30톤');
  assert.ok(p4a[0].items.length >= 2, '교대 전환 줄이 분할되지 않았다: ' + JSON.stringify(p4a));
  assert.match(p4a[0].items[1].text, /오후 HH 30 TON/);
  const p4b = P('입고 5롯트 오전 C3B 2건');
  assert.ok(p4b[0].items.length >= 2, '롯트·C3B 교대 전환 줄이 분할되지 않았다: ' + JSON.stringify(p4b));
  assert.equal(p4b[0].items[0].text, '5 LOT');
  assert.match(p4b[0].items[1].text, /C3B/);

  /* ⑤ 날짜 헤더 trailing 이 섹션 제목이면 카드가 아니라 뒤 줄의 기본 구역이 된다 */
  const tmr = shiftYmd(1);
  const p5 = P(mdOf(tmr) + ' (토) 세종 2공장 오전 출고 일정표\n집진기 점검');
  assert.equal(p5.length, 1);
  assert.equal(p5[0].date, tmr, '날짜 헤더 날짜가 유지되지 않았다: ' + JSON.stringify(p5));
  assert.equal(p5[0].items.length, 1, '날짜 헤더 제목이 카드로 남았다: ' + JSON.stringify(p5[0].items));
  assert.equal(p5[0].items[0].target, 'outbound', 'trailing 섹션 제목(출고)이 뒤 줄 기본 구역으로 적용되지 않았다: ' + JSON.stringify(p5[0].items));
  assert.equal(p5[0].items[0].text, '집진기 점검');

  /* ⑥ tagRel — 공지/특이사항 머리말 바로 뒤 상대 날짜 */
  const p6a = P('공지: 내일 14시 안전교육');
  assert.equal(p6a[0].date, shiftYmd(1), '공지 내일 날짜가 내일이 아니다: ' + JSON.stringify(p6a));
  assert.equal(p6a[0].items[0].target, '*');
  assert.equal(p6a[0].items[0].kind, 'notice');
  assert.equal(p6a[0].items[0].text, '14시 안전교육');
  const p6b = P('[특이사항] 모레 피치 점검');
  assert.equal(p6b[0].date, shiftYmd(2), '특이사항 모레 날짜가 모레가 아니다: ' + JSON.stringify(p6b));
  assert.equal(p6b[0].items[0].target, 'pitch');
  assert.equal(p6b[0].items[0].kind, 'memo');
  assert.equal(p6b[0].items[0].text, '점검');
  const p6c = P('(공지) 오늘 15시 회의');
  assert.equal(p6c[0].date, KST);
  assert.equal(p6c[0].items[0].kind, 'notice');
  assert.equal(p6c[0].items[0].text, '15시 회의');

  const bad = w.__netCalls.filter(u => /firebaseio|ntfy|api\/push/.test(u));
  assert.equal(bad.length, 0, '운영 DB·푸시로 나갔다: ' + JSON.stringify(bad.slice(0, 2)));
});
