# -*- coding: utf-8 -*-
"""POSCO-M 버그·에러 전수점검 + 자기개선 업데이트 + ✨ AI 정밀 분석 자동화 — 격리 Chromium 자가검증 (2026-12-18)

확인 항목 (PC 1440×900 · 모바일 412×915)
  A. 로그인/관리자 창: 관리자 세션 시드 → 대시보드 진입 · 관리자 창 열기 · 보고서 버튼 숨김(.jg-quick)
  B. 달력 모달: 열기 · PC 상단 정렬/모서리 × 스크롤 고정/클릭 닫기 · Escape 닫기 · 모바일 헤더 × 닫기
  C. 일괄등록: ✨ AI 정밀 분석 버튼 화면에서 숨김 · [날짜별 일괄 저장] 한 줄 채움 · 가로 넘침 0 · 스크린샷
  D. 날짜 파싱: 다음주 요일(다음 주 월요일 시작) · 괄호 분수((1/2)·(3/4)) 날짜 아님
  E. 엑셀/실적 생성: jisuExportWork(xlsx) · 실적 모달 · 금일 진행분 포함 토글 · PPT 확인창
  F. 자기개선/자가검증 게이트: jisuQuotaShield.selfAudit() 전건 PASS · status().v5Features/selfAudit
  G. 새 방문자 로그인 게이트: 스플래시/게이트 표시 · 페이지 예외 0
  H. 콘솔 error 0 · pageerror 0 (외부 CDN 차단에 따른 리소스 로드 실패만 별도 집계)

운영 Firebase·푸시·CDN 로 나가지 않는다(github.io 밖 http(s) 는 차단).

  LD_LIBRARY_PATH=/workspace/tmp/libs python3 work/self_improve_qa_20261218.py [--live]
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
    RESULT.append({'name': name, 'ok': bool(ok), 'detail': str(detail)[:500]})
    print(('OK   ' if ok else 'FAIL ') + name + ((' — ' + str(detail)[:240]) if detail else ''))


async def block(route):
    u = route.request.url
    if u.startswith(('file://', 'data:', 'blob:')) or (LIVE_MODE and u.startswith('https://coarfamily-cyber.github.io/')):
        await route.continue_()
    else:
        await route.abort()


ADMIN_SEED = """
try {
  localStorage.setItem('jisu-admin-session-v1', JSON.stringify({role:'dev', id:'7777', sid:'qa-dev-20261218', device:'desktop', at:Date.now()}));
  localStorage.setItem('jisu-user', '김지수');
  var d = new Date(Date.now() + 9*3600000);
  var y = d.getUTCFullYear(), m = String(d.getUTCMonth()+1).padStart(2,'0'), da = String(d.getUTCDate()).padStart(2,'0'), hh = d.getUTCHours();
  if (hh >= 8) sessionStorage.setItem('jisu-auto-excel-asked', y+'-'+m+'-'+da+(hh>=18?'-pm':'-am'));
} catch(e) {}
"""


async def run_view(browser, vw, vh, tag, errors, blocked):
    ctx = await browser.new_context(viewport={'width': vw, 'height': vh}, device_scale_factor=1,
                                    is_mobile=(tag == '412'), has_touch=(tag == '412'))
    pg = await ctx.new_page()
    pg.on('pageerror', lambda e: errors.append('%s-pageerror: %s' % (tag, e)))
    def on_console(m):
        if m.type == 'error':
            t = m.text[:200]
            if 'Failed to load resource' in t or 'ERR_FAILED' in t or 'net::ERR' in t:
                blocked.append('%s: %s' % (tag, t))
            elif (not LIVE_MODE) and ('CORS policy' in t or 'Fetch API cannot load' in t or 'Cross origin requests are only supported' in t):
                blocked.append('%s(file:// CORS): %s' % (tag, t[:120]))
            else:
                errors.append('%s-console: %s' % (tag, t))
    pg.on('console', on_console)
    await pg.route(re.compile(r'^https?://'), block)
    await pg.add_init_script(ADMIN_SEED)
    await pg.goto(IDX, wait_until='load')
    await pg.wait_for_timeout(2600)

    # A. 진입 상태
    st = await pg.evaluate("""() => ({
      pending: document.documentElement.classList.contains('jg-pending-lock'),
      gateOn: !!(document.getElementById('jgGate') && document.getElementById('jgGate').classList.contains('on')),
      clock: !!(document.getElementById('liveClock') && document.getElementById('liveClock').offsetWidth > 0),
      xlsxBtn: getComputedStyle(document.getElementById('xlsxDoneBtn')).display,
      perfBtn: getComputedStyle(document.getElementById('perfBtn')).display
    })""")
    check('%s-A1 대시보드 진입(잠금 해제·시계 보임)' % tag, (not st['pending']) and st['clock'] and not st['gateOn'], st)
    check('%s-A2 상단 엑셀·실적 버튼 숨김 유지' % tag, st['xlsxBtn'] == 'none' and st['perfBtn'] == 'none', st)

    # 관리자 창 열기 → 보고서 바로 열기 버튼 숨김 확인 → 닫기
    await pg.evaluate("() => { var b = document.getElementById('loginBtn'); if (b) b.click(); }")
    await pg.wait_for_timeout(500)
    adm = await pg.evaluate("""() => {
      var a = document.getElementById('jgAdmin');
      var q = document.querySelector('#jgAdmin .jg-quick');
      var qx = document.getElementById('jgQuickExcel'), qp = document.getElementById('jgQuickPerf');
      return { on: !!(a && a.classList.contains('on')),
               quick: q ? getComputedStyle(q).display : 'no-el',
               hasBtns: !!(qx && qp),
               quickVisible: qx ? (qx.getBoundingClientRect().width > 0) : false };
    }""")
    check('%s-A3 관리자 창 열림' % tag, adm['on'], adm)
    check('%s-A4 관리자 창 보고서·실적 버튼 숨김(DOM 유지)' % tag, adm['hasBtns'] and adm['quick'] == 'none' and not adm['quickVisible'], adm)
    await pg.evaluate("() => { var c = document.getElementById('jgClose'); if (c) c.click(); }")
    await pg.wait_for_timeout(350)

    # B. 달력 모달
    await pg.click('#liveClock')
    await pg.wait_for_timeout(500)
    cal = await pg.evaluate("""() => {
      var m = document.getElementById('calModal'), box = m.querySelector('.cal-box');
      var corner = document.getElementById('calCornerClose'), hc = document.getElementById('calClose');
      var side = document.getElementById('cmdSide');
      var br = box.getBoundingClientRect(), mr = m.getBoundingClientRect();
      return { open: !m.hidden, boxTop: Math.round(br.top), boxBottom: Math.round(br.bottom), boxLeft: Math.round(br.left),
               sideTop: side ? Math.round(side.getBoundingClientRect().top) : null,
               cornerDisp: getComputedStyle(corner).display, cornerR: corner.getBoundingClientRect().width,
               headCloseDisp: getComputedStyle(hc).display,
               scrollH: box.scrollHeight, clientH: box.clientHeight, mr: [Math.round(mr.left), Math.round(mr.top), Math.round(mr.width), Math.round(mr.height)] };
    }""")
    check('%s-B1 달력 모달 열림' % tag, cal['open'], cal)
    if tag == 'pc':
        check('pc-B2 달력 상단 = 사이드바 상단', abs(cal['boxTop'] - cal['sideTop']) <= 2, cal)
        check('pc-B3 모서리 × 보임 · 헤더 × 숨김', cal['cornerDisp'] == 'flex' and cal['cornerR'] >= 30 and cal['headCloseDisp'] == 'none', cal)
        # 스크롤 후에도 모서리 × 고정
        await pg.evaluate("() => { var b = document.querySelector('#calModal .cal-box'); b.scrollTop = b.scrollHeight; }")
        await pg.wait_for_timeout(250)
        sc = await pg.evaluate("""() => {
          var b = document.querySelector('#calModal .cal-box'), c = document.getElementById('calCornerClose');
          var br = b.getBoundingClientRect(), cr = c.getBoundingClientRect();
          return { scrollTop: Math.round(b.scrollTop), cornerTop: Math.round(cr.top), boxTop: Math.round(br.top),
                   inView: cr.top >= br.top - 2 && cr.bottom <= br.bottom + 2 && cr.width > 0 };
        }""")
        check('pc-B4 스크롤 후에도 모서리 × 고정', sc['inView'] and sc['cornerTop'] < sc['boxTop'] + 80, sc)
        await pg.click('#calCornerClose')
        await pg.wait_for_timeout(250)
        closed = await pg.evaluate("() => document.getElementById('calModal').hidden")
        check('pc-B5 모서리 × 클릭 → 닫힘', closed, closed)
        await pg.click('#liveClock')
        await pg.wait_for_timeout(250)
        await pg.keyboard.press('Escape')
        await pg.wait_for_timeout(200)
        escClosed = await pg.evaluate("() => document.getElementById('calModal').hidden")
        check('pc-B6 Escape → 닫힘', escClosed, escClosed)
    else:
        # 모서리 × 는 부모 .cal-corner-wrap 이 display:none — 버튼 자체 display 가 아니라 실제 보임 여부(폭 0)로 판정
        check('412-B2 모바일 헤더 × 보임 · 모서리 × 숨김', cal['headCloseDisp'] != 'none' and cal['cornerR'] == 0, cal)
        await pg.click('#calClose')
        await pg.wait_for_timeout(250)
        closed = await pg.evaluate("() => document.getElementById('calModal').hidden")
        check('412-B3 헤더 × 클릭 → 닫힘', closed, closed)

    # C. 일괄등록 화면
    await pg.click('#liveClock')
    await pg.wait_for_timeout(400)
    if tag == '412':
        vis = await pg.evaluate("() => { var b = document.getElementById('czBatchView'); return getComputedStyle(b).display !== 'none' && b.getBoundingClientRect().width > 0; }")
        if not vis:
            await pg.click('#czOpenBatchMobileBtn')
            await pg.wait_for_timeout(350)
    else:
        vis = await pg.evaluate("() => { var b = document.getElementById('czBatchView'); return getComputedStyle(b).display !== 'none' && b.getBoundingClientRect().width > 0; }")
        if not vis:
            await pg.evaluate("() => { if (window.jisuSetBatchView) window.jisuSetBatchView(true); }")
            await pg.wait_for_timeout(350)
    # 샘플 입력 — 미리보기까지 실제 화면다운 상태로 캡처
    today = await pg.evaluate("() => window.jisuKstYmd(new Date())")
    sample = today + ' | 출고 L1 18 TON\n' + today + ' | 입고 캡 640 EA (1/2)\n' + today + ' | 포장 2동 5 LOT'
    await pg.fill('#czBatchText', sample)
    await pg.dispatch_event('#czBatchText', 'input')
    await pg.wait_for_timeout(500)
    ui = await pg.evaluate("""() => {
      var ai = document.getElementById('czBatchAiBtn');
      var save = document.getElementById('czBatchSaveBtn'), cancel = document.getElementById('czBatchCancelBtn');
      var act = document.querySelector('#czBatchView .cz-batch-actions');
      var ar = act.getBoundingClientRect(), sr = save.getBoundingClientRect(), cr = cancel.getBoundingClientRect();
      var bv = document.getElementById('czBatchView');
      var modal = document.getElementById('calModal');
      return { aiDisp: getComputedStyle(ai).display, aiW: ai.getBoundingClientRect().width, aiDom: !!ai,
               saveDisp: getComputedStyle(save).display, saveText: save.textContent,
               act: [Math.round(ar.left), Math.round(ar.top), Math.round(ar.width), Math.round(ar.height)],
               save: [Math.round(sr.left), Math.round(sr.top), Math.round(sr.width), Math.round(sr.height)],
               cancel: [Math.round(cr.left), Math.round(cr.top), Math.round(cr.width), Math.round(cr.height)],
               sameRow: Math.abs(sr.top - cr.top) < 6, gap: Math.round(cr.left - sr.right),
               fits: sr.left >= ar.left - 1 && cr.right <= ar.right + 1,
               fillRatio: Math.round(sr.width / ar.width * 1000) / 1000,
               previewCount: document.getElementById('czBatchCountBadge').textContent,
               viewW: Math.round(bv.getBoundingClientRect().width), overflow: document.documentElement.scrollWidth - window.innerWidth,
               modalOverflow: modal.querySelector('.cal-box').scrollWidth - modal.querySelector('.cal-box').clientWidth };
    }""")
    check('%s-C1 ✨ AI 정밀 분석 버튼 화면에서 숨김(DOM 유지)' % tag, ui['aiDom'] and ui['aiDisp'] == 'none' and ui['aiW'] == 0, ui)
    cancel_shown = ui['cancel'][2] > 0
    if cancel_shown:
        layout_ok = ui['saveDisp'] != 'none' and ui['sameRow'] and ui['fits'] and ui['fillRatio'] >= 0.45 and 4 <= ui['gap'] <= 16
    else:
        # PC 는 취소 버튼이 원래 숨김(헤더 ×/Escape 로 닫음) → 저장 버튼이 한 줄 전체(100%)를 깔끔히 채운다
        layout_ok = ui['saveDisp'] != 'none' and ui['fits'] and ui['fillRatio'] >= 0.98
    check('%s-C2 [날짜별 일괄 저장] 이 한 줄을 깔끔히 채움' % tag, layout_ok,
          {k: ui[k] for k in ('act', 'save', 'cancel', 'sameRow', 'gap', 'fits', 'fillRatio')})
    check('%s-C3 일괄등록 미리보기 정상(3건)' % tag, ui['previewCount'] == '3건', ui['previewCount'])
    check('%s-C4 가로 넘침 0' % tag, ui['overflow'] <= 1 and ui['modalOverflow'] <= 1, [ui['overflow'], ui['modalOverflow']])
    shot = os.path.join(OUT, 'posco-m-self-improve-pc-20261218.png' if tag == 'pc' else 'posco-m-self-improve-412-20261218.png')
    await pg.screenshot(path=shot, full_page=False)
    check('%s-C5 스크린샷 저장' % tag, os.path.exists(shot) and os.path.getsize(shot) > 10000, shot)

    # D. 날짜 파싱 (분수·다음주 요일)
    d = await pg.evaluate("""(today) => {
      var api = window.jisuBatchApi;
      var g1 = api.parse('출고 L1 18 TON (1/2)', 'inbound');
      var g2 = api.parse('포장 2동 (3/4) 100 EA', 'inbound');
      var g3 = api.parse('출고 L1 18 TON (12/20)', 'inbound');
      var dt = new Date(today + 'T00:00:00Z'); var dow = dt.getUTCDay();
      var dtn = ((1 - dow + 7) % 7) || 7;
      var shift = function(n){ return new Date(Date.parse(today + 'T00:00:00Z') + n * 86400000).toISOString().slice(0,10); };
      var g4 = api.parse('다음주 월요일 출고 L1 18 TON', 'inbound');
      var g5 = api.parse('다음주 수요일 포장 2 LOT', 'inbound');
      return { frac1: g1[0].date, frac2: g2[0].date, real: g3[0].date, nextMon: g4[0].date, nextWed: g5[0].date,
               expMon: shift(dtn), expWed: shift(dtn + 2), today: today };
    }""", today)
    check('%s-D1 괄호 분수 (1/2)·(3/4) 는 날짜가 아니다' % tag, d['frac1'] == today and d['frac2'] == today, d)
    check('%s-D2 진짜 괄호 날짜 (12/20) 유지' % tag, d['real'].endswith('-12-20'), d['real'])
    check('%s-D3 다음주 월요일 = 다음 주 월요일' % tag, d['nextMon'] == d['expMon'], [d['nextMon'], d['expMon'], d['today']])
    check('%s-D4 다음주 수요일 = 다음 주 월요일 +2' % tag, d['nextWed'] == d['expWed'], [d['nextWed'], d['expWed']])

    # E. 엑셀·실적 생성
    exp = await pg.evaluate("""async (today) => {
      try {
        var r = await window.jisuExportWork({ day: today, download: false });
        var rep = window.__jisuLastReport || {};
        return { ok: !!(r && r.format === 'xlsx'), format: r && r.format, bytes: rep.bytes ? rep.bytes.length : 0 };
      } catch (e) { return { ok: false, err: String(e && e.message || e) }; }
    }""", today)
    check('%s-E1 엑셀 일일 보고서 생성' % tag, exp['ok'] and exp['bytes'] > 20000, exp)
    await pg.evaluate("() => { document.getElementById('perfBtn').click(); }")
    await pg.wait_for_timeout(600)
    pf = await pg.evaluate("""() => {
      var m = document.getElementById('perfModal'); var dbg = window.jisuPerfDebug ? window.jisuPerfDebug() : null;
      var pptBtn = document.getElementById('pfPptBtn');
      return { open: !m.hidden, dbg: dbg ? { sheets: dbg.sheets, includeLive: dbg.includeLive, work: dbg.work, mode: dbg.mode } : null,
               pptDisp: getComputedStyle(pptBtn).display, toggleDisp: getComputedStyle(document.getElementById('pfLiveToggle')).display };
    }""")
    check('%s-E2 실적 모달 열림 · 11장 이상 · 금일 진행분 토글' % tag, pf['open'] and pf['dbg'] and pf['dbg']['sheets'] >= 11 and pf['toggleDisp'] != 'none', pf)
    await pg.click('#pfLiveToggle')
    await pg.wait_for_timeout(500)
    liveOn = await pg.evaluate("() => { var d = window.jisuPerfDebug(); return d ? { includeLive: d.includeLive, pressed: document.getElementById('pfLiveToggle').getAttribute('aria-pressed'), sheets: d.sheets } : null; }")
    check('%s-E3 토글 켜면 금일 진행분 포함(실시간)' % tag, liveOn and liveOn['includeLive'] is True and liveOn['pressed'] == 'true' and liveOn['sheets'] >= 11, liveOn)
    await pg.click('#pfLiveToggle')
    await pg.wait_for_timeout(400)
    off = await pg.evaluate("() => ({ live: window.jisuPerfDebug().includeLive, pressed: document.getElementById('pfLiveToggle').getAttribute('aria-pressed') })")
    check('%s-E4 토글 다시 끄면 18시 마감 기준' % tag, off['live'] is False and off['pressed'] == 'false', off)
    # PPT 확인창 → 실제 생성까지 (다운로드 파일은 버림)
    await pg.evaluate("() => { document.getElementById('pfPptBtn').click(); }")
    await pg.wait_for_timeout(500)
    dlg = await pg.evaluate("""() => { var o = document.getElementById('dlConfirmModal'); return { open: !!(o && o.classList.contains('is-open')), title: document.getElementById('dlConfirmTitle') ? document.getElementById('dlConfirmTitle').textContent : '' }; }""")
    check('%s-E5 PPT 확인창(12장) 뜸 · 버튼은 숨김 상태' % tag, dlg['open'] and ('12장' in dlg['title']), dlg)
    if dlg['open']:
        await pg.evaluate("() => { window.__jisuPerfPpt = null; var b = document.getElementById('dlConfirmOk'); if (b) b.click(); }")
        ppt = None
        for _ in range(40):
            await pg.wait_for_timeout(300)
            ppt = await pg.evaluate("() => window.__jisuPerfPpt || null")
            if ppt:
                break
        check('%s-E5b PPT V2 12장 실제 생성' % tag, bool(ppt) and ppt.get('slides') == 12 and ppt.get('bytes', 0) > 100000, ppt)
    await pg.keyboard.press('Escape')
    await pg.wait_for_timeout(250)
    pfClosed = await pg.evaluate("() => document.getElementById('perfModal').hidden")
    check('%s-E6 Escape 로 실적 모달 닫힘' % tag, pfClosed, pfClosed)

    # F. 자기개선·자가검증 게이트
    aud = await pg.evaluate("""() => {
      var sh = window.jisuQuotaShield; if (!sh) return null;
      var a = sh.selfAudit ? sh.selfAudit() : null;
      var s = sh.status ? sh.status() : null;
      return { audit: a, status: s ? { v5: s.v5Features, selfAudit: s.selfVerification && s.selfVerification.selfAudit,
               ver: s.engineVersion, v4: s.v4Features } : null,
               verifyBatch: (function(){ try { var r = sh.verifyAndRepairBatch([{date:'2026-13-40', target:'outbound', kind:'instruction', text:'L1 18 TON'}], 'L1 18 TON', 'local'); return r && r.verification ? r.verification.score : null; } catch(e){ return 'ERR:'+e; } })() };
    }""")
    check('%s-F1 자기개선 자가진단 전건 PASS' % tag, aud and aud['audit'] and aud['audit']['failed'] == 0 and aud['audit']['total'] >= 4, aud and aud['audit'])
    check('%s-F2 status() v5Features·selfAudit 노출 · engineVersion 유지' % tag,
          aud and aud['status'] and aud['status']['ver'] == '2026.12.17-si-v4' and 'self-improve-audit' in (aud['status']['v5'] or [])
          and aud['status']['selfAudit'] and aud['status']['selfAudit']['failed'] == 0, aud and aud['status'])
    check('%s-F3 verifyAndRepairBatch 자가검증 동작' % tag, aud and isinstance(aud['verifyBatch'], (int, float)), aud and aud['verifyBatch'])

    await ctx.close()
    return True


async def run_guest(browser, vw, vh, errors):
    """새 방문자(세션 없음) — 로그인 V2 스플래시 또는 로그인 게이트가 뜨고 페이지 예외 0."""
    ctx = await browser.new_context(viewport={'width': vw, 'height': vh}, device_scale_factor=1,
                                    is_mobile=(vw < 900), has_touch=(vw < 900))
    pg = await ctx.new_page()
    local_errs = []
    pg.on('pageerror', lambda e: errors.append('guest-pageerror: %s' % e))
    def guest_console(m):
        if m.type != 'error':
            return
        t = m.text[:200]
        if 'Failed to load resource' in t or 'ERR_FAILED' in t or 'net::ERR' in t:
            return
        if (not LIVE_MODE) and ('CORS policy' in t or 'Fetch API cannot load' in t or 'Cross origin requests are only supported' in t):
            return
        errors.append('guest-console(%d): %s' % (vw, t))
    pg.on('console', guest_console)
    await pg.route(re.compile(r'^https?://'), block)
    await pg.goto(IDX, wait_until='load')
    await pg.wait_for_timeout(2400)
    g = await pg.evaluate("""() => {
      var sp = document.getElementById('jgSplashV2'), gt = document.getElementById('jgGate');
      var vis = function(el){ return !!(el && getComputedStyle(el).display !== 'none' && el.getBoundingClientRect().width > 0); };
      return { splash: vis(sp), gate: vis(gt), pending: document.documentElement.classList.contains('jg-pending-lock'),
               loginBtn: !!document.getElementById('loginBtn') };
    }""")
    check('guest-%d 로그인 스플래시/게이트 표시 · 잠금 정상' % vw, (g['splash'] or g['gate']) and not g['pending'], g)
    await pg.screenshot(path=os.path.join(OUT, 'posco-m-self-improve-guest-%d-20261218.png' % vw), full_page=False)
    await ctx.close()


async def run_auto_ai(browser, errors, blocked):
    """자동 ✨ AI 정밀 분석 — Gemini 키가 있을 때 붙여넣기/입력 뒤 스스로 1회 호출해 미리보기를 보완하는지 (격리 응답)."""
    ctx = await browser.new_context(viewport={'width': 1440, 'height': 900}, device_scale_factor=1)
    pg = await ctx.new_page()
    pg.on('pageerror', lambda e: errors.append('autoai-pageerror: %s' % e))
    def on_console(m):
        if m.type != 'error':
            return
        t = m.text[:200]
        if 'Failed to load resource' in t or 'ERR_FAILED' in t or 'net::ERR' in t:
            blocked.append('autoai: ' + t)
        elif (not LIVE_MODE) and ('CORS policy' in t or 'Fetch API cannot load' in t or 'Cross origin requests are only supported' in t):
            blocked.append('autoai(file:// CORS): ' + t[:120])
        else:
            errors.append('autoai-console: ' + t)
    pg.on('console', on_console)
    from datetime import datetime, timezone, timedelta
    today = datetime.now(timezone(timedelta(hours=9))).strftime('%Y-%m-%d')
    gem = []
    async def route_auto(route):
        u = route.request.url
        if 'generativelanguage.googleapis.com' in u:
            gem.append(u)
            body = json.dumps({'candidates': [{'content': {'parts': [{'text': json.dumps({'items': [
                {'date': today, 'target': 'packaging', 'kind': 'instruction', 'text': '포장 2 LOT'}]}, ensure_ascii=False)}]}}]}, ensure_ascii=False)
            await route.fulfill(status=200, content_type='application/json', body=body)
            return
        if u.startswith(('file://', 'data:', 'blob:')) or (LIVE_MODE and u.startswith('https://coarfamily-cyber.github.io/')):
            await route.continue_()
        else:
            await route.abort()
    await pg.route(re.compile(r'^https?://'), route_auto)
    await pg.add_init_script(ADMIN_SEED + "\ntry{localStorage.setItem('jisu-gemini-key','AIzaTESTKEY');}catch(e){}")
    await pg.goto(IDX, wait_until='load')
    await pg.wait_for_timeout(2500)
    await pg.click('#liveClock')
    await pg.wait_for_timeout(450)
    vis = await pg.evaluate("() => { var b = document.getElementById('czBatchView'); return getComputedStyle(b).display !== 'none' && b.getBoundingClientRect().width > 0; }")
    if not vis:
        await pg.evaluate("() => { if (window.jisuSetBatchView) window.jisuSetBatchView(true); }")
        await pg.wait_for_timeout(300)
    sample = today + ' | 출고 L1 18 TON\n' + today + ' | 입고 캡 640 EA'
    await pg.fill('#czBatchText', sample)
    await pg.dispatch_event('#czBatchText', 'paste')
    await pg.wait_for_timeout(1700)
    st = await pg.evaluate("""() => ({ ai: window.jisuBatchApi.aiState(), note: document.getElementById('czBatchAiNote').textContent,
      aiTag: !!document.querySelector('#czBatchPreview .cal-tag.ai'), btnDisp: getComputedStyle(document.getElementById('czBatchAiBtn')).display,
      auto: window.__jisuBatchAutoAi ? window.__jisuBatchAutoAi.state() : null,
      preview: window.jisuBatchPreviewData().reduce(function(s,g){ return s + g.items.length; }, 0) }) """)
    check('autoai-1 Gemini 키 있으면 입력 후 자동 1회 호출', len(gem) == 1, len(gem))
    check('autoai-2 자동 분석 결과가 미리보기에 보완됨(1건·[AI] 배지)', st['ai']['armed'] and st['ai']['added'] == 1 and st['aiTag'] and st['preview'] == 3, st)
    check('autoai-3 자동 완료 문구 · 버튼은 화면에서 숨김', ('자동 분배 완료' in st['note']) and st['btnDisp'] == 'none', st)
    await pg.dispatch_event('#czBatchText', 'input')
    await pg.wait_for_timeout(1400)
    check('autoai-4 같은 글자 재입력에는 추가 호출 0(과도한 API 호출 방지)', len(gem) == 1, len(gem))
    await ctx.close()


async def main():
    errors, blocked = [], []
    async with async_playwright() as p:
        browser = await p.chromium.launch(args=['--no-sandbox'])
        await run_view(browser, 1440, 900, 'pc', errors, blocked)
        await run_view(browser, 412, 915, '412', errors, blocked)
        await run_auto_ai(browser, errors, blocked)
        await run_guest(browser, 1440, 900, errors)
        await run_guest(browser, 412, 915, errors)
        await browser.close()
    check('H1 pageerror 0', len([e for e in errors if 'pageerror' in e]) == 0, [e for e in errors if 'pageerror' in e])
    check('H2 콘솔 error 0 (차단 CDN 리소스 실패 제외)', len([e for e in errors if 'console' in e]) == 0, [e for e in errors if 'console' in e])
    total = len(RESULT); ok = len([r for r in RESULT if r['ok']])
    print('\nTOTAL %d / PASS %d / FAIL %d' % (total, ok, total - ok))
    print('blocked-resource (external CDN 차단) %d건' % len(blocked))
    out = {'mode': 'live' if LIVE_MODE else 'local', 'url': IDX, 'total': total, 'passed': ok, 'failed': total - ok,
           'results': RESULT, 'errors': errors, 'blocked': blocked[:20]}
    with open(os.path.join(OUT, 'posco-m-self-improve-qa-20261218%s.json' % ('-live' if LIVE_MODE else '')), 'w', encoding='utf-8') as f:
        json.dump(out, f, ensure_ascii=False, indent=1)
    sys.exit(0 if ok == total else 1)


if __name__ == '__main__':
    asyncio.run(main())
