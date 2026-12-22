// 실행: NODE_PATH=node_modules node --test tests/sidebar-no-kpi-excel-ppt-20261222.test.js
// 2026-12-22 수뽕 님 지시 "사이드바에 kpi없애주고 일일액셀 주월간ppt더 세밀하게 작업해줘" 검증
//   ① 정적 — 사이드바·실적 창 KPI 요약/링크(#pfKpiLink·.scs-kpi·#shiftCompletionSummary·.shift-comp-summary) 제거,
//            근무조 배지(#shiftCrewBadge) 유지, admin-kpi-kakao.html 파일·#jgKpiLink·비서실장 KPI 동작 유지
//   ② 일일 엑셀 — 4조_교대_KPI 시트 신설(조별 KPI · 구역×교대조 교차 · 자동 인사이트), 구역 시트 K~N열
//            (소속 조 · 교대 구분 · 이월 횟수 · 긴급 여부), 0건·미지정만 있어도 NaN/undefined 없이 0 · 0.0%
//   ③ 주간·월간 PPT — crewStats 세밀 필드(working·pending·urgent·carrySum·shiftDay·shiftNight·avgCarry·zoneDone),
//            슬라이드 6(4조 2교대 운영 밸런스) 세밀 KPI + 미니 표 + 자동 인사이트 + 겹침 0·범위 내, 요약 슬라이드 인사이트
//   ④ 격리 — 운영 DB·실제 푸시 0 (가짜 Firebase + fetch 스텁)
'use strict';
const fs = require('fs');
const os = require('os');
const path = require('path');
const assert = require('assert/strict');
const { execFileSync } = require('child_process');
const { test } = require('node:test');
const { JSDOM, VirtualConsole } = require('jsdom');
const fidb = require('fake-indexeddb');
const { makeFakeFirebase } = require('./integration/fakefb');
const quietWindow = require('./integration/quiet-window');

const ROOT = path.join(__dirname, '..');
const html = fs.readFileSync(path.join(ROOT, 'JISU', 'index.html'), 'utf8');
const kpiHtml = fs.readFileSync(path.join(ROOT, 'JISU', 'admin-kpi-kakao.html'), 'utf8');
const loginGate = fs.readFileSync(path.join(ROOT, 'JISU', 'login-gate.js'), 'utf8');
const sleep = ms => new Promise(r => setTimeout(r, ms));

const KST = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Seoul', year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date());
const YD = (() => { const d = new Date(KST + 'T00:00:00Z'); d.setUTCDate(d.getUTCDate() - 1); return d.toISOString().slice(0, 10); })();
const AT = YD.slice(5, 7) + '. ' + YD.slice(8, 10) + '. ';
const ZONES_14 = ['outbound', 'inbound', 'pitch', 'packaging', 'packaging-d', 'environment',
  'production-a', 'production-b', 'production-c', 'production-d', 'production-e', 'production-f', 'production-g', 'production-h'];

/* ── 공통 jsdom 로더 (운영 DB·푸시·외부 요청 차단) ── */
function makeDom(prep) {
  const errors = [];
  const netCalls = [];
  const vc = new VirtualConsole();
  const envOnly = m => /Not implemented|Could not load img/.test(m);
  vc.on('jsdomError', e => { const m = String(e.message || e); if (!envOnly(m)) errors.push('jsdom: ' + m.slice(0, 200)); });
  vc.on('error', (...a) => { const m = a.map(String).join(' '); if (!envOnly(m)) errors.push('error: ' + m.slice(0, 200)); });
  const fake = makeFakeFirebase();
  const dom = new JSDOM(html, {
    url: 'https://jisu.test/POSCO-M/JISU/index.html', runScripts: 'dangerously', pretendToBeVisual: true, virtualConsole: vc,
    beforeParse(w) {
      quietWindow.install(w);
      w.firebase = fake.firebase; w.indexedDB = fidb.indexedDB;
      ['IDBKeyRange', 'IDBObjectStore', 'IDBIndex', 'IDBCursor', 'IDBCursorWithValue', 'IDBDatabase', 'IDBTransaction', 'IDBRequest', 'IDBOpenDBRequest', 'IDBFactory', 'IDBVersionChangeEvent'].forEach(n => { if (fidb[n]) w[n] = fidb[n]; });
      w.TextEncoder = TextEncoder; w.TextDecoder = TextDecoder;
      w.alert = () => { }; w.confirm = () => true;
      w.matchMedia = w.matchMedia || (() => ({ matches: false, addListener() { }, removeListener() { }, addEventListener() { }, removeEventListener() { }, dispatchEvent() { return false; } }));
      w.ResizeObserver = w.ResizeObserver || class { observe() { } unobserve() { } disconnect() { } };
      w.IntersectionObserver = w.IntersectionObserver || class { observe() { } unobserve() { } disconnect() { } };
      w.scrollTo = () => { };
      w.URL.createObjectURL = () => 'blob:fake'; w.URL.revokeObjectURL = () => { };
      w.fetch = (u) => { netCalls.push(String(u)); return Promise.resolve({ ok: true, status: 200, json: () => Promise.resolve({}), text: () => Promise.resolve('') }); };
      w.XMLHttpRequest = class { open() { } send() { } setRequestHeader() { } addEventListener() { } };
      w.localStorage.setItem('jisu-admin-session-v1', JSON.stringify({ role: 'admin', id: 'JISU', sid: 'qa-nokpi-20261222', device: 'desktop', at: Date.now() }));
      w.localStorage.setItem('jisu-user', '김지수');
      w.localStorage.setItem('jisu-memos-v1', '[]');
      try {
        const p = Object.fromEntries(new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Seoul', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', hour12: false }).formatToParts(new Date()).map(x => [x.type, x.value]));
        const hh = Number(p.hour === '24' ? 0 : p.hour);
        if (hh >= 8) w.sessionStorage.setItem('jisu-auto-excel-asked', p.year + '-' + p.month + '-' + p.day + (hh >= 18 ? '-pm' : '-am'));
      } catch (_) { }
      if (prep) prep(w);
    }
  });
  return { dom, w: dom.window, errors, netCalls };
}

/* ─────────────── ① 정적 사양 ─────────────── */
test('① 정적 — 사이드바·실적 창 KPI 제거(지시 반영) · 근무조 배지/KPI 파일/비서실장 동작 유지', () => {
  const forbidden = [
    'id="pfKpiLink"', 'class="pf-kpi-link"', 'class="scs-kpi"', 'class="shift-comp-summary"',
    'id="shiftCompletionSummary"', 'window.jisuShiftCompletionSummary', 'jisuShiftCompletionRender'
  ];
  forbidden.forEach(n => assert.ok(!html.includes(n), '사이드바 KPI 잔재가 남아 있다: ' + n));
  assert.ok(html.includes('id="shiftCrewBadge"'), '#shiftCrewBadge 근무조 배지가 사라졌다');
  assert.ok(html.includes("pill.classList.add('jisu-notif-inline')"), '모바일 알림 알약 인라인 배치가 사라졌다');
  assert.ok(html.includes("const anchor=document.getElementById('shiftCrewBadge');"), '알림 알약 앵커가 근무조 배지로 정리되지 않았다');
  /* admin-kpi-kakao.html 과 관리자 창 링크(#jgKpiLink)는 지시 범위 밖 — 유지 */
  assert.ok(kpiHtml.includes('KPI_ADMIN_API') && kpiHtml.length > 10000, 'admin-kpi-kakao.html 이 손상됐다');
  assert.ok(loginGate.includes('id="jgKpiLink"'), '관리자 창 #jgKpiLink 가 사라졌다');
  /* 비서실장 말풍선 '오늘의 확인 1가지' → KPI 바로 확인하기 동작 유지 */
  assert.ok(html.includes("href: './admin-kpi-kakao.html'"), '비서실장 KPI 확인 동작이 사라졌다');
  /* PPT 슬라이드 6 세밀 보강 마커 */
  assert.ok(html.includes('조별 등록·완료·이월·긴급 & 주력 구역 Top 2'), 'PPT 6번 슬라이드 세밀 KPI 제목이 없다');
  assert.ok(html.includes('핵심 자동 인사이트'), 'PPT 6번 슬라이드 자동 인사이트가 없다');
  assert.ok(html.includes('function crewInsights(d){'), 'crewInsights 헬퍼가 없다');
  assert.ok(html.includes("var KNAME = '4조_교대_KPI';"), '4조_교대_KPI 시트 코드가 없다');
});

/* ─────────────── ② 일일 엑셀 — 4조_교대_KPI 시트 · K~N열 · 0건 안전 ─────────────── */
test('② 일일 엑셀 — 4조_교대_KPI 시트(조별·교차·인사이트) · 구역 K~N열(소속 조·교대 구분·이월 횟수·긴급 여부) · 0건/미지정 안전', async () => {
  const { w, errors } = makeDom();
  try {
    await sleep(2500);
    const core = w.jisuDailyReport;
    assert.ok(core && typeof core.build === 'function', 'jisuDailyReport.build 없음');
    const day = '2026-12-22';
    const mk = o => Object.assign({ goalU: 'TON', doneAt: '', urgent: false, by: '김지수', at: '12. 22. 09:00' }, o);
    const zones = {}; ZONES_14.forEach(k => { zones[k] = { tasks: [], memos: [], photos: [] }; });
    zones.outbound.tasks.push(
      mk({ target: '출고 · RAS-2', text: 'RAS-2 10.56 TON 상차', goalN: 10.56, done: 10.56, status: '작업완료', crew: '1조', at: '12. 22. 09:00' }),
      mk({ target: '출고', text: 'L1 6 TON', goalN: 6, done: 6, status: '작업완료', by: '박은준 2조', at: '12. 22. 20:10' }),
      mk({ target: '출고', text: '긴급 상차 10 TON', goalN: 10, done: 5, status: '작업중', urgent: true, crew: '1조', at: '12. 22. 13:00' })
    );
    zones.inbound.tasks.push(
      mk({ target: '입고 · SH', text: 'SH 18 TON 입고', goalN: 18, done: 18, status: '작업완료', crew: '2조', at: '12. 22. 08:30' }),
      mk({ target: '입고', text: 'HH 입고 8 TON', goalN: 8, done: 0, status: '대기', at: '12. 22. 07:30' }),
      mk({ target: '입고', text: '이월 자재 5 TON', goalN: 5, done: 2, status: '이월', crew: '3조', carryCount: 2, at: '12. 22. 19:00' })
    );
    zones['packaging-d'].tasks.push(mk({ target: '포장(3동)', text: '차재 11 TON', goalN: 11, done: 7, status: '이월', crew: '4조', carryCount: 1, at: '12. 22. 11:00' }));
    const model = { day, author: '김지수', zones, inbound: { rows: [] }, pitch: { rows: [] }, env: { rows: [] }, notices: [], plans: [], memos: [], photos: [], counts: {} };
    const out = core.build(model);
    assert.ok(out && out.bytes && out.bytes.length > 30000, 'xlsx 바이트 없음');
    const xlsx = path.join(os.tmpdir(), 'jisu-kpi-' + process.pid + '.xlsx');
    fs.writeFileSync(xlsx, Buffer.from(out.bytes));

    const emptyZones = {}; ZONES_14.forEach(k => { emptyZones[k] = { tasks: [], memos: [], photos: [] }; });
    const outEmpty = core.build({ day, author: '김지수', zones: emptyZones, inbound: { rows: [] }, pitch: { rows: [] }, env: { rows: [] }, notices: [], plans: [], memos: [], photos: [], counts: {} });
    const xlsxEmpty = path.join(os.tmpdir(), 'jisu-kpi-empty-' + process.pid + '.xlsx');
    fs.writeFileSync(xlsxEmpty, Buffer.from(outEmpty.bytes));

    const py = `
import json, sys, zipfile, warnings, re
import xml.etree.ElementTree as ET
from openpyxl import load_workbook
NS={'m':'http://schemas.openxmlformats.org/spreadsheetml/2006/main'}
out={}
for tag,path in [('full',sys.argv[1]),('empty',sys.argv[2])]:
    z=zipfile.ZipFile(path); bad=[]
    for n in z.namelist():
        if n.endswith('.xml') or n.endswith('.rels'):
            try: ET.fromstring(z.read(n))
            except Exception as e: bad.append(n+': '+str(e))
    warnings.simplefilter('error')
    err=''
    try:
        wb=load_workbook(path)
        ws=wb['4조_교대_KPI']
        rows={}
        for r in range(1,ws.max_row+1):
            vals={}
            for c in range(1,ws.max_column+1):
                cell=ws.cell(r,c); v=cell.value
                if v is not None: vals[cell.coordinate]=v
            if vals: rows[r]=vals
        shK=wb['출고']; shI=wb['입고']
        out[tag]={'bad_xml':bad,'err':err,'sheets':wb.sheetnames,'dims':ws.dimensions,
          'rows':rows,'fmtJ6':ws['J6'].number_format,'fmtQ16':ws['Q16'].number_format,
          'zh':{c:shK[f'{c}4'].value for c in 'KLMN'},'zhI':{c:shI[f'{c}4'].value for c in 'KLMN'},
          'k5':[shK[f'{c}5'].value for c in 'KLMN'],'k6':[shK[f'{c}6'].value for c in 'KLMN'],
          'i5':[shI[f'{c}5'].value for c in 'KLMN'],
          'k_merges':[str(x) for x in ws.merged_cells.ranges],
          'z_merges':[str(x) for x in shK.merged_cells.ranges],'z_dims':shK.dimensions,
          'hyperlinks':[(h.ref,h.location) for h in ws._hyperlinks] if hasattr(ws,'_hyperlinks') else [],
          'raw_has_nan': ('NaN' in z.read('xl/worksheets/sheet18.xml').decode('utf-8')) or ('undefined' in z.read('xl/worksheets/sheet18.xml').decode('utf-8'))}
    except Exception as e:
        import traceback
        out[tag]={'bad_xml':bad,'err':str(e)+' '+traceback.format_exc()[-500:]}
print(json.dumps(out,ensure_ascii=False))
`;
    const info = JSON.parse(execFileSync('python3', ['-c', py, xlsx, xlsxEmpty], { maxBuffer: 64 * 1024 * 1024 }).toString());
    fs.rmSync(xlsx, { force: true }); fs.rmSync(xlsxEmpty, { force: true });

    const F = info.full;
    assert.deepEqual(F.bad_xml, [], 'XML 파싱 오류: ' + F.bad_xml.join(', '));
    assert.equal(F.err, '', 'openpyxl 로드 오류: ' + F.err);
    assert.ok(F.sheets.includes('4조_교대_KPI'), '4조_교대_KPI 시트가 없다: ' + F.sheets);
    assert.equal(F.sheets.length, 17, '시트 17개 구성이 아니다: ' + F.sheets.length);
    assert.equal(F.dims, 'A1:R38', '4조_교대_KPI 범위: ' + F.dims);
    assert.equal(F.raw_has_nan, false, 'NaN/undefined 문자열이 시트에 남아 있다');
    /* 구역 시트 K~N열 헤더·값 */
    assert.deepEqual(F.zh, { K: '소속 조', L: '교대 구분', M: '이월 횟수', N: '긴급 여부' }, '출고 K~N 헤더: ' + JSON.stringify(F.zh));
    assert.deepEqual(F.zhI, { K: '소속 조', L: '교대 구분', M: '이월 횟수', N: '긴급 여부' }, '입고 K~N 헤더');
    assert.deepEqual(F.k5, ['1조', '주간 08~18', 0, null], '출고 1행 K~N 값: ' + JSON.stringify(F.k5));
    assert.deepEqual(F.k6, ['2조', '야간 18~08', 0, null], '출고 2행 K~N 값(작성자 2조·야간): ' + JSON.stringify(F.k6));
    assert.deepEqual(F.i5, ['2조', '주간 08~18', 0, null], '입고 1행 K~N 값: ' + JSON.stringify(F.i5));
    assert.ok(F.z_merges.includes('A1:N1') && F.z_merges.includes('A2:N2'), '구역 시트 제목 병합이 A1:N1/A2:N2 가 아니다: ' + F.z_merges);
    assert.equal(F.z_dims, 'A1:N22', '구역 시트 범위: ' + F.z_dims);
    /* 4조_교대_KPI — 조별 KPI */
    const R = F.rows;
    assert.equal(R[1].A1, '2026년 12월 22일 4조 2교대 교대별 KPI');
    assert.match(R[2].A2, /등록 7건 \/ 완료 3건 \(완료율 42\.9%\) · 이월 2건 · 긴급 1건 · 조 미지정 1건/);
    assert.deepEqual([R[6].A6, R[6].B6, R[6].C6, R[6].D6, R[6].E6, R[6].F6, R[6].G6, R[6].H6, R[6].I6, R[6].J6, R[6].K6],
      ['1조', 2, 1, 1, 0, 0, 1, 2, 0, 0.5, 0], '1조 KPI 행: ' + JSON.stringify(R[6]));
    assert.ok(String(R[6].L6).includes('출고 2건'), '1조 주력 구역 Top2 없음: ' + R[6].L6);
    assert.equal(R[6].Q6, '주2', '1조 교대 상태: ' + R[6].Q6);
    assert.deepEqual([R[7].A7, R[7].B7, R[7].C7, R[7].J7], ['2조', 2, 2, 1], '2조 KPI 행: ' + JSON.stringify(R[7]));
    assert.equal(R[8].F8, 1); assert.equal(R[8].J8, 0); assert.equal(R[8].K8, 1);
    assert.equal(R[9].F9, 1); assert.equal(R[9].A9, '4조');
    assert.deepEqual([R[10].A10, R[10].B10, R[10].E10], ['미지정', 1, 1], '미지정 KPI 행: ' + JSON.stringify(R[10]));
    assert.equal(R[10].Q10, '-');
    assert.deepEqual([R[11].A11, R[11].B11, R[11].C11, R[11].F11, R[11].G11], ['전체 합계', 7, 3, 2, 1], '전체 합계 행: ' + JSON.stringify(R[11]));
    assert.ok(Math.abs(R[11].J11 - 3 / 7) < 1e-9 && Math.abs(R[11].K11 - 2 / 7) < 1e-9, '전체 완료율/이월률');
    assert.equal(F.fmtJ6, '0.0%', '완료율 셀 서식: ' + F.fmtJ6);
    assert.equal(F.fmtQ16, '0.0%', '구역 완료율 셀 서식: ' + F.fmtQ16);
    /* 구역 × 교대조 교차 요약 */
    assert.equal(R[13].A13.includes('구역 × 교대조 교차 요약'), true);
    assert.deepEqual([R[14].A14, R[14].B14, R[14].E14, R[14].H14, R[14].K14, R[14].N14, R[14].Q14],
      ['구역', '1조', '2조', '3조', '4조', '미지정', '구역 합계']);
    assert.deepEqual([R[15].B15, R[15].C15, R[15].D15, R[15].Q15, R[15].R15], ['등록', '완료', '잔여', '완료율', '잔여 합계']);
    /* 출고: 1조 2건/1완료/1잔여, 2조 1/1/0, Q16 완료율 2/3 */
    assert.deepEqual([R[16].A16, R[16].B16, R[16].C16, R[16].D16, R[16].E16, R[16].F16, R[16].G16, R[16].R16, Math.round(R[16].Q16 * 1000) / 1000],
      ['출고', 2, 1, 1, 1, 1, 0, 1, 0.667]);
    /* 입고: 2조 1/1/0, 3조 1/0/1, 미지정 1/0/1, R17=2 */
    assert.deepEqual([R[17].E17, R[17].F17, R[17].G17, R[17].H17, R[17].I17, R[17].J17, R[17].N17, R[17].O17, R[17].P17, R[17].R17],
      [1, 1, 0, 1, 0, 1, 1, 0, 1, 2]);
    assert.deepEqual([R[30].A30, R[30].B30, R[30].E30, R[30].H30, R[30].K30, R[30].N30, R[30].R30, Math.round(R[30].Q30 * 1000) / 1000],
      ['전체 합계 (14개 구역)', 2, 2, 1, 1, 1, 4, 0.429]);
    /* 자동 인사이트 */
    const ins = [R[33].A33, R[34].A34, R[35].A35].join(' | ');
    assert.match(ins, /최다 처리 조: 2조 — 완료 2건 \/ 등록 2건 \(완료율 100\.0%\)/, '인사이트 최다 처리: ' + ins);
    assert.match(ins, /이월 집중 조: 3조 — 이월 1건 \(이월률 100\.0% · 누적 이월 2회\)/, '인사이트 이월 집중: ' + ins);
    assert.match(ins, /미지정 비율: 14\.3% \(1\/7건\)/, '인사이트 미지정: ' + ins);
    /* 0건 모델 — NaN 없이 0 · 0.0% */
    const E = info.empty;
    assert.equal(E.err, '', '빈 모델 openpyxl 오류: ' + E.err);
    assert.equal(E.raw_has_nan, false, '빈 모델에 NaN/undefined 문자열');
    assert.deepEqual([E.rows[6].A6, E.rows[6].B6, E.rows[6].C6, E.rows[6].J6, E.rows[6].K6, E.rows[11].B11, E.rows[30].R30],
      ['1조', 0, 0, 0, 0, 0, 0], '빈 모델 1조/합계: ' + JSON.stringify([E.rows[6], E.rows[11]]));

    assert.ok(E.rows[33].A33.includes('0건 · 0.0%'), '빈 모델 인사이트: ' + E.rows[33].A33);
    assert.deepEqual(errors, [], 'JS 오류: ' + errors.join(' | '));
  } finally {
    quietWindow.stop(w); quietWindow.closeAll();
  }
});

/* ─────────────── ③ 주간·월간 PPT — 세밀 KPI · 슬라이드 6 · 겹침 0 ─────────────── */
test('③ 주간·월간 PPT — crewStats 세밀 필드 · 6번 슬라이드 고밀도 KPI/표/인사이트 · 슬라이드 XML 유효 · 텍스트 겹침 0', async () => {
  const cmds = [
    { id: 'c1', target: 'outbound:RAS-2', kind: 'instruction', text: 'RAS-2 12 TON 상차', done: 12, completed: true, completedAt: '11:00', by: '이일조', crew: '1조', at: AT + '09:00', day: YD },
    { id: 'c2', target: 'inbound:HH', kind: 'instruction', text: 'HH 24 TON 입고', done: 24, completed: true, completedAt: '12:00', by: '이일조', crew: '1조', at: AT + '10:00', day: YD },
    { id: 'c3', target: 'outbound:L1', kind: 'instruction', text: 'L1 8 TON', done: 4, completed: false, by: '이일조', crew: '1조', at: AT + '20:00', day: YD },
    { id: 'c4', target: 'packaging', kind: 'instruction', text: '포장 2동 5 TON', done: 5, completed: true, completedAt: '20:00', by: '박이조', crew: '2조', at: AT + '19:00', day: YD },
    { id: 'c5', target: 'packaging-d', kind: 'instruction', text: '파렛트 차재 5 TON', done: 2, completed: false, carryCount: 2, carryFrom: 'c0', origDay: '2026-12-20', urgent: true, by: '박이조', crew: '2조', at: AT + '21:00', day: YD },
    { id: 'c6', target: 'pitch', kind: 'instruction', text: '분쇄 10 BAG', done: 10, completed: true, completedAt: '10:00', by: '최삼조', crew: '3조', at: AT + '08:30', day: YD },
    { id: 'c7', target: 'production-a', kind: 'instruction', text: 'A라인 20 TON', done: 0, completed: false, by: '정사조', crew: '4조', at: AT + '14:00', day: YD },
    { id: 'c8', target: 'environment', kind: 'instruction', text: '메인통로 청소', completed: false, by: '김지수', at: AT + '11:00', day: YD },
    { id: 'c9', target: 'inbound', kind: 'instruction', text: '이월 자재 5 TON', done: 1, completed: false, carryCount: 1, carryFrom: 'c00', origDay: '2026-12-20', by: '최삼조', crew: '3조', at: AT + '22:00', day: YD }
  ];
  const { w, errors } = makeDom(win => { win.localStorage.setItem('jisu-commands-v1', JSON.stringify(cmds)); });
  try {
    await sleep(3000);
    w.jisuPerfOpen();
    await sleep(400);
    const dbg = w.jisuPerfDebug();
    assert.ok(dbg && Array.isArray(dbg.crews), 'jisuPerfDebug().crews 없음');
    const c1 = dbg.crews.find(c => c.key === '1조'), c2 = dbg.crews.find(c => c.key === '2조');
    assert.ok(c1 && c2, '1조/2조 집계 없음: ' + JSON.stringify(dbg.crews));
    /* crewStats 세밀 필드 */
    ['working', 'pending', 'urgent', 'carrySum', 'shiftDay', 'shiftNight', 'avgCarry', 'zoneDone'].forEach(k => assert.ok(k in c1, 'crewStats 필드 누락: ' + k));
    assert.deepEqual({ n: c1.n, done: c1.done, pending: c1.pending, urgent: c1.urgent, shiftDay: c1.shiftDay, shiftNight: c1.shiftNight },
      { n: 3, done: 2, pending: 1, urgent: 0, shiftDay: 2, shiftNight: 1 }, '1조 세밀 집계: ' + JSON.stringify(c1));
    assert.equal(c1.zoneDone.outbound, 1, '1조 출고 완료: ' + JSON.stringify(c1.zoneDone));
    assert.equal(c1.zoneDone.inbound, 1, '1조 입고 완료: ' + JSON.stringify(c1.zoneDone));
    assert.deepEqual({ n: c2.n, done: c2.done, carry: c2.carry, urgent: c2.urgent, carrySum: c2.carrySum, carryTasks: c2.carryTasks, avgCarry: c2.avgCarry, shiftDay: c2.shiftDay, shiftNight: c2.shiftNight },
      { n: 2, done: 1, carry: 1, urgent: 1, carrySum: 2, carryTasks: 1, avgCarry: 2, shiftDay: 0, shiftNight: 2 }, '2조 세밀 집계: ' + JSON.stringify(c2));

    /* PPT 생성 */
    const pptBtn = w.document.getElementById('pfPptBtn'); assert.ok(pptBtn, '#pfPptBtn 없음');
    pptBtn.click(); await sleep(300);
    const ok = w.document.getElementById('dlConfirmOk'); assert.ok(ok, '다운로드 확인창 없음');
    ok.click();
    for (let i = 0; i < 80; i++) { if (w.__jisuPerfPpt) break; await sleep(150); }
    const pinfo = w.__jisuPerfPpt;
    assert.ok(pinfo, 'PPT 가 만들어지지 않았다');
    assert.equal(pinfo.slides, 12, '슬라이드 12장이 아니다: ' + pinfo.slides);
    const ab = await new Promise((res, rej) => { const fr = new w.FileReader(); fr.onload = () => res(fr.result); fr.onerror = () => rej(fr.error); fr.readAsArrayBuffer(w.__jisuPerfPptBlob); });
    const pptx = path.join(os.tmpdir(), 'jisu-kpi-ppt-' + process.pid + '.pptx');
    fs.writeFileSync(pptx, Buffer.from(ab));

    const py = `
import json, sys, zipfile, re
import xml.etree.ElementTree as ET
NS={'p':'http://schemas.openxmlformats.org/presentationml/2006/main','a':'http://schemas.openxmlformats.org/drawingml/2006/main'}
z=zipfile.ZipFile(sys.argv[1]); bad=[]
for n in z.namelist():
    if n.endswith('.xml') or n.endswith('.rels'):
        try: ET.fromstring(z.read(n))
        except Exception as e: bad.append(n+': '+str(e))
def shapes(sn):
    root=ET.fromstring(z.read(f'ppt/slides/slide{sn}.xml'))
    out=[]
    for el in root.find('.//p:spTree',NS):
        tag=el.tag.split('}')[1]
        if tag in ('sp','graphicFrame','cxnSp','pic'):
            off=el.find('.//a:off',NS); ext=el.find('.//a:ext',NS)
            if off is None or ext is None: continue
            txt=''.join(t.text or '' for t in el.findall('.//a:t',NS))
            out.append({'tag':tag,'x':int(off.get('x')),'y':int(off.get('y')),'w':int(ext.get('cx')),'h':int(ext.get('cy')),'txt':txt,
                        'name':el.find('.//p:cNvPr',NS).get('name')})
    return out
def overlaps(T):
    ov=[]
    for i in range(len(T)):
        for j in range(i+1,len(T)):
            a,b=T[i],T[j]
            if not (a['x']+a['w']<=b['x'] or b['x']+b['w']<=a['x'] or a['y']+a['h']<=b['y'] or b['y']+b['h']<=a['y']): ov.append((a['txt'][:18],b['txt'][:18]))
    return ov
res={'bad':bad,'slides':sorted([n for n in z.namelist() if n.startswith('ppt/slides/slide') and n.endswith('.xml')]),'sizes':{}}
for sn in [2,6]:
    sh=shapes(sn); T=[s for s in sh if s['txt'] and s['tag'] in ('sp','graphicFrame')]
    res['sizes'][sn]={'count':len(sh),'texts':[s['txt'] for s in T],
      'oob':[(s['name'],s['txt'][:20]) for s in sh if s['tag']!='cxnSp' and (s['x']<0 or s['y']<0 or s['x']+s['w']>12192000 or s['y']+s['h']>6858000)],
      'overlaps':overlaps(T)}
print(json.dumps(res,ensure_ascii=False))
`;
    const info = JSON.parse(execFileSync('python3', ['-c', py, pptx], { maxBuffer: 64 * 1024 * 1024 }).toString());
    fs.rmSync(pptx, { force: true });
    assert.deepEqual(info.bad, [], 'PPTX XML 파싱 오류: ' + info.bad.join(', '));
    assert.equal(info.slides.length, 12, 'zip 슬라이드 수: ' + info.slides.length);
    const s6 = info.sizes['6'];
    assert.ok(s6.count > 40, '6번 슬라이드 도형 수: ' + s6.count);
    assert.deepEqual(s6.oob, [], '6번 슬라이드 범위 밖 도형: ' + JSON.stringify(s6.oob));
    assert.deepEqual(s6.overlaps, [], '6번 슬라이드 텍스트 겹침: ' + JSON.stringify(s6.overlaps));
    const t6 = s6.texts.join(' | ');
    ['03 SHIFT BALANCE', '4조 2교대 운영 밸런스', '조별 등록·완료·이월·긴급 & 주력 구역 Top 2', '조별 완료율(상향) vs 이월률(하향) 양방향 밸런스',
      '완료율 = 완료÷등록', '핵심 자동 인사이트'].forEach(x => assert.ok(t6.includes(x), '6번 슬라이드 누락: ' + x));
    ['등록', '완료율', '이월률', '긴급', '주·야 비중'].forEach(x => assert.ok(t6.includes(x), '6번 슬라이드 미니 표 헤더 누락: ' + x));
    /* 자동 인사이트 — 최다 처리(1조) · 이월 집중(2조) · 미지정 비율 */
    assert.match(t6, /최다 처리: 1조 — 완료 2건 \/ 등록 3건 \(66\.7%\) · 주력 출고·입고/, '6번 슬라이드 최다 처리 인사이트: ' + t6);
    assert.match(t6, /이월 집중: 2조 — 이월 1건 \(50%\) · 누적 2회 · 평균 2회/, '6번 슬라이드 이월 집중 인사이트: ' + t6);
    assert.match(t6, /미지정 비율 11\.1% \(1\/9건\) · 주간 5건 \/ 야간 4건 · 긴급 1건/, '6번 슬라이드 미지정/주야 인사이트: ' + t6);
    /* 요약 슬라이드(2번) 조별 인사이트 + 카드 */
    const t2 = info.sizes['2'].texts.join(' | ');
    assert.match(t2, /최다 처리 조: 1조 완료 2건/, '요약 슬라이드 최다 처리 조: ' + t2.slice(0, 1500));
    assert.match(t2, /이월 집중 조: 2조 이월 1건 \(이월률 50% · 누적 2회\)/, '요약 슬라이드 이월 집중 조');
    assert.match(t2, /4개 조 활동 · 긴급 1건/, '요약 슬라이드 4번 카드 교대조 요약');
    assert.deepEqual(info.sizes['2'].oob, [], '2번 슬라이드 범위 밖 도형');
    assert.deepEqual(info.sizes['2'].overlaps, [], '2번 슬라이드 텍스트 겹침: ' + JSON.stringify(info.sizes['2'].overlaps));
    assert.deepEqual(errors, [], 'JS 오류: ' + errors.join(' | '));
  } finally {
    quietWindow.stop(w); quietWindow.closeAll();
  }
});
