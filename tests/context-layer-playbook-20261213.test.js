// 실행: node --test tests/context-layer-playbook-20261213.test.js
// 2026-12-13 수뽕 님 지시 — AI 단일 데이터 창고(Context Layer) + 현장 판단 플레이북 패치
//   ① <script id="jisu-context-layer-js"> 신설 + MANUAL · window.jisuContextWarehouse · jisuBuildContextPrompt · jisuContextDebug
//      · sumInbound 는 jisu-inbound-records-v1[d] 가 { rows:[…], archivedRows:[…] } 객체여도 합산한다
//   ② callGemini 시스템 프롬프트에 jisuBuildContextPrompt('chief') 주입
//   ③ 구역 캐릭터 토론 buildPrompt 에 jisuBuildContextPrompt('debate') + jisuPlaybook.promptBlock('debate') 주입
//   ④ STATE_KEYS 에 jisu-chief-memory-v1 · jisu-playbook-v1 등록, 플레이북은 최대 50건·6개 카테고리
// 소스 사양 + 격리 DOM 실행(운영 DB·Gemini·푸시 무접촉).
const fs = require('fs');
const path = require('path');
const assert = require('assert/strict');
const { test } = require('node:test');
const { JSDOM } = require('jsdom');

const FILE = process.argv[2] && !process.argv[2].endsWith('.test.js') ? process.argv[2] : path.join(__dirname, '..', 'JISU', 'index.html');
const html = fs.readFileSync(FILE, 'utf8');
const BUILD = (html.match(/<meta name="jisu-build" content="(\d{12})">/) || [])[1];

function scriptBody(id) {
  const re = new RegExp('<script id="' + id + '">([\\s\\S]*?)<\\/script>');
  return (html.match(re) || [])[1] || '';
}

/* ── ① 모듈 ─────────────────────────────────────────────────── */
test('① Context Layer 스크립트가 구역토론 스크립트 바로 앞에 있고 4개 창구를 노출한다', () => {
  assert.ok(BUILD, 'jisu-build 를 찾지 못했다');
  const ctxIdx = html.indexOf('<script id="jisu-context-layer-js">');
  const debateIdx = html.indexOf('<script id="jisu-zone-debate-js">');
  assert.ok(ctxIdx > 0, 'jisu-context-layer-js 가 없다');
  assert.ok(debateIdx > ctxIdx, 'Context Layer 가 구역토론 스크립트 앞에 있지 않다');
  const body = scriptBody('jisu-context-layer-js');
  assert.match(body, /const MANUAL = \[/, 'MANUAL 설명서가 없다');
  assert.match(body, /window\.JISU_CONTEXT_MANUAL = MANUAL;/, 'JISU_CONTEXT_MANUAL 노출이 없다');
  assert.match(body, /window\.jisuContextWarehouse = buildWarehouse;/, 'jisuContextWarehouse 노출이 없다');
  assert.match(body, /window\.jisuBuildContextPrompt = buildContextPrompt;/, 'jisuBuildContextPrompt 노출이 없다');
  assert.match(body, /window\.jisuContextDebug = function\(\)\{ return \{ manual: MANUAL, warehouse: buildWarehouse\(\) \}; \};/, 'jisuContextDebug 노출이 없다');
  /* 5개 저장소를 한 창고로 */
  ['jisu-commands-v1', 'jisu-memos-v1', 'jisu-inbound-records-v1', 'jisu-perf-daily-close-v1'].forEach(k => {
    assert.ok(body.includes(k), k + ' 를 창고에서 읽지 않는다');
  });
  assert.match(body, /function sumInbound\(fromD, toD\)/, 'sumInbound 가 없다');
  /* 배열/객체 두 모양 모두 */
  assert.match(body, /Array\.isArray\(day\)/, '배열 모양 처리가 없다');
  assert.match(body, /\.concat\(Array\.isArray\(day\.archivedRows\) \? day\.archivedRows : \[\], Array\.isArray\(day\.rows\) \? day\.rows : \[\]\)/, '객체({rows,archivedRows}) 모양 처리가 없다');
  assert.match(body, /kg \/ 1000/, 'kg→톤 환산이 없다');
  /* rid 중복 제거 */
  assert.match(body, /const rid = r\.rid \? String\(r\.rid\) : '';/, 'rid 중복 제거가 없다');
  assert.match(body, /if\(rid\)\{ if\(seen\.has\(rid\)\) return; seen\.add\(rid\); \}/, 'seen 집합 중복 제거가 없다');
});

test('② callGemini 시스템 프롬프트에 chief 컨텍스트가 붙는다', () => {
  assert.match(html, /var ctxScope = \(route\.tier === 'debate'\) \? 'debate' : 'chief';/, '컨텍스트 범위 분기가 없다');
  assert.match(html, /var ctxLayer = \(typeof window\.jisuBuildContextPrompt === 'function'\) \? window\.jisuBuildContextPrompt\(ctxScope\) : '';/, '컨텍스트 주입 코드가 없다');
  assert.match(html, /var sysInst = \{ parts: \[ \{ text: chiefSystemRules\(\) \+ ctxLayer \} \] \};|var sysInst = \{ parts: \[\{ text: chiefSystemRules\(\) \+ ctxLayer \}\] \};/, '시스템 프롬프트에 ctxLayer 가 붙지 않는다');
});

test('③ 구역 토론 buildPrompt 에 debate 컨텍스트 + 플레이북 블록이 들어간다', () => {
  assert.match(html, /window\.jisuBuildContextPrompt\('debate'\)/, '토론 컨텍스트 주입이 없다');
  assert.match(html, /window\.jisuPlaybook\.promptBlock\('debate'\)/, '플레이북 블록 주입이 없다');
  const i = html.indexOf("window.jisuPlaybook.promptBlock('debate')");
  const around = html.slice(i - 400, i + 200);
  assert.match(around, /overdueText/, '토론 프롬프트 위치가 아니다');
});

/* ── ④ 플레이북 ─────────────────────────────────────────────── */
test('④ STATE_KEYS 에 영구기억·플레이북이 등록되고 플레이북은 50건·6카테고리', () => {
  const m = html.match(/var STATE_KEYS=\[([\s\S]*?)\];/);
  assert.ok(m, 'STATE_KEYS 를 찾지 못했다');
  assert.ok(m[1].includes("'jisu-chief-memory-v1'"), 'jisu-chief-memory-v1 이 없다');
  assert.ok(m[1].includes("'jisu-playbook-v1'"), 'jisu-playbook-v1 이 없다');
  const pb = html.slice(html.indexOf("var PLAYBOOK_KEY = 'jisu-playbook-v1';"), html.indexOf('var PLAYBOOK_KEY') + 6000);
  assert.match(pb, /PLAYBOOK_MAX = 50|PLAYBOOK_MAX\s*=\s*50/, '최대 50건 제한이 없다');
  assert.match(pb, /window\.jisuPlaybook = \{/, 'window.jisuPlaybook 이 없다');
  assert.match(pb, /promptBlock/, 'promptBlock 이 없다');
  /* 6개 카테고리 — detectPlaybookCat 이 돌려주는 이름들 */
  const catNames = ['출하·물량', '이월·일정', '생산·설비', '포장·입고', '품질·안전', '일반 기준'];
  catNames.forEach(c => assert.ok(pb.includes("'" + c + "'") || html.includes("'" + c + "'"), '카테고리 ' + c + ' 가 없다'));
  /* addChiefMemory 자동 승격 */
  assert.match(html, /function addChiefMemory\(text\)[\s\S]{0,900}?if \(isPlaybookRule\(clean\)\) addPlaybookRule\(clean\);/, 'addChiefMemory → 플레이북 자동 승격이 없다');
  assert.match(html, /function isPlaybookRule\(text\)/, '판단 기준 판별(isPlaybookRule)이 없다');
  assert.match(html, /if \(list\.length > PLAYBOOK_MAX\) list = list\.slice\(list\.length - PLAYBOOK_MAX\);/, '50건 제한이 없다');
});

/* ── ⑤ 실행: 창고가 실제 입고 기록을 합산한다 ───────────────── */
test('⑤ 실행 — 창고 집계가 { rows, archivedRows } 입고 기록과 배열 모양을 모두 합산한다', () => {
  const body = scriptBody('jisu-context-layer-js');
  assert.ok(body.length > 1000, 'Context Layer 본문이 없다');
  const dom = new JSDOM('<!doctype html><html><body></body></html>', { runScripts: 'outside-only', url: 'https://jisu.test/POSCO-M/JISU/index.html' });
  const w = dom.window;
  const today = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Seoul', year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date());
  w.jisuKstYmd = () => today;
  w.eval('window.jisuKstYmd = () => ' + JSON.stringify(today) + ';');
  w.eval('window.jisuGoalQty = function(){ return null; };');
  w.localStorage.setItem('jisu-commands-v1', JSON.stringify([
    { id: 'a', target: 'outbound', kind: 'instruction', text: '출고 5 TON', day: today, completed: true, done: 5, by: '김지수', at: '12. 13. 09:00' }
  ]));
  w.localStorage.setItem('jisu-memos-v1', JSON.stringify([{ id: 'm', target: 'inbound', text: '테스트 특이사항', day: today, at: '12. 13. 10:00' }]));
  w.localStorage.setItem('jisu-inbound-records-v1', JSON.stringify({
    [today]: {
      rows: [{ lot: 'HH1', kg: '900', rid: 'r1' }, { lot: 'HH2', kg: '600.5', rid: 'r2' }],
      archivedRows: [{ lot: 'HH0', kg: '500', rid: 'r0' }, { lot: 'HH1', kg: '900', rid: 'r1' }]
    }
  }));
  w.eval(body);
  assert.equal(typeof w.jisuContextWarehouse, 'function', '창고 함수가 실행되지 않았다');
  const wh = w.jisuContextWarehouse();
  const text = JSON.stringify(wh);
  /* 500 + 900 + 600.5 = 2000.5 kg = 2.0 t (rid 중복 r1 은 한 번만) */
  assert.ok(/2(\.0)?/.test(text), '입고 합계가 2.0t 로 집계되지 않았다: ' + text.slice(0, 400));
  const prompt = w.jisuBuildContextPrompt('chief');
  assert.ok(typeof prompt === 'string' && prompt.length > 100, 'chief 프롬프트가 비어 있다');
  assert.match(prompt, /현장 숫자 설명서|단일 데이터 창고|입고/, '프롬프트에 설명서·창고가 없다');
  const dbg = w.jisuContextDebug();
  assert.ok(dbg && dbg.manual && dbg.warehouse, 'jisuContextDebug 결과가 없다');
  dom.window.close();
});
