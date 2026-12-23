// 실행: node --test tests/daily-excel-dashboard-20261219.test.js
// 2026-12-19 수뽕 님 지시 — POSCO-M 일일 엑셀 '일일 요약' 시트를 승인 시안(대시보드형)으로 개편
//   · 눈금선 숨김 · 오프화이트 배경(#F6F5FA) · 인쇄 페이지 설정 유지
//   · 왼쪽 A~B열 인덱스 메뉴(내부 하이퍼링크 #시트명!A1) · 상단 타이틀 + 기준일 + 작성자
//   · KPI 4카드(전체 금일작업·작업 완료·이월·미완료·목표 대비 실적, 수식)
//   · 네이티브 엑셀 차트 2종(drawing1.xml + chart1.xml·chart2.xml) — 목표 대비 실적 추이 · 작업 상태 도넛
//   · 하단 구역별 집계 표(14구역+합계, COUNTA·COUNTIF·SUM·달성률·차이 + 조건부 서식 dataBar) · 특이사항·현장 사진 요약
//   · 화면/로그인/주소/다른 15개 시트 무손상 · 운영 DB·푸시·ntfy 무접촉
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
const ZONES_14 = ['outbound', 'inbound', 'pitch', 'packaging', 'packaging-d', 'environment',
  'production-a', 'production-b', 'production-c', 'production-d', 'production-e', 'production-f', 'production-g', 'production-h'];
const SHEET_NAMES = ['일일 요약', '출고', '입고', '피치', '포장(2동)', '포장(3동)', '환경', '생산A', '생산B', '생산C', '생산D', '생산E', '생산F', '생산G', '생산H', '공지·예정', '4조_교대_KPI', 'TBM'];   /* 2026-12-22 교대 KPI · 2026-12-23 TBM 시트 신설 */

/* 실제 디코딩 가능한 작은 JPEG (48×36) — openpyxl 이 이미지 경고 없이 읽도록 */
const PHOTO_URL = 'data:image/jpeg;base64,/9j/4AAQSkZJRgABAQAAAQABAAD/2wBDAAYEBQYFBAYGBQYHBwYIChAKCgkJChQODwwQFxQYGBcUFhYaHSUfGhsjHBYWICwgIyYnKSopGR8tMC0oMCUoKSj/2wBDAQcHBwoIChMKChMoGhYaKCgoKCgoKCgoKCgoKCgoKCgoKCgoKCgoKCgoKCgoKCgoKCgoKCgoKCgoKCgoKCgoKCj/wAARCAAkADADASIAAhEBAxEB/8QAHwAAAQUBAQEBAQEAAAAAAAAAAAECAwQFBgcICQoL/8QAtRAAAgEDAwIEAwUFBAQAAAF9AQIDAAQRBRIhMUEGE1FhByJxFDKBkaEII0KxwRVS0fAkM2JyggkKFhcYGRolJicoKSo0NTY3ODk6Q0RFRkdISUpTVFVWV1hZWmNkZWZnaGlqc3R1dnd4eXqDhIWGh4iJipKTlJWWl5iZmqKjpKWmp6ipqrKztLW2t7i5usLDxMXGx8jJytLT1NXW19jZ2uHi4+Tl5ufo6erx8vP09fb3+Pn6/8QAHwEAAwEBAQEBAQEBAQAAAAAAAAECAwQFBgcICQoL/8QAtREAAgECBAQDBAcFBAQAAQJ3AAECAxEEBSExBhJBUQdhcRMiMoEIFEKRobHBCSMzUvAVYnLRChYkNOEl8RcYGRomJygpKjU2Nzg5OkNERUZHSElKU1RVVldYWVpjZGVmZ2hpanN0dXZ3eHl6goOEhYaHiImKkpOUlZaXmJmaoqOkpaanqKmqsrO0tba3uLm6wsPExcbHyMnK0tPU1dbX2Nna4uPk5ebn6Onq8vP09fb3+Pn6/9oADAMBAAIRAxEAPwD1SiiivkT6gKKKKACiiigAooooAKKKKACiiigAooooAKKKKACiiigD/9k=';

/* ── ① 소스 사양 ─────────────────────────────────────────────── */
test('① 정적 — 대시보드형 일일 요약 블록(시안 요소·차트·데이터 바·하이퍼링크)이 코드에 있다', () => {
  const a = HTML.indexOf('/* --- 1) 일일 요약');
  const b = HTML.indexOf('/* --- 2) 14개 구역 시트');
  assert.ok(a > 0 && b > a, '일일 요약 블록을 찾지 못했다');
  const block = HTML.slice(a, b);
  /* 눈금선 숨김 + 오프화이트 배경 + 인쇄 설정 유지(템플릿 그대로 둠) */
  assert.match(block, /showGridLines="true"\/, '\$1showGridLines="0"'/, '눈금선 숨김 치환이 없다');
  assert.match(block, /bg: 'FFF6F5FA'/, '오프화이트 배경(#F6F5FA)이 없다');
  assert.doesNotMatch(block, /pageSetup|<pageMargins/, '인쇄 페이지 설정을 코드가 건드리면 안 된다(템플릿 유지)');
  /* 상단 타이틀 + 기준일 + 작성자 */
  assert.match(block, /dayTxt \+ ' 일일 실적 보고서'/, '타이틀 문구가 없다');
  assert.match(block, /'작성자 : ' \+ AUTHOR/, '작성자 문구가 없다');
  /* 왼쪽 인덱스 메뉴(A~B열) 내부 하이퍼링크 #시트명!A1 */
  assert.match(block, /function LOC\(sheetName\)/, '내부 하이퍼링크 location 헬퍼가 없다');
  assert.match(block, /LINK\('B7', LOC\('일일 요약'\)/, '일일 요약 메뉴 링크가 없다');
  assert.match(block, /ZONE_SHEETS\.slice\(0, 6\)\.forEach[\s\S]{0,500}LINK\('B' \+ r, LOC\(z\.sheet\)/, '주요 구역 6개 링크가 없다');
  assert.match(block, /ZONE_SHEETS\.slice\(6, 14\)\.forEach[\s\S]{0,500}LINK\('B' \+ r, LOC\(z\.sheet\)/, '생산 A~H 8개 링크가 없다');
  assert.match(block, /LINK\('B25', LOC\('공지·예정'\)/, '공지·예정 링크가 없다');
  assert.match(block, /LINK\('C' \+ r, LOC\(s\.sheet\), s\.sheet\)/, '집계 표 구역명 링크가 없다');
  /* KPI 4카드 + 포인트 컬러 바 */
  ['F97316', '10B981', '8B5CF6', '3B82F6'].forEach(hex => assert.ok(block.includes(hex), 'KPI 포인트 컬러 ' + hex + ' 가 없다'));
  assert.match(block, /'전체 금일작업'/, 'KPI1 라벨이 없다');
  assert.match(block, /'작업 완료'/, 'KPI2 라벨이 없다');
  assert.match(block, /'이월 · 미완료'/, 'KPI3 라벨이 없다');
  assert.match(block, /'목표 대비 실적 \(톤\/LOT\)'/, 'KPI4 라벨이 없다');
  assert.match(block, /'=SUM\(E21:E34\)'/, '전체 금일작업 COUNTA 합산 수식이 없다');
  assert.match(block, /'=SUM\(F21:F34\)'/, '작업 완료 합산 수식이 없다');
  assert.match(block, /'=MAX\(0,E35-F35\)'/, '이월·미완료 수식이 없다');
  assert.match(block, /'=I35'/, '목표 대비 실적 실적량 수식이 없다');
  /* 네이티브 차트 2종 */
  assert.match(block, /files\.set\('xl\/drawings\/drawing1\.xml'/, 'drawing1.xml 생성이 없다');
  assert.match(block, /files\.set\('xl\/charts\/chart1\.xml'/, 'chart1.xml 생성이 없다');
  assert.match(block, /files\.set\('xl\/charts\/chart2\.xml'/, 'chart2.xml 생성이 없다');
  assert.match(block, /<c:areaChart>/, '실적량 영역 차트가 없다');
  assert.match(block, /<c:lineChart>/, '목표량 꺾은선 차트가 없다');
  assert.match(block, /<c:doughnutChart>/, '도넛 차트가 없다');
  assert.ok(block.indexOf('var catRange = "\'일일 요약\'!$C$" + ZROW0 + ":$C$" + ZROW1;') >= 0, '차트 범례(구역) 참조가 없다');
  assert.ok(block.indexOf('var actRange = "\'일일 요약\'!$I$" + ZROW0 + ":$I$" + ZROW1;') >= 0, '차트 실적량 범위 참조가 없다');
  assert.ok(block.indexOf('var goalRange = "\'일일 요약\'!$H$" + ZROW0 + ":$H$" + ZROW1;') >= 0, '차트 목표량 범위 참조가 없다');
  assert.ok(block.indexOf("\\'일일 요약\\'!$H$39:$H$41") >= 0, '도넛 범주(H39:H41) 참조가 없다');
  assert.ok(block.indexOf("\\'일일 요약\\'!$J$39:$J$41") >= 0, '도넛 값(J39:J41) 참조가 없다');
  assert.match(block, /type="dataBar"/, '조건부 서식 데이터 바(cfRule type="dataBar")가 없다');
  assert.match(block, /특이사항 · 현장 사진 요약/, '특이사항·현장 사진 요약 박스가 없다');
  assert.match(block, /addCT\('\/xl\/charts\/chart1\.xml', 'application\/vnd\.openxmlformats-officedocument\.drawingml\.chart\+xml'\)/, '차트 Content_Type 이 없다');
  /* 다른 시트 무손상 — 구역 시트 블록·공지·예정 블록·로그인 스크립트는 그대로 */
  assert.ok(HTML.includes("/* --- 2) 14개 구역 시트: 작업 내역 + (고유 표) + 특이사항 + 현장 사진 --- */"));
  assert.ok(HTML.includes("/* --- 3) 공지·예정 (전체 공지 + 달력 예정 + 전체(*) 특이사항) --- */"));
  assert.ok(HTML.includes('login-gate.js?v='));
});

/* ── ② 실제 생성 xlsx 전수 검증 (ZIP·XML·openpyxl·수식·차트·조건부 서식) ── */
test('② jsdom — 일일 요약 대시보드 xlsx: ZIP/XML 무결성 · openpyxl 로드 · 차트 2종 · dataBar · 하이퍼링크 · 18시트(일일 요약 16 + 4조_교대_KPI + TBM) 유지', async () => {
  const errors = [];
  const vc = new VirtualConsole();
  vc.on('jsdomError', e => { const m = String(e.message || e); if (!/Not implemented|Could not load img/.test(m)) errors.push('jsdom: ' + m.slice(0, 200)); });
  const fake = makeFakeFirebase();
  const dom = new JSDOM(HTML, {
    url: 'https://jisu.test/POSCO-M/JISU/index.html',
    runScripts: 'dangerously', pretendToBeVisual: true, virtualConsole: vc,
    beforeParse(w) {
      quietWindow.install(w);
      w.firebase = fake.firebase;
      w.indexedDB = fidb.indexedDB;
      ['IDBKeyRange', 'IDBObjectStore', 'IDBIndex', 'IDBCursor', 'IDBCursorWithValue', 'IDBDatabase', 'IDBTransaction', 'IDBRequest', 'IDBOpenDBRequest', 'IDBFactory', 'IDBVersionChangeEvent'].forEach(n => { if (fidb[n]) w[n] = fidb[n]; });
      w.TextEncoder = TextEncoder; w.TextDecoder = TextDecoder;
      w.alert = () => { };
      w.matchMedia = w.matchMedia || (() => ({ matches: false, addListener() { }, removeListener() { }, addEventListener() { }, removeEventListener() { } }));
      w.ResizeObserver = w.ResizeObserver || class { observe() { } unobserve() { } disconnect() { } };
      w.IntersectionObserver = w.IntersectionObserver || class { observe() { } unobserve() { } disconnect() { } };
      w.scrollTo = () => { };
      w.URL.createObjectURL = () => 'blob:fake'; w.URL.revokeObjectURL = () => { };
      w.fetch = () => Promise.resolve({ ok: true, status: 200, json: () => Promise.resolve({}), text: () => Promise.resolve('') });
      w.XMLHttpRequest = class { open() { } send() { } setRequestHeader() { } addEventListener() { } };
    }
  });
  const w = dom.window;
  try {
    await new Promise(r => setTimeout(r, 3000));
    const core = w.jisuDailyReport;
    assert.ok(core && typeof core.build === 'function', 'jisuDailyReport.build 를 찾지 못했습니다');

    const day = '2026-12-19';
    const task = (target, text, status, goalN, done, urgent) => ({ target, text, goalN, goalU: 'TON', done, status, by: '김지수', at: '12. 19. 09:00', doneAt: status === '작업완료' ? '16:00' : '', urgent: !!urgent });
    const zones = {};
    ZONES_14.forEach(k => { zones[k] = { tasks: [], memos: [], photos: [] }; });
    zones.outbound.tasks.push(task('출고 · RAS-2', 'RAS-2 10.56 TON 상차', '작업완료', 10.56, 10.56), task('출고', 'L1 6 TON', '작업완료', 6, 6), task('출고', '긴급 상차', '작업중', 10, 5, true));
    zones.inbound.tasks.push(task('입고 · SH', 'SH 18 TON 입고', '작업완료', 18, 18), task('입고', 'HH 입고', '대기', 8, 0));
    zones.pitch.tasks.push(task('피치', '분쇄', '작업완료', 10, 10), task('피치', '투입', '작업완료', 8, 8));
    zones['packaging-d'].tasks.push(task('포장(3동)', '파렛트', '작업완료', 11, 8), task('포장(3동)', '차재', '이월', 11, 7));
    zones['production-a'].tasks.push(task('생산A', 'A라인', '작업완료', 20, 20));
    zones['production-h'].tasks.push(task('생산H', 'H라인', '대기', 10, 0));
    zones.pitch.memos.push({ at: '12. 19. 10:00', text: '분쇄 시작', by: '박은준', ack: true, ackAt: '10:30' });
    zones['packaging-d'].memos.push({ at: '12. 19. 14:00', text: '파레트 차재 대기', by: '김지수', ack: false });
    zones.outbound.memos.push({ at: '12. 19. 11:00', text: '확인 완료', by: '박은준', ack: true, ackAt: '11:20' });
    zones.outbound.photos.push({ at: '09:10', name: '출고_1.jpg', dataUrl: PHOTO_URL, w: 1920, h: 1080 });
    zones.pitch.photos.push({ at: '15:00', name: '피치_1.jpg', dataUrl: PHOTO_URL, w: 1200, h: 900 });
    zones.pitch.photos.push({ at: '15:10', name: '피치_2.jpg', dataUrl: PHOTO_URL, w: 1200, h: 900 });

    const model = {
      day, author: '김지수', zones,
      inbound: { rows: [{ day, lot: 'HH261219', bag: '7', kg: 924.8, worker: '박은준', car: '', hist: '' }] },
      pitch: { rows: [{ day, item: '분쇄', unit: '1호기', qty: 20, status: '작업완료', start: '15:00', end: '17:00', by: '박은준' }] },
      env: { rows: [{ unitLabel: '7,8호기', equip: '분체', round: 1, status: '작업완료', start: '08:10', end: '08:40' }] },
      notices: [{ target: '전체', text: 'QA 공지', urgent: false, by: '김지수', at: '08:00', status: '게시중' }],
      plans: [], memos: [], photos: [], counts: {}
    };
    const out = core.build(model);
    assert.ok(out && out.bytes && out.bytes.length > 50000, 'xlsx 바이트가 만들어지지 않았다');
    assert.equal(out.photoSkipped || 0, 0, '정상 사진이 제외됐다');

    const xlsxPath = path.join(os.tmpdir(), 'jisu-dash-' + process.pid + '.xlsx');
    fs.writeFileSync(xlsxPath, Buffer.from(out.bytes));
    const py = `
import json, sys, zipfile, warnings, re
import xml.etree.ElementTree as ET
path = sys.argv[1]
z = zipfile.ZipFile(path)
bad_xml = []
for n in z.namelist():
    if n.endswith('.xml') or n.endswith('.rels'):
        try: ET.fromstring(z.read(n))
        except Exception as e: bad_xml.append(n + ': ' + str(e))
NS = {'m': 'http://schemas.openxmlformats.org/spreadsheetml/2006/main', 'c': 'http://schemas.openxmlformats.org/drawingml/2006/chart', 'a': 'http://schemas.openxmlformats.org/drawingml/2006/main', 'xdr': 'http://schemas.openxmlformats.org/drawingml/2006/spreadsheetDrawing'}
s1 = z.read('xl/worksheets/sheet1.xml').decode('utf-8')
root = ET.fromstring(s1)
rows = root.findall('.//m:sheetData/m:row', NS)
coords = [c.get('r') for c in root.findall('.//m:sheetData/m:row/m:c', NS)]
merges = [m.get('ref') for m in root.findall('.//m:mergeCell', NS)]
def ci(s):
    n = 0
    for ch in s: n = n * 26 + (ord(ch) - 64)
    return n
def parse(ref):
    a, b = ref.split(':')
    m1 = re.match(r'([A-Z]+)(\\d+)', a); m2 = re.match(r'([A-Z]+)(\\d+)', b)
    return (ci(m1.group(1)), int(m1.group(2)), ci(m2.group(1)), int(m2.group(2)))
rs = [parse(m) for m in merges]
ov = 0
for i in range(len(rs)):
    for j in range(i + 1, len(rs)):
        a = rs[i]; b = rs[j]
        if not (a[2] < b[0] or b[2] < a[0] or a[3] < b[1] or b[3] < a[1]): ov += 1
# max row/col of actual cells
mxr = mxc = 0
for c in coords:
    mm = re.match(r'([A-Z]+)(\\d+)', c)
    mxc = max(mxc, ci(mm.group(1))); mxr = max(mxr, int(mm.group(2)))
styles = ET.fromstring(z.read('xl/styles.xml'))
xfs = styles.findall('.//m:cellXfs/m:xf', NS)
bad_s = sum(1 for c in root.findall('.//m:sheetData/m:row/m:c', NS) if c.get('s') is not None and int(c.get('s')) >= len(xfs))
grid = re.search(r'<sheetView[^>]*showGridLines="(\\d)"', s1).group(1)
ct = z.read('[Content_Types].xml').decode('utf-8')
ch1 = ET.fromstring(z.read('xl/charts/chart1.xml'))
ch2 = ET.fromstring(z.read('xl/charts/chart2.xml'))
def sers(chart, tag):
    out = []
    for grp in chart.findall('.//c:' + tag, NS):
        for s in grp.findall('c:ser', NS):
            out.append({'name': (s.findtext('c:tx/c:strRef/c:strCache/c:pt/c:v', default='', namespaces=NS)),
                        'cat': s.findtext('c:cat/c:strRef/c:f', default='', namespaces=NS),
                        'val': s.findtext('c:val/c:numRef/c:f', default='', namespaces=NS),
                        'nv': len(s.findall('c:val/c:numRef/c:numCache/c:pt', NS)),
                        'nc': len(s.findall('c:cat/c:strRef/c:strCache/c:pt', NS))})
    return out
dr = z.read('xl/drawings/drawing1.xml').decode('utf-8')
anchors = re.findall(r'<xdr:from><xdr:col>(\\d+)</xdr:col>.*?<xdr:row>(\\d+)</xdr:row>.*?</xdr:from><xdr:to><xdr:col>(\\d+)</xdr:col>.*?<xdr:row>(\\d+)</xdr:row>', dr)
drels = z.read('xl/drawings/_rels/drawing1.xml.rels').decode('utf-8')
srels = z.read('xl/worksheets/_rels/sheet1.xml.rels').decode('utf-8')
warnings.simplefilter('error')
import openpyxl
opened = None
try:
    wb = openpyxl.load_workbook(path)
    ws = wb['일일 요약']
    opened = {'dims': ws.dimensions, 'max_row': ws.max_row, 'max_col': ws.max_column, 'sheets': wb.sheetnames,
              'merges': len(ws.merged_cells.ranges), 'charts': [type(c).__name__ for c in ws._charts],
              'hyperlinks': sum(1 for row in ws.iter_rows(min_row=1, max_row=ws.max_row, max_col=12) for c in row if c.hyperlink),
              'cf': [(str(cf.sqref), cf.rules[0].type, cf.rules[0].dataBar.color.rgb) for cf in ws.conditional_formatting if cf.rules and cf.rules[0].type == 'dataBar']}
except Exception as e:
    opened = {'error': str(e)}
print(json.dumps({
  'parts': z.namelist(), 'bad_xml': bad_xml, 'rows': len(rows), 'cells': len(coords), 'uniq_cells': len(set(coords)),
  'merges': len(merges), 'merges_uniq': len(set(merges)), 'merge_overlaps': ov, 'maxr': mxr, 'maxc': mxc,
  'xfs': len(xfs), 'bad_style_refs': bad_s, 'grid': grid, 'dim': re.search(r'<dimension ref="([^"]+)"', s1).group(1),
  'has_pageSetup': '<pageSetup' in s1, 'orientation': re.search(r'<pageSetup[^>]*orientation="([^"]+)"', s1).group(1),
  'has_printOptions': '<printOptions' in s1, 'has_headerFooter': '<headerFooter' in s1,
  'links': [(h.get('ref'), h.get('location')) for h in root.findall('.//m:hyperlinks/m:hyperlink', NS)],
  'cf': [(c.get('sqref'), c.find('m:cfRule', NS).get('type')) for c in root.findall('.//m:conditionalFormatting', NS)],
  'chart1': {'area': sers(ch1, 'areaChart'), 'line': sers(ch1, 'lineChart'), 'cats': [p.findtext('c:v', namespaces=NS) for p in ch1.findall('.//c:ser/c:cat/c:strRef/c:strCache/c:pt', NS)][:14], 'title': ''.join(t.text or '' for t in ch1.findall('.//c:title//a:t', NS))},
  'chart2': {'donut': sers(ch2, 'doughnutChart'), 'cats': [p.findtext('c:v', namespaces=NS) for p in ch2.findall('.//c:ser/c:cat/c:strRef/c:strCache/c:pt', NS)], 'vals': [p.findtext('c:v', namespaces=NS) for p in ch2.findall('.//c:ser/c:val/c:numRef/c:numCache/c:pt', NS)], 'title': ''.join(t.text or '' for t in ch2.findall('.//c:title//a:t', NS))},
  'anchors': anchors, 'drawing_rels_charts': re.findall(r'Target="([^"]+)"', drels), 'sheet_rels_drawing': re.findall(r'Target="([^"]+)"', srels),
  'ct_chart1': '/xl/charts/chart1.xml' in ct and 'chart+xml' in ct, 'ct_chart2': '/xl/charts/chart2.xml' in ct, 'ct_drawing': '/xl/drawings/drawing1.xml' in ct,
  'sheet_has_drawing': '<drawing r:id="rIdDr1"/>' in s1,
  'openpyxl': opened,
  'cell39': [root.find('.//m:c[@r="C39"]', NS).findtext('.//m:t', default='', namespaces=NS) if root.find('.//m:c[@r="C39"]', NS) is not None else '',
             root.find('.//m:c[@r="F39"]', NS).findtext('.//m:t', default='', namespaces=NS) if root.find('.//m:c[@r="F39"]', NS) is not None else ''],
  'rowHeights': [ (r.get('r'), r.get('ht')) for r in rows[:1] ],
}, ensure_ascii=False))
`;
    const info = JSON.parse(execFileSync('python3', ['-c', py, xlsxPath], { maxBuffer: 32 * 1024 * 1024 }).toString());
    fs.rmSync(xlsxPath, { force: true });

    /* 1) ZIP/XML 무결성·셀/병합 정합성·스타일 참조 */
    assert.deepEqual(info.bad_xml, [], 'XML 파싱 오류: ' + info.bad_xml.join(', '));
    assert.equal(info.rows, 44, '행 수가 44가 아니다');
    assert.equal(info.cells, 528, '셀 수가 44행×12열(528)이 아니다: ' + info.cells);
    assert.equal(info.uniq_cells, 528, '중복 셀 좌표가 있다');
    assert.equal(info.maxr, 44, '실제 마지막 셀 행이 44가 아니다: ' + info.maxr);
    assert.equal(info.maxc, 12, '실제 마지막 셀 열이 L(12)이 아니다: ' + info.maxc);
    assert.equal(info.dim, 'A1:L44', 'dimension ref 가 실제 범위와 다르다: ' + info.dim);
    assert.equal(info.merge_overlaps, 0, '병합 범위가 겹친다');
    assert.equal(info.merges, info.merges_uniq, '중복 병합이 있다');
    assert.ok(info.merges > 40, '병합 범위가 너무 적다: ' + info.merges);
    assert.equal(info.bad_style_refs, 0, 'cellXfs 범위를 벗어난 스타일 참조가 있다');
    /* 2) 눈금선 숨김 · 인쇄 설정 유지 */
    assert.equal(info.grid, '0', '눈금선 숨김(showGridLines="0")이 아니다');
    assert.ok(info.has_pageSetup && info.has_printOptions && info.has_headerFooter, '인쇄 페이지 설정이 사라졌다');
    assert.equal(info.orientation, 'landscape', '가로 인쇄 설정이 바뀌었다');
    /* 3) 내부 하이퍼링크 — 메뉴(14구역+일일 요약+공지·예정) + 집계 표 14구역 */
    const links = info.links;
    assert.equal(links.length, 30, '하이퍼링크 수가 30개가 아니다: ' + links.length);
    const L = Object.fromEntries(links.map(x => [x[0], x[1]]));
    assert.equal(L['B7'], "'일일 요약'!A1");
    assert.equal(L['B10'], '출고!A1');
    assert.equal(L['B11'], '입고!A1');
    assert.equal(L['B12'], '피치!A1');
    assert.equal(L['B13'], "'포장(2동)'!A1");
    assert.equal(L['B14'], "'포장(3동)'!A1");
    assert.equal(L['B15'], '환경!A1');
    assert.equal(L['B17'], '생산A!A1');
    assert.equal(L['B24'], '생산H!A1');
    assert.equal(L['B25'], "'공지·예정'!A1");
    for (let i = 0; i < 14; i++) assert.ok(L['C' + (21 + i)], '집계 표 ' + (21 + i) + '행 구역명 링크가 없다');
    assert.equal(L['C21'], '출고!A1');
    assert.equal(L['C34'], '생산H!A1');
    /* 4) 조건부 서식 dataBar — 달성률 J21:J34 (14구역) */
    assert.equal(info.cf.length, 14, 'dataBar 조건부 서식이 14개가 아니다');
    info.cf.forEach((c, i) => { assert.equal(c[0], 'J' + (21 + i)); assert.equal(c[1], 'dataBar'); });
    /* 5) 네이티브 차트 2종 — 파트·관계·Content_Type·시리즈 참조 */
    assert.ok(info.parts.includes('xl/drawings/drawing1.xml'), 'drawing1.xml 이 없다');
    assert.ok(info.parts.includes('xl/charts/chart1.xml') && info.parts.includes('xl/charts/chart2.xml'), '차트 파트가 없다');
    assert.ok(info.ct_chart1 && info.ct_chart2 && info.ct_drawing, '차트/드로잉 Content_Type Override 가 없다');
    assert.ok(info.sheet_has_drawing, '요약 시트에 <drawing r:id="rIdDr1"/> 가 없다');
    assert.deepEqual(info.sheet_rels_drawing, ['../drawings/drawing1.xml'], '요약 시트 rels 가 drawing1.xml 을 가리키지 않는다');
    assert.deepEqual(info.drawing_rels_charts, ['../charts/chart1.xml', '../charts/chart2.xml'], 'drawing rels 차트 대상이 다르다');
    assert.equal(info.anchors.length, 2, '차트 앵커가 2개가 아니다');
    assert.deepEqual(info.anchors[0].map(Number), [2, 9, 7, 17], '차트1 앵커(C10:G18 영역)가 다르다');
    assert.deepEqual(info.anchors[1].map(Number), [7, 9, 12, 17], '차트2 앵커(H10:L18 영역)가 다르다');
    /* 차트1 — 실적량 영역 + 목표량 점선 꺾은선, 집계 표의 실제 목표량(H21:H34)·실적량(I21:I34) 참조 */
    assert.equal(info.chart1.area.length, 1, '차트1 영역 시리즈가 1개가 아니다');
    assert.equal(info.chart1.line.length, 1, '차트1 꺾은선 시리즈가 1개가 아니다');
    assert.equal(info.chart1.area[0].val, "'일일 요약'!$I$21:$I$34", '차트1 실적량 참조가 다르다');
    assert.equal(info.chart1.line[0].val, "'일일 요약'!$H$21:$H$34", '차트1 목표량 참조가 다르다');
    assert.equal(info.chart1.area[0].cat, "'일일 요약'!$C$21:$C$34", '차트1 범주 참조가 다르다');
    assert.equal(info.chart1.area[0].nv, 14, '차트1 실적량 캐시 포인트가 14개가 아니다');
    assert.equal(info.chart1.line[0].nv, 14, '차트1 목표량 캐시 포인트가 14개가 아니다');
    assert.equal(info.chart1.cats.length, 14, '차트1 범주 캐시가 14개가 아니다');
    assert.equal(info.chart1.cats[0], '출고');
    assert.equal(info.chart1.cats[13], '생산H');
    /* 차트2 — 도넛: 작업완료·진행/대기·이월 (J39:J41 / H39:H41) */
    assert.equal(info.chart2.donut.length, 1, '도넛 시리즈가 1개가 아니다');
    assert.equal(info.chart2.donut[0].val, "'일일 요약'!$J$39:$J$41", '도넛 값 참조가 다르다');
    assert.equal(info.chart2.donut[0].cat, "'일일 요약'!$H$39:$H$41", '도넛 범주 참조가 다르다');
    assert.deepEqual(info.chart2.cats, ['작업완료', '진행/대기', '이월']);
    /* 캐시 값 = 모델 집계: 작업완료 5(출고2·입고1·피치2·포장3동1? 아니 목록 기준) — 모델에서 계산해 대조 */
    const done = ZONES_14.reduce((n, k) => n + zones[k].tasks.filter(t => t.status === '작업완료').length, 0);
    const carry = ZONES_14.reduce((n, k) => n + zones[k].tasks.filter(t => t.status === '이월').length, 0);
    const all = ZONES_14.reduce((n, k) => n + zones[k].tasks.length, 0);
    assert.deepEqual(info.chart2.vals.map(Number), [done, all - done - carry, carry], '도넛 캐시 값이 모델 집계와 다르다');
    /* 6) openpyxl 로드 — 경고 0건(파이썬 warnings=error), 차트 2객체, 데이터 바 14, 하이퍼링크 30 */
    assert.ok(info.openpyxl && !info.openpyxl.error, 'openpyxl 로드 오류: ' + (info.openpyxl && info.openpyxl.error));
    assert.equal(info.openpyxl.dims, 'A1:L44');
    assert.equal(info.openpyxl.max_row, 44);
    assert.equal(info.openpyxl.max_col, 12);
    assert.deepEqual(info.openpyxl.sheets, SHEET_NAMES, '시트 18개 구성이 바뀌었다(일일 요약 16 + 4조_교대_KPI + TBM)');
    assert.equal(info.openpyxl.charts.length, 2, 'openpyxl 이 차트를 2개로 읽지 않았다');
    assert.equal(info.openpyxl.hyperlinks, 30, 'openpyxl 이 읽은 하이퍼링크가 30개가 아니다');
    assert.equal(info.openpyxl.cf.length, 14, 'openpyxl 이 읽은 dataBar 가 14개가 아니다');
    assert.match(String(info.cell39[0]), /이월/, '특이사항 요약: 이월 구역 문구가 없다');
    assert.match(String(info.cell39[0]), /포장\(3동\)/, '특이사항 요약: 이월 구역 이름이 모델과 다르다');
    assert.match(String(info.cell39[1]), /특이사항 3건/, '특이사항 요약 건수가 모델과 다르다: ' + info.cell39[1]);
    assert.match(String(info.cell39[1]), /미확인 1건/, '미확인 특이사항 건수가 다르다');
    assert.match(String(info.cell39[1]), /현장 사진 3장/, '현장 사진 건수가 모델과 다르다');
    assert.match(String(info.cell39[1]), /피치 2장/, '구역별 사진 건수가 모델과 다르다');
    assert.deepEqual(errors, [], 'JS 오류: ' + errors.join(' | '));
  } finally {
    quietWindow.stop(w); quietWindow.closeAll();
  }
});
