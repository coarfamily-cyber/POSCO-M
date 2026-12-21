// 실행: NODE_PATH=node_modules node tests/kpi-kakao-20261221.test.js
// 2026-12-21 POSCO-M KPI · 카카오 알림톡 Dry-Run(07:50 1회 Cron) 적용·배포 검증
//   · lib/jisu-notify-core.js — 템플릿 5종·마스킹·쿨다운·멱등키·방해금지·백오프·4조2교대(주주야야휴휴)·실제 JISU 레코드 집계
//   · api/kakao-notify.js — Dry-Run 기본(외부 fetch 0)·마스킹 로그·인증·검증 오류
//   · api/kpi-rollup.js — 시크릿 인증·dryRun(무쓰기)·mock RTDB 로 PUT/POST 경로 검증
//   · scripts/backfill-kpi-daily.js — 날짜 열거·dry-run(무쓰기) 백필
//   · JISU/admin-kpi-kakao.html (인라인 스크립트 문법·스타일 균형·실데이터 연결부) + login-gate 관리자 링크
//   · vercel.json(하루 1회 50 22 * * *) · database.rules.json(기존 유지 + 신규 노드) · .env.example
// 운영 Firebase RTDB 쓰기·실제 발송 없음(모든 네트워크는 로컬 mock 또는 호출 금지 검사).
'use strict';
const fs = require('fs');
const path = require('path');
const vm = require('vm');
const crypto = require('crypto');
const assert = require('assert/strict');
const { test } = require('node:test');

const ROOT = path.join(__dirname, '..');
const core = require('../lib/jisu-notify-core');
const kakao = require('../api/kakao-notify');
const rollup = require('../api/kpi-rollup');
const backfill = require('../scripts/backfill-kpi-daily');
const jisuAuth = require('../lib/jisu-auth');

const read = (p) => fs.readFileSync(path.join(ROOT, p), 'utf8');
const ENV_KEYS = ['KAKAO_DRY_RUN', 'KAKAO_PROVIDER', 'KAKAO_TIMEOUT_MS', 'KAKAO_MAX_RETRIES', 'JISU_NOTIFY_SECRET', 'CRON_SECRET',
  'FIREBASE_SERVICE_ACCOUNT_JSON', 'FIREBASE_DATABASE_URL', 'FIREBASE_DB_URL', 'SOLAPI_API_KEY', 'SOLAPI_API_SECRET', 'SOLAPI_PF_ID', 'SOLAPI_SENDER_NO',
  'NHN_APP_KEY', 'NHN_SECRET_KEY', 'NHN_SENDER_KEY', 'ALIGO_API_KEY', 'ALIGO_USER_ID', 'ALIGO_SENDER_KEY'];
function withEnv(vars, fn) {
  const saved = {};
  ENV_KEYS.forEach((k) => { saved[k] = process.env[k]; });
  ENV_KEYS.forEach((k) => { delete process.env[k]; });
  Object.keys(vars || {}).forEach((k) => { if (vars[k] != null) process.env[k] = vars[k]; });
  const restore = () => ENV_KEYS.forEach((k) => { if (saved[k] === undefined) delete process.env[k]; else process.env[k] = saved[k]; });
  let out;
  try { out = fn(); } catch (e) { restore(); throw e; }
  if (out && typeof out.then === 'function') return out.then((v) => { restore(); return v; }, (e) => { restore(); throw e; });
  restore();
  return out;
}
function makeRes() {
  const res = { statusCode: 200, headers: {}, body: null, ended: false };
  res.setHeader = (k, v) => { res.headers[String(k).toLowerCase()] = v; };
  res.status = (c) => { res.statusCode = c; return res; };
  res.json = (j) => { res.body = j; return res; };
  res.end = () => { res.ended = true; return res; };
  return res;
}
const FULL_VARS = {
  zoneName: '출고', shiftName: '1조', taskId: 'TSK-204', elapsedMin: '44', slaLimitMin: '30', deltaMin: '14',
  closingTimeKst: '18:00', fromShift: '1조', toShift: '2조', pendingCount: '3', delayedCount: '1',
  eventLabel: '발급', passId: 'TMP-088', workerName: '김현장', validUntilKst: '2026-12-21 22:00', approverName: '박관리',
  alertCode: 'AUTH_403_SPIKE', component: 'api/kakao-notify', severity: 'P0', summary: '비인가 호출', detectedAtKst: '2026-12-21 20:02',
  periodLabel: '일간', totalProcessed: '197', slaRate: '90.5', avgCycleMin: '26.4', deltaPct: '+6.4%', topBottleneckZone: '출고 (outbound)',
  dashboardUrl: 'https://coarfamily-cyber.github.io/POSCO-M/JISU/',
};

/* 실제 JISU 금일작업(jisu-commands-v1) 형식 표본 */
const COMMANDS = [
  { id: 't1', target: 'outbound:L1', kind: 'instruction', text: '출고 L1 18 TON', at: '12. 21. 09:00', day: '2026-12-21', completed: true, completedAt: '12. 21. 09:25', crew: '1조', closed: true },
  { id: 't2', target: 'inbound', kind: 'instruction', text: '입고 PP 10 TON', at: '12. 21. 10:00', day: '2026-12-21', completed: true, completedAt: '12. 21. 10:45', crew: '2조', closed: true },
  { id: 't3', target: 'packaging', kind: 'instruction', text: '포장 10 LOT', at: '12. 21. 11:00', day: '2026-12-21', completed: true, short: true, review: 'pending', completedAt: '12. 21. 11:10', crew: '1조' },
  { id: 't4', target: 'outbound', kind: 'instruction', text: '출고 5 TON', at: '12. 21. 08:30', day: '2026-12-21', completed: false, closed: true, carried: true, carriedTo: 'c_t4_1222', crew: '1조' },
  { id: 't5', target: 'production-a', kind: 'instruction', text: '생산A 야간', at: '12. 21. 23:30', day: '2026-12-21', completed: true, completedAt: '12. 22. 00:10', crew: '3조' },
  { id: 't6', target: 'production-a', kind: 'instruction', text: '생산A 야간2', at: '12. 22. 01:00', day: '2026-12-22', completed: true, completedAt: '12. 22. 01:20', crew: '3조' },
  { id: 'n1', target: '*', kind: 'notice', text: '공지', at: '12. 21. 09:00', day: '2026-12-21' },
  { id: 'demo_dispatch_1', target: 'outbound', kind: 'instruction', text: 'demo', at: '11. 15. 예시', day: '2026-12-21' },
  { id: 't7', target: 'inbound', kind: 'instruction', text: '입고 12/22', at: '12. 22. 09:00', day: '2026-12-22', completed: false, crew: '4조' },
  { id: 'c_t4_1222', target: 'outbound', kind: 'instruction', text: '출고 5 TON 이월', at: '12. 22. 00:00', day: '2026-12-22', carryFrom: 't4', carryCount: 1, crew: '1조', review: 'ok' },
];

test('1. 템플릿 5종 — 변수형 본문 렌더링·누락 변수 감지', () => {
  const keys = Object.keys(core.ALIMTALK_TEMPLATES);
  assert.equal(keys.length, 5);
  for (const k of keys) {
    const tpl = core.ALIMTALK_TEMPLATES[k];
    assert.ok(tpl.code && tpl.trigger && tpl.severity && tpl.body.includes('#{'), k);
    const vars = {};
    tpl.variables.forEach((v) => { const key = v.slice(2, -1); vars[key] = FULL_VARS[key] != null ? FULL_VARS[key] : 'X'; });
    const r = core.renderTemplate(k, vars);
    assert.equal(r.valid, true, k + ' 렌더 실패: ' + r.missingVars.join(','));
    assert.equal(r.templateCode, tpl.code);
    assert.ok(!r.renderedText.includes('#{'), k + ' 미치환 변수');
    const bad = core.renderTemplate(k, {});
    assert.equal(bad.valid, false);
    assert.equal(bad.missingVars.length, tpl.variables.length);
  }
  assert.throws(() => core.renderTemplate('NO_SUCH', {}), /UNKNOWN_TEMPLATE/);
  /* 카카오 심사용 금지 문구(광고성) 없음 */
  for (const k of keys) {
    assert.ok(!/광고|할인|이벤트|프로모션/.test(core.ALIMTALK_TEMPLATES[k].body), k);
    assert.equal(core.ALIMTALK_TEMPLATES[k].buttons[0].type, 'WL');
  }
  assert.equal(core.ALIMTALK_TEMPLATES.JISU_SYS_ALERT.bypassQuietHours, true);
});

test('2. 개인정보 마스킹·민감필드 제거', () => {
  assert.equal(core.maskPhone('010-1234-5678'), '010-****-5678');
  assert.equal(core.maskPhone('01012345678'), '010-****-5678');
  assert.equal(core.maskPhone('0101234567'), '010-***-4567');
  assert.equal(core.maskPhone('12345'), '***');
  assert.equal(core.maskPhone(''), '***');
  assert.equal(core.maskPhone(null), '***');
  const scrubbed = core.scrubSensitive({ token: 'abc', apiSecret: 'x', nested: { phone: '010-1234-5678', recipientNo: '010-9999-8888' }, ok: 1 });
  assert.equal(scrubbed.token, '[REDACTED]');
  assert.equal(scrubbed.apiSecret, '[REDACTED]');
  assert.equal(scrubbed.nested.phone, '010-****-5678');
  assert.equal(scrubbed.nested.recipientNo, '010-****-8888');
  assert.equal(scrubbed.ok, 1);
});

test('3. 멱등키 결정적·입력별 고유 / 쿨다운 키 정규화', () => {
  const a = core.buildIdempotencyKey({ triggerType: 'sla_delay', zone: '출고', refId: 't1', timeBucket: 100 });
  const b = core.buildIdempotencyKey({ triggerType: 'SLA_DELAY', zone: '출고', refId: 'T1', timeBucket: 100 });
  const c = core.buildIdempotencyKey({ triggerType: 'sla_delay', zone: '입고', refId: 't1', timeBucket: 100 });
  assert.equal(a, b);
  assert.notEqual(a, c);
  assert.match(a, /^idem_[a-f0-9]{16}$/);
  assert.equal(core.buildCooldownKey('sla_delay', 'ALL'), 'sla_delay__ALL');
  const cdKey = core.buildCooldownKey('sla_delay', '출고:L1');
  assert.ok(cdKey.startsWith('sla_delay__') && cdKey.endsWith('L1') && !/[:가-힣]/.test(cdKey));
  assert.equal(core.buildCooldownKey('', ''), 'unknown__ALL');
});

test('4. 쿨다운 — 창 안 차단·만료 후 허용', () => {
  const now = 1_000_000_000;
  assert.deepEqual(core.checkCooldown(null, 15, now), { blocked: false, remainingSec: 0 });
  const blocked = core.checkCooldown(now - 5 * 60000, 15, now);
  assert.equal(blocked.blocked, true);
  assert.equal(blocked.remainingSec, 600);
  assert.equal(core.checkCooldown(now - 15 * 60000, 15, now).blocked, false);
  assert.equal(core.checkCooldown(now - 1000, 0, now).blocked, false);
});

test('5. 방해금지 시간(22:00~07:00 KST) 야간 순환·P0 우회', () => {
  const cfg = { enabled: true, start: '22:00', end: '07:00', bypassForEmergency: true };
  const atKst = (y, m, d, hh, mm) => Date.UTC(y, m - 1, d, hh, mm) - 9 * 3600000;
  assert.equal(core.isQuietHours(atKst(2026, 12, 21, 23, 0), cfg, 'P1'), true);
  assert.equal(core.isQuietHours(atKst(2026, 12, 22, 3, 30), cfg, 'INFO'), true);
  assert.equal(core.isQuietHours(atKst(2026, 12, 21, 21, 59), cfg, 'P1'), false);
  assert.equal(core.isQuietHours(atKst(2026, 12, 22, 7, 0), cfg, 'P1'), false);
  assert.equal(core.isQuietHours(atKst(2026, 12, 21, 23, 0), cfg, 'P0'), false);
  assert.equal(core.isQuietHours(atKst(2026, 12, 21, 23, 0), { enabled: false }, 'P1'), false);
  assert.equal(core.isQuietHours(atKst(2026, 12, 21, 12, 0), { enabled: true, start: '11:00', end: '13:00' }, 'P1'), true);
});

test('6. 지수 백오프 — 상한 준수', () => {
  assert.equal(core.calcBackoffDelayMs(1, 500, 8000), 500);
  assert.equal(core.calcBackoffDelayMs(2, 500, 8000), 1000);
  assert.equal(core.calcBackoffDelayMs(3, 500, 8000), 2000);
  assert.equal(core.calcBackoffDelayMs(10, 500, 8000), 8000);
  assert.equal(core.calcBackoffDelayMs(1, 400, 4000, 0.2) >= 50, true);
});

test('7. RBAC · 시크릿 상수시간 비교 · 수치 델타', () => {
  assert.equal(core.isAuthorizedRole('admin'), true);
  assert.equal(core.isAuthorizedRole('dev'), true);
  assert.equal(core.isAuthorizedRole('system'), true);
  assert.equal(core.isAuthorizedRole('worker'), false);
  assert.equal(core.isAuthorizedRole(null), false);
  assert.equal(core.safeCompareSecret('secret-123', 'secret-123'), true);
  assert.equal(core.safeCompareSecret('secret-123', 'secret-124'), false);
  assert.equal(core.safeCompareSecret('', ''), false);
  assert.equal(core.calcDeltaPct(110, 100), 10);
  assert.equal(core.calcDeltaPct(0, 0), 0);
  assert.equal(core.calcDeltaPct(5, 0), null);
});

test('8. POSCO-M 실제 4조 2교대(주주야야휴휴) — KST 08:00/18:00 경계와 교대일', () => {
  const atKst = (y, m, d, hh, mm) => Date.UTC(y, m - 1, d, hh, mm) - 9 * 3600000;
  /* 기준일 2026-12-21: 1조 주1 · 2조 야1 · 3조 휴1 · 4조 휴2 */
  assert.deepEqual(core.crewShiftState('1조', '2026-12-21'), { crew: '1조', code: '주', label: '주1', idx: 0 });
  assert.deepEqual(core.crewShiftState('2조', '2026-12-21'), { crew: '2조', code: '야', label: '야1', idx: 2 });
  assert.equal(core.crewShiftState('3조', '2026-12-21').label, '휴1');
  assert.equal(core.crewShiftState('5조', '2026-12-21'), null);

  const bDay = core.getKstShiftBucket(atKst(2026, 12, 21, 10, 0));
  assert.equal(bDay.opDate, '2026-12-21');
  assert.equal(bDay.shiftType, 'DAY');
  assert.equal(bDay.shiftLabel, '주간');
  assert.equal(bDay.closingTimeKst, '18:00');
  assert.deepEqual(bDay.workingCrews, ['1조']);
  assert.equal(bDay.shiftKey, '2026-12-21_DAY');

  /* 다음 날 주간: 1조 주2 + 4조 주1 */
  const bDay2 = core.getKstShiftBucket(atKst(2026, 12, 22, 10, 0));
  assert.equal(bDay2.opDate, '2026-12-22');
  assert.deepEqual(bDay2.workingCrews, ['1조', '4조']);

  /* 18:00 경계 — 야간: 2조 야1 */
  const bNight = core.getKstShiftBucket(atKst(2026, 12, 21, 19, 0));
  assert.equal(bNight.shiftType, 'NIGHT');
  assert.equal(bNight.opDate, '2026-12-21');
  assert.equal(bNight.closingTimeKst, '08:00');
  assert.deepEqual(bNight.workingCrews, ['2조']);

  /* 00:00~07:59 는 전날 야간 교대 (00:00 정각은 교대일 전날 야간) */
  const bAfterMid = core.getKstShiftBucket(atKst(2026, 12, 22, 2, 0));
  assert.equal(bAfterMid.opDate, '2026-12-21');
  assert.equal(bAfterMid.shiftType, 'NIGHT');
  assert.deepEqual(bAfterMid.workingCrews, ['2조']);

  /* 07:50 (Cron 시각) → 교대일 = 전날(2026-12-20) 야간 */
  const bCron = core.getKstShiftBucket(atKst(2026, 12, 21, 7, 50));
  assert.equal(bCron.opDate, '2026-12-20');
  assert.equal(bCron.shiftType, 'NIGHT');
  assert.equal(bCron.closingTimeKst, '08:00');
  assert.equal(core.toKstDateString(atKst(2026, 12, 21, 7, 50)), '2026-12-21');
});

test('9. JISU 로컬 시각("MM. DD. HH:MM") 파싱 · 연도 넘김 보정', () => {
  assert.equal(core.parseKstLocalTime('12. 21. 09:00', '2026-12-21'), Date.UTC(2026, 11, 21, 0, 0));
  assert.equal(core.parseKstLocalTime('12. 21. 09:00:30', '2026-12-21'), Date.UTC(2026, 11, 21, 0, 0, 30));
  assert.equal(core.parseKstLocalTime('2026. 12. 21. 09:00', null), Date.UTC(2026, 11, 21, 0, 0));
  assert.equal(core.parseKstLocalTime('0', '2026-12-21'), null);
  assert.equal(core.parseKstLocalTime('garbage', null), null);
  /* 1월 초 기록의 완료시각이 "12. 31." 이면 전년도로 보정 */
  assert.equal(core.parseKstLocalTime('12. 31. 23:30', '2027-01-01'), Date.UTC(2026, 11, 31, 14, 30));
  assert.equal(core.toKstDateString(Date.UTC(2026, 11, 21, 0, 0)), '2026-12-21');
  assert.equal(core.addDaysYmd('2026-03-01', -1), '2026-02-28');
});

test('10. 실제 jisu-commands-v1 레코드 정규화 — 공지·데모 제외, 08:00/00:00·이월 경계', () => {
  const tasks = core.selectJisuCommandsForDate(COMMANDS, '2026-12-21');
  assert.deepEqual(tasks.map((t) => t.id), ['t1', 't2', 't3', 't4', 't5', 't6']);
  const byId = Object.fromEntries(tasks.map((t) => [t.id, t]));
  assert.equal(byId.t1.zone, 'outbound');          /* target 'outbound:L1' → 구역 outbound */
  assert.equal(byId.t1.target, 'outbound:L1');
  assert.equal(byId.t1.operationalDate, '2026-12-21');
  assert.equal(byId.t1.cycleTimeMin, 25);
  assert.equal(byId.t1.slaDelayed, false);
  assert.equal(byId.t1.completed, true);
  assert.equal(byId.t2.cycleTimeMin, 45);
  assert.equal(byId.t2.slaDelayed, true);
  assert.equal(byId.t3.short, true);
  assert.equal(byId.t3.slaDelayed, true);
  assert.equal(byId.t4.completed, false);
  assert.equal(byId.t4.carried, true);
  assert.equal(byId.t4.slaDelayed, true);
  assert.equal(byId.t5.cycleTimeMin, 40);          /* 12-21 23:30 → 12-22 00:10 */
  assert.equal(byId.t5.operationalDate, '2026-12-21');
  assert.equal(byId.t6.operationalDate, '2026-12-21'); /* 12-22 01:00 → 전날 야간 교대 */
  assert.equal(byId.t6.cycleTimeMin, 20);
  assert.equal(byId.t6.slaDelayed, false);

  /* 12-22 교대일: t7(주간) + 00:00 이월 카드 c_t4_1222 */
  const next = core.selectJisuCommandsForDate(COMMANDS, '2026-12-22');
  assert.deepEqual(next.map((t) => t.id), ['t7', 'c_t4_1222']);
  assert.equal(next.find((t) => t.id === 'c_t4_1222').operationalDate, '2026-12-22');
});

test('11. 일별 KPI 롤업 집계 — 실제 레코드 기준 처리량·SLA·병목·교대·알림 지표', () => {
  const tasks = core.selectJisuCommandsForDate(COMMANDS, '2026-12-21');
  const dayLogs = [
    { ts: Date.UTC(2026, 11, 21, 1, 0), status: 'DRY_RUN_OK', latencyMs: 42 },
    { ts: Date.UTC(2026, 11, 21, 2, 0), status: 'SENT', latencyMs: 100 },
    { ts: Date.UTC(2026, 11, 21, 3, 0), status: 'FAILED', latencyMs: 6000 },
  ];
  const s = core.aggregateDailyKpi(tasks, '2026-12-21', dayLogs, { tempZonePassCount: 2, source: 'test' });
  assert.equal(s.date, '2026-12-21');
  assert.equal(s.totalTasks, 6);
  assert.equal(s.completedTasks, 5);
  assert.equal(s.slaDelayed, 4);
  assert.equal(s.slaCompliant, 2);
  assert.equal(s.slaComplianceRate, 33.3);
  assert.equal(s.slaDelayRate, 66.7);
  assert.equal(s.avgCycleMin, 28);                 /* (25+45+10+40+20)/5 */
  assert.equal(s.tempZonePassCount, 2);
  assert.equal(s.tempZonePassRate, 33.3);
  assert.equal(s.source, 'test');

  assert.equal(s.byZone.outbound.total, 2);
  assert.equal(s.byZone.outbound.delayed, 1);
  assert.equal(s.byZone.inbound.total, 1);
  assert.equal(s.byZone.packaging.delayed, 1);
  assert.equal(s.byZone['production-a'].total, 2);
  assert.equal(s.bottleneckRanking[0].zone, 'inbound');
  assert.equal(s.bottleneckRanking[0].bottleneckScore, 96);
  assert.equal(s.byShift['1조'].total, 3);
  assert.equal(s.byShift['1조'].completed, 2);
  assert.equal(s.byShift['1조'].delayed, 2);
  assert.equal(s.byShift['2조'].total, 1);
  assert.equal(s.byShift['3조'].total, 2);
  assert.equal(s.byShift['3조'].delayed, 1);

  assert.equal(s.notifications.total, 3);
  assert.equal(s.notifications.success, 2);
  assert.equal(s.notifications.failed, 1);
  assert.equal(s.notifications.successRate, 66.7);
  assert.equal(s.notifications.avgLatencyMs, 2047);

  /* 안내서 일반 task 형식(status·cycleTimeMin·zone·shift)도 그대로 집계 */
  const generic = core.aggregateDailyKpi([
    { status: 'completed', cycleTimeMin: 12, zone: 'A구역', shift: 'A조(주)', slaLimitMin: 30 },
    { status: 'completed', cycleTimeMin: 44, zone: 'A구역', shift: 'A조(주)', slaLimitMin: 30 },
    { status: 'pending', zone: 'B구역', shift: 'C조(야)', tempZonePass: true },
  ], '2026-12-21', []);
  assert.equal(generic.totalTasks, 3);
  assert.equal(generic.completedTasks, 2);
  assert.equal(generic.slaDelayed, 1);
  assert.equal(generic.tempZonePassCount, 1);
  assert.equal(generic.avgCycleMin, 28);
});

test('12. 상태 파싱 — {v: JSON문자열} · 배열 · zones 복사본 병합', () => {
  assert.deepEqual(core.parseCommandsState({ v: JSON.stringify(COMMANDS), t: 1 }).length, COMMANDS.length);
  assert.deepEqual(core.parseCommandsState(COMMANDS).length, COMMANDS.length);
  assert.deepEqual(core.parseCommandsState(null), []);
  assert.deepEqual(core.parseCommandsState('not-json'), []);
  assert.deepEqual(core.parseCommandsState({ a: { id: 'x', target: 'inbound' }, b: { id: 'y' } }).length, 2);

  const zones = { outbound: { commands: { t1: COMMANDS[0] } }, inbound: { commands: { t2: COMMANDS[1] } } };
  const notices = { n1: COMMANDS[6] };
  const merged = core.collectCommandsFromZones(zones, notices);
  assert.deepEqual(merged.map((r) => r.id).sort(), ['n1', 't1', 't2']);
  assert.equal(core.mergeCommandLists(merged, [COMMANDS[0], { id: 'new1' }]).length, 4);
  assert.equal(core.mergeCommandLists(merged, [COMMANDS[0], { id: 'new1' }]).find((r) => r.id === 't1').text, COMMANDS[0].text);
});

test('13. api/kakao-notify — Dry-Run 기본·마스킹 로그·인증/검증 오류, 외부 fetch 0', async () => {
  const realFetch = global.fetch;
  let fetchCalls = 0;
  global.fetch = async () => { fetchCalls += 1; throw new Error('NO_NETWORK_ALLOWED'); };
  try {
    await withEnv({ JISU_NOTIFY_SECRET: 'unit-secret-1234567890abcdef' }, async () => {
      /* KAKAO_DRY_RUN 미설정 → Dry-Run */
      const res1 = makeRes();
      await kakao({ method: 'POST', headers: { 'x-jisu-secret': 'unit-secret-1234567890abcdef' }, body: {
        templateKey: 'JISU_KPI_SUMMARY', zone: 'outbound', dryRun: false, vars: FULL_VARS, enableSmsFallback: true,
        recipients: [{ phone: '010-1234-5678', group: '관리자' }],
      } }, res1);
      assert.equal(res1.statusCode, 200);
      assert.equal(res1.body.ok, true);
      assert.equal(res1.body.dryRun, true);
      assert.equal(res1.body.provider, 'dry-run');
      assert.equal(res1.body.results.length, 1);
      assert.equal(res1.body.results[0].status, 'DRY_RUN_OK');
      assert.equal(res1.body.results[0].recipientMasked, '010-****-5678');
      assert.ok(!JSON.stringify(res1.body).includes('1234-5678'), '원본 전화번호 노출');
      assert.match(res1.body.idempotencyKey, /^idem_[a-f0-9]{16}$/);
      assert.equal(fetchCalls, 0);

      /* 템플릿 변수 누락 → 400 */
      const res2 = makeRes();
      await kakao({ method: 'POST', headers: { 'x-jisu-secret': 'unit-secret-1234567890abcdef' }, body: {
        templateKey: 'JISU_SLA_DELAY', vars: {}, recipients: ['01012345678'],
      } }, res2);
      assert.equal(res2.statusCode, 400);
      assert.equal(res2.body.error, 'MISSING_TEMPLATE_VARS');
      assert.ok(res2.body.missingVars.includes('zoneName'));

      /* 잘못된 템플릿·수신자 없음 */
      const res3 = makeRes();
      await kakao({ method: 'POST', headers: { 'x-jisu-secret': 'unit-secret-1234567890abcdef' }, body: { templateKey: 'NOPE', vars: FULL_VARS, recipients: ['01012345678'] } }, res3);
      assert.equal(res3.statusCode, 400);
      const res4 = makeRes();
      await kakao({ method: 'POST', headers: { 'x-jisu-secret': 'unit-secret-1234567890abcdef' }, body: { templateKey: 'JISU_KPI_SUMMARY', vars: FULL_VARS, recipients: [] } }, res4);
      assert.equal(res4.statusCode, 400);
      assert.equal(res4.body.error, 'NO_RECIPIENTS');

      /* 인증 없음 / 잘못된 시크릿 */
      const res5 = makeRes();
      await kakao({ method: 'POST', headers: {}, body: {} }, res5);
      assert.equal(res5.statusCode, 401);
      const res6 = makeRes();
      await kakao({ method: 'POST', headers: { 'x-jisu-secret': 'wrong-secret' }, body: {} }, res6);
      assert.equal(res6.statusCode, 401);

      /* 메서드/프리플라이트/CORS */
      const res7 = makeRes();
      await kakao({ method: 'GET', headers: {} }, res7);
      assert.equal(res7.statusCode, 405);
      const res8 = makeRes();
      await kakao({ method: 'OPTIONS', headers: { origin: 'https://coarfamily-cyber.github.io' } }, res8);
      assert.equal(res8.statusCode, 204);
      assert.equal(res8.headers['access-control-allow-origin'], 'https://coarfamily-cyber.github.io');
      assert.equal(fetchCalls, 0);
    });

    /* 어댑터 선택: 미설정/true → Dry-Run, 'false' + 키 → Solapi */
    withEnv({}, () => {
      assert.equal(kakao.resolveAdapter('solapi').name, 'dry-run');
      assert.equal(kakao.isDryRunEnv(), true);
    });
    withEnv({ KAKAO_DRY_RUN: 'true', SOLAPI_API_KEY: 'k', SOLAPI_API_SECRET: 's', SOLAPI_PF_ID: 'p' }, () => {
      assert.equal(kakao.resolveAdapter('solapi').name, 'dry-run');
    });
    withEnv({ KAKAO_DRY_RUN: 'false', SOLAPI_API_KEY: 'k', SOLAPI_API_SECRET: 's', SOLAPI_PF_ID: 'p' }, () => {
      assert.equal(kakao.isDryRunEnv(), false);
      assert.equal(kakao.resolveAdapter('solapi').name, 'solapi');
      assert.equal(kakao.resolveAdapter('nhncloud').name, 'dry-run');   /* 키 없음 → 안전 폴백 */
    });

    /* 재시도 후 SMS 폴백 오케스트레이터 */
    let smsCalls = 0;
    const failing = {
      name: 'failing', async sendAlimtalk() { throw new Error('primary down'); },
      async sendSmsFallback({ to }) { smsCalls += 1; return { ok: true, provider: 'failing-sms', status: 'FALLBACK_SMS', messageId: 'sms_' + to.slice(-4) }; },
    };
    const out = await kakao.dispatchWithRetry(failing, { to: '01012345678', renderedText: 'x' }, { maxRetries: 1, enableSmsFallback: true });
    assert.equal(out.status, 'FALLBACK_SMS');
    assert.equal(out.attempts, 2);
    assert.equal(smsCalls, 1);
    assert.match(out.error, /PRIMARY_FAILED/);
  } finally {
    global.fetch = realFetch;
  }
});

test('14. api/kpi-rollup — 시크릿 인증·dryRun 무쓰기·mock RTDB PUT/POST', async () => {
  const secret = 'rollup-secret-1234567890abcdef';
  const dbBase = 'https://unit-test-db.firebaseio.com';
  const { privateKey } = crypto.generateKeyPairSync('rsa', { modulusLength: 1024 });
  const pem = privateKey.export({ type: 'pkcs8', format: 'pem' });
  const calls = [];
  const realFetch = global.fetch;

  function mockFetch(url, opts) {
    const u = String(url); const method = (opts && opts.method) || 'GET';
    calls.push({ u, method, body: opts && opts.body ? String(opts.body) : null });
    const json = (status, obj) => ({ ok: status >= 200 && status < 300, status, json: async () => obj });
    if (u === 'https://oauth2.googleapis.com/token') return Promise.resolve(json(200, { access_token: 'mock-token', expires_in: 3600 }));
    if (u.startsWith(dbBase + '/jisu/state/jisu-commands-v1.json')) return Promise.resolve(json(200, { v: JSON.stringify(COMMANDS), t: 3, by: 'test' }));
    if (u.startsWith(dbBase + '/jisu/temp_zone_passes.json')) return Promise.resolve(json(200, {
      '2026-12-21_NIGHT': { 'worker:a': { workerKey: 'a', toZone: 'outbound', grantedAt: Date.UTC(2026, 11, 21, 10, 0), expiresAt: Date.UTC(2026, 11, 21, 23, 0), active: true } },
    }));
    if (u.startsWith(dbBase + '/jisu/notify_logs.json')) return Promise.resolve(json(200, {
      logA: { ts: Date.UTC(2026, 11, 21, 1, 0), status: 'DRY_RUN_OK', latencyMs: 40 },
      logB: { ts: Date.UTC(2026, 11, 20, 1, 0), status: 'SENT', latencyMs: 90 },
    }));
    if (u.startsWith(dbBase + '/jisu/kpi_daily/2026-12-21.json') && method === 'PUT') return Promise.resolve(json(200, JSON.parse(opts.body)));
    if (u.startsWith(dbBase + '/jisu/audit_logs.json') && method === 'POST') return Promise.resolve(json(200, { name: 'audit_key_1' }));
    return Promise.resolve(json(404, { error: 'not found' }));
  }

  try {
    await withEnv({
      JISU_NOTIFY_SECRET: secret, FIREBASE_DATABASE_URL: dbBase,
      FIREBASE_SERVICE_ACCOUNT_JSON: JSON.stringify({ type: 'service_account', client_email: 'unit@test.iam.gserviceaccount.com', private_key: pem }),
    }, async () => {
      jisuAuth.resetCache();
      global.fetch = mockFetch;

      /* 인증 실패 */
      const bad1 = makeRes();
      await rollup({ method: 'GET', headers: {}, query: {} }, bad1);
      assert.equal(bad1.statusCode, 401);
      const bad2 = makeRes();
      await rollup({ method: 'GET', headers: { 'x-jisu-secret': 'wrong' }, query: {} }, bad2);
      assert.equal(bad2.statusCode, 401);
      const badMethod = makeRes();
      await rollup({ method: 'DELETE', headers: { 'x-jisu-secret': secret }, query: {} }, badMethod);
      assert.equal(badMethod.statusCode, 405);

      /* dryRun=1 — 집계만, 쓰기 0 */
      calls.length = 0;
      const dry = makeRes();
      await rollup({ method: 'GET', headers: { 'x-jisu-secret': secret }, query: { date: '2026-12-21', dryRun: '1' } }, dry);
      assert.equal(dry.statusCode, 200);
      assert.equal(dry.body.ok, true);
      assert.equal(dry.body.dryRun, true);
      assert.equal(dry.body.source, 'jisu/state/jisu-commands-v1');
      assert.equal(dry.body.summary.totalTasks, 6);
      assert.equal(dry.body.summary.completedTasks, 5);
      assert.equal(dry.body.summary.slaComplianceRate, 33.3);
      assert.equal(dry.body.summary.tempZonePassCount, 1);       /* 모의 temp_zone_passes 발급 1건 */
      assert.equal(dry.body.summary.notifications.total, 1);     /* 당일 로그 1건만 */
      assert.equal(dry.body.summary.generatedBy, 'api/kpi-rollup');
      assert.equal(calls.some((c) => c.u.startsWith(dbBase) && (c.method === 'PUT' || c.method === 'POST' || c.method === 'PATCH' || c.method === 'DELETE')), false, 'dryRun 인데 RTDB 쓰기 호출');
      assert.ok(calls.every((c) => !c.u.includes('/api/push') && !c.u.includes('ntfy') && !c.u.includes('solapi') && !c.u.includes('aligo') && !c.u.includes('toast.com')));

      /* 기본 실행(=Cron) — kpi_daily PUT + audit_logs POST */
      calls.length = 0;
      const run = makeRes();
      await rollup({ method: 'GET', headers: { authorization: 'Bearer ' + secret }, query: { date: '2026-12-21' } }, run);
      assert.equal(run.statusCode, 200);
      assert.equal(run.body.dryRun, false);
      const put = calls.find((c) => c.method === 'PUT');
      assert.ok(put && put.u === dbBase + '/jisu/kpi_daily/2026-12-21.json');
      const putBody = JSON.parse(put.body);
      assert.equal(putBody.totalTasks, 6);
      assert.equal(putBody.byShift['1조'].total, 3);
      const post = calls.find((c) => c.method === 'POST');
      assert.ok(post && post.u === dbBase + '/jisu/audit_logs.json');
      const audit = JSON.parse(post.body);
      assert.equal(audit.action, 'KPI_ROLLUP');
      assert.equal(audit.actorUid, 'system-cron');
      assert.equal(audit.targetDate, '2026-12-21');
      /* CRON_SECRET Bearer 도 허용 */
      calls.length = 0;
      const viaCron = makeRes();
      await withEnv({ CRON_SECRET: 'cron-secret-xyz' }, async () => {
        await rollup({ method: 'GET', headers: { authorization: 'Bearer cron-secret-xyz' }, query: { date: '2026-12-21', dryRun: '1' } }, viaCron);
      });
      assert.equal(viaCron.statusCode, 200);
    });

    /* 서비스 계정 미설정 → 쓰기 없이 200 dryRun skip */
    await withEnv({ JISU_NOTIFY_SECRET: secret }, async () => {
      const r = makeRes();
      await rollup({ method: 'GET', headers: { 'x-jisu-secret': secret }, query: { date: '2026-12-21' } }, r);
      assert.equal(r.statusCode, 200);
      assert.equal(r.body.dryRun, true);
      assert.equal(r.body.skippedWrite, true);
      assert.equal(r.body.targetDate, '2026-12-21');
    });
  } finally {
    global.fetch = realFetch;
  }
});

test('15. scripts/backfill-kpi-daily.js — 날짜 열거·dry-run 백필(무쓰기)', async () => {
  assert.deepEqual(backfill.parseArgs(['--from', '2026-12-20', '--to', '2026-12-22', '--dry-run']), { dryRun: true, from: '2026-12-20', to: '2026-12-22' });
  assert.deepEqual(backfill.enumerateDates('2026-12-20', '2026-12-22'), ['2026-12-20', '2026-12-21', '2026-12-22']);
  assert.deepEqual(backfill.enumerateDates('2026-12-22', '2026-12-21'), []);

  const puts = [];
  const readMock = async (p, method, body) => {
    if (p === 'jisu/state/jisu-commands-v1') return { v: JSON.stringify(COMMANDS), t: 1 };
    if (p === 'jisu/notify_logs') return { logA: { ts: Date.UTC(2026, 11, 21, 1, 0), status: 'DRY_RUN_OK', latencyMs: 40 } };
    if (p === 'jisu/temp_zone_passes') return {};
    if (method === 'PUT') { puts.push({ p, body }); return body; }
    return null;
  };
  const logged = [];
  const out = await backfill.runBackfill({ dates: ['2026-12-20', '2026-12-21', '2026-12-22'], dryRun: true, read: readMock, log: (s) => logged.push(s) });
  assert.equal(out.length, 3);
  assert.equal(puts.length, 0, 'dryRun 인데 PUT 호출');
  assert.equal(out[1].date, '2026-12-21');
  assert.equal(out[1].totalTasks, 6);
  assert.equal(out[1].slaComplianceRate, 33.3);
  assert.equal(out[1].notifications.total, 1);
  assert.equal(out[2].totalTasks, 2);   /* 12-22 교대일: t7 + 00:00 이월 카드 */
  assert.equal(out[0].totalTasks, 0);
  assert.equal(logged.length, 3);
});

test('16. JISU/admin-kpi-kakao.html — 자체 CSS·Canvas, 인라인 문법, 실데이터 연결부·Dry-Run 표시', () => {
  const html = read('JISU/admin-kpi-kakao.html');
  /* 외부 CDN 미의존 (격리 QA·오프라인에서도 동작) — Firebase SDK 만 선택적으로 로드 */
  assert.ok(!/cdn\.tailwindcss\.com|chart\.js|cdn\.jsdelivr/.test(html), '외부 CDN 의존 제거 필요');
  assert.ok(html.includes('firebase-app-compat.js') && html.includes('firebase-database-compat.js') && html.includes('firebase-auth-compat.js'));
  /* 필수 UI·연결부 마커 */
  ['kpi-cards-grid', 'trendChart', 'shiftChart', 'heatmap-container', 'ranking-tbody', 'recipient-groups', 'templates-grid',
    'notify-logs-tbody', 'audit-logs-tbody', 'kpi-mode-badge', 'dryrun-badge', 'btn-run-dryrun', 'modal-payload', 'modal-adjust',
    'JISU_SLA_DELAY', 'JISU_SHIFT_HANDOVER', 'JISU_TEMP_PASS', 'JISU_SYS_ALERT', 'JISU_KPI_SUMMARY',
    'jisu/state/jisu-commands-v1', 'jisu/kpi_daily', 'jisu/kakao_config', 'jisu/notify_logs', 'jisu/audit_logs',
    'window.KPI_ADMIN_API', 'KAKAO_DRY_RUN', 'data-kpi-mode'].forEach((mark) => {
    assert.ok(html.includes(mark), '누락 마커: ' + mark);
  });
  assert.ok(!/eval\(|new Function\(/.test(html));
  assert.ok(html.includes('admin-kpi-kakao.html') === false, '자기 파일명 하드코딩 없음'); /* index 링크는 login-gate 가 가짐 */

  /* 인라인 스크립트 문법 + 스타일 중괄호 균형 */
  let scripts = 0;
  const re = /<script(?![^>]*\bsrc=)[^>]*>([\s\S]*?)<\/script>/gi;
  let m;
  while ((m = re.exec(html))) { scripts += 1; new vm.Script(m[1], { filename: 'admin-kpi-kakao.html#script' + scripts }); }
  assert.ok(scripts >= 1);
  const css = [...html.matchAll(/<style[^>]*>([\s\S]*?)<\/style>/gi)].map((x) => x[1]).join('\n');
  assert.equal((css.match(/{/g) || []).length, (css.match(/}/g) || []).length, 'CSS 중괄호 불균형');
  assert.ok(css.includes('--kpi-bg') && css.includes('@media print'));
});

test('17. JISU/index.html 인라인 문법·스타일 균형 + 관리자 창 KPI 링크(login-gate.js)', () => {
  const html = read('JISU/index.html');
  const gate = read('JISU/login-gate.js');

  /* 인라인 <script> 문법 (node --check 동등) */
  let scripts = 0;
  const re = /<script(?![^>]*\bsrc=)[^>]*>([\s\S]*?)<\/script>/gi;
  let m;
  while ((m = re.exec(html))) { scripts += 1; new vm.Script(m[1], { filename: 'index.html#script' + scripts }); }
  assert.ok(scripts > 50, 'index.html 인라인 스크립트 수: ' + scripts);
  /* <style> 블록 중괄호 균형 */
  let styleBlocks = 0;
  const sre = /<style[^>]*>([\s\S]*?)<\/style>/gi;
  while ((m = sre.exec(html))) {
    styleBlocks += 1;
    const open = (m[1].match(/{/g) || []).length;
    const close = (m[1].match(/}/g) || []).length;
    assert.ok(open === close, 'style #' + styleBlocks + ' 중괄호 불균형 ' + open + '/' + close);
  }
  assert.ok(styleBlocks >= 1);

  /* index.html 은 login-gate.js 를 불러오고, 관리자 창 패널은 login-gate.js 가 렌더한다 */
  assert.ok(html.includes('login-gate.js'));
  assert.ok(gate.includes('href="./admin-kpi-kakao.html"'));
  assert.ok(gate.includes('target="_blank"') && gate.includes('rel="noopener"'));
  assert.ok(gate.includes('class="jg-kpi-link"') && gate.includes('id="jgKpiLink"'));
  /* 기존 [data-jg-tab] 탭 2개 구조는 건드리지 않는다 */
  const tabs = gate.match(/data-jg-tab="(users|qr)"/g) || [];
  assert.ok(tabs.includes('data-jg-tab="users"') && tabs.includes('data-jg-tab="qr"'));
  assert.ok(!/data-jg-tab="kpi"/.test(gate), 'KPI 링크는 탭이 아니라 별도 링크여야 한다');
  assert.ok(gate.includes('.jg-kpi-link{') && gate.includes('.jg-kpi-row{'));
  new vm.Script(gate, { filename: 'login-gate.js' });
});

test('18. vercel.json — Hobby 무료 하루 1회 KST 07:50 Cron + ignoreCommand 유지', () => {
  const v = JSON.parse(read('vercel.json'));
  assert.ok(typeof v.ignoreCommand === 'string' && v.ignoreCommand.includes('api/ lib/ package.json package-lock.json vercel.json'));
  assert.ok(Array.isArray(v.crons));
  assert.equal(v.crons.length, 1, 'Vercel Hobby 는 하루 1회 Cron 만 허용');
  assert.equal(v.crons[0].path, '/api/kpi-rollup');
  assert.equal(v.crons[0].schedule, '50 22 * * *');   /* UTC 22:50 = KST 07:50 */
  assert.ok(!v.crons.some((c) => c.schedule === '5 23 * * *' || c.schedule === '5 9 * * *'), '안내서 2회 Cron(Hobby 배포 거절) 금지');
});

test('19. database.rules.json — 기존 규칙 보존 + 신규 노드 병합(admin 패턴)', () => {
  const rules = JSON.parse(read('database.rules.json'));
  const j = rules.rules.jisu;
  /* 기존 노드 보존 */
  ['config', 'state', 'auth_users', 'auth_admin', 'auth_desktop', 'v2', 'photos', 'shift_config', 'shift_overrides',
    'temp_zone_passes', 'temp_zone_active', 'temp_zone_audit', 'temp_zone_requests', 'zones', 'notices', 'zonesRev',
    'push_subs', 'fx_events', 'self_improve'].forEach((k) => {
    assert.ok(j[k] && typeof j[k] === 'object', '기존 규칙 누락: ' + k);
  });
  assert.equal(j.state['.read'], "auth != null && (auth.token.role === 'admin' || auth.token.approved === true)");
  assert.ok(j.v2.$part['.read'].includes("auth.token.approved === true"));

  /* 신규 노드 */
  assert.ok(j.notify_logs && j.notify_logs['.read'].includes("auth.token.role === 'admin'"));
  assert.ok(j.notify_logs['.read'].includes("auth.token.role === 'dev'"));
  assert.deepEqual(j.notify_logs['.indexOn'], ['ts', 'status', 'zone', 'templateKey']);
  assert.equal(j.notify_logs['.write'], false);
  assert.equal(j.notify_cooldowns['.write'], false);
  assert.equal(j.notify_idem['.read'], false);
  assert.equal(j.notify_idem['.write'], false);
  assert.ok(j.kakao_config['.write'].includes("auth.token.role === 'admin'"));
  assert.equal(j.kpi_daily['.write'], false);
  assert.deepEqual(j.kpi_daily['.indexOn'], ['date']);
  assert.ok(j.audit_logs['.write'].includes('!data.exists()'));
  /* 안내서의 존재하지 않는 jisu/users/$uid/role 표현을 쓰지 않는다 */
  const s = JSON.stringify(j);
  assert.ok(!s.includes('jisu/users'), '실제 JISU 에 없는 users 노드 규칙 금지');
  assert.ok(!s.includes('shift_lead'));
});

test('20. .env.example — 시크릿 값 없음·Dry-Run 기본·필수 변수 목록', () => {
  const env = read('.env.example');
  ['KAKAO_PROVIDER', 'KAKAO_DRY_RUN=true', 'KAKAO_TIMEOUT_MS', 'KAKAO_MAX_RETRIES', 'JISU_NOTIFY_SECRET=', 'CRON_SECRET=',
    'FIREBASE_DATABASE_URL', 'FIREBASE_SERVICE_ACCOUNT_JSON=', 'SOLAPI_API_KEY=', 'NHN_APP_KEY=', 'ALIGO_API_KEY='].forEach((k) => {
    assert.ok(env.includes(k), '누락: ' + k);
  });
  assert.ok(!/-----BEGIN|AIza[0-9A-Za-z_-]{20,}|eyJ[A-Za-z0-9_-]{20,}/.test(env), '실제 시크릿/키 값이 들어가면 안됨');
  assert.ok(/KAKAO_DRY_RUN 이 true 이거나 아예 없으면 항상 Dry-Run/.test(env));
});
