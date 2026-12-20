// 실행: node --test tests/batch-self-improve-upgrade-20261218.test.js
// 2026-12-18 수뽕 님 — "자가개선 및 일괄등록 대폭 업그레이드좀 해줘" 검증
//   ① 현장 초성·약어(ㅊㄱ·ㅇㄱ·ㅍㅈ·ㅎㄱ·ㅍㅊ·ㅅㅅ) · 2공장 라인/호기 표기 분류 · 괄호 분수 가드 유지
//   ② 상대 날짜(오늘/금일·내일/명일·모레) · 이번주/다음주 요일 · 연속 날짜 범위(12/20~12/22 · 12월 20일~22일 · 최대 14일)
//   ③ 중복 표시·자동 정리 옵션 · 수량/단위 정규화(톤/t·롯트/LOT·개/EA·PLT·BAG) 배지·집계
//   ④ 미리보기 구역 교정 → 자가학습 저장(jisu-self-improve-v1) → 다음 파싱 자동 반영(명시 구역 우선) · 상한 200 · 초기화
//   ⑤ selfAudit 10종 이상 전건 PASS · status().selfVerification.selfAudit
//   ⑥ AI 실패(잘못된 키)·OCR 실패 기록(유형·모델·시간) + 로컬 파서 무중단 폴백
// 가짜 Firebase + 가짜 IndexedDB + 가짜 fetch — 운영 DB·네트워크·Gemini 로 나가지 않는다.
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
const HTML = fs.readFileSync(path.join(ROOT, 'JISU', 'index.html'), 'utf8');
const sleep = ms => new Promise(r => setTimeout(r, ms));
const KST = new Date(Date.now() + 9 * 3600000).toISOString().slice(0, 10);
const shift = n => new Date(Date.parse(KST + 'T00:00:00Z') + n * 86400000).toISOString().slice(0, 10);
const md = ymd => Number(ymd.slice(5, 7)) + '/' + Number(ymd.slice(8, 10));
const dowOf = ymd => new Date(ymd + 'T00:00:00Z').getUTCDay();
const mondayOf = ymd => { const d = dowOf(ymd); return shift(-((d === 0 ? 6 : d - 1))); };
const addDays = (ymd, n) => new Date(Date.parse(ymd + 'T00:00:00Z') + n * 86400000).toISOString().slice(0, 10);
const TODAY_MON = mondayOf(KST);

const opened = [];
async function load(seedExtra) {
  const errors = [];
  const vc = new VirtualConsole();
  const envOnly = m => /Not implemented: (HTMLCanvasElement\.prototype\.getContext|window\.scrollTo|navigation)/.test(m);
  vc.on('jsdomError', e => { const m = String(e.message || e); if (!envOnly(m)) errors.push('jsdom: ' + m.slice(0, 200)); });
  vc.on('error', (...a) => { const m = a.map(String).join(' '); if (!envOnly(m)) errors.push('error: ' + m.slice(0, 200)); });
  const fake = makeFakeFirebase();
  const calls = [];
  const seed = Object.assign({}, seedExtra || {});
  const dom = new JSDOM(HTML, {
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
      w.URL.createObjectURL = () => 'blob:fake-url';
      w.URL.revokeObjectURL = () => { };
      w.__geminiReply = null;
      w.__tesseractReject = false;
      w.Tesseract = { recognize: () => (w.__tesseractReject ? Promise.reject(new Error('tess fail')) : Promise.resolve({ data: { text: '' } })) };
      w.fetch = (url, opts) => {
        const u = String(url);
        if (u.indexOf('generativelanguage') >= 0) {
          calls.push({ url: u, body: opts && opts.body ? String(opts.body) : '' });
          if (w.__geminiReply) return Promise.resolve({ ok: true, status: 200, json: () => Promise.resolve(w.__geminiReply) });
          return Promise.resolve({ ok: false, status: 400, json: () => Promise.resolve({ error: { message: 'API key not valid' } }) });
        }
        return Promise.resolve({ ok: true, status: 200, json: () => Promise.resolve({}), text: () => Promise.resolve('') });
      };
      w.XMLHttpRequest = class { open() { } send() { } setRequestHeader() { } addEventListener() { } };
      w.JISU_SCHEDULE_APPLY_TIME = { hour: 23, minute: 59 };
      w.localStorage.setItem('jisu-admin-session-v1', JSON.stringify({ role: 'dev', id: '7777', sid: 'test-dev', device: 'desktop', at: Date.now() }));
      Object.entries(seed).forEach(([k, v]) => w.localStorage.setItem(k, v));
    }
  });
  await sleep(1900);
  const P = { w: dom.window, dom, errors, calls };
  opened.push(P);
  return P;
}
if (typeof test.after === 'function') test.after(async () => {
  opened.forEach(p => { try { p.w.__jisuClosed = true; } catch (_) { } quietWindow.stop(p.w); });
  await sleep(150); quietWindow.closeAll(); await sleep(200);
});

const plain = v => JSON.parse(JSON.stringify(v));
const flat = gs => plain(gs || []).reduce((a, g) => a.concat((g.items || []).map(it => Object.assign({ date: g.date }, it))), []);
const preview = (w, text) => {
  const ta = w.document.getElementById('czBatchText');
  ta.value = text;
  ta.dispatchEvent(new w.Event('input', { bubbles: true }));
  return w.jisuBatchPreviewData();
};

/* ───────── ① 초성·약어 구역 · 2공장 라인/호기 · 분수 가드 ───────── */
test('① 초성·약어(ㅊㄱ·ㅇㄱ·ㅍㅈ·ㅎㄱ·ㅍㅊ·ㅅㅅ) 구역 분류 · 2공장 라인/호기 · 괄호 분수 유지', async () => {
  const { w, errors } = await load();
  assert.deepEqual(errors, [], errors.join(' | '));
  const api = w.jisuBatchApi;
  const one = t => (flat(api.parse(t, 'inbound'))[0] || {});
  const cases = [
    ['ㅊㄱ L1 18 TON', 'outbound:L1', /18 TON/],
    ['ㅇㄱ 사각박스 640 EA', 'inbound', /사각박스 640 EA/],
    ['ㅍㅈ 2LOT', 'packaging', /2 LOT/],
    ['ㅎㄱ 집진 점검', 'environment', /집진 점검/],
    ['ㅍㅊ 3톤', 'pitch', /3 TON/],
    ['ㅅㅅ A라인 2LOT', 'production-a', /2 LOT/],
    ['ㅅㅅ 2LOT', 'production-a', /2 LOT/],
    ['2공장 A라인 2호기 5톤', 'production-a', /5 TON/],
    ['2공장 ㅊㄱ L1 18 TON', 'outbound:L1', /18 TON/],
  ];
  for (const [src, tgt, tx] of cases) {
    const r = one(src);
    assert.ok(r.target, '분류 누락: ' + src);
    const base = String(r.target).split(':')[0];
    assert.ok(r.target === tgt || (tgt.indexOf(':') < 0 && base === tgt), src + ' → ' + r.target + ' (기대 ' + tgt + ')');
    assert.match(String(r.text || ''), tx, src + ' 글자: ' + r.text);
  }
  /* 괄호 분수·라인번호 날짜 오인 방지 유지 */
  assert.equal(flat(api.parse('출고 L1 18 TON (1/2)', 'inbound'))[0].date, KST);
  assert.equal(flat(api.parse('포장 2동 (3/4) 100 EA', 'inbound'))[0].date, KST);
  assert.equal(flat(api.parse('A라인 (1-2) 5 TON', 'inbound'))[0].date, KST);
  await sleep(30); quietWindow.stop(w);
});

/* ───────── ② 상대 날짜 · 이번주/다음주 · 연속 날짜 범위(14일 상한) ───────── */
test('② 상대 날짜 · 이번주/다음주 요일 · 연속 날짜 범위 전개(최대 14일)', async () => {
  const { w, errors } = await load();
  assert.deepEqual(errors, [], errors.join(' | '));
  const api = w.jisuBatchApi;
  const dOf = t => (flat(api.parse(t, 'inbound'))[0] || {}).date;
  assert.equal(dOf('오늘 출고 5 TON'), KST, '오늘');
  assert.equal(dOf('금일 출고 5 TON'), KST, '금일');
  assert.equal(dOf('내일 출고 L1 18 TON'), shift(1), '내일');
  assert.equal(dOf('명일 입고 캡 640 EA'), shift(1), '명일');
  assert.equal(dOf('모레 포장 2 LOT'), shift(2), '모레');
  /* 이번주 X요일 = 월요일 시작 이번 주의 그 요일 / 다음주 X요일 = 다음 주 */
  assert.equal(dOf('이번주 월요일 출고 5 TON'), TODAY_MON, '이번주 월요일');
  assert.equal(dOf('이번주 수요일 출고 5 TON'), addDays(TODAY_MON, 2), '이번주 수요일');
  const nextMonDelta = ((1 - dowOf(KST) + 7) % 7) || 7;
  assert.equal(dOf('다음주 수요일 포장 2 LOT'), shift(nextMonDelta + 2), '다음주 수요일');
  assert.equal(dOf('다음주 금 5 TON'), shift(nextMonDelta + 4), '다음주 금(요일 생략)');
  /* 연속 날짜 범위 — 12/20~12/22 · 12월 20일~22일 */
  const r1 = flat(api.parse('12/20~12/22\n포장 2 LOT', 'inbound')).map(x => x.date);
  assert.equal(r1.length, 3, '12/20~12/22 일수: ' + JSON.stringify(r1));
  assert.equal(r1[0].slice(5), '12-20'); assert.equal(r1[2].slice(5), '12-22');
  const r2 = flat(api.parse('12월 20일~22일\n포장 2 LOT', 'inbound')).map(x => x.date);
  assert.deepEqual(r2, r1, '12월 20일~22일 전개가 다르다: ' + JSON.stringify(r2));
  /* 최대 14일 상한 가드 */
  const long = md(shift(10)) + '~' + md(shift(45)) + '\n입고 사각박스 640 EA';
  const rl = flat(api.parse(long, 'inbound')).map(x => x.date);
  assert.equal(rl.length, 14, '14일 상한이 안 걸렸다: ' + rl.length);
  assert.ok(w.jisuBatchApi.warnings().some(x => /14일/.test(x)), '상한 경고 없음: ' + JSON.stringify(w.jisuBatchApi.warnings()));
  await sleep(30); quietWindow.stop(w);
});

/* ───────── ③ 중복 표시·자동 정리 옵션 · 수량 단위 정규화 ───────── */
test('③ 같은 날짜·구역 중복 표시 · 자동 정리 옵션 · 수량/단위 정규화 배지·집계', async () => {
  const { w, errors } = await load();
  assert.deepEqual(errors, [], errors.join(' | '));
  const doc = w.document;
  w.jisuSetBatchView(true);
  const D = md(shift(1));
  const text = D + '\n입고 사각박스 640EA\n입고 사각박스 640개\n출고 18t\n포장 2롯트\n입고 캡 640개\n입고 5 PLT\n입고 20백';
  const data = preview(w, text);
  const items = flat(data);
  assert.equal(items.length, 7, '기본은 반복 항목 유지(합치지 않음): ' + items.length);
  assert.ok(items.filter(x => x._dup).length === 1, '같은 내용 두 번째 항목만 중복 표시돼야 한다: ' + JSON.stringify(items.map(x => [x.text, x._dup])));
  const dupNote = doc.getElementById('czBatchInnerDupNote');
  assert.match(dupNote.textContent, /중복/, '미리보기 중복 안내가 없다');
  assert.ok(doc.querySelectorAll('#czBatchPreview .cz-batch-dup').length === 1, '중복 배지 1개가 없다');
  /* 경고 상자(.cz-batch-warn)는 기존 규칙(같은 내용 안내 없음) 유지 */
  const warn = doc.querySelector('#czBatchPreview .cz-batch-warn');
  assert.ok(!warn || !/같은 내용/.test(warn.textContent), '기존 경고에 중복 문구가 섞였다');
  /* 단위 정규화 글자 */
  const tx = items.map(x => x.text).join(' | ');
  assert.match(tx, /18 TON/); assert.match(tx, /2 LOT/); assert.match(tx, /640 EA/); assert.match(tx, /5 PLT/); assert.match(tx, /20 BAG/);
  /* qty 배지·집계 */
  assert.ok(doc.querySelectorAll('#czBatchPreview .cz-batch-qty').length >= 5, '수량 배지가 없다');
  const sumBefore = doc.getElementById('czBatchQtySummary').textContent;
  assert.match(sumBefore, /18 TON/); assert.match(sumBefore, /2 LOT/); assert.match(sumBefore, /1920 EA/); assert.match(sumBefore, /5 PLT/); assert.match(sumBefore, /20 BAG/);
  /* 중복 자동 정리 옵션 켜기 → 2번째 중복 제외 */
  const opt = doc.getElementById('czBatchDedupOpt');
  assert.ok(opt, '중복 자동 정리 옵션이 없다');
  opt.checked = true; opt.dispatchEvent(new w.Event('change', { bubbles: true }));
  const data2 = preview(w, text);
  const live2 = flat(data2).filter(x => !x._off);
  assert.equal(live2.length, 6, '자동 정리 후 살아있는 항목: ' + live2.length);
  assert.equal(doc.getElementById('czBatchCountBadge').textContent, '6건');
  assert.match(doc.getElementById('czBatchSaveBtn').textContent, /6건/);
  assert.match(dupNote.textContent, /자동 정리/);
  assert.match(doc.getElementById('czBatchQtySummary').textContent, /1280 EA/);
  const q = w.jisuBatchApi.qtyOf('20백');
  assert.deepEqual(plain(q) && { n: q.n, u: q.u }, { n: '20', u: 'BAG' });
  assert.equal(w.jisuBatchApi.qtyOf('5 파렛트').u, 'PLT');
  await sleep(30); quietWindow.stop(w);
});

/* ───────── ④ 미리보기 구역 교정 → 자가학습 저장 → 다음 파싱 자동 반영 ───────── */
test('④ 교정 학습 저장·다음 파싱 자동 반영(명시 구역 우선) · 최신 교정 · 상한 200 · 초기화', async () => {
  const { w, errors } = await load();
  assert.deepEqual(errors, [], errors.join(' | '));
  const doc = w.document;
  w.jisuSetBatchView(true);
  preview(w, '사각박스 640 EA\n출고 L1 18 TON');
  let rows = flat(w.jisuBatchPreviewData());
  assert.equal(rows[0].target, 'inbound', '처음엔 기본 구역(입고)이어야 한다: ' + rows[0].target);
  assert.equal(rows[1].target, 'outbound:L1');
  /* 첫 번째 항목 구역을 피치로 교정 */
  const sel = doc.querySelectorAll('#czBatchPreview .cz-batch-zone')[0];
  sel.value = 'pitch';
  sel.dispatchEvent(new w.Event('change', { bubbles: true }));
  const store = JSON.parse(w.localStorage.getItem('jisu-self-improve-v1') || '{}');
  const rule = (store.learnedZoneRules || []).find(r => r.key === '사각박스');
  assert.ok(rule, '학습 규칙이 저장되지 않았다: ' + JSON.stringify(store.learnedZoneRules));
  assert.equal(rule.target, 'pitch');
  assert.ok(rule.updatedAt > 0 && rule.weight >= 1);
  assert.match(doc.getElementById('czBatchLearnNote').textContent, /학습 저장/, '학습 안내가 없다');
  assert.match(doc.getElementById('czBatchLearnBadge').textContent, /학습 1/);
  /* 다음 파싱: 같은 키워드(수량 달라도) 자동으로 피치 */
  rows = flat(preview(w, '사각박스 960 EA'));
  assert.equal(rows[0].target, 'pitch', '학습 규칙이 다음 파싱에 적용되지 않았다: ' + rows[0].target);
  assert.equal(rows[0]._learned, true);
  /* 명시 구역 우선: '입고 사각박스'는 학습과 무관하게 입고 */
  rows = flat(preview(w, '입고 사각박스 960 EA'));
  assert.equal(rows[0].target, 'inbound', '명시 구역이 학습에 밀렸다: ' + rows[0].target);
  /* 최신 교정 우선: 다시 환경으로 바꾸면 같은 키 규칙이 최신 값으로 교체 */
  preview(w, '사각박스 640 EA');
  const sel2 = doc.querySelectorAll('#czBatchPreview .cz-batch-zone')[0];
  sel2.value = 'environment';
  sel2.dispatchEvent(new w.Event('change', { bubbles: true }));
  let st = JSON.parse(w.localStorage.getItem('jisu-self-improve-v1') || '{}');
  assert.equal((st.learnedZoneRules || []).filter(r => r.key === '사각박스').length, 1, '같은 키워드 규칙이 중복 누적됐다');
  assert.equal((st.learnedZoneRules || []).find(r => r.key === '사각박스').target, 'environment');
  /* 상한 200 규칙 */
  const many = [];
  for (let i = 0; i < 205; i++) many.push({ key: '키' + i, target: 'pitch', weight: 1, count: 1, updatedAt: i + 1 });
  w.jisuSelfImprove.setRules(many);
  w.jisuSelfImprove.recordCorrection('마지막키워드 5 EA', 'inbound', 'pitch');
  st = JSON.parse(w.localStorage.getItem('jisu-self-improve-v1') || '{}');
  assert.equal(st.learnedZoneRules.length, 200, '규칙 상한 200이 아니다: ' + st.learnedZoneRules.length);
  assert.ok(st.learnedZoneRules.some(r => r.key === '마지막키워드'), '최신 규칙이 상한 정리에서 빠졌다');
  /* 2026-12-20 학습 규칙 관리 모달 — 배지 클릭은 목록을 열고, 모달의 [전체 초기화]로 비운다 */
  const badge = doc.getElementById('czBatchLearnBadge');
  badge.click();
  const learnModal = doc.getElementById('czLearnModal');
  assert.ok(learnModal && !learnModal.hidden, '배지 클릭 시 학습 규칙 관리 모달이 열려야 한다');
  assert.ok(doc.querySelectorAll('#czLearnList .cz-learn-item').length >= 1, '모달에 학습 규칙 목록이 없다');
  doc.getElementById('czLearnResetAll').click();
  st = JSON.parse(w.localStorage.getItem('jisu-self-improve-v1') || '{}');
  assert.equal((st.learnedZoneRules || []).length, 0, '초기화 후에도 규칙이 남았다');
  rows = flat(preview(w, '마지막키워드 5 EA'));
  assert.equal(rows[0].target, 'inbound', '초기화 후에도 학습 규칙이 적용됐다: ' + rows[0].target);
  await sleep(30); quietWindow.stop(w);
});

/* ───────── ⑤ selfAudit 확장(10종 이상) · status() ───────── */
test('⑤ selfAudit 10종 이상 전건 PASS · status().selfVerification.selfAudit', async () => {
  const { w, errors } = await load();
  assert.deepEqual(errors, [], errors.join(' | '));
  const audit = w.jisuQuotaShield.selfAudit();
  assert.ok(audit && audit.total >= 10, '자가진단 항목이 10종 미만이다: ' + JSON.stringify(audit));
  assert.equal(audit.failed, 0, '자가진단 실패: ' + JSON.stringify((audit.checks || []).filter(c => !c.ok)));
  const ids = (audit.checks || []).map(c => c.id);
  ['batch-relative-dates', 'batch-date-range-14cap', 'batch-initials-zone', 'batch-correction-learning', 'batch-inner-duplicate', 'batch-unit-normalize', 'ui-single-save-button', 'auto-ai-local-fallback', 'failure-log-fields'].forEach(id => {
    assert.ok(ids.includes(id), '자가진단 항목 누락: ' + id + ' / ' + JSON.stringify(ids));
  });
  const st = plain(w.jisuQuotaShield.status());
  assert.equal(st.selfVerification.selfAudit.failed, 0, 'status() 에 자가진단 실패가 남았다');
  assert.ok(st.v5Features.includes('batch-learning-v2'));
  assert.ok(st.selfImprove && typeof st.selfImprove.learnedRules === 'number');
  /* 자가진단이 테스트 규칙을 남기지 않는다 */
  const store = JSON.parse(w.localStorage.getItem('jisu-self-improve-v1') || '{}');
  assert.ok(!(store.learnedZoneRules || []).some(r => r.key === '자가진단키워드'), '자가진단 테스트 규칙이 남았다');
  await sleep(30); quietWindow.stop(w);
});

/* ───────── ⑥ AI 실패 폴백 · OCR 실패 기록 ───────── */
test('⑥ 잘못된 AI 키 → 유형·모델·시간 기록 + 로컬 파서 무중단 폴백 · OCR 실패 기록', async () => {
  const p = await load({ 'jisu-gemini-key': 'AIzaBADKEY' });
  const w = p.w, doc = w.document;
  assert.deepEqual(p.errors, [], p.errors.join(' | '));
  w.jisuSetBatchView(true);
  preview(w, KST + ' | 출고 L1 18 TON\n' + KST + ' | 입고 사각박스 640 EA');
  const before = flat(w.jisuBatchPreviewData()).length;
  const res = await w.jisuAiBatchAnalyze();
  assert.ok(res && Array.isArray(res.items), '로컬 폴백 결과가 없다');
  assert.equal(res.via, 'local', '실패 후 로컬 파서로 폴백하지 않았다: ' + res.via);
  assert.ok(flat(w.jisuBatchPreviewData()).length >= before, '로컬 미리보기가 깨졌다');
  const fails = w.jisuSelfImprove.failures();
  const hit = fails.slice().reverse().find(f => f.stage === 'ai-batch');
  assert.ok(hit, 'AI 실패 기록이 없다: ' + JSON.stringify(fails));
  assert.ok(hit.type && hit.model && /^\d{4}-\d{2}-\d{2}T/.test(hit.at), '실패 기록 필드 누락: ' + JSON.stringify(hit));
  assert.match(hit.msg, /API key|400/i, '실패 메시지가 없다: ' + hit.msg);
  /* OCR 실패 기록 */
  w.__tesseractReject = true;
  const or = await w.jisuReadImageText('data:image/png;base64,AAAA');
  assert.equal(or.ok, false);
  const ocrHit = w.jisuSelfImprove.failures().slice().reverse().find(f => f.stage === 'ocr');
  assert.ok(ocrHit && ocrHit.type === 'ocr' && ocrHit.model === 'tesseract' && ocrHit.at, 'OCR 실패 기록이 없다: ' + JSON.stringify(w.jisuSelfImprove.failures()));
  /* UI 정합성: AI 버튼 숨김 · 단일 일괄 저장 버튼 */
  assert.equal(w.getComputedStyle(doc.getElementById('czBatchAiBtn')).display, 'none');
  assert.equal(w.getComputedStyle(doc.getElementById('czBatchCancelBtn')).display, 'none');
  assert.notEqual(w.getComputedStyle(doc.getElementById('czBatchSaveBtn')).display, 'none');
  assert.ok(doc.getElementById('czBatchDedupOpt') && doc.getElementById('czBatchQtySummary') && doc.getElementById('czBatchLearnBadge') && doc.getElementById('czBatchInnerDupNote') && doc.getElementById('czBatchLearnNote'));
  await sleep(30); quietWindow.stop(w);
});
