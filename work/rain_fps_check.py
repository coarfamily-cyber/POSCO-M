# -*- coding: utf-8 -*-
"""비 화면 rAF 프레임 비교 — 톤 판(body::before backdrop-filter) 있음/없음 (읽기 전용)."""
import asyncio
import http.server
import os
import socket
import threading

from playwright.async_api import async_playwright

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
INIT = """
try {
  localStorage.setItem('jisu-admin-session-v1', JSON.stringify({role:'dev', id:'7777', sid:'fps', device:'desktop', at:Date.now()}));
  localStorage.setItem('jisu-user', '7777'); localStorage.setItem('jisu-auth', '1');
  localStorage.setItem('jisu-map-style-v1', '1');
} catch (e) {}
"""
FPS = """() => new Promise(res => {
  let n=0; const t0=performance.now();
  function f(){ n++; if(performance.now()-t0 < 2500) requestAnimationFrame(f); else res(Math.round(n/((performance.now()-t0)/1000)*10)/10); }
  requestAnimationFrame(f);
})"""


def free_port():
    s = socket.socket(); s.bind(('127.0.0.1', 0)); p = s.getsockname()[1]; s.close(); return p


def serve(d):
    port = free_port()

    class Q(http.server.SimpleHTTPRequestHandler):
        def __init__(self, *a, **k):
            super().__init__(*a, directory=d, **k)

        def log_message(self, *a):
            pass

    srv = http.server.ThreadingHTTPServer(('127.0.0.1', port), Q)
    threading.Thread(target=srv.serve_forever, daemon=True).start()
    return srv, 'http://127.0.0.1:%d/index.html' % port


async def main():
    srv, url = serve(os.path.join(ROOT, 'JISU'))
    async with async_playwright() as p:
        b = await p.chromium.launch()
        ctx = await b.new_context(viewport={'width': 1920, 'height': 1080}, timezone_id='Asia/Seoul')
        page = await ctx.new_page()
        await page.add_init_script(INIT)

        async def route_local(route):
            if '127.0.0.1' in route.request.url:
                await route.continue_()
            else:
                await route.abort()

        await page.route('http://**', route_local)
        await page.route('https://**', lambda r: r.abort())
        await page.goto(url, wait_until='load', timeout=60000)
        await page.wait_for_timeout(2000)
        await page.evaluate("() => window.jisuWeatherFx.apply('clear')")
        await page.wait_for_timeout(600)
        fps_clear = await page.evaluate(FPS)
        await page.evaluate("() => window.jisuWeatherFx.apply('rain')")
        await page.wait_for_timeout(1200)
        fps_rain_on = await page.evaluate(FPS)
        await page.add_style_tag(content="html.weather-rain body::before{display:none !important;}")
        await page.wait_for_timeout(800)
        fps_rain_off = await page.evaluate(FPS)
        await page.add_style_tag(content="html.weather-rain #mapStage>.weather-fx{display:none !important;}")
        await page.wait_for_timeout(800)
        fps_rain_off_nocanvas = await page.evaluate(FPS)
        print('fps clear(비 효과 없음):', fps_clear)
        print('fps rain 톤판 ON :', fps_rain_on)
        print('fps rain 톤판 OFF:', fps_rain_off)
        print('fps rain 톤판 OFF + 빗줄기 캔버스 OFF:', fps_rain_off_nocanvas)
        await b.close()
    srv.shutdown()
    return 0


if __name__ == '__main__':
    raise SystemExit(asyncio.run(main()))
