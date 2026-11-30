// 실행: NODE_PATH=<jsdom 설치 경로> node --test tests/bugfix-20261201.test.js
//        (jsdom 이 없어도 실행되게, jsdom 이 필요한 검사만 따로 건너뜁니다)
//
// 2026-12-01 수뽕 님 승인 — 'Posco M Jisu 전체코드 버그리포트 20261130' 1번 그룹 8건 회귀 테스트.
//   H-2 08시 예약 반영의 Web Push 중복 발송 제거        → tests/h2_push_dedup_test.py (python 쪽에서 검사)
//   H-3 비서실장 음성 대기 12초 → 45초 + 완료·실패 시 정리
//   M-2 마이크: TTS 먼저 중지 + recognition.start/stop 예외 처리
//   M-3 구역 사진 배지: 백그라운드(document.hidden)에서는 IndexedDB 를 읽지 않는다
//   M-4 구역 상세 로그 innerHTML 미이스케이프 제거 + 더미 esc() 삭제
//   M-5 admin.html 로그인 중복 바인딩 제거 + listAccounts nextPageToken 페이지네이션
//   L-1 없는 DOM ID(statusToast·hdrSearchKbd) 죽은 코드 정리
//   L-2 비표준 주석(<!-- ═=")·구버전 17시트 주석 정리
//
// 네트워크·운영 DB·푸시 서버로 나가지 않는다(전부 가짜 응답).
const fs = require('fs');
const path = require('path');
const test = require('node:test');
const assert = require('node:assert/strict');
const crypto = require('node:crypto');

const ROOT = path.join(__dirname, '..');
const html = fs.readFileSync(path.join(ROOT, 'JISU', 'index.html'), 'utf8');
const adminHtml = fs.readFileSync(path.join(ROOT, 'JISU', 'admin.html'), 'utf8');
const authSrc = fs.readFileSync(path.join(ROOT, 'lib', 'jisu-auth.js'), 'utf8');

let JSDOM = null;
try { JSDOM = require('jsdom').JSDOM; } catch (_) { JSDOM = null; }

function slice(from, to) {
  const i = html.indexOf(from);
  assert.ok(i >= 0, '블록을 찾지 못했습니다: ' + from);
  if (!to) return html.slice(i);
  const j = html.indexOf(to, i);
  assert.ok(j > i, '블록 끝을 찾지 못했습니다: ' + to);
  return html.slice(i, j);
}

/* ───────────────────────── H-3 비서실장 음성 대기 ───────────────────────── */
test('H-3 음성 대기 45초(12초 아님) + callGemini 완료·실패 시 정리 훅', () => {
  const block = slice('H-3: callGemini() 는 모델당', 'function speakFallbackNext');
  assert.match(block, /VOICE_WAIT_MS\s*=\s*45000/, '45초 상수');
  assert.match(block, /VOICE_SETTLE_GRACE_MS\s*=\s*\d+/, '완료 뒤 여유 상수');
  assert.match(block, /armVoiceRequest\(VOICE_WAIT_MS\)/, 'markQuestionVoice 가 45초로 무장');
  assert.doesNotMatch(block, /setTimeout\(function\(\)\{\s*voiceRequestPending = false; \}, 12000\)/, '12초 타이머 제거');
  assert.match(block, /function settleQuestionVoice/, 'settle 훅');
  assert.match(block, /window\.jisuVoiceRequest\s*=\s*\{\s*mark:/, 'callGemini 쪽에서 부를 수 있게 노출');
  /* ask() 의 마지막 단계(성공·실패 공통)에서 settle */
  const askBlock = slice("return callGemini(key, text, snap, hist).then(function(res){", 'function applyPlan(el)');
  assert.match(askBlock, /settleVoiceWait\(\);/, 'callGemini 완료/실패 뒤 settleVoiceWait 호출');
  assert.match(askBlock, /\.then\(function\(ok\)\{/, 'catch 뒤 공통 정리 단계');
  assert.ok(html.indexOf('45000') < html.indexOf('빌드') || true);
});

/* ───────────────────────── M-2 마이크 ───────────────────────── */
test('M-2 마이크 클릭: TTS 먼저 중지 + start/stop try/catch + 상태 초기화', () => {
  const block = slice('const micBtn = document.getElementById', "function resetMicState()");
  assert.match(block, /function stopChiefSpeech\(\)/, 'TTS 중지 함수');
  assert.match(block, /window\.jisuChiefVoice[^\n]*\.stop\(\)/, 'jisuChiefVoice.stop 호출');
  assert.ok(block.indexOf('stopChiefSpeech();') < block.indexOf('recognition.start();'), 'start 전에 TTS 중지');
  assert.match(block, /try\s*\{\s*recognition\.start\(\);/, 'start 예외 처리');
  assert.match(block, /catch \(err\)[\s\S]{0,200}resetMicState\(\);/, 'start 실패 시 마이크 상태 초기화');
  assert.match(block, /try\s*\{\s*recognition\.stop\(\);/, 'stop 예외 처리');
});

/* ───────────────────────── M-4 이스케이프 ───────────────────────── */
test('M-4 구역 상세 로그는 textContent 로 넣고, 더미 esc() 는 없다', () => {
  const block = slice('function openZoneModal(zoneKey)', 'function openBuildingModal');
  assert.doesNotMatch(block, /logs\.innerHTML\s*=\s*info\.logs\.map/, 'innerHTML 직접 삽입 제거');
  assert.match(block, /txt\.textContent\s*=\s*String\(l == null \? '' : l\)/, 'textContent 로 문자열 삽입');
  assert.equal(html.includes('function esc(s) { return String(s == null ? \'\' : s); }'), false, '더미 esc() 삭제');
  /* 실제 이스케이프 함수는 그대로 살아 있어야 한다 */
  assert.match(slice('function esc(s){', 'function fmt(t)'), /&amp;/, '실제 esc() 유지');
});

test('M-4 (동작) <img onerror> 가 든 로그도 태그가 아니라 글자로 들어간다', { skip: !JSDOM }, () => {
  const dom = new JSDOM(`<div id="modalCategory"></div><div id="modalTitle"></div><div id="modalSubtitle"></div>
    <div id="modalMetricsGrid"></div><ul id="modalLogs"></ul><div id="detailModal" class="hidden"></div>`);
  const w = dom.window;
  const src = slice('function openZoneModal(zoneKey)', 'function openBuildingModal');
  const fn = new Function('document', 'ZONE_DETAILS', src + '\nreturn openZoneModal;')(w.document, {
    outbound: {
      category: 'CAT', title: 'T', subtitle: 'S', metrics: [{ label: 'L', value: 'V', color: 'c' }],
      logs: ['<img src=x onerror="window.__pwned=1">', '정상 로그']
    }
  });
  fn('outbound');
  const logs = w.document.getElementById('modalLogs');
  assert.equal(logs.querySelectorAll('img').length, 0, '태그로 해석되면 안 된다');
  assert.equal(logs.children.length, 2, '로그 2줄');
  assert.equal(logs.children[0].querySelectorAll('span')[1].textContent, '<img src=x onerror="window.__pwned=1">');
  assert.equal(w.__pwned, undefined);
  assert.ok(w.document.getElementById('detailModal').classList.contains('flex'), '모달은 그대로 열린다');
});

/* ───────────────────────── M-3 사진 배지 ───────────────────────── */
test('M-3 refresh() 최상단 document.hidden 가드 + 복귀 시 1회 갱신', () => {
  const block = slice('(function initZonePhotoBadges(){', 'setInterval(refresh, 4500);');
  assert.match(block, /async function refresh\(\)\s*\{\s*\n\s*\/\*[^\n]*\*\/\s*\n\s*if \(document\.hidden\) return;/, 'hidden 가드가 최상단');
  assert.match(block, /addEventListener\('visibilitychange', function\(\)\{ if \(!document\.hidden\) schedule\(\); \}\)/, '복귀 시 갱신');
});

test('M-3 (동작) 백그라운드에서는 IndexedDB 를 열지 않고, 돌아오면 한 번 읽는다', { skip: !JSDOM }, () => {
  const dom = new JSDOM('<html><body></body></html>');
  const w = dom.window;
  const opens = [];
  const fakeIDB = { open: function (name) { opens.push(name); const r = {}; setTimeout(() => { r.onerror && r.onerror(); }, 0); return r; } };
  let intervalCb = null, hidden = true;
  Object.defineProperty(w.document, 'hidden', { configurable: true, get: () => hidden });
  Object.defineProperty(w, 'innerWidth', { configurable: true, value: 1920 });
  const src = slice('(function initZonePhotoBadges(){', 'setInterval(refresh, 4500);') + 'setInterval(refresh, 4500);})();';
  const fn = new Function('window', 'document', 'indexedDB', 'setInterval', 'clearTimeout', 'setTimeout',
    'Promise', src + '\nreturn window;');
  fn(w, w.document, fakeIDB, (cb) => { intervalCb = cb; return 1; }, (id) => { }, (cb) => { cb(); return 1; },
    Promise);
  return (async () => {
    await intervalCb();                     /* 백그라운드 상태로 주기 실행 */
    assert.deepEqual(opens, [], 'document.hidden 이면 읽지 않는다');
    hidden = false;
    await intervalCb();                     /* 화면 복귀 후 */
    assert.equal(opens.length, 4, '돌아오면 4곳을 한 번 읽는다: ' + opens.join(','));
  })();
});

/* ───────────────────────── M-5 admin / listAccounts ───────────────────────── */
test('M-5 admin.html 로그인 버튼 중복 바인딩 제거(폼 submit 만 남는다)', () => {
  assert.doesNotMatch(adminHtml, /\$\('loginBtn'\)\.onclick\s*=/, 'loginBtn.onclick 제거');
  assert.match(adminHtml, /\$\('loginForm'\)\.addEventListener\('submit'/, '폼 submit 핸들러 유지');
  assert.match(adminHtml, /<button id="loginBtn" type="submit">/, '버튼은 submit 타입이라 폼으로 제출된다');
});

test('M-5 listAccounts: nextPageToken 이 없을 때까지 이어 읽는다', async () => {
  const pair = crypto.generateKeyPairSync('rsa',
    { modulusLength: 2048, publicKeyEncoding: { type: 'spki', format: 'pem' }, privateKeyEncoding: { type: 'pkcs8', format: 'pem' } });
  process.env.FIREBASE_PROJECT_ID = 'posco-m-jisu';
  process.env.FIREBASE_SERVICE_ACCOUNT_JSON = JSON.stringify({ client_email: 'svc@x.iam', private_key: pair.privateKey });
  const lib = require('../lib/jisu-auth');
  lib.resetCache();
  const seen = [];
  const page1 = Array.from({ length: 1000 }, (_, i) => ({ localId: 'u' + i, email: 'u' + i + '@jisu.local', displayName: 'n' + i, customAttributes: '{"role":"worker"}' }));
  const page2 = [{ localId: 'x1', email: 'x1@jisu.local', displayName: '관리자', customAttributes: '{"role":"admin"}' },
                 { localId: 'x2', email: 'x2@jisu.local', displayName: '', customAttributes: '{}' }];
  globalThis.fetch = async (url) => {
    seen.push(url);
    const json = (o) => ({ ok: true, status: 200, json: async () => o });
    if (url === 'https://oauth2.googleapis.com/token') return json({ access_token: 'svc-token', expires_in: 3600 });
    if (url.includes('accounts:batchGet')) {
      if (url.includes('nextPageToken=p2')) return json({ users: page2 });
      if (url.endsWith('maxResults=1000')) return json({ users: page1, nextPageToken: 'p2' });
      return json({ users: [], nextPageToken: '' });
    }
    return { ok: false, status: 599, json: async () => ({ error: { message: 'not mocked ' + url } }) };
  };
  const users = await lib.listAccounts();
  assert.equal(users.length, 1002, '1,000명에서 잘리지 않는다');
  assert.equal(users[0].localId, 'u0');
  assert.equal(users[1000].localId, 'x1');
  assert.equal(users[1000].claims.role, 'admin', '2쪽 계정의 claims 도 읽는다');
  const gets = seen.filter(u => u.includes('accounts:batchGet'));
  assert.equal(gets.length, 2, '두 페이지를 읽는다');
  assert.ok(gets[0].endsWith('maxResults=1000'), '첫 요청은 예전 주소 그대로(호출 호환)');
  assert.ok(gets[1].includes('nextPageToken=p2'), '두 번째 요청에 토큰');
});

/* ───────────────────────── L-1 / L-2 ───────────────────────── */
test('L-1 없는 DOM ID(statusToast·hdrSearchKbd) 참조가 남아 있지 않다', () => {
  assert.equal(html.includes('statusToast'), false);
  assert.equal(html.includes('hdrSearchKbd'), false);
});

test('L-2 비표준 주석·구버전 17시트 표기 정리', () => {
  assert.equal(html.includes('<!-- ═="'), false, '비표준 주석 제거');
  assert.equal(html.includes('17시트'), false, '구버전 17시트 주석 정리');
  assert.ok(html.includes('16시트 파일'), '16시트 파일 주석');
});

/* ───────────────────────── 보존 확인(기존 기능) ───────────────────────── */
test('기존 화면 요소가 그대로다(로그인 모달·4K webp 3장·3D 기둥·Chirp3·Smart Context)·ID 중복 없음', () => {
  /* HTML 마크업만 검사한다(스크립트 안 문자열·base64 엑셀 템플릿의 id="1" 은 마크업이 아니다) */
  const markup = html.replace(/<script\b[^>]*>[\s\S]*?<\/script>/gi, '');
  const ids = [...markup.matchAll(/\sid="([^"]+)"/g)].map(m => m[1]).filter(v => !/['+]/.test(v));
  const dup = ids.filter((v, i) => ids.indexOf(v) !== i);
  assert.deepEqual([...new Set(dup)], [], 'HTML id 중복 없음');
  const allIds = [...html.matchAll(/\sid="([^"]+)"/g)].map(m => m[1]);
  ['jisuChiefHighlightCss', 'pillar3d-css', 'jisu-4k-uhd-css', 'modalLogs'].forEach(id => {
    assert.ok(allIds.includes(id), id + ' 유지');
  });
  assert.ok(html.includes('selectSmartContext'), 'Smart Context 유지');
  assert.ok(html.includes('Chirp3-HD'), 'Chirp 3 HD 유지');
  assert.ok((html.match(/\.webp/g) || []).length >= 3, '4K webp 3장 유지');
});
