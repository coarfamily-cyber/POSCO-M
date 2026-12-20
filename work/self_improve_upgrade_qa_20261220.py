# -*- coding: utf-8 -*-
"""POSCO-M 자기개선 5종 업그레이드 — 격리 Chromium QA
  PC 1440×900 · 모바일 412×915
  ① 🧠 학습 N 배지 클릭 → 학습 규칙 관리 모달(목록·규칙별 삭제·전체 초기화·닫기)
  ② 품목 토큰 학습 — "사각박스 반입 확인 5 EA"→pitch 학습 후 "사각박스 긴급 점검 10 EA" 자동 pitch
  ③ 미리보기 유형(지시↔공지)·긴급 토글 교정 → learnedKindRules/learnedUrgentRules 저장·다음 파싱 반영·명시 표식 우선
  ④ 가로 넘침 0 · pageerror 0 · 콘솔 error 0 · 운영 DB 쓰기/실제 푸시 0(모든 외부 route.abort)
  스크린샷: downloads/posco-m-self-improve-upgrade-{pc,412}-20261220.png · ...-modal-...
  로컬(기본): 라이브 주소를 로컬 저장소 파일로 응답.
  라이브: --live 를 붙이면 실제 GitHub Pages 라이브를 연다(외부는 그대로 차단).
"""
import asyncio, json, os, re, sys
from playwright.async_api import async_playwright

ROOT = '/workspace/repos/POSCO-M'
LIVE = '--live' in sys.argv
ORIGIN = 'https://coarfamily-cyber.github.io/POSCO-M/JISU/'
OUT = '/workspace/downloads'
os.makedirs(OUT, exist_ok=True)
RESULT = []


def init_admin():
    return ("try{"
            "var d=new Date(Date.now()+9*3600000);"
            "sessionStorage.setItem('jisu-auto-excel-asked',d.getUTCFullYear()+'-'+String(d.getUTCMonth()+1).padStart(2,'0')+'-'+String(d.getUTCDate()).padStart(2,'0')+(d.getUTCHours()>=18?'-pm':'-am'));"
            "localStorage.setItem('jisu-admin-session-v1',JSON.stringify({role:'dev',id:'7777',sid:'qa-self-improve-20261220',device:'desktop',at:1}));"
            "localStorage.setItem('jisu-user','김지수');"
            "}catch(e){}")


def check(name, ok, detail=''):
    RESULT.append({'name': name, 'ok': bool(ok), 'detail': str(detail)[:900]})
    print(('OK   ' if ok else 'FAIL ') + name + ((' — ' + str(detail)[:260]) if detail else ''))


PREVIEW_JS = r"""() => {
  const data = (typeof window.jisuBatchPreviewData === 'function') ? window.jisuBatchPreviewData() : [];
  const rows = [];
  data.forEach(g => (g.items || []).forEach(it => rows.push(Object.assign({date: g.date}, it))));
  const domRows = Array.from(document.querySelectorAll('#czBatchPreview .cz-batch-item')).map(it => ({
    zone: (it.querySelector('.cz-batch-zone') || {}).value || '',
    text: ((it.querySelector('.cz-batch-txt') || {}).textContent || '').trim(),
    kindBtn: (it.querySelector('.cz-batch-kindbtn') || {}).textContent || '',
    kindNotice: !!(it.querySelector('.cz-batch-kindbtn.is-notice')),
    urgent: it.querySelector('.cz-batch-urgbtn.is-on') ? true : false,
    learned: !!it.querySelector('.cal-tag.ai')
  }));
  const badge = document.getElementById('czBatchLearnBadge');
  const modal = document.getElementById('czLearnModal');
  return {
    rows, domRows,
    badge: badge ? badge.textContent : null,
    badgeCursor: badge ? getComputedStyle(badge).cursor : null,
    modalHidden: !!(modal && modal.hidden),
    modalExists: !!modal,
    learnItems: document.querySelectorAll('#czLearnList .cz-learn-item').length,
    learnSummary: ((document.getElementById('czLearnSummary') || {}).textContent || '').trim(),
    learnText: ((document.getElementById('czLearnList') || {}).textContent || '').trim(),
    overflow: Math.max(0, Math.round(document.documentElement.scrollWidth - window.innerWidth)),
    modalOverflow: modal ? Math.max(0, Math.round(modal.scrollWidth - window.innerWidth)) : 0
  };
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
        def on_dialog(d):
            try:
                asyncio.ensure_future(d.accept())
            except Exception:
                pass
        pg.on('dialog', on_dialog)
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

    async def new_page(browser, tag, vp, mobile=False):
        ctx = await browser.new_context(viewport=vp, device_scale_factor=2 if mobile else 1, is_mobile=mobile, has_touch=mobile)
        pg = await ctx.new_page()
        wire(pg, tag)
        await pg.route(re.compile(r'^https?://'), route_handler)
        await pg.add_init_script(init_admin())
        await pg.goto(ORIGIN, wait_until='load')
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

    async def run_desktop(browser):
        ctx, pg = await new_page(browser, 'pc', {'width': 1440, 'height': 900}, mobile=False)
        src = await pg.evaluate("""() => {
          const sc = Array.from(document.scripts).map(s => s.textContent || '').join('\\n');
          const si = window.jisuSelfImprove || null;
          return {
            tokens: typeof (si && si.tokensOf) === 'function' && sc.indexOf('function jisuSiTokens(text)') >= 0,
            kind: typeof (si && si.matchKind) === 'function' && sc.indexOf('learnedKindRules') >= 0,
            urgent: typeof (si && si.matchUrgent) === 'function' && sc.indexOf('learnedUrgentRules') >= 0,
            modal: !!document.getElementById('czLearnModal') && sc.indexOf("jisu/self_improve/rules") >= 0,
            pick: !!((window.jisuQuotaShield || {}).pickModels)
          };
        }""")
        check('PC-0 소스 반영 — 토큰 학습·유형/긴급 학습·학습 관리 모달·RTDB 경로·pickModels', all(src.values()), src)
        await open_batch(pg)
        await pg.evaluate("() => { try{ window.jisuSelfImprove.reset(); }catch(e){} const ta=document.getElementById('czBatchText'); ta.value=''; ta.dispatchEvent(new Event('input',{bubbles:true})); }")
        await pg.wait_for_timeout(300)

        # ① 토큰 매칭
        rec = await pg.evaluate("() => window.jisuSelfImprove.recordCorrection('사각박스 반입 확인 5 EA','inbound','pitch')")
        check('PC-1 구역 교정 학습 저장(사각박스 반입 확인 → 피치)', rec and rec.get('ok') and rec.get('target') == 'pitch', rec)
        tok = await pg.evaluate("() => JSON.stringify(window.jisuSelfImprove.tokensOf('사각박스 긴급 점검 10 EA'))")
        check('PC-2 토큰 추출 — 2자 이상 핵심 토큰(사각박스)만', tok == '["사각박스"]', tok)
        pv = await set_text(pg, '사각박스 긴급 점검 10 EA')
        r0 = pv['rows'][0] if pv['rows'] else {}
        check('PC-3 뒷말이 바뀐 줄도 토큰으로 피치 매칭', r0.get('target') == 'pitch' and r0.get('_learned') is True and pv['domRows'] and pv['domRows'][0]['zone'] == 'pitch', {'row': r0, 'dom': pv['domRows'][:1]})

        # ② 미리보기 유형·긴급 토글 교정
        pv = await set_text(pg, '안전교육 실시\n집진기 점검')
        check('PC-4 미리보기 유형(지시/공지)·긴급 토글 버튼 렌더', len(pv['domRows']) == 2 and all(d['kindBtn'] in ('지시', '공지') for d in pv['domRows']) and len(pv['domRows']) == 2, pv['domRows'])
        await pg.evaluate("() => { const b=document.querySelectorAll('#czBatchPreview .cz-batch-kindbtn')[0]; b.click(); }")
        await pg.wait_for_timeout(400)
        pv = await set_text(pg, '안전교육 실시')
        check('PC-5 유형 교정(지시→공지) 학습 → 다음 파싱 공지·전체(*) 반영', pv['rows'] and pv['rows'][0].get('kind') == 'notice' and pv['rows'][0].get('target') == '*' and pv['domRows'][0]['kindNotice'], pv['rows'][:1])
        kr = await pg.evaluate("() => JSON.stringify(window.jisuSelfImprove.kindRules())")
        check('PC-6 learnedKindRules 저장', '"kind":"notice"' in kr, kr[:260])
        pv = await set_text(pg, '집진기 점검')
        await pg.evaluate("() => { const b=document.querySelector('#czBatchPreview .cz-batch-urgbtn'); b.click(); }")
        await pg.wait_for_timeout(400)
        pv = await set_text(pg, '집진기 필터 점검')
        check('PC-7 긴급 교정 학습 → 다음 파싱 토큰 매칭 긴급 반영', pv['rows'] and pv['rows'][0].get('urgent') is True, pv['rows'][:1])
        ur = await pg.evaluate("() => JSON.stringify(window.jisuSelfImprove.urgentRules())")
        check('PC-8 learnedUrgentRules 저장', '"urgent":true' in ur, ur[:260])
        pv = await set_text(pg, '[긴급] 집진기 필터 점검')
        ex = pv['rows'][0] if pv['rows'] else {}
        check('PC-9 명시 [긴급] 표식 최우선(학습 적용 표시 없음)', ex.get('urgent') is True and ex.get('_learnedUrgent') is False, ex)

        # ③ 배지 클릭 → 학습 규칙 관리 모달
        pv = await pg.evaluate(PREVIEW_JS)
        check('PC-10 배지 🧠 학습 N 카운트·포인터 커서', bool(pv['badge']) and '학습 3' in pv['badge'] and pv['badgeCursor'] == 'pointer', {'badge': pv['badge'], 'cursor': pv['badgeCursor']})
        await pg.evaluate("() => document.getElementById('czBatchLearnBadge').click()")
        await pg.wait_for_timeout(300)
        pv = await pg.evaluate(PREVIEW_JS)
        check('PC-11 배지 클릭 → 학습 규칙 관리 모달 열림 · 3종(구역·유형·긴급) 목록', pv['modalExists'] and pv['modalHidden'] is False and pv['learnItems'] == 3 and '전체 초기화' in (await pg.inner_text('#czLearnModal')) and '닫기' in (await pg.inner_text('#czLearnModal')), {'items': pv['learnItems'], 'summary': pv['learnSummary']})
        ok_text = all(s in pv['learnText'] for s in ['사각박스', '피치', '1회', '최근 예', '공지사항', '긴급', '삭제'])
        check('PC-12 목록에 키워드·대상·횟수·최근 샘플·삭제 버튼', ok_text, pv['learnText'][:300])
        await pg.screenshot(path=os.path.join(OUT, 'posco-m-self-improve-upgrade-modal-pc-20261220.png'))
        # 개별 삭제 — 구역 규칙만 지운다
        await pg.evaluate("() => document.querySelector('#czLearnList [data-si-del-type=\"zone\"]').click()")
        await pg.wait_for_timeout(350)
        pv = await pg.evaluate(PREVIEW_JS)
        remain = await pg.evaluate("() => ({z: window.jisuSelfImprove.rules().length, k: window.jisuSelfImprove.kindRules().length, u: window.jisuSelfImprove.urgentRules().length})")
        check('PC-13 규칙별 삭제 — 구역 규칙만 삭제(유형·긴급 유지)', pv['learnItems'] == 2 and remain == {'z': 0, 'k': 1, 'u': 1}, {'items': pv['learnItems'], 'remain': remain})
        # 전체 초기화
        await pg.evaluate("() => document.getElementById('czLearnResetAll').click()")
        await pg.wait_for_timeout(350)
        pv = await pg.evaluate(PREVIEW_JS)
        check('PC-14 전체 초기화 → 규칙 0 · 배지 학습 0 · 빈 목록 안내', pv['learnItems'] == 0 and '학습 0' in (pv['badge'] or '') and '학습된 규칙이 없습니다' in pv['learnText'], {'badge': pv['badge'], 'text': pv['learnText'][:120]})
        await pg.evaluate("() => document.getElementById('czLearnClose').click()")
        await pg.wait_for_timeout(200)
        pv = await pg.evaluate(PREVIEW_JS)
        check('PC-15 닫기 버튼 → 모달 닫힘', pv['modalHidden'] is True or pv['modalHidden'] == True, pv['modalHidden'])
        # 다시 규칙을 만들어 미리보기 화면 스크린샷
        await pg.evaluate("() => { const si=window.jisuSelfImprove; si.recordCorrection('사각박스 반입 확인 5 EA','inbound','pitch'); si.recordKindCorrection('안전교육 실시','instruction','notice'); }")
        pv = await set_text(pg, '사각박스 긴급 점검 10 EA\n안전교육 실시')
        await pg.evaluate("() => { const el=document.getElementById('czBatchPreview'); if(el) el.scrollIntoView({block:'center'}); }")
        await pg.wait_for_timeout(250)
        await pg.screenshot(path=os.path.join(OUT, 'posco-m-self-improve-upgrade-pc-20261220.png'))
        check('PC-16 PC 미리보기 가로 넘침 0', pv['overflow'] == 0, pv['overflow'])
        await ctx.close()

    async def run_mobile(browser):
        ctx, pg = await new_page(browser, 'm412', {'width': 412, 'height': 915}, mobile=True)
        await open_batch(pg)
        await pg.evaluate("() => { try{ window.jisuSelfImprove.reset(); }catch(e){} const ta=document.getElementById('czBatchText'); ta.value=''; ta.dispatchEvent(new Event('input',{bubbles:true})); }")
        await pg.wait_for_timeout(300)
        await pg.evaluate("() => { const si=window.jisuSelfImprove; si.recordCorrection('사각박스 반입 확인 5 EA','inbound','pitch'); }")
        pv = await set_text(pg, '사각박스 긴급 점검 10 EA\n집진기 점검')
        check('M-1 412 토큰 매칭 피치 · 유형/긴급 토글 버튼', pv['rows'][0].get('target') == 'pitch' and all(d['kindBtn'] in ('지시', '공지') for d in pv['domRows']), pv['domRows'][:2])
        await pg.evaluate("() => { const b=document.querySelectorAll('#czBatchPreview .cz-batch-kindbtn')[0]; b.click(); }")
        await pg.wait_for_timeout(350)
        pv = await set_text(pg, '집진기 점검')
        await pg.evaluate("() => { const b=document.querySelector('#czBatchPreview .cz-batch-urgbtn'); b.click(); }")
        await pg.wait_for_timeout(350)
        pv = await set_text(pg, '사각박스 긴급 점검 10 EA\n집진기 점검')
        await pg.screenshot(path=os.path.join(OUT, 'posco-m-self-improve-upgrade-412-20261220.png'))
        check('M-2 412 미리보기 가로 넘침 0', pv['overflow'] == 0, pv['overflow'])
        await pg.evaluate("() => document.getElementById('czBatchLearnBadge').click()")
        await pg.wait_for_timeout(350)
        pv = await pg.evaluate(PREVIEW_JS)
        check('M-3 412 배지 클릭 → 학습 관리 모달 · 규칙 목록 · 가로 넘침 0', pv['modalExists'] and pv['modalHidden'] is False and pv['learnItems'] >= 2 and pv['overflow'] == 0 and pv['modalOverflow'] == 0, {'items': pv['learnItems'], 'ov': pv['overflow'], 'mov': pv['modalOverflow']})
        await pg.screenshot(path=os.path.join(OUT, 'posco-m-self-improve-upgrade-modal-412-20261220.png'))
        await pg.evaluate("() => document.getElementById('czLearnClose').click()")
        await ctx.close()

    async with async_playwright() as pw:
        browser = await pw.chromium.launch(headless=True, args=['--no-sandbox', '--disable-dev-shm-usage'])
        try:
            await run_desktop(browser)
            await run_mobile(browser)
        finally:
            await browser.close()

    check('E-1 pageerror 0', len(errors) == 0, errors[:5])
    bad_attempt = [a for a in attempted if re.search(r'firebaseio|ntfy|/api/push|generativelanguage', a['u'])]
    check('E-2 운영 DB 쓰기·실제 푸시 0 (외부 요청 전건 route.abort)', len(bad_attempt) == 0, {'attempted': len(attempted), 'blocked_push_db': len(bad_attempt)})
    total = len(RESULT); passed = sum(1 for r in RESULT if r['ok'])
    print('\n=== %d/%d PASS · blocked console %d · attempted external %d ===' % (passed, total, len(blocked), len(attempted)))
    with open('/workspace/tmp/self_improve_upgrade_qa_20261220.json', 'w', encoding='utf-8') as f:
        json.dump({'result': RESULT, 'errors': errors, 'blocked': blocked[:20], 'attempted': attempted[:30], 'live': LIVE}, f, ensure_ascii=False, indent=1)
    sys.exit(0 if passed == total and not errors else 1)

if __name__ == '__main__':
    asyncio.run(main())
