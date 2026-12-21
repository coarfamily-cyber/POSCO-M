'use strict';

/**
 * POSCO-M / JISU — Notification & KPI Core Utilities (2026-12-21)
 * Pure, dependency-free module shared by Vercel serverless APIs, the backfill CLI and Node unit tests.
 *
 * - 알림톡 심사 통과용 변수형 템플릿 5종 (ALIMTALK_TEMPLATES)
 * - 개인정보 마스킹(maskPhone) · 민감필드 제거(scrubSensitive) · 멱등키 · 쿨다운 · 방해금지 · 지수 백오프
 * - POSCO-M 실제 4조 2교대(주주야야휴휴 · 6일 주기 · KST 08:00/18:00 경계) 버킷
 * - 실제 `jisu/state/jisu-commands-v1` 레코드 정규화 및 일별 KPI 롤업 집계
 *
 * 실제 JISU 레코드 필드(JISU/index.html 확인, 2026-12-21 HEAD fe77288):
 *   id · target(구역 키, 'outbound:L1' 처럼 하위 대상 포함 가능) · kind('instruction'|'notice') · text
 *   at('MM. DD. HH:MM' KST, nowStr) · day('YYYY-MM-DD' KST 달력일) · completed · completedAt('MM. DD. HH:MM')
 *   working · startedAt · short(부족 완료) · review('pending' 등) · closed(마감/숨김) · carried/carriedTo/carryCount/origDay
 *   crew('1조'~'4조') · by/doneBy · urgent · ended
 */

const crypto = require('crypto');

const KST_OFFSET_MS = 9 * 60 * 60 * 1000;

/* JISU 실제 구역 키 (lib/jisu-auth.js ZONES 와 같은 목록) */
const JISU_ZONES = ['outbound', 'inbound', 'pitch', 'packaging', 'packaging-d', 'environment',
  'production-a', 'production-b', 'production-c', 'production-d', 'production-e', 'production-f', 'production-g', 'production-h'];
const JISU_V2_PARTS = JISU_ZONES.concat(['_admin', '_notice']);
const JISU_CREWS = ['1조', '2조', '3조', '4조'];
const JISU_SLA_LIMIT_MIN = 30;

/* JISU/index.html DEFAULT_SHIFT_CONFIG 와 동일 (2026-12-21 기준) */
const JISU_SHIFT_CONFIG_DEFAULT = {
  pattern: '주주야야휴휴',
  anchorDate: '2026-12-21',
  offsets: { '1조': 0, '2조': 2, '3조': 4, '4조': 5 },
};

/**
 * 5 Approved-Ready Kakao Alimtalk Templates for POSCO-M JISU
 */
const ALIMTALK_TEMPLATES = {
  JISU_SLA_DELAY: {
    code: 'JISU_SLA_DELAY_001',
    trigger: 'sla_delay',
    title: 'SLA 지연 임계치 초과',
    severity: 'P1',
    defaultCooldownMin: 15,
    variables: ['#{zoneName}', '#{shiftName}', '#{taskId}', '#{elapsedMin}', '#{slaLimitMin}', '#{deltaMin}', '#{dashboardUrl}'],
    body: '[POSCO-M JISU] SLA 지연 경보\n\n#{zoneName} 구역의 작업이 목표 SLA를 초과했습니다.\n- 교대: #{shiftName}\n- 작업ID: #{taskId}\n- 경과시간: #{elapsedMin}분 (기준 #{slaLimitMin}분 / +#{deltaMin}분 초과)\n\n즉시 현장 확인 및 인력 재배치를 진행해 주세요.',
    buttons: [{ type: 'WL', name: '대시보드 확인', linkMo: '#{dashboardUrl}', linkPc: '#{dashboardUrl}' }],
    smsFallbackLimit: 90,
  },
  JISU_SHIFT_HANDOVER: {
    code: 'JISU_SHIFT_HND_001',
    trigger: 'shift_handover',
    title: '교대 인계 미완료 알림',
    severity: 'P1',
    defaultCooldownMin: 30,
    variables: ['#{closingTimeKst}', '#{fromShift}', '#{toShift}', '#{pendingCount}', '#{delayedCount}', '#{dashboardUrl}'],
    body: '[POSCO-M JISU] 교대 마감 인계 미완료\n\n#{closingTimeKst} 자동 마감 전 미완료 인계 건이 남아 있습니다.\n- 인계: #{fromShift} → #{toShift}\n- 미완료 작업: #{pendingCount}건 (지연 #{delayedCount}건)\n\n마감 전 인계 체크리스트를 확정해 주세요.',
    buttons: [{ type: 'WL', name: '인계 현황 보기', linkMo: '#{dashboardUrl}', linkPc: '#{dashboardUrl}' }],
    smsFallbackLimit: 90,
  },
  JISU_TEMP_PASS: {
    code: 'JISU_TMP_PASS_001',
    trigger: 'temp_zone_pass',
    title: '임시지원권(Temp Zone Pass) 발급·만료',
    severity: 'P2',
    defaultCooldownMin: 10,
    variables: ['#{eventLabel}', '#{passId}', '#{zoneName}', '#{workerName}', '#{validUntilKst}', '#{approverName}', '#{dashboardUrl}'],
    body: '[POSCO-M JISU] 임시지원권 #{eventLabel}\n\n임시지원권 상태가 변경되었습니다.\n- 권한ID: #{passId}\n- 지원구역: #{zoneName}\n- 지원자: #{workerName}\n- 유효기간: #{validUntilKst}\n- 승인자: #{approverName}',
    buttons: [{ type: 'WL', name: '권한 상세 확인', linkMo: '#{dashboardUrl}', linkPc: '#{dashboardUrl}' }],
    smsFallbackLimit: 90,
  },
  JISU_SYS_ALERT: {
    code: 'JISU_SYS_ALRT_001',
    trigger: 'system_alert',
    title: '시스템·보안 장애 경보',
    severity: 'P0',
    defaultCooldownMin: 5,
    bypassQuietHours: true,
    variables: ['#{alertCode}', '#{component}', '#{severity}', '#{summary}', '#{detectedAtKst}', '#{dashboardUrl}'],
    body: '[POSCO-M JISU] 긴급 시스템·보안 경보\n\n시스템 이상 징후가 감지되었습니다.\n- 코드: #{alertCode} (#{severity})\n- 대상: #{component}\n- 내용: #{summary}\n- 감지시각: #{detectedAtKst}\n\n관리자 콘솔에서 즉시 조치해 주세요.',
    buttons: [{ type: 'WL', name: '보안 로그 확인', linkMo: '#{dashboardUrl}', linkPc: '#{dashboardUrl}' }],
    smsFallbackLimit: 90,
  },
  JISU_KPI_SUMMARY: {
    code: 'JISU_KPI_SUM_001',
    trigger: 'kpi_summary',
    title: '일일/주간 KPI 요약 발송',
    severity: 'INFO',
    defaultCooldownMin: 60,
    variables: ['#{periodLabel}', '#{totalProcessed}', '#{slaRate}', '#{avgCycleMin}', '#{deltaPct}', '#{topBottleneckZone}', '#{dashboardUrl}'],
    body: '[POSCO-M JISU] #{periodLabel} KPI 요약\n\n- 총 처리량: #{totalProcessed}건 (전기간 대비 #{deltaPct})\n- SLA 준수율: #{slaRate}%\n- 평균 완료시간: #{avgCycleMin}분\n- 최우선 병목구역: #{topBottleneckZone}\n\n상세 리포트는 관리자 대시보드에서 확인하세요.',
    buttons: [{ type: 'WL', name: 'KPI 리포트 열기', linkMo: '#{dashboardUrl}', linkPc: '#{dashboardUrl}' }],
    smsFallbackLimit: 90,
  },
};

/**
 * Mask Korean phone number to protect PII in logs.
 * e.g. "010-1234-5678" -> "010-****-5678", "01012345678" -> "010-****-5678"
 */
function maskPhone(phone) {
  if (!phone || typeof phone !== 'string') return '***';
  const digits = phone.replace(/\D/g, '');
  if (digits.length === 11) {
    return `${digits.slice(0, 3)}-****-${digits.slice(7)}`;
  }
  if (digits.length === 10) {
    return `${digits.slice(0, 3)}-***-${digits.slice(6)}`;
  }
  if (digits.length >= 7) {
    return `${digits.slice(0, 3)}****${digits.slice(-2)}`;
  }
  return '***';
}

/**
 * Scrub sensitive fields (tokens, secrets, raw phones) from arbitrary objects before logging.
 */
function scrubSensitive(obj) {
  if (!obj || typeof obj !== 'object') return obj;
  const sensitiveKeys = /token|secret|password|authorization|apikey|phone|recipientno/i;
  const out = Array.isArray(obj) ? [] : {};
  for (const [k, v] of Object.entries(obj)) {
    if (sensitiveKeys.test(k)) {
      if (/phone|recipientno/i.test(k) && typeof v === 'string') {
        out[k] = maskPhone(v);
      } else {
        out[k] = '[REDACTED]';
      }
    } else if (v && typeof v === 'object') {
      out[k] = scrubSensitive(v);
    } else {
      out[k] = v;
    }
  }
  return out;
}

/**
 * Build deterministic idempotency key for a notification event.
 */
function buildIdempotencyKey({ triggerType, zone = 'ALL', refId = '', timeBucket = '' }) {
  const raw = `${triggerType}|${zone}|${refId}|${timeBucket}`.toUpperCase();
  return 'idem_' + crypto.createHash('sha256').update(raw).digest('hex').slice(0, 16);
}

/**
 * Build cooldown storage key per zone + trigger type.
 */
function buildCooldownKey(triggerType, zone = 'ALL') {
  const safeTrigger = String(triggerType || 'unknown').replace(/[^a-zA-Z0-9_-]/g, '_');
  const safeZone = String(zone || 'ALL').replace(/[^a-zA-Z0-9_-]/g, '_');
  return `${safeTrigger}__${safeZone}`;
}

/**
 * Check if a zone+type alert is still within cooldown window.
 * @param {number|null} lastSentAtMs - Timestamp in ms when last sent
 * @param {number} cooldownMin - Cooldown duration in minutes
 * @param {number} nowMs - Current timestamp in ms
 * @returns {{ blocked: boolean, remainingSec: number }}
 */
function checkCooldown(lastSentAtMs, cooldownMin, nowMs = Date.now()) {
  if (!lastSentAtMs || !cooldownMin || cooldownMin <= 0) {
    return { blocked: false, remainingSec: 0 };
  }
  const cooldownMs = cooldownMin * 60 * 1000;
  const elapsed = nowMs - Number(lastSentAtMs);
  if (elapsed < cooldownMs) {
    return { blocked: true, remainingSec: Math.ceil((cooldownMs - elapsed) / 1000) };
  }
  return { blocked: false, remainingSec: 0 };
}

function parseHHMM(str) {
  const m = String(str || '').match(/^(\d{1,2}):(\d{2})$/);
  if (!m) return null;
  const h = Number(m[1]);
  const min = Number(m[2]);
  if (h < 0 || h > 23 || min < 0 || min > 59) return null;
  return h * 60 + min;
}

/**
 * Check if current KST time falls inside quiet hours (방해금지 시간).
 * Supports overnight windows (e.g. startHour=22, endHour=6).
 * P0 / bypassQuietHours alerts always bypass quiet hours.
 */
function isQuietHours(nowMs, quietConfig = {}, severity = 'INFO') {
  if (!quietConfig || !quietConfig.enabled) return false;
  if (severity === 'P0') return false;
  if (severity === 'EMERGENCY' && quietConfig.bypassForEmergency !== false) return false;
  const startMin = parseHHMM(quietConfig.start || '22:00');
  const endMin = parseHHMM(quietConfig.end || '07:00');
  if (startMin === null || endMin === null || startMin === endMin) return false;

  const kstDate = new Date(nowMs + KST_OFFSET_MS);
  const currentMin = kstDate.getUTCHours() * 60 + kstDate.getUTCMinutes();

  if (startMin < endMin) {
    return currentMin >= startMin && currentMin < endMin;
  }
  // Overnight wrap (e.g., 22:00 ~ 07:00)
  return currentMin >= startMin || currentMin < endMin;
}

/**
 * Calculate exponential backoff delay (ms) with deterministic/optional jitter.
 */
function calcBackoffDelayMs(attempt, baseMs = 500, maxMs = 8000, jitterRatio = 0) {
  const exp = Math.min(maxMs, baseMs * Math.pow(2, Math.max(0, attempt - 1)));
  if (!jitterRatio) return exp;
  const delta = exp * jitterRatio * (Math.random() * 2 - 1);
  return Math.max(50, Math.round(exp + delta));
}

/**
 * Validate template variables and render preview text.
 */
function renderTemplate(templateKey, vars = {}) {
  const tpl = ALIMTALK_TEMPLATES[templateKey];
  if (!tpl) {
    throw new Error(`UNKNOWN_TEMPLATE: ${templateKey}`);
  }
  const missing = [];
  let text = tpl.body;
  for (const placeholder of tpl.variables) {
    const key = placeholder.replace(/^#\{|\}$/g, '');
    const val = vars[key];
    if (val === undefined || val === null || val === '') {
      missing.push(key);
    } else {
      text = text.split(placeholder).join(String(val));
    }
  }
  return {
    templateCode: tpl.code,
    title: tpl.title,
    severity: tpl.severity,
    renderedText: text,
    missingVars: missing,
    valid: missing.length === 0,
  };
}

/**
 * RBAC check for admin/supervisor endpoints.
 * JISU 실제 역할: admin · dev(관리자급) · worker · system(서버/크론)
 */
const ROLE_LEVELS = {
  viewer: 1,
  operator: 1,
  worker: 1,
  shift_lead: 2,
  supervisor: 2,
  admin: 3,
  dev: 3,
  system: 4,
};

function isAuthorizedRole(role, requiredRoles = ['admin', 'dev', 'system', 'shift_lead', 'supervisor']) {
  if (!role) return false;
  return requiredRoles.includes(String(role).toLowerCase());
}

/**
 * Timing-safe secret comparison.
 */
function safeCompareSecret(provided, expected) {
  if (!provided || !expected) return false;
  const a = Buffer.from(String(provided), 'utf8');
  const b = Buffer.from(String(expected), 'utf8');
  if (a.length !== b.length) return false;
  return crypto.timingSafeEqual(a, b);
}

/* -------------------------------------------------------------------------- */
/* KST date helpers & POSCO-M 4조 2교대 (주주야야휴휴 · 6일 주기) 버킷          */
/* Boundaries: KST 08:00 (night -> day) and KST 18:00 (day -> night)           */
/* -------------------------------------------------------------------------- */

function toKstDateString(ms) {
  const d = new Date(ms + KST_OFFSET_MS);
  const y = d.getUTCFullYear();
  const m = String(d.getUTCMonth() + 1).padStart(2, '0');
  const day = String(d.getUTCDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

function kstParts(ms) {
  const d = new Date(ms + KST_OFFSET_MS);
  return {
    y: d.getUTCFullYear(),
    m: d.getUTCMonth() + 1,
    d: d.getUTCDate(),
    hh: d.getUTCHours(),
    mm: d.getUTCMinutes(),
    ymd: `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, '0')}-${String(d.getUTCDate()).padStart(2, '0')}`,
  };
}

function ymdToUtcMs(ymd) {
  const p = String(ymd || '').split('-').map(Number);
  return Date.UTC(p[0], p[1] - 1, p[2]);
}

function addDaysYmd(ymd, n) {
  const d = new Date(ymdToUtcMs(ymd) + Number(n || 0) * 86400000);
  return `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, '0')}-${String(d.getUTCDate()).padStart(2, '0')}`;
}

function normalizeShiftConfig(cfg) {
  const raw = cfg && typeof cfg === 'object' ? cfg : {};
  const rawPat = String(raw.pattern || JISU_SHIFT_CONFIG_DEFAULT.pattern).replace(/\s+/g, '');
  const pattern = /^[주야휴]{2,}$/.test(rawPat) ? rawPat : JISU_SHIFT_CONFIG_DEFAULT.pattern;
  const anchorDate = /^\d{4}-\d{2}-\d{2}$/.test(String(raw.anchorDate || '')) ? String(raw.anchorDate) : JISU_SHIFT_CONFIG_DEFAULT.anchorDate;
  const offsets = {};
  for (const cr of JISU_CREWS) {
    let v = raw.offsets && raw.offsets[cr] != null ? Number(raw.offsets[cr]) : JISU_SHIFT_CONFIG_DEFAULT.offsets[cr];
    if (!isFinite(v)) v = JISU_SHIFT_CONFIG_DEFAULT.offsets[cr];
    v = Math.round(v);
    offsets[cr] = ((v % pattern.length) + pattern.length) % pattern.length;
  }
  return { pattern, anchorDate, offsets };
}

/**
 * 6일 주기(주주야야휴휴) 편성에서 특정 조가 교대일(opDate)에 어느 상태인지 반환.
 * @returns {{ crew:string, code:'주'|'야'|'휴', label:string, idx:number }|null}
 */
function crewShiftState(crew, opDate, config) {
  const cr = String(crew || '').trim();
  if (JISU_CREWS.indexOf(cr) < 0) return null;
  const cfg = normalizeShiftConfig(config);
  const pat = cfg.pattern.split('');
  const off = cfg.offsets[cr] || 0;
  const delta = Math.round((ymdToUtcMs(opDate || cfg.anchorDate) - ymdToUtcMs(cfg.anchorDate)) / 86400000);
  const idx = ((delta + off) % pat.length + pat.length) % pat.length;
  const ch = pat[idx];
  let n = 0;
  for (let i = 0; i <= idx; i += 1) if (pat[i] === ch) n += 1;
  return { crew: cr, code: ch, label: ch + n, idx };
}

/**
 * KST 시각을 POSCO-M 4조 2교대 버킷으로 변환.
 * 00:00~07:59 는 전날 야간 교대(교대일 = 전날), 08:00~17:59 주간, 18:00~23:59 야간.
 * @param {number|Date} ms
 * @param {Object|string} [config] - { pattern, anchorDate, offsets } 또는 anchorDate 문자열
 */
function getKstShiftBucket(ms, config) {
  const at = ms == null ? Date.now() : (ms instanceof Date ? ms.getTime() : Number(ms));
  const p = kstParts(at);
  const isDay = p.hh >= 8 && p.hh < 18;
  const shiftType = isDay ? 'DAY' : 'NIGHT';
  const opDate = p.hh < 8 ? addDaysYmd(p.ymd, -1) : p.ymd;
  const cfg = normalizeShiftConfig(typeof config === 'string' ? { anchorDate: config } : config);

  const crewStates = {};
  const workingCrews = [];
  for (const cr of JISU_CREWS) {
    const st = crewShiftState(cr, opDate, cfg);
    const working = !!(st && (isDay ? st.code === '주' : st.code === '야'));
    crewStates[cr] = { code: st.code, label: st.label, working };
    if (working) workingCrews.push(cr);
  }

  return {
    opDate,
    shiftType,
    shiftLabel: isDay ? '주간' : '야간',
    shiftKey: `${opDate}_${shiftType}`,
    closingTimeKst: isDay ? '18:00' : '08:00',
    workingCrews,
    crew: workingCrews.join('·'),
    fullLabel: workingCrews.length ? `${workingCrews.join('·')}(${isDay ? '주' : '야'})` : (isDay ? '주간' : '야간'),
    crewStates,
  };
}

/**
 * Calculate percentage delta safely (handles prev=0).
 */
function calcDeltaPct(current, previous) {
  const c = Number(current || 0);
  const p = Number(previous || 0);
  if (p === 0) return c === 0 ? 0 : null;
  return Number((((c - p) / p) * 100).toFixed(1));
}

/* -------------------------------------------------------------------------- */
/* JISU 실데이터(jisu/state/jisu-commands-v1) 파싱 · 정규화                      */
/* -------------------------------------------------------------------------- */

/**
 * JISU 레코드의 KST 로컬 시각("MM. DD. HH:MM", "YYYY. M. D. HH:MM", ISO, epoch)을 ms 로 변환.
 * 연도가 없는 "MM. DD." 형식은 refDateStr(기준 날짜)의 연도를 쓰고, 6개월 이상 차이나면 연도 넘김을 보정한다.
 */
function parseKstLocalTime(value, refDateStr) {
  if (value == null || value === '') return null;
  if (typeof value === 'number' && isFinite(value)) return value < 1e11 ? value * 1000 : value;
  const s = String(value).trim();
  if (!s) return null;
  if (/^\d{10}$/.test(s)) return Number(s) * 1000;
  if (/^\d{13}$/.test(s)) return Number(s);
  if (/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}/.test(s)) {
    const d = Date.parse(s);
    if (isFinite(d)) return d;
  }

  let y = null, mo = 0, da = 0, hh = 0, mi = 0, ss = 0, hasTime = false;
  let m = s.match(/^(\d{4})\s*[.\-/]\s*(\d{1,2})\s*[.\-/]\s*(\d{1,2})\s*[. ]?\s*(?:(\d{1,2}):(\d{2})(?::(\d{2}))?)?\s*$/);
  if (m) {
    y = Number(m[1]); mo = Number(m[2]); da = Number(m[3]);
    if (m[4] != null) { hh = Number(m[4]); mi = Number(m[5]); ss = m[6] != null ? Number(m[6]) : 0; hasTime = true; }
  } else {
    m = s.match(/^(\d{1,2})\s*\.\s*(\d{1,2})\s*\.\s*(?:(\d{1,2}):(\d{2})(?::(\d{2}))?)?\s*$/);
    if (!m) return null;
    mo = Number(m[1]); da = Number(m[2]);
    if (m[3] != null) { hh = Number(m[3]); mi = Number(m[4]); ss = m[5] != null ? Number(m[5]) : 0; hasTime = true; }
    if (refDateStr && /^\d{4}-\d{2}-\d{2}$/.test(refDateStr)) {
      y = Number(refDateStr.slice(0, 4));
      const refMo = Number(refDateStr.slice(5, 7));
      if (mo - refMo > 6) y -= 1;
      else if (refMo - mo > 6) y += 1;
    } else {
      const np = kstParts(Date.now());
      y = np.y;
      if (mo - np.m > 6) y -= 1;
      else if (np.m - mo > 6) y += 1;
    }
  }
  if (hh === 24 && mi === 0) { hh = 0; }
  if (!(mo >= 1 && mo <= 12) || !(da >= 1 && da <= 31) || hh > 23 || mi > 59 || ss > 59) return null;
  let ms = Date.UTC(y, mo - 1, da, hh, mi, ss) - KST_OFFSET_MS;
  const chk = new Date(ms + KST_OFFSET_MS);
  if (chk.getUTCMonth() !== mo - 1 || chk.getUTCDate() !== da) return null;
  return ms;
}

function isYmd(s) { return /^\d{4}-\d{2}-\d{2}$/.test(String(s || '')); }

/**
 * JISU 레코드의 달력일(day) 추정 — rec.day → sched → createdAt/at → completedAt.
 */
function jisuDayOf(rec, refDateStr) {
  if (!rec || typeof rec !== 'object') return '';
  if (isYmd(rec.day)) return rec.day;
  if (isYmd(rec.sched)) return rec.sched;
  const t = parseKstLocalTime(rec.createdAt != null ? rec.createdAt : rec.at, refDateStr);
  if (t != null) return toKstDateString(t);
  const c = parseKstLocalTime(rec.completedAt, refDateStr);
  if (c != null) return toKstDateString(c);
  return '';
}

/**
 * 실제 JISU 금일작업 레코드(또는 안내서의 일반 task 레코드)를 KPI 공통 형태로 정규화.
 * 공지(kind='notice'/'memo') · 데모(demo_dispatch_1) · 보관(archived)은 null 로 제외한다.
 */
function normalizeJisuCommand(rec, opts = {}) {
  if (!rec || typeof rec !== 'object') return null;
  if (rec.id === 'demo_dispatch_1') return null;
  if (rec.kind === 'notice' || rec.kind === 'memo') return null;
  if (rec.archived === true) return null;

  const target = String(rec.target || rec.zone || 'ALL');
  const zone = String(rec.zone || target.split(':')[0] || 'UNKNOWN');
  const refDate = isYmd(opts.dateStr) ? opts.dateStr : null;
  const dayStr = jisuDayOf(rec, refDate);

  const createdRaw = rec.createdAt != null ? rec.createdAt : rec.at;
  let createdMs = parseKstLocalTime(createdRaw, dayStr || refDate);
  const createdHasTime = createdMs != null && /:/.test(String(createdRaw || ''));
  let baseDay = dayStr || (createdMs != null ? toKstDateString(createdMs) : '');
  if (baseDay && createdMs == null) {
    createdMs = ymdToUtcMs(baseDay) - KST_OFFSET_MS;
  }

  /* 교대일(opDate): KST 00:01~07:59 는 전날 야간 교대(JISU shiftContext 와 동일).
     00:00 정각(예약→금일작업 변환·이월 카드의 atOf)과 이월 카드는 그 날짜 그대로 둔다. */
  let operationalDate = baseDay;
  if (baseDay && createdHasTime && createdMs != null && !rec.carryFrom && !rec.sched) {
    const cp = kstParts(createdMs);
    const midnight = cp.hh === 0 && cp.mm === 0;
    if (cp.hh < 8 && !midnight) operationalDate = addDaysYmd(baseDay, -1);
  }

  const completed = rec.completed === true || rec.status === 'completed' || rec.status === 'done';
  const completedRaw = rec.completedAt != null ? rec.completedAt : rec.completedAtMs;
  let completedMs = rec.completedAt != null ? parseKstLocalTime(rec.completedAt, dayStr || refDate)
    : parseKstLocalTime(rec.completedAtMs, dayStr || refDate);

  let cycleMin = 0;
  const explicitCycle = Number(rec.cycleTimeMin != null ? rec.cycleTimeMin : rec.elapsedMin);
  if (isFinite(explicitCycle) && explicitCycle > 0) {
    cycleMin = Math.round(explicitCycle * 10) / 10;
  } else if (completed && completedMs != null) {
    let startMs = createdMs;
    if (rec.carryFrom && !rec.startedAt) startMs = null;   /* 이월 카드(00:00 생성)는 시작시각이 있을 때만 계산 */
    const startedMs = parseKstLocalTime(rec.startedAt, dayStr || refDate);
    if (startedMs != null && startedMs <= completedMs) startMs = startedMs;
    if (startMs != null && completedMs >= startMs) {
      cycleMin = Math.round(((completedMs - startMs) / 60000) * 10) / 10;
    }
  }

  const slaLimitMin = Number(rec.slaLimitMin != null ? rec.slaLimitMin : (opts.slaLimitMin != null ? opts.slaLimitMin : JISU_SLA_LIMIT_MIN));
  const short = rec.short === true;
  const carried = (rec.carried === true || !!rec.carriedTo) && !completed;
  const ended = rec.ended === true;
  const slaDelayed = rec.slaDelayed === true || short
    || (completed && slaLimitMin > 0 && cycleMin > slaLimitMin)
    || (carried && !ended);
  const crew = String(rec.crew || '').trim();

  return {
    id: rec.id != null ? String(rec.id) : '',
    target,
    zone,
    crew,
    shift: String(rec.shift || crew || ''),
    day: baseDay,
    operationalDate,
    status: completed ? 'completed' : 'pending',
    completed,
    short,
    carried,
    ended,
    closed: rec.closed === true,
    cycleTimeMin: cycleMin,
    slaLimitMin,
    slaDelayed,
    tempZonePass: Boolean(rec.tempZonePass || rec.isTempPass),
    createdMs: createdMs != null ? createdMs : null,
    completedMs: completedMs != null ? completedMs : null,
    text: String(rec.text || '').slice(0, 200),
  };
}

/**
 * 실제 JISU 레코드 목록에서 특정 교대일(opDate, KST 08:00 기준)의 작업만 골라 정규화한다.
 */
function selectJisuCommandsForDate(records, dateStr, opts = {}) {
  const out = [];
  if (!Array.isArray(records)) return out;
  for (const rec of records) {
    const t = normalizeJisuCommand(rec, Object.assign({}, opts, { dateStr }));
    if (!t) continue;
    if (t.operationalDate === dateStr) out.push(t);
  }
  return out;
}

/**
 * RTDB `jisu/state/jisu-commands-v1` 값({v: JSON 문자열, t, by}) 또는 배열/객체에서 금일작업 배열 추출.
 */
function parseCommandsState(stateVal) {
  if (stateVal == null) return [];
  if (Array.isArray(stateVal)) return stateVal.filter(x => x && typeof x === 'object');
  if (typeof stateVal === 'string') {
    try {
      const arr = JSON.parse(stateVal);
      return Array.isArray(arr) ? arr.filter(x => x && typeof x === 'object') : [];
    } catch (_) { return []; }
  }
  if (typeof stateVal === 'object') {
    if (typeof stateVal.v === 'string') return parseCommandsState(stateVal.v);
    if (Array.isArray(stateVal.v)) return stateVal.v.filter(x => x && typeof x === 'object');
    const vals = Object.values(stateVal).filter(x => x && typeof x === 'object');
    if (vals.some(x => x.id != null)) return vals;
  }
  return [];
}

/**
 * 구역 복사본(`jisu/zones/{zone}/commands`, `jisu/notices`)에서 금일작업 배열 합치기 (id 기준 중복 제거).
 */
function collectCommandsFromZones(zonesVal, noticesVal) {
  const out = [];
  const seen = new Set();
  function add(rec) {
    if (!rec || typeof rec !== 'object') return;
    const key = rec.id != null ? String(rec.id) : '';
    if (key) {
      if (seen.has(key)) return;
      seen.add(key);
    }
    out.push(rec);
  }
  if (zonesVal && typeof zonesVal === 'object') {
    for (const z of Object.keys(zonesVal)) {
      const bucket = zonesVal[z] && zonesVal[z].commands;
      if (!bucket || typeof bucket !== 'object') continue;
      if (Array.isArray(bucket)) bucket.forEach(add);
      else Object.keys(bucket).forEach(k => add(bucket[k]));
    }
  }
  if (noticesVal && typeof noticesVal === 'object') {
    if (Array.isArray(noticesVal)) noticesVal.forEach(add);
    else Object.keys(noticesVal).forEach(k => add(noticesVal[k]));
  }
  return out;
}

/**
 * 여러 출처에서 읽은 금일작업 목록을 id 기준으로 합친다(먼저 온 항목 우선).
 */
function mergeCommandLists(...lists) {
  const out = [];
  const seen = new Set();
  for (const list of lists) {
    if (!Array.isArray(list)) continue;
    for (const rec of list) {
      if (!rec || typeof rec !== 'object') continue;
      const key = rec.id != null ? String(rec.id) : '';
      if (key) {
        if (seen.has(key)) continue;
        seen.add(key);
      }
      out.push(rec);
    }
  }
  return out;
}

/* -------------------------------------------------------------------------- */
/* 일별 KPI 롤업 집계                                                          */
/* -------------------------------------------------------------------------- */

/**
 * Aggregate raw JISU task records (또는 일반 task 레코드) into daily rollup node: jisu/kpi_daily/{YYYY-MM-DD}.
 * - `selectJisuCommandsForDate` 로 정규화된 task 와 안내서의 일반 task(status·cycleTimeMin·zone·shift) 모두 처리.
 * - opts.tempZonePassCount 가 숫자이면 실제 `jisu/temp_zone_passes` 발급 건수로 덮어쓴다.
 *
 * @param {Array<Object>} tasks
 * @param {string} dateStr - Target operational date YYYY-MM-DD
 * @param {Array<Object>} notifyLogs - Optional notify log items for that day
 * @param {Object} [opts]
 */
function aggregateDailyKpi(tasks = [], dateStr, notifyLogs = [], opts = {}) {
  const summary = {
    date: dateStr,
    updatedAt: Date.now(),
    totalTasks: 0,
    completedTasks: 0,
    slaCompliant: 0,
    slaDelayed: 0,
    slaComplianceRate: 0,
    slaDelayRate: 0,
    avgCycleMin: 0,
    tempZonePassCount: 0,
    tempZonePassRate: 0,
    byShift: {},
    byZone: {},
    bottleneckRanking: [],
    notifications: {
      total: 0,
      success: 0,
      failed: 0,
      fallback: 0,
      cooldownBlocked: 0,
      successRate: 0,
      avgLatencyMs: 0,
    },
  };

  let cycleSum = 0;
  let cycleCount = 0;

  for (const raw of tasks) {
    if (!raw || typeof raw !== 'object') continue;
    if (raw.id === 'demo_dispatch_1' || raw.kind === 'notice' || raw.kind === 'memo') continue;

    /* 정규화되지 않은 레코드(안내서 general task / JISU 원본)는 여기서 형태를 맞춘다 */
    let t = raw;
    const looksJisu = (typeof raw.completed === 'boolean' || raw.target != null) && raw.cycleTimeMin == null && raw.status == null;
    if (looksJisu) {
      const n = normalizeJisuCommand(raw, { dateStr, slaLimitMin: opts.slaLimitMin });
      if (!n) continue;
      t = n;
    }

    const isCompleted = t.completed === true || t.status === 'completed' || t.status === 'done' || t.isCompleted === true;
    let cycleMin = Number(t.cycleTimeMin != null ? t.cycleTimeMin : (t.elapsedMin != null ? t.elapsedMin : 0));
    if (!isFinite(cycleMin) || cycleMin < 0) cycleMin = 0;
    if (!cycleMin && isCompleted && (t.completedAt != null || t.completedAtMs != null)) {
      const n = normalizeJisuCommand(Object.assign({}, raw, { completed: true }), { dateStr, slaLimitMin: opts.slaLimitMin });
      if (n) cycleMin = n.cycleTimeMin || 0;
    }
    const slaLimit = Number(t.slaLimitMin != null ? t.slaLimitMin : JISU_SLA_LIMIT_MIN);
    const short = t.short === true;
    const carried = (t.carried === true || !!t.carriedTo) && !isCompleted;
    const ended = t.ended === true;
    const isDelayed = t.slaDelayed === true || t.status === 'delayed' || short
      || (isCompleted && slaLimit > 0 && cycleMin > slaLimit)
      || (carried && !ended);
    const isTempPass = Boolean(t.tempZonePass || t.isTempPass);
    const shiftKey = String(t.shift || t.crew || 'UNKNOWN') || 'UNKNOWN';
    const zoneKey = String(t.zone || (t.target != null ? String(t.target).split(':')[0] : '') || 'UNKNOWN') || 'UNKNOWN';

    summary.totalTasks += 1;

    if (isCompleted) {
      summary.completedTasks += 1;
      if (cycleMin > 0) {
        cycleSum += cycleMin;
        cycleCount += 1;
      }
    }
    if (isDelayed) summary.slaDelayed += 1;
    else summary.slaCompliant += 1;
    if (isTempPass) summary.tempZonePassCount += 1;

    if (!summary.byShift[shiftKey]) {
      summary.byShift[shiftKey] = { total: 0, completed: 0, delayed: 0, cycleSum: 0, cycleCount: 0 };
    }
    const sb = summary.byShift[shiftKey];
    sb.total += 1;
    if (isCompleted) sb.completed += 1;
    if (isDelayed) sb.delayed += 1;
    if (isCompleted && cycleMin > 0) {
      sb.cycleSum += cycleMin;
      sb.cycleCount += 1;
    }

    if (!summary.byZone[zoneKey]) {
      summary.byZone[zoneKey] = { zone: zoneKey, total: 0, completed: 0, delayed: 0, cycleSum: 0, cycleCount: 0, tempPass: 0 };
    }
    const zb = summary.byZone[zoneKey];
    zb.total += 1;
    if (isCompleted) zb.completed += 1;
    if (isDelayed) zb.delayed += 1;
    if (isTempPass) zb.tempPass += 1;
    if (cycleMin > 0) {
      zb.cycleSum += cycleMin;
      zb.cycleCount += 1;
    }
  }

  /* 실제 임시구역 패스 발급 노드(jisu/temp_zone_passes) 건수가 있으면 우선 사용 */
  if (opts && opts.tempZonePassCount != null && isFinite(Number(opts.tempZonePassCount))) {
    summary.tempZonePassCount = Math.max(0, Number(opts.tempZonePassCount) || 0);
  }

  if (summary.totalTasks > 0) {
    summary.slaComplianceRate = Number(((summary.slaCompliant / summary.totalTasks) * 100).toFixed(1));
    summary.slaDelayRate = Number(((summary.slaDelayed / summary.totalTasks) * 100).toFixed(1));
    summary.tempZonePassRate = Number(((summary.tempZonePassCount / summary.totalTasks) * 100).toFixed(1));
  }
  summary.avgCycleMin = cycleCount > 0 ? Number((cycleSum / cycleCount).toFixed(1)) : 0;

  for (const sb of Object.values(summary.byShift)) {
    sb.avgCycleMin = sb.cycleCount > 0 ? Number((sb.cycleSum / sb.cycleCount).toFixed(1)) : 0;
    sb.slaComplianceRate = sb.total > 0 ? Number((((sb.total - sb.delayed) / sb.total) * 100).toFixed(1)) : 0;
    delete sb.cycleSum;
    delete sb.cycleCount;
  }

  const ranking = [];
  for (const zb of Object.values(summary.byZone)) {
    zb.avgCycleMin = zb.cycleCount > 0 ? Number((zb.cycleSum / zb.cycleCount).toFixed(1)) : 0;
    zb.delayRate = zb.total > 0 ? Number(((zb.delayed / zb.total) * 100).toFixed(1)) : 0;
    zb.bottleneckScore = Number((zb.delayRate * 0.6 + Math.min(100, zb.avgCycleMin * 2) * 0.4).toFixed(1));
    delete zb.cycleSum;
    delete zb.cycleCount;
    ranking.push({
      zone: zb.zone,
      delayRate: zb.delayRate,
      avgCycleMin: zb.avgCycleMin,
      total: zb.total,
      bottleneckScore: zb.bottleneckScore,
    });
  }
  summary.bottleneckRanking = ranking.sort((a, b) => b.bottleneckScore - a.bottleneckScore);

  let latSum = 0;
  let latCount = 0;
  for (const log of (Array.isArray(notifyLogs) ? notifyLogs : [])) {
    if (!log) continue;
    summary.notifications.total += 1;
    if (log.status === 'SENT' || log.status === 'DRY_RUN_OK') summary.notifications.success += 1;
    else if (log.status === 'FALLBACK_SMS') summary.notifications.fallback += 1;
    else if (log.status === 'BLOCKED_COOLDOWN' || log.status === 'BLOCKED_DUPLICATE') summary.notifications.cooldownBlocked += 1;
    else summary.notifications.failed += 1;

    if (typeof log.latencyMs === 'number' && log.latencyMs >= 0) {
      latSum += log.latencyMs;
      latCount += 1;
    }
  }
  const attempted = summary.notifications.success + summary.notifications.fallback + summary.notifications.failed;
  summary.notifications.successRate = attempted > 0
    ? Number((((summary.notifications.success + summary.notifications.fallback) / attempted) * 100).toFixed(1))
    : 0;
  summary.notifications.avgLatencyMs = latCount > 0 ? Math.round(latSum / latCount) : 0;

  if (opts && opts.source) summary.source = String(opts.source);

  return summary;
}

module.exports = {
  ALIMTALK_TEMPLATES,
  ROLE_LEVELS,
  JISU_ZONES,
  JISU_V2_PARTS,
  JISU_CREWS,
  JISU_SLA_LIMIT_MIN,
  JISU_SHIFT_CONFIG_DEFAULT,
  maskPhone,
  scrubSensitive,
  buildIdempotencyKey,
  buildCooldownKey,
  checkCooldown,
  isQuietHours,
  parseHHMM,
  calcBackoffDelayMs,
  renderTemplate,
  isAuthorizedRole,
  safeCompareSecret,
  toKstDateString,
  kstParts,
  addDaysYmd,
  normalizeShiftConfig,
  crewShiftState,
  getKstShiftBucket,
  calcDeltaPct,
  parseKstLocalTime,
  jisuDayOf,
  normalizeJisuCommand,
  selectJisuCommandsForDate,
  parseCommandsState,
  collectCommandsFromZones,
  mergeCommandLists,
  aggregateDailyKpi,
};
