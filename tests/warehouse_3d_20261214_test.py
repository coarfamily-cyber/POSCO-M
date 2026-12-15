# -*- coding: utf-8 -*-
"""창고 3D 디지털 트윈(JISU/warehouse-3d.html) 정적 검사 — 2026-12-14

운영 Firebase·푸시·CDN 에 접속하지 않는다(파일만 읽는다).
실제 렌더·조작 검증은 같은 폴더 밖 도구(격리 Chromium)로 하며, 이 파일은
'코드가 가이드 사양을 지켰는가'를 못 박아 두는 회귀 검사다.

    python3 -m unittest tests/warehouse_3d_20261214_test.py -v
"""
import os, re, unittest

BASE = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
JISU = os.path.join(BASE, 'JISU')
W3D = os.path.join(JISU, 'warehouse-3d.html')
INDEX = os.path.join(JISU, 'index.html')
SW = os.path.join(JISU, 'sw.js')
THREE = os.path.join(JISU, 'vendor', 'three.min.js')


def read(p):
    with open(p, encoding='utf-8') as f:
        return f.read()


class Warehouse3D(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.html = read(W3D)
        cls.index = read(INDEX)
        cls.sw = read(SW)

    # ── 1. 파일·라이브러리 ────────────────────────────────────────────────
    def test_01_files_and_vendored_three(self):
        self.assertTrue(os.path.isfile(W3D), 'warehouse-3d.html 이 없다')
        self.assertTrue(os.path.isfile(THREE), 'vendor/three.min.js 가 없다')
        self.assertGreater(os.path.getsize(THREE), 400000, 'three.js 파일이 너무 작다')
        self.assertIn('Three.js Authors', read(THREE)[:400])
        # 로컬 우선 + CDN 폴백(로컬을 못 읽는 경우에만)
        self.assertRegex(self.html, r'<script src="\./vendor/three\.min\.js"')
        self.assertIn('cdnjs.cloudflare.com/ajax/libs/three.js/r128/three.min.js', self.html)

    def test_02_perf_settings(self):
        self.assertIn('Math.min(window.devicePixelRatio || 1, 1.5)', self.html)
        self.assertIn('shadow.mapSize.width = 1024', self.html)
        self.assertIn('shadow.mapSize.height = 1024', self.html)
        self.assertIn('IDLE_MS = 450', self.html)          # 무조작 450ms → rAF 정지
        self.assertIn('requestAnimationFrame', self.html)
        self.assertIn("performance.now() - lastInteract) < IDLE_MS", self.html)

    def test_03_single_sided_walls(self):
        # 벽 3면(후면·좌·우)은 FrontSide 단면 재질 하나를 함께 쓰고, 천장도 FrontSide(아래를 봄)
        self.assertIn('var wallMat = new THREE.MeshStandardMaterial', self.html)
        self.assertIn('side: THREE.FrontSide', self.html)
        self.assertGreaterEqual(self.html.count('side: THREE.FrontSide'), 2)
        for v in ('var back = ', 'var left = ', 'var right = '):
            self.assertIn(v, self.html, v.strip())
        self.assertIn('left.rotation.y = Math.PI / 2', self.html)
        self.assertIn('right.rotation.y = -Math.PI / 2', self.html)

    # ── 2. 구역·칸 배치 ──────────────────────────────────────────────────
    def test_04_cell_matrix(self):
        """2026-12-15 사용자 지시 "왼쪽 8칸, bcd 모두 뒷쪽 벽으로 붙여 공간없어, 중앙 5칸,
        오른쪽 d 6칸" — 51칸(6·4·4·5·3) → 64칸(8·5·5·6·3)으로 넓혔다."""
        html = self.html
        def count(prefix, cols, levels):
            n = 0
            for c in range(1, cols + 1):
                for l in range(1, levels + 1):
                    if "'%s-%d-%d'" % (prefix, c, l) in html:
                        n += 1
            return n
        self.assertEqual(count('A', 8, 3), 24, 'A열 8베이×3단')
        self.assertEqual(count('B', 5, 2), 10, 'B열 5베이×2단')
        self.assertEqual(count('C', 5, 3), 15, 'C열 5베이×3단')
        self.assertEqual(count('D', 6, 2), 12, 'D열 6베이×2단')
        # 옛 칸수(6·4·4·5)로는 더 이상 만들어지지 않는다
        self.assertEqual(count('A', 6, 3), 18, 'A열 6베이까지는 그대로 존재')
        self.assertNotIn("'A-9-1'", html, 'A열은 8베이까지만')
        self.assertNotIn("'B-6-1'", html, 'B열은 5베이까지만')
        self.assertNotIn("'C-6-1'", html, 'C열은 5베이까지만')
        self.assertNotIn("'D-7-1'", html, 'D열은 6베이까지만')
        for i in (1, 2, 3):
            self.assertIn("'E-%d'" % i, html)
        self.assertEqual(24 + 10 + 15 + 12 + 3, 64)
        # 편집 탭 안내 문구도 새 칸수
        self.assertIn('A열 8×3 · B열 5×2 · C열 5×3 · D열 6×2 · E구역 3', html)
        for meta in ('8베이 × 3단', '5베이 × 2단', '5베이 × 3단', '6베이 × 2단'):
            self.assertIn(meta, html, meta)

    def test_05_ten_shapes_five_statuses_five_presets(self):
        shapes = re.search(r'var SHAPES = \[(.*?)\];', self.html, re.S).group(1)
        self.assertEqual(shapes.count("['"), 11, '적재 형태 11종(2026-12-15 코일 더미 추가)')
        for k in ('normal', 'ship', 'quality', 'urgent', 'empty'):
            self.assertIn("%s:" % k, self.html)
        presets = re.search(r'var PRESETS = \[(.*?)\];', self.html, re.S).group(1)
        self.assertEqual(presets.count('theta:'), 5, '카메라 프리셋 5종')
        for label in ('입구 정면', '좌측 A열', '중앙 B·C열', '우측 D열', '후면 E구역'):
            self.assertIn(label, self.html)
        # 2026-12-14 지시: 전체 조감·평면(탑뷰) 제거, 처음 화면은 입구 정면
        self.assertNotIn('전체 조감', self.html)
        self.assertNotIn('평면(탑뷰)', self.html)
        self.assertIn('data-preset="0" class="is-on">입구 정면', self.html)
        self.assertIn('gotoPreset(0, true)', self.html)

    # ── 3. 사진·저장·동기화 ──────────────────────────────────────────────
    def test_06_photo_pipeline(self):
        self.assertIn('PHOTO_MAX = 800', self.html)
        self.assertIn('PHOTO_Q = 0.78', self.html)
        self.assertIn('PHOTO_PER_BAY = 2', self.html)
        self.assertIn("capture=\"environment\"", self.html)
        self.assertIn("toDataURL('image/jpeg', PHOTO_Q)", self.html)
        self.assertIn('📷 촬영', self.html)
        self.assertIn('🖼️ 첨부', self.html)
        self.assertIn('lbImg', self.html)                 # 라이트박스

    def test_07_bridge_contract(self):
        for t in ('JISU_WAREHOUSE_3D_READY', 'JISU_WAREHOUSE_3D_INIT',
                  'JISU_WAREHOUSE_3D_SYNC', 'JISU_WAREHOUSE_3D_SAVE',
                  'JISU_CLOSE_WAREHOUSE_3D'):
            self.assertIn(t, self.html, t + ' (자식)')
            self.assertIn(t, self.index, t + ' (부모 브리지)')
        self.assertIn("state/jisu-warehouse-3d-v1", self.html)
        self.assertIn("state/jisu-warehouse-3d-v1", self.index)
        self.assertIn("posco_m_warehouse_3d_bays_v3", self.html)   # 로컬 캐시/폴백
        # 부모는 {v,t} 봉투 + 버전 가드 트랜잭션(기존 state 키와 같은 형식)
        self.assertRegex(self.index, r"return \{ v: json, t: nowStamp\(\), by: userName\(\) \}")
        self.assertIn('if (t > rev) return;', self.index)
        # 사진 용량 상한(칸당 2장 + 3MB 예산)
        self.assertIn('SYNC_BUDGET', self.html)

    def test_08_index_patch(self):
        idx = self.index
        # 창고 배지만 클릭 가능, 1~4동은 라벨
        self.assertIn('#mapStage .bldg-badge[data-bldg="W"]', idx)
        self.assertRegex(idx, r'\[data-bldg="W"\]\{\s*pointer-events:auto !important;')
        # 호버는 마우스 기기에서만(모바일 고착 방지)
        self.assertIn('@media (hover:hover) and (pointer:fine)', idx)
        self.assertIn('@media (hover:none)', idx)
        # 바깥 클릭 닫기 예외 + 자동 새로고침 보류 목록
        self.assertIn('#hdrSearchPanel, #jisuWarehouse3dModal', idx)
        self.assertIn("'#perfModal','#jisuWarehouse3dModal'", idx)
        # 지연 로드 + 닫을 때 about:blank
        # 캐시된 옛 창고 파일이 열리지 않게 빌드 태그(?v=)를 붙인다 (2026-12-14 사용자 "그대로인데")
        self.assertRegex(idx, r"return '\./warehouse-3d\.html\?v=\d{12}' \+ \(kiosk\(\) \? '&kiosk=1' : ''\);")
        self.assertIn("frame.setAttribute('src', 'about:blank')", idx)
        # 키오스크 읽기 전용 전달
        self.assertIn('kiosk: kiosk(), readonly: kiosk()', idx)
        self.assertIn('window.jisuWarehouse3d = { open: open, close: close, isOpen: isOpen };', idx)
        # 720px 이하 풀스크린
        self.assertIn('#jisuWarehouse3dModal{padding:0; border-radius:0;}', idx)

    def test_09_kiosk_readonly_in_viewer(self):
        self.assertIn("var IS_KIOSK = /(?:^|[?&])kiosk=1(?:&|$)/.test(location.search)", self.html)
        self.assertIn('if (d.kiosk) { READONLY = true; }', self.html)
        self.assertIn("if (READONLY) { toast('읽기 전용 모드에서는 초기화할 수 없습니다.'); return; }", self.html)
        self.assertIn("if (READONLY || !state.selected) return;", self.html)

    # ── 4. 안전 / 무접촉 ─────────────────────────────────────────────────
    def test_10_no_push_no_ops_write(self):
        # 뷰어는 Firebase·푸시를 직접 만지지 않는다(부모 브리지가 대신한다)
        for bad in ('/api/push', 'ntfy.sh', 'databaseURL', 'initializeApp', 'firebase.database', '.ref('):
            self.assertNotIn(bad, self.html, bad + ' — 뷰어가 직접 호출하면 안 된다')

    def test_11_service_worker_no_interference(self):
        # sw.js 는 fetch 가로채기가 없다 → warehouse-3d.html 요청을 건드리지 않는다
        self.assertNotIn("addEventListener('fetch'", self.sw)
        self.assertNotIn('"fetch"', self.sw)
        self.assertIn('jisu-sw', self.sw)

    def test_12_build_tag_unified(self):
        build = re.search(r'<meta name="jisu-build" content="(\d{12})">', self.index).group(1)
        self.assertRegex(self.sw, 'jisu-sw ' + build)
        lg = read(os.path.join(JISU, 'login-gate.js'))
        self.assertIn(build, lg)
        self.assertGreaterEqual(self.index.count(build), 15)
        # 창고 뷰어 주소에도 빌드 태그가 붙어 캐시를 피한다
        self.assertIn('./warehouse-3d.html?v=' + build, self.index)

    # ── 5. 2026-12-15 화이트 컷어웨이 개편(레퍼런스 사진 11308) ───────────
    def test_13_white_studio_shell(self):
        """밝은 화이트~연회색 스튜디오 배경 + 밝은 #stage + 3점 조명"""
        self.assertIn('scene.background = new THREE.Color(0xf1f4f8)', self.html)
        self.assertIn('scene.fog = new THREE.Fog(0xf1f4f8', self.html)
        self.assertIn('#stage{position:relative;flex:1;min-width:0;min-height:0;', self.html)
        self.assertIn('radial-gradient(120% 100% at 50% 0%,#ffffff 0%,#eef2f6 58%,#e3e9f0 100%)', self.html)
        # 3점 조명: 키(그림자) · 필 · 림
        self.assertIn("var sun = new THREE.DirectionalLight", self.html)
        self.assertIn("var fillLed = new THREE.DirectionalLight", self.html)
        self.assertIn("var rimLed = new THREE.DirectionalLight", self.html)
        self.assertIn('sun.castShadow = true;', self.html)
        # 어두운 0x101318 배경은 사라졌다
        self.assertNotIn('0x101318', self.html)
        self.assertNotIn('0x14171b', self.html)

    def test_14_cream_panels_blue_hbeams_window(self):
        """아이보리 샌드위치 패널 벽 + 파란 H빔 기둥 + 가로 창 띠"""
        self.assertIn("color: 0xe6dfcd", self.html)                    # 벽 아이보리
        self.assertIn("matPBR('#1d4ed8'", self.html)                   # 파란 H빔
        self.assertIn('function hColumn(x, z, ry, h)', self.html)      # H빔 단면(웹+플랜지)
        self.assertIn("var glassMat = new THREE.MeshStandardMaterial({", self.html)
        # 2026-12-15: 창 띠를 뒷벽 전체로 넓혔다 — E구역이 왼쪽 창가 바닥에도 놓이기 때문
        self.assertIn('var wy = 4.35, whh = 0.9, wx0 = -10.1, wx1 = 10.1;', self.html)
        # 벽 세 면은 여전히 FrontSide 단면(360° 회전 시 앞벽이 사라진다)
        self.assertIn("var wallMat = new THREE.MeshStandardMaterial({ color: 0xe6dfcd, roughness: 0.95, metalness: 0.02, side: THREE.FrontSide });", self.html)

    def test_15_epoxy_floor_slab_and_racks(self):
        """진회색 에폭시 바닥(사용감 텍스처) + 밝은 콘크리트 슬래브 단면 + 파란 기둥/주황 빔 랙 + 철망 선반"""
        self.assertIn("c.fillStyle = '#565b63'", self.html)            # 에폭시 바닥 바탕
        self.assertIn('floorTexture.encoding = THREE.sRGBEncoding;', self.html)
        self.assertIn("boxMesh(W.x1 - W.x0 + 0.9, 0.66, W.z1 - W.z0 + 0.9, '#c4cad2'", self.html)  # 슬래브 단면
        self.assertIn("var postMat = matPBR(opt.postColor || '#1d4ed8'", self.html)
        self.assertIn("var beamMat = matPBR(opt.beamColor || '#ea580c'", self.html)
        self.assertIn('var deckMat = opt.mesh ? meshDeckMat : woodDeckMat;', self.html)
        self.assertIn('mesh: true', self.html)                         # D열 철망 선반
        # 랙 4개(A·C·B·D) + E구역 3칸 = 51칸 그대로
        self.assertEqual(self.html.count('makeRack({'), 4, '랙 4개')

    def test_16_reference_props(self):
        """노란 이동식 계단 2대 · 철제 사다리 · 검정 파렛트 · 노란 롤 · 보라 포대 · 볼라드 + 첫 화면 3/4 아이소메트릭"""
        self.assertEqual(self.html.count('mobileLadder(-3.15, 4.55'), 1, '계단 대차 1대')
        self.assertEqual(self.html.count('mobileLadder(-1.55, 4.20'), 1, '계단 대차 2대')
        for fn in ('steelLadder(', 'plasticPalletStack(', 'palletStack(', 'rollBundle(', 'sackPile(', 'bollard(', 'wrappedPallet(', 'kraftBales('):
            self.assertIn('function ' + fn, self.html, fn)
        # 첫 화면(프리셋 0)은 사진과 같은 3/4 사선 조감
        self.assertIn('var cam = { theta: 0.46, phi: 1.00, radius: 44', self.html)
        self.assertIn("{ theta: 0.46, phi: 1.00, r: 44, t: [0, 1.9, -0.6] }", self.html)
        # 좁은 화면에서 잘리지 않게 거리 보정
        self.assertIn('var rr = cam.radius * aspectBoost;', self.html)
        # 외부 이미지·CDN 텍스처를 쓰지 않는다(캔버스 텍스처만)
        self.assertNotIn('.png?v=', self.html)
        self.assertNotIn('TextureLoader', self.html)
        self.assertNotIn('loadTexture', self.html)

    # ── 6. 2026-12-15 실사 사진 기준 실제 제품 배치 ────────────────────────
    def test_17_photo_based_seed(self):
        """사진 3774·3775·3776·3777 에서 본 제품이 칸 기본값에 그대로 들어갔는가
        (2026-12-15 칸수 개편: 8·5·5·6·3 = 64칸 — 새로 늘어난 A-7·A-8·B-5·C-5·D-6도 같은 결로)"""
        seed = re.search(r'var SEED = \[(.*?)\n  \];', self.html, re.S).group(1)
        rows = re.findall(r"\['([A-E]-\d+(?:-\d)?)', '([^']*)', '(\w+)'", seed)
        self.assertEqual(len(rows), 64, '기본 적재표 64칸')
        by_id = {r[0]: (r[1], r[2]) for r in rows}
        # A열 — 흰 톤백 위주 + 상단 목재 상자/크라프트 톤백(3774)
        self.assertEqual(by_id['A-1-3'], ('목재 상자', 'carton'))
        self.assertEqual(by_id['A-2-3'], ('크라프트 톤백', 'tonebag'))
        self.assertEqual(by_id['A-6-3'], ('화이트 톤백', 'tonebag'))
        # A열 8칸 확장분도 흰 톤백 위주
        self.assertEqual(by_id['A-7-1'], ('화이트 톤백', 'tonebag'))
        self.assertEqual(by_id['A-8-3'], ('목재 상자', 'carton'))
        # B열 — 맨 앞(POWER STRETCH)은 5번째 칸으로 이동, B-5 확장분에 그대로(3777)
        self.assertEqual(by_id['B-5-1'], ('POWER STRETCH 박스', 'carton'))
        self.assertEqual(by_id['B-5-2'], ('비닐 포장 자재', 'bigroll'))
        # C열 — 3단 안쪽 검정 플라스틱 파렛트 고단 + 흰 랩핑·갈색 박스(3776)
        for cid in ('C-1-3', 'C-2-3', 'C-3-3', 'C-5-3'):
            self.assertEqual(by_id[cid], ('검정 플라스틱 파렛트 고단', 'pallet'), cid)
        self.assertEqual(by_id['C-1-1'], ('흰 랩핑 파렛트', 'carton'))
        # D열 — 맨 앞 6번째 칸 상단 노란 스트랩 코일 · 중간 검정 파렛트 · 안쪽 은색 랩핑(3775)
        self.assertEqual(by_id['D-6-2'], ('노란 스트랩 코일', 'coil'))
        self.assertEqual(by_id['D-6-1'], ('은색 랩핑 자재', 'mixed'))
        self.assertEqual(by_id['D-3-2'], ('검정 플라스틱 파렛트 고단', 'pallet'))
        self.assertEqual(by_id['D-1-2'], ('은색 랩핑 자재', 'mixed'))
        # E구역 — 왼쪽 흰 포장·접힌 골판지 / 오른쪽 크라프트 톤백(3776·3777)
        self.assertEqual(by_id['E-1'], ('흰 랩핑 톤백', 'tonebag'))
        self.assertEqual(by_id['E-2'], ('접힌 크라프트 골판지', 'mixed'))
        self.assertEqual(by_id['E-3'], ('크라프트 톤백', 'tonebag'))
        # 칸 ID·단 구조
        for i in range(1, 9):
            for lv in range(1, 4):
                self.assertIn("'A-%d-%d'" % (i, lv), seed)
        for i in range(1, 6):
            for lv in range(1, 3):
                self.assertIn("'B-%d-%d'" % (i, lv), seed)
        for i in range(1, 7):
            for lv in range(1, 3):
                self.assertIn("'D-%d-%d'" % (i, lv), seed)

    def test_18_photo_props_and_seed_migration(self):
        """사진 소품(위험 줄무늬 함체·지관통·POWER STRETCH 파렛트) + 옛 기본값 자동 갱신"""
        for fn in ('function hazardBox(', 'function tubePile(', 'function powerStretchPallet('):
            self.assertIn(fn, self.html, fn)
        # 사진에 없는 옛 소품 코드는 지웠다
        self.assertNotIn('function whiteDrum(', self.html)
        self.assertNotIn('function cartonPile(', self.html)
        # 사진 구도 그대로의 바닥 배치
        for anchor in ('hazardBox(8.20, 5.55', 'hazardBox(8.20, 6.95', 'tubePile(-2.85, 3.10',
                       'powerStretchPallet(2.15, 2.60', 'powerStretchPallet(2.32, 3.95',
                       'steelLadder(8.30, 1.15', 'cabinet(8.45, 3.30', 'sackPile(8.30, 4.35'):
            self.assertIn(anchor, self.html, anchor)
        # 저장된 옛 기본값은 한 번만 새 사진 기준으로 갈아 끼우고, 서버 쓰기는 없다
        self.assertIn('function migrateSeed(', self.html)
        legacy = re.search(r'var LEGACY_SEED_SIG = \[(.*?)\n  \];', self.html, re.S).group(1)
        self.assertEqual(legacy.count("'"), 102, '옛 기본값 서명 51개(칸당 앞뒤 따옴표)')
        self.assertIn("if (cur !== legacy) return;", self.html)
        self.assertIn('DATA.seededRev = SEED_REV;', self.html)
        # 2026-12-15: 64칸으로 늘면서 서명을 순서(index)가 아니라 칸 번호 기준으로 찾는다
        self.assertIn('var LEGACY_SIG_BY_ID = {};', self.html)
        self.assertIn('var legacy = b && LEGACY_SIG_BY_ID[b.id];', self.html)
        self.assertIn('var SEED_REV = 3;', self.html)
        # 뷰어는 여전히 Firebase·푸시를 직접 만지지 않는다
        for bad in ('/api/push', 'ntfy.sh', 'initializeApp', '.ref('):
            self.assertNotIn(bad, self.html, bad)

    # ── 7. 2026-12-15 칸수·배치 개편 (8·5·5·6 + 뒷벽 밀착) ──────────────
    def test_20_back_wall_flush_and_e_zones(self):
        """B·C·D열 랙 뒤끝을 뒷벽(H빔 앞면 z=-8.55)까지 당기고, E구역은 랙 뒤가 아니라
        A~B·C 사이·B·C~D 사이의 뒷벽 창가 바닥에 놓았는가."""
        html = self.html
        # B·C·D 세 랙 + A열 모두 z0 = -8.55 (뒤 공간 없음)
        self.assertEqual(html.count('z0: -8.55'), 4, 'A·B·C·D열 뒷벽 밀착')
        for line in ('x0: -1.42, x1: -0.22, z0: -8.55, z1: 2.80',
                     'x0: 0.22, x1: 1.42, z0: -8.55, z1: 2.80',
                     'x0: 8.95, x1: 10.20, z0: -8.55, z1: 4.40'):
            self.assertIn(line, html, line)
        # A열 8베이(앞쪽으로 연장) — 뒤쪽 끝은 벽에 맞추고 남는 길이를 앞으로
        self.assertIn('x0: -11.86, x1: -10.64, z0: -8.55, z1: 6.65', html)
        # E구역 3칸 — 뒷벽 창가 바닥(z ≈ -7.72) · 랙과 겹치지 않는 x
        e_block = re.search(r'function buildE\(\) \{(.*?)\n  \}\)\(\);', html, re.S).group(1)
        self.assertIn('center: new THREE.Vector3(o[0], 0.72, -7.72)', e_block)
        self.assertIn('[[-8.70, 3.0], [-5.15, 3.0], [5.55, 2.8]]', e_block)
        # 랙 구역 밖인지(x 범위) — A열 안쪽, B·C와 D 사이
        self.assertTrue(-8.70 + 1.5 < -1.42, 'E-1·E-2는 A열~C열 사이')
        self.assertTrue(-5.15 + 1.5 < -1.42, 'E-2는 랙 왼쪽')
        self.assertTrue(5.55 - 1.4 > 1.42 and 5.55 + 1.4 < 8.95, 'E-3는 B·C~D 사이')
        # 후면 창가 소품도 랙 뒤(D열 안쪽)가 아닌 빈 바닥에 있다
        self.assertNotIn('wrappedPallet(8.95, -7.90', html, 'D열 안쪽 바닥 소품 금지')
        self.assertIn('kraftBales(2.55, -7.95', html)
        self.assertIn('wrappedPallet(-2.30, -7.95', html)
        # 저장된 51칸(옛 데이터)도 새 칸을 빠짐없이 병합한다 — 서버 쓰기 없음
        self.assertIn('return incoming[id] || seedBayById(id);', html)
        self.assertIn('function seedBayById(id)', html)
        # 옛 서명 순서(51칸)는 칸 번호 목록으로 다시 묶여 있다
        self.assertIn('var LEGACY_ORDER = (function () {', html)
        self.assertIn("ids.push('E-1', 'E-2', 'E-3');", html)
        # 카메라 프리셋은 여전히 5종이고 첫 화면은 입구 정면
        presets = re.search(r'var PRESETS = \[(.*?)\];', html, re.S).group(1)
        self.assertEqual(presets.count('theta:'), 5, '카메라 프리셋 5종')
        self.assertIn('{ theta: 0.55, phi: 1.10, r: 23, t: [-9.4, 2.7, -0.8] }', presets, 'A열 8베이 프레이밍')
        self.assertIn('{ theta: 0.22, phi: 1.05, r: 15, t: [-7.6, 1.1, -7.4] }', presets, 'E구역 창가 프레이밍')

    def test_19_coil_shape_and_blue_mesh(self):
        """노란 스트랩 코일 형상 + 사진과 같은 파란 철망 데크(B·C열 포함)"""
        self.assertIn("['coil', '코일 더미']", self.html)
        self.assertIn("shape === 'coil'", self.html)
        self.assertRegex(self.html, r"var cRad = Math\.max\(")
        self.assertEqual(self.html.count('mesh: true'), 3, 'B·C·D열 철망 데크')
        self.assertIn("c.strokeStyle = 'rgba(120,148,186,.98)'", self.html)   # 파란 강판 철망
        # 검정 파렛트 고단은 칸 높이만큼 쌓인다(사진의 2m 고단)
        self.assertIn('for (var k = 0; k < 14; k++) {', self.html)


if __name__ == '__main__':
    unittest.main(verbosity=2)
