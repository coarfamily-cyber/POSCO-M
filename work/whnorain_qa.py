import asyncio, json, os
from playwright.async_api import async_playwright

ROOT = '/workspace/repos/POSCO-M'
FILE = 'file://' + ROOT + '/JISU/warehouse-3d.html'
OUT = '/workspace/downloads'
QA = '/workspace/tmp/whnorain'


async def block(route):
    await route.abort()


async def main():
    os.makedirs(OUT, exist_ok=True)
    os.makedirs(QA, exist_ok=True)
    results = {}
    async with async_playwright() as p:
        browser = await p.chromium.launch(args=['--allow-file-access-from-files'])

        # ── 1. 크기별(1920·412·360) · 옛 링크(?weather=rain) 포함 ──
        for name, w, h in [('pc', 1920, 1080), ('m412', 412, 915), ('m360', 360, 740)]:
            for q in ('', '?weather=rain', '?weather=snow'):
                ctx = await browser.new_context(viewport={'width': w, 'height': h}, device_scale_factor=1)
                page = await ctx.new_page()
                errors = []
                page.on('console', lambda m: errors.append('console:%s:%s' % (m.type, m.text))
                        if m.type in ('error', 'warning') else None)
                page.on('pageerror', lambda e: errors.append('pageerror:%s' % e))
                await page.route('http://**', block)
                await page.route('https://**', block)
                await page.goto(FILE + q, wait_until='load')
                await page.wait_for_timeout(700)

                info = await page.evaluate("""() => {
                  const frame = document.getElementById('mapFrame');
                  const fr = frame.getBoundingClientRect();
                  const mapCells = [...document.querySelectorAll('#mapFrame .cell')];
                  const byZone = {};
                  mapCells.forEach(c => { const z = c.getAttribute('data-id')[0]; byZone[z] = (byZone[z]||0)+1; });
                  let outOfFrame = 0, outOfVp = 0;
                  mapCells.forEach(c => {
                    const r = c.getBoundingClientRect();
                    if (r.left < fr.left - 1 || r.right > fr.right + 1 || r.top < fr.top - 1 || r.bottom > fr.bottom + 1) outOfFrame++;
                    if (r.left < -0.5 || r.right > window.innerWidth + 0.5) outOfVp++;
                  });
                  const stage = document.getElementById('stage');
                  const img = document.getElementById('mapImg');
                  const cs = getComputedStyle(img);
                  // 지도 프레임 안에 깔린 레이어 전부 — 날씨 레이어가 없어야 한다
                  const layers = [...frame.querySelectorAll('*')].map(e => (e.className && e.className.baseVal !== undefined ? e.className.baseVal : e.className) + '|' + (e.id||''));
                  return {
                    weatherAttr: stage.getAttribute('data-weather'),
                    canvasCount: frame.querySelectorAll('canvas').length,
                    weatherClasses: frame.querySelectorAll('.weather-fx,.atmo-overlay,.rain-tint-overlay,.rain-lighting-overlay,.lightning-flash').length,
                    rlElements: frame.querySelectorAll('[class^="rl-"],[class*=" rl-"]').length,
                    imgFilter: cs.filter, imgOpacity: cs.opacity, imgTransition: cs.transition,
                    layers,
                    mapCellCount: mapCells.length, byZone,
                    cardCellCount: document.querySelectorAll('#board .cell').length,
                    frame: {x: Math.round(fr.x), y: Math.round(fr.y), w: +fr.width.toFixed(2), h: +fr.height.toFixed(2), ratio: +(fr.width/fr.height).toFixed(3)},
                    mapImg: {complete: img.complete, nw: img.naturalWidth, nh: img.naturalHeight},
                    outOfFrame, outOfVp,
                    docSW: document.documentElement.scrollWidth, docCW: document.documentElement.clientWidth, vw: window.innerWidth,
                    hasWeatherKey: !!(window.__wh3d && 'weather' in window.__wh3d),
                    view: stage.getAttribute('data-view')
                  };
                }""")
                results['%s%s' % (name, q or '-none')] = {'info': info, 'errors': errors}
                if name == 'pc' and q == '':
                    await page.screenshot(path=f'{QA}/qa-pc.png')
                    await page.screenshot(path=f'{OUT}/posco-m-warehouse-no-rain-20261216.png')
                if name == 'm412' and q == '':
                    await page.screenshot(path=f'{QA}/qa-412.png')
                # 구역 5종 + 칸 클릭 편집 (한 번만)
                if q == '':
                    views = {}
                    for view, sel in [('A', 'A-3-2'), ('BC', 'C-2-3'), ('D', 'D-6-1'), ('E', 'E-2')]:
                        await page.click(f'#viewTabs button[data-view="{view}"]')
                        await page.wait_for_timeout(140)
                        await page.click(f'#board .cell[data-id="{sel}"]')
                        await page.wait_for_timeout(140)
                        views[view] = await page.evaluate("""(sel) => {
                          const z = sel[0];
                          const zone = document.querySelector('#board .zone.z-' + z);
                          const el = document.querySelector('#board .cell[data-id="' + sel + '"]');
                          return {label: document.getElementById('selLabel').textContent,
                                  item: document.getElementById('fItem').value,
                                  qty: document.getElementById('fQty').value,
                                  zoneVisible: zone ? getComputedStyle(zone).display !== 'none' : false,
                                  selCls: el.classList.contains('is-sel'),
                                  view: document.getElementById('stage').getAttribute('data-view'),
                                  mapDisplay: getComputedStyle(document.getElementById('mapWrap')).display,
                                  zoomDisplay: getComputedStyle(document.getElementById('zoomWrap')).display,
                                  docSW: document.documentElement.scrollWidth, vw: window.innerWidth};
                        }""", sel)
                    await page.click('#viewTabs button[data-view="all"]')
                    await page.wait_for_timeout(200)
                    after = await page.evaluate("""() => ({
                      view: document.getElementById('stage').getAttribute('data-view'),
                      ratio: +(document.getElementById('mapFrame').getBoundingClientRect().width / document.getElementById('mapFrame').getBoundingClientRect().height).toFixed(3),
                      canvas: document.getElementById('mapFrame').querySelectorAll('canvas').length,
                      mapCells: document.querySelectorAll('#mapFrame .cell').length,
                      docSW: document.documentElement.scrollWidth, vw: window.innerWidth})""")
                    results['%s%s' % (name, q or '-none')]['views'] = views
                    results['%s%s' % (name, q or '-none')]['backToAll'] = after
                await ctx.close()

        # ── 2. 부모 브리지(INIT 에 날씨까지 실어 보내는 옛 부모) · 키오스크 ──
        harness = ROOT + '/work/_whnorain_harness.html'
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
    setTimeout(function(){ e.source.postMessage({type:'JISU_WAREHOUSE_3D_WEATHER', weather:'snow'}, '*'); }, 900);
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
          weatherAttr: document.getElementById('stage').getAttribute('data-weather'),
          canvas: document.querySelectorAll('#mapForm, #mapFrame canvas').length,
          imgFilter: getComputedStyle(document.getElementById('mapImg')).filter,
          mapCells: document.querySelectorAll('#mapFrame .cell').length
        })""")
        await page.wait_for_timeout(1100)
        after_msg = await frame.evaluate("""() => ({
          weatherAttr: document.getElementById('stage').getAttribute('data-weather'),
          canvas: document.querySelectorAll('#mapFrame canvas').length,
          filter: getComputedStyle(document.getElementById('mapImg')).filter,
          mapCells: document.querySelectorAll('#mapFrame .cell').length})""")
        await frame.click('#mapFrame .cell[data-id="A-2-1"]')
        before = await frame.evaluate("() => window.__wh3d.data().bays.find(b=>b.id==='A-2-1').item")
        await frame.evaluate("""() => { const el = document.getElementById('fItem'); el.disabled=false; el.value='읽기전용 시도';
             el.dispatchEvent(new Event('input', {bubbles:true})); }""")
        after2 = await frame.evaluate("() => window.__wh3d.data().bays.find(b=>b.id==='A-2-1').item")
        results['bridge'] = {'state': bridge, 'afterWeatherMsg': after_msg,
                             'roEditBlocked': before == after2, 'errors': errs2}
        await ctx.close()
        await browser.close()

        with open(QA + '/qa.json', 'w', encoding='utf-8') as f:
            json.dump(results, f, ensure_ascii=False, indent=2)
        print(json.dumps(results, ensure_ascii=False, indent=2))


asyncio.run(main())
