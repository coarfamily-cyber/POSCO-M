#!/usr/bin/env python3
# HS 털실 로고(hs-logo-clear.png) → 오프화이트(#f6f5f2) 시작 화면용 앱 아이콘 (2026-12-18)
#
#   python3 scripts/make-logo-offwhite-20261218.py
#
# 만드는 파일 (JISU/)
#   · icon-192.png · icon-512.png : 투명 배경(RGBA) 정사각형 중앙에 HS 누끼 — 아이콘 폭의 약 60%
#       (PWA 시작 화면의 background_color #f6f5f2 위에 네모 배경 없이 HS 글자만 뜬다)
#   · apple-touch-icon.png (180×180) : iOS 규격 — #f6f5f2 불투명 배경 중앙에 HS 누끼, 아이콘 폭의 약 62%
#   · hs-logo.png(상단 바용 딥 네이비 판) · hs-logo-clear.png · badge-hs.png 는 건드리지 않는다.
# 필요한 것: python3 + pillow
import os
from PIL import Image

HERE = os.path.dirname(os.path.abspath(__file__))
JISU = os.path.join(HERE, '..', 'JISU')
SRC = os.path.join(JISU, 'hs-logo-clear.png')
OFFWHITE = (246, 245, 242, 255)   # #f6f5f2 (manifest background_color 와 같다)

src = Image.open(SRC).convert('RGBA')
bbox = src.getchannel('A').getbbox()
content = src.crop(bbox)
cw, ch = content.size


def make(size, frac_w, bg):
    w = int(round(size * frac_w))
    h = int(round(w * ch / cw))
    r = content.resize((w, h), Image.LANCZOS)
    canvas = Image.new('RGBA', (size, size), bg if bg is not None else (0, 0, 0, 0))
    canvas.alpha_composite(r, ((size - w) // 2, (size - h) // 2))
    return canvas


make(192, 0.60, None).save(os.path.join(JISU, 'icon-192.png'))
make(512, 0.60, None).save(os.path.join(JISU, 'icon-512.png'))
make(180, 0.62, OFFWHITE).save(os.path.join(JISU, 'apple-touch-icon.png'))
print('saved icon-192.png · icon-512.png (transparent, 60%) · apple-touch-icon.png (#f6f5f2, 62%) →', os.path.normpath(JISU))
