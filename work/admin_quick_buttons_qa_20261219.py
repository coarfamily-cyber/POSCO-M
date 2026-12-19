# -*- coding: utf-8 -*-
"""POSCO-M 관리자 창 전용 엑셀·실적 버튼 복원 — 격리 Chromium 자가검증 (2026-12-19)

수뽕 님 선택 카드 #54424 "관리자 창 안에만 보이게 하기"
확인 항목 (PC 1440×900 · 모바일 412×915)
  1) 상단 헤더 #xlsxDoneBtn · #perfBtn 은 계속 안 보인다(display: none)
  2) 관리자 창(#jgAdmin) 안 [📊 엑셀 보고서] · [📈 주간/월간 실적] 버튼이 보이고 깨짐 없음
  3) [📈 주간/월간 실적] 클릭 → 실적 모달 열림 · 내부 #pfPptBtn 보임
  4) [📊 엑셀 보고서] 클릭 → 다운로드 확인창 정상 표시(취소로 닫음) · console error / pageerror 0
  5) 스크린샷 증적 저장 (downloads/)

github.io 밖 http(s) 는 전부 차단한다(운영 Firebase·푸시·ntfy·CDN 으로 나가지 않음).

  LD_LIBRARY_PATH=/workspace/tmp/libs python3 work/admin_quick_buttons_qa_20261219.py [--live]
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
  localStorage.setItem('jisu-admin-session-v1', JSON.stringify({role:'dev', id:'7777', sid:'qa-admin-quick-20261219', device:'desktop', at:Date.now()}));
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

            # 1) 상단 헤더 버튼은 계속 숨김
            head = await pg.evaluate("""() => {
              const g = id => document.getElementById(id);
              const d = el => el ? getComputedStyle(el).display : 'MISSING';
              const r = el => el ? (() => { const b = el.getBoundingClientRect(); return {w: b.width, h: b.height, vis: !!(b.width && b.height)}; })() : null;
              return { xlsx: d(g('xlsxDoneBtn')), perf: d(g('perfBtn')), xlsxRect: r(g('xlsxDoneBtn')), perfRect: r(g('perfBtn')) };
            }""")
            check('%s-1a 상단 엑셀 버튼 숨김' % tag, head['xlsx'] == 'none' and not head['xlsxRect']['vis'], head)
            check('%s-1b 상단 실적 버튼 숨김' % tag, head['perf'] == 'none' and not head['perfRect']['vis'], head)

            # 2) 관리자 창 열기
            opened = await pg.evaluate("""() => {
              try { if (window.JISU_LOGIN && window.JISU_LOGIN.openPanel) { window.JISU_LOGIN.openPanel(); return true; } } catch(e) {}
              return false;
            }""")
            await pg.wait_for_timeout(500)
            adm = await pg.evaluate("""() => {
              const adm = document.getElementById('jgAdmin');
              const q = document.querySelector('#jgAdmin .jg-quick');
              const qx = document.getElementById('jgQuickExcel'), qp = document.getElementById('jgQuickPerf');
              const rect = el => el ? (() => { const b = el.getBoundingClientRect(); return {x:b.x, y:b.y, w:b.width, h:b.height, r:b.right, b:b.bottom}; })() : null;
              const cs = el => el ? getComputedStyle(el) : null;
              const vis = el => { if (!el) return false; const c = cs(el); const b = el.getBoundingClientRect(); return c.display !== 'none' && c.visibility !== 'hidden' && b.width > 0 && b.height > 0; };
              const centerVisible = el => { if (!el) return false; const b = el.getBoundingClientRect(); const x = b.x + b.width/2, y = b.y + b.height/2; const hit = document.elementFromPoint(x, y); return !!(hit && (hit === el || el.contains(hit) || hit.contains(el))); };
              const card = document.querySelector('#jgAdmin .jg-adm');
              const cb = card ? card.getBoundingClientRect() : null;
              return {
                open: !!(adm && adm.classList.contains('on')),
                qDisplay: q ? cs(q).display : null,
                qxDisplay: cs(qx) ? cs(qx).display : null, qpDisplay: cs(qp) ? cs(qp).display : null,
                qRect: rect(q), qxRect: rect(qx), qpRect: rect(qp),
                qxVis: vis(qx), qpVis: vis(qp),
                qxCenter: centerVisible(qx), qpCenter: centerVisible(qp),
                qxText: qx ? qx.textContent.trim() : null, qpText: qp ? qp.textContent.trim() : null,
                qxClip: qx ? (qx.scrollWidth > qx.clientWidth + 1) : null, qpClip: qp ? (qp.scrollWidth > qp.clientWidth + 1) : null,
                card: cb ? {x: cb.x, y: cb.y, r: cb.right, b: cb.bottom, w: cb.width, h: cb.height} : null,
                vw: innerWidth, vh: innerHeight,
                docOverflowX: document.documentElement.scrollWidth > innerWidth + 1
              };
            }""")
            check('%s-2a 관리자 창 열림' % tag, opened and adm['open'], adm)
            check('%s-2b .jg-quick 표시(flex)' % tag, adm['qDisplay'] == 'flex', adm['qDisplay'])
            check('%s-2c 엑셀 보고서 버튼 보임(display/rect/최상위 히트)' % tag, adm['qxVis'] and adm['qxCenter'] and '엑셀 보고서' in (adm['qxText'] or ''), adm)
            check('%s-2d 주간/월간 실적 버튼 보임(display/rect/최상위 히트)' % tag, adm['qpVis'] and adm['qpCenter'] and '주간/월간 실적' in (adm['qpText'] or ''), adm)
            check('%s-2e 두 버튼 44px 이상·글자 잘림 없음·겹침 없음' % tag,
                  adm['qxRect'] and adm['qpRect'] and adm['qxRect']['h'] >= 44 and adm['qpRect']['h'] >= 44
                  and not adm['qxClip'] and not adm['qpClip']
                  and (adm['qpRect']['x'] >= adm['qxRect']['r'] - 0.5 or adm['qpRect']['y'] >= adm['qxRect']['b'] - 0.5),
                  [adm['qxRect'], adm['qpRect'], adm['qxClip'], adm['qpClip']])
            check('%s-2f 관리자 카드·화면 안에 들어옴(가로 넘침 없음)' % tag,
                  adm['card'] and adm['qxRect'] and adm['qpRect']
                  and adm['qxRect']['x'] >= adm['card']['x'] - 1 and adm['qpRect']['r'] <= adm['card']['r'] + 1
                  and adm['qxRect']['y'] >= 0 and adm['qpRect']['b'] <= adm['vh']
                  and not adm['docOverflowX'],
                  adm)

            shot = os.path.join(OUT, 'posco-m-admin-quick-buttons-%s-20261219.png' % tag)
            await pg.screenshot(path=shot)
            print('     screenshot:', shot)

            # 3) 주간/월간 실적 클릭 → 실적 모달 + #pfPptBtn 보임
            await pg.click('#jgQuickPerf')
            await pg.wait_for_timeout(700)
            perf = await pg.evaluate("""() => {
              const m = document.getElementById('perfModal');
              const p = document.getElementById('pfPptBtn');
              const c = p ? getComputedStyle(p) : null;
              const b = p ? p.getBoundingClientRect() : null;
              const sheets = document.querySelectorAll('#pfSlide .jpr-sheet').length;
              const hit = (p && b) ? document.elementFromPoint(b.x + b.width/2, b.y + b.height/2) : null;
              return {
                hidden: m ? m.hidden : null,
                sheets: sheets,
                pptDisplay: c ? c.display : null,
                pptRect: b ? {x:b.x, y:b.y, w:b.width, h:b.height, r:b.right, b:b.bottom} : null,
                pptHit: !!(hit && (hit === p || p.contains(hit))),
                pptCenterSelf: !!(hit && (hit === p || p.contains(hit) || hit.contains(p))),
                vw: innerWidth, vh: innerHeight,
                admOn: document.getElementById('jgAdmin').classList.contains('on')
              };
            }""")
            check('%s-3a 실적 클릭 → 관리자 창 닫힘·실적 모달 열림(11장)' % tag,
                  perf['admOn'] is False and perf['hidden'] is False and perf['sheets'] == 11, perf)
            check('%s-3b 실적 모달 #pfPptBtn 보임(display·rect·히트)' % tag,
                  perf['pptDisplay'] not in ('none', None) and perf['pptRect'] and perf['pptRect']['w'] > 0 and perf['pptRect']['h'] > 0 and perf['pptCenterSelf'], perf)
            check('%s-3c #pfPptBtn 화면 안에 들어옴' % tag,
                  perf['pptRect'] and perf['pptRect']['x'] >= 0 and perf['pptRect']['r'] <= perf['vw'] and perf['pptRect']['y'] >= 0 and perf['pptRect']['b'] <= perf['vh'], perf['pptRect'])
            shot2 = os.path.join(OUT, 'posco-m-admin-quick-perf-ppt-%s-20261219.png' % tag)
            await pg.screenshot(path=shot2)
            print('     screenshot:', shot2)
            await pg.click('#pfClose')
            await pg.wait_for_timeout(300)

            # 4) 엑셀 보고서 클릭 → 다운로드 확인창
            await pg.evaluate("() => { window.JISU_LOGIN.openPanel(); }")
            await pg.wait_for_timeout(400)
            await pg.click('#jgQuickExcel')
            await pg.wait_for_timeout(700)
            excel = await pg.evaluate("""() => {
              const dl = document.getElementById('dlConfirmModal');
              const t = document.getElementById('dlConfirmTitle');
              const adm = document.getElementById('jgAdmin');
              return { open: !!(dl && dl.classList.contains('is-open')), title: t ? t.textContent : null, admOn: adm ? adm.classList.contains('on') : null };
            }""")
            check('%s-4a 엑셀 클릭 → 관리자 창 닫힘·다운로드 확인창 열림(일일 보고서)' % tag,
                  excel['admOn'] is False and excel['open'] and '일일 보고서' in (excel['title'] or ''), excel)
            cancel = await pg.query_selector('#dlConfirmCancel')
            if cancel:
                await cancel.click()
                await pg.wait_for_timeout(200)
            shot3 = os.path.join(OUT, 'posco-m-admin-quick-excel-%s-20261219.png' % tag)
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
