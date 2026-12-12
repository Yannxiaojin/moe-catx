# 睫毛线位置和表情原图对比（360 像素，逐列上下沿，取中间 70% 的列）：python3 lash_err.py 原图_1254.png 渲染帧360.png ...
# face.json 路径用环境变量 FACE_JSON，默认是共享目录里的预览素材
import json, os, sys, numpy as np
from PIL import Image
from scipy import ndimage
# 往下找多远：睫毛压得低的表情（困困）用 LASH_REACH=45
REACH = int(os.environ.get('LASH_REACH', 18))
m = json.load(open(os.environ.get('FACE_JSON', '/mnt/project-files/paopao/preview/public/assets/face/face.json')))
def edges(img, e):
    U = np.array(e['U']); x0 = e['x0']; n = len(U); lum = img.mean(2); rb = img[..., 0] - img[..., 2]
    top = np.full(n, np.nan); bot = np.full(n, np.nan)
    for i in range(n):
        x = x0 + i; ya = int(U[i]) - 15; yb = int(U[i]) + REACH
        dark = (lum[ya:yb, x] < 95) & (rb[ya:yb, x] > 8)
        lab, k = ndimage.label(dark)
        if k:
            sz = ndimage.sum(dark, lab, range(1, k + 1)); j = int(np.argmax(sz)) + 1
            r = np.nonzero(lab == j)[0]; top[i] = ya + r.min(); bot[i] = ya + r.max()
    return top, bot
def sub_edges(img, e):
    # 亚像素：按列的“深棕程度”加权，取上下 50% 交点
    U = np.array(e['U']); x0 = e['x0']; n = len(U); lum = img.mean(2); rb = img[..., 0] - img[..., 2]
    w = np.clip((200 - lum) / 150, 0, 1) * np.clip((rb - 0) / 30, 0, 1)
    top = np.full(n, np.nan); bot = np.full(n, np.nan)
    for i in range(n):
        x = x0 + i; ya = int(U[i]) - 15; yb = int(U[i]) + REACH; c = w[ya:yb, x]
        if c.max() < 0.5: continue
        j = int(c.argmax()); h = c.max() / 2
        a = j
        while a > 0 and c[a - 1] > h: a -= 1
        b = j
        while b < len(c) - 1 and c[b + 1] > h: b += 1
        ta = a - 1 + (h - c[a - 1]) / (c[a] - c[a - 1] + 1e-9) if a > 0 else a
        tb = b + (c[b] - h) / (c[b] - c[b + 1] + 1e-9) if b < len(c) - 1 else b
        top[i] = ya + ta; bot[i] = ya + tb
    return top, bot
ref = np.asarray(Image.open(sys.argv[1]).convert('RGB').resize((360, 360), Image.LANCZOS)).astype(float)
for f in sys.argv[2:]:
    im = np.asarray(Image.open(f).convert('RGB')).astype(float)
    out = []
    for s in 'lr':
        e = m['eyes'][s]; n = len(e['U']); sl = slice(int(n * .15), int(n * .85))
        tr, br = sub_edges(ref, e); ti, bi = sub_edges(im, e)
        dt = (ti - tr)[sl]; db = (bi - br)[sl]
        out.append(f"{s}: top {np.nanmean(dt):+.2f}±{np.nanstd(dt):.2f} bot {np.nanmean(db):+.2f}±{np.nanstd(db):.2f}")
    print(f, ' | '.join(out))
