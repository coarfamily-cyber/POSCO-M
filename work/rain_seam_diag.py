# -*- coding: utf-8 -*-
"""비·눈 데스크탑에서 지도 카드 사각형 경계를 진단한다 (읽기 전용).

- #mapStage / img.map-bg / 오버레이의 실제 계산 스타일·기하
- 지도 사진만 끈 '배경 판만' 화면과의 픽셀 비교로 경계선 위치 확인
실행:
  LD_LIBRARY_PATH=/workspace/tmp/dlibs/root/usr/lib/x86_64-linux-gnu \
  python3 work/rain_seam_diag.py --weather rain
"""
import argparse
import asyncio
import http.server
import json
import os
import socket
import threading

from playwright.async_api import async_playwright

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
OUT = '/workspace/tmp'

INIT = """
try {
  localStorage.setItem('jisu-admin-session-v1', JSON.stringify({role:'dev', id:'7777', sid:'rainseam', device:'desktop', at:Date.now()}));
  localStorage.setItem('jisu-user', '7777'); localStorage.setItem('jisu-auth', '1');
  localStorage.setItem('jisu-map-style-v1', '1');
  var parts = {};
  new Intl.DateTimeFormat('en-CA', {timeZone:'Asia/Seoul', year:'numeric', month:'2-digit', day:'2-digit', hour:'2-digit', minute:'2-digit', hour12:false})
    .formatToParts(new Date()).forEach(function(x){ parts[x.type] = x.value; });
  var hh = Number(parts.hour === '24' ? 0 : parts.hour);
  localStorage.setItem('jisu-auto-excel-shift', parts.year + '-' + parts.month + '-' + parts.day + (hh >= 18 ? '-pm' : (hh >= 8 ? '-am' : '')));
} catch (e) {}
"""

PROBE = r"""
() => {
  const st = document.getElementById('mapStage');
  const img = st && st.querySelector('img.map-bg');
  const pick = (el, props) => { if(!el) return null; const c = getComputedStyle(el); const o = {};
    props.forEach(p => o[p] = c.getPropertyValue(p)); return o; };
  const r = el => { if(!el) return null; const b = el.getBoundingClientRect(); return {x:Math.round(b.x),y:Math.round(b.y),w:Math.round(b.width),h:Math.round(b.height)}; };
  const overlays = [...st.querySelectorAll(':scope > *')].filter(e => e !== img).map(e => ({
    cls: e.className && e.className.toString ? e.className.toString() : e.tagName,
    rect: r(e), pos: getComputedStyle(e).position, z: getComputedStyle(e).zIndex, op: getComputedStyle(e).opacity,
    mix: getComputedStyle(e).mixBlendMode, img: getComputedStyle(e).backgroundImage.slice(0,80)
  }));
  return {
    htmlClass: document.documentElement.className,
    stage: pick(st, ['border','border-width','border-color','box-shadow','border-radius','background-color','background-image','overflow','filter','outline']),
    stageRect: r(st),
    img: pick(img, ['filter','border-radius','mask-image','-webkit-mask-image','mask-size','opacity','object-fit','z-index','box-shadow']),
    imgRect: r(img), imgSrc: img && img.getAttribute('src'),
    imgNatural: img && (img.naturalWidth + 'x' + img.naturalHeight),
    body: pick(document.body, ['background-image','background-size','background-attachment','background-position','background-color','filter']),
    htmlBg: pick(document.documentElement, ['background-image','background-size','background-attachment']),
    overlays
  };
}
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
    ap.add_argument('--tag', default='diag')
    ap.add_argument('--sizes', default='1920x1080')
    args = ap.parse_args()

    srv, url = serve_local(os.path.join(ROOT, 'JISU'))
    out = {}
    async with async_playwright() as p:
        b = await p.chromium.launch()
        for spec in args.sizes.split(','):
            w, h = [int(v) for v in spec.split('x')]
            name = '%dx%d' % (w, h)
            ctx = await b.new_context(viewport={'width': w, 'height': h}, device_scale_factor=1, timezone_id='Asia/Seoul')
            page = await ctx.new_page()
            errs = []
            page.on('console', lambda m: errs.append(m.text[:160]) if m.type == 'error' else None)
            await page.add_init_script(INIT)

            async def route_local(route):
                if '127.0.0.1' in route.request.url:
                    await route.continue_()
                else:
                    await route.abort()

            await page.route('http://**', route_local)
            await page.route('https://**', lambda route: route.abort())
            await page.goto(url, wait_until='load', timeout=60000)
            await page.wait_for_timeout(2200)
            await page.evaluate("""() => { document.dispatchEvent(new KeyboardEvent('keydown',{key:'Escape',bubbles:true}));
                document.querySelectorAll('.jisu-dl-toast').forEach(e=>e.remove());
                var pw=document.getElementById('jisuPwaBanner'); if(pw) pw.remove(); }""")
            await page.evaluate("(w) => { try { window.jisuWeatherFx.apply(w); } catch(e){} }", args.weather)
            await page.wait_for_timeout(1800)
            shot = os.path.join(OUT, 'seam-%s-%s-full.png' % (args.tag, name))
            await page.screenshot(path=shot)
            info = await page.evaluate(PROBE)
            # 배경 판만 남긴 화면 (지도 사진·오버레이 모두 끔)
            await page.evaluate("""() => {
                const st=document.getElementById('mapStage');
                st.style.setProperty('visibility','hidden','important');
                document.querySelector('header') && document.querySelector('header').style.setProperty('visibility','hidden');
                document.querySelectorAll('aside,nav,#jisuWeatherFx,.weather-fx,.rain-tint-overlay,.rain-lighting-overlay,.atmo-overlay,.lightning-flash').forEach(e=>e.style.setProperty('display','none','important'));
            }""")
            await page.wait_for_timeout(600)
            plate = os.path.join(OUT, 'seam-%s-%s-plate.png' % (args.tag, name))
            await page.screenshot(path=plate)
            info['shot'] = shot
            info['plate'] = plate
            info['consoleErrors'] = errs[:6]
            out[name] = info
            await ctx.close()
        await b.close()
    srv.shutdown()
    print(json.dumps(out, ensure_ascii=False, indent=1))
    with open(os.path.join(OUT, 'seam-%s.json' % args.tag), 'w') as f:
        json.dump(out, f, ensure_ascii=False, indent=1)
    return 0


if __name__ == '__main__':
    raise SystemExit(asyncio.run(main()))
