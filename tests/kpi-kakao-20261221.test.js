// 실행: NODE_PATH=node_modules node tests/kpi-kakao-20261221.test.js
// 2026-12-22 POSCO-M 무료 KPI 전환 · 비서실장 하루 1개 관리자 점검 · `이월 N회` 배지 가독성 검증
//   · 유료(카카오 알림톡·Solapi·NHN·Aligo·SMS 폴백) 요소가 저장소에서 전부 제거되었는지
//   · lib/jisu-notify-core.js — 순수 무료 KPI·4조 2교대(주주휴휴야야) 집계만 유지
//   · api/kpi-rollup.js — 시크릿 인증·dryRun(무쓰기)·mock RTDB PUT/POST(notify_logs 읽기 없음)
//   · scripts/backfill-kpi-daily.js — 날짜 열거·dry-run(무쓰기) 백필
//   · JISU/admin-kpi-kakao.html — 무료 관리자 KPI 대시보드(카카오/알림톡/Dry-Run 잔재 0)
//   · JISU/login-gate.js — 관리자 링크 라벨 `📊 관리자 KPI 대시보드 ↗`
//   · JISU/index.html — `이월 N회` 배지 흰 글자 대비 수정 · window.jisuDailyCheckPlan(하루 1건 선정)
//   · vercel.json(하루 1회 50 22 * * *) · database.rules.json · .env.example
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

test('1. 유료 알림(카카오 알림톡) 요소 전면 제거 — API·핵심 유틸·환경변수', () => {
  assert.equal(fs.existsSync(path.join(ROOT, 'api/kakao-notify.js')), false, 'api/kakao-notify.js 가 아직 존재');
  /* 알림톡 템플릿·유료 발송 유틸은 core 에서 제거됐다 */
  ['ALIMTALK_TEMPLATES', 'renderTemplate', 'maskPhone', 'scrubSensitive', 'buildIdempotencyKey', 'buildCooldownKey',
    'checkCooldown', 'isQuietHours', 'parseHHMM', 'calcBackoffDelayMs', 'isAuthorizedRole', 'ROLE_LEVELS'].forEach((k) => {
    assert.equal(core[k], undefined, '제거돼야 할 유료 유틸이 남음: ' + k);
  });
  const coreSrc = read('lib/jisu-notify-core.js');
  assert.ok(!/ALIMTALK|alimtalk|알림톡|solapi|Solapi|aligo|Aligo|nhncloud|NHN/i.test(coreSrc), 'core 에 유료 알림 잔재');
  assert.ok(coreSrc.includes('aggregateDailyKpi') && coreSrc.includes('getKstShiftBucket') && coreSrc.includes('normalizeJisuCommand'));

  /* 알림톡 API·로그 노드 참조가 남아 있지 않다 */
  const rollupSrc = read('api/kpi-rollup.js');
  const backfillSrc = read('scripts/backfill-kpi-daily.js');
  assert.ok(!/notify_logs|kakao/i.test(rollupSrc), 'kpi-rollup 에 notify_logs/kakao 잔재');
  assert.ok(!/notify_logs|kakao/i.test(backfillSrc), 'backfill 에 notify_logs/kakao 잔재');
  assert.ok(!/notify_logs/.test(rollupSrc) && rollup.filterNotifyLogs === undefined);
});

test('2. RBAC 보조 · 시크릿 상수시간 비교 · 수치 델타', () => {
  assert.equal(core.safeCompareSecret('secret-123', 'secret-123'), true);
  assert.equal(core.safeCompareSecret('secret-123', 'secret-124'), false);
  assert.equal(core.safeCompareSecret('', ''), false);
  assert.equal(core.calcDeltaPct(110, 100), 10);
  assert.equal(core.calcDeltaPct(0, 0), 0);
  assert.equal(core.calcDeltaPct(5, 0), null);
});

test('3. POSCO-M 실제 4조 2교대(주주휴휴야야) — KST 08:00/18:00 경계와 교대일', () => {
  const atKst = (y, m, d, hh, mm) => Date.UTC(y, m - 1, d, hh, mm) - 9 * 3600000;
  assert.deepEqual(core.crewShiftState('1조', '2026-12-21'), { crew: '1조', code: '주', label: '주1', idx: 0 });
  assert.deepEqual(core.crewShiftState('2조', '2026-12-21'), { crew: '2조', code: '휴', label: '휴1', idx: 2 });
  assert.equal(core.crewShiftState('3조', '2026-12-21').label, '야1');
  assert.equal(core.crewShiftState('5조', '2026-12-21'), null);

  const bDay = core.getKstShiftBucket(atKst(2026, 12, 21, 10, 0));
  assert.equal(bDay.opDate, '2026-12-21');
  assert.equal(bDay.shiftType, 'DAY');
  assert.equal(bDay.shiftLabel, '주간');
  assert.equal(bDay.closingTimeKst, '18:00');
  assert.deepEqual(bDay.workingCrews, ['1조']);
  assert.equal(bDay.shiftKey, '2026-12-21_DAY');

  const bDay2 = core.getKstShiftBucket(atKst(2026, 12, 22, 10, 0));
  assert.equal(bDay2.opDate, '2026-12-22');
  assert.deepEqual(bDay2.workingCrews, ['1조', '4조']);

  const bNight = core.getKstShiftBucket(atKst(2026, 12, 21, 19, 0));
  assert.equal(bNight.shiftType, 'NIGHT');
  assert.equal(bNight.opDate, '2026-12-21');
  assert.equal(bNight.closingTimeKst, '08:00');
  assert.deepEqual(bNight.workingCrews, ['3조', '4조']);

  const bAfterMid = core.getKstShiftBucket(atKst(2026, 12, 22, 2, 0));
  assert.equal(bAfterMid.opDate, '2026-12-21');
  assert.equal(bAfterMid.shiftType, 'NIGHT');
  assert.deepEqual(bAfterMid.workingCrews, ['3조', '4조']);

  const bCron = core.getKstShiftBucket(atKst(2026, 12, 21, 7, 50));
  assert.equal(bCron.opDate, '2026-12-20');
  assert.equal(bCron.shiftType, 'NIGHT');
  assert.equal(bCron.closingTimeKst, '08:00');
  assert.equal(core.toKstDateString(atKst(2026, 12, 21, 7, 50)), '2026-12-21');
});

test('4. JISU 로컬 시각("MM. DD. HH:MM") 파싱 · 연도 넘김 보정', () => {
  assert.equal(core.parseKstLocalTime('12. 21. 09:00', '2026-12-21'), Date.UTC(2026, 11, 21, 0, 0));
  assert.equal(core.parseKstLocalTime('12. 21. 09:00:30', '2026-12-21'), Date.UTC(2026, 11, 21, 0, 0, 30));
  assert.equal(core.parseKstLocalTime('2026. 12. 21. 09:00', null), Date.UTC(2026, 11, 21, 0, 0));
  assert.equal(core.parseKstLocalTime('0', '2026-12-21'), null);
  assert.equal(core.parseKstLocalTime('garbage', null), null);
  assert.equal(core.parseKstLocalTime('12. 31. 23:30', '2027-01-01'), Date.UTC(2026, 11, 31, 14, 30));
  assert.equal(core.toKstDateString(Date.UTC(2026, 11, 21, 0, 0)), '2026-12-21');
  assert.equal(core.addDaysYmd('2026-03-01', -1), '2026-02-28');
});

test('5. 실제 jisu-commands-v1 레코드 정규화 — 공지·데모 제외, 08:00/00:00·이월 경계', () => {
  const tasks = core.selectJisuCommandsForDate(COMMANDS, '2026-12-21');
  assert.deepEqual(tasks.map((t) => t.id), ['t1', 't2', 't3', 't4', 't5', 't6']);
  const byId = Object.fromEntries(tasks.map((t) => [t.id, t]));
  assert.equal(byId.t1.zone, 'outbound');
  assert.equal(byId.t1.target, 'outbound:L1');
  assert.equal(byId.t1.cycleTimeMin, 25);
  assert.equal(byId.t1.slaDelayed, false);
  assert.equal(byId.t2.cycleTimeMin, 45);
  assert.equal(byId.t2.slaDelayed, true);
  assert.equal(byId.t3.short, true);
  assert.equal(byId.t3.slaDelayed, true);
  assert.equal(byId.t4.carried, true);
  assert.equal(byId.t4.slaDelayed, true);
  assert.equal(byId.t5.operationalDate, '2026-12-21');
  assert.equal(byId.t6.operationalDate, '2026-12-21');
  assert.equal(byId.t6.cycleTimeMin, 20);

  const next = core.selectJisuCommandsForDate(COMMANDS, '2026-12-22');
  assert.deepEqual(next.map((t) => t.id), ['t7', 'c_t4_1222']);
  assert.equal(next.find((t) => t.id === 'c_t4_1222').operationalDate, '2026-12-22');
});

test('6. 일별 KPI 롤업 집계 — 무료 KPI 지표만(알림 지표 없음)', () => {
  const tasks = core.selectJisuCommandsForDate(COMMANDS, '2026-12-21');
  const s = core.aggregateDailyKpi(tasks, '2026-12-21', { tempZonePassCount: 2, source: 'test' });
  assert.equal(s.date, '2026-12-21');
  assert.equal(s.totalTasks, 6);
  assert.equal(s.completedTasks, 5);
  assert.equal(s.slaDelayed, 4);
  assert.equal(s.slaCompliant, 2);
  assert.equal(s.slaComplianceRate, 33.3);
  assert.equal(s.slaDelayRate, 66.7);
  assert.equal(s.avgCycleMin, 28);
  assert.equal(s.tempZonePassCount, 2);
  assert.equal(s.tempZonePassRate, 33.3);
  assert.equal(s.source, 'test');
  assert.equal(s.notifications, undefined, '유료 알림 지표는 제거돼야 한다');

  assert.equal(s.byZone.outbound.total, 2);
  assert.equal(s.byZone.outbound.delayed, 1);
  assert.equal(s.byZone.packaging.delayed, 1);
  assert.equal(s.bottleneckRanking[0].zone, 'inbound');
  assert.equal(s.bottleneckRanking[0].bottleneckScore, 96);
  assert.equal(s.byShift['1조'].total, 3);
  assert.equal(s.byShift['1조'].completed, 2);
  assert.equal(s.byShift['3조'].total, 2);

  const generic = core.aggregateDailyKpi([
    { status: 'completed', cycleTimeMin: 12, zone: 'A구역', shift: 'A조(주)', slaLimitMin: 30 },
    { status: 'completed', cycleTimeMin: 44, zone: 'A구역', shift: 'A조(주)', slaLimitMin: 30 },
    { status: 'pending', zone: 'B구역', shift: 'C조(야)', tempZonePass: true },
  ], '2026-12-21', {});
  assert.equal(generic.totalTasks, 3);
  assert.equal(generic.completedTasks, 2);
  assert.equal(generic.slaDelayed, 1);
  assert.equal(generic.tempZonePassCount, 1);
  assert.equal(generic.avgCycleMin, 28);
});

test('7. 상태 파싱 — {v: JSON문자열} · 배열 · zones 복사본 병합', () => {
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
});

test('8. api/kpi-rollup — 시크릿 인증·dryRun 무쓰기·mock RTDB PUT/POST(무료 KPI만)', async () => {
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

      const bad1 = makeRes();
      await rollup({ method: 'GET', headers: {}, query: {} }, bad1);
      assert.equal(bad1.statusCode, 401);
      const bad2 = makeRes();
      await rollup({ method: 'GET', headers: { 'x-jisu-secret': 'wrong' }, query: {} }, bad2);
      assert.equal(bad2.statusCode, 401);
      const badMethod = makeRes();
      await rollup({ method: 'DELETE', headers: { 'x-jisu-secret': secret }, query: {} }, badMethod);
      assert.equal(badMethod.statusCode, 405);

      /* dryRun=1 — 집계만, 쓰기 0, notify_logs 읽기 0 */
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
      assert.equal(dry.body.summary.tempZonePassCount, 1);
      assert.equal(dry.body.summary.notifications, undefined);
      assert.equal(dry.body.summary.generatedBy, 'api/kpi-rollup');
      assert.equal(calls.some((c) => c.u.startsWith(dbBase) && (c.method === 'PUT' || c.method === 'POST' || c.method === 'PATCH' || c.method === 'DELETE')), false, 'dryRun 인데 RTDB 쓰기 호출');
      assert.equal(calls.some((c) => /notify_logs|kakao|solapi|aligo|toast\.com|solapi|nhncloud/i.test(c.u)), false, '유료 알림 경로 호출');
      assert.ok(calls.every((c) => !c.u.includes('/api/push') && !c.u.includes('ntfy')));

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

test('9. scripts/backfill-kpi-daily.js — 날짜 열거·dry-run 백필(무쓰기, notify_logs 없음)', async () => {
  assert.deepEqual(backfill.parseArgs(['--from', '2026-12-20', '--to', '2026-12-22', '--dry-run']), { dryRun: true, from: '2026-12-20', to: '2026-12-22' });
  assert.deepEqual(backfill.enumerateDates('2026-12-20', '2026-12-22'), ['2026-12-20', '2026-12-21', '2026-12-22']);
  assert.deepEqual(backfill.enumerateDates('2026-12-22', '2026-12-21'), []);

  const puts = []; const reads = [];
  const readMock = async (p, method, body) => {
    reads.push(p);
    if (p === 'jisu/state/jisu-commands-v1') return { v: JSON.stringify(COMMANDS), t: 1 };
    if (p === 'jisu/temp_zone_passes') return {};
    if (method === 'PUT') { puts.push({ p, body }); return body; }
    return null;
  };
  const logged = [];
  const out = await backfill.runBackfill({ dates: ['2026-12-20', '2026-12-21', '2026-12-22'], dryRun: true, read: readMock, log: (s) => logged.push(s) });
  assert.equal(out.length, 3);
  assert.equal(puts.length, 0, 'dryRun 인데 PUT 호출');
  assert.ok(!reads.some((p) => /notify_logs|kakao/.test(p)), 'notify_logs 읽기 잔재');
  assert.equal(out[1].date, '2026-12-21');
  assert.equal(out[1].totalTasks, 6);
  assert.equal(out[1].slaComplianceRate, 33.3);
  assert.equal(out[1].notifications, undefined);
  assert.equal(out[2].totalTasks, 2);
  assert.equal(out[0].totalTasks, 0);
  assert.equal(logged.length, 3);
});

test('10. JISU/admin-kpi-kakao.html — 카카오/알림톡/Dry-Run 0 · 무료 관리자 KPI 대시보드', () => {
  const html = read('JISU/admin-kpi-kakao.html');
  assert.ok(html.includes('<title>POSCO-M JISU 관리자 KPI 대시보드</title>'));

  /* 유료 알림·Dry-Run 잔재가 전혀 없다 */
  const bad = html.match(/kakao|알림톡|notify_logs|notify_cooldowns|notify_idem|kakao_config|dry.?run|solapi|aligo|nhncloud|sms\s*폴백|TEMPLATES|recipient-groups|templates-grid|modal-payload/gi) || [];
  assert.deepEqual(bad, [], '카카오 알림톡/Dry-Run 잔재: ' + bad.slice(0, 12).join(', '));
  assert.ok(!/cdn\.tailwindcss\.com|chart\.js|cdn\.jsdelivr/.test(html), '외부 CDN 의존 제거 필요');
  assert.ok(html.includes('firebase-app-compat.js') && html.includes('firebase-database-compat.js') && html.includes('firebase-auth-compat.js'));

  /* 필수 UI·연결부 마커 (무료 KPI 대시보드) */
  ['kpi-cards-grid', 'trendChart', 'shiftChart', 'heatmap-container', 'ranking-tbody', 'audit-logs-tbody',
    'kpi-mode-badge', 'kpi-live-badge', 'modal-adjust', 'btn-export-csv', 'btn-print-pdf', 'btn-adjust-kpi',
    'jisu/state/jisu-commands-v1', 'jisu/kpi_daily', 'jisu/audit_logs', 'window.KPI_ADMIN_API', 'data-kpi-mode'].forEach((mark) => {
    assert.ok(html.includes(mark), '누락 마커: ' + mark);
  });
  /* 탭은 KPI 대시보드 + 감사 로그 2개만 */
  const tabs = html.match(/data-tab="[a-z]+"/g) || [];
  assert.deepEqual(tabs, ['data-tab="kpi"', 'data-tab="logs"']);
  assert.ok(!/eval\(|new Function\(/.test(html));
  assert.ok(html.includes('admin-kpi-kakao.html') === false, '자기 파일명 하드코딩 없음');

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

test('11. JISU/login-gate.js — 관리자 KPI 링크 라벨(카카오 문구 제거)', () => {
  const gate = read('JISU/login-gate.js');
  assert.ok(gate.includes('href="./admin-kpi-kakao.html"'));
  assert.ok(gate.includes('id="jgKpiLink"'));
  assert.ok(gate.includes('📊 관리자 KPI 대시보드'));
  assert.ok(!/카카오\s*알림톡|관리자 KPI\s*·\s*카카오/.test(gate), 'login-gate 에 카카오 알림톡 문구 잔재');
  assert.ok(gate.includes('target="_blank"') && gate.includes('rel="noopener"'));
  assert.ok(gate.includes('class="jg-kpi-link"') && gate.includes('.jg-kpi-link{') && gate.includes('.jg-kpi-row{'));
  const tabs = gate.match(/data-jg-tab="(users|qr)"/g) || [];
  assert.ok(tabs.includes('data-jg-tab="users"') && tabs.includes('data-jg-tab="qr"'));
  assert.ok(!/data-jg-tab="kpi"/.test(gate), 'KPI 링크는 탭이 아니라 별도 링크여야 한다');
  new vm.Script(gate, { filename: 'login-gate.js' });
});

test('12. JISU/index.html — 인라인 문법·스타일 균형 · `이월 N회` 배지 가독성 수정', () => {
  const html = read('JISU/index.html');
  let scripts = 0;
  const re = /<script(?![^>]*\bsrc=)[^>]*>([\s\S]*?)<\/script>/gi;
  let m;
  while ((m = re.exec(html))) { scripts += 1; new vm.Script(m[1], { filename: 'index.html#script' + scripts }); }
  assert.ok(scripts > 50, 'index.html 인라인 스크립트 수: ' + scripts);
  let styleBlocks = 0;
  const sre = /<style[^>]*>([\s\S]*?)<\/style>/gi;
  while ((m = sre.exec(html))) {
    styleBlocks += 1;
    const open = (m[1].match(/{/g) || []).length;
    const close = (m[1].match(/}/g) || []).length;
    assert.ok(open === close, 'style #' + styleBlocks + ' 중괄호 불균형 ' + open + '/' + close);
  }
  assert.ok(styleBlocks >= 1);
  assert.ok(html.includes('login-gate.js'));

  /* `이월 N회` 배지: 구역 카드의 어두운 빨강 글자(#e11d48)가 `.meta span`(0,3,1) 규칙과 반투명 배경에
     덮여 안 보이던 것 → `.meta span.carry-tag`(0,4,1)·`.hot`(0,5,1) 흰 글자 + 진한 분홍/빨강 바탕으로 교체했는지 */
  const block = html.match(/\.expand-card \.cmd-item \.meta span\.carry-tag\s*\{[^}]*\}/);
  assert.ok(block, '.expand-card .cmd-item .meta span.carry-tag 규칙 없음');
  assert.ok(/color:\s*#fff\s*!important/.test(block[0]), 'carry-tag 글자색이 흰색(!important)이어야 한다');
  assert.ok(!/#e11d48/.test(block[0]), '어두운 빨강 글자색(#e11d48)이 남아 있음');
  assert.ok(/background:\s*#db2777\s*!important/.test(block[0]), 'carry-tag 배경이 진한 분홍(#db2777)이어야 한다');
  const hotBlock = html.match(/\.expand-card \.cmd-item \.meta span\.carry-tag\.hot\s*\{[^}]*\}/);
  assert.ok(hotBlock, '.expand-card .cmd-item .meta span.carry-tag.hot 규칙 없음');
  assert.ok(/background:\s*#b91c1c\s*!important/.test(hotBlock[0]) && /color:\s*#fff\s*!important/.test(hotBlock[0]));
  assert.ok(html.includes("s+='<span class=\"carry-tag'+(n>=3?' hot':'')+'\">이월'+(n>1?' '+n+'회':'')+'</span>'"), '이월 N회 배지 마크업 유지');
});

test('13. index.html — 비서실장 하루 1개 관리자 점검(jisuDailyCheckPlan) 선정 로직', () => {
  const html = read('JISU/index.html');
  ['id="chiefDailyCheck"', 'jisu-chief-daily-check-v1:', 'data-cdc-done="1"', 'data-cdc-close="1"',
    'window.jisuDailyCheckPlan = jisuDailyCheckPlan', 'window.jisuDailyCheckLine', '지수 비서실장 · 오늘의 확인 1가지'].forEach((mark) => {
    assert.ok(html.includes(mark), '누락 마커: ' + mark);
  });

  /* 2026-12-22 수뽕 님 "비서실장 말풍선에서 알려줘야지" — 카드는 사이드바(#cmdSide)에서 빠져
     비서실장 말풍선(#chiefBubble) 안 대화창(#cbMsgs) 맨 아래(bottom 고정)로 들어간다. */
  const iBubble = html.indexOf('id="chiefBubble"');
  const iChips = html.indexOf('<div class="cb-chips">');
  const iMsgs = html.indexOf('<div class="cb-msgs" id="cbMsgs"');
  const iDaily = html.indexOf('id="chiefDailyCheck"');
  assert.ok(iBubble > 0 && iChips > iBubble && iMsgs > iChips && iDaily > iMsgs, '#chiefDailyCheck 가 #chiefBubble 안 대화창(#cbMsgs) 안에 없다');
  const iSide = html.indexOf('id="cmdSide"');
  const iAsideEnd = html.indexOf('</aside>', iSide);
  assert.ok(iSide > 0 && iAsideEnd > iSide, '사이드바 경계를 찾지 못했다');
  assert.ok(!html.slice(iSide, iAsideEnd).includes('id="chiefDailyCheck"'), '사이드바에 #chiefDailyCheck 가 남아 있다');

  /* 실제 파일에서 순수 선정 함수 본문을 떼어내 vm 으로 실행 */
  const start = html.indexOf('function jisuDailyCheckPlan(input){');
  assert.ok(start > 0, 'jisuDailyCheckPlan 정의 없음');
  let i = html.indexOf('{', start), depth = 0, end = -1;
  for (; i < html.length; i += 1) {
    if (html[i] === '{') depth += 1;
    else if (html[i] === '}') { depth -= 1; if (depth === 0) { end = i + 1; break; } }
  }
  assert.ok(end > start, 'jisuDailyCheckPlan 본문 끝 못 찾음');
  const fnSrc = html.slice(start, end);
  const plan = vm.runInNewContext('(' + fnSrc + ')', { Date, Math, String, Number, Array, Object });

  const baseZones = [
    { zone: 'outbound', label: '출고', remaining: 1, items: [
      { id: 'a', text: '출고 L1 18 TON', status: '이월', carried: true, carryCount: 4 },
      { id: 'b', text: '출고 5 TON', status: '대기', carried: false, carryCount: 0 },
    ] },
    { zone: 'packaging', label: '포장', remaining: 0, items: [
      { id: 'c', text: '포장 10 LOT', status: '완료', short: true, review: 'pending' },
      { id: 'd', text: '포장 옛 이월', status: '완료', carried: true, carryCount: 5 },
    ] },
  ];
  const full = {
    work: { total: 4, done: 1, remaining: 3, zones: baseZones },
    memos: { unacked: 1, list: [{ urgent: true, ack: false }] },
    photos: { unseen: 2 },
    pendingUsers: [{ name: '홍길동' }],
    tzPending: [{ id: 'r1' }],
    shift: { shiftDate: '2026-12-22', shift: 'day', workingCrews: ['1조', '4조'] },
    unassignedWork: [{ id: 'u1' }],
  };

  /* 5개 후보(장기이월·판단대기·승인·교대/구역·KPI)가 모두 미처리 상태 → 5일간 매일 다른 항목이 돌아간다 */
  const keys = [];
  for (let d = 22; d <= 26; d += 1) {
    const p = plan(Object.assign({}, full, { day: '2026-12-' + d }));
    assert.ok(/^오늘은 .*확인해 보세요$/.test(p.title), '문구 형식 위반: ' + p.title);
    assert.ok(p.detail && p.detail.length > 0, '상세 설명 없음');
    assert.equal(p.pendingCount, 5);
    keys.push(p.key);
  }
  assert.equal(new Set(keys).size, 5, '5일간 같은 항목만 고정됨: ' + keys.join(','));
  assert.deepEqual([...keys].sort(), ['approvals', 'carry_hot', 'kpi_photo', 'review_pending', 'shift_zone']);

  /* 하루 건너 같은 날짜면 같은 항목(결정적) */
  const p1 = plan(Object.assign({}, full, { day: '2026-12-22' }));
  const p2 = plan(Object.assign({}, full, { day: '2026-12-22' }));
  assert.equal(p1.key, p2.key);

  /* 장기 이월(4회)은 미완료만 센다 — 완료된 5회 이월(d)은 제외, 제목에 1건 */
  const zonesAllDone = baseZones.map((z) => Object.assign({}, z, { remaining: 0, items: z.items.map((it) => Object.assign({}, it, { short: false, review: 'ok' })) }));
  const carryOnly = { work: { total: 4, done: 1, zones: zonesAllDone }, memos: {}, photos: {}, pendingUsers: [], tzPending: [],
    shift: { workingCrews: ['1조'], shiftDate: '2026-12-22', shift: 'day' }, unassignedWork: [] };
  for (let d = 20; d <= 24; d += 1) {
    const p = plan(Object.assign({}, carryOnly, { day: '2026-12-' + d }));
    assert.equal(p.key, 'carry_hot');
    assert.ok(p.title.includes('장기 이월 1건'), p.title);
    assert.ok(p.detail.includes('이월 4회'), p.detail);
  }

  /* 승인 대기: 가입/초대 건수와 이름을 문구에 반영 */
  const appr = { work: { total: 0, done: 0, zones: [] }, memos: {}, photos: {},
    pendingUsers: [{ name: '홍길동' }, { name: '김철수' }], tzPending: [{ id: 'r1' }],
    shift: { workingCrews: ['1조'], shiftDate: '2026-12-22', shift: 'day' }, unassignedWork: [] };
  for (let d = 1; d <= 3; d += 1) {
    const p = plan(Object.assign({}, appr, { day: '2026-12-0' + d }));
    assert.equal(p.key, 'approvals');
    assert.ok(p.title.includes('가입 승인 요청 2건') && p.title.includes('대근·지원 초대 요청 1건'), p.title);
    assert.ok(p.detail.includes('홍길동'));
  }

  /* 아무 문제도 없으면 KPI·특이사항·사진 점검으로 폴백 */
  const quiet = { work: { total: 3, done: 3, zones: [{ zone: 'inbound', label: '입고', remaining: 0, items: [{ status: '완료', text: '입고' }] }] },
    memos: { unacked: 0, list: [] }, photos: { unseen: 0 },
    shift: { workingCrews: ['1조'], shiftDate: '2026-12-22', shift: 'day' }, unassignedWork: [] };
  const qp = plan(Object.assign({}, quiet, { day: '2026-12-22' }));
  assert.equal(qp.key, 'kpi_photo');
  assert.ok(/^오늘은 .*확인해 보세요$/.test(qp.title));
  assert.ok(qp.detail.includes('완료 3/3건'));

  /* 4조 2교대 근무조가 비면 교대 편성 확인이 후보가 된다(미처리) */
  const noShift = Object.assign({}, quiet, { day: '2026-12-22', shift: { workingCrews: [], shiftDate: '2026-12-22', shift: 'night' } });
  assert.equal(plan(noShift).key, 'shift_zone');
  assert.ok(plan(noShift).title.includes('4조 2교대 편성'), plan(noShift).title);
});

test('14. vercel.json — Hobby 무료 하루 1회 KST 07:50 KPI 롤업 Cron + ignoreCommand 유지', () => {
  const v = JSON.parse(read('vercel.json'));
  assert.ok(typeof v.ignoreCommand === 'string' && v.ignoreCommand.includes('api/ lib/ package.json package-lock.json vercel.json'));
  assert.ok(Array.isArray(v.crons));
  assert.equal(v.crons.length, 1, 'Vercel Hobby 는 하루 1회 Cron 만 허용');
  assert.equal(v.crons[0].path, '/api/kpi-rollup');
  assert.equal(v.crons[0].schedule, '50 22 * * *');
  assert.ok(!v.crons.some((c) => /kakao|notify/i.test(c.path)));
});

test('15. database.rules.json — 유료 알림 노드 삭제 · kpi_daily/audit_logs 만 유지', () => {
  const rules = JSON.parse(read('database.rules.json'));
  const j = rules.rules.jisu;
  ['config', 'state', 'auth_users', 'auth_admin', 'auth_desktop', 'v2', 'photos', 'shift_config', 'shift_overrides',
    'temp_zone_passes', 'temp_zone_active', 'temp_zone_audit', 'temp_zone_requests', 'zones', 'notices', 'zonesRev',
    'push_subs', 'fx_events', 'self_improve'].forEach((k) => {
    assert.ok(j[k] && typeof j[k] === 'object', '기존 규칙 누락: ' + k);
  });
  assert.equal(j.state['.read'], "auth != null && (auth.token.role === 'admin' || auth.token.approved === true)");
  assert.ok(j.v2.$part['.read'].includes('auth.token.approved === true'));
  ['notify_logs', 'notify_cooldowns', 'notify_idem', 'kakao_config'].forEach((k) => {
    assert.equal(j[k], undefined, '유료 알림 노드가 남아 있음: ' + k);
  });
  assert.equal(j.kpi_daily['.write'], false);
  assert.deepEqual(j.kpi_daily['.indexOn'], ['date']);
  assert.ok(j.audit_logs.$logId['.write'].includes('!data.exists()'));
  assert.equal(j.audit_logs['.write'], false, 'audit_logs 루트 쓰기는 닫혀 있어야 한다(append-only)');
  const s = JSON.stringify(j);
  assert.ok(!/notify|kakao|solapi|aligo/i.test(s), '규칙에 유료 알림 잔재');
  assert.ok(!s.includes('jisu/users') && !s.includes('shift_lead'));
});

test('16. .env.example — 유료 공급자 변수 전부 삭제 · 무료 KPI 필수 변수만', () => {
  const env = read('.env.example');
  ['JISU_NOTIFY_SECRET=', 'CRON_SECRET=', 'FIREBASE_DATABASE_URL', 'FIREBASE_SERVICE_ACCOUNT_JSON='].forEach((k) => {
    assert.ok(env.includes(k), '누락: ' + k);
  });
  assert.ok(!/KAKAO_|SOLAPI_|NHN_|ALIGO_/.test(env), '유료 공급자 환경변수 잔재');
  assert.ok(!/-----BEGIN|AIza[0-9A-Za-z_-]{20,}|eyJ[A-Za-z0-9_-]{20,}/.test(env), '실제 시크릿/키 값이 들어가면 안됨');
});
