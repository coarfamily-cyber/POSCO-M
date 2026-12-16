# -*- coding: utf-8 -*-
"""창고 정면 일러스트 4장(A·B·C·D) — 격리 Chromium 검증 + 증적 캡처 (2026-12-17)

수뽕 님 지시 — 직접 보내주신 정면 일러스트 4장을 `좌측 A열`·`중앙 B·C열`·`우측 D열` 정면 뷰에 그대로
적용하고, 선반 기둥(파란 H빔)·주황 빔 좌표(픽셀 실측)에 투명 클릭 영역을 얹는다.

확인하는 것
  ① 그림 1장이 화면에 꽉 차게(5:3 비율 그대로 · 왜곡 0), A·D 는 한 장 / `중앙 B·C열` 은 B 위 · C 아래 두 장
  ② 투명 클릭 영역 A24 · B10 · C15 · D12 — 좌표가 실측 px 와 일치하고 칸끼리 겹치지 않으며 그림 밖으로 나가지 않음
  ③ 평상시 겹자선 없음(투명·테두리 0·::before 없음), 칸 번호는 작은 반투명 뱃지(.hf-num)
  ④ hover·선택 = 크림·골드(#C99A2E) 글로우
  ⑤ 기본 조각 이미지(wh-item-*)는 정면을 덮지 않고, 사용자가 등록한 사진(칸·품목명 기억)만 칸에 표시
     + 같은 이름 다른 칸 자동 적용 + 새로고침 유지
  ⑥ 각 칸 클릭 → 그 칸 편집 패널(A1~A24 · B1~B10 · C1~C15 · D1~D12)
  ⑦ 1920×1080 · 412×915 · 360×780 가로 넘침 0 · 콘솔·페이지 예외 0 · 키오스크 읽기 전용 · SAVE(운영 DB 쓰기) 0

운영 Firebase·푸시·CDN 에 접속하지 않는다(자기 문서·로컬 자산·라이브(github.io) 밖 http(s)는 차단).

  LD_LIBRARY_PATH=/workspace/tmp/libs python3 work/whfrontillust_qa.py [--live]
"""
import asyncio, json, os, re, sys
from PIL import Image
from playwright.async_api import async_playwright

ROOT = '/workspace/repos/POSCO-M'
LOCAL = 'file://' + ROOT + '/JISU/warehouse-3d.html'
LIVE = 'https://coarfamily-cyber.github.io/POSCO-M/JISU/warehouse-3d.html'
LIVE_MODE = '--live' in sys.argv
URL = LIVE if LIVE_MODE else LOCAL
OUT = '/workspace/downloads'
TMP = '/workspace/tmp/whfrontqa'
os.makedirs(OUT, exist_ok=True)
os.makedirs(TMP, exist_ok=True)

RESULT = []
GEO = {'A': ([170, 532, 709, 939.5, 1119, 1295, 1469, 1632, 1898.5], [352, 610, 795, 970]),
       'B': ([346.5, 571.5, 796.5, 1250, 1475, 1700], [395, 696, 1012]),
       'C': ([332.5, 562.25, 792, 1254.5, 1484.75, 1715], [388, 517, 725, 985]),
       'D': ([159, 496.5, 756.5, 1079, 1303, 1503.5, 1894.5], [455, 706, 1024])}
IW, IH = 1920, 1152


def check(name, ok, detail=''):
    RESULT.append({'name': name, 'ok': bool(ok), 'detail': str(detail)[:400]})
    print(('OK   ' if ok else 'FAIL ') + name + ((' — ' + str(detail)[:220]) if detail else ''))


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


CANVAS_JS = """() => {
  const board = [...document.querySelectorAll('.fbBoard')].find(b => !b.hidden);
  if (!board) return null;
  const out = {board: board.getAttribute('data-board'), canvases: []};
  board.querySelectorAll('.fbCanvas').forEach(c => {
    const r = c.getBoundingClientRect();
    const art = c.querySelector('.fbArt');
    const cells = [...c.querySelectorAll('.wh-front-hotspot')].map(h => {
      const hr = h.getBoundingClientRect();
      const cs = getComputedStyle(h);
      const num = h.querySelector('.hf-num');
      const ns = num ? getComputedStyle(num) : null;
      return {
        id: h.getAttribute('data-id'),
        left: h.style.left, top: h.style.top, width: h.style.width, height: h.style.height,
        box: [Math.round(hr.left - r.left), Math.round(hr.top - r.top), Math.round(hr.right - r.left), Math.round(hr.bottom - r.top)],
        bg: cs.backgroundColor, border: cs.borderTopWidth + ' ' + cs.borderTopStyle,
        photo: (() => { const im = h.querySelector('.hf-photo'); return im && !im.hidden ? im.getAttribute('src').slice(0, 22) : null; })(),
        num: num ? num.textContent : null, numSize: ns ? ns.fontSize : null, numOpacity: ns ? ns.opacity : null,
        kind: h.getAttribute('data-img')
      };
    });
    out.canvases.push({zone: c.getAttribute('data-zone'),
                       w: Math.round(r.width), h: Math.round(r.height), top: Math.round(r.top),
                       ratio: +(r.width / r.height).toFixed(4),
                       art: art ? {nat: art.naturalWidth + 'x' + art.naturalHeight, fit: getComputedStyle(art).objectFit} : null,
                       cells});
  });
  return out;
}"""


async def main():
    photo = os.path.join(TMP, 'test-item.png')
    make_test_photo(photo)
    errors = []

    async with async_playwright() as p:
        browser = await p.chromium.launch(args=['--no-sandbox'])

        # ══ 1920×1080 ══════════════════════════════════════════════════════
        ctx = await browser.new_context(viewport={'width': 1920, 'height': 1080}, device_scale_factor=1)
        pg = await ctx.new_page()
        pg.on('console', lambda m: m.type == 'error' and errors.append('console: ' + m.text))
        pg.on('pageerror', lambda e: errors.append('pageerror: ' + str(e)))
        await pg.route(re.compile(r'^https?://'), block)
        await pg.goto(URL, wait_until='load')
        await pg.wait_for_selector('#frontBoard .fbBoard', state='attached')
        await pg.wait_for_timeout(600)

        check('01 시작은 입구 정면(전체) — 61칸 지도 그대로',
              await pg.evaluate("() => ({v: document.querySelector('#stage').getAttribute('data-view'), "
                                "cells: document.querySelectorAll('#mapFrame .map-cell').length})") == {'v': 'all', 'cells': 61},
              await pg.evaluate("() => document.querySelector('#stage').getAttribute('data-view')"))
        # 지도 칸은 계속 투명(파란선 0)
        mcell = await pg.evaluate("""() => { const c = document.querySelector('#mapFrame .map-cell');
            const s = getComputedStyle(c); return {bg: s.backgroundColor, bi: s.backgroundImage, bd: s.borderTopColor, bs: s.boxShadow,
            before: getComputedStyle(c, '::before').display}; }""")
        check('02 지도 61칸은 그대로 투명(파란선 0)',
              mcell['bg'] in ('rgba(0, 0, 0, 0)', 'transparent') and mcell['bi'] == 'none'
              and mcell['bs'] == 'none' and mcell['before'] == 'none', mcell)

        # ── ②③④ 정면 3판 ─────────────────────────────────────────────
        expect_n = {'A': 24, 'BC': 25, 'D': 12}
        for view, need in expect_n.items():
            await pg.evaluate("(v) => window.__wh3d.view(v)", view)
            await pg.wait_for_timeout(420)
            data = await pg.evaluate(CANVAS_JS)
            cells = [c for cv in data['canvases'] for c in cv['cells']]
            check('03-%s 판의 칸 수 %d' % (view, need), len(cells) == need, len(cells))
            bad_ratio = [cv['zone'] for cv in data['canvases'] if abs(cv['ratio'] - IW / IH) > 0.01]
            check('04-%s 그림 비율 왜곡 0 (5:3)' % view, not bad_ratio,
                  [(cv['zone'], cv['ratio']) for cv in data['canvases']])
            bad_art = [cv['art'] for cv in data['canvases'] if not cv['art'] or cv['art']['nat'] != '1600x960'
                       or cv['art']['fit'] != 'cover']
            check('05-%s 일러스트가 실제로 로드(1600×960 · cover)' % view, not bad_art, bad_art)
            # 칸이 그림 밖으로 나가지 않고, 칸끼리 겹치지 않는다
            for cv in data['canvases']:
                zone = cv['zone']
                xs, ys = GEO[zone]
                bays, levels = len(xs) - 1, len(ys) - 1
                out = [c['id'] for c in cv['cells']
                       if c['box'][0] < -1 or c['box'][1] < -1 or c['box'][2] > cv['w'] + 1 or c['box'][3] > cv['h'] + 1]
                check('06-%s 칸 %d개가 그림 안에 있음' % (zone, bays * levels), not out, out[:4])
                # 칸 좌표 = 실측 px 비율
                mism = []
                for c in cv['cells']:
                    b, lv = (int(x) for x in c['id'].split('-')[1:])
                    row = levels - lv           # 맨 위 = 0
                    want = (xs[b - 1] / IW * 100, ys[row] / IH * 100,
                            (xs[b] - xs[b - 1]) / IW * 100, (ys[row + 1] - ys[row]) / IH * 100)
                    got = tuple(float(v.rstrip('%')) for v in (c['left'], c['top'], c['width'], c['height']))
                    if any(abs(a - g) > 0.01 for a, g in zip(want, got)):
                        mism.append((c['id'], want, got))
                check('07-%s 칸 좌표가 실측 px 비율과 일치' % zone, not mism, mism[:2])
                # 겹침 0 (같은 줄 이웃 칸 사이)
                overl = []
                byrow = {}
                for c in cv['cells']:
                    byrow.setdefault(c['box'][1], []).append(c)
                for row in byrow.values():
                    row.sort(key=lambda c: c['box'][0])
                    for a, b2 in zip(row, row[1:]):
                        if a['box'][2] > b2['box'][0] + 1:
                            overl.append((a['id'], b2['id']))
                check('08-%s 칸 겹침 0' % zone, not overl, overl[:3])
                # 투명 클릭 영역 — 바탕·테두리 없음
                badbg = [c['id'] for c in cv['cells']
                         if c['bg'] not in ('rgba(0, 0, 0, 0)', 'transparent') or not c['border'].startswith('0px')]
                check('09-%s 평상시 겹자선·바탕 없음(투명)' % zone, not badbg, badbg[:4])
                # 칸 번호 = 작은 반투명 뱃지
                badnum = [(c['id'], c['numSize'], c['numOpacity']) for c in cv['cells']
                          if not c['num'] or float(c['numOpacity']) > 0.85 or float(c['numSize'].replace('px', '')) > 14]
                check('10-%s 칸 번호는 작고 은은한 뱃지(%s)' % (zone, cv['cells'][0]['num']), not badnum, badnum[:3])

        # ── ④ hover·선택 골드 글로우 ──────────────────────────────────
        await pg.evaluate("() => window.__wh3d.view('A')")
        await pg.wait_for_timeout(300)
        first = await pg.query_selector('.fbBoard[data-board="A"] .wh-front-hotspot[data-id="A-2-2"]')
        await first.hover()
        await pg.wait_for_timeout(220)
        hover_sh = await pg.evaluate("""() => getComputedStyle(document.querySelector('.wh-front-hotspot[data-id="A-2-2"]'), '::after').boxShadow""")
        check('11 hover = 크림·골드(#C99A2E) 테두리 글로우', '201, 154, 46' in hover_sh, hover_sh[:120])
        await pg.click('.fbBoard[data-board="A"] .wh-front-hotspot[data-id="A-2-2"]')
        await pg.wait_for_timeout(260)
        sel = await pg.evaluate("""() => { const h = document.querySelector('.wh-front-hotspot[data-id="A-2-2"]');
            return {cls: h.classList.contains('is-sel'), sh: getComputedStyle(h, '::after').boxShadow,
                    anim: getComputedStyle(h, '::after').animationName,
                    lab: document.getElementById('selLabel').textContent}; }""")
        # 애니메이션(hfGlow)이 도는 중이라 계산값은 보간된 골드 — 클래스·애니메이션·inset 링으로 확인
        check('12 선택 = 골드 링 + 반짝임 · 편집 패널 A22',
              sel['cls'] and sel['anim'] == 'hfGlow' and 'inset' in sel['sh'] and sel['lab'] == 'A-2-2', sel)

        # ── ⑥ 61칸 전부 클릭 → 그 칸 편집 패널 ────────────────────────
        bad_click = []
        seen = 0
        for view in ('A', 'BC', 'D'):
            await pg.evaluate("(v) => window.__wh3d.view(v)", view)
            await pg.wait_for_timeout(260)
            board = await pg.evaluate("() => [...document.querySelectorAll('.fbBoard')].find(b => !b.hidden).getAttribute('data-board')")
            ids = await pg.evaluate("""(b) => [...document.querySelectorAll('.fbBoard[data-board="' + b + '"] .wh-front-hotspot')].map(h => h.getAttribute('data-id'))""", board)
            for cid in ids:
                await pg.evaluate("""(sel) => { const h = document.querySelector(sel); h.click(); }""",
                                  '.fbBoard[data-board="%s"] .wh-front-hotspot[data-id="%s"]' % (board, cid))
                await pg.wait_for_timeout(18)
                got = await pg.evaluate("() => ({sel: window.__wh3d.state.selected, lab: document.getElementById('selLabel').textContent, "
                                        "hidden: document.getElementById('editBody').hidden})")
                seen += 1
                if got['sel'] != cid or got['lab'] != cid or got['hidden']:
                    bad_click.append((cid, got))
        check('13 61칸 클릭 → 그 칸 편집 패널(%d칸 확인)' % seen, not bad_click and seen == 61, bad_click[:3])

        # ── ⑤ 사용자 사진만 칸을 덮는다 ────────────────────────────────
        await pg.evaluate("() => window.__wh3d.view('A')")
        await pg.wait_for_timeout(280)
        default_overlay = await pg.evaluate("""() => [...document.querySelectorAll('.fbBoard[data-board="A"] .wh-front-hotspot')]
            .filter(h => { const im = h.querySelector('.hf-photo'); return im && !im.hidden; }).length""")
        check('14 기본 품목 24칸에는 조각 이미지를 덮지 않음(그림 그대로)', default_overlay == 0, default_overlay)
        # 새 이름 → 📷 (hover·선택 시에만 보임)
        await pg.click('.fbBoard[data-board="A"] .wh-front-hotspot[data-id="A-1-1"]')
        await pg.wait_for_timeout(120)
        await pg.fill('#fItem', '테스트 특수 코일')
        await pg.wait_for_timeout(260)
        miss = await pg.evaluate("""() => { const h = document.querySelector('.wh-front-hotspot[data-id="A-1-1"]');
            const s = h.querySelector('.hf-shot');
            return {kind: window.__wh3d.imgKind('A-1-1'), hidden: s.hidden, disp: getComputedStyle(s).display,
                    note: (document.getElementById('itemPhotoNote') || {}).textContent || ''}; }""")
        check('15 새 품목 → hover·선택 시 📷 사진 등록 배지', miss['kind'] == 'miss' and not miss['hidden']
              and miss['disp'] != 'none' and '📷' in miss['note'], miss)
        await pg.set_input_files('#fileShot', photo)
        await pg.wait_for_timeout(1300)
        up = await pg.evaluate("""() => { const h = document.querySelector('.wh-front-hotspot[data-id="A-1-1"]');
            const im = h.querySelector('.hf-photo'); const r = h.getBoundingClientRect(); const ir = im.getBoundingClientRect();
            return {kind: window.__wh3d.imgKind('A-1-1'), hidden: im.hidden, nat: im.naturalWidth,
                    fill: Math.abs(ir.width - r.width) <= 2 && Math.abs(ir.height - r.height) <= 2,
                    keys: Object.keys(window.__wh3d.itemPhotos())}; }""")
        check('16 사진 등록 → 그 칸만 사진으로 덮고 품목명 기억', up['kind'] == 'bay' and not up['hidden']
              and up['nat'] > 1 and up['fill'] and '테스트 특수 코일' in up['keys'], up)
        # 같은 이름 다른 칸 → 자동
        await pg.click('.fbBoard[data-board="A"] .wh-front-hotspot[data-id="A-5-2"]')
        await pg.wait_for_timeout(120)
        await pg.fill('#fItem', '테스트 특수 코일')
        await pg.wait_for_timeout(280)
        auto = await pg.evaluate("""() => { const h = document.querySelector('.wh-front-hotspot[data-id="A-5-2"]');
            const im = h.querySelector('.hf-photo');
            return {kind: window.__wh3d.imgKind('A-5-2'), hidden: im.hidden, nat: im.naturalWidth,
                    same: im.getAttribute('src') === window.__wh3d.itemPhotos()['테스트 특수 코일'],
                    shot: getComputedStyle(h.querySelector('.hf-shot')).display}; }""")
        check('17 같은 이름 다른 칸에 업로드 없이 자동 표시', auto['kind'] == 'item' and not auto['hidden']
              and auto['nat'] > 1 and auto['same'], auto)
        await pg.screenshot(path=os.path.join(TMP, 'A_after_upload.png'))
        # 지도·목록에서도 사진 아이콘 반영
        await pg.wait_for_timeout(800)
        await pg.reload()
        await pg.wait_for_selector('#frontBoard .fbBoard', state='attached')
        await pg.evaluate("() => window.__wh3d.view('A')")
        await pg.wait_for_timeout(420)
        after = await pg.evaluate("""() => ({kind: window.__wh3d.imgKind('A-5-2'),
            shown: (() => { const im = document.querySelector('.wh-front-hotspot[data-id="A-5-2"] .hf-photo'); return im && !im.hidden; })(),
            keys: Object.keys(window.__wh3d.itemPhotos())})""")
        check('18 새로고침 후에도 기억 유지', after['kind'] == 'item' and after['shown']
              and '테스트 특수 코일' in after['keys'], after)

        # ── 칸번호 표시 끄기 · 빈칸 흐리게 ────────────────────────────
        await pg.click('#tabs button[data-tab="tools"]')
        await pg.wait_for_timeout(120)
        await pg.click('#swLabels')
        await pg.wait_for_timeout(140)
        hide = await pg.evaluate("() => getComputedStyle(document.querySelector('.wh-front-hotspot .hf-num')).display")
        await pg.click('#swLabels')
        await pg.wait_for_timeout(120)
        show = await pg.evaluate("() => getComputedStyle(document.querySelector('.wh-front-hotspot .hf-num')).display")
        check('19 도구 › 칸번호 표시 끄기/켜기', hide == 'none' and show != 'none', (hide, show))

        # ── 검색 하이라이트 — 목록 검색어에 걸린 칸이 골드로 ────────
        await pg.click('#tabs button[data-tab="list"]')
        await pg.wait_for_timeout(140)
        await pg.fill('#search', '톤백')
        await pg.wait_for_timeout(280)
        fnd = await pg.evaluate("""() => { const hs = [...document.querySelectorAll('.fbBoard[data-board="A"] .wh-front-hotspot.is-find')];
            return {n: hs.length, ids: hs.slice(0, 3).map(h => h.getAttribute('data-id')),
                    sh: hs.length ? getComputedStyle(hs[0], '::after').boxShadow : ''}; }""")
        check('19b 검색 하이라이트 — 걸린 칸에 골드 링', fnd['n'] > 0 and '201, 154, 46' in fnd['sh'], fnd)
        await pg.fill('#search', '')
        await pg.wait_for_timeout(220)
        cleared = await pg.evaluate("() => document.querySelectorAll('.wh-front-hotspot.is-find').length")
        check('19c 검색을 지우면 하이라이트도 사라짐', cleared == 0, cleared)
        await pg.click('#tabs button[data-tab="edit"]')
        await pg.wait_for_timeout(120)

        check('20 PC 가로 넘침 0',
              await pg.evaluate("() => document.documentElement.scrollWidth <= window.innerWidth + 1"),
              await pg.evaluate("() => document.documentElement.scrollWidth + '/' + window.innerWidth"))
        await ctx.close()

        # ── 증적: PC (시험이 남긴 사진·품목이 없는 새 화면) ────────────
        sctx = await browser.new_context(viewport={'width': 1920, 'height': 1080}, device_scale_factor=1)
        sp = await sctx.new_page()
        sp.on('pageerror', lambda e: errors.append('shot-pageerror: ' + str(e)))
        await sp.route(re.compile(r'^https?://'), block)
        await sp.goto(URL, wait_until='load')
        await sp.wait_for_selector('#frontBoard .fbBoard', state='attached')
        await sp.wait_for_timeout(500)
        left = await sp.evaluate("() => [...document.querySelectorAll('.wh-front-hotspot .hf-photo')].filter(i => !i.hidden).length")
        check('20b 증적 화면은 시험 사진이 남지 않은 기본 상태', left == 0, left)
        await sp.evaluate("() => window.__wh3d.view('A')")
        await sp.wait_for_timeout(420)
        await sp.screenshot(path=os.path.join(OUT, 'posco-m-warehouse-frontA-illust-pc-20261217.png'))
        await sp.evaluate("() => window.__wh3d.view('BC')")
        await sp.wait_for_timeout(420)
        await sp.screenshot(path=os.path.join(OUT, 'posco-m-warehouse-frontBC-illust-pc-20261217.png'))
        await sp.evaluate("() => window.__wh3d.view('D')")
        await sp.wait_for_timeout(420)
        await sp.screenshot(path=os.path.join(OUT, 'posco-m-warehouse-frontD-illust-pc-20261217.png'))
        # 선택 골드 글로우 증적(같은 기본 화면에서 A-2-2 만 고른 상태)
        await sp.evaluate("() => window.__wh3d.view('A')")
        await sp.wait_for_timeout(320)
        await sp.click('.fbBoard[data-board="A"] .wh-front-hotspot[data-id="A-2-2"]')
        await sp.wait_for_timeout(450)
        await sp.screenshot(path=os.path.join(OUT, 'posco-m-warehouse-frontA-illust-selected-pc-20261217.png'))
        await sctx.close()

        # ══ 모바일 412×915 · 360×780 ═══════════════════════════════════
        for (vw, vh, tag) in ((412, 915, '412'), (360, 780, '360')):
            mctx = await browser.new_context(viewport={'width': vw, 'height': vh}, device_scale_factor=2,
                                             is_mobile=True, has_touch=True)
            mp = await mctx.new_page()
            mp.on('console', lambda m: m.type == 'error' and errors.append('%s-console: ' % tag + m.text))
            mp.on('pageerror', lambda e: errors.append('%s-pageerror: ' % tag + str(e)))
            await mp.route(re.compile(r'^https?://'), block)
            await mp.goto(URL, wait_until='load')
            await mp.wait_for_selector('#frontBoard .fbBoard', state='attached')
            await mp.wait_for_timeout(500)
            for view, need in (('A', 24), ('BC', 25), ('D', 12)):
                await mp.evaluate("(v) => window.__wh3d.view(v)", view)
                await mp.wait_for_timeout(420)
                d = await mp.evaluate(CANVAS_JS)
                cells = [c for cv in d['canvases'] for c in cv['cells']]
                ov = await mp.evaluate("() => document.documentElement.scrollWidth - window.innerWidth")
                check('21-%s-%s 칸 %d · 그림 폭 = 화면(가로 넘침 %d)' % (tag, view, need, ov),
                      len(cells) == need and ov == 0
                      and all(abs(cv['w'] - vw) <= 1 for cv in d['canvases']), [cv['w'] for cv in d['canvases']])
                if view == 'BC':
                    order = [cv['zone'] for cv in d['canvases']]
                    ys = [cv['top'] for cv in d['canvases']]
                    check('22-%s 중앙 B·C — B 위 · C 아래 두 장' % tag, order == ['B', 'C'] and ys[0] < ys[1], (order, ys))
                    gap = ys[1] - (ys[0] + d['canvases'][0]['h'])
                    check('22b-%s 두 그림 사이 간격이 자연스럽다(0~20px)' % tag, 0 <= gap <= 20, gap)
                bad = [c['id'] for cv in d['canvases'] for c in cv['cells']
                       if c['box'][2] > cv['w'] + 1 or c['box'][0] < -1]
                check('23-%s-%s 칸이 화면 밖으로 나가지 않음' % (tag, view), not bad, bad[:3])
                if tag == '412' and view == 'A':
                    await mp.screenshot(path=os.path.join(OUT, 'posco-m-warehouse-frontA-illust-412-20261217.png'))
                if tag == '412' and view == 'BC':
                    await mp.screenshot(path=os.path.join(OUT, 'posco-m-warehouse-frontBC-illust-412-20261217.png'))
            # 폰에서도 칸이 눌린다(터치)
            await mp.evaluate("() => window.__wh3d.view('A')")
            await mp.wait_for_timeout(300)
            await mp.tap('.fbBoard[data-board="A"] .wh-front-hotspot[data-id="A-3-1"]')
            await mp.wait_for_timeout(220)
            got = await mp.evaluate("() => ({sel: window.__wh3d.state.selected, lab: document.getElementById('selLabel').textContent})")
            check('24-%s 터치로 칸 선택 → 편집 패널' % tag, got['sel'] == 'A-3-1' and got['lab'] == 'A-3-1', got)
            await mctx.close()

        # ══ 키오스크(?kiosk=1) 읽기 전용 ═══════════════════════════════
        kctx = await browser.new_context(viewport={'width': 1920, 'height': 1080})
        kp = await kctx.new_page()
        kp.on('pageerror', lambda e: errors.append('kiosk-pageerror: ' + str(e)))
        await kp.route(re.compile(r'^https?://'), block)
        await kp.goto(URL + '?kiosk=1', wait_until='load')
        await kp.wait_for_timeout(500)
        await kp.evaluate("() => window.__wh3d.view('A')")
        await kp.wait_for_timeout(320)
        await kp.click('.fbBoard[data-board="A"] .wh-front-hotspot[data-id="A-1-2"]')
        await kp.wait_for_timeout(200)
        kiosk = await kp.evaluate("""() => ({ro: window.__wh3d.readonly(), sel: window.__wh3d.state.selected,
            disabled: document.getElementById('fItem').disabled, shotDisabled: document.getElementById('btnShot').disabled})""")
        check('25 키오스크 — 칸 선택은 되고 편집·사진은 잠김',
              kiosk['ro'] and kiosk['sel'] == 'A-1-2' and kiosk['disabled'] and kiosk['shotDisabled'], kiosk)
        await kctx.close()

        # ══ 부모 INIT(동기화) — itemPhotos 적용 · SAVE 0 ═══════════════
        harness = os.path.join(TMP, 'embed.html')
        tiny = ('data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR4'
                'nGP4z8DwHwAFAAH/q842iQAAAABJRU5ErkJggg==')
        with open(harness, 'w', encoding='utf-8') as f:
            f.write("""<!doctype html><meta charset="utf-8"><body style="margin:0">
<iframe id="fr" src="%s" style="width:1600px;height:900px;border:0"></iframe>
<script>
window.SAVES = 0;
function sendInit() {
  document.getElementById('fr').contentWindow.postMessage({type: 'JISU_WAREHOUSE_3D_INIT', db: true, rev: 3,
    data: JSON.stringify({version: 3, seededRev: 4, savedAt: Date.now(),
      itemPhotos: {'임베디드 코일': %s},
      bays: [{id: 'A-1-1', item: '임베디드 코일', shape: 'coil', qty: 9, unit: 'ROLL', status: 'normal', color: '#e6d878', memo: '', photos: []}]})},
    '*');
}
window.addEventListener('message', function (e) {
  if (e.data && e.data.type === 'JISU_WAREHOUSE_3D_READY') { sendInit(); }
  if (e.data && e.data.type === 'JISU_WAREHOUSE_3D_SAVE') { window.SAVES++; }
});
setTimeout(sendInit, 300); setTimeout(sendInit, 900);
</script></body>""" % (URL, json.dumps(tiny)))
        ectx = await browser.new_context(viewport={'width': 1700, 'height': 950})
        ep = await ectx.new_page()
        ep.on('pageerror', lambda e: errors.append('embed-pageerror: ' + str(e)))
        await ep.route(re.compile(r'^https?://'), block)
        await ep.goto('file://' + harness, wait_until='load')
        await ep.wait_for_timeout(1300)
        fr = ep.frames[1]
        emb = await fr.evaluate("""() => ({kind: window.__wh3d.imgKind('A-1-1'),
            shown: (() => { const im = document.querySelector('.wh-front-hotspot[data-id="A-1-1"] .hf-photo'); return im && !im.hidden; })(),
            db: window.__wh3d.dbLinked(), embedded: document.body.classList.contains('is-embedded')})""")
        saves = await ep.evaluate("() => window.SAVES")
        check('26 부모 INIT 의 품목 사진이 정면 칸에 표시', emb['kind'] == 'item' and emb['shown'] and emb['db'], emb)
        check('27 동기화 화면에서 SAVE(운영 DB 쓰기) 0', saves == 0, saves)
        await ectx.close()

        await browser.close()

    check('28 콘솔·페이지 예외 0', not errors, errors[:4])

    with open(os.path.join(OUT, 'posco-m-warehouse-frontillust-qa-20261217.json'), 'w', encoding='utf-8') as f:
        json.dump({'url': URL, 'live': LIVE_MODE, 'results': RESULT}, f, ensure_ascii=False, indent=1)
    bad = [r for r in RESULT if not r['ok']]
    print('\n검사 %d · FAIL %d' % (len(RESULT), len(bad)))
    for r in bad:
        print('  FAIL', r['name'], r['detail'])
    return len(bad)


if __name__ == '__main__':
    raise SystemExit(1 if asyncio.run(main()) else 0)
