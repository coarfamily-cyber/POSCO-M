#!/usr/bin/env python3
"""POSCO-M · 비 오는 날 지도 조명 레이어(2026-12-16 · 2차 보정) — 정적 계약 검사.

2차 보정(수뽕 님 "이거랑 좀 다른데" → 참고 사진 11381…jpg 기준):
  ① 트럭 전조등 허연 덩어리 제거(크기 절반 이하·앰버) ② 유리 천장 실내등 색온도 판 + 창문/출입구 빛
  ③ 가로등 19 → 11개, 작고 진한 호박색         ④ 우천 톤(칙칙하지 않게, 주변은 어둡게)

실행: python3 -m unittest tests.map_rain_lighting_20261216_test -v
※ 이 환경에 node 가 없어 같은 앵커를 Python 으로 확인한다(브라우저 렌더 검증은 격리 Chromium 증적으로 남긴다).
"""
import io
import os
import re
import unittest

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
JISU = os.path.join(ROOT, 'JISU')
INDEX = io.open(os.path.join(JISU, 'index.html'), encoding='utf-8').read()

BADGES = [  # 지도 위 상태 배지·동 표시의 중심 좌표(%) — index.html 의 left/top 그대로
    (14.6, 68), (17.5, 28), (74.5, 5.5), (69.4, 30),
    (55.6, 40), (64.8, 40), (74.0, 40), (83.2, 40),
    (55.6, 82.5), (64.8, 82.5), (74.0, 82.5), (83.2, 82.5),
    (22, 68), (45.5, 20.3), (45.5, 70.8), (64.8, 20.3), (64.8, 71.5), (74.0, 20.3),
]


def css_block(style_id):
    m = re.search(r'<style id="%s">([\s\S]*?)</style>' % re.escape(style_id), INDEX)
    return m.group(1) if m else ''


def lights(cls):
    """<i class="rl-..."> 를 (x, y, style, w, h, o) 목록으로. left/top 이 없는 요소는 건너뛴다."""
    out = []
    for m in re.finditer(r'<i class="%s" style="([^"]+)"></i>' % cls, INDEX):
        style = m.group(1)
        mx, my = re.search(r'left:([\d.]+)%', style), re.search(r'top:([\d.]+)%', style)
        if not mx or not my:
            continue
        w = re.search(r'--w:([\d.]+)', style)
        h = re.search(r'--h:([\d.]+)', style)
        o = re.search(r'--o:([\d.]+)', style)
        out.append((float(mx.group(1)), float(my.group(1)), style,
                    float(w.group(1)) if w else None,
                    float(h.group(1)) if h else None,
                    float(o.group(1)) if o else None))
    return out


def css_rule(css, selector):
    m = re.search(re.escape(selector) + r'\{([\s\S]*?)\}', css)
    return m.group(1) if m else ''


class RainLightingTest(unittest.TestCase):

    # ── 층·구조 ────────────────────────────────────────────────────────────
    def test_01_layer_order(self):
        """① 층 순서 — 사진 1 · 대기 2 · 색온도 판 3a · 조명 3b · 빗줄기 4 · 번개 5, 모두 클릭 통과."""
        css = css_block('rain-lighting-css')
        self.assertRegex(css, r'\.map-stage > \.rain-tint-overlay\{[\s\S]*?z-index: 3;[\s\S]*?pointer-events: none;')
        self.assertRegex(css, r'\.map-stage > \.(?:rain-lighting|rain-tint)-overlay\{[\s\S]*?mix-blend-mode: color;')
        self.assertRegex(css, r'\.map-stage > \.rain-lighting-overlay\{[\s\S]*?z-index: 3;[\s\S]*?pointer-events: none;')
        self.assertRegex(css, r'\.map-stage > \.rain-lighting-overlay\{[\s\S]*?mix-blend-mode: screen;')
        self.assertRegex(INDEX, r'\.map-stage > \.weather-fx\{[\s\S]*?pointer-events: none; z-index: 4;')
        self.assertRegex(INDEX, r'\.map-stage > \.lightning-flash\{[\s\S]*?pointer-events: none; z-index: 5;')
        self.assertRegex(INDEX, r'\.map-stage > \.atmo-overlay\{[\s\S]*?pointer-events: none; z-index: 2;')
        # 마크업 순서: 사진 → 대기 → 색온도 → 조명 → 번개 → 캔버스
        order = ['class="map-bg"', 'class="atmo-overlay" id="mapAtmo"',
                 'class="rain-tint-overlay" id="mapRainTint"',
                 'class="rain-lighting-overlay" id="mapRainLight"',
                 'class="lightning-flash" id="mapFlash"', 'id="weatherFx"']
        idx = [INDEX.index(k) for k in order]
        self.assertEqual(idx, sorted(idx), '지도 위 레이어 순서가 뒤섞였다')
        self.assertEqual(INDEX.count('class="rain-lighting-overlay"'), 1, '조명 레이어가 지도 밖에도 있다')
        self.assertEqual(INDEX.count('class="rain-tint-overlay"'), 1, '색온도 판이 지도 밖에도 있다')
        stage_start = INDEX.index('<div class="map-stage" id="mapStage">')
        stage_end = INDEX.index('id="weatherFx"', stage_start)
        for key in ('class="rain-lighting-overlay"', 'class="rain-tint-overlay"'):
            self.assertTrue(stage_start < INDEX.index(key) < stage_end, '#mapStage 밖에 오버레이가 있다')

    def test_02_only_rain_style1(self):
        """② 켜지는 조건 — 1안 + 비 일 때만 opacity 1, 나머지는 0(맑음·눈·2안·작업자 화면)."""
        css = css_block('rain-lighting-css')
        for overlay in ('rain-lighting-overlay', 'rain-tint-overlay'):
            on = [sel for sel, body in re.findall(r'([^\n{}]+)\{([^}]*)\}', css)
                  if overlay in sel and 'opacity: 1;' in body]
            self.assertEqual(len(on), 1, '%s opacity 1 규칙이 하나가 아니다: %r' % (overlay, on))
            self.assertIn('html[data-map-style="1"] #mapStage[data-weather="rain"] > .%s' % overlay, on[0])
            self.assertRegex(css, r'\.map-stage > \.%s\{[\s\S]*?opacity: 0;' % overlay)
            for gone in ('clear', 'snow'):
                self.assertNotIn('data-weather="%s"] > .%s' % (gone, overlay), css, gone + ' 에서 켜진다')
            self.assertNotIn('data-map-style="2"] #mapStage[data-weather="rain"] > .%s' % overlay, css)
            self.assertIn('html.worker-zone-only .map-stage > .%s{ display: none !important; }' % overlay, css)
            self.assertIn('html.kiosk .map-stage > .%s{ border-radius: 0; }' % overlay, css)

    def test_03_reduced_motion(self):
        """③ prefers-reduced-motion — 등 애니메이션·전환 없음."""
        css = css_block('rain-lighting-css')
        blocks = re.findall(r'@media \(prefers-reduced-motion: reduce\)\{([\s\S]*?)\n    \}', css)
        self.assertTrue(blocks, 'reduced-motion 블록이 없다')
        light = [b for b in blocks if 'rain-lighting-overlay > i' in b]
        self.assertEqual(len(light), 1, '조명 레이어 reduced-motion 블록이 하나가 아니다')
        self.assertIn('transition: none', light[0])
        self.assertRegex(light[0], r'\.rain-lighting-overlay > i\{ animation: none !important; \}')

    # ── 2차 보정 4가지 ─────────────────────────────────────────────────────
    def test_04_headlight_no_white_blob(self):
        """④ 트럭 전조등 — 허연 덩어리 제거: 크기 절반 이하(폭 ≤2.2 · 높이 ≤3), 앰버 그라데이션, 4대만."""
        heads = lights('rl-head')
        self.assertEqual(len(heads), 4, '전조등이 4대가 아니다: %d' % len(heads))
        for x, y, s, w, h, o in heads:
            self.assertLessEqual(w, 2.2, '전조등 폭이 크다(허연 덩어리): %r' % ((x, y, w),))
            self.assertLessEqual(h, 3.0, '전조등 높이가 크다: %r' % ((x, y, h),))
            self.assertLessEqual(o or .58, 0.66, '전조등이 너무 밝다: %r' % ((x, y, o),))
        head = css_rule(css_block('rain-lighting-css'), '.map-stage .rl-head')
        self.assertIn('rgba(255,205,110,.55)', head)
        self.assertIn('rgba(255,165,60,.18)', head)
        self.assertIn('rgba(255,160,56,0)', head)
        # 흰 코어(예전 rgba(255,238,180)·#fffce8)는 남아 있으면 안 된다
        css = css_block('rain-lighting-css')
        for gone in ('#fffce8', 'rgba(255,238,180', 'rgba(255,244,200', 'rgba(255,246,214'):
            self.assertNotIn(gone, css, '전조등에 흰빛 코어가 남았다: ' + gone)

    def test_05_interior_warmth_and_windows(self):
        """⑤ 유리 천장 실내등(색온도 판)·창문·출입구 빛이 실제로 배치돼 있다."""
        css = css_block('rain-lighting-css')
        warm = css_rule(css, '.map-stage .rl-warm')
        self.assertIn('rgba(255,192,122', warm)
        self.assertIn('mask-image: linear-gradient(90deg', warm, '유리 가장자리 페더 마스크가 없다')
        self.assertEqual(len(lights('rl-warm')), 3, '1·2·3동 실내등 색온도 판이 3개가 아니다')
        self.assertGreaterEqual(len(lights('rl-pool')), 6, '실내등 밝은 풀이 너무 적다')
        self.assertGreaterEqual(len(lights('rl-fit')), 12, '천장 등기구가 너무 적다')
        self.assertGreaterEqual(len(lights('rl-win')), 10, '벽면 창문 불빛이 너무 적다')
        self.assertEqual(len(lights('rl-door')), 2, '출입구 빛 번짐이 2개(중앙·복도)가 아니다')
        # 2동 남측 창문 띠(지도 사진 실측 y 44.2~44.3)와 중앙 큰 출입구(69.4/45.2)
        wins = [(x, y) for x, y, *_ in lights('rl-win')]
        for x in (52.8, 58.1, 73.8, 81.3):
            self.assertTrue(any(abs(wx - x) < .2 and 44.0 <= wy <= 44.5 for wx, wy in wins),
                            '2동 남측 창문이 사진 위치에 없다: %r' % ((x,),))
        self.assertTrue(any(abs(x - 69.4) < .2 and 45.0 <= y <= 45.4 for x, y in wins), '중앙 출입구 불빛이 없다')
        # 4동 아래 가로 창문 띠 (13.5·19.0 / 37.4~37.7)
        self.assertTrue(any(abs(x - 13.5) < .2 and 37.2 <= y <= 37.6 for x, y in wins), '4동 아래 루버 띠가 없다')
        # 좌측 긴 복도 건물 맨 아래 출입구 (26.6 / 83.4) + 번짐
        self.assertTrue(any(abs(x - 26.6) < .2 and 83.2 <= y <= 83.6 for x, y in wins), '복도 아래 출입구 불빛이 없다')
        doors = [(x, y) for x, y, s, w, h, o in lights('rl-door')]
        self.assertTrue(any(abs(x - 69.4) < .2 and 48.0 <= y <= 48.8 for x, y in doors), '중앙 출입구 번짐이 없다')
        self.assertTrue(any(abs(x - 26.6) < .2 and 85.4 <= y <= 86.2 for x, y in doors), '복도 출입구 번짐이 없다')
        # [2차 미세조정] 색온도 판은 유리 청록이 비칠 만큼 옅게(≤.55), 출입구·중앙 차량 빛은 20~30% 보강
        for x, y, s2, w, h, o in lights('rl-warm'):
            self.assertLessEqual(o, 0.55, '실내등 색이 너무 진하다(유리 질감이 죽는다): %r' % ((x, y, o),))
        for x, y, s2, w, h, o in lights('rl-door'):
            self.assertGreaterEqual(o, 0.68, '출입구 번짐이 약하다: %r' % ((x, y, o),))
        center = [o for x, y, s2, w, h, o in lights('rl-head') if abs(x - 39.0) < .2]
        self.assertTrue(center and center[0] >= 0.62, '중앙 야적장 차량 전조등이 약하다: %r' % (center,))

    def test_06_streetlamps_reduced_amber(self):
        """⑥ 가로등 — 19 → 11개, 작게(폭 ≤4.6), 진한 호박색 번짐."""
        lamps = lights('rl-lamp')
        self.assertEqual(len(lamps), 11, '가로등이 11개가 아니다: %d' % len(lamps))
        for x, y, s, w, h, o in lamps:
            self.assertLessEqual(w, 4.6, '가로등이 아직 크다: %r' % ((x, y, w),))
        css = css_block('rain-lighting-css')
        lamp = css_rule(css, '.map-stage .rl-lamp')
        self.assertIn('rgba(255,190,90,.85)', lamp)
        self.assertIn('rgba(255,130,30,.35)', lamp, '호박색 번짐(스펙 2차)이 없다')
        core = re.search(r'\.map-stage \.rl-lamp::after\{([\s\S]*?)\}', css).group(1)
        self.assertIn('rgba(255,224,148,.96)', core)
        self.assertNotIn('#fff', core.lower().replace('rgba', ''), '등 핵이 흰색이다')
        # 정문 등 2개는 실측 기둥 위치 그대로
        gates = lights('rl-gate')
        self.assertEqual(sorted(round(x, 1) for x, *_ in gates), [32.0, 40.4])
        for x, y, s, w, h, o in gates:
            self.assertTrue(90 <= y <= 95)
            self.assertLessEqual(w, 3.2, '정문 등이 크다: %r' % ((x, y, w),))

    def test_07_tone_balance(self):
        """⑦ 우천 톤 — 사진 필터·비네팅이 2차 값으로 조정돼 있다(칙칙하게 죽지 않게 + 주변은 어둡게)."""
        self.assertIn('brightness(.70) contrast(1.14) saturate(.96)', INDEX, '우천 사진 필터가 2차 값이 아니다')
        atmo = re.search(r'\.map-stage\[data-weather="rain"\] > \.atmo-overlay\{([\s\S]*?)\}', INDEX).group(1)
        self.assertIn('rgba(3,10,24,.60)', atmo)
        self.assertIn('rgba(24,54,104,.14)', atmo)
        # 캡슐 가독성 — 비(1안)일 때만 진한 네이비, 상태색(완료·긴급·이월)은 뒤 규칙이 이긴다
        css = css_block('rain-lighting-css')
        self.assertIn('html[data-map-style="1"] body:not(#zz) #mapStage[data-weather="rain"] .hotspot-pill{ '
                      'background: rgba(15, 23, 42, 0.56) !important; }', css)
        for status in ('st-done', 'st-urgent', 'st-carry'):
            self.assertGreater(INDEX.rindex(status), INDEX.index('data-weather="rain"] .hotspot-pill'),
                               status + ' 상태색이 비 캡슐 규칙보다 뒤에 있어야 이긴다')

    def test_08_badge_safety(self):
        """⑧ 배지 간섭 — 밝은 광원(가로등·정문등·전조등)은 배지 자리를 비켜 놓는다."""
        bright = lights('rl-lamp') + lights('rl-gate') + lights('rl-head')
        for x, y, s, w, h, o in bright:
            for bx, by in BADGES:
                self.assertFalse(abs(x - bx) < 2.6 and abs(y - by) < 3.2,
                                 '밝은 광원이 배지(%.1f,%.1f) 바로 뒤에 있다: (%.1f,%.1f)' % (bx, by, x, y))
        for cls, cap in (('rl-pool', 0.70), ('rl-fit', 0.80), ('rl-win', 0.85), ('rl-sky', 0.30), ('rl-core', 0.32)):
            for x, y, s, w, h, o in lights(cls):
                if o is not None:
                    self.assertLessEqual(o, cap, '%s 가 너무 밝다(배지 시인성): %r' % (cls, (x, y, o)))

    def test_09_build_tag_18_files(self):
        """⑨ 빌드 꼬리표 18파일 일괄 갱신."""
        build = re.search(r'<meta name="jisu-build" content="(\d{12})">', INDEX).group(1)
        files = ['index.html', 'sw.js', 'login-gate.js'] + [
            f for f in sorted(os.listdir(JISU)) if f.endswith('.webmanifest')]
        self.assertEqual(len(files), 18, '빌드 꼬리표 대상이 18파일이 아니다: %d' % len(files))
        for f in files:
            body = io.open(os.path.join(JISU, f), encoding='utf-8').read()
            self.assertIn(build, body, '%s 에 빌드 꼬리표가 없다' % f)
            self.assertNotIn('202612160455', body, '%s 에 옛 빌드 꼬리표가 남았다' % f)

    def test_10_untouched_invariants(self):
        """⑩ 불변 — 인증·규칙·창고 3D·통화 2버튼·라임 구름·이월 핑크·주소."""
        for f in ('auth.js', 'signup.html', 'admin.html'):
            body = io.open(os.path.join(JISU, f), encoding='utf-8').read()
            self.assertNotIn('rain-lighting', body, f + ' 가 수정됐다')
        for rel in ('lib/jisu-auth.js', 'database.rules.json'):
            body = io.open(os.path.join(ROOT, rel), encoding='utf-8').read()
            self.assertNotIn('rain-lighting', body, rel + ' 가 수정됐다')
        # 창고 지도는 실내라서 비·눈 날씨 레이어를 쓰지 않는다
        #   (2026-12-16 저녁 "창고에 비는 왜오는거야 없애" → 비네팅·조명·빗줄기 캔버스 전부 제거.
        #    메인 지도(#mapStage)의 비·눈 연출은 이 파일 안에서만 그대로다.)
        wh = io.open(os.path.join(JISU, 'warehouse-3d.html'), encoding='utf-8').read()
        self.assertNotIn('rain-lighting-css', wh, '창고 지도가 메인 지도 CSS 블록을 그대로 끌어다 썼다')
        for gone in ('whRainLight', 'whAtmo', 'whWx', 'weather-fx', 'lightning-flash', 'rain-tint-overlay'):
            self.assertNotIn(gone, wh, '창고 안에 비·날씨 레이어가 남았다: ' + gone)
        self.assertRegex(INDEX, r'id="cbCallRow"', '#cbCallRow 가 없다')
        self.assertIn('chief-send-lime.webp', INDEX, '라임 구름 전송 버튼이 없다')
        self.assertIn("st-carry", INDEX, '이월 핑크 클래스가 없다')
        self.assertIn('/POSCO-M/JISU/', INDEX)  # 라이브 주소(문서·푸시 경로) 그대로
        css = css_block('rain-lighting-css')
        self.assertNotIn('url(', css, '조명 CSS 가 외부 자원을 부른다')
        stage_light = INDEX[INDEX.index('class="rain-tint-overlay" id="mapRainTint"'):INDEX.index('id="weatherFx"')]
        self.assertNotIn('<script', stage_light, '조명 레이어에 스크립트가 붙었다')
        self.assertNotIn('fetch(', stage_light)

    def test_11_warm_palette(self):
        """⑪ 광원 색상은 전부 따뜻한 앰버 계열 — 차가운 파랑 없음."""
        css = css_block('rain-lighting-css')
        # 페더 마스크(검정)와 캡슐 네이비(UI 색)는 광원이 아니므로 제외
        scan = '\n'.join(l for l in css.split('\n') if 'mask' not in l and 'hotspot-pill' not in l)
        warm = re.findall(r'rgba\((\d+),\s*(\d+),\s*(\d+),', scan)
        self.assertGreaterEqual(len(warm), 20, '광원 색상이 너무 적다')
        for r, g, b in warm:
            r, g, b = int(r), int(g), int(b)
            self.assertGreaterEqual(r, 255, '빨강이 약한 색: %r' % ((r, g, b),))
            self.assertLess(b, g, '파랑이 초록보다 큰(차가운) 색: %r' % ((r, g, b),))


if __name__ == '__main__':
    unittest.main()
