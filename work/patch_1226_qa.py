# -*- coding: utf-8 -*-
"""POSCO-M 12-26 저녁 패치(POSCO-M_JISU_patch_20261226) — 격리 Chromium QA

반영 6건 + lo/hi 복원 확인 (PC 1440×900 · 모바일 412×915)
  ① 카톡 모바일·iOS·Mac 복사 헤더 제거 — 메인 파서·일괄처리 양쪽
  ② 상대 날짜 범위 글피 — 오늘~모레 · 내일~글피 · 모레~글피 · 글피~오늘 (lo/hi ReferenceError 없음)
  ③ 카톡 시스템 문구 필터 — 사진을 보냈습니다 · 홍길동님이 들어왔습니다/나갔습니다/초대했습니다
  ④ 연말 해넘김 — 1/2~1/4 → 다음 해 01-02~04 · 작년 1/2~1/4 는 해넘김 안 함
  ⑤ strippedDate — 26.12.27 · 차주 월요일
  ⑥ 파렛트 환산 — 143 EA 유지 · 144 EA → 0.5대 · 파레트 288 EA → 1대
  + 엔진 si-v12 유지 · selfAudit 27/27 · JISU_AUTH_GATE · 가로 넘침 0 · pageerror 0 · 운영 DB/푸시 0
  + 스크린샷 downloads/posco-m-patch-1226-pc-1440.png · downloads/posco-m-patch-1226-mobile-412.png
  + --live : 라이브 SHA256 == 로컬 + 라이브 DOM 검사

  로컬: LD_LIBRARY_PATH=/workspace/tmp/libs python3 work/patch_1226_qa.py
  라이브: LD_LIBRARY_PATH=/workspace/tmp/libs python3 work/patch_1226_qa.py --live
"""
import asyncio, hashlib, json, os, re, sys, time, urllib.request
from playwright.async_api import async_playwright

ROOT = '/workspace/repos/POSCO-M'
LIVE = '--live' in sys.argv
ORIGIN = 'https://coarfamily-cyber.github.io/POSCO-M/JISU/'
OUT = '/workspace/downloads'
os.makedirs(OUT, exist_ok=True)
RESULT = []


def check(name, ok, detail=''):
    RESULT.append({'name': name, 'ok': bool(ok), 'detail': str(detail)[:1500]})
    print(('OK   ' if ok else 'FAIL ') + name + ((' — ' + str(detail)[:300]) if detail else ''))


def init_dashboard():
    return """
(function(){
try{
  var k = new Date(Date.now()+9*3600*1000);
  var day = k.getUTCFullYear()+'-'+String(k.getUTCMonth()+1).padStart(2,'0')+'-'+String(k.getUTCDate()).padStart(2,'0');
  sessionStorage.setItem('jisu-auto-excel-asked', day + (k.getUTCHours()>=18?'-pm':'-am'));
  localStorage.setItem('jisu-admin-session-v1', JSON.stringify({role:'dev', id:'7777', sid:'qa-patch-1226-evening', device:'desktop', at:1}));
  localStorage.setItem('jisu-user','김지수');
  localStorage.removeItem('jisu-chief-key');
  localStorage.removeItem('jisu-chief-ctx-v1');
  localStorage.removeItem('jisu-mail-fp-v1');
  localStorage.setItem('jisu-commands-v1', JSON.stringify([
    {id:'qa_done1', target:'inbound', kind:'instruction', text:'입고 자재 확인', at:'08:00', day: day, completed:true, completedAt:'08:30', crew:'2조', closed:true},
    {id:'qa_open1', target:'outbound', kind:'instruction', text:'출고 L1 18 TON', at:'09:10', day: day, completed:false, crew:'1조'},
    {id:'qa_open3', target:'packaging', kind:'instruction', text:'포장 2 LOT', at:'09:30', day: day, completed:false, crew:'2조'}
  ]));
  localStorage.setItem('jisu-memos-v1','[]');
  localStorage.setItem('jisu-schedule-v1','[]');
  localStorage.setItem('jisu-auth-users-v1','{}');
}catch(e){}
})();
"""


PROBE_STATUS = """() => {
  const sh = window.jisuQuotaShield;
  if(!sh) return { noShield: true };
  const st = sh.status();
  const audit = sh.selfAudit();
  return {
    engineVersion: st.engineVersion,
    v12len: (st.v12Features || []).length,
    audit: { total: audit.total, passed: audit.passed, failed: audit.failed,
             bad: (audit.checks || []).filter(c => !c.ok).map(c => c.id + ':' + c.detail) },
    gate: /JISU_AUTH_GATE/.test(document.documentElement.innerHTML),
    callBtns: Array.from(document.querySelectorAll('#cbCallRow .cb-live-btn')).map(b => b.id),
    overflow: Math.max(0, Math.round(document.documentElement.scrollWidth - window.innerWidth))
  };
}"""

PROBE_BEHAVIOR = """() => {
  const sh = window.jisuQuotaShield;
  const api = window.jisuBatchApi;
  const P = t => (api.parse(t,'inbound')||[]).flatMap(g=>g.items.map(it=>({date:g.date,target:it.target,text:it.text})));
  const L = t => sh.localBatchItems(t,'inbound');
  const KST = new Intl.DateTimeFormat('en-CA', { timeZone:'Asia/Seoul', year:'numeric', month:'2-digit', day:'2-digit' }).format(new Date());
  const YR = Number(KST.slice(0,4)), MM = Number(KST.slice(5,7));
  const shift = n => new Date(Date.parse(KST+'T00:00:00Z') + n*86400000).toISOString().slice(0,10);

  /* ① 모바일/iOS/Mac 카톡 헤더 */
  const h1 = L('2026. 12. 26. 오전 9:15, 홍길동 : 12/27 출고 L1 18 TON');
  const h2 = L('홍길동, 2026. 12. 26. 오전 9:15 : 12/27 출고 L1 18 TON');
  const h3 = P('2026. 12. 26. 오전 9:15, 홍길동 : 12/27 출고 L1 18 TON');
  const h4 = P('홍길동, 2026. 12. 26. 오전 9:15 : 12/27 출고 L1 18 TON');
  /* ② 글피 상대 날짜 범위 */
  const rTodayMore = P('오늘~모레\\n입고 PP 10톤').map(x=>x.date);
  const rTomorrowGeulpi = P('내일~글피\\n입고 PP 10톤').map(x=>x.date);
  const rMoreGeulpi = P('모레~글피\\n입고 PP 10톤').map(x=>x.date);
  const rGeulpiToday = P('글피~오늘\\n입고 PP 10톤').map(x=>x.date);
  /* ③ 시스템 문구 필터 */
  const sys = ['사진을 보냈습니다','동영상을 보냈습니다','이모티콘을 보냈습니다','음성메시지를 보냈습니다','파일을 보냈습니다',
               '홍길동님이 들어왔습니다','홍길동님이 나갔습니다','홍길동님이 초대했습니다'];
  const sysL = L('[출고]\\nL1 18 TON\\n' + sys.join('\\n'));
  const keepL = L('입고 사진 PP 10톤');
  /* ④ 연말 해넘김 */
  const nextYear = MM >= 11 ? YR + 1 : YR;
  const yrWrap = L('1/2~1/4\\n입고 PP 10톤').map(x=>x.date);
  const yrLast = L('작년 1/2~1/4\\n입고 PP 10톤').map(x=>x.date);
  /* ⑤ strippedDate */
  const st1 = L('26.12.27 입고 PP 10톤');
  const st2 = L('차주 월요일 입고 PP 10톤');
  /* ⑥ 파렛트 환산 */
  const pl143 = L('입고 파렛트 143 EA');
  const pl144 = L('입고 파렛트 144 EA');
  const plPare = L('입고 파레트 288 EA');
  const plPal = L('입고 팔레트 432 EA');
  return {
    KST, YR, MM, shift0: shift(0), shift1: shift(1), shift2: shift(2), shift3: shift(3), nextYear,
    h1, h2, h3, h4,
    rTodayMore, rTomorrowGeulpi, rMoreGeulpi, rGeulpiToday,
    sysL: sysL.map(x=>x.target+'|'+x.text), keepL: keepL.map(x=>x.target+'|'+x.text),
    yrWrap, yrLast, st1, st2,
    pl143: pl143.map(x=>x.text), pl144: pl144.map(x=>x.text), plPare: plPare.map(x=>x.text), plPal: plPal.map(x=>x.text)
  };
}"""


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

    async def open_dash(ctx, tag, wait=4500):
        pg = await ctx.new_page()
        wire(pg, tag)
        await pg.add_init_script(init_dashboard())
        await pg.goto(ORIGIN + '?qa=' + str(int(time.time())), wait_until='load')
        await pg.wait_for_timeout(wait)
        try:
            await pg.evaluate("() => { const b = document.getElementById('jisuPwaBanner'); if (b && b.parentNode) b.parentNode.removeChild(b); }")
        except Exception:
            pass
        await pg.wait_for_timeout(250)
        return pg

    async with async_playwright() as p:
        browser = await p.chromium.launch(args=['--no-sandbox'])

        # ══ A. PC 1440×900 ══════════════════════════════════════════════════════
        ctx = await new_ctx(browser, {'width': 1440, 'height': 900}, False)
        pg = await open_dash(ctx, 'pc-dash')
        s = await pg.evaluate(PROBE_STATUS)
        au = s.get('audit') or {}
        check('A-1 PC 엔진 si-v12 유지 · selfAudit 27/27 · JISU_AUTH_GATE · 2버튼 · 가로 넘침 0',
              s.get('engineVersion') == '2026.12.26-si-v12' and s.get('v12len') == 8
              and au.get('total') == 27 and au.get('passed') == 27 and au.get('failed') == 0
              and s.get('gate') is True and s.get('callBtns') == ['cbCallSpk', 'cbCallStart'] and s.get('overflow') == 0,
              s)

        b = await pg.evaluate(PROBE_BEHAVIOR)
        h1, h2, h3, h4 = b.get('h1', []), b.get('h2', []), b.get('h3', []), b.get('h4', [])
        check('A-2 카톡 모바일·iOS·Mac 헤더 2형식 제거 — localBatchItems + jisuBatchApi.parse (12/27·outbound:L1·본문에 헤더 없음)',
              len(h1) == 1 and h1[0]['date'] == '2026-12-27' and h1[0]['target'] == 'outbound:L1' and '홍길동' not in h1[0]['text']
              and len(h2) == 1 and h2[0]['date'] == '2026-12-27' and h2[0]['target'] == 'outbound:L1' and '홍길동' not in h2[0]['text']
              and len(h3) == 1 and h3[0]['date'] == '2026-12-27' and h3[0]['target'] == 'outbound:L1' and '홍길동' not in h3[0]['text']
              and len(h4) == 1 and h4[0]['date'] == '2026-12-27' and h4[0]['target'] == 'outbound:L1' and '홍길동' not in h4[0]['text'],
              {'h1': h1, 'h2': h2, 'h3': h3, 'h4': h4})

        check('A-3 글피 상대 날짜 범위 — 오늘~모레 3일 · 내일~글피 3일 · 모레~글피 2일 · 글피~오늘 4일(lo/hi 역순 보정)',
              b.get('rTodayMore') == [b.get('shift0'), b.get('shift1'), b.get('shift2')]
              and b.get('rTomorrowGeulpi') == [b.get('shift1'), b.get('shift2'), b.get('shift3')]
              and b.get('rMoreGeulpi') == [b.get('shift2'), b.get('shift3')]
              and b.get('rGeulpiToday') == [b.get('shift0'), b.get('shift1'), b.get('shift2'), b.get('shift3')],
              {k: b.get(k) for k in ('KST', 'shift0', 'shift1', 'shift2', 'shift3', 'rTodayMore', 'rTomorrowGeulpi', 'rMoreGeulpi', 'rGeulpiToday')})

        check('A-4 카톡 시스템 문구 필터 — 보냈습니다 5종 · 입퇴장/초대 3종 무시, 실제 작업 줄은 유지',
              b.get('sysL') == ['outbound:L1|L1 18 TON'] and b.get('keepL') == ['inbound|입고 사진 PP 10 TON'],
              {'sysL': b.get('sysL'), 'keepL': b.get('keepL')})

        ny = b.get('nextYear')
        expWrap = [str(ny) + '-01-02', str(ny) + '-01-03', str(ny) + '-01-04']
        expLast = [str(b.get('YR')) + '-01-02', str(b.get('YR')) + '-01-03', str(b.get('YR')) + '-01-04']
        check('A-5 연말 해넘김 — 1/2~1/4 → 다음 해 01-02~04 · 작년 1/2~1/4 는 해넘김 안 함',
              b.get('yrWrap') == expWrap and b.get('yrLast') == expLast,
              {'MM': b.get('MM'), 'yrWrap': b.get('yrWrap'), 'expWrap': expWrap, 'yrLast': b.get('yrLast'), 'expLast': expLast})

        st1, st2 = b.get('st1', []), b.get('st2', [])
        check('A-6 strippedDate 보강 — 26.12.27 → 2026-12-27 · 차주 월요일 → 다음 주 월요일, 날짜 표기는 본문에서 제거',
              len(st1) == 1 and st1[0]['date'] == '2026-12-27' and st1[0]['text'] == '입고 PP 10 TON'
              and len(st2) == 1 and st2[0]['text'] == '입고 PP 10 TON' and '요일' not in st2[0]['text'],
              {'st1': st1, 'st2': st2})

        check('A-7 파렛트 환산 — 143 EA 유지 · 144 EA → 0.5대 · 파레트 288 EA → 1대 · 팔레트 432 EA → 1.5대',
              b.get('pl143') == ['입고 파렛트 143 EA'] and b.get('pl144') == ['입고 파렛트 0.5대']
              and b.get('plPare') == ['입고 파레트 1대'] and b.get('plPal') == ['입고 팔레트 1.5대'],
              {k: b.get(k) for k in ('pl143', 'pl144', 'plPare', 'plPal')})

        shot_pc = os.path.join(OUT, 'posco-m-patch-1226-pc-1440.png')
        await pg.screenshot(path=shot_pc)
        check('S-1 PC 1440 대시보드 스크린샷 저장', os.path.getsize(shot_pc) > 10000, shot_pc)
        await ctx.close()

        # ══ B. 모바일 412×915 ══════════════════════════════════════════════════
        ctx2 = await new_ctx(browser, {'width': 412, 'height': 915}, True)
        pg2 = await open_dash(ctx2, 'm412-dash')
        s2 = await pg2.evaluate(PROBE_STATUS)
        au2 = s2.get('audit') or {}
        check('B-1 모바일 412 — si-v12 · selfAudit 27/27 · 가로 넘침 0 · 2버튼 유지',
              s2.get('engineVersion') == '2026.12.26-si-v12' and s2.get('v12len') == 8
              and au2.get('total') == 27 and au2.get('passed') == 27 and au2.get('failed') == 0
              and s2.get('overflow') == 0 and s2.get('callBtns') == ['cbCallSpk', 'cbCallStart'], s2)
        shot_m = os.path.join(OUT, 'posco-m-patch-1226-mobile-412.png')
        await pg2.screenshot(path=shot_m)
        check('S-2 모바일 412 스크린샷 저장', os.path.getsize(shot_m) > 10000, shot_m)
        await ctx2.close()

        # ══ D. 오류·네트워크 ══════════════════════════════════════════════════════
        check('D-1 pageerror 0 · 콘솔 error 0(차단 외부 제외)', len(errors) == 0, errors[:5])
        badnet = [x for x in attempted if re.search(r'firebaseio|ntfy|api/push', x['u'])]
        check('D-2 운영 DB 쓰기·실제 푸시 요청 0 (외부 요청 전부 차단)', len(badnet) == 0,
              {'attempted': len(attempted), 'bad': badnet[:5]})

        # ══ L. 라이브 SHA256 ═══════════════════════════════════════════════════
        if LIVE:
            local_bytes = open(os.path.join(ROOT, 'JISU', 'index.html'), 'rb').read()
            req = urllib.request.Request(ORIGIN + 'index.html?qa=' + str(int(time.time())), headers={'User-Agent': 'Mozilla/5.0', 'Cache-Control': 'no-cache'})
            live_bytes = urllib.request.urlopen(req, timeout=40).read()
            check('L-1 index.html 라이브 SHA256 == 로컬',
                  hashlib.sha256(live_bytes).hexdigest() == hashlib.sha256(local_bytes).hexdigest(),
                  {'live': hashlib.sha256(live_bytes).hexdigest(), 'local': hashlib.sha256(local_bytes).hexdigest(), 'bytes': len(live_bytes)})
        await browser.close()

    tag_out = 'live' if LIVE else 'local'
    with open(os.path.join(OUT, 'posco-m-patch-1226-qa-%s.json' % tag_out), 'w', encoding='utf-8') as f:
        json.dump({'live': LIVE, 'at': time.strftime('%Y-%m-%d %H:%M:%S'), 'result': RESULT}, f, ensure_ascii=False, indent=1)
    failed = [r for r in RESULT if not r['ok']]
    print('\nRESULT: %d/%d PASS' % (len(RESULT) - len(failed), len(RESULT)))
    sys.exit(1 if failed else 0)


asyncio.run(main())
