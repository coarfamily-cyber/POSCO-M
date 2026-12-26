# -*- coding: utf-8 -*-
"""POSCO-M 12-27 지수 초지능 si-v13 패치 6블록 — 격리 Chromium QA

확인 항목 (PC 1440×900 · 모바일 412×915)
  ① 엔진 상태: engineVersion '2026.12.27-si-v13' · v13Features 6종 · 기존 v3~v12 유지 · llm·selfImprove 상태
  ② selfAudit 29종 29/29 PASS (㉘ chief-zone-carry-and-optimism-guard · ㉙ si-v13-concentration-margin-and-batch-clean)
  ③ Patch 1 동작: 구역별 이월 교차검증(-7) · 미완료 잔존 시 전체 완료/이월 없음 낙관 환각 차단(-10)
  ④ Patch 2 동작: 포/통/캔→BAG/DRUM/CAN · 미닫힘 괄호 보정 · '---' 등 유령 항목 제거
  ⑤ Patch 3 동작: bottleneckSharePct · deadlineMarginMin · dispatchStrategy(focus-single/parallel-split/steady-monitor)
  ⑥ 보존: JISU_AUTH_GATE · #cbCallRow 2버튼(🔊·통화) · 가로 넘침 0
  ⑦ pageerror 0 · 콘솔 error 0(차단 외부 제외) · firebaseio/ntfy/api/push 요청 0 (운영 DB 무쓰기)
  ⑧ 스크린샷 PC·모바일 (downloads/)
  ⑨ --live : 라이브 SHA256 == 로컬 + 라이브 DOM 검사

  로컬: LD_LIBRARY_PATH=/workspace/tmp/libs python3 work/si_v13_qa_20261227.py
  라이브: LD_LIBRARY_PATH=/workspace/tmp/libs python3 work/si_v13_qa_20261227.py --live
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
  localStorage.setItem('jisu-admin-session-v1', JSON.stringify({role:'dev', id:'7777', sid:'qa-si-v13-20261227', device:'desktop', at:1}));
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
    v13: st.v13Features || [],
    v12len: (st.v12Features || []).length, v11len: (st.v11Features || []).length, v10len: (st.v10Features || []).length,
    v9len: (st.v9Features || []).length, v8len: (st.v8Features || []).length, v7len: (st.v7Features || []).length,
    v6len: (st.v6Features || []).length, v5len: (st.v5Features || []).length, v4len: (st.v4Features || []).length,
    v3len: (st.v3Features || []).length, v7Upgrade: st.v7Upgrade,
    llm: !!(st.llm && typeof st.llm === 'object'),
    selfImprove: !!(st.selfImprove && typeof st.selfImprove.learnedRules === 'number' && typeof st.selfImprove.failures === 'number'),
    audit: { total: audit.total, passed: audit.passed, failed: audit.failed,
             bad: (audit.checks || []).filter(c => !c.ok).map(c => c.id + ':' + c.detail),
             c28: (audit.checks || []).find(c => c.id === 'chief-zone-carry-and-optimism-guard') || null,
             c29: (audit.checks || []).find(c => c.id === 'si-v13-concentration-margin-and-batch-clean') || null },
    lesson1: (audit.lessons || []).some(l => /구역별 완료·잔여·이월 건수/.test(l)),
    lesson2: (audit.lessons || []).some(l => /bottleneckSharePct.*deadlineMarginMin/.test(l)),
    gate: /JISU_AUTH_GATE/.test(document.documentElement.innerHTML),
    callBtns: Array.from(document.querySelectorAll('#cbCallRow .cb-live-btn')).map(b => b.id),
    overflow: Math.max(0, Math.round(document.documentElement.scrollWidth - window.innerWidth))
  };
}"""

PROBE_BEHAVIOR = """() => {
  const sh = window.jisuQuotaShield;
  const KST = new Intl.DateTimeFormat('en-CA', { timeZone:'Asia/Seoul', year:'numeric', month:'2-digit', day:'2-digit' }).format(new Date());
  /* Patch 1 — 구역별 이월 교차검증 · 낙관 환각 차단 */
  const snap = { totals: { total: 8, done: 2, working: 1, carried: 2, pending: 4, remaining: 6 },
    zones: [
      { key:'outbound', label:'출고', total:5, done:1, working:0, pending:2, carried:2, items:[{ text:'L1 18 TON', status:'이월', urgent:true, carryCount:2 }] },
      { key:'inbound', label:'입고', total:3, done:1, working:1, pending:2, carried:0, items:[] }
    ] };
  const fix = r => sh.verifyAndRepairChief({ reply: r, actions: [] }, '이월 확인', snap, 'qa');
  const fZero = fix('출고 이월 0건입니다.');
  const fOk = fix('출고 이월 2건입니다.');
  const fOpt = fix('전 구역 모두 완료되었습니다.');
  const fBoth = fix('출고 이월 0건이며 전 구역 모두 완료되어 이월이 없습니다.');
  /* Patch 2 — 현장 단위 · 미닫힘 괄호 · 유령 항목 */
  const b = sh.verifyAndRepairBatch([
    { date: KST, kind: 'work', target: 'inbound', text: '바인더 5포 (1/2' },
    { date: KST, kind: 'work', target: 'pitch', text: '오일 2통' },
    { date: KST, kind: 'work', target: 'inbound', text: '페인트 3캔' },
    { date: KST, kind: 'work', target: 'inbound', text: '---' }
  ], '', 'qa');
  /* Patch 3 — 병목 집중도 · 마감 마진 · 투입 전략 */
  const dSingle = sh.diagnose({
    totals: { total: 10, done: 3, working: 1, carried: 2, pending: 4, remaining: 7 },
    zones: [
      { key:'outbound', label:'출고', total:6, done:1, working:0, pending:3, carried:2, items:[{ text:'L1 18 TON', status:'이월', urgent:true, carryCount:2 }] },
      { key:'environment', label:'환경', total:4, done:2, working:0, pending:0, carried:0, items:[] }
    ] });
  const dSplit = sh.diagnose({
    totals: { total: 10, done: 2, working: 0, carried: 4, pending: 4, remaining: 8 },
    zones: [
      { key:'outbound', label:'출고', total:5, done:1, working:0, pending:2, carried:2, items:[{ text:'L1 18 TON', status:'이월', urgent:true, carryCount:2 }] },
      { key:'pitch', label:'피치', total:5, done:1, working:0, pending:2, carried:2, items:[{ text:'피치 2통', status:'이월', urgent:true, carryCount:2 }] }
    ] });
  const dSteady = sh.diagnose({
    totals: { total: 4, done: 4, working: 0, carried: 0, pending: 0, remaining: 0 },
    zones: [ { key:'outbound', label:'출고', total:4, done:4, working:0, pending:0, carried:0, items:[] } ] });
  return {
    fZeroW: (fZero && fZero._verification && fZero._verification.warnings) || [], fZeroScore: fZero && fZero._verification ? fZero._verification.score : -1,
    fOkW: (fOk && fOk._verification && fOk._verification.warnings) || [], fOkScore: fOk && fOk._verification ? fOk._verification.score : -1,
    fOptW: (fOpt && fOpt._verification && fOpt._verification.warnings) || [], fOptScore: fOpt && fOpt._verification ? fOpt._verification.score : -1,
    fBothW: (fBoth && fBoth._verification && fBoth._verification.warnings) || [], fBothScore: fBoth && fBoth._verification ? fBoth._verification.score : -1,
    bTexts: (b && b.items || []).map(x => x.text), bRepairs: (b && b.verification && b.verification.repairs) || [],
    dSingle: dSingle ? { share: dSingle.bottleneckSharePct, margin: dSingle.deadlineMarginMin, strat: dSingle.dispatchStrategy, topCheck: dSingle.topCheck || '' } : null,
    dSplit: dSplit ? { share: dSplit.bottleneckSharePct, strat: dSplit.dispatchStrategy } : null,
    dSteady: dSteady ? { share: dSteady.bottleneckSharePct, margin: dSteady.deadlineMarginMin, strat: dSteady.dispatchStrategy, remainHrs: dSteady.remainHrs } : null,
    debateTags: (function(){ try{ const zd = window.__jisuZoneDebate; const zs = zd.collectZoneState(); zd.buildLocalFallback(zs, 'patrol'); const lg = sh.auditLog().filter(l => l.channel === 'debate'); return lg.length ? lg[lg.length-1].engine : ''; }catch(e){ return 'ERR:' + e.message; } })()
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
        v13 = s.get('v13') or []
        ok_status = (s.get('engineVersion') == '2026.12.27-si-v13'
                     and v13 == ['chief-zone-carry-and-optimism-guard', 'batch-korean-unit-and-ghost-filter', 'si-bottleneck-share-margin-strategy', 'chief-v13-strategy-direct-route', 'unified-v13-audit-tags', 'self-audit-29-checks']
                     and s.get('v12len') == 8 and s.get('v11len') == 6 and s.get('v10len') == 6 and s.get('v9len') == 6 and s.get('v8len') == 5 and s.get('v7len') == 5
                     and s.get('v6len') == 6 and s.get('v5len') == 10 and s.get('v4len') == 5 and s.get('v3len') == 5
                     and s.get('v7Upgrade') == '2026.12.19-si-v7' and s.get('llm') is True and s.get('selfImprove') is True)
        check('A-1 PC 엔진 상태 — engineVersion 2026.12.27-si-v13 · v13Features 6종 · v3~v12 유지 · llm·selfImprove 상태', ok_status, s)
        au = s.get('audit') or {}
        c28 = au.get('c28') or {}
        c29 = au.get('c29') or {}
        check('A-2 PC selfAudit 29종 29/29 PASS · ㉘·㉙ 통과 · v13 교훈 2개 반영',
              au.get('total') == 29 and au.get('passed') == 29 and au.get('failed') == 0
              and c28.get('ok') is True and 'zoneCar=true / opt=true' in str(c28.get('detail'))
              and c29.get('ok') is True and 'strat=focus-single' in str(c29.get('detail'))
              and s.get('lesson1') is True and s.get('lesson2') is True,
              {'total': au.get('total'), 'passed': au.get('passed'), 'failed': au.get('failed'), 'bad': au.get('bad'), 'c28': c28, 'c29': c29})
        check('A-3 PC 보존 — JISU_AUTH_GATE · #cbCallRow 2버튼(🔊·통화) · 가로 넘침 0',
              s.get('gate') is True and s.get('callBtns') == ['cbCallSpk', 'cbCallStart'] and s.get('overflow') == 0,
              {'gate': s.get('gate'), 'btns': s.get('callBtns'), 'overflow': s.get('overflow')})

        b = await pg.evaluate(PROBE_BEHAVIOR)
        check('A-4 Patch 1 동작 — 구역 이월 0건 불일치(-7·93점) · 정확 보고 무경고(100점) · 전체 완료 낙관 환각(-10·90점) · 복합 환각(73점)',
              any('구역 출고 이월 건수(2건)와 응답 이월(0건) 불일치' in w for w in (b.get('fZeroW') or [])) and b.get('fZeroScore') == 93
              and not (b.get('fOkW') or []) and b.get('fOkScore') == 100
              and any('낙관 환각 감지' in w for w in (b.get('fOptW') or [])) and b.get('fOptScore') == 90
              and b.get('fBothScore') == 73,
              {'fZero': (b.get('fZeroScore'), b.get('fZeroW')), 'fOk': (b.get('fOkScore'), b.get('fOkW')), 'fOpt': (b.get('fOptScore'), b.get('fOptW')), 'fBoth': (b.get('fBothScore'), len(b.get('fBothW') or []))})
        bt = b.get('bTexts') or []
        check('A-5 Patch 2 동작 — 포/통/캔→BAG/DRUM/CAN · 미닫힘 괄호 보정 · "---" 유령 항목 제거',
              bt == ['바인더 5 BAG (1/2)', '오일 2 DRUM', '페인트 3 CAN']
              and any('현장 단위 정규화' in x for x in (b.get('bRepairs') or []))
              and any('미닫힘 괄호 자동 보정' in x for x in (b.get('bRepairs') or []))
              and any('내용 없는 유령 항목 제거' in x for x in (b.get('bRepairs') or [])),
              {'texts': bt, 'repairs': b.get('bRepairs')})
        ds, dp, dt = b.get('dSingle') or {}, b.get('dSplit') or {}, b.get('dSteady') or {}
        check('A-6 Patch 3 동작 — 집중도 100%/53%/0% · 마감 마진 숫자 · 전략 focus-single/parallel-split/steady-monitor',
              ds.get('share') == 100 and ds.get('strat') == 'focus-single' and isinstance(ds.get('margin'), (int, float))
              and '리스크 집중도 100%' in str(ds.get('topCheck'))
              and dp.get('share') == 53 and dp.get('strat') == 'parallel-split'
              and dt.get('share') == 0 and dt.get('strat') == 'steady-monitor' and abs((dt.get('margin') or 0) - (dt.get('remainHrs') or 0) * 60) <= 3,  # remainHrs 는 소수 1자리 반올림 → ±3분 허용
              {'single': ds, 'split': dp, 'steady': dt})
        check('A-7 감사 태그 통일 — 자유대화 폴백(verifyAndRepairDebate)도 super-intel-v13', b.get('debateTags') == 'super-intel-v13', b.get('debateTags'))

        shot_pc = os.path.join(OUT, 'posco-m-si-v13-tags-pc-1440-20261227.png')
        await pg.screenshot(path=shot_pc)
        check('S-1 PC 1440 대시보드 스크린샷 저장', os.path.getsize(shot_pc) > 10000, shot_pc)
        await ctx.close()

        # ══ B. 모바일 412×915 ══════════════════════════════════════════════════
        ctx2 = await new_ctx(browser, {'width': 412, 'height': 915}, True)
        pg2 = await open_dash(ctx2, 'm412-dash')
        s2 = await pg2.evaluate(PROBE_STATUS)
        au2 = s2.get('audit') or {}
        check('B-1 모바일 412 — 엔진 si-v13 · selfAudit 29/29 · 가로 넘침 0 · 2버튼 유지',
              s2.get('engineVersion') == '2026.12.27-si-v13' and au2.get('total') == 29 and au2.get('passed') == 29 and au2.get('failed') == 0
              and s2.get('overflow') == 0 and s2.get('callBtns') == ['cbCallSpk', 'cbCallStart'], s2)
        shot_m = os.path.join(OUT, 'posco-m-si-v13-tags-mobile-412-20261227.png')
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
    with open(os.path.join(OUT, 'posco-m-si-v13-qa-%s-20261227.json' % tag_out), 'w', encoding='utf-8') as f:
        json.dump({'live': LIVE, 'at': time.strftime('%Y-%m-%d %H:%M:%S'), 'result': RESULT}, f, ensure_ascii=False, indent=1)
    failed = [r for r in RESULT if not r['ok']]
    print('\nRESULT: %d/%d PASS' % (len(RESULT) - len(failed), len(RESULT)))
    sys.exit(1 if failed else 0)


asyncio.run(main())
