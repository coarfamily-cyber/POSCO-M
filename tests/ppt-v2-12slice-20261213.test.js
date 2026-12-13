// 실행: node --test tests/ppt-v2-12slice-20261213.test.js
// 2026-12-13 수뽕 님 지시 — 주간·월간 PPT V2(임원보고용 12장 · 현장 사진 자동 삽입)
//   · downloadPptReport 가 12장(<p:sld> 12)과 표지/클로징 다크 배경, 05 FIELD EVIDENCE 사진 보드를 만든다
//   · 기간 내 사진(IndexedDB)을 4:3 JPEG 로 정규화해 ppt/media/photo*.jpg + slide10.xml.rels + <p:pic> 로 넣는다
//   · 사진이 없으면 빈 상태 카드로 안전하게 떨어진다
//   · #pfPptBtn 확인 문구가 'PPT V2 · 12장'이며 await 로 호출한다
// jsdom + fake-indexeddb + 이미지/캔버스 스텁(운영 DB·네트워크 무접촉).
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
const today = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Seoul', year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date());
const y = new Date(today + 'T00:00:00Z'); y.setUTCDate(y.getUTCDate() - 1);
const YDAY = y.toISOString().slice(0, 10);
const AT = YDAY.slice(5, 7) + '. ' + YDAY.slice(8, 10) + '. 09:00';

/* 아주 작은 JPEG 픽스처(1x1) — 정규화 스텁이 이 값을 그대로 돌려준다 */
const JPEG_B64 = '/9j/4AAQSkZJRgABAQEAYABgAAD/2wBDAAgGBgcGBQgHBwcJCQgKDBQNDAsLDBkSEw8UHRofHh0aHBwgJC4nICIsIxwcKDcpLDAxNDQ0Hyc5PTgyPDcxNDL/wAALCAABAAEBAREA/8QAFAABAAAAAAAAAAAAAAAAAAAACf/EABQQAQAAAAAAAAAAAAAAAAAAAAD/2gAIAQEAAD8AKp//2Q==';

function makeDom(seedPhotos) {
  const vc = new VirtualConsole();
  vc.on('jsdomError', e => { if (!/Could not load img|Not implemented/.test(e.message)) console.log('[jsdom]', e.message); });
  const fake = makeFakeFirebase();
  const cmds = [
    { id: 'qa1', target: 'outbound:RAS-2', kind: 'instruction', text: 'RAS-2 이동 12 TON', done: 8, by: '김지수', at: AT, day: YDAY },
    { id: 'qa2', target: 'inbound:HH', kind: 'instruction', text: 'HH 입고 24 TON', completed: true, completedAt: '10:05', by: '박은준', at: AT, day: YDAY },
    { id: 'qa3', target: 'packaging', kind: 'instruction', text: '포장 2동 5 TON', completed: true, completedAt: '14:10', by: '이동우', at: AT, day: YDAY }
  ];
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
      w.URL.createObjectURL = () => 'blob:fake';
      w.URL.revokeObjectURL = () => { };
      w.fetch = () => Promise.resolve({ ok: true, status: 200, json: () => Promise.resolve({}), text: () => Promise.resolve('') });
      w.XMLHttpRequest = class { open() { } send() { } setRequestHeader() { } addEventListener() { } };
      /* 이미지·캔버스: jsdom 에는 디코더가 없어 정규화 경로만 스텁한다(계산·합성 코드는 실제로 돈다) */
      w.__tdc = 0;
      w.Image = class {
        constructor() { this.onload = null; this.onerror = null; this._src = ''; this.width = 1920; this.height = 1080; }
        set src(v) { this._src = v; setTimeout(() => { if (this.onload) this.onload(); }, 0); }
        get src() { return this._src; }
      };
      w.HTMLCanvasElement.prototype.getContext = function () { return { fillRect() { }, drawImage() { }, fillStyle: '' }; };
      w.HTMLCanvasElement.prototype.toDataURL = function () { w.__tdc++; return 'data:image/jpeg;base64,' + JPEG_B64; };
      w.localStorage.setItem('jisu-commands-v1', JSON.stringify(cmds));
      w.localStorage.setItem('jisu-memos-v1', JSON.stringify([{ id: 'm1', target: 'outbound', text: 'QA 특이사항', at: AT, day: YDAY, ack: false }]));
      w.localStorage.setItem('jisu-admin-session-v1', JSON.stringify({ role: 'admin', id: 'JISU', at: Date.now() }));
      /* 2026-12-14 — 08:00~18:00 실행 시 4초 뒤 '일일보고서' 자동 확인창이 이 테스트의 PPT 확인창을
         덮어써 PPT 가 만들어지지 않았다. 이 파일은 PPT 만 보므로 자동 질문을 꺼 둔다(앱과 같은 교대 표식). */
      try {
        const p2 = Object.fromEntries(new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Seoul', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', hour12: false }).formatToParts(new Date()).map(x => [x.type, x.value]));
        const hh2 = Number(p2.hour === '24' ? 0 : p2.hour);
        if (hh2 >= 8) w.sessionStorage.setItem('jisu-auto-excel-asked', p2.year + '-' + p2.month + '-' + p2.day + (hh2 >= 18 ? '-pm' : '-am'));
      } catch (_) { }
    }
  });
  return dom;
}

const sleep = ms => new Promise(r => setTimeout(r, ms));

function idbPut(dbName, storeName, rows) {
  return new Promise((res, rej) => {
    const r = fidb.indexedDB.open(dbName, 1);
    r.onupgradeneeded = () => { if (!r.result.objectStoreNames.contains(storeName)) r.result.createObjectStore(storeName, { keyPath: 'id' }); };
    r.onsuccess = () => {
      const db = r.result;
      const tx = db.transaction(storeName, 'readwrite');
      rows.forEach(x => tx.objectStore(storeName).put(x));
      tx.oncomplete = () => { db.close(); res(); };
      tx.onerror = () => { db.close(); rej(tx.error); };
    };
    r.onerror = () => rej(r.error);
  });
}

async function buildPpt(w, days) {
  const perfBtn = w.document.getElementById('perfBtn');
  assert.ok(perfBtn, '#perfBtn 이 없다');
  perfBtn.click();
  await sleep(300);
  const pptBtn = w.document.getElementById('pfPptBtn');
  assert.ok(pptBtn, '#pfPptBtn 이 없다');
  pptBtn.click();
  await sleep(300);
  const ok = w.document.getElementById('dlConfirmOk');
  assert.ok(ok, '다운로드 확인 창이 뜨지 않았다');
  ok.click();
  for (let i = 0; i < 80; i++) { if (w.__jisuPerfPpt) break; await sleep(150); }
  return w.__jisuPerfPpt;
}

async function blobToBuffer(w, blob) {
  const ab = await new Promise((res, rej) => {
    const fr = new w.FileReader();
    fr.onload = () => res(fr.result); fr.onerror = () => rej(fr.error);
    fr.readAsArrayBuffer(blob);
  });
  return Buffer.from(ab);
}

function unzipToJson(buf) {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'jisu-pptx-'));
  const f = path.join(tmp, 'deck.pptx');
  fs.writeFileSync(f, buf);
  const { execFileSync } = require('child_process');
  const out = execFileSync('python3', ['-c', `
import zipfile, re, sys, json
z = zipfile.ZipFile(sys.argv[1]); names = z.namelist()
d = {'parts': names, 'slides': [], 'media': [n for n in names if n.startswith('ppt/media/')], 'pics10': [], 'rels10': [], 'text10': []}
for n in names:
    if re.match(r'ppt/slides/slide\\d+\\.xml$', n): d['slides'].append(n)
s10 = z.read('ppt/slides/slide10.xml').decode('utf-8')
for m in re.finditer(r'<p:pic>[\\s\\S]*?</p:pic>', s10):
    b = m.group(0)
    off = re.search(r'<a:off x="(\\d+)" y="(\\d+)"/>', b).groups()
    ext = re.search(r'<a:ext cx="(\\d+)" cy="(\\d+)"/>', b).groups()
    d['pics10'].append({'embed': re.search(r'r:embed="([^"]+)"', b).group(1), 'x': int(off[0]), 'y': int(off[1]), 'cx': int(ext[0]), 'cy': int(ext[1])})
r10 = z.read('ppt/slides/_rels/slide10.xml.rels').decode('utf-8')
d['rels10'] = re.findall(r'Id="([^"]+)"[^>]*Target="([^"]+)"', r10)
d['text10'] = re.findall(r'<a:t>([^<]*)</a:t>', s10)
d['slidesz'] = re.search(r'<p:sldSz cx="(\\d+)" cy="(\\d+)"', z.read('ppt/presentation.xml').decode('utf-8')).groups()
print(json.dumps(d))
`, f], { maxBuffer: 64 * 1024 * 1024 }).toString();
  fs.rmSync(tmp, { recursive: true, force: true });
  return JSON.parse(out);
}

/* ── ① 소스 사양 ───────────────────────────────────────────── */
test('① 소스 — 12장 구성·<p:pic>·640×480 JPEG 정규화·확인 문구·await 호출', () => {
  assert.ok(BUILD, 'jisu-build 를 찾지 못했다');
  assert.match(html, /async function downloadPptReport\(d, prev\)\{/, 'downloadPptReport 가 async 가 아니다');
  assert.match(html, /const picXml=\(id,rId,x,y,w,h\)=>'<p:pic>/, 'picXml(<p:pic>) 헬퍼가 없다');
  assert.match(html, /const cw=640, ch=480;/, '640×480 정규화가 없다');
  assert.match(html, /cv\.toDataURL\('image\/jpeg',0\.82\)/, 'JPEG 0.82 인코딩이 없다');
  assert.match(html, /readIdb\('jisu-photos','outbound','outbound'\)/, '출고 사진 저장소를 읽지 않는다');
  assert.match(html, /readIdb\('jisu-inbound-photos','inbound','inbound'\)/, '입고 사진 저장소를 읽지 않는다');
  assert.match(html, /readIdb\('jisu-pitch-photos','pitch','pitch'\)/, '피치 사진 저장소를 읽지 않는다');
  assert.match(html, /readIdb\('jisu-zone-photos-v1','photos','packaging'\)/, '구역 사진 저장소를 읽지 않는다');
  assert.match(html, /const \[s1,'141210'\]|\[s1,'141210'\]/, '다크 표지 배경(#141210)이 없다');
  assert.match(html, /05 FIELD EVIDENCE/, '05 FIELD EVIDENCE 섹션이 없다');
  assert.match(html, /await downloadPptReport\(lastCur,lastPrev\);/, '#pfPptBtn 이 await 로 부르지 않는다');
  assert.match(html, /PPT V2 · 12장|12장\(다크 표지/, '확인 문구가 12장 V2 로 바뀌지 않았다');
  assert.match(html, /window\.__jisuPerfPpt=\{slides:slides\.length,photos:photos\.length/, '검증용 창구(__jisuPerfPpt)가 없다');
});

/* ── ② 사진 4구역을 넣고 실제 생성 ─────────────────────────── */
test('② 사진 4구역 → 12장 + 10장 <p:pic> 3장 + 미디어·rels + 프레임 겹침 없음', async () => {
  const dom = makeDom(true);
  const w = dom.window;
  try {
    await sleep(3000);         /* 앱 초기화(자체 사진 저장소 열기) 뒤에 시드한다 */
    const D = today;
    await idbPut('jisu-photos', 'outbound', [{ id: 'p1', zone: 'outbound', day: D, at: AT, name: '출고.jpg', ts: Date.now(), dataUrl: 'data:image/jpeg;base64,' + JPEG_B64 }]);
    await idbPut('jisu-inbound-photos', 'inbound', [{ id: 'p2', zone: 'inbound', day: D, at: AT, name: '입고.jpg', ts: Date.now(), dataUrl: 'data:image/jpeg;base64,' + JPEG_B64 }]);
    await idbPut('jisu-zone-photos-v1', 'photos', [
      { id: 'p3', zone: 'packaging', day: D, at: AT, name: '포장.jpg', ts: Date.now(), dataUrl: 'data:image/jpeg;base64,' + JPEG_B64 },
      { id: 'p4', zone: 'production-a', day: D, at: AT, name: '생산A.jpg', ts: Date.now(), dataUrl: 'data:image/jpeg;base64,' + JPEG_B64 }
    ]);
    await sleep(1200);
    const info = await buildPpt(w);
    assert.ok(info, 'PPT 가 만들어지지 않았다');
    assert.equal(info.slides, 12, '슬라이드가 12장이 아니다: ' + info.slides);
    assert.equal(info.photos, 3, '현장 사진 3장이 수집되지 않았다: ' + info.photos);
    assert.ok(info.bytes > 100000, 'PPT 바이트가 너무 작다: ' + info.bytes);

    const deck = unzipToJson(await blobToBuffer(w, w.__jisuPerfPptBlob));
    assert.equal(deck.slides.length, 12, 'zip 안 슬라이드 파트가 12개가 아니다');
    assert.deepEqual(deck.slidesz, ['12192000', '6858000'], '슬라이드 크기가 16:9 가 아니다');
    /* 10장: 그림 3장 + 각각의 관계·미디어 실체 */
    assert.equal(deck.pics10.length, 3, '10장 <p:pic> 가 3개가 아니다: ' + deck.pics10.length);
    assert.equal(deck.media.length, 3, 'ppt/media 사진이 3개가 아니다: ' + deck.media.join(','));
    deck.pics10.forEach(p => {
      const rel = deck.rels10.find(r => r[0] === p.embed);
      assert.ok(rel, p.embed + ' 관계가 slide10.xml.rels 에 없다');
      assert.match(rel[1], /^\.\.\/media\/photo\d\.jpg$/, '관계 대상이 media/photo*.jpg 가 아니다: ' + rel[1]);
      /* 4:3 비율 */
      assert.ok(Math.abs(p.cx / p.cy - 4 / 3) < 0.02, '사진이 4:3 이 아니다: ' + p.cx + 'x' + p.cy);
      /* 슬라이드 밖으로 나가지 않는다 */
      assert.ok(p.x >= 0 && p.y >= 0, '사진이 음수 좌표에 있다');
      assert.ok(p.x + p.cx <= 12192000, '사진이 슬라이드 오른쪽을 넘는다');
      assert.ok(p.y + p.cy <= 6858000, '사진이 슬라이드 아래를 넘는다');
    });
    /* 세 장이 서로 겹치지 않는다(가로로 나란히) */
    const xs = deck.pics10.map(p => [p.x, p.x + p.cx]).sort((a, b) => a[0] - b[0]);
    for (let i = 1; i < xs.length; i++) assert.ok(xs[i][0] >= xs[i - 1][1], '사진 프레임이 겹친다: ' + JSON.stringify(xs));
    assert.equal(w.__tdc, 3, 'JPEG 정규화가 사진 수만큼 돌지 않았다: ' + w.__tdc);
    /* 10장 캡션에 구역 이름이 남는다 */
    assert.ok(deck.text10.join(' ').includes('05 FIELD EVIDENCE'), '10장 섹션 제목이 없다');
  } finally {
    quietWindow.stop(w); quietWindow.closeAll();
  }
});

/* ── ③ 사진이 없을 때 ─────────────────────────────────────── */
test('③ 기간 내 사진이 없으면 빈 상태 카드로 안전하게 떨어진다', async () => {
  const dom = makeDom(false);
  const w = dom.window;
  try {
    await sleep(3000);
    const info = await buildPpt(w);
    assert.ok(info, 'PPT 가 만들어지지 않았다');
    assert.equal(info.slides, 12, '사진이 없어도 12장이어야 한다');
    assert.equal(info.photos, 0, '사진이 없는데 수집됐다: ' + info.photos);
    const deck = unzipToJson(await blobToBuffer(w, w.__jisuPerfPptBlob));
    assert.equal(deck.pics10.length, 0, '빈 상태인데 그림이 들어갔다');
    assert.equal(deck.media.length, 0, '빈 상태인데 미디어가 들어갔다');
    assert.ok(deck.text10.join(' ').includes('등록된 현장 사진이 없습니다'), '빈 상태 문구가 없다');
  } finally {
    quietWindow.stop(w); quietWindow.closeAll();
  }
});
