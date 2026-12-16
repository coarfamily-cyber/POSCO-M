# -*- coding: utf-8 -*-
"""라이브 화면에 실제로 뜨는 '사진을 불러오지 못했습니다' 안내를 캡처한다(검증용, 가짜 notify 스텁 없음).

실행: LD_LIBRARY_PATH=/workspace/tmp/libs python3 work/photo_notice_shot.py
"""
import asyncio
import os
import re

from playwright.async_api import async_playwright

URL = 'https://coarfamily-cyber.github.io/POSCO-M/JISU/'
OUT = '/workspace/downloads'


async def main():
    async with async_playwright() as p:
        browser = await p.chromium.launch()
        ctx = await browser.new_context(viewport={'width': 1920, 'height': 1080},
                                        timezone_id='Asia/Seoul')
        page = await ctx.new_page()

        async def route_https(route):
            if 'coarfamily-cyber.github.io' in route.request.url:
                await route.continue_()
            else:
                await route.abort()

        await page.route('http://**', lambda r: asyncio.ensure_future(r.abort()))
        await page.route('https://**', route_https)
        await page.goto(URL, wait_until='load', timeout=60000)
        await page.wait_for_timeout(1500)

        # 앱 설치 배너(z-index 2147483400)가 바닥 가운데를 덮고 있으면 닫는다 — 안내 확인용
        closed = await page.evaluate("""() => {
          let n = 0;
          const c = document.getElementById('jisuPwaClose');
          if (c) { c.click(); n++; }
          // 로그인 게이트 레이어(#jgGate)는 전체 화면 덮개라, 로그인 뒤 대시보드 상태를 흉내 내어 치운다(검증용)
          const g = document.getElementById('jgGate');
          if (g) { g.style.display = 'none'; n++; }
          return n;
        }""")
        await page.wait_for_timeout(300)
        print('설치 배너/게이트 레이어 치움:', closed)

        # 실제 첨부 경로: 읽을 수 없는 파일을 넣어 실패를 만든다(운영 DB·푸시와 무관)
        await page.evaluate("""async () => {
          const inp = document.getElementById('cmdImgInput');
          const dt = new DataTransfer();
          dt.items.add(new File([new Uint8Array([1,2,3])], 'broken.txt', { type: 'text/plain' }));
          inp.files = dt.files;
          inp.dispatchEvent(new Event('change', { bubbles: true }));
          await new Promise(r => setTimeout(r, 500));
        }""")
        await page.wait_for_timeout(300)
        toast = await page.evaluate("""() => {
          const el = document.querySelector('.jisu-dl-toast');
          if (!el) return null;
          const cs = getComputedStyle(el);
          const r = el.getBoundingClientRect();
          const top = document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2);
          return { text: el.textContent.trim(), position: cs.position, bottom: cs.bottom, z: cs.zIndex,
                   onTop: !!top && (top === el || el.contains(top)),
                   topTag: top ? (top.id || top.className || top.tagName) : null,
                   rect: { x: Math.round(r.x), y: Math.round(r.y), w: Math.round(r.width), h: Math.round(r.height) } };
        }""")
        print('안내 표시:', toast)
        path = os.path.join(OUT, 'posco-m-bugfix2-notice-20261216.png')
        await page.screenshot(path=path)
        if toast:
            r = toast['rect']
            await page.screenshot(path=os.path.join(OUT, 'posco-m-bugfix2-notice-crop-20261216.png'),
                                  clip={'x': max(0, r['x'] - 40), 'y': max(0, r['y'] - 30),
                                        'width': r['w'] + 80, 'height': r['h'] + 60})
        print('saved', path)
        await browser.close()
        return 0 if toast else 1


raise SystemExit(asyncio.run(main()))
