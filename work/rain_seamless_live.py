# -*- coding: utf-8 -*-
"""라이브(github.io) 1920×1080 비·눈 확인 + 증적 스크린샷 (읽기 전용).

실행: LD_LIBRARY_PATH=/workspace/tmp/dlibs/root/usr/lib/x86_64-linux-gnu python3 work/rain_seamless_live.py
"""
import asyncio
import json
import os

import numpy as np
from PIL import Image
from playwright.async_api import async_playwright

URL = 'https://coarfamily-cyber.github.io/POSCO-M/JISU/'
OUT = '/workspace/downloads'

INIT = """
try {
  localStorage.setItem('jisu-admin-session-v1', JSON.stringify({role:'dev', id:'7777', sid:'live', device:'desktop', at:Date.now()}));
  localStorage.setItem('jisu-user', '7777'); localStorage.setItem('jisu-auth', '1');
  localStorage.setItem('jisu-map-style-v1', '1');
} catch (e) {}
"""
PROBE = r"""
() => {
  const st = document.getElementById('mapStage');
  const img = st.querySelector('img.map-bg');
  const bs = getComputedStyle(document.body, '::before');
  const c = getComputedStyle(img);
  const s = getComputedStyle(st);
  const r = st.getBoundingClientRect();
  return {
    cls: document.documentElement.className,
    mask: c.maskImage, maskComposite: c.maskComposite,
    stageRect: {x: Math.round(r.x), y: Math.round(r.y), w: Math.round(r.width), h: Math.round(r.height)},
    stageBorder: s.borderWidth, stageShadow: s.boxShadow, stageRadius: s.borderRadius,
    tone: {content: bs.content, z: bs.zIndex, pe: bs.pointerEvents, filter: bs.filter, bg: bs.backgroundImage.slice(0, 90)}
  };
}
"""


async def main():
    res = {}
    async with async_playwright() as p:
        b = await p.chromium.launch()
        for weather, name in (('rain', 'posco-m-rain-seamless-20261217.png'), ('snow', 'posco-m-snow-seamless-20261217.png')):
            ctx = await b.new_context(viewport={'width': 1920, 'height': 1080}, device_scale_factor=1, timezone_id='Asia/Seoul')
            page = await ctx.new_page()
            errs = []
            page.on('console', lambda m: errs.append(m.text[:160]) if m.type == 'error' else None)
            page.on('pageerror', lambda e: errs.append('pageerror: ' + str(e)[:160]))
            await page.add_init_script(INIT)
            await page.goto(URL + '?weather=' + weather, wait_until='load', timeout=90000)
            await page.wait_for_timeout(3500)
            await page.evaluate("""() => { document.querySelectorAll('.jisu-dl-toast').forEach(e=>e.remove());
                var pw=document.getElementById('jisuPwaBanner'); if(pw) pw.remove(); }""")
            await page.wait_for_timeout(2000)
            info = await page.evaluate(PROBE)
            path = os.path.join(OUT, name)
            await page.screenshot(path=path)
            a = np.asarray(Image.open(path).convert('RGB')).astype(float)
            L = a.mean(axis=2)
            top = info['stageRect']['y']; bot = top + info['stageRect']['h']
            info['metrics'] = {
                'top_in': round(float(L[top + 5:top + 25, 700:1800].mean()), 1),
                'top_out': round(float(L[top - 30:top - 8, 700:1800].mean()), 1),
                'bot_in': round(float(L[bot - 20:bot - 3, 700:1800].mean()), 1),
                'bot_out': round(float(L[bot + 6:bot + 30, 700:1800].mean()), 1),
                'bot_jump': round(float(np.abs(np.diff(L[bot - 60:bot + 40, 700:1800].mean(axis=1))).max()), 2),
                'top_jump': round(float(np.abs(np.diff(L[max(0, top - 40):top + 60, 700:1800].mean(axis=1))).max()), 2),
            }
            info['shot'] = path
            info['errors'] = errs[:4]
            res[weather] = info
            await ctx.close()
        await b.close()
    print(json.dumps(res, ensure_ascii=False, indent=1))
    with open(os.path.join(OUT, 'posco-m-rain-seamless-live-20261217.json'), 'w') as f:
        json.dump(res, f, ensure_ascii=False, indent=1)
    return 0


if __name__ == '__main__':
    raise SystemExit(asyncio.run(main()))
