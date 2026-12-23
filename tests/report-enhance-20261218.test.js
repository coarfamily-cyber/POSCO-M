// 실행: NODE_PATH=<jsdom 설치 경로> node --test tests/report-enhance-20261218.test.js
// 2026-12-18 수뽕 님 지시 — POSCO-M 보고서·실적 개선 3건 중 ①·② 검증:
//   ① 일일 요약 시트 Plan vs Actual — 구역별 목표량·실적량·실적 달성률·차이(SUM 수식, G~J열)
//   ② 주간·월간 실적 "금일 진행분 포함" 토글 · PPT 이월 장표(반복 이월 2회 이상 Top 3 · 만성 병목 Top 3 · 주·야간 자동 태깅)
// jsdom + 가짜 Firebase + 가짜 IndexedDB. 운영 DB·네트워크·푸시 서버로 나가지 않는다.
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
const HTML = fs.readFileSync(path.join(ROOT, 'JISU', 'index.html'), 'utf8');
const today = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Seoul', year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date());
const y = new Date(today + 'T00:00:00Z'); y.setUTCDate(y.getUTCDate() - 1);
const y2 = new Date(today + 'T00:00:00Z'); y2.setUTCDate(y2.getUTCDate() - 2);

const sleep = ms => new Promise(r => setTimeout(r, ms));

const CMDS = [
  { id: 'c1', target: 'outbound:RAS-2', kind: 'instruction', text: 'RAS-2 10.56 TON 상차', at: '12. 18. 08:10', day: today, completed: true, completedAt: '12. 18. 16:00', done: 10.56, by: '김지수' },
  { id: 'c2', target: 'inbound:SH', kind: 'instruction', text: 'SH 원료 18 TON 입고', at: '12. 18. 09:00', day: today, completed: true, completedAt: '12. 18. 15:00', done: 18, by: '2조 박정호' },
  { id: 'c3', target: 'production-a', kind: 'instruction', text: 'A라인 12 TON', at: '12. 18. 08:00', day: today, completed: true, completedAt: '12. 18. 16:30', done: 12, by: '1조' },
  /* 오늘 아직 마감 전(18시 이전) 진행 중인 작업 — 토글을 켜야 집계에 들어온다 */
  { id: 'c4', target: 'packaging', kind: 'instruction', text: '포장 5 LOT', at: '12. 18. 09:30', day: today, completed: false, working: true, done: 3, by: '4조', carryCount: 3, carryFrom: 'old1', origDay: y2.toISOString().slice(0, 10) },
  { id: 'c5', target: 'production-d', kind: 'instruction', text: 'D라인 8 TON 생산', at: '12. 18. 21:30', day: today, completed: false, by: '3조', carryCount: 2, carryFrom: 'old2', origDay: y.toISOString().slice(0, 10) }
];

async function loadPage() {
  const errors = [];
  const vc = new VirtualConsole();
  vc.on('jsdomError', e => { const m = String(e.message || e); if (!/Not implemented|Could not load img/.test(m)) errors.push('jsdom: ' + m.slice(0, 200)); });
  vc.on('error', (...a) => errors.push('error: ' + a.map(String).join(' ').slice(0, 200)));
  const fake = makeFakeFirebase();
  const dom = new JSDOM(HTML, {
    url: 'https://jisu.test/POSCO-M/JISU/index.html',
    runScripts: 'dangerously', pretendToBeVisual: true, virtualConsole: vc,
    beforeParse(w) {
      quietWindow.install(w);
      w.firebase = fake.firebase;
      w.indexedDB = fidb.indexedDB;
      ['IDBKeyRange', 'IDBObjectStore', 'IDBIndex', 'IDBCursor', 'IDBCursorWithValue', 'IDBDatabase', 'IDBTransaction', 'IDBRequest', 'IDBOpenDBRequest', 'IDBFactory', 'IDBVersionChangeEvent'].forEach(n => { if (fidb[n]) w[n] = fidb[n]; });
      w.alert = () => { }; w.confirm = () => true;
      w.matchMedia = w.matchMedia || (() => ({ matches: false, addListener() { }, removeListener() { }, addEventListener() { }, removeEventListener() { } }));
      w.ResizeObserver = w.ResizeObserver || class { observe() { } unobserve() { } disconnect() { } };
      w.IntersectionObserver = w.IntersectionObserver || class { observe() { } unobserve() { } disconnect() { } };
      w.scrollTo = () => { };
      w.TextEncoder = w.TextEncoder || TextEncoder; w.TextDecoder = w.TextDecoder || TextDecoder;
      w.fetch = () => Promise.resolve({ ok: true, status: 200, json: () => Promise.resolve({}), text: () => Promise.resolve('') });
      w.URL.createObjectURL = () => 'blob:jisu-test'; w.URL.revokeObjectURL = () => { };
      w.HTMLAnchorElement.prototype.click = function () { if (this.hasAttribute('download')) (w.__downloads = w.__downloads || []).push(this.getAttribute('download')); };
      w.localStorage.setItem('jisu-commands-v1', JSON.stringify(CMDS));
      w.localStorage.setItem('jisu-memos-v1', '[]');
      w.localStorage.setItem('jisu-user', '김지수');
      try {
        const p = Object.fromEntries(new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Seoul', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', hour12: false }).formatToParts(new Date()).map(x => [x.type, x.value]));
        const hh = Number(p.hour === '24' ? 0 : p.hour);
        if (hh >= 8) w.sessionStorage.setItem('jisu-auto-excel-asked', p.year + '-' + p.month + '-' + p.day + (hh >= 18 ? '-pm' : '-am'));
      } catch (_) { }
    }
  });
  await sleep(2600);
  return { w: dom.window, errors };
}

test('① 정적 — 일일 요약 Plan vs Actual(목표량·실적량·달성률·차이) · 금일 진행분 포함 토글 · 이월 보강 사양', () => {
  /* 2026-12-19 대시보드형 개편 — 집계 표가 20행 머리글·21~34행 14구역·35행 합계로 내려가고
     목표량(H)·실적량(I)·달성률(J)·차이(L) 열과 G~J 의미(Goal·Actual·Rate·Diff)는 그대로 수식으로 살아 있다. */
  const sumBlock = HTML.slice(HTML.indexOf("var name = '일일 요약'"), HTML.indexOf('saveSheet(name, out);') + 40);
  assert.ok(sumBlock.includes("'목표량'") && sumBlock.includes("'실적량'") && sumBlock.includes("'달성률'") && sumBlock.includes("'차이'"), 'Plan vs Actual 머리 글이 없다');
  assert.ok(sumBlock.includes("'SUM(' + ref + 'D5:D' + last + ')'"), '목표량 SUM 수식이 없다');
  assert.ok(sumBlock.includes("'SUM(' + ref + 'E5:E' + last + ')'"), '실적량 SUM 수식이 없다');
  assert.ok(sumBlock.includes("'IF(H' + r + '=0,0,I' + r + '/H' + r + ')'"), '실적 달성률 수식이 없다');
  assert.ok(sumBlock.includes("'I' + r + '-H' + r"), '차이 수식이 없다');
  assert.ok(sumBlock.includes('SUM(H21:H34)') && sumBlock.includes('SUM(I21:I34)') && sumBlock.includes('IF(H35=0,0,I35/H35)') && sumBlock.includes('I35-H35'), '전체 합계 행 수식이 없다');
  assert.match(HTML, /id="pfLiveToggle"[^>]*aria-pressed="false"[^>]*>금일 진행분 포함<\/button>/, '금일 진행분 포함 토글이 없다');
  assert.match(HTML, /\(includeLive&&dayOf\(x\)===today\(\)\)/, '토글이 오늘 미마감 작업을 포함하지 않는다');
  assert.match(HTML, /\(includeLive&&day===t\)/, '토글이 오늘 미마감 물량을 포함하지 않는다');
  assert.match(HTML, /function carryInsights\(d\)\{/, 'carryInsights 가 없다');
  assert.match(HTML, /const day=t\.min>=480&&t\.min<1080;/, '08:00~18:00 주간 판정이 없다');
  assert.match(HTML, /반복 이월 TOP 3 \(2회 이상 미완료\)/, 'PPT 반복 이월 Top 3 라벨이 없다');
  assert.match(HTML, /만성 병목 구역 TOP 3/, 'PPT 만성 병목 Top 3 라벨이 없다');
});

test('② jsdom — 엑셀 Plan vs Actual 수식 · 실시간 토글 · 반복 이월/주·야간 태깅 · PPT 반영', async () => {
  const { w, errors } = await loadPage();
  try {
    /* ── 엑셀 생성 → openpyxl 로 실제 파일 검사 ── */
    const res = await w.jisuExportWork({ day: today, download: false });
    assert.equal(res.format, 'xlsx');
    const rep = w.__jisuLastReport;
    assert.ok(rep && rep.bytes && rep.bytes.length > 20000, '일일보고서 바이트가 없다');
    const xlsxPath = path.join(os.tmpdir(), 'jisu-enhance-' + process.pid + '.xlsx');
    fs.writeFileSync(xlsxPath, Buffer.from(rep.bytes));
    const py = `
import json, openpyxl, sys
wb = openpyxl.load_workbook(sys.argv[1])
ws = wb['일일 요약']
out = {'dims': ws.dimensions, 'max_row': ws.max_row, 'max_col': ws.max_column, 'rows': {}}
for r in (2, 6, 7, 20, 21, 24, 34, 35):
    out['rows'][str(r)] = [ws.cell(r, c).value for c in range(1, 13)]
out['fmt'] = {'j21': ws.cell(21, 10).number_format, 'e21': ws.cell(21, 5).number_format, 'j35': ws.cell(35, 10).number_format}
out['zones'] = wb.sheetnames
out['links'] = [(ws.cell(r, 2).value, ws.cell(r, 2).hyperlink.location if ws.cell(r, 2).hyperlink else None) for r in (7, 10, 13, 14, 17, 24, 25)]
out['grid'] = ws.sheet_view.showGridLines
out['cf'] = [str(c.sqref) for c in ws.conditional_formatting]
print(json.dumps(out, ensure_ascii=False))
`;
    const pyOut = JSON.parse(execFileSync('python3', ['-c', py, xlsxPath], { maxBuffer: 16 * 1024 * 1024 }).toString());
    fs.rmSync(xlsxPath, { force: true });
    assert.equal(pyOut.dims, 'A1:L44', '요약 시트 범위가 A1:L44 가 아니다: ' + pyOut.dims);
    assert.equal(pyOut.max_col, 12);
    assert.equal(pyOut.grid, false, '눈금선이 숨겨지지 않았다');
    /* 상단 타이틀 + 기준일 + 작성자 (2행 한 줄) */
    assert.match(String(pyOut.rows['2'][2]), /일일 실적 보고서$/, '타이틀이 없다: ' + pyOut.rows['2'][2]);
    assert.equal(pyOut.rows['2'][10], '작성자 : 김지수', '작성자 칸이 없다');
    /* KPI 4카드 수식 */
    assert.deepEqual(pyOut.rows['7'].slice(2, 10), ['=SUM(E21:E34)', null, '14개 구역', '=SUM(F21:F34)', '=IF(E35=0,0,F35/E35)', '=MAX(0,E35-F35)', '="이월 "&G35&"건"', '=I35'], 'KPI 카드 수식이 다르다');
    assert.equal(pyOut.rows['7'][11], '=IF(H35=0,0,I35/H35)', 'KPI 목표 대비 달성률 수식이 다르다');
    /* 구역별 집계 표 머리글 (20행) — 목표량·실적량·달성률·차이 */
    assert.deepEqual(pyOut.rows['20'].slice(2, 12), ['구역', null, '작업', '완료', '이월', '목표량', '실적량', '달성률', null, '차이'], '집계 표 머리글');
    /* 출고 행(21) — COUNTA·COUNTIF(완료·이월)·SUM(목표·실적)·달성률·차이 */
    assert.deepEqual(pyOut.rows['21'].slice(2, 12), ['출고', null, '=COUNTA(출고!C5:C14)', '=COUNTIF(출고!G5:G14,"작업완료")', '=COUNTIF(출고!G5:G14,"이월")', '=SUM(출고!D5:D14)', '=SUM(출고!E5:E14)', '=IF(H21=0,0,I21/H21)', null, '=I21-H21'], '출고 Plan vs Actual 수식');
    /* 포장(2동) 행(24) */
    assert.equal(pyOut.rows['24'][2], '포장(2동)');
    assert.equal(pyOut.rows['24'][7], "=SUM('포장(2동)'!D5:D14)");
    assert.equal(pyOut.rows['24'][8], "=SUM('포장(2동)'!E5:E14)");
    assert.equal(pyOut.rows['24'][9], '=IF(H24=0,0,I24/H24)');
    assert.equal(pyOut.rows['24'][11], '=I24-H24');
    /* 생산H 행(34) */
    assert.equal(pyOut.rows['34'][2], '생산H');
    assert.equal(pyOut.rows['34'][4], '=COUNTA(생산H!C5:C14)');
    /* 합계 행(35) */
    assert.match(String(pyOut.rows['35'][2]), /14개 구역 통합/, '전체 합계 행 라벨이 깨졌다');
    assert.deepEqual(pyOut.rows['35'].slice(4, 12), ['=SUM(E21:E34)', '=SUM(F21:F34)', '=SUM(G21:G34)', '=SUM(H21:H34)', '=SUM(I21:I34)', '=IF(H35=0,0,I35/H35)', null, '=I35-H35'], '전체 합계 수식');
    assert.equal(pyOut.fmt.j21, '0.0%', '실적 달성률(J열)이 % 서식이 아니다: ' + pyOut.fmt.j21);
    assert.equal(pyOut.fmt.j35, '0.0%', '전체 달성률이 % 서식이 아니다');
    assert.equal(pyOut.fmt.e21, '#,##0', '작업 건수 서식이 다르다');
    /* 왼쪽 인덱스 메뉴(A~B열) 내부 하이퍼링크(#시트명!A1) */
    assert.deepEqual(pyOut.links.map(x => x[1]), ['\'일일 요약\'!A1', '출고!A1', '\'포장(2동)\'!A1', '\'포장(3동)\'!A1', '생산A!A1', '생산H!A1', '\'공지·예정\'!A1'], '내부 하이퍼링크가 다르다');
    /* 조건부 서식 데이터 바 14구역 */
    assert.equal(pyOut.cf.filter(s => s.startsWith('J')).length, 14, '데이터 바 조건부 서식이 14구역이 아니다');
    assert.equal(pyOut.zones.length, 18, '시트 수가 18개(일일 요약 16 + 4조_교대_KPI + TBM)가 아니다');
    /* 구역 시트의 목표량(D)·완료량(E) 실제 값이 SUM 범위 안에 들어 있다 */
    assert.equal(rep.model.zones.outbound.tasks[0].goalN, 10.56);
    assert.equal(rep.model.zones.outbound.tasks[0].done, 10.56);

    /* ── 실적 모달: 금일 진행분 포함 토글 전/후 ── */
    w.document.getElementById('perfBtn').click();
    await sleep(500);
    const dbg0 = w.jisuPerfDebug();
    assert.equal(dbg0.includeLive, false);
    assert.equal(dbg0.work, 3, '토글 전(18시 마감 기준)에는 오늘 미마감 2건이 빠져야 한다: ' + dbg0.work);
    assert.equal(dbg0.carry, 0);
    const tog = w.document.getElementById('pfLiveToggle');
    assert.ok(tog, '#pfLiveToggle 이 없다');
    assert.equal(tog.getAttribute('aria-pressed'), 'false');
    tog.click();
    await sleep(500);
    const dbg1 = w.jisuPerfDebug();
    assert.equal(dbg1.includeLive, true);
    assert.equal(tog.getAttribute('aria-pressed'), 'true');
    assert.equal(dbg1.work, 5, '토글 후에는 오늘 진행분 2건이 포함되어야 한다: ' + dbg1.work);
    assert.equal(dbg1.carry, 2);
    assert.equal(dbg1.sheets, 11, '시트 수는 11장 그대로여야 한다');
    assert.equal(dbg1.repeatCarry.length, 2);
    assert.equal(dbg1.repeatCarry[0].zoneName, '포장');
    assert.equal(dbg1.repeatCarry[0].carryCount, 3);
    assert.equal(dbg1.repeatCarry[0].tag, '주간');
    assert.equal(dbg1.repeatCarry[0].time, '09:30');
    assert.equal(dbg1.repeatCarry[1].zoneName, '생산D');
    assert.equal(dbg1.repeatCarry[1].carryCount, 2);
    assert.equal(dbg1.repeatCarry[1].tag, '야간');
    assert.equal(dbg1.repeatCarry[1].time, '21:30');
    assert.equal(dbg1.chronicZones[0].zone, 'packaging');
    assert.equal(dbg1.chronicZones[0].repeat, 1);
    assert.equal(dbg1.dayNight.day, 1); assert.equal(dbg1.dayNight.night, 1); assert.equal(dbg1.dayNight.unknown, 0);
    const body = w.document.getElementById('pfSlide').textContent;
    assert.match(body, /금일 진행분 포함/);
    assert.match(body, /반복 이월\(2회 이상\) TOP 3/);
    assert.match(body, /만성 병목 구역 TOP 3/);
    assert.match(body, /주간 09:30/);
    assert.match(body, /야간 21:30/);

    /* ── PPT 생성(토글 켠 상태) → slide8.xml 에 이월 보강 · 금일 진행분 포함 ── */
    w.document.getElementById('pfPptBtn').click();
    await sleep(300);
    const okBtn = w.document.getElementById('dlConfirmOk');
    assert.ok(okBtn, 'PPT 다운로드 확인 창이 뜨지 않았다');
    okBtn.click();
    for (let i = 0; i < 80; i++) { if (w.__jisuPerfPpt) break; await sleep(150); }
    assert.ok(w.__jisuPerfPpt && w.__jisuPerfPpt.slides === 12, 'PPT 12장 생성 실패: ' + JSON.stringify(w.__jisuPerfPpt));
    const buf = Buffer.from(await new Promise((resolve, reject) => {
      const fr = new w.FileReader(); fr.onload = () => resolve(fr.result); fr.onerror = () => reject(fr.error); fr.readAsArrayBuffer(w.__jisuPerfPptBlob);
    }));
    const pptPath = path.join(os.tmpdir(), 'jisu-enhance-' + process.pid + '.pptx');
    fs.writeFileSync(pptPath, buf);
    const py2 = `
import json, re, sys, zipfile
z = zipfile.ZipFile(sys.argv[1])
s8 = z.read('ppt/slides/slide8.xml').decode('utf-8')
s1 = z.read('ppt/slides/slide1.xml').decode('utf-8')
out = {'slides': len([n for n in z.namelist() if re.match(r'ppt/slides/slide\\d+\\.xml$', n)]),
       'text8': re.findall(r'<a:t>([^<]*)</a:t>', s8),
       'text1': re.findall(r'<a:t>([^<]*)</a:t>', s1)}
print(json.dumps(out, ensure_ascii=False))
`;
    const pptOut = JSON.parse(execFileSync('python3', ['-c', py2, pptPath], { maxBuffer: 16 * 1024 * 1024 }).toString());
    fs.rmSync(pptPath, { force: true });
    assert.equal(pptOut.slides, 12, 'PPT 슬라이드가 12장이 아니다');
    const t8 = pptOut.text8.join(' | ');
    assert.match(t8, /반복 이월\(2회 이상\)·만성 병목 TOP 3 및 주·야간 태깅/, 'PPT 이월 장표 제목이 없다');
    assert.match(t8, /이월 3회 · 발생 \S+\s+·\s+주간 09:30 자동 태깅/, '반복 이월 1순위/주간 태깅이 없다: ' + t8);
    assert.match(t8, /이월 2회 · 발생 \S+\s+·\s+야간 21:30 자동 태깅/, '반복 이월 2순위/야간 태깅이 없다: ' + t8);
    assert.match(t8, /만성 병목 구역 TOP 3/);
    assert.match(t8, /시간대 자동 태깅  ·  주간 08:00~18:00  1건  \/  야간 18:00~08:00  1건/, '주·야간 집계 요약이 없다');
    assert.match(pptOut.text1.join(' | '), /금일 진행분 포함/, 'PPT 표지에 실시간 집계 기준이 없다');
    assert.match(t8, /금일 진행분 포함/, 'PPT 이월 장표 각주에 실시간 기준이 없다');

    assert.deepEqual(errors, [], 'JS 오류: ' + errors.join(' | '));
  } finally {
    quietWindow.stop(w); quietWindow.closeAll();
  }
});
