# -*- coding: utf-8 -*-
"""POSCO-M 헤더 라인·웨이브·작업자 대근 초대 요청 개선 — 격리 Chromium 자가검증 (2026-12-20)

확인 항목 (PC 1440×900 · 모바일 412×915 · 360×800 · 작업자/관리자)
  A. PC 관리자 — OUTBOUND·INBOUND(전 구역 공통 규칙):
     아바타 알약(.shift-avatar-pill)과 ✕(.enscape-close-x)의 세로 중앙선 일치(|cy 차이| <= 1px) · ✕ 왼쪽 간격 10~14px ·
     알약·✕·타이틀 겹침 0 ·
     히어로(.inb-hero-btn/.inb-hero-cat)가 카드 왼쪽·위쪽 모서리에 꼭 붙고(블리드 헤더 0,0) · 아래는 헤더 밖까지 내려가 웨이브 뒤에 숨음 ·
     박스 테두리·그림자·배경 0 · 웨이브 z2 > 히어로 z1 · 하단 마스크 페이드.
  B. 모바일 412 작업자(INBOUND) — 히어로 좌상단 모서리 밀착 · 웨이브 크림이 하단을 덮어 사각 절단선 없음 ·
     일반 사각형 사진(갤러리 업로드)도 border/shadow 없이 하단 페이드 ·
     (+) 버튼 노출(display inline-flex · elementFromPoint 보호).
  C. 모바일 412 작업자(OUTBOUND) — (+) 클릭 → ‘대근·지원 초대 요청’ 바텀시트(대근 요청/지원 요청 · 타 구역 승인 작업자만) →
     선택·전송 → 즉시 패스 발급 0 · temp_zone_requests/{shiftKey}/{reqId} pending(로컬 캐시 + RTDB) ·
     (+) 대기 표시(has-req) · openShiftSheet/grantTempZonePass 가드 유지.
  D. 같은 브라우저 컨텍스트 관리자 창(#jgAdmin) — ‘대근·지원 초대 승인’ 목록에 pending 표시(배지 포함) →
     승인 → grantTempZonePass 로 temp_zone_passes 발급 + 요청 approved · 작업자 페이지 전환 칩 활성화(“입고 지원 중 · 바로 이동”).
  E. pageerror 0 · 콘솔 error 0(차단 외부 제외) · 외부(운영 Firebase·Vercel push·ntfy) 요청 0 (모든 차단 외부는 기록만).
  F. 증적 스크린샷:
     downloads/posco-m-pc-header-aligned-20261220.png
     downloads/posco-m-mobile-hero-wave-20261220.png
     downloads/posco-m-worker-invite-req-20261220.png
     downloads/posco-m-admin-pass-approve-20261220.png

  로컬 검증(기본): https://coarfamily-cyber.github.io/POSCO-M/JISU/ 요청을 로컬 저장소 파일로 대신 응답(격리, 외부 차단).
  라이브 검증: --live 를 붙이면 실제 GitHub Pages 라이브를 연다(외부는 그대로 차단).
    LD_LIBRARY_PATH=/workspace/tmp/libs python3 work/header_wave_worker_invite_qa_20261220.py [--live]
"""
import asyncio, json, os, re, sys
from playwright.async_api import async_playwright

ROOT = '/workspace/repos/POSCO-M'
LIVE = '--live' in sys.argv
ORIGIN = 'https://coarfamily-cyber.github.io/POSCO-M/JISU/'
OUT = '/workspace/downloads'
SAMPLE = '/workspace/tmp/qa_hero_sample.png'
os.makedirs(OUT, exist_ok=True)
RESULT = []
PHOTO = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg=='

USERS = {
    'u_out1': {'name': '김출고', 'zone': 'outbound', 'photo': PHOTO, 'status': 'approved', 'at': 1000, 'approvedAt': 1000},
    'u_out2': {'name': '한출고', 'zone': 'outbound', 'photo': PHOTO, 'status': 'approved', 'at': 1100, 'approvedAt': 1100},
    'u_out3': {'name': '오출고', 'zone': 'outbound', 'photo': PHOTO, 'status': 'approved', 'at': 1200, 'approvedAt': 1200},
    'u_pit1': {'name': '이피치', 'zone': 'pitch', 'photo': PHOTO, 'status': 'approved', 'at': 2000, 'approvedAt': 2000},
    'u_pit2': {'name': '박피치', 'zone': 'pitch', 'photo': '', 'status': 'approved', 'at': 2100, 'approvedAt': 2100},
    'u_inb1': {'name': '최입고', 'zone': 'inbound', 'photo': PHOTO, 'status': 'approved', 'at': 3000, 'approvedAt': 3000},
    'u_pend': {'name': '대기자', 'zone': 'environment', 'photo': PHOTO, 'status': 'pending', 'at': 4000},
}

ADMIN_INIT = "try{var d=new Date(Date.now()+9*3600000);sessionStorage.setItem('jisu-auto-excel-asked',d.getUTCFullYear()+'-'+String(d.getUTCMonth()+1).padStart(2,'0')+'-'+String(d.getUTCDate()).padStart(2,'0')+(d.getUTCHours()>=18?'-pm':'-am'));localStorage.setItem('jisu-auth-users-v1',JSON.stringify(__U__));localStorage.setItem('jisu-admin-session-v1',JSON.stringify({role:'dev',id:'7777',sid:'qa-20261220',device:'desktop',at:1}));localStorage.setItem('jisu-user','김지수');}catch(e){}".replace('__U__', json.dumps(USERS, ensure_ascii=False))
WORKER_OUT_INIT = "try{var d=new Date(Date.now()+9*3600000);sessionStorage.setItem('jisu-auto-excel-asked',d.getUTCFullYear()+'-'+String(d.getUTCMonth()+1).padStart(2,'0')+'-'+String(d.getUTCDate()).padStart(2,'0')+(d.getUTCHours()>=18?'-pm':'-am'));localStorage.setItem('jisu-auth-users-v1',JSON.stringify(__U__));localStorage.setItem('jisu-worker-session-v1',JSON.stringify({key:'u_out1',name:'김출고',zone:'outbound',at:1000,loggedAt:Date.now()}));localStorage.removeItem('jisu-admin-session-v1');}catch(e){}".replace('__U__', json.dumps(USERS, ensure_ascii=False))
WORKER_PIT_INIT = "try{var d=new Date(Date.now()+9*3600000);sessionStorage.setItem('jisu-auto-excel-asked',d.getUTCFullYear()+'-'+String(d.getUTCMonth()+1).padStart(2,'0')+'-'+String(d.getUTCDate()).padStart(2,'0')+(d.getUTCHours()>=18?'-pm':'-am'));localStorage.setItem('jisu-auth-users-v1',JSON.stringify(__U__));localStorage.setItem('jisu-worker-session-v1',JSON.stringify({key:'u_pit1',name:'이피치',zone:'pitch',at:2000,loggedAt:Date.now()}));localStorage.removeItem('jisu-admin-session-v1');}catch(e){}".replace('__U__', json.dumps(USERS, ensure_ascii=False))
WORKER_INB_INIT = "try{var d=new Date(Date.now()+9*3600000);sessionStorage.setItem('jisu-auto-excel-asked',d.getUTCFullYear()+'-'+String(d.getUTCMonth()+1).padStart(2,'0')+'-'+String(d.getUTCDate()).padStart(2,'0')+(d.getUTCHours()>=18?'-pm':'-am'));localStorage.setItem('jisu-auth-users-v1',JSON.stringify(__U__));localStorage.setItem('jisu-worker-session-v1',JSON.stringify({key:'u_inb1',name:'최입고',zone:'inbound',at:3000,loggedAt:Date.now()}));localStorage.removeItem('jisu-admin-session-v1');}catch(e){}".replace('__U__', json.dumps(USERS, ensure_ascii=False))


def check(name, ok, detail=''):
    RESULT.append({'name': name, 'ok': bool(ok), 'detail': str(detail)[:800]})
    print(('OK   ' if ok else 'FAIL ') + name + ((' — ' + str(detail)[:300]) if detail else ''))


MEASURE_JS = r"""(zone) => {
  const r = el => { if (!el) return null; const b = el.getBoundingClientRect(); return {x:+b.x.toFixed(2), y:+b.y.toFixed(2), w:+b.width.toFixed(2), h:+b.height.toFixed(2), r:+b.right.toFixed(2), b:+b.bottom.toFixed(2), cx:+(b.x+b.width/2).toFixed(2), cy:+(b.y+b.height/2).toFixed(2)}; };
  const root = document.getElementById('hotspot-' + zone);
  if (!root) return {missing:true};
  const head = root.querySelector('.enscape-header'), card = root.querySelector('.expand-card');
  const img = root.querySelector('.inb-hero-cat'), btn = root.querySelector('.inb-hero-btn'), wave = root.querySelector('.inb-hero-wave');
  const closeX = root.querySelector('.enscape-close-x'), pill = root.querySelector('.shift-avatar-pill'), add = root.querySelector('.shift-add-btn');
  const title = root.querySelector('.enscape-title');
  let titleText = null;
  if (title && title.firstChild) { const rg = document.createRange(); rg.selectNodeContents(title); titleText = r(rg); }
  const cs = el => el ? getComputedStyle(el) : null;
  const hit = el => { if (!el) return null; const b = el.getBoundingClientRect(); if (!b.width || !b.height) return null; const e = document.elementFromPoint(b.x + b.width/2, b.y + b.height/2); return e ? {tag: e.tagName, id: e.id, inside: !!(el === e || el.contains(e) || e.contains(el)), cls: String(e.className && e.className.baseVal !== undefined ? e.className.baseVal : e.className)} : null; };
  const ics = cs(img), bcs = cs(btn), wcs = cs(wave), hcs = cs(head), ccs = cs(closeX), pcs = cs(pill), acs = cs(add);
  return {
    vw: innerWidth, vh: innerHeight, open: root.classList.contains('is-open'),
    card: r(card), head: r(head), img: r(img), btn: r(btn), wave: r(wave), closeX: r(closeX), pill: r(pill), add: r(add), title: r(title), titleText: titleText,
    heroStyle: bcs ? {pos: bcs.position, z: bcs.zIndex, bg: bcs.backgroundColor, border: bcs.borderTopWidth, radius: bcs.borderRadius, shadow: bcs.boxShadow} : null,
    imgStyle: ics ? {bg: ics.backgroundColor, border: ics.borderTopWidth, radius: ics.borderRadius, shadow: ics.boxShadow, mask: ics.webkitMaskImage || ics.maskImage, objectFit: ics.objectFit, h: ics.height} : null,
    waveStyle: wcs ? {z: wcs.zIndex, pe: wcs.pointerEvents, h: wcs.height, display: wcs.display} : null,
    headStyle: hcs ? {overflow: hcs.overflow, padL: hcs.paddingLeft, padR: hcs.paddingRight, padB: hcs.paddingBottom, minH: hcs.minHeight, radius: hcs.borderRadius} : null,
    closeStyle: ccs ? {display: ccs.display, w: ccs.width, h: ccs.height} : null,
    pillStyle: pcs ? {pos: pcs.position, z: pcs.zIndex, top: pcs.top, bottom: pcs.bottom, right: pcs.right, margin: pcs.marginTop + ' ' + pcs.marginRight} : null,
    addStyle: acs ? {display: acs.display, pe: acs.pointerEvents, vis: acs.visibility} : null, addHidden: add ? add.hidden : null, addDisabled: add ? add.disabled : null,
    addHasReq: add ? add.classList.contains('has-req') : null,
    avCount: root.querySelectorAll('.shift-avatar-item').length, avTemp: root.querySelectorAll('.shift-avatar-item.is-temp').length,
    hitClose: hit(closeX), hitAdd: hit(add),
    heroHit: (() => { if (!btn) return null; const b = btn.getBoundingClientRect(); const e = document.elementFromPoint(b.x + b.width*0.5, b.y + b.height*0.55); return e ? {tag: e.tagName, inside: btn === e || btn.contains(e)} : null; })(),
    closeIsLast: !!(closeX && closeX.parentElement && closeX.parentElement.lastElementChild === closeX),
    titleStr: title ? title.textContent.trim() : null
  };
}"""


def overlap(a, b):
    if not a or not b:
        return False
    return a['x'] < b['r'] - 0.5 and b['x'] < a['r'] - 0.5 and a['y'] < b['b'] - 0.5 and b['y'] < a['b'] - 0.5


def inside(inner, outer, tol=1.5):
    if not inner or not outer:
        return False
    return inner['x'] >= outer['x'] - tol and inner['r'] <= outer['r'] + tol and inner['y'] >= outer['y'] - tol and inner['b'] <= outer['b'] + tol


def kst_shift_key_now():
    import datetime
    kst = datetime.datetime.utcnow() + datetime.timedelta(hours=9)
    if kst.hour < 8:
        d = (kst - datetime.timedelta(days=1)).strftime('%Y-%m-%d')
        return d + '_NIGHT'
    return kst.strftime('%Y-%m-%d') + ('_NIGHT' if kst.hour >= 18 else '_DAY')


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

    def wire_errors(pg, tag):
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

    async with async_playwright() as p:
        browser = await p.chromium.launch(args=['--no-sandbox'])

        # ══ A. PC 관리자 1440×900 — 알약/✕ 중앙선 · 간격 · 히어로 좌상단 밀착 ══════════
        ctx = await browser.new_context(viewport={'width': 1440, 'height': 900}, device_scale_factor=1)
        pg = await ctx.new_page()
        wire_errors(pg, 'pc-admin')
        await pg.route(re.compile(r'^https?://'), route_handler)
        await pg.add_init_script(ADMIN_INIT)
        await pg.goto(ORIGIN, wait_until='load')
        await pg.wait_for_timeout(3400)
        await kill_pwa(pg)
        for z in ['outbound', 'inbound', 'pitch', 'production-a']:
            await pg.evaluate("z => { const b = document.querySelector('#mapStage [data-toggle-zone=\"' + z + '\"]'); if (b) b.click(); }", z)
            await pg.wait_for_timeout(650)
            m = await pg.evaluate(MEASURE_JS, z)
            pre = 'A-PC-' + z
            check(pre + '1 창 열림 · ✕ 32px · 헤더 블리드(카드 모서리 = 헤더 상자)',
                  m.get('open') and m['closeStyle']['w'] == '32px' and m['closeStyle']['display'] != 'none'
                  and abs(m['head']['x'] - (m['card']['x'] + 1)) <= 1.5 and abs(m['head']['w'] - (m['card']['w'] - 2)) <= 2
                  and abs(m['head']['y'] - (m['card']['y'] + 1)) <= 1.5,
                  {'card': m['card'], 'head': m['head'], 'close': m['closeStyle']})
            check(pre + '2 알약–✕ 세로 중앙선 일치(|cy 차|<=1px) · 간격 10~14px · 겹침 0',
                  m['pill'] and m['closeX'] and abs(m['pill']['cy'] - m['closeX']['cy']) <= 1.0
                  and 10 <= (m['closeX']['x'] - m['pill']['r']) <= 14
                  and not overlap(m['pill'], m['closeX']) and not overlap(m['titleText'], m['pill']) and not overlap(m['titleText'], m['closeX']),
                  {'pill': m['pill'], 'closeX': m['closeX'], 'gap': round(m['closeX']['x'] - m['pill']['r'], 2), 'title': m['titleText']})
            check(pre + '3 타이틀·알약·✕ 모두 헤더 안 · ✕ 마지막 자식 · 클릭 보호(elementFromPoint)',
                  inside(m['pill'], m['head']) and inside(m['closeX'], m['head']) and m['closeIsLast']
                  and m['hitClose'] and m['hitClose']['inside'] and m['hitAdd'] and m['hitAdd']['inside'] and m['heroHit'] and m['heroHit']['inside']
                  and m['addStyle']['display'] != 'none' and m['addHidden'] is False,
                  {'hitClose': m['hitClose'], 'hitAdd': m['hitAdd'], 'heroHit': m['heroHit']})
            check(pre + '4 히어로 좌상단 밀착(카드 모서리 0,0) · 박스 테두리/그림자/배경 0 · 아래는 헤더 밖까지 내려가 웨이브 뒤로',
                  abs(m['btn']['x'] - m['head']['x']) <= 1.0 and abs(m['btn']['y'] - m['head']['y']) <= 1.0
                  and m['btn']['b'] > m['head']['b'] + 4 and m['wave']['b'] >= m['head']['b'] - 1
                  and m['heroStyle']['bg'] == 'rgba(0, 0, 0, 0)' and m['heroStyle']['border'] == '0px' and m['heroStyle']['shadow'] == 'none'
                  and m['imgStyle']['bg'] == 'rgba(0, 0, 0, 0)' and m['imgStyle']['border'] == '0px' and m['imgStyle']['shadow'] == 'none'
                  and m['imgStyle']['mask'] not in ('none', '') and 'linear-gradient' in m['imgStyle']['mask']
                  and m['waveStyle']['z'] == '2' and m['heroStyle']['z'] == '1',
                  {'btn': m['btn'], 'head': m['head'], 'wave': m['wave'], 'hs': m['heroStyle'], 'is': m['imgStyle']})
            check(pre + '5 타이틀이 히어로 오른쪽에서 시작 · 히어로와 겹침 0',
                  m['titleText'] and m['titleText']['x'] >= m['btn']['r'] - 1.5, {'title': m['titleText'], 'btn': m['btn']})
            if z in ('outbound', 'inbound'):
                shot = os.path.join(OUT, 'posco-m-pc-header-aligned-20261220.png' if z == 'outbound' else 'posco-m-pc-header-aligned-inbound-20261220.png')
                await pg.screenshot(path=shot)
                check(pre + '6 증적 스크린샷 저장', os.path.getsize(shot) > 10000, shot)
            await pg.evaluate("() => { const x = document.querySelector('.hotspot-wrapper.is-open .enscape-close-x'); if (x) x.click(); }")
            await pg.wait_for_timeout(250)
        await ctx.close()

        # ══ B. 모바일 412 작업자 INBOUND — 히어로 웨이브 + (+) 노출 ══════════════════
        ctx = await browser.new_context(viewport={'width': 412, 'height': 915}, device_scale_factor=2, is_mobile=True, has_touch=True)
        pg = await ctx.new_page()
        wire_errors(pg, 'm412-inb')
        await pg.route(re.compile(r'^https?://'), route_handler)
        await pg.add_init_script(WORKER_INB_INIT)
        await pg.goto(ORIGIN + '?zone=inbound', wait_until='load')
        await pg.wait_for_timeout(3400)
        await kill_pwa(pg)
        m = await pg.evaluate(MEASURE_JS, 'inbound')
        check('B-412-INB 1 작업자 화면 · ✕ 숨김 · 헤더가 화면 왼쪽·위 모서리까지 블리드',
              m.get('open') and m['closeStyle']['display'] == 'none' and abs(m['head']['x']) <= 1.5 and abs(m['head']['y']) <= 1.5 and abs(m['head']['w'] - 412) <= 2,
              {'head': m['head'], 'close': m['closeStyle']})
        check('B-412-INB 2 히어로 화면 좌상단(0,0) 밀착 · 108px · 아래는 헤더 밖까지 내려가 웨이브 뒤로 · 박스 테두리/그림자 0',
              abs(m['btn']['x']) <= 1.0 and abs(m['btn']['y']) <= 1.0 and abs(m['btn']['h'] - 108) <= 1.0
              and m['btn']['b'] > m['head']['b'] + 4 and m['waveStyle']['z'] == '2' and m['heroStyle']['z'] == '1'
              and m['heroStyle']['bg'] == 'rgba(0, 0, 0, 0)' and m['heroStyle']['border'] == '0px' and m['imgStyle']['shadow'] == 'none'
              and 'linear-gradient' in m['imgStyle']['mask'],
              {'btn': m['btn'], 'head': m['head'], 'wave': m['wave'], 'mask': m['imgStyle']['mask']})
        check('B-412-INB 3 (＋) 노출 · 오른쪽 끝 정렬 · 타이틀/알약 겹침 0 · 클릭 보호',
              m['addStyle']['display'] in ('flex', 'inline-flex') and m['addHidden'] is False and m['addDisabled'] is False
              and abs(m['pill']['r'] - (m['head']['r'] - 4)) <= 1.5 and not overlap(m['titleText'], m['pill'])
              and m['hitAdd'] and m['hitAdd']['inside'],
              {'pill': m['pill'], 'head': m['head'], 'title': m['titleText'], 'add': m['addStyle'], 'hit': m['hitAdd']})
        shot = os.path.join(OUT, 'posco-m-mobile-hero-wave-20261220.png')
        await pg.screenshot(path=shot)
        check('B-412-INB 4 증적 스크린샷 저장(히어로 웨이브)', os.path.getsize(shot) > 10000, shot)
        # 일반 사각형 사진 업로드 — 같은 좌상단 밀착 · border/shadow 0 · 하단 페이드 유지
        if os.path.isfile(SAMPLE):
            await pg.set_input_files('#inbHeroFileInput', SAMPLE)
            await pg.wait_for_timeout(900)
            up = await pg.evaluate("""() => { const root = document.getElementById('hotspot-inbound'); const img = root.querySelector('.inb-hero-cat'); const b = img.getBoundingClientRect(); const cs = getComputedStyle(img); return {src:(img.getAttribute('src')||'').slice(0,24), x:b.x, y:b.y, w:b.width, h:b.height, bottom:b.bottom, headBottom:root.querySelector('.enscape-header').getBoundingClientRect().bottom, border:cs.borderTopWidth, shadow:cs.boxShadow, bg:cs.backgroundColor, mask:cs.webkitMaskImage||cs.maskImage, fit:cs.objectFit, stored:!!localStorage.getItem('jisu-zone-hero-photo-v1:inbound')}; }""")
            check('B-412-INB 5 사각형 갤러리 사진도 border/shadow 없이 좌상단 밀착·하단 페이드(마스크) · 헤더 아래로 내려감',
                  (up['src'] or '').startswith('data:image/') and up['border'] == '0px' and up['shadow'] == 'none' and up['bg'] == 'rgba(0, 0, 0, 0)'
                  and 'linear-gradient' in up['mask'] and up['bottom'] > up['headBottom'] + 4 and up['x'] <= 1.0 and up['y'] <= 1.0 and up['stored'],
                  up)
            shotu = os.path.join(OUT, 'posco-m-mobile-hero-wave-upload-20261220.png')
            await pg.screenshot(path=shotu)
            await pg.evaluate("() => { try { localStorage.removeItem('jisu-zone-hero-photo-v1:inbound'); } catch (e) {} }")
        await ctx.close()

        # ══ C+D. 모바일 412 작업자 OUTBOUND → 초대 요청 → 같은 컨텍스트 관리자 창 승인 ══
        ctx = await browser.new_context(viewport={'width': 412, 'height': 915}, device_scale_factor=2, is_mobile=True, has_touch=True)
        pgW = await ctx.new_page()
        wire_errors(pgW, 'm412-worker')
        await pgW.route(re.compile(r'^https?://'), route_handler)
        await pgW.add_init_script(WORKER_OUT_INIT)
        await pgW.goto(ORIGIN + '?zone=outbound', wait_until='load')
        await pgW.wait_for_timeout(3400)
        await kill_pwa(pgW)
        mw = await pgW.evaluate(MEASURE_JS, 'outbound')
        check('C-412 1 작업자 화면 (＋) 노출(display flex/inline-flex·hidden false·disabled false) · elementFromPoint 보호 · 스택은 읽기 전용 모양',
              mw.get('open') and mw['addStyle']['display'] in ('flex', 'inline-flex') and mw['addHidden'] is False and mw['addDisabled'] is False
              and mw['hitAdd'] and mw['hitAdd']['inside'] and mw['avCount'] == 3,
              {'add': mw['addStyle'], 'hit': mw['hitAdd'], 'pill': mw['pill'], 'av': mw['avCount']})
        # (+) 클릭 → 초대 요청 시트
        await pgW.mouse.click(mw['add']['cx'], mw['add']['cy'])
        await pgW.wait_for_timeout(450)
        sh = await pgW.evaluate("""() => { const s = document.querySelector('.shift-sheet'); if (!s) return null; return {
            title: s.querySelector('.shift-sheet-title') ? s.querySelector('.shift-sheet-title').textContent.trim() : '',
            modes: [...s.querySelectorAll('.shift-mode-btn')].map(b => b.textContent.trim()),
            rows: [...s.querySelectorAll('.shift-worker-row')].map(b => ({key: b.getAttribute('data-worker-key'), zone: b.getAttribute('data-worker-zone'), name: b.querySelector('.shift-worker-name').textContent.trim()})),
            applyText: s.querySelector('.shift-sheet-apply') ? s.querySelector('.shift-sheet-apply').textContent.trim() : '',
            applyDisabled: s.querySelector('.shift-sheet-apply') ? s.querySelector('.shift-sheet-apply').disabled : null }; }""")
        check('C-412 2 (＋) 클릭 → ‘대근·지원 초대 요청’ 시트 · 모드 [대근 요청, 지원 요청] · 후보는 타 구역 승인 작업자만',
              sh and sh['title'] == '대근·지원 초대 요청' and sh['modes'] == ['대근 요청', '지원 요청'] and sh['applyText'] == '초대 요청 보내기'
              and sh['applyDisabled'] is True and len(sh['rows']) >= 2 and all(r['zone'] != 'outbound' for r in sh['rows'])
              and any(r['key'] == 'u_pit1' for r in sh['rows']) and all(r['key'] != 'u_pend' for r in sh['rows']),
              sh and {'title': sh['title'], 'modes': sh['modes'], 'rows': [r['key'] for r in sh['rows']], 'apply': sh['applyText']})
        if sh:
            await pgW.click('.shift-sheet .shift-worker-row[data-worker-key="u_pit1"]')
            await pgW.click('.shift-sheet .shift-sheet .shift-mode-btn[data-mode="support"]') if False else await pgW.click('.shift-sheet .shift-mode-btn[data-mode="support"]')
            await pgW.wait_for_timeout(200)
            shot = os.path.join(OUT, 'posco-m-worker-invite-req-20261220.png')
            await pgW.screenshot(path=shot)
            check('C-412 3 증적 스크린샷 저장(작업자 초대 요청 시트)', os.path.getsize(shot) > 10000, shot)
            await pgW.click('.shift-sheet .shift-sheet-apply')
            await pgW.wait_for_timeout(600)
        after = await pgW.evaluate("""() => {
            const sk = window.shiftKeyOf ? window.shiftKeyOf(new Date()) : null;
            const reqs = JSON.parse(localStorage.getItem('jisu-temp-zone-requests-v1') || '{}');
            const passes = JSON.parse(localStorage.getItem('jisu-temp-zone-passes-v1') || '{}');
            const bucket = (reqs[sk] || {});
            const ids = Object.keys(bucket);
            const add = document.querySelector('#hotspot-outbound .shift-add-btn');
            const toastEl = document.querySelector('.shift-toast');
            return { sk, ids, req: ids.length ? bucket[ids[0]] : null, passes: Object.keys(passes[sk] || {}),
                     hasReq: add ? add.classList.contains('has-req') : null, toast: toastEl ? toastEl.textContent : '', sheetOpen: !!document.querySelector('.shift-sheet') };
        }""")
        check('C-412 4 초대 요청 보내기 → pending 요청만 등록(즉시 패스 발급 0) · 시트 닫힘 · (+) 대기 표시 · 토스트',
              after['sk'] and len(after['ids']) == 1 and after['req'] and after['req']['status'] == 'pending'
              and after['req']['fromZone'] == 'pitch' and after['req']['toZone'] == 'outbound' and after['req']['workerKey'] == 'u_pit1'
              and after['req']['workerName'] == '이피치' and after['req']['requestedBy'] == 'u_out1' and after['req']['mode'] == 'support'
              and isinstance(after['req']['ts'], (int, float)) and len(after['passes']) == 0
              and after['hasReq'] is True and after['sheetOpen'] is False and '관리자 승인' in (after['toast'] or ''),
              after)
        # 작업자 직접 호출 가드 — openShiftSheet / grantTempZonePass 여전히 차단
        gd = await pgW.evaluate("""() => {
            let ok = false; try { openShiftSheetGuarded(() => { ok = true; }); } catch (e) {}
            openShiftSheet('outbound');
            const sheetByGuard = !!document.querySelector('.shift-sheet');
            let threw = false; try { grantTempZonePass({ ref: () => ({ update: () => Promise.resolve() }) }, 'jisu', '2026-12-19_DAY', getStrictAdminSession() || { role: 'worker' }, { key: 'u_pit1', zone: 'pitch', status: 'approved' }, 'outbound', 'cover'); } catch (e) { threw = /관리자만/.test(String(e && e.message || e)); }
            return { ok, sheetByGuard, threw, admin: isStrictAdmin(), can: canGrantTempPass(getStrictAdminSession()) };
        }""")
        check('C-412 5 작업자 직접 호출 가드 유지 — openShiftSheetGuarded/openShiftSheet/grantTempZonePass 차단',
              gd['ok'] is False and gd['sheetByGuard'] is False and gd['threw'] is True and gd['admin'] is False and gd['can'] is False, gd)

        # ── 관리자 페이지(같은 컨텍스트 = 같은 localStorage/RTDB 대신) ──
        pgA = await ctx.new_page()
        await pgA.set_viewport_size({'width': 1440, 'height': 900})
        wire_errors(pgA, 'pc-adminapprove')
        await pgA.route(re.compile(r'^https?://'), route_handler)
        # 관리자 세션으로 전환(같은 컨텍스트 저장소)
        await pgA.add_init_script(ADMIN_INIT)
        await pgA.goto(ORIGIN, wait_until='load')
        await pgA.wait_for_timeout(3400)
        await kill_pwa(pgA)
        await pgA.evaluate("() => { window.JISU_LOGIN.openPanel(); }")
        await pgA.wait_for_timeout(600)
        panel = await pgA.evaluate("""() => {
            const p = document.getElementById('jgAdmin'), card = document.getElementById('jgAdminCard');
            if (!p || !card) return null;
            const rows = [...card.querySelectorAll('.jg-tzreq')].map(r => ({req: r.getAttribute('data-tz-req'), text: r.textContent.replace(/\\s+/g,' ').trim(),
              ok: !!r.querySelector('[data-jg-act="tz-ok"]'), no: !!r.querySelector('[data-jg-act="tz-no"]')}));
            const badge = document.querySelector('#loginBtn .jg-badge');
            return { open: p.classList.contains('on'), hasTitle: card.textContent.includes('대근·지원 초대 승인'), rows, badge: badge ? badge.textContent : null,
                     tabText: card.querySelector('.jg-tab') ? card.querySelector('.jg-tab').textContent.replace(/\\s+/g,' ').trim() : '' };
        }""")
        check('D-1 관리자 창(#jgAdmin) ‘대근·지원 초대 승인’ 섹션 · 작업자 pending 요청 표시 · 로그인 배지/탭 배지',
              panel and panel['open'] and panel['hasTitle'] and len(panel['rows']) == 1 and panel['rows'][0]['ok'] and panel['rows'][0]['no']
              and '이피치' in panel['rows'][0]['text'] and '지원 요청' in panel['rows'][0]['text']
              and int(panel['badge'] or '0') >= 1 and '초대' in (panel['tabText'] or ''),
              panel)
        shot2 = os.path.join(OUT, 'posco-m-admin-pass-pending-20261220.png')
        await pgA.screenshot(path=shot2)
        # 승인 클릭
        req_id = panel['rows'][0]['req'] if panel and panel['rows'] else ''
        await pgA.click('#jgAdminCard .jg-tzreq [data-jg-act="tz-ok"]')
        await pgA.wait_for_timeout(900)
        res = await pgA.evaluate("""(reqId) => {
            const sk = window.shiftKeyOf ? window.shiftKeyOf(new Date()) : null;
            const passes = JSON.parse(localStorage.getItem('jisu-temp-zone-passes-v1') || '{}');
            const reqs = JSON.parse(localStorage.getItem('jisu-temp-zone-requests-v1') || '{}');
            const card = document.getElementById('jgAdminCard');
            return { sk, pass: (passes[sk] || {})['u_pit1'] || null, req: (reqs[sk] || {})[reqId] || null,
                     rowsLeft: card ? card.querySelectorAll('.jg-tzreq').length : -1, toast: (document.getElementById('jgToast') || {}).textContent || '' };
        }""", req_id)
        check('D-2 승인 → grantTempZonePass 로 1교대 temp_zone_passes 발급 · 요청 approved · 목록에서 제거 · 토스트',
              res['pass'] and res['pass']['workerKey'] == 'u_pit1' and res['pass']['fromZone'] == 'pitch' and res['pass']['toZone'] == 'outbound'
              and res['pass']['mode'] == 'support' and res['pass']['active'] is True and res['pass']['grantedBy'] == '7777'
              and res['pass']['expiresAt'] > 0 and res['req'] and res['req']['status'] == 'approved' and res['rowsLeft'] == 0
              and '승인' in (res['toast'] or ''),
              res)
        shot3 = os.path.join(OUT, 'posco-m-admin-pass-approve-20261220.png')
        await pgA.screenshot(path=shot3)
        check('D-3 증적 스크린샷 저장(관리자 승인 처리)', os.path.getsize(shot3) > 10000, shot3)
        # 작업자 기기에는 관리자 세션이 없다 — 같은 컨텍스트에 얹어 둔 관리자 세션을 제거(작업자 기기 상태로 복원)
        await pgA.evaluate("() => { try { localStorage.removeItem('jisu-admin-session-v1'); } catch (e) {} }")
        await pgW.bring_to_front()
        await pgW.wait_for_timeout(900)
        # 요청자(OUTBOUND) 화면: storage 이벤트로 알약에 임시 작업자(u_pit1)가 반영된다
        outPill = await pgW.evaluate("""() => { const root = document.getElementById('hotspot-outbound'); const it = [...root.querySelectorAll('.shift-avatar-item')]; const more = root.querySelector('.shift-avatar-more'); return { n: it.length, temp: it.filter(x => x.classList.contains('is-temp')).length, more: more ? more.textContent.trim() : null, hasReqDot: root.querySelector('.shift-add-btn').classList.contains('has-req') }; }""")
        check('D-4 요청자(OUTBOUND) 알약 — 승인 후 재렌더(대기 표시 해제) · 임시 작업자 반영(최대 3명 + “+N” 초과 표시)',
              outPill['hasReqDot'] is False and (outPill['temp'] >= 1 or outPill['more'] == '+1') and outPill['n'] == 3, outPill)
        # 초대된 작업자(u_pit1, PITCH 소속) 기기: 전환 칩 활성화
        pgT = await ctx.new_page()
        wire_errors(pgT, 'm412-pit')
        await pgT.route(re.compile(r'^https?://'), route_handler)
        await pgT.add_init_script(WORKER_PIT_INIT)
        await pgT.goto(ORIGIN + '?zone=pitch', wait_until='load')
        await pgT.wait_for_timeout(3400)
        await kill_pwa(pgT)
        chip = await pgT.evaluate("""() => { const c = document.getElementById('tzSwitchChip'); if (!c) return null; const cs = getComputedStyle(c); return { hidden: c.hidden, text: c.textContent.trim(), isReturn: c.classList.contains('is-return'), display: cs.display }; }""")
        check('D-5 초대된 작업자(u_pit1) 화면 전환 칩 활성화 — “출고 지원 중 · 바로 이동”',
              chip and chip['hidden'] is False and '출고' in (chip['text'] or '') and '바로 이동' in (chip['text'] or '') and chip['display'] != 'none', chip)
        shot4 = os.path.join(OUT, 'posco-m-worker-chip-after-approve-20261220.png')
        await pgT.screenshot(path=shot4)
        # 초대된 작업자가 OUTBOUND 로 이동했을 때 복귀 칩 + OUTBOUND 헤더 알약(임시)
        pgT2 = await ctx.new_page()
        wire_errors(pgT2, 'm412-pit-in-out')
        await pgT2.route(re.compile(r'^https?://'), route_handler)
        await pgT2.add_init_script(WORKER_PIT_INIT)
        await pgT2.goto(ORIGIN + '?zone=outbound', wait_until='load')
        await pgT2.wait_for_timeout(3400)
        chip2 = await pgT2.evaluate("""() => { const c = document.getElementById('tzSwitchChip'); return { hidden: c.hidden, text: c.textContent.trim(), isReturn: c.classList.contains('is-return'), temp: document.querySelectorAll('#hotspot-outbound .shift-avatar-item.is-temp').length }; }""")
        check('D-6 임시 구역(OUTBOUND)으로 이동한 화면 — “피치로 돌아가기” 복귀 칩 · 헤더 알약에 임시 작업자',
              chip2['hidden'] is False and chip2['isReturn'] is True and '피치로 돌아가기' in (chip2['text'] or '') and chip2['temp'] >= 1, chip2)
        await ctx.close()
        await browser.close()

    # 외부 차단 점검 — 운영 DB·푸시·ntfy 로 "나간" 요청 0 (모든 차단 외부는 route.abort 로 서버 도달 불가)
    skip_hosts = ('fonts.googleapis.com', 'fonts.gstatic.com', 'wttr.in', 'api.met.no')
    op_attempts = [a for a in attempted if not any(k in a['u'] for k in skip_hosts)]
    push_attempts = [a for a in attempted if any(k in a['u'] for k in ('/api/push', 'ntfy.sh'))]
    check('E-1 pageerror 0 · 콘솔 error 0(차단 외부 제외)', len(errors) == 0, errors[:5])
    check('E-2 외부(운영 DB·Vercel·푸시) 요청은 모두 차단(비차단 0) · 실제 push/ntfy 0', len(push_attempts) == 0,
          {'blocked_total': len(attempted), 'blocked_operational': [(a['m'], a['u'].split('/jisu/')[-1][:60] if '/jisu/' in a['u'] else a['u'][:70]) for a in op_attempts[:12]], 'note': '전부 route.abort() — 서버 도달 없음'})
    # 결과 저장
    outj = '/workspace/tmp/header_wave_worker_invite_qa_20261220_result.json'
    with open(outj, 'w', encoding='utf-8') as f:
        json.dump({'live': LIVE, 'result': RESULT, 'errors': errors, 'attempted': attempted[:50]}, f, ensure_ascii=False, indent=1)
    fails = [r for r in RESULT if not r['ok']]
    print('\n== %d checks · %d PASS · %d FAIL ==' % (len(RESULT), len(RESULT) - len(fails), len(fails)))
    print('result json:', outj)


asyncio.run(main())
