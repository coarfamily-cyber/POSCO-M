#!/usr/bin/env python3
"""POSCO-M 스텝6 탄성 함몰 효과 (2026-12-22) — 격리 Chromium QA.

· --local : repos/POSCO-M 을 127.0.0.1 로 서빙해 검증
· --live  : https://coarfamily-cyber.github.io/POSCO-M/JISU/ 를 검증
· 같은 출처 페이지 자산 외 모든 요청은 abort — 운영 Firebase·api/push·ntfy 로 나가지 않는다(0건).
· 운영 DB 쓰기 없음: Firebase 가 막혀 있어 리스너는 붙지 않고, window.jisuStep6Fx.trigger 로 로컬 재생만 시킨다.
증적: downloads/posco-m-step6-dent-pc-20261222.png · downloads/posco-m-step6-dent-restored-pc-20261222.png
"""
import functools, http.server, json, os, sys, threading, time
from playwright.sync_api import sync_playwright

os.environ['LD_LIBRARY_PATH'] = ':'.join([
    '/workspace/.tools/sysroot/usr/lib/x86_64-linux-gnu',
    '/workspace/tmp/verify/libs/usr/lib/x86_64-linux-gnu',
    '/workspace/tmp/libs',
    '/workspace/.local/chromedeps/extracted/usr/lib/x86_64-linux-gnu',
])

ROOT = '/workspace'
REPO = f'{ROOT}/repos/POSCO-M'
DL = f'{ROOT}/downloads'
MODE = 'live' if '--live' in sys.argv else 'local'
PORT = 8971
LOCAL = f'http://127.0.0.1:{PORT}/JISU/'
LIVE = 'https://coarfamily-cyber.github.io/POSCO-M/JISU/'
BASE = LIVE if MODE == 'live' else LOCAL
ALLOW_PREFIX = 'https://coarfamily-cyber.github.io/POSCO-M/' if MODE == 'live' else f'http://127.0.0.1:{PORT}/'
SAFARI_UA = 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.4 Safari/605.1.15'

srv = None
if MODE == 'local':
    handler = functools.partial(http.server.SimpleHTTPRequestHandler, directory=REPO)
    handler.log_message = lambda *a, **k: None
    srv = http.server.ThreadingHTTPServer(('127.0.0.1', PORT), handler)
    threading.Thread(target=srv.serve_forever, daemon=True).start()

SEED_JS = """() => {
  try {
    var ls = window.localStorage;
    ls.setItem('jisu-admin-session-v1', JSON.stringify({role:'dev', id:'7777', sid:'dent_qa', device:'pc', at: Date.now()}));
    ls.setItem('jisu-user', '7777');
    ls.setItem('jisu-auth', '1');
    ls.setItem('jisu-map-style', '1');
    ls.setItem('jisu-pwa-install-dismiss-v1', '2026-12-22');
    /* 08/18시 자동 엑셀 확인창이 QA 화면을 가리지 않게 이번 교대는 이미 물어본 것으로 표시 */
    try {
      var p = Object.fromEntries(new Intl.DateTimeFormat('en-CA',{timeZone:'Asia/Seoul',year:'numeric',month:'2-digit',day:'2-digit',hour:'2-digit',hour12:false}).formatToParts(new Date()).map(function(x){return [x.type,x.value];}));
      var hh = Number(p.hour === '24' ? 0 : p.hour);
      var tag = p.year + '-' + p.month + '-' + p.day + (hh >= 18 ? '-pm' : '-am');
      ls.setItem('jisu-auto-excel-shift', tag);
      sessionStorage.setItem('jisu-auto-excel-asked', tag);
    } catch (e2) {}
  } catch (e) {}
}"""

HIDE_GATE = """() => {
  document.documentElement.classList.remove('jg-locked','jg-pending-lock');
  ['jgGate','jgSplashV2','jgAdmin','jgSplash'].forEach(id=>{ const el=document.getElementById(id); if(el) el.style.setProperty('display','none','important'); });
  const s=document.getElementById('jgSplashV2'); if(s) s.remove();
}"""

STATUS_JS = """() => {
  const fx = window.jisuStep6Fx || null;
  const img = document.querySelector('#mapStage > img.map-bg');
  const disp = document.getElementById('step6DentDisp');
  const fImg = document.getElementById('step6DentImg');
  const filter = document.getElementById('step6DentFilter');
  const stage = document.getElementById('mapStage');
  return {
    build: (document.querySelector('meta[name=jisu-build]')||{}).content || null,
    href: location.href,
    mapStyle: window.jisuMapStyle ? window.jisuMapStyle.get() : null,
    hasFx: !!fx,
    dentFilterInStage: stage ? stage.querySelectorAll('#step6DentFilter').length : -1,
    feFloodColor: stage ? (stage.querySelector('#step6DentFilter feFlood')||{getAttribute:()=>null}).getAttribute('flood-color') : null,
    svgCapable: fx ? fx.canUseSvgDentFilter() : null,
    dent: fx ? fx.dentStatus() : null,
    imgFilter: img ? img.style.filter : null,
    imgTransition: img ? img.style.transition : null,
    scale: disp ? disp.getAttribute('scale') : null,
    feImgHref: fImg ? String(fImg.getAttribute('href')||'').slice(0,30) : null,
    feImgW: fImg ? fImg.getAttribute('width') : null,
    feImgX: fImg ? fImg.getAttribute('x') : null,
    filterW: filter ? filter.getAttribute('width') : null,
    blastCanvases: stage ? stage.querySelectorAll(':scope > canvas:not(.weather-fx):not(.step6-dent-fallback)').length : -1,
    fallbackCanvases: stage ? stage.querySelectorAll(':scope > canvas.step6-dent-fallback').length : -1,
    cracks: document.querySelectorAll('#mapStage > .step6-crack,#mapStage > .step6-ghost').length,
    now: Date.now()
  };
}"""

TRIGGER_JS = """() => {
  const el = window.getZoneButtonEl ? window.getZoneButtonEl('recv') : null;
  if (!el) return { ok: false, why: 'no recv button' };
  const ret = window.jisuStep6Fx.trigger(el, 'cel');
  return { ok: true, ret, t: Date.now() };
}"""

results = []
def dent_on(v):
    return 'step6DentFilter' in (v or '') and 'url(' in (v or '')

def check(name, cond, detail=''):
    results.append({'name': name, 'ok': bool(cond), 'detail': detail})
    print(('PASS' if cond else 'FAIL'), name, ('— ' + str(detail)) if detail and not cond else '')

def new_page(browser, vp=None, ua=None):
    kw = dict(viewport=vp or {'width': 1440, 'height': 900}, device_scale_factor=1, service_workers='block')
    if ua:
        kw['user_agent'] = ua
    ctx = browser.new_context(**kw)
    ctx.add_init_script(f"({SEED_JS})();")
    page = ctx.new_page()
    errs, blocked, attempts = [], [], []
    page.on('pageerror', lambda e: errs.append(str(e)[:300]))
    def route(rt):
        u = rt.request.url
        if u.startswith(ALLOW_PREFIX) or u.startswith('data:') or u.startswith('blob:'):
            return rt.continue_()
        if '/api/push' in u or 'ntfy' in u:
            attempts.append(u)
        blocked.append(u.split('/')[2] if '://' in u else u[:40])
        return rt.abort()
    page.route('**/*', route)
    return ctx, page, errs, blocked, attempts

with sync_playwright() as p:
    b = p.chromium.launch(args=['--no-sandbox', '--disable-dev-shm-usage'])

    # ── PC 1440 · 지도 1안 (Chrome 경로 = SVG 필터) ──
    ctx, page, errs, blocked, attempts = new_page(b, {'width': 1440, 'height': 900})
    page.goto(BASE, wait_until='domcontentloaded', timeout=90000)
    page.wait_for_timeout(4200)
    page.evaluate(HIDE_GATE)
    page.wait_for_timeout(300)
    page.evaluate(HIDE_GATE)

    st0 = page.evaluate(STATUS_JS)
    check('로컬/라이브 페이지 로드 · 빌드 확인', st0['hasFx'] and st0['mapStyle'] == '1', st0)
    check('① 지도 1안 #mapStage 안에 #step6DentFilter 1개 존재', st0['dentFilterInStage'] == 1, st0['dentFilterInStage'])
    check('① feFlood flood-color = rgb(128,128,128)', st0['feFloodColor'] == 'rgb(128,128,128)', st0['feFloodColor'])
    check('① Chrome 경로 = SVG 필터(canUseSvgDentFilter true)', st0['svgCapable'] is True, st0['svgCapable'])
    check('① 유휴 상태 — filter 없음·scale 0·캔버스 0', st0['imgFilter'] == '' and st0['scale'] == '0' and st0['blastCanvases'] == 0 and st0['fallbackCanvases'] == 0, st0)
    print('  build=%s url=%s blockedHosts=%s' % (st0['build'], st0['href'], sorted(set(blocked))[:6]))

    tr = page.evaluate(TRIGGER_JS)
    tstart = tr.get('t') or int(time.time() * 1000)
    check('① 트리거(recv, cel) 반환 true', tr.get('ok') and tr.get('ret') is True, tr)
    st1 = page.evaluate(STATUS_JS)
    check('① 트리거 즉시 mapImg.style.filter = url(#step6DentFilter)', dent_on(st1['imgFilter']), st1['imgFilter'])
    check('① 트리거 즉시 feDisplacementMap scale > 0', st1['scale'] is not None and float(st1['scale']) > 0, st1['scale'])
    check('① feImage 변위 맵(data:image/png) 연결·중심 설정', st1['feImgHref'].startswith('data:image/png') and st1['feImgW'] is not None and float(st1['feImgW']) >= 270, (st1['feImgHref'], st1['feImgW'], st1['feImgX']))
    check('① 필터 영역 크기(지도 이미지 크기) 설정 > 0', st1['filterW'] is not None and float(st1['filterW']) > 0, st1['filterW'])
    check('① 트리거 직후 폭발 캔버스 1개 · 폴백 캔버스 0개', st1['blastCanvases'] == 1 and st1['fallbackCanvases'] == 0, (st1['blastCanvases'], st1['fallbackCanvases']))

    # ~450ms — 깊은 함몰 + 폭발 피크 순간 캡처
    page.wait_for_timeout(430)
    st2 = page.evaluate(STATUS_JS)
    print('  ~450ms: scale=%s filter=%s active=%s' % (st2['scale'], st2['imgFilter'], st2['dent']['active'] if st2['dent'] else None))
    check('① ~450ms 깊은 함몰 — scale 큰 값(> 20)', st2['scale'] is not None and float(st2['scale']) > 20, st2['scale'])
    page.screenshot(path=f'{DL}/posco-m-step6-dent-pc-20261222.png')
    st2b = page.evaluate(STATUS_JS)
    check('① 캡처 순간에도 필터 유지(폭발+함몰 동시)', dent_on(st2b['imgFilter']), st2b['imgFilter'])

    # ~3.0s — 폭발 캔버스는 소멸(2.6s)했지만 함몰 원복 중 필터 유지
    wait_ms = max(0, 3000 - (int(time.time() * 1000) - tstart))
    page.wait_for_timeout(wait_ms)
    st3 = page.evaluate(STATUS_JS)
    print('  ~3.0s: scale=%s filter=%s blastCv=%s active=%s' % (st3['scale'], st3['imgFilter'], st3['blastCanvases'], st3['dent']['active'] if st3['dent'] else None))
    check('① 2.6s 뒤 폭발 캔버스 소멸(0개)', st3['blastCanvases'] == 0, st3['blastCanvases'])
    check('① 3.0s 함몰 원복 중 — 필터 유지·scale > 0', dent_on(st3['imgFilter']) and st3['scale'] is not None and float(st3['scale']) > 0, (st3['imgFilter'], st3['scale']))
    page.screenshot(path=f'{DL}/posco-m-step6-dent-restoring-pc-20261222.png')

    # ~4.6s — 4.2s 완전 해제 확인 + 유휴 원복 스크린샷
    wait_ms = max(0, 4650 - (int(time.time() * 1000) - tstart))
    page.wait_for_timeout(wait_ms)
    st4 = page.evaluate(STATUS_JS)
    print('  ~4.65s: scale=%s filter=%s active=%s transition=%s' % (st4['scale'], repr(st4['imgFilter']), st4['dent']['active'] if st4['dent'] else None, repr(st4['imgTransition'])))
    check('① 4.2s 뒤 mapImg.style.filter === \'\' 완전 해제', st4['imgFilter'] == '', repr(st4['imgFilter']))
    check('① 4.2s 뒤 feDisplacementMap scale = 0', st4['scale'] == '0', st4['scale'])
    check('① 4.2s 뒤 활성 함몰 0 · filterOn false · transition 복원', st4['dent']['active'] == 0 and st4['dent']['filterOn'] is False and st4['imgTransition'] == '', st4['dent'])
    check('① 4.2s 뒤 캔버스·균열·잔상 0', st4['blastCanvases'] == 0 and st4['fallbackCanvases'] == 0 and st4['cracks'] == 0, st4)
    page.screenshot(path=f'{DL}/posco-m-step6-dent-restored-pc-20261222.png')

    # 두 스크린샷 픽셀 차이(지도 영역에 함몰·복원 변화가 실제로 그려졌는지)
    try:
        from PIL import Image, ImageChops
        a = Image.open(f'{DL}/posco-m-step6-dent-pc-20261222.png').convert('RGB')
        c = Image.open(f'{DL}/posco-m-step6-dent-restored-pc-20261222.png').convert('RGB')
        diff = ImageChops.difference(a, c)
        bbox = diff.getbbox()
        px = sum(1 for v in diff.resize((360, 225)).getdata() if v != (0, 0, 0))
        check('① 캡처(함몰 순간) vs 원복 스크린샷 차이 존재', bbox is not None and px > 200, {'bbox': bbox, 'diffCells': px})
        print('  screenshot size=%s diffBBox=%s diffCells=%s/81000' % (a.size, bbox, px))
    except Exception as e:
        print('  (PIL diff skipped: %s)' % e)

    # ── 지도 2안 — 미재생 ──
    page.evaluate("() => { localStorage.setItem('jisu-map-style','2'); window.jisuMapStyle.apply(); }")
    page.wait_for_timeout(300)
    st5a = page.evaluate(STATUS_JS)
    tr2 = page.evaluate(TRIGGER_JS)
    page.wait_for_timeout(200)
    st5 = page.evaluate(STATUS_JS)
    check('⑤ 지도 2안 — 전환 확인', st5a['mapStyle'] == '2', st5a['mapStyle'])
    check('⑤ 지도 2안 — 직접 트리거 false(미재생)', tr2.get('ret') is False, tr2)
    check('⑤ 지도 2안 — 필터 없음·scale 0·캔버스 0', st5['imgFilter'] == '' and st5['scale'] == '0' and st5['blastCanvases'] == 0 and st5['fallbackCanvases'] == 0, st5)

    # 2안 → 1안 복귀 후 재생 중 2안 전환 시 즉시 해제
    page.evaluate("() => { localStorage.setItem('jisu-map-style','1'); window.jisuMapStyle.apply(); }")
    page.wait_for_timeout(150)
    tr3 = page.evaluate(TRIGGER_JS)
    page.wait_for_timeout(300)
    st6 = page.evaluate(STATUS_JS)
    check('⑤ 1안 복귀 재생 — 필터·scale > 0', tr3.get('ret') is True and dent_on(st6['imgFilter']) and float(st6['scale'] or 0) > 0, (tr3, st6['imgFilter'], st6['scale']))
    page.evaluate("() => { localStorage.setItem('jisu-map-style','2'); window.jisuMapStyle.apply(); }")
    page.wait_for_timeout(200)
    st7 = page.evaluate(STATUS_JS)
    check('⑤ 재생 중 2안 전환 — 필터 즉시 해제·scale 0', st7['imgFilter'] == '' and st7['scale'] == '0', (st7['imgFilter'], st7['scale']))
    check('PC QA 페이지 오류 0', len(errs) == 0, errs[:3])
    check('운영 api/push·ntfy 시도 0건', len(attempts) == 0, attempts[:3])
    ctx.close()

    # ── Safari UA · Canvas 폴백 ──
    ctx, page, errs, blocked, attempts = new_page(b, {'width': 1440, 'height': 900}, ua=SAFARI_UA)
    page.goto(BASE, wait_until='domcontentloaded', timeout=90000)
    page.wait_for_timeout(4200)
    page.evaluate(HIDE_GATE); page.wait_for_timeout(250); page.evaluate(HIDE_GATE)
    sf0 = page.evaluate(STATUS_JS)
    check('⑥ Safari UA — canUseSvgDentFilter false', sf0['svgCapable'] is False, sf0['svgCapable'])
    trs = page.evaluate(TRIGGER_JS)
    tsf = trs.get('t') or int(time.time() * 1000)
    sfa = page.evaluate(STATUS_JS)
    check('⑥ Safari 폴백 — 트리거 즉시 폴백 캔버스 1개 생성', trs.get('ret') is True and sfa['fallbackCanvases'] == 1, (trs, sfa['fallbackCanvases']))
    check('⑥ Safari 폴백 — SVG 필터는 걸지 않음', sfa['imgFilter'] == '' and sfa['scale'] == '0', (sfa['imgFilter'], sfa['scale']))
    page.wait_for_timeout(500)
    page.screenshot(path=f'{DL}/posco-m-step6-dent-fallback-pc-20261222.png')
    # ~3.0s 폭발 캔버스만 0, 폴백 캔버스 유지
    page.wait_for_timeout(max(0, 3000 - (int(time.time() * 1000) - tsf)))
    sfb = page.evaluate(STATUS_JS)
    check('⑥ Safari 3.0s — 폭발 캔버스 0 · 폴백 함몰 캔버스 유지', sfb['blastCanvases'] == 0 and sfb['fallbackCanvases'] == 1, (sfb['blastCanvases'], sfb['fallbackCanvases']))
    page.wait_for_timeout(max(0, 4700 - (int(time.time() * 1000) - tsf)))
    sfc = page.evaluate(STATUS_JS)
    check('⑥ Safari 4.2s 뒤 — 폴백 캔버스 0·필터 없음·잔상 0', sfc['fallbackCanvases'] == 0 and sfc['blastCanvases'] == 0 and sfc['imgFilter'] == '' and sfc['cracks'] == 0, sfc)
    check('Safari QA 페이지 오류 0', len(errs) == 0, errs[:3])
    check('Safari QA 운영 api/push·ntfy 시도 0건', len(attempts) == 0, attempts[:3])
    ctx.close()

    b.close()

passed = sum(1 for r in results if r['ok'])
print('\n=== %s QA: %d/%d PASS ===' % (MODE.upper(), passed, len(results)))
print('SHOTS: %s/posco-m-step6-dent-pc-20261222.png , %s/posco-m-step6-dent-restored-pc-20261222.png' % (DL, DL))
sys.exit(0 if passed == len(results) else 1)
