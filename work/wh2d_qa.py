import asyncio, json, os, sys
from playwright.async_api import async_playwright

ROOT = '/workspace/repos/POSCO-M'
FILE = 'file://' + ROOT + '/JISU/warehouse-3d.html'
OUT = '/workspace/downloads'

async def main():
    os.makedirs(OUT, exist_ok=True)
    async with async_playwright() as p:
        browser = await p.chromium.launch(args=['--allow-file-access-from-files'])
        results = {}

        for name, w, h in [('pc', 1920, 1080), ('m412', 412, 915), ('m360', 360, 740)]:
            ctx = await browser.new_context(viewport={'width': w, 'height': h}, device_scale_factor=1)
            page = await ctx.new_page()
            errors = []
            page.on('console', lambda m: errors.append('console:%s:%s' % (m.type, m.text)) if m.type in ('error', 'warning') else None)
            page.on('pageerror', lambda e: errors.append('pageerror:%s' % e))
            # 외부 접속 전면 차단(운영 DB·CDN·푸시 0)
            async def block(route):
                await route.abort()
            await page.route('http://**', block)
            await page.route('https://**', block)
            await page.goto(FILE, wait_until='load')
            await page.wait_for_timeout(400)

            info = await page.evaluate("""() => {
              const board = document.getElementById('board');
              const cells = document.querySelectorAll('.cell');
              const zones = [...document.querySelectorAll('.zone')].map(z => ({
                k: z.getAttribute('data-zone'),
                visible: getComputedStyle(z).display !== 'none',
                rect: (r => ({x: Math.round(r.x), y: Math.round(r.y), w: Math.round(r.width), h: Math.round(r.height)}))(z.getBoundingClientRect())
              }));
              const vw = document.documentElement.clientWidth;
              let overflow = 0, minW = 9999, minH = 9999;
              document.querySelectorAll('.cell').forEach(c => {
                const r = c.getBoundingClientRect();
                if (r.width < minW) minW = r.width;
                if (r.height < minH) minH = r.height;
              });
              const wrap = document.getElementById('boardWrap');
              return {
                view: board.className,
                cellCount: cells.length,
                activeTab: (document.querySelector('#viewTabs button.is-on')||{}).textContent,
                zones, minCellW: Math.round(minW), minCellH: Math.round(minH),
                docScrollW: document.documentElement.scrollWidth, vw,
                boardScrollW: wrap.scrollWidth, boardClientW: wrap.clientWidth,
                boardScrollH: wrap.scrollHeight, boardClientH: wrap.clientHeight,
                firstCell: (document.querySelector('.cell')||{}).innerText,
                whReady: !!(window.__wh3d && window.__wh3d.ready),
                whCells: (window.__wh3d && window.__wh3d.cells.length) || 0
              };
            }""")
            results[name] = {'info': info, 'errors': errors}
            await page.screenshot(path=f'{OUT}/wh2d-{name}-all.png')

            # 구역 전환 + 클릭 편집 확인
            for view, sel in [('A', 'A-3-2'), ('BC', 'C-2-3'), ('D', 'D-6-1'), ('E', 'E-2')]:
                await page.click(f'#viewTabs button[data-view="{view}"]')
                await page.wait_for_timeout(120)
                await page.click(f'.cell[data-id="{sel}"]')
                await page.wait_for_timeout(120)
                st = await page.evaluate("""(sel) => {
                  const el = document.querySelector('.cell[data-id="'+sel+'"]');
                  return {
                    label: document.getElementById('selLabel').textContent,
                    item: document.getElementById('fItem').value,
                    qty: document.getElementById('fQty').value,
                    status: document.getElementById('fStatus').value,
                    visible: getComputedStyle(document.querySelector('.zone.z-'+sel[0])).display !== 'none',
                    selCls: el.classList.contains('is-sel'),
                    boardCls: document.getElementById('board').className,
                    cellRect: (r=>({x:Math.round(r.x),y:Math.round(r.y),w:Math.round(r.width),h:Math.round(r.height)}))(el.getBoundingClientRect())
                  };
                }""", sel)
                results[name].setdefault('views', {})[view] = st
                if name == 'pc':
                    await page.screenshot(path=f'{OUT}/wh2d-pc-view-{view}.png')
                if name == 'm412':
                    await page.screenshot(path=f'{OUT}/wh2d-412-view-{view}.png')

            # 412 전체 보기 스크린샷(맨 위로)
            await page.click('#viewTabs button[data-view="all"]')
            await page.wait_for_timeout(150)
            await page.screenshot(path=f'{OUT}/wh2d-{name}-all2.png')
            await ctx.close()

        # ── 편집 동작 · 키오스크 · 브리지 검증 (PC 1회) ──
        ctx = await browser.new_context(viewport={'width': 1600, 'height': 980})
        page = await ctx.new_page()
        errs = []
        page.on('pageerror', lambda e: errs.append('pageerror:%s' % e))
        page.on('console', lambda m: errs.append('console:%s:%s' % (m.type, m.text)) if m.type == 'error' else None)
        async def block2(route):
            await route.abort()
        await page.route('http://**', block2)
        await page.route('https://**', block2)
        await page.goto(FILE, wait_until='load')
        await page.wait_for_timeout(300)

        await page.click('.cell[data-id="A-1-1"]')
        await page.fill('#fItem', '테스트 톤백')
        await page.fill('#fQty', '7')
        await page.select_option('#fStatus', 'quality')
        await page.select_option('#fUnit', 'BOX')
        await page.wait_for_timeout(250)
        edit = await page.evaluate("""() => {
          const el = document.querySelector('.cell[data-id="A-1-1"]');
          const b = window.__wh3d.data().bays.find(x => x.id === 'A-1-1');
          return {item: b.item, qty: b.qty, status: b.status, unit: b.unit,
                  cellText: el.innerText.replace(/\\n/g,' | '),
                  zoneStat: document.getElementById('zstat-A').textContent,
                  stats: [stTotal.textContent, stLoad.textContent, stEmpty.textContent, stPhoto.textContent].join('/')};
        }""")
        # 새로고침 후 로컬 저장 유지(같은 컨텍스트 localStorage)
        await page.reload(wait_until='load')
        await page.wait_for_timeout(300)
        persist = await page.evaluate("""() => {
          const b = window.__wh3d.data().bays.find(x => x.id === 'A-1-1');
          return {item: b.item, qty: b.qty, status: b.status,
                  startView: document.getElementById('board').className};
        }""")
        # 검색 탭
        await page.click('#tabs button[data-tab="list"]')
        await page.fill('#search', '크라프트')
        await page.wait_for_timeout(150)
        lst = await page.evaluate("() => ({rows: document.querySelectorAll('#listBody .li').length, zones: document.querySelectorAll('#listBody .lst-zone').length})")
        # 도구 스위치
        await page.click('#tabs button[data-tab="tools"]')
        await page.click('#swLabels')
        await page.wait_for_timeout(100)
        sw = await page.evaluate("() => ({hideIds: document.getElementById('board').classList.contains('hide-ids'), aria: document.getElementById('swLabels').getAttribute('aria-checked')})")
        await page.click('#swLabels')
        await page.click('#swWalls')
        sw2 = await page.evaluate("() => ({dim: getComputedStyle(document.querySelector('.cell[data-st=\\'empty\\']')||document.querySelector('.cell')).opacity})")
        results['edit'] = {'afterEdit': edit, 'afterReload': persist, 'list': lst, 'switches': {'labels': sw, 'dim': sw2}, 'errors': errs}
        await ctx.close()

        # ── 부모 브리지 + 키오스크 (최소 하네스, Firebase 없음) ──
        harness = ROOT + '/work/_wh2d_harness.html'
        os.makedirs(ROOT + '/work', exist_ok=True)
        with open(harness, 'w', encoding='utf-8') as f:
            f.write('''<!DOCTYPE html><meta charset="utf-8"><title>harness</title>
<style>html,body{margin:0;height:100%}#f{width:100%;height:100%;border:0}</style>
<iframe id="f" src="../JISU/warehouse-3d.html?kiosk=1"></iframe>
<script>
window.log = [];
window.addEventListener('message', function(e){
  if (e.source !== document.getElementById('f').contentWindow) return;
  var d = e.data || {}; window.log.push(d.type);
  if (d.type === 'JISU_WAREHOUSE_3D_READY') {
    var bays = [];
    ['A-1-1'].forEach(function(id){ bays.push({id:id,item:'브리지 품목',shape:'tonebag',qty:9,unit:'BAG',status:'urgent',color:'#ef4444',memo:'INIT 테스트',photos:[]}); });
    e.source.postMessage({type:'JISU_WAREHOUSE_3D_INIT', db:true, kiosk:true, rev:5, data: JSON.stringify({version:3, seededRev:3, savedAt:1, bays:bays})}, '*');
    setTimeout(function(){ e.source.postMessage({type:'JISU_WAREHOUSE_3D_SYNC', rev:6, data: JSON.stringify({version:3, seededRev:3, savedAt:2, bays:[{id:'A-1-1',item:'동기화 품목',shape:'carton',qty:3,unit:'BOX',status:'ship',memo:'',photos:[]}]})}, '*'); }, 300);
  }
});
</script>''')
        ctx = await browser.new_context(viewport={'width': 1280, 'height': 900})
        page = await ctx.new_page()
        errs2 = []
        page.on('pageerror', lambda e: errs2.append('pageerror:%s' % e))
        page.on('console', lambda m: errs2.append('console:%s:%s' % (m.type, m.text)) if m.type == 'error' else None)
        await page.route('http://**', block2)
        await page.route('https://**', block2)
        await page.goto('file://' + harness, wait_until='load')
        await page.wait_for_timeout(1200)
        frame = page.frames[1]
        bridge = await frame.evaluate("""() => ({
          readonly: window.__wh3d.readonly(),
          dbLinked: window.__wh3d.dbLinked(),
          item: document.querySelector('.cell[data-id="A-1-1"] .c-item').textContent,
          status: document.querySelector('.cell[data-id="A-1-1"]').getAttribute('data-st'),
          chip: document.getElementById('syncTxt').textContent,
          disabled: document.getElementById('fItem').disabled,
          startView: document.getElementById('board').className
        })""")
        # 읽기 전용에서 편집 시도 → 값 변화 없어야 함
        await frame.click('#tabs button[data-tab="edit"]')
        await frame.click('.cell[data-id="A-2-1"]')
        before = await frame.evaluate("() => window.__wh3d.data().bays.find(b=>b.id==='A-2-1').item")
        await frame.evaluate("""() => { const el = document.getElementById('fItem'); el.disabled=false; el.value='읽기전용 시도';
             el.dispatchEvent(new Event('input', {bubbles:true})); }""")
        after = await frame.evaluate("() => window.__wh3d.data().bays.find(b=>b.id==='A-2-1').item")
        results['bridge'] = {'state': bridge, 'roEditBlocked': before == after, 'errors': errs2}
        await ctx.close()
        await browser.close()

        with open('/workspace/handoffs/🗺️-posco-m-창고-2d-입구-정면-배치도-개편-및-배포/qa.json', 'w', encoding='utf-8') as f:
            json.dump(results, f, ensure_ascii=False, indent=2)
        print(json.dumps(results, ensure_ascii=False, indent=2))

asyncio.run(main())
