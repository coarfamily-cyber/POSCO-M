# -*- coding: utf-8 -*-
"""창고 배치도 — 구역 정면 입면도(A · B·C · D) 격리 Chromium 검증 (2026-12-16 밤)

수뽕 님 지시
  "각각 버튼누르면 a 누르면 화면에 a 면만 정면에서 보이게 b·c, d 모두 마찬가지 화면 정면으로 보이게"

확인하는 것
  · `입구 정면(전체)` — 지도 그림 + 61칸 원근 오버레이가 그대로 (16:9, 칸 61 · 라벨 61)
  · `좌측 A열` 24칸 · `중앙 B·C열` 25칸(C 15 + B 10) · `우측 D열` 12칸이 **직사각형 정면**으로
    · 화면 밖으로 잘린 칸 0 · 가로 넘침 0 · 칸이 보드 밖으로 나간 칸 0
    · 위 줄이 가장 높은 층(3층→1층), 왼쪽부터 1베이
  · 칸 클릭 → 골드 불빛 선택 + 오른쪽 편집 패널, 수량 수정이 칸에 바로 반영
  · 사진을 붙이면 칸에 썸네일이 뜨고, `?kiosk=1` 은 읽기 전용 그대로
  · 대시보드 모달(iframe) 안에서도 정면 입면도가 뜨고 콘솔 예외 0
  · 창고는 실내 — 비·눈·날씨 연출 0

운영 Firebase·푸시·CDN 에 접속하지 않는다(모든 http(s) 요청 차단).

    LD_LIBRARY_PATH=/workspace/tmp/libs python3 work/whfront_qa.py
"""
import asyncio, json, os, sys
from playwright.async_api import async_playwright

ROOT = '/workspace/repos/POSCO-M'
FILE = 'file://' + ROOT + '/JISU/warehouse-3d.html'
IDX = 'file://' + ROOT + '/JISU/index.html'
OUT = '/workspace/downloads'
TMP = '/workspace/tmp/whfront'

RESULTS = []


def check(name, ok, detail=''):
    RESULTS.append((name, bool(ok), detail))
    print(('OK   ' if ok else 'FAIL ') + name + ((' — ' + str(detail)) if detail else ''))


async def block(route):
    await route.abort()


VIEW_CELLS = {'A': 24, 'BC': 25, 'D': 12}
EXPECTED_ZONE = {
    'A': {'A': 24},
    'BC': {'C': 15, 'B': 10},
    'D': {'D': 12},
}


async def front_state(pg):
    return await pg.evaluate("""() => {
      const wrap = document.getElementById('frontWrap');
      const wr = wrap.getBoundingClientRect();
      const board = document.querySelector('.fbBoard:not([hidden])');
      const cells = board ? [...board.querySelectorAll('.cell.f-cell')] : [];
      const byZone = {};
      let out = 0, vout = 0, minW = 1e9, minH = 1e9;
      const rows = {};
      cells.forEach(c => {
        const id = c.getAttribute('data-id');
        const z = id[0];
        byZone[z] = (byZone[z] || 0) + 1;
        const r = c.getBoundingClientRect();
        if (r.left < wr.left - 1 || r.right > wr.right + 1 || r.top < wr.top - 1 || r.bottom > wr.bottom + 1) out++;
        if (r.left < -1 || r.right > window.innerWidth + 1) vout++;
        minW = Math.min(minW, r.width); minH = Math.min(minH, r.height);
        const lv = id.split('-')[2];
        rows[lv] = rows[lv] || [];
        rows[lv].push(Math.round(r.top));
      });
      const rowTops = {};
      Object.keys(rows).forEach(k => { rowTops[k] = Math.min.apply(null, rows[k]); });
      const cell = cells[0];
      const cs = cell ? getComputedStyle(cell) : null;
      return {
        board: board ? board.getAttribute('data-board') : null,
        n: cells.length, byZone, out, vout,
        minW: Math.round(minW), minH: Math.round(minH),
        docSW: document.documentElement.scrollWidth, vw: window.innerWidth,
        wrapH: Math.round(wr.height),
        mapHidden: document.getElementById('mapWrap').hidden,
        frontHidden: wrap.hidden,
        rowTops: rowTops,
        headName: board ? board.querySelector('.fbName').textContent.trim() : '',
        canvas: document.querySelectorAll('canvas').length,
        weather: document.querySelectorAll('[data-weather]').length,
        frameBg: cs ? cs.backgroundColor : null,
        posts: board ? board.querySelectorAll('.fbPost').length : 0,
        beams: board ? board.querySelectorAll('.fbBeam').length : 0,
        levelTags: board ? [...board.querySelectorAll('.fbLvl')].map(e => e.textContent) : []
      };
    }""")


async def main():
    os.makedirs(OUT, exist_ok=True)
    os.makedirs(TMP, exist_ok=True)
    async with async_playwright() as p:
        browser = await p.chromium.launch()
        for name, w, h in [('pc', 1920, 1080), ('m412', 412, 915), ('m360', 360, 740)]:
            ctx = await browser.new_context(viewport={'width': w, 'height': h})
            pg = await ctx.new_page()
            errs = []
            pg.on('console', lambda m: errs.append('console:%s:%s' % (m.type, m.text[:180])) if m.type == 'error' else None)
            pg.on('pageerror', lambda e: errs.append('pageerror:%s' % e))
            await pg.route('http://**', block)
            await pg.route('https://**', block)
            await pg.goto(FILE, wait_until='load')
            await pg.wait_for_timeout(600)

            # ── 1) 입구 정면(전체) — 지도 그대로 ──────────────────────────
            allst = await pg.evaluate("""() => {
              const f = document.getElementById('mapFrame').getBoundingClientRect();
              const img = document.getElementById('mapImg');
              return {cells: document.querySelectorAll('#mapFrame .cell').length,
                      labels: document.querySelectorAll('#mapLabels .clabel').length,
                      ratio: +(f.width / f.height).toFixed(3),
                      imgW: img.naturalWidth, imgH: img.naturalHeight,
                      mapHidden: document.getElementById('mapWrap').hidden,
                      frontHidden: document.getElementById('frontWrap').hidden,
                      tab: (document.querySelector('#viewTabs button.is-on') || {}).textContent};}""")
            check('%s 입구 정면 — 지도 61칸·라벨 61' % name,
                  allst['cells'] == 61 and allst['labels'] == 61, allst)
            check('%s 입구 정면 — 16:9 그림(1920×1080)' % name,
                  abs(allst['ratio'] - 16 / 9) < 0.02 and allst['imgW'] == 1920 and allst['imgH'] == 1080,
                  allst['ratio'])
            check('%s 입구 정면 — 정면 입면도 숨김' % name,
                  allst['mapHidden'] is False and allst['frontHidden'] is True, allst)
            await pg.screenshot(path='%s/qa-%s-all.png' % (TMP, name))

            # ── 2) 구역 버튼 → 그 열만 정면 입면도 ────────────────────────
            for v in ('A', 'BC', 'D'):
                await pg.click('#viewTabs button[data-view="%s"]' % v)
                await pg.wait_for_timeout(450)
                st = await front_state(pg)
                tag = '%s %s' % (name, v)
                check('%s — 지도 숨김·정면 입면도 표시' % tag,
                      st['mapHidden'] is True and st['frontHidden'] is False and st['board'] == v, st['board'])
                check('%s — 칸 %d개' % (tag, VIEW_CELLS[v]), st['n'] == VIEW_CELLS[v], st['n'])
                ok_zone = True
                for z, cnt in EXPECTED_ZONE[v].items():
                    if st['byZone'].get(z) != cnt:
                        ok_zone = False
                    if len(st['byZone']) != len(EXPECTED_ZONE[v]):
                        ok_zone = False
                check('%s — 구역별 칸 수(C15·B10 등)' % tag, ok_zone, st['byZone'])
                check('%s — 보드 밖으로 잘린 칸 0' % tag, st['out'] == 0, st['out'])
                check('%s — 화면 밖으로 나간 칸 0' % tag, st['vout'] == 0, st['vout'])
                check('%s — 가로 넘침 0' % tag, st['docSW'] <= st['vw'] + 1, (st['docSW'], st['vw']))
                check('%s — 칸 크기 20px 이상' % tag, st['minW'] >= 20 and st['minH'] >= 20,
                      (st['minW'], st['minH']))
                # 위 줄이 가장 높은 층 — 3단 구역은 3층이 맨 위
                tops = st['rowTops']
                if v in ('A', 'BC'):
                    check('%s — 3층이 맨 위·1층이 맨 아래' % tag,
                          tops.get('3', 1e9) < tops.get('2', 1e9) < tops.get('1', 1e9), tops)
                else:
                    check('%s — 2층이 위·1층이 아래' % tag,
                          tops.get('2', 1e9) < tops.get('1', 1e9), tops)
                check('%s — 선반 프레임(파란 기둥·주황 빔)' % tag,
                      st['posts'] >= 6 and st['beams'] >= 2, (st['posts'], st['beams']))
                check('%s — 층 표시' % tag,
                      (len(st['levelTags']) == 3) if v in ('A', 'BC') else (len(st['levelTags']) == 2),
                      st['levelTags'])
                check('%s — 비·눈·날씨 연출 0 (캔버스 0)' % tag,
                      st['canvas'] == 0 and st['weather'] == 0, (st['canvas'], st['weather']))
                await pg.screenshot(path='%s/qa-%s-%s.png' % (TMP, name, v))

            # ── 3) 칸 클릭 → 골드 선택 + 편집 패널 + 수량 반영 ──────────────
            await pg.click('#viewTabs button[data-view="D"]')
            await pg.wait_for_timeout(350)
            await pg.click('.fbBoard:not([hidden]) .f-cell[data-id="D-2-1"]')
            await pg.wait_for_timeout(250)
            sel = await pg.evaluate("""() => {
              const c = document.querySelector('.f-cell[data-id="D-2-1"]');
              const cs = getComputedStyle(c);
              return {sel: c.classList.contains('is-sel'), border: cs.borderColor,
                      glow: cs.boxShadow.indexOf('rgba(246, 217, 138') >= 0,
                      panel: document.getElementById('editBody').hidden === false,
                      label: document.getElementById('selLabel').textContent,
                      item: document.getElementById('fItem').value,
                      qty: document.getElementById('fQty').value};}""")
            check('%s 칸 클릭 — 골드 불빛 선택' % name,
                  sel['sel'] and sel['glow'], (sel['border'], sel['glow']))
            check('%s 칸 클릭 — 편집 패널 열림·값 채움' % name,
                  sel['panel'] and sel['label'] == 'D-2-1' and sel['qty'] != '', sel)
            await pg.fill('#fQty', '41')
            await pg.wait_for_timeout(220)
            edit = await pg.evaluate("""() => {
              const c = document.querySelector('.f-cell[data-id="D-2-1"]');
              return {qty: c.querySelector('.f-qty').textContent,
                      list: document.getElementById('listBody').textContent.indexOf('41') >= 0,
                      stored: (JSON.parse(localStorage.getItem('posco_m_warehouse_3d_bays_v3')).bays
                               .find(b => b.id === 'D-2-1') || {}).qty};}""")
            check('%s 수량 수정 — 칸에 바로 반영·저장' % name,
                  edit['qty'].startswith('41') and edit['stored'] == 41, edit)
            # 사진 썸네일 확인 (칸에 사진을 붙인 상태)
            photo = await pg.evaluate("""() => {
              const key = 'posco_m_warehouse_3d_bays_v3';
              const d = JSON.parse(localStorage.getItem(key));
              const b = d.bays.find(x => x.id === 'D-2-1');
              b.photos = ['data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg=='];
              localStorage.setItem(key, JSON.stringify(d));
              return true;}""")
            await pg.reload(wait_until='load')
            await pg.wait_for_timeout(500)
            await pg.click('#viewTabs button[data-view="D"]')
            await pg.wait_for_timeout(400)
            th = await pg.evaluate("""() => {
              const c = document.querySelector('.f-cell[data-id="D-2-1"]');
              const img = c.querySelector('.f-thumb');
              const cam = c.querySelector('.f-cam');
              const r = img.getBoundingClientRect();
              const rc = cam.getBoundingClientRect();
              return {cellW: Math.round(c.getBoundingClientRect().width),
                      hidden: img.hidden, w: Math.round(r.width), h: Math.round(r.height),
                      camHidden: cam.hidden, camW: Math.round(rc.width)};}""")
            if th['cellW'] > 76:
                check('%s 사진 썸네일 표시' % name,
                      th['hidden'] is False and th['w'] >= 8 and th['h'] >= 8, th)
            else:
                # 좁은 칸은 썸네일 대신 📷 표시(칸을 넘치지 않게)
                check('%s 사진 표시(좁은 칸 → 📷)' % name,
                      th['w'] == 0 and th['camHidden'] is False and th['camW'] >= 5, th)
            await pg.evaluate("""() => { localStorage.removeItem('posco_m_warehouse_3d_bays_v3'); }""")

            # ── 4) 다시 입구 정면 — 지도 복귀 ───────────────────────────
            await pg.click('#viewTabs button[data-view="all"]')
            await pg.wait_for_timeout(500)
            back = await pg.evaluate("""() => {
              const f = document.getElementById('mapFrame').getBoundingClientRect();
              return {map: document.getElementById('mapWrap').hidden === false,
                      front: document.getElementById('frontWrap').hidden === true,
                      cells: document.querySelectorAll('#mapFrame .cell').length,
                      w: Math.round(f.width), h: Math.round(f.height)};}""")
            check('%s 입구 정면 복귀 — 지도 다시 그려짐(61칸)' % name,
                  back['map'] and back['front'] and back['cells'] == 61 and back['w'] > 200 and back['h'] > 100, back)

            check('%s 콘솔·페이지 예외 0' % name, len(errs) == 0, errs)
            await ctx.close()

        # ── 5) 키오스크(?kiosk=1) — 읽기 전용 유지 ────────────────────────
        ctx = await browser.new_context(viewport={'width': 1920, 'height': 1080})
        pg = await ctx.new_page()
        errs = []
        pg.on('pageerror', lambda e: errs.append('pageerror:%s' % e))
        pg.on('console', lambda m: errs.append('console:%s' % m.text[:180]) if m.type == 'error' else None)
        msgs = []
        await pg.expose_function('__noop', lambda *a: None)
        await pg.add_init_script("""window.__posted = [];
          window.addEventListener('message', e => { if (e.data && e.data.type) window.__posted.push(e.data.type); });""")
        await pg.route('http://**', block)
        await pg.route('https://**', block)
        await pg.goto(FILE + '?kiosk=1', wait_until='load')
        await pg.wait_for_timeout(600)
        await pg.click('#viewTabs button[data-view="A"]')
        await pg.wait_for_timeout(400)
        kiosk = await pg.evaluate("""() => ({
          n: document.querySelectorAll('.fbBoard:not([hidden]) .f-cell').length,
          itemDisabled: document.getElementById('fItem').disabled,
          resetDisabled: document.getElementById('btnReset').disabled,
          chip: (document.getElementById('syncTxt') || {}).textContent,
          posted: window.__posted.filter(t => t.indexOf('SAVE') >= 0).length});""")
        check('kiosk — 정면 입면도 24칸 표시', kiosk['n'] == 24, kiosk['n'])
        check('kiosk — 입력·초기화 잠금(읽기 전용)', kiosk['itemDisabled'] and kiosk['resetDisabled'], kiosk)
        check('kiosk — 저장(SAVE) 발신 0', kiosk['posted'] == 0, kiosk['posted'])
        check('kiosk — 콘솔·페이지 예외 0', len(errs) == 0, errs)
        await ctx.close()

        # ── 6) 대시보드 모달(iframe) 안에서 ─────────────────────────────
        for name, w, h in [('modal-pc', 1920, 1080), ('modal-412', 412, 915)]:
            ctx = await browser.new_context(viewport={'width': w, 'height': h})
            pg = await ctx.new_page()
            errs = []
            pg.on('pageerror', lambda e: errs.append('pageerror:%s' % e))
            def _con(m, _e=errs):
                if m.type != 'error':
                    return
                t = m.text[:200]
                # file:// 로 여는 검증 환경에서만 나는 자원 로딩 잡음(CORS·file 스킴 fetch)은 제외
                if 'Cross origin' in t or 'ERR_FAILED' in t or 'net::' in t or 'URL scheme' in t:
                    return
                _e.append('console:%s' % t)
            pg.on('console', _con)
            await pg.route('http://**', block)
            await pg.route('https://**', block)
            await pg.add_init_script("""try { localStorage.setItem('jisu-user','7777'); localStorage.setItem('jisu-auth','1'); } catch (e) {}""")
            await pg.goto(IDX, wait_until='load')
            await pg.wait_for_timeout(1600)
            await pg.evaluate("() => { try { window.jisuWarehouse3d && window.jisuWarehouse3d.open(); } catch (e) {} }")
            await pg.wait_for_timeout(2600)
            await pg.evaluate("""() => {
              document.querySelectorAll('#loginGate, #authGate, .login-gate, #jisuLoginGate').forEach(e => e.style.display = 'none'); }""")
            fr = None
            for f in pg.frames:
                if 'warehouse-3d.html' in (f.url or ''):
                    fr = f
            if not fr:
                check('%s 모달 — iframe 로드' % name, False, [f.url for f in pg.frames])
            else:
                info = await fr.evaluate("""() => ({
                  embedded: document.body.classList.contains('is-embedded'),
                  view: document.getElementById('stage').dataset.view,
                  cells: document.querySelectorAll('#mapFrame .cell').length})""")
                check('%s 모달 — 시작은 입구 정면(61칸) · 내장 모드' % name,
                      info['embedded'] and info['view'] == 'all' and info['cells'] == 61, info)
                await fr.click('#viewTabs button[data-view="BC"]')
                await pg.wait_for_timeout(500)
                st = await fr.evaluate("""() => {
                  const wrap = document.getElementById('frontWrap');
                  const wr = wrap.getBoundingClientRect();
                  const cells = [...document.querySelectorAll('.fbBoard:not([hidden]) .f-cell')];
                  let out = 0;
                  cells.forEach(c => { const r = c.getBoundingClientRect();
                    if (r.left < wr.left - 1 || r.right > wr.right + 1 || r.top < wr.top - 1 || r.bottom > wr.bottom + 1) out++; });
                  return {n: cells.length, out: out, docSW: document.documentElement.scrollWidth, vw: window.innerWidth};}""")
                check('%s 모달 — 중앙 B·C열 정면 25칸·잘림 0·넘침 0' % name,
                      st['n'] == 25 and st['out'] == 0 and st['docSW'] <= st['vw'] + 1, st)
                await pg.screenshot(path='%s/qa-%s.png' % (TMP, name))
            check('%s 모달 — 콘솔·페이지 예외 0' % name, len(errs) == 0, errs[:4])
            await ctx.close()

        await browser.close()

    bad = [r for r in RESULTS if not r[1]]
    print('\n총 %d검사 · FAIL %d' % (len(RESULTS), len(bad)))
    with open('%s/whfront-qa.json' % OUT, 'w', encoding='utf-8') as f:
        json.dump([{'name': n, 'ok': o, 'detail': d} for n, o, d in RESULTS], f, ensure_ascii=False, indent=1)
    sys.exit(1 if bad else 0)


asyncio.run(main())
