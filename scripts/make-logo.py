#!/usr/bin/env python3
# HS 털실 로고 사진 → 투명 누끼·앱 아이콘·상태줄 배지 만들기 (2026-12-12)
#
#   python3 scripts/make-logo.py 사진.jpg            # JISU/hs-logo.png · icon-192 · icon-512 · badge-hs 갱신
#
# 하는 일
#   1) 순백(255,255,255) 배경만 테두리 flood-fill 로 걷는다 — 흰 H 본체·털 끝은 배경과 색이 달라 남는다.
#   2) 남은 픽셀의 알파를 "배경 흰색과의 차이"로 푼다(채널별 알파의 중앙값). 흰 배경에 비친 털 끝은
#      알파가 낮게, 본체는 1로 잡히고, 되돌리기(unpremultiply)로 흰 테두리가 남지 않는다.
#   3) 글자 사이로 보이는 진짜 흰 구멍(배경)은 투명, 안쪽 털은 살린다.
#   4) hs-logo.png·icon-*.png = 딥 네이비 그라데이션 #0f172a~#0b1120 판 위 HS, badge-hs.png = 상태줄용 흰 실루엣.
#
# 필요한 것: python3 + pillow + numpy + opencv-python (이미지 생성용이라 앱 실행에는 필요 없다)
import sys, os
import numpy as np, cv2
from PIL import Image

SRC = sys.argv[1] if len(sys.argv) > 1 else 'attachments/2026-12-12/9705-7851a2403d6e4d619ecbfdd9770b7c80.jpg'
OUT = os.path.join(os.path.dirname(os.path.abspath(__file__)), '..', 'JISU')
NAVY = (11, 42, 91, 255)          # 딥 네이비 그라데이션 판 색 — manifest background_color(#0b2a5b)와 동일 (2026-12-12 수뽕 님 선택)

A = np.asarray(Image.open(SRC).convert('RGB')).astype(np.float32)
mn, mx = A.min(2), A.max(2)

# 1) 배경: 테두리에서 이어진 순백만
whiteish = ((mn >= 248) & ((mx - mn) <= 8)).astype(np.uint8)
flood = (whiteish * 255).astype(np.uint8)
m = np.zeros((A.shape[0] + 2, A.shape[1] + 2), np.uint8)
cv2.floodFill(flood, m, (0, 0), 128)
obj = (flood != 128).astype(np.uint8)
D = cv2.distanceTransform(obj, cv2.DIST_L2, 5)

# 2) 알파: 본체(D>=3)는 1, 가장자리는 흰 배경과의 차이로
core = (D >= 3.0)
ref = cv2.inpaint(A.astype(np.uint8), (1 - core.astype(np.uint8)) * 255, 4, cv2.INPAINT_TELEA).astype(np.float32)
per = np.clip((255 - A) / np.maximum(255 - ref, 1e-3), 0, 1)
a = np.where(mn >= 252, 0.0, np.where(D >= 3.0, 1.0, np.median(per, axis=2)))   # 순백은 배경(구멍)
a = np.clip(a * np.clip(D / 1.2, 0, 1), 0, 1)
F = np.clip((A - (1 - a[..., None]) * 255.0) / np.maximum(a[..., None], 1e-3), 0, 255)
full = Image.fromarray(np.dstack([F, a * 255]).astype(np.uint8), 'RGBA')

ys, xs = np.where(a > 0.06)
content = full.crop((xs.min(), ys.min(), xs.max() + 1, ys.max() + 1))
cw, ch = content.size


def canvas(size, frac_w, bg=None):
    w = int(round(size * frac_w)); h = int(round(w * ch / cw))
    r = content.resize((w, h), Image.LANCZOS)
    c = Image.new('RGBA', (size, size), bg or (0, 0, 0, 0))
    c.alpha_composite(r, ((size - w) // 2, (size - h) // 2))
    return c


# 3) 파일 4종
canvas(384, 0.844, NAVY).save(os.path.join(OUT, 'hs-logo.png'))                 # 상단 바·로그인(딥 네이비 그라데이션 판, 예전 로고와 같은 폭 비율)
canvas(192, 0.70, NAVY).save(os.path.join(OUT, 'icon-192.png'))                 # 파비콘·애플터치·PWA
canvas(512, 0.70, NAVY).save(os.path.join(OUT, 'icon-512.png'))

core_mask = (a >= 250 / 255).astype(np.uint8) * 255                              # 배지: 판 없이 HS 실루엣만
n, lab, st, _ = cv2.connectedComponentsWithStats(core_mask, 8)
sil = np.zeros_like(core_mask)
for i in range(1, n):
    if st[i, cv2.CC_STAT_AREA] >= 800:
        sil[lab == i] = 255
sil = cv2.morphologyEx(sil, cv2.MORPH_OPEN, cv2.getStructuringElement(cv2.MORPH_ELLIPSE, (5, 5)))
sil = cv2.morphologyEx(sil, cv2.MORPH_CLOSE, cv2.getStructuringElement(cv2.MORPH_ELLIPSE, (9, 9)))
sil = cv2.GaussianBlur(sil, (3, 3), 0)
sil = (sil > 128).astype(np.uint8) * 255
inv = (sil == 0).astype(np.uint8)
n2, lab2, st2, _ = cv2.connectedComponentsWithStats(inv, 8)
for i in range(1, n2):
    if st2[i, cv2.CC_STAT_AREA] < 400:                                           # 작은 구멍만 메운다(글자 사이 구멍은 남김)
        sil[lab2 == i] = 255
ys, xs = np.where(sil > 0)
s = Image.fromarray(sil[ys.min():ys.max() + 1, xs.min():xs.max() + 1], 'L')
white = Image.new('RGBA', s.size, (255, 255, 255, 255)); white.putalpha(s)
badge = Image.new('RGBA', (192, 192), (0, 0, 0, 0))
w = int(192 * 0.84); h = int(w * s.height / s.width)
badge.alpha_composite(white.resize((w, h), Image.LANCZOS), ((192 - w) // 2, (192 - h) // 2))
badge.save(os.path.join(OUT, 'badge-hs.png'))
print('saved hs-logo.png · icon-192.png · icon-512.png · badge-hs.png →', OUT)
