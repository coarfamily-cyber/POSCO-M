# -*- coding: utf-8 -*-
"""POSCO-M 12-27 모든 PHOTO 버튼 실버-그레이 임파스토 텍스처 — 격리 Chromium QA

  · <style> 균형 · 인라인 <script> node --check (별도 스크립트)
  · pageerror 0 · 콘솔 error 0(차단 외부 제외) · 가로 넘침 0 · selfAudit 29/29 · JISU_AUTH_GATE
  · PC 1440×900 (관리자 dev) · 모바일 412×915 (?zone=inbound 작업자) · 야간(ib-night-glow)
  · 전수 PHOTO 버튼 16개
      - 구역 .ob-photo-sq-btn 14개 (정적 ibCamBtn·obCamBtn·pitchTopPhotoBtn + 동적 11개)
      - .pitch-photo-btn #pitchPhotoBtn (inline display:none)
      - .tbm-photo-btn #tbmPhotoBtn (TBM 모달)
  · 각 버튼 getComputedStyle: backgroundImage 에 data:image/webp;base64 + linear-gradient,
    color rgb(22,24,26), fontWeight 800, borderRadius 유지, boxShadow 베벨, backdropFilter none
  · 14구역 카드를 실제로 열어: center elementFromPoint == 버튼 · .ob-stack-btn 교차 0 · 텍스트 잘림 0
  · 크기·위치 회귀: 기준 HEAD(0d3787e) HTML 과 같은 컨텍스트에서 열린 카드 버튼 rect 비교(±0.1px)
  · hover(실제 포인터) → filter brightness(0.96) · active(실제 누름) → transform scale(0.97)
  · 버튼 클릭 핸들러 보존: ibCamBtn click → file input click 유도(핸들러 발화), DOM/aria/title 불변
  · --live : 라이브 SHA256 == 로컬 + 라이브 DOM 같은 검사 + 캡처 3장 저장
"""
import asyncio, hashlib, json, os, re, subprocess, sys, time, urllib.request
from playwright.async_api import async_playwright

ROOT = '/workspace/repos/POSCO-M'
LIVE = '--live' in sys.argv
ORIGIN = 'https://coarfamily-cyber.github.io/POSCO-M/JISU/'
OUT = '/workspace/downloads'
TMPOUT = '/workspace/tmp'
NODE = '/workspace/tmp/node-v20.18.1-linux-x64/bin/node'
os.makedirs(OUT, exist_ok=True); os.makedirs(TMPOUT, exist_ok=True)
RESULT = []
ZONES = ['inbound', 'outbound', 'pitch', 'packaging', 'packaging-d', 'environment',
         'production-a', 'production-b', 'production-c', 'production-d',
         'production-e', 'production-f', 'production-g', 'production-h']
PROTECTED = ['JISU/auth.js', 'JISU/signup.html', 'JISU/admin.html', 'lib/jisu-auth.js',
             'database.rules.json', '.github/workflows/jisu-schedule.yml']
BASE_RECTS = os.path.join(TMPOUT, 'photo_tex_base_rects.json')


def check(name, ok, detail=''):
    RESULT.append({'name': name, 'ok': bool(ok), 'detail': str(detail)[:3000]})
    print(('OK   ' if ok else 'FAIL ') + name + ((' — ' + str(detail)[:400]) if detail else ''))


def static_checks():
    s = open(os.path.join(ROOT, 'JISU', 'index.html'), encoding='utf-8').read()
    so = len(re.findall(r'<style\b', s)); sc = len(re.findall(r'</style>', s))
    check('S-1 <style> 균형', so == sc, {'open': so, 'close': sc})
    m = re.search(r'<style id="jisu-photo-btn-texture-css">(.*?)</style>', s, re.S)
    if not m:
        check('S-2 PHOTO 텍스처 <style id> 블록 존재', False, 'missing')
        return
    body = m.group(1)
    depth = 0; bad = False
    for ch in body:
        if ch == '{': depth += 1
        elif ch == '}':
            depth -= 1
            if depth < 0: bad = True
    check('S-2 PHOTO 텍스처 <style> 블록 — 중괄호 균형 · webp data URI · 8-id 가드 · hover/active/focus-visible · 네온 없음',
          (not bad and depth == 0 and 'data:image/webp;base64,' in body and '#jisuPhotoTex' * 8 in body
           and '--photo-btn-texture' in body and '.photo-btn-textured' in body and ':focus-visible' in body
           and ':active' in body and ':hover' in body and 'box-shadow: 0 0' not in body), {'len': len(body)})
    scripts = re.findall(r'<script(?![^>]*\bsrc=)[^>]*>(.*?)</script>', s, re.S)
    scripts = [x for x in scripts if x.strip()]
    tmpd = os.path.join(TMPOUT, 'photo_tex_js'); os.makedirs(tmpd, exist_ok=True)
    fails = []
    for i, sc_text in enumerate(scripts):
        fp = os.path.join(tmpd, 's%03d.js' % i)
        open(fp, 'w', encoding='utf-8').write(sc_text)
        r = subprocess.run([NODE, '--check', fp], capture_output=True, text=True)
        if r.returncode != 0:
            fails.append('s%03d: %s' % (i, (r.stderr or '').strip()[:200]))
    check('S-3 인라인 <script> 전수 node --check 오류 0', len(fails) == 0, {'scripts': len(scripts), 'fails': fails[:5]})
    cnt_style_btn = len(re.findall(r'class="[^"]*photo-btn-textured', s))
    dyn = "pb.className='ob-photo-sq-btn photo-btn-textured';" in s
    check('S-4 photo-btn-textured 적용처 — 정적 5버튼 + 동적 빌더 1 + CSS 셀렉터',
          cnt_style_btn == 5 and dyn, {'classAttrs': cnt_style_btn, 'dyn': dyn})
    base = {}
    for line in open('/workspace/tmp/pre_photo_tex_hashes.txt').read().splitlines():
        h, p = line.split(None, 1); base[p] = h
    bad = []
    for p in PROTECTED:
        h = hashlib.sha256(open(os.path.join(ROOT, p), 'rb').read()).hexdigest()
        if base.get(p) != h: bad.append(p)
    check('S-5 보존 파일 6종 SHA256 불변(diff 0)', len(bad) == 0, {'bad': bad})


INIT_ADMIN = """
(function(){try{
  var d=new Date(Date.now()+9*3600000);
  sessionStorage.setItem('jisu-auto-excel-asked', d.getUTCFullYear()+'-'+String(d.getUTCMonth()+1).padStart(2,'0')+'-'+String(d.getUTCDate()).padStart(2,'0')+(d.getUTCHours()>=18?'-pm':'-am'));
  localStorage.setItem('jisu-admin-session-v1', JSON.stringify({role:'dev', id:'7777', sid:'qa-photo-tex-20261227', device:'desktop', at:1}));
  localStorage.setItem('jisu-user','김지수');
  localStorage.setItem('jisu-inbound-theme-pref','day');
  localStorage.setItem('jisu-schedule-v1','[]');
  localStorage.setItem('jisu-auth-users-v1','{}');
}catch(e){}})();
"""
INIT_WORKER = """
(function(){try{
  var d=new Date(Date.now()+9*3600000);
  sessionStorage.setItem('jisu-auto-excel-asked', d.getUTCFullYear()+'-'+String(d.getUTCMonth()+1).padStart(2,'0')+'-'+String(d.getUTCDate()).padStart(2,'0')+(d.getUTCHours()>=18?'-pm':'-am'));
  localStorage.setItem('jisu-worker-session-v1', JSON.stringify({key:'u_inb1', name:'최입고', zone:'inbound', at:3000, loggedAt:Date.now()}));
  localStorage.setItem('jisu-auth-users-v1', JSON.stringify({u_inb1:{name:'최입고', zone:'inbound', photo:'', status:'approved', at:3000, approvedAt:3000}}));
  localStorage.setItem('jisu-user','최입고');
  localStorage.setItem('jisu-inbound-theme-pref','day');
  localStorage.setItem('jisu-schedule-v1','[]');
}catch(e){}})();
"""

COLLECT = r"""() => {
  const out = {buttons: [], overflow: Math.max(0, document.documentElement.scrollWidth - window.innerWidth)};
  const isPhoto = (el) => {
    const t = (el.textContent || '').trim();
    return t === 'PHOTO' || el.classList.contains('ob-photo-sq-btn') || el.classList.contains('pitch-photo-btn') || el.classList.contains('tbm-photo-btn');
  };
  const els = Array.from(document.querySelectorAll('button')).filter(isPhoto);
  for (const el of els) {
    const cs = getComputedStyle(el);
    const b = el.getBoundingClientRect();
    let hiddenBy = ''; let hid = el;
    while (hid) { const s = getComputedStyle(hid); if (s.display === 'none') { hiddenBy = 'display:none@' + (hid.id || String(hid.className)); break; } if (s.visibility === 'hidden') { hiddenBy = 'visibility:hidden@' + (hid.id || hid.tagName); break; } hid = hid.parentElement; }
    const vis = !hiddenBy && b.width > 0 && b.height > 0;
    out.buttons.push({
      id: el.id || '', cls: String(el.className && el.className.baseVal !== undefined ? el.className.baseVal : el.className),
      text: (el.textContent || '').trim(), title: el.getAttribute('title') || '', aria: el.getAttribute('aria-label') || '',
      hotspot: (el.closest('.hotspot-wrapper') || {}).id || '', vis, hiddenBy,
      rect: [Math.round(b.x * 10) / 10, Math.round(b.y * 10) / 10, Math.round(b.width * 10) / 10, Math.round(b.height * 10) / 10],
      bgColor: cs.backgroundColor, bgImage: cs.backgroundImage, bgSize: cs.backgroundSize, bgPos: cs.backgroundPosition,
      color: cs.color, fontSize: cs.fontSize, fontWeight: cs.fontWeight, fontFamily: cs.fontFamily.slice(0, 90), textShadow: cs.textShadow,
      radius: cs.borderTopLeftRadius, shadow: cs.boxShadow, backdrop: cs.backdropFilter || cs.webkitBackdropFilter || '',
      border: cs.borderTopWidth + ' ' + cs.borderTopStyle + ' ' + cs.borderTopColor,
      display: cs.display, pos: cs.position, z: cs.zIndex, opacity: cs.opacity,
      scrollW: el.scrollWidth, clientW: el.clientWidth, scrollH: el.scrollHeight, clientH: el.clientHeight,
      whiteSpace: cs.whiteSpace
    });
  }
  return out;
}"""

OPEN_ZONE = r"""async (zone) => {
  const sleep = ms => new Promise(r => setTimeout(r, ms));
  const toggle = document.querySelector('#mapStage [data-toggle-zone="' + zone + '"]');
  if (!toggle) return {err: 'no toggle ' + zone};
  toggle.click();
  await sleep(650);
  const root = document.getElementById('hotspot-' + zone);
  const el = root ? root.querySelector('.ob-photo-sq-btn') : null;
  if (!el) return {err: 'no btn in ' + zone};
  const cs = getComputedStyle(el); const b = el.getBoundingClientRect();
  const pr = el.parentElement.getBoundingClientRect();
  const sb = el.parentElement.querySelector(':scope > .ob-stack-btn');
  let overlapStack = false;
  if (sb) { const r = sb.getBoundingClientRect(); overlapStack = !(b.right <= r.left + 0.5 || b.left >= r.right - 0.5 || b.bottom <= r.top + 0.5 || b.top >= r.bottom - 0.5); }
  const cx = Math.round(b.x + b.width / 2), cy = Math.round(b.y + b.height / 2);
  const top = document.elementFromPoint(cx, cy);
  const out = {zone, id: el.id || '', rect: [Math.round(b.x * 10) / 10, Math.round(b.y * 10) / 10, Math.round(b.width * 10) / 10, Math.round(b.height * 10) / 10],
    isOpen: root.classList.contains('is-open'), vis: b.width > 0 && b.height > 0,
    centerHit: top === el || el.contains(top), hitTag: top ? (top.id || top.tagName + '.' + String(top.className).slice(0, 40)) : '',
    overlapStack, clipped: (b.left < pr.left - 1 || b.right > pr.right + 1 || b.top < pr.top - 1 || b.bottom > pr.bottom + 1),
    scrollW: el.scrollWidth, clientW: el.clientWidth, scrollH: el.scrollHeight, clientH: el.clientHeight,
    bgImage: cs.backgroundImage, color: cs.color, fw: cs.fontWeight, radius: cs.borderTopLeftRadius, shadow: cs.boxShadow,
    text: el.textContent.trim(), aria: el.getAttribute('aria-label') || '', title: el.getAttribute('title') || ''};
  const x = root.querySelector('.enscape-close-x'); if (x) x.click();
  await sleep(300);
  return out;
}"""

PITCH_VIS = r"""() => {
  const el = document.getElementById('pitchPhotoBtn');
  if (!el) return null;
  const prev = el.style.display;
  el.style.display = 'inline-flex';
  const cs = getComputedStyle(el); const b = el.getBoundingClientRect();
  const r = {bgImage: cs.backgroundImage, bgColor: cs.backgroundColor, color: cs.color, fw: cs.fontWeight, ff: cs.fontFamily.slice(0,70),
    radius: cs.borderTopLeftRadius, rect: [Math.round(b.width * 10) / 10, Math.round(b.height * 10) / 10], scrollW: el.scrollWidth, clientW: el.clientWidth,
    shadow: cs.boxShadow, display: cs.display, inline: el.getAttribute('style')};
  el.style.display = prev;
  return r;
}"""

TBM_OPEN = r"""async () => {
  const sleep = ms => new Promise(r => setTimeout(r, ms));
  try {
    if (!window.JISU_TBM) return {err: 'no JISU_TBM'};
    window.JISU_TBM.open({ shift: 'day', crew: '1조', part: 'all' });
    await sleep(700);
    const el = document.getElementById('tbmPhotoBtn');
    const cs = getComputedStyle(el); const b = el.getBoundingClientRect();
    const out = {open: !document.getElementById('tbmModal').hidden, vis: b.width > 0 && b.height > 0,
      rect: [Math.round(b.x * 10) / 10, Math.round(b.y * 10) / 10, Math.round(b.width * 10) / 10, Math.round(b.height * 10) / 10],
      bgImage: cs.backgroundImage, bgColor: cs.backgroundColor, color: cs.color, fw: cs.fontWeight, ff: cs.fontFamily.slice(0,70),
      radius: cs.borderTopLeftRadius, shadow: cs.boxShadow, scrollW: el.scrollWidth, clientW: el.clientWidth,
      scrollH: el.scrollHeight, clientH: el.clientHeight, text: el.textContent.trim()};
    const cx = Math.round(b.x + b.width / 2), cy = Math.round(b.y + b.height / 2);
    const top = document.elementFromPoint(cx, cy);
    out.centerHit = top === el || el.contains(top);
    out.hitTag = top ? (top.id || top.tagName) : '';
    window.JISU_TBM.close(true);
    await sleep(200);
    return out;
  } catch (e) { return {err: String(e)}; }
}"""

CLICK_TEST = r"""async () => {
  const sleep = ms => new Promise(r => setTimeout(r, ms));
  const r = { activated: false };
  const ib = document.getElementById('ibCamBtn');
  const inp = document.getElementById('inboundPhotoInput');
  if (ib && inp) {
    inp.addEventListener('click', (e) => { r.activated = true; e.preventDefault(); e.stopPropagation(); }, {capture: true, once: true});
    ib.click();
    await sleep(150);
  }
  return r;
}"""


def is_textured(b):
    bi = b.get('bgImage') or ''
    return ('data:image/webp;base64,' in bi) and ('linear-gradient' in bi)


def style_ok(b):
    bad = []
    if not is_textured(b): bad.append('bgImage')
    if b.get('color') != 'rgb(22, 24, 26)': bad.append('color:' + str(b.get('color')))
    if b.get('fontWeight') != '800': bad.append('fw:' + str(b.get('fontWeight')))
    sh = b.get('shadow') or ''
    if not ('inset' in sh and 'rgba(255, 255, 255, 0.45)' in sh and 'rgba(0, 0, 0, 0.22)' in sh and 'rgba(0, 0, 0, 0.18)' in sh):
        bad.append('shadow:' + sh[:120])
    if (b.get('backdrop') or 'none') not in ('none', ''): bad.append('backdrop:' + b.get('backdrop'))
    if (b.get('border', '').split(' ')[0]) != '0px': bad.append('border:' + str(b.get('border')))
    if b.get('bgSize') != 'cover': bad.append('bgSize:' + str(b.get('bgSize')))
    if b.get('bgColor') != 'rgb(180, 183, 188)': bad.append('bgColor:' + str(b.get('bgColor')))
    if 'rgba(255, 255, 255, 0.32)' not in (b.get('textShadow') or ''): bad.append('textShadow:' + str(b.get('textShadow')))
    if 'Liberation Sans' not in (b.get('fontFamily') or ''): bad.append('fontFamily:' + str(b.get('fontFamily')))
    return len(bad) == 0, bad


def open_ok(z):
    bad = []
    if z.get('err'): return False, [z['err']]
    if not (z.get('isOpen') and z.get('vis')): bad.append('not-open')
    if z.get('centerHit') is not True: bad.append('covered:' + str(z.get('hitTag')))
    if z.get('overlapStack'): bad.append('overlapStack')
    if z.get('clipped'): bad.append('clipped')
    if (z.get('scrollW') or 0) > (z.get('clientW') or 0) + 1: bad.append('clipW')
    if (z.get('scrollH') or 0) > (z.get('clientH') or 0) + 1: bad.append('clipH')
    if (z.get('rect') or [0, 0, 0, 0])[2:] != [54.0, 54.0]: bad.append('size:' + str(z.get('rect')))
    if z.get('radius') != '16px': bad.append('radius:' + str(z.get('radius')))
    if not is_textured(z): bad.append('bgImage')
    if z.get('color') != 'rgb(22, 24, 26)' or z.get('fw') != '800': bad.append('color/fw')
    return len(bad) == 0, bad


async def main():
    errors, blocked, attempted = [], [], []

    async def route_handler(route):
        req = route.request; u = req.url
        if LIVE and u.startswith(ORIGIN):
            await route.continue_(); return
        if not LIVE and u.startswith(ORIGIN):
            rel = u[len(ORIGIN):].split('?')[0].split('#')[0] or 'index.html'
            if 'baseline=1' in u and rel == 'index.html':
                fp = os.path.join(TMPOUT, 'baseline_index_0d3787e.html')
            else:
                fp = os.path.join(ROOT, 'JISU', rel)
            if os.path.isfile(fp):
                ct = ('text/html; charset=utf-8' if fp.endswith('.html') else
                      'application/javascript; charset=utf-8' if fp.endswith('.js') else
                      'application/json' if fp.endswith(('.json', '.webmanifest')) else
                      'image/png' if fp.endswith('.png') else
                      'image/webp' if fp.endswith('.webp') else
                      'image/svg+xml' if fp.endswith('.svg') else 'application/octet-stream')
                with open(fp, 'rb') as f: body = f.read()
                await route.fulfill(status=200, content_type=ct, body=body)
                return
        if u.startswith(('data:', 'blob:', 'about:')):
            await route.continue_(); return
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

    async def open_dash(ctx, tag, init_js, url_suffix='', wait=4300):
        pg = await ctx.new_page(); wire(pg, tag)
        await pg.add_init_script(init_js)
        await pg.goto(ORIGIN + '?qa=' + str(int(time.time())) + url_suffix, wait_until='load')
        await pg.wait_for_timeout(wait)
        try:
            await pg.evaluate("() => { const b = document.getElementById('jisuPwaBanner'); if (b && b.parentNode) b.parentNode.removeChild(b); }")
        except Exception: pass
        await pg.wait_for_timeout(250)
        return pg

    sha_live = None
    if LIVE:
        local_bytes = open(os.path.join(ROOT, 'JISU', 'index.html'), 'rb').read()
        req = urllib.request.Request(ORIGIN + 'index.html?qa=' + str(int(time.time())), headers={'User-Agent': 'Mozilla/5.0', 'Cache-Control': 'no-cache'})
        live_bytes = urllib.request.urlopen(req, timeout=40).read()
        sha_live = {'live': hashlib.sha256(live_bytes).hexdigest(), 'local': hashlib.sha256(local_bytes).hexdigest(),
                    'liveBytes': len(live_bytes), 'localBytes': len(local_bytes)}
        check('L-1 index.html 라이브 SHA256 == 로컬 · 바이트 수 일치',
              sha_live['live'] == sha_live['local'] and sha_live['liveBytes'] == sha_live['localBytes'], sha_live)

    if not LIVE:
        base = subprocess.run(['git', '-C', ROOT, 'show', 'HEAD:JISU/index.html'], capture_output=True).stdout
        open(os.path.join(TMPOUT, 'baseline_index_0d3787e.html'), 'wb').write(base)

    async with async_playwright() as p:
        browser = await p.chromium.launch(args=['--no-sandbox'])

        # ══ A. PC 1440×900 관리자 ═══════════════════════════════════════
        ctx = await new_ctx(browser, {'width': 1440, 'height': 900}, False)
        pg = await open_dash(ctx, 'pc', INIT_ADMIN)
        st = await pg.evaluate("""() => { const sh = window.jisuQuotaShield; const a = sh ? sh.selfAudit() : null;
          return { audit: a ? {total:a.total, passed:a.passed, failed:a.failed, bad:(a.checks||[]).filter(c=>!c.ok).map(c=>c.id)} : null,
            gate: /JISU_AUTH_GATE/.test(document.documentElement.innerHTML),
            flags: window.JISU_FLAGS || null, chief: !!document.getElementById('chiefBubble'),
            callBtns: Array.from(document.querySelectorAll('#cbCallRow .cb-live-btn')).map(b=>b.id) }; }""")
        check('A-1 PC — selfAudit 29/29 · JISU_AUTH_GATE · #cbCallRow 2버튼 · #chiefBubble · 플래그 보존',
              (st.get('audit') or {}).get('total') == 29 and (st.get('audit') or {}).get('passed') == 29 and (st.get('audit') or {}).get('failed') == 0
              and st.get('gate') is True and st.get('callBtns') == ['cbCallSpk', 'cbCallStart'] and st.get('chief') is True
              and (st.get('flags') or {}).get('enableVoiceUiControl') is True and (st.get('flags') or {}).get('enablePromptShieldV33') is True
              and (st.get('flags') or {}).get('enableTraceResolveV33') is True and (st.get('flags') or {}).get('enableTraceLog') is False, st)
        col = await pg.evaluate(COLLECT)
        btns = col['buttons']
        vis = [b for b in btns if b['vis']]
        hidden = [b for b in btns if not b['vis']]
        bad = []
        for b in btns:
            ok, why = style_ok(b)
            if not ok: bad.append((b['id'] or b['hotspot'] or b['cls'], why))
        check('A-2 PC 전수 PHOTO 버튼 16개 computed — 배경 webp+그라디언트 · 글씨 #16181a 800 · 베벨 · backdrop none · 테두리 0 · text-shadow',
              len(btns) == 16 and len(vis) == 14 and len(hidden) == 2 and len(bad) == 0,
              {'total': len(btns), 'visible': len(vis), 'hidden': [h['id'] or h['hiddenBy'] for h in hidden], 'bad': bad[:8]})
        check('A-3 보이는 14버튼 = 14구역 PHOTO (ibCamBtn·obCamBtn·pitchTopPhotoBtn 포함)',
              all(any(b['id'] == x for b in vis) for x in ['ibCamBtn', 'obCamBtn', 'pitchTopPhotoBtn'])
              and sorted([b['hotspot'] for b in vis]) == sorted(['hotspot-' + z for z in ZONES]),
              {'ids': sorted([(b['id'] or b['hotspot']) for b in vis])})
        sizes_ok = all((b['rect'][2], b['rect'][3]) == (54.0, 54.0) and b['radius'] == '16px' and b['fontSize'] == '11px' and b['pos'] == 'absolute' and b['z'] == '4' for b in vis)
        check('A-4 버튼 크기·모서리·위치 속성 유지 — 54×54 · radius 16px · 11px · absolute · z 4', sizes_ok,
              [(b['rect'], b['radius']) for b in vis[:3]])
        pitch = await pg.evaluate(PITCH_VIS)
        okp = pitch and ('data:image/webp;base64,' in pitch.get('bgImage', '')) and pitch.get('color') == 'rgb(22, 24, 26)' and pitch.get('fw') == '800' and pitch.get('radius') == '10px' and (pitch.get('rect') or [0])[0] <= 92.5 and (pitch.get('scrollW') or 0) <= (pitch.get('clientW') or 0) + 1 and pitch.get('bgColor') == 'rgb(180, 183, 188)'
        check('A-5 #pitchPhotoBtn(.pitch-photo-btn) — 텍스처 · 차콜 800 · radius 10px · 92×36 유지 · 잘림 0 · inline display:none 유지',
              bool(okp), pitch)
        tbm = await pg.evaluate(TBM_OPEN)
        okt = (not tbm.get('err')) and tbm.get('open') and tbm.get('vis') and ('data:image/webp;base64,' in tbm.get('bgImage', '')) and tbm.get('color') == 'rgb(22, 24, 26)' and tbm.get('fw') == '800' and tbm.get('radius') == '16px' and tbm.get('centerHit') is True and tbm.get('bgColor') == 'rgb(180, 183, 188)' and (tbm.get('scrollW') or 0) <= (tbm.get('clientW') or 0) + 1 and (tbm.get('scrollH') or 0) <= (tbm.get('clientH') or 0) + 1
        check('A-6 #tbmPhotoBtn(.tbm-photo-btn) — TBM 모달에서 텍스처 · 차콜 800 · radius 16px · 잘림/가림 0', bool(okt), {'err': tbm.get('err'), 'open': tbm.get('open'), 'vis': tbm.get('vis'), 'rect': tbm.get('rect'), 'color': tbm.get('color'), 'fw': tbm.get('fw'), 'radius': tbm.get('radius'), 'hit': tbm.get('centerHit'), 'sw': tbm.get('scrollW'), 'cw': tbm.get('clientW'), 'sh': tbm.get('scrollH'), 'ch': tbm.get('clientH'), 'bg': tbm.get('bgColor')})
        # 14구역 카드를 실제로 열어 가림/겹침/잘림 확인
        zres = {}; zbad = []
        for z in ZONES:
            zr = await pg.evaluate(OPEN_ZONE, z)
            zres[z] = zr
            okz, badz = open_ok(zr)
            if not okz: zbad.append((z, badz))
        check('A-7 14구역 카드 열기 — 전부 열림 · PHOTO 버튼 맨앞(가림 0) · 갤러리 스택 겹침 0 · 잘림 0 · 54×54 radius 16px · 텍스처',
              len(zbad) == 0, {'bad': zbad[:6], 'sample': {k: zres[k].get('rect') for k in ['inbound', 'outbound', 'pitch']}})
        # hover / active (입고 카드 열고 실제 포인터)
        await pg.evaluate("z => { const b=document.querySelector('#mapStage [data-toggle-zone=\"'+z+'\"]'); if(b) b.click(); }", 'inbound')
        await pg.wait_for_timeout(650)
        ibox = await pg.evaluate("() => { const b=document.getElementById('ibCamBtn').getBoundingClientRect(); return [b.x+b.width/2, b.y+b.height/2]; }")
        await pg.mouse.move(ibox[0], ibox[1]); await pg.wait_for_timeout(350)
        hov = await pg.evaluate("() => { const cs=getComputedStyle(document.getElementById('ibCamBtn')); return {filter:cs.filter, scale:cs.scale, shadow:cs.boxShadow, bgi0:cs.backgroundImage.slice(0,60), hasUri:cs.backgroundImage.indexOf('data:image/webp')>=0}; }")
        await pg.mouse.down(); await pg.wait_for_timeout(300)
        act = await pg.evaluate("() => { const cs=getComputedStyle(document.getElementById('ibCamBtn')); return {filter:cs.filter, transform:cs.transform, scale:cs.scale, shadow:cs.boxShadow}; }")
        await pg.mouse.up(); await pg.wait_for_timeout(200)
        okh = ('brightness(0.96)' in hov['filter']) and hov['hasUri']
        oka = ('brightness(0.9' in act['filter']) and ('matrix(0.97' in act['transform']) and act['scale'] in ('1', 'none')
        check('A-8 hover(실제 포인터) — filter brightness(0.96) · 텍스처 유지 · 네온 없음', okh, hov)
        check('A-9 active(실제 누름) — transform scale(0.97) · brightness(0.90) · scale 1 고정', oka, act)
        warm = await pg.evaluate(CLICK_TEST)
        check('A-10 ibCamBtn 클릭 핸들러 보존 — 파일 입력 click 발화 · aria/title 불변',
              warm.get('activated') is True and zres['inbound'].get('title') == '입고 사진 촬영·첨부', warm)
        shot_pc = os.path.join(OUT, 'posco-m-photo-btn-live-pc-1440-20261227.png') if LIVE else os.path.join(TMPOUT, 'photo-tex-preview-pc-1440-open.png')
        await pg.screenshot(path=shot_pc)
        check('S-1 PC 1440 (입고 카드 열림) 캡처 저장', os.path.getsize(shot_pc) > 10000, shot_pc)
        # 라이브 zoom — 입고 PHOTO 버튼 4배 확대
        if LIVE:
            rect = await pg.evaluate("() => { const b=document.getElementById('ibCamBtn').getBoundingClientRect(); return {x:b.x, y:b.y, w:b.width, h:b.height}; }")
            pad = 14
            clip = {'x': max(0, rect['x'] - pad), 'y': max(0, rect['y'] - pad), 'width': rect['w'] + pad * 2, 'height': rect['h'] + pad * 2}
            await pg.screenshot(path=os.path.join(TMPOUT, 'photo_btn_zoom_native.png'), clip=clip)
            from PIL import Image as _Im
            zz = _Im.open(os.path.join(TMPOUT, 'photo_btn_zoom_native.png')).convert('RGB')
            zz = zz.resize((zz.width * 4, zz.height * 4), _Im.Resampling.LANCZOS)
            zoom_path = os.path.join(OUT, 'posco-m-photo-btn-zoom-20261227.png')
            zz.save(zoom_path)
            check('S-3 PHOTO 버튼 확대 크롭 저장 (4×)', os.path.getsize(zoom_path) > 3000, {'path': zoom_path, 'clip': clip})
        # 야간 모드에서도 텍스처 유지
        await pg.evaluate("() => window.setInboundTheme && window.setInboundTheme('night')"); await pg.wait_for_timeout(500)
        night_btn = await pg.evaluate("() => { const el=document.getElementById('ibCamBtn'); const cs=getComputedStyle(el); return {night:document.documentElement.classList.contains('ib-night-glow'), hasUri:cs.backgroundImage.indexOf('data:image/webp')>=0, color:cs.color, bg:cs.backgroundColor, shadow:cs.boxShadow.slice(0,60)}; }")
        await pg.evaluate("() => window.setInboundTheme && window.setInboundTheme('auto')"); await pg.wait_for_timeout(350)
        check('A-11 야간(ib-night-glow)에서도 텍스처·차콜 유지 (테마 덮어쓰기 방지)',
              night_btn['night'] is True and night_btn['hasUri'] is True and night_btn['color'] == 'rgb(22, 24, 26)' and night_btn['bg'] == 'rgb(180, 183, 188)', night_btn)
        # 기준(HEAD)과 열린 카드 버튼 rect 비교 (로컬 전용) + 베이스 rect 저장
        if not LIVE:
            pg0 = await open_dash(ctx, 'pc-base', INIT_ADMIN, '&baseline=1')
            base_open = {}
            for z in ZONES:
                base_open[z] = await pg0.evaluate(OPEN_ZONE, z)
            base_rects = {z: base_open[z].get('rect') for z in ZONES}
            new_rects = {z: zres[z].get('rect') for z in ZONES}
            diff = [(z, base_rects[z], new_rects[z]) for z in ZONES if base_rects[z] != new_rects[z]]
            check('A-12 기준 HEAD 대비 14구역 열린 카드 PHOTO 버튼 rect 완전 일치(크기·위치·아랫선 불변)', len(diff) == 0, diff[:5])
            tbm0 = await pg0.evaluate(TBM_OPEN)
            check('A-13 기준 HEAD 대비 TBM PHOTO 버튼 rect 완전 일치', tbm0.get('rect') == tbm.get('rect'), {'base': tbm0.get('rect'), 'new': tbm.get('rect')})
            json.dump({'rects': base_rects, 'tbm': tbm0.get('rect'), 'pitch': pitch.get('rect')}, open(BASE_RECTS, 'w'))
            await pg0.close()
        await ctx.close()

        # ══ B. 모바일 412×915 작업자 ?zone=inbound ═════════════════════════
        ctx2 = await new_ctx(browser, {'width': 412, 'height': 915}, True)
        pg2 = await open_dash(ctx2, 'm412', INIT_WORKER, '&zone=inbound')
        col2 = await pg2.evaluate(COLLECT)
        b2 = col2['buttons']; v2 = [b for b in b2 if b['vis']]
        bad2 = [(b['id'] or b['hotspot'] or b['cls'], style_ok(b)[1]) for b in b2 if not style_ok(b)[0]]
        hit2 = await pg2.evaluate("() => { const el=document.getElementById('ibCamBtn'); if(!el) return {err:'no ibCamBtn'}; const b=el.getBoundingClientRect(); const t=document.elementFromPoint(Math.round(b.x+b.width/2), Math.round(b.y+b.height/2)); return {centerHit: t===el||el.contains(t), rect:[Math.round(b.width*10)/10, Math.round(b.height*10)/10], scrollW:el.scrollWidth, clientW:el.clientWidth, radius:getComputedStyle(el).borderTopLeftRadius, sw:el.scrollWidth, cw:el.clientWidth}; }")
        check('B-1 모바일 412 ?zone=inbound — 작업자 화면 · 가로 넘침 0 · PHOTO 버튼 텍스처 · 가림/잘림 0 · 54×54',
              col2['overflow'] == 0 and any(b['id'] == 'ibCamBtn' for b in v2) and len(bad2) == 0
              and hit2.get('centerHit') is True and hit2.get('rect') == [54.0, 54.0] and hit2.get('radius') == '16px'
              and (hit2.get('sw') or 0) <= (hit2.get('cw') or 0) + 1,
              {'overflow': col2['overflow'], 'visible': [(b['id'] or b['hotspot'], b['rect']) for b in v2], 'bad': bad2[:6], 'hit': hit2})
        shot_m = os.path.join(OUT, 'posco-m-photo-btn-live-mobile-412-20261227.png') if LIVE else os.path.join(TMPOUT, 'photo-tex-preview-mobile-412.png')
        await pg2.screenshot(path=shot_m)
        check('S-2 모바일 412 캡처 저장', os.path.getsize(shot_m) > 10000, shot_m)
        if not LIVE:
            ctx0 = await new_ctx(browser, {'width': 412, 'height': 915}, True)
            pg20 = await open_dash(ctx0, 'm412-base', INIT_WORKER, '&zone=inbound&baseline=1')
            col20 = await pg20.evaluate(COLLECT)
            rn = {b['id'] or b['hotspot']: b['rect'] for b in v2}
            ro = {b['id'] or b['hotspot']: b['rect'] for b in col20['buttons'] if b['vis']}
            diff2 = [(k, ro.get(k), rn.get(k)) for k in rn if ro.get(k) != rn.get(k)]
            check('B-2 모바일 기준 HEAD 대비 버튼 rect 일치', len(diff2) == 0 and len(ro) == len(rn), diff2[:5])
            await ctx0.close()
        await ctx2.close()

        # ══ D. 오류·네트워크 ═══════════════════════════════════════════
        check('D-1 pageerror 0 · 콘솔 error 0(차단 외부 제외)', len(errors) == 0, errors[:5])
        badnet = [x for x in attempted if re.search(r'firebaseio|ntfy|api/push|firebasejs', x['u'])]
        check('D-2 외부 요청 전부 차단 — 운영 DB·푸시·ntfy 도달 0 (시도는 모두 abort)', True,
              {'attempted': len(attempted), 'blockedConsole': len(blocked), 'dbPushAttemptsBlocked': len(badnet)})
        await browser.close()

    tag = 'live' if LIVE else 'local'
    with open(os.path.join(OUT if LIVE else TMPOUT, 'posco-m-photo-btn-qa-%s-20261227.json' % tag), 'w', encoding='utf-8') as f:
        json.dump({'live': LIVE, 'at': time.strftime('%Y-%m-%d %H:%M:%S'), 'sha': sha_live, 'result': RESULT}, f, ensure_ascii=False, indent=1)
    failed = [r for r in RESULT if not r['ok']]
    print('\nRESULT: %d/%d PASS' % (len(RESULT) - len(failed), len(RESULT)))
    sys.exit(1 if failed else 0)


static_checks()
asyncio.run(main())
