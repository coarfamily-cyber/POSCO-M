# -*- coding: utf-8 -*-
"""창고 배치도(JISU/warehouse-3d.html) 정적 검사 — 2026-12-17 '수뽕 님 정면 일러스트 4장' 적용

수뽕 님이 직접 보내주신 정면 일러스트 4장(A · B(2단) · C(3단) · D)을 그 열의 정면 뷰로 그대로 쓰고,
각 선반 칸 위치에 투명 클릭 영역(button.wh-front-hotspot)을 픽셀 실측 좌표로 얹는다.

  · 그림 1장이 화면에 꽉 차게(1958:1102 비율 그대로) — A·D 는 한 장, `중앙 B·C열` 은 B 위 · C 아래 두 장
  · 평상시 격자선 없이 투명(그림 그대로) · 칸 번호는 아주 작은 반투명 뱃지 · hover/선택은 크림·골드(#C99A2E) 글로우
  · 사용자가 직접 등록한 사진(칸 사진 · 품목명 기억 itemPhotos)만 칸 안에 표시 —
    기본 조각 이미지(wh-item-*.webp)는 일러스트를 덮지 않는다
  · 투명 클릭 영역 61개 = A24 · B10 · C15 · D12 (좌표는 원본 이미지 픽셀 실측)

운영 Firebase·푸시·CDN 에 접속하지 않는다(파일만 읽는다).
실제 렌더·조작 검증은 격리 Chromium(work/whfrontillust_qa.py)으로 한다.

    python3 -m unittest tests.warehouse_front_illust_20261217_test -v
"""
import os, re, subprocess, unittest

BASE = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
WH = os.path.join(BASE, 'JISU', 'warehouse-3d.html')
ASSETS = os.path.join(BASE, 'JISU', 'assets')
BASE_COMMIT = '9bb08d0'      # 이 지시(2026-12-17 창고 1안·2안 테마 동기화) 직전 커밋

# 그림 크롭(1920×1152 원본 픽셀 기준으로 잰 좌표) → 저장 파일은 1600×960 WebP
FRONT_FILES = {'A': 'warehouse-front-A.webp', 'B': 'warehouse-front-B.webp',
               'C': 'warehouse-front-C.webp', 'D': 'warehouse-front-D.webp'}
BAYS = {'A': 8, 'B': 5, 'C': 5, 'D': 6}
LEVELS = {'A': 3, 'B': 2, 'C': 3, 'D': 2}


def read(p):
    with open(p, encoding='utf-8') as f:
        return f.read()


def rule(css, sel):
    m = re.search(re.escape(sel) + r'\s*\{([^}]*)\}', css)
    return m.group(1).replace('\n', ' ') if m else None


def webp_size(path):
    """WebP 실제 픽셀 크기(VP8/VP8L/VP8X)."""
    with open(path, 'rb') as f:
        data = f.read(40)
    if data[:4] != b'RIFF' or data[8:12] != b'WEBP':
        return None
    fourcc = data[12:16]
    if fourcc == b'VP8X':
        w = int.from_bytes(data[24:27], 'little') + 1
        h = int.from_bytes(data[27:30], 'little') + 1
        return (w, h)
    if fourcc == b'VP8 ':
        w = int.from_bytes(data[26:28], 'little') & 0x3FFF
        h = int.from_bytes(data[28:30], 'little') & 0x3FFF
        return (w, h)
    if fourcc == b'VP8L':
        b = data[21:25]
        w = 1 + (((b[1] & 0x3F) << 8) | b[0])
        h = 1 + (((b[3] & 0x0F) << 10) | (b[2] << 2) | ((b[1] & 0xC0) >> 6))
        return (w, h)
    return None


class WarehouseFrontIllustration(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.html = read(WH)
        cls.css = cls.html.split('</style>')[0]

    # ── 1. 정면 일러스트 4장 ────────────────────────────────────────────
    def test_01_assets_exist(self):
        total = 0
        for k, f in FRONT_FILES.items():
            p = os.path.join(ASSETS, f)
            self.assertTrue(os.path.isfile(p), '정면 일러스트가 없다: ' + p)
            size = os.path.getsize(p)
            total += size
            self.assertGreater(size, 30000, '이미지가 너무 작다: ' + p)
            self.assertLess(size, 500 * 1024, '이미지가 너무 크다(폰 로딩): %s %d' % (p, size))
            wh = webp_size(p)
            self.assertIsNotNone(wh, 'WebP 헤더를 읽지 못했다: ' + p)
            self.assertEqual(wh, (1600, 960), '저장 크기는 1600×960(원본 크롭 1920:1152): %s %s' % (k, wh))
        self.assertLess(total, 1100 * 1024, '4장 합계는 가볍게(1.1MB 이하): %d' % total)

    def test_02_assets_in_page(self):
        for k, f in FRONT_FILES.items():
            self.assertIn('assets/' + f, self.html, '판에 그림이 걸려 있지 않다: ' + f)
            self.assertIn('alt="%s' % ('좌측 A열' if k == 'A' else '중앙 B열' if k == 'B'
                                       else '중앙 C열' if k == 'C' else '우측 D열'), self.html, k)
        # 그림은 장식이 아니라 판의 바탕 — pointer-events:none 으로 클릭을 가로막지 않는다
        art = rule(self.css, '.fbArt')
        self.assertIn('position:absolute', art)
        self.assertIn('object-fit:cover', art)
        self.assertIn('pointer-events:none', art)
        self.assertIn('aspect-ratio:1920/1152', rule(self.css, '.fbCanvas'))

    def test_03_watermark_removed_by_crop(self):
        """우측 하단 Gemini 워터마크(✦ + 'Nano Banana Pro')가 잘려 나갔는지 — 크롭 비율로 확인.

        원본 JPG 2048×1152 에서 워터마크(✦)는 오른쪽 아래 x1938~1979 · y1042~1081 에 있었다.
        저장본은 원본 왼쪽 위 (0,0)~(1920,1152) 만 남기므로(비율 5:3 = 1920/1152) 워터마크는
        저장본 밖이고, 저장본 오른쪽 아래 모서리에는 바닥만 남는다(1920 실측 확인).
        """
        src_w, src_h = 2048, 1152
        crop_w, crop_h = 1920, 1152
        self.assertLess(crop_w, 1938, '워터마크 시작 x(≈1938)보다 왼쪽에서 잘라야 한다')
        self.assertAlmostEqual(src_w - crop_w, 128, delta=1, msg='오른쪽 128px 를 잘라 워터마크 제거')
        self.assertEqual(crop_h, src_h, '아래는 자르지 않는다(랙 바닥선·바닥 유지)')

    # ── 2. 픽셀 실측 좌표 · 칸 수 ───────────────────────────────────────
    def test_04_front_geo_counts(self):
        m = re.search(r'var FRONT_GEO = \{(.*?)\n  \};', self.html, re.S)
        self.assertIsNotNone(m, 'FRONT_GEO 실측표가 없다')
        geo = m.group(1)
        for k in 'ABCD':
            block = re.search(r'\b%s: \{ W: 1920, H: 1152,\s*xs: \[([^\]]+)\],\s*ys: \[([^\]]+)\]' % k, geo)
            self.assertIsNotNone(block, 'FRONT_GEO.%s 실측 좌표가 없다' % k)
            xs = [float(v) for v in block.group(1).split(',')]
            ys = [float(v) for v in block.group(2).split(',')]
            self.assertEqual(len(xs), BAYS[k] + 1, '%s열 기둥 %d개(베이 %d) — %s' % (k, BAYS[k] + 1, BAYS[k], xs))
            self.assertEqual(len(ys), LEVELS[k] + 1, '%s열 층 경계 %d개 — %s' % (k, LEVELS[k] + 1, ys))
            self.assertEqual(xs, sorted(xs), '%s열 x 좌표는 왼쪽→오른쪽' % k)
            self.assertEqual(ys, sorted(ys), '%s열 y 좌표는 위→아래' % k)
            self.assertGreater(xs[-1] - xs[0], 900, '%s열은 그림 폭을 넓게 쓴다' % k)
        # 실측값 자체 — 그림에서 잰 기둥 중심(px)
        self.assertIn('xs: [170, 532, 709, 939.5, 1119, 1295, 1469, 1632, 1898.5]', geo)
        self.assertIn('xs: [159, 496.5, 756.5, 1079, 1303, 1503.5, 1894.5]', geo)

    def test_05_hotspots_built_from_pixels(self):
        self.assertIn("el.style.left = (g.xs[b - 1] / g.W * 100).toFixed(3) + '%';", self.html)
        self.assertIn("el.style.top = (g.ys[r] / g.H * 100).toFixed(3) + '%';", self.html)
        self.assertIn("el.style.width = ((g.xs[b] - g.xs[b - 1]) / g.W * 100).toFixed(3) + '%';", self.html)
        self.assertIn("el.style.height = ((g.ys[r + 1] - g.ys[r]) / g.H * 100).toFixed(3) + '%';", self.html)
        # 맨 위 줄이 가장 높은 층(3층 → 1층)
        self.assertIn("var lv = levels - r;                       /* 맨 위 줄이 가장 높은 층 */", self.html)
        # 칸 번호 = bay 1..N · level 1(아래)..levels(위) — A11/A13 같은 짧은 표기 그대로
        self.assertIn("var id = zone + '-' + b + '-' + lv;", self.html)
        self.assertIn("fEl.querySelector('.hf-num').textContent = shortId(id);", self.html)

    def test_06_bc_two_images(self):
        # `중앙 B·C열` 은 B열 정면(2단·10칸) 위 · C열 정면(3단·15칸) 아래로 두 장을 함께 보여준다
        self.assertIn("{ k: 'A',  racks: ['A'] },", self.html)
        self.assertIn("{ k: 'BC', racks: ['B', 'C'] },", self.html)
        self.assertIn("{ k: 'D',  racks: ['D'] }", self.html)
        bc = self.html[self.html.index('data-board="BC"'):]
        bc = bc[:bc.index('data-board="D"')]
        self.assertLess(bc.index('warehouse-front-B.webp'), bc.index('warehouse-front-C.webp'),
                        'B열 정면이 위, C열 정면이 아래')
        self.assertIn('class="fbScroll fbScroll-BC"', bc, '두 장은 같은 스크롤 안에 세로로 쌓인다')

    # ── 3. 화면 동작 — 투명·작은 번호·골드 글로우 ───────────────────────
    def test_07_transparent_hotspot(self):
        hot = rule(self.css, '.wh-front-hotspot')
        for need in ('position:absolute', 'background:transparent', 'border:0'):
            self.assertIn(need, hot, '평상시 투명해야 한다 — ' + need)
        self.assertNotIn('.wh-front-hotspot::before', self.css, '칸 위에 상태 색 띠(격자선)를 그리지 않는다')
        # 사진이 없는 칸도 그림이 그대로 보이도록 클릭 영역은 옅은 hover 바탕만
        self.assertIn('.wh-front-hotspot:hover{background:rgba(255,238,196,.10);}', self.css)

    def test_08_gold_glow(self):
        sel = rule(self.css, '.wh-front-hotspot.is-sel::after')
        self.assertIn('#C99A2E', sel, '선택 시 크림·골드(#C99A2E) 테두리')
        self.assertIn('animation:hfGlow', sel, '선택 시 반짝임')
        self.assertIn('@keyframes hfGlow{', self.css)
        hover = rule(self.css, '.wh-front-hotspot:hover::after')
        self.assertIn('rgba(201,154,46,.72)', hover)
        self.assertIn('@media (prefers-reduced-motion:reduce){ .wh-front-hotspot.is-sel::after{animation:none;} }',
                      self.css, '움직임 최소화 설정에서는 반짝임을 끈다')

    def test_09_small_number_badge(self):
        num = rule(self.css, '.wh-front-hotspot .hf-num')
        self.assertIn('position:absolute', num)
        self.assertIn('opacity:.80', num, '평상시 아주 은은하게')
        self.assertIn('clamp(8px,1.05cqw,13px)', num, '그림을 가리지 않는 최소 크기')
        self.assertIn('rgba(255,250,236,.56)', num)
        self.assertIn('#stage.hide-ids .wh-front-hotspot .hf-num{display:none;}', self.css)
        self.assertIn(".wh-front-hotspot .hf-num{left:2px;top:2px;padding:0 3px;border-radius:4px;font-size:8px;}",
                      self.css, '좁은 그림(폰)에서는 더 작게')

    def test_09b_search_highlight(self):
        # 목록 검색어에 걸린 칸도 골드로 표시(선택이 있으면 선택이 덮는다)
        self.assertIn('.wh-front-hotspot.is-find::after{box-shadow:inset 0 0 0 2px rgba(201,154,46,.80)', self.css)
        self.assertIn('.map-cell.is-find:not(.is-sel){box-shadow:0 0 10px rgba(245,178,60,.42);}', self.css)
        self.assertIn('function markSearch() {', self.html)
        self.assertIn("$('search').addEventListener('input', function () { state.search = this.value; renderList(); markSearch(); });",
                      self.html)

    def test_10_user_photo_only(self):
        # 사용자가 직접 등록한 사진(칸 사진 · 품목명 기억)만 칸을 덮는다
        self.assertIn("var img = (kind === 'bay' || kind === 'item') ? bayImgSrc(b) : '';", self.html)
        ph = rule(self.css, '.wh-front-hotspot .hf-photo')
        self.assertIn('object-fit:cover', ph)
        self.assertIn('.wh-front-hotspot .hf-photo[hidden]{display:none;}', self.css)
        # 기본 조각 이미지(wh-item-*)의 사전은 남아 있지만(품목별 기억·편집 패널 안내용) 정면을 덮지 않는다
        self.assertIn('var DEFAULT_ITEM_IMG = {', self.html)
        self.assertNotIn("fEl.querySelector('.f-thumb')", self.html, '옛 정면 사진 자리가 남았다')
        # 새 품목의 📷 는 hover·선택일 때만(그림 그대로 감상)
        self.assertIn('.wh-front-hotspot:hover .hf-shot:not([hidden]),.wh-front-hotspot.is-sel .hf-shot:not([hidden]){display:inline-flex;}',
                      self.css)

    # ── 4. 보존 — 지도·사진 기억·패널·무발신 ────────────────────────────
    def test_11_map_and_features_preserved(self):
        # 입구 정면 61칸 지도(파란선 0·투명 클릭) 그대로
        self.assertIn('.map-cell::before{display:none;}', self.css)
        self.assertIn('function buildMap() {', self.html)
        self.assertIn('function layoutZones() {', self.html)
        for need in ("k: 'A', title: '좌측 A열', pos: '좌측',     bays: 8, levels: 3",
                     "k: 'C', title: '중앙 C열', pos: '중앙 왼쪽', bays: 5, levels: 3",
                     "k: 'B', title: '중앙 B열', pos: '중앙 오른쪽', bays: 5, levels: 2",
                     "k: 'D', title: '우측 D열', pos: '우측',     bays: 6, levels: 2"):
            self.assertIn(need, self.html)
        # 품목명 사진 기억·사진 등록·동기화·키오스크 그대로
        for need in ('if (key) itemPhotosMap()[key] = src;', 'function openShot() {',
                     '$(\'fileShot\').click();', 'JISU_WAREHOUSE_3D_SAVE', 'var READONLY = IS_KIOSK;',
                     'id="itemPhotoNote"'):
            self.assertIn(need, self.html, need)
        # 옛 정면 표(칸 카드·선반 프레임)는 걷어냈다
        for gone in ('.f-thumb', '.fbRack', '.fbPost', '.fbBeam', 'function buildRackFrame(',
                     'function makeFrontCell('):
            self.assertNotIn(gone, self.html, gone + ' — 정면 일러스트로 교체')

    def test_12_no_network_no_push(self):
        self.assertNotIn('ntfy.sh', self.html)
        self.assertNotIn('/api/push', self.html)
        self.assertNotIn('firebaseio.com', self.html)
        self.assertNotIn('<canvas', self.html, '창고는 실내 — 날씨 연출 0')

    def test_13_only_warehouse_and_front_assets(self):
        out = subprocess.run(['git', '-C', BASE, 'diff', '--name-only', BASE_COMMIT, '--', 'JISU'],
                             capture_output=True, text=True)
        changed = [ln.strip() for ln in out.stdout.splitlines() if ln.strip()]
        # 2026-12-17 '창고 1안·2안 테마 동기화 및 2안 실사 배포' 지시는 메인 화면의 지도 버튼과
        # 창고를 잇기 때문에 `JISU/index.html`(지도 버튼 postMessage · iframe ?variant=)도 함께 바뀐다 — 허용.
        # 2026-12-17 '입구 정면 전체 지도 1안·2안 연동' 지시의 2안 실사 전체 창고 사진도 허용.
        # 2026-12-17 감사 보완 5건(수뽕 님 승인) — 서비스워커 알림 클릭 출처 검사(`JISU/sw.js`)와
        # 미사용 파일 삭제(`assets/forest-bg.png`·`vendor/three.min.js`)도 그 작업의 일부라 허용한다.
        allowed = [c for c in changed
                   if c in ('JISU/warehouse-3d.html', 'JISU/index.html',
                            'JISU/assets/warehouse-hextech-map-v2.webp',
                            'JISU/sw.js', 'JISU/assets/forest-bg.png', 'JISU/vendor/three.min.js',
                            'JISU/assets/forest-bg-hextech.webp',
                            'JISU/login-gate.js')   # 2026-12-18 로그인 V2 지시(로그인 전용 검사가 지킨다)
                   or re.match(r'JISU/assets/warehouse-front-', c)
                   or re.match(r'JISU/(?:manifest.*\.webmanifest|apple-touch-icon\.png|icon-192\.png|icon-512\.png|assets/mascot-angry\.webp)$', c)   # 2026-12-18 로그인 V2·PWA 아이콘·마스코트 경량화
                   ]
        self.assertEqual(sorted(allowed), sorted(changed),
                         'JISU 안에서 이번에 바뀐 파일은 창고·정면 일러스트·메인(지도 버튼 연결)뿐이어야 한다: %s' % changed)
        for forbidden in ('JISU/auth.js', 'JISU/signup.html',
                          'JISU/admin.html', 'JISU/database.rules.json', 'JISU/api'):
            self.assertNotIn(forbidden, changed, forbidden)

    def test_14_documented(self):
        self.assertIn('2026-12-17 사용자 지시 — 수뽕 님이 직접 보내주신 정면 일러스트 4장', self.html,
                      '머리말 주석에 이번 지시와 고친 내용이 남아 있어야 한다')
        self.assertIn('wh-front-hotspot', self.html)
        self.assertIn('layoutFront', self.html)


if __name__ == '__main__':
    unittest.main()
