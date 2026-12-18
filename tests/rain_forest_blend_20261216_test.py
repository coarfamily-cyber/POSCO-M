# -*- coding: utf-8 -*-
"""POSCO-M 2026-12-16 — 비 오는 날 바깥 숲 배경 톤 일치(테두리 경계 티 제거) 정적 검사.

수뽕 님: "지도만 비오는거적용되고 테두리에 나무심은것들도 티안나게 해줘야지"
  · 지도(#mapStage)만 어두워지고 화면 전체 숲(body 배경)은 맑은 낮 톤이라 직사각형 경계가 뚝 끊겼다.
  · 원인: 숲 배경 판 교체가 2안(plant-map-rain/snow 로 사진이 바뀌는 지도)의 :has 규칙에만 있었다.
  · 고침: apply() 가 html.weather-rain/snow 클래스를 붙이고, 데스크탑 규칙이 같은 날씨의 숲 판을 쓴다.
실행: python3 -m unittest tests.rain_forest_blend_20261216_test -v
실제 화면 검증은 `work/rain_forest_shot.py`(격리 Chromium, 15검사)가 맡는다.
"""
import io
import os
import re
import subprocess
import unittest

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
INDEX = io.open(os.path.join(ROOT, 'JISU', 'index.html'), encoding='utf-8').read()
BASE_COMMIT = 'f173217'


class RainForestBlend(unittest.TestCase):
    maxDiff = None

    def test_01_html_class_toggled(self):
        """① apply() 가 날씨에 맞춰 html.weather-rain / weather-snow 를 붙이고 벗긴다."""
        self.assertIn("docEl.classList.toggle('weather-rain', next==='rain');", INDEX)
        self.assertIn("docEl.classList.toggle('weather-snow', next==='snow');", INDEX)
        i_cls = INDEX.index("docEl.classList.toggle('weather-rain'")
        i_set = INDEX.index("stage.setAttribute('data-weather',next);")
        self.assertGreater(i_cls, i_set, 'html 클래스가 data-weather 보다 먼저 정해진다')
        # 지도 상태(weather-snow 클래스·캔버스) 규칙은 그대로
        self.assertIn("if(next==='snow') stage.classList.add('weather-snow'); else stage.classList.remove('weather-snow');", INDEX)

    def test_02_forest_background_rules(self):
        """② 데스크탑 규칙: 비·눈이면 화면 전체 숲 배경도 같은 날씨 판으로 바뀐다."""
        base = ("background:var(--nv-forest) url('./assets/forest-bg.jpg?v=202612161040') "
                "center center / cover no-repeat fixed !important;")
        self.assertEqual(1, INDEX.count(base))
        rule = ("html.weather-rain:not(.kiosk):not(.worker-zone-only),\n"
                "  html.weather-rain:not(.kiosk):not(.worker-zone-only) body:not(.worker-zone-only){\n"
                "    background-image:url('./assets/forest-bg-rain.jpg?v=202612161040') !important;\n  }")
        self.assertEqual(1, INDEX.count(rule), '비 숲 배경 규칙이 없다/형식이 다르다')
        rule_s = rule.replace('-rain', '-snow')
        self.assertEqual(1, INDEX.count(rule_s), '눈 숲 배경 규칙이 없다/형식이 다르다')
        self.assertGreater(INDEX.index(rule), INDEX.index(base), '기본 숲 배경 규칙보다 뒤에 있어야 이긴다')
        # 데스크탑 전용 @media 안이어야 한다(폰은 세로 숲 띠 forest-side.png 그대로)
        i_media = INDEX.rindex('@media (min-width:901px){', 0, INDEX.index(rule))
        seg = INDEX[i_media:INDEX.index(rule)]
        depth = 0
        for ch in seg:
            if ch == '{':
                depth += 1
            elif ch == '}':
                depth -= 1
        self.assertGreater(depth, 0, '데스크탑 @media 블록 밖에 있다')
        self.assertIn("url('./assets/forest-side.png')", INDEX, '폰 숲 띠 배경이 사라졌다')

    def test_03_second_map_has_rules_kept(self):
        """③ 2안(사진이 바뀌는 지도)의 기존 :has 규칙은 그대로 둔다."""
        self.assertIn(":has(#mapStage > img.map-bg[src*=\"plant-map-rain\"])", INDEX)
        self.assertIn(":has(#mapStage > img.map-bg[src*=\"plant-map-snow\"])", INDEX)

    def test_04_preload(self):
        """④ 첫 전환에 하얗게 깜박이지 않게 비·눈 숲 판을 미리 받아 둔다(데스크탑만)."""
        m = re.search(r"\(function preloadForestWeather\(\)\{[\s\S]*?\}\)\(\);", INDEX)
        self.assertTrue(m, 'preloadForestWeather 가 없다')
        body = m.group(0)
        self.assertIn('(min-width:901px)', body)
        self.assertIn("'forest-bg-rain','forest-bg-snow'", body)
        self.assertLess(INDEX.index('window.jisuWeatherFx='), m.start(), '날씨 모듈 밖에 있다')

    def test_05_rain_look_untouched(self):
        """⑤ 지도 안의 비 연출(사진 톤·비네팅·조명·빗줄기)은 손대지 않았다.

        2026-12-16 밤("전체 적용해야지 붉게칠한데는") 후: 데스크탑에서 비네팅·캔버스 판이 화면 전체로
        넓혀졌다(`tests/rain_fullscreen_20261216_test.py`). 기본 규칙(카드 안)은 폰·키오스크·작업자 창이
        그대로 쓰므로 여기서는 그 규칙과 지도 사진 톤이 살아 있는지만 본다.
        """
        for s in ("filter: brightness(.70) contrast(1.14) saturate(.96);",
                  ".map-stage[data-weather=\"rain\"] > .atmo-overlay{",
                  "html[data-map-style=\"1\"] #mapStage[data-weather=\"rain\"] > .rain-lighting-overlay{ opacity: 1; }"):
            self.assertIn(s, INDEX)
        # 빗줄기 캔버스의 기본 규칙(카드 안)은 그대로 — 폰·키오스크·작업자 창
        self.assertIn(".map-stage > .weather-fx{", INDEX)

    def test_06_protected_and_build(self):
        """⑥ 보호 파일·빌드 꼬리표는 그대로."""
        # warehouse-3d.html 은 2026-12-16 밤 '구역 정면 입면도' 개편으로 바뀐다(창고 전용 테스트가 지킨다)
        # login-gate.js 는 2026-12-18 '지수 로그인 V2' 지시로 바뀐다(tests/login-splash-v2-20261218.test.js 가 지킨다)
        for rel in ('auth.js', 'signup.html',
                    'admin.html', 'database.rules.json'):
            path = rel if rel == 'database.rules.json' else 'JISU/' + rel
            out = subprocess.run(['git', '-C', ROOT, 'show', '%s:%s' % (BASE_COMMIT, path)],
                                 capture_output=True)
            with io.open(os.path.join(ROOT, path), 'rb') as f:
                now = f.read()
            self.assertEqual(out.stdout, now, rel + ' 가 바뀌었다')
        self.assertIn('<meta name="jisu-build" content="202612161040">', INDEX)

    def test_07_no_new_network_paths(self):
        """⑦ 운영 푸시·DB 로 나가는 호출 수가 기준 커밋과 같다."""
        old = subprocess.run(['git', '-C', ROOT, 'show', '%s:JISU/index.html' % BASE_COMMIT],
                             capture_output=True).stdout.decode('utf-8')
        for pat in ('/api/push', 'ntfy.sh', 'firebaseio.com'):
            self.assertEqual(old.count(pat), INDEX.count(pat), pat + ' 호출 수가 달라졌다')


if __name__ == '__main__':
    unittest.main()
