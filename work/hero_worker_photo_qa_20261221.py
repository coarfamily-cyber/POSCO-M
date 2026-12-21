# -*- coding: utf-8 -*-
"""POSCO-M 구역 히어로 사진 ← 근무자 프로필 사진 자동 연동 — 격리 Chromium QA (2026-12-21)

확인 항목 (PC 1440×900 · 모바일 412×915 · 작업자 412×915)
  ① 관리자 PC — 구역별 대표 근무자 사진 자동 적용(소속 승인 최근, 사진 없는 사람 건너뜀, 잘못된 사진 제외)
     · 임시 패스(대근)로 들어온 작업자 사진이 소속보다 우선 → 패스 만료·사진 없음이면 소속/기본 폴백
  ② 히어로 효과 재평가 — 불투명 사진 → 폴라로이드(.is-polaroid-hero) · 투명 컷아웃 → .is-cutout
     · 헤더 자동 간격(padding-left = --inb-hero-end-x + 14px) · 제목 겹침 0 · 가로 넘침 0
  ③ 모바일 412 관리자 — 갤러리에서 수동 사진 선택 → 같은 근무자 유지 동안 수동 유지
     → 근무자 변경 시 새 근무자 사진으로 자동 전환(지문 해제) → 근무자 사진 없으면 수동 사진 폴백 → 없으면 기본
  ④ 작업자 412 — 본인이 그 구역 근무 중이면 본인 사진 우선 · 타 구역(미근무)에 본인 사진 안 샘
  ⑤ pageerror 0 · 콘솔 error 0(차단 외부 제외) · 외부 요청 전건 route.abort() → 운영 DB 쓰기·실제 푸시·ntfy 0
  ⑥ 증적 스크린샷: downloads/posco-m-hero-worker-{pc,polaroid-pc,412,polaroid-412,manual-412,worker-412}-20261221.png

  로컬(기본): file:// 로컬 JISU/index.html · --live: GitHub Pages 라이브를 연다(외부는 그대로 차단).
  LD_LIBRARY_PATH=/workspace/tmp/libs python3 work/hero_worker_photo_qa_20261221.py [--live]
"""
import asyncio, base64, io, json, os, re, sys
from PIL import Image, ImageDraw
from playwright.async_api import async_playwright

ROOT = '/workspace/repos/POSCO-M'
IDX_LOCAL = 'file://' + ROOT + '/JISU/index.html'
IDX_LIVE = 'https://coarfamily-cyber.github.io/POSCO-M/JISU/'
LIVE_MODE = '--live' in sys.argv
IDX = IDX_LIVE if LIVE_MODE else IDX_LOCAL
OUT = '/workspace/downloads'
MANUAL_FILE = '/workspace/tmp/qa_hero_manual_20261221.png'
os.makedirs(OUT, exist_ok=True)
RESULT = []


def _data_url(img, fmt='PNG'):
    buf = io.BytesIO()
    img.save(buf, format=fmt)
    mime = 'png' if fmt == 'PNG' else 'jpeg'
    return 'data:image/%s;base64,%s' % (mime, base64.b64encode(buf.getvalue()).decode())


# 불투명 사각 프로필 사진(모서리 알파 255) → 폴라로이드 액자
_op = Image.new('RGBA', (120, 120), (196, 112, 84, 255))
_d = ImageDraw.Draw(_op)
_d.rectangle([28, 30, 92, 106], fill=(250, 232, 200, 255))
_d.ellipse([44, 18, 76, 52], fill=(250, 232, 200, 255))
PHOTO_OPAQUE = _data_url(_op, 'PNG')

# 투명 컷아웃(모서리 알파 0) → 컷아웃 보존
_cut = Image.new('RGBA', (120, 120), (0, 0, 0, 0))
_d = ImageDraw.Draw(_cut)
_d.ellipse([26, 12, 94, 80], fill=(120, 196, 160, 255))
_d.rectangle([36, 74, 84, 110], fill=(120, 196, 160, 255))
PHOTO_CUTOUT = _data_url(_cut, 'PNG')

# 수동 선택용 실제 파일(가로형 사진 → 480px 캔버스 리사이즈)
_man = Image.new('RGB', (640, 480), (40, 92, 140))
_dm = ImageDraw.Draw(_man)
_dm.ellipse([200, 80, 440, 320], fill=(250, 220, 120))
_man.save(MANUAL_FILE, format='PNG')

DEFAULT_SRC = './assets/inbound-hero-default.webp?v=202612192250'

USERS = {
    'u_out1': {'name': '김출고', 'zone': 'outbound', 'photo': PHOTO_OPAQUE, 'status': 'approved', 'at': 1000, 'approvedAt': 1000},
    'u_pit1': {'name': '이피치', 'zone': 'pitch', 'photo': PHOTO_CUTOUT, 'status': 'approved', 'at': 2000, 'approvedAt': 2000},
    'u_pit2': {'name': '박피치', 'zone': 'pitch', 'photo': '', 'status': 'approved', 'at': 2100, 'approvedAt': 2100},
    'u_pkg1': {'name': '정포장', 'zone': 'packaging', 'photo': '', 'status': 'approved', 'at': 1000, 'approvedAt': 1000},
    'u_env': {'name': '한환경', 'zone': 'environment', 'photo': 'javascript:alert(1)', 'status': 'approved', 'at': 1000, 'approvedAt': 1000},
}


def check(name, ok, detail=''):
    RESULT.append({'name': name, 'ok': bool(ok), 'detail': str(detail)[:800]})
    print(('OK   ' if ok else 'FAIL ') + name + ((' — ' + str(detail)[:260]) if detail else ''))


SHIFT_JS = """() => {
  try { return window.shiftKeyOf(new Date()); } catch (e) { return ''; }
}"""

ADMIN_INIT = """(() => {
  try {
    var d = new Date(Date.now() + 9*3600000);
    var y = d.getUTCFullYear(), m = String(d.getUTCMonth()+1).padStart(2,'0'), da = String(d.getUTCDate()).padStart(2,'0'), hh = d.getUTCHours();
    if (hh >= 8) sessionStorage.setItem('jisu-auto-excel-asked', y+'-'+m+'-'+da+(hh>=18?'-pm':'-am'));
    localStorage.setItem('jisu-auth-users-v1', JSON.stringify(__USERS__));
    localStorage.setItem('jisu-admin-session-v1', JSON.stringify({role:'dev', id:'7777', sid:'qa-heroworker-20261221', device:'desktop', at:Date.now()}));
    localStorage.setItem('jisu-user', '김지수');
    localStorage.removeItem('jisu-zone-hero-photo-v1:pitch:admin:7777');
    localStorage.removeItem('jisu-zone-hero-manual-sig-v1:pitch:admin:7777');
  } catch(e) {}
})();""".replace('__USERS__', json.dumps(USERS, ensure_ascii=False))

WORKER_INIT = """(() => {
  try {
    var u = __USERS__;
    localStorage.setItem('jisu-auth-users-v1', JSON.stringify(u));
    localStorage.setItem('jisu-worker-session-v1', JSON.stringify({key:'u_pit2', name:'박피치', zone:'pitch', at:2100, loggedAt:Date.now()}));
    localStorage.removeItem('jisu-admin-session-v1');
  } catch(e) {}
})();""".replace('__USERS__', json.dumps(dict(USERS, u_pit2={'name': '박피치', 'zone': 'pitch', 'photo': PHOTO_OPAQUE, 'status': 'approved', 'at': 2100, 'approvedAt': 2100}), ensure_ascii=False))

STATE_JS = """(zone) => {
  const root = document.getElementById('hotspot-' + zone);
  if (!root) return {missing: true};
  const img = root.querySelector('.inb-hero-cat');
  const btn = root.querySelector('.inb-hero-btn');
  const head = root.querySelector('.enscape-header');
  const title = root.querySelector('.enscape-title-group');
  const hcs = head ? getComputedStyle(head) : null;
  const b = btn ? btn.getBoundingClientRect() : null;
  const t = title ? title.getBoundingClientRect() : null;
  const ir = img ? img.getBoundingClientRect() : null;
  const endX = head ? head.style.getPropertyValue('--inb-hero-end-x').trim() : '';
  const padL = hcs ? parseFloat(hcs.paddingLeft) : null;
  const headLeft = head ? head.getBoundingClientRect().x : null;
  const endXNum = parseFloat(endX) || 0;
  return {
    src: img ? img.getAttribute('src') : null,
    srcHead: img ? String(img.getAttribute('src') || '').slice(0, 48) : null,
    nat: img ? {w: img.naturalWidth, h: img.naturalHeight, c: img.complete} : null,
    source: root.getAttribute('data-hero-source'),
    worker: root.getAttribute('data-hero-worker'),
    isPolaroid: !!(btn && btn.classList.contains('is-polaroid-hero')),
    isCutout: !!(btn && btn.classList.contains('is-cutout')),
    heroKind: btn ? btn.getAttribute('data-hero-kind') : null,
    endX, padL, headLeft,
    gapOk: !!(endX && padL != null && Math.abs(padL - (parseFloat(endX) + 14)) < 0.8),
    /* 컷아웃은 실제 불투명 경계(헤더 왼쪽 + --inb-hero-end-x) + 14px 뒤에서 제목이 시작해야 한다 */
    titleAfterHeroEdge: !!(t && head && t.x >= headLeft + endXNum + 12),
    btnRect: b ? {x:b.x, r:b.right, w:b.width, h:b.height} : null,
    imgRect: ir ? {x:ir.x, r:ir.right, w:ir.width, h:ir.height} : null,
    titleRect: t ? {x:t.x, r:t.right, w:t.width} : null,
    titleAfterHero: !!(b && t && t.x >= b.right - 1.5),
    titleAfterHeroImg: !!(ir && t && t.x >= ir.right - 1.5),
    overflow: Math.max(0, Math.round(document.documentElement.scrollWidth - window.innerWidth))
  };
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

    def wire_errors(pg, tag):
        pg.on('pageerror', lambda e, t=tag: errors.append('%s-pageerror: %s' % (t, e)))

        def on_console(m, t=tag):
            if m.type == 'error':
                txt = m.text[:200]
                if 'Failed to load resource' in txt or 'ERR_FAILED' in txt or 'net::ERR' in txt or 'ERR_ABORTED' in txt:
                    blocked.append('%s: %s' % (t, txt))
                elif (not LIVE_MODE) and ('CORS policy' in txt or 'Fetch API cannot load' in txt or 'Cross origin requests are only supported' in txt):
                    blocked.append('%s(file:// CORS): %s' % (t, txt[:120]))
                else:
                    errors.append('%s-console: %s' % (t, txt))
        pg.on('console', on_console)

    async def kill_pwa(pg):
        try:
            await pg.evaluate("() => { const b = document.getElementById('jisuPwaBanner'); if (b && b.parentNode) b.parentNode.removeChild(b); }")
        except Exception:
            pass

    async def new_page(browser, tag, vp, mobile, init_js, url=None):
        ctx = await browser.new_context(viewport=vp, device_scale_factor=2 if mobile else 1, is_mobile=mobile, has_touch=mobile)
        pg = await ctx.new_page()
        wire_errors(pg, tag)
        await pg.route(re.compile(r'^https?://'), route_handler)
        await pg.add_init_script(init_js)
        await pg.goto(url or IDX, wait_until='load')
        await pg.wait_for_timeout(3600)
        await kill_pwa(pg)
        return ctx, pg

    async def open_zone(pg, zone):
        await pg.evaluate("z => { const b = document.querySelector('#mapStage [data-toggle-zone=\"' + z + '\"]'); if (b) b.click(); }", zone)
        await pg.wait_for_timeout(650)

    async def close_zone(pg, zone):
        await pg.evaluate("z => { const r = document.getElementById('hotspot-' + z); const x = r && r.querySelector('.enscape-close-x'); if (x) x.click(); }", zone)
        await pg.wait_for_timeout(350)

    async def seed_pass(pg, worker_key, to_zone, mode='cover', granted_delta=0):
        sk = await pg.evaluate(SHIFT_JS)
        await pg.evaluate("""([sk, wk, tz, mode, gd]) => {
          let cache = {}; try { cache = JSON.parse(localStorage.getItem('jisu-temp-zone-passes-v1') || '{}'); } catch (e) {}
          cache[sk] = cache[sk] || {};
          const now = Date.now();
          cache[sk][wk] = { workerKey: wk, fromZone: (window.JISU_LOGIN && window.JISU_LOGIN.state.users[wk] || {}).zone || '', toZone: tz, mode: mode === 'extra' ? 'support' : 'cover', grantedBy: '7777', grantedAt: now + gd, expiresAt: now + 3600000, active: true };
          localStorage.setItem('jisu-temp-zone-passes-v1', JSON.stringify(cache));
        }""", [sk, worker_key, to_zone, mode, granted_delta])
        await pg.evaluate("() => { if (typeof window.renderZoneAvatars === 'function') window.renderZoneAvatars(); }")
        await pg.wait_for_timeout(700)

    async def clear_passes(pg):
        await pg.evaluate("() => localStorage.removeItem('jisu-temp-zone-passes-v1')")
        await pg.evaluate("() => { if (typeof window.renderZoneAvatars === 'function') window.renderZoneAvatars(); }")
        await pg.wait_for_timeout(500)

    async with async_playwright() as p:
        browser = await p.chromium.launch(args=['--no-sandbox'])

        # ══ ① PC 1440×900 관리자 ═══════════════════════════════════════════════
        ctx, pg = await new_page(browser, 'pc', {'width': 1440, 'height': 900}, False, ADMIN_INIT)
        # 소속 대표 — OUTBOUND u_out1(불투명 사진), PITCH u_pit1(투명 컷아웃) · 사진 없는 u_pit2 건너뜀
        out = await pg.evaluate(STATE_JS, 'outbound')
        pit = await pg.evaluate(STATE_JS, 'pitch')
        pkg = await pg.evaluate(STATE_JS, 'packaging')
        env = await pg.evaluate(STATE_JS, 'environment')
        check('PC-1 OUTBOUND — 소속 대표 u_out1 사진 자동 적용(worker)', out['src'] == PHOTO_OPAQUE and out['source'] == 'worker' and out['worker'] == 'u_out1', {'source': out['source'], 'worker': out['worker'], 'head': out['srcHead']})
        check('PC-2 PITCH — 사진 없는 최신(u_pit2) 건너뛰고 u_pit1(투명 컷아웃) 사진 · .is-cutout 판별', pit['src'] == PHOTO_CUTOUT and pit['source'] == 'worker' and pit['worker'] == 'u_pit1' and pit['isCutout'] and not pit['isPolaroid'], {'worker': pit['worker'], 'kind': pit['heroKind'], 'cutout': pit['isCutout'], 'polaroid': pit['isPolaroid'], 'nat': pit['nat']})
        check('PC-3 PACKAGING — 사진 없는 근무자만 → 기본 이미지(default)', pkg['src'] == DEFAULT_SRC and pkg['source'] == 'default' and pkg['worker'] is None, {'source': pkg['source'], 'src': pkg['srcHead']})
        check('PC-4 ENVIRONMENT — 잘못된 사진(javascript:) 제외 → 기본 이미지', env['src'] == DEFAULT_SRC and env['source'] == 'default' and 'javascript' not in (env['src'] or ''), {'src': env['srcHead']})
        # 불투명 사진은 폴라로이드 액자
        check('PC-5 OUTBOUND 불투명 사진 → 폴라로이드(.is-polaroid-hero)', out['isPolaroid'] and not out['isCutout'] and out['heroKind'] == 'photo', {'kind': out['heroKind'], 'polaroid': out['isPolaroid']})
        # 히어로·제목 간격 자동 맞춤(열려 있을 때 실측)
        await open_zone(pg, 'outbound')
        out_open = await pg.evaluate(STATE_JS, 'outbound')
        check('PC-6 OUTBOUND 모달 — 자동 간격(--inb-hero-end-x + 14px = padding-left) · 제목이 히어로 뒤에서 시작', out_open['gapOk'] and out_open['titleAfterHero'], {'endX': out_open['endX'], 'padL': out_open['padL'], 'btnR': out_open['btnRect'] and out_open['btnRect']['r'], 'titleX': out_open['titleRect'] and out_open['titleRect']['x']})
        await pg.screenshot(path=os.path.join(OUT, 'posco-m-hero-worker-polaroid-pc-20261221.png'))
        await close_zone(pg, 'outbound')
        await open_zone(pg, 'pitch')
        pit_open = await pg.evaluate(STATE_JS, 'pitch')
        check('PC-7 PITCH 모달 — 컷아웃 사진 자동 간격 · 제목 겹침 0', pit_open['gapOk'] and pit_open['titleAfterHeroEdge'], {'endX': pit_open['endX'], 'padL': pit_open['padL'], 'headLeft': pit_open['headLeft'], 'titleX': pit_open['titleRect'] and pit_open['titleRect']['x']})
        await pg.screenshot(path=os.path.join(OUT, 'posco-m-hero-worker-pc-20261221.png'))

        # 대근(임시 패스) — INBOUND 로 u_out1(불투명 사진) → 히어로 전환 + 폴라로이드
        await close_zone(pg, 'pitch')
        await seed_pass(pg, 'u_out1', 'inbound', 'cover')
        inb = await pg.evaluate(STATE_JS, 'inbound')
        check('PC-8 임시 패스(대근) — INBOUND 히어로가 임시 근무자 u_out1 사진으로 전환 + 폴라로이드', inb['src'] == PHOTO_OPAQUE and inb['source'] == 'worker' and inb['worker'] == 'u_out1' and inb['isPolaroid'], {'worker': inb['worker'], 'kind': inb['heroKind'], 'polaroid': inb['isPolaroid']})
        # 같은 구역에 더 늦게 발급된 지원(u_pit1, 컷아웃) → 최신 발급 순 우선
        await seed_pass(pg, 'u_pit1', 'inbound', 'extra', 0)
        await pg.wait_for_timeout(60)
        # u_pit1 이 더 늦게 발급되도록 grantedAt 조정
        await pg.evaluate("""() => {
          const sk = window.shiftKeyOf(new Date());
          const c = JSON.parse(localStorage.getItem('jisu-temp-zone-passes-v1') || '{}');
          if (c[sk] && c[sk].u_pit1) { c[sk].u_pit1.grantedAt = Date.now() + 5; localStorage.setItem('jisu-temp-zone-passes-v1', JSON.stringify(c)); }
          window.renderZoneAvatars();
        }""")
        await pg.wait_for_timeout(700)
        inb2 = await pg.evaluate(STATE_JS, 'inbound')
        check('PC-9 같은 구역 임시 근무자 2명 — 최신 발급(u_pit1 · 컷아웃) 우선 + .is-cutout', inb2['worker'] == 'u_pit1' and inb2['src'] == PHOTO_CUTOUT and inb2['isCutout'], {'worker': inb2['worker'], 'kind': inb2['heroKind']})
        # 패스 만료 → 기본 이미지로 폴백
        await pg.evaluate("""() => {
          const sk = window.shiftKeyOf(new Date());
          const c = JSON.parse(localStorage.getItem('jisu-temp-zone-passes-v1') || '{}');
          Object.keys(c[sk] || {}).forEach(k => { c[sk][k].expiresAt = Date.now() - 1000; });
          localStorage.setItem('jisu-temp-zone-passes-v1', JSON.stringify(c));
          window.renderZoneAvatars();
        }""")
        await pg.wait_for_timeout(600)
        inb3 = await pg.evaluate(STATE_JS, 'inbound')
        check('PC-10 임시 패스 만료 — INBOUND 기본 이미지로 복귀(default)', inb3['src'] == DEFAULT_SRC and inb3['source'] == 'default', {'source': inb3['source']})
        await clear_passes(pg)

        # 근무자 사진 자체가 바뀌면(불투명) → 컷아웃에서 폴라로이드로 재판별
        await pg.evaluate("() => { window.JISU_LOGIN.state.users.u_pit1 = Object.assign({}, window.JISU_LOGIN.state.users.u_pit1, { photo: __P__ }); document.dispatchEvent(new CustomEvent('jisu-auth-changed')); }".replace('__P__', json.dumps(PHOTO_OPAQUE)))
        await pg.wait_for_timeout(900)
        pit2 = await pg.evaluate(STATE_JS, 'pitch')
        check('PC-11 근무자 사진 변경(컷아웃→불투명 사진) — 자동 전환 + 폴라로이드 재판별', pit2['src'] == PHOTO_OPAQUE and pit2['isPolaroid'] and not pit2['isCutout'], {'kind': pit2['heroKind'], 'polaroid': pit2['isPolaroid'], 'src': pit2['srcHead']})
        pc_overflow = await pg.evaluate("Math.max(0, Math.round(document.documentElement.scrollWidth - window.innerWidth))")
        check('PC-12 가로 넘침 0', pc_overflow == 0, pc_overflow)
        await ctx.close()

        # ══ ② 모바일 412×915 관리자 — 표시 + 수동 선택/근무자 변경 충돌 ══════════
        ctx, pg = await new_page(browser, '412', {'width': 412, 'height': 915}, True, ADMIN_INIT)
        pit = await pg.evaluate(STATE_JS, 'pitch')
        inb = await pg.evaluate(STATE_JS, 'inbound')
        out = await pg.evaluate(STATE_JS, 'outbound')
        check('M-1 412 관리자 — PITCH 컷아웃(u_pit1) · OUTBOUND 폴라로이드(u_out1) 표시', pit['src'] == PHOTO_CUTOUT and pit['isCutout'] and out['src'] == PHOTO_OPAQUE and out['isPolaroid'], {'pit': pit['worker'], 'out': out['worker']})
        await open_zone(pg, 'inbound')
        # INBOUND 는 소속 사진 있는 근무자 없음 → 기본 강아지 컷아웃
        inb_open = await pg.evaluate(STATE_JS, 'inbound')
        check('M-2 412 관리자 — INBOUND 소속 없음 → 기본 이미지 · 컷아웃 유지', inb_open['src'] == DEFAULT_SRC and inb_open['isCutout'], {'source': inb_open['source'], 'kind': inb_open['heroKind']})
        await pg.screenshot(path=os.path.join(OUT, 'posco-m-hero-worker-polaroid-412-20261221.png'))
        await close_zone(pg, 'inbound')
        await open_zone(pg, 'pitch')
        pit_open = await pg.evaluate(STATE_JS, 'pitch')
        check('M-3 412 PITCH 모달 — 자동 간격 · 제목 겹침 0 · 가로 넘침 0', pit_open['gapOk'] and pit_open['titleAfterHeroEdge'] and pit_open['overflow'] == 0, {'endX': pit_open['endX'], 'padL': pit_open['padL'], 'overflow': pit_open['overflow'], 'titleX': pit_open['titleRect'] and pit_open['titleRect']['x'], 'headLeft': pit_open['headLeft']})
        await pg.screenshot(path=os.path.join(OUT, 'posco-m-hero-worker-412-20261221.png'))

        # 수동 갤러리 선택 — 같은 대표 근무자(u_pit1 + 사진 지문) 유지 동안 수동 사진 우선
        check('M-4 412 관리자 PITCH 갤러리 편집 허용(canEditZoneHero)', await pg.evaluate("window.canEditZoneHero('pitch')"))
        await pg.set_input_files('#inbHeroFileInput-pitch', MANUAL_FILE)
        await pg.wait_for_timeout(900)
        man = await pg.evaluate(STATE_JS, 'pitch')
        ls_photo = await pg.evaluate("localStorage.getItem('jisu-zone-hero-photo-v1:pitch:admin:7777') || ''")
        ls_sig = await pg.evaluate("localStorage.getItem('jisu-zone-hero-manual-sig-v1:pitch:admin:7777') || ''")
        rep_sig = await pg.evaluate("(window.jisuZoneHero && window.jisuZoneHero.rep('pitch') || {}).sig || ''")
        check('M-5 갤러리 수동 선택 → 즉시 적용 + 개인키 저장 + 대표 지문 저장', man['source'] == 'manual' and str(man['src']).startswith('data:image/webp;base64,') and ls_photo.startswith('data:image/webp;base64,') and ls_sig != '' and ls_sig == rep_sig, {'source': man['source'], 'sig': ls_sig, 'rep': rep_sig})
        await pg.evaluate("() => window.renderZoneAvatars()")
        await pg.wait_for_timeout(400)
        man2 = await pg.evaluate(STATE_JS, 'pitch')
        check('M-6 같은 근무자 유지 중 재렌더 → 수동 사진 유지(자동이 덮지 않음)', man2['source'] == 'manual' and man2['src'] == man['src'], {'source': man2['source']})
        await pg.screenshot(path=os.path.join(OUT, 'posco-m-hero-worker-manual-412-20261221.png'))
        # 근무자 변경(사진 바뀜) → 새 근무자 사진 자동 전환 + 지문 해제 + 수동 사진은 폴백으로 보존
        await pg.evaluate("() => { window.JISU_LOGIN.state.users.u_pit1 = Object.assign({}, window.JISU_LOGIN.state.users.u_pit1, { photo: __P__ }); document.dispatchEvent(new CustomEvent('jisu-auth-changed')); }".replace('__P__', json.dumps(PHOTO_OPAQUE)))
        await pg.wait_for_timeout(900)
        man3 = await pg.evaluate(STATE_JS, 'pitch')
        ls_sig3 = await pg.evaluate("localStorage.getItem('jisu-zone-hero-manual-sig-v1:pitch:admin:7777')")
        ls_photo3 = await pg.evaluate("localStorage.getItem('jisu-zone-hero-photo-v1:pitch:admin:7777') || ''")
        check('M-7 근무자 변경 → 새 근무자 사진 자동 전환 + 지문 해제 + 수동 사진 폴백 보존', man3['src'] == PHOTO_OPAQUE and man3['source'] == 'worker' and man3['isPolaroid'] and ls_sig3 is None and ls_photo3 == ls_photo, {'source': man3['source'], 'sig': ls_sig3, 'kept': ls_photo3[:32]})
        # 근무자 사진 모두 사라짐 → 수동 사진 폴백 → 수동 삭제 → 기본
        await pg.evaluate("() => { window.JISU_LOGIN.state.users.u_pit1 = Object.assign({}, window.JISU_LOGIN.state.users.u_pit1, { photo: '' }); document.dispatchEvent(new CustomEvent('jisu-auth-changed')); }")
        await pg.wait_for_timeout(800)
        man4 = await pg.evaluate(STATE_JS, 'pitch')
        check('M-8 근무자 사진 없음 → 수동 저장 사진 폴백(manual-fallback)', man4['source'] == 'manual-fallback' and man4['src'] == ls_photo, {'source': man4['source']})
        await pg.evaluate("() => { localStorage.removeItem('jisu-zone-hero-photo-v1:pitch:admin:7777'); document.dispatchEvent(new CustomEvent('jisu-auth-changed')); }")
        await pg.wait_for_timeout(700)
        man5 = await pg.evaluate(STATE_JS, 'pitch')
        check('M-9 수동 사진도 없음 → 기본 이미지(default)', man5['source'] == 'default' and man5['src'] == DEFAULT_SRC, {'source': man5['source']})
        m_overflow = await pg.evaluate("Math.max(0, Math.round(document.documentElement.scrollWidth - window.innerWidth))")
        check('M-10 412 가로 넘침 0', m_overflow == 0, m_overflow)
        await ctx.close()

        # ══ ③ 작업자 412×915 — 본인 우선 + 타 구역 미샘 ══════════════════════════
        ctx, pg = await new_page(browser, 'worker', {'width': 412, 'height': 915}, True, WORKER_INIT, url=IDX + '?zone=pitch')
        is_worker = await pg.evaluate("document.body.classList.contains('worker-zone-only')")
        pit = await pg.evaluate(STATE_JS, 'pitch')
        out = await pg.evaluate(STATE_JS, 'outbound')
        pkg = await pg.evaluate(STATE_JS, 'packaging')
        check('W-1 작업자 화면(?zone=pitch) · 근무자 세션', is_worker and await pg.evaluate("!window.isStrictAdmin()"), is_worker)
        check('W-2 본인(u_pit2 · 불투명 사진)이 그 구역 근무 중 → 본인 사진 우선 + 폴라로이드', pit['src'] == PHOTO_OPAQUE and pit['source'] == 'worker' and pit['worker'] == 'u_pit2' and pit['isPolaroid'], {'worker': pit['worker'], 'kind': pit['heroKind']})
        check('W-3 타 구역 OUTBOUND — 소속 u_out1 사진 그대로(본인 사진 안 샘)', out['src'] == PHOTO_OPAQUE and out['worker'] == 'u_out1', {'worker': out['worker']})
        check('W-4 미근무 구역 PACKAGING — 기본 이미지(본인 사진 안 샘)', pkg['src'] == DEFAULT_SRC and pkg['source'] == 'default' and pkg['worker'] is None, {'source': pkg['source'], 'worker': pkg['worker']})
        await pg.screenshot(path=os.path.join(OUT, 'posco-m-hero-worker-worker-412-20261221.png'))
        await ctx.close()

        await browser.close()

    # ── 결과 집계 ─────────────────────────────────────────────────────────
    dangerous = [a for a in attempted if re.search(r'firebaseio\.com|firebasedatabase\.app|ntfy\.sh|/api/push', a['u'], re.I) and a['m'] not in ('GET', 'HEAD')]
    check('X-1 운영 DB 쓰기·실제 푸시·ntfy POST 0 (전건 route.abort, 위험 요청 0)', len(dangerous) == 0, {'dangerous': dangerous[:5], 'blocked_total': len(attempted)})
    write_attempts = [a for a in attempted if a['m'] not in ('GET', 'HEAD', 'OPTIONS') and re.search(r'firebase|github\.io|ntfy|vercel', a['u'], re.I) and '/api/session' not in a['u']]
    session_posts = [a for a in attempted if '/api/session' in a['u']]
    check('X-2 차단된 외부 쓰기 요청 0 (session 토큰 요청 %d건은 route.abort 됨)' % len(session_posts), len(write_attempts) == 0, write_attempts[:5])
    check('X-3 pageerror 0', len([e for e in errors if 'pageerror' in e]) == 0, errors[:5])
    check('X-4 콘솔 error 0(차단 외부 제외)', len([e for e in errors if 'console' in e]) == 0, errors[:5])

    passed = sum(1 for r in RESULT if r['ok'])
    print('\n=== %s : %d/%d PASS ===' % ('LIVE' if LIVE_MODE else 'LOCAL', passed, len(RESULT)))
    out_json = '/workspace/tmp/hero_worker_photo_qa_20261221_%s.json' % ('live' if LIVE_MODE else 'local')
    with open(out_json, 'w', encoding='utf-8') as f:
        json.dump({'mode': 'live' if LIVE_MODE else 'local', 'passed': passed, 'total': len(RESULT), 'results': RESULT, 'attempted': attempted[:60], 'blocked': blocked[:40], 'errors': errors[:40]}, f, ensure_ascii=False, indent=1)
    print('result json:', out_json)
    sys.exit(0 if passed == len(RESULT) else 1)


if __name__ == '__main__':
    asyncio.run(main())
