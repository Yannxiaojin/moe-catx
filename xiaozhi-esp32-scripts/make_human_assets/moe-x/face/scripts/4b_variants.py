# 从 yann 给的整张表情图（和母版同构图，身体对齐）取出五官，对准到母版五官的位置，叠在母版上用。
#   星星眼：星星眼_1254.png（「星光眼眸的软萌白猫」）：眼珠、嘴
#   爱心眼：爱心眼_1254.png（「爱心眼萌兔猫咪头像」）：眼珠、嘴
#   害羞：害羞_1254.png：眉毛、腮红斜线、嘴（眼睛用母版眼睛 + 眼皮和视线参数）
#   委屈：委屈_1254.png：八字眉、撇嘴、眼下的一汪泪（半透明贴片）、上眼皮外侧压低的弧度
#   发呆：发呆_1254.png：眉毛、小O嘴；眼珠（小一圈、看向右上）由 5_export.py 的 own_iris 直接从图里取
#   困困：困困_1254.png：细八字眉、上眼皮弧度、小嘴；眼珠（小一圈）、眼白由 own_iris 从图里取（开口按图里睫毛线下沿）
#   生气：生气_1254.png：倒八字眉、上眼皮弧度、小撇嘴；眼珠用母版的，只按图里的位置略往鼻梁移（iris_shift）
#   开心笑：开心笑_1254.png（「星光大眼开心白猫 2」）：眼珠、下眼皮抬起的弧度（笑得眯起来）、眉毛、张嘴笑（小虎牙、舌头）
#   睡觉：睡觉_1254.png（「闭眼微笑的发光爱心小猫」）：闭着的眼（平的睫毛线、往下垂的睫毛、上面的眼皮褶）、眉毛；嘴和母版一样，不取
#   低电量饿哭：低电量_1254.png（「低电量忧郁萌猫」）：八字眉、压得很低的上眼皮（整块取，同困困）、红色眼珠（中间一个低电量电池图标）、眼白、张开的小撇嘴
#   语音聆听：聆听_1254.png（「星璇圆框萌猫头像 1」）：眼珠（星璇、两颗大高光，略小、略往上）、眼白、上眼皮弧度、眉毛、微张的小嘴
#   眩晕：眩晕_1254.png：螺旋眼珠（小一圈、无高光）、眼白、上眼皮弧度、八字眉、张开的小嘴
#   左眨眼 / 右眨眼：左眨眼_1254.png、右眨眼_1254.png：闭着的那只眼（只取那一边）、两边眉毛；右眨眼图里睁着的那只眼珠花纹和母版不同，也取；嘴和母版一样，不取
# 输入：open_src.png（睁眼母版）、star_src.png、love_src.png、shy_src.png、layers.npy、geo.json
# 输出：variants.npy = {名字: {'iris': {'l','r'}, 'brows': {'l','r'}, 'lines': {'l','r'}, 'tears': {'l','r'}, 'lid': {'l','r'},
#                              'mouth': (rgb, a), 'mouth_name': str, 'shift': {...}}}
#   各部分都是 (rgb, a)，母版 1254 坐标；lid 是每列上眼皮（睫毛线下沿）比母版低多少（母版像素，列同 geo 的 U）；没有的部分不出现。
import json, os, numpy as np
from PIL import Image, ImageDraw
from scipy import ndimage
from scipy.spatial import ConvexHull
from face_lib import inpaint, feather
VARIANTS = {
    'star': {'src': 'star_src.png', 'iris': True, 'mouth': 'tongue_out'},
    'love': {'src': 'love_src.png', 'iris': True, 'mouth': 'love_smile'},
    'shy': {'src': 'shy_src.png', 'mouth': 'shy_smile',
            'brows': {'l': (370, 440, 545, 575), 'r': (705, 440, 885, 575)},
            'lines': {'l': (320, 775, 470, 840), 'r': (760, 790, 915, 860)}},
    # 泪：两汪泪的轮廓（上沿、下沿，母版坐标，按图描的点）；图里眼珠比母版低 2px，先对齐眼珠
    'sad': {'src': 'sad_src.png', 'mouth': 'sad_frown', 'mouth_grow': 12, 'mouth_feather': 30, 'lid': True, 'brow_solid': True,
            'brows': {'l': (370, 430, 560, 580), 'r': (695, 430, 890, 580)},
            'tears': {'l': {'top': [(318, 738), (322, 726), (330, 721), (340, 719), (356, 719), (370, 721), (396, 731), (410, 735),
                                    (422, 735), (450, 735), (474, 733), (484, 731), (500, 731), (514, 735), (520, 741), (521, 745)],
                            'bot': [(318, 738), (320, 745), (330, 753), (360, 759), (390, 763), (430, 765), (470, 763), (500, 758),
                                    (518, 752), (521, 745)]},
                      'r': {'top': [(728, 741), (732, 734), (744, 731), (760, 730), (774, 732), (786, 736), (804, 735), (820, 735),
                                    (840, 730), (860, 723), (880, 719), (900, 716), (912, 719), (922, 724), (928, 735), (930, 742)],
                            'bot': [(728, 741), (730, 748), (740, 755), (760, 761), (790, 765), (820, 766), (860, 765), (900, 760),
                                    (916, 755), (928, 748), (930, 742)]}}},
    # 生气：粗的倒八字眉（内端压到眼睛内上角，按图描眉毛和睫毛线的分界）、上眼皮内侧压低很多、眼珠略往鼻梁靠、小撇嘴「︿」
    'angry': {'src': 'angry_src.png', 'mouth': 'angry_frown', 'mouth_grow': 12, 'mouth_feather': 30, 'brow_solid': True, 'lid': True, 'iris_shift': True, 'hl_move': True,
              'brows': {'l': (370, 520, 600, 670), 'r': (650, 510, 910, 675)},
              'brow_cut': {'l': [(340, 598), (400, 600), (440, 606), (480, 622), (520, 638), (540, 645), (560, 651), (630, 665)],
                           'r': [(620, 670), (690, 662), (710, 656), (740, 644), (780, 622), (820, 607), (860, 592), (940, 582)]}},
    # 困困：眼皮压得很低（一半多）、眼珠小一圈（只露下半）、细的八字眉、小嘴
    'sleepy': {'src': 'sleepy_src.png', 'mouth': 'sleepy_small', 'mouth_grow': 12, 'mouth_feather': 30, 'brow_solid': True, 'iris_own': True,
               'lid': True, 'lid_reach': 140, 'lid_span': (0.3, 0.04), 'opening_from_lid': True, 'iris_aniso': True, 'lid_img': True,
               'brows': {'l': (370, 495, 530, 585), 'r': (725, 495, 885, 590)}},
    # 开心笑：图里五官整体比母版高（眼睛 7、眉毛 13–14、鼻子 20），按眼珠对齐（eyes_up），眉毛跟着眼睛一起挪；
    # 眼珠和母版一样大，只是下眼皮被笑起来的脸颊往上推了（中间约 20px）
    'happy': {'src': 'happy_src.png', 'iris': True, 'eyes_up': True, 'lower': True, 'mouth': 'happy_open', 'mouth_grow': 12, 'mouth_feather': 30, 'brow_solid': True,
              'brows': {'l': (370, 420, 510, 505), 'r': (745, 420, 880, 505)}},
    # 睡觉：闭着的眼是放松的平眼（不是闭眼母版那种 ^ 笑眯眼），眉毛比母版低 10–12px；嘴、腮红和母版一样
    'sleep': {'src': 'sleep_src.png', 'mouth': None, 'brow_solid': True, 'closed_img': True,
              'brows': {'l': (360, 460, 520, 560), 'r': (735, 460, 895, 560)}},
    # 语音聆听：抬眼专心听。五官整体比母版高一点（鼻子 8、眉毛 6–9px），眼珠略小、略往上，小嘴微张（没有 ω）
    'listen': {'src': 'listen_src.png', 'mouth': 'listen_open', 'mouth_grow': 12, 'mouth_feather': 30, 'brow_solid': True, 'iris_own': True, 'lid': True,
               'brows': {'l': (370, 400, 530, 510), 'r': (730, 400, 890, 510)}},
    # 低电量饿哭：上眼皮压得很低（中间约 69px），眼珠是红的、中间有电池图标。红眼珠的上沿和黑睫毛连成一片，
    # 量不出睫毛线下沿：眼皮按睫毛线上沿量（lid_top），开口上沿 = 母版上眼线跟着压下来的量
    'lowbat': {'src': 'lowbat_src.png', 'mouth': 'lowbat_open', 'mouth_grow': 12, 'mouth_feather': 30, 'brow_solid': True, 'iris_own': True, 'iris_red': True,
               'lid': True, 'lid_top': True, 'lid_reach': 100, 'opening_from_lid': True, 'lid_img': True,
               'brows': {'l': (370, 460, 530, 570), 'r': (725, 460, 890, 570)}},
    # 左眨眼 / 右眨眼：画面左边 / 右边那只眼闭着（比闭眼母版的 ^ 粗一点、睫毛多一点），同侧眉毛低一点、粗一点；嘴就是母版的笑嘴。
    # closed_img / iris 写成 'l' 或 'r'：只取那一边
    'winkl': {'src': 'winkl_src.png', 'mouth': None, 'brow_solid': True, 'closed_img': 'l',
              'brows': {'l': (365, 460, 520, 560), 'r': (735, 440, 895, 545)}},
    'winkr': {'src': 'winkr_src.png', 'mouth': None, 'brow_solid': True, 'closed_img': 'r', 'iris': 'l',
              'brows': {'l': (360, 440, 520, 545), 'r': (740, 460, 895, 560)}},
    # 眩晕：螺旋眼珠（粉紫色发光的螺旋，比母版小一圈、略往鼻梁靠，没有高光）、眼睛睁得大、八字眉、张开的小嘴；五官比母版高一点（鼻子 8px）
    'dizzy': {'src': 'dizzy_src.png', 'mouth': 'dizzy_open', 'mouth_grow': 12, 'mouth_feather': 30, 'brow_solid': True, 'iris_own': True, 'iris_purple': True, 'lid': True,
              'brows': {'l': (390, 425, 540, 530), 'r': (715, 425, 860, 530)}},
    'confused': {'src': 'confused_src.png', 'mouth': 'o_small', 'mouth_grow': 12, 'mouth_feather': 30, 'brow_solid': True, 'iris_own': True, 'lid': True,
                 'brows': {'l': (370, 400, 560, 520), 'r': (695, 400, 890, 520)}},
}
O = np.asarray(Image.open('open_src.png').convert('RGB')).astype(float)
D = np.load('layers.npy', allow_pickle=True).item()
geo = json.load(open('geo.json'))
H, W = O.shape[:2]
YY, XX = np.mgrid[0:H, 0:W].astype(float)
lO = O.mean(2)

def best_shift(lS, mask, rng, rx=range(-6, 7)):
    """图里的五官 = 母版位置 + (dx, dy)。在 mask 上找平均差最小的整数平移。"""
    best = None
    for dy in rng:
        for dx in rx:
            e = np.abs(np.roll(np.roll(lS, -dy, 0), -dx, 1)[mask] - lO[mask]).mean()
            if best is None or e < best[0]:
                best = (e, dx, dy)
    return best[1], best[2]

def to_master(img, dx, dy):
    return np.roll(np.roll(img, -dy, 0), -dx, 1)

def strokes(S, box, pink):
    """在 box 里取比周围毛色暗的笔画（眉毛 / 腮红斜线），返回整张大小的 (rgb, a)，位置不变。"""
    x0, y0, x1, y1 = box
    P = 30
    sub = S[y0 - P:y1 + P, x0 - P:x1 + P]
    L = sub.mean(2)
    bg = np.stack([ndimage.median_filter(sub[..., c], 31) for c in range(3)], -1)
    dark = bg.mean(2) - L
    cand = dark > (8 if pink else 12)
    if pink:
        cand &= (sub[..., 0] - sub[..., 1] > 45) & (sub[..., 0] > 200)
    inner = np.zeros_like(cand); inner[P:-P, P:-P] = True
    lab, n = ndimage.label(cand & inner)
    sz = ndimage.sum(cand, lab, range(1, n + 1))
    comp = np.isin(lab, [k + 1 for k in range(n) if (sz[k] >= 40 if pink else sz[k] == sz.max())])
    core = np.percentile(dark[comp], 60 if pink else 85)  # 斜线很细，缩小后会变淡，取低一点让线条更实
    a = np.clip((dark - 3) / max(core - 3, 1), 0, 1) * feather(ndimage.binary_dilation(comp, iterations=2), 3)
    rgb = np.clip((sub - (1 - a[..., None]) * bg) / np.maximum(a, 0.3)[..., None], 0, 255)
    full_rgb = np.zeros_like(S); full_a = np.zeros(S.shape[:2])
    full_rgb[y0 - P:y1 + P, x0 - P:x1 + P] = rgb; full_a[y0 - P:y1 + P, x0 - P:x1 + P] = a
    return full_rgb, full_a

def solid_strokes(S, box, cut=None):
    """粗的软笔刷眉毛（委屈）：底下的毛色用周围补出来，眉毛按一种颜色、按深浅给不透明度。
    strokes() 的中值底色会被粗眉毛拉暗，取出来的眉毛边上发白、发花。
    cut：一条折线 [(x, y), ...]，线以下不算眉毛（生气的眉毛内端几乎贴着睫毛线，按图描一条分界线）。"""
    x0, y0, x1, y1 = box
    P = 30
    sub = S[y0 - P:y1 + P, x0 - P:x1 + P]
    bg0 = np.stack([ndimage.median_filter(sub[..., c], 31) for c in range(3)], -1)
    dark = bg0.mean(2) - sub.mean(2)
    inner = np.zeros(dark.shape, bool); inner[P:-P, P:-P] = True
    below = np.zeros(dark.shape, bool)
    if cut is not None:
        cx_, cy_ = np.array(cut, float).T
        yy, xx = np.mgrid[y0 - P:y1 + P, x0 - P:x1 + P]
        below = yy >= np.interp(xx, cx_, cy_)
        inner &= ~below
    lab, n = ndimage.label((dark > 12) & inner)
    sz = ndimage.sum(lab > 0, lab, range(1, n + 1))
    comp = lab == int(np.argmax(sz)) + 1
    # 分界线以下（睫毛、眼珠）补底色时当成周围的毛色，免得把底色拉暗、眉毛下沿抠出洞
    sub_bg = sub.copy()
    if below.any(): sub_bg[below] = np.median(sub[(dark < 5) & ~below], 0)
    bg = inpaint(sub_bg, ndimage.binary_dilation(comp, iterations=8))
    core = comp & (dark >= np.percentile(dark[comp], 90))
    C = np.median(sub[core], 0)          # 最深处的眉色
    v = bg - C; u = bg - sub
    a = np.clip((u * v).sum(2) / np.maximum((v * v).sum(2), 1), 0, 1) * feather(ndimage.binary_dilation(comp, iterations=4), 3) * ~below
    rgb = np.clip(bg + (sub - bg) / np.maximum(a, 0.35)[..., None], 0, 255)   # 浅的地方保留原图的棕色，不变成粉
    full_rgb = np.zeros_like(S); full_a = np.zeros(S.shape[:2])
    full_rgb[y0 - P:y1 + P, x0 - P:x1 + P] = rgb; full_a[y0 - P:y1 + P, x0 - P:x1 + P] = a
    return full_rgb, full_a

def tears(S, guide, dy):
    """眼下那汪泪：按描的轮廓圈出来，算成叠在母版上的半透明贴片（最小不透明度反混合）。
    叠回母版正好还原成图里的样子；眼珠转动时贴片不动，眼珠在泪下面移动。"""
    Sa = to_master(S, 0, dy)
    out = {}
    for s, gd in guide.items():
        poly = []
        g = geo[s]
        for key in ('top', 'bot'):
            pts = np.array(gd[key], float)
            xs = np.arange(pts[0, 0], pts[-1, 0] + 0.5, 0.5)
            ys = ndimage.gaussian_filter1d(np.interp(xs, pts[:, 0], pts[:, 1]), 3, mode='nearest')
            if key == 'bot':  # 图里泪汪汪下面就是下眼睑，比母版眼睛下沿高几像素：贴片往下盖到母版下沿，把那条眼珠底边也盖上
                Bx = np.interp(xs, np.arange(g['x0'], g['x0'] + len(g['B'])), g['B'])
                ys = np.maximum(ys, Bx + 2)
            seg = list(zip(xs, ys))
            poly += seg if key == 'top' else seg[::-1]
        m = Image.new('L', (W, H), 0)
        ImageDraw.Draw(m).polygon(poly, fill=255)
        m = ndimage.binary_dilation(np.asarray(m) > 0, iterations=2)
        d = Sa - O
        need = np.where(d > 0, d / np.maximum(255 - O, 1), -d / np.maximum(O, 1)).max(2)
        a = np.clip(need, 0, 1) * feather(m, 2)
        rgb = np.clip(O + d / np.maximum(need, 1e-3)[..., None], 0, 255)
        out[s] = (np.where(a[..., None] > 0, rgb, 0), a)
    return out

def lash_bottom(img, g, reach=60, edge=False, soft=False):
    """每列上睫毛线（最粗那段深棕色）的中线（上沿和下沿的平均），母版坐标；找不到为 nan。edge=True 时给下沿。
    （以前只量下沿：委屈图里睫毛线比母版细，只按下沿移，睫毛线上沿会高出图里 1px 左右）
    reach：从母版上眼线往下找多远（困困的眼皮压得低，右眼外侧睫毛线比母版上眼线低 120 多，要找到 140）"""
    U = np.array(g['U']); x0 = g['x0']; n = len(U); lum = img.mean(2); rb = img[..., 0] - img[..., 2]
    bot = np.full(n, np.nan)
    for i in range(n):
        x = x0 + i; ya = int(U[i]) - 50; yb = int(U[i]) + reach
        dark = (lum[ya:yb, x] < 85) & (rb[ya:yb, x] > 8)
        lab, k = ndimage.label(dark)
        if k:
            sz = ndimage.sum(dark, lab, range(1, k + 1)); j = int(np.argmax(sz)) + 1
            if sz[j - 1] >= 4: r = np.nonzero(lab == j)[0]; bot[i] = ya + (r.max() if edge else (r.min() + r.max()) / 2)
        if soft and edge and not np.isnan(bot[i]):  # 下沿再往下带上睫毛线的浅棕软边（困困右眼外侧睫毛粗、软边宽，不带上会被圈进开口）
            y = int(bot[i])
            while y + 1 < yb and lum[y + 1, x] < 175 and rb[y + 1, x] > 40: y += 1
            bot[i] = y
        if soft and np.isnan(bot[i]):  # 眼角睫毛线细、颜色浅（困困右眼外眼角），放宽到浅棕色再找一次
            dark = (lum[ya:yb, x] < 175) & (rb[ya:yb, x] > 50)
            lab, k = ndimage.label(dark)
            if k:
                sz = ndimage.sum(dark, lab, range(1, k + 1)); j = int(np.argmax(sz)) + 1
                if sz[j - 1] >= 3: r = np.nonzero(lab == j)[0]; bot[i] = ya + (r.max() if edge else (r.min() + r.max()) / 2)
    return bot

def keep_fit(i, d, ok, tol=8):
    """量错的点不要：困困左眼内侧有 7 列把眼珠当成了睫毛线（低 40px）。拿四次曲线反复拟合，离曲线 tol 以上的点去掉"""
    for _ in range(3):
        fit = np.polyval(np.polyfit(i[ok], d[ok], 4), i)
        ok = ok & (np.abs(d - fit) < tol)
    return ok

def keep_med(d, ok, win=21, tol=25):
    """眼角睫毛下沿弯得厉害，四次曲线拟合不上：改和附近 win 列（只算量到的）的中位数比，差 tol 以上的点去掉。
    tol 要大：眼角那几列睫毛线连着眼眶往下弯，真的会比旁边低十几像素，去掉了开口就会把睫毛圈进来"""
    out = ok.copy(); n = len(d)
    for k in np.nonzero(ok)[0]:
        lo, hi = max(0, k - win // 2), min(n, k + win // 2 + 1)
        out[k] = abs(d[k] - np.median(d[lo:hi][ok[lo:hi]])) < tol
    return out

def lower_edge(img, g, reach=90):
    """每列下眼皮线（眼睛开口下沿）的位置：从母版下眼线 B 下面 8px 往上找，第一个暗（眼睑线、眼珠）或偏蓝（眼白）的像素"""
    B = np.array(g['B']); x0 = g['x0']; lum = img.mean(2); bg = img[..., 2] - img[..., 1]; out = np.full(len(B), np.nan)
    for i in range(len(B)):
        x = x0 + i; yb = int(B[i]) + 8
        k = np.nonzero((lum[yb - reach:yb + 1, x] < 200) | (bg[yb - reach:yb + 1, x] > 30))[0]
        if len(k): out[i] = yb - reach + k.max()
    return out

def lower_curve(Sa, g, span=(0.1, 0.05)):
    """图里下眼皮比母版高多少（每列，母版像素，≥0）。Sa＝已按眼珠对齐到母版的图。眼角两头量不准，沿用里面最近的值"""
    lo, hi = span if g['x0'] < 627 else span[::-1]
    d = lower_edge(O, g) - lower_edge(Sa, g)
    i = np.arange(len(d)); ok = ~np.isnan(d) & (i >= lo * len(d)) & (i <= (1 - hi) * len(d))
    ok = keep_fit(i, d, ok)
    d = np.interp(i, i[ok], d[ok])
    return np.clip(ndimage.gaussian_filter1d(ndimage.median_filter(d, 9, mode='nearest'), 6, mode='nearest'), 0, None)

def lash_top(img, g, reach=120, run=8):
    """每列睫毛线上沿（皮肤往下第一段连续 run 像素以上的深色/棕色），母版坐标；找不到为 nan。
    低电量图里红眼珠的上沿和黑睫毛连成一片，量不出下沿，只能按上沿量。"""
    U = np.array(g['U']); x0 = g['x0']; n = len(U); lum = img.mean(2); gr = img[..., 1] / np.maximum(img[..., 0], 1)
    top = np.full(n, np.nan)
    for i in range(n):
        x = x0 + i; ya = int(U[i]) - 60; yb = int(U[i]) + reach
        lab, k = ndimage.label((lum[ya:yb, x] < 150) & (gr[ya:yb, x] < 0.55))
        for j in range(1, k + 1):
            r = np.nonzero(lab == j)[0]
            if len(r) >= run: top[i] = ya + r.min(); break
    return top

def lid_curve(S, g, reach=60, span=0.15, top=False):
    """图里上眼皮（睫毛线）比母版低多少（每列）。眼角两头睫毛形状不同（母版上翘、图里下垂），量出来不可靠，
    两头各 15% 沿用里面最近的值，再抹平。span＝(外眼角, 内眼角) 各留多少不用：困困图里内眼角睫毛线平，量得准，只留 4%；
    外眼角图里睫毛线平着往外拖、母版往上翘，量出来偏小（外眼角露出一块亮眼白），沿用 30% 处的值"""
    so, si = span if isinstance(span, tuple) else (span, span)
    lo, hi = (so, si) if g['x0'] < 627 else (si, so)  # 左眼外眼角在左（列号小），右眼外眼角在右
    d = lash_top(S, g, reach) - lash_top(O, g) if top else lash_bottom(S, g, reach) - lash_bottom(O, g)
    i = np.arange(len(d)); ok = ~np.isnan(d) & (i >= lo * len(d)) & (i <= (1 - hi) * len(d))
    ok = keep_fit(i, d, ok)  # 先去掉量错的点再往两头沿用（不然困困左眼整个内眼角都沿用了那个错的值）
    d = np.interp(i, i[ok], d[ok])
    return ndimage.gaussian_filter1d(ndimage.median_filter(d, 9, mode='nearest'), 6, mode='nearest')

def closed_line(S, g):
    """图里闭着的眼：每列睫毛那道深色带的上沿（上眼皮边）和下沿（垂下来的睫毛），母版坐标，列同 geo 的 C。
    眼皮合到这里：下沿往上 2px（母版睫毛线合上时下沿就在这条线上，整条睫毛线盖在图里那道睫毛带上，交叉淡入淡出时不露出一道灰影）。"""
    L = S.mean(2); x0 = g['x0']; n = len(g['C']); i = np.arange(n)
    top = np.full(n, np.nan); bot = np.full(n, np.nan)
    for k in range(n):
        dk = np.nonzero(L[680:790, x0 + k] < 110)[0]
        if len(dk): top[k] = 680 + dk.min(); bot[k] = 680 + dk.max()
    ok = np.isfinite(bot)
    sm = lambda v: ndimage.gaussian_filter1d(ndimage.median_filter(np.interp(i, i[ok], v[ok]), 9, mode='nearest'), 6, mode='nearest')
    top, bot = sm(top), sm(bot)
    return bot - 2, top, bot

def extract(src, spec):
    S = np.asarray(Image.open(src).convert('RGB')).astype(float)
    lS = S.mean(2)
    out = {'iris': {}, 'shift': {}}
    esh = {}
    if spec.get('eyes_up'):  # 图里五官整体和母版不在一个高度（开心笑高 7px）：按眼珠外圈上半对齐（下半被抬起的下眼皮挡住）
        for s in 'lr':
            cx, cy, R = geo[s]['iris']
            r = np.hypot(XX - cx, YY - cy)
            esh[s] = best_shift(lS, (r > R - 6) & (r < R + 4) & (YY < cy + R * 0.3), range(-12, 7))
    # 眉毛、腮红斜线：和眼睛同一位置，不平移（眼睛要对齐时跟着眼睛一起挪，眉眼距离照图）
    Sb = to_master(S, 0, round(np.mean([v[1] for v in esh.values()]))) if esh else S
    for part in ('brows', 'lines'):
        if part in spec:
            solid = part == 'brows' and spec.get('brow_solid')
            out[part] = {s: solid_strokes(Sb, spec[part][s], spec.get('brow_cut', {}).get(s)) if solid else strokes(Sb, spec[part][s], part == 'lines') for s in 'lr'}
    if 'tears' in spec:  # 泪贴在眼珠上：按眼珠对齐
        cx, cy, R = geo['l']['iris']
        r = np.hypot(XX - cx, YY - cy)
        _, dy = best_shift(lS, (r > R - 6) & (r < R + 4) & (np.abs(YY - cy) < R * 0.5), range(-6, 7), range(0, 1))
        out['shift']['tears'] = [0, dy]
        out['tears'] = tears(S, spec['tears'], dy)
    if spec.get('iris_own'):  # 眼珠大小、位置都和母版不同：导出时从原图取（5_export.py own_iris）
        out['iris_own'] = True; out['src'] = src
        if 'iris_aniso' in spec: out['iris_aniso'] = spec['iris_aniso']
        if 'lid_img' in spec: out['lid_img'] = spec['lid_img']
        if spec.get('iris_red'): out['iris_red'] = True
        if spec.get('iris_purple'): out['iris_purple'] = True
    if spec.get('iris_shift'):  # 眼珠和母版一样，只是位置略偏（生气：两眼略往鼻梁靠）：用母版眼珠，按眼珠外圈量出偏移
        out['iris_shift'] = {}
        for s in 'lr':
            cx, cy, R = geo[s]['iris']
            r = np.hypot(XX - cx, YY - cy)
            out['iris_shift'][s] = list(best_shift(lS, (r > R - 6) & (r < R + 4) & (YY > cy), range(-12, 13), range(-10, 11)))
        print(src, 'iris shift (1254px):', out['iris_shift'])
    if spec.get('hl_move'):  # 大高光（眼珠上半那颗白点）：图里画低了一点，不被压低的眼皮整个盖住。按白点的宽和下沿量位置（上沿被睫毛挡住）
        out['hl_shift'] = {}
        for s in 'lr':
            cx, cy, R = geo[s]['iris']
            box = []
            for I in (O, S):
                m = (I.min(2) > 235) & (np.hypot(XX - cx, YY - cy) < R * 1.05) & (YY < cy)
                lab, k = ndimage.label(m); j = int(np.argmax(ndimage.sum(m, lab, range(1, k + 1)))) + 1
                ys, xs = np.nonzero(lab == j); box.append((xs.min(), xs.max(), ys.min(), ys.max()))
            (a0, a1, b0, b1), (c0, c1, d0, d1) = box
            ish = out.get('iris_shift', {}).get(s, (0, 0))
            out['hl_shift'][s] = [(c0 + c1) / 2 - (a0 + a1) / 2 - ish[0], d1 - b1 - ish[1]]
        print(src, 'highlight shift vs iris (1254px):', out['hl_shift'])
    if spec.get('lid'):
        out['lid'] = {s: lid_curve(S, geo[s], spec.get('lid_reach', 60), spec.get('lid_span', 0.15), spec.get('lid_top', False)) for s in 'lr'}
    if spec.get('opening_from_lid'):  # 图里的眼睛开口 = 图里睫毛线下沿以下、母版下眼线以上（眼白和白毛颜色太近，按颜色圈会连到毛上）
        out['opening'] = {}
        for s in 'lr':
            g = geo[s]; U = np.array(g['U']); B = np.array(g['B']); x0 = g['x0']; n = len(U)
            if spec.get('lid_top'):  # 睫毛线下沿量不出（低电量）：母版上眼线（睫毛下沿往下几像素）跟着眼皮压下来的量往下挪
                bot = U + out['lid'][s] - 5; i = np.arange(n); ok = np.ones(n, bool)
            else:
                bot = lash_bottom(S, g, spec.get('lid_reach', 60), edge=True, soft=True); i = np.arange(n); ok = ~np.isnan(bot)
            okf = keep_med(bot, ok); print(src, s, 'opening: dropped columns', np.nonzero(ok & ~okf)[0].tolist())
            # 去掉量错的列，再抹平一点（逐列量的下沿有 1px 的锯齿）
            bot = ndimage.gaussian_filter1d(ndimage.median_filter(np.interp(i, i[okf], bot[okf]), 5, mode='nearest'), 2, mode='nearest')
            xi = np.clip(XX.astype(int) - x0, 0, n - 1); inx = (XX >= x0) & (XX < x0 + n)
            out['opening'][s] = (YY > bot[xi] + 1) & (YY < B[xi]) & inx
        print(src, 'lid (360px):', {s: np.round(v[::30] / (1254 / 360), 1).tolist() for s, v in out['lid'].items()})
    # 眼珠：用眼珠外圈对齐，取母版眼珠图层的形状；被眼皮挡住的部分用看得见的部分补齐
    for s in ((spec['iris'] if isinstance(spec['iris'], str) else 'lr') if spec.get('iris') else ''):
        cx, cy, R = geo[s]['iris']
        r = np.hypot(XX - cx, YY - cy)
        dx, dy = esh[s] if s in esh else best_shift(lS, (r > R - 6) & (r < R + 4), range(-10, 7))
        out['shift'][f'eye_{s}'] = [dx, dy]
        rgb = to_master(S, dx, dy)
        a = D['layers'][s]['iris'][1]
        seen = ndimage.binary_erosion(D['layers'][s]['bg'][1] > 0.5, iterations=3)
        if spec.get('lower'):  # 下眼皮抬起：图里下眼皮以下的眼珠看不见（那里是脸颊），当作挡住、补出来
            g = geo[s]; lb = lower_curve(rgb, g); out.setdefault('lid_b', {})[s] = lb
            xi = np.clip(XX.astype(int) - g['x0'], 0, len(lb) - 1)
            seen &= YY < (np.array(g['B']) - lb)[xi] - 4
        out['iris'][s] = (inpaint(rgb, (a > 0) & ~seen), a.copy())
    if 'lid_b' in out:
        out['src'] = src   # 5_export.py 从原图取下眼皮（lid_img_b）
        print(src, 'lower lid raise (360px):', {s: np.round(v[::30] / (1254 / 360), 1).tolist() for s, v in out['lid_b'].items()})
    if spec.get('closed_img'):  # 闭着的眼：5_export.py 从原图整块取（closed_img），眼皮合到图里的睫毛线上（close_fx）
        out['close'] = {}; out['close_band'] = {}
        for s in (spec['closed_img'] if isinstance(spec['closed_img'], str) else 'lr'):
            q, top, bot = closed_line(S, geo[s]); out['close'][s] = q; out['close_band'][s] = (top, bot)
        out['src'] = src
        print(src, 'closed line vs master arc C (360px, +=lower):', {s: np.round((out['close'][s] - np.array(geo[s]['C']))[::30] / (1254 / 360), 1).tolist() for s in out['close']})
    if not spec.get('mouth'):  # 嘴和母版一样（睡觉）
        return out
    # 嘴：用鼻子对齐；范围 = 和母版差别明显的部分（张开的嘴、舌头、嘴边两瓣）的凸包，鼻子以下
    nose = (XX > 580) & (XX < 670) & (YY > 730) & (YY < 800)
    dx, dy = best_shift(lS, nose, range(-20, 31), range(-16, 17))
    out['shift']['mouth'] = [dx, dy]
    Sm = to_master(S, dx, dy)
    d = np.abs(Sm - O).max(2)
    zone = (((XX - 622) / 105) ** 2 + ((YY - 855) / 85) ** 2 < 1) & (YY >= 792)
    blob = ndimage.binary_opening(ndimage.gaussian_filter(d, 1.5) > 28, iterations=2) & zone
    lab, n = ndimage.label(blob)
    keep = np.zeros_like(blob)
    for k in range(1, n + 1):
        if (lab == k).sum() > 150:
            keep |= lab == k
    ys, xs = np.nonzero(keep)
    pts = np.stack([xs, ys], 1)
    hull = pts[ConvexHull(pts).vertices]
    m = Image.new('L', (W, H), 0)
    ImageDraw.Draw(m).polygon([tuple(p) for p in hull], fill=255)
    m = (np.asarray(m) > 0) & (YY >= 792)
    m = ndimage.binary_dilation(m, iterations=spec.get('mouth_grow', 3))  # 委屈的撇嘴比母版的笑嘴窄，多扩一点盖住母版嘴角
    out['mouth'] = (Sm, np.maximum(feather(m, spec.get('mouth_feather', 7)) * 0.999, m.astype(float)))  # 委屈图的嘴边毛色比母版浅一点，软边放宽才看不出边
    print(src, 'shift', out['shift'], 'mouth bbox', xs.min(), xs.max(), ys.min(), ys.max())
    return out

V = {}
for name, spec in VARIANTS.items():
    if not os.path.exists(spec['src']):
        continue
    V[name] = extract(spec['src'], spec)
    if spec.get('mouth'): V[name]['mouth_name'] = spec['mouth']
np.save('variants.npy', V, allow_pickle=True)

if __name__ == '__main__':
    for name, v in V.items():
        comp = O.copy()
        if 'brows' in v:  # 母版眉毛先抹掉（用补好的底图）
            sk = np.load('skin.npy').astype(float); bm = np.load('masks.npy')[2]
            comp[bm] = sk[bm]
        for part in ('iris', 'brows', 'lines', 'tears'):
            for s, (rgb, a) in v.get(part, {}).items():
                comp = comp * (1 - a[..., None]) + rgb * a[..., None]
        if 'mouth' in v:
            rgb, a = v['mouth']
            comp = comp * (1 - a[..., None]) + rgb * a[..., None]
        Image.fromarray(np.clip(comp, 0, 255).astype('uint8')).crop((250, 400, 1000, 960)).save(f'{name}_test.png')
