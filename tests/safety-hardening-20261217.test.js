// 실행: node --test tests/safety-hardening-20261217.test.js
// 2026-12-17 수뽕 님 — 안전한 보완 2건 검증(빌드 꼬리표 202612161040 유지, 운영 DB·푸시·ntfy 무접촉).
//   ① api/mail-bridge.js — `!KEYS[key]` → hasOwnProperty.call(KEYS, key) : 'constructor'·'toString'·'__proto__'
//      같은 프로토타입 키로 허용 목록을 우회하던 구멍을 막는다(정상 키 3개는 그대로 통과).
//   ② JISU/sw.js tellAdminClients — 다른 출처(origin) 창에는 postMessage 를 보내지 않는다.
//   ③ JISU/sw.js openPhotoInClient 일반 알림 — 지금 창의 pathname+search 가 알림 주소와 다르면
//      focus 만 하지 않고 navigate 로 그 화면을 연다(같으면 예전처럼 focus 만).
const fs = require('fs');
const path = require('path');
const vm = require('vm');
const assert = require('assert/strict');
const { test } = require('node:test');

const ROOT = path.join(__dirname, '..');
const SW = fs.readFileSync(path.join(ROOT, 'JISU', 'sw.js'), 'utf8');
const MB_SRC = fs.readFileSync(path.join(ROOT, 'api', 'mail-bridge.js'), 'utf8');

/* ───────── ① mail-bridge 프로토타입 키 차단 ───────── */
const mb = require('../api/mail-bridge');

test('① mail-bridge — 프로토타입 키(constructor·toString·__proto__)는 bad_key 로 막고, 허용 3키만 통과한다', async () => {
  const prev = process.env.JISU_PUSH_AUTH_TOKEN;
  process.env.JISU_PUSH_AUTH_TOKEN = 'test-token-20261217';
  try {
    const call = key => mb.mailBridge({ token: 'test-token-20261217', op: 'get', key }, { fetchImpl: () => { throw new Error('네트워크를 부르면 안 된다'); } });
    for (const key of ['constructor', 'toString', '__proto__', 'hasOwnProperty', 'valueOf', 'isPrototypeOf', '']) {
      await assert.rejects(call(key), e => e && e.status === 400 && e.message === 'bad_key',
        key + ' 가 bad_key 로 막히지 않았다: ' + key);
    }
    /* 허용 키는 키 검사를 통과해 다음 단계(서비스 계정 없음 → 503)로 간다 = 키 게이트를 통과했다는 뜻 */
    const savedSa = process.env.FIREBASE_SERVICE_ACCOUNT_JSON;
    delete process.env.FIREBASE_SERVICE_ACCOUNT_JSON;
    try {
      for (const key of ['jisu-commands-v1', 'jisu-schedule-v1', 'jisu-memos-v1']) {
        await assert.rejects(call(key), e => e && e.status === 503 && e.message === 'service_account_not_configured',
          key + ' 가 허용 키로 통과하지 못했다');
      }
    } finally {
      if (savedSa !== undefined) process.env.FIREBASE_SERVICE_ACCOUNT_JSON = savedSa;
    }
    /* 소스에도 옛 검사가 남아 있지 않다 */
    assert.equal(MB_SRC.indexOf('if (!KEYS[key])'), -1, '옛 프로토타입 통과 검사(!KEYS[key])가 남아 있다');
    assert.match(MB_SRC, /if \(!Object\.prototype\.hasOwnProperty\.call\(KEYS, key\)\) throw httpErr\(400, 'bad_key'\);/,
      '소유 키 검사가 없다');
    /* 나머지 동작(토큰·크기·ETag 조건부 쓰기)은 그대로 */
    assert.match(MB_SRC, /if \(!sameToken\(body\.token, expected\)\) throw httpErr\(401, 'invalid_token'\);/);
    assert.match(MB_SRC, /if \(body\.etag\) headers\['if-match'\] = String\(body\.etag\);/);
    assert.match(MB_SRC, /if \(v\.v\.length > MAX_V\) throw httpErr\(400, 'too_large'\);/);
  } finally {
    if (prev === undefined) delete process.env.JISU_PUSH_AUTH_TOKEN;
    else process.env.JISU_PUSH_AUTH_TOKEN = prev;
  }
});

/* ───────── ②③ 서비스워커 ───────── */
/* 실제 MessageChannel 은 열린 포트가 이벤트 루프를 붙잡아 테스트가 끝나지 않는다.
   여기서는 '응답을 못 받은 상태'(= 예전 화면)를 그대로 재현하면 충분하므로 닫을 수 있는 가짜를 쓴다. */
class FakeMessageChannel {
  constructor() {
    this.port1 = { onmessage: null, close() { }, postMessage() { } };
    this.port2 = { close() { }, postMessage() { } };
  }
}

function runSw(opts) {
  opts = opts || {};
  const listeners = {};
  const waitUntils = [];
  const opened = [];
  const focused = [];
  const navigated = [];
  const posts = [];
  const navigator = { clearAppBadge: () => Promise.resolve(), setAppBadge: () => Promise.resolve() };
  const fakeClients = {
    matchAll: () => Promise.resolve((opts.clients || []).map(c => ({
      url: c.url,
      focus: () => { focused.push(c.url); return Promise.resolve(); },
      navigate: u => { navigated.push(u); return Promise.resolve(); },
      postMessage: m => { posts.push({ to: c.url, m }); }
    }))),
    openWindow: u => { opened.push(u); return Promise.resolve(); },
    claim: () => Promise.resolve()
  };
  const self = {
    location: { origin: 'https://coarfamily-cyber.github.io' },
    clients: fakeClients,
    registration: { showNotification: () => Promise.resolve() },
    addEventListener: (t, f) => { listeners[t] = f; },
    skipWaiting: () => Promise.resolve()
  };
  const sandbox = vm.createContext({
    self, navigator, console, URL, Promise, setTimeout, MessageChannel: FakeMessageChannel, JSON, Object, Array, String,
    Number, Math, Date, RegExp, Error, isNaN, parseInt, encodeURIComponent, decodeURIComponent
  });
  vm.runInContext(SW, sandbox);
  return { listeners, waitUntils, opened, focused, navigated, posts };
}

async function clickNotification(url, clients) {
  const r = runSw({ clients });
  assert.equal(typeof r.listeners.notificationclick, 'function', 'notificationclick 리스너가 없다');
  r.listeners.notificationclick({
    notification: { close: () => { }, data: { url } },
    waitUntil: p => { r.waitUntils.push(p); }
  });
  await Promise.all(r.waitUntils);
  await new Promise(res => setTimeout(res, 1000));   /* openPhotoInClient 내부 900ms 폴백 대기 */
  return r;
}

test('② tellAdminClients — 같은 출처(/POSCO-M/JISU/) 창에만 통화 알림을 보낸다', async () => {
  const r = runSw({ clients: [
    { url: 'https://evil.example/POSCO-M/JISU/' },
    { url: 'https://coarfamily-cyber.github.io/POSCO-M/JISU/' },
    { url: 'https://coarfamily-cyber.github.io/POSCO-M/JISU/?zone=outbound' },
    { url: 'https://coarfamily-cyber.github.io/POSCO-M/JISU/admin.html' }
  ] });
  assert.equal(typeof r.listeners.push, 'function', 'push 리스너가 없다');
  r.listeners.push({
    data: { json: () => ({ title: '통화', body: '비서실장 통화', tag: 'jisu-chief-call', chiefCall: true, url: '/POSCO-M/JISU/' }) },
    waitUntil: p => { r.waitUntils.push(p); }
  });
  await Promise.all(r.waitUntils);
  const to = r.posts.map(p => p.to);
  assert.equal(to.indexOf('https://evil.example/POSCO-M/JISU/'), -1, '다른 출처 창에 메시지를 보냈다');
  assert.ok(to.indexOf('https://coarfamily-cyber.github.io/POSCO-M/JISU/') >= 0, '같은 출처 관리자 창에 보내지 않았다');
  assert.equal(to.indexOf('https://coarfamily-cyber.github.io/POSCO-M/JISU/?zone=outbound'), -1, '구역 작업자 창에 보냈다');
  assert.equal(to.indexOf('https://coarfamily-cyber.github.io/POSCO-M/JISU/admin.html'), -1, '관리자 승인 탭에 보냈다');
  assert.match(SW, /if \(cu\.origin !== self\.location\.origin\) continue;/,
    'tellAdminClients 에 출처 검증이 없다');
});

test('③ openPhotoInClient 일반 알림 — 지금 창과 알림 주소의 pathname+search 가 다르면 navigate 로 연다', async () => {
  /* 같은 화면(?zone 없는 대시보드)이면 예전처럼 focus 만 */
  const same = await clickNotification('/POSCO-M/JISU/', [{ url: 'https://coarfamily-cyber.github.io/POSCO-M/JISU/' }]);
  assert.equal(same.focused.length, 1, '열린 창을 앞으로 가져오지 않았다');
  assert.equal(same.navigated.length, 0, '같은 화면인데 이동시켰다: ' + same.navigated.join(','));
  assert.equal(same.opened.length, 0, '열린 창이 있는데 새 창을 열었다');

  /* 다른 화면(같은 출처·같은 폴더, 쿼리만 다름)이면 그 주소로 이동 */
  const moved = await clickNotification('/POSCO-M/JISU/?openUi=1', [{ url: 'https://coarfamily-cyber.github.io/POSCO-M/JISU/' }]);
  assert.equal(moved.focused.length, 1, '이동 전에 창을 앞으로 가져오지 않았다');
  assert.deepEqual(moved.navigated, ['https://coarfamily-cyber.github.io/POSCO-M/JISU/?openUi=1'],
    '다른 화면인데 navigate 하지 않았다: ' + JSON.stringify(moved.navigated));
  assert.equal(moved.opened.length, 0, '이동했는데 새 창을 또 열었다');

  /* 사진 알림 분기(MessageChannel 응답 없음 → 900ms 뒤 이동)는 그대로 */
  const photo = await clickNotification('/POSCO-M/JISU/?openPhoto=outbound:p1', [{ url: 'https://coarfamily-cyber.github.io/POSCO-M/JISU/' }]);
  assert.equal(photo.posts.length, 1, '사진 메시지를 보내지 않았다');
  assert.equal(photo.posts[0].m.type, 'JISU_OPEN_PHOTO', '사진 메시지 형식이 바뀌었다');
  assert.deepEqual(photo.navigated, ['https://coarfamily-cyber.github.io/POSCO-M/JISU/?openPhoto=outbound:p1'],
    '사진 알림 폴백 이동이 사라졌다');
});
