// 실행: node --test tests/chief-photo-guide-20261219.test.js
// 2026-12-19 수뽕 님 승인(`#53971`) — "대시보드 비서실장과 07·17시 통화 알림에서 구역별 사진 업로드 여부를 읽어 안내"
//  ① 소스 사양 — jisuPhotoMeta(이미지 base64 없이 메타만) · 저장/삭제/라이트박스 후크 · 스냅샷 photos · 프롬프트 규칙
//  ② jisuPhotoMeta.summary — 미확인(라이트박스로 아직 안 본 사진) 집계·구역별 장수·최근 시각
//  ③ buildChiefContextSnapshot().photos / snapshotBrief — 구역별 사진 안내 줄(전체·스마트 모드)
//  ④ localAnswer('사진 확인해봐') · greeting() — "OO 구역에 사진 N장이 올라왔으니 지도 버튼에서 확인해 보세요"
//  ⑤ markSeenById — 사진을 확인하면 미확인이 줄어든다 · add() 가 data(base64)를 저장하지 않는다
// jsdom + 가짜 Firebase + fetch 스텁. 운영 DB·Gemini·Web Push·ntfy 로 나가지 않는다.
const fs = require('fs');
const path = require('path');
const assert = require('assert/strict');
const { test } = require('node:test');
const { JSDOM, VirtualConsole, ResourceLoader } = require('jsdom');
require('./integration/late-noise');
const quietWindow = require('./integration/quiet-window');
const { makeFakeFirebase } = require('./integration/fakefb');
const fidb = require('fake-indexeddb');

const ROOT = path.join(__dirname, '..');
const html = fs.readFileSync(path.join(ROOT, 'JISU', 'index.html'), 'utf8');
const sleep = ms => new Promise(r => setTimeout(r, ms));
const KST = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Seoul', year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date());
const photos = [
  { id: 'zn-a', zone: 'inbound', day: KST, at: '12. 19. 12:34', ts: Date.now() - 600000 },
  { id: 'zn-b', zone: 'inbound', day: KST, at: '12. 19. 12:40', ts: Date.now() - 300000 },
  { id: 'zn-c', zone: 'packaging-d', day: KST, at: '12. 19. 12:50', ts: Date.now() - 60000 }
];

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
async function load(extra) {
  const errors = [];
  const vc = new VirtualConsole();
  const envOnly = m => /Not implemented: (HTMLCanvasElement\.prototype\.getContext|window\.scrollTo|navigation)/.test(m);
  vc.on('jsdomError', e => { const m = String(e.message || e); if (!envOnly(m)) errors.push('jsdom: ' + m.slice(0, 200)); });
  vc.on('error', (...a) => { const m = a.map(String).join(' '); if (!envOnly(m)) errors.push('error: ' + m.slice(0, 200)); });
  const fake = makeFakeFirebase();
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
      w.fetch = (u) => {
        const s = String(u);
        if (/\/api\/session$/.test(s)) return Promise.resolve({ ok: true, status: 200, json: () => Promise.resolve({ ok: true, mode: 'admin', uid: 'admin:JISU', role: 'admin', token: 'h.p.s' }) });
        return Promise.resolve({ ok: false, status: 429, json: () => Promise.resolve({ error: { message: 'quota exceeded' } }) });
      };
      w.XMLHttpRequest = class { open() { } send() { } setRequestHeader() { } addEventListener() { } };
      w.__JISU_DEBATE_PACE = { type: 4, gap: 200 };
      w.__JISU_DEBATE_IGNORE_HOURS = true;
      w.localStorage.setItem('jisu-admin-session-v1', JSON.stringify({ role: 'admin', id: '7777', sid: 'photo-guide', device: 'desktop', at: Date.now() }));
      w.localStorage.setItem('jisu-commands-v1', JSON.stringify([]));
      w.localStorage.setItem('jisu-memos-v1', JSON.stringify([]));
      if (extra) Object.entries(extra).forEach(([k, v]) => w.localStorage.setItem(k, v));
    }
  });
  await sleep(2200);
  const p = { w: dom.window, dom, errors };
  opened.push(p);
  return p;
}
if (typeof test.after === 'function') test.after(async () => {
  /* 창은 닫지 않는다 — 예약된 타이머만 끈다(진행 중 읽기가 document 부재로 터지는 것 방지) */
  for (const p of opened) quietWindow.stop(p.w);
});

test('① 소스 사양 — jisuPhotoMeta·후크·스냅샷·프롬프트 규칙', () => {
  const anchors = [
    "window.jisuPhotoMeta={key:META_KEY, seenKey:SEEN_KEY",
    "META_KEY='jisu-photo-meta-v1', SEEN_KEY='jisu-photo-seen-v1'",
    "if(zMeta&&window.jisuPhotoMeta) window.jisuPhotoMeta.add(zMeta,value);",
    "if(window.jisuPhotoMeta) window.jisuPhotoMeta.remove(zM, sidM);",
    "if(window.jisuPhotoMeta&&cur&&cur.id!=null) window.jisuPhotoMeta.markSeenById(cur.id);",
    "photos:photoSummary,",
    "function photoGuideText(s){",
    "구역 사진 규칙: [구역별 현장 사진] 에 미확인 사진이 있는 구역이 있으면",
    "지도 버튼에서 확인해 보세요.",
    "if(/사진|사진첩|지도\\s*버튼/.test(q) && s){"
  ];
  anchors.forEach(a => assert.ok(html.includes(a), '누락: ' + a));
  /* 메타 저장은 이미지(base64) 없이 id·zone·day·at·ts 만 담는다 */
  const block = html.slice(html.indexOf("var META_KEY='jisu-photo-meta-v1'"), html.indexOf('window.jisuPhotoMeta={key:META_KEY'));
  assert.ok(block.includes('ent={id:id,zone:String(zone),day:day,at:'), '메타 필드');
  assert.ok(!/writeJson\(META_KEY,\s*\{[^}]*data\s*:/.test(block), '메타에 data 필드를 쓰면 안 된다');
  /* 기존 기능 앵커 보존 */
  assert.ok(html.includes('function buildChiefContextSnapshot(day)'));
  assert.ok(html.includes('window.jisuQuotaShield'));
});

test('②③④⑤ jisuPhotoMeta 요약·스냅샷·로컬답변·인사·확인 처리', async () => {
  const p = await load({
    'jisu-photo-meta-v1': JSON.stringify({ v: 1, day: KST, photos }),
    'jisu-photo-seen-v1': JSON.stringify({ v: 1, seen: { ['inbound:zn-a']: Date.now() } })
  });
  const w = p.w;
  assert.equal(p.errors.length, 0, 'jsdom 오류: ' + p.errors.join(' | '));
  assert.ok(w.jisuPhotoMeta && typeof w.jisuPhotoMeta.summary === 'function');

  /* ② 요약 — 미확인: 입고 zn-b 1장, 포장(3동) zn-c 1장 */
  const sum = w.jisuPhotoMeta.summary(KST);
  assert.equal(sum.total, 3);
  assert.equal(sum.unseen, 2);
  const byZone = Object.fromEntries(sum.zones.map(z => [z.zone, z]));
  assert.equal(byZone.inbound.total, 2);
  assert.equal(byZone.inbound.unseen, 1);
  assert.equal(byZone.inbound.label, '입고');
  assert.equal(byZone.inbound.latestAt, '12:40');
  assert.equal(byZone['packaging-d'].label, '포장(3동)');
  assert.equal(byZone['packaging-d'].unseen, 1);
  assert.deepEqual(JSON.parse(JSON.stringify(sum.unseenZones.map(z => z.zone))), ['inbound', 'packaging-d']);

  /* ③ 스냅샷 photos · snapshotBrief (전체·스마트) */
  const snap = w.buildChiefContextSnapshot();
  assert.equal(snap.photos.total, 3);
  assert.equal(snap.photos.unseen, 2);
  const briefFull = w.jisuChief.snapshotBrief(snap);
  assert.ok(briefFull.includes('■ 구역별 현장 사진: 총 3장 · 미확인 2장'), briefFull.slice(0, 400));
  assert.ok(briefFull.includes('입고 구역: 사진 2장 (미확인 1장'));
  assert.ok(briefFull.includes('포장(3동) 구역: 사진 1장 (미확인 1장'));
  assert.ok(briefFull.includes('입고 구역에 사진 1장'));
  assert.ok(briefFull.includes('지도 버튼에서 확인해 보세요'));
  const briefSmart = w.jisuChief.snapshotBrief(snap, '사진 올라온 거 있어?');
  assert.ok(briefSmart.includes('구역별 현장 사진'), briefSmart.slice(0, 400));

  /* ④ 로컬 빠른 응답 · 인사 */
  const la = w.jisuChiefTest.localAnswer(snap, '사진 확인해봐');
  assert.ok(la.includes('미확인'), la);
  assert.ok(la.includes('지도 버튼에서 확인해 보세요'), la);
  assert.ok(la.includes('포장(3동)'), la);
  w.jisuChiefTest.greeting();
  const aiText = Array.from(w.document.querySelectorAll('.cb-msg.ai .cb-bub')).map(el => el.textContent).join('\n');
  assert.ok(aiText.includes('📷'), aiText.slice(0, 400));
  assert.ok(aiText.includes('입고 구역에 사진 1장'), aiText.slice(0, 400));
  assert.ok(aiText.includes('지도 버튼에서 확인해 보세요'));

  /* ⑤ 확인 처리 — 라이트박스가 보여 준 사진을 markSeenById 로 기록하면 미확인이 줄어든다 */
  w.jisuPhotoMeta.markSeenById('zn-b');
  const sum2 = w.jisuPhotoMeta.summary(KST);
  assert.equal(sum2.unseen, 1);
  assert.equal(sum2.unseenZones.length, 1);
  assert.equal(sum2.unseenZones[0].zone, 'packaging-d');

  /* add() 는 data(base64) 를 저장하지 않는다 — 메타만 */
  w.jisuPhotoMeta.add('outbound', { id: 'ob-x', day: KST, at: '12. 19. 13:05', data: 'data:image/jpeg;base64,AAAA' });
  const raw = w.localStorage.getItem('jisu-photo-meta-v1');
  assert.ok(raw.includes('ob-x'));
  assert.ok(!raw.includes('base64') && !raw.includes('data:image'), '메타 저장소에 이미지 데이터가 들어가면 안 된다');
  const sum3 = w.jisuPhotoMeta.summary(KST);
  assert.equal(sum3.total, 4);
  assert.equal(sum3.unseen, 2);   /* zn-c + ob-x */

  /* 글 없이 사진만 올라온 경우도 사진 집계에 들어간다(메모 텍스트 필터와 무관) */
  w.localStorage.setItem('jisu-memos-v1', JSON.stringify([{ id: 'm-empty', target: 'inbound', text: '', day: KST, at: '12. 19. 13:00' }]));
  const snap2 = w.buildChiefContextSnapshot();
  assert.equal(snap2.memos.total, 0);
  assert.ok(snap2.photos.total >= 4);
  quietWindow.stop(w);
});
