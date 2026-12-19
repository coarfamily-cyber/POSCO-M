# -*- coding: utf-8 -*-
"""POSCO-M 모바일 작업자 알약(+,아바타) 제목 라인 오른쪽 이동 + 히어로 꾸미기 권한 분리 — 격리 Chromium QA (2026-12-20)

확인 항목
  A. 모바일 412×915 작업자 화면(?zone=, body.worker-zone-only) 14개 구역 전체:
     · 알약(.shift-avatar-pill)이 제목(INBOUND 등)과 같은 가로 라인 오른쪽 — absolute · right 16px(여유) · top 11px · 높이 36px
     · 알약 세로 중심 = 제목 글자 세로 중심(|cy| <= 1.5px) · 제목·작업자명·히어로 이미지/버튼·금일작업·공지·웨이브 겹침 0 · 헤더 안(잘림 0)
     · (+) · 히어로 버튼 elementFromPoint 보호 · 제목-알약 세로 겹침이 없으면 21px 유지(긴 제목+아바타 3명은 fitZoneTitle 축소 허용, 겹침 0)
     · 본인 소속 구역(homeZone)이므로 data-hero-edit=1 · is-hero-locked 없음 · cursor pointer
  B. 모바일 360×800 작업자 INBOUND·OUTBOUND·PRODUCTION A: top 5px 보정 · 세로 중앙선 · 겹침 0
  C. 모바일 412×915 관리자 팝업 14개 구역(기존 faa4d8f 유지): 알약 static 2행 1열(제목 아래 왼쪽 정렬) · ✕ 우상단 그대로 ·
     히어로 14개 전부 잠김(data-hero-edit=0 · is-hero-locked · cursor default) · 히어로 클릭 → filechooser 안 열림 · 창 유지
  D. PC 1440×900 관리자 OUTBOUND·INBOUND·PITCH(기존 유지): 알약 absolute top 0/bottom 10 · ✕ 왼쪽 12px · 세로 중앙선 |cy|<=1px ·
     히어로 클릭 → filechooser 안 열림 · 창 유지
  E. 모바일 412×915 작업자 개인계정(homeZone=inbound, u_inb1):
     · INBOUND(본인 구역) 히어로 클릭 → filechooser 열림 → 640×400 사진 선택 → 480px 이하 리사이즈 반영 ·
       localStorage['jisu-zone-hero-photo-v1:inbound:u_inb1'] 저장(공용 키·레거시 키에 쓰기 0) · 새로고침 후 유지
     · 다른 작업자(u_inb2)에게는 u_inb1 개인 사진이 보이지 않음
     · 같은 계정으로 임시 이동한 OUTBOUND(유효 패스 있음) → 히어로 잠김 · 클릭해도 filechooser 안 열림 · 기본 이미지 유지
     · OUTBOUND 본인 계정(u_out1) → 히어로 클릭 filechooser 열림
  F. pageerror 0 · 콘솔 error 0(차단 외부 제외) · 운영 DB 쓰기 0 · 실제 /api/push·ntfy 요청 0(모든 외부 route.abort)

  로컬 검증(기본): https://coarfamily-cyber.github.io/POSCO-M/JISU/ 요청을 로컬 저장소 파일로 대신 응답(격리, 외부 차단).
  라이브 검증: --live 를 붙이면 실제 GitHub Pages 라이브를 연다(외부는 그대로 차단).
    LD_LIBRARY_PATH=/workspace/tmp/libs python3 work/worker_pill_right_line_and_hero_perm_qa_20261220.py [--live]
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
PHOTO = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg=='
SAMPLE_PNG = '/workspace/tmp/hero_sample_640x400.png'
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
NAME = ['최입고', '김출고', '이피치', '박포장', '한포장', '오환경', '강생산', '윤생산', '정생산', '임생산', '조생산', '신생산', '권생산', '황생산']

# 구역별 승인 작업자 — inbound 2명 · outbound 2명 · pitch 2명 · production-a 3명(최대 아바타 스택) · 나머지 1명(본인)
USERS = {}
ZONE_WORKER = {}
for i, z in enumerate(ZONES):
    n = {'inbound': 2, 'outbound': 2, 'pitch': 2, 'production-a': 3}.get(z, 1)
    keys = []
    for k in range(n):
        key = 'u_' + z.replace('-', '_') + '_' + str(k)
        USERS[key] = {'name': NAME[i] if k == 0 else NAME[(i + k) % len(NAME)], 'zone': z,
                      'photo': PHOTO if k % 2 == 0 else '', 'status': 'approved', 'at': 1000 + k, 'approvedAt': 1000 + k}
        keys.append(key)
    ZONE_WORKER[z] = keys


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
            "localStorage.setItem('jisu-admin-session-v1',JSON.stringify({role:'dev',id:'7777',sid:'qa-20261220h',device:'desktop',at:1}));"
            "localStorage.setItem('jisu-user','김지수');}catch(e){}")


def check(name, ok, detail=''):
    RESULT.append({'name': name, 'ok': bool(ok), 'detail': str(detail)[:900]})
    print(('OK   ' if ok else 'FAIL ') + name + ((' — ' + str(detail)[:260]) if detail else ''))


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
  const rt = el => { if (!el) return null; const rg = document.createRange(); rg.selectNodeContents(el); const b = rg.getBoundingClientRect(); return {x:+b.x.toFixed(2), y:+b.y.toFixed(2), w:+b.width.toFixed(2), h:+b.height.toFixed(2), r:+b.right.toFixed(2), b:+b.bottom.toFixed(2), cx:+(b.x+b.width/2).toFixed(2), cy:+(b.y+b.height/2).toFixed(2)}; };
  const root = document.getElementById('hotspot-' + zone);
  if (!root) return {missing:true};
  const q = s => root.querySelector(s);
  const head = q('.enscape-header'), card = q('.expand-card'), pill = q('.shift-avatar-pill');
  const title = q('.enscape-title'), wname = q('.jg-wname'), cmd = q('.ob-cmd-wrap');
  const img = q('.inb-hero-cat'), btn = q('.inb-hero-btn'), wave = q('.inb-hero-wave');
  const closeX = q('.enscape-close-x'), add = q('.shift-add-btn'), stack = q('.shift-avatar-stack');
  const cs = el => el ? getComputedStyle(el) : null;
  const hit = el => { if (!el) return null; const b = el.getBoundingClientRect(); if (!b.width || !b.height) return null; const e = document.elementFromPoint(b.x + b.width/2, b.y + b.height/2); return e ? {tag: e.tagName, id: e.id, inside: !!(el === e || el.contains(e) || e.contains(el)), cls: String(e.className && e.className.baseVal !== undefined ? e.className.baseVal : e.className).slice(0,80)} : null; };
  const hcs = cs(head), pcs = cs(pill), tcs = cs(title), ccs = cs(closeX), acs = cs(add), bcs = cs(btn);
  let saved = null;
  try { saved = localStorage.getItem('jisu-zone-hero-photo-v1:' + zone + ':' + ((JSON.parse(localStorage.getItem('jisu-worker-session-v1') || 'null') || {}).key || '')); } catch (_) {}
  return {
    vw: innerWidth, vh: innerHeight, open: root.classList.contains('is-open'),
    card: r(card), head: r(head), pill: r(pill), add: r(add), stack: r(stack), title: r(title), titleText: rt(title), tgroup: r(q('.enscape-title-group')),
    wname: r(wname), wnameText: rt(wname), wnameStr: wname ? wname.textContent.trim() : null, cmd: r(cmd), img: r(img), btn: r(btn), wave: r(wave), closeX: r(closeX),
    chip: (() => { const c = document.getElementById('tzSwitchChip'); if (!c || c.hidden) return null; return {rect: r(c), text: c.textContent.trim()}; })(),
    titleStr: title ? title.textContent.trim() : null,
    titleFont: tcs ? tcs.fontSize : null, titleInline: title ? title.style.getPropertyValue('font-size') : null,
    pillStyle: pcs ? {pos: pcs.position, top: pcs.top, bottom: pcs.bottom, left: pcs.left, right: pcs.right, h: pcs.height, gridCol: pcs.gridColumnStart, gridRow: pcs.gridRowStart, justify: pcs.justifySelf, z: pcs.zIndex} : null,
    headStyle: hcs ? {display: hcs.display, rows: hcs.gridTemplateRows, cols: hcs.gridTemplateColumns, padT: hcs.paddingTop, padB: hcs.paddingBottom, minH: hcs.minHeight} : null,
    closeStyle: ccs ? {display: ccs.display, w: ccs.width, h: ccs.height} : null,
    addStyle: acs ? {display: acs.display, pe: acs.pointerEvents} : null, addHidden: add ? add.hidden : null, addDisabled: add ? add.disabled : null,
    heroEdit: root.getAttribute('data-hero-edit'),
    heroLocked: btn ? btn.classList.contains('is-hero-locked') : null,
    heroAriaDisabled: btn ? btn.getAttribute('aria-disabled') : null,
    heroCursor: bcs ? bcs.cursor : null,
    heroSrc: img ? img.getAttribute('src') : null,
    heroHasTitle: btn ? btn.hasAttribute('title') : null,
    savedPersonal: saved,
    avCount: root.querySelectorAll('.shift-avatar-item').length,
    hitHero: hit(btn), hitAdd: hit(add), hitClose: hit(closeX),
    closeIsLast: !!(closeX && closeX.parentElement && closeX.parentElement.lastElementChild === closeX)
  };
}"""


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

    async def new_page(browser, tag, vp, init, url, mobile=True):
        ctx = await browser.new_context(viewport=vp, device_scale_factor=2, is_mobile=mobile, has_touch=mobile)
        pg = await ctx.new_page()
        wire(pg, tag)
        await pg.route(re.compile(r'^https?://'), route_handler)
        if init:
            await pg.add_init_script(init)
        await pg.goto(url, wait_until='load')
        await pg.wait_for_timeout(3200)
        await kill_pwa(pg)
        return ctx, pg

    def worker_pill_checks(tag, m, zone, width):
        out = []
        p = m['pill']; tt = m['titleText']; wt = m['wnameText']; im = m['img']; bt = m['btn']; cmd = m['cmd']; wv = m['wave']; hd = m['head']
        want_top = '5px' if width <= 360 else '11px'
        probs = []
        if m['pillStyle']['pos'] != 'absolute': probs.append('pos=' + str(m['pillStyle']['pos']))
        if m['pillStyle']['right'] != '16px': probs.append('right=' + str(m['pillStyle']['right']))
        if m['pillStyle']['top'] != want_top: probs.append('top=' + str(m['pillStyle']['top']))
        if m['pillStyle']['h'] != '36px': probs.append('h=' + str(m['pillStyle']['h']))
        if m['pillStyle']['gridCol'] not in ('auto', ''): probs.append('gridCol=' + str(m['pillStyle']['gridCol']))
        out.append(('알약 absolute · right 16px · top %s · 높이 36px' % want_top, not probs, probs))
        out.append(('알약 오른쪽 여백 16px(카드 끝 기준)', abs((hd['r'] - p['r']) - 16) <= 1.0, {'gap': round(hd['r'] - p['r'], 2)}))
        cy = round(p['cy'] - tt['cy'], 2)
        out.append(('알약 세로 중심 = 제목 글자 세로 중심(|cy|<=1.5px)', abs(cy) <= 1.5, {'cy_diff': cy, 'pill_cy': p['cy'], 'title_cy': tt['cy']}))
        out.append(('같은 가로 라인(제목 줄 안 · 제목 왼쪽 아님)', p['y'] < tt['b'] and p['b'] > tt['y'] and p['x'] > tt['x'], {'pill': [p['x'], p['y'], p['r'], p['b']], 'titleText': [tt['x'], tt['y'], tt['r'], tt['b']]}))
        ok4 = (not ov(p, tt)) and (not ov(p, wt)) and (not ov(p, im)) and (not ov(p, bt)) and (not ov(p, cmd)) and (not ov(p, wv)) and inside(p, hd)
        out.append(('알약 겹침 0(제목·작업자명·히어로·금일작업·공지·웨이브) · 헤더 안(잘림 0)', ok4,
                    {'pill': p, 'titleText': tt, 'wnameText': wt, 'img': im, 'cmd': cmd, 'wave': wv, 'head': hd}))
        out.append(('금일작업·공지가 헤더 아래(겹침 0)', cmd is None or cmd['y'] >= hd['b'] - 0.5, {'cmd_y': cmd and cmd['y'], 'head_b': hd['b']}))
        out.append(('(+) 클릭 보호(elementFromPoint)', bool(m['hitAdd'] and m['hitAdd']['inside']), m['hitAdd']))
        out.append(('히어로 버튼 클릭 보호(elementFromPoint)', bool(m['hitHero'] and m['hitHero']['inside']), m['hitHero']))
        out.append(('(+) 노출', m['addStyle']['display'] in ('flex', 'inline-flex') and m['addHidden'] is False and m['addDisabled'] is False, m['addStyle']))
        out.append(('제목 문자열', m['titleStr'] == EXPECTED_TITLES[zone], {'got': m['titleStr'], 'want': EXPECTED_TITLES[zone]}))
        return out

    async def click_no_chooser(pg, x, y, wait=900):
        before = len(chooser_events)
        await pg.mouse.click(x, y)
        await pg.wait_for_timeout(wait)
        return len(chooser_events) > before

    async def click_chooser(pg, x, y, wait=900):
        before = len(chooser_events)
        await pg.mouse.click(x, y)
        for _ in range(int(wait / 100)):
            if len(chooser_events) > before:
                return chooser_events[-1][1]
            await pg.wait_for_timeout(100)
        return None

    async with async_playwright() as p:
        browser = await p.chromium.launch(args=['--no-sandbox'])

        # ══ A. 모바일 412×915 작업자 14개 구역 — 알약 제목 라인 오른쪽 ════════════════════
        ctx = await browser.new_context(viewport={'width': 412, 'height': 915}, device_scale_factor=2, is_mobile=True, has_touch=True)
        for z in ZONES:
            pg = await ctx.new_page()
            wire(pg, 'w412-' + z)
            await pg.route(re.compile(r'^https?://'), route_handler)
            await pg.add_init_script(init_worker(z, ZONE_WORKER[z][0]))
            await pg.goto(ORIGIN + '?zone=' + z, wait_until='load')
            await pg.wait_for_timeout(3200)
            await kill_pwa(pg)
            m = await pg.evaluate(MEASURE_JS, z)
            for name, ok, det in worker_pill_checks('A', m, z, 412):
                check('A-412 작업자 ' + z + ' · ' + name, ok, det if not ok else (det if isinstance(det, dict) and ('cy_diff' in det or 'gap' in det) else ''))
            n_av = len(ZONE_WORKER[z])
            fs_px = float(m['titleFont'].replace('px', ''))
            if n_av <= 2:
                # 21px 기준 제목 폭 + 알약(오른쪽 16px) 사이 8px 여유가 빠듯한 긴 제목(ENVIRONMENT·PRODUCTION B~H)은
                # fitZoneTitle 이 0.1~1.1px 만 줄여 8px 간격을 유지한다 — 19.5px 이상이면 정상(짧은 제목은 21px 유지)
                want_exact = EXPECTED_TITLES[z] in ('INBOUND', 'OUTBOUND', 'PITCH', 'PACKAGING · 2', 'PACKAGING · 3')
                ok_fs = (m['titleFont'] == '21px' and m['titleInline'] in ('', None)) if want_exact else (fs_px >= 19.5 and not ov(m['pill'], m['titleText']))
                check('A-412 작업자 ' + z + ' · 제목 크기(21px' + (' 유지' if want_exact else ' 또는 8px 간격 유지용 미세 축소 >=19.5px') + ')', ok_fs, {'font': m['titleFont'], 'inline': m['titleInline']})
            else:
                # production-a: 아바타 3명(알약 103px) → fitZoneTitle 이 알약 앞에 들어오게 축소(겹침 0 검사는 위에서 통과)
                check('A-412 작업자 ' + z + ' · 아바타 3명 — 제목이 알약 앞에 들어오게만 축소(>=14px) · 겹침 0', m['titleInline'] not in ('', None) and float(m['titleFont'].replace('px', '')) >= 14 and not ov(m['pill'], m['titleText']), {'font': m['titleFont'], 'inline': m['titleInline']})
            check('A-412 작업자 ' + z + ' · 본인 소속 구역 히어로 편집 가능(data-hero-edit=1 · 잠김 없음 · cursor pointer)',
                  m['heroEdit'] == '1' and m['heroLocked'] is False and m['heroCursor'] == 'pointer' and m['heroAriaDisabled'] == 'false',
                  {'edit': m['heroEdit'], 'locked': m['heroLocked'], 'cursor': m['heroCursor'], 'aria': m['heroAriaDisabled']})
            if z == 'inbound':
                shot = os.path.join(OUT, 'posco-m-worker-plus-right-line-20261220.png')
                await pg.screenshot(path=shot)
                check('A-412 INBOUND 작업자 증적 스크린샷 저장', os.path.getsize(shot) > 10000, shot)
            await pg.close()
        await ctx.close()

        # ══ B. 모바일 360×800 작업자 — 대표 3구역 top 5px 보정 ════════════════════════
        ctx = await browser.new_context(viewport={'width': 360, 'height': 800}, device_scale_factor=2, is_mobile=True, has_touch=True)
        for z in ['inbound', 'outbound', 'production-a']:
            pg = await ctx.new_page()
            wire(pg, 'w360-' + z)
            await pg.route(re.compile(r'^https?://'), route_handler)
            await pg.add_init_script(init_worker(z, ZONE_WORKER[z][0]))
            await pg.goto(ORIGIN + '?zone=' + z, wait_until='load')
            await pg.wait_for_timeout(3200)
            await kill_pwa(pg)
            m = await pg.evaluate(MEASURE_JS, z)
            for name, ok, det in worker_pill_checks('B', m, z, 360):
                check('B-360 작업자 ' + z + ' · ' + name, ok, det if not ok else (det if isinstance(det, dict) and ('cy_diff' in det or 'gap' in det) else ''))
            if z != 'production-a':
                check('B-360 작업자 ' + z + ' · 제목 18px · 작업자명 표시', m['titleFont'] == '18px' and m['wnameStr'] == USERS[ZONE_WORKER[z][0]]['name'], {'font': m['titleFont'], 'wname': m['wnameStr']})
            await pg.close()
        await ctx.close()

        # ══ C. 모바일 412×915 관리자 14구역 — 기존 제목 아래 정렬 유지 + 히어로 잠김 ═══════
        ctx = await browser.new_context(viewport={'width': 412, 'height': 915}, device_scale_factor=2, is_mobile=True, has_touch=True)
        pg = await ctx.new_page()
        wire(pg, 'm412-admin')
        await pg.route(re.compile(r'^https?://'), route_handler)
        await pg.add_init_script(init_admin())
        await pg.goto(ORIGIN, wait_until='load')
        await pg.wait_for_timeout(3600)
        await kill_pwa(pg)
        for z in ZONES:
            await pg.evaluate("z => { const b = document.querySelector('#mapStage [data-toggle-zone=\"' + z + '\"]'); if (b) b.click(); }", z)
            await pg.wait_for_timeout(550)
            m = await pg.evaluate(MEASURE_JS, z)
            p = m['pill']; tt = m['titleText']; wt = m['wnameText']; im = m['img']; cmd = m['cmd']; hd = m['head']; cx = m['closeX']
            blk_bottom = max(tt['b'], wt['b']) if wt else tt['b']
            ok1 = (m['pillStyle']['pos'] == 'static' and m['pillStyle']['gridCol'] == '1' and m['pillStyle']['gridRow'] == '2'
                   and m['headStyle']['display'] == 'grid' and abs(p['x'] - m['title']['x']) <= 1.0
                   and p['y'] >= blk_bottom - 0.5 and p['y'] - blk_bottom <= 20)
            check('C-412 관리자 ' + z + ' · 알약 제목 아래 왼쪽 정렬(faa4d8f 유지)', ok1, {'pos': m['pillStyle']['pos'], 'grid': [m['pillStyle']['gridCol'], m['pillStyle']['gridRow']], 'dx': round(p['x'] - m['title']['x'], 2), 'gap': round(p['y'] - blk_bottom, 2)})
            ok2 = (not ov(p, tt)) and (not ov(p, wt)) and (not ov(p, cx)) and (not ov(p, im)) and (not ov(p, cmd)) and inside(p, hd)
            check('C-412 관리자 ' + z + ' · 알약 겹침 0(제목·작업자명·✕·히어로·금일작업·공지) · 헤더 안', ok2, {'pill': p, 'closeX': cx, 'cmd': cmd, 'head': hd})
            ok3 = (m['closeStyle']['display'] != 'none' and m['closeStyle']['w'] == '36px' and abs(cx['y'] - (hd['y'] + 4)) <= 1.0 and abs(cx['r'] - (hd['r'] - 22)) <= 1.5 and m['closeIsLast'] and m['hitClose'] and m['hitClose']['inside'])
            check('C-412 관리자 ' + z + ' · ✕ 우상단 원래 자리(top+4 · right bleed) · 클릭 보호', ok3, {'closeX': cx, 'head': hd, 'hit': m['hitClose']})
            ok4 = (m['heroEdit'] == '0' and m['heroLocked'] is True and m['heroCursor'] == 'default' and m['heroAriaDisabled'] == 'true' and m['heroHasTitle'] is False)
            check('C-412 관리자 ' + z + ' · 히어로 잠김(data-hero-edit=0 · is-hero-locked · cursor default · title 없음)', ok4,
                  {'edit': m['heroEdit'], 'locked': m['heroLocked'], 'cursor': m['heroCursor'], 'aria': m['heroAriaDisabled'], 'hasTitle': m['heroHasTitle']})
            want_font = '14px' if len(EXPECTED_TITLES[z]) >= 8 else '21px'
            check('C-412 관리자 ' + z + ' · 제목 크기 ' + want_font, m['titleFont'] == want_font and m['titleInline'] in ('', None), {'got': m['titleFont'], 'inline': m['titleInline']})
            if z in ('inbound', 'outbound'):
                opened = await click_no_chooser(pg, m['btn']['cx'], m['btn']['cy'], 900)
                still_open = await pg.evaluate("z => { const r = document.getElementById('hotspot-' + z); return r ? r.classList.contains('is-open') : null; }", z)
                check('C-412 관리자 ' + z + ' · 히어로 클릭 → 갤러리(filechooser) 안 열림 · 창 유지', (not opened) and still_open is True, {'chooser': opened, 'open': still_open})
            await pg.evaluate("() => { const x = document.querySelector('.hotspot-wrapper.is-open .enscape-close-x'); if (x) x.click(); }")
            await pg.wait_for_timeout(200)
        await ctx.close()

        # ══ D. PC 1440×900 관리자 — 기존 정렬 유지 + 히어로 잠김 ═══════════════════════
        ctx = await browser.new_context(viewport={'width': 1440, 'height': 900}, device_scale_factor=1)
        pg = await ctx.new_page()
        wire(pg, 'pc-admin')
        await pg.route(re.compile(r'^https?://'), route_handler)
        await pg.add_init_script(init_admin())
        await pg.goto(ORIGIN, wait_until='load')
        await pg.wait_for_timeout(3600)
        await kill_pwa(pg)
        for z in ['outbound', 'inbound', 'pitch']:
            await pg.evaluate("z => { const b = document.querySelector('#mapStage [data-toggle-zone=\"' + z + '\"]'); if (b) b.click(); }", z)
            await pg.wait_for_timeout(600)
            m = await pg.evaluate(MEASURE_JS, z)
            gap = round(m['closeX']['x'] - m['pill']['r'], 2)
            cyd = round(m['pill']['cy'] - m['closeX']['cy'], 2)
            ok = (m['pillStyle']['pos'] == 'absolute' and m['pillStyle']['top'] == '0px' and m['pillStyle']['bottom'] == '10px'
                  and abs(cyd) <= 1.0 and 10 <= gap <= 14 and not ov(m['pill'], m['closeX']) and not ov(m['pill'], m['titleText']) and inside(m['pill'], m['head'])
                  and m['pill']['h'] == 38 and m['closeStyle']['w'] == '32px')
            check('D-PC 관리자 ' + z + ' · 알약 absolute top0/bottom10 · ✕ 왼쪽 12px · 세로 중앙선(|cy|<=1) · 겹침 0 · 높이 38px', ok,
                  {'pill': m['pill'], 'closeX': m['closeX'], 'gap': gap, 'cy_diff': cyd, 'pos': m['pillStyle']['pos'], 'h': m['pill']['h']})
            okL = (m['heroEdit'] == '0' and m['heroLocked'] is True and m['heroCursor'] == 'default')
            check('D-PC 관리자 ' + z + ' · 히어로 잠김(cursor default)', okL, {'edit': m['heroEdit'], 'locked': m['heroLocked'], 'cursor': m['heroCursor']})
            opened = await click_no_chooser(pg, m['btn']['cx'], m['btn']['cy'], 900)
            still_open = await pg.evaluate("z => { const r = document.getElementById('hotspot-' + z); return r ? r.classList.contains('is-open') : null; }", z)
            check('D-PC 관리자 ' + z + ' · 히어로 클릭 → 갤러리(filechooser) 안 열림 · 창 유지', (not opened) and still_open is True, {'chooser': opened, 'open': still_open})
            await pg.evaluate("() => { const x = document.querySelector('.hotspot-wrapper.is-open .enscape-close-x'); if (x) x.click(); }")
            await pg.wait_for_timeout(200)
        await ctx.close()

        # ══ E. 모바일 412×915 작업자 개인계정 — 본인 구역 히어로 꾸미기 / 임시 이동 구역 차단 ═══
        ctx = await browser.new_context(viewport={'width': 412, 'height': 915}, device_scale_factor=2, is_mobile=True, has_touch=True)
        pg = await ctx.new_page()
        wire(pg, 'w412-inb1')
        await pg.route(re.compile(r'^https?://'), route_handler)
        await pg.add_init_script(init_worker('inbound', 'u_inbound_0'))
        await pg.goto(ORIGIN + '?zone=inbound', wait_until='load')
        await pg.wait_for_timeout(3200)
        await kill_pwa(pg)
        m = await pg.evaluate(MEASURE_JS, 'inbound')
        check('E-1 작업자(u_inbound_0 · homeZone=inbound) INBOUND · 편집 가능 · 기본 히어로', m['heroEdit'] == '1' and m['heroLocked'] is False and m['heroSrc'] == DEFAULT_SRC, {'edit': m['heroEdit'], 'src': (m['heroSrc'] or '')[:80]})
        fc = await click_chooser(pg, m['btn']['cx'], m['btn']['cy'], 1500)
        check('E-2 INBOUND 히어로 클릭 → 갤러리(filechooser) 열림', fc is not None, {'opened': fc is not None})
        if fc is not None:
            await fc.set_files(SAMPLE_PNG)
            await pg.wait_for_timeout(1800)
        after = await pg.evaluate("""() => {
          const root = document.getElementById('hotspot-inbound');
          const img = root.querySelector('.inb-hero-cat');
          const saved = localStorage.getItem('jisu-zone-hero-photo-v1:inbound:u_inbound_0') || '';
          return { src: img.getAttribute('src'), srcMatchesSaved: !!saved && img.getAttribute('src') === saved, savedLen: saved.length, savedPrefix: saved.split(',')[0],
                   shared: localStorage.getItem('jisu-zone-hero-photo-v1:inbound'), legacy: localStorage.getItem('jisu-inbound-hero-photo-v1'),
                   other: localStorage.getItem('jisu-zone-hero-photo-v1:outbound:u_outbound_0'),
                   keys: Object.keys(localStorage).filter(k => k.indexOf('hero-photo') >= 0) };
        }""")
        check('E-3 사진 선택 → 히어로 즉시 반영(data:image) · 개인계정 키 저장', after['src'].startswith('data:image/') and after['srcMatchesSaved'] and after['savedLen'] > 100,
              {'srcPrefix': after['src'][:40], 'savedPrefix': after['savedPrefix'], 'savedLen': after['savedLen'], 'keys': after['keys']})
        check('E-4 공용 구역 키·INBOUND 레거시 키에 쓰기 0(개인계정 분리)', after['shared'] is None and after['legacy'] is None and after['other'] is None, {'shared': after['shared'], 'legacy': after['legacy']})
        dims = await pg.evaluate("""() => new Promise(res => { const s = localStorage.getItem('jisu-zone-hero-photo-v1:inbound:u_inbound_0') || ''; if (!s) return res(null); const im = new Image(); im.onload = () => res({w: im.naturalWidth, h: im.naturalHeight, kind: s.slice(0, 22)}); im.onerror = () => res({err: true}); im.src = s; })""")
        check('E-5 저장 이미지 480px 이하 리사이즈(원본 640×400 → 최대 480)', bool(dims) and not dims.get('err') and max(dims['w'], dims['h']) <= 480 and dims['w'] > 100, dims)
        shot = os.path.join(OUT, 'posco-m-worker-hero-custom-20261220.png')
        await pg.screenshot(path=shot)
        check('E-6 작업자 히어로 꾸미기 증적 스크린샷 저장', os.path.getsize(shot) > 10000, shot)
        await pg.reload(wait_until='load')
        await pg.wait_for_timeout(3200)
        await kill_pwa(pg)
        m2 = await pg.evaluate(MEASURE_JS, 'inbound')
        check('E-7 새로고침 후에도 본인 사진 유지 · 편집 가능 유지', m2['heroSrc'].startswith('data:image/') and m2['heroSrc'] == after['src'] and m2['heroEdit'] == '1', {'srcPrefix': (m2['heroSrc'] or '')[:40], 'edit': m2['heroEdit'], 'savedPersonal': bool(m2['savedPersonal'])})
        await ctx.close()

        # E-8 다른 작업자(u_inbound_1)에게는 u_inbound_0 개인 사진이 보이지 않는다
        ctx = await browser.new_context(viewport={'width': 412, 'height': 915}, device_scale_factor=2, is_mobile=True, has_touch=True)
        pg = await ctx.new_page()
        wire(pg, 'w412-inb2')
        await pg.route(re.compile(r'^https?://'), route_handler)
        await pg.add_init_script(init_worker('inbound', 'u_inbound_1') + "try{localStorage.setItem('jisu-zone-hero-photo-v1:inbound:u_inbound_0', 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==');}catch(e){}")
        await pg.goto(ORIGIN + '?zone=inbound', wait_until='load')
        await pg.wait_for_timeout(3200)
        await kill_pwa(pg)
        m3 = await pg.evaluate(MEASURE_JS, 'inbound')
        check('E-8 다른 작업자(u_inbound_1)는 u_inbound_0 개인 사진을 보지 못함(기본 이미지)', m3['heroSrc'] == DEFAULT_SRC and m3['heroEdit'] == '1', {'src': (m3['heroSrc'] or '')[:80]})
        await ctx.close()

        # E-9 같은 계정(u_inbound_0)이 임시 지원 패스로 OUTBOUND 에 들어온 경우 → 히어로 차단
        sk = kst_shift_key()
        now_ms = int(datetime.now(timezone.utc).timestamp() * 1000)
        pass_obj = {sk: {'u_inbound_0': {'workerKey': 'u_inbound_0', 'fromZone': 'inbound', 'toZone': 'outbound', 'mode': 'support', 'grantedBy': '7777', 'grantedAt': now_ms, 'expiresAt': now_ms + 3600000, 'active': True}}}
        ctx = await browser.new_context(viewport={'width': 412, 'height': 915}, device_scale_factor=2, is_mobile=True, has_touch=True)
        pg = await ctx.new_page()
        wire(pg, 'w412-temp-out')
        await pg.route(re.compile(r'^https?://'), route_handler)
        await pg.add_init_script(init_worker('inbound', 'u_inbound_0') + "try{localStorage.setItem('jisu-temp-zone-passes-v1',JSON.stringify(" + json.dumps(pass_obj) + "));localStorage.setItem('jisu-zone-hero-photo-v1:inbound:u_inbound_0','data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==');}catch(e){}")
        await pg.goto(ORIGIN + '?zone=outbound', wait_until='load')
        await pg.wait_for_timeout(3400)
        await kill_pwa(pg)
        m4 = await pg.evaluate(MEASURE_JS, 'outbound')
        check('E-9 임시 이동 OUTBOUND(홈=inbound) · 전환 칩 표시(입고로 돌아가기) · 히어로 잠김(data-hero-edit=0 · cursor default)',
              m4['chip'] is not None and '입고' in m4['chip']['text'] and m4['heroEdit'] == '0' and m4['heroLocked'] is True and m4['heroCursor'] == 'default',
              {'chip': m4['chip'], 'edit': m4['heroEdit'], 'locked': m4['heroLocked'], 'cursor': m4['heroCursor']})
        opened = await click_no_chooser(pg, m4['btn']['cx'], m4['btn']['cy'], 1200)
        check('E-10 임시 이동 OUTBOUND 히어로 클릭 → 갤러리(filechooser) 안 열림 · 기본 이미지 유지', (not opened) and m4['heroSrc'] == DEFAULT_SRC, {'chooser': opened, 'src': (m4['heroSrc'] or '')[:80]})
        check('E-11 임시 이동 OUTBOUND 에서도 알약은 제목 라인 오른쪽(겹침 0)', (m4['pillStyle']['pos'] == 'absolute' and m4['pillStyle']['right'] == '16px' and abs(m4['pill']['cy'] - m4['titleText']['cy']) <= 1.5 and not ov(m4['pill'], m4['titleText']) and not ov(m4['pill'], m4['wnameText']) and not ov(m4['pill'], m4['img']) and not ov(m4['pill'], m4['cmd'])),
              {'pill': m4['pill'], 'titleText': m4['titleText'], 'cy_diff': round(m4['pill']['cy'] - m4['titleText']['cy'], 2), 'av': m4['avCount']})
        shot2 = os.path.join(OUT, 'posco-m-worker-temp-outbound-locked-20261220.png')
        await pg.screenshot(path=shot2)
        await ctx.close()

        # E-12 OUTBOUND 본인 계정(u_outbound_0 · homeZone=outbound) → 히어로 클릭 시 갤러리 열림
        ctx = await browser.new_context(viewport={'width': 412, 'height': 915}, device_scale_factor=2, is_mobile=True, has_touch=True)
        pg = await ctx.new_page()
        wire(pg, 'w412-out1')
        await pg.route(re.compile(r'^https?://'), route_handler)
        await pg.add_init_script(init_worker('outbound', 'u_outbound_0'))
        await pg.goto(ORIGIN + '?zone=outbound', wait_until='load')
        await pg.wait_for_timeout(3200)
        await kill_pwa(pg)
        m5 = await pg.evaluate(MEASURE_JS, 'outbound')
        fc2 = await click_chooser(pg, m5['btn']['cx'], m5['btn']['cy'], 1500)
        check('E-12 OUTBOUND 본인 계정(u_outbound_0 · homeZone=outbound) 히어로 클릭 → 갤러리(filechooser) 열림', fc2 is not None and m5['heroEdit'] == '1' and m5['heroLocked'] is False, {'chooser': fc2 is not None, 'edit': m5['heroEdit']})
        await ctx.close()

        # E-13 관리자 + 작업자 세션 동시 존재(?zone=inbound 모바일 작업자 화면) → 관리자 우선 차단
        ctx = await browser.new_context(viewport={'width': 412, 'height': 915}, device_scale_factor=2, is_mobile=True, has_touch=True)
        pg = await ctx.new_page()
        wire(pg, 'w412-admin-zone')
        await pg.route(re.compile(r'^https?://'), route_handler)
        await pg.add_init_script(init_admin() + "try{localStorage.setItem('jisu-worker-session-v1',JSON.stringify({key:'u_inbound_0',name:'테스트',zone:'inbound',at:3000,loggedAt:Date.now()}));}catch(e){}")
        await pg.goto(ORIGIN + '?zone=inbound', wait_until='load')
        await pg.wait_for_timeout(3200)
        await kill_pwa(pg)
        m6 = await pg.evaluate(MEASURE_JS, 'inbound')
        opened = await click_no_chooser(pg, m6['btn']['cx'], m6['btn']['cy'], 1000)
        check('E-13 관리자 세션이 함께 있으면 관리자 우선 → 히어로 잠김 · 클릭해도 갤러리 안 열림', m6['heroEdit'] == '0' and m6['heroLocked'] is True and (not opened), {'edit': m6['heroEdit'], 'chooser': opened})
        await ctx.close()

        await browser.close()

    # 외부 차단 점검 — 운영 DB·푸시·ntfy 로 "나간" 요청 0
    skip_hosts = ('fonts.googleapis.com', 'fonts.gstatic.com', 'wttr.in', 'api.met.no')
    op_attempts = [a for a in attempted if not any(k in a['u'] for k in skip_hosts)]
    push_attempts = [a for a in attempted if any(k in a['u'] for k in ('/api/push', 'ntfy.sh'))]
    db_write_attempts = [a for a in attempted if a['m'] in ('PUT', 'POST', 'PATCH', 'DELETE') and ('firebase' in a['u'] or 'firebasedatabase' in a['u'] or ('jisu' in a['u'].lower() and 'github.io' not in a['u']))]
    check('F-1 pageerror 0 · 콘솔 error 0(차단 외부 제외)', len(errors) == 0, errors[:5])
    check('F-2 운영 DB 쓰기·실제 /api/push·ntfy 요청 0 (모든 외부 route.abort — 서버 도달 없음)', len(push_attempts) == 0 and len(db_write_attempts) == 0,
          {'blocked_total': len(attempted), 'push': push_attempts[:5], 'db_write': db_write_attempts[:5], 'sample_blocked': [a['m'] + ' ' + a['u'][:80] for a in attempted[:8]]})
    outj = '/workspace/tmp/worker_pill_right_and_hero_perm_qa_20261220_result.json'
    with open(outj, 'w', encoding='utf-8') as f:
        json.dump({'live': LIVE, 'result': RESULT, 'errors': errors, 'attempted': attempted[:50]}, f, ensure_ascii=False, indent=1)
    fails = [r for r in RESULT if not r['ok']]
    print('\n== %d checks · %d PASS · %d FAIL ==' % (len(RESULT), len(RESULT) - len(fails), len(fails)))
    print('result json:', outj)


if __name__ == '__main__':
    if not os.path.isfile(SAMPLE_PNG):
        from PIL import Image, ImageDraw
        im = Image.new('RGB', (640, 400), (250, 247, 230))
        d = ImageDraw.Draw(im)
        for i in range(400):
            d.line([(0, i), (640, i)], fill=(240 - i // 8, 200 - i // 10, 140 + i // 6))
        d.ellipse([200, 80, 440, 320], fill=(255, 255, 255))
        im.save(SAMPLE_PNG)
    asyncio.run(main())
