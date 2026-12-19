# -*- coding: utf-8 -*-
"""POSCO-M 상단 헤더 [액셀]·[실적] 버튼 반투명 글래스 스타일 — 격리 Chromium 자가검증 (2026-12-19)

수뽕 님 #54531 "액셀 실적버튼 반투명으로 해줘"

확인 항목 (PC 1440×900 · 모바일 412×915)
  1) PC: #xlsxDoneBtn · #perfBtn 이 보이고
     computed backgroundColor rgba(15,23,42,.36) · color rgba(241,245,249,.85) ·
     border rgba(255,255,255,.16) · backdrop-filter blur(8px) · background-image none(진한 초록 그라데이션 없음) ·
     alpha 0.2~0.6(반투명, 완전 투명도 불투명도 아님) · opacity 1 · 글자 비투명
  2) PC hover: 배경 rgba(15,23,42,.54) · 글자 rgba(248,250,252,.98) 로 조금 더 선명
  3) PC: 헤더 순서(시계 → 로그인 → 액셀 → 실적) · 겹침 0 · 가로 넘침 0
     · [실적] 클릭 → 실적 모달(시트 11장) · #pfPptBtn 보임 · [액셀] 클릭 → 다운로드 확인창(일일 보고서) · 취소
  4) 모바일 412: 상단 헤더 버튼은 기존 미디어 규칙(≤900px)대로 숨김 · 헤더 겹침/가로 넘침 0
  5) console error / pageerror 0 · 스크린샷 저장 (downloads/)
     · downloads/posco-m-header-translucent-pc-20261219.png (PC 라이브 증적)

github.io 밖 http(s) 는 전부 차단한다(운영 Firebase·푸시·ntfy·CDN 으로 나가지 않음).

  LD_LIBRARY_PATH=/workspace/tmp/libs python3 work/header_translucent_qa_20261219.py [--live]
"""
import asyncio, os, re, sys
from playwright.async_api import async_playwright

ROOT = '/workspace/repos/POSCO-M'
IDX_LOCAL = 'file://' + ROOT + '/JISU/index.html'
IDX_LIVE = 'https://coarfamily-cyber.github.io/POSCO-M/JISU/'
LIVE_MODE = '--live' in sys.argv
IDX = IDX_LIVE if LIVE_MODE else IDX_LOCAL
OUT = '/workspace/downloads'
os.makedirs(OUT, exist_ok=True)
RESULT = []


def check(name, ok, detail=''):
    RESULT.append({'name': name, 'ok': bool(ok), 'detail': str(detail)[:600]})
    print(('OK   ' if ok else 'FAIL ') + name + ((' — ' + str(detail)[:260]) if detail else ''))


def rgba_alpha(s):
    m = re.match(r'rgba\(\s*\d+\s*,\s*\d+\s*,\s*\d+\s*,\s*([\d.]+)\s*\)', (s or '').strip())
    return float(m.group(1)) if m else None


async def main():
    errors, blocked, attempted = [], [], []

    async def route_handler(route):
        u = route.request.url
        if u.startswith(('file://', 'data:', 'blob:')) or (LIVE_MODE and u.startswith('https://coarfamily-cyber.github.io/')):
            await route.continue_()
        else:
            attempted.append({'m': route.request.method, 'u': u[:220]})
            await route.abort()

    async with async_playwright() as p:
        browser = await p.chromium.launch(args=['--no-sandbox'])
        for vw, vh, tag in [(1440, 900, 'pc'), (412, 915, '412')]:
            ctx = await browser.new_context(viewport={'width': vw, 'height': vh}, device_scale_factor=1,
                                            is_mobile=(tag == '412'), has_touch=(tag == '412'))
            pg = await ctx.new_page()
            pg.on('pageerror', lambda e, t=tag: errors.append('%s-pageerror: %s' % (t, e)))

            def on_console(m, t=tag):
                if m.type == 'error':
                    txt = m.text[:200]
                    if 'Failed to load resource' in txt or 'ERR_FAILED' in txt or 'net::ERR' in txt:
                        blocked.append('%s: %s' % (t, txt))
                    elif (not LIVE_MODE) and ('CORS policy' in txt or 'Fetch API cannot load' in txt or 'Cross origin requests are only supported' in txt):
                        blocked.append('%s(file:// CORS): %s' % (t, txt[:120]))
                    else:
                        errors.append('%s-console: %s' % (t, txt))
            pg.on('console', on_console)
            await pg.route(re.compile(r'^https?://'), route_handler)
            await pg.add_init_script("""
try {
  localStorage.setItem('jisu-admin-session-v1', JSON.stringify({role:'dev', id:'7777', sid:'qa-header-translucent-20261219', device:'desktop', at:Date.now()}));
  localStorage.setItem('jisu-user', '김지수');
  var d = new Date(Date.now() + 9*3600000);
  var y = d.getUTCFullYear(), m = String(d.getUTCMonth()+1).padStart(2,'0'), da = String(d.getUTCDate()).padStart(2,'0'), hh = d.getUTCHours();
  if (hh >= 8) sessionStorage.setItem('jisu-auto-excel-asked', y+'-'+m+'-'+da+(hh>=18?'-pm':'-am'));
  var day = y + '-' + m + '-' + da;
  localStorage.setItem('jisu-commands-v1', JSON.stringify([
    {id:'q1',target:'outbound',kind:'instruction',text:'출고 L1 18 TON',at:'12. 19. 08:00',day:day,urgent:true,completed:true,done:18},
    {id:'q2',target:'inbound',kind:'instruction',text:'입고 사각박스 640 EA',at:'12. 19. 08:10',day:day},
    {id:'q3',target:'packaging',kind:'instruction',text:'포장 똥백 2 LOT',at:'12. 19. 08:20',day:day},
    {id:'q4',target:'outbound',kind:'instruction',text:'출고 L5 10 TON',at:'12. 19. 08:30',day:day}
  ]));
} catch(e) {}
""")
            await pg.goto(IDX + ('?qa=1' if LIVE_MODE else ''), wait_until='load')
            await pg.wait_for_timeout(3200)  # 스플래시 V2(2s) + 부트 대기

            # ── 1) 상단 헤더 스타일·배치 ────────────────────────────────────
            style_js = """() => {
              const g = id => document.getElementById(id);
              const info = el => {
                if (!el) return null;
                const c = getComputedStyle(el), b = el.getBoundingClientRect();
                const hit = document.elementFromPoint(b.x + b.width/2, b.y + b.height/2);
                return {
                  display: c.display, color: c.color, vis: c.visibility, opacity: c.opacity,
                  bg: c.backgroundColor, bgImg: c.backgroundImage, border: c.borderTopColor, borderW: c.borderTopWidth, bs: c.boxShadow,
                  bf: c.backdropFilter || c.webkitBackdropFilter || '',
                  x: b.x, y: b.y, w: b.width, h: b.height, r: b.right, b: b.bottom,
                  hitSelf: !!(hit && (hit === el || el.contains(hit))),
                  clip: el.scrollWidth > el.clientWidth + 1 || el.scrollHeight > el.clientHeight + 1,
                  text: (el.textContent || '').trim()
                };
              };
              const hdr = document.querySelector('body > header');
              const hb = hdr ? hdr.getBoundingClientRect() : null;
              return {
                xlsx: info(g('xlsxDoneBtn')), perf: info(g('perfBtn')),
                clock: info(g('liveClock')), login: info(g('loginBtn')),
                header: hb ? {x: hb.x, r: hb.right, y: hb.y, b: hb.bottom, sw: hdr.scrollWidth, cw: hdr.clientWidth} : null,
                visibleOverflow: hdr ? [...hdr.querySelectorAll('*')].filter(el => { const b = el.getBoundingClientRect(); const c = getComputedStyle(el); return c.display !== 'none' && c.visibility !== 'hidden' && b.width > 0 && b.height > 0 && b.right > innerWidth + 1; }).length : -1,
                docOverflowX: document.documentElement.scrollWidth > innerWidth + 1,
                vw: innerWidth, vh: innerHeight
              };
            }"""
            head = await pg.evaluate(style_js)
            xl, pf = head['xlsx'], head['perf']
            if tag == 'pc':
                for nm, bt, label in [('pc-1a 엑셀', xl, '액셀'), ('pc-1b 실적', pf, '실적')]:
                    a = rgba_alpha((bt or {}).get('bg', ''))
                    check('%s 버튼 보임(display·rect·최상위 히트·잘림 0·글자 비투명)' % nm,
                          bt and bt['display'] != 'none' and bt['vis'] != 'hidden' and float(bt['opacity']) >= 0.99
                          and bt['w'] > 0 and bt['h'] > 0 and bt['hitSelf'] and not bt['clip']
                          and 'transparent' not in bt['color'] and 'rgba(0, 0, 0, 0)' not in bt['color']
                          and label in bt['text'], bt)
                    check('%s 버튼 반투명 글래스(배경 rgba(15,23,42,.36)·테두리(1px inset ring rgba(255,255,255,.16))·글자 rgba(241,245,249,.85)·blur(8px)·그라데이션 없음)' % nm,
                          bt and a is not None and abs(a - 0.36) < 0.011
                          and re.search(r'rgba\(15,\s*23,\s*42,\s*0?\.36\)', bt['bg'] or '') is not None
                          and re.search(r'rgba\(255,\s*255,\s*255,\s*0?\.16\).*0px 0px 0px 1px inset', bt['bs'] or '') is not None
                          and re.search(r'rgba\(241,\s*245,\s*249,\s*0?\.85\)', bt['color'] or '') is not None
                          and 'blur(8px)' in (bt['bf'] or '')
                          and (bt['bgImg'] in ('none', '', None)),
                          bt)
                check('pc-1c 반투명이되 완전 투명 아님(alpha 0.2~0.6 · opacity 1 · visibility visible)',
                      all(rgba_alpha((b or {}).get('bg', '')) is not None and 0.2 <= rgba_alpha(b['bg']) <= 0.6
                          and float(b['opacity']) >= 0.99 and b['vis'] != 'hidden' for b in (xl, pf)), [xl, pf])
                check('pc-1d 헤더 오른쪽 순서(시계 → 로그인 → 액셀 → 실적) · 겹침 0',
                      head['clock'] and head['login'] and head['login']['x'] >= head['clock']['r'] - 0.5
                      and xl['x'] >= head['login']['r'] - 0.5 and pf['x'] >= xl['r'] - 0.5,
                      [head['clock'], head['login'], xl, pf])
                check('pc-1e 헤더·화면 안에 들어옴(가로 넘침 0 · 헤더 바깥으로 안 나감)',
                      head['header'] and pf['r'] <= head['header']['r'] + 1 and pf['r'] <= head['vw'] + 1
                      and head['header']['sw'] <= head['header']['cw'] + 1 and not head['docOverflowX'], head['header'])
            else:
                check('412-1a 상단 엑셀 버튼은 모바일 규칙대로 숨김(display none · rect 0)',
                      xl and xl['display'] == 'none' and not (xl['w'] > 0 and xl['h'] > 0), xl)
                check('412-1b 상단 실적 버튼은 모바일 규칙대로 숨김(display none · rect 0)',
                      pf and pf['display'] == 'none' and not (pf['w'] > 0 and pf['h'] > 0), pf)
                check('412-1c 모바일 헤더 겹침 0 · 보이는 항목 화면 밖으로 안 나감 · 문서 가로 넘침 0',
                      head['clock'] and head['login'] and head['login']['x'] >= head['clock']['r'] - 0.5
                      and head['login']['r'] <= head['vw'] + 1 and not head['docOverflowX'] and head['visibleOverflow'] == 0,
                      [head['clock'], head['login'], head['header'], head['visibleOverflow']])

            shot = os.path.join(OUT, 'posco-m-header-translucent-%s-20261219.png' % tag)
            await pg.screenshot(path=shot)
            print('     screenshot:', shot)

            # ── PC: hover 시 조금 더 선명 ───────────────────────────────────
            if tag == 'pc':
                await pg.hover('#xlsxDoneBtn')
                await pg.wait_for_timeout(350)
                hov = await pg.evaluate("""() => {
                  const c = e => { const s = getComputedStyle(e); return { bg: s.backgroundColor, color: s.color, border: s.borderTopColor }; };
                  return { xlsx: c(document.getElementById('xlsxDoneBtn')), perfUp: true };
                }""")
                check('pc-1f [액셀] hover 시 조금 더 선명(배경 rgba(15,23,42,.54)·글자 rgba(248,250,252,.98))',
                      re.search(r'rgba\(15,\s*23,\s*42,\s*0?\.54\)', hov['xlsx']['bg'] or '') is not None
                      and re.search(r'rgba\(248,\s*250,\s*252,\s*0?\.98\)', hov['xlsx']['color'] or '') is not None, hov)
                await pg.screenshot(path=os.path.join(OUT, 'posco-m-header-translucent-hover-pc-20261219.png'))
                await pg.hover('#perfBtn')
                await pg.wait_for_timeout(350)
                hov2 = await pg.evaluate("""() => { const s = getComputedStyle(document.getElementById('perfBtn')); return { bg: s.backgroundColor, color: s.color }; }""")
                check('pc-1g [실적] hover 도 공통 반투명 hover(남색 그라데이션 없음 · 배경 rgba(15,23,42,.54))',
                      re.search(r'rgba\(15,\s*23,\s*42,\s*0?\.54\)', hov2['bg'] or '') is not None, hov2)
                await pg.mouse.move(10, 300)
                await pg.wait_for_timeout(200)
                try:
                    await pg.locator('.hdr-tools').screenshot(path=os.path.join(OUT, 'posco-m-header-translucent-buttons-pc-20261219.png'))
                except Exception as e:
                    print('     (hdr-tools crop skip:', str(e)[:80], ')')

                # 클릭 동작 유지
                await pg.click('#perfBtn')
                await pg.wait_for_timeout(700)
                perf = await pg.evaluate("""() => {
                  const m = document.getElementById('perfModal'), p = document.getElementById('pfPptBtn');
                  const c = p ? getComputedStyle(p) : null, b = p ? p.getBoundingClientRect() : null;
                  const hit = (p && b) ? document.elementFromPoint(b.x + b.width/2, b.y + b.height/2) : null;
                  return { hidden: m ? m.hidden : null, sheets: document.querySelectorAll('#pfSlide .jpr-sheet').length,
                           pptDisplay: c ? c.display : null, pptW: b ? b.width : 0, pptH: b ? b.height : 0,
                           pptHit: !!(hit && (hit === p || p.contains(hit))) };
                }""")
                check('pc-2a [실적] 클릭 → 실적 모달 열림(시트 11장) · #pfPptBtn 보임',
                      perf['hidden'] is False and perf['sheets'] == 11 and perf['pptDisplay'] not in ('none', None)
                      and perf['pptW'] > 0 and perf['pptH'] > 0 and perf['pptHit'], perf)
                await pg.click('#pfClose')
                await pg.wait_for_timeout(300)

                await pg.click('#xlsxDoneBtn')
                await pg.wait_for_timeout(700)
                excel = await pg.evaluate("""() => {
                  const dl = document.getElementById('dlConfirmModal'), t = document.getElementById('dlConfirmTitle');
                  return { open: !!(dl && dl.classList.contains('is-open')), title: t ? t.textContent : null };
                }""")
                check('pc-2b [액셀] 클릭 → 다운로드 확인창 열림(일일 보고서)',
                      excel['open'] and '일일 보고서' in (excel['title'] or ''), excel)
                cancel = await pg.query_selector('#dlConfirmCancel')
                if cancel:
                    await cancel.click()
                    await pg.wait_for_timeout(250)

            await ctx.close()
        await browser.close()

    check('console error / pageerror 0', len(errors) == 0, errors[:6])
    bad = [r for r in RESULT if not r['ok']]
    print('\n==== RESULT: %d/%d PASS ====' % (len(RESULT) - len(bad), len(RESULT)))
    if attempted:
        hosts = sorted(set(re.sub(r'^https?://([^/]+).*$', r'\1', a['u']) for a in attempted))
        print('blocked external hosts:', hosts[:12])
    return 0 if not bad else 1


if __name__ == '__main__':
    sys.exit(asyncio.run(main()))
