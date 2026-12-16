# -*- coding: utf-8 -*-
"""창고 배치도(JISU/warehouse-3d.html) 정적 검사 — 2026-12-16 롤(마법공학) 스타일 2D 창고 지도

2026-12-16 수뽕 님 지시
  "지수대시보드 창고버튼 누른후 나오는 3D 2D로 바궈주고 시작시 입구정면으로시작하게 해줘"
  "아니 전체 2D 로 상단에 보여줘야 쉽게 알고 찾디"
  "창고 2D 지도처럼 롤스타일로 만들어줘"  · "칸수는 똑같이 맞춰야되"
  "비올때 이미지 만큼 디테일하게 … 똑같이 해주면 되는데" · "비올때 말이야"
→ Three.js 없이, 대시보드 메인 지도(마법공학 1안)와 같은 롤 스타일 창고 일러스트
  (assets/warehouse-hextech-map.webp) 위에 64칸을 1:1 매핑한 2D 지도를 상단 16:9 한 판으로 그리고,
  비 오는 날에는 메인 지도와 같은 층 구조(대기 비네팅 → 따뜻한 조명 → 빗줄기 캔버스 → 번개)로 켠다.
파일 이름·주소(JISU/warehouse-3d.html)는 모달·iframe·링크 호환을 위해 그대로다.

운영 Firebase·푸시·CDN 에 접속하지 않는다(파일만 읽는다).
실제 렌더·조작 검증은 격리 Chromium(work/whhex_qa.py)으로 한다.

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

    # ── 1. 3D 제거 · 롤 스타일 2D 지도 ─────────────────────────────────
    def test_01_no_three_no_canvas_no_splash(self):
        html = self.html
        # Three.js 로딩·WebGL 캔버스·회전 카메라·스플래시 로딩이 모두 사라졌다
        for gone in ('vendor/three.min.js', 'cdnjs.cloudflare.com/ajax/libs/three.js',
                     'new THREE.', '<canvas id="gl"', 'WebGLRenderer', 'requestAnimationFrame(function frame',
                     'PerspectiveCamera', 'id="splash"', '3D 창고를 만드는 중'):
            self.assertNotIn(gone, html, gone + ' — 2D 개편에서 제거되어야 한다')
        # 3D 시절 파일은 지우지 않고 그대로 둔다(다른 참조 영향 없음)
        self.assertTrue(os.path.isfile(os.path.join(JISU, 'vendor', 'three.min.js')),
                        'vendor/three.min.js 는 미사용으로 남겨 둔다')
        # 2D 지도 = 일러스트 한 장 + 그 위 칸 오버레이
        for need in ('id="mapFrame"', 'id="mapImg"', 'id="board"', 'id="zoomWrap"',
                     "assets/warehouse-hextech-map.webp", 'buildMap()', 'buildBoard()', 'buildZone('):
            self.assertIn(need, html, need)
        self.assertTrue(os.path.isfile(MAP), '창고 롤 스타일 지도 일러스트(assets/warehouse-hextech-map.webp)')
        with open(MAP, 'rb') as f:
            head = f.read(16)
        self.assertEqual(head[8:12], b'WEBP', '지도 자산은 WebP')

    def test_02_entrance_front_plan(self):
        """위 = 후면 E구역, 가운데 좌→우 = A · C · B · D, 아래 = 입구(출입구)"""
        html = self.html
        self.assertIn('후면 E구역', html)
        self.assertIn('입구 · 출입구', html)
        # 입구 정면 기준 좌·중앙·우 배치 순서(A → C → B → D)
        layout = re.search(r'var ZONE_LAYOUT = \[(.*?)\n  \];', html, re.S).group(1)
        order = re.findall(r"k: '([A-E])'", layout)
        self.assertEqual(order, ['A', 'C', 'B', 'D'], '좌측 A열 → 중앙 C·B열 → 우측 D열 순서')
        self.assertIn("{ k: 'E', title: '후면 E구역'", html)
        # 지도 위 구역 머리말 배지 6종(구역 5 + 입구)
        for badge in ('후면 E구역(3)', '좌측 A열(24)', '중앙 C열(15)', '중앙 B열(10)', '우측 D열(12)', '입구 · 출입구 정면'):
            self.assertIn(badge, html, badge)

    def test_03_view_tabs_and_default_all(self):
        html = self.html
        # 다섯 구역 버튼 — 첫 버튼이 `입구 정면`(전체)이고 기본 활성
        self.assertIn('<button type="button" data-view="all" class="is-on" role="tab" aria-selected="true">입구 정면', html)
        for v, label in (('A', '좌측 A열'), ('BC', '중앙 B·C열'), ('D', '우측 D열'), ('E', '후면 E구역')):
            self.assertIn('data-view="%s"' % v, html, v)
            self.assertIn(label, html, label)
        self.assertIn("var VIEWS = ['all', 'A', 'BC', 'D', 'E'];", html)
        # 시작 화면은 항상 입구 정면(전체) — 부팅 때 setView('all')
        self.assertIn("setView('all');", html)
        self.assertRegex(html, r"buildMap\(\);\s*\n\s*buildBoard\(\);\s*\n\s*renderCells\(\);")
        # 구역 확대 보기는 나머지 구역을 감춘다
        for sel in ('#board.view-A .zone:not(.z-A)', '#board.view-BC .zone:not(.z-B):not(.z-C)',
                    '#board.view-D .zone:not(.z-D)', '#board.view-E .zone:not(.z-E)'):
            self.assertIn(sel, html, sel)
        # 전체 보기 = 16:9 지도 한 판, 구역 보기 = 카드 그리드
        self.assertIn("#stage[data-view=\"all\"] #zoomWrap{display:none;}", html)
        self.assertIn("#stage:not([data-view=\"all\"]) #mapWrap{display:none;}", html)
        self.assertIn('aspect-ratio:16/9', html)
        # 칸 클릭 → 편집 패널, 구역 버튼 → 보기 전환
        self.assertIn("el.addEventListener('click', function () { selectBay(id); });", html)
        self.assertIn("b.addEventListener('click', function () { setView(this.getAttribute('data-view')); });", html)

    def test_03b_map_fit_16_9_no_crop(self):
        """16:9 한 판이 가로·세로 어느 쪽에도 잘리지 않게 폭을 줄여 맞춘다(모바일 좌우 잘림 방지)"""
        html = self.html
        self.assertIn('function fitMap() {', html)
        self.assertIn("var w = Math.min(aw, ah * 16 / 9);", html)
        self.assertIn("frame.style.width = Math.max(1, Math.floor(w)) + 'px';", html)
        self.assertIn("window.addEventListener('resize', function () { hideTip(); if (state.view === 'all') fitMap(); wxSize(); });", html)
        # 좌우로 넘치는 값이 생기지 않도록 문서/앱 폭을 100%로 고정
        self.assertIn('html,body{width:100%;max-width:100%;', html)
        self.assertIn('#app{display:flex;flex-direction:column;width:100%;max-width:100%;', html)
        # 모바일은 지도가 폭 100%로 위에 붙고, 좌우 테두리·여백 없이 16:9 유지
        self.assertRegex(html, r'@media \(max-width:900px\)\{[\s\S]*?#mapWrap\{flex:0 0 auto;padding:0;')
        self.assertIn('#mapFrame{width:100%;border-radius:0;border-left:0;border-right:0;', html)

    # ── 2. 구역·칸 배치 ──────────────────────────────────────────────────
    def test_04_cell_matrix_64(self):
        """A열 8×3 · B열 5×2 · C열 5×3 · D열 6×2 · E구역 3 = 64칸 (2026-12-15 칸수 개편 그대로)"""
        html = self.html
        def count(prefix, cols, levels):
            return sum(1 for c in range(1, cols + 1) for l in range(1, levels + 1)
                       if "'%s-%d-%d'" % (prefix, c, l) in html)
        self.assertEqual(count('A', 8, 3), 24, 'A열 8베이×3단')
        self.assertEqual(count('B', 5, 2), 10, 'B열 5베이×2단')
        self.assertEqual(count('C', 5, 3), 15, 'C열 5베이×3단')
        self.assertEqual(count('D', 6, 2), 12, 'D열 6베이×2단')
        for i in (1, 2, 3):
            self.assertIn("'E-%d'" % i, html)
        self.assertNotIn("'A-9-1'", html)
        self.assertNotIn("'B-6-1'", html)
        self.assertNotIn("'C-6-1'", html)
        self.assertNotIn("'D-7-1'", html)
        self.assertEqual(24 + 10 + 15 + 12 + 3, 64)
        # 지도·카드 모두 같은 칸 목록에서 생성된다(칸이 두 곳에 중복 정의되지 않음)
        self.assertIn('var cells = [];              /* [{id, zone, bay, level}] — 64칸 */', html)
        self.assertIn('function pushCell(zone, bay, level) {', html)
        bays = re.search(r"bays: (\d), levels: (\d)", html)
        self.assertIsNotNone(bays)
        self.assertIn('좌측 A열 8×3 · 중앙 C열 5×3 · 중앙 B열 5×2 · 우측 D열 6×2 · 후면 E구역 3', html)
        for spec in ('8베이 × 3단', '5베이 × 2단', '5베이 × 3단', '6베이 × 2단'):
            self.assertIn(spec, html, spec)

    def test_04b_map_geo_overlay(self):
        """지도 위 64칸 오버레이 좌표(구역별 중심·폭·회전)와 E구역 3칸 사각형"""
        html = self.html
        geo = re.search(r'var MAP_GEO = \{(.*?)\n  \};', html, re.S).group(1)
        for k in ('A', 'C', 'B', 'D'):
            self.assertIn("%s: {" % k, geo, k)
        self.assertEqual(len(re.findall(r'(?:A|C|B|D): \{ cx:', geo)), 4)
        self.assertIn('rot: 16.57', geo)          # 좌측 A열 랙 기울기
        self.assertIn('rot: -14.24', geo)         # 우측 D열 랙 기울기
        self.assertIn('rot: 0 }', geo)            # 중앙 C·B열
        self.assertIn("sec.style.transform = 'translate(-50%,-50%) rotate(' + g.rot + 'deg)';", html)
        e = re.search(r'var MAP_E = \[(.*?)\n  \];', html, re.S).group(1)
        self.assertEqual(len(re.findall(r"id: 'E-\d'", e)), 3, 'E구역 3칸')
        # 지도 위 칸은 구역 프레임 안에서 베이(가로) × 단(세로)으로 나뉜다
        self.assertIn('.mapZone .mbay{flex:1 1 0;min-height:0;display:flex;flex-direction:row;', html)

    def test_05_status_colors_and_cell_contents(self):
        """상태 5색 범례 + 칸마다 칸번호·상태색·품목·수량·사진 표시"""
        html = self.html
        for k, c in (('normal', '#38bdf8'), ('ship', '#a855f7'), ('quality', '#f59e0b'),
                     ('urgent', '#ef4444'), ('empty', '#64748b')):
            self.assertIn("%s:" % k, html)
            self.assertIn(c, html, k + ' 색')
        for label in ('정상', '출하예정', '품질대기', '긴급', '빈칸'):
            self.assertIn(label, html, label)
        shapes = re.search(r'var SHAPES = \[(.*?)\];', html, re.S).group(1)
        self.assertEqual(shapes.count("['"), 11, '적재 형태 11종')
        # 셀 구성: 칸번호 · 상태 점 · 품목 · 수량 · 사진
        for part in ('class="c-id"', 'class="c-dot"', 'class="c-item"', 'class="c-qty"', 'class="c-cam"'):
            self.assertIn(part, html, part)
        self.assertIn("function shortId(id) { return String(id).replace(/-/g, ''); }", html)
        self.assertIn("var qtyTxt = (!empty && b.qty) ? (b.qty + ' ' + (b.unit || '')) : '';", html)
        # 마법공학 톤(금빛·청록) + 어두운 유리 칸
        self.assertIn('--gold:#c8aa6e;', html)
        self.assertIn('--cyan2:#4de8ff;', html)
        self.assertIn('.cell.is-sel{border-color:#f0e6d2;', html)
        # 좁은 지도(폭 760px 이하)에서는 칸번호를 감추고 상태 색 띠로만 구분한다
        self.assertIn('@container (max-width:760px){', html)
        self.assertIn('.map-cell .c-id{display:none;}', html)

    # ── 3. 비·눈 날씨 연동 (메인 지도와 같은 층 구조) ─────────────────────
    def test_05b_weather_layers(self):
        html = self.html
        # 층 구조: 사진(1) → 대기 비네팅(2) → 조명(3) → 빗줄기 캔버스(4) → 번개(5) → 칸 오버레이(20)
        self.assertIn('#mapImg{position:absolute;inset:0;width:100%;height:100%;object-fit:cover;', html)
        self.assertIn('z-index:1;', html)
        self.assertIn('.atmo-overlay{position:absolute;inset:0;pointer-events:none;z-index:2;opacity:0;', html)
        self.assertIn('.rain-tint-overlay{position:absolute;inset:0;z-index:3;', html)
        self.assertIn('.rain-lighting-overlay{position:absolute;inset:0;z-index:3;', html)
        self.assertIn('.weather-fx{position:absolute;inset:0;display:block;width:100%;height:100%;pointer-events:none;z-index:4;}', html)
        self.assertIn('.lightning-flash{position:absolute;inset:0;pointer-events:none;z-index:5;', html)
        self.assertIn('.mapZone{position:absolute;display:flex;flex-direction:column;gap:1.5px;z-index:20;}', html)
        self.assertIn('#mapBadges{position:absolute;inset:0;pointer-events:none;z-index:22;}', html)
        for el in ('id="whAtmo"', 'id="whRainTint"', 'id="whRainLight"', 'id="whFlash"', 'id="whWx"'):
            self.assertIn(el, html, el)
        # 비·눈 톤(메인 지도 #mapStage 와 같은 값) + 따뜻한 조명 요소
        self.assertIn('#stage[data-weather="rain"] #mapImg{ filter:brightness(.92) contrast(1.08) saturate(1.04); }', html)
        self.assertIn('#stage[data-weather="snow"] #mapImg{ filter:brightness(1.06) contrast(.95) saturate(.72); }', html)
        self.assertIn('#stage[data-weather="clear"] #mapImg{ filter:none; }', html)
        for cls in ('rl-win', 'rl-pool', 'rl-lamp', 'rl-gate', 'rl-door', 'rl-warm', 'rl-band', 'rl-amb'):
            self.assertIn('class="%s"' % cls, html, cls)
        # 창가·랙 기둥·통로·입구 좌표가 지도 위에 실제로 깔린다
        self.assertEqual(len(re.findall(r'class="rl-lamp"', html)), 24, '랙 기둥 랜턴 24개')
        self.assertEqual(len(re.findall(r'class="rl-win"', html)), 8, '후면 창문 불빛 8개')
        self.assertIn("left:49.8%;top:93.6%", html)   # 입구 정면 출입구 빛

    def test_05c_weather_bridge(self):
        """부모 지도의 data-weather 를 INIT/WEATHER 로 받아 같은 순간에 켠다 + 독립 실행은 met.no"""
        html, idx = self.html, self.index
        # 자식: 상태 반영·캔버스·번개
        self.assertIn("function applyWeather(next) {", html)
        self.assertIn("if (d.weather) applyWeather(d.weather);", html)
        self.assertIn("} else if (d.type === 'JISU_WAREHOUSE_3D_WEATHER') {", html)
        self.assertIn("var IS_KIOSK = /(?:^|[?&])kiosk=1(?:&|$)/.test(location.search)", html)
        self.assertIn("if (wxOverride) applyWeather(wxOverride);", html)
        self.assertIn("if (window.parent === window) { fetchWeatherSelf(); setInterval(fetchWeatherSelf, 600000); }", html)
        self.assertIn("'https://api.met.no/weatherapi/locationforecast/2.0/compact?lat=36.7140&lon=127.1998'", html)
        self.assertIn('function wxDrawRain(dt) {', html)
        self.assertIn('function wxDrawSnow(dt, ts) {', html)
        self.assertIn("WXP.nextFlash = ts + wxRnd(4800, 9500);", html)
        self.assertIn("wxStop();                       /* 지도가 숨겨진 동안은 빗줄기 캔버스를 멈춘다(CPU 0) */", html)
        # 부모: 창고 모달 INIT 에 현재 날씨를 실어 보내고, 바뀌면 WEATHER 로 알린다
        self.assertIn("function weatherNow() {", idx)
        self.assertIn("if (st) w = st.getAttribute('data-weather') || '';", idx)
        self.assertIn("readonly: kiosk(), weather: weatherNow() });", idx)
        self.assertIn("send({ type: 'JISU_WAREHOUSE_3D_WEATHER', weather: weatherNow() });", idx)
        self.assertIn("}).observe(st, { attributes: true, attributeFilter: ['data-weather'] });", idx)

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
        # 부모 INIT/SYNC 를 받으면 지도 칸과 카드에 바로 반영된다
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

    # ── 6. 실사 사진 기준 기본 적재표(64칸) · 마이그레이션 ────────────────
    def test_13_photo_based_seed(self):
        seed = re.search(r'var SEED = \[(.*?)\n  \];', self.html, re.S).group(1)
        rows = re.findall(r"\['([A-E]-\d+(?:-\d)?)', '([^']*)', '(\w+)'", seed)
        self.assertEqual(len(rows), 64, '기본 적재표 64칸')
        by_id = {r[0]: (r[1], r[2]) for r in rows}
        self.assertEqual(by_id['A-1-3'], ('목재 상자', 'carton'))
        self.assertEqual(by_id['A-8-3'], ('목재 상자', 'carton'))
        self.assertEqual(by_id['B-5-1'], ('POWER STRETCH 박스', 'carton'))
        self.assertEqual(by_id['C-1-3'], ('검정 플라스틱 파렛트 고단', 'pallet'))
        self.assertEqual(by_id['C-4-3'], ('', 'carton'))
        self.assertEqual(by_id['D-6-2'], ('노란 스트랩 코일', 'coil'))
        self.assertEqual(by_id['D-6-1'], ('은색 랩핑 자재', 'mixed'))
        self.assertEqual(by_id['E-1'], ('흰 랩핑 톤백', 'tonebag'))
        self.assertEqual(by_id['E-2'], ('접힌 크라프트 골판지', 'mixed'))
        self.assertEqual(by_id['E-3'], ('크라프트 톤백', 'tonebag'))

    def test_14_seed_migration(self):
        html = self.html
        self.assertIn('function migrateSeed(', html)
        self.assertIn('var SEED_REV = 3;', html)
        self.assertIn('var LEGACY_SIG_BY_ID = {};', html)
        self.assertIn('var legacy = b && LEGACY_SIG_BY_ID[b.id];', html)
        self.assertIn('if (cur !== legacy) return;', html)
        self.assertIn('DATA.seededRev = SEED_REV;', html)
        legacy = re.search(r'var LEGACY_SEED_SIG = \[(.*?)\n  \];', html, re.S).group(1)
        self.assertEqual(legacy.count("'"), 102, '옛 기본값 서명 51개')


if __name__ == '__main__':
    unittest.main()
