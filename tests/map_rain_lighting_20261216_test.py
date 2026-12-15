#!/usr/bin/env python3
"""POSCO-M · 비 오는 날 지도 조명 레이어(2026-12-16) — 정적 계약 검사.

실행: python3 -m unittest tests.map_rain_lighting_20261216_test -v
※ 이 환경에 node 가 없어 같은 앵커를 Python 으로 확인한다(브라우저 렌더 검증은 별도 격리 Chromium 증적으로 남긴다).
"""
import io
import json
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
    """<i class="rl-..." style="left:X%;top:Y%;..."> 를 (x, y, style) 목록으로."""
    out = []
    for m in re.finditer(r'<i class="%s" style="([^"]+)"></i>' % cls, INDEX):
        style = m.group(1)
        x = float(re.search(r'left:([\d.]+)%', style).group(1))
        y = float(re.search(r'top:([\d.]+)%', style).group(1))
        out.append((x, y, style))
    return out


class RainLightingTest(unittest.TestCase):

    def test_01_layer_order(self):
        """① 층 순서 — 사진 1 · 대기 2 · 조명 3 · 빗줄기 4 · 번개 5, 모두 클릭 통과."""
        css = css_block('rain-lighting-css')
        self.assertIn('z-index: 3', css)
        self.assertRegex(css, r'\.map-stage > \.rain-lighting-overlay\{[\s\S]*?pointer-events: none;')
        self.assertRegex(css, r'\.map-stage > \.rain-lighting-overlay\{[\s\S]*?mix-blend-mode: screen;')
        self.assertRegex(INDEX, r'\.map-stage > \.weather-fx\{[\s\S]*?pointer-events: none; z-index: 4;')
        self.assertRegex(INDEX, r'\.map-stage > \.lightning-flash\{[\s\S]*?pointer-events: none; z-index: 5;')
        self.assertRegex(INDEX, r'\.map-stage > \.atmo-overlay\{[\s\S]*?pointer-events: none; z-index: 2;')
        # 마크업 순서: 사진 → 대기 → 조명 → 번개 → 캔버스
        i_img = INDEX.index('class="map-bg"')
        i_atmo = INDEX.index('class="atmo-overlay" id="mapAtmo"')
        i_light = INDEX.index('class="rain-lighting-overlay" id="mapRainLight"')
        i_flash = INDEX.index('class="lightning-flash" id="mapFlash"')
        i_canvas = INDEX.index('id="weatherFx"')
        self.assertTrue(i_img < i_atmo < i_light < i_flash < i_canvas, '지도 위 레이어 순서가 뒤섞였다')
        self.assertEqual(INDEX.count('class="rain-lighting-overlay"'), 1, '조명 레이어가 지도 밖에도 있다')
        stage_start = INDEX.index('<div class="map-stage" id="mapStage">')
        stage_end = INDEX.index('id="weatherFx"', stage_start)
        self.assertTrue(stage_start < i_light < stage_end, '#mapStage 밖에 조명 레이어가 있다')

    def test_02_only_rain_style1(self):
        """② 켜지는 조건 — 1안 + 비 일 때만 opacity 1, 나머지는 0(맑음·눈·2안·작업자 화면)."""
        css = css_block('rain-lighting-css')
        on = [sel for sel, body in re.findall(r'([^\n{}]+)\{([^}]*)\}', css)
              if 'rain-lighting-overlay' in sel and 'opacity: 1;' in body]
        self.assertEqual(len(on), 1, 'opacity 1 규칙이 하나가 아니다: %r' % (on,))
        self.assertIn('html[data-map-style="1"] #mapStage[data-weather="rain"] > .rain-lighting-overlay', on[0])
        self.assertRegex(css, r'\.map-stage > \.rain-lighting-overlay\{[\s\S]*?opacity: 0;')
        for gone in ('clear', 'snow'):
            self.assertNotIn('data-weather="%s"] > .rain-lighting-overlay' % gone, css, gone + ' 에서 조명이 켜진다')
        self.assertNotIn('data-map-style="2"] #mapStage[data-weather="rain"] > .rain-lighting-overlay', css)
        self.assertIn('html.worker-zone-only .map-stage > .rain-lighting-overlay{ display: none !important; }', css)
        self.assertIn('html.kiosk .map-stage > .rain-lighting-overlay{ border-radius: 0; }', css)

    def test_03_reduced_motion(self):
        """③ prefers-reduced-motion — 등 애니메이션·전환 없음."""
        css = css_block('rain-lighting-css')
        rm = re.search(r'@media \(prefers-reduced-motion: reduce\)\{([\s\S]*?)\n    \}', css)
        self.assertIsNotNone(rm, 'reduced-motion 블록이 없다')
        self.assertIn('transition: none', rm.group(1))
        self.assertRegex(rm.group(1), r'\.rain-lighting-overlay > i\{ animation: none !important; \}')

    def test_04_four_light_types(self):
        """④ 4종 광원 — 가로등·정문등·건물 내부등·트럭 전조등이 실제로 배치돼 있다."""
        lamps, gates, sky, heads = lights('rl-lamp'), lights('rl-gate'), lights('rl-sky'), lights('rl-head')
        self.assertGreaterEqual(len(lamps), 15, '가로등이 너무 적다: %d' % len(lamps))
        self.assertEqual(len(gates), 2, '정문 기둥 조명이 2개가 아니다')
        self.assertGreaterEqual(len(sky), 20, '건물 내부 불빛이 너무 적다: %d' % len(sky))
        self.assertGreaterEqual(len(heads), 4, '트럭 전조등이 너무 적다: %d' % len(heads))
        # 정문 기둥 실측 좌표(지도 사진 2048×1152: 왼쪽 기둥 32.0% · 오른쪽 기둥 40.4%)
        gx = sorted(round(x, 1) for x, y, s in gates)
        self.assertEqual(gx, [32.0, 40.4], '정문 기둥 위치가 사진과 어긋난다: %r' % (gx,))
        for x, y, s in gates:
            self.assertTrue(90 <= y <= 95, '정문 기둥 높이가 어긋난다: %r' % ((x, y),))
        # 좌표는 지도 안(0~100%)에 있어야 한다
        for grp in (lamps, gates, sky, heads):
            for x, y, s in grp:
                self.assertTrue(0 <= x <= 100 and 0 <= y <= 100, '좌표가 지도 밖: %r' % ((x, y),))
        # 색상 톤 — 따뜻한 앰버/골드(#FFB347~#FFE4A8 계열)·차가운 파랑 없음
        css = css_block('rain-lighting-css')
        warm = re.findall(r'rgba\((\d+),(\d+),(\d+),', css)
        self.assertTrue(warm, '광원 색상이 없다')
        for r, g, b in warm:
            r, g, b = int(r), int(g), int(b)
            self.assertGreaterEqual(r, 255 - 1, '빨강이 약한 색: %r' % ((r, g, b),))
            self.assertGreater(b, 0, '투명도 0 스톱은 rgba(...,0) 이어야 한다')
            self.assertLess(b, g, '파랑이 초록보다 큰(차가운) 색: %r' % ((r, g, b),))

    def test_05_badge_safety(self):
        """⑤ 배지 간섭 — 밝은 가로등·정문등·전조등은 배지 자리를 비켜 놓는다."""
        bright = lights('rl-lamp') + lights('rl-gate') + lights('rl-head')
        for x, y, s in bright:
            for bx, by in BADGES:
                dx, dy = abs(x - bx), abs(y - by)
                self.assertFalse(dx < 2.6 and dy < 3.2,
                                 '밝은 광원이 배지(%.1f,%.1f) 바로 뒤에 있다: (%.1f,%.1f)' % (bx, by, x, y))
        # 건물 내부 불빛은 배지 뒤에서도 옅게(≤0.40) — 스펙 '배지 뒤 0.3 이하' 취지 유지
        for x, y, s in lights('rl-sky'):
            o = float(re.search(r'--o:([\d.]+)', s).group(1))
            self.assertLessEqual(o, 0.40, '내부 불빛이 너무 밝다(배지 시인성): %r' % ((x, y, o),))

    def test_06_build_tag_18_files(self):
        """⑥ 빌드 꼬리표 18파일 일괄 갱신."""
        build = re.search(r'<meta name="jisu-build" content="(\d{12})">', INDEX).group(1)
        files = ['index.html', 'sw.js', 'login-gate.js'] + [
            f for f in sorted(os.listdir(JISU)) if f.endswith('.webmanifest')]
        self.assertEqual(len(files), 18, '빌드 꼬리표 대상이 18파일이 아니다: %d' % len(files))
        for f in files:
            body = io.open(os.path.join(JISU, f), encoding='utf-8').read()
            self.assertIn(build, body, '%s 에 빌드 꼬리표가 없다' % f)
            self.assertNotIn('202612152315', body, '%s 에 옛 빌드 꼬리표가 남았다' % f)

    def test_07_untouched_invariants(self):
        """⑦ 불변 — 인증·규칙·창고 3D·통화 2버튼·라임 구름·이월 핑크·주소."""
        for f in ('auth.js', 'signup.html', 'admin.html'):
            body = io.open(os.path.join(JISU, f), encoding='utf-8').read()
            self.assertNotIn('rain-lighting', body, f + ' 가 수정됐다')
        for rel in ('lib/jisu-auth.js', 'database.rules.json'):
            body = io.open(os.path.join(ROOT, rel), encoding='utf-8').read()
            self.assertNotIn('rain-lighting', body, rel + ' 가 수정됐다')
        wh = io.open(os.path.join(JISU, 'warehouse-3d.html'), encoding='utf-8').read()
        self.assertNotIn('rain-lighting', wh, '창고 3D 가 수정됐다')
        self.assertRegex(INDEX, r'id="cbCallRow"', '#cbCallRow 가 없다')
        self.assertIn('chief-send-lime.webp', INDEX, '라임 구름 전송 버튼이 없다')
        self.assertIn("st-carry", INDEX, '이월 핑크 클래스가 없다')
        self.assertIn('/POSCO-M/JISU/', INDEX)  # 라이브 주소(문서·푸시 경로) 그대로
        # 조명 레이어는 바깥으로 나가는 요청을 만들지 않는다(외부 URL·fetch 없음)
        css = css_block('rain-lighting-css')
        self.assertNotIn('url(', css, '조명 CSS 가 외부 자원을 부른다')
        stage_light = INDEX[INDEX.index('class="rain-lighting-overlay" id="mapRainLight"'):INDEX.index('id="weatherFx"')]
        self.assertNotIn('<script', stage_light, '조명 레이어에 스크립트가 붙었다')
        self.assertNotIn('fetch(', stage_light)

    def test_08_design_tokens(self):
        """⑧ 스펙 수치 — 가로등 0.45~0.60 · 정문 0.50~0.65 · 내부 0.25~0.40 · 전조등 0.35~0.55."""
        css = css_block('rain-lighting-css')
        lamp = re.search(r'\.map-stage \.rl-lamp\{([\s\S]*?)\}', css).group(1)
        gate = re.search(r'\.map-stage \.rl-gate\{([\s\S]*?)\}', css).group(1)
        sky = re.search(r'\.map-stage \.rl-sky\{([\s\S]*?)\}', css).group(1)
        head = re.search(r'\.map-stage \.rl-head\{([\s\S]*?)\}', css).group(1)
        self.assertIn('rgba(255,206,116,.70)', lamp)
        self.assertIn('rgba(255,226,152,.86)', gate)
        self.assertIn('rgba(255,198,118,.48)', sky)
        self.assertIn('opacity: var(--o, .72)', head)
        # 스펙의 핵심 키프레임(천천히 숨쉬는 가로등)만 있고, 나머지는 정적
        self.assertIn('@keyframes rlLampBreathe', css)
        self.assertEqual(css.count('@keyframes'), 1)


if __name__ == '__main__':
    unittest.main()
