# -*- coding: utf-8 -*-
"""POSCO-M 12-21 KPI · 카카오 알림톡 Dry-Run(07:50 1회) — 격리 Chromium QA (2026-12-21)

확인 항목 (PC 1440×900 · 모바일 412×915)
  A  admin-kpi-kakao.html (PC)
     - 로드·제목·데이터 모드(sim 폴백, Firebase SDK 차단 시) · 카드 6개 · 차트 캔버스 2개(실제 픽셀) · 히트맵 48셀 · 랭킹 6행
     - 탭 전환(KPI↔카카오↔로그) · 템플릿 카드 5종 · Dry-Run 테스트 발송(정상→DRY_RUN_OK, 즉시 재클릭→BLOCKED_COOLDOWN)
     - 로그 필터 · 테마 전환 · 페이로드 미리보기 모달 · 수동 조정(감사 로그 기록) · 가로 넘침 0
  B  JISU/index.html 관리자 창 (PC) — loginBtn → #jgAdmin 열림 → KPI 링크(#jgKpiLink, 새 창) 표시·클릭 시 새 탭 열림
     · 기존 [data-jg-tab] 탭 2개 유지 · 가로 넘침 0
  C  모바일 412 — admin-kpi-kakao.html 로드·넘침 0·탭 전환·캔버스 / index.html 관리자 창 KPI 링크 가시·넘침 0
  E  pageerror 0 · 콘솔 error 0(차단 외부 제외) · /api/push·ntfy·kakao-notify·공급자 API·DB 쓰기 요청 0 (모든 외부 route.abort)
  S  스크린샷 3장 — PC KPI 대시보드 · 모바일 412 KPI 대시보드 · 모바일 412 관리자 창 KPI 링크
  L  --live : 라이브 SHA256 일치(admin-kpi-kakao.html, index.html) + 라이브 DOM 검사

  로컬(기본): ORIGIN 요청을 로컬 저장소 파일로 응답(격리).
    LD_LIBRARY_PATH=/workspace/tmp/libs python3 work/kpi_kakao_qa_20261221.py
  라이브: --live
    LD_LIBRARY_PATH=/workspace/tmp/libs python3 work/kpi_kakao_qa_20261221.py --live
"""
import asyncio, hashlib, json, os, re, sys, time, urllib.request
from playwright.async_api import async_playwright

ROOT = '/workspace/repos/POSCO-M'
LIVE = '--live' in sys.argv
ORIGIN = 'https://coarfamily-cyber.github.io/POSCO-M/JISU/'
KPI_URL = ORIGIN + 'admin-kpi-kakao.html'
OUT = '/workspace/downloads'
os.makedirs(OUT, exist_ok=True)
RESULT = []


def check(name, ok, detail=''):
    RESULT.append({'name': name, 'ok': bool(ok), 'detail': str(detail)[:1200]})
    print(('OK   ' if ok else 'FAIL ') + name + ((' — ' + str(detail)[:260]) if detail else ''))


def init_admin():
    return ("try{"
            "var d=new Date(Date.now()+9*3600000);"
            "sessionStorage.setItem('jisu-auto-excel-asked',d.getUTCFullYear()+'-'+String(d.getUTCMonth()+1).padStart(2,'0')+'-'+String(d.getUTCDate()).padStart(2,'0')+(d.getUTCHours()>=18?'-pm':'-am'));"
            "localStorage.setItem('jisu-admin-session-v1',JSON.stringify({role:'dev',id:'7777',sid:'qa-kpi-kakao-20261221',device:'desktop',at:1}));"
            "localStorage.setItem('jisu-user','김지수');"
            "localStorage.removeItem('jisu-chief-key');"
            "}catch(e){}")


async def main():
    errors, blocked, attempted = [], [], []

    async def route_handler(route):
        req = route.request
        u = req.url
        if LIVE:
            if u.startswith(ORIGIN):
                await route.continue_()
                return
        else:
            if u.startswith(ORIGIN):
                rel = u[len(ORIGIN):].split('?')[0].split('#')[0] or 'index.html'
                fp = os.path.join(ROOT, 'JISU', rel)
                if os.path.isfile(fp):
                    if fp.endswith('.html'):
                        ct = 'text/html; charset=utf-8'
                    elif fp.endswith('.js'):
                        ct = 'application/javascript; charset=utf-8'
                    elif fp.endswith(('.json', '.webmanifest')):
                        ct = 'application/json'
                    elif fp.endswith('.png'):
                        ct = 'image/png'
                    elif fp.endswith('.webp'):
                        ct = 'image/webp'
                    else:
                        ct = 'application/octet-stream'
                    with open(fp, 'rb') as f:
                        await route.fulfill(status=200, content_type=ct, body=f.read())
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
                txt = m.text[:240]
                if 'Failed to load resource' in txt or 'ERR_FAILED' in txt or 'net::ERR' in txt or 'ERR_ABORTED' in txt:
                    blocked.append('%s: %s' % (t, txt))
                else:
                    errors.append('%s-console: %s' % (t, txt))
        pg.on('console', on_console)

    async def new_ctx(browser, tag, vp, mobile):
        ctx = await browser.new_context(viewport=vp, device_scale_factor=2 if mobile else 1, is_mobile=mobile, has_touch=mobile)
        await ctx.route(re.compile(r'^https?://'), route_handler)
        return ctx

    async def open_kpi(ctx, tag):
        pg = await ctx.new_page()
        wire(pg, tag)
        await pg.goto(KPI_URL + '?qa=' + str(int(time.time())), wait_until='load')
        await pg.wait_for_timeout(900)
        return pg

    async def kill_pwa(pg):
        try:
            await pg.evaluate("() => { const b = document.getElementById('jisuPwaBanner'); if (b && b.parentNode) b.parentNode.removeChild(b); }")
        except Exception:
            pass

    async def open_dashboard(ctx, tag):
        pg = await ctx.new_page()
        wire(pg, tag)
        await pg.add_init_script(init_admin())
        await pg.goto(ORIGIN + '?qa=' + str(int(time.time())), wait_until='load')
        await pg.wait_for_timeout(4200)
        await kill_pwa(pg)
        await pg.wait_for_timeout(300)
        return pg

    async def open_admin_panel(pg):
        await pg.evaluate("() => { const b = document.getElementById('loginBtn'); if (b) b.click(); }")
        await pg.wait_for_timeout(500)
        if not await pg.evaluate("() => !!(document.getElementById('jgAdmin') && document.getElementById('jgAdmin').classList.contains('on'))"):
            await pg.evaluate("() => { if (window.JISU_LOGIN && window.JISU_LOGIN.openPanel) window.JISU_LOGIN.openPanel(); }")
            await pg.wait_for_timeout(500)

    KPI_PROBE = r"""() => {
      const api = window.KPI_ADMIN_API;
      const q = (s) => document.querySelector(s);
      const qa = (s) => Array.from(document.querySelectorAll(s));
      const canvasInfo = (id) => {
        const c = document.getElementById(id); if (!c) return null;
        let drawn = 0;
        try {
          const ctx = c.getContext('2d'); const d = ctx.getImageData(0, 0, c.width, c.height).data;
          for (let i = 3; i < d.length; i += 4) { if (d[i] !== 0) { drawn++; if (drawn > 50) break; } }
        } catch (e) {}
        return { w: c.width, h: c.height, drawn };
      };
      return {
        title: document.title,
        mode: api ? api.getMode() : null,
        bodyMode: document.body.dataset.kpiMode,
        badge: (document.getElementById('kpi-mode-badge') || {}).textContent || '',
        dryrun: (document.getElementById('dryrun-badge') || {}).textContent || '',
        cards: qa('#kpi-cards-grid .kpi-stat').length,
        firstCard: (q('#kpi-cards-grid .value') || {}).textContent || '',
        heatCells: qa('#heatmap-container .kpi-heat-cell').length,
        heatZones: qa('#heatmap-container .kpi-heat-z').length,
        rankingRows: qa('#ranking-tbody tr').length,
        tplCards: qa('#templates-grid .kpi-tpl-card').length,
        notifyRows: qa('#notify-logs-tbody tr').length,
        auditRows: qa('#audit-logs-tbody tr').length,
        trend: canvasInfo('trendChart'),
        shift: canvasInfo('shiftChart'),
        overflow: Math.max(0, Math.round(document.documentElement.scrollWidth - window.innerWidth)),
        logCount: api ? api.state.notifyLogs.length : -1,
        auditCount: api ? api.state.auditLogs.length : -1,
        theme: document.documentElement.getAttribute('data-theme'),
        hasApi: !!api,
        clock: (document.getElementById('live-kst-clock') || {}).textContent || '',
        shiftBadge: (document.getElementById('live-shift-badge') || {}).textContent || '',
      };
    }"""

    async with async_playwright() as p:
        browser = await p.chromium.launch(args=['--no-sandbox'])

        # ══ A. PC 1440×900 — admin-kpi-kakao.html ═══════════════════════════════
        ctx = await new_ctx(browser, 'pc-kpi', {'width': 1440, 'height': 900}, False)
        pg = await open_kpi(ctx, 'pc-kpi')
        pr = await pg.evaluate(KPI_PROBE)
        check('A-1 제목·시뮬레이션 폴백(sim)·API 노출',
              ('KPI' in pr['title']) and pr['mode'] == 'sim' and pr['hasApi'] and pr['bodyMode'] == 'sim' and '미리보기' in pr['badge'] and 'Dry-Run' in pr['dryrun'],
              pr)
        check('A-2 KPI 카드 6개·히트맵 48셀(6구역×8)·랭킹 6행·시계/교대 표시',
              pr['cards'] == 6 and pr['firstCard'].strip() != '' and pr['heatZones'] == 6 and pr['heatCells'] == 48 and pr['rankingRows'] == 6 and 'KST' in pr['clock'] and pr['shiftBadge'] != '--조',
              {'cards': pr['cards'], 'first': pr['firstCard'], 'heatCells': pr['heatCells'], 'ranking': pr['rankingRows'], 'clock': pr['clock'], 'shift': pr['shiftBadge']})
        check('A-3 차트 캔버스 2개 실제 렌더(픽셀 50+)',
              bool(pr['trend'] and pr['trend']['w'] > 0 and pr['trend']['drawn'] > 50 and pr['shift'] and pr['shift']['w'] > 0 and pr['shift']['drawn'] > 50),
              {'trend': pr['trend'], 'shift': pr['shift']})
        check('A-4 PC 가로 넘침 0', pr['overflow'] == 0, pr['overflow'])

        # 스크린샷 1 — PC KPI 대시보드 (dark)
        await pg.evaluate("() => window.scrollTo(0, 0)")
        await pg.wait_for_timeout(250)
        shot_pc = os.path.join(OUT, 'posco-m-kpi-kakao-pc-20261221.png')
        await pg.screenshot(path=shot_pc)
        check('S-1 PC 1440×900 KPI 대시보드 스크린샷 저장', os.path.getsize(shot_pc) > 10000, shot_pc)

        # 탭2: 카카오 알림톡 · 템플릿 5종 · Dry-Run 테스트 발송
        await pg.evaluate("() => { document.querySelector('.kpi-tab[data-tab=\"kakao\"]').click(); }")
        await pg.wait_for_timeout(300)
        k2 = await pg.evaluate("() => ({ kakaoHidden: document.getElementById('tab-kakao').classList.contains('hidden'), tpl: document.querySelectorAll('#templates-grid .kpi-tpl-card').length, trig: document.getElementById('test-trigger').options.length, groupRows: document.querySelectorAll('#recipient-groups .kpi-group-row').length, provider: document.getElementById('provider-status').textContent, overflow: Math.max(0, Math.round(document.documentElement.scrollWidth - window.innerWidth)) })")
        check('A-5 카카오 탭 — 템플릿 5종·트리거 5·수신그룹 3·어댑터 Dry-Run 표시·넘침 0',
              k2['kakaoHidden'] is False and k2['tpl'] == 5 and k2['trig'] == 5 and k2['groupRows'] == 3 and 'Dry-Run' in k2['provider'] and k2['overflow'] == 0, k2)

        before = await pg.evaluate("() => ({ n: window.KPI_ADMIN_API.state.notifyLogs.length })")
        await pg.evaluate("""() => {
          document.getElementById('test-trigger').value = 'JISU_SLA_DELAY';
          document.getElementById('test-scenario').value = 'ok';
          document.getElementById('btn-run-dryrun').click();
        }""")
        await pg.wait_for_timeout(350)
        after1 = await pg.evaluate("() => ({ n: window.KPI_ADMIN_API.state.notifyLogs.length, top: window.KPI_ADMIN_API.state.notifyLogs[0] })")
        check('A-6 Dry-Run 테스트 발송 1회 — DRY_RUN_OK 로그 추가·provider dry-run',
              after1['n'] == before['n'] + 1 and after1['top']['status'] == 'DRY_RUN_OK' and after1['top']['provider'] == 'dry-run' and after1['top']['recipientMasked'].startswith('010-****'),
              {'before': before['n'], 'after': after1['n'], 'top': after1['top']})
        await pg.evaluate("() => document.getElementById('btn-run-dryrun').click()")
        await pg.wait_for_timeout(350)
        after2 = await pg.evaluate("() => ({ n: window.KPI_ADMIN_API.state.notifyLogs.length, top: window.KPI_ADMIN_API.state.notifyLogs[0] })")
        check('A-7 즉시 재클릭 — 15초 쿨다운 차단(BLOCKED_COOLDOWN) 로그',
              after2['n'] == after1['n'] + 1 and after2['top']['status'] == 'BLOCKED_COOLDOWN', {'after1': after1['n'], 'after2': after2['n'], 'status': after2['top']['status']})

        # 탭3: 발송 · 감사 로그
        await pg.evaluate("() => { document.querySelector('.kpi-tab[data-tab=\"logs\"]').click(); }")
        await pg.wait_for_timeout(300)
        lg = await pg.evaluate("""() => {
          const rows = () => document.querySelectorAll('#notify-logs-tbody tr').length;
          const all = rows();
          document.querySelector('.status-pill[data-status="FAILED"]').click();
          const failed = rows();
          document.querySelector('.status-pill[data-status="ALL"]').click();
          document.querySelector('[data-log-sub="audit"]').click();
          const auditVisible = !document.getElementById('audit-log-panel').classList.contains('hidden');
          const auditRows = document.querySelectorAll('#audit-logs-tbody tr').length;
          document.querySelector('[data-log-sub="notify"]').click();
          return { logsHidden: document.getElementById('tab-logs').classList.contains('hidden'), all, failed, auditVisible, auditRows, overflow: Math.max(0, Math.round(document.documentElement.scrollWidth - window.innerWidth)) };
        }""")
        check('A-8 로그 탭 — 발송 로그 7건·FAILED 필터 1건·감사 로그 표시·넘침 0',
              lg['logsHidden'] is False and lg['all'] == 7 and lg['failed'] == 1 and lg['auditVisible'] and lg['auditRows'] >= 3 and lg['overflow'] == 0, lg)

        # 테마 토글 · 페이로드 모달 · 수동 조정
        await pg.evaluate("() => { document.querySelector('.kpi-tab[data-tab=\"kpi\"]').click(); document.getElementById('theme-toggle-btn').click(); }")
        await pg.wait_for_timeout(300)
        th = await pg.evaluate("() => ({ theme: document.documentElement.getAttribute('data-theme'), redrawn: document.getElementById('trendChart').width > 0 })")
        check('A-9 테마 전환(light) · 차트 재렌더', th['theme'] == 'light' and th['redrawn'], th)
        await pg.evaluate("() => document.getElementById('theme-toggle-btn').click()")
        await pg.wait_for_timeout(200)

        await pg.evaluate("() => document.getElementById('btn-kakao-summary').click()")
        await pg.wait_for_timeout(200)
        md = await pg.evaluate("() => ({ open: document.getElementById('modal-payload').classList.contains('open'), vis: document.getElementById('payload-visual-preview').textContent, json: document.getElementById('payload-json-preview').textContent })")
        check('A-10 알림톡 요약 미리보기 모달 — 본문·dryRun JSON',
              md['open'] and 'KPI 요약' in md['vis'] and '"dryRun": true' in md['json'] and 'JISU_KPI_SUMMARY' in md['json'], {'open': md['open'], 'vis': md['vis'][:80]})
        await pg.evaluate("() => document.getElementById('close-payload-modal').click()")

        aud_before = await pg.evaluate("() => window.KPI_ADMIN_API.state.auditLogs.length")
        await pg.evaluate("""() => {
          document.getElementById('btn-adjust-kpi').click();
          document.getElementById('adj-zone').value = 'C구역';
          document.getElementById('adj-sla').value = '45';
          document.getElementById('btn-save-adjust').click();
        }""")
        await pg.wait_for_timeout(300)
        adj = await pg.evaluate("() => ({ open: document.getElementById('modal-adjust').classList.contains('open'), limit: window.KPI_ADMIN_API.state.zoneSlaLimit['C구역'], audit: window.KPI_ADMIN_API.state.auditLogs.length, top: window.KPI_ADMIN_API.state.auditLogs[0] })")
        check('A-11 수동 조정 — SLA 45분 반영·감사 로그 +1(SLA_LIMIT_ADJUST)',
              adj['open'] is False and adj['limit'] == 45 and adj['audit'] == aud_before + 1 and adj['top']['action'] == 'SLA_LIMIT_ADJUST', {'limit': adj['limit'], 'audit': adj['audit'], 'top': adj['top']})

        # 필터 변경(오늘/구역) 후에도 깨짐 없음
        fl = await pg.evaluate("""() => {
          const p = document.getElementById('filter-period'); p.value = 'today'; p.dispatchEvent(new Event('change', { bubbles: true }));
          const z = document.getElementById('filter-zone'); z.value = 'C구역'; z.dispatchEvent(new Event('change', { bubbles: true }));
          return { cards: document.querySelectorAll('#kpi-cards-grid .kpi-stat').length, ranking: document.querySelectorAll('#ranking-tbody tr').length, overflow: Math.max(0, Math.round(document.documentElement.scrollWidth - window.innerWidth)), first: document.querySelector('#kpi-cards-grid .value').textContent };
        }""")
        check('A-12 필터(오늘·C구역) — 카드 6·랭킹 1행·넘침 0', fl['cards'] == 6 and fl['ranking'] == 1 and fl['overflow'] == 0 and fl['first'].strip() != '', fl)

        # 실데이터(live) 계산 경로 — DB 쓰기 없이 브라우저 메모리 표본만 주입해 렌더 검증
        lv = await pg.evaluate("""() => {
          const now = new Date(Date.now() + 9 * 3600 * 1000);
          const p2 = (n) => String(n).padStart(2, '0');
          const ymd = now.getUTCFullYear() + '-' + p2(now.getUTCMonth() + 1) + '-' + p2(now.getUTCDate());
          const md = p2(now.getUTCMonth() + 1) + '. ' + p2(now.getUTCDate()) + '. ';
          const api = window.KPI_ADMIN_API;
          api.KPI.mode = 'live'; document.body.dataset.kpiMode = 'live';
          api.state.period = 'today'; api.state.zone = 'ALL'; api.state.shift = 'ALL';
          document.getElementById('filter-period').value = 'today';
          api.KPI.liveData.commands = [
            { id: 'L1', target: 'outbound:L1', kind: 'instruction', text: '출고 L1', day: ymd, at: md + '08:30', completed: true, completedAt: md + '08:55', crew: '1조' },
            { id: 'L2', target: 'inbound', kind: 'instruction', text: '입고', day: ymd, at: md + '10:00', completed: true, short: true, completedAt: md + '10:10', crew: '2조' },
            { id: 'N1', target: '*', kind: 'notice', text: '공지', day: ymd, at: md + '09:00' }
          ];
          api.KPI.liveData.notifyLogs = [{ id: 'nl1', ts: Date.now(), templateKey: 'JISU_KPI_SUMMARY', templateCode: 'JISU_KPI_SUM_001', zone: 'ALL', recipientMasked: '010-****-1042', group: '관리자', provider: 'dry-run', status: 'DRY_RUN_OK', latencyMs: 50, attempts: 1 }];
          api.renderAll();
          const m = api.computeMetrics();
          return { mode: api.getMode(), badge: document.getElementById('kpi-mode-badge').textContent, total: m.totalVol, sla: m.slaRate, avg: m.avgCycleMin, zones: m.zoneStats.map((z) => [z.id, z.total, z.delayRate]), rows: document.querySelectorAll('#ranking-tbody tr').length, heatCells: document.querySelectorAll('#heatmap-container .kpi-heat-cell').length, overflow: Math.max(0, Math.round(document.documentElement.scrollWidth - window.innerWidth)) };
        }""")
        check('A-13 실데이터(live) 계산 경로 — 공지 제외 2건·SLA 50%·평균 17.5분·구역 2·히트맵 16셀·넘침 0',
              lv['mode'] == 'live' and '실데이터' in lv['badge'] and lv['total'] == 2 and lv['sla'] == 50 and lv['avg'] == 17.5
              and [z[0] for z in lv['zones']] == ['inbound', 'outbound'] and lv['rows'] == 2 and lv['heatCells'] == 16 and lv['overflow'] == 0, lv)
        await ctx.close()

        # ══ B. PC — JISU/index.html 관리자 창 KPI 링크 ══════════════════════════
        ctx2 = await new_ctx(browser, 'pc-dash', {'width': 1440, 'height': 900}, False)
        pg2 = await open_dashboard(ctx2, 'pc-dash')
        dash = await pg2.evaluate("""() => ({
          title: document.title,
          tabs: document.querySelectorAll('#jgAdmin [data-jg-tab]').length,
          overflow: Math.max(0, Math.round(document.documentElement.scrollWidth - window.innerWidth)),
          workerOnly: document.documentElement.classList.contains('worker-zone-only') || document.body.classList.contains('worker-zone-only'),
        })""")
        check('B-1 PC 대시보드 로드 — 관리자 화면·가로 넘침 0', '지수 통합 관제 상황실' in dash['title'] and dash['workerOnly'] is False and dash['overflow'] == 0, dash)
        await open_admin_panel(pg2)
        link = await pg2.evaluate("""() => {
          const a = document.getElementById('jgKpiLink');
          const admin = document.getElementById('jgAdmin');
          const r = a ? a.getBoundingClientRect() : null;
          return {
            adminOn: !!(admin && admin.classList.contains('on')),
            exists: !!a,
            href: a ? a.getAttribute('href') : '',
            target: a ? a.getAttribute('target') : '',
            rel: a ? a.getAttribute('rel') : '',
            text: a ? a.textContent.trim() : '',
            visible: !!(a && r && r.width > 0 && r.height > 0 && getComputedStyle(a).visibility !== 'hidden'),
            box: r ? { x: Math.round(r.left), y: Math.round(r.top), w: Math.round(r.width), h: Math.round(r.height) } : null,
            tabs: document.querySelectorAll('#jgAdmin [data-jg-tab]').length,
            overflow: Math.max(0, Math.round(document.documentElement.scrollWidth - window.innerWidth)),
          };
        }""")
        check('B-2 관리자 창 — KPI 링크(#jgKpiLink → admin-kpi-kakao.html, 새 창) 표시·기존 탭 2개 유지·넘침 0',
              link['adminOn'] and link['exists'] and link['href'].endswith('./admin-kpi-kakao.html') and link['target'] == '_blank' and 'noopener' in (link['rel'] or '')
              and link['visible'] and link['box']['w'] > 60 and link['tabs'] == 2 and link['overflow'] == 0, link)
        try:
            async with ctx2.expect_page(timeout=5000) as pinfo:
                await pg2.click('#jgKpiLink')
            pop = await pinfo.value
            wire(pop, 'pc-kpi-popup')
            await pop.wait_for_load_state('load')
            await pop.wait_for_timeout(900)
            popinfo = await pop.evaluate("() => ({ url: location.href, title: document.title, cards: document.querySelectorAll('#kpi-cards-grid .kpi-stat').length, mode: window.KPI_ADMIN_API ? window.KPI_ADMIN_API.getMode() : null })")
            check('B-3 KPI 링크 클릭 → 새 탭으로 admin-kpi-kakao.html 열림(KPI 카드 6개)',
                  'admin-kpi-kakao.html' in popinfo['url'] and 'KPI' in popinfo['title'] and popinfo['cards'] == 6, popinfo)
            await pop.close()
        except Exception as e:
            check('B-3 KPI 링크 클릭 → 새 탭으로 admin-kpi-kakao.html 열림(KPI 카드 6개)', False, 'popup 실패: %s' % str(e)[:200])
        await ctx2.close()

        # ══ C. 모바일 412×915 — admin-kpi-kakao.html ════════════════════════════
        ctx3 = await new_ctx(browser, 'm412-kpi', {'width': 412, 'height': 915}, True)
        pg3 = await open_kpi(ctx3, 'm412-kpi')
        mpr = await pg3.evaluate(KPI_PROBE)
        check('C-1 412 KPI 페이지 — sim 폴백·카드 6·랭킹 6·차트 렌더·가로 넘침 0',
              mpr['mode'] == 'sim' and mpr['cards'] == 6 and mpr['rankingRows'] == 6 and mpr['overflow'] == 0
              and bool(mpr['trend'] and mpr['trend']['drawn'] > 50 and mpr['shift'] and mpr['shift']['drawn'] > 50),
              {'cards': mpr['cards'], 'ranking': mpr['rankingRows'], 'overflow': mpr['overflow'], 'trend': mpr['trend'], 'shift': mpr['shift']})
        await pg3.evaluate("() => { document.querySelector('.kpi-tab[data-tab=\"kakao\"]').click(); }")
        await pg3.wait_for_timeout(250)
        await pg3.evaluate("() => { document.querySelector('.kpi-tab[data-tab=\"logs\"]').click(); }")
        await pg3.wait_for_timeout(250)
        mtabs = await pg3.evaluate("() => ({ logsHidden: document.getElementById('tab-logs').classList.contains('hidden'), rows: document.querySelectorAll('#notify-logs-tbody tr').length, overflow: Math.max(0, Math.round(document.documentElement.scrollWidth - window.innerWidth)) })")
        check('C-2 412 탭 전환(카카오→로그) — 로그 표시·가로 넘침 0', mtabs['logsHidden'] is False and mtabs['rows'] >= 5 and mtabs['overflow'] == 0, mtabs)
        await pg3.evaluate("() => { document.querySelector('.kpi-tab[data-tab=\"kpi\"]').click(); window.scrollTo(0, 0); }")
        await pg3.wait_for_timeout(350)
        shot_m = os.path.join(OUT, 'posco-m-kpi-kakao-mobile-412-20261221.png')
        await pg3.screenshot(path=shot_m)
        check('S-2 412×915 KPI 대시보드 스크린샷 저장', os.path.getsize(shot_m) > 10000, shot_m)
        await ctx3.close()

        # ══ D. 모바일 412 — index.html 관리자 창 KPI 링크 ═══════════════════════
        ctx4 = await new_ctx(browser, 'm412-dash', {'width': 412, 'height': 915}, True)
        pg4 = await open_dashboard(ctx4, 'm412-dash')
        m0 = await pg4.evaluate("() => ({ overflow: Math.max(0, Math.round(document.documentElement.scrollWidth - window.innerWidth)), workerOnly: document.documentElement.classList.contains('worker-zone-only') || document.body.classList.contains('worker-zone-only') })")
        await open_admin_panel(pg4)
        mlink = await pg4.evaluate("""() => {
          const a = document.getElementById('jgKpiLink');
          const admin = document.getElementById('jgAdmin');
          const r = a ? a.getBoundingClientRect() : null;
          const card = document.getElementById('jgAdminCard');
          return {
            adminOn: !!(admin && admin.classList.contains('on')),
            exists: !!a,
            visible: !!(a && r && r.width > 0 && r.height > 0),
            box: r ? { x: Math.round(r.left), y: Math.round(r.top), w: Math.round(r.width), h: Math.round(r.height), right: Math.round(r.right) } : null,
            inViewportX: !!(r && r.left >= 0 && r.right <= window.innerWidth + 1),
            tabs: document.querySelectorAll('#jgAdmin [data-jg-tab]').length,
            overflow: Math.max(0, Math.round(document.documentElement.scrollWidth - window.innerWidth)),
            docOverflow: Math.max(0, Math.round(document.documentElement.scrollWidth - window.innerWidth)),
          };
        }""")
        check('D-1 412 관리자 창 — KPI 링크 표시·화면 폭 안·기존 탭 2개·가로 넘침 0',
              m0['workerOnly'] is False and m0['overflow'] == 0 and mlink['adminOn'] and mlink['exists'] and mlink['visible'] and mlink['inViewportX']
              and mlink['box']['w'] > 80 and mlink['tabs'] == 2 and mlink['overflow'] == 0, {'m0': m0, 'link': mlink})
        shot_a = os.path.join(OUT, 'posco-m-kpi-kakao-admin-link-mobile-412-20261221.png')
        await pg4.screenshot(path=shot_a)
        check('S-3 412 관리자 창 KPI 링크 스크린샷 저장', os.path.getsize(shot_a) > 10000, shot_a)
        await ctx4.close()
        await browser.close()

    # ══ 라이브 검증 ══════════════════════════════════════════════════════════
    if LIVE:
        for rel, name in (('admin-kpi-kakao.html', 'L-1'), ('index.html', 'L-3')):
            req = urllib.request.Request(ORIGIN + rel + '?qa=' + str(int(time.time())), headers={'User-Agent': 'Mozilla/5.0', 'Cache-Control': 'no-cache'})
            live_bytes = urllib.request.urlopen(req, timeout=40).read()
            local_bytes = open(os.path.join(ROOT, 'JISU', rel), 'rb').read()
            check('%s 라이브 SHA256 == 로컬 %s' % (name, rel),
                  hashlib.sha256(live_bytes).hexdigest() == hashlib.sha256(local_bytes).hexdigest(),
                  {'live': hashlib.sha256(live_bytes).hexdigest()[:20], 'local': hashlib.sha256(local_bytes).hexdigest()[:20], 'bytes': len(live_bytes)})
            if rel == 'admin-kpi-kakao.html':
                txt = live_bytes.decode('utf-8', 'replace')
                mk = {k: (k in txt) for k in ('KPI_ADMIN_API', 'jisu/state/jisu-commands-v1', 'jisu/kpi_daily', 'jisu/notify_logs', 'window.KPI_ADMIN_API', 'data-kpi-mode', 'JISU_KPI_SUM_001')}
                check('L-2 라이브 admin-kpi-kakao.html 소스 마커', all(mk.values()), mk)
            else:
                txt = live_bytes.decode('utf-8', 'replace')
                check('L-4 라이브 index.html — login-gate.js 유지', 'login-gate.js' in txt)
        gate = urllib.request.urlopen(urllib.request.Request(ORIGIN + 'login-gate.js?qa=' + str(int(time.time())), headers={'User-Agent': 'Mozilla/5.0', 'Cache-Control': 'no-cache'}), timeout=40).read()
        gate_local = open(os.path.join(ROOT, 'JISU', 'login-gate.js'), 'rb').read()
        check('L-5 라이브 SHA256 == 로컬 login-gate.js (관리자 창 KPI 링크 포함)',
              hashlib.sha256(gate).hexdigest() == hashlib.sha256(gate_local).hexdigest() and b'admin-kpi-kakao.html' in gate,
              {'live': hashlib.sha256(gate).hexdigest()[:20], 'local': hashlib.sha256(gate_local).hexdigest()[:20]})

    # ══ 환경 검증 ═══════════════════════════════════════════════════════════
    forbidden = [a for a in attempted if any(k in a['u'] for k in ('/api/push', 'ntfy.sh', 'api.kakao-notify', 'solapi.com', 'aligo.in', 'toast.com', '/api/kpi-rollup'))]
    db_writes = [a for a in attempted if a['m'] in ('PUT', 'POST', 'PATCH', 'DELETE') and ('firebase' in a['u'] or 'firebasedatabase' in a['u'])]
    check('E-1 pageerror 0 · 콘솔 error 0(차단 외부 제외)', len(errors) == 0, errors[:5])
    check('E-2 /api/push·ntfy·kakao-notify·공급자 API·DB 쓰기 요청 0 (모든 외부 route.abort)',
          len(forbidden) == 0 and len(db_writes) == 0,
          {'blocked_total': len(attempted), 'forbidden': forbidden[:4], 'db_writes': db_writes[:4]})

    outj = os.path.join(OUT, 'posco-m-kpi-kakao-qa-%s-20261221.json' % ('live' if LIVE else 'local'))
    with open(outj, 'w', encoding='utf-8') as f:
        json.dump({'live': LIVE, 'url': ORIGIN, 'result': RESULT, 'errors': errors, 'blocked': blocked[:20], 'attempted': attempted[:60]}, f, ensure_ascii=False, indent=1)
    fails = [r for r in RESULT if not r['ok']]
    print('\n== %s %d checks · %d PASS · %d FAIL ==' % ('LIVE' if LIVE else 'LOCAL', len(RESULT), len(RESULT) - len(fails), len(fails)))
    for r in fails[:25]:
        print('FAILED:', r['name'], r['detail'][:300])
    print('result json:', outj)
    sys.exit(0 if not fails else 1)


if __name__ == '__main__':
    asyncio.run(main())
