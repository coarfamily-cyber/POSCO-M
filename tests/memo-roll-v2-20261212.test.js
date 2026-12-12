// 실행: node --test tests/memo-roll-v2-20261212.test.js
// 2026-12-12 수뽕 님 첨부(`지수 통합 관제 상황실-654971f4…html`, 기준 c454d17) — memoRollArm/memoRollStop 개선.
//   ① 재진입 시 실제 항목(.hm-item)은 복원하고 복제본(.hm-clone)만 지운다(항목이 사라지던 문제) + 높이 초기화
//   ② 목록 높이를 '지금 보이는 항목' 높이로 .35s 동안 따라가게 한다 → 1줄/2줄 항목이 섞여도 잘리지 않는다
//   ③ 숨김(0px) 상태에서 0px 로 붕괴하지 않는다(firstH<=0 가드 · !offs.length 재측정)
//   ④ 순환 직전 타이머(hmRollWrapTimer)를 전역으로 두고 stop 에서 함께 정리, rAF 안에서 track.isConnected 확인
// jsdom 은 레이아웃이 없어 offsetHeight/offsetTop 이 0 이므로, 이 테스트는 항목 높이를 직접 심어 실제 롤링을 흉내 낸다.
// (네트워크·운영 Firebase·푸시 무접촉)
const fs = require('fs');
const path = require('path');
const assert = require('assert/strict');
const { test } = require('node:test');
const { JSDOM } = require('jsdom');

const FILE = process.argv[2] && !process.argv[2].endsWith('.test.js') ? process.argv[2] : path.join(__dirname, '..', 'JISU', 'index.html');
const html = fs.readFileSync(FILE, 'utf8');

const A = html.indexOf('    var hmRollTimer=null');
const B = html.indexOf("    window.addEventListener('resize',()=>{ try{ if(hmRollRedraw)");
assert.ok(A > 0 && B > A, 'memoRoll 스크립트 구간을 찾지 못했다');
const ROLL_JS = html.slice(A, B);

/* ── ① 소스 사양 ───────────────────────────────────────────────────────── */
test('① 소스 — hmRollWrapTimer 전역·stop 정리·재진입 복원·높이 전환·0px 가드', () => {
  assert.match(ROLL_JS, /var hmRollTimer=null, hmRollWrapTimer=null, hmRollRedraw=null;/, 'hmRollWrapTimer 전역이 없다');
  assert.match(ROLL_JS, /function memoRollStop\(\)\{\s*if\(hmRollTimer\)\{ clearInterval\(hmRollTimer\); hmRollTimer=null; \}\s*if\(hmRollWrapTimer\)\{ clearTimeout\(hmRollWrapTimer\); hmRollWrapTimer=null; \}/,
    'memoRollStop 이 순환 타이머를 정리하지 않는다');
  /* 재진입: 복제본이 아닌 실제 항목을 목록으로 되돌린 뒤 옛 트랙을 지운다 */
  assert.match(ROLL_JS, /const oldTrack=list\.querySelector\('\.hm-track'\);/, '옛 트랙을 찾지 않는다');
  assert.match(ROLL_JS, /ch\.classList\.contains\('hm-item'\)&&!ch\.classList\.contains\('hm-clone'\)\) list\.appendChild\(ch\);/, '실제 항목 복원이 없다');
  assert.match(ROLL_JS, /list\.style\.height='';\s*oldTrack\.remove\(\);/, '높이 초기화·옛 트랙 제거 순서가 다르다');
  /* 항목별 높이 */
  assert.match(ROLL_JS, /list\.style\.transition='height \.35s ease';/, '높이 전환이 없다');
  assert.match(ROLL_JS, /const applyHeight=\(curIdx\)=>\{\s*const target=items\[curIdx%items\.length\];/, 'applyHeight 가 보이는 항목을 고르지 않는다');
  assert.match(ROLL_JS, /if\(h>0\) list\.style\.height=Math\.round\(h\)\+'px';/, 'applyHeight 가 0px 를 쓰지 않게 막지 않았다(또는 높이 적용이 없다)');
  /* 0px 붕괴 가드 */
  assert.match(ROLL_JS, /const firstH=items\[0\]\.offsetHeight;\s*if\(firstH<=0\) return false;/, '숨김(0px) 가드가 없다');
  assert.match(ROLL_JS, /if\(!offs\.length && !measure\(\)\) return;/, '오프셋이 비었을 때 재측정하지 않는다');
  /* 순환 타이머·연결 확인 */
  assert.match(ROLL_JS, /if\(hmRollWrapTimer\) clearTimeout\(hmRollWrapTimer\);\s*hmRollWrapTimer=setTimeout\(/, '순환 타이머를 전역으로 잡지 않는다');
  assert.match(ROLL_JS, /if\(!list\.isConnected\) return;/, '순환 대기 중 목록 분리 확인이 없다');
  assert.match(ROLL_JS, /if\(track\.isConnected\) track\.style\.transition=/, 'rAF 안 track.isConnected 확인이 없다');
  assert.match(ROLL_JS, /applyHeight\(0\);/, '순환 뒤 높이를 첫 항목으로 되돌리지 않는다');
  /* 옛 구현의 한 가지 높이 고정(oneH)은 사라져야 한다 */
  assert.ok(!/oneH/.test(ROLL_JS), '옛 oneH 고정 높이가 남아 있다');
  assert.ok(!/let idx=0, wrapTimer=null/.test(ROLL_JS), '옛 지역 wrapTimer 가 남아 있다');
});

/* ── ② jsdom 하네스 ────────────────────────────────────────────────────── */
function boot(heights, tops) {
  const items = heights.map((h, i) =>
    `<div class="hm-item"><button type="button" class="hm-body">항목 ${i + 1}</button>`
    + `<button type="button" class="hm-ack">확인</button></div>`).join('');
  const dom = new JSDOM(`<!doctype html><html><body>
    <div class="home-memo"><div class="hm-list">${items}</div></div>
    <script>
      window.__ticks=[]; window.__timeouts=[]; window.__clearedIv=[]; window.__clearedTo=[];
      window.setInterval=(fn,ms)=>{ window.__ticks.push({fn,ms}); return 900+window.__ticks.length; };
      window.clearInterval=(id)=>{ window.__clearedIv.push(id); };
      window.setTimeout=(fn,ms)=>{ window.__timeouts.push({fn,ms,id:700+window.__timeouts.length}); return 700+window.__timeouts.length; };
      window.clearTimeout=(id)=>{ window.__clearedTo.push(id); };
      window.requestAnimationFrame=(fn)=>{ fn(0); return 1; };
    </scr` + `ipt>
    <script>${ROLL_JS}</scr` + `ipt></body></html>`, { runScripts: 'dangerously', pretendToBeVisual: true });
  const w = dom.window, doc = w.document;
  const list = doc.querySelector('.hm-list');
  const els = [...list.querySelectorAll('.hm-item')];
  /* 레이아웃 흉내: 항목마다 높이·위치를 심는다 */
  els.forEach((el, i) => {
    Object.defineProperty(el, 'offsetHeight', { get: () => heights[i], configurable: true });
    Object.defineProperty(el, 'offsetTop', { get: () => tops[i], configurable: true });
  });
  return { dom, w, doc, list, els };
}

const H1 = 51, H2 = 96;           // 1줄 51px · 2줄 96px
const HEIGHTS = [H1, H2, H1];     // 1줄 → 2줄 → 1줄
const TOPS = [0, H1, H1 + H2];

const tick = (w) => { const t = w.__ticks[w.__ticks.length - 1]; assert.ok(t, '3초 인터벌이 없다'); t.fn(); };

/* ── ③ 1줄/2줄 섞인 3건 — 보이는 항목 높이를 따라간다 ──────────────────── */
test('③ 1줄·2줄 항목이 섞여도 목록 높이가 지금 보이는 항목을 따라간다(51 → 96 → 51)', () => {
  const { w, list } = boot(HEIGHTS, TOPS);
  w.memoRollArm();
  assert.equal(w.__ticks.length, 1, '3초 인터벌이 하나가 아니다: ' + w.__ticks.length);
  assert.equal(w.__ticks[0].ms, 3000, '인터벌이 3000ms 가 아니다');
  assert.ok(list.classList.contains('hm-roll'), '롤링 클래스가 없다');
  const track = list.querySelector('.hm-track');
  assert.ok(track, '트랙이 없다');
  assert.equal(track.querySelectorAll('.hm-item').length, 4, '실제 3건 + 복제 1건이 아니다');
  /* 처음엔 첫 항목(1줄) 높이 */
  assert.equal(list.style.height, H1 + 'px', '첫 항목 높이가 아니다: ' + list.style.height);
  tick(w);
  assert.equal(list.style.height, H2 + 'px', '2줄 항목으로 높이가 늘지 않았다: ' + list.style.height);
  assert.match(track.style.transform, new RegExp('translateY\\(-' + TOPS[1] + 'px\\)'), '두 번째 항목 위치로 올라가지 않았다: ' + track.style.transform);
  tick(w);
  assert.equal(list.style.height, H1 + 'px', '세 번째 항목(1줄)으로 줄지 않았다: ' + list.style.height);
  assert.match(track.style.transform, new RegExp('translateY\\(-' + TOPS[2] + 'px\\)'), '세 번째 항목 위치가 아니다: ' + track.style.transform);
  /* 3번째 틱 = 복제본 → 순환 타이머가 걸리고, 순환하면 높이는 다시 첫 항목 */
  tick(w);
  assert.equal(w.__timeouts.length, 1, '순환 대기 타이머가 없다');
  w.__timeouts[0].fn();
  assert.equal(list.style.height, H1 + 'px', '순환 뒤 높이가 첫 항목으로 돌아오지 않았다: ' + list.style.height);
  assert.match(track.style.transform, /translateY\(-?0px\)|translateY\(0\)/, '순환 뒤 위치가 0 이 아니다: ' + track.style.transform);
});

/* ── ④ 숨김(0px) 상태에서 붕괴 금지 ───────────────────────────────────── */
test('④ 숨김 상태(offsetHeight 0)에서는 높이를 0px 로 만들지 않고, 보이면 다시 잡는다', () => {
  const heights = [0, 0, 0];
  const { w, list, els } = boot(heights, [0, 0, 0]);
  w.memoRollArm();
  assert.notEqual(list.style.height, '0px', '숨김 상태에서 0px 로 붕괴했다');
  assert.equal(list.style.height, '', '숨김 상태인데 높이를 지정했다: ' + list.style.height);
  tick(w);  /* measure() 가 false → 아무 것도 하지 않는다 */
  assert.equal(list.style.height, '', '숨김 상태에서 틱이 높이를 건드렸다');
  /* 이제 보인다 */
  els.forEach((el, i) => Object.defineProperty(el, 'offsetHeight', { get: () => HEIGHTS[i], configurable: true }));
  els.forEach((el, i) => Object.defineProperty(el, 'offsetTop', { get: () => TOPS[i], configurable: true }));
  tick(w);  /* offs 가 아직 비었으므로 재측정 후 진행 */
  assert.equal(list.style.height, HEIGHTS[1] + 'px', '보이기 시작한 뒤 높이를 잡지 못했다: ' + list.style.height);
});

/* ── ⑤ 재진입 — 실제 항목 소실 없이 다시 건다 ─────────────────────────── */
test('⑤ 재렌더로 다시 걸어도 실제 항목 3건이 살아 있고 복제본만 새로 붙는다', () => {
  const { w, list } = boot(HEIGHTS, TOPS);
  w.memoRollArm();
  assert.equal(list.querySelectorAll('.hm-item').length, 4, '처음 상태가 3+1 이 아니다');
  /* setHtmlIfChanged 처럼 다시 memoRollArm 이 불리는 상황(이미 도는 중 → 그대로) */
  w.memoRollArm();
  assert.equal(list.querySelectorAll('.hm-track').length, 1, '트랙이 중복됐다');
  /* 목록이 갈아끼워져 클래스만 남은 상황을 흉내: hm-roll 을 떼고 다시 건다 */
  list.classList.remove('hm-roll');
  w.memoRollArm();
  const real = [...list.querySelectorAll('.hm-item:not(.hm-clone)')];
  assert.equal(real.length, 3, '재진입 뒤 실제 항목이 3건이 아니다: ' + real.length);
  assert.equal([...list.querySelectorAll('.hm-item:not(.hm-clone)')].map(n => n.textContent.trim()).join('|'),
    '항목 1확인|항목 2확인|항목 3확인', '항목 내용·순서가 바뀌었다');
  assert.equal(list.querySelectorAll('.hm-track').length, 1, '재진입 뒤 트랙이 1개가 아니다');
  assert.equal(list.querySelectorAll('.hm-clone').length, 1, '재진입 뒤 복제본이 1개가 아니다');
  assert.equal(list.style.height, H1 + 'px', '재진입 뒤 높이가 첫 항목이 아니다: ' + list.style.height);
});

/* ── ⑥ 타이머 정리 ─────────────────────────────────────────────────────── */
test('⑥ memoRollStop 이 3초 인터벌과 순환 대기 타이머를 함께 정리한다', () => {
  const { w, list } = boot(HEIGHTS, TOPS);
  w.memoRollArm();
  tick(w); tick(w); tick(w);          /* 3번째 틱에서 순환 타이머 예약 */
  assert.equal(w.__timeouts.length, 1, '순환 타이머가 없다');
  const ivId = w.__ticks[0] && w.__ticks.length ? 901 : null;
  w.memoRollStop();
  assert.ok(w.__clearedIv.includes(ivId), '3초 인터벌이 정리되지 않았다: ' + JSON.stringify(w.__clearedIv));
  assert.ok(w.__clearedTo.includes(701), '순환 대기 setTimeout 이 정리되지 않았다: ' + JSON.stringify(w.__clearedTo));
  assert.equal(w.hmRollTimer, null, 'hmRollTimer 가 남아 있다');
  assert.equal(w.hmRollWrapTimer, null, 'hmRollWrapTimer 가 남아 있다');
  assert.equal(w.hmRollRedraw, null, 'hmRollRedraw 가 남아 있다');
});

/* ── ⑦ 1건·0건은 롤링하지 않는다(회귀) ────────────────────────────────── */
test('⑦ 1건이면 트랙·인터벌을 만들지 않는다(회귀)', () => {
  const { w, list } = boot([H1], [0]);
  w.memoRollArm();
  assert.equal(list.querySelectorAll('.hm-track').length, 0, '1건인데 트랙이 생겼다');
  assert.equal(w.__ticks.length, 0, '1건인데 인터벌이 생겼다');
  assert.equal(list.style.height, '', '1건인데 높이를 건드렸다');
  assert.ok(!list.classList.contains('hm-roll'), '1건인데 롤링 클래스가 붙었다');
});

/* ── ⑧ 실제 index.html 의 특이사항 마크업에 롤링이 걸린다 ─────────────── */
test('⑧ 실제 페이지 템플릿 — 특이사항 목록·[확인]·복제 대응이 그대로 있고 재렌더가 롤링을 다시 건다', async () => {
  assert.match(html, /class="home-memo"/, '특이사항 박스 템플릿이 사라졌다');
  assert.match(html, /class="hm-list"/, '목록 템플릿이 사라졌다');
  assert.match(html, /class="hm-ack"/, '[확인] 버튼이 사라졌다');
  assert.match(html, /class="hm-char"/, '양 캐릭터가 사라졌다');
  assert.match(html, /if\(htmlStr\.indexOf\('home-memo'\)>=0\)\{ try\{ memoRollArm\(\); \}/, 'setHtmlIfChanged 가 롤링을 다시 걸지 않는다');
  /* 롤링 CSS 는 1건 높이 창 + 숨김 유지 */
  assert.match(html, /\.hm-list\.hm-roll\{[^}]*overflow:hidden/, 'hm-roll 목록이 1건 창(overflow:hidden)이 아니다');
});
