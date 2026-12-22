// 보안 규칙 테스트 (Firebase 데이터베이스 에뮬레이터)
// 준비: npm i --no-save @firebase/rules-unit-testing@3 firebase@10.14.1 firebase-tools@13
// 실행: npx firebase emulators:exec --only database --project demo-jisu "node --test tests/rules/rules.test.js"
const nodeTest = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

/* 에뮬레이터(@firebase/rules-unit-testing + firebase emulators)가 없는 환경에서도
   `node --test` 가 이 파일을 '실패'로 세지 않게 한다 — 규칙을 실제로 평가할 수 없으면 건너뛴다. (2026-12-14)
   실제 평가는 아래 명령으로 한다:
     npm i --no-save @firebase/rules-unit-testing@3 firebase@10.14.1 firebase-tools@13
     npx firebase emulators:exec --only database --project demo-jisu "node --test tests/rules/rules.test.js" */
let rft = null;
try { rft = require('@firebase/rules-unit-testing'); } catch (_) { rft = null; }
const SKIP_MSG = 'Firebase 데이터베이스 에뮬레이터가 없어 건너뜁니다 (firebase emulators:exec --only database) — 규칙 내용 검사는 tests/session-token-20261211.test.js D-1 이 맡는다';
const NO_EMULATOR = !rft || !process.env.FIREBASE_DATABASE_EMULATOR_HOST;
const test = (name, fn) => nodeTest(name, NO_EMULATOR ? { skip: SKIP_MSG } : {}, fn);
test.before = NO_EMULATOR ? () => { } : nodeTest.before.bind(nodeTest);
test.after = NO_EMULATOR ? () => { } : nodeTest.after.bind(nodeTest);
test.beforeEach = NO_EMULATOR ? () => { } : nodeTest.beforeEach.bind(nodeTest);
const initializeTestEnvironment = (o) => rft.initializeTestEnvironment(o);
const assertSucceeds = (p) => rft.assertSucceeds(p);
const assertFails = (p) => rft.assertFails(p);

const rules = fs.readFileSync(path.join(__dirname, '..', '..', 'database.rules.json'), 'utf8');
const [host, port] = (process.env.FIREBASE_DATABASE_EMULATOR_HOST || '127.0.0.1:9000').split(':');
let env;
const item = (v) => ({ v: JSON.stringify(v), t: Date.now(), by: 't' });

test.before(async () => {
  env = await initializeTestEnvironment({ projectId: 'demo-jisu', database: { rules, host, port: Number(port) } });
});
test.after(async () => { if (env) await env.cleanup(); });
test.beforeEach(async () => {
  await env.clearDatabase();
  await env.withSecurityRulesDisabled(async (ctx) => {
    await ctx.database().ref('jisu').set({
      config: { syncMode: 'v2' },
      state: { 'jisu-commands-v1': item([{ id: 'a' }]) },
      v2: {
        pitch: { 'jisu-commands-v1': item([{ id: 'p1', target: 'pitch' }]) },
        outbound: { 'jisu-commands-v1': item([{ id: 'o1', target: 'outbound' }]) },
        _notice: { 'jisu-commands-v1': item([{ id: 'n1', target: '*' }]) },
        _admin: { 'jisu-schedule-v1': item([{ id: 's1' }]) }
      },
      photos: { pitch: { ph1: { id: 'ph1', data: 'x', ts: 1 } }, outbound: { ph2: { id: 'ph2', data: 'x', ts: 1 } } },
      push_subs: { sub_o: { zone: 'outbound', sub: { endpoint: 'e' } }, sub_p: { zone: 'pitch', sub: { endpoint: 'e2' } } },
      zones: { pitch: { commands: { p1: { id: 'p1' } } } }
    });
  });
});

const admin = () => env.authenticatedContext('admin1', { role: 'admin', approved: true }).database();
const pitch = () => env.authenticatedContext('s1', { role: 'staff', zone: 'pitch', approved: true }).database();
const pending = () => env.authenticatedContext('s2', { role: 'staff', zone: 'pitch', approved: false }).database();
const noClaims = () => env.authenticatedContext('x1', {}).database();
const anon = () => env.unauthenticatedContext().database();

test('관리자: 전체 읽기·쓰기', async () => {
  const db = admin();
  await assertSucceeds(db.ref('jisu').once('value'));
  await assertSucceeds(db.ref('jisu/state/jisu-commands-v1').set(item([])));
  await assertSucceeds(db.ref('jisu/v2/outbound/jisu-commands-v1').set(item([])));
  await assertSucceeds(db.ref('jisu/config/syncMode').set('state'));
  await assertSucceeds(db.ref('jisu/v2/_notice/jisu-commands-v1').set(item([])));
  // 전환 도구와 같은 다중 경로 쓰기
  await assertSucceeds(db.ref('jisu').update({ 'v2/pitch/jisu-memos-v1': item([]), 'state/jisu-commands-v1/mode': 'v2', 'config/syncMode': 'v2' }));
  // 구역 복사본(2026-12-11): 화면 mirrorZones() 와 같은 다중 경로 쓰기
  await assertSucceeds(db.ref('jisu').update({ 'zones/pitch/commands': { p1: { id: 'p1' } }, 'notices': { n1: { id: 'n1' } }, 'zonesRev': 7 }));
  await assertSucceeds(db.ref('jisu/zones').once('value'));
  await assertSucceeds(db.ref('jisu/notices').once('value'));
  await assertSucceeds(db.ref('jisu/zonesRev').once('value'));
});

test('작업자(피치): 자기 구역 묶음 읽기·쓰기, 트랜잭션', async () => {
  const db = pitch();
  await assertSucceeds(db.ref('jisu/v2/pitch/jisu-commands-v1').once('value'));
  await assertSucceeds(db.ref('jisu/v2/pitch/jisu-commands-v1').set(item([{ id: 'p1', done: 3 }])));
  await assertSucceeds(db.ref('jisu/v2/pitch/jisu-commands-v1').transaction(cur => ({ v: '[]', t: ((cur && cur.t) || 0) + 1, by: 's1' })));
  await assertSucceeds(db.ref('jisu/v2/pitch/jisu-pitch-records-v1').set(item({})));
});

test('작업자(피치): 형식이 틀린 값은 거부', async () => {
  const db = pitch();
  await assertFails(db.ref('jisu/v2/pitch/jisu-commands-v1').set({ foo: 1 }));
  await assertFails(db.ref('jisu/v2/pitch/jisu-commands-v1').set({ v: 1, t: 1 }));
});

test('작업자(피치): 다른 구역·관리자 묶음 접근 불가 (state 모드는 승인 작업자 읽기·쓰기 허용)', async () => {
  const db = pitch();
  await assertFails(db.ref('jisu/v2/outbound/jisu-commands-v1').once('value'));
  await assertFails(db.ref('jisu/v2/outbound/jisu-commands-v1').set(item([])));
  await assertFails(db.ref('jisu/v2/_admin/jisu-schedule-v1').once('value'));
  await assertFails(db.ref('jisu/v2').once('value'));
  /* 2026-12-11: 라이브가 state 모드 — 승인 작업자는 jisu/state 를 읽고 쓴다(대시보드가 state 에 저장) */
  await assertSucceeds(db.ref('jisu/state/jisu-commands-v1').once('value'));
  await assertSucceeds(db.ref('jisu/state/jisu-commands-v1').set(item([])));
  /* 2026-12-11 규칙 보완: 구역 복사본(zones·notices·zonesRev)은 승인된 사용자가 읽는다(쓰기는 관리자만).
     state 와 같은 내용을 구역별로 나눠 둔 사본이라 새로 노출되는 정보는 없다. */
  await assertSucceeds(db.ref('jisu/zones/pitch').once('value'));
  await assertSucceeds(db.ref('jisu/notices').once('value'));
  await assertSucceeds(db.ref('jisu/zonesRev').once('value'));
  await assertFails(db.ref('jisu/zones/pitch/commands').set({}));
  await assertFails(db.ref('jisu/zonesRev').set(1));
  await assertFails(db.ref('jisu/notices').set(null));
  await assertFails(db.ref('jisu').once('value'));
});

test('작업자(피치): 공지는 읽기만', async () => {
  const db = pitch();
  await assertSucceeds(db.ref('jisu/v2/_notice/jisu-commands-v1').once('value'));
  await assertFails(db.ref('jisu/v2/_notice/jisu-commands-v1').set(item([])));
});

test('작업자(피치): 자기 구역이 섞인 다중 경로 쓰기는 통째로 거부', async () => {
  const db = pitch();
  await assertSucceeds(db.ref('jisu/v2').update({ 'pitch/jisu-commands-v1': item([]), 'pitch/jisu-memos-v1': item([]) }));
  await assertFails(db.ref('jisu/v2').update({ 'pitch/jisu-commands-v1': item([]), 'outbound/jisu-commands-v1': item([]) }));
});

test('작업자(피치): 전환 설정은 읽기만', async () => {
  const db = pitch();
  await assertSucceeds(db.ref('jisu/config/syncMode').once('value'));
  await assertFails(db.ref('jisu/config/syncMode').set('state'));
});

test('작업자(피치): 사진은 자기 구역만', async () => {
  const db = pitch();
  await assertSucceeds(db.ref('jisu/photos/pitch').once('value'));
  await assertSucceeds(db.ref('jisu/photos/pitch/ph9').set({ id: 'ph9', data: 'x', ts: 2 }));
  await assertSucceeds(db.ref('jisu/photos').update({ 'pitch/ph1': null }));   // 화면의 사진 삭제와 같은 형태
  await assertFails(db.ref('jisu/photos/outbound').once('value'));
  await assertFails(db.ref('jisu/photos').once('value'));
  await assertFails(db.ref('jisu/photos/outbound/ph9').set({ id: 'ph9', data: 'x', ts: 2 }));
});

test('관리자: 알림 구독은 구역 제한 없이 저장(전체 별표)·삭제', async () => {
  const db = admin();
  await assertSucceeds(db.ref('jisu/push_subs/sub_new').set({ zone: '*', sub: { endpoint: 'x' }, at: 1 }));
  await assertSucceeds(db.ref('jisu/push_subs/sub_o').set(null));
  await assertSucceeds(db.ref('jisu/push_subs').once('value'));
});

test('작업자(피치): 알림 구독은 자기 구역으로만 저장, 목록 읽기 불가', async () => {
  const db = pitch();
  await assertSucceeds(db.ref('jisu/push_subs/sub_new').set({ zone: 'pitch', sub: { endpoint: 'x' }, at: 1 }));
  await assertFails(db.ref('jisu/push_subs/sub_bad').set({ zone: 'outbound', sub: { endpoint: 'x' }, at: 1 }));
  await assertFails(db.ref('jisu/push_subs/sub_all').set({ zone: '*', sub: { endpoint: 'x' }, at: 1 }));
  await assertFails(db.ref('jisu/push_subs/sub_o').set(null));
  await assertFails(db.ref('jisu/push_subs').once('value'));
});

test('승인 전·권한 없는 계정: 설정 읽기 외에는 모두 불가', async () => {
  for (const db of [pending(), noClaims()]) {
    await assertSucceeds(db.ref('jisu/config/syncMode').once('value'));
    await assertFails(db.ref('jisu/v2/pitch/jisu-commands-v1').once('value'));
    await assertFails(db.ref('jisu/v2/_notice/jisu-commands-v1').once('value'));
    await assertFails(db.ref('jisu/photos/pitch').once('value'));
    await assertFails(db.ref('jisu/push_subs/sub_x').set({ zone: 'pitch', sub: { endpoint: 'x' } }));
    await assertFails(db.ref('jisu/state').once('value'));
    await assertFails(db.ref('jisu/state/jisu-commands-v1').set(item([])));
    /* 계정 관리는 관리자만 — 작업자 가입 신청은 API(서비스 계정)가 처리한다 */
    await assertFails(db.ref('jisu/auth_users/u_x').once('value'));
    await assertFails(db.ref('jisu/auth_users/u_x').set({ name: 'x', status: 'pending' }));
    /* 2026-12-11: PC 승인 우편함(auth_admin·auth_desktop)은 로그인 전에도 읽힌다 — PC 로그인은
       비밀번호를 넣은 뒤 지수 폰의 승인을 받아야 열리기 때문이다(내용은 기기ID·요청ID·시각뿐). */
    await assertSucceeds(db.ref('jisu/auth_admin/phone').once('value'));
    await assertSucceeds(db.ref('jisu/auth_desktop').once('value'));
    /* 그 우편함에 쓰는 것은 관리자만(승인) — 승인 전 계정은 못 쓴다 */
    await assertFails(db.ref('jisu/auth_desktop/req').set({ id: 'ds1', dev: 'dv', at: 1, status: 'approved' }));
    await assertFails(db.ref('jisu/auth_admin/phone').set({ deviceId: 'dv1', at: 1 }));
  }
});

test('관리자: 계정 관리 경로(auth_users·auth_admin·auth_desktop) 읽기·쓰기', async () => {
  const db = admin();
  await assertSucceeds(db.ref('jisu/auth_users/u_x').set({ name: 'x', zone: 'pitch', status: 'pending', at: 1 }));
  await assertSucceeds(db.ref('jisu/auth_users').once('value'));
  await assertSucceeds(db.ref('jisu/auth_admin/phone').set({ deviceId: 'dv1', at: 1 }));
  await assertSucceeds(db.ref('jisu/auth_desktop/req').set({ id: 'ds1', dev: 'dv1', at: 1, status: 'pending' }));
  await assertSucceeds(db.ref('jisu/state/jisu-commands-v1').once('value'));
});

test('로그인하지 않은 접속: 대시보드 데이터는 모두 불가, PC 승인 우편함만 허용', async () => {
  const db = anon();
  await assertFails(db.ref('jisu/config/syncMode').once('value'));
  await assertFails(db.ref('jisu/state/jisu-commands-v1').once('value'));
  await assertFails(db.ref('jisu/state/jisu-commands-v1').set(item([])));
  await assertFails(db.ref('jisu/photos').once('value'));
  await assertFails(db.ref('jisu/push_subs/k').set({ zone: '*' }));
  /* 2026-12-11 규칙 보완 경로도 비인증은 모두 막힌다 */
  await assertFails(db.ref('jisu/zones').once('value'));
  await assertFails(db.ref('jisu/zones/pitch/commands').set({}));
  await assertFails(db.ref('jisu/notices').once('value'));
  await assertFails(db.ref('jisu/zonesRev').once('value'));
  await assertFails(db.ref('jisu/push_subs').once('value'));
  await assertFails(db.ref('jisu').once('value'));
  await assertFails(db.ref('jisu/v2/pitch/jisu-commands-v1').once('value'));
  /* PC 로그인(비밀번호 → 지수 폰 승인)에만 쓰는 우편함은 로그인 전에도 열린다. 데이터는 없다. */
  await assertSucceeds(db.ref('jisu/auth_admin').once('value'));
  await assertSucceeds(db.ref('jisu/auth_desktop/req').set({ id: 'ds9', dev: 'dv9', at: 1, status: 'pending', ua: 'x' }));
  await assertSucceeds(db.ref('jisu/auth_desktop').once('value'));
  /* 우편함이라도 모양이 틀리면 거부 — 비인증 접속이 아무 값이나 쌓을 수 없다 */
  await assertFails(db.ref('jisu/auth_desktop/req').set({ evil: 'x' }));
  await assertFails(db.ref('jisu/auth_desktop/req').set({ id: 'ds9', dev: 'dv9', at: 'now', status: 'pending' }));
  await assertFails(db.ref('jisu/auth_desktop/req').set({ id: 'ds9', dev: 'dv9', at: 1, status: 'ok' }));
  await assertFails(db.ref('jisu/auth_admin/phone').set({ deviceId: 'dv1', at: 1 }));
});

/* 2026-12-22 P0 — fx_events 자식 허용 규칙 · audit_logs append-only · auth_desktop 자가승인·강제로그아웃 차단 */
test('fx_events: 정상 이벤트 허용·알 수 없는 키 거부 (규칙 정합성)', async () => {
  const rulesStr = fs.readFileSync(path.join(__dirname, '..', '..', 'database.rules.json'), 'utf8');
  const j = JSON.parse(rulesStr).rules.jisu;
  const px = j.fx_events.$pushId;
  ['src', 'type', 'zoneId', 'ts'].forEach((k) => assert.ok(px[k] && px[k]['.validate'], 'fx_events 자식 규칙 누락: ' + k));
  assert.equal(px.$other['.validate'], false);
});

test('audit_logs: 새 로그만 추가(append-only) · 기존 로그 덮어쓰기 불가', async () => {
  const db = admin();
  await assertSucceeds(db.ref('jisu/audit_logs/log1').set({ action: 'A', ts: 1 }));
  await assertFails(db.ref('jisu/audit_logs/log1').set({ action: 'B', ts: 2 }));
  await assertFails(db.ref('jisu/audit_logs/log1').remove());
  await assertSucceeds(db.ref('jisu/audit_logs/log2').set({ action: 'C', ts: 3 }));
});

test('auth_desktop: 비인증은 새 pending 생성만 · 자가승인·기존 요청 변조·active 쓰기 불가', async () => {
  const a = anon();
  await assertSucceeds(a.ref('jisu/auth_desktop/req').set({ id: 'ds1', dev: 'dv1', at: 1, status: 'pending' }));
  /* 같은 경로 갱신은 데이터가 이미 있어 불가(비인증) — 자가승인도 불가 */
  await assertFails(a.ref('jisu/auth_desktop/req').set({ id: 'ds1', dev: 'dv1', at: 1, status: 'approved' }));
  await assertFails(a.ref('jisu/auth_desktop/req').set({ id: 'ds1', dev: 'dv1', at: 1, status: 'pending' }));
  await assertFails(a.ref('jisu/auth_desktop/active').set({ id: 'ds1', at: 1 }));
  /* 비인증이 새 요청을 approved 로 직접 만들 수도 없다 */
  await env.clearDatabase();
  await assertFails(a.ref('jisu/auth_desktop/req').set({ id: 'ds2', dev: 'dv2', at: 1, status: 'approved' }));
  /* 관리자는 승인·활성 쓰기 가능 */
  const ad = admin();
  await assertSucceeds(ad.ref('jisu/auth_desktop/req').set({ id: 'ds3', dev: 'dv3', at: 1, status: 'pending' }));
  await assertSucceeds(ad.ref('jisu/auth_desktop/req').set({ id: 'ds3', dev: 'dv3', at: 1, status: 'approved' }));
  await assertSucceeds(ad.ref('jisu/auth_desktop/active').set({ id: 'ds3', at: 2 }));
});
