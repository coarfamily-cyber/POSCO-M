#!/usr/bin/env python3
# HS 털실 로고 사진 → ① 로그인용 투명 누끼 ② 딥 네이비 글래스 앱 아이콘 (2026-12-12 파트 A)
#
#   python3 scripts/make-logo-glass-20261212.py [사진]
#
# 만드는 파일 (JISU/)
#   · hs-logo-clear.png : 완전 투명 배경 누끼 384×384 — 리퀴드 글래스 카드 위 로그인 로고용
#                         (hs-logo.png 는 2026-12-12 수뽕 님 선택으로 50% 딥 네이비 '털 판'이라
#                          상단 바는 그대로 두고, 로그인에만 쓸 투명 누끼를 따로 만든다)
#   · icon-192.png · icon-512.png : 가이드 §3④
#       배경 = 라디얼 그라데이션 중앙 #1E293B → 외곽 #0B1120
#       테두리 = 얇은 유리 광택 림(상단·좌측 위주 반투명 흰색, 안쪽으로 살짝 들어간 링)
#       가운데 = HS 누끼 (아이콘 폭의 70%)
#
# 누끼 알고리즘은 scripts/make-logo.py(2026-12-12)와 같다 — 순백 배경만 테두리 flood-fill 로 걷고,
# 남은 픽셀의 알파를 '흰 배경과의 차이'로 풀어 흰 H 본체·털 끝을 살린다.
# 필요한 것: python3 + pillow + numpy + opencv-python (이미지 생성용 — 앱 실행에는 불필요)
import sys, os
import numpy as np, cv2
from PIL import Image, ImageDraw

SRC = sys.argv[1] if len(sys.argv) > 1 else '/workspace/attachments/2026-12-12/9705-7851a2403d6e4d619ecbfdd9770b7c80.jpg'
OUT = os.path.join(os.path.dirname(os.path.abspath(__file__)), '..', 'JISU')

CENTER = (30, 41, 59)      # #1E293B
EDGE = (11, 17, 32)        # #0B1120

A = np.asarray(Image.open(SRC).convert('RGB')).astype(np.float32)
mn, mx = A.min(2), A.max(2)

whiteish = ((mn >= 248) & ((mx - mn) <= 8)).astype(np.uint8)
flood = (whiteish * 255).astype(np.uint8)
m = np.zeros((A.shape[0] + 2, A.shape[1] + 2), np.uint8)
cv2.floodFill(flood, m, (0, 0), 128)
obj = (flood != 128).astype(np.uint8)
D = cv2.distanceTransform(obj, cv2.DIST_L2, 5)

core = (D >= 3.0)
ref = cv2.inpaint(A.astype(np.uint8), (1 - core.astype(np.uint8)) * 255, 4, cv2.INPAINT_TELEA).astype(np.float32)
per = np.clip((255 - A) / np.maximum(255 - ref, 1e-3), 0, 1)
a = np.where(mn >= 252, 0.0, np.where(D >= 3.0, 1.0, np.median(per, axis=2)))
a = np.clip(a * np.clip(D / 1.2, 0, 1), 0, 1)
F = np.clip((A - (1 - a[..., None]) * 255.0) / np.maximum(a[..., None], 1e-3), 0, 255)
full = Image.fromarray(np.dstack([F, a * 255]).astype(np.uint8), 'RGBA')

ys, xs = np.where(a > 0.06)
content = full.crop((xs.min(), ys.min(), xs.max() + 1, ys.max() + 1))
cw, ch = content.size


def fit(size, frac_w):
    w = int(round(size * frac_w)); h = int(round(w * ch / cw))
    return content.resize((w, h), Image.LANCZOS)


# ── ① 로그인용 투명 누끼 ────────────────────────────────────────────────────
clear = Image.new('RGBA', (384, 384), (0, 0, 0, 0))
r = fit(384, 0.844)
clear.alpha_composite(r, ((384 - r.width) // 2, (384 - r.height) // 2))
clear.save(os.path.join(OUT, 'hs-logo-clear.png'))


# ── ② 딥 네이비 글래스 아이콘 ───────────────────────────────────────────────
def glass_icon(size):
    # 라디얼 그라데이션 (중앙 #1E293B → 외곽 #0B1120)
    yy, xx = np.mgrid[0:size, 0:size].astype(np.float32)
    cx = cy = (size - 1) / 2.0
    dist = np.sqrt((xx - cx) ** 2 + (yy - cy) ** 2) / (size * 0.62)
    k = np.clip(dist, 0, 1)[..., None]
    base = np.array(CENTER, np.float32) * (1 - k) + np.array(EDGE, np.float32) * k
    icon = Image.fromarray(base.astype(np.uint8), 'RGB').convert('RGBA')

    # 가운데 HS (폭의 70%)
    hs = fit(size, 0.70)
    icon.alpha_composite(hs, ((size - hs.width) // 2, (size - hs.height) // 2))

    # 유리 광택 림 — 안쪽으로 살짝 들어간 얇은 링, 위·왼쪽이 밝고 아래는 은은하게
    inset = max(2, int(round(size * 0.035)))
    thick = max(2, int(round(size * 0.012)))
    ring = Image.new('L', (size, size), 0)
    d = ImageDraw.Draw(ring)
    d.rounded_rectangle([inset, inset, size - 1 - inset, size - 1 - inset],
                        radius=int(size * 0.20), outline=255, width=thick)
    ring = ring.filter(__import__('PIL.ImageFilter', fromlist=['GaussianBlur']).GaussianBlur(max(0.6, size * 0.0025)))
    ra = np.asarray(ring).astype(np.float32) / 255.0
    # 세로로 갈수록 약해지는 광택 (상단 0.55 → 하단 0.14), 왼쪽 살짝 강조
    grad = np.linspace(0.55, 0.14, size).astype(np.float32)[:, None] * np.ones((1, size), np.float32)
    grad = grad * (1.0 + 0.18 * np.clip(1 - np.linspace(0, 1, size), 0, 1)[None, :])
    alpha = np.clip(ra * grad, 0, 1) * 255
    rim = np.dstack([np.full((size, size), 255, np.float32)] * 3 + [alpha]).astype(np.uint8)
    icon.alpha_composite(Image.fromarray(rim, 'RGBA'))
    return icon


glass_icon(192).convert('RGBA').save(os.path.join(OUT, 'icon-192.png'))
glass_icon(512).convert('RGBA').save(os.path.join(OUT, 'icon-512.png'))
print('saved hs-logo-clear.png · icon-192.png · icon-512.png →', os.path.normpath(OUT))
