// 실행: NODE_PATH=/workspace/repos/POSCO-M/node_modules node tests/tbm-ui-excel-20261223.test.js
// 2026-12-23 POSCO-M —
//   ① TBM 현장 사진 — 큰 박스는 깔끔한 흰색/연한 회색 테두리, PHOTO 버튼·겹친 갤러리 스택 버튼 자체에만
//      모바일 구역 카드 상단 크림·피치 유화 붓터치(inbound-hdr-brush-day.webp)를 연하게 적용(0장/1장 모두 유지)
//      · 촬영 안내 문구(#tbmPhotoHint) 완전 제거, 제목 + 두 버튼만 · 1장 이상이면 실제 사진 썸네일·장수 표시
//      · PHOTO·겹친 갤러리 버튼 가독성, 기존 레이아웃·인쇄 규칙 유지
//   ② [+ 손가락 서명하기] 버튼 제거 — 서명 N / 40명 · 명단 관리 · 행 [서명]/[+] 클릭 서명은 유지
//   ③ 데스크탑 일일보고서 엑셀에 TBM 시트 추가 — TBM 일지(교대·조·파트·작업일자·부서명·리더·시간·내용·
//      위험요인·교육·실시결과) + 참석자 명단(성명·서명 이미지) + TBM 현장 사진 이미지(xl/media) 를
//      openpyxl/zipfile 로 실측 검증. 기존 17개 시트는 그대로(18시트).
// jsdom + 가짜 Firebase. 운영 DB·네트워크·푸시로 나가지 않는다.
const fs = require('fs');
const os = require('os');
const path = require('path');
const vm = require('vm');
const assert = require('assert/strict');
const { execFileSync } = require('child_process');
const { test, afterEach } = require('node:test');
const { JSDOM, VirtualConsole, ResourceLoader } = require('jsdom');
require('./integration/late-noise');

const ROOT = path.join(__dirname, '..');
const INDEX = fs.readFileSync(path.join(ROOT, 'JISU', 'index.html'), 'utf8');
const sleep = ms => new Promise(r => setTimeout(r, ms));

/* 서명 PNG(240×90, 투명 배경 + 검은 획) · 현장 사진 JPEG(320×240) — 실제 디코딩 가능한 이미지 */
const SIG_PNG = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAPAAAABaCAYAAACG0tsaAAADGklEQVR4nO3dy3LiMBAFUDLL/P+3ss2sqHKoAJKtR7d0zi5VGeNc+lq2YeB2AwAAAAAAAAAAAAAAAAAAAAAAAAAAgJi+v79/Zu8DtPRv9g6M8lxeZWYFX7N3YIR3Zb3f71tkwJqWX4E/rbRWYjJbdvWpLaaVmIyWXIGtqn08cpVvHMsV+NNwvVppDeV7f90ElNl8S5021pT31e86lf6ttKRym2OZ0GvvNLsz/dmZFVZ2Yy0R9tkyKvFrV0+Pd89vlPTXwFdKeLbcq2vxt7tGLnM1o7RHybM3q2q3tdNKUptpzfDtlGOJY3ZXskkZasvylmxzh+G7kqki1/krr7O5pAuzR3k/bXv1oWuVqSK/12ORSBViz/J+eowVB66kcK3PZlpsP5ueL8WlCW/kKe4OJZ55MOz1eNGMeA09RWijr09Xvx4eUd6ax+v52LP0Ort5Fj6sWWVatcSjy1vz2KP2o6fR71wLG9LMQSvZh2wDFiHP0n05ypLzrLechgwny7CtMlyz/o4Vijz7veLhQok4bJlLHDHPZ1mLPOo6950wYdxusYct253pCMNVK0uRZ6+6R2GewAyrXJYSRz4Qloha5EjFfQjxRGYo70P0Emcv71GUIkcs7sP0JzNTeW+32Pu7UnmPZhY5+qVI2OuIyMMWrcSZs6wxssiRV92jkC8fzA6lRJQSr5BlrZ5FzlLcB6vFBbNLvFKWZ7QscrbiPgzdmRUHbkaJo1+XjXa1yJnzDHGqFzWcUiPvTK94EGyltshZV92jITu2cnkfRpRYecu0+iyuDHn6DwEN9Syx8tY7W+RMWU578TtTSKV6HKx2zLG1FU6VX+nysbK7Dl3rj6ndNcfW7vf713NWn37OonmBdx+6ViXePcceXhU5c5ZD33aWOahaPb4touTfs5chL3PsOnC1JXYApFb3r1bZeehafTtE7bbYR/MCHwfN0L3O4FhY5eWsbm/1M3S/nbkLLUM+6XIKbfCukyEl0n+9aBY1hVReSinwQCXFVF4I7vkGli/ChqSUFwAAAAAAAAAAAAAAAAAAAAAAAAAAqPMfBXhyjyj6rMkAAAAASUVORK5CYII=';
const PHOTO_JPG = 'data:image/jpeg;base64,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J+h4+a/BH1IaKKK+qPBCiiigAooooAKKKKACu1riq7Wvms//AOXfz/Q9vKft/L9Qooor5o9sKKKKACiiigAooooAKKKKACiiigAooooAKKKKACiiigAooooAKKKKACiiigAooooAKKKKACuQvf8Aj+uP+urfzrr65C9/4/rj/rq386+gyL+JP0PHzX4I+pDRRRX1R4IUUUUAFFFFABRRRQAV2tcVXa181n//AC7+f6Ht5T9v5fqFFFFfNHthRRRQAUUUUAFFFFABRRRQAUUUUAFFFFABRRRQAUUUUAFFFFABRRRQAUUUUAFFFFABRRRQAVyF7/x/XH/XVv5119che/8AH9cf9dW/nX0GRfxJ+h4+a/BH1IaKKK+qPBCiiigAooooAKKKKACu1riq7Wvms/8A+Xfz/Q9vKft/L9Qooor5o9sKKKKACiiigAooooAKKKKACiiigAooooAKKKKACiiigAooooAKKKKACiiigAooooAKKKKACuQvf+P64/66t/OuvrkL3/j+uP8Arq386+gyL+JP0PHzX4I+pDRRRX1R4IUUUUAFFFFABRRRQAV2tcVXa181n/8Ay7+f6Ht5T9v5fqFFFFfNHthRRRQAUUUUAFFFFABRRRQAUUUUAFFFFABRRRQAUUUUAFFFFABRRRQAUUUUAFFFFABRRRQAVyF7/wAf1x/11b+ddfXIXv8Ax/XH/XVv519BkX8SfoePmvwR9SGiiivqjwQooooAKKKKACiiigArta4qu1r5rP8A/l38/wBD28p+38v1Ciiivmj2wooooAKKKKACiiigAooooAKKKKACiiigAooooAKKKKACiiigAooooAKKKKACiiigAooooAK5C9/4/rj/AK6t/OuvrkL3/j+uP+urfzr6DIv4k/Q8fNfgj6kNFFFfVHghRRRQAUUUUAFFFFABXa1xVdd9ttP+fqH/AL+CvnM9hKXs+VX3/Q9nKpRjz3fb9SeioPttp/z9Q/8AfwUfbbT/AJ+of+/gr5z2NT+V/cez7SHdE9FQfbbT/n6h/wC/go+22n/P1D/38FHsan8r+4PaQ7onoqD7baf8/UP/AH8FH220/wCfqH/v4KPY1P5X9we0h3RPRUH220/5+of+/go+22n/AD9Q/wDfwUexqfyv7g9pDuieioPttp/z9Q/9/BR9ttP+fqH/AL+Cj2NT+V/cHtId0T0VB9ttP+fqH/v4KPttp/z9Q/8AfwUexqfyv7g9pDuieioPttp/z9Q/9/BR9ttP+fqH/v4KPY1P5X9we0h3RPRUH220/wCfqH/v4KPttp/z9Q/9/BR7Gp/K/uD2kO6J6Kg+22n/AD9Q/wDfwUfbbT/n6h/7+Cj2NT+V/cHtId0T0VB9ttP+fqH/AL+Cj7baf8/UP/fwUexqfyv7g9pDuieioPttp/z9Q/8AfwUfbbT/AJ+of+/go9jU/lf3B7SHdE9FQfbbT/n6h/7+Cj7baf8AP1D/AN/BR7Gp/K/uD2kO6J6Kg+22n/P1D/38FH220/5+of8Av4KPY1P5X9we0h3RPRUH220/5+of+/go+22n/P1D/wB/BR7Gp/K/uD2kO6J65C9/4/rj/rq3866j7baf8/UP/fwVy92wa9nZSCDIxBHfmvfyOEo1J8ytoeTmkoyhGz6kNFFFfTnhhRRRQAUUUUAFFFFABRRRQAUUUUAFFFFABRRRQAUUUUAFFFFABRRRQAUUUUAFFFFABRRRQAUUUUAFFFFABRRRQAUUUUAFFFFABRRRQAUUUUAFFFFABRRRQAUUUUAFFFFABRRRQAUUUUAFFFFABRRRQAUUUUAFFFFABRRRQAUUUUAFFFFABRRRQAUUUUAFFFFABRRRQAUUUUAFFFFABRRRQAUUUUAFFFFABRRRQAUUUUAFFFFABRRRQAUUUUAFFFFABRRRQAUUUUAFFFFABRRRQAUUUUAFFFFABRRRQAUUUUAFFFFABRRRQAUUUUAFFFFABRRRQB//2Q==';
const DAY = '2026-12-23';

const opened = [];
if (typeof afterEach === 'function') afterEach(async () => {
  opened.forEach(w => { try { w.__jisuClosed = true; } catch (_) { } });
  opened.forEach(w => { try { (w.__jisuTimers || new Set()).forEach(id => { try { w.clearTimeout(id); w.clearInterval(id); } catch (_) { } }); } catch (_) { } });
  await sleep(80);
});

class LocalLoader extends ResourceLoader {
  fetch(url) {
    try {
      const m = /\/POSCO-M\/JISU\/([\w.\-]+\.js)(?:\?.*)?$/.exec(String(url));
      if (m) return Promise.resolve(fs.readFileSync(path.join(ROOT, 'JISU', m[1])));
    } catch (_) { }
    return Promise.resolve(Buffer.from(''));
  }
}
function mm(w, q) {
  const min = /min-width:\s*(\d+)px/.exec(q || '');
  const max = /max-width:\s*(\d+)px/.exec(q || '');
  let m = true;
  if (min) m = m && w.innerWidth >= Number(min[1]);
  if (max) m = m && w.innerWidth <= Number(max[1]);
  return { matches: m, media: q || '', onchange: null, addListener() { }, removeListener() { }, addEventListener() { }, removeEventListener() { }, dispatchEvent() { return false; } };
}

const ADMIN_SESSION = { role: 'dev', id: '7777', sid: 'qa_tbm_tone_1', device: 'desktop', at: 1 };
const SHIFT_CFG = { pattern: '주주야야휴휴', anchorDate: '2026-12-21', offsets: { '1조': 0, '2조': 2, '3조': 4, '4조': 5 } };

function makeRuleFake() {
  const state = { tree: {}, listeners: [], log: [] };
  const clone = v => (v === undefined ? undefined : JSON.parse(JSON.stringify(v)));
  const parts = p => String(p || '').split('/').filter(Boolean);
  function getAt(p) { let cur = state.tree; for (const k of parts(p)) { if (!cur || typeof cur !== 'object') return undefined; cur = cur[k]; } return cur; }
  function setAt(p, v) {
    const ps = parts(p);
    if (!ps.length) { state.tree = clone(v) || {}; return; }
    let cur = state.tree;
    for (let i = 0; i < ps.length - 1; i++) { if (!cur[ps[i]] || typeof cur[ps[i]] !== 'object') cur[ps[i]] = {}; cur = cur[ps[i]]; }
    if (v === null || v === undefined) delete cur[ps[ps.length - 1]]; else cur[ps[ps.length - 1]] = clone(v);
  }
  function snap(p, v) { const val = clone(v === undefined ? null : v); return { key: parts(p).pop() || null, val: () => clone(val), exists: () => val !== null }; }
  const related = (a, b) => { const A = parts(a).join('/'), B = parts(b).join('/'); return A === B || A.startsWith(B + '/') || B.startsWith(A + '/') || !A || !B; };
  function notify(changed) {
    state.listeners.slice().forEach(l => {
      if (related(l.path, changed)) setTimeout(() => { if (state.listeners.indexOf(l) >= 0) l.cb(snap(l.path, getAt(l.path))); }, 0);
    });
  }
  function ref(path) {
    const p = parts(path).join('/');
    return {
      on(ev, cb) {
        if (ev !== 'value') return cb;
        state.listeners.push({ path: p, cb });
        setTimeout(() => { if (state.listeners.some(l => l.cb === cb)) cb(snap(p, getAt(p))); }, 0);
        return cb;
      },
      off(ev, cb) {
        for (let i = state.listeners.length - 1; i >= 0; i--) {
          const l = state.listeners[i];
          if (l.path === p && (!cb || l.cb === cb)) state.listeners.splice(i, 1);
        }
      },
      set(v) { state.log.push({ op: 'set', path: p }); setAt(p, v); notify(p); return Promise.resolve(); }
    };
  }
  const db = { ref };
  const firebase = { apps: [], initializeApp(cfg) { this.apps.push(cfg); return {}; }, database() { return db; } };
  return { firebase, state, setServer: (p, v) => { setAt(p, v); notify(p); }, getServer: p => clone(getAt(p)) };
}

async function load(opt) {
  opt = opt || {};
  const errors = [];
  const vc = new VirtualConsole();
  const envOnly = m => /Not implemented: HTMLCanvasElement\.prototype\.getContext/.test(m) || /Not implemented: navigation/.test(m) || /Not implemented: window\.print/.test(m);
  vc.on('jsdomError', e => { const m = String(e.message || e); if (!envOnly(m)) errors.push('jsdom: ' + m.slice(0, 200)); });
  vc.on('error', (...a) => { const m = a.map(String).join(' '); if (!envOnly(m)) errors.push('error: ' + m.slice(0, 200)); });
  const fidb = require('fake-indexeddb');
  const fake = opt.fake || makeRuleFake();
  const dom = new JSDOM(INDEX, {
    url: 'https://jisu.test/POSCO-M/JISU/index.html',
    runScripts: 'dangerously', pretendToBeVisual: true, virtualConsole: vc, resources: new LocalLoader(),
    beforeParse(w) {
      try { Object.defineProperty(w, 'innerWidth', { value: opt.width || 1440, configurable: true, writable: true }); } catch (_) { }
      w.firebase = fake.firebase;
      if (opt.canvasStub) {
        const proto = w.HTMLCanvasElement.prototype;
        proto.getContext = function () {
          const cv = this;
          const base = {
            getImageData(x, y, ww, hh) {
              const W = Math.max(1, ww || cv.width || 64), H = Math.max(1, hh || cv.height || 64);
              const arr = new Uint8ClampedArray(W * H * 4);
              for (let i = 3; i < arr.length; i += 4) arr[i] = 255;
              return { data: arr, width: W, height: H };
            },
            drawImage() { }, measureText() { return { width: 10 }; },
            createLinearGradient() { return { addColorStop() { } }; },
            createRadialGradient() { return { addColorStop() { } }; }
          };
          return new Proxy(base, { get(t, k) { if (k in t) return t[k]; return function () { }; }, set(t, k, v) { t[k] = v; return true; } });
        };
        proto.toDataURL = function () { return SIG_PNG; };
        proto.getBoundingClientRect = function () { return { x: 0, y: 0, left: 0, top: 0, width: 300, height: 120, right: 300, bottom: 120, toJSON() { } }; };
      }
      w.indexedDB = fidb.indexedDB;
      ['IDBKeyRange', 'IDBObjectStore', 'IDBIndex', 'IDBCursor', 'IDBCursorWithValue', 'IDBDatabase', 'IDBTransaction', 'IDBRequest', 'IDBOpenDBRequest', 'IDBFactory', 'IDBVersionChangeEvent'].forEach(n => { if (fidb[n]) w[n] = fidb[n]; });
      w.alert = () => { }; w.confirm = () => true;
      w.matchMedia = q => mm(w, q);
      w.ResizeObserver = w.ResizeObserver || class { observe() { } unobserve() { } disconnect() { } };
      w.IntersectionObserver = w.IntersectionObserver || class { observe() { } unobserve() { } disconnect() { } };
      w.scrollTo = () => { };
      w.print = () => { };
      w.fetch = () => Promise.resolve({ ok: true, status: 200, json: () => Promise.resolve({}), text: () => Promise.resolve('') });
      try {
        w.localStorage.setItem('jisu-auto-excel-shift', '2026-12-23-am');
        w.localStorage.setItem('jisu-pwa-install-dismiss-v1', '2026-12-23');
        if (opt.admin) w.localStorage.setItem('jisu-admin-session-v1', JSON.stringify(ADMIN_SESSION));
        if (opt.shiftConfig) w.localStorage.setItem('jisu-shift-config-v1', JSON.stringify(opt.shiftConfig));
        const st = opt.storage || {};
        Object.keys(st).forEach(k => w.localStorage.setItem(k, typeof st[k] === 'string' ? st[k] : JSON.stringify(st[k])));
      } catch (_) { }
      w.__jisuClosed = false; w.__jisuTimers = new Set();
      const _st = w.setTimeout.bind(w), _si = w.setInterval.bind(w);
      w.setTimeout = (fn, ms, ...a) => { const id = _st(() => { w.__jisuTimers.delete(id); if (!w.__jisuClosed) fn(...a); }, ms); w.__jisuTimers.add(id); return id; };
      w.setInterval = (fn, ms, ...a) => { const id = _si(() => { if (!w.__jisuClosed) fn(...a); }, ms); w.__jisuTimers.add(id); return id; };
    }
  });
  opened.push(dom.window);
  await sleep(opt.wait || 900);
  return { w: dom.window, d: dom.window.document, errors, fake };
}

function tbmStyleBlock() {
  const a = INDEX.indexOf('<style id="jisu-tbm-css">');
  const b = INDEX.indexOf('</style>', a);
  assert.ok(a > 0 && b > a, 'jisu-tbm-css 블록을 찾지 못했다');
  return INDEX.slice(a, b);
}

/* ── ① 정적 사양 ─────────────────────────────────────────────────────────── */
test('① 정적 — 사진 박스 흰색 틀 · PHOTO·갤러리 버튼 자체 크림·피치 유화 톤 · 안내 문구 없음 · 인쇄 숨김 · [+ 손가락 서명하기] 제거 · TBM 시트 코드', () => {
  const css = tbmStyleBlock();
  /* ① 사진 박스 큰 틀 — 유화 이미지·오버레이·피치 그라데이션·앰버 링 제거, 깔끔한 흰색/연한 회색 테두리 */
  assert.match(css, /\.tbm-photo-sec\{[^}]*margin:8px 0 0;padding:8px 10px;border:0;border-radius:8px;background:#ffffff;box-shadow:inset 0 0 0 1\.4px #d7dde5;\}/, '사진 박스가 깔끔한 흰색/연한 회색 테두리(인셋 링)로 돌아오지 않았다');
  assert.ok(!/\.tbm-photo-sec::before/.test(css) && !/\.tbm-photo-sec::after/.test(css), '사진 박스 전체 ::before/::after 레이어가 남아 있다');
  assert.ok(!/\.tbm-photo-sec[^{]*\{[^}]*(#e2a468|#e4bd93|radial-gradient|inbound-hdr-brush-day)/.test(css), '사진 박스 큰 틀에 피치 그라데이션·앰버 링·유화 이미지가 남아 있다');
  /* PHOTO 버튼 자체 — 크림/피치 바탕 + 유화 붓터치를 알파 오버레이 .68(이미지 기여 ~0.32)로 연하게 */
  const brushBtn = /linear-gradient\(180deg,rgba\(255,250,243,\.68\) 0%,rgba\(253,233,211,\.68\) 100%\),url\('\.\/assets\/inbound-hdr-brush-day\.webp\?v=20261220'\)/;
  const btnBlock = /\.tbm-photo-btn\{([^}]*)\}/.exec(css);
  assert.ok(btnBlock, 'PHOTO 버튼 규칙이 없다');
  assert.match(btnBlock[1], /background-color:#fdf3e6/, 'PHOTO 버튼 크림·피치 바탕색이 없다');
  assert.ok(brushBtn.test(btnBlock[1]), 'PHOTO 버튼 유화 붓터치 + 알파 오버레이(.68 → ~0.32)가 없다');
  assert.match(css, /\.tbm-photo-btn\{[^}]*color:#4a2508[^}]*box-shadow:inset 0 0 0 1px #e8c7a4/, 'PHOTO 버튼 글자색 대비·크림 인셋 링이 없다');
  assert.ok(!/\.tbm-photo-sec\.is-empty \.tbm-photo-btn/.test(css), '0장 전용 PHOTO 버튼 덮어쓰기가 남아 있다(톤은 0장/1장 모두 유지)');
  /* 겹친 갤러리 스택 버튼 자체 — 카드 3장 모두 크림/피치 유화 톤(사진이 있으면 c1 은 img 가 덮는다) */
  assert.match(css, /\.tbm-photo-stack \.ob-stack-card\{[^}]*background-color:#fdf3e6[^}]*background-image:[^}]*url\('\.\/assets\/inbound-hdr-brush-day\.webp\?v=20261220'\)[^}]*box-shadow:inset 0 0 0 1px #e8c7a4/, '갤러리 스택 버튼 크림·피치 유화 톤·크림 인셋 링이 없다');
  assert.ok(!/\.tbm-photo-sec\.is-empty \.tbm-photo-stack/.test(css), '0장 전용 스택 덮어쓰기가 남아 있다(톤은 항상 유지)');
  assert.match(css, /\.tbm-photo-stack \.ob-stack-empty-ico\{[^}]*color:#8a4b18/, '갤러리 빈 아이콘 대비 색이 없다');
  /* 촬영 안내 문구 완전 제거 — HTML·CSS·JS 어디에도 남지 않는다 */
  assert.ok(!INDEX.includes('tbmPhotoHint'), 'tbmPhotoHint 가 남아 있다');
  assert.ok(!INDEX.includes('tbm-photo-hint'), 'tbm-photo-hint 스타일/마크업이 남아 있다');
  assert.ok(!INDEX.includes('촬영을 잊지 마세요'), '촬영 안내 문구가 남아 있다');
  /* 인쇄 — 빈 사진 섹션·버튼 숨김 유지 */
  assert.ok(css.includes('body.tbm-printing #tbmModal .tbm-photo-sec.is-empty{display:none !important;}'), '인쇄에서 빈 사진 섹션 숨김 유지');
  assert.ok(css.includes('body.tbm-printing #tbmModal .tbm-photo-tools{display:none !important;}'), '인쇄에서 PHOTO·갤러리 버튼 숨김 유지');
  assert.ok(INDEX.includes('id="tbmPhotoSec"') && INDEX.includes('id="tbmPhotoBtn"') && INDEX.includes('id="tbmPhotoStackBtn"'), '사진 섹션·PHOTO·갤러리 버튼이 남아 있지 않다');

  /* ② [+ 손가락 서명하기] 버튼 제거 — 명단 관리·서명 카운트·행 서명 클릭은 유지 */
  assert.ok(!INDEX.includes('id="tbmAddSign"'), '[+ 손가락 서명하기] 버튼(id=tbmAddSign)이 남아 있다');
  assert.ok(!INDEX.includes('손가락 서명하기'), '손가락 서명하기 버튼 문구가 남아 있다');
  assert.ok(!css.includes('.tbm-add-sign'), '.tbm-add-sign 스타일이 남아 있다');
  assert.ok(INDEX.includes('id="tbmRosterOpen"') && INDEX.includes('id="tbmSignCount"'), '명단 관리 버튼·서명 카운트가 사라졌다');
  assert.ok(INDEX.includes("var slotBtn = t.closest('[data-tbm-slot-open]');"), '행 [서명]/[+] 클릭 서명 위임이 사라졌다');
  assert.ok(INDEX.includes('if (els.addSign) els.addSign.addEventListener'), 'addSign 리스너 널 가드가 없다');

  /* ③ TBM 시트 코드 */
  assert.ok(INDEX.includes('exportDay: function (day)'), 'JISU_TBM.exportDay 가 없다');
  assert.ok(INDEX.includes('async function collectTbm(day)'), 'collectTbm 이 없다');
  assert.ok(INDEX.includes('var TNAME = \'TBM\';'), 'TBM 시트 코드가 없다');
  assert.ok(INDEX.includes("photoSkipped += attachPhotos(files, tPath, photoRows, 'tbm');"), 'TBM 시트 attachPhotos 호출이 없다');
  assert.ok(INDEX.includes('tbm: tbm,') && INDEX.includes('counts.tbm = tbm.count;'), '모델에 tbm 수집 결과가 연결되지 않았다');
  assert.ok(INDEX.includes('18개 시트'), '다운로드 확인 문구가 18개 시트로 갱신되지 않았다');
  /* 인라인 스크립트 문법 */
  const jsStart = INDEX.indexOf('<script id="jisu-tbm-js">') + '<script id="jisu-tbm-js">'.length;
  const jsCode = INDEX.slice(jsStart, INDEX.indexOf('</script>', jsStart));
  assert.doesNotThrow(() => new vm.Script(jsCode), 'TBM 스크립트 문법 오류');
  assert.equal((INDEX.match(/<style\b/g) || []).length, (INDEX.match(/<\/style>/g) || []).length, '<style> 태그 균형이 맞지 않는다');
});

/* ── ② jsdom — 사진 박스 상태·서명 버튼 제거·행 서명 클릭 유지 ───────────── */
test('② jsdom — 사진 0장 is-empty(안내 문구 없음) → 1장 추가 시 해제 · [+ 손가락 서명하기] 없음 · 명단 관리/서명 카운트 유지 · 행 [+] 클릭 시 서명 패드', async () => {
  const fake = makeRuleFake();
  const { w, d, errors } = await load({ admin: true, shiftConfig: SHIFT_CFG, fake, canvasStub: true });
  const btn = d.querySelector('#shiftCrewBadge .scb-crew-btn');
  assert.ok(btn, '사이드바 TBM 조 버튼이 없다');
  btn.dispatchEvent(new w.MouseEvent('click', { bubbles: true, cancelable: true }));
  await sleep(200);

  assert.equal(d.getElementById('tbmModal').hidden, false, 'TBM 모달이 열리지 않았다');
  assert.equal(d.getElementById('tbmAddSign'), null, '[+ 손가락 서명하기] 버튼이 아직 있다');
  const rosterBtn = d.getElementById('tbmRosterOpen');
  assert.ok(rosterBtn && rosterBtn.textContent.includes('명단 관리'), '명단 관리 버튼이 없다');
  assert.match(d.getElementById('tbmSignCount').textContent, /^서명 \d+ \/ 40명$/, '서명 카운트 표시가 바뀌었다');
  /* 서명 도구줄에는 명단 관리 버튼 하나만 남는다 */
  const toolsBtns = d.querySelectorAll('.tbm-att-btns button');
  assert.equal(toolsBtns.length, 1, '서명 도구줄 버튼이 1개(명단 관리)가 아니다: ' + toolsBtns.length);

  /* 0장 — is-empty, 촬영 안내 문구는 요소·텍스트 모두 없음, 제목 + PHOTO·스택 버튼만 */
  const sec = d.getElementById('tbmPhotoSec');
  assert.equal(sec.classList.contains('is-empty'), true);
  assert.equal(d.getElementById('tbmPhotoHint'), null, '촬영 안내 요소(#tbmPhotoHint)가 남아 있다');
  assert.ok(!/촬영을 잊지 마세요/.test(d.getElementById('tbmModal').textContent), '모달 안에 촬영 안내 문구가 남아 있다');
  assert.ok(!sec.querySelector('p, .tbm-photo-hint'), '사진 섹션에 안내 문단이 남아 있다');
  assert.equal(d.getElementById('tbmPhotoCount').textContent, 'TBM 현장 사진 (0장)');
  assert.equal(d.getElementById('tbmPhotoBtn').textContent, 'PHOTO');
  assert.ok(d.getElementById('tbmPhotoStackBtn').querySelector('.ob-stack-empty-ico'), '갤러리 스택 빈 아이콘이 없다');

  /* 행 빈 [+] 칸 클릭 → 손가락 서명 패드 열림(버튼이 없어도 행 클릭으로 서명) */
  const blankSlot = d.querySelector('.tbm-slot-sig[data-tbm-slot-open]');
  assert.ok(blankSlot, '행 서명 클릭 대상이 없다');
  blankSlot.dispatchEvent(new w.MouseEvent('click', { bubbles: true, cancelable: true }));
  await sleep(150);
  const pad = d.getElementById('tbmPad');
  assert.ok(pad && pad.getAttribute('hidden') === null, '행 [+] 클릭으로 서명 패드가 열리지 않았다');
  assert.ok(d.getElementById('tbmPadTitle').textContent.includes('서명'), '서명 패드 제목이 바뀌었다: ' + d.getElementById('tbmPadTitle').textContent);
  d.getElementById('tbmPadClose').dispatchEvent(new w.MouseEvent('click', { bubbles: true, cancelable: true }));
  await sleep(80);

  /* 사진 1장 추가 → is-empty 해제(안내 숨김)·장수/썸네일 갱신 */
  w.JISU_TBM.addPhoto(PHOTO_JPG, 'tbm1.jpg');
  await sleep(200);
  assert.equal(sec.classList.contains('is-empty'), false, '사진 추가 후 is-empty 가 해제되지 않았다');
  assert.equal(d.getElementById('tbmPhotoCount').textContent, 'TBM 현장 사진 (1장)');
  assert.equal(d.querySelectorAll('#tbmPhotoStrip .tbm-photo-thumb').length, 1);
  assert.equal(d.getElementById('tbmPhotoStrip').hidden, false);
  assert.ok(!errors.filter(e => !/firebase|auth/i.test(e)).length, '예기치 않은 페이지 오류: ' + errors.join(' | '));
});

/* ── ③ jsdom + openpyxl/zipfile — TBM 시트 + 실제 이미지(xl/media) ───────── */
test('③ 일일 엑셀 TBM 시트 — 일지 3건(전체·파트·야간) · 참석자 3명 서명 PNG · 현장 사진 4장 JPEG · xl/media 실체 · 18시트', async () => {
  const rec1 = {
    shiftDate: DAY, shift: 'day', crew: '3조', part: 'all', dept: '한성', leader: '윤성용',
    leaderSig: { name: '윤성용', sig: SIG_PNG, at: 1, atText: '08:05', uid: 'w1' },
    timeStart: '08:10', timeEnd: '08:25',
    workContent: '생산A 75 TON 배차\n포장 2동 12 LOT',
    hazards: '지게차 동선 분리 및 신호수 배치',
    education: 'TBM 안전수칙 · 보호구 착용',
    result: '이상 없음 · 전원 참석',
    preEval: 'yes',
    risks: [{ action: '보호구 착용 확인', ox: 'o', key: true }, { action: '', ox: '', key: false }, { action: '', ox: '', key: false }, { action: '', ox: '', key: false }, { action: '안전화 착용', ox: 'o', key: false }],
    plan: '',
    attendees: [
      { name: '윤성용', sig: SIG_PNG, at: 11, atText: '08:12', uid: 'w1', slot: 0 },
      { name: '김민서', sig: SIG_PNG, at: 12, atText: '08:13', uid: 'w2', slot: 1 }
    ],
    approvals: { owner: null, review: null, approve: null }, updatedAt: 100, updatedBy: 'admin:7777'
  };
  const rec2 = {
    shiftDate: DAY, shift: 'day', crew: '3조', part: 'production', dept: '한성', leader: '김민서',
    leaderSig: null, timeStart: '08:30', timeEnd: '08:45',
    workContent: '생산라인 점검', hazards: '회전체 접근 금지', education: 'LOTO 교육', result: '',
    preEval: 'no', risks: [], plan: '방호덮개 보수', attendees: [
      { name: '김민서', sig: SIG_PNG, at: 13, atText: '08:33', uid: 'w2', slot: 0 }
    ],
    approvals: { owner: null, review: null, approve: null }, updatedAt: 101, updatedBy: 'admin:7777'
  };
  const rec3 = {
    shiftDate: DAY, shift: 'night', crew: '4조', part: 'packaging', dept: '한성', leader: '박은준',
    leaderSig: null, timeStart: '19:00', timeEnd: '19:15',
    workContent: '', hazards: '', education: '', result: '', preEval: '', risks: [], plan: '', attendees: [],
    approvals: { owner: null, review: null, approve: null }, updatedAt: 102, updatedBy: 'admin:7777'
  };
  const otherDay = Object.assign({}, rec1, { shiftDate: '2026-12-22', workContent: '전날 일지(제외되어야 함)' });
  const logs = {
    '2026-12-23_day_3조': rec1,
    '2026-12-23_day_3조_production': rec2,
    '2026-12-23_night_4조_packaging': rec3,
    '2026-12-22_day_3조': otherDay
  };
  const photoMap = {
    '2026-12-23_day_3조': {
      photos: [
        { id: 'p1', name: '현장1.jpg', data: PHOTO_JPG, at: 1, atText: '08:20', uid: 'w1' },
        { id: 'p2', name: '현장2.jpg', data: PHOTO_JPG, at: 2, atText: '08:21', uid: 'w1' },
        { id: 'p3', name: '현장3.jpg', data: PHOTO_JPG, at: 3, atText: '08:22', uid: 'w1' },
        { id: 'p4', name: '현장4.jpg', data: PHOTO_JPG, at: 4, atText: '08:23', uid: 'w1' }
      ], updatedAt: 200, updatedBy: 'admin:7777'
    }
  };
  const fake = makeRuleFake();
  const { w, errors } = await load({
    admin: false, fake,
    storage: { 'jisu-tbm-logs-v1': logs, 'jisu-tbm-photos-v1': photoMap }
  });
  assert.ok(w.jisuDailyReport && typeof w.jisuDailyReport.collect === 'function', 'jisuDailyReport 를 불러오지 못했다');

  const model = await w.jisuDailyReport.collect(DAY);
  assert.ok(model.tbm, '모델에 tbm 이 없다');
  assert.equal(model.tbm.count, 3, '해당 날짜 TBM 일지 3건만 수집되어야 한다: ' + model.tbm.count);
  assert.equal(model.tbm.attendeeCount, 3, '참석 서명 3명');
  assert.equal(model.tbm.photoCount, 4, 'TBM 현장 사진 4장');
  const r0 = model.tbm.records[0];
  assert.deepEqual([r0.shiftLabel, r0.crew, r0.partLabel, r0.dept, r0.leader], ['주간', '3조', '전체', '한성', '윤성용']);
  assert.equal(r0.workContent, '생산A 75 TON 배차\n포장 2동 12 LOT');
  assert.ok(r0.leaderSig && r0.leaderSig.w <= 80 && r0.leaderSig.h <= 28, '리더 서명이 80×28 안으로 축소되지 않았다: ' + JSON.stringify(r0.leaderSig && [r0.leaderSig.w, r0.leaderSig.h]));
  assert.equal(r0.photos.length, 4);
  r0.photos.forEach(p => { assert.ok(p.w <= 240 && p.h <= 150 && p.w > 0 && p.h > 0, '사진 크기가 240×150 안이 아니다: ' + p.w + 'x' + p.h); assert.ok(p.h === Math.round(p.w * 240 / 320), '사진 비율이 유지되지 않았다: ' + p.w + 'x' + p.h); });
  assert.equal(model.tbm.records[1].partLabel, '생산');
  assert.equal(model.tbm.records[2].shiftLabel, '야간');
  assert.equal(model.tbm.records[2].partLabel, '포장');
  assert.ok(model.tbm.records.every(r => r.shiftDate === DAY), '다른 날짜 일지가 섞였다');

  /* 생성 */
  const res = await w.jisuDailyReport.generate({ model, download: false });
  assert.ok(res.bytes && res.bytes.length > 50000, 'xlsx 바이트가 만들어지지 않았다');
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'jisu-tbm-xlsx-'));
  const xlsx = path.join(tmp, 'tbm.xlsx');
  fs.writeFileSync(xlsx, Buffer.from(res.bytes));

  /* 빈 TBM(일지 없음)도 TBM 시트가 있고 이미지가 없다 */
  const modelEmpty = JSON.parse(JSON.stringify(model));
  delete modelEmpty.tbm;
  const resEmpty = w.jisuDailyReport.build(modelEmpty);
  const xlsxEmpty = path.join(tmp, 'empty.xlsx');
  fs.writeFileSync(xlsxEmpty, Buffer.from(resEmpty.bytes));

  const py = String.raw`
import sys, json, zipfile, re
out = {}
for tag, path in [('full', sys.argv[1]), ('empty', sys.argv[2])]:
    z = zipfile.ZipFile(path)
    names = z.namelist()
    wb = z.read('xl/workbook.xml').decode('utf-8')
    sheets = re.findall(r'<sheet name="([^"]+)"', wb)
    media = sorted([n for n in names if n.startswith('xl/media/')])
    d = {'sheets': sheets, 'media': [{'n': n, 'size': z.getinfo(n).file_size} for n in media],
         'ct_ok': 'Extension="png"' in z.read('[Content_Types].xml').decode('utf-8') and 'Extension="jpeg"' in z.read('[Content_Types].xml').decode('utf-8'),
         'bad_xml': 0}
    import xml.etree.ElementTree as ET
    for n in names:
        if n.endswith('.xml') or n.endswith('.rels'):
            try: ET.fromstring(z.read(n))
            except Exception: d['bad_xml'] += 1
    # TBM 시트 = workbook rels 에서 찾은 시트 파일
    rels = z.read('xl/_rels/workbook.xml.rels').decode('utf-8')
    m = re.search(r'<sheet name="TBM"[^>]*r:id="([^"]+)"', wb)
    d['has_tbm_sheet'] = bool(m)
    if m:
        tgt = re.search(r'Id="' + m.group(1) + r'"[^>]*Target="([^"]+)"', rels).group(1)
        tp = 'xl/' + tgt.lstrip('/').replace('xl/','')
        if tp not in names: tp = 'xl/worksheets/' + tgt.split('/')[-1]
        d['tbm_path'] = tp
        sx = z.read(tp).decode('utf-8')
        d['tbm_text'] = re.sub(r'<[^>]+>', '\n', sx)
        d['tbm_drawing'] = re.search(r'<drawing r:id="([^"]+)"', sx).group(1) if '<drawing ' in sx else None
        d['tbm_merges'] = len(re.findall(r'<mergeCell ', sx))
    # drawing anchors
    anchors = []
    for n in names:
        if n.startswith('xl/drawings/jisuphotostbm') and n.endswith('.xml'):
            x = z.read(n).decode('utf-8')
            for a in re.findall(r'<xdr:oneCellAnchor>[\s\S]*?</xdr:oneCellAnchor>', x):
                col = int(re.search(r'<xdr:col>(\d+)</xdr:col>', a).group(1))
                row = int(re.search(r'<xdr:row>(\d+)</xdr:row>', a).group(1))
                cx, cy = re.search(r'<xdr:ext cx="(\d+)" cy="(\d+)"/>', a).groups()
                rid = re.search(r'r:embed="([^"]+)"', a).group(1)
                nm = re.search(r'name="([^"]+)"', a).group(1)
                anchors.append({'col': col, 'row': row, 'w': round(int(cx)/9525,1), 'h': round(int(cy)/9525,1), 'rid': rid, 'name': nm})
    d['anchors'] = anchors
    d['drawing_rels'] = []
    for n in names:
        if n.startswith('xl/drawings/_rels/jisuphotostbm') and n.endswith('.rels'):
            d['drawing_rels'] = re.findall(r'Target="([^"]+)"', z.read(n).decode('utf-8'))
    # openpyxl
    try:
        import openpyxl
        wbx = openpyxl.load_workbook(path)
        ws = wbx['TBM']
        d['openpyxl_sheets'] = wbx.sheetnames
        d['openpyxl_images'] = len(getattr(ws, '_images', []))
        d['openpyxl_dims'] = ws.dimensions
        d['openpyxl_rows'] = ws.max_row
        d['openpyxl_err'] = None
    except Exception as e:
        d['openpyxl_err'] = str(e)
    out[tag] = d
print(json.dumps(out, ensure_ascii=False))
`;
  const pyFile = path.join(tmp, 'verify.py');
  fs.writeFileSync(pyFile, py);
  const raw = execFileSync('python3', [pyFile, xlsx, xlsxEmpty], { maxBuffer: 64 * 1024 * 1024 }).toString();
  const out = JSON.parse(raw);
  fs.rmSync(tmp, { recursive: true, force: true });

  const F = out.full, E = out.empty;
  /* 시트 구성: 기존 17시트 그대로 + TBM = 18시트 */
  assert.deepEqual(F.sheets, ['일일 요약', '출고', '입고', '피치', '포장(2동)', '포장(3동)', '환경', '생산A', '생산B', '생산C', '생산D', '생산E', '생산F', '생산G', '생산H', '공지·예정', '4조_교대_KPI', 'TBM'], '시트 구성이 바뀌었다');
  assert.ok(F.has_tbm_sheet, 'TBM 시트가 없다');
  assert.equal(F.bad_xml, 0, 'xlsx 안에 XML 오류가 있다');
  assert.equal(F.openpyxl_err, null, 'openpyxl 로 열리지 않는다: ' + F.openpyxl_err);
  assert.deepEqual(F.openpyxl_sheets, F.sheets, 'openpyxl 시트 이름이 다르다');
  assert.ok(!F.sheets.includes('현장 사진'), '옛 현장 사진 시트가 남아 있다');

  /* TBM 시트 내용 */
  const tx = F.tbm_text;
  ['TBM 활동·관리감독 일지 — 2026년 12월 23일 (수)', 'TBM 일지 3건 · 참석 서명 3명 · TBM 현장 사진 4장',
    '[주간] 3조 · 전체', '[주간] 3조 · 생산', '[야간] 4조 · 포장',
    '한성', '윤성용', '김민서', '박은준', '08:10 ~ 08:25', '19:00 ~ 19:15',
    '생산A 75 TON 배차', '포장 2동 12 LOT', '지게차 동선 분리 및 신호수 배치', 'TBM 안전수칙 · 보호구 착용', '이상 없음 · 전원 참석',
    '사전 위험성평가 실시: 예', '보호구 착용 확인', '[중점위험]', '미조치사항 조치계획: 방호덮개 보수',
    '참석자 명단 (2명)', '참석자 명단 (1명)', '08:12', '08:13', '08:33',
    'TBM 현장 사진 (4장)'].forEach(s => assert.ok(tx.includes(s), 'TBM 시트에 "' + s + '" 가 없다'));
  assert.ok(!tx.includes('전날 일지'), '다른 날짜 TBM 일지가 섞여 들어갔다');

  /* 이미지: 리더 서명 1 + 참석자 서명 3 + 현장 사진 4 = 8개 (PNG 4 + JPEG 4) */
  assert.equal(F.media.length, 8, 'xl/media 이미지가 8개가 아니다: ' + F.media.map(m => m.n + ':' + m.size).join(', '));
  const pngs = F.media.filter(m => m.n.endsWith('.png')), jpgs = F.media.filter(m => m.n.endsWith('.jpeg'));
  assert.equal(pngs.length, 4, '서명 PNG 4개가 아니다');
  assert.equal(jpgs.length, 4, '현장 사진 JPEG 4개가 아니다');
  assert.ok(F.media.every(m => m.size > 200), '이미지 파일이 비어 있다: ' + JSON.stringify(F.media));
  assert.ok(F.ct_ok, 'Content_Types 에 png/jpeg 확장자 등록이 없다');
  assert.equal(F.openpyxl_images, 8, 'openpyxl 이 읽은 TBM 시트 이미지 수가 8개가 아니다: ' + F.openpyxl_images);
  assert.equal(F.drawing_rels.length, 8, 'drawing rels 가 8개 이미지를 가리키지 않는다');
  assert.ok(F.tbm_drawing, 'TBM 시트에 <drawing> 연결이 없다');

  /* 앵커: 참석자 서명은 C열(col 2), TBM리더 서명은 D열(col 3), 사진은 col 1/5/9 — 겹침 없음 · 크기 상한 */
  assert.equal(F.anchors.length, 8, '앵커 수가 이미지 수와 다르다: ' + F.anchors.length);
  const sigs = F.anchors.filter(a => a.col === 2);
  assert.equal(sigs.length, 3, 'C열 참석자 서명 앵커가 3개가 아니다: ' + JSON.stringify(F.anchors));
  sigs.forEach(a => { assert.ok(a.w <= 80 && a.h <= 28, '서명 크기가 80×28 안이 아니다: ' + a.w + 'x' + a.h); });
  const leaders = F.anchors.filter(a => a.name === 'TBM리더 서명');
  assert.equal(leaders.length, 1, 'TBM리더 서명 앵커 1개가 아니다');
  assert.equal(leaders[0].col, 3, 'TBM리더 서명이 D열(col 3)에 없다');
  assert.ok(leaders[0].w <= 80 && leaders[0].h <= 28, '리더 서명 크기가 80×28 안이 아니다');
  const photos = F.anchors.filter(a => [1, 5, 9].includes(a.col));
  assert.equal(photos.length, 4, '현장 사진 앵커가 4개가 아니다');
  assert.deepEqual(photos.map(a => a.col).sort((a, b) => a - b), [1, 1, 5, 9], '현장 사진이 3장씩 col 1/5/9 에 배치되지 않았다: ' + JSON.stringify(photos));
  photos.forEach(a => { assert.ok(a.w <= 240 && a.h <= 150, '사진 크기가 240×150 안이 아니다: ' + a.w + 'x' + a.h); assert.ok(Math.abs(a.w / a.h - 320 / 240) < 0.02, '사진 비율이 유지되지 않았다: ' + a.w + 'x' + a.h); });
  const cells = F.anchors.map(a => a.col + ':' + a.row);
  assert.equal(new Set(cells).size, cells.length, '같은 셀에 이미지가 겹친다: ' + cells.join(','));
  /* 4장 → 1줄 3장 + 2줄 1장 : row 가 두 값 */
  assert.equal(new Set(photos.map(a => a.row)).size, 2, '사진 4장이 두 줄(3+1)로 나뉘지 않았다: ' + JSON.stringify(photos));
  assert.ok(F.tbm_merges > 20, 'TBM 시트 병합 셀이 너무 적다: ' + F.tbm_merges);

  /* 빈 TBM — TBM 시트는 있고 안내 문구 · 이미지 0 */
  assert.ok(E.has_tbm_sheet, '빈 보고서에도 TBM 시트가 있어야 한다');
  assert.ok(E.tbm_text.includes('등록된 TBM 일지가 없습니다'), '빈 TBM 안내 문구가 없다');
  assert.equal(E.media.length, 0, '빈 TBM 보고서에 이미지가 들어갔다');
  assert.equal(E.openpyxl_err, null, '빈 TBM 보고서 openpyxl 오류: ' + E.openpyxl_err);
  assert.ok(!errors.filter(e => !/firebase|auth/i.test(e)).length, '예기치 않은 페이지 오류: ' + errors.join(' | '));
});

test('ⓩ 테스트 창 정리', async () => {
  opened.forEach(w => { try { w.__jisuClosed = true; } catch (_) { } });
  opened.forEach(w => { try { (w.__jisuTimers || new Set()).forEach(id => { try { w.clearTimeout(id); w.clearInterval(id); } catch (_) { } }); } catch (_) { } });
  await sleep(60);
  opened.forEach(w => { try { w.close(); } catch (_) { } });
  opened.length = 0;
});
