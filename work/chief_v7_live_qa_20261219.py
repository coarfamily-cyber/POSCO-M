# -*- coding: utf-8 -*-
"""POSCO-M 비서실장·일괄처리·자기개선 V7 + 일괄파서 개선 6곳 — 격리 Chromium 라이브 자가검증 (2026-12-19)

확인 항목 (PC 1440×900 · 모바일 412×915)
  A. selfAudit() 15/15 · selfAuditV7() 3/3 · status().v7Upgrade '2026.12.19-si-v7' · engineVersion '2026.12.19-si-v6'
  B. V7 5대 기능 실제 동작 (longest-match/undo/removeRule · 비서실장 자가학습 2차 폴백 · 일괄 준중복 제거+품질통계 · 자가진단 · 모듈연동 자기개선 현황)
  C. 일괄파서 개선 6곳 실제 parse() 반영 (SECTION_TAIL · outbound:L1 · production- 접두어 · 교대 분할 · 날짜헤더 trailing 섹션 · tagRel)
  D. f9e5cd2 모바일 가로·터치 사진 배지 1.5배(36×33) CSS 유지 (PC 48×44)
  E. pageerror 0 · 콘솔 error 0 · 운영 DB 쓰기·푸시·ntfy 발신 0 · 스크린샷

github.io 밖 http(s) 는 전부 차단한다(운영 Firebase·푸시·ntfy·CDN 로 나가지 않음).

  LD_LIBRARY_PATH=/workspace/tmp/libs python3 work/chief_v7_live_qa_20261219.py --live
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
  localStorage.setItem('jisu-admin-session-v1', JSON.stringify({role:'dev', id:'7777', sid:'qa-v7-20261219', device:'desktop', at:Date.now()}));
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
            await pg.goto(IDX + ('?qa=v7' if LIVE_MODE else ''), wait_until='load')
            await pg.wait_for_timeout(3200)

            # A · B · C — V7 자가진단 + 기능 + 파서
            r = await pg.evaluate("""() => {
              var sh = window.jisuQuotaShield, si = window.jisuSelfImprove, api = window.jisuBatchApi;
              var out = {};
              var a6 = sh && sh.selfAudit ? sh.selfAudit() : null;
              var v7 = sh && sh.selfAuditV7 ? sh.selfAuditV7() : null;
              var st = sh && sh.status ? sh.status() : null;
              out.a6 = a6 ? { total: a6.total, passed: a6.passed, failed: a6.failed, bad: (a6.checks || []).filter(function(c){ return !c.ok; }) } : null;
              out.v7 = v7 ? { version: v7.version, total: v7.total, passed: v7.passed, failed: v7.failed, ids: (v7.checks || []).map(function(c){ return c.id; }), bad: (v7.checks || []).filter(function(c){ return !c.ok; }) } : null;
              out.st = st ? { engineVersion: st.engineVersion, v7Upgrade: st.v7Upgrade, v7Features: st.v7Features, v6Features: st.v6Features } : null;

              var rawKey = si ? si.key : 'jisu-self-improve-v1';
              var rawBefore = localStorage.getItem(rawKey);

              // B1. longest-match · undoLastCorrection · removeRule
              try {
                si.reset();
                si.recordCorrection('사각박스 5 EA', 'inbound', 'outbound');
                si.recordCorrection('박스 5 EA', 'inbound', 'pitch');
                var mLong = si.matchZone('사각박스 12 EA');
                var mShort = si.matchZone('박스 7 EA');
                var u = si.undoLastCorrection();
                var mAfterUndo = si.matchZone('박스 7 EA');
                var rm = si.removeRule('사각박스');
                var mAfterRemove = si.matchZone('사각박스 12 EA');
                out.b1 = { mLong: mLong, mShort: mShort, undoOk: !!(u && u.ok), mAfterUndo: mAfterUndo, rmOk: !!(rm && rm.ok), mAfterRemove: mAfterRemove };
              } catch (e) { out.b1 = { err: String(e) }; }

              // B2. verifyAndRepairChief 자가학습 2차 폴백
              try {
                si.reset();
                si.recordCorrection('특수필터교체 2 EA', 'outbound', 'environment');
                var fixed = sh.verifyAndRepairChief({ reply: '환경 구역으로 등록합니다.', actions: [{ type: 'add_work', target: 'unknown_zone', text: '특수필터교체 3 EA', day: '2026-12-19' }] }, '특수필터교체 등록', { zones: {} }, 'qa-v7');
                out.b2 = { target: fixed && fixed.actions && fixed.actions[0] ? fixed.actions[0].target : null, repairs: (fixed && fixed._verification && fixed._verification.repairs) || [] };
              } catch (e) { out.b2 = { err: String(e) }; }

              // B3. verifyAndRepairBatch 준중복 제거 + 품질통계 누적
              try {
                si.reset();
                var before = si.load().batchQualityStats || { runs: 0, dupesRemovedTotal: 0, nearDupesRemovedTotal: 0 };
                var kst = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Seoul', year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date());
                var br = sh.verifyAndRepairBatch([
                  { date: kst, target: 'outbound:L1', kind: 'instruction', text: '출고 L1 18 TON' },
                  { date: kst, target: 'outbound:L1', kind: 'instruction', text: '출고 L1 18TON' }
                ], '출고 L1 18 TON', 'qa-v7');
                var after = si.load().batchQualityStats;
                out.b3 = { items: br && br.items ? br.items.length : -1, removedNearDupes: br && br.verification ? br.verification.removedNearDupes : -1,
                           runsBefore: before.runs || 0, runsAfter: after ? after.runs : -1, nearBefore: before.nearDupesRemovedTotal || 0, nearAfter: after ? after.nearDupesRemovedTotal : -1,
                           avgScore: after ? after.avgScore : null };
              } catch (e) { out.b3 = { err: String(e) }; }

              // B5. buildChiefModuleSync 자기개선 현황
              try {
                localStorage.setItem(rawKey, JSON.stringify({
                  learnedZoneRules: [{ key: '사각박스', target: 'outbound', weight: 2, count: 2, updatedAt: Date.now() }, { key: '특수필터', target: 'environment', weight: 1, count: 1, updatedAt: Date.now() }],
                  failures: [{ stage: 'debate', type: 'auth', at: new Date(Date.now() - 3600000).toISOString() }, { stage: 'ocr', type: 'timeout', at: new Date(Date.now() - 3 * 86400000).toISOString() }],
                  batchQualityStats: { runs: 3, avgScore: 94, scoreSum: 282, lastAt: new Date().toISOString() }
                }));
                var day = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Seoul', year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date());
                var ms = window.jisuChiefModuleSync ? window.jisuChiefModuleSync({ day: day }) : null;
                out.b5 = { line: ms ? (ms.lines || []).filter(function(l){ return /^- 자기개선 현황:/.test(l); })[0] || null : null, selfImprove: ms ? ms.selfImprove : null, hasFn: typeof window.jisuChiefModuleSync === 'function' };
              } catch (e) { out.b5 = { err: String(e) }; }

              // 원상 복구
              try { if (rawBefore == null) localStorage.removeItem(rawKey); else localStorage.setItem(rawKey, rawBefore); } catch (e) {}

              // C. 파서 개선 6곳
              try {
                function P(t, d) {
                  var g = api.parse(t, d) || [];
                  return g.map(function(x){ return { date: x.date, items: (x.items || []).map(function(i){ return { t: i.target, k: i.kind, x: i.text }; }) }; });
                }
                var tmr = new Date(Date.now() + 9 * 3600000 + 86400000).toISOString().slice(0, 10);
                var md = (+tmr.slice(5, 7)) + '/' + (+tmr.slice(8, 10));
                out.c = {
                  sec1: api.sectionTarget('금일 출고 일정표'), sec2: api.sectionTarget('출고 배차표'), sec3: api.sectionTarget('입고 작업표'),
                  l1a: P('출고 2공장 L1 18 TON'), l1b: P('출고 HH · L1 18 TON'),
                  pr1: P('생산A 호기 5호기 점검'), pr2: P('생산A 라인 3호기 점검'), pr3: P('생산A LINE 2호기 점검'),
                  conj1: P('출고 18t 오후 HH 30톤'), conj2: P('입고 5롯트 오전 C3B 2건'),
                  dh: P(md + ' (토) 세종 2공장 오전 출고 일정표\\n집진기 점검'), dhDate: tmr,
                  tag1: P('공지: 내일 14시 안전교육'), tag2: P('[특이사항] 모레 피치 점검'), tagTmr: new Date(Date.now() + 9 * 3600000 + 86400000).toISOString().slice(0, 10), tagD2: new Date(Date.now() + 9 * 3600000 + 2 * 86400000).toISOString().slice(0, 10)
                };
              } catch (e) { out.c = { err: String(e) }; }

              // D. 사진 배지 CSS 실제 계산값 (모바일 1.5배 / PC 2배)
              try {
                var host = document.createElement('div');
                host.style.position = 'fixed'; host.style.left = '-9999px'; host.style.top = '0';
                host.innerHTML = '<div class="jisu-zone-photo-stack"><div class="jisu-zps-card"></div></div>';
                document.body.appendChild(host);
                var card = host.querySelector('.jisu-zps-card');
                var cs = getComputedStyle(card);
                out.d = { width: cs.width, height: cs.height };
                host.remove();
              } catch (e) { out.d = { err: String(e) }; }
              return out;
            }""")

            a6, v7, st, b1, b2, b3, b5, c, d = r.get('a6') or {}, r.get('v7') or {}, r.get('st') or {}, r.get('b1') or {}, r.get('b2') or {}, r.get('b3') or {}, r.get('b5') or {}, r.get('c') or {}, r.get('d') or {}
            check('%s-A1 selfAudit 15/15 PASS' % tag, a6.get('total') == 15 and a6.get('passed') == 15 and a6.get('failed') == 0, a6.get('bad'))
            check('%s-A2 selfAuditV7 3/3 · version 2026.12.19-si-v7' % tag, v7.get('version') == '2026.12.19-si-v7' and v7.get('total') == 3 and v7.get('passed') == 3 and v7.get('failed') == 0, v7)
            check('%s-A3 selfAuditV7 ids 3종' % tag, v7.get('ids') == ['v7-si-longest-match-and-undo', 'v7-batch-near-dupe-dedup', 'v7-chief-si-zone-bridge'], v7.get('ids'))
            check('%s-A4 status v7Upgrade 2026.12.19-si-v7 · v7Features 5종 · engineVersion si-v6 유지' % tag,
                  st.get('v7Upgrade') == '2026.12.19-si-v7' and st.get('v7Features') == ['si-longest-match-and-undo', 'batch-near-dupe-dedup', 'chief-si-zone-bridge', 'chief-module-sync-self-improve', 'batch-quality-telemetry'] and st.get('engineVersion') == '2026.12.19-si-v6', st)

            check('%s-B1 longest-match(사각박스→outbound · 박스→pitch) + undo + removeRule' % tag,
                  b1.get('mLong') == 'outbound' and b1.get('mShort') == 'pitch' and b1.get('undoOk') and b1.get('mAfterUndo') == '' and b1.get('rmOk') and b1.get('mAfterRemove') == '', b1)
            check('%s-B2 verifyAndRepairChief 자가학습 구역 2차 폴백(unknown_zone→environment)' % tag,
                  b2.get('target') == 'environment' and any('자가학습 규칙 구역 보정' in x for x in (b2.get('repairs') or [])), b2)
            check('%s-B3 verifyAndRepairBatch 준중복 제거(items=1 · removedNearDupes>=1) + batchQualityStats 누적' % tag,
                  b3.get('items') == 1 and (b3.get('removedNearDupes') or 0) >= 1 and b3.get('runsAfter') == (b3.get('runsBefore') or 0) + 1 and b3.get('nearAfter') == (b3.get('nearBefore') or 0) + 1, b3)
            check('%s-B5 buildChiefModuleSync 자기개선 현황 1줄·selfImprove 요약' % tag,
                  b5.get('hasFn') and b5.get('line') == '- 자기개선 현황: 학습 규칙 2건 · 일괄검증 평균 94점(3회) · 최근 24h AI/OCR 실패 1건' and b5.get('selfImprove') == {'rules': 2, 'recentFailures24h': 1, 'batchAvgScore': 94}, b5)

            # C 파서
            c_l1a = (c.get('l1a') or [{}])[0].get('items', [{}])[0] if c.get('l1a') else {}
            c_l1b = (c.get('l1b') or [{}])[0].get('items', [{}])[0] if c.get('l1b') else {}
            c_pr1 = (c.get('pr1') or [{}])[0].get('items', [{}])[0] if c.get('pr1') else {}
            c_pr2 = (c.get('pr2') or [{}])[0].get('items', [{}])[0] if c.get('pr2') else {}
            c_pr3 = (c.get('pr3') or [{}])[0].get('items', [{}])[0] if c.get('pr3') else {}
            c_dh = (c.get('dh') or [{}])[0]
            c_dh_item = (c_dh.get('items') or [{}])[0]
            c_t1 = (c.get('tag1') or [{}])[0]
            c_t2 = (c.get('tag2') or [{}])[0]
            check('%s-C1 SECTION_TAIL 일정표·배차표·작업표' % tag, c.get('sec1') == 'outbound' and c.get('sec2') == 'outbound' and c.get('sec3') == 'inbound', [c.get('sec1'), c.get('sec2'), c.get('sec3')])
            check('%s-C2 outbound:L1 구분자 확장' % tag, c_l1a.get('t') == 'outbound:L1' and c_l1a.get('x') == 'L1 18 TON' and c_l1b.get('t') == 'outbound:L1', [c_l1a, c_l1b])
            check('%s-C3 production- 접두어 제거' % tag, c_pr1.get('t') == 'production-a' and c_pr1.get('x') == '5호기 점검' and c_pr2.get('x') == '3호기 점검' and c_pr3.get('x') == '2호기 점검', [c_pr1, c_pr2, c_pr3])
            check('%s-C4 교대 분할 확장(t·롯트·HH·C3B)' % tag,
                  len((c.get('conj1') or [{}])[0].get('items', []) or []) >= 2 and len((c.get('conj2') or [{}])[0].get('items', []) or []) >= 2, [c.get('conj1'), c.get('conj2')])
            check('%s-C5 날짜 헤더 trailing 섹션 제목 → 뒤 줄 outbound' % tag,
                  c_dh.get('date') == c.get('dhDate') and len(c_dh.get('items') or []) == 1 and c_dh_item.get('t') == 'outbound' and c_dh_item.get('x') == '집진기 점검', c_dh)
            c_t1_item = (c_t1.get('items') or [{}])[0]
            c_t2_item = (c_t2.get('items') or [{}])[0]
            check('%s-C6 tagRel 상대 날짜 머리말(공지 내일 → 내일 · [특이사항] 모레 → 모레)' % tag,
                  c_t1.get('date') == c.get('tagTmr') and c_t1_item.get('k') == 'notice' and c_t1_item.get('x') == '14시 안전교육' and c_t2.get('date') == c.get('tagD2') and c_t2_item.get('t') == 'pitch' and c_t2_item.get('k') == 'memo' and c_t2_item.get('x') == '점검',
                  [c_t1, c_t2])

            if tag == 'pc':
                check('%s-D1 PC 사진 배지 2배(48×44)' % tag, d.get('width') == '48px' and d.get('height') == '44px', d)
            else:
                check('%s-D1 모바일 가로·터치 사진 배지 1.5배(36×33) CSS 유지' % tag, d.get('width') == '36px' and d.get('height') == '33px', d)

            shot = os.path.join(OUT, 'posco-m-v7-live-%s-20261219.png' % tag)
            await pg.screenshot(path=shot)
            check('%s-E1 스크린샷 저장' % tag, os.path.getsize(shot) > 10000, shot)
            await ctx.close()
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
    with open(os.path.join(OUT, 'posco-m-v7-qa-20261219%s.json' % ('-live' if LIVE_MODE else '')), 'w', encoding='utf-8') as f:
        json.dump(out, f, ensure_ascii=False, indent=1)
    sys.exit(0 if ok == total else 1)


if __name__ == '__main__':
    asyncio.run(main())
