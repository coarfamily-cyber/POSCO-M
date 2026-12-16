# -*- coding: utf-8 -*-
"""창고 정면 입면도 품목 사진 — 깨끗한(기본 상태) 화면 캡처 + 눈으로 보는 점검용.

  LD_LIBRARY_PATH=/workspace/tmp/libs python3 work/whitemimg_shot.py [--live]
"""
import asyncio, os, sys
from playwright.async_api import async_playwright

ROOT = '/workspace/repos/POSCO-M'
LOCAL = 'file://' + ROOT + '/JISU/warehouse-3d.html'
LIVE = 'https://coarfamily-cyber.github.io/POSCO-M/JISU/warehouse-3d.html'
URL = LIVE if '--live' in sys.argv else LOCAL
OUT = '/workspace/downloads'
TAG = 'live' if '--live' in sys.argv else 'local'


async def block(route):
    u = route.request.url
    if u.startswith(('https://coarfamily-cyber.github.io/', 'file://')):
        await route.continue_()
    else:
        await route.abort()


async def main():
    async with async_playwright() as p:
        b = await p.chromium.launch()

        async def shot(ctx, view, path, wait=420):
            pg = await ctx.new_page()
            errs = []
            pg.on('pageerror', lambda e: errs.append(str(e)))
            pg.on('console', lambda m: m.type == 'error' and errs.append(m.text))
            await pg.route('**/*', block)
            await pg.goto(URL, wait_until='load')
            await pg.wait_for_timeout(700)
            await pg.evaluate("(v) => window.__wh3d.view(v)", view)
            await pg.wait_for_timeout(wait)
            await pg.screenshot(path=path)
            st = await pg.evaluate("""() => {
              const b = [...document.querySelectorAll('.fbBoard')].find(x => !x.hidden);
              if (!b) return {board: 'all(map)', cells: document.querySelectorAll('#mapFrame .map-cell').length,
                              img: 0, miss: 0, empty: 0,
                              overflow: document.documentElement.scrollWidth - window.innerWidth};
              const cells = [...b.querySelectorAll('.f-cell')];
              return {board: b.getAttribute('data-board'), cells: cells.length,
                      img: cells.filter(c => !c.querySelector('.f-thumb').hidden).length,
                      miss: cells.filter(c => c.getAttribute('data-img') === 'miss').length,
                      empty: cells.filter(c => c.getAttribute('data-st') === 'empty').length,
                      overflow: document.documentElement.scrollWidth - window.innerWidth};
            }""")
            print(path.split('/')[-1], st, 'errors', errs[:2])
            await pg.close()

        ctx = await b.new_context(viewport={'width': 1920, 'height': 1080})
        await shot(ctx, 'A', '%s/posco-m-warehouse-frontA-img-pc-20261217.png' % OUT)
        await shot(ctx, 'BC', '%s/posco-m-warehouse-frontBC-img-pc-20261217.png' % OUT)
        await shot(ctx, 'D', '%s/posco-m-warehouse-frontD-img-pc-20261217.png' % OUT)
        await shot(ctx, 'all', '%s/posco-m-warehouse-all-img-pc-20261217.png' % OUT)
        await ctx.close()

        m = await b.new_context(viewport={'width': 412, 'height': 915}, device_scale_factor=2,
                                is_mobile=True, has_touch=True)
        await shot(m, 'A', '%s/posco-m-warehouse-frontA-img-412-20261217.png' % OUT, wait=520)
        await shot(m, 'BC', '%s/posco-m-warehouse-frontBC-img-412-20261217.png' % OUT, wait=520)
        await shot(m, 'D', '%s/posco-m-warehouse-frontD-img-412-20261217.png' % OUT, wait=520)
        await m.close()
        await b.close()

asyncio.run(main())
