# -*- coding: utf-8 -*-
"""POSCO-M 비서실장·통화 알림 구역 사진 안내 — 격리 Chromium 자가검증 (2026-12-19)

확인 항목 (PC 1440×900 · 모바일 412×915)
  A. 가짜 사진 메타(localStorage jisu-photo-meta-v1) 주입 → buildChiefContextSnapshot().photos 집계
  B. snapshotBrief(전체·스마트) · localAnswer('사진 확인해봐') · greeting() 에 구역 사진 안내
  C. 라이트박스 확인(markSeenById) 시 미확인 감소 · 메타 저장소에 base64 없음
  D. selfAudit 15/15 PASS(기존 기능 무손상) · pageerror 0 · 콘솔 error 0
  E. 운영 DB 쓰기·푸시·ntfy 발신 0 (github.io 밖 http(s) 전부 차단, 차단 전 시도 기준)
  F. 스크린샷 증적

  LD_LIBRARY_PATH=/workspace/tmp/libs python3 work/chief_photo_guide_qa_20261219.py [--live]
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


INIT_JS = r"""
try {
  localStorage.setItem('jisu-admin-session-v1', JSON.stringify({role:'dev', id:'7777', sid:'qa-photo-guide-20261219', device:'desktop', at:Date.now()}));
  localStorage.setItem('jisu-user', '김지수');
  var d = new Date(Date.now() + 9*3600000);
  var y = d.getUTCFullYear(), m = String(d.getUTCMonth()+1).padStart(2,'0'), da = String(d.getUTCDate()).padStart(2,'0'), hh = d.getUTCHours();
  if (hh >= 8) sessionStorage.setItem('jisu-auto-excel-asked', y+'-'+m+'-'+da+(hh>=18?'-pm':'-am'));
  var day = y + '-' + m + '-' + da;
  var md = m + '. ' + da + '. ';
  localStorage.setItem('jisu-commands-v1', JSON.stringify([
    {id:'q1',target:'outbound',kind:'instruction',text:'출고 L1 18 TON',at:md+'08:00',day:day},
    {id:'q2',target:'inbound',kind:'instruction',text:'입고 사각박스 640 EA',at:md+'08:10',day:day}
  ]));
  var now = Date.now();
  localStorage.setItem('jisu-photo-meta-v1', JSON.stringify({ v:1, day:day, photos:[
    {id:'zn-a', zone:'inbound', day:day, at:md+'12:34', ts:now-600000},
    {id:'zn-b', zone:'inbound', day:day, at:md+'12:40', ts:now-300000},
    {id:'zn-c', zone:'packaging-d', day:day, at:md+'12:50', ts:now-60000}
  ]}));
  localStorage.setItem('jisu-photo-seen-v1', JSON.stringify({ v:1, seen:{ ['inbound:zn-a']: now } }));
  /* 글 없이 사진만 올라온 특이사항 — 메모 텍스트 필터와 별개로 사진 집계돼야 한다 */
  localStorage.setItem('jisu-memos-v1', JSON.stringify([{id:'m-empty',target:'inbound',text:'',day:day,at:md+'13:00'}]));
} catch(e) {}
"""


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
            await pg.add_init_script(INIT_JS)
            await pg.goto(IDX + ('?qa=1' if LIVE_MODE else ''), wait_until='load')
            await pg.wait_for_timeout(3200)

            # A. 스냅샷 photos 집계
            a = await pg.evaluate("""() => {
              var snap = window.buildChiefContextSnapshot ? window.buildChiefContextSnapshot() : null;
              return snap ? { photos: snap.photos, memos: snap.memos && snap.memos.total, day: snap.day } : null;
            }""")
            check('%s-A1 스냅샷 photos 존재' % tag, bool(a and isinstance(a.get('photos'), dict)), a)
            ph = (a or {}).get('photos') or {}
            by_zone = {z['zone']: z for z in (ph.get('zones') or [])}
            check('%s-A2 사진 총 3장 · 미확인 2장' % tag, ph.get('total') == 3 and ph.get('unseen') == 2,
                  {'total': ph.get('total'), 'unseen': ph.get('unseen')})
            check('%s-A3 입고 2장(미확인 1)·포장(3동) 1장(미확인 1)' % tag,
                  (by_zone.get('inbound') or {}).get('total') == 2 and (by_zone.get('inbound') or {}).get('unseen') == 1
                  and (by_zone.get('packaging-d') or {}).get('total') == 1 and (by_zone.get('packaging-d') or {}).get('unseen') == 1
                  and (by_zone.get('inbound') or {}).get('label') == '입고'
                  and (by_zone.get('inbound') or {}).get('latestAt') == '12:40', by_zone)
            check('%s-A4 글 없는 메모는 특이사항 0건인데 사진은 집계됨' % tag, a and a.get('memos') == 0, a and a.get('memos'))

            # B. snapshotBrief · localAnswer · greeting
            b = await pg.evaluate("""() => {
              var snap = window.buildChiefContextSnapshot();
              var full = window.jisuChief.snapshotBrief(snap);
              var smart = window.jisuChief.snapshotBrief(snap, '사진 올라온 거 있어?');
              var la = window.jisuChiefTest.localAnswer(snap, '사진 확인해봐');
              window.jisuChiefTest.greeting();
              var aiEls = Array.prototype.slice.call(document.querySelectorAll('.cb-msg.ai .cb-bub'));
              var lastAi = aiEls.length ? aiEls[aiEls.length - 1].textContent : '';
              return { full: full, smart: smart, la: la, greeting: lastAi };
            }""")
            check('%s-B1 snapshotBrief 전체 — 사진 요약·안내 문구' % tag,
                  '■ 구역별 현장 사진: 총 3장 · 미확인 2장' in b['full']
                  and '입고 구역: 사진 2장 (미확인 1장' in b['full']
                  and '포장(3동) 구역: 사진 1장 (미확인 1장' in b['full']
                  and '지도 버튼에서 확인해 보세요' in b['full'],
                  b['full'][-400:])
            check('%s-B2 snapshotBrief 스마트 — 사진 섹션 포함' % tag,
                  '구역별 현장 사진' in b['smart'] and '미확인 1장' in b['smart'], b['smart'][-300:])
            check('%s-B3 localAnswer(사진 확인해봐) — 미확인·지도 버튼 안내' % tag,
                  '미확인' in b['la'] and '지도 버튼에서 확인해 보세요' in b['la'] and '포장(3동)' in b['la'], b['la'][:260])
            check('%s-B4 greeting 인사말에 📷 구역 사진 안내' % tag,
                  '📷' in b['greeting'] and '입고 구역에 사진 1장' in b['greeting'] and '지도 버튼에서 확인해 보세요' in b['greeting'],
                  b['greeting'][:300])

            # C. 확인 처리 · base64 미저장
            c = await pg.evaluate("""() => {
              window.jisuPhotoMeta.markSeenById('zn-b');
              var sum = window.jisuPhotoMeta.summary();
              window.jisuPhotoMeta.add('outbound', {id:'ob-x', day:sum.day, at:'12:99 test', data:'data:image/jpeg;base64,AAAA'});
              var raw = localStorage.getItem('jisu-photo-meta-v1') || '';
              return { unseen: sum.unseen, zones: (sum.unseenZones || []).map(function(z){ return z.zone; }),
                       hasBase64: raw.indexOf('base64') >= 0 || raw.indexOf('data:image') >= 0, rawLen: raw.length };
            }""")
            check('%s-C1 확인(markSeenById) 후 미확인 1장(포장(3동))' % tag,
                  c['unseen'] == 1 and c['zones'] == ['packaging-d'], c)
            check('%s-C2 메타 저장소에 이미지 base64 없음' % tag, not c['hasBase64'], c)

            # D. selfAudit 15/15 · 오류 0
            d = await pg.evaluate("""() => {
              var sh = window.jisuQuotaShield;
              var au = sh && sh.selfAudit ? sh.selfAudit() : null;
              return au ? { total: au.total, passed: au.passed, failed: au.failed,
                            bad: (au.checks || []).filter(function(c){ return !c.ok; }).map(function(c){ return c.id; }) } : null;
            }""")
            check('%s-D1 selfAudit 15/15 PASS' % tag, bool(d and d['total'] == 15 and d['passed'] == 15 and d['failed'] == 0), d)

            # F. 스크린샷 — 비서실장 말풍선을 열어 인사·사진 안내가 보이게
            await pg.evaluate("""() => { try { if (window.jisuChief && window.jisuChief.open) window.jisuChief.open(); } catch(_){} }""")
            await pg.wait_for_timeout(700)
            shot = os.path.join(OUT, 'posco-m-chief-photo-guide-%s-20261219%s.png' % (tag, '-live' if LIVE_MODE else ''))
            await pg.screenshot(path=shot)
            check('%s-F1 스크린샷 저장' % tag, os.path.getsize(shot) > 10000, shot)
            await ctx.close()
        await browser.close()

    check('E1 pageerror 0', len([e for e in errors if 'pageerror' in e]) == 0, [e for e in errors if 'pageerror' in e])
    check('E2 콘솔 error 0 (차단 외부 리소스 실패 제외)', len([e for e in errors if 'console' in e]) == 0, [e for e in errors if 'console' in e])

    def host(a):
        return a['u'] if isinstance(a, dict) else a

    def method(a):
        return a['m'] if isinstance(a, dict) else 'GET'

    dbpush = [a for a in attempted if re.search(r'firebaseio\.com|firebasedatabase\.app|ntfy\.sh|/api/push', host(a), re.I)]
    writes = [a for a in dbpush if method(a).upper() not in ('GET', 'HEAD')]
    check('E3 운영 DB 쓰기·푸시·ntfy 발신 0 (차단 전 시도 기준)', len(writes) == 0, writes[:5])
    check('E4 그 밖의 외부 요청(날씨 등)도 모두 읽기(GET)',
          all(method(a).upper() == 'GET' for a in attempted),
          {'total': len(attempted), 'dbRead': len(dbpush)})

    total = len(RESULT)
    ok = len([r for r in RESULT if r['ok']])
    print('\nTOTAL %d / PASS %d / FAIL %d' % (total, ok, total - ok))
    print('blocked-resource (차단 외부) %d건, attempted %d건' % (len(blocked), len(attempted)))
    out = {'mode': 'live' if LIVE_MODE else 'local', 'url': IDX, 'total': total, 'passed': ok, 'failed': total - ok,
           'results': RESULT, 'errors': errors, 'blocked': blocked[:30], 'attempted': attempted[:40]}
    with open(os.path.join(OUT, 'posco-m-chief-photo-guide-qa-20261219%s.json' % ('-live' if LIVE_MODE else '')), 'w', encoding='utf-8') as f:
        json.dump(out, f, ensure_ascii=False, indent=1)
    sys.exit(0 if ok == total else 1)


if __name__ == '__main__':
    asyncio.run(main())
