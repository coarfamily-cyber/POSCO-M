# -*- coding: utf-8 -*-
"""라이브 창고 배치도 — 모바일(412×915) 증적 캡처 (2026-12-17 '파란선 없애' 배포 확인)

  LD_LIBRARY_PATH=/workspace/tmp/libs python3 work/whnorain_live_shot.py  (참고용 기존 스크립트)
이 스크립트는 라이브 주소만 읽는다(로그인·DB 쓰기·푸시 0).
"""
import asyncio, json
from playwright.async_api import async_playwright

LIVE = 'https://coarfamily-cyber.github.io/POSCO-M/JISU/warehouse-3d.html'
DASH = 'https://coarfamily-cyber.github.io/POSCO-M/JISU/'
OUT = '/workspace/downloads'


async def block(route):
    # 운영 Firebase·푸시·외부 CDN 으로 나가는 요청은 막는다(github.io 문서만 받는다)
    u = route.request.url
    if u.startswith('https://coarfamily-cyber.github.io/'):
        await route.continue_()
    else:
        await route.abort()


async def main():
    async with async_playwright() as p:
        b = await p.chromium.launch()
        ctx = await b.new_context(viewport={'width': 412, 'height': 915}, device_scale_factor=3,
                                  is_mobile=True, has_touch=True)
        pg = await ctx.new_page()
        errs = []
        pg.on('pageerror', lambda e: errs.append('pageerror:%s' % e))
        await pg.route('**/*', block)
        await pg.goto(LIVE, wait_until='load')
        await pg.wait_for_timeout(1200)
        st = await pg.evaluate("""() => {
          const cells = [...document.querySelectorAll('#mapFrame .map-cell')];
          const bad = cells.filter(c => {
            const cs = getComputedStyle(c), be = getComputedStyle(c, '::before');
            return cs.borderTopColor !== 'rgba(0, 0, 0, 0)' || cs.backgroundImage !== 'none'
                   || cs.boxShadow !== 'none' || be.display !== 'none';
          });
          return {cells: cells.length, bad: bad.length,
                  title: document.title, mapHidden: document.getElementById('mapWrap').hidden};
        }""")
        print(json.dumps(st, ensure_ascii=False))
        await pg.screenshot(path=OUT + '/posco-m-warehouse-no-blueline-412-20261217.png')
        await pg.locator('#mapFrame').screenshot(path=OUT + '/posco-m-warehouse-no-blueline-map-412-20261217.png')

        # 대시보드 모달에서 (수뽕 님이 보신 화면 그대로)
        pg2 = await ctx.new_page()
        await pg2.route('**/*', block)
        await pg2.goto(DASH, wait_until='load')
        await pg2.wait_for_timeout(2500)
        opened = await pg2.evaluate("""() => {
          const b = [...document.querySelectorAll('button,[role=button],a')]
            .find(e => (e.getAttribute('aria-label') || e.title || e.textContent || '').indexOf('창고') >= 0);
          if (b) { b.click(); return (b.getAttribute('aria-label') || b.title || b.textContent || '').trim().slice(0, 40); }
          return null;
        }""")
        print('open:', opened)
        await pg2.wait_for_timeout(2600)
        await pg2.screenshot(path=OUT + '/posco-m-warehouse-no-blueline-modal-412-20261217.png')
        fr = [f for f in pg2.frames if 'warehouse-3d' in (f.url or '')]
        if fr:
            mst = await fr[0].evaluate("""() => {
              const cells = [...document.querySelectorAll('#mapFrame .map-cell')];
              return {cells: cells.length,
                      bad: cells.filter(c => getComputedStyle(c).borderTopColor !== 'rgba(0, 0, 0, 0)'
                             || getComputedStyle(c, '::before').display !== 'none').length,
                      border: cells[0] ? getComputedStyle(cells[0]).borderTopColor : null};
            }""")
            print('modal iframe:', json.dumps(mst, ensure_ascii=False))
        print('errors:', errs[:3])
        await b.close()

asyncio.run(main())
