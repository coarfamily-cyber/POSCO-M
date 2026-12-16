# -*- coding: utf-8 -*-
"""창고 배치도 — 정면 입면도(A·B·C·D) 품목별 이미지 표시·기억 검증 (2026-12-17)

수뽕 님 지시
  \"좌측 A bc d 누르면 정면 입면도 나오잖아 상단 메 입구정면 이미지처럼 a b c d 이미지로 정면에서
   보이게 했르면 하는데 각칸에 들어간 이미지는 기억하고 같은 이름이면 이미지 넣고 새로운 이름이면
   사진찍어서 등록하고 이런식\" (#50695)

확인하는 것
  ① 좌측 A열 / 중앙 B·C열 / 우측 D열 정면 입면도 — 모든 적재 칸이 품목 사진을 object-fit:cover 로 꽉 채움
     (사진이 칸 상자와 같은 크기), 기본 품목은 assets/wh-item-*.webp 가 실제로 로드(naturalWidth>0)
  ② 칸번호·품목명·수량 배지가 칸 안에 있고 잘리지 않음(가로 넘침 0), 빈칸은 사진 없이 빈 선반
  ③ 핵심 시나리오: A-1-1 품목명을 '테스트 특수 코일' 로 → data-img=miss + `📷 사진 등록` 배지
     → 사진 등록 → itemPhotos['테스트 특수 코일'] 기억 → A-2-1 품목명을 같은 이름으로 → 자동 표시
     → 새로고침 후에도 유지(localStorage)
  ④ 부모 INIT(동기화) 로 받은 itemPhotos 도 적용, SAVE(운영 DB 쓰기) 0
  ⑤ 1920×1080 · 412×915 콘솔·페이지 예외 0, 가로 넘침 0, 라이브와 같은 화면 스크린샷

운영 Firebase·푸시·CDN 에 접속하지 않는다(모든 http(s) 요청 차단).
  LD_LIBRARY_PATH=/workspace/tmp/libs python3 work/whitemimg_qa.py
"""
import asyncio, json, os, re
from PIL import Image
from playwright.async_api import async_playwright

ROOT = '/workspace/repos/POSCO-M'
URL = os.environ.get('WH_URL') or ('file://' + ROOT + '/JISU/warehouse-3d.html')
OUT = '/workspace/downloads'
TMP = '/workspace/tmp/whitemqa'
os.makedirs(OUT, exist_ok=True)
os.makedirs(TMP, exist_ok=True)

RESULT = []


def check(name, ok, detail=''):
    RESULT.append({'name': name, 'ok': bool(ok), 'detail': str(detail)})
    print(('OK   ' if ok else 'FAIL ') + name + ((' — ' + str(detail)) if detail else ''))


def make_test_photo(path):
    """등록 시험용 사진 — 한눈에 구분되는 청록·주황 격자."""
    im = Image.new('RGB', (320, 400), (24, 120, 96))
    px = im.load()
    for y in range(400):
        for x in range(320):
            if ((x // 40) + (y // 40)) % 2 == 0:
                px[x, y] = (240, 150, 40)
    im.save(path)


CELL_JS = """() => {
  const out = {cells: [], bad: []};
  document.querySelectorAll('.fbBoard').forEach(b => {
    if (b.hidden) return;
    b.querySelectorAll('.f-cell').forEach(c => {
      const r = c.getBoundingClientRect();
      if (r.width < 2 || r.height < 2) return;
      const img = c.querySelector('.f-thumb');
      const id = c.querySelector('.f-id');
      const nm = c.querySelector('.f-nm');
      const qty = c.querySelector('.f-qty');
      const shot = c.querySelector('.f-shot');
      const st = getComputedStyle(img);
      const rec = {
        board: b.getAttribute('data-board'),
        id: c.getAttribute('data-id'),
        st: c.getAttribute('data-st'),
        kind: c.getAttribute('data-img'),
        box: [Math.round(r.width), Math.round(r.height)],
        shot: !shot.hidden,
        img: null
      };
      if (!img.hidden && img.getAttribute('src')) {
        const ir = img.getBoundingClientRect();
        rec.img = {
          src: img.getAttribute('src'),
          fit: st.objectFit,
          w: Math.round(ir.width), h: Math.round(ir.height),
          nat: img.naturalWidth,
          complete: img.complete
        };
      }
      /* 배지가 칸 밖으로 나가거나 잘리면 안 된다 */
      [['id', id], ['nm', nm], ['qty', qty]].forEach(([k, el]) => {
        const br = el.getBoundingClientRect();
        if (br.width && (Math.round(br.left) < Math.round(r.left) - 1 ||
            Math.round(br.right) > Math.round(r.right) + 1 ||
            Math.round(br.bottom) > Math.round(r.bottom) + 1)) {
          out.bad.push({id: rec.id, part: k, cell: [r.left, r.top, r.right, r.bottom],
                        badge: [br.left, br.top, br.right, br.bottom]});
        }
        if (el.scrollWidth > el.clientWidth + 2) out.bad.push({id: rec.id, part: k + '-scroll'});
      });
      out.cells.push(rec);
    });
  });
  return out;
}"""


async def main():
    photo = os.path.join(TMP, 'test-item.png')
    make_test_photo(photo)

    async with async_playwright() as p:
        browser = await p.chromium.launch(args=['--no-sandbox'])

        errors = []

        async def block(route):
            # 문서(file://)·로컬 자산·라이브(github.io)는 그대로, 운영 Firebase·푸시·CDN 만 차단
            u = route.request.url
            if u.startswith(('http://', 'https://')) and not u.startswith('https://coarfamily-cyber.github.io/'):
                await route.abort()
            else:
                await route.continue_()

        # ── 1920×1080 ─────────────────────────────────────────────────
        ctx = await browser.new_context(viewport={'width': 1920, 'height': 1080}, device_scale_factor=1)
        page = await ctx.new_page()
        page.on('console', lambda m: m.type == 'error' and errors.append('console: ' + m.text))
        page.on('pageerror', lambda e: errors.append('pageerror: ' + str(e)))
        await page.route(re.compile(r'^https?://'), block)
        await page.goto(URL)
        await page.wait_for_selector('#frontBoard .fbBoard', state='attached')
        await page.wait_for_timeout(400)

        # 기본 보기 = 입구 정면(전체)
        check('01 시작 화면은 입구 정면(전체)',
              await page.evaluate("() => document.querySelector('#stage').getAttribute('data-view')") == 'all')

        # ── ② 정면 입면도 3판: 사진이 칸을 꽉 채우는지 ──────────────
        for view, need in (('A', 24), ('BC', 25), ('D', 12)):
            await page.evaluate("(v) => window.__wh3d.view(v)", view)
            await page.wait_for_timeout(320)
            data = await page.evaluate(CELL_JS)
            cells = data['cells']
            loaded = [c for c in cells if c['st'] != 'empty']
            withimg = [c for c in loaded if c['img']]
            check('02-%s 정면 입면도 칸 수 %d' % (view, need), len(cells) == need, len(cells))
            check('03-%s 적재 칸 %d개 모두 사진이 칸을 채움' % (view, len(loaded)),
                  len(withimg) == len(loaded), '%d/%d' % (len(withimg), len(loaded)))
            badfit = [c['id'] for c in withimg
                      if c['img']['fit'] != 'cover'
                      or abs(c['img']['w'] - c['box'][0]) > 2 or abs(c['img']['h'] - c['box'][1]) > 2]
            check('04-%s 사진 cover + 칸 크기 일치' % view, not badfit, badfit[:5])
            broken = [c['id'] for c in withimg if not c['img']['complete'] or c['img']['nat'] < 2]
            check('05-%s 사진 13종이 실제 로드(깨진 img 0)' % view, not broken, broken[:5])
            check('06-%s 배지 잘림·가로 넘침 0' % view, not data['bad'], data['bad'][:3])
            kinds = {}
            for c in cells:
                kinds[c['kind']] = kinds.get(c['kind'], 0) + 1
            print('     kinds', view, kinds)
            if view == 'A':
                defaults = [c for c in cells if c['kind'] == 'default']
                check('07-A 기본 품목 이미지가 처음부터 채워짐', len(defaults) >= 20, len(defaults))
                check('08-A 빈칸은 사진 없이 빈 선반',
                      all(not c['img'] for c in cells if c['st'] == 'empty'),
                      [c['id'] for c in cells if c['st'] == 'empty'])

        # ── ③ 핵심 시나리오 ──────────────────────────────────────────
        await page.evaluate("() => window.__wh3d.view('A')")
        await page.wait_for_timeout(260)
        await page.click('.fbBoard[data-board="A"] .f-cell[data-id="A-1-1"]')
        await page.wait_for_timeout(200)
        check('10 A-1-1 선택 → 편집 패널',
              await page.evaluate("() => window.__wh3d.state.selected") == 'A-1-1')
        before_kind = await page.evaluate("() => window.__wh3d.imgKind('A-1-1')")
        await page.fill('#fItem', '테스트 특수 코일')
        await page.wait_for_timeout(220)
        kind1 = await page.evaluate("() => window.__wh3d.imgKind('A-1-1')")
        shot1 = await page.evaluate("""() => {
          const c = document.querySelector('.fbBoard[data-board="A"] .f-cell[data-id="A-1-1"]');
          return {shot: !c.querySelector('.f-shot').hidden,
                  txt: c.querySelector('.f-shot').textContent.trim(),
                  note: (document.querySelector('#itemPhotoNote')||{}).textContent || '',
                  img: !c.querySelector('.f-thumb').hidden};
        }""")
        check('11 새 품목 이름 → 등록된 사진 없음(사진 없음 + 📷 사진 등록 배지)',
              kind1 == 'miss' and shot1['shot'] and '📷' in shot1['txt'] and not shot1['img'],
              '%s → %s / %s' % (before_kind, kind1, shot1))
        check('12 편집 패널에 "등록된 사진 없음 · 📷 사진 찍어 등록"',
              '등록된 사진 없음' in shot1['note'] and '사진 찍어 등록' in shot1['note'], shot1['note'])

        # 사진 등록 (모바일 카메라·앨범과 같은 file input)
        await page.set_input_files('#fileShot', photo)
        await page.wait_for_timeout(1400)
        remembered = await page.evaluate("() => window.__wh3d.itemPhotos()")
        has_key = any('테스트 특수 코일' in k for k in remembered)
        check('13 사진 등록 → itemPhotos[테스트 특수 코일] 기억', has_key, list(remembered.keys()))
        kind2 = await page.evaluate("() => window.__wh3d.imgKind('A-1-1')")
        src_a11 = await page.evaluate("() => window.__wh3d.imgOf('A-1-1')")
        check('14 A-1-1 칸이 등록한 사진으로 채워짐', kind2 == 'bay' and src_a11.startswith('data:image'),
              '%s / %s…' % (kind2, src_a11[:22]))

        # 다른 칸(A-2-1 = A21) 이름을 같은 이름으로
        await page.click('.fbBoard[data-board="A"] .f-cell[data-id="A-2-1"]')
        await page.wait_for_timeout(180)
        await page.fill('#fItem', '테스트 특수 코일')
        await page.wait_for_timeout(320)
        kind3 = await page.evaluate("() => window.__wh3d.imgKind('A-2-1')")
        src_a21 = await page.evaluate("() => window.__wh3d.imgOf('A-2-1')")
        cell_a21 = await page.evaluate("""() => {
          const c = document.querySelector('.fbBoard[data-board="A"] .f-cell[data-id="A-2-1"]');
          const im = c.querySelector('.f-thumb');
          return {hidden: im.hidden, src: im.getAttribute('src'), nat: im.naturalWidth,
                  shot: !c.querySelector('.f-shot').hidden, nm: c.querySelector('.f-nm').textContent};
        }""")
        check('15 같은 이름 다른 칸(A-2-1)에 업로드 없이 자동 표시',
              kind3 == 'item' and cell_a21['src'] == src_a11 and not cell_a21['hidden'] and cell_a21['nat'] > 1,
              '%s / 일치=%s / %s' % (kind3, cell_a21['src'] == src_a11, cell_a21['nm']))
        check('16 자동 적용된 칸은 📷 사진 등록 배지가 사라짐', not cell_a21['shot'])

        # 품목명 앞뒤 공백·중복 공백도 같은 품목으로 기억되는지
        await page.click('.fbBoard[data-board="A"] .f-cell[data-id="A-3-1"]')
        await page.wait_for_timeout(150)
        await page.fill('#fItem', '  테스트   특수 코일  ')
        await page.wait_for_timeout(260)
        kind4 = await page.evaluate("() => window.__wh3d.imgKind('A-3-1')")
        check('17 공백만 다른 이름도 같은 품목 사진', kind4 == 'item', kind4)

        # ── ④ 새로고침(localStorage) 후 유지 ────────────────────────
        await page.wait_for_timeout(900)
        await page.reload()
        await page.wait_for_selector('#frontBoard .fbBoard', state='attached')
        await page.evaluate("() => window.__wh3d.view('A')")
        await page.wait_for_timeout(420)
        after = await page.evaluate("""() => ({
          kind: window.__wh3d.imgKind('A-2-1'),
          src: window.__wh3d.imgOf('A-2-1'),
          keys: Object.keys(window.__wh3d.itemPhotos()),
          stored: !!localStorage.getItem('posco_m_warehouse_3d_bays_v3')
        })""")
        check('18 새로고침 후에도 기억된 사진 유지',
              after['kind'] == 'item' and after['src'] == src_a11 and after['stored']
              and any('테스트 특수 코일' in k for k in after['keys']), after['keys'])

        # ── ⑤ PC 스크린샷 (좌측 A열 정면) ──────────────────────────
        await page.screenshot(path=os.path.join(OUT, 'posco-m-warehouse-frontA-img-pc-20261217.png'))
        await page.evaluate("() => window.__wh3d.view('BC')")
        await page.wait_for_timeout(320)
        await page.screenshot(path=os.path.join(OUT, 'posco-m-warehouse-frontBC-img-pc-20261217.png'))
        await page.evaluate("() => window.__wh3d.view('D')")
        await page.wait_for_timeout(320)
        await page.screenshot(path=os.path.join(OUT, 'posco-m-warehouse-frontD-img-pc-20261217.png'))

        # 가로 넘침
        check('19 PC 가로 넘침 0',
              await page.evaluate("() => document.documentElement.scrollWidth <= window.innerWidth + 1"))
        await ctx.close()

        # ── 412×915 (모바일) ────────────────────────────────────────
        mctx = await browser.new_context(viewport={'width': 412, 'height': 915}, device_scale_factor=2,
                                         is_mobile=True, has_touch=True)
        mpage = await mctx.new_page()
        mpage.on('console', lambda m: m.type == 'error' and errors.append('m-console: ' + m.text))
        mpage.on('pageerror', lambda e: errors.append('m-pageerror: ' + str(e)))
        await mpage.route(re.compile(r'^https?://'), block)
        await mpage.goto(URL)
        await mpage.wait_for_selector('#frontBoard .fbBoard', state='attached')
        await mpage.evaluate("() => window.__wh3d.view('A')")
        await mpage.wait_for_timeout(500)
        mdata = await mpage.evaluate(CELL_JS)
        mloaded = [c for c in mdata['cells'] if c['st'] != 'empty']
        mimg = [c for c in mloaded if c['img']]
        check('20-412 A열 적재 칸 모두 사진', len(mimg) == len(mloaded), '%d/%d' % (len(mimg), len(mloaded)))
        check('21-412 사진 cover + 칸 크기 일치',
              not [c['id'] for c in mimg if c['img']['fit'] != 'cover'
                   or abs(c['img']['w'] - c['box'][0]) > 2 or abs(c['img']['h'] - c['box'][1]) > 2])
        check('22-412 배지 잘림·넘침 0', not mdata['bad'], mdata['bad'][:3])
        check('23-412 가로 넘침 0',
              await mpage.evaluate("() => document.documentElement.scrollWidth <= window.innerWidth + 1"),
              await mpage.evaluate("() => document.documentElement.scrollWidth + '/' + window.innerWidth"))
        await mpage.screenshot(path=os.path.join(OUT, 'posco-m-warehouse-frontA-img-412-20261217.png'))
        await mpage.evaluate("() => window.__wh3d.view('BC')")
        await mpage.wait_for_timeout(420)
        await mpage.screenshot(path=os.path.join(OUT, 'posco-m-warehouse-frontBC-img-412-20261217.png'))
        # 폰에서 칸 안 사진 등록 배지가 눌리는지(파일 선택창 없이 클릭 경로만 확인)
        await mpage.evaluate("() => window.__wh3d.view('A')")
        await mpage.wait_for_timeout(300)
        await mpage.click('.fbBoard[data-board="A"] .f-cell[data-id="A-1-1"]')
        await mpage.fill('#fItem', '폰 신품목')
        await mpage.wait_for_timeout(250)
        mshot = await mpage.evaluate("""() => {
          const c = document.querySelector('.fbBoard[data-board="A"] .f-cell[data-id="A-1-1"]');
          const s = c.querySelector('.f-shot');
          const r = s.getBoundingClientRect(), cr = c.getBoundingClientRect();
          return {visible: !s.hidden, inside: r.left >= cr.left - 1 && r.right <= cr.right + 1,
                  txt: s.textContent.trim(), w: Math.round(r.width), cw: Math.round(cr.width),
                  sel: window.__wh3d.state.selected};
        }""")
        check('24-412 새 품목 칸에 📷 사진 등록 배지가 칸 안에 보임',
              mshot['visible'] and mshot['inside'] and '📷' in mshot['txt'], mshot)
        await mpage.screenshot(path=os.path.join(OUT, 'posco-m-warehouse-frontA-shot-412-20261217.png'))
        await mctx.close()

        # ── ⑥ 부모 INIT(동기화) — itemPhotos 적용 · SAVE 0 ─────────
        harness = os.path.join(TMP, 'embed.html')
        tiny = ('data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR4'
                'nGP4z8DwHwAFAAH/q842iQAAAABJRU5ErkJggg==')
        with open(harness, 'w', encoding='utf-8') as f:
            f.write("""<!doctype html><meta charset="utf-8"><body style="margin:0">
<iframe id="fr" src="%s" style="width:1600px;height:900px;border:0"></iframe>
<script>
window.SAVES = 0;
var $ = function (s) { return document.querySelector(s); };
function sendInit() {
  $("#fr").contentWindow.postMessage({type: 'JISU_WAREHOUSE_3D_INIT', db: true, rev: 3,
    data: JSON.stringify({version: 3, seededRev: 4, savedAt: Date.now(),
      itemPhotos: {'임베디드 코일': %s},
      bays: [{id: 'A-1-1', item: '임베디드 코일', shape: 'coil', qty: 9, unit: 'ROLL', status: 'normal', color: '#e6d878', memo: '', photos: []}]})},
    '*');
}
window.addEventListener('message', function (e) {
  if (e.data && e.data.type === 'JISU_WAREHOUSE_3D_READY') { sendInit(); }
  if (e.data && e.data.type === 'JISU_WAREHOUSE_3D_SAVE') { window.SAVES++; }
});
/* READY 를 놓쳐도 되도록 몇 번 더 시도 */
setTimeout(sendInit, 300); setTimeout(sendInit, 900);
</script></body>""" % (URL, json.dumps(tiny)))
        ectx = await browser.new_context(viewport={'width': 1700, 'height': 950})
        epage = await ectx.new_page()
        epage.on('pageerror', lambda e: errors.append('e-pageerror: ' + str(e)))
        await epage.route(re.compile(r'^https?://'), block)
        await epage.goto('file://' + harness)
        await epage.wait_for_timeout(1200)
        fr = epage.frames[1]
        emb = await fr.evaluate("""() => ({kind: window.__wh3d.imgKind('A-1-1'),
                                            src: window.__wh3d.imgOf('A-1-1'),
                                            db: window.__wh3d.dbLinked(),
                                            embedded: document.body.classList.contains('is-embedded')})""")
        saves = await epage.evaluate("() => window.SAVES")
        check('25 부모 INIT 의 itemPhotos 로 칸이 채워짐',
              emb['kind'] == 'item' and emb['src'] == tiny and emb['db'] and emb['embedded'], emb)
        check('26 동기화 화면에서 SAVE(운영 DB 쓰기) 0', saves == 0, saves)
        await ectx.close()
        await browser.close()

    check('27 콘솔·페이지 예외 0', not errors, errors[:4])

    with open(os.path.join(OUT, 'posco-m-warehouse-itemimg-20261217.json'), 'w', encoding='utf-8') as f:
        json.dump({'url': URL, 'results': RESULT}, f, ensure_ascii=False, indent=1)
    bad = [r for r in RESULT if not r['ok']]
    print('\n검사 %d · FAIL %d' % (len(RESULT), len(bad)))
    for r in bad:
        print('  FAIL', r['name'], r['detail'])
    return len(bad)


if __name__ == '__main__':
    raise SystemExit(1 if asyncio.run(main()) else 0)
