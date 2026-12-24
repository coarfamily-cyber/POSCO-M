# -*- coding: utf-8 -*-
"""TBM 크림 테마 + TBM 보완 — 격리 Chromium QA (2026-12-24)

  실행: LD_LIBRARY_PATH=/workspace/tmp/libs python3 tests/tbm-cream-20261224-qa.py
  · 로컬 JISU/index.html 을 ORIGIN 으로 가상 서빙, 그 외 모든 외부 요청은 abort(운영 DB·푸시 0건)
  · PC 1440×900 · 모바일 412×915(터치) · 주간/야간(html.ib-night-glow + data-shift=night)
  · 확인: 크림 토큰 실측 · 야간 흰 글씨 누수 0 · #DEFF3B 저장 버튼(상단/하단) · 412 overflow 0 ·
          서명 패드 되돌리기(잉크 픽셀 0 복귀) · A4 인쇄 흰 종이 · pageerror 0 · 외부 요청 0
"""
import asyncio, os, re, sys, json
from playwright.async_api import async_playwright

ROOT = '/workspace/repos/POSCO-M'
ORIGIN = 'https://coarfamily-cyber.github.io/POSCO-M/JISU/'
OUT = '/workspace/downloads'
os.makedirs(OUT, exist_ok=True)
RESULT = []

def check(name, ok, detail=''):
    RESULT.append({'name': name, 'ok': bool(ok), 'detail': str(detail)[:800]})
    print(('OK   ' if ok else 'FAIL ') + name + ((' — ' + str(detail)[:220]) if detail else ''))

def init_admin():
    return ("try{"
            "var d=new Date(Date.now()+9*3600000);"
            "sessionStorage.setItem('jisu-auto-excel-asked',d.getUTCFullYear()+'-'+String(d.getUTCMonth()+1).padStart(2,'0')+'-'+String(d.getUTCDate()).padStart(2,'0')+(d.getUTCHours()>=18?'-pm':'-am'));"
            "localStorage.setItem('jisu-admin-session-v1',JSON.stringify({role:'dev',id:'7777',sid:'qa-tbm-cream',device:'desktop',at:1}));"
            "localStorage.setItem('jisu-user','김지수');"
            "localStorage.removeItem('jisu-chief-key');"
            "}catch(e){}")

STYLE_JS = r"""() => {
  const cs = el => el ? getComputedStyle(el) : null;
  const modal = document.getElementById('tbmModal');
  const shell = modal.querySelector('.tbm-shell');
  const paper = document.getElementById('tbmPaper');
  const save = document.getElementById('tbmSaveBtn');
  const osave = document.getElementById('tbmOrderSaveBtn');
  const psel = modal.querySelector('.tbm-part-tab[aria-selected="true"]');
  const pun = Array.from(modal.querySelectorAll('.tbm-part-tab')).find(b => b.getAttribute('aria-selected') !== 'true');
  const td = paper.querySelector('td');
  const inp = document.getElementById('tbmDept');
  const scroll = document.getElementById('tbmScroll');
  const r = id => { const e = document.getElementById(id); if (!e) return null; const b = e.getBoundingClientRect(); return {w: Math.round(b.width), h: Math.round(b.height), visible: b.width > 0 && b.height > 0}; };
  /* 야간 흰 글씨 누수 — 버튼/배지/강조 클래스 내부 제외, 보이는 글자 요소만 */
  const roots = ['tbmModal', 'tbmPad', 'tbmSigView', 'tbmRoster'].map(id => document.getElementById(id)).filter(e => e && !e.hidden);
  const leaks = [];
  const parse = c => { const m = /rgba?\((\d+),\s*(\d+),\s*(\d+)(?:,\s*([\d.]+))?\)/.exec(c || ''); return m ? {r: +m[1], g: +m[2], b: +m[3], a: m[4] == null ? 1 : +m[4]} : null; };
  for (const root of roots) {
    const all = root.querySelectorAll('*');
    for (const el of all) {
      const st = getComputedStyle(el);
      if (st.display === 'none' || st.visibility === 'hidden' || +st.opacity === 0) continue;
      const b = el.getBoundingClientRect();
      if (b.width < 2 || b.height < 2) continue;
      if (el.closest('button, .tbm-ox, .tbm-badge, .badge, .tbm-shift-pill, .tbm-ox button')) continue;
      if (el.closest('.tbm-photo-thumb time')) continue;
      const ownText = Array.from(el.childNodes).some(n => n.nodeType === 3 && n.textContent.trim().length > 0);
      if (!ownText) continue;
      const c = parse(st.color);
      if (!c || c.a < 0.5) continue;
      const lum = 0.299 * c.r + 0.587 * c.g + 0.114 * c.b;
      if (lum > 200) leaks.push({ tag: el.tagName, cls: (el.className || '').toString().slice(0, 40), text: (el.textContent || '').trim().slice(0, 20), color: st.color });
    }
  }
  return {
    creamAttr: modal.getAttribute('data-tbm-cream'),
    modalBgImg: cs(modal).backgroundImage, modalBgColor: cs(modal).backgroundColor,
    shellBgColor: cs(shell).backgroundColor, shellBgImg: cs(shell).backgroundImage,
    paperBg: cs(paper).backgroundColor, paperBgImg: cs(paper).backgroundImage, paperColor: cs(paper).color,
    tdColor: td ? cs(td).color : null,
    deptBg: inp ? cs(inp).backgroundColor : null, deptColor: inp ? cs(inp).color : null, deptFill: inp ? cs(inp).webkitTextFillColor : null,
    saveBg: cs(save).backgroundColor, saveColor: cs(save).color, saveBgImg: cs(save).backgroundImage,
    osaveBg: cs(osave).backgroundColor, osaveColor: cs(osave).color,
    pselBg: psel ? cs(psel).backgroundColor : null, pselColor: psel ? cs(psel).color : null,
    punColor: pun ? cs(pun).color : null, punBg: pun ? cs(pun).backgroundColor : null,
    scrollBgImg: cs(scroll).backgroundImage,
    colorScheme: cs(modal).colorScheme, shift: modal.getAttribute('data-shift'),
    overflowDoc: Math.max(0, Math.round(document.documentElement.scrollWidth - window.innerWidth)),
    overflowScroll: scroll ? Math.max(0, Math.round(scroll.scrollWidth - scroll.clientWidth)) : 0,
    rects: { save: r('tbmSaveBtn'), osave: r('tbmOrderSaveBtn'), paper: r('tbmPaper') },
    leaks: leaks.slice(0, 12), leakCount: leaks.length
  };
}"""

PAD_JS = r"""() => {
  const cs = el => el ? getComputedStyle(el) : null;
  const pad = document.getElementById('tbmPad');
  const sheet = pad.querySelector('.tbm-pad-sheet');
  const cv = document.getElementById('tbmPadCanvas');
  const undo = document.getElementById('tbmPadUndo');
  const guide = document.getElementById('tbmPadGuide');
  const name = document.getElementById('tbmPadName');
  const box = cv.getBoundingClientRect();
  const parse = c => { const m = /rgba?\((\d+),\s*(\d+),\s*(\d+)(?:,\s*([\d.]+))?\)/.exec(c || ''); return m ? {r:+m[1],g:+m[2],b:+m[3],a:m[4]==null?1:+m[4]} : null; };
  const leaks = [];
  for (const el of pad.querySelectorAll('*')) {
    const st = getComputedStyle(el);
    if (st.display === 'none' || st.visibility === 'hidden') continue;
    const b = el.getBoundingClientRect(); if (b.width < 2 || b.height < 2) continue;
    if (el.closest('button')) continue;
    const ownText = Array.from(el.childNodes).some(n => n.nodeType === 3 && n.textContent.trim().length > 0);
    if (!ownText) continue;
    const c = parse(st.color); if (!c || c.a < 0.5) continue;
    if (0.299*c.r + 0.587*c.g + 0.114*c.b > 200) leaks.push({tag: el.tagName, cls: (el.className||'').toString().slice(0,30), color: st.color, text: (el.textContent||'').trim().slice(0,16)});
  }
  const canvasWrap = pad.querySelector('.tbm-pad-canvas-wrap');
  return {
    hidden: pad.hidden,
    sheetBgImg: cs(sheet).backgroundImage, sheetBgColor: cs(sheet).backgroundColor, sheetColor: cs(sheet).color,
    titleColor: cs(pad.querySelector('.tbm-pad-head strong')).color,
    subColor: cs(pad.querySelector('.tbm-pad-sub')).color,
    guideColor: cs(guide).color,
    nameBg: cs(name).backgroundColor, nameColor: cs(name).color,
    canvasWrapBg: cs(canvasWrap).backgroundColor, canvasBg: cs(cv).backgroundColor,
    undoExists: !!undo, undoVisible: undo ? undo.getBoundingClientRect().width > 0 : false,
    undoBg: undo ? cs(undo).backgroundColor : null, undoColor: undo ? cs(undo).color : null,
    saveBg: cs(document.getElementById('tbmPadSave')).backgroundColor, saveColor: cs(document.getElementById('tbmPadSave')).color,
    canvas: {x: box.left, y: box.top, w: box.width, h: box.height},
    leaks
  };
}"""

INK_JS = r"""() => {
  const cv = document.getElementById('tbmPadCanvas');
  const cx = cv.getContext('2d');
  const d = cx.getImageData(0, 0, cv.width, cv.height).data;
  let n = 0;
  for (let i = 3; i < d.length; i += 4) if (d[i] > 20) n++;
  return n;
}"""

ROSTER_JS = r"""() => {
  const cs = el => el ? getComputedStyle(el) : null;
  const root = document.getElementById('tbmRoster');
  const sheet = root.querySelector('.tbm-pad-sheet');
  const b = root.querySelector('.tbm-roster-row b');
  const parse = c => { const m = /rgba?\((\d+),\s*(\d+),\s*(\d+)(?:,\s*([\d.]+))?\)/.exec(c || ''); return m ? {r:+m[1],g:+m[2],b:+m[3],a:m[4]==null?1:+m[4]} : null; };
  const leaks = [];
  for (const el of root.querySelectorAll('*')) {
    const st = getComputedStyle(el); if (st.display === 'none' || st.visibility === 'hidden') continue;
    const bb = el.getBoundingClientRect(); if (bb.width < 2 || bb.height < 2) continue;
    if (el.closest('button')) continue;
    const ownText = Array.from(el.childNodes).some(n => n.nodeType === 3 && n.textContent.trim().length > 0);
    if (!ownText) continue;
    const c = parse(st.color); if (!c || c.a < 0.5) continue;
    if (0.299*c.r + 0.587*c.g + 0.114*c.b > 200) leaks.push({tag: el.tagName, color: st.color, text: (el.textContent||'').trim().slice(0,16)});
  }
  return { hidden: root.hidden, sheetBgImg: cs(sheet).backgroundImage, sheetBgColor: cs(sheet).backgroundColor, nameColor: b ? cs(b).color : null, nameBg: b ? cs(b.closest('.tbm-roster-row')).backgroundColor : null, listBg: cs(root.querySelector('.tbm-roster-list')).backgroundColor, leaks };
}"""

SIGVIEW_JS = r"""() => {
  const cs = el => el ? getComputedStyle(el) : null;
  const root = document.getElementById('tbmSigView');
  if (root.hidden) return { hidden: true };
  const sheet = root.querySelector('.tbm-view-sheet');
  return { hidden: false, sheetBgImg: cs(sheet).backgroundImage, sheetBgColor: cs(sheet).backgroundColor, metaColor: cs(document.getElementById('tbmViewMeta')).color, titleColor: cs(root.querySelector('.tbm-pad-head strong')).color };
}"""

PRINT_JS = r"""() => {
  const cs = el => el ? getComputedStyle(el) : null;
  const modal = document.getElementById('tbmModal');
  const paper = document.getElementById('tbmPaper');
  const shell = modal.querySelector('.tbm-shell');
  return { modalBg: cs(modal).backgroundColor, modalBgImg: cs(modal).backgroundImage, shellBg: cs(shell).backgroundColor, paperBg: cs(paper).backgroundColor, paperBgImg: cs(paper).backgroundImage, paperBorder: cs(paper).borderTopWidth, paperColor: cs(paper).color };
}"""

async def main():
    errors, blocked, attempted = [], [], []

    async def route_handler(route):
        req = route.request
        u = req.url
        if u.startswith(ORIGIN):
            rel = u[len(ORIGIN):].split('?')[0].split('#')[0] or 'index.html'
            fp = os.path.join(ROOT, 'JISU', rel)
            if os.path.isfile(fp):
                ct = 'text/html; charset=utf-8' if fp.endswith('.html') else ('application/javascript; charset=utf-8' if fp.endswith('.js') else ('application/json' if fp.endswith('.json') or fp.endswith('.webmanifest') else ('image/webp' if fp.endswith('.webp') else ('image/png' if fp.endswith('.png') else 'application/octet-stream'))))
                with open(fp, 'rb') as f:
                    await route.fulfill(status=200, content_type=ct, body=f.read())
                return
            await route.fulfill(status=404, body=b'')
            return
        if u.startswith(('data:', 'blob:', 'about:')):
            await route.continue_()
            return
        attempted.append({'m': req.method, 'u': u[:200]})
        await route.abort()

    def wire(pg, tag):
        pg.on('pageerror', lambda e, t=tag: errors.append('%s-pageerror: %s' % (t, e)))
        def on_console(m, t=tag):
            if m.type == 'error':
                txt = m.text[:200]
                if 'Failed to load resource' in txt or 'ERR_FAILED' in txt or 'net::ERR' in txt or 'ERR_ABORTED' in txt or 'Failed to fetch' in txt:
                    blocked.append('%s: %s' % (t, txt))
                else:
                    errors.append('%s-console: %s' % (t, txt))
        pg.on('console', on_console)

    async def new_page(browser, tag, vp, mobile):
        ctx = await browser.new_context(viewport=vp, device_scale_factor=2 if mobile else 1, is_mobile=mobile, has_touch=mobile, service_workers='block')
        pg = await ctx.new_page()
        wire(pg, tag)
        await pg.route(re.compile(r'^https?://'), route_handler)
        await pg.add_init_script(init_admin())
        await pg.goto(ORIGIN, wait_until='load', timeout=90000)
        await pg.wait_for_timeout(4200)
        try:
            await pg.evaluate("() => { ['jgGate','jgSplashV2','jgAdmin','jgSplash'].forEach(id=>{ const el=document.getElementById(id); if(el) el.style.setProperty('display','none','important'); }); document.documentElement.classList.remove('jg-locked','jg-pending-lock'); }")
        except Exception:
            pass
        await pg.wait_for_timeout(300)
        return ctx, pg

    async def open_tbm(pg, shift='day', crew='1조'):
        await pg.evaluate("""(o) => { window.JISU_TBM.open({ shift: o.shift, crew: o.crew }); }""", {'shift': shift, 'crew': crew})
        await pg.wait_for_timeout(700)

    def is_cream_colors(st):
        ok = True
        # 모달 캔버스·쉘: 크림 그라데이션이고 야간 유화 url 이 남으면 안 된다
        if 'linear-gradient' not in (st['modalBgImg'] or '') or 'inbound-hdr-brush-night' in (st['modalBgImg'] or ''): ok = False
        if 'inbound-hdr-brush-night' in (st['shellBgImg'] or ''): ok = False
        if st['shellBgColor'] != 'rgb(250, 247, 230)': ok = False
        if st['paperBg'] != 'rgb(255, 255, 255)' or st['paperBgImg'] != 'none': ok = False
        if st['paperColor'] != 'rgb(31, 29, 26)': ok = False
        if st['tdColor'] != 'rgb(31, 29, 26)': ok = False
        if st['saveBg'] != 'rgb(222, 255, 59)' or st['saveColor'] != 'rgb(15, 23, 42)': ok = False
        if st['osaveBg'] != 'rgb(222, 255, 59)' or st['osaveColor'] != 'rgb(15, 23, 42)': ok = False
        if st['pselBg'] != 'rgb(222, 255, 59)' or st['pselColor'] != 'rgb(15, 23, 42)': ok = False
        if st['punColor'] != 'rgb(31, 29, 26)': ok = False
        if st['colorScheme'] != 'light': ok = False
        if st['leakCount'] != 0: ok = False
        return ok

    async def draw_stroke(pg, box, pts):
        await pg.mouse.move(box['x'] + box['w'] * pts[0][0], box['y'] + box['h'] * pts[0][1])
        await pg.mouse.down()
        for p in pts[1:]:
            await pg.mouse.move(box['x'] + box['w'] * p[0], box['y'] + box['h'] * p[1], steps=6)
        await pg.mouse.up()
        await pg.wait_for_timeout(120)

    async with async_playwright() as p:
        browser = await p.chromium.launch(args=['--no-sandbox', '--disable-dev-shm-usage'])

        # ══ A. PC 1440×900 ══
        ctx, pg = await new_page(browser, 'pc', {'width': 1440, 'height': 900}, False)
        title = await pg.title()
        check('PC-1 페이지 로드', '지수 통합 관제 상황실' in title, title)
        has_tbm = await pg.evaluate("() => !!(window.JISU_TBM && typeof window.JISU_TBM.open === 'function')")
        check('PC-2 JISU_TBM API', has_tbm)

        await open_tbm(pg, 'day', '1조')
        st = await pg.evaluate(STYLE_JS)
        check('PC-3 주간 크림 테마 실측 — 배경·쉘·종이·본문 글자·입력칸·저장 버튼·탭 + 흰 글씨 누수 0', is_cream_colors(st), json.dumps({k: st[k] for k in ('shellBgColor','paperBg','paperColor','saveBg','saveColor','osaveBg','pselBg','punColor','colorScheme','leakCount','leaks')}, ensure_ascii=False))
        check('PC-4 주간 1440 overflow 0', st['overflowDoc'] == 0 and st['overflowScroll'] == 0, (st['overflowDoc'], st['overflowScroll']))
        check('PC-5 상·하단 저장 버튼·종이 보임', all(st['rects'][k] and st['rects'][k]['visible'] for k in ('save','osave','paper')), st['rects'])
        await pg.screenshot(path=os.path.join(OUT, 'posco-m-tbm-cream-pc-day-20261224.png'))

        # ══ 야간 (html.ib-night-glow + data-shift=night) ══
        await pg.evaluate("() => { document.documentElement.classList.add('pastel-ui', 'ib-night-glow'); window.JISU_TBM.open({ shift: 'night', crew: '1조' }); }")
        await pg.wait_for_timeout(700)
        stn = await pg.evaluate(STYLE_JS)
        check('PC-6 야간에도 동일 크림 테마 — 유화 배경 제거·흰 글씨 누수 0·저장 버튼 #DEFF3B', is_cream_colors(stn) and stn['shift'] == 'night', json.dumps({k: stn[k] for k in ('shift','shellBgColor','saveBg','osaveBg','leakCount','leaks')}, ensure_ascii=False))
        await pg.screenshot(path=os.path.join(OUT, 'posco-m-tbm-cream-pc-night-20261224.png'))

        # ══ 서명 패드 — 크림·되돌리기(잉크 0 복귀) ══
        await pg.evaluate("() => { window.JISU_TBM.openSignPad(2); }")
        await pg.wait_for_timeout(500)
        pad = await pg.evaluate(PAD_JS)
        pad_ok = (not pad['hidden'] and 'linear-gradient' in (pad['sheetBgImg'] or '') and pad['sheetBgColor'] == 'rgb(250, 247, 230)'
                  and pad['titleColor'] == 'rgb(31, 29, 26)' and pad['guideColor'] == 'rgb(74, 69, 60)' and pad['nameBg'] == 'rgb(255, 255, 255)'
                  and pad['nameColor'] == 'rgb(31, 29, 26)' and pad['canvasWrapBg'] == 'rgb(255, 255, 255)' and pad['canvasBg'] in ('rgba(0, 0, 0, 0)', 'rgb(255, 255, 255)')
                  and pad['saveBg'] == 'rgb(222, 255, 59)' and pad['saveColor'] == 'rgb(15, 23, 42)'
                  and pad['undoExists'] and pad['undoVisible'] and pad['undoBg'] == 'rgb(255, 255, 255)' and pad['undoColor'] == 'rgb(31, 29, 26)'
                  and len(pad['leaks']) == 0)
        check('PC-7 서명 패드 크림 테마·되돌리기 버튼·흰 글씨 누수 0', pad_ok, json.dumps({k: pad[k] for k in ('sheetBgColor','titleColor','subColor','guideColor','nameBg','canvasBg','undoBg','undoVisible','saveBg','leaks')}, ensure_ascii=False))

        box = pad['canvas']
        await draw_stroke(pg, box, [(0.2, 0.5), (0.35, 0.3), (0.5, 0.6), (0.65, 0.35)])
        ink1 = await pg.evaluate(INK_JS)
        await pg.click('#tbmPadUndo')
        await pg.wait_for_timeout(150)
        ink2 = await pg.evaluate(INK_JS)
        await pg.screenshot(path=os.path.join(OUT, 'posco-m-tbm-cream-pad-after-undo-20261224.png'))
        check('PC-8 서명 되돌리기 — 획 그린 뒤(잉크>0) → 되돌리기 → 잉크 0·안내문 복귀', ink1 > 50 and ink2 == 0, 'ink before=%s after=%s' % (ink1, ink2))

        # 두 획 긋고 한 획만 되돌리기 → 첫 획은 남아야 한다
        await draw_stroke(pg, box, [(0.2, 0.5), (0.35, 0.3), (0.5, 0.6)])
        await draw_stroke(pg, box, [(0.6, 0.4), (0.75, 0.55)])
        inkA = await pg.evaluate(INK_JS)
        await pg.click('#tbmPadUndo')
        await pg.wait_for_timeout(150)
        inkB = await pg.evaluate(INK_JS)
        check('PC-9 되돌리기 1회는 마지막 획만 지운다', inkA > 100 and 0 < inkB < inkA, 'ink 2획=%s → 되돌리기 후=%s' % (inkA, inkB))

        # 저장 → 참석자 슬롯 서명 저장·토스트·서명 보기
        await pg.fill('#tbmPadName', '홍길동')
        await pg.click('#tbmPadSave')
        await pg.wait_for_timeout(600)
        toast = await pg.evaluate("() => document.getElementById('tbmToast').textContent")
        rec_att = await pg.evaluate("() => { const r = window.JISU_TBM.record(); return (r && r.attendees ? r.attendees : []).map(a => ({name: a.name, sig: String(a.sig || '').slice(0, 30), slot: a.slot})); }")
        saved = any(a['name'] == '홍길동' and a['sig'].startswith('data:image/png;base64,') for a in rec_att)
        check('PC-10 서명 저장(되돌리기 후 다시 그린 획) — 참석자 서명·로컬 저장', saved, {'attendees': rec_att, 'toast': toast})

        # 서명 보기 오버레이
        await pg.evaluate("() => { const s = Array.from(document.querySelectorAll('#tbmAttGrid [data-tbm-slot-open]')).find(b => /홍길동/.test(b.textContent)); if (s) s.click(); }")
        await pg.wait_for_timeout(400)
        sv = await pg.evaluate(SIGVIEW_JS)
        sv_ok = (not sv.get('hidden', True)) and 'linear-gradient' in (sv.get('sheetBgImg') or '') and sv.get('sheetBgColor') == 'rgb(250, 247, 230)' and sv.get('titleColor') == 'rgb(31, 29, 26)' and sv.get('metaColor') == 'rgb(74, 69, 60)'
        check('PC-11 서명 보기 오버레이 크림 테마', sv_ok, json.dumps(sv, ensure_ascii=False))
        await pg.keyboard.press('Escape')
        await pg.wait_for_timeout(200)

        # 고정 명단 오버레이
        await pg.click('#tbmRosterOpen')
        await pg.wait_for_timeout(400)
        ro = await pg.evaluate(ROSTER_JS)
        ro_ok = (not ro['hidden']) and 'linear-gradient' in (ro['sheetBgImg'] or '') and ro['sheetBgColor'] == 'rgb(250, 247, 230)' and ro['nameColor'] == 'rgb(31, 29, 26)' and ro['listBg'] == 'rgb(255, 255, 255)' and len(ro['leaks']) == 0
        check('PC-12 고정 명단 오버레이 크림 테마·흰 글씨 누수 0', ro_ok, json.dumps({k: ro[k] for k in ('sheetBgColor','nameColor','listBg','leaks')}, ensure_ascii=False))
        await pg.keyboard.press('Escape')
        await pg.wait_for_timeout(200)

        # A4 인쇄 — 흰 종이 유지
        await pg.evaluate("() => { document.body.classList.add('tbm-printing'); }")
        await pg.emulate_media(media='print')
        await pg.wait_for_timeout(200)
        pr = await pg.evaluate(PRINT_JS)
        pr_ok = pr['paperBg'] == 'rgb(255, 255, 255)' and pr['paperBgImg'] == 'none' and pr['paperBorder'] == '0px' and pr['modalBg'] == 'rgb(255, 255, 255)' and pr['paperColor'] == 'rgb(17, 24, 39)'
        check('PC-13 A4 인쇄 — 흰 종이·테두리 0·크림 규칙 미적용', pr_ok, json.dumps(pr, ensure_ascii=False))
        await pg.emulate_media(media='screen')
        await pg.evaluate("() => { document.body.classList.remove('tbm-printing'); }")

        # 1줄 롤백 확인(data-tbm-cream="off")
        await pg.evaluate("() => { document.getElementById('tbmModal').setAttribute('data-tbm-cream','off'); }")
        await pg.wait_for_timeout(150)
        off = await pg.evaluate("() => { const s = getComputedStyle(document.querySelector('#tbmModal .tbm-shell')); return { bg: s.backgroundColor, img: s.backgroundImage.includes('inbound-hdr-brush-night') }; }")
        check('PC-14 1줄 롤백(data-tbm-cream=off) — 기존 야간 유화 쉘 복원', off['img'] or off['bg'] != 'rgb(250, 247, 230)', off)
        await ctx.close()

        # ══ B. 모바일 412×915 ══
        ctx2, pg2 = await new_page(browser, 'm412', {'width': 412, 'height': 915}, True)
        await open_tbm(pg2, 'day', '1조')
        stm = await pg2.evaluate(STYLE_JS)
        check('M-1 412 주간 크림 테마·흰 글씨 누수 0·저장 버튼 #DEFF3B', is_cream_colors(stm), json.dumps({k: stm[k] for k in ('shellBgColor','paperBg','saveBg','osaveBg','leakCount','leaks')}, ensure_ascii=False))
        check('M-2 412 overflow 0 (문서·스크롤)', stm['overflowDoc'] == 0 and stm['overflowScroll'] == 0, (stm['overflowDoc'], stm['overflowScroll'], stm['rects']))
        await pg2.screenshot(path=os.path.join(OUT, 'posco-m-tbm-cream-412-day-20261224.png'))
        await pg2.evaluate("() => { document.documentElement.classList.add('pastel-ui','ib-night-glow'); window.JISU_TBM.open({ shift: 'night', crew: '1조' }); }")
        await pg2.wait_for_timeout(600)
        stmn = await pg2.evaluate(STYLE_JS)
        check('M-3 412 야간 크림 테마·overflow 0·흰 글씨 누수 0', is_cream_colors(stmn) and stmn['overflowDoc'] == 0 and stmn['overflowScroll'] == 0, json.dumps({k: stmn[k] for k in ('shift','saveBg','osaveBg','leakCount','overflowDoc','overflowScroll')}, ensure_ascii=False))
        await pg2.screenshot(path=os.path.join(OUT, 'posco-m-tbm-cream-412-night-20261224.png'))

        await pg2.evaluate("() => { window.JISU_TBM.openSignPad(2); }")
        await pg2.wait_for_timeout(500)
        padm = await pg2.evaluate(PAD_JS)
        check('M-4 412 서명 패드 크림·되돌리기 버튼 보임', (not padm['hidden']) and 'linear-gradient' in (padm['sheetBgImg'] or '') and padm['undoVisible'] and len(padm['leaks']) == 0, json.dumps({k: padm[k] for k in ('sheetBgColor','undoVisible','saveBg','leaks')}, ensure_ascii=False))
        await pg2.screenshot(path=os.path.join(OUT, 'posco-m-tbm-cream-412-pad-20261224.png'))
        await ctx2.close()

        await browser.close()

    # ══ 공통 검사 ══
    ops = [a for a in attempted if re.search(r'firebasedatabase\.app|firebaseio\.com|ntfy\.sh|/api/push|googleapis\.com/gmail|gmail\.googleapis|script\.google\.com', a['u'])]
    write_ops = [a for a in ops if a['m'].upper() not in ('GET', 'HEAD')]
    push_ops = [a for a in attempted if re.search(r'ntfy\.sh|/api/push|gmail\.googleapis|script\.google\.com', a['u'])]
    non_get = [a for a in attempted if a['m'].upper() not in ('GET', 'HEAD')]
    check('E-1 pageerror 0', len(errors) == 0, errors[:4])
    check('E-2 운영 DB 쓰기·푸시·Gmail·Apps Script 요청 0 (읽기 GET 은 전부 route.abort 로 차단)', len(write_ops) == 0 and len(push_ops) == 0, {'write': write_ops[:3], 'push': push_ops[:3], 'blockedReads': len(ops)})
    check('E-3 차단된 외부 요청 전부 GET/HEAD (요청 자체가 실제 도달 0)', len(non_get) == 0, 'nonGET=%d %s' % (len(non_get), non_get[:3]))
    fails = [r for r in RESULT if not r['ok']]
    print('\nRESULT total=%d pass=%d fail=%d' % (len(RESULT), len(RESULT) - len(fails), len(fails)))
    open('/workspace/tmp/tbm-cream-qa-result.json', 'w').write(json.dumps(RESULT, ensure_ascii=False, indent=1))
    sys.exit(1 if fails else 0)

if __name__ == '__main__':
    asyncio.run(main())
