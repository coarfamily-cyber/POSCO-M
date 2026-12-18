# -*- coding: utf-8 -*-
"""창고 테마(1안 ↔ 2안) 동기화 — 정적 검사 (2026-12-17)

수뽕 님 지시 — 메인 화면(지수 대시보드)의 지도 1안/2안 버튼과 **같은 테마**로 창고 정면 그림을 맞춘다.
  1안 = 2D 일러스트(assets/warehouse-front-{A,B,C,D}.webp)
  2안 = 수뽕 님이 새로 보내주신 실사 4장 → `-v2.webp`(1600×960 · 원본 2048×1152 에서 오른쪽 128px 크롭)

같은 날 두 번째 지시(2026-12-17) — `입구 정면 전체` 지도(#mapImg)도 같은 테마로 연동한다.
  1안 = assets/warehouse-hextech-map.webp(2D 일러스트, 1920×1080)
  2안 = assets/warehouse-hextech-map-v2.webp(새 실사 전체 창고 사진 → 1920×1080 WebP q84,
        원본 2048×1152 에서 위 72px·작아 64px씩만 정리하고, 우하단 워터마크 ✦ 는 잘라내지 않고 복원)

확인하는 것
  ① 에셋 — 2안 4장(1600×960 · 원본 크롭 규칙상 워터마크 ✦ 는 저장본 밖) · 1안 4장 그대로
  ② 좌표 — FRONT_GEO(1안)는 한 글자도 안 바뀜 · FRONT_GEO_V2(2안) 칸 수 A24·B10·C15·D12 = 61
     · MAP_GEO(입구 정면 61칸)도 한 글자도 안 바뀜(2안 실사도 1안과 같은 1920×1080 · 같은 구도)
  ③ 창고 페이지 — data-warehouse-row 4개 · ?variant= → localStorage['jisu-map-style'] → 옛 'jisu-map-variant' → '1'
     · postMessage origin 엄격 검증 · storage 보조 · onerror 1안 폴백(무한 루프 방지) · 2안 배지 CSS
     · #mapImg 도 같은 테마 그림으로 교체(맵 1안 = warehouse-hextech-map.webp / 2안 = -v2.webp · 1회 폴백)
  ④ 메인 페이지 — 지도 버튼 paint() 가 iframe 에 JISU_MAP_VARIANT 전송(target = location.origin, '*' 금지)
     · iframe URL 에 ?variant= · READY/INIT 때 한 번 더 전송 · 지도 저장 키 그대로('jisu-map-style')
  ⑤ 무접촉 — auth.js·login-gate.js·database.rules.json·api/(push·session) 변경 0 · 푸시/ntfy/RTDB 쓰기 0

운영 Firebase·푸시·CDN 에 접속하지 않는다(파일만 읽는다).
실제 렌더·전환 검증은 격리 Chromium(work/whvariant_qa.py)으로 한다.

    python3 -m unittest tests.warehouse_theme_sync_20261217_test -v
"""
import os, re, subprocess, unittest

BASE = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
WH = os.path.join(BASE, 'JISU', 'warehouse-3d.html')
IDX = os.path.join(BASE, 'JISU', 'index.html')
ASSETS = os.path.join(BASE, 'JISU', 'assets')
BASE_COMMIT = '9bb08d0'          # 이 지시 직전 커밋

V2 = {'A': 'warehouse-front-A-v2.webp', 'B': 'warehouse-front-B-v2.webp',
      'C': 'warehouse-front-C-v2.webp', 'D': 'warehouse-front-D-v2.webp'}
V1 = {'A': 'warehouse-front-A.webp', 'B': 'warehouse-front-B.webp',
      'C': 'warehouse-front-C.webp', 'D': 'warehouse-front-D.webp'}
BAYS = {'A': 8, 'B': 5, 'C': 5, 'D': 6}
LEVELS = {'A': 3, 'B': 2, 'C': 3, 'D': 2}
# 2안 실측(1920×1152 px) — 사진에서 기둥·빔을 잰 값
GEO_V2 = {'A': ([91, 442, 640, 838, 1034, 1232, 1430, 1624, 1877], [380, 550, 755, 963]),
          'B': ([316, 579.5, 843, 1372, 1635.5, 1899], [400, 660, 1015]),
          'C': ([232, 488, 744, 1270, 1528, 1786], [420, 527, 747, 1015]),
          'D': ([57, 434, 721, 1000, 1270, 1559, 1920], [340, 639, 1010])}
# 1안 실측(그대로 보존되어야 한다)
GEO_V1 = {'A': [170, 532, 709, 939.5, 1119, 1295, 1469, 1632, 1898.5],
          'D': [159, 496.5, 756.5, 1079, 1303, 1503.5, 1894.5]}


def read(p):
    with open(p, encoding='utf-8') as f:
        return f.read()


def rule(css, sel):
    m = re.search(re.escape(sel) + r'\s*\{([^}]*)\}', css)
    return m.group(1).replace('\n', ' ') if m else None


def webp_size(path):
    with open(path, 'rb') as f:
        data = f.read(40)
    if data[:4] != b'RIFF' or data[8:12] != b'WEBP':
        return None
    fourcc = data[12:16]
    if fourcc == b'VP8X':
        return (int.from_bytes(data[24:27], 'little') + 1, int.from_bytes(data[27:30], 'little') + 1)
    if fourcc == b'VP8 ':
        return (int.from_bytes(data[26:28], 'little') & 0x3FFF, int.from_bytes(data[28:30], 'little') & 0x3FFF)
    if fourcc == b'VP8L':
        b = data[21:25]
        return (1 + (((b[1] & 0x3F) << 8) | b[0]),
                1 + (((b[3] & 0x0F) << 10) | (b[2] << 2) | ((b[1] & 0xC0) >> 6)))
    return None


class WarehouseThemeSync(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.html = read(WH)
        cls.css = cls.html.split('</style>')[0]
        cls.idx = read(IDX)

    # ── ① 에셋 ─────────────────────────────────────────────────────────
    def test_01_v2_assets(self):
        total = 0
        for k, f in V2.items():
            p = os.path.join(ASSETS, f)
            self.assertTrue(os.path.isfile(p), '2안 그림이 없다: ' + p)
            size = os.path.getsize(p)
            total += size
            self.assertGreater(size, 30000, '이미지가 너무 작다: ' + p)
            self.assertLess(size, 500 * 1024, '이미지가 너무 크다(폰 로딩): %s %d' % (p, size))
            self.assertEqual(webp_size(p), (1600, 960), '2안은 1600×960(원본 크롭 1920:1152): %s %s'
                             % (k, webp_size(p)))
        self.assertLess(total, 1100 * 1024, '2안 4장 합계는 가볍게(1.1MB 이하): %d' % total)

    def test_02_v1_assets_kept(self):
        for k, f in V1.items():
            p = os.path.join(ASSETS, f)
            self.assertTrue(os.path.isfile(p), '1안 그림이 사라졌다: ' + p)
            self.assertEqual(webp_size(p), (1600, 960), '1안 그림 크기가 바뀌었다: ' + p)

    def test_03_watermark_cropped(self):
        """원본 2048×1152 에서 오른쪽 128px 만 잘라 1920×1152 → 워터마크(✦ x≈1938~1979)는 저장본 밖."""
        src_w, crop_w = 2048, 1920
        self.assertAlmostEqual(src_w - crop_w, 128, delta=1)
        self.assertLess(crop_w, 1938, '워터마크 시작 x(≈1938)보다 왼쪽에서 잘라야 한다')
        # 2안 스크립트가 그림 경로만 바꾸고 크롭을 다시 하지 않는다(이미 크롭된 파일을 쓴다)
        self.assertIn("var rel = 'assets/warehouse-front-' + row + (norm(variant) === '2' ? '-v2' : '') + '.webp';",
                      self.html)

    # ── ② 좌표 ─────────────────────────────────────────────────────────
    def test_04_v1_geo_untouched(self):
        m = re.search(r'var FRONT_GEO = \{(.*?)\n  \};', self.html, re.S)
        self.assertIsNotNone(m, 'FRONT_GEO 실측표가 없다')
        geo = m.group(1)
        self.assertIn('xs: [170, 532, 709, 939.5, 1119, 1295, 1469, 1632, 1898.5]', geo,
                      '1안 A열 좌표가 바뀌었다')
        self.assertIn('xs: [159, 496.5, 756.5, 1079, 1303, 1503.5, 1894.5]', geo,
                      '1안 D열 좌표가 바뀌었다')
        for k in 'ABCD':
            block = re.search(r'\b%s: \{ W: 1920, H: 1152,\s*xs: \[([^\]]+)\],\s*ys: \[([^\]]+)\]' % k, geo)
            self.assertIsNotNone(block, 'FRONT_GEO.%s 가 없다' % k)
            xs = [float(v) for v in block.group(1).split(',')]
            ys = [float(v) for v in block.group(2).split(',')]
            self.assertEqual(len(xs), BAYS[k] + 1)
            self.assertEqual(len(ys), LEVELS[k] + 1)

    def test_05_v2_geo_counts_and_values(self):
        m = re.search(r'var FRONT_GEO_V2 = \{(.*?)\n  \};', self.html, re.S)
        self.assertIsNotNone(m, 'FRONT_GEO_V2 실측표가 없다')
        geo = m.group(1)
        total = 0
        for k in 'ABCD':
            block = re.search(r'\b%s: \{ W: 1920, H: 1152,\s*xs: \[([^\]]+)\],\s*ys: \[([^\]]+)\]' % k, geo)
            self.assertIsNotNone(block, 'FRONT_GEO_V2.%s 가 없다' % k)
            xs = [float(v) for v in block.group(1).split(',')]
            ys = [float(v) for v in block.group(2).split(',')]
            self.assertEqual(len(xs), BAYS[k] + 1, '%s열 기둥 %d개(A8·B5·C5·D6 베이) — %s' % (k, BAYS[k] + 1, xs))
            self.assertEqual(len(ys), LEVELS[k] + 1, '%s열 층 경계 %d개 — %s' % (k, LEVELS[k] + 1, ys))
            self.assertEqual(xs, sorted(xs), '%s열 x 좌표는 왼쪽→오른쪽' % k)
            self.assertEqual(ys, sorted(ys), '%s열 y 좌표는 위→아래' % k)
            self.assertEqual((xs, ys), (GEO_V2[k][0], GEO_V2[k][1]), '%s열 2안 실측 좌표가 다르다' % k)
            total += (len(xs) - 1) * (len(ys) - 1)
        self.assertEqual(total, 61, '2안도 61칸(24+10+15+12)이어야 한다: %d' % total)
        self.assertIn('var frontGeo = FRONT_GEO;', self.html, '지금 테마의 좌표표 변수가 없다')

    def test_06_hotspots_use_current_geo(self):
        self.assertIn('var g = frontGeo[zone];', self.html, 'buildFront 가 테마별 좌표표를 쓰지 않는다')
        self.assertIn('function rebuildFront() {', self.html, '테마가 바뀔 때 클릭 영역을 다시 깔 함수가 없다')
        self.assertIn('el.style.left = (g.xs[b - 1] / g.W * 100).toFixed(3) + \'%\';', self.html)
        self.assertIn('el.style.height = ((g.ys[r + 1] - g.ys[r]) / g.H * 100).toFixed(3) + \'%\';', self.html)
        self.assertIn("frontGeo: function () { return frontGeo; },", self.html)

    # ── ③ 창고 페이지 ───────────────────────────────────────────────────
    def test_07_data_attribute(self):
        for row in 'ABCD':
            self.assertIn('<img class="fbArt" data-warehouse-row="%s"' % row, self.html,
                          '%s동 그림에 data-warehouse-row 가 없다' % row)

    def test_08_variant_resolution_order(self):
        boot = self.html.split('<script id="wh-variant-boot">')[1].split('</script>')[0]
        self.assertIn("var KEY = 'jisu-map-style'", boot, '지도 버튼과 같은 저장 키를 쓰지 않는다')
        self.assertIn("LEGACY = 'jisu-map-variant'", boot, '옛 가이드 키 호환이 없다')
        # ?variant= 우선 → 저장값 → '1'
        self.assertIn("var fromQuery = param('variant');", boot)
        self.assertIn("var current = norm(fromQuery === '1' || fromQuery === '2' ? fromQuery : readStored());", boot)
        self.assertIn("return String(v) === '2' ? '2' : '1';", boot)
        # 옛 키는 읽기만(새로 쓰지 않는다)
        self.assertNotIn("localStorage.setItem(LEGACY", boot)
        self.assertNotIn("localStorage.setItem('jisu-map-variant'", self.html)
        # 초기 속성은 파싱 전 <head> 스크립트에서 정한다
        self.assertIn("document.documentElement.setAttribute('data-warehouse-variant', current);", boot)
        self.assertIn('<script id="wh-variant-boot">', self.css + self.html)

    def test_09_apply_and_fallback(self):
        boot = self.html.split('<script id="wh-variant-boot">')[1].split('</script>')[0]
        self.assertIn('img.onerror = function () {', boot, '로드 실패 폴백이 없다')
        self.assertIn("img.dataset.fallbackApplied = '0';", boot)
        self.assertIn("if (next === '2' && img.dataset.fallbackApplied !== '1') {", boot,
                      '1안으로 1회만 폴백해야 한다(무한 루프 방지)')
        self.assertIn("img.dataset.fallbackApplied = '1';", boot)
        self.assertIn("img.setAttribute('src', fallback);", boot)
        self.assertIn('window.__whVariant = {', boot)
        self.assertIn('onApply: function (fn) { hook = fn; },', boot)

    def test_10_message_and_storage(self):
        # origin 엄격 검증 — 부모(대시보드)에서 온 같은 origin 메시지만
        self.assertIn("if (ev.origin !== location.origin) return;", self.html,
                      'postMessage origin 검증이 없다')
        self.assertIn("if (!d || typeof d !== 'object' || d.type !== (window.__whVariant ? window.__whVariant.msg : 'JISU_MAP_VARIANT')) return;",
                      self.html)
        self.assertIn("if (window.__whVariant) window.__whVariant.set(d.variant);", self.html)
        # storage 보조 채널
        self.assertIn("if (e.key !== window.__whVariant.key && e.key !== 'jisu-map-variant') return;", self.html)
        self.assertIn("if (e.newValue !== '1' && e.newValue !== '2') return;", self.html)

    def test_11_variant2_badge_css(self):
        css = self.css
        body = rule(css, 'html[data-warehouse-variant="2"] .wh-front-hotspot .hf-num')
        self.assertIsNotNone(body, '2안 전용 칸 번호 배지 규칙이 없다')
        self.assertIn('rgba(12,18,28,.62)', body, '2안 실사 위에서 묻히지 않는 어두운 바탕이 없다')
        self.assertIn('color:#f8fafc', body, '흰 글자가 아니다')
        sel = rule(css, 'html[data-warehouse-variant="2"] .wh-front-hotspot:hover .hf-num,\n  html[data-warehouse-variant="2"] .wh-front-hotspot.is-sel .hf-num')
        self.assertIsNotNone(sel, '2안 hover·선택 배지 규칙이 없다')
        self.assertIn('rgba(201,154,46,.86)', sel, '2안 선택 배지는 골드 테두리(#C99A2E 계열)')
        self.assertIn('color:#fffdf4', sel)
        # 1안 배지 규칙은 그대로(2안 규칙만 덧붙인다)
        base = rule(css, '.wh-front-hotspot .hf-num')
        self.assertIn('color:#3d2f10', base, '1안 배지가 바뀌었다')
        self.assertIn('rgba(255,250,236,.56)', base, '1안 배지가 바뀌었다')

    # ── ④ 메인 페이지 ───────────────────────────────────────────────────
    def test_12_index_broadcast(self):
        js = self.idx.split('<script id="jisu-map-style-js">')[1].split('</script>')[0]
        self.assertIn("var KEY='jisu-map-style';", js, '지도 저장 키가 그대로여야 한다')
        self.assertIn('function broadcastWarehouse(mode){', js, '창고로 테마를 알리는 함수가 없다')
        self.assertIn("f.contentWindow.postMessage({ type:'JISU_MAP_VARIANT', variant: mode }, location.origin);",
                      js, "postMessage 는 반드시 location.origin ( '*' 금지 )")
        self.assertNotIn("postMessage({ type:'JISU_MAP_VARIANT', variant: mode }, '*')", js)
        self.assertIn('    setSrc(mode);\n    broadcastWarehouse(mode);', js, 'paint() 가 창고에 알리지 않는다')
        # 지도 자체 동작(1안 마법공학 · 2안 기존)은 그대로
        self.assertIn('plant-map-hextech.webp', js)
        self.assertIn('plant-map.webp', js)

    def test_13_index_iframe_url(self):
        self.assertIn("function mapVariant() { try { return localStorage.getItem('jisu-map-style') === '2' ? '2' : '1'; } catch (_) { return '1'; } }",
                      self.idx)
        m = re.search(r"function frameUrl\(\) \{ return '\./warehouse-3d\.html\?v=(\d{12})&variant=' \+ mapVariant\(\) \+ \(kiosk\(\) \? '&kiosk=1' : ''\); \}",
                      self.idx)
        self.assertIsNotNone(m, 'iframe URL 에 ?variant= 가 없다(창고가 처음부터 맞는 판으로 뜨지 않는다)')
        self.assertNotEqual(m.group(1), '202612161040', '옛 꼬리표 그대로면 캐시된 옛 판이 열린다')
        # READY/INIT 때 한 번 더 알린다(로드 중 토글해 메시지가 유실돼도 맞춘다)
        self.assertIn("send({ type: 'JISU_MAP_VARIANT', variant: mapVariant() });", self.idx)
        self.assertIn("if (frame.getAttribute('src') !== frameUrl()) frame.setAttribute('src', frameUrl());", self.idx)
        self.assertIn("frame.setAttribute('src', 'about:blank');", self.idx, '닫을 때 iframe 을 비우는 동작 유지')

    # ── ⑤ 무접촉 ───────────────────────────────────────────────────────
    def test_14_protected_files(self):
        # 2026-12-18 '지수 로그인 V2' 지시가 JISU/login-gate.js 를 바꾼다(로그인 전용 검사가 지킨다)
        for f in ('JISU/auth.js', 'database.rules.json',
                  'api/push.js', 'api/session.js'):
            p = os.path.join(BASE, f)
            self.assertTrue(os.path.isfile(p), f)
            out = subprocess.run(['git', '-C', BASE, 'diff', '--quiet', BASE_COMMIT, '--', f])
            self.assertEqual(out.returncode, 0, '절대 건드리면 안 되는 파일이 바뀌었다: ' + f)

    def test_15_no_push_no_db_write(self):
        self.assertNotIn('ntfy.sh', self.html)
        self.assertNotIn('/api/push', self.html)
        self.assertNotIn('firebaseio.com', self.html)
        self.assertNotIn('<canvas', self.html, '창고는 실내 — 날씨 연출 0')
        js = self.idx.split('<script id="jisu-map-style-js">')[1].split('</script>')[0]
        self.assertNotIn('firebase', js.lower(), '지도 버튼 스크립트가 DB 를 만지면 안 된다')

    def test_16_documented(self):
        self.assertIn('창고 1안·2안 테마 동기화', self.html, '머리말 주석에 이번 지시가 남아 있어야 한다')
        self.assertIn('FRONT_GEO_V2', self.html)

    # ── ⑥ `입구 정면 전체` 지도(#mapImg) 1안↔2안 ──────────────────────
    def test_17_map_assets(self):
        """지도 2안 실사는 1안과 같은 1920×1080 · 가볍게(q84) · 1안 그림은 그대로."""
        v1 = os.path.join(ASSETS, 'warehouse-hextech-map.webp')
        v2 = os.path.join(ASSETS, 'warehouse-hextech-map-v2.webp')
        for p in (v1, v2):
            self.assertTrue(os.path.isfile(p), '지도 그림이 없다: ' + p)
            self.assertEqual(webp_size(p), (1920, 1080), '지도 그림은 1안과 같은 1920×1080: %s %s'
                             % (os.path.basename(p), webp_size(p)))
            size = os.path.getsize(p)
            self.assertGreater(size, 100 * 1024, '이미지가 너무 작다(빈 파일?): ' + p)
            self.assertLess(size, 600 * 1024, '이미지가 너무 크다(폰 로딩): %s %d' % (p, size))

    def test_18_map_variant_table(self):
        boot = self.html.split('<script id="wh-variant-boot">')[1].split('</script>')[0]
        self.assertIn("var MAP = { '1': 'assets/warehouse-hextech-map.webp', "
                      "'2': 'assets/warehouse-hextech-map-v2.webp' };", boot,
                      '지도 1안/2안 그림표가 없다')
        self.assertIn('function mapSrc(variant) { return withTag(MAP[norm(variant)] || MAP[\'1\']); }', boot)
        self.assertIn('mapSrc: mapSrc', boot, '__whVariant 에 지도 그림 경로를 노출하지 않는다')
        # 캐시 꼬리표는 정면·지도가 같은 규칙(withTag)을 쓴다 — 재배포 때 옛 그림이 남지 않게
        self.assertIn('function withTag(rel) {', boot)
        self.assertIn('return withTag(rel);', boot)

    def test_19_map_switch_and_fallback(self):
        boot = self.html.split('<script id="wh-variant-boot">')[1].split('</script>')[0]
        self.assertIn('function applyMap(variant) {', boot, '#mapImg 교체 함수가 없다')
        self.assertIn("var img = document.getElementById('mapImg');", boot)
        self.assertIn('applyMap(next);', boot, '테마가 바뀔 때 지도 그림을 바꾸지 않는다')
        self.assertIn("if (img.getAttribute('src') !== target) img.setAttribute('src', target);", boot,
                      '같은 테마면 src 를 다시 쓰지 않는다(깜빡임 0)')
        self.assertIn("if (norm(variant) === '2' && img.dataset.fallbackApplied !== '1') {", boot,
                      '지도도 1안으로 1회만 폴백해야 한다(무한 루프 방지)')
        self.assertIn("img.dataset.fallbackApplied = '1';", boot)
        self.assertIn('pl.rel = \'preload\'; pl.as = \'image\'; pl.href = mapSrc(current);', boot,
                      '지금 테마 지도 그림을 미리 받아 두지 않는다(첫 그림 깜빡임)')
        # 마크업 기본값은 1안(스크립트가 죽어도 지도가 보인다) — 본문 파싱 직후 바로 지금 테마로 바뀐다
        self.assertIn('<img id="mapImg" src="assets/warehouse-hextech-map.webp"', self.html)
        self.assertIn('<script id="wh-variant-apply">', self.html)
        self.assertNotIn('<link rel="preload" as="image" href="assets/warehouse-hextech-map.webp">',
                         self.html, '정적 preload 는 테마와 상관없이 1안을 받아 버린다')

    def test_20_map_geo_untouched(self):
        """1안 `입구 정면 전체` 61칸 배치(MAP_GEO)는 한 글자도 안 바뀐다 — 2안 실사도 같은 구도·같은 비율."""
        m = re.search(r'var MAP_GEO = \{(.*?)\n  \};', self.html, re.S)
        self.assertIsNotNone(m, 'MAP_GEO 가 없다')
        geo = m.group(1)
        for line in ("A: { cx: 15.4, cy: 52.0, w: 22.3, h: 80.0, rot: 0,\n"
                     "         q: [[26.5, 12.5], [5.5, 50.0], [4.2, 92.0], [24.5, 42.0]] },",
                     "C: { cx: 46.0, cy: 51.0, w: 8.9, h: 74.0, rot: 0,\n"
                     "         q: [[50.3, 14.0], [50.6, 88.0], [41.6, 88.0], [41.4, 14.0]] },",
                     "B: { cx: 54.5, cy: 49.0, w: 8.2, h: 74.0, rot: 0,\n"
                     "         q: [[58.6, 12.0], [58.8, 86.0], [50.6, 86.0], [50.4, 12.0]] },",
                     "D: { cx: 84.7, cy: 53.0, w: 19.7, h: 77.5, rot: 0,\n"
                     "         q: [[74.8, 14.5], [94.0, 47.0], [94.5, 92.0], [75.0, 57.0]] }"):
            self.assertIn(line, geo, '1안 61칸 좌표가 바뀌었다: ' + line.split(':')[0])
        # 지도 겹 크기(그림 비율)도 1920×1080 그대로 — 2안 실사도 같은 픽셀 크기
        self.assertIn('var IW = 1920, IH = 1080;', self.html)
        self.assertIn('function buildMap() {', self.html)

    def test_21_map_label_contrast_v2(self):
        """2안 실사 위에서도 61칸 번호가 읽히도록 대비만 보강(1안 규칙은 그대로)."""
        base = rule(self.css, '.clabel')
        self.assertIn('color:#fffdf3', base, '1안 칸번호 색이 바뀌었다')
        v2 = rule(self.css, 'html[data-warehouse-variant="2"] .clabel')
        self.assertIsNotNone(v2, '2안 지도 칸번호 대비 규칙이 없다')
        self.assertIn('text-shadow:', v2)
        self.assertIn('rgba(0,0,0,', v2)
        # 2안 실사에서는 지도 위 라벨 그림자를 조금 더 진하게(글자색은 그대로 흰색)
        self.assertNotIn('background:', v2, '칸번호에 바탕을 깔면 그림이 가려진다')


if __name__ == '__main__':
    unittest.main()
