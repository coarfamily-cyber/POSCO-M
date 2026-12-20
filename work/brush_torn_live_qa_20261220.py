# -*- coding: utf-8 -*-
"""POSCO-M 헤더 실제 유화 붓터치 WebP + 강화 한지 찢김(deckle) + 모달 폴라로이드 액자/라운드 클리핑/컷아웃 보존 — 격리 Chromium 라이브 QA (2026-12-20)

  · LIVE: https://coarfamily-cyber.github.io/POSCO-M/JISU/ 만 허용, 그 외 모든 외부 요청 차단(운영 DB 쓰기 0 · /api/push 0 · ntfy 0)
  · 저장소 파일 제공(fake) 없음 — 실제 GitHub Pages 응답만 사용한다.
  확인 항목
   A. 라이브 CSS 자산 — inbound-hdr-brush-day.webp / -night.webp HTTP 200 · 960×280
   B. PC 1440×900 관리자 · day/night 전환
      · 14개 구역 헤더 붓터치 wash background-image 에 day/night WebP 각각 포함 · 크림/피치(주간) 그라데이션 폴백 유지
      · 큰 S자 물결 viewBox 480×80 · 채움 path 14개 불변 · 찢김 단면 밴드 14개(fill url(#inbHeroBandGrad))
      · 데클 필터 #inbDeckleEdge 3단 변위(9.2/5.0/2.2) · 밴드 전용 블러 0.16 · 영역 -4%/-40%/108%/180% · 웨이브 좌우 -10px(헤더+20px)
      · 밴드 drop-shadow 0 1.5px 2.4px(주간 0.34 / 야간 0.65) · 밴드 두께 불규칙 5.5~14.5 viewBox 단위(path 14개 동일)
      · 밴드 그라데이션 stop: 주간 rgb(255,255,255)/rgb(248,244,234) · 야간 rgb(241,245,249)/rgb(207,216,227)
      · 야간 본문 채움 stop rgb(7,9,13)/rgb(6,7,10) · 헤더 붓터치 night WebP · 카드 OLED #06070a
      · 폴라로이드(PITCH 불투명 사각 사진): .inb-hero-btn.is-polaroid-hero · rotate(-3deg) · 주간 #fffdf8 / 야간 #eceae3 · img 74px cover · mask none
        · 모달 카드 border-radius 26px · overflow-x hidden · overflow-y auto · isolation isolate · 제목·알약·✕ 겹침 0
      · 투명 컷아웃(INBOUND 기본 강아지 · OUTBOUND 커스텀 투명 PNG): .is-cutout · 폴라로이드 0 · transform none · 배경 투명
   C. 모바일 412×915 작업자 ?zone=inbound · day/night — 동일 확인 + 대비 + INBOUND 컷아웃 보존 + 스크린샷
   D. 모바일 412×915 · 360×800 관리자 팝업 PITCH — 폴라로이드 78px/66px · 제목·알약·✕ 겹침 0 · 모달 라운드 26px
   E. pageerror 0 · 콘솔 error 0(차단 외부 제외) · 운영 DB 쓰기/실제 푸시 0
"""
import asyncio, base64, io, json, os, re, sys, datetime
from playwright.async_api import async_playwright
from PIL import Image, ImageDraw

ORIGIN = 'https://coarfamily-cyber.github.io/POSCO-M/JISU/'
OUT = '/workspace/downloads'
os.makedirs(OUT, exist_ok=True)
RESULT = []
PHOTO = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg=='
USERS = {'u_inb1': {'name': '최입고', 'zone': 'inbound', 'photo': PHOTO, 'status': 'approved', 'at': 3000, 'approvedAt': 3000}}
TODAY = datetime.datetime.now(datetime.timezone(datetime.timedelta(hours=9))).strftime('%Y-%m-%d')
ZONES = ['outbound', 'inbound', 'pitch', 'packaging', 'packaging-d', 'environment',
         'production-a', 'production-b', 'production-c', 'production-d',
         'production-e', 'production-f', 'production-g', 'production-h']
WAVE_PATH = 'M0,38 C55,54 110,63 175,64.5 C220,54 305,11 380,11 C415,11 455,22 480,34 L480,80 L0,80 Z'
BAND_TAIL = 'L480,40.2 C474.7,39.5 '
ROT_3DEG = 'matrix(0.99863, -0.052336, 0.052336, 0.99863, 0, 0)'


def make_photo_data_url():
    """불투명 사각 사진(갤러리 선택 사진 모사) — JPEG · 320×240."""
    im = Image.new('RGB', (320, 240), (226, 196, 170))
    d = ImageDraw.Draw(im)
    for y in range(240):
        d.line([(0, y), (320, y)], fill=(int(200 + y * 0.2), int(150 + y * 0.3), int(120 + y * 0.25)))
    d.ellipse([90, 40, 230, 180], fill=(120, 90, 140))
    d.rectangle([30, 170, 290, 220], fill=(250, 235, 210))
    buf = io.BytesIO(); im.save(buf, 'JPEG', quality=82)
    return 'data:image/jpeg;base64,' + base64.b64encode(buf.getvalue()).decode()


def make_cutout_data_url():
    """투명 컷아웃 사진(모서리 알파 0) — PNG RGBA · 240×180."""
    im = Image.new('RGBA', (240, 180), (0, 0, 0, 0))
    d = ImageDraw.Draw(im)
    d.ellipse([60, 20, 180, 160], fill=(90, 170, 120, 255))
    d.rectangle([100, 100, 140, 170], fill=(60, 120, 90, 255))
    buf = io.BytesIO(); im.save(buf, 'PNG')
    return 'data:image/png;base64,' + base64.b64encode(buf.getvalue()).decode()


PHOTO_DATA = make_photo_data_url()
CUTOUT_DATA = make_cutout_data_url()


def build_seed():
    cmds = [
        {'id': 'qa-1', 'target': 'inbound', 'kind': 'instruction', 'text': '구형화포장?', 'at': '00:00', 'day': TODAY},
        {'id': 'qa-2', 'target': 'inbound', 'kind': 'instruction', 'text': 'SH 36 TON', 'at': '00:00', 'day': TODAY},
        {'id': 'qa-n', 'target': 'inbound', 'kind': 'notice', 'text': '안전모·보호구 착용 필수', 'at': '08:00', 'day': TODAY},
        {'id': 'qa-p1', 'target': 'pitch', 'kind': 'instruction', 'text': 'SH 36 TON', 'at': '00:00', 'day': TODAY},
        {'id': 'qa-p2', 'target': 'pitch', 'kind': 'instruction', 'text': '구형화포장?', 'at': '00:00', 'day': TODAY},
    ]
    memos = [{'id': 'm1', 'target': 'inbound:09:00', 'tag': 'issue', 'text': '점검 필요 사항 테스트', 'at': '09:05', 'by': '김지수', 'day': TODAY, 'ack': False}]
    inb = {TODAY: {'shiftKey': TODAY + '-am', 'rows': [
        {'rid': 'r1', 'lot': 'LOT-2026-01', 'bag': 10, 'kg': 500, 'loc': '12가3456', 'worker': '김지수', 'at': '09:00'},
        {'rid': 'r2', 'lot': 'LOT-2026-02', 'bag': 8, 'kg': 400, 'loc': '34나5678', 'worker': '김지수', 'at': '09:30'}],
        'archivedRows': [], 'workState': 'work', 'round': 1}}
    env = {'u': {'1,2': {'subs': {'분체': {'s': 'work'}, '충진기': {'s': ''}, '포장기': {'s': ''}, '소성로': {'s': ''}}}}, 'a': {'s': '', 'subs': {}}, 'round': 1}
    return {'jisu-commands-v1': cmds, 'jisu-memos-v1': memos, 'jisu-inbound-records-v1': inb, 'jisu-env-v1': env}


def init_js(kind, pref='day'):
    seeds = json.dumps(build_seed(), ensure_ascii=False)
    if kind == 'admin':
        s = "localStorage.setItem('jisu-admin-session-v1',JSON.stringify({role:'dev',id:'7777',sid:'qa-brush',device:'desktop',at:1}));"
    else:
        s = "localStorage.setItem('jisu-worker-session-v1',JSON.stringify({key:'u_inb1',name:'최입고',zone:'inbound',at:3000,loggedAt:Date.now()}));"
    # 히어로 사진 시드 — PITCH: 불투명 사각 사진(폴라로이드) · OUTBOUND: 투명 컷아웃 PNG(자동 감지 = 컷아웃) · INBOUND: 기본 강아지(컷아웃)
    s += "localStorage.setItem('jisu-zone-hero-photo-v1:pitch'," + json.dumps(PHOTO_DATA) + ");"
    s += "localStorage.setItem('jisu-zone-hero-photo-v1:outbound'," + json.dumps(CUTOUT_DATA) + ");"
    return ("try{var d=new Date(Date.now()+9*3600000);sessionStorage.setItem('jisu-auto-excel-asked',"
            "d.getUTCFullYear()+'-'+String(d.getUTCMonth()+1).padStart(2,'0')+'-'+String(d.getUTCDate()).padStart(2,'0')"
            "+(d.getUTCHours()>=18?'-pm':'-am'));localStorage.setItem('jisu-inbound-theme-pref','" + pref + "');"
            "localStorage.setItem('jisu-auth-users-v1',JSON.stringify(" + json.dumps(USERS, ensure_ascii=False) + "));"
            "var __SEED__=" + seeds + ";Object.keys(__SEED__).forEach(function(k){localStorage.setItem(k,JSON.stringify(__SEED__[k]));});"
            + s + "localStorage.setItem('jisu-user','김지수');}catch(e){}")


INFO_JS = r"""() => {
  const root = document.documentElement;
  const night = root.classList.contains('ib-night-glow');
  const zones = {};
  document.querySelectorAll('.hotspot-wrapper[id^="hotspot-"]').forEach(w => {
    const z = w.id.replace('hotspot-', '');
    const hdr = w.querySelector(':scope > .expand-card > .enscape-header');
    const wv = hdr && hdr.querySelector('svg.inb-hero-wave');
    const wash = hdr && hdr.querySelector('.inb-hdr-brush-wash');
    const fill = wv && wv.querySelector('.inb-torn-wave-fill');
    const band = wv && wv.querySelector('.inb-torn-wave-band');
    const paths = wv ? [...wv.querySelectorAll(':scope > path')] : [];
    const btn = hdr ? hdr.querySelector('.inb-hero-btn') : null;
    const img = btn ? btn.querySelector('.inb-hero-cat') : null;
    const bcs = btn ? getComputedStyle(btn) : null;
    const ics = img ? getComputedStyle(img) : null;
    zones[z] = {
      wrap: hdr ? hdr.querySelectorAll(':scope > .inb-hdr-brush-wrap').length : 0,
      washBg: wash ? getComputedStyle(wash).backgroundImage.slice(0, 260) : null,
      viewBox: wv ? wv.getAttribute('viewBox') : null,
      pathCount: paths.length,
      fillD: fill ? fill.getAttribute('d') : null,
      fillFilter: fill ? getComputedStyle(fill).filter : null,
      bandD: band ? band.getAttribute('d') : null,
      bandFill: band ? getComputedStyle(band).fill : null,
      bandFilter: band ? getComputedStyle(band).filter : null,
      waveLeft: wv ? getComputedStyle(wv).left : null,
      waveH: wv ? getComputedStyle(wv).height : null,
      waveW: wv ? Math.round(wv.getBoundingClientRect().width) : null,
      hdrW: hdr ? Math.round(hdr.getBoundingClientRect().width) : null,
      btnCls: btn ? btn.className : null,
      heroKind: btn ? btn.getAttribute('data-hero-kind') : null,
      btnTransform: bcs ? bcs.transform : null,
      btnBg: bcs ? bcs.backgroundColor : null,
      btnRadius: bcs ? bcs.borderRadius : null,
      btnW: btn ? Math.round(btn.getBoundingClientRect().width) : null,
      btnOW: btn ? btn.offsetWidth : null,
      imgH: ics ? ics.height : null,
      imgFit: ics ? ics.objectFit : null,
      imgMask: ics ? ics.maskImage.slice(0, 30) : null,
    };
  });
  const stops = id => [...document.querySelectorAll('#' + id + ' stop')].map(s => ({ c: getComputedStyle(s).stopColor, o: getComputedStyle(s).stopOpacity }));
  const card = document.querySelector('#hotspot-inbound > .expand-card');
  const filterEl = document.querySelector('#inbDeckleEdge');
  const dm = filterEl ? filterEl.querySelector('feDisplacementMap') : null;
  const filterRegion = filterEl ? [filterEl.getAttribute('x'), filterEl.getAttribute('y'), filterEl.getAttribute('width'), filterEl.getAttribute('height')] : null;
  const bandEl = document.querySelector('#inbDeckleBand');
  const bandScales = bandEl ? [...bandEl.querySelectorAll('feDisplacementMap')].map(x => x.getAttribute('scale')) : [];
  const bandBlur = bandEl && bandEl.querySelector('feGaussianBlur') ? bandEl.querySelector('feGaussianBlur').getAttribute('stdDeviation') : null;
  const bandRegion = bandEl ? [bandEl.getAttribute('x'), bandEl.getAttribute('y'), bandEl.getAttribute('width'), bandEl.getAttribute('height')] : null;
  return {
    night, zones,
    waveStops: stops('inbHeroWaveGrad'), bandStops: stops('inbHeroBandGrad'),
    deckleScale: dm ? dm.getAttribute('scale') : null,
    filterRegion, bandScales, bandBlur, bandRegion,
    cardBg: card ? getComputedStyle(card).backgroundImage.slice(0, 220) : null,
    bandClassCount: document.querySelectorAll('.inb-torn-wave-band').length,
    fillClassCount: document.querySelectorAll('.inb-torn-wave-fill').length,
    rimCount: document.querySelectorAll('.inb-torn-wave-rim').length,
    polaroidCount: document.querySelectorAll('.inb-hero-btn.is-polaroid-hero').length,
    cutoutCount: document.querySelectorAll('.inb-hero-btn.is-cutout').length,
  };
}"""

POLAROID_JS = r"""() => {
  const w = document.querySelector('.hotspot-wrapper.is-open');
  if (!w) return null;
  const c = w.querySelector(':scope > .expand-card');
  const b = w.querySelector('.inb-hero-btn');
  const img = b && b.querySelector('.inb-hero-cat');
  const t = w.querySelector('.enscape-title');
  const pill = w.querySelector('.shift-avatar-pill');
  const cx = w.querySelector('.enscape-close-x');
  const bcs = b ? getComputedStyle(b) : null;
  const ccs = c ? getComputedStyle(c) : null;
  const br = b ? b.getBoundingClientRect() : null;
  const tr = t ? t.getBoundingClientRect() : null;
  const pr = pill ? pill.getBoundingClientRect() : null;
  const cr = cx ? cx.getBoundingClientRect() : null;
  const cardR = c ? c.getBoundingClientRect() : null;
  const inter = (a, x) => !!(a && x) && !(a.right < x.left || x.right < a.left || a.bottom < x.top || x.bottom < a.top);
  const topAt = r => {
    if (!r) return null;
    const el = document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2);
    if (!el) return null;
    if (el.closest('.enscape-title')) return 'title';
    if (el.closest('.shift-avatar-pill')) return 'pill';
    if (el.closest('.enscape-close-x')) return 'close';
    return el.tagName + '.' + String(el.className || '');
  };
  return {
    zone: w.id.replace('hotspot-', ''),
    card: cardR ? {
      radius: ccs.borderRadius, ox: ccs.overflowX, oy: ccs.overflowY, iso: ccs.isolation,
      rect: [Math.round(cardR.x), Math.round(cardR.y), Math.round(cardR.width), Math.round(cardR.height)]
    } : null,
    cls: b ? b.className : null,
    kind: b ? b.getAttribute('data-hero-kind') : null,
    transform: bcs ? bcs.transform : null,
    bg: bcs ? bcs.backgroundColor : null,
    radius: bcs ? bcs.borderRadius : null,
    w: br ? Math.round(br.width) : null,
    h: br ? Math.round(br.height) : null,
    ow: b ? b.offsetWidth : null,
    rect: br ? [Math.round(br.x), Math.round(br.y), Math.round(br.width), Math.round(br.height)] : null,
    insideCard: !!(br && cardR) && br.left >= cardR.left - 1 && br.top >= cardR.top - 1 && br.right <= cardR.right + 1 && br.bottom <= cardR.bottom + 1,
    imgH: img ? getComputedStyle(img).height : null,
    imgFit: img ? getComputedStyle(img).objectFit : null,
    imgMask: img ? getComputedStyle(img).maskImage.slice(0, 30) : null,
    overlapTitle: inter(br, tr), overlapPill: inter(br, pr), overlapClose: inter(br, cr),
    titleTop: topAt(tr), pillTop: topAt(pr), closeTop: topAt(cr),
    titleRect: tr ? [Math.round(tr.x), Math.round(tr.y), Math.round(tr.width), Math.round(tr.height)] : null,
  };
}"""


def check(name, ok, detail=''):
    RESULT.append({'name': name, 'ok': bool(ok), 'detail': str(detail)[:700]})
    print(('OK   ' if ok else 'FAIL ') + name + ((' — ' + str(detail)[:300]) if detail else ''))


def lum_list(im, box):
    r = im.crop(box)
    px = list(r.getdata())
    return sorted(0.2126 * p[0] + 0.7152 * p[1] + 0.0722 * p[2] for p in px)


def avg_lum(im, box):
    ls = lum_list(im, box)
    return round(sum(ls) / max(1, len(ls)), 1)


def pct_lum(im, box, pct):
    ls = lum_list(im, box)
    return round(ls[min(len(ls) - 1, max(0, int(len(ls) * pct)))], 1)


async def main():
    errors, blocked, attempted, dangerous = [], [], [], []

    def make_route():
        async def h(route):
            req = route.request; u = req.url
            if u.startswith(ORIGIN):
                await route.continue_(); return
            if u.startswith(('data:', 'blob:', 'about:')):
                await route.continue_(); return
            attempted.append({'m': req.method, 'u': u[:160]})
            if req.method not in ('GET', 'HEAD', 'OPTIONS') and any(k in u for k in ('firebaseio', 'firebasedatabase', '/api/push', 'ntfy', 'fcm.googleapis')):
                dangerous.append({'m': req.method, 'u': u[:180]})
            if 'ntfy' in u and req.method not in ('GET', 'HEAD', 'OPTIONS'):
                dangerous.append({'m': req.method, 'u': u[:180]})
            await route.abort()
        return h

    def wire(pg, tag):
        pg.on('pageerror', lambda e: errors.append('%s pageerror: %s' % (tag, e)))
        def on_console(m):
            if m.type == 'error':
                t = m.text[:200]
                if any(k in t for k in ('Failed to load resource', 'ERR_FAILED', 'net::ERR', 'ERR_ABORTED', 'WebSocket')):
                    blocked.append('%s: %s' % (tag, t))
                else:
                    errors.append('%s console: %s' % (tag, t))
        pg.on('console', on_console)

    async def kill_pwa(pg):
        try:
            await pg.evaluate("() => { const b=document.getElementById('jisuPwaBanner'); if(b&&b.parentNode) b.parentNode.removeChild(b); }")
        except Exception:
            pass

    async def open_zone(pg, z, wait=650):
        await pg.evaluate("z => { const b=document.querySelector('#mapStage [data-toggle-zone=\"'+z+'\"]'); if(b) b.click(); }", z)
        await pg.wait_for_timeout(wait)

    async def close_zone(pg):
        await pg.evaluate("() => { const x=document.querySelector('.hotspot-wrapper.is-open .enscape-close-x'); if(x) x.click(); }")
        await pg.wait_for_timeout(200)

    def expect_common(info, theme, tag):
        zs = info['zones']
        check(tag + ' 14개 구역 존재 · 헤더 붓터치 래퍼 1개', len(zs) == 14 and all(v['wrap'] == 1 for v in zs.values()), len(zs))
        want_img = 'inbound-hdr-brush-%s.webp' % ('night' if theme == 'night' else 'day')
        bad_wash = [z for z, v in zs.items() if want_img not in (v['washBg'] or '') or 'url(' not in (v['washBg'] or '')]
        check(tag + ' 14개 구역 붓터치 wash 가 실제 WebP(%s)를 cover 로 참조' % want_img, not bad_wash, bad_wash[:5])
        bad_wave = [z for z, v in zs.items() if v['viewBox'] != '0 0 480 80' or v['fillD'] != WAVE_PATH or v['pathCount'] != 2
                    or 'inbDeckleEdge' not in (v['fillFilter'] or '') or 'inbDeckleBand' not in (v['bandFilter'] or '')
                    or 'inbHeroBandGrad' not in (v['bandFill'] or '') or v['waveLeft'] != '-10px'
                    or not (v['bandD'] or '').startswith(WAVE_PATH[:70]) or BAND_TAIL not in (v['bandD'] or '')
                    or (v['hdrW'] > 0 and v['waveW'] != (v['hdrW'] + 20))]
        check(tag + ' 14개 구역 큰 S자 물결(480×80·경로 불변) + 강화 밴드(총 path 2개) + fill·band 데클 필터 + 좌우 -10px(헤더+20px)', not bad_wave, {k: zs[k] for k in bad_wave[:2]})
        bad_shadow = [z for z, v in zs.items() if 'drop-shadow' not in (v['bandFilter'] or '') or '1.5px' not in (v['bandFilter'] or '') or '2.4px' not in (v['bandFilter'] or '')
                      or (('0.65' if theme == 'night' else '0.34') not in (v['bandFilter'] or ''))]
        check(tag + ' 밴드 drop-shadow(0 1.5px 2.4px %s)' % ('야간 0.65' if theme == 'night' else '주간 0.34'), not bad_shadow, {k: (zs[k]['bandFilter'] or '')[:140] for k in bad_shadow[:2]})
        check(tag + ' 데클 3단 변위(9.2/5.0/2.2) + 영역 -4%/-40%/108%/180% + 밴드 전용 블러 0.16 · 밴드 14개 · 기존 rim 0개',
              info['deckleScale'] == '9.2' and info['bandScales'] == ['9.2', '5.0', '2.2'] and info['bandBlur'] == '0.16'
              and info['filterRegion'] == ['-4%', '-40%', '108%', '180%'] and info['bandRegion'] == ['-4%', '-40%', '108%', '180%']
              and info['bandClassCount'] == 14 and info['fillClassCount'] == 14 and info['rimCount'] == 0,
              {'scale': info['deckleScale'], 'bandScales': info['bandScales'], 'blur': info['bandBlur'], 'region': info['filterRegion'], 'bandRegion': info['bandRegion']})
        # 폴라로이드 자동 분류 — PITCH(불투명 사각 사진)=폴라로이드 1개 · 나머지 13개(기본 강아지 + OUTBOUND 커스텀 투명 PNG)=컷아웃
        zs_ = zs
        pol_ok = ('is-polaroid-hero' in (zs_['pitch']['btnCls'] or '') and zs_['pitch']['heroKind'] == 'photo' and (zs_['pitch']['btnTransform'] == ROT_3DEG or zs_['pitch']['hdrW'] == 0)
                  and zs_['pitch']['btnBg'] == ('rgb(236, 234, 227)' if theme == 'night' else 'rgb(255, 253, 248)') and zs_['pitch']['btnRadius'] == '6px'
                  and zs_['pitch']['imgFit'] == 'cover' and zs_['pitch']['imgMask'] == 'none')
        cut_bad = [z for z, v in zs_.items() if z != 'pitch' and ('is-cutout' not in (v['btnCls'] or '') or 'is-polaroid-hero' in (v['btnCls'] or '')
                                                                    or v['heroKind'] != 'cutout' or (v['hdrW'] > 0 and v['btnTransform'] != 'none') or v['btnBg'] != 'rgba(0, 0, 0, 0)')]
        check(tag + ' 폴라로이드 자동 분류 — PITCH 불투명 사진=is-polaroid-hero(회전 -3deg·%s·img cover·mask none)' % ('야간 #eceae3' if theme == 'night' else '주간 #fffdf8'),
              pol_ok, {k: zs_['pitch'][k] for k in ('btnCls', 'heroKind', 'btnTransform', 'btnBg', 'btnRadius', 'imgFit', 'imgMask')})
        check(tag + ' 나머지 13개 구역(INBOUND 기본 강아지 · OUTBOUND 커스텀 투명 PNG 포함)=is-cutout(폴라로이드 0·변형 없음) · 폴라로이드 수 1',
              not cut_bad and info['polaroidCount'] == 1 and info['cutoutCount'] == 13, {'bad': cut_bad[:4], 'polaroid': info['polaroidCount'], 'cutout': info['cutoutCount']})
        check(tag + ' INBOUND 컷아웃 보존 — transform none · 배경 투명 · 하단 페이드 마스크 유지 · img contain',
              zs_['inbound']['btnTransform'] == 'none' and zs_['inbound']['btnBg'] == 'rgba(0, 0, 0, 0)' and (zs_['inbound']['imgMask'] or 'none') != 'none' and zs_['inbound']['imgFit'] == 'contain',
              {k: zs_['inbound'][k] for k in ('btnCls', 'btnTransform', 'btnBg', 'imgH', 'imgFit', 'imgMask')})
        return zs

    def expect_polaroid(pl, theme, tag, want_w, want_img_h):
        ok = bool(pl) and 'is-polaroid-hero' in (pl['cls'] or '') and pl['transform'] == ROT_3DEG and pl['radius'] == '6px' \
            and pl['bg'] == ('rgb(236, 234, 227)' if theme == 'night' else 'rgb(255, 253, 248)') \
            and pl['ow'] == want_w and pl['imgH'] == want_img_h and pl['imgFit'] == 'cover' and pl['imgMask'] == 'none'
        check(tag + ' PITCH 폴라로이드 — rotate(-3deg) · %s · %dpx 폭 · img %s cover · radius 6px' % ('야간 #eceae3' if theme == 'night' else '주간 #fffdf8', want_w, want_img_h), ok, pl)
        card = (pl or {}).get('card') or {}
        check(tag + ' 모달 카드 클리핑 — border-radius 26px · overflow-x hidden · overflow-y auto · isolation isolate',
              card.get('radius') == '26px' and card.get('ox') == 'hidden' and card.get('oy') == 'auto' and card.get('iso') == 'isolate', card)
        check(tag + ' 폴라로이드가 모달 라운드 안쪽 · 제목·아바타 알약·✕ 와 겹침 0 (elementFromPoint=title/pill/close)',
              bool(pl) and pl['insideCard'] and not pl['overlapTitle'] and not pl['overlapPill'] and not pl['overlapClose']
              and pl['titleTop'] == 'title' and pl['pillTop'] == 'pill' and pl['closeTop'] == 'close',
              {k: (pl or {}).get(k) for k in ('insideCard', 'overlapTitle', 'overlapPill', 'overlapClose', 'titleTop', 'pillTop', 'closeTop', 'rect', 'titleRect')})

    async with async_playwright() as p:
        browser = await p.chromium.launch(args=['--no-sandbox'])

        # A. 라이브 자산 확인
        ctx = await browser.new_context(viewport={'width': 1440, 'height': 900}, device_scale_factor=1)
        pg = await ctx.new_page(); wire(pg, 'asset')
        await pg.route(re.compile(r'^https?://'), make_route())
        await pg.goto(ORIGIN + 'assets/inbound-hdr-brush-day.webp', wait_until='load'); await pg.wait_for_timeout(300)
        dims = await pg.evaluate("""async () => { const out = {}; for (const n of ['day','night']) { const r = await fetch('./inbound-hdr-brush-' + n + '.webp', {cache:'no-store'}); const b = await r.blob(); const bmp = await createImageBitmap(b); out[n] = {status: r.status, size: b.size, w: bmp.width, h: bmp.height}; } return out; }""")
        check('A-1 라이브 붓터치 WebP 2종 — HTTP 200 · 960×280 · 20~200KB', all(dims[n]['status'] == 200 and dims[n]['w'] == 960 and dims[n]['h'] == 280 and 20000 <= dims[n]['size'] <= 200000 for n in ('day', 'night')), dims)
        await ctx.close()

        # B. PC 1440×900 관리자 — day / night
        for theme in ('day', 'night'):
            ctx = await browser.new_context(viewport={'width': 1440, 'height': 900}, device_scale_factor=1)
            pg = await ctx.new_page(); wire(pg, 'pc-' + theme)
            await pg.route(re.compile(r'^https?://'), make_route())
            await pg.add_init_script(init_js('admin', theme))
            await pg.goto(ORIGIN, wait_until='load'); await pg.wait_for_timeout(3200); await kill_pwa(pg)
            await pg.evaluate("t => window.setInboundTheme(t)", theme); await pg.wait_for_timeout(450)
            info = await pg.evaluate(INFO_JS)
            expect_common(info, theme, 'B-%s PC' % theme)
            if theme == 'day':
                bst = [s['c'] for s in info['bandStops']]
                wst = [s['c'] for s in info['waveStops']]
                check('B-day 밴드 그라디언트 stop #ffffff→#f8f4ea · 본문 채움 크림 #faf7e6/#f9f6e7',
                      bst == ['rgb(255, 255, 255)', 'rgb(248, 244, 234)'] and wst == ['rgb(250, 247, 230)', 'rgb(250, 247, 230)', 'rgb(249, 246, 231)'], {'band': bst, 'wave': wst})
            else:
                bst = [s['c'] for s in info['bandStops']]
                wst = [s['c'] for s in info['waveStops']]
                check('B-night 밴드 밝은 회백색 #f1f5f9→#cfd8e3 · 본문 OLED 딥 블랙 #07090d→#06070a · 카드 #06070a',
                      bst == ['rgb(241, 245, 249)', 'rgb(207, 216, 227)'] and wst == ['rgb(7, 9, 13)', 'rgb(7, 9, 13)', 'rgb(6, 7, 10)'] and 'rgb(6, 7, 10)' in (info['cardBg'] or ''),
                      {'band': bst, 'wave': wst, 'card': info['cardBg']})
            await open_zone(pg, 'inbound', 750)
            shot = os.path.join(OUT, 'posco-m-more-torn-%s-pc-20261220.png' % theme)
            await pg.screenshot(path=shot)
            check('B-%s PC INBOUND 스크린샷 저장' % theme, os.path.getsize(shot) > 20000, shot)
            im = Image.open(shot).convert('RGB')
            geo = await pg.evaluate("""() => { const r=document.querySelector('#hotspot-inbound > .expand-card').getBoundingClientRect(); return [Math.round(r.x), Math.round(r.y), Math.round(r.width), Math.round(r.height)]; }""")
            body = (max(0, geo[0] + 20), max(0, geo[1] + 150), min(1440, geo[0] + geo[2] - 20), min(900, geo[1] + 320))
            med = pct_lum(im, body, 0.5)
            p10 = pct_lum(im, body, 0.10)
            if theme == 'day':
                check('B-day PC 본문 중앙값 밝기 > 190 (밝은 종이 본문)', med > 190, {'median': med, 'p10': p10, 'box': body})
            else:
                check('B-night PC 본문 바탕 p10 < 28 · 중앙값 < 70 (OLED 매트 블랙 바탕, 카드·배너 포함 영역)', p10 < 28 and med < 70, {'median': med, 'p10': p10, 'box': body})
            pl_in = await pg.evaluate(POLAROID_JS)
            check('B-%s PC INBOUND 모달 — 컷아웃 히어로(폴라로이드 아님·변형 없음) + 모달 카드 26px 클리핑' % theme,
                  bool(pl_in) and 'is-cutout' in (pl_in['cls'] or '') and 'is-polaroid-hero' not in (pl_in['cls'] or '') and pl_in['transform'] == 'none'
                  and (pl_in['card'] or {}).get('radius') == '26px' and (pl_in['card'] or {}).get('ox') == 'hidden',
                  {'cls': (pl_in or {}).get('cls'), 'transform': (pl_in or {}).get('transform'), 'card': (pl_in or {}).get('card')})
            await close_zone(pg)
            await open_zone(pg, 'outbound', 700)
            o = await pg.evaluate("""() => { const w=document.querySelector('#hotspot-outbound'); const h=w.querySelector('.enscape-header'); const b=w.querySelector('.inb-torn-wave-band'); const ws=w.querySelector('.inb-hdr-brush-wash'); const p=w.querySelector('.inb-hero-btn'); return {wash:getComputedStyle(ws).backgroundImage.slice(0,120), band:!!b, bandFilter:getComputedStyle(b).filter, cls:p.className, transform:getComputedStyle(p).transform}; }""")
            want = 'inbound-hdr-brush-%s.webp' % theme
            check('B-%s OUTBOUND 헤더도 같은 WebP 붓터치·밴드 · 커스텀 투명 PNG 는 컷아웃(폴라로이드 아님)' % theme,
                  want in o['wash'] and o['band'] and 'inbDeckleBand' in o['bandFilter'] and 'is-cutout' in o['cls'] and 'is-polaroid-hero' not in o['cls'] and o['transform'] == 'none', o)
            await close_zone(pg)
            await open_zone(pg, 'pitch', 750)
            pl = await pg.evaluate(POLAROID_JS)
            expect_polaroid(pl, theme, 'B-%s PC' % theme, 92, '74px')
            shot2 = os.path.join(OUT, 'posco-m-polaroid-pitch-%s-pc-20261220.png' % theme)
            await pg.screenshot(path=shot2)
            check('B-%s PC PITCH 폴라로이드 스크린샷 저장' % theme, os.path.getsize(shot2) > 20000, shot2)
            await close_zone(pg)
            await pg.evaluate("() => window.setInboundTheme('auto')")
            await ctx.close()

        # C. 모바일 412×915 작업자 ?zone=inbound — day / night
        for theme in ('day', 'night'):
            ctx = await browser.new_context(viewport={'width': 412, 'height': 915}, device_scale_factor=2, is_mobile=True, has_touch=True)
            pg = await ctx.new_page(); wire(pg, 'm412-' + theme)
            await pg.route(re.compile(r'^https?://'), make_route())
            await pg.add_init_script(init_js('worker', theme))
            await pg.goto(ORIGIN + '?zone=inbound', wait_until='load'); await pg.wait_for_timeout(3200); await kill_pwa(pg)
            await pg.evaluate("t => window.setInboundTheme(t)", theme); await pg.wait_for_timeout(450)
            info = await pg.evaluate(INFO_JS)
            expect_common(info, theme, 'C-%s 모바일' % theme)
            vis = await pg.evaluate("""() => { const w=document.querySelector('#hotspot-inbound .inb-hero-wave'); const h=document.querySelector('#hotspot-inbound .enscape-header'); const wr=w.getBoundingClientRect(), hr=h.getBoundingClientRect(); const ws=document.querySelector('#hotspot-inbound .inb-hdr-brush-wash'); const bgi=getComputedStyle(ws).backgroundImage; return {wzo:document.body.classList.contains('worker-zone-only'), waveH:getComputedStyle(w).height, waveW:Math.round(wr.width), hdrW:Math.round(hr.width), washOk:bgi.includes('inbound-hdr-brush-')}; }""")
            check('C-%s 모바일 412 풀스크린 · 웨이브 52px · 헤더 폭 일치 · 붓터치 WebP' % theme,
                  vis['wzo'] and vis['waveH'] == '52px' and vis['hdrW'] == 412 and vis['waveW'] == 432 and vis['washOk'], vis)
            shot = os.path.join(OUT, 'posco-m-more-torn-%s-mobile-20261220.png' % theme)
            await pg.screenshot(path=shot)
            check('C-%s 모바일 INBOUND 스크린샷 저장' % theme, os.path.getsize(shot) > 20000, shot)
            im = Image.open(shot).convert('RGB')
            hr = await pg.evaluate("""() => { const r=document.querySelector('#hotspot-inbound .enscape-header').getBoundingClientRect(); return [r.x, r.y, r.width, r.height]; }""")
            hx, hy, hw, hh = [int(v * 2) for v in hr]
            head_l = avg_lum(im, (hx + int(hw * 0.45), max(0, hy + 8), hx + hw - 120, max(40, hy + 56)))
            body_box = (40, max(0, hy + hh + 80), 780, min(im.size[1], hy + hh + 300))
            body_p25 = pct_lum(im, body_box, 0.25)
            body_med = pct_lum(im, body_box, 0.5)
            if theme == 'day':
                check('C-day 모바일 헤더는 밝은 유화(>160)·본문도 밝은 크림(중앙값>200)', head_l > 160 and body_med > 200, {'head': head_l, 'bodyMed': body_med})
            else:
                check('C-night 모바일 헤더는 어두운 차콜 유화(<110)·본문 바탕은 더 깊은 딥 블랙(p25<30, 본문<헤더)', head_l < 110 and body_p25 < 30 and body_p25 < head_l, {'head': head_l, 'bodyP25': body_p25, 'bodyMed': body_med})
            await pg.evaluate("() => window.setInboundTheme('auto')")
            await ctx.close()

        # D. 모바일 412×915 관리자 팝업 PITCH — 폴라로이드
        ctx = await browser.new_context(viewport={'width': 412, 'height': 915}, device_scale_factor=2, is_mobile=True, has_touch=True)
        pg = await ctx.new_page(); wire(pg, 'm412-admin')
        await pg.route(re.compile(r'^https?://'), make_route())
        await pg.add_init_script(init_js('admin', 'day'))
        await pg.goto(ORIGIN, wait_until='load'); await pg.wait_for_timeout(3200); await kill_pwa(pg)
        await pg.evaluate("() => window.setInboundTheme('day')"); await pg.wait_for_timeout(400)
        await open_zone(pg, 'pitch', 800)
        pl = await pg.evaluate(POLAROID_JS)
        expect_polaroid(pl, 'day', 'D-day 모바일 412', 78, '58px')
        shot = os.path.join(OUT, 'posco-m-polaroid-pitch-day-mobile-20261220.png')
        await pg.screenshot(path=shot)
        check('D-day 모바일 412 PITCH 폴라로이드 스크린샷 저장', os.path.getsize(shot) > 20000, shot)
        await ctx.close()

        # D-2. 360×800 관리자 팝업 PITCH — 초소형 모바일 축소(66px)
        ctx = await browser.new_context(viewport={'width': 360, 'height': 800}, device_scale_factor=2, is_mobile=True, has_touch=True)
        pg = await ctx.new_page(); wire(pg, 'm360-admin')
        await pg.route(re.compile(r'^https?://'), make_route())
        await pg.add_init_script(init_js('admin', 'day'))
        await pg.goto(ORIGIN, wait_until='load'); await pg.wait_for_timeout(3200); await kill_pwa(pg)
        await pg.evaluate("() => window.setInboundTheme('day')"); await pg.wait_for_timeout(400)
        await open_zone(pg, 'pitch', 800)
        pl = await pg.evaluate(POLAROID_JS)
        expect_polaroid(pl, 'day', 'D-360', 66, '48px')
        shot = os.path.join(OUT, 'posco-m-polaroid-pitch-day-360-20261220.png')
        await pg.screenshot(path=shot)
        check('D-360 360×800 PITCH 폴라로이드 스크린샷 저장', os.path.getsize(shot) > 20000, shot)
        await ctx.close()

        await browser.close()

    check('E-1 pageerror 0', len([e for e in errors if 'pageerror' in e]) == 0, [e for e in errors if 'pageerror' in e][:4])
    check('E-2 콘솔 error 0(차단 외부 제외)', len(errors) == 0, errors[:4])
    check('E-3 운영 DB 쓰기·실제 /api/push·ntfy 요청 0', len(dangerous) == 0, dangerous[:4])
    print('ext attempted:', len(attempted), 'blocked console:', len(blocked))
    fails = [r for r in RESULT if not r['ok']]
    print('RESULT %d/%d PASS' % (len(RESULT) - len(fails), len(RESULT)))
    if fails:
        print('FAILED:', json.dumps(fails, ensure_ascii=False)[:2500])
    print(json.dumps({'live': True, 'pass': len(RESULT) - len(fails), 'total': len(RESULT), 'errors': errors[:5]}, ensure_ascii=False))
    sys.exit(1 if fails else 0)


asyncio.run(main())
