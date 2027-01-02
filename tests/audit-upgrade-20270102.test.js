// 실행: NODE_PATH=node_modules node --test tests/audit-upgrade-20270102.test.js
// 2027-01-02 외부 감사 리포트(JISU_UPGRADE_AUDIT_20270102) — 검증된 P0·P1 + 3대 업그레이드 + #77216(PPT 좌측 띠 제거·S19 KPI 문구)
// 검증 항목: 정적 소스 가드 · 1c2c03f(2안 DOPELY 뮤트)/8323466(민트 편성관리)/21ff2b0(PPT 5종) 보존 ·
//            gmail-bridge 파서 신규 기능 + 내장 테스트 전건 · notify-core sb.compliant · sw.js 경로 판별 ·
//            api/kpi-rollup countTempPasses 교대일 기준. 운영 DB·푸시·네트워크로 나가지 않는다.
const fs = require('fs');
const path = require('path');
const assert = require('node:assert/strict');
const { test } = require('node:test');

const ROOT = path.join(__dirname, '..');
const J = (f) => path.join(ROOT, 'JISU', f);
const html = fs.readFileSync(J('index.html'), 'utf8');
const ppt = fs.readFileSync(J('ppt-editorial-v3.js'), 'utf8');
const bridge = fs.readFileSync(J('gmail-bridge.txt'), 'utf8');
const sw = fs.readFileSync(J('sw.js'), 'utf8');
const loginGate = fs.readFileSync(J('login-gate.js'), 'utf8');
const shiftMgr = fs.readFileSync(J('shift-manager.html'), 'utf8');
const notifyCore = fs.readFileSync(path.join(ROOT, 'lib', 'jisu-notify-core.js'), 'utf8');
const kpiRollup = fs.readFileSync(path.join(ROOT, 'api', 'kpi-rollup.js'), 'utf8');
const version = JSON.parse(fs.readFileSync(J('version.json'), 'utf8'));

/* ───────────────────── ① 빌드 토큰·캐시 버스터 ───────────────────── */
test('① 빌드 토큰 — version.json == meta jisu-build == 새 토큰 · 변경 스크립트 캐시 버스터 통일', () => {
  const m = html.match(/<meta name="jisu-build" content="([^"]+)">/);
  assert.ok(m, 'jisu-build meta 없음');
  assert.equal(version.build, '202701022335');
  assert.equal(m[1], version.build, 'meta jisu-build 와 version.json 불일치');
  assert.ok(!html.includes('202701021400'), '옛 빌드 토큰(202701021400) 잔존');
  assert.ok(html.includes('roster-sync.js?v=202701022335'), 'roster-sync 캐시 버스터 미갱신');
  assert.ok(shiftMgr.includes('roster-sync.js?v=202701022335'), 'shift-manager roster-sync 캐시 버스터 미갱신');
  assert.ok(html.includes('login-gate.js?v=202701022335'), 'login-gate 캐시 버스터 미갱신');
  assert.ok(html.includes('ppt-editorial-v3.js?v=202701022335'), 'ppt-editorial-v3 캐시 버스터 미갱신');
});

/* ───────────────────── ② 최신 커밋 자산 보존 ───────────────────── */
test('② 1c2c03f 2안 DOPELY 뮤트 10색 · 8323466 민트 편성관리 · 21ff2b0 PPT 5종 보존', () => {
  /* 달력 팔레트 2안 */
  const pal = html.slice(html.indexOf('<style id="cal-zone-palette">'), html.indexOf('<style id="cal-sand-lime-theme">'));
  for (const [cls, zc] of [['c-outbound', '#D99B66'], ['c-inbound', '#78A3C4'], ['c-pack', '#CBD0C9'], ['c-prod', '#D399A9'],
    ['c-env', '#7FA08A'], ['c-pitch', '#9E785D'], ['c-memo', '#9B8AAE'], ['c-notice', '#F0E6C8'], ['c-urgent', '#CC7368'], ['c-rec', '#545861']]) {
    assert.ok(pal.includes(`.${cls}{--zc:${zc};`), `달력 팔레트 ${cls} ${zc} 누락`);
  }
  for (const argb of ["'출고': 'FFD99B66'", "'입고': 'FF78A3C4'", "'포장(2동)': 'FFCBD0C9'", "'생산A': 'FFD399A9'",
    "'환경': 'FF7FA08A'", "'피치': 'FF9E785D'", "'특이사항': 'FF9B8AAE'", "'공지·예정': 'FFF0E6C8'"]) {
    assert.ok(html.includes(argb), `SHEET_TAB_COLORS ${argb} 누락`);
  }
  /* PPT ZC 10색 */
  for (const [k, h] of [['outbound', '#D99B66'], ['inbound', '#78A3C4'], ['packaging', '#CBD0C9'], ['production', '#D399A9'],
    ['environment', '#7FA08A'], ['pitch', '#9E785D'], ['memo', '#9B8AAE'], ['notice', '#F0E6C8'], ['urgent', '#CC7368'], ['record', '#545861']]) {
    assert.ok(new RegExp(`${k}:\\s*\\{[^}]*base:\\s*'${h}'`).test(ppt), `PPT ZC.${k} ${h} 누락`);
  }
  /* 8323466 민트 반투명 편성관리 버튼 */
  assert.ok(html.includes('7ecfcd'), '민트(#7ecfcd) 편성관리 버튼 색 누락');
  /* 21ff2b0 PPT 공식 품목·배지 3색·조별 4색 */
  for (const w of ['CN19O1', 'CP16G1', 'CP16S1', 'L1']) assert.ok(ppt.includes(w), `PPT 공식 품목 ${w} 누락`);
  for (const h of ['#E5ECDC', '#4A5635', '#F6E9CE', '#8B5A12', '#F5DDD6', '#8B3F2E']) assert.ok(ppt.includes(h), `성과·리스크·조치 배지 색 ${h} 누락`);
  for (const h of ["'#5E6B4A'", "'#C8872B'", "'#B65D37'", "'#B9837D'"]) assert.ok(ppt.includes(h), `조별 4색 ${h} 누락`);
});

/* ───────────────────── ③ P0·P1 수정 마커 ───────────────────── */
test('③ P0-1·2 shift-manager · P0-3 ppt applyEd · P0-4 index finally', () => {
  assert.ok(shiftMgr.includes('!ov.group && !(Number(ov.avatarUpdatedAt) > 0) && !ovRole && !(Number(ov.metaUpdatedAt) > 0)'), 'P0-1 collectAuthOverrides 누락');
  assert.ok(shiftMgr.includes('!ov.group && !(Number(ov.avatarUpdatedAt) > 0) && !ov.role && !(Number(ov.metaUpdatedAt) > 0)'), 'P0-1 applyAvatarEditor 누락');
  assert.ok(shiftMgr.includes('window.JISU_ROSTER_SYNC.clearRemote()'), 'P0-2 clearRemote 연동 누락');

  assert.ok(ppt.includes('p.used || p.o !== plain || p.ord < 0'), 'P0-3 used 플래그 누락');
  assert.ok(ppt.includes('if (p.ord === myOcc) { hit = p; break; }'), 'P0-3 occ 1:1 매핑 누락');
  assert.ok(ppt.includes('hit.used = true; editHits++;'), 'P0-3 1회 사용 처리 누락');

  assert.ok(/batchAiBusy=false; if\(batchAiBtn\) batchAiBtn\.disabled=false;\s*\}\s*\}\s*\}\s*$|batchAiBusy=false; if\(batchAiBtn\) batchAiBtn\.disabled=false;/.test(html));
  assert.ok(html.includes('2027-01-02 P0-4'), 'P0-4 finally 주석 누락');
  assert.ok(!html.includes('if(my===batchAutoAiSeq){ batchAiBusy=false;'), 'P0-4 옛 seq 조건 잔존');
});

test('④ P1-1..P1-6 index.html — anyOpen·z-index·auth gate·타이머·mePhoto·fit rAF', () => {
  /* P1-1 */
  assert.ok(html.includes("'#jisuShiftMgrModal','#tbmModal','#jgAdmin','#jgGate'].some(s=>{"), 'P1-1 anyOpen 누락');
  assert.ok(html.includes("#jisuShiftMgrModal, #tbmModal')) return;"), 'P1-1 tbmModal 바깥 클릭 가드 누락');
  /* P1-2 */
  assert.ok(html.includes('#jisuPwaBanner{position:fixed;left:10px;right:10px;bottom:calc(12px + env(safe-area-inset-bottom,0px));z-index:2147483180;'));
  assert.ok(html.includes('#jisuWarehouse3dModal{\n    position:fixed; inset:0; z-index:2147483220;'));
  assert.ok(html.includes('#jisuShiftMgrModal{\n    position:fixed; inset:0; z-index:2147483240;'));
  assert.ok(html.includes('.tbm-pad{position:fixed;inset:0;z-index:2147483260;'));
  assert.ok(loginGate.includes('2147483300'), '#jgGate z-index(2147483300) 누락');
  const order = [2147483300, 2147483260, 2147483240, 2147483220, 2147483180];
  assert.deepEqual(order, [...order].sort((a, b) => b - a), 'P1-2 계층 순서');
  /* P1-3 */
  assert.ok(!html.includes('if(window.JISU_AUTH_GATE===true&&window.firebase&&firebase.auth) authUser='), 'P1-3 jisuSendNtfy 구버전 가드 잔존');
  assert.ok(!html.includes('if(window.JISU_AUTH_GATE===true&&window.firebase&&firebase.auth) au='), 'P1-3 notifyNewPhoto 구버전 가드 잔존');
  assert.ok(html.includes('if(window.firebase&&firebase.auth) authUser=firebase.auth().currentUser;'), 'P1-3 jisuSendNtfy 누락');
  assert.ok(html.includes('if(window.firebase&&firebase.auth) au=firebase.auth().currentUser;'), 'P1-3 notifyNewPhoto 누락');
  assert.ok(html.includes('JISU_AUTH_GATE'), 'JISU_AUTH_GATE 참조가 모두 사라졌다');
  /* P1-4 */
  assert.ok((html.match(/__jisuPhotoSyncTimer/g) || []).length >= 4, 'P1-4 사진 동기화 타이머 추적 부족');
  assert.ok(html.includes('if(purgeTimer){ clearInterval(purgeTimer); purgeTimer=null; }   /* 2027-01-02 P1-4'), 'P1-4 purgeTimer 중복 방지 누락');
  /* P1-5 */
  assert.ok(!html.includes('=== zoneKey || mePhoto)'), 'P1-5 mePhoto 폴백 잔존');
  assert.ok(html.includes('2027-01-02 P1-5'), 'P1-5 주석 누락');
  /* P1-6 */
  assert.ok(html.includes('fitRaf=requestAnimationFrame('), 'P1-6 rAF 스로틀 누락');
});

test('⑤ P1-7 sw · P1-8 login-gate · P1-9 notify-core · P1-10 kpi-rollup', () => {
  assert.ok(sw.includes('function isJisuDashboardPath(pathname) {'), 'P1-7 함수 누락');
  assert.ok(sw.includes('if (!isJisuDashboardPath(cu.pathname)) continue;'), 'P1-7 적용 누락');
  assert.ok(!sw.includes('/(admin|signup)\\.html$/.test(cu.pathname)'), 'P1-7 옛 정규식 잔존');

  assert.ok(loginGate.includes("data-jg-bound"), 'P1-8 단일 바인딩 가드 누락');
  assert.ok(loginGate.includes('SH.STATE_LABELS'), 'P1-8 STATE_LABELS 동적 범례 누락');
  assert.ok(loginGate.includes('shiftStateLabels'), 'P1-8 범례 헬퍼 누락');

  assert.ok(notifyCore.includes('else if (isCompleted) sb.compliant += 1;'), 'P1-9 sb.compliant 추적 누락');
  assert.ok(notifyCore.includes('sb.slaComplianceRate = sb.total > 0 ?'), 'P1-9 교대별 준수율 누락');

  assert.ok(kpiRollup.includes('if (p.active === false) continue;'), 'P1-10 active===false 제외 누락');
  assert.ok(kpiRollup.includes('if (getKstShiftBucket(ts).opDate === want) n += 1;'), 'P1-10 교대일 기준 누락');
});

/* ───────────────────── ⑥ 업그레이드 A·B·C 마커 ───────────────────── */
test('⑥ 업그레이드 A 일괄처리 — 불변 키·인라인 편집·툴바·MKEY 중복·메일 배너·되돌리기', () => {
  for (const id of ['czBatchSelectAllBtn', 'czBatchFilterWarnBtn', 'czBatchClearBtn', 'czBatchMailNote']) {
    assert.ok(html.includes(`id="${id}"`), `일괄처리 UI ${id} 누락`);
  }
  assert.ok(html.includes("ub.id='czBatchUndoBtn'"), 'A 되돌리기 버튼 id 누락');
  assert.ok(html.includes('const baseKey=[g.date,srcKey].join('), 'A 불변 키 누락');
  assert.ok(html.includes('cz-batch-editbtn') && html.includes('cz-batch-editin'), 'A 인라인 편집 UI 누락');
  assert.ok(html.includes('commitBatchInlineEdit'), 'A 인라인 편집 커밋 누락');
  assert.ok(html.includes('cz-batch-grpck'), 'A 그룹 체크박스 누락');
  assert.ok(html.includes("load(MKEY).forEach(x=>{ if(!x||!x.text) return;"), 'A MKEY 중복 검사 누락');
  assert.ok(html.includes('itemBase !== xb') || html.includes('itemBase!==xb'), 'A 교차 구역 오탐 방지 누락');
  assert.ok(html.includes('window.jisuUndoLastBatch=function(){'), 'A 되돌리기 노출 누락');
  assert.ok(html.includes('function captureLastBatchUndo(ids){'), 'A 되돌리기 스냅샷 누락');
  assert.ok(html.includes('if(!schToMemo(s,atOf(s.date),true)) return;'), 'A schToMemo 롤백 누락');
  assert.ok(html.includes('if(!save(MKEY,memos)) return 0;'), 'A schToMemo 저장 실패 처리 누락');
});

test('⑦ 업그레이드 B — gmail-bridge 파서 확장 + 달력 실시간 배지', () => {
  /* si-v12 앵커 유지 */
  assert.ok(bridge.includes('var __cl = cleanMailText(text); if (__cl && __cl.text) text = __cl.text;'), 'si-v12 앵커 손상');
  assert.ok(bridge.includes("__fpKey = 'fp:' + __fp.bodyHash;"), 'si-v12 fp 앵커 손상');
  assert.ok(bridge.includes('function mailFingerprint(rawText, meta) {'), 'si-v12 mailFingerprint 시그니처 손상');
  assert.ok(bridge.includes('cleanMailText: cleanMailText,'), 'si-v12 export 앵커 손상');
  assert.ok(bridge.includes('String.fromCodePoint'), 'fromCodePoint 누락');
  assert.ok(bridge.includes('var __fpMeta = { subject: subject'), 'Apps Script 지문 메타 전달 누락');
  /* 달력 실시간 배지 */
  assert.ok(html.includes('id="calMailSyncPill"'), 'B 메일 배지 pill 누락');
  assert.ok(html.includes("const MAIL_BY='지수-메일자동등록'"), 'B 메일 출처 상수 누락');
  assert.ok(html.includes("window.addEventListener('jisu:remote-sync'"), 'B remote-sync 리스너 누락');
  assert.ok(html.includes("window.addEventListener('storage'"), 'B storage 리스너 누락');
  assert.ok(html.includes('cz-mail-badge'), 'B 일별 메일 배지 누락');
});

test('⑧ 업그레이드 C — 비서실장 RISK_RE·메일 카드·실시간 브리핑·칩 4종·음소거·clearChat', () => {
  assert.ok(html.includes('알림(?:을)?발송'), 'C RISK_RE 알림 발송 차단 누락');
  assert.ok(html.includes('발송해|전송해'), 'C RISK_RE 발송해/전송해 차단 누락');
  assert.ok(!/RISK_RE = \/[^/]*\|발송\|전송\|/.test(html), 'C RISK_RE 에 단독 발송/전송 잔존');
  assert.ok(html.includes('window.__jisuLastMailBatch'), 'C __jisuLastMailBatch 누락');
  assert.ok(html.includes('function rememberLastMailBatch(text, parsedInfo){'), 'C rememberLastMailBatch 누락');
  assert.ok(html.includes('function liveFieldBriefLines(){'), 'C 실시간 근무조·TBM 헬퍼 누락');
  assert.ok(html.includes('실시간 근무조: '), 'C 근무조 문구 누락');
  assert.ok(html.includes('실시간 TBM: '), 'C TBM 문구 누락');
  assert.ok(html.includes('function routeScreenOpen(c) {'), 'C 화면 열기 확장 누락');
  assert.ok(html.includes('function safeQ(sel) {'), 'C safeQ 가드 누락');
  for (const chip of ['실시간 브리핑', '이월 건 정리', '일괄·메일 등록', 'PPT 보고서']) {
    assert.ok(html.includes(`data-cb-chip="${chip}"`), `C 칩 ${chip} 누락`);
  }
  assert.equal((html.match(/class="cb-chip"/g) || []).length, 4, 'C 칩 개수가 4개가 아니다');
  assert.ok(html.includes('window.__cbLiveSpkMuted'), 'C 통합 음소거 누락');
  assert.ok(html.includes("document.dispatchEvent(new CustomEvent('jisu:spk-mute'"), 'C 음소거 이벤트 누락');
  assert.ok(html.includes("keepDaily = document.getElementById('chiefDailyCheck')"), 'C clearChat 카드 보존 누락');
  assert.ok(html.includes('utterance.rate = (tone.rate || 0.90) * (Number(chiefVoiceRate) || 1);'), 'C Web Speech 말속도 누락');
  /* jisu-build·JISU_AUTH_GATE 보존과 html 태그 구성 */
  assert.equal((html.match(/<script\b/gi) || []).length, 107, '<script> 열린 태그 수가 HEAD 기준과 다르다');
  assert.equal((html.match(/<\/script>/gi) || []).length, 104, '</script> 닫힌 태그 수가 HEAD 기준과 다르다');
  assert.equal((html.match(/<style\b/gi) || []).length, (html.match(/<\/style>/gi) || []).length, '<style> 태그 불균형');
});

/* ───────────────────── ⑦ #77216 PPT 좌측 띠 제거 + S19 문구 ───────────────────── */
test('⑨ #77216 — S10·S18 카드 왼쪽 컬러 띠 제거(모달 CSS/인라인) + 1px 테두리 유지 + 점/진행률 색 유지', () => {
  assert.ok(!ppt.includes('inset 4px 0 0'), '좌측 컬러 띠(inset 4px 0 0) 잔존');
  assert.ok(!ppt.includes('border-left'), 'border-left 잔존');
  assert.ok(ppt.includes("return '<div class=\"ed-crew-card\">' +"), 'S10 카드 인라인 box-shadow 미제거');
  assert.ok(ppt.includes('.ed-crew-card{background:#F0E8DD;border-radius:10px;padding:13px 14px;box-shadow:inset 0 0 0 1px #C9C4B8;}'), 'S10 카드 1px 테두리 유지 확인');
  assert.ok(ppt.includes('.ed-act-card.p1{background:#EEDFD3;box-shadow:inset 0 0 0 1px #C9C4B8;}'), 'S18 P1 카드 테두리만 유지');
  assert.ok(ppt.includes('.ed-act-card.p2{background:#F0E8DD;box-shadow:inset 0 0 0 1px #C9C4B8;}'), 'S18 P2 카드 테두리만 유지');
  assert.ok(ppt.includes('.ed-act-card.p3{background:#E3E1D6;box-shadow:inset 0 0 0 1px #C9C4B8;}'), 'S18 P3 카드 테두리만 유지');
  assert.ok(ppt.includes("'<div class=\"ed-crew-top\"><b><i class=\"ed-cdot\" style=\"background:' + cc + '\"></i>'"), 'S10 조별 점 색 유지 누락');
  assert.ok(ppt.includes('<div class="ed-bar-trk"><i style="width:\' + Math.min(100, c.pct) + \'%;background:\' + cc + \'"></i></div>'), 'S10 진행률 바 색 유지 누락');
});

test('⑩ #77216 — S19 재무 카드 3개 문구 교체 + 작은 글씨(모달 13.5px/600, PPTX 11pt) + 미입력 0', () => {
  const NOTE = 'Jisu needs to study our key performance indicators.';
  assert.equal((ppt.match(/value: 'Jisu needs to study our key performance indicators\.'/g) || []).length, 6, 'S19 기본 문구 6곳(샘플3+라이브3)이 아니다');
  assert.ok(!ppt.includes("value: '미입력'"), "옛 '미입력' 기본값 잔존");
  assert.ok(ppt.includes('.ed-fin-val.note{font-size:13.5px;font-weight:600;line-height:1.38;'), 'S19 .note 스타일 누락');
  assert.ok(ppt.includes("const finNote = String(f.value).length > 12;"), 'S19 장문 조건 누락');
  assert.ok(ppt.includes("para(f.value, (String(f.value).length > 12 ? 11 : 18)"), 'S19 PPTX 축소 폰트 누락');
  assert.ok(NOTE.startsWith('Jisu needs to study our'));
});

/* ───────────────────── ⑧ gmail-bridge 파서 단위 ───────────────────── */
function parserBlock(text) {
  const b = text.indexOf('// ==== PARSER-BEGIN ====');
  const e = text.indexOf('// ==== PARSER-END ====');
  assert.ok(b > 0 && e > b, 'PARSER-BEGIN/END 구간 없음');
  return text.slice(b, e);
}
const P = new Function(parserBlock(bridge) + '\n;return JISU_MAIL_PARSER;')();

test('⑪ gmail-bridge — 연초 롤오버·윤년 2/29·상대 날짜·전달 메일 복구·fromCodePoint·LOT·지문·물류 한줄', () => {
  const rYear = P.parse('12/28 출고 L1 18 TON', '2027-01-02');
  assert.equal(rYear.items[0].date, '2026-12-28', '1월에 받은 12/28 → 작년 12-28');
  const rLeap = P.leadDates('2/29 입고 10 TON', '2027-12-23');
  assert.equal(rLeap.dates[0], '2028-02-29', '윤년 2/29 → 2028-02-29');
  const rRel = P.parse('내일 08시 출고 L1 18 TON', '2027-01-02');
  assert.equal(rRel.items[0].date, '2027-01-03', '상대 날짜 내일');
  assert.equal(P.leadDates('모레 입고 5 TON', '2027-01-02').dates[0], '2027-01-04');
  assert.equal(P.leadDates('글피 입고 5 TON', '2027-01-02').dates[0], '2027-01-05');
  /* "금일 소모품 입고내역" 같은 구역 제목 줄은 날짜로 읽지 않는다 */
  assert.equal(P.leadDates('금일 소모품 입고내역', '2026-12-08'), null);

  const fwd = ['안녕하세요. 아래 전달드립니다.', '감사합니다.', '-----Original Message-----', '보낸 사람: 박주임', '제목: 1월 입고 일정', '', '1/6 입고 사각박스 640 EA'].join('\n');
  const rFwd = P.parse(fwd, '2027-01-02');
  assert.equal(rFwd.items.length, 1, '전달 메일 복구 실패: ' + JSON.stringify(rFwd.items));
  assert.equal(rFwd.items[0].date, '2027-01-06');

  const dec = P.htmlToText('<div>&#x1F69A; 12/24 출고 20 TON</div>');
  assert.ok(dec.includes('\uD83D\uDE9A'), 'fromCodePoint 디코딩 실패: ' + dec);

  const sg = P.mailSignals('LOT 01526100059-12 / 2701A01 / C3B 1.2 TON');
  assert.ok(sg.lots.includes('2701A01') && sg.lots.includes('01526100059-12'), 'LOT 추출 실패: ' + JSON.stringify(sg.lots));

  const logi = P.parse('세종음극재2공장 → 포항인조음극재 12월9일(수) 08시 인조흑연 1톤', '2026-12-23');
  assert.ok(logi.items.some((c) => c.target === 'outbound' && c.date === '2026-12-09' && c.text.includes('포항인조음극재')), '물류 한줄 파싱: ' + JSON.stringify(logi.items));

  const fpA = P.mailFingerprint('안녕하세요. 오늘 일정 공유드립니다.', { html: '<table><tr><td>12/24</td><td>12/25</td></tr><tr><td>합계</td><td>1.2</td><td>2.4</td></tr></table>', today: '2026-12-23' });
  const fpB = P.mailFingerprint('안녕하세요. 오늘 일정 공유드립니다.', { html: '<table><tr><td>12/24</td><td>12/25</td></tr><tr><td>합계</td><td>9.9</td><td>8.8</td></tr></table>', today: '2026-12-23' });
  assert.notEqual(fpA.bodyHash, fpB.bodyHash, 'HTML 표 합계가 지문에 반영되지 않는다');
  const fpC = P.mailFingerprint('같은 본문', {});
  const fpD = P.mailFingerprint('같은 본문', { attachments: [{ name: 'schedule.xlsx', size: 12345 }] });
  assert.notEqual(fpC.bodyHash, fpD.bodyHash, '첨부 메타가 지문에 반영되지 않는다');
});

test('⑫ gmail-bridge — 내장 testAll_ 전건 통과(신규 10건 포함)', () => {
  const logs = [];
  const prelude = [
    'var __logs = ' + JSON.stringify([]) + ';',
    'var Logger = { log: function (m) { __logs.push(String(m)); } };',
    'var console = { log: function (m) { __logs.push(String(m)); } };',
    'var PropertiesService = { getScriptProperties: function () { return { getProperty: function () { return null; }, setProperty: function () {} }; } };',
    'var Utilities = { sleep: function () {} };',
    'var UrlFetchApp = { fetch: function () { return { getResponseCode: function () { return 200; }, getContentText: function () { return "{}"; } }; } };',
    'var GmailApp = { getUserLabelByUser: function () { return null; } };'
  ].join('\n');
  const box = new Function(prelude + '\n' + bridge + '\n;return { testAll_: testAll_, logs: __logs };')();
  const fails = box.testAll_();
  box.logs.forEach((l) => logs.push(l));
  const passLine = logs.find((l) => /전체 통과/.test(l));
  assert.equal(fails, 0, 'gmail-bridge 내장 테스트 실패: ' + logs.filter((l) => /^FAIL/.test(l)).join(' | '));
  assert.ok(passLine, '전체 통과 줄 없음: ' + logs.slice(-3).join(' / '));
  const m = passLine.match(/전체 통과 \((\d+)건\)/);
  assert.ok(m && Number(m[1]) >= 56, '케이스 수가 56건 미만: ' + passLine);
});

/* ───────────────────── ⑨ notify-core sb.compliant ───────────────────── */
test('⑬ lib/jisu-notify-core — aggregateDailyKpi 교대별 sb.compliant·slaComplianceRate 추적', () => {
  const core = require(path.join(ROOT, 'lib', 'jisu-notify-core.js'));
  const tasks = [
    { status: 'completed', zone: 'outbound', shift: 'A조', cycleTimeMin: 10, slaLimitMin: 30 },
    { status: 'completed', zone: 'outbound', shift: 'A조', cycleTimeMin: 60, slaLimitMin: 30 },
    { status: 'pending', zone: 'inbound', shift: 'A조', slaLimitMin: 30 },
    { status: 'completed', zone: 'inbound', shift: 'B조', cycleTimeMin: 12, slaLimitMin: 30 },
  ];
  const s = core.aggregateDailyKpi(tasks, '2026-12-21', {});
  assert.equal(s.byShift['A조'].total, 3);
  assert.equal(s.byShift['A조'].completed, 2);
  assert.equal(s.byShift['A조'].delayed, 1);
  assert.equal(s.byShift['A조'].compliant, 1, 'A조 준수 1건(완료·지연 아님) 이어야 한다: ' + JSON.stringify(s.byShift['A조']));
  assert.equal(s.byShift['A조'].slaComplianceRate, 33.3, 'A조 준수율 = compliant/total');
  assert.equal(s.byShift['B조'].compliant, 1);
  assert.equal(s.byShift['B조'].slaComplianceRate, 100);
  assert.equal(s.slaCompliant, 2, '전체 준수 기준과 같은 기준(미완료는 준수 아님)');
});

/* ───────────────────── ⑩ sw.js 경로 판별 ───────────────────── */
test('⑭ sw.js — isJisuDashboardPath: 메인 대시보드만 true, 서브페이지는 false', () => {
  const m = sw.match(/function isJisuDashboardPath\(pathname\) \{[\s\S]*?\n\}/);
  assert.ok(m, 'isJisuDashboardPath 함수 없음');
  const fn = new Function(m[0] + '\n;return isJisuDashboardPath;')();
  assert.equal(fn('/POSCO-M/JISU/'), true);
  assert.equal(fn('/POSCO-M/JISU/index.html'), true);
  assert.equal(fn('/POSCO-M/JISU/admin.html'), false);
  assert.equal(fn('/POSCO-M/JISU/signup.html'), false);
  assert.equal(fn('/POSCO-M/JISU/admin-kpi-kakao.html'), false);
  assert.equal(fn('/POSCO-M/JISU/shift-manager.html'), false);
  assert.equal(fn('/POSCO-M/JISU/warehouse-3d.html'), false);
  assert.equal(fn('/OTHER/JISU/index.html'), false);
  assert.equal(fn(''), false);
});

/* ───────────────────── ⑪ api/kpi-rollup countTempPasses ───────────────────── */
test('⑮ api/kpi-rollup — countTempPasses 교대일(opDate) 기준 · active===false 제외', () => {
  const core = require(path.join(ROOT, 'lib', 'jisu-notify-core.js'));
  const m = kpiRollup.match(/function countTempPasses\(passesVal, dateStr\) \{[\s\S]*?\n\}/);
  assert.ok(m, 'countTempPasses 없음');
  const countTempPasses = new Function('parseKstLocalTime', 'getKstShiftBucket', 'YMD_RE', m[0] + '\n;return countTempPasses;')(
    core.parseKstLocalTime, core.getKstShiftBucket, /^\d{4}-\d{2}-\d{2}$/
  );
  /* 2027-01-02 06:00 KST 는 교대일 2027-01-01(야간 교대) — 자정 기준이라면 01-02 로 잘못 잡히는 시각 */
  const passes = {
    '2027-01-02': {
      'A조': { grantedAt: '2027-01-02T06:00:00+09:00' },     /* opDate = 2027-01-01 → 01-02 집계에서 제외 */
      'B조': { grantedAt: '2027-01-02T10:00:00+09:00', active: false }, /* 비활성 제외 */
      'C조': { ts: '2027-01-02T09:00:00+09:00' },             /* opDate = 2027-01-02 → 포함 */
    },
    '2027-01-01': {
      'A조': { at: '2027-01-02T06:00:00+09:00' }              /* 키 날짜는 01-01 이지만 교대일이 01-01 → 01-01 집계에 포함 */
    }
  };
  assert.equal(countTempPasses(passes, '2027-01-02'), 1, '01-02 교대일 기준 1건(C조)이어야 한다');
  assert.equal(countTempPasses(passes, '2027-01-01'), 2, '01-01 교대일 기준: 01-02 06:00(야간 교대) 2건 모두 01-01 로 집계');
  /* ts 파싱 불가 시 키 날짜(교대일 키)·active===false 는 제외 */
  const passes2 = { '2027-01-02': { 'A조': { grantedAt: '' }, 'B조': { grantedAt: '', active: false } } };
  assert.equal(countTempPasses(passes2, '2027-01-02'), 1);
});
