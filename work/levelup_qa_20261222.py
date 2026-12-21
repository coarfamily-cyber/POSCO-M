# -*- coding: utf-8 -*-
"""POSCO-M 12-22 지수 대시보드 4대 영역 전체 레벨업 — 격리 Chromium QA

확인 항목 (PC 1440×900 · 모바일 412×915)
  A  JISU/index.html PC — '오늘의 확인 1가지' 카드 + '바로 확인하기' 버튼 클릭(특이사항 영역 강조)
     · 동작 실행: 구역(핫스팟 열림) · 이월 모달 · #jgAdmin 승인 탭 · 4조 2교대 편성 섹션 · KPI 페이지
     · 파싱 일관성: [전체공지]/【전체공지】 메인·폴백 = 전체 공지(*), 요일 범위(차주/금주/다다음주) 메인·폴백 날짜 동일
     · 사이드바 교대별 완료율 요약(오늘/어제) + KPI 링크 · 4조 2교대 상태 라벨
     · 오프라인 배너·배지(끊김→재연결됨)
  B  JISU/index.html 모바일 412 — 알림 알약이 사이드바 흐름 안쪽(고정 아님) → 이동작업 드롭다운 등과 겹침 0
     · 가로 넘침 0 · '바로 확인하기' 클릭 동작
  C  admin-kpi-kakao.html PC/모바일 — 교대 필터·차트 라벨이 1조~4조 (주/야/휴 상태) · A~D조 0 · 차트 렌더 · 넘침 0
  D  pageerror 0 · 콘솔 error 0(차단 외부 제외) · firebaseio/ntfy/api/push 요청 0 (운영 DB 무쓰기)
  S  스크린샷 4장 이상 (downloads/)
  L  --live : 라이브 SHA256 == 로컬 + 라이브 DOM 검사

  로컬: LD_LIBRARY_PATH=/workspace/tmp/libs python3 work/levelup_qa_20261222.py
  라이브: LD_LIBRARY_PATH=/workspace/tmp/libs python3 work/levelup_qa_20261222.py --live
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
    RESULT.append({'name': name, 'ok': bool(ok), 'detail': str(detail)[:1500]})
    print(('OK   ' if ok else 'FAIL ') + name + ((' — ' + str(detail)[:300]) if detail else ''))


def init_dashboard(denied=False):
    return ("""
(function(){
try{
  var k = new Date(Date.now()+9*3600*1000);
  var day = k.getUTCFullYear()+'-'+String(k.getUTCMonth()+1).padStart(2,'0')+'-'+String(k.getUTCDate()).padStart(2,'0');
  sessionStorage.setItem('jisu-auto-excel-asked', day + (k.getUTCHours()>=18?'-pm':'-am'));
  localStorage.setItem('jisu-admin-session-v1', JSON.stringify({role:'dev', id:'7777', sid:'qa-levelup-20261222', device:'desktop', at:1}));
  if(sessionStorage.getItem('qa_levelup_seeded_20261222')) return;
  sessionStorage.setItem('qa_levelup_seeded_20261222','1');
  localStorage.setItem('jisu-user','김지수');
  localStorage.removeItem('jisu-chief-key');
  localStorage.removeItem('jisu-chief-daily-check-v1:'+day);
  localStorage.removeItem('jisu-chief-briefing-v1');
  /* 다른 미처리 후보(이월 3회+·판단 대기·승인 대기·미완료 구역)를 없애 오늘의 확인이 kpi_photo(특이사항)로 고정되게 한다 */
  localStorage.setItem('jisu-commands-v1', JSON.stringify([
    {id:'qa_done1', target:'inbound', kind:'instruction', text:'입고 자재 확인', at:'08:00', day: day, completed:true, completedAt:'08:30', crew:'2조', closed:true},
    {id:'qa_done2', target:'outbound', kind:'instruction', text:'출고 L1 18 TON', at:'09:00', day: day, completed:true, completedAt:'10:00', crew:'1조', closed:true}
  ]));
  var yk = new Date(Date.now()+9*3600*1000-86400000);
  var yday = yk.getUTCFullYear()+'-'+String(yk.getUTCMonth()+1).padStart(2,'0')+'-'+String(yk.getUTCDate()).padStart(2,'0');
  var prev = JSON.parse(localStorage.getItem('jisu-commands-v1')||'[]');
  prev.push({id:'qa_y1', target:'packaging', kind:'instruction', text:'포장 10 LOT', at:'09:00', day: yday, completed:true, completedAt:'11:00', crew:'3조', closed:true});
  localStorage.setItem('jisu-commands-v1', JSON.stringify(prev));
  localStorage.setItem('jisu-memos-v1', JSON.stringify([
    {id:'qa_memo1', target:'inbound', text:'바닥 물기 주의', at:'09:10', day: day, urgent:true, ack:false}
  ]));
  localStorage.setItem('jisu-schedule-v1','[]');
  localStorage.setItem('jisu-auth-users-v1','{}');
  %s
}catch(e){}
})();
""" % ("try{ Object.defineProperty(Notification, 'permission', { get: function(){ return 'denied'; }, configurable: true }); }catch(e){}" if denied else ""))


async def main():
    errors, blocked, attempted = [], [], []

    async def route_handler(route):
        req = route.request
        u = req.url
        if LIVE and u.startswith(ORIGIN):
            await route.continue_()
            return
        if not LIVE and u.startswith(ORIGIN):
            rel = u[len(ORIGIN):].split('?')[0].split('#')[0] or 'index.html'
            fp = os.path.join(ROOT, 'JISU', rel)
            if os.path.isfile(fp):
                ct = ('text/html; charset=utf-8' if fp.endswith('.html') else
                      'application/javascript; charset=utf-8' if fp.endswith('.js') else
                      'application/json' if fp.endswith(('.json', '.webmanifest')) else
                      'image/png' if fp.endswith('.png') else
                      'image/webp' if fp.endswith('.webp') else
                      'image/svg+xml' if fp.endswith('.svg') else 'application/octet-stream')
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
                if any(x in txt for x in ('Failed to load resource', 'ERR_FAILED', 'net::ERR', 'ERR_ABORTED', 'Not implemented')):
                    blocked.append('%s: %s' % (t, txt))
                else:
                    errors.append('%s-console: %s' % (t, txt))
        pg.on('console', on_console)

    async def new_ctx(browser, vp, mobile):
        ctx = await browser.new_context(viewport=vp, device_scale_factor=2 if mobile else 1, is_mobile=mobile, has_touch=mobile)
        await ctx.route(re.compile(r'^https?://'), route_handler)
        return ctx

    async def open_dash(ctx, tag, denied=False, wait=4300):
        pg = await ctx.new_page()
        wire(pg, tag)
        await pg.add_init_script(init_dashboard(denied))
        await pg.goto(ORIGIN + '?qa=' + str(int(time.time())), wait_until='load')
        await pg.wait_for_timeout(wait)
        try:
            await pg.evaluate("() => { const b = document.getElementById('jisuPwaBanner'); if (b && b.parentNode) b.parentNode.removeChild(b); }")
        except Exception:
            pass
        await pg.wait_for_timeout(250)
        return pg

    async def open_kpi(ctx, tag):
        pg = await ctx.new_page()
        wire(pg, tag)
        await pg.goto(KPI_URL + '?qa=' + str(int(time.time())), wait_until='load')
        await pg.wait_for_timeout(1100)
        return pg

    async with async_playwright() as p:
        browser = await p.chromium.launch(args=['--no-sandbox'])

        # ══ A. PC 1440×900 — JISU/index.html ══════════════════════════════════
        ctx = await new_ctx(browser, {'width': 1440, 'height': 900}, False)
        pg = await open_dash(ctx, 'pc-dash')
        d0 = await pg.evaluate("""() => {
          const box = document.getElementById('chiefDailyCheck');
          const go = box ? box.querySelector('[data-cdc-go]') : null;
          const r = box ? box.getBoundingClientRect() : null;
          const sum = document.getElementById('shiftCompletionSummary');
          return {
            admin: !!(window.JISU_LOGIN && window.JISU_LOGIN.adminSession && window.JISU_LOGIN.adminSession()),
            hidden: box ? box.hidden : null,
            key: box ? box.getAttribute('data-key') : '',
            title: box && box.querySelector('.cdc-main') ? box.querySelector('.cdc-main').textContent.trim() : '',
            goText: go ? go.textContent.trim() : '',
            hasDone: !!(box && box.querySelector('[data-cdc-done]')),
            visible: !!(box && r && r.width > 100 && r.height > 40 && getComputedStyle(box).display !== 'none'),
            sumHidden: sum ? sum.hidden : null,
            sumToday: sum && sum.querySelector('[data-scs-day="today"]') ? sum.querySelector('[data-scs-day="today"]').textContent : '',
            sumYest: sum && sum.querySelector('[data-scs-day="yesterday"]') ? sum.querySelector('[data-scs-day="yesterday"]').textContent : '',
            kpiHref: sum && sum.querySelector('a.scs-kpi') ? sum.querySelector('a.scs-kpi').getAttribute('href') : '',
            kpiTarget: sum && sum.querySelector('a.scs-kpi') ? sum.querySelector('a.scs-kpi').getAttribute('target') : '',
            overflow: Math.max(0, Math.round(document.documentElement.scrollWidth - window.innerWidth))
          };
        }""")
        check('A-1 PC 관리자 — 오늘의 확인 카드 + 바로 확인하기 버튼 + 확인 완료 버튼 · 특이사항 후보(kpi_photo)',
              d0['admin'] and d0['hidden'] is False and d0['visible'] and d0['key'] == 'kpi_photo'
              and d0['goText'] == '바로 확인하기' and d0['hasDone'] and re.match(r'^오늘은 .*확인해 보세요$', d0['title'] or '')
              and d0['overflow'] == 0, d0)

        shot_pc = os.path.join(OUT, 'posco-m-levelup-daily-check-pc-1440-20261222.png')
        await pg.screenshot(path=shot_pc)
        check('S-1 PC 1440 대시보드 스크린샷 저장', os.path.getsize(shot_pc) > 10000, shot_pc)

        # 실제 버튼 클릭 → 특이사항 영역(.home-memo) 강조 · 카드 유지(확인 완료 아님)
        await pg.evaluate("() => { const go = document.querySelector('#chiefDailyCheck [data-cdc-go]'); if (go) go.click(); }")
        await pg.wait_for_timeout(350)
        click_res = await pg.evaluate("""() => {
          const box = document.getElementById('chiefDailyCheck');
          const hm = document.querySelector('.home-memo');
          return { hidden: box.hidden, flashing: !!(hm && hm.classList.contains('jisu-search-flash')),
                   scrollY: Math.round(window.scrollY), memo: hm ? hm.textContent.slice(0, 60) : null };
        }""")
        check('A-2 「바로 확인하기」 실제 클릭 — 특이사항 영역 강조(.jisu-search-flash) · 카드는 유지',
              click_res['hidden'] is False and click_res['flashing'], click_res)

        # 동작별 실행(구역·이월·관리자·4조2교대·KPI)
        await pg.evaluate("() => window.jisuRunDailyCheckAction({key:'review_pending', action:{type:'zone', zone:'inbound', reason:'review'}})")
        await pg.wait_for_timeout(350)
        zone_open = await pg.evaluate("() => !!document.querySelector('#hotspot-inbound.is-open')")
        await pg.evaluate("() => window.jisuRunDailyCheckAction({key:'carry_hot', action:{type:'carry', zone:'inbound'}})")
        await pg.wait_for_timeout(300)
        carry_open = await pg.evaluate("() => { const m = document.querySelector('.rv-modal'); return !!(m && !m.hidden && getComputedStyle(m).display !== 'none'); }")
        await pg.evaluate("() => { const m = document.querySelector('.rv-modal'); if (m && !m.hidden) { const c = m.querySelector('[data-rv-close]'); if (c) c.click(); else m.hidden = true; } }")
        await pg.wait_for_timeout(150)
        await pg.evaluate("() => window.jisuRunDailyCheckAction({key:'approvals', action:{type:'admin', tab:'users'}})")
        await pg.wait_for_timeout(300)
        admin_open = await pg.evaluate("""() => ({ on: document.getElementById('jgAdmin').classList.contains('on'),
          users: !!document.querySelector('#jgAdmin [data-jg-tab="users"].on') })""")
        await pg.evaluate("() => window.jisuRunDailyCheckAction({key:'shift_zone', action:{type:'shift', reason:'no_crew'}})")
        await pg.wait_for_timeout(450)
        shift_open = await pg.evaluate("""() => { const d = document.querySelector('#jgAdmin .jg-shift-details');
          return { exists: !!d, open: !!(d && d.open), summary: d && d.querySelector('summary') ? d.querySelector('summary').textContent : '' }; }""")
        shot_shift = os.path.join(OUT, 'posco-m-levelup-shift-admin-pc-1440-20261222.png')
        await pg.screenshot(path=shot_shift)
        await pg.evaluate("() => { try { window.JISU_LOGIN.closePanel(); } catch(e){} }")
        await pg.wait_for_timeout(150)
        kpi_open = await pg.evaluate("""() => { window.__qaOpened = ''; const orig = window.open;
          window.open = function(u){ window.__qaOpened = String(u); return null; };
          const r = window.jisuRunDailyCheckAction({key:'kpi_photo', action:{type:'kpi', href:'./admin-kpi-kakao.html'}});
          window.open = orig; return { r: r, url: window.__qaOpened }; }""")
        check('A-3 「바로 확인하기」 동작 5종 — 구역(핫스팟) · 이월 모달 · #jgAdmin 승인 탭 · 4조 2교대 편성 · KPI 페이지',
              bool(zone_open) and bool(carry_open) and admin_open['on'] and admin_open['users']
              and shift_open['exists'] and shift_open['open'] and '4조 2교대 편성' in (shift_open['summary'] or '')
              and kpi_open['r'] is True and 'admin-kpi-kakao.html' in (kpi_open['url'] or ''),
              {'zone': zone_open, 'carry': carry_open, 'admin': admin_open, 'shift': shift_open, 'kpi': kpi_open})

        # 파싱 일관성: [전체공지]·요일 범위
        parse_res = await pg.evaluate("""() => {
          const P = (t) => window.jisuBatchApi.parse(t, 'inbound');
          const Lc = (t) => window.jisuQuotaShield.localBatchItems(t, 'inbound');
          const n1 = P('[전체공지] 오늘 전체 교육'), n2 = P('【전체공지】 오늘 전체 교육');
          const l1 = Lc('[전체공지] 오늘 전체 교육');
          const k = new Date(Date.now()+9*3600*1000);
          const ymd = k.toISOString().slice(0,10);
          const D = { 일:0, 월:1, 화:2, 수:3, 목:4, 금:5, 토:6 };
          const add = (n) => new Date(Date.parse(ymd+'T00:00:00Z') + n*86400000).toISOString().slice(0,10);
          const cur = new Date(ymd+'T00:00:00Z').getUTCDay();
          const nextMon = ((1-cur+7)%7)||7, todayOff = cur===0?6:cur-1, off = d => d===0?6:d-1;
          const range = (a,b) => { const o=[]; for(let t=Date.parse(a+'T00:00:00Z'); t<=Date.parse(b+'T00:00:00Z'); t+=86400000) o.push(new Date(t).toISOString().slice(0,10)); return o; };
          const cases = [
            ['차주 화~목 포장 2동 10 LOT', range(add(nextMon+off(D['화'])), add(nextMon+off(D['목'])))],
            ['금주 수~금 출고 L1 18 TON', range(add(off(D['수'])-todayOff), add(off(D['금'])-todayOff))],
            ['다다음주 월~수 입고 PP 10톤', range(add(nextMon+7+off(D['월'])), add(nextMon+7+off(D['수'])))]
          ];
          const cRes = cases.map(([text, exp]) => {
            const mp = P(text).map(g => g.date), lp = Lc(text).map(x => x.date);
            return { text: text, main: mp, local: lp, exp: exp,
              ok: JSON.stringify(mp) === JSON.stringify(exp) && JSON.stringify(lp) === JSON.stringify(exp) };
          });
          return {
            main1: n1.length === 1 && n1[0].items[0].target === '*' && n1[0].items[0].kind === 'notice',
            main2: n2.length === 1 && n2[0].items[0].target === '*' && n2[0].items[0].kind === 'notice',
            local1: l1.length === 1 && l1[0].target === '*' && l1[0].kind === 'notice',
            cases: cRes
          };
        }""")
        check('A-4 파서 — [전체공지]·【전체공지】 메인·폴백 모두 전체 공지 · 요일 범위(차주/금주/다다음주) 메인·폴백 날짜 동일',
              parse_res['main1'] and parse_res['main2'] and parse_res['local1'] and all(c['ok'] for c in parse_res['cases']),
              parse_res)

        check('A-5 사이드바 교대별 완료율 요약 — 오늘 1조/2조 상태·어제 3조 100% · KPI 페이지 링크',
              d0['sumHidden'] is False and bool(re.search(r'1조\([주야휴]\d\) 1/1 100%', d0['sumToday'] or ''))
              and bool(re.search(r'어제|2조', d0['sumToday'] + d0['sumYest']))
              and re.search(r'3조\([주야휴]\d\) 1/1 100%', d0['sumYest'] or '') is not None
              and d0['kpiHref'] == './admin-kpi-kakao.html' and d0['kpiTarget'] == '_blank',
              {'today': d0['sumToday'], 'yest': d0['sumYest'], 'href': d0['kpiHref']})

        # 오프라인 배너·배지
        off_res = await pg.evaluate("""() => {
          window.jisuDbStatusPaint('off');
          const ob = document.getElementById('jisuOfflineBanner');
          const bd = document.getElementById('jisuDbBadge');
          const off = { banner: !!(ob && !ob.hidden), text: ob ? ob.textContent : '', retry: !!(ob && ob.querySelector('#jisuOfflineRetry')),
                        badge: bd ? bd.textContent : '', display: bd ? bd.style.display : '' };
          return off;
        }""")
        shot_off = os.path.join(OUT, 'posco-m-levelup-offline-banner-pc-1440-20261222.png')
        await pg.screenshot(path=shot_off)
        on_res = await pg.evaluate("""() => {
          window.jisuDbStatusPaint('on');
          const ob = document.getElementById('jisuOfflineBanner');
          const bd = document.getElementById('jisuDbBadge');
          return { bannerHidden: ob ? ob.hidden : null, badge: bd ? bd.textContent : '', display: bd ? bd.style.display : '' };
        }""")
        check('A-6 오프라인 배너·재연결 — 끊김 안내+재연결 버튼+배지 표시, 돌아오면 배너 숨김·DB 재연결됨 표시',
              off_res['banner'] and '실시간 동기화 서버와 연결이 끊겼어요' in off_res['text'] and off_res['retry']
              and 'DB 오프라인' in off_res['badge'] and off_res['display'] == 'inline-flex'
              and on_res['bannerHidden'] is True and on_res['badge'] == 'DB 재연결됨' and on_res['display'] == 'inline-flex',
              {'off': off_res, 'on': on_res})
        await ctx.close()

        # ══ B. 모바일 412×915 — JISU/index.html ═══════════════════════════════
        ctx2 = await new_ctx(browser, {'width': 412, 'height': 915}, True)
        pg2 = await open_dash(ctx2, 'm412-dash', denied=True)
        mres = await pg2.evaluate("""() => {
          const pill = document.getElementById('jisuNotifAsk');
          const pr = pill ? pill.getBoundingClientRect() : null;
          const cs = pill ? getComputedStyle(pill) : null;
          const side = pill ? pill.closest('.cmd-side') : null;
          const box = document.getElementById('chiefDailyCheck');
          const go = box ? box.querySelector('[data-cdc-go]') : null;
          return {
            pillExists: !!pill, pillText: pill ? pill.textContent : '', pos: cs ? cs.position : '',
            inlineCls: !!(pill && pill.classList.contains('jisu-notif-inline')), inSide: !!side,
            pillRect: pr ? { x: Math.round(pr.left), y: Math.round(pr.top), w: Math.round(pr.width), h: Math.round(pr.height), bottom: Math.round(pr.bottom) } : null,
            sideW: side ? Math.round(side.getBoundingClientRect().width) : null,
            boxHidden: box ? box.hidden : null, goText: go ? go.textContent.trim() : '',
            goInView: !!(go && go.getBoundingClientRect().width > 30),
            overflow: Math.max(0, Math.round(document.documentElement.scrollWidth - window.innerWidth))
          };
        }""")
        check('B-1 412 모바일 — 알림 차단 알약이 사이드바 흐름 안쪽 배치(position:static · .cmd-side 안) · 가로 넘침 0 · 확인 카드/B 버튼 표시',
              mres['pillExists'] and '알림 차단됨' in (mres['pillText'] or '') and mres['pos'] == 'static'
              and mres['inlineCls'] and mres['inSide'] and mres['overflow'] == 0
              and mres['boxHidden'] is False and mres['goText'] == '바로 확인하기' and mres['goInView'],
              mres)

        # 여러 스크롤 위치에서 이동작업 드롭다운 등 입력 컨트롤과 겹침 0
        overlaps = []
        for label, expr in [
            ('top', "() => window.scrollTo(0, 0)"),
            ('cmdMove', "() => { const e = document.getElementById('cmdMove'); if (e) window.scrollTo(0, Math.max(0, e.getBoundingClientRect().top + window.scrollY - window.innerHeight + 180)); }"),
            ('bottom', "() => window.scrollTo(0, document.documentElement.scrollHeight)")
        ]:
            await pg2.evaluate(expr)
            await pg2.wait_for_timeout(350)
            ov = await pg2.evaluate("""() => {
              const pill = document.getElementById('jisuNotifAsk');
              if (!pill) return { pill: null, overlaps: [] };
              const p = pill.getBoundingClientRect();
              const ids = ['cmdTarget','cmdText','cmdMove','cmdFrom','cmdTo','cmdSubmit','sideToolsBottom','kpiBtn','xlsxTop'];
              const overlaps = [];
              const explain = [];
              ids.forEach(id => {
                const e = document.getElementById(id); if (!e) return;
                const b = e.getBoundingClientRect();
                const hit = !(b.right <= p.left || b.left >= p.right || b.bottom <= p.top || b.top >= p.bottom);
                if (hit) overlaps.push(id);
                if (b.width > 0 && b.height > 0) explain.push(id + ':' + (hit ? 'HIT' : 'ok'));
              });
              return { pill: { top: Math.round(p.top), bottom: Math.round(p.bottom) }, overlaps: overlaps, explain: explain,
                       scrollY: Math.round(window.scrollY), overflow: Math.max(0, Math.round(document.documentElement.scrollWidth - window.innerWidth)) };
            }""")
            overlaps.append({'at': label, **ov})
        check('B-2 412 모바일(상단·이동작업·하단 스크롤) — 플로팅 알약이 이동작업 선택창/등록 버튼 등 입력 컨트롤을 가리지 않음(겹침 0)',
              all(len(o['overlaps']) == 0 for o in overlaps) and all(o.get('overflow', 0) == 0 for o in overlaps), overlaps)

        # 모바일에서도 바로 확인하기 클릭 동작
        await pg2.evaluate("() => window.scrollTo(0, 0)")
        await pg2.wait_for_timeout(200)
        await pg2.evaluate("() => { const go = document.querySelector('#chiefDailyCheck [data-cdc-go]'); if (go) go.click(); }")
        await pg2.wait_for_timeout(350)
        mclick = await pg2.evaluate("""() => { const hm = document.querySelector('.home-memo'); const box = document.getElementById('chiefDailyCheck');
          return { flashing: !!(hm && hm.classList.contains('jisu-search-flash')), hidden: box.hidden }; }""")
        check('B-3 412 모바일 — 「바로 확인하기」 클릭 동작(특이사항 영역 강조) · 카드 유지', mclick['flashing'] and mclick['hidden'] is False, mclick)
        shot_m = os.path.join(OUT, 'posco-m-levelup-mobile-412-20261222.png')
        await pg2.evaluate("() => window.scrollTo(0, 0)")
        await pg2.wait_for_timeout(250)
        await pg2.screenshot(path=shot_m)
        check('S-2 412×915 모바일 대시보드 스크린샷 저장', os.path.getsize(shot_m) > 10000, shot_m)
        await ctx2.close()

        # ══ C. admin-kpi-kakao.html PC + 모바일 ═══════════════════════════════
        ctx3 = await new_ctx(browser, {'width': 1440, 'height': 900}, False)
        pg3 = await open_kpi(ctx3, 'pc-kpi')
        KPI_PROBE = """() => {
          const api = window.KPI_ADMIN_API;
          const opts = Array.from(document.querySelectorAll('#filter-shift option')).map(o => [o.value, o.textContent]);
          const c = document.getElementById('shiftChart');
          let drawn = 0, cw = 0, ch = 0;
          try { const ctx = c.getContext('2d'); const d = ctx.getImageData(0, 0, c.width, c.height).data; cw = c.width; ch = c.height;
            for (let i = 3; i < d.length; i += 4) { if (d[i] !== 0) { drawn++; if (drawn > 200) break; } } } catch (e) {}
          const rows = api ? JSON.parse(JSON.stringify(api.currentShiftRows())) : [];
          const metrics = api ? api.computeMetrics() : null;
          const txt = document.body.innerText || '';
          return {
            mode: api ? api.getMode() : null, opts, rows, rowsLabel: rows.map(r => r.label),
            shiftLabels: metrics ? JSON.parse(JSON.stringify(metrics.shiftLabels)) : [],
            shiftData: metrics ? JSON.parse(JSON.stringify(metrics.shiftData)) : [],
            shiftSub: (document.getElementById('shift-sub') || {}).textContent || '',
            badAd: /[ABCD]조\\s*\\([주야]\\)/.test(txt), hasCrew: /1조/.test(txt) && /4조/.test(txt),
            chart: { w: cw, h: ch, drawn }, overflow: Math.max(0, Math.round(document.documentElement.scrollWidth - window.innerWidth)),
            cards: document.querySelectorAll('#kpi-cards-grid .kpi-stat').length
          };
        }"""
        k1 = await pg3.evaluate(KPI_PROBE)
        ok_labels = all(re.match(r'^[1-4]조 \([주야휴][12]\)$', lab or '') for lab in k1['rowsLabel']) and len(k1['rowsLabel']) == 4 \
            and [o[0] for o in k1['opts']] == ['ALL', '1조', '2조', '3조', '4조'] \
            and all(re.match(r'^[1-4]조 \([주야휴][12]\)$', o[1] or '') for o in k1['opts'][1:]) \
            and k1['shiftLabels'] == k1['rowsLabel'] and not k1['badAd'] and '주주야야휴휴' in k1['shiftSub']
        check('C-1 KPI 페이지 PC — 교대 필터·차트 라벨이 1조~4조(주/야/휴 상태)로 통일 · A~D조 0 · 차트 렌더 · 넘침 0',
              k1['mode'] == 'sim' and ok_labels and k1['hasCrew'] and k1['chart']['drawn'] > 100 and k1['overflow'] == 0 and k1['cards'] == 6
              and len(k1['shiftData']) == 4 and all(v > 0 for v in k1['shiftData']), k1)
        await pg3.evaluate("() => { const s = document.getElementById('filter-shift'); s.value = '1조'; s.dispatchEvent(new Event('change', { bubbles: true })); }")
        await pg3.wait_for_timeout(500)
        k2 = await pg3.evaluate("() => ({ shift: window.KPI_ADMIN_API.state.shift, cards: document.querySelectorAll('#kpi-cards-grid .kpi-stat').length, overflow: Math.max(0, Math.round(document.documentElement.scrollWidth - window.innerWidth)) })")
        check('C-2 KPI 페이지 교대 필터 1조 선택 동작 · 카드 유지 · 넘침 0', k2['shift'] == '1조' and k2['cards'] == 6 and k2['overflow'] == 0, k2)
        await pg3.evaluate("() => { const s = document.getElementById('filter-shift'); s.value = 'ALL'; s.dispatchEvent(new Event('change', { bubbles: true })); window.scrollTo(0, 0); }")
        await pg3.wait_for_timeout(500)
        shot_k = os.path.join(OUT, 'posco-m-levelup-kpi-labels-pc-1440-20261222.png')
        await pg3.screenshot(path=shot_k, full_page=False)
        check('S-3 KPI 페이지 PC 스크린샷 저장', os.path.getsize(shot_k) > 10000, shot_k)
        await ctx3.close()

        ctx4 = await new_ctx(browser, {'width': 412, 'height': 915}, True)
        pg4 = await open_kpi(ctx4, 'm412-kpi')
        k4 = await pg4.evaluate(KPI_PROBE)
        check('C-3 KPI 페이지 412 모바일 — 1~4조 라벨 통일 · 카드 6 · 차트 렌더 · 넘침 0',
              k4['mode'] == 'sim' and not k4['badAd'] and k4['cards'] == 6 and k4['chart']['drawn'] > 100 and k4['overflow'] == 0,
              {'labels': k4['rowsLabel'], 'ov': k4['overflow'], 'chart': k4['chart'], 'cards': k4['cards']})
        shot_km = os.path.join(OUT, 'posco-m-levelup-kpi-labels-mobile-412-20261222.png')
        await pg4.screenshot(path=shot_km)
        check('S-4 KPI 페이지 412 스크린샷 저장', os.path.getsize(shot_km) > 10000, shot_km)
        await ctx4.close()

        # ══ D. 오류·네트워크 ══════════════════════════════════════════════════
        check('D-1 pageerror 0 · 콘솔 error 0(차단 외부 제외)', len(errors) == 0, errors[:5])
        badnet = [x for x in attempted if re.search(r'firebaseio|ntfy|api/push|kpi-rollup|kakao|solapi', x['u'])]
        check('D-2 운영 DB 쓰기·실제 푸시/알림 요청 0 (외부 요청은 전부 차단)', len(badnet) == 0 and len(attempted) >= 0,
              {'attempted': len(attempted), 'bad': badnet[:5]})

        # ══ L. 라이브 SHA256 ═══════════════════════════════════════════════════
        if LIVE:
            for rel in ['index.html', 'admin-kpi-kakao.html']:
                local_bytes = open(os.path.join(ROOT, 'JISU', rel), 'rb').read()
                req = urllib.request.Request(ORIGIN + rel + '?qa=' + str(int(time.time())), headers={'User-Agent': 'Mozilla/5.0', 'Cache-Control': 'no-cache'})
                live_bytes = urllib.request.urlopen(req, timeout=40).read()
                check('%s 라이브 SHA256 == 로컬' % rel,
                      hashlib.sha256(live_bytes).hexdigest() == hashlib.sha256(local_bytes).hexdigest(),
                      {'live': hashlib.sha256(live_bytes).hexdigest()[:24], 'local': hashlib.sha256(local_bytes).hexdigest()[:24], 'bytes': len(live_bytes)})
        await browser.close()

    passed = sum(1 for r in RESULT if r['ok'])
    total = len(RESULT)
    print('\nTOTAL %d checks, PASS %d, FAIL %d' % (total, passed, total - passed))
    outj = os.path.join(OUT, 'posco-m-levelup-qa-%s-20261222.json' % ('live' if LIVE else 'local'))
    with open(outj, 'w', encoding='utf-8') as f:
        json.dump({'live': LIVE, 'at': time.strftime('%Y-%m-%d %H:%M:%S'), 'pass': passed, 'total': total, 'checks': RESULT}, f, ensure_ascii=False, indent=1)
    print('json:', outj)
    sys.exit(0 if passed == total else 1)


asyncio.run(main())
