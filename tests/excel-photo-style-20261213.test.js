// 실행: node --test tests/excel-photo-style-20261213.test.js
// 2026-12-13 수뽕 님 지시 — 엑셀 양식 리뉴얼(이미지 컬러 스타일) + 현장 사진 비율 정렬 패치 검증
//   ① xl/styles.xml 파스텔 띠·연노랑 줄무늬(#FFFDE0)·이월/미확인 노랑(#FFFF00) 스타일 복제 헬퍼(cloneStyleWithFill · zoneBandHex)
//   ② 시트 1 '일일 요약' 구역별 파스텔 띠 + 짝수 행 연노랑 + 이월 칸 노랑
//   ③ 14개 구역 전용시트 줄무늬·노랑 강조 + 사진 행 높이 118 → 138pt
//   ④ attachPhotos 240×168px 비율 유지 자동 축소
// 실제로 사진을 넣은 모델로 .xlsx 를 만들어 xl/drawings/*.xml 앵커(D열 = col 3, row = p.row-1)와
// xl/media/* 실체, 구역 시트의 사진 행 높이 138 을 직접 대조한다(운영 DB·네트워크 무접촉).
const fs = require('fs');
const os = require('os');
const path = require('path');
const assert = require('assert/strict');
const { test } = require('node:test');
const { JSDOM, VirtualConsole } = require('jsdom');
const fidb = require('fake-indexeddb');
const quietWindow = require('./integration/quiet-window');
const { makeFakeFirebase } = require('./integration/fakefb');

const FILE = process.argv[2] && !process.argv[2].endsWith('.test.js') ? process.argv[2] : path.join(__dirname, '..', 'JISU', 'index.html');
const html = fs.readFileSync(FILE, 'utf8');
const BUILD = (html.match(/<meta name="jisu-build" content="(\d{12})">/) || [])[1];

const ZONES_14 = ['outbound', 'inbound', 'pitch', 'packaging', 'packaging-d', 'environment',
  'production-a', 'production-b', 'production-c', 'production-d', 'production-e', 'production-f', 'production-g', 'production-h'];
const SHEET_NAMES = ['일일 요약', '출고', '입고', '피치', '포장(2동)', '포장(3동)', '환경', '생산A', '생산B', '생산C', '생산D', '생산E', '생산F', '생산G', '생산H', '공지·예정', '4조_교대_KPI', 'TBM'];   /* 2026-12-22 교대 KPI · 2026-12-23 TBM 시트 신설 */

/* 실제 바이트가 있는 픽스처 — atob 가 그대로 풀 수 있는 base64.
   예전 픽스처는 base64 패딩('==') 뒤에 글자를 이어 붙여 '패딩 뒤 글자'가 되어 브라우저 atob 에서
   'The string to be decoded contains invalid characters' 로 죽었다(2026-12-14 수정). */
function b64Of(bytes) { return Buffer.from(bytes).toString('base64'); }
function jpegBytes(fill) {
  return Buffer.concat([Buffer.from('ffd8ffe000104a464946', 'hex'), Buffer.alloc(60, fill), Buffer.from('ffd9', 'hex')]);
}
const LAND_URL = 'data:image/jpeg;base64,' + b64Of(jpegBytes(0x41));
const PORT_URL = 'data:image/jpeg;base64,' + b64Of(jpegBytes(0x42));
/* 한 장은 base64 가 잘려 atob/b64ToBytes 가 던지는 사진 — 손상 사진 skip 검사(⑥)용 */
const BROKEN_URL = 'data:image/jpeg;base64,' + b64Of(jpegBytes(0x43)).slice(0, 11) + '%%%not-base64%%%';

/* ── ① 소스 사양 ─────────────────────────────────────────────── */
test('① 스타일 복제 헬퍼·구역 파스텔 색·줄무늬·노랑 강조가 코드에 있다', () => {
  assert.ok(BUILD, 'jisu-build 를 찾지 못했다');
  assert.match(html, /function cloneStyleWithFill\(baseIdx, argb\)/, 'cloneStyleWithFill 헬퍼가 없다');
  assert.match(html, /function zoneBandHex\(key\)/, 'zoneBandHex 헬퍼가 없다');
  const bands = html.match(/var ZONE_BAND_HEX = \{([\s\S]*?)\};/);
  assert.ok(bands, 'ZONE_BAND_HEX 표가 없다');
  [['outbound', 'FFF8DFDF'], ['inbound', 'FFDBEAFE'], ['pitch', 'FFDDD6C7'], ['packaging', 'FFE2E8F0'], ['packaging-d', 'FFC9C2DC'], ['environment', 'FFC5E0B4']]
    .forEach(([k, hex]) => {
      const bare = bands[1].includes(k + ": '" + hex + "'");
      const quoted = bands[1].includes("'" + k + "': '" + hex + "'");
      assert.ok(bare || quoted, k + ' 파스텔 색이 ' + hex + ' 가 아니다');
    });
  assert.match(html, /production-\[a-h\][^\n]*FFFCE7F3/, '생산A~H 로즈 색이 없다');
  assert.match(html, /var styleCloneCache = Object\.create\(null\)/, '스타일 복제 캐시가 없다');
  /* 기존 서식(테두리·글꼴·정렬)은 그대로 두고 fillId 만 바꾼다 */
  assert.match(html, /srcXf\.replace\(\/\\bfillId="\\d\+"\/, 'fillId="' \+ fillIdx \+ '"'\)/, 'fillId 만 복제하지 않는다');
});

test('② 시트 1(일일 요약) — 대시보드형: 구역 파스텔 띠 · 짝수 행 줄무늬 · 이월 칸 강조 + 데이터 바', () => {
  const block = html.slice(html.indexOf("var name = '일일 요약'"), html.indexOf('saveSheet(name, out);'));
  assert.ok(block.length > 100, '시트 1 블록을 찾지 못했다');
  /* 2026-12-19 승인 대시보드형 시안 — 구역별 집계 표의 구역명 셀(zoneBandHex)에 구역 파스텔 띠, 짝수 행 연한 줄무늬,
     이월이 있는 구역의 이월 칸은 주황 강조, 달성률 열에는 조건부 서식 데이터 바(cfRule type="dataBar") */
  assert.match(block, /var stName = X\(\{ font: FT\.zoneName, fill: dFill\(zoneBandHex\(s\.key\)\)/, '구역 파스텔 띠가 없다');
  assert.match(block, /var fRow = \(i % 2 === 1\) \? fRowAlt : fWhite;/, '짝수 행 줄무늬가 없다');
  assert.match(block, /s\.carry > 0 \? FT\.carryHot : FT\.cell/, '이월 건수 강조가 없다');
  assert.match(block, /s\.carry > 0 \? fOrangeSoft : fRow/, '이월 칸 배경 강조가 없다');
  assert.match(block, /type="dataBar"/, '조건부 서식 데이터 바가 없다');
  ['C', 'D', 'E', 'F', 'G', 'H', 'I', 'J', 'L'].forEach(col => assert.ok(block.includes("'" + col + "'"), col + ' 열이 집계 표에 없다'));
});

test('③ 구역 시트 — 행 줄무늬·이월/긴급 노랑·특이사항 미확인 노랑·사진 행 높이 138', () => {
  assert.match(html, /var rFill = \(i % 2 === 1\) \? 'FFFFFDE0' : '';/, '작업 행 줄무늬가 없다');
  assert.match(html, /var isWarn = !!\(x && \(x\.status === '이월' \|\| x\.urgent\)\);/, '이월·긴급 판정이 없다');
  assert.match(html, /if \(forceWarn && isWarn\) return cloneStyleWithFill\(base\[col\], 'FFFFFF00'\);/, '노랑 강조 복제가 없다');
  assert.match(html, /cellNum\('E' \+ r, cs\('E', true\)/, '완료량 칸에 경고 서식이 붙지 않는다');
  assert.match(html, /cellText\('G' \+ r, cs\('G', true\)/, '상태 칸에 경고 서식이 붙지 않는다');
  assert.match(html, /var stE = m\.ack \? subBody\.E : cloneStyleWithFill\(subBody\.E, 'FFFFFF00'\);/, '미확인 특이사항 노랑 강조가 없다');
  assert.match(html, /cellText\('E' \+ rr, stE,/, '특이사항 확인 칸에 stE 가 안 쓰인다');
  assert.match(html, /photos\.length \? \{ rowH: 138 \} : null/, '사진 행 높이가 138pt 가 아니다');
  assert.doesNotMatch(html, /rowH: 118 \}/, '옛 118pt 가 남아 있다');
});

test('④ attachPhotos — 240×168 박스 비율 유지 축소(확대 없음) + D열·8px 오프셋', () => {
  const i = html.indexOf('function attachPhotos(');
  const block = html.slice(i, i + 3000);
  assert.match(block, /var rawW = Math\.max\(40, Number\(p\.w\) \|\| 300\), rawH = Math\.max\(40, Number\(p\.h\) \|\| 210\);/, '원본 크기 읽기가 없다');
  assert.match(block, /var scale = Math\.min\(240 \/ rawW, 168 \/ rawH, 1\);/, '240×168 비율 계산이 없다');
  assert.match(block, /var w = Math\.round\(rawW \* scale\), h = Math\.round\(rawH \* scale\);/, '축소 크기 계산이 없다');
  assert.match(block, /<xdr:col>3<\/xdr:col>/, '사진 열이 D열(col 3)이 아니다');
  assert.match(block, /<xdr:row>' \+ \(p\.row - 1\) \+ '<\/xdr:row>/, '행이 p.row-1 이 아니다');
  assert.match(block, /\(8 \* E\) \+ '<\/xdr:colOff><xdr:row>'/, '열 오프셋 8px 규칙이 없다');
});

/* ── ⑤ 실제 생성: 사진을 넣은 모델로 xlsx 를 만들어 앵커·미디어·행높이를 대조 ────────── */
const vc = new VirtualConsole();
vc.on('jsdomError', e => { if (!/Could not load img|Not implemented/.test(e.message)) console.log('[jsdom]', e.message); });

test('⑤ 사진 7구역을 넣고 만든 xlsx — 16시트 + D열 앵커(row=p.row-1) + 240×168 이내 + 행 높이 138 + 미디어 실체', async () => {
  const fake = makeFakeFirebase();
  const dom = new JSDOM(html, {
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
  assert.ok(core && typeof core.build === 'function', 'jisuDailyReport.build 를 찾지 못했다');

  const day = '2026-12-13';
  const task = (target, text, status, urgent) => ({
    target, text, goalN: 10, goalU: 'TON', done: 5, status, by: '김지수',
    at: '12. 13. 09:00', doneAt: status === '작업완료' ? '11:00' : '', urgent: !!urgent
  });
  const zones = {};
  ZONES_14.forEach(k => { zones[k] = { tasks: [], memos: [], photos: [] }; });
  zones.outbound.tasks.push(task('outbound:RAS-2', 'RAS-2 12 TON', '작업완료'), task('outbound', 'L1 6 TON', '이월'), task('outbound:L1', '긴급', '작업중', true));
  zones.inbound.tasks.push(task('inbound:HH', 'HH 입고', '작업완료'));
  zones.packaging.tasks.push(task('packaging', '포장 2동', '작업완료'), task('packaging', '포장 2동 b', '대기'));
  zones.pitch.tasks.push(task('pitch', '피치', '작업완료'));
  zones.environment.tasks.push(task('environment', '환경', '작업완료'));
  zones['production-a'].tasks.push(task('production-a', '생산A', '작업중'));
  zones.inbound.memos.push({ at: '10:00', text: '미확인 특이사항', by: '김지수', ack: false });
  zones.outbound.memos.push({ at: '11:00', text: '확인된 특이사항', by: '박은준', ack: true, ackAt: '11:30' });

  const photo = (name, at, url, ww, hh) => ({ at, name, dataUrl: url, w: ww, h: hh });
  zones.outbound.photos.push(photo('출고_가로.jpg', '09:10', LAND_URL, 1920, 1080), photo('출고_세로.jpg', '10:10', PORT_URL, 1080, 1920));
  zones.inbound.photos.push(photo('입고.jpg', '10:20', LAND_URL, 1600, 1200));
  zones.packaging.photos.push(photo('포장2동.jpg', '11:20', LAND_URL, 1920, 1080));
  zones['packaging-d'].photos.push(photo('포장3동_세로.jpg', '12:20', PORT_URL, 1080, 1920));
  zones.environment.photos.push(photo('환경.jpg', '13:20', LAND_URL, 1500, 1000));
  zones['production-a'].photos.push(photo('생산A.jpg', '14:20', PORT_URL, 1000, 1500));
  zones.pitch.photos.push(photo('피치.jpg', '15:20', LAND_URL, 1200, 1600));

  const model = {
    day, author: '김지수', zones,
    inbound: { rows: [{ day, lot: 'HH2610146', bag: '7', kg: 924.8, worker: '박은준', car: '', hist: '' }] },
    pitch: { rows: [{ day, item: '분쇄', unit: '1호기', qty: 20, status: '작업완료', start: '15:00', end: '17:00', by: '박은준' }] },
    env: { rows: [{ unitLabel: '7,8호기', equip: '분체', round: 1, status: '작업완료', start: '08:10', end: '08:40' }] },
    notices: [{ target: '전체', text: 'QA 공지', urgent: false, by: '김지수', at: '08:00', status: '게시중' }],
    plans: [], memos: [], photos: [], counts: {}
  };
  const out = core.build(model);
  assert.ok(out && out.bytes && out.bytes.length > 50000, 'xlsx 바이트가 만들어지지 않았다');

  /* ZIP 을 풀어 XML 을 직접 대조한다 (xlsx = ZIP) */
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'jisu-xlsx-'));
  const file = path.join(tmpDir, 'qa.xlsx');
  fs.writeFileSync(file, Buffer.from(out.bytes));
  const { execFileSync } = require('child_process');
  const list = execFileSync('python3', ['-c', `
import zipfile, re, sys, json
z = zipfile.ZipFile(sys.argv[1])
names = z.namelist()
wb = z.read('xl/workbook.xml').decode('utf-8')
sheets = re.findall(r'<sheet name="([^"]+)"', wb)
out = {'sheets': sheets, 'parts': names, 'draw': {}, 'rows': {}, 'styles': z.read('xl/styles.xml').decode('utf-8')}
for n in names:
    if n.startswith('xl/drawings/') and n.endswith('.xml') and '_rels' not in n:
        x = z.read(n).decode('utf-8')
        anchors = []
        for a in re.findall(r'<xdr:oneCellAnchor>[\\s\\S]*?</xdr:oneCellAnchor>', x):
            col = int(re.search(r'<xdr:col>(\\d+)</xdr:col>', a).group(1))
            row = int(re.search(r'<xdr:row>(\\d+)</xdr:row>', a).group(1))
            cx, cy = re.search(r'<xdr:ext cx="(\\d+)" cy="(\\d+)"/>', a).groups()
            anchors.append({'col': col, 'row': row, 'w': round(int(cx)/9525, 1), 'h': round(int(cy)/9525, 1)})
        out['draw'][n] = anchors
for n in names:
    if re.match(r'xl/worksheets/sheet\\d+\\.xml$', n):
        s = z.read(n).decode('utf-8')
        out['rows'][n] = re.findall(r'<row r="(\\d+)" ht="([\\d.]+)"', s)
print(json.dumps(out))
`, file], { maxBuffer: 64 * 1024 * 1024 }).toString();
  fs.rmSync(tmpDir, { recursive: true, force: true });
  const info = JSON.parse(list);

  /* 16개 시트 이름·순서 유지 */
  assert.deepEqual(info.sheets, SHEET_NAMES, '시트 18개 구성이 바뀌었다(일일 요약 16 + 4조_교대_KPI + TBM)');

  /* 사진이 들어간 7개 구역: drawing XML + 미디어 + D열 앵커 (일일 요약 차트용 drawing1.xml 은 사진이 아니다) */
  const withPhotos = ['outbound', 'inbound', 'packaging', 'packagingd', 'environment', 'productiona', 'pitch'];
  const drawKeys = Object.keys(info.draw).filter(k => k.includes('jisuphotos'));
  assert.equal(drawKeys.length, 7, '사진 drawing 파트가 7개가 아니다: ' + drawKeys.join(','));
  assert.ok(info.parts.includes('xl/drawings/drawing1.xml') && info.parts.includes('xl/charts/chart1.xml') && info.parts.includes('xl/charts/chart2.xml'), '일일 요약 대시보드 차트 파트가 없다');
  withPhotos.forEach(tag => {
    const key = drawKeys.find(k => k.includes('jisuphotos' + tag));
    assert.ok(key, tag + ' drawing 이 없다');
    const anchors = info.draw[key];
    assert.ok(anchors.length >= 1, tag + ' 앵커가 없다');
    anchors.forEach(a => {
      assert.equal(a.col, 3, tag + ' 사진이 D열(col 3)이 아니다: ' + a.col);
      assert.ok(a.w <= 240.5, tag + ' 사진 폭이 240px 를 넘는다: ' + a.w);
      assert.ok(a.h <= 168.5, tag + ' 사진 높이가 168px 를 넘는다: ' + a.h);
      /* 비율 유지: 한 변은 박스에 딱 맞고(≈240 또는 ≈168) 다른 변은 그보다 작거나 같다 */
      const fits = Math.abs(a.w - 240) < 1.5 || Math.abs(a.h - 168) < 1.5;
      assert.ok(fits, tag + ' 사진이 박스에 맞춰 축소되지 않았다: ' + a.w + 'x' + a.h);
    });
    /* xl/media 파일 실체 */
    const media = info.parts.filter(p => p.startsWith('xl/media/jisupic_' + tag));
    assert.ok(media.length >= 1, tag + ' 미디어 파일이 없다');
  });

  /* 출고: 가로 1920×1080 → 240×135, 세로 1080×1920 → 95×168 */
  const ob = info.draw[drawKeys.find(k => k.includes('jisuphotosoutbound'))];
  assert.equal(ob.length, 2, '출고 사진 2장이 아니다');
  assert.ok(Math.abs(ob[0].w - 240) < 1.5 && Math.abs(ob[0].h - 135) < 1.5, '가로 사진이 240×135 로 축소되지 않았다: ' + ob[0].w + 'x' + ob[0].h);
  assert.ok(Math.abs(ob[1].h - 168) < 1.5, '세로 사진이 높이 168 로 축소되지 않았다: ' + ob[1].w + 'x' + ob[1].h);

  /* 앵커 row = p.row-1 : 출고 시트의 사진 행(1-based)에서 1을 뺀 값과 같아야 한다 */
  const rowsOutbound = info.rows['xl/worksheets/sheet2.xml'] || [];
  const h138 = rowsOutbound.filter(([, h]) => Number(h) === 138).map(([r]) => Number(r));
  assert.ok(h138.length >= 2, '출고 시트에 행 높이 138 사진 행이 2개가 아니다: ' + JSON.stringify(h138));
  h138.forEach((r, i) => assert.equal(ob[i].row, r - 1, '앵커 row(' + ob[i].row + ')가 사진 행(' + r + ')-1 과 다르다'));

  /* 스타일: 파스텔 띠·연노랑·노랑 fill 이 styles.xml 에 실제로 추가됐다 */
  ['FFF8DFDF', 'FFDBEAFE', 'FFFFFDE0', 'FFFFFF00', 'FFFCE7F3'].forEach(hex => {
    assert.ok(info.styles.includes(hex), hex + ' fill 이 styles.xml 에 없다');
  });
  const xfCount = Number((info.styles.match(/<cellXfs count="(\d+)"/) || [])[1] || 0);
  assert.ok(xfCount > 20, '복제된 cellXfs 가 반영되지 않았다: ' + xfCount);

  } finally {
    quietWindow.stop(w); quietWindow.closeAll();
  }
});

/* ── ⑥ 손상 사진 skip — 한 장이 깨져도 보고서 전체가 멈추지 않는다 (2026-12-14) ────────── */
test('⑥ 사진 한 장이 손상돼도 xlsx 가 만들어지고, 그 장만 빠지며 제외 건수를 돌려준다', async () => {
  const fake = makeFakeFirebase();
  const dom = new JSDOM(html, {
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
    assert.ok(core && typeof core.build === 'function', 'jisuDailyReport.build 를 찾지 못했다');
    const day = '2026-12-13';
    const zones = {};
    ZONES_14.forEach(k => { zones[k] = { tasks: [], memos: [], photos: [] }; });
    const photo = (name, at, url, ww, hh) => ({ at, name, dataUrl: url, w: ww, h: hh });
    /* 정상 1장 + 손상 1장 + 정상 1장 — 손상된 가운데 사진만 빠져야 한다 */
    zones.outbound.photos.push(
      photo('정상1.jpg', '09:10', LAND_URL, 1920, 1080),
      photo('손상.jpg', '10:10', BROKEN_URL, 1600, 1200),
      photo('정상2.jpg', '11:10', PORT_URL, 1080, 1920)
    );
    const model = {
      day, author: '김지수', zones,
      inbound: { rows: [] }, pitch: { rows: [] }, env: { rows: [] },
      notices: [], plans: [], memos: [], photos: [], counts: {}
    };
    let out = null;
    assert.doesNotThrow(() => { out = core.build(model); }, '손상 사진 1장에 보고서 전체가 실패했다');
    assert.ok(out && out.bytes && out.bytes.length > 20000, 'xlsx 바이트가 만들어지지 않았다');
    assert.equal(out.photoSkipped, 1, '제외 건수: ' + out.photoSkipped);

    const I = core._internals;
    const files = I.zipRead(out.bytes);
    const media = [...files.keys()].filter(k => /^xl\/media\/jisupic_outbound_/.test(k));
    assert.equal(media.length, 2, '정상 사진 2장만 들어가야 한다: ' + media.join(','));
    const draw = I.utf8Decode(files.get('xl/drawings/jisuphotosoutbound.xml'));
    assert.equal((draw.match(/<xdr:oneCellAnchor>/g) || []).length, 2, '앵커가 2개가 아니다');
    /* 시트는 그대로 만들어지고 그림 참조가 남는다 */
    const s2 = I.utf8Decode(files.get('xl/worksheets/sheet2.xml'));
    assert.ok(/<drawing r:id="rIdJisuDr"\/>/.test(s2), 'drawing 참조가 없다');
    assert.ok(/정상1\.jpg/.test(s2) && /정상2\.jpg/.test(s2), '정상 사진 이름이 시트에 없다');
  } finally {
    quietWindow.stop(w); quietWindow.closeAll();
  }
});
