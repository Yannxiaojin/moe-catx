# 说话嘴型：从 yann 的「说话系列表情」12 格图（talk_src.png，4×3，每格一只完整的猫）取出 12 张嘴，存进 mouths.npy（talk_01..talk_12）。
# 每格先对齐到母版：两只眼珠（最暗的两块）定大小和角度，再按鼻子（亮度模板）定位置，所以嘴和母版鼻子的相对位置和图里一样。
# 嘴的颜色（嘴线、口腔、舌头）取自图；嘴周围的毛用母版抹掉 ω 后的底（和 4_mouths.py 的撇嘴类一样），不会带进图里略不同的毛色。
# 必须在 4_mouths.py 之后运行（它会重写 mouths.npy）。
import numpy as np
from PIL import Image, ImageDraw
from scipy import ndimage
from face_lib import lum, inpaint, feather
O = np.asarray(Image.open('open_src.png').convert('RGB')).astype(float)
S = np.asarray(Image.open('talk_src.png').convert('RGB')).astype(float)
MO = np.load('mouths.npy', allow_pickle=True).item()
x0, y0, x1, y1 = MO['box']
CX = 622.0
YY, XX = np.mgrid[y0:y1, x0:x1].astype(float)

def marks(im, box):
    """box 里两只眼珠的中心（最暗的两块，按 x 排好）。"""
    bx0, by0, bx1, by1 = box; L = im[by0:by1, bx0:bx1].mean(2)
    dark = ndimage.binary_opening(L < 60, iterations=2)
    lab, k = ndimage.label(dark); sz = ndimage.sum(dark, lab, range(1, k + 1))
    cs = sorted([ndimage.center_of_mass(dark, lab, j) for j in np.argsort(sz)[::-1][:2] + 1], key=lambda p: p[1])
    return np.array([[p[1] + bx0, p[0] + by0] for p in cs])

ME = marks(O, (200, 450, 1050, 950))
cm = ME.mean(0); dm = np.hypot(*(ME[1] - ME[0])); am = np.arctan2(*(ME[1] - ME[0])[::-1])
# 对齐用的大范围（含鼻子）
AY0, AY1, AX0, AX1 = 700, 960, 500, 750
AYY, AXX = np.mgrid[AY0:AY1, AX0:AX1].astype(float)
nose = (AXX > 580) & (AXX < 670) & (AYY > 730) & (AYY < 800)
LO = O[AY0:AY1, AX0:AX1].mean(2)

def warp(cell, gx, gy, sh=(0, 0)):
    """母版坐标 (gx, gy) 处对应格子里的颜色。"""
    cx0, cy0 = (cell % 4) * 384, int((cell // 4) * 1024 / 3)
    E = marks(S, (cx0 + 90, cy0 + 150, cx0 + 294, cy0 + 260))
    cc = E.mean(0); ec = E[1] - E[0]; s = dm / np.hypot(*ec); th = np.arctan2(ec[1], ec[0]) - am
    u = gx + sh[0] - cm[0]; v = gy + sh[1] - cm[1]; ct, st = np.cos(th), np.sin(th)
    sx = cc[0] + (ct * u - st * v) / s; sy = cc[1] + (st * u + ct * v) / s
    return np.clip(np.stack([ndimage.map_coordinates(S[..., i], [sy, sx], order=3, mode='nearest') for i in range(3)], -1), 0, 255), s

def aligned(cell):
    W, s = warp(cell, AXX, AYY)
    L = W.mean(2); best = None
    for dy in range(-40, 41):
        for dx in range(-20, 21):
            e = np.abs(np.roll(np.roll(L, dy, 0), dx, 1)[nose] - LO[nose]).mean()
            if best is None or e < best[0]: best = (e, dx, dy)
    e, dx, dy = best
    W, s = warp(cell, XX, YY, (-dx, -dy))
    return W, (round(s, 3), dx, dy, round(e, 1))

# 母版嘴部抹掉 ω（和 4_mouths.py 一样）
base = O[y0:y1, x0:x1].copy()
Lb = lum(base); bg = ndimage.median_filter(Lb, 21)
om = (bg - Lb > 10) & (YY >= 798) & (YY <= 842) & (XX >= 536) & (XX <= 708)
om |= (YY >= 806) & (YY <= 826) & (np.abs(XX - CX) < 16)
om = ndimage.binary_dilation(om, iterations=3)
noom = inpaint(base, om)
# 嘴可以在的范围：鼻子以下、母版嘴附近；贴片的透明度在素材框边上收到 0
zone = (((XX - CX) / 112) ** 2 + ((YY - 858) / 80) ** 2 < 1) & (YY >= 792)
edge = np.clip(np.minimum.reduce([XX - x0, x1 - 1 - XX, YY - y0, y1 - 1 - YY]) / 10, 0, 1)

def extract(cell):
    W, info = aligned(cell)
    L = lum(W); fur = np.percentile(L[zone], 75)   # 嘴周围的毛的亮度（大张嘴的口腔比中值滤波的窗口还大，不能用局部中值）
    red = W[..., 0] - W[..., 1]
    # 嘴的笔画和口腔：比周围毛暗，或明显偏红（舌头、口腔、嘴线）
    f = np.clip(np.maximum((fur - L - 10) / 35, (red - 40) / 40), 0, 1) * zone
    core = ndimage.binary_opening(f > 0.5, iterations=1)
    lab, k = ndimage.label(core); sz = ndimage.sum(core, lab, range(1, k + 1))
    core = np.isin(lab, [j + 1 for j in range(k) if sz[j] > 25])
    feat = np.minimum(f, ndimage.binary_dilation(core, iterations=4).astype(float))
    # 嘴里面（上颚的高光、浅色的牙龈）既不暗也不红，按"被嘴边围住"整块算进来，不然会露出底下的白毛
    inner = ndimage.binary_fill_holes(ndimage.binary_closing(core, iterations=5))
    feat = np.maximum(feat, inner.astype(float))
    feat = ndimage.gaussian_filter(feat, 0.6)
    # 图里的毛色和母版略有不同：按嘴周围一圈的毛色差把图的颜色挪到母版上，软边处不会露出色差
    ring = ndimage.binary_dilation(core, iterations=14) & ~ndimage.binary_dilation(core, iterations=6) & (f < 0.05)
    Wa = W + (np.median(noom[ring], 0) - np.median(W[ring], 0))
    rgb = noom * (1 - feat[..., None]) + Wa * feat[..., None]
    cover = ndimage.binary_dilation(core | om, iterations=6)
    a = np.maximum(feather(cover, 10) * 0.999, cover.astype(float)) * edge
    ys, xs = np.nonzero(core)
    return np.clip(rgb, 0, 255), np.clip(a, 0, 1), info, (xs.min() + x0, xs.max() + x0, ys.min() + y0, ys.max() + y0)

if __name__ == '__main__':
    tiles = []
    for c in range(12):
        rgb, a, info, bb = extract(c)
        name = f'talk_{c + 1:02d}'
        MO['m'][name] = (rgb, a)
        print(name, 'scale, nose shift dx, dy, nose err', info, 'mouth bbox', bb)
        im = base * (1 - a[..., None]) + rgb * a[..., None]
        im = np.concatenate([im, aligned(c)[0]], 0)
        t = Image.fromarray(im.astype('uint8')).resize(((x1 - x0) * 2, (y1 - y0) * 4), Image.LANCZOS)
        ImageDraw.Draw(t).text((4, 4), name, fill=(0, 0, 0)); tiles.append(t)
    W1, H1 = tiles[0].size
    sh = Image.new('RGB', (W1 * 4, H1 * 3), (40, 40, 40))
    for i, t in enumerate(tiles): sh.paste(t, ((i % 4) * W1, (i // 4) * H1))
    sh.save('talk_test.png')
    np.save('mouths.npy', MO, allow_pickle=True)
