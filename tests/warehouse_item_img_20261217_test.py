# -*- coding: utf-8 -*-
"""창고 배치도(JISU/warehouse-3d.html) 정적 검사 — 2026-12-17 '정면 입면도 품목별 이미지 기억·표시'

2026-12-17 수뽕 님 지시 (#50695)
  \"좌측 A bc d 누르면 정면 입면도 나오잖아 상단 메 입구정면 이미지처럼 a b c d 이미지로 정면에서
   보이게 했르면 하는데 각칸에 들어간 이미지는 기억하고 같은 이름이면 이미지 넣고 새로운 이름이면
   사진찍어서 등록하고 이런식\"
→ 정면 입면도(A·B·C·D) 각 칸을 그 품목 사진이 object-fit:cover 로 꽉 채우고, 칸번호·상태 점·품목명·
  수량은 크림 유리 배지로 이미지 위에 얹는다. 기본 품목은 창고 일러스트에서 크롭한
  `JISU/assets/wh-item-*.webp` 13종. 칸에서 사진을 찍어 등록하면 `DATA.itemPhotos[품목명]` 에
  기억되어 같은 이름의 다른 칸에 자동 적용(localStorage · 부모 동기화 페이로드 `itemPhotos`).
  사진이 없는 새 품목은 칸 가운데 `📷 사진 등록` 배지, 빈칸은 빈 선반.

운영 Firebase·푸시·CDN 에 접속하지 않는다(파일만 읽는다).
실제 렌더·조작 검증은 격리 Chromium(work/whitemimg_qa.py)으로 한다.

    python3 -m unittest tests.warehouse_item_img_20261217_test -v
"""
import glob, os, re, struct, subprocess, unittest

BASE = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
WH = os.path.join(BASE, 'JISU', 'warehouse-3d.html')
ASSETS = os.path.join(BASE, 'JISU', 'assets')
BASE_COMMIT = '9bb08d0'          # 이 지시(2026-12-17 창고 1안·2안 테마 동기화) 직전 커밋

ITEM_FILES = ['white-tonebag', 'kraft-tonebag', 'wood-crate', 'white-pack-tonebag', 'black-pallet',
              'brown-box', 'power-stretch-box', 'vinyl', 'white-wrap-pallet', 'kraft-pallet',
              'black-pallet-tall', 'silver-wrap', 'yellow-coil']


def read(p):
    with open(p, encoding='utf-8') as f:
        return f.read()


def rule(css, sel):
    m = re.search(re.escape(sel) + r'\s*\{([^}]*)\}', css)
    return m.group(1).replace('\n', ' ') if m else None


def webp_size(path):
    """WebP 파일의 실제 픽셀 크기(VP8/VP8L/VP8X)."""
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
        w = struct.unpack('<H', data[26:28])[0] & 0x3fff
        h = struct.unpack('<H', data[28:30])[0] & 0x3fff
        return (w, h)
    return None


class WarehouseItemImage(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.html = read(WH)
        cls.css = cls.html.split('</style>')[0]

    # ── 1. 등록 사진만 칸을 덮는다(2026-12-17 정면 일러스트 지시) ────────
    def test_01_photo_fills_cell(self):
        # 정면은 수뽕 님 정면 일러스트 위에 투명 클릭 영역만 얹는다 — 그 칸에 **사용자가 등록한 사진**이
        # 있을 때만 그 사진이 칸 영역을 cover 로 채운다(기본 조각 이미지 wh-item-* 는 덮지 않는다).
        ph = rule(self.css, '.wh-front-hotspot .hf-photo')
        self.assertIsNotNone(ph, '.hf-photo 규칙이 없다')
        for need in ('position:absolute', 'inset:0', 'width:100%', 'height:100%', 'object-fit:cover'):
            self.assertIn(need, ph, '사진이 칸 영역을 채워야 한다 — ' + need)
        hot = rule(self.css, '.wh-front-hotspot')
        self.assertIn('position:absolute', hot, '칸은 그림 위에 절대 배치된다')
        self.assertIn('overflow:hidden', hot, '사진이 칸 밖으로 넘치지 않는다')
        # 칸 안 마크업 — 번호 뱃지 · 사진 · 📷 배지
        m = re.search(r"el\.innerHTML = '<span class=\"hf-num\"></span>' \+[^;]+;", self.html)
        self.assertIsNotNone(m, '정면 칸 안에 번호·사진·📷 마크업이 있어야 한다')
        inner = m.group(0)
        for part in ('class="hf-num"', 'class="hf-photo"', 'class="hf-shot"'):
            self.assertIn(part, inner, part)

    def test_02_badges_on_photo(self):
        # 번호 = 아주 작고 은은한 반투명 뱃지(그림을 가리지 않게) — hover·선택에서 또렷해진다
        num = rule(self.css, '.wh-front-hotspot .hf-num')
        self.assertIn('rgba(255,250,236,.56)', num, '칸번호는 은은한 반투명 뱃지')
        self.assertIn('opacity:.80', num, '평상시엔 흐리게')
        strong = rule(self.css, '.wh-front-hotspot:hover .hf-num,.wh-front-hotspot.is-sel .hf-num')
        self.assertIn('opacity:1', strong, 'hover·선택 시 또렷하게')
        self.assertIn('#stage.hide-ids .wh-front-hotspot .hf-num{display:none;}', self.css,
                      '도구 › 칸번호 표시 끄기가 정면에도 적용된다')
        # 품목·수량·메모는 그림을 가리지 않도록 정면 칸에 두지 않는다(편집 패널·목록에서 본다)
        self.assertNotIn('.f-nm{', self.css, '그림 위 품목명 배지는 없앴다')
        self.assertIn('id="itemPhotoNote"', self.html)

    def test_03_empty_is_empty_shelf(self):
        # 빈칸은 일러스트 그대로(빈 선반이 그림에 이미 그려져 있다) — 사진도 📷 배지도 없다
        self.assertIn("if (!b || b.status === 'empty' || !normItem(b.item)) return 'none';", self.html)
        self.assertIn("var img = (kind === 'bay' || kind === 'item') ? bayImgSrc(b) : '';", self.html,
                      '기본 조각 이미지(기본값)는 그림을 덮지 않는다')
        self.assertIn("fEl.querySelector('.hf-shot').hidden = (kind !== 'miss');", self.html,
                      '빈칸·기본 이미지 칸에는 📷 배지를 띄우지 않는다')

    # ── 2. 기본 품목 이미지 13종 ────────────────────────────────────────
    def test_04_default_item_images_exist(self):
        for key in ITEM_FILES:
            p = os.path.join(ASSETS, 'wh-item-%s.webp' % key)
            self.assertTrue(os.path.isfile(p), '기본 품목 이미지가 없다: ' + p)
            self.assertGreater(os.path.getsize(p), 2000, '이미지가 너무 작다: ' + p)
        total = sum(os.path.getsize(p) for p in glob.glob(os.path.join(ASSETS, 'wh-item-*.webp')))
        self.assertLess(total, 400 * 1024, '기본 이미지 합계는 가볍게(400KB 이하): %d' % total)

    def test_05_default_item_images_3_4(self):
        for key in ITEM_FILES:
            size = webp_size(os.path.join(ASSETS, 'wh-item-%s.webp' % key))
            self.assertEqual(size, (360, 450), '3:4 로 크롭: %s %s' % (key, size))

    def test_06_default_map_covers_all_seed_items(self):
        # SEED 의 모든 품목 이름에 기본 이미지(또는 옛 이름 별칭)가 있어야 한다
        m = re.search(r'var SEED = \[(.*?)\n  \];', self.html, re.S)
        self.assertIsNotNone(m, 'SEED 표를 찾지 못했다')
        names = set(re.findall(r"\['[A-D]-\d+-\d+', '([^']*)'", m.group(1)))
        names.discard('')
        dict_block = re.search(r'var DEFAULT_ITEM_IMG = \{(.*?)\n  \};', self.html, re.S).group(1)
        alias_block = re.search(r'var ITEM_IMG_ALIAS = \{(.*?)\n  \};', self.html, re.S).group(1)
        keys = set(k.lower() for k in re.findall(r"'([^']+)':", dict_block))
        alias = set(k.lower() for k in re.findall(r"'([^']+)':", alias_block))
        missing = sorted(n for n in names if n.lower() not in keys and n.lower() not in alias)
        self.assertFalse(missing, '기본 이미지가 없는 SEED 품목: %s' % missing)
        # 사전에 적힌 파일은 실제로 있어야 한다
        for f in re.findall(r"'(wh-item-[a-z-]+\.webp)'", dict_block):
            self.assertTrue(os.path.isfile(os.path.join(ASSETS, f)), '없는 파일: ' + f)

    # ── 3. 품목명 기억(itemPhotos) ──────────────────────────────────────
    def test_07_item_photos_saved_and_synced(self):
        self.assertIn('itemPhotos: {} };\n  }', self.html, 'defaultData 에 itemPhotos')
        self.assertIn('itemPhotos: (obj.itemPhotos && typeof obj.itemPhotos === \'object\'', self.html,
                      'loadLocal 이 itemPhotos 를 읽는다')
        self.assertIn("var copy = { version: DATA.version, seededRev: SEED_REV, savedAt: DATA.savedAt, bays: [], itemPhotos: {} };",
                      self.html, '동기화 페이로드에 itemPhotos')
        self.assertIn('copy.itemPhotos[k] = v;', self.html)
        self.assertIn('obj.itemPhotos = mergedIp;', self.html, 'applyServer 가 itemPhotos 를 병합')
        self.assertIn('localStorage.setItem(LS_KEY, JSON.stringify(DATA));', self.html)
        # 품목명 키 정규화 — 앞뒤·중복 공백, 영문 대소문자 무시
        self.assertIn("function normItem(s) { return String(s == null ? '' : s).replace(/\\s+/g, ' ').trim(); }", self.html)
        self.assertIn('function itemKey(s) { return normItem(s).toLowerCase(); }', self.html)

    def test_08_same_name_auto_apply(self):
        # 우선순위 — 이 칸 사진 → 같은 이름 기억 사진 → 기본 이미지
        self.assertIn("""  function bayImgKind(b) {
    if (!b || b.status === 'empty' || !normItem(b.item)) return 'none';
    if (b.photos && b.photos.length) return 'bay';
    if (itemPhotoOf(b.item)) return 'item';
    if (defaultImgOf(b.item)) return 'default';
    return 'miss';""", self.html)
        # 사진 등록 → 품목명으로 기억 + 모든 칸 다시 그림
        self.assertIn('if (key) itemPhotosMap()[key] = src;', self.html)
        self.assertIn("toast('사진을 ‘' + normItem(bay.item) + '’ 품목으로 기억했습니다 · 같은 이름 칸에 자동 적용');", self.html)
        add = self.html[self.html.index('function addPhoto(src) {'):]
        self.assertIn('renderCells();', add[:add.index('function openShot')], '다른 같은 이름 칸도 즉시 갱신')
        # 기억 사진을 지우면 그 기억도 지운다
        self.assertIn('if (k2 && gone && itemPhotosMap()[k2] === gone) { delete itemPhotosMap()[k2]; forgot = true; }', self.html)

    def test_09_new_item_photo_badge(self):
        self.assertIn("fEl.querySelector('.hf-shot').hidden = (kind !== 'miss');", self.html, '사진 없는 새 품목만 배지')
        self.assertIn("'<span class=\"hf-shot\" hidden>📷</span>';", self.html)
        # 평상시엔 그림 그대로 — hover·선택일 때만 가운데 📷 가 보인다
        self.assertIn('.wh-front-hotspot:hover .hf-shot:not([hidden]),.wh-front-hotspot.is-sel .hf-shot:not([hidden]){display:inline-flex;}',
                      self.css)
        self.assertIn("""    shot.addEventListener('click', function (ev) {
      ev.stopPropagation();
      ev.preventDefault();
      selectBay(id);
      openShot();""", self.html, '칸 안 배지를 누르면 그 칸 사진 등록')
        self.assertIn('function openShot() {', self.html)
        self.assertIn("$('fileShot').click();", self.html)
        # 편집 패널 안내 — 등록된 사진 없음 · 📷 사진 찍어 등록
        self.assertIn("'<b>등록된 사진 없음</b>' +", self.html)
        self.assertIn('id="btnItemShot">📷 사진 찍어 등록', self.html)
        self.assertIn('id="itemPhotoNote"', self.html)
        # 모바일 카메라/앨범 입력은 그대로 연결
        self.assertIn('<input type="file" id="fileShot" accept="image/*" capture="environment" hidden>', self.html)
        self.assertIn('<input type="file" id="filePick" accept="image/*" hidden>', self.html)

    # ── 4. 보존 — 61칸·입구 정면·실내 ───────────────────────────────────
    def test_10_structure_preserved(self):
        for need in ("k: 'A', title: '좌측 A열', pos: '좌측',     bays: 8, levels: 3",
                     "k: 'C', title: '중앙 C열', pos: '중앙 왼쪽', bays: 5, levels: 3",
                     "k: 'B', title: '중앙 B열', pos: '중앙 오른쪽', bays: 5, levels: 2",
                     "k: 'D', title: '우측 D열', pos: '우측',     bays: 6, levels: 2"):
            self.assertIn(need, self.html)
        self.assertIn("{ k: 'A',  racks: ['A'] },", self.html)
        self.assertIn("{ k: 'BC', racks: ['B', 'C'] },", self.html)
        self.assertIn("{ k: 'D',  racks: ['D'] }", self.html)
        # 지도 위 61칸은 그대로 투명(파란선 제거 유지)
        self.assertIn('.map-cell::before{display:none;}', self.css)
        mapcell = rule(self.css, '.map-cell')
        for need in ('background:none', 'border-color:transparent', 'box-shadow:none'):
            self.assertIn(need, mapcell)
        # 정면 = 정면 일러스트 4장 + 투명 클릭 영역(그림 위에 격자선·바탕을 그리지 않는다)
        for z in ('A', 'B', 'C', 'D'):
            self.assertIn('assets/warehouse-front-%s.webp' % z, self.html, z)
        hot = rule(self.css, '.wh-front-hotspot')
        self.assertIn('background:transparent', hot)
        self.assertIn('border:0', hot)

    def test_11_no_network_no_weather(self):
        self.assertNotIn('ntfy.sh', self.html)
        self.assertNotIn('/api/push', self.html)
        self.assertNotIn('firebaseio.com', self.html)
        self.assertNotIn('<canvas', self.html, '창고는 실내 — 날씨 연출 0')
        self.assertNotIn('data-weather', self.html)

    def test_12_only_warehouse_and_item_assets(self):
        out = subprocess.run(['git', '-C', BASE, 'diff', '--name-only', BASE_COMMIT, '--', 'JISU'],
                             capture_output=True, text=True)
        changed = [ln.strip() for ln in out.stdout.splitlines() if ln.strip()]
        # 2026-12-17 '창고 1안·2안 테마 동기화' 지시로 `JISU/index.html`(지도 버튼 → 창고 ?variant=·postMessage)도 바뀔다 — 허용
        # 2026-12-17 '입구 정면 전체 지도 1안·2안 연동' 지시의 2안 실사 전체 창고 사진도 허용.
        # 2026-12-17 감사 보완 5건(수뽕 님 승인) — 서비스워커 알림 클릭 출처 검사(`JISU/sw.js`)와
        # 미사용 파일 삭제(`assets/forest-bg.png`·`vendor/three.min.js`)도 그 작업의 일부라 허용한다.
        allowed = [c for c in changed
                   if c in ('JISU/warehouse-3d.html', 'JISU/index.html',
                            'JISU/assets/warehouse-hextech-map-v2.webp',
                            'JISU/sw.js', 'JISU/assets/forest-bg.png', 'JISU/vendor/three.min.js',
                            'JISU/assets/forest-bg-hextech.webp',
                            'JISU/login-gate.js')   # 2026-12-18 로그인 V2 지시(로그인 전용 검사가 지킨다)
                   or re.match(r'JISU/assets/(wh-item-|warehouse-front-)', c)
                   or re.match(r'JISU/(?:manifest.*\.webmanifest|apple-touch-icon\.png|icon-192\.png|icon-512\.png|assets/mascot-angry\.webp)$', c)   # 2026-12-18 로그인 V2·PWA 아이콘·마스코트 경량화
                   ]
        self.assertEqual(sorted(allowed), sorted(changed), 'JISU 안에서 바뀐 파일은 창고·기본 품목 이미지·메인 연결뿐: %s' % changed)
        # 절대 건드리면 안 되는 파일
        for forbidden in ('JISU/auth.js', 'JISU/signup.html',
                          'JISU/admin.html', 'JISU/database.rules.json'):
            self.assertNotIn(forbidden, changed, forbidden)

    def test_13_documented(self):
        self.assertIn('2026-12-17 사용자 지시 "좌측 A bc d 누르면 정면 입면도', self.html,
                      '머리말 주석에 이번 지시가 남아 있어야 한다')
        self.assertIn('`DATA.itemPhotos[품목명]`', self.html)


if __name__ == '__main__':
    unittest.main()
