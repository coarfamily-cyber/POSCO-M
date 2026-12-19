# -*- coding: utf-8 -*-
"""POSCO-M 상단 헤더 엑셀·실적 버튼 복원 · 관리자 창 버튼 제거 · 달력 ? 도움말 제거 — 격리 Chromium 자가검증 (2026-12-19)

수뽕 님 #54462 "상단헤더 오른쪽에 숨기지말고 보이게해줘 관리자창에서는 빼고 데스크탑에서는 관리자밖에 접속안해"
수뽕 님 #54484 "? 없애줘 2공장 전용 대시보드라 저런거 안해도되"

확인 항목 (PC 1440×900 · 모바일 412×915)
  1) PC: 상단 헤더 오른쪽 #xlsxDoneBtn · #perfBtn 이 보인다(display·rect·글자색·최상위 히트·잘림 0·겹침 0·헤더 넘침 0)
     · [실적] 클릭 → 실적 모달(시트 11장) · #pfPptBtn 보임 · [액셀] 클릭 → 다운로드 확인창(일일 보고서) · 취소
  2) 모바일 412: 상단 헤더 버튼은 기존 미디어 규칙(≤900px)대로 숨김 · 헤더 겹침/가로 넘침 0
  3) 관리자 창(#jgAdmin): .jg-quick / #jgQuickExcel / #jgQuickPerf 없음 · 탭 2개 그대로
  4) 달력(#calModal): #calHelpWrap / #calHelpBtn / #calHelpBody 없음(PC·412) · 다른 달력 구성 정상
  5) console error / pageerror 0 · 스크린샷 저장 (downloads/)

github.io 밖 http(s) 는 전부 차단한다(운영 Firebase·푸시·ntfy·CDN 으로 나가지 않음).

  LD_LIBRARY_PATH=/workspace/tmp/libs python3 work/header_excel_perf_calhelp_qa_20261219.py [--live]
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
  localStorage.setItem('jisu-admin-session-v1', JSON.stringify({role:'dev', id:'7777', sid:'qa-header-restore-20261219', device:'desktop', at:Date.now()}));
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

            # ── 1) 상단 헤더 ──────────────────────────────────────────────
            head = await pg.evaluate("""() => {
              const g = id => document.getElementById(id);
              const info = el => {
                if (!el) return null;
                const c = getComputedStyle(el), b = el.getBoundingClientRect();
                const hit = document.elementFromPoint(b.x + b.width/2, b.y + b.height/2);
                return {
                  display: c.display, color: c.color, vis: c.visibility, opacity: c.opacity,
                  x: b.x, y: b.y, w: b.width, h: b.height, r: b.right, b: b.bottom,
                  hitSelf: !!(hit && (hit === el || el.contains(hit))),
                  clip: el.scrollWidth > el.clientWidth + 1 || el.scrollHeight > el.clientHeight + 1,
                  text: (el.textContent || '').trim()
                };
              };
              const hdr = document.querySelector('body > header');
              const hb = hdr ? hdr.getBoundingClientRect() : null;
              const clock = info(g('liveClock')), login = info(g('loginBtn'));
              return {
                xlsx: info(g('xlsxDoneBtn')), perf: info(g('perfBtn')),
                clock: clock, login: login,
                header: hb ? {x: hb.x, r: hb.right, y: hb.y, b: hb.bottom, sw: hdr.scrollWidth, cw: hdr.clientWidth} : null,
                visibleOverflow: hdr ? [...hdr.querySelectorAll('*')].filter(el => { const b = el.getBoundingClientRect(); const c = getComputedStyle(el); return c.display !== 'none' && c.visibility !== 'hidden' && b.width > 0 && b.height > 0 && b.right > innerWidth + 1; }).length : -1,
                docOverflowX: document.documentElement.scrollWidth > innerWidth + 1,
                vw: innerWidth, vh: innerHeight
              };
            }""")
            xl, pf = head['xlsx'], head['perf']
            if tag == 'pc':
                check('pc-1a 상단 엑셀 버튼 보임(display·rect·글자색·최상위 히트·잘림 0)',
                      xl and xl['display'] != 'none' and xl['vis'] != 'hidden' and xl['w'] > 0 and xl['h'] > 0
                      and xl['hitSelf'] and not xl['clip'] and 'transparent' not in xl['color'] and 'rgba(0, 0, 0, 0)' not in xl['color']
                      and '액셀' in xl['text'], xl)
                check('pc-1b 상단 실적 버튼 보임(display·rect·글자색·최상위 히트·잘림 0)',
                      pf and pf['display'] != 'none' and pf['vis'] != 'hidden' and pf['w'] > 0 and pf['h'] > 0
                      and pf['hitSelf'] and not pf['clip'] and 'transparent' not in pf['color'] and 'rgba(0, 0, 0, 0)' not in pf['color']
                      and '실적' in pf['text'], pf)
                check('pc-1c 헤더 오른쪽 순서(시계 → 로그인 → 액셀 → 실적) · 겹침 0',
                      head['clock'] and head['login'] and head['login']['x'] >= head['clock']['r'] - 0.5
                      and xl['x'] >= head['login']['r'] - 0.5 and pf['x'] >= xl['r'] - 0.5,
                      [head['clock'], head['login'], xl, pf])
                check('pc-1d 헤더·화면 안에 들어옴(가로 넘침 0 · 헤더 바깥으로 안 나감)',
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
            shot = os.path.join(OUT, 'posco-m-header-restore-%s-20261219.png' % tag)
            await pg.screenshot(path=shot)
            print('     screenshot:', shot)

            # ── PC: 상단 헤더 버튼 클릭 동작 ────────────────────────────────
            if tag == 'pc':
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

            # ── 2) 관리자 창 — 보고서 버튼 없음 ─────────────────────────────
            opened = await pg.evaluate("""() => {
              try { if (window.JISU_LOGIN && window.JISU_LOGIN.openPanel) { window.JISU_LOGIN.openPanel(); return true; } } catch(e) {}
              return false;
            }""")
            await pg.wait_for_timeout(500)
            adm = await pg.evaluate("""() => {
              const adm = document.getElementById('jgAdmin');
              const card = document.querySelector('#jgAdmin .jg-adm');
              const cb = card ? card.getBoundingClientRect() : null;
              return {
                open: !!(adm && adm.classList.contains('on')),
                quickCount: adm ? adm.querySelectorAll('.jg-quick').length : -1,
                hasExcelBtn: !!document.getElementById('jgQuickExcel'),
                hasPerfBtn: !!document.getElementById('jgQuickPerf'),
                hasQuickText: adm ? /엑셀 보고서|주간\\/월간 실적/.test(adm.textContent || '') : null,
                tabs: adm ? adm.querySelectorAll('[data-jg-tab]').length : -1,
                card: cb ? {x: cb.x, y: cb.y, r: cb.right, b: cb.bottom, w: cb.width, h: cb.height} : null,
                vw: innerWidth, vh: innerHeight,
                docOverflowX: document.documentElement.scrollWidth > innerWidth + 1
              };
            }""")
            check('%s-3a 관리자 창 열림' % tag, opened and adm['open'], adm)
            check('%s-3b 관리자 창에 .jg-quick·엑셀/실적 버튼 없음(텍스트 포함)' % tag,
                  adm['quickCount'] == 0 and not adm['hasExcelBtn'] and not adm['hasPerfBtn'] and adm['hasQuickText'] is False, adm)
            check('%s-3c 관리자 창 탭 2개 · 카드 화면 안에 들어옴(가로 넘침 없음)' % tag,
                  adm['tabs'] == 2 and adm['card'] and adm['card']['y'] >= 0 and adm['card']['b'] <= adm['vh'] + 1
                  and adm['card']['x'] >= -1 and adm['card']['r'] <= adm['vw'] + 1 and not adm['docOverflowX'],
                  [adm['tabs'], adm['card'], adm['docOverflowX']])
            shot2 = os.path.join(OUT, 'posco-m-admin-window-no-quick-%s-20261219.png' % tag)
            await pg.screenshot(path=shot2)
            print('     screenshot:', shot2)
            await pg.evaluate("() => { try { document.getElementById('jgClose').click(); } catch(e) {} }")
            await pg.wait_for_timeout(300)

            # ── 3) 달력 — ? 도움말 버튼 없음 ───────────────────────────────
            cal = await pg.evaluate("""() => {
              const d = new Date(Date.now() + 9*3600000);
              const day = d.getUTCFullYear() + '-' + String(d.getUTCMonth()+1).padStart(2,'0') + '-' + String(d.getUTCDate()).padStart(2,'0');
              if (typeof window.jisuCalOpenDay === 'function') window.jisuCalOpenDay(day);
              return day;
            }""")
            await pg.wait_for_timeout(500)
            calinfo = await pg.evaluate("""() => {
              const m = document.getElementById('calModal');
              const vis = el => { if (!el) return false; const c = getComputedStyle(el), b = el.getBoundingClientRect(); return c.display !== 'none' && c.visibility !== 'hidden' && b.width > 0 && b.height > 0; };
              const single = document.getElementById('czSingleView');
              const box = document.querySelector('#calModal .cal-box');
              const bb = box ? box.getBoundingClientRect() : null;
              const qBtns = [...document.querySelectorAll('#calModal button')].filter(b => (b.textContent || '').trim() === '?');
              const sb = single ? single.getBoundingClientRect() : null;
              return {
                open: !!(m && !m.hidden), helpCount: document.querySelectorAll('#calHelpWrap, #calHelpBtn, #calHelpBody').length,
                qBtnCount: qBtns.length, singleVisible: vis(single),
                box: bb ? {x: bb.x, y: bb.y, r: bb.right, b: bb.bottom, w: bb.width, h: bb.height} : null,
                singleRect: sb ? {x: sb.x, y: sb.y, r: sb.right, b: sb.bottom} : null,
                vw: innerWidth, vh: innerHeight,
                docOverflowX: document.documentElement.scrollWidth > innerWidth + 1
              };
            }""")
            check('%s-4a 달력 열림' % tag, bool(cal) and calinfo['open'] and calinfo['singleVisible'], [cal, calinfo])
            check('%s-4b 달력에 ? 도움말 버튼(#calHelpWrap/#calHelpBtn/#calHelpBody) 없음 · 달력 안 ? 버튼 0' % tag,
                  calinfo['helpCount'] == 0 and calinfo['qBtnCount'] == 0, calinfo)
            check('%s-4c 달력 카드 화면 안에 들어옴(가로 넘침 없음)' % tag,
                  calinfo['box'] and calinfo['box']['x'] >= -1 and calinfo['box']['r'] <= calinfo['vw'] + 1
                  and calinfo['box']['y'] >= -1 and not calinfo['docOverflowX'], [calinfo['box'], calinfo['docOverflowX']])
            shot3 = os.path.join(OUT, 'posco-m-calendar-no-help-%s-20261219.png' % tag)
            await pg.screenshot(path=shot3)
            print('     screenshot:', shot3)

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
