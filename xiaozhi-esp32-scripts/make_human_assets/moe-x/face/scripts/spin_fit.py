# 眩晕螺旋：找螺旋中心（亮度梯度方向的最小二乘交点）、"由外向内"的旋转方向、能安全转动的半径
import sys, json, numpy as np
from PIL import Image
from scipy import ndimage
D, name = sys.argv[1], sys.argv[2]; m = json.load(open(f'{D}/face.json'))
for s in 'lr':
    im = m['eyes'][s]['iris_fx'][name]
    A = np.asarray(Image.open(f"{D}/{im['file']}").convert('RGBA')).astype(float)
    a = A[..., 3] / 255; rgb = A[..., :3]; L = rgb.mean(2)
    H, W = a.shape; YY, XX = np.mgrid[0:H, 0:W].astype(float)
    w = a / a.sum(); mx, my = (w * XX).sum(), (w * YY).sum()
    rx, ry = 2 * np.sqrt((w * (XX - mx) ** 2).sum()), 2 * np.sqrt((w * (YY - my) ** 2).sum())
    Ls = ndimage.gaussian_filter(L, 1.5); gx = ndimage.sobel(Ls, 1); gy = ndimage.sobel(Ls, 0)
    c = np.array([mx, my])
    for it in range(4):  # 梯度方向直线的交点，只用中心附近（花纹是螺旋，外圈是光环）
        d = np.hypot(XX - c[0], YY - c[1]); sel = (a > 0.99) & (d < 0.6 * min(rx, ry)) & (d > 3)
        g = np.hypot(gx, gy); n = np.stack([gx, gy], -1) / np.maximum(g, 1e-6)[..., None]
        wt = (g ** 2) * sel
        # 直线过 p、方向 n：到点 c 的距离² = |(c-p) - ((c-p)·n)n|²  → 解 Σ w (I - nnᵀ) c = Σ w (I - nnᵀ) p
        M = np.zeros((2, 2)); b = np.zeros(2)
        for (i, j) in [(0, 0), (0, 1), (1, 0), (1, 1)]:
            P = (1.0 if i == j else 0.0) - n[..., i] * n[..., j]
            M[i, j] = (wt * P).sum()
            b[i] += (wt * P * (XX if j == 0 else YY)).sum()
        c = np.linalg.solve(M, b)
    # 转动方向：花纹绕中心转 +δ 后，若和"往外取样（内容往里收）"一致，就是由外向内
    d = np.hypot(XX - c[0], YY - c[1]); th = np.arctan2(YY - c[1], XX - c[0])
    inner = (a > 0.99) & (d < 0.55 * min(rx, ry)) & (d > 4)
    def samp(r, t): return ndimage.map_coordinates(Ls, [c[1] + r * np.sin(t), c[0] + r * np.cos(t)], order=1)
    dl = np.deg2rad(12); errs = {}
    inward = samp(d * 1.0 + 3.0, th)  # 原来半径 r+3 的内容挪到 r
    for sg in (1, -1): errs[sg] = float(np.abs(samp(d, th - sg * dl) - inward)[inner].mean())
    sg = min(errs, key=errs.get)
    # 能转的半径：以螺旋中心为圆心、完全在眼珠不透明区域里的最大圆
    rmax = float(d[a < 0.99].min())
    print(name, s, json.dumps({'x': round(c[0] / 2, 2), 'y': round(c[1] / 2, 2), 'rmax': round(rmax / 2, 2), 'dir': sg, 'errs': {k: round(v, 2) for k, v in errs.items()},
                                'iris_c': [round(mx / 2, 2), round(my / 2, 2)], 'iris_r': [round(rx / 2, 2), round(ry / 2, 2)], 'size': [W / 2, H / 2]}))
