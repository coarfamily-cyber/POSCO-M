# -*- coding: utf-8 -*-
"""POSCO-M 12-22 일괄등록 파서 패치 — 격리 Chromium QA (2026-12-22)

패치 zip: work/posco-patch-20261222/JISU/index.html (81abe20 기반)
확인 항목 (PC 1440×900 · 모바일 412×915)
  소스 마커 — ignoreRes '…을 보냈습니다'·단독 시각·읽음/안읽음 · parseKoreanDate m2 ( [ 경계 ·
              기간 범위 구두점 정리·rawLine 재할당 · ①-⑳/[긴급] ① · 날짜 뒤 (수) 요일 괄호 ·
              파렛트 소수 대수 환산(Math.round((n/288)*100)/100)
  런타임 — 메인 parseBatch 카톡 시스템 문구·시각·읽음 무시(+ 실제 작업 줄 유지)
            폴백 localBatchItems 12/23(수)·12/23[긴급] 날짜 인식 · 기간 범위 앞 구두점 제거 ·
            ①-⑳/[긴급] ① 글머리 제거 · 날짜 뒤 (수) 괄호 제거 · 파렛트 432 EA→1.5대 / 288 EA→1대
  UI — 일괄등록 미리보기 모달: 12/23(수) 출고 L1 · 12/21~12/23 입고 PP 10톤 · 12/24 파렛트 1.5대 ·
       12/25 파렛트 1대 · 오후 2:10/읽음 3/사진을 보냈습니다 무시
  E — pageerror 0 · 콘솔 error 0(차단 외부 제외) · 운영 DB 쓰기·/api/push·ntfy 요청 0 (모든 외부 route.abort)
  S — 스크린샷 2장: downloads/posco-m-parser-patch-pc-20261222.png · downloads/posco-m-parser-patch-412-20261222.png
  L — 라이브: SHA256 == 로컬 JISU/index.html · 라이브 DOM 소스 마커

  라이브(기본): LD_LIBRARY_PATH=/workspace/tmp/libs python3 tests/batch-parser-20261222-qa.py
  로컬:         LD_LIBRARY_PATH=/workspace/tmp/libs python3 tests/batch-parser-20261222-qa.py --local
"""
import asyncio, hashlib, json, os, re, sys, time, urllib.request
from datetime import datetime, timezone, timedelta
from playwright.async_api import async_playwright

ROOT = '/workspace/repos/POSCO-M'
LOCAL = '--local' in sys.argv
ORIGIN = 'https://coarfamily-cyber.github.io/POSCO-M/JISU/'
OUT = '/workspace/downloads'
os.makedirs(OUT, exist_ok=True)
RESULT = []

NOW = datetime.now(timezone.utc) + timedelta(hours=9)
KST = NOW.strftime('%Y-%m-%d')
YR = NOW.year
EXP = {
    'd21': '%d-12-21' % YR, 'd22': '%d-12-22' % YR, 'd23': '%d-12-23' % YR,
    'd24': '%d-12-24' % YR, 'd25': '%d-12-25' % YR,
}

PREVIEW_TEXT = '\n'.join([
    '12/23(수) 출고 L1 18 TON',
    '12/24',
    '입고 파렛트 432 EA',
    '12/25',
    '입고 파렛트 288 EA',
    '12/21~12/23 - 입고 PP 10톤',
    '오후 2:10',
    '읽음 3',
    '사진을 보냈습니다',
])

MARKERS = {
    'sentMsg': r'삭제된\s*메시지(?:입니다)?|메시지가\s*삭제되었습니다)(?:[을를]\s*보냈습니다)?[.!~]*$',
    'timeOnly': r'/^(?:오전|오후)\s*\d{1,2}:\d{2}$/',
    'readReceipt': r'/^(?:안)?읽음\s*\d+$/',
    'm2Boundary': r'var m2 = s.match(/(?:^|[\s(\[])(\d{1,2})(?:[./월]\s*|월)(\d{1,2})일?(?:$|[\s()\]\[,~-])/);',
    'rangePunct': r".replace(/^[\s,·:：\-]+/, '').trim();",
    'rangeRawLine': r'rawLine = strippedRange;',
    'circleBullet': r".replace(/^(?:[•\-*▪▫◆①-⑳]+|\d+[.)])\s*/, '')",
    'urgentCircle': r"[①-⑳]+\s*/, '[긴급] ')",
    'weekdayParen': r"\d{1,2}\s*[./월]\s*\d{1,2}일?(?:\s*\([일월화수목금토](?:요일)?\))?)\s+/, '')",
    'palletFrac': r'var d = Math.round((n / 288) * 100) / 100;',
}


def init_admin():
    return ("try{"
            "var d=new Date(Date.now()+9*3600000);"
            "sessionStorage.setItem('jisu-auto-excel-asked',d.getUTCFullYear()+'-'+String(d.getUTCMonth()+1).padStart(2,'0')+'-'+String(d.getUTCDate()).padStart(2,'0')+(d.getUTCHours()>=18?'-pm':'-am'));"
            "localStorage.setItem('jisu-admin-session-v1',JSON.stringify({role:'dev',id:'7777',sid:'qa-batch-parser-20261222',device:'desktop',at:1}));"
            "localStorage.setItem('jisu-user','김지수');"
            "localStorage.removeItem('jisu-chief-key');"
            "}catch(e){}")


def check(name, ok, detail=''):
    RESULT.append({'name': name, 'ok': bool(ok), 'detail': str(detail)[:1200]})
    print(('OK   ' if ok else 'FAIL ') + name + ((' — ' + str(detail)[:240]) if detail else ''))


PREVIEW_JS = r"""() => {
  const data = (typeof window.jisuBatchPreviewData === 'function') ? window.jisuBatchPreviewData() : [];
  const groups = Array.from(document.querySelectorAll('#czBatchPreview .cz-batch-group')).map(g => ({
    title: ((g.querySelector('.cz-batch-group-title b') || {}).textContent || '').trim(),
    items: Array.from(g.querySelectorAll('.cz-batch-item')).map(it => ({
      zone: (it.querySelector('.cz-batch-zone') || {}).value || '',
      text: ((it.querySelector('.cz-batch-txt') || {}).textContent || '').trim()
    }))
  }));
  const modal = document.getElementById('calModal');
  const bv = document.getElementById('czBatchView');
  return {
    data: JSON.parse(JSON.stringify(data)), groups,
    count: document.querySelectorAll('#czBatchPreview .cz-batch-item').length,
    modalOpen: !!(modal && !modal.hidden),
    batchDisplay: bv ? getComputedStyle(bv).display : null,
    overflow: Math.max(0, Math.round(document.documentElement.scrollWidth - window.innerWidth))
  };
}"""

PROBE_JS = r"""(exp) => {
  const sh = window.jisuQuotaShield, api = window.jisuBatchApi;
  const parse = t => JSON.parse(JSON.stringify(api.parse(t, 'inbound') || [])).map(g => ({
    date: g.date,
    items: (g.items || []).map(i => ({target: i.target, kind: i.kind, text: i.text, urgent: !!i.urgent}))
  }));
  const local = t => JSON.parse(JSON.stringify(sh.localBatchItems(t, 'inbound') || []));
  const flat = gs => gs.flatMap(g => g.items.map(i => Object.assign({date: g.date}, i)));
  const out = {};
  const add = (k, ok, detail) => { out[k] = {ok: !!ok, detail: detail}; };

  /* ① 메인 parseBatch — 카톡 시스템 문구·단독 시각·읽음 무시 */
  const ksrc = '[출고]\nL1 18 TON\n사진을 보냈습니다\n동영상을 보냈습니다\n오후 2:10\n오전 9:05\n읽음 3\n안읽음 12\n이모티콘';
  const mk = flat(parse(ksrc));
  add('mKakao', mk.length === 1 && mk[0].target === 'outbound:L1' && /L1 18 TON/.test(mk[0].text), mk);
  const mkKeep = flat(parse('오전 9:00 점심\n입고 PP 10톤'));
  add('mKeep', mkKeep.length === 2 && mkKeep.some(i => /점심/.test(i.text)) && mkKeep.some(i => i.target === 'inbound' && /PP 10 TON/.test(i.text)), mkKeep);

  /* ② parseKoreanDate — 12/23(수) 헤더 · 12/23[긴급] 인라인 */
  const d1 = local('12/23(수)\n출고 L1 18 TON');
  add('lDateParen', d1.length === 1 && d1[0].date === exp.d23 && /L1 18 TON/.test(d1[0].text), d1);
  const d2 = local('12/23 (수)\n입고 PP 10톤');
  add('lDateParenSp', d2.length === 1 && d2[0].date === exp.d23, d2);
  const d3 = local('12/23[긴급] 출고 L1 18 TON');
  add('lDateBracket', d3.length === 1 && d3[0].date === exp.d23 && d3[0].urgent === true, d3);

  /* ③ 기간 범위 앞 구두점 · ①-⑳/[긴급] ① · 날짜 뒤 (수) 괄호 */
  const rg = local('12/21~12/23 - 입고 PP 10톤');
  add('lRangeDash', rg.length === 3 && rg[0].date === exp.d21 && rg[2].date === exp.d23 && rg.every(x => x.text === '입고 PP 10 TON'), rg);
  const rgc = local('12/21~12/23, 입고 PP 10톤');
  add('lRangeComma', rgc.length === 3 && rgc.every(x => x.text === '입고 PP 10 TON'), rgc);
  const ci = local('12/23\n① 출고 L1 18 TON\n② 포장 2동 3 LOT');
  add('lCircle', ci.length === 2 && ci.every(x => !/[①②]/.test(x.text)) && ci.some(x => x.text === '출고 L1 18 TON') && ci.some(x => /3 LOT/.test(x.text)), ci);
  const ui = local('12/23\n[긴급] ① 출고 L1 18 TON');
  add('lUrgentCircle', ui.length === 1 && ui[0].text === '[긴급] 출고 L1 18 TON' && ui[0].urgent === true, ui);
  const wd = local('12/23(수) 출고 L1 18 TON');
  add('lWeekdayParen', wd.length === 1 && wd[0].date === exp.d23 && wd[0].text === '출고 L1 18 TON', wd);

  /* ④ 파렛트 소수 대수 환산 */
  const p1 = local('입고 파렛트 432 EA');
  add('lPal432', p1.length === 1 && p1[0].text === '입고 파렛트 1.5대', p1);
  const p2 = local('입고 파렛트 288 EA');
  add('lPal288', p2.length === 1 && p2[0].text === '입고 파렛트 1대', p2);
  const p3 = local('입고 16 KG 파렛트 576 EA');
  add('lPal576', p3.length === 1 && p3[0].text === '입고 16 KG 파렛트 2대', p3);

  return out;
}"""


async def main():
    errors, blocked, attempted = [], [], []

    async def route_handler(route):
        req = route.request
        u = req.url
        if LOCAL:
            if u.startswith(ORIGIN):
                rel = u[len(ORIGIN):].split('?')[0].split('#')[0] or 'index.html'
                fp = os.path.join(ROOT, 'JISU', rel)
                if os.path.isfile(fp):
                    ct = 'text/html; charset=utf-8' if fp.endswith('.html') else ('application/javascript; charset=utf-8' if fp.endswith('.js') else ('application/json' if fp.endswith('.json') or fp.endswith('.webmanifest') else 'application/octet-stream'))
                    with open(fp, 'rb') as f:
                        await route.fulfill(status=200, content_type=ct, body=f.read())
                    return
        else:
            if u.startswith(ORIGIN):
                await route.continue_()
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

    async def new_page(browser, tag, vp, mobile):
        ctx = await browser.new_context(viewport=vp, device_scale_factor=2 if mobile else 1, is_mobile=mobile, has_touch=mobile, service_workers='block')
        pg = await ctx.new_page()
        wire(pg, tag)
        await pg.route(re.compile(r'^https?://'), route_handler)
        await pg.add_init_script(init_admin())
        await pg.goto(ORIGIN, wait_until='load', timeout=90000)
        await pg.wait_for_timeout(4200)
        try:
            await pg.evaluate("() => { const b = document.getElementById('jisuPwaBanner'); if (b && b.parentNode) b.parentNode.removeChild(b); }")
            await pg.evaluate("() => { ['jgGate','jgSplashV2','jgAdmin','jgSplash'].forEach(id=>{ const el=document.getElementById(id); if(el) el.style.setProperty('display','none','important'); }); document.documentElement.classList.remove('jg-locked','jg-pending-lock'); }")
        except Exception:
            pass
        await pg.wait_for_timeout(350)
        return ctx, pg

    async def open_batch(pg):
        await pg.evaluate("() => { const c = document.getElementById('liveClock'); if (c) c.click(); }")
        await pg.wait_for_timeout(500)
        await pg.evaluate("() => { if (window.jisuSetBatchView) window.jisuSetBatchView(true); }")
        await pg.wait_for_timeout(500)

    async def set_text(pg, txt, wait=700):
        await pg.evaluate("""(t) => {
          const ta = document.getElementById('czBatchText');
          ta.value = t;
          ta.dispatchEvent(new Event('input', { bubbles: true }));
        }""", txt)
        await pg.wait_for_timeout(wait)
        return await pg.evaluate(PREVIEW_JS)

    def preview_ok(pv):
        rows = [(g['date'], i) for g in pv['data'] for i in g['items']]
        texts = [(d, i.get('target'), i.get('text', '')) for d, i in rows]
        has = lambda d, tgt, sub: any(dd == d and tt == tgt and sub in xx for dd, tt, xx in texts)
        bad = [x for x in texts if any(k in x[2] for k in ('오후', '읽음', '사진'))]
        return (pv['count'] == 6 and len(rows) == 6 and not bad
                and has(EXP['d23'], 'outbound:L1', 'L1 18 TON')
                and all(has(EXP[d], 'inbound', 'PP 10 TON') for d in ('d21', 'd22', 'd23'))
                and has(EXP['d24'], 'inbound', '파렛트 1.5대')
                and has(EXP['d25'], 'inbound', '파렛트 1대')), texts, bad

    async with async_playwright() as p:
        browser = await p.chromium.launch(args=['--no-sandbox', '--disable-dev-shm-usage'])
        exp = dict(EXP)

        # ══ A. PC 1440×900 ═══════════════════════════════════════════════════
        ctx, pg = await new_page(browser, 'pc', {'width': 1440, 'height': 900}, False)
        title = await pg.title()
        check('PC-1 페이지 로드 — 제목 "지수 통합 관제 상황실"', '지수 통합 관제 상황실' in title, title)

        mk = await pg.evaluate("""(ms) => {
          const s = Array.from(document.scripts).map(x => x.textContent || '').join('\\n');
          const meta = document.querySelector('meta[name="jisu-build"]');
          const out = {};
          for (const k in ms) out[k] = s.indexOf(ms[k]) >= 0;
          out._build = meta ? meta.content : null;
          out._hasApi = !!(window.jisuBatchApi && typeof window.jisuBatchApi.parse === 'function');
          out._hasLocal = !!(window.jisuQuotaShield && typeof window.jisuQuotaShield.localBatchItems === 'function');
          return out;
        }""", MARKERS)
        mk_items = {k: v for k, v in mk.items() if not k.startswith('_')}
        check('PC-2 소스 마커 10종 — 보냈습니다·단독 시각·읽음·m2 경계·기간 범위 구두점/rawLine·①-⑳·[긴급] ①·(수) 괄호·파렛트 소수 환산',
              all(mk_items.values()), mk_items)
        check('PC-3 API 노출 — jisuBatchApi.parse · localBatchItems · jisu-build 유지',
              mk['_hasApi'] and mk['_hasLocal'] and mk['_build'] == '202612161040',
              {k: mk[k] for k in ('_hasApi', '_hasLocal', '_build')})

        pr = await pg.evaluate(PROBE_JS, exp)
        labels = {
            'mKakao': '메인: 사진을 보냈습니다·오후 2:10·읽음 3·안읽음 12 무시',
            'mKeep': '메인: "오전 9:00 점심" 실제 작업 줄 유지',
            'lDateParen': '폴백: 12/23(수) 헤더 날짜 인식',
            'lDateParenSp': '폴백: 12/23 (수) 공백형 날짜 인식',
            'lDateBracket': '폴백: 12/23[긴급] 인라인 날짜 인식 + 긴급',
            'lRangeDash': '폴백: 기간 범위 뒤 "-" 제거 · 3일 전개 · 본문 정리',
            'lRangeComma': '폴백: 기간 범위 뒤 "," 제거',
            'lCircle': '폴백: ①·② 글머리 제거',
            'lUrgentCircle': '폴백: [긴급] ① → [긴급] + urgent',
            'lWeekdayParen': '폴백: 날짜 뒤 (수) 괄호 제거',
            'lPal432': '폴백: 파렛트 432 EA → 1.5대',
            'lPal288': '폴백: 파렛트 288 EA → 1대',
            'lPal576': '폴백: 16 KG 파렛트 576 EA → 2대',
        }
        for k, lab in labels.items():
            r = pr.get(k) or {}
            check('PC-RT ' + lab, bool(r.get('ok')), r.get('detail'))

        await open_batch(pg)
        p0 = await pg.evaluate(PREVIEW_JS)
        check('PC-UI1 달력·일괄등록 미리보기 모달 열림', p0['modalOpen'] and p0['batchDisplay'] != 'none', {'modal': p0['modalOpen'], 'disp': p0['batchDisplay']})
        pv = await set_text(pg, PREVIEW_TEXT)
        ok_pv, texts, bad = preview_ok(pv)
        check('PC-UI2 미리보기 6건 — 12/23(수) 출고 L1 · 12/21~23 입고 PP 10톤 · 12/24 파렛트 1.5대 · 12/25 파렛트 1대 · 시각/읽음/사진 무시',
              ok_pv, {'count': pv['count'], 'items': texts, 'bad': bad})
        check('PC-UI3 PC 가로 넘침 0', pv['overflow'] == 0, pv['overflow'])

        await pg.evaluate("() => { const v = document.getElementById('czBatchView'); if (v && v.scrollIntoView) v.scrollIntoView({ block: 'start' }); const pv = document.getElementById('czBatchPreview'); if (pv) pv.scrollTop = 0; }")
        await pg.wait_for_timeout(350)
        shot_pc = os.path.join(OUT, 'posco-m-parser-patch-pc-20261222.png')
        await pg.screenshot(path=shot_pc)
        check('S-1 PC 1440×900 스크린샷 저장', os.path.getsize(shot_pc) > 10000, shot_pc)
        await ctx.close()

        # ══ B. 모바일 412×915 ═════════════════════════════════════════════════
        ctx, pg = await new_page(browser, 'm412', {'width': 412, 'height': 915}, True)
        mid = await pg.evaluate("""() => ({
          workerOnly: document.documentElement.classList.contains('worker-zone-only') || document.body.classList.contains('worker-zone-only'),
          over: Math.max(0, Math.round(document.documentElement.scrollWidth - window.innerWidth)),
          hasApi: !!(window.jisuBatchApi && window.jisuBatchApi.parse && window.jisuQuotaShield && window.jisuQuotaShield.localBatchItems)
        })""")
        check('M-1 412×915 관리자 화면 로드(worker-zone-only 아님) · API 노출 · 가로 넘침 0',
              mid['workerOnly'] is False and mid['hasApi'] and mid['over'] == 0, mid)

        prm = await pg.evaluate(PROBE_JS, exp)
        m_bad = [k for k in labels if not (prm.get(k) or {}).get('ok')]
        check('M-2 412 런타임 프로브 13종', len(m_bad) == 0, m_bad)

        await open_batch(pg)
        pm = await set_text(pg, PREVIEW_TEXT, wait=800)
        ok_pm, mtexts, mbad = preview_ok(pm)
        check('M-3 412 일괄등록 미리보기 6건 · 시각/읽음/사진 무시 · 가로 넘침 0',
              pm['modalOpen'] and ok_pm and pm['overflow'] == 0, {'count': pm['count'], 'over': pm['overflow'], 'items': mtexts, 'bad': mbad})

        shot_m = os.path.join(OUT, 'posco-m-parser-patch-412-20261222.png')
        await pg.screenshot(path=shot_m)
        check('S-2 모바일 412×915 스크린샷 저장', os.path.getsize(shot_m) > 10000, shot_m)
        await ctx.close()
        await browser.close()

    # ══ 라이브 검증 ════════════════════════════════════════════════════════
    if not LOCAL:
        req = urllib.request.Request(ORIGIN + 'index.html?qa=' + str(int(time.time())), headers={'User-Agent': 'Mozilla/5.0', 'Cache-Control': 'no-cache'})
        live_html = urllib.request.urlopen(req, timeout=40).read()
        local_html = open(os.path.join(ROOT, 'JISU/index.html'), 'rb').read()
        check('L-1 라이브 SHA256 == 로컬 JISU/index.html', hashlib.sha256(live_html).hexdigest() == hashlib.sha256(local_html).hexdigest(),
              {'live': hashlib.sha256(live_html).hexdigest()[:20], 'local': hashlib.sha256(local_html).hexdigest()[:20], 'bytes': len(live_html)})
        txt = live_html.decode('utf-8', 'replace')
        live_mk = {k: (v in txt) for k, v in MARKERS.items()}
        check('L-2 라이브 소스 마커 10종', all(live_mk.values()), live_mk)

    # ══ 환경 검증 ══════════════════════════════════════════════════════════
    push_attempts = [a for a in attempted if any(k in a['u'] for k in ('/api/push', 'ntfy.sh'))]
    db_write_attempts = [a for a in attempted if a['m'] in ('PUT', 'POST', 'PATCH', 'DELETE') and ('firebase' in a['u'] or 'firebasedatabase' in a['u'])]
    check('E-1 pageerror 0 · 콘솔 error 0(차단 외부 제외)', len(errors) == 0, errors[:5])
    check('E-2 운영 DB 쓰기·실제 /api/push·ntfy 요청 0 (모든 외부 route.abort — 서버 도달 없음)',
          len(push_attempts) == 0 and len(db_write_attempts) == 0,
          {'blocked_total': len(attempted), 'push': push_attempts[:3], 'db_write': db_write_attempts[:3]})

    outj = os.path.join(OUT, 'posco-m-parser-patch-qa-%s-20261222.json' % ('local' if LOCAL else 'live'))
    with open(outj, 'w', encoding='utf-8') as f:
        json.dump({'local': LOCAL, 'url': ORIGIN, 'kst': KST, 'expect': EXP, 'result': RESULT, 'errors': errors, 'blocked': blocked[:20], 'attempted': attempted[:60]}, f, ensure_ascii=False, indent=1)
    fails = [r for r in RESULT if not r['ok']]
    print('\n== %s %d checks · %d PASS · %d FAIL ==' % ('LOCAL' if LOCAL else 'LIVE', len(RESULT), len(RESULT) - len(fails), len(fails)))
    for r in fails[:25]:
        print('FAILED:', r['name'], r['detail'][:300])
    print('result json:', outj)
    sys.exit(0 if not fails else 1)


if __name__ == '__main__':
    asyncio.run(main())
