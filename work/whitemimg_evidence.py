# -*- coding: utf-8 -*-
"""품목별 이미지 기억·표시 — 핵심 시나리오 증적 캡처(라이브).

① A-1-1 품목명을 새 이름으로 → 칸 가운데 `📷 사진 등록`
② 사진 등록 → 칸이 사진으로 채워지고 품목명으로 기억
③ A-2-1 품목명을 같은 이름으로 → 업로드 없이 같은 사진

  LD_LIBRARY_PATH=/workspace/tmp/libs python3 work/whitemimg_evidence.py [--local]
"""
import asyncio, os, re, sys
from PIL import Image
from playwright.async_api import async_playwright

ROOT = '/workspace/repos/POSCO-M'
URL = ('file://' + ROOT + '/JISU/warehouse-3d.html') if '--local' in sys.argv \
    else 'https://coarfamily-cyber.github.io/POSCO-M/JISU/warehouse-3d.html'
OUT = '/workspace/downloads'
TMP = '/workspace/tmp/whitemqa'


def make_test_photo(path):
    im = Image.new('RGB', (320, 400), (24, 120, 96))
    px = im.load()
    for y in range(400):
        for x in range(320):
            if ((x // 40) + (y // 40)) % 2 == 0:
                px[x, y] = (240, 150, 40)
    im.save(path)


async def block(route):
    u = route.request.url
    if u.startswith(('file://', 'https://coarfamily-cyber.github.io/')):
        await route.continue_()
    else:
        await route.abort()


async def main():
    os.makedirs(TMP, exist_ok=True)
    photo = os.path.join(TMP, 'ev-photo.png')
    make_test_photo(photo)
    async with async_playwright() as p:
        b = await p.chromium.launch()
        ctx = await b.new_context(viewport={'width': 1920, 'height': 1080})
        pg = await ctx.new_page()
        await pg.route(re.compile(r'^https?://'), block)
        await pg.goto(URL, wait_until='load')
        await pg.wait_for_timeout(700)
        await pg.evaluate("() => window.__wh3d.view('A')")
        await pg.wait_for_timeout(450)

        board = pg.locator('.fbBoard[data-board="A"]')

        # ① 새 품목 이름
        await pg.click('.fbBoard[data-board="A"] .f-cell[data-id="A-1-1"]')
        await pg.fill('#fItem', '테스트 특수 코일')
        await pg.wait_for_timeout(350)
        await pg.screenshot(path=OUT + '/posco-m-warehouse-item-miss-pc-20261217.png')
        await board.screenshot(path=OUT + '/posco-m-warehouse-item-miss-board-pc-20261217.png')

        # ② 사진 등록(품목명으로 기억)
        await pg.set_input_files('#fileShot', photo)
        await pg.wait_for_timeout(1500)
        await pg.screenshot(path=OUT + '/posco-m-warehouse-item-remembered-pc-20261217.png')

        # ③ 같은 이름 다른 칸 → 자동 적용
        await pg.click('.fbBoard[data-board="A"] .f-cell[data-id="A-2-1"]')
        await pg.fill('#fItem', '테스트 특수 코일')
        await pg.wait_for_timeout(400)
        await pg.screenshot(path=OUT + '/posco-m-warehouse-item-autoapply-pc-20261217.png')
        st = await pg.evaluate("""() => ({
          a11: window.__wh3d.imgKind('A-1-1'), a21: window.__wh3d.imgKind('A-2-1'),
          same: window.__wh3d.imgOf('A-1-1') === window.__wh3d.imgOf('A-2-1'),
          keys: Object.keys(window.__wh3d.itemPhotos())})""")
        print(st)
        await b.close()

asyncio.run(main())
