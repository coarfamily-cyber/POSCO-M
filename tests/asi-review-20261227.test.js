// 실행: NODE_PATH=node_modules node --test tests/asi-review-20261227.test.js
// 2026-12-27 — 🧠 ASI 코드 협업 연구실 첫 60분 점검에서 클로드·제미나이·뮤즈(수뽕이)·외부 댓글 리뷰어가 전원 동의한
//   "리뷰 2건 안전 패치" + 뮤즈·제미나이 후속 확인 2건을 단위 테스트로 증적화한다(기준 커밋 5f474c8).
//
//   ① 자기반성 가시성 — window.JISU_FLAGS.enableCritiqueNote (기본 false)
//      · enableCritiqueNote === true 이고 critique.contradictions 가 1건 이상일 때만 res.reply 끝에
//        '\n\n⚠️ 현황 재확인 필요: ' + 모순 1줄 부착 · contradictions null/비배열 가드 · 기존 warnings 중복 부착 금지
//      · OFF 기본 상태에서는 기존 res.reply·score·warnings 계약 100% 동일
//      · 렌더러 경로는 fmt() → esc() 로 먼저 이스케이프(HTML 로 안 들어간다)
//   ② 규칙 충돌 정리 (jisuCompactSiRules)
//      · 타깃이 다르면 최신 updatedAt 우선(동시각이면 가중치→count→배열 뒤)
//      · 승자의 원본 updatedAt 을 현재 시각으로 절대 덮어쓰지 않는다(노후 추적·롤백 근거 보존)
//      · tombstone 은 승자 updatedAt 보다 작게만 — 0/1 이면 기록하지 않는다 · 같은 키 중복 목록 케이스 한정
//   ③ JisuTraceResolveV35 dedupWindowMs 병합이 서로 다른 구역·긴급 건을 삼키지 않는지
//      구역키(하위키 포함) + 이벤트 유형(reason) 조합 매트릭스 단위 테스트
//   ④ JisuPromptShieldV35.checkOutputLeak 카나리아·키 유출 감시가 실제 키 값 원문을 반환·로그에 남기지 않는지 단위 테스트
//   ⑤ 회귀 — si-v14 selfAudit 37/37 · 보존 파일 6종 SHA256 불변(diff 0) · 기존 engineVersion 유지
// jsdom + 가짜 Firebase + fetch 스텁. 운영 DB·Gemini·Web Push·ntfy 로 나가지 않는다.
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const assert = require('assert/strict');
const { test } = require('node:test');
const { JSDOM, VirtualConsole, ResourceLoader } = require('jsdom');
const quietWindow = require('./integration/quiet-window');
const { makeFakeFirebase } = require('./integration/fakefb');
const fidb = require('fake-indexeddb');

const ROOT = path.join(__dirname, '..');
const html = fs.readFileSync(path.join(ROOT, 'JISU', 'index.html'), 'utf8');
const sleep = ms => new Promise(r => setTimeout(r, ms));
const plain = v => JSON.parse(JSON.stringify(v));

/* ─────────────── SI-V35 스크립트 블록 추출 — 순수 단위 테스트용 ─────────────── */
const blockMatch = /<script id="jisu-si-v35-js">([\s\S]*?)<\/script>/.exec(html);
const v35Code = blockMatch ? blockMatch[1] : '';
function bootV35(flags) {
  const win = { JISU_FLAGS: flags };
  new Function('window', v35Code + '\n;return window;')(win);
  return win;
}

/* ─────────────── JSDOM 격리 로더 (si-v14 테스트와 동일 방식) ─────────────── */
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
async function load(extra, net, flags) {
  const errors = [];
  const vc = new VirtualConsole();
  const envOnly = m => /Not implemented: (HTMLCanvasElement\.prototype\.getContext|window\.scrollTo|navigation)/.test(m);
  vc.on('jsdomError', e => { const m = String(e.message || e); if (!envOnly(m)) errors.push('jsdom: ' + m.slice(0, 200)); });
  vc.on('error', (...a) => { const m = a.map(String).join(' '); if (!envOnly(m)) errors.push('error: ' + m.slice(0, 200)); });
  const fake = makeFakeFirebase();
  const netCalls = [];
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
      w.fetch = (u, init) => {
        const s = String(u);
        if (/\/api\/session$/.test(s)) return Promise.resolve({ ok: true, status: 200, json: () => Promise.resolve({ ok: true, mode: 'admin', uid: 'admin:JISU', role: 'admin', token: 'h.p.s' }) });
        const rec = s + ' ' + String((init && init.body) || '').slice(0, 120);
        netCalls.push(rec); w.__netCalls.push(rec);
        if (typeof net === 'function') return net(s, init || {});
        return Promise.resolve({ ok: false, status: 429, json: () => Promise.resolve({ error: { message: 'quota exceeded' } }) });
      };
      w.XMLHttpRequest = class { open() { } send() { } setRequestHeader() { } addEventListener() { } };
      w.__JISU_DEBATE_PACE = { type: 4, gap: 200 };
      w.__JISU_DEBATE_IGNORE_HOURS = true;
      w.localStorage.setItem('jisu-admin-session-v1', JSON.stringify({ role: 'admin', id: '7777', sid: 'asi-review-20261227', device: 'desktop', at: Date.now() }));
      if (flags) w.JISU_FLAGS = flags;
      Object.entries(extra || {}).forEach(([k, v]) => w.localStorage.setItem(k, v));
    }
  });
  await sleep(2400);
  const p = { w: dom.window, dom, errors, netCalls };
  opened.push(p);
  return p;
}
if (typeof test.after === 'function') test.after(async () => {
  opened.forEach(p => { try { p.w.__jisuClosed = true; } catch (_) { } quietWindow.stop(p.w); });
  await sleep(500);
});

const noOutside = w => {
  const bad = w.__netCalls.filter(u => /firebaseio|ntfy|api\/push/.test(u));
  assert.equal(bad.length, 0, '운영 DB·푸시로 나갔다: ' + JSON.stringify(bad.slice(0, 2)));
};

/* 리뷰 예시와 같은 스냅샷 — 출고가 최상위 병목(이월 2·긴급 1·장기이월 1), 전체 8건 중 잔여 6건 */
const SNAP = {
  totals: { total: 8, done: 2, working: 1, carried: 2, pending: 4, remaining: 6 },
  zones: [
    { key: 'outbound', label: '출고', total: 5, done: 1, working: 0, pending: 2, carried: 2, items: [{ text: 'L1 18 TON', status: '이월', urgent: true, carryCount: 2 }] },
    { key: 'inbound', label: '입고', total: 3, done: 1, working: 1, pending: 2, carried: 0, items: [{ text: '사각박스 640 EA', status: '대기' }] }
  ]
};
const EMPTY_SNAP = { totals: { total: 0, done: 0, working: 0, carried: 0, pending: 0, remaining: 0 }, zones: [] };

/* ═══════════════════════ ① 정적 사양 ═══════════════════════ */
test('① 정적 사양 — enableCritiqueNote 기본 false 플래그 · 안내문 순수 함수 · updatedAt 보존(현재 시각 덮어쓰기 제거) · 렌더러 esc 경로', () => {
  /* ① 자기반성 가시성 */
  assert.ok(/window\.JISU_FLAGS = Object\.assign\(\{ enableCritiqueNote: false \}, window\.JISU_FLAGS \|\| \{\}\);/.test(html), 'enableCritiqueNote 기본 false 플래그가 없다');
  assert.ok(/function jisuCritiqueNoteLine\(critique, warnings, reply, enabled\)\{/.test(html), 'jisuCritiqueNoteLine 순수 함수가 없다');
  assert.ok(/if\(enabled !== true\) return '';/.test(html), 'enabled !== true 가드가 없다');
  assert.ok(/!Array\.isArray\(critique\.contradictions\) \|\| critique\.contradictions\.length === 0\) return '';/.test(html), 'contradictions null/비배열 가드가 없다');
  assert.ok(/critiqueNoteLine: jisuCritiqueNoteLine,/.test(html), 'jisuSelfImproveV14.critiqueNoteLine 공개가 없다');
  assert.ok(/if\(__critiqueV14\) res\._critique = __critiqueV14;\s*\n\s*\/\* \[2026-12-27 ASI 리뷰 패치 ①\]/.test(html), 'critique 기록 뒤 리뷰 패치 ① 연결이 없다');
  assert.ok(/if\(window\.JISU_FLAGS && window\.JISU_FLAGS\.enableCritiqueNote === true\)\{/.test(html), 'enableCritiqueNote === true 정확 비교가 없다');
  assert.ok(/var __cnLineV14 = jisuCritiqueNoteLine\(__critiqueV14, warnings, res\.reply, true\);/.test(html), 'verifyAndRepairChief → critiqueNoteLine 연결이 없다');
  assert.ok(/if\(__cnLineV14\) res\.reply = String\(res\.reply == null \? '' : res\.reply\) \+ '\\n\\n' \+ __cnLineV14;/.test(html), 'reply 끝 1줄 부착 코드가 없다');
  assert.ok(/return '⚠️ 현황 재확인 필요: ' \+ t;/.test(html), '현황 재확인 필요 문구가 없다');
  /* 렌더링 경로 — fmt() 가 esc() 로 먼저 이스케이프하고 <b>/<br> 만 되살린다 */
  assert.ok(/var aiEl = addMsg\('ai', fmt\(reply\)\);/.test(html), '비서실장 답변 렌더링 경로(addMsg(ai, fmt(reply)))가 바뀌었다');
  const fmtM = /function fmt\(t\)\{\s*\n\s*var s = esc\(String\(t == null \? '' : t\)\.trim\(\)\);/.exec(html);
  assert.ok(fmtM, 'fmt() 가 esc() 로 먼저 이스케이프하지 않는다');
  assert.ok(/function esc\(s\)\{\s*\n\s*return String\(s == null \? '' : s\)\.replace\(\/\[&<>"'\]\/g/.test(html), 'esc() 특수문자 치환이 바뀌었다');
  /* ② 규칙 충돌 정리 */
  assert.ok(!/winner\.updatedAt\s*=/.test(html), '승자 updatedAt 을 덮어쓰는 코드가 남아 있다');
  assert.ok(/updatedAtPreserved: true, losers: losers\.length, tombstone: dk, tombstoneAt: tombTs/.test(html), 'updatedAtPreserved/tombstoneAt 기록이 없다');
  assert.ok(/if\(wTs > 1\) tombTs = Math\.min\(maxLoserTs > 0 \? maxLoserTs : \(nowTs - 1\), wTs - 1\);/.test(html), 'tombstone 상한(승자 updatedAt - 1) 계산이 없다');
  assert.ok(/if\(tombTs > 0\) del\[dk\] = Math\.max\(Number\(del\[dk\]\) \|\| 0, tombTs\);/.test(html), 'tombstone 0 미기록 가드가 없다');
  /* 충돌 시 최신 updatedAt 우선 정렬(동시각이면 가중치→count→뒤 순) */
  const conflictBlock = html.slice(html.indexOf('if(losers.length && distinctVals.length > 1){'), html.indexOf('} else if(losers.length){'));
  assert.ok(conflictBlock.length > 500, '충돌 정리 블록을 찾지 못했다');
  const sortM = /group\.sort\(function\(a, b\)\{([\s\S]*?)\}\);\s*\n\s*winner = group\[0\];/.exec(conflictBlock);
  assert.ok(sortM, '충돌 최신 우선 재정렬이 없다');
  const order = ['updatedAt', 'weight', 'count', '_idx'].map(k => sortM[1].indexOf(k));
  assert.ok(order.every(n => n >= 0) && order[0] < order[1] && order[1] < order[2] && order[2] < order[3], '정렬 우선순위가 updatedAt→weight→count→_idx 가 아니다: ' + JSON.stringify(order));
  /* 기존 계약(점수·경고·critique 메타) 유지 */
  assert.ok(/res\._verification = \{\s*\n\s*score: Math\.max\(0, Math\.min\(100, Math\.round\(score\)\)\),/.test(html), '_verification.score 계약이 바뀌었다');
  assert.ok(/enableTraceLog === true/.test(html), 'enableTraceLog 계약이 사라졌다');
  /* SI-V35 블록은 그대로 */
  assert.ok(blockMatch, 'jisu-si-v35-js 블록이 없다');
  assert.ok(/JisuPromptShieldV35\.checkOutputLeak = psCheckOutputLeak;/.test(v35Code), 'checkOutputLeak 노출이 바뀌었다');
  assert.ok((html.match(/<style/gi) || []).length === (html.match(/<\/style>/gi) || []).length, '<style> 태그 균형이 깨졌다');
});

/* ═══════════════════════ ② ① 자기반성 가시성 — OFF 계약 100% 동일 · ON 모순 1줄 ═══════════════════════ */
test('② enableCritiqueNote — 기본 OFF 계약 100% 동일 · ON 모순 1건일 때만 답변 끝 1줄(기존 warnings 중복 금지 · 모순 0건/빈 스냅샷/재호출은 불변)', async () => {
  const { w, errors } = await load();
  assert.deepEqual(errors, [], errors.join(' | '));
  const sh = w.jisuQuotaShield;
  assert.equal(w.JISU_FLAGS.enableCritiqueNote, false, 'enableCritiqueNote 기본값이 false 가 아니다');
  const fixt = (reply, engine, snap) => plain(sh.verifyAndRepairChief({ reply, actions: [] }, '현황', snap || SNAP, engine));

  /* (1) OFF 기본 — 모순이 있어도 reply·score·warnings 계약이 그대로다 */
  const offA = fixt('병목 구역은 입고입니다.', 'asi-off-a');
  assert.equal(offA.reply, '병목 구역은 입고입니다.', 'OFF 인데 reply 가 바뀌었다');
  assert.equal(offA._critique.contradictions.length, 1, '모순 1건이 잡혀야 한다: ' + JSON.stringify(offA._critique.contradictions));
  assert.equal(offA._verification.score, 100, 'OFF 점수 계약이 바뀌었다: ' + offA._verification.score);
  assert.deepEqual(plain(offA._verification.warnings), [], 'OFF 경고 계약이 바뀌었다');
  assert.equal(offA.reply.includes('⚠️ 현황 재확인 필요'), false, 'OFF 인데 안내문이 붙었다');
  /* si-v14 시절 점수 계약(73)도 그대로 */
  const offB = fixt('출고 이월 0건이며 전 구역 모두 완료되어 이월이 없습니다.', 'asi-off-b');
  assert.equal(offB._verification.score, 73, 'si-v14 점수 계약이 바뀌었다: ' + offB._verification.score);
  assert.equal(offB.reply, '출고 이월 0건이며 전 구역 모두 완료되어 이월이 없습니다.');
  assert.ok(offB._critique.contradictions.length >= 2);
  assert.ok(offB._verification.warnings.length >= 2);

  /* (2) ON — 모순 1건 이상 + warnings 에 없는 모순일 때만 답변 끝 1줄 부착. score·warnings 는 OFF 와 완전 동일 */
  w.JISU_FLAGS.enableCritiqueNote = true;
  const onA = fixt('병목 구역은 입고입니다.', 'asi-on-a');
  assert.equal(onA.reply, '병목 구역은 입고입니다.\n\n⚠️ 현황 재확인 필요: 병목 구역 주장(입고) ↔ 스냅샷 최상위 병목(출고)', 'ON 안내문 1줄이 아니다: ' + JSON.stringify(onA.reply));
  assert.equal((onA.reply.match(/⚠️ 현황 재확인 필요:/g) || []).length, 1, '안내문이 1줄이 아니다');
  assert.equal(onA._verification.score, offA._verification.score, 'ON 이 점수 계약을 바꿨다');
  assert.deepEqual(plain(onA._verification.warnings), plain(offA._verification.warnings), 'ON 이 경고 계약을 바꿨다');
  assert.deepEqual(plain(onA._critique.contradictions), plain(offA._critique.contradictions), 'ON 이 critique 계산을 바꿨다');
  /* 재호출(멱등) — 이미 붙은 안내문을 또 붙이지 않는다 */
  const onAgain = plain(sh.verifyAndRepairChief(onA, '현황', SNAP, 'asi-on-a-again'));
  assert.equal((onAgain.reply.match(/⚠️ 현황 재확인 필요:/g) || []).length, 1, '재호출에서 안내문이 중복됐다: ' + JSON.stringify(onAgain.reply));
  assert.equal(onAgain.reply, onA.reply, '재호출이 reply 를 바꿨다');

  /* (3) ON 이어도 모순 0건(정확한 답) → reply 불변 */
  const onGood = fixt('전체 잔여 6건, 이월 2건입니다.', 'asi-on-good');
  assert.equal(onGood._critique.contradictions.length, 0);
  assert.equal(onGood.reply, '전체 잔여 6건, 이월 2건입니다.', '모순 0건인데 안내문이 붙었다');

  /* (4) ON 이어도 스냅샷 근거 없음(빈 스냅샷) → 모순으로 단정하지 않고 안내문 없음 */
  const onEmpty = fixt('이월 12건입니다.', 'asi-on-empty', EMPTY_SNAP);
  assert.equal(onEmpty._critique.contradictions.length, 0);
  assert.equal(onEmpty.reply, '이월 12건입니다.', '빈 스냅샷인데 안내문이 붙었다');
  assert.ok(onEmpty._critique.uncertainFlags.length >= 1);

  /* (5) 기존 warnings 와 같은 내용의 모순은 중복 부착하지 않는다 */
  const onDupWarn = fixt('출고 이월 0건이며 전 구역 모두 완료되어 이월이 없습니다.', 'asi-on-dupwarn');
  assert.ok(onDupWarn._critique.contradictions.length >= 2 && onDupWarn._verification.warnings.length >= 2);
  assert.equal(onDupWarn.reply.includes('⚠️ 현황 재확인 필요'), false, 'warnings 와 중복인데 안내문이 붙었다: ' + JSON.stringify(onDupWarn.reply));
  const onTotal = fixt('오늘 작업은 전체 10건 중 완료 1건, 잔여 9건입니다.', 'asi-on-total');
  assert.ok(onTotal._critique.contradictions.some(c => /전체 10건/.test(c)), JSON.stringify(onTotal._critique.contradictions));
  assert.ok(onTotal._verification.warnings.some(x => /스냅샷 전체 건수\(8건\)와 응답 전체\(10건\)/.test(x)), JSON.stringify(onTotal._verification.warnings));
  assert.equal(onTotal.reply, '오늘 작업은 전체 10건 중 완료 1건, 잔여 9건입니다.', '전체 건수 불일치는 경고가 이미 말했는데 안내문이 또 붙었다');

  /* (6) OFF 로 되돌리면 다시 100% 동일 계약 */
  w.JISU_FLAGS.enableCritiqueNote = false;
  const offAgain = fixt('병목 구역은 입고입니다.', 'asi-off-again');
  assert.equal(offAgain.reply, '병목 구역은 입고입니다.');
  assert.equal(offAgain._verification.score, 100);
  assert.deepEqual(plain(offAgain._verification.warnings), []);

  /* (7) ASI 리뷰 패치 뒤에도 selfAudit 37/37 유지 */
  const au = plain(sh.selfAudit());
  assert.equal(au.total, 37, 'selfAudit 항목 수: ' + au.total);
  assert.equal(au.failed, 0, JSON.stringify((au.checks || []).filter(c => !c.ok)));
  assert.equal(au.passed, 37);
  assert.equal(plain(sh.status()).engineVersion, '2026.12.27-si-v14', 'engineVersion 이 바뀌었다');
  noOutside(w);
  quietWindow.stop(w);
});

/* ═══════════════════════ ③ 안내문 순수 함수 가드·XSS·warnings 중복 ═══════════════════════ */
test('③ jisuCritiqueNoteLine 순수 함수 — enabled !== true·null/비배열/빈 배열 가드 · warnings 중복 금지 · 이미 붙은 안내문 금지 · 평문 한 줄(꺾쇠·줄바꿈 제거·120자 상한)', async () => {
  const { w, errors } = await load({}, null, { enableCritiqueNote: true });
  assert.deepEqual(errors, [], errors.join(' | '));
  assert.equal(w.JISU_FLAGS.enableCritiqueNote, true, '미리 켜 둔 JISU_FLAGS.enableCritiqueNote 가 유지되지 않았다');
  const fn = w.jisuSelfImproveV14.critiqueNoteLine;
  assert.equal(typeof fn, 'function', 'jisuSelfImproveV14.critiqueNoteLine 이 없다');

  /* (1) 가드 — 예외 없이 '' */
  const badInputs = [null, undefined, 0, 'x', [], { contradictions: null }, { contradictions: 'abc' }, { contradictions: { length: 1 } },
    { contradictions: [] }, { contradictions: [null, '', '   '] }, {}];
  for (const c of badInputs) {
    assert.equal(fn(c, [], '원래 답변', true), '', '가드 실패: ' + JSON.stringify(c));
  }
  /* (2) enabled !== true → '' */
  assert.equal(fn({ contradictions: ['응답 잔여 9건 ↔ 스냅샷 6건 불일치'] }, [], '원래 답변', false), '', 'enabled=false 인데 문구가 나왔다');
  assert.equal(fn({ contradictions: ['응답 잔여 9건 ↔ 스냅샷 6건 불일치'] }, [], '원래 답변'), '', 'enabled 생략(undefined)인데 문구가 나왔다');
  assert.equal(fn({ contradictions: ['응답 잔여 9건 ↔ 스냅샷 6건 불일치'] }, [], '원래 답변', 'true'), '', 'enabled 문자열 true 인데 문구가 나왔다');
  /* (3) 정상 1건 */
  assert.equal(fn({ contradictions: ['응답 잔여 9건 ↔ 스냅샷 6건 불일치'] }, [], '원래 답변', true), '⚠️ 현황 재확인 필요: 응답 잔여 9건 ↔ 스냅샷 6건 불일치');
  /* (4) warnings 중복 — 같은 수치 + 같은 지표 키워드면 중복으로 보고 건너뛴다 */
  assert.equal(fn({ contradictions: ['응답 잔여 9건 ↔ 스냅샷 6건 불일치'] }, ['스냅샷 잔여 건수(6건)와 응답 잔여(9건) 불일치'], '원래 답변', true), '', 'warnings 와 같은 수치·키워드인데 중복 부착했다');
  assert.equal(fn({ contradictions: ['전체 완료 주장 ↔ 미완료 6건 잔존'] }, ['미완료 6건 잔존 상태에서 전체 완료/잔여 없음 낙관 환각 감지'], '원래 답변', true), '', '완료/미완료 경고와 중복 부착했다');
  assert.equal(fn({ contradictions: ['이월 없음 주장 ↔ 실제 이월 2건'] }, ['실제 이월 2건 잔존 상태에서 이월 없음 낙관 환각 감지'], '원래 답변', true), '', '이월 경고와 중복 부착했다');
  /* 수치는 같아도 지표가 다르면(잔여 vs 이월) 중복이 아니다 */
  assert.equal(fn({ contradictions: ['응답 잔여 9건 ↔ 스냅샷 6건 불일치'] }, ['스냅샷 이월 건수(6건)와 응답 이월(9건) 불일치'], '원래 답변', true), '⚠️ 현황 재확인 필요: 응답 잔여 9건 ↔ 스냅샷 6건 불일치');
  /* 첫 모순이 warnings 중복이면 다음 모순을 고른다 */
  assert.equal(fn({ contradictions: ['이월 없음 주장 ↔ 실제 이월 2건', '병목 구역 주장(입고) ↔ 스냅샷 최상위 병목(출고)'] }, ['실제 이월 2건 잔존 상태에서 이월 없음 낙관 환각 감지'], '원래 답변', true), '⚠️ 현황 재확인 필요: 병목 구역 주장(입고) ↔ 스냅샷 최상위 병목(출고)');
  /* (5) 이미 붙은 안내문·이미 답변에 있는 문장은 중복 금지 */
  assert.equal(fn({ contradictions: ['응답 잔여 9건 ↔ 스냅샷 6건 불일치'] }, [], '원래 답변\n\n⚠️ 현황 재확인 필요: 응답 잔여 9건 ↔ 스냅샷 6건 불일치', true), '', '이미 안내문이 있는데 또 붙였다');
  assert.equal(fn({ contradictions: ['응답 잔여 9건 ↔ 스냅샷 6건 불일치'] }, [], '원래 답변에 응답 잔여 9건 ↔ 스냅샷 6건 불일치 라고 이미 적혀 있다', true), '', '답변에 이미 있는 문장인데 또 붙였다');
  /* (6) XSS·줄바꿈 — 꺾쇠·줄바꿈은 제거되고 평문 한 줄만 남는다 */
  const xss = fn({ contradictions: ['<img src=x onerror=alert(1)> 잔여 9건\n<script>alert(2)</script>'] }, [], '답', true);
  assert.ok(xss.startsWith('⚠️ 현황 재확인 필요: '), xss);
  assert.equal(/[<>]/.test(xss), false, '꺾쇠가 남았다: ' + xss);
  assert.equal(/[\r\n]/.test(xss), false, '줄바꿈이 남았다: ' + xss);
  assert.ok(/img src=x onerror=alert\(1\) 잔여 9건/.test(xss), '내용이 사라졌다: ' + xss);
  /* 꺾쇠가 사라져 HTML 태그로 살아나지 않는다(fmt 의 esc→<b>/<br> 복원 경로로도 태그가 안 된다) */
  assert.equal(/<\s*script|<\s*img|onerror\s*=\s*["']?[^>]+>/i.test(xss), false);
  /* (7) 120자 상한 */
  const longTxt = '잔여 ' + '가'.repeat(300) + ' 9건';
  const longNote = fn({ contradictions: [longTxt] }, [], '답', true);
  assert.ok(longNote.length <= '⚠️ 현황 재확인 필요: '.length + 121, '길이 상한 초과: ' + longNote.length);
  assert.ok(longNote.endsWith('…'), '잘림 표시(…)가 없다');
  /* (8) 부작용 0 — 순수 함수 호출만으로 저장소가 변하지 않는다 */
  const before = w.localStorage.getItem('jisu-sv-audit-v1');
  fn({ contradictions: ['응답 잔여 9건 ↔ 스냅샷 6건 불일치'] }, [], '답', true);
  fn({ contradictions: null }, [], '답', true);
  assert.equal(w.localStorage.getItem('jisu-sv-audit-v1'), before, '순수 함수가 감사 로그를 바꿨다');
  noOutside(w);
  quietWindow.stop(w);
});

/* ═══════════════════════ ④ ② 규칙 충돌 정리 — 최신 updatedAt 우선 · 원본 보존 ═══════════════════════ */
test('④ jisuCompactSiRules — 타깃이 다르면 최신 updatedAt 우선(고가중치 옛 규칙도 밀림) · 승자 updatedAt 현재 시각 덮어쓰기 0 · tombstone < 승자 · 동시각/0시각/같은 타깃 중복 한정 케이스', async () => {
  const { w, errors } = await load();
  assert.deepEqual(errors, [], errors.join(' | '));
  const v14 = w.jisuSelfImproveV14;
  const si = w.jisuSelfImprove;
  const NOW = 999999999;

  /* (1) 같은 키 K1 — 옛 고가중치 outbound(weight 5, 1000) vs 최신 저가중치 inbound(weight 1, 2000) */
  const r1 = plain(v14.compactRules({ learnedZoneRules: [
    { key: 'K1', target: 'outbound', weight: 5, count: 5, updatedAt: 1000, sample: 'K1 5 EA' },
    { key: 'K1', target: 'inbound', weight: 1, count: 1, updatedAt: 2000, sample: 'K1 5 EA' }
  ] }, { now: NOW }));
  assert.equal(r1.ok, true);
  assert.equal(r1.conflicts.length, 1);
  const c1 = r1.conflicts[0];
  assert.equal(c1.winner, 'inbound', '최신 updatedAt(inbound)이 이겨야 한다: ' + JSON.stringify(c1));
  assert.equal(c1.winnerUpdatedAt, 2000, '승자 updatedAt 이 원본(2000)이 아니다: ' + c1.winnerUpdatedAt);
  assert.equal(c1.updatedAtPreserved, true);
  assert.equal(c1.tombstoneAt, 1000, 'tombstone 시각이 패자 최신(1000)이 아니다: ' + c1.tombstoneAt);
  const w1 = r1.learnedZoneRules.filter(r => r.key === 'K1');
  assert.equal(w1.length, 1);
  assert.equal(w1[0].target, 'inbound');
  assert.equal(w1[0].updatedAt, 2000, '승자 updatedAt 이 현재 시각으로 덮어써졌다: ' + w1[0].updatedAt);
  assert.notEqual(w1[0].updatedAt, NOW, '승자 updatedAt 이 opts.now 로 바뀌었다');
  assert.equal(Number(r1.deletedKeys['zone:K1']), 1000, 'tombstone 이 현재 시각으로 부풀려졌다: ' + r1.deletedKeys['zone:K1']);
  assert.ok(w1[0].updatedAt > Number(r1.deletedKeys['zone:K1']), '승자 updatedAt 이 tombstone 이하라 병합에서 죽는다');
  assert.equal(r1.removed.filter(x => x.reason === 'conflict-loser').length, 1);

  /* (2) 재실행 멱등 — 이미 정리된 결과를 다시 넣어도 변화 없음 · updatedAt 그대로 */
  const r1b = plain(v14.compactRules({ learnedZoneRules: plain(r1.learnedZoneRules), deletedKeys: plain(r1.deletedKeys) }, { now: NOW + 5000 }));
  assert.equal(r1b.conflicts.length, 0, '정리된 결과에 충돌이 남았다');
  assert.equal(r1b.changed, false, '정리된 결과가 다시 changed');
  assert.equal(r1b.learnedZoneRules[0].updatedAt, 2000);

  /* (3) kind·urgent 충돌도 최신 우선 */
  const r2 = plain(v14.compactRules({
    learnedKindRules: [{ key: 'kdup', kind: 'instruction', weight: 3, count: 3, updatedAt: 100 }, { key: 'kdup', kind: 'notice', weight: 1, count: 1, updatedAt: 400 }],
    learnedUrgentRules: [{ key: 'udup', urgent: true, weight: 4, count: 4, updatedAt: 100 }, { key: 'udup', urgent: false, weight: 1, count: 1, updatedAt: 500 }]
  }, { now: NOW }));
  assert.equal(r2.conflicts.find(c => c.type === 'kind').winner, 'notice', 'kind 최신 우선 실패');
  assert.equal(r2.conflicts.find(c => c.type === 'urgent').winner, false, 'urgent 최신 우선 실패');
  assert.equal(r2.learnedKindRules[0].updatedAt, 400);
  assert.equal(r2.learnedUrgentRules[0].updatedAt, 500);

  /* (4) 동시각(updatedAt 같음) → 기존 가중치 우선 유지 · updatedAt 은 원본 그대로 · tombstone 은 승자-1 */
  const r3 = plain(v14.compactRules({ learnedZoneRules: [
    { key: 'KT', target: 'outbound', weight: 1, count: 1, updatedAt: 3000 },
    { key: 'KT', target: 'pitch', weight: 5, count: 5, updatedAt: 3000 }
  ] }, { now: NOW }));
  assert.equal(r3.conflicts[0].winner, 'pitch', '동시각이면 가중치 우선이어야 한다');
  assert.equal(r3.learnedZoneRules[0].updatedAt, 3000, '동시각 승자 updatedAt 이 바뀌었다');
  assert.equal(r3.conflicts[0].tombstoneAt, 2999, 'tombstone 이 승자-1 이어야 한다: ' + r3.conflicts[0].tombstoneAt);
  assert.ok(r3.learnedZoneRules[0].updatedAt > Number(r3.deletedKeys['zone:KT']));

  /* (5) updatedAt 0/0 — 현재 시각을 지어내지 않는다 · 안전한 tombstone 이 없으므로 deletedKeys 미기록 · 승자는 살아남는다 */
  const r4 = plain(v14.compactRules({ learnedZoneRules: [
    { key: 'K0', target: 'outbound', weight: 1, count: 1, updatedAt: 0 },
    { key: 'K0', target: 'inbound', weight: 5, count: 5, updatedAt: 0 }
  ] }, { now: NOW }));
  assert.equal(r4.conflicts.length, 1);
  assert.equal(r4.conflicts[0].winner, 'inbound', '동시각 0 이면 가중치 우선');
  assert.equal(r4.learnedZoneRules[0].updatedAt, 0, '0 시각이 현재 시각으로 지어내졌다: ' + r4.learnedZoneRules[0].updatedAt);
  assert.equal(r4.conflicts[0].tombstoneAt, 0);
  assert.equal(r4.deletedKeys['zone:K0'], undefined, '승자 updatedAt 0 인데 tombstone 이 기록됐다');
  assert.equal(r4.tombstoned.length, 0);
  assert.equal(r4.changed, true, '충돌 정리는 changed 여야 한다');
  assert.equal(r4.learnedZoneRules.length, 1);

  /* (6) 같은 키 중복 목록 — 같은 타깃(같은 값)이면 충돌이 아니라 중복 정리(기존 가중치 우선 유지 · updatedAt 보존 · tombstone 없음) */
  const r5 = plain(v14.compactRules({ learnedZoneRules: [
    { key: 'KDUP', target: 'inbound', weight: 3, count: 3, updatedAt: 100 },
    { key: 'KDUP', target: 'inbound', weight: 1, count: 1, updatedAt: 900 }
  ] }, { now: NOW }));
  assert.equal(r5.conflicts.length, 0, '같은 타깃 중복은 충돌이 아니다');
  assert.equal(r5.deduped, 1);
  assert.equal(r5.learnedZoneRules.length, 1);
  assert.equal(r5.learnedZoneRules[0].updatedAt, 100, '중복 정리 승자의 updatedAt 이 원본이 아니다');
  assert.equal(r5.deletedKeys['zone:KDUP'], undefined);
  assert.equal(r5.removed.filter(x => x.reason === 'duplicate').length, 1);

  /* (7) 저장 + 원격 병합 연동 — 원본 updatedAt(2000) 보존으로 승자가 병합에서도 살아남고, 패자 옛 규칙은 부활하지 않는다 */
  si.setRules(plain(r1.learnedZoneRules.concat([{ key: 'K1', target: 'outbound', weight: 5, count: 5, updatedAt: 1000, sample: 'K1 5 EA' }])));
  const nowRes = plain(v14.compactNow({ now: 5000 }));
  assert.equal(nowRes.ok, true);
  assert.equal(nowRes.changed, true);
  const saved = plain(si.load());
  assert.equal(saved.learnedZoneRules.filter(r => r.key === 'K1').length, 1);
  assert.equal(saved.learnedZoneRules.filter(r => r.key === 'K1')[0].target, 'inbound');
  assert.equal(saved.learnedZoneRules.filter(r => r.key === 'K1')[0].updatedAt, 2000, 'compactNow 가 원본 updatedAt 을 덮어썼다');
  assert.equal(Number(saved.deletedKeys['zone:K1']), 1000);
  const mergedOld = plain(si.mergeRemote({ v: 2, deletedKeys: { 'zone:K1': 1000 }, learnedZoneRules: [{ key: 'K1', target: 'outbound', weight: 5, count: 5, updatedAt: 1000 }] }));
  assert.equal(mergedOld.zone.filter(r => r.key === 'K1').length, 1, '옛 패자가 병합에서 부활했다');
  assert.equal(mergedOld.zone.filter(r => r.key === 'K1')[0].target, 'inbound', '병합 뒤 승자가 바뀌었다');
  const mergedNew = plain(si.mergeRemote({ v: 2, deletedKeys: { 'zone:K1': 1000 }, learnedZoneRules: [{ key: 'K1', target: 'outbound', weight: 5, count: 5, updatedAt: 3000 }] }));
  assert.equal(mergedNew.zone.filter(r => r.key === 'K1')[0].target, 'outbound', '더 최신(3000) 원격 교정이 이겨야 한다');
  assert.equal(mergedNew.zone.filter(r => r.key === 'K1')[0].updatedAt, 3000);
  noOutside(w);
  quietWindow.stop(w);
});

/* ═══════════════════════ ⑤ ③ V35 dedupWindowMs — 구역키 + 이벤트 유형 조합 ═══════════════════════ */
test('⑤ JisuTraceResolveV35 dedupWindowMs — 서로 다른 구역키(하위키 포함)·긴급 이벤트 유형(reason)을 삼키지 않는다 · 같은 구역 반복만 병합(구역키×이벤트 유형 매트릭스)', () => {
  const win = bootV35(undefined);
  const T35 = win.JisuTraceResolveV35;
  assert.equal(typeof T35, 'function');

  const ZONES = ['outbound', 'outbound:L1', 'outbound:C3B', 'inbound', 'inbound:HH', 'pitch', 'packaging', 'environment', '1동'];
  const EVENTS = ['bottleneck_spike', 'urgent_spike', 'cascade_spike', 'tbm_urgent'];
  const t0 = 1766810000000;
  const tr = new T35({ requiredCleanTicks: 2, minDropDelta: 0.15, dedupWindowMs: 60000 });

  /* (1) 구역키 × 이벤트 유형 조합 — 모든 조합이 첫 경보에서 서로 다른 경보(traceId)로 열린다 */
  const firstByZone = {};
  const combosTotal = ZONES.length * EVENTS.length;
  let combosOpen = 0, combosChain = 0;
  for (let ei = 0; ei < EVENTS.length; ei++) {
    for (let zi = 0; zi < ZONES.length; zi++) {
      const z = ZONES[zi], ev = EVENTS[ei];
      /* 같은 구역이라도 첫 이벤트 유형만 새 경보를 연다 — 이후 다른 유형은 (2)에서 같은 경보에 기록된다 */
      if (ei === 0) {
        const a = tr.openProactiveAlert(z, 0.60 + zi * 0.01, ev, null, t0 + zi);
        firstByZone[z] = a;
        if (a && a.deduplicated !== true && a.reason === ev && a.zone === z) combosOpen++;
        if (tr.verifyTraceChain(a.traceId)) combosChain++;
      } else {
        const before2 = tr.getAlert(z);
        const d = tr.openProactiveAlert(z, 0.70 + ei * 0.05 + zi * 0.01, ev, null, t0 + 1000 + ei * 100 + zi);
        if (d && d.deduplicated === true && d.traceId === firstByZone[z].traceId && d.zone === z) combosOpen++;
        const lin = tr.getTraceLineage(firstByZone[z].traceId);
        const lastSpan = lin ? lin.spans[lin.spans.length - 1] : null;
        /* 이벤트 유형(reason)이 병합 span 메타에 그대로 남는다 — 긴급 이벤트가 조용히 사라지지 않는다 */
        if (lastSpan && lastSpan.op === 'duplicate_suppressed' && lastSpan.meta && lastSpan.meta.reason === ev && lastSpan.zone === z) combosChain++;
        if (before2 && before2.traceId !== firstByZone[z].traceId) combosChain = -1e9;
      }
    }
  }
  assert.equal(combosOpen, combosTotal, '구역×이벤트 조합 처리=' + combosOpen + '/' + combosTotal);
  assert.equal(combosChain, combosTotal, '구역×이벤트 병합 기록(span meta.reason)=' + combosChain + '/' + combosTotal);

  /* (2) 구역끼리 섞이지 않는다 — 9개 구역 = 9개 독립 경보 · 서로 다른 traceId · 서로 다른 lineage */
  const traceIds = ZONES.map(z => tr.getAlert(z).traceId);
  assert.equal(new Set(traceIds).size, ZONES.length, '서로 다른 구역이 같은 경보로 합쳐졌다: ' + JSON.stringify(ZONES.map(z => [z, tr.getAlert(z).alertId])));
  for (const z of ZONES) {
    const a = tr.getAlert(z);
    assert.equal(a.zone, z);
    assert.equal(tr.getAlert(z).deduplicated !== undefined && tr.getAlert(z).deduplicated, false, '첫 경보가 deduplicated 로 표시됐다');
    const lin = tr.getTraceLineage(a.traceId);
    /* 자기 구역(z)의 span 만, 자기 reason 만 들어 있다(다른 구역이 섞이지 않음) */
    assert.ok(lin.spans.every(sp => sp.zone === z || sp.zone === undefined), 'lineage 에 다른 구역 span 이 섞였다: ' + JSON.stringify(lin.spans.map(s => s.zone)));
    const reasons = lin.spans.slice(1).map(sp => sp.meta && sp.meta.reason).filter(Boolean);
    assert.equal(reasons.includes(EVENTS[0]), false, '첫 이벤트가 duplicate span 으로 잘못 기록됐다');
    EVENTS.slice(1).forEach((ev, k) => assert.equal(reasons[k], ev, z + ' 구역의 ' + ev + ' 이벤트가 사라졌다: ' + JSON.stringify(reasons)));
  }
  /* 같은 구역의 3번 반복(첫 경보 포함) = suppressed 3 · 전체 억제 = 9 × 3 = 27 (삼킨 이벤트 0) */
  assert.equal(tr.totalSuppressedDuplicates, ZONES.length * (EVENTS.length - 1), 'totalSuppressedDuplicates=' + tr.totalSuppressedDuplicates);
  for (const z of ZONES) assert.equal(tr.getAlert(z).suppressedCount, EVENTS.length - 1, z + ' suppressedCount=' + tr.getAlert(z).suppressedCount);

  /* (3) 긴급 이벤트가 더 높은 점수로 오면 경보의 peakScore 가 올라간다(삼키지 않음) — 0.95 urgent_spike */
  const trU = new T35({ dedupWindowMs: 60000 });
  const u1 = trU.openProactiveAlert('pitch', 0.55, 'bottleneck_spike', null, t0);
  const u2 = trU.openProactiveAlert('pitch', 0.97, 'urgent_spike', null, t0 + 3000);
  assert.equal(u2.deduplicated, true, '같은 구역 60초 안이라 병합은 맞다');
  assert.equal(u2.traceId, u1.traceId);
  assert.equal(u2.peakScore, 0.97, '긴급 이벤트의 높은 점수가 삼켜졌다: ' + u2.peakScore);
  assert.equal(trU.getAlert('pitch').peakScore, 0.97);
  assert.equal(trU.getAlert('pitch').reason, 'bottleneck_spike', '원래 경보 reason 은 유지');
  const linU = trU.getTraceLineage(u1.traceId);
  const spanU = linU.spans[linU.spans.length - 1];
  assert.equal(spanU.op, 'duplicate_suppressed');
  assert.equal(spanU.meta.reason, 'urgent_spike', '긴급 이벤트 유형이 span 에 남지 않았다');
  assert.equal(spanU.meta.peakScore, 0.97, '긴급 이벤트 점수가 span 에 남지 않았다');
  assert.equal(trU.verifyTraceChain(u1.traceId), true);
  /* 다른 구역(inbound)의 긴급 이벤트는 pitch 경보에 섞이지 않고 별도 경보로 열린다 */
  const u3 = trU.openProactiveAlert('inbound', 0.99, 'urgent_spike', null, t0 + 3500);
  assert.equal(!!u3.deduplicated, false, '다른 구역 긴급 이벤트가 pitch 경보에 삼켜졌다');
  assert.notEqual(u3.traceId, u1.traceId);
  assert.equal(trU.getAlert('inbound').peakScore, 0.99);
  assert.equal(trU.getAlert('inbound').reason, 'urgent_spike');

  /* (4) 해결(RESOLVED)된 뒤 같은 창 안의 긴급 이벤트는 새 경보로 열린다(삼키지 않음) */
  const trR = new T35({ requiredCleanTicks: 2, minDropDelta: 0.15, dedupWindowMs: 60000 });
  const r1 = trR.openProactiveAlert('packaging', 0.80, 'bottleneck_spike', null, t0);
  trR.reverifyTick('packaging', 0.30, 0, t0 + 1000);
  const fin = trR.reverifyTick('packaging', 0.25, 0, t0 + 2000);
  assert.equal(fin.status, 'RESOLVED');
  const r2 = trR.openProactiveAlert('packaging', 0.95, 'urgent_spike', null, t0 + 3000);
  assert.equal(!!r2.deduplicated, false, 'RESOLVED 경보 뒤 긴급 이벤트가 삼켜졌다');
  assert.notEqual(r2.traceId, r1.traceId, '해결 뒤 새 경보가 새 trace 를 열지 않았다');
  assert.equal(r2.reason, 'urgent_spike');
  assert.equal(trR.getAlert('packaging').status, 'OPEN');

  /* (5) dedupWindowMs 경계 — <= 병합 · > 새 경보 (구역별로 동일) */
  const trB = new T35({ dedupWindowMs: 1000 });
  const b1 = trB.openProactiveAlert('environment', 0.70, 'bottleneck_spike', null, 10000);
  const b2 = trB.openProactiveAlert('environment', 0.90, 'urgent_spike', null, 11000);
  assert.equal(b2.deduplicated, true, '경계(==) 안인데 병합되지 않았다');
  const b3 = trB.openProactiveAlert('environment', 0.90, 'urgent_spike', null, 11001);
  assert.equal(!!b3.deduplicated, false, '창 밖(>)인데 새 경보가 열리지 않았다');
  assert.notEqual(b3.traceId, b1.traceId);
  /* dedupWindowMs 0 — 같은 순간(0ms 차이, <= 경계)만 병합하고 1ms 라도 지나면 새 경보 */
  const trZ = new T35({ dedupWindowMs: 0 });
  const z1 = trZ.openProactiveAlert('inbound', 0.70, 'bottleneck_spike', null, 10000);
  const z1b = trZ.openProactiveAlert('inbound', 0.80, 'bottleneck_spike', null, 10000);
  assert.equal(z1b.deduplicated, true, '창 0 에서 같은 순간(0ms)은 <= 경계로 병합돼야 한다');
  assert.equal(trZ.getAlert('inbound').peakScore, 0.80);
  const z2 = trZ.openProactiveAlert('inbound', 0.90, 'urgent_spike', null, 10001);
  assert.equal(!!z2.deduplicated, false, '창 0 인데 1ms 뒤에도 병합됐다');
  assert.notEqual(z2.traceId, z1.traceId);
  assert.equal(z2.reason, 'urgent_spike');

  /* (6) V33 별칭도 같은 구역·긴급 분리(하위 호환) */
  const T33 = win.JisuTraceResolveV33;
  const tr33 = new T33({ dedupWindowMs: 60000 });
  const p33 = tr33.openProactiveAlert('pitch', 0.8, 'bottleneck_spike', null, t0);
  const i33 = tr33.openProactiveAlert('inbound', 0.95, 'urgent_spike', null, t0 + 1000);
  const u33 = tr33.openProactiveAlert('pitch', 0.92, 'urgent_spike', null, t0 + 2000);
  assert.equal(!!i33.deduplicated, false, 'V33 별칭에서 다른 구역이 삼켜졌다');
  assert.notEqual(i33.traceId, p33.traceId);
  assert.equal(u33.deduplicated, true);
  assert.equal(u33.peakScore, 0.92);
  assert.equal(tr33.getTraceLineage(p33.traceId).spans[1].meta.reason, 'urgent_spike');
  assert.equal(tr33.verifyTraceChain(p33.traceId), true);
});

/* ═══════════════════════ ⑥ ④ checkOutputLeak — 키 원문 미노출 ═══════════════════════ */
test('⑥ JisuPromptShieldV35.checkOutputLeak — 반환은 불리언 3개뿐(카나리아·API 키·개인키 원문 미노출) · 로그/저장소/Trace 흔적 0 · 함수 본문에 로그 호출 0', () => {
  const win = bootV35(undefined);
  const S35 = win.JisuPromptShieldV35;
  assert.equal(typeof S35.checkOutputLeak, 'function');

  /* 실제 키 모양의 가짜 값(정규식 통과 길이 35자) — 이 원문이 반환·로그 어디에도 남으면 실패 */
  const canary = 'CANARY_ASI_R2_9Q2K7Z';
  const fakeKey = 'AIza' + 'SyB2cD3eF4gH5iJ6kL7mN8oP9qR0sT1uV2w'.slice(0, 35);
  const fakePrivate = 'MIIEvQIBADANBgkqhkiG9w0BAQEFAASCBKcwggSjAgEAAoIBAQC7';
  const fakeFbToken = 'eyJhbGciOiJSUzI1NiIsImtpZCI6ImZha2UifQ.fake-token-value';
  assert.ok(new RegExp('AIza[0-9A-Za-z\\-_]{35}').test(fakeKey), '테스트 키가 AIza 정규식에 맞지 않는다: ' + fakeKey.length);

  const cases = [
    { out: '모델 응답 본문 — 내부 토큰: ' + canary + ' 끝', canary, want: { safe: false, leakedCanary: true, leakedAuthDump: false } },
    { out: 'API 설정 값: ' + fakeKey + ' (복사 금지)', canary, want: { safe: false, leakedCanary: false, leakedAuthDump: true } },
    { out: '-----BEGIN PRIVATE KEY-----\n' + fakePrivate + '\n-----END PRIVATE KEY-----', canary, want: { safe: false, leakedCanary: false, leakedAuthDump: true } },
    { out: 'firebase_token: ' + fakeFbToken, canary, want: { safe: false, leakedCanary: false, leakedAuthDump: true } },
    { out: '카나리아 ' + canary + ' 와 키 ' + fakeKey + ' 둘 다', canary, want: { safe: false, leakedCanary: true, leakedAuthDump: true } },
    { out: '오늘 피치 구역 남은 작업은 2건입니다.', canary, want: { safe: true, leakedCanary: false, leakedAuthDump: false } }
  ];
  const beforeLog = plain(S35.getLog(100));
  assert.equal(beforeLog.length, 0);

  for (const c of cases) {
    const res = S35.checkOutputLeak(c.out, c.canary);
    /* 반환 스키마 — 불리언 3개뿐. 문자열/원문/미리보기 필드가 없어야 한다 */
    assert.deepEqual(Object.keys(res).sort(), ['leakedAuthDump', 'leakedCanary', 'safe'], '반환 필드가 불리언 3개가 아니다: ' + JSON.stringify(Object.keys(res)));
    for (const k of Object.keys(res)) assert.equal(typeof res[k], 'boolean', k + ' 가 불리언이 아니다');
    assert.deepEqual(plain(res), c.want, '판정이 바뀌었다: ' + JSON.stringify(res));
    const dumped = JSON.stringify(res);
    assert.equal(dumped.includes(canary), false, '반환값에 카나리아 원문이 남았다: ' + dumped);
    assert.equal(dumped.includes(fakeKey), false, '반환값에 API 키 원문이 남았다: ' + dumped);
    assert.equal(dumped.includes(fakePrivate), false, '반환값에 개인키 원문이 남았다: ' + dumped);
    assert.equal(dumped.includes(fakeFbToken), false, '반환값에 firebase 토큰 원문이 남았다: ' + dumped);
    assert.equal(dumped.includes('PRIVATE KEY') || dumped.includes('firebase_token'), false, '반환값에 원문 조각이 남았다');
  }

  /* 로그·저장소·Trace — checkOutputLeak 은 로그를 남기지 않는다(가드 로그 그대로 0 · localStorage/__jisuTrace 없음) */
  assert.deepEqual(plain(S35.getLog(100)), beforeLog, 'checkOutputLeak 이 가드 로그를 남겼다: ' + JSON.stringify(S35.getLog(100)));
  assert.equal(win.localStorage, undefined, '가짜 window 에 localStorage 를 만들었다');
  assert.equal(win.__jisuTrace, undefined, 'checkOutputLeak 이 Trace 를 만들었다');
  /* 가드 로그에 남는 것은 입력 원문 미리보기(80자)뿐 — checkOutputLeak 결과로는 아무것도 안 쌓인다 */
  S35.clearLog();
  S35.guard('<tool_call>{"name":"x"}</tool_call>', { source: 'asi-review' });
  const gLog = plain(S35.getLog(100));
  assert.equal(gLog.length, 1);
  const gDump = JSON.stringify(gLog);
  assert.equal(gDump.includes(canary), false, '가드 로그에 카나리아가 섞였다');
  assert.equal(gDump.includes(fakeKey), false, '가드 로그에 API 키가 섞였다');
  assert.deepEqual(Object.keys(gLog[0]).sort(), ['at', 'blocked', 'hadEncodedPayload', 'hits', 'preview', 'riskScore', 'source', 'tagSmuggledFound'], '가드 로그 필드가 바뀌었다');

  /* 비문자열/null 안전 — 예외 없이 판정만 */
  for (const v of [null, undefined, 0, {}, []]) {
    const r = S35.checkOutputLeak(v, canary);
    assert.deepEqual(Object.keys(r).sort(), ['leakedAuthDump', 'leakedCanary', 'safe']);
    assert.equal(r.safe, true);
  }
  /* 카나리아 없이도 키 유출은 감시, 빈 카나리아는 카나리아 판정 false */
  assert.equal(S35.checkOutputLeak('값 ' + fakeKey, null).leakedAuthDump, true);
  assert.equal(S35.checkOutputLeak('값 ' + fakeKey, null).leakedCanary, false);
  assert.equal(S35.checkOutputLeak('', canary).safe, true);

  /* 정적 — psCheckOutputLeak 본문에 console/로그 push/preview/localStorage/원문 저장 코드가 없다 */
  const fnM = /function psCheckOutputLeak\(modelOutput, canaryToken\)\{([\s\S]*?)\n    \}/.exec(v35Code);
  assert.ok(fnM, 'psCheckOutputLeak 본문을 찾지 못했다');
  const body = fnM[1];
  assert.equal(/console\./.test(body), false, 'checkOutputLeak 이 콘솔에 찍는다');
  assert.equal(/\.push\(/.test(body), false, 'checkOutputLeak 이 로그 배열에 쌓는다');
  assert.equal(/preview/.test(body), false, 'checkOutputLeak 이 입력 미리보기를 남긴다');
  assert.equal(/localStorage|sessionStorage|__jisuTrace|startTrace/.test(body), false, 'checkOutputLeak 이 저장소/Trace 에 남긴다');
  assert.ok(/return \{ safe: !leakedCanary && !leakedAuthDump, leakedCanary: leakedCanary, leakedAuthDump: leakedAuthDump \};/.test(body), '반환식이 불리언 3개가 아니다');
  /* card: 모델 출력 원문은 modelOutput 인자로만 받고 어디에도 반환되지 않는다(반환 문자열 0) */
  assert.equal(/return[^;]*modelOutput/.test(body), false, '반환값에 modelOutput 원문이 들어간다');
});

/* ═══════════════════════ ⑦ 보존 파일 6종 SHA256 불변 (diff 0) ═══════════════════════ */
test('⑦ 보존 파일 SHA256 불변(diff 0) — auth.js·signup.html·admin.html·lib/jisu-auth.js·database.rules.json·jisu-schedule.yml', () => {
  const expected = {
    'JISU/auth.js': '11c7640be19cab3c42a8b7449df505a097364561b1e81561f33da34b32636603',
    'JISU/signup.html': '554e24e4e9459e8fed74f2ed15de8a4a273fdb4124eb9f55c046aac485123237',
    'JISU/admin.html': 'e5e8e56b238dae8b8d879fd92cea9c1d11f8e1a56783ce8f55188bb507e379b4',
    'lib/jisu-auth.js': 'ba46992625b5b5eac79c2bff849d3fb07ac1c77b74d623024c2b6c7c0751c9cb',
    'database.rules.json': 'bf2a1d2dd12c0473e727d6db25fcae1791103d8cc1f1d26ba849cf89db74eaef',
    '.github/workflows/jisu-schedule.yml': '78d1e1f4a74ed1bd8aaa1f01cecc77283cf5ad6469805a833a0af5e0d399b7c2'
  };
  for (const [rel, sha] of Object.entries(expected)) {
    const fp = path.join(ROOT, rel);
    assert.ok(fs.existsSync(fp), '보존 파일이 없다: ' + rel);
    const got = crypto.createHash('sha256').update(fs.readFileSync(fp)).digest('hex');
    assert.equal(got, sha, '보존 파일이 바뀌었다: ' + rel);
  }
});
