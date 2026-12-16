# -*- coding: utf-8 -*-
"""비·눈 '화면 전체 숲' 적용 검증 — 격리 Chromium(외부 http/https 전면 차단).

확인(1920×1080 · 412×915 · 키오스크 · 작업자 구역)
  ① 비 상태에서 대기 비네팅·빗줄기 판이 화면 전체(0,0,vw,vh)를 덮는다(데스크탑)
  ② 캔버스 픽셀 크기 = 화면 크기(1:1) — 그리기 좌표가 어긋나지 않는다
  ③ 지도 카드 위쪽 가장자리에 밝기 단차가 없다(스크린샷 세로 밝기 단면, 최대 단차 기준)
  ④ 상단 붉게 칠한 숲(헤더 뒤)에 빗줄기가 실제로 지나간다(캔버스 위 픽셀 흔들림 비교: 비 vs 맑음)
  ⑤ 상단 검색창·사이드바 버튼·구역 알약 클릭이 그대로(elementFromPoint)
  ⑥ 사이드바·헤더는 판보다 위(z-index) — 글자 가독성 유지
  ⑦ 폰·키오스크는 판이 지도 카드 안 그대로(데스크탑 전용 규칙)
  ⑧ 콘솔 오류 0 · 가로 넘침 0

실행: LD_LIBRARY_PATH=/workspace/tmp/dlibs/root/usr/lib/x86_64-linux-gnu \
      python3 work/rain_fullscreen_qa.py [--live]
"""
import argparse
import asyncio
import http.server
import io
import json
import os
import socket
import threading

from PIL import Image
import numpy as np
from playwright.async_api import async_playwright

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
OUT = '/workspace/downloads'

INIT = """
try {
  localStorage.setItem('jisu-admin-session-v1', JSON.stringify({role:'dev', id:'7777', sid:'rainfs-qa', device:'desktop', at:Date.now()}));
  localStorage.setItem('jisu-user', '7777'); localStorage.setItem('jisu-auth', '1');
  localStorage.setItem('jisu-map-style-v1', '1');
  var parts = {};
  new Intl.DateTimeFormat('en-CA', {timeZone:'Asia/Seoul', year:'numeric', month:'2-digit', day:'2-digit', hour:'2-digit', minute:'2-digit', hour12:false})
    .formatToParts(new Date()).forEach(function(x){ parts[x.type] = x.value; });
  var hh = Number(parts.hour === '24' ? 0 : parts.hour);
  localStorage.setItem('jisu-auto-excel-shift', parts.year + '-' + parts.month + '-' + parts.day + (hh >= 18 ? '-pm' : (hh >= 8 ? '-am' : '')));
} catch (e) {}
"""

CLEAN = """() => {
  document.dispatchEvent(new KeyboardEvent('keydown', {key:'Escape', bubbles:true}));
  document.querySelectorAll('button').forEach(b => {
    const t = (b.textContent || '').trim();
    if (t === '취소' && b.offsetParent !== null) { try { b.click(); } catch (e) {} }
  });
  document.querySelectorAll('.jisu-dl-toast').forEach(el => el.remove());
  var pw = document.getElementById('jisuPwaBanner'); if (pw) pw.remove();
  document.querySelectorAll('#pwaInstallBanner, .pwa-install-banner').forEach(el => el.remove());
}"""

MEASURE = """() => {
  const r = el => { if (!el) return null; const b = el.getBoundingClientRect();
                    return {x: Math.round(b.x), y: Math.round(b.y), w: Math.round(b.width), h: Math.round(b.height)}; };
  const st = document.getElementById('mapStage');
  const fx = st.querySelector('.weather-fx');
  const atmo = st.querySelector('.atmo-overlay');
  const cs = fx ? getComputedStyle(fx) : null;
  const aside = document.querySelector('aside.cmd-side');
  const header = document.querySelector('body > header');
  const pill = st.querySelector('button.hotspot-pill[data-toggle-zone]');
  const search = document.querySelector('.hdr-search-wrap input, #hdrSearch, input[type="search"]');
  const sideBtn = aside ? aside.querySelector('button, .ob-stack-btn, a') : null;
  const hit = el => {
    if (!el) return null;
    const b = el.getBoundingClientRect();
    const n = document.elementFromPoint(b.x + b.width / 2, b.y + b.height / 2);
    return {same: !!(n && (n === el || el.contains(n) || n.contains(el))),
            got: n ? (n.tagName + '.' + String(n.className || '').split(' ').slice(0, 3).join('.')) : null};
  };
  return {
    vw: innerWidth, vh: innerHeight,
    docSW: document.documentElement.scrollWidth,
    weather: st.getAttribute('data-weather'),
    fxRect: r(fx), atmoRect: r(atmo), stageRect: r(st),
    fxCanvas: fx ? {w: fx.width, h: fx.height} : null,
    fxPos: cs ? cs.position : null, fxPE: cs ? cs.pointerEvents : null, fxZ: cs ? cs.zIndex : null,
    atmoOpacity: atmo ? getComputedStyle(atmo).opacity : null,
    atmoZ: atmo ? getComputedStyle(atmo).zIndex : null,
    asideZ: aside ? getComputedStyle(aside).zIndex : null,
    headerZ: header ? getComputedStyle(header).zIndex : null,
    bodyBg: getComputedStyle(document.body).backgroundImage.slice(0, 120),
    pillHit: hit(pill), searchHit: hit(search), sideHit: hit(sideBtn),
    pillZ: pill ? getComputedStyle(pill).zIndex : null,
    canvasTop: (function(){   // 캔버스가 화면 맨 위(숲 띠)까지 덮는지 — 그 자리의 실제 요소
      const n = document.elementFromPoint(Math.round(innerWidth * 0.62), Math.round(innerHeight * 0.055));
      return n ? (n.tagName + '#' + (n.id || '') + '.' + String(n.className || '').split(' ').slice(0, 2).join('.')) : null;
    })()
  };
}"""


def free_port():
    s = socket.socket(); s.bind(('127.0.0.1', 0)); p = s.getsockname()[1]; s.close(); return p


def serve_local(directory):
    port = free_port()

    class Q(http.server.SimpleHTTPRequestHandler):
        def __init__(self, *a, **k):
            super().__init__(*a, directory=directory, **k)

        def log_message(self, *a):
            pass

    srv = http.server.ThreadingHTTPServer(('127.0.0.1', port), Q)
    threading.Thread(target=srv.serve_forever, daemon=True).start()
    return srv, 'http://127.0.0.1:%d/index.html' % port


def lum_rows(path, x0, x1, y0, y1, step=10):
    a = np.array(Image.open(path).convert('RGB')).astype(float)
    rows = []
    for y in range(y0, y1, step):
        c = a[y:y + step, x0:x1]
        rows.append((y, round(float(0.2126 * c[:, :, 0].mean() + 0.7152 * c[:, :, 1].mean() + 0.0722 * c[:, :, 2].mean()), 1)))
    return rows


def band_stats(path, box):
    a = np.array(Image.open(path).convert('RGB')).astype(float)
    x0, y0, x1, y1 = box
    c = a[y0:y1, x0:x1]
    rgb = [round(float(v), 1) for v in (c[:, :, 0].mean(), c[:, :, 1].mean(), c[:, :, 2].mean())]
    L = round(float(0.2126 * rgb[0] + 0.7152 * rgb[1] + 0.0722 * rgb[2]), 1)
    # 고주파(빗줄기) 에너지: 이웃 픽셀 차이의 평균
    g = c.mean(axis=2)
    hf = round(float(np.abs(np.diff(g, axis=1)).mean()), 2)
    return rgb, L, hf


def band_diff(p_shown, p_hidden, box):
    """같은 배경에서 '빗줄기 판만' 감췄을 때와의 픽셀 차이 — 판이 그 밴드에 실제로 그리는지."""
    a = np.array(Image.open(p_shown).convert('RGB')).astype(float)
    b = np.array(Image.open(p_hidden).convert('RGB')).astype(float)
    x0, y0, x1, y1 = box
    d = np.abs(a[y0:y1, x0:x1] - b[y0:y1, x0:x1]).max(axis=2)
    return {'max': round(float(d.max()), 1), 'px_gt6': int((d > 6).sum()), 'px_gt20': int((d > 20).sum())}


async def main():
    ap = argparse.ArgumentParser()
    ap.add_argument('--live', action='store_true')
    args = ap.parse_args()

    srv = None
    if args.live:
        url = 'https://coarfamily-cyber.github.io/POSCO-M/JISU/'
    else:
        srv, url = serve_local(os.path.join(ROOT, 'JISU'))

    res = {'url': url, 'checks': {}, 'shots': {}}
    fails = []

    def check(name, cond, detail=''):
        res['checks'][name] = {'ok': bool(cond), 'detail': detail}
        if not cond:
            fails.append('%s :: %s' % (name, detail))
        print(('  ok   ' if cond else '  FAIL ') + name + ('  ' + str(detail) if detail != '' else ''))

    async with async_playwright() as p:
        browser = await p.chromium.launch()
        for name, w, h in (('pc', 1920, 1080), ('m412', 412, 915)):
            ctx = await browser.new_context(viewport={'width': w, 'height': h},
                                            device_scale_factor=1, timezone_id='Asia/Seoul')
            page = await ctx.new_page()
            console, pageerrors = [], []
            page.on('console', lambda m: console.append(m.text[:160]) if m.type == 'error' else None)
            page.on('pageerror', lambda e: pageerrors.append(str(e)[:200]))
            await page.add_init_script(INIT)

            async def block(route):
                await route.abort()

            async def route_local(route):
                if '127.0.0.1' in route.request.url:
                    await route.continue_()
                else:
                    await route.abort()

            if args.live:
                host = 'coarfamily-cyber.github.io'

                async def route_live(route):
                    if host in route.request.url:
                        await route.continue_()
                    else:
                        await route.abort()

                await page.route('http://**', block)
                await page.route('https://**', route_live)
            else:
                await page.route('http://**', route_local)
                await page.route('https://**', block)

            await page.goto(url, wait_until='load', timeout=60000)
            await page.wait_for_timeout(2500)
            await page.evaluate(CLEAN)
            await page.wait_for_timeout(300)

            # ── 맑음 먼저: 상단 숲 띠의 고주파(빗줄기) 기준값
            await page.evaluate("() => { try { window.jisuWeatherFx.apply('clear'); } catch(e){} }")
            await page.wait_for_timeout(1300)
            if name == 'pc':
                await page.screenshot(path=os.path.join(OUT, 'rainfs-clear-pc.png'))
                res['shots']['clear'] = band_stats(os.path.join(OUT, 'rainfs-clear-pc.png'), (500, 62, 1900, 112))

            await page.evaluate("() => { try { window.jisuWeatherFx.apply('rain'); } catch(e){} }")
            await page.wait_for_timeout(1800)
            info = await page.evaluate(MEASURE)
            res['shots'][name] = info

            if name == 'pc':
                # 빗줄기 판을 잠시 감춰(검사용 DOM 조작, 파일에는 없음) '같은 숲 배경'에서 빗줄기만의 차이를 잰다
                await page.evaluate("() => { const fx=document.querySelector('#mapStage > .weather-fx'); if(fx) fx.style.display='none'; }")
                await page.wait_for_timeout(700)
                await page.screenshot(path=os.path.join(OUT, 'rainfs-rain-nofx-pc.png'))
                res['shots']['rain_nofx'] = band_stats(os.path.join(OUT, 'rainfs-rain-nofx-pc.png'), (500, 62, 1900, 112))
                await page.evaluate("() => { const fx=document.querySelector('#mapStage > .weather-fx'); if(fx) fx.style.display=''; }")
                await page.wait_for_timeout(900)
            if name == 'pc':
                check('pc: 비 상태', info['weather'] == 'rain', info['weather'])
                check('pc: 비네팅 판 = 화면 전체', info['atmoRect'] == {'x': 0, 'y': 0, 'w': w, 'h': h}, info['atmoRect'])
                check('pc: 빗줄기 판 = 화면 전체', info['fxRect'] == {'x': 0, 'y': 0, 'w': w, 'h': h}, info['fxRect'])
                check('pc: 빗줄기 판 고정(fixed)', info['fxPos'] == 'fixed', info['fxPos'])
                check('pc: 캔버스 픽셀 = 화면 크기', info['fxCanvas'] == {'w': w, 'h': h}, info['fxCanvas'])
                check('pc: 판은 클릭을 받지 않는다', info['fxPE'] == 'none', info['fxPE'])
                check('pc: 판은 지도 사진 위(z 이전 4 그대로)·버튼 아래', info['fxZ'] == '4' and info['pillZ'] in ('15', '25', 'auto'), [info['fxZ'], info['pillZ']])
                check('pc: 사이드바·헤더가 판보다 위', int(info['asideZ'] or 0) > int(info['fxZ'] or 0)
                      and int(info['headerZ'] or 0) > int(info['fxZ'] or 0), [info['asideZ'], info['headerZ']])
                check('pc: 숲 배경이 비 판', 'forest-bg-rain' in (info['bodyBg'] or ''), info['bodyBg'])
                check('pc: 상단 숲 자리 클릭 = 판이 아니라 지도/배경', 'atmo-overlay' not in (info['canvasTop'] or '')
                      and 'weather-fx' not in (info['canvasTop'] or ''), info['canvasTop'])
                check('pc: 구역 알약 클릭 통과', bool(info['pillHit'] and info['pillHit']['same']), info['pillHit'])
                check('pc: 상단 검색창 클릭 통과', bool(info['searchHit'] and info['searchHit']['same']), info['searchHit'])
                check('pc: 사이드바 버튼 클릭 통과', bool(info['sideHit'] and info['sideHit']['same']), info['sideHit'])
                check('pc: 가로 넘침 0', info['docSW'] == info['vw'], [info['docSW'], info['vw']])
                shot = os.path.join(OUT, 'rainfs-rain-pc.png')
                await page.screenshot(path=shot)
                res['shots']['rain'] = band_stats(shot, (500, 62, 1900, 112))
                # 상단 숲 띠에 빗줄기가 실제로 지나가는지 — 같은 배경에서 판만 감춘 화면과 픽셀 비교
                #   (밴드 = 헤더 글자·검색창 아래, 지도 카드 위쪽 = 붉게 칠한 바깥 숲)
                res['shots']['streak_diff'] = band_diff(shot, os.path.join(OUT, 'rainfs-rain-nofx-pc.png'), (500, 62, 1900, 112))
                sd = res['shots']['streak_diff']
                # 같은 화면의 '지도 안' 밴드와 밀도 비교 — 숲도 지도와 같은 밀도로 내리는지
                md = band_diff(shot, os.path.join(OUT, 'rainfs-rain-nofx-pc.png'), (500, 300, 1900, 350))
                res['shots']['streak_diff_map'] = md
                dens_f = sd['px_gt6'] / float(1400 * 50)
                dens_m = md['px_gt6'] / float(1400 * 50)
                res['shots']['streak_density'] = {'forest': round(dens_f, 5), 'map': round(dens_m, 5)}
                check('pc: 상단 숲 띠에 빛줄기가 그려진다(판 감춤 대비 픽셀 차)',
                      sd['px_gt20'] >= 30 and sd['max'] >= 15, sd)
                check('pc: 숲 띠 빗줄기 밀도 = 지도 안과 비슷(0.4~2.5배)',
                      dens_m > 0 and 0.4 <= dens_f / dens_m <= 2.5, res['shots']['streak_density'])
                res['shots']['hf'] = {'hidden': res['shots']['rain_nofx'][2], 'shown': res['shots']['rain'][2]}
                # 지도 카드 위쪽 경계(top) 근처의 세로 밝기 단면 — 경계 ±40px 안 최대 단차
                top = int((info['stageRect'] or {}).get('y', 123))
                rows = lum_rows(shot, 500, 1900, max(0, top - 50), top + 50)
                steps = [round(abs(rows[i + 1][1] - rows[i][1]), 1) for i in range(len(rows) - 1)]
                res['shots']['seamRows'] = rows
                res['shots']['seamMaxStep'] = max(steps) if steps else None
                check('pc: 지도 위쪽 경계 밝기 단차 8 이내(±50px)', max(steps) <= 8, {'max': max(steps), 'steps': steps})
                # 숲 띠와 지도 안쪽 톤이 이어지는지(색)
                above = band_stats(shot, (700, max(0, top - 55), 1500, max(1, top - 10)))
                below = band_stats(shot, (700, top + 25, 1500, top + 70))
                d = round(abs(above[1] - below[1]), 1)
                res['shots']['tone'] = {'above_rgb': above[0], 'above_L': above[1],
                                        'below_rgb': below[0], 'below_L': below[1], 'dL': d}
                check('pc: 숲 띠 ↔ 지도 위쪽 밝기 차 10 이내', d <= 10, res['shots']['tone'])
            else:
                st = info['stageRect'] or {}
                check('m412: 비 상태', info['weather'] == 'rain', info['weather'])
                check('m412: 판이 지도 카드 안 그대로(화면 전체 아님)', info['fxRect'] != {'x': 0, 'y': 0, 'w': w, 'h': h}
                      and abs((info['fxRect'] or {}).get('w', 0) - st.get('w', -1)) <= 2, [info['fxRect'], st])
                check('m412: 캔버스 픽셀 = 지도 카드 크기', (info['fxCanvas'] or {}).get('w') == (info['fxRect'] or {}).get('w'), [info['fxCanvas'], info['fxRect']])
                check('m412: 가로 넘침 0', info['docSW'] == info['vw'], [info['docSW'], info['vw']])
                await page.evaluate("() => { const st=document.getElementById('mapStage'); if(st) st.scrollIntoView({block:'center'}); }")
                await page.wait_for_timeout(600)
                await page.screenshot(path=os.path.join(OUT, 'rainfs-rain-412.png'))
            check('%s: 콘솔 오류 0' % name, len(console) == 0, console[:3])
            check('%s: 페이지 예외 0' % name, len(pageerrors) == 0, pageerrors[:3])
            await ctx.close()

        # ── 키오스크: 화면 전체 규칙이 걸리지 않는다
        kctx = await browser.new_context(viewport={'width': 1920, 'height': 1080}, device_scale_factor=1, timezone_id='Asia/Seoul')
        kpage = await kctx.new_page()
        await kpage.add_init_script(INIT)
        if args.live:
            await kpage.route('http://**', lambda r: r.abort())
            await kpage.route('https://**', lambda r: r.continue_() if 'coarfamily-cyber.github.io' in r.request.url else r.abort())
        else:
            await kpage.route('http://**', lambda r: r.continue_() if '127.0.0.1' in r.request.url else r.abort())
            await kpage.route('https://**', lambda r: r.abort())
        await kpage.goto(url + ('&' if '?' in url else '?') + 'kiosk=1', wait_until='load', timeout=60000)
        await kpage.wait_for_timeout(2000)
        await kpage.evaluate("() => { try { window.jisuWeatherFx.apply('rain'); } catch(e){} }")
        await kpage.wait_for_timeout(900)
        kb = await kpage.evaluate(MEASURE)
        res['shots']['kiosk'] = {'fxRect': kb['fxRect'], 'fxPos': kb['fxPos'], 'bg': kb['bodyBg']}
        check('kiosk: 판이 화면 전체로 넓어지지 않는다',
              kb['fxPos'] == 'absolute' and kb['fxRect'] != {'x': 0, 'y': 0, 'w': 1920, 'h': 1080}, kb['fxPos'])
        check('kiosk: 숲 판을 끼우지 않는다', 'forest-bg-rain' not in (kb['bodyBg'] or ''), kb['bodyBg'][:60])
        await kctx.close()

        # ── 작업자 구역: 판 자체가 숨겨진다
        wctx = await browser.new_context(viewport={'width': 1920, 'height': 1080}, device_scale_factor=1, timezone_id='Asia/Seoul')
        wpage = await wctx.new_page()
        await wpage.add_init_script(INIT)
        if args.live:
            await wpage.route('http://**', lambda r: r.abort())
            await wpage.route('https://**', lambda r: r.continue_() if 'coarfamily-cyber.github.io' in r.request.url else r.abort())
        else:
            await wpage.route('http://**', lambda r: r.continue_() if '127.0.0.1' in r.request.url else r.abort())
            await wpage.route('https://**', lambda r: r.abort())
        await wpage.goto(url + ('&' if '?' in url else '?') + 'zone=inbound', wait_until='load', timeout=60000)
        await wpage.wait_for_timeout(1800)
        wb = await wpage.evaluate("""() => {
            const st = document.getElementById('mapStage');
            const fx = st ? st.querySelector('.weather-fx') : null;
            return {has: !!fx, display: fx ? getComputedStyle(fx).display : null};
        }""")
        res['shots']['worker'] = wb
        check('worker: 빗줄기 판 숨김', (not wb['has']) or wb['display'] == 'none', wb)
        await wctx.close()
        await browser.close()

    if srv:
        srv.shutdown()
    res['fails'] = fails
    with io.open(os.path.join(OUT, 'posco-m-rain-fullscreen-qa.json'), 'w', encoding='utf-8') as f:
        json.dump(res, f, ensure_ascii=False, indent=1)
    print('\n== %d checks, %d FAIL ==' % (len(res['checks']), len(fails)))
    for f_ in fails:
        print(' FAIL ' + f_)
    return 1 if fails else 0


if __name__ == '__main__':
    raise SystemExit(asyncio.run(main()))
