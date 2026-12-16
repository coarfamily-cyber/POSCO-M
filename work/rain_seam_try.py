# -*- coding: utf-8 -*-
"""비·눈 지도 테두리 블렌딩 실험 — 후보 CSS 를 주입해 3상태 스크린샷·이음선 수치를 낸다.

실행:
  LD_LIBRARY_PATH=/workspace/tmp/dlibs/root/usr/lib/x86_64-linux-gnu \
  python3 work/rain_seam_try.py --css /workspace/tmp/cand.css --tag v1 --weathers rain,snow
"""
import argparse
import asyncio
import http.server
import json
import os
import socket
import threading

import numpy as np
from PIL import Image
from playwright.async_api import async_playwright

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
OUT = '/workspace/tmp'

INIT = """
try {
  localStorage.setItem('jisu-admin-session-v1', JSON.stringify({role:'dev', id:'7777', sid:'seamtry', device:'desktop', at:Date.now()}));
  localStorage.setItem('jisu-user', '7777'); localStorage.setItem('jisu-auth', '1');
  localStorage.setItem('jisu-map-style-v1', '1');
  var parts = {};
  new Intl.DateTimeFormat('en-CA', {timeZone:'Asia/Seoul', year:'numeric', month:'2-digit', day:'2-digit', hour:'2-digit', minute:'2-digit', hour12:false})
    .formatToParts(new Date()).forEach(function(x){ parts[x.type] = x.value; });
  var hh = Number(parts.hour === '24' ? 0 : parts.hour);
  localStorage.setItem('jisu-auto-excel-shift', parts.year + '-' + parts.month + '-' + parts.day + (hh >= 18 ? '-pm' : (hh >= 8 ? '-am' : '')));
} catch (e) {}
"""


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


def metrics(path):
    a = np.asarray(Image.open(path).convert('RGB')).astype(float)
    L = a.mean(axis=2)

    def sat(reg):
        mx = reg.max(axis=2); mn = reg.min(axis=2)
        return float(((mx - mn) / (mx + 1e-6)).mean())

    out = {}
    out['top_in'] = round(float(L[130:150, 500:1800].mean()), 1)
    out['top_out'] = round(float(L[95:118, 500:1800].mean()), 1)
    out['bot_in'] = round(float(L[935:952, 500:1800].mean()), 1)
    out['bot_out'] = round(float(L[962:985, 500:1800].mean()), 1)
    out['left_in'] = round(float(L[300:700, 445:475].mean()), 1)
    out['left_out'] = round(float(L[300:700, 395:409].mean()), 1)
    out['d_top'] = round(abs(out['top_in'] - out['top_out']), 1)
    out['d_bot'] = round(abs(out['bot_in'] - out['bot_out']), 1)
    out['d_left'] = round(abs(out['left_in'] - out['left_out']), 1)
    out['sat_map'] = round(sat(a[300:700, 500:900]), 2)
    out['sat_out'] = round(sat(a[95:118, 500:1800]), 2)
    return out


async def main():
    ap = argparse.ArgumentParser()
    ap.add_argument('--css', default='')
    ap.add_argument('--tag', default='try')
    ap.add_argument('--weathers', default='rain,snow')
    ap.add_argument('--style', default='1')
    ap.add_argument('--size', default='1920x1080')
    args = ap.parse_args()
    css = open(args.css).read() if args.css else ''
    w, h = [int(v) for v in args.size.split('x')]

    srv, url = serve_local(os.path.join(ROOT, 'JISU'))
    res = {}
    async with async_playwright() as p:
        b = await p.chromium.launch()
        for weather in args.weathers.split(','):
            ctx = await b.new_context(viewport={'width': w, 'height': h}, device_scale_factor=1, timezone_id='Asia/Seoul')
            page = await ctx.new_page()
            errs = []
            page.on('console', lambda m: errs.append(m.text[:160]) if m.type == 'error' else None)
            page.on('pageerror', lambda e: errs.append('pageerror: ' + str(e)[:160]))
            await page.add_init_script(INIT)

            async def route_local(route):
                if '127.0.0.1' in route.request.url:
                    await route.continue_()
                else:
                    await route.abort()

            await page.route('http://**', route_local)
            await page.route('https://**', lambda route: route.abort())
            await page.goto(url, wait_until='load', timeout=60000)
            await page.wait_for_timeout(2000)
            await page.evaluate("""() => { document.dispatchEvent(new KeyboardEvent('keydown',{key:'Escape',bubbles:true}));
                document.querySelectorAll('.jisu-dl-toast').forEach(e=>e.remove());
                var pw=document.getElementById('jisuPwaBanner'); if(pw) pw.remove(); }""")
            await page.evaluate("(w) => { try { window.jisuWeatherFx.apply(w); } catch(e){} }", weather)
            await page.wait_for_timeout(1600)
            if css:
                await page.add_style_tag(content=css)
                await page.wait_for_timeout(900)
            shot = os.path.join(OUT, 'try-%s-%s.png' % (args.tag, weather))
            await page.screenshot(path=shot)
            m = metrics(shot)
            m['shot'] = shot
            m['errors'] = errs[:6]
            # 금지: 넘침/가로스크롤
            m['overflow'] = await page.evaluate("() => ({sw: document.documentElement.scrollWidth, vw: innerWidth})")
            res[weather] = m
            await ctx.close()
        await b.close()
    srv.shutdown()
    print(json.dumps(res, ensure_ascii=False, indent=1))
    return 0


if __name__ == '__main__':
    raise SystemExit(asyncio.run(main()))
