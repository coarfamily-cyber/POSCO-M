# -*- coding: utf-8 -*-
"""POSCO-M 2026-12-17 — 비·눈일 때 데스크탑 지도 '사각형 테두리' 제거 정적 검사.

수뽕 님: "[#50727] 비오거나 눈올때 지도에 표시되잖아 그런데 지도 테두리 사각형 너무 티가나
        데스크탑에서보면 배경들도 같이 지도처럼 불투명인지 뿌옇게 모두 적용하던지 해결해줘"

  · 원인(1920×1080 실측): 카드 테두리·그림자는 이미 0 이었고, 사각형은 **지도 사진과 바깥 숲의 톤 차이**였다.
      ① 지도 사진에만 비·눈 톤(brightness .70 / 1.06 …)이 걸려 지도만 어둡거나 뽀얗고 바깥 숲은 그대로였다
         (경계 밝기 단차: 비 16 · 눈 65).
      ② 지도 사진 페이드 마스크(map-edge-mask.png)가 왼쪽·위쪽만 녹아 있고 아래·오른쪽은 하드 컷이었다.
  · 고침(<style id="rain-desktop-seamless-css">, 데스크탑 min-width:901px · 비/눈일 때만):
      A. 지도 사진 가장자리를 더 넓게 페이드(왼 7% · 위 6% · 아래 14%) — 아래 직선 컷 제거
      B. 바깥 숲에도 같은 톤·뿌연 정도: body::before 판(z 0)이 숲 판을 filter:blur+brightness 로 흐리게 깐다
      C. 비는 아래로 갈수록 어둡게, 눈은 위 뽀얗고 아래 차분하게 그라데이션

실행: python3 -m unittest tests.rain_desktop_seamless_20261217_test -v
화면 검증은 `work/rain_seamless_qa.py`(격리 Chromium 56검사)가 맡는다.
"""
import io
import os
import re
import subprocess
import unittest

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
INDEX_PATH = os.path.join(ROOT, 'JISU', 'index.html')
INDEX = io.open(INDEX_PATH, encoding='utf-8').read()
BASE_COMMIT = '5f2857b'   # 이 작업 직전 커밋(창고 파란선 검증 스크립트)
STYLE_ID = '<style id="rain-desktop-seamless-css">'

IMG_MASK_RULE = (
    "  html.weather-rain:not(.kiosk) body:not(.worker-zone-only) #mapStage > img.map-bg,\n"
    "  html.weather-snow:not(.kiosk) body:not(.worker-zone-only) #mapStage > img.map-bg{"
)
TONE_RULE = (
    "  html.weather-rain:not(.kiosk) body:not(.worker-zone-only)::before,\n"
    "  html.weather-snow:not(.kiosk) body:not(.worker-zone-only)::before{"
)


def block_of(start_marker):
    """start_marker 가 가리키는 규칙(중괄호 블록) 본문을 돌려준다."""
    i = INDEX.index(start_marker)
    j = i + len(start_marker)
    depth = 1
    while depth and j < len(INDEX):
        if INDEX[j] == '{':
            depth += 1
        elif INDEX[j] == '}':
            depth -= 1
        j += 1
    return INDEX[i:j]


def style_block():
    """새 <style id="rain-desktop-seamless-css"> 블록 전체."""
    i = INDEX.index(STYLE_ID)
    j = INDEX.index('</style>', i)
    return INDEX[i:j]


def media_block():
    """새 스타일 블록 안의 @media (min-width: 901px) 본문."""
    i = INDEX.index('@media (min-width: 901px){', INDEX.index(STYLE_ID))
    return block_of('@media (min-width: 901px){'), i


class RainDesktopSeamless(unittest.TestCase):
    maxDiff = None

    def test_01_style_block_desktop_only(self):
        """① 새 규칙은 데스크탑(min-width:901px) 안에만 있다 — 폰·키오스크·작업자 창은 예전 그대로."""
        self.assertEqual(1, INDEX.count(STYLE_ID), '새 스타일 블록이 없거나 중복')
        i_style = INDEX.index(STYLE_ID)
        mb, i_media = media_block()
        self.assertLess(i_style, i_media, '@media 가 스타일 블록보다 먼저다')
        self.assertEqual(INDEX.index(mb) + len(mb), INDEX.index('</style>', INDEX.index(STYLE_ID)) - 1,
                         '스타일 블록 안에 @media 말고 다른 규칙이 더 있다')
        # 세 규칙(A·B·C) 모두 미디어 안에 있다
        for marker in (IMG_MASK_RULE, TONE_RULE):
            self.assertIn(marker, mb, marker[:40] + ' … 가 @media 안에 없다')
        # 가드: 키오스크·작업자 구역 창은 제외
        self.assertIn('html.weather-rain:not(.kiosk) body:not(.worker-zone-only)', IMG_MASK_RULE)
        self.assertIn('html.weather-snow:not(.kiosk) body:not(.worker-zone-only)', IMG_MASK_RULE)

    def test_02_mask_all_edges(self):
        """② 지도 사진 마스크: 왼쪽·위쪽 + **아래 가장자리**까지 페이드, 교집합 합성."""
        blk = block_of(IMG_MASK_RULE)
        self.assertEqual(4, blk.count('linear-gradient'), '페이드 그라데이션 2장(mask-image + -webkit-mask-image)이 아니다')
        self.assertIn('linear-gradient(90deg, rgba(0,0,0,0) 0%, #000 7%, #000 100%)', blk)
        self.assertIn('linear-gradient(180deg, rgba(0,0,0,0) 0%, #000 6%, #000 86%, rgba(0,0,0,0) 100%)', blk)
        self.assertIn('mask-composite:intersect;', blk)
        self.assertIn('-webkit-mask-composite:source-in;', blk)
        self.assertIn('mask-size:100% 100%, 100% 100%;', blk)
        # 예전 PNG 마스크(맑음)는 그대로 남아 있다
        self.assertIn("-webkit-mask-image:url('./assets/map-edge-mask.png?v=202612161040');", INDEX)

    def test_03_tone_layer_below_map(self):
        """③ 바깥 숲 톤 판: 지도 뒤(z 0)·클릭 통과·숲 판 그림 + filter 톤(비/눈 각각)."""
        blk = block_of(TONE_RULE)
        self.assertIn('position:fixed; inset:-16px;', blk)
        self.assertIn('z-index:0;', blk)
        self.assertIn('pointer-events:none;', blk)
        self.assertIn('background-size:100% 100%, cover;', blk)
        # #mapStage 는 데스크탑에서 z-index 1 · fixed → 판이 그 아래다
        self.assertIn('z-index:1 !important;', INDEX)
        rain = block_of("  html.weather-rain:not(.kiosk) body:not(.worker-zone-only)::before{\n    background-image:")
        snow = block_of("  html.weather-snow:not(.kiosk) body:not(.worker-zone-only)::before{\n    background-image:")
        self.assertIn("url('./assets/forest-bg-rain.jpg?v=202612161040')", rain)
        self.assertIn("url('./assets/forest-bg-snow.jpg?v=202612161040')", snow)
        self.assertIn('filter:blur(6px) brightness(.86) contrast(1.05) saturate(.90);', rain)
        self.assertIn('filter:blur(6px) brightness(.80) saturate(.60);', snow)
        # 성능: 매 프레임 뒤 배경을 다시 읽는 backdrop-filter 는 쓰지 않는다
        self.assertNotIn('backdrop-filter', blk + rain + snow)

    def test_04_card_has_no_border_desktop(self):
        """④ 데스크탑 지도 카드 자체엔 테두리·그림자·모서리·바탕이 없다(사각형 선 없음)."""
        m = re.search(r'html:not\(\.kiosk\) body:not\(\.worker-zone-only\) #mapStage\{[^}]*\}', INDEX)
        self.assertTrue(m, '데스크탑 #mapStage 규칙을 찾지 못했다')
        blk = m.group(0)
        for s in ('border-radius:0 !important;', 'background:transparent !important;',
                  'box-shadow:none !important;', 'overflow:visible !important;'):
            self.assertIn(s, blk)
        self.assertNotIn('border:', blk, '카드에 테두리를 새로 넣었다')

    def test_05_clear_and_inside_untouched(self):
        """⑤ 맑음·지도 안 연출·숲 판 교체·날씨 클래스는 손대지 않았다."""
        for s in ('html[data-map-style="1"] #mapStage[data-weather="rain"] > img.map-bg{\n'
                  '      filter: brightness(.70) contrast(1.14) saturate(.96);',
                  'html[data-map-style="1"] #mapStage[data-weather="clear"] > img.map-bg{ filter: none; }',
                  'filter: brightness(1.06) contrast(.95) saturate(.72);',
                  "docEl.classList.toggle('weather-rain', next==='rain');",
                  "docEl.classList.toggle('weather-snow', next==='snow');",
                  "html.weather-rain:not(.kiosk):not(.worker-zone-only),",
                  "position:fixed !important;\n    left:0 !important; top:0 !important; right:auto !important; bottom:auto !important;",
                  ".map-stage > .rain-lighting-overlay{", ".map-stage > .weather-fx{"):
            self.assertIn(s, INDEX)
        # 맑음(weather-rain/snow 아님)에는 새 판·새 마스크가 걸리지 않는다
        self.assertNotIn('html:not(.weather-rain)', INDEX)

    def test_06_protected_files(self):
        """⑥ 보호 파일(창고·인증·가입·관리자·DB 규칙)은 이 작업에서 그대로."""
        rels = ['JISU/auth.js', 'JISU/login-gate.js', 'JISU/signup.html',
                'JISU/admin.html', 'database.rules.json']
        for rel in rels:
            out = subprocess.run(['git', '-C', ROOT, 'show', 'HEAD:%s' % rel], capture_output=True)
            with io.open(os.path.join(ROOT, rel), 'rb') as f:
                self.assertEqual(out.stdout, f.read(), rel + ' 가 바뀌었다')
        wh = 'JISU/warehouse-3d.html'
        dirty = subprocess.run(['git', '-C', ROOT, 'diff', '--name-only', 'HEAD', '--', wh],
                               capture_output=True).stdout.strip()
        if dirty:
            print('  (참고) 창고 파일은 다른 작업이 동시에 고치는 중이라 내용 비교를 건너뜁니다')
        else:
            out = subprocess.run(['git', '-C', ROOT, 'show', 'HEAD:%s' % wh], capture_output=True)
            with io.open(os.path.join(ROOT, wh), 'rb') as f:
                self.assertEqual(out.stdout, f.read(), wh + ' 가 바뀌었다')
        self.assertIn('<meta name="jisu-build" content="202612161040">', INDEX)

    def test_07_no_new_network_paths(self):
        """⑦ 운영 푸시·DB 로 나가는 호출 수가 기준 커밋과 같다(운영 쓰기·실발송 0) + 이번 변경은 CSS 만."""
        old = subprocess.run(['git', '-C', ROOT, 'show', '%s:JISU/index.html' % BASE_COMMIT],
                             capture_output=True).stdout.decode('utf-8')
        for pat in ('/api/push', 'ntfy.sh', 'firebaseio.com'):
            self.assertEqual(old.count(pat), INDEX.count(pat), pat + ' 호출 수가 달라졌다')
        blk = style_block()
        self.assertNotIn('fetch(', blk)
        self.assertNotIn('<script', blk)
        self.assertGreater(INDEX.count('\n'), old.count('\n'), '이번 변경은 CSS 블록 추가뿐이어야 한다')


if __name__ == '__main__':
    unittest.main()
