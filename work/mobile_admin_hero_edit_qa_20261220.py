# -*- coding: utf-8 -*-
"""POSCO-M 모바일 관리자 히어로 꾸미기 허용 · 데스크탑 잠금 + 헤더 라떼 그라디언트/불투명 웨이브 — 격리 Chromium QA (2026-12-20)

확인 항목
  A. PC 1440×900 관리자(일반 팝업):
     · 히어로 클릭 차단(data-hero-edit=0 · is-hero-locked · cursor default · aria-disabled=true · title 없음 · filechooser 안 열림 · 창 유지)
     · 헤더 상단 따뜻한 베이지·라떼 그라디언트(linear-gradient 180deg #f3ebd3→#f6f0dc) · 웨이브 불투명 크림(#faf7e6) · z-index 웨이브 2 > 히어로 1
     · 히어로 하단이 웨이브 뒤로 들어감(img.b > wave.y) · 스크린샷 픽셀: 헤더 베이지 vs 웨이브/본문 크림 차이(파란 채널 Δ)
  B. 모바일 412×915 관리자 ?zone=inbound(worker-zone-only):
     · 모든 구역(14) 편집 허용 · 클릭 → 갤러리(filechooser) 열림 → 640×400 사진 선택 → 480px 이하 리사이즈 반영
     · localStorage['jisu-zone-hero-photo-v1:inbound:admin:7777'] 저장(공용·레거시 키 쓰기 0) · 새로고침 유지 · 증적 스크린샷
  C. 모바일 412×915 관리자 일반 팝업(no ?zone):
     · 지도에서 14개 구역 창을 열어 모두 히어로 편집 가능(data-hero-edit=1 · 잠김 없음 · cursor pointer · title 있음)
     · OUTBOUND 히어로 클릭 → filechooser → 사진 교체·저장(admin:7777) · 새로고침 후 유지 · 대표 증적 스크린샷
       downloads/posco-m-mobile-admin-hero-edit-20261220.png
  D. 모바일 412×915 작업자(homeZone=inbound, u_inbound_0):
     · INBOUND(본인 구역) 히어로 클릭 → filechooser → 교체·저장(jisu-zone-hero-photo-v1:inbound:u_inbound_0) · 새로고침 유지
     · 임시 이동 OUTBOUND(유효 패스) → 잠김 · 클릭해도 filechooser 안 열림 · 기본 이미지 유지
  E. pageerror 0 · 콘솔 error 0(차단 외부 제외) · 운영 DB 쓰기 0 · 실제 /api/push·ntfy 요청 0(모든 외부 route.abort)

  로컬 검증(기본): https://coarfamily-cyber.github.io/POSCO-M/JISU/ 요청을 로컬 저장소 파일로 대신 응답(격리, 외부 차단).
  라이브 검증: --live 를 붙이면 실제 GitHub Pages 라이브를 연다(외부는 그대로 차단).
    LD_LIBRARY_PATH=/workspace/tmp/libs python3 work/mobile_admin_hero_edit_qa_20261220.py [--live]
"""
import asyncio, json, os, re, sys
from datetime import datetime, timezone, timedelta
from playwright.async_api import async_playwright
from PIL import Image

ROOT = '/workspace/repos/POSCO-M'
LIVE = '--live' in sys.argv
ORIGIN = 'https://coarfamily-cyber.github.io/POSCO-M/JISU/'
OUT = '/workspace/downloads'
os.makedirs(OUT, exist_ok=True)
RESULT = []
PHOTO = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg=='
SAMPLE_PNG = '/workspace/tmp/hero_sample_640x400.png'
DEFAULT_SRC = './assets/inbound-hero-default.webp?v=202612192250'
GRAD = 'linear-gradient(rgb(243, 235, 211) 0%, rgb(246, 240, 220) 100%)'

ZONES = ['outbound', 'inbound', 'pitch', 'packaging', 'packaging-d', 'environment',
         'production-a', 'production-b', 'production-c', 'production-d',
         'production-e', 'production-f', 'production-g', 'production-h']

USERS = {
    'u_inbound_0': {'name': '최입고', 'zone': 'inbound', 'photo': PHOTO, 'status': 'approved', 'at': 1000, 'approvedAt': 1000},
    'u_inbound_1': {'name': '김출고', 'zone': 'inbound', 'photo': '', 'status': 'approved', 'at': 1001, 'approvedAt': 1001},
    'u_outbound_0': {'name': '이출고', 'zone': 'outbound', 'photo': PHOTO, 'status': 'approved', 'at': 1002, 'approvedAt': 1002},
    'u_pitch_0': {'name': '박피치', 'zone': 'pitch', 'photo': '', 'status': 'approved', 'at': 1003, 'approvedAt': 1003},
}


def kst_shift_key():
    kst = datetime.now(timezone(timedelta(hours=9)))
    if kst.hour < 8:
        return (kst - timedelta(days=1)).strftime('%Y-%m-%d') + '_NIGHT'
    return kst.strftime('%Y-%m-%d') + ('_NIGHT' if kst.hour >= 18 else '_DAY')


def init_worker(zone, key):
    return ("try{var d=new Date(Date.now()+9*3600000);sessionStorage.setItem('jisu-auto-excel-asked',d.getUTCFullYear()+'-'+String(d.getUTCMonth()+1).padStart(2,'0')+'-'+String(d.getUTCDate()).padStart(2,'0')+(d.getUTCHours()>=18?'-pm':'-am'));"
            "localStorage.setItem('jisu-auth-users-v1',JSON.stringify(" + json.dumps(USERS, ensure_ascii=False) + "));"
            "localStorage.setItem('jisu-worker-session-v1',JSON.stringify({key:'" + key + "',name:'테스트',zone:'" + zone + "',at:3000,loggedAt:Date.now()}));"
            "localStorage.removeItem('jisu-admin-session-v1');}catch(e){}")


def init_admin():
    return ("try{var d=new Date(Date.now()+9*3600000);sessionStorage.setItem('jisu-auto-excel-asked',d.getUTCFullYear()+'-'+String(d.getUTCMonth()+1).padStart(2,'0')+'-'+String(d.getUTCDate()).padStart(2,'0')+(d.getUTCHours()>=18?'-pm':'-am'));"
            "localStorage.setItem('jisu-auth-users-v1',JSON.stringify(" + json.dumps(USERS, ensure_ascii=False) + "));"
            "localStorage.setItem('jisu-admin-session-v1',JSON.stringify({role:'dev',id:'7777',sid:'qa-hero-admin',device:'desktop',at:1}));"
            "localStorage.setItem('jisu-user','김지수');}catch(e){}")


def check(name, ok, detail=''):
    RESULT.append({'name': name, 'ok': bool(ok), 'detail': str(detail)[:900]})
    print(('OK   ' if ok else 'FAIL ') + name + ((' — ' + str(detail)[:260]) if detail else ''))


MEASURE_JS = r"""(zone) => {
  const r = el => { if (!el) return null; const b = el.getBoundingClientRect(); return {x:+b.x.toFixed(1), y:+b.y.toFixed(1), w:+b.width.toFixed(1), h:+b.height.toFixed(1), r:+b.right.toFixed(1), b:+b.bottom.toFixed(1), cx:+(b.x+b.width/2).toFixed(1), cy:+(b.y+b.height/2).toFixed(1)}; };
  const root = document.getElementById('hotspot-' + zone);
  if (!root) return {missing:true};
  const q = s => root.querySelector(s);
  const head = q('.enscape-header'), img = q('.inb-hero-cat'), btn = q('.inb-hero-btn'), wave = q('.inb-hero-wave'), card = q('.expand-card');
  const cs = el => el ? getComputedStyle(el) : null;
  const hcs = cs(head), bcs = cs(btn), wcs = cs(wave), ccs = cs(img), kcs = cs(card);
  const stops = (() => { const g = document.getElementById('inbHeroWaveGrad'); if (!g) return null; const ss = g.querySelectorAll('stop'); return ss.length ? [...ss].map(s => ({o: s.getAttribute('offset'), c: s.getAttribute('stop-color'), op: s.getAttribute('stop-opacity')})) : null; })();
  return {
    vw: innerWidth, vh: innerHeight, open: root.classList.contains('is-open'),
    head: r(head), card: r(card), img: r(img), btn: r(btn), wave: r(wave),
    headBg: hcs ? hcs.backgroundImage : null, cardBg: kcs ? kcs.backgroundImage : null,
    waveZ: wcs ? wcs.zIndex : null, btnZ: bcs ? bcs.zIndex : null,
    waveStops: stops, imgMask: ccs ? (ccs.maskImage || ccs.webkitMaskImage) : null,
    heroEdit: root.getAttribute('data-hero-edit'), locked: btn ? btn.classList.contains('is-hero-locked') : null,
    cursor: bcs ? bcs.cursor : null, aria: btn ? btn.getAttribute('aria-disabled') : null,
    hasTitle: btn ? btn.hasAttribute('title') : null, heroSrc: img ? img.getAttribute('src') : null,
    heroEditApi: (() => { try { return ZONES_ALL.filter(z => window.canEditZoneHero(z)).length; } catch (_) { return -1; } })(),
  };
}""".replace('ZONES_ALL', json.dumps(ZONES))


def pixel_contrast(png, p_beige, p_cream):
    """Return (beige_rgb, cream_rgb, blue_delta). Coordinates are CSS px (DPR 2 screenshots)."""
    im = Image.open(png).convert('RGB')
    sx = im.size[0] / max(1, int(round(im.size[0] / 2)))  # not used; caller passes device coords
    a = im.getpixel((int(p_beige[0]), int(p_beige[1])))
    b = im.getpixel((int(p_cream[0]), int(p_cream[1])))
    return a, b, (b[2] - a[2])


async def main():
    errors, blocked, attempted = [], [], []
    chooser_events = []

    async def route_handler(route):
        req = route.request
        u = req.url
        if LIVE:
            if u.startswith(ORIGIN):
                await route.continue_()
                return
        else:
            if u.startswith(ORIGIN):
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
        pg.on('filechooser', lambda fc: chooser_events.append((tag, fc)))

    async def kill_pwa(pg):
        try:
            await pg.evaluate("() => { const b = document.getElementById('jisuPwaBanner'); if (b && b.parentNode) b.parentNode.removeChild(b); }")
        except Exception:
            pass

    async def open_zone(pg, z):
        await pg.evaluate("z => { const b = document.querySelector('#mapStage [data-toggle-zone=\"' + z + '\"]'); if (b) b.click(); }", z)
        await pg.wait_for_timeout(650)

    async def close_zone(pg):
        await pg.evaluate("() => { const x = document.querySelector('.hotspot-wrapper.is-open .enscape-close-x'); if (x) x.click(); }")
        await pg.wait_for_timeout(180)

    async def click_chooser(pg, x, y, wait=1500):
        before = len(chooser_events)
        await pg.mouse.click(x, y)
        for _ in range(int(wait / 100)):
            if len(chooser_events) > before:
                return chooser_events[-1][1]
            await pg.wait_for_timeout(100)
        return None

    async def click_no_chooser(pg, x, y, wait=1000):
        before = len(chooser_events)
        await pg.mouse.click(x, y)
        await pg.wait_for_timeout(wait)
        return len(chooser_events) > before

    async def new_page(browser, tag, vp, init, url, mobile=True):
        ctx = await browser.new_context(viewport=vp, device_scale_factor=2 if mobile else 1, is_mobile=mobile, has_touch=mobile)
        pg = await ctx.new_page()
        wire(pg, tag)
        await pg.route(re.compile(r'^https?://'), route_handler)
        if init:
            await pg.add_init_script(init)
        await pg.goto(url, wait_until='load')
        await pg.wait_for_timeout(3600 if vp['width'] >= 1000 else 3200)
        await kill_pwa(pg)
        return ctx, pg

    def geometry_checks(tag, m):
        ok_g = (m['headBg'] == GRAD)
        check(tag + ' · 헤더 상단 따뜻한 베이지·라떼 그라디언트(#f3ebd3→#f6f0dc)', ok_g, m['headBg'])
        st = m['waveStops'] or []
        ok_s = (len(st) == 3 and st[0]['o'] == '0%' and st[0]['op'] == '0.94' and st[1]['o'] == '26%' and st[1]['op'] == '1' and st[2]['o'] == '100%' and st[2]['op'] == '1')
        check(tag + ' · 웨이브 불투명 크림 그라디언트(#faf7e6 · 0.94→1→1)', ok_s, st)
        ok_z = (str(m['waveZ']) == '2' and str(m['btnZ']) == '1')
        check(tag + ' · z-index 웨이브(2) > 히어로(1)', ok_z, {'waveZ': m['waveZ'], 'btnZ': m['btnZ']})
        # 히어로 하단이 웨이브 밴드 안으로 들어가 헤더 overflow:hidden 과 웨이브 뒤에서 잘린다
        ok_cut = bool(m['img'] and m['wave'] and m['img']['b'] > m['wave']['y'] + 8 and m['img']['b'] >= m['head']['b'] - 1)
        check(tag + ' · 히어로 하단이 웨이브 뒤로 들어감(사각 절단선 노출 없음: img.b > wave.y+8 · header bottom 도달)', ok_cut,
              {'img': m['img'], 'wave': m['wave'], 'head': m['head']})

    async def shot_pixels(png, m, tag):
        im = Image.open(png).convert('RGB')
        W, H = im.size
        s = W / m['vw']
        head, wave, card = m['head'], m['wave'], m['card']
        # 헤더: 제목·알약을 피해 헤더 위쪽(상단 6px)에서 안전한 x
        bx = int((head['x'] + head['w'] * 0.62) * s)
        by = int((head['y'] + 6) * s)
        # 웨이브 불투명 크림: 웨이브 밴드 하단 바로 위(헤더 하단 - 3px)
        cx = int((head['x'] + head['w'] * 0.62) * s)
        cy = int((head['b'] - 3) * s)
        # 본문(카드) 크림: 헤더 아래 왼쪽 카드 패딩 안쪽
        dx = int((card['x'] + 6) * s)
        dy = int((head['b'] + 28) * s)
        a = im.getpixel((bx, by)); b = im.getpixel((cx, cy)); c = im.getpixel((dx, min(dy, H - 2)))
        d_ab = b[2] - a[2]
        d_ac = c[2] - a[2]
        ok = d_ab >= 8 and d_ac >= 6 and abs(b[2] - c[2]) <= 12
        check(tag + ' · 스크린샷 픽셀 — 헤더 베이지 vs 웨이브/본문 크림 경계 대비(파란 채널 Δ≥8)',
              ok, {'header': a, 'wave': b, 'body': c, 'd_wave': d_ab, 'd_body': d_ac})

    async with async_playwright() as p:
        browser = await p.chromium.launch(args=['--no-sandbox'])

        # ══ A. PC 1440×900 관리자 — 히어로 클릭 차단 + 헤더 그라디언트/웨이브 ════════════
        ctx, pg = await new_page(browser, 'pc-admin', {'width': 1440, 'height': 900}, init_admin(), ORIGIN, mobile=False)
        for z in ['outbound', 'inbound', 'pitch']:
            await open_zone(pg, z)
            m = await pg.evaluate(MEASURE_JS, z)
            ok_lock = (m['heroEdit'] == '0' and m['locked'] is True and m['cursor'] == 'default' and m['aria'] == 'true' and m['hasTitle'] is False and m['heroEditApi'] == 0)
            check('A-PC1440 관리자 ' + z + ' · 히어로 잠김(data-hero-edit=0 · is-hero-locked · cursor default · aria-disabled · title 없음 · 허용 구역 0)',
                  ok_lock, {'edit': m['heroEdit'], 'locked': m['locked'], 'cursor': m['cursor'], 'aria': m['aria'], 'hasTitle': m['hasTitle'], 'api': m['heroEditApi']})
            opened = await click_no_chooser(pg, m['btn']['cx'], m['btn']['cy'], 900)
            still_open = await pg.evaluate("z => { const r = document.getElementById('hotspot-' + z); return r ? r.classList.contains('is-open') : null; }", z)
            check('A-PC1440 관리자 ' + z + ' · 히어로 클릭 → 갤러리(filechooser) 안 열림 · 창 유지', (not opened) and still_open is True, {'chooser': opened, 'open': still_open})
            geometry_checks('A-PC1440 관리자 ' + z, m)
            if z == 'inbound':
                shot = os.path.join(OUT, 'posco-m-pc-admin-hero-locked-latte-20261220.png')
                await pg.screenshot(path=shot)
                await shot_pixels(shot, m, 'A-PC1440 관리자 ' + z)
            await close_zone(pg)
        await ctx.close()

        # ══ B. 모바일 412×915 관리자 ?zone=inbound — 모든 구역 허용 · 교체·저장·유지 ════
        ctx, pg = await new_page(browser, 'm412-admin-zone', {'width': 412, 'height': 915}, init_admin(), ORIGIN + '?zone=inbound', mobile=True)
        m = await pg.evaluate(MEASURE_JS, 'inbound')
        check('B-412 관리자 ?zone=inbound · 작업자 화면(worker-zone-only) · 관리자 세션 인식',
              m['heroEdit'] == '1' and m['locked'] is False and m['cursor'] == 'pointer' and m['aria'] == 'false' and m['hasTitle'] is True,
              {'edit': m['heroEdit'], 'locked': m['locked'], 'cursor': m['cursor'], 'aria': m['aria'], 'hasTitle': m['hasTitle']})
        check('B-412 관리자 ?zone=inbound · canEditZoneHero 14개 구역 모두 허용', m['heroEditApi'] == 14, {'allowed': m['heroEditApi']})
        geometry_checks('B-412 관리자 ?zone=inbound', m)
        fc = await click_chooser(pg, m['btn']['cx'], m['btn']['cy'], 1500)
        check('B-412 관리자 ?zone=inbound · 히어로 클릭 → 갤러리(filechooser) 열림', fc is not None, {'opened': fc is not None})
        if fc is not None:
            await fc.set_files(SAMPLE_PNG)
            await pg.wait_for_timeout(1800)
        after = await pg.evaluate("""() => {
          const root = document.getElementById('hotspot-inbound');
          const img = root.querySelector('.inb-hero-cat');
          const k = 'jisu-zone-hero-photo-v1:inbound:admin:7777';
          const saved = localStorage.getItem(k) || '';
          return { src: img.getAttribute('src'), srcMatchesSaved: !!saved && img.getAttribute('src') === saved, savedLen: saved.length,
                   savedPrefix: saved.split(',')[0], shared: localStorage.getItem('jisu-zone-hero-photo-v1:inbound'),
                   legacy: localStorage.getItem('jisu-inbound-hero-photo-v1'), keys: Object.keys(localStorage).filter(x => x.indexOf('hero-photo') >= 0) };
        }""")
        check('B-412 관리자 ?zone=inbound · 사진 선택 → 즉시 반영(data:image) · 관리자 키(inbound:admin:7777) 저장',
              after['src'].startswith('data:image/') and after['srcMatchesSaved'] and after['savedLen'] > 100,
              {'srcPrefix': after['src'][:40], 'savedPrefix': after['savedPrefix'], 'savedLen': after['savedLen'], 'keys': after['keys']})
        check('B-412 관리자 ?zone=inbound · 공용 구역 키·INBOUND 레거시 키 쓰기 0', after['shared'] is None and after['legacy'] is None,
              {'shared': after['shared'], 'legacy': after['legacy']})
        dims = await pg.evaluate("""() => new Promise(res => { const s = localStorage.getItem('jisu-zone-hero-photo-v1:inbound:admin:7777') || ''; if (!s) return res(null); const im = new Image(); im.onload = () => res({w: im.naturalWidth, h: im.naturalHeight, kind: s.slice(0, 22)}); im.onerror = () => res({err: true}); im.src = s; })""")
        check('B-412 관리자 ?zone=inbound · 저장 이미지 480px 이하 리사이즈(640×400 → 최대 480)', bool(dims) and not dims.get('err') and max(dims['w'], dims['h']) <= 480 and dims['w'] > 100, dims)
        shot = os.path.join(OUT, 'posco-m-mobile-admin-hero-edit-inbound-20261220.png')
        await pg.screenshot(path=shot)
        check('B-412 관리자 ?zone=inbound · 증적 스크린샷 저장', os.path.getsize(shot) > 10000, shot)
        await shot_pixels(shot, m, 'B-412 관리자 ?zone=inbound')
        await pg.reload(wait_until='load')
        await pg.wait_for_timeout(3200)
        await kill_pwa(pg)
        m2 = await pg.evaluate(MEASURE_JS, 'inbound')
        check('B-412 관리자 ?zone=inbound · 새로고침 후에도 관리자 사진 유지 · 편집 가능 유지',
              m2['heroSrc'].startswith('data:image/') and m2['heroSrc'] == after['src'] and m2['heroEdit'] == '1' and m2['locked'] is False,
              {'srcPrefix': (m2['heroSrc'] or '')[:40], 'edit': m2['heroEdit'], 'locked': m2['locked']})
        await ctx.close()

        # ══ C. 모바일 412×915 관리자 일반 팝업(no ?zone) — 14구역 모두 허용 · 교체·저장·유지 ══
        ctx, pg = await new_page(browser, 'm412-admin-pop', {'width': 412, 'height': 915}, init_admin(), ORIGIN, mobile=True)
        all_ok = True; bad = []
        for z in ZONES:
            await open_zone(pg, z)
            m = await pg.evaluate(MEASURE_JS, z)
            ok_z = (m['heroEdit'] == '1' and m['locked'] is False and m['cursor'] == 'pointer' and m['aria'] == 'false' and m['hasTitle'] is True)
            if not ok_z:
                all_ok = False; bad.append((z, m['heroEdit'], m['locked'], m['cursor']))
            if z == 'inbound':
                geometry_checks('C-412 관리자 팝업 inbound', m)
            await close_zone(pg)
        check('C-412 관리자 팝업 · 14개 구역 모두 히어로 편집 가능(data-hero-edit=1 · 잠김 없음 · cursor pointer · title 있음)', all_ok, bad)
        await open_zone(pg, 'outbound')
        m = await pg.evaluate(MEASURE_JS, 'outbound')
        fc = await click_chooser(pg, m['btn']['cx'], m['btn']['cy'], 1500)
        check('C-412 관리자 팝업 OUTBOUND · 히어로 클릭 → 갤러리(filechooser) 열림', fc is not None, {'opened': fc is not None})
        if fc is not None:
            await fc.set_files(SAMPLE_PNG)
            await pg.wait_for_timeout(1800)
        after2 = await pg.evaluate("""() => {
          const root = document.getElementById('hotspot-outbound');
          const img = root.querySelector('.inb-hero-cat');
          const saved = localStorage.getItem('jisu-zone-hero-photo-v1:outbound:admin:7777') || '';
          return { src: img.getAttribute('src'), match: !!saved && img.getAttribute('src') === saved, len: saved.length, shared: localStorage.getItem('jisu-zone-hero-photo-v1:outbound'),
                   keys: Object.keys(localStorage).filter(x => x.indexOf('hero-photo') >= 0) };
        }""")
        check('C-412 관리자 팝업 OUTBOUND · 사진 교체 즉시 반영 · 관리자 키(outbound:admin:7777) 저장 · 공용 키 쓰기 0',
              after2['src'].startswith('data:image/') and after2['match'] and after2['len'] > 100 and after2['shared'] is None,
              {'srcPrefix': after2['src'][:40], 'len': after2['len'], 'keys': after2['keys']})
        shot_main = os.path.join(OUT, 'posco-m-mobile-admin-hero-edit-20261220.png')
        await pg.screenshot(path=shot_main)
        check('C-412 관리자 팝업 OUTBOUND · 대표 증적 스크린샷 저장', os.path.getsize(shot_main) > 10000, shot_main)
        await shot_pixels(shot_main, m, 'C-412 관리자 팝업 OUTBOUND')
        await pg.reload(wait_until='load')
        await pg.wait_for_timeout(3200)
        await kill_pwa(pg)
        await open_zone(pg, 'outbound')
        m3 = await pg.evaluate(MEASURE_JS, 'outbound')
        check('C-412 관리자 팝업 OUTBOUND · 새로고침 후에도 관리자 사진 유지 · 편집 가능 유지',
              m3['heroSrc'].startswith('data:image/') and m3['heroSrc'] == after2['src'] and m3['heroEdit'] == '1' and m3['locked'] is False,
              {'srcPrefix': (m3['heroSrc'] or '')[:40], 'edit': m3['heroEdit'], 'locked': m3['locked']})
        await ctx.close()

        # ══ D. 모바일 412×915 작업자 homeZone=inbound — INBOUND 허용 / 임시 OUTBOUND 차단 ══
        ctx, pg = await new_page(browser, 'm412-worker-in', {'width': 412, 'height': 915}, init_worker('inbound', 'u_inbound_0'), ORIGIN + '?zone=inbound', mobile=True)
        m = await pg.evaluate(MEASURE_JS, 'inbound')
        check('D-412 작업자(u_inbound_0 · homeZone=inbound) INBOUND · 편집 가능 · 기본 히어로',
              m['heroEdit'] == '1' and m['locked'] is False and m['cursor'] == 'pointer' and m['heroSrc'] == DEFAULT_SRC and m['heroEditApi'] == 1,
              {'edit': m['heroEdit'], 'locked': m['locked'], 'src': (m['heroSrc'] or '')[:60], 'api': m['heroEditApi']})
        fc = await click_chooser(pg, m['btn']['cx'], m['btn']['cy'], 1500)
        check('D-412 작업자 INBOUND · 히어로 클릭 → 갤러리(filechooser) 열림', fc is not None, {'opened': fc is not None})
        if fc is not None:
            await fc.set_files(SAMPLE_PNG)
            await pg.wait_for_timeout(1800)
        after3 = await pg.evaluate("""() => {
          const root = document.getElementById('hotspot-inbound');
          const img = root.querySelector('.inb-hero-cat');
          const saved = localStorage.getItem('jisu-zone-hero-photo-v1:inbound:u_inbound_0') || '';
          return { src: img.getAttribute('src'), match: !!saved && img.getAttribute('src') === saved, len: saved.length,
                   shared: localStorage.getItem('jisu-zone-hero-photo-v1:inbound'), legacy: localStorage.getItem('jisu-inbound-hero-photo-v1') };
        }""")
        check('D-412 작업자 INBOUND · 사진 교체 반영 · 개인 키(inbound:u_inbound_0) 저장 · 공용/레거시 키 쓰기 0',
              after3['src'].startswith('data:image/') and after3['match'] and after3['len'] > 100 and after3['shared'] is None and after3['legacy'] is None,
              {'srcPrefix': after3['src'][:40], 'len': after3['len'], 'shared': after3['shared'], 'legacy': after3['legacy']})
        await pg.reload(wait_until='load')
        await pg.wait_for_timeout(3200)
        await kill_pwa(pg)
        m4 = await pg.evaluate(MEASURE_JS, 'inbound')
        check('D-412 작업자 INBOUND · 새로고침 후 본인 사진 유지 · 편집 가능 유지',
              m4['heroSrc'].startswith('data:image/') and m4['heroSrc'] == after3['src'] and m4['heroEdit'] == '1' and m4['locked'] is False,
              {'srcPrefix': (m4['heroSrc'] or '')[:40], 'edit': m4['heroEdit']})
        await ctx.close()

        sk = kst_shift_key()
        now_ms = int(datetime.now(timezone.utc).timestamp() * 1000)
        pass_obj = {sk: {'u_inbound_0': {'workerKey': 'u_inbound_0', 'fromZone': 'inbound', 'toZone': 'outbound', 'mode': 'support', 'grantedBy': '7777', 'grantedAt': now_ms, 'expiresAt': now_ms + 3600000, 'active': True}}}
        ctx, pg = await new_page(browser, 'm412-worker-temp-out', {'width': 412, 'height': 915},
                                 init_worker('inbound', 'u_inbound_0') + "try{localStorage.setItem('jisu-temp-zone-passes-v1',JSON.stringify(" + json.dumps(pass_obj) + "));}catch(e){}",
                                 ORIGIN + '?zone=outbound', mobile=True)
        m5 = await pg.evaluate(MEASURE_JS, 'outbound')
        chip = await pg.evaluate("() => { const c = document.getElementById('tzSwitchChip'); return c && !c.hidden ? c.textContent.trim() : null; }")
        check('D-412 작업자 임시 이동 OUTBOUND(홈=inbound) · 전환 칩 표시 · 히어로 잠김(data-hero-edit=0 · cursor default · 기준 api 1)',
              chip is not None and '입고' in chip and m5['heroEdit'] == '0' and m5['locked'] is True and m5['cursor'] == 'default' and m5['heroSrc'] == DEFAULT_SRC and m5['heroEditApi'] == 1,
              {'chip': chip, 'edit': m5['heroEdit'], 'locked': m5['locked'], 'cursor': m5['cursor'], 'src': (m5['heroSrc'] or '')[:60], 'api': m5['heroEditApi']})
        opened = await click_no_chooser(pg, m5['btn']['cx'], m5['btn']['cy'], 1200)
        check('D-412 작업자 임시 이동 OUTBOUND · 히어로 클릭 → 갤러리(filechooser) 안 열림 · 기본 이미지 유지', (not opened) and m5['heroSrc'] == DEFAULT_SRC, {'chooser': opened})
        await close_zone(pg)
        await ctx.close()

        await browser.close()

    # 외부 차단 점검 — 운영 DB·푸시·ntfy 로 "나간" 요청 0
    skip_hosts = ('fonts.googleapis.com', 'fonts.gstatic.com', 'wttr.in', 'api.met.no')
    op_attempts = [a for a in attempted if not any(k in a['u'] for k in skip_hosts)]
    push_attempts = [a for a in attempted if any(k in a['u'] for k in ('/api/push', 'ntfy.sh'))]
    db_write_attempts = [a for a in attempted if a['m'] in ('PUT', 'POST', 'PATCH', 'DELETE') and ('firebase' in a['u'] or 'firebasedatabase' in a['u'] or ('jisu' in a['u'].lower() and 'github.io' not in a['u']))]
    check('E-1 pageerror 0 · 콘솔 error 0(차단 외부 제외)', len(errors) == 0, errors[:5])
    check('E-2 운영 DB 쓰기·실제 /api/push·ntfy 요청 0 (모든 외부 route.abort — 서버 도달 없음)', len(push_attempts) == 0 and len(db_write_attempts) == 0,
          {'blocked_total': len(attempted), 'push': push_attempts[:5], 'db_write': db_write_attempts[:5], 'sample_blocked': [a['m'] + ' ' + a['u'][:80] for a in attempted[:8]]})
    outj = '/workspace/tmp/mobile_admin_hero_edit_qa_20261220_result.json'
    with open(outj, 'w', encoding='utf-8') as f:
        json.dump({'live': LIVE, 'result': RESULT, 'errors': errors, 'attempted': attempted[:50]}, f, ensure_ascii=False, indent=1)
    fails = [r for r in RESULT if not r['ok']]
    print('\n== %d checks · %d PASS · %d FAIL ==' % (len(RESULT), len(RESULT) - len(fails), len(fails)))
    print('result json:', outj)
    if fails:
        sys.exit(1)


if __name__ == '__main__':
    if not os.path.isfile(SAMPLE_PNG):
        im = Image.new('RGB', (640, 400), (250, 247, 230))
        from PIL import ImageDraw
        d = ImageDraw.Draw(im)
        for i in range(400):
            d.line([(0, i), (640, i)], fill=(240 - i // 8, 200 - i // 10, 140 + i // 6))
        d.ellipse([200, 80, 440, 320], fill=(255, 255, 255))
        im.save(SAMPLE_PNG)
    asyncio.run(main())
