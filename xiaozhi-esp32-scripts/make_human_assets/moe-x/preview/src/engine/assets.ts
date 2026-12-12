// 素材管理：三种来源
//   formal —— 正式分层素材，放在 public/assets/layers/{sprite}__{frame}.png，或直接把 PNG 拖进页面；
//   test   —— 从主形象裁出来的“对位测试图层”，只有中性帧，只用来检查坐标是否和 rig.json 对齐；
//   master —— 不用分层素材，只画主形象静态图，没做的动态部分用占位示意。
import type { Rig, RigModule, SpriteDef, VisualSpec } from './types';

export type SourceMode = 'master' | 'test' | 'formal';

export interface ManifestFile {
  module: string;
  file: string;
  sprite: string;
  frame: string;
  w: number;
  h: number;
  load: string;
  priority: string;
  present: boolean;
}

export interface FrameAsset {
  img: HTMLCanvasElement | HTMLImageElement | ImageBitmap;
  w: number;
  h: number;
  /** A8 遮罩类素材的测试替身是彩色裁图，渲染时直接画，不再染色。 */
  colored: boolean;
}

export const key = (sprite: string, frame: string) => `${sprite}__${frame}`;

/** 素材在 360 画布上的中性位置（左上角）。规则写在这里，测试图层和渲染器共用。 */
export function placeSprite(m: RigModule | null, s: SpriteDef, spec: VisualSpec): [number, number] {
  const A = spec.anchors;
  const centered = (cx: number, cy: number): [number, number] => [Math.round(cx - s.w / 2), Math.round(cy - s.h / 2)];
  const n = s.name;
  if (/^eye_[lr]_(iris|fx_love|fx_star)$/.test(n)) {
    const c = A[n.startsWith('eye_l') ? 'EYE_L_IRIS' : 'EYE_R_IRIS'].center;
    return centered(c[0], c[1]);
  }
  if (/^eye_[lr]_highlight$/.test(n)) {
    const c = A[n.startsWith('eye_l') ? 'HIGHLIGHT_MAIN_L' : 'HIGHLIGHT_MAIN_R'].center;
    return centered(c[0], c[1]);
  }
  if (/^eye_[lr]_fx_tear_pool$/.test(n) && m) {
    // 泪池贴在眼眶下缘
    return [Math.round((m.region[0] + m.region[2]) / 2 - s.w / 2), m.region[3] - s.h + 4];
  }
  if (n === 'fx_tear_drop') return [Math.round(A.EYE_L_IRIS.center[0] - 30), 214];
  if (n === 'fx_dizzy_swirl') return centered(A.CENTER_LINE_X, 92);
  if (!m) return centered(180, 180);
  const [x0, y0, x1, y1] = m.region;
  if (s.w === x1 - x0 && s.h === y1 - y0) return [x0, y0];
  if (/_raise$/.test(n)) return [Math.round((x0 + x1) / 2 - s.w / 2), y1 - s.h]; // 抬爪：底边对齐
  return centered((x0 + x1) / 2, (y0 + y1) / 2);
}

/** 测试图层：每个 sprite 只做中性帧。 */
const TEST_FRAMES: Record<string, string> = {
  head_base: 'tilt_0', ear_l_rot: 'rot_0', ear_r_rot: 'rot_0',
  eye_l_sclera: 'main', eye_r_sclera: 'main', eye_l_socket_mask: 'main', eye_r_socket_mask: 'main',
  eye_l_iris: 'pupil_normal', eye_r_iris: 'pupil_normal', eye_l_highlight: 'main', eye_r_highlight: 'main',
  brow_l: 'neutral', brow_r: 'neutral', mouth: 'rest_smile', cheek_l_mask: 'main', cheek_r_mask: 'main',
  paw_l: 'rest', paw_r: 'rest', body: 'breath_0', heart_glow: 'main', whisker_l: 'sway_0', whisker_r: 'sway_0',
};

export class AssetStore {
  mode: SourceMode = 'master';
  manifest: ManifestFile[] = [];
  formal = new Map<string, FrameAsset>();
  test = new Map<string, FrameAsset>();
  /** 拖入页面的素材里尺寸与清单不符的，记在这里给面板显示。 */
  warnings: string[] = [];
  master!: HTMLImageElement;

  constructor(public rig: Rig, public spec: VisualSpec) {}

  get(sprite: string, frame: string): FrameAsset | undefined {
    if (this.mode === 'formal') return this.formal.get(key(sprite, frame));
    if (this.mode === 'test') return this.test.get(key(sprite, frame));
    return undefined;
  }

  has(sprite: string, frame: string) {
    return !!this.get(sprite, frame);
  }

  readyCount(mode: SourceMode = this.mode) {
    const map = mode === 'formal' ? this.formal : mode === 'test' ? this.test : null;
    if (!map) return 0;
    return this.manifest.filter((f) => map.has(key(f.sprite, f.frame))).length;
  }

  async loadMaster(url: string) {
    this.master = await loadImage(url);
  }

  async loadFormal(manifest: ManifestFile[]) {
    this.manifest = manifest;
    const jobs = manifest.filter((f) => f.present).map(async (f) => {
      try {
        const img = await loadImage(`assets/layers/${f.file}`);
        this.addFormal(f.file, img);
      } catch {
        this.warnings.push(`${f.file} 读取失败`);
      }
    });
    await Promise.all(jobs);
  }

  /** 加入一张正式素材（来自 layers 目录或拖入）。返回问题描述，没问题返回 null。 */
  addFormal(fileName: string, img: HTMLImageElement | ImageBitmap): string | null {
    const base = fileName.replace(/^.*[\\/]/, '');
    const f = this.manifest.find((x) => x.file === base);
    if (!f) return `${base}：不在资产清单里（命名应为 {sprite}__{frame}.png）`;
    if (img.width !== f.w || img.height !== f.h) {
      const msg = `${base}：尺寸 ${img.width}×${img.height}，清单要求 ${f.w}×${f.h}，已跳过`;
      this.warnings.push(msg);
      return msg;
    }
    this.formal.set(key(f.sprite, f.frame), { img, w: img.width, h: img.height, colored: false });
    return null;
  }

  /** 从主形象裁出测试图层。不透明像素（非纯黑）alpha=1，纯黑 alpha=0，叠回黑底与主形象逐像素一致。 */
  buildTestLayers() {
    const src = document.createElement('canvas');
    src.width = src.height = 360;
    const sctx = src.getContext('2d', { willReadFrequently: true })!;
    sctx.drawImage(this.master, 0, 0, 360, 360);
    const all = sctx.getImageData(0, 0, 360, 360);
    const sprites: [RigModule, SpriteDef][] = this.rig.modules.flatMap((m) => m.sprites.map((s) => [m, s] as [RigModule, SpriteDef]));
    for (const [m, s] of sprites) {
      const frame = TEST_FRAMES[s.name];
      if (!frame) continue;
      const [x, y] = placeSprite(m, s, this.spec);
      const c = document.createElement('canvas');
      c.width = s.w;
      c.height = s.h;
      const ctx = c.getContext('2d')!;
      const out = ctx.createImageData(s.w, s.h);
      const isMask = /socket_mask|cheek_._mask/.test(s.name);
      const isIris = /_iris$/.test(s.name);
      const irisR = this.spec.anchors.EYE_L_IRIS.diameter / 2 + 0.5;
      for (let j = 0; j < s.h; j++) {
        for (let i = 0; i < s.w; i++) {
          const o = (j * s.w + i) * 4;
          const X = x + i, Y = y + j;
          if (isMask) {
            // 遮罩是合成的椭圆（主形象里没有遮罩可裁），只用于裁切和腮红，不参与“与主形象一致”的比对
            const ex = (i + 0.5 - s.w / 2) / (s.w / 2), ey = (j + 0.5 - s.h / 2) / (s.h / 2);
            out.data[o + 3] = ex * ex + ey * ey <= 1 ? 255 : 0;
            continue;
          }
          if (X < 0 || Y < 0 || X >= 360 || Y >= 360) continue;
          if (isIris) {
            const dx = i + 0.5 - s.w / 2, dy = j + 0.5 - s.h / 2;
            if (dx * dx + dy * dy > irisR * irisR) continue;
          }
          const p = (Y * 360 + X) * 4;
          const r = all.data[p], g = all.data[p + 1], b = all.data[p + 2];
          if (r + g + b === 0) continue;
          out.data[o] = r;
          out.data[o + 1] = g;
          out.data[o + 2] = b;
          out.data[o + 3] = 255;
        }
      }
      ctx.putImageData(out, 0, 0);
      this.test.set(key(s.name, frame), { img: c, w: s.w, h: s.h, colored: s.format === 'A8' && !isMask });
    }
  }
}

export function loadImage(url: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error(`无法加载 ${url}`));
    img.src = url;
  });
}
