# -*- coding: utf-8 -*-
"""POSCO-M P0 긴급 버그·보안 묶음 — 격리 Chromium QA (2026-12-22)

확인 항목 (PC 1440×900)
 ① JISU/index.html — 7777 세션 role 'dev' 유지 · 관리자 창 reset-phone 노출 · window.JISU_LOGIN.state 에 adminCreds 없음
 ② JISU/warehouse-3d.html — showTip phSrc Stored XSS 페이로드가 img 로 들어가지 않고 실행되지 않음 · 정상 data:image 는 표시
 ③ JISU/admin-kpi-kakao.html — csvSafeCell 동작 · CSV 내보내기에서 =,+,-,@ 시작 셀이 ' 로 무력화됨
 ④ pageerror 0 · 콘솔 error 0(차단 외부 제외) · 외부 요청 전건 route.abort() → 운영 DB·푸시·ntfy 0
 ⑤ 스크린샷: downloads/posco-m-p0-{index,warehouse,kpi}-20261222.png

  로컬(기본): file:// 로컬 파일 · --live: GitHub Pages 라이브(외부는 그대로 차단)
  LD_LIBRARY_PATH=/workspace/tmp/libs python3 work/p0_security_qa_20261222.py [--live]
"""
import asyncio, json, os, re, sys
from playwright.async_api import async_playwright

ROOT = '/workspace/repos/POSCO-M'
LOCAL_BASE = 'file://' + ROOT + '/JISU/'
LIVE_BASE = 'https://coarfamily-cyber.github.io/POSCO-M/JISU/'
LIVE_MODE = '--live' in sys.argv
BASE = LIVE_BASE if LIVE_MODE else LOCAL_BASE
OUT = '/workspace/downloads'
os.makedirs(OUT, exist_ok=True)
RESULT = []
TAG = 'live' if LIVE_MODE else 'local'

ADMIN_INIT = """
(() => {
  try {
    localStorage.setItem('jisu-admin-session-v1', JSON.stringify({role:'dev', id:'7777', sid:'qa-p0-20261222', device:'desktop', at:Date.now()}));
    localStorage.setItem('jisu-auth-users-v1', JSON.stringify({
      u_qa1: {name:'피치작업자', zone:'pitch', crew:'1조', photo:'', status:'approved', at:1000, approvedAt:1000}
    }));
  } catch (e) {}
})();
"""

KPI_INIT = """
(() => {
  try {
    const orig = URL.createObjectURL;
    URL.createObjectURL = function (b) { try { window.__lastCsvBlob = b; } catch (_) {} return orig.call(URL, b); };
    /* 로컬 파일(Firebase SDK 차단)에서는 시뮬레이션 폴백이 뜬다 */
    localStorage.removeItem('posco_jisu_kpi_theme');
    localStorage.removeItem('jisu-admin-session-v1');
  } catch (e) {}
})();
"""

FAKE_DATE_JS = """
(() => {
  try {
    const RealDate = Date;
    let fixed = null;
    window.__setNow = (iso) => { fixed = new RealDate(iso).getTime(); };
    class FakeDate extends RealDate {
      constructor(...a) { if (!a.length && fixed != null) super(fixed); else super(...a); }
      static now() { return fixed != null ? fixed : RealDate.now(); }
    }
    FakeDate.parse = RealDate.parse; FakeDate.UTC = RealDate.UTC;
    window.Date = FakeDate;
  } catch (e) {}
})();
"""


def check(name, ok, detail=''):
    RESULT.append({'name': name, 'ok': bool(ok), 'detail': str(detail)[:800]})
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

    async def kill_pwa(pg):
        try:
            await pg.evaluate("() => { const b = document.getElementById('jisuPwaBanner'); if (b && b.parentNode) b.parentNode.removeChild(b); }")
        except Exception:
            pass

    async def new_page(browser, tag, vp, init_js, url):
        ctx = await browser.new_context(viewport=vp, device_scale_factor=1)
        pg = await ctx.new_page()
        wire_errors(pg, tag)
        await pg.route(re.compile(r'^https?://'), route_handler)
        await pg.add_init_script(init_js)
        await pg.goto(url, wait_until='load')
        await pg.wait_for_timeout(3400)
        await kill_pwa(pg)
        return ctx, pg

    async with async_playwright() as p:
        browser = await p.chromium.launch(args=['--no-sandbox'])

        # ══ ① JISU/index.html — 7777 dev 세션 · adminCreds 비노출 · reset-phone ═════════
        ctx, pg = await new_page(browser, 'index', {'width': 1440, 'height': 900}, ADMIN_INIT, BASE + 'index.html')
        idx_state = await pg.evaluate("""() => {
          const api = window.JISU_LOGIN;
          const s = api ? api.adminSession() : null;
          const st = api ? api.state : null;
          if (api) { try { api.openPanel(); } catch (e) {} }
          return {
            hasApi: !!api, session: s ? {role:s.role, id:s.id, device:s.device} : null,
            stateHasAdminCreds: !!(st && Object.prototype.hasOwnProperty.call(st, 'adminCreds')),
            adminCredsType: st ? typeof st.adminCreds : 'no-state',
            panelOn: !!(document.getElementById('jgAdmin') && document.getElementById('jgAdmin').classList.contains('on')),
            resetPhone: !!document.querySelector('#jgAdmin [data-jg-act="reset-phone"]'),
            gateOn: !!(document.getElementById('jgGate') && document.getElementById('jgGate').classList.contains('on'))
          };
        }""")
        await pg.wait_for_timeout(500)
        check('I-1 index 로드 · 7777 세션이 role dev 로 유지', idx_state.get('hasApi') and idx_state.get('session') and idx_state['session']['role'] == 'dev' and idx_state['session']['id'] == '7777', idx_state)
        check('I-2 window.JISU_LOGIN.state 에 adminCreds 평문 비밀번호 없음', idx_state.get('stateHasAdminCreds') is False and idx_state.get('adminCredsType') == 'undefined', idx_state)
        check('I-3 관리자 창 열림 · reset-phone 버튼 노출(role dev 조건 도달)', idx_state.get('panelOn') and idx_state.get('resetPhone'), idx_state)
        idx_overflow = await pg.evaluate("Math.max(0, Math.round(document.documentElement.scrollWidth - window.innerWidth))")
        check('I-4 index 가로 넘침 0', idx_overflow == 0, idx_overflow)
        await pg.screenshot(path=os.path.join(OUT, 'posco-m-p0-index-20261222.png'))
        await ctx.close()

        # ══ ② warehouse-3d.html — showTip phSrc XSS 차단 ════════════════════════════
        ctx, pg = await new_page(browser, 'warehouse', {'width': 1440, 'height': 900}, '', BASE + 'warehouse-3d.html')
        wh_ready = await pg.evaluate("() => !!(window.__wh3d && window.__wh3d.ready)")
        check('W-1 warehouse-3d 로드 · __wh3d.ready', wh_ready)
        # hover 미디어 쿼리가 hover 가능으로 인식되는지 확인(헤드리스 기본 데스크톱)
        hm = await pg.evaluate("() => window.matchMedia && window.matchMedia('(hover:none)').matches")
        # 1) 악성 페이로드 — phSrc 가 속성 탈출을 시도해도 img 가 생기거나 onerror 가 실행되면 실패
        xss = await pg.evaluate("""async () => {
          const wh = window.__wh3d; const d = wh.data();
          const b = d.bays.find(x => x && x.status !== 'empty' && x.item) || d.bays[0];
          b.photos = ['x" onerror="window.__xss=1'];
          const el = document.querySelector('button.map-cell[data-id="' + b.id + '"]');
          if (!el) return {err:'no-cell', id:b.id};
          el.dispatchEvent(new MouseEvent('mouseenter', {bubbles:false, clientX:120, clientY:120}));
          await new Promise(r => setTimeout(r, 350));
          const tip = document.getElementById('hoverTip');
          const r = {id:b.id, display: tip ? tip.style.display : null, imgs: tip ? tip.querySelectorAll('img').length : -1,
                     html: tip ? tip.innerHTML.slice(0, 240) : '', xss: window.__xss || 0};
          el.dispatchEvent(new MouseEvent('mouseleave', {bubbles:false}));
          return r;
        }""")
        check('W-2 showTip 악성 phSrc — img 0개 · onerror 미실행(Stored XSS 차단)', xss.get('imgs') == 0 and not xss.get('xss') and 'onerror' not in str(xss.get('html', '')), {**xss, 'hoverNone': hm})
        # 2) 정상 data:image 는 그대로 표시
        tiny_png = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8AAAwAB/wD/8QAAAABJRU5ErkJggg=='
        okimg = await pg.evaluate("""async (src) => {
          const wh = window.__wh3d; const d = wh.data();
          const b = d.bays.find(x => x && x.status !== 'empty' && x.item) || d.bays[0];
          b.photos = [src];
          const el = document.querySelector('button.map-cell[data-id="' + b.id + '"]');
          if (!el) return {err:'no-cell'};
          el.dispatchEvent(new MouseEvent('mouseenter', {bubbles:false, clientX:120, clientY:120}));
          await new Promise(r => setTimeout(r, 350));
          const tip = document.getElementById('hoverTip');
          const img = tip ? tip.querySelector('img') : null;
          const r = {imgs: tip ? tip.querySelectorAll('img').length : -1, srcHead: img ? String(img.getAttribute('src')||'').slice(0, 30) : '', xss: window.__xss || 0};
          el.dispatchEvent(new MouseEvent('mouseleave', {bubbles:false}));
          return r;
        }""", tiny_png)
        check('W-3 showTip 정상 data:image/png 는 표시(기능 유지)', okimg.get('imgs') == 1 and str(okimg.get('srcHead', '')).startswith('data:image/png'), okimg)
        await pg.screenshot(path=os.path.join(OUT, 'posco-m-p0-warehouse-20261222.png'))
        await ctx.close()

        # ══ ③ admin-kpi-kakao.html — csvSafeCell · CSV 수식 무력화 ═════════════════════
        ctx, pg = await new_page(browser, 'kpi', {'width': 1440, 'height': 900}, KPI_INIT, BASE + 'admin-kpi-kakao.html')
        csv_fn = await pg.evaluate("""() => {
          const f = window.csvSafeCell;
          if (typeof f !== 'function') return {missing:true};
          return {eq: f('=1+1'), plus: f('+1'), minus: f('-1'), at: f('@SUM(A1)'), tab: f('\\tx'), cr: f('\\rx'), plain: f('A구역'), quote: f('a"b')};
        }""")
        ok_fn = (not csv_fn.get('missing')) and csv_fn.get('eq') == '"\'=1+1"' and csv_fn.get('plus') == '"\'+1"' and csv_fn.get('minus') == '"\'-1"' \
            and csv_fn.get('at') == '"\'@SUM(A1)"' and csv_fn.get('tab') == '"\'\tx"' and csv_fn.get('cr') == '"\'\rx"' and csv_fn.get('plain') == '"A구역"' and csv_fn.get('quote') == '"a""b"'
        check('K-1 csvSafeCell — =,+,-,@,탭,CR 시작 셀에 \' 접두 · 일반 셀은 그대로', ok_fn, csv_fn)
        await pg.wait_for_timeout(600)
        await pg.click('#btn-export-csv')
        await pg.wait_for_timeout(600)
        csv_text = await pg.evaluate("async () => { try { return window.__lastCsvBlob ? await window.__lastCsvBlob.text() : ''; } catch (e) { return 'ERR:' + e; } }")
        # 모든 셀이 "..." 로 감싸이고, 따옴표 안 첫 글자가 =,+,-,@ 이면 앞에 ' 가 있어야 한다
        bad_cells = []
        if csv_text and not csv_text.startswith('ERR:'):
            body = csv_text.lstrip('\ufeff')
            for line in body.split('\r\n'):
                for cell in re.findall(r'"((?:[^"]|"")*)"', line):
                    c = cell.replace('""', '"')
                    if c[:1] in ('=', '+', '-', '@') and not c.startswith("'"):
                        bad_cells.append(c[:40])
        check('K-2 CSV 내보내기 — 수식 문자로 시작하는 미이스케이프 셀 0개', bool(csv_text) and not csv_text.startswith('ERR:') and len(bad_cells) == 0, {'len': len(csv_text), 'bad': bad_cells[:5], 'head': str(csv_text)[:120]})
        check('K-3 CSV 내보내기 — 수식 셀이 \' 접두 텍스트로 변환됨', "'=" in str(csv_text), str(csv_text)[:240])
        await pg.screenshot(path=os.path.join(OUT, 'posco-m-p0-kpi-20261222.png'))
        await ctx.close()

        await browser.close()

    check('E-1 pageerror 0', len(errors) == 0, errors[:5])
    # 로컬 file:// 에서는 외부 CDN 차단으로 발생하는 네트워크 콘솔 오류는 blocked 로 분류되어 errors 에 안 들어간다
    check('E-2 콘솔 error 0(차단 외부 제외)', len([e for e in errors if 'console' in e]) == 0, errors[:5])
    # 모든 외부 요청(운영 RTDB·CDN 포함)은 route.abort() 로 차단됐다 — 쓰기(POST/PUT/PATCH/DELETE)·푸시·ntfy 발송 시도 0
    bad_writes = [a for a in attempted if a['m'] in ('POST', 'PUT', 'PATCH', 'DELETE') or '/api/push' in a['u'] or 'ntfy' in a['u']]
    check('E-3 외부 요청 전건 차단(운영 DB 쓰기·푸시·ntfy 시도 0)', len(bad_writes) == 0, {'attempted': len(attempted), 'blockedSample': attempted[:5]})

    passed = sum(1 for r in RESULT if r['ok'])
    summary = {'mode': TAG, 'passed': passed, 'total': len(RESULT), 'results': RESULT,
               'errors': errors[:10], 'blocked': blocked[:10], 'attempted': attempted[:20]}
    with open('/workspace/tmp/p0qa/p0_security_qa_%s.json' % TAG, 'w', encoding='utf-8') as f:
        json.dump(summary, f, ensure_ascii=False, indent=2)
    print('\nP0 QA %s: %d/%d PASS' % (TAG, passed, len(RESULT)))
    sys.exit(0 if passed == len(RESULT) else 1)


if __name__ == '__main__':
    asyncio.run(main())
