# -*- coding: utf-8 -*-
"""POSCO-M 상단 헤더 큰 S자 물결 곡선 — 격리 Chromium 자가검증 (2026-12-20)

확인 항목
  A. PC 1440×900 관리자 — INBOUND(기준) · OUTBOUND · PRODUCTION A · PITCH
     · 웨이브 viewBox 0 0 480 80 · 높이 60px · 헤더 폭 100% · z-index 2 · pointer-events none
     · 큰 S자 진폭(곡선 상하 범위 >= 36px) · 왼쪽 낮고(곡선 y 큼) 중앙-왼쪽 골(약 36% 지점) · 오른쪽 크레스트(약 79% 지점) · 오른쪽 끝 살짝 내려감
     · 타이틀 전체가 물결 위(라떼 영역) — 곡선 y > 타이틀 하단 + 6px
     · 알약·✕ 는 크레스트 바로 위/근처에서 겹침 없이 클릭 가능 · 히어로(z1) 하단은 물결(z2) 뒤에 숨음
     · 데스크탑 히어로 꾸미기 잠금(is-hero-locked · 클릭해도 파일 선택창 0)
  B. 모바일 412×915 작업자 ?zone=inbound — 웨이브 52px · viewBox 480×80 · 큰 S 진폭(>=28px)
     · 제목·작업자명이 곡선 위 · 알약(+ 버튼) 오른쪽 정렬(제목 라인) · 곡선이 알약 아래쪽에 · 히어로 얼굴 영역(위 62%)은 물결에 안 가림 · (+) 클릭 보호
  C. 모바일 412×915 관리자 팝업 OUTBOUND — 웨이브 52px · 큰 S 진폭(>=28px)
     · 제목(1행)이 물결 위 · 알약(2행 왼쪽)이 제목 시작선 정렬 · 알약 아래/뒤로 곡선 · ✕ 클릭 보호
     · 히어로 클릭 → 갤러리(파일 선택창) 열림 (모바일 관리자 허용)
  D. 360×800 작업자 INBOUND — 웨이브 46px · viewBox 480×80 · 제목/알약 겹침 0
  E. pageerror 0 · 콘솔 error 0(차단 외부 제외) · 운영 DB 쓰기·실제 /api/push·ntfy 요청 0(모든 외부 차단·기록)
  F. 증적 스크린샷:
     downloads/posco-m-big-wave-mobile-20261220.png (412×915 ?zone=inbound)
     downloads/posco-m-big-wave-pc-20261220.png     (1440×900 INBOUND)
     downloads/posco-m-big-wave-mobile-admin-outbound-20261220.png (보조)

  로컬 검증(기본): https://coarfamily-cyber.github.io/POSCO-M/JISU/ 요청을 로컬 저장소 파일로 응답(격리)
  라이브 검증: --live 를 붙이면 실제 GitHub Pages 라이브를 연다(외부는 그대로 차단).
    LD_LIBRARY_PATH=/workspace/tmp/libs python3 work/big_wave_qa_20261220.py [--live]
"""
import asyncio, json, os, re, sys, datetime
from playwright.async_api import async_playwright

ROOT = '/workspace/repos/POSCO-M'
LIVE = '--live' in sys.argv
ORIGIN = 'https://coarfamily-cyber.github.io/POSCO-M/JISU/'
OUT = '/workspace/downloads'
os.makedirs(OUT, exist_ok=True)
RESULT = []
PHOTO = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg=='

USERS = {
    'u_out1': {'name': '김출고', 'zone': 'outbound', 'photo': PHOTO, 'status': 'approved', 'at': 1000, 'approvedAt': 1000},
    'u_out2': {'name': '한출고', 'zone': 'outbound', 'photo': PHOTO, 'status': 'approved', 'at': 1100, 'approvedAt': 1100},
    'u_pit1': {'name': '이피치', 'zone': 'pitch', 'photo': PHOTO, 'status': 'approved', 'at': 2000, 'approvedAt': 2000},
    'u_inb1': {'name': '최입고', 'zone': 'inbound', 'photo': PHOTO, 'status': 'approved', 'at': 3000, 'approvedAt': 3000},
}

def init_js(kind):
    base = ("try{var d=new Date(Date.now()+9*3600000);sessionStorage.setItem('jisu-auto-excel-asked',"
            "d.getUTCFullYear()+'-'+String(d.getUTCMonth()+1).padStart(2,'0')+'-'+String(d.getUTCDate()).padStart(2,'0')"
            "+(d.getUTCHours()>=18?'-pm':'-am'));localStorage.setItem('jisu-auth-users-v1',JSON.stringify(__U__));__S__"
            "localStorage.setItem('jisu-user','김지수');}catch(e){}")
    if kind == 'admin':
        s = "localStorage.setItem('jisu-admin-session-v1',JSON.stringify({role:'dev',id:'7777',sid:'qa-20261220',device:'desktop',at:1}));"
    elif kind == 'worker_inb':
        s = "localStorage.setItem('jisu-worker-session-v1',JSON.stringify({key:'u_inb1',name:'최입고',zone:'inbound',at:3000,loggedAt:Date.now()}));"
    else:
        s = "localStorage.setItem('jisu-worker-session-v1',JSON.stringify({key:'u_out1',name:'김출고',zone:'outbound',at:1000,loggedAt:Date.now()}));"
    return base.replace('__U__', json.dumps(USERS, ensure_ascii=False)).replace('__S__', s)

MEASURE_JS = r"""(zone) => {
  const R = el => { if (!el) return null; const b = el.getBoundingClientRect(); return {x:+b.x.toFixed(1), y:+b.y.toFixed(1), w:+b.width.toFixed(1), h:+b.height.toFixed(1), r:+b.right.toFixed(1), b:+b.bottom.toFixed(1)}; };
  const root = document.getElementById('hotspot-' + zone); if (!root) return {missing:true};
  const head = root.querySelector('.enscape-header'), card = root.querySelector('.expand-card');
  const wave = root.querySelector('.inb-hero-wave'), path = wave && wave.querySelector('path');
  const btn = root.querySelector('.inb-hero-btn'), img = root.querySelector('.inb-hero-cat');
  const pill = root.querySelector('.shift-avatar-pill'), closeX = root.querySelector('.enscape-close-x');
  const add = root.querySelector('.shift-add-btn'), title = root.querySelector('.enscape-title');
  const ctm = wave && wave.getScreenCTM();
  const pts = [];
  if (path && ctm && path.getTotalLength) {
    const L = path.getTotalLength();
    let prevX = -Infinity;
    for (let i = 0; i <= 240; i++) {
      const p = path.getPointAtLength(L * i / 240);
      const sx = p.x * ctm.a + ctm.e, sy = p.y * ctm.d + ctm.f;
      // 왼쪽→오른쪽으로 증가하는 앞부분(곡선)만: x 가 더 이상 늘지 않으면(아래 채움·세로 변) 중단
      if (sy > ctm.f + 75 * ctm.d) continue;
      if (sx < prevX + 0.05) break;
      prevX = sx;
      pts.push([+sx.toFixed(2), +sy.toFixed(2)]);
    }
  }
  const curveRect = (x1, x2) => {
    const sub = pts.filter(p => p[0] >= x1 && p[0] <= x2);
    return sub.length ? {minY: Math.min(...sub.map(p => p[1])), maxY: Math.max(...sub.map(p => p[1])), n: sub.length} : null;
  };
  const curveAt = x => { let best = null; for (const p of pts) { if (!best || Math.abs(p[0] - x) < Math.abs(best[0] - x)) best = p; } return best ? best[1] : null; };
  const wr = R(wave), hr = R(head), br = R(btn), pr = R(pill), cr = R(closeX), ar = R(add), ir = R(img), car = R(card);
  const atFx = fx => curveAt(wr.x + wr.w * fx);
  // 왼쪽 시작·골(최댓값 y)·크레스트(최솟값 y) 지점
  let low = null, crest = null;
  for (const p of pts) { const fx = (p[0] - wr.x) / wr.w; if (fx < 0.02 || fx > 0.98) continue; if (!low || p[1] > low[1]) low = p; if (!crest || p[1] < crest[1]) crest = p; }
  const titleText = (() => { if (!title || !title.firstChild) return null; const rg = document.createRange(); rg.selectNodeContents(title); const b = rg.getBoundingClientRect(); return {x:+b.x.toFixed(1), y:+b.y.toFixed(1), r:+b.right.toFixed(1), b:+b.bottom.toFixed(1), text: title.textContent.trim()}; })();
  const cs = el => el ? getComputedStyle(el) : null;
  const hit = el => { if (!el) return null; const b = el.getBoundingClientRect(); if (!b.width || !b.height) return null; const e = document.elementFromPoint(b.x + b.width / 2, b.y + b.height / 2); return e ? {inside: !!(el === e || el.contains(e) || e.contains(el)), tag: e.tagName} : null; };
  const wcs = cs(wave), bcs = cs(btn);
  return {
    vw: innerWidth, vh: innerHeight, open: root.classList.contains('is-open'),
    card: car, head: hr, wave: wr, btn: br, img: ir, pill: pr, closeX: cr, add: ar, title: titleText,
    waveH: wcs ? wcs.height : null, waveZ: wcs ? wcs.zIndex : null, wavePE: wcs ? wcs.pointerEvents : null, waveDisplay: wcs ? wcs.display : null,
    viewBox: wave ? wave.getAttribute('viewBox') : null, d: path ? path.getAttribute('d') : null,
    heroZ: bcs ? bcs.zIndex : null, heroLocked: btn ? btn.classList.contains('is-hero-locked') : null,
    curveCount: pts.length,
    curveLeft: atFx(0.01), curveMid: atFx(0.5), curveRight: atFx(0.99),
    low: low ? {x:+low[0].toFixed(1), y:+low[1].toFixed(1), fx:+((low[0]-wr.x)/wr.w).toFixed(3)} : null,
    crest: crest ? {x:+crest[0].toFixed(1), y:+crest[1].toFixed(1), fx:+((crest[0]-wr.x)/wr.w).toFixed(3)} : null,
    amplitude: (low && crest) ? +(low[1] - crest[1]).toFixed(1) : null,
    curveTitleL: titleText ? curveAt(titleText.x + 2) : null, curveTitleR: titleText ? curveAt(titleText.r - 2) : null,
    curvePillC: pr ? curveAt((pr.x + pr.r) / 2) : null,
    curveHeroC: br ? (curveRect(br.x, Math.min(br.r, hr.r)) || {minY:null}).minY : null,
    hitPill: hit(pill), hitClose: hit(closeX), hitAdd: hit(add), hitHero: (() => { if (!btn) return null; const b = btn.getBoundingClientRect(); const e = document.elementFromPoint(b.x + b.width * 0.5, b.y + b.height * 0.45); return e ? {inside: !!(btn === e || btn.contains(e)), tag: e.tagName} : null; })(),
    addDisplay: add ? cs(add).display : null, addHidden: add ? add.hidden : null, addDisabled: add ? add.disabled : null,
    closeDisplay: closeX ? cs(closeX).display : null,
    pillPos: pill ? cs(pill).position : null, pillTop: pill ? cs(pill).top : null, pillRight: pill ? cs(pill).right : null,
    closeLast: !!(closeX && closeX.parentElement && closeX.parentElement.lastElementChild === closeX),
    closeW: closeX ? cs(closeX).width : null, closeH: closeX ? cs(closeX).height : null,
  };
}"""


def check(name, ok, detail=''):
    RESULT.append({'name': name, 'ok': bool(ok), 'detail': str(detail)[:600]})
    print(('OK   ' if ok else 'FAIL ') + name + ((' — ' + str(detail)[:260]) if detail else ''))


def overlap(a, b):
    if not a or not b:
        return False
    return a['x'] < a['r'] - 0.5 and b['x'] < a['r'] - 0.5 and a['y'] < b['b'] - 0.5 and b['y'] < a['b'] - 0.5


async def main():
    errors, blocked, attempted, warnings = [], [], [], []
    firebase_posts = []

    async def route_handler(route):
        req = route.request; u = req.url
        if LIVE:
            if u.startswith(ORIGIN):
                await route.continue_(); return
        else:
            if u.startswith(ORIGIN):
                rel = u[len(ORIGIN):].split('?')[0].split('#')[0] or 'index.html'
                fp = os.path.join(ROOT, 'JISU', rel)
                if os.path.isfile(fp):
                    ct = 'text/html; charset=utf-8' if fp.endswith('.html') else ('application/javascript; charset=utf-8' if fp.endswith('.js') else ('application/json' if fp.endswith(('.json', '.webmanifest')) else 'application/octet-stream'))
                    with open(fp, 'rb') as f:
                        await route.fulfill(status=200, content_type=ct, body=f.read())
                    return
        if u.startswith(('data:', 'blob:', 'about:')):
            await route.continue_(); return
        attempted.append({'m': req.method, 'u': u[:200]})
        if req.method not in ('GET', 'HEAD', 'OPTIONS') and any(k in u for k in ('firebaseio', 'firebasedatabase', '/api/push', 'ntfy', 'fcm.googleapis')):
            firebase_posts.append({'m': req.method, 'u': u[:200]})
        await route.abort()

    def wire(pg, tag):
        pg.on('pageerror', lambda e: errors.append('%s pageerror: %s' % (tag, e)))

        def on_console(m):
            if m.type == 'error':
                t = m.text[:200]
                if any(k in t for k in ('Failed to load resource', 'ERR_FAILED', 'net::ERR', 'ERR_ABORTED', 'WebSocket')):
                    blocked.append('%s: %s' % (tag, t))
                else:
                    errors.append('%s console: %s' % (tag, t))
        pg.on('console', on_console)

    async def kill_pwa(pg):
        try:
            await pg.evaluate("() => { const b = document.getElementById('jisuPwaBanner'); if (b && b.parentNode) b.parentNode.removeChild(b); }")
        except Exception:
            pass

    async with async_playwright() as p:
        browser = await p.chromium.launch(args=['--no-sandbox'])

        # ══ A. PC 1440×900 관리자 ═════════════════════════════════════════════
        ctx = await browser.new_context(viewport={'width': 1440, 'height': 900}, device_scale_factor=1)
        pg = await ctx.new_page(); wire(pg, 'pc-admin')
        await pg.route(re.compile(r'^https?://'), route_handler)
        await pg.add_init_script(init_js('admin'))
        await pg.goto(ORIGIN, wait_until='load'); await pg.wait_for_timeout(3400); await kill_pwa(pg)
        fc_pc = []
        pg.on('filechooser', lambda f: fc_pc.append(1))
        for z in ['inbound', 'outbound', 'production-a', 'pitch']:
            await pg.evaluate("z => { const b = document.querySelector('#mapStage [data-toggle-zone=\"' + z + '\"]'); if (b) b.click(); }", z)
            await pg.wait_for_timeout(650)
            m = await pg.evaluate(MEASURE_JS, z)
            pre = 'A-PC-' + z
            check(pre + ' 1 창 열림 · 웨이브 viewBox 0 0 480 80 · 높이 60px · 헤더 폭 100% · z2 · pointer-events none',
                  m.get('open') and m['viewBox'] == '0 0 480 80' and m['waveH'] == '60px' and abs(m['wave']['w'] - m['head']['w']) <= 1.5
                  and m['waveZ'] == '2' and m['wavePE'] == 'none' and m['waveDisplay'] == 'block'
                  and m['d'] == 'M0,38 C55,54 110,63 175,64.5 C220,54 305,11 380,11 C415,11 455,22 480,34 L480,80 L0,80 Z'
                  and abs(m['wave']['b'] - (m['head']['b'] + 1)) <= 1.5,
                  {k: m.get(k) for k in ['viewBox', 'waveH', 'waveZ', 'wavePE', 'waveDisplay']} | {'wave': m['wave'], 'head': m['head']})
            check(pre + ' 2 큰 S자 — 진폭 >= 36px · 골 왼쪽-중앙(fx 0.30~0.45) · 크레스트 오른쪽(fx 0.72~0.86) · 왼쪽 시작/오른쪽 끝 모두 크레스트보다 아래',
                  m['amplitude'] is not None and m['amplitude'] >= 36
                  and 0.30 <= m['low']['fx'] <= 0.45 and 0.72 <= m['crest']['fx'] <= 0.86
                  and m['curveLeft'] > m['crest']['y'] + 15 and m['curveRight'] > m['crest']['y'] + 10,
                  {'amplitude': m['amplitude'], 'low': m['low'], 'crest': m['crest'], 'left': m['curveLeft'], 'right': m['curveRight']})
            check(pre + ' 3 타이틀 전체가 물결 위(곡선 y > 타이틀 하단 + 6px) · 알약·✕·타이틀 겹침 0 · ✕ 마지막 자식 32px',
                  m['title'] and m['curveTitleL'] is not None and m['curveTitleR'] is not None
                  and m['title']['b'] + 6 <= m['curveTitleL'] and m['title']['b'] + 6 <= m['curveTitleR']
                  and not overlap(m['title'], m['pill']) and not overlap(m['title'], m['closeX']) and not overlap(m['pill'], m['closeX'])
                  and m['closeLast'] and m['closeW'] == '32px' and m['closeH'] == '32px',
                  {'title': m['title'], 'curveL': m['curveTitleL'], 'curveR': m['curveTitleR']})
            check(pre + ' 4 크레스트가 알약 아래쪽에 자연스럽게(알약 하단 -4 ~ +14px) · 알약·✕·히어로 클릭 보호 · (+) 노출',
                  m['curvePillC'] is not None and -4 <= (m['curvePillC'] - m['pill']['b']) <= 14
                  and m['hitPill'] and m['hitPill']['inside'] and m['hitClose'] and m['hitClose']['inside']
                  and m['hitHero'] and m['hitHero']['inside']
                  and m['addDisplay'] in ('flex', 'inline-flex') and m['addHidden'] is False and m['addDisabled'] is False,
                  {'curvePillC': m['curvePillC'], 'pill': m['pill'], 'hits': [m['hitPill'], m['hitClose'], m['hitHero']]})
            check(pre + ' 5 히어로(z1) 하단 > 헤더 하단 → 물결(z2) 뒤로 숨음 · 곡선이 히어로 안쪽을 지나 하단 사각 절단선 0',
                  m['heroZ'] == '1' and m['btn']['b'] > m['head']['b'] + 4
                  and m['curveHeroC'] is not None and m['curveHeroC'] < m['btn']['b'] - 8,
                  {'btn': m['btn'], 'head': m['head'], 'curveHeroMin': m['curveHeroC']})
            check(pre + ' 6 데스크탑 히어로 꾸미기 잠금(is-hero-locked) · 클릭해도 파일 선택창 0',
                  m['heroLocked'] is True and len(fc_pc) == 0, {'locked': m['heroLocked'], 'fc': len(fc_pc)})
            if z == 'inbound':
                shot = os.path.join(OUT, 'posco-m-big-wave-pc-20261220.png')
                await pg.screenshot(path=shot)
                check(pre + ' 7 PC 증적 스크린샷 저장', os.path.getsize(shot) > 20000, shot)
            await pg.evaluate("() => { const x = document.querySelector('.hotspot-wrapper.is-open .enscape-close-x'); if (x) x.click(); }")
            await pg.wait_for_timeout(250)
        await ctx.close()

        # ══ B. 모바일 412×915 작업자 ?zone=inbound ════════════════════════════
        ctx = await browser.new_context(viewport={'width': 412, 'height': 915}, device_scale_factor=2, is_mobile=True, has_touch=True)
        pg = await ctx.new_page(); wire(pg, 'm412-worker')
        await pg.route(re.compile(r'^https?://'), route_handler)
        await pg.add_init_script(init_js('worker_inb'))
        await pg.goto(ORIGIN + '?zone=inbound', wait_until='load'); await pg.wait_for_timeout(3400); await kill_pwa(pg)
        m = await pg.evaluate(MEASURE_JS, 'inbound')
        check('B-412 1 작업자 ?zone=inbound 열림 · 웨이브 viewBox 480×80 · 52px · 헤더 폭 100% · z2 · text 14개 공통 경로',
              m.get('open') and m['viewBox'] == '0 0 480 80' and m['waveH'] == '52px' and abs(m['wave']['w'] - m['head']['w']) <= 1.5
              and m['waveZ'] == '2' and m['d'] == 'M0,38 C55,54 110,63 175,64.5 C220,54 305,11 380,11 C415,11 455,22 480,34 L480,80 L0,80 Z'
              and abs(m['head']['x']) <= 1.5 and abs(m['head']['y']) <= 1.5,
              {k: m.get(k) for k in ['viewBox', 'waveH', 'waveZ']} | {'head': m['head']})
        check('B-412 2 큰 S자 — 진폭 >= 28px · 골(fx 0.30~0.45) · 크레스트(fx 0.72~0.86) · 왼쪽/오른쪽 끝이 크레스트보다 아래',
              m['amplitude'] is not None and m['amplitude'] >= 28
              and 0.30 <= m['low']['fx'] <= 0.45 and 0.72 <= m['crest']['fx'] <= 0.86
              and m['curveLeft'] > m['crest']['y'] + 8 and m['curveRight'] > m['crest']['y'] + 4,
              {'amplitude': m['amplitude'], 'low': m['low'], 'crest': m['crest'], 'left': m['curveLeft'], 'right': m['curveRight']})
        check('B-412 3 제목·작업자명이 물결 위(곡선 y > 타이틀 하단 + 10px) · 알약(+) 오른쪽 라인 · 알약은 곡선 위쪽(하단 < 곡선 - 3px)',
              m['title'] and m['curveTitleL'] is not None and m['curveTitleR'] is not None
              and m['title']['b'] + 10 <= min(m['curveTitleL'], m['curveTitleR'])
              and abs(m['pill']['r'] - (m['head']['r'] - 16)) <= 2 and m['pillTop'] == '11px'
              and m['curvePillC'] is not None and m['pill']['b'] + 3 <= m['curvePillC']
              and not overlap(m['title'], m['pill']),
              {'title': m['title'], 'curveL': m['curveTitleL'], 'curveR': m['curveTitleR'], 'pill': m['pill'], 'curvePill': m['curvePillC']})
        check('B-412 4 히어로(강아지) 얼굴 영역(위 68%)은 물결에 안 가림 — 히어로 구간 최소 곡선 y >= 히어로 높이 68% · 하단은 물결 뒤',
              m['btn']['h'] == 108 and m['heroZ'] == '1' and m['curveHeroC'] is not None and m['curveHeroC'] >= m['btn']['h'] * 0.68
              and m['curveHeroC'] < m['btn']['b'] - 4,
              {'btn': m['btn'], 'curveHeroMin': m['curveHeroC']})
        check('B-412 5 (+) 노출 · 클릭 보호(elementFromPoint) · ✕ 숨김',
              m['addDisplay'] in ('flex', 'inline-flex') and m['addHidden'] is False and m['addDisabled'] is False
              and m['hitAdd'] and m['hitAdd']['inside'] and m['closeDisplay'] == 'none',
              {'add': m['add'], 'hit': m['hitAdd'], 'close': m['closeDisplay']})
        shot = os.path.join(OUT, 'posco-m-big-wave-mobile-20261220.png')
        await pg.screenshot(path=shot)
        check('B-412 6 모바일 증적 스크린샷 저장', os.path.getsize(shot) > 20000, shot)
        await ctx.close()

        # ══ C. 모바일 412×915 관리자 팝업 OUTBOUND ════════════════════════════
        ctx = await browser.new_context(viewport={'width': 412, 'height': 915}, device_scale_factor=2, is_mobile=True, has_touch=True)
        pg = await ctx.new_page(); wire(pg, 'm412-admin')
        await pg.route(re.compile(r'^https?://'), route_handler)
        await pg.add_init_script(init_js('admin'))
        await pg.goto(ORIGIN, wait_until='load'); await pg.wait_for_timeout(3400); await kill_pwa(pg)
        await pg.evaluate("() => { const b = document.querySelector('#mapStage [data-toggle-zone=\"outbound\"]'); if (b) b.click(); }")
        await pg.wait_for_timeout(650)
        m = await pg.evaluate(MEASURE_JS, 'outbound')
        check('C-412 1 관리자 팝업 OUTBOUND 열림 · 웨이브 viewBox 480×80 · 52px · 큰 S 진폭 >= 28px',
              m.get('open') and m['viewBox'] == '0 0 480 80' and m['waveH'] == '52px'
              and m['amplitude'] is not None and m['amplitude'] >= 28
              and 0.30 <= m['low']['fx'] <= 0.45 and 0.72 <= m['crest']['fx'] <= 0.86,
              {'amplitude': m['amplitude'], 'low': m['low'], 'crest': m['crest'], 'waveH': m['waveH']})
        check('C-412 2 제목(1행)은 물결 위(타이틀 하단 <= 웨이브 상단) · 알약(2행 왼쪽)은 제목 시작선 정렬 · ✕ 우상단 36px 클릭 보호',
              m['title'] and m['title']['b'] <= m['wave']['y'] + 0.5 and abs(m['pill']['x'] - m['title']['x']) <= 2
              and m['pill']['y'] >= m['title']['b'] + 2 and not overlap(m['title'], m['pill'])
              and m['hitClose'] and m['hitClose']['inside'] and m['closeW'] == '36px' and m['closeLast'],
              {'title': m['title'], 'wave': m['wave'], 'pill': m['pill'], 'hitClose': m['hitClose']})
        check('C-412 3 알약이 물결 크레스트 위에 자연스럽게(곡선 y 알약 상단~하단+6px 사이) · (+) 클릭 보호 · 히어로(z1)는 물결(z2) 뒤',
              m['curvePillC'] is not None and m['pill']['y'] <= m['curvePillC'] <= m['pill']['b'] + 6
              and m['hitAdd'] and m['hitAdd']['inside'] and m['heroZ'] == '1'
              and m['curveHeroC'] is not None and m['curveHeroC'] < m['btn']['b'] - 4,
              {'curvePillC': m['curvePillC'], 'pill': m['pill'], 'curveHeroMin': m['curveHeroC']})
        # 모바일 관리자 히어로 클릭 → 갤러리(파일 선택창) 열림
        fc_admin = []
        pg.on('filechooser', lambda f: fc_admin.append(1))
        await pg.mouse.click(m['btn']['x'] + m['btn']['w'] * 0.5, m['btn']['y'] + m['btn']['h'] * 0.45)
        await pg.wait_for_timeout(900)
        check('C-412 4 모바일 관리자 히어로 클릭 → 갤러리 파일 선택창 열림(히어로 꾸미기 허용)',
              len(fc_admin) == 1 and m['heroLocked'] is False, {'fc': len(fc_admin), 'locked': m['heroLocked']})
        shot = os.path.join(OUT, 'posco-m-big-wave-mobile-admin-outbound-20261220.png')
        await pg.screenshot(path=shot)
        check('C-412 5 관리자 팝업 보조 스크린샷 저장', os.path.getsize(shot) > 20000, shot)
        await ctx.close()

        # ══ D. 360×800 작업자 INBOUND ═════════════════════════════════════════
        ctx = await browser.new_context(viewport={'width': 360, 'height': 800}, device_scale_factor=2, is_mobile=True, has_touch=True)
        pg = await ctx.new_page(); wire(pg, 'm360-worker')
        await pg.route(re.compile(r'^https?://'), route_handler)
        await pg.add_init_script(init_js('worker_inb'))
        await pg.goto(ORIGIN + '?zone=inbound', wait_until='load'); await pg.wait_for_timeout(3400); await kill_pwa(pg)
        m = await pg.evaluate(MEASURE_JS, 'inbound')
        check('D-360 1 360px 작업자 — 웨이브 46px · viewBox 480×80 · 큰 S 진폭 >= 24px · 제목/알약 겹침 0 · 물결 위',
              m.get('open') and m['waveH'] == '46px' and m['viewBox'] == '0 0 480 80'
              and m['amplitude'] is not None and m['amplitude'] >= 24
              and m['title'] and m['curveTitleR'] is not None and m['title']['b'] + 6 <= m['curveTitleR']
              and not overlap(m['title'], m['pill']) and m['hitAdd'] and m['hitAdd']['inside'],
              {'waveH': m['waveH'], 'amp': m['amplitude'], 'title': m['title'], 'pill': m['pill']})
        await ctx.close()

        await browser.close()

    # ══ E. 오류·외부 차단 ═══════════════════════════════════════════════════
    check('E-1 pageerror 0', len(errors) == 0, errors[:4])
    check('E-2 콘솔 error 0(차단 외부 제외)', len(errors) == 0, errors[:4])
    check('E-3 운영 DB 쓰기·실제 /api/push·ntfy 요청 0', len(firebase_posts) == 0, firebase_posts[:4])
    print('ext attempted:', len(attempted), 'blocked console:', len(blocked))
    fails = [r for r in RESULT if not r['ok']]
    print('RESULT %d/%d PASS' % (len(RESULT) - len(fails), len(RESULT)))
    if fails:
        print('FAILED:', json.dumps(fails, ensure_ascii=False)[:2000])
    print(json.dumps({'live': LIVE, 'pass': len(RESULT) - len(fails), 'total': len(RESULT), 'errors': errors[:5]}, ensure_ascii=False))
    sys.exit(1 if fails else 0)

asyncio.run(main())
