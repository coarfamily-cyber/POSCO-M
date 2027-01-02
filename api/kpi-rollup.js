'use strict';

/**
 * POSCO-M / JISU — Daily KPI Rollup Serverless Endpoint (2026-12-21)
 * Path: /api/kpi-rollup.js (Vercel Serverless Function / Cron Target)
 *
 * - Vercel 무료 Hobby Cron: `vercel.json` 에 하루 1회 KST 07:50 (UTC `50 22 * * *`) 만 등록.
 *   기본 대상일은 지금 시각의 JISU 교대일(getKstShiftBucket().opDate) — 07:50 이면 전날(야간 교대 종료 직전)을 집계한다.
 * - 실제 `jisu/state/jisu-commands-v1` ({v: JSON 문자열, t, by}) 레코드를 읽어
 *   `jisu/kpi_daily/{YYYY-MM-DD}` 에 일별 요약을 쓴다. state 가 비면 `jisu/zones` 복사본 → `jisu/v2` 묶음 순으로 폴백.
 * - 무료 KPI 집계 전용 — 유료 알림(알림톡·SMS) 발송/로그는 다루지 않는다.
 * - 인증: x-jisu-secret / x-vercel-cron-secret / Authorization Bearer 헤더 값이 JISU_NOTIFY_SECRET 또는 CRON_SECRET 과 일치(timing-safe).
 * - `?dryRun=1` 이면 집계 결과만 돌려주고 쓰지 않는다.
 */

const {
  aggregateDailyKpi,
  toKstDateString,
  getKstShiftBucket,
  safeCompareSecret,
  parseCommandsState,
  collectCommandsFromZones,
  mergeCommandLists,
  selectJisuCommandsForDate,
  parseKstLocalTime,
  JISU_V2_PARTS,
} = require('../lib/jisu-notify-core');
const { dbAccessToken, dbUrl } = require('../lib/jisu-auth');

const YMD_RE = /^\d{4}-\d{2}-\d{2}$/;

function extractSecret(req) {
  const h = (req && req.headers) || {};
  if (h['x-jisu-secret']) return String(h['x-jisu-secret']);
  if (h['x-vercel-cron-secret']) return String(h['x-vercel-cron-secret']);
  const m = String(h.authorization || '').match(/^Bearer\s+(.+)$/i);
  if (m) return m[1].trim();
  return '';
}

function isAuthorized(req) {
  const got = extractSecret(req);
  if (!got) return false;
  const candidates = [process.env.JISU_NOTIFY_SECRET, process.env.CRON_SECRET].filter(Boolean);
  if (!candidates.length) return false;
  return candidates.some((expected) => safeCompareSecret(got, expected));
}

function rtdbBase() {
  const fromEnv = String(process.env.FIREBASE_DATABASE_URL || '').trim().replace(/\/+$/, '');
  if (fromEnv) return fromEnv;
  return String(dbUrl() || '').replace(/\/+$/, '');
}

async function rtdbRequest(path, method = 'GET', body, timeoutMs = 8000) {
  const tok = await dbAccessToken();
  if (!tok) {
    const e = new Error('NO_DB_TOKEN');
    e.code = 'NO_DB_TOKEN';
    throw e;
  }
  const url = rtdbBase() + '/' + String(path || '').replace(/^\/+/, '') + '.json';
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const r = await fetch(url, {
      method,
      headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + tok },
      body: body === undefined ? undefined : JSON.stringify(body),
      signal: controller.signal,
    });
    const j = await r.json().catch(() => null);
    if (!r.ok) {
      const e = new Error('RTDB_' + r.status);
      e.status = r.status;
      throw e;
    }
    return j;
  } finally {
    clearTimeout(timer);
  }
}

/**
 * 금일작업 기록을 state → zones 복사본 → v2 묶음 순으로 읽는다.
 */
async function collectCommands(read) {
  const state = await read('jisu/state/jisu-commands-v1', 'GET').catch(() => null);
  const fromState = parseCommandsState(state);
  if (fromState.length) return { records: fromState, source: 'jisu/state/jisu-commands-v1' };

  try {
    const zones = await read('jisu/zones', 'GET');
    const notices = await read('jisu/notices', 'GET').catch(() => null);
    const fromZones = collectCommandsFromZones(zones, notices);
    if (fromZones.length) return { records: fromZones, source: 'jisu/zones' };
  } catch (_) { /* 다음 폴백 */ }

  const lists = [];
  for (const part of JISU_V2_PARTS) {
    try {
      const v = await read(`jisu/v2/${part}/jisu-commands-v1`, 'GET');
      lists.push(parseCommandsState(v));
    } catch (_) { /* 없거나 권한 없음 */ }
  }
  const merged = mergeCommandLists(...lists);
  return { records: merged, source: merged.length ? 'jisu/v2' : 'none' };
}

/**
 * jisu/temp_zone_passes/{shiftKey}/{workerKey} 중 해당 교대일(08:00 KST 기준 opDate)에 발급된 패스 수.
 * 2027-01-02 P1-10 — 자정 기준 날짜(toKstDateString) 대신 교대일(getKstShiftBucket().opDate)로 맞추고,
 * 비활성(active === false) 패스는 세지 않는다. 발급 시각이 없으면 교대키 앞 날짜(YYYY-MM-DD)로 판단한다.
 */
function countTempPasses(passesVal, dateStr) {
  let n = 0;
  if (!passesVal || typeof passesVal !== 'object') return 0;
  const want = String(dateStr || '');
  for (const shiftKey of Object.keys(passesVal)) {
    const bucket = passesVal[shiftKey];
    if (!bucket || typeof bucket !== 'object') continue;
    const keyDate = String(shiftKey).slice(0, 10);
    const keyMatch = YMD_RE.test(keyDate) && keyDate === want;
    for (const wk of Object.keys(bucket)) {
      const p = bucket[wk];
      if (!p || typeof p !== 'object') continue;
      if (p.active === false) continue;
      const ts = parseKstLocalTime(p.grantedAt != null ? p.grantedAt : (p.ts != null ? p.ts : p.at), dateStr);
      if (ts != null) {
        if (getKstShiftBucket(ts).opDate === want) n += 1;
      } else if (keyMatch) {
        n += 1;
      }
    }
  }
  return n;
}

async function handler(req, res) {
  if (req.method !== 'POST' && req.method !== 'GET') {
    res.setHeader('Allow', 'GET, POST');
    return res.status(405).json({ ok: false, error: 'METHOD_NOT_ALLOWED' });
  }
  if (!isAuthorized(req)) {
    return res.status(401).json({ ok: false, error: 'UNAUTHORIZED' });
  }

  let body = req.body;
  if (typeof body === 'string') {
    try { body = JSON.parse(body); } catch (_) { body = {}; }
  }
  body = body && typeof body === 'object' ? body : {};
  const q = req.query || {};

  const rawDate = q.date || body.date || '';
  const targetDate = YMD_RE.test(String(rawDate)) ? String(rawDate) : getKstShiftBucket(Date.now()).opDate;
  const dryRun = q.dryRun === '1' || q.dry_run === '1' || q.dryRun === 'true' || body.dryRun === true;

  if (!String(process.env.FIREBASE_SERVICE_ACCOUNT_JSON || '').trim()) {
    return res.status(200).json({
      ok: true,
      dryRun: true,
      skippedWrite: true,
      targetDate,
      message: 'Firebase Admin env vars not configured; skipping write.',
    });
  }

  try {
    const { records, source } = await collectCommands(rtdbRequest);
    /* 2026-12-23 H-01 — 읽기 실패·빈 데이터(source none)로 기존 일별 KPI(jisu/kpi_daily/{date})를
       0건으로 덮어쓰지 않는다(scripts/backfill-kpi-daily.js 와 같은 가드). */
    if (source === 'none' || !Array.isArray(records) || records.length === 0) {
      console.error('[kpi-rollup] empty command data — skipped write:', targetDate, source);
      return res.status(503).json({ ok: false, error: 'EMPTY_COMMAND_DATA', skippedWrite: true, targetDate, source });
    }
    const tasks = selectJisuCommandsForDate(records, targetDate);

    let passes = null;
    try { passes = await rtdbRequest('jisu/temp_zone_passes', 'GET'); } catch (_) { /* 선택 */ }

    const tempZonePassCount = countTempPasses(passes, targetDate);
    const summary = aggregateDailyKpi(tasks, targetDate, { tempZonePassCount, source });
    summary.generatedAt = Date.now();
    summary.generatedBy = 'api/kpi-rollup';

    if (!dryRun) {
      await rtdbRequest(`jisu/kpi_daily/${targetDate}`, 'PUT', summary);
      try {
        await rtdbRequest('jisu/audit_logs', 'POST', {
          ts: Date.now(),
          action: 'KPI_ROLLUP',
          targetDate,
          actorUid: 'system-cron',
          after: {
            totalTasks: summary.totalTasks,
            completedTasks: summary.completedTasks,
            slaComplianceRate: summary.slaComplianceRate,
            source,
          },
        });
      } catch (err) {
        console.warn('[kpi-rollup] audit log write skipped:', err.message);
      }
    }

    return res.status(200).json({ ok: true, targetDate, dryRun, source, summary });
  } catch (err) {
    console.error('[kpi-rollup] failed:', err);
    /* 2026-12-23 H-01 — 내부 오류 문자열(err.message)을 응답으로 노출하지 않는다. */
    return res.status(500).json({ ok: false, error: 'INTERNAL_ERROR' });
  }
}

module.exports = handler;
module.exports.handler = handler;
module.exports.isAuthorized = isAuthorized;
module.exports.extractSecret = extractSecret;
module.exports.collectCommands = collectCommands;
module.exports.countTempPasses = countTempPasses;
module.exports.rtdbRequest = rtdbRequest;
