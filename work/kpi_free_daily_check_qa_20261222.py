# -*- coding: utf-8 -*-
"""POSCO-M 12-22 무료 KPI 대시보드 · 비서실장 하루 1개 관리자 점검 · `이월 N회` 배지 가독성 — 격리 Chromium QA

확인 항목 (PC 1440×900 · 모바일 412×915)
  A  admin-kpi-kakao.html (PC) — 제목 `POSCO-M JISU 관리자 KPI 대시보드` · 카카오/알림톡/Dry-Run 0
     · 탭 2개(KPI·감사 로그) · 카드 6 · 차트 캔버스 2개(실제 픽셀) · 히트맵 48셀 · 랭킹 6행
     · 테마 전환 · 수동 조정(감사 로그 +1) · 필터 · 실데이터(live) 계산 경로 · 가로 넘침 0
  B  admin-kpi-kakao.html (412) — 탭 2 · 카드 6 · 감사 로그 · 넘침 0
  C  JISU/index.html 관리자 대시보드 (PC 1440) — 비서실장 하루 1개 점검 카드(#chiefDailyCheck)
     · "오늘은 ○○ 확인해 보세요" 노출 · 확인 완료 → localStorage 당일 날짜 키 저장·숨김
     · 새로고침해도 그날은 숨김 · 키 삭제 후 비서실장 인사말에 같은 한 줄 · ✕ 닫기
     · 구역 카드(.expand-card)의 `이월 N회` 배지 계산 색상(흰 글자·진한 분홍/빨강) + 대비비
  D  JISU/index.html (412) — 점검 카드 화면 폭 안·가로 넘침 0 · 확인 완료 동작
  E  pageerror 0 · 콘솔 error 0(차단 외부 제외) · /api/push·ntfy·kakao·solapi·kpi-rollup·DB 쓰기 요청 0
  S  스크린샷 5장 (downloads/)
  L  --live : 라이브 SHA256 일치 + 라이브 DOM 검사

  로컬(기본): LD_LIBRARY_PATH=/workspace/tmp/libs python3 work/kpi_free_daily_check_qa_20261222.py
  라이브:     LD_LIBRARY_PATH=/workspace/tmp/libs python3 work/kpi_free_daily_check_qa_20261222.py --live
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
    RESULT.append({'name': name, 'ok': bool(ok), 'detail': str(detail)[:1400]})
    print(('OK   ' if ok else 'FAIL ') + name + ((' — ' + str(detail)[:300]) if detail else ''))


def init_dashboard(with_pending=True):
    return ("""
(function(){
try{
  var k = new Date(Date.now()+9*3600*1000);
  var day = k.getUTCFullYear()+'-'+String(k.getUTCMonth()+1).padStart(2,'0')+'-'+String(k.getUTCDate()).padStart(2,'0');
  var md = String(k.getUTCMonth()+1).padStart(2,'0')+'. '+String(k.getUTCDate()).padStart(2,'0')+'.';
  sessionStorage.setItem('jisu-auto-excel-asked', day + (k.getUTCHours()>=18?'-pm':'-am'));
  localStorage.setItem('jisu-admin-session-v1', JSON.stringify({role:'dev', id:'7777', sid:'qa-daily-20261222', device:'desktop', at:1}));
  if(sessionStorage.getItem('qa_dash_seeded_20261222')) return;
  sessionStorage.setItem('qa_dash_seeded_20261222','1');
  localStorage.setItem('jisu-user','김지수');
  localStorage.removeItem('jisu-chief-key');
  localStorage.removeItem('jisu-chief-daily-check-v1:'+day);
  localStorage.setItem('jisu-commands-v1', JSON.stringify([
    {id:'qa_carry1', target:'inbound', kind:'instruction', text:'입고 자재 확인', at: md+' 00:00', day: day, completed:false, carryFrom:'qa_o1', carryCount:1, crew:'1조'},
    {id:'qa_carry2', target:'inbound', kind:'instruction', text:'입고 파렛트 정리', at: md+' 00:00', day: day, completed:false, carryFrom:'qa_o2', carryCount:2, crew:'1조'},
    {id:'qa_carry3', target:'inbound', kind:'instruction', text:'구형화포장?', at: md+' 00:00', day: day, completed:false, carryFrom:'qa_o3', carryCount:3, crew:'1조'},
    {id:'qa_carry7', target:'inbound', kind:'instruction', text:'SH 36 TON', at: md+' 00:00', day: day, completed:false, carryFrom:'qa_o7', carryCount:7, crew:'1조'},
    {id:'qa_review', target:'packaging', kind:'instruction', text:'포장 10 LOT', at: md+' 09:00', day: day, completed:true, short:true, review:'pending', completedAt: md+' 09:30', crew:'1조'},
    {id:'qa_work', target:'outbound', kind:'instruction', text:'출고 L1 18 TON', at: md+' 08:30', day: day, completed:false, crew:'1조'}
  ]));
  localStorage.setItem('jisu-auth-users-v1', JSON.stringify(%s));
  localStorage.setItem('jisu-chief-briefing-v1', JSON.stringify({id:'qa-none', text:'', expiresAt:1}));
}catch(e){}
})();
""" % ("with_pending" if False else ("{ qa_u1: {name:'홍길동', zone:'inbound', status:'pending', at: Date.now()-3600000} }" if with_pending else "{}")))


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
                    elif fp.endswith('.mp4'):
                        ct = 'video/mp4'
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

    async def new_ctx(browser, vp, mobile):
        ctx = await browser.new_context(viewport=vp, device_scale_factor=2 if mobile else 1, is_mobile=mobile, has_touch=mobile)
        await ctx.route(re.compile(r'^https?://'), route_handler)
        return ctx

    async def open_kpi(ctx, tag):
        pg = await ctx.new_page()
        wire(pg, tag)
        await pg.goto(KPI_URL + '?qa=' + str(int(time.time())), wait_until='load')
        await pg.wait_for_timeout(900)
        return pg

    async def open_dashboard(ctx, tag, with_pending=True):
        pg = await ctx.new_page()
        wire(pg, tag)
        await pg.add_init_script(init_dashboard(with_pending))
        await pg.goto(ORIGIN + '?qa=' + str(int(time.time())), wait_until='load')
        await pg.wait_for_timeout(4300)
        try:
            await pg.evaluate("() => { const b = document.getElementById('jisuPwaBanner'); if (b && b.parentNode) b.parentNode.removeChild(b); }")
        except Exception:
            pass
        await pg.wait_for_timeout(300)
        return pg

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
      const txt = (document.body.innerText || '').toLowerCase();
      return {
        title: document.title,
        mode: api ? api.getMode() : null,
        bodyMode: document.body.dataset.kpiMode,
        badge: (document.getElementById('kpi-mode-badge') || {}).textContent || '',
        liveBadge: (document.getElementById('kpi-live-badge') || {}).textContent || '',
        tabs: qa('.kpi-tab').map((b) => b.dataset.tab),
        cards: qa('#kpi-cards-grid .kpi-stat').length,
        cardLabels: qa('#kpi-cards-grid .kpi-stat .label').map((e) => e.textContent),
        firstCard: (q('#kpi-cards-grid .value') || {}).textContent || '',
        heatCells: qa('#heatmap-container .kpi-heat-cell').length,
        heatZones: qa('#heatmap-container .kpi-heat-z').length,
        rankingRows: qa('#ranking-tbody tr').length,
        auditRows: qa('#audit-logs-tbody tr').length,
        trend: canvasInfo('trendChart'),
        shift: canvasInfo('shiftChart'),
        overflow: Math.max(0, Math.round(document.documentElement.scrollWidth - window.innerWidth)),
        theme: document.documentElement.getAttribute('data-theme'),
        hasApi: !!api,
        badText: ['알림톡', '카카오', 'kakao', 'dry-run', 'dryrun', 'solapi', 'aligo', 'notify_logs', 'kakao_config'].filter((k) => txt.includes(k)),
        apiKeys: api ? Object.keys(api).sort() : [],
        stateNotify: !!(api && api.state && api.state.notifyLogs),
        hasPayloadModal: !!document.getElementById('modal-payload'),
        hasKakaoTab: !!document.querySelector('[data-tab="kakao"]'),
        clock: (document.getElementById('live-kst-clock') || {}).textContent || '',
        shiftBadge: (document.getElementById('live-shift-badge') || {}).textContent || '',
      };
    }"""

    async with async_playwright() as p:
        browser = await p.chromium.launch(args=['--no-sandbox'])

        # ══ A. PC 1440×900 — admin-kpi-kakao.html ═══════════════════════════════
        ctx = await new_ctx(browser, {'width': 1440, 'height': 900}, False)
        pg = await open_kpi(ctx, 'pc-kpi')
        pr = await pg.evaluate(KPI_PROBE)
        check('A-1 제목·미리보기 폴백(sim)·탭 2개(KPI·감사 로그)·카카오/알림톡/Dry-Run 0',
              pr['title'] == 'POSCO-M JISU 관리자 KPI 대시보드' and pr['mode'] == 'sim' and pr['hasApi'] and pr['bodyMode'] == 'sim'
              and pr['tabs'] == ['kpi', 'logs'] and pr['badText'] == [] and not pr['hasPayloadModal'] and not pr['hasKakaoTab']
              and not pr['stateNotify'] and '미리보기' in pr['badge'],
              {'title': pr['title'], 'tabs': pr['tabs'], 'badText': pr['badText'], 'badge': pr['badge'], 'stateNotify': pr['stateNotify']})
        check('A-2 무료 KPI 카드 6개(알림톡 지표 없음)·히트맵 48셀·랭킹 6행·시계/교대 표시',
              pr['cards'] == 6 and pr['firstCard'].strip() != '' and pr['heatZones'] == 6 and pr['heatCells'] == 48 and pr['rankingRows'] == 6
              and pr['auditRows'] >= 3 and 'KST' in pr['clock'] and pr['shiftBadge'] != '--조'
              and not any(('알림톡' in x or '도달' in x) for x in pr['cardLabels']),
              {'cards': pr['cards'], 'labels': pr['cardLabels'], 'heatCells': pr['heatCells'], 'ranking': pr['rankingRows'], 'auditRows': pr['auditRows']})
        check('A-3 차트 캔버스 2개 실제 렌더(픽셀 50+)',
              bool(pr['trend'] and pr['trend']['w'] > 0 and pr['trend']['drawn'] > 50 and pr['shift'] and pr['shift']['w'] > 0 and pr['shift']['drawn'] > 50),
              {'trend': pr['trend'], 'shift': pr['shift']})
        check('A-4 PC 가로 넘침 0', pr['overflow'] == 0, pr['overflow'])
        check('A-5 노출 API — 발송 테스트/템플릿 훅 제거(getMode·computeMetrics·renderAll·getShiftBucket)',
              pr['apiKeys'] == ['KPI', 'computeMetrics', 'getMode', 'getShiftBucket', 'renderAll', 'state'], pr['apiKeys'])

        await pg.evaluate("() => window.scrollTo(0, 0)")
        await pg.wait_for_timeout(250)
        shot_pc = os.path.join(OUT, 'posco-m-kpi-free-pc-20261222.png')
        await pg.screenshot(path=shot_pc)
        check('S-1 PC 1440×900 무료 KPI 대시보드 스크린샷 저장', os.path.getsize(shot_pc) > 10000, shot_pc)

        # 감사 로그 탭
        await pg.evaluate("() => { document.querySelector('.kpi-tab[data-tab=\"logs\"]').click(); }")
        await pg.wait_for_timeout(300)
        lg = await pg.evaluate("""() => ({
          logsHidden: document.getElementById('tab-logs').classList.contains('hidden'),
          kpiHidden: document.getElementById('tab-kpi').classList.contains('hidden'),
          rows: document.querySelectorAll('#audit-logs-tbody tr').length,
          overflow: Math.max(0, Math.round(document.documentElement.scrollWidth - window.innerWidth)),
          txt: (document.getElementById('tab-logs').innerText || '').slice(0, 120)
        })""")
        check('A-6 감사 로그 탭 — 표시·3행 이상·넘침 0',
              lg['logsHidden'] is False and lg['kpiHidden'] is True and lg['rows'] >= 3 and lg['overflow'] == 0, lg)
        await pg.evaluate("() => document.querySelector('.kpi-tab[data-tab=\"kpi\"]').click()")
        await pg.wait_for_timeout(200)

        # 테마 토글
        await pg.evaluate("() => document.getElementById('theme-toggle-btn').click()")
        await pg.wait_for_timeout(300)
        th = await pg.evaluate("() => ({ theme: document.documentElement.getAttribute('data-theme'), w: document.getElementById('trendChart').width })")
        check('A-7 테마 전환(light) · 차트 재렌더', th['theme'] == 'light' and th['w'] > 0, th)
        await pg.evaluate("() => document.getElementById('theme-toggle-btn').click()")
        await pg.wait_for_timeout(200)

        # 수동 조정 → 감사 로그 +1
        aud_before = await pg.evaluate("() => window.KPI_ADMIN_API.state.auditLogs.length")
        await pg.evaluate("""() => {
          document.getElementById('btn-adjust-kpi').click();
          document.getElementById('adj-zone').value = 'C구역';
          document.getElementById('adj-sla').value = '45';
          document.getElementById('btn-save-adjust').click();
        }""")
        await pg.wait_for_timeout(300)
        adj = await pg.evaluate("() => ({ open: document.getElementById('modal-adjust').classList.contains('open'), limit: window.KPI_ADMIN_API.state.zoneSlaLimit['C구역'], audit: window.KPI_ADMIN_API.state.auditLogs.length, top: window.KPI_ADMIN_API.state.auditLogs[0] })")
        check('A-8 수동 조정 — SLA 45분 반영·감사 로그 +1(SLA_LIMIT_ADJUST)',
              adj['open'] is False and adj['limit'] == 45 and adj['audit'] == aud_before + 1 and adj['top']['action'] == 'SLA_LIMIT_ADJUST', adj)

        fl = await pg.evaluate("""() => {
          const p = document.getElementById('filter-period'); p.value = 'today'; p.dispatchEvent(new Event('change', { bubbles: true }));
          const z = document.getElementById('filter-zone'); z.value = 'C구역'; z.dispatchEvent(new Event('change', { bubbles: true }));
          return { cards: document.querySelectorAll('#kpi-cards-grid .kpi-stat').length, ranking: document.querySelectorAll('#ranking-tbody tr').length, overflow: Math.max(0, Math.round(document.documentElement.scrollWidth - window.innerWidth)), first: document.querySelector('#kpi-cards-grid .value').textContent };
        }""")
        check('A-9 필터(오늘·C구역) — 카드 6·랭킹 1행·넘침 0', fl['cards'] == 6 and fl['ranking'] == 1 and fl['overflow'] == 0 and fl['first'].strip() != '', fl)

        # 실데이터(live) 계산 경로 — 브라우저 메모리 표본만 주입(DB 쓰기 없음)
        lv = await pg.evaluate("""() => {
          const api = window.KPI_ADMIN_API;
          const ymd = api.getShiftBucket().opDate;
          const md = ymd.slice(5, 7) + '. ' + ymd.slice(8, 10) + '. ';
          api.KPI.mode = 'live'; document.body.dataset.kpiMode = 'live';
          api.state.period = 'today'; api.state.zone = 'ALL'; api.state.shift = 'ALL';
          document.getElementById('filter-period').value = 'today';
          api.KPI.liveData.commands = [
            { id: 'L1', target: 'outbound:L1', kind: 'instruction', text: '출고 L1', day: ymd, at: md + '08:30', completed: true, completedAt: md + '08:55', crew: '1조' },
            { id: 'L2', target: 'inbound', kind: 'instruction', text: '입고', day: ymd, at: md + '10:00', completed: true, short: true, completedAt: md + '10:10', crew: '2조' },
            { id: 'N1', target: '*', kind: 'notice', text: '공지', day: ymd, at: md + '09:00' }
          ];
          api.KPI.liveData.auditLogs = [{ ts: Date.now(), action: 'KPI_ROLLUP', actor: 'system-cron', before: '-', after: 'qa' }];
          api.renderAll();
          const m = api.computeMetrics();
          return { mode: api.getMode(), badge: document.getElementById('kpi-mode-badge').textContent, total: m.totalVol, sla: m.slaRate, avg: m.avgCycleMin, completed: m.completedCount, remaining: m.remainingCount,
            zones: m.zoneStats.map((z) => [z.id, z.total, z.delayRate]), rows: document.querySelectorAll('#ranking-tbody tr').length, heatCells: document.querySelectorAll('#heatmap-container .kpi-heat-cell').length, auditRows: document.querySelectorAll('#audit-logs-tbody tr').length,
            overflow: Math.max(0, Math.round(document.documentElement.scrollWidth - window.innerWidth)) };
        }""")
        check('A-10 실데이터(live) 계산 경로 — 공지 제외 2건·완료 2·SLA 50%·평균 17.5분·구역 2·히트맵 16셀·넘침 0',
              lv['mode'] == 'live' and '실데이터' in lv['badge'] and lv['total'] == 2 and lv['completed'] == 2 and lv['remaining'] == 0 and lv['sla'] == 50 and lv['avg'] == 17.5
              and [z[0] for z in lv['zones']] == ['inbound', 'outbound'] and lv['rows'] == 2 and lv['heatCells'] == 16 and lv['auditRows'] == 1 and lv['overflow'] == 0, lv)
        await ctx.close()

        # ══ B. 모바일 412×915 — admin-kpi-kakao.html ════════════════════════════
        ctx3 = await new_ctx(browser, {'width': 412, 'height': 915}, True)
        pg3 = await open_kpi(ctx3, 'm412-kpi')
        mpr = await pg3.evaluate(KPI_PROBE)
        check('B-1 412 무료 KPI 페이지 — 미리보기 폴백·탭 2·카드 6·랭킹 6·차트 렌더·카카오 문구 0·넘침 0',
              mpr['mode'] == 'sim' and mpr['tabs'] == ['kpi', 'logs'] and mpr['cards'] == 6 and mpr['rankingRows'] == 6 and mpr['badText'] == [] and mpr['overflow'] == 0
              and bool(mpr['trend'] and mpr['trend']['drawn'] > 50 and mpr['shift'] and mpr['shift']['drawn'] > 50),
              {'cards': mpr['cards'], 'tabs': mpr['tabs'], 'badText': mpr['badText'], 'overflow': mpr['overflow']})
        await pg3.evaluate("() => { document.querySelector('.kpi-tab[data-tab=\"logs\"]').click(); }")
        await pg3.wait_for_timeout(300)
        mtabs = await pg3.evaluate("() => ({ logsHidden: document.getElementById('tab-logs').classList.contains('hidden'), rows: document.querySelectorAll('#audit-logs-tbody tr').length, overflow: Math.max(0, Math.round(document.documentElement.scrollWidth - window.innerWidth)) })")
        check('B-2 412 감사 로그 탭 전환 — 표시·3행 이상·넘침 0', mtabs['logsHidden'] is False and mtabs['rows'] >= 3 and mtabs['overflow'] == 0, mtabs)
        await pg3.evaluate("() => { document.querySelector('.kpi-tab[data-tab=\"kpi\"]').click(); window.scrollTo(0, 0); }")
        await pg3.wait_for_timeout(350)
        shot_m = os.path.join(OUT, 'posco-m-kpi-free-mobile-412-20261222.png')
        await pg3.screenshot(path=shot_m)
        check('S-2 412×915 무료 KPI 대시보드 스크린샷 저장', os.path.getsize(shot_m) > 10000, shot_m)
        await ctx3.close()

        # ══ C. PC 1440 — JISU/index.html 비서실장 하루 1개 점검 + 이월 배지 ══════
        ctx2 = await new_ctx(browser, {'width': 1440, 'height': 900}, False)
        pg2 = await open_dashboard(ctx2, 'pc-dash', True)
        d0 = await pg2.evaluate("""() => {
          const box = document.getElementById('chiefDailyCheck');
          const r = box ? box.getBoundingClientRect() : null;
          const side = document.getElementById('cmdSide');
          const sr = side ? side.getBoundingClientRect() : null;
          const title = box && box.querySelector('.cdc-main') ? box.querySelector('.cdc-main').textContent.trim() : '';
          return {
            isAdmin: window.JISU_LOGIN && window.JISU_LOGIN.adminSession ? !!window.JISU_LOGIN.adminSession() : null,
            deClass: document.documentElement.className,
            exists: !!box, hidden: box ? box.hidden : null,
            visible: !!(box && r && r.width > 0 && r.height > 0 && getComputedStyle(box).display !== 'none'),
            title, header: box && box.querySelector('.cdc-head') ? box.querySelector('.cdc-head').innerText.replace(/\\s+/g, ' ').trim() : '',
            detail: box && box.querySelector('.cdc-sub') ? box.querySelector('.cdc-sub').textContent.trim() : '',
            key: box ? box.getAttribute('data-key') : '', day: box ? box.getAttribute('data-day') : '',
            doneBtn: !!(box && box.querySelector('[data-cdc-done]')), closeBtn: !!(box && box.querySelector('[data-cdc-close]')),
            box: r ? { x: Math.round(r.left), y: Math.round(r.top), w: Math.round(r.width), h: Math.round(r.height), right: Math.round(r.right) } : null,
            sideBox: sr ? { x: Math.round(sr.left), w: Math.round(sr.width), right: Math.round(sr.right) } : null,
            overflow: Math.max(0, Math.round(document.documentElement.scrollWidth - window.innerWidth)),
            cur: window.jisuDailyCheck ? window.jisuDailyCheck.current() : null,
          };
        }""")
        check('C-1 관리자 대시보드 — 지수 비서실장 오늘의 확인 1가지 카드 노출("오늘은 ○○ 확인해 보세요")',
              d0['exists'] and d0['hidden'] is False and d0['visible'] and d0['isAdmin'] is not None
              and bool(re.match(r'^오늘은 .+확인해 보세요$', d0['title'])) and '지수 비서실장 · 오늘의 확인 1가지' in d0['header']
              and d0['detail'] != '' and d0['doneBtn'] and d0['closeBtn'] and bool(re.match(r'^\d{4}-\d{2}-\d{2}$', d0['day'] or '')), d0)
        check('C-2 점검 카드 레이아웃 — 사이드바 안(폭·x좌표)에 들어가고 PC 가로 넘침 0',
              bool(d0['box'] and d0['sideBox'] and d0['box']['x'] >= d0['sideBox']['x'] and d0['box']['right'] <= d0['sideBox']['right'] + 1 and d0['overflow'] == 0),
              {'box': d0['box'], 'side': d0['sideBox'], 'overflow': d0['overflow']})
        check('C-3 실제 상태 반영 — 시드(장기 이월 2건·판단 대기 1건·승인 대기 1건·미완료 구역) 중 미처리 항목에서 선정',
              d0['key'] in ('carry_hot', 'review_pending', 'approvals', 'shift_zone') and bool(d0['cur'] and d0['cur'].get('pendingCount', 0) >= 3),
              {'key': d0['key'], 'title': d0['title'], 'detail': d0['detail'], 'cur': d0['cur']})

        shot_dc = os.path.join(OUT, 'posco-m-daily-check-pc-20261222.png')
        await pg2.screenshot(path=shot_dc)
        check('S-3 PC 1440 관리자 대시보드 — 비서실장 오늘의 확인 카드 스크린샷 저장', os.path.getsize(shot_dc) > 10000, shot_dc)

        # 확인 완료 → localStorage 당일 날짜 키 + 숨김
        await pg2.evaluate("() => document.querySelector('#chiefDailyCheck [data-cdc-done]').click()")
        await pg2.wait_for_timeout(300)
        c4 = await pg2.evaluate("""() => {
          const box = document.getElementById('chiefDailyCheck');
          const day = (new Date(Date.now()+9*3600*1000)).toISOString().slice(0,10);
          const raw = localStorage.getItem('jisu-chief-daily-check-v1:'+day);
          let parsed = null; try { parsed = JSON.parse(raw); } catch(e) {}
          return { hidden: box.hidden, display: getComputedStyle(box).display, day, raw: raw, parsed: parsed, allKeys: Object.keys(localStorage).filter(k => k.indexOf('jisu-chief-daily-check') === 0) };
        }""")
        check('C-4 [확인 완료] — 카드 숨김 + localStorage 당일 날짜 키(jisu-chief-daily-check-v1:YYYY-MM-DD) 저장',
              c4['hidden'] is True and c4['display'] == 'none' and bool(c4['raw']) and c4['parsed'] and c4['parsed']['day'] == c4['day']
              and bool(c4['parsed']['key']) and c4['allKeys'] == ['jisu-chief-daily-check-v1:' + c4['day']], c4)

        # 새로고침해도 그날은 다시 안 뜬다
        await pg2.reload(wait_until='load')
        await pg2.wait_for_timeout(4300)
        c5 = await pg2.evaluate("() => { const b = document.getElementById('chiefDailyCheck'); return { hidden: b.hidden, display: getComputedStyle(b).display, line: window.jisuDailyCheckLine ? window.jisuDailyCheckLine() : 'x' }; }")
        check('C-5 같은 날 새로고침 — 오늘 완료한 항목은 다시 뜨지 않음(인사말 한 줄도 빈 값)',
              c5['hidden'] is True and c5['display'] == 'none' and c5['line'] == '', c5)

        # 키를 지우면 다시 뜨고, 비서실장 인사말에도 같은 한 줄
        await pg2.evaluate("""() => {
          const day = (new Date(Date.now()+9*3600*1000)).toISOString().slice(0,10);
          localStorage.removeItem('jisu-chief-daily-check-v1:'+day);
          window.jisuDailyCheck.refresh();
        }""")
        await pg2.wait_for_timeout(300)
        c6a = await pg2.evaluate("() => { const b = document.getElementById('chiefDailyCheck'); return { hidden: b.hidden, title: (b.querySelector('.cdc-main')||{}).textContent || '' }; }")
        await pg2.evaluate("() => document.getElementById('jisuChiefBtn').click()")
        await pg2.wait_for_timeout(1200)
        c6b = await pg2.evaluate("""() => {
          const open = document.getElementById('chiefBubble').classList.contains('is-open');
          const msgs = document.getElementById('cbMsgs') ? document.getElementById('cbMsgs').innerText : '';
          return { open, hasLine: /오늘은 .*확인해 보세요/.test(msgs), head: msgs.slice(0, 200) };
        }""")
        check('C-6 날짜 키 삭제 → 카드 다시 노출 · 비서실장 인사말에 같은 "오늘은 ○○ 확인해 보세요" 한 줄',
              c6a['hidden'] is False and re.match(r'^오늘은 .+확인해 보세요$', c6a['title'] or '') and c6b['open'] and c6b['hasLine'],
              {'card': c6a, 'bubble': c6b})
        # 비서실장 말풍선 닫고 ✕ 버튼으로 오늘 닫기
        await pg2.evaluate("() => { const b = document.getElementById('cbClose'); if (b) b.click(); }")
        await pg2.wait_for_timeout(200)
        await pg2.evaluate("() => document.querySelector('#chiefDailyCheck [data-cdc-close]').click()")
        await pg2.wait_for_timeout(300)
        c7 = await pg2.evaluate("""() => {
          const box = document.getElementById('chiefDailyCheck');
          const day = (new Date(Date.now()+9*3600*1000)).toISOString().slice(0,10);
          return { hidden: box.hidden, raw: localStorage.getItem('jisu-chief-daily-check-v1:'+day) };
        }""")
        check('C-7 ✕ 닫기 — 당일 날짜 키 기록·카드 숨김', c7['hidden'] is True and bool(c7['raw']), c7)

        # 구역 카드(INBOUND expand-card) `이월 N회` 배지 계산 색상
        await pg2.evaluate("""() => {
          const day = (new Date(Date.now()+9*3600*1000)).toISOString().slice(0,10);
          localStorage.removeItem('jisu-chief-daily-check-v1:'+day);
        }""")
        await pg2.evaluate("() => { const btn = document.querySelector('#hotspot-inbound .hotspot-pill'); if (btn) btn.click(); }")
        await pg2.wait_for_timeout(900)
        badges = await pg2.evaluate("""() => {
          const wrap = document.getElementById('hotspot-inbound');
          const open = !!(wrap && wrap.classList.contains('is-open'));
          const els = Array.from(document.querySelectorAll('#hotspot-inbound .expand-card .cmd-item .meta .carry-tag'));
          const parse = (s) => { const m = String(s).match(/rgba?\\(([^)]+)\\)/); if (!m) return null; const a = m[1].split(',').map(Number); return { r:a[0], g:a[1], b:a[2], a: a.length > 3 ? a[3] : 1 }; };
          const lum = (c) => { const f = (v) => { v/=255; return v <= 0.03928 ? v/12.92 : Math.pow((v+0.055)/1.055, 2.4); }; return 0.2126*f(c.r)+0.7152*f(c.g)+0.0722*f(c.b); };
          const contrast = (a, b) => { const l1 = lum(a), l2 = lum(b); const hi = Math.max(l1,l2), lo = Math.min(l1,l2); return Math.round(((hi+0.05)/(lo+0.05))*100)/100; };
          const list = els.map((el) => {
            const cs = getComputedStyle(el);
            const fg = parse(cs.color), bg = parse(cs.backgroundColor);
            return { text: el.textContent.trim(), cls: el.className, color: cs.color, bg: cs.backgroundColor, fontWeight: cs.fontWeight, contrast: (fg && bg) ? contrast(fg, bg) : null };
          });
          return { open, count: list.length, list, overflow: Math.max(0, Math.round(document.documentElement.scrollWidth - window.innerWidth)) };
        }""")
        by_text = {x['text']: x for x in badges['list']}
        white = lambda x: bool(x and x['color'] == 'rgb(255, 255, 255)')
        check('C-8 INBOUND 구역 카드 — 이월 1회(분홍)·2회(분홍)·3회/7회(빨강) 배지 흰 글자 계산 색상·대비 4.5:1 이상',
              badges['open'] and badges['count'] >= 4 and white(by_text.get('이월')) and white(by_text.get('이월 2회'))
              and white(by_text.get('이월 3회')) and white(by_text.get('이월 7회'))
              and by_text['이월']['bg'] == 'rgb(219, 39, 119)' and by_text['이월 2회']['bg'] == 'rgb(219, 39, 119)'
              and by_text['이월 3회']['bg'] == 'rgb(185, 28, 28)' and by_text['이월 7회']['bg'] == 'rgb(185, 28, 28)'
              and all((x['contrast'] or 0) >= 4.5 for x in badges['list']) and 'hot' in by_text['이월 3회']['cls'] and 'hot' in by_text['이월 7회']['cls']
              and badges['overflow'] == 0,
              {'open': badges['open'], 'count': badges['count'], 'list': badges['list'], 'overflow': badges['overflow']})

        shot_b = os.path.join(OUT, 'posco-m-inbound-carry-badge-pc-20261222.png')
        await pg2.screenshot(path=shot_b)
        check('S-4 PC INBOUND 구역 카드 `이월 N회` 배지 스크린샷 저장', os.path.getsize(shot_b) > 10000, shot_b)
        await ctx2.close()

        # ══ D. 모바일 412 — JISU/index.html 점검 카드 ══════════════════════════
        ctx4 = await new_ctx(browser, {'width': 412, 'height': 915}, True)
        pg4 = await open_dashboard(ctx4, 'm412-dash', True)
        m0 = await pg4.evaluate("""() => {
          const box = document.getElementById('chiefDailyCheck');
          const r = box ? box.getBoundingClientRect() : null;
          const title = box && box.querySelector('.cdc-main') ? box.querySelector('.cdc-main').textContent.trim() : '';
          return {
            visible: !!(box && !box.hidden && r && r.width > 0 && r.height > 0),
            title, key: box ? box.getAttribute('data-key') : '',
            box: r ? { x: Math.round(r.left), y: Math.round(r.top), w: Math.round(r.width), h: Math.round(r.height), right: Math.round(r.right) } : null,
            inViewportX: !!(r && r.left >= 0 && r.right <= window.innerWidth + 1),
            overflow: Math.max(0, Math.round(document.documentElement.scrollWidth - window.innerWidth)),
          };
        }""")
        check('D-1 412 관리자 화면 — 점검 카드 표시·화면 폭 안·"오늘은 ○○ 확인해 보세요"·가로 넘침 0',
              m0['visible'] and bool(re.match(r'^오늘은 .+확인해 보세요$', m0['title'])) and m0['inViewportX'] and m0['box']['w'] > 200 and m0['overflow'] == 0,
              m0)
        await pg4.evaluate("() => { const b = document.getElementById('chiefDailyCheck'); if (b) b.scrollIntoView({ block: 'center' }); }")
        await pg4.wait_for_timeout(300)
        shot_dm = os.path.join(OUT, 'posco-m-daily-check-mobile-412-20261222.png')
        await pg4.screenshot(path=shot_dm)
        check('S-5 412×915 비서실장 오늘의 확인 카드 스크린샷 저장', os.path.getsize(shot_dm) > 10000, shot_dm)
        await pg4.evaluate("() => document.querySelector('#chiefDailyCheck [data-cdc-done]').click()")
        await pg4.wait_for_timeout(250)
        m1 = await pg4.evaluate("""() => {
          const day = (new Date(Date.now()+9*3600*1000)).toISOString().slice(0,10);
          return { hidden: document.getElementById('chiefDailyCheck').hidden, raw: localStorage.getItem('jisu-chief-daily-check-v1:'+day) };
        }""")
        check('D-2 412 [확인 완료] — 카드 숨김·당일 날짜 키 저장', m1['hidden'] is True and bool(m1['raw']), m1)
        # 412 에서도 INBOUND 이월 배지 계산 색상 확인
        await pg4.evaluate("() => { const btn = document.querySelector('#hotspot-inbound .hotspot-pill'); if (btn) btn.click(); }")
        await pg4.wait_for_timeout(900)
        mb = await pg4.evaluate("""() => {
          const els = Array.from(document.querySelectorAll('#hotspot-inbound .expand-card .cmd-item .meta .carry-tag'));
          const list = els.map((el) => { const cs = getComputedStyle(el); return { text: el.textContent.trim(), color: cs.color, bg: cs.backgroundColor }; });
          return { count: list.length, list, open: document.getElementById('hotspot-inbound').classList.contains('is-open') };
        }""")
        check('D-3 412 INBOUND 카드 이월 배지 — 흰 글자·분홍/빨강 바탕 유지',
              mb['open'] and mb['count'] >= 4 and all(x['color'] == 'rgb(255, 255, 255)' for x in mb['list'])
              and any(x['bg'] == 'rgb(185, 28, 28)' for x in mb['list']) and any(x['bg'] == 'rgb(219, 39, 119)' for x in mb['list']), mb)
        await ctx4.close()
        await browser.close()

    # ══ 라이브 검증 ══════════════════════════════════════════════════════════
    if LIVE:
        for rel, name in (('admin-kpi-kakao.html', 'L-1'), ('index.html', 'L-2'), ('login-gate.js', 'L-3')):
            req = urllib.request.Request(ORIGIN + rel + '?qa=' + str(int(time.time())), headers={'User-Agent': 'Mozilla/5.0', 'Cache-Control': 'no-cache'})
            live_bytes = urllib.request.urlopen(req, timeout=40).read()
            local_bytes = open(os.path.join(ROOT, 'JISU', rel), 'rb').read()
            check('%s 라이브 SHA256 == 로컬 %s' % (name, rel),
                  hashlib.sha256(live_bytes).hexdigest() == hashlib.sha256(local_bytes).hexdigest(),
                  {'live': hashlib.sha256(live_bytes).hexdigest()[:20], 'local': hashlib.sha256(local_bytes).hexdigest()[:20], 'bytes': len(live_bytes)})
            txt = live_bytes.decode('utf-8', 'replace')
            if rel == 'admin-kpi-kakao.html':
                badm = re.findall(r'kakao|알림톡|notify_logs|kakao_config|dry.?run|solapi|aligo', txt, re.I)
                check('L-4 라이브 admin-kpi-kakao.html — 무료 KPI 대시보드(카카오/Dry-Run 0)',
                      'POSCO-M JISU 관리자 KPI 대시보드' in txt and badm == [] and 'KPI_ADMIN_API' in txt and 'jisu/kpi_daily' in txt, badm[:5])
            elif rel == 'index.html':
                check('L-5 라이브 index.html — 이월 배지 흰 글자·비서실장 하루 1개 점검 포함',
                      'chiefDailyCheck' in txt and 'jisu-chief-daily-check-v1:' in txt and 'color: #fff !important' in txt
                      and '.expand-card .cmd-item .meta span.carry-tag.hot' in txt and 'background: #b91c1c !important' in txt)
            else:
                check('L-6 라이브 login-gate.js — 관리자 KPI 대시보드 링크 라벨', '📊 관리자 KPI 대시보드' in txt and '카카오 알림톡' not in txt)

    # ══ 환경 검증 ═══════════════════════════════════════════════════════════
    forbidden = [a for a in attempted if any(k in a['u'] for k in ('/api/push', 'ntfy.sh', 'kakao', 'solapi.com', 'aligo.in', 'toast.com', '/api/kpi-rollup'))]
    db_writes = [a for a in attempted if a['m'] in ('PUT', 'POST', 'PATCH', 'DELETE') and ('firebase' in a['u'] or 'firebasedatabase' in a['u'])]
    check('E-1 pageerror 0 · 콘솔 error 0(차단 외부 제외)', len(errors) == 0, errors[:5])
    check('E-2 /api/push·ntfy·kakao·공급자 API·kpi-rollup·DB 쓰기 요청 0 (모든 외부 route.abort)',
          len(forbidden) == 0 and len(db_writes) == 0,
          {'blocked_total': len(attempted), 'forbidden': forbidden[:4], 'db_writes': db_writes[:4]})

    outj = os.path.join(OUT, 'posco-m-kpi-free-daily-check-qa-%s-20261222.json' % ('live' if LIVE else 'local'))
    with open(outj, 'w', encoding='utf-8') as f:
        json.dump({'live': LIVE, 'url': ORIGIN, 'result': RESULT, 'errors': errors, 'blocked': blocked[:20], 'attempted': attempted[:80]}, f, ensure_ascii=False, indent=1)
    fails = [r for r in RESULT if not r['ok']]
    print('\n== %s %d checks · %d PASS · %d FAIL ==' % ('LIVE' if LIVE else 'LOCAL', len(RESULT), len(RESULT) - len(fails), len(fails)))
    for r in fails[:25]:
        print('FAILED:', r['name'], r['detail'][:400])
    print('result json:', outj)
    sys.exit(0 if not fails else 1)


if __name__ == '__main__':
    asyncio.run(main())
