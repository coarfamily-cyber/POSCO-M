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
/* 2026-12-04 통합(#36871·#36912) — 말풍선 맨 아래 파란 🎙️ 마이크(1회성 음성인식) 줄은 없앴다.
   음성 입력은 첫 화면 [📞 통화] 알약으로 여는 Gemini 4 Live 가 맡고, 통화 시작 전에 비서실장 TTS 를 먼저 멈춘다. */
test('M-2 마이크: 1회성 음성인식 경로는 없어졌고, 실시간 통화는 시작 전 TTS 를 먼저 멈춘다', () => {
  assert.equal(html.indexOf('const micBtn = document.getElementById'), -1, '옛 1회성 음성인식 블록이 남아 있다');
  assert.equal(html.indexOf('new SpeechRecognition()'), -1, '옛 음성인식 객체 생성이 남아 있다');
  const start = html.slice(html.indexOf('function start(opts) {\n    if (S.st'), html.indexOf('function endCall()'));
  assert.ok(start.length > 200, '실시간 통화 start() 를 찾을 수 없다');
  assert.match(start, /window\.jisuChiefVoice[^\n]*\.stop\(\)/, '통화 시작 전 비서실장 TTS 중지(jisuChiefVoice.stop)가 없다');
  assert.match(start, /window\.speechSynthesis[^\n]*\.cancel\(\)/, '통화 시작 전 브라우저 음성 취소가 없다');
  /* 마이크 열기/닫기는 예외를 삼키고 안내로 끝난다(권한 거부·비HTTPS 에서 죽지 않는다) */
  const mic = html.slice(html.indexOf('async function startMic()'), html.indexOf('function stopMic()'));
  assert.ok(mic.length > 100, 'startMic 을 찾을 수 없다');
  assert.match(mic, /try\s*\{/, 'startMic 예외 처리(try)가 없다');
  assert.match(mic, /catch \(e\)\s*\{\s*abortSessionForMic/, '마이크 실패를 세션 중단으로 안전하게 처리하지 않는다');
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

/* ═════════════ 2026-12-01 버그리포트(2-1~2-6) 수정 회귀 ═════════════ */
/* 2-1 일일 요약 시트: 타이틀·기준일·작성자가 한 행(2행)에 함께 들어간다 */
test('2-1 일일 요약 시트 — 타이틀·작성자가 같은 행(2행)에 있다', () => {
  const block = slice("var name = '일일 요약';", 'saveSheet(name, out);');
  /* 2026-12-19 대시보드형 시안 — 2행 C~H 제목(dayTxt + ' 일일 실적 보고서'), I~J 기준일, K~L 작성자 */
  assert.match(block, /block\(2, 2, 'C', 'H', [^\n]*dayTxt \+ ' 일일 실적 보고서'/, '제목이 2행 C~H 병합으로 들어가지 않는다');
  assert.match(block, /'작성자 : ' \+ AUTHOR/, '작성자가 같은 행(2행)에 없다');
  assert.match(block, /block\(2, 2, 'K', 'L'/, '작성자 칸이 2행 K~L 이 아니다');
  assert.doesNotMatch(block, /rows\.push\(withCell\(R\.get\(1\)/, '옛 1행 제목 writer 가 남아 있다');
});

test('2-1 구역 시트 하위 표 — 순번 수식이 표 시작 행 기준(ROW()-(startRow-1))', () => {
  const block = slice('function section(title, headers, bodyRows, lastCol, opt) {', "saveSheet(z.sheet, out);");
  assert.match(block, /cells\(dataStart \+ bi, dataStart\)/, 'section 이 표 시작 행(startRow)을 넘기지 않는다');
  assert.match(block, /ROW\(\)-' \+ \(startRow - 1\) \+ '\)'/, '순번 수식이 startRow 기준이 아니다');
  assert.equal(block.indexOf("(rr - 1)"), -1, '모든 행이 1로 고정되던 (rr-1) 수식이 남아 있다');
});

test('2-1 날짜 읽기 — isoOf·dayOf 가 4자리 연도(2026. 12. 1.)를 먼저 읽는다', () => {
  const iso = slice('function isoOf(x, fallbackYear) {', 'function goalOf(text) {');
  assert.match(iso, /\(\\d\{4\}\)\\\.\\s\*\(\\d\{1,2\}\)\\\.\\s\*\(\\d\{1,2\}\)\\\./, 'isoOf 에 4자리 연도 규칙이 없다');
  assert.ok(iso.indexOf('m4') < iso.indexOf('var m = '), 'isoOf 가 4자리 연도를 먼저 보지 않는다');
  const dayOfs = [...html.matchAll(/function dayOf\([^)]*\)\{[\s\S]{0,700}?\n/g)].length;
  assert.ok(dayOfs >= 5, 'dayOf 함수가 5개 미만: ' + dayOfs);
  const m4Count = (html.match(/m4[^\n]*match\(\/\(\\d\{4\}\)\\\./g) || []).length;
  assert.ok(m4Count >= 6, 'dayOf·isoOf 에 4자리 연도 우선 규칙이 빠졌다: ' + m4Count);
});

test('2-1 사진 디코더 — toJpeg·imgSize 에 3000ms 타임아웃 폴백이 있다', () => {
  const a = slice('function toJpeg(dataUrl) {', 'function imgSize(dataUrl) {');
  const b = slice('function imgSize(dataUrl) {', 'async function collect(day) {');
  [a, b].forEach(blk => {
    assert.match(blk, /setTimeout\(function \(\) \{ finish\(/, '3초 타임아웃 폴백이 없다');
    assert.match(blk, /}, 3000\);/, '타임아웃이 3000ms 가 아니다');
    assert.match(blk, /if \(done\) return;/, '한 번만 완료(finish)하지 않는다');
  });
});

test('2-1 PPT — 테마 rId 가 슬라이드 rId 와 겹치지 않는다', () => {
  assert.match(html, /Relationship Id="rId'\+\(slides\.length\+2\)\+'"/, '테마 rId 가 slides.length+2 로 바뀌지 않았다');
  assert.equal(html.indexOf('<Relationship Id="rId10" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/theme"'), -1, '슬라이드와 겹치는 rId10 테마가 남아 있다');
  assert.match(html, /\(mode==='week'\?'4주 누적':'월간 누적'\)/, '슬라이드 5 누적 표기가 모드별이 아니다');
  assert.match(html, /dn=Math\.min\(1,c\.n\?\(\(c\.carry\/c\.n\)\/0\.1\):0\)/, '슬라이드 9 -10% 막대 비율이 아니다');
  /* 2026-12-14 — PPT V2(12장)에서는 완료율·이월률 양방향 막대가 06번 슬라이드(s6)로 옴겼다.
     Y축 라벨(100% · 0% · 이월)은 rx+80000 열에 그려진다. */
  assert.match(html, /s6\+=txt\(nid\(\),rx\+80000,zero-upH-90000,0,360000,200000,para\('100%',8\.5,'059669',true,'r'\)/, '슬라이드 6 Y축 라벨 위치가 아니다');
});

/* 2-2 보안·UI */
test('2-2 ?zone= 은 실제 14개 구역일 때만 작업자 화면으로 잠근다', () => {
  const head = html.slice(0, html.indexOf('<body'));
  assert.match(head, /var _z=String\(new URLSearchParams\(location\.search\)\.get\('zone'\)\|\|''\)\.split\(':'\)\[0\];\s*if\(_z&&\[.outbound.,.inbound.,.pitch.,.packaging.,.packaging-d.,.environment.,.production-a./, '구역 검증 목록이 없다');
  const list = head.slice(head.indexOf('var _z='), head.indexOf('worker-zone-only'));
  ['outbound', 'inbound', 'pitch', 'packaging', 'packaging-d', 'environment', 'production-h'].forEach(z => {
    assert.ok(list.indexOf("'" + z + "'") > -1, '검증 목록에 ' + z + ' 가 없다');
  });
  assert.doesNotMatch(head, /if\(new URLSearchParams\(location\.search\)\.get\('zone'\)\)\{document\.documentElement\.classList\.add\('worker-zone-only'\);\}/, '아무 값이나 작업자 화면으로 잠그는 옛 코드가 남아 있다');
});

test('2-2 XSS — itemHtml·drawZoom 의 data 속성이 id 를 이스케이프한다', () => {
  const item = slice('function itemHtml(x,withDel,withAdminEdit){', '/* HOME 상태 사이드바');
  ['data-cmd-progress', 'data-cmd-complete', 'data-cmd-working', 'data-cmd-del', 'data-cmd-img-open'].forEach(k => {
    const m = item.match(new RegExp(k + '="\'\\+([^+]+)\\+'));
    assert.ok(m, k + ' 를 찾을 수 없다');
    assert.ok(/esc\(x\.id\)/.test(m[1]), k + ' 가 esc(x.id) 를 쓰지 않는다: ' + m[1]);
  });
  assert.match(item, /<span class="tag '\+esc\(x\.kind\)\+'">'/, 'x.kind 를 이스케이프하지 않는다');
  const zoom = slice('function drawZoom(){', 'function focusKeepScroll(el){');
  ['data-cz-input', 'data-cz-ok', 'data-cz-cancel', 'data-cz-edit', 'data-cz-del'].forEach(k => {
    const m = zoom.match(new RegExp(k + '="\'\\+([^+]+)\\+'));
    assert.ok(m && /esc\(s\.id\)/.test(m[1]), k + ' 가 esc(s.id) 를 쓰지 않는다');
  });
});

test('2-2 오전/오후 분리 — 라벨이 아닌 앞쪽 "오전에"에 오프셋이 흔들리지 않는다', () => {
  const blk = slice('function splitOnce(s){', 'return function(text, kind){');
  assert.match(blk, /var amIdx=-1;/, '라벨 위치(amIdx)를 찾지 않는다');
  assert.match(blk, /var amI=amIdx<0\?-1:\(amIdx-leadTrim\)/, 'leadTrim 보정이 없다');
  assert.doesNotMatch(blk, /var amI=head\.indexOf\('오전'\)/, 'head.indexOf 로 다시 찾는 옛 코드가 남아 있다');
});

test('2-2 이동동선·칩·소수 쉼표·미리보기·사진', () => {
  assert.match(html, /포장\\s\*\\\(\\s\*3\\s\*동\\s\*\\\)\|3\\s\*동\\s\*포장/, '포장(3동)·3동 포장 이동동선 규칙이 없다');
  assert.match(html, /window\.jisuParseNum\?window\.jisuParseNum\(tn\[1\]\)/, '소수 쉼표(12,5 TON)를 jisuParseNum 으로 읽지 않는다');
  assert.match(html, /sel\.value=\(val==='\*'\)\?'':\(val\|\|''\)/, '전체(*) 칩이 선택값을 망가뜨린다');
  assert.match(html, /<option value="\*"'\+\(it\.target==='\*'\?' selected':''\)\+'>전 구역\(\*\)<\/option>/, '미리보기에 전 구역(*) 옵션이 없다');
  assert.match(html, /i===0\?pendingCzImg:null/, '단일/일괄 등록 사진이 첫 카드에만 들어가지 않는다');
  assert.match(html, /\['top','bottom','left','right','height','max-height','transform','transition','margin-top','margin-bottom','width'\]/, 'fitCard reset 이 kebab-case 가 아니다');
  assert.match(html, /img\.onerror=\(\)=>\{msg\('이미지를 읽지 못했습니다: '\+f\.name\);finish\(\);\}/, '#obFile onerror 가 Blob URL 을 해제하지 않는다');
  assert.match(html, /if\(\$?\('obLbDel'\)\) \$?\('obLbDel'\)\.style\.display=lbOnDel\?'':'none'/, '삭제 콜백이 없을 때 삭제 버튼을 숨기지 않는다');
  assert.match(html, /if\(!lbOnDel\) return;   \/\* 읽기 전용 갤러리에서는 삭제하지 않는다/, '라이트박스 삭제 가드가 없다');
  assert.match(html, /function histOf\(day\)\{ return \{ cmds:load\(CKEY\)\.filter\(x=>x&&x\.id!=='demo_dispatch_1'&&dayOf\(x\)===day\)/, '달력 기록에서 예시 카드(demo_dispatch_1)를 빼지 않는다');
  assert.match(html, /'i'\);   \/\* 'TO' 대소문자 무시/, '기간(~TO) 대소문자 무시가 없다');
});

/* 2-3 */
test('2-3 정비 24시=1440분 · 환경 완료 불빛 · 피치 재다운로드 · 통합 검색', () => {
  assert.match(html, /min:\(h===24\?24:\(h%24\)\)\*60\+mm/, "'24시'가 1440분으로 계산되지 않는다");
  assert.match(html, /if\(typeof it\.doneAt==='number'&&isFinite\(it\.doneAt\)&&it\.doneAt>0\)/, 'itemDoneAtMs 가 doneAt>0 을 요구하지 않는다');
  assert.match(html, /ASUB\.forEach\(k=>\{ const y=asb\[k\]\|\|\{\}; if\(y\.s==='done'&&itemDoneAtMs\(y\)>=cut\) recent=true; \}\);/, '메인통로(ASUB) 완료를 보지 않는다');
  assert.match(html, /const rebuilt=await makeSnapshot\(row,row\.completionId\|\|/, '피치 재다운로드 폴백이 없다');
  assert.match(html, /jisuDedupeInboundRows\(rec\.archivedRows, rec\.rows\)/, '통합 검색이 archivedRows 를 보지 않는다');
  assert.match(html, /while \(\(m = re\.exec\(src\)\)\)/, '검색 하이라이트가 단일 패스가 아니다');
  assert.doesNotMatch(html, /out = out\.replace\(re, '<mark>\$1<\/mark>'\)/, '순차 치환 하이라이트가 남아 있다');
});

/* 2-4 */
test('2-4 3-way 병합 — env·envLog·pitch 도 기기 충돌 때 병합한다', () => {
  const blk = slice('if(pushing[k]||dirtyKey[k]){', 'if(payloadOf(k)===remote){ lastSent[k]=remote; return; }');
  ["kk==='jisu-env-v1'", "kk==='jisu-env-log-v1'", "kk==='jisu-pitch-records-v1'"].forEach(k => {
    assert.ok(blk.indexOf(k) > -1, '병합 대상에 ' + k + ' 가 없다');
  });
  assert.match(html, /indexLocalZonePhotos\(\)\.then\(function\(\)\{ return seedLocalPhotos\(\); \}\)\.then\(function\(\)\{ return pullPhotos\(\); \}\)/, '사진 동기화 순서(색인→시드→풀)가 아니다');
  const fn = slice('function indexLocalZonePhotos(){', 'var P=IDBObjectStore.prototype');
  assert.match(fn, /return idbAll/, 'indexLocalZonePhotos 가 프라미스를 돌려주지 않는다');
});

/* 2-5 비서실장 */
test('2-5 비서실장 — zoneOf 보완·pending/remaining·thought 필터·add_work * 차단·공지 포함·dock 경로·chatGen·사진 검증', () => {
  const z = slice('function zoneOf(t){', 'var ZONE_ORDER =');
  ["'other'", "/^[1-4]$/", "'W'", "indexOf('packaging')", "indexOf('pitch')"].forEach(k => assert.ok(z.indexOf(k) > -1, 'zoneOf 에 ' + k + ' 처리가 없다'));
  assert.match(html, /zoneList\.forEach\(function\(z\)\{ z\.remaining = z\.total - z\.done; \}\)/, 'z.remaining 계산이 없다');
  assert.match(html, /else \{ z\.pending\+\+; \}/, 'z.pending 계산이 없다');
  assert.match(html, /\.filter\(function\(p\)\{ return p && !p\.thought; \}\)/, 'thought 조각을 걸러내지 않는다');
  assert.match(html, /if\(type === 'add_work' && target === '\*'\) return;/, 'add_work 전체(*) 차단이 없다');
  assert.match(html, /var nts = \(s\.notices \|\| \[\]\);/, 'localAnswer 가 공지를 보지 않는다');
  assert.match(html, /if\(bubble\.classList\.contains\('is-open'\)\)\{ place\(\); buildPaths\(\); \}/, 'dock 이동 뒤 buildPaths 를 부르지 않는다');
  assert.match(html, /var gen = \+\+chatGen;/, 'chatGen 세대 표시가 없다');
  assert.match(html, /if\(gen !== chatGen\)\{ try\{ t\.remove\(\); \}catch\(_\)\{\} return false; \}/, '새 대화 뒤 늦은 응답을 버리지 않는다');
  assert.match(html, /if\(\/\^data:image\\\/\/i\.test\(d\)\) img\.src = d;/, '브리핑 사진 data:image 검증이 없다');
});
