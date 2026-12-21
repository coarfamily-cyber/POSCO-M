# -*- coding: utf-8 -*-
"""POSCO-M 12-22 — '오늘의 확인 1가지' 카드를 비서실장 말풍선 안으로 이동 — 격리 Chromium QA

확인 항목 (PC 1440×900 · 모바일 412×915, 외부 요청 전부 abort · 운영 DB 쓰기 0)
  A  PC — 사이드바에 #chiefDailyCheck/스타일이 없고 깔끔한지 · 카드는 #chiefBubble 안에 있는지
     · 말풍선 닫힘 상태에서는 카드가 안 보이고 캐릭터(#jisuChiefBtn.has-cdc)에 작은 점만
     · 말풍선을 열면 카드 + '바로 확인하기' + '확인 완료' 버튼이 말풍선 안에 정상 노출(넘침 0)
     · 인사말에 🗒️ 오늘의 확인 줄이 중복되지 않는지
     · '바로 확인하기' 클릭 → 동작 실행(특이사항 영역 강조) · 카드 유지
     · '확인 완료' 클릭 → 카드 숨김 + localStorage 당일 키 + 캐릭터 점 제거 → 새로고침 후에도 숨김 유지
  B  모바일 412 — 사이드바 깔끔 · 알림 알약은 교대 요약(#shiftCompletionSummary) 뒤 사이드바 흐름
     · 말풍선 열기 → 카드/버튼이 화면·말풍선 안에 노출, 가로 넘침 0 · 버튼 동작 · 확인 완료 후 새로고침 유지
  D  pageerror 0 · 콘솔 error 0(차단 외부 제외) · firebaseio/ntfy/api/push 요청 0
  S  스크린샷 3장 이상 (downloads/)
  L  --live : 라이브 SHA256 == 로컬 + 라이브 DOM 검사

  로컬: LD_LIBRARY_PATH=/workspace/tmp/libs python3 work/daily_check_bubble_qa_20261222.py
  라이브: LD_LIBRARY_PATH=/workspace/tmp/libs python3 work/daily_check_bubble_qa_20261222.py --live
"""
import asyncio, hashlib, json, os, re, sys, time, urllib.request
from playwright.async_api import async_playwright

ROOT = '/workspace/repos/POSCO-M'
LIVE = '--live' in sys.argv
ORIGIN = 'https://coarfamily-cyber.github.io/POSCO-M/JISU/'
OUT = '/workspace/downloads'
os.makedirs(OUT, exist_ok=True)
RESULT = []


def check(name, ok, detail=''):
    RESULT.append({'name': name, 'ok': bool(ok), 'detail': str(detail)[:1500]})
    print(('OK   ' if ok else 'FAIL ') + name + ((' — ' + str(detail)[:320]) if detail else ''))


def init_dashboard(denied=False):
    return ("""
(function(){
try{
  var k = new Date(Date.now()+9*3600*1000);
  var day = k.getUTCFullYear()+'-'+String(k.getUTCMonth()+1).padStart(2,'0')+'-'+String(k.getUTCDate()).padStart(2,'0');
  sessionStorage.setItem('jisu-auto-excel-asked', day + (k.getUTCHours()>=18?'-pm':'-am'));
  localStorage.setItem('jisu-admin-session-v1', JSON.stringify({role:'dev', id:'7777', sid:'qa-dcbubble-20261222', device:'desktop', at:1}));
  if(sessionStorage.getItem('qa_dcbubble_seeded_20261222')) return;
  sessionStorage.setItem('qa_dcbubble_seeded_20261222','1');
  localStorage.setItem('jisu-user','김지수');
  localStorage.removeItem('jisu-chief-key');
  localStorage.removeItem('jisu-chief-daily-check-v1:'+day);
  localStorage.removeItem('jisu-chief-briefing-v1');
  /* 다른 미처리 후보(이월 3회+·판단 대기·승인 대기·미완료 구역)를 없애 오늘의 확인이 kpi_photo(특이사항)로 고정되게 한다 */
  localStorage.setItem('jisu-commands-v1', JSON.stringify([
    {id:'qa_done1', target:'inbound', kind:'instruction', text:'입고 자재 확인', at:'08:00', day: day, completed:true, completedAt:'08:30', crew:'2조', closed:true},
    {id:'qa_done2', target:'outbound', kind:'instruction', text:'출고 L1 18 TON', at:'09:00', day: day, completed:true, completedAt:'10:00', crew:'1조', closed:true}
  ]));
  var yk = new Date(Date.now()+9*3600*1000-86400000);
  var yday = yk.getUTCFullYear()+'-'+String(yk.getUTCMonth()+1).padStart(2,'0')+'-'+String(yk.getUTCDate()).padStart(2,'0');
  var prev = JSON.parse(localStorage.getItem('jisu-commands-v1')||'[]');
  prev.push({id:'qa_y1', target:'packaging', kind:'instruction', text:'포장 10 LOT', at:'09:00', day: yday, completed:true, completedAt:'11:00', crew:'3조', closed:true});
  localStorage.setItem('jisu-commands-v1', JSON.stringify(prev));
  localStorage.setItem('jisu-memos-v1', JSON.stringify([
    {id:'qa_memo1', target:'inbound', text:'바닥 물기 주의', at:'09:10', day: day, urgent:true, ack:false}
  ]));
  localStorage.setItem('jisu-schedule-v1','[]');
  localStorage.setItem('jisu-auth-users-v1','{}');
  %s
}catch(e){}
})();
""" % ("try{ Object.defineProperty(Notification, 'permission', { get: function(){ return 'denied'; }, configurable: true }); }catch(e){}" if denied else ""))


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

    async def open_dash(ctx, tag, denied=False, wait=4300):
        pg = await ctx.new_page()
        wire(pg, tag)
        await pg.add_init_script(init_dashboard(denied))
        await pg.goto(ORIGIN + '?qa=' + str(int(time.time())), wait_until='load')
        await pg.wait_for_timeout(wait)
        try:
            await pg.evaluate("() => { const b = document.getElementById('jisuPwaBanner'); if (b && b.parentNode) b.parentNode.removeChild(b); }")
        except Exception:
            pass
        await pg.wait_for_timeout(250)
        return pg

    async def reload_dash(pg, tag, denied=False):
        await pg.reload(wait_until='load')
        await pg.wait_for_timeout(3600)
        try:
            await pg.evaluate("() => { const b = document.getElementById('jisuPwaBanner'); if (b && b.parentNode) b.parentNode.removeChild(b); }")
        except Exception:
            pass
        await pg.wait_for_timeout(200)

    SIDEBAR_PROBE = """() => {
      const side = document.getElementById('cmdSide');
      const box = document.getElementById('chiefDailyCheck');
      const msgs = document.getElementById('cbMsgs');
      const sum = document.getElementById('shiftCompletionSummary');
      const tools = document.getElementById('sideToolsRow');
      const kids = side ? Array.from(side.children).map(e => e.id || e.className || e.tagName) : [];
      return {
        sideHasDaily: !!(side && side.querySelector('#chiefDailyCheck')),
        sideHasDailyCss: !!(side && side.querySelector('#chief-daily-check-css')),
        sideDailyStyleCount: document.querySelectorAll('#cmdSide style#chief-daily-check-css').length,
        boxParentId: box && box.parentElement ? box.parentElement.id : '',
        boxClosestBubble: !!(box && box.closest('#chiefBubble')),
        boxClosestMsgs: !!(box && box.closest('#cbMsgs')),
        boxClosestSide: !!(box && box.closest('#cmdSide')),
        boxIsLastInMsgs: !!(msgs && box && msgs.lastElementChild === box),
        sumHidden: sum ? sum.hidden : null,
        sumNextId: sum && sum.nextElementSibling ? (sum.nextElementSibling.id || sum.nextElementSibling.className) : '',
        toolsNextAfterSummary: !!(sum && tools && sum.compareDocumentPosition(tools) & Node.DOCUMENT_POSITION_FOLLOWING),
        sideKids: kids.slice(0, 12),
        overflow: Math.max(0, Math.round(document.documentElement.scrollWidth - window.innerWidth))
      };
    }"""

    BUBBLE_PROBE = """() => {
      const b = document.getElementById('chiefBubble');
      const box = document.getElementById('chiefDailyCheck');
      const go = box ? box.querySelector('[data-cdc-go]') : null;
      const done = box ? box.querySelector('[data-cdc-done]') : null;
      const msgs = document.getElementById('cbMsgs');
      const firstMsg = msgs ? msgs.querySelector('.cb-msg') : null;
      const br = b ? b.getBoundingClientRect() : null;
      const r = box ? box.getBoundingClientRect() : null;
      const gr = go ? go.getBoundingClientRect() : null;
      const dr = done ? done.getBoundingClientRect() : null;
      const mr = msgs ? msgs.getBoundingClientRect() : null;
      const inner = b ? b.querySelector('.cb-inner') : null;
      const cs = box ? getComputedStyle(box) : null;
      return {
        open: !!(b && b.classList.contains('is-open')),
        hidden: box ? box.hidden : null,
        key: box ? box.getAttribute('data-key') : '',
        title: box && box.querySelector('.cdc-main') ? box.querySelector('.cdc-main').textContent.trim() : '',
        sub: box && box.querySelector('.cdc-sub') ? box.querySelector('.cdc-sub').textContent.trim() : '',
        subDisplay: box && box.querySelector('.cdc-sub') ? getComputedStyle(box.querySelector('.cdc-sub')).display : '',
        head: box && box.querySelector('.cdc-head') ? box.querySelector('.cdc-head').textContent.trim() : '',
        goText: go ? go.textContent.trim() : '',
        doneText: done ? done.textContent.trim() : '',
        boxDisplay: cs ? cs.display : '',
        boxPos: cs ? cs.position : '',
        boxVisible: !!(r && r.width > 100 && r.height > 30 && cs.display !== 'none'),
        rect: r ? { l: Math.round(r.left), t: Math.round(r.top), r: Math.round(r.right), b: Math.round(r.bottom), w: Math.round(r.width), h: Math.round(r.height) } : null,
        bubbleRect: br ? { l: Math.round(br.left), t: Math.round(br.top), r: Math.round(br.right), b: Math.round(br.bottom), w: Math.round(br.width), h: Math.round(br.height) } : null,
        msgsRect: mr ? { l: Math.round(mr.left), t: Math.round(mr.top), r: Math.round(mr.right), b: Math.round(mr.bottom), w: Math.round(mr.width), h: Math.round(mr.height) } : null,
        goRect: gr ? { l: Math.round(gr.left), r: Math.round(gr.right), t: Math.round(gr.top), b: Math.round(gr.bottom), w: Math.round(gr.width), h: Math.round(gr.height) } : null,
        doneRect: dr ? { l: Math.round(dr.left), r: Math.round(dr.right), t: Math.round(dr.top), b: Math.round(dr.bottom), w: Math.round(dr.width), h: Math.round(dr.height) } : null,
        msgsH: mr ? Math.round(mr.height) : null,
        msgsScrollH: msgs ? msgs.scrollHeight : null,
        msgsScrollTop: msgs ? Math.round(msgs.scrollTop) : null,
        msgsChildren: msgs ? msgs.children.length : null,
        boxIsLastInMsgs: !!(msgs && box && msgs.lastElementChild === box),
        innerScrollW: inner ? inner.scrollWidth : null, innerClientW: inner ? inner.clientWidth : null,
        boxScrollW: box ? box.scrollWidth : null, boxClientW: box ? box.clientWidth : null,
        bubbleScrollW: b ? b.scrollWidth : null, bubbleClientW: b ? b.clientWidth : null,
        chipsDisplay: b && b.querySelector('.cb-chips') ? getComputedStyle(b.querySelector('.cb-chips')).display : '',
        firstMsgText: firstMsg ? (firstMsg.innerText || '') : '',
        msgsText: msgs ? (msgs.innerText || '') : '',
        vw: window.innerWidth, vh: window.innerHeight
      };
    }"""

    async with async_playwright() as p:
        browser = await p.chromium.launch(args=['--no-sandbox'])

        # ══ A. PC 1440×900 ═════════════════════════════════════════════════════
        ctx = await new_ctx(browser, {'width': 1440, 'height': 900}, False)
        pg = await open_dash(ctx, 'pc-dash')
        s0 = await pg.evaluate(SIDEBAR_PROBE)
        dot0 = await pg.evaluate("""() => { const btn = document.getElementById('jisuChiefBtn');
          const after = btn ? getComputedStyle(btn, '::after') : null;
          return { hasCdc: !!(btn && btn.classList.contains('has-cdc')), afterContent: after ? after.content : '', afterW: after ? after.width : '' }; }""")
        pre = await pg.evaluate("""() => { const box = document.getElementById('chiefDailyCheck');
          const b = document.getElementById('chiefBubble');
          const cs = box ? getComputedStyle(box) : null;
          return { boxHidden: box ? box.hidden : null, boxDisplay: cs ? cs.display : '', bubbleOpen: !!(b && b.classList.contains('is-open')),
                   boxVisible: !!(box && box.getBoundingClientRect().width > 0 && cs.display !== 'none') }; }""")
        check('A-1 PC — 사이드바에 #chiefDailyCheck/전용 스타일 없음 · 카드는 #chiefBubble 안 대화창(#cbMsgs) 맨 아래 · 말풍선 닫힘 중엔 카드 숨김 + 캐릭터 점(has-cdc)',
              (not s0['sideHasDaily']) and (not s0['sideHasDailyCss']) and s0['sideDailyStyleCount'] == 0 and s0['boxClosestBubble']
              and s0['boxClosestMsgs'] and (not s0['boxClosestSide']) and s0['boxParentId'] == 'cbMsgs' and s0['boxIsLastInMsgs']
              and s0['sumHidden'] is False and s0['sumNextId'] == 'sideToolsRow' and s0['overflow'] == 0
              and pre['bubbleOpen'] is False and pre['boxVisible'] is False and pre['boxHidden'] is False
              and dot0['hasCdc'] and dot0['afterContent'] not in ('', 'none', 'normal'),
              {'sidebar': s0, 'pre': pre, 'dot': dot0})

        shot_side = os.path.join(OUT, 'posco-m-dc-bubble-pc-sidebar-1440-20261222.png')
        await pg.screenshot(path=shot_side)
        check('S-1 PC 1440 사이드바(말풍선 닫힘) 스크린샷 저장', os.path.getsize(shot_side) > 10000, shot_side)

        # 말풍선 열기
        await pg.click('#jisuChiefBtn')
        await pg.wait_for_timeout(900)
        b1 = await pg.evaluate(BUBBLE_PROBE)
        inside = (b1['bubbleRect'] and b1['rect'] and b1['rect']['l'] >= b1['bubbleRect']['l'] - 1
                  and b1['rect']['r'] <= b1['bubbleRect']['r'] + 1 and b1['rect']['t'] >= b1['bubbleRect']['t'] - 1
                  and b1['rect']['b'] <= b1['bubbleRect']['b'] + 1)
        in_msgs = (b1['msgsRect'] and b1['rect'] and b1['rect']['t'] >= b1['msgsRect']['t'] - 1 and b1['rect']['b'] <= b1['msgsRect']['b'] + 1)
        hits_view = (b1['rect'] and b1['rect']['l'] >= 0 and b1['rect']['r'] <= b1['vw'] and b1['rect']['t'] >= 0 and b1['rect']['b'] <= b1['vh'])
        no_over = (b1['innerScrollW'] is not None and b1['innerScrollW'] <= b1['innerClientW'] + 1
                   and b1['boxScrollW'] <= b1['boxClientW'] + 1 and b1['bubbleScrollW'] <= b1['bubbleClientW'] + 1)
        check('A-2 PC 말풍선 열림 — 오늘의 확인 카드가 대화창 맨 아래(bottom 고정)에 통째로 노출 · 바로 확인하기/확인 완료 버튼 · 가로 넘침 0 · 화면 안',
              b1['open'] and b1['hidden'] is False and b1['boxVisible'] and b1['key'] == 'kpi_photo'
              and re.match(r'^오늘은 .*확인해 보세요$', b1['title'] or '') is not None
              and b1['goText'] == '바로 확인하기' and b1['doneText'] == '확인 완료'
              and '지수 비서실장 · 오늘의 확인 1가지' in (b1['head'] or '')
              and inside and in_msgs and hits_view and no_over and b1['boxPos'] == 'sticky' and b1['boxIsLastInMsgs']
              and b1['goRect'] and b1['goRect']['w'] > 40 and b1['goRect']['h'] > 15
              and b1['goRect']['l'] >= b1['rect']['l'] and b1['goRect']['r'] <= b1['rect']['r'] and b1['goRect']['b'] <= b1['rect']['b']
              and b1['doneRect'] and b1['doneRect']['w'] > 40 and b1['doneRect']['r'] <= b1['rect']['r'] and b1['doneRect']['b'] <= b1['rect']['b']
              and (b1['msgsH'] or 0) > 30,
              {'box': b1['rect'], 'msgs': b1['msgsRect'], 'bubble': b1['bubbleRect'], 'msgsH': b1['msgsH'], 'scroll': [b1['msgsScrollH'], b1['msgsScrollTop']],
               'innerW': [b1['innerScrollW'], b1['innerClientW']], 'key': b1['key'], 'title': b1['title'], 'go': b1['goRect'], 'done': b1['doneRect'],
               'pos': b1['boxPos'], 'chips': b1['chipsDisplay']})

        dup = ('🗒️' in (b1['firstMsgText'] or '')) or ((b1['title'] or '') in (b1['firstMsgText'] or ''))
        check('A-3 PC 인사말 — 🗒️ 오늘의 확인 줄/제목이 인사말 말풍선에 중복되지 않음(카드에서 한 곳으로)', (not dup), {'dup': dup, 'first': (b1['firstMsgText'] or '')[:120]})

        shot_open = os.path.join(OUT, 'posco-m-dc-bubble-pc-open-1440-20261222.png')
        await pg.screenshot(path=shot_open)
        check('S-2 PC 1440 말풍선 열림 스크린샷 저장', os.path.getsize(shot_open) > 10000, shot_open)

        # 바로 확인하기 클릭 → 특이사항 영역 강조 · 카드 유지
        await pg.click('#chiefDailyCheck [data-cdc-go]')
        await pg.wait_for_timeout(400)
        click1 = await pg.evaluate("""() => { const box = document.getElementById('chiefDailyCheck');
          const hm = document.querySelector('.home-memo');
          const b = document.getElementById('chiefBubble');
          return { hidden: box.hidden, flashing: !!(hm && hm.classList.contains('jisu-search-flash')),
                   bubbleOpen: !!(b && b.classList.contains('is-open')) }; }""")
        check('A-4 PC 「바로 확인하기」 클릭 — 동작 실행(특이사항 영역 강조) · 카드 유지 · 말풍선 유지',
              click1['hidden'] is False and click1['flashing'] and click1['bubbleOpen'], click1)

        # 확인 완료 클릭 → 숨김 + localStorage 저장 + 캐릭터 점 제거
        await pg.click('#chiefDailyCheck [data-cdc-done]')
        await pg.wait_for_timeout(300)
        done1 = await pg.evaluate("""() => { const box = document.getElementById('chiefDailyCheck');
          const k = new Date(Date.now()+9*3600*1000);
          const day = k.getUTCFullYear()+'-'+String(k.getUTCMonth()+1).padStart(2,'0')+'-'+String(k.getUTCDate()).padStart(2,'0');
          return { hidden: box.hidden, ariaHidden: box.getAttribute('aria-hidden'), store: localStorage.getItem('jisu-chief-daily-check-v1:'+day),
                   hasCdc: document.getElementById('jisuChiefBtn').classList.contains('has-cdc'), day: day }; }""")
        check('A-5 PC 「확인 완료」 클릭 — 카드 숨김 · 당일 날짜 키 저장 · 캐릭터 점 제거',
              done1['hidden'] is True and done1['ariaHidden'] == 'true' and bool(done1['store']) and done1['hasCdc'] is False, done1)

        # 새로고침 → 당일 숨김 유지
        await reload_dash(pg, 'pc-dash-reload')
        after = await pg.evaluate("""() => { const box = document.getElementById('chiefDailyCheck');
          const k = new Date(Date.now()+9*3600*1000);
          const day = k.getUTCFullYear()+'-'+String(k.getUTCMonth()+1).padStart(2,'0')+'-'+String(k.getUTCDate()).padStart(2,'0');
          return { hidden: box.hidden, store: localStorage.getItem('jisu-chief-daily-check-v1:'+day),
                   hasCdc: document.getElementById('jisuChiefBtn').classList.contains('has-cdc'),
                   inBubble: !!box.closest('#chiefBubble') }; }""")
        await pg.click('#jisuChiefBtn')
        await pg.wait_for_timeout(800)
        after_open = await pg.evaluate("""() => { const box = document.getElementById('chiefDailyCheck');
          const b = document.getElementById('chiefBubble');
          return { bubbleOpen: !!(b && b.classList.contains('is-open')), boxHidden: box.hidden,
                   boxVisible: !!(box.getBoundingClientRect().width > 0 && getComputedStyle(box).display !== 'none') }; }""")
        check('A-6 PC 새로고침 후 — 당일 숨김 유지(저장 키 유지 · 카드 안 보임 · 말풍선 열어도 미노출 · 캐릭터 점 없음)',
              after['hidden'] is True and bool(after['store']) and after['hasCdc'] is False and after['inBubble']
              and after_open['bubbleOpen'] and after_open['boxHidden'] is True and after_open['boxVisible'] is False,
              {'after': after, 'open': after_open})
        await ctx.close()

        # ══ B. 모바일 412×915 ══════════════════════════════════════════════════
        ctx2 = await new_ctx(browser, {'width': 412, 'height': 915}, True)
        pg2 = await open_dash(ctx2, 'm412-dash', denied=True)
        s2 = await pg2.evaluate(SIDEBAR_PROBE)
        pill2 = await pg2.evaluate("""() => { const pill = document.getElementById('jisuNotifAsk');
          if (!pill) return { exists: false };
          const prev = pill.previousElementSibling;
          return { exists: true, text: pill.textContent, inSide: !!pill.closest('.cmd-side'), inline: pill.classList.contains('jisu-notif-inline'),
                   prevId: prev ? (prev.id || prev.className) : '', pos: getComputedStyle(pill).position }; }""")
        dot2 = await pg2.evaluate("""() => { const btn = document.getElementById('jisuChiefBtn');
          const after = btn ? getComputedStyle(btn, '::after') : null;
          return { hasCdc: !!(btn && btn.classList.contains('has-cdc')), afterContent: after ? after.content : '' }; }""")
        check('B-1 412 모바일 — 사이드바에 #chiefDailyCheck 없음 · 알림 알약은 교대 요약 뒤 사이드바 흐름 · 가로 넘침 0 · 캐릭터 점 표시',
              (not s2['sideHasDaily']) and (not s2['sideHasDailyCss']) and s2['boxClosestBubble'] and s2['boxClosestMsgs']
              and (not s2['boxClosestSide']) and s2['boxIsLastInMsgs']
              and s2['overflow'] == 0 and pill2.get('exists') and pill2.get('inSide') and pill2.get('inline')
              and pill2.get('prevId') == 'shiftCompletionSummary' and dot2['hasCdc']
              and dot2['afterContent'] not in ('', 'none', 'normal'),
              {'sidebar': s2, 'pill': pill2, 'dot': dot2})

        shot_mside = os.path.join(OUT, 'posco-m-dc-bubble-mobile-sidebar-412-20261222.png')
        await pg2.evaluate("() => window.scrollTo(0, 0)")
        await pg2.wait_for_timeout(200)
        await pg2.screenshot(path=shot_mside)

        await pg2.click('#jisuChiefBtn')
        await pg2.wait_for_timeout(900)
        b2 = await pg2.evaluate(BUBBLE_PROBE)
        inside2 = (b2['bubbleRect'] and b2['rect'] and b2['rect']['l'] >= b2['bubbleRect']['l'] - 1
                   and b2['rect']['r'] <= b2['bubbleRect']['r'] + 1 and b2['rect']['t'] >= b2['bubbleRect']['t'] - 1
                   and b2['rect']['b'] <= b2['bubbleRect']['b'] + 1)
        in_msgs2 = (b2['msgsRect'] and b2['rect'] and b2['rect']['t'] >= b2['msgsRect']['t'] - 1 and b2['rect']['b'] <= b2['msgsRect']['b'] + 1)
        view2 = (b2['rect'] and b2['rect']['l'] >= 0 and b2['rect']['r'] <= b2['vw'] and b2['rect']['t'] >= 0 and b2['rect']['b'] <= b2['vh'])
        go_view2 = (b2['goRect'] and b2['goRect']['w'] > 40 and b2['goRect']['h'] > 15 and b2['goRect']['l'] >= 0 and b2['goRect']['r'] <= b2['vw'] and b2['goRect']['b'] <= b2['vh'])
        done_view2 = (b2['doneRect'] and b2['doneRect']['w'] > 40 and b2['doneRect']['r'] <= b2['vw'] and b2['doneRect']['b'] <= b2['vh'])
        no_over2 = (b2['innerScrollW'] is not None and b2['innerScrollW'] <= b2['innerClientW'] + 1 and b2['boxScrollW'] <= b2['boxClientW'] + 1)
        check('B-2 412 모바일 말풍선 열림 — 카드가 말풍선·대화창·화면 안에 통째로 노출 · 바로 확인하기/확인 완료 버튼 보이고 누를 수 있음 · 가로 넘침 0',
              b2['open'] and b2['hidden'] is False and b2['boxVisible'] and b2['key'] == 'kpi_photo'
              and b2['goText'] == '바로 확인하기' and b2['doneText'] == '확인 완료'
              and inside2 and in_msgs2 and view2 and go_view2 and done_view2 and no_over2 and b2['boxIsLastInMsgs'] and (b2['msgsH'] or 0) > 20,
              {'box': b2['rect'], 'msgs': b2['msgsRect'], 'bubble': b2['bubbleRect'], 'go': b2['goRect'], 'done': b2['doneRect'], 'msgsH': b2['msgsH'],
               'innerW': [b2['innerScrollW'], b2['innerClientW']], 'vw': b2['vw'], 'vh': b2['vh'], 'chips': b2['chipsDisplay']})

        shot_mopen = os.path.join(OUT, 'posco-m-dc-bubble-mobile-open-412-20261222.png')
        await pg2.screenshot(path=shot_mopen)
        check('S-3 412 모바일 말풍선 열림 스크린샷 저장', os.path.getsize(shot_mopen) > 10000, shot_mopen)

        await pg2.click('#chiefDailyCheck [data-cdc-go]')
        await pg2.wait_for_timeout(400)
        mclick = await pg2.evaluate("""() => { const box = document.getElementById('chiefDailyCheck');
          const hm = document.querySelector('.home-memo');
          return { flashing: !!(hm && hm.classList.contains('jisu-search-flash')), hidden: box.hidden }; }""")
        check('B-3 412 모바일 「바로 확인하기」 클릭 — 동작 실행(특이사항 영역 강조) · 카드 유지',
              mclick['flashing'] and mclick['hidden'] is False, mclick)

        # 모바일 말풍선은 캐릭터 버튼을 따라가므로(기존 동작) 특이사항으로 스크롤된 뒤에는 맨 위로 돌아와 말풍선을 화면에 다시 불러온다
        await pg2.evaluate("() => window.scrollTo(0, 0)")
        await pg2.wait_for_timeout(500)
        await pg2.click('#chiefDailyCheck [data-cdc-done]')
        await pg2.wait_for_timeout(300)
        mdone = await pg2.evaluate("""() => { const box = document.getElementById('chiefDailyCheck');
          const k = new Date(Date.now()+9*3600*1000);
          const day = k.getUTCFullYear()+'-'+String(k.getUTCMonth()+1).padStart(2,'0')+'-'+String(k.getUTCDate()).padStart(2,'0');
          return { hidden: box.hidden, store: localStorage.getItem('jisu-chief-daily-check-v1:'+day),
                   hasCdc: document.getElementById('jisuChiefBtn').classList.contains('has-cdc') }; }""")
        await reload_dash(pg2, 'm412-reload', denied=True)
        mafter = await pg2.evaluate("""() => { const box = document.getElementById('chiefDailyCheck');
          const k = new Date(Date.now()+9*3600*1000);
          const day = k.getUTCFullYear()+'-'+String(k.getUTCMonth()+1).padStart(2,'0')+'-'+String(k.getUTCDate()).padStart(2,'0');
          return { hidden: box.hidden, store: localStorage.getItem('jisu-chief-daily-check-v1:'+day),
                   hasCdc: document.getElementById('jisuChiefBtn').classList.contains('has-cdc') }; }""")
        check('B-4 412 모바일 「확인 완료」 → 숨김·저장·점 제거 → 새로고침 후에도 당일 숨김 유지',
              mdone['hidden'] is True and bool(mdone['store']) and mdone['hasCdc'] is False
              and mafter['hidden'] is True and bool(mafter['store']) and mafter['hasCdc'] is False,
              {'done': mdone, 'after': mafter})
        await ctx2.close()

        # ══ D. 오류·네트워크 ══════════════════════════════════════════════════
        check('D-1 pageerror 0 · 콘솔 error 0(차단 외부 제외)', len(errors) == 0, errors[:5])
        badnet = [x for x in attempted if re.search(r'firebaseio|ntfy|api/push|kpi-rollup|kakao|solapi', x['u'])]
        check('D-2 운영 DB 쓰기·실제 푸시/알림 요청 0 (외부 요청은 전부 차단)', len(badnet) == 0,
              {'attempted': len(attempted), 'bad': badnet[:5]})

        # ══ L. 라이브 SHA256 ═══════════════════════════════════════════════════
        if LIVE:
            local_bytes = open(os.path.join(ROOT, 'JISU', 'index.html'), 'rb').read()
            req = urllib.request.Request(ORIGIN + 'index.html?qa=' + str(int(time.time())), headers={'User-Agent': 'Mozilla/5.0', 'Cache-Control': 'no-cache'})
            live_bytes = urllib.request.urlopen(req, timeout=40).read()
            check('L-1 JISU/index.html 라이브 SHA256 == 로컬',
                  hashlib.sha256(live_bytes).hexdigest() == hashlib.sha256(local_bytes).hexdigest(),
                  {'live': hashlib.sha256(live_bytes).hexdigest()[:24], 'local': hashlib.sha256(local_bytes).hexdigest()[:24], 'bytes': len(live_bytes)})
        await browser.close()

    passed = sum(1 for r in RESULT if r['ok'])
    total = len(RESULT)
    print('\nTOTAL %d checks, PASS %d, FAIL %d' % (total, passed, total - passed))
    outj = os.path.join(OUT, 'posco-m-dc-bubble-qa-%s-20261222.json' % ('live' if LIVE else 'local'))
    with open(outj, 'w', encoding='utf-8') as f:
        json.dump({'live': LIVE, 'at': time.strftime('%Y-%m-%d %H:%M:%S'), 'pass': passed, 'total': total, 'checks': RESULT}, f, ensure_ascii=False, indent=1)
    print('json:', outj)
    sys.exit(0 if passed == total else 1)


asyncio.run(main())
