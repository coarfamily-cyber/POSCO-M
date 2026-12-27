# -*- coding: utf-8 -*-
"""POSCO-M 12-27 지수 초지능 si-v14 — 격리 Chromium QA

확인 항목 (PC 1440×900 · 모바일 412×915)
  ① 엔진 상태: engineVersion '2026.12.27-si-v14' · v14Features 6종 · v13 이하 유지 · llm·selfImprove · v14 요약
  ② selfAudit 37종 37/37 PASS (기존 29종 + ㉚~㊲ si-v14 신규 8종)
  ③ 자기반성: 모순·불확실·신뢰도·근거 수 · verifyAndRepairChief _critique/_verification.critique · 기존 점수 계약(93/100/90/73) 불변
  ④ 규칙 충돌 정리: 최신/고가중치 승자 · tombstone · promotionCandidates · 순수(저장소 무변경)
  ⑤ 회귀: 포/통/캔→BAG/DRUM/CAN · 파렛트 144 EA 경계 · 오늘~모레/내일~글피(lo/hi) · 연말 해넘김(1/2~1/4 → 다음 해)
  ⑥ trace 기본 OFF: jisu_trace_v1 없음 · selfAudit 후에도 플래그 false
  ⑦ 보존: JISU_AUTH_GATE · #cbCallRow 2버튼(🔊·통화) · 가로 넘침 0
  ⑧ pageerror 0 · 콘솔 error 0(차단 외부 제외) · firebaseio/ntfy/api/push 요청 0 (운영 DB 무쓰기)
  ⑨ 스크린샷 (로컬: posco-m-si-v14-local-*.png / 라이브: posco-m-si-v14-live-*.png)
  ⑩ --live : 라이브 SHA256 == 로컬 + 라이브 DOM 검사

  로컬: LD_LIBRARY_PATH=/workspace/tmp/libs python3 work/si_v14_qa_20261227.py
  라이브: LD_LIBRARY_PATH=/workspace/tmp/libs python3 work/si_v14_qa_20261227.py --live
"""
import asyncio, datetime, hashlib, json, os, re, sys, time, urllib.request
from playwright.async_api import async_playwright

ROOT = '/workspace/repos/POSCO-M'
LIVE = '--live' in sys.argv
ORIGIN = 'https://coarfamily-cyber.github.io/POSCO-M/JISU/'
OUT = '/workspace/downloads'
os.makedirs(OUT, exist_ok=True)
RESULT = []
TAG = 'live' if LIVE else 'local'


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
  localStorage.setItem('jisu-admin-session-v1', JSON.stringify({role:'dev', id:'7777', sid:'qa-si-v14-20261227', device:'desktop', at:1}));
  localStorage.setItem('jisu-user','김지수');
  localStorage.removeItem('jisu-chief-key');
  localStorage.setItem('jisu-commands-v1', JSON.stringify([
    {id:'qa_done1', target:'inbound', kind:'instruction', text:'입고 자재 확인', at:'08:00', day: day, completed:true, completedAt:'08:30', crew:'2조', closed:true},
    {id:'qa_done2', target:'outbound', kind:'instruction', text:'출고 L1 18 TON', at:'09:00', day: day, completed:true, completedAt:'10:00', crew:'1조', closed:true}
  ]));
  localStorage.setItem('jisu-memos-v1','[]');
  localStorage.setItem('jisu-schedule-v1','[]');
  localStorage.setItem('jisu-auth-users-v1','{}');
  localStorage.removeItem('jisu_trace_v1');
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
    v14: st.v14Features || [],
    v14len: { v13: (st.v13Features || []).length, v12: (st.v12Features || []).length, v11: (st.v11Features || []).length, v10: (st.v10Features || []).length, v9: (st.v9Features || []).length, v8: (st.v8Features || []).length, v7: (st.v7Features || []).length, v6: (st.v6Features || []).length, v5: (st.v5Features || []).length, v4: (st.v4Features || []).length, v3: (st.v3Features || []).length },
    v7Upgrade: st.v7Upgrade,
    llm: !!(st.llm && typeof st.llm === 'object'),
    selfImprove: !!(st.selfImprove && typeof st.selfImprove.learnedRules === 'number' && typeof st.selfImprove.failures === 'number'),
    v14state: st.v14 || null,
    audit: { total: audit.total, passed: audit.passed, failed: audit.failed, version: audit.version,
             bad: (audit.checks || []).filter(c => !c.ok).map(c => c.id + ':' + c.detail),
             v14checks: (audit.checks || []).filter(c => /^si-v14-/.test(c.id)).map(c => c.id + '=' + c.ok + ' :: ' + c.detail) },
    lesson1: (audit.lessons || []).some(l => /자기반성\\(Self-Critique\\)은 스냅샷 근거와 응답을 교차검증/.test(l)),
    lesson2: (audit.lessons || []).some(l => /규칙 충돌은 최신\\/고가중치 우선/.test(l)),
    traceFlag: !!(window.JISU_FLAGS && window.JISU_FLAGS.enableTraceLog),
    traceKey: localStorage.getItem('jisu_trace_v1'),
    gate: /JISU_AUTH_GATE/.test(document.documentElement.innerHTML),
    callBtns: Array.from(document.querySelectorAll('#cbCallRow .cb-live-btn')).map(b => b.id),
    overflow: Math.max(0, Math.round(document.documentElement.scrollWidth - window.innerWidth))
  };
}"""

PROBE_BEHAVIOR = """() => {
  const sh = window.jisuQuotaShield;
  const v14 = window.jisuSelfImproveV14;
  const KST = new Intl.DateTimeFormat('en-CA', { timeZone:'Asia/Seoul', year:'numeric', month:'2-digit', day:'2-digit' }).format(new Date());
  const plain = v => JSON.parse(JSON.stringify(v));
  const snap = { totals: { total: 8, done: 2, working: 1, carried: 2, pending: 4, remaining: 6 },
    zones: [
      { key:'outbound', label:'출고', total:5, done:1, working:0, pending:2, carried:2, items:[{ text:'L1 18 TON', status:'이월', urgent:true, carryCount:2 }] },
      { key:'inbound', label:'입고', total:3, done:1, working:1, pending:2, carried:0, items:[{ text:'사각박스 640 EA', status:'대기' }] }
    ] };
  /* ③ 자기반성 */
  const cBad = plain(v14.critiqueChief({ reply:'출고 이월 없음, 전 구역 모두 완료되어 잔여 없습니다.', actions:[] }, snap, '이월 확인'));
  const cGood = plain(v14.critiqueChief({ reply:'전체 잔여 6건, 이월 2건입니다.', actions:[] }, snap, '이월 확인'));
  const cEmpty = plain(v14.critiqueChief({ reply:'이월 0건입니다.', actions:[] }, { totals:{ total:0, done:0, working:0, carried:0, pending:0, remaining:0 }, zones:[] }, '현황'));
  const cBn = plain(v14.critiqueChief({ reply:'병목 구역은 입고입니다.', actions:[] }, snap, '병목'));
  const fixBad = plain(sh.verifyAndRepairChief({ reply:'출고 이월 0건이며 전 구역 모두 완료되어 이월이 없습니다.', actions:[] }, '이월 확인', snap, 'qa'));
  const fixOk = plain(sh.verifyAndRepairChief({ reply:'출고 이월 2건입니다.', actions:[] }, '이월 확인', snap, 'qa'));
  const fixZero = plain(sh.verifyAndRepairChief({ reply:'출고 이월 0건입니다.', actions:[] }, '이월 확인', snap, 'qa'));
  const fixOpt = plain(sh.verifyAndRepairChief({ reply:'전 구역 모두 완료되었습니다.', actions:[] }, '이월 확인', snap, 'qa'));
  /* ④ 규칙 충돌 정리(순수) */
  const beforeKey = localStorage.getItem(window.jisuSelfImprove.key);
  const cRes = plain(v14.compactRules({
    learnedZoneRules: [
      { key:'QA충돌키', target:'inbound', weight:2, count:2, updatedAt:1000, sample:'QA충돌키 5 EA' },
      { key:'QA충돌키', target:'pitch', weight:5, count:4, updatedAt:2000, sample:'QA충돌키 5 EA' },
      { key:'QA반복키', target:'outbound', weight:1, count:3, updatedAt:1500, sample:'QA반복키 2 TON' }
    ],
    learnedKindRules: [], learnedUrgentRules: [], deletedKeys: { 'kind:기존키': 123 }
  }, { now: 5000 }));
  const afterKey = localStorage.getItem(window.jisuSelfImprove.key);
  /* ⑤ 회귀 */
  const parse = (t) => plain(window.jisuBatchApi.parse(t, 'inbound'));
  const b = plain(sh.verifyAndRepairBatch([
    { date: KST, kind:'work', target:'inbound', text:'바인더 5포' },
    { date: KST, kind:'work', target:'pitch', text:'오일 2통' },
    { date: KST, kind:'work', target:'inbound', text:'페인트 3캔' }
  ], '', 'qa'));
  const items = src => parse(src).flatMap(g => g.items);
  const shift = n => { const d = new Date(Date.parse(KST + 'T00:00:00Z') + n*86400000); return d.toISOString().slice(0,10); };
  const YR = Number(KST.slice(0,4)), MM = Number(KST.slice(5,7));
  return {
    cBad: { conf: cBad.confidence, contra: cBad.contradictions, ev: cBad.evidenceCount, bn: cBad.bottleneckZone, margin: cBad.deadlineMarginMin },
    cGood: { conf: cGood.confidence, contra: cGood.contradictions, ev: cGood.evidenceCount },
    cEmpty: { conf: cEmpty.confidence, contra: cEmpty.contradictions, unc: cEmpty.uncertainFlags },
    cBn: { contra: cBn.contradictions },
    fixBad: { score: fixBad._verification.score, warnings: fixBad._verification.warnings, crit: fixBad._verification.critique || null, hasCrit: !!fixBad._critique },
    fixOk: { score: fixOk._verification.score, warnings: fixOk._verification.warnings, crit: fixOk._verification.critique || null },
    fixZeroScore: fixZero._verification ? fixZero._verification.score : -1,
    fixOptScore: fixOpt._verification ? fixOpt._verification.score : -1,
    cRes: { conflicts: cRes.conflicts, winner: cRes.learnedZoneRules.filter(r => r.key === 'QA충돌키').map(r => r.target), tomb: Number(cRes.deletedKeys['zone:QA충돌키']) || 0, winTs: (cRes.learnedZoneRules.filter(r => r.key === 'QA충돌키')[0] || {}).updatedAt || 0, n: cRes.learnedZoneRules.length, promo: cRes.promotionCandidates.map(p => p.key), keepDel: Number(cRes.deletedKeys['kind:기존키']) || 0 },
    pureNoWrite: beforeKey === afterKey,
    bTexts: (b.items || []).map(x => x.text),
    p143: (items('입고 파렛트 143 EA')[0] || {}).text || '', p144: (items('입고 파렛트 144 EA')[0] || {}).text || '',
    r1: parse('오늘~모레\\n입고 PP 10톤').map(g => g.date), r2: parse('내일~글피\\n입고 PP 10톤').map(g => g.date), r3: parse('글피~오늘\\n입고 PP 10톤').map(g => g.date),
    yExp: [ (MM >= 11 ? YR + 1 : YR) + '-01-02', (MM >= 11 ? YR + 1 : YR) + '-01-03', (MM >= 11 ? YR + 1 : YR) + '-01-04' ],
    yGot: parse('1/2~1/4\\n입고 PP 10톤').map(g => g.date)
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
        v14f = s.get('v14') or []
        vl = s.get('v14len') or {}
        ok_status = (s.get('engineVersion') == '2026.12.27-si-v14'
                     and v14f == ['self-critique-confidence-evidence', 'rule-conflict-compact-tombstone', 'rule-promotion-candidates', 'batch-field-units-144ea-guard', 'relative-range-lo-hi-and-year-rollover', 'self-audit-37-checks']
                     and vl == {'v13': 6, 'v12': 8, 'v11': 6, 'v10': 6, 'v9': 6, 'v8': 5, 'v7': 5, 'v6': 6, 'v5': 10, 'v4': 5, 'v3': 5}
                     and s.get('v7Upgrade') == '2026.12.19-si-v7' and s.get('llm') is True and s.get('selfImprove') is True
                     and (s.get('v14state') or {}).get('version') == '2026.12.27-si-v14')
        check('A-1 PC 엔진 상태 — engineVersion 2026.12.27-si-v14 · v14Features 6종 · v3~v13 유지 · llm·selfImprove · v14 요약', ok_status, s)
        au = s.get('audit') or {}
        check('A-2 PC selfAudit 37종 37/37 PASS · ㉚~㊲ si-v14 신규 8종 통과 · v14 교훈 2개',
              au.get('total') == 37 and au.get('passed') == 37 and au.get('failed') == 0 and au.get('version') == '2026.12.27-si-v14'
              and len(au.get('v14checks') or []) == 8 and all('=true' in x for x in (au.get('v14checks') or []))
              and s.get('lesson1') is True and s.get('lesson2') is True,
              {'total': au.get('total'), 'passed': au.get('passed'), 'failed': au.get('failed'), 'bad': au.get('bad'), 'v14checks': au.get('v14checks')})
        check('A-3 PC 보존 — JISU_AUTH_GATE · #cbCallRow 2버튼(🔊·통화) · 가로 넘침 0 · trace 기본 OFF(흔적 0)',
              s.get('gate') is True and s.get('callBtns') == ['cbCallSpk', 'cbCallStart'] and s.get('overflow') == 0
              and s.get('traceFlag') is False and s.get('traceKey') is None,
              {'gate': s.get('gate'), 'btns': s.get('callBtns'), 'overflow': s.get('overflow'), 'traceFlag': s.get('traceFlag'), 'traceKey': s.get('traceKey')})

        b = await pg.evaluate(PROBE_BEHAVIOR)
        cb, cg, ce, cbn = b.get('cBad') or {}, b.get('cGood') or {}, b.get('cEmpty') or {}, b.get('cBn') or {}
        fb, fo = b.get('fixBad') or {}, b.get('fixOk') or {}
        check('A-4 자기반성 — 허위 낙관 모순 감지·신뢰도 하락 · 정확 보고 모순 0·근거 충분 · 빈 스냅샷은 불확실만 · 병목 주장 불일치 모순',
              len(cb.get('contra') or []) >= 2 and (cb.get('conf') or 0) < 70
              and len(cg.get('contra') or []) == 0 and (cg.get('ev') or 0) >= 3 and (cg.get('conf') or 0) >= 70 and (cg.get('conf') or 0) > (cb.get('conf') or 0)
              and len(ce.get('contra') or []) == 0 and len(ce.get('unc') or []) >= 1 and (ce.get('conf') or 0) <= 55
              and any('병목 구역' in x for x in (cbn.get('contra') or []))
              and cb.get('bn') == 'outbound' and isinstance(cb.get('margin'), (int, float)),
              {'bad': cb, 'good': cg, 'empty': ce, 'bn': cbn})
        check('A-5 verifyAndRepairChief 연결 — _critique·_verification.critique·감사 critique · 기존 v13 점수 계약(73·100·93·90) 불변',
              fb.get('hasCrit') is True and fb.get('score') == 73 and (fb.get('crit') or {}).get('contradictions', 0) >= 2
              and fo.get('score') == 100 and len(fo.get('warnings') or []) == 0 and (fo.get('crit') or {}).get('contradictions') == 0
              and b.get('fixZeroScore') == 93 and b.get('fixOptScore') == 90,
              {'fixBad': fb.get('score'), 'crit': fb.get('crit'), 'fixOk': fo.get('score'), 'zero': b.get('fixZeroScore'), 'opt': b.get('fixOptScore')})
        cr = b.get('cRes') or {}
        check('A-6 규칙 충돌 정리 — 충돌 1건·승자 pitch · tombstone ≥1000 & 승자 updatedAt > tombstone · 기존 deletedKeys 보존 · 승격 후보 2 · 순수 무변경',
              len(cr.get('conflicts') or []) == 1 and cr.get('winner') == ['pitch'] and (cr.get('tomb') or 0) >= 1000 and (cr.get('winTs') or 0) > (cr.get('tomb') or 0)
              and cr.get('n') == 2 and sorted(cr.get('promo') or []) == sorted(['QA충돌키', 'QA반복키']) and cr.get('keepDel') == 123 and b.get('pureNoWrite') is True,
              cr)
        bt = b.get('bTexts') or []
        check('A-7 회귀 — 포/통/캔→BAG/DRUM/CAN · 143 EA 유지/144 EA→0.5대 · 오늘~모레·내일~글피·글피~오늘(lo/hi) · 연말 해넘김 1/2~1/4',
              bt == ['바인더 5 BAG', '오일 2 DRUM', '페인트 3 CAN']
              and '143 EA' in (b.get('p143') or '') and '0.5대' in (b.get('p144') or '')
              and len(b.get('r1') or []) == 3 and len(b.get('r2') or []) == 3 and b.get('r2', ['', '', ''])[0] == shiftYmd_py(1) and len(b.get('r3') or []) == 4
              and b.get('yGot') == b.get('yExp'),
              {'texts': bt, 'p143': b.get('p143'), 'p144': b.get('p144'), 'r1': b.get('r1'), 'r2': b.get('r2'), 'r3': len(b.get('r3') or []), 'yGot': b.get('yGot'), 'yExp': b.get('yExp')})

        shot_pc = os.path.join(OUT, 'posco-m-si-v14-%s-pc-1440-20261227.png' % TAG)
        await pg.screenshot(path=shot_pc)
        check('S-1 PC 1440 대시보드 스크린샷 저장', os.path.getsize(shot_pc) > 10000, shot_pc)
        await ctx.close()

        # ══ B. 모바일 412×915 ══════════════════════════════════════════════════
        ctx2 = await new_ctx(browser, {'width': 412, 'height': 915}, True)
        pg2 = await open_dash(ctx2, 'm412-dash')
        s2 = await pg2.evaluate(PROBE_STATUS)
        au2 = s2.get('audit') or {}
        check('B-1 모바일 412 — 엔진 si-v14 · selfAudit 37/37 · 가로 넘침 0 · 2버튼 유지 · trace 기본 OFF',
              s2.get('engineVersion') == '2026.12.27-si-v14' and au2.get('total') == 37 and au2.get('passed') == 37 and au2.get('failed') == 0
              and s2.get('overflow') == 0 and s2.get('callBtns') == ['cbCallSpk', 'cbCallStart'] and s2.get('traceKey') is None, s2)
        shot_m = os.path.join(OUT, 'posco-m-si-v14-%s-mobile-412-20261227.png' % TAG)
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

    with open(os.path.join(OUT, 'posco-m-si-v14-qa-%s-20261227.json' % TAG), 'w', encoding='utf-8') as f:
        json.dump({'live': LIVE, 'at': time.strftime('%Y-%m-%d %H:%M:%S'), 'result': RESULT}, f, ensure_ascii=False, indent=1)
    failed = [r for r in RESULT if not r['ok']]
    print('\nRESULT: %d/%d PASS' % (len(RESULT) - len(failed), len(RESULT)))
    sys.exit(1 if failed else 0)


def shiftYmd_py(n):
    k = datetime.datetime.utcnow() + datetime.timedelta(hours=9)
    return (k.date() + datetime.timedelta(days=n)).isoformat()


asyncio.run(main())
