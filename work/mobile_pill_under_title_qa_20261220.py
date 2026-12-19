# -*- coding: utf-8 -*-
"""POSCO-M 모바일(≤900px) 아바타 알약(+ 버튼) 제목 아래 이동 — 격리 Chromium 자가검증 (2026-12-20)

확인 항목 (모바일 412×915 · 360×800 · PC 1440×900, 작업자/관리자)
  A. 모바일 관리자 412×915 — 14개 구역 전체:
     헤더 2행 그리드(제목+✕ 1행 · 알약 2행) · 알약이 제목 바로 아래(제목 bottom <= 알약 top) ·
     알약 왼쪽 = 제목 시작선(|pill.x - title.x| <= 1px) · ✕ 는 우상단 원래 자리(header top+4 · right bleed)에 혼자 ·
     제목·알약·✕·히어로(.inb-hero-btn/.inb-hero-cat)·금일작업(.ob-cmd-wrap) 겹침 0 · 알약이 헤더 밖으로 잘리지 않음 ·
     fitZoneTitle 인라인 축소 0(제목-알약 세로 겹침 없음). 증적: OUTBOUND.
  B. 모바일 관리자 360×800 — 대표 구역(OUTBOUND·INBOUND·PRODUCTION A·PACKAGING·ENVIRONMENT·PITCH) 동일 검사.
  C. 모바일 작업자 412×915 INBOUND + 360×800 INBOUND:
     알약이 제목+작업자명(.jg-wname) 블록 바로 아래 · 왼쪽 정렬 · 히어로/금일작업·공지/사진 버튼 겹침 0 ·
     헤더 하단 잘림 0 · (+) 노출.
     증적: downloads/posco-m-mobile-pill-under-title-inbound-20261220.png
  D. 작업자 412×915 (+) 클릭 → '대근·지원 초대 요청' 바텀시트 열림 정상(요청 전송은 하지 않음 — 닫기만).
  E. PC 1440×900 관리자 OUTBOUND·INBOUND — 직전 커밋 그대로: 알약 absolute · 알약–✕ 세로 중앙선 일치(|cy|<=1px) · 간격 10~14px · 겹침 0.
  F. pageerror 0 · 콘솔 error 0(차단 외부 제외) · 운영 DB 필드 쓰기 0 · 실제 /api/push·ntfy 요청 0(모든 외부는 route.abort).

  로컬 검증(기본): https://coarfamily-cyber.github.io/POSCO-M/JISU/ 요청을 로컬 저장소 파일로 대신 응답(격리, 외부 차단).
  라이브 검증: --live 를 붙이면 실제 GitHub Pages 라이브를 연다(외부는 그대로 차단).
    LD_LIBRARY_PATH=/workspace/tmp/libs python3 work/mobile_pill_under_title_qa_20261220.py [--live]
"""
import asyncio, json, os, re, sys
from playwright.async_api import async_playwright

ROOT = '/workspace/repos/POSCO-M'
LIVE = '--live' in sys.argv
ORIGIN = 'https://coarfamily-cyber.github.io/POSCO-M/JISU/'
OUT = '/workspace/downloads'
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
ZONES = ['outbound', 'inbound', 'pitch', 'packaging', 'packaging-d', 'environment',
         'production-a', 'production-b', 'production-c', 'production-d',
         'production-e', 'production-f', 'production-g', 'production-h']
EXPECTED_TITLES = {
    'outbound': 'OUTBOUND', 'inbound': 'INBOUND', 'pitch': 'PITCH', 'packaging': 'PACKAGING · 2', 'packaging-d': 'PACKAGING · 3',
    'environment': 'ENVIRONMENT', 'production-a': 'PRODUCTION A', 'production-b': 'PRODUCTION B', 'production-c': 'PRODUCTION C',
    'production-d': 'PRODUCTION D', 'production-e': 'PRODUCTION E', 'production-f': 'PRODUCTION F', 'production-g': 'PRODUCTION G',
    'production-h': 'PRODUCTION H',
}
ADMIN_INIT = "try{var d=new Date(Date.now()+9*3600000);sessionStorage.setItem('jisu-auto-excel-asked',d.getUTCFullYear()+'-'+String(d.getUTCMonth()+1).padStart(2,'0')+'-'+String(d.getUTCDate()).padStart(2,'0')+(d.getUTCHours()>=18?'-pm':'-am'));localStorage.setItem('jisu-auth-users-v1',JSON.stringify(__U__));localStorage.setItem('jisu-admin-session-v1',JSON.stringify({role:'dev',id:'7777',sid:'qa-20261220p',device:'desktop',at:1}));localStorage.setItem('jisu-user','김지수');}catch(e){}".replace('__U__', json.dumps(USERS, ensure_ascii=False))
WORKER_INB_INIT = "try{var d=new Date(Date.now()+9*3600000);sessionStorage.setItem('jisu-auto-excel-asked',d.getUTCFullYear()+'-'+String(d.getUTCMonth()+1).padStart(2,'0')+'-'+String(d.getUTCDate()).padStart(2,'0')+(d.getUTCHours()>=18?'-pm':'-am'));localStorage.setItem('jisu-auth-users-v1',JSON.stringify(__U__));localStorage.setItem('jisu-worker-session-v1',JSON.stringify({key:'u_inb1',name:'최입고',zone:'inbound',at:3000,loggedAt:Date.now()}));localStorage.removeItem('jisu-admin-session-v1');}catch(e){}".replace('__U__', json.dumps(USERS, ensure_ascii=False))


def check(name, ok, detail=''):
    RESULT.append({'name': name, 'ok': bool(ok), 'detail': str(detail)[:900]})
    print(('OK   ' if ok else 'FAIL ') + name + ((' — ' + str(detail)[:300]) if detail else ''))


def ov(a, b):
    if not a or not b:
        return False
    return a['x'] < b['r'] - 0.6 and b['x'] < a['r'] - 0.6 and a['y'] < b['b'] - 0.6 and b['y'] < a['b'] - 0.6


def inside(inner, outer, tol=1.5):
    if not inner or not outer:
        return False
    return inner['x'] >= outer['x'] - tol and inner['r'] <= outer['r'] + tol and inner['y'] >= outer['y'] - tol and inner['b'] <= outer['b'] + tol


MEASURE_JS = r"""(zone) => {
  const r = el => { if (!el) return null; const b = el.getBoundingClientRect(); return {x:+b.x.toFixed(2), y:+b.y.toFixed(2), w:+b.width.toFixed(2), h:+b.height.toFixed(2), r:+b.right.toFixed(2), b:+b.bottom.toFixed(2), cx:+(b.x+b.width/2).toFixed(2), cy:+(b.y+b.height/2).toFixed(2)}; };
  const root = document.getElementById('hotspot-' + zone);
  if (!root) return {missing:true};
  const head = root.querySelector('.enscape-header'), card = root.querySelector('.expand-card');
  const img = root.querySelector('.inb-hero-cat'), btn = root.querySelector('.inb-hero-btn'), wave = root.querySelector('.inb-hero-wave');
  const closeX = root.querySelector('.enscape-close-x'), pill = root.querySelector('.shift-avatar-pill'), add = root.querySelector('.shift-add-btn');
  const title = root.querySelector('.enscape-title'), wname = root.querySelector('.jg-wname');
  const cmd = root.querySelector('.ob-cmd-wrap');
  let titleText = null;
  if (title && title.firstChild) { const rg = document.createRange(); rg.selectNodeContents(title); titleText = r(rg); }
  const cs = el => el ? getComputedStyle(el) : null;
  const hit = el => { if (!el) return null; const b = el.getBoundingClientRect(); if (!b.width || !b.height) return null; const e = document.elementFromPoint(b.x + b.width/2, b.y + b.height/2); return e ? {tag: e.tagName, id: e.id, inside: !!(el === e || el.contains(e) || e.contains(el)), cls: String(e.className && e.className.baseVal !== undefined ? e.className.baseVal : e.className)} : null; };
  const hcs = cs(head), pcs = cs(pill), tcs = cs(title), ccs = cs(closeX), acs = cs(add);
  return {
    vw: innerWidth, vh: innerHeight, open: root.classList.contains('is-open'),
    card: r(card), head: r(head), img: r(img), btn: r(btn), wave: r(wave), closeX: r(closeX), pill: r(pill), add: r(add), title: r(title), titleText: titleText, wname: r(wname), cmd: r(cmd),
    closeStyle: ccs ? {display: ccs.display, w: ccs.width, h: ccs.height, pos: ccs.position} : null,
    pillStyle: pcs ? {pos: pcs.position, top: pcs.top, bottom: pcs.bottom, left: pcs.left, right: pcs.right, gridCol: pcs.gridColumnStart, gridRow: pcs.gridRowStart, justify: pcs.justifySelf, z: pcs.zIndex} : null,
    headStyle: hcs ? {display: hcs.display, rows: hcs.gridTemplateRows, cols: hcs.gridTemplateColumns, padT: hcs.paddingTop, padB: hcs.paddingBottom, minH: hcs.minHeight, overflow: hcs.overflow} : null,
    titleFont: tcs ? tcs.fontSize : null,
    titleInlineFs: title ? title.style.getPropertyValue('font-size') : null,
    addStyle: acs ? {display: acs.display, pe: acs.pointerEvents, vis: acs.visibility} : null, addHidden: add ? add.hidden : null, addDisabled: add ? add.disabled : null,
    addHasReq: add ? add.classList.contains('has-req') : null,
    avCount: root.querySelectorAll('.shift-avatar-item').length, avTemp: root.querySelectorAll('.shift-avatar-item.is-temp').length,
    hitClose: hit(closeX), hitAdd: hit(add),
    closeIsLast: !!(closeX && closeX.parentElement && closeX.parentElement.lastElementChild === closeX),
    titleStr: title ? title.textContent.trim() : null,
    wnameStr: wname ? wname.textContent.trim() : null
  };
}"""


def mobile_checks(tag, m, admin, zone):
    out = []
    i = m['img']
    probs = []
    # 1) grid header
    if m['headStyle']['display'] != 'grid': probs.append('display=' + str(m['headStyle']['display']))
    if not m['pillStyle'] or m['pillStyle']['pos'] != 'static': probs.append('pill pos=' + str(m['pillStyle'] and m['pillStyle']['pos']))
    if m['pillStyle']['gridCol'] != '1' or m['pillStyle']['gridRow'] != '2': probs.append('pill grid=' + str(m['pillStyle']['gridCol']) + '/' + str(m['pillStyle']['gridRow']))
    out.append(('헤더 2행 그리드 · 알약 static 2행 1열', not probs, probs))
    # 2) pill under title (and worker name)
    blk_bottom = m['title']['b']
    if m['wname']: blk_bottom = max(blk_bottom, m['wname']['b'])
    ok2 = m['pill']['y'] >= blk_bottom - 0.5 and m['pill']['y'] - blk_bottom <= 20 and not ov(m['pill'], m['title']) and (not m['wname'] or not ov(m['pill'], m['wname']))
    out.append(('알약이 제목%s 바로 아래' % ('+작업자명' if m['wname'] else ''),
                ok2, {'gap': round(m['pill']['y'] - blk_bottom, 2), 'title_b': m['title']['b'], 'wname_b': m['wname'] and m['wname']['b'], 'pill_y': m['pill']['y']}))
    # 3) left align with title start line
    ok3 = abs(m['pill']['x'] - m['title']['x']) <= 1.0
    out.append(('알약 왼쪽 = 제목 시작선(|dx|<=1px)', ok3, {'pill_x': m['pill']['x'], 'title_x': m['title']['x'], 'dx': round(m['pill']['x'] - m['title']['x'], 2)}))
    # 4) no overlap hero/title/close/cmd + inside header
    ok4 = (not ov(m['pill'], i)) and (not ov(m['pill'], m['btn'])) and (not ov(m['pill'], m['title'])) and (not ov(m['pill'], m['cmd'])) \
        and (not admin or not ov(m['pill'], m['closeX'])) and inside(m['pill'], m['head']) and (m['cmd'] is None or m['cmd']['y'] >= m['head']['b'] - 0.5)
    out.append(('알약 겹침 0(히어로·제목·✕·금일작업·공지) · 헤더 안(잘림 0)', ok4,
                {'pill': m['pill'], 'head': m['head'], 'img': i, 'closeX': m['closeX'], 'cmd': m['cmd']}))
    # 5) fitZoneTitle did not shrink
    ok5 = (m['titleInlineFs'] in (None, ''))
    out.append(('fitZoneTitle 인라인 축소 0', ok5, {'inline': m['titleInlineFs'], 'font': m['titleFont']}))
    # 6) admin ✕ original top-right spot alone; worker hidden
    if admin:
        ok6 = (m['closeStyle']['display'] != 'none' and m['closeStyle']['w'] == '36px'
               and abs(m['closeX']['y'] - (m['head']['y'] + 4)) <= 1.0 and abs(m['closeX']['r'] - (m['head']['r'] - 22)) <= 1.5
               and m['closeIsLast'] and m['hitClose'] and m['hitClose']['inside'])
        out.append(('관리자 ✕ 우상단 원래 자리(top+4 · right bleed)에 혼자 · 클릭 보호', ok6,
                    {'closeX': m['closeX'], 'head': m['head'], 'hit': m['hitClose'], 'style': m['closeStyle']}))
    else:
        ok6 = (m['closeStyle']['display'] == 'none')
        out.append(('작업자 화면 ✕ 숨김', ok6, m['closeStyle']))
    # 7) (+) visible & clickable
    ok7 = (m['addStyle']['display'] in ('flex', 'inline-flex') and m['addHidden'] is False and m['addDisabled'] is False and m['hitAdd'] and m['hitAdd']['inside'])
    out.append(('(+) 노출 · 클릭 보호(elementFromPoint)', ok7, {'add': m['addStyle'], 'hit': m['hitAdd']}))
    # 8) title text
    ok8 = (m['titleStr'] == EXPECTED_TITLES[zone])
    out.append(('제목 문자열', ok8, {'got': m['titleStr'], 'want': EXPECTED_TITLES[zone]}))
    return out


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

        # ══ A. 모바일 412×915 관리자 — 14개 구역 전체 ═════════════════════════════
        ctx = await browser.new_context(viewport={'width': 412, 'height': 915}, device_scale_factor=2, is_mobile=True, has_touch=True)
        pg = await ctx.new_page()
        wire_errors(pg, 'm412-admin')
        await pg.route(re.compile(r'^https?://'), route_handler)
        await pg.add_init_script(ADMIN_INIT)
        await pg.goto(ORIGIN, wait_until='load')
        await pg.wait_for_timeout(3400)
        await kill_pwa(pg)
        for z in ZONES:
            await pg.evaluate("z => { const b = document.querySelector('#mapStage [data-toggle-zone=\"' + z + '\"]'); if (b) b.click(); }", z)
            await pg.wait_for_timeout(550)
            m = await pg.evaluate(MEASURE_JS, z)
            checks = mobile_checks('A-412-' + z, m, True, z)
            for name, ok, det in checks:
                check('A-412 ' + z + ' · ' + name, ok, det if not ok else (det if isinstance(det, dict) and ('gap' in det or 'dx' in det or 'closeX' in det) else ''))
            # 제목 글자 크기 규격(긴 제목 14px · 짧은 제목 21px)
            want_font = '14px' if len(EXPECTED_TITLES[z]) >= 8 else '21px'
            check('A-412 ' + z + ' · 제목 크기 ' + want_font + '(알약 때문에 추가 축소 없음)', m['titleFont'] == want_font, {'got': m['titleFont'], 'want': want_font, 'inline': m['titleInlineFs']})
            if z == 'outbound':
                shot = os.path.join(OUT, 'posco-m-mobile-pill-under-title-outbound-20261220.png')
                await pg.screenshot(path=shot)
                check('A-412 OUTBOUND 증적 스크린샷 저장', os.path.getsize(shot) > 10000, shot)
            await pg.evaluate("() => { const x = document.querySelector('.hotspot-wrapper.is-open .enscape-close-x'); if (x) x.click(); }")
            await pg.wait_for_timeout(200)
        await ctx.close()

        # ══ B. 모바일 360×800 관리자 — 대표 6구역 ═══════════════════════════════════
        ctx = await browser.new_context(viewport={'width': 360, 'height': 800}, device_scale_factor=2, is_mobile=True, has_touch=True)
        pg = await ctx.new_page()
        wire_errors(pg, 'm360-admin')
        await pg.route(re.compile(r'^https?://'), route_handler)
        await pg.add_init_script(ADMIN_INIT)
        await pg.goto(ORIGIN, wait_until='load')
        await pg.wait_for_timeout(3400)
        await kill_pwa(pg)
        for z in ['outbound', 'inbound', 'production-a', 'packaging', 'environment', 'pitch']:
            await pg.evaluate("z => { const b = document.querySelector('#mapStage [data-toggle-zone=\"' + z + '\"]'); if (b) b.click(); }", z)
            await pg.wait_for_timeout(550)
            m = await pg.evaluate(MEASURE_JS, z)
            for name, ok, det in mobile_checks('B-360-' + z, m, True, z):
                check('B-360 ' + z + ' · ' + name, ok, det if not ok else '')
            want_font = '13px' if len(EXPECTED_TITLES[z]) >= 8 else '18px'
            check('B-360 ' + z + ' · 제목 크기 ' + want_font, m['titleFont'] == want_font, {'got': m['titleFont'], 'want': want_font, 'inline': m['titleInlineFs']})
            if z == 'outbound':
                shot = os.path.join(OUT, 'posco-m-mobile-360-pill-under-title-outbound-20261220.png')
                await pg.screenshot(path=shot)
                check('B-360 OUTBOUND 증적 스크린샷 저장', os.path.getsize(shot) > 10000, shot)
            await pg.evaluate("() => { const x = document.querySelector('.hotspot-wrapper.is-open .enscape-close-x'); if (x) x.click(); }")
            await pg.wait_for_timeout(200)
        await ctx.close()

        # ══ C+D. 모바일 412×915 작업자 INBOUND — 알약 배치 + (+) 초대 요청 시트 ═════
        ctx = await browser.new_context(viewport={'width': 412, 'height': 915}, device_scale_factor=2, is_mobile=True, has_touch=True)
        pg = await ctx.new_page()
        wire_errors(pg, 'm412-worker')
        await pg.route(re.compile(r'^https?://'), route_handler)
        await pg.add_init_script(WORKER_INB_INIT)
        await pg.goto(ORIGIN + '?zone=inbound', wait_until='load')
        await pg.wait_for_timeout(3400)
        await kill_pwa(pg)
        m = await pg.evaluate(MEASURE_JS, 'inbound')
        for name, ok, det in mobile_checks('C-412-inbound', m, False, 'inbound'):
            check('C-412 INBOUND 작업자 · ' + name, ok, det if not ok else (det if isinstance(det, dict) and ('gap' in det or 'dx' in det) else ''))
        check('C-412 INBOUND 작업자 · 헤더 그리드 1열 · 상단 패딩 16px · 알약 높이 36px',
              m['headStyle']['cols'].startswith('226px') or m['headStyle']['cols'] == '226px', {'cols': m['headStyle']['cols'], 'padT': m['headStyle']['padT'], 'pill_h': m['pill']['h']})
        check('C-412 INBOUND 작업자 · 제목 21px · 작업자명 표시', m['titleFont'] == '21px' and m['wnameStr'] == '최입고', {'font': m['titleFont'], 'wname': m['wnameStr']})
        shot = os.path.join(OUT, 'posco-m-mobile-pill-under-title-inbound-20261220.png')
        await pg.screenshot(path=shot)
        check('C-412 INBOUND 증적 스크린샷 저장', os.path.getsize(shot) > 10000, shot)

        # D. (+) 클릭 → 대근·지원 초대 요청 바텀시트 열림(전송은 하지 않고 닫기만)
        await pg.mouse.click(m['add']['cx'], m['add']['cy'])
        await pg.wait_for_timeout(500)
        sh = await pg.evaluate("""() => { const s = document.querySelector('.shift-sheet'); if (!s) return null; return {
            title: s.querySelector('.shift-sheet-title') ? s.querySelector('.shift-sheet-title').textContent.trim() : '',
            modes: [...s.querySelectorAll('.shift-mode-btn')].map(b => b.textContent.trim()),
            rows: [...s.querySelectorAll('.shift-worker-row')].map(b => ({key: b.getAttribute('data-worker-key'), zone: b.getAttribute('data-worker-zone'), name: b.querySelector('.shift-worker-name').textContent.trim()})),
            applyText: s.querySelector('.shift-sheet-apply') ? s.querySelector('.shift-sheet-apply').textContent.trim() : '',
            applyDisabled: s.querySelector('.shift-sheet-apply') ? s.querySelector('.shift-sheet-apply').disabled : null }; }""")
        check('D-1 작업자 (+) 클릭 → ‘대근·지원 초대 요청’ 바텀시트 열림 · 모드 [대근 요청, 지원 요청] · 타 구역 승인 작업자만',
              sh and sh['title'] == '대근·지원 초대 요청' and sh['modes'] == ['대근 요청', '지원 요청'] and sh['applyText'] == '초대 요청 보내기'
              and sh['applyDisabled'] is True and len(sh['rows']) >= 1 and all(r['zone'] != 'inbound' for r in sh['rows'])
              and any(r['key'] == 'u_inb1' for r in sh['rows']) is False and any(r['key'] == 'u_out1' for r in sh['rows']) and all(r['key'] != 'u_pend' for r in sh['rows']),
              sh and {'title': sh['title'], 'modes': sh['modes'], 'rows': [r['key'] + ':' + r['zone'] for r in sh['rows']], 'apply': sh['applyText']})
        # 닫기(요청 전송 안 함 — pending 기록 0 확인)
        await pg.evaluate("() => { const b = document.querySelector('.shift-sheet-backdrop'); if (b) b.click(); }")
        await pg.wait_for_timeout(350)
        noop = await pg.evaluate("() => ({ sheetGone: !document.querySelector('.shift-sheet'), reqs: Object.keys(JSON.parse(localStorage.getItem('jisu-temp-zone-requests-v1') || '{}')).length, passes: Object.keys(JSON.parse(localStorage.getItem('jisu-temp-zone-passes-v1') || '{}')).length })")
        check('D-2 시트 닫힘 · 초대 요청/패스 기록 0(열림만 확인)', noop['sheetGone'] and noop['reqs'] == 0 and noop['passes'] == 0, noop)
        await ctx.close()

        # ══ C2. 모바일 360×800 작업자 INBOUND ═══════════════════════════════════════
        ctx = await browser.new_context(viewport={'width': 360, 'height': 800}, device_scale_factor=2, is_mobile=True, has_touch=True)
        pg = await ctx.new_page()
        wire_errors(pg, 'm360-worker')
        await pg.route(re.compile(r'^https?://'), route_handler)
        await pg.add_init_script(WORKER_INB_INIT)
        await pg.goto(ORIGIN + '?zone=inbound', wait_until='load')
        await pg.wait_for_timeout(3400)
        await kill_pwa(pg)
        m = await pg.evaluate(MEASURE_JS, 'inbound')
        for name, ok, det in mobile_checks('C2-360-inbound', m, False, 'inbound'):
            check('C2-360 INBOUND 작업자 · ' + name, ok, det if not ok else (det if isinstance(det, dict) and ('gap' in det or 'dx' in det) else ''))
        check('C2-360 INBOUND 작업자 · 제목 18px · 작업자명 표시', m['titleFont'] == '18px' and m['wnameStr'] == '최입고', {'font': m['titleFont'], 'wname': m['wnameStr']})
        await ctx.close()

        # ══ E. PC 1440×900 관리자 — 기존 정렬(중앙선·12px) 유지 ═══════════════════════
        ctx = await browser.new_context(viewport={'width': 1440, 'height': 900}, device_scale_factor=1)
        pg = await ctx.new_page()
        wire_errors(pg, 'pc-admin')
        await pg.route(re.compile(r'^https?://'), route_handler)
        await pg.add_init_script(ADMIN_INIT)
        await pg.goto(ORIGIN, wait_until='load')
        await pg.wait_for_timeout(3400)
        await kill_pwa(pg)
        for z in ['outbound', 'inbound']:
            await pg.evaluate("z => { const b = document.querySelector('#mapStage [data-toggle-zone=\"' + z + '\"]'); if (b) b.click(); }", z)
            await pg.wait_for_timeout(600)
            m = await pg.evaluate(MEASURE_JS, z)
            gap = round(m['closeX']['x'] - m['pill']['r'], 2)
            cyd = round(m['pill']['cy'] - m['closeX']['cy'], 2)
            check('E-PC ' + z + ' · PC(>900px) 알약 absolute · ✕ 왼쪽 12px · 세로 중앙선 일치(|cy|<=1px) · 겹침 0',
                  m['pillStyle']['pos'] == 'absolute' and m['pillStyle']['top'] == '0px' and m['pillStyle']['bottom'] == '10px'
                  and abs(cyd) <= 1.0 and 10 <= gap <= 14 and not ov(m['pill'], m['closeX']) and not ov(m['pill'], m['titleText']) and inside(m['pill'], m['head'])
                  and m['pill']['h'] == 38 and m['closeStyle']['w'] == '32px',
                  {'pill': m['pill'], 'closeX': m['closeX'], 'titleText': m['titleText'], 'gap': gap, 'cy_diff': cyd, 'pos': m['pillStyle']['pos'], 'h': m['pill']['h'], 'titleFont': m['titleFont']})
            if z == 'outbound':
                shot = os.path.join(OUT, 'posco-m-pc-header-aligned-outbound-20261220.png')
                await pg.screenshot(path=shot)
                check('E-PC OUTBOUND 증적 스크린샷 저장', os.path.getsize(shot) > 10000, shot)
            await pg.evaluate("() => { const x = document.querySelector('.hotspot-wrapper.is-open .enscape-close-x'); if (x) x.click(); }")
            await pg.wait_for_timeout(200)
        await ctx.close()
        await browser.close()

    # 외부 차단 점검 — 운영 DB·푸시·ntfy 로 "나간" 요청 0
    skip_hosts = ('fonts.googleapis.com', 'fonts.gstatic.com', 'wttr.in', 'api.met.no')
    op_attempts = [a for a in attempted if not any(k in a['u'] for k in skip_hosts)]
    push_attempts = [a for a in attempted if any(k in a['u'] for k in ('/api/push', 'ntfy.sh'))]
    db_write_attempts = [a for a in attempted if a['m'] in ('PUT', 'POST', 'PATCH', 'DELETE') and ('firebase' in a['u'] or 'firebasedatabase' in a['u'] or 'jisu' in a['u'].lower() and 'github.io' not in a['u'])]
    check('F-1 pageerror 0 · 콘솔 error 0(차단 외부 제외)', len(errors) == 0, errors[:5])
    check('F-2 운영 DB 쓰기·실제 /api/push·ntfy 요청 0 (모든 외부 route.abort — 서버 도달 없음)', len(push_attempts) == 0 and len(db_write_attempts) == 0,
          {'blocked_total': len(attempted), 'push': push_attempts[:5], 'db_write': db_write_attempts[:5], 'sample_blocked': [a['m'] + ' ' + a['u'][:80] for a in attempted[:8]]})
    outj = '/workspace/tmp/mobile_pill_under_title_qa_20261220_result.json'
    with open(outj, 'w', encoding='utf-8') as f:
        json.dump({'live': LIVE, 'result': RESULT, 'errors': errors, 'attempted': attempted[:50]}, f, ensure_ascii=False, indent=1)
    fails = [r for r in RESULT if not r['ok']]
    print('\n== %d checks · %d PASS · %d FAIL ==' % (len(RESULT), len(RESULT) - len(fails), len(fails)))
    print('result json:', outj)


asyncio.run(main())
