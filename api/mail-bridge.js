// 지메일 자동 등록 다리(Google Apps Script) 전용 DB 통로 (2026-12-12)
//   · DB 규칙이 잠긴 뒤(auth 필요) 다리 스크립트의 인증 없는 RTDB 직접 접근이
//     401 로 막혀 메일 자동 등록이 실패했다. 규칙을 열지 않고, 서버가
//     서비스 계정 토큰으로 대신 읽고 쓰는 통로를 둔다.
//   · 인증: 푸시 서버 토큰과 같은 JISU_PUSH_AUTH_TOKEN 을 본문 token 으로 받는다.
//     환경변수가 비어 있으면 아무것도 하지 않는다(503, fail-closed).
//   · 허용 키: jisu/state 아래 금일작업·달력 예약·특이사항 3개만.
//     값 형식 {by,t,v} 와 크기 상한을 검사한다.
//   · ETag 조건부 쓰기(if-match)를 그대로 전달해 대시보드와 동시 저장해도
//     서로 덮어쓰지 않는다. 충돌(412)은 {ok:false, conflict:true} 로 알린다.
//
// 요청: { token, op:'get'|'put', key, value?, etag? }
const crypto = require('crypto');
const { dbUrl, dbAccessToken, httpErr } = require('../lib/jisu-auth');

const KEYS = {
  'jisu-commands-v1': 1,   // 금일작업
  'jisu-schedule-v1': 1,   // 달력 예약
  'jisu-memos-v1': 1       // 특이사항
};
const MAX_V = 2000000;

function sameToken(a, b) {
  const x = Buffer.from(String(a || ''), 'utf8');
  const y = Buffer.from(String(b || ''), 'utf8');
  if (!x.length || x.length !== y.length) return false;
  try { return crypto.timingSafeEqual(x, y); } catch (_) { return false; }
}

async function mailBridge(body, opts) {
  body = body || {};
  const expected = String(process.env.JISU_PUSH_AUTH_TOKEN || '').trim();
  if (!expected) throw httpErr(503, 'bridge_token_not_configured');
  if (!sameToken(body.token, expected)) throw httpErr(401, 'invalid_token');

  const key = String(body.key || '');
  /* 2026-12-17 보안 보완 — `!KEYS[key]` 는 'constructor'·'toString'·'__proto__' 같은
     프로토타입 키에서 참이 되어 bad_key 검사를 통과했다. 소유 키만 허용한다. */
  if (!Object.prototype.hasOwnProperty.call(KEYS, key)) throw httpErr(400, 'bad_key');

  const fetchImpl = (opts && opts.fetchImpl) || fetch;
  const tok = await dbAccessToken(opts);
  if (!tok) throw httpErr(503, 'service_account_not_configured');
  const url = dbUrl() + '/jisu/state/' + key + '.json';
  const auth = { Authorization: 'Bearer ' + tok };

  if (body.op === 'get') {
    const r = await fetchImpl(url, { headers: Object.assign({ 'X-Firebase-ETag': 'true' }, auth) });
    const j = await r.json().catch(function () { return null; });
    if (!r.ok) throw httpErr(502, 'db read failed');
    let etag = '';
    try { etag = (r.headers && r.headers.get && r.headers.get('etag')) || ''; } catch (_) { etag = ''; }
    return { ok: true, value: j, etag: String(etag || '') };
  }

  if (body.op === 'put') {
    /* 2026-12-23 C-06 — ETag 없는 PUT 은 if-match 없이 저장돼 다른 기기의 최신 기록을 무조건 덮어쓴다.
       빈 ETag 쓰기는 여기서 막고, 읽기 시 받은 ETag 로만 조건부 저장한다. */
    const etag = String(body.etag || '').trim();
    if (!etag) throw httpErr(400, 'etag_required');
    const v = body.value;
    if (!v || typeof v !== 'object' || typeof v.v !== 'string' || typeof v.t !== 'number') {
      throw httpErr(400, 'bad_value');
    }
    if (v.v.length > MAX_V) throw httpErr(400, 'too_large');
    const headers = Object.assign({ 'Content-Type': 'application/json' }, auth);
    headers['if-match'] = etag;
    const r = await fetchImpl(url, { method: 'PUT', headers: headers, body: JSON.stringify(v) });
    if (r.status === 412) return { ok: false, conflict: true };
    if (!r.ok) throw httpErr(502, 'db write failed');
    return { ok: true };
  }

  throw httpErr(400, 'bad_op');
}

module.exports = async function handler(req, res) {
  if (req.method !== 'POST') return res.status(405).json({ ok: false, error: 'Method not allowed' });
  let body = req.body;
  if (typeof body === 'string') { try { body = JSON.parse(body); } catch (_) { body = {}; } }
  body = body || {};
  try {
    return res.status(200).json(await mailBridge(body));
  } catch (e) {
    const status = e.status || 500;
    return res.status(status).json({ ok: false, error: status === 500 ? 'server_error' : e.message });
  }
};
module.exports.mailBridge = mailBridge;
