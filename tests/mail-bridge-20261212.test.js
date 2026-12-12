// 실행: node --test tests/mail-bridge-20261212.test.js
// 지메일 자동 등록 다리 전용 DB 통로(api/mail-bridge) 인증·키 제한·ETag 전달 확인
const test = require('node:test');
const assert = require('node:assert/strict');
const crypto = require('node:crypto');

const pair = crypto.generateKeyPairSync('rsa', {
  modulusLength: 2048,
  publicKeyEncoding: { type: 'spki', format: 'pem' },
  privateKeyEncoding: { type: 'pkcs8', format: 'pem' }
});
process.env.FIREBASE_PROJECT_ID = 'posco-m-jisu';
process.env.FIREBASE_SERVICE_ACCOUNT_JSON = JSON.stringify({
  client_email: 'svc@posco-m-jisu.iam.gserviceaccount.com',
  private_key: pair.privateKey
});
process.env.JISU_PUSH_AUTH_TOKEN = 'bridge-secret';

const { mailBridge } = require('../api/mail-bridge');

let store = { 'jisu-commands-v1': { by: 'x', t: 1, v: '[{"id":"a"}]' } };
let etagSeq = 0;
function mockFetch(url, init) {
  url = String(url);
  const json = (o, st, headers) => new Response(JSON.stringify(o), {
    status: st || 200,
    headers: Object.assign({ 'content-type': 'application/json' }, headers || {})
  });
  if (url === 'https://oauth2.googleapis.com/token') return Promise.resolve(json({ access_token: 'sa-token', expires_in: 3600 }));
  const m = url.match(/\/jisu\/state\/(jisu-[a-z]+-v1)\.json$/);
  if (m) {
    const key = m[1];
    if (!init || !init.method || init.method === 'GET') {
      return Promise.resolve(json(store[key] || null, 200, { etag: '"etag-' + etagSeq + '"' }));
    }
    if (init.method === 'PUT') {
      const ifMatch = init.headers && init.headers['if-match'];
      if (ifMatch && ifMatch !== '"etag-' + etagSeq + '"') return Promise.resolve(json({ error: 'conflict' }, 412));
      store[key] = JSON.parse(init.body);
      etagSeq++;
      return Promise.resolve(json(store[key]));
    }
  }
  return Promise.resolve(new Response('x', { status: 404 }));
}
const opts = { fetchImpl: mockFetch };

test('토큰이 틀리면 401', async () => {
  await assert.rejects(mailBridge({ token: 'wrong', op: 'get', key: 'jisu-commands-v1' }, opts),
    (e) => e.status === 401);
});

test('허용되지 않은 키는 400', async () => {
  await assert.rejects(mailBridge({ token: 'bridge-secret', op: 'get', key: 'auth_users' }, opts),
    (e) => e.status === 400);
});

test('get: 값과 etag 반환', async () => {
  const out = await mailBridge({ token: 'bridge-secret', op: 'get', key: 'jisu-commands-v1' }, opts);
  assert.equal(out.ok, true);
  assert.equal(out.value.v, '[{"id":"a"}]');
  assert.match(out.etag, /^"etag-\d+"$/);
});

test('put: ETag 맞으면 저장, 틀리면 conflict', async () => {
  const g = await mailBridge({ token: 'bridge-secret', op: 'get', key: 'jisu-commands-v1' }, opts);
  const ok = await mailBridge({
    token: 'bridge-secret', op: 'put', key: 'jisu-commands-v1',
    value: { by: 'gmail-apps-script', t: 2, v: '[{"id":"a"},{"id":"b"}]' }, etag: g.etag
  }, opts);
  assert.equal(ok.ok, true);
  assert.equal(store['jisu-commands-v1'].v, '[{"id":"a"},{"id":"b"}]');

  const conflict = await mailBridge({
    token: 'bridge-secret', op: 'put', key: 'jisu-commands-v1',
    value: { by: 'gmail-apps-script', t: 3, v: '[]' }, etag: g.etag
  }, opts);
  assert.equal(conflict.ok, false);
  assert.equal(conflict.conflict, true);
});

test('put: 값 형식이 틀리면 400', async () => {
  await assert.rejects(mailBridge({
    token: 'bridge-secret', op: 'put', key: 'jisu-memos-v1', value: { v: 123, t: 1 }
  }, opts), (e) => e.status === 400);
});

test('토큰 환경변수가 없으면 503 (fail-closed)', async () => {
  const saved = process.env.JISU_PUSH_AUTH_TOKEN;
  delete process.env.JISU_PUSH_AUTH_TOKEN;
  try {
    await assert.rejects(mailBridge({ token: 'bridge-secret', op: 'get', key: 'jisu-commands-v1' }, opts),
      (e) => e.status === 503);
  } finally {
    process.env.JISU_PUSH_AUTH_TOKEN = saved;
  }
});
