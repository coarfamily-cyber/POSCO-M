// 실행: NODE_PATH=node_modules node --test tests/zone-roster-filter-20270102.test.js
// 2027-01-02 #77383 구역별 인원 표시(shiftRosterWorkers) 담당 공정별 엄격 분리 단위 테스트
// 검증: 상주 4구역(출고·입고·환경·피치) 엄격 분리 · 생산A~H 라인 문자 매칭(품목 코드 오탐 0) ·
//       포장 2·3동 분리 · auth_users 승인 계정·임시/대근 패스 승격 유지 · 보존 자산·빌드 토큰.
// 운영 DB·푸시·네트워크로 나가지 않는다(격리 샌드박스, localStorage 스텁).
const fs = require('fs');
const path = require('path');
const assert = require('node:assert/strict');
const { test } = require('node:test');

const ROOT = path.join(__dirname, '..');
const J = (f) => path.join(ROOT, 'JISU', f);
const html = fs.readFileSync(J('index.html'), 'utf8');
const version = JSON.parse(fs.readFileSync(J('version.json'), 'utf8'));

function between(start, end) {
  const a = html.indexOf(start);
  assert.ok(a >= 0, '시작 마커 없음: ' + start);
  const b = html.indexOf(end, a);
  assert.ok(b > a, '끝 마커 없음: ' + end);
  return html.slice(a, b);
}

const SHIFT_ENGINE_JS = between("var SHIFT_CONFIG_KEY = 'jisu-shift-config-v1';", 'function shiftDispatchChange');
const ROSTER_JS = between("var SHIFT_ROSTER_KEY = 'factory_shift_roster_v3';", 'function notifyShiftRosterChanged');
const ZONE_WORKERS_JS = between('function zoneWorkers(zoneKey) {', 'var avPop = null;');

/* 2027-01-02(토) 15:00 KST 주간 — 4조 2교대 기본 설정에서 1조만 근무(2조 휴1, 3·4조 야간) */
const FIXED_NOW = Date.parse('2027-01-02T15:00:00+09:00');
const FIXED_ZONES = ['outbound', 'inbound', 'environment', 'pitch'];
const PROD_ZONES = ['production-a', 'production-b', 'production-c', 'production-d', 'production-e', 'production-f', 'production-g', 'production-h'];
const PACK_ZONES = ['packaging', 'packaging-d'];

function buildEnv(roster, opts) {
  opts = opts || {};
  const now = typeof opts.now === 'number' ? opts.now : FIXED_NOW;
  const store = { 'factory_shift_roster_v3': JSON.stringify(roster || { version: 3, workers: [] }) };
  const localStorage = {
    getItem: function (k) { return Object.prototype.hasOwnProperty.call(store, k) ? store[k] : null; },
    setItem: function (k, v) { store[k] = String(v); },
    removeItem: function (k) { delete store[k]; }
  };
  const window = { JISU_LOGIN: opts.login || { state: { users: {} } } };
  const document = { dispatchEvent: function () {}, getElementById: function () { return null; } };
  const passMap = opts.passes || {};
  const FakeDate = class extends Date {
    constructor(...a) { if (a.length === 0) super(now); else super(...a); }
    static now() { return now; }
  };
  const prelude = [
    'function currentShiftPassMap(zoneKey) {',
    '  var out = {};',
    '  Object.keys(__passMap).forEach(function (k) {',
    '    var p = __passMap[k];',
    '    if (!p || p.active !== true) return;',
    '    if (Number(p.expiresAt || 0) <= Date.now()) return;',
    '    if (zoneKey && String(p.toZone || "") !== String(zoneKey)) return;',
    '    out[p.workerKey || k] = p;',
    '  });',
    '  return out;',
    '}',
    'function avSafePhoto(v) { return ""; }'
  ].join('\n');
  const body = prelude + '\n' + SHIFT_ENGINE_JS + '\n' + ROSTER_JS + '\n' + ZONE_WORKERS_JS +
    '\n; return { shiftRosterWorkers: shiftRosterWorkers, rosterZoneMatch: rosterZoneMatch, rosterProdLineLetters: rosterProdLineLetters, rosterRoleText: rosterRoleText, zoneWorkers: zoneWorkers, shiftWorkingCrews: shiftWorkingCrews, rosterWorkerById: rosterWorkerById };';
  const api = new Function('localStorage', 'window', 'document', 'Date', '__passMap', body)(localStorage, window, document, FakeDate, passMap);
  api.window = window;
  return api;
}

const names = (list) => list.map(function (x) { return x.name; });
const W = (id, name, role, group, shift, extra) => Object.assign({ id: id, name: name, role: role, group: group, shift: String(shift) }, extra || {});

/* ───────────────────── ① 상주 4구역 — 담당 공정별 엄격 분리 ───────────────────── */
test('① 상주 4명(출고·입고·환경·상주 파트장) → outbound 1 / inbound 1 / environment 1 / pitch 0', () => {
  const roster = { version: 3, workers: [
    W('w-out', '출고담당', '출고 담당', 'fixed', '0'),
    W('w-in', '입고담당', '입고 담당', 'fixed', '0'),
    W('w-env', '환경담당', '환경 담당', 'fixed', '0'),
    W('w-lead', '상주파트장', '상주 파트장', 'fixed', '0')
  ] };
  const env = buildEnv(roster);
  assert.deepEqual(names(env.shiftRosterWorkers('outbound')), ['출고담당']);
  assert.deepEqual(names(env.shiftRosterWorkers('inbound')), ['입고담당']);
  assert.deepEqual(names(env.shiftRosterWorkers('environment')), ['환경담당']);
  assert.deepEqual(names(env.shiftRosterWorkers('pitch')), []);
  /* 파트장은 어느 상주 구역에도 자동으로 섞이지 않는다 */
  FIXED_ZONES.forEach((z) => {
    assert.ok(!names(env.shiftRosterWorkers(z)).includes('상주파트장'), z + ' 에 파트장이 섞임');
  });
});

test('② 복합 담당("입고·출고", "환경·피치") → 양쪽 모두 포함 · 단어별 변형 매칭', () => {
  const roster = { version: 3, workers: [
    W('w-both1', '입출고겸임', '입고·출고', 'fixed', '0'),
    W('w-both2', '환경피치겸임', '환경·피치', 'fixed', '0'),
    W('w-out2', '출하상차', '출하·상차', 'fixed', '0'),
    W('w-in2', '하차담당', '하차 담당', 'fixed', '0'),
    W('w-env2', '청소호퍼', '청소·호퍼', 'fixed', '0'),
    W('w-pitch2', '피치담당', '피치 담당', 'fixed', '0')
  ] };
  const env = buildEnv(roster);
  const out = names(env.shiftRosterWorkers('outbound'));
  const inb = names(env.shiftRosterWorkers('inbound'));
  const envz = names(env.shiftRosterWorkers('environment'));
  const pit = names(env.shiftRosterWorkers('pitch'));
  assert.ok(out.includes('입출고겸임') && inb.includes('입출고겸임'), '입고·출고 는 양쪽 모두');
  assert.ok(envz.includes('환경피치겸임') && pit.includes('환경피치겸임'), '환경·피치 는 양쪽 모두');
  assert.ok(out.includes('출하상차') && !inb.includes('출하상차'));
  assert.ok(inb.includes('하차담당') && !out.includes('하차담당'));
  assert.ok(envz.includes('청소호퍼'));
  assert.ok(pit.includes('피치담당'));
  assert.deepEqual(out.sort(), ['입출고겸임', '출하상차'].sort());
  assert.deepEqual(inb.sort(), ['입출고겸임', '하차담당'].sort());
  assert.deepEqual(envz.sort(), ['청소호퍼', '환경피치겸임'].sort());
  assert.deepEqual(pit.sort(), ['환경피치겸임', '피치담당'].sort());
});

test('③ 무관한 공정·미지정·리더(파트장/현장 관리 책임) → 상주 4곳 모두 0명', () => {
  const roster = { version: 3, workers: [
    W('w-misc', '자재관리', '자재 관리', 'fixed', '0'),
    W('w-empty', '공정미지정', '', 'fixed', '0'),
    W('w-undef', '공정없음', undefined, 'fixed', '0'),
    W('w-equip', '설비점검', '설비 점검', 'fixed', '0'),
    W('w-lead1', '파트장', '파트장', 'fixed', '0'),
    W('w-lead2', '현장책임', '현장 관리 책임', 'fixed', '0'),
    W('w-lead3', '출고파트장', '출고 파트장', 'fixed', '0')
  ] };
  const env = buildEnv(roster);
  FIXED_ZONES.forEach((z) => {
    assert.deepEqual(names(env.shiftRosterWorkers(z)), [], z + ' 에 무관 근무자가 표시됨');
  });
});

test('④ roleOverride·authZone 텍스트 합산 — 실제 계정 미러(담당 공정 없음 + authZone 출고)도 판별', () => {
  const roster = { version: 3, workers: [
    W('auth:u1', '출고계정', '출고', 'fixed', '0', { isAuthUser: true, authZone: '출고' }),
    W('w-ov', '오버라이드', '자재 관리', 'fixed', '0', { roleOverride: '입고 담당' }),
    W('w-ov-lead', '리더오버라이드', '출고 담당', 'fixed', '0', { roleOverride: '파트장' })
  ] };
  const env = buildEnv(roster);
  assert.ok(names(env.shiftRosterWorkers('outbound')).includes('출고계정'));
  assert.ok(!names(env.shiftRosterWorkers('inbound')).includes('출고계정'));
  assert.ok(names(env.shiftRosterWorkers('inbound')).includes('오버라이드'));
  assert.ok(!names(env.shiftRosterWorkers('outbound')).includes('리더오버라이드'), 'roleOverride 가 파트장이면 제외');
});

/* ───────────────────── ⑤ 생산A~H — 라인 문자 명시 시 해당 구역만 ───────────────────── */
test('⑤ 생산 "생산A"/"A라인"/"생산 B"/"B호기" → 해당 호기만, 나머지 7개 구역 0', () => {
  const roster = { version: 3, workers: [
    W('p-a1', '생산A담당', '생산A', 'prod', '1'),
    W('p-a2', 'A라인담당', 'A라인', 'prod', '1'),
    W('p-b1', '생산B담당', '생산 B', 'prod', '1'),
    W('p-b2', 'B호기담당', 'B호기 운영', 'prod', '1'),
    W('p-c', 'C라인담당', 'C 라인', 'prod', '1'),
    W('p-d', '생산D담당', '생산 D 1조', 'prod', '1'),
    W('p-e', 'E호기담당', 'E호기 담당', 'prod', '1'),
    W('p-f', '라인F담당', '라인 F', 'prod', '1'),
    W('p-g', '생산g담당', '생산 g', 'prod', '1'),
    W('p-h', 'H라인담당', 'H라인', 'prod', '1')
  ] };
  const env = buildEnv(roster);
  const expected = {
    'production-a': ['생산A담당', 'A라인담당'],
    'production-b': ['생산B담당', 'B호기담당'],
    'production-c': ['C라인담당'],
    'production-d': ['생산D담당'],
    'production-e': ['E호기담당'],
    'production-f': ['라인F담당'],
    'production-g': ['생산g담당'],
    'production-h': ['H라인담당']
  };
  PROD_ZONES.forEach((z) => {
    assert.deepEqual(names(env.shiftRosterWorkers(z)).sort(), expected[z].sort(), z + ' 배정 불일치');
  });
  assert.deepEqual(env.rosterProdLineLetters('생산A'), ['A']);
  assert.deepEqual(env.rosterProdLineLetters('A·B라인').sort(), ['A', 'B']);
});

test('⑥ 품목 코드(CN19O1 (RAS) · CP16G1 (C3B)) → A·B·C 오매칭 0건, 일반 생산으로 전체 표시', () => {
  const roster = { version: 3, workers: [
    W('p-ras', 'RAS품목', 'CN19O1 (RAS)', 'prod', '1'),
    W('p-c3b', 'C3B품목', 'CP16G1 (C3B)', 'prod', '1'),
    W('p-op', '라인오퍼', '라인 오퍼레이터', 'prod', '1'),
    W('p-inj', '사출공정', '사출 공정', 'prod', '1'),
    W('p-asm', '조립공정', '조립 공정', 'prod', '1'),
    W('p-prod', '일반생산', '생산', 'prod', '1')
  ] };
  const env = buildEnv(roster);
  assert.deepEqual(env.rosterProdLineLetters('CN19O1 (RAS)'), [], 'RAS 속 A 오매칭');
  assert.deepEqual(env.rosterProdLineLetters('CP16G1 (C3B)'), [], 'C3B 속 C·B 오매칭');
  assert.deepEqual(env.rosterProdLineLetters('라인 오퍼레이터'), []);
  const allNames = ['RAS품목', 'C3B품목', '라인오퍼', '사출공정', '조립공정', '일반생산'].sort();
  PROD_ZONES.forEach((z) => {
    assert.deepEqual(names(env.shiftRosterWorkers(z)).sort(), allNames, z + ' 일반 생산 표시 불일치');
  });
});

test('⑦ 생산 리더 — 라인 없는 "주임"/"파트장"은 8개 구역 모두 제외, "A라인 주임"은 A만', () => {
  const roster = { version: 3, workers: [
    W('p-lead1', '주임', '주임', 'prod', '1'),
    W('p-lead2', '생산1조주임', '생산 1조 주임', 'prod', '1'),
    W('p-lead3', '파트장', '파트장', 'prod', '1'),
    W('p-lead4', '현장책임', '현장 관리 책임', 'prod', '1'),
    W('p-leadA', 'A라인주임', 'A라인 주임', 'prod', '1')
  ] };
  const env = buildEnv(roster);
  PROD_ZONES.forEach((z) => {
    const n = names(env.shiftRosterWorkers(z));
    ['주임', '생산1조주임', '파트장', '현장책임'].forEach((nm) => assert.ok(!n.includes(nm), z + ' 에 ' + nm + ' 섞임'));
    if (z === 'production-a') assert.deepEqual(n, ['A라인주임']);
    else assert.deepEqual(n, [], z + ' 에 A라인 주임이 섞임');
  });
});

/* ───────────────────── ⑧ 포장 2·3동 ───────────────────── */
test('⑧ 포장 "포장 2동" → packaging만, "포장 3동" → packaging-d만, "포장 라인"/"2·3동" → 둘 다', () => {
  const roster = { version: 3, workers: [
    W('k-2', '포장2동', '포장 2동', 'pack', '1'),
    W('k-3', '포장3동', '포장 3동', 'pack', '1'),
    W('k-line', '포장라인', '포장 라인', 'pack', '1'),
    W('k-label', '라벨출하', '라벨링·출하', 'pack', '1'),
    W('k-both', '2·3동', '포장 2·3동', 'pack', '1'),
    W('k-both2', '2동3동', '2동·3동', 'pack', '1'),
    W('k-empty', '미지정', '', 'pack', '1')
  ] };
  const env = buildEnv(roster);
  const p2 = names(env.shiftRosterWorkers('packaging'));
  const p3 = names(env.shiftRosterWorkers('packaging-d'));
  assert.ok(p2.includes('포장2동') && !p3.includes('포장2동'));
  assert.ok(p3.includes('포장3동') && !p2.includes('포장3동'));
  ['포장라인', '라벨출하', '2·3동', '2동3동', '미지정'].forEach((nm) => {
    assert.ok(p2.includes(nm), 'packaging 에 ' + nm + ' 누락');
    assert.ok(p3.includes(nm), 'packaging-d 에 ' + nm + ' 누락');
  });
  assert.ok(!p2.includes('포장3동') && !p3.includes('포장2동'));
});

test('⑨ 근무 조 필터 유지 — 비근무 조(2조)·미배정 상주는 담당 공정이 맞아도 표시 안 함', () => {
  const roster = { version: 3, workers: [
    W('p-a-off', 'A라인2조', '생산A', 'prod', '2'),
    W('p-b-on', 'B라인1조', '생산B', 'prod', '1'),
    W('w-out-blank', '출고미배정', '출고 담당', 'fixed', '')
  ] };
  const env = buildEnv(roster);
  assert.deepEqual(names(env.shiftRosterWorkers('production-a')), []);
  assert.deepEqual(names(env.shiftRosterWorkers('production-b')), ['B라인1조']);
  FIXED_ZONES.forEach((z) => assert.deepEqual(names(env.shiftRosterWorkers(z)), []));
  assert.deepEqual(env.shiftWorkingCrews(new Date(FIXED_NOW)), ['1조']);
});

/* ───────────────────── ⑩ auth_users 승인 계정 · 임시/대근 패스 유지 ───────────────────── */
test('⑩ zoneWorkers — 승인 계정 합산 · roster 임시/대근 패스 추가·승격(중복 없음)', () => {
  const roster = { version: 3, workers: [
    W('w-out', '출고담당', '출고 담당', 'fixed', '0'),
    W('w-misc', '자재관리', '자재 관리', 'fixed', '0'),
    W('w-in', '입고담당', '입고 담당', 'fixed', '0')
  ] };
  const login = { state: { users: {
    u1: { name: '승인계정', zone: 'outbound', status: 'approved', crew: '', approvedAt: 10 },
    u2: { name: '미승인', zone: 'outbound', status: 'pending', crew: '', at: 20 },
    u3: { name: '타구역', zone: 'inbound', status: 'approved', crew: '', approvedAt: 30 }
  } }, workerSession: function () { return null; } };
  const passes = {
    'roster:w-misc': { workerKey: 'roster:w-misc', active: true, expiresAt: FIXED_NOW + 3600000, toZone: 'outbound', rosterId: 'w-misc', mode: 'cover', name: '자재관리', fromZone: 'environment', grantedAt: 5 },
    'roster:w-out': { workerKey: 'roster:w-out', active: true, expiresAt: FIXED_NOW + 3600000, toZone: 'outbound', rosterId: 'w-out', mode: 'support', name: '출고담당', fromZone: 'outbound', grantedAt: 6 },
    'u3': { workerKey: 'u3', active: true, expiresAt: FIXED_NOW + 3600000, toZone: 'outbound', mode: 'cover', fromZone: 'inbound', grantedAt: 7 }
  };
  const env = buildEnv(roster, { login: login, passes: passes });
  const out = env.zoneWorkers('outbound');
  const outNames = names(out);
  assert.equal(out.length, 4, 'outbound 총 4명이어야 함: ' + JSON.stringify(outNames));
  assert.ok(outNames.includes('승인계정'), '승인 계정 누락');
  assert.ok(!outNames.includes('미승인'), '미승인 계정 표시됨');
  assert.ok(outNames.includes('자재관리'), 'roster 임시 패스 추가 누락');
  assert.equal(outNames.filter((n) => n === '출고담당').length, 1, '승격 시 중복 표시');
  const misc = out.find((x) => x.name === '자재관리');
  assert.equal(misc.temp, true);
  assert.equal(misc.source, 'roster-temp');
  const promoted = out.find((x) => x.name === '출고담당');
  assert.equal(promoted.temp, true, '이미 편성된 근무자가 대근 패스로 승격되지 않음');
  assert.equal(promoted.mode, 'support');
  assert.equal(outNames[outNames.length - 1], '승인계정', '비대근 승인 계정은 뒤쪽 유지');
  /* 대근·임시가 앞쪽(아바타 스택에 바로 보이게) */
  out.slice(0, 3).forEach((x) => assert.equal(x.temp, true, '대근·임시가 앞쪽이 아님: ' + x.name));
  /* inbound 는 입고 담당(로스터) + 원래 소속 승인 계정만 — 출고·자재 관리 섞임 없음 */
  assert.deepEqual(names(env.zoneWorkers('inbound')).sort(), ['입고담당', '타구역'].sort());
});
