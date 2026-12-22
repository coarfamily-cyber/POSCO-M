// 실행: NODE_PATH=node_modules node tests/p0-security-20261222.test.js
// 2026-12-22 POSCO-M P0 긴급 버그·보안 묶음 검증 (사용자 승인 선택 카드)
//   1. database.rules.json — fx_events 자식 규칙 · push_subs auth/구역 검증 · audit_logs append-only ·
//      auth_desktop req/active 미인증 자가승인·강제 로그아웃 차단
//   2. JISU/warehouse-3d.html — showTip phSrc Stored XSS allowlist
//   3. JISU/login-gate.js — 7777 role:'dev' 유지 · adminCreds 공개 state 제거 · 로그아웃 시 초기화 · crew 보존
//   4. JISU/gmail-bridge.txt — shouldProcess 를 표/Gemini 앞으로 이동 · 발신자 이메일 주소 엄격 파싱
//   5. scripts/backfill-kpi-daily.js — 날짜 형식 검증 · 빈 데이터(source none) 덮어쓰기 금지
//   6. .github/workflows/jisu-schedule.yml — 시크릿 전달 (스크립트 412 재시도 알림은 python 테스트)
//   7. JISU/admin-kpi-kakao.html — CSV 수식 인젝션 방어(csvSafeCell)
//   8. lib/jisu-auth.js — dbUrl FIREBASE_DATABASE_URL 호환 · checkTokenAccount found:false 를 approve/push 가 거부
// 운영 Firebase RTDB 쓰기·실제 /api/push·ntfy 발송 없음(모든 fetch 는 로컬 mock).
'use strict';
const fs = require('fs');
const path = require('path');
const vm = require('vm');
const crypto = require('crypto');
const assert = require('assert/strict');
const { test } = require('node:test');

const ROOT = path.join(__dirname, '..');
const read = (p) => fs.readFileSync(path.join(ROOT, p), 'utf8');
const RULES_RAW = read('database.rules.json');
const RULES = JSON.parse(RULES_RAW);
const J = RULES.rules.jisu;

function extractFn(src, header) {
  const start = src.indexOf(header);
  assert.ok(start >= 0, header + ' 를 찾지 못했습니다');
  let i = src.indexOf('{', start), depth = 0, q = null, lineC = false, blockC = false;
  for (; i < src.length; i++) {
    const c = src[i], n = src[i + 1];
    if (lineC) { if (c === '\n') lineC = false; continue; }
    if (blockC) { if (c === '*' && n === '/') { blockC = false; i++; } continue; }
    if (q) { if (c === '\\') { i++; continue; } if (c === q) q = null; continue; }
    if (c === '/' && n === '/') { lineC = true; i++; continue; }
    if (c === '/' && n === '*') { blockC = true; i++; continue; }
    if (c === "'" || c === '"' || c === '`') { q = c; continue; }
    if (c === '{') depth++;
    else if (c === '}') { depth--; if (depth === 0) return src.slice(start, i + 1); }
  }
  throw new Error('끝을 찾지 못함: ' + header);
}

/* ───────── 1. database.rules.json ───────── */
test('1-1 fx_events/$pushId 에 src·type·zoneId·ts 명시 child 규칙과 $other 차단이 있다', () => {
  const px = J.fx_events.$pushId;
  assert.ok(px, '$pushId 없음');
  ['src', 'type', 'zoneId', 'ts'].forEach((k) => {
    assert.ok(px[k] && typeof px[k]['.validate'] === 'string' && px[k]['.validate'].length > 0, '자식 규칙 누락: ' + k);
  });
  assert.equal(px.$other['.validate'], false, '알 수 없는 키 차단($other)이 사라졌다');
  assert.ok(px.src['.validate'].includes("'mobile'"));
  assert.ok(px.type['.validate'].includes("'cel'"));
  assert.ok(px.zoneId['.validate'].includes('isString()'));
  assert.ok(px.ts['.validate'].includes('isNumber()'));
  /* 부모 .write 의 기존 조건 보존 */
  assert.ok(px['.write'].includes("newData.child('src').val() === 'mobile'"));
  assert.ok(px['.write'].includes("newData.child('type').val() === 'cel'"));
  assert.ok(px['.write'].includes('newData.child(\'ts\').val() === now'));
});

test('1-2 push_subs 는 로그인 + 관리자 또는 승인된 자기 구역만 쓴다', () => {
  const w = J.push_subs.$key['.write'];
  assert.ok(w.startsWith('auth != null'), 'auth != null 이 없다');
  assert.ok(w.includes("auth.token.role === 'admin'"));
  assert.ok(w.includes("auth.token.approved === true && newData.child('zone').val() === auth.token.zone"));
  assert.ok(w.includes("hasChildren(['sub', 'zone', 'at'])"));
  assert.ok(w.includes("newData.child('sub').hasChild('endpoint')"));
});

test('1-3 audit_logs 는 $logId 단위 append-only (!data.exists) 이고 루트 쓰기는 닫혀 있다', () => {
  assert.equal(J.audit_logs['.write'], false);
  assert.ok(J.audit_logs.$logId && J.audit_logs.$logId['.write'].includes('!data.exists()'));
  assert.ok(J.audit_logs.$logId['.write'].includes("auth.token.role === 'admin'"));
  assert.ok(J.audit_logs.$logId['.write'].includes("auth.token.role === 'dev'"));
});

test('1-4 auth_desktop req/active — 비인증 자가승인·기존 요청 변조·강제 로그아웃 차단', () => {
  const reqW = J.auth_desktop.req['.write'];
  assert.ok(reqW.includes('!data.exists() && newData.exists() && newData.child(\'status\').val() === \'pending\''), '미인증 새 pending 제한이 없다');
  assert.ok(reqW.includes("auth != null && auth.token.role === 'admin'"), '관리자 승인 경로가 없다');
  assert.equal(J.auth_desktop.active['.write'], "auth != null && auth.token.role === 'admin'");
  /* 기존 모양 검증(validate)은 유지 */
  assert.ok(J.auth_desktop.req['.validate'].includes("hasChildren(['id', 'dev', 'at', 'status'])"));
  assert.ok(J.auth_desktop.active['.validate'].includes("hasChildren(['id', 'at'])"));
  assert.equal(J.auth_desktop['.read'], true);
  /* auth_admin 공개 읽기는 PC 로그인(로그인 전 폰 등록 확인)에 쓰이므로 이번 범위에서 유지(보고서에 이관 필요 명시) */
  assert.equal(J.auth_admin['.read'], true);
  assert.equal(J.auth_admin['.write'], "auth != null && auth.token.role === 'admin'");
  /* temp_zone_requests 는 requestedBy 가 worker key(u_…) 이고 auth.uid 는 'worker:'+key 라
     requestedBy === auth.uid 바인딩 시 초대 요청이 깨진다 — 이번 범위에서 미변경(보고서 참고) */
  const cell = J.temp_zone_requests.$shiftKey.$reqId;
  assert.ok(cell['.write'].includes("newData.child('status').val() === 'pending'"));
});

test('1-5 push_subs 로그인 필수 규칙에 맞춰 클라이언트 웹푸시 구독이 Firebase 로그인 확인 뒤 실행된다', () => {
  const html = read('JISU/index.html');
  assert.equal(/if\(!gateOn\(\)\)\{\s*setTimeout\(runSub,800\);/.test(html), false, '로그인 확인 없이 800ms 뒤 구독하던 옛 코드가 남아 있다');
  const i = html.indexOf('if(!gateOn()){\n          /* 2026-12-22 P0 — push_subs');
  assert.ok(i > 0, '로그인 대기 push 구독 코드가 없다');
  const seg = html.slice(i, i + 1600);
  assert.ok(seg.includes('tryAuthSub') && seg.includes('firebase.auth().currentUser') && seg.includes('jisu-auth-changed'), '로그인 확인·이벤트 대기 코드가 없다');
});

/* ───────── 2. warehouse-3d.html showTip XSS ───────── */
test('2-1 showTip 은 phSrc 를 strict allowlist 로 검증하고 escapeHtml 로 넣는다', () => {
  const html = read('JISU/warehouse-3d.html');
  const showTip = extractFn(html, 'function showTip(id, ev)');
  assert.ok(showTip.includes('safeImgSrc(bayImgSrc(b))'), 'safeImgSrc 로 감싸지 않는다');
  assert.ok(showTip.includes('escapeHtml(phSrc)'), 'phSrc 를 escapeHtml 하지 않는다');
  assert.equal(/'<img src="' \+ phSrc \+ '"/.test(html), false, '검증 없는 img src 삽입이 남아 있다');
});

test('2-2 safeImgSrc allowlist — 정상 data:image/wh-item 만 허용, 속성 탈출·javascript·svg 거부', () => {
  const html = read('JISU/warehouse-3d.html');
  const fnSrc = extractFn(html, 'function safeImgSrc(v)');
  const safeImgSrc = vm.runInNewContext('(' + fnSrc + ')', {});
  assert.equal(safeImgSrc('data:image/jpeg;base64,AAAA+/='), 'data:image/jpeg;base64,AAAA+/=');
  assert.equal(safeImgSrc('data:image/png;base64,AAAA'), 'data:image/png;base64,AAAA');
  assert.equal(safeImgSrc('data:image/webp;base64,AAAA'), 'data:image/webp;base64,AAAA');
  assert.equal(safeImgSrc('assets/wh-item-brown-box.webp'), 'assets/wh-item-brown-box.webp');
  assert.equal(safeImgSrc('x" onerror="alert(1)'), '');
  assert.equal(safeImgSrc('https://evil.example/a.png'), '');
  assert.equal(safeImgSrc('javascript:alert(1)'), '');
  assert.equal(safeImgSrc('data:text/html;base64,AAAA'), '');
  assert.equal(safeImgSrc('data:image/svg+xml;base64,AAAA'), '');
  assert.equal(safeImgSrc('assets/wh-item-a.webp" onerror="x'), '');
  assert.equal(safeImgSrc('assets/../secret.webp'), '');
});

/* ───────── 3. login-gate.js 7777 dev · adminCreds · crew ───────── */
test('3-1 adminCreds 가 공개 state 에서 빠지고 클로저 변수로만 남는다', () => {
  const gate = read('JISU/login-gate.js');
  assert.equal(/S\.adminCreds/.test(gate), false, 'S.adminCreds 참조가 남아 있다');
  assert.ok(/var adminCreds = null;/.test(gate), '클로저 변수 adminCreds 가 없다');
  assert.equal(/adminCreds:\s*null/.test(gate), false, 'state 객체에 adminCreds 속성이 남아 있다');
  const logout = extractFn(gate, 'function logoutAdmin()');
  assert.ok(logout.includes('adminCreds = null;'), 'logoutAdmin 에서 초기화하지 않는다');
  const other = extractFn(gate, 'function logoutByOtherDesktop()');
  assert.ok(other.includes('adminCreds = null;'), 'logoutByOtherDesktop 에서 초기화하지 않는다');
  /* /api/session 재발급은 클로저 변수만 사용 */
  const resume = extractFn(gate, 'function resumeAdminAuth()');
  assert.ok(resume.includes('adminCreds.id'), 'resumeAdminAuth 가 adminCreds 를 쓰지 않는다');
  assert.ok(resume.includes("String(adminCreds.id) === DEV_ID ? 'dev' : 'admin'"));
});

test('3-2 7777 로그인은 role dev 로 저장되고 adminSession 이 dev 를 admin 으로 바꾸지 않는다', () => {
  const gate = read('JISU/login-gate.js');
  const login = extractFn(gate, 'function doAdminLogin(id, pw)');
  assert.ok(login.includes("setAdminSession({ role: 'dev', id: DEV_ID"), '7777 세션이 dev 로 저장되지 않는다');
  assert.equal(/setAdminSession\(\{ role: 'admin', id: DEV_ID/.test(login), false, '7777 을 admin 으로 저장하는 옛 코드가 남아 있다');
  /* adminSession() 동작 — 저장된 세션을 읽어 dev 유지·옛 admin(7777)→dev 복원·JISU admin 유지 */
  const fnSrc = extractFn(gate, 'function adminSession()');
  let store = null, saved = null;
  const ctx = {
    K_ADMIN: 'k', DEV_ID: '7777',
    readJson: () => store,
    setAdminSession: (s) => { saved = JSON.parse(JSON.stringify(s)); }
  };
  const adminSession = vm.runInNewContext('(' + fnSrc + ')', ctx);
  store = { role: 'admin', id: '7777', sid: 'am_1', device: 'desktop' };
  let s = adminSession();
  assert.equal(s.role, 'dev', '옛 admin(7777) 세션이 dev 로 복원되지 않는다');
  assert.ok(saved && saved.role === 'dev');
  store = { role: 'dev', id: '7777', sid: 'am_1', device: 'desktop' }; saved = null;
  s = adminSession();
  assert.equal(s.role, 'dev');
  assert.equal(saved, null, 'dev 세션을 불필요하게 다시 쓰지 않는다');
  store = { role: 'admin', id: 'JISU', sid: 'am_2', device: 'desktop' }; saved = null;
  s = adminSession();
  assert.equal(s.role, 'admin');
  /* reset-phone 노출 조건은 role dev 그대로 */
  assert.ok(gate.includes("if (s.role === 'dev') {") && gate.includes('data-jg-act="reset-phone"'));
});

test('3-3 작업자 상태 폴링이 소속 조(crew)를 지우지 않는다 · 가입 API 로 crew 를 보낸다', () => {
  const gate = read('JISU/login-gate.js');
  const sync = extractFn(gate, 'function syncMyStatusFromApi()');
  assert.ok(sync.includes("crew: normCrew(r.body.crew != null ? r.body.crew : cur.crew)"), '폴링 응답에 crew 가 없을 때 로컬 crew 를 보존하지 않는다');
  const enroll = extractFn(gate, 'function enrollViaApi(key, u)');
  assert.ok(enroll.includes('crew: normCrew(u.crew)'), 'worker_enroll 에 crew 를 보내지 않는다');
});

/* ───────── 4. gmail-bridge.txt ───────── */
test('4-1 shouldProcess 가 표·Gemini Vision 추출보다 먼저 실행된다', () => {
  const src = read('JISU/gmail-bridge.txt');
  const fn = src.slice(src.indexOf('function processMessage_('));
  const iCheck = fn.indexOf('JISU_MAIL_PARSER.shouldProcess(');
  const iTotals = fn.indexOf('JISU_MAIL_PARSER.extractScheduleTotals(');
  const iVision = fn.indexOf('extractMatrixFromInlineImages_(msg');
  assert.ok(iCheck > 0 && iTotals > 0 && iVision > 0);
  assert.ok(iCheck < iTotals, 'shouldProcess 보다 먼저 HTML 표를 추출한다');
  assert.ok(iCheck < iVision, 'shouldProcess 보다 먼저 Gemini Vision 을 호출한다');
});

test('4-2 발신 허용 목록은 표시 이름 스푸핑에 속지 않고 실제 이메일 주소 도메인으로 비교한다', () => {
  const src = read('JISU/gmail-bridge.txt');
  const b = src.indexOf('// ==== PARSER-BEGIN ====');
  const e = src.indexOf('// ==== PARSER-END ====');
  const P = new Function(src.slice(b, e) + '\n;return JISU_MAIL_PARSER;')();
  const m = src.match(/\bALLOW_SENDERS:\s*(\[[^\]]*\])/);
  const k = src.match(/\bSUBJECT_KEYWORDS:\s*(\[[^\]]*\])/);
  const CFG = { allowSenders: new Function('return ' + m[1])(), subjectKeywords: new Function('return ' + k[1])() };
  /* 표시 이름만 hansungpm 인 외부 주소 — 제목 키워드 없이 본문에 작업어만 있어 예전 indexOf 로 통과하던 케이스 */
  assert.equal(P.shouldProcess({ from: 'hansungpm <evil@attacker.com>', subject: '안내문', body: '출고 20 TON' }, CFG), false);
  assert.equal(P.shouldProcess({ from: 'hanbiro <evil@attacker.com>', subject: '안내문', body: '출하 20 TON 12/15' }, CFG), false);
  assert.equal(P.shouldProcess({ from: 'hansungpm@attacker.com', subject: '안내문', body: '출고 20 TON' }, CFG), false, '로컬 파트만 허용 토큰인 외부 도메인');
  /* 정상 사내 주소는 표시 이름이 달라도 통과 */
  assert.equal(P.shouldProcess({ from: 'hansungpm <coar1004@hansungpm.com>', subject: '안내문', body: '출고 20 TON' }, CFG), true);
  assert.equal(P.shouldProcess({ from: '한비로 <mail@hanbiro.com>', subject: '안내문', body: '출고 20 TON' }, CFG), true);
  assert.equal(P.shouldProcess({ from: 'coar1004@hansungpm.com', subject: '운송 요청', body: '출고 20 TON' }, CFG), true);
});

/* ───────── 5. scripts/backfill-kpi-daily.js ───────── */
test('5-1 날짜 인자 형식 검증 — --date --dry-run · 경로 조작 · 존재하지 않는 날짜 거부', () => {
  const bf = require('../scripts/backfill-kpi-daily');
  assert.equal(bf.isValidYmd('2026-12-22'), true);
  assert.equal(bf.isValidYmd('2026-02-30'), false);
  assert.equal(bf.isValidYmd('../jisu/kpi_daily'), false);
  assert.equal(bf.isValidYmd('2026-1-2'), false);
  assert.equal(bf.isValidYmd('--dry-run'), false);
  const bad = bf.parseArgs(['--date', '--dry-run']);
  assert.ok(bad.error && /--date/.test(bad.error), '--date 에 --dry-run 이 값으로 들어갔다');
  assert.equal(bad.date, undefined);
  const bad2 = bf.parseArgs(['--from', '--to', '2026-12-22']);
  assert.ok(bad2.error, '--from 뒤 --to 를 값으로 받았다');
  const good = bf.parseArgs(['--from', '2026-12-20', '--to', '2026-12-22', '--dry-run']);
  assert.deepEqual(good, { dryRun: true, from: '2026-12-20', to: '2026-12-22' });
  assert.deepEqual(bf.enumerateDates('../x', '2026-12-22'), []);
  assert.deepEqual(bf.enumerateDates('2026-02-30', '2026-03-01'), []);
});

test('5-2 빈 데이터(source none)·잘못된 날짜는 PUT 덮어쓰기 전에 에러로 중단한다', async () => {
  const bf = require('../scripts/backfill-kpi-daily');
  const reads = [], puts = [];
  const readEmpty = async (p, method) => {
    reads.push(p);
    if (method === 'PUT') { puts.push(p); return true; }
    return null;
  };
  await assert.rejects(
    () => bf.runBackfill({ dates: ['2026-12-21'], dryRun: false, read: readEmpty, log: () => { } }),
    /empty_command_data/
  );
  assert.equal(puts.length, 0, '빈 데이터인데 PUT 을 호출했다');
  const readWithData = async (p, method, body) => {
    if (p === 'jisu/state/jisu-commands-v1') return { v: JSON.stringify([{ id: 'a', target: 'inbound', status: 'pending', createdAt: '2026-12-21 09:00' }]), t: 1 };
    if (method === 'PUT') { puts.push(p); return body; }
    return null;
  };
  await assert.rejects(
    () => bf.runBackfill({ dates: ['../evil'], dryRun: false, read: readWithData, log: () => { } }),
    /invalid_date/
  );
  assert.equal(puts.length, 0, '잘못된 날짜인데 PUT 을 호출했다');
});

/* ───────── 6. workflow env ───────── */
test('6-1 jisu-schedule.yml 이 JISU_PUSH_AUTH_TOKEN · JISU_NTFY_PREFIX 시크릿을 env 로 넘긴다(워크플로 권한 밖이면 적용 대기 패치 확인)', () => {
  const yml = read('.github/workflows/jisu-schedule.yml');
  assert.ok(/FIREBASE_SERVICE_ACCOUNT_JSON:\s*\$\{\{\s*secrets\.FIREBASE_SERVICE_ACCOUNT_JSON\s*\}\}/.test(yml), '기존 서비스 계정 env 가 사라졌다');
  const hasPush = /JISU_PUSH_AUTH_TOKEN:\s*\$\{\{\s*secrets\.JISU_PUSH_AUTH_TOKEN\s*\}\}/.test(yml);
  const hasNtfy = /JISU_NTFY_PREFIX:\s*\$\{\{\s*secrets\.JISU_NTFY_PREFIX\s*\}\}/.test(yml);
  if (hasPush && hasNtfy) return;
  /* Pickle GitHub App 에 workflows 권한이 없으면 .github/workflows 푸시가 거절된다(GitHub App 제한).
     그때는 같은 변경을 적용 대기 패치로 두고, 패치에 두 시크릿 line 이 다 있는지 확인한다. */
  const patch = read('work/jisu-schedule-secrets-workflow-20261222.patch');
  assert.ok(patch.includes('+          JISU_PUSH_AUTH_TOKEN: ${{ secrets.JISU_PUSH_AUTH_TOKEN }}'), '패치에 JISU_PUSH_AUTH_TOKEN env 가 없다');
  assert.ok(patch.includes('+          JISU_NTFY_PREFIX: ${{ secrets.JISU_NTFY_PREFIX }}'), '패치에 JISU_NTFY_PREFIX env 가 없다');
});

/* ───────── 7. admin-kpi-kakao.html CSV 수식 인젝션 ───────── */
test('7-1 csvSafeCell 이 =,+,-,@,탭,CR 시작 셀 앞에 \' 를 붙이고 모든 셀에 적용된다', () => {
  const html = read('JISU/admin-kpi-kakao.html');
  /* csvSafeCell 안의 정규식(/"/g)은 extractFn 의 문자열 스캐너가 오인하므로 직접 슬라이스한다 */
  const cs = html.indexOf('function csvSafeCell(v)');
  assert.ok(cs > 0, 'csvSafeCell 이 없다');
  const ce = html.indexOf('\n    }', cs);
  const fnSrc = html.slice(cs, ce + 6);
  const csvSafeCell = vm.runInNewContext('(' + fnSrc + ')', {});
  assert.equal(csvSafeCell('=HYPERLINK("http://evil","x")'), '"\'=HYPERLINK(""http://evil"",""x"")"');
  assert.equal(csvSafeCell('+1+1'), '"\'+1+1"');
  assert.equal(csvSafeCell('-1'), '"\'-1"');
  assert.equal(csvSafeCell('@SUM(A1)'), '"\'@SUM(A1)"');
  assert.equal(csvSafeCell('\tx'), '"\'\tx"');
  assert.equal(csvSafeCell('\rx'), '"\'\rx"');
  assert.equal(csvSafeCell('A구역'), '"A구역"');
  assert.equal(csvSafeCell('a"b'), '"a""b"');
  assert.equal(csvSafeCell(null), '""');
  assert.ok(html.includes('rows.map((r) => r.map(csvSafeCell).join(\',\'))'), 'CSV 행 매핑에 csvSafeCell 이 적용되지 않는다');
  assert.equal(html.includes("r.map((v) => '\"' + String(v).replace"), false, '예전 무이스케이프 매핑이 남아 있다');
});

/* ───────── 8. lib/jisu-auth.js dbUrl · found:false 거부 ───────── */
test('8-1 dbUrl 은 FIREBASE_DB_URL → FIREBASE_DATABASE_URL → 기본 주소 순으로 호환한다', () => {
  const lib = require('../lib/jisu-auth');
  const save = { a: process.env.FIREBASE_DB_URL, b: process.env.FIREBASE_DATABASE_URL };
  try {
    delete process.env.FIREBASE_DB_URL; delete process.env.FIREBASE_DATABASE_URL;
    assert.equal(lib.dbUrl(), 'https://posco-m-jisu-default-rtdb.asia-southeast1.firebasedatabase.app');
    process.env.FIREBASE_DATABASE_URL = 'https://alt-db.example/';
    assert.equal(lib.dbUrl(), 'https://alt-db.example');
    process.env.FIREBASE_DB_URL = 'https://primary-db.example///';
    assert.equal(lib.dbUrl(), 'https://primary-db.example');
  } finally {
    if (save.a === undefined) delete process.env.FIREBASE_DB_URL; else process.env.FIREBASE_DB_URL = save.a;
    if (save.b === undefined) delete process.env.FIREBASE_DATABASE_URL; else process.env.FIREBASE_DATABASE_URL = save.b;
  }
});

test('8-2 checkTokenAccount found:false — 삭제·미존재 계정 토큰을 approve·push API 가 403 으로 거부한다', async () => {
  const pair = crypto.generateKeyPairSync('rsa', {
    modulusLength: 2048,
    publicKeyEncoding: { type: 'spki', format: 'pem' },
    privateKeyEncoding: { type: 'pkcs8', format: 'pem' }
  });
  const KID = 'p0-kid', PROJECT = 'posco-m-jisu';
  const save = {};
  ['FIREBASE_PROJECT_ID', 'FIREBASE_SERVICE_ACCOUNT_JSON', 'PUSH_REQUIRE_AUTH', 'JISU_PUSH_AUTH_TOKEN', 'VAPID_PUBLIC_KEY', 'VAPID_PRIVATE_KEY'].forEach((k) => { save[k] = process.env[k]; });
  process.env.FIREBASE_PROJECT_ID = PROJECT;
  process.env.FIREBASE_SERVICE_ACCOUNT_JSON = JSON.stringify({ client_email: 'svc@x.iam', private_key: pair.privateKey });
  process.env.PUSH_REQUIRE_AUTH = '1';
  delete process.env.JISU_PUSH_AUTH_TOKEN;
  delete process.env.VAPID_PUBLIC_KEY; delete process.env.VAPID_PRIVATE_KEY;

  const realFetch = global.fetch;
  let lookups = 0;
  const jr = (o, s = 200) => new Response(JSON.stringify(o), { status: s, headers: { 'content-type': 'application/json', 'cache-control': 'max-age=3600' } });
  global.fetch = async (url) => {
    const u = String(url);
    if (u.includes('securetoken@system')) return jr({ [KID]: pair.publicKey });
    if (u === 'https://oauth2.googleapis.com/token') return jr({ access_token: 'svc-token', expires_in: 3600 });
    if (u.endsWith('/accounts:lookup')) { lookups++; return jr({ users: [] }); }
    return new Response('not mocked', { status: 599 });
  };
  const lib = require('../lib/jisu-auth');
  const approveMod = require('../api/approve');
  const pushMod = require('../api/push');
  lib.resetCache();
  const now = Math.floor(Date.now() / 1000);
  const b64 = o => Buffer.from(JSON.stringify(o)).toString('base64url');
  const h = b64({ alg: 'RS256', kid: KID, typ: 'JWT' });
  const p = b64({ aud: PROJECT, iss: 'https://securetoken.google.com/' + PROJECT, sub: 'ghost-uid', user_id: 'ghost-uid', iat: now, exp: now + 3600, role: 'admin', approved: true });
  const idTok = h + '.' + p + '.' + crypto.createSign('RSA-SHA256').update(h + '.' + p).sign(pair.privateKey).toString('base64url');
  const call = async (handler, body) => {
    const res = { statusCode: 200, body: null, status(c) { this.statusCode = c; return this; }, json(o) { this.body = o; return this; }, setHeader() { }, end() { return this; } };
    await handler({ method: 'POST', headers: { authorization: 'Bearer ' + idTok }, body }, res);
    return res;
  };
  try {
    const st = await lib.checkTokenAccount({ sub: 'ghost-uid', iat: now });
    assert.equal(st.found, false, '미존재 계정인데 found:false 가 아니다');
    assert.equal(st.disabled, false);

    const a = await call(approveMod, { action: 'list' });
    assert.equal(a.statusCode, 403, 'approve 가 삭제·미존재 계정 토큰을 거부하지 않는다');
    assert.match(String(a.body.error), /삭제되었거나 존재하지 않는 계정/);

    const keys = require('web-push').generateVAPIDKeys();
    process.env.VAPID_PUBLIC_KEY = keys.publicKey; process.env.VAPID_PRIVATE_KEY = keys.privateKey;
    const pr = await call(pushMod, { target: 'pitch', payload: { title: 'x', body: 'y' } });
    assert.equal(pr.statusCode, 403, 'push 가 삭제·미존재 계정 토큰을 거부하지 않는다');
    assert.match(String(pr.body.error), /삭제되었거나 존재하지 않는 계정/);
    assert.ok(lookups >= 3, '계정 조회를 하지 않았다');
  } finally {
    global.fetch = realFetch;
    Object.keys(save).forEach((k) => { if (save[k] === undefined) delete process.env[k]; else process.env[k] = save[k]; });
    lib.resetCache();
  }
});
