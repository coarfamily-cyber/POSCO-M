# -*- coding: utf-8 -*-
"""창고 배치도 — 지도 위 61칸 '파란선' 제거 검증 (2026-12-17)

수뽕 님 지시
  "[#50673] 파란선 없애"  (첨부 사진: `입구 정면(전체)` 창고 그림 위에 파란 격자선이 덮여 있던 화면)

확인하는 것
  · `입구 정면` 지도 위 61칸이 **완전히 투명** — 테두리(rgba 0)·바탕(none)·그림자(none)·상태 띠(::before display:none)
  · 그림이 그대로 보이는지 — 오버레이를 끈 '사진만' 화면과 픽셀 비교(412: 완전 일치, 1920: 칸번호·상태점만)
  · 투명 클릭 영역 61개 유지 — elementFromPoint 가 칸을 돌려주고, 클릭 시 골드 선택 + 편집 패널
  · PC hover 때만 은은한 골드
  · 정면 입면도(좌측 A열 24 · 중앙 B·C열 25 · 우측 D열 12)와 그 파란 기둥·주황 빔은 그대로
  · 콘솔·페이지 예외 0 · 가로 넘침 0

운영 Firebase·푸시·CDN 에 접속하지 않는다(모든 http(s) 요청 차단).

    LD_LIBRARY_PATH=/workspace/tmp/libs python3 work/whblueless_qa.py
"""
import asyncio, json, os
import numpy as np
from PIL import Image, ImageChops
from playwright.async_api import async_playwright

ROOT = '/workspace/repos/POSCO-M'
FILE = os.environ.get('WH_URL') or ('file://' + ROOT + '/JISU/warehouse-3d.html')
OUT = '/workspace/downloads'
TMP = '/workspace/tmp/whblueless'

RESULTS = []


def check(name, ok, detail=''):
    RESULTS.append((name, bool(ok), detail))
    print(('OK   ' if ok else 'FAIL ') + name + ((' — ' + str(detail)) if detail else ''))


async def block(route):
    # 라이브 확인 모드(WH_URL)일 때는 github.io 문서만 통과, 운영 Firebase·푸시·CDN 은 차단
    if route.request.url.startswith('https://coarfamily-cyber.github.io/'):
        await route.continue_()
    else:
        await route.abort()


MAP_STYLE_JS = """() => {
  const cells = [...document.querySelectorAll('#mapFrame .map-cell')];
  const bad = [];
  cells.forEach(c => {
    const cs = getComputedStyle(c);
    const be = getComputedStyle(c, '::before');
    const transparentBorder = cs.borderTopColor === 'rgba(0, 0, 0, 0)' && cs.borderLeftColor === 'rgba(0, 0, 0, 0)';
    const noBg = cs.backgroundImage === 'none' && (cs.backgroundColor === 'rgba(0, 0, 0, 0)' || cs.backgroundColor === 'transparent');
    const noShadow = cs.boxShadow === 'none';
    const noBar = be.display === 'none';
    if (!(transparentBorder && noBg && noShadow && noBar)) {
      bad.push({id: c.getAttribute('data-id'), border: cs.borderTopColor, bg: cs.backgroundImage,
                bgs: cs.backgroundColor, shadow: cs.boxShadow, bar: be.display});
    }
  });
  const first = cells[0];
  return {n: cells.length, bad: bad.slice(0, 5), badN: bad.length,
          borderTop: first ? getComputedStyle(first).borderTopWidth : null,
          radius: first ? getComputedStyle(first).borderRadius : null};
}"""

FRONT_JS = """() => {
  const cells = [...document.querySelectorAll('.fbBoard:not([hidden]) .f-cell')];
  const board = document.querySelector('.fbBoard:not([hidden])');
  const wrap = document.getElementById('frontWrap').getBoundingClientRect();
  const byZone = {}; let out = 0, vout = 0;
  cells.forEach(c => {
    const z = c.getAttribute('data-id')[0];
    byZone[z] = (byZone[z] || 0) + 1;
    const r = c.getBoundingClientRect();
    if (r.left < wrap.left - 1 || r.right > wrap.right + 1 || r.top < wrap.top - 1 || r.bottom > wrap.bottom + 1) out++;
    if (r.left < -1 || r.right > window.innerWidth + 1) vout++;
  });
  const c0 = cells[0];
  const cs = c0 ? getComputedStyle(c0) : null;
  const be = c0 ? getComputedStyle(c0, '::before') : null;
  return {n: cells.length, byZone, out, vout,
          border: cs ? cs.borderTopColor : null, bg: cs ? cs.backgroundImage.slice(0, 40) : null,
          barDisplay: be ? be.display : null,
          posts: board ? board.querySelectorAll('.fbPost').length : 0,
          beams: board ? board.querySelectorAll('.fbBeam').length : 0,
          docSW: document.documentElement.scrollWidth, vw: window.innerWidth};
}"""


def shot_diff(a, b):
    A = Image.open(a).convert('RGB')
    B = Image.open(b).convert('RGB')
    if A.size != B.size:
        return None
    d = np.asarray(ImageChops.difference(A, B)).astype(np.int16).max(axis=2)
    total = d.shape[0] * d.shape[1]
    changed = int((d > 8).sum())
    return {'px': total, 'changed': changed, 'ratio': round(changed / total, 6), 'maxDiff': int(d.max())}


async def main():
    os.makedirs(OUT, exist_ok=True)
    os.makedirs(TMP, exist_ok=True)
    async with async_playwright() as p:
        browser = await p.chromium.launch()
        for name, w, h in [('pc', 1920, 1080), ('m412', 412, 915)]:
            ctx = await browser.new_context(viewport={'width': w, 'height': h}, device_scale_factor=2)
            pg = await ctx.new_page()
            errs = []
            pg.on('console', lambda m: errs.append('console:%s:%s' % (m.type, m.text[:180])) if m.type == 'error' else None)
            pg.on('pageerror', lambda e: errs.append('pageerror:%s' % e))
            await pg.route('http://**', block)
            await pg.route('https://**', block)
            url = FILE + ('?t=20261217b' if FILE.startswith('http') else '')
            await pg.goto(url, wait_until='load')
            await pg.wait_for_timeout(700)

            st = await pg.evaluate(MAP_STYLE_JS)
            check('%s 지도 61칸' % name, st['n'] == 61, st['n'])
            check('%s 칸이 전부 투명(테두리·바탕·그림자·상태 띠 0)' % name,
                  st['badN'] == 0, st['bad'])
            await pg.locator('#mapFrame').screenshot(path='%s/after-%s.png' % (TMP, name))
            await pg.screenshot(path='%s/after-full-%s.png' % (TMP, name))

            # ── 그림만 남겨 픽셀 비교 ────────────────────────────────────
            await pg.add_style_tag(content='.mapZone{display:none !important;}')
            await pg.wait_for_timeout(200)
            await pg.locator('#mapFrame').screenshot(path='%s/bare-%s.png' % (TMP, name))
            diff = shot_diff('%s/after-%s.png' % (TMP, name), '%s/bare-%s.png' % (TMP, name))
            if name == 'm412':
                check('412 그림과 완전 일치 — 칸 오버레이가 픽셀 하나도 안 바꿈',
                      diff and diff['changed'] == 0, diff)
            else:
                # 1920 은 칸번호(.clabel)·상태 점만 남는다 → 전체의 0.4% 미만
                check('1920 그림 위에 남은 것은 칸번호·상태점뿐(0.4% 미만)',
                      diff and diff['ratio'] < 0.004, diff)
            await pg.evaluate("""() => { document.querySelectorAll('style').forEach(s => {
                if (s.textContent.indexOf('.mapZone{display:none !important;}') >= 0) s.remove(); }); }""")
            await pg.wait_for_timeout(200)

            # ── 투명 클릭 영역 유지 ─────────────────────────────────────
            hit = await pg.evaluate("""() => {
              const ids = ['A-1-3','C-3-2','B-2-1','D-6-1','A-8-1'];
              const out = [];
              ids.forEach(id => {
                const c = document.querySelector('#mapFrame .map-cell[data-id="' + id + '"]');
                const r = c.getBoundingClientRect();
                const el = document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2);
                out.push({id: id, w: Math.round(r.width), h: Math.round(r.height),
                          hit: el ? (el.getAttribute('data-id') || el.className) : null,
                          ok: !!(el && el.closest('.map-cell') === c)});
              });
              return out;
            }""")
            check('%s 칸 중심 클릭 대상 = 그 칸(투명 영역 유지)' % name,
                  all(x['ok'] for x in hit), hit)

            # ── hover (PC) ────────────────────────────────────────────
            if name == 'pc':
                await pg.hover('#mapFrame .map-cell[data-id="A-4-2"]')
                await pg.wait_for_timeout(250)
                hv = await pg.evaluate("""() => {
                  const c = document.querySelector('#mapFrame .map-cell[data-id="A-4-2"]');
                  const cs = getComputedStyle(c);
                  return {bg: cs.backgroundImage, border: cs.borderTopColor, shadow: cs.boxShadow};
                }""")
                check('PC hover — 은은한 골드 하이라이트',
                      'rgba(255, 236, 186' in hv['bg'].replace('linear-gradient(180deg, ', '') or '255, 236, 186' in hv['bg'],
                      hv)
                await pg.locator('#mapFrame').screenshot(path='%s/hover-pc.png' % TMP)
                await pg.mouse.move(5, 5)
                await pg.wait_for_timeout(200)

            # ── 칸 클릭 → 골드 선택 + 편집 패널 ──────────────────────────
            await pg.click('#mapFrame .map-cell[data-id="C-2-2"]')
            await pg.wait_for_timeout(350)
            sel = await pg.evaluate("""() => {
              const c = document.querySelector('#mapFrame .map-cell[data-id="C-2-2"]');
              const cs = getComputedStyle(c);
              return {sel: c.classList.contains('is-sel'),
                      border: cs.borderTopColor, shadow: cs.boxShadow,
                      panel: document.getElementById('editBody').hidden === false,
                      label: (document.getElementById('selLabel') || {}).textContent};
            }""")
            check('%s 칸 클릭 — 골드 선택 불빛' % name,
                  sel['sel'] and '246, 217, 138' in sel['shadow'], (sel['border'], sel['shadow'][:60]))
            check('%s 칸 클릭 — 편집 패널 열림(C-2-2)' % name,
                  sel['panel'] and sel['label'] == 'C-2-2', sel)
            await pg.locator('#mapFrame').screenshot(path='%s/sel-%s.png' % (TMP, name))

            # ── 정면 입면도 그대로 ──────────────────────────────────────
            for v, want in [('A', 24), ('BC', 25), ('D', 12)]:
                await pg.click('#viewTabs button[data-view="%s"]' % v)
                await pg.wait_for_timeout(400)
                f = await pg.evaluate(FRONT_JS)
                check('%s 정면 %s — 칸 %d개' % (name, v, want), f['n'] == want, f['n'])
                check('%s 정면 %s — 파란 기둥·주황 빔 유지' % (name, v),
                      f['posts'] >= 6 and f['beams'] >= 2, (f['posts'], f['beams']))
                check('%s 정면 %s — 칸 카드 테두리·바탕·상태 띠 유지(지도와 무관)' % (name, v),
                      f['border'].startswith('rgba(31, 31, 29') and f['bg'].startswith('linear-gradient')
                      and f['barDisplay'] != 'none', (f['border'], f['bg'], f['barDisplay']))
                check('%s 정면 %s — 잘린 칸 0·넘침 0' % (name, v),
                      f['out'] == 0 and f['vout'] == 0 and f['docSW'] <= f['vw'] + 1, f)
                await pg.screenshot(path='%s/front-%s-%s.png' % (TMP, name, v))

            await pg.click('#viewTabs button[data-view="all"]')
            await pg.wait_for_timeout(450)
            back = await pg.evaluate("""() => ({cells: document.querySelectorAll('#mapFrame .map-cell').length,
              map: document.getElementById('mapWrap').hidden === false})""")
            check('%s 입구 정면 복귀 — 61칸' % name, back['map'] and back['cells'] == 61, back)

            check('%s 콘솔·페이지 예외 0' % name, len(errs) == 0, errs[:3])
            await ctx.close()
        await browser.close()

    ok = sum(1 for _, o, _ in RESULTS if o)
    print('\n=== %d검사 / OK %d / FAIL %d ===' % (len(RESULTS), ok, len(RESULTS) - ok))
    with open('%s/posco-m-warehouse-blueless-qa-20261217.json' % OUT, 'w', encoding='utf-8') as fh:
        json.dump({'ok': ok, 'total': len(RESULTS),
                   'results': [{'n': n, 'ok': o, 'd': str(d)[:600]} for n, o, d in RESULTS]},
                  fh, ensure_ascii=False, indent=1)
    return 1 if ok != len(RESULTS) else 0


raise SystemExit(asyncio.run(main()))
