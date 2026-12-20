# -*- coding: utf-8 -*-
"""POSCO-M 헤더 실제 유화 붓터치 WebP + 선명한 한지 찢김 단면 밴드 — 격리 Chromium 라이브 QA (2026-12-20)

  · LIVE: https://coarfamily-cyber.github.io/POSCO-M/JISU/ 만 허용, 그 외 모든 외부 요청 차단(운영 DB 쓰기 0 · /api/push 0 · ntfy 0)
  · 저장소 파일 제공(fake) 없음 — 실제 GitHub Pages 응답만 사용한다.
  확인 항목
   A. 라이브 CSS 자산 — inbound-hdr-brush-day.webp / -night.webp HTTP 200 · 960×280
   B. PC 1440×900 관리자 · day/night 전환
      · 14개 구역 헤더 붓터치 wash background-image 에 day/night WebP 각각 포함 · 크림/피치(주간) 그라데이션 폴백 유지
      · 큰 S자 물결 viewBox 480×80 · 채움 path 14개 불변 · 찢김 단면 밴드 14개(fill url(#inbHeroBandGrad))
      · 데클 필터 #inbDeckleEdge(scale 4.3) 가 fill·band 모두 적용 · 웨이브 좌우 -6px
      · 밴드 그라데이션 stop: 주간 rgb(255,255,255)/rgb(247,243,234) · 야간 rgb(226,232,240)/rgb(203,213,225)
      · 야간 본문 채움 stop rgb(7,9,13)/rgb(6,7,10) · 헤더 붓터치 night WebP · 카드 OLED #06070a
   C. 모바일 412×915 작업자 ?zone=inbound · day/night — 동일 확인 + 대비
   D. 스크린샷 4장 (downloads/posco-m-day-brush-torn-mobile-20261220.png 등) + 픽셀 확인(야간 밴드 밝음 > 본문 어두움)
   E. pageerror 0 · 콘솔 error 0(차단 외부 제외) · 운영 DB 쓰기/실제 푸시 0
"""
import asyncio, json, os, re, sys, datetime, io
from playwright.async_api import async_playwright
from PIL import Image

ORIGIN = 'https://coarfamily-cyber.github.io/POSCO-M/JISU/'
OUT = '/workspace/downloads'
os.makedirs(OUT, exist_ok=True)
RESULT = []
PHOTO = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg=='
USERS = {'u_inb1': {'name': '최입고', 'zone': 'inbound', 'photo': PHOTO, 'status': 'approved', 'at': 3000, 'approvedAt': 3000}}
TODAY = datetime.datetime.now(datetime.timezone(datetime.timedelta(hours=9))).strftime('%Y-%m-%d')
ZONES = ['outbound', 'inbound', 'pitch', 'packaging', 'packaging-d', 'environment',
         'production-a', 'production-b', 'production-c', 'production-d',
         'production-e', 'production-f', 'production-g', 'production-h']
WAVE_PATH = 'M0,38 C55,54 110,63 175,64.5 C220,54 305,11 380,11 C415,11 455,22 480,34 L480,80 L0,80 Z'


def build_seed():
    cmds = [
        {'id': 'qa-1', 'target': 'inbound', 'kind': 'instruction', 'text': '구형화포장?', 'at': '00:00', 'day': TODAY},
        {'id': 'qa-2', 'target': 'inbound', 'kind': 'instruction', 'text': 'SH 36 TON', 'at': '00:00', 'day': TODAY},
        {'id': 'qa-n', 'target': 'inbound', 'kind': 'notice', 'text': '안전모·보호구 착용 필수', 'at': '08:00', 'day': TODAY},
    ]
    memos = [{'id': 'm1', 'target': 'inbound:09:00', 'tag': 'issue', 'text': '점검 필요 사항 테스트', 'at': '09:05', 'by': '김지수', 'day': TODAY, 'ack': False}]
    inb = {TODAY: {'shiftKey': TODAY + '-am', 'rows': [
        {'rid': 'r1', 'lot': 'LOT-2026-01', 'bag': 10, 'kg': 500, 'loc': '12가3456', 'worker': '김지수', 'at': '09:00'},
        {'rid': 'r2', 'lot': 'LOT-2026-02', 'bag': 8, 'kg': 400, 'loc': '34나5678', 'worker': '김지수', 'at': '09:30'}],
        'archivedRows': [], 'workState': 'work', 'round': 1}}
    env = {'u': {'1,2': {'subs': {'분체': {'s': 'work'}, '충진기': {'s': ''}, '포장기': {'s': ''}, '소성로': {'s': ''}}}}, 'a': {'s': '', 'subs': {}}, 'round': 1}
    return {'jisu-commands-v1': cmds, 'jisu-memos-v1': memos, 'jisu-inbound-records-v1': inb, 'jisu-env-v1': env}


def init_js(kind, pref='day'):
    seeds = json.dumps(build_seed(), ensure_ascii=False)
    if kind == 'admin':
        s = "localStorage.setItem('jisu-admin-session-v1',JSON.stringify({role:'dev',id:'7777',sid:'qa-brush',device:'desktop',at:1}));"
    else:
        s = "localStorage.setItem('jisu-worker-session-v1',JSON.stringify({key:'u_inb1',name:'최입고',zone:'inbound',at:3000,loggedAt:Date.now()}));"
    return ("try{var d=new Date(Date.now()+9*3600000);sessionStorage.setItem('jisu-auto-excel-asked',"
            "d.getUTCFullYear()+'-'+String(d.getUTCMonth()+1).padStart(2,'0')+'-'+String(d.getUTCDate()).padStart(2,'0')"
            "+(d.getUTCHours()>=18?'-pm':'-am'));localStorage.setItem('jisu-inbound-theme-pref','" + pref + "');"
            "localStorage.setItem('jisu-auth-users-v1',JSON.stringify(" + json.dumps(USERS, ensure_ascii=False) + "));"
            "var __SEED__=" + seeds + ";Object.keys(__SEED__).forEach(function(k){localStorage.setItem(k,JSON.stringify(__SEED__[k]));});"
            + s + "localStorage.setItem('jisu-user','김지수');}catch(e){}")


INFO_JS = r"""() => {
  const root = document.documentElement;
  const night = root.classList.contains('ib-night-glow');
  const zones = {};
  document.querySelectorAll('.hotspot-wrapper[id^="hotspot-"]').forEach(w => {
    const z = w.id.replace('hotspot-', '');
    const hdr = w.querySelector(':scope > .expand-card > .enscape-header');
    const wv = hdr && hdr.querySelector('svg.inb-hero-wave');
    const wash = hdr && hdr.querySelector('.inb-hdr-brush-wash');
    const fill = wv && wv.querySelector('.inb-torn-wave-fill');
    const band = wv && wv.querySelector('.inb-torn-wave-band');
    const paths = wv ? [...wv.querySelectorAll(':scope > path')] : [];
    zones[z] = {
      wrap: hdr ? hdr.querySelectorAll(':scope > .inb-hdr-brush-wrap').length : 0,
      washBg: wash ? getComputedStyle(wash).backgroundImage.slice(0, 260) : null,
      viewBox: wv ? wv.getAttribute('viewBox') : null,
      pathCount: paths.length,
      fillD: fill ? fill.getAttribute('d') : null,
      fillFilter: fill ? getComputedStyle(fill).filter : null,
      bandD: band ? band.getAttribute('d') : null,
      bandFill: band ? getComputedStyle(band).fill : null,
      bandFilter: band ? getComputedStyle(band).filter : null,
      waveLeft: wv ? getComputedStyle(wv).left : null,
      waveH: wv ? getComputedStyle(wv).height : null,
    };
  });
  const stops = id => [...document.querySelectorAll('#' + id + ' stop')].map(s => ({ c: getComputedStyle(s).stopColor, o: getComputedStyle(s).stopOpacity }));
  const card = document.querySelector('#hotspot-inbound > .expand-card');
  const filterEl = document.querySelector('#inbDeckleEdge');
  const dm = filterEl ? filterEl.querySelector('feDisplacementMap') : null;
  const bandEl = document.querySelector('#inbDeckleBand');
  const bandScales = bandEl ? [...bandEl.querySelectorAll('feDisplacementMap')].map(x => x.getAttribute('scale')) : [];
  const bandBlur = bandEl && bandEl.querySelector('feGaussianBlur') ? bandEl.querySelector('feGaussianBlur').getAttribute('stdDeviation') : null;
  return {
    night, zones,
    waveStops: stops('inbHeroWaveGrad'), bandStops: stops('inbHeroBandGrad'),
    deckleScale: dm ? dm.getAttribute('scale') : null,
    bandScales, bandBlur,
    cardBg: card ? getComputedStyle(card).backgroundImage.slice(0, 220) : null,
    bandClassCount: document.querySelectorAll('.inb-torn-wave-band').length,
    fillClassCount: document.querySelectorAll('.inb-torn-wave-fill').length,
    rimCount: document.querySelectorAll('.inb-torn-wave-rim').length,
  };
}"""


def check(name, ok, detail=''):
    RESULT.append({'name': name, 'ok': bool(ok), 'detail': str(detail)[:700]})
    print(('OK   ' if ok else 'FAIL ') + name + ((' — ' + str(detail)[:300]) if detail else ''))


def lum_list(im, box):
    r = im.crop(box)
    px = list(r.getdata())
    return sorted(0.2126 * p[0] + 0.7152 * p[1] + 0.0722 * p[2] for p in px)


def avg_lum(im, box):
    ls = lum_list(im, box)
    return round(sum(ls) / max(1, len(ls)), 1)


def pct_lum(im, box, pct):
    ls = lum_list(im, box)
    return round(ls[min(len(ls) - 1, max(0, int(len(ls) * pct)))], 1)


async def main():
    errors, blocked, attempted, dangerous = [], [], [], []

    def make_route():
        async def h(route):
            req = route.request; u = req.url
            if u.startswith(ORIGIN):
                await route.continue_(); return
            if u.startswith(('data:', 'blob:', 'about:')):
                await route.continue_(); return
            attempted.append({'m': req.method, 'u': u[:160]})
            if req.method not in ('GET', 'HEAD', 'OPTIONS') and any(k in u for k in ('firebaseio', 'firebasedatabase', '/api/push', 'ntfy', 'fcm.googleapis')):
                dangerous.append({'m': req.method, 'u': u[:180]})
            if 'ntfy' in u and req.method not in ('GET', 'HEAD', 'OPTIONS'):
                dangerous.append({'m': req.method, 'u': u[:180]})
            await route.abort()
        return h

    def wire(pg, tag):
        pg.on('pageerror', lambda e: errors.append('%s pageerror: %s' % (tag, e)))
        def on_console(m):
            if m.type == 'error':
                t = m.text[:200]
                if any(k in t for k in ('Failed to load resource', 'ERR_FAILED', 'net::ERR', 'ERR_ABORTED', 'WebSocket')):
                    blocked.append('%s: %s' % (tag, t))
                else:
                    errors.append('%s console: %s' % (tag, t))
        pg.on('console', on_console)

    async def kill_pwa(pg):
        try:
            await pg.evaluate("() => { const b=document.getElementById('jisuPwaBanner'); if(b&&b.parentNode) b.parentNode.removeChild(b); }")
        except Exception:
            pass

    async def open_zone(pg, z, wait=650):
        await pg.evaluate("z => { const b=document.querySelector('#mapStage [data-toggle-zone=\"'+z+'\"]'); if(b) b.click(); }", z)
        await pg.wait_for_timeout(wait)

    async def close_zone(pg):
        await pg.evaluate("() => { const x=document.querySelector('.hotspot-wrapper.is-open .enscape-close-x'); if(x) x.click(); }")
        await pg.wait_for_timeout(200)

    def expect_common(info, theme, tag):
        zs = info['zones']
        check(tag + ' 14개 구역 존재 · 헤더 붓터치 래퍼 1개', len(zs) == 14 and all(v['wrap'] == 1 for v in zs.values()), len(zs))
        want_img = 'inbound-hdr-brush-%s.webp' % ('night' if theme == 'night' else 'day')
        bad_wash = [z for z, v in zs.items() if want_img not in (v['washBg'] or '') or 'url(' not in (v['washBg'] or '')]
        check(tag + ' 14개 구역 붓터치 wash 가 실제 WebP(%s)를 cover 로 참조' % want_img, not bad_wash, bad_wash[:5])
        bad_wave = [z for z, v in zs.items() if v['viewBox'] != '0 0 480 80' or v['fillD'] != WAVE_PATH or v['pathCount'] != 2
                    or 'inbDeckleEdge' not in (v['fillFilter'] or '') or 'inbDeckleBand' not in (v['bandFilter'] or '')
                    or 'inbHeroBandGrad' not in (v['bandFill'] or '') or v['waveLeft'] != '-6px']
        check(tag + ' 14개 구역 큰 S자 물결(480×80·경로 불변) + 밴드 1개(총 path 2개) + fill·band 데클 필터 + 좌우 -6px', not bad_wave, {k: zs[k] for k in bad_wave[:2]})
        check(tag + ' 데클 3단 변위(5.4/3.2/1.5) + 밴드 전용 블러 0.16 · 밴드 14개 · 기존 rim 0개', info['deckleScale'] == '5.4' and info['bandScales'] == ['5.4', '3.2', '1.5'] and info['bandBlur'] == '0.16' and info['bandClassCount'] == 14 and info['fillClassCount'] == 14 and info['rimCount'] == 0,
              {'scale': info['deckleScale'], 'bandScales': info['bandScales'], 'blur': info['bandBlur'], 'band': info['bandClassCount'], 'fill': info['fillClassCount'], 'rim': info['rimCount']})
        return zs

    async with async_playwright() as p:
        browser = await p.chromium.launch(args=['--no-sandbox'])

        # A. 라이브 자산 확인
        ctx = await browser.new_context(viewport={'width': 1440, 'height': 900}, device_scale_factor=1)
        pg = await ctx.new_page(); wire(pg, 'asset')
        await pg.route(re.compile(r'^https?://'), make_route())
        await pg.goto(ORIGIN + 'assets/inbound-hdr-brush-day.webp', wait_until='load'); await pg.wait_for_timeout(300)
        dims = await pg.evaluate("""async () => { const out = {}; for (const n of ['day','night']) { const r = await fetch('./inbound-hdr-brush-' + n + '.webp', {cache:'no-store'}); const b = await r.blob(); const bmp = await createImageBitmap(b); out[n] = {status: r.status, size: b.size, w: bmp.width, h: bmp.height}; } return out; }""")
        check('A-1 라이브 붓터치 WebP 2종 — HTTP 200 · 960×280 · 20~200KB', all(dims[n]['status'] == 200 and dims[n]['w'] == 960 and dims[n]['h'] == 280 and 20000 <= dims[n]['size'] <= 200000 for n in ('day', 'night')), dims)
        await ctx.close()

        # B. PC 1440×900 관리자 — day / night
        for theme in ('day', 'night'):
            ctx = await browser.new_context(viewport={'width': 1440, 'height': 900}, device_scale_factor=1)
            pg = await ctx.new_page(); wire(pg, 'pc-' + theme)
            await pg.route(re.compile(r'^https?://'), make_route())
            await pg.add_init_script(init_js('admin', theme))
            await pg.goto(ORIGIN, wait_until='load'); await pg.wait_for_timeout(3200); await kill_pwa(pg)
            await pg.evaluate("t => window.setInboundTheme(t)", theme); await pg.wait_for_timeout(450)
            info = await pg.evaluate(INFO_JS)
            expect_common(info, theme, 'B-%s PC' % theme)
            if theme == 'day':
                bst = [s['c'] for s in info['bandStops']]
                wst = [s['c'] for s in info['waveStops']]
                check('B-day 밴드 그라디언트 stop #ffffff→#f8f4ea · 본문 채움 크림 #faf7e6/#f9f6e7',
                      bst == ['rgb(255, 255, 255)', 'rgb(248, 244, 234)'] and wst == ['rgb(250, 247, 230)', 'rgb(250, 247, 230)', 'rgb(249, 246, 231)'], {'band': bst, 'wave': wst})
            else:
                bst = [s['c'] for s in info['bandStops']]
                wst = [s['c'] for s in info['waveStops']]
                check('B-night 밴드 밝은 회백색 #f1f5f9→#cfd8e3 · 본문 OLED 딥 블랙 #07090d→#06070a · 카드 #06070a',
                      bst == ['rgb(241, 245, 249)', 'rgb(207, 216, 227)'] and wst == ['rgb(7, 9, 13)', 'rgb(7, 9, 13)', 'rgb(6, 7, 10)'] and 'rgb(6, 7, 10)' in (info['cardBg'] or ''),
                      {'band': bst, 'wave': wst, 'card': info['cardBg']})
            await open_zone(pg, 'inbound', 750)
            shot = os.path.join(OUT, 'posco-m-%s-brush-torn-pc-20261220.png' % theme)
            await pg.screenshot(path=shot)
            check('B-%s PC INBOUND 스크린샷 저장' % theme, os.path.getsize(shot) > 20000, shot)
            im = Image.open(shot).convert('RGB')
            geo = await pg.evaluate("""() => { const r=document.querySelector('#hotspot-inbound > .expand-card').getBoundingClientRect(); return [Math.round(r.x), Math.round(r.y), Math.round(r.width), Math.round(r.height)]; }""")
            # 헤더 아래 본문(카드 상단 1/4) 평균 밝기 : 주간 밝음 / 야간 어두움
            body = (max(0, geo[0] + 20), max(0, geo[1] + 150), min(1440, geo[0] + geo[2] - 20), min(900, geo[1] + 320))
            med = pct_lum(im, body, 0.5)
            p10 = pct_lum(im, body, 0.10)
            if theme == 'day':
                check('B-day PC 본문 중앙값 밝기 > 190 (밝은 종이 본문)', med > 190, {'median': med, 'p10': p10, 'box': body})
            else:
                check('B-night PC 본문 바탕 p10 < 28 · 중앙값 < 70 (OLED 매트 블랙 바탕, 카드·배너 포함 영역)', p10 < 28 and med < 70, {'median': med, 'p10': p10, 'box': body})
            # 다른 구역(OUTBOUND) 도 같은 붓터치·밴드가 보이는지 열어 확인
            await close_zone(pg)
            await open_zone(pg, 'outbound', 700)
            o = await pg.evaluate("""() => { const w=document.querySelector('#hotspot-outbound'); const h=w.querySelector('.enscape-header'); const b=w.querySelector('.inb-torn-wave-band'); const ws=w.querySelector('.inb-hdr-brush-wash'); return {wash:getComputedStyle(ws).backgroundImage.slice(0,120), band:!!b, bandFilter:getComputedStyle(b).filter}; }""")
            want = 'inbound-hdr-brush-%s.webp' % theme
            check('B-%s OUTBOUND 헤더도 같은 WebP 붓터치·밴드' % theme, want in o['wash'] and o['band'] and 'inbDeckleBand' in o['bandFilter'], o)
            await pg.evaluate("() => window.setInboundTheme('auto')")
            await ctx.close()

        # C. 모바일 412×915 작업자 ?zone=inbound — day / night
        for theme in ('day', 'night'):
            ctx = await browser.new_context(viewport={'width': 412, 'height': 915}, device_scale_factor=2, is_mobile=True, has_touch=True)
            pg = await ctx.new_page(); wire(pg, 'm412-' + theme)
            await pg.route(re.compile(r'^https?://'), make_route())
            await pg.add_init_script(init_js('worker', theme))
            await pg.goto(ORIGIN + '?zone=inbound', wait_until='load'); await pg.wait_for_timeout(3200); await kill_pwa(pg)
            await pg.evaluate("t => window.setInboundTheme(t)", theme); await pg.wait_for_timeout(450)
            info = await pg.evaluate(INFO_JS)
            expect_common(info, theme, 'C-%s 모바일' % theme)
            vis = await pg.evaluate("""() => { const w=document.querySelector('#hotspot-inbound .inb-hero-wave'); const h=document.querySelector('#hotspot-inbound .enscape-header'); const wr=w.getBoundingClientRect(), hr=h.getBoundingClientRect(); const ws=document.querySelector('#hotspot-inbound .inb-hdr-brush-wash'); const bgi=getComputedStyle(ws).backgroundImage; return {wzo:document.body.classList.contains('worker-zone-only'), waveH:getComputedStyle(w).height, waveW:Math.round(wr.width), hdrW:Math.round(hr.width), washOk:bgi.includes('inbound-hdr-brush-')}; }""")
            check('C-%s 모바일 412 풀스크린 · 웨이브 52px · 헤더 폭 일치 · 붓터치 WebP' % theme,
                  vis['wzo'] and vis['waveH'] == '52px' and vis['hdrW'] == 412 and vis['washOk'], vis)
            shot = os.path.join(OUT, 'posco-m-%s-brush-torn-mobile-20261220.png' % theme)
            await pg.screenshot(path=shot)
            check('C-%s 모바일 INBOUND 스크린샷 저장' % theme, os.path.getsize(shot) > 20000, shot)
            im = Image.open(shot).convert('RGB')
            hr = await pg.evaluate("""() => { const r=document.querySelector('#hotspot-inbound .enscape-header').getBoundingClientRect(); return [r.x, r.y, r.width, r.height]; }""")
            # 헤더 상단 붓터치 영역 밝기(2x 스케일) — 강아지 사진이 있는 왼쪽을 피해 오른쪽 절반만 샘플
            hx, hy, hw, hh = [int(v * 2) for v in hr]
            head_l = avg_lum(im, (hx + int(hw * 0.45), max(0, hy + 8), hx + hw - 120, max(40, hy + 56)))
            body_box = (40, max(0, hy + hh + 80), 780, min(im.size[1], hy + hh + 300))
            body_p25 = pct_lum(im, body_box, 0.25)
            body_med = pct_lum(im, body_box, 0.5)
            if theme == 'day':
                check('C-day 모바일 헤더는 밝은 유화(>160)·본문도 밝은 크림(중앙값>200)', head_l > 160 and body_med > 200, {'head': head_l, 'bodyMed': body_med})
            else:
                check('C-night 모바일 헤더는 어두운 차콜 유화(<110)·본문 바탕은 더 깊은 딥 블랙(p25<30, 본문<헤더)', head_l < 110 and body_p25 < 30 and body_p25 < head_l, {'head': head_l, 'bodyP25': body_p25, 'bodyMed': body_med})
            await pg.evaluate("() => window.setInboundTheme('auto')")
            await ctx.close()

        await browser.close()

    check('E-1 pageerror 0', len([e for e in errors if 'pageerror' in e]) == 0, [e for e in errors if 'pageerror' in e][:4])
    check('E-2 콘솔 error 0(차단 외부 제외)', len(errors) == 0, errors[:4])
    check('E-3 운영 DB 쓰기·실제 /api/push·ntfy 요청 0', len(dangerous) == 0, dangerous[:4])
    print('ext attempted:', len(attempted), 'blocked console:', len(blocked))
    fails = [r for r in RESULT if not r['ok']]
    print('RESULT %d/%d PASS' % (len(RESULT) - len(fails), len(RESULT)))
    if fails:
        print('FAILED:', json.dumps(fails, ensure_ascii=False)[:2500])
    print(json.dumps({'live': True, 'pass': len(RESULT) - len(fails), 'total': len(RESULT), 'errors': errors[:5]}, ensure_ascii=False))
    sys.exit(1 if fails else 0)


asyncio.run(main())
