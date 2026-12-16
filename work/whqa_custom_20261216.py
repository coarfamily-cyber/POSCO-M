import asyncio, os, io, base64
from playwright.async_api import async_playwright

ROOT='/workspace/repos/POSCO-M'
FILE='file://'+ROOT+'/JISU/warehouse-3d.html'
OUT='/workspace/tmp/whqa'

async def block(route): await route.abort()

async def main():
    res={}
    async with async_playwright() as p:
        b=await p.chromium.launch(args=['--allow-file-access-from-files'])
        for name,w,h in [('pc',1920,1080),('m412',412,915),('m360',360,740)]:
            ctx=await b.new_context(viewport={'width':w,'height':h}, device_scale_factor=1)
            pg=await ctx.new_page()
            errs=[]
            pg.on('console', lambda m: errs.append('console:%s:%s'%(m.type,m.text)) if m.type=='error' else None)
            pg.on('pageerror', lambda e: errs.append('pageerror:%s'%e))
            await pg.route('http://**', block); await pg.route('https://**', block)
            await pg.goto(FILE, wait_until='load')
            await pg.wait_for_timeout(800)
            info=await pg.evaluate("""() => {
              const frame=document.getElementById('mapFrame'), fr=frame.getBoundingClientRect();
              const cells=[...document.querySelectorAll('#mapFrame .cell')];
              const byZone={}; cells.forEach(c=>{const z=c.getAttribute('data-id')[0]; byZone[z]=(byZone[z]||0)+1;});
              let out=0; cells.forEach(c=>{const r=c.getBoundingClientRect();
                if(r.right<fr.left-2||r.left>fr.right+2||r.bottom<fr.top-2||r.top>fr.bottom+2) out++;});
              const lab=document.querySelectorAll('#mapLabels .clabel').length;
              return {cells:cells.length, byZone, labels:lab, outOfFrame:out,
                frame:{w:+fr.width.toFixed(1),h:+fr.height.toFixed(1),ratio:+(fr.width/fr.height).toFixed(3)},
                docSW:document.documentElement.scrollWidth, vw:window.innerWidth,
                view:document.getElementById('stage').getAttribute('data-view'),
                tabs:[...document.querySelectorAll('#viewTabs button')].map(b=>b.textContent.trim()),
                zoom:document.getElementById('mapInner').style.transform};
            }""")
            res[name]={'info':info,'errors':errs}
            await pg.screenshot(path=f'{OUT}/qa-{name}-all.png')
            # zone views
            for v in ('A','BC','D'):
                await pg.click(f'#viewTabs button[data-view="{v}"]')
                await pg.wait_for_timeout(650)
                z=await pg.evaluate("""() => {
                  const inner=document.getElementById('mapInner');
                  const zs=inner.querySelectorAll('.mapZone');
                  const cell=document.querySelector('#mapFrame .mapZone.mz-A .cell');
                  const r=cell?cell.getBoundingClientRect():null;
                  return {tf:inner.style.transform, zsf:getComputedStyle(inner).getPropertyValue('--zsf'),
                          cellW:r?+r.width.toFixed(1):0, cellH:r?+r.height.toFixed(1):0,
                          docSW:document.documentElement.scrollWidth, view:document.getElementById('stage').getAttribute('data-view')};
                }""")
                res[name]['zoom-'+v]=z
                await pg.screenshot(path=f'{OUT}/qa-{name}-{v}.png')
            await ctx.close()
        await b.close()
    for k,v in res.items():
        print(k, v)
asyncio.run(main())
