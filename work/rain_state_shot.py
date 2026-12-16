# -*- coding: utf-8 -*-
"""지정 날씨(clear/rain/snow)로 화면을 고정해 1920·412 스크린샷을 남기는 격리 도우미.

실행:
  LD_LIBRARY_PATH=/workspace/tmp/dlibs/root/usr/lib/x86_64-linux-gnu \
  python3 work/rain_state_shot.py --weather clear --tag clear --live
"""
import argparse
import asyncio
import http.server
import os
import socket
import threading

from playwright.async_api import async_playwright

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
OUT = '/workspace/downloads'

INIT = """
try {
  localStorage.setItem('jisu-admin-session-v1', JSON.stringify({role:'dev', id:'7777', sid:'rainstate', device:'desktop', at:Date.now()}));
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


async def main():
    ap = argparse.ArgumentParser()
    ap.add_argument('--weather', default='rain')
    ap.add_argument('--tag', default='rain')
    ap.add_argument('--live', action='store_true')
    ap.add_argument('--only', default='pc')
    args = ap.parse_args()

    srv = None
    if args.live:
        url = 'https://coarfamily-cyber.github.io/POSCO-M/JISU/'
    else:
        srv, url = serve_local(os.path.join(ROOT, 'JISU'))

    async with async_playwright() as p:
        b = await p.chromium.launch()
        sizes = [('pc', 1920, 1080), ('m412', 412, 915)]
        for name, w, h in sizes:
            if args.only != 'all' and name != args.only:
                continue
            ctx = await b.new_context(viewport={'width': w, 'height': h}, device_scale_factor=1, timezone_id='Asia/Seoul')
            page = await ctx.new_page()
            errs = []
            page.on('console', lambda m: errs.append(m.text[:120]) if m.type == 'error' else None)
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
            await page.evaluate("() => { document.dispatchEvent(new KeyboardEvent('keydown',{key:'Escape',bubbles:true})); document.querySelectorAll('button').forEach(b=>{ const t=(b.textContent||'').trim(); if(t==='취소'&&b.offsetParent!==null){try{b.click()}catch(e){}} }); document.querySelectorAll('.jisu-dl-toast').forEach(e=>e.remove()); var pw=document.getElementById('jisuPwaBanner'); if(pw) pw.remove(); }")
            await page.evaluate("(w) => { try { window.jisuWeatherFx.apply(w); } catch(e){} }", args.weather)
            await page.wait_for_timeout(1800)
            if name == 'm412':
                await page.evaluate("() => { const st=document.getElementById('mapStage'); if(st) st.scrollIntoView({block:'center'}); }")
                await page.wait_for_timeout(700)
            path = os.path.join(OUT, 'shot-%s-%s.png' % (args.tag, name))
            await page.screenshot(path=path)
            print('shot:', path, 'console errors:', errs[:4])
            await ctx.close()
        await b.close()
    if srv:
        srv.shutdown()
    return 0


if __name__ == '__main__':
    raise SystemExit(asyncio.run(main()))
