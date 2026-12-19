# -*- coding: utf-8 -*-
"""POSCO-M 사진·특이사항 구역 버튼 앞 점 녹색 유지(st-green-dot) — 격리 Chromium 라이브 자가검증 (2026-12-19)

수뽕 님 지시 #54744: "사진도 특이사항에 포함되서 녹색깜빡이잖아 그리고 각버튼앞에 점에도 녹색불 유지되게해줘
                     완료되면 버튼은 파란색 사진도있으면 버튼앞에점은 녹색 이런식으로"

확인 항목 (PC 1440×900 · 모바일 412×915)
  A. 완료(st-done) + 사진 1장(피치): 버튼 배경은 완료 파란색(rgba(59,130,246,.62)) 그대로, 앞 점(.pulse-ring) computed background = rgb(34,197,94)
  B. 이월(st-carry) + 사진 1장(포장): 버튼 배경은 이월 핑크(rgba(236,72,153,.6)) 그대로, 앞 점 = rgb(34,197,94)
  C. 미확인 특이사항만 있는 구역(입고): 앞 점 = rgb(34,197,94), 특이사항 확인(ack) 후 즉시 해제
  D. 사진·특이사항 없는 구역: 완료(출고)=파란 점 rgb(56,189,248) · 작업중(생산A)=회색 점 rgb(142,160,182) (녹색 아님)
  E. 10초 깜빡임(st-flash-green)을 켜면 점 애니메이션은 기존 nvDotFlashGreen 이 위(녹색 유지 규칙과 공존)
  F. ::after 펄스 링 숨김(opacity 0) · pageerror 0 · 콘솔 error 0 · 운영 DB 쓰기·푸시·ntfy 발신 0 · 스크린샷
  G. 모바일 412×915 에서도 같은 점 색(#22c55e) 유지(사진 배지 스택은 기존처럼 숨김)

외부(github.io 밖) http(s) 는 전부 차단한다(운영 Firebase·푸시·ntfy·CDN 으로 나가지 않음 → firebase 미정의 = 로컬 전용).
라이브 검증은 데이터를 IndexedDB·localStorage 에만 시드한다.

  LD_LIBRARY_PATH=/workspace/tmp/libs python3 work/zone_dot_green_keep_qa_20261219.py --live
"""
import asyncio, json, os, re, sys, datetime
from zoneinfo import ZoneInfo
from playwright.async_api import async_playwright

ROOT = '/workspace/repos/POSCO-M'
IDX_LOCAL = 'file://' + ROOT + '/JISU/index.html'
IDX_LIVE = 'https://coarfamily-cyber.github.io/POSCO-M/JISU/'
LIVE_MODE = '--live' in sys.argv
IDX = IDX_LIVE if LIVE_MODE else IDX_LOCAL
OUT = '/workspace/downloads'
os.makedirs(OUT, exist_ok=True)
RESULT = []

now_kst = datetime.datetime.now(ZoneInfo('Asia/Seoul'))
TODAY = now_kst.strftime('%Y-%m-%d')
YDAY = (now_kst - datetime.timedelta(days=1)).strftime('%Y-%m-%d')
MD = now_kst.strftime('%m').lstrip('0') + '. ' + now_kst.strftime('%d').lstrip('0') + '.'
NOW = MD + ' ' + now_kst.strftime('%H:%M')


def check(name, ok, detail=''):
    RESULT.append({'name': name, 'ok': bool(ok), 'detail': str(detail)[:600]})
    print(('OK   ' if ok else 'FAIL ') + name + ((' — ' + str(detail)[:300]) if detail else ''))


SEED_ITEMS = [
    {'id': 'qa-p1', 'target': 'pitch', 'kind': 'instruction', 'text': '피치 5 TON', 'at': NOW, 'day': TODAY, 'completed': True, 'completedAt': NOW},
    {'id': 'qa-c1', 'target': 'packaging', 'kind': 'instruction', 'text': '포장 C3B 2 LOT', 'at': NOW, 'day': TODAY,
     'carryCount': 1, 'carryFrom': 'qa-src-c1', 'origDay': YDAY},
    {'id': 'qa-w1', 'target': 'production-a', 'kind': 'instruction', 'text': 'A라인 75 TON', 'at': NOW, 'day': TODAY,
     'working': True, 'startedAt': NOW},
    {'id': 'qa-x1', 'target': 'outbound', 'kind': 'instruction', 'text': '출고 20 TON', 'at': NOW, 'day': TODAY,
     'completed': True, 'completedAt': NOW},
]
SEED_MEMOS = [
    {'id': 'qa-m1', 'target': 'inbound:HH', 'tag': 'issue', 'text': '입고 특이사항(미확인)', 'at': NOW, 'day': TODAY},
]

INIT_JS = """
try {
  localStorage.setItem('jisu-admin-session-v1', JSON.stringify({role:'dev', id:'7777', sid:'qa-dotgreen-20261219', device:'desktop', at:Date.now()}));
  localStorage.setItem('jisu-user', '김지수');
  var d = new Date(Date.now() + 9*3600000);
  var y = d.getUTCFullYear(), m = String(d.getUTCMonth()+1).padStart(2,'0'), da = String(d.getUTCDate()).padStart(2,'0'), hh = d.getUTCHours();
  if (hh >= 8) sessionStorage.setItem('jisu-auto-excel-asked', y+'-'+m+'-'+da+(hh>=18?'-pm':'-am'));
  localStorage.setItem('jisu-commands-v1', JSON.stringify(__ITEMS__));
  localStorage.setItem('jisu-memos-v1', JSON.stringify(__MEMOS__));
} catch(e) {}
""".replace('__ITEMS__', json.dumps(SEED_ITEMS, ensure_ascii=False)).replace('__MEMOS__', json.dumps(SEED_MEMOS, ensure_ascii=False))

PUT_PHOTO_JS = """(zones) => new Promise((res, rej) => {
  const r = indexedDB.open('jisu-zone-photos-v1', 1);
  r.onupgradeneeded = () => { if (!r.result.objectStoreNames.contains('photos')) r.result.createObjectStore('photos', {keyPath:'id'}); };
  r.onsuccess = () => { try {
    const db = r.result, t = db.transaction('photos', 'readwrite'), st = t.objectStore('photos');
    zones.forEach(z => st.put({id: 'qa-photo-' + z, zone: z, data: 'data:image/jpeg;base64,QUFB', ts: Date.now()}));
    t.oncomplete = () => { db.close(); res(1); };
    t.onerror = () => rej(String(t.error));
  } catch (e) { rej(String(e)); } };
  r.onerror = () => rej(String(r.error));
})"""

MEASURE_JS = """() => {
  const out = {};
  const zones = ['pitch', 'packaging', 'inbound', 'outbound', 'production-a', 'production-b'];
  zones.forEach(z => {
    const b = document.querySelector('#mapStage [data-toggle-zone="' + z + '"]');
    if (!b) { out[z] = null; return; }
    const dot = b.querySelector('.pulse-ring');
    const cs = dot ? getComputedStyle(dot) : null;
    const after = dot ? getComputedStyle(dot, '::after') : null;
    const bcs = getComputedStyle(b);
    out[z] = {
      cls: b.className,
      hasGreenDot: b.classList.contains('st-green-dot'),
      hasFlash: b.classList.contains('st-flash-green'),
      btnBg: bcs.backgroundColor,
      dotBg: cs ? cs.backgroundColor : null,
      dotShadow: cs ? cs.boxShadow : null,
      dotAnim: cs ? cs.animationName : null,
      afterOpacity: after ? after.opacity : null,
      afterAnim: after ? after.animationName : null
    };
  });
  out.greenZones = [...document.querySelectorAll('#mapStage .hotspot-pill[data-toggle-zone].st-green-dot')].map(e => e.getAttribute('data-toggle-zone')).sort();
  out.allZones = document.querySelectorAll('#mapStage .hotspot-pill[data-toggle-zone]').length;
  out.badgeHidden = (() => { const b = document.querySelector('#mapStage [data-toggle-zone="pitch"] .jisu-zone-photo-stack'); return b ? getComputedStyle(b).display : 'none(node)'; })();
  return out;
}"""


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
            await pg.goto(IDX + ('?qa=dotgreen' if LIVE_MODE else ''), wait_until='load')
            await pg.wait_for_timeout(2600)

            # 사진 시드 → 앱의 실제 배지 갱신 함수 실행 → 대기
            await pg.evaluate(PUT_PHOTO_JS, ['pitch', 'packaging'])
            await pg.evaluate("window.jisuRefreshZonePhotoBadges()")
            await pg.wait_for_timeout(1200)

            m = await pg.evaluate(MEASURE_JS)
            pz, kz, iz, oz, az, bz = (m.get('pitch') or {}), (m.get('packaging') or {}), (m.get('inbound') or {}), \
                                     (m.get('outbound') or {}), (m.get('production-a') or {}), (m.get('production-b') or {})

            check('%s-A1 피치(st-done)+사진 → 버튼은 완료 파란색 유지' % tag,
                  pz.get('hasGreenDot') and 'st-done' in (pz.get('cls') or '') and pz.get('btnBg') == 'rgba(59, 130, 246, 0.62)',
                  {'cls': pz.get('cls'), 'bg': pz.get('btnBg')})
            check('%s-A2 피치 앞 점 = 녹색 rgb(34,197,94) · ::after 링 숨김' % tag,
                  pz.get('dotBg') == 'rgb(34, 197, 94)' and pz.get('afterOpacity') == '0',
                  {'dotBg': pz.get('dotBg'), 'afterOpacity': pz.get('afterOpacity'), 'shadow': pz.get('dotShadow')})
            check('%s-B1 포장(st-carry)+사진 → 버튼은 이월 핑크 유지' % tag,
                  kz.get('hasGreenDot') and 'st-carry' in (kz.get('cls') or '') and kz.get('btnBg') == 'rgba(236, 72, 153, 0.6)',
                  {'cls': kz.get('cls'), 'bg': kz.get('btnBg')})
            check('%s-B2 포장 앞 점 = 녹색 rgb(34,197,94)' % tag,
                  kz.get('dotBg') == 'rgb(34, 197, 94)', {'dotBg': kz.get('dotBg')})
            check('%s-C1 입고(미확인 특이사항 inbound:HH) 앞 점 = 녹색 rgb(34,197,94)' % tag,
                  iz.get('hasGreenDot') and iz.get('dotBg') == 'rgb(34, 197, 94)', {'cls': iz.get('cls'), 'dotBg': iz.get('dotBg')})
            check('%s-D1 출고(완료·사진/특이사항 없음) → 녹색 아님(파란 점 rgb(56,189,248))' % tag,
                  (not oz.get('hasGreenDot')) and oz.get('dotBg') == 'rgb(56, 189, 248)', {'dotBg': oz.get('dotBg')})
            check('%s-D2 생산A(작업중·사진/특이사항 없음) → 회색 점 rgb(142,160,182)' % tag,
                  (not az.get('hasGreenDot')) and az.get('dotBg') == 'rgb(142, 160, 182)', {'dotBg': az.get('dotBg')})
            check('%s-D3 생산B(작업 없음) → 녹색 아님' % tag,
                  (not bz.get('hasGreenDot')) and bz.get('dotBg') != 'rgb(34, 197, 94)', {'dotBg': bz.get('dotBg')})
            check('%s-E1 녹색 점 구역 = 피치·포장·입고 3곳' % tag,
                  m.get('greenZones') == ['inbound', 'packaging', 'pitch'], m.get('greenZones'))

            # E. 10초 깜빡임(st-flash-green) 공존 — 켜면 기존 깜빡임 애니메이션이 위
            flash = await pg.evaluate("""() => {
              const b = document.querySelector('#mapStage [data-toggle-zone="pitch"]');
              b.classList.add('st-flash-green');
              const cs = getComputedStyle(b.querySelector('.pulse-ring'));
              const out = { anim: cs.animationName, dotBg: cs.backgroundColor };
              b.classList.remove('st-flash-green');
              return out;
            }""")
            check('%s-E2 st-flash-green 동안 점 애니메이션 = 주기녹색 깜빡임 nvDotFlashGreen(기존 그대로)' % tag,
                  flash.get('anim') == 'nvDotFlashGreen', flash)

            if tag == 'pc':
                check('%s-G1 PC 사진 배지 스택은 보임(display != none)' % tag, m.get('badgeHidden') not in ('none', 'none(node)'), m.get('badgeHidden'))
            else:
                check('%s-G1 모바일 412 에서도 사진 배지 스택은 기존처럼 숨김(미표시)' % tag, m.get('badgeHidden') in ('none', 'none(node)'), m.get('badgeHidden'))

            # 증적 스크린샷 — 입고(미확인 특이사항) 녹색 점도 남아 있는 ack 전 상태
            shot = os.path.join(OUT, 'posco-m-zone-dot-green-%s-20261219.png' % tag)
            await pg.screenshot(path=shot)
            check('%s-F1 스크린샷 저장' % tag, os.path.getsize(shot) > 10000, shot)

            # C. 입고 특이사항 확인(ack) → 즉시 녹색 점 해제 (사진 0장)
            await pg.evaluate("""() => {
              const a = JSON.parse(localStorage.getItem('jisu-memos-v1') || '[]');
              a.forEach(x => { if (x.id === 'qa-m1') { x.ack = true; x.ackAt = '20:30'; } });
              localStorage.setItem('jisu-memos-v1', JSON.stringify(a));
              if (window.jisuStateRefresh) window.jisuStateRefresh();
            }""")
            await pg.wait_for_timeout(250)
            after_ack = await pg.evaluate(MEASURE_JS)
            ia = after_ack.get('inbound') or {}
            check('%s-C2 입고 특이사항 확인(ack) → 녹색 점 즉시 해제' % tag,
                  (not ia.get('hasGreenDot')) and after_ack.get('greenZones') == ['packaging', 'pitch'],
                  {'cls': ia.get('cls'), 'green': after_ack.get('greenZones')})
            await ctx.close()
        await browser.close()

    check('F2 pageerror 0', len([e for e in errors if 'pageerror' in e]) == 0, [e for e in errors if 'pageerror' in e])
    check('F3 콘솔 error 0 (차단 외부 리소스 실패 제외)', len([e for e in errors if 'console' in e]) == 0, [e for e in errors if 'console' in e])

    def host(a):
        return a['u'] if isinstance(a, dict) else a

    def method(a):
        return a['m'] if isinstance(a, dict) else 'GET'

    dbpush = [a for a in attempted if re.search(r'firebaseio\.com|firebasedatabase\.app|ntfy\.sh|/api/push', host(a), re.I)]
    writes = [a for a in dbpush if method(a).upper() not in ('GET', 'HEAD')]
    check('F4 운영 DB 쓰기·푸시·ntfy 발신 0 (차단 전 시도 기준)', len(writes) == 0, writes[:5])
    check('F5 그 밖의 외부 요청도 모두 읽기(GET)', all(method(a).upper() in ('GET', 'HEAD') for a in attempted),
          {'total': len(attempted), 'dbRead': len(dbpush), 'methods': sorted(set(method(a) for a in attempted))})
    total = len(RESULT)
    ok = len([r for r in RESULT if r['ok']])
    print('\nTOTAL %d / PASS %d / FAIL %d' % (total, ok, total - ok))
    print('blocked-resource (차단 외부) %d건, attempted %d건' % (len(blocked), len(attempted)))
    out = {'mode': 'live' if LIVE_MODE else 'local', 'url': IDX, 'total': total, 'passed': ok, 'failed': total - ok,
           'results': RESULT, 'errors': errors, 'blocked': blocked[:30], 'attempted': attempted[:40]}
    with open(os.path.join(OUT, 'posco-m-zone-dot-green-qa-20261219%s.json' % ('-live' if LIVE_MODE else '')), 'w', encoding='utf-8') as f:
        json.dump(out, f, ensure_ascii=False, indent=1)
    sys.exit(0 if ok == total else 1)


if __name__ == '__main__':
    asyncio.run(main())
