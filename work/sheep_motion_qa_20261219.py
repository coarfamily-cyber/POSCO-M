# -*- coding: utf-8 -*-
"""POSCO-M 특이사항 양 캐릭터 모션 WebP — 격리 Chromium 로컬/라이브 자가검증 (2026-12-19)

확인 항목 (PC 1440×900 · 모바일 412×915)
  A. .home-memo/.hm-char 구조·캐시버전(?v=202612191527)·width 60px·마스크 유지
  B. 일반(sheep-memo.webp) / 미확인 특이사항(fast: sheep-memo-fast.webp) 선택 로직 + naturalWidth 240
  C. 브라우저에서 애니메이션 실제 재생(캔버스 프레임 변화 > 0)
  D. 레이아웃 무손상(가로 넘침 0·카드 내부 배치) · pageerror 0 · 콘솔 error 0
  E. 운영 DB 쓰기·푸시·ntfy 0 (github.io 밖 http(s) 전부 차단)
  F. 스크린샷 증적

  LD_LIBRARY_PATH=/workspace/tmp/libs python3 work/sheep_motion_qa_20261219.py [--live]
"""
import asyncio, json, os, re, sys, threading, functools, http.server, socketserver
from playwright.async_api import async_playwright
from PIL import Image, ImageChops
import io

ROOT = '/workspace/repos/POSCO-M'
PORT = 8765
IDX_LOCAL = 'http://127.0.0.1:%d/index.html' % PORT
IDX_LIVE = 'https://coarfamily-cyber.github.io/POSCO-M/JISU/'
LIVE_MODE = '--live' in sys.argv
IDX = IDX_LIVE if LIVE_MODE else IDX_LOCAL
OUT = '/workspace/downloads'
os.makedirs(OUT, exist_ok=True)
RESULT = []
VER = '202612191527'
TAGMODE = '-live' if LIVE_MODE else ''

def check(name, ok, detail=''):
    RESULT.append({'name': name, 'ok': bool(ok), 'detail': str(detail)[:700]})
    print(('OK   ' if ok else 'FAIL ') + name + ((' — ' + str(detail)[:260]) if detail else ''))

INIT_BASE = r"""
try {
  localStorage.setItem('jisu-admin-session-v1', JSON.stringify({role:'dev', id:'7777', sid:'qa-sheep-motion-20261219', device:'desktop', at:Date.now()}));
  localStorage.setItem('jisu-user', '김지수');
  var d = new Date(Date.now() + 9*3600000);
  var y = d.getUTCFullYear(), m = String(d.getUTCMonth()+1).padStart(2,'0'), da = String(d.getUTCDate()).padStart(2,'0'), hh = d.getUTCHours();
  if (hh >= 8) sessionStorage.setItem('jisu-auto-excel-asked', y+'-'+m+'-'+da+(hh>=18?'-pm':'-am'));
  window.__day = y + '-' + m + '-' + da;
  window.__md = m + '. ' + da + '. ';
  localStorage.removeItem('jisu-memos-v1');
  if (window.__withMemos) {
    localStorage.setItem('jisu-memos-v1', JSON.stringify([
      {id:'qa_memo_1', target:'inbound', at:window.__md+' 09:10', day:window.__day, text:'(검증용) 입고 3번 도크 파렛트 적재 지연 — 확인 부탁', by:'QA', ack:false, closed:false},
      {id:'qa_memo_2', target:'outbound', at:window.__md+' 10:25', day:window.__day, text:'(검증용) 출고 L2 상차 순서 재확인 필요', by:'QA', ack:false, closed:false}
    ]));
  }
} catch(e) {}
"""

INIT_MEMOS = "window.__withMemos = true;\n" + INIT_BASE
INIT_EMPTY = "window.__withMemos = false;\n" + INIT_BASE

PROBE_JS = r"""async () => {
  const q = s => document.querySelector(s);
  const img = q('.home-memo .hm-char');
  const card = q('.home-memo');
  const out = { hasCard: !!card, hasImg: !!img };
  if (!img || !card) return out;
  const cs = getComputedStyle(img), cc = getComputedStyle(card);
  const r = img.getBoundingClientRect(), rc = card.getBoundingClientRect();
  out.srcAttr = img.getAttribute('src');
  out.currentSrc = img.currentSrc || '';
  out.complete = img.complete;
  out.naturalWidth = img.naturalWidth; out.naturalHeight = img.naturalHeight;
  out.displayW = Math.round(r.width * 100) / 100; out.displayH = Math.round(r.height * 100) / 100;
  out.mask = cs.webkitMaskImage || cs.maskImage;
  out.position = cs.position + '|' + cs.left + '|' + cs.bottom;
  out.pointerEvents = cs.pointerEvents;
  out.cardRect = { w: rc.width, h: rc.height, sw: card.scrollWidth, cw: card.clientWidth };
  out.imgHeader = q('.home-memo .hs-h') ? q('.home-memo .hs-h').textContent.trim() : '';
  out.memoCount = document.querySelectorAll('.home-memo .hm-item').length;
  out.docOverflow = document.documentElement.scrollWidth - document.documentElement.clientWidth;
  // 애니메이션 실제 재생 확인: 캔버스에 두 시점을 그려 픽셀 해시 비교
  try {
    const c = document.createElement('canvas'); c.width = 240; c.height = 163;
    const ctx = c.getContext('2d', { willReadFrequently: true });
    const snap = () => {
      ctx.clearRect(0, 0, 240, 163);
      ctx.drawImage(img, 0, 0, 240, 163);
      const d = ctx.getImageData(0, 0, 240, 163).data;
      let h = 0, nonEmpty = 0;
      for (let i = 0; i < d.length; i += 4) {
        if (d[i + 3] > 8) nonEmpty++;
        h = (h * 31 + d[i] * 3 + d[i + 1] * 5 + d[i + 2] * 7 + d[i + 3] * 11) >>> 0;
      }
      return { h, nonEmpty };
    };
    const hashes = [];
    for (let k = 0; k < 5; k++) { hashes.push(snap()); await new Promise(res => setTimeout(res, 130)); }
    out.animHashes = hashes.map(x => x.h);
    out.animDistinct = new Set(out.animHashes).size;
    out.canvasNonEmpty = hashes[0].nonEmpty;
  } catch (e) { out.animErr = String(e); }
  return out;
}"""


async def run_state(browser, tag, vw, vh, is_mobile, init_js, label, shot_path=None):
    errors, blocked, attempted = [], [], []

    async def route_handler(route):
        u = route.request.url
        if u.startswith(('file://', 'data:', 'blob:', 'http://127.0.0.1:%d/' % PORT)) or (LIVE_MODE and u.startswith('https://coarfamily-cyber.github.io/')):
            await route.continue_()
        else:
            attempted.append({'m': route.request.method, 'u': u[:220]})
            await route.abort()

    ctx = await browser.new_context(viewport={'width': vw, 'height': vh}, device_scale_factor=1,
                                    is_mobile=is_mobile, has_touch=is_mobile)
    pg = await ctx.new_page()
    pg.on('pageerror', lambda e: errors.append('pageerror: %s' % e))

    def on_console(m):
        if m.type == 'error':
            txt = m.text[:200]
            if 'Failed to load resource' in txt or 'ERR_FAILED' in txt or 'net::ERR' in txt:
                blocked.append(txt)
            elif (not LIVE_MODE) and ('CORS policy' in txt or 'Fetch API cannot load' in txt or 'Cross origin requests are only supported' in txt):
                blocked.append('file:// CORS: %s' % txt[:120])
            else:
                errors.append('console: %s' % txt)
    pg.on('console', on_console)
    await pg.route(re.compile(r'^https?://'), route_handler)
    await pg.add_init_script(init_js)
    await pg.goto(IDX + ('?qa=1' if LIVE_MODE else ''), wait_until='load')
    await pg.wait_for_timeout(2600)

    p = await pg.evaluate(PROBE_JS)
    want = '-fast' if label == 'fast' else ''
    check('%s-%s A .home-memo/.hm-char 존재' % (tag, label), p.get('hasCard') and p.get('hasImg'), p.get('hasImg'))
    check('%s-%s B1 src = sheep-memo%s.webp?v=%s' % (tag, label, want, VER),
          ('sheep-memo%s.webp?v=%s' % (want, VER)) in (p.get('srcAttr') or ''), p.get('srcAttr'))
    check('%s-%s B2 이미지 로드 완료·natural 240×163' % (tag, label),
          p.get('complete') is True and p.get('naturalWidth') == 240 and p.get('naturalHeight') == 163,
          (p.get('naturalWidth'), p.get('naturalHeight')))
    check('%s-%s A2 표시 폭 60px·비율 유지(height≈40.6)' % (tag, label),
          abs((p.get('displayW') or 0) - 60) < 0.6 and abs((p.get('displayH') or 0) - 40.75) < 0.8,
          (p.get('displayW'), p.get('displayH')))
    check('%s-%s A3 기존 마스크·위치 규칙 유지' % (tag, label),
          'linear-gradient' in (p.get('mask') or '') and (p.get('position') or '').startswith('absolute'),
          (p.get('mask') or '')[:70] + ' / ' + (p.get('position') or ''))
    # 애니메이션 실제 재생 확인: .hm-char 요소를 시간차로 캡처해 픽셀 차이 비교
    try:
        shots = []
        for _ in range(4):
            shots.append(Image.open(io.BytesIO(await pg.locator('.hm-char').screenshot())).convert('RGB'))
            await pg.wait_for_timeout(110)
        diffs = []
        for i in range(1, len(shots)):
            bbox = ImageChops.difference(shots[0], shots[i]).getbbox()
            diffs.append(0 if bbox is None else sum(1 for px in ImageChops.difference(shots[0], shots[i]).getdata() if px != (0, 0, 0)))
        anim = {'changedPxMax': max(diffs), 'perShot': diffs, 'size': shots[0].size}
    except Exception as ex:
        anim = {'err': str(ex)}
    check('%s-%s C 브라우저에서 애니메이션 실제 재생(시간차 캡처 픽셀 변화 > 0)' % (tag, label),
          (anim.get('changedPxMax') or 0) > 0 and (anim.get('size') or (0, 0))[0] >= 55,
          anim)
    check('%s-%s C2 캐릭터 픽셀 비어있지 않음(알파 콘텐츠 > 3000px)' % (tag, label),
          (p.get('canvasNonEmpty') or 0) > 3000, {'nonEmpty': p.get('canvasNonEmpty'), 'err': p.get('animErr')})
    check('%s-%s D 가로 넘침 0·카드 폭 정상' % (tag, label),
          (p.get('docOverflow') or 0) <= 0 and (p.get('cardRect') or {}).get('sw', 1) <= (p.get('cardRect') or {}).get('cw', 0) + 1,
          (p.get('docOverflow'), p.get('cardRect')))
    if label == 'fast':
        check('%s-%s E 미확인 특이사항 목록 표시(롤링 복제 제외 2건 이상)' % (tag, label), (p.get('memoCount') or 0) >= 2, p.get('memoCount'))
        check('%s-%s E2 제목 "미확인 특이사항 2"' % (tag, label), '미확인 특이사항 2' in (p.get('imgHeader') or ''), p.get('imgHeader'))
    else:
        check('%s-%s E 미확인 특이사항 0건 빈 문구 유지' % (tag, label), '미확인 특이사항 0' in (p.get('imgHeader') or ''), p.get('imgHeader'))

    if shot_path:
        await pg.screenshot(path=shot_path)
        check('%s-%s F 스크린샷 저장' % (tag, label), os.path.getsize(shot_path) > 10000, shot_path)
        # 카드 영역 확대 캡처(증적용)
        card = await pg.query_selector('.home-memo')
        if card:
            await card.screenshot(path=shot_path.replace('.png', '-card.png'))

    await ctx.close()
    return errors, blocked, attempted


class _Quiet(http.server.SimpleHTTPRequestHandler):
    def log_message(self, *a):
        pass


def start_local_server():
    if LIVE_MODE:
        return None
    handler = functools.partial(_Quiet, directory=os.path.join(ROOT, 'JISU'))
    socketserver.TCPServer.allow_reuse_address = True
    srv = socketserver.ThreadingTCPServer(('127.0.0.1', PORT), handler)
    threading.Thread(target=srv.serve_forever, daemon=True).start()
    return srv


async def main():
    srv = start_local_server()
    all_errors = []
    attempted_all = []
    async with async_playwright() as p:
        browser = await p.chromium.launch(args=['--no-sandbox'])
        for vw, vh, tag, mob in [(1440, 900, 'pc', False), (412, 915, '412', True)]:
            shot_fast = os.path.join(OUT, 'posco-m-sheep%s-%s-20261219.png' % (TAGMODE, tag)) if LIVE_MODE else os.path.join(OUT, '_local-sheep-%s-fast-20261219.png' % tag)
            e, b, a = await run_state(browser, tag, vw, vh, mob, INIT_MEMOS, 'fast', shot_fast)
            all_errors += ['%s/%s' % (tag, x) for x in e]; attempted_all += a
            shot_norm = os.path.join(OUT, 'posco-m-sheep%s-%s-normal-20261219.png' % (TAGMODE, tag)) if LIVE_MODE else os.path.join(OUT, '_local-sheep-%s-normal-20261219.png' % tag)
            e2, b2, a2 = await run_state(browser, tag, vw, vh, mob, INIT_EMPTY, 'normal', shot_norm)
            all_errors += ['%s/%s' % (tag, x) for x in e2]; attempted_all += a2
        await browser.close()

    check('G1 pageerror 0', len([e for e in all_errors if 'pageerror' in e]) == 0, [x for x in all_errors if 'pageerror' in x])
    check('G2 콘솔 error 0 (차단 외부 리소스 실패 제외)', len([e for e in all_errors if 'console' in e]) == 0, [x for x in all_errors if 'console' in x])

    def host(x): return x['u'] if isinstance(x, dict) else x
    def meth(x): return x['m'] if isinstance(x, dict) else 'GET'
    dbpush = [x for x in attempted_all if re.search(r'firebaseio\.com|firebasedatabase\.app|ntfy\.sh|/api/push', host(x), re.I)]
    writes = [x for x in dbpush if meth(x).upper() not in ('GET', 'HEAD')]
    check('G3 운영 DB 쓰기·푸시·ntfy 발신 0 (차단 전 시도 기준)', len(writes) == 0, writes[:5])
    check('G4 그 밖의 외부 요청도 모두 읽기(GET)', all(meth(x).upper() == 'GET' for x in attempted_all),
          {'total': len(attempted_all), 'dbRead': len(dbpush)})

    if srv: srv.shutdown()
    total = len(RESULT); ok = len([r for r in RESULT if r['ok']])
    print('\nTOTAL %d / PASS %d / FAIL %d' % (total, ok, total - ok))
    out = {'mode': 'live' if LIVE_MODE else 'local', 'url': IDX, 'total': total, 'passed': ok, 'failed': total - ok,
           'results': RESULT, 'errors': all_errors, 'attempted': attempted_all[:40]}
    with open(os.path.join(OUT, 'posco-m-sheep-motion-qa-20261219%s.json' % TAGMODE), 'w', encoding='utf-8') as f:
        json.dump(out, f, ensure_ascii=False, indent=1)
    sys.exit(0 if ok == total else 1)


if __name__ == '__main__':
    asyncio.run(main())
