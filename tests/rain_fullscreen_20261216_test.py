# -*- coding: utf-8 -*-
"""POSCO-M 2026-12-16 — 비·눈을 '화면 전체 숲'에 적용(상단 붉게 칠한 숲까지) 정적 검사.

수뽕 님: 사진(상단 바깥 숲에 빗금) + "전체 적용해야지 붉게칠한데는"
  · 지도 카드(#mapStage) 안에만 깔리던 우천 비네팅(.atmo-overlay)·빗줄기 캔버스(.weather-fx)가
    카드 밖 숲(위쪽 붉게 칠한 헤더 뒤 숲·좌우·아래)에는 전혀 적용되지 않았다.
  · 고침: 데스크탑에서 두 판을 position:fixed 100vw/100vh 로 화면 전체에 깐다.
    캔버스는 '제 상자'를 재서 그리므로(화면 전체 = 1:1) 빗줄기 두께·속도가 그대로이고,
    물웅덩이 파문만 지도(바닥) 자리로 제한한다.

실행: python3 -m unittest tests.rain_fullscreen_20261216_test -v
화면 검증은 `work/rain_state_shot.py`(격리 Chromium 스크린샷)·`work/rain_forest_shot.py`(15검사)가 맡는다.
"""
import io
import os
import re
import subprocess
import unittest

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
INDEX_PATH = os.path.join(ROOT, 'JISU', 'index.html')
INDEX = io.open(INDEX_PATH, encoding='utf-8').read()
BASE_COMMIT = '99cb7b7'   # 이 작업 직전(비 오는 날 숲 판 교체까지 반영된) 커밋

FULLSCREEN_RULE = (
    "  html:not(.kiosk) body:not(.worker-zone-only) #mapStage > .atmo-overlay,\n"
    "  html:not(.kiosk) body:not(.worker-zone-only) #mapStage > .weather-fx{\n"
    "    position:fixed !important;\n"
    "    left:0 !important; top:0 !important; right:auto !important; bottom:auto !important;\n"
    "    width:100vw !important; height:100vh !important;\n"
    "    border-radius:0 !important;\n"
    "  }"
)


def brace_inside_media(text, idx, media_open):
    """idx 가 media_open('@media ...{') 블록 안에 있으면 True."""
    seg = text[media_open:idx]
    depth = 0
    for ch in seg:
        if ch == '{':
            depth += 1
        elif ch == '}':
            depth -= 1
    return depth > 0


class RainFullScreen(unittest.TestCase):
    maxDiff = None

    def test_01_rule_fullscreen(self):
        """① 비네팅·빗줄기 판을 데스크탑에서 화면 전체(fixed 100vw/100vh)로 깐다."""
        self.assertEqual(1, INDEX.count(FULLSCREEN_RULE), '화면 전체 규칙이 없거나 형식이 다르다')
        i_rule = INDEX.index(FULLSCREEN_RULE)
        i_media = INDEX.rindex('@media (min-width:901px){', 0, i_rule)
        self.assertTrue(brace_inside_media(INDEX, i_rule, i_media),
                        '데스크탑 @media (min-width:901px) 블록 밖에 있다 — 폰·키오스크에도 걸린다')
        # 기존 기본 규칙(카드 안)은 그대로 남아 폰·키오스크·작업자 창이 쓴다
        self.assertIn(".map-stage > .atmo-overlay{\n      position: absolute; inset: 0; pointer-events: none; z-index: 2;", INDEX)
        self.assertIn(".map-stage > .weather-fx{\n      position: absolute; inset: 0; display: block;", INDEX)
        self.assertIn("html.worker-zone-only .map-stage > .weather-fx{ display: none !important; }", INDEX)
        self.assertIn("html.worker-zone-only .map-stage > .atmo-overlay,", INDEX)

    def test_02_layers_and_pointer(self):
        """② 층 순서·클릭 통과: 판은 지도 위·버튼 아래, pointer-events:none."""
        def z_of(sel):
            m = re.search(re.escape(sel) + r'\{[^}]*?z-index:\s*·?(\d+)', INDEX)
            return int(m.group(1)) if m else None
        # 기본 규칙의 z-index (대기 2 · 조명 3 · 빗줄기 4 · 번개 5)
        self.assertIn('.map-stage > .atmo-overlay{\n      position: absolute; inset: 0; pointer-events: none; z-index: 2;', INDEX)
        self.assertIn('.map-stage > .rain-lighting-overlay{\n      position: absolute; inset: 0; z-index: 3;', INDEX)
        self.assertIn('.map-stage > .weather-fx{\n      position: absolute; inset: 0; display: block;\n      width: 100%; height: 100%;\n      pointer-events: none; z-index: 4;', INDEX)
        self.assertIn('.map-stage > .lightning-flash{\n      position: absolute; inset: 0; pointer-events: none; z-index: 5;', INDEX)
        # 화면 전체 규칙은 위치만 바꾼다 — pointer-events·z-index 는 기본 규칙 값 그대로
        self.assertNotIn('pointer-events:auto', FULLSCREEN_RULE)
        self.assertNotIn('z-index', FULLSCREEN_RULE)
        # 헤더(60)·사이드바(50)는 판(2·4)보다 위 → 비가 카드·검색창을 덮지 않는다
        self.assertIn('html:not(.kiosk) body:not(.worker-zone-only) > header{\n  background:transparent !important;', INDEX)
        self.assertIn('z-index:60;', INDEX)
        self.assertIn('.cmd-side', INDEX)

    def test_03_canvas_measures_itself(self):
        """③ 캔버스는 '제 상자'를 재고, 파문만 지도(바닥) 자리로 제한한다."""
        m = re.search(r'function size\(\)\{[\s\S]*?\n  \}', INDEX)
        self.assertTrue(m, 'size() 를 찾지 못했다')
        body = m.group(0)
        self.assertIn('var r=canvas.getBoundingClientRect();', body)
        self.assertNotIn('var r=stage.getBoundingClientRect();', body)
        self.assertIn('mapBox={', body)
        self.assertIn('if(state===\'rain\'||state===\'snow\') build();', body)
        # 파문은 mapBox 안에서만
        self.assertIn('ripples.push({ x:rnd(mapBox.x,mapBox.x+mapBox.w), y:rnd(mapBox.y+mapBox.h*0.12,mapBox.y+mapBox.h*0.98)', INDEX)
        self.assertNotIn('ripples.push({ x:rnd(0,W), y:rnd(H*0.12,H*0.98)', INDEX)
        # 창 크기가 바뀌면 다시 잰다
        self.assertIn("window.addEventListener('resize', function(){ if(state==='rain'||state==='snow') size(); })", INDEX)

    def test_04_rain_density(self):
        """④ 화면 전체로 넓혀도 지도 위 빗줄기 양은 예전과 비슷하게(180→280 상한)."""
        self.assertIn('n=Math.round(Math.min(280,Math.max(65,W*H/6000)));', INDEX)
        self.assertNotIn('n=Math.round(Math.min(180,Math.max(65,W*H/5800)));', INDEX)
        # 눈은 면적 비례 식 그대로(상한 420 안)
        self.assertIn('n=Math.round(Math.min(420,Math.max(150,W*H/5200)));', INDEX)

    def test_05_map_look_untouched(self):
        """⑤ 지도 안의 비 연출·지도 사진 톤·숲 배경 판 교체는 손대지 않았다."""
        for s in ("filter: brightness(.70) contrast(1.14) saturate(.96);",
                  "html[data-map-style=\"1\"] #mapStage[data-weather=\"rain\"] > .rain-lighting-overlay{ opacity: 1; }",
                  "html.weather-rain:not(.kiosk):not(.worker-zone-only),",
                  ":has(#mapStage > img.map-bg[src*=\"plant-map-rain\"])"):
            self.assertIn(s, INDEX)
        self.assertIn("docEl.classList.toggle('weather-rain', next==='rain');", INDEX)

    def test_06_protected_files(self):
        """⑥ 보호 파일(창고·인증·가입·관리자·DB 규칙)은 이 작업에서 그대로.

        창고(warehouse-3d.html)는 같은 저장소에서 다른 작업이 동시에 고치는 중일 수 있어
        (2026-12-16 밤 구역 버튼 정면 보기 작업), 작업 트리가 HEAD 와 다르면 건너뛴다 —
        이 커밋이 창고 파일을 포함하지 않았다는 것은 `git show --stat HEAD` 로 확인한다.
        """
        rels = ['JISU/auth.js', 'JISU/login-gate.js', 'JISU/signup.html',
                'JISU/admin.html', 'database.rules.json']
        for rel in rels:
            out = subprocess.run(['git', '-C', ROOT, 'show', 'HEAD:%s' % rel], capture_output=True)
            with io.open(os.path.join(ROOT, rel), 'rb') as f:
                now = f.read()
            self.assertEqual(out.stdout, now, rel + ' 가 바뀌었다')
        wh = 'JISU/warehouse-3d.html'
        dirty = subprocess.run(['git', '-C', ROOT, 'diff', '--name-only', 'HEAD', '--', wh],
                               capture_output=True).stdout.strip()
        self.assertTrue(os.path.exists(os.path.join(ROOT, wh)), '창고 파일이 사라졌다')
        if dirty:
            print('  (참고) 창고 파일은 다른 작업이 동시에 고치는 중이라 내용 비교를 건너뜁니다')
        else:
            out = subprocess.run(['git', '-C', ROOT, 'show', 'HEAD:%s' % wh], capture_output=True)
            with io.open(os.path.join(ROOT, wh), 'rb') as f:
                self.assertEqual(out.stdout, f.read(), wh + ' 가 바뀌었다')
        self.assertIn('<meta name="jisu-build" content="202612161040">', INDEX)

    def test_07_no_new_network_paths(self):
        """⑦ 운영 푸시·DB 로 나가는 호출 수가 기준 커밋과 같다(운영 쓰기·실발송 0)."""
        old = subprocess.run(['git', '-C', ROOT, 'show', '%s:JISU/index.html' % BASE_COMMIT],
                             capture_output=True).stdout.decode('utf-8')
        for pat in ('/api/push', 'ntfy.sh', 'firebaseio.com'):
            self.assertEqual(old.count(pat), INDEX.count(pat), pat + ' 호출 수가 달라졌다')


if __name__ == '__main__':
    unittest.main()
