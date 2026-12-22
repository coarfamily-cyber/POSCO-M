# -*- coding: utf-8 -*-
"""POSCO-M 12-22 지수 초지능 자가검증 si-v9 패치 8건 — 격리 Chromium QA

확인 항목 (PC 1440×900 · 모바일 412×915)
  ① 엔진 상태: engineVersion '2026.12.22-si-v9' · v9Features 6종 · 기존 v3~v8 유지 · llm 상태
  ② selfAudit 19종 19/19 PASS (⑱ chief-zero-underreport-guard · ⑲ si-v9-projected-carry-and-topcheck)
  ③ Patch 1 동작: 이월 0건·잔여 0건 축소 보고 → 경고 2건 · score 80
  ④ Patch 2 동작: 앱 파서 정렬 '입고 원료 20백'→'원료 20 BAG', '입고 분말 1200킬로'→'분말 1200 KG'
  ⑤ Patch 3 동작: diagnose() projectedCarryCount 숫자 · topCheck 문자열
  ⑥ Patch 7 동작: buildLocalFallback 감사 태그 super-intel-v9
  ⑦ 보존: JISU_AUTH_GATE · #cbCallRow 2버튼(🔊·📞) · 가로 넘침 0
  ⑧ pageerror 0 · 콘솔 error 0(차단 외부 제외) · firebaseio/ntfy/api/push 요청 0 (운영 DB 무쓰기)
  ⑨ 스크린샷 PC·모바일 (downloads/)
  ⑩ --live : 라이브 SHA256 == 로컬 + 라이브 DOM 검사

  로컬: LD_LIBRARY_PATH=/workspace/tmp/libs python3 work/si_v9_qa_20261222.py
  라이브: LD_LIBRARY_PATH=/workspace/tmp/libs python3 work/si_v9_qa_20261222.py --live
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
  localStorage.setItem('jisu-admin-session-v1', JSON.stringify({role:'dev', id:'7777', sid:'qa-si-v9-20261222', device:'desktop', at:1}));
  localStorage.setItem('jisu-user','김지수');
  localStorage.removeItem('jisu-chief-key');
  localStorage.setItem('jisu-commands-v1', JSON.stringify([
    {id:'qa_done1', target:'inbound', kind:'instruction', text:'입고 자재 확인', at:'08:00', day: day, completed:true, completedAt:'08:30', crew:'2조', closed:true},
    {id:'qa_done2', target:'outbound', kind:'instruction', text:'출고 L1 18 TON', at:'09:00', day: day, completed:true, completedAt:'10:00', crew:'1조', closed:true}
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
    admin: !!(window.JISU_LOGIN && window.JISU_LOGIN.adminSession && window.JISU_LOGIN.adminSession()),
    engineVersion: st.engineVersion,
    v9: st.v9Features || [],
    v8len: (st.v8Features || []).length, v7len: (st.v7Features || []).length, v6len: (st.v6Features || []).length,
    v5len: (st.v5Features || []).length, v4len: (st.v4Features || []).length, v3len: (st.v3Features || []).length,
    v7Upgrade: st.v7Upgrade,
    llm: !!(st.llm && typeof st.llm === 'object'),
    audit: { total: audit.total, passed: audit.passed, failed: audit.failed,
             bad: (audit.checks || []).filter(c => !c.ok).map(c => c.id + ':' + c.detail),
             c18: (audit.checks || []).find(c => c.id === 'chief-zero-underreport-guard') || null,
             c19: (audit.checks || []).find(c => c.id === 'si-v9-projected-carry-and-topcheck') || null },
    lesson: (audit.lessons || []).some(l => /축소 환각도 양방향 차단/.test(l)),
    gate: /JISU_AUTH_GATE/.test(document.documentElement.innerHTML),
    callBtns: Array.from(document.querySelectorAll('#cbCallRow .cb-live-btn')).map(b => b.id),
    overflow: Math.max(0, Math.round(document.documentElement.scrollWidth - window.innerWidth))
  };
}"""

PROBE_BEHAVIOR = """() => {
  const sh = window.jisuQuotaShield;
  const KST = new Intl.DateTimeFormat('en-CA', { timeZone:'Asia/Seoul', year:'numeric', month:'2-digit', day:'2-digit' }).format(new Date());
  const snap = { totals: { total: 6, done: 1, working: 0, carried: 2, pending: 3, remaining: 5 },
    zones: [
      { key:'outbound', label:'출고', total:4, done:1, working:0, pending:1, carried:2, items:[{ id:'u1', text:'L1 18 TON', status:'이월', carryCount:2 }] },
      { key:'inbound', label:'입고', total:2, done:0, working:0, pending:2, carried:0, items:[{ id:'u2', text:'사각박스 640 EA', status:'대기' }] }
    ] };
  const fix = sh.verifyAndRepairChief({ reply:'현재 이월 0건이며 전체 잔여 0건으로 모두 끝났습니다.', actions: [] }, '이월 현황', snap, 'qa');
  const d = sh.diagnose({ totals: { total:10, done:2, working:1, carried:2, pending:5, remaining:8 },
    zones: [
      { key:'outbound', label:'출고', total:5, done:1, working:0, pending:2, carried:2, items:[{ text:'L1 18 TON', status:'이월', urgent:true, carryCount:2 }] },
      { key:'environment', label:'환경', total:2, done:1, working:0, pending:0, carried:0, items:[] }
    ] });
  const b = sh.verifyAndRepairBatch([
    { date: KST, target:'inbound', kind:'instruction', text:'입고 원료 20백' },
    { date: KST, target:'inbound', kind:'instruction', text:'입고 분말 1200킬로' }
  ], '입고 원료 20백\\n입고 분말 1200킬로', 'qa');
  const outD = window.__jisuZoneDebate ? window.__jisuZoneDebate.buildLocalFallback(window.__jisuZoneDebate.collectZoneState(), 'warning') : null;
  const logs = sh.auditLog().filter(l => l.channel === 'debate');
  return {
    warns: (fix && fix._verification && fix._verification.warnings) || [],
    score: fix && fix._verification ? fix._verification.score : -1,
    proj: d ? d.projectedCarryCount : null,
    topCheck: d ? d.topCheck : '',
    batchTexts: (b && b.items || []).map(x => x.text),
    fallbackTurns: outD && outD.turns ? outD.turns.length : -1,
    lastDebateEngine: logs.length ? logs[logs.length - 1].engine : ''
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

    async def open_dash(ctx, tag, wait=4300):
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
        v9 = s.get('v9') or []
        ok_status = (s.get('engineVersion') == '2026.12.22-si-v9'
                     and v9 == ['chief-zero-underreport-guard', 'batch-align-full-unit-norm', 'si-projected-carry-and-topcheck', 'chief-auth-401-403-nonstop-fallback', 'debate-self-ai-reject-telemetry', 'self-audit-19-checks']
                     and s.get('v8len') == 5 and s.get('v7len') == 5 and s.get('v6len') == 6 and s.get('v5len') == 10 and s.get('v4len') == 5 and s.get('v3len') == 5
                     and s.get('v7Upgrade') == '2026.12.19-si-v7' and s.get('llm') is True)
        check('A-1 PC 엔진 상태 — engineVersion 2026.12.22-si-v9 · v9Features 6종 · v3~v8 유지 · llm 상태', ok_status, s)
        au = s.get('audit') or {}
        check('A-2 PC selfAudit 19종 19/19 PASS · ⑱·⑲ 통과 · v9 교훈 반영',
              au.get('total') == 19 and au.get('passed') == 19 and au.get('failed') == 0
              and (au.get('c18') or {}).get('ok') is True and (au.get('c19') or {}).get('ok') is True
              and 'warnings=2' in str((au.get('c18') or {}).get('detail')) and s.get('lesson') is True,
              {'total': au.get('total'), 'passed': au.get('passed'), 'failed': au.get('failed'), 'bad': au.get('bad'), 'c18': au.get('c18'), 'c19': au.get('c19')})
        check('A-3 PC 보존 — JISU_AUTH_GATE · #cbCallRow 2버튼(🔊·📞) · 가로 넘침 0',
              s.get('gate') is True and s.get('callBtns') == ['cbCallSpk', 'cbCallStart'] and s.get('overflow') == 0,
              {'gate': s.get('gate'), 'btns': s.get('callBtns'), 'overflow': s.get('overflow')})

        b = await pg.evaluate(PROBE_BEHAVIOR)
        check('A-4 Patch 1 — 이월 0건·잔여 0건 축소 보고에 경고 2건 · score 80',
              any('이월 건수(2건)' in w for w in b.get('warns', [])) and any('잔여 건수(5건)' in w for w in b.get('warns', [])) and b.get('score') == 80,
              {'warns': b.get('warns'), 'score': b.get('score')})
        bt = b.get('batchTexts') or []
        check('A-5 Patch 2 — 앱 파서 정렬 20백→20 BAG · 1200킬로→1200 KG',
              any('원료 20 BAG' in t for t in bt) and any('분말 1200 KG' in t for t in bt), bt)
        check('A-6 Patch 3 — diagnose() projectedCarryCount 숫자 · topCheck 출고 포함',
              isinstance(b.get('proj'), (int, float)) and b.get('proj') >= 0 and isinstance(b.get('topCheck'), str) and '출고' in b.get('topCheck', ''),
              {'proj': b.get('proj'), 'topCheck': b.get('topCheck')})
        check('A-7 Patch 7 — buildLocalFallback 기본 자유대화 감사 태그 super-intel-v9',
              b.get('fallbackTurns', 0) >= 3 and b.get('lastDebateEngine') == 'super-intel-v9',
              {'turns': b.get('fallbackTurns'), 'engine': b.get('lastDebateEngine')})

        shot_pc = os.path.join(OUT, 'posco-m-si-v9-pc-1440-20261222.png')
        await pg.screenshot(path=shot_pc)
        check('S-1 PC 1440 대시보드 스크린샷 저장', os.path.getsize(shot_pc) > 10000, shot_pc)
        await ctx.close()

        # ══ B. 모바일 412×915 ══════════════════════════════════════════════════
        ctx2 = await new_ctx(browser, {'width': 412, 'height': 915}, True)
        pg2 = await open_dash(ctx2, 'm412-dash')
        s2 = await pg2.evaluate(PROBE_STATUS)
        au2 = s2.get('audit') or {}
        check('B-1 모바일 412 — 엔진 si-v9 · selfAudit 19/19 · 가로 넘침 0 · 2버튼 유지',
              s2.get('engineVersion') == '2026.12.22-si-v9' and au2.get('total') == 19 and au2.get('passed') == 19 and au2.get('failed') == 0
              and s2.get('overflow') == 0 and s2.get('callBtns') == ['cbCallSpk', 'cbCallStart'], s2)
        shot_m = os.path.join(OUT, 'posco-m-si-v9-mobile-412-20261222.png')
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

    passed = sum(1 for r in RESULT if r['ok'])
    total = len(RESULT)
    print('\nTOTAL %d checks, PASS %d, FAIL %d' % (total, passed, total - passed))
    outj = os.path.join(OUT, 'posco-m-si-v9-qa-%s-20261222.json' % ('live' if LIVE else 'local'))
    with open(outj, 'w', encoding='utf-8') as f:
        json.dump({'live': LIVE, 'at': time.strftime('%Y-%m-%d %H:%M:%S'), 'pass': passed, 'total': total, 'checks': RESULT}, f, ensure_ascii=False, indent=1)
    print('json:', outj)
    sys.exit(0 if passed == total else 1)


asyncio.run(main())
