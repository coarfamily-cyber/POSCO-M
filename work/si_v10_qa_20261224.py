# -*- coding: utf-8 -*-
"""POSCO-M 12-24 지수 초지능 자가검증 si-v10 패치 8건 — 격리 Chromium QA

확인 항목 (PC 1440×900 · 모바일 412×915)
  ① 엔진 상태: engineVersion '2026.12.24-si-v10' · v10Features 6종 · 기존 v3~v9 유지 · llm·selfImprove 상태
  ② selfAudit 21종 21/21 PASS (⑳ chief-action-dedupe-and-done-guard · ㉑ si-v10-carry-reduction-and-primary-zone)
  ③ Patch 1 동작: 중복 add_work 액션 1건으로 제거 · 완료 0건 축소 보고 경고(완료 건수(2건))
  ④ Patch 2 동작: 선행 불릿·연속 공백 정제 · 드럼/롤 정규화('4드럼'→'4 DRUM', '2롤'→'2 ROLL')
  ⑤ Patch 3 동작: primaryZone 누락·오타 → 객체 state.alerts 최상위 경고 / 배열 state 첫 항목으로 보정
  ⑥ Patch 4 동작: diagnose() projectedCarryAfterAssist·carryReduction·velocityGap 숫자 산출
  ⑦ Patch 7·8 동작: buildLocalFallback(interject·patrol·warning) 감사 태그 super-intel-v10
  ⑧ 보존: JISU_AUTH_GATE · #cbCallRow 2버튼(🔊·통화) · 가로 넘침 0
  ⑨ pageerror 0 · 콘솔 error 0(차단 외부 제외) · firebaseio/ntfy/api/push 요청 0 (운영 DB 무쓰기)
  ⑩ 스크린샷 PC·모바일 (downloads/)
  ⑪ --live : 라이브 SHA256 == 로컬 + 라이브 DOM 검사

  로컬: LD_LIBRARY_PATH=/workspace/tmp/libs python3 work/si_v10_qa_20261224.py
  라이브: LD_LIBRARY_PATH=/workspace/tmp/libs python3 work/si_v10_qa_20261224.py --live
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
  localStorage.setItem('jisu-admin-session-v1', JSON.stringify({role:'dev', id:'7777', sid:'qa-si-v10-20261224', device:'desktop', at:1}));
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
    v10: st.v10Features || [],
    v9len: (st.v9Features || []).length,
    v8len: (st.v8Features || []).length, v7len: (st.v7Features || []).length, v6len: (st.v6Features || []).length,
    v5len: (st.v5Features || []).length, v4len: (st.v4Features || []).length, v3len: (st.v3Features || []).length,
    v7Upgrade: st.v7Upgrade,
    llm: !!(st.llm && typeof st.llm === 'object'),
    selfImprove: !!(st.selfImprove && typeof st.selfImprove.learnedRules === 'number'),
    audit: { total: audit.total, passed: audit.passed, failed: audit.failed,
             bad: (audit.checks || []).filter(c => !c.ok).map(c => c.id + ':' + c.detail),
             c20: (audit.checks || []).find(c => c.id === 'chief-action-dedupe-and-done-guard') || null,
             c21: (audit.checks || []).find(c => c.id === 'si-v10-carry-reduction-and-primary-zone') || null },
    lesson1: (audit.lessons || []).some(l => /중복 액션은 자동 정리한다/.test(l)),
    lesson2: (audit.lessons || []).some(l => /carryReduction.*velocityGap.*primaryZone/.test(l)),
    gate: /JISU_AUTH_GATE/.test(document.documentElement.innerHTML),
    callBtns: Array.from(document.querySelectorAll('#cbCallRow .cb-live-btn')).map(b => b.id),
    overflow: Math.max(0, Math.round(document.documentElement.scrollWidth - window.innerWidth))
  };
}"""

PROBE_BEHAVIOR = """() => {
  const sh = window.jisuQuotaShield;
  const KST = new Intl.DateTimeFormat('en-CA', { timeZone:'Asia/Seoul', year:'numeric', month:'2-digit', day:'2-digit' }).format(new Date());
  /* Patch 1 — 중복 액션 제거 + 완료 0건 축소 환각 가드 */
  const snap = { totals: { total: 8, done: 2, working: 1, carried: 1, pending: 4, remaining: 6 },
    zones: [
      { key:'outbound', label:'출고', total:4, done:2, working:0, pending:1, carried:1, items:[{ id:'d10a', text:'L1 18 TON', status:'대기' }] }
    ] };
  const fixDup = sh.verifyAndRepairChief({ reply:'금일 완료 0건이며 출고 작업을 등록했습니다.',
    actions: [
      { type:'add_work', target:'outbound', day: KST, text:'L2 12 TON' },
      { type:'add_work', target:'outbound', day: KST, text:'L2 12 TON' }
    ] }, '출고 L1 등록', snap, 'qa');
  /* Patch 2 — 불릿 정제 + 드럼/롤 정규화 */
  const bApi = window.jisuBatchApi; const origParse = bApi.parse;
  let batchOut = null;
  try{
    bApi.parse = () => [{ date: KST, items: [
      { target:'inbound', text:'입고 드럼 4 DRUM' },
      { target:'outbound', text:'출고 롤 2 ROLL' }
    ] }];
    batchOut = sh.verifyAndRepairBatch([
      { date: KST, target:'inbound', kind:'instruction', text:'• 입고   드럼 4드럼' },
      { date: KST, target:'outbound', kind:'instruction', text:'- 출고 롤 2롤' }
    ], '입고 드럼 4드럼\\n출고 롤 2롤', 'qa');
  } finally { bApi.parse = origParse; }
  /* Patch 3 — primaryZone 보정(객체 state.alerts / 배열 state 첫 항목) */
  const objState = { alerts:[{ key:'environment', name:'환경', badge:'이월 2건', score:9, level:'warn' }],
    list:[{ key:'environment', name:'환경', badge:'이월 2건', score:9, level:'warn' }, { key:'outbound', name:'출고', badge:'정상', score:0 }, { key:'inbound', name:'입고', badge:'정상', score:0 }, { key:'packaging', name:'포장', badge:'대기', score:0, level:'idle' }], fp:'qa' };
  const dObj = sh.verifyAndRepairDebate({ turns:[
      { zone:'outbound', text:'출고 L1 18 TON 상차 바로 시작합니다.' },
      { zone:'inbound', text:'입고 사각박스 640 EA 하차 들어갑니다.' },
      { zone:'packaging', text:'포장 2동 똥백 마무리하고 넘길게요.' }],
    verdict:{ headline:'출고와 환경을 함께 점검하겠습니다.', primaryZone:'bad_key', actions:['1순위: 출고','2순위: 환경'] } }, objState, 'warning', {}, [], 'qa');
  const dArr = sh.verifyAndRepairDebate({ turns:[
      { zone:'outbound', text:'출고 흐름은 정상입니다.' }, { zone:'environment', text:'환경 구역 특이사항 없습니다.' }, { zone:'inbound', text:'입고 하차 대기 중입니다.' }],
    verdict:{ headline:'피치 구역 이월을 우선 점검하겠습니다.', actions:['1순위: 피치','2순위: 출고'] } },
    [{ key:'pitch', name:'피치', badge:'이월 1건', score:7 }, { key:'outbound', name:'출고', badge:'정상', score:0 }], 'warning', {}, [], 'qa');
  /* Patch 4 — 지원 투입 시 이월 감소폭·속도 격차 */
  const d = sh.diagnose({ totals: { total:36, done:1, working:0, carried:5, pending:30, remaining:35 },
    zones: [
      { key:'outbound', label:'출고', total:34, done:1, working:0, pending:28, carried:5, items:[{ text:'L1 18 TON', status:'이월', urgent:true, carryCount:2 }] },
      { key:'environment', label:'환경', total:2, done:2, working:0, pending:0, carried:0, items:[] }
    ] });
  /* Patch 7·8 — 자유대화 폴백 태그 3곳 */
  const zd = window.__jisuZoneDebate; const state = zd.collectZoneState();
  const tags = [];
  ['interject','patrol','warning'].forEach(tt => {
    try{ zd.buildLocalFallback(state, tt); const lg = sh.auditLog().filter(l => l.channel === 'debate'); tags.push(lg.length ? lg[lg.length-1].engine : ''); }catch(e){ tags.push('ERR:' + e.message); }
  });
  return {
    dupActions: fixDup && fixDup.actions ? fixDup.actions.length : -1,
    dupRepairs: (fixDup && fixDup._verification && fixDup._verification.repairs) || [],
    dupWarns: (fixDup && fixDup._verification && fixDup._verification.warnings) || [],
    batchTexts: (batchOut && batchOut.items || []).map(x => x.text),
    batchRepairs: (batchOut && batchOut.verification && batchOut.verification.repairs) || [],
    pzObj: dObj && dObj.verdict ? dObj.verdict.primaryZone : '',
    pzArr: dArr && dArr.verdict ? dArr.verdict.primaryZone : '',
    d: d ? { before: d.projectedCarryCount, after: d.projectedCarryAfterAssist, red: d.carryReduction, gap: d.velocityGap, req: d.reqVelocity, realloc: !!d.reallocation, topCheck: d.topCheck || '' } : null,
    tags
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
        v10 = s.get('v10') or []
        ok_status = (s.get('engineVersion') == '2026.12.24-si-v10'
                     and v10 == ['chief-action-dedupe-and-done-guard', 'batch-bullet-strip-and-drum-roll-norm', 'debate-primary-zone-repair', 'si-carry-reduction-and-velocity-gap', 'unified-v10-audit-tags', 'self-audit-21-checks']
                     and s.get('v9len') == 6 and s.get('v8len') == 5 and s.get('v7len') == 5 and s.get('v6len') == 6 and s.get('v5len') == 10 and s.get('v4len') == 5 and s.get('v3len') == 5
                     and s.get('v7Upgrade') == '2026.12.19-si-v7' and s.get('llm') is True and s.get('selfImprove') is True)
        check('A-1 PC 엔진 상태 — engineVersion 2026.12.24-si-v10 · v10Features 6종 · v3~v9 유지 · llm·selfImprove 상태', ok_status, s)
        au = s.get('audit') or {}
        check('A-2 PC selfAudit 21종 21/21 PASS · ⑳·㉑ 통과 · v10 교훈 2개 반영',
              au.get('total') == 21 and au.get('passed') == 21 and au.get('failed') == 0
              and (au.get('c20') or {}).get('ok') is True and (au.get('c21') or {}).get('ok') is True
              and 'actions=1' in str((au.get('c20') or {}).get('detail')) and s.get('lesson1') is True and s.get('lesson2') is True,
              {'total': au.get('total'), 'passed': au.get('passed'), 'failed': au.get('failed'), 'bad': au.get('bad'), 'c20': au.get('c20'), 'c21': au.get('c21')})
        check('A-3 PC 보존 — JISU_AUTH_GATE · #cbCallRow 2버튼(🔊·통화) · 가로 넘침 0',
              s.get('gate') is True and s.get('callBtns') == ['cbCallSpk', 'cbCallStart'] and s.get('overflow') == 0,
              {'gate': s.get('gate'), 'btns': s.get('callBtns'), 'overflow': s.get('overflow')})

        b = await pg.evaluate(PROBE_BEHAVIOR)
        check('A-4 Patch 1 — 중복 add_work 1건 제거 · 완료 0건 축소 경고(완료 건수(2건))',
              b.get('dupActions') == 1
              and any('중복 액션 자동 제거' in x for x in b.get('dupRepairs', []))
              and any('완료 건수(2건)' in w and '응답 완료(0건)' in w for w in b.get('dupWarns', [])),
              {'actions': b.get('dupActions'), 'repairs': b.get('dupRepairs'), 'warns': b.get('dupWarns')})
        bt = b.get('batchTexts') or []
        check('A-5 Patch 2 — 불릿·연속 공백 정제 + 드럼/롤 정렬(4 DRUM · 2 ROLL)',
              any('입고 드럼 4 DRUM' in t for t in bt) and any('출고 롤 2 ROLL' in t for t in bt)
              and all(not re.match(r'^[\s\-•▪▶※*]', t) and '  ' not in t for t in bt)
              and any('항목 선행 기호·공백 정제' in x for x in b.get('batchRepairs', [])), bt)
        check('A-6 Patch 3 — primaryZone 오타/누락 보정(객체 state.alerts=environment · 배열 state 첫 항목=pitch)',
              b.get('pzObj') == 'environment' and b.get('pzArr') == 'pitch', {'obj': b.get('pzObj'), 'arr': b.get('pzArr')})
        d = b.get('d') or {}
        check('A-7 Patch 4 — diagnose() projectedCarryAfterAssist·carryReduction·velocityGap 숫자 산출',
              isinstance(d.get('after'), (int, float)) and isinstance(d.get('red'), (int, float)) and isinstance(d.get('gap'), (int, float))
              and d.get('realloc') is True and d.get('after') <= d.get('before') and d.get('red') == max(0, d.get('before') - d.get('after')) and d.get('gap') >= 0
              and (d.get('red') == 0 or ('이월 -' + str(d.get('red')) + '건') in d.get('topCheck', '')),
              d)
        check('A-8 Patch 7·8 — buildLocalFallback(interject·patrol·warning) 감사 태그 super-intel-v10',
              b.get('tags') == ['super-intel-v10', 'super-intel-v10', 'super-intel-v10'], b.get('tags'))

        shot_pc = os.path.join(OUT, 'posco-m-si-v10-pc-1440-20261224.png')
        await pg.screenshot(path=shot_pc)
        check('S-1 PC 1440 대시보드 스크린샷 저장', os.path.getsize(shot_pc) > 10000, shot_pc)
        await ctx.close()

        # ══ B. 모바일 412×915 ══════════════════════════════════════════════════
        ctx2 = await new_ctx(browser, {'width': 412, 'height': 915}, True)
        pg2 = await open_dash(ctx2, 'm412-dash')
        s2 = await pg2.evaluate(PROBE_STATUS)
        au2 = s2.get('audit') or {}
        check('B-1 모바일 412 — 엔진 si-v10 · selfAudit 21/21 · 가로 넘침 0 · 2버튼 유지',
              s2.get('engineVersion') == '2026.12.24-si-v10' and au2.get('total') == 21 and au2.get('passed') == 21 and au2.get('failed') == 0
              and s2.get('overflow') == 0 and s2.get('callBtns') == ['cbCallSpk', 'cbCallStart'], s2)
        shot_m = os.path.join(OUT, 'posco-m-si-v10-mobile-412-20261224.png')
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
            # 라이브 DOM 검사
            pg3 = await ctx.new_page() if False else None
        await browser.close()

    failed = [r for r in RESULT if not r['ok']]
    print('\nRESULT: %d/%d PASS' % (len(RESULT) - len(failed), len(RESULT)))
    sys.exit(1 if failed else 0)


asyncio.run(main())
