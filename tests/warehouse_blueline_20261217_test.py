# -*- coding: utf-8 -*-
"""창고 배치도(JISU/warehouse-3d.html) 정적 검사 — 2026-12-17 '지도 위 파란선 제거'

2026-12-17 수뽕 님 지시
  "[#50673] 파란선 없애"  (첨부 사진: `입구 정면(전체)` 창고 그림 위에 파란 격자선이 덮인 화면)
→ `입구 정면(전체)` 지도 위 61칸 오버레이가 평소에 **완전히 투명**하다: 칸 테두리(파란·크림 격자선),
  칸 바탕(유리 그라데이션), 상태 색 띠(.map-cell::before)를 지도에서만 없애 창고 일러스트가 100% 그대로
  보인다. 투명 클릭 영역 61개·편집 패널·hover 골드·선택 골드 불빛·상태 점(넓은 화면)·칸번호 토글 유지.
  정면 입면도(`좌측 A열`·`중앙 B·C열`·`우측 D열`)의 파란 기둥·주황 빔·칸 카드·상태 띠는 이 지시와
  무관하므로 손대지 않았다(지도 전용 규칙만 바꿨다).

운영 Firebase·푸시·CDN 에 접속하지 않는다(파일만 읽는다).
실제 렌더·조작 검증은 격리 Chromium(work/whblueless_qa.py)으로 한다.

    python3 -m unittest tests.warehouse_blueline_20261217_test -v
"""
import os, re, subprocess, unittest

BASE = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
WH = os.path.join(BASE, 'JISU', 'warehouse-3d.html')
BASE_COMMIT = '9bb08d0'          # 이 지시(2026-12-17 창고 1안·2안 테마 동기화) 직전 커밋


def read(p):
    with open(p, encoding='utf-8') as f:
        return f.read()


def rule(css, sel):
    """css 에서 `sel{...}` 첫 블록의 본문을 돌려준다(정규식, 공백 정리)."""
    m = re.search(re.escape(sel) + r'\s*\{([^}]*)\}', css)
    return m.group(1).replace('\n', ' ') if m else None


class WarehouseNoBlueLine(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.html = read(WH)
        cls.css = cls.html.split('</style>')[0]

    # ── 1. 지도 위 칸은 투명 ────────────────────────────────────────────
    def test_01_map_cell_transparent(self):
        body = rule(self.css, '.map-cell')
        self.assertIsNotNone(body, '.map-cell 규칙이 없다')
        for need in ('background:none', 'border-color:transparent', 'box-shadow:none'):
            self.assertIn(need, body, '지도 칸이 투명해야 한다 — ' + need)

    def test_02_map_cell_no_status_bar(self):
        self.assertIn('.map-cell::before{display:none;}', self.css,
                      '지도 칸의 상태 색 띠(파란 선)가 없어야 한다')

    def test_03_no_bar_in_small_container(self):
        m = re.search(r'@container \(max-width:760px\)\{(.*?)\n  \}', self.css, re.S)
        self.assertIsNotNone(m, '폭 760px 이하 컨테이너 규칙이 없다')
        blk = m.group(1)
        self.assertNotIn('.map-cell::before{width:100%', blk, '작은 화면에서 상태 띠를 다시 그리면 안 된다')
        self.assertNotIn('height:3px', blk, '작은 화면에서 3px 띠를 다시 그리면 안 된다')
        self.assertIn('.map-cell{border-radius:3px;border-color:transparent;}', blk,
                      '작은 화면에서도 칸 테두리는 투명해야 한다')
        # 화면이 좁을수록 칸이 작아지므로 상태 점·칸번호는 계속 숨긴다
        self.assertIn('.map-cell .c-dot{display:none;}', blk)
        self.assertIn('#mapLabels{display:none;}', blk)

    def test_04_no_leftover_border_color(self):
        # 지도 칸에 크림·파란 테두리 색을 다시 넣는 규칙이 남아 있으면 안 된다
        for bad in ('.map-cell{border-radius:3px;border-color:rgba(255,246,222,.34);}',
                    'border-color:rgba(255,246,222,.62);}',
                    '.map-cell{display:flex;align-items:center;justify-content:center;\n    background:linear-gradient'):
            self.assertNotIn(bad, self.css, '옛 격자선 스타일이 남았다: ' + bad)
        # 공통 .cell 바탕/테두리는 정면 입면도용으로 남아 있고, 지도 칸만 .map-cell 이 덮는다
        self.assertIn('border:1px solid rgba(255,246,222,.52);', self.css)

    # ── 2. 상호작용(골드)은 그대로 ──────────────────────────────────────
    def test_05_gold_hover_only(self):
        hover = rule(self.css, '.map-cell:hover:not(.is-sel)')
        self.assertIsNotNone(hover, '지도 칸 hover 골드 규칙이 없다')
        self.assertIn('rgba(255,236,186,.22)', hover, 'hover 는 은은한 골드')
        self.assertIn('rgba(245,178,60,.46)', hover, 'hover 골드 불빛')
        # 선택된 칸에 마우스가 남아 있어도 선택 불빛이 hover 에 덮이지 않는다
        self.assertNotIn('.map-cell:hover{', self.css, '선택 칸에도 hover 가 덮이면 안 된다')

    def test_06_gold_selected(self):
        # 선택 = 골드 테두리 + 2px 링 + 바깥 글로우(기존 .cell.is-sel 그대로)
        sel = rule(self.css, '.cell.is-sel')
        self.assertIsNotNone(sel)
        for need in ('border-color:#f6d98a', '0 0 0 2px rgba(246,217,138,.92)', '0 0 18px rgba(245,170,40,.78)'):
            self.assertIn(need, sel, '선택 골드 불빛 유지 — ' + need)
        # 지도 칸의 선택 바탕은 그림이 비치도록 옅게
        msel = rule(self.css, '.map-cell.is-sel')
        self.assertIsNotNone(msel, '지도 칸 선택 바탕 규칙이 없다')
        self.assertIn('rgba(255,231,169,.30)', msel)

    def test_07_click_area_and_features(self):
        for need in ("el.className = 'cell map-cell';", "el.addEventListener('click', function () { selectBay(id); });",
                     'mapCellEl[id] = el;', 'function buildMap()', 'function layoutZones()'):
            self.assertIn(need, self.html, '투명 클릭 영역·기능 유지 — ' + need)
        # 61칸 구성(A 8×3 · C 5×3 · B 5×2 · D 6×2)
        for need in ("k: 'A', title: '좌측 A열', pos: '좌측',     bays: 8, levels: 3",
                     "k: 'C', title: '중앙 C열', pos: '중앙 왼쪽', bays: 5, levels: 3",
                     "k: 'B', title: '중앙 B열', pos: '중앙 오른쪽', bays: 5, levels: 2",
                     "k: 'D', title: '우측 D열', pos: '우측',     bays: 6, levels: 2"):
            self.assertIn(need, self.html, '칸 구성 유지 — ' + need)

    # ── 3. 정면은 정면 일러스트 — 그림 위에도 격자선 없음 ───────────────
    def test_08_front_board_illustration(self):
        # 2026-12-17 정면 일러스트 지시로 정면 판은 바뀌었다(칸 카드 → 그림 + 투명 클릭 영역).
        # 여기서는 "그림 위에 파란 격자선·바탕을 그리지 않는다"는 이 지시의 핵심만 지킨다.
        hot = rule(self.css, '.wh-front-hotspot')
        self.assertIsNotNone(hot, '정면 투명 클릭 영역 규칙이 없다')
        for need in ('background:transparent', 'border:0', 'position:absolute'):
            self.assertIn(need, hot, '정면 클릭 영역은 투명해야 한다 — ' + need)
        self.assertNotIn('.wh-front-hotspot::before', self.css, '정면 칸에 상태 색 띠를 그리지 않는다')
        # hover·선택은 크림·골드 글로우(#C99A2E)만
        hover = rule(self.css, '.wh-front-hotspot:hover::after')
        self.assertIn('rgba(201,154,46,.72)', hover, 'hover 골드 테두리')
        sel = rule(self.css, '.wh-front-hotspot.is-sel::after')
        self.assertIn('#C99A2E', sel, '선택 골드 테두리')
        # 같은 지시로 지도 위 61칸도 계속 투명하다
        mapcell = rule(self.css, '.map-cell')
        for need in ('background:none', 'border-color:transparent', 'box-shadow:none'):
            self.assertIn(need, mapcell)
        self.assertIn('.map-cell::before{display:none;}', self.css)
        # 지도 전용 규칙(.map-cell)은 그대로 있고 공통 .cell 은 지도 밖에서만 쓴다
        self.assertIn('#mapLabels{display:none;}', self.css)

    def test_09_front_view_switch(self):
        for need in ("{ k: 'A',  racks: ['A'] }", "{ k: 'BC', racks: ['B', 'C'] }",
                     "{ k: 'D',  racks: ['D'] }"):
            self.assertIn(need, self.html, '정면 구성 유지 — ' + need)
        for z in ('A', 'B', 'C', 'D'):
            self.assertIn('assets/warehouse-front-%s.webp' % z, self.html, z)

    # ── 4. 무접촉·무발신 ────────────────────────────────────────────────
    def test_10_only_warehouse_changed(self):
        out = subprocess.run(['git', '-C', BASE, 'diff', '--name-only', BASE_COMMIT, '--', 'JISU'],
                             capture_output=True, text=True)
        changed = [ln.strip() for ln in out.stdout.splitlines() if ln.strip()]
        # 2026-12-17 같은 날 이어진 '정면 입면도 품목별 이미지 기억·표시' 지시(#50695)가
        # 기본 품목 이미지 `JISU/assets/wh-item-*.webp` 를, '정면 일러스트 4장' 지시가
        # `JISU/assets/warehouse-front-*.webp` 를 함께 추가하므로, 그 파일들은 허용한다
        # (창고 배치도 본문은 이 파일 하나 — 창고 테스트는 tests/warehouse_item_img_20261217_test 와
        #  tests/warehouse_front_illust_20261217_test 가 맡는다).
        changed = [c for c in changed if not re.match(r'JISU/assets/(wh-item-|warehouse-front-)', c)]
        # 2026-12-17 '입구 정면 전체 지도 1안·2안 연동' 지시 — 2안 실사 전체 창고 사진
        # `JISU/assets/warehouse-hextech-map-v2.webp` 추가도 그 지시의 일부라 허용한다.
        changed = [c for c in changed if c != 'JISU/assets/warehouse-hextech-map-v2.webp']
        # 2026-12-17 '창고 1안·2안 테마 동기화' 지시 — 메인 화면의 지도 버튼과 창고를 잇는
        # `JISU/index.html` 변경은 그 지시의 일부라 허용한다.
        changed = [c for c in changed if c != 'JISU/index.html']
        # 2026-12-17 감사 보완 5건(수뽕 님 승인) — 서비스워커 알림 클릭의 출처 검사(`JISU/sw.js`)와
        # 미사용 파일 삭제(`assets/forest-bg.png`·`vendor/three.min.js`)도 그 작업의 일부라 허용한다.
        for ok in ('JISU/sw.js', 'JISU/assets/forest-bg.png', 'JISU/vendor/three.min.js'):
            changed = [c for c in changed if c != ok]
        # 2026-12-17 '지도 1안 전용 마법공학 숲 배경' 지시 — 1안 배경 그림
        # `JISU/assets/forest-bg-hextech.webp` 추가도 그 지시의 일부라 허용한다.
        changed = [c for c in changed if c != 'JISU/assets/forest-bg-hextech.webp']
        # 2026-12-18 '지수 로그인 V2' 지시가 JISU/login-gate.js 를 바꾼다(로그인 전용 검사 — tests/login-splash-v2-20261218.test.js · tests/login-gate-20261201.test.js 가 지킨다).
        changed = [c for c in changed if c != 'JISU/login-gate.js']
        # 2026-12-18 로그인 V2·PWA 오프화이트 아이콘·mascot-angry 경량화·✨ AI 정밀 분석 자동화 지시 —
        # 아이콘·매니페스트·마스코트는 각 전용 테스트(hs-logo 등)가 지킨다.
        for ok in ('JISU/apple-touch-icon.png', 'JISU/icon-192.png', 'JISU/icon-512.png', 'JISU/assets/mascot-angry.webp'):
            changed = [c for c in changed if c != ok]
        changed = [c for c in changed if not re.match(r'JISU/manifest.*\.webmanifest$', c)]
        self.assertEqual(['JISU/warehouse-3d.html'], changed,
                         'JISU/ 안에서 이번에 바뀐 파일은 창고 하나뿐이어야 한다: ' + str(changed))

    def test_11_no_network(self):
        self.assertNotIn('ntfy.sh', self.html)
        self.assertNotIn('/api/push', self.html)
        self.assertNotIn('firebaseio.com', self.html)
        # 창고는 실내 — 비·눈·날씨 연출 0
        self.assertNotIn('<canvas', self.html)
        self.assertNotIn('data-weather', self.html)

    def test_12_documented(self):
        self.assertIn('2026-12-17 사용자 지시 "파란선 없애"', self.html,
                      '머리말 주석에 이번 지시와 고친 내용이 남아 있어야 한다')


if __name__ == '__main__':
    unittest.main()
