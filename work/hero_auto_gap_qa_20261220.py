# -*- coding: utf-8 -*-
"""POSCO-M 헤더 히어로 이미지·제목·(+) 간격 자동 맞춤 — 격리 Chromium QA (2026-12-20)

확인 항목
  A. PC 1440×900 관리자 — 14개 구역 기본 두 강아지: 이미지 실제 오른쪽 끝(알파 경계) ↔ 제목 왼쪽 끝 = 10~22px
     · --inb-hero-end-x == 실측 히어로 오른쪽 끝(±1px) · 기존 PC 알약(✕ 왼쪽 12px·세로 중앙선·top0/bottom10) 유지 · 겹침 0
     · PITCH 좁은 투명 인물 컷아웃 → 간격 10~22px · 제목이 이미지 바로 옆(기존 214px 고정 대비 크게 당겨짐)
     · PACKAGING 불투명 폴라로이드(rotate -3deg) → 회전 외곽 오른쪽 끝 기준 간격 10~22px
  B. 모바일 412×915 관리자 팝업(≤900) — 14개 구역 두 강아지: 제목·알약(2행 1열) 모두 이미지 오른쪽 끝 + 10~22px
     · 알약 x = 제목 x(±1.5px) · ✕(우상단)와 제목·알약 겹침 0 · 인물 컷아웃·폴라로이드도 동일 · 412→360 리사이즈 후에도 유지
  C. 모바일 412×915 작업자 풀스크린(body.worker-zone-only, ?zone=) — 14개 구역 두 강아지: 제목만 이미지 오른쪽 끝 + 10~22px
     · 알약은 기존대로 제목 가로 라인 오른쪽(right:16px · top:11px · 높이 36px · 세로 중심 |cy|≤1.5px) 유지 · 겹침 0
     · INBOUND 좁은 인물 컷아웃 · OUTBOUND 폴라로이드에서도 제목 시작선 자동 · 360×800 top 5px 유지
  D. 동적 교체(모바일 관리자 PITCH): 두 강아지 → 인물 → 폴라로이드로 img.src 변경 시 즉시 재계산 · 간격 유지 · 알약 동행
  E. pageerror 0 · 콘솔 error 0(차단 외부 제외) · 운영 DB 쓰기 0 · 실제 /api/push·ntfy 요청 0(모든 외부 route.abort)

  로컬 검증(기본): https://coarfamily-cyber.github.io/POSCO-M/JISU/ 요청을 로컬 저장소 파일로 대신 응답(격리, 외부 차단).
  라이브 검증: --live 를 붙이면 실제 GitHub Pages 라이브를 연다(외부는 그대로 차단).
    LD_LIBRARY_PATH=/workspace/tmp/libs python3 work/hero_auto_gap_qa_20261220.py [--live]
"""
import asyncio, base64, json, os, re, sys
from datetime import datetime, timezone, timedelta
from playwright.async_api import async_playwright

ROOT = '/workspace/repos/POSCO-M'
LIVE = '--live' in sys.argv
ORIGIN = 'https://coarfamily-cyber.github.io/POSCO-M/JISU/'
OUT = '/workspace/downloads'
ASSETS = '/workspace/tmp/hero_auto_gap'
os.makedirs(OUT, exist_ok=True)
os.makedirs(ASSETS, exist_ok=True)
RESULT = []
PHOTO = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg=='
DEFAULT_SRC = './assets/inbound-hero-default.webp?v=202612192250'
ZONES = ['outbound', 'inbound', 'pitch', 'packaging', 'packaging-d', 'environment',
         'production-a', 'production-b', 'production-c', 'production-d',
         'production-e', 'production-f', 'production-g', 'production-h']
EXPECTED_TITLES = {
    'outbound': 'OUTBOUND', 'inbound': 'INBOUND', 'pitch': 'PITCH', 'packaging': 'PACKAGING · 2', 'packaging-d': 'PACKAGING · 3',
    'environment': 'ENVIRONMENT', 'production-a': 'PRODUCTION A', 'production-b': 'PRODUCTION B', 'production-c': 'PRODUCTION C',
    'production-d': 'PRODUCTION D', 'production-e': 'PRODUCTION E', 'production-f': 'PRODUCTION F', 'production-g': 'PRODUCTION G',
    'production-h': 'PRODUCTION H',
}
NAMES = ['최입고', '김출고', '이피치', '박포장', '한포장', '오환경', '강생산', '윤생산', '정생산', '임생산', '조생산', '신생산', '권생산', '황생산']
USERS = {}
ZONE_WORKER = {}
for i, z in enumerate(ZONES):
    n = {'inbound': 2, 'outbound': 2, 'pitch': 2, 'production-a': 3}.get(z, 1)
    keys = []
    for k in range(n):
        key = 'u_' + z.replace('-', '_') + '_' + str(k)
        USERS[key] = {'name': NAMES[i] if k == 0 else NAMES[(i + k) % len(NAMES)], 'zone': z,
                      'photo': PHOTO if k % 2 == 0 else '', 'status': 'approved', 'at': 1000 + k, 'approvedAt': 1000 + k}
        keys.append(key)
    ZONE_WORKER[z] = keys


def make_images():
    p1 = os.path.join(ASSETS, 'portrait_cutout_480.png')
    p2 = os.path.join(ASSETS, 'polaroid_photo_480.png')
    if not (os.path.isfile(p1) and os.path.isfile(p2)):
        from PIL import Image, ImageDraw
        im = Image.new('RGBA', (480, 480), (0, 0, 0, 0))
        d = ImageDraw.Draw(im)
        d.ellipse([80, 330, 326, 620], fill=(248, 246, 240, 255))
        d.rectangle([185, 280, 255, 370], fill=(232, 190, 160, 255))
        d.ellipse([92, 8, 328, 310], fill=(38, 34, 40, 255))
        d.ellipse([135, 60, 295, 300], fill=(242, 205, 178, 255))
        d.pieslice([100, 10, 326, 250], 180, 345, fill=(38, 34, 40, 255))
        d.ellipse([168, 150, 198, 178], fill=(40, 35, 35, 255))
        d.ellipse([235, 150, 265, 178], fill=(40, 35, 35, 255))
        d.arc([185, 210, 250, 250], 15, 165, fill=(190, 80, 90, 255), width=6)
        d.ellipse([300, 215, 314, 245], fill=(120, 130, 160, 255))
        im.save(p1, optimize=True)
        im2 = Image.new('RGB', (480, 400), (236, 224, 205))
        d2 = ImageDraw.Draw(im2)
        for y in range(400):
            d2.line([(0, y), (480, y)], fill=(232 - y // 14, 214 - y // 18, 190 - y // 22))
        d2.ellipse([140, 70, 340, 270], fill=(58, 46, 40))
        d2.ellipse([175, 105, 305, 235], fill=(206, 162, 118))
        d2.ellipse([205, 150, 228, 173], fill=(40, 34, 30))
        d2.ellipse([252, 150, 275, 173], fill=(40, 34, 30))
        d2.polygon([(240, 185), (225, 208), (255, 208)], fill=(210, 105, 110))
        d2.rectangle([205, 255, 275, 340], fill=(255, 253, 248))
        d2.rectangle([218, 268, 262, 300], fill=(166, 120, 82))
        im2.save(p2, optimize=True)
    du = lambda p: 'data:image/png;base64,' + base64.b64encode(open(p, 'rb').read()).decode()
    return du(p1), du(p2)


PORTRAIT, POLAROID = make_images()


def init_worker(zone, key, extra=''):
    return ("try{var d=new Date(Date.now()+9*3600000);sessionStorage.setItem('jisu-auto-excel-asked',d.getUTCFullYear()+'-'+String(d.getUTCMonth()+1).padStart(2,'0')+'-'+String(d.getUTCDate()).padStart(2,'0')+(d.getUTCHours()>=18?'-pm':'-am'));"
            "localStorage.setItem('jisu-auth-users-v1',JSON.stringify(" + json.dumps(USERS, ensure_ascii=False) + "));"
            "localStorage.setItem('jisu-worker-session-v1',JSON.stringify({key:'" + key + "',name:'테스트',zone:'" + zone + "',at:3000,loggedAt:Date.now()}));"
            "localStorage.removeItem('jisu-admin-session-v1');}catch(e){}" + extra)


def init_admin(extra=''):
    return ("try{var d=new Date(Date.now()+9*3600000);sessionStorage.setItem('jisu-auto-excel-asked',d.getUTCFullYear()+'-'+String(d.getUTCMonth()+1).padStart(2,'0')+'-'+String(d.getUTCDate()).padStart(2,'0')+(d.getUTCHours()>=18?'-pm':'-am'));"
            "localStorage.setItem('jisu-auth-users-v1',JSON.stringify(" + json.dumps(USERS, ensure_ascii=False) + "));"
            "localStorage.setItem('jisu-admin-session-v1',JSON.stringify({role:'dev',id:'7777',sid:'qa-gap-20261220',device:'desktop',at:1}));"
            "localStorage.setItem('jisu-user','김지수');}catch(e){}" + extra)


def init_hero(zone, editor_key, data_url):
    """히어로 저장 키(실제 갤러리 교체와 같은 경로)로 사진 복원"""
    return "try{localStorage.setItem('jisu-zone-hero-photo-v1:%s:%s',%s);}catch(e){}" % (zone, editor_key, json.dumps(data_url))


def check(name, ok, detail=''):
    RESULT.append({'name': name, 'ok': bool(ok), 'detail': str(detail)[:900]})
    print(('OK   ' if ok else 'FAIL ') + name + ((' — ' + str(detail)[:260]) if detail else ''))


def ov(a, b, tol=0.6):
    if not a or not b:
        return False
    return a['x'] < b['r'] - tol and b['x'] < a['r'] - tol and a['y'] < b['b'] - tol and b['y'] < a['b'] - tol


def inside(inner, outer, tol=1.5):
    if not inner or not outer:
        return False
    return inner['x'] >= outer['x'] - tol and inner['r'] <= outer['r'] + tol and inner['y'] >= outer['y'] - tol and inner['b'] <= outer['b'] + tol


MEASURE_JS = r"""(zone) => {
  const r = el => { if (!el) return null; const b = el.getBoundingClientRect(); return {x:+b.x.toFixed(2), y:+b.y.toFixed(2), w:+b.width.toFixed(2), h:+b.height.toFixed(2), r:+b.right.toFixed(2), b:+b.bottom.toFixed(2), cx:+(b.x+b.width/2).toFixed(2), cy:+(b.y+b.height/2).toFixed(2)}; };
  const rt = el => { if (!el) return null; const rg = document.createRange(); rg.selectNodeContents(el); const b = rg.getBoundingClientRect(); return {x:+b.x.toFixed(2), y:+b.y.toFixed(2), w:+b.width.toFixed(2), h:+b.height.toFixed(2), r:+b.right.toFixed(2), b:+b.bottom.toFixed(2), cx:+(b.x+b.width/2).toFixed(2), cy:+(b.y+b.height/2).toFixed(2)}; };
  const root = document.getElementById('hotspot-' + zone);
  if (!root) return {missing:true};
  const q = s => root.querySelector(s);
  const head = q('.enscape-header'), card = q('.expand-card'), pill = q('.shift-avatar-pill'), title = q('.enscape-title');
  const img = q('.inb-hero-cat'), btn = q('.inb-hero-btn'), wave = q('.inb-hero-wave'), cmd = q('.ob-cmd-wrap');
  const closeX = q('.enscape-close-x'), wname = q('.jg-wname');
  const cs = el => el ? getComputedStyle(el) : null;
  const heroKind = btn ? btn.getAttribute('data-hero-kind') : null;
  const cn = btn ? String(btn.className || '') : '';
  const polaroid = cn.indexOf('is-polaroid-hero') >= 0 || heroKind === 'photo';
  let frac = null;
  try {
    const w = img.naturalWidth, h = img.naturalHeight;
    if (w && h) {
      const cv = document.createElement('canvas'); cv.width = w; cv.height = h;
      const cx = cv.getContext('2d', { willReadFrequently: true });
      cx.drawImage(img, 0, 0, w, h);
      const d = cx.getImageData(0, 0, w, h).data;
      let maxX = -1;
      for (let x = w - 1; x >= 0 && maxX < 0; x--) for (let y = 0; y < h; y++) { if (d[(y*w+x)*4+3] >= 24) { maxX = x; break; } }
      frac = maxX < 0 ? 1 : (maxX + 1) / w;
    }
  } catch (e) { frac = null; }
  const hr = r(head), ir = r(img), br = r(btn), tr = r(title), tt = rt(title), pr = r(pill), xr = r(closeX);
  let heroRight = null;
  if (polaroid) heroRight = br ? br.r : null;
  else if (ir) heroRight = ir.x + ir.w * (frac == null ? 1 : frac);
  const hcs = cs(head), pcs = cs(pill), tcs = cs(title), ccs = cs(closeX);
  return {
    vw: innerWidth, open: root.classList.contains('is-open'), missing: false,
    card: r(card), head: hr, img: ir, btn: br, title: tr, titleText: tt, pill: pr, closeX: xr, wave: r(wave), cmd: r(cmd), wname: r(wname),
    titleStr: title ? title.textContent.trim() : null, titleFont: tcs ? tcs.fontSize : null, titleInline: title ? title.style.getPropertyValue('font-size') : null,
    heroKind, polaroid, frac, heroRight, heroRightRel: (heroRight != null && hr) ? +(heroRight - hr.x).toFixed(2) : null,
    gap: (heroRight != null && tt) ? +(tt.x - heroRight).toFixed(2) : null,
    endVar: head ? head.style.getPropertyValue('--inb-hero-end-x').trim() : null,
    padLeft: hcs ? hcs.paddingLeft : null, headDisplay: hcs ? hcs.display : null,
    pillStyle: pcs ? {pos: pcs.position, top: pcs.top, bottom: pcs.bottom, left: pcs.left, right: pcs.right, h: pcs.height, gridCol: pcs.gridColumnStart, gridRow: pcs.gridRowStart, justify: pcs.justifySelf} : null,
    closeStyle: ccs ? {display: ccs.display, w: ccs.width, h: ccs.height} : null,
    closeIsLast: !!(closeX && closeX.parentElement && closeX.parentElement.lastElementChild === closeX),
    heroSrc: img ? img.getAttribute('src') : null,
    wnameStr: wname ? wname.textContent.trim() : null
  };
}"""


async def main():
    errors, blocked, attempted = [], [], []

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

    async def kill_pwa(pg):
        try:
            await pg.evaluate("() => { const b = document.getElementById('jisuPwaBanner'); if (b && b.parentNode) b.parentNode.removeChild(b); }")
        except Exception:
            pass

    async def new_page(browser, tag, vp, init, url, mobile=True):
        ctx = await browser.new_context(viewport=vp, device_scale_factor=2 if mobile else 1, is_mobile=mobile, has_touch=mobile)
        pg = await ctx.new_page()
        wire(pg, tag)
        await pg.route(re.compile(r'^https?://'), route_handler)
        if init:
            await pg.add_init_script(init)
        await pg.goto(url, wait_until='load')
        await pg.wait_for_timeout(3200)
        await kill_pwa(pg)
        return ctx, pg

    async def open_zone(pg, z):
        await pg.evaluate("z => { const b = document.querySelector('#mapStage [data-toggle-zone=\"' + z + '\"]'); if (b) b.click(); }", z)
        await pg.wait_for_timeout(550)

    async def close_zone(pg):
        await pg.evaluate("() => { const x = document.querySelector('.hotspot-wrapper.is-open .enscape-close-x'); if (x) x.click(); }")
        await pg.wait_for_timeout(180)

    def endvar_ok(m, tol=1.5):
        try:
            v = float(str(m['endVar']).replace('px', ''))
            return abs(v - m['heroRightRel']) <= tol
        except Exception:
            return False

    def worker_checks(tag, m, z, width, expect_hero_gap=True):
        out = []
        tt, p, wt, im, bt, cmd, wv, hd = m['titleText'], m['pill'], m['wname'], m['img'], m['btn'], m['cmd'], m['wave'], m['head']
        want_top = '5px' if width <= 360 else '11px'
        probs = []
        if m['pillStyle']['pos'] != 'absolute': probs.append('pos=' + str(m['pillStyle']['pos']))
        if m['pillStyle']['right'] != '16px': probs.append('right=' + str(m['pillStyle']['right']))
        if m['pillStyle']['top'] != want_top: probs.append('top=' + str(m['pillStyle']['top']))
        if m['pillStyle']['h'] != '36px': probs.append('h=' + str(m['pillStyle']['h']))
        out.append((tag + ' 작업자 ' + z + ' · 알약은 기존대로 제목 라인 오른쪽(absolute right 16px · top ' + want_top + ' · h 36px)', not probs, probs))
        out.append((tag + ' 작업자 ' + z + ' · 알약 오른쪽 여백 16px(카드 끝 기준)', abs((hd['r'] - p['r']) - 16) <= 1.0, {'gap': round(hd['r'] - p['r'], 2)}))
        cy = round(p['cy'] - tt['cy'], 2)
        out.append((tag + ' 작업자 ' + z + ' · 알약 세로 중심 = 제목 글자 세로 중심(|cy|<=1.5px)', abs(cy) <= 1.5, {'cy_diff': cy}))
        out.append((tag + ' 작업자 ' + z + ' · 알약이 같은 가로 라인 오른쪽(제목 왼쪽 아님)', p['y'] < tt['b'] and p['b'] > tt['y'] and p['x'] > tt['x'] + 20, {'pill': [p['x'], p['r']], 'title': [tt['x'], tt['r']]}))
        ok4 = (not ov(p, tt)) and (not ov(p, wt)) and (not ov(p, im)) and (not ov(p, bt)) and (not ov(p, cmd)) and inside(p, hd)
        out.append((tag + ' 작업자 ' + z + ' · 알약 겹침 0(제목·작업자명·히어로·금일작업·웨이브) · 헤더 안', ok4, {'pill': p, 'titleText': tt}))
        if expect_hero_gap:
            out.append((tag + ' 작업자 ' + z + ' · 이미지 오른쪽 끝 ↔ 제목 왼쪽 끝 = 10~22px (자동 간격)', m['gap'] is not None and 10 <= m['gap'] <= 22, {'gap': m['gap'], 'heroRightRel': m['heroRightRel'], 'titleXRel': round(tt['x'] - hd['x'], 2)}))
            out.append((tag + ' 작업자 ' + z + ' · --inb-hero-end-x == 실측 히어로 오른쪽 끝(±1.5px)', endvar_ok(m), {'endVar': m['endVar'], 'heroRightRel': m['heroRightRel']}))
            out.append((tag + ' 작업자 ' + z + ' · 패딩 왼쪽 = --inb-hero-end-x + 14px(±1.5px)', (lambda: (lambda v: abs(float(m['padLeft'].replace('px', '')) - (v + 14)) <= 1.5)(float(m['endVar'].replace('px', ''))))() if m['endVar'] else False, {'padLeft': m['padLeft'], 'endVar': m['endVar']}))
        out.append((tag + ' 작업자 ' + z + ' · 제목 문자열', m['titleStr'] == EXPECTED_TITLES[z], {'got': m['titleStr']}))
        return out

    async def main_async(browser):
        # ══ A. PC 1440×900 관리자 ══════════════════════════════════════════════════════
        ctx, pg = await new_page(browser, 'pc-admin', {'width': 1440, 'height': 900}, init_admin(), ORIGIN, mobile=False)
        for z in ZONES:
            await open_zone(pg, z)
            m = await pg.evaluate(MEASURE_JS, z)
            tt, p, cx, hd = m['titleText'], m['pill'], m['closeX'], m['head']
            check('A-PC ' + z + ' · 두 강아지 — 이미지 오른쪽 끝 ↔ 제목 왼쪽 끝 10~22px', m['gap'] is not None and 10 <= m['gap'] <= 22 and m['heroKind'] == 'cutout', {'gap': m['gap'], 'heroRightRel': m['heroRightRel'], 'titleXRel': round(tt['x'] - hd['x'], 2), 'kind': m['heroKind']})
            check('A-PC ' + z + ' · --inb-hero-end-x = 실측 히어로 오른쪽 끝(±1.5px) · 패딩 = 값+14px',
                  endvar_ok(m) and m['endVar'] and abs(float(m['padLeft'].replace('px', '')) - (float(m['endVar'].replace('px', '')) + 14)) <= 1.5,
                  {'endVar': m['endVar'], 'heroRightRel': m['heroRightRel'], 'padLeft': m['padLeft']})
            gap_pill = round(cx['x'] - p['r'], 2)
            cyd = round(p['cy'] - cx['cy'], 2)
            okp = (m['pillStyle']['pos'] == 'absolute' and m['pillStyle']['top'] == '0px' and m['pillStyle']['bottom'] == '10px' and abs(cyd) <= 1.0
                   and 10 <= gap_pill <= 14 and not ov(p, cx) and not ov(p, tt) and not ov(tt, cx) and inside(p, hd) and m['closeIsLast'])
            check('A-PC ' + z + ' · PC 알약 기존 유지(✕ 왼쪽 12px·세로 중앙선·top0/bottom10) · 제목·✕·알약 겹침 0', okp,
                  {'pill': p, 'closeX': cx, 'gap': gap_pill, 'cy_diff': cyd, 'title': tt})
            if z == 'outbound':
                shot = os.path.join(OUT, 'posco-m-auto-gap-dogs-20261220.png')
                await pg.screenshot(path=shot)
                check('A-PC 두 강아지 증적 스크린샷 저장', os.path.getsize(shot) > 10000, shot)
            await close_zone(pg)
        await ctx.close()

        # A-2. PC PITCH — 좁은 투명 인물 컷아웃
        ctx, pg = await new_page(browser, 'pc-portrait', {'width': 1440, 'height': 900}, init_admin(init_hero('pitch', 'admin:7777', PORTRAIT)), ORIGIN, mobile=False)
        await open_zone(pg, 'pitch')
        await pg.wait_for_timeout(400)
        m = await pg.evaluate(MEASURE_JS, 'pitch')
        tt, p, cx, hd = m['titleText'], m['pill'], m['closeX'], m['head']
        check('A2-PC PITCH 인물 컷아웃 · 자동 분류 cutout · 데이터 이미지 복원', m['heroKind'] == 'cutout' and str(m['heroSrc']).startswith('data:image'), {'kind': m['heroKind'], 'src': str(m['heroSrc'])[:40]})
        check('A2-PC PITCH 인물 컷아웃 · 이미지 알파 경계 ↔ 제목 왼쪽 끝 10~22px', m['gap'] is not None and 10 <= m['gap'] <= 22, {'gap': m['gap'], 'frac': m['frac'], 'heroRightRel': m['heroRightRel'], 'titleXRel': round(tt['x'] - hd['x'], 2)})
        check('A2-PC PITCH 인물 컷아웃 · 제목이 이미지 바로 옆으로 당겨짐(기존 214px → 160px 미만)', (tt['x'] - hd['x']) < 160 and (tt['x'] - hd['x']) > 40, {'titleXRel': round(tt['x'] - hd['x'], 2)})
        check('A2-PC PITCH 인물 컷아웃 · ✕·알약 겹침 0 · PC 알약 유지', (not ov(tt, cx)) and (not ov(p, cx)) and (not ov(p, tt)) and m['pillStyle']['top'] == '0px' and inside(p, hd), {'title': tt, 'pill': p, 'closeX': cx})
        shot = os.path.join(OUT, 'posco-m-auto-gap-portrait-20261220.png')
        await pg.screenshot(path=shot)
        check('A2-PC 인물 증적 스크린샷 저장', os.path.getsize(shot) > 10000, shot)
        await ctx.close()

        # A-3. PC PACKAGING — 불투명 폴라로이드
        ctx, pg = await new_page(browser, 'pc-polaroid', {'width': 1440, 'height': 900}, init_admin(init_hero('packaging', 'admin:7777', POLAROID)), ORIGIN, mobile=False)
        await open_zone(pg, 'packaging')
        await pg.wait_for_timeout(400)
        m = await pg.evaluate(MEASURE_JS, 'packaging')
        tt, p, cx, hd = m['titleText'], m['pill'], m['closeX'], m['head']
        check('A3-PC PACKAGING 폴라로이드 · 자동 분류 photo/is-polaroid-hero', m['heroKind'] == 'photo' and m['polaroid'], {'kind': m['heroKind'], 'cls': m['polaroid']})
        check('A3-PC PACKAGING 폴라로이드 · 회전 외곽 오른쪽 끝 ↔ 제목 왼쪽 끝 10~22px', m['gap'] is not None and 10 <= m['gap'] <= 22, {'gap': m['gap'], 'heroRightRel': m['heroRightRel'], 'titleXRel': round(tt['x'] - hd['x'], 2)})
        check('A3-PC PACKAGING 폴라로이드 · 제목이 액자 바로 옆(기존 214px → 160px 미만) · 겹침 0', (tt['x'] - hd['x']) < 160 and (not ov(tt, cx)) and (not ov(p, cx)) and (not ov(p, tt)) and inside(p, hd), {'titleXRel': round(tt['x'] - hd['x'], 2), 'title': tt, 'pill': p})
        shot = os.path.join(OUT, 'posco-m-auto-gap-polaroid-20261220.png')
        await pg.screenshot(path=shot)
        check('A3-PC 폴라로이드 증적 스크린샷 저장', os.path.getsize(shot) > 10000, shot)
        await ctx.close()

        # ══ B. 모바일 412×915 관리자 팝업 ═════════════════════════════════════════════
        ctx, pg = await new_page(browser, 'm412-admin', {'width': 412, 'height': 915}, init_admin(), ORIGIN)
        for z in ZONES:
            await open_zone(pg, z)
            m = await pg.evaluate(MEASURE_JS, z)
            tt, p, cx, hd = m['titleText'], m['pill'], m['closeX'], m['head']
            check('B-412 관리자 ' + z + ' · 두 강아지 — 이미지 오른쪽 끝 ↔ 제목 왼쪽 끝 10~22px', m['gap'] is not None and 10 <= m['gap'] <= 22, {'gap': m['gap'], 'heroRightRel': m['heroRightRel'], 'titleXRel': round(tt['x'] - hd['x'], 2)})
            pill_from_hero = round(p['x'] - m['heroRight'], 2)
            check('B-412 관리자 ' + z + ' · 알약(2행 1열)도 이미지 오른쪽 끝 + 10~22px · 제목과 왼쪽 정렬(±1.5px)',
                  m['pillStyle']['pos'] == 'static' and m['pillStyle']['gridCol'] == '1' and m['pillStyle']['gridRow'] == '2' and 10 <= pill_from_hero <= 22 and abs(p['x'] - tt['x']) <= 1.5 and p['y'] >= tt['b'] - 0.5,
                  {'pill_from_hero': pill_from_hero, 'dx': round(p['x'] - tt['x'], 2), 'pill': [p['x'], p['y']], 'title': [tt['x'], tt['b']]})
            check('B-412 관리자 ' + z + ' · ✕·제목·알약 겹침 0 · 헤더 안 · ✕ 마지막 자식 · ✕ 36px',
                  (not ov(p, tt)) and (not ov(p, cx)) and (not ov(tt, cx)) and inside(p, hd) and m['closeIsLast'] and m['closeStyle']['w'] == '36px' and tt['r'] <= cx['x'] - 0.5,
                  {'titleR': tt['r'], 'closeX': cx['x'], 'pill': p})
            check('B-412 관리자 ' + z + ' · --inb-hero-end-x == 실측 히어로 오른쪽 끝(±1.5px)', endvar_ok(m), {'endVar': m['endVar'], 'heroRightRel': m['heroRightRel']})
            if z == 'inbound':
                shot = os.path.join(OUT, 'posco-m-auto-gap-mobile-dogs-20261220.png')
                await pg.screenshot(path=shot)
                check('B-412 모바일 두 강아지 증적 스크린샷 저장', os.path.getsize(shot) > 10000, shot)
            await close_zone(pg)
        await ctx.close()

        # B-2. 모바일 관리자 PITCH 인물 컷아웃 + 412→360 리사이즈
        ctx, pg = await new_page(browser, 'm412-admin-portrait', {'width': 412, 'height': 915}, init_admin(init_hero('pitch', 'admin:7777', PORTRAIT)), ORIGIN)
        await open_zone(pg, 'pitch')
        await pg.wait_for_timeout(400)
        m = await pg.evaluate(MEASURE_JS, 'pitch')
        tt, p, cx, hd = m['titleText'], m['pill'], m['closeX'], m['head']
        pill_from_hero = round(p['x'] - m['heroRight'], 2)
        check('B2-412 관리자 PITCH 인물 컷아웃 · cutout · 이미지 알파 경계 ↔ 제목 왼쪽 끝 10~22px', m['heroKind'] == 'cutout' and m['gap'] is not None and 10 <= m['gap'] <= 22, {'gap': m['gap'], 'kind': m['heroKind'], 'heroRightRel': m['heroRightRel'], 'titleXRel': round(tt['x'] - hd['x'], 2)})
        check('B2-412 관리자 PITCH 인물 컷아웃 · 알약도 이미지 오른쪽 끝 + 10~22px · 제목과 왼쪽 정렬 · 제목이 기존 168px 자리에서 크게 당겨짐',
              10 <= pill_from_hero <= 22 and abs(p['x'] - tt['x']) <= 1.5 and (tt['x'] - hd['x']) < 140,
              {'pill_from_hero': pill_from_hero, 'dx': round(p['x'] - tt['x'], 2), 'titleXRel': round(tt['x'] - hd['x'], 2), 'gap': m['gap']})
        check('B2-412 관리자 PITCH 인물 컷아웃 · ✕·제목·알약 겹침 0', (not ov(p, tt)) and (not ov(p, cx)) and (not ov(tt, cx)) and tt['r'] <= cx['x'] - 0.5, {'titleR': tt['r'], 'closeX': cx['x']})
        shot = os.path.join(OUT, 'posco-m-auto-gap-mobile-portrait-20261220.png')
        await pg.screenshot(path=shot)
        check('B2-412 모바일 인물 증적 스크린샷 저장', os.path.getsize(shot) > 10000, shot)
        await pg.set_viewport_size({'width': 360, 'height': 800})
        await pg.wait_for_timeout(700)
        m360 = await pg.evaluate(MEASURE_JS, 'pitch')
        tt3, p3, cx3, hd3 = m360['titleText'], m360['pill'], m360['closeX'], m360['head']
        check('B2-360 관리자 PITCH 인물 컷아웃 · 리사이즈 후 재계산 — 간격 10~22px · 알약 정렬 · 겹침 0',
              m360['gap'] is not None and 10 <= m360['gap'] <= 22 and abs(p3['x'] - tt3['x']) <= 1.5 and 10 <= (p3['x'] - m360['heroRight']) <= 22 and (not ov(p3, tt3)) and (not ov(p3, cx3)) and tt3['r'] <= cx3['x'] - 0.5 and endvar_ok(m360, 1.8),
              {'gap': m360['gap'], 'endVar': m360['endVar'], 'heroRightRel': m360['heroRightRel'], 'dx': round(p3['x'] - tt3['x'], 2), 'titleR': tt3['r'], 'closeX': cx3['x']})
        await ctx.close()

        # B-3. 모바일 관리자 PACKAGING 폴라로이드
        ctx, pg = await new_page(browser, 'm412-admin-polaroid', {'width': 412, 'height': 915}, init_admin(init_hero('packaging', 'admin:7777', POLAROID)), ORIGIN)
        await open_zone(pg, 'packaging')
        await pg.wait_for_timeout(400)
        m = await pg.evaluate(MEASURE_JS, 'packaging')
        tt, p, cx, hd = m['titleText'], m['pill'], m['closeX'], m['head']
        pill_from_hero = round(p['x'] - m['heroRight'], 2)
        check('B3-412 관리자 PACKAGING 폴라로이드 · photo/is-polaroid-hero · 회전 외곽 ↔ 제목 10~22px', m['heroKind'] == 'photo' and m['polaroid'] and m['gap'] is not None and 10 <= m['gap'] <= 22, {'gap': m['gap'], 'kind': m['heroKind'], 'heroRightRel': m['heroRightRel'], 'titleXRel': round(tt['x'] - hd['x'], 2)})
        check('B3-412 관리자 PACKAGING 폴라로이드 · 알약도 액자 오른쪽 끝 + 10~22px · 제목과 왼쪽 정렬 · 기존 168px 대비 당겨짐',
              10 <= pill_from_hero <= 22 and abs(p['x'] - tt['x']) <= 1.5 and (tt['x'] - hd['x']) < 150 and (not ov(p, tt)) and (not ov(p, cx)) and (not ov(tt, cx)) and tt['r'] <= cx['x'] - 0.5,
              {'pill_from_hero': pill_from_hero, 'dx': round(p['x'] - tt['x'], 2), 'titleXRel': round(tt['x'] - hd['x'], 2), 'gap': m['gap']})
        shot = os.path.join(OUT, 'posco-m-auto-gap-mobile-polaroid-20261220.png')
        await pg.screenshot(path=shot)
        check('B3-412 모바일 폴라로이드 증적 스크린샷 저장', os.path.getsize(shot) > 10000, shot)
        await ctx.close()

        # ══ C. 모바일 412×915 작업자 풀스크린(?zone=) ══════════════════════════════════
        for z in ZONES:
            ctx, pg = await new_page(browser, 'w412-' + z, {'width': 412, 'height': 915}, init_worker(z, ZONE_WORKER[z][0]), ORIGIN + '?zone=' + z)
            m = await pg.evaluate(MEASURE_JS, z)
            for name, ok, det in worker_checks('C-412', m, z, 412):
                check(name, ok, det if not ok or (isinstance(det, dict) and ('gap' in det)) else '')
            # 긴 제목은 알약 앞 8px 여유 유지용 미세 축소 허용(겹침 0) · 짧은 제목(INBOUND·OUTBOUND·PITCH)은 21px 유지
            fs_px = float(m['titleFont'].replace('px', ''))
            if EXPECTED_TITLES[z] in ('INBOUND', 'OUTBOUND', 'PITCH'):
                check('C-412 작업자 ' + z + ' · 짧은 제목 21px 유지', m['titleFont'] == '21px' and m['titleInline'] in ('', None), {'font': m['titleFont'], 'inline': m['titleInline']})
            else:
                check('C-412 작업자 ' + z + ' · 긴 제목 알약 앞 8px 여유 유지(>=14px · 겹침 0 · 축소 허용)', fs_px >= 14 and not ov(m['pill'], m['titleText']), {'font': m['titleFont'], 'inline': m['titleInline']})
            if z == 'inbound':
                shot = os.path.join(OUT, 'posco-m-auto-gap-worker-mobile-dogs-20261220.png')
                await pg.screenshot(path=shot)
                check('C-412 작업자 INBOUND 두 강아지 증적 스크린샷 저장', os.path.getsize(shot) > 10000, shot)
            await ctx.close()

        # C-2. 작업자 INBOUND — 좁은 인물 컷아웃(개인 키 저장 → 복원)
        ctx, pg = await new_page(browser, 'w412-inb-portrait', {'width': 412, 'height': 915}, init_worker('inbound', 'u_inbound_0', init_hero('inbound', 'u_inbound_0', PORTRAIT)), ORIGIN + '?zone=inbound')
        m = await pg.evaluate(MEASURE_JS, 'inbound')
        tt, p, cx, hd = m['titleText'], m['pill'], m['closeX'], m['head']
        check('C2-412 작업자 INBOUND 인물 컷아웃 · cutout · 이미지 알파 경계 ↔ 제목 10~22px · 제목이 기존 168px 자리에서 크게 당겨짐',
              m['heroKind'] == 'cutout' and m['gap'] is not None and 10 <= m['gap'] <= 22 and (tt['x'] - hd['x']) < 140 and endvar_ok(m),
              {'gap': m['gap'], 'kind': m['heroKind'], 'heroRightRel': m['heroRightRel'], 'titleXRel': round(tt['x'] - hd['x'], 2), 'endVar': m['endVar']})
        for name, ok, det in worker_checks('C2-412', m, 'inbound', 412, expect_hero_gap=False):
            check(name, ok, det if not ok else '')
        shot = os.path.join(OUT, 'posco-m-auto-gap-worker-mobile-20261220.png')
        await pg.screenshot(path=shot)
        check('C2-412 작업자 인물 증적 스크린샷 저장', os.path.getsize(shot) > 10000, shot)
        await ctx.close()

        # C-3. 작업자 OUTBOUND — 폴라로이드
        ctx, pg = await new_page(browser, 'w412-out-polaroid', {'width': 412, 'height': 915}, init_worker('outbound', 'u_outbound_0', init_hero('outbound', 'u_outbound_0', POLAROID)), ORIGIN + '?zone=outbound')
        m = await pg.evaluate(MEASURE_JS, 'outbound')
        tt, p, cx, hd = m['titleText'], m['pill'], m['closeX'], m['head']
        check('C3-412 작업자 OUTBOUND 폴라로이드 · photo/is-polaroid-hero · 회전 외곽 ↔ 제목 10~22px · 제목 당겨짐',
              m['heroKind'] == 'photo' and m['polaroid'] and m['gap'] is not None and 10 <= m['gap'] <= 22 and (tt['x'] - hd['x']) < 150 and endvar_ok(m),
              {'gap': m['gap'], 'kind': m['heroKind'], 'heroRightRel': m['heroRightRel'], 'titleXRel': round(tt['x'] - hd['x'], 2), 'endVar': m['endVar']})
        for name, ok, det in worker_checks('C3-412', m, 'outbound', 412, expect_hero_gap=False):
            check(name, ok, det if not ok else '')
        shot = os.path.join(OUT, 'posco-m-auto-gap-worker-mobile-polaroid-20261220.png')
        await pg.screenshot(path=shot)
        check('C3-412 작업자 폴라로이드 증적 스크린샷 저장', os.path.getsize(shot) > 10000, shot)
        await ctx.close()

        # C-4. 360×800 작업자 INBOUND 두 강아지 — top 5px · 간격 유지
        ctx, pg = await new_page(browser, 'w360-inbound', {'width': 360, 'height': 800}, init_worker('inbound', 'u_inbound_0'), ORIGIN + '?zone=inbound')
        m = await pg.evaluate(MEASURE_JS, 'inbound')
        for name, ok, det in worker_checks('C4-360', m, 'inbound', 360):
            check(name, ok, det if not ok or (isinstance(det, dict) and ('gap' in det)) else '')
        check('C4-360 작업자 INBOUND · 제목 18px 유지', m['titleFont'] == '18px', {'font': m['titleFont']})
        await ctx.close()

        # ══ D. 동적 교체(모바일 관리자 PITCH) — 두 강아지 → 인물 → 폴라로이드 ═══════════
        ctx, pg = await new_page(browser, 'm412-admin-dynamic', {'width': 412, 'height': 915}, init_admin(), ORIGIN)
        await open_zone(pg, 'pitch')
        m0 = await pg.evaluate(MEASURE_JS, 'pitch')
        await pg.evaluate("""(src) => {
          const root = document.getElementById('hotspot-pitch');
          const img = root.querySelector('.inb-hero-cat');
          img.src = src;
        }""", PORTRAIT)
        await pg.wait_for_timeout(1300)
        m1 = await pg.evaluate(MEASURE_JS, 'pitch')
        check('D-1 모바일 관리자 PITCH · 두 강아지 → 인물 컷아웃 교체: 재판별 cutout · 간격 10~22px · 제목·알약 왼쪽으로 동행',
              m1['heroKind'] == 'cutout' and m1['gap'] is not None and 10 <= m1['gap'] <= 22 and abs(m1['pill']['x'] - m1['titleText']['x']) <= 1.5 and m1['titleText']['x'] < m0['titleText']['x'] - 20,
              {'beforeTitleX': m0['titleText']['x'], 'afterTitleX': m1['titleText']['x'], 'gap': m1['gap'], 'kind': m1['heroKind']})
        await pg.evaluate("""(src) => {
          const root = document.getElementById('hotspot-pitch');
          const img = root.querySelector('.inb-hero-cat');
          img.src = src;
        }""", POLAROID)
        await pg.wait_for_timeout(1300)
        m2 = await pg.evaluate(MEASURE_JS, 'pitch')
        check('D-2 모바일 관리자 PITCH · 인물 → 폴라로이드 교체: 재판별 photo · 회전 외곽 ↔ 제목 10~22px · 제목·알약 오른쪽으로 동행 · 겹침 0',
              m2['heroKind'] == 'photo' and m2['polaroid'] and m2['gap'] is not None and 10 <= m2['gap'] <= 22 and abs(m2['pill']['x'] - m2['titleText']['x']) <= 1.5 and m2['titleText']['x'] > m1['titleText']['x'] + 5 and not ov(m2['pill'], m2['closeX']) and m2['titleText']['r'] <= m2['closeX']['x'] - 0.5,
              {'beforeTitleX': m1['titleText']['x'], 'afterTitleX': m2['titleText']['x'], 'gap': m2['gap'], 'kind': m2['heroKind'], 'pillX': m2['pill']['x']})
        await ctx.close()

        await browser.close()

    async with async_playwright() as p:
        browser = await p.chromium.launch(args=['--no-sandbox'])
        await main_async(browser)

    skip_hosts = ('fonts.googleapis.com', 'fonts.gstatic.com', 'wttr.in', 'api.met.no')
    op_attempts = [a for a in attempted if not any(k in a['u'] for k in skip_hosts)]
    push_attempts = [a for a in attempted if any(k in a['u'] for k in ('/api/push', 'ntfy.sh'))]
    db_write_attempts = [a for a in attempted if a['m'] in ('PUT', 'POST', 'PATCH', 'DELETE') and ('firebase' in a['u'] or 'firebasedatabase' in a['u'] or ('jisu' in a['u'].lower() and 'github.io' not in a['u']))]
    check('E-1 pageerror 0 · 콘솔 error 0(차단 외부 제외)', len(errors) == 0, errors[:5])
    check('E-2 운영 DB 쓰기·실제 /api/push·ntfy 요청 0 (모든 외부 route.abort — 서버 도달 없음)', len(push_attempts) == 0 and len(db_write_attempts) == 0,
          {'blocked_total': len(attempted), 'push': push_attempts[:5], 'db_write': db_write_attempts[:5], 'sample_blocked': [a['m'] + ' ' + a['u'][:80] for a in attempted[:8]]})
    outj = '/workspace/tmp/hero_auto_gap_qa_20261220_result%s.json' % ('_live' if LIVE else '')
    with open(outj, 'w', encoding='utf-8') as f:
        json.dump({'live': LIVE, 'result': RESULT, 'errors': errors, 'blocked': blocked[:20], 'attempted': attempted[:50]}, f, ensure_ascii=False, indent=1)
    fails = [r for r in RESULT if not r['ok']]
    print('\n== %d checks · %d PASS · %d FAIL == (live=%s)' % (len(RESULT), len(RESULT) - len(fails), len(fails), LIVE))
    for r in fails[:20]:
        print('FAILED:', r['name'], r['detail'][:200])
    print('result json:', outj)


if __name__ == '__main__':
    asyncio.run(main())
