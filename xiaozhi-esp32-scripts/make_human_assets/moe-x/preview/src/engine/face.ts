// 母版五官变化：在睁眼和闭眼母版上叠加五官，眼内特效跟随眼睑裁剪。
// 素材由 paopao/face/build_face.py 从两张母版拆出（2× 分辨率）：
//   skin    —— 去掉眼睛和眉毛的母版（眼区取自闭眼母版的眼皮），头、耳朵、身体、爪子、胡须都是母版原样；
//   眼睛    —— 眼白底、虹膜（5 档瞳孔大小）、高光、上睫毛线、闭眼弧线（闭眼母版）；
//   眉毛    —— 母版眉毛，可上下移、可转角度；
//   嘴      —— 在母版的嘴上画出来的张嘴/撇嘴等口型（rest_smile 就是母版的嘴）。
// 眼皮是连续的数值：a 上眼皮落下（占眼睛高度的比例）、b 下眼皮上抬、t 倾斜（+1 内眼角压低＝生气，-1 外眼角压低＝委屈）、
// f 眼皮变平、c 闭合（1＝闭眼母版的笑眯眼）。眨眼就是把 c 推到 1：上下眼皮合到闭眼母版那条弧线上。
// 换表情时这些数值补间，所以眼皮、眉毛是慢慢变过去的。
import { clamp, ease } from './easing';
import { drawChargingEye } from './charging';
import type { AvatarState } from './types';

interface Img { file: string; x: number; y: number; w: number; h: number }
interface EyeMeta {
  /** lash.b：每列睫毛层最低那个像素（360 坐标）。 */
  bg: Img; iris: Record<string, Img>; hl: Img; lash: Img & { b?: number[] }; arc: Img; iris_fx?: Record<string, Img>;
  /** G：每列睫毛线下沿到上眼线 U 的距离（中间是一道浅色眼白边，属于眼白层）。 */
  G?: number[];
  /** 表情图里取出的：眼下的泪（半透明贴片，如委屈）、上眼皮每列再往下压多少（360 像素）。名字＝特效通道 fx.<名字>。 */
  tear_fx?: Record<string, Img>;
  lid_fx?: Record<string, number[]>;
  /** 下眼皮每列再往上抬多少（360 像素，开心笑：笑起来脸颊把下眼皮推上来）。 */
  lid_fx_b?: Record<string, number[]>;
  /** 大小、位置和母版不同的特效眼珠（如发呆：小一圈、看向右上）：iris_fx 里这张图以母版眼珠为中心，
   *  iris_off = [dx, dy, 大小] 或 [dx, dy, 横, 竖]（困困：图里眼珠只露下半，显得扁）：它在表情图里的位置相对母版眼珠的偏移（360 像素）和大小比例。
   *  按特效强度移过去、缩过去；母版眼珠同时跟着移、缩并淡出，两颗眼珠始终一样大、在同一位置。 */
  iris_off?: Record<string, [number, number, number?, number?]>;
  /** 同一张表情图里的眼白（眼珠位置补成眼白，带图里的下眼睑），和这种眼珠一起淡入。 */
  bg_fx?: Record<string, Img>;
  /** 眼珠上半那颗大高光（另存一张，不在 hl 里），hl_off＝按特效把它再往哪挪（360 像素，相对眼珠；生气时眼皮压低，图里的高光画低了）。 */
  hl_top?: Img;
  hl_off?: Record<string, [number, number]>;
  /** 表情图里整块取出的上眼皮（困困：细平的睫毛线、外眼角往外甩的几根睫毛、上面那道双眼皮褶），按特效强度淡入，盖住母版睫毛线。
   *  top：每列图里开口上沿（360 坐标）。 */
  lid_img?: Record<string, Img & { top: number[] }>;
  /** 表情图里取出的下眼皮（开心笑：眼珠下沿那圈深色描边画在下眼皮线上，连同眼睑线和下面的毛），每列跟着下眼皮走。 */
  lid_img_b?: Record<string, Img>;
  /** 表情图里闭着的眼（睡觉：平的睫毛线、垂下来的睫毛、上面的眼皮褶），闭眼时代替闭眼母版的 ^ 弧线；
   *  close_fx：闭眼时上下眼皮合到哪（每列，360 坐标），代替 C，眼皮直接合到图里的睫毛线上。 */
  closed_img?: Record<string, Img>;
  /** closed_img 里只有睫毛的那部分（比底图暗的像素），像闭眼弧线一样画在最上面。 */
  closed_lash?: Record<string, Img>;
  close_fx?: Record<string, number[]>;
  x0: number; U: number[]; C: number[]; B: number[]; iris_c: [number, number]; iris_r: number; center?: [number, number];
}
interface FaceMeta {
  skin: { file: string };
  eyes: Record<Side, EyeMeta>;
  brows: Record<Side, Img & { pivot: [number, number] }>;
  mouths: Record<string, Img>;
  /** 表情图里取出的眉毛（害羞、委屈）、腮红斜线（害羞），按特效强度 fx.<名字> 淡入。 */
  brow_fx?: Record<string, Record<Side, Img>>;
  cheek_fx?: Record<string, Record<Side, Img>>;
  fx: { heart: { file: string; size: number }; star: { file: string; size: number } };
  cheeks: { l: [number, number]; r: [number, number]; radius: number };
}
type Side = 'l' | 'r';

interface LidShape { a: number; b: number; t: number; f: number; c: number }
/** 眼皮形状（emotions.json 的 lid.l / lid.r）→ 数值。 */
export const LID_SHAPES: Record<string, LidShape> = {
  open: { a: 0, b: 0, t: 0, f: 0, c: 0 },
  '25': { a: 0.16, b: 0.08, t: 0, f: 0, c: 0 },
  '50': { a: 0.27, b: 0.2, t: 0, f: 0, c: 0 },
  shy_soft: { a: 0.13, b: 0.02, t: 0, f: 0.3, c: 0 }, // 害羞：上眼皮稍微压低、变平（按 yann 给的害羞图）
  '75': { a: 0.45, b: 0.28, t: 0, f: 0, c: 0 },
  closed: { a: 0, b: 0, t: 0, f: 0, c: 1 },
  crescent_smile: { a: 0, b: 0, t: 0, f: 0, c: 1 }, // 闭眼母版的眼睛本身就是笑眯眼
  wink_arc: { a: 0, b: 0, t: 0, f: 0, c: 1 },
  sleepy_60: { a: 0.5, b: 0.06, t: 0, f: 0.6, c: 0 },
  angry_40: { a: 0.36, b: 0.12, t: 1.25, f: 0.8, c: 0 },
  sad_tilt: { a: 0.2, b: 0.02, t: -1.1, f: 0.5, c: 0 }, // 现在没有表情用（委屈、低电量饿哭都改用图里量出的眼皮弧度）
};
/** 眉形 → 往内移动（像素，正＝往鼻梁方向）、上下移动（像素，正＝往下）和内侧压低的角度（度，正＝内侧往下＝生气，负＝内侧抬起＝委屈）。 */
export const BROW_SHAPES: Record<string, { dx?: number; dy: number; rot: number }> = {
  neutral: { dy: 0, rot: 0 },
  up: { dy: -3, rot: 0 },
  down: { dy: 2.5, rot: 0 },
  sad: { dy: -3, rot: -20 },
  // 委屈图里的八字眉比母版眉毛低 13、往里 7、内侧多抬 15°：母版眉毛移到那里再淡出，和图里的眉毛对上，换的时候不会出现两道眉
  sad_img: { dx: 7, dy: 13, rot: -15 },
  // 发呆图里的眉毛：比母版高一点、整体略往画面左边、内侧略抬（两边不一样，分左右）
  confused_img_l: { dx: -2.1, dy: -1.3, rot: -8.6 },
  confused_img_r: { dx: 2, dy: -1.4, rot: -4.3 },
  angry: { dy: 5, rot: 24 },
  // 生气图里的倒八字眉：比母版眉毛低 41–44、往里 13、内侧压低约 45°（分左右）
  angry_img_l: { dx: 13.6, dy: 40.9, rot: 46.6 },
  angry_img_r: { dx: 12.5, dy: 43.7, rot: 45 },
  // 困困图里的细八字眉：比母版眉毛低 22–25、略往里（分左右，按图量）
  sleepy_img_l: { dx: 3.6, dy: 22.4, rot: -1.8 },
  sleepy_img_r: { dx: 2.5, dy: 24.9, rot: -6.1 },
  // 开心笑图里的眉毛：和母版眉毛差不多，高 2px（按眼睛对齐后量）
  happy_img_l: { dx: -0.5, dy: -2, rot: 0.8 },
  happy_img_r: { dx: -0.9, dy: -2.4, rot: 1.1 },
  // 睡觉图里的眉毛：闭着眼放松下来，比母版眉毛低 12–13px，略转（分左右，按图量）
  sleep_img_l: { dx: -1.4, dy: 12.7, rot: 3.3 },
  sleep_img_r: { dx: -0.2, dy: 12.3, rot: 2.3 },
  // 语音聆听图里的眉毛：比母版高 2–3px，内侧略往下转（分左右，按图量）
  listen_img_l: { dx: 0.9, dy: -2.2, rot: 7.1 },
  listen_img_r: { dx: 1.1, dy: -2.8, rot: 8.7 },
  // 低电量图里的八字眉：比母版眉毛低 15–16、往里 4–5、内侧抬起约 13°（分左右，按图量）
  lowbat_img_l: { dx: 4.7, dy: 15.7, rot: -13.5 },
  lowbat_img_r: { dx: 4.4, dy: 15.2, rot: -13.1 },
  // 左眨眼 / 右眨眼图里的眉毛：闭着那只眼的眉毛低 12–13px，另一边就是母版眉毛（分左右，按图量）
  winkl_img_l: { dx: -0.9, dy: 13.2, rot: 3.5 },
  winkl_img_r: { dx: 0, dy: 0.1, rot: -0.6 },
  winkr_img_l: { dx: 0, dy: -0.6, rot: 0.1 },
  winkr_img_r: { dx: -1.6, dy: 11.7, rot: 0.5 },
  // 眩晕图里的眉毛：八字眉，比母版低 5px、内侧抬起 7–9°
  dizzy_img_l: { dx: 6.8, dy: 5.2, rot: -8.8 },
  dizzy_img_r: { dx: 6.6, dy: 4.8, rot: -7.3 },
};
/** 表情图里取出的眉毛本来所在的眉形（委屈的八字眉在 sad_img 的位置；害羞的眉毛就在母版眉毛的位置）。 */
const FX_BROW: Record<string, string> = { sad: 'sad_img', confused: 'confused_img', angry: 'angry_img', sleepy: 'sleepy_img', happy: 'happy_img', sleep: 'sleep_img', listen: 'listen_img', lowbat: 'lowbat_img', winkl: 'winkl_img', winkr: 'winkr_img', dizzy: 'dizzy_img' };
/** 会转的螺旋眼珠（眩晕）：螺旋中心（在眼珠图里的位置，360 像素）和"由外向内"的转向（+1＝画面上顺时针）。
 *  按 yann 的眩晕图量的（spin_fit.py）：螺旋中心比眼珠中心偏下 3–5px，两只眼的螺旋左右镜像，所以转向相反。 */
const SPIN: Record<string, Record<Side, { x: number; y: number; dir: number }>> = {
  dizzy: { l: { x: 30.42, y: 32.34, dir: 1 }, r: { x: 23.9, y: 34.4, dir: -1 } },
};
/** 螺旋转速（弧度/秒，0.85 秒一圈，和固件的 12 帧动画一样快）、里圈整块转的半径（360 像素）、外圈保持原样的比例（贴着眼珠边那一圈光环和上面的暗影基本不动）。 */
const SPIN_RATE = (Math.PI * 2) / 0.85, SPIN_RIN = 14, SPIN_RIM = 0.25;
/** 特效 → 强度。 */
const FX_LEVELS: Record<string, Record<string, number>> = {
  love: { 'fx.love': 1 },
  star: { 'fx.star': 1 },
  tear_pool: { 'fx.pool': 1 },
  tear_drop: { 'fx.pool': 0.7, 'fx.cry': 1 },
  shy: { 'fx.shy': 1 },
  sad: { 'fx.sad': 1 },
  confused: { 'fx.confused': 1 },
  angry: { 'fx.angry': 1 },
  sleepy: { 'fx.sleepy': 1 },
  happy: { 'fx.happy': 1 },
  sleep: { 'fx.sleep': 1 },
  listen: { 'fx.listen': 1 },
  lowbat: { 'fx.lowbat': 1 },
  charging: { 'fx.charging': 1 },
  dizzy: { 'fx.dizzy': 1 },
  winkl: { 'fx.winkl': 1 },
  winkr: { 'fx.winkr': 1 },
};
export const FACE_CHANNELS = [
  'fx.charging',
  'lid.l.a', 'lid.l.b', 'lid.l.t', 'lid.l.f', 'lid.l.c', 'lid.r.a', 'lid.r.b', 'lid.r.t', 'lid.r.f', 'lid.r.c',
  'brow.l.dx', 'brow.l.dy', 'brow.l.rot', 'brow.r.dx', 'brow.r.dy', 'brow.r.rot', 'fx.love', 'fx.star', 'fx.pool', 'fx.cry', 'fx.shy', 'fx.sad', 'fx.confused', 'fx.angry', 'fx.sleepy', 'fx.happy', 'fx.sleep', 'fx.listen', 'fx.lowbat', 'fx.dizzy', 'fx.winkl', 'fx.winkr',
];

/** 由情绪的字符串通道（眼皮、眉形、特效）算出五官数值，供补间。 */
export function faceTargets(p: Record<string, string | number>): Record<string, number> {
  const out: Record<string, number> = {};
  for (const s of ['l', 'r'] as const) {
    const lid = LID_SHAPES[String(p[`lid.${s}`] ?? 'open')] ?? LID_SHAPES.open;
    out[`lid.${s}.a`] = lid.a; out[`lid.${s}.b`] = lid.b; out[`lid.${s}.t`] = lid.t; out[`lid.${s}.f`] = lid.f; out[`lid.${s}.c`] = lid.c;
    const br = BROW_SHAPES[String(p[`brow.${s}`] ?? 'neutral')] ?? BROW_SHAPES.neutral;
    out[`brow.${s}.dx`] = br.dx ?? 0; out[`brow.${s}.dy`] = br.dy; out[`brow.${s}.rot`] = br.rot;
  }
  for (const k of FACE_CHANNELS) if (k.startsWith('fx.')) out[k] = 0;
  Object.assign(out, FX_LEVELS[String(p.fx ?? 'none')] ?? {});
  return out;
}

/** 眼皮压下时睫毛线多走的量：G 先往两边扩 8 列再抹平，且不小于 G。睫毛线整条平滑地沉，不出台阶。 */
const sagCache = new WeakMap<EyeMeta, Float32Array>();
function lashSag(E: EyeMeta) {
  let out = sagCache.get(E);
  if (out) return out;
  const G = E.G ?? [], N = E.U.length, R = 8, S = 4;
  const mx = new Float32Array(N);
  for (let i = 0; i < N; i++) for (let j = Math.max(0, i - R); j <= Math.min(N - 1, i + R); j++) mx[i] = Math.max(mx[i], G[j] ?? 0);
  out = new Float32Array(N);
  for (let i = 0; i < N; i++) {
    let sw = 0, sv = 0;
    for (let j = i - 3 * S; j <= i + 3 * S; j++) { const w = Math.exp(-((j - i) ** 2) / (2 * S * S)); sw += w; sv += w * mx[clamp(j, 0, N - 1)]; }
    out[i] = Math.max(sv / sw, G[i] ?? 0);
  }
  sagCache.set(E, out);
  return out;
}
const TILT_PX = 9.5; // 倾斜时眼角上下的最大差（360 像素）
const smoothstep = (e0: number, e1: number, x: number) => { const t = clamp((x - e0) / (e1 - e0), 0, 1); return t * t * (3 - 2 * t); };

function loadImage(url: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error(url));
    img.src = url;
  });
}

export class FaceRig {
  meta!: FaceMeta;
  ready = false;
  skin!: HTMLImageElement;
  private img = new Map<string, HTMLImageElement>();
  private mouthCur = 'rest_smile';
  private mouthPrev = 'rest_smile';
  private mouthT = -1e9;
  /** 眩晕螺旋转过的角度（按眩晕强度积分，强度回到 0 时清零）。 */
  private spin = 0;
  private spinT = 0;
  private spinCache = new Map<string, { c: HTMLCanvasElement; x: CanvasRenderingContext2D; src: Uint8ClampedArray; out: ImageData; d: Float32Array; th: Float32Array; Rt: Float32Array; Re: Float32Array }>();

  async load(base: string) {
    try {
      const r = await fetch(`${base}/face.json`);
      if (!r.ok) return;
      this.meta = await r.json();
    } catch { return; }
    const files = new Set<string>([this.meta.skin.file, this.meta.fx.heart.file, this.meta.fx.star.file]);
    for (const e of Object.values(this.meta.eyes)) {
      for (const im of [e.bg, e.hl, ...(e.hl_top ? [e.hl_top] : []), e.lash, e.arc, ...Object.values(e.iris), ...Object.values(e.iris_fx ?? {}), ...Object.values(e.tear_fx ?? {}), ...Object.values(e.bg_fx ?? {}), ...Object.values(e.lid_img ?? {}), ...Object.values(e.lid_img_b ?? {}), ...Object.values(e.closed_img ?? {}), ...Object.values(e.closed_lash ?? {})]) files.add(im.file);
    }
    for (const b of Object.values(this.meta.brows)) files.add(b.file);
    for (const g of [...Object.values(this.meta.brow_fx ?? {}), ...Object.values(this.meta.cheek_fx ?? {})]) for (const im of Object.values(g)) files.add(im.file);
    for (const m of Object.values(this.meta.mouths)) files.add(m.file);
    await Promise.all([...files].map(async (f) => this.img.set(f, await loadImage(`${base}/${f}`))));
    this.skin = this.img.get(this.meta.skin.file)!;
    this.ready = true;
  }

  /** 叠一层圆形光晕（加亮混合）。 */
  private glow(ctx: CanvasRenderingContext2D, x: number, y: number, r: number, rgb: string, a: number) {
    if (a <= 0.003) return;
    const g = ctx.createRadialGradient(x, y, 0, x, y, r);
    g.addColorStop(0, `rgba(${rgb},${a.toFixed(3)})`);
    g.addColorStop(1, `rgba(${rgb},0)`);
    ctx.save();
    ctx.globalCompositeOperation = 'lighter';
    ctx.fillStyle = g;
    ctx.fillRect(x - r, y - r, r * 2, r * 2);
    ctx.restore();
  }

  private put(ctx: CanvasRenderingContext2D, im: Img, dx = 0, dy = 0) {
    ctx.drawImage(this.img.get(im.file)!, im.x + dx, im.y + dy, im.w, im.h);
  }

  /** 画五官（底图 skin 已由渲染器画好）。now：仿真时间（ms）。 */
  draw(ctx: CanvasRenderingContext2D, st: AvatarState, holdClosed: boolean, now: number) {
    const n = st.num;
    const blink = holdClosed ? 1 : clamp(n.blink ?? 0, 0, 1);
    const dz = clamp(n['fx.dizzy'] ?? 0, 0, 1);
    this.spin = dz > 0.001 ? (this.spin + (SPIN_RATE * smoothstep(0, 1, dz) * clamp(now - this.spinT, 0, 100)) / 1000) % (Math.PI * 2) : 0;
    this.spinT = now;
    this.drawBlush(ctx, n.cheek ?? 1, n['fx.shy'] ?? 0);
    for (const s of ['l', 'r'] as const) this.drawEye(ctx, s, n, blink, now);
    for (const s of ['l', 'r'] as const) this.drawBrow(ctx, s, n);
    this.drawMouth(ctx, st.str.mouth ?? 'rest_smile', now, (n.lip ?? 0) > 0);
    if ((n['fx.cry'] ?? 0) > 0.01) this.drawCry(ctx, n['fx.cry'], now);
  }

  /** 眼皮曲线：L 上眼皮下沿，M 下眼皮上沿（每列一个值）。 */
  lids(s: Side, n: Record<string, number>, blink: number) {
    const E = this.meta.eyes[s], N = E.U.length, mid = (N - 1) / 2, sgn = s === 'l' ? 1 : -1;
    const a = clamp(n[`lid.${s}.a`] ?? 0, 0, 1), b = clamp(n[`lid.${s}.b`] ?? 0, 0, 1);
    const t = n[`lid.${s}.t`] ?? 0, f = clamp(n[`lid.${s}.f`] ?? 0, 0, 1);
    const c = Math.max(clamp(n[`lid.${s}.c`] ?? 0, 0, 1), blink);
    const L = new Float32Array(N), M = new Float32Array(N), F = new Float32Array(N);
    let mean = 0;
    // 表情图里量出的眼皮弧度（委屈：外侧压低多、内侧少），按特效强度加上去
    const extra = Object.entries(E.lid_fx ?? {}).map(([k, v]) => [clamp(n[`fx.${k}`] ?? 0, 0, 1), v] as const).filter(([w]) => w > 0.001);
    const extraB = Object.entries(E.lid_fx_b ?? {}).map(([k, v]) => [clamp(n[`fx.${k}`] ?? 0, 0, 1), v] as const).filter(([w]) => w > 0.001);
    // 闭眼时合到哪：闭眼弧线 C，按特效换成图里闭着的眼的睫毛线（睡觉）
    const closeTo = Object.entries(E.close_fx ?? {}).map(([k, v]) => [clamp(n[`fx.${k}`] ?? 0, 0, 1), v] as const).filter(([w]) => w > 0.001);
    for (let i = 0; i < N; i++) {
      const h = E.B[i] - E.U[i];
      L[i] = E.U[i] + a * h + (a > 0 ? (t * TILT_PX * sgn * (i - mid)) / mid : 0) * Math.min(1, a * 4);
      for (const [w, v] of extra) F[i] += w * (v[i] ?? 0);
      L[i] += F[i];
      M[i] = E.B[i] - b * h;
      for (const [w, v] of extraB) M[i] -= w * (v[i] ?? 0);
      mean += L[i] / N;
    }
    for (let i = 0; i < N; i++) {
      // 变平：上眼皮往一条水平线靠（只往下压，不往上抬）
      L[i] = Math.max(L[i], L[i] + f * (mean - L[i]) * Math.min(1, a * 4));
      // 闭合：上下眼皮合到闭眼弧线 C（眼皮本来就比 C 低时，由下眼皮上来合）
      let Ci = E.C[i];
      for (const [w, v] of closeTo) Ci += w * ((v[i] ?? Ci) - Ci);
      const Q = Math.max(Ci, L[i]);
      L[i] += c * (Q - L[i]);
      M[i] += c * (Q + 1.15 - M[i]);
      F[i] *= 1 - c;
    }
    // F：L 里从表情图量来的那部分（睫毛线整条照图移动，不再多走 G），闭眼时淡掉
    return { L, M, F, a, b, c, closed: smoothstep(0.82, 1, c) };
  }

  private drawEye(ctx: CanvasRenderingContext2D, s: Side, n: Record<string, number>, blink: number, now: number) {
    const E = this.meta.eyes[s], N = E.U.length, x0 = E.x0;
    const { L, M, F, b, c, closed } = this.lids(s, n, blink);
    // 闭着的眼：闭眼母版的 ^ 弧线（最后画）；睡觉时换成图里的闭眼。图里的闭眼是整块的（连眼皮带毛），
    // 画在最底下：眼皮已经合到图里的睫毛线上，它在合眼的最后一段淡入，还没合上的那条缝和母版睫毛线画在它上面，不会被它盖成灰的；
    // 图里的睫毛（closed_lash）再像闭眼弧线一样画在最上面，接上淡出的母版睫毛线
    const shut = Object.entries(E.closed_img ?? {}).map(([k, im]) => [k, im, smoothstep(0.3, 0.8, clamp(n[`fx.${k}`] ?? 0, 0, 1))] as const).filter(([, , w]) => w > 0.001);
    const shutW = Math.min(1, shut.reduce((acc, [, , w]) => acc + w, 0));
    if (closed > 0) {
      for (const [, im, w] of shut) { ctx.globalAlpha = closed * w; this.put(ctx, im); }
      ctx.globalAlpha = 1;
    }
    // 开口上沿 T = 睫毛线下沿。睁眼时比上眼线 U 高 G（中间那道浅色眼白边画在眼白层里，跟着眼白，不跟睫毛）；
    // 眼皮压下来时眼白边被盖住：睫毛线多往下走 G，开口上沿和它一起落到 L（2026-10-16 yann）。
    // 盖住的程度按整只眼一个尺度算，睫毛线多走的量用抹平的 Gs（2026-10-17：逐列多走 G 时，G 两头的坡让睫毛上沿出台阶）。
    // 表情图量来的眼皮弧度 F 不算在内：图里睫毛线就在那儿，照着放。
    const G = E.G ?? [], Gs = lashSag(E), gm = Math.max(0.01, ...G);
    const cover = (i: number) => smoothstep(0, gm, L[i] - E.U[i] - F[i]);
    const T = new Float32Array(N);
    for (let i = 0; i < N; i++) T[i] = L[i] - (G[i] ?? 0) * (1 - cover(i));
    // 图里的上眼皮（困困）：每列跟着眼皮走（换表情时从上面落下来），停住时正好在图里的位置；
    // 眨眼时淡出、换回母版睫毛线往下合（贴片两头带着眼角那道竖的眼线，跟着往下走会拖到下眼皮下面）。
    // 开口上沿不低于贴片里图的开口上沿，两者之间不露出一道皮肤
    // 贴片画在不眨眼时的位置：眨眼时它原地淡出，不跟着眼皮往下走（跟着走时内眼角那段眼线会拖到下眼皮下面，成一道灰尾巴；2026-10-17 低电量）
    const lidIm: [Img & { top: number[] }, number, Float32Array][] = [];
    let Lr: Float32Array | null = null;
    for (const [k, im] of Object.entries(E.lid_img ?? {})) {
      const a = smoothstep(0.4, 1, clamp(n[`fx.${k}`] ?? 0, 0, 1)) * (1 - smoothstep(0, 0.4, c));
      if (a <= 0.001) continue;
      if (!Lr) Lr = blink > 0 ? this.lids(s, n, 0).L : L;
      const v = E.lid_fx?.[k] ?? [], off = new Float32Array(im.w);
      for (let X = im.x; X < im.x + im.w; X++) {
        const i = clamp(X - x0, 0, N - 1);
        off[X - im.x] = Lr[i] - E.U[i] - (v[i] ?? 0);
        if (X - x0 === i && T[i] < M[i]) T[i] -= a * Math.max(0, T[i] - (im.top[X - im.x] + L[i] - E.U[i] - (v[i] ?? 0) - 0.5));
      }
      lidIm.push([im, a, off]);
    }
    const lidA = Math.max(0, ...lidIm.map(([, a]) => a));
    let open = false;
    for (let i = 0; i < N; i++) if (M[i] - T[i] > 0.3) { open = true; break; }
    if (open && closed < 1) {
      ctx.save();
      ctx.beginPath();
      ctx.moveTo(x0 - 0.5, T[0]);
      for (let i = 0; i < N; i++) ctx.lineTo(x0 + i, T[i]);
      ctx.lineTo(x0 + N - 0.5, T[N - 1]);
      ctx.lineTo(x0 + N - 0.5, Math.max(M[N - 1], T[N - 1]));
      for (let i = N - 1; i >= 0; i--) ctx.lineTo(x0 + i, Math.max(M[i], T[i]));
      ctx.lineTo(x0 - 0.5, Math.max(M[0], T[0]));
      ctx.closePath();
      ctx.clip();
      this.put(ctx, E.bg);
      for (const [k, im] of Object.entries(E.bg_fx ?? {})) {
        const a = smoothstep(0, 0.8, clamp(n[`fx.${k}`] ?? 0, 0, 1));
        if (a > 0.001) { ctx.globalAlpha = a; this.put(ctx, im); ctx.globalAlpha = 1; }
      }
      // 虹膜：瞳孔大小在相邻两档之间淡入淡出；视线平移
      // 自带位置的特效眼珠（发呆）：眼珠按特效强度移到图里的位置
      let ox = 0, oy = 0, ownA = 0, sx = 1, sy = 1;
      const own: [Img, number, number, number, string][] = [];
      for (const [k, off] of Object.entries(E.iris_off ?? {})) {
        const w = clamp(n[`fx.${k}`] ?? 0, 0, 1);
        if (w <= 0.001) continue;
        ox += off[0] * w; oy += off[1] * w; sx += ((off[2] ?? 1) - 1) * w; sy += ((off[3] ?? off[2] ?? 1) - 1) * w;
        if (!E.iris_fx?.[k]) continue; // 没有自己的眼珠图（生气）：母版眼珠只移过去
        const a = smoothstep(0, 0.8, w);
        own.push([E.iris_fx[k], a, off[2] ?? 1, off[3] ?? off[2] ?? 1, k]); ownA = Math.min(1, ownA + a);
      }
      const gx = clamp(n['eye.gx'] ?? 0, -9, 9) + ox, gy = clamp(n['eye.gy'] ?? 0, -5, 5) + oy;
      const [icx0, icy0] = E.iris_c;
      // 以眼珠中心缩放（kx、ky＝相对这张图本来的横竖大小）
      const scaled = (kx: number, ky: number, draw: () => void) => {
        if (Math.abs(kx - 1) < 1e-3 && Math.abs(ky - 1) < 1e-3) { draw(); return; }
        ctx.save(); ctx.translate(icx0 + gx, icy0 + gy); ctx.scale(kx, ky); ctx.translate(-icx0 - gx, -icy0 - gy); draw(); ctx.restore();
      };
      const love = clamp(n['fx.love'] ?? 0, 0, 1), star = clamp(n['fx.star'] ?? 0, 0, 1);
      const steps = [30, 33, 36, 39, 42];
      const p = clamp(n['eye.pupil'] ?? 36, 30, 42);
      let k = 0;
      while (k < steps.length - 2 && p > steps[k + 1]) k++;
      const w = (p - steps[k]) / (steps[k + 1] - steps[k]);
      if (ownA < 0.999) scaled(sx, sy, () => {
        ctx.globalAlpha = 1 - ownA;
        this.put(ctx, E.iris[String(steps[k])], gx, gy);
        if (w > 0.01) { ctx.globalAlpha = (1 - ownA) * w; this.put(ctx, E.iris[String(steps[k + 1])], gx, gy); }
        ctx.globalAlpha = 1;
      });
      for (const [im, a, s0x, s0y, k] of own) scaled(sx / s0x, sy / s0y, () => {
        ctx.globalAlpha = a;
        // 眩晕：螺旋一直转（由外向内），眼珠轮廓不变
        const sp = SPIN[k]?.[s];
        if (sp && this.spin !== 0) ctx.drawImage(this.spinIris(im, sp, this.spin), im.x + gx, im.y + gy, im.w, im.h);
        else this.put(ctx, im, gx, gy);
        ctx.globalAlpha = 1;
      });
      // 星星眼 / 爱心眼：眼珠渐变成 yann 给的图里的眼珠（自带高光），母版高光同时淡出
      const fxIris = E.iris_fx ?? {};
      const starA = fxIris.star ? smoothstep(0, 0.8, star) : 0;
      const loveA = fxIris.love ? smoothstep(0, 0.8, love) : 0;
      if (starA > 0.001) { ctx.globalAlpha = starA; this.put(ctx, fxIris.star, gx, gy); ctx.globalAlpha = 1; }
      if (loveA > 0.001) { ctx.globalAlpha = loveA; this.put(ctx, fxIris.love, gx, gy); ctx.globalAlpha = 1; }
      // 其他表情图里的眼珠（开心笑）：和母版眼珠一样大、在同一位置，只是花纹不同，自带高光
      let plainA = 0;
      for (const [k, im] of Object.entries(fxIris)) {
        if (k === 'star' || k === 'love' || E.iris_off?.[k]) continue;
        const a = smoothstep(0, 0.8, clamp(n[`fx.${k}`] ?? 0, 0, 1));
        if (a > 0.001) { ctx.globalAlpha = a; this.put(ctx, im, gx, gy); ctx.globalAlpha = 1; plainA = Math.max(plainA, a); }
      }
      const charge = smoothstep(.12, .95, n['fx.charging'] ?? 0);
      if (charge > 0) drawChargingEye(ctx, icx0 + gx, icy0 + gy, E.iris_r, charge, n['charging.t']);
      const hlA = 1 - Math.max(starA, loveA, ownA, plainA);
      if (hlA > 0.001) scaled(sx, sy, () => {
        ctx.globalAlpha = hlA;
        this.put(ctx, E.hl, gx, gy);
        if (E.hl_top) {
          // 充电时给闪电尖端和上方的反光留出间隙。
          let hx = 3.5 * charge, hy = -0.5 * charge;
          for (const [k, o] of Object.entries(E.hl_off ?? {})) { const w = clamp(n[`fx.${k}`] ?? 0, 0, 1); hx += o[0] * w; hy += o[1] * w; }
          this.put(ctx, E.hl_top, gx + hx, gy + hy);
        }
        ctx.globalAlpha = 1;
      });
      const [icx, icy] = E.iris_c;
      if (loveA > 0.01) {
        // 爱心随心跳发光：在爱心上叠一层粉色光晕
        const beat = now % 1000 < 140 ? 1 : now % 1000 > 260 && now % 1000 < 400 ? 0.7 : 0.25;
        this.glow(ctx, icx + gx, icy + gy, E.iris_r * 0.55, '255,150,185', 0.3 * beat * loveA);
      } else if (love > 0.01) {
        // 没有爱心眼珠素材时：心在眼珠中间弹出来，随心跳一跳；只画在眼珠圆里，不出到眼白
        const beat = now % 1000 < 140 ? 0.06 : now % 1000 > 260 && now % 1000 < 400 ? 0.04 : 0;
        const sc = ease('easeOutBack', clamp(love, 0, 1)) * (1 + beat);
        const sz = this.meta.fx.heart.size * sc;
        const hcx = icx + gx, hcy = icy + gy;
        ctx.save();
        ctx.beginPath();
        ctx.arc(hcx, hcy, E.iris_r - 0.5, 0, Math.PI * 2);
        ctx.clip();
        ctx.drawImage(this.img.get(this.meta.fx.heart.file)!, hcx - sz / 2, hcy - sz / 2, sz, sz);
        ctx.restore();
      }
      if (starA > 0.01) {
        // 星星一闪一闪：在星星上叠一层暖白光晕，亮度随时间起伏
        const tw = 0.5 + 0.5 * Math.sin(now / 260) * Math.sin(now / 610 + 1);
        this.glow(ctx, icx + gx, icy + gy, E.iris_r * 0.5, '255,246,214', 0.32 * tw * starA);
      } else if (star > 0.01) {
        // 没有星光眼珠素材时，退回画一颗星星
        const sc = ease('easeOutBack', star) * (1 + 0.06 * Math.sin(now / 160));
        const sz = this.meta.fx.star.size * sc;
        ctx.save();
        ctx.translate(icx + gx, icy + gy);
        ctx.rotate(Math.sin(now / 420) * 0.12);
        ctx.drawImage(this.img.get(this.meta.fx.star.file)!, -sz / 2, -sz / 2, sz, sz);
        ctx.restore();
      }
      const pool = clamp(n['fx.pool'] ?? 0, 0, 1);
      if (pool > 0.01) this.drawPool(ctx, E, M, pool, now);
      ctx.restore();
    }
    // 眼下那汪泪（委屈图里取的）：不跟眼珠走，眼珠在泪下面转；眼皮合上时淡掉
    for (const [k, im] of Object.entries(E.tear_fx ?? {})) {
      const ta = smoothstep(0, 0.8, n[`fx.${k}`] ?? 0) * (1 - smoothstep(0.15, 0.6, c));
      if (ta > 0.001) { ctx.globalAlpha = ta; this.put(ctx, im); ctx.globalAlpha = 1; }
    }
    // 下眼皮抬起时的眼睑线
    if (b > 0.03 && closed < 1) {
      ctx.save();
      ctx.strokeStyle = `rgba(176,104,112,${(0.5 * Math.min(1, b * 4) * (1 - closed)).toFixed(3)})`;
      ctx.lineWidth = 0.9;
      ctx.beginPath();
      for (let i = 0; i < N; i++) {
        if (M[i] - L[i] <= 0.3) continue;
        ctx.lineTo(x0 + i, M[i]);
      }
      ctx.stroke();
      ctx.restore();
    }
    // 图里的下眼皮（开心笑）：停住时就在图里的位置，换表情时跟着下眼皮抬上来；眨眼开始就淡掉（下眼皮往上合，换回母版）
    for (const [k, im] of Object.entries(E.lid_img_b ?? {})) {
      const a = smoothstep(0.4, 1, clamp(n[`fx.${k}`] ?? 0, 0, 1)) * (1 - smoothstep(0, 0.4, c));
      if (a <= 0.001) continue;
      const v = E.lid_fx_b?.[k] ?? [], pic = this.img.get(im.file)!;
      ctx.globalAlpha = a;
      for (let X = im.x; X < im.x + im.w; X++) {
        const i = clamp(X - x0, 0, N - 1);
        ctx.drawImage(pic, (X - im.x) * 2, 0, 2, im.h * 2, X, im.y + M[i] - (E.B[i] - (v[i] ?? 0)), 1, im.h);
      }
      ctx.globalAlpha = 1;
    }
    // 上睫毛线：每一列跟着眼皮下移；眼皮压下时多走 Gs（≥ G），下沿不高于开口上沿 T
    // 表情图量来的 F 把睫毛压到下眼皮以下时（困困眼角：眼睛那儿只有十几像素高，F 有二十多），压出去的那段剪掉，
    // 不然内眼角那道竖着的眼线拖到鼻梁上（2026-10-17）。只剪 F 多压的部分，别的表情不变
    if (closed < 1) {
      const lash = E.lash, im = this.img.get(lash.file)!, LB = lash.b;
      ctx.globalAlpha = (1 - closed) * (1 - smoothstep(0.5, 1, lidA));
      for (let X = lash.x; X < lash.x + lash.w; X++) {
        const i = clamp(X - x0, 0, N - 1);
        const d = L[i] - E.U[i] + Gs[i] * cover(i);
        let h = lash.h;
        if (LB && F[i] > 0.01) h = clamp(Math.max(M[i] + 1, LB[X - lash.x] + d - F[i]) - lash.y - d, 0, lash.h);
        if (h > 0.01) ctx.drawImage(im, (X - lash.x) * 2, 0, 2, h * 2, X, lash.y + d, 1, h);
      }
      ctx.globalAlpha = 1;
    }
    for (const [im, a, off] of lidIm) {
      const pic = this.img.get(im.file)!;
      ctx.globalAlpha = a;
      for (let X = im.x; X < im.x + im.w; X++) ctx.drawImage(pic, (X - im.x) * 2, 0, 2, im.h * 2, X, im.y + off[X - im.x], 1, im.h);
      ctx.globalAlpha = 1;
    }
    if (closed > 0) {
      if (shutW < 1) { ctx.globalAlpha = closed * (1 - shutW); this.put(ctx, E.arc); }
      for (const [k, , w] of shut) { const im = E.closed_lash?.[k]; if (im) { ctx.globalAlpha = closed * w; this.put(ctx, im); } }
      ctx.globalAlpha = 1;
    }
  }

  /** 转动的螺旋眼珠：以螺旋中心为原点，里圈（SPIN_RIN 以内）整块转 phi；外圈按这个方向到眼珠边的距离拉伸着一起转，
   *  所以眼珠轮廓（透明度）一点不变，也没有接缝。贴着眼珠边的一圈（SPIN_RIM）渐渐换回原图：光环和上面的暗影基本不动。
   *  sp.dir：螺旋往外绕的方向，往这个方向转时花纹看起来由外向内收。 */
  private spinIris(im: Img, sp: { x: number; y: number; dir: number }, phi: number) {
    let S = this.spinCache.get(im.file);
    const N = 720, TAU = Math.PI * 2;
    if (!S) {
      const pic = this.img.get(im.file)!, w = pic.naturalWidth, h = pic.naturalHeight, k = w / im.w;
      const c = document.createElement('canvas');
      c.width = w; c.height = h;
      const x = c.getContext('2d', { willReadFrequently: true })!;
      x.drawImage(pic, 0, 0);
      const src = x.getImageData(0, 0, w, h).data.slice();
      const cx = sp.x * k, cy = sp.y * k;
      // 每个方向上螺旋中心到眼珠边（不透明度 0.5）的距离，略微平滑
      const raw = new Float32Array(N);
      for (let t = 0; t < N; t++) {
        const ct = Math.cos((t * TAU) / N), st = Math.sin((t * TAU) / N);
        for (let r = 0; r < Math.max(w, h); r += 0.25) {
          const i = Math.round(cx + r * ct), j = Math.round(cy + r * st);
          if (i < 0 || j < 0 || i >= w || j >= h || src[(j * w + i) * 4 + 3] < 128) break;
          raw[t] = r;
        }
      }
      const Re = new Float32Array(N);
      for (let t = 0; t < N; t++) { let sum = 0; for (let q = -4; q <= 4; q++) sum += raw[(t + q + N) % N]; Re[t] = sum / 9; }
      const d = new Float32Array(w * h), th = new Float32Array(w * h), Rt = new Float32Array(w * h);
      for (let j = 0; j < h; j++) for (let i = 0; i < w; i++) {
        const q = j * w + i, a = Math.atan2(j - cy, i - cx);
        d[q] = Math.hypot(i - cx, j - cy); th[q] = a; Rt[q] = Re[Math.round((((a % TAU) + TAU) % TAU) * N / TAU) % N];
      }
      S = { c, x, src, out: x.createImageData(w, h), d, th, Rt, Re };
      this.spinCache.set(im.file, S);
    }
    const { c, x, src, out, d, th, Rt, Re } = S, w = c.width, h = c.height, D = out.data;
    const k = w / im.w, cx = sp.x * k, cy = sp.y * k, rin = SPIN_RIN * k, f = sp.dir * phi;
    // 双线性取样的四个邻点（每个像素每帧都要算，不在循环里新建数组或函数）
    const acc = new Float64Array(4);
    const tap = (ii: number, jj: number, wt: number) => {
      if (ii < 0 || jj < 0 || ii >= w || jj >= h) return;
      const p = (jj * w + ii) * 4, A = (src[p + 3] / 255) * wt;
      acc[0] += src[p] * A; acc[1] += src[p + 1] * A; acc[2] += src[p + 2] * A; acc[3] += A;
    };
    for (let q = 0; q < w * h; q++) {
      const o = q * 4;
      D[o] = src[o]; D[o + 1] = src[o + 1]; D[o + 2] = src[o + 2]; D[o + 3] = src[o + 3];
      if (src[o + 3] === 0) continue;
      const ths = th[q] - f, R = d[q], Rs = Re[Math.round((((ths % TAU) + TAU) % TAU) * N / TAU) % N];
      const rs = R <= rin ? R : rin + ((R - rin) * (Rs - rin)) / Math.max(Rt[q] - rin, 1e-3);
      const fx = cx + rs * Math.cos(ths), fy = cy + rs * Math.sin(ths);
      // 双线性取样（按不透明度加权，不把眼珠外面透明处的颜色带进来）
      const i0 = Math.floor(fx), j0 = Math.floor(fy), tx = fx - i0, ty = fy - j0;
      acc.fill(0);
      tap(i0, j0, (1 - tx) * (1 - ty)); tap(i0 + 1, j0, tx * (1 - ty)); tap(i0, j0 + 1, (1 - tx) * ty); tap(i0 + 1, j0 + 1, tx * ty);
      const cr = acc[0], cg = acc[1], cb = acc[2], ca = acc[3];
      if (ca < 1e-4) continue;
      const m = 1 - smoothstep(1 - SPIN_RIM, 1, R / Math.max(Rt[q], 1e-3));
      D[o] += (cr / ca - D[o]) * m; D[o + 1] += (cg / ca - D[o + 1]) * m; D[o + 2] += (cb / ca - D[o + 2]) * m;
    }
    x.putImageData(out, 0, 0);
    return c;
  }

  /** 委屈的泪光：眼眶下缘一汪水。 */
  private drawPool(ctx: CanvasRenderingContext2D, E: EyeMeta, M: Float32Array, pool: number, now: number) {
    const N = E.U.length, x0 = E.x0, mid = (N - 1) / 2;
    const h = (i: number) => 5.5 * pool * Math.max(0, 1 - Math.abs(i - mid) / (mid * 1.05)) ** 0.6;
    const wob = Math.sin(now / 300) * 0.4;
    ctx.beginPath();
    for (let i = 0; i < N; i++) ctx.lineTo(x0 + i, M[i] - h(i) + wob * Math.sin(i / 6));
    for (let i = N - 1; i >= 0; i--) ctx.lineTo(x0 + i, M[i] + 1);
    ctx.closePath();
    ctx.fillStyle = `rgba(175,222,255,${(0.5 * pool).toFixed(3)})`;
    ctx.fill();
    ctx.beginPath();
    for (let i = Math.round(N * 0.2); i < Math.round(N * 0.8); i++) ctx.lineTo(x0 + i, M[i] - h(i) + wob * Math.sin(i / 6) + 0.5);
    ctx.strokeStyle = `rgba(255,255,255,${(0.75 * pool).toFixed(3)})`;
    ctx.lineWidth = 0.8;
    ctx.stroke();
  }

  /** 低电量饿哭：两道泪从外眼角流下来，水滴往下掉。 */
  private drawCry(ctx: CanvasRenderingContext2D, cry: number, now: number) {
    for (const s of ['l', 'r'] as const) {
      const E = this.meta.eyes[s], N = E.U.length;
      const i = s === 'l' ? Math.round(N * 0.3) : Math.round(N * 0.7);
      const x = E.x0 + i, y = E.B[i] - 1.5, dir = s === 'l' ? -1 : 1;
      const len = 26 * cry;
      const pts = (t: number) => [x + dir * 3 * t * t, y + len * t] as const;
      ctx.save();
      ctx.lineCap = 'round';
      ctx.beginPath();
      for (let k = 0; k <= 12; k++) { const [px, py] = pts(k / 12); ctx.lineTo(px, py); }
      ctx.strokeStyle = `rgba(140,205,255,${(0.6 * cry).toFixed(3)})`;
      ctx.lineWidth = 3.6;
      ctx.stroke();
      ctx.strokeStyle = `rgba(255,255,255,${(0.55 * cry).toFixed(3)})`;
      ctx.lineWidth = 1;
      ctx.beginPath();
      for (let k = 0; k <= 12; k++) { const [px, py] = pts(k / 12); ctx.lineTo(px - dir * 0.7, py); }
      ctx.stroke();
      // 水滴
      const ph = ((now + (s === 'l' ? 0 : 600)) % 1200) / 1200;
      const [dx, dy] = pts(Math.min(1, ph * 1.25));
      ctx.globalAlpha = cry * (ph < 0.85 ? 1 : (1 - ph) / 0.15);
      ctx.fillStyle = 'rgba(150,212,255,0.85)';
      ctx.beginPath();
      ctx.ellipse(dx, dy + 2, 2.2, 2.8, 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = 'rgba(255,255,255,0.9)';
      ctx.beginPath();
      ctx.arc(dx - 0.7, dy + 1.2, 0.7, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();
    }
  }

  private drawBrow(ctx: CanvasRenderingContext2D, s: Side, n: Record<string, number>) {
    const B = this.meta.brows[s], sg = s === 'l' ? 1 : -1;
    const dx = (n[`brow.${s}.dx`] ?? 0) * sg, dy = n[`brow.${s}.dy`] ?? 0, rot = (n[`brow.${s}.rot`] ?? 0) * sg;
    const [px, py] = B.pivot;
    // 眉毛按当前眉形移动、转动；home＝这张眉毛图本来就在的眉形（母版眉毛是 neutral）。
    // 表情图里的眉毛也跟着同样移动，到了它自己的眉形时正好在原位，所以换眉毛是跟着走的渐变，不会出现两道眉。
    const drawAt = (im: Img, home: { dx?: number; dy: number; rot: number }) => {
      const hx = (home.dx ?? 0) * sg, hy = home.dy, hr = home.rot * sg;
      ctx.save();
      ctx.translate(px + dx, py + dy);
      ctx.rotate(((rot - hr) * Math.PI) / 180);
      ctx.translate(-px - hx, -py - hy);
      this.put(ctx, im);
      ctx.restore();
    };
    // 害羞、委屈：换成表情图里的眉毛（按强度淡入淡出）
    const fx = Object.entries(this.meta.brow_fx ?? {}).map(([k, v]) => [k, v[s], smoothstep(0, 0.8, n[`fx.${k}`] ?? 0)] as const).filter(([, , w]) => w > 0.001);
    const home = (k: string) => { const h = FX_BROW[k]; return (h && (BROW_SHAPES[`${h}_${s}`] ?? BROW_SHAPES[h])) || BROW_SHAPES.neutral; };
    const fxA = Math.min(1, fx.reduce((acc, [, , w]) => acc + w, 0));
    if (fxA < 0.999) { ctx.globalAlpha = 1 - fxA; drawAt(B, BROW_SHAPES.neutral); }
    for (const [k, im, w] of fx) { ctx.globalAlpha = w; drawAt(im, home(k)); }
    ctx.globalAlpha = 1;
  }


  /** 嘴：口型变化时 70ms 交叉过渡；说话时（lip）直接换，不然短的口型（不到 70ms 的占三成多）还没显出来就换下一个了。
   *  rest_smile 就是母版的嘴，不画。 */
  private drawMouth(ctx: CanvasRenderingContext2D, v: string, now: number, lip = false) {
    if (!this.meta.mouths[v]) v = v === 'rest_smile' ? v : 'open';
    if (v !== this.mouthCur) { this.mouthPrev = this.mouthCur; this.mouthCur = v; this.mouthT = now; }
    const t = lip ? 1 : clamp((now - this.mouthT) / 70, 0, 1);
    const prev = this.meta.mouths[this.mouthPrev], cur = this.meta.mouths[this.mouthCur];
    if (prev && t < 1) { ctx.globalAlpha = 1 - t; this.put(ctx, prev); }
    if (cur) { ctx.globalAlpha = t; this.put(ctx, cur); }
    ctx.globalAlpha = 1;
  }

  /** 腮红：比母版更红时叠一层粉；害羞时再加斜线（有害羞图的斜线就用它，没有就画三道）。 */
  private drawBlush(ctx: CanvasRenderingContext2D, cheek: number, shyLevel: number) {
    const extra = clamp((cheek - 1) / 0.4, 0, 1);
    const shyLines = this.meta.cheek_fx?.shy;
    const shyA = shyLines ? smoothstep(0, 0.8, shyLevel) : 0;
    if (shyA > 0.001) {
      ctx.globalAlpha = shyA;
      for (const s of ['l', 'r'] as const) this.put(ctx, shyLines![s]);
      ctx.globalAlpha = 1;
    }
    if (extra <= 0.01) return;
    const C = this.meta.cheeks;
    for (const s of ['l', 'r'] as const) {
      const [cx, cy] = C[s];
      const g = ctx.createRadialGradient(cx, cy, 0, cx, cy, C.radius);
      g.addColorStop(0, `rgba(255,120,150,${(0.45 * extra).toFixed(3)})`);
      g.addColorStop(1, 'rgba(255,120,150,0)');
      ctx.fillStyle = g;
      ctx.beginPath();
      ctx.ellipse(cx, cy, C.radius, C.radius * 0.7, 0, 0, Math.PI * 2);
      ctx.fill();
      const lines = smoothstep(0.7, 0.95, extra) * (1 - shyA);
      if (lines > 0.01) {
        ctx.strokeStyle = `rgba(232,90,120,${(0.6 * lines).toFixed(3)})`;
        ctx.lineWidth = 1.1;
        ctx.lineCap = 'round';
        for (let k = -1; k <= 1; k++) {
          ctx.beginPath();
          ctx.moveTo(cx + k * 6 - 2, cy + 3);
          ctx.lineTo(cx + k * 6 + 2, cy - 3);
          ctx.stroke();
        }
      }
    }
  }
}
