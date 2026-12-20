# -*- coding: utf-8 -*-
"""POSCO-M 스텝6 작업완료 이펙트(지도 1안 전용) — 격리 Chromium 라이브 QA

확인 항목
  A. PC 1440×900 관리자 (지도 1안 기본)
     A1. 라이브 페이지 로드 · meta jisu-build 202612161040 · step6 스크립트 반영
     A2. 지도 1안 기본값(html[data-map-style=1] · window.jisuMapStyle.get()==='1' · plant-map-hextech)
     A3. 수신 리스너 1회 바인딩(limitToLast(1)·child_added) · getZoneButtonEl 15개 구역 매핑
     A4. 유효 이벤트(recv) → #mapStage 캔버스 생성 · 버튼 중심 정렬 · 단일 쉐이크(__step6ShakeActive)
         · 피크 프레임 스크린샷(전체·버튼 주변 클립) · 캔버스 픽셀(비투명·중앙 투과 창)
     A5. 2.6s 뒤 완전 소멸(캔버스 0 · transform 복원 · 락 해제 · 잔상/토스트 0)
     A6. 엄격 필터(src/type/ts/길이/중복 키/모르는 구역) · 구역별 1500ms 쿨다운 · 단일 쉐이크 락
     A7. document.hidden 스킵은 모의로 확인(속성 재정의) · 2안 전환 시 이벤트·직접 호출 모두 스킵(캔버스/쉐이크 0)
         · 1안 복귀 시 다시 재생 · PC 에서는 송신(emitStep6MobileFx) 안 함
  B. 모바일 412×915 작업자 (?zone=inbound · worker-zone-only · Android UA)
     B1. 작업자 화면에서 수신 리스너 미바인딩 · 이벤트/직접 호출 재생 0
     B2. 송신 가드(emitStep6MobileFx) zoneId 매핑(ship/recv/pack2/pack3/pitch/env/prodA~H/wh · ServerValue.TIMESTAMP 숫자화)
     B3. 작업완료 저장 성공 지점 — 작업지시 [작업완료] → recv · 입고완료 버튼 → recv · 모바일 화면 이펙트 0
  E. pageerror 0 · 콘솔 error 0(차단 외부 제외) · 운영 DB 쓰기·실제 /api/push·ntfy 요청 0 (모든 외부 route.abort)
     · 모의 Firebase/스냅샷만 사용

  라이브(기본 --live): https://coarfamily-cyber.github.io/POSCO-M/JISU/ 만 허용(읽기 GET), 나머지 외부는 모두 route.abort.
  로컬 검증: --local 을 붙이면 같은 주소 요청을 로컬 저장소 파일로 응답.
    python3 work/step6_fx_sync_qa_20261220.py --live
"""
import asyncio, json, os, re, sys
from datetime import datetime, timezone, timedelta
from playwright.async_api import async_playwright

ROOT = '/workspace/repos/POSCO-M'
LIVE = '--live' in sys.argv
ORIGIN = 'https://coarfamily-cyber.github.io/POSCO-M/JISU/'
OUT = '/workspace/downloads'
os.makedirs(OUT, exist_ok=True)
RESULT = []

KST_NOW = datetime.now(timezone.utc) + timedelta(hours=9)
KST = KST_NOW.strftime('%Y-%m-%d')
_h = KST_NOW.hour
if _h >= 18:
    SHIFT = KST + '-pm'
elif _h >= 8:
    SHIFT = KST + '-am'
else:
    SHIFT = (KST_NOW - timedelta(days=1)).strftime('%Y-%m-%d') + '-pm'

SHOTS = {}


def check(name, ok, detail=''):
    RESULT.append({'name': name, 'ok': bool(ok), 'detail': str(detail)[:900]})
    print(('OK   ' if ok else 'FAIL ') + name + ((' — ' + str(detail)[:300]) if detail else ''))


# ── 모의 Firebase (외부 Firebase 요청은 route.abort 로 차단하고 이 객체만 사용) ─────────────
def mock_firebase_init(mode):
    role = 'admin' if mode == 'admin' else 'worker'
    claims = {'role': 'admin', 'approved': True} if role == 'admin' else {'approved': True, 'zone': 'inbound'}
    uid = 'admin:QA' if role == 'admin' else 'worker:qa-worker'
    email = 'QA@jisu.local' if role == 'admin' else 'qa-worker@jisu.local'
    name = '김지수' if role == 'admin' else 'QA작업자'
    return """
(() => {
  const ROLE = %s;
  const M = { fxListeners: [], fxQuery: {}, pushLog: [], ops: [], valueCalls: 0 };
  window.__mockM = M;
  function snapOf(path, val) {
    return { key: String(path || '').split('/').pop() || null,
             val: () => (val === undefined || val === null ? null : JSON.parse(JSON.stringify(val))),
             exists: () => val !== undefined && val !== null };
  }
  function makeRef(path) {
    path = String(path || '').replace(/^\\/+|\\/+$/g, '');
    return {
      on(ev, cb) {
        if (path === '.info/connected') { setTimeout(() => cb({ val: () => true }), 0); return cb; }
        if (path === '.info/serverTimeOffset') { setTimeout(() => cb({ val: () => 0 }), 0); return cb; }
        if (ev === 'value') { M.valueCalls++; setTimeout(() => cb(snapOf(path, null)), 0); }
        return cb;
      },
      off() {},
      once() { return Promise.resolve(snapOf(path, null)); },
      set(v) {
        const vv = JSON.parse(JSON.stringify(v === undefined ? null : v));
        if (path === 'jisu/fx_events') M.pushLog.push({ path, v: vv });
        M.ops.push({ op: 'set', path, keys: vv && typeof vv === 'object' ? Object.keys(vv).slice(0, 6) : [] });
        return Promise.resolve();
      },
      update(o) { M.ops.push({ op: 'update', path, keys: Object.keys(o || {}) }); return Promise.resolve(); },
      transaction(fn, done) {
        let res; try { res = fn(null); } catch (e) { res = undefined; }
        const sn = snapOf(path, res === undefined ? null : res);
        if (done) setTimeout(() => done(null, res !== undefined, sn), 0);
        return Promise.resolve({ committed: res !== undefined, snapshot: sn });
      },
      push(v) {
        const vv = JSON.parse(JSON.stringify(v === undefined ? null : v));
        if (vv && typeof vv === 'object' && vv.ts && typeof vv.ts === 'object') vv.ts = Date.now();  // ServerValue.TIMESTAMP 서버 해석 모사
        M.pushLog.push({ path, v: vv });
        return Promise.resolve({ key: 'mock-' + M.pushLog.length });
      },
      limitToLast(n) {
        M.fxQuery.limit = n; M.fxQuery.path = path;
        return {
          on(ev, cb) { if (ev === 'child_added') M.fxListeners.push(cb); return cb; },
          off(ev, cb) { const i = M.fxListeners.indexOf(cb); if (i >= 0) M.fxListeners.splice(i, 1); },
          once() { return Promise.resolve(snapOf(path, null)); }
        };
      }
    };
  }
  const dbObj = { ref: makeRef };
  function database() { return dbObj; }
  database.ServerValue = { TIMESTAMP: { '.sv': 'timestamp' } };
  const claims = %s;
  const user = {
    uid: %s, email: %s, displayName: %s,
    getIdToken: () => Promise.resolve('mock-token'),
    getIdTokenResult: () => Promise.resolve({ token: 'mock-token', claims })
  };
  let authObj = null;
  function auth() {
    if (authObj) return authObj;
    authObj = {
      get currentUser() { return user; },
      onAuthStateChanged(cb) { setTimeout(() => cb(user), 0); return () => {}; },
      signInWithCustomToken() { return Promise.resolve({ user }); },
      setPersistence() { return Promise.resolve(); },
      signOut() { return Promise.resolve(); }
    };
    return authObj;
  }
  auth.Auth = { Persistence: { LOCAL: 'local', SESSION: 'session', NONE: 'none' } };
  auth.Persistence = auth.Auth.Persistence;
  window.firebase = {
    apps: [],
    initializeApp(cfg) { this.apps.push(cfg || {}); return {}; },
    database: database,
    auth: auth
  };
})();
""" % (json.dumps(role), json.dumps(claims), json.dumps(uid), json.dumps(email), json.dumps(name))


def init_admin():
    return ("try{"
            "var d=new Date(Date.now()+9*3600000);"
            "sessionStorage.setItem('jisu-auto-excel-asked',d.getUTCFullYear()+'-'+String(d.getUTCMonth()+1).padStart(2,'0')+'-'+String(d.getUTCDate()).padStart(2,'0')+(d.getUTCHours()>=18?'-pm':'-am'));"
            "localStorage.setItem('jisu-admin-session-v1',JSON.stringify({role:'admin',id:'JISU',sid:'qa-step6-20261220',device:'desktop',at:1}));"
            "localStorage.setItem('jisu-user','김지수');"
            "}catch(e){}")


def init_worker():
    cmds = [{'id': 'qa-step6-cmd', 'target': 'inbound', 'kind': 'instruction', 'text': '스텝6 QA 작업지시', 'at': '12. 20. 10:00', 'day': KST, 'completed': False}]
    inb = {KST: {'day': KST, 'shiftKey': SHIFT, 'rows': [{'id': 'r1', 'rid': 'gqa1', 'lot': 'LOT-QA', 'bag': '1', 'kg': '100', 'loc': 'A', 'worker': 'QA작업자'}], 'archivedRows': [], 'workState': 'idle'}}
    worker = {'key': 'qa-worker', 'name': 'QA작업자', 'zone': 'inbound'}
    users = {'qa-worker': {'key': 'qa-worker', 'name': 'QA작업자', 'zone': 'inbound', 'status': 'approved'}}
    return ("try{"
            "localStorage.setItem('jisu-worker-session-v1',JSON.stringify(%s));"
            "localStorage.setItem('jisu-auth-users-v1',JSON.stringify(%s));"
            "localStorage.setItem('jisu-user','QA작업자');"
            "localStorage.setItem('jisu-commands-v1',JSON.stringify(%s));"
            "localStorage.setItem('jisu-inbound-records-v1',JSON.stringify(%s));"
            "sessionStorage.setItem('jisu-auto-excel-asked','x');"
            "}catch(e){}" % (json.dumps(worker, ensure_ascii=False), json.dumps(users, ensure_ascii=False),
                             json.dumps(cmds, ensure_ascii=False), json.dumps(inb, ensure_ascii=False)))


PIXEL_JS = r"""() => {
  const cv = document.querySelector('#mapStage > canvas:not(.weather-fx)');
  if (!cv) return null;
  const ctx = cv.getContext('2d', { willReadFrequently: true });
  if (!ctx) return { noCtx: true };
  const w = cv.width, h = cv.height;
  const img = ctx.getImageData(0, 0, w, h).data;
  let non = 0, maxA = 0, warm = 0;
  for (let y = 0; y < h; y += 2) for (let x = 0; x < w; x += 2) {
    const i = (y * w + x) * 4, a = img[i + 3];
    if (a > 8) { non++; if (img[i] > 150 && img[i] > img[i + 2] + 20) warm++; }
    if (a > maxA) maxA = a;
  }
  const cx = w >> 1, cy = h >> 1;
  const centerA = img[((cy * w) + cx) * 4 + 3];
  let ringMax = 0;
  for (let r = 40; r <= Math.min(w, h) / 2 - 8; r += 3) for (const ang of [0, Math.PI / 2, Math.PI, -Math.PI / 2]) {
    const x = Math.round(cx + Math.cos(ang) * r), y = Math.round(cy + Math.sin(ang) * r);
    if (x < 0 || y < 0 || x >= w || y >= h) continue;
    const a = img[((y * w) + x) * 4 + 3]; if (a > ringMax) ringMax = a;
  }
  return { w, h, cssW: cv.style.width, cssH: cv.style.height, non, maxA, warm, centerA, ringMax,
           zIndex: cv.style.zIndex, pointerEvents: cv.style.pointerEvents,
           parentId: cv.parentElement && cv.parentElement.id,
           left: cv.style.left, top: cv.style.top };
}"""

STATE_JS = r"""() => {
  const stage = document.getElementById('mapStage');
  const cvs = stage ? stage.querySelectorAll(':scope > canvas:not(.weather-fx)') : [];
  const fx = window.jisuStep6Fx;
  return {
    canvases: cvs.length,
    transform: stage ? stage.style.transform : null,
    shakeActive: !!window.__step6ShakeActive,
    status: fx && fx.status ? fx.status() : null,
    mapAttr: document.documentElement.getAttribute('data-map-style'),
    mapGet: window.jisuMapStyle && window.jisuMapStyle.get ? window.jisuMapStyle.get() : null,
    mapSrc: (document.querySelector('#mapStage > img.map-bg') || {}).getAttribute ? document.querySelector('#mapStage > img.map-bg').getAttribute('src') : null,
    toast: !!document.getElementById('jisuMaintToast'),
    extraStep6: document.querySelectorAll('[class*="step6" i]:not(script):not(style),[id*="step6" i]:not(script):not(style)').length,
    mockListeners: (window.__mockM && window.__mockM.fxListeners || []).length,
    mockLimit: (window.__mockM && window.__mockM.fxQuery || {}).limit,
    fxPushes: (window.__mockM && window.__mockM.pushLog || []).filter(x => x.path === 'jisu/fx_events').length
  };
}"""

DELIVER_JS = r"""(args) => {
  const list = (window.__mockM && window.__mockM.fxListeners) || [];
  list.forEach(cb => cb({ key: args.key, val: () => JSON.parse(JSON.stringify(args.ev)) }));
  return list.length;
}"""

ZONE_MAP_JS = r"""() => {
  const fx = window.jisuStep6Fx;
  if (!fx) return { missing: true };
  const want = { ship:'outbound', recv:'inbound', pack2:'packaging', pack3:'packaging-d', pitch:'pitch', env:'environment', wh:'bldg:W',
    prodA:'production-a', prodB:'production-b', prodC:'production-c', prodD:'production-d',
    prodE:'production-e', prodF:'production-f', prodG:'production-g', prodH:'production-h' };
  const out = {};
  Object.keys(want).forEach(z => {
    const el = fx.getZoneButtonEl(z);
    out[z] = el ? { ok: true, val: el.getAttribute('data-toggle-zone') || ('bldg:' + el.getAttribute('data-bldg')),
                    inMap: !!el.closest('#mapStage'), tag: el.tagName, offsetParent: el.offsetParent ? (el.offsetParent.id || el.offsetParent.className) : null } : { ok: false };
  });
  return { missing: false, out, want, ids: fx.ZONE_IDS };
}"""


async def main():
    errors, blocked, attempted = [], [], []

    async def route_handler(route):
        req = route.request
        u = req.url
        if u.startswith(ORIGIN):
            if LIVE:
                await route.continue_()
                return
            rel = u[len(ORIGIN):].split('?')[0].split('#')[0] or 'index.html'
            fp = os.path.join(ROOT, 'JISU', rel)
            if os.path.isfile(fp):
                ct = 'text/html; charset=utf-8' if fp.endswith('.html') else ('application/javascript; charset=utf-8' if fp.endswith('.js') else ('application/json' if fp.endswith('.json') or fp.endswith('.webmanifest') else 'application/octet-stream'))
                with open(fp, 'rb') as f:
                    await route.fulfill(status=200, content_type=ct, body=f.read())
                return
        if u.startswith(('data:', 'blob:', 'about:')):
            await route.continue_()
            return
        attempted.append({'m': req.method, 'u': u[:200]})
        await route.abort()

    def wire(pg, tag):
        pg.on('pageerror', lambda e, t=tag: errors.append('%s-pageerror: %s' % (t, e)))

        def on_console(m, t=tag):
            if m.type == 'error':
                txt = m.text[:200]
                if 'Failed to load resource' in txt or 'ERR_FAILED' in txt or 'net::ERR' in txt or 'ERR_ABORTED' in txt:
                    blocked.append('%s: %s' % (t, txt))
                else:
                    errors.append('%s-console: %s' % (t, txt))
        pg.on('console', on_console)

    async def new_page(browser, tag, vp, init_scripts, url, mobile=False):
        kw = {'viewport': vp, 'device_scale_factor': 2 if mobile else 1, 'is_mobile': mobile, 'has_touch': mobile}
        if mobile:
            kw['user_agent'] = 'Mozilla/5.0 (Linux; Android 14; SM-S928N) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Mobile Safari/537.36'
        ctx = await browser.new_context(**kw)
        pg = await ctx.new_page()
        wire(pg, tag)
        await pg.route(re.compile(r'^https?://'), route_handler)
        for s in init_scripts:
            await pg.add_init_script(s)
        await pg.goto(url, wait_until='load')
        await pg.wait_for_timeout(3200)
        try:
            await pg.evaluate("() => { const b = document.getElementById('jisuPwaBanner'); if (b && b.parentNode) b.parentNode.removeChild(b); }")
        except Exception:
            pass
        return ctx, pg

    async def deliver(pg, ev, key):
        return await pg.evaluate(DELIVER_JS, {'ev': ev, 'key': key})

    async def main_async(browser):
        # ══ A. PC 1440×900 관리자 ═════════════════════════════════════════════════════════
        ctx, pg = await new_page(browser, 'pc-admin', {'width': 1440, 'height': 900},
                                 [mock_firebase_init('admin'), init_admin()], ORIGIN, mobile=False)

        a1 = await pg.evaluate("""() => ({
          title: document.title,
          build: (document.querySelector('meta[name="jisu-build"]') || {}).content || null,
          hasStep6: !!document.getElementById('step6-fx-sync-js'),
          step6Src: (document.getElementById('step6-fx-sync-js').textContent || '').length,
          hasFx: !!(window.jisuStep6Fx && window.emitStep6MobileFx && window.triggerStep6BlastVfx && window.bindStep6FxListener && window.getZoneButtonEl),
          overflow: Math.max(0, Math.round(document.documentElement.scrollWidth - window.innerWidth))
        })""")
        src = await pg.evaluate("""() => { const s=(document.getElementById('step6-fx-sync-js').textContent||''); return {
          limit:/limitToLast\\(1\\)/.test(s), maxAge:/MAX_AGE_MS\\s*=\\s*8000/.test(s), cd:/ZONE_COOLDOWN_MS\\s*=\\s*1500/.test(s),
          seen:/seenIds\\.size\\s*>\\s*120/.test(s), shake:/__step6ShakeActive/.test(s), dest:/destination-out/.test(s),
          guard:/jisuMapStyle/.test(s) && /jisu-map-style/.test(s) && /worker-zone-only/.test(s),
          total:/TOTAL_MS\\s*=\\s*2600/.test(s), dust:/34 \\+ eOut4\\(p\\) \\* 88/.test(s), puff:/rand\\(12, 19\\)/.test(s)
        }; }""")
        check('A1-1 라이브 페이지 로드 · 빌드 202612161040 유지 · 가로 넘침 0',
              a1['title'] and a1['build'] == '202612161040' and a1['overflow'] == 0, {'title': a1['title'], 'build': a1['build'], 'overflow': a1['overflow']})
        check('A1-2 step6 스크립트 반영 · 함수 5개 전역 노출',
              a1['hasStep6'] and a1['step6Src'] > 4000 and a1['hasFx'], {'srcLen': a1['step6Src'], 'hasFx': a1['hasFx']})
        check('A1-3 가이드 사양 상수·가드 소스 확인(limitToLast·8s·1500ms·120·락·destination-out·1안 가드·2.6s·먼지식·퍼프)',
              all(src.values()), src)

        st = await pg.evaluate(STATE_JS)
        check('A2-1 지도 1안 기본값(data-map-style=1 · jisuMapStyle.get()=1 · hextech 이미지)',
              st['mapAttr'] == '1' and st['mapGet'] == '1' and 'plant-map-hextech' in (st['mapSrc'] or ''),
              {'attr': st['mapAttr'], 'get': st['mapGet'], 'src': st['mapSrc']})
        check('A2-2 수신 리스너 1회 바인딩(limitToLast(1) · child_added 1개)',
              st['status'] and st['status']['bound'] is True and st['status']['bindCount'] == 1 and st['mockLimit'] == 1 and st['mockListeners'] == 1,
              {'status': st['status'], 'limit': st['mockLimit'], 'listeners': st['mockListeners']})

        zm = await pg.evaluate(ZONE_MAP_JS)
        ok_all = (not zm['missing']) and all(zm['out'][z]['ok'] and zm['out'][z]['val'] == zm['want'][z] and zm['out'][z]['inMap'] for z in zm['want'])
        check('A3-1 getZoneButtonEl 15개 구역(ship/recv/pack2/pack3/pitch/env/wh/prodA~H) 정확 매핑 · 전부 #mapStage 안',
              ok_all, {z: (zm['out'][z]['val'], zm['out'][z]['inMap']) for z in zm['want']} if not zm['missing'] else zm)
        recv_off = zm['out']['recv']['offsetParent'] if not zm['missing'] else None

        # A4. 유효 이벤트 → 재생
        ev1 = {'zoneId': 'recv', 'type': 'cel', 'src': 'mobile', 'ts': int(datetime.now(timezone.utc).timestamp() * 1000)}
        await deliver(pg, ev1, 'qa-evt-1')
        immediate = await pg.evaluate(STATE_JS)
        geo = await pg.evaluate("""() => {
          const b = document.getElementById('mapStage').querySelector('[data-toggle-zone="inbound"]');
          const cv = document.querySelector('#mapStage > canvas:not(.weather-fx)');
          const s = document.getElementById('mapStage').getBoundingClientRect();
          const r = b.getBoundingClientRect();
          if (!cv) return { cv: false, r, s };
          const c = cv.getBoundingClientRect();
          return { cv: true, layoutW: b.offsetWidth, layoutH: b.offsetHeight,
                   r: { x: r.x, y: r.y, w: r.width, h: r.height, cx: r.x + r.width / 2, cy: r.y + r.height / 2 },
                   c: { x: c.x, y: c.y, w: c.width, h: c.height, cx: c.x + c.width / 2, cy: c.y + c.height / 2 },
                   styleW: cv.style.width, styleH: cv.style.height, z: cv.style.zIndex, pe: cv.style.pointerEvents,
                   parent: cv.parentElement.id, dpr: window.devicePixelRatio };
        }""")
        # 캔버스 크기는 targetEl.animate(scale) 전에 잰 레이아웃 크기(offsetWidth/offsetHeight)+400 이다.
        expected_w = geo['layoutW'] + 400
        expected_h = geo['layoutH'] + 400
        center_ok = abs(geo['c']['cx'] - geo['r']['cx']) <= 2.0 and abs(geo['c']['cy'] - geo['r']['cy']) <= 2.0
        check('A4-1 유효 이벤트(recv/cel/mobile/현재 ts) → #mapStage 캔버스 생성 · 크기=버튼 레이아웃+400 · 버튼 중심 정렬',
              immediate['canvases'] == 1 and geo['cv'] and center_ok and abs(geo['c']['w'] - expected_w) <= 2.5 and abs(geo['c']['h'] - expected_h) <= 2.5 and geo['parent'] == 'mapStage',
              {'canvases': immediate['canvases'], 'center_dx': round(geo['c']['cx'] - geo['r']['cx'], 2) if geo['cv'] else None,
               'center_dy': round(geo['c']['cy'] - geo['r']['cy'], 2) if geo['cv'] else None, 'cw': geo['c']['w'], 'ch': geo['c']['h'], 'expected': [expected_w, expected_h], 'parent': geo['parent']})
        check('A4-2 단일 쉐이크 락 즉시 ON · #mapStage transform 적용 · 캔버스 pointer-events none/z 9999',
              immediate['shakeActive'] is True and (immediate['transform'] or '') != '' and geo['z'] == '9999' and geo['pe'] == 'none',
              {'shake': immediate['shakeActive'], 'transform': immediate['transform'], 'z': geo['z'], 'pe': geo['pe'], 'recv offsetParent': recv_off})

        await pg.wait_for_timeout(460)
        pix = await pg.evaluate(PIXEL_JS)
        shot_peak = os.path.join(OUT, 'posco-m-step6-fx-map1-peak-20261220.png')
        await pg.screenshot(path=shot_peak)
        SHOTS['map1_peak'] = shot_peak
        # 버튼 주변 클립(피크 프레임) — 지도 안 좌표
        clip = {'x': max(0, geo['r']['cx'] - 230), 'y': max(0, geo['r']['cy'] - 220), 'width': 460, 'height': 420}
        shot_clip = os.path.join(OUT, 'posco-m-step6-fx-map1-peak-clip-20261220.png')
        await pg.screenshot(path=shot_clip, clip=clip)
        SHOTS['map1_peak_clip'] = shot_clip
        mid_state = await pg.evaluate(STATE_JS)
        check('A4-3 피크 프레임 픽셀 — 비투명 픽셀·따뜻한 화염 색·중앙 destination-out 투과 창(중앙 알파 < 링 최대)',
              bool(pix) and pix.get('non', 0) > 500 and pix.get('warm', 0) > 200 and pix.get('maxA', 0) >= 80
              and pix.get('centerA', 255) < pix.get('ringMax', 0) and pix.get('centerA', 255) <= 120,
              pix)
        check('A4-4 피크 프레임 스크린샷 2장 저장(전체 1440×900 · 버튼 주변 클립)',
              os.path.getsize(shot_peak) > 20000 and os.path.getsize(shot_clip) > 8000,
              {'full': shot_peak, 'full_bytes': os.path.getsize(shot_peak), 'clip': shot_clip, 'clip_bytes': os.path.getsize(shot_clip)})

        # A5. 2.6s 소멸
        await pg.wait_for_timeout(2900)
        after = await pg.evaluate(STATE_JS)
        shot_after = os.path.join(OUT, 'posco-m-step6-fx-map1-after-20261220.png')
        await pg.screenshot(path=shot_after)
        SHOTS['map1_after'] = shot_after
        check('A5-1 2.6s 뒤 완전 소멸 — 캔버스 0 · transform 복원 · 락 해제 · 토스트/잔상 0',
              after['canvases'] == 0 and (after['transform'] or '') == '' and after['shakeActive'] is False and after['toast'] is False and after['extraStep6'] == 0,
              after)
        check('A5-2 소멸 후 스크린샷 저장', os.path.getsize(shot_after) > 20000, shot_after)

        # A6. 엄격 필터 · 쿨다운 · 단일 쉐이크 락
        now_ms = lambda: int(datetime.now(timezone.utc).timestamp() * 1000)
        await deliver(pg, ev1, 'qa-evt-1')                                       # 중복 키(seenIds)
        await deliver(pg, {'zoneId': 'pack2', 'type': 'cel', 'src': 'pc', 'ts': now_ms()}, 'qa-evt-2')
        await deliver(pg, {'zoneId': 'pack2', 'type': 'fire', 'src': 'mobile', 'ts': now_ms()}, 'qa-evt-3')
        await deliver(pg, {'zoneId': 'pack2', 'type': 'cel', 'src': 'mobile', 'ts': now_ms() - 9000}, 'qa-evt-4')
        await deliver(pg, {'zoneId': 'x' * 33, 'type': 'cel', 'src': 'mobile', 'ts': now_ms()}, 'qa-evt-5')
        await deliver(pg, {'zoneId': 'unknown', 'type': 'cel', 'src': 'mobile', 'ts': now_ms()}, 'qa-evt-6')
        await deliver(pg, {'zoneId': 'pitch', 'type': 'cel', 'src': 'mobile', 'ts': 'now'}, 'qa-evt-7')
        f1 = await pg.evaluate(STATE_JS)
        check('A6-1 엄격 필터 7종(중복 키·src·type·8초 경과·zoneId 33자·모르는 구역·ts 문자열) 모두 무시',
              f1['canvases'] == 0 and f1['shakeActive'] is False, {'canvases': f1['canvases'], 'shake': f1['shakeActive']})

        await deliver(pg, {'zoneId': 'pitch', 'type': 'cel', 'src': 'mobile', 'ts': now_ms()}, 'qa-evt-8')
        await deliver(pg, {'zoneId': 'pitch', 'type': 'cel', 'src': 'mobile', 'ts': now_ms()}, 'qa-evt-9')   # 1500ms 내 같은 구역
        await deliver(pg, {'zoneId': 'ship', 'type': 'cel', 'src': 'mobile', 'ts': now_ms()}, 'qa-evt-10')  # 다른 구역(동시)
        f2 = await pg.evaluate(STATE_JS)
        check('A6-2 구역 쿨다운 — 같은 구역(pitch) 2번째는 무시 · 다른 구역(ship) 동시 재생은 허용(캔버스 2)',
              f2['canvases'] == 2 and f2['shakeActive'] is True, {'canvases': f2['canvases'], 'shake': f2['shakeActive']})
        await pg.wait_for_timeout(2750)
        await deliver(pg, {'zoneId': 'pitch', 'type': 'cel', 'src': 'mobile', 'ts': now_ms()}, 'qa-evt-11')  # 쿨다운 경과 후 허용
        f3 = await pg.evaluate(STATE_JS)
        check('A6-3 1500ms 경과 후 같은 구역(pitch) 다시 재생', f3['canvases'] == 1, {'canvases': f3['canvases']})
        await pg.wait_for_timeout(2750)
        f4 = await pg.evaluate(STATE_JS)
        check('A6-4 재생 후 다시 0으로 소멸', f4['canvases'] == 0 and (f4['transform'] or '') == '', f4)

        # A6-5 document.hidden 스킵
        await pg.evaluate("() => { Object.defineProperty(document, 'hidden', { value: true, configurable: true }); }")
        await deliver(pg, {'zoneId': 'prodA', 'type': 'cel', 'src': 'mobile', 'ts': now_ms()}, 'qa-evt-12')
        hid = await pg.evaluate(STATE_JS)
        await pg.evaluate("() => { Object.defineProperty(document, 'hidden', { value: false, configurable: true }); }")
        check('A6-5 document.hidden=true 이면 이벤트가 와도 재생하지 않는다', hid['canvases'] == 0 and hid['shakeActive'] is False, hid)

        # A7. 지도 2안 가드 → 1안 복귀 → PC 송신 금지
        await pg.evaluate("() => { const b = document.getElementById('jisuMapStyleBtn'); if (b) b.click(); }")
        await pg.wait_for_timeout(350)
        m2 = await pg.evaluate(STATE_JS)
        await deliver(pg, {'zoneId': 'pack2', 'type': 'cel', 'src': 'mobile', 'ts': now_ms()}, 'qa-evt-13')
        await pg.wait_for_timeout(180)
        m2b = await pg.evaluate(STATE_JS)
        direct2 = await pg.evaluate("""() => window.triggerStep6BlastVfx(document.querySelector('#mapStage [data-toggle-zone="packaging"]'), 'cel')""")
        m2c = await pg.evaluate(STATE_JS)
        shot_map2 = os.path.join(OUT, 'posco-m-step6-fx-map2-skip-20261220.png')
        await pg.screenshot(path=shot_map2)
        SHOTS['map2_skip'] = shot_map2
        check('A7-1 지도 2안 전환(data-map-style=2 · jisuMapStyle.get()=2 · plant-map.webp)',
              m2['mapAttr'] == '2' and m2['mapGet'] == '2' and 'plant-map.webp' in (m2['mapSrc'] or '') and 'hextech' not in (m2['mapSrc'] or ''),
              {'attr': m2['mapAttr'], 'get': m2['mapGet'], 'src': m2['mapSrc']})
        check('A7-2 지도 2안에서 이벤트 수신 → 캔버스 0 · 쉐이크 0 (조용히 스킵)',
              m2b['canvases'] == 0 and (m2b['transform'] or '') == '' and m2b['shakeActive'] is False, m2b)
        check('A7-3 지도 2안에서 triggerStep6BlastVfx 직접 호출 → false · 캔버스/쉐이크 0',
              direct2 is False and m2c['canvases'] == 0 and (m2c['transform'] or '') == '' and m2c['shakeActive'] is False,
              {'ret': direct2, 'canvases': m2c['canvases'], 'transform': m2c['transform']})
        check('A7-4 지도 2안 스킵 스크린샷 저장', os.path.getsize(shot_map2) > 20000, shot_map2)

        await pg.evaluate("() => { const b = document.getElementById('jisuMapStyleBtn'); if (b) b.click(); }")
        await pg.wait_for_timeout(350)
        m1 = await pg.evaluate(STATE_JS)
        await deliver(pg, {'zoneId': 'pack2', 'type': 'cel', 'src': 'mobile', 'ts': now_ms()}, 'qa-evt-14')
        m1b = await pg.evaluate(STATE_JS)
        check('A7-5 1안 복귀(data-map-style=1 · hextech) 뒤 다시 재생', m1['mapAttr'] == '1' and 'hextech' in (m1['mapSrc'] or '') and m1b['canvases'] == 1,
              {'attr': m1['mapAttr'], 'src': m1['mapSrc'], 'canvases': m1b['canvases']})
        await pg.wait_for_timeout(2750)

        pc_emit = await pg.evaluate("""() => ({ ret: window.emitStep6MobileFx('recv'), mobileCtx: window.isMobileWorkerContext(),
          pushes: (window.__mockM.pushLog || []).filter(x => x.path === 'jisu/fx_events').length })""")
        check('A7-6 PC(관리자 데스크탑)에서는 송신하지 않는다(emitStep6MobileFx=false · 푸시 0)',
              pc_emit['ret'] is False and pc_emit['mobileCtx'] is False and pc_emit['pushes'] == 0, pc_emit)

        await ctx.close()

        # ══ B. 모바일 412×915 작업자 (?zone=inbound) ═══════════════════════════════════════
        ctx, pg = await new_page(browser, 'm412-worker', {'width': 412, 'height': 915},
                                 [mock_firebase_init('worker'), init_worker()], ORIGIN + '?zone=inbound', mobile=True)
        w1 = await pg.evaluate("""() => ({
          htmlWorker: document.documentElement.classList.contains('worker-zone-only'),
          bodyWorker: document.body.classList.contains('worker-zone-only'),
          mobileCtx: window.isMobileWorkerContext(),
          status: window.jisuStep6Fx && window.jisuStep6Fx.status(),
          mockListeners: (window.__mockM.fxListeners || []).length,
          mockLimit: (window.__mockM.fxQuery || {}).limit,
          overflow: Math.max(0, Math.round(document.documentElement.scrollWidth - window.innerWidth)),
          ua: navigator.userAgent
        })""")
        check('B1-1 모바일 작업자 화면(worker-zone-only · Android UA · 412px) · 가로 넘침 0',
              w1['htmlWorker'] and w1['bodyWorker'] and w1['mobileCtx'] is True and w1['overflow'] == 0 and 'Android' in w1['ua'],
              {'html': w1['htmlWorker'], 'body': w1['bodyWorker'], 'mobileCtx': w1['mobileCtx'], 'overflow': w1['overflow']})
        check('B1-2 작업자 화면에서 수신 리스너 미바인딩(fxListeners 0 · limit 없음 · bound=false)',
              w1['mockListeners'] == 0 and w1['mockLimit'] is None and w1['status'] and w1['status']['bound'] is False and w1['status']['workerOnly'] is True,
              {'listeners': w1['mockListeners'], 'limit': w1['mockLimit'], 'status': w1['status']})

        await deliver(pg, {'zoneId': 'recv', 'type': 'cel', 'src': 'mobile', 'ts': int(datetime.now(timezone.utc).timestamp() * 1000)}, 'qa-w-1')
        direct_w = await pg.evaluate("""() => window.triggerStep6BlastVfx(document.querySelector('#mapStage [data-toggle-zone="inbound"]') || document.body, 'cel')""")
        await pg.wait_for_timeout(150)
        w2 = await pg.evaluate(STATE_JS)
        check('B1-3 작업자 화면에서 이벤트·직접 호출 모두 재생 0(캔버스 0 · 쉐이크 0 · trigger=false)',
              w2['canvases'] == 0 and w2['shakeActive'] is False and (w2['transform'] or '') == '' and direct_w is False,
              {'canvases': w2['canvases'], 'shake': w2['shakeActive'], 'trigger': direct_w})

        # B2. 송신 가드 + 구역 ID 매핑
        map_cases = [('ship', 'ship'), ('recv', 'recv'), ('pack2', 'pack2'), ('pack3', 'pack3'), ('pitch', 'pitch'), ('env', 'env'),
                     ('prodA', 'prodA'), ('prodD', 'prodD'), ('prodH', 'prodH'), ('wh', 'wh'),
                     ('outbound', 'ship'), ('inbound:SH', 'recv'), ('packaging', 'pack2'), ('packaging-d', 'pack3'),
                     ('environment', 'env'), ('warehouse', 'wh'), ('production-c', 'prodC')]
        res = await pg.evaluate("""(cases) => {
          const out = [];
          for (const [inp, want] of cases) {
            const before = window.__mockM.pushLog.length;
            const ret = window.emitStep6MobileFx(inp);
            const last = window.__mockM.pushLog[window.__mockM.pushLog.length - 1];
            out.push({ inp, want, ret, pushed: window.__mockM.pushLog.length === before + 1,
                       v: last && last.v, path: last && last.path });
          }
          const bad = window.emitStep6MobileFx('unknown');
          return { out, bad };
        }""", map_cases)
        ok_map = all(x['ret'] is True and x['pushed'] and x['v']['zoneId'] == x['want'] and x['v']['type'] == 'cel' and x['v']['src'] == 'mobile' and isinstance(x['v']['ts'], (int, float)) and x['path'] == 'jisu/fx_events' for x in res['out'])
        check('B2-1 송신(emitStep6MobileFx) 17개 입력 매핑(ship/recv/pack2/pack3/pitch/env/prodA~H/wh · 앱 키 별칭) · 규격 {zoneId,type:cel,src:mobile,ts:number}',
              ok_map and res['bad'] is False, {'first': res['out'][0], 'last': res['out'][-1], 'bad': res['bad']} if res['out'] else res)

        # B3. 작업완료 저장 성공 지점 — 작업지시 [작업완료] → recv · 입고완료 → recv
        n0 = await pg.evaluate("() => window.__mockM.pushLog.length")
        btn_ok = await pg.evaluate("""() => { const b = document.querySelector('[data-cmd-complete="qa-step6-cmd"]'); if (!b) return false; b.click(); return true; }""")
        await pg.wait_for_timeout(120)
        after_cmd = await pg.evaluate("""() => ({
          pushes: window.__mockM.pushLog.filter(x => x.path === 'jisu/fx_events').slice(-2),
          saved: (JSON.parse(localStorage.getItem('jisu-commands-v1') || '[]').find(x => x.id === 'qa-step6-cmd') || {}).completed,
          canvases: document.querySelectorAll('#mapStage > canvas:not(.weather-fx)').length
        })""")
        last_push = after_cmd['pushes'][-1] if after_cmd['pushes'] else None
        check('B3-1 작업지시 [작업완료] 저장 성공 직후 → fx_events {zoneId:recv} 푸시 · 저장 completed=true · 모바일 화면 이펙트 0',
              btn_ok and after_cmd['saved'] is True and last_push and last_push['v']['zoneId'] == 'recv' and last_push['v']['src'] == 'mobile' and after_cmd['canvases'] == 0,
              {'btn': btn_ok, 'saved': after_cmd['saved'], 'last': last_push, 'canvases': after_cmd['canvases']})

        n1 = await pg.evaluate("() => window.__mockM.pushLog.length")
        inb_btn = await pg.evaluate("""() => { const b = document.getElementById('inboundCompleteBtn'); if (!b) return false; b.click(); return true; }""")
        await pg.wait_for_timeout(160)
        after_inb = await pg.evaluate("""() => {
          const rec = JSON.parse(localStorage.getItem('jisu-inbound-records-v1') || '{}')[%s] || {};
          return { pushes: window.__mockM.pushLog.filter(x => x.path === 'jisu/fx_events').slice(-2).map(x => x.v),
                   workState: rec.workState, canvases: document.querySelectorAll('#mapStage > canvas:not(.weather-fx)').length,
                   total: window.__mockM.pushLog.filter(x => x.path === 'jisu/fx_events').length };
        }""" % json.dumps(KST))
        inb_last = after_inb['pushes'][-1] if after_inb['pushes'] else None
        check('B3-2 입고완료 버튼 저장 성공 직후 → fx_events {zoneId:recv} 푸시 · workState=done · 모바일 화면 이펙트 0',
              inb_btn and after_inb['workState'] == 'done' and inb_last and inb_last['zoneId'] == 'recv' and after_inb['canvases'] == 0,
              {'btn': inb_btn, 'workState': after_inb['workState'], 'last': inb_last, 'canvases': after_inb['canvases'], 'totalFxPushes': after_inb['total']})

        shot_m = os.path.join(OUT, 'posco-m-step6-fx-mobile-412-20261220.png')
        await pg.screenshot(path=shot_m)
        SHOTS['mobile'] = shot_m
        check('B3-3 모바일 412 작업자 화면 스크린샷 저장(이펙트 없음)', os.path.getsize(shot_m) > 15000, shot_m)

        await ctx.close()
        await browser.close()

    async with async_playwright() as p:
        browser = await p.chromium.launch(args=['--no-sandbox'])
        await main_async(browser)

    skip_hosts = ('fonts.googleapis.com', 'fonts.gstatic.com', 'wttr.in', 'api.met.no')
    op_attempts = [a for a in attempted if not any(k in a['u'] for k in skip_hosts)]
    push_attempts = [a for a in attempted if any(k in a['u'] for k in ('/api/push', 'ntfy.sh'))]
    db_attempts = [a for a in attempted if ('firebasedatabase' in a['u'] or 'firebaseio' in a['u'] or (a['m'] in ('PUT', 'POST', 'PATCH', 'DELETE') and 'firebase' in a['u']))]
    sdk_attempts = [a for a in attempted if 'gstatic.com/firebasejs' in a['u']]
    api_push_attempts = [a for a in attempted if '/api/push' in a['u'] or 'ntfy.sh' in a['u']]
    api_other = [a for a in attempted if '/api/' in a['u'] and '/api/push' not in a['u']]
    check('E-1 pageerror 0 · 콘솔 error 0(차단 외부 제외)', len(errors) == 0, errors[:5])
    check('E-2 실제 /api/push·ntfy 발송 0 · 실제 Firebase RTDB 도달 0 (모든 외부 route.abort — SDK 스크립트 GET·기존 로그인 /api/session 도 서버 도달 없이 차단, 모의 Firebase만 사용)',
          len(push_attempts) == 0 and len(api_push_attempts) == 0 and len(db_attempts) == 0,
          {'blocked_total': len(attempted), 'push': push_attempts[:3], 'db': db_attempts[:3], 'api_session_blocked': len(api_other),
           'sdk_blocked': len(sdk_attempts), 'sample': [a['m'] + ' ' + a['u'][:70] for a in attempted[:8]]})

    outj = '/workspace/tmp/step6_fx_sync_qa_20261220_result%s.json' % ('_live' if LIVE else '_local')
    with open(outj, 'w', encoding='utf-8') as f:
        json.dump({'live': LIVE, 'url': ORIGIN, 'result': RESULT, 'errors': errors, 'blocked': blocked[:20],
                   'attempted': attempted[:60], 'shots': SHOTS}, f, ensure_ascii=False, indent=1)
    fails = [r for r in RESULT if not r['ok']]
    print('\n== %d checks · %d PASS · %d FAIL == (live=%s)' % (len(RESULT), len(RESULT) - len(fails), len(fails), LIVE))
    for r in fails[:20]:
        print('FAILED:', r['name'], r['detail'][:260])
    print('result json:', outj)
    print('shots:', json.dumps(SHOTS, ensure_ascii=False))
    sys.exit(0 if not fails else 1)


if __name__ == '__main__':
    asyncio.run(main())
