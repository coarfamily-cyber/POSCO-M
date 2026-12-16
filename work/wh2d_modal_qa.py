import asyncio, json, os
from playwright.async_api import async_playwright

ROOT = '/workspace/repos/POSCO-M'
IDX = 'file://' + ROOT + '/JISU/index.html'

async def block(route):
    await route.abort()

async def main():
    async with async_playwright() as p:
        b = await p.chromium.launch()
        out = {}
        for name, w, h in [('pc', 1920, 1080), ('m412', 412, 915)]:
            ctx = await b.new_context(viewport={'width': w, 'height': h})
            page = await ctx.new_page()
            errs = []
            page.on('pageerror', lambda e: errs.append('pageerror:%s' % e))
            page.on('console', lambda m: errs.append('console:%s:%s' % (m.type, m.text[:160])) if m.type == 'error' else None)
            await page.route('http://**', block)
            await page.route('https://**', block)
            await page.add_init_script("""
              try {
                localStorage.setItem('jisu-user', '7777');
                localStorage.setItem('jisu-auth', '1');
              } catch (e) {}
            """)
            await page.goto(IDX, wait_until='load')
            await page.wait_for_timeout(1500)
            badge = await page.evaluate("""() => { const b=document.querySelector('#mapStage .bldg-badge[data-bldg="W"]'); return b ? {txt:b.textContent.trim(), title:b.getAttribute('title'), pe:getComputedStyle(b).pointerEvents} : null; }""")
            # 로그인 게이트는 이 검증과 무관 — 모달만 띄운다
            await page.evaluate("() => { try { window.jisuWarehouse3d && window.jisuWarehouse3d.open(); } catch(e) {} }")
            await page.wait_for_timeout(2500)
            await page.evaluate("""() => {
              // 로그인 게이트·시작 오버레이가 모달을 가리면 화면 증적을 위해 잠시 숨긴다(로컬 파일에만 적용)
              document.querySelectorAll('#loginGate, #authGate, .login-gate, #jisuLoginGate').forEach(e => e.style.display='none');
            }""")
            fr = None
            for f in page.frames:
                if 'warehouse-3d.html' in (f.url or ''):
                    fr = f
            info = None
            if fr:
                try:
                    info = await fr.evaluate("""() => ({
                      url: location.href, view: document.getElementById('board').className,
                      cells: document.querySelectorAll('.cell').length,
                      canvas: document.querySelectorAll('canvas').length,
                      tab: (document.querySelector('#viewTabs button.is-on')||{}).textContent,
                      embedded: document.body.classList.contains('is-embedded'),
                      chip: (document.getElementById('syncTxt')||{}).textContent
                    })""")
                except Exception as e:
                    info = {'error': str(e)}
            modal = await page.evaluate("() => { const m=document.getElementById('jisuWarehouse3dModal'); return m ? {hidden:m.hasAttribute('hidden'), label:m.getAttribute('aria-label'), bar:document.getElementById('jisuWarehouse3dBar').innerText.trim()} : null; }")
            await page.screenshot(path=f'/workspace/downloads/wh2d-modal-{name}.png')
            out[name] = {'badge': badge, 'modal': modal, 'frame': info, 'errors': errs[:6]}
            await ctx.close()
        await b.close()
        print(json.dumps(out, ensure_ascii=False, indent=2))

asyncio.run(main())
