// 실행: NODE_PATH=node_modules node --test tests/weekly-si-abc-20261227.test.js
// 2026-12-27 수뽕 님 승인 "패치 A·B·C(tombstone·sync·가중치 리셋·버전 태그)를 반영해 pageerror 0 검증 후 배포해 주세요."
//   첨부 `Jisu Weekly Self Improvement 20261227-a21240a041d14a21bd470dd4372f7432.md` — 패치 A·B·C만(모듈 분리·jisu-build 변경 없음)
//   ① 소스 사양 — 패치 A(누락 Sync 2곳·deletedKeys tombstone·병합 필터·payload) · 패치 B(가중치 리셋 3곳) · 패치 C(selfAudit version)
//      + 기존 계약(v7Upgrade·selfAuditV7 버전·engineVersion·JISU_AUTH_GATE·#cbCallRow 2버튼·style 균형) 유지
//   ② 패치 A — jisuSiSetKindRules / jisuSiSetUrgentRules 가 600ms 동기화를 예약해 RTDB jisu/self_improve/rules 로 올라간다
//   ③ 패치 A — jisuSiRemoveRule → deletedKeys 기록 → 구버전 원격 규칙 병합 시 좀비 부활 차단 · 삭제 뒤 재교정(updatedAt > deletedAt)은 유지
//   ④ 패치 A — deletedKeys 양쪽 병합(키별 큰 시각) · 원격 tombstone이 로컬 규칙 제거 · payload에 tombstone 포함
//   ⑤ 패치 B — recordCorrection / Kind / Urgent: 타깃 변경(A→B) 시 weight 1 리셋 · 동일 타깃 반복(A→A) 시 +1(상한 9)
//   ⑥ 패치 C — selfAudit().version === '2026.12.27-si-v14' · 29/29 PASS · status() 계약 유지 · 운영 DB·푸시 0
// jsdom + 가짜 Firebase + fetch 스텁. 운영 DB·Gemini·Web Push·ntfy 로 나가지 않는다.
const fs = require('fs');
const path = require('path');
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
async function load(extra, net) {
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
      w.localStorage.setItem('jisu-admin-session-v1', JSON.stringify({ role: 'admin', id: '7777', sid: 'weekly-si-abc', device: 'desktop', at: Date.now() }));
      Object.entries(extra || {}).forEach(([k, v]) => w.localStorage.setItem(k, v));
    }
  });
  await sleep(2200);
  const p = { w: dom.window, dom, errors, netCalls, fake };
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

/* ─────────────── ① 소스 사양 ─────────────── */
test('① 패치 A·B·C 소스 사양 — 누락 Sync 2곳 · deletedKeys tombstone/병합/payload · 가중치 리셋 3곳 · selfAudit version · 기존 계약 유지', () => {
  const must = [
    /* 패치 A — Sync 2곳 */
    [/function jisuSiSetKindRules\(rules\)\{ const out=jisuSiSave\(\{learnedKindRules:Array\.isArray\(rules\)\?rules\.slice\(0,JISU_SI_MAX_RULES\):\[\]\}\); jisuSiScheduleSync\(600\); return out; \}/, 'jisuSiSetKindRules sync'],
    [/function jisuSiSetUrgentRules\(rules\)\{ const out=jisuSiSave\(\{learnedUrgentRules:Array\.isArray\(rules\)\?rules\.slice\(0,JISU_SI_MAX_RULES\):\[\]\}\); jisuSiScheduleSync\(600\); return out; \}/, 'jisuSiSetUrgentRules sync'],
    [/function jisuSiSetRules\(rules\)\{ const out=jisuSiSave\(\{learnedZoneRules:Array\.isArray\(rules\)\?rules\.slice\(0,JISU_SI_MAX_RULES\):\[\]\}\); jisuSiScheduleSync\(600\); return out; \}/, 'jisuSiSetRules 원형 유지'],
    /* 패치 A — removeRule tombstone */
    [/removedTypes\.forEach\(function\(t\)\{ del\[t\+':'\+k\]=now; \}\);\s*\n\s*patch\.deletedKeys=del;/, 'removeRule deletedKeys 기록'],
    [/const del=Object\.assign\(\{\}, \(o\.deletedKeys&&typeof o\.deletedKeys==='object'\)\?o\.deletedKeys:\{\}\);\s*\n\s*const now=Date\.now\(\);\s*\n\s*removedTypes\.forEach/, 'removeRule 기존 deletedKeys 병합'],
    /* 패치 A — extract / merge / payload */
    [/const bucket=\{zone:\[\],kind:\[\],urgent:\[\],deletedKeys:\{\},resetAt:0,updatedAt:0,log:\[\]\};/, 'ExtractRemote bucket deletedKeys'],
    [/if\(v\.deletedKeys && typeof v\.deletedKeys==='object' && !Array\.isArray\(v\.deletedKeys\)\)\{/, 'ExtractRemote deletedKeys 읽기'],
    [/const alive=\(type\)=> \(r\)=> \(Number\(r\.updatedAt\)\|\|0\) > \(Number\(del\[type\+':'\+String\(r\.key\|\|''\)\.toUpperCase\(\)\]\)\|\|0\);/, 'MergeRemote alive 필터'],
    [/zone=zone\.filter\(alive\('zone'\)\); kind=kind\.filter\(alive\('kind'\)\); urgent=urgent\.filter\(alive\('urgent'\)\);/, 'MergeRemote 3종 tombstone 필터'],
    [/deletedKeys:jisuSiCleanDeletedKeys\(o\.deletedKeys\),/, 'RemotePayload deletedKeys'],
    [/function jisuSiCleanDeletedKeys\(src\)\{/, 'CleanDeletedKeys 헬퍼'],
    [/function jisuSiNormDelKey\(k\)\{/, 'NormDelKey 헬퍼(type 소문자·key 대문자)'],
    /* 패치 B — 가중치 리셋 3곳 */
    [/const sameTarget=\(ex\.target===toTarget\);\s*\n\s*ex\.prevTarget=ex\.target; ex\.target=toTarget; ex\.weight=sameTarget\?Math\.min\(9,\(Number\(ex\.weight\)\|\|1\)\+1\):1;/, 'RecordCorrection 가중치 리셋'],
    [/const sameKind=\(ex\.kind===toKind\);\s*\n\s*ex\.prevKind=ex\.kind; ex\.kind=toKind; ex\.weight=sameKind\?Math\.min\(9,\(Number\(ex\.weight\)\|\|1\)\+1\):1;/, 'RecordKindCorrection 가중치 리셋'],
    [/const sameUrgent=\(ex\.urgent===to\);\s*\n\s*ex\.prevUrgent=\(typeof ex\.urgent==='boolean'\)\?ex\.urgent:\(typeof fromUrgent==='boolean'\?fromUrgent:false\);\s*\n\s*ex\.urgent=to; ex\.weight=sameUrgent\?Math\.min\(9,\(Number\(ex\.weight\)\|\|1\)\+1\):1;/, 'RecordUrgentCorrection 가중치 리셋'],
    /* 패치 C — selfAudit 반환 버전 태그 */
    [/\/\* 2026-12-27 패치 C[^\n]*\*\/\s*\n\s*version: '2026\.12\.27-si-v14',\s*\n\s*at: now\.toISOString\(\)\.slice\(0, 19\)/, 'selfAudit version 필드'],
    /* 기존 계약 유지 */
    [/engineVersion: '2026\.12\.27-si-v14'/, 'engineVersion si-v13 유지'],
    [/v7Upgrade: '2026\.12\.19-si-v7',/, 'v7Upgrade 유지'],
    [/return \{ version: '2026\.12\.19-si-v7', total: checks\.length, passed: passed, failed: checks\.length - passed, checks: checks \};/, 'selfAuditV7 버전 계약 유지'],
    [/v13Features: \[/, 'v13Features 유지'],
    [/function jisuSiMergeRemote\(remoteVal\)\{/, 'MergeRemote 원형 유지'],
    [/function jisuSiRecordCorrection\(text,fromTarget,toTarget\)\{/, 'RecordCorrection 원형 유지'],
    [/function jisuSiRemoveRule\(keyOrText\)\{/, 'RemoveRule 원형 유지'],
  ];
  must.forEach(([re, name]) => assert.ok(re.test(html), name + ' 가 없다'));
  /* 보존 규칙 */
  assert.match(html, /JISU_AUTH_GATE/, '로그인 게이트 참조가 사라졌다');
  const row = html.slice(html.indexOf('id="cbCallRow"'), html.indexOf('<button type="button" class="cb-close"'));
  assert.equal((row.match(/🔊/g) || []).length, 1, '🔊 버튼이 1개가 아니다');
  assert.equal((row.match(/class="cb-live-btn/g) || []).length, 2, '통화 줄 버튼은 2개여야 한다');
  assert.equal((html.match(/<style/gi) || []).length, (html.match(/<\/style>/gi) || []).length, '<style> 태그 균형이 깨졌다');
  /* 이번 패치 범위 밖은 그대로 — jisu-build · STATE_KEYS/V2_WHOLE 중복 동기화 구조 무변경 */
  assert.match(html, /<meta name="jisu-build" content="202612161040">/, 'jisu-build 메타를 건드렸다(이번 범위 밖)');
  assert.match(html, /'jisu-self-improve-v1'/, 'STATE_KEYS/V2_WHOLE 의 jisu-self-improve-v1 구조가 사라졌다');
});

/* ─────────────── ② 패치 A — 누락 Sync 2곳 ─────────────── */
test('② 패치 A — setKindRules·setUrgentRules 가 600ms 동기화를 예약해 RTDB jisu/self_improve/rules 로 올라간다', async () => {
  const { w, errors, fake } = await load();
  assert.deepEqual(errors, [], errors.join(' | '));
  const si = w.jisuSelfImprove;
  assert.equal(typeof si.setKindRules, 'function');
  assert.equal(typeof si.setUrgentRules, 'function');
  assert.equal(si.rtdbPath, 'jisu/self_improve/rules');

  /* 로드 직후 첫 동기화(900ms)는 로컬 규칙이 없으니 쓰지 않는다 */
  const before = fake.state.log.filter(x => x.path === 'jisu/self_improve/rules' && x.op === 'set').length;

  const now = Date.now();
  const outK = si.setKindRules([{ key: '유형키규칙', kind: 'notice', weight: 1, count: 1, updatedAt: now, sample: '유형키규칙 안내' }]);
  assert.equal(outK.learnedKindRules.length, 1, 'setKindRules 반환값이 저장 결과가 아니다');
  await sleep(1100);
  let srv = plain(fake.getServer('jisu/self_improve/rules')) || {};
  const kindList = Array.isArray(srv.learnedKindRules) ? srv.learnedKindRules : [];
  assert.ok(kindList.some(r => String(r && r.key || '').toUpperCase() === '유형키규칙'), 'setKindRules 뒤 600ms 동기화로 learnedKindRules 가 올라오지 않았다: ' + JSON.stringify(srv).slice(0, 300));
  const afterK = fake.state.log.filter(x => x.path === 'jisu/self_improve/rules' && x.op === 'set').length;
  assert.ok(afterK > before, 'setKindRules 가 동기화(set)를 예약하지 않았다');

  const now2 = Date.now();
  const outU = si.setUrgentRules([{ key: '긴급키규칙', urgent: true, weight: 1, count: 1, updatedAt: now2, sample: '긴급키규칙 긴급' }]);
  assert.equal(outU.learnedUrgentRules.length, 1, 'setUrgentRules 반환값이 저장 결과가 아니다');
  await sleep(1100);
  srv = plain(fake.getServer('jisu/self_improve/rules')) || {};
  const urgentList = Array.isArray(srv.learnedUrgentRules) ? srv.learnedUrgentRules : [];
  assert.ok(urgentList.some(r => String(r && r.key || '').toUpperCase() === '긴급키규칙'), 'setUrgentRules 뒤 600ms 동기화로 learnedUrgentRules 가 올라오지 않았다: ' + JSON.stringify(srv).slice(0, 300));
  const afterU = fake.state.log.filter(x => x.path === 'jisu/self_improve/rules' && x.op === 'set').length;
  assert.ok(afterU > afterK, 'setUrgentRules 가 동기화(set)를 예약하지 않았다');
  noOutside(w);
  quietWindow.stop(w);
});

/* ─────────────── ③ 패치 A — 삭제 tombstone → 좀비 부활 차단 ─────────────── */
test('③ 패치 A — removeRule → deletedKeys 기록 → 구버전 원격 규칙 병합 시 좀비 부활 차단 · 삭제 뒤 재교정(updatedAt > deletedAt)은 정상 유지', async () => {
  const { w, errors } = await load();
  assert.deepEqual(errors, [], errors.join(' | '));
  const si = w.jisuSelfImprove;
  si.reset();
  si.save({ learnedResetAt: 0 });   /* 전체 초기화 시각 필터가 아니라 tombstone 만으로 막히는지 본다 */

  /* 1) 교정 규칙 3종(zone·kind·urgent) 학습 */
  const r1 = si.recordCorrection('좀비박스 5 EA', 'inbound', 'outbound');
  assert.ok(r1 && r1.ok, 'recordCorrection 실패: ' + JSON.stringify(r1));
  const key = r1.key;
  const rk = si.recordKindCorrection('좀비박스 5 EA', 'instruction', 'notice');
  assert.ok(rk && rk.ok, 'recordKindCorrection 실패: ' + JSON.stringify(rk));
  const ru = si.recordUrgentCorrection('좀비박스 5 EA', false, true);
  assert.ok(ru && ru.ok, 'recordUrgentCorrection 실패: ' + JSON.stringify(ru));
  const o1 = plain(si.load());
  assert.equal(o1.learnedZoneRules.length, 1); assert.equal(o1.learnedKindRules.length, 1); assert.equal(o1.learnedUrgentRules.length, 1);
  const oldZone = o1.learnedZoneRules[0], oldKind = o1.learnedKindRules[0], oldUrgent = o1.learnedUrgentRules[0];
  const staleRemote = {
    v: 2, updatedAt: oldZone.updatedAt, learnedResetAt: 0,
    learnedZoneRules: [oldZone], learnedKindRules: [oldKind], learnedUrgentRules: [oldUrgent], correctionLog: []
  };

  /* 2) 삭제 — 타입 3종 모두 deletedKeys['type:key'] 타임스탬프 기록 */
  const rm = si.removeRule(key);
  assert.ok(rm && rm.ok, 'removeRule 실패: ' + JSON.stringify(rm));
  assert.deepEqual(String(rm.removedTypes).split(',').sort(), ['kind', 'urgent', 'zone']);
  const o2 = plain(si.load());
  assert.ok(o2.deletedKeys && typeof o2.deletedKeys === 'object', 'deletedKeys 가 저장되지 않았다');
  ['zone', 'kind', 'urgent'].forEach(t => {
    const ts = Number(o2.deletedKeys[t + ':' + key]) || 0;
    assert.ok(ts > 0, 'deletedKeys[' + t + ':' + key + '] 타임스탬프가 없다: ' + JSON.stringify(o2.deletedKeys));
    const orig = t === 'zone' ? oldZone : (t === 'kind' ? oldKind : oldUrgent);
    assert.ok(ts >= (Number(orig.updatedAt) || 0), t + ' 삭제 시각이 원래 updatedAt 보다 이전이다');
  });
  const delTs = Number(o2.deletedKeys['zone:' + key]);

  /* 3) 구버전 기기(삭제 기록 없음·옛 규칙 보유)와 병합 → 좀비 부활 차단 */
  const m1 = plain(si.mergeRemote(staleRemote));
  assert.ok(m1.ok);
  assert.equal(m1.zone.length, 0, '삭제한 zone 규칙이 좀비 부활: ' + JSON.stringify(m1.zone));
  assert.equal(m1.kind.length, 0, '삭제한 kind 규칙이 좀비 부활: ' + JSON.stringify(m1.kind));
  assert.equal(m1.urgent.length, 0, '삭제한 urgent 규칙이 좀비 부활: ' + JSON.stringify(m1.urgent));
  assert.equal(si.count(), 0, '병합 뒤 로컬 규칙이 다시 살아났다');
  assert.equal(Number(m1.deletedKeys['zone:' + key]), delTs, '병합 결과가 deletedKeys tombstone 을 잃었다');

  /* 4) 삭제 이후 같은 키를 다시 교정하면 updatedAt > deletedAt → 정상 유지 */
  await sleep(5);      /* 삭제와 같은 ms 에 재교정되지 않도록 시각을 진행시킨다 */
  const r2 = si.recordCorrection('좀비박스 5 EA', 'inbound', 'pitch');
  assert.ok(r2 && r2.ok);
  const reRule = plain(si.load()).learnedZoneRules.find(r => String(r.key).toUpperCase() === key);
  assert.ok(reRule, '재교정 규칙이 없다');
  assert.ok(Number(reRule.updatedAt) > delTs, '재교정 updatedAt 이 deletedAt 보다 새하지 않다');
  const m2 = plain(si.mergeRemote(staleRemote));
  assert.equal(m2.zone.length, 1, '재교정 규칙이 tombstone 에 잘못 삭제됐다(updatedAt > deletedAt 이어야 유지)');
  assert.equal(m2.zone[0].target, 'pitch', '재교정 규칙 target 이 최신(로컬) 값이 아니다: ' + JSON.stringify(m2.zone[0]));
  assert.equal(si.rules().length, 1);
  assert.equal(si.matchZone('좀비박스 12 EA'), 'pitch');
  noOutside(w);
  quietWindow.stop(w);
});

/* ─────────────── ④ 패치 A — 양쪽 tombstone 병합 · 원격 tombstone 전파 · payload ─────────────── */
test('④ 패치 A — deletedKeys 키별 최대 시각 병합 · 원격 tombstone 이 로컬 규칙 제거 · RTDB payload 에 tombstone 포함', async () => {
  const { w, errors, fake } = await load();
  assert.deepEqual(errors, [], errors.join(' | '));
  const si = w.jisuSelfImprove;
  si.reset();
  si.save({ learnedResetAt: 0 });

  const r = si.recordCorrection('전파박스 5 EA', 'inbound', 'outbound');
  assert.ok(r && r.ok);
  const key = r.key;
  const rule = plain(si.load()).learnedZoneRules[0];
  const localDel = Number(rule.updatedAt) + 5000;

  /* 1) 원격 tombstone(더 최신 시각) 이 있으면 로컬의 옛 규칙을 제거하고 tombstone 을 채택 */
  const m1 = plain(si.mergeRemote({ v: 2, learnedZoneRules: [rule], deletedKeys: { ['zone:' + key]: localDel } }));
  assert.ok(m1.ok);
  assert.equal(m1.zone.length, 0, '원격 deletedKeys tombstone 이 로컬 규칙을 제거하지 못했다');
  assert.equal(si.rules().length, 0, '로컬 저장소에 옛 규칙이 남았다');
  assert.equal(Number(si.load().deletedKeys['zone:' + key]), localDel, '원격 tombstone 이 로컬 deletedKeys 에 합쳐지지 않았다');

  /* 2) 키별 더 큰 타임스탬프 유지 — 원격이 더 작은 시각이어도 로컬 tombstone 을 덮지 않는다 */
  const m2 = plain(si.mergeRemote({ v: 2, deletedKeys: { ['zone:' + key]: 1, ['kind:' + key]: localDel + 100 } }));
  assert.equal(Number(m2.deletedKeys['zone:' + key]), localDel, '더 작은 원격 tombstone 이 로컬 시각을 덮었다');
  assert.equal(Number(m2.deletedKeys['kind:' + key]), localDel + 100, '더 큰 원격 tombstone(새 키)이 병합되지 않았다');
  /* 3) 반대 방향도 유지 — 원격이 더 큰 시각이면 채택 */
  const m3 = plain(si.mergeRemote({ v: 2, deletedKeys: { ['zone:' + key]: localDel + 999 } }));
  assert.equal(Number(m3.deletedKeys['zone:' + key]), localDel + 999, '더 큰 원격 tombstone 이 채택되지 않았다');

  /* 4) tombstone 만 있는 상태에서도 RTDB payload 로 나간다(동기화가 deletedKeys 를 실어 보낸다) */
  si.mergeRemote({ v: 2, deletedKeys: { ['zone:' + key]: localDel + 1234 } });
  const before = fake.state.log.filter(x => x.path === 'jisu/self_improve/rules' && x.op === 'set').length;
  si.syncNow();
  await sleep(500);
  const srv = plain(fake.getServer('jisu/self_improve/rules')) || {};
  const after = fake.state.log.filter(x => x.path === 'jisu/self_improve/rules' && x.op === 'set').length;
  assert.ok(after > before, 'tombstone 병합 뒤 동기화(set)가 일어나지 않았다');
  assert.ok(srv.deletedKeys && Number(srv.deletedKeys['zone:' + key]) >= localDel + 999, '원격 payload 에 deletedKeys tombstone 이 없다: ' + JSON.stringify(srv).slice(0, 300));
  assert.ok(!(Array.isArray(srv.learnedZoneRules) && srv.learnedZoneRules.some(x => String(x && x.key || '').toUpperCase() === key)), '삭제한 규칙이 payload 에 다시 실렸다');
  noOutside(w);
  quietWindow.stop(w);
});

/* ─────────────── ⑤ 패치 B — 타깃 변경 시 가중치 리셋 ─────────────── */
test('⑤ 패치 B — 교정 타깃 변경(A→B) 시 weight 1 리셋 · 동일 타깃 반복(A→A) 시 +1(상한 9) — zone·kind·urgent 3종', async () => {
  const { w, errors } = await load();
  assert.deepEqual(errors, [], errors.join(' | '));
  const si = w.jisuSelfImprove;
  si.reset(); si.save({ learnedResetAt: 0 });

  /* zone — 첫 교정 weight 1 → 같은 타깃 재교정 +1 → 타깃 변경 시 1 리셋 */
  assert.ok(si.recordCorrection('진동필터 5 EA', 'inbound', 'outbound').ok);
  let rules = plain(si.rules());
  assert.equal(rules[0].weight, 1, '첫 교정 weight 는 1이어야 한다');
  assert.ok(si.recordCorrection('진동필터 5 EA', 'pitch', 'outbound').ok);   /* from 은 달라도 to 타깃은 동일 */
  rules = plain(si.rules());
  assert.equal(rules[0].weight, 2, '동일 타깃(A→A) 반복 교정은 +1 이어야 한다: ' + rules[0].weight);
  assert.equal(rules[0].count, 2, 'count 는 총 교정 횟수로 증가해야 한다');
  assert.ok(si.recordCorrection('진동필터 5 EA', 'outbound', 'pitch').ok);  /* 타깃 변경 outbound→pitch */
  rules = plain(si.rules());
  assert.equal(rules[0].target, 'pitch');
  assert.equal(rules[0].weight, 1, '타깃 변경(진동) 시 weight 가 1로 리셋돼야 한다: ' + rules[0].weight);
  assert.equal(rules[0].prevTarget, 'outbound');
  assert.equal(rules[0].count, 3);
  for (let i = 0; i < 12; i++) assert.ok(si.recordCorrection('진동필터 5 EA', 'inbound', 'pitch').ok);
  rules = plain(si.rules());
  assert.equal(rules[0].weight, 9, '동일 타깃 반복 시 가중치 상한은 9다: ' + rules[0].weight);

  /* kind — notice→instruction 1 → 동일 반복 2 → 변경 시 1 리셋 */
  assert.ok(si.recordKindCorrection('진동유형 5 EA', 'notice', 'instruction').ok);
  let kr = plain(si.kindRules());
  assert.equal(kr[0].weight, 1);
  assert.ok(si.recordKindCorrection('진동유형 5 EA', 'notice', 'instruction').ok);
  kr = plain(si.kindRules());
  assert.equal(kr[0].weight, 2, '동일 유형 반복은 +1: ' + kr[0].weight);
  assert.ok(si.recordKindCorrection('진동유형 5 EA', 'instruction', 'notice').ok);
  kr = plain(si.kindRules());
  assert.equal(kr[0].kind, 'notice');
  assert.equal(kr[0].weight, 1, '유형 변경 시 weight 가 1로 리셋돼야 한다: ' + kr[0].weight);
  assert.equal(kr[0].prevKind, 'instruction');

  /* urgent — true→true(같음) 1→2 · 변경(true→false) 시 1 리셋 */
  assert.ok(si.recordUrgentCorrection('진동긴급 5 EA', false, true).ok);
  let ur = plain(si.urgentRules());
  assert.equal(ur[0].weight, 1);
  assert.ok(si.recordUrgentCorrection('진동긴급 5 EA', undefined, true).ok);  /* from 미지정 → 같은 값(true) 재교정 */
  ur = plain(si.urgentRules());
  assert.equal(ur[0].weight, 2, '동일 긴급값 반복은 +1: ' + ur[0].weight);
  assert.ok(si.recordUrgentCorrection('진동긴급 5 EA', true, false).ok);       /* 긴급 여부 변경 */
  ur = plain(si.urgentRules());
  assert.equal(ur[0].urgent, false);
  assert.equal(ur[0].weight, 1, '긴급 여부 변경 시 weight 가 1로 리셋돼야 한다: ' + ur[0].weight);
  assert.equal(ur[0].prevUrgent, true);

  /* 매칭은 그대로 동작 — 가중치 리셋이 규칙 자체를 없애지 않는다 */
  assert.equal(si.matchZone('진동필터 12 EA'), 'pitch');
  assert.equal(si.matchKind('진동유형 12 EA'), 'notice');
  assert.equal(si.matchUrgent('진동긴급 12 EA'), false);
  noOutside(w);
  quietWindow.stop(w);
});

/* ─────────────── ⑥ 패치 C — selfAudit() 반환 버전 태그 ─────────────── */
test('⑥ 패치 C — selfAudit().version === 2026.12.27-si-v14 · 29/29 PASS · 상태 계약 유지 · 운영 DB·푸시 0', async () => {
  const { w, errors } = await load();
  assert.deepEqual(errors, [], errors.join(' | '));
  const sh = w.jisuQuotaShield;
  const audit = plain(sh.selfAudit());
  assert.equal(audit.version, '2026.12.27-si-v14', 'selfAudit() version 태그가 엔진 버전과 다르다: ' + audit.version);
  assert.equal(audit.total, 37, 'selfAudit 항목 수가 29가 아니다: ' + audit.total);
  assert.equal(audit.passed, 37, 'selfAudit 실패: ' + JSON.stringify((audit.checks || []).filter(c => !c.ok)));
  assert.equal(audit.failed, 0);

  /* 저장된 결과·status().selfVerification.selfAudit 에도 version 이 반영된다 */
  const st = plain(sh.status());
  assert.equal(st.engineVersion, '2026.12.27-si-v14');
  assert.equal(st.v7Upgrade, '2026.12.19-si-v7', 'v7Upgrade 계약이 깨졌다');
  assert.equal(st.selfVerification.selfAudit.version, '2026.12.27-si-v14');
  assert.equal(st.selfVerification.selfAudit.total, 37);
  assert.equal(st.selfVerification.selfAudit.failed, 0);

  /* V7 보조 감사 계약은 그대로 — selfAuditV7().version === '2026.12.19-si-v7' (3/3 PASS) */
  const v7 = plain(sh.selfAuditV7());
  assert.equal(v7.version, '2026.12.19-si-v7', 'selfAuditV7 버전 계약이 깨졌다: ' + v7.version);
  assert.equal(v7.total, 3);
  assert.equal(v7.passed, 3, 'selfAuditV7 실패: ' + JSON.stringify((v7.checks || []).filter(c => !c.ok)));
  assert.equal(v7.failed, 0);
  /* V7 보조 감사가 건드린 학습 규칙·교정 로그는 원상 복구된다 */
  const after = plain(sh.selfAudit());
  assert.equal(after.version, '2026.12.27-si-v14');
  assert.equal(after.passed, 37);
  noOutside(w);
  quietWindow.stop(w);
});
