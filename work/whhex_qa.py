import asyncio, json, os
from playwright.async_api import async_playwright

ROOT = '/workspace/repos/POSCO-M'
FILE = 'file://' + ROOT + '/JISU/warehouse-3d.html'
OUT = '/workspace/downloads'
QA = '/workspace/tmp/whmap'

async def block(route):
    await route.abort()

async def main():
    os.makedirs(OUT, exist_ok=True)
    os.makedirs(QA, exist_ok=True)
    results = {}
    async with async_playwright() as p:
        browser = await p.chromium.launch(args=['--allow-file-access-from-files'])

        # ── 1. 크기별(1920·412·360) 배치·64칸·가로 넘침 ──
        for name, w, h in [('pc', 1920, 1080), ('m412', 412, 915), ('m360', 360, 740)]:
            for wx in ('clear', 'rain'):
                ctx = await browser.new_context(viewport={'width': w, 'height': h}, device_scale_factor=1)
                page = await ctx.new_page()
                errors = []
                page.on('console', lambda m: errors.append('console:%s:%s' % (m.type, m.text)) if m.type in ('error', 'warning') else None)
                page.on('pageerror', lambda e: errors.append('pageerror:%s' % e))
                await page.route('http://**', block)
                await page.route('https://**', block)
                await page.goto(FILE + '?weather=' + wx, wait_until='load')
                await page.wait_for_timeout(600)

                info = await page.evaluate("""() => {
                  const frame = document.getElementById('mapFrame');
                  const fr = frame.getBoundingClientRect();
                  const mapCells = [...document.querySelectorAll('#mapFrame .cell')];
                  const byZone = {};
                  mapCells.forEach(c => { const z = c.getAttribute('data-id')[0]; byZone[z] = (byZone[z]||0)+1; });
                  let outOfFrame = 0, outOfVp = 0, minW = 999, minH = 999;
                  mapCells.forEach(c => {
                    const r = c.getBoundingClientRect();
                    if (r.width < minW) minW = r.width; if (r.height < minH) minH = r.height;
                    if (r.left < fr.left - 1 || r.right > fr.right + 1 || r.top < fr.top - 1 || r.bottom > fr.bottom + 1) outOfFrame++;
                    if (r.left < -0.5 || r.right > window.innerWidth + 0.5) outOfVp++;
                  });
                  const stage = document.getElementById('stage');
                  const tabs = [...document.querySelectorAll('#viewTabs button')].map(b => {
                    const r = b.getBoundingClientRect();
                    return {t: b.textContent.trim().replace(/\\s+/g,' '), l: Math.round(r.left), r: Math.round(r.right), clip: b.scrollWidth - b.clientWidth};
                  });
                  const statB = [...document.querySelectorAll('.stat b')].map(b => ({t: b.textContent, clip: b.scrollWidth - b.clientWidth}));
                  const legend = document.getElementById('legend').getBoundingClientRect();
                  const cv = document.getElementById('whWx');
                  return {
                    weather: stage.getAttribute('data-weather'),
                    mapCellCount: mapCells.length, byZone,
                    cardCellCount: document.querySelectorAll('#board .cell').length,
                    frame: {x: Math.round(fr.x), y: Math.round(fr.y), w: +fr.width.toFixed(2), h: +fr.height.toFixed(2), ratio: +(fr.width/fr.height).toFixed(3)},
                    mapImg: (() => { const im = document.getElementById('mapImg'); return {complete: im.complete, nw: im.naturalWidth, nh: im.naturalHeight}; })(),
                    outOfFrame, outOfVp, minCellW: +minW.toFixed(2), minCellH: +minH.toFixed(2),
                    docSW: document.documentElement.scrollWidth, docCW: document.documentElement.clientWidth, vw: window.innerWidth,
                    stageSW: stage.scrollWidth, stageCW: stage.clientWidth,
                    panelSW: document.getElementById('panel').scrollWidth, panelCW: document.getElementById('panel').clientWidth,
                    tabs, legend: {l: Math.round(legend.left), r: Math.round(legend.right)},
                    statB, view: stage.getAttribute('data-view'),
                    wxLayers: {
                      atmo: getComputedStyle(document.getElementById('whAtmo')).opacity,
                      tint: getComputedStyle(document.getElementById('whRainTint')).opacity,
                      light: getComputedStyle(document.getElementById('whRainLight')).opacity
                    },
                    imgFilter: getComputedStyle(document.getElementById('mapImg')).filter,
                    canvas: {w: cv.width, h: cv.height}
                  };
                }""")
                results['%s-%s' % (name, wx)] = {'info': info, 'errors': errors}
                if name == 'pc' and wx == 'rain':
                    await page.screenshot(path=f'{QA}/qa-pc-rain.png')
                if name == 'm412' and wx == 'clear':
                    await page.screenshot(path=f'{QA}/qa-412-clear.png')

                # 구역 5종 전환 + 칸 클릭 편집
                views = {}
                for view, sel in [('A', 'A-3-2'), ('BC', 'C-2-3'), ('D', 'D-6-1'), ('E', 'E-2')]:
                    await page.click(f'#viewTabs button[data-view="{view}"]')
                    await page.wait_for_timeout(150)
                    await page.click(f'#board .cell[data-id="{sel}"]')
                    await page.wait_for_timeout(150)
                    views[view] = await page.evaluate("""(sel) => {
                      const z = sel[0];
                      const zone = document.querySelector('#board .zone.z-' + z);
                      const el = document.querySelector('#board .cell[data-id="' + sel + '"]');
                      const r = el.getBoundingClientRect();
                      return {label: document.getElementById('selLabel').textContent,
                              item: document.getElementById('fItem').value,
                              qty: document.getElementById('fQty').value,
                              zoneVisible: zone ? getComputedStyle(zone).display !== 'none' : false,
                              selCls: el.classList.contains('is-sel'),
                              view: document.getElementById('stage').getAttribute('data-view'),
                              mapDisplay: getComputedStyle(document.getElementById('mapWrap')).display,
                              zoomDisplay: getComputedStyle(document.getElementById('zoomWrap')).display,
                              docSW: document.documentElement.scrollWidth, vw: window.innerWidth,
                              cardRect: {x: Math.round(r.x), w: Math.round(r.width)}};
                    }""", sel)
                await page.click('#viewTabs button[data-view="all"]')
                await page.wait_for_timeout(200)
                after = await page.evaluate("""() => ({
                  view: document.getElementById('stage').getAttribute('data-view'),
                  ratio: +(document.getElementById('mapFrame').getBoundingClientRect().width / document.getElementById('mapFrame').getBoundingClientRect().height).toFixed(3),
                  docSW: document.documentElement.scrollWidth, vw: window.innerWidth,
                  canvasRunning: !!(window.__wh3d && true)
                })""")
                results['%s-%s' % (name, wx)]['views'] = views
                results['%s-%s' % (name, wx)]['backToAll'] = after
                await ctx.close()

        # ── 2. 편집·저장·목록·도구 ──
        ctx = await browser.new_context(viewport={'width': 1280, 'height': 900})
        page = await ctx.new_page()
        errs = []
        page.on('pageerror', lambda e: errs.append('pageerror:%s' % e))
        page.on('console', lambda m: errs.append('console:%s:%s' % (m.type, m.text)) if m.type == 'error' else None)
        await page.route('http://**', block)
        await page.route('https://**', block)
        await page.goto(FILE, wait_until='load')
        await page.wait_for_timeout(300)
        await page.click('#mapFrame .cell[data-id="A-1-1"]')
        await page.fill('#fItem', '테스트 톤백')
        await page.fill('#fQty', '7')
        await page.select_option('#fStatus', 'quality')
        await page.select_option('#fUnit', 'BOX')
        await page.wait_for_timeout(250)
        edit = await page.evaluate("""() => {
          const m = document.querySelector('#mapFrame .cell[data-id="A-1-1"]');
          const c = document.querySelector('#board .cell[data-id="A-1-1"]');
          const b = window.__wh3d.data().bays.find(x => x.id === 'A-1-1');
          return {item: b.item, qty: b.qty, status: b.status, unit: b.unit,
                  mapSt: m.getAttribute('data-st'), cardSt: c.getAttribute('data-st'),
                  cardText: c.innerText.replace(/\\n/g,' | '),
                  selStatus: document.getElementById('selStatus').textContent,
                  stats: [stTotal.textContent, stLoad.textContent, stEmpty.textContent, stPhoto.textContent].join('/')};
        }""")
        await page.reload(wait_until='load')
        await page.wait_for_timeout(300)
        persist = await page.evaluate("""() => {
          const b = window.__wh3d.data().bays.find(x => x.id === 'A-1-1');
          return {item: b.item, qty: b.qty, status: b.status, view: document.getElementById('stage').getAttribute('data-view'),
                  weather: window.__wh3d.weather()};
        }""")
        await page.click('#tabs button[data-tab="list"]')
        await page.fill('#search', '크라프트')
        await page.wait_for_timeout(150)
        lst = await page.evaluate("() => ({rows: document.querySelectorAll('#listBody .li').length, zones: document.querySelectorAll('#listBody .lst-zone').length})")
        await page.click('#tabs button[data-tab="tools"]')
        await page.click('#swLabels')
        await page.wait_for_timeout(100)
        sw = await page.evaluate("() => ({hideIds: document.getElementById('stage').classList.contains('hide-ids'), aria: document.getElementById('swLabels').getAttribute('aria-checked')})")
        await page.click('#swLabels')
        results['edit'] = {'afterEdit': edit, 'afterReload': persist, 'list': lst, 'switch': sw, 'errors': errs}
        await ctx.close()

        # ── 3. 부모 브리지 · 키오스크 · 날씨 연동 ──
        harness = ROOT + '/work/_whhex_harness.html'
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
    var bays = [{id:'A-1-1',item:'브리지 품목',shape:'tonebag',qty:9,unit:'BAG',status:'urgent',color:'#ef4444',memo:'INIT 테스트',photos:[]}];
    e.source.postMessage({type:'JISU_WAREHOUSE_3D_INIT', db:true, kiosk:true, rev:5, weather:'rain',
      data: JSON.stringify({version:3, seededRev:3, savedAt:1, bays:bays})}, '*');
    setTimeout(function(){ e.source.postMessage({type:'JISU_WAREHOUSE_3D_SYNC', rev:6, data: JSON.stringify({version:3, seededRev:3, savedAt:2, bays:[{id:'A-1-1',item:'동기화 품목',shape:'carton',qty:3,unit:'BOX',status:'ship',memo:'',photos:[]}]})}, '*'); }, 300);
    setTimeout(function(){ e.source.postMessage({type:'JISU_WAREHOUSE_3D_WEATHER', weather:'clear'}, '*'); }, 900);
  }
});
</script>''')
        ctx = await browser.new_context(viewport={'width': 1280, 'height': 900})
        page = await ctx.new_page()
        errs2 = []
        page.on('pageerror', lambda e: errs2.append('pageerror:%s' % e))
        page.on('console', lambda m: errs2.append('console:%s:%s' % (m.type, m.text)) if m.type == 'error' else None)
        await page.route('http://**', block)
        await page.route('https://**', block)
        await page.goto('file://' + harness, wait_until='load')
        await page.wait_for_timeout(700)
        frame = page.frames[1]
        bridge = await frame.evaluate("""() => ({
          readonly: window.__wh3d.readonly(), dbLinked: window.__wh3d.dbLinked(),
          mapTitle: document.querySelector('#mapFrame .cell[data-id="A-1-1"]').title,
          mapSt: document.querySelector('#mapFrame .cell[data-id="A-1-1"]').getAttribute('data-st'),
          cardItem: document.querySelector('#board .cell[data-id="A-1-1"] .c-item').textContent,
          chip: document.getElementById('syncTxt').textContent,
          disabled: document.getElementById('fItem').disabled,
          view: document.getElementById('stage').getAttribute('data-view'),
          weatherAfterInit: window.__wh3d.weather(),
          rainLightOn: getComputedStyle(document.getElementById('whRainLight')).opacity,
          imgFilter: getComputedStyle(document.getElementById('mapImg')).filter
        })""")
        await page.wait_for_timeout(1100)
        weather2 = await frame.evaluate("""() => ({weather: window.__wh3d.weather(),
          lightOff: getComputedStyle(document.getElementById('whRainLight')).opacity,
          filter: getComputedStyle(document.getElementById('mapImg')).filter})""")
        await frame.click('#mapFrame .cell[data-id="A-2-1"]')
        before = await frame.evaluate("() => window.__wh3d.data().bays.find(b=>b.id==='A-2-1').item")
        await frame.evaluate("""() => { const el = document.getElementById('fItem'); el.disabled=false; el.value='읽기전용 시도';
             el.dispatchEvent(new Event('input', {bubbles:true})); }""")
        after2 = await frame.evaluate("() => window.__wh3d.data().bays.find(b=>b.id==='A-2-1').item")
        results['bridge'] = {'state': bridge, 'weatherAfterMsg': weather2, 'roEditBlocked': before == after2, 'errors': errs2}
        await ctx.close()
        await browser.close()

        with open(QA + '/qa.json', 'w', encoding='utf-8') as f:
            json.dump(results, f, ensure_ascii=False, indent=2)
        print(json.dumps(results, ensure_ascii=False, indent=2))

asyncio.run(main())
