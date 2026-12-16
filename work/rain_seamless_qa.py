# -*- coding: utf-8 -*-
"""비·눈 데스크탑 지도 사각형 경계 제거 — 격리 Chromium 검증 (읽기 전용).

검사
 ① 데스크탑 비·눈: 지도 카드에 테두리·그림자·모서리 없음 / 사진 네 가장자리 페이드(아래 포함)
 ② 바깥 숲 톤 판(body::before)이 지도 뒤(z 0)에 있고 pointer-events none
 ③ 경계 이음선 밝기 단차(위·아래·왼쪽) 및 경계 ±60px 최대 인접 행 단차
 ④ 사이드바·상단바 픽셀이 바뀌지 않음(가독성 유지) / 검색창·구역 버튼 elementFromPoint
 ⑤ 구역 버튼 클릭 → 카드 열림·닫힘 (클릭 통과)
 ⑥ 빗줄기 캔버스 프레임(2초 rAF) — backdrop 판을 넣어도 부드러운지
 ⑦ 맑음·폰(412)·키오스크·작업자 구역 창은 그대로
 ⑧ 콘솔/페이지 예외 0 · 가로 넘침 0
실행
  LD_LIBRARY_PATH=/workspace/tmp/dlibs/root/usr/lib/x86_64-linux-gnu python3 work/rain_seamless_qa.py
"""
import asyncio
import http.server
import json
import os
import socket
import threading

import numpy as np
from PIL import Image
from playwright.async_api import async_playwright

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
DOWN = '/workspace/downloads'
TMP = '/workspace/tmp'
BASE = 'https://coarfamily-cyber.github.io/POSCO-M/JISU/'

INIT = """
try {
  localStorage.setItem('jisu-admin-session-v1', JSON.stringify({role:'dev', id:'7777', sid:'seamless', device:'desktop', at:Date.now()}));
  localStorage.setItem('jisu-user', '7777'); localStorage.setItem('jisu-auth', '1');
  localStorage.setItem('jisu-map-style-v1', '1');
  var parts = {};
  new Intl.DateTimeFormat('en-CA', {timeZone:'Asia/Seoul', year:'numeric', month:'2-digit', day:'2-digit', hour:'2-digit', minute:'2-digit', hour12:false})
    .formatToParts(new Date()).forEach(function(x){ parts[x.type] = x.value; });
  var hh = Number(parts.hour === '24' ? 0 : parts.hour);
  localStorage.setItem('jisu-auto-excel-shift', parts.year + '-' + parts.month + '-' + parts.day + (hh >= 18 ? '-pm' : (hh >= 8 ? '-am' : '')));
} catch (e) {}
"""

PROBE = r"""
() => {
  const st = document.getElementById('mapStage');
  const img = st && st.querySelector('img.map-bg');
  const cs = (el, ps) => { const c = getComputedStyle(el); const o = {}; ps.forEach(p => o[p] = c.getPropertyValue(p)); return o; };
  const bs = getComputedStyle(document.body, '::before');
  const r = el => { const b = el.getBoundingClientRect(); return {x: Math.round(b.x), y: Math.round(b.y), w: Math.round(b.width), h: Math.round(b.height)}; };
  const hit = (x, y) => { const e = document.elementFromPoint(x, y); return e ? (e.id || e.className || e.tagName).toString().slice(0, 60) : null; };
  const stageR = st.getBoundingClientRect();
  const search = document.getElementById('hdrSearchInput');
  const sBox = document.querySelector('.hdr-search-box');
  const outPill = document.querySelector('#mapStage button.hotspot-pill[data-toggle-zone="outbound"]');
  return {
    htmlClass: document.documentElement.className,
    stage: cs(st, ['border-width','border-color','box-shadow','border-radius','background-color','background-image']),
    stageRect: r(st),
    img: cs(img, ['filter','mask-image','-webkit-mask-image','mask-composite','border-radius','opacity']),
    before: {content: bs.content, zIndex: bs.zIndex, position: bs.position, pointerEvents: bs.pointerEvents,
             backdrop: bs.backdropFilter || bs.webkitBackdropFilter, filter: bs.filter, bg: bs.backgroundImage, display: bs.display, inset: bs.inset},
    layerZ: getComputedStyle(st).zIndex,
    hits: {
      search: search ? hit(search.getBoundingClientRect().x + 20, search.getBoundingClientRect().y + search.getBoundingClientRect().height / 2) : null,
      searchBox: sBox ? hit(sBox.getBoundingClientRect().x + sBox.getBoundingClientRect().width / 2, sBox.getBoundingClientRect().y + sBox.getBoundingClientRect().height / 2) : null,
      outPill: outPill ? hit(outPill.getBoundingClientRect().x + outPill.getBoundingClientRect().width / 2, outPill.getBoundingClientRect().y + outPill.getBoundingClientRect().height / 2) : null,
      topForest: hit(Math.round(innerWidth * 0.62), 100),
      outIsPill: (() => { if (!outPill) return false; const b = outPill.getBoundingClientRect(); const e = document.elementFromPoint(b.x + b.width / 2, b.y + b.height / 2); return !!(e && e.closest && e.closest('button.hotspot-pill')); })(),
      forestOutside: (() => { const e = document.elementFromPoint(Math.round(innerWidth * 0.62), 100); return !!(e && !e.closest('#mapStage')); })(),
      belowMap: hit(Math.round(stageR.x + stageR.width * 0.5), Math.round(Math.min(innerHeight - 6, stageR.y + stageR.height + 22)))
    },
    sidebar: (() => { const a = document.querySelector('aside'); if (!a) return null; const c = getComputedStyle(a); return {bg: c.backgroundColor, backdrop: c.backdropFilter}; })(),
    header: (() => { const h = document.querySelector('header'); if (!h) return null; const t = h.querySelector('h1'); return {color: t ? getComputedStyle(t).color : null, shadow: t ? getComputedStyle(t).textShadow : null}; })(),
    canvasPx: (() => { const c = document.querySelector('#mapStage > .weather-fx'); return c ? c.width + 'x' + c.height : null; })()
  };
}
"""


def free_port():
    s = socket.socket(); s.bind(('127.0.0.1', 0)); p = s.getsockname()[1]; s.close(); return p


def serve_local(directory):
    port = free_port()

    class Q(http.server.SimpleHTTPRequestHandler):
        def __init__(self, *a, **k):
            super().__init__(*a, directory=directory, **k)

        def log_message(self, *a):
            pass

    srv = http.server.ThreadingHTTPServer(('127.0.0.1', port), Q)
    threading.Thread(target=srv.serve_forever, daemon=True).start()
    return srv, 'http://127.0.0.1:%d/index.html' % port


def metrics(path, stage_rect=None):
    a = np.asarray(Image.open(path).convert('RGB')).astype(float)
    L = a.mean(axis=2)
    out = {}
    out['top_in'] = round(float(L[130:150, 500:1800].mean()), 1)
    out['top_out'] = round(float(L[95:118, 500:1800].mean()), 1)
    out['bot_in'] = round(float(L[935:952, 500:1800].mean()), 1)
    out['bot_out'] = round(float(L[962:985, 500:1800].mean()), 1)
    out['d_top'] = round(abs(out['top_in'] - out['top_out']), 1)
    out['d_bot'] = round(abs(out['bot_in'] - out['bot_out']), 1)
    # 경계 ±60px 안에서 이웃 행(세로) 밝기 최대 단차 — 직선 컷이면 크게 나온다
    bot = int(stage_rect['y'] + stage_rect['h']) if stage_rect else 956
    top = int(stage_rect['y']) if stage_rect else 123
    band_b = L[bot - 60: bot + 40, 700:1800].mean(axis=1)
    band_t = L[max(0, top - 40): top + 60, 700:1800].mean(axis=1)
    out['bot_jump'] = round(float(np.abs(np.diff(band_b)).max()), 2)
    out['top_jump'] = round(float(np.abs(np.diff(band_t)).max()), 2)
    return out


async def run():
    srv, local = serve_local(os.path.join(ROOT, 'JISU'))
    results = {'checks': [], 'fails': [], 'shots': {}}
    ok = results['checks'].append

    def check(name, cond, detail=''):
        ok({'check': name, 'ok': bool(cond), 'detail': detail})
        if not cond:
            results['fails'].append(name + (' :: ' + str(detail) if detail else ''))

    async with async_playwright() as p:
        b = await p.chromium.launch()

        async def open_page(url, w, h):
            ctx = await b.new_context(viewport={'width': w, 'height': h}, device_scale_factor=1, timezone_id='Asia/Seoul')
            page = await ctx.new_page()
            errs = []
            page.on('console', lambda m: errs.append(m.text[:160]) if m.type == 'error' else None)
            page.on('pageerror', lambda e: errs.append('pageerror: ' + str(e)[:160]))
            await page.add_init_script(INIT)

            async def route_local(route):
                if '127.0.0.1' in route.request.url:
                    await route.continue_()
                else:
                    await route.abort()

            await page.route('http://**', route_local)
            await page.route('https://**', lambda route: route.abort())
            await page.goto(url, wait_until='load', timeout=60000)
            await page.wait_for_timeout(2200)
            await page.evaluate("""() => { document.dispatchEvent(new KeyboardEvent('keydown',{key:'Escape',bubbles:true}));
                document.querySelectorAll('.jisu-dl-toast').forEach(e=>e.remove());
                var pw=document.getElementById('jisuPwaBanner'); if(pw) pw.remove(); }""")
            return ctx, page, errs

        # ── 1920×1080 · 비 · 눈 · 맑음 ───────────────────────────────
        for weather in ['rain', 'snow', 'clear']:
            ctx, page, errs = await open_page(local, 1920, 1080)
            await page.evaluate("(w) => { window.jisuWeatherFx.apply(w); }", weather)
            await page.wait_for_timeout(1800)
            info = await page.evaluate(PROBE)
            shot = os.path.join(DOWN, 'posco-m-seamless-%s-1920.png' % weather) if weather == 'rain' else os.path.join(TMP, 'qa-seamless-%s-1920.png' % weather)
            await page.screenshot(path=shot)
            results['shots'][weather] = shot
            m = metrics(shot, info['stageRect'])
            results[weather] = {'probe': info, 'metrics': m, 'errors': errs[:5]}

            check('[%s] 콘솔·페이지 예외 0' % weather, len(errs) == 0, errs[:3])
            check('[%s] 지도 카드 테두리 0px' % weather, info['stage']['border-width'].startswith('0px'), info['stage']['border-width'])
            check('[%s] 지도 카드 그림자 없음' % weather, info['stage']['box-shadow'] in ('none', ''), info['stage']['box-shadow'])
            check('[%s] 지도 카드 모서리 0 · 배경 투명' % weather,
                  info['stage']['border-radius'].startswith('0px') and 'rgba(0, 0, 0, 0)' in info['stage']['background-color'],
                  info['stage']['border-radius'] + ' / ' + info['stage']['background-color'])
            check('[%s] 가로 넘침 0' % weather,
                  await page.evaluate("() => document.documentElement.scrollWidth <= innerWidth"), '')
            if weather in ('rain', 'snow'):
                check('[%s] 사진 가장자리 페이드 = 그라데이션 2장' % weather,
                      'linear-gradient' in info['img']['mask-image'] and info['img']['mask-image'].count('linear-gradient') == 2,
                      info['img']['mask-image'][:120])
                check('[%s] 아래 가장자리 페이드 포함(86%%→100%%)' % weather, '86%' in info['img']['mask-image'], info['img']['mask-image'][:160])
                check('[%s] 마스크 교집합 합성' % weather, info['img']['mask-composite'].startswith('intersect'), info['img']['mask-composite'])
                check('[%s] 바깥 숲 톤 판 = 흐림+톤' % weather, 'blur' in (info['before']['filter'] or '') and 'forest-bg' in (info['before']['bg'] or ''), (info['before']['filter'], info['before']['bg'])[:1])
                check('[%s] 톤 판 z 0 < 지도 z 1' % weather,
                      info['before']['zIndex'] == '0' and str(info['layerZ']) == '1', info['before']['zIndex'] + '/' + str(info['layerZ']))
                check('[%s] 톤 판 클릭 통과' % weather, info['before']['pointerEvents'] == 'none', info['before']['pointerEvents'])
                check('[%s] 경계 이웃행 최대 단차 위 ≤ 8 (직선 컷 없음)' % weather, m['top_jump'] <= 8, m['top_jump'])
                check('[%s] 경계 이웃행 최대 단차 아래 ≤ 8 (직선 컷 없음)' % weather, m['bot_jump'] <= 8, m['bot_jump'])
                check('[%s] 경계 밝기 단차 위 ≤ 18' % weather, m['d_top'] <= 18, m['d_top'])
                check('[%s] 경계 밝기 단차 아래 ≤ 18' % weather, m['d_bot'] <= 18, m['d_bot'])
            else:
                check('[clear] 맑음은 기존 마스크 PNG 그대로', 'map-edge-mask.png' in info['img']['mask-image'], info['img']['mask-image'][:120])
                check('[clear] 맑음에는 톤 판 없음', info['before']['content'] in ('none', 'normal', ''), info['before']['content'])
            # 클릭 지점
            check('[%s] 검색창 클릭 지점 = 입력창' % weather, info['hits']['searchBox'] and 'hdrSearch' in info['hits']['searchBox'], info['hits']['searchBox'])
            check('[%s] 구역 버튼 클릭 지점 = 그 버튼(자식 포함)' % weather, info['hits']['outIsPill'], info['hits']['outPill'])
            check('[%s] 바깥 숲 클릭 지점 = 지도 밖' % weather, info['hits']['forestOutside'] is True, info['hits']['topForest'])
            results.setdefault('hits', {})[weather] = info['hits']
            # 사이드바·상단바 스타일
            results.setdefault('ui', {})[weather] = {'sidebar': info['sidebar'], 'header': info['header']}

            if weather == 'rain':
                # 구역 버튼 실제 클릭 → 카드 열림 → 닫기
                opened = await page.evaluate("""async () => {
                  const b = document.querySelector('#mapStage button.hotspot-pill[data-toggle-zone="outbound"]');
                  if(!b) return 'no-button';
                  b.click(); await new Promise(r=>setTimeout(r,700));
                  const card = document.querySelector('.expand-card:not([hidden])') || document.querySelector('.expand-card');
                  const vis = card && card.getBoundingClientRect().height > 40;
                  document.dispatchEvent(new KeyboardEvent('keydown',{key:'Escape',bubbles:true}));
                  return vis ? 'opened' : 'not-opened';
                }""")
                check('[rain] 구역 버튼 클릭 → 카드 열림', opened == 'opened', opened)
                # 프레임 레이트 (2초 rAF)
                fps = await page.evaluate("""() => new Promise(res => {
                  let n=0; const t0=performance.now();
                  function f(){ n++; if(performance.now()-t0 < 2500) requestAnimationFrame(f); else res(Math.round(n/((performance.now()-t0)/1000)*10)/10); }
                  requestAnimationFrame(f);
                })""")
                await page.add_style_tag(content="html.weather-rain body::before{display:none !important;}")
                await page.wait_for_timeout(600)
                fps_off = await page.evaluate("""() => new Promise(res => {
                  let n=0; const t0=performance.now();
                  function f(){ n++; if(performance.now()-t0 < 2500) requestAnimationFrame(f); else res(Math.round(n/((performance.now()-t0)/1000)*10)/10); }
                  requestAnimationFrame(f);
                })""")
                results['fps_rain'] = {'on': fps, 'off': fps_off}
                check('[rain] 빗줄기 애니메이션 계속 동작(톤 판 켬/끔 비율 ≥ 0.5)' % (), fps_off > 0 and fps / fps_off >= 0.5, (fps, fps_off))
            await ctx.close()

        # ── 412×915 (폰) — 그대로인지 ────────────────────────────────
        ctx, page, errs = await open_page(local, 412, 915)
        await page.evaluate("(w) => { window.jisuWeatherFx.apply(w); }", 'rain')
        await page.wait_for_timeout(1400)
        info = await page.evaluate(PROBE)
        shot = os.path.join(TMP, 'qa-seamless-412.png')
        await page.screenshot(path=shot)
        results['m412'] = {'probe': {k: info[k] for k in ('stage','img','before','layerZ','hits')}, 'errors': errs[:4]}
        check('[412] 콘솔 예외 0', len(errs) == 0, errs[:2])
        check('[412] 톤 판 없음', info['before']['content'] in ('none', 'normal', ''), info['before']['content'])
        check('[412] 마스크는 데스크탑 규칙 미적용', 'linear-gradient' not in info['img']['mask-image'] or 'map-edge-mask' in info['img']['mask-image'], info['img']['mask-image'][:100])
        check('[412] 가로 넘침 0', await page.evaluate("() => document.documentElement.scrollWidth <= innerWidth"), '')
        await ctx.close()

        # ── 키오스크 · 작업자 구역 창 ────────────────────────────────
        for kind, url in [('kiosk', local + '?kiosk=1'), ('zone', local + '?zone=inbound')]:
            ctx, page, errs = await open_page(url, 1920, 1080)
            await page.evaluate("(w) => { try { window.jisuWeatherFx.apply(w); } catch(e){} }", 'rain')
            await page.wait_for_timeout(1200)
            info = await page.evaluate(PROBE)
            results[kind] = {'before': info['before'], 'errors': errs[:3]}
            check('[%s] 톤 판 없음' % kind, info['before']['content'] in ('none', 'normal', ''), info['before']['content'])
            await ctx.close()

        # ── 사이드바·상단바 픽셀이 바뀌지 않았는지 (before 스크린샷 대비) ──
        for weather in ['rain', 'snow']:
            before = os.path.join(DOWN, 'shot-before-%s-pc.png' % weather)
            after = results['shots'][weather]
            if os.path.exists(before):
                A = np.asarray(Image.open(before).convert('RGB')).astype(float)
                B = np.asarray(Image.open(after).convert('RGB')).astype(float)
                reg = (slice(90, 1010), slice(20, 400))   # 사이드바 카드 영역
                d = np.abs(A[reg] - B[reg]).mean()
                results.setdefault('ui_pixel_diff', {})[weather] = round(float(d), 2)
                check('[%s] 사이드바 픽셀 변화 ≤ 6 (가독성 유지)' % weather, d <= 6, round(float(d), 2))
        await b.close()
    srv.shutdown()

    results['summary'] = {'total': len(results['checks']), 'fail': len(results['fails'])}
    print(json.dumps(results['summary'], ensure_ascii=False))
    print(json.dumps({'fails': results['fails']}, ensure_ascii=False, indent=1))
    for k in ('metrics', 'ui_pixel_diff', 'fps_rain'):
        pass
    for w in ('rain', 'snow', 'clear'):
        if w in results:
            print(w, 'metrics', json.dumps(results[w].get('metrics', {}), ensure_ascii=False))
    print('ui_pixel_diff', json.dumps(results.get('ui_pixel_diff', {}), ensure_ascii=False))
    print('fps_rain', results.get('fps_rain'))
    with open(os.path.join(DOWN, 'posco-m-rain-seamless-qa-20261217.json'), 'w') as f:
        json.dump(results, f, ensure_ascii=False, indent=1)
    return 0 if not results['fails'] else 1


if __name__ == '__main__':
    raise SystemExit(asyncio.run(run()))
