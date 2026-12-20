# -*- coding: utf-8 -*-
"""POSCO-M 일괄등록 파서 패치(기간전개·천단위쉼표·단위) — 격리 Chromium 라이브 QA

패치 zip: posco-m-jisu-patch-20261220-30a8badc... (JISU/index.html, 935c5f7 기반)
확인 항목
  L1. 라이브 페이지 로드 · 관리자 세션 · 달력 → 일괄등록 미리보기 열림
  L2. 라이브 소스에 패치 4곳 반영(parseBatchDateRange · isPureBracketHdr · 천 단위 쉼표 정규식 · LOT/BAG/PLT)
  L3. 기간 범위 헤더 12/21~12/23 → 미리보기 3개 날짜 그룹(21·22·23일) × 2항목
  L4. 연말 해넘김 12/29~1/2 → 5개 날짜 그룹(12/29·30·31·1/1·1/2)
  L5. 14일 상한 12/1~12/31 → 14개 날짜 그룹(12/1~12/14)
  L6. 대괄호 태그 줄 — [긴급] 포장3동 5 LOT · [공지] 내일 14시 안전교육 · [긴급] 피치 점검 이 헤더로 삼켜지지 않음
  L7. 천 단위 쉼표 — 1,200kg · 18,000 EA · 파렛트 1,152 EA(=4대) 가 잘리지 않음
  L8. 단위 정규화 — 3로트→3 LOT · 10백→10 BAG · 2파렛트→2 PLT
  L9. 라이브 localBatchItems(폴백 파서)도 같은 4케이스 동작
  E.  pageerror 0 · 콘솔 error 0(차단 외부 제외) · 운영 DB 쓰기·실제 /api/push·ntfy 요청 0 (모든 외부 route.abort)
  S.  스크린샷 — PC 1440×900 · 모바일 412×915 미리보기 화면

  로컬(기본): https://coarfamily-cyber.github.io/POSCO-M/JISU/ 요청을 로컬 저장소 파일로 응답(격리).
  라이브: --live 를 붙이면 실제 GitHub Pages 라이브를 연다(외부는 그대로 차단).
    LD_LIBRARY_PATH=/workspace/tmp/libs python3 work/batch_parser_range_comma_qa_20261220.py --live
"""
import asyncio, json, os, re, sys
from datetime import datetime, timezone, timedelta
from playwright.async_api import async_playwright

ROOT = '/workspace/repos/POSCO-M'
LIVE = '--live' in sys.argv
ORIGIN = 'https://coarfamily-cyber.github.io/POSCO-M/JISU/'
OUT = '/workspace/downloads'
os.makedirs(OUT, exist_ok=True)
RESULT = []

KST_DT = datetime.now(timezone.utc) + timedelta(hours=9)
KST = KST_DT.strftime('%Y-%m-%d')
YR = KST_DT.year
TMR = (KST_DT + timedelta(days=1)).strftime('%Y-%m-%d')


def init_admin():
    return ("try{"
            "var d=new Date(Date.now()+9*3600000);"
            "sessionStorage.setItem('jisu-auto-excel-asked',d.getUTCFullYear()+'-'+String(d.getUTCMonth()+1).padStart(2,'0')+'-'+String(d.getUTCDate()).padStart(2,'0')+(d.getUTCHours()>=18?'-pm':'-am'));"
            "localStorage.setItem('jisu-admin-session-v1',JSON.stringify({role:'dev',id:'7777',sid:'qa-batch-parser-20261220',device:'desktop',at:1}));"
            "localStorage.setItem('jisu-user','김지수');"
            "}catch(e){}")


def check(name, ok, detail=''):
    RESULT.append({'name': name, 'ok': bool(ok), 'detail': str(detail)[:900]})
    print(('OK   ' if ok else 'FAIL ') + name + ((' — ' + str(detail)[:260]) if detail else ''))


PREVIEW_JS = r"""() => {
  const data = (typeof window.jisuBatchPreviewData === 'function') ? window.jisuBatchPreviewData() : [];
  const groups = Array.from(document.querySelectorAll('#czBatchPreview .cz-batch-group')).map(g => ({
    title: ((g.querySelector('.cz-batch-group-title b') || {}).textContent || '').trim(),
    items: Array.from(g.querySelectorAll('.cz-batch-item')).map(it => ({
      zone: (it.querySelector('.cz-batch-zone') || {}).value || '',
      targetTag: ((it.querySelector('.cz-batch-target-tag') || {}).textContent || '').trim(),
      text: ((it.querySelector('.cz-batch-txt') || {}).textContent || '').trim(),
      urgent: !!it.querySelector('.urg-tag'),
      notice: !!it.querySelector('.cal-tag.n'),
      memo: !!it.querySelector('.cal-tag.m'),
      off: it.classList.contains('is-off'),
      qty: ((it.querySelector('.cz-batch-qty') || {}).textContent || '').trim()
    }))
  }));
  const modal = document.getElementById('calModal');
  const bv = document.getElementById('czBatchView');
  return {
    data, groups,
    count: document.querySelectorAll('#czBatchPreview .cz-batch-item').length,
    modalOpen: !!(modal && !modal.hidden),
    batchDisplay: bv ? getComputedStyle(bv).display : null,
    warnings: (typeof window.jisuBatchWarnings === 'function') ? window.jisuBatchWarnings() : [],
    overflow: Math.max(0, Math.round(document.documentElement.scrollWidth - window.innerWidth))
  };
}"""

LOCAL_PROBE_JS = r"""(yr) => {
  const sh = window.jisuQuotaShield;
  if (!sh || typeof sh.localBatchItems !== 'function') return {missing: true};
  const L = (t) => { try { return JSON.parse(JSON.stringify(sh.localBatchItems(t, 'inbound') || [])); } catch (e) { return 'ERR ' + e.message; } };
  const r = {};
  const ra = L('12/21~12/23\n입고 PP 10톤\n출고 L1 18 TON');
  r.rangeDates = Array.isArray(ra) ? Array.from(new Set(ra.map(x => x.date))) : ra;
  r.rangeCount = Array.isArray(ra) ? ra.length : -1;
  const rb = L('12/29~1/2\n입고 PP 10톤');
  r.yearDates = Array.isArray(rb) ? rb.map(x => x.date) : rb;
  const rc = L('12/1~12/31\n입고 PP 10톤');
  r.capCount = Array.isArray(rc) ? rc.length : -1;
  r.capFirst = Array.isArray(rc) && rc[0] ? rc[0].date : null;
  r.capLast = Array.isArray(rc) && rc[rc.length - 1] ? rc[rc.length - 1].date : null;
  const r2 = L('[긴급] 포장3동 5 LOT\n[공지] 내일 14시 안전교육\n[긴급] 피치 점검');
  r.bracket = Array.isArray(r2) ? r2.map(x => ({date: x.date, target: x.target, kind: x.kind, urgent: !!x.urgent, text: x.text})) : r2;
  const r3 = L('입고 1,200kg PP\n입고 18,000 EA\n출고 파렛트 1,152 EA\n입고 12,345,678 EA');
  r.comma = Array.isArray(r3) ? r3.map(x => x.text) : r3;
  const r4 = L('포장 3로트\n입고 10백\n출고 2파렛트');
  r.units = Array.isArray(r4) ? r4.map(x => ({target: x.target, text: x.text})) : r4;
  return r;
}"""


async def main():
    errors, blocked, attempted = [], [], []

    async def route_handler(route):
        req = route.request
        u = req.url
        if LIVE:
            if u.startswith(ORIGIN):
                await route.continue_()
                return
        else:
            if u.startswith(ORIGIN):
                rel = u[len(ORIGIN):].split('?')[0].split('#')[0] or 'index.html'
                fp = os.path.join(ROOT, 'JISU', rel)
                if os.path.isfile(fp):
                    ct = 'text/html; charset=utf-8' if fp.endswith('.html') else ('application/javascript; charset=utf-8' if fp.endswith('.js') else ('application/json' if fp.endswith('.json') or fp.endswith('.webmanifest') else 'application/octet-stream'))
                    with open(fp, 'rb') as f:
                        await route.fulfill(status=200, content_type=ct, body=f.read())
                    return
        if u.startswith(('data:', 'blob:', 'about:')):
            await route.continue_()
            return
        attempted.append({'m': req.method, 'u': u[:200]})
        await route.abort()

    def wire(pg, tag):
        pg.on('pageerror', lambda e, t=tag: errors.append('%s-pageerror: %s' % (t, e)))

        def on_console(m, t=tag):
            if m.type == 'error':
                txt = m.text[:200]
                if 'Failed to load resource' in txt or 'ERR_FAILED' in txt or 'net::ERR' in txt or 'ERR_ABORTED' in txt:
                    blocked.append('%s: %s' % (t, txt))
                else:
                    errors.append('%s-console: %s' % (t, txt))
        pg.on('console', on_console)

    async def kill_pwa(pg):
        try:
            await pg.evaluate("() => { const b = document.getElementById('jisuPwaBanner'); if (b && b.parentNode) b.parentNode.removeChild(b); }")
        except Exception:
            pass

    async def new_page(browser, tag, vp, url, mobile=False):
        ctx = await browser.new_context(viewport=vp, device_scale_factor=2 if mobile else 1, is_mobile=mobile, has_touch=mobile)
        pg = await ctx.new_page()
        wire(pg, tag)
        await pg.route(re.compile(r'^https?://'), route_handler)
        await pg.add_init_script(init_admin())
        await pg.goto(url, wait_until='load')
        await pg.wait_for_timeout(4200)
        await kill_pwa(pg)
        return ctx, pg

    async def open_batch(pg):
        await pg.evaluate("() => { const c = document.getElementById('liveClock'); if (c) c.click(); }")
        await pg.wait_for_timeout(450)
        await pg.evaluate("() => { if (window.jisuSetBatchView) window.jisuSetBatchView(true); }")
        await pg.wait_for_timeout(450)

    async def set_text(pg, txt, wait=450):
        await pg.evaluate("""(t) => {
          const ta = document.getElementById('czBatchText');
          ta.value = t;
          ta.dispatchEvent(new Event('input', { bubbles: true }));
        }""", txt)
        await pg.wait_for_timeout(wait)
        return await pg.evaluate(PREVIEW_JS)

    async def main_async(browser):
        # ══ A. PC 1440×900 관리자 ══════════════════════════════════════════════════
        ctx, pg = await new_page(browser, 'pc-admin', {'width': 1440, 'height': 900}, ORIGIN, mobile=False)

        async def audit(pg, tag):
            info = await pg.evaluate("""() => {
              const scripts = Array.from(document.scripts).map(s => s.textContent || '').join('\\n');
              const meta = document.querySelector('meta[name="jisu-build"]');
              return {
                srcRange: scripts.indexOf('function parseBatchDateRange(lineStr)') >= 0,
                srcBracket: scripts.indexOf('var isPureBracketHdr') >= 0 && scripts.indexOf('isPureBracketHdr || isSymbolHdr') >= 0,
                srcComma: scripts.indexOf(')?|,(?!') >= 0 && scripts.indexOf('{3}(?!') >= 0,
                srcLots: scripts.indexOf('롯트|로트|lot') >= 0,
                srcBag: scripts.indexOf('백|bag') >= 0,
                srcPlt: scripts.indexOf('plt|파렛트|팔레트') >= 0,
                build: meta ? meta.content : null,
                hasBatchApi: !!(window.jisuBatchApi && typeof window.jisuBatchApi.parse === 'function'),
                hasLocal: !!(window.jisuQuotaShield && typeof window.jisuQuotaShield.localBatchItems === 'function')
              };
            }""")
            return info

        a = await audit(pg, 'pc')
        check('L2-1 라이브 소스에 패치 4곳 반영(parseBatchDateRange·isPureBracketHdr·천단위 쉼표 보호·LOT/BAG/PLT)',
              a['srcRange'] and a['srcBracket'] and a['srcComma'] and a['srcLots'] and a['srcBag'] and a['srcPlt'], a)
        check('L2-2 일괄등록 API(jisuBatchApi.parse)·폴백 파서(jisuQuotaShield.localBatchItems) 노출 · meta jisu-build 유지',
              a['hasBatchApi'] and a['hasLocal'] and a['build'] == '202612161040', a)

        await open_batch(pg)
        p0 = await pg.evaluate(PREVIEW_JS)
        check('L1-1 PC 달력·일괄등록 미리보기 열림(모달)', p0['modalOpen'] and p0['batchDisplay'] != 'none', {'modal': p0['modalOpen'], 'disp': p0['batchDisplay']})

        # ── L3. 12/21~12/23 기간 전개 ──
        p = await set_text(pg, '12/21~12/23\n입고 PP 10톤\n출고 L1 18 TON')
        d3 = [g['date'] for g in p['data']]
        want3 = ['%d-12-21' % YR, '%d-12-22' % YR, '%d-12-23' % YR]
        ok3 = (d3 == want3 and all(len(g['items']) == 2 and any(i['target'] == 'inbound' and 'PP 10 TON' in i['text'] for i in g['items'])
                                  and any(i['target'] == 'outbound:L1' and 'L1 18 TON' in i['text'] for i in g['items']) for g in p['data'])
               and len(p['groups']) == 3 and p['count'] == 6)
        check('L3 기간 범위 12/21~12/23 → 미리보기 3일(21·22·23일) × 2항목 = 6건 · 각 날짜 입고 PP 10 TON + 출고 L1 18 TON',
              ok3, {'dates': d3, 'groups': [g['title'] for g in p['groups']], 'count': p['count'], 'items': [[str(i.get('target')) + '|' + str(i.get('text')) for i in g['items']] for g in p['data']]})
        check('L3-DOM 미리보기 날짜 제목 12월 21일·22일·23일 표시', all(any(('%d월 %d일' % (12, dd)) in g['title'] for g in p['groups']) for dd in (21, 22, 23)),
              [g['title'] for g in p['groups']])

        # ── L4. 12/29~1/2 연말 해넘김 ──
        p = await set_text(pg, '12/29~1/2\n입고 PP 10톤')
        want4 = ['%d-12-29' % YR, '%d-12-30' % YR, '%d-12-31' % YR, '%d-01-01' % (YR + 1), '%d-01-02' % (YR + 1)]
        d4 = [g['date'] for g in p['data']]
        check('L4 연말 해넘김 12/29~1/2 → 미리보기 5일(12/29·30·31·1/1·1/2) · 각 입고 PP 10 TON',
              d4 == want4 and all(len(g['items']) == 1 and 'PP 10 TON' in g['items'][0]['text'] for g in p['data']) and p['count'] == 5,
              {'dates': d4, 'groups': [g['title'] for g in p['groups']], 'count': p['count']})

        # ── L5. 12/1~12/31 14일 상한 ──
        p = await set_text(pg, '12/1~12/31\n입고 PP 10톤')
        want5 = ['%d-12-%02d' % (YR, dd) for dd in range(1, 15)]
        d5 = [g['date'] for g in p['data']]
        check('L5 14일 상한 12/1~12/31 → 미리보기 14일(12/1~12/14)에서 끊김',
              d5 == want5 and p['count'] == 14, {'count': p['count'], 'first': d5[:2], 'last': d5[-2:]})

        # ── L6. 대괄호 태그 줄 ──
        p = await set_text(pg, '[긴급] 포장3동 5 LOT\n[공지] 내일 14시 안전교육\n[긴급] 피치 점검')
        items6 = [(g['date'], i) for g in p['data'] for i in g['items']]
        dom6 = [i for g in p['groups'] for i in g['items']]
        urg6 = [i for d, i in items6 if i['target'] == 'packaging-d' and i.get('urgent') and '5 LOT' in i['text']]
        ntc6 = [i for d, i in items6 if d == TMR and i['target'] == '*' and i.get('kind') == 'notice' and '14시 안전교육' in i['text']]
        ptc6 = [i for d, i in items6 if i['target'] == 'pitch' and i.get('urgent') and '점검' in i['text']]
        check('L6-1 [긴급] 포장3동 5 LOT 이 헤더로 삼켜지지 않고 포장3동·긴급·5 LOT 로 미리보기 등록',
              len(urg6) == 1, {'items': [(d, i['target'], i.get('urgent'), i['text']) for d, i in items6], 'urgent': urg6})
        check('L6-2 [공지] 내일 14시 안전교육 이 내일(12/21) 전구역 공지로 등록', len(ntc6) == 1, {'today': KST, 'tmr': TMR, 'items': [(d, i['target'], i.get('kind'), i['text']) for d, i in items6]})
        check('L6-3 [긴급] 피치 점검 이 피치·긴급으로 등록', len(ptc6) == 1, ptc6)
        check('L6-DOM 미리보기 행에 긴급 배지·공지 태그 표시 · 총 3건',
              any(i['urgent'] for i in dom6) and any(i['notice'] for i in dom6) and p['count'] == 3,
              {'count': p['count'], 'dom': [(i['zone'], i['urgent'], i['notice'], i['text']) for i in dom6]})
        # 미리보기 스크린샷용으로 12/21~12/23 + 케이스 합친 화면은 아래 PC 스크린샷에서 다시 입력

        # ── L7. 천 단위 쉼표 ──
        p = await set_text(pg, '입고 1,200kg PP\n입고 18,000 EA\n출고 파렛트 1,152 EA\n입고 12,345,678 EA')
        t7 = [i['text'] for g in p['data'] for i in g['items']]
        ok7 = (len(t7) == 4 and any('1,200 KG' in t for t in t7) and any('18,000 EA' in t for t in t7)
               and any('파렛트 4대' in t for t in t7) and any('12,345,678 EA' in t for t in t7)
               and not any(t.strip() in ('1', '18', '12') for t in t7))
        check('L7 천 단위 쉼표 보호 — 1,200 KG · 18,000 EA · 파렛트 1,152 EA→4대 · 12,345,678 EA 로 미리보기',
              ok7, {'texts': t7, 'count': p['count']})

        # ── L8. 단위 정규화 ──
        p = await set_text(pg, '포장 3로트\n입고 10백\n출고 2파렛트')
        items8 = [(g['date'], i) for g in p['data'] for i in g['items']]
        t8 = [i['text'] for d, i in items8]
        z8 = [i['target'] for d, i in items8]
        ok8 = (len(items8) == 3 and any('3 LOT' in t for t in t8) and any('10 BAG' in t for t in t8) and any('2 PLT' in t for t in t8)
               and not any(('로트' in t or '백' in t or '파렛트' in t) for t in t8))
        check('L8 단위 정규화 — 3로트→3 LOT · 10백→10 BAG · 2파렛트→2 PLT 로 미리보기',
              ok8, {'texts': t8, 'zones': z8})

        # ── L9. 라이브 폴백 파서(localBatchItems) 패치 동작 ──
        lp = await pg.evaluate(LOCAL_PROBE_JS, YR)
        ok_l8 = (not lp.get('missing') and lp.get('rangeDates') == want3 and lp.get('yearDates') == want4
                 and lp.get('capCount') == 14 and lp.get('capFirst') == '%d-12-01' % YR and lp.get('capLast') == '%d-12-14' % YR)
        br = lp.get('bracket') or []
        ok_l6 = (isinstance(br, list) and len(br) == 3 and br[0].get('target') == 'packaging-d' and br[0].get('urgent') and '5 LOT' in br[0].get('text', '')
                 and br[1].get('date') == TMR and br[1].get('target') == '*' and br[1].get('kind') == 'notice' and '14시 안전교육' in br[1].get('text', '')
                 and br[2].get('target') == 'pitch' and br[2].get('urgent'))
        cm = lp.get('comma') or []
        ok_l7 = (isinstance(cm, list) and len(cm) == 4 and any('1,200 KG' in t for t in cm) and any('18,000 EA' in t for t in cm)
                 and any('파렛트 4대' in t for t in cm) and any('12,345,678 EA' in t for t in cm))
        un = lp.get('units') or []
        ut = [x.get('text', '') for x in un] if isinstance(un, list) else []
        ok_lu = (isinstance(un, list) and len(un) == 3 and any('3 LOT' in t for t in ut) and any('10 BAG' in t for t in ut) and any('2 PLT' in t for t in ut))
        check('L9-1 라이브 localBatchItems 기간 전개(12/21~23 · 12/29~1/2 · 14일 상한) 패치 동작', ok_l8,
              {'range': lp.get('rangeDates'), 'year': lp.get('yearDates'), 'cap': [lp.get('capCount'), lp.get('capFirst'), lp.get('capLast')]})
        check('L9-2 라이브 localBatchItems 대괄호 태그 줄 처리', ok_l6, br)
        check('L9-3 라이브 localBatchItems 천 단위 쉼표 보호', ok_l7, cm)
        check('L9-4 라이브 localBatchItems 단위 정규화', ok_lu, un)

        # ── S. PC 스크린샷 — 기간 전개 + 케이스가 보이도록 12/21~12/23 미리보기 ──
        p = await set_text(pg, '12/21~12/23\n입고 PP 10톤\n출고 L1 18 TON')
        await pg.evaluate("() => { const v = document.getElementById('czBatchView'); if (v && v.scrollIntoView) v.scrollIntoView({ block: 'start' }); const pv = document.getElementById('czBatchPreview'); if (pv) pv.scrollTop = 0; }")
        await pg.wait_for_timeout(350)
        shot_pc = os.path.join(OUT, 'posco-m-batch-parser-range-pc-20261220.png')
        await pg.screenshot(path=shot_pc)
        check('S-1 PC 1440×900 라이브 미리보기 스크린샷 저장', os.path.getsize(shot_pc) > 10000, shot_pc)
        check('A-OVF PC 가로 넘침 0', p['overflow'] == 0, {'overflow': p['overflow']})
        await ctx.close()

        # ══ B. 모바일 412×915 관리자 ══════════════════════════════════════════════
        ctx, pg = await new_page(browser, 'm412-admin', {'width': 412, 'height': 915}, ORIGIN, mobile=True)
        await open_batch(pg)
        pm = await set_text(pg, '12/21~12/23\n[긴급] 포장3동 5 LOT\n입고 1,200kg PP\n출고 파렛트 1,152 EA\n포장 3로트', wait=700)
        check('M-1 412 미리보기 열림 · 가로 넘침 0', pm['modalOpen'] and pm['overflow'] == 0 and pm['count'] >= 5,
              {'count': pm['count'], 'overflow': pm['overflow'], 'dates': [g['date'] for g in pm['data']]})
        await pg.evaluate("() => { const v = document.getElementById('czBatchView'); if (v && v.scrollIntoView) v.scrollIntoView({ block: 'start' }); const pv = document.getElementById('czBatchPreview'); if (pv) pv.scrollTop = 0; }")
        await pg.wait_for_timeout(350)
        shot_m = os.path.join(OUT, 'posco-m-batch-parser-range-comma-412-20261220.png')
        await pg.screenshot(path=shot_m)
        check('S-2 모바일 412×915 라이브 미리보기 스크린샷 저장', os.path.getsize(shot_m) > 10000, shot_m)
        await ctx.close()
        await browser.close()

    async with async_playwright() as p:
        browser = await p.chromium.launch(args=['--no-sandbox'])
        await main_async(browser)

    skip_hosts = ('fonts.googleapis.com', 'fonts.gstatic.com', 'wttr.in', 'api.met.no', 'generativelanguage.googleapis.com')
    op_attempts = [a for a in attempted if not any(k in a['u'] for k in skip_hosts)]
    push_attempts = [a for a in attempted if any(k in a['u'] for k in ('/api/push', 'ntfy.sh'))]
    db_write_attempts = [a for a in attempted if a['m'] in ('PUT', 'POST', 'PATCH', 'DELETE') and ('firebase' in a['u'] or 'firebasedatabase' in a['u'] or ('jisu' in a['u'].lower() and 'github.io' not in a['u']))]
    check('E-1 pageerror 0 · 콘솔 error 0(차단 외부 제외)', len(errors) == 0, errors[:5])
    check('E-2 운영 DB 쓰기·실제 /api/push·ntfy 요청 0 (모든 외부 route.abort — 서버 도달 없음)',
          len(push_attempts) == 0 and len(db_write_attempts) == 0,
          {'blocked_total': len(attempted), 'push': push_attempts[:5], 'db_write': db_write_attempts[:5], 'sample_blocked': [a['m'] + ' ' + a['u'][:80] for a in attempted[:8]]})
    outj = '/workspace/tmp/batch_parser_range_comma_qa_20261220_result%s.json' % ('_live' if LIVE else '')
    with open(outj, 'w', encoding='utf-8') as f:
        json.dump({'live': LIVE, 'url': ORIGIN, 'kst': KST, 'result': RESULT, 'errors': errors, 'blocked': blocked[:20], 'attempted': attempted[:50]}, f, ensure_ascii=False, indent=1)
    fails = [r for r in RESULT if not r['ok']]
    print('\n== %d checks · %d PASS · %d FAIL == (live=%s)' % (len(RESULT), len(RESULT) - len(fails), len(fails), LIVE))
    for r in fails[:20]:
        print('FAILED:', r['name'], r['detail'][:200])
    print('result json:', outj)
    sys.exit(0 if not fails else 1)


if __name__ == '__main__':
    asyncio.run(main())
