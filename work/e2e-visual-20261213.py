#!/usr/bin/env python3
"""POSCO-M 2026-12-13 렌더 확인 (격리 Chromium, 로컬 http 외 모든 요청 차단).

① 비서실장 말풍선: 테리어 캐릭터 + 상단 우측 32×32 원형 🔊·📞  (PC/412)
② 사이드바 상단 경고(angry) 244×144 확대 — 사이드바 좌우 잘림 없음
③ 지도 1안: 카드만 새 마법공학 지도, 화면 전체 배경은 forest-bg 그대로(2중 겹침 없음)
④ ?weather=rain|snow — 지도 영역(#mapStage)에만 대기 비네팅·번개·입자, 사이드바·배경 그대로
⑤ 모바일 달력 — 날짜 줄이 고양이 옆(일괄등록 바 위)으로 내려와 빈 공간 없음
증적: /workspace/downloads/posco-m-*.png + posco-m-visual-20261213.json
"""
import functools, http.server, json, os, threading
from playwright.sync_api import sync_playwright

ROOT = '/workspace'
REPO = f'{ROOT}/repos/POSCO-M'
OUT = f'{ROOT}/downloads'
os.environ['LD_LIBRARY_PATH'] = ':'.join([
    '/workspace/.tools/sysroot/usr/lib/x86_64-linux-gnu',
    '/workspace/tmp/verify/libs/usr/lib/x86_64-linux-gnu',
    '/workspace/tmp/libs',
    '/workspace/.local/chromedeps/extracted/usr/lib/x86_64-linux-gnu',
])
PORT = 8951
BASE = f'http://127.0.0.1:{PORT}'

SEED = """
(function(){
  try{
    var ls = window.localStorage;
    ls.setItem('jisu-admin-session-v1', JSON.stringify({role:'dev', id:'7777', sid:'visual-e2e', device:'desktop', at:Date.now()}));
    var KST = new Intl.DateTimeFormat('en-CA',{timeZone:'Asia/Seoul',year:'numeric',month:'2-digit',day:'2-digit'}).format(new Date());
    ls.setItem('jisu-commands-v1', JSON.stringify([
      {id:'s1',target:'inbound',kind:'instruction',text:'입고 HH 36 TON',at:'12. 13. 08:00',day:KST},
      {id:'s2',target:'outbound',kind:'instruction',text:'출고 L1 18 TON',at:'12. 13. 08:30',day:KST,carryCount:2,carryFrom:'2026-12-10'},
      {id:'s3',target:'packaging',kind:'instruction',text:'포장 2동 똥백 2 LOT',at:'12. 13. 09:00',day:KST}
    ]));
  }catch(e){}
})();
"""

handler = functools.partial(http.server.SimpleHTTPRequestHandler, directory=REPO)
handler.log_message = lambda *a, **k: None
srv = http.server.ThreadingHTTPServer(('127.0.0.1', PORT), handler)
threading.Thread(target=srv.serve_forever, daemon=True).start()

results, blocked = {}, []


def ctx_of(p, w, h, mobile):
    b = p.chromium.launch(args=['--no-sandbox', '--disable-dev-shm-usage', '--disable-gpu'])
    ctx = b.new_context(viewport={'width': w, 'height': h}, is_mobile=mobile, has_touch=mobile, device_scale_factor=1)
    return b, ctx


def open_page(ctx, url_path, logs):
    page = ctx.new_page()
    page.on('console', lambda m: logs['console'].append(m.type + ': ' + m.text) if m.type == 'error' else None)
    page.on('pageerror', lambda e: logs['errors'].append(str(e)[:300]))

    def route(rt):
        u = rt.request.url
        if u.startswith(BASE):
            return rt.continue_()
        blocked.append(u.split('?')[0])
        return rt.fulfill(status=204, body='')

    page.route('**/*', route)
    # 18시 일일보고서 엑셀 확인창이 화면 전체를 흐리게(backdrop blur) 덮어 증적이 가려진다.
    # 확인창 자체는 이 작업과 무관하므로 '다운로드 안 함'으로 고정한다(다운로드·저장 없음 = 운영 영향 0).
    page.add_init_script("""
      (() => {
        const no = () => Promise.resolve(false);
        try { Object.defineProperty(window, 'jisuConfirmDownload', { configurable: true, get: () => no, set: () => {} }); } catch(_) {}
        try { Object.defineProperty(window, 'jisuConfirm', { configurable: true, get: () => no, set: () => {} }); } catch(_) {}
      })();
    """)
    page.goto(f'{BASE}/JISU/index.html{url_path}', wait_until='domcontentloaded', timeout=90000)
    page.wait_for_timeout(600)
    page.evaluate(SEED)
    page.reload(wait_until='domcontentloaded', timeout=90000)
    try:
        page.wait_for_selector('#cmdList', timeout=60000)
    except Exception:
        pass
    page.wait_for_timeout(2200)
    # 18시 일일보고서 엑셀 확인창(#dlConfirmModal)은 backdrop-filter 로 화면 전체를 흐릴뿐 아니라
    # 18시 이후 반복해서 다시 뜬다. 이 작업과 무관한 창이므로 스타일로 항상 숨긴다(다운로드·저장 없음).
    page.add_style_tag(content='#dlConfirmModal{display:none !important;}')
    page.evaluate("""() => {
      document.documentElement.classList.remove('jg-locked','jg-pending-lock');
      const g=document.getElementById('jgGate'); if(g) g.style.display='none';
      document.querySelectorAll('.hz-debate-bubble').forEach(n=>n.remove());
      try{ window.jisuConfirmCancelDownload && window.jisuConfirmCancelDownload(); }catch(_){}
      const dl=document.getElementById('dlConfirmModal'); if(dl){ dl.remove(); }
      document.querySelectorAll('.inb-confirm-overlay').forEach(n=>n.remove());
      document.querySelectorAll('[id^=dlConfirm]').forEach(n=>{ if(n.id==='dlConfirmTitle'||n.id==='dlConfirmDesc') return; if(n.id==='dlConfirmOk'||n.id==='dlConfirmCancel') return; n.style.display='none'; });
      document.querySelectorAll('.is-open').forEach(n=>{ if(/dl|confirm/i.test(n.id||'')||/confirm/i.test(n.className||'')) n.classList.remove('is-open'); });
      try{ window.scrollTo(0,0); }catch(_){}
    }""")
    page.wait_for_timeout(400)
    return page


def dismiss(page):
    """18시 일일보고서 엑셀 확인창(취소) — 화면 전체 흐림(backdrop blur)이 증적을 가리지 않게 닫는다."""
    for _ in range(3):
        try:
            btn = page.get_by_role('button', name='취소', exact=True)
            if btn.count() > 0 and btn.first.is_visible():
                btn.first.click(timeout=1500)
                page.wait_for_timeout(250)
                continue
        except Exception:
            pass
        try:
            page.evaluate("""() => {
              try{ window.jisuConfirmCancelDownload && window.jisuConfirmCancelDownload(); }catch(_){}
              document.querySelectorAll('.inb-confirm-overlay').forEach(n=>n.remove());
            }""")
        except Exception:
            pass
        break


def run_chief(w, h, mobile, tag):
    logs = {'console': [], 'errors': []}
    d = {}
    with sync_playwright() as p:
        b, ctx = ctx_of(p, w, h, mobile)
        page = open_page(ctx, '', logs)
        d['theme'] = page.evaluate("""() => {
          const cs = getComputedStyle(document.body); const img=document.querySelector('#mapStage > img.map-bg');
          return { bodyBg: cs.backgroundImage.slice(0,180), mapSrc: img&&img.getAttribute('src'),
                   forest:/forest-bg/.test(cs.backgroundImage), hex:/plant-map-hextech/.test(cs.backgroundImage) };
        }""")
        page.evaluate("() => { const b=document.querySelector('#jisuChiefBtn'); if(b) b.click(); }")
        page.wait_for_timeout(1100)
        d['bubble'] = page.evaluate("""() => {
          const r = n => { const b=n.getBoundingClientRect(); return {x:Math.round(b.x),y:Math.round(b.y),w:Math.round(b.width),h:Math.round(b.height),right:Math.round(b.right),bottom:Math.round(b.bottom)}; };
          const b=document.getElementById('chiefBubble'), head=b.querySelector('.cb-head');
          const row=document.getElementById('cbCallRow'), spk=document.getElementById('cbCallSpk');
          const call=document.getElementById('cbCallStart'), close=document.getElementById('cbClose'), badge=b.querySelector('.cb-badge');
          const cs=getComputedStyle(spk);
          return { open:b.classList.contains('is-open'), bubble:r(b), head:r(head), spk:r(spk), call:r(call), close:r(close), badge:r(badge),
                   radius:cs.borderRadius, inHead: !!(row.closest('.cb-head-right')&&row.closest('.cb-head')),
                   gap:getComputedStyle(row).gap,
                   spkOverlapCall: spk.getBoundingClientRect().right > call.getBoundingClientRect().left + 0.5,
                   callOverlapClose: call.getBoundingClientRect().right > close.getBoundingClientRect().left + 0.5,
                   insideBubble: spk.getBoundingClientRect().top >= b.getBoundingClientRect().top - 0.5 && call.getBoundingClientRect().right <= b.getBoundingClientRect().right + 0.5,
                   rightAligned: Math.abs(row.getBoundingClientRect().right - head.getBoundingClientRect().right) < 120 };
        }""")
        d['orb'] = page.evaluate("""async () => {
          const im=new Image(); im.src='./assets/chief-terrier.webp?v=202612132100'; await im.decode().catch(()=>{});
          return {w:im.naturalWidth,h:im.naturalHeight};
        }""")
        page.evaluate("""() => {
          document.querySelectorAll('[role="dialog"],.inb-confirm-overlay,.cal-modal,.rv-modal,#perfModal,#jisuNote,#loginModal,#detailModal,#dlConfirmModal').forEach(n=>{
            if(n.id==='chiefBubble'||n.id==='chiefCallModal') return; n.style.display='none';
          });
        }""")
        page.wait_for_timeout(250)
        dismiss(page)
        page.screenshot(path=f'{OUT}/posco-m-chief-terrier-{tag}-20261213.png')
        try:
            page.locator('#chiefBubble').screenshot(path=f'{OUT}/posco-m-chief-bubble-{tag}-20261213.png')
        except Exception as e:
            d['bubbleShot'] = str(e)[:120]
        # 통화 모달
        d['callModal'] = page.evaluate("""() => {
          const m=document.getElementById('chiefCallModal'); const bg=document.getElementById('chiefCallBg');
          if(!m) return null; m.hidden=false; if(bg) bg.hidden=false;
          const img=m.querySelector('.ccm-orb img'); const rr=img.getBoundingClientRect(); const cs=getComputedStyle(img);
          return { src:img.getAttribute('src'), w:Math.round(rr.width), h:Math.round(rr.height), radius:cs.borderRadius, fit:cs.objectFit };
        }""")
        page.wait_for_timeout(400)
        try:
            page.locator('#chiefCallModal').screenshot(path=f'{OUT}/posco-m-chief-callmodal-{tag}-20261213.png')
        except Exception as e:
            d['modalShot'] = str(e)[:120]
        page.evaluate("""() => { const m=document.getElementById('chiefCallModal'); if(m) m.hidden=true; const c=document.getElementById('chiefCallBg'); if(c) c.hidden=true; }""")
        # 경고 캐릭터
        page.evaluate("""() => {
          const b=document.querySelector('#jisuChiefBtn'); if(b && b.classList.contains('is-open')) b.click();
          const btn=document.getElementById('jisuChiefBtn'); if(btn){ btn.classList.remove('is-detect'); btn.classList.add('is-angry'); }
        }""")
        page.wait_for_timeout(700)
        d['angry'] = page.evaluate("""() => {
          const btn=document.getElementById('jisuChiefBtn'); const img=btn&&btn.querySelector('.jcb-angry-img');
          const side=document.querySelector('#cmdSide')||document.querySelector('.cmd-side');
          if(!img||!side) return null;
          const r=img.getBoundingClientRect(), rs=side.getBoundingClientRect(); const cs=getComputedStyle(img);
          return { w:Math.round(r.width), h:Math.round(r.height), disp:cs.display, top:cs.top, left:cs.left,
                   left_px:Math.round(r.left), right_px:Math.round(r.right), sideLeft:Math.round(rs.left), sideRight:Math.round(rs.right),
                   insideSide: r.left >= rs.left - 0.5 && r.right <= rs.right + 0.5,
                   natural: img.naturalWidth+'x'+img.naturalHeight };
        }""")
        page.screenshot(path=f'{OUT}/posco-m-angry-zoom-20261213.png' if tag == 'pc' else f'{OUT}/posco-m-angry-zoom-412-20261213.png')
        d['overflow'] = page.evaluate("() => ({ doc: document.documentElement.scrollWidth, win: window.innerWidth })")
        d['console'] = logs['console']
        d['errors'] = logs['errors']
        ctx.close(); b.close()
    return d


def run_weather(w, h, mobile, state, tag):
    logs = {'console': [], 'errors': []}
    d = {}
    with sync_playwright() as p:
        b, ctx = ctx_of(p, w, h, mobile)
        page = open_page(ctx, f'?weather={state}', logs)
        page.wait_for_timeout(1500)
        page.evaluate("""() => {
          try{ window.jisuConfirmCancelDownload && window.jisuConfirmCancelDownload(); }catch(_){}
          const dl=document.getElementById('dlConfirmModal'); if(dl) dl.remove();
          document.querySelectorAll('.inb-confirm-overlay').forEach(n=>n.remove());
        }""")
        page.wait_for_timeout(500)
        d['info'] = page.evaluate("""() => {
          const stage=document.getElementById('mapStage');
          const atmo=stage.querySelector('.atmo-overlay'), flash=item=>item;
          const fl=stage.querySelector('.lightning-flash'), cv=document.getElementById('weatherFx');
          const cs=n=>n?getComputedStyle(n):null;
          const bodyBg=getComputedStyle(document.body).backgroundImage;
          return { attr: stage.getAttribute('data-weather'), cls: stage.className,
                   atmoOpacity: cs(atmo)?cs(atmo).opacity:null,
                   atmoBg: cs(atmo)?cs(atmo).backgroundImage.slice(0,120):null,
                   atmoPE: cs(atmo)?cs(atmo).pointerEvents:null, atmoZ: cs(atmo)?cs(atmo).zIndex:null,
                   flashZ: cs(fl)?cs(fl).zIndex:null, flashPE: cs(fl)?cs(fl).pointerEvents:null,
                   canvasZ: cs(cv)?cs(cv).zIndex:null, canvasPE: cs(cv)?cs(cv).pointerEvents:null,
                   canvasPx: cv?cv.width+'x'+cv.height:null,
                   bodyForest: /forest-bg/.test(bodyBg), bodyHex: /plant-map-hextech/.test(bodyBg),
                   sidebarBg: getComputedStyle(document.querySelector('#cmdSide')||document.body).backgroundColor,
                   mapSrc: (document.querySelector('#mapStage > img.map-bg')||{}).getAttribute?document.querySelector('#mapStage > img.map-bg').getAttribute('src'):null };
        }""")
        # 지도 영역만 잘라 캡처 + 전체 화면 캡처
        dismiss(page)
        page.wait_for_timeout(900)
        page.screenshot(path=f'{OUT}/posco-m-map-weather-{state}{"" if tag=="pc" else "-412"}-20261213.png')
        try:
            page.locator('#mapStage').screenshot(path=f'{OUT}/posco-m-mapstage-weather-{state}{"" if tag=="pc" else "-412"}-20261213.png')
        except Exception as e:
            d['stageShot'] = str(e)[:140]
        d['console'] = logs['console']; d['errors'] = logs['errors']
        ctx.close(); b.close()
    return d


def run_calendar(w, h, mobile, tag):
    logs = {'console': [], 'errors': []}
    d = {}
    with sync_playwright() as p:
        b, ctx = ctx_of(p, w, h, mobile)
        page = open_page(ctx, '', logs)
        page.evaluate("() => { const c=document.getElementById('liveClock'); if(c) c.click(); }")
        page.wait_for_timeout(800)
        page.evaluate("() => { const cell=document.querySelector('#calGrid .cal-cell.is-today'); if(cell) cell.click(); }")
        page.wait_for_timeout(800)
        dismiss(page)
        d['cal'] = page.evaluate("""() => {
          const r=n=>{const b=n.getBoundingClientRect();return {x:Math.round(b.x),y:Math.round(b.y),w:Math.round(b.width),h:Math.round(b.height)};};
          const head=document.querySelector('#czSingleView .cz-head');
          const cat=document.getElementById('czPeekCat');
          const modal=document.getElementById('calModal');
          return { open: modal ? !modal.hidden : false, head: head?r(head):null, cat: cat?r(cat):null,
                   title: (document.getElementById('czTitle')||{}).textContent,
                   headPad: head?getComputedStyle(head).paddingRight:null };
        }""")
        page.screenshot(path=f'{OUT}/posco-m-cal-{tag}-20261213.png')
        try:
            page.locator('#calModal .cal-box').screenshot(path=f'{OUT}/posco-m-cal-box-{tag}-20261213.png')
        except Exception as e:
            d['shot'] = str(e)[:120]
        d['console'] = logs['console']; d['errors'] = logs['errors']
        ctx.close(); b.close()
    return d


def run_calendar_mobile():
    logs = {'console': [], 'errors': []}
    d = {}
    with sync_playwright() as p:
        b, ctx = ctx_of(p, 412, 915, True)
        page = open_page(ctx, '', logs)
        page.evaluate("() => { const c=document.getElementById('liveClock'); if(c) c.click(); }")
        page.wait_for_timeout(900)
        # 오늘 칸 선택(제목·오늘 배지가 뜨게)
        page.evaluate("""() => {
          const cell=document.querySelector('#calGrid .cal-cell.is-today');
          if(cell){ cell.click(); }
        }""")
        page.wait_for_timeout(900)
        d['cal'] = page.evaluate("""() => {
          const r=n=>{const b=n.getBoundingClientRect();return {x:Math.round(b.x),y:Math.round(b.y),w:Math.round(b.width),h:Math.round(b.height),right:Math.round(b.right),bottom:Math.round(b.bottom)};};
          const modal=document.getElementById('calModal');
          const head=document.querySelector('#czSingleView .cz-head');
          const title=document.getElementById('czTitle'); const badge=document.getElementById('czBadge');
          const bar=document.getElementById('czMobileBatchBar'); const cat=document.getElementById('czPeekCat');
          const btn=document.getElementById('czOpenBatchMobileBtn');
          if(!modal||!head||!cat) return null;
          const hb=head.getBoundingClientRect(), cb=cat.getBoundingClientRect(), bb=bar.getBoundingClientRect(), bt=btn.getBoundingClientRect();
          return { open: !modal.hidden, head:r(head), title: title?r(title):null, badge: badge?r(badge):null,
                   cat:r(cat), bar:r(bar), btn:r(btn),
                   headTitle: title? title.textContent.trim():'',
                   sameBand: Math.abs((hb.top+hb.bottom)/2 - (cb.top+cb.bottom)/2) < 70,
                   noOverlap: (document.getElementById('czBadge')||title).getBoundingClientRect().right <= cb.left - 4,
                   gapAboveBar: Math.round(bt.top - hb.bottom),
                   headPaddingRight: getComputedStyle(head).paddingRight };
        }""")
        page.screenshot(path=f'{OUT}/posco-m-cal-mobile-20261213.png')
        try:
            page.locator('#czSingleView .cz-head').screenshot(path=f'{OUT}/posco-m-cal-mobile-head-20261213.png')
            page.locator('#calModal .cal-box').screenshot(path=f'{OUT}/posco-m-cal-mobile-box-20261213.png')
        except Exception as e:
            d['calShot'] = str(e)[:140]
        d['console'] = logs['console']; d['errors'] = logs['errors']
        ctx.close(); b.close()
    return d


results['pc'] = run_chief(1920, 1080, False, 'pc')
results['mobile'] = run_chief(412, 915, True, '412')
results['weather_rain_pc'] = run_weather(1920, 1080, False, 'rain', 'pc')
results['weather_snow_pc'] = run_weather(1920, 1080, False, 'snow', 'pc')
results['weather_rain_412'] = run_weather(412, 915, True, 'rain', '412')
results['weather_snow_412'] = run_weather(412, 915, True, 'snow', '412')
results['calendar'] = run_calendar_mobile()
results['calendar_pc'] = run_calendar(1920, 1080, False, 'pc')
results['blocked'] = sorted(set(blocked))[:10]
print(json.dumps(results, ensure_ascii=False, indent=1))
with open(f'{OUT}/posco-m-visual-20261213.json', 'w', encoding='utf-8') as f:
    json.dump(results, f, ensure_ascii=False, indent=1)
srv.shutdown()
