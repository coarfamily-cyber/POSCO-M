#!/usr/bin/env node
'use strict';

/**
 * POSCO-M / JISU — Historical KPI Daily Backfill Script (2026-12-21)
 * Usage:
 *   node scripts/backfill-kpi-daily.js --from 2026-11-01 --to 2026-12-21 [--dry-run]
 *   node scripts/backfill-kpi-daily.js --date 2026-12-21 [--dry-run]
 *
 * - 실제 `jisu/state/jisu-commands-v1` (없으면 zones 복사본 → v2 묶음)을 읽어 날짜(교대일 KST 08:00 기준)별로 집계한다.
 * - --dry-run 을 붙이면 아무것도 쓰지 않고 결과만 출력한다.
 * - 🔒 --dry-run 없이 실행하면 운영 Firebase RTDB `jisu/kpi_daily/{YYYY-MM-DD}` 에 쓴다.
 *   테스트에서는 반드시 --dry-run 또는 fetch mock 만 사용한다.
 */

const {
  aggregateDailyKpi,
  selectJisuCommandsForDate,
} = require('../lib/jisu-notify-core');
const rollup = require('../api/kpi-rollup');

const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;

/** YYYY-MM-DD 형식이며 실제 달력에 있는 날짜인지 확인한다. (경로 주입·스크립트 인자 오파싱 차단) */
function isValidYmd(s) {
  if (typeof s !== 'string' || !DATE_RE.test(s)) return false;
  const d = new Date(`${s}T00:00:00Z`);
  return isFinite(d.getTime()) && d.toISOString().slice(0, 10) === s;
}

function parseArgs(argv) {
  const args = { dryRun: argv.includes('--dry-run') };
  const flags = { '--from': 'from', '--to': 'to', '--date': 'date' };
  for (let i = 0; i < argv.length; i += 1) {
    const a = argv[i];
    if (!flags[a]) continue;
    const val = argv[i + 1];
    if (val == null || String(val).startsWith('--')) {
      args.error = `${a} requires YYYY-MM-DD`;
      continue;
    }
    args[flags[a]] = val;
    i += 1;
  }
  return args;
}

function enumerateDates(fromStr, toStr) {
  const dates = [];
  if (!isValidYmd(fromStr) || !isValidYmd(toStr)) return dates;
  const cur = new Date(`${fromStr}T00:00:00Z`);
  const end = new Date(`${toStr}T00:00:00Z`);
  if (!isFinite(cur.getTime()) || !isFinite(end.getTime())) return dates;
  while (cur <= end) {
    dates.push(cur.toISOString().slice(0, 10));
    cur.setUTCDate(cur.getUTCDate() + 1);
  }
  return dates;
}

/**
 * 주어진 날짜 목록을 집계한다. read(path, method, body) 는 기본적으로 api/kpi-rollup.rtdbRequest 를 쓴다(테스트에서 mock 주입 가능).
 */
async function runBackfill({ dates, dryRun = false, log = console.log, read = rollup.rtdbRequest }) {
  const list = Array.isArray(dates) ? dates : [];
  if (!list.length) throw new Error('no_dates: 날짜가 비어 있습니다.');
  for (const d of list) {
    if (!isValidYmd(d)) throw new Error(`invalid_date: ${d} (YYYY-MM-DD 형식이 아닙니다)`);
  }
  const { records, source } = await rollup.collectCommands(read);
  /* 읽기 오류·빈 데이터(source none)로 기존 KPI를 0건으로 덮어쓰지 않는다. */
  if (source === 'none' || !Array.isArray(records) || records.length === 0) {
    throw new Error(`empty_command_data: source=${source} — refusing to overwrite jisu/kpi_daily`);
  }

  let passesVal = null;
  try { passesVal = await read('jisu/temp_zone_passes', 'GET'); } catch (_) { /* 선택 */ }

  const results = [];
  for (const dateStr of list) {
    const tasks = selectJisuCommandsForDate(records, dateStr);
    const summary = aggregateDailyKpi(tasks, dateStr, {
      tempZonePassCount: rollup.countTempPasses(passesVal, dateStr),
      source,
    });
    summary.generatedAt = Date.now();
    summary.generatedBy = 'scripts/backfill-kpi-daily';
    if (!dryRun) {
      await read(`jisu/kpi_daily/${dateStr}`, 'PUT', summary);
    }
    results.push(summary);
    log(`  [${dateStr}] tasks=${summary.totalTasks}, completed=${summary.completedTasks}, sla=${summary.slaComplianceRate}%, avgCycle=${summary.avgCycleMin}m, tempPass=${summary.tempZonePassCount}`);
  }
  return results;
}

async function main(argv = process.argv.slice(2)) {
  const args = parseArgs(argv);
  if (args.error) {
    console.error(`[backfill] Invalid arguments: ${args.error}`);
    console.error('Usage: node scripts/backfill-kpi-daily.js --from YYYY-MM-DD --to YYYY-MM-DD [--dry-run]  (or --date YYYY-MM-DD)');
    process.exitCode = 1;
    return;
  }
  for (const [name, val] of [['--from', args.from], ['--to', args.to], ['--date', args.date]]) {
    if (val != null && !isValidYmd(val)) {
      console.error(`[backfill] Invalid ${name}: ${val} — YYYY-MM-DD 형식의 실제 날짜여야 합니다.`);
      process.exitCode = 1;
      return;
    }
  }
  let dates;
  if (args.date) dates = [args.date];
  else if (args.from && args.to) dates = enumerateDates(args.from, args.to);
  else {
    console.error('Usage: node scripts/backfill-kpi-daily.js --from YYYY-MM-DD --to YYYY-MM-DD [--dry-run]  (or --date YYYY-MM-DD)');
    process.exitCode = 1;
    return;
  }
  if (!dates.length) {
    console.error('[backfill] Empty date range.');
    process.exitCode = 1;
    return;
  }
  console.log(`[backfill] Range: ${dates[0]} ~ ${dates[dates.length - 1]} (${dates.length} days), dryRun=${!!args.dryRun}`);

  if (!String(process.env.FIREBASE_SERVICE_ACCOUNT_JSON || '').trim() ||
      (!String(process.env.FIREBASE_DATABASE_URL || '').trim() && !String(process.env.FIREBASE_DB_URL || '').trim())) {
    if (args.dryRun) {
      console.log('[backfill] Firebase credentials missing; dry-run check only.');
      return;
    }
    console.error('[backfill] Firebase credentials missing (FIREBASE_DATABASE_URL · FIREBASE_SERVICE_ACCOUNT_JSON). Use --dry-run for a check-only run.');
    process.exitCode = 1;
    return;
  }

  const results = await runBackfill({ dates, dryRun: !!args.dryRun });
  console.log(`[backfill] Done. Rollup nodes ${args.dryRun ? 'simulated' : 'written'}: ${results.length}`);
}

if (require.main === module) {
  main().catch((err) => {
    console.error('[backfill] Fatal:', err);
    process.exit(1);
  });
}

module.exports = { parseArgs, enumerateDates, runBackfill, main, isValidYmd, DATE_RE };
