#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""창고 `입구 정면 전체`(#mapImg) 1안↔2안 연동 — 격리 Chromium 실측 (2026-12-17)

· 로컬 저장소를 http 로 올리고 바깥 요청은 전부 막는다(Firebase·Gemini·푸시 접속 0).
· 보는 것: 2안이면 #mapImg 가 warehouse-hextech-map-v2.webp(1920×1080) · 61칸 라벨 겹침 0 ·
  창고를 연 채 1안↔2안을 바꿔도 iframe 재로드 없이 src 만 교체 · -v2 실패 시 1안 1회 폴백 ·
  PC(1920)·모바일(412) 배치 · 콘솔 error / pageerror 0.
"""
import functools
import http.server
import json
import os
import sys
import threading

from playwright.sync_api import sync_playwright

REPO = os.environ.get('WH_REPO', '/workspace/repos/POSCO-M')
OUT = os.environ.get('WH_OUT', '/workspace/work/wh-all-v2/qa')
CHROME = '/workspace/.tools/browsers/chromium_headless_shell-1148/chrome-linux/headless_shell'
PORT = int(os.environ.get('WH_PORT', '8791'))

fails = []
oks = []


def ok(name, cond, detail=''):
    (oks if cond else fails).append('%s %s' % (name, detail))
    print(('OK   ' if cond else 'FAIL ') + name + (' · ' + str(detail) if detail else ''))


def serve(port, root):
    h = functools.partial(http.server.SimpleHTTPRequestHandler, directory=root)
    h.log_message = lambda *a, **k: None
    s = http.server.ThreadingHTTPServer(('127.0.0.1', port), h)
    threading.Thread(target=s.serve_forever, daemon=True).start()
    return s


MEASURE = """
() => {
  const img = document.getElementById('mapImg');
  const labels = [...document.querySelectorAll('#mapLabels .clabel')];
  const boxes = labels.map(el => { const r = el.getBoundingClientRect();
    return {t: el.textContent.trim(), x: r.x, y: r.y, w: r.width, h: r.height}; });
  let overlaps = 0, worst = null;
  for (let i = 0; i < boxes.length; i++) for (let j = i + 1; j < boxes.length; j++) {
    const a = boxes[i], b = boxes[j];
    const ix = Math.min(a.x + a.w, b.x + b.w) - Math.max(a.x, b.x);
    const iy = Math.min(a.y + a.h, b.y + b.h) - Math.max(a.y, b.y);
    if (ix > 0.5 && iy > 0.5) { overlaps++; if (!worst) worst = [a.t, b.t, +ix.toFixed(1), +iy.toFixed(1)]; }
  }
  const fontPx = labels.length ? parseFloat(getComputedStyle(labels[0]).fontSize) : 0;
  const cs = labels.length ? getComputedStyle(labels[0]) : null;
  const names = labels.map(l => l.textContent.trim()).sort();
  const cells = document.querySelectorAll('#mapInner .map-cell').length;
  const mapFrame = document.getElementById('mapFrame').getBoundingClientRect();
  return {
    variant: document.documentElement.getAttribute('data-warehouse-variant'),
    src: img ? img.getAttribute('src') : null,
    natural: img ? [img.naturalWidth, img.naturalHeight] : null,
    complete: img ? (img.complete && img.naturalWidth > 0) : false,
    labels: labels.length, cells, overlaps, worst, fontPx,
    labelShadow: cs ? cs.textShadow : null,
    labelColor: cs ? cs.color : null,
    first: names[0], last: names[names.length - 1],
    uniq: new Set(names).size,
    frame: {w: Math.round(mapFrame.width), h: Math.round(mapFrame.height)},
    scrollW: document.documentElement.scrollWidth,
    clientW: document.documentElement.clientWidth,
    ratio: img ? +(img.naturalWidth / img.naturalHeight).toFixed(4) : null
  };
}
"""


def run(browser, w, h, mobile, tag, shots):
    allowed = 'http://127.0.0.1:%d' % PORT
    ctx = browser.new_context(viewport={'width': w, 'height': h}, is_mobile=mobile, has_touch=mobile,
                              device_scale_factor=1)
    page = ctx.new_page()
    errors = []
    page.on('console', lambda m: errors.append('console:' + m.text[:160])
            if (m.type == 'error' and 'Failed to load resource' not in m.text) else None)
    page.on('pageerror', lambda e: errors.append('pageerror:' + str(e)[:160]))
    page.route('**/*', lambda rt: rt.continue_() if rt.request.url.startswith(allowed) else rt.abort())

    # ── 2안으로 열기 ───────────────────────────────────────────────
    page.goto(allowed + '/JISU/warehouse-3d.html?variant=2&v=qa20261217', wait_until='domcontentloaded', timeout=60000)
    page.wait_for_function("() => { const i=document.getElementById('mapImg'); return i && i.complete && i.naturalWidth>0; }", timeout=30000)
    page.wait_for_timeout(1200)
    m2 = page.evaluate(MEASURE)
    ok(tag + ' 2안 #mapImg = -v2.webp', '-v2.webp' in (m2['src'] or ''), m2['src'])
    ok(tag + ' 2안 #mapImg 1920×1080', m2['natural'] == [1920, 1080], m2['natural'])
    ok(tag + ' 2안 data-warehouse-variant=2', m2['variant'] == '2', m2['variant'])
    ok(tag + ' 61칸 라벨(A11~D62)', m2['labels'] == 61 and m2['cells'] == 61, '%s / %s' % (m2['labels'], m2['cells']))
    ok(tag + ' 라벨 이름 A11~D62', m2['first'] == 'A11' and m2['last'] == 'D62' and m2['uniq'] == 61,
       '%s~%s uniq %s' % (m2['first'], m2['last'], m2['uniq']))
    ok(tag + ' 라벨 겹침 0', m2['overlaps'] == 0, 'overlaps=%s worst=%s' % (m2['overlaps'], m2['worst']))
    ok(tag + ' 2안 라벨 대비 보강', m2['labelShadow'] and m2['labelShadow'] != 'none', m2['labelShadow'][:60])
    ok(tag + ' 가로 넘침 0', m2['scrollW'] - m2['clientW'] <= 0, '%s/%s' % (m2['scrollW'], m2['clientW']))
    shots.append(page.screenshot(path=OUT + '/%s-v2.png' % tag, full_page=False))

    # ── 연 채로 1안 → 2안 토글 (부모 메시지와 같은 경로) ──────────
    page.evaluate("() => window.postMessage({type:'JISU_MAP_VARIANT', variant:'1'}, location.origin)")
    page.wait_for_timeout(700)
    m1 = page.evaluate(MEASURE)
    ok(tag + ' 토글 → 1안 그림', 'warehouse-hextech-map.webp' in (m1['src'] or '') and '-v2' not in (m1['src'] or ''), m1['src'])
    ok(tag + ' 토글 → 1안도 61칸', m1['labels'] == 61, m1['labels'])
    page.evaluate("() => window.postMessage({type:'JISU_MAP_VARIANT', variant:'2'}, location.origin)")
    page.wait_for_function("() => { const i=document.getElementById('mapImg'); return i && i.complete && i.naturalWidth>0 && (i.getAttribute('src')||'').indexOf('-v2.webp')>=0; }", timeout=15000)
    page.wait_for_timeout(500)
    m2b = page.evaluate(MEASURE)
    ok(tag + ' 토글 → 다시 2안 그림', '-v2.webp' in (m2b['src'] or ''), m2b['src'])
    ok(tag + ' 토글 후 라벨 겹침 0', m2b['overlaps'] == 0, m2b['overlaps'])

    # ── -v2 로드 실패 → 1안 1회 폴백 ────────────────────────────
    ctx2 = browser.new_context(viewport={'width': w, 'height': h}, is_mobile=mobile, has_touch=mobile)
    p2 = ctx2.new_page()
    e2 = []
    p2.on('pageerror', lambda e: e2.append(str(e)[:120]))
    p2.route('**/*', lambda rt: rt.abort() if (rt.request.url.endswith('-v2.webp') or '-v2.webp?' in rt.request.url)
             else (rt.continue_() if rt.request.url.startswith(allowed) else rt.abort()))
    p2.goto(allowed + '/JISU/warehouse-3d.html?variant=2', wait_until='domcontentloaded', timeout=60000)
    p2.wait_for_timeout(2500)
    mf = p2.evaluate(MEASURE)
    ok(tag + ' -v2 실패 → 1안 폴백', 'warehouse-hextech-map.webp' in (mf['src'] or '') and '-v2' not in (mf['src'] or ''), mf['src'])
    ok(tag + ' 폴백 뒤에도 61칸', mf['labels'] == 61, mf['labels'])
    ok(tag + ' 폴백 pageerror 0', len(e2) == 0, e2[:2])
    ctx2.close()

    ok(tag + ' 콘솔 error 0 / pageerror 0', len(errors) == 0, errors[:3])
    ctx.close()
    return m2


def main():
    os.makedirs(OUT, exist_ok=True)
    srv = serve(PORT, REPO)
    shots = []
    with sync_playwright() as pw:
        browser = pw.chromium.launch(executable_path=CHROME, args=['--no-sandbox', '--disable-dev-shm-usage'])
        pc = run(browser, 1920, 1080, False, 'pc', shots)
        mo = run(browser, 412, 915, True, 'm412', shots)
        browser.close()
    srv.shutdown()
    print('\n== PC  ', json.dumps({k: pc[k] for k in ('frame', 'fontPx', 'natural')}, ensure_ascii=False))
    print('== 412 ', json.dumps({k: mo[k] for k in ('frame', 'fontPx', 'natural')}, ensure_ascii=False))
    print('\nFAIL %d / OK %d' % (len(fails), len(oks)))
    for f in fails:
        print('  ✗', f)
    sys.exit(1 if fails else 0)


if __name__ == '__main__':
    main()
