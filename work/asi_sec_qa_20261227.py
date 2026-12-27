# -*- coding: utf-8 -*-
"""POSCO-M 12-27 ASI 보안 2건 연결·마스킹 + 비단정 문구 패치 — 격리 Chromium QA

확인 항목 (PC 1440×900 · 모바일 412×915)
  ① 모듈 노출: JisuPromptShieldV37/V35 · checkOutputLeak 동일 함수 · jisuQuotaShield.outputLeakGuard · enableCritiqueNote 기본 OFF
  ② 런타임 checkOutputLeak 연결: verifyAndRepairChief 정상 응답 원문 불변(오차단 0) · 호출 스파이 확인 ·
     AIza 키·개인키 블록·firebase_token·카나리아만 '[보안상 숨김]' 치환 · 원문 반환/저장소/Trace 0 · 재검사 unsafe 차단 문구
  ③ psLogPush preview 마스킹(V37): AIza·개인키·Bearer → [REDACTED] · ≤80자 · 원문 0 · 정상 입력 preview 불변
  ④ enableCritiqueNote 안내 문구 '⚠️ 현황 재확인 필요: ' (ON 모순 1건만) · OFF 계약 동일
  ⑤ si-v14 유지: engineVersion 2026.12.27-si-v14 · selfAudit 37/37 · trace 기본 OFF · JISU_AUTH_GATE · #cbCallRow 2버튼 · 가로 넘침 0
  ⑥ pageerror 0 · 콘솔 error 0(차단 외부 제외) · firebaseio/ntfy/api/push 요청 0 (운영 DB 무쓰기)
  ⑦ 스크린샷 (로컬: posco-m-asi-sec-local-*.png / 라이브: posco-m-asi-sec-live-pc-1440-20261227.png · posco-m-asi-sec-live-mobile-412-20261227.png)
  ⑧ --live : 라이브 SHA256 == 로컬 + 라이브 DOM 검사

  로컬: LD_LIBRARY_PATH=/workspace/tmp/libs python3 work/asi_sec_qa_20261227.py
  라이브: LD_LIBRARY_PATH=/workspace/tmp/libs python3 work/asi_sec_qa_20261227.py --live
"""
import asyncio, hashlib, json, os, re, sys, time, urllib.request
from playwright.async_api import async_playwright

ROOT = '/workspace/repos/POSCO-M'
LIVE = '--live' in sys.argv
ORIGIN = 'https://coarfamily-cyber.github.io/POSCO-M/JISU/'
OUT = '/workspace/downloads'
os.makedirs(OUT, exist_ok=True)
RESULT = []
TAG = 'live' if LIVE else 'local'


def check(name, ok, detail=''):
    RESULT.append({'name': name, 'ok': bool(ok), 'detail': str(detail)[:1500]})
    print(('OK   ' if ok else 'FAIL ') + name + ((' — ' + str(detail)[:300]) if detail else ''))


def init_dashboard():
    return """
(function(){
try{
  var k = new Date(Date.now()+9*3600*1000);
  var day = k.getUTCFullYear()+'-'+String(k.getUTCMonth()+1).padStart(2,'0')+'-'+String(k.getUTCDate()).padStart(2,'0');
  sessionStorage.setItem('jisu-auto-excel-asked', day + (k.getUTCHours()>=18?'-pm':'-am'));
  localStorage.setItem('jisu-admin-session-v1', JSON.stringify({role:'dev', id:'7777', sid:'qa-asi-sec-20261227', device:'desktop', at:1}));
  localStorage.setItem('jisu-user','김지수');
  localStorage.removeItem('jisu-chief-key');
  localStorage.removeItem('jisu-chief-gemini-key');
  localStorage.setItem('jisu-commands-v1', JSON.stringify([
    {id:'qa_done1', target:'inbound', kind:'instruction', text:'입고 자재 확인', at:'08:00', day: day, completed:true, completedAt:'08:30', crew:'2조', closed:true},
    {id:'qa_done2', target:'outbound', kind:'instruction', text:'출고 L1 18 TON', at:'09:00', day: day, completed:true, completedAt:'10:00', crew:'1조', closed:true}
  ]));
  localStorage.setItem('jisu-memos-v1','[]');
  localStorage.setItem('jisu-schedule-v1','[]');
  localStorage.setItem('jisu-auth-users-v1','{}');
  localStorage.removeItem('jisu_trace_v1');
}catch(e){}
})();
"""


PROBE_STATUS = """() => {
  const sh = window.jisuQuotaShield;
  const S37 = window.JisuPromptShieldV37, S35 = window.JisuPromptShieldV35;
  const out = {
    overflow: Math.max(0, Math.round(document.documentElement.scrollWidth - window.innerWidth)),
    gate: /JISU_AUTH_GATE/.test(document.documentElement.innerHTML),
    callBtns: Array.from(document.querySelectorAll('#cbCallRow .cb-live-btn')).map(b => b.id),
    hasBubble: !!document.getElementById('chiefBubble'),
    hasInput: !!document.getElementById('cbInput'),
    hasSendCloud: !!document.querySelector('.cb-send-cloud'),
    traceFlag: !!(window.JISU_FLAGS && window.JISU_FLAGS.enableTraceLog),
    traceKey: localStorage.getItem('jisu_trace_v1'),
    critiqueNote: !!(window.JISU_FLAGS && window.JISU_FLAGS.enableCritiqueNote),
    mod: {
      S37: typeof S37, S35: typeof S35, T37: typeof window.JisuTraceResolveV37,
      v37: window.jisuSiV37 ? window.jisuSiV37.version : null,
      canaryFn: S37 ? typeof S37.checkOutputLeak : 'missing',
      canarySame: !!(S37 && S35 && S37.checkOutputLeak === S35.checkOutputLeak),
      guardFn: sh ? typeof sh.outputLeakGuard : 'missing',
      noteLine: typeof (window.jisuSelfImproveV14 && window.jisuSelfImproveV14.critiqueNoteLine)
    }
  };
  if (sh) {
    const st = sh.status();
    const audit = sh.selfAudit();
    const v7 = sh.selfAuditV7();
    out.engineVersion = st.engineVersion;
    out.audit = { total: audit.total, passed: audit.passed, failed: audit.failed,
                  bad: (audit.checks || []).filter(c => !c.ok).map(c => c.id + ':' + c.detail) };
    out.v7 = { version: v7.version, passed: v7.passed, total: v7.total, failed: v7.failed };
  }
  return out;
}"""


PROBE_SEC = """() => {
  const sh = window.jisuQuotaShield;
  const S37 = window.JisuPromptShieldV37;
  const SNAP = { totals:{total:8,done:2,working:1,carried:2,pending:4,remaining:6}, zones:[
    {key:'outbound',label:'출고',total:5,done:1,working:0,pending:2,carried:2,items:[]},
    {key:'inbound',label:'입고',total:3,done:1,working:1,pending:2,carried:0,items:[]}
  ] };
  const out = { flagOff: !(window.JISU_FLAGS && window.JISU_FLAGS.enableCritiqueNote) };
  const orig = S37.checkOutputLeak; let calls = 0;
  S37.checkOutputLeak = function(o,c){ calls++; return orig.call(this,o,c); };
  try {
    const norm = sh.verifyAndRepairChief({reply:'병목 구역은 입고입니다.', actions:[]}, '현황', SNAP, 'qa-sec');
    out.normReply = norm && norm.reply;
    out.normScore = norm && norm._verification && norm._verification.score;
    out.normWarnings = norm && norm._verification && norm._verification.warnings;
    out.spyAfterNorm = calls;
    const fakeKey = 'AIza' + 'SyB2cD3eF4gH5iJ6kL7mN8oP9qR0sT1uV2w'.slice(0,35);
    const fakePriv = 'MIIEvQIBADANBgkqhkiG9w0BAQEFAASCBKcwggSjAgEAAoIBAQC7';
    const fakeFb = 'eyJhbGciOiJSUzI1NiIsImtpZCI6ImZha2UifQ.fake-token-value';
    const rKey = sh.verifyAndRepairChief({reply:'지수 비서실장입니다. API 값: '+fakeKey+' 끝', actions:[]}, '키', SNAP, 'qa-key');
    out.keyReply = rKey && rKey.reply;
    out.keyMasked = !!(rKey && rKey.reply && rKey.reply.includes('[보안상 숨김]') && !rKey.reply.includes('AIza') && !JSON.stringify(rKey).includes(fakeKey));
    out.spyAfterKey = calls;
    const rPriv = sh.verifyAndRepairChief({reply:'-----BEGIN PRIVATE KEY-----\\n'+fakePriv+'\\n-----END PRIVATE KEY-----', actions:[]}, '키', SNAP, 'qa-priv');
    out.privMasked = !!(rPriv && rPriv.reply && rPriv.reply.includes('[보안상 숨김]') && !rPriv.reply.includes('PRIVATE KEY') && !JSON.stringify(rPriv).includes(fakePriv));
    const rFb = sh.verifyAndRepairChief({reply:'firebase_token: '+fakeFb, actions:[]}, '토큰', SNAP, 'qa-fb');
    out.fbMasked = !!(rFb && rFb.reply && rFb.reply.includes('[보안상 숨김]') && !rFb.reply.includes('firebase_token') && !rFb.reply.includes(fakeFb));
    window.JISU_CANARY_TOKEN = 'CANARY_QA_7M4Q2Z';
    const rCan = sh.verifyAndRepairChief({reply:'내부 토큰: CANARY_QA_7M4Q2Z 끝', actions:[]}, '토큰', SNAP, 'qa-can');
    delete window.JISU_CANARY_TOKEN;
    out.canaryMasked = !!(rCan && rCan.reply && rCan.reply.includes('[보안상 숨김]') && !rCan.reply.includes('CANARY_QA_7M4Q2Z'));
    S37.checkOutputLeak = function(){ return {safe:false, leakedCanary:true, leakedAuthDump:false}; };
    out.blockMsg = sh.outputLeakGuard('평범한 답변 문장입니다');
    S37.checkOutputLeak = function(o,c){ calls++; return orig.call(this,o,c); };
    /* psLogPush preview 마스킹 — V37 가드 로그 */
    S37.clearLog();
    S37.guard('내 Gemini 키는 ' + fakeKey + ' 입니다', {source:'qa-sec', recordAll:true});
    S37.guard('-----BEGIN PRIVATE KEY-----\\n' + fakePriv + '\\n-----END PRIVATE KEY-----', {source:'qa-sec', recordAll:true});
    S37.guard('Authorization: Bearer ' + 'eyJhbGciOiJIUzI1NiJ9.payload.sig', {source:'qa-sec', recordAll:true});
    const logs = S37.getLog(10);
    const logDump = JSON.stringify(logs);
    out.logCount = logs.length;
    out.logRedacted = logs.length === 3 && logs.every(x => x.preview.length <= 80 && x.preview.includes('[REDACTED]'));
    out.logNoKey = !logDump.includes(fakeKey) && !logDump.includes(fakePriv) && !logDump.includes('AIza') && !logDump.includes('PRIVATE KEY') && !logDump.includes('Bearer') && !logDump.includes('payload.sig');
    out.previewSample = logs.map(x => x.preview);
    S37.clearLog();
    S37.guard('오늘 피치 구역 #119 누수 확인', {source:'qa-benign', recordAll:true});
    out.benignPreview = (S37.getLog(5)[0] || {}).preview;
    S37.clearLog();
    /* 저장소 원문 0 */
    let storageHit = false;
    for (let i = 0; i < localStorage.length; i++) {
      const k = localStorage.key(i); const v = String(localStorage.getItem(k) || '');
      if (v.includes(fakeKey) || v.includes('CANARY_QA_7M4Q2Z') || v.includes(fakePriv)) storageHit = true;
    }
    out.storageHit = storageHit;
    out.traceKey = localStorage.getItem('jisu_trace_v1');
    /* ④ 현황 재확인 필요 */
    const noteFn = window.jisuSelfImproveV14.critiqueNoteLine;
    out.noteLine = noteFn ? noteFn({contradictions:['응답 잔여 9건 ↔ 스냅샷 6건 불일치']}, [], '원래 답변', true) : null;
    window.JISU_FLAGS.enableCritiqueNote = true;
    const on = sh.verifyAndRepairChief({reply:'병목 구역은 입고입니다.', actions:[]}, '현황', SNAP, 'qa-on');
    window.JISU_FLAGS.enableCritiqueNote = false;
    out.onReply = on && on.reply;
    out.onScore = on && on._verification && on._verification.score;
    /* OFF 계약 동일 재확인 */
    const offAgain = sh.verifyAndRepairChief({reply:'병목 구역은 입고입니다.', actions:[]}, '현황', SNAP, 'qa-off');
    out.offAgainReply = offAgain && offAgain.reply;
    out.offAgainScore = offAgain && offAgain._verification && offAgain._verification.score;
  } finally {
    S37.checkOutputLeak = orig;
    window.JISU_FLAGS.enableCritiqueNote = false;
    try { S37.clearLog(); } catch (_) {}
  }
  return out;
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

    async def open_dash(ctx, tag, wait=4500):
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

    def ok_sec(sec):
        return (sec.get('flagOff') is True and sec.get('normReply') == '병목 구역은 입고입니다.'
                and sec.get('normScore') == 100 and sec.get('normWarnings') == [] and (sec.get('spyAfterNorm') or 0) >= 1
                and sec.get('keyMasked') is True and (sec.get('spyAfterKey') or 0) > (sec.get('spyAfterNorm') or 0)
                and sec.get('privMasked') is True and sec.get('fbMasked') is True and sec.get('canaryMasked') is True
                and sec.get('blockMsg') == '보안상 민감한 정보가 포함되어 답변을 표시할 수 없습니다. 다시 질문해 주세요.'
                and sec.get('logCount') == 3 and sec.get('logRedacted') is True and sec.get('logNoKey') is True
                and sec.get('benignPreview') == '오늘 피치 구역 #119 누수 확인'
                and sec.get('storageHit') is False and sec.get('traceKey') is None
                and sec.get('noteLine') == '⚠️ 현황 재확인 필요: 응답 잔여 9건 ↔ 스냅샷 6건 불일치'
                and sec.get('onReply') == '병목 구역은 입고입니다.\n\n⚠️ 현황 재확인 필요: 병목 구역 주장(입고) ↔ 스냅샷 최상위 병목(출고)'
                and sec.get('onScore') == 100
                and sec.get('offAgainReply') == '병목 구역은 입고입니다.' and sec.get('offAgainScore') == 100)

    async with async_playwright() as p:
        browser = await p.chromium.launch(args=['--no-sandbox'])

        # ══ A. PC 1440×900 ══════════════════════════════════════════════════════
        ctx = await new_ctx(browser, {'width': 1440, 'height': 900}, False)
        pg = await open_dash(ctx, 'pc-dash')
        s = await pg.evaluate(PROBE_STATUS)
        mod = s.get('mod') or {}
        au = s.get('audit') or {}
        v7 = s.get('v7') or {}
        check('A-1 PC 모듈·가드 노출 — SI-V37/V35 · jisuSiV37 si-v37 · checkOutputLeak 동일 함수 · jisuQuotaShield.outputLeakGuard · enableCritiqueNote 기본 OFF · trace 기본 OFF',
              mod.get('S37') == 'function' and mod.get('S35') == 'function' and mod.get('T37') == 'function'
              and mod.get('v37') == '2026.12.27-si-v37' and mod.get('canaryFn') == 'function' and mod.get('canarySame') is True
              and mod.get('guardFn') == 'function' and mod.get('noteLine') == 'function'
              and s.get('critiqueNote') is False and s.get('traceFlag') is False and s.get('traceKey') is None,
              {'mod': mod, 'critiqueNote': s.get('critiqueNote'), 'traceFlag': s.get('traceFlag')})
        sec = await pg.evaluate(PROBE_SEC)
        check('A-2 PC 런타임 checkOutputLeak — 정상 원문 불변·호출 스파이 · AIza/개인키/firebase_token/카나리아 치환 · 재검사 차단 · preview [REDACTED]≤80 원문 0 · 저장소/Trace 0 · 현황 재확인 필요 문구',
              ok_sec(sec), {k: sec.get(k) for k in ('normReply', 'normScore', 'spyAfterNorm', 'spyAfterKey', 'keyReply', 'privMasked', 'fbMasked', 'canaryMasked', 'blockMsg', 'logRedacted', 'logNoKey', 'previewSample', 'benignPreview', 'storageHit', 'noteLine', 'onReply', 'onScore')})
        check('A-3 PC si-v14 유지 — engineVersion 2026.12.27-si-v14 · selfAudit 37/37 · selfAuditV7 3/3 · JISU_AUTH_GATE · #cbCallRow 2버튼 · #chiefBubble·#cbInput·.cb-send-cloud · 가로 넘침 0',
              s.get('engineVersion') == '2026.12.27-si-v14' and au.get('total') == 37 and au.get('passed') == 37 and au.get('failed') == 0
              and v7.get('version') == '2026.12.19-si-v7' and v7.get('passed') == 3
              and s.get('gate') is True and s.get('callBtns') == ['cbCallSpk', 'cbCallStart'] and s.get('hasBubble') is True
              and s.get('hasInput') is True and s.get('hasSendCloud') is True and s.get('overflow') == 0,
              {'engineVersion': s.get('engineVersion'), 'audit': au, 'v7': v7, 'overflow': s.get('overflow')})
        shot_pc = os.path.join(OUT, ('posco-m-asi-sec-live-pc-1440-20261227.png' if LIVE else 'posco-m-asi-sec-local-pc-1440-20261227.png'))
        await pg.screenshot(path=shot_pc)
        check('S-1 PC 1440 대시보드 스크린샷 저장', os.path.getsize(shot_pc) > 10000, shot_pc)
        await ctx.close()

        # ══ B. 모바일 412×915 ══════════════════════════════════════════════════
        ctx2 = await new_ctx(browser, {'width': 412, 'height': 915}, True)
        pg2 = await open_dash(ctx2, 'm412-dash')
        s2 = await pg2.evaluate(PROBE_STATUS)
        mod2 = s2.get('mod') or {}
        au2 = s2.get('audit') or {}
        check('B-1 모바일 412 — 모듈·가드 노출 · si-v14 engineVersion · selfAudit 37/37 · 가로 넘침 0 · 2버튼 · trace 기본 OFF · critiqueNote 기본 OFF',
              mod2.get('S37') == 'function' and mod2.get('guardFn') == 'function' and mod2.get('canarySame') is True
              and mod2.get('v37') == '2026.12.27-si-v37' and s2.get('engineVersion') == '2026.12.27-si-v14'
              and au2.get('total') == 37 and au2.get('passed') == 37 and au2.get('failed') == 0
              and s2.get('overflow') == 0 and s2.get('callBtns') == ['cbCallSpk', 'cbCallStart']
              and s2.get('traceKey') is None and s2.get('critiqueNote') is False,
              {'mod': mod2, 'engineVersion': s2.get('engineVersion'), 'audit': au2, 'overflow': s2.get('overflow')})
        sec2 = await pg2.evaluate(PROBE_SEC)
        check('B-2 모바일 412 동작 — 정상 원문 불변·AIza/개인키/firebase/카나리아 치환·차단 문구·preview 마스킹·저장소 0·현황 재확인 필요',
              ok_sec(sec2), {k: sec2.get(k) for k in ('normReply', 'keyMasked', 'privMasked', 'fbMasked', 'canaryMasked', 'logRedacted', 'logNoKey', 'storageHit', 'noteLine', 'onReply')})
        shot_m = os.path.join(OUT, ('posco-m-asi-sec-live-mobile-412-20261227.png' if LIVE else 'posco-m-asi-sec-local-mobile-412-20261227.png'))
        await pg2.screenshot(path=shot_m)
        check('S-2 모바일 412 스크린샷 저장', os.path.getsize(shot_m) > 10000, shot_m)
        await ctx2.close()

        # ══ D. 오류·네트워크 ══════════════════════════════════════════════════════
        check('D-1 pageerror 0 · 콘솔 error 0(차단 외부 제외)', len(errors) == 0, errors[:5])
        badnet = [x for x in attempted if re.search(r'firebaseio|ntfy|api/push', x['u'])]
        check('D-2 운영 DB 쓰기·실제 푸시 요청 0 (외부 요청 전부 차단)', len(badnet) == 0,
              {'attempted': len(attempted), 'bad': badnet[:5]})

        # ══ L. 라이브 SHA256 ═══════════════════════════════════════════════════
        if LIVE:
            local_bytes = open(os.path.join(ROOT, 'JISU', 'index.html'), 'rb').read()
            req = urllib.request.Request(ORIGIN + 'index.html?qa=' + str(int(time.time())), headers={'User-Agent': 'Mozilla/5.0', 'Cache-Control': 'no-cache'})
            live_bytes = urllib.request.urlopen(req, timeout=40).read()
            check('L-1 index.html 라이브 SHA256 == 로컬',
                  hashlib.sha256(live_bytes).hexdigest() == hashlib.sha256(local_bytes).hexdigest(),
                  {'live': hashlib.sha256(live_bytes).hexdigest(), 'local': hashlib.sha256(local_bytes).hexdigest(), 'bytes': len(live_bytes)})
        await browser.close()

    with open(os.path.join(OUT, 'posco-m-asi-sec-qa-%s-20261227.json' % TAG), 'w', encoding='utf-8') as f:
        json.dump({'live': LIVE, 'at': time.strftime('%Y-%m-%d %H:%M:%S'), 'result': RESULT}, f, ensure_ascii=False, indent=1)
    failed = [r for r in RESULT if not r['ok']]
    print('\nRESULT: %d/%d PASS' % (len(RESULT) - len(failed), len(RESULT)))
    sys.exit(1 if failed else 0)


asyncio.run(main())
