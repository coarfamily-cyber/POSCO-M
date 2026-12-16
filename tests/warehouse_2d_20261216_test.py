# -*- coding: utf-8 -*-
"""창고 배치도(JISU/warehouse-3d.html) 정적 검사 — 2026-12-16 저녁 마무리판

2026-12-16 수뽕 님 지시
  "지수대시보드 창고버튼 누른후 나오는 3D 2D로 바궈주고 시작시 입구정면으로시작하게 해줘"
  "아니 전체 2D 로 상단에 보여줘야 쉽게 알고 찾디" · "창고 2D 지도처럼 롤스타일로 만들어줘"
  "칸수는 똑같이 맞춰야되" · "창고에 비는 왜오는거야 없애"
  "이 이미지로 해줘"(수뽕 님이 직접 보낸 창고 일러스트) · "창고 이미지 이걸로 해줘"(더 완벽한 최종본)
  "A bc d버튼만 남기고 후면은 없애 후면은없어 그리고 a bc d 누르면 화면 확돼되게 해서 보이게 해줘"
  "A bc d 열 버튼 누르면 … 대시보드 지도에서 입고 출고 등등 버튼 누르면 자세히보기 나오는 색상으로
   적용해줘 통일되게 혼자 퍼런색이뭐냐"
→ Three.js 없이, 수뽕 님이 보낸 창고 일러스트(assets/warehouse-hextech-map.webp, 1920×1080) 위에
  61칸(좌측 A 8×3=24 · 중앙 C 5×3=15 · 중앙 B 5×2=10 · 우측 D 6×2=12)을 그림 속 랙 네 모서리에
  원근 변환(homography)으로 1:1 매핑한다. 후면 E구역 3칸은 완전 제거.
  구역 버튼(입구 정면 / 좌측 A열 / 중앙 B·C열 / 우측 D열)을 누르면 카드 목록이 아니라 지도 자체가
  그 구역으로 확대(scale·translate)되고, 색은 대시보드 '자세히보기' 파스텔(크림·화이트 유리 +
  따뜻한 골드 하이라이트)로 통일한다(상태 점 색만 범례 색 유지).
파일 이름·주소(JISU/warehouse-3d.html)는 모달·iframe·링크 호환을 위해 그대로다.

운영 Firebase·푸시·CDN 에 접속하지 않는다(파일만 읽는다).
실제 렌더·조작 검증은 격리 Chromium(work/whqa/*.py)으로 한다.

    python3 -m unittest tests.warehouse_2d_20261216_test -v
"""
import os, re, unittest

BASE = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
JISU = os.path.join(BASE, 'JISU')
WH = os.path.join(JISU, 'warehouse-3d.html')
INDEX = os.path.join(JISU, 'index.html')
SW = os.path.join(JISU, 'sw.js')
MAP = os.path.join(JISU, 'assets', 'warehouse-hextech-map.webp')


def read(p):
    with open(p, encoding='utf-8') as f:
        return f.read()


class Warehouse2D(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.html = read(WH)
        cls.index = read(INDEX)
        cls.sw = read(SW)

    # ── 1. 3D 제거 · 그림 위 2D 지도 ─────────────────────────────────────
    def test_01_no_three_no_canvas_no_splash(self):
        html = self.html
        # Three.js 로딩·WebGL 캔버스·회전 카메라·스플래시 로딩이 모두 사라졌다
        for gone in ('vendor/three.min.js', 'cdnjs.cloudflare.com/ajax/libs/three.js',
                     'new THREE.', '<canvas id="gl"', 'WebGLRenderer', 'requestAnimationFrame(function frame',
                     'PerspectiveCamera', 'id="splash"', '3D 창고를 만드는 중', '<canvas'):
            self.assertNotIn(gone, html, gone + ' — 2D 개편에서 제거되어야 한다')
        # 3D 시절 파일은 지우지 않고 그대로 둔다(다른 참조 영향 없음)
        self.assertTrue(os.path.isfile(os.path.join(JISU, 'vendor', 'three.min.js')),
                        'vendor/three.min.js 는 미사용으로 남겨 둔다')
        # 2D 지도 = 그림 한 장 + 그 위 칸 오버레이 + 원근 변환 밖의 칸번호
        for need in ('id="mapFrame"', 'id="mapImg"', 'id="mapInner"', 'id="mapLabels"',
                     "assets/warehouse-hextech-map.webp", 'buildMap()', 'layoutZones()', 'squareToQuad('):
            self.assertIn(need, html, need)
        # 카드 그리드(구역 확대 목록)는 2026-12-16 저녁 지시로 지도 확대가 대신한다
        for gone in ('id="board"', 'id="zoomWrap"', 'function buildBoard()', 'function buildZone('):
            self.assertNotIn(gone, html, gone + ' — 지도 확대 개편에서 제거')
        self.assertTrue(os.path.isfile(MAP), '창고 지도 그림(assets/warehouse-hextech-map.webp)')
        with open(MAP, 'rb') as f:
            head = f.read(16)
        self.assertEqual(head[8:12], b'WEBP', '지도 자산은 WebP')

    def test_02_entrance_front_plan(self):
        """위 = 뒷벽, 가운데 좌→우 = A · C · B · D, 아래 = 입구(출입구). 후면 E구역은 없다."""
        html = self.html
        self.assertIn('입구 · 출입구 정면', html)
        # 입구 정면 기준 좌·중앙·우 배치 순서(A → C → B → D)
        layout = re.search(r'var ZONE_LAYOUT = \[(.*?)\n  \];', html, re.S).group(1)
        order = re.findall(r"k: '([A-E])'", layout)
        self.assertEqual(order, ['A', 'C', 'B', 'D'], '좌측 A열 → 중앙 C·B열 → 우측 D열 순서')
        # 지도 위 구역 배지 5종(구역 4 + 입구) — 후면 E구역 배지는 사라졌다
        for badge in ('좌측 A열(24)', '중앙 C열(15)', '중앙 B열(10)', '우측 D열(12)', '입구 · 출입구 정면'):
            self.assertIn(badge, html, badge)
        self.assertNotIn("k: 'E', title: '후면 E구역'", html, '후면 E구역은 완전히 제거되어야 한다')
        self.assertNotIn('ZONE_E', html, '후면 E구역 정의는 없다')

    def test_03_view_tabs_and_default_all(self):
        html = self.html
        # 네 개 버튼 — 첫 버튼이 `입구 정면`(전체)이고 기본 활성
        self.assertIn('<button type="button" data-view="all" class="is-on" role="tab" aria-selected="true">입구 정면', html)
        for v, label in (('A', '좌측 A열'), ('BC', '중앙 B·C열'), ('D', '우측 D열')):
            self.assertIn('data-view="%s"' % v, html, v)
            self.assertIn(label, html, label)
        self.assertNotIn('data-view="E"', html, '후면 E구역 버튼은 없다')
        self.assertIn("var VIEWS = ['all', 'A', 'BC', 'D'];", html)
        # 시작 화면은 항상 입구 정면(전체) — 부팅 때 setView('all')
        self.assertIn("setView('all');", html)
        self.assertRegex(html, r"buildMap\(\);\s*\n\s*buildFront\(\);\s*\n\s*renderCells\(\);")
        # 칸 클릭 → 편집 패널, 구역 버튼 → 보기 전환
        self.assertIn("el.addEventListener('click', function () { selectBay(id); });", html)
        self.assertIn("b.addEventListener('click', function () { setView(this.getAttribute('data-view')); });", html)

    def test_03b_zone_view_front_elevation(self):
        """구역 버튼 = 그림 확대가 아니라 그 열의 면만 화면 정면(직사각형 2D 선반 입면도)으로 펼친다.

        2026-12-16 밤 수뽕 님 지시
          "각각 버튼누르면 a 누르면 화면에 a 면만 정면에서 보이게 b·c, d 모두 마찬가지 화면 정면으로 보이게"
        """
        html = self.html
        # 정면 입면도 판·랙·칸 생성
        for need in ('id="frontWrap"', 'id="frontBoard"', 'id="mapWrap"',
                     'var FRONT_LAYOUT = (function () {', 'function buildFront() {',
                     'function makeFrontCell(id) {', 'function buildRackFrame(rack, bays, levels, withLevels) {',
                     'var frontCellEl = {};', 'frontCellEl[id] = el;'):
            self.assertIn(need, html, need)
        # 구역별 판 — A / 중앙(C면 + B면) / D
        for k in ('A', 'BC', 'D'):
            self.assertIn('data-board="%s"' % k, html, k)
        self.assertIn("{ k: 'A', racks: [z('A')] },", html)
        self.assertIn("{ k: 'BC', racks: [z('C'), z('B')] },", html)
        self.assertIn("{ k: 'D', racks: [z('D')] }]", html)
        # 지도 ↔ 정면 입면도 교체(둘 다 flex 라 hidden 규칙을 따로 둔다)
        self.assertIn("$('mapWrap').hidden = !all;", html)
        self.assertIn("$('frontWrap').hidden = all;", html)
        self.assertIn('#mapWrap[hidden]{display:none;}', html)
        self.assertIn('#frontWrap[hidden]{display:none;}', html)
        self.assertIn('.fbBoard[hidden]{display:none;}', html)
        # 그림 확대(scale·translate) 기구는 걷어냈다 — 비스듬·잘림의 원인
        for gone in ('function applyZoom()', 'ZOOM_BOOST', '--zsf', '#mapInner.zoom-', "zoom-' + v",
                     '#stage:not([data-view="all"]) #mapFrame'):
            self.assertNotIn(gone, html, gone + ' — 정면 입면도 개편에서 제거')
        # 칸마다 번호·상태 점·품목·수량·사진 썸네일
        for part in ('class="f-id"', 'class="f-dot"', 'class="f-nm"', 'class="f-qty"',
                     'class="f-thumb"', 'class="f-cam"', 'class="f-memo"'):
            self.assertIn(part, html, part)
        self.assertIn("fEl.querySelector('.f-id').textContent = shortId(id);", html)
        self.assertIn("fEl.querySelector('.f-nm').textContent = empty ? '빈칸' : (b.item || '—');", html)
        # 선반 프레임 = 파란 기둥 + 주황 빔, 층 표시는 맨 윗줄이 가장 높은 층
        self.assertIn('.fbPost{position:absolute;top:0;bottom:0;', html)
        self.assertIn('#4576be', html)
        self.assertIn('.fbBeam{position:absolute;left:0;right:0;', html)
        self.assertIn('#e0913f', html)
        self.assertIn('for (var lv = z.levels; lv >= 1; lv--) {', html)
        self.assertIn("tag.textContent = lv + '층';", html)
        # 화면에 꽉 차게 — 칸 비율(폭:높이 = 1:1.6)을 JS 가 잡고 CSS 가 그대로 쓴다
        self.assertIn("rack.style.setProperty('--fb-ar', (z.bays / (z.levels * 1.6)).toFixed(4));", html)
        self.assertIn('aspect-ratio:var(--fb-ar,2)', html)
        # 중앙은 C면 3단·B면 2단을 바닥선 맞춰 나란히 (폰은 세로로 쌓는다)
        self.assertIn('.fbRow{display:flex;gap:24px;align-items:flex-end;', html)
        self.assertIn('.fbRow{flex-direction:column;align-items:stretch;height:100%;gap:30px;}', html)
        # 창고는 실내 — 정면 입면도에도 날씨 연출 없음
        self.assertNotIn('data-weather', html)
        self.assertEqual(html[html.index('<div id="frontWrap"'):html.index('<div id="legend">')].count('<canvas'), 0)

    def test_03c_map_fit_16_9_no_crop(self):
        """16:9 한 판이 가로·세로 어느 쪽에도 잘리지 않게 폭을 줄여 맞춘다(모바일 좌우 잘림 방지)"""
        html = self.html
        self.assertIn('function fitMap() {', html)
        self.assertIn("var w = Math.min(aw, ah * 16 / 9);", html)
        self.assertIn("frame.style.width = Math.max(1, Math.floor(w)) + 'px';", html)
        self.assertIn('window.addEventListener(\'resize\', function () {', html)
        self.assertIn('resizeTimer = setTimeout(function () { fitMap(); layoutZones(); }, 90);', html)
        # 좌우로 넘치는 값이 생기지 않도록 문서/앱 폭을 100%로 고정
        self.assertIn('html,body{width:100%;max-width:100%;', html)
        self.assertIn('#app{display:flex;flex-direction:column;width:100%;max-width:100%;', html)
        # 모바일은 지도가 폭 100%로 위에 붙고, 좌우 테두리·여백 없이 16:9 유지
        self.assertRegex(html, r'@media \(max-width:900px\)\{[\s\S]*?#mapWrap\{flex:0 0 auto;padding:0;')
        self.assertIn('#mapFrame{width:100%;border-radius:0;border-left:0;border-right:0;', html)

    # ── 2. 구역·칸 배치 ──────────────────────────────────────────────────
    def test_04_cell_matrix_61(self):
        """A열 8×3=24 · C열 5×3=15 · B열 5×2=10 · D열 6×2=12 = 61칸 (후면 E구역 3칸 제거)"""
        html = self.html
        def count(prefix, cols, levels):
            return sum(1 for c in range(1, cols + 1) for l in range(1, levels + 1)
                       if "'%s-%d-%d'" % (prefix, c, l) in html)
        self.assertEqual(count('A', 8, 3), 24, 'A열 8베이×3단')
        self.assertEqual(count('B', 5, 2), 10, 'B열 5베이×2단')
        self.assertEqual(count('C', 5, 3), 15, 'C열 5베이×3단')
        self.assertEqual(count('D', 6, 2), 12, 'D열 6베이×2단')
        # 옛 E구역 칸은 기본 적재표·칸 목록에 없다(옛 서명 대조표에만 흔적을 남긴다)
        seed = re.search(r'var SEED = \[(.*?)\n  \];', html, re.S).group(1)
        self.assertNotIn("['E-", seed, '기본 적재표에 E구역 칸이 남았다')
        self.assertNotIn("pushCell('E'", html)
        self.assertNotIn("z.k === 'E'", html)
        self.assertNotIn("'A-9-1'", html)
        self.assertNotIn("'B-6-1'", html)
        self.assertNotIn("'C-6-1'", html)
        self.assertNotIn("'D-7-1'", html)
        self.assertEqual(24 + 10 + 15 + 12, 61)
        # 지도 칸은 같은 칸 목록에서 생성된다
        self.assertIn('var cells = [];              /* [{id, zone, bay, level}] — 61칸 */', html)
        self.assertIn('function pushCell(zone, bay, level) {', html)
        self.assertIn('좌측 A열 8×3 · 중앙 C열 5×3 · 중앙 B열 5×2 · 우측 D열 6×2 — 총 61칸', html)
        for spec in ('8베이 × 3단', '5베이 × 2단', '5베이 × 3단', '6베이 × 2단'):
            self.assertIn(spec, html, spec)
        # 옛 저장값·RTDB 에 E구역이 남아 있어도 무시한다(오류 없이)
        self.assertIn('function isKnownId(id) { return !!SEED_BY_ID[id]; }', html)
        self.assertIn('if (!b || !b.id || !isKnownId(b.id)) return;', html)

    def test_04b_map_geo_perspective_overlay(self):
        """지도 위 61칸 오버레이 = 그림 속 랙 네 모서리(원근 변환)와 칸번호 좌표"""
        html = self.html
        geo = re.search(r'var MAP_GEO = \{(.*?)\n  \};', html, re.S).group(1)
        for k in ('A', 'C', 'B', 'D'):
            self.assertIn("%s: {" % k, geo, k)
        self.assertEqual(len(re.findall(r'(?:A|C|B|D): \{ cx:', geo)), 4)
        # 구역마다 네 모서리(q)가 있고, A·D 는 벽면 랙을 따라가도록 기울어진다
        for k in ('A', 'C', 'B', 'D'):
            block = re.search(r"%s: \{.*?q: \[\[(.*?)\]\] \}" % k, geo, re.S)
            self.assertIsNotNone(block, k + ' q 좌표')
            pts = re.findall(r'\[([\d.]+), ([\d.]+)\]', '[' + block.group(1) + ']')
            self.assertEqual(len(pts), 4, k + ' 네 모서리')
        self.assertIn('q: [[26.5, 12.5], [5.5, 50.0], [4.2, 92.0], [24.5, 42.0]]', geo)   # 좌측 A열
        self.assertIn('q: [[50.3, 14.0], [50.6, 88.0], [41.6, 88.0], [41.4, 14.0]]', geo)  # 중앙 C열
        self.assertIn('q: [[58.6, 12.0], [58.8, 86.0], [50.6, 86.0], [50.4, 12.0]]', geo)  # 중앙 B열
        self.assertIn('q: [[74.8, 14.5], [94.0, 47.0], [94.5, 92.0], [75.0, 57.0]]', geo)  # 우측 D열
        # 원근 변환 = matrix3d, 칸번호는 변환 밖(#mapLabels)에서 칸 중심에
        self.assertIn('function squareToQuad(q, W, H) {', html)
        self.assertIn("sec.style.transform = 'matrix3d(' + [", html)
        self.assertIn('h.a11 / W, h.a12 / W, 0, h.a13 / W,', html)
        self.assertIn("sp.style.left = (p.x / W * 100).toFixed(3) + '%';", html)
        self.assertIn('.mapZone.mz-A{flex-direction:row;}', html)
        self.assertIn('.mapZone.mz-A .mbay{flex-direction:column;}', html)
        # A열만 세로(단)가 세로로 쌓이고 나머지는 랙 길이축이 화면 세로다
        self.assertIn('.mapZone .mbay{flex:1 1 0;min-height:0;min-width:0;display:flex;flex-direction:row;gap:1px;}', html)

    def test_05_status_colors_and_cell_contents(self):
        """상태 5색 범례 + 칸마다 상태색·사진 아이콘·칸번호(라벨 레이어)"""
        html = self.html
        for k, c in (('normal', '#38bdf8'), ('ship', '#a855f7'), ('quality', '#f59e0b'),
                     ('urgent', '#ef4444'), ('empty', '#64748b')):
            self.assertIn("%s:" % k, html)
            self.assertIn(c, html, k + ' 색')
        for label in ('정상', '출하예정', '품질대기', '긴급', '빈칸'):
            self.assertIn(label, html, label)
        shapes = re.search(r'var SHAPES = \[(.*?)\];', html, re.S).group(1)
        self.assertEqual(shapes.count("['"), 11, '적재 형태 11종')
        for part in ('class="c-id"', 'class="c-dot"', 'class="c-item"', 'class="c-qty"', 'class="c-cam"'):
            self.assertIn(part, html, part)
        self.assertIn("function shortId(id) { return String(id).replace(/-/g, ''); }", html)
        self.assertIn("var qtyTxt = (!empty && b.qty) ? (b.qty + ' ' + (b.unit || '')) : '';", html)
        # 지도 위 칸은 상태 색 띠·점만, 번호는 라벨 레이어
        self.assertIn('.map-cell .c-id{display:none;}', html)
        self.assertIn('.clabel{position:absolute;transform:translate(-50%,-50%);', html)

    # ── 2b. 대시보드 '자세히보기' 파스텔 톤으로 통일 (2026-12-16 저녁 지시) ──
    def test_05d_pastel_detail_palette(self):
        """자세히보기 카드와 같은 크림·화이트 유리 + 따뜻한 골드 (혼자 시퍼런 네이비/형광파랑 금지)"""
        html = self.html
        # 크림·라떼 종이 톤 + 골드 하이라이트
        for c in ('--paper-top:#faf7e6;', '--paper-bot:#f6f4ec;', '--card:#fffdf7;',
                  '--ink:#1f1f1d;', '--sub:#74726b;', '--gold:#b8912f;', '--gold-soft:#f3e3b8;',
                  '--glow:rgba(245,178,60,.55);'):
            self.assertIn(c, html, c)
        # 선택 불빛 = 따뜻한 골드/앰버
        self.assertIn('.cell.is-sel{border-color:#f6d98a;', html)
        self.assertIn('box-shadow:0 0 0 2px rgba(246,217,138,.92), 0 0 18px rgba(245,170,40,.78)', html)
        self.assertIn('#viewTabs button.is-on{background:linear-gradient(180deg,var(--gold-top) 0%,var(--gold-bot) 100%);', html)
        self.assertIn('.zbadge{position:absolute;transform:translate(-50%,-50%);padding:2px 8px;border-radius:999px;', html)
        # 시퍼런 네이비·형광파랑 판때기 색은 남기지 않는다
        for gone in ('--gold:#c8aa6e;', '--cyan2:#4de8ff;', '--cyan:#0ac8b9;',
                     '#070c16', '#0c1524', '#111d33', 'rgba(10,200,255,', 'translate(-50%,-50%) rotate('):
            self.assertNotIn(gone, html, gone + ' — 자세히보기 톤으로 통일하며 걷어낸 색')

    # ── 3. 실내 창고 — 비·눈·날씨 연출 0 ─────────────────────────────────
    def test_05b_no_weather_layers(self):
        """비·눈 캔버스·대기 비네팅·번개·비 오는 날 조명·날씨 필터가 하나도 남지 않는다"""
        html = self.html
        self.assertIn('#mapImg{position:absolute;inset:0;width:100%;height:100%;object-fit:cover;', html)
        self.assertIn('z-index:1;}', html)
        self.assertIn('.mapZone{position:absolute;left:0;top:0;width:100%;height:100%;display:flex;flex-direction:column;gap:1px;', html)
        self.assertIn('#mapBadges{position:absolute;inset:0;pointer-events:none;z-index:22;}', html)
        for gone in ('weather-fx', 'atmo-overlay', 'lightning-flash', 'rain-tint-overlay',
                     'rain-lighting-overlay', 'rl-lamp', 'rl-win', 'rl-pool', 'rl-gate', 'rl-door',
                     'rl-warm', 'rl-band', 'rl-amb', 'rl-core', 'rl-hall', 'rlLampBreathe',
                     'data-weather="rain"', 'data-weather="snow"', 'data-weather="clear"',
                     'id="whAtmo"', 'id="whRainTint"', 'id="whRainLight"', 'id="whFlash"', 'id="whWx"',
                     '<canvas', 'filter:brightness(.92)', 'filter:brightness(1.06)'):
            self.assertNotIn(gone, html, gone + ' — 실내 창고에서 걷어내야 한다')
        self.assertIn('<section id="stage" data-view="all">', html)
        self.assertNotIn('data-weather', html)
        # 지도 안에는 사진·칸번호 겹만 남는다
        frame = html[html.index('<div id="mapFrame"'):html.index('<div id="hoverTip">')]
        for el in ('id="mapImg"', 'id="mapInner"', 'id="mapLabels"', 'id="mapBadges"'):
            self.assertIn(el, frame, el)
        self.assertEqual(frame.count('<canvas'), 0)
        self.assertIn('실내 창고라 날씨 레이어(비·눈·번개)를 두지 않는다', html)

    def test_05c_weather_engine_removed(self):
        """빗줄기/눈 엔진·번개·met.no 조회·부모 지도 날씨 브리지가 자식·부모 양쪽에서 사라졌다"""
        html, idx = self.html, self.index
        for gone in ('applyWeather', 'weatherNow', 'wxDrawRain', 'wxDrawSnow', 'wxBuild',
                     'wxFrame', 'wxStart', 'wxStop', 'wxSize', 'WXP', 'WEATHER =',
                     'fetchWeatherSelf', 'stateOfMet', 'api.met.no',
                     "'jisu-warehouse-weather'", '?weather=', 'prefers-reduced-motion'):
            self.assertNotIn(gone, html, gone + ' (자식)')
        self.assertNotIn("'JISU_WAREHOUSE_3D_WEATHER'", html)
        self.assertNotIn('weather:', html)
        self.assertIn('mapGeo: function () { return MAP_GEO; },', html)
        self.assertIn("readonly: kiosk() });", idx)
        for gone in ('weatherNow', "'JISU_WAREHOUSE_3D_WEATHER'"):
            self.assertNotIn(gone, idx, gone + ' (부모)')
        # 캐시에 남은 옛 창고 뷰어가 열리지 않게 iframe 꼬리표를 올렸다
        m = re.search(r"return '\./warehouse-3d\.html\?v=(\d{12})'", idx)
        self.assertIsNotNone(m)
        self.assertNotIn(m.group(1), ('202612161845', '202612161930'),
                         '옛 판의 꼬리표가 그대로다')

    # ── 4. 사진·저장·동기화 ──────────────────────────────────────────────
    def test_06_photo_pipeline(self):
        html = self.html
        self.assertIn('PHOTO_MAX = 800', html)
        self.assertIn('PHOTO_Q = 0.78', html)
        self.assertIn('PHOTO_PER_BAY = 2', html)
        self.assertIn('capture="environment"', html)
        self.assertIn("toDataURL('image/jpeg', PHOTO_Q)", html)
        self.assertIn('📷 촬영', html)
        self.assertIn('🖼️ 첨부', html)
        self.assertIn('lbImg', html)
        self.assertIn('SYNC_BUDGET', html)

    def test_07_bridge_contract(self):
        for t in ('JISU_WAREHOUSE_3D_READY', 'JISU_WAREHOUSE_3D_INIT',
                  'JISU_WAREHOUSE_3D_SYNC', 'JISU_WAREHOUSE_3D_SAVE',
                  'JISU_CLOSE_WAREHOUSE_3D'):
            self.assertIn(t, self.html, t + ' (자식)')
            self.assertIn(t, self.index, t + ' (부모 브리지)')
        self.assertIn('state/jisu-warehouse-3d-v1', self.html)
        self.assertIn('state/jisu-warehouse-3d-v1', self.index)
        self.assertIn('posco_m_warehouse_3d_bays_v3', self.html)
        self.assertRegex(self.index, r"return \{ v: json, t: nowStamp\(\), by: userName\(\) \}")
        self.assertIn('if (t > rev) return;', self.index)
        self.assertIn("if (d.type === 'JISU_WAREHOUSE_3D_INIT')", self.html)
        self.assertIn("if (applied) { renderCells(); renderList(); renderStats(); if (state.selected) selectBay(state.selected); }", self.html)
        self.assertIn('if (applyServer(d.data, d.rev || 0)) {', self.html)

    def test_08_index_patch(self):
        idx = self.index
        self.assertIn('#mapStage .bldg-badge[data-bldg="W"]', idx)
        self.assertRegex(idx, r'\[data-bldg="W"\]\{\s*pointer-events:auto !important;')
        self.assertIn('@media (hover:hover) and (pointer:fine)', idx)
        self.assertIn('@media (hover:none)', idx)
        self.assertIn('#hdrSearchPanel, #jisuWarehouse3dModal', idx)
        self.assertIn("'#perfModal','#jisuWarehouse3dModal'", idx)
        # 캐시된 옛 파일이 열리지 않게 빌드 태그(?v=12자리)를 붙인다
        m = re.search(r"return '\./warehouse-3d\.html\?v=(\d{12})' \+ \(kiosk\(\) \? '&kiosk=1' : ''\);", idx)
        self.assertIsNotNone(m, 'warehouse-3d.html?v= 빌드 태그')
        self.assertNotEqual(m.group(1), '202612161040', '2026-12-16 2D 개편 전 태그를 그대로 쓰면 옛 3D 가 캐시에서 열린다')
        self.assertIn("frame.setAttribute('src', 'about:blank')", idx)
        self.assertIn('kiosk: kiosk(), readonly: kiosk()', idx)
        self.assertIn('window.jisuWarehouse3d = { open: open, close: close, isOpen: isOpen };', idx)
        self.assertIn('#jisuWarehouse3dModal{padding:0; border-radius:0;}', idx)
        # 사용자에게 보이는 문구도 3D → 배치도
        self.assertIn('창고 배치도 (입구 정면 2D · 칸별 수정 · 현장 사진)', idx)
        self.assertIn("badge.setAttribute('aria-label', '창고 배치도 열기');", idx)
        self.assertIn('title="창고 배치도 뷰어"', idx)
        self.assertNotIn('창고 3D 디지털 트윈 (360° 회전', idx)
        self.assertNotIn('title="창고 3D 뷰어"', idx)

    def test_09_kiosk_readonly(self):
        html = self.html
        self.assertIn("var IS_KIOSK = /(?:^|[?&])kiosk=1(?:&|$)/.test(location.search)", html)
        self.assertIn('if (d.kiosk) { READONLY = true; }', html)
        self.assertIn("if (READONLY) { toast('읽기 전용 모드에서는 초기화할 수 없습니다.'); return; }", html)
        self.assertIn("if (READONLY || !state.selected) return;", html)
        self.assertIn("if (READONLY || !EMBEDDED) return;", html)    # 읽기 전용은 부모에게 저장도 안 한다

    # ── 5. 안전 / 무접촉 ─────────────────────────────────────────────────
    def test_10_no_push_no_ops_write(self):
        for bad in ('/api/push', 'ntfy.sh', 'databaseURL', 'initializeApp', 'firebase.database', '.ref('):
            self.assertNotIn(bad, self.html, bad + ' — 뷰어가 직접 호출하면 안 된다')
        self.assertNotIn('fetch(', self.html, '창고 뷰어가 바깥 요청을 하면 안 된다')

    def test_11_service_worker_no_interference(self):
        self.assertNotIn("addEventListener('fetch'", self.sw)
        self.assertNotIn('"fetch"', self.sw)
        self.assertIn('jisu-sw', self.sw)

    def test_12_build_tag_present(self):
        build = re.search(r'<meta name="jisu-build" content="(\d{12})">', self.index).group(1)
        self.assertRegex(self.sw, 'jisu-sw ' + build)
        lg = read(os.path.join(JISU, 'login-gate.js'))
        self.assertIn(build, lg)
        self.assertGreaterEqual(self.index.count(build), 15)

    # ── 6. 실사 사진 기준 기본 적재표(61칸) · 마이그레이션 ────────────────
    def test_13_photo_based_seed(self):
        seed = re.search(r'var SEED = \[(.*?)\n  \];', self.html, re.S).group(1)
        rows = re.findall(r"\['([A-E]-\d+(?:-\d)?)', '([^']*)', '(\w+)'", seed)
        self.assertEqual(len(rows), 61, '기본 적재표 61칸')
        by_id = {r[0]: (r[1], r[2]) for r in rows}
        self.assertEqual(by_id['A-1-3'], ('목재 상자', 'carton'))
        self.assertEqual(by_id['A-8-3'], ('목재 상자', 'carton'))
        self.assertEqual(by_id['B-5-1'], ('POWER STRETCH 박스', 'carton'))
        self.assertEqual(by_id['C-1-3'], ('검정 플라스틱 파렛트 고단', 'pallet'))
        self.assertEqual(by_id['C-4-3'], ('', 'carton'))
        self.assertEqual(by_id['D-6-2'], ('노란 스트랩 코일', 'coil'))
        self.assertEqual(by_id['D-6-1'], ('은색 랩핑 자재', 'mixed'))
        self.assertNotIn('E-1', by_id, '후면 E구역 기본값은 제거')

    def test_14_seed_migration(self):
        html = self.html
        self.assertIn('function migrateSeed(', html)
        self.assertIn('var SEED_REV = 4;', html)
        self.assertIn('var LEGACY_SIG_BY_ID = {};', html)
        self.assertIn('var legacy = b && LEGACY_SIG_BY_ID[b.id];', html)
        self.assertIn('if (cur !== legacy) return;', html)
        self.assertIn('DATA.seededRev = SEED_REV;', html)
        legacy = re.search(r'var LEGACY_SEED_SIG = \[(.*?)\n  \];', html, re.S).group(1)
        self.assertEqual(legacy.count("'"), 102, '옛 기본값 서명 51개')


if __name__ == '__main__':
    unittest.main()
