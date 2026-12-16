# -*- coding: utf-8 -*-
"""POSCO-M 2026-12-16 일괄등록 개선 5건 검증 — 격리 Chromium(실 브라우저에서 실제 파서 호출).

- 외부 http/https 전면 차단(운영 Firebase DB 쓰기·실제 푸시/ntfy 0), 로컬 정적 서버만 허용
- 1920×1080 · 412×915 에서 콘솔·페이지 예외 0
- ① 없는 월 슬래시 날짜(13/45·0/5) → 경고 + 본문은 오늘 날짜로 복구
- ② 카톡 복붙 잡음(사진·동영상·이모티콘·삭제된 메시지입니다) 필터
- ③ '2공장'·'세종2공장' 접두사 제거로 구역 오분류 방지
- ④ '※ 공지/긴급/특이사항' 줄은 경고가 아니라 실제 등록 항목
- ⑤ 요일 범위('다음주 월~수'·'이번주 화-목') 날짜 묶음 확장
- ⑥ zip 이 들고 온 창고 날씨 브리지(weatherNow·JISU_WAREHOUSE_3D_WEATHER)·404 데드 모델 미반영

실행: python3 work/batch5_qa.py [--url URL] [--live]
"""
import argparse
import asyncio
import datetime as dt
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

KST = dt.timezone(dt.timedelta(hours=9))
TODAY = dt.datetime.now(KST).date()
DOW_OF = {'일': 0, '월': 1, '화': 2, '수': 3, '목': 4, '금': 5, '토': 6}
TODAY_DOW = (TODAY.weekday() + 1) % 7   # 0=일 … 6=토


def shift(n):
    return (TODAY + dt.timedelta(days=n)).isoformat()


def days_to_next_mon():
    d = ((1 - TODAY_DOW + 7) % 7) or 7
    return d


EVAL_JS = r"""
async (cases) => {
  const out = {};
  const api = window.jisuBatchApi;
  if (!api) return { error: 'no jisuBatchApi' };
  const rows = (g) => (g || []).reduce((a, x) => a.concat((x.items || []).map(it => ({ date: x.date, ...it }))), []);
  const warnsBefore = () => api.warnings().length;
  for (const c of cases) {
    const before = warnsBefore();
    let parsed = [];
    try { parsed = rows(JSON.parse(JSON.stringify(api.parse(c.text, 'inbound')))); } catch (e) { parsed = [{ error: String(e) }]; }
    const all = api.warnings();
    out[c.id] = { rows: parsed, newWarnings: all.slice(before) };
  }
  out.__env = {
    weatherNow: typeof window.weatherNow,
    warehouseWeatherMsg: (function () { try { return window.__jisuWarehouseWeatherSeen || 0; } catch (e) { return -1; } })(),
  };
  return out;
}
"""


def free_port():
    s = socket.socket()
    s.bind(('127.0.0.1', 0))
    port = s.getsockname()[1]
    s.close()
    return port


def serve_local(directory):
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
    ap.add_argument('--live', action='store_true')
    args = ap.parse_args()

    srv = None
    if not args.url:
        srv, args.url = serve_local(os.path.join(ROOT, 'JISU'))

    os.makedirs(OUT, exist_ok=True)
    results = {'url': args.url, 'today': TODAY.isoformat(), 'checks': {}}
    fails = []

    def check(name, cond, detail=''):
        results['checks'][name] = {'ok': bool(cond), 'detail': detail}
        if not cond:
            fails.append('%s :: %s' % (name, detail))
        print(('  ok   ' if cond else '  FAIL ') + name + ('  ' + str(detail) if detail else ''))

    total = days_to_next_mon()
    tue_off = (DOW_OF['화'] - TODAY_DOW + 7) % 7

    cases = [
        {'id': 'bad_month_slash', 'text': '13/45 입고 20톤'},
        {'id': 'zero_month_slash', 'text': '0/5 피치 5톤'},
        {'id': 'machine_fraction', 'text': '1/2호기 20톤'},
        {'id': 'dot_date', 'text': '13.45 입고 20톤'},
        {'id': 'kakao_noise', 'text': '\n'.join(['12/9', '사진', '동영상', '이모티콘',
                                                '삭제된 메시지입니다', '메시지가 삭제되었습니다', '입고 20톤'])},
        {'id': 'prefix2', 'text': '2공장 출고 L1 25톤'},
        {'id': 'prefix_sejong2', 'text': '세종2공장 입고 SH 10톤'},
        {'id': 'star_notice', 'text': '※ 공지 전체 안전 점검 안내'},
        {'id': 'star_special', 'text': '※ 특이사항 3동 컨베이어 소음'},
        {'id': 'star_urgent', 'text': '※ [긴급] 1동 프레스 정지'},
        {'id': 'star_check', 'text': '※ 확인: 12/9 톤수 다시 봐 주세요'},
        {'id': 'weekday_range_next', 'text': '다음주 월~수 포장2동 100EA'},
        {'id': 'weekday_range_this', 'text': '이번주 화-목 출고 20톤'},
        {'id': 'weekday_single', 'text': '다음주 월요일 포장 2LOT'},
    ]

    src = open(INDEX, encoding='utf-8').read()

    async with async_playwright() as p:
        browser = await p.chromium.launch()

        for name, w, h in (('pc', 1920, 1080), ('m412', 412, 915)):
            ctx = await browser.new_context(viewport={'width': w, 'height': h},
                                           device_scale_factor=1, timezone_id='Asia/Seoul')
            page = await ctx.new_page()
            console, pageerrors = [], []
            page.on('console', lambda m: console.append('error:%s' % m.text[:160]) if m.type == 'error' else None)
            page.on('pageerror', lambda e: pageerrors.append(str(e)[:200]))
            await page.add_init_script("""
                try {
                  localStorage.setItem('jisu-admin-session-v1', JSON.stringify({role:'dev', id:'7777', sid:'batch5-qa', device:'desktop', at:Date.now()}));
                  localStorage.setItem('jisu-user', '7777');
                  localStorage.setItem('jisu-auth', '1');
                } catch (e) {}
            """)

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
            await page.wait_for_timeout(1800)

            check('%s: 콘솔 오류 0' % name, len(console) == 0, console[:3])
            check('%s: 페이지 예외 0' % name, len(pageerrors) == 0, pageerrors[:3])
            has_api = await page.evaluate("() => !!(window.jisuBatchApi && window.jisuBatchApi.parse)")
            check('%s: jisuBatchApi 준비' % name, has_api)
            if not has_api:
                await ctx.close()
                continue

            res = await page.evaluate(EVAL_JS, cases)

            def rows_of(cid):
                return res.get(cid, {}).get('rows', [])

            def warns_of(cid):
                return res.get(cid, {}).get('newWarnings', [])

            # ① 없는 월 슬래시 날짜
            r = rows_of('bad_month_slash')
            check('%s ① 13/45 → 1건 등록' % name, len(r) == 1, r)
            check('%s ① 13/45 → 오늘 날짜' % name, bool(r) and r[0].get('date') == TODAY.isoformat(), r)
            check('%s ① 13/45 → 입고 구역·본문 유지' % name,
                  bool(r) and r[0].get('target') == 'inbound' and '20 TON' in str(r[0].get('text')),
                  r)
            check('%s ① 13/45 → 없는 날짜 경고' % name, any('없는 날짜' in w for w in warns_of('bad_month_slash')),
                  warns_of('bad_month_slash'))
            r = rows_of('zero_month_slash')
            check('%s ① 0/5 → 오늘 날짜·피치 구역' % name,
                  len(r) == 1 and r[0].get('date') == TODAY.isoformat() and r[0].get('target') == 'pitch', r)
            r = rows_of('machine_fraction')
            check('%s ① 1/2호기 → 날짜 아님(글자 유지)' % name,
                  len(r) == 1 and '1/2호기' in str(r[0].get('text')), r)
            r = rows_of('dot_date')
            check('%s ① 13.45 → 오늘로 둔갑하지 않고 글자 유지' % name,
                  len(r) == 1 and '13.45' in str(r[0].get('text')) and r[0].get('date') == TODAY.isoformat(), r)

            # ② 카톡 잡음
            r = rows_of('kakao_noise')
            check('%s ② 카톡 잡음 5줄 제거 → 1건만' % name, len(r) == 1, r)
            check('%s ② 12/9 날짜·입고 20톤 유지' % name,
                  bool(r) and r[0].get('date') == '2026-12-09' and '20 TON' in str(r[0].get('text')), r)

            # ③ 2공장 접두사
            r = rows_of('prefix2')
            check('%s ③ 2공장 출고 L1 25톤 → 출고 구역' % name,
                  len(r) == 1 and str(r[0].get('target', '')).startswith('outbound'), r)
            txt = str(r[0].get('text')) if r else ''
            check('%s ③ 접두사 제거·L1 25톤 유지' % name,
                  bool(r) and not re.search(r'2\s*공장', txt) and 'L1 25톤' in txt, txt)
            r = rows_of('prefix_sejong2')
            check('%s ③ 세종2공장 입고 SH 10톤 → 입고 구역·접두사 제거' % name,
                  len(r) == 1 and r[0].get('target') == 'inbound' and not re.search(r'2\s*공장', str(r[0].get('text'))), r)

            # ④ ※ 공지/긴급/특이사항
            r = rows_of('star_notice')
            check('%s ④ ※ 공지 → 등록 항목' % name, len(r) == 1 and '안전 점검 안내' in str(r[0].get('text')), r)
            check('%s ④ ※ 공지 → 경고로 새지 않음' % name,
                  not any('확인:' in w for w in warns_of('star_notice')), warns_of('star_notice'))
            r = rows_of('star_special')
            check('%s ④ ※ 특이사항 → 등록 항목' % name, len(r) == 1 and '컨베이어 소음' in str(r[0].get('text')), r)
            r = rows_of('star_urgent')
            check('%s ④ ※ [긴급] → 등록·긴급 표시' % name, len(r) == 1 and bool(r[0].get('urgent')) is True, r)
            r = rows_of('star_check')
            check('%s ④ ※ 확인 메모 → 카드 아님·경고 유지' % name,
                  len(r) == 0 and any('확인' in w for w in warns_of('star_check')), [r, warns_of('star_check')])

            # ⑤ 요일 범위
            r = rows_of('weekday_range_next')
            want = [shift(total), shift(total + 1), shift(total + 2)]
            check('%s ⑤ 다음주 월~수 → 3일 묶음' % name, [x.get('date') for x in r] == want,
                  [x.get('date') for x in r])
            check('%s ⑤ 포장2동·100EA 유지' % name,
                  bool(r) and all(x.get('target') == 'packaging' and '100' in str(x.get('text')) for x in r), r)
            r = rows_of('weekday_range_this')
            want = [shift(tue_off), shift(tue_off + 1), shift(tue_off + 2)]
            check('%s ⑤ 이번주 화-목 → 3일 묶음' % name, [x.get('date') for x in r] == want,
                  [x.get('date') for x in r])
            check('%s ⑤ 출고 20톤 유지' % name,
                  bool(r) and all(x.get('target') == 'outbound' and '20' in str(x.get('text')) for x in r), r)
            r = rows_of('weekday_single')
            # 기존 '다음주 X요일' 단일 표기는 손대지 않았다(오는 그 요일 + 7일) — 이번 범위 밖
            single_delta = ((DOW_OF['월'] - TODAY_DOW + 7) % 7) + 7
            check('%s ⑤ 다음주 월요일 단일 표기 그대로(기존 규칙 유지)' % name,
                  len(r) == 1 and r[0].get('date') == shift(single_delta), [r, shift(single_delta)])

            # ⑥ 금지 항목 미반영
            env = res.get('__env', {})
            check('%s ⑥ weatherNow 없음' % name, env.get('weatherNow') == 'undefined', env)
            check('%s ⑥ 창고 날씨 브리지 없음' % name, 'JISU_WAREHOUSE_3D_WEATHER' not in src)
            check('%s ⑥ zip 이 넣으려던 404 데드 모델 미반영(일괄등록 모델 풀)' % name,
                  "const baseModels=['gemini-2.5-flash','gemini-2.5-flash-lite','gemini-2.0-flash'];" in src
                  and "var EXTRA_FREE_MODELS = ['gemini-2.5-flash', 'gemini-2.5-flash-lite', 'gemini-2.0-flash'];" in src)
            check('%s ⑥ 창고 캐시 꼬리표 최신(202612162045)' % name,
                  'warehouse-3d.html?v=202612162045' in src)

            await ctx.close()

        await browser.close()

    if srv:
        srv.shutdown()

    results['fails'] = fails
    with open(os.path.join(OUT, 'posco-m-batch5-qa-20261216.json'), 'w', encoding='utf-8') as f:
        json.dump(results, f, ensure_ascii=False, indent=1)
    print('\n== %d checks, %d FAIL ==' % (len(results['checks']), len(fails)))
    for f_ in fails:
        print(' FAIL ' + f_)
    return 1 if fails else 0


if __name__ == '__main__':
    sys.exit(asyncio.run(main()))
