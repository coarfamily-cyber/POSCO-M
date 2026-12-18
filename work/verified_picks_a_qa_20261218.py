# -*- coding: utf-8 -*-
"""POSCO-M 현장 편의 A 3종(초성 검색 · 사진 라이트박스 확대 · HEIC 폴백) — 라이브 격리 Chromium 자가검증 (2026-12-18)

확인 항목 (PC 1440×900 · 모바일 412×915, github.io 밖 http(s) 는 전부 차단)
  A. PC: 상단 통합 검색에 ㅊㄱ → 출고 결과만 · ㅍㅈ/ㅂㅈ/ㅌㅂ 매칭 · 일반 LOT 검색 유지 · 기존 '출고' 검색 유지
  B. PC: 출고 사진 라이트박스 — 휠 줌 인 · 드래그 이동 · 사진 전환 reset · 닫기 reset · 닫힌 상태 격리
  C. PC: HEIC — 빈 MIME .HEIC 판별 · 텍스트 거절 · 일반 JPEG 무영향 · heic2any 차단 시 안전 reject · 변환 결과 JPEG Blob
  D. 모바일 412: (기존 모바일 레이아웃은 상단 검색창을 숨김 — 변경 금지) 창고 배치도의 검색창에 ㅌㅂ/ㅍㅈ 초성 검색
     → 톤백/포장 결과 · 하이라이트 · 스크린샷 downloads/posco-m-choseong-search-412-20261218.png
  E. 콘솔 error 0(pageerror 0) — 차단된 외부 리소스 로드 실패만 별도 집계
  F. 운영 DB 쓰기·실제 /api/push·ntfy 0 (외부 호스트 전부 차단)

  LD_LIBRARY_PATH=/workspace/tmp/libs python3 work/verified_picks_a_qa_20261218.py
"""
import asyncio, json, os, re, sys
from playwright.async_api import async_playwright

IDX_LIVE = 'https://coarfamily-cyber.github.io/POSCO-M/JISU/'
OUT = '/workspace/downloads'
os.makedirs(OUT, exist_ok=True)
RESULT = []


def check(name, ok, detail=''):
    RESULT.append({'name': name, 'ok': bool(ok), 'detail': str(detail)[:600]})
    print(('OK   ' if ok else 'FAIL ') + name + ((' — ' + str(detail)[:300]) if detail else ''))


async def block(route):
    u = route.request.url
    if u.startswith(('data:', 'blob:')) or u.startswith('https://coarfamily-cyber.github.io/'):
        await route.continue_()
    else:
        await route.abort()


SEED = """
try {
  var ls = window.localStorage;
  ls.setItem('jisu-admin-session-v1', JSON.stringify({role:'dev', id:'7777', sid:'qa-verified-picks-a-20261218', device:'desktop', at:Date.now()}));
  ls.setItem('jisu-user', '김지수');
  var k = new Date(Date.now() + 9*3600000);
  var KST = k.getUTCFullYear() + '-' + String(k.getUTCMonth()+1).padStart(2,'0') + '-' + String(k.getUTCDate()).padStart(2,'0');
  var hh = k.getUTCHours();
  if (hh >= 8) sessionStorage.setItem('jisu-auto-excel-asked', KST + (hh>=18?'-pm':'-am'));
  ls.setItem('jisu-commands-v1', JSON.stringify([
    {id:'qa-vp1', target:'outbound', kind:'instruction', text:'출고 L1 18 TON', by:'QA', at:'12-18 22:00', day:KST},
    {id:'qa-vp2', target:'packaging', kind:'instruction', text:'포장 2동 5 LOT', by:'QA', at:'12-18 22:01', day:KST},
    {id:'qa-vp3', target:'warehouse', kind:'instruction', text:'봉지 정리 20 BAG', by:'QA', at:'12-18 22:02', day:KST},
    {id:'qa-vp4', target:'inbound', kind:'instruction', text:'톤백 보관 정리', by:'QA', at:'12-18 22:03', day:KST},
    {id:'qa-vp5', target:'outbound', kind:'instruction', text:'LOT 20261218-AB 야적', by:'QA', at:'12-18 22:04', day:KST}
  ]));
} catch(e) {}
"""

TINY_JPG = 'data:image/jpeg;base64,/9j/4AAQSkZJRgABAQAAAQABAAD/2wBDAP//////////////////////////////////////////////////////////////////////////////////////2wBDAf//////////////////////////////////////////////////////////////////////////////////////wAARCAABAAEDASIAAhEBAxEB/8QAFQABAQAAAAAAAAAAAAAAAAAAAAX/xAAUEAEAAAAAAAAAAAAAAAAAAAAA/9oADAMBAAIQAxAAAAF//8QAFBABAAAAAAAAAAAAAAAAAAAAAP/aAAgBAQABBQJ//8QAFBEBAAAAAAAAAAAAAAAAAAAAAP/aAAgBAwEBPwF//8QAFBEBAAAAAAAAAAAAAAAAAAAAAP/aAAgBAgEBPwF//8QAFBABAAAAAAAAAAAAAAAAAAAAAP/aAAgBAQAGPwJ//8QAFBABAAAAAAAAAAAAAAAAAAAAAP/aAAgBAQABPyF//9oADAMBAAIAAwAAABD/xAAUEQEAAAAAAAAAAAAAAAAAAAAA/9oACAEDAQE/EH//xAAUEQEAAAAAAAAAAAAAAAAAAAAA/9oACAECAQE/EH//xAAUEAEAAAAAAAAAAAAAAAAAAAAA/9oACAEBAAE/EH//2Q=='


async def run_pc(browser, errors, blocked):
    ctx = await browser.new_context(viewport={'width': 1440, 'height': 900}, device_scale_factor=1)
    pg = await ctx.new_page()
    pg.on('pageerror', lambda e: errors.append('PC-pageerror: %s' % e))

    def on_console(m):
        if m.type == 'error':
            t = m.text[:200]
            if 'Failed to load resource' in t or 'ERR_FAILED' in t or 'net::ERR' in t:
                blocked.append('PC: %s' % t)
            else:
                errors.append('PC-console: %s' % t)

    pg.on('console', on_console)
    await pg.route(re.compile(r'^https?://'), block)
    await pg.add_init_script(SEED)
    await pg.goto(IDX_LIVE, wait_until='load')
    await pg.wait_for_timeout(3000)

    vis = await pg.evaluate("""() => {
      const w = document.getElementById('hdrSearchWrap');
      const i = document.getElementById('hdrSearchInput');
      const r = i.getBoundingClientRect();
      return {wrapDisp: getComputedStyle(w).display, w: Math.round(r.width), h: Math.round(r.height),
              pending: document.documentElement.classList.contains('jg-pending-lock')};
    }""")
    check('PC-A0 대시보드 진입 · 상단 검색창 보임', (not vis['pending']) and vis['wrapDisp'] != 'none' and vis['w'] > 60 and vis['h'] > 10, vis)

    async def search(q):
        await pg.fill('#hdrSearchInput', q)
        await pg.wait_for_timeout(350)
        return await pg.evaluate("""() => ({
          hidden: document.getElementById('hdrSearchPanel').hidden,
          items: [...document.querySelectorAll('#hdrSearchPanel .hdr-sr-item')].map(e => e.textContent || ''),
          empty: !!document.querySelector('#hdrSearchPanel .hdr-sr-empty')
        })""")

    r1 = await search('ㅊㄱ')
    check('PC-A1 ㅊㄱ → 출고 매칭(출고 구역·출고 작업·창고 포함) · ㅊㄱ 결과 스크린샷', (not r1['hidden']) and any('출고 L1 18 TON' in t for t in r1['items'])
          and not any(k in t for t in r1['items'] for k in ('포장 2동', '봉지 정리', '톤백 보관')), r1['items'])
    await pg.screenshot(path=os.path.join(OUT, 'posco-m-choseong-search-pc-20261218.png'))

    r2 = await search('ㅍㅈ')
    check('PC-A2 ㅍㅈ → 포장 매칭', any('포장 2동 5 LOT' in t for t in r2['items']) and not any('출고 L1' in t or '톤백 보관' in t for t in r2['items']), r2['items'])
    r3 = await search('ㅂㅈ')
    check('PC-A3 ㅂㅈ → 봉지 매칭', any('봉지 정리 20 BAG' in t for t in r3['items']) and not any('출고 L1' in t or '톤백 보관' in t for t in r3['items']), r3['items'])
    r4 = await search('ㅌㅂ')
    check('PC-A4 ㅌㅂ → 톤백 매칭', any('톤백 보관 정리' in t for t in r4['items']) and not any('출고 L1' in t or '포장 2동' in t for t in r4['items']), r4['items'])
    r5 = await search('20261218-ab')
    check('PC-A5 일반 LOT 번호 검색 유지', len(r5['items']) == 1 and 'LOT 20261218-AB 야적' in r5['items'][0], r5['items'])
    r6 = await search('출고')
    check('PC-A6 기존 포함 검색 유지', any('출고 L1 18 TON' in t for t in r6['items']), r6['items'])
    r7 = await search('ㄴㄷㄹㄹ')
    check('PC-A7 없는 초성은 빈 결과 안내', r7['empty'] and len(r7['items']) == 0, r7)
    await pg.fill('#hdrSearchInput', '')
    await pg.wait_for_timeout(200)

    # B. 라이트박스 확대 / reset
    opened = await pg.evaluate("""(u) => window.jisuOpenGallery([
      {id:'vp1', at:'12-18 22:00', name:'a.jpg', data:u},
      {id:'vp2', at:'12-18 22:01', name:'b.jpg', data:u}
    ], 0, null)""", TINY_JPG)
    await pg.wait_for_timeout(250)
    lb_open = await pg.evaluate("() => document.getElementById('obLightbox').classList.contains('is-open')")
    check('PC-B1 라이트박스 열림', opened is True and lb_open, [opened, lb_open])
    box = await pg.evaluate("""() => { const r = document.getElementById('obLbImg').getBoundingClientRect();
      return {x: r.left + r.width/2, y: r.top + r.height/2, w: r.width, h: r.height}; }""")
    await pg.mouse.move(box['x'], box['y'])
    await pg.mouse.wheel(0, -240)
    await pg.wait_for_timeout(150)
    z1 = await pg.evaluate("() => ({z: window.jisuLbZoomState(), tf: document.getElementById('obLbImg').style.transform})")
    check('PC-B2 휠 줌 인', z1['z']['scale'] > 1.1 and 'scale(' in (z1['tf'] or ''), z1)
    await pg.screenshot(path=os.path.join(OUT, 'posco-m-lightbox-zoom-pc-20261218.png'))
    # 드래그 이동
    await pg.mouse.move(box['x'], box['y'])
    await pg.mouse.down()
    await pg.mouse.move(box['x'] + 60, box['y'] + 35, steps=6)
    await pg.mouse.up()
    z2 = await pg.evaluate("() => window.jisuLbZoomState()")
    check('PC-B3 드래그 이동', abs((z2['x'] - z1['z']['x']) - 60) < 4 and abs((z2['y'] - z1['z']['y']) - 35) < 4, [z1['z'], z2])
    # 사진 전환 reset
    await pg.click('#obLbNext')
    await pg.wait_for_timeout(150)
    z3 = await pg.evaluate("() => ({z: window.jisuLbZoomState(), tf: document.getElementById('obLbImg').style.transform})")
    check('PC-B4 사진 전환 reset', z3['z']['scale'] == 1 and (z3['tf'] or '') == '', z3)
    # 확대 후 닫기 reset
    await pg.mouse.move(box['x'], box['y'])
    await pg.mouse.wheel(0, -240)
    await pg.wait_for_timeout(120)
    z4 = await pg.evaluate("() => window.jisuLbZoomState().scale")
    await pg.click('#obLbClose')
    await pg.wait_for_timeout(300)
    z5 = await pg.evaluate("""() => ({open: document.getElementById('obLightbox').classList.contains('is-open'),
      z: window.jisuLbZoomState(), tf: document.getElementById('obLbImg').style.transform})""")
    check('PC-B5 닫기 reset', z4 > 1.1 and z5['open'] is False and z5['z']['scale'] == 1 and (z5['tf'] or '') == '', [z4, z5])
    # 닫힌 상태 격리
    await pg.evaluate("""() => { const im = document.getElementById('obLbImg');
      im.dispatchEvent(new WheelEvent('wheel', {deltaY:-240, bubbles:true, cancelable:true})); }""")
    z6 = await pg.evaluate("() => window.jisuLbZoomState().scale")
    check('PC-B6 닫힌 상태에서 휠 무시(격리)', z6 == 1, z6)

    # C. HEIC
    heic = await pg.evaluate("""async () => {
      const out = {};
      out.isHeicEmpty = window.jisuIsHeicFile(new File([new Uint8Array([1])], 'IMG_0001.HEIC', {type:''}));
      out.isHeicMime = window.jisuIsHeicFile(new File([new Uint8Array([1])], 'a.heif', {type:'image/heif'}));
      out.isJpg = window.jisuIsHeicFile(new File([new Uint8Array([1])], 'a.jpg', {type:'image/jpeg'}));
      try { await window.jisuResizeImageFile(new File(['hello'], 'note.txt', {type:'text/plain'}), 1400, 0.84); out.txt = 'resolved'; }
      catch(e) { out.txt = 'rejected:' + e.message; }
      // gate: empty-MIME .heic 이 not image 로 거절되지 않아야 한다 (디코드 대기/거절 모두 not image 만 아니면 통과)
      out.heicGate = await Promise.race([
        window.jisuResizeImageFile(new File([new Uint8Array([0,1,2])], 'IMG_0002.HEIC', {type:''}), 1400, 0.84).then(()=> 'settled', e => 'rejected:' + e.message),
        new Promise(r => setTimeout(() => r('pending-no-reject'), 800))
      ]);
      // CDN 차단 상태(격리 라우트) — heic2any 지연 로드 실패가 안전하게 reject 되는지
      try { await window.jisuConvertHeicToJpeg(new File([new Uint8Array([1])], 'IMG_0003.HEIC', {type:''})); out.blockedLoad = 'resolved'; }
      catch(e) { out.blockedLoad = 'rejected:' + e.message; }
      // 변환기가 있으면 JPEG Blob 으로 넘기는지 (라이브 경로 배선)
      let called = null;
      window.heic2any = async (opts) => { called = {toType: opts.toType, size: opts.blob.size}; return new Blob(['jpeg'], {type:'image/jpeg'}); };
      try { const jpg = await window.jisuConvertHeicToJpeg(new File([new Uint8Array([1,2])], 'IMG_0004.HEIC', {type:''}));
        out.converted = {type: jpg.type, size: jpg.size, called: called}; }
      catch(e) { out.converted = 'rejected:' + e.message; }
      delete window.heic2any;
      return out;
    }""")
    check('PC-C1 .HEIC(빈 MIME)·.heif 판별 · JPEG 아님', heic['isHeicEmpty'] is True and heic['isHeicMime'] is True and heic['isJpg'] is False, heic)
    check('PC-C2 텍스트 파일은 기존처럼 not image 거절', heic['txt'] == 'rejected:not image', heic['txt'])
    check('PC-C3 빈 MIME .HEIC 은 타입 게이트에서 거절되지 않음', heic['heicGate'] != 'rejected:not image', heic['heicGate'])
    check('PC-C4 heic2any 로드 실패(차단) 시 안전 reject', str(heic['blockedLoad']).startswith('rejected:') and 'heic2any' in str(heic['blockedLoad']), heic['blockedLoad'])
    check('PC-C5 변환 시 JPEG Blob · toType image/jpeg', heic['converted'] and heic['converted']['type'] == 'image/jpeg'
          and heic['converted']['called']['toType'] == 'image/jpeg' and heic['converted']['called']['size'] == 2, heic['converted'])

    overflow = await pg.evaluate("() => document.documentElement.scrollWidth - window.innerWidth")
    check('PC-D1 가로 넘침 0', overflow <= 1, overflow)
    await ctx.close()


async def run_mobile(browser, errors, blocked):
    ctx = await browser.new_context(viewport={'width': 412, 'height': 915}, device_scale_factor=1, is_mobile=True, has_touch=True)
    pg = await ctx.new_page()
    pg.on('pageerror', lambda e: errors.append('412-pageerror: %s' % e))

    def on_console(m):
        if m.type == 'error':
            t = m.text[:200]
            if 'Failed to load resource' in t or 'ERR_FAILED' in t or 'net::ERR' in t:
                blocked.append('412: %s' % t)
            else:
                errors.append('412-console: %s' % t)

    pg.on('console', on_console)
    await pg.route(re.compile(r'^https?://'), block)
    await pg.add_init_script(SEED)
    await pg.goto(IDX_LIVE, wait_until='load')
    await pg.wait_for_timeout(3000)

    st = await pg.evaluate("""() => {
      const w = document.getElementById('hdrSearchWrap');
      const b = document.querySelector('#mapStage .bldg-badge[data-bldg="W"]');
      const br = b ? b.getBoundingClientRect() : null;
      return {wrapDisp: getComputedStyle(w).display,
              whBadge: b ? {w: Math.round(br.width), h: Math.round(br.height), vis: getComputedStyle(b).display} : null,
              pending: document.documentElement.classList.contains('jg-pending-lock')};
    }""")
    check('412-M0 대시보드 진입 · (기존 레이아웃) 상단 검색창 숨김 유지', (not st['pending']) and st['wrapDisp'] == 'none', st)
    check('412-M1 창고 배지 보임', st['whBadge'] is not None and st['whBadge']['vis'] != 'none' and st['whBadge']['w'] > 0, st['whBadge'])

    # 창고 배치도 열기 — 실제 배지 클릭(없으면 브리지 open)
    try:
        await pg.click('#mapStage .bldg-badge[data-bldg="W"]', timeout=2500)
    except Exception:
        await pg.evaluate("() => { try { window.jisuWarehouse3d && window.jisuWarehouse3d.open(); } catch(e) {} }")
    await pg.wait_for_timeout(600)
    modal_open = await pg.evaluate("() => !document.getElementById('jisuWarehouse3dModal').hidden")
    if not modal_open:
        await pg.evaluate("() => { window.jisuWarehouse3d && window.jisuWarehouse3d.open(); }")
        await pg.wait_for_timeout(600)
    # iframe 로드 대기
    frame = None
    for _ in range(40):
        for f in pg.frames:
            if 'warehouse-3d.html' in (f.url or ''):
                try:
                    ok = await f.evaluate("() => !!(window.__wh3d && window.__wh3d.ready)")
                    if ok:
                        frame = f
                        break
                except Exception:
                    pass
        if frame:
            break
        await pg.wait_for_timeout(250)
    check('412-M2 창고 배치도 iframe 로드', frame is not None, [f.url for f in pg.frames])
    if frame is None:
        await ctx.close()
        return
    src = await pg.evaluate("() => document.getElementById('jisuWarehouse3dFrame').getAttribute('src')")
    check('412-M3 창고 캐시 꼬리표 202612182210', 'v=202612182210' in (src or ''), src)

    # 창고 검색창은 '목록' 탭 안에 있다 — 모바일 화면 그대로 목록 탭을 눌러 연다
    await frame.click('#tabs button[data-tab="list"]')
    await pg.wait_for_timeout(250)

    async def wh_search(q):
        await frame.fill('#search', q)
        await frame.evaluate("() => document.getElementById('search').dispatchEvent(new Event('input', {bubbles:true}))")
        await pg.wait_for_timeout(350)
        return await frame.evaluate("""() => ({
          names: [...document.querySelectorAll('#listBody .li .nm')].map(e => e.textContent || ''),
          find: document.querySelectorAll('.is-find').length,
          searchVisible: (() => { const r = document.getElementById('search').getBoundingClientRect(); return r.width > 40 && r.height > 10; })()
        })""")

    w1 = await wh_search('ㅌㅂ')
    check('412-M4 창고 초성 ㅌㅂ → 톤백 결과 · 하이라이트', w1['searchVisible'] and len(w1['names']) > 0 and all('톤백' in n for n in w1['names']) and w1['find'] > 0, w1['names'][:5] + [w1['find']])
    await pg.screenshot(path=os.path.join(OUT, 'posco-m-choseong-search-412-20261218.png'))
    w2 = await wh_search('ㅍㅈ')
    check('412-M5 창고 초성 ㅍㅈ → 포장 결과', any('흰 포장 톤백' in n for n in w2['names']) and any('비닐 포장 자재' in n for n in w2['names'])
          and not any(n in ('화이트 톤백', '갈색 박스') for n in w2['names']), w2['names'][:8])
    w3 = await wh_search('톤백')
    check('412-M6 기존 문자열 검색 유지', len(w3['names']) > 0 and all('톤백' in n for n in w3['names']), w3['names'][:5])

    overflow = await pg.evaluate("() => document.documentElement.scrollWidth - window.innerWidth")
    check('412-M7 가로 넘침 0', overflow <= 1, overflow)
    await ctx.close()


async def main():
    errors, blocked = [], []
    async with async_playwright() as p:
        browser = await p.chromium.launch(args=['--no-sandbox'])
        try:
            await run_pc(browser, errors, blocked)
            await run_mobile(browser, errors, blocked)
        finally:
            await browser.close()
    check('E1 pageerror 0 · 콘솔 error 0', len(errors) == 0, errors[:5])
    print('\n차단된 외부 리소스(운영 Firebase·CDN 등) 로그 수:', len(blocked))
    ok = all(r['ok'] for r in RESULT)
    summary = {'ok': ok, 'checks': RESULT, 'errors': errors, 'blocked_count': len(blocked), 'blocked_sample': blocked[:5]}
    with open(os.path.join(OUT, 'posco-m-verified-picks-a-qa-20261218.json'), 'w', encoding='utf-8') as f:
        json.dump(summary, f, ensure_ascii=False, indent=2)
    print('TOTAL %d / PASS %d' % (len(RESULT), sum(1 for r in RESULT if r['ok'])))
    sys.exit(0 if ok else 1)


if __name__ == '__main__':
    asyncio.run(main())
