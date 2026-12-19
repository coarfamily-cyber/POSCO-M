# -*- coding: utf-8 -*-
"""POSCO-M 초지능 자가검증 V8 패치 6건 — 격리 Chromium 라이브 자가검증 (2026-12-20)

확인 항목 (PC 1440×900 · 모바일 412×915)
  A. status().engineVersion === '2026.12.20-si-v8' · v8Features 5종 · v3~v7 유지 · selfAudit 17/17 PASS
  B. Patch 1 move_work toTarget→newTarget 정규화 + No-Op 차단 · Patch 2 BAG/KG 준중복+학습 브리지 ·
     Patch 3 앵무새 발언 차단+반응 마크다운 정제 · Patch 4 감사 태그 super-intel-v8
  C. 직전 faa4d8f UI/로그인 무손상 — #cbCallRow 🔊·📞 2버튼, 헤더 알약, 가로 넘침 0, 로그인 게이트(#jgGate) 존재
  D. pageerror 0 · 콘솔 error 0 · 운영 DB 쓰기·푸시·ntfy 발신 0 · 스크린샷

github.io 밖 http(s) 는 전부 차단한다(운영 Firebase·푸시·ntfy·CDN 으로 나가지 않음).

  LD_LIBRARY_PATH=/workspace/tmp/libs python3 work/si_v8_live_qa_20261220.py --live
"""
import asyncio, json, os, re, sys
from playwright.async_api import async_playwright

ROOT = '/workspace/repos/POSCO-M'
IDX_LOCAL = 'file://' + ROOT + '/JISU/index.html'
IDX_LIVE = 'https://coarfamily-cyber.github.io/POSCO-M/JISU/'
LIVE_MODE = '--live' in sys.argv
IDX = IDX_LIVE if LIVE_MODE else IDX_LOCAL
OUT = '/workspace/downloads'
os.makedirs(OUT, exist_ok=True)
RESULT = []


def check(name, ok, detail=''):
    RESULT.append({'name': name, 'ok': bool(ok), 'detail': str(detail)[:600]})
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

    async with async_playwright() as p:
        browser = await p.chromium.launch(args=['--no-sandbox'])
        for vw, vh, tag in [(1440, 900, 'pc'), (412, 915, '412')]:
            ctx = await browser.new_context(viewport={'width': vw, 'height': vh}, device_scale_factor=1,
                                            is_mobile=(tag == '412'), has_touch=(tag == '412'))
            pg = await ctx.new_page()
            pg.on('pageerror', lambda e, t=tag: errors.append('%s-pageerror: %s' % (t, e)))

            def on_console(m, t=tag):
                if m.type == 'error':
                    txt = m.text[:200]
                    if 'Failed to load resource' in txt or 'ERR_FAILED' in txt or 'net::ERR' in txt:
                        blocked.append('%s: %s' % (t, txt))
                    elif (not LIVE_MODE) and ('CORS policy' in txt or 'Fetch API cannot load' in txt or 'Cross origin requests are only supported' in txt):
                        blocked.append('%s(file:// CORS): %s' % (t, txt[:120]))
                    else:
                        errors.append('%s-console: %s' % (t, txt))
            pg.on('console', on_console)
            await pg.route(re.compile(r'^https?://'), route_handler)
            await pg.add_init_script("""
try {
  localStorage.setItem('jisu-admin-session-v1', JSON.stringify({role:'dev', id:'7777', sid:'qa-v8-20261220', device:'desktop', at:Date.now()}));
  localStorage.setItem('jisu-user', '김지수');
  var d = new Date(Date.now() + 9*3600000);
  var y = d.getUTCFullYear(), m = String(d.getUTCMonth()+1).padStart(2,'0'), da = String(d.getUTCDate()).padStart(2,'0'), hh = d.getUTCHours();
  if (hh >= 8) sessionStorage.setItem('jisu-auto-excel-asked', y+'-'+m+'-'+da+(hh>=18?'-pm':'-am'));
  var day = y + '-' + m + '-' + da;
  localStorage.setItem('jisu-commands-v1', JSON.stringify([
    {id:'q1',target:'outbound',kind:'instruction',text:'출고 L1 18 TON',at:'12. 20. 08:00',day:day,urgent:true},
    {id:'q2',target:'inbound',kind:'instruction',text:'입고 사각박스 640 EA',at:'12. 20. 08:10',day:day},
    {id:'q3',target:'packaging',kind:'instruction',text:'포장 똥백 2 LOT',at:'12. 20. 08:20',day:day},
    {id:'q4',target:'outbound',kind:'instruction',text:'출고 L5 10 TON',at:'12. 20. 08:30',day:day}
  ]));
} catch(e) {}
""")
            await pg.goto(IDX + ('?qa=v8' if LIVE_MODE else ''), wait_until='load')
            await pg.wait_for_timeout(3200)

            r = await pg.evaluate("""() => {
              var sh = window.jisuQuotaShield, si = window.jisuSelfImprove;
              var out = {};
              var a = sh && sh.selfAudit ? sh.selfAudit() : null;
              var st = sh && sh.status ? sh.status() : null;
              out.audit = a ? { total: a.total, passed: a.passed, failed: a.failed, ids: (a.checks || []).map(function(c){ return c.id; }), bad: (a.checks || []).filter(function(c){ return !c.ok; }) } : null;
              out.st = st ? { engineVersion: st.engineVersion, v8Features: st.v8Features, v3: (st.v3Features||[]).length, v4: (st.v4Features||[]).length, v5: (st.v5Features||[]).length, v6: (st.v6Features||[]).length, v7: (st.v7Features||[]).length, v7Upgrade: st.v7Upgrade } : null;
              out.ui = {
                callRowBtns: document.querySelectorAll('#cbCallRow .cb-live-btn').length,
                spk: !!document.getElementById('cbCallSpk'), start: !!document.getElementById('cbCallStart'),
                overflow: Math.max(0, document.documentElement.scrollWidth - window.innerWidth),
                gate: !!document.getElementById('jgGate'), loginGateScript: !!document.querySelector('script[src*="login-gate.js"]')
              };
              try {
                var snap = { totals:{ total:2, done:0, working:0, carried:0, pending:2, remaining:2 }, zones:[
                  { key:'outbound', label:'출고', total:1, done:0, working:0, pending:1, carried:0, items:[{ id:'mv1', text:'L1 18 TON', status:'대기' }] },
                  { key:'inbound', label:'입고', total:1, done:0, working:0, pending:1, carried:0, items:[{ id:'mv2', text:'사각박스 640 EA', status:'대기' }] } ] };
                var c1 = sh.verifyAndRepairChief({ reply:'이동 처리합니다.', actions:[
                  { type:'move_work', id:'mv1', toTarget:'inbound', text:'L1 18 TON' },
                  { type:'move_work', id:'mv2', newTarget:'inbound', text:'사각박스 640 EA' } ] }, '출고 L1을 입고로 이동', snap, 'qa-v8');
                out.p1 = { n: c1.actions.length, nt: c1.actions[0] && c1.actions[0].newTarget, repairs: c1._verification.repairs, warnings: c1._verification.warnings };
              } catch(e) { out.p1 = { err: String(e) }; }
              try {
                var kst = new Intl.DateTimeFormat('en-CA', { timeZone:'Asia/Seoul', year:'numeric', month:'2-digit', day:'2-digit' }).format(new Date());
                var b2 = sh.verifyAndRepairBatch([
                  { date:kst, target:'inbound', kind:'instruction', text:'입고 원료 20백' },
                  { date:kst, target:'inbound', kind:'instruction', text:'입고 원료 20 BAG' },
                  { date:kst, target:'inbound', kind:'instruction', text:'입고 분말 1200킬로' },
                  { date:kst, target:'inbound', kind:'instruction', text:'입고 분말 1,200 KG' } ], '입고 원료 20백\\n입고 분말 1200킬로', 'qa-v8');
                out.p2 = { items: b2.items.length, near: b2.verification.removedNearDupes };
              } catch(e) { out.p2 = { err: String(e) }; }
              try {
                var echo = '출고 L1 18 TON 상차 지금 바로 시작합니다';
                var d3 = sh.verifyAndRepairDebate({ turns:[
                  { zone:'outbound', text: echo }, { zone:'packaging', text: echo },
                  { zone:'inbound', text:'입고 HH 하차 10분 뒤에 붙습니다' }, { zone:'pitch', text:'피치 저장조 보온 밸브 점검 끝났습니다' },
                  { zone:'environment', text:'환경 집진 설비 차압 정상입니다' } ],
                  verdict:{ headline:'출고 상차를 먼저 처리하고 나머지 구역을 순서대로 이어갑니다.', primaryZone:'outbound', actions:['1순위: 출고 L1 상차 착수','2순위: 입고 하차 동선 분리','3순위: 포장 2동 인계 확인'] } },
                  window.__jisuZoneDebate.collectZoneState(), 'warning', {}, [], 'qa-v8');
                var rc = sh.verifyAndRepairReaction([{ zone:'outbound', text:'**출고** L1 `상차` 바로 시작합니다' }], 'qa-v8');
                out.p3 = { turns: d3.turns.length, echoRepairs: d3._verification.repairs, react: rc[0] && rc[0].text };
              } catch(e) { out.p3 = { err: String(e) }; }
              try {
                var stt = window.__jisuZoneDebate.collectZoneState();
                var f = window.__jisuZoneDebate.buildLocalFallback(stt, 'patrol');
                var lat = (JSON.parse(localStorage.getItem('jisu-sv-audit-v1') || '[]')).filter(function(l){ return l.channel === 'debate'; }).slice(-1)[0];
                out.p4 = { engine: lat && lat.engine, ok: !!(f && f._verification && typeof f._verification.score === 'number') };
              } catch(e) { out.p4 = { err: String(e) }; }
              return out;
            }""")

            st = r.get('st') or {}
            au = r.get('audit') or {}
            check('%s-A1 engineVersion 2026.12.20-si-v8' % tag, st.get('engineVersion') == '2026.12.20-si-v8', st.get('engineVersion'))
            check('%s-A2 v8Features 5종' % tag, st.get('v8Features') == ['chief-move-newtarget-and-noop-guard', 'batch-bag-kg-near-dupe-and-si-bridge', 'debate-echo-turn-and-reaction-markdown-strip', 'local-debate-v8-audit-tag', 'self-audit-17-checks'], st.get('v8Features'))
            check('%s-A3 v3~v7 유지(5/5/10/6/5·v7Upgrade)' % tag,
                  [st.get('v3'), st.get('v4'), st.get('v5'), st.get('v6'), st.get('v7'), st.get('v7Upgrade')] == [5, 5, 10, 6, 5, '2026.12.19-si-v7'], st)
            check('%s-A4 selfAudit 17/17 PASS' % tag,
                  au.get('total') == 17 and au.get('passed') == 17 and au.get('failed') == 0
                  and 'chief-move-noop-and-newtarget' in (au.get('ids') or []) and 'batch-bag-kg-near-dupe' in (au.get('ids') or []),
                  au)

            p1 = r.get('p1') or {}
            check('%s-B1 Patch1 move_work toTarget→newTarget + No-Op 제외' % tag,
                  p1.get('n') == 1 and p1.get('nt') == 'inbound'
                  and any('이동 목적지 필드 정규화(toTarget->newTarget)' in x for x in (p1.get('repairs') or []))
                  and any('No-Op' in x for x in (p1.get('warnings') or [])), p1)
            p2 = r.get('p2') or {}
            check('%s-B2 Patch2 BAG/KG 준중복 정리(2건·nearDupes≥2)' % tag, p2.get('items') == 2 and (p2.get('near') or 0) >= 2, p2)
            p3 = r.get('p3') or {}
            check('%s-B3 Patch3 앵무새 발언 차단 + 반응 마크다운 정제' % tag,
                  p3.get('turns') == 4 and any('유사 반복 발언 정리' in x for x in (p3.get('echoRepairs') or []))
                  and p3.get('react') == '출고 L1 상차 바로 시작합니다', p3)
            p4 = r.get('p4') or {}
            check('%s-B4 Patch4 buildLocalFallback 감사 태그 super-intel-v8' % tag, p4.get('engine') == 'super-intel-v8' and p4.get('ok'), p4)

            ui = r.get('ui') or {}
            check('%s-C1 🔊📞 2버튼 유지' % tag, ui.get('callRowBtns') == 2 and ui.get('spk') and ui.get('start'), ui)
            check('%s-C2 가로 넘침 0' % tag, ui.get('overflow') == 0, ui)
            check('%s-C3 로그인 게이트·스크립트 유지' % tag, ui.get('gate') and ui.get('loginGateScript'), ui)

            if tag == 'pc':
                shot = os.path.join(OUT, 'posco-m-si-v8-live-pc-20261220.png')
                await pg.screenshot(path=shot)
                check('pc-D1 스크린샷 저장', os.path.getsize(shot) > 10000, shot)
            await ctx.close()

        # 로그인 화면(세션 없는 새 컨텍스트) — 게이트 표시 확인
        ctx2 = await browser.new_context(viewport={'width': 1440, 'height': 900})
        pg2 = await ctx2.new_page()
        pg2.on('pageerror', lambda e: errors.append('login-pageerror: %s' % e))
        pg2.on('console', lambda m: errors.append('login-console: %s' % m.text[:200]) if m.type == 'error' and not re.search(r'Failed to load resource|ERR_FAILED|net::ERR', m.text) and (LIVE_MODE or not re.search(r'CORS policy|Fetch API cannot load|Cross origin requests', m.text)) else None)
        await pg2.route(re.compile(r'^https?://'), route_handler)
        await pg2.goto(IDX + ('?qa=login' if LIVE_MODE else ''), wait_until='load')
        await pg2.wait_for_timeout(2200)
        lg = await pg2.evaluate("""() => { var g = document.getElementById('jgGate'); return { gate: !!g, on: !!(g && g.classList.contains('on')), adminCard: !!document.getElementById('jgAdminCard'), workerGo: !!document.getElementById('jgWorkerGo'), card: !!document.getElementById('jgCard') }; }""")
        check('login-E1 로그인 게이트 표시(#jgGate.on · 로그인 카드)', lg.get('gate') and lg.get('on') and lg.get('card') and (lg.get('adminCard') or lg.get('workerGo')), lg)
        await ctx2.close()
        await browser.close()

    check('F1 pageerror 0', len([e for e in errors if 'pageerror' in e]) == 0, [e for e in errors if 'pageerror' in e])
    check('F2 콘솔 error 0 (차단 외부 리소스 실패 제외)', len([e for e in errors if 'console' in e]) == 0, [e for e in errors if 'console' in e])

    def host(a):
        return a['u'] if isinstance(a, dict) else a

    def method(a):
        return a['m'] if isinstance(a, dict) else 'GET'
    dbpush = [a for a in attempted if re.search(r'firebaseio\.com|firebasedatabase\.app|ntfy\.sh|/api/push', host(a), re.I)]
    writes = [a for a in dbpush if method(a).upper() not in ('GET', 'HEAD')]
    check('F3 운영 DB 쓰기·푸시·ntfy 발신 0 (차단 전 시도 기준)', len(writes) == 0, writes[:5])
    check('F4 그 밖의 외부 요청도 모두 읽기(GET)', all(method(a).upper() in ('GET', 'HEAD') for a in attempted),
          {'total': len(attempted), 'dbRead': len(dbpush), 'methods': sorted(set(method(a) for a in attempted))})
    total = len(RESULT); ok = len([r for r in RESULT if r['ok']])
    print('\nTOTAL %d / PASS %d / FAIL %d' % (total, ok, total - ok))
    print('blocked-resource (차단 외부) %d건, attempted %d건' % (len(blocked), len(attempted)))
    out = {'mode': 'live' if LIVE_MODE else 'local', 'url': IDX, 'total': total, 'passed': ok, 'failed': total - ok,
           'results': RESULT, 'errors': errors, 'blocked': blocked[:30], 'attempted': attempted[:40]}
    with open(os.path.join(OUT, 'posco-m-si-v8-qa-20261220%s.json' % ('-live' if LIVE_MODE else '')), 'w', encoding='utf-8') as f:
        json.dump(out, f, ensure_ascii=False, indent=1)
    sys.exit(0 if ok == total else 1)


if __name__ == '__main__':
    asyncio.run(main())
