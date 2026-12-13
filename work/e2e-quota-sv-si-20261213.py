#!/usr/bin/env python3
"""POSCO-M 지수대시보드 — 자가검증(Self-Verification) + 초지능(Super-Intelligence) + 무중단 엔진 E2E (2026-12-13, 빌드 202612131200).

· 로컬 http(127.0.0.1) 외 모든 요청 차단. Gemini 는 429(무료 한도 초과)로 응답해 무중단 폴백 경로만 탄다.
· 1920×1080 · 412×915 두 화면에서
  ① 비서실장 초지능 추론(18시 마감 확률·연쇄 병목·인력 재배치·3인 위원회) ② 자가검증 감사 로그(jisu-sv-audit-v1)
  ③ 일괄처리 자가검증 점수 ④ 구역 자유대화 429 폴백 + 턴 자가검증 ⑤ 콘솔·페이지 예외 0
· 증적: /workspace/downloads/posco-m-quota-sv-si-20261213.png (+ -412.png, .json)
"""
import functools, http.server, json, os, threading, re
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
PORT = 8937
BASE = f'http://127.0.0.1:{PORT}'

SEED = """
(function(){
  try{
    var KST = new Intl.DateTimeFormat('en-CA',{timeZone:'Asia/Seoul',year:'numeric',month:'2-digit',day:'2-digit'}).format(new Date());
    var ls = window.localStorage;
    ls.setItem('jisu-admin-session-v1', JSON.stringify({role:'dev', id:'7777', sid:'quota-sv-si-e2e', device:'desktop', at:Date.now()}));
    ls.setItem('jisu-commands-v1', JSON.stringify([
      {id:'s1',target:'inbound',kind:'instruction',text:'입고 HH 36 TON',at:'12. 13. 08:00',day:KST,urgent:true},
      {id:'s2',target:'inbound',kind:'instruction',text:'입고 사각박스 576 EA',at:'12. 13. 08:10',day:KST,carryCount:3,carryFrom:'2026-12-10'},
      {id:'s3',target:'inbound',kind:'instruction',text:'입고 캡 640 EA',at:'12. 13. 08:20',day:KST,carryCount:2},
      {id:'s4',target:'outbound',kind:'instruction',text:'출고 L1 18 TON',at:'12. 13. 08:30',day:KST},
      {id:'s5',target:'outbound',kind:'instruction',text:'출고 L5 10 TON',at:'12. 13. 08:40',day:KST,completed:true},
      {id:'s6',target:'packaging',kind:'instruction',text:'똥백 2 LOT',at:'12. 13. 08:50',day:KST,carryCount:2},
      {id:'s7',target:'packaging',kind:'instruction',text:'똥백 1 LOT',at:'12. 13. 09:10',day:KST,urgent:true,carryCount:2},
      {id:'s8',target:'pitch',kind:'instruction',text:'피치 4 PLT',at:'12. 13. 09:00',day:KST}
    ]));
    ls.setItem('jisu-playbook-v1', JSON.stringify([{id:'p1',cat:'출하·물량',rule:'출고 상차는 항상 최우선으로 처리해',at:KST,hits:1,updatedAt:KST}]));
    /* Gemini 키가 있는 상태 + 외부 429 모의 = '무료 한도 초과' 실상황 재현 */
    ls.setItem('jisu-chief-gemini-key','AIzaE2E-MOCK-KEY');
    ls.setItem('jisu-gemini-key','AIzaE2E-MOCK-KEY');
  }catch(e){}
})();
"""

serve_dir = REPO
handler = functools.partial(http.server.SimpleHTTPRequestHandler, directory=serve_dir)
handler.log_message = lambda *a, **k: None
srv = http.server.ThreadingHTTPServer(('127.0.0.1', PORT), handler)
threading.Thread(target=srv.serve_forever, daemon=True).start()

results = {}
blocked = []


def run(w, h, mobile, tag):
    console, pageerrors = [], []
    d = {}
    with sync_playwright() as p:
        browser = p.chromium.launch(args=['--no-sandbox', '--disable-dev-shm-usage', '--disable-gpu'])
        ctx = browser.new_context(viewport={'width': w, 'height': h}, is_mobile=mobile, has_touch=mobile)
        page = ctx.new_page()
        page.on('console', lambda m: console.append(m.type + ': ' + m.text) if m.type == 'error' else None)
        page.on('pageerror', lambda e: pageerrors.append(str(e)[:300]))

        def route(rt):
            u = rt.request.url
            if u.startswith(BASE):
                return rt.continue_()
            blocked.append(u.split('?')[0])
            if 'generativelanguage.googleapis.com' in u:
                body = json.dumps({'error': {'code': 429, 'status': 'RESOURCE_EXHAUSTED', 'message': 'You exceeded your current quota (E2E mock)'}})
                return rt.fulfill(status=429, body=body, headers={'content-type': 'application/json'})
            return rt.fulfill(status=204, body='')

        page.route('**/*', route)
        page.goto(f'{BASE}/JISU/index.html', wait_until='domcontentloaded', timeout=90000)
        page.wait_for_timeout(700)
        page.evaluate(SEED)
        page.reload(wait_until='domcontentloaded', timeout=90000)
        try:
            page.wait_for_selector('#cmdList', timeout=60000)
        except Exception as e:
            d['cmdList'] = 'missing: ' + str(e)[:120]
        page.wait_for_timeout(2200)
        page.evaluate("""() => {
          document.documentElement.classList.remove('jg-locked','jg-pending-lock');
          const g=document.getElementById('jgGate'); if(g) g.style.display='none';
          document.querySelectorAll('.hz-debate-bubble').forEach(n=>n.remove());
        }""")
        page.wait_for_timeout(400)
        d['build'] = page.evaluate("(document.querySelector('meta[name=jisu-build]')||{}).content")
        d['shield'] = page.evaluate("""() => {
          const q = window.jisuQuotaShield || null;
          return q ? {chars: typeof q.verifyAndRepairChief, batch: typeof q.verifyAndRepairBatch, debate: typeof q.verifyAndRepairDebate,
                      react: typeof q.verifyAndRepairReaction, diagnose: typeof q.diagnose} : null;
        }""")

        # ── ① 비서실장 초지능 추론(18시 마감 확률) ─────────────────────────
        page.evaluate("() => { const b=document.querySelector('#jisuChiefBtn'); if(b) b.click(); }")
        page.wait_for_timeout(900)
        ask = {}
        try:
            page.fill('#cbInput', '18시 마감 확률 예측해줘')
            page.press('#cbInput', 'Enter')
            page.wait_for_function("() => /18:00 마감 예측|달성 확률/.test((document.querySelector('#cbMsgs')||{}).textContent||'')", timeout=25000)
            ask['deadline'] = True
        except Exception as e:
            ask['deadline'] = 'missing: ' + str(e)[:120]
        page.wait_for_timeout(500)
        try:
            page.fill('#cbInput', '연쇄 병목 시뮬레이션해줘')
            page.press('#cbInput', 'Enter')
            page.wait_for_function("() => /연쇄|인력 재배치|3인 위원회/.test((document.querySelector('#cbMsgs')||{}).textContent||'')", timeout=25000)
            ask['ripple'] = True
        except Exception as e:
            ask['ripple'] = 'missing: ' + str(e)[:120]
        page.wait_for_timeout(600)
        d['chief'] = ask
        d['chiefText'] = page.evaluate("""() => {
          const msgs=[...document.querySelectorAll('#cbMsgs .cb-msg')].slice(-4).map(m=>String(m.textContent).replace(/\\s+/g,' ').slice(0,400));
          return msgs;
        }""")

        # ── ② 자가검증 감사 로그 ──────────────────────────────────────────
        d['audit'] = page.evaluate("""() => {
          let logs=[]; try{ logs = JSON.parse(localStorage.getItem('jisu-sv-audit-v1')||'[]'); }catch(_){}
          return { total: logs.length, channels: [...new Set(logs.map(l=>l.channel))],
                   last: logs.length? logs[logs.length-1]: null, scores: logs.slice(-6).map(l=>l.channel+':'+l.score) };
        }""")
        d['siMemory'] = page.evaluate("""() => { try{ const m=JSON.parse(localStorage.getItem('jisu-si-memory-v1')||'[]'); return {samples:m.length, last:m[m.length-1]||null}; }catch(_){ return null; } }""")

        # ── ③ 일괄처리 자가검증 ───────────────────────────────────────────
        batch = {}
        try:
            page.evaluate("""() => {
              try{ window.jisuSetBatchView(true); }catch(_){}
              const t=document.getElementById('czBatchText');
              const lines=['12월 14일 포장 3동 똥백 2 LOT','12월 14일 출고 L1 18톤','12월 14일 입고 HH 36톤','안녕하세요 수고하십니다'];
              if(t){ t.value=lines.join(String.fromCharCode(10)); t.dispatchEvent(new Event('input',{bubbles:true})); }
              const b=document.getElementById('czBatchAiBtn'); if(b) b.click();
            }""")
            page.wait_for_function("() => /자동 분배 완료/.test((document.querySelector('#czBatchAiNote')||{}).textContent||'')", timeout=30000)
            batch['note'] = page.evaluate("(document.querySelector('#czBatchAiNote')||{}).textContent || ''")
            batch['count'] = page.evaluate("(document.querySelector('#czBatchCountBadge')||{}).textContent || ''")
            batch['cards'] = page.evaluate("document.querySelectorAll('#czBatchPreview .cz-batch-ck').length")
        except Exception as e:
            batch['error'] = str(e)[:160]
        d['batch'] = batch
        page.evaluate("() => { try{ window.jisuSetBatchView(false); }catch(_){} }")
        page.wait_for_timeout(500)

        # ── ④ 구역 자유대화 — 429 폴백 + 턴 자가검증 ──────────────────────
        debate = {'turns': [], 'verdict': ''}
        try:
            page.wait_for_function("() => !(window.__jisuZoneDebate && window.__jisuZoneDebate.isRunning && window.__jisuZoneDebate.isRunning())", timeout=20000)
            page.evaluate("() => { try{ window.jisuDebateInterject('포장 2동 이월 먼저 정리해라'); }catch(_){} }")
            for _ in range(200):
                page.wait_for_timeout(80)
                got = page.evaluate("""() => {
                  const bs=[...document.querySelectorAll('.hz-debate-bubble')].map(b=>String(b.textContent||'').trim()).filter(Boolean);
                  return bs;
                }""")
                if len(got) >= 2:
                    debate['turns'] = got
                    break
            page.wait_for_function("() => !(window.__jisuZoneDebate && window.__jisuZoneDebate.isRunning && window.__jisuZoneDebate.isRunning())", timeout=30000)
            debate['verdict'] = page.evaluate("""() => { const l=[...document.querySelectorAll('#cbMsgs .cb-msg.is-bot .cb-bub')]; return l.length? String(l[l.length-1].textContent).replace(/\\s+/g,' ').slice(0,240):''; }""")
        except Exception as e:
            debate['error'] = str(e)[:160]
        # 429 상황에서 자체 엔진이 만든 대화(무중단 폴백)와 그 자가검증 기록
        debate['fallback'] = page.evaluate("""() => {
          try{
            const api = window.__jisuZoneDebate;
            const st = api.collectZoneState();
            const out = api.buildLocalFallback(st, 'warning');
            return { turns: (out.turns||[]).length, zones: (out.turns||[]).map(t=>t.zone), actions: ((out.verdict||{}).actions||[]).length,
                     verified: !!(out && out._verification), score: out && out._verification ? out._verification.score : null };
          }catch(e){ return 'ERR ' + e.message; }
        }""")
        debate['auditEntry'] = page.evaluate("""() => {
          try{
            const logs = JSON.parse(localStorage.getItem('jisu-sv-audit-v1')||'[]');
            const dbg = logs.filter(l=>l.channel==='debate');
            return dbg.length ? dbg[dbg.length-1] : null;
          }catch(_){ return null; }
        }""")
        d['debate'] = debate
        d['audit2'] = page.evaluate("""() => {
          let logs=[]; try{ logs = JSON.parse(localStorage.getItem('jisu-sv-audit-v1')||'[]'); }catch(_){}
          return { total: logs.length, channels: [...new Set(logs.map(l=>l.channel))], last: logs.slice(-4) };
        }""")
        d['overflow'] = page.evaluate("() => ({ doc: document.documentElement.scrollWidth, win: window.innerWidth })")
        d['layout'] = page.evaluate("""() => {
          const b=document.querySelector('#cfWrap,#chiefBubble'); const r=b?b.getBoundingClientRect():null;
          return r? {w:Math.round(r.width), h:Math.round(r.height), right:Math.round(r.right), vw:window.innerWidth}:null;
        }""")

        shot = f'{OUT}/posco-m-quota-sv-si-20261213' + ('-412' if mobile else '') + '.png'
        page.screenshot(path=shot, full_page=False)
        ctx.close(); browser.close()
    noise = re.compile(r'Failed to load resource|ERR_INSUFFICIENT_RESOURCES|ERR_FAILED|ERR_BLOCKED|the server responded with a status of 429')
    return {'data': d, 'console_errors': [c for c in console if not noise.search(c)],
            'page_errors': pageerrors, 'shot': shot}


results['desktop'] = run(1920, 1080, False, 'desktop')
results['mobile'] = run(412, 915, True, 'mobile')
results['blocked_hosts'] = sorted(set(u.split('/')[2] for u in blocked if '://' in u))
with open(f'{OUT}/posco-m-quota-sv-si-20261213.json', 'w', encoding='utf-8') as f:
    json.dump(results, f, ensure_ascii=False, indent=2)
print(json.dumps(results, ensure_ascii=False, indent=2)[:6000])
srv.shutdown()
