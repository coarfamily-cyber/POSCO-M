# -*- coding: utf-8 -*-
"""POSCO-M 4조 2교대(주주야야휴휴 · 08:00/18:00) — 격리 Chromium QA (2026-12-21)

확인 항목 (PC 1440×900 · 모바일 412×915)
 ① PC 관리자 — 주간(12:00 KST) 아바타·히어로·근무조 배지 = 1조(주1) 근무만, 야간(21:00 KST) = 2조(야1)만으로 자동 전환
 ② #jgAdmin — 작업자 소속 조 셀렉트(대기·승인) 확인·변경 저장 / 4조 2교대 편성 블록(4조×6상태=24버튼) → 저장 시 anchorDate·offsets 즉시 재계산
    → 저장 직후 아바타·히어로·근무조 배지 즉시 전환
 ③ 412×915 관리자 — 관리자 창 소속 조 셀렉트·4조 2교대 블록 표시·가로 넘침 0·저장 동작
 ④ 412×915 가입 신청(?zone=outbound&enroll=1) — 소속 조 선택(1조~4조) 표시·선택값 저장
 ⑤ pageerror 0 · 콘솔 error 0(차단 외부 제외) · 외부 요청 전건 route.abort() → 운영 DB·푸시·ntfy 0
 ⑥ 스크린샷: downloads/posco-m-four-crew-{day-pc,night-pc,admin-shift-pc,admin-412,enroll-412}-20261221.png

  로컬(기본): file:// 로컬 JISU/index.html · --live: GitHub Pages 라이브(외부는 그대로 차단)
  LD_LIBRARY_PATH=/workspace/tmp/libs python3 work/four_crew_shift_qa_20261221.py [--live]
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
os.makedirs(OUT, exist_ok=True)
RESULT = []


def _data_url(img, fmt='PNG'):
    buf = io.BytesIO()
    img.save(buf, format=fmt)
    return 'data:image/%s;base64,%s' % ('png' if fmt == 'PNG' else 'jpeg', base64.b64encode(buf.getvalue()).decode())


def _img(color, shape):
    im = Image.new('RGBA', (120, 120), (0, 0, 0, 0) if shape == 'cut' else color + (255,))
    d = ImageDraw.Draw(im)
    if shape == 'cut':
        d.ellipse([26, 12, 94, 80], fill=color + (255,))
        d.rectangle([36, 74, 84, 110], fill=color + (255,))
    else:
        d.rectangle([22, 26, 98, 108], fill=(250, 232, 200, 255))
        d.ellipse([40, 16, 80, 56], fill=(250, 232, 200, 255))
    return im


PHOTO_A = _data_url(_img((196, 112, 84), 'opaque'))
PHOTO_B = _data_url(_img((92, 152, 196), 'cut'))
PHOTO_C = _data_url(_img((120, 180, 120), 'opaque'))

USERS = {
    'u_out1': {'name': '김일조', 'zone': 'outbound', 'crew': '1조', 'photo': PHOTO_A, 'status': 'approved', 'at': 1000, 'approvedAt': 1000},
    'u_out2': {'name': '박이조', 'zone': 'outbound', 'crew': '2조', 'photo': PHOTO_B, 'status': 'approved', 'at': 2000, 'approvedAt': 2000},
    'u_out3': {'name': '이휴무', 'zone': 'outbound', 'crew': '3조', 'photo': PHOTO_C, 'status': 'approved', 'at': 3000, 'approvedAt': 3000},
    'u_out0': {'name': '최미지정', 'zone': 'outbound', 'photo': '', 'status': 'approved', 'at': 1500, 'approvedAt': 1500},
    'u_in1': {'name': '정입일', 'zone': 'inbound', 'crew': '1조', 'photo': PHOTO_A, 'status': 'approved', 'at': 4000, 'approvedAt': 4000},
    'u_in2': {'name': '한입이', 'zone': 'inbound', 'crew': '2조', 'photo': PHOTO_B, 'status': 'approved', 'at': 5000, 'approvedAt': 5000},
    'u_pend': {'name': '신규신청', 'zone': 'outbound', 'crew': '2조', 'photo': PHOTO_C, 'status': 'pending', 'at': 6000},
    'u_temp': {'name': '대근자', 'zone': 'pitch', 'crew': '3조', 'photo': PHOTO_C, 'status': 'approved', 'at': 2500, 'approvedAt': 2500}
}

FAKE_DATE_JS = """
(() => {
  try {
    const RealDate = Date;
    let fixed = null;
    window.__setNow = (iso) => { fixed = new RealDate(iso).getTime(); };
    class FakeDate extends RealDate {
      constructor(...a) { if (!a.length && fixed != null) super(fixed); else super(...a); }
      static now() { return fixed != null ? fixed : RealDate.now(); }
    }
    FakeDate.parse = RealDate.parse; FakeDate.UTC = RealDate.UTC;
    window.Date = FakeDate;
  } catch (e) {}
})();
"""

ADMIN_INIT = FAKE_DATE_JS + """
(() => {
  try {
    window.__setNow('2026-12-21T03:00:00Z'); /* 2026-12-21 12:00 KST (주간) */
    localStorage.setItem('jisu-auth-users-v1', JSON.stringify(__USERS__));
    localStorage.setItem('jisu-admin-session-v1', JSON.stringify({role:'dev', id:'7777', sid:'qa-fourcrew-20261221', device:'desktop', at:Date.now()}));
    localStorage.setItem('jisu-user', '김지수');
    localStorage.removeItem('jisu-shift-config-v1');
    localStorage.removeItem('jisu-temp-zone-passes-v1');
    sessionStorage.setItem('jisu-auto-excel-asked', '2026-12-21-am');
  } catch (e) {}
})();
""".replace('__USERS__', json.dumps(USERS, ensure_ascii=False))

ENROLL_INIT = FAKE_DATE_JS + """
(() => {
  try {
    window.__setNow('2026-12-21T03:00:00Z');
    localStorage.removeItem('jisu-admin-session-v1');
    localStorage.removeItem('jisu-worker-session-v1');
    localStorage.removeItem('jisu-auth-users-v1');
    localStorage.removeItem('jisu-shift-config-v1');
  } catch (e) {}
})();
"""

BADGE_JS = """() => {
  const b = document.getElementById('shiftCrewBadge');
  if (!b) return {missing:true};
  return { text: (b.textContent||'').trim(), title: b.title, shift: b.getAttribute('data-shift'), date: b.getAttribute('data-shift-date'), crews: b.getAttribute('data-crews') };
}"""

WORKERS_JS = """(zone) => {
  try { return (window.jisuZoneWorkers(zone) || []).map(x => ({key:x.key, name:x.name, temp:!!x.temp, crew:x.crew||''})); }
  catch (e) { return []; }
}"""

HERO_JS = """(zone) => {
  const r = document.getElementById('hotspot-' + zone);
  if (!r) return {missing:true};
  const img = r.querySelector('.inb-hero-cat');
  return { source: r.getAttribute('data-hero-source'), worker: r.getAttribute('data-hero-worker'), srcHead: String(img && img.getAttribute('src') || '').slice(0, 40) };
}"""

CTX_JS = """() => { try { return window.JISU_SHIFT.context(new Date()); } catch(e) { return {error:String(e)}; } }"""


def check(name, ok, detail=''):
    RESULT.append({'name': name, 'ok': bool(ok), 'detail': str(detail)[:800]})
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
        await pg.wait_for_timeout(3400)
        await kill_pwa(pg)
        return ctx, pg

    async def set_now(pg, iso):
        await pg.evaluate("iso => { window.__setNow(iso); if (window.JISU_SHIFT) window.JISU_SHIFT.refreshBadge(); if (window.renderZoneAvatars) window.renderZoneAvatars(); }", iso)
        await pg.wait_for_timeout(450)

    async with async_playwright() as p:
        browser = await p.chromium.launch(args=['--no-sandbox'])

        # ══ ① PC 1440×900 관리자 — 주간/야간 전환 ═════════════════════════════════
        ctx, pg = await new_page(browser, 'pc', {'width': 1440, 'height': 900}, False, ADMIN_INIT)
        ctx_now = await pg.evaluate(CTX_JS)
        check('PC-1 편성 엔진 로드 · 기본 설정(주주야야휴휴·anchor 2026-12-21·offsets 0/2/4/5)',
              await pg.evaluate("() => { const c = window.JISU_SHIFT.getConfig(); return c.pattern === '주주야야휴휴' && c.anchorDate === '2026-12-21' && c.offsets['1조']===0 && c.offsets['2조']===2 && c.offsets['3조']===4 && c.offsets['4조']===5; }"),
              ctx_now)
        check('PC-2 주간(12:00 KST) — 교대일 2026-12-21 day', ctx_now.get('shift') == 'day' and ctx_now.get('shiftDate') == '2026-12-21', ctx_now)
        badge = await pg.evaluate(BADGE_JS)
        check('PC-3 주간 근무조 배지 — 주간 · 근무 1조', badge.get('shift') == 'day' and badge.get('crews') == '1조' and '주간' in badge.get('text', '') and '1조' in badge.get('text', ''), badge)
        out_workers = await pg.evaluate(WORKERS_JS, 'outbound')
        out_keys = [x['key'] for x in out_workers]
        check('PC-4 주간 OUTBOUND 아바타 — 1조 근무자·미지정만(2조·3조 휴무 제외)', ('u_out1' in out_keys and 'u_out0' in out_keys and 'u_out2' not in out_keys and 'u_out3' not in out_keys), out_keys)
        hero_in = await pg.evaluate(HERO_JS, 'inbound')
        check('PC-5 주간 INBOUND 히어로 — 1조 u_in1 사진(worker)', hero_in.get('worker') == 'u_in1' and hero_in.get('source') == 'worker', hero_in)
        await pg.screenshot(path=os.path.join(OUT, 'posco-m-four-crew-day-pc-20261221.png'))

        # 야간 전환(21:00 KST) — 60초 교대 타이머가 하는 것과 같은 갱신
        await set_now(pg, '2026-12-21T12:00:00Z')
        ctx_night = await pg.evaluate(CTX_JS)
        badge_n = await pg.evaluate(BADGE_JS)
        out_night = [x['key'] for x in await pg.evaluate(WORKERS_JS, 'outbound')]
        hero_in_night = await pg.evaluate(HERO_JS, 'inbound')
        check('PC-6 야간(21:00 KST) — 교대일 2026-12-21 night', ctx_night.get('shift') == 'night' and ctx_night.get('shiftDate') == '2026-12-21', ctx_night)
        check('PC-7 야간 근무조 배지 — 야간 · 근무 2조', badge_n.get('shift') == 'night' and badge_n.get('crews') == '2조' and '야간' in badge_n.get('text', ''), badge_n)
        check('PC-8 야간 OUTBOUND 아바타 — 2조·미지정만(1조·3조 제외)', ('u_out2' in out_night and 'u_out0' in out_night and 'u_out1' not in out_night and 'u_out3' not in out_night), out_night)
        check('PC-9 야간 INBOUND 히어로 — 2조 u_in2 사진으로 자동 전환(worker)', hero_in_night.get('worker') == 'u_in2' and hero_in_night.get('source') == 'worker', hero_in_night)
        await pg.screenshot(path=os.path.join(OUT, 'posco-m-four-crew-night-pc-20261221.png'))

        # 다시 주간으로 — 임시 패스 호환 확인
        await set_now(pg, '2026-12-21T03:00:00Z')
        sk = await pg.evaluate("() => window.shiftKeyOf(new Date())")
        await pg.evaluate("""([sk]) => {
          const c = { [sk]: { u_temp: { workerKey:'u_temp', fromZone:'pitch', toZone:'outbound', mode:'cover', grantedBy:'7777', grantedAt:Date.now(), expiresAt:Date.now()+3600000, active:true } } };
          localStorage.setItem('jisu-temp-zone-passes-v1', JSON.stringify(c));
          window.renderZoneAvatars();
        }""", [sk])
        await pg.wait_for_timeout(450)
        out_pass = await pg.evaluate(WORKERS_JS, 'outbound')
        pk = [x['key'] for x in out_pass]
        ptemp = [x for x in out_pass if x['key'] == 'u_temp']
        check('PC-10 임시 패스(대근) 호환 — 3조 휴무여도 유효한 패스 작업자 표시(temp)', ('u_temp' in pk and ptemp and ptemp[0]['temp']), out_pass)
        await pg.evaluate("() => { localStorage.removeItem('jisu-temp-zone-passes-v1'); window.renderZoneAvatars(); }")
        await pg.wait_for_timeout(300)

        # ══ ② #jgAdmin 소속 조 + 4조 2교대 편성 블록 ═══════════════════════════
        await pg.evaluate("() => window.JISU_LOGIN.openPanel()")
        await pg.wait_for_timeout(600)
        check('PC-11 관리자 창 열림 · 탭 2개 유지', await pg.evaluate("() => document.getElementById('jgAdmin').classList.contains('on') && document.querySelectorAll('#jgAdmin [data-jg-tab]').length === 2"))
        sel_pend = await pg.evaluate("() => { const s = document.querySelector('#jgAdmin select[data-jg-crew=\"u_pend\"]'); return s ? {val:s.value, opts:Array.from(s.options).map(o=>o.value)} : null; }")
        sel_out2 = await pg.evaluate("() => { const s = document.querySelector('#jgAdmin select[data-jg-crew=\"u_out2\"]'); return s ? {val:s.value, opts:Array.from(s.options).map(o=>o.value)} : null; }")
        check('PC-12 대기 신청자 소속 조 셀렉트 — 2조 표시 · 옵션 미지정/1~4조', sel_pend and sel_pend.get('val') == '2조' and sel_pend.get('opts') == ['', '1조', '2조', '3조', '4조'], sel_pend)
        check('PC-13 승인 작업자 소속 조 셀렉트 — u_out2 2조 표시', sel_out2 and sel_out2.get('val') == '2조', sel_out2)
        # 소속 조 변경 저장 (대기자 → 4조)
        await pg.evaluate("""() => { const s = document.querySelector('#jgAdmin select[data-jg-crew="u_pend"]'); s.value = '4조'; s.dispatchEvent(new Event('change', {bubbles:true})); }""")
        await pg.wait_for_timeout(450)
        stored_crew = await pg.evaluate("() => JSON.parse(localStorage.getItem('jisu-auth-users-v1')||'{}').u_pend?.crew")
        check('PC-14 소속 조 변경 저장 — 대기 신청자 4조로 저장', stored_crew == '4조', stored_crew)
        # 4조 2교대 블록
        blk = await pg.evaluate("( ) => { const d = document.querySelector('#jgAdmin .jg-shift-details'); if(!d) return null; return {open:d.hasAttribute('open'), rows:d.querySelectorAll('.jg-shift-row').length, opts:d.querySelectorAll('.jg-shift-opt').length, on:Array.from(d.querySelectorAll('.jg-shift-row')).map(r=>({crew:r.getAttribute('data-crew'), on:(r.querySelector('.jg-shift-opt.on')||{}).getAttribute ? r.querySelector('.jg-shift-opt.on').getAttribute('data-jg-shift-state') : null}))}; }")
        check('PC-15 4조 2교대 편성 블록 — 4행×6상태=24버튼 · 기본 선택(1조 주1·2조 야1·3조 휴1·4조 휴2)',
              blk and blk['open'] and blk['rows'] == 4 and blk['opts'] == 24 and {x['crew']: x['on'] for x in blk['on']} == {'1조':'주1','2조':'야1','3조':'휴1','4조':'휴2'}, blk)
        # 상태 선택 → 저장 (1조 야1, 2조 휴1, 3조 주2, 4조 휴2)
        await pg.evaluate("""() => {
          const pick = (c, s) => document.querySelector('.jg-shift-opt[data-jg-shift-crew="'+c+'"][data-jg-shift-state="'+s+'"]').click();
          pick('1조','야1'); pick('2조','휴1'); pick('3조','주2'); pick('4조','휴2');
        }""")
        await pg.wait_for_timeout(120)
        on_after = await pg.evaluate("() => Array.from(document.querySelectorAll('.jg-shift-row')).map(r=>[r.getAttribute('data-crew'), (r.querySelector('.jg-shift-opt.on')||{getAttribute(){return null}}).getAttribute('data-jg-shift-state')])")
        check('PC-16 상태 버튼 클릭 — 선택 표시 즉시 변경', dict(on_after) == {'1조':'야1','2조':'휴1','3조':'주2','4조':'휴2'}, on_after)
        await pg.evaluate("() => document.querySelector('#jgAdmin [data-jg-act=\"shift-save\"]').click()")
        await pg.wait_for_timeout(650)
        cfg_saved = await pg.evaluate("() => JSON.parse(localStorage.getItem('jisu-shift-config-v1')||'null')")
        check('PC-17 편성 저장 — anchorDate=오늘(교대일) 2026-12-21 · offsets 1조2/2조4/3조1/4조5',
              cfg_saved and cfg_saved.get('anchorDate') == '2026-12-21' and cfg_saved.get('offsets') == {'1조':2,'2조':4,'3조':1,'4조':5}, cfg_saved)
        badge2 = await pg.evaluate(BADGE_JS)
        out_after = [x['key'] for x in await pg.evaluate(WORKERS_JS, 'outbound')]
        hero_in_after = await pg.evaluate(HERO_JS, 'inbound')
        check('PC-18 저장 즉시 반영 — 주간 근무조 배지 3조(주2)', badge2.get('crews') == '3조', badge2)
        check('PC-19 저장 즉시 반영 — OUTBOUND 아바타 3조 u_out3·미지정만(1조 야1·2조 휴1 제외)', ('u_out3' in out_after and 'u_out0' in out_after and 'u_out1' not in out_after and 'u_out2' not in out_after), out_after)
        check('PC-20 저장 즉시 반영 — INBOUND 히어로 1·2조 모두 비근무 → 기본 이미지(default)', hero_in_after.get('source') == 'default' and hero_in_after.get('worker') is None, hero_in_after)
        # 스크린샷: 4조 2교대 블록 보이게 스크롤
        await pg.evaluate("() => { const d = document.querySelector('#jgAdmin .jg-shift-details'); if(d) d.scrollIntoView({block:'center'}); }")
        await pg.wait_for_timeout(350)
        await pg.screenshot(path=os.path.join(OUT, 'posco-m-four-crew-admin-shift-pc-20261221.png'))
        pc_overflow = await pg.evaluate("Math.max(0, Math.round(document.documentElement.scrollWidth - window.innerWidth))")
        check('PC-21 PC 가로 넘침 0', pc_overflow == 0, pc_overflow)
        await ctx.close()

        # ══ ③ 모바일 412×915 관리자 — 소속 조·4조 2교대 블록 ═══════════════════════
        ctx, pg = await new_page(browser, '412', {'width': 412, 'height': 915}, True, ADMIN_INIT)
        await pg.evaluate("() => window.JISU_LOGIN.openPanel()")
        await pg.wait_for_timeout(600)
        m_state = await pg.evaluate("""() => {
          const d = document.querySelector('#jgAdmin .jg-shift-details');
          const card = document.getElementById('jgAdminCard');
          const sels = document.querySelectorAll('#jgAdmin select[data-jg-crew]');
          const opts = d ? d.querySelectorAll('.jg-shift-opt') : [];
          const r = d ? d.getBoundingClientRect() : null;
          return { adminOn: document.getElementById('jgAdmin').classList.contains('on'), hasDetails: !!d, rows: d ? d.querySelectorAll('.jg-shift-row').length : 0, opts: opts.length,
            sels: sels.length, docOverflow: Math.max(0, Math.round(document.documentElement.scrollWidth - window.innerWidth)),
            cardOverflow: card ? Math.max(0, Math.round(card.scrollWidth - card.clientWidth)) : null };
        }""")
        check('M-1 412 관리자 창 — 소속 조 셀렉트(승인+대기)·편성 블록 4행 24버튼', m_state['adminOn'] and m_state['hasDetails'] and m_state['rows'] == 4 and m_state['opts'] == 24 and m_state['sels'] >= 4, m_state)
        check('M-2 412 관리자 창 가로 넘침 0', m_state['docOverflow'] == 0 and m_state['cardOverflow'] == 0, m_state)
        # 모바일에서도 편성 저장 동작
        await pg.evaluate("""() => {
          const pick = (c, s) => document.querySelector('.jg-shift-opt[data-jg-shift-crew="'+c+'"][data-jg-shift-state="'+s+'"]').click();
          pick('1조','주1'); pick('2조','야1'); pick('3조','휴1'); pick('4조','휴2');
        }""")
        await pg.wait_for_timeout(120)
        await pg.evaluate("() => document.querySelector('#jgAdmin [data-jg-act=\"shift-save\"]').click()")
        await pg.wait_for_timeout(650)
        cfg_m = await pg.evaluate("() => JSON.parse(localStorage.getItem('jisu-shift-config-v1')||'null')")
        check('M-3 412 편성 저장 — anchorDate 2026-12-21 · offsets 0/2/4/5', cfg_m and cfg_m.get('anchorDate') == '2026-12-21' and cfg_m.get('offsets') == {'1조':0,'2조':2,'3조':4,'4조':5}, cfg_m)
        await pg.evaluate("() => { const d = document.querySelector('#jgAdmin .jg-shift-details'); if(d) d.scrollIntoView({block:'start'}); }")
        await pg.wait_for_timeout(350)
        await pg.screenshot(path=os.path.join(OUT, 'posco-m-four-crew-admin-412-20261221.png'))
        m_overflow = await pg.evaluate("Math.max(0, Math.round(document.documentElement.scrollWidth - window.innerWidth))")
        check('M-4 412 가로 넘침 0', m_overflow == 0, m_overflow)
        await ctx.close()

        # ══ ④ 모바일 412 가입 신청 — 소속 조 선택 ═════════════════════════════════
        ctx, pg = await new_page(browser, 'enroll', {'width': 412, 'height': 915}, True, ENROLL_INIT, url=IDX + '?zone=outbound&enroll=1')
        enr = await pg.evaluate("""() => {
          const s = document.getElementById('jgEnrollCrew');
          return { exists: !!s, opts: s ? Array.from(s.options).map(o => ({v:o.value, t:o.textContent.trim()})) : [], name: !!document.getElementById('jgEnrollName') };
        }""")
        check('E-1 412 가입 신청 폼 — 소속 조 셀렉트(조 선택/1조~4조) 표시', enr['exists'] and [o['v'] for o in enr['opts']] == ['', '1조', '2조', '3조', '4조'] and enr['name'], enr['opts'])
        await pg.evaluate("""() => { const s = document.getElementById('jgEnrollCrew'); s.value = '2조'; s.dispatchEvent(new Event('change', {bubbles:true})); }""")
        await pg.wait_for_timeout(200)
        await pg.screenshot(path=os.path.join(OUT, 'posco-m-four-crew-enroll-412-20261221.png'))
        await pg.evaluate("""() => { const n = document.getElementById('jgEnrollName'); n.value = '테스트신청'; n.dispatchEvent(new Event('input', {bubbles:true})); }""")
        await pg.evaluate("""() => {
          /* 사진 파일 없이도 저장 경로를 확인하기 위해 로컬 파일선택 대신 submitEnroll API 로 같은 폼 상태(S.enrollCrew='2조')를 제출 */
          try { window.JISU_LOGIN.submitEnroll('테스트신청', __P__, '2조'); } catch(e) {}
        }""".replace('__P__', json.dumps(PHOTO_A)))
        await pg.wait_for_timeout(400)
        enr_saved = await pg.evaluate("() => { const us = JSON.parse(localStorage.getItem('jisu-auth-users-v1')||'{}'); const u = Object.values(us).find(x => x && x.name === '테스트신청'); return u ? { crew: u.crew, status: u.status } : null; }")
        check('E-2 가입 신청 저장 — users/{key}.crew = 2조 · pending', enr_saved and enr_saved.get('crew') == '2조' and enr_saved.get('status') == 'pending', enr_saved)
        await ctx.close()

        await browser.close()

    # ── 결과 집계 ─────────────────────────────────────────────────────────
    ok_n = sum(1 for r in RESULT if r['ok'])
    print('\n===== four-crew-shift QA %s — %d/%d PASS =====' % ('LIVE' if LIVE_MODE else 'LOCAL', ok_n, len(RESULT)))
    print('pageerror:', len([e for e in errors if 'pageerror' in e]), ' · console error:', len([e for e in errors if 'console' in e]))
    print('blocked(external aborted):', len(attempted), ' · blocked console:', len(blocked))
    for e in errors[:20]:
        print('ERROR:', e)
    outj = os.path.join(OUT, 'posco-m-four-crew-qa-%s-20261221.json' % ('live' if LIVE_MODE else 'local'))
    with open(outj, 'w', encoding='utf-8') as f:
        json.dump({'result': RESULT, 'errors': errors, 'blocked': blocked, 'attempted': attempted}, f, ensure_ascii=False, indent=1)
    print('saved', outj)
    if ok_n != len(RESULT) or errors:
        sys.exit(1)


if __name__ == '__main__':
    asyncio.run(main())
