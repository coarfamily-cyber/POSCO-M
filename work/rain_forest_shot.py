# -*- coding: utf-8 -*-
"""비 오는 날 바깥 숲 ↔ 지도 톤 일치 검증·스크린샷 — 격리 Chromium.

- 외부 http/https 전면 차단(운영 DB·푸시 0), 로컬 정적 서버만 허용
- `window.jisuWeatherFx.apply('rain')` 로 비 상태를 고정한 뒤
  ① 화면 전체 스크린샷 ② 바깥 숲 띠와 지도 안쪽의 평균 밝기(ΔL) ③ 지도 둘레 이음선 대비
  ④ 콘솔·페이지 예외 0 ⑤ 가로 넘침 0

실행: python3 work/rain_forest_shot.py [--tag before|after] [--live]
"""
import argparse
import asyncio
import http.server
import io
import json
import os
import re
import socket
import sys
import threading

from PIL import Image
from playwright.async_api import async_playwright

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
OUT = '/workspace/downloads'


def free_port():
    s = socket.socket()
    s.bind(('127.0.0.1', 0))
    port = s.getsockname()[1]
    s.close()
    return port


def serve_local(directory):
    port = free_port()

    class Quiet(http.server.SimpleHTTPRequestHandler):
        def __init__(self, *a, **k):
            super().__init__(*a, directory=directory, **k)

        def log_message(self, *a):
            pass

    srv = http.server.ThreadingHTTPServer(('127.0.0.1', port), Quiet)
    threading.Thread(target=srv.serve_forever, daemon=True).start()
    return srv, 'http://127.0.0.1:%d/index.html' % port


def lum(im, box):
    crop = im.convert('RGB').crop(box)
    px = list(crop.getdata())
    n = len(px)
    r = sum(p[0] for p in px) / n
    g = sum(p[1] for p in px) / n
    b = sum(p[2] for p in px) / n
    return round(0.2126 * r + 0.7152 * g + 0.0722 * b, 1)


async def main():
    ap = argparse.ArgumentParser()
    ap.add_argument('--tag', default='after')
    ap.add_argument('--live', action='store_true')
    ap.add_argument('--url', default='')
    args = ap.parse_args()

    srv = None
    url = args.url
    if not url:
        if args.live:
            url = 'https://coarfamily-cyber.github.io/POSCO-M/JISU/'
        else:
            srv, url = serve_local(os.path.join(ROOT, 'JISU'))

    os.makedirs(OUT, exist_ok=True)
    res = {'url': url, 'tag': args.tag, 'shots': {}, 'checks': {}}
    fails = []

    def check(name, cond, detail=''):
        res['checks'][name] = {'ok': bool(cond), 'detail': detail}
        if not cond:
            fails.append('%s :: %s' % (name, detail))
        print(('  ok   ' if cond else '  FAIL ') + name + ('  ' + str(detail) if detail else ''))

    async with async_playwright() as p:
        browser = await p.chromium.launch()
        for name, w, h in (('pc', 1920, 1080), ('m412', 412, 915)):
            ctx = await browser.new_context(viewport={'width': w, 'height': h},
                                           device_scale_factor=1, timezone_id='Asia/Seoul')
            page = await ctx.new_page()
            console, pageerrors = [], []
            page.on('console', lambda m: console.append('error:%s' % m.text[:160]) if m.type == 'error' else None)
            page.on('pageerror', lambda e: pageerrors.append(str(e)[:200]))
            await page.add_init_script("""
                try {
                  localStorage.setItem('jisu-admin-session-v1', JSON.stringify({role:'dev', id:'7777', sid:'rainforest-qa', device:'desktop', at:Date.now()}));
                  localStorage.setItem('jisu-user', '7777');
                  localStorage.setItem('jisu-auth', '1');
                  localStorage.setItem('jisu-map-style-v1', '1');
                  /* 18시 자동 엑셀 확인창이 화면을 가리지 않게 이번 교대는 이미 물은 것으로 둔다 */
                  var parts = {};
                  new Intl.DateTimeFormat('en-CA', {timeZone:'Asia/Seoul', year:'numeric', month:'2-digit', day:'2-digit', hour:'2-digit', minute:'2-digit', hour12:false})
                    .formatToParts(new Date()).forEach(function(x){ parts[x.type] = x.value; });
                  var hh = Number(parts.hour === '24' ? 0 : parts.hour);
                  localStorage.setItem('jisu-auto-excel-shift', parts.year + '-' + parts.month + '-' + parts.day + (hh >= 18 ? '-pm' : (hh >= 8 ? '-am' : '')));
                } catch (e) {}
            """)

            async def block(route):
                await route.abort()

            async def route_local(route):
                if '127.0.0.1' in route.request.url:
                    await route.continue_()
                else:
                    await route.abort()

            if args.live:
                host = re.sub(r'^https?://([^/]+).*$', r'\1', url)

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
            await page.wait_for_timeout(2000)

            # 남아 있는 확인창·토스트·설치 배너를 걷어 순수 화면만 남긴다
            await page.evaluate("""() => {
              document.dispatchEvent(new KeyboardEvent('keydown', {key:'Escape', bubbles:true}));
              document.querySelectorAll('button').forEach(b => {
                const t = (b.textContent || '').trim();
                if (t === '취소' && b.offsetParent !== null) { try { b.click(); } catch (e) {} }
              });
              document.querySelectorAll('.jisu-dl-toast').forEach(el => el.remove());
              var pw = document.getElementById('jisuPwaBanner'); if (pw) pw.remove();
              document.querySelectorAll('#pwaInstallBanner, .pwa-install-banner').forEach(el => el.remove());
            }""")
            await page.wait_for_timeout(400)
            await page.evaluate("() => { try { window.jisuWeatherFx.apply('rain'); } catch(e) {} }")
            await page.wait_for_timeout(1600)

            info = await page.evaluate("""() => {
              const st = document.getElementById('mapStage');
              const cs = getComputedStyle(document.body);
              const de = document.documentElement;
              const r = st ? st.getBoundingClientRect() : null;
              return {
                weather: st ? st.getAttribute('data-weather') : null,
                bodyBg: cs.backgroundImage.slice(0, 160),
                htmlClass: de.className,
                mapStyle: de.getAttribute('data-map-style'),
                mapRect: r ? {x: Math.round(r.x), y: Math.round(r.y), w: Math.round(r.width), h: Math.round(r.height)} : null,
                docSW: document.documentElement.scrollWidth, vw: innerWidth,
                mapImg: (function(){ const i = st && st.querySelector('img.map-bg'); return i ? i.getAttribute('src') : null; })()
              };
            }""")
            res['shots'][name] = info
            check('%s: 비 상태 고정(data-weather=rain)' % name, info.get('weather') == 'rain', info.get('weather'))
            check('%s: 지도 1안' % name, info.get('mapStyle') == '1', info.get('mapStyle'))
            check('%s: 가로 넘침 0' % name, info.get('docSW') == info.get('vw'),
                  [info.get('docSW'), info.get('vw')])
            if name == 'pc':
                check('%s: 숲 배경이 비 판(forest-bg-rain)' % name,
                      'forest-bg-rain' in (info.get('bodyBg') or ''), info.get('bodyBg'))
            else:
                # 폰은 세로 숲 띠(forest-side.png)를 쓴다 — 지도 카드가 유리 카드 안이라 경계 문제는 없다
                check('%s: 폰 배경은 기존 숲 띠 그대로' % name,
                      'forest-side' in (info.get('bodyBg') or ''), info.get('bodyBg'))
            check('%s: 콘솔 오류 0' % name, len(console) == 0, console[:3])
            check('%s: 페이지 예외 0' % name, len(pageerrors) == 0, pageerrors[:3])

            shot = os.path.join(OUT, 'posco-m-rain-forest-%s-%s-20261216.png' % (args.tag, name))
            if name == 'pc':
                shot = os.path.join(OUT, 'posco-m-rain-forest-%s-20261216.png' % args.tag)
            if name != 'pc':
                # 폰은 지도가 접힌 아래에 있다 — 지도를 화면 가운데로 올려 비 상태를 실제로 보이게 한다
                await page.evaluate("() => { const st=document.getElementById('mapStage'); if(st) st.scrollIntoView({block:'center'}); }")
                await page.wait_for_timeout(700)
                info['mapRect'] = await page.evaluate("""() => { const r=document.getElementById('mapStage').getBoundingClientRect(); return {x:Math.round(r.x),y:Math.round(r.y),w:Math.round(r.width),h:Math.round(r.height)}; }""")
            await page.screenshot(path=shot)
            print('  shot:', shot)

            im = Image.open(shot)
            W, H = im.size
            r = info.get('mapRect') or {'x': 0, 'y': 0, 'w': W, 'h': H}
            # [2026-12-16 밤 수정] 2026-12-16 밤 "전체 적용해야지 붉게칠한데는" 뒤로는 비네팅·빗줄기 판이
            # 화면 전체라 "숲↔지도 밝기 차"는 '지도 카드 위쪽 경계'를 사이에 두고 재야 한다
            # (예전 왼쪽 상자는 사이드바 카드를 재고 있었다 — 지도 카드 왼쪽 여백은 폭 17px 뿐).
            #   숲 띠 = 지도 위쪽 가장자리 바로 위(헤더 글자·검색창 아래), 지도 안 = 경계 바로 아래
            if r['x'] > 420:
                x0 = int(r['x']) + 80
                x1 = min(W, int(r['x']) + 400)
            else:
                x0, x1 = 40, 300
            y_top = max(0, int(r['y']))
            forest_box = (x0, max(0, y_top - 48), x1, max(1, y_top - 10))
            map_box = (x0, y_top + 25, x1, y_top + 68)
            Lf = lum(im, forest_box) if (forest_box[2] - forest_box[0]) >= 20 and (forest_box[3] - forest_box[1]) >= 20 else None
            Lm = lum(im, map_box)
            d = None if Lf is None else round(abs(Lf - Lm), 1)
            res['shots'][name].update({'L_forest': Lf, 'L_map': Lm, 'dL': d,
                                       'boxes': {'forest': forest_box, 'map': map_box}})
            print('  %s: 숲 L=%s · 지도 L=%s · ΔL=%s' % (name, Lf, Lm, d))
            if name == 'pc' and d is not None:
                check('pc: 숲↔지도 위쪽 경계 밝기 차 12 이내', d <= 12, d)

            if name == 'pc':
                # 날씨 전환에 따라 화면 전체 숲 배경이 함께 바뀌고, 맑음이면 원래 판으로 돌아온다
                seq = []
                for wv, want in (('clear', 'forest-bg.jpg'), ('snow', 'forest-bg-snow.jpg'),
                                 ('rain', 'forest-bg-rain.jpg'), ('clear', 'forest-bg.jpg')):
                    await page.evaluate("(w) => { try { window.jisuWeatherFx.apply(w); } catch(e) {} }", wv)
                    await page.wait_for_timeout(700)
                    got = await page.evaluate("""() => ({
                        bg: getComputedStyle(document.body).backgroundImage,
                        cls: document.documentElement.className,
                        w: document.getElementById('mapStage').getAttribute('data-weather')
                    })""")
                    seq.append({'want': wv, 'bg': got['bg'][-40:], 'cls': got['cls'], 'weather': got['w'],
                                'ok': (want in got['bg']) and (got['w'] == wv)
                                      and ((wv == 'clear' and 'weather-' not in got['cls'])
                                           or ('weather-' + wv) in got['cls'])})
                res['shots']['py-transitions'] = seq
                check('pc: rain→clear→snow→rain→clear 전환마다 숲 배경·html 클래스 일치',
                      all(x['ok'] for x in seq), [x for x in seq if not x['ok']])
                await page.evaluate("() => { try { window.jisuWeatherFx.apply('rain'); } catch(e) {} }")
                await page.wait_for_timeout(900)
                await page.screenshot(path=os.path.join(OUT, 'posco-m-rain-forest-%s-20261216.png' % args.tag))

                # 키오스크 모드에서는 이 규칙이 걸리지 않는다(전광판 배경 그대로)
                kiosk = await ctx.new_page()
                await kiosk.add_init_script("""try {
                  localStorage.setItem('jisu-admin-session-v1', JSON.stringify({role:'dev', id:'7777', sid:'rainforest-qa', device:'desktop', at:Date.now()}));
                  localStorage.setItem('jisu-user','7777'); localStorage.setItem('jisu-auth','1');
                } catch(e){}""")
                kurl = url + ('&' if '?' in url else '?') + 'kiosk=1'
                if not args.live:
                    await kiosk.route('http://**', route_local)
                    await kiosk.route('https://**', block)
                await kiosk.goto(kurl, wait_until='load', timeout=60000)
                await kiosk.wait_for_timeout(1800)
                await kiosk.evaluate("() => { try { window.jisuWeatherFx.apply('rain'); } catch(e) {} }")
                await kiosk.wait_for_timeout(900)
                kb = await kiosk.evaluate("() => ({ cls: document.documentElement.className, bg: getComputedStyle(document.body).backgroundImage, html: getComputedStyle(document.documentElement).backgroundColor })")
                res['shots']['kiosk'] = kb
                check('pc: 키오스크는 숲 배경 판을 끼우지 않는다',
                      'forest-bg-rain' not in (kb.get('bg') or ''), kb)
                await kiosk.close()
            await ctx.close()
        await browser.close()

    if srv:
        srv.shutdown()
    res['fails'] = fails
    with io.open(os.path.join(OUT, 'posco-m-rain-forest-%s-20261216.json' % args.tag), 'w', encoding='utf-8') as f:
        json.dump(res, f, ensure_ascii=False, indent=1)
    print('\n== %d checks, %d FAIL ==' % (len(res['checks']), len(fails)))
    for f_ in fails:
        print(' FAIL ' + f_)
    return 1 if fails else 0


if __name__ == '__main__':
    sys.exit(asyncio.run(main()))
