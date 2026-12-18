# -*- coding: utf-8 -*-
"""POSCO-M 일괄등록·자가개선 대폭 업그레이드 — 라이브 자가검증 (2026-12-18)

확인 항목 (PC 1440×900 · 모바일 412×915, 격리 Chromium — github.io 밖 http(s) 는 차단)
  A. 라이브 일괄등록 화면 · 연속 날짜 범위(12/20~12/22) 전개
  B. 현장 초성 구역(ㅊㄱ·ㅍㅈ·ㅇㄱ·ㅎㄱ·ㅍㅊ) 분류 + 단위 정규화(18t→18 TON, 2롯트→2 LOT, 640개→640 EA)
  C. 같은 날짜·구역 중복 표시(중복 배지·안내) · [중복 자동 정리] 옵션으로 건수 감소
  D. 미리보기 구역 교정 → 교정 학습 저장(jisu-self-improve-v1) → 다음 파싱 자동 반영 · 명시 구역 우선
  E. selfAudit 10종 이상 전건 PASS · status().selfVerification.selfAudit
  F. AI 버튼 숨김 · 단일 [일괄 저장] 버튼 100% 폭 · 새 도구 줄 표시 · 가로 넘침 0
  G. 스크린샷 downloads/posco-m-batch-upgrade-pc-20261218.png · downloads/posco-m-batch-upgrade-412-20261218.png
  H. pageerror 0 · 콘솔 error 0

  LD_LIBRARY_PATH=/workspace/tmp/libs python3 work/batch_self_improve_qa_20261218.py
"""
import asyncio, json, os, re, sys
from playwright.async_api import async_playwright

IDX_LIVE = 'https://coarfamily-cyber.github.io/POSCO-M/JISU/'
OUT = '/workspace/downloads'
os.makedirs(OUT, exist_ok=True)
RESULT = []


def check(name, ok, detail=''):
    RESULT.append({'name': name, 'ok': bool(ok), 'detail': str(detail)[:700]})
    print(('OK   ' if ok else 'FAIL ') + name + ((' — ' + str(detail)[:300]) if detail else ''))


async def block(route):
    u = route.request.url
    if u.startswith(('data:', 'blob:')) or u.startswith('https://coarfamily-cyber.github.io/'):
        await route.continue_()
    else:
        await route.abort()


ADMIN_SEED = """
try {
  localStorage.setItem('jisu-admin-session-v1', JSON.stringify({role:'dev', id:'7777', sid:'qa-batch-upgrade-20261218', device:'desktop', at:Date.now()}));
  localStorage.setItem('jisu-user', '김지수');
  try { localStorage.removeItem('jisu-self-improve-v1'); } catch(e) {}
  var d = new Date(Date.now() + 9*3600000);
  var y = d.getUTCFullYear(), m = String(d.getUTCMonth()+1).padStart(2,'0'), da = String(d.getUTCDate()).padStart(2,'0'), hh = d.getUTCHours();
  if (hh >= 8) sessionStorage.setItem('jisu-auto-excel-asked', y+'-'+m+'-'+da+(hh>=18?'-pm':'-am'));
} catch(e) {}
"""

SHOWCASE = '12/20~12/22\nㅊㄱ L1 18t\nㅍㅈ 2롯트\nㅇㄱ 사각박스 640개\nㅇㄱ 사각박스 640EA\nㅎㄱ 집진 점검\nㅍㅊ 3톤'


async def set_text(pg, text):
    await pg.fill('#czBatchText', text)
    await pg.dispatch_event('#czBatchText', 'input')
    await pg.wait_for_timeout(350)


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
    await pg.wait_for_timeout(3000)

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

    # ── A/B/C: 연속 날짜 · 초성 구역 · 단위 정규화 · 중복 표시 ──
    await set_text(pg, SHOWCASE)
    info = await pg.evaluate("""() => {
      var d = window.jisuBatchPreviewData() || [];
      var flat = [];
      d.forEach(function(g){ (g.items||[]).forEach(function(it){ flat.push({date:g.date, target:it.target, text:it.text, _dup:!!it._dup, _off:!!it._off}); }); });
      var badge = document.getElementById('czBatchCountBadge').textContent;
      var innerNote = document.getElementById('czBatchInnerDupNote').textContent;
      var dupBadges = document.querySelectorAll('#czBatchPreview .cz-batch-dup').length;
      var qtyBadges = document.querySelectorAll('#czBatchPreview .cz-batch-qty').length;
      var qtySum = document.getElementById('czBatchQtySummary').textContent;
      return { dates: d.map(function(g){ return g.date; }), flat: flat, badge: badge, innerNote: innerNote,
               dupBadges: dupBadges, qtyBadges: qtyBadges, qtySum: qtySum,
               learnBadge: document.getElementById('czBatchLearnBadge').textContent };
    }""")
    dates = info['dates']
    check('%s-A1 연속 날짜 범위 12/20~12/22 → 3일 전개' % tag,
          len(dates) == 3 and all(x.endswith(s) for x, s in zip(dates, ['-12-20', '-12-21', '-12-22'])), dates)
    targets = sorted(set(x['target'].split(':')[0] for x in info['flat']))
    check('%s-B1 초성 구역 분류(출고·포장·입고·환경·피치)' % tag,
          all(t in targets for t in ['outbound', 'packaging', 'inbound', 'environment', 'pitch']), targets)
    joined = ' | '.join(x['text'] for x in info['flat'])
    check('%s-B2 단위 정규화(18 TON · 2 LOT · 640 EA)' % tag,
          '18 TON' in joined and '2 LOT' in joined and '640 EA' in joined, joined[:160])
    check('%s-C1 같은 날짜·구역 중복 표시(배지 3 · 안내 · 18건 유지)' % tag,
          info['badge'] == '18건' and info['dupBadges'] == 3 and '중복' in info['innerNote'] and sum(1 for x in info['flat'] if x['_dup']) == 3,
          {k: info[k] for k in ('badge', 'dupBadges', 'innerNote')})
    check('%s-B3 수량 배지·집계 표시' % tag,
          info['qtyBadges'] >= 12 and '63 TON' in info['qtySum'] and '6 LOT' in info['qtySum'] and '3840 EA' in info['qtySum'], {'qtyBadges': info['qtyBadges'], 'qtySum': info['qtySum']})
    # 중복 자동 정리 옵션
    await pg.check('#czBatchDedupOpt')
    await pg.wait_for_timeout(300)
    dedup = await pg.evaluate("""() => ({ badge: document.getElementById('czBatchCountBadge').textContent,
      note: document.getElementById('czBatchInnerDupNote').textContent,
      save: document.getElementById('czBatchSaveBtn').textContent })""")
    check('%s-C2 중복 자동 정리 켜면 15건' % tag, dedup['badge'] == '15건' and '자동 정리' in dedup['note'] and '15건' in dedup['save'], dedup)
    await pg.uncheck('#czBatchDedupOpt')
    await pg.wait_for_timeout(250)

    # ── D: 교정 학습 ──
    # 첫 날짜 그룹의 '집진 점검' 항목 select → packaging 으로 교정
    changed = await pg.evaluate("""() => {
      var sels = Array.from(document.querySelectorAll('#czBatchPreview .cz-batch-zone'));
      var rows = Array.from(document.querySelectorAll('#czBatchPreview .cz-batch-item'));
      for (var i=0;i<rows.length;i++){
        var tx = rows[i].querySelector('.cz-batch-txt');
        if(tx && tx.textContent.indexOf('집진')>=0){ var s=sels[i]; s.value='packaging'; s.dispatchEvent(new Event('change',{bubbles:true})); return true; }
      }
      return false;
    }""")
    await pg.wait_for_timeout(400)
    learn = await pg.evaluate("""() => {
      var st = JSON.parse(localStorage.getItem('jisu-self-improve-v1')||'{}');
      return { rules: st.learnedZoneRules||[], note: document.getElementById('czBatchLearnNote').textContent,
               badge: document.getElementById('czBatchLearnBadge').textContent };
    }""")
    rule = next((r for r in learn['rules'] if r.get('key') == '집진점검'), None)
    check('%s-D1 구역 교정 → 학습 규칙 저장(집진점검→packaging)' % tag,
          bool(rule) and rule.get('target') == 'packaging' and '학습 저장' in learn['note'] and '학습 1' in learn['badge'], learn)
    await set_text(pg, '집진 점검 2 EA')
    auto1 = await pg.evaluate("() => { var d=window.jisuBatchPreviewData()||[]; var it=(d[0]&&d[0].items||[])[0]||{}; return {target:it.target, text:it.text, learned:!!it._learned}; }")
    check('%s-D2 다음 파싱에서 같은 키워드 자동 분류(packaging · 학습 배지)' % tag,
          auto1.get('target') == 'packaging' and auto1.get('learned') is True, auto1)
    await set_text(pg, '환경 집진 점검 2 EA')
    auto2 = await pg.evaluate("() => { var d=window.jisuBatchPreviewData()||[]; var it=(d[0]&&d[0].items||[])[0]||{}; return {target:it.target, text:it.text}; }")
    check('%s-D3 명시 구역 우선(환경 집진 점검 → environment)' % tag, auto2.get('target') == 'environment', auto2)

    # ── E: selfAudit ──
    audit = await pg.evaluate("() => { var a=window.jisuQuotaShield.selfAudit(); var s=window.jisuQuotaShield.status(); return { total:a.total, failed:a.failed, checks:(a.checks||[]).filter(function(c){return !c.ok;}), stFailed:s.selfVerification&&s.selfVerification.selfAudit?s.selfVerification.selfAudit.failed:-1, ids:(a.checks||[]).map(function(c){return c.id;}) }; }")
    check('%s-E1 selfAudit 10종 이상 전건 PASS · status() 반영' % tag,
          audit['total'] >= 10 and audit['failed'] == 0 and audit['stFailed'] == 0, audit)

    # ── F: UI 정합성 ──
    # 스크린샷용으로 쇼케이스 복원(중복 표시·학습 안내가 함께 보이게)
    await set_text(pg, SHOWCASE)
    await pg.check('#czBatchDedupOpt'); await pg.wait_for_timeout(150); await pg.uncheck('#czBatchDedupOpt'); await pg.wait_for_timeout(250)
    ui = await pg.evaluate("""() => {
      var ai = document.getElementById('czBatchAiBtn'), save = document.getElementById('czBatchSaveBtn'), cancel = document.getElementById('czBatchCancelBtn');
      var act = document.querySelector('#czBatchView .cz-batch-actions');
      var ar = act.getBoundingClientRect(), sr = save.getBoundingClientRect();
      var tools = document.querySelector('#czBatchView .cz-batch-tools');
      var tr = tools.getBoundingClientRect();
      var modalBox = document.querySelector('#calModal .cal-box');
      var visBtns = Array.prototype.filter.call(act.children, function(el){ var r=el.getBoundingClientRect(); return getComputedStyle(el).display !== 'none' && r.width > 0 && r.height > 0; }).map(function(el){ return el.id; });
      return { aiDisp:getComputedStyle(ai).display, cancelDisp:getComputedStyle(cancel).display, saveDisp:getComputedStyle(save).display,
        visBtns:visBtns, fillRatio: Math.round(sr.width/ar.width*1000)/1000, fits: sr.left>=ar.left-1 && sr.right<=ar.right+1,
        toolsVisible: getComputedStyle(tools).display !== 'none' && tr.width > 0 && tr.height > 0,
        toolsFits: tr.right <= modalBox.getBoundingClientRect().right + 1,
        overflow: document.documentElement.scrollWidth - window.innerWidth,
        modalOverflow: modalBox.scrollWidth - modalBox.clientWidth,
        count: document.getElementById('czBatchCountBadge').textContent };
    }""")
    check('%s-F1 AI·취소 숨김 · 일괄 저장 단일 버튼 100%% 폭' % tag,
          ui['aiDisp'] == 'none' and ui['cancelDisp'] == 'none' and ui['visBtns'] == ['czBatchSaveBtn'] and ui['saveDisp'] != 'none' and ui['fits'] and ui['fillRatio'] >= 0.99,
          ui)
    check('%s-F2 도구 줄(중복 자동 정리·수량 집계·학습 배지) 표시' % tag, ui['toolsVisible'] and ui['toolsFits'] and ui['count'] == '18건', ui)
    check('%s-F3 가로 넘침 0' % tag, ui['overflow'] <= 1 and ui['modalOverflow'] <= 1, [ui['overflow'], ui['modalOverflow']])

    shot = os.path.join(OUT, 'posco-m-batch-upgrade-412-20261218.png' if tag == '412' else 'posco-m-batch-upgrade-pc-20261218.png')
    await pg.screenshot(path=shot, full_page=False)
    check('%s-G1 스크린샷 저장' % tag, os.path.exists(shot) and os.path.getsize(shot) > 10000, shot)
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
    with open(os.path.join(OUT, 'posco-m-batch-upgrade-qa-20261218.json'), 'w', encoding='utf-8') as f:
        json.dump(out, f, ensure_ascii=False, indent=1)
    sys.exit(0 if ok == total else 1)


if __name__ == '__main__':
    asyncio.run(main())
