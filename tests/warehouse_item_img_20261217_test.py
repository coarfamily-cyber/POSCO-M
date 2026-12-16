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
BASE_COMMIT = '5f2857b'          # 이 지시 직전 커밋(파란선 제거 배포 + 검증 스크립트)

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

    # ── 1. 칸을 사진이 꽉 채운다 ─────────────────────────────────────────
    def test_01_photo_fills_cell(self):
        thumb = rule(self.css, '.f-thumb')
        self.assertIsNotNone(thumb, '.f-thumb 규칙이 없다')
        for need in ('position:absolute', 'inset:0', 'width:100%', 'height:100%',
                     'object-fit:cover', 'z-index:0'):
            self.assertIn(need, thumb, '칸을 사진이 꽉 채워야 한다 — ' + need)
        self.assertIn('.f-cell>*{position:relative;z-index:3;}', self.css,
                      '배지(번호·품목·수량)는 사진 위에 얹힌다')
        cell = rule(self.css, '.f-cell')
        self.assertIn('position:relative', cell, '칸은 사진의 기준 상자가 된다')
        self.assertIn('overflow:hidden', cell, '사진이 칸 밖으로 넘치지 않는다')
        # 칸 안 마크업 순서 — 사진이 먼저(바탕), 그 위에 배지들
        m = re.search(r"el\.innerHTML = '<img class=\"f-thumb\"[^;]+;", self.html)
        self.assertIsNotNone(m, '정면 칸 안에 사진 img 가 있어야 한다')
        inner = m.group(0)
        for part in ('class="f-id"', 'class="f-dot"', 'class="f-nm"', 'class="f-qty"', 'class="f-shot"'):
            self.assertIn(part, inner, part)

    def test_02_badges_on_photo(self):
        # 번호·품목·수량 = 크림 유리 배지(반투명) — 사진 위에서 읽힌다
        fid = rule(self.css, '.f-id')
        self.assertIn('rgba(255,253,246,.95)', fid, '칸번호는 크림 배지')
        fnm = rule(self.css, '.f-nm')
        self.assertIn('rgba(255,253,246,.95)', fnm, '품목명은 크림 배지')
        fqty = rule(self.css, '.f-qty')
        self.assertIn('border:1px solid rgba(184,145,47,.34)', fqty, '수량은 골드 테두리 배지')
        info = rule(self.css, '.f-info')
        self.assertIn('position:absolute', info, '아래 배지 묶음은 칸 아래에 붙는다')
        self.assertIn('.f-memo[hidden]{display:none;}', self.css)

    def test_03_empty_is_empty_shelf(self):
        self.assertIn('.f-cell[data-st="empty"]{background:linear-gradient(180deg,#fffefa,#f9f7ef);}', self.css)
        empty_after = rule(self.css, '.f-cell[data-st="empty"]::after')
        self.assertIsNotNone(empty_after, '빈칸은 빈 선반을 그린다')
        self.assertIn('repeating-linear-gradient', empty_after, '선반 널 줄')
        # 빈칸에는 사진을 넣지 않는다(JS)
        self.assertIn("if (kind === 'bay') return b.photos[0];", self.html)
        self.assertIn("if (!b || b.status === 'empty' || !normItem(b.item)) return 'none';", self.html)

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
        self.assertIn("shot.hidden = (kind !== 'miss');", self.html, '사진 없는 새 품목만 배지')
        self.assertIn("'<span class=\"f-shot\" hidden><span class=\"f-shot-ic\">📷</span>' +", self.html)
        self.assertIn("'<span class=\"f-shot-t\">사진 등록</span></span>';", self.html)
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
        self.assertIn("{ k: 'A', racks: [z('A')] },", self.html)
        self.assertIn("{ k: 'BC', racks: [z('C'), z('B')] },", self.html)
        self.assertIn("{ k: 'D', racks: [z('D')] }", self.html)
        # 지도 위 61칸은 그대로 투명(파란선 제거 유지)
        self.assertIn('.map-cell::before{display:none;}', self.css)
        mapcell = rule(self.css, '.map-cell')
        for need in ('background:none', 'border-color:transparent', 'box-shadow:none'):
            self.assertIn(need, mapcell)
        # 정면 입면도 선반 프레임(파란 기둥·주황 빔) 그대로
        self.assertIn('#4576be', self.css)
        self.assertIn('#e0913f', self.css)
        self.assertIn('.f-cell::before{width:2px;}', self.css)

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
        allowed = [c for c in changed if c == 'JISU/warehouse-3d.html' or re.match(r'JISU/assets/wh-item-', c)]
        self.assertEqual(sorted(allowed), sorted(changed), 'JISU 안에서 바뀐 파일은 창고·기본 품목 이미지뿐: %s' % changed)
        # 절대 건드리면 안 되는 파일
        for forbidden in ('JISU/index.html', 'JISU/auth.js', 'JISU/login-gate.js', 'JISU/signup.html',
                          'JISU/admin.html', 'JISU/database.rules.json'):
            self.assertNotIn(forbidden, changed, forbidden)

    def test_13_documented(self):
        self.assertIn('2026-12-17 사용자 지시 "좌측 A bc d 누르면 정면 입면도', self.html,
                      '머리말 주석에 이번 지시가 남아 있어야 한다')
        self.assertIn('`DATA.itemPhotos[품목명]`', self.html)


if __name__ == '__main__':
    unittest.main()
