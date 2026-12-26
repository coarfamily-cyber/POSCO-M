# -*- coding: utf-8 -*-
"""POSCO-M 12-26 지수 초지능 자가검증 si-v11 패치 9블록 — 격리 Chromium QA

확인 항목 (PC 1440×900 · 모바일 412×915)
  ① 엔진 상태: engineVersion '2026.12.26-si-v11' · v11Features 6종 · 기존 v3~v10 유지 · llm·selfImprove 상태
  ② selfAudit 23종 23/23 PASS (㉒ chief-followup-and-pct-guard · ㉓ si-v11-assist2-and-readiness)
  ③ Patch 1-A/B 동작: 후속질문 중복·불릿·장문 정제 3개 캡 · 전체 진행률(%) 15%p 이상 환각 경고(-6) · 단일 구역 문맥 제외
  ④ Patch 2 동작: 파렛트/팔레트→plt · 박스/상자→box · 세트/셋→set · 포대→bag 정규화 정렬 · 선행 불릿/말미 구두점 상시 정제
  ⑤ Patch 3 동작: 대화 턴 양끝 따옴표 정제 · 결론 액션 중복·기호 정제 · 3개 캡
  ⑥ Patch 4 동작: diagnose() shiftReadiness(5~100) · projectedCarryAfterAssist2 · carryReduction2 >= carryReduction
  ⑦ Patch 6-B 동작: buildLocalFallback(interject·patrol·warning) 감사 태그 super-intel-v11
  ⑧ 보존: JISU_AUTH_GATE · #cbCallRow 2버튼(🔊·통화) · 가로 넘침 0
  ⑨ pageerror 0 · 콘솔 error 0(차단 외부 제외) · firebaseio/ntfy/api/push 요청 0 (운영 DB 무쓰기)
  ⑩ 스크린샷 PC·모바일 (downloads/)
  ⑪ --live : 라이브 SHA256 == 로컬 + 라이브 DOM 검사

  로컬: LD_LIBRARY_PATH=/workspace/tmp/libs python3 work/si_v11_qa_20261226.py
  라이브: LD_LIBRARY_PATH=/workspace/tmp/libs python3 work/si_v11_qa_20261226.py --live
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
  localStorage.setItem('jisu-admin-session-v1', JSON.stringify({role:'dev', id:'7777', sid:'qa-si-v11-20261226', device:'desktop', at:1}));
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
    v11: st.v11Features || [],
    v10len: (st.v10Features || []).length, v9len: (st.v9Features || []).length,
    v8len: (st.v8Features || []).length, v7len: (st.v7Features || []).length, v6len: (st.v6Features || []).length,
    v5len: (st.v5Features || []).length, v4len: (st.v4Features || []).length, v3len: (st.v3Features || []).length,
    v7Upgrade: st.v7Upgrade,
    llm: !!(st.llm && typeof st.llm === 'object'),
    selfImprove: !!(st.selfImprove && typeof st.selfImprove.learnedRules === 'number' && typeof st.selfImprove.failures === 'number'),
    audit: { total: audit.total, passed: audit.passed, failed: audit.failed,
             bad: (audit.checks || []).filter(c => !c.ok).map(c => c.id + ':' + c.detail),
             c22: (audit.checks || []).find(c => c.id === 'chief-followup-and-pct-guard') || null,
             c23: (audit.checks || []).find(c => c.id === 'si-v11-assist2-and-readiness') || null },
    lesson1: (audit.lessons || []).some(l => /carryReduction2.*shiftReadiness/.test(l)),
    lesson2: (audit.lessons || []).some(l => /진행률\\(%\\) 환각·후속질문 중복/.test(l)),
    gate: /JISU_AUTH_GATE/.test(document.documentElement.innerHTML),
    callBtns: Array.from(document.querySelectorAll('#cbCallRow .cb-live-btn')).map(b => b.id),
    overflow: Math.max(0, Math.round(document.documentElement.scrollWidth - window.innerWidth))
  };
}"""

PROBE_BEHAVIOR = """() => {
  const sh = window.jisuQuotaShield;
  const KST = new Intl.DateTimeFormat('en-CA', { timeZone:'Asia/Seoul', year:'numeric', month:'2-digit', day:'2-digit' }).format(new Date());
  /* Patch 1-A/B — 후속질문 정제 + 진행률 환각 가드 */
  const snap = { totals: { total: 10, done: 2, working: 1, carried: 1, pending: 6, remaining: 8 },
    zones: [ { key:'outbound', label:'출고', total:10, done:2, working:1, pending:6, carried:1, items:[] } ] };
  const fixFu = sh.verifyAndRepairChief({ reply:'전체 진행률 90%로 순조롭습니다.', actions: [],
    followups: ['병목 분석해줘', '병목 분석해줘', '- 마감 확률 예측해줘', '   ', '이 질문은 마흔 글자를 넘기도록 아주 길게 만들어서 잘림을 확인하는 후속 추천 질문입니다 정말 깁니다'] },
    '전체 진행률 알려줘', snap, 'qa');
  const fixPctOk = sh.verifyAndRepairChief({ reply:'전체 진행률 34%입니다.', actions: [] }, '진행률', snap, 'qa');
  const fixPctZone = sh.verifyAndRepairChief({ reply:'출고 구역 진행률 90%입니다.', actions: [] }, '출고 진행률', snap, 'qa');
  /* Patch 2 — 단위 정규화 + 말미 구두점 상시 정제 */
  const bApi = window.jisuBatchApi; const origParse = bApi.parse;
  let unitOut = null, postOut = null;
  try{
    bApi.parse = () => [{ date: KST, items: [
      { target:'inbound', text:'입고 파렛트 4 PLT' }, { target:'inbound', text:'입고 박스 2 BOX' },
      { target:'inbound', text:'입고 세트 3 SET' }, { target:'inbound', text:'입고 포대 5 BAG' }
    ] }];
    unitOut = sh.verifyAndRepairBatch([
      { date: KST, target:'inbound', kind:'instruction', text:'입고 팔레트 4파렛트' },
      { date: KST, target:'inbound', kind:'instruction', text:'입고 상자 2박스' },
      { date: KST, target:'inbound', kind:'instruction', text:'입고 셋 3세트' },
      { date: KST, target:'inbound', kind:'instruction', text:'입고 포대 5포대' }
    ], '입고 파렛트 4 PLT\\n입고 박스 2 BOX\\n입고 세트 3 SET\\n입고 포대 5 BAG', 'qa');
    bApi.parse = () => [];
    postOut = sh.verifyAndRepairBatch([
      { date: KST, target:'inbound', kind:'instruction', text:'• 입고   파렛트 4파렛트.' },
      { date: KST, target:'outbound', kind:'instruction', text:'- 출고 L1 18 TON;' },
      { date: KST, target:'packaging', kind:'instruction', text:'※ 포장 2 LOT,' }
    ], '', 'qa');
  } finally { bApi.parse = origParse; }
  /* Patch 3 — 대화 턴 따옴표 정제 + 결론 액션 정제/3개 캡 */
  const state = [
    { key:'outbound', name:'출고', badge:'이월 4건', score:12 },
    { key:'inbound', name:'입고', badge:'정상', score:0 },
    { key:'packaging', name:'포장', badge:'정상', score:0 }
  ];
  const dQ = sh.verifyAndRepairDebate({ turns: [
      { zone:'outbound', text:'"출고 L1 18 TON 상차 바로 시작합니다."' },
      { zone:'inbound', text:'“입고 사각박스 640 EA 하차 들어갑니다.”' },
      { zone:'packaging', text:'포장 2동 똥백 마무리하고 넘길게요.' } ],
    verdict:{ headline:'출고·입고·포장 순서를 맞춰 진행하겠습니다.', primaryZone:'outbound', actions:['1순위: 출고 상차','2순위: 입고 하차'] } },
    state, 'warning', {}, [], 'qa');
  const dAct = sh.verifyAndRepairDebate({ turns: [
      { zone:'outbound', text:'출고 이월 물량이 밀려서 바로 지원이 필요합니다.' },
      { zone:'inbound', text:'입고 하차는 마무리 단계라 여유가 있습니다.' },
      { zone:'packaging', text:'포장도 대기 상태라 지원 가능합니다.' } ],
    verdict:{ headline:'출고에 우선 지원을 투입하겠습니다.', primaryZone:'outbound', actions:['- 1순위: 출고 지원','1순위: 출고 지원','2순위: 잔여 확인','3순위: 입고 확인','4순위: 포장 정리'] } },
    state, 'warning', {}, [], 'qa');
  /* Patch 4 — 2구역 집중지원 이월 감소폭·운영 준비도 */
  const d = sh.diagnose({ totals: { total:36, done:1, working:0, carried:5, pending:30, remaining:35 },
    zones: [
      { key:'outbound', label:'출고', total:34, done:1, working:0, pending:28, carried:5, items:[{ text:'L1 18 TON', status:'이월', urgent:true, carryCount:2 }] },
      { key:'environment', label:'환경', total:2, done:2, working:0, pending:0, carried:0, items:[] }
    ] });
  /* Patch 6-B — 자유대화 폴백 태그 3곳 */
  const zd = window.__jisuZoneDebate; const zstate = zd.collectZoneState();
  const tags = [];
  ['interject','patrol','warning'].forEach(tt => {
    try{ zd.buildLocalFallback(zstate, tt); const lg = sh.auditLog().filter(l => l.channel === 'debate'); tags.push(lg.length ? lg[lg.length-1].engine : ''); }catch(e){ tags.push('ERR:' + e.message); }
  });
  return {
    fu: fixFu && fixFu.followups ? fixFu.followups : [],
    fuRepairs: (fixFu && fixFu._verification && fixFu._verification.repairs) || [],
    pctWarns: (fixFu && fixFu._verification && fixFu._verification.warnings) || [],
    pctScore: fixFu && fixFu._verification ? fixFu._verification.score : -1,
    pctOkWarns: (fixPctOk && fixPctOk._verification && fixPctOk._verification.warnings) || [],
    pctZoneWarns: (fixPctZone && fixPctZone._verification && fixPctZone._verification.warnings) || [],
    unitTexts: (unitOut && unitOut.items || []).map(x => x.text),
    postTexts: (postOut && postOut.items || []).map(x => x.text),
    postRepairs: (postOut && postOut.verification && postOut.verification.repairs) || [],
    qTurns: (dQ && dQ.turns || []).map(t => t.text),
    qRepairs: (dQ && dQ._verification && dQ._verification.repairs) || [],
    actActions: (dAct && dAct.verdict && dAct.verdict.actions) || [],
    actRepairs: (dAct && dAct._verification && dAct._verification.repairs) || [],
    d: d ? { before: d.projectedCarryCount, after: d.projectedCarryAfterAssist, red: d.carryReduction,
             after2: d.projectedCarryAfterAssist2, red2: d.carryReduction2, ready: d.shiftReadiness,
             urgency: d.deadlineUrgency, consensus: d.council ? d.council.consensusScore : null,
             ripple: d.rippleAffectedCount, realloc: !!d.reallocation, topCheck: d.topCheck || '' } : null,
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
        v11 = s.get('v11') or []
        ok_status = (s.get('engineVersion') == '2026.12.26-si-v11'
                     and v11 == ['chief-followup-dedupe-and-pct-guard', 'batch-pallet-box-set-norm', 'debate-action-norm-and-quote-strip', 'si-assist2-carry-and-shift-readiness', 'unified-v11-audit-tags', 'self-audit-23-checks']
                     and s.get('v10len') == 6 and s.get('v9len') == 6 and s.get('v8len') == 5 and s.get('v7len') == 5 and s.get('v6len') == 6 and s.get('v5len') == 10 and s.get('v4len') == 5 and s.get('v3len') == 5
                     and s.get('v7Upgrade') == '2026.12.19-si-v7' and s.get('llm') is True and s.get('selfImprove') is True)
        check('A-1 PC 엔진 상태 — engineVersion 2026.12.26-si-v11 · v11Features 6종 · v3~v10 유지 · llm·selfImprove 상태', ok_status, s)
        au = s.get('audit') or {}
        check('A-2 PC selfAudit 23종 23/23 PASS · ㉒·㉓ 통과 · v11 교훈 2개 반영',
              au.get('total') == 23 and au.get('passed') == 23 and au.get('failed') == 0
              and (au.get('c22') or {}).get('ok') is True and (au.get('c23') or {}).get('ok') is True
              and 'warn=true, fu=2' in str((au.get('c22') or {}).get('detail')) and s.get('lesson1') is True and s.get('lesson2') is True,
              {'total': au.get('total'), 'passed': au.get('passed'), 'failed': au.get('failed'), 'bad': au.get('bad'), 'c22': au.get('c22'), 'c23': au.get('c23')})
        check('A-3 PC 보존 — JISU_AUTH_GATE · #cbCallRow 2버튼(🔊·통화) · 가로 넘침 0',
              s.get('gate') is True and s.get('callBtns') == ['cbCallSpk', 'cbCallStart'] and s.get('overflow') == 0,
              {'gate': s.get('gate'), 'btns': s.get('callBtns'), 'overflow': s.get('overflow')})

        b = await pg.evaluate(PROBE_BEHAVIOR)
        fu = b.get('fu') or []
        check('A-4 Patch 1-A 후속질문 — 중복·빈값·불릿 정제 + 3개 캡 + 장문 40자 자름 · 정제 기록',
              len(fu) == 3 and fu[0] == '병목 분석해줘' and fu[1] == '마감 확률 예측해줘' and 30 <= len(fu[2]) <= 40
              and any('후속 질문 중복·형식 정제' in x for x in b.get('fuRepairs', [])),
              {'followups': fu, 'repairs': b.get('fuRepairs')})
        check('A-5 Patch 1-B 진행률 환각 — 20% 실제 vs 90% 응답 경고(-6) · 34% 정상 · 단일 구역 문맥 제외',
              any('스냅샷 진행률(20%)과 응답 진행률(90%) 불일치' in w for w in b.get('pctWarns', [])) and b.get('pctScore') == 94
              and not any('진행률' in w for w in b.get('pctOkWarns', [])) and not any('진행률' in w for w in b.get('pctZoneWarns', [])),
              {'score': b.get('pctScore'), 'warns': b.get('pctWarns'), 'ok': b.get('pctOkWarns'), 'zone': b.get('pctZoneWarns')})
        ut = b.get('unitTexts') or []
        check('A-6 Patch 2 단위 정규화 — 파렛트/팔레트→plt · 박스/상자→box · 세트/셋→set · 포대→bag 앱 표기 정렬',
              all(x in ut for x in ['입고 파렛트 4 PLT', '입고 박스 2 BOX', '입고 세트 3 SET', '입고 포대 5 BAG']), ut)
        pt = b.get('postTexts') or []
        check('A-7 Patch 2 상시 정제 — 선행 불릿·말미 구두점(.,;)·연속 공백 정제',
              all(x in pt for x in ['입고 파렛트 4파렛트', '출고 L1 18 TON', '포장 2 LOT'])
              and all(not re.match(r'^[\s\-•▪▶※*]', x) and not re.search(r'[.,;]$', x) and '  ' not in x for x in pt)
              and any('항목 선행·말미 기호 및 공백 정제' in x for x in b.get('postRepairs', [])), pt)
        qt = b.get('qTurns') or []
        check('A-8 Patch 3 턴 양끝 따옴표 정제 + 결론 액션 중복·기호 정제 · 3개 캡',
              len(qt) >= 3 and qt[0] == '출고 L1 18 TON 상차 바로 시작합니다.' and qt[1] == '입고 사각박스 640 EA 하차 들어갑니다.'
              and any('대화 턴 서식 기호 정제' in x for x in b.get('qRepairs', []))
              and b.get('actActions') == ['1순위: 출고 지원', '2순위: 잔여 확인', '3순위: 입고 확인']
              and any('결론 실행안 중복·기호 정제' in x for x in b.get('actRepairs', [])),
              {'turns': qt, 'actions': b.get('actActions'), 'repairs': b.get('qRepairs')})
        d = b.get('d') or {}
        urgency_pen = 12 if d.get('urgency') == 'critical' else (5 if d.get('urgency') == 'watch' else 0)
        exp_ready = max(5, min(100, round((d.get('consensus') or 0) - urgency_pen - min(10, (d.get('ripple') or 0) * 2))))
        check('A-9 Patch 4 diagnose() — shiftReadiness 5~100 · projectedCarryAfterAssist2 · carryReduction2 >= carryReduction',
              isinstance(d.get('ready'), (int, float)) and 5 <= d.get('ready') <= 100 and d.get('ready') == exp_ready
              and isinstance(d.get('after2'), (int, float)) and isinstance(d.get('red2'), (int, float))
              and d.get('realloc') is True and d.get('after2') <= d.get('after') and d.get('red2') >= d.get('red')
              and d.get('red2') == max(0, d.get('before') - d.get('after2')), d)
        check('A-10 Patch 6-B buildLocalFallback(interject·patrol·warning) 감사 태그 super-intel-v11',
              b.get('tags') == ['super-intel-v11', 'super-intel-v11', 'super-intel-v11'], b.get('tags'))

        shot_pc = os.path.join(OUT, 'posco-m-si-v11-pc-1440-20261226.png')
        await pg.screenshot(path=shot_pc)
        check('S-1 PC 1440 대시보드 스크린샷 저장', os.path.getsize(shot_pc) > 10000, shot_pc)
        await ctx.close()

        # ══ B. 모바일 412×915 ══════════════════════════════════════════════════
        ctx2 = await new_ctx(browser, {'width': 412, 'height': 915}, True)
        pg2 = await open_dash(ctx2, 'm412-dash')
        s2 = await pg2.evaluate(PROBE_STATUS)
        au2 = s2.get('audit') or {}
        check('B-1 모바일 412 — 엔진 si-v11 · selfAudit 23/23 · 가로 넘침 0 · 2버튼 유지',
              s2.get('engineVersion') == '2026.12.26-si-v11' and au2.get('total') == 23 and au2.get('passed') == 23 and au2.get('failed') == 0
              and s2.get('overflow') == 0 and s2.get('callBtns') == ['cbCallSpk', 'cbCallStart'], s2)
        shot_m = os.path.join(OUT, 'posco-m-si-v11-mobile-412-20261226.png')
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
    with open(os.path.join(OUT, 'posco-m-si-v11-qa-%s-20261226.json' % tag_out), 'w', encoding='utf-8') as f:
        json.dump({'live': LIVE, 'at': time.strftime('%Y-%m-%d %H:%M:%S'), 'result': RESULT}, f, ensure_ascii=False, indent=1)
    failed = [r for r in RESULT if not r['ok']]
    print('\nRESULT: %d/%d PASS' % (len(RESULT) - len(failed), len(RESULT)))
    sys.exit(1 if failed else 0)


asyncio.run(main())
