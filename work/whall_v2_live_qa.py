# -*- coding: utf-8 -*-
"""창고 `입구 정면 전체`(#mapImg) 1안 ↔ 2안 — 라이브(https) 검증 + 증적 캡처 (2026-12-17)

수뽕 님 지시 — 창고 `입구 정면 전체` 도 메인 지도 테마(1안 ↔ 2안)와 연동.
  1안 = warehouse-hextech-map.webp(2D 일러스트) · 2안 = warehouse-hextech-map-v2.webp(실사 전체 사진)

확인하는 것
  ① 라이브 창고 `?variant=2` — #mapImg 가 -v2.webp(1920×1080) · 61칸(A11~D62) · 라벨 겹침 0
  ② 라이브 대시보드 — 지도 버튼으로 2안 → 창고 모달 열기 → 그 안의 `입구 정면 전체` 도 -v2.webp(재로드 없이·61칸)
  ③ 1안으로 되돌리면 창고 지도도 1안 그림으로 (idle 왕복)
  ④ PC(1920)·모바일(412) 가로 넘침 0 · 콘솔 error / pageerror 0
  ⑤ 증적 2장 — downloads/posco-m-wh-all-v2-pc-20261217.png · -412- (라이브 `?variant=2` `입구 정면 전체`)
     + 대시보드 경로 2장(tmp) — 지도 2안 토글 → 창고 모달

라이브(github.io) 밖 http(s)·운영 Firebase·푸시는 전부 막는다(쓰기 0).

  LD_LIBRARY_PATH=/workspace/tmp/libs python3 work/whall_v2_live_qa.py
"""
import asyncio
import json
import os
import re
import sys

from playwright.async_api import async_playwright

LIVE = 'https://coarfamily-cyber.github.io/POSCO-M/JISU/'
WH = LIVE + 'warehouse-3d.html'
OUT = '/workspace/downloads'
TMP = '/workspace/work/wh-all-v2/live'
RESULT = []


def check(name, ok, detail=''):
    RESULT.append({'name': name, 'ok': bool(ok), 'detail': str(detail)[:400]})
    print(('OK   ' if ok else 'FAIL ') + name + ((' — ' + str(detail)[:240]) if detail else ''))


async def block(route):
    u = route.request.url
    if u.startswith('https://coarfamily-cyber.github.io/'):
        await route.continue_()
    else:
        await route.abort()


MAP_JS = """() => {
  const img = document.getElementById('mapImg');
  const labels = [...document.querySelectorAll('#mapLabels .clabel')];
  const boxes = labels.map(el => { const r = el.getBoundingClientRect();
    return {t: el.textContent.trim(), x: r.x, y: r.y, w: r.width, h: r.height}; });
  let overlaps = 0, worst = null;
  for (let i = 0; i < boxes.length; i++) for (let j = i + 1; j < boxes.length; j++) {
    const a = boxes[i], b = boxes[j];
    const ix = Math.min(a.x + a.w, b.x + b.w) - Math.max(a.x, b.x);
    const iy = Math.min(a.y + a.h, b.y + b.h) - Math.max(a.y, b.y);
    if (ix > 0.5 && iy > 0.5) { overlaps++; if (!worst) worst = [a.t, b.t]; }
  }
  const names = labels.map(l => l.textContent.trim()).sort();
  const view = document.querySelector('#viewTabs button.is-on');
  return {
    variant: document.documentElement.getAttribute('data-warehouse-variant'),
    src: img ? img.getAttribute('src') : null,
    natural: img ? [img.naturalWidth, img.naturalHeight] : null,
    complete: img ? (img.complete && img.naturalWidth > 0) : false,
    labels: labels.length, overlaps, worst,
    first: names[0], last: names[names.length - 1], uniq: new Set(names).size,
    view: view ? view.textContent.replace(/\\s+/g, ' ').trim() : null,
    mapVisible: (() => { const f = document.getElementById('mapFrame'); if (!f) return false;
      const r = f.getBoundingClientRect(); return r.width > 0 && r.height > 0; })(),
    scrollW: document.documentElement.scrollWidth, clientW: document.documentElement.clientWidth
  };
}
"""


async def main():
    os.makedirs(TMP, exist_ok=True)
    errors = []
    async with async_playwright() as pw:
        browser = await pw.chromium.launch(executable_path='/workspace/.tools/browsers/chromium_headless_shell-1148/chrome-linux/headless_shell',
                                           args=['--no-sandbox', '--disable-dev-shm-usage'])

        # ══ 1) 라이브 창고 `?variant=2` — `입구 정면 전체` 2안 ═════════════════
        for (vw, vh, tag, shot) in ((1920, 1080, 'pc', 'posco-m-wh-all-v2-pc-20261217.png'),
                                    (412, 915, '412', 'posco-m-wh-all-v2-412-20261217.png')):
            ctx = await browser.new_context(viewport={'width': vw, 'height': vh}, is_mobile=(tag == '412'),
                                            has_touch=(tag == '412'), device_scale_factor=1)
            pg = await ctx.new_page()
            err = []
            pg.on('console', lambda m, e=err: e.append('console:' + m.text[:160])
                  if (m.type == 'error' and 'Failed to load resource' not in m.text) else None)
            pg.on('pageerror', lambda ex, e=err: e.append('pageerror:' + str(ex)[:160]))
            await pg.route('https://**', block)
            await pg.goto(WH + '?variant=2&v=verify20261217', wait_until='load')
            await pg.wait_for_function("() => { const i=document.getElementById('mapImg'); return i && i.complete && i.naturalWidth>0; }", timeout=45000)
            await pg.wait_for_timeout(1500)
            d = await pg.evaluate(MAP_JS)
            check('①-%s 라이브 `입구 정면 전체` 2안 = -v2.webp' % tag, '-v2.webp' in (d['src'] or ''), d['src'])
            check('①-%s 2안 지도 1920×1080' % tag, d['natural'] == [1920, 1080], d['natural'])
            check('①-%s 61칸(A11~D62) 라벨' % tag, d['labels'] == 61 and d['first'] == 'A11' and d['last'] == 'D62' and d['uniq'] == 61,
                  (d['labels'], d['first'], d['last'], d['uniq']))
            check('①-%s 라벨 겹침 0' % tag, d['overlaps'] == 0, d['worst'])
            check('①-%s `입구 정면 전체` 탭이 열려 있음' % tag, d['view'] and d['view'].startswith('입구 정면') and d['mapVisible'], d['view'])
            check('①-%s 가로 넘침 0' % tag, d['scrollW'] - d['clientW'] <= 0, '%s/%s' % (d['scrollW'], d['clientW']))
            await pg.screenshot(path=os.path.join(OUT, shot))
            # 1안으로 되돌리면 그림도 1안 (왕복)
            await pg.evaluate("() => window.postMessage({type:'JISU_MAP_VARIANT', variant:'1'}, location.origin)")
            await pg.wait_for_timeout(700)
            d1 = await pg.evaluate(MAP_JS)
            check('③-%s 1안 → 지도도 1안 그림' % tag,
                  'warehouse-hextech-map.webp' in (d1['src'] or '') and '-v2' not in (d1['src'] or ''), d1['src'])
            await pg.evaluate("() => window.postMessage({type:'JISU_MAP_VARIANT', variant:'2'}, location.origin)")
            await pg.wait_for_timeout(700)
            d2 = await pg.evaluate(MAP_JS)
            check('③-%s 다시 2안 → 지도 -v2' % tag, '-v2.webp' in (d2['src'] or ''), d2['src'])
            check('④-%s 콘솔 error 0 · pageerror 0' % tag, not err, err[:3])
            await ctx.close()

        # ══ 2) 라이브 대시보드 — 지도 2안 토글 → 창고 모달 `입구 정면 전체` ══════
        #    (대시보드는 무거워 이 스크립트로는 페이지가 죽는 환경이 있어, 모달 검증은
        #     work/whall_dash_live.py 가 맡는다 — WH_SKIP_DASH=1 로 끈다)
        for (vw, vh, tag) in (() if os.environ.get('WH_SKIP_DASH') == '1' else ((1920, 1080, 'pc'), (412, 915, '412'))):
            ctx = await browser.new_context(viewport={'width': vw, 'height': vh}, is_mobile=(tag == '412'),
                                            has_touch=(tag == '412'), device_scale_factor=1)
            pg = await ctx.new_page()
            derr = []

            def _con(m, e=derr):
                if m.type != 'error':
                    return
                t = m.text[:200]
                if 'Cross origin' in t or 'ERR_FAILED' in t or 'net::' in t or 'URL scheme' in t:
                    return
                e.append('console:' + t)
            pg.on('console', _con)
            pg.on('pageerror', lambda ex: derr.append('pageerror:%s' % str(ex)[:160]))
            await pg.route('https://**', block)
            await pg.add_init_script("try{ localStorage.setItem('jisu-user','7777'); localStorage.setItem('jisu-auth','1'); }catch(e){}")
            await pg.goto(LIVE + '?v=verify20261217', wait_until='load')
            await pg.wait_for_timeout(2500)
            # 지도 테마를 2안으로 (사용자가 누르는 그 버튼)
            for _ in range(3):
                mode = await pg.evaluate("() => document.documentElement.getAttribute('data-map-style')")
                if mode == '2':
                    break
                await pg.evaluate("() => { const b=document.getElementById('jisuMapStyleBtn'); if(b) b.click(); }")
                await pg.wait_for_timeout(800)
            check('②-%s 대시보드 지도 테마 = 2안' % tag, mode == '2', mode)
            await pg.evaluate("() => { try { window.jisuWarehouse3d.open(); } catch(e){} }")
            await pg.wait_for_timeout(3000)
            await pg.evaluate("() => { document.querySelectorAll('#loginGate,#authGate,.login-gate,#jisuLoginGate').forEach(e => e.style.display='none'); }")
            fr = None
            for f in pg.frames:
                if 'warehouse-3d.html' in (f.url or ''):
                    fr = f
            if fr is None:
                check('②-%s 창고 모달 iframe 로드' % tag, False, [f.url for f in pg.frames][:5])
                await ctx.close()
                continue
            src = await pg.evaluate("() => document.getElementById('jisuWarehouse3dFrame').getAttribute('src')")
            check('②-%s iframe URL 에 variant=2' % tag, 'variant=2' in src, src)
            dm = await fr.evaluate(MAP_JS)
            check('②-%s 모달 `입구 정면 전체` 가 -v2.webp' % tag, '-v2.webp' in (dm['src'] or ''), dm['src'])
            check('②-%s 모달 지도 1920×1080 · 61칸 · 겹침 0' % tag,
                  dm['natural'] == [1920, 1080] and dm['labels'] == 61 and dm['overlaps'] == 0,
                  (dm['natural'], dm['labels'], dm['overlaps']))
            await pg.screenshot(path=os.path.join(TMP, 'dash-%s-v2.png' % tag))
            # 창고를 연 채 지도 버튼을 1안으로 → 창고 지도도 1안, 다시 2안
            await pg.evaluate("() => { const b=document.getElementById('jisuMapStyleBtn'); if(b) b.click(); }")
            await pg.wait_for_timeout(900)
            d1 = await fr.evaluate(MAP_JS)
            check('②-%s 연 채 1안 토글 → 모달 지도 1안' % tag,
                  'warehouse-hextech-map.webp' in (d1['src'] or '') and '-v2' not in (d1['src'] or ''), d1['src'])
            await pg.evaluate("() => { const b=document.getElementById('jisuMapStyleBtn'); if(b) b.click(); }")
            await pg.wait_for_timeout(900)
            d2 = await fr.evaluate(MAP_JS)
            check('②-%s 연 채 2안 토글 → 모달 지도 -v2' % tag, '-v2.webp' in (d2['src'] or ''), d2['src'])
            check('④-%s 대시보드 콘솔·페이지 예외 0' % tag, not derr, derr[:3])
            ov = await pg.evaluate("() => document.documentElement.scrollWidth - window.innerWidth")
            check('④-%s 대시보드 가로 넘침 0' % tag, ov <= 1, ov)
            await ctx.close()

        await browser.close()

    bad = [r for r in RESULT if not r['ok']]
    print('\nFAIL %d / OK %d' % (len(bad), len(RESULT) - len(bad)))
    with open('/workspace/downloads/posco-m-wh-all-v2-qa-20261217.json', 'w', encoding='utf-8') as f:
        json.dump({'live': LIVE, 'fail': len(bad), 'total': len(RESULT), 'items': RESULT}, f, ensure_ascii=False, indent=1)
    for r in bad:
        print('  ✗', r['name'], r['detail'])
    sys.exit(1 if bad else 0)


asyncio.run(main())
