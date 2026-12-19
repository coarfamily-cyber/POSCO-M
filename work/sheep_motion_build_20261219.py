#!/usr/bin/env python3
"""POSCO-M 특이사항 양 캐릭터 모션 WebP 생성 (일반/빠름 2종)."""
import sys, os, math
import numpy as np
import cv2
from PIL import Image

# 실행: python3 work/sheep_motion_build_20261219.py final   (워크스페이스 루트 기준)
ROOT = os.environ.get("WS_ROOT", "/workspace")
SRC = os.path.join(ROOT, "downloads/sheep-laptop-transparent-20261219.png")
WORK = os.path.join(ROOT, "downloads/_sheep_work")
OUT_DIR = os.path.join(ROOT, "repos/POSCO-M/JISU")

# ---------------------------------------------------------------------------
# 1. 알파 경계 정리 (흰 테두리/halo 제거 + 내부 색 번짐)
# ---------------------------------------------------------------------------
def clean_source():
    src = np.array(Image.open(SRC).convert("RGBA"))
    al = src[:, :, 3]
    m = (al > 128).astype(np.uint8)
    dist = cv2.distanceTransform(m, cv2.DIST_L2, 5)
    rgb = src[:, :, :3].copy()

    core = (dist >= 6).astype(np.uint8)
    inv = (1 - core).astype(np.uint8)
    d2, labels = cv2.distanceTransformWithLabels(inv, cv2.DIST_L2, 5, labelType=cv2.DIST_LABEL_PIXEL)
    cy, cx = np.where(core > 0)
    lut_y = np.zeros(labels.max() + 1, np.int32)
    lut_x = np.zeros(labels.max() + 1, np.int32)
    lut_y[labels[cy, cx]] = cy
    lut_x[labels[cy, cx]] = cx
    ys, xs = np.where(d2 > 0)
    rgb[ys, xs] = src[lut_y[labels[ys, xs]], lut_x[labels[ys, xs]], :3]

    alpha = np.clip((dist - 2.0) / 2.0, 0, 1).astype(np.float32)
    alpha = np.where(core > 0, 1.0, alpha).astype(np.float32)
    alpha = cv2.GaussianBlur(alpha, (0, 0), 0.8)
    return rgb.astype(np.float32), alpha

# ---------------------------------------------------------------------------
# 2. 모션 마스크 (부드러운 가중치)
# ---------------------------------------------------------------------------
def build_masks(H, W):
    def poly(points, blur):
        m = np.zeros((H, W), np.float32)
        cv2.fillPoly(m, [np.array(points, np.int32)], 1.0)
        return cv2.GaussianBlur(m, (0, 0), blur)

    def ell(cx, cy, ax, ay, ang, blur):
        m = np.zeros((H, W), np.float32)
        cv2.ellipse(m, (cx, cy), (ax, ay), ang, 0, 360, 1.0, -1)
        m = cv2.GaussianBlur(m, (0, 0), blur)
        mx = m.max()
        return m / mx if mx > 0 else m

    head = poly([(710, 540), (735, 330), (855, 180), (1020, 65), (1200, 0), (1420, 0),
                 (1570, 60), (1690, 200), (1760, 320), (1850, 345), (1850, 470), (1660, 530),
                 (1560, 630), (1535, 760), (1425, 870), (1290, 970), (1120, 1010), (950, 1010),
                 (840, 940), (815, 820), (750, 700)], 48)

    # 노트북(화면 패널 + 베이스) 제외 마스크 — 노트북 본체는 바닥 고정
    lap = np.zeros((H, W), np.float32)
    cv2.fillPoly(lap, [np.array([(0, 330), (190, 300), (470, 1120), (460, 1300), (330, 1300), (280, 1230)], np.int32)], 1.0)
    cv2.rectangle(lap, (330, 1035), (1385, H - 1), 1.0, -1)
    lap = cv2.GaussianBlur(lap, (0, 0), 20)

    hoofL = ell(880, 1030, 135, 65, 10, 28)
    hoofR = ell(1050, 1140, 140, 62, -8, 28)
    hoof_any = np.maximum(hoofL, hoofR)

    head = head * (1.0 - 0.92 * hoof_any) * (1.0 - lap)

    ear = ell(1618, 385, 200, 118, 8, 28)

    body = poly([(1250, 640), (1500, 470), (1700, 500), (1850, 590), (W - 1, 640),
                 (W - 1, H - 1), (1340, H - 1), (1295, 1240), (1275, 1040), (1235, 850)], 55)
    body = body * (1.0 - 0.85 * hoof_any)

    lcd = poly([(46, 430), (176, 402), (438, 1130), (432, 1215), (350, 1262), (302, 1200)], 10)

    return dict(head=head, ear=ear, hoofL=hoofL, hoofR=hoofR, body=body, lcd=lcd)

# ---------------------------------------------------------------------------
# 3. 프레임 렌더러
# ---------------------------------------------------------------------------
class Rig:
    def __init__(self, rgb, alpha):
        self.rgb = rgb          # float32 HxWx3 0..255
        self.alpha = alpha      # float32 HxW 0..1
        self.H, self.W = alpha.shape
        self.masks = build_masks(self.H, self.W)
        self.premul = self.rgb * self.alpha[..., None]
        self.Y, self.X = np.mgrid[0:self.H, 0:self.W].astype(np.float32)
        self.P_head = (1340.0, 930.0)
        self.P_ear = (1462.0, 342.0)
        self.C_body = (1800.0, 1345.0)

    def rot_map(self, P, theta, w, mapx, mapy):
        c, s = math.cos(theta), math.sin(theta)
        ox = self.X - P[0]
        oy = self.Y - P[1]
        # 역회전(출력 좌표 -> 입력 좌표)
        sx = P[0] + c * ox + s * oy
        sy = P[1] - s * ox + c * oy
        mapx += w * (sx - self.X)
        mapy += w * (sy - self.Y)

    def render(self, p, cfg):
        phi = p
        M = self.masks
        mapx = self.X.copy()
        mapy = self.Y.copy()

        # --- 머리 끄덕임 (목 피벗 회전 + 상하 호흡 보빙) ---
        th = cfg["A_rot"] * (0.78 * math.sin(phi) + 0.22 * math.sin(2 * phi + 0.5))
        self.rot_map(self.P_head, th, M["head"], mapx, mapy)
        bob = cfg["A_bob"] * math.sin(phi - 0.35)
        mapy += M["head"] * bob           # 양수면 입력을 아래에서 샘플 → 내용 위로

        # --- 귀 늦게 따라 흔들림 ---
        the = cfg["A_ear"] * (math.sin(phi - 1.0) + 0.32 * math.sin(2 * phi - 0.7))
        self.rot_map(self.P_ear, the, M["ear"], mapx, mapy)

        # --- 상체/가슴 숨쉬기 ---
        br = math.sin(phi - 0.6)
        sy = 1.0 + cfg["A_breath"] * br
        sx = 1.0 + cfg["A_breath"] * 0.35 * br
        ox = self.X - self.C_body[0]
        oy = self.Y - self.C_body[1]
        mapx += M["body"] * (ox / sx - ox)
        mapy += M["body"] * (oy / sy - oy)

        # --- 앞발 타이핑 톡톡 ---
        def taps(n, ph):
            v = np.maximum(0.0, np.sin(n * phi + ph))
            return float(v) ** 2.2
        liftL = cfg["A_hoofL"] * taps(cfg["n_tap"], cfg["ph_L"])
        liftR = cfg["A_hoofR"] * taps(cfg["n_tap"], cfg["ph_R"])
        mapy += M["hoofL"] * liftL
        mapy += M["hoofR"] * liftR

        # --- 노트북 화면: 내용 미세 일렁임(반사광 흐름) ---
        shimmer = cfg["A_shim"] * np.sin(cfg["n_shim"] * phi - (self.Y - 430.0) * 0.008)
        mapx -= M["lcd"] * 0.25 * shimmer
        mapy += M["lcd"] * shimmer

        # 주변은 투명(0)으로
        mapx = np.clip(mapx, -1, self.W)
        mapy = np.clip(mapy, -1, self.H)
        out = cv2.remap(self.premul, mapx, mapy, cv2.INTER_LINEAR, borderMode=cv2.BORDER_CONSTANT, borderValue=(0, 0, 0))
        a = cv2.remap(self.alpha, mapx, mapy, cv2.INTER_LINEAR, borderMode=cv2.BORDER_CONSTANT, borderValue=0)

        # --- 노트북 화면 빛 일렁임 (밝기/색온도 + 진행하는 광파) ---
        g_glob = cfg["G1"] * math.sin(phi + 0.8) + cfg["G2"] * math.sin(2 * phi - 0.4)
        g_wave = cfg["G3"] * np.sin(cfg["n_glow"] * phi - (self.Y - 430.0) * 0.010)
        k = (g_glob + g_wave) * M["lcd"]
        out = out * np.stack([1 + 0.80 * k, 1 + 1.00 * k, 1 + 1.30 * k], axis=-1)
        return out, a

CFG_NORMAL = dict(
    A_rot=0.030, A_bob=11.0, A_ear=0.050, A_breath=0.010,
    A_hoofL=7.0, A_hoofR=9.0, n_tap=2, ph_L=math.pi * 0.85, ph_R=0.15,
    A_shim=4.5, n_shim=1, G1=0.060, G2=0.022, G3=0.032, n_glow=1,
)
CFG_FAST = dict(
    A_rot=0.044, A_bob=16.0, A_ear=0.078, A_breath=0.014,
    A_hoofL=13.0, A_hoofR=15.0, n_tap=3, ph_L=0.0, ph_R=math.pi,
    A_shim=7.0, n_shim=2, G1=0.085, G2=0.030, G3=0.045, n_glow=2,
)

def build(cfg, n_frames, out_w, out_path, quality, method=6, preview_dir=None):
    rgb, alpha = clean_source()
    rig = Rig(rgb, alpha)
    H, W = rig.H, rig.W
    out_h = int(round(out_w * H / W))
    frames = []
    for i in range(n_frames):
        p = 2 * math.pi * i / n_frames
        prem, a = rig.render(p, cfg)
        # 다운스케일(프리멀티플라이드 상태에서 INTER_AREA)
        stack = np.dstack([prem, a[..., None] * 255.0]).astype(np.float32)
        small = cv2.resize(stack, (out_w, out_h), interpolation=cv2.INTER_AREA)
        sa = np.clip(small[..., 3] / 255.0, 0, 1)
        srgb = np.where(sa[..., None] > 1e-4, small[..., :3] / np.maximum(sa[..., None], 1e-4), 0)
        srgb = np.clip(srgb, 0, 255)
        rgba = np.dstack([srgb, sa * 255.0]).astype(np.uint8)
        frames.append(Image.fromarray(rgba, "RGBA"))
    frames[0].save(out_path, save_all=True, append_images=frames[1:], duration=cfg["duration"],
                   loop=0, lossless=False, quality=quality, method=method, minimize_size=True)
    return frames

if __name__ == "__main__":
    mode = sys.argv[1] if len(sys.argv) > 1 else "test"
    if mode == "test":
        cfg = dict(CFG_NORMAL); cfg["duration"] = 100
        fr = build(cfg, 30, 240, os.path.join(WORK, "test_normal.webp"), 86, preview_dir=None)
        # 접촉 시트: 15프레임을 다크 배경 합성
        sel = [0, 4, 8, 12, 16, 20, 24, 27]
        sheet = Image.new("RGB", (240 * 4, 162 * 2), (15, 23, 42))
        for k, idx in enumerate(sel):
            f = Image.new("RGBA", (240, 162), (15, 23, 42, 255))
            f.alpha_composite(fr[idx], (0, 0))
            sheet.paste(f.convert("RGB"), ((k % 4) * 240, (k // 4) * 162))
        sheet.save(os.path.join(WORK, "test_normal_sheet.png"))
        # 큰 비교용 첫/중간 프레임 확대
        big = Image.new("RGBA", (240, 162), (15, 23, 42, 255)); big.alpha_composite(fr[0], (0, 0))
        big.convert("RGB").resize((720, 486), Image.NEAREST).save(os.path.join(WORK, "test_normal_f0_3x.png"))
        print("test ok", os.path.getsize(os.path.join(WORK, "test_normal.webp")))
    elif mode == "final":
        c1 = dict(CFG_NORMAL); c1["duration"] = 100
        fr1 = build(c1, 30, 240, os.path.join(OUT_DIR, "sheep-memo.webp"), 88)
        p1 = os.path.join(OUT_DIR, "sheep-memo.webp")
        print("normal", len(fr1), "frames", os.path.getsize(p1))
        c2 = dict(CFG_FAST); c2["duration"] = 70
        fr2 = build(c2, 22, 240, os.path.join(OUT_DIR, "sheep-memo-fast.webp"), 88)
        p2 = os.path.join(OUT_DIR, "sheep-memo-fast.webp")
        print("fast", len(fr2), "frames", os.path.getsize(p2))
