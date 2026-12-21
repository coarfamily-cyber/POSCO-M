# -*- coding: utf-8 -*-
"""POSCO-M 관리자 (+) 시트 persistDbAdapter — 격리 Chromium QA (2026-12-21)

확인 항목 (PC 1440×900 · 모바일 412×915)
 ① PC 관리자 — 라이브 페이지 로드·pageerror 0·콘솔 error 0(차단 외부 제외)·가로 넘침 0
 ② 외부 요청 전건 route.abort() + window.firebase 는 메모리 가짜 스텁(운영 RTDB 쓰기·실제 푸시·ntfy 0)
 ③ PC — RTDB 실패(스텁 reject): 시트 유지·실패 안내·성공 토스트 0·아바타 불변·로컬 캐시(K_PASSES) 불변
 ④ PC — RTDB 성공(스텁 resolve): 시트 닫힘·감사 토스트·아바타 반영·로컬 캐시 기록
 ⑤ 모바일 412×915 관리자 — 시트 열림·가로 넘침 0·실패 시 유지 / 성공 시 반영
 ⑥ 라이브 소스에 수정 마커 4종 존재
 ⑦ 스크린샷: downloads/posco-m-persist-{pc-fail,pc,pc-412,pc-412-fail}-20261221.png

  LD_LIBRARY_PATH=/workspace/tmp/libs python3 work/temp_zone_pass_persist_qa_20261221.py [--live]
"""
import asyncio, json, os, re, sys, urllib.request, hashlib, time
from playwright.async_api import async_playwright

ROOT = '/workspace/repos/POSCO-M'
IDX_LOCAL = 'file://' + ROOT + '/JISU/index.html'
IDX_LIVE = 'https://coarfamily-cyber.github.io/POSCO-M/JISU/'
LIVE_MODE = '--live' in sys.argv
IDX = IDX_LIVE if LIVE_MODE else IDX_LOCAL
OUT = '/workspace/downloads'
os.makedirs(OUT, exist_ok=True)
RESULT = []


def kst_shift_key():
    import datetime
    now = datetime.datetime.now(datetime.timezone.utc) + datetime.timedelta(hours=9)
    if now.hour < 8:
        d = (now - datetime.timedelta(days=1)).strftime('%Y-%m-%d')
        return d + '_NIGHT'
    return now.strftime('%Y-%m-%d') + ('_NIGHT' if now.hour >= 18 else '_DAY')


SK = kst_shift_key()
PHOTO = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg=='

USERS = {
    'u_out1': {'name': '김출고', 'zone': 'outbound', 'photo': PHOTO, 'status': 'approved', 'at': 1000, 'approvedAt': 1000},
    'u_pit1': {'name': '이피치', 'zone': 'pitch', 'photo': PHOTO, 'status': 'approved', 'at': 2000, 'approvedAt': 2000}
}

# 메모리 가짜 Firebase — 실제 네트워크·운영 RTDB 로 나가지 않는다. __qaFailUpdate 로 실패 재현.
FAKE_FIREBASE = r"""
(() => {
  window.__qaWrites = [];
  window.__qaFailUpdate = false;
  const snap = (v) => ({ val: () => v, exists: () => v !== null });
  const makeRef = (path) => ({
    on: function (ev, cb) { return cb; },
    off: function () {},
    once: function () { return Promise.resolve(snap(null)); },
    set: function (v) { window.__qaWrites.push({ op: 'set', path: String(path), value: v }); return Promise.resolve(); },
    update: function (obj) {
      window.__qaWrites.push({ op: 'update', path: String(path), keys: Object.keys(obj || {}) });
      if (window.__qaFailUpdate && obj && Object.keys(obj).some(k => /temp_zone_passes\//.test(String(k)))) {
        return Promise.reject(new Error('QA simulated RTDB offline'));
      }
      return Promise.resolve();
    },
    transaction: function () {},
    orderByChild: function () { return this; },
    limitToLast: function () { return this; },
    push: function () { return { key: 'qa' }; }
  });
  window.firebase = {
    apps: [],
    initializeApp: function (cfg) { this.apps.push(cfg || {}); return {}; },
    database: function () { return { ref: function (p) { return makeRef(p); } }; },
    auth: function () {
      return { currentUser: null, onAuthStateChanged: function (cb) { setTimeout(function () { cb(null); }, 0); return function () {}; }, signOut: function () { return Promise.resolve(); } };
    }
  };
})();
"""

ADMIN_INIT = FAKE_FIREBASE + """
(() => {
  try {
    const d = new Date(Date.now() + 9 * 3600000);
    const p2 = n => String(n).padStart(2, '0');
    const ymd = d.getUTCFullYear() + '-' + p2(d.getUTCMonth() + 1) + '-' + p2(d.getUTCDate());
    const hh = d.getUTCHours();
    const tag = hh >= 18 ? (ymd + '-pm') : (hh >= 8 ? (ymd + '-am') : '');
    if (tag) { localStorage.setItem('jisu-auto-excel-shift', tag); sessionStorage.setItem('jisu-auto-excel-asked', tag); }
    localStorage.setItem('jisu-auth-users-v1', JSON.stringify(__USERS__));
    localStorage.setItem('jisu-admin-session-v1', JSON.stringify({role:'dev', id:'7777', sid:'qa-persist-20261221', device:'desktop', at:Date.now()}));
    localStorage.setItem('jisu-user', '김지수');
    localStorage.removeItem('jisu-temp-zone-passes-v1');
    localStorage.removeItem('jisu-shift-config-v1');
  } catch (e) {}
})();
""".replace('__USERS__', json.dumps(USERS, ensure_ascii=False))


def check(name, ok, detail=''):
    RESULT.append({'name': name, 'ok': bool(ok), 'detail': str(detail)[:800]})
    print(('OK   ' if ok else 'FAIL ') + name + ((' — ' + str(detail)[:260]) if detail else ''))


async def main():
    errors, blocked, attempted = [], [], []

    async def route_handler(route):
        u = route.request.url
        if u.startswith(('file://', 'data:', 'blob:')) or (LIVE_MODE and u.startswith('https://coarfamily-cyber.github.io/')):
            await route.continue_()
        else:
            attempted.append({'m': route.request.method, 'u': u[:220]})
            await route.abort()

    def wire_errors(pg, tag):
        pg.on('pageerror', lambda e, t=tag: errors.append('%s-pageerror: %s' % (t, e)))

        def on_console(m, t=tag):
            if m.type == 'error':
                txt = m.text[:200]
                if 'Failed to load resource' in txt or 'ERR_FAILED' in txt or 'net::ERR' in txt or 'ERR_ABORTED' in txt:
                    blocked.append('%s: %s' % (t, txt))
                elif (not LIVE_MODE) and ('CORS policy' in txt or 'Fetch API cannot load' in txt or 'Cross origin requests are only supported' in txt):
                    blocked.append('%s(file:// CORS): %s' % (t, txt[:120]))
                else:
                    errors.append('%s-console: %s' % (t, txt))
        pg.on('console', on_console)

    async def kill_pwa(pg):
        try:
            await pg.evaluate("() => { const b = document.getElementById('jisuPwaBanner'); if (b && b.parentNode) b.parentNode.removeChild(b); }")
        except Exception:
            pass

    async def new_page(browser, tag, vp, mobile, url=None):
        ctx = await browser.new_context(viewport=vp, device_scale_factor=2 if mobile else 1, is_mobile=mobile, has_touch=mobile, accept_downloads=False)
        pg = await ctx.new_page()
        wire_errors(pg, tag)
        await pg.route(re.compile(r'^https?://'), route_handler)
        await pg.add_init_script(ADMIN_INIT)
        await pg.goto(url or IDX, wait_until='load')
        await pg.wait_for_timeout(2600)
        try:
            await pg.evaluate("() => { try{ if (window.jisuConfirmCancelDownload) window.jisuConfirmCancelDownload(); }catch(e){} }")
        except Exception:
            pass
        await kill_pwa(pg)
        await pg.wait_for_timeout(700)
        return ctx, pg

    async def open_and_apply(pg, fail):
        """시트 열기 → 이피치 선택 → 임시 추가 → 적용하기. 결과 스냅샷 반환"""
        await pg.evaluate("(f) => { window.__qaFailUpdate = !!f; window.__qaWrites = []; }", fail)
        before = await pg.evaluate("() => document.querySelectorAll('#hotspot-outbound .shift-avatar-item').length")
        await pg.evaluate("() => { const b = document.querySelector('#hotspot-outbound .shift-add-btn'); if (b) b.click(); }")
        await pg.wait_for_timeout(300)
        sheet_open = await pg.evaluate("() => !!document.querySelector('.shift-sheet')")
        await pg.evaluate("""() => {
            const row = document.querySelector('.shift-worker-row[data-worker-key="u_pit1"]');
            if (row) row.click();
            const ex = document.querySelector('.shift-mode-btn[data-mode="extra"]');
            if (ex) ex.click();
        }""")
        await pg.wait_for_timeout(120)
        await pg.evaluate("() => { const b = document.querySelector('.shift-sheet-apply'); if (b) b.click(); }")
        await pg.wait_for_timeout(500)
        state = await pg.evaluate("""() => {
            const sheet = document.querySelector('.shift-sheet');
            const toast = document.querySelector('.shift-toast');
            let cache = {};
            try { cache = JSON.parse(localStorage.getItem('jisu-temp-zone-passes-v1') || '{}'); } catch (e) {}
            const sk = __SK__;
            const pass = (cache[sk] || {}).u_pit1 || null;
            return {
                sheetOpen: !!sheet,
                sheetMsg: sheet ? (sheet.querySelector('.shift-sheet-msg') || {}).textContent || '' : '',
                applyDisabled: sheet ? !!(sheet.querySelector('.shift-sheet-apply') || {}).disabled : null,
                toast: toast ? (toast.textContent || '') : null,
                avatarCount: document.querySelectorAll('#hotspot-outbound .shift-avatar-item').length,
                avatarTemp: document.querySelectorAll('#hotspot-outbound .shift-avatar-item.is-temp').length,
                pass: pass ? { toZone: pass.toZone, fromZone: pass.fromZone, mode: pass.mode, active: pass.active } : null,
                writes: window.__qaWrites.slice(),
                over: Math.max(0, Math.round(document.documentElement.scrollWidth - window.innerWidth))
            };
        }""".replace('__SK__', json.dumps(SK)))
        state['sheetOpened'] = sheet_open
        state['avatarBefore'] = before
        return state

    async with async_playwright() as p:
        browser = await p.chromium.launch(args=['--no-sandbox'])

        # ══ ① PC 1440×900 관리자 ═════════════════════════════════════════════
        ctx, pg = await new_page(browser, 'pc', {'width': 1440, 'height': 900}, False)
        title = await pg.title()
        check('PC-1 페이지 로드 — 제목 "지수 통합 관제 상황실"', '지수 통합 관제 상황실' in title, title)
        fs = await pg.evaluate("""() => ({
            admin: document.body.classList.contains('is-jisu-admin'),
            addBtn: !!document.querySelector('#hotspot-outbound .shift-add-btn'),
            openSheet: typeof window.openShiftSheet,
            fakeFb: !!(window.firebase && typeof window.firebase.database === 'function'),
            avatars: document.querySelectorAll('#hotspot-outbound .shift-avatar-item').length,
            over: Math.max(0, Math.round(document.documentElement.scrollWidth - window.innerWidth))
        })""")
        check('PC-2 관리자 화면·(+) 버튼·시트 API·가짜 Firebase 스텁 연결', fs['admin'] and fs['addBtn'] and fs['openSheet'] == 'function' and fs['fakeFb'], fs)
        check('PC-3 초기 OUTBOUND 아바타 1명(김출고)·가로 넘침 0', fs['avatars'] == 1 and fs['over'] == 0, fs)

        # (1) RTDB 실패
        f = await open_and_apply(pg, True)
        check('PC-4 시트 열림·후보 선택 후 적용', f['sheetOpened'] is True, f)
        check('PC-5 RTDB 실패 — 시트 유지·실패 안내 문구', f['sheetOpen'] is True and '저장하지 못했습니다' in f['sheetMsg'], f)
        check('PC-6 RTDB 실패 — 성공 토스트 0·아바타 불변·로컬 캐시 무변경(유령 패스 없음)',
              f['toast'] is None and f['avatarCount'] == f['avatarBefore'] and f['avatarTemp'] == 0 and f['pass'] is None, f)
        check('PC-7 RTDB 실패 — 적용하기 재활성화·fail 경로의 RTDB update 시도 기록 존재', f['applyDisabled'] is False and any('temp_zone_passes' in ' '.join(w.get('keys', [])) for w in f['writes']), f)
        await pg.screenshot(path=os.path.join(OUT, 'posco-m-persist-pc-fail-20261221.png'))

        # (2) 같은 시트에서 RTDB 성공 재시도
        f2 = await open_and_apply(pg, False)
        check('PC-8 RTDB 성공 — 시트 닫힘·감사 토스트 표시',
              f2['sheetOpen'] is False and f2['toast'] is not None and '7777 → 이피치' in (f2['toast'] or ''), f2)
        check('PC-9 RTDB 성공 — 로컬 캐시·아바타(임시 1명) 반영',
              f2['pass'] == {'toZone': 'outbound', 'fromZone': 'pitch', 'mode': 'support', 'active': True} and f2['avatarCount'] == 2 and f2['avatarTemp'] == 1, f2)
        await pg.wait_for_timeout(300)
        await pg.screenshot(path=os.path.join(OUT, 'posco-m-persist-pc-20261221.png'))
        await ctx.close()

        # ══ ② 모바일 412×915 관리자 ═══════════════════════════════════════════
        ctx, pg = await new_page(browser, 'm412', {'width': 412, 'height': 915}, True)
        m = await pg.evaluate("""() => ({
            admin: document.body.classList.contains('is-jisu-admin'),
            over: Math.max(0, Math.round(document.documentElement.scrollWidth - window.innerWidth))
        })""")
        check('M-1 412×915 관리자 화면·가로 넘침 0', m['admin'] and m['over'] == 0, m)

        mf = await open_and_apply(pg, True)
        check('M-2 412 시트 열림·RTDB 실패 — 시트 유지·실패 안내·가로 넘침 0',
              mf['sheetOpened'] is True and mf['sheetOpen'] is True and '저장하지 못했습니다' in mf['sheetMsg'] and mf['over'] == 0, mf)
        check('M-3 412 RTDB 실패 — 유령 패스 0·성공 토스트 0·아바타 불변',
              mf['pass'] is None and mf['toast'] is None and mf['avatarCount'] == mf['avatarBefore'], mf)
        await pg.screenshot(path=os.path.join(OUT, 'posco-m-persist-pc-412-fail-20261221.png'))

        ms = await open_and_apply(pg, False)
        check('M-4 412 RTDB 성공 — 시트 닫힘·로컬 캐시·아바타 반영·가로 넘침 0',
              ms['sheetOpen'] is False and ms['pass'] is not None and ms['pass']['toZone'] == 'outbound' and ms['avatarCount'] == 2 and ms['avatarTemp'] == 1 and ms['over'] == 0, ms)
        await pg.wait_for_timeout(300)
        await pg.screenshot(path=os.path.join(OUT, 'posco-m-persist-pc-412-20261221.png'))
        await ctx.close()

        # ══ ③ 라이브 소스 마커·SHA256 ════════════════════════════════════════
        if LIVE_MODE:
            req = urllib.request.Request(IDX_LIVE + 'index.html?qa=' + str(time.time()), headers={'User-Agent': 'Mozilla/5.0'})
            live_html = urllib.request.urlopen(req, timeout=30).read().decode('utf-8', 'replace')
            local_html = open(os.path.join(ROOT, 'JISU/index.html'), 'r', encoding='utf-8').read()
            markers = {
                'adapterOkFalse': "catch (_) { return Promise.resolve({ ok: false }); }" in live_html,
                'adapterAfterThen': "return Promise.resolve(p).then(function () {" in live_html,
                'callerOkCheck': "if (!out || out.ok !== true) { msg.textContent = saveErrMsg; restoreApply(); return; }" in live_html,
                'localModeOk': "return Promise.resolve(local.ref().update(updates)).then(function () { return { ok: true }; }" in live_html,
            }
            check('L-1 라이브 index.html 수정 마커 4종', all(markers.values()), markers)
            lh = hashlib.sha256(live_html.encode('utf-8')).hexdigest()
            oh = hashlib.sha256(local_html.encode('utf-8')).hexdigest()
            check('L-2 로컬 vs 라이브 JISU/index.html SHA256 일치', lh == oh, {'live': lh, 'local': oh})

        await browser.close()

    ok_n = sum(1 for r in RESULT if r['ok'])
    print('\n===== temp-zone-pass persist QA %s — %d/%d PASS =====' % ('LIVE' if LIVE_MODE else 'LOCAL', ok_n, len(RESULT)))
    print('pageerror:', len([e for e in errors if 'pageerror' in e]), ' · console error:', len([e for e in errors if 'console' in e]))
    print('blocked(external aborted):', len(attempted), ' · blocked console:', len(blocked))
    for e in errors[:20]:
        print('ERROR:', e)
    outj = os.path.join(OUT, 'posco-m-persist-qa-%s-20261221.json' % ('live' if LIVE_MODE else 'local'))
    with open(outj, 'w', encoding='utf-8') as fjson:
        json.dump({'result': RESULT, 'errors': errors, 'blocked': blocked, 'attempted': attempted}, fjson, ensure_ascii=False, indent=1)
    print('saved', outj)
    if ok_n != len(RESULT) or errors:
        sys.exit(1)


if __name__ == '__main__':
    asyncio.run(main())
