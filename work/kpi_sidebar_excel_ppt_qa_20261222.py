# -*- coding: utf-8 -*-
"""POSCO-M 12-22 — 사이드바 KPI 제거 & 일일 엑셀·주월간 PPT 교대 KPI 세밀화 — 격리 Chromium QA

확인 항목 (PC 1440×900 · 모바일 412×915, 외부 요청 전부 abort · 운영 DB 쓰기 0·실제 푸시 0)
  A  PC 1440 — 사이드바에 교대 KPI 요약/링크(#shiftCompletionSummary·.scs-kpi·#pfKpiLink) 없음 · 근무조 배지(#shiftCrewBadge) 정상
     · 배지 아래 바로 유틸 버튼 행(sideToolsRow/이월) · 가로 넘침 0 · 실적 창 상단에 KPI 링크 없음(pfPptBtn 유지)
     · 비서실장 말풍선 KPI 바로 확인하기 동작(코드) 유지
  B  PC 1440 — 일일 엑셀 실제 생성(exportWork → collect → generate): 4조_교대_KPI 시트 + 구역 K~N열(소속 조·교대 구분·이월 횟수·긴급 여부)
     · 조별 KPI(등록·완료·진행중·대기·이월·긴급·완료율·이월률·주력 구역 Top2·현재 교대 상태) · 구역×교대조 교차 요약
     · 자동 인사이트 · 0건 모델 NaN/undefined 0 · openpyxl 로드 경고 0 · 17시트
  C  PC 1440 — 주간·월간 PPT 실제 생성(실적 모달 → PPT → 확인): 12장 · 슬라이드 6 세밀 KPI(조별 막대·미니 표·양방향 밸런스·자동 인사이트)
     · 슬라이드 2 요약 카드/박스 조별 인사이트 · PPTX XML 파싱 오류 0 · 슬라이드 6 텍스트 겹침 0·범위 내
     · jisuPerfDebug().crews 세밀 필드(working·pending·urgent·carrySum·shiftDay·shiftNight·avgCarry·zoneDone)
  D  모바일 412×915 — 사이드바 KPI 없음 · 근무조 배지·유틸 행 유지 · 가로 넘침 0 · 실적 모달 07(KPI) 시트 표 렌더 · 가로 넘침 0
  E  pageerror 0 · 콘솔 error 0(차단 외부 제외) · firebaseio/ntfy/api/push 요청 0
  S  스크린샷·산출물 저장(downloads/posco-m-sidebar-no-kpi-*-20261222.png · posco-m-perf-crew-kpi-pc-20261222.png
     · posco-m-kpi-excel-20261222.xlsx · posco-m-kpi-ppt-20261222.pptx · *-structure-20261222.txt)
  L  --live : 라이브 SHA256 == 로컬 + 라이브 DOM 검사

  로컬: LD_LIBRARY_PATH=/workspace/tmp/libs python3 work/kpi_sidebar_excel_ppt_qa_20261222.py
  라이브: LD_LIBRARY_PATH=/workspace/tmp/libs python3 work/kpi_sidebar_excel_ppt_qa_20261222.py --live
"""
import asyncio, base64, hashlib, json, os, re, sys, time, urllib.request
from playwright.async_api import async_playwright

ROOT = '/workspace/repos/POSCO-M'
LIVE = '--live' in sys.argv
ORIGIN = 'https://coarfamily-cyber.github.io/POSCO-M/JISU/'
OUT = '/workspace/downloads'
os.makedirs(OUT, exist_ok=True)
RESULT = []
TODAY = time.strftime('%Y-%m-%d', time.gmtime(time.time() + 9 * 3600))


def check(name, ok, detail=''):
    RESULT.append({'name': name, 'ok': bool(ok), 'detail': str(detail)[:1600]})
    print(('OK   ' if ok else 'FAIL ') + name + ((' — ' + str(detail)[:320]) if detail else ''))


def init_dashboard():
    return """
(function(){
try{
  var k = new Date(Date.now()+9*3600*1000);
  var day = k.getUTCFullYear()+'-'+String(k.getUTCMonth()+1).padStart(2,'0')+'-'+String(k.getUTCDate()).padStart(2,'0');
  sessionStorage.setItem('jisu-auto-excel-asked', day + (k.getUTCHours()>=18?'-pm':'-am'));
  localStorage.setItem('jisu-admin-session-v1', JSON.stringify({role:'dev', id:'7777', sid:'qa-kpi-nokpi-20261222', device:'desktop', at:1}));
  if(sessionStorage.getItem('qa_kpi_nokpi_seeded_20261222')) return;
  sessionStorage.setItem('qa_kpi_nokpi_seeded_20261222','1');
  localStorage.setItem('jisu-user','김지수');
  localStorage.removeItem('jisu-chief-key');
  /* 교대 KPI 검증용 금일 기록 9건 (1조·2조·3조·4조·미지정, 완료·작업중·대기·이월·긴급·주간/야간) */
  var at = day.slice(5,7)+'. '+day.slice(8,10)+'. ';
  localStorage.setItem('jisu-commands-v1', JSON.stringify([
    {id:'qc1', target:'outbound:RAS-2', kind:'instruction', text:'RAS-2 12 TON 상차', done:12, completed:true, completedAt:'11:00', by:'이일조', crew:'1조', at:at+'09:00', day:day, closed:true},
    {id:'qc2', target:'inbound:HH', kind:'instruction', text:'HH 24 TON 입고', done:24, completed:true, completedAt:'12:00', by:'이일조', crew:'1조', at:at+'10:00', day:day, closed:true},
    {id:'qc3', target:'outbound:L1', kind:'instruction', text:'L1 8 TON', done:4, working:true, by:'이일조', crew:'1조', at:at+'20:00', day:day, closed:true},
    {id:'qc4', target:'packaging', kind:'instruction', text:'포장 2동 5 TON', done:5, completed:true, completedAt:'20:00', by:'박이조', crew:'2조', at:at+'19:00', day:day, closed:true},
    {id:'qc5', target:'packaging-d', kind:'instruction', text:'파렛트 차재 5 TON', done:2, carried:true, carryCount:2, carryFrom:'qc0', origDay:'2026-12-21', urgent:true, by:'박이조', crew:'2조', at:at+'21:00', day:day, closed:true},
    {id:'qc6', target:'pitch', kind:'instruction', text:'분쇄 10 BAG', done:10, completed:true, completedAt:'10:00', by:'최삼조', crew:'3조', at:at+'08:30', day:day, closed:true},
    {id:'qc7', target:'production-a', kind:'instruction', text:'A라인 20 TON', done:0, by:'정사조', crew:'4조', at:at+'14:00', day:day, closed:true},
    {id:'qc8', target:'environment', kind:'instruction', text:'메인통로 청소', by:'김지수', at:at+'11:00', day:day, closed:true},
    {id:'qc9', target:'inbound', kind:'instruction', text:'이월 자재 5 TON', done:1, carried:true, carryCount:1, carryFrom:'qc00', origDay:'2026-12-21', by:'최삼조', crew:'3조', at:at+'22:00', day:day, closed:true}
  ]));
  localStorage.setItem('jisu-memos-v1','[]');
  localStorage.setItem('jisu-schedule-v1','[]');
  localStorage.setItem('jisu-auth-users-v1','{}');
}catch(e){}
})();
"""


SIDEBAR_PROBE = """() => {
  const side = document.getElementById('cmdSide');
  const badge = document.getElementById('shiftCrewBadge');
  const tools = document.getElementById('sideToolsRow');
  const br = badge ? badge.getBoundingClientRect() : null;
  const tr = tools ? tools.getBoundingClientRect() : null;
  const toolsKids = tools ? Array.from(tools.children).map(e => e.id || e.className || e.tagName) : [];
  const sideKids = side ? Array.from(side.children).map(e => e.id || e.className || e.tagName) : [];
  return {
    hasSummary: !!document.getElementById('shiftCompletionSummary'),
    hasPfKpi: !!document.getElementById('pfKpiLink'),
    scsKpiCount: document.querySelectorAll('.scs-kpi').length,
    compSummaryCss: Array.from(document.querySelectorAll('style')).some(s => /shift-comp-summary/.test(s.textContent || '')),
    sideHasKpiText: !!(side && /교대 KPI|scs-kpi|shiftCompletionSummary/.test(side.innerHTML || '')),
    badgeExists: !!badge,
    badgeText: badge ? (badge.innerText || '').trim() : '',
    badgeRect: br ? {l:Math.round(br.left),t:Math.round(br.top),r:Math.round(br.right),b:Math.round(br.bottom),w:Math.round(br.width),h:Math.round(br.height)} : null,
    toolsRect: tr ? {l:Math.round(tr.left),t:Math.round(tr.top),r:Math.round(tr.right),b:Math.round(tr.bottom),w:Math.round(tr.width),h:Math.round(tr.height)} : null,
    badgeAboveTools: !!(br && tr && (br.bottom <= tr.top + 1)),
    toolsKids: toolsKids,
    sideKids: sideKids.slice(0, 14),
    overflow: Math.max(0, Math.round(document.documentElement.scrollWidth - window.innerWidth)),
    vw: window.innerWidth
  };
}"""

PERF_PROBE = """() => {
  const modal = document.getElementById('perfModal');
  const top = modal ? modal.querySelector('.perf-top') : null;
  const kpiLinks = modal ? modal.querySelectorAll('a[href*="admin-kpi-kakao"], #pfKpiLink, .pf-kpi-link, .scs-kpi').length : -1;
  const pptBtn = document.getElementById('pfPptBtn');
  const sheets = Array.from(document.querySelectorAll('#pfSlide .jpr-sheet'));
  const s7 = sheets[7], s8 = sheets[8];
  const tbl7 = s7 ? s7.querySelector('table.jpr-tbl') : null;
  const tblRows = tbl7 ? tbl7.querySelectorAll('tbody tr').length : 0;
  const tblHead = tbl7 ? Array.from(tbl7.querySelectorAll('thead th')).map(th => th.textContent.trim()) : [];
  return {
    open: !!(modal && !modal.hidden),
    kpiLinks: kpiLinks,
    pptBtn: !!(pptBtn && pptBtn.offsetParent !== null),
    topText: top ? top.innerText : '',
    sheets: sheets.length,
    s7Text: s7 ? (s7.innerText || '').slice(0, 4000) : '',
    s8Text: s8 ? (s8.innerText || '').slice(0, 400) : '',
    tblRows: tblRows,
    tblHead: tblHead,
    overflow: Math.max(0, Math.round(document.documentElement.scrollWidth - window.innerWidth))
  };
}"""


async def main():
    errors, blocked, attempted = [], [], []

    async def route_handler(route):
        req = route.request
        u = req.url
        if LIVE and u.startswith(ORIGIN):
            await route.continue_()
            return
        if not LIVE and u.startswith(ORIGIN):
            rel = u[len(ORIGIN):].split('?')[0].split('#')[0] or 'index.html'
            fp = os.path.join(ROOT, 'JISU', rel)
            if os.path.isfile(fp):
                ct = ('text/html; charset=utf-8' if fp.endswith('.html') else
                      'application/javascript; charset=utf-8' if fp.endswith('.js') else
                      'application/json' if fp.endswith(('.json', '.webmanifest')) else
                      'image/png' if fp.endswith('.png') else
                      'image/webp' if fp.endswith('.webp') else
                      'image/svg+xml' if fp.endswith('.svg') else 'application/octet-stream')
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

    async def open_dash(ctx, tag, wait=4200):
        pg = await ctx.new_page()
        wire(pg, tag)
        await pg.add_init_script(init_dashboard())
        await pg.goto(ORIGIN + '?qa=' + str(int(time.time())), wait_until='load')
        await pg.wait_for_timeout(wait)
        try:
            await pg.evaluate("() => { const b = document.getElementById('jisuPwaBanner'); if (b && b.parentNode) b.parentNode.removeChild(b); }")
        except Exception:
            pass
        await pg.wait_for_timeout(250)
        return pg

    async def bytes_b64(pg, expr):
        return await pg.evaluate("""async () => {
          const bytes = await (async () => { %s })();
          let s = ''; const chunk = 0x8000;
          for (let i = 0; i < bytes.length; i += chunk) s += String.fromCharCode.apply(null, bytes.subarray(i, i + chunk));
          return btoa(s);
        }""" % expr)

    def py_xlsx(path):
        import zipfile, warnings
        import xml.etree.ElementTree as ET
        from openpyxl import load_workbook
        z = zipfile.ZipFile(path); bad = []
        for n in z.namelist():
            if n.endswith('.xml') or n.endswith('.rels'):
                try:
                    ET.fromstring(z.read(n))
                except Exception as e:
                    bad.append(n + ': ' + str(e))
        warnings.simplefilter('error')
        err = ''
        info = {}
        try:
            wb = load_workbook(path)
            ws = wb['4조_교대_KPI']
            rows = {}
            for r in range(1, ws.max_row + 1):
                vals = {}
                for c in range(1, ws.max_column + 1):
                    cell = ws.cell(r, c); v = cell.value
                    if v is not None: vals[cell.coordinate] = v
                if vals: rows[r] = vals
            shK = wb['출고']
            info = {
                'sheets': wb.sheetnames, 'dims': ws.dimensions,
                'zh': {c: shK[c + '4'].value for c in 'KLMN'},
                'k5': [shK[c + '5'].value for c in 'KLMN'],
                'k6': [shK[c + '6'].value for c in 'KLMN'],
                'k7': [shK[c + '7'].value for c in 'KLMN'],
                'i6': [wb['입고'][c + '6'].value for c in 'KLMN'],
                'r6': [rows[6].get(c) for c in ['A6', 'B6', 'C6', 'D6', 'E6', 'F6', 'G6', 'H6', 'I6', 'J6', 'K6', 'L6', 'Q6']],
                'r7': [rows[7].get(c) for c in ['A7', 'B7', 'C7', 'F7', 'G7', 'J7', 'K7']],
                'r8': [rows[8].get(c) for c in ['A8', 'B8', 'C8', 'F8', 'J8', 'K8']],
                'r9': [rows[9].get(c) for c in ['A9', 'B9', 'F9']],
                'r10': [rows[10].get(c) for c in ['A10', 'B10', 'E10', 'Q10']],
                'r11': [rows[11].get(c) for c in ['A11', 'B11', 'C11', 'F11', 'G11', 'J11', 'K11']],
                'r14': [rows[14].get(c) for c in ['A14', 'B14', 'E14', 'H14', 'K14', 'N14', 'Q14']],
                'r16': [rows[16].get(c) for c in ['A16', 'B16', 'C16', 'D16', 'E16', 'F16', 'Q16', 'R16']],
                'r17': [rows[17].get(c) for c in ['A17', 'E17', 'F17', 'H17', 'J17', 'N17', 'P17', 'R17']],
                'r30': [rows[30].get(c) for c in ['A30', 'B30', 'E30', 'H30', 'K30', 'N30', 'R30']],
                'ins': [rows[33].get('A33'), rows[34].get('A34'), rows[35].get('A35')],
                'fmtJ6': ws['J6'].number_format, 'fmtQ16': ws['Q16'].number_format,
                'zmerges': [str(x) for x in shK.merged_cells.ranges],
                'hyperlinks': [(h.ref, h.location) for h in getattr(ws, '_hyperlinks', [])],
                'raw_nan': ('NaN' in z.read('xl/worksheets/sheet18.xml').decode('utf-8')) or ('undefined' in z.read('xl/worksheets/sheet18.xml').decode('utf-8'))
            }
        except Exception as e:
            import traceback
            err = str(e) + ' ' + traceback.format_exc()[-600:]
        return {'bad': bad, 'err': err, 'info': info}

    def py_pptx(path):
        import zipfile
        import xml.etree.ElementTree as ET
        NS = {'p': 'http://schemas.openxmlformats.org/presentationml/2006/main', 'a': 'http://schemas.openxmlformats.org/drawingml/2006/main'}
        z = zipfile.ZipFile(path); bad = []
        for n in z.namelist():
            if n.endswith('.xml') or n.endswith('.rels'):
                try:
                    ET.fromstring(z.read(n))
                except Exception as e:
                    bad.append(n + ': ' + str(e))
        slides = sorted([n for n in z.namelist() if n.startswith('ppt/slides/slide') and n.endswith('.xml')])

        def shapes(sn):
            root = ET.fromstring(z.read('ppt/slides/slide%d.xml' % sn)); out = []
            for el in root.find('.//p:spTree', NS):
                tag = el.tag.split('}')[1]
                if tag in ('sp', 'graphicFrame', 'cxnSp', 'pic'):
                    off = el.find('.//a:off', NS); ext = el.find('.//a:ext', NS)
                    if off is None or ext is None: continue
                    txt = ''.join(t.text or '' for t in el.findall('.//a:t', NS))
                    out.append({'tag': tag, 'x': int(off.get('x')), 'y': int(off.get('y')), 'w': int(ext.get('cx')), 'h': int(ext.get('cy')), 'txt': txt,
                                'name': el.find('.//p:cNvPr', NS).get('name')})
            return out

        def overlaps(T):
            ov = []
            for i in range(len(T)):
                for j in range(i + 1, len(T)):
                    a, b = T[i], T[j]
                    if not (a['x'] + a['w'] <= b['x'] or b['x'] + b['w'] <= a['x'] or a['y'] + a['h'] <= b['y'] or b['y'] + b['h'] <= a['y']):
                        ov.append((a['txt'][:18], b['txt'][:18]))
            return ov
        res = {'bad': bad, 'slides': slides, 'sizes': {}}
        for sn in (2, 6):
            sh = shapes(sn); T = [s for s in sh if s['txt'] and s['tag'] in ('sp', 'graphicFrame')]
            res['sizes'][sn] = {'count': len(sh), 'texts': [s['txt'] for s in T],
                                'oob': [(s['name'], s['txt'][:20]) for s in sh if s['tag'] != 'cxnSp' and (s['x'] < 0 or s['y'] < 0 or s['x'] + s['w'] > 12192000 or s['y'] + s['h'] > 6858000)],
                                'overlaps': overlaps(T)}
        return res

    async with async_playwright() as p:
        browser = await p.chromium.launch(args=['--no-sandbox'])

        # ══ A. PC 1440×900 ═══════════════════════════════════════════════════
        ctx = await new_ctx(browser, {'width': 1440, 'height': 900}, False)
        pg = await open_dash(ctx, 'pc-dash')
        sb = await pg.evaluate(SIDEBAR_PROBE)
        check('A-1 PC — 사이드바 교대 KPI 요약/링크 제거 · 근무조 배지 유지 · 배지 바로 아래 유틸 행 · 가로 넘침 0',
              (not sb['hasSummary']) and (not sb['hasPfKpi']) and sb['scsKpiCount'] == 0 and (not sb['compSummaryCss']) and (not sb['sideHasKpiText'])
              and sb['badgeExists'] and len(sb['badgeText']) > 3 and sb['badgeAboveTools'] and sb['overflow'] == 0
              and sb['sideKids'][:4].count('shiftCrewBadge') == 1,
              {'sideKids': sb['sideKids'], 'badge': sb['badgeText'], 'badgeRect': sb['badgeRect'], 'toolsRect': sb['toolsRect'], 'toolsKids': sb['toolsKids'], 'overflow': sb['overflow']})

        shot_pc = os.path.join(OUT, 'posco-m-sidebar-no-kpi-pc-20261222.png')
        await pg.screenshot(path=shot_pc)
        check('S-1 PC 1440 사이드바 스크린샷 저장', os.path.getsize(shot_pc) > 8000, shot_pc)

        # 실적 창 열기
        await pg.evaluate("() => window.jisuPerfOpen()")
        await pg.wait_for_timeout(700)
        pf = await pg.evaluate(PERF_PROBE)
        check('A-2 PC 실적 창 — 상단 교대 KPI 링크 없음 · PPT 버튼 유지 · 11시트 렌더 · 07 KPI 표(조·등록·완료율·이월·긴급·주야) 렌더',
              pf['open'] and pf['kpiLinks'] == 0 and pf['pptBtn'] and pf['sheets'] == 11 and pf['tblRows'] >= 4
              and all(h in pf['tblHead'] for h in ['조', '등록', '완료율', '이월률', '긴급', '주·야 비중'])
              and '최다 처리 조' in pf['s7Text'] and '이월 집중 조' in pf['s7Text'],
              {'kpiLinks': pf['kpiLinks'], 'sheets': pf['sheets'], 'tblRows': pf['tblRows'], 'tblHead': pf['tblHead'], 'top': pf['topText'][:120]})

        # 07 KPI 시트 화면으로 스크롤 후 스크린샷
        await pg.evaluate("() => { const s = document.querySelectorAll('#pfSlide .jpr-sheet')[7]; if (s) s.scrollIntoView({block:'start'}); }")
        await pg.wait_for_timeout(350)
        shot_kpi = os.path.join(OUT, 'posco-m-perf-crew-kpi-pc-20261222.png')
        await pg.screenshot(path=shot_kpi)
        check('S-2 PC 1440 실적 07 조별 KPI 시트 스크린샷 저장', os.path.getsize(shot_kpi) > 8000, shot_kpi)
        await pg.click('#pfClose')
        await pg.wait_for_timeout(250)

        # ══ B. PC — 일일 엑셀 실제 생성 ═══════════════════════════════════════════
        exp = await pg.evaluate("async (today) => { const r = await window.jisuExportWork({day: today, download:false}); return r; }", TODAY)
        await pg.wait_for_timeout(600)
        xbytes_b64 = await bytes_b64(pg, "return window.__jisuLastReport.bytes;")
        xlsx_path = os.path.join(OUT, 'posco-m-kpi-excel-20261222.xlsx')
        with open(xlsx_path, 'wb') as f: f.write(base64.b64decode(xbytes_b64))
        xinfo = py_xlsx(xlsx_path)
        xi = xinfo['info']
        check('B-1 PC 일일 엑셀 — 17시트 · XML 오류 0 · openpyxl 경고 0 · 4조_교대_KPI(A1:R38) · NaN/undefined 0',
              (exp or {}).get('format') == 'xlsx' and not xinfo['bad'] and xinfo['err'] == '' and len(xi.get('sheets', [])) == 17
              and '4조_교대_KPI' in xi.get('sheets', []) and xi.get('dims') == 'A1:R38' and xi.get('raw_nan') is False,
              {'fmt': (exp or {}).get('format'), 'filename': (exp or {}).get('filename'), 'bad': xinfo['bad'][:2], 'err': xinfo['err'][:200], 'sheets': len(xi.get('sheets', [])), 'dims': xi.get('dims')})
        check('B-2 PC 일일 엑셀 — 구역 시트 K~N열 헤더(소속 조·교대 구분·이월 횟수·긴급 여부) + 값(1조/주간·야간·3조/야간·이월1) + 제목 병합 A1:N1',
              xi.get('zh') == {'K': '소속 조', 'L': '교대 구분', 'M': '이월 횟수', 'N': '긴급 여부'}
              and xi.get('k5') == ['1조', '주간 08~18', 0, None] and xi.get('k6') == ['1조', '야간 18~08', 0, None]
              and xi.get('i6') == ['3조', '야간 18~08', 1, None]
              and 'A1:N1' in xi.get('zmerges', []) and 'A2:N2' in xi.get('zmerges', []),
              {'zh': xi.get('zh'), 'k5': xi.get('k5'), 'k6': xi.get('k6'), 'i6': xi.get('i6'), 'merges': xi.get('zmerges')})
        r6 = xi.get('r6', [None]*13); r11 = xi.get('r11', [None]*7)
        check('B-3 PC 일일 엑셀 — 4조_교대_KPI 조별 KPI(1조·2조·3조·4조·미지정·전체) · 완료율/이월률 % · 주력 구역 Top2 · 현재 교대 상태',
              r6[:11] == ['1조', 3, 2, 1, 0, 0, 0, 2, 1, 0.6666666666666666, 0] and r6[11] == '출고 2건 · 입고 1건' and r6[12] == '주2'
              and xi.get('r7') == ['2조', 2, 1, 1, 1, 0.5, 0.5] and xi.get('r8') == ['3조', 2, 1, 1, 0.5, 0.5]
              and xi.get('r9') == ['4조', 1, 0] and xi.get('r10') == ['미지정', 1, 1, '-']
              and r11[:5] == ['전체 합계', 9, 4, 2, 1] and abs(r11[5] - 4/9) < 1e-9 and abs(r11[6] - 2/9) < 1e-9
              and xi.get('fmtJ6') == '0.0%' and xi.get('fmtQ16') == '0.0%',
              {'r6': xi.get('r6'), 'r7': xi.get('r7'), 'r8': xi.get('r8'), 'r9': xi.get('r9'), 'r10': xi.get('r10'), 'r11': xi.get('r11'), 'fmt': xi.get('fmtJ6')})
        check('B-4 PC 일일 엑셀 — 구역×교대조 교차 요약(등록·완료·잔여) + 전체 합계 + 자동 인사이트(최다 처리/이월 집중/미지정 비율) + 돌아가기 링크',
              xi.get('r14') == ['구역', '1조', '2조', '3조', '4조', '미지정', '구역 합계'] and xi.get('r16') == ['출고', 2, 1, 1, 0, 0, 0.5, 1]
              and xi.get('r17') == ['입고', 0, 0, 1, 1, 0, 0, 1] and xi.get('r30') == ['전체 합계 (14개 구역)', 3, 2, 2, 1, 1, 5]
              and any('최다 처리 조: 1조 — 완료 2건 / 등록 3건 (완료율 66.7%) · 주력 출고 2건 · 입고 1건' in str(x) for x in xi.get('ins', []))
              and any('이월 집중 조: 2조 — 이월 1건 (이월률 50.0% · 누적 이월 2회)' in str(x) for x in xi.get('ins', []))
              and any('미지정 비율: 11.1% (1/9건)' in str(x) for x in xi.get('ins', [])),
              {'r14': xi.get('r14'), 'r16': xi.get('r16'), 'r17': xi.get('r17'), 'r30': xi.get('r30'), 'ins': xi.get('ins'), 'links': xi.get('hyperlinks')})
        # 구조 요약 저장
        with open(os.path.join(OUT, 'posco-m-kpi-excel-structure-20261222.txt'), 'w', encoding='utf-8') as f:
            f.write('POSCO-M 일일 엑셀 구조 검증 요약 (%s)\n' % TODAY)
            f.write('시트(%d): %s\n' % (len(xi.get('sheets', [])), ', '.join(xi.get('sheets', []))))
            f.write('4조_교대_KPI 범위: %s · 완료율 서식 %s · 구역 완료율 서식 %s\n' % (xi.get('dims'), xi.get('fmtJ6'), xi.get('fmtQ16')))
            f.write('구역 K~N 헤더: %s\n' % xi.get('zh'))
            f.write('출고 1행 K~N: %s / 2행: %s\n' % (xi.get('k5'), xi.get('k6')))
            for k in ('r6', 'r7', 'r8', 'r9', 'r10', 'r11', 'r14', 'r16', 'r17', 'r30', 'ins'):
                f.write('%s: %s\n' % (k, xi.get(k)))

        # ══ C. PC — 주간·월간 PPT 실제 생성 ══════════════════════════════════════
        await pg.evaluate("() => window.jisuPerfOpen()")
        await pg.wait_for_timeout(600)
        dbg = await pg.evaluate("() => window.jisuPerfDebug()")
        c1 = next((c for c in (dbg or {}).get('crews', []) if c.get('key') == '1조'), {})
        c2 = next((c for c in (dbg or {}).get('crews', []) if c.get('key') == '2조'), {})
        check('C-1 PC 보고서 crews 세밀 필드 — 1조(등록3·완료2·작업중1·주간2·야간1·zoneDone) · 2조(이월1·긴급1·누적2·평균2·야간2)',
              c1.get('n') == 3 and c1.get('done') == 2 and c1.get('working') == 1 and c1.get('pending') == 0 and c1.get('shiftDay') == 2 and c1.get('shiftNight') == 1
              and (c1.get('zoneDone') or {}).get('outbound') == 1 and (c1.get('zoneDone') or {}).get('inbound') == 1
              and c2.get('n') == 2 and c2.get('done') == 1 and c2.get('carry') == 1 and c2.get('urgent') == 1
              and c2.get('carrySum') == 2 and c2.get('avgCarry') == 2 and c2.get('shiftNight') == 2 and c2.get('shiftDay') == 0,
              {'c1': c1, 'c2': c2})
        await pg.click('#pfPptBtn')
        await pg.wait_for_timeout(400)
        await pg.click('#dlConfirmOk')
        for _ in range(90):
            if await pg.evaluate("() => !!window.__jisuPerfPpt"): break
            await pg.wait_for_timeout(150)
        ppt_info = await pg.evaluate("() => window.__jisuPerfPpt")
        pbytes_b64 = await bytes_b64(pg, "const b = await window.__jisuPerfPptBlob.arrayBuffer(); return new Uint8Array(b);")
        pptx_path = os.path.join(OUT, 'posco-m-kpi-ppt-20261222.pptx')
        with open(pptx_path, 'wb') as f: f.write(base64.b64decode(pbytes_b64))
        pi = py_pptx(pptx_path)
        t6 = ' | '.join(pi['sizes'][6]['texts']) if 6 in pi['sizes'] else ''
        t2 = ' | '.join(pi['sizes'][2]['texts']) if 2 in pi['sizes'] else ''
        check('C-2 PC PPT — 12장 · PPTX XML 오류 0 · 슬라이드 6 텍스트 겹침 0·범위 내 · 2번 슬라이드 겹침 0',
              (ppt_info or {}).get('slides') == 12 and len(pi.get('slides', [])) == 12 and not pi.get('bad')
              and pi['sizes'][6]['overlaps'] == [] and pi['sizes'][6]['oob'] == []
              and pi['sizes'][2]['overlaps'] == [] and pi['sizes'][2]['oob'] == [],
              {'slides': (ppt_info or {}).get('slides'), 'bad': pi.get('bad'), 'ov6': pi['sizes'][6]['overlaps'] if 6 in pi['sizes'] else None,
               'oob6': pi['sizes'][6]['oob'] if 6 in pi['sizes'] else None, 'ov2': pi['sizes'][2]['overlaps'] if 2 in pi['sizes'] else None, 'bytes': os.path.getsize(pptx_path)})
        check('C-3 PC PPT 슬라이드 6 — 세밀 KPI 제목 · 미니 표(등록·완료율·이월률·긴급·주·야 비중) · 자동 인사이트(최다 처리 1조·이월 집중 2조·미지정 비율)',
              all(x in t6 for x in ['03 SHIFT BALANCE', '4조 2교대 운영 밸런스', '조별 등록·완료·이월·긴급 & 주력 구역 Top 2',
                                    '조별 완료율(상향) vs 이월률(하향) 양방향 밸런스', '완료율 = 완료÷등록', '핵심 자동 인사이트',
                                    '등록', '완료율', '이월률', '긴급', '주·야 비중'])
              and re.search(r'최다 처리: 1조 — 완료 2건 / 등록 3건 \(66\.7%\) · 주력 출고·입고', t6)
              and re.search(r'이월 집중: 2조 — 이월 1건 \(50%\) · 누적 2회 · 평균 2회', t6)
              and re.search(r'미지정 비율 11\.1% \(1/9건\) · 주간 5건 / 야간 4건 · 긴급 1건', t6),
              {'t6': t6[:1100]})
        check('C-4 PC PPT 슬라이드 2(요약) — 4번 카드 조별 활동/긴급 · 핵심 성과 최다 처리 조 · 주의 리스크 이월 집중 조',
              re.search(r'최다 처리 조: 1조 완료 2건', t2) and re.search(r'이월 집중 조: 2조 이월 1건 \(이월률 50% · 누적 2회\)', t2)
              and re.search(r'4개 조 활동 · 긴급 1건', t2) is not None,
              {'t2': t2[:900]})
        with open(os.path.join(OUT, 'posco-m-kpi-ppt-structure-20261222.txt'), 'w', encoding='utf-8') as f:
            f.write('POSCO-M 주간·월간 PPT 구조 검증 요약 (%s)\n' % TODAY)
            f.write('슬라이드 %d장 · XML 파싱 오류 %s · 파일 %d bytes\n' % (len(pi.get('slides', [])), pi.get('bad'), os.path.getsize(pptx_path)))
            f.write('--- 슬라이드 6 텍스트 ---\n')
            for t in pi['sizes'][6]['texts']: f.write('· ' + t + '\n')
            f.write('--- 슬라이드 2 텍스트 ---\n')
            for t in pi['sizes'][2]['texts']: f.write('· ' + t + '\n')
        await pg.click('#pfClose')
        await pg.wait_for_timeout(200)

        # 비서실장 말풍선 KPI 확인 동작 유지(오늘의 확인 카드 → data-cdc-go 존재 여부)
        cdc = await pg.evaluate("""() => {
          const b = document.getElementById('chiefBubble');
          const box = document.getElementById('chiefDailyCheck');
          return { bubble: !!b, box: !!box, inBubble: !!(box && box.closest('#chiefBubble')), go: !!(box && box.querySelector('[data-cdc-go]')),
                   hasKpiHref: /admin-kpi-kakao\\.html/.test(document.documentElement.innerHTML) };
        }""")
        check('A-3 PC 비서실장 말풍선 — 오늘의 확인 1가지 카드 유지 · KPI 바로 확인하기 경로(코드) 유지',
              cdc['bubble'] and cdc['box'] and cdc['inBubble'] and cdc['go'] and cdc['hasKpiHref'], cdc)
        await ctx.close()

        # ══ D. 모바일 412×915 ═════════════════════════════════════════════════
        mctx = await new_ctx(browser, {'width': 412, 'height': 915}, True)
        mpg = await open_dash(mctx, 'm-dash')
        msb = await mpg.evaluate(SIDEBAR_PROBE)
        check('D-1 모바일 412 — 사이드바 교대 KPI 없음 · 근무조 배지·유틸 행 유지 · 가로 넘침 0',
              (not msb['hasSummary']) and (not msb['hasPfKpi']) and msb['scsKpiCount'] == 0 and (not msb['sideHasKpiText'])
              and msb['badgeExists'] and msb['badgeAboveTools'] and msb['overflow'] == 0,
              {'sideKids': msb['sideKids'], 'badge': msb['badgeText'], 'overflow': msb['overflow'], 'vw': msb['vw']})
        shot_m = os.path.join(OUT, 'posco-m-sidebar-no-kpi-412-20261222.png')
        await mpg.screenshot(path=shot_m)
        check('S-3 모바일 412 사이드바 스크린샷 저장', os.path.getsize(shot_m) > 6000, shot_m)

        await mpg.evaluate("() => window.jisuPerfOpen()")
        await mpg.wait_for_timeout(700)
        mpf = await mpg.evaluate(PERF_PROBE)
        check('D-2 모바일 412 실적 창 — KPI 링크 없음 · 11시트 · 07 KPI 카드형 표 렌더 · 문서 가로 넘침 0',
              mpf['open'] and mpf['kpiLinks'] == 0 and mpf['sheets'] == 11 and mpf['tblRows'] >= 4 and mpf['overflow'] == 0
              and all(h in mpf['tblHead'] for h in ['조', '등록', '완료율', '이월률', '긴급', '주·야 비중']),
              {'kpiLinks': mpf['kpiLinks'], 'tblRows': mpf['tblRows'], 'overflow': mpf['overflow'], 'tblHead': mpf['tblHead']})
        await mctx.close()

        # ══ E. 오류/네트워크 ═══════════════════════════════════════════════════
        badnet = [x for x in attempted if re.search(r'firebaseio|ntfy|api/push|kpi-rollup|kakao|solapi', x['u'])]
        check('E-1 pageerror 0 · 콘솔 error 0(차단 외부 제외) · 운영 DB/푸시 요청 0', not errors and not badnet, {'errors': errors[:4], 'badnet': badnet[:4], 'attempted': len(attempted)})

        # ══ L. 라이브 SHA256 + DOM ════════════════════════════════════════════
        if LIVE:
            req = urllib.request.Request(ORIGIN + 'index.html?cb=' + str(int(time.time())), headers={'Cache-Control': 'no-cache'})
            live_bytes = urllib.request.urlopen(req, timeout=40).read()
            local_bytes = open(os.path.join(ROOT, 'JISU', 'index.html'), 'rb').read()
            check('L-1 JISU/index.html 라이브 SHA256 == 로컬',
                  hashlib.sha256(live_bytes).hexdigest() == hashlib.sha256(local_bytes).hexdigest(),
                  {'live': hashlib.sha256(live_bytes).hexdigest()[:24], 'local': hashlib.sha256(local_bytes).hexdigest()[:24], 'bytes': len(live_bytes)})

        await browser.close()

    passed = sum(1 for r in RESULT if r['ok']); total = len(RESULT)
    print('\nTOTAL %d checks, PASS %d, FAIL %d' % (total, passed, total - passed))
    outj = os.path.join(OUT, 'posco-m-kpi-nokpi-qa-%s-20261222.json' % ('live' if LIVE else 'local'))
    with open(outj, 'w', encoding='utf-8') as f:
        json.dump({'live': LIVE, 'at': time.strftime('%Y-%m-%d %H:%M:%S'), 'pass': passed, 'total': total, 'checks': RESULT}, f, ensure_ascii=False, indent=1)
    print('json:', outj)
    sys.exit(0 if passed == total else 1)


asyncio.run(main())
