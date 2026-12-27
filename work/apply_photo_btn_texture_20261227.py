# -*- coding: utf-8 -*-
"""POSCO-M JISU — 모든 PHOTO 버튼 실버-그레이 임파스토 텍스처 적용 (2026-12-27)

대상: JISU/index.html 단일 파일
  · 정적 버튼 5개: #obCamBtn(출고) · #ibCamBtn(입고) · #pitchTopPhotoBtn(피치 상단) · #pitchPhotoBtn(피치 로그) · #tbmPhotoBtn(TBM)
  · 동적 버튼 11개: .expand-card .cmd-slot 로 생성되는 .ob-photo-sq-btn (환경·포장2동·포장3동·생산 A~H)
  · CSS 선택자는 photo-btn-textured + 기존 클래스(.ob-photo-sq-btn · .pitch-photo-btn · .tbm-photo-btn · .inbound-photo-btn)를 모두 포함

텍스처: attachments/2026-12-27/14713-...jpg → top 0.25 크롭 · 200×200 · WebP q76 · data URI 인라인
스타일: 14719 레퍼런스 — 실버-그레이 임파스토 배경 · 진한 차콜 볼드 글씨 · 은은한 내부 하이라이트/하단 음영 베벨 ·
        차분한 드롭 섀도우 · 네온/글로우 없음 · 이미지 실패 시 #b4b7bc 단색 폴백
"""
import base64, io, os, re, sys
from PIL import Image

ROOT = '/workspace/repos/POSCO-M'
SRC_HTML = os.path.join(ROOT, 'JISU', 'index.html')
TEX_SRC = '/workspace/attachments/2026-12-27/14713-ae2d0d5dd04e40b086f60d582436505f.jpg'
STYLE_ID = 'jisu-photo-btn-texture-css'
GUARD = ':not(' + '#jisuPhotoTex' * 8 + ')'
SELS = ['.photo-btn-textured' + GUARD, '.ob-photo-sq-btn' + GUARD, '.pitch-photo-btn' + GUARD,
        '.tbm-photo-btn' + GUARD, '.inbound-photo-btn' + GUARD]


def build_texture_uri():
    im = Image.open(TEX_SRC).convert('RGB')
    w, h = im.size
    size = min(w, h)
    top = int((h - size) * 0.25)   # 14719 레퍼런스처럼 좌상단 어두운 붓결 + 밝은 가운데가 살아나는 크롭
    sq = im.crop((0, top, size, top + size)).resize((200, 200), Image.Resampling.LANCZOS)
    buf = io.BytesIO()
    sq.save(buf, format='WEBP', quality=76, method=6)
    raw = buf.getvalue()
    uri = 'data:image/webp;base64,' + base64.b64encode(raw).decode('ascii')
    return uri, len(raw)


def build_css(uri):
    base_sel = ',\n'.join(SELS)
    hover_sel = ',\n'.join(s + ':hover' for s in SELS)
    active_sel = ',\n'.join(s + ':active' for s in SELS)
    focus_sel = ',\n'.join(s + ':focus-visible' for s in SELS)
    css = f'''
<style id="{STYLE_ID}">
/* 2026-12-27 수뽕 님 지시 — 입고뿐 아니라 모든 PHOTO 버튼에 실버-그레이 임파스토 텍스처 적용
   · 원본 14713.jpg(998×1169) → top 0.25 크롭 · 200×200 WebP(q76) data URI 인라인
   · 레퍼런스 14719: 실버-그레이 텍스처 · 진한 차콜 볼드 글씨 · 은은한 내부 하이라이트/하단 음영 베벨 · 차분한 드롭 섀도우
   · 네온 테두리·발광 없음 · 이미지 로드 실패 시 #b4b7bc 단색 폴백
   · 크기·위치·아랫선 정렬·z-index·클릭 핸들러는 건드리지 않는다(배경·글씨·베벨만).
   · 기존 테마 !important 덮어쓰기(:not(#z1#z2#z3#z4#z5)·ib-night-glow 최대 6 id)를 이기도록 8-id :not 가드를 쓴다. */
:root {{ --photo-btn-texture: url("{uri}"); }}

{base_sel} {{
  background-color: #b4b7bc !important;
  background-image:
    linear-gradient(180deg, rgba(255, 255, 255, 0.16) 0%, rgba(255, 255, 255, 0.06) 45%, rgba(240, 242, 245, 0.0) 100%),
    var(--photo-btn-texture) !important;
  background-size: cover !important;
  background-position: center !important;
  background-repeat: no-repeat !important;
  color: #16181a !important;
  font-family: "Liberation Sans", Arial, "Helvetica Neue", "Noto Sans KR", "Apple SD Gothic Neo", sans-serif !important;
  font-weight: 800 !important;
  text-shadow: 0 1px 0 rgba(255, 255, 255, 0.32) !important;
  border: 0 !important;
  box-shadow:
    inset 0 1.5px 2px rgba(255, 255, 255, 0.45),
    inset 0 -2px 3px rgba(0, 0, 0, 0.22),
    0 2px 5px rgba(0, 0, 0, 0.18) !important;
  backdrop-filter: none !important;
  -webkit-backdrop-filter: none !important;
  text-decoration: none !important;
  -webkit-tap-highlight-color: transparent;
  transition: filter 0.16s ease, transform 0.14s ease, box-shadow 0.16s ease, scale 0.14s ease !important;
}}

@media (hover: hover) {{
{hover_sel} {{
    background-image:
      linear-gradient(180deg, rgba(255, 255, 255, 0.22) 0%, rgba(255, 255, 255, 0.10) 45%, rgba(240, 242, 245, 0.02) 100%),
      var(--photo-btn-texture) !important;
    filter: brightness(0.96) !important;
    box-shadow:
      inset 0 1.5px 2px rgba(255, 255, 255, 0.45),
      inset 0 -2px 3px rgba(0, 0, 0, 0.22),
      0 3px 7px rgba(0, 0, 0, 0.22) !important;
  }}
}}

{active_sel} {{
  transform: scale(0.97) !important;
  scale: 1 !important;
  translate: 0 0 !important;
  filter: brightness(0.90) !important;
  box-shadow:
    inset 0 2px 4px rgba(0, 0, 0, 0.26),
    inset 0 -1px 2px rgba(255, 255, 255, 0.30),
    0 1px 2px rgba(0, 0, 0, 0.16) !important;
}}

{focus_sel} {{
  outline: 2px solid #4a5058 !important;
  outline-offset: 2px !important;
  scale: 1 !important;
  translate: 0 0 !important;
  box-shadow:
    inset 0 1.5px 2px rgba(255, 255, 255, 0.45),
    inset 0 -2px 3px rgba(0, 0, 0, 0.22),
    0 2px 5px rgba(0, 0, 0, 0.18) !important;
}}
</style>
'''
    return css


def main():
    s = open(SRC_HTML, encoding='utf-8').read()
    if STYLE_ID in s:
        print('already applied'); sys.exit(2)

    uri, raw_len = build_texture_uri()
    edits = 0

    def sub_once(old, new, label):
        nonlocal s, edits
        n = s.count(old)
        if n != 1:
            raise SystemExit('FAIL %s: count=%d' % (label, n))
        s = s.replace(old, new, 1)
        edits += 1
        print('OK  ', label)

    sub_once('<button type="button" class="ob-photo-sq-btn" id="obCamBtn" title="출고 사진 촬영·첨부">PHOTO</button>',
             '<button type="button" class="ob-photo-sq-btn photo-btn-textured" id="obCamBtn" title="출고 사진 촬영·첨부">PHOTO</button>',
             'obCamBtn class')
    sub_once('<button type="button" class="ob-photo-sq-btn" id="ibCamBtn" title="입고 사진 촬영·첨부">PHOTO</button>',
             '<button type="button" class="ob-photo-sq-btn photo-btn-textured" id="ibCamBtn" title="입고 사진 촬영·첨부">PHOTO</button>',
             'ibCamBtn class')
    sub_once('<button type="button" class="ob-photo-sq-btn" id="pitchTopPhotoBtn" title="피치 사진 촬영·첨부">PHOTO</button>',
             '<button type="button" class="ob-photo-sq-btn photo-btn-textured" id="pitchTopPhotoBtn" title="피치 사진 촬영·첨부">PHOTO</button>',
             'pitchTopPhotoBtn class')
    sub_once('<button type="button" id="pitchPhotoBtn" class="pitch-photo-btn" style="display:none;">PHOTO</button>',
             '<button type="button" id="pitchPhotoBtn" class="pitch-photo-btn photo-btn-textured" style="display:none;">PHOTO</button>',
             'pitchPhotoBtn class')
    sub_once('<button type="button" class="tbm-photo-btn" id="tbmPhotoBtn" title="TBM 현장 사진 촬영·첨부">PHOTO</button>',
             '<button type="button" class="tbm-photo-btn photo-btn-textured" id="tbmPhotoBtn" title="TBM 현장 사진 촬영·첨부">PHOTO</button>',
             'tbmPhotoBtn class')
    sub_once("pb.type='button'; pb.className='ob-photo-sq-btn';",
             "pb.type='button'; pb.className='ob-photo-sq-btn photo-btn-textured';",
             'dynamic zone PHOTO builder class')

    css = build_css(uri)
    idx = s.rfind('</body>')
    if idx < 0:
        raise SystemExit('no </body>')
    s = s[:idx] + css + '\n' + s[idx:]
    edits += 1
    print('OK   style block inserted before </body>  (texture webp %d bytes, uri %d chars)' % (raw_len, len(uri)))

    open(SRC_HTML, 'w', encoding='utf-8').write(s)
    print('DONE edits=%d bytes=%d' % (edits, os.path.getsize(SRC_HTML)))


if __name__ == '__main__':
    main()
