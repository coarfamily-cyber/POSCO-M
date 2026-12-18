# -*- coding: utf-8 -*-
"""POSCO-M 일괄등록 — [취소 (달력으로)] 숨김 + [일괄 저장] 단일 버튼 100% 폭 라이브 자가검증 (2026-12-18)

확인 항목 (PC 1440×900 · 모바일 412×915, 격리 Chromium — github.io 밖 http(s) 는 차단)
  A. 라이브 일괄등록 화면 열림
  B. #czBatchCancelBtn 이 DOM 에는 있고 화면에서는 숨김(display:none · 폭 0)
  C. #czBatchSaveBtn 이 숨김 없이 보이고 .cz-batch-actions 한 줄 가로 100% 를 채움
  D. 가로 넘침 0
  E. 스크린샷 downloads/posco-m-batch-save-only-412-20261218.png · PC 도 함께

  LD_LIBRARY_PATH=/workspace/tmp/libs python3 work/batch_save_only_qa_20261218.py
"""
import asyncio, json, os, re, sys
from playwright.async_api import async_playwright

IDX_LIVE = 'https://coarfamily-cyber.github.io/POSCO-M/JISU/'
OUT = '/workspace/downloads'
os.makedirs(OUT, exist_ok=True)
RESULT = []


def check(name, ok, detail=''):
    RESULT.append({'name': name, 'ok': bool(ok), 'detail': str(detail)[:600]})
    print(('OK   ' if ok else 'FAIL ') + name + ((' — ' + str(detail)[:300]) if detail else ''))


async def block(route):
    u = route.request.url
    if u.startswith(('data:', 'blob:')) or u.startswith('https://coarfamily-cyber.github.io/'):
        await route.continue_()
    else:
        await route.abort()


ADMIN_SEED = """
try {
  localStorage.setItem('jisu-admin-session-v1', JSON.stringify({role:'dev', id:'7777', sid:'qa-batch-save-only-20261218', device:'desktop', at:Date.now()}));
  localStorage.setItem('jisu-user', '김지수');
  var d = new Date(Date.now() + 9*3600000);
  var y = d.getUTCFullYear(), m = String(d.getUTCMonth()+1).padStart(2,'0'), da = String(d.getUTCDate()).padStart(2,'0'), hh = d.getUTCHours();
  if (hh >= 8) sessionStorage.setItem('jisu-auto-excel-asked', y+'-'+m+'-'+da+(hh>=18?'-pm':'-am'));
} catch(e) {}
"""


async def run_view(browser, vw, vh, tag, errors):
    ctx = await browser.new_context(viewport={'width': vw, 'height': vh}, device_scale_factor=1,
                                    is_mobile=(tag == '412'), has_touch=(tag == '412'))
    pg = await ctx.new_page()
    pg.on('pageerror', lambda e: errors.append('%s-pageerror: %s' % (tag, e)))

    def on_console(m):
        if m.type == 'error':
            t = m.text[:200]
            if not ('Failed to load resource' in t or 'ERR_FAILED' in t or 'net::ERR' in t):
                errors.append('%s-console: %s' % (tag, t))

    pg.on('console', on_console)
    await pg.route(re.compile(r'^https?://'), block)
    await pg.add_init_script(ADMIN_SEED)
    await pg.goto(IDX_LIVE, wait_until='load')
    await pg.wait_for_timeout(2800)

    # 달력 → 일괄등록 화면
    await pg.click('#liveClock')
    await pg.wait_for_timeout(500)
    vis = await pg.evaluate("() => { var b = document.getElementById('czBatchView'); return getComputedStyle(b).display !== 'none' && b.getBoundingClientRect().width > 0; }")
    if not vis:
        if tag == '412':
            await pg.click('#czOpenBatchMobileBtn')
        else:
            await pg.evaluate("() => { if (window.jisuSetBatchView) window.jisuSetBatchView(true); }")
        await pg.wait_for_timeout(400)

    today = await pg.evaluate("() => window.jisuKstYmd(new Date())")
    sample = today + ' | 출고 L1 18 TON\n' + today + ' | 입고 캡 640 EA\n' + today + ' | 포장 2동 5 LOT'
    await pg.fill('#czBatchText', sample)
    await pg.dispatch_event('#czBatchText', 'input')
    await pg.wait_for_timeout(600)

    ui = await pg.evaluate("""() => {
      var ai = document.getElementById('czBatchAiBtn');
      var save = document.getElementById('czBatchSaveBtn'), cancel = document.getElementById('czBatchCancelBtn');
      var act = document.querySelector('#czBatchView .cz-batch-actions');
      var ar = act.getBoundingClientRect(), sr = save.getBoundingClientRect(), cr = cancel.getBoundingClientRect();
      var modalBox = document.querySelector('#calModal .cal-box');
      var bv = document.getElementById('czBatchView');
      var visBtns = Array.prototype.filter.call(act.children, function(el){
        var r = el.getBoundingClientRect();
        return getComputedStyle(el).display !== 'none' && r.width > 0 && r.height > 0;
      }).map(function(el){ return el.id; });
      return {
        url: location.href,
        hasCancelDom: !!cancel, cancelDisp: getComputedStyle(cancel).display,
        cancel: [Math.round(cr.left), Math.round(cr.top), Math.round(cr.width), Math.round(cr.height)],
        saveDisp: getComputedStyle(save).display, saveText: save.textContent,
        saveDisabled: save.disabled,
        act: [Math.round(ar.left), Math.round(ar.top), Math.round(ar.width), Math.round(ar.height)],
        save: [Math.round(sr.left), Math.round(sr.top), Math.round(sr.width), Math.round(sr.height)],
        fillRatio: Math.round(sr.width / ar.width * 1000) / 1000,
        fits: sr.left >= ar.left - 1 && sr.right <= ar.right + 1,
        visBtns: visBtns,
        aiDisp: getComputedStyle(ai).display, aiW: Math.round(ai.getBoundingClientRect().width),
        previewCount: document.getElementById('czBatchCountBadge').textContent,
        viewW: Math.round(bv.getBoundingClientRect().width),
        overflow: document.documentElement.scrollWidth - window.innerWidth,
        modalOverflow: modalBox.scrollWidth - modalBox.clientWidth
      };
    }""")
    check('%s-A1 라이브 일괄등록 화면 열림' % tag, ui['previewCount'] == '3건', ui['previewCount'])
    check('%s-B1 취소(달력으로) DOM 유지 · 화면 숨김' % tag,
          ui['hasCancelDom'] and ui['cancelDisp'] == 'none' and ui['cancel'][2] == 0 and ui['cancel'][3] == 0,
          {k: ui[k] for k in ('hasCancelDom', 'cancelDisp', 'cancel')})
    check('%s-C1 일괄 저장만 보이고 한 줄 가로 100%%' % tag,
          ui['saveDisp'] != 'none' and ui['visBtns'] == ['czBatchSaveBtn'] and ui['fits'] and ui['fillRatio'] >= 0.99,
          {k: ui[k] for k in ('saveDisp', 'saveText', 'act', 'save', 'fillRatio', 'fits', 'visBtns')})
    check('%s-C2 AI 버튼도 계속 숨김' % tag, ui['aiDisp'] == 'none' and ui['aiW'] == 0, [ui['aiDisp'], ui['aiW']])
    check('%s-D1 가로 넘침 0' % tag, ui['overflow'] <= 1 and ui['modalOverflow'] <= 1, [ui['overflow'], ui['modalOverflow']])

    shot = os.path.join(OUT, 'posco-m-batch-save-only-412-20261218.png' if tag == '412' else 'posco-m-batch-save-only-pc-20261218.png')
    await pg.screenshot(path=shot, full_page=False)
    check('%s-E1 스크린샷 저장' % tag, os.path.exists(shot) and os.path.getsize(shot) > 10000, shot)
    await ctx.close()


async def main():
    errors = []
    async with async_playwright() as p:
        browser = await p.chromium.launch(args=['--no-sandbox'])
        await run_view(browser, 412, 915, '412', errors)
        await run_view(browser, 1440, 900, 'pc', errors)
        await browser.close()
    check('H1 pageerror/콘솔 error 0', len(errors) == 0, errors[:5])
    total = len(RESULT); ok = len([r for r in RESULT if r['ok']])
    print('\nTOTAL %d / PASS %d / FAIL %d' % (total, ok, total - ok))
    out = {'mode': 'live', 'url': IDX_LIVE, 'total': total, 'passed': ok, 'failed': total - ok, 'results': RESULT, 'errors': errors}
    with open(os.path.join(OUT, 'posco-m-batch-save-only-qa-20261218.json'), 'w', encoding='utf-8') as f:
        json.dump(out, f, ensure_ascii=False, indent=1)
    sys.exit(0 if ok == total else 1)


if __name__ == '__main__':
    asyncio.run(main())
