# -*- coding: utf-8 -*-
"""POSCO-M 버그 2건·보안 보완 4건 — 격리 Chromium QA (2026-12-21)

확인 항목 (PC 1440×900 · 모바일 412×915)
 ① PC 관리자 — 라이브 페이지 로드·pageerror 0·콘솔 error 0(차단 외부 제외)·가로 넘침 0
    + 수정 코드가 실제 로드됐는지 DOM/소스 마커 확인
 ② PC — jisuParseInputNum '-' 경계값 실동작 · jisuActiveTempPass 공개 · isMobileWorkerContext(PC=false)
 ③ 모바일 412×915 작업자(?zone=outbound) — worker-zone-only · isMobileWorkerContext=true · 가로 넘침 0
    · 임시 구역 패스가 있으면 전환 칩("입고 지원 중 · 바로 이동") 표시
 ④ 외부 요청 전건 route.abort() → 운영 Firebase RTDB 쓰기·실제 /api/push·ntfy 0
 ⑤ 스크린샷: downloads/posco-m-bugfix2-{pc,mobile-412,mobile-412-pass}-20261221.png

  LD_LIBRARY_PATH=/workspace/tmp/libs python3 work/bugfix2_security_qa_20261221.py [--live]
"""
import asyncio, json, os, re, sys, urllib.request, hashlib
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
    'u_out1': {'name': '김출고', 'zone': 'outbound', 'crew': '1조', 'photo': PHOTO, 'status': 'approved', 'at': 1000, 'approvedAt': 1000},
    'u_in1': {'name': '정입고', 'zone': 'inbound', 'crew': '1조', 'photo': PHOTO, 'status': 'approved', 'at': 2000, 'approvedAt': 2000},
    'u_temp': {'name': '대근자', 'zone': 'pitch', 'crew': '2조', 'photo': PHOTO, 'status': 'approved', 'at': 2500, 'approvedAt': 2500}
}

ADMIN_INIT = """
(() => {
  try {
    const d = new Date(Date.now() + 9 * 3600000);
    const p2 = n => String(n).padStart(2, '0');
    const ymd = d.getUTCFullYear() + '-' + p2(d.getUTCMonth() + 1) + '-' + p2(d.getUTCDate());
    const hh = d.getUTCHours();
    const tag = hh >= 18 ? (ymd + '-pm') : (hh >= 8 ? (ymd + '-am') : '');
    if (tag) { localStorage.setItem('jisu-auto-excel-shift', tag); sessionStorage.setItem('jisu-auto-excel-asked', tag); }
    localStorage.setItem('jisu-auth-users-v1', JSON.stringify(__USERS__));
    localStorage.setItem('jisu-admin-session-v1', JSON.stringify({role:'dev', id:'7777', sid:'qa-bugfix2-20261221', device:'desktop', at:Date.now()}));
    localStorage.setItem('jisu-user', '김지수');
    localStorage.removeItem('jisu-temp-zone-passes-v1');
    localStorage.removeItem('jisu-shift-config-v1');
  } catch (e) {}
})();
""".replace('__USERS__', json.dumps(USERS, ensure_ascii=False))

WORKER_INIT = """
(() => {
  try {
    localStorage.setItem('jisu-auth-users-v1', JSON.stringify(__USERS__));
    localStorage.setItem('jisu-worker-session-v1', JSON.stringify({key:'u_out1', name:'김출고', zone:'outbound', at:1000, loggedAt:1000, crew:'1조'}));
    localStorage.removeItem('jisu-admin-session-v1');
    localStorage.removeItem('jisu-temp-zone-passes-v1');
    localStorage.removeItem('jisu-shift-config-v1');
    sessionStorage.setItem('jisu-auto-excel-asked', '2026-12-21-am');
  } catch (e) {}
})();
""".replace('__USERS__', json.dumps(USERS, ensure_ascii=False))

WORKER_PASS_INIT = """
(() => {
  try {
    localStorage.setItem('jisu-auth-users-v1', JSON.stringify(__USERS__));
    localStorage.setItem('jisu-worker-session-v1', JSON.stringify({key:'u_out1', name:'김출고', zone:'outbound', at:1000, loggedAt:1000, crew:'1조'}));
    localStorage.removeItem('jisu-admin-session-v1');
    var now = Date.now();
    var pass = { workerKey:'u_out1', fromZone:'outbound', toZone:'inbound', mode:'support', grantedBy:'JISU', grantedAt: now, expiresAt: now + 3600000, active: true };
    var c = {}; c[__SK__] = { u_out1: pass };
    localStorage.setItem('jisu-temp-zone-passes-v1', JSON.stringify(c));
    localStorage.removeItem('jisu-shift-config-v1');
    sessionStorage.setItem('jisu-auto-excel-asked', '2026-12-21-am');
  } catch (e) {}
})();
""".replace('__USERS__', json.dumps(USERS, ensure_ascii=False)).replace('__SK__', json.dumps(SK))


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

    async def new_page(browser, tag, vp, mobile, init_js, url=None):
        ctx = await browser.new_context(viewport=vp, device_scale_factor=2 if mobile else 1, is_mobile=mobile, has_touch=mobile, accept_downloads=False)
        pg = await ctx.new_page()
        wire_errors(pg, tag)
        await pg.route(re.compile(r'^https?://'), route_handler)
        await pg.add_init_script(init_js)
        await pg.goto(url or IDX, wait_until='load')
        await pg.wait_for_timeout(2600)
        try:
            await pg.evaluate("() => { try{ if (window.jisuConfirmCancelDownload) window.jisuConfirmCancelDownload(); }catch(e){} }")
        except Exception:
            pass
        await kill_pwa(pg)
        await pg.wait_for_timeout(700)
        return ctx, pg

    async with async_playwright() as p:
        browser = await p.chromium.launch(args=['--no-sandbox'])

        # ══ ① PC 1440×900 관리자 ═════════════════════════════════════════════
        ctx, pg = await new_page(browser, 'pc', {'width': 1440, 'height': 900}, False, ADMIN_INIT)
        title = await pg.title()
        check('PC-1 라이브 페이지 로드 — 제목 "지수 통합 관제 상황실"', '지수 통합 관제 상황실' in title, title)
        fs = await pg.evaluate("""() => ({
            parseFn: typeof window.jisuParseInputNum,
            activePass: typeof window.jisuActiveTempPass,
            mwc: typeof window.isMobileWorkerContext,
            mwcVal: (typeof window.isMobileWorkerContext === 'function') ? window.isMobileWorkerContext() : null,
            login: typeof (window.JISU_LOGIN && window.JISU_LOGIN.approveTempZoneRequest),
            db: typeof (window.jisuDb && window.jisuDb.sync),
            toastGlobal: typeof window.toast,
            role: (window.jisuDb && window.jisuDb.sync) ? window.jisuDb.sync.role() : null
        })""")
        check('PC-2 수정 코드 로드 — jisuParseInputNum·jisuActiveTempPass·isMobileWorkerContext·JISU_LOGIN.approveTempZoneRequest',
              fs['parseFn'] == 'function' and fs['activePass'] == 'function' and fs['mwc'] == 'function' and fs['login'] == 'function', fs)
        check('PC-3 전역 toast 없음(보완 ② 전제) — 배치 토스트는 직접 DOM 으로', fs['toastGlobal'] == 'undefined', fs['toastGlobal'])
        check('PC-4 PC 관리자 화면 isMobileWorkerContext()=false (보완 ④)', fs['mwcVal'] is False, fs['mwcVal'])
        pnum = await pg.evaluate("""() => ({
            c1: window.jisuParseInputNum('18,000'), c2: window.jisuParseInputNum('12,5'),
            c3: window.jisuParseInputNum('-'), c4: window.jisuParseInputNum('1-2'),
            c5: window.jisuParseInputNum(','), c6: window.jisuParseInputNum('-5'),
            c7: window.jisuParseInputNum('12,5 TON'), c8: window.jisuParseInputNum('')
        })""")
        check('PC-5 jisuParseInputNum — 18,000→18000 · 12,5→12.5 · "-"→null · "1-2"→null · ","→null · "-5"→-5',
              pnum == {'c1': 18000, 'c2': 12.5, 'c3': None, 'c4': None, 'c5': None, 'c6': -5, 'c7': 12.5, 'c8': None}, pnum)
        ap = await pg.evaluate("() => window.jisuActiveTempPass('nope')")
        check('PC-6 jisuActiveTempPass(없는 작업자)=null · 패스 없을 때 안전', ap is None, ap)
        pc_over = await pg.evaluate("Math.max(0, Math.round(document.documentElement.scrollWidth - window.innerWidth))")
        check('PC-7 PC 가로 넘침 0', pc_over == 0, pc_over)
        await pg.screenshot(path=os.path.join(OUT, 'posco-m-bugfix2-pc-20261221.png'))
        await ctx.close()

        # ══ ② 모바일 412×915 작업자 (?zone=outbound) ═════════════════════════
        ctx, pg = await new_page(browser, 'm412', {'width': 412, 'height': 915}, True, WORKER_INIT, url=IDX + '?zone=outbound')
        m = await pg.evaluate("""() => ({
            workerOnly: document.documentElement.classList.contains('worker-zone-only') || document.body.classList.contains('worker-zone-only'),
            mwc: (typeof window.isMobileWorkerContext === 'function') ? window.isMobileWorkerContext() : null,
            chipHidden: (document.getElementById('tzSwitchChip') || {}).hidden,
            heroSrc: (document.querySelector('#hotspot-outbound .inb-hero-cat') || {}).getAttribute ? document.querySelector('#hotspot-outbound .inb-hero-cat').getAttribute('src') : null,
            over: Math.max(0, Math.round(document.documentElement.scrollWidth - window.innerWidth))
        })""")
        check('M-1 412 작업자 화면(worker-zone-only) 로드', m['workerOnly'] is True, m)
        check('M-2 412 작업자 isMobileWorkerContext()=true', m['mwc'] is True, m['mwc'])
        check('M-3 412 패스 없음 — 전환 칩 숨김', m['chipHidden'] is True, m['chipHidden'])
        check('M-4 412 작업자 화면 가로 넘침 0', m['over'] == 0, m['over'])
        await pg.screenshot(path=os.path.join(OUT, 'posco-m-bugfix2-mobile-412-20261221.png'))
        await ctx.close()

        # ══ ③ 모바일 412×915 작업자 + 활성 임시 구역 패스(outbound→inbound) ══
        ctx, pg = await new_page(browser, 'm412pass', {'width': 412, 'height': 915}, True, WORKER_PASS_INIT, url=IDX + '?zone=outbound')
        mp = await pg.evaluate("""() => {
            const chip = document.getElementById('tzSwitchChip');
            const ap = (typeof window.jisuActiveTempPass === 'function') ? window.jisuActiveTempPass('u_out1') : null;
            return {
                chipHidden: chip ? chip.hidden : null,
                chipText: chip ? (chip.textContent || '').trim() : '',
                chipReturn: chip ? chip.classList.contains('is-return') : null,
                pass: ap ? { toZone: ap.toZone, active: ap.active } : null,
                over: Math.max(0, Math.round(document.documentElement.scrollWidth - window.innerWidth))
            };
        }""")
        check('M-5 412 활성 임시 패스 — jisuActiveTempPass 가 toZone=inbound 돌려준다', mp['pass'] == {'toZone': 'inbound', 'active': True}, mp)
        check('M-6 412 활성 임시 패스 — 홈 화면 전환 칩 "입고 지원 중 · 바로 이동" 표시', mp['chipHidden'] is False and mp['chipReturn'] is False and '입고' in mp['chipText'] and '바로 이동' in mp['chipText'], mp)
        check('M-7 412 활성 패스 화면 가로 넘침 0', mp['over'] == 0, mp['over'])
        await pg.screenshot(path=os.path.join(OUT, 'posco-m-bugfix2-mobile-412-pass-20261221.png'))
        await ctx.close()

        # ══ ④ 라이브 소스 마커(수정본이 실제 라이브에 올라갔는지) ═════════════════
        if LIVE_MODE:
            req = urllib.request.Request(IDX_LIVE + 'index.html?qa=' + str(__import__('time').time()), headers={'User-Agent': 'Mozilla/5.0'})
            live_html = urllib.request.urlopen(req, timeout=30).read().decode('utf-8', 'replace')
            req2 = urllib.request.Request('https://coarfamily-cyber.github.io/POSCO-M/JISU/login-gate.js?qa=' + str(__import__('time').time()), headers={'User-Agent': 'Mozilla/5.0'})
            live_gate = urllib.request.urlopen(req2, timeout=30).read().decode('utf-8', 'replace')
            markers = {
                'tempZonePassForMe': 'function tempZonePassForMe(){' in live_html,
                'jisuActiveTempPass': 'window.jisuActiveTempPass = activeTempPass;' in live_html,
                'warehouseOrigin': 'if (e.origin !== location.origin) return;' in live_html,
                'batchToastDom': 'function batchToastDom(msg,isErr){' in live_html,
                'parseMinus': "s.indexOf('-') >= 0" in live_html,
                'mwcAdmin': "classList.contains('is-jisu-admin')) return false;" in live_html,
                'tempZoneActiveIdx': "updates[root + '/temp_zone_active/worker:' + worker.key] = pass;" in live_html,
                'gateOkCheck': 'if (!res || res.ok !== true) { approveFailed(); return; }' in live_gate,
                'gateApplyLocal': 'function tzPassApplyLocal(updates)' in live_gate
            }
            check('L-1 라이브 index.html 수정 마커 7종', all(v for k, v in markers.items() if k != 'gateOkCheck' and k != 'gateApplyLocal'), markers)
            check('L-2 라이브 login-gate.js 수정 마커 2종', markers['gateOkCheck'] and markers['gateApplyLocal'], markers)
            check('L-3 라이브 SHA256 일치', hashlib.sha256(live_html.encode('utf-8')).hexdigest() == hashlib.sha256(open(os.path.join(ROOT, 'JISU/index.html'), 'rb').read()).hexdigest() and hashlib.sha256(live_gate.encode('utf-8')).hexdigest() == hashlib.sha256(open(os.path.join(ROOT, 'JISU/login-gate.js'), 'rb').read()).hexdigest(), hashlib.sha256(live_html.encode('utf-8')).hexdigest()[:16])

        await browser.close()

    ok_n = sum(1 for r in RESULT if r['ok'])
    print('\n===== bugfix2-security QA %s — %d/%d PASS =====' % ('LIVE' if LIVE_MODE else 'LOCAL', ok_n, len(RESULT)))
    print('pageerror:', len([e for e in errors if 'pageerror' in e]), ' · console error:', len([e for e in errors if 'console' in e]))
    print('blocked(external aborted):', len(attempted), ' · blocked console:', len(blocked))
    for e in errors[:20]:
        print('ERROR:', e)
    outj = os.path.join(OUT, 'posco-m-bugfix2-qa-%s-20261221.json' % ('live' if LIVE_MODE else 'local'))
    with open(outj, 'w', encoding='utf-8') as f:
        json.dump({'result': RESULT, 'errors': errors, 'blocked': blocked, 'attempted': attempted}, f, ensure_ascii=False, indent=1)
    print('saved', outj)
    if ok_n != len(RESULT) or errors:
        sys.exit(1)


if __name__ == '__main__':
    asyncio.run(main())
