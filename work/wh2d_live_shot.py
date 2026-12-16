import asyncio, json, hashlib
from playwright.async_api import async_playwright

LIVE = 'https://coarfamily-cyber.github.io/POSCO-M/JISU/'
ALLOW = ('coarfamily-cyber.github.io', 'github.io', 'fonts.googleapis.com', 'fonts.gstatic.com')

async def route(r):
    url = r.request.url
    if any(h in url for h in ALLOW):
        await r.continue_()
    else:
        await r.abort()

async def main():
    out = {}
    async with async_playwright() as p:
        b = await p.chromium.launch()
        for name, w, h in [('pc', 1920, 1080), ('412', 412, 915)]:
            ctx = await b.new_context(viewport={'width': w, 'height': h})
            page = await ctx.new_page()
            errs = []
            page.on('pageerror', lambda e: errs.append('pageerror:%s' % e))
            page.on('console', lambda m: errs.append('console:%s:%s' % (m.type, m.text[:140])) if m.type == 'error' else None)
            await page.route('**/*', route)
            await page.add_init_script("try{localStorage.setItem('jisu-user','7777');}catch(e){}")
            await page.goto(LIVE, wait_until='load', timeout=60000)
            await page.wait_for_timeout(3000)
            await page.evaluate("() => { try { window.jisuWarehouse3d && window.jisuWarehouse3d.open(); } catch(e) {} }")
            await page.wait_for_timeout(4000)
            await page.evaluate("""() => { document.querySelectorAll('#loginGate,#authGate,#jisuLoginGate,.login-gate,#jisuAuthGate').forEach(e=>e.style.display='none'); }""")
            fr = None
            for f in page.frames:
                if 'warehouse-3d.html' in (f.url or ''):
                    fr = f
            info = await fr.evaluate("""() => ({
              url: location.href, view: document.getElementById('board').className,
              cells: document.querySelectorAll('.cells').length + document.querySelectorAll('.cell').length,
              canvas: document.querySelectorAll('canvas').length,
              tab: (document.querySelector('#viewTabs button.is-on')||{}).textContent,
              entry: document.querySelector('.entrance .ent-txt').innerText,
              overflowX: document.documentElement.scrollWidth - document.documentElement.clientWidth
            })""") if fr else None
            path = f'/workspace/downloads/posco-m-warehouse-2d-{name}-20261216.png'
            await page.screenshot(path=path)
            # 구역 확대 보기도 한 장(검증용)
            if fr:
                await fr.click('#viewTabs button[data-view="A"]')
                await fr.wait_for_timeout(400)
                await fr.click('.cell[data-id="A-4-2"]')
                await fr.wait_for_timeout(400)
                await page.screenshot(path=f'/workspace/downloads/posco-m-warehouse-2d-{name}-zoneA-20261216.png')
            out[name] = {'frame': info, 'errors': [e for e in errs if 'firebase' not in e.lower()][:5], 'path': path}
            await ctx.close()
        await b.close()
    print(json.dumps(out, ensure_ascii=False, indent=2))

asyncio.run(main())
