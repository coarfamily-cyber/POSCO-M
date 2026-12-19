# -*- coding: utf-8 -*-
"""POSCO-M 전 구역 히어로 헤더 통일 + 작업자 아바타 알약/관리자(+) + 1교대 임시 구역 권한 + 전환 칩 — 격리 Chromium 자가검증 (2026-12-19)

확인 항목 (PC 1440×900 · 모바일 412×915 · 모바일 360×800)
  A. 관리자 PC·412·360 — 7개 대표 구역(OUTBOUND·PITCH·PACKAGING·PACKAGING-D·ENVIRONMENT·PRODUCTION A·INBOUND)이 모두 똑같이:
     히어로 컷아웃(480×324 투명 WebP) · 로고 배지 숨김 · 크림 웨이브(공유 그라디언트) · 타이틀 겹침 0 · ✕ 마지막 자식
     아바타 알약(.shift-avatar-pill) + (+) 버튼(.shift-add-btn) — 승인 작업자 사진(최대 3명 +N, 없으면 첫 글자) · 겹침 0 · elementFromPoint 보호
  B. 히어로 클릭 → 구역별 파일 입력(accept=image/*, capture 없음) → 샘플 이미지 선택 → 즉시 교체(최대 480px) + localStorage['jisu-zone-hero-photo-v1:<zone>']
     → 새로고침 후 유지 · 다른 구역 무영향 · INBOUND 기존 키('jisu-inbound-hero-photo-v1') 호환
  C. 관리자 (+) → 근무자 선택 바텀시트 → 승인 작업자 선택 + 임시 추가 → 적용하기 → 로컬 패스 저장 + 알약에 임시 아바타(is-temp) 반영 + 감사 토스트
  D. 비관리자 작업자(?zone=outbound) — (+) 숨김(display none·hidden·disabled) · 아바타 스택 읽기 전용(cursor default) · openShiftSheetGuarded/openShiftSheet/grantTempZonePass 차단
  E. 전환 칩(#tzSwitchChip) — 홈 "입고 지원 중 · 바로 이동"(주황) → 클릭 ?zone=inbound → "출고로 돌아가기"(파랑) → 클릭 ?zone=outbound
     만료 패스: 칩 숨김 + ?zone=inbound 에서 홈으로 자동 복귀 · 관리자에게는 칩 숨김
  F. pageerror 0 · 콘솔 error 0(차단 외부 제외) · 운영 DB 쓰기·실제 푸시·ntfy 0 (모든 차단 외부 요청 GET/HEAD)
  G. 증적 스크린샷: downloads/posco-m-outbound-hero-pc-20261219.png · downloads/posco-m-outbound-hero-412-20261219.png (+ 보조 캡처)

외부(github.io 밖) http(s) 는 전부 차단한다(운영 Firebase·푸시·ntfy·CDN 으로 나가지 않음 → firebase 미정의 = 로컬 전용 어댑터).
  LD_LIBRARY_PATH=/workspace/tmp/libs python3 work/all_zones_hero_avatar_qa_20261219.py [--live]
"""
import asyncio, json, os, re, sys
from playwright.async_api import async_playwright

ROOT = '/workspace/repos/POSCO-M'
IDX_LOCAL = 'file://' + ROOT + '/JISU/index.html'
IDX_LIVE = 'https://coarfamily-cyber.github.io/POSCO-M/JISU/'
LIVE_MODE = '--live' in sys.argv
IDX = IDX_LIVE if LIVE_MODE else IDX_LOCAL
OUT = '/workspace/downloads'
SAMPLE = '/workspace/tmp/qa_hero_sample.png'
os.makedirs(OUT, exist_ok=True)
RESULT = []
PHOTO = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg=='
LEGACY = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAAAAAA6fptVAAAACklEQVR42mNkAAAAAgABSK+kcQAAAABJRU5ErkJggg=='

USERS = {
    'u_out1': {'name': '김출고', 'zone': 'outbound', 'photo': PHOTO, 'status': 'approved', 'at': 1000, 'approvedAt': 1000},
    'u_out2': {'name': '한출고', 'zone': 'outbound', 'photo': PHOTO, 'status': 'approved', 'at': 1100, 'approvedAt': 1100},
    'u_out3': {'name': '오출고', 'zone': 'outbound', 'photo': PHOTO, 'status': 'approved', 'at': 1200, 'approvedAt': 1200},
    'u_out4': {'name': '서출고', 'zone': 'outbound', 'photo': '', 'status': 'approved', 'at': 1300, 'approvedAt': 1300},
    'u_pit1': {'name': '이피치', 'zone': 'pitch', 'photo': PHOTO, 'status': 'approved', 'at': 2000, 'approvedAt': 2000},
    'u_pit2': {'name': '박피치', 'zone': 'pitch', 'photo': '', 'status': 'approved', 'at': 2100, 'approvedAt': 2100},
    'u_inb1': {'name': '최입고', 'zone': 'inbound', 'photo': PHOTO, 'status': 'approved', 'at': 3000, 'approvedAt': 3000},
    'u_pend': {'name': '대기자', 'zone': 'environment', 'photo': PHOTO, 'status': 'pending', 'at': 4000},
}

EXPECTED_TITLES = {
    'outbound': 'OUTBOUND', 'pitch': 'PITCH', 'packaging': 'PACKAGING · 2', 'packaging-d': 'PACKAGING · 3',
    'environment': 'ENVIRONMENT', 'production-a': 'PRODUCTION A', 'inbound': 'INBOUND'
}
EXPECTED_AV = {'outbound': 3, 'pitch': 2, 'packaging': 0, 'packaging-d': 0, 'environment': 0, 'production-a': 0, 'inbound': 1}
EXPECTED_MORE = {'outbound': '+1'}


def check(name, ok, detail=''):
    RESULT.append({'name': name, 'ok': bool(ok), 'detail': str(detail)[:700]})
    print(('OK   ' if ok else 'FAIL ') + name + ((' — ' + str(detail)[:260]) if detail else ''))


ADMIN_INIT = """
try {
  var d = new Date(Date.now() + 9*3600000);
  var y = d.getUTCFullYear(), m = String(d.getUTCMonth()+1).padStart(2,'0'), da = String(d.getUTCDate()).padStart(2,'0'), hh = d.getUTCHours();
  if (hh >= 8) sessionStorage.setItem('jisu-auto-excel-asked', y+'-'+m+'-'+da+(hh>=18?'-pm':'-am'));
  localStorage.setItem('jisu-auth-users-v1', JSON.stringify(__USERS__));
  localStorage.setItem('jisu-admin-session-v1', JSON.stringify({role:'dev', id:'7777', sid:'qa-zonehero-20261219', device:'desktop', at:Date.now()}));
  localStorage.setItem('jisu-user', '김지수');
} catch(e) {}
""".replace('__USERS__', json.dumps(USERS, ensure_ascii=False))

WORKER_INIT = """
try {
  localStorage.setItem('jisu-auth-users-v1', JSON.stringify(__USERS__));
  localStorage.setItem('jisu-worker-session-v1', JSON.stringify({key:'u_out1', name:'김출고', zone:'outbound', at:1000, loggedAt:Date.now()}));
} catch(e) {}
""".replace('__USERS__', json.dumps(USERS, ensure_ascii=False))

WORKER_PA_INIT = """
try {
  localStorage.setItem('jisu-auth-users-v1', JSON.stringify(__USERS__));
  localStorage.setItem('jisu-worker-session-v1', JSON.stringify({key:'u_pa', name:'생산에이', zone:'production-a', at:1000, loggedAt:Date.now()}));
} catch(e) {}
""".replace('__USERS__', json.dumps(dict(USERS, u_pa={'name': '생산에이', 'zone': 'production-a', 'photo': '', 'status': 'approved', 'at': 1}), ensure_ascii=False))

MEASURE_JS = """(zone) => {
  const r = el => { if (!el) return null; const b = el.getBoundingClientRect(); return {x:b.x, y:b.y, w:b.width, h:b.height, r:b.right, b:b.bottom, cx:b.x+b.width/2, cy:b.y+b.height/2}; };
  const root = document.getElementById('hotspot-' + zone);
  if (!root) return {missing:true};
  const head = root.querySelector('.enscape-header');
  const img = root.querySelector('.inb-hero-cat');
  const btn = root.querySelector('.inb-hero-btn');
  const inp = root.querySelector('.inb-hero-file');
  const wave = root.querySelector('.inb-hero-wave');
  const badge = root.querySelector('.enscape-logo-badge');
  const title = root.querySelector('.enscape-title');
  const titleGroup = root.querySelector('.enscape-title-group');
  const closeX = root.querySelector('.enscape-close-x');
  const pill = root.querySelector('.shift-avatar-pill');
  const stack = root.querySelector('.shift-avatar-stack');
  const add = root.querySelector('.shift-add-btn');
  let titleText = null;
  if (title && title.firstChild) { const rg = document.createRange(); rg.selectNodeContents(title); titleText = r(rg); }
  const cs = el => el ? getComputedStyle(el) : null;
  const hit = el => { if (!el) return null; const b = el.getBoundingClientRect(); if (!b.width || !b.height) return null;
    const e = document.elementFromPoint(b.x + b.width/2, b.y + b.height/2);
    return e ? {tag: e.tagName, id: e.id, cls: String(e.className && e.className.baseVal !== undefined ? e.className.baseVal : e.className), inside: !!(el === e || el.contains(e) || e.contains(el))} : null; };
  const ics = cs(img), bcs = cs(btn), wcs = cs(wave), hcs = cs(head), tcs = cs(titleGroup), ccs = cs(closeX), pcs = cs(pill), acs = cs(add);
  return {
    open: root.classList.contains('is-open'),
    card: r(root.querySelector('.expand-card')), head: r(head), img: r(img), btn: r(btn), wave: r(wave), title: r(titleGroup), titleText: titleText, closeX: r(closeX), pill: r(pill), stack: r(stack), add: r(add),
    imgSrc: img ? img.getAttribute('src') : null,
    imgNat: img ? {w: img.naturalWidth, h: img.naturalHeight, c: img.complete} : null,
    imgStyle: ics ? {bg: ics.backgroundColor, bgImg: ics.backgroundImage, border: ics.borderTopWidth+' '+ics.borderRightWidth+' '+ics.borderBottomWidth+' '+ics.borderLeftWidth, radius: ics.borderRadius, shadow: ics.boxShadow, pe: ics.pointerEvents} : null,
    btnStyle: bcs ? {bg: bcs.backgroundColor, border: bcs.borderTopWidth, pos: bcs.position, z: bcs.zIndex, radius: bcs.borderRadius, cursor: bcs.cursor} : null,
    waveStyle: wcs ? {pe: wcs.pointerEvents, z: wcs.zIndex, display: wcs.display, h: wcs.height, fill: cs(wave.querySelector('path')).fill} : null,
    headStyle: hcs ? {minH: hcs.minHeight, overflow: hcs.overflow, padL: hcs.paddingLeft} : null,
    titleZ: tcs ? tcs.zIndex : null, closeZ: ccs ? ccs.zIndex : null,
    titleStr: title ? title.textContent.trim() : null, titleFont: tcs ? cs(title).fontSize : null,
    closeIsLast: !!(closeX && head.lastElementChild === closeX),
    badgeDisplay: badge ? cs(badge).display : 'MISSING',
    inp: inp ? {accept: inp.getAttribute('accept'), capture: inp.hasAttribute('capture'), multiple: inp.hasAttribute('multiple'), display: inp.style.display, id: inp.id} : null,
    pillStyle: pcs ? {pos: pcs.position, z: pcs.zIndex, bg: pcs.backgroundColor, radius: pcs.borderRadius} : null,
    addStyle: acs ? {display: acs.display, pe: acs.pointerEvents} : null, addHidden: add ? add.hidden : null, addDisabled: add ? add.disabled : null, addId: add ? add.id : null,
    stackCursor: stack ? cs(stack).cursor : null,
    avCount: root.querySelectorAll('.shift-avatar-item').length,
    avImgs: [...root.querySelectorAll('.shift-avatar-item img')].map(i => i.getAttribute('src')),
    avInitials: [...root.querySelectorAll('.shift-avatar-initial')].map(x => x.textContent.trim()),
    avMore: root.querySelector('.shift-avatar-more') ? root.querySelector('.shift-avatar-more').textContent.trim() : null,
    avTemp: root.querySelectorAll('.shift-avatar-item.is-temp').length,
    hitClose: hit(closeX), hitTitle: hit(title), hitStack: hit(stack), hitAdd: hit(add),
    heroHit: (() => { if (!btn) return null; const b = btn.getBoundingClientRect(); const e = document.elementFromPoint(b.x + b.width*0.5, b.y + b.height*0.55); return e ? {tag:e.tagName, id:e.id, cls:String(e.className && e.className.baseVal !== undefined ? e.className.baseVal : e.className), inside: btn === e || btn.contains(e)} : null; })(),
    vw: innerWidth, vh: innerHeight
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

    async with async_playwright() as p:
        browser = await p.chromium.launch(args=['--no-sandbox'])

        # ══ A. 관리자 PC 1440×900 · 모바일 412×915 ═══════════════════════════
        for vw, vh, tag in [(1440, 900, 'pc'), (412, 915, '412')]:
            ctx = await browser.new_context(viewport={'width': vw, 'height': vh}, device_scale_factor=1, is_mobile=(tag == '412'), has_touch=(tag == '412'))
            pg = await ctx.new_page()
            wire_errors(pg, 'admin-' + tag)
            await pg.route(re.compile(r'^https?://'), route_handler)
            await pg.add_init_script(ADMIN_INIT)
            await pg.goto(IDX, wait_until='load')
            await pg.wait_for_timeout(3300)
            await kill_pwa(pg)
            check('A-%s0 관리자 화면 · body.is-jisu-admin' % tag, await pg.evaluate("document.body.classList.contains('is-jisu-admin')"))
            for z in ['outbound', 'pitch', 'packaging', 'packaging-d', 'environment', 'production-a', 'inbound']:
                await pg.evaluate("z => { const b = document.querySelector('#mapStage [data-toggle-zone=\"' + z + '\"]'); if (b) b.click(); }", z)
                await pg.wait_for_timeout(600)
                m = await pg.evaluate(MEASURE_JS, z)
                pre = 'A-%s-%s' % (tag, z)
                check(pre + '1 구역 창 열림', m.get('open'), m.get('open'))
                want_h = 116 if tag == 'pc' else 94
                check(pre + '2 히어로 컷아웃 로드(기본 webp 480×324) · 박스/테두리/그림자 0 · pointer-events none',
                      m['imgSrc'] == './assets/inbound-hero-default.webp?v=202612192250' and m['imgNat'] and m['imgNat']['c'] and m['imgNat']['w'] == 480 and m['imgNat']['h'] == 324
                      and m['imgStyle']['bg'] == 'rgba(0, 0, 0, 0)' and m['imgStyle']['bgImg'] == 'none' and m['imgStyle']['border'] == '0px 0px 0px 0px'
                      and m['imgStyle']['radius'] == '0px' and m['imgStyle']['shadow'] == 'none' and m['imgStyle']['pe'] == 'none',
                      {'src': m['imgSrc'], 'nat': m['imgNat'], 'st': m['imgStyle']})
                check(pre + '3 히어로 버튼 투명 absolute z1 · 높이 %dpx · 비율 유지' % want_h,
                      m['btnStyle']['bg'] == 'rgba(0, 0, 0, 0)' and m['btnStyle']['border'] == '0px' and m['btnStyle']['pos'] == 'absolute' and m['btnStyle']['z'] == '1'
                      and abs(m['btn']['h'] - want_h) < 0.7 and abs(m['btn']['w'] - want_h * 480 / 324) < 3.5,
                      {'st': m['btnStyle'], 'rect': m['btn']})
                check(pre + '4 로고 배지 숨김 · 크림 웨이브 표시(공유 그라디언트 · z2 · pe none)',
                      m['badgeDisplay'] == 'none' and m['waveStyle']['display'] == 'block' and m['waveStyle']['pe'] == 'none' and m['waveStyle']['z'] == '2'
                      and m['waveStyle']['fill'].startswith('url(') and 'inbHeroWaveGrad' in m['waveStyle']['fill'] and m['wave']['w'] > 250 and m['wave']['h'] >= 24,
                      {'badge': m['badgeDisplay'], 'wave': m['waveStyle']})
                check(pre + '5 헤더 레이아웃(overflow hidden · min-height) · ✕ 마지막 자식 · 타이틀 %s' % EXPECTED_TITLES[z],
                      m['headStyle']['overflow'] == 'hidden' and m['head']['h'] >= want_h and m['closeIsLast'] and m['titleStr'] == EXPECTED_TITLES[z],
                      {'head': m['head'], 'hs': m['headStyle'], 'title': m['titleStr']})
                check(pre + '6 타이틀이 히어로·알약·✕ 와 겹치지 않음 · 타이틀/✕ z3',
                      m['titleText'] and m['titleText']['x'] >= m['btn']['r'] - 1.5 and not overlap(m['titleText'], m['pill']) and not overlap(m['titleText'], m['closeX'])
                      and not overlap(m['pill'], m['closeX']) and m['titleZ'] == '3' and m['closeZ'] == '3',
                      {'title': m['titleText'], 'pill': m['pill'], 'closeX': m['closeX'], 'hero': m['btn']})
                check(pre + '7 아바타 알약(우상단 · 헤더 안 · z4) + (+) 버튼 관리자 노출',
                      m['pill'] and inside(m['pill'], m['head']) and m['pillStyle']['pos'] == 'absolute' and m['pillStyle']['z'] == '4'
                      and m['addStyle']['display'] != 'none' and m['addHidden'] is False and m['addDisabled'] is False,
                      {'pill': m['pill'], 'ps': m['pillStyle'], 'add': m['addStyle'], 'hidden': m['addHidden']})
                check(pre + '8 승인 작업자 아바타 %d명%s (가짜 사진 0 · 미승인 제외)' % (EXPECTED_AV[z], (' + ' + EXPECTED_MORE[z]) if z in EXPECTED_MORE else ''),
                      m['avCount'] == EXPECTED_AV[z] and m['avMore'] == EXPECTED_MORE.get(z),
                      {'av': m['avCount'], 'more': m['avMore'], 'imgs': [s[:24] for s in m['avImgs']], 'initials': m['avInitials']})
                check(pre + '9 클릭 요소 보호(elementFromPoint) — ✕ · 타이틀 · 아바타 스택(있으면) · (+) · 히어로',
                      m['hitClose'] and m['hitClose']['inside'] and m['hitTitle'] and m['hitTitle']['inside']
                      and (m['stack'] is None or (m['hitStack'] and m['hitStack']['inside']))
                      and m['hitAdd'] and m['hitAdd']['inside'] and m['heroHit'] and m['heroHit']['inside'],
                      {'close': m['hitClose'], 'title': m['hitTitle'], 'stack': m['hitStack'], 'add': m['hitAdd'], 'hero': m['heroHit']})
                check(pre + '10 파일 입력 accept=image/* · capture 없음 · multiple 없음 · 숨김',
                      m['inp'] and m['inp']['accept'] == 'image/*' and not m['inp']['capture'] and not m['inp']['multiple'] and m['inp']['display'] == 'none',
                      m['inp'])
                if z == 'outbound':
                    shot = os.path.join(OUT, 'posco-m-outbound-hero-%s-20261219.png' % tag)
                    await pg.screenshot(path=shot)
                    check(pre + '11 증적 스크린샷 저장', os.path.getsize(shot) > 10000, shot)
                await pg.evaluate("() => { const x = document.querySelector('.hotspot-wrapper.is-open .enscape-close-x'); if (x) x.click(); }")
                await pg.wait_for_timeout(250)

            # B. 히어로 클릭 → 구역별 파일 입력 → 샘플 교체 → 저장 → 새로고침 유지
            tz = 'outbound' if tag == 'pc' else 'pitch'
            await pg.evaluate("z => { const b = document.querySelector('#mapStage [data-toggle-zone=\"' + z + '\"]'); if (b) b.click(); }", tz)
            await pg.wait_for_timeout(600)
            m = await pg.evaluate(MEASURE_JS, tz)
            hit0 = None
            try:
                hb = m['btn']
                hit0 = await pg.evaluate("""(a) => { const e = document.elementFromPoint(a[0], a[1]); const r = document.getElementById('hotspot-outbound'); return {el: e ? (e.tagName + '#' + e.id + '.' + String(e.className)) : null, open: r.classList.contains('is-open'), modal: !!document.querySelector('.inb-confirm-overlay.is-open')}; }""", [hb['x'] + hb['w'] / 2, hb['y'] + hb['h'] * 0.55])
                async with pg.expect_file_chooser(timeout=6000) as fc_info:
                    await pg.mouse.click(hb['x'] + hb['w'] / 2, hb['y'] + hb['h'] * 0.55)
                fc = await fc_info.value
                fc_id = await fc.element.evaluate("e => e.id")
                fc_cap = await fc.element.evaluate("e => e.hasAttribute('capture')")
                await fc.set_files(SAMPLE)
                await pg.wait_for_timeout(1300)
                up = await pg.evaluate("""z => {
                  const root = document.getElementById('hotspot-' + z);
                  const img = root.querySelector('.inb-hero-cat');
                  return {src: img.getAttribute('src'), nw: img.naturalWidth, nh: img.naturalHeight, complete: img.complete,
                          ls: (() => { try { return localStorage.getItem('jisu-zone-hero-photo-v1:' + z); } catch (e) { return null; } })(),
                          open: root.classList.contains('is-open')};
                }""", tz)
                check('B-%s1 히어로 클릭 → %s 구역 파일 입력(capture 없음)' % (tag, tz), fc_id == ('inbHeroFileInput' if tz == 'inbound' else 'inbHeroFileInput-' + tz) and not fc_cap, {'id': fc_id, 'capture': fc_cap})
                check('B-%s2 샘플(640×360) 선택 → 즉시 교체 · 최대 480px 리사이즈(480×270)' % tag,
                      (up['src'] or '').startswith('data:image/') and up['complete'] and up['nw'] == 480 and up['nh'] == 270,
                      {'nw': up['nw'], 'nh': up['nh'], 'prefix': (up['src'] or '')[:30]})
                check('B-%s3 localStorage[jisu-zone-hero-photo-v1:%s] 저장 · 카드 열림 유지' % (tag, tz),
                      up['ls'] and up['ls'] == up['src'] and len(up['ls']) > 1000 and up['open'], {'len': len(up['ls'] or ''), 'same': up['ls'] == up['src']})
                if tag == '412':
                    shot2 = os.path.join(OUT, 'posco-m-%s-hero-replaced-412-20261219.png' % tz)
                    await pg.screenshot(path=shot2)
                # 새로고침 후 유지 + 다른 구역 무영향
                await pg.reload(wait_until='load')
                await pg.wait_for_timeout(3300)
                await kill_pwa(pg)
                await pg.evaluate("z => { const b = document.querySelector('#mapStage [data-toggle-zone=\"' + z + '\"]'); if (b) b.click(); }", tz)
                await pg.wait_for_timeout(700)
                m2 = await pg.evaluate(MEASURE_JS, tz)
                other = 'pitch' if tz == 'outbound' else 'outbound'
                await pg.evaluate("() => { const x = document.querySelector('.hotspot-wrapper.is-open .enscape-close-x'); if (x) x.click(); }")
                await pg.wait_for_timeout(250)
                await pg.evaluate("z => { const b = document.querySelector('#mapStage [data-toggle-zone=\"' + z + '\"]'); if (b) b.click(); }", other)
                await pg.wait_for_timeout(600)
                m3 = await pg.evaluate(MEASURE_JS, other)
                check('B-%s4 새로고침 후에도 선택 사진 유지 · 다른 구역(%s)은 기본 이미지 그대로' % (tag, other),
                      m2['imgSrc'] == up['ls'] and m2['imgNat']['w'] == 480 and m2['imgNat']['h'] == 270 and m3['imgSrc'] == './assets/inbound-hero-default.webp?v=202612192250',
                      {'restored': (m2['imgSrc'] or '')[:24], 'other': m3['imgSrc']})
                await pg.evaluate("z => localStorage.removeItem('jisu-zone-hero-photo-v1:' + z)", tz)
                await pg.evaluate("() => { const x = document.querySelector('.hotspot-wrapper.is-open .enscape-close-x'); if (x) x.click(); }")
                await pg.wait_for_timeout(200)
            except Exception as e:
                check('B-%s 히어로 갤러리 교체 검증' % tag, False, str(e)[:200] + ' | hit=' + str(hit0))

            # B2. INBOUND 기존 키 호환
            await pg.evaluate("v => localStorage.setItem('jisu-inbound-hero-photo-v1', v)", LEGACY)
            await pg.reload(wait_until='load')
            await pg.wait_for_timeout(3300)
            await kill_pwa(pg)
            await pg.evaluate("() => { const b = document.querySelector('#mapStage [data-toggle-zone=\"inbound\"]'); if (b) b.click(); }")
            await pg.wait_for_timeout(600)
            mi = await pg.evaluate(MEASURE_JS, 'inbound')
            check('B-%s5 INBOUND 기존 키(jisu-inbound-hero-photo-v1) 호환 복원' % tag, mi['imgSrc'] == LEGACY, (mi['imgSrc'] or '')[:30])
            await pg.evaluate("() => { localStorage.removeItem('jisu-inbound-hero-photo-v1'); const x = document.querySelector('.hotspot-wrapper.is-open .enscape-close-x'); if (x) x.click(); }")
            await pg.wait_for_timeout(200)

            # C. 관리자 (+) → 근무자 선택 바텀시트 → 임시 추가 적용 (ENVIRONMENT: 작업자 0명)
            await pg.evaluate("() => { const b = document.querySelector('#mapStage [data-toggle-zone=\"environment\"]'); if (b) b.click(); }")
            await pg.wait_for_timeout(600)
            me = await pg.evaluate(MEASURE_JS, 'environment')
            add = me['add']
            await pg.mouse.click(add['cx'], add['cy'])
            await pg.wait_for_timeout(400)
            sh = await pg.evaluate("""() => {
              const s = document.querySelector('.shift-sheet');
              if (!s) return null;
              const r = s.getBoundingClientRect();
              return { rect: {x:r.x, y:r.y, w:r.width, h:r.height},
                title: s.querySelector('.shift-sheet-title') ? s.querySelector('.shift-sheet-title').textContent.trim() : '',
                modes: [...s.querySelectorAll('.shift-mode-btn')].map(b => b.textContent.trim()),
                rows: [...s.querySelectorAll('.shift-worker-row')].map(b => ({key: b.getAttribute('data-worker-key'), zone: b.getAttribute('data-worker-zone'), name: b.querySelector('.shift-worker-name').textContent.trim(), hasImg: !!b.querySelector('.shift-worker-av img')})),
                applyDisabled: s.querySelector('.shift-sheet-apply') ? s.querySelector('.shift-sheet-apply').disabled : null };
            }""")
            check('C-%s1 관리자 (+) 클릭 → 근무자 선택 바텀시트 열림' % tag, sh and sh['title'] == '근무자 선택' and sh['modes'] == ['대근 교체', '임시 추가'], sh and {'title': sh['title'], 'modes': sh['modes']})
            keys = [x['key'] for x in (sh['rows'] if sh else [])]
            check('C-%s2 후보 = 타 구역 승인 작업자만(7명 · 미승인 대기자 제외 · 환경 소속 없음)' % tag,
                  sh and len(sh['rows']) == 7 and 'u_pend' not in keys and all(x['zone'] != 'environment' for x in sh['rows']) and any(x['name'] == '이피치' and x['hasImg'] for x in sh['rows']),
                  keys)
            if tag == '412':
                shot3 = os.path.join(OUT, 'posco-m-shift-sheet-412-20261219.png')
                await pg.screenshot(path=shot3)
            if sh:
                await pg.click('.shift-sheet .shift-worker-row[data-worker-key="u_pit1"]')
                await pg.click('.shift-sheet .shift-mode-btn[data-mode="extra"]')
                en = await pg.evaluate("() => ({applyDisabled: document.querySelector('.shift-sheet-apply').disabled, extraOn: document.querySelector('.shift-sheet .shift-mode-btn[data-mode=\"extra\"]').getAttribute('aria-pressed')})")
                check('C-%s3 작업자 선택 + 임시 추가 모드 → 적용하기 활성' % tag, en['applyDisabled'] is False and en['extraOn'] == 'true', en)
                await kill_pwa(pg)
                await pg.click('.shift-sheet-apply')
                await pg.wait_for_timeout(500)
                ap = await pg.evaluate("""() => {
                  const sk = window.shiftKeyOf(new Date());
                  let cache = {}; try { cache = JSON.parse(localStorage.getItem('jisu-temp-zone-passes-v1') || '{}'); } catch (e) {}
                  const p = cache[sk] && cache[sk].u_pit1;
                  const root = document.getElementById('hotspot-environment');
                  const toast = document.querySelector('.shift-toast');
                  return {sheetGone: !document.querySelector('.shift-sheet'), pass: p, sk: sk,
                          avCount: root.querySelectorAll('.shift-avatar-item').length, avTemp: root.querySelectorAll('.shift-avatar-item.is-temp').length,
                          toast: toast ? toast.textContent : null,
                          pillNow: !!root.querySelector('.shift-avatar-pill'), addStill: !!root.querySelector('.shift-avatar-pill .shift-add-btn')};
                }""")
                check('C-%s4 적용 → 시트 닫힘 · 로컬 패스 저장(toZone environment · mode support · fromZone pitch · active · expiresAt>now)' % tag,
                      ap['sheetGone'] and ap['pass'] and ap['pass']['toZone'] == 'environment' and ap['pass']['fromZone'] == 'pitch' and ap['pass']['mode'] == 'support'
                      and ap['pass']['active'] is True and ap['pass']['expiresAt'] > 0 and ap['pass']['grantedBy'] == '7777',
                      ap['pass'])
                check('C-%s5 알약 즉시 반영 — 환경 임시 작업자 1명(is-temp) · 감사 토스트' % tag,
                      ap['avCount'] == 1 and ap['avTemp'] == 1 and ap['toast'] and ('support' in ap['toast']) and ('이피치' in ap['toast']) and ap['addStill'],
                      {'av': ap['avCount'], 'temp': ap['avTemp'], 'toast': ap['toast']})
                if tag == '412':
                    shot4 = os.path.join(OUT, 'posco-m-shift-applied-412-20261219.png')
                    await pg.screenshot(path=shot4)
            # 칩은 관리자에게 숨김
            chip = await pg.evaluate("() => { const c = document.getElementById('tzSwitchChip'); return c ? {hidden: c.hidden, text: c.textContent} : null; }")
            check('E-admin-%s 관리자에게는 전환 칩 숨김' % tag, chip and chip['hidden'] is True, chip)
            await ctx.close()

        # ══ A2. 모바일 360×800 관리자 ════════════════════════════════════════
        ctx = await browser.new_context(viewport={'width': 360, 'height': 800}, device_scale_factor=1, is_mobile=True, has_touch=True)
        pg = await ctx.new_page()
        wire_errors(pg, 'admin-360')
        await pg.route(re.compile(r'^https?://'), route_handler)
        await pg.add_init_script(ADMIN_INIT)
        await pg.goto(IDX, wait_until='load')
        await pg.wait_for_timeout(3300)
        await kill_pwa(pg)
        for z in ['outbound', 'production-a', 'packaging', 'inbound']:
            await pg.evaluate("z => { const b = document.querySelector('#mapStage [data-toggle-zone=\"' + z + '\"]'); if (b) b.click(); }", z)
            await pg.wait_for_timeout(600)
            m = await pg.evaluate(MEASURE_JS, z)
            check('A-360-%s 360px 관리자 — 히어로 82px · 제목/알약/✕ 겹침 0 · (+) 노출' % z,
                  m['open'] and abs(m['btn']['h'] - 82) < 0.7 and not overlap(m['titleText'], m['pill']) and not overlap(m['titleText'], m['closeX'])
                  and not overlap(m['pill'], m['closeX']) and m['titleText']['x'] >= m['btn']['r'] - 1.5 and m['addStyle']['display'] != 'none' and m['addHidden'] is False
                  and inside(m['pill'], m['head']) and m['titleStr'] == EXPECTED_TITLES[z],
                  {'title': m['titleText'], 'pill': m['pill'], 'closeX': m['closeX'], 'btn': m['btn'], 'font': m['titleFont']})
            await pg.evaluate("() => { const x = document.querySelector('.hotspot-wrapper.is-open .enscape-close-x'); if (x) x.click(); }")
            await pg.wait_for_timeout(200)
        await ctx.close()

        # ══ D·E. 작업자(비관리자) 412×915 · ?zone=outbound ════════════════════
        ctx = await browser.new_context(viewport={'width': 412, 'height': 915}, device_scale_factor=1, is_mobile=True, has_touch=True)
        pg = await ctx.new_page()
        wire_errors(pg, 'worker-412')
        await pg.route(re.compile(r'^https?://'), route_handler)
        await pg.add_init_script(WORKER_INIT)
        await pg.goto(IDX + '?zone=outbound', wait_until='load')
        await pg.wait_for_timeout(2600)
        await kill_pwa(pg)
        wk = await pg.evaluate("""() => {
          const r = document.getElementById('hotspot-outbound');
          const adds = [...document.querySelectorAll('.shift-add-btn')];
          const a = r.querySelector('.shift-add-btn');
          const st = r.querySelector('.shift-avatar-stack');
          const cs = a ? getComputedStyle(a) : null;
          window.__guardOpened = 0;
          let throwMsg = '';
          try { window.grantTempZonePass({ref:()=>({update:()=>Promise.resolve()})}, 'jisu', '2026-12-19_DAY', window.getStrictAdminSession() || {role:'worker'}, {key:'u_out1', zone:'outbound', status:'approved'}, 'inbound', 'cover'); } catch (e) { throwMsg = e.message; }
          window.openShiftSheetGuarded(() => { window.__guardOpened++; });
          window.openShiftSheet('outbound');
          return {
            workerOnly: document.documentElement.classList.contains('worker-zone-only'),
            isAdminClass: document.body.classList.contains('is-jisu-admin'),
            addCount: adds.length, addHiddenAll: adds.every(b => b.hidden === true && b.disabled === true), addDisplay: cs ? cs.display : null, addPE: cs ? cs.pointerEvents : null,
            stackCursor: st ? getComputedStyle(st).cursor : null,
            avCount: r.querySelectorAll('.shift-avatar-item').length,
            avMore: r.querySelector('.shift-avatar-more') ? r.querySelector('.shift-avatar-more').textContent.trim() : null,
            isStrictAdmin: window.isStrictAdmin(), canGrant: window.canGrantTempPass(window.getStrictAdminSession()),
            guardOpened: window.__guardOpened, sheetOpen: !!document.querySelector('.shift-sheet'), throwMsg: throwMsg,
            chipHidden: document.getElementById('tzSwitchChip').hidden,
            headH: Math.round(r.querySelector('.enscape-header').getBoundingClientRect().height),
            heroH: Math.round(r.querySelector('.inb-hero-btn').getBoundingClientRect().height)
          };
        }""")
        check('D-1 작업자 화면(?zone=outbound) — worker-zone-only · is-jisu-admin 아님 · (+) 14개 모두 display none·hidden·disabled',
              wk['workerOnly'] and wk['isAdminClass'] is False and wk['addCount'] == 14 and wk['addHiddenAll'] and wk['addDisplay'] == 'none' and wk['addPE'] == 'none', wk)
        check('D-2 읽기 전용 아바타 스택(cursor default · 출고 작업자 3명 + "+1") · 히어로 94px 정상',
              wk['stackCursor'] == 'default' and wk['avCount'] == 3 and wk.get('avMore') == '+1' and wk['heroH'] == 94, wk)
        check('D-3 가드 — isStrictAdmin/canGrantTempPass false · openShiftSheetGuarded 무반응 · 시트 안 열림 · grantTempZonePass 예외',
              wk['isStrictAdmin'] is False and wk['canGrant'] is False and wk['guardOpened'] == 0 and wk['sheetOpen'] is False and '관리자만' in wk['throwMsg'], wk)
        # (+) 를 강제 클릭해도 무반응
        await pg.evaluate("() => { const b = document.querySelector('#hotspot-outbound .shift-add-btn'); if (b) b.click(); }")
        await pg.wait_for_timeout(200)
        check('D-4 (+) 강제 클릭에도 시트 안 열림', await pg.evaluate("!document.querySelector('.shift-sheet')"))
        shot5 = os.path.join(OUT, 'posco-m-worker-no-plus-412-20261219.png')
        await pg.screenshot(path=shot5)

        # E. 전환 칩 — 홈(outbound) → 지원 중 칩 → inbound → 돌아가기 칩 → outbound
        await pg.evaluate("""() => {
          const sk = window.shiftKeyOf(new Date());
          const pass = {workerKey:'u_out1', fromZone:'outbound', toZone:'inbound', mode:'support', grantedBy:'7777', grantedAt: Date.now(), expiresAt: Date.now() + 3600000, active: true};
          const o = {}; o[sk] = {u_out1: pass};
          localStorage.setItem('jisu-temp-zone-passes-v1', JSON.stringify(o));
          window.jisuZoneSwitchChip.refresh();
        }""")
        await pg.wait_for_timeout(200)
        c1 = await pg.evaluate("() => { const c = document.getElementById('tzSwitchChip'); const cs = getComputedStyle(c); return {hidden: c.hidden, text: c.textContent.trim(), isReturn: c.classList.contains('is-return'), color: cs.color, bg: cs.backgroundColor}; }")
        check('E-1 홈 화면 — "입고 지원 중 · 바로 이동" 주황 칩 노출', c1['hidden'] is False and c1['text'] == '입고 지원 중 · 바로 이동' and c1['isReturn'] is False and c1['color'] == 'rgb(194, 65, 12)' and c1['bg'] == 'rgba(255, 247, 237, 0.94)', c1)
        shot6 = os.path.join(OUT, 'posco-m-temp-chip-home-412-20261219.png')
        await pg.screenshot(path=shot6)
        await kill_pwa(pg)
        await pg.click('#tzSwitchChip')
        await pg.wait_for_timeout(2600)
        await kill_pwa(pg)
        cur_url = pg.url
        await pg.wait_for_timeout(400)
        c2 = await pg.evaluate("() => { const c = document.getElementById('tzSwitchChip'); const cs = getComputedStyle(c); return {hidden: c.hidden, text: c.textContent.trim(), isReturn: c.classList.contains('is-return'), color: cs.color, bg: cs.backgroundColor, zone: new URLSearchParams(location.search).get('zone'), openZone: (document.querySelector('.hotspot-wrapper.is-open') || {}).id}; }")
        check('E-2 칩 클릭 → ?zone=inbound 이동 · "출고로 돌아가기" 파랑 칩',
              'zone=inbound' in cur_url and c2['zone'] == 'inbound' and c2['hidden'] is False and c2['text'] == '출고로 돌아가기' and c2['isReturn'] is True and c2['color'] == 'rgb(29, 78, 216)' and c2['bg'] == 'rgba(239, 246, 255, 0.94)',
              {'url': cur_url, **c2})
        shot7 = os.path.join(OUT, 'posco-m-temp-chip-return-412-20261219.png')
        await pg.screenshot(path=shot7)
        await kill_pwa(pg)
        await pg.click('#tzSwitchChip')
        await pg.wait_for_timeout(2000)
        check('E-3 돌아가기 칩 클릭 → ?zone=outbound 복귀', 'zone=outbound' in pg.url, pg.url)
        # 만료 패스 — 칩 숨김 · ?zone=inbound 에서 홈 자동 복귀
        await pg.evaluate("""() => {
          const sk = window.shiftKeyOf(new Date());
          const pass = {workerKey:'u_out1', fromZone:'outbound', toZone:'inbound', mode:'cover', grantedBy:'7777', grantedAt: Date.now() - 9000000, expiresAt: Date.now() - 1000, active: true};
          const o = {}; o[sk] = {u_out1: pass};
          localStorage.setItem('jisu-temp-zone-passes-v1', JSON.stringify(o));
        }""")
        await pg.goto(IDX + '?zone=inbound', wait_until='load')
        await pg.wait_for_timeout(3000)
        check('E-4 만료 패스로 ?zone=inbound 접근 → 홈(outbound)으로 자동 복귀 · 칩 숨김',
              'zone=outbound' in pg.url and await pg.evaluate("document.getElementById('tzSwitchChip').hidden === true"), pg.url)
        await pg.evaluate("localStorage.removeItem('jisu-temp-zone-passes-v1')")
        await ctx.close()

        # ══ A3. 작업자 360px(production-a 홈) — (+) 숨김 · 겹침 0 ══════════════
        ctx = await browser.new_context(viewport={'width': 360, 'height': 800}, device_scale_factor=1, is_mobile=True, has_touch=True)
        pg = await ctx.new_page()
        wire_errors(pg, 'worker-360')
        await pg.route(re.compile(r'^https?://'), route_handler)
        await pg.add_init_script(WORKER_PA_INIT)
        await pg.goto(IDX + '?zone=production-a', wait_until='load')
        await pg.wait_for_timeout(2600)
        await kill_pwa(pg)
        w360 = await pg.evaluate(MEASURE_JS, 'production-a')
        check('A-360-worker 생산A 360px 작업자 — 히어로 82px · 알약·제목 겹침 0 · (+) 숨김 · 읽기 전용',
              w360['open'] and w360['titleStr'] == 'PRODUCTION A' and not overlap(w360['titleText'], w360['pill']) and w360['titleText']['x'] >= w360['btn']['r'] - 1.5
              and w360['addStyle']['display'] == 'none' and w360['stackCursor'] == 'default' and inside(w360['pill'], w360['head']),
              {'title': w360['titleText'], 'pill': w360['pill'], 'btn': w360['btn'], 'add': w360['addStyle']})
        await ctx.close()

        await browser.close()

    check('F-1 pageerror 0', len([e for e in errors if 'pageerror' in e]) == 0, [e for e in errors if 'pageerror' in e][:3])
    check('F-2 콘솔 error 0 (차단 외부 리소스 제외)', len([e for e in errors if 'console' in e]) == 0, [e for e in errors if 'console' in e][:3])
    dbpush = [a for a in attempted if re.search(r'firebaseio\.com|firebasedatabase\.app|ntfy\.sh|/api/push', a['u'], re.I)]
    writes = [a for a in dbpush if a['m'].upper() not in ('GET', 'HEAD')]
    check('F-3 운영 DB 쓰기·실제 푸시·ntfy 발신 0 (차단 전 시도 기준)', len(writes) == 0, writes[:5])
    other_ng = [a for a in attempted if a['m'].upper() not in ('GET', 'HEAD') and not re.search(r'posco-m\.vercel\.app/api/session', a['u'], re.I)]
    check('F-4 그 밖의 외부 쓰기 0 (비-GET 은 기존 로그인 토큰 교환 /api/session 뿐)', len(other_ng) == 0 and len(dbpush) >= 0,
          {'total': len(attempted), 'db': len(dbpush), 'methods': sorted(set(a['m'] for a in attempted)), 'otherNG': other_ng[:5], 'session': len([a for a in attempted if '/api/session' in a['u']])})

    total = len(RESULT)
    ok = len([r for r in RESULT if r['ok']])
    print('\nTOTAL %d / PASS %d / FAIL %d' % (total, ok, total - ok))
    print('blocked-resource (차단 외부) %d건, attempted %d건' % (len(blocked), len(attempted)))
    out = {'mode': 'live' if LIVE_MODE else 'local', 'url': IDX, 'total': total, 'passed': ok, 'failed': total - ok,
           'results': RESULT, 'errors': errors, 'blocked': blocked[:30], 'attempted': attempted[:40]}
    with open(os.path.join(OUT, 'posco-m-allzones-hero-qa-20261219%s.json' % ('-live' if LIVE_MODE else '')), 'w', encoding='utf-8') as f:
        json.dump(out, f, ensure_ascii=False, indent=1)
    sys.exit(0 if ok == total else 1)


if __name__ == '__main__':
    asyncio.run(main())
