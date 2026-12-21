'use strict';

/**
 * POSCO-M / JISU — Kakao Alimtalk & Escalation Serverless Endpoint (2026-12-21)
 * Path: /api/kakao-notify.js (Vercel Serverless Function)
 *
 * - 무료 원칙: KAKAO_DRY_RUN 미설정/true → 항상 Dry-Run (외부 유료 발송 0).
 *   공급자 자격증명이 없어도 Dry-Run 으로 안전하게 떨어진다. (실발송은 KAKAO_DRY_RUN=false + 키 4종 모두 있을 때만)
 * - Adapter Pattern: Solapi (v4 HMAC-SHA256) | NHN Cloud (v2.3) | Aligo (akv10) | Dry-Run
 * - Security: timing-safe x-jisu-secret(JISU_NOTIFY_SECRET) 또는 Firebase ID Token (verifyIdToken, role admin/dev)
 *   · Firebase 호출은 repo 기존 방식(lib/jisu-auth.js — 서비스 계정 OAuth2 + RTDB REST)만 쓴다(firebase-admin 패키지 없음).
 * - Reliability: Idempotency key dedup, Zone+Type cooldown, Quiet Hours (+P0 bypass),
 *                Exponential Backoff Retry, AbortController Timeout, SMS Fallback Hook
 * - Audit: 발송 시도마다 `jisu/notify_logs/{pushId}` 에 마스킹 로그 적재(서비스 계정 있을 때)
 */

const crypto = require('crypto');
const {
  ALIMTALK_TEMPLATES,
  maskPhone,
  scrubSensitive,
  buildIdempotencyKey,
  buildCooldownKey,
  checkCooldown,
  isQuietHours,
  calcBackoffDelayMs,
  renderTemplate,
  isAuthorizedRole,
  safeCompareSecret,
} = require('../lib/jisu-notify-core');
const { verifyIdToken, checkTokenAccount, dbAccessToken, dbUrl } = require('../lib/jisu-auth');

const DEFAULT_TIMEOUT_MS = Number(process.env.KAKAO_TIMEOUT_MS || 6000);
const DEFAULT_MAX_RETRIES = Number(process.env.KAKAO_MAX_RETRIES || 2);
const ALLOWED_ORIGIN = 'https://coarfamily-cyber.github.io';

function setCors(req, res) {
  const origin = req && req.headers && req.headers.origin;
  if (origin === ALLOWED_ORIGIN) {
    res.setHeader('Access-Control-Allow-Origin', ALLOWED_ORIGIN);
    res.setHeader('Vary', 'Origin');
  }
  res.setHeader('Access-Control-Allow-Methods', 'POST, OPTIONS');
  res.setHeader('Access-Control-Allow-Headers', 'Content-Type, Authorization, x-jisu-secret');
}

/* -------------------------------------------------------------------------- */
/* Firebase RTDB REST (lib/jisu-auth.js 패턴) — 서비스 계정 없으면 null(db 없음)  */
/* -------------------------------------------------------------------------- */
function rtdbBase() {
  const fromEnv = String(process.env.FIREBASE_DATABASE_URL || '').trim().replace(/\/+$/, '');
  if (fromEnv) return fromEnv;
  return String(dbUrl() || '').replace(/\/+$/, '');
}

async function dbReady() {
  if (!String(process.env.FIREBASE_SERVICE_ACCOUNT_JSON || '').trim()) return null;
  try {
    const tok = await dbAccessToken();
    return tok ? tok : null;
  } catch (_) {
    return null;
  }
}

async function rtdbGet(path, tok, timeoutMs = DEFAULT_TIMEOUT_MS) {
  const url = rtdbBase() + '/' + String(path || '').replace(/^\/+/, '') + '.json';
  const res = await fetchWithTimeout(url, { headers: { Authorization: 'Bearer ' + tok } }, timeoutMs);
  if (!res.ok) throw new Error('RTDB_GET_' + res.status);
  return res.json().catch(() => null);
}

async function rtdbPut(path, value, tok, timeoutMs = DEFAULT_TIMEOUT_MS) {
  const url = rtdbBase() + '/' + String(path || '').replace(/^\/+/, '') + '.json';
  const res = await fetchWithTimeout(url, {
    method: 'PUT',
    headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + tok },
    body: JSON.stringify(value === undefined ? null : value),
  }, timeoutMs);
  if (!res.ok) throw new Error('RTDB_PUT_' + res.status);
  return res.json().catch(() => null);
}

async function rtdbPost(path, value, tok, timeoutMs = DEFAULT_TIMEOUT_MS) {
  const url = rtdbBase() + '/' + String(path || '').replace(/^\/+/, '') + '.json';
  const res = await fetchWithTimeout(url, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + tok },
    body: JSON.stringify(value === undefined ? null : value),
  }, timeoutMs);
  if (!res.ok) throw new Error('RTDB_POST_' + res.status);
  return res.json().catch(() => null);
}

/* -------------------------------------------------------------------------- */
/* Timeout-aware Fetch Helper                                                 */
/* -------------------------------------------------------------------------- */
async function fetchWithTimeout(url, options = {}, timeoutMs = DEFAULT_TIMEOUT_MS) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    return await fetch(url, { ...options, signal: controller.signal });
  } finally {
    clearTimeout(timer);
  }
}

/* -------------------------------------------------------------------------- */
/* Provider Adapters (Solapi / NHN Cloud / Aligo / Dry-Run)                   */
/* -------------------------------------------------------------------------- */
class DryRunAdapter {
  constructor() {
    this.name = 'dry-run';
  }

  async sendAlimtalk({ to, templateCode, renderedText }) {
    await new Promise((r) => setTimeout(r, 40));
    return {
      ok: true,
      provider: this.name,
      status: 'DRY_RUN_OK',
      messageId: `dry_${crypto.randomBytes(6).toString('hex')}`,
      raw: { simulated: true, to: maskPhone(to), templateCode, length: renderedText.length },
    };
  }

  async sendSmsFallback({ to, text }) {
    return {
      ok: true,
      provider: `${this.name}-sms`,
      status: 'FALLBACK_SMS',
      messageId: `dry_sms_${crypto.randomBytes(5).toString('hex')}`,
      raw: { simulated: true, to: maskPhone(to), length: text.length },
    };
  }
}

class SolapiAdapter {
  constructor({ apiKey, apiSecret, pfId, senderNo }) {
    this.name = 'solapi';
    this.apiKey = apiKey;
    this.apiSecret = apiSecret;
    this.pfId = pfId;
    this.senderNo = senderNo;
  }

  _authHeader() {
    const date = new Date().toISOString();
    const salt = crypto.randomBytes(16).toString('hex');
    const signature = crypto
      .createHmac('sha256', this.apiSecret)
      .update(date + salt)
      .digest('hex');
    return `HMAC-SHA256 apiKey=${this.apiKey}, date=${date}, salt=${salt}, signature=${signature}`;
  }

  async sendAlimtalk({ to, templateCode, vars, buttons }) {
    const payload = {
      messages: [
        {
          to: String(to).replace(/\D/g, ''),
          from: String(this.senderNo || '').replace(/\D/g, ''),
          type: 'ATA',
          kakaoOptions: {
            pfId: this.pfId,
            templateId: templateCode,
            variables: Object.fromEntries(
              Object.entries(vars || {}).map(([k, v]) => [`#{${k}}`, String(v)])
            ),
            buttons: buttons || [],
            disableSms: true, // SMS fallback handled explicitly by orchestrator
          },
        },
      ],
    };
    const res = await fetchWithTimeout('https://api.solapi.com/messages/v4/send-many/detail', {
      method: 'POST',
      headers: {
        Authorization: this._authHeader(),
        'Content-Type': 'application/json',
      },
      body: JSON.stringify(payload),
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) {
      throw new Error(`SOLAPI_HTTP_${res.status}: ${data.errorMessage || data.message || 'Send failed'}`);
    }
    return {
      ok: true,
      provider: this.name,
      status: 'SENT',
      messageId: data.groupInfo?.groupId || data.messageList?.[0]?.messageId || 'solapi_ok',
      raw: scrubSensitive(data),
    };
  }

  async sendSmsFallback({ to, text }) {
    const payload = {
      messages: [
        {
          to: String(to).replace(/\D/g, ''),
          from: String(this.senderNo || '').replace(/\D/g, ''),
          type: Buffer.byteLength(text, 'utf8') > 90 ? 'LMS' : 'SMS',
          text,
        },
      ],
    };
    const res = await fetchWithTimeout('https://api.solapi.com/messages/v4/send-many/detail', {
      method: 'POST',
      headers: {
        Authorization: this._authHeader(),
        'Content-Type': 'application/json',
      },
      body: JSON.stringify(payload),
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) throw new Error(`SOLAPI_SMS_HTTP_${res.status}`);
    return {
      ok: true,
      provider: `${this.name}-sms`,
      status: 'FALLBACK_SMS',
      messageId: data.groupInfo?.groupId || 'solapi_sms_ok',
      raw: scrubSensitive(data),
    };
  }
}

class NhnCloudAdapter {
  constructor({ appKey, secretKey, senderKey, smsSendNo }) {
    this.name = 'nhncloud';
    this.appKey = appKey;
    this.secretKey = secretKey;
    this.senderKey = senderKey;
    this.smsSendNo = smsSendNo;
  }

  async sendAlimtalk({ to, templateCode, vars }) {
    const url = `https://api-alimtalk.cloud.toast.com/alimtalk/v2.3/appkeys/${this.appKey}/messages`;
    const payload = {
      senderKey: this.senderKey,
      templateCode,
      recipientList: [
        {
          recipientNo: String(to).replace(/\D/g, ''),
          templateParameter: Object.fromEntries(
            Object.entries(vars || {}).map(([k, v]) => [k, String(v)])
          ),
          resendParameter: {
            isResend: false, // explicit fallback hook managed by orchestrator
            resendSendNo: this.smsSendNo,
          },
        },
      ],
    };
    const res = await fetchWithTimeout(url, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json;charset=UTF-8',
        'X-Secret-Key': this.secretKey,
      },
      body: JSON.stringify(payload),
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok || data.header?.isSuccessful === false) {
      throw new Error(`NHN_ERROR: ${data.header?.resultMessage || res.status}`);
    }
    return {
      ok: true,
      provider: this.name,
      status: 'SENT',
      messageId: data.message?.requestId || 'nhn_ok',
      raw: scrubSensitive(data),
    };
  }

  async sendSmsFallback({ to, text }) {
    const url = `https://api-alimtalk.cloud.toast.com/alimtalk/v2.3/appkeys/${this.appKey}/messages`;
    const res = await fetchWithTimeout(url, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json;charset=UTF-8',
        'X-Secret-Key': this.secretKey,
      },
      body: JSON.stringify({
        senderKey: this.senderKey,
        templateCode: process.env.NHN_FALLBACK_TEMPLATE_CODE || '',
        recipientList: [
          {
            recipientNo: String(to).replace(/\D/g, ''),
            resendParameter: {
              isResend: true,
              resendType: Buffer.byteLength(text, 'utf8') > 90 ? 'LMS' : 'SMS',
              resendContent: text,
              resendSendNo: this.smsSendNo,
            },
          },
        ],
      }),
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) throw new Error(`NHN_SMS_HTTP_${res.status}`);
    return {
      ok: true,
      provider: `${this.name}-sms`,
      status: 'FALLBACK_SMS',
      messageId: data.message?.requestId || 'nhn_sms_ok',
      raw: scrubSensitive(data),
    };
  }
}

class AligoAdapter {
  constructor({ apiKey, userId, senderKey, senderNo }) {
    this.name = 'aligo';
    this.apiKey = apiKey;
    this.userId = userId;
    this.senderKey = senderKey;
    this.senderNo = senderNo;
  }

  async sendAlimtalk({ to, templateCode, renderedText, title }) {
    const form = new URLSearchParams();
    form.set('apikey', this.apiKey);
    form.set('userid', this.userId);
    form.set('senderkey', this.senderKey);
    form.set('tpl_code', templateCode);
    form.set('sender', String(this.senderNo || '').replace(/\D/g, ''));
    form.set('receiver_1', String(to).replace(/\D/g, ''));
    form.set('subject_1', title || 'POSCO-M JISU 알림');
    form.set('message_1', renderedText);
    form.set('failover', 'N');

    const res = await fetchWithTimeout('https://kakaoapi.aligo.in/akv10/alimtalk/send/', {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded;charset=UTF-8' },
      body: form.toString(),
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok || Number(data.code) !== 0) {
      throw new Error(`ALIGO_ERROR: ${data.message || res.status}`);
    }
    return {
      ok: true,
      provider: this.name,
      status: 'SENT',
      messageId: String(data.info?.mid || 'aligo_ok'),
      raw: scrubSensitive(data),
    };
  }

  async sendSmsFallback({ to, text }) {
    const form = new URLSearchParams();
    form.set('key', this.apiKey);
    form.set('user_id', this.userId);
    form.set('sender', String(this.senderNo || '').replace(/\D/g, ''));
    form.set('receiver', String(to).replace(/\D/g, ''));
    form.set('msg', text);
    const res = await fetchWithTimeout('https://apis.aligo.in/send/', {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded;charset=UTF-8' },
      body: form.toString(),
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok || Number(data.result_code) < 0) throw new Error(`ALIGO_SMS_ERROR: ${data.message || res.status}`);
    return {
      ok: true,
      provider: `${this.name}-sms`,
      status: 'FALLBACK_SMS',
      messageId: String(data.msg_id || 'aligo_sms_ok'),
      raw: scrubSensitive(data),
    };
  }
}

/**
 * 무료 원칙(Dry-Run 기본): KAKAO_DRY_RUN 을 'false' 로 명시하지 않으면(미설정·true·그 밖의 값) 항상 Dry-Run.
 */
function isDryRunEnv() {
  return String(process.env.KAKAO_DRY_RUN == null ? '' : process.env.KAKAO_DRY_RUN).trim().toLowerCase() !== 'false';
}

function hasProviderCredentials(provider) {
  const p = String(provider || '').toLowerCase();
  if (p === 'solapi') return !!(process.env.SOLAPI_API_KEY && process.env.SOLAPI_API_SECRET && process.env.SOLAPI_PF_ID);
  if (p === 'nhncloud') return !!(process.env.NHN_APP_KEY && process.env.NHN_SECRET_KEY && process.env.NHN_SENDER_KEY);
  if (p === 'aligo') return !!(process.env.ALIGO_API_KEY && process.env.ALIGO_USER_ID && process.env.ALIGO_SENDER_KEY);
  return false;
}

/**
 * Factory: selects provider based on env vars; safely defaults to DryRunAdapter when keys are absent.
 */
function resolveAdapter(preferredProvider = process.env.KAKAO_PROVIDER || 'solapi', forceDryRun = false) {
  if (forceDryRun || isDryRunEnv()) {
    return new DryRunAdapter();
  }
  const provider = String(preferredProvider).toLowerCase();

  if (provider === 'solapi' && hasProviderCredentials('solapi')) {
    return new SolapiAdapter({
      apiKey: process.env.SOLAPI_API_KEY,
      apiSecret: process.env.SOLAPI_API_SECRET,
      pfId: process.env.SOLAPI_PF_ID,
      senderNo: process.env.SOLAPI_SENDER_NO,
    });
  }
  if (provider === 'nhncloud' && hasProviderCredentials('nhncloud')) {
    return new NhnCloudAdapter({
      appKey: process.env.NHN_APP_KEY,
      secretKey: process.env.NHN_SECRET_KEY,
      senderKey: process.env.NHN_SENDER_KEY,
      smsSendNo: process.env.NHN_SMS_SEND_NO,
    });
  }
  if (provider === 'aligo' && hasProviderCredentials('aligo')) {
    return new AligoAdapter({
      apiKey: process.env.ALIGO_API_KEY,
      userId: process.env.ALIGO_USER_ID,
      senderKey: process.env.ALIGO_SENDER_KEY,
      senderNo: process.env.ALIGO_SENDER_NO,
    });
  }
  // Safe fallback when credentials are missing
  return new DryRunAdapter();
}

/* -------------------------------------------------------------------------- */
/* Auth & RBAC Verification                                                   */
/* -------------------------------------------------------------------------- */
async function authenticateRequest(req) {
  const secretHeader = req.headers['x-jisu-secret'];
  const serverSecret = process.env.JISU_NOTIFY_SECRET;
  if (secretHeader && serverSecret && safeCompareSecret(secretHeader, serverSecret)) {
    return { ok: true, uid: 'system-secret', role: 'system' };
  }

  const authHeader = req.headers.authorization || '';
  const match = authHeader.match(/^Bearer\s+(.+)$/i);
  if (!match) {
    return { ok: false, status: 401, error: 'MISSING_AUTH' };
  }
  try {
    const decoded = await verifyIdToken(match[1]);
    const role = decoded.role || null;
    if (!isAuthorizedRole(role, ['admin', 'dev', 'system'])) {
      return { ok: false, status: 403, error: 'INSUFFICIENT_ROLE' };
    }
    /* M-6 과 같이: 사용 중지·권한 회수(validSince) 확인 — 서비스 계정이 있을 때만 */
    try {
      const st = await checkTokenAccount(decoded);
      if (st.disabled) return { ok: false, status: 403, error: 'ACCOUNT_DISABLED' };
      if (st.stale) return { ok: false, status: 403, error: 'TOKEN_STALE' };
    } catch (e) {
      if (!/service account not configured/i.test(String(e && e.message))) {
        return { ok: false, status: 502, error: 'ACCOUNT_CHECK_FAILED' };
      }
    }
    return { ok: true, uid: decoded.uid || decoded.sub || '', role };
  } catch (err) {
    return { ok: false, status: 401, error: 'INVALID_TOKEN' };
  }
}

/* -------------------------------------------------------------------------- */
/* Main Dispatch Orchestrator                                                 */
/* -------------------------------------------------------------------------- */
async function dispatchWithRetry(adapter, payload, { maxRetries = DEFAULT_MAX_RETRIES, enableSmsFallback = true } = {}) {
  const startedAt = Date.now();
  let lastError = null;
  let attempts = 0;

  for (let i = 1; i <= maxRetries + 1; i += 1) {
    attempts = i;
    try {
      const result = await adapter.sendAlimtalk(payload);
      return { ...result, attempts, latencyMs: Date.now() - startedAt, error: null };
    } catch (err) {
      lastError = err.message || String(err);
      if (i <= maxRetries) {
        const delay = calcBackoffDelayMs(i, 400, 4000, 0.2);
        await new Promise((r) => setTimeout(r, delay));
      }
    }
  }

  // SMS Fallback Hook
  if (enableSmsFallback) {
    try {
      const fb = await adapter.sendSmsFallback({ to: payload.to, text: payload.renderedText });
      return {
        ...fb,
        attempts,
        latencyMs: Date.now() - startedAt,
        error: `PRIMARY_FAILED: ${lastError}`,
      };
    } catch (fbErr) {
      lastError = `${lastError} | SMS_FALLBACK_FAILED: ${fbErr.message}`;
    }
  }

  return {
    ok: false,
    provider: adapter.name,
    status: 'FAILED',
    messageId: null,
    attempts,
    latencyMs: Date.now() - startedAt,
    error: lastError,
  };
}

async function writeNotifyLog(tok, logEntry) {
  if (!tok) return `mem_${crypto.randomBytes(5).toString('hex')}`;
  try {
    const res = await rtdbPost('jisu/notify_logs', logEntry, tok);
    return (res && res.name) ? res.name : `log_${crypto.randomBytes(5).toString('hex')}`;
  } catch (err) {
    console.warn('[kakao-notify] notify_logs write skipped:', err.message);
    return `mem_${crypto.randomBytes(5).toString('hex')}`;
  }
}

/* -------------------------------------------------------------------------- */
/* Vercel Serverless Handler                                                  */
/* -------------------------------------------------------------------------- */
async function handler(req, res) {
  setCors(req, res);
  if (req.method === 'OPTIONS') return res.status(204).end();
  if (req.method !== 'POST') {
    res.setHeader('Allow', 'POST');
    return res.status(405).json({ ok: false, error: 'METHOD_NOT_ALLOWED' });
  }

  const authResult = await authenticateRequest(req);
  if (!authResult.ok) {
    return res.status(authResult.status).json({ ok: false, error: authResult.error });
  }

  let body = req.body;
  if (typeof body === 'string') {
    try { body = JSON.parse(body); } catch (_) { body = {}; }
  }
  body = body && typeof body === 'object' ? body : {};
  const {
    templateKey,
    zone = 'ALL',
    refId = '',
    vars = {},
    recipients = [],
    dryRun = false,
    provider,
    cooldownMin,
    enableSmsFallback = true,
  } = body;

  const tpl = ALIMTALK_TEMPLATES[templateKey];
  if (!tpl) {
    return res.status(400).json({ ok: false, error: `INVALID_TEMPLATE_KEY: ${templateKey}` });
  }
  if (!Array.isArray(recipients) || recipients.length === 0) {
    return res.status(400).json({ ok: false, error: 'NO_RECIPIENTS' });
  }
  const cleanRecipients = recipients
    .map((r) => ({ phone: typeof r === 'string' ? r : (r && r.phone), group: typeof r === 'string' ? 'direct' : ((r && r.group) || 'direct') }))
    .filter((r) => r.phone != null && String(r.phone).replace(/\D/g, '').length >= 7);
  if (cleanRecipients.length === 0) {
    return res.status(400).json({ ok: false, error: 'INVALID_RECIPIENTS' });
  }

  let rendered;
  try {
    rendered = renderTemplate(templateKey, vars);
  } catch (err) {
    return res.status(400).json({ ok: false, error: err.message });
  }
  if (!rendered.valid) {
    return res.status(400).json({ ok: false, error: 'MISSING_TEMPLATE_VARS', missingVars: rendered.missingVars });
  }

  const tok = await dbReady();
  const nowMs = Date.now();
  const idempotencyKey = body.idempotencyKey || buildIdempotencyKey({
    triggerType: tpl.trigger,
    zone,
    refId,
    timeBucket: Math.floor(nowMs / (5 * 60 * 1000)), // 5-min bucket
  });

  // Load config (quiet hours, template override code) if DB is connected
  let cfg = {};
  if (tok) {
    try {
      const c = await rtdbGet('jisu/kakao_config', tok);
      cfg = (c && typeof c === 'object') ? c : {};
    } catch (err) {
      console.warn('[kakao-notify] kakao_config read skipped:', err.message);
    }
  }

  const effectiveCooldownMin = cooldownMin != null ? cooldownMin : ((cfg.cooldowns && cfg.cooldowns[tpl.trigger]) != null ? cfg.cooldowns[tpl.trigger] : tpl.defaultCooldownMin);
  const effectiveTemplateCode = (cfg.templateCodes && cfg.templateCodes[templateKey]) || rendered.templateCode;
  const effectiveProvider = provider || cfg.provider || process.env.KAKAO_PROVIDER || 'solapi';

  /* Dry-Run 강제: body.dryRun=true 또는 KAKAO_DRY_RUN 미설정/true 또는 공급자 키 없음 */
  const dryRunEffective = dryRun === true || isDryRunEnv() || !hasProviderCredentials(effectiveProvider);

  // Quiet Hours guard (실발송일 때만; P0 은 isQuietHours 가 우회)
  if (!dryRunEffective && isQuietHours(nowMs, cfg.quietHours, tpl.severity)) {
    const logId = await writeNotifyLog(tok, {
      ts: nowMs,
      templateKey,
      templateCode: effectiveTemplateCode,
      trigger: tpl.trigger,
      zone,
      recipientCount: cleanRecipients.length,
      status: 'BLOCKED_QUIET_HOURS',
      idempotencyKey,
      actorUid: authResult.uid,
    });
    return res.status(200).json({ ok: true, skipped: true, reason: 'QUIET_HOURS', logId });
  }

  // Idempotency guard (실발송일 때만)
  if (tok && !dryRunEffective) {
    try {
      const existing = await rtdbGet(`jisu/notify_idem/${idempotencyKey}`, tok);
      if (existing != null) {
        return res.status(200).json({ ok: true, skipped: true, reason: 'DUPLICATE_IDEMPOTENCY', idempotencyKey });
      }
    } catch (_) { /* 읽기 실패는 발송을 막지 않는다 */ }
  }

  // Zone + Trigger cooldown guard (실발송일 때만)
  const cdKey = buildCooldownKey(tpl.trigger, zone);
  if (tok && !dryRunEffective) {
    try {
      const lastSentAt = await rtdbGet(`jisu/notify_cooldowns/${cdKey}`, tok);
      const cd = checkCooldown(lastSentAt, effectiveCooldownMin, nowMs);
      if (cd.blocked) {
        const logId = await writeNotifyLog(tok, {
          ts: nowMs,
          templateKey,
          templateCode: effectiveTemplateCode,
          trigger: tpl.trigger,
          zone,
          recipientCount: cleanRecipients.length,
          status: 'BLOCKED_COOLDOWN',
          remainingSec: cd.remainingSec,
          idempotencyKey,
          actorUid: authResult.uid,
        });
        return res.status(200).json({ ok: true, skipped: true, reason: 'COOLDOWN_ACTIVE', remainingSec: cd.remainingSec, logId });
      }
    } catch (_) { /* 읽기 실패는 발송을 막지 않는다 */ }
  }

  const adapter = resolveAdapter(effectiveProvider, dryRunEffective);
  const results = [];

  for (const r of cleanRecipients) {
    const dispatchRes = await dispatchWithRetry(
      adapter,
      {
        to: r.phone,
        templateCode: effectiveTemplateCode,
        title: rendered.title,
        vars,
        renderedText: rendered.renderedText,
        buttons: tpl.buttons,
      },
      { maxRetries: adapter.name === 'dry-run' ? 0 : DEFAULT_MAX_RETRIES, enableSmsFallback: adapter.name !== 'dry-run' && enableSmsFallback }
    );

    const logEntry = {
      ts: Date.now(),
      templateKey,
      templateCode: effectiveTemplateCode,
      trigger: tpl.trigger,
      severity: tpl.severity,
      zone,
      recipientMasked: maskPhone(String(r.phone)),
      recipientGroup: r.group,
      provider: dispatchRes.provider,
      status: dispatchRes.status,
      messageId: dispatchRes.messageId,
      attempts: dispatchRes.attempts,
      latencyMs: dispatchRes.latencyMs,
      error: dispatchRes.error,
      idempotencyKey,
      actorUid: authResult.uid,
      dryRun: adapter.name === 'dry-run',
    };
    const logId = await writeNotifyLog(tok, logEntry);
    results.push({ logId, ...logEntry });
  }

  if (tok && !dryRunEffective) {
    try {
      await rtdbPut(`jisu/notify_idem/${idempotencyKey}`, nowMs, tok);
      await rtdbPut(`jisu/notify_cooldowns/${cdKey}`, nowMs, tok);
    } catch (err) {
      console.warn('[kakao-notify] idem/cooldown write skipped:', err.message);
    }
  }

  const anySuccess = results.some((x) => x.status === 'SENT' || x.status === 'DRY_RUN_OK' || x.status === 'FALLBACK_SMS');
  return res.status(anySuccess ? 200 : 502).json({
    ok: anySuccess,
    provider: adapter.name,
    dryRun: adapter.name === 'dry-run',
    idempotencyKey,
    results,
  });
}

module.exports = handler;
module.exports.resolveAdapter = resolveAdapter;
module.exports.dispatchWithRetry = dispatchWithRetry;
module.exports.DryRunAdapter = DryRunAdapter;
module.exports.isDryRunEnv = isDryRunEnv;
module.exports.hasProviderCredentials = hasProviderCredentials;
module.exports.authenticateRequest = authenticateRequest;
