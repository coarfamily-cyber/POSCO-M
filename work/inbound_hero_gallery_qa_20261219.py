# -*- coding: utf-8 -*-
"""POSCO-M 가입 갤러리 선택 + INBOUND 히어로 교체 — 격리 Chromium 자가검증 (2026-12-19)

확인 항목 (PC 1440×900 · 모바일 412×915)
  A. ?zone=inbound&enroll=1 가입 화면: 카메라 버튼(#jgCam)·capture 입력 0, 갤러리 선택 버튼(#jgAlb "갤러리에서 사진 선택")·#jgAlbInput(accept=image/*, capture 없음)만 존재,
     안내 문구 "얼굴이 잘 보이는 사진으로 갤러리에서 선택해 주세요", #jgAlb·#jgUpThumb 클릭 → 파일 선택창(filechooser)이 #jgAlbInput 으로 열림
  B. #hotspot-inbound 헤더: 두 강아지 기본 이미지(inbound-hero-default.webp?v=202612192250, 480×324) 로드,
     박스/테두리/배경 없음, 로고 배지 숨김, 크림 웨이브 표시, 다른 구역(OUTBOUND) 배지·헤더 그대로
  C. 히어로 자리 클릭 → #inbHeroFileInput 파일 선택창 → 샘플 이미지 선택 → 캔버스 최대 480px 리사이즈 후 즉시 img.src 교체 + localStorage['jisu-inbound-hero-photo-v1'] 저장
     → 새로고침 후에도 유지 → 저장값 지우면 기본 이미지 복귀
  D. ✕ 닫기·INBOUND 타이틀·#ibStackBtn·#ibCamBtn 클릭 영역을 히어로가 가리지 않음(elementFromPoint) · ✕ 실제 클릭으로 카드 닫힘 · 다른 구역(OUTBOUND) 열림 정상
  E. pageerror 0 · 콘솔 error 0(차단 외부 제외) · 운영 DB 쓰기·푸시·ntfy 0
  F. 증적 스크린샷: downloads/posco-m-enroll-gallery-412-20261219.png · posco-m-inbound-hero-dog-412-20261219.png · posco-m-inbound-hero-dog-pc-20261219.png

외부(github.io 밖) http(s) 는 전부 차단한다(운영 Firebase·푸시·ntfy·CDN 으로 나가지 않음 → firebase 미정의 = 로컬 전용).
라이브 검증은 데이터를 IndexedDB·localStorage 에만 시드한다.

  LD_LIBRARY_PATH=/workspace/tmp/libs python3 work/inbound_hero_gallery_qa_20261219.py [--live]
"""
import asyncio, json, os, re, sys, datetime
from zoneinfo import ZoneInfo
from playwright.async_api import async_playwright

ROOT = '/workspace/repos/POSCO-M'
IDX_LOCAL = 'file://' + ROOT + '/JISU/index.html'
IDX_LIVE = 'https://coarfamily-cyber.github.io/POSCO-M/JISU/'
LIVE_MODE = '--live' in sys.argv
IDX = IDX_LIVE if LIVE_MODE else IDX_LOCAL
OUT = '/workspace/downloads'
SAMPLE = '/workspace/tmp/qa_hero_sample.png'
os.makedirs(OUT, exist_ok=True)
RESULT = []

now_kst = datetime.datetime.now(ZoneInfo('Asia/Seoul'))
TODAY = now_kst.strftime('%Y-%m-%d')
MD = now_kst.strftime('%m').lstrip('0') + '. ' + now_kst.strftime('%d').lstrip('0') + '.'
NOW = MD + ' ' + now_kst.strftime('%H:%M')


def check(name, ok, detail=''):
    RESULT.append({'name': name, 'ok': bool(ok), 'detail': str(detail)[:600]})
    print(('OK   ' if ok else 'FAIL ') + name + ((' — ' + str(detail)[:300]) if detail else ''))


SEED_ITEMS = [
    {'id': 'qa-inb-1', 'target': 'inbound', 'kind': 'instruction', 'text': '입고 사각박스 640 EA', 'at': NOW, 'day': TODAY},
]

BASE_INIT = """
try {
  var d = new Date(Date.now() + 9*3600000);
  var y = d.getUTCFullYear(), m = String(d.getUTCMonth()+1).padStart(2,'0'), da = String(d.getUTCDate()).padStart(2,'0'), hh = d.getUTCHours();
  if (hh >= 8) sessionStorage.setItem('jisu-auto-excel-asked', y+'-'+m+'-'+da+(hh>=18?'-pm':'-am'));
  localStorage.setItem('jisu-commands-v1', JSON.stringify(__ITEMS__));
} catch(e) {}
""".replace('__ITEMS__', json.dumps(SEED_ITEMS, ensure_ascii=False))

ADMIN_INIT = BASE_INIT + """
try {
  localStorage.setItem('jisu-admin-session-v1', JSON.stringify({role:'dev', id:'7777', sid:'qa-inbhero-20261219', device:'desktop', at:Date.now()}));
  localStorage.setItem('jisu-user', '김지수');
} catch(e) {}
"""

MEASURE_HERO_JS = """() => {
  const r = el => { if (!el) return null; const b = el.getBoundingClientRect(); return {x:b.x, y:b.y, w:b.width, h:b.height, r:b.right, b:b.bottom, cx:b.x+b.width/2, cy:b.y+b.height/2}; };
  const root = document.getElementById('hotspot-inbound');
  const card = root ? root.querySelector('.expand-card') : null;
  const head = root ? root.querySelector('.enscape-header') : null;
  const img = root ? root.querySelector('.inb-hero-cat') : null;
  const btn = root ? root.querySelector('#inbHeroBtn') : null;
  const inp = root ? root.querySelector('#inbHeroFileInput') : null;
  const wave = root ? root.querySelector('.inb-hero-wave') : null;
  const badge = root ? root.querySelector('.enscape-logo-badge') : null;
  const titleGroup = root ? root.querySelector('.enscape-title-group') : null;
  const title = root ? root.querySelector('.enscape-title') : null;
  const closeX = root ? root.querySelector('.enscape-close-x') : null;
  const stack = document.getElementById('ibStackBtn');
  const cam = document.getElementById('ibCamBtn');
  const outZone = document.getElementById('hotspot-outbound');
  const outBadge = outZone ? outZone.querySelector('.enscape-logo-badge') : null;
  const cs = el => el ? getComputedStyle(el) : null;
  const ics = cs(img), bcs = cs(btn), wcs = cs(wave), hcs = cs(head), tcs = cs(titleGroup), ccs = cs(closeX);
  const hit = el => { if (!el) return null; const b = el.getBoundingClientRect(); if (!b.width || !b.height) return null; const e = document.elementFromPoint(b.x + b.width/2, b.y + b.height/2); return e ? (e.id || e.className || e.tagName) + '|' + (el === e || el.contains(e) || e.contains(el)) : null; };
  const heroHit = (() => { if (!btn) return null; const b = btn.getBoundingClientRect(); const e = document.elementFromPoint(b.x + b.width/2, b.y + b.height*0.55); return e ? {tag: e.tagName, id: e.id, cls: String(e.className||'').slice(0,60), inside: btn === e || btn.contains(e)} : null; })();
  return {
    open: !!(root && root.classList.contains('is-open')),
    card: r(card), head: r(head), img: r(img), btn: r(btn), titleGroup: r(titleGroup), title: r(title), closeX: r(closeX), stack: r(stack), cam: r(cam), wave: r(wave),
    imgSrc: img ? img.getAttribute('src') : null,
    imgNatural: img ? {w: img.naturalWidth, h: img.naturalHeight, complete: img.complete} : null,
    imgStyle: ics ? {bg: ics.backgroundColor, bgImg: ics.backgroundImage, border: ics.borderTopWidth + ' ' + ics.borderRightWidth + ' ' + ics.borderBottomWidth + ' ' + ics.borderLeftWidth, radius: ics.borderRadius, shadow: ics.boxShadow, pe: ics.pointerEvents} : null,
    btnStyle: bcs ? {bg: bcs.backgroundColor, border: bcs.borderTopWidth, radius: bcs.borderRadius, z: bcs.zIndex, pos: bcs.position, cursor: bcs.cursor, pe: bcs.pointerEvents} : null,
    waveStyle: wcs ? {pe: wcs.pointerEvents, z: wcs.zIndex, display: wcs.display, h: wcs.height} : null,
    headStyle: hcs ? {minH: hcs.minHeight, overflow: hcs.overflow, padL: hcs.paddingLeft} : null,
    titleZ: tcs ? tcs.zIndex : null, closeZ: ccs ? ccs.zIndex : null,
    titleText: title ? title.textContent.trim() : null,
    badgeDisplay: badge ? cs(badge).display : 'MISSING',
    inp: inp ? {accept: inp.getAttribute('accept'), capture: inp.hasAttribute('capture'), display: inp.style.display} : null,
    waveSvg: wave ? {tag: wave.tagName, paths: wave.querySelectorAll('path').length, grad: !!document.getElementById('inbHeroWaveGrad')} : null,
    hitClose: hit(closeX), hitStack: hit(stack), hitCam: hit(cam), hitTitle: hit(titleGroup), heroHit: heroHit,
    outOpen: !!(outZone && outZone.classList.contains('is-open')),
    outBadgeDisplay: outBadge ? cs(outBadge).display : 'MISSING',
    outHasHero: !!(outZone && outZone.querySelector('.inb-hero-cat')),
    outHeadH: outZone && outZone.querySelector('.enscape-header') ? Math.round(outZone.querySelector('.enscape-header').getBoundingClientRect().height) : null,
    ls: (() => { try { return localStorage.getItem('jisu-inbound-hero-photo-v1'); } catch (e) { return null; } })(),
    vw: innerWidth, vh: innerHeight
  };
}"""


async def main():
    errors, blocked, attempted = [], [], []

    async def route_handler(route):
        u = route.request.url
        if u.startswith(('file://', 'data:', 'blob:')) or (LIVE_MODE and u.startswith('https://coarfamily-cyber.github.io/')):
            await route.continue_()
        else:
            attempted.append({'m': route.request.method, 'u': u[:220]})
            await route.abort()

    def wire_errors(pg, tag):
        pg.on('pageerror', lambda e, t=tag: errors.append('%s-pageerror: %s' % (t, e)))

        def on_console(m, t=tag):
            if m.type == 'error':
                txt = m.text[:200]
                if 'Failed to load resource' in txt or 'ERR_FAILED' in txt or 'net::ERR' in txt or 'ERR_ABORTED' in txt:
                    blocked.append('%s: %s' % (t, txt))
                elif (not LIVE_MODE) and ('CORS policy' in txt or 'Fetch API cannot load' in txt or 'Cross origin requests are only supported' in txt):
                    blocked.append('%s(file:// CORS): %s' % (t, txt[:120]))
                else:
                    errors.append('%s-console: %s' % (t, txt))
        pg.on('console', on_console)

    async with async_playwright() as p:
        browser = await p.chromium.launch(args=['--no-sandbox'])

        # ── A. 작업자 가입 화면 (갤러리 선택 전용) ───────────────────────────
        for vw, vh, tag in [(1440, 900, 'pc'), (412, 915, '412')]:
            ctx = await browser.new_context(viewport={'width': vw, 'height': vh}, device_scale_factor=1,
                                            is_mobile=(tag == '412'), has_touch=(tag == '412'))
            pg = await ctx.new_page()
            wire_errors(pg, 'enroll-' + tag)
            await pg.route(re.compile(r'^https?://'), route_handler)
            await pg.add_init_script(BASE_INIT)
            await pg.goto(IDX + '?zone=inbound&enroll=1', wait_until='load')
            await pg.wait_for_timeout(1800)
            a = await pg.evaluate("""() => {
              const d = document.getElementById('jgGate') || document.body;
              const card = document.querySelector('#jgGate .jg-card') || d;
              const files = [...d.querySelectorAll('input[type="file"]')].map(i => ({id:i.id, accept:i.getAttribute('accept'), capture:i.hasAttribute('capture'), display:getComputedStyle(i).display}));
              const alb = document.getElementById('jgAlb'), camBtn = document.getElementById('jgCam'), thumb = document.getElementById('jgUpThumb');
              const r = el => el ? (()=>{const b=el.getBoundingClientRect();return {x:b.x,y:b.y,w:b.width,h:b.height}})() : null;
              return {
                mode: window.JISU_LOGIN ? window.JISU_LOGIN.gateMode() : null,
                hasCamBtn: !!camBtn, hasCamInput: !!document.getElementById('jgCamInput'),
                captures: d.querySelectorAll('[capture]').length,
                albText: alb ? alb.textContent.trim() : null, albRect: r(alb), albVisible: alb ? (getComputedStyle(alb).display !== 'none' && alb.getBoundingClientRect().width > 40) : false,
                albInput: document.getElementById('jgAlbInput') ? {accept: document.getElementById('jgAlbInput').getAttribute('accept'), capture: document.getElementById('jgAlbInput').hasAttribute('capture')} : null,
                thumbRect: r(thumb),
                text: (card.textContent || '').replace(/\\s+/g, ' ').trim().slice(0, 400),
                files: files,
                overflowX: document.documentElement.scrollWidth > innerWidth + 1
              };
            }""")
            check('A-%s1 가입 화면(?enroll=1) enroll 모드' % tag, a['mode'] == 'enroll', a['mode'])
            check('A-%s2 카메라 버튼·카메라 입력 없음 · capture 속성 0' % tag, (not a['hasCamBtn']) and (not a['hasCamInput']) and a['captures'] == 0, {'camBtn': a['hasCamBtn'], 'camInput': a['hasCamInput'], 'captures': a['captures']})
            check('A-%s3 갤러리 선택 단일 버튼 보임 · "갤러리에서 사진 선택" · accept=image/* · capture 없음' % tag,
                  a['albVisible'] and a['albText'] == '갤러리에서 사진 선택' and a['albInput'] and a['albInput']['accept'] == 'image/*' and not a['albInput']['capture'],
                  {'text': a['albText'], 'input': a['albInput'], 'rect': a['albRect']})
            check('A-%s4 안내 문구 "얼굴이 잘 보이는 사진으로 갤러리에서 선택해 주세요"' % tag, '얼굴이 잘 보이는 사진으로 갤러리에서 선택해 주세요' in a['text'], a['text'][:160])
            check('A-%s5 가로 넘침 0' % tag, not a['overflowX'], a['overflowX'])
            # 파일 선택창: 갤러리 버튼 → #jgAlbInput
            try:
                async with pg.expect_file_chooser(timeout=6000) as fc_info:
                    await pg.click('#jgAlb')
                fc = await fc_info.value
                is_multi = fc.is_multiple()
                el = fc.element
                fc_id = await el.evaluate("e => e.id")
                fc_cap = await el.evaluate("e => e.hasAttribute('capture')")
                check('A-%s6 [갤러리에서 사진 선택] 클릭 → #jgAlbInput 파일 선택창(capture 없음)' % tag, fc_id == 'jgAlbInput' and not fc_cap and not is_multi, {'id': fc_id, 'capture': fc_cap, 'multiple': is_multi})
            except Exception as e:
                check('A-%s6 [갤러리에서 사진 선택] 클릭 → 파일 선택창' % tag, False, str(e)[:200])
            # 썸네일 클릭 → 같은 갤러리 입력
            try:
                async with pg.expect_file_chooser(timeout=6000) as fc_info2:
                    await pg.click('#jgUpThumb')
                fc2 = await fc_info2.value
                fc2_id = await fc2.element.evaluate("e => e.id")
                check('A-%s7 썸네일(#jgUpThumb) 클릭 → #jgAlbInput 파일 선택창' % tag, fc2_id == 'jgAlbInput', fc2_id)
            except Exception as e:
                check('A-%s7 썸네일(#jgUpThumb) 클릭 → 파일 선택창', False, str(e)[:200])
            if tag == '412':
                shot = os.path.join(OUT, 'posco-m-enroll-gallery-412-20261219.png')
                await pg.screenshot(path=shot)
                check('A-412-8 증적 스크린샷 저장', os.path.getsize(shot) > 10000, shot)
            await ctx.close()

        # ── B~D. INBOUND 히어로 (관리자 PC·모바일) ───────────────────────────
        for vw, vh, tag in [(1440, 900, 'pc'), (412, 915, '412')]:
            ctx = await browser.new_context(viewport={'width': vw, 'height': vh}, device_scale_factor=1,
                                            is_mobile=(tag == '412'), has_touch=(tag == '412'))
            pg = await ctx.new_page()
            wire_errors(pg, 'hero-' + tag)
            await pg.route(re.compile(r'^https?://'), route_handler)
            await pg.add_init_script(ADMIN_INIT)
            await pg.goto(IDX, wait_until='load')
            await pg.wait_for_timeout(3300)  # 스플래시 V2(2s) + 부트 대기
            await pg.evaluate("document.querySelector('#mapStage [data-toggle-zone=\"inbound\"]').click()")
            await pg.wait_for_timeout(900)
            m = await pg.evaluate(MEASURE_HERO_JS)
            check('B-%s1 #hotspot-inbound 열림' % tag, m['open'], m['open'])
            check('B-%s2 기본 이미지 로드 (inbound-hero-default.webp?v=202612192250 · 480×324)' % tag,
                  m['imgSrc'] == './assets/inbound-hero-default.webp?v=202612192250' and m['imgNatural'] and m['imgNatural']['complete'] and m['imgNatural']['w'] == 480 and m['imgNatural']['h'] == 324,
                  {'src': m['imgSrc'], 'nat': m['imgNatural']})
            check('B-%s3 히어로 이미지: 배경 transparent · 테두리 0 · radius 0 · shadow none · pointer-events none' % tag,
                  m['imgStyle'] and m['imgStyle']['bg'] == 'rgba(0, 0, 0, 0)' and m['imgStyle']['bgImg'] == 'none' and m['imgStyle']['border'] == '0px 0px 0px 0px' and m['imgStyle']['radius'] == '0px' and m['imgStyle']['shadow'] == 'none' and m['imgStyle']['pe'] == 'none',
                  m['imgStyle'])
            want_h = 116 if tag == 'pc' else 94
            check('B-%s4 히어로 버튼: 투명 absolute z-index 1 · 높이 %dpx · 폭 비율 유지(~%dpx)' % (tag, want_h, round(want_h * 480 / 324)),
                  m['btnStyle'] and m['btnStyle']['bg'] == 'rgba(0, 0, 0, 0)' and m['btnStyle']['border'] == '0px' and m['btnStyle']['pos'] == 'absolute' and m['btnStyle']['z'] == '1' and m['btn'] and abs(m['btn']['h'] - want_h) < 0.6 and abs(m['btn']['w'] - want_h * 480 / 324) < 3,
                  {'style': m['btnStyle'], 'rect': m['btn']})
            check('B-%s5 기존 로고 배지 숨김(INBOUND 전용) · 다른 구역 OUTBOUND 배지/헤더 그대로' % tag,
                  m['badgeDisplay'] == 'none' and m['outBadgeDisplay'] != 'none' and (not m['outHasHero']) and m['outHeadH'] is not None and m['outHeadH'] <= 60,
                  {'inbBadge': m['badgeDisplay'], 'outBadge': m['outBadgeDisplay'], 'outHasHero': m['outHasHero'], 'outHeadH': m['outHeadH']})
            check('B-%s6 하단 크림 웨이브(svg·path·그라디언트) 표시 · pointer-events none · z-index 2' % tag,
                  m['waveSvg'] and m['waveSvg']['tag'].lower() == 'svg' and m['waveSvg']['paths'] == 1 and m['waveSvg']['grad'] and m['wave'] and m['wave']['w'] > 200 and m['wave']['h'] > 20 and m['waveStyle']['pe'] == 'none' and m['waveStyle']['z'] == '2',
                  {'wave': m['wave'], 'style': m['waveStyle'], 'svg': m['waveSvg']})
            check('B-%s7 타이틀 INBOUND · 히어로와 겹치지 않음(타이틀 x ≥ 히어로 right) · 타이틀/닫기 z-index 3' % tag,
                  m['titleText'] == 'INBOUND' and m['titleGroup'] and m['btn'] and m['titleGroup']['x'] >= m['btn']['r'] - 1.5 and m['titleZ'] == '3' and m['closeZ'] == '3',
                  {'title': m['titleGroup'], 'hero': m['btn'], 'tz': m['titleZ'], 'cz': m['closeZ']})
            check('B-%s8 헤더 overflow hidden · min-height 적용' % tag,
                  m['headStyle'] and m['headStyle']['overflow'] == 'hidden' and m['head'] and m['head']['h'] >= (112 if tag == 'pc' else 92),
                  {'head': m['head'], 'style': m['headStyle']})
            check('B-%s9 클릭 요소 보호 — ✕ · #ibStackBtn · #ibCamBtn · 타이틀 위에 히어로가 올라오지 않음(elementFromPoint)' % tag,
                  m['hitClose'] and m['hitClose'].endswith('|true') and m['hitStack'] and m['hitStack'].endswith('|true') and m['hitCam'] and m['hitCam'].endswith('|true') and m['hitTitle'] and m['hitTitle'].endswith('|true') and m['heroHit'] and m['heroHit']['inside'],
                  {'close': m['hitClose'], 'stack': m['hitStack'], 'cam': m['hitCam'], 'title': m['hitTitle'], 'hero': m['heroHit']})
            check('B-%s10 파일 입력: accept=image/* · capture 없음 · display none' % tag,
                  m['inp'] and m['inp']['accept'] == 'image/*' and not m['inp']['capture'] and m['inp']['display'] == 'none', m['inp'])

            shot = os.path.join(OUT, 'posco-m-inbound-hero-dog-%s-20261219.png' % tag)
            await pg.screenshot(path=shot)
            check('B-%s11 증적 스크린샷 저장(기본 두 강아지)' % tag, os.path.getsize(shot) > 10000, shot)

            # C. 히어로 클릭 → file chooser → 샘플 업로드 → 즉시 교체 + 저장
            try:
                hb = m['btn']
                async with pg.expect_file_chooser(timeout=6000) as fc_info:
                    await pg.mouse.click(hb['x'] + hb['w'] / 2, hb['y'] + hb['h'] * 0.55)
                fc = await fc_info.value
                fc_id = await fc.element.evaluate("e => e.id")
                await fc.set_files(SAMPLE)
                await pg.wait_for_timeout(1200)
                up = await pg.evaluate("""() => {
                  const img = document.querySelector('#hotspot-inbound .inb-hero-cat');
                  return {src: img.getAttribute('src'), nw: img.naturalWidth, nh: img.naturalHeight, complete: img.complete,
                          ls: (()=>{try{return localStorage.getItem('jisu-inbound-hero-photo-v1');}catch(e){return null;}})(),
                          open: document.getElementById('hotspot-inbound').classList.contains('is-open')};
                }""")
                check('C-%s1 히어로 자리 클릭 → #inbHeroFileInput 파일 선택창' % tag, fc_id == 'inbHeroFileInput', fc_id)
                check('C-%s2 샘플 선택 → 즉시 img.src 교체(data:image) · 최대 480px 리사이즈(640×360 → 480×270)' % tag,
                      up['src'] and up['src'].startswith('data:image/') and up['complete'] and up['nw'] == 480 and up['nh'] == 270,
                      {'nw': up['nw'], 'nh': up['nh'], 'prefix': (up['src'] or '')[:30]})
                check('C-%s3 localStorage[jisu-inbound-hero-photo-v1] 저장 · 카드 열림 유지' % tag,
                      up['ls'] and up['ls'] == up['src'] and len(up['ls']) > 1000 and up['open'], {'lsLen': len(up['ls'] or ''), 'same': up['ls'] == up['src'], 'open': up['open']})
                if tag == '412':
                    shot2 = os.path.join(OUT, 'posco-m-inbound-hero-replaced-412-20261219.png')
                    await pg.screenshot(path=shot2)
                # 새로고침 후 유지
                await pg.reload(wait_until='load')
                await pg.wait_for_timeout(3300)
                await pg.evaluate("document.querySelector('#mapStage [data-toggle-zone=\"inbound\"]').click()")
                await pg.wait_for_timeout(800)
                m2 = await pg.evaluate(MEASURE_HERO_JS)
                check('C-%s4 새로고침 후에도 선택한 히어로 사진 유지' % tag,
                      m2['imgSrc'] and m2['imgSrc'].startswith('data:image/') and m2['imgSrc'] == up['ls'] and m2['imgNatural'] and m2['imgNatural']['w'] == 480 and m2['imgNatural']['h'] == 270,
                      {'src': (m2['imgSrc'] or '')[:30], 'nat': m2['imgNatural']})
                # 저장값 비우고 새로고침 → 기본 이미지 복귀
                await pg.evaluate("localStorage.removeItem('jisu-inbound-hero-photo-v1')")
                await pg.reload(wait_until='load')
                await pg.wait_for_timeout(3300)
                await pg.evaluate("document.querySelector('#mapStage [data-toggle-zone=\"inbound\"]').click()")
                await pg.wait_for_timeout(800)
                m3 = await pg.evaluate(MEASURE_HERO_JS)
                check('C-%s5 저장값 삭제 후 새로고침 → 기본 두 강아지 이미지 복귀' % tag,
                      m3['imgSrc'] == './assets/inbound-hero-default.webp?v=202612192250' and m3['imgNatural'] and m3['imgNatural']['w'] == 480 and m3['imgNatural']['h'] == 324,
                      {'src': m3['imgSrc'], 'nat': m3['imgNatural']})
                # D. ✕ 실제 클릭으로 닫힘 · 다른 구역(OUTBOUND) 열림 정상
                await pg.click('#hotspot-inbound .enscape-close-x')
                await pg.wait_for_timeout(500)
                closed = await pg.evaluate("document.getElementById('hotspot-inbound').classList.contains('is-open')")
                check('D-%s1 ✕ 닫기 버튼 클릭 → INBOUND 카드 닫힘' % tag, closed is False, closed)
                await pg.evaluate("document.querySelector('#mapStage [data-toggle-zone=\"outbound\"]').click()")
                await pg.wait_for_timeout(700)
                m4 = await pg.evaluate(MEASURE_HERO_JS)
                check('D-%s2 다른 구역(OUTBOUND) 클릭 → 정상 열림 · 로고 배지 표시 유지 · 히어로 없음' % tag,
                      m4['outOpen'] and m4['outBadgeDisplay'] != 'none' and not m4['outHasHero'], {'open': m4['outOpen'], 'badge': m4['outBadgeDisplay'], 'hasHero': m4['outHasHero']})
            except Exception as e:
                check('C-%s 예외 없이 히어로 갤러리 교체·새로고침 유지 검증' % tag, False, str(e)[:300])
            await ctx.close()

        await browser.close()

    check('E-1 pageerror 0', len([e for e in errors if 'pageerror' in e]) == 0, [e for e in errors if 'pageerror' in e])
    check('E-2 콘솔 error 0 (차단 외부 리소스 제외)', len([e for e in errors if 'console' in e]) == 0, [e for e in errors if 'console' in e])

    dbpush = [a for a in attempted if re.search(r'firebaseio\.com|firebasedatabase\.app|ntfy\.sh|/api/push', a['u'], re.I)]
    writes = [a for a in dbpush if a['m'].upper() not in ('GET', 'HEAD')]
    check('E-3 운영 DB 쓰기·푸시·ntfy 발신 0 (차단 전 시도 기준)', len(writes) == 0, writes[:5])
    check('E-4 그 밖의 외부 요청도 모두 읽기(GET)', all(a['m'].upper() in ('GET', 'HEAD') for a in attempted), {'total': len(attempted), 'dbRead': len(dbpush), 'methods': sorted(set(a['m'] for a in attempted))})

    total = len(RESULT)
    ok = len([r for r in RESULT if r['ok']])
    print('\nTOTAL %d / PASS %d / FAIL %d' % (total, ok, total - ok))
    print('blocked-resource (차단 외부) %d건, attempted %d건' % (len(blocked), len(attempted)))
    out = {'mode': 'live' if LIVE_MODE else 'local', 'url': IDX, 'total': total, 'passed': ok, 'failed': total - ok,
           'results': RESULT, 'errors': errors, 'blocked': blocked[:30], 'attempted': attempted[:40]}
    with open(os.path.join(OUT, 'posco-m-inbound-hero-qa-20261219%s.json' % ('-live' if LIVE_MODE else '')), 'w', encoding='utf-8') as f:
        json.dump(out, f, ensure_ascii=False, indent=1)
    sys.exit(0 if ok == total else 1)


if __name__ == '__main__':
    asyncio.run(main())
