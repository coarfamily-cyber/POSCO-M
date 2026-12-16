# -*- coding: utf-8 -*-
"""POSCO-M 코드검토 PDF 4번(사진 첨부 실패 안내)·5번(정비완료 보존 경계) 검증 — 격리 Chromium.

- 외부 http/https 전면 차단(운영 Firebase DB 쓰기·실제 푸시/ntfy 0)
- 1920×1080 · 412×915 에서 기본 화면 렌더 · 콘솔/페이지 예외 0
- 4번: 실제 파일 첨부 경로(change 이벤트)로 (a) 정상 사진 (b) 실패 파일(앞 사진 유지) (c) 지우기
       (d) 앞 사진 없이 실패(안내 + 첨부 상자 숨김) 를 확인
- 5번: index.html 의 keep 식을 그대로 떼어 시간대 4종에서 30일 경계를 확인

실행: python3 work/photo_date_qa.py [--file file://... | --live https://...] [--shot PREFIX]
"""
import argparse
import asyncio
import http.server
import json
import os
import re
import socket
import sys
import threading

from playwright.async_api import async_playwright

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
INDEX = os.path.join(ROOT, 'JISU', 'index.html')
OUT = '/workspace/downloads'

KEEP_CASES = {
    '2026-12-16': '2026-11-16',
    '2026-12-01': '2026-11-01',
    '2026-03-05': '2026-02-03',
    '2026-01-10': '2025-12-11',
    '2028-03-01': '2028-01-31',
    '2026-11-30': '2026-10-31',
}


def keep_expr():
    src = open(INDEX, encoding='utf-8').read()
    line = [ln for ln in src.splitlines() if 'const keep=(function(){' in ln][0]
    return re.search(r'const keep=\(function\(\)\{.*?\}\)\(\);', line).group(0)


ATTACH_JS = r"""
async () => {
  const log = [];
  const notifyMsgs = [];
  const orig = window.jisuDailyReport && window.jisuDailyReport.notify;
  if (window.jisuDailyReport) window.jisuDailyReport.notify = (m) => { notifyMsgs.push(String(m)); return orig.call(window.jisuDailyReport, m); };
  const inp = document.getElementById('cmdImgInput');
  const wrap = document.getElementById('cmdImgWrap');
  const thumb = document.getElementById('cmdImgThumb');
  const clr = document.getElementById('cmdImgClear');
  if (!inp || !wrap || !thumb || !clr) return { ok: false, reason: 'markup missing' };
  const wait = (ms) => new Promise(r => setTimeout(r, ms));
  const setFile = (file) => {
    const dt = new DataTransfer();
    dt.items.add(file);
    inp.files = dt.files;
    inp.dispatchEvent(new Event('change', { bubbles: true }));
  };
  const state = () => ({ wrap: wrap.style.display, thumb: (thumb.getAttribute('src') || '').slice(0, 24), notifies: notifyMsgs.slice() });

  log.push({ stage: 'initial', ...state() });

  // (a) 정상 사진 — canvas PNG 를 File 로
  const cv = document.createElement('canvas'); cv.width = 240; cv.height = 160;
  const cx = cv.getContext('2d'); cx.fillStyle = '#1d4ed8'; cx.fillRect(0, 0, 240, 160);
  const blob = await new Promise(r => cv.toBlob(r, 'image/png'));
  setFile(new File([blob], 'ok.png', { type: 'image/png' }));
  await wait(400);
  const goodThumb = thumb.getAttribute('src') || '';
  log.push({ stage: 'good', ...state(), dataImage: goodThumb.indexOf('data:image/jpeg') === 0 });

  // (b) 실패 파일 — 앞 사진이 있는 상태
  setFile(new File([new Uint8Array([1, 2, 3, 4])], 'broken.txt', { type: 'text/plain' }));
  await wait(400);
  const toastEl = document.querySelector('.jisu-dl-toast');
  let toastBox = null;
  if (toastEl) {
    const cs = getComputedStyle(toastEl);
    const r = toastEl.getBoundingClientRect();
    toastBox = { position: cs.position, bottom: cs.bottom, z: cs.zIndex,
                 y: Math.round(r.y), h: Math.round(r.height), vh: innerHeight,
                 onScreen: r.y >= 0 && r.y + r.height <= innerHeight && r.width > 40 };
  }
  log.push({ stage: 'fail-with-prior', ...state(), thumbUnchanged: (thumb.getAttribute('src') || '') === goodThumb, toast: toastBox });

  // (c) 지우기
  clr.click();
  await wait(120);
  log.push({ stage: 'cleared', ...state() });

  // (d) 앞 사진 없이 실패
  setFile(new File([new Uint8Array([9, 9])], 'broken2.txt', { type: 'text/plain' }));
  await wait(400);
  log.push({ stage: 'fail-no-prior', ...state(), thumbEmpty: !thumb.getAttribute('src') });

  if (window.jisuDailyReport && orig) window.jisuDailyReport.notify = orig;
  return { ok: true, steps: log };
}
"""


def free_port():
    s = socket.socket()
    s.bind(('127.0.0.1', 0))
    port = s.getsockname()[1]
    s.close()
    return port


def serve_local(directory):
    """file:// 대신 로컬 http 로 띄운다(CORS 로 지도 이미지가 막히는 file:// 잡음 제거)."""
    port = free_port()

    class Quiet(http.server.SimpleHTTPRequestHandler):
        def __init__(self, *a, **k):
            super().__init__(*a, directory=directory, **k)

        def log_message(self, *a):
            pass

    srv = http.server.ThreadingHTTPServer(('127.0.0.1', port), Quiet)
    threading.Thread(target=srv.serve_forever, daemon=True).start()
    return srv, 'http://127.0.0.1:%d/index.html' % port


async def main():
    ap = argparse.ArgumentParser()
    ap.add_argument('--url', default='')
    ap.add_argument('--shot', default='qa-local')
    ap.add_argument('--live', action='store_true')
    args = ap.parse_args()

    srv = None
    if not args.url:
        srv, args.url = serve_local(os.path.join(ROOT, 'JISU'))

    os.makedirs(OUT, exist_ok=True)
    expr = keep_expr()
    results = {'url': args.url, 'keep_expr': expr, 'checks': {}}
    fails = []

    def check(name, cond, detail=''):
        results['checks'][name] = {'ok': bool(cond), 'detail': detail}
        if not cond:
            fails.append('%s :: %s' % (name, detail))
        print(('  ok   ' if cond else '  FAIL ') + name + ('  ' + str(detail) if detail else ''))

    async with async_playwright() as p:
        browser = await p.chromium.launch()

        # ── 화면별 기본 렌더 + 4번 기능 검증 ───────────────────────────────
        for name, w, h in (('pc', 1920, 1080), ('m412', 412, 915)):
            ctx = await browser.new_context(viewport={'width': w, 'height': h},
                                            device_scale_factor=1,
                                            timezone_id='Asia/Seoul')
            page = await ctx.new_page()
            console = []
            warns = []
            pageerrors = []

            def on_console(m):
                if m.type == 'error':
                    console.append('error:%s' % m.text[:160])
                elif m.type == 'warning':
                    warns.append('warning:%s' % m.text[:160])

            page.on('console', on_console)
            page.on('pageerror', lambda e: pageerrors.append(str(e)[:200]))

            async def block(route):
                await route.abort()

            async def route_http(route):
                if '127.0.0.1' in route.request.url:
                    await route.continue_()
                else:
                    await route.abort()

            if args.live:
                host = re.sub(r'^https?://([^/]+).*$', r'\1', args.url)

                async def route_https(route):
                    if host in route.request.url:
                        await route.continue_()
                    else:
                        await route.abort()

                await page.route('http://**', block)
                await page.route('https://**', route_https)
            else:
                await page.route('http://**', route_http)
                await page.route('https://**', block)
            await page.goto(args.url, wait_until='load', timeout=60000)
            await page.wait_for_timeout(1500)

            base_errors = list(console)
            check('%s: 콘솔 오류 0(로드 직후)' % name, len(base_errors) == 0, base_errors[:3])
            check('%s: 페이지 예외 0(로드 직후)' % name, len(pageerrors) == 0, pageerrors[:3])
            results['checks']['%s: warnings' % name] = warns[:6]

            info = await page.evaluate("""() => {
              const vw = document.documentElement.clientWidth;
              return {
                build: (document.querySelector('meta[name=jisu-build]')||{}).content,
                title: document.title,
                hasMap: !!document.querySelector('.map-bg'),
                hasZones: document.querySelectorAll('[data-toggle-zone],[data-zone-btn]').length,
                hasCmdImg: !!document.getElementById('cmdImgBtn'),
                hasChief: !!(window.jisuDailyReport && typeof window.jisuDailyReport.notify === 'function'),
                vw, docScrollW: document.documentElement.scrollWidth,
                bodyH: document.body.getBoundingClientRect().height
              };
            }""")
            results['checks']['%s: render' % name] = info
            check('%s: 빌드/제목' % name, info['build'] == '202612161040' and bool(info['title']),
                  '%s / %s' % (info['build'], info['title']))
            check('%s: 지도·구역버튼·사진첨부 마크업' % name,
                  info['hasMap'] and info['hasZones'] >= 8 and info['hasCmdImg'], info['hasZones'])
            check('%s: jisuDailyReport.notify 사용 가능' % name, info['hasChief'])
            check('%s: 가로 넘침 0' % name, info['docScrollW'] <= info['vw'], '%s/%s' % (info['docScrollW'], info['vw']))

            # 화면에 실제로 그려지는지(빈 화면 아님)
            await page.screenshot(path='%s/%s-%s.png' % (OUT, args.shot, name), full_page=False)

            # ── 4번: 사진 첨부 실패 안내 ───────────────────────────────
            res = await page.evaluate(ATTACH_JS)
            results['checks']['%s: attach' % name] = res
            if not res.get('ok'):
                check('%s: 첨부 마크업' % name, False, res.get('reason'))
            else:
                steps = {s['stage']: s for s in res['steps']}
                check('%s: 정상 사진 첨부 → 미리보기 표시' % name,
                      steps['good']['wrap'] == 'block' and steps['good']['dataImage'],
                      steps['good'])
                f1 = steps['fail-with-prior']
                check('%s: 실패해도 앞 사진 유지 + 안내' % name,
                      f1['wrap'] == 'block' and f1['thumbUnchanged'] and len(f1['notifies']) == 1
                      and '사진을 불러오지 못했습니다' in f1['notifies'][0]
                      and '앞서 붙인 사진은 그대로 남아 있습니다' in f1['notifies'][0],
                      f1['notifies'])
                tb = f1.get('toast') or {}
                check('%s: 안내가 화면에 보이는 토스트(고정 바닥)' % name,
                      tb.get('position') == 'fixed' and tb.get('onScreen') is True,
                      tb)
                check('%s: 지우기 → 미리보기 숨김' % name,
                      steps['cleared']['wrap'] == 'none' and steps['cleared']['thumb'] == '',
                      steps['cleared'])
                f2 = steps['fail-no-prior']
                check('%s: 앞 사진 없이 실패 → 숨김 유지 + 안내(괄호 없음)' % name,
                      f2['wrap'] == 'none' and f2['thumbEmpty'] and len(f2['notifies']) == 2
                      and '앞서 붙인 사진' not in f2['notifies'][1],
                      f2['notifies'][1:])

            # 유도한 실패 1건만 콘솔 error 로 남아야 한다(빈 catch 로 사라지지 않음)
            induced = [c for c in console if '작업지시 사진 첨부 실패' in c]
            other = [c for c in console if '작업지시 사진 첨부 실패' not in c]
            check('%s: 실패가 콘솔에 기록됨' % name, len(induced) == 2, len(induced))
            check('%s: 그 밖의 콘솔 오류 0' % name, len(other) == 0, other[:3])
            check('%s: 페이지 예외 0(검사 후)' % name, len(pageerrors) == 0, pageerrors[:3])
            results['checks']['%s: warnings' % name] = warns[:6]
            await ctx.close()

        # ── 5번: keep 30일 경계 · 기기 시간대 4종 ────────────────────────
        tz_results = {}
        for tz in ('Asia/Seoul', 'UTC', 'America/New_York', 'Pacific/Kiritimati'):
            ctx = await browser.new_context(viewport={'width': 1280, 'height': 800}, timezone_id=tz)
            page = await ctx.new_page()
            await page.route('http://**', lambda r: asyncio.ensure_future(r.abort()))
            await page.route('https://**', lambda r: asyncio.ensure_future(r.abort()))
            await page.goto('about:blank')
            per = {}
            for td, want in KEEP_CASES.items():
                got = await page.evaluate('(function(){ var td=%s; %s return keep; })()'
                                           % (json.dumps(td), expr))
                per[td] = {'want': want, 'got': got, 'ok': got == want}
            tz_results[tz] = per
            await ctx.close()
        results['checks']['tz'] = tz_results
        for tz, per in tz_results.items():
            check('keep 30일 경계 (%s)' % tz, all(v['ok'] for v in per.values()),
                  [k for k, v in per.items() if not v['ok']])
        # 앱이 쓰는 실제 td 도 한 번
        ctx = await browser.new_context(timezone_id='Asia/Seoul')
        page = await ctx.new_page()
        real = await page.evaluate(
            "(function(){ var td=window.jisuKstYmd?window.jisuKstYmd(new Date()):'2026-12-16';"
            " %s return {td:td, keep:keep}; })()" % expr)
        await ctx.close()
        results['checks']['keep-today'] = real
        check('keep: 오늘(td) 기준 30일 전', real['keep'] < real['td'],
              '%s → %s' % (real['td'], real['keep']))

        await browser.close()

    results['fail_count'] = len(fails)
    results['fails'] = fails
    with open('%s/posco-m-bugfix2-20261216.json' % OUT, 'w', encoding='utf-8') as f:
        json.dump(results, f, ensure_ascii=False, indent=1)
    if srv:
        srv.shutdown()
    print('\nFAIL %d' % len(fails))
    for f_ in fails:
        print(' -', f_)
    return 0 if not fails else 1


if __name__ == '__main__':
    sys.exit(asyncio.run(main()))
