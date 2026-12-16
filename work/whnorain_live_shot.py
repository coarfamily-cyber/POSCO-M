import asyncio, json, os
from playwright.async_api import async_playwright

LIVE = 'https://coarfamily-cyber.github.io/POSCO-M/JISU/'
ALLOW = ('coarfamily-cyber.github.io', 'fonts.googleapis.com', 'fonts.gstatic.com')
OUT = '/workspace/downloads'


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
            ctx = await b.new_context(viewport={'width': w, 'height': h}, device_scale_factor=1)
            page = await ctx.new_page()
            errs = []
            page.on('pageerror', lambda e: errs.append('pageerror:%s' % e))
            page.on('console', lambda m: errs.append('console:%s:%s' % (m.type, m.text[:140]))
                    if m.type == 'error' else None)
            await page.route('**/*', route)
            await page.add_init_script("try{localStorage.setItem('jisu-user','7777');localStorage.setItem('jisu-auth','1');}catch(e){}")
            await page.goto(LIVE, wait_until='load', timeout=60000)
            await page.wait_for_timeout(5000)
            parent = await page.evaluate("""() => {
              const st = document.getElementById('mapStage');
              return {weather: st ? st.getAttribute('data-weather') : null,
                      fx: (window.jisuWeatherFx && window.jisuWeatherFx.state) ? window.jisuWeatherFx.state() : null};
            }""")
            await page.evaluate("() => { try { window.jisuWarehouse3d && window.jisuWarehouse3d.open(); } catch(e) {} }")
            await page.wait_for_timeout(4500)
            await page.evaluate("""() => { document.querySelectorAll('#loginGate,#authGate,#jisuLoginGate,.login-gate,#jisuAuthGate').forEach(e=>e.style.display='none'); }""")
            fr = None
            for f in page.frames:
                if 'warehouse-3d.html' in (f.url or ''):
                    fr = f
            info = None
            if fr:
                info = await fr.evaluate("""() => {
                  const mv = document.getElementById('mapFrame');
                  const r = mv.getBoundingClientRect();
                  const cells = [...document.querySelectorAll('#mapFrame .cell')];
                  const byZone = {}; cells.forEach(c => { const z=c.getAttribute('data-id')[0]; byZone[z]=(byZone[z]||0)+1; });
                  let outFrame = 0, outVp = 0;
                  cells.forEach(c => { const b=c.getBoundingClientRect();
                    if (b.left < r.left-1 || b.right > r.right+1 || b.top < r.top-1 || b.bottom > r.bottom+1) outFrame++;
                    if (b.left < -0.5 || b.right > window.innerWidth + 0.5) outVp++; });
                  return {url: location.href,
                          weatherAttr: document.getElementById('stage').getAttribute('data-weather'),
                          cells: cells.length, byZone, outFrame, outVp,
                          canvas: document.querySelectorAll('#mapFrame canvas').length,
                          weatherClasses: document.querySelectorAll('#mapFrame .weather-fx,#mapFrame .atmo-overlay,#mapFrame .rain-tint-overlay,#mapFrame .rain-lighting-overlay,#mapFrame .lightning-flash').length,
                          imgFilter: getComputedStyle(document.getElementById('mapImg')).filter,
                          frame: {w:+r.width.toFixed(1), h:+r.height.toFixed(1), ratio:+(r.width/r.height).toFixed(3)},
                          docSW: document.documentElement.scrollWidth, vw: window.innerWidth,
                          mapLoaded: (() => { const im=document.getElementById('mapImg'); return {c:im.complete,w:im.naturalWidth}; })()};
                }""")
            modalBar = await page.evaluate("""() => { const m=document.getElementById('jisuWarehouse3dModal');
              return m ? {hidden: m.hasAttribute('hidden'),
                          bar: document.getElementById('jisuWarehouse3dBar').innerText.trim().replace(/\\s+/g,' ')} : null; }""")
            path = f'{OUT}/posco-m-warehouse-no-rain-live-{name}-20261216.png'
            await page.screenshot(path=path)
            if name == 'pc':
                path = f'{OUT}/posco-m-warehouse-no-rain-20261216.png'
                await page.screenshot(path=path)
            out[name] = {'parent': parent, 'modal': modalBar, 'frame': info,
                         'errors': [e for e in errs if 'firebase' not in e.lower()][:6], 'path': path}
            await ctx.close()
        await b.close()
    print(json.dumps(out, ensure_ascii=False, indent=2))


asyncio.run(main())
