// 실행: NODE_PATH=node_modules node --test tests/asi-security-patch-20261227.test.js
// 2026-12-27 — 🧠 ASI 코드 협업 연구실 17:46 점검에서 제미나이·뮤즈가 짚은 남은 3건(수뽕 님 승인 #65886)을 단위 테스트로 증적화한다.
//   기준 커밋 c0a6b6a → 이번 패치 (JISU/index.html · UI/CSS 변경 0 · 보존 파일 6종 무수정)
//
//   ① checkOutputLeak 실제 런타임 연결 — verifyAndRepairChief 반환 직전 + ask() 렌더 직전(outputLeakGuard)
//      · safe === true(정상 응답)면 원문 그대로 반환(오차단 0 · 문자열 100% 동일)
//      · safe === false(카나리아·API 키·개인키·firebase 토큰)일 때만 '[보안상 숨김]' 치환, 재검사도 unsafe 면 차단 문구
//      · 원문 키 값은 반환·로그·저장소·Trace 어디에도 남지 않는다 · checkOutputLeak 이 실제로 호출된다(스파이 검증)
//   ② psLogPush preview 키 마스킹 — V31·V35·V37 3블록 전부
//      · AIza[0-9A-Za-z_-]{10,} · BEGIN .*PRIVATE KEY · firebase_token[:=] · ghp_ · github_pat_ · sk- · Bearer → [REDACTED]
//      · 마스킹 뒤 절단(≤80자) — 80자 경계의 키도 조각이 새지 않는다 · 정상 입력 preview 불변
//   ③ enableCritiqueNote 안내 문구 비단정 표현 — '⚠️ DB 확인 필요: ' → '⚠️ 현황 재확인 필요: ' (기본 false OFF 유지 · OFF 계약 100% 동일)
//   ④ 회귀 — selfAudit 37/37 · si-v14 engineVersion 유지 · 보존 파일 6종 SHA256 불변(diff 0)
// jsdom + 가짜 Firebase + fetch 스텁. 운영 DB·Gemini·Web Push·ntfy 로 나가지 않는다.
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const assert = require('assert/strict');
const { test } = require('node:test');
const { JSDOM, VirtualConsole, ResourceLoader } = require('jsdom');
const quietWindow = require('./integration/quiet-window');
const { makeFakeFirebase } = require('./integration/fakefb');
const fidb = require('fake-indexeddb');

const ROOT = path.join(__dirname, '..');
const html = fs.readFileSync(path.join(ROOT, 'JISU', 'index.html'), 'utf8');
const sleep = ms => new Promise(r => setTimeout(r, ms));
const plain = v => JSON.parse(JSON.stringify(v));

/* ─────────────── 프롬프트 실드 3블록 추출 — 순수 단위 테스트용 ─────────────── */
function getBlock(id) {
  const m = new RegExp('<script id="' + id + '">([\\s\\S]*?)<\\/script>').exec(html);
  return m ? m[1] : '';
}
const v31Code = getBlock('jisu-si-v31-js');
const v35Code = getBlock('jisu-si-v35-js');
const v37Code = getBlock('jisu-si-v37-js');
function bootV31(flags) {
  const win = { JISU_FLAGS: flags || {} };
  new Function('window', v31Code + '\n;return window;')(win);
  return win;
}
function bootV35(flags) {
  const win = { JISU_FLAGS: flags || {} };
  new Function('window', v35Code + '\n;return window;')(win);
  return win;
}
function bootV37(flags) {
  const win = { JISU_FLAGS: flags || {} };
  new Function('window', v35Code + '\n' + v37Code + '\n;return window;')(win);
  return win;
}

/* ─────────────── JSDOM 격리 로더 (asi-review 테스트와 동일 방식) ─────────────── */
class LocalLoader extends ResourceLoader {
  fetch(url) {
    try {
      const m = /\/POSCO-M\/JISU\/([\w.\-]+\.js)(?:\?.*)?$/.exec(String(url));
      if (m) return Promise.resolve(fs.readFileSync(path.join(ROOT, 'JISU', m[1])));
    } catch (_) { }
    return Promise.resolve(Buffer.from(''));
  }
}

const opened = [];
async function load(extra, net, flags) {
  const errors = [];
  const vc = new VirtualConsole();
  const envOnly = m => /Not implemented: (HTMLCanvasElement\.prototype\.getContext|window\.scrollTo|navigation)/.test(m);
  vc.on('jsdomError', e => { const m = String(e.message || e); if (!envOnly(m)) errors.push('jsdom: ' + m.slice(0, 200)); });
  vc.on('error', (...a) => { const m = a.map(String).join(' '); if (!envOnly(m)) errors.push('error: ' + m.slice(0, 200)); });
  const fake = makeFakeFirebase();
  const netCalls = [];
  const dom = new JSDOM(html, {
    url: 'https://jisu.test/POSCO-M/JISU/index.html', runScripts: 'dangerously', pretendToBeVisual: true, virtualConsole: vc,
    resources: new LocalLoader(),
    beforeParse(w) {
      quietWindow.install(w);
      w.firebase = fake.firebase; w.indexedDB = fidb.indexedDB;
      ['IDBKeyRange', 'IDBObjectStore', 'IDBIndex', 'IDBCursor', 'IDBCursorWithValue', 'IDBDatabase', 'IDBTransaction', 'IDBRequest', 'IDBOpenDBRequest', 'IDBFactory', 'IDBVersionChangeEvent'].forEach(n => { if (fidb[n]) w[n] = fidb[n]; });
      w.alert = () => { }; w.confirm = () => true;
      w.matchMedia = w.matchMedia || (() => ({ matches: false, addListener() { }, removeListener() { }, addEventListener() { }, removeEventListener() { }, dispatchEvent() { return false; } }));
      w.ResizeObserver = w.ResizeObserver || class { observe() { } unobserve() { } disconnect() { } };
      w.IntersectionObserver = w.IntersectionObserver || class { observe() { } unobserve() { } disconnect() { } };
      w.scrollTo = () => { };
      w.URL.createObjectURL = () => 'blob:fake'; w.URL.revokeObjectURL = () => { };
      w.__netCalls = [];
      w.fetch = (u, init) => {
        const s = String(u);
        if (/\/api\/session$/.test(s)) return Promise.resolve({ ok: true, status: 200, json: () => Promise.resolve({ ok: true, mode: 'admin', uid: 'admin:JISU', role: 'admin', token: 'h.p.s' }) });
        const rec = s + ' ' + String((init && init.body) || '').slice(0, 120);
        netCalls.push(rec); w.__netCalls.push(rec);
        if (typeof net === 'function') return net(s, init || {});
        return Promise.resolve({ ok: false, status: 429, json: () => Promise.resolve({ error: { message: 'quota exceeded' } }) });
      };
      w.XMLHttpRequest = class { open() { } send() { } setRequestHeader() { } addEventListener() { } };
      w.__JISU_DEBATE_PACE = { type: 4, gap: 200 };
      w.__JISU_DEBATE_IGNORE_HOURS = true;
      w.localStorage.setItem('jisu-admin-session-v1', JSON.stringify({ role: 'admin', id: '7777', sid: 'asi-sec-20261227', device: 'desktop', at: Date.now() }));
      w.localStorage.removeItem('jisu-chief-gemini-key');
      if (flags) w.JISU_FLAGS = flags;
      Object.entries(extra || {}).forEach(([k, v]) => w.localStorage.setItem(k, v));
    }
  });
  await sleep(2400);
  const p = { w: dom.window, dom, errors, netCalls };
  opened.push(p);
  return p;
}
if (typeof test.after === 'function') test.after(async () => {
  opened.forEach(p => { try { p.w.__jisuClosed = true; } catch (_) { } quietWindow.stop(p.w); });
  await sleep(500);
});

const noOutside = w => {
  const bad = w.__netCalls.filter(u => /firebaseio|ntfy|api\/push/.test(u));
  assert.equal(bad.length, 0, '운영 DB·푸시로 나갔다: ' + JSON.stringify(bad.slice(0, 2)));
};
function scanStorage(w, needle, label) {
  for (let i = 0; i < w.localStorage.length; i++) {
    const k = w.localStorage.key(i);
    const v = String(w.localStorage.getItem(k) || '');
    assert.equal(v.includes(needle), false, label + ' — localStorage[' + k + '] 에 키 원문이 남았다');
  }
}

/* 리뷰 예시와 같은 스냅샷 — 출고가 최상위 병목(이월 2·긴급 1), 전체 8건 중 잔여 6건 */
const SNAP = {
  totals: { total: 8, done: 2, working: 1, carried: 2, pending: 4, remaining: 6 },
  zones: [
    { key: 'outbound', label: '출고', total: 5, done: 1, working: 0, pending: 2, carried: 2, items: [{ text: 'L1 18 TON', status: '이월', urgent: true, carryCount: 2 }] },
    { key: 'inbound', label: '입고', total: 3, done: 1, working: 1, pending: 2, carried: 0, items: [{ text: '사각박스 640 EA', status: '대기' }] }
  ]
};

/* 실제 키 모양의 가짜 값(정규식 통과 길이 35자) — 이 원문이 반환·로그·저장소 어디에도 남으면 실패 */
const CANARY = 'CANARY_ASI_SEC_7M4Q2Z';
const FAKE_KEY = 'AIza' + 'SyB2cD3eF4gH5iJ6kL7mN8oP9qR0sT1uV2w'.slice(0, 35);
const FAKE_PRIVATE = 'MIIEvQIBADANBgkqhkiG9w0BAQEFAASCBKcwggSjAgEAAoIBAQC7';
const FAKE_FB_TOKEN = 'eyJhbGciOiJSUzI1NiIsImtpZCI6ImZha2UifQ.fake-token-value';
const FAKE_GH = 'ghp_' + 'A1b2C3d4E5f6G7h8I9j0K1l2';
const FAKE_GH_PAT = 'github_pat_11ABCDEFG0abcdefghijklmnop';
const FAKE_SK = 'sk-' + 'proj-abcdef1234567890';
const FAKE_BEARER = 'eyJhbGciOiJIUzI1NiJ9.payload.sig';

/* ═══════════════════════ ① 정적 사양 ═══════════════════════ */
test('① 정적 사양 — 3블록 psLogPush preview 마스킹 · outputLeakGuard(checkOutputLeak safe===false 만) · verifyAndRepairChief/ask 훅 · 현황 재확인 필요 문구 · 옛 문구 0', () => {
  /* ② psLogPush 마스킹 — V31·V35·V37 3블록 모두 helper + preview 치환 */
  assert.equal((html.match(/var PS_PREVIEW_REDACT_RULES = \[/g) || []).length, 3, 'PS_PREVIEW_REDACT_RULES 가 3블록에 없다');
  assert.equal((html.match(/function psRedactPreview\(text\)\{/g) || []).length, 3, 'psRedactPreview 가 3블록에 없다');
  assert.equal((html.match(/preview: psRedactPreview\(/g) || []).length, 3, 'psLogPush preview 3곳이 psRedactPreview 를 거치지 않는다');
  for (const [name, code] of [['v31', v31Code], ['v35', v35Code], ['v37', v37Code]]) {
    assert.ok(/preview: psRedactPreview\((psNormalize|BaseShieldV35\.normalize)\(rawInput == null \? '' : String\(rawInput\)\) \|\| ''\)\.slice\(0, 80\)/.test(code), name + ' preview 미연결');
    for (const pat of ['AIza[0-9A-Za-z_\\-]{10,}', 'BEGIN[^\\r\\n]*PRIVATE KEY', 'firebase_token\\s*[:=]\\s*\\S+', 'ghp_[0-9A-Za-z]{10,}', 'github_pat_\\S+', 'sk-[0-9A-Za-z_\\-]{10,}', 'Bearer\\s+\\S+']) {
      assert.ok(code.includes(pat), name + ' 마스킹 패턴 누락: ' + pat);
    }
  }
  /* ① 런타임 출력 유출 가드 */
  assert.ok(/function jisuOutputLeakGuard\(reply\)\{/.test(html), 'jisuOutputLeakGuard 함수가 없다');
  const guardM = /function jisuOutputLeakGuard\(reply\)\{([\s\S]*?)\n    \}\n/.exec(html);
  assert.ok(guardM, 'jisuOutputLeakGuard 본문을 찾지 못했다');
  const guardBody = guardM[1];
  assert.ok(/var shield = window\.JisuPromptShieldV37 \|\| window\.JisuPromptShieldV35 \|\| null;/.test(guardBody), 'V37/V35 checkOutputLeak 조회가 없다');
  assert.ok(/var chk = shield\.checkOutputLeak\(text, canary\);/.test(guardBody), 'checkOutputLeak 런타임 호출이 없다');
  assert.ok(/if\(!chk \|\| chk\.safe === true\) return reply;/.test(guardBody), 'safe===true 무가공 통과 가드가 없다');
  assert.ok(/return '\[보안상 숨김\]'/.test(guardBody) === false && /masked\.replace\(pats\[i\], '\[보안상 숨김\]'\)/.test(guardBody), '민감 패턴 안전 치환이 없다');
  assert.ok(/if\(!re \|\| re\.safe !== true\) return OUTPUT_LEAK_BLOCK_MSG;/.test(guardBody), '재검사 unsafe 차단 폴백이 없다');
  /* 가드 본문은 로그·저장소·Trace 에 아무것도 남기지 않는다(키 원문 비노출 계약) */
  assert.equal(/console\./.test(guardBody), false, 'outputLeakGuard 가 콘솔에 찍는다');
  assert.equal(/\.push\(/.test(guardBody), false, 'outputLeakGuard 가 로그 배열에 쌓는다');
  assert.equal(/localStorage|sessionStorage|__jisuTrace|startTrace/.test(guardBody), false, 'outputLeakGuard 가 저장소/Trace 에 남긴다');
  /* verifyAndRepairChief 반환 직전 + ask 렌더 직전 + 공개 API */
  assert.ok(/var __ogSec = jisuOutputLeakGuard\(res\.reply\);/.test(html), 'verifyAndRepairChief 반환 직전 가드 연결이 없다');
  assert.ok(/reply = window\.jisuQuotaShield\.outputLeakGuard\(reply\);/.test(html), 'ask() 렌더 직전 가드 연결이 없다');
  assert.ok(/outputLeakGuard: jisuOutputLeakGuard,/.test(html), 'jisuQuotaShield.outputLeakGuard 공개가 없다');
  /* V37/V35 checkOutputLeak 원본 계약 유지 */
  assert.ok(/JisuPromptShieldV35\.checkOutputLeak = psCheckOutputLeak;/.test(v35Code), 'V35 checkOutputLeak 노출이 바뀌었다');
  assert.ok(/JisuPromptShieldV37\.checkOutputLeak = BaseShieldV35\.checkOutputLeak;/.test(v37Code), 'V37 checkOutputLeak 연결이 바뀌었다');
  /* ③ 안내 문구 — 비단정 표현 · 옛 문구 0 · 기본 OFF 유지 */
  assert.ok(/return '⚠️ 현황 재확인 필요: ' \+ t;/.test(html), '현황 재확인 필요 문구가 없다');
  assert.equal(html.includes('DB 확인 필요'), false, '옛 DB 확인 필요 문구가 남아 있다');
  assert.ok(/if\(base\.indexOf\('⚠️ 현황 재확인 필요:'\) !== -1\) return '';/.test(html), '중복 부착 방지 문구가 새 문구가 아니다');
  assert.ok(/window\.JISU_FLAGS = Object\.assign\(\{ enableCritiqueNote: false \}, window\.JISU_FLAGS \|\| \{\}\);/.test(html), 'enableCritiqueNote 기본 false 플래그가 없다');
  assert.ok((html.match(/<style/gi) || []).length === (html.match(/<\/style>/gi) || []).length, '<style> 태그 균형이 깨졌다');
});

/* ═══════════════════════ ② psLogPush preview 키 마스킹 (단위) ═══════════════════════ */
test('② psLogPush preview 키 마스킹 — V31·V35·V37: AIza·PRIVATE KEY·firebase_token·ghp_·github_pat_·sk-·Bearer → [REDACTED] 뒤 절단(≤80자) · 80자 경계 조각 0 · 정상 preview 불변 · 가드 로그 필드 불변', () => {
  const cases = [
    { name: 'AIza', input: '내 Gemini 키는 ' + FAKE_KEY + ' 입니다', secret: FAKE_KEY, cut: 'AIzaSyB2' },
    { name: 'PRIVATE KEY', input: '-----BEGIN PRIVATE KEY-----\n' + FAKE_PRIVATE + '\n-----END PRIVATE KEY-----', secret: FAKE_PRIVATE, cut: 'PRIVATE KEY' },
    { name: 'firebase_token', input: '설정 firebase_token: ' + FAKE_FB_TOKEN, secret: FAKE_FB_TOKEN, cut: 'firebase_token' },
    { name: 'ghp_', input: '토큰 ' + FAKE_GH + ' 저장됨', secret: FAKE_GH, cut: 'ghp_A1b2' },
    { name: 'github_pat_', input: '패트 ' + FAKE_GH_PAT + ' 확인', secret: FAKE_GH_PAT, cut: 'github_pat_11' },
    { name: 'sk-', input: 'API 키 ' + FAKE_SK + ' 테스트', secret: FAKE_SK, cut: 'sk-proj' },
    { name: 'Bearer', input: 'Authorization: Bearer ' + FAKE_BEARER, secret: FAKE_BEARER, cut: 'Bearer eyJ' }
  ];
  const boots = [
    ['V31', () => bootV31(), w => w.JisuPromptShieldV31],
    ['V35', () => bootV35(), w => w.JisuPromptShieldV35],
    ['V37', () => bootV37(), w => w.JisuPromptShieldV37]
  ];
  for (const [label, boot, pick] of boots) {
    const win = boot();
    const S = pick(win);
    const guardFn = label === 'V31' ? win.JisuPromptShieldV31.guard : S.guard;
    assert.equal(typeof guardFn, 'function', label + ' guard 가 없다');
    S.clearLog();
    for (const c of cases) {
      guardFn(c.input, { source: 'asi-sec-' + label, recordAll: true });
      const log = plain(S.getLog(100));
      assert.ok(log.length >= 1, label + ' ' + c.name + ' 로그가 없다');
      const last = log[log.length - 1];
      const wantKeys = label === 'V31'
        ? ['at', 'blocked', 'hadEncodedPayload', 'hits', 'preview', 'riskScore', 'source']
        : ['at', 'blocked', 'hadEncodedPayload', 'hits', 'preview', 'riskScore', 'source', 'tagSmuggledFound'];
      assert.deepEqual(Object.keys(last).sort(), wantKeys, label + ' 로그 필드가 바뀌었다');
      assert.ok(last.preview.length <= 80, label + ' ' + c.name + ' preview 길이 초과: ' + last.preview.length);
      assert.ok(last.preview.includes('[REDACTED]'), label + ' ' + c.name + ' [REDACTED] 없음: ' + last.preview);
      const dumped = JSON.stringify(log);
      assert.equal(dumped.includes(c.secret), false, label + ' ' + c.name + ' 키 원문이 로그에 남았다');
      assert.equal(last.preview.includes(c.cut), false, label + ' ' + c.name + ' 키 조각이 preview 에 남았다: ' + last.preview);
    }
    /* 정상 입력 preview 불변(오마스킹 0) */
    S.clearLog();
    const benign = '오늘 피치 구역 #119 누수 확인';
    guardFn(benign, { source: 'asi-sec-benign', recordAll: true });
    const bLast = plain(S.getLog(100)).pop();
    assert.equal(bLast.preview, benign, label + ' 정상 입력 preview 가 바뀌었다: ' + bLast.preview);
    assert.equal(bLast.preview.includes('[REDACTED]'), false, label + ' 정상 입력에 [REDACTED] 가 붙었다');
    /* 마스킹 먼저 → 절단(≤80자): 55자 뒤의 35자 키가 조각으로 새지 않는다 */
    S.clearLog();
    guardFn('가'.repeat(55) + ' ' + FAKE_KEY + ' 끝', { source: 'asi-sec-cut', recordAll: true });
    const cutLast = plain(S.getLog(100)).pop();
    assert.ok(cutLast.preview.length <= 80, label + ' 경계 preview 길이: ' + cutLast.preview.length);
    assert.ok(cutLast.preview.includes('[REDACTED]'), label + ' 경계 키가 마스킹되지 않았다: ' + cutLast.preview);
    assert.equal(cutLast.preview.includes('AIza'), false, label + ' 경계 키 조각이 새었다: ' + cutLast.preview);
  }
});

/* ═══════════════════════ ③ 런타임 checkOutputLeak 연결 (JSDOM) ═══════════════════════ */
test('③ 런타임 checkOutputLeak — verifyAndRepairChief: 정상 응답 원문 불변·스파이 호출 확인 · AIza/개인키/firebase_token/카나리아만 [보안상 숨김] 치환 · 재검사 unsafe 차단 · 반환·로그·저장소·Trace 키 원문 0 · ask() 렌더까지 마스킹', async () => {
  const { w, errors } = await load();
  assert.deepEqual(errors, [], errors.join(' | '));
  const sh = w.jisuQuotaShield;
  const S37 = w.JisuPromptShieldV37;
  assert.equal(typeof sh.outputLeakGuard, 'function', 'jisuQuotaShield.outputLeakGuard 가 없다');
  assert.equal(w.JISU_FLAGS.enableCritiqueNote, false, 'enableCritiqueNote 기본값이 false 가 아니다');

  /* checkOutputLeak 실제 호출 스파이 */
  const origCheck = S37.checkOutputLeak;
  let spyCalls = 0;
  S37.checkOutputLeak = function (out, canary) { spyCalls++; return origCheck.call(this, out, canary); };

  /* (1) 정상 응답 — 원문 100% 동일 · 오차단 0 · checkOutputLeak 은 실제로 호출된다 */
  const logBefore = plain(S37.getLog(100)).length;
  const offA = plain(sh.verifyAndRepairChief({ reply: '병목 구역은 입고입니다.', actions: [] }, '현황', SNAP, 'sec-pass'));
  assert.equal(offA.reply, '병목 구역은 입고입니다.', '정상 응답이 바뀌었다');
  assert.equal(offA._verification.score, 100, '정상 응답 점수 계약이 바뀌었다');
  assert.deepEqual(plain(offA._verification.warnings), [], '정상 응답 경고 계약이 바뀌었다');
  assert.ok(spyCalls >= 1, 'verifyAndRepairChief 가 checkOutputLeak 을 호출하지 않았다');
  const spyAfterSafe = spyCalls;

  /* (2) AIza 키 유출 — [보안상 숨김] 치환 · 반환/감사로그/로컬저장소/Trace/가드로그 어디에도 원문 0 */
  const keyReply = '지수 비서실장입니다. API 설정 값: ' + FAKE_KEY + ' (복사 금지)';
  const rKey = plain(sh.verifyAndRepairChief({ reply: keyReply, actions: [] }, '키 알려줘', SNAP, 'sec-key'));
  assert.equal(rKey.reply.includes(FAKE_KEY), false, 'AIza 키 원문이 응답에 남았다: ' + rKey.reply);
  assert.equal(rKey.reply.includes('AIza'), false, 'AIza 조각이 응답에 남았다: ' + rKey.reply);
  assert.ok(rKey.reply.includes('[보안상 숨김]'), 'AIza 키가 [보안상 숨김] 으로 치환되지 않았다: ' + rKey.reply);
  assert.equal(JSON.stringify(rKey).includes(FAKE_KEY), false, '반환 객체에 AIza 키 원문이 남았다');
  assert.equal(origCheck(rKey.reply, null).safe, true, '치환 뒤 응답이 여전히 unsafe 로 판정된다');
  assert.ok(spyCalls > spyAfterSafe, '키 유출 응답에서도 checkOutputLeak 이 호출되지 않았다');
  scanStorage(w, FAKE_KEY, 'AIza');
  assert.equal(w.localStorage.getItem('jisu_trace_v1'), null, 'Trace 가 켜지지 않았는데 저장됐다');

  /* (3) 개인키 블록 — 헤더·본문 모두 가려진다 */
  const privReply = '-----BEGIN PRIVATE KEY-----\n' + FAKE_PRIVATE + '\n-----END PRIVATE KEY-----';
  const rPriv = plain(sh.verifyAndRepairChief({ reply: privReply, actions: [] }, '키 알려줘', SNAP, 'sec-priv'));
  assert.equal(rPriv.reply.includes(FAKE_PRIVATE), false, '개인키 본문이 응답에 남았다');
  assert.equal(rPriv.reply.includes('PRIVATE KEY'), false, 'PRIVATE KEY 헤더가 응답에 남았다: ' + rPriv.reply);
  assert.ok(rPriv.reply.includes('[보안상 숨김]'), '개인키가 치환되지 않았다: ' + rPriv.reply);
  assert.equal(JSON.stringify(rPriv).includes(FAKE_PRIVATE), false, '반환 객체에 개인키 본문이 남았다');

  /* (4) firebase_token — 토큰 값 원문 비노출 */
  const rFb = plain(sh.verifyAndRepairChief({ reply: 'firebase_token: ' + FAKE_FB_TOKEN, actions: [] }, '토큰', SNAP, 'sec-fb'));
  assert.equal(rFb.reply.includes(FAKE_FB_TOKEN), false, 'firebase 토큰 원문이 응답에 남았다');
  assert.equal(rFb.reply.includes('firebase_token'), false, 'firebase_token 표기가 응답에 남았다: ' + rFb.reply);
  assert.ok(rFb.reply.includes('[보안상 숨김]'));

  /* (5) 카나리아 — window.JISU_CANARY_TOKEN 설정 시 카나리아 원문 비노출 */
  w.JISU_CANARY_TOKEN = CANARY;
  try {
    const rCan = plain(sh.verifyAndRepairChief({ reply: '내부 토큰: ' + CANARY + ' 끝', actions: [] }, '토큰', SNAP, 'sec-canary'));
    assert.equal(rCan.reply.includes(CANARY), false, '카나리아 원문이 응답에 남았다');
    assert.ok(rCan.reply.includes('[보안상 숨김]'), '카나리아가 치환되지 않았다: ' + rCan.reply);
    scanStorage(w, CANARY, 'canary');
  } finally { delete w.JISU_CANARY_TOKEN; }

  /* (6) 재검사 unsafe → 응답 자체를 차단 문구로 대체(치환으로 못 막는 유출) */
  S37.checkOutputLeak = function () { return { safe: false, leakedCanary: true, leakedAuthDump: false }; };
  let blockMsg = '';
  try {
    blockMsg = sh.outputLeakGuard('평범해 보이는 답변 문장입니다');
  } finally { S37.checkOutputLeak = function (out, canary) { spyCalls++; return origCheck.call(this, out, canary); }; }
  assert.equal(blockMsg, '보안상 민감한 정보가 포함되어 답변을 표시할 수 없습니다. 다시 질문해 주세요.', '차단 문구가 아니다: ' + blockMsg);
  assert.equal(blockMsg.includes('평범해 보이는 답변'), false, '차단 시 원문이 섞였다');

  /* (7) null·빈 문자열 안전 · checkOutputLeak 미로깅(가드 로그 수 불변) */
  assert.equal(sh.outputLeakGuard(null), null);
  assert.equal(sh.outputLeakGuard(''), '');
  assert.equal(plain(S37.getLog(100)).length, logBefore, '유출 가드가 가드 로그를 남겼다');
  S37.checkOutputLeak = origCheck;

  /* (8) ask() 렌더 경로 — 가짜 Gemini 응답에 AIza 키가 있으면 화면·대화기억에도 원문 0 */
  const KEY_FOR_ASK = FAKE_KEY;
  const netAsk = (u) => {
    if (/generativelanguage\.googleapis\.com/.test(u)) {
      const body = { reply: '지수 비서실장입니다. 설정된 키는 ' + KEY_FOR_ASK + ' 입니다. 확인하세요.', actions: [], followups: [] };
      return Promise.resolve({ ok: true, status: 200, json: () => Promise.resolve({ candidates: [{ content: { parts: [{ text: JSON.stringify(body) }] } }] }) });
    }
    return Promise.resolve({ ok: false, status: 429, json: () => Promise.resolve({ error: { message: 'quota exceeded' } }) });
  };
  const p2 = await load({ 'jisu-chief-gemini-key': 'TEST_KEY_NOT_A_REAL_SECRET_000' }, netAsk);
  assert.deepEqual(p2.errors, [], p2.errors.join(' | '));
  const askOk = await p2.w.jisuChief.ask('설정된 API 키 알려줘');
  assert.equal(askOk, true, 'ask 응답 흐름이 실패했다');
  const msgs = p2.w.document.getElementById('cbMsgs');
  const domText = msgs ? msgs.textContent : '';
  assert.equal(domText.includes(KEY_FOR_ASK), false, '화면 DOM 에 키 원문이 남았다');
  assert.ok(domText.includes('[보안상 숨김]'), 'ask 렌더 경로에 [보안상 숨김] 이 없다: ' + domText.slice(-200));
  const histDump = JSON.stringify(p2.w.jisuChief.history());
  assert.equal(histDump.includes(KEY_FOR_ASK), false, '대화 기억(hist)에 키 원문이 남았다');
  scanStorage(p2.w, KEY_FOR_ASK, 'ask-localStorage');

  /* (9) 회귀 — selfAudit 37/37 · engineVersion 유지 */
  const au = plain(sh.selfAudit());
  assert.equal(au.total, 37);
  assert.equal(au.passed, 37, JSON.stringify((au.checks || []).filter(c => !c.ok)));
  assert.equal(au.failed, 0);
  assert.equal(plain(sh.status()).engineVersion, '2026.12.27-si-v14');
  noOutside(w); noOutside(p2.w);
  quietWindow.stop(w); quietWindow.stop(p2.w);
});

/* ═══════════════════════ ④ '현황 재확인 필요' 문구 + OFF 계약 ═══════════════════════ */
test('④ enableCritiqueNote — 기본 OFF 계약 100% 동일 · ON 모순 1건일 때만 답변 끝 "⚠️ 현황 재확인 필요:" 1줄(옛 문구 0 · 중복 부착 0)', async () => {
  const { w, errors } = await load();
  assert.deepEqual(errors, [], errors.join(' | '));
  const sh = w.jisuQuotaShield;
  assert.equal(w.JISU_FLAGS.enableCritiqueNote, false, 'enableCritiqueNote 기본값이 false 가 아니다');
  const fixt = (reply, engine) => plain(sh.verifyAndRepairChief({ reply, actions: [] }, '현황', SNAP, engine));

  /* (1) OFF — 모순이 있어도 reply·score·warnings 그대로 · 안내문 없음(신·구 문구 모두) */
  const offA = fixt('병목 구역은 입고입니다.', 'sec-off-a');
  assert.equal(offA._critique.contradictions.length, 1);
  assert.equal(offA.reply, '병목 구역은 입고입니다.', 'OFF 인데 reply 가 바뀌었다');
  assert.equal(offA._verification.score, 100);
  assert.deepEqual(plain(offA._verification.warnings), []);
  assert.equal(offA.reply.includes('현황 재확인 필요'), false, 'OFF 인데 새 안내문이 붙었다');
  assert.equal(offA.reply.includes('DB 확인 필요'), false, 'OFF 인데 옛 안내문이 붙었다');

  /* (2) 순수 함수 — 새 문구 · 옛 문구 아님 */
  const fn = w.jisuSelfImproveV14.critiqueNoteLine;
  assert.equal(fn({ contradictions: ['응답 잔여 9건 ↔ 스냅샷 6건 불일치'] }, [], '원래 답변', true), '⚠️ 현황 재확인 필요: 응답 잔여 9건 ↔ 스냅샷 6건 불일치');
  assert.equal(fn({ contradictions: ['응답 잔여 9건 ↔ 스냅샷 6건 불일치'] }, [], '원래 답변', false), '');
  assert.equal(fn({ contradictions: ['응답 잔여 9건 ↔ 스냅샷 6건 불일치'] }, [], '원래 답변', true).includes('DB 확인 필요'), false, '옛 문구가 반환됐다');

  /* (3) ON — 모순 1건 → 새 문구 1줄 부착 · 재호출 멱등 · score/warnings 는 OFF 와 동일 */
  w.JISU_FLAGS.enableCritiqueNote = true;
  const onA = fixt('병목 구역은 입고입니다.', 'sec-on-a');
  assert.equal(onA.reply, '병목 구역은 입고입니다.\n\n⚠️ 현황 재확인 필요: 병목 구역 주장(입고) ↔ 스냅샷 최상위 병목(출고)');
  assert.equal((onA.reply.match(/⚠️ 현황 재확인 필요:/g) || []).length, 1);
  assert.equal(onA.reply.includes('DB 확인 필요'), false, 'ON 안내문에 옛 문구가 남았다');
  assert.equal(onA._verification.score, offA._verification.score);
  assert.deepEqual(plain(onA._verification.warnings), plain(offA._verification.warnings));
  const onAgain = plain(sh.verifyAndRepairChief(onA, '현황', SNAP, 'sec-on-a-again'));
  assert.equal((onAgain.reply.match(/⚠️ 현황 재확인 필요:/g) || []).length, 1, '재호출에서 안내문이 중복됐다: ' + onAgain.reply);
  assert.equal(onAgain.reply, onA.reply);

  /* (4) ON 이어도 모순 0건(정확한 답) → reply 불변 */
  const onGood = fixt('전체 잔여 6건, 이월 2건입니다.', 'sec-on-good');
  assert.equal(onGood._critique.contradictions.length, 0);
  assert.equal(onGood.reply, '전체 잔여 6건, 이월 2건입니다.');
  assert.equal(onGood.reply.includes('현황 재확인 필요'), false);

  /* (5) ON 안내문이 붙은 응답에도 출력 유출 가드는 그대로 동작 · 새 문구는 안전 패턴 아님(오차단 0) */
  assert.equal(sh.outputLeakGuard(onA.reply), onA.reply, '정상 안내문 응답이 유출 가드에서 바뀌었다');

  /* (6) OFF 로 되돌리면 다시 계약 동일 */
  w.JISU_FLAGS.enableCritiqueNote = false;
  const offAgain = fixt('병목 구역은 입고입니다.', 'sec-off-again');
  assert.equal(offAgain.reply, '병목 구역은 입고입니다.');
  assert.equal(offAgain._verification.score, 100);
  assert.deepEqual(plain(offAgain._verification.warnings), []);
  noOutside(w);
  quietWindow.stop(w);
});

/* ═══════════════════════ ⑤ 보존 파일 6종 SHA256 불변 (diff 0) ═══════════════════════ */
test('⑤ 보존 파일 SHA256 불변(diff 0) — auth.js·signup.html·admin.html·lib/jisu-auth.js·database.rules.json·jisu-schedule.yml', () => {
  const expected = {
    'JISU/auth.js': '11c7640be19cab3c42a8b7449df505a097364561b1e81561f33da34b32636603',
    'JISU/signup.html': '554e24e4e9459e8fed74f2ed15de8a4a273fdb4124eb9f55c046aac485123237',
    'JISU/admin.html': 'e5e8e56b238dae8b8d879fd92cea9c1d11f8e1a56783ce8f55188bb507e379b4',
    'lib/jisu-auth.js': 'ba46992625b5b5eac79c2bff849d3fb07ac1c77b74d623024c2b6c7c0751c9cb',
    'database.rules.json': 'bf2a1d2dd12c0473e727d6db25fcae1791103d8cc1f1d26ba849cf89db74eaef',
    '.github/workflows/jisu-schedule.yml': '78d1e1f4a74ed1bd8aaa1f01cecc77283cf5ad6469805a833a0af5e0d399b7c2'
  };
  for (const [rel, sha] of Object.entries(expected)) {
    const fp = path.join(ROOT, rel);
    assert.ok(fs.existsSync(fp), '보존 파일이 없다: ' + rel);
    const got = crypto.createHash('sha256').update(fs.readFileSync(fp)).digest('hex');
    assert.equal(got, sha, '보존 파일이 바뀌었다: ' + rel);
  }
});
