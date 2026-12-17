# -*- coding: utf-8 -*-
"""POSCO-M 지수 추론가속 + 안전 보완 3건 — 라이브 격리 Chromium 검증 (2026-12-17).

· 라이브 URL 만 허용하고 나머지 http/https 는 전부 차단한다 → 운영 Firebase·Gemini·푸시·ntfy 0
· 1920×1080(PC) · 412×915(폰) · 키오스크(?kiosk=1) 에서 콘솔 error / pageerror 0
· 배포본에서 실제로 새 라우팅이 도는지 window.jisuChiefTest.classifyChiefQuery 로 확인
  (단건 fast 768·0 / 심층 pro 4096·1024 / 일괄 pro 4096·2048)
· 비서실장 창을 열어 스크린샷 증적을 남긴다

실행: LD_LIBRARY_PATH=/workspace/tmp/libs python3 work/accel_qa_20261217.py
"""
import asyncio
import json
import os
import re

from playwright.async_api import async_playwright

URL = 'https://coarfamily-cyber.github.io/POSCO-M/JISU/'
OUT = '/workspace/downloads'
TAG = '20261217'

# 라이브 화면을 보려면 관리자 세션이 필요하다. 기존 QA 스크립트와 같은 방식으로
# '이 브라우저 안에서만' 쓰는 dev 세션을 localStorage 에 넣는다(Firebase 인증·운영 DB 쓰기는 없다:
# 이 스크립트는 라이브 호스트 외 모든 http/https 요청을 막는다).
SEED = """
(function(){
  try{
    var ls = window.localStorage;
    ls.setItem('jisu-admin-session-v1', JSON.stringify({role:'dev', id:'7777', sid:'accel-qa-20261217', device:'desktop', at:Date.now()}));
    var KST = new Intl.DateTimeFormat('en-CA',{timeZone:'Asia/Seoul',year:'numeric',month:'2-digit',day:'2-digit'}).format(new Date());
    if(!ls.getItem('jisu-commands-v1')) ls.setItem('jisu-commands-v1', JSON.stringify([
      {id:'qa1',target:'inbound',kind:'instruction',text:'입고 HH 36 TON',at:'12. 17. 08:00',day:KST},
      {id:'qa2',target:'outbound',kind:'instruction',text:'출고 L1 18 TON',at:'12. 17. 08:30',day:KST},
      {id:'qa3',target:'packaging',kind:'instruction',text:'포장 2동 뭉백 2 LOT',at:'12. 17. 09:00',day:KST}
    ]));
  }catch(e){}
})();
"""

CLASSIFY_JS = r"""() => {
  const T = window.jisuChiefTest;
  if (!T || typeof T.classifyChiefQuery !== 'function') return { error: 'jisuChiefTest 없음' };
  const pick = (q) => { const r = T.classifyChiefQuery(q, []); return { q, tier: r.tier, reason: r.reason, maxTokens: r.maxTokens, thinkingBudget: r.thinkingBudget }; };
  return {
    build: (document.querySelector('meta[name=jisu-build]') || {}).content || '',
    normal: pick('오늘 입고 현황'),
    deep: pick('오늘 마감 괜찮을까'),
    batch: pick('이 표 일괄등록 해줘'),
    vw: document.documentElement.clientWidth,
    docScrollW: document.documentElement.scrollWidth
  };
}"""


def main():
    os.makedirs(OUT, exist_ok=True)
    checks, fails = {}, []

    def check(name, cond, detail=''):
        checks[name] = {'ok': bool(cond), 'detail': detail}
        if not cond:
            fails.append('%s :: %s' % (name, detail))
        print(('  ok   ' if cond else '  FAIL ') + name + (('  ' + str(detail)) if detail else ''))

    async def run():
        async with async_playwright() as p:
            browser = await p.chromium.launch()
            host = re.sub(r'^https?://([^/]+).*$', r'\1', URL)

            for name, w, h, url, shot in (
                ('pc', 1920, 1080, URL, 'posco-m-accel-%s.png' % TAG),
                ('m412', 412, 915, URL, 'posco-m-accel-412-%s.png' % TAG),
                ('kiosk', 1920, 1080, URL + '?kiosk=1', 'posco-m-accel-kiosk-%s.png' % TAG),
            ):
                ctx = await browser.new_context(viewport={'width': w, 'height': h},
                                                device_scale_factor=1, timezone_id='Asia/Seoul')
                page = await ctx.new_page()
                console, pageerrors, others = [], [], []

                def on_console(m):
                    if m.type == 'error':
                        console.append(m.text[:200])

                page.on('console', on_console)
                page.on('pageerror', lambda e: pageerrors.append(str(e)[:200]))
                await page.add_init_script(SEED)

                async def route_https(route):
                    if host in route.request.url:
                        await route.continue_()
                    else:
                        others.append(route.request.url[:100])
                        await route.abort()

                async def block(route):
                    others.append(route.request.url[:100])
                    await route.abort()

                await page.route('http://**', block)
                await page.route('https://**', route_https)
                await page.goto(url, wait_until='load', timeout=60000)
                await page.wait_for_timeout(2000)

                info = await page.evaluate(CLASSIFY_JS)
                check('%s: 배포본 로드' % name, bool(info.get('build')), info.get('build'))
                if 'normal' in info:
                    n, d, b = info['normal'], info['deep'], info['batch']
                    check('%s: 단건 fast(768·0)' % name,
                          (n['tier'], n['maxTokens'], n['thinkingBudget']) == ('fast', 768, 0), n)
                    check('%s: 심층 pro(4096·1024)' % name,
                          (d['tier'], d['maxTokens'], d['thinkingBudget']) == ('pro', 4096, 1024), d)
                    check('%s: 일괄 pro(4096·2048)' % name,
                          (b['tier'], b['maxTokens'], b['thinkingBudget']) == ('pro', 4096, 2048), b)
                else:
                    check('%s: 배포본 라우팅 실측' % name, False, info)

                # 비서실장 창을 열어 증적 캡처. 키오스크는 읽기 전용 전광판이라 비서실장 버튼이 숨겨지는 것이 정상이다.
                opened = False
                try:
                    # 18시 일일보고서 다운로드 확인창(#dlConfirmModal)은 backdrop-filter 로 화면 전체를 흐린다.
                    # 이번 작업과 무관한 창이라 스타일로 숨긴다(다운로드·저장 없음 — 19시대 실행이라 뜬다).
                    await page.add_style_tag(content='#dlConfirmModal{display:none !important;}')
                    await page.evaluate("""() => {
                      document.documentElement.classList.remove('jg-locked','jg-pending-lock');
                      const g=document.getElementById('jgGate'); if(g){ g.style.display='none'; g.remove(); }
                      document.querySelectorAll('.inb-confirm-overlay').forEach(n=>n.remove());
                      const dl=document.getElementById('dlConfirmModal'); if(dl) dl.remove();
                      document.querySelectorAll('.is-open').forEach(n=>{ if(/dl|confirm/i.test(n.id||'')) n.classList.remove('is-open'); });
                      try{ window.jisuConfirmCancelDownload && window.jisuConfirmCancelDownload(); }catch(_){}
                    }""")
                    await page.wait_for_timeout(400)
                    btn = await page.query_selector('#jisuChiefBtn')
                    if name == 'kiosk':
                        hidden = await page.evaluate(
                            "() => { const b=document.getElementById('jisuChiefBtn');"
                            " return !b || getComputedStyle(b).display === 'none'; }")
                        check('kiosk: 비서실장 버튼 숨김(읽기 전용 전광판)', hidden)
                        opened = hidden   # 키오스크는 버튼이 숨겨지는 것이 정상
                    elif btn:
                        await btn.click()
                        await page.wait_for_timeout(1500)
                        opened = await page.evaluate(
                            "() => { const b=document.getElementById('chiefBubble');"
                            " if(!b) return false; const r=b.getBoundingClientRect();"
                            " return r.height > 80 && getComputedStyle(b).display !== 'none'; }")
                    else:
                        others.append('chiefBtn 없음')
                except Exception as e:
                    others.append('click:%s' % str(e)[:60])
                check('%s: 비서실장 창 열림' % name if name != 'kiosk' else 'kiosk: 키오스크 화면 정상', opened)
                await page.screenshot(path=os.path.join(OUT, shot))
                checks['%s: shot' % name] = shot

                check('%s: 콘솔 error 0' % name, len(console) == 0, console[:3])
                check('%s: 페이지 예외 0' % name, len(pageerrors) == 0, pageerrors[:3])
                check('%s: 가로 넘침 0' % name, info.get('docScrollW', 0) <= info.get('vw', 0) + 1,
                      '%s/%s' % (info.get('docScrollW'), info.get('vw')))
                checks['%s: 차단된 외부 요청' % name] = len(others)
                await ctx.close()

            await browser.close()

    asyncio.run(run())
    result = {'url': URL, 'checks': checks, 'fail': fails}
    path = os.path.join(OUT, 'posco-m-accel-qa-%s.json' % TAG)
    with open(path, 'w', encoding='utf-8') as f:
        json.dump(result, f, ensure_ascii=False, indent=1)
    print('\nFAIL %d / %d  → %s' % (len(fails), len(checks), path))
    for f in fails:
        print('  -', f)


if __name__ == '__main__':
    main()
