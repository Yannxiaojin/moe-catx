import numpy as np
from scipy import ndimage, sparse
from scipy.sparse.linalg import spsolve

def lum(a):
    return a[..., 0] * 0.299 + a[..., 1] * 0.587 + a[..., 2] * 0.114

def inpaint(img, mask):
    """mask 内用拉普拉斯方程平滑补齐（边界取周围像素）。img: HxWxC float。"""
    out = img.copy()
    ys, xs = np.nonzero(mask)
    if len(ys) == 0:
        return out
    idx = -np.ones(mask.shape, int); idx[ys, xs] = np.arange(len(ys))
    H, W = mask.shape
    rows, cols, vals = [], [], []
    b = np.zeros((len(ys), img.shape[2]))
    for k, (dy, dx) in enumerate(((0, 1), (0, -1), (1, 0), (-1, 0))):
        ny, nx = np.clip(ys + dy, 0, H - 1), np.clip(xs + dx, 0, W - 1)
        inside = idx[ny, nx] >= 0
        rows += [np.arange(len(ys))[inside]]; cols += [idx[ny, nx][inside]]; vals += [-np.ones(inside.sum())]
        b[~inside] += img[ny[~inside], nx[~inside]]
    rows.append(np.arange(len(ys))); cols.append(np.arange(len(ys))); vals.append(np.full(len(ys), 4.0))
    A = sparse.csr_matrix((np.concatenate(vals), (np.concatenate(rows), np.concatenate(cols))), shape=(len(ys), len(ys)))
    sol = spsolve(A.tocsc(), b)
    out[ys, xs] = sol.reshape(len(ys), -1)
    return out

def highpass(img, sigma=2.5):
    return img - np.stack([ndimage.gaussian_filter(img[..., c], sigma) for c in range(img.shape[2])], -1)

def feather(mask, r):
    """二值遮罩 → 软边 0..1（边缘向外 r 像素渐变）。"""
    d = ndimage.distance_transform_edt(~mask)
    return np.clip(1 - d / max(r, 1e-6), 0, 1)

def polyfit_curve(d, deg, xr):
    xs = np.array(sorted(int(k) for k in d)); ys = np.array([d[str(k)] if str(k) in d else d[k] for k in xs], float)
    p = np.polyfit(xs, ys, deg)
    for _ in range(3):  # 去掉离群点再拟合
        r = ys - np.polyval(p, xs); keep = np.abs(r) < max(3, 2.5 * r.std())
        p = np.polyfit(xs[keep], ys[keep], deg)
    return np.polyval(p, np.arange(xr[0], xr[1] + 1)), p
