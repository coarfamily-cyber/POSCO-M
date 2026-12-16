# -*- coding: utf-8 -*-
"""창고 배치도(JISU/warehouse-3d.html) 정적 검사 — 2026-12-16 3D → 순수 2D 입구 정면 개편

2026-12-16 수뽕 님 지시
  "지수대시보드 창고버튼 누른후 나오는 3D 2D로 바궈주고 시작시 입구정면으로시작하게 해줘"
  선택 카드 "📋 순수 2D 입구 정면 배치도 (3D·회전 없이 깔끔한 2D 구역/랙 화면)"
로 Three.js WebGL·360° 회전·스플래시 로딩을 걷어내고 DOM/CSS 2D 배치도로 바꿨다.
파일 이름·주소(JISU/warehouse-3d.html)는 모달·iframe·링크 호환을 위해 그대로다.

운영 Firebase·푸시·CDN 에 접속하지 않는다(파일만 읽는다).
실제 렌더·조작 검증은 격리 Chromium(work/wh2d_qa.py)으로 한다.

    python3 -m unittest tests.warehouse_2d_20261216_test -v
"""
import os, re, unittest

BASE = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
JISU = os.path.join(BASE, 'JISU')
WH = os.path.join(JISU, 'warehouse-3d.html')
INDEX = os.path.join(JISU, 'index.html')
SW = os.path.join(JISU, 'sw.js')


def read(p):
    with open(p, encoding='utf-8') as f:
        return f.read()


class Warehouse2D(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.html = read(WH)
        cls.index = read(INDEX)
        cls.sw = read(SW)

    # ── 1. 3D 제거 · 2D 배치도 ────────────────────────────────────────────
    def test_01_no_three_no_canvas_no_splash(self):
        html = self.html
        # Three.js 로딩·WebGL 캔버스·회전 카메라·스플래시 로딩이 모두 사라졌다
        for gone in ('vendor/three.min.js', 'cdnjs.cloudflare.com/ajax/libs/three.js',
                     'new THREE.', '<canvas id="gl"', 'WebGLRenderer', 'requestAnimationFrame',
                     'PerspectiveCamera', 'id="splash"', '3D 창고를 만드는 중'):
            self.assertNotIn(gone, html, gone + ' — 2D 개편에서 제거되어야 한다')
        # 3D 시절 파일은 지우지 않고 그대로 둔다(다른 참조 영향 없음)
        self.assertTrue(os.path.isfile(os.path.join(JISU, 'vendor', 'three.min.js')),
                        'vendor/three.min.js 는 미사용으로 남겨 둔다')
        # 2D 배치도는 화면 폭에 맞춘 DOM 격자다
        for need in ('id="board"', 'id="boardWrap"', "el.className = 'cell'", 'buildBoard()', 'buildZone('):
            self.assertIn(need, html, need)

    def test_02_entrance_front_plan(self):
        """위 = 후면 E구역, 가운데 좌→우 = A · C · B · D, 아래 = 입구(출입구)"""
        html = self.html
        self.assertIn('후면 E구역', html)
        self.assertIn('창가 바닥 · 3구역', html)
        self.assertIn('▲ 안쪽 · 후면 창가(E구역)', html)
        self.assertIn('입구 · 출입구', html)
        self.assertIn('class="door"', html)
        # 입구 정면 기준 좌·중앙·우 배치 순서(A → C → B → D)
        layout = re.search(r'var ZONE_LAYOUT = \[(.*?)\n  \];', html, re.S).group(1)
        order = re.findall(r"k: '([A-E])'", layout)
        self.assertEqual(order, ['A', 'C', 'B', 'D'], '좌측 A열 → 중앙 C·B열 → 우측 D열 순서')
        self.assertIn("{ k: 'E', title: '후면 E구역'", html)
        self.assertIn('position:absolute', html)   # 범례·툴팁 레이어(2D 위 오버레이)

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
        self.assertRegex(html, r"buildBoard\(\);\s*\n\s*renderCells\(\);\s*\n\s*renderStats\(\);\s*\n\s*renderList\(\);\s*\n\s*setView\('all'\);")
        # 구역 확대 보기는 나머지 구역을 감춘다
        for sel in ('#board.view-A  .zone:not(.z-A)', '#board.view-BC .zone:not(.z-B):not(.z-C)',
                    '#board.view-D  .zone:not(.z-D)', '#board.view-E  .zone:not(.z-E)'):
            self.assertIn(sel, html, sel)
        # 칸 클릭 → 편집 패널, 구역 버튼 → 보기 전환
        self.assertIn("el.addEventListener('click', function () { selectBay(id); });", html)
        self.assertIn("b.addEventListener('click', function () { setView(this.getAttribute('data-view')); });", html)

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
        # 배치도도 같은 칸수에서 생성된다
        bays = re.search(r"bays: (\d), levels: (\d)", html)
        self.assertIsNotNone(bays)
        self.assertIn('A열 8×3 · B열 5×2 · C열 5×3 · D열 6×2 · E구역 3', html)
        for spec in ('8베이 × 3단', '5베이 × 2단', '5베이 × 3단', '6베이 × 2단'):
            self.assertIn(spec, html, spec)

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
        # 밝은 화이트 2D 도면 톤 + 파란/주황 랙 포인트
        self.assertIn('--rack:#1d4ed8;', html)
        self.assertIn('--beam:#f59e0b;', html)
        self.assertIn('#board{--cell-h:clamp(56px,5.6cqw,88px);', html)   # 폭에 따라 칸 높이가 따라간다
        self.assertIn('rgba(29,78,216,.045)', html)      # 옅은 도면 그리드

    # ── 3. 사진·저장·동기화 ──────────────────────────────────────────────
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
        # 부모 INIT/SYNC 를 받으면 2D 칸에 바로 반영된다
        self.assertIn("if (d.type === 'JISU_WAREHOUSE_3D_INIT')", self.html)
        self.assertIn("if (applied) { renderCells(); renderList(); renderStats(); if (state.selected) selectBay(state.selected); }", self.html)

    def test_08_index_patch(self):
        idx = self.index
        self.assertIn('#mapStage .bldg-badge[data-bldg="W"]', idx)
        self.assertRegex(idx, r'\[data-bldg="W"\]\{\s*pointer-events:auto !important;')
        self.assertIn('@media (hover:hover) and (pointer:fine)', idx)
        self.assertIn('@media (hover:none)', idx)
        self.assertIn('#hdrSearchPanel, #jisuWarehouse3dModal', idx)
        self.assertIn("'#perfModal','#jisuWarehouse3dModal'", idx)
        # 캐시된 옛 3D 파일이 열리지 않게 빌드 태그(?v=12자리)를 붙인다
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

    # ── 4. 안전 / 무접촉 ─────────────────────────────────────────────────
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

    # ── 5. 실사 사진 기준 기본 적재표(64칸) · 마이그레이션 ────────────────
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
