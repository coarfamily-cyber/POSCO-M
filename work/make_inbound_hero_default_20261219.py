import numpy as np, cv2
from PIL import Image, ImageDraw

SRC = '/workspace/attachments/2026-12-19/10014-5f35a54c6c0a4acd9b56e0d65f63ee9e.jpg'
OUT_WEBP = '/workspace/repos/POSCO-M/JISU/assets/inbound-hero-default.webp'
im = Image.open(SRC).convert('RGB')
a = np.asarray(im).astype(np.int16)
H, W = a.shape[:2]
R, G, B = a[...,0], a[...,1], a[...,2]
hsv = cv2.cvtColor(a.astype(np.uint8)[...,::-1], cv2.COLOR_BGR2HSV).astype(np.int16)
Hh,Ss,Vv = hsv[...,0],hsv[...,1],hsv[...,2]
blue = (Hh>=92)&(Hh<=118)&(Ss>=45)&(Vv>=90)
cloud = (Vv>=185)&(Ss<=32)&(B>=R-6)
bg = (blue|cloud).astype(np.uint8)
ker = cv2.getStructuringElement(cv2.MORPH_ELLIPSE,(7,7))
bd = cv2.dilate(bg, ker)
n, lab = cv2.connectedComponents(bd, connectivity=4)
border = set(np.unique(np.concatenate([lab[0,:],lab[-1,:],lab[:,0],lab[:,-1]]))); border.discard(0)
bgf = np.isin(lab, list(border))
fg = (~bgf).astype(np.uint8)

# --- remove stray fur polygons (top-left brown blob, top-right cream blob + top tuft) ---
poly_mask = Image.new('L', (W,H), 0); d = ImageDraw.Draw(poly_mask)
d.polygon([(0,0),(365,0),(352,20),(305,52),(245,78),(180,104),(100,132),(0,165)], fill=255)     # top-left brown
d.polygon([(1610,0),(2048,0),(2048,150),(1950,122),(1880,92),(1790,60),(1700,30),(1640,12)], fill=255) # top-right cream
d.polygon([(1390,0),(1560,0),(1560,38),(1390,38)], fill=255)                                   # small top tuft
pm = np.asarray(poly_mask) > 0
fg[pm] = 0

# keep largest component
nf, labf, stats, _ = cv2.connectedComponentsWithStats(fg, connectivity=8)
main = 1 + np.argmax(stats[1:, cv2.CC_STAT_AREA])
fgm = (labf == main).astype(np.uint8)
print('fg frac', fgm.mean(), 'comps', nf-1)

# trim 2px more from outline, then drop small detached wisps (open k=5)
ker5 = cv2.getStructuringElement(cv2.MORPH_ELLIPSE,(5,5))
trim = cv2.erode(fgm, ker5)
nc, labt, statst, _ = cv2.connectedComponentsWithStats(trim, connectivity=8)
mi = 1 + np.argmax(statst[1:, cv2.CC_STAT_AREA])
trim = (labt == mi).astype(np.uint8)
# core = erode 4 px for color bleed
ker9 = cv2.getStructuringElement(cv2.MORPH_ELLIPSE,(9,9))
core = cv2.erode(trim, ker9)

# nearest core color for every pixel (color bleed / decontamination)
dist, labels = cv2.distanceTransformWithLabels(1-core, cv2.DIST_L2, 5, labelType=cv2.DIST_LABEL_PIXEL)
# labels map: 0 for core pixels? OpenCV: labels for zero pixels are assigned too (dist 0). Build lookup from label -> color
core_mask = core.astype(bool)
lab_at_core = labels[core_mask]
colors = a.astype(np.uint8)[core_mask]
lut = np.zeros((labels.max()+1, 3), dtype=np.uint8)
lut[lab_at_core] = colors
rgb_fill = lut[labels]
# for labels that map to non-core? labels of zero pixels are unique per zero component; should cover all labels present.
print('labels max', labels.max(), 'lut nonzero', int((lut.sum(1)>0).sum()))

# alpha: soften edge
alpha = cv2.GaussianBlur(trim.astype(np.float32), (0,0), 1.3)
alpha = np.clip((alpha - 0.3) / 0.45, 0, 1)
a8 = (alpha*255).astype(np.uint8)

# compose RGBA: bleed colors for non-core
rgba = np.dstack([rgb_fill, a8])
# crop bbox
ys, xs = np.where(a8 > 8)
x0,x1,y0,y1 = xs.min(), xs.max()+1, ys.min(), ys.max()+1
print('bbox', x0,x1,y0,y1, 'size', x1-x0, y1-y0)
pad = 4
x0=max(0,x0-pad); y0=max(0,y0-pad); x1=min(W,x1+pad); y1=min(H,y1+pad)
crop = Image.fromarray(rgba[y0:y1, x0:x1], 'RGBA')
Wt = 480
Ht = round(crop.height * Wt / crop.width)
out = crop.resize((Wt, Ht), Image.Resampling.LANCZOS)
out.save(OUT_WEBP, 'WEBP', quality=88, method=6)

print('out', out.size)
print('saved', OUT_WEBP)
