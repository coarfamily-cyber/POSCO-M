# -*- coding: utf-8 -*-
"""POSCO-M 초지능 자가검증 v6 패치 6건 — 격리 Chromium 라이브 자가검증 (2026-12-19)

확인 항목 (PC 1440×900 · 모바일 412×915)
  A. 라이브 진입 · selfAudit() 15/15 PASS · status().engineVersion '2026.12.19-si-v6' · v6Features 6종
  B. diagnose() — reallocation.toKey === top3[0].key, deadlineUrgency, rippleAffectedCount 정상
  C. pageerror 0 · 콘솔 error 0(차단 CDN 리소스 실패는 별도 집계) · 운영 DB·푸시 발신 시도 0
  D. 스크린샷 증적

github.io 밖 http(s) 는 전부 차단한다(운영 Firebase·푸시·ntfy·CDN 로 나가지 않음).

  LD_LIBRARY_PATH=/workspace/tmp/libs python3 work/super_intel_v6_qa_20261219.py [--live]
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
  localStorage.setItem('jisu-admin-session-v1', JSON.stringify({role:'dev', id:'7777', sid:'qa-v6-20261219', device:'desktop', at:Date.now()}));
  localStorage.setItem('jisu-user', '김지수');
  var d = new Date(Date.now() + 9*3600000);
  var y = d.getUTCFullYear(), m = String(d.getUTCMonth()+1).padStart(2,'0'), da = String(d.getUTCDate()).padStart(2,'0'), hh = d.getUTCHours();
  if (hh >= 8) sessionStorage.setItem('jisu-auto-excel-asked', y+'-'+m+'-'+da+(hh>=18?'-pm':'-am'));
  var day = y + '-' + m + '-' + da;
  localStorage.setItem('jisu-commands-v1', JSON.stringify([
    {id:'q1',target:'outbound',kind:'instruction',text:'출고 L1 18 TON',at:'12. 19. 08:00',day:day,urgent:true},
    {id:'q2',target:'inbound',kind:'instruction',text:'입고 사각박스 640 EA',at:'12. 19. 08:10',day:day},
    {id:'q3',target:'packaging',kind:'instruction',text:'포장 똥백 2 LOT',at:'12. 19. 08:20',day:day},
    {id:'q4',target:'outbound',kind:'instruction',text:'출고 L5 10 TON',at:'12. 19. 08:30',day:day}
  ]));
} catch(e) {}
""")
            await pg.goto(IDX + ('?qa=1' if LIVE_MODE else ''), wait_until='load')
            await pg.wait_for_timeout(3000)

            # A. selfAudit 15/15 · status v6
            a = await pg.evaluate("""() => {
              var sh = window.jisuQuotaShield;
              var au = sh && sh.selfAudit ? sh.selfAudit() : null;
              var st = sh && sh.status ? sh.status() : null;
              return {
                hasShield: !!sh,
                total: au ? au.total : -1, passed: au ? au.passed : -1, failed: au ? au.failed : -1,
                bad: au ? (au.checks || []).filter(function(c){ return !c.ok; }) : [],
                ids: au ? (au.checks || []).map(function(c){ return c.id; }) : [],
                lessons: au ? (au.lessons || []).length : -1,
                engineVersion: st ? st.engineVersion : null,
                v6: st ? st.v6Features : null,
                saTotal: st && st.selfVerification && st.selfVerification.selfAudit ? st.selfVerification.selfAudit.total : -1,
                saFailed: st && st.selfVerification && st.selfVerification.selfAudit ? st.selfVerification.selfAudit.failed : -1
              };
            }""")
            check('%s-A1 selfAudit 15/15 PASS' % tag, a['total'] == 15 and a['passed'] == 15 and a['failed'] == 0, a['bad'])
            check('%s-A2 selfAudit ⑭⑮ 포함' % tag,
                  ('si-reallocation-consistency' in a['ids']) and ('debate-sv-repair' in a['ids']), a['ids'][-3:])
            check('%s-A3 engineVersion 2026.12.19-si-v6' % tag, a['engineVersion'] == '2026.12.19-si-v6', a['engineVersion'])
            check('%s-A4 v6Features 6종' % tag,
                  a['v6'] == ['chronic-first-reallocation-order', 'deadline-urgency-tier', 'ripple-affected-count', 'cross-channel-429-sync', 'batch-self-ai-recall-guard', 'self-audit-15-checks'], a['v6'])
            check('%s-A5 status().selfAudit 15/0' % tag, a['saTotal'] == 15 and a['saFailed'] == 0, [a['saTotal'], a['saFailed']])

            # B. diagnose — 기본 스냅샷 + 패치 문서 probe 스냅샷
            b = await pg.evaluate("""() => {
              var sh = window.jisuQuotaShield;
              var live = sh.diagnose();
              var probeSnap = {
                totals: { total: 10, done: 3, working: 1, carried: 2, pending: 4, remaining: 7 },
                zones: [
                  { key: 'outbound', label: '출고', total: 4, done: 1, working: 0, pending: 1, carried: 2, items: [{ text: 'L1 18 TON', status: '이월', urgent: true, carryCount: 2 }] },
                  { key: 'inbound', label: '입고', total: 3, done: 1, working: 1, pending: 1, carried: 0, items: [{ text: '사각박스 640 EA', status: '대기' }] },
                  { key: 'environment', label: '환경', total: 1, done: 1, working: 0, pending: 0, carried: 0, items: [] },
                  { key: 'pitch', label: '피치', total: 2, done: 0, working: 0, pending: 0, carried: 0, items: [] }
                ]
              };
              var probe = sh.diagnose(probeSnap);
              function pick(d){
                return {
                  deadlineProb: d.deadlineProb, deadlineUrgency: d.deadlineUrgency, etaCloseKst: d.etaCloseKst,
                  rippleAffectedCount: d.rippleAffectedCount,
                  topKey: d.top3 && d.top3[0] ? d.top3[0].key : null,
                  reallocTo: d.reallocation ? d.reallocation.to : null,
                  reallocToKey: d.reallocation ? d.reallocation.toKey : null,
                  reallocFrom: d.reallocation ? d.reallocation.from : null,
                  reallocFromKeys: d.reallocation ? d.reallocation.fromKeys : null,
                  gainPct: d.reallocation ? d.reallocation.gainPct : null,
                  consensusScore: d.council ? d.council.consensusScore : null
                };
              }
              return { live: pick(live), probe: pick(probe) };
            }""")
            for key in ('live', 'probe'):
                d = b[key]
                if key == 'live' and d['topKey'] is None:
                    # 격리 브라우저에서 Firebase 가 차단되면 스냅샷이 비어 reallocation 이 null 일 수 있다 — 필드 존재만 확인
                    check('%s-B1(live) 빈 스냅샷에서도 필드 정상' % tag,
                          d['deadlineUrgency'] in ('stable', 'watch', 'critical') and isinstance(d['rippleAffectedCount'], (int, float)), d)
                    continue
                ok_match = d['reallocToKey'] is not None and d['reallocToKey'] == d['topKey']
                check('%s-B1(%s) reallocation.toKey === top3[0].key' % (tag, key), ok_match, d)
                check('%s-B2(%s) deadlineUrgency 정상' % (tag, key), d['deadlineUrgency'] in ('stable', 'watch', 'critical'), d['deadlineUrgency'])
                check('%s-B3(%s) rippleAffectedCount 숫자' % (tag, key), isinstance(d['rippleAffectedCount'], (int, float)), d['rippleAffectedCount'])
                check('%s-B4(%s) fromKeys에 toKey 미포함' % (tag, key),
                      isinstance(d['reallocFromKeys'], list) and d['reallocToKey'] not in d['reallocFromKeys'], d['reallocFromKeys'])

            shot = os.path.join(OUT, 'posco-m-si-v6-live-%s-20261219.png' % tag)
            await pg.screenshot(path=shot)
            check('%s-D1 스크린샷 저장' % tag, os.path.getsize(shot) > 10000, shot)
            await ctx.close()
        await browser.close()

    check('C1 pageerror 0', len([e for e in errors if 'pageerror' in e]) == 0, [e for e in errors if 'pageerror' in e])
    check('C2 콘솔 error 0 (차단 외부 리소스 실패 제외)', len([e for e in errors if 'console' in e]) == 0, [e for e in errors if 'console' in e])
    def host(a):
        return a['u'] if isinstance(a, dict) else a
    def method(a):
        return a['m'] if isinstance(a, dict) else 'GET'
    dbpush = [a for a in attempted if re.search(r'firebaseio\.com|firebasedatabase\.app|ntfy\.sh|/api/push', host(a), re.I)]
    writes = [a for a in dbpush if method(a).upper() not in ('GET', 'HEAD')]
    check('C3 운영 DB 쓰기·푸시·ntfy 발신 0 (차단 전 시도 기준)', len(writes) == 0, writes[:5])
    check('C3b 운영 DB 로 나간 요청은 전부 읽기(GET)뿐 — 쓰기 메서드 0', all(method(a).upper() in ('GET', 'HEAD') for a in dbpush),
          {'dbReads': len(dbpush), 'methods': sorted(set(method(a) for a in dbpush))})
    cdnlib = [a for a in attempted if re.search(r'gstatic\.com/firebasejs|fonts\.googleapis', host(a), re.I)]
    weather = [a for a in attempted if re.search(r'met\.no|wttr\.in', host(a), re.I)]
    check('C4 그 밖의 외부 요청(날씨 등)도 모두 읽기(GET)', all(method(a).upper() == 'GET' for a in attempted),
          {'total': len(attempted), 'cdn': len(cdnlib), 'weather': len(weather), 'dbRead': len(dbpush)})
    total = len(RESULT); ok = len([r for r in RESULT if r['ok']])
    print('\nTOTAL %d / PASS %d / FAIL %d' % (total, ok, total - ok))
    print('blocked-resource (차단 외부) %d건, attempted %d건' % (len(blocked), len(attempted)))
    out = {'mode': 'live' if LIVE_MODE else 'local', 'url': IDX, 'total': total, 'passed': ok, 'failed': total - ok,
           'results': RESULT, 'errors': errors, 'blocked': blocked[:30], 'attempted': attempted[:40]}
    with open(os.path.join(OUT, 'posco-m-si-v6-qa-20261219%s.json' % ('-live' if LIVE_MODE else '')), 'w', encoding='utf-8') as f:
        json.dump(out, f, ensure_ascii=False, indent=1)
    sys.exit(0 if ok == total else 1)


if __name__ == '__main__':
    asyncio.run(main())
