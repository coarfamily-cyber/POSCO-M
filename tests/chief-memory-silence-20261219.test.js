'use strict';
const test = require('node:test');
const doms = [];
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { JSDOM } = require('jsdom');

const ROOT = path.resolve(__dirname, '..');
const HTML = fs.readFileSync(path.join(ROOT, 'JISU/index.html'), 'utf8');

function loadChiefWindow(seedStorage = {}) {
  const dom = new JSDOM(HTML, {
    url: 'https://example.test/JISU/',
    runScripts: 'dangerously',
    pretendToBeVisual: true,
    beforeParse(w) {
      w.matchMedia = () => ({ matches: false, addListener() {}, removeListener() {}, addEventListener() {}, removeEventListener() {} });
      w.fetch = () => Promise.resolve({ ok: false, status: 503, text: () => Promise.resolve(''), json: () => Promise.resolve({}) });
      w.jisuCloudPushCalls = [];
      w.jisuCloudPushKey = (k) => { w.jisuCloudPushCalls.push(k); };
      Object.entries(seedStorage).forEach(([k, v]) => {
        w.localStorage.setItem(k, typeof v === 'string' ? v : JSON.stringify(v));
      });
    }
  });
  doms.push(dom);
  return dom.window;
}
test.after(() => { doms.forEach(d => { try { d.window.close(); } catch (_) {} }); setTimeout(() => process.exit(process.exitCode || 0), 50).unref(); });

test('① 하위 호환 — 기존 태그 없는 jisu-chief-memory-v1 항목을 오류 없이 읽고 자동 분류한다', () => {
  const legacy = [
    { id: 'mem_1', text: '똥백은 포장으로 기억해', at: '2026-12-07' },
    { id: 'mem_2', text: '12/15 3동 집진기 센서 지연됨', at: '2026-12-15' },
    { id: 'mem_3', text: '출고 상차 전 반드시 계근 확인해', at: '2026-12-16' }
  ];
  const w = loadChiefWindow({ 'jisu-chief-memory-v1': legacy });
  const t = w.jisuChiefTest;
  const loaded = t.loadChiefMemory();
  assert.equal(loaded.length, 3);
  assert.equal(loaded[0].type, 'procedural'); // '기억해'
  assert.equal(loaded[1].type, 'episodic');   // '12/15 ... 지연됨'
  assert.equal(loaded[2].type, 'procedural'); // '반드시 ... 확인해'
  assert.equal(loaded[0].source, 'legacy');
  const prompt = t.buildChiefMemoryPrompt();
  assert.match(prompt, /똥백은 포장으로 기억해/);
  assert.match(prompt, /\[절차\]/);
  assert.match(prompt, /\[이력\]/);
});

test('② 3종 분류·근거 저장·프롬프트 예산 절단(고정/절차/고신뢰 우선 보존)', () => {
  const w = loadChiefWindow();
  const t = w.jisuChiefTest;
  assert.equal(t.classifyChiefMemoryType('어제 야간 교대 때 2호기 고장 발생'), 'episodic');
  assert.equal(t.classifyChiefMemoryType('B동 피치 저장탱크 용량은 50톤'), 'semantic');
  assert.equal(t.classifyChiefMemoryType('톤백 입고 검수 후 먼저 출고 우선 배정해'), 'procedural');

  // 고정 핵심 규칙 + 일반 항목 다수 주입
  t.addChiefMemory('핵심 출고 기준: 삼성 물량 항상 최우선', { pinned: true, confirmed: true, source: 'admin', evidence: '12/18 주간회의 확정' });
  for (let i = 1; i <= 15; i++) {
    t.addChiefMemory('참고 사실 항목 번호 ' + i + ' 테스트용 문장 길이를 조금 길게 채워 넣는다', { type: 'semantic', source: 'field-note' });
  }
  const budgeted = t.buildChiefMemoryPrompt({ maxLines: 10, maxChars: 420 });
  assert.ok(budgeted.split('\n').length <= 10, '줄 예산 초과');
  assert.ok(budgeted.length <= 420, '문자 예산 초과');
  assert.match(budgeted, /핵심 출고 기준: 삼성 물량 항상 최우선/, '고정(pinned) 항목이 예산 절단에서 보존되어야 함');
  assert.match(budgeted, /\[절차·고정\]/, '고정 태그 누락');
  assert.match(budgeted, /근거: 12\/18 주간회의 확정/, '근거(evidence) 누락');
});

test('③ 오염 방지 가드레일 — 단발성 극단 피드백 격리, 반복/명시 확인 시 승격, 롤백 동작', () => {
  const w = loadChiefWindow();
  const t = w.jisuChiefTest;

  // 단발성 극단 피드백 -> 플레이북 자동 승격 금지(quarantine)
  const ok1 = t.addChiefMemory('접속사 다 빼고 절대 쓰지 마', { source: 'feedback' });
  assert.equal(ok1, true);
  let mems = t.loadChiefMemory();
  const bad = mems.find(m => m.text.includes('접속사 다 빼'));
  assert.equal(bad.status, 'candidate');
  assert.equal(bad.quarantineReason, 'extreme-single-feedback');
  assert.equal(w.jisuPlaybook.list().some(p => p.rule.includes('접속사 다 빼')), false, '극단 피드백이 플레이북에 바로 승격되면 안 됨');

  // 일반 규칙 1회 입력 -> candidate 대기 (자동 승격 안 됨)
  t.addChiefMemory('앞으로 피치 검수는 오후에 먼저 진행해', { source: 'user-chat' });
  assert.equal(w.jisuPlaybook.list().some(p => p.rule.includes('피치 검수')), false, '1회 미확인 규칙은 즉시 승격 보류');

  // 동일 규칙 2회 반복 신호 -> 검증 완료 후 플레이북 자동 승격 + 출처 기록
  t.addChiefMemory('앞으로 피치 검수는 오후에 먼저 진행해', { source: 'user-chat' });
  const promoted = w.jisuPlaybook.list().find(p => p.rule.includes('피치 검수'));
  assert.ok(promoted, '반복 검증된 규칙은 플레이북에 승격되어야 함');
  assert.ok(promoted.sourceMemId, '승격 출처(sourceMemId) 기록 누락');
  assert.ok(promoted.hits >= 2, '반복 횟수 기록 누락');

  // 롤백 -> 플레이북 제거 + 원본 메모리 rolled_back 상태 보존
  const rb = t.rollbackChiefMemory(promoted.id);
  assert.equal(rb.ok, true);
  assert.equal(rb.removedPlaybookCount, 1);
  assert.equal(w.jisuPlaybook.list().some(p => p.id === promoted.id), false, '롤백 후 플레이북에 남아있으면 안 됨');
  const afterRb = t.loadChiefMemory().find(m => m.id === promoted.sourceMemId);
  assert.equal(afterRb.status, 'rolled_back');
});

test('④ 압축(Dreaming) — 중복 병합·만료 이력 정리·상충 지시 격리·고정 항목 보호', () => {
  const seed = [
    { id: 'm1', text: '12/01 야간 교대 때 1호기 고장 발생', at: '2026-12-01', type: 'episodic', pinned: false },
    { id: 'm2', text: '12/01 고정 중요 장애 이력', at: '2026-12-01', type: 'episodic', pinned: true },
    { id: 'm3', text: '포장 구역 톤백 재고 확인 규칙', at: '2026-12-10', type: 'semantic', hits: 1 },
    { id: 'm4', text: '포장  구역 톤백 재고 확인 규칙!', at: '2026-12-15', type: 'semantic', hits: 1, evidence: '현장 재확인' },
    { id: 'm5', text: '야간상차 항상 우선 허용', at: '2026-12-10', type: 'procedural', hits: 1 },
    { id: 'm6', text: '야간상차 금지', at: '2026-12-18', type: 'procedural', hits: 3 }
  ];
  const w = loadChiefWindow({ 'jisu-chief-memory-v1': seed });
  const t = w.jisuChiefTest;
  const stats = t.compactChiefMemory({ today: '2026-12-19', maxEpisodicDays: 14 });
  assert.equal(stats.before, 6);
  assert.equal(stats.prunedEpisodic, 1);
  assert.equal(stats.deduped, 1);
  assert.equal(stats.superseded, 1);
  const after = t.loadChiefMemory();
  assert.ok(after.some(m => m.id === 'm2'), '고정(pinned) 이력은 만료돼도 삭제되면 안 됨');
  assert.ok(!after.some(m => m.id === 'm1'), '비고정 14일 초과 이력은 정리되어야 함');
  const loser = after.find(m => m.id === 'm5');
  assert.equal(loser.status, 'superseded', '상충된 구규칙은 superseded 처리되어야 함');
  const winner = after.find(m => m.id === 'm6');
  assert.equal(winner.status, 'active');
});

test('⑤ 낄끼빠빠 침묵 가드 — 해결 건 침묵·쿨다운·조용한 시간·빈도 제한·신규 미해결 허용', () => {
  const w = loadChiefWindow({
    'jisu-commands-v1': [
      { id: 'cmd_done', target: 'outbound', text: '완료 작업', completed: true },
      { id: 'cmd_open', target: 'outbound', text: '미해결 작업', completed: false, closed: false }
    ]
  });
  const t = w.jisuChiefTest;
  const baseMs = Date.parse('2026-12-19T05:00:00Z'); // 14:00 KST (업무 시간대)

  // 해결된 항목 침묵
  assert.deepEqual(
    Object.assign({}, t.shouldSuppressProactiveAlert({ id: 'delay:cmd_done', itemId: 'cmd_done', level: 'alert' }, { nowMs: baseMs, hm: 840 })),
    { suppress: true, reason: 'resolved' }
  );

  // 신규 미해결 업무시간 알림은 정상 통과
  assert.equal(
    t.shouldSuppressProactiveAlert({ id: 'delay:cmd_open', itemId: 'cmd_open', level: 'alert' }, { nowMs: baseMs, hm: 840 }).suppress,
    false
  );

  // 조용한 시간(22:00 KST) 비긴급 침묵 vs 긴급(critical) 통과
  assert.equal(
    t.shouldSuppressProactiveAlert({ id: 'new:1', level: 'briefing', count: 2 }, { nowMs: baseMs, hm: 1320 }).reason,
    'quiet-hours'
  );
  assert.equal(
    t.shouldSuppressProactiveAlert({ id: 'crit:1', level: 'critical', count: 1 }, { nowMs: baseMs, hm: 1320 }).suppress,
    false
  );

  // 쿨다운 중복 방지 + 시간당 빈도 제한
  t.markProactiveSeen('delay:cmd_open', baseMs);
  assert.equal(
    t.shouldSuppressProactiveAlert({ id: 'delay:cmd_open', itemId: 'cmd_open', level: 'alert' }, { nowMs: baseMs + 30 * 60 * 1000, hm: 870 }).reason,
    'cooldown'
  );
  assert.equal(
    t.shouldSuppressProactiveAlert({ id: 'delay:cmd_open', itemId: 'cmd_open', level: 'alert' }, { nowMs: baseMs + 5 * 3600 * 1000, hm: 1140 }).suppress,
    false
  );
  t.markProactiveSeen('other:1', baseMs + 60 * 1000);
  assert.equal(
    t.shouldSuppressProactiveAlert({ id: 'other:2', level: 'alert', count: 1 }, { nowMs: baseMs + 120 * 1000, hm: 842 }).reason,
    'hourly-cap'
  );

  // buildChiefProactiveAlerts(snap, { applySilence: true }) 확인
  const snap = { time: '14:00', work: { carried: 2, remaining: 4 }, env: { units: [{ unit: '1호기', days: 8, ackToday: true }] } };
  const filtered = t.buildChiefProactiveAlerts(snap, { applySilence: true, nowMs: baseMs + 6 * 3600 * 1000, hm: 840 });
  assert.ok(filtered.some(a => a.key === 'carry'), '신규 미해결 이월 알림은 유지되어야 함');
  assert.ok(!filtered.some(a => a.key === 'env'), '오늘 확인(ackToday)된 환경 알림은 제외되어야 함');
});

test('⑥ 클라우드 동기화 안전성 — STATE_KEYS·V2_WHOLE 보존 및 jisuCloudPushKey 호출 확인', () => {
  const mState = HTML.match(/var STATE_KEYS=\[([\s\S]*?)\];/);
  assert.ok(mState && mState[1].includes("'jisu-chief-memory-v1'") && mState[1].includes("'jisu-playbook-v1'"));
  const mV2 = HTML.match(/var V2_WHOLE=\{([\s\S]*?)\};/);
  assert.ok(mV2 && mV2[1].includes("'jisu-chief-memory-v1':'_admin'") && mV2[1].includes("'jisu-playbook-v1':'_admin'"));

  const w = loadChiefWindow();
  w.jisuChiefTest.addChiefMemory('동기화 검증용 현장 규칙 확인해', { confirmed: true });
  assert.ok(w.jisuCloudPushCalls.includes('jisu-chief-memory-v1'), 'jisuCloudPushKey(jisu-chief-memory-v1) 호출 누락');
  assert.ok(w.jisuCloudPushCalls.includes('jisu-playbook-v1'), '승격 시 jisuCloudPushKey(jisu-playbook-v1) 호출 누락');
});

