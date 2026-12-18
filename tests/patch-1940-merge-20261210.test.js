// 실행: NODE_PATH=<jsdom 설치 경로> node --test tests/patch-1940-merge-20261210.test.js
// 2026-12-10 수뽕 님 `1940` 패치(`work/patch-1940-20261210/JISU/index.html`, 132b527 베이스)에서
// 새로 추가된 3가지 개선만 `090fb0c`(코드 리뷰 9건 수정분) 위에 병합한 것의 회귀 테스트.
//   ① aiBatchTarget — notice/memo 전체(*), inbound:/outbound: 하위 타겟 대소문자·공백 무시, 'w'→'W', NAMES·sub 한글명 매칭
//   ② buildChiefCrossCheck — 이월(장기 포함)·부족 판단 대기 집계에서 완료 항목 제외, 긴급 메모는 미확인만 1번
//   ③ splitMultiInstructionLine — 날짜 생략 조각에 직전 줄 날짜를 붙이고, 중간 새 날짜가 나오면 기준 갱신
//   + 빌드 태그 동기화(index.html · sw.js 캐시 버스팅)
// 가짜 Firebase + 가짜 IndexedDB + 가짜 fetch: 운영 DB·Web Push·Gemini 로 나가지 않는다.
const fs = require('fs');
const path = require('path');
const assert = require('assert/strict');
const { test } = require('node:test');
const { JSDOM, VirtualConsole } = require('jsdom');
require('./integration/late-noise');
const quietWindow = require('./integration/quiet-window');
const { makeFakeFirebase } = require('./integration/fakefb');
const fidb = require('fake-indexeddb');

const ROOT = path.join(__dirname, '..');
const FILE = path.join(ROOT, 'JISU', 'index.html');
const SW = path.join(ROOT, 'JISU', 'sw.js');
const html = fs.readFileSync(FILE, 'utf8');
const sleep = ms => new Promise(r => setTimeout(r, ms));
const BUILD = (html.match(/<meta name="jisu-build" content="(\d{12})">/) || [])[1];
const KST = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Seoul', year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date());

let P = null;
if (typeof test.after === 'function') test.after(async () => {
  if (P) { try { P.w.__jisuClosed = true; } catch (_) { } quietWindow.stop(P.w); }
  await sleep(150); quietWindow.closeAll(); await sleep(200);
});

async function load() {
  if (P) return P;
  const errors = [];
  const vc = new VirtualConsole();
  const envOnly = m => /Not implemented: (HTMLCanvasElement\.prototype\.getContext|window\.scrollTo)/.test(m);
  vc.on('jsdomError', e => { const m = String(e.message || e); if (!envOnly(m)) errors.push('jsdom: ' + m.slice(0, 200)); });
  vc.on('error', (...a) => { const m = a.map(String).join(' '); if (!envOnly(m)) errors.push('error: ' + m.slice(0, 200)); });
  const fake = makeFakeFirebase();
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
      w.fetch = () => Promise.resolve({ ok: true, status: 200, json: () => Promise.resolve({}), text: () => Promise.resolve('') });
      w.localStorage.setItem('jisu-admin-session-v1', JSON.stringify({ role: 'dev', id: '7777', sid: 'test-dev', device: 'desktop', at: Date.now() }));
    }
  });
  P = { w: dom.window, dom, errors };
  await sleep(1600);
  return P;
}

/* ───────── ① 타겟 정규화 보완 (aiBatchTarget) ───────── */
test('① 타겟 정규화 — 공지·특이사항 전체(*) / 하위 타겟 대소문자·공백 무시 / W / 한글명', async () => {
  const p = await load(); const w = p.w;
  const guard = item => w.jisuBatchApi.aiGuard(Object.assign({ date: KST, text: '안전교육 실시' }, item));

  /* 공지·특이사항 — 빈 값이나 전체 표기는 '*' (예전에는 공백이 있는 '전 구역'을 놓쳤다) */
  [['notice', ''], ['notice', '   '], ['notice', '*'], ['notice', '전체'], ['notice', '전 구역'], ['notice', '전구역'], ['notice', 'All'],
  ['특이사항', ''], ['특이사항', '전체'], ['특이사항', '전 구역']].forEach(([kind, target]) => {
    const g = guard({ kind, target });
    assert.equal(g.ok, true, kind + ' / "' + target + '" 이 거부됐다: ' + g.reason);
    assert.equal(g.item.target, '*', kind + ' / "' + target + '" → ' + g.item.target);
  });

  /* 작업 지시는 전체(*) 불가 — 예전 규칙 그대로 */
  assert.equal(guard({ kind: 'instruction', target: '*' }).ok, false);
  assert.equal(guard({ kind: 'instruction', target: '전체' }).ok, false);

  /* inbound:/outbound: 하위 타겟 — 콜론 앞뒤 공백·대소문자·품목 안쪽 공백을 무시한다 */
  [['inbound: HH', 'inbound:HH'], ['inbound:hh', 'inbound:HH'], ['INBOUND : HH', 'inbound:HH'],
  ['outbound: L1', 'outbound:L1'], ['OUTBOUND:l1', 'outbound:L1'], ['outbound:L 1', 'outbound:L1'],
  ['inbound: 16kg 파렛트', 'inbound:16kg 파렛트']].forEach(([target, want]) => {
    const g = guard({ kind: 'instruction', target });
    assert.equal(g.ok, true, '"' + target + '" 이 거부됐다: ' + g.reason);
    assert.equal(g.item.target, want, '"' + target + '" → ' + g.item.target);
  });

  /* 모르는 품목 하위 타겟은 그대로 버린다 */
  assert.equal(guard({ kind: 'instruction', target: 'inbound:없는품목' }).ok, false);

  /* 'W' 대소문자 정규화 */
  assert.equal(guard({ kind: 'instruction', target: 'W' }).item.target, 'W');
  assert.equal(guard({ kind: 'instruction', target: 'w' }).item.target, 'W');

  /* NAMES·sub 한글명 매칭 — 공백이 섞여도 같은 구역으로 */
  [['포장(3동)', 'packaging-d'], ['생산A', 'production-a'], ['생산 A', 'production-a'], ['출고', 'outbound'],
  ['출고 · L1', 'outbound:L1'], ['입고·HH', 'inbound:HH']].forEach(([target, want]) => {
    const g = guard({ kind: 'instruction', target });
    assert.equal(g.ok, true, '한글명 "' + target + '" 이 거부됐다: ' + g.reason);
    assert.equal(g.item.target, want, '"' + target + '" → ' + g.item.target);
  });
  assert.deepEqual(p.errors, [], p.errors.join(' | '));
});

/* ───────── ② 비서실장 집계 — 완료 제외 · 긴급 메모 1번 ───────── */
test('② 교차 점검 — 이월·부족 판단 집계에서 완료된 항목을 빼고, 긴급 메모는 미확인만 1번 센다', async () => {
  const p = await load(); const w = p.w;
  const snap = {
    work: {
      zones: [{
        zone: 'outbound', label: '출고', items: [
          /* 완료된 이월 — 집계에서 빠져야 한다 (예전에는 3회 장기 이월로 셌다) */
          { text: 'A 완료 이월', carried: true, carryCount: 3, completed: true },
          { text: 'B 상태 완료 이월', status: '완료', carried: true, carryCount: 2 },
          /* 남은 이월 — 그대로 센다 */
          { text: 'C 장기 이월', carried: true, carryCount: 2 },
          { text: 'D 이월', status: '이월', review: 'pending', short: true },
          /* 완료된 부족 판단 대기 — 이월도 부족 판단도 아니다 */
          { text: 'E 완료 판단대기', completed: true, review: 'pending' }
        ]
      }]
    },
    memos: {
      list: [
        { ack: true, urgent: true, target: '출고', text: '확인한 긴급' },     /* 예전에는 이것도 긴급으로 셌다 */
        { ack: false, urgent: true, target: '입고', text: '미확인 긴급' },    /* 1건 */
        { ack: false, urgent: false, target: '포장', text: '미확인 보통' }
      ]
    }
  };
  const cc = w.jisuChiefTest.buildChiefCrossCheck(snap);
  assert.equal(cc.carry.total, 2, '이월 건수(완료 제외)가 틀렸다: ' + JSON.stringify(cc.carry));
  assert.equal(cc.carry.long, 1, '장기 이월(2회+) 건수가 틀렸다: ' + JSON.stringify(cc.carry));
  assert.equal(cc.carry.reviewPending, 1, '부족 판단 대기 건수가 틀렸다: ' + JSON.stringify(cc.carry));
  assert.equal(cc.memo.unacked, 2, '미확인 메모 건수: ' + JSON.stringify(cc.memo));
  assert.equal(cc.memo.urgent, 1, '긴급은 미확인만 1번 세야 한다: ' + JSON.stringify(cc.memo));

  /* 남은 긴급 메모가 카드 목록에도 그대로 남는다 */
  assert.ok(cc.memo.items.some(x => /미확인 긴급/.test(x.text) && x.urgent === true), JSON.stringify(cc.memo.items));
  /* 요약 줄도 같은 숫자 */
  assert.ok(cc.lines.some(l => /이월 2건/.test(l) && /장기 1건/.test(l)), JSON.stringify(cc.lines));
  assert.ok(cc.lines.some(l => /미확인 특이사항 2건/.test(l) && /긴급 1건/.test(l)), JSON.stringify(cc.lines));

  /* 완료 항목이 하나도 없으면 예전과 같이 모두 센다 */
  const cc2 = w.jisuChiefTest.buildChiefCrossCheck({
    work: { zones: [{ zone: 'inbound', label: '입고', items: [{ text: 'X', carried: true, carryCount: 1 }, { text: 'Y', review: 'pending' }] }] },
    memos: { list: [{ ack: false, urgent: true, text: '긴급' }] }
  });
  assert.equal(cc2.carry.total, 1);
  assert.equal(cc2.carry.long, 0);
  assert.equal(cc2.carry.reviewPending, 1);
  assert.equal(cc2.memo.urgent, 1);
  assert.deepEqual(p.errors, [], p.errors.join(' | '));
});

/* ───────── ③ 한 줄 복합 지시 — 날짜 문맥 갱신 ───────── */
test('③ 한 줄 복합 지시 — 중간에 새 날짜가 나오면 뒤 조각은 그 날짜를 쓴다', async () => {
  const p = await load(); const w = p.w;
  const cut = t => w.jisuChiefTest.splitMultiInstructionLine(t);

  /* 내일 → 모레 : 마지막 조각이 '내일'이 아니라 '모레'로 붙어야 한다 */
  const out = cut('내일 오전 입고 HH 36톤이랑 모레 오후 출고 L1 18톤 넣고 포장은 D동 2로트 등록해줘');
  const lines = out.split('\n');
  assert.equal(lines.length, 3, out);
  assert.match(lines[0], /^내일 오전 입고 HH 36톤/, out);
  assert.match(lines[1], /^모레 오후 출고 L1 18톤/, out);
  assert.match(lines[2], /^모레 포장은 D동 2로트/, '날짜가 생략된 조각에 직전 줄 날짜(모레)가 붙지 않았다: ' + out);
  assert.doesNotMatch(lines[2], /^내일/, '예전 줄의 날짜(내일)가 남았다: ' + out);

  /* 날짜가 하나뿐이면 그 날짜가 끝까지 이어진다 */
  const one = cut('오늘 오전 입고 HH 36톤이랑 오후 출고 L1 18톤 넣어줘').split('\n');
  assert.equal(one.length, 2, one.join(' / '));
  assert.match(one[1], /^오늘 오후 출고 L1 18톤/, one.join(' / '));

  /* 첫 줄에 날짜가 없으면 없는 채로 둔다(임의로 오늘을 붙이지 않는다) */
  const none = cut('입고 HH 36톤이랑 내일 오후 출고 L1 18톤 넣어줘').split('\n');
  assert.equal(none.length, 2, none.join(' / '));
  assert.doesNotMatch(none[0], /^(오늘|금일|내일|모레)/, none.join(' / '));
  assert.match(none[1], /^내일 오후 출고 L1 18톤/);

  /* 앞 조각이 M/D, 뒤에서 상대 날짜가 나와도 그 날짜로 갱신 */
  const md = cut('12/11 오전 입고 HH 36톤이랑 내일 오후 출고 L1 18톤 넣고 포장은 D동 2로트').split('\n');
  assert.match(md[1], /^내일 오후 출고 L1 18톤/, md.join(' / '));
  assert.match(md[md.length - 1], /^내일 포장은 D동 2로트/, md.join(' / '));

  /* 일반 질문은 그대로 (수량·작업 신호가 2조각 미만) */
  ['오늘 입고 현황 알려줘', '이월 다 정리해줘', '지금 제일 급한 구역 어디야?', '2동 몇 건 남았어?'].forEach(q => {
    assert.equal(cut(q), q, '일반 질문을 건드렸다: ' + q);
  });
  assert.deepEqual(p.errors, [], p.errors.join(' | '));
});

/* ───────── 빌드 태그·캐시 버스팅 동기화 ───────── */
test('빌드 태그 — index.html · sw.js 가 같은 새 빌드로 맞춰지고 옛 태그가 남지 않는다', async () => {
  assert.equal((html.match(/<meta name="jisu-build" content="(\d{12})">/) || [])[1], BUILD);
  assert.equal(html.indexOf('202612101945'), -1, '옛 빌드 태그(202612101945)가 남아 있다');
  assert.equal((html.match(/jisu-build/gi) || []).length >= 1, true);
  ['.\\/qr-gen\\.js\\?v=' + BUILD, 'plant-map\\.webp\\?v=' + BUILD].forEach(rx => {
    assert.match(html, new RegExp(rx), '캐시 버스팅 누락: ' + rx);
  });
  /* 2026-12-18: login-gate.js 만 별도 꼬리표(?v=202612181220)로 올렸다 — 페이지 빌드 꼬리표는 그대로 */
  var _lgv = (html.match(/login-gate\.js\?v=(\d{12})/) || [])[1];
  assert.ok(_lgv && _lgv >= BUILD, 'login-gate.js 캐시 버스팅이 빌드보다 뒤처졌다: ' + _lgv);  const sw = fs.readFileSync(SW, 'utf8');
  assert.match(sw, new RegExp('jisu-sw ' + BUILD), 'sw.js 머리말 빌드가 다르다');
  assert.equal(sw.indexOf('202612101945'), -1, 'sw.js 에 옛 빌드 태그가 남아 있다');
});
