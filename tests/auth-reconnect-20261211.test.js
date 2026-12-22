// 2026-12-11 DB 보안 규칙 잠금 — 로그인 전에 끊긴 실시간 동기화를 로그인 뒤 다시 붙이는지 확인
// 실행: node --test tests/auth-reconnect-20261211.test.js
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const ROOT = path.join(__dirname, '..');
const html = fs.readFileSync(path.join(ROOT, 'JISU', 'index.html'), 'utf8');
const gate = fs.readFileSync(path.join(ROOT, 'JISU', 'login-gate.js'), 'utf8');

function block(startMarker, len) {
  const i = html.indexOf(startMarker);
  assert.ok(i >= 0, startMarker + ' 를 찾지 못했습니다');
  return html.slice(i, i + (len || 1400));
}

test('A-1 권한 거부를 기억한다 — 구독 실패·저장 실패 콜백이 markDbDenied 를 부른다', () => {
  assert.ok(/var dbDeniedOnce=false, authRestartDone=false;/.test(html), '상태 변수가 없다');
  assert.ok(/function markDbDenied\(err\)\{/.test(html), 'markDbDenied 가 없다');
  const listenErr = html.indexOf("구독 실패('+k+')");
  assert.ok(listenErr > 0);
  const line = html.slice(html.lastIndexOf('\n', listenErr) + 1, html.indexOf('\n', listenErr));
  assert.ok(line.includes('markDbDenied(err)'), '구독 실패 콜백에 markDbDenied 가 없다: ' + line);
  const saveErr = html.indexOf("저장 실패('+k+')");
  assert.ok(saveErr > 0);
  const after = html.slice(saveErr, saveErr + 260);
  assert.ok(after.includes('markDbDenied(err)'), '저장 실패 콜백에 markDbDenied 가 없다');
});

test('A-2 로그인(onAuthStateChanged) 뒤 한 번만, 거부가 있었을 때만 다시 붙인다', () => {
  const b = block('DB 규칙이 잠긴 뒤(2026-12-11)', 1500);
  assert.ok(b.includes('firebase.auth().onAuthStateChanged(function(u){'), '로그인 감지가 없다');
  assert.ok(b.includes('if(!u) return;'), '로그아웃은 건너뛰어야 한다');
  assert.ok(b.includes("if(window.JISU_AUTH_GATE===true) return;"), '게이트가 켜져 있으면 게이트 경로가 맡는다');
  assert.ok(b.includes('if(authRestartDone) return;'), '한 번만 다시 붙여야 한다(반복 방지)');
  assert.ok(b.includes('if(authRestartDone||!dbDeniedOnce) return;'), '거부가 없었으면 다시 붙이지 않는다');
  assert.ok(b.includes('authRestartDone=true; dbDeniedOnce=false;'), '재연결 표시');
  assert.ok(b.includes('stopSyncAll()') && b.includes('startSyncAll()'), '끊고→다시 붙이는 순서가 아니다');
  assert.ok(b.includes('setTimeout(restart,2000)'), '거부 응답이 늦게 와도 한 번은 맞춰야 한다');
  /* 화면을 새로고침하지 않는다 — 작업 중인 화면이 날아가면 안 된다 */
  const tail = html.slice(html.indexOf('DB 규칙이 잠긴 뒤(2026-12-11)'), html.indexOf('DB 규칙이 잠긴 뒤(2026-12-11)') + 1600);
  assert.ok(!/location\.reload/.test(tail), '재연결에 새로고침을 쓰면 안 된다');
});

test('A-3 로그인 토큰은 login-gate 가 그대로 만든다 — 화면·로그인 방식은 바뀌지 않았다', () => {
  assert.ok(gate.includes("signInWithCustomToken"), '뒷단 토큰 로그인이 그대로 있어야 한다');
  assert.ok(gate.includes("attachSync();"), '로그인 뒤 login-gate 구독 재연결이 그대로 있어야 한다');
  assert.ok(!/localStorage\.setItem\([^)]*pw/i.test(gate), '비밀번호를 저장하면 안 된다');
  assert.ok(html.includes('window.JISU_AUTH_GATE') && !/window\.JISU_AUTH_GATE\s*=\s*true/.test(html),
    '게이트 기본값(꺼짐)이 바뀌면 화면 동작이 달라진다');
});

test('A-4 인라인 스크립트 문법 — 재연결·자율토론·즉석표차트·창 닫기 X·자가검증 초지능·지도 1안/2안 전환·창고 3D 브리지·구역 사진 메타 색인·INBOUND 히어로 갤러리·임시 구역 전환 칩·야간 다크 글로우·폴라로이드 자동 감지·히어로 자동 간격을 포함해 83블록이 모두 정상이다', () => {
  const vm = require('node:vm');
  const re = /<script\b([^>]*)>([\s\S]*?)<\/script>/gi;
  let m, n = 0, errors = [];
  while ((m = re.exec(html))) {
    if (/\bsrc\s*=/.test(m[1] || '')) continue;
    if (!m[2].trim()) continue;
    n++;
    try { new vm.Script(m[2], { filename: 'inline-' + n + '.js' }); }
    catch (e) { errors.push(n + ': ' + e.message); }
  }
  assert.equal(n, 83, '인라인 블록 수가 달라졌다');   /* 2026-12-14: 창고 3D 브리지 블록 +1 · 2026-12-17: 77블록 · 2026-12-19: 구역 사진 메타 색인(jisuPhotoMeta) 블록 +1 = 78블록 · 2026-12-19: INBOUND 히어로 갤러리(inbound-hero-gallery-js) 블록 +1 = 79블록 · 2026-12-19: 1교대 임시 구역 전환 칩(temp-zone-switch-chip-js) 블록 +1 = 80블록 · 2026-12-20: 전 구역 야간 다크 글로우(inbound-night-glow-js) 블록 +1 = 81블록 · 2026-12-20: 폴라로이드 자동 감지(jisu-polaroid-autodetect-js) 블록 +1 = 82블록 · 2026-12-20: 히어로 자동 간격(jisu-hero-auto-gap-js) 블록 +1 = 83블록 */
  assert.deepEqual(errors, [], '인라인 문법 오류: ' + errors.join(' / '));
});

test('A-5 관리자 폰 첫 등록은 토큰 로그인 뒤에 쓴다 — 잠긴 규칙에서 조용히 실패하지 않게', () => {
  const i = gate.indexOf("if (device === 'mobile') {");
  assert.ok(i > 0, '모바일 관리자 로그인 분기가 없다');
  const seg = gate.slice(i, i + 1600);
  /* 2026-12-11: 관리자 비밀번호는 서버가 확인하고(verifyAdmin) 그 토큰으로만 로그인한다 */
  const linkAt = seg.indexOf('var link = applyAuthToken(v);');
  const saveAt = seg.indexOf('saveAdminDev({');
  assert.ok(linkAt > 0, '토큰 연결 호출이 없다');
  assert.ok(saveAt > linkAt, 'auth_admin/phone 쓰기가 토큰 로그인보다 먼저 나오면 잠긴 규칙에서 실패한다');
  assert.ok(seg.includes('link.then(saveReg, saveReg)'), '토큰 로그인 결과를 기다려 등록해야 한다');
});

test('A-6 화면 로그아웃은 Firebase 세션도 끝낸다 — 잠근 규칙에서 로그아웃한 기기가 DB 를 계속 읽지 않게', () => {
  assert.ok(gate.includes('function signOutFirebase()'), 'signOutFirebase 헬퍼가 없다');
  const adminOut = gate.slice(gate.indexOf('function logoutAdmin()'), gate.indexOf('function logoutAdmin()') + 600);
  assert.ok(adminOut.includes('signOutFirebase()'), '관리자 로그아웃에 세션 종료가 없다');
  const workerOut = gate.slice(gate.indexOf('function logoutWorker()'), gate.indexOf('function logoutWorker()') + 500);
  assert.ok(workerOut.includes('signOutFirebase()'), '작업자 로그아웃에 세션 종료가 없다');
  const other = gate.slice(gate.indexOf('function logoutByOtherDesktop()'), gate.indexOf('function logoutByOtherDesktop()') + 400);
  assert.ok(other.includes('signOutFirebase()'), '다른 PC 로그인으로 밀려날 때도 세션을 끝내야 한다');
});

test('A-6 저장된 세션으로 다시 들어온 기기 — Firebase 로그인 복구를 기다리고, 없으면 한 번만 알린다 (2026-12-12)', () => {
  /* 비밀번호를 저장하지 않으므로 서버 토큰을 혼자 발급할 수 없다.
     대신 ① 저장된 Firebase 로그인(onAuthStateChanged)을 먼저 기다리고
          ② 이번 화면에서 받아 둔 비밀번호(메모리)가 있을 때만 /api/session,
          ③ 둘 다 없으면 조용한 실패 대신 화면에 한 번 알리고 이벤트를 보낸다. */
  assert.ok(/function resumeAdminAuth\(\)/.test(gate), 'resumeAdminAuth 가 없다');
  const b = gate.slice(gate.indexOf('function resumeAdminAuth()'), gate.indexOf('function resumeAdminAuth()') + 2600);
  assert.ok(b.includes('auth.onAuthStateChanged'), '저장된 Firebase 로그인 복구를 기다리지 않는다');
  assert.ok(b.includes('setTimeout(function () { finish(false); }, 1500)'), '복구 대기 시간 제한이 없다');
  assert.ok(b.includes("S.authLink = 'needs-login'"), '복구 실패 상태를 남기지 않는다');
  assert.ok(b.includes('jisu:auth-missing'), '화면이 알 수 있는 이벤트가 없다');
  assert.ok(b.includes("toast('동기화 인증이 만료되었습니다. 한 번만 다시 로그인해 주세요.')"), '한 번 알림이 없다');
  assert.ok(b.includes("mode: (String(adminCreds.id) === DEV_ID ? 'dev' : 'admin')"), '메모리 비밀번호로만 재발급해야 한다');
  assert.equal(/S\.adminCreds/.test(gate), false, 'adminCreds 가 공개 state(S) 에 남아 있다');
  assert.ok(!/localStorage\.setItem\([^)]*adminCreds/i.test(gate), '비밀번호를 저장하면 안 된다');
  /* boot 의 저장 세션 경로에서 호출된다 */
  const boot = gate.slice(gate.indexOf('function boot()'), gate.indexOf('function boot()') + 2600);
  assert.ok(/if \(admin\) \{\s*\n\s*hideGate\(\);\s*\n\s*\/\* 2026-12-12[^\n]*\*\/\s*\n\s*try \{ resumeAdminAuth\(\); \}/.test(boot), 'boot 에서 resumeAdminAuth 를 부르지 않는다');
  assert.ok(/resumeAuth: function \(\)/.test(gate), '시험용 resumeAuth 노출이 없다');
});
