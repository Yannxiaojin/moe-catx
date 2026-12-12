// 合成渲染器（模拟设备端的做法）：
//   - 每帧先按 AvatarState 生成“绘制指令表”（按 z 排序），再统一执行；
//   - 头部倾斜、耳朵转动、眼皮、眉、嘴、呼吸都选“预渲染帧”，不做实时旋转（与设备一致）；
//   - 缺少某个帧时：几何类动作用旋转/平移近似（标记为“近似”），表情类动作画占位示意；
//   - 指令的 key 变化即视为脏区，按 RGB565 估算 SPI 传输时间。
import { AssetStore, FrameAsset, placeSprite } from './assets';
import { clamp } from './easing';
import { drawChargingEye } from './charging';
import { FACE_CHANNELS as FACE_KEYS, type FaceRig } from './face';
import type { AvatarState, Box, RigModule, SpriteDef, VisualSpec } from './types';

export type OpKind = 'over' | 'tint' | 'add' | 'heart';

export interface DrawOp {
  id: string; // 模块标识，如 EYE_LEFT
  z: number;
  module: RigModule | null;
  sprite: string;
  frame: string;
  asset?: FrameAsset;
  x: number; y: number; // 绘制位置（左上角，含所有偏移）
  w: number; h: number;
  rot: number; // 度，绕 (px,py)
  px: number; py: number;
  scaleY: number;
  kind: OpKind;
  alpha: number;
  color?: string;
  clip?: { asset: FrameAsset; x: number; y: number };
  approx: boolean; // 用旋转/平移近似了缺失的帧
  placeholder?: (ctx: CanvasRenderingContext2D) => void;
  irisEffect?: (ctx: CanvasRenderingContext2D) => void;
  bbox: Box;
  key: string;
}

export interface RenderStats {
  ops: number;
  drawn: number;
  placeholders: number;
  approx: number;
  dirty: Box[];
  dirtyArea: number;
  spiMs40: number;
  spiMs80: number;
}

const nearest = (v: number, steps: number[]) => steps.reduce((a, b) => (Math.abs(b - v) < Math.abs(a - v) ? b : a));
const fmtStep = (v: number) => (v > 0 ? `+${v}` : `${v}`);
const MOUTH_OPEN: Record<string, [number, number]> = {
  rest_smile: [0, 0], slight_open: [10, 4], open: [14, 8], wide_open: [20, 13], o_round: [10, 10], wide_flat: [24, 4],
  smile_talk: [16, 6], surprise: [12, 12], yawn: [22, 16], pout_sad: [10, 3], tongue_out: [14, 10], love_smile: [18, 10], shy_smile: [12, 2], sad_frown: [10, 2], o_small: [8, 6], angry_frown: [10, 2], sleepy_small: [8, 2], happy_open: [18, 12], listen_open: [8, 4], lowbat_open: [10, 6], dizzy_open: [8, 8],
  talk_01: [0, 0], talk_02: [10, 6], talk_03: [12, 8], talk_04: [18, 12], talk_05: [12, 12], talk_06: [4, 4], talk_07: [14, 8], talk_08: [18, 4], talk_09: [0, 0], talk_10: [16, 8], talk_11: [16, 10], talk_12: [4, 5],
};
// 主形象模式用“母版五官变化”时，这些模块的占位示意不再画（由五官变化表现）
const FACE_COVERS = new Set(['EYELID_LEFT', 'EYELID_RIGHT', 'BROW_LEFT', 'BROW_RIGHT', 'MOUTH', 'CHEEK_LEFT', 'CHEEK_RIGHT', 'EYE_LEFT', 'EYE_RIGHT']);

const LID_CLOSE: Record<string, number> = { open: 0, '25': 0.25, '50': 0.5, '75': 0.75, closed: 1, sleepy_60: 0.6, angry_40: 0.4, sad_tilt: 0.35, crescent_smile: 1, wink_arc: 1 };

export class Renderer {
  showPlaceholders = true;
  /** 主形象模式下用母版五官变化（paopao/face）。 */
  useFace = true;
  face: FaceRig | null = null;
  /** 保持闭眼（预览闭眼图鉴用）。 */
  holdClosed = false;
  /** 主形象模式下整张图固定不动：只有一张整图时，头部平移/歪头/呼吸会带着身体一起动，所以默认关掉，只让脸部表情变化。 */
  masterStill = true;
  allowApprox = true;
  hidden = new Set<string>();
  ops: DrawOp[] = [];
  stats: RenderStats = { ops: 0, drawn: 0, placeholders: 0, approx: 0, dirty: [], dirtyArea: 0, spiMs40: 0, spiMs80: 0 };
  private prevKeys = new Map<string, { key: string; bbox: Box }>();
  private scratch = document.createElement('canvas');
  private scratch2 = document.createElement('canvas');
  private P: Record<string, string>;
  private FX: Record<string, string>;

  constructor(public store: AssetStore, public spec: VisualSpec) {
    this.P = spec.palette;
    this.FX = spec.fx_palette_allowed_in_emotions;
  }

  private mod(name: string, sub?: string) {
    return this.store.rig.modules.find((m) => m.name === name && (sub === undefined || m.sublayer === sub))!;
  }

  private spriteDef(m: RigModule | null, name: string): SpriteDef {
    const all = m ? m.sprites : this.store.rig.fx_layer.sprites;
    return all.find((s) => s.name === name)!;
  }

  /** 生成一条图层指令。frames 按优先顺序给出：第一个是理想帧，后面是可用来近似的帧。 */
  private op(id: string, m: RigModule | null, spriteName: string, frame: string, o: Partial<DrawOp> & { dx?: number; dy?: number; fallback?: { frame: string; rot?: number; dy?: number; scaleY?: number } }): DrawOp {
    const s = this.spriteDef(m, spriteName);
    const [x0, y0] = placeSprite(m, s, this.spec);
    let asset = this.store.get(spriteName, frame);
    let usedFrame = frame, approx = false, rot = o.rot ?? 0, extraDy = 0, scaleY = o.scaleY ?? 1;
    if (!asset && o.fallback && this.allowApprox) {
      const fb = this.store.get(spriteName, o.fallback.frame);
      if (fb) {
        asset = fb; usedFrame = o.fallback.frame; approx = true;
        rot += o.fallback.rot ?? 0; extraDy = o.fallback.dy ?? 0; scaleY = o.fallback.scaleY ?? scaleY;
      }
    }
    const x = x0 + (o.dx ?? 0), y = y0 + (o.dy ?? 0) + extraDy;
    const px = (o.px ?? (m ? m.pivot[0] : x + s.w / 2)) + (o.dx ?? 0);
    const py = (o.py ?? (m ? m.pivot[1] : y + s.h / 2)) + (o.dy ?? 0) + extraDy;
    const r = Math.abs(rot) > 0.01 ? Math.ceil(Math.max(s.w, s.h) * Math.abs(Math.sin((rot * Math.PI) / 180))) + 1 : 0;
    const bbox: Box = [Math.floor(x - r), Math.floor(y - r - (scaleY - 1) * s.h), Math.ceil(x + s.w + r), Math.ceil(y + s.h + r)];
    const opx: DrawOp = {
      id, z: o.z ?? (m ? m.z : this.store.rig.fx_layer.z), module: m, sprite: spriteName, frame: usedFrame, asset,
      x, y, w: s.w, h: s.h, rot, px, py, scaleY, kind: o.kind ?? 'over', alpha: o.alpha ?? 1, color: o.color, clip: o.clip,
      approx, placeholder: o.placeholder, bbox, key: '',
    };
    opx.key = [spriteName, usedFrame, x.toFixed(1), y.toFixed(1), rot.toFixed(2), scaleY.toFixed(3), opx.alpha.toFixed(2), asset ? 1 : 0].join('|');
    return opx;
  }

  /** 根据状态生成绘制指令。 */
  build(st: AvatarState): DrawOp[] {
    const n = st.num, s = st.str, A = this.spec.anchors, ops: DrawOp[] = [];
    const t = n['fx.t'] ?? 0;
    // —— BODY 组：下沉 + 呼吸
    const sink = n['body.sink'] ?? 0, breath = n.breath ?? 0;
    const lift = -(breath / 100) * 104; // 呼吸让胸口以上抬起 ≈ 1px
    const bodyM = this.mod('BODY');
    const bFrame = nearest(breath, [0, 0.3, 0.6, 0.9, 1.2]);
    ops.push(this.op('BODY', bodyM, 'body', `breath_${bFrame}`, { dy: sink, fallback: { frame: 'breath_0', scaleY: 1 + breath / 100 }, py: 360 }));
    const h = n.heart ?? 1;
    const heartM = this.mod('HEART_LED');
    ops.push(this.op('HEART_LED', heartM, 'heart_glow', 'main', {
      dy: sink + lift * 0.5, kind: 'heart', alpha: h,
      placeholder: (c) => this.phHeart(c, h, sink + lift * 0.5),
    }));
    // —— 爪子（BODY 的子层，只随下沉）
    for (const side of ['l', 'r'] as const) {
      const m = this.mod(side === 'l' ? 'PAW_LEFT' : 'PAW_RIGHT');
      const raise = n['paw.raise'] ?? 0, knead = n[`paw.knead.${side}`] ?? 0, fidget = n[`paw.lift.${side}`] ?? 0;
      if (raise > 0.05) {
        const f = `raise_${clamp(Math.ceil(raise * 4), 1, 4)}`;
        ops.push(this.op(m.name, m, `paw_${side}_raise`, f, { dy: sink, z: m.z, fallback: undefined }));
        const last = ops[ops.length - 1];
        if (!last.asset) {
          // 抬爪素材没有时：用 rest 帧上移近似
          ops.pop();
          ops.push(this.op(m.name, m, `paw_${side}`, 'rest', { dy: sink - raise * 22 + fidget, placeholder: undefined }));
          ops[ops.length - 1].approx = true;
        }
      } else {
        ops.push(this.op(m.name, m, `paw_${side}`, ['rest', 'knead_1', 'knead_2'][knead], { dy: sink + fidget, fallback: { frame: 'rest' } }));
      }
    }
    // —— HEAD 组
    const tx = n['head.tx'] ?? 0, ty = (n['head.ty'] ?? 0) + sink + lift, tilt = n['head.tilt'] ?? 0;
    const headM = this.mod('HEAD');
    const tStep = nearest(tilt, [-3, 0, 3]);
    const headOp = this.op('HEAD', headM, 'head_base', `tilt_${fmtStep(tStep)}`, { dx: tx, dy: ty, fallback: { frame: 'tilt_0', rot: tilt } });
    ops.push(headOp);
    // 子层：支点绕头部支点转 tilt 度，只平移不旋转（设备端做法）
    const [hpx, hpy] = headM.pivot;
    const rad = (tilt * Math.PI) / 180;
    const child = (px: number, py: number): [number, number] => {
      const dx = px - hpx, dy = py - hpy;
      return [tx + dx * Math.cos(rad) - dy * Math.sin(rad) - dx, ty + dx * Math.sin(rad) + dy * Math.cos(rad) - dy];
    };
    // 耳朵
    for (const side of ['l', 'r'] as const) {
      const m = this.mod(side === 'l' ? 'EAR_LEFT' : 'EAR_RIGHT');
      const [dx, dy] = child(m.pivot[0], m.pivot[1]);
      const ang = n[`ear.${side}`] ?? 0, droop = n['ear.droop'] ?? 0;
      if (droop > 0.15) {
        const d = nearest(droop * 100, [33, 66, 100]);
        ops.push(this.op(m.name, m, `ear_${side}_droop`, `droop_${d}`, { dx, dy }));
        if (!ops[ops.length - 1].asset) {
          ops.pop();
          ops.push(this.op(m.name, m, `ear_${side}_rot`, 'rot_0', { dx, dy, rot: (side === 'l' ? -1 : 1) * droop * 28, fallback: undefined }));
          ops[ops.length - 1].approx = true;
        }
      } else {
        const step = nearest(ang, [-8, -4, 0, 4, 8]);
        ops.push(this.op(m.name, m, `ear_${side}_rot`, `rot_${fmtStep(step)}`, { dx, dy, fallback: { frame: 'rot_0', rot: ang } }));
      }
    }
    // 腮红（tint_mask）
    for (const side of ['l', 'r'] as const) {
      const m = this.mod(side === 'l' ? 'CHEEK_LEFT' : 'CHEEK_RIGHT');
      const [dx, dy] = child(m.pivot[0], m.pivot[1]);
      const a = clamp(((n.cheek ?? 1) - 1) / 0.4, 0, 1) * 0.65;
      const o = this.op(m.name, m, `cheek_${side}_mask`, 'main', { dx, dy, kind: 'tint', color: this.P.BLUSH, alpha: a });
      o.placeholder = (c) => this.phEllipse(c, o, this.P.BLUSH, a * 0.8);
      ops.push(o);
    }
    // 眼睛
    const pupil = n['eye.pupil'] ?? 36, gx = n['eye.gx'] ?? 0, gy = n['eye.gy'] ?? 0;
    const irisFrame = pupil < 34 ? 'pupil_constricted' : pupil > 38 ? 'pupil_dilated' : 'pupil_normal';
    const fx = s.fx ?? 'none';
    for (const side of ['l', 'r'] as const) {
      const m = this.mod(side === 'l' ? 'EYE_LEFT' : 'EYE_RIGHT');
      const [dx, dy] = child(m.pivot[0], m.pivot[1]);
      ops.push(this.op(m.name, m, `eye_${side}_sclera`, 'main', { dx, dy }));
      const maskA = this.store.get(`eye_${side}_socket_mask`, 'main');
      const [mx, my] = placeSprite(m, this.spriteDef(m, `eye_${side}_socket_mask`), this.spec);
      const iris = this.op(m.name, m, `eye_${side}_iris`, irisFrame, {
        dx: dx + gx, dy: dy + gy, z: m.z + 0.1, fallback: { frame: 'pupil_normal' },
        clip: maskA ? { asset: maskA, x: mx + dx, y: my + dy } : undefined,
      });
      const highlight = this.op(m.name, m, `eye_${side}_highlight`, 'main', { dx, dy, z: m.z + 0.3 });
      // 对位测试的高光来自整幅母版裁图，保留它会用一块方形贴图盖住电池。
      // 母版模式由 FaceRig 在眼睑内精确裁切。
      if (n['fx.charging'] > 0 && this.store.mode !== 'master') {
        const anchor = side === 'l' ? A.EYE_L_IRIS : A.EYE_R_IRIS;
        const strength = n['fx.charging'] * (1 - clamp((n.blink ?? 0) * 2, 0, 1));
        if (this.store.mode === 'test') highlight.alpha = 1 - strength;
        iris.irisEffect = c => drawChargingEye(c, anchor.center[0]+dx+gx, anchor.center[1]+dy+gy,
          anchor.diameter/2, strength, n['charging.t']);
        iris.key += '|charging:' + Math.floor(n['charging.t']/33);
      }
      ops.push(iris);
      if (fx === 'love' || fx === 'star') {
        const f = String((Math.floor(t / 83) % 6) + 1).padStart(2, '0');
        const o = this.op(m.name, m, `eye_${side}_fx_${fx}`, f, { dx: dx + gx * 0.5, dy: dy + gy * 0.5, z: m.z + 0.2 });
        o.placeholder = (c) => this.phEyeFx(c, fx, o, t);
        ops.push(o);
      }
      ops.push(highlight);
      if (fx === 'tear_pool') {
        const f = String((Math.floor(t / 120) % 4) + 1).padStart(2, '0');
        const o = this.op(m.name, m, `eye_${side}_fx_tear_pool`, f, { dx, dy, z: m.z + 0.4 });
        o.placeholder = (c) => this.phTearPool(c, o, t);
        ops.push(o);
      }
    }
    // 眼皮：形状 + 眨眼合成
    for (const side of ['l', 'r'] as const) {
      const m = this.mod(side === 'l' ? 'EYELID_LEFT' : 'EYELID_RIGHT');
      const [dx, dy] = child(m.pivot[0], m.pivot[1]);
      const shape = s[`lid.${side}`] ?? 'open';
      const blink = n.blink ?? 0;
      const base = LID_CLOSE[shape] ?? 0;
      let frame = shape;
      const close = Math.max(base, blink);
      if (blink > base && blink > 0.12) frame = close < 0.38 ? '25' : close < 0.63 ? '50' : close < 0.9 ? '75' : 'closed';
      if (frame === 'open') continue;
      const o = this.op(m.name, m, `eyelid_${side}`, frame, { dx, dy });
      const eyeM = this.mod(side === 'l' ? 'EYE_LEFT' : 'EYE_RIGHT');
      o.placeholder = (c) => this.phLid(c, eyeM, frame, side, dx, dy);
      ops.push(o);
    }
    // 眉毛
    for (const side of ['l', 'r'] as const) {
      const m = this.mod(side === 'l' ? 'BROW_LEFT' : 'BROW_RIGHT');
      const [dx, dy] = child(m.pivot[0], m.pivot[1]);
      const shape = s[`brow.${side}`] ?? 'neutral';
      const o = this.op(m.name, m, `brow_${side}`, shape, { dx, dy });
      o.placeholder = shape === 'neutral' ? undefined : (c) => this.phBrow(c, m, shape, side, dx, dy);
      ops.push(o);
    }
    // 嘴
    {
      const m = this.mod('MOUTH');
      const [dx, dy] = child(m.pivot[0], m.pivot[1]);
      const v = s.mouth ?? 'rest_smile';
      const o = this.op('MOUTH', m, 'mouth', v, { dx, dy });
      o.placeholder = v === 'rest_smile' ? undefined : (c) => this.phMouth(c, v, dx, dy);
      ops.push(o);
    }
    // 胡须（tint_mask，白色）
    for (const side of ['l', 'r'] as const) {
      const m = this.mod('WHISKERS', side === 'l' ? 'LEFT' : 'RIGHT');
      const [dx, dy] = child(m.pivot[0], m.pivot[1]);
      const w = (n.whisker ?? 0) * (side === 'l' ? 1 : -1);
      const step = nearest(w, [-1.5, 0, 1.5]);
      ops.push(this.op(m.name + '_' + m.sublayer, m, `whisker_${side}`, `sway_${step === 0 ? '0' : fmtStep(step)}`, {
        dx, dy, kind: 'tint', color: this.P.WHISKER, fallback: { frame: 'sway_0', rot: w },
      }));
    }
    // 独立特效层
    if (fx === 'tear_drop') {
      const f = String((Math.floor(t / 100) % 8) + 1).padStart(2, '0');
      const [dx, dy] = child(A.EYE_L_IRIS.center[0], A.EYE_L_IRIS.center[1]);
      const o = this.op('FX', null, 'fx_tear_drop', f, { dx, dy });
      o.placeholder = (c) => this.phTearDrop(c, o, t);
      ops.push(o);
    }
    if (fx === 'dizzy') {
      const f = String((Math.floor(t / 83) % 8) + 1).padStart(2, '0');
      const o = this.op('FX', null, 'fx_dizzy_swirl', f, { dx: tx, dy: ty });
      o.placeholder = (c) => this.phDizzy(c, o, t);
      ops.push(o);
    }
    ops.sort((a, b) => a.z - b.z);
    return ops;
  }

  /** 执行绘制。master 模式：先画主形象（整体平移/旋转），再叠占位示意。 */
  render(ctx: CanvasRenderingContext2D, st: AvatarState, underlayMaster: boolean) {
    const masterOnly = this.store.mode === 'master';
    // master 模式：整张主形象做头部变换，占位示意也放进同一个变换里，所以生成指令时把头部/身体位移清零
    const zeroed: AvatarState = masterOnly
      ? { str: st.str, layers: st.layers, num: { ...st.num, 'head.tx': 0, 'head.ty': 0, 'head.tilt': 0, 'body.sink': 0, breath: 0 } }
      : st;
    const faceMode = masterOnly && this.useFace && !!this.face?.ready;
    const ops = (this.ops = this.build(zeroed));
    const stats: RenderStats = { ops: ops.length, drawn: 0, placeholders: 0, approx: 0, dirty: [], dirtyArea: 0, spiMs40: 0, spiMs80: 0 };
    ctx.save();
    ctx.globalCompositeOperation = 'source-over';
    ctx.globalAlpha = 1;
    ctx.fillStyle = '#000';
    ctx.fillRect(0, 0, 360, 360);
    const n = st.num;
    const still = masterOnly && this.masterStill;
    const headDx = still ? 0 : n['head.tx'] ?? 0;
    const headDy = still ? 0 : (n['head.ty'] ?? 0) + (n['body.sink'] ?? 0) - ((n.breath ?? 0) / 100) * 104;
    const headTilt = still ? 0 : n['head.tilt'] ?? 0;
    if (masterOnly || underlayMaster) {
      ctx.save();
      if (masterOnly) this.headTransform(ctx, headDx, headDy, headTilt);
      if (faceMode) {
        ctx.drawImage(this.face!.skin, 0, 0, 360, 360);
        this.face!.draw(ctx, st, this.holdClosed, n.t ?? 0);
      } else ctx.drawImage(this.store.master, 0, 0, 360, 360);
      ctx.restore();
    }
    for (const op of ops) {
      if (this.hidden.has(op.id)) continue;
      if (op.asset && !masterOnly) {
        this.drawOp(ctx, op);
        op.irisEffect?.(ctx);
        stats.drawn++;
        if (op.approx) stats.approx++;
      } else if (op.placeholder && this.showPlaceholders && !(faceMode && (FACE_COVERS.has(op.id) || op.sprite === 'fx_tear_drop' || op.sprite === 'fx_dizzy_swirl'))) {
        ctx.save();
        // master 模式下占位示意跟随整张图的变换；其他模式下占位自带偏移
        if (masterOnly) this.headTransform(ctx, headDx, headDy, headTilt);
        op.placeholder(ctx);
        ctx.restore();
        stats.placeholders++;
      }
    }
    // 圆形屏幕以外涂黑
    ctx.globalCompositeOperation = 'source-over';
    ctx.globalAlpha = 1;
    ctx.beginPath();
    ctx.rect(0, 0, 360, 360);
    ctx.arc(180, 180, 180, 0, Math.PI * 2, true);
    ctx.fillStyle = '#000';
    ctx.fill('evenodd');
    ctx.restore();

    // 脏区统计
    const cur = new Map<string, { key: string; bbox: Box }>();
    ops.forEach((o, i) => cur.set(`${o.id}#${o.sprite}#${i}`, { key: o.key, bbox: o.bbox }));
    if (masterOnly) {
      const animated = ['love', 'star', 'pool', 'cry', 'dizzy', 'charging'].some(key => n['fx.' + key] > .01);
      const k = [headDx, headDy, headTilt, n.blink ?? 0, n['eye.gx'] ?? 0, n['eye.gy'] ?? 0, n['eye.pupil'] ?? 0, n.cheek ?? 0].map((v) => v.toFixed(1)).join('|') + (this.holdClosed ? 'C' : '') + FACE_KEYS.map((c) => (n[c] ?? 0).toFixed(2)).join() + st.str.mouth + (animated ? Math.floor((n.t ?? 0) / 33) : '') + ops.filter((o) => o.placeholder && this.showPlaceholders).map((o) => o.key).join(';');
      cur.set('MASTER', { key: k, bbox: [0, 0, 360, 360] });
    }
    for (const [id, v] of cur) {
      const p = this.prevKeys.get(id);
      if (!p || p.key !== v.key) {
        stats.dirty.push(v.bbox);
        if (p) stats.dirty.push(p.bbox);
      }
    }
    for (const [id, p] of this.prevKeys) if (!cur.has(id)) stats.dirty.push(p.bbox);
    this.prevKeys = cur;
    stats.dirty = mergeRects(stats.dirty.map(clipBox).filter((b) => b[2] > b[0] && b[3] > b[1]));
    stats.dirtyArea = stats.dirty.reduce((a, b) => a + (b[2] - b[0]) * (b[3] - b[1]), 0);
    const bits = stats.dirtyArea * 16;
    stats.spiMs40 = (bits / 40e6) * 1000;
    stats.spiMs80 = (bits / 80e6) * 1000;
    this.stats = stats;
  }

  private headTransform(ctx: CanvasRenderingContext2D, dx: number, dy: number, tilt: number) {
    const [px, py] = this.mod('HEAD').pivot;
    ctx.translate(px + dx, py + dy);
    ctx.rotate((tilt * Math.PI) / 180);
    ctx.translate(-px, -py);
  }

  private drawOp(ctx: CanvasRenderingContext2D, op: DrawOp) {
    const a = op.asset!;
    ctx.save();
    if (op.rot || op.scaleY !== 1) {
      ctx.translate(op.px, op.py);
      ctx.rotate((op.rot * Math.PI) / 180);
      ctx.scale(1, op.scaleY);
      ctx.translate(-op.px, -op.py);
    }
    if (op.kind === 'tint' && !a.colored) {
      ctx.globalAlpha = op.alpha;
      if (op.alpha > 0.001) ctx.drawImage(this.tinted(a, op.color ?? '#fff'), op.x, op.y);
    } else if (op.kind === 'heart') {
      this.drawHeart(ctx, op);
    } else {
      ctx.globalAlpha = op.kind === 'tint' ? 1 : op.alpha;
      if (op.clip) ctx.drawImage(this.clipped(op, a, op.clip), Math.min(op.x, op.clip.x), Math.min(op.y, op.clip.y));
      else ctx.drawImage(a.img, op.x, op.y);
    }
    ctx.restore();
  }

  private tinted(a: FrameAsset, color: string) {
    const c = this.scratch;
    c.width = a.w; c.height = a.h;
    const x = c.getContext('2d')!;
    x.clearRect(0, 0, a.w, a.h);
    x.drawImage(a.img, 0, 0);
    x.globalCompositeOperation = 'source-in';
    x.fillStyle = color;
    x.fillRect(0, 0, a.w, a.h);
    x.globalCompositeOperation = 'source-over';
    return c;
  }

  /** 虹膜按眼眶遮罩裁切。 */
  private clipped(op: DrawOp, a: FrameAsset, clip: { asset: FrameAsset; x: number; y: number }) {
    const ox = Math.min(op.x, clip.x), oy = Math.min(op.y, clip.y);
    const c = this.scratch2;
    c.width = Math.max(op.x + a.w, clip.x + clip.asset.w) - ox;
    c.height = Math.max(op.y + a.h, clip.y + clip.asset.h) - oy;
    const x = c.getContext('2d')!;
    x.clearRect(0, 0, c.width, c.height);
    x.drawImage(a.img, op.x - ox, op.y - oy);
    x.globalCompositeOperation = 'destination-in';
    x.drawImage(clip.asset.img, clip.x - ox, clip.y - oy);
    x.globalCompositeOperation = 'source-over';
    return c;
  }

  /** 心灯：正式素材按加色混合（亮度系数=alpha）；测试图层是心形裁图，<1 时压暗，>1 时加亮。 */
  private drawHeart(ctx: CanvasRenderingContext2D, op: DrawOp) {
    const a = op.asset!, h = op.alpha;
    if (this.store.mode === 'formal') {
      ctx.globalCompositeOperation = 'lighter';
      ctx.globalAlpha = clamp(h - 0.3, 0, 1);
      ctx.drawImage(a.img, op.x, op.y);
      return;
    }
    ctx.drawImage(a.img, op.x, op.y);
    // 测试图层是矩形裁图，压暗只作用在心形所在的椭圆内
    if (h < 0.999) {
      ctx.beginPath();
      ctx.ellipse(op.x + op.w / 2, op.y + op.h / 2 + 0.5, 14, 12, 0, 0, Math.PI * 2);
      ctx.fillStyle = `rgba(0,0,0,${(1 - h) * 0.6})`;
      ctx.fill();
    }
    else if (h > 1.001) { ctx.globalCompositeOperation = 'lighter'; ctx.globalAlpha = clamp((h - 1) * 2, 0, 1); ctx.drawImage(a.img, op.x, op.y); }
  }

  // —————— 占位示意（只在缺少正式素材时画，颜色取自 STEP02 色板） ——————
  private phEllipse(c: CanvasRenderingContext2D, o: DrawOp, color: string, alpha: number) {
    if (alpha <= 0.001) return;
    c.globalAlpha = alpha;
    c.fillStyle = color;
    c.beginPath();
    c.ellipse(o.x + o.w / 2, o.y + o.h / 2, o.w * 0.4, o.h * 0.36, 0, 0, Math.PI * 2);
    c.fill();
  }

  private heartMasks: { dark: HTMLCanvasElement; glow: HTMLCanvasElement; x: number; y: number } | null = null;

  /** 从主形象里取出心灯发光像素做遮罩（粉紫色：蓝明显高于绿），压暗/加亮只作用在心形上。 */
  private getHeartMasks() {
    if (this.heartMasks) return this.heartMasks;
    const b = this.spec.anchors.HEART.box as Box;
    const x = b[0] - 8, y = b[1] - 8, w = b[2] - b[0] + 16, h = b[3] - b[1] + 16;
    const src = document.createElement('canvas');
    src.width = w; src.height = h;
    const sx = src.getContext('2d', { willReadFrequently: true })!;
    sx.drawImage(this.store.master, x, y, w, h, 0, 0, w, h);
    const d = sx.getImageData(0, 0, w, h);
    const mk = (rgb: [number, number, number]) => {
      const c = document.createElement('canvas');
      c.width = w; c.height = h;
      const cx = c.getContext('2d')!;
      const o = cx.createImageData(w, h);
      for (let k = 0; k < d.data.length; k += 4) {
        const a = Math.min(1, Math.max(0, (d.data[k + 2] - d.data[k + 1] - 10) / 40));
        o.data[k] = rgb[0]; o.data[k + 1] = rgb[1]; o.data[k + 2] = rgb[2]; o.data[k + 3] = a * 255;
      }
      cx.putImageData(o, 0, 0);
      return c;
    };
    this.heartMasks = { dark: mk([40, 20, 40]), glow: mk([253, 206, 252]), x, y };
    return this.heartMasks;
  }

  private phHeart(c: CanvasRenderingContext2D, h: number, dy: number) {
    const m = this.getHeartMasks();
    if (h < 0.995) { c.globalAlpha = Math.min(1, (1 - h) * 1.1); c.drawImage(m.dark, m.x, m.y + dy); }
    else if (h > 1.005) { c.globalCompositeOperation = 'lighter'; c.globalAlpha = Math.min(1, (h - 1) * 0.8); c.drawImage(m.glow, m.x, m.y + dy); }
  }

  private phLid(c: CanvasRenderingContext2D, eyeM: RigModule, frame: string, side: 'l' | 'r', dx: number, dy: number) {
    const [x0, y0, x1, y1] = eyeM.region;
    const cx = (x0 + x1) / 2 + dx, cy = (y0 + y1) / 2 + dy, rx = (x1 - x0) / 2, ry = (y1 - y0) / 2;
    c.save();
    c.beginPath();
    c.ellipse(cx, cy, rx + 4, ry + 4, 0, 0, Math.PI * 2);
    c.clip();
    c.fillStyle = this.P.FUR_BASE;
    c.strokeStyle = this.P.LASH;
    c.lineWidth = 3;
    c.lineCap = 'round';
    const outer = side === 'l' ? -1 : 1; // 外眼角方向
    if (frame === 'crescent_smile' || frame === 'wink_arc' || frame === 'closed') {
      c.fillRect(x0 + dx - 5, y0 + dy - 5, rx * 2 + 10, ry * 2 + 10);
      c.restore();
      c.save();
      c.strokeStyle = this.P.LASH; c.lineWidth = 3; c.lineCap = 'round';
      c.beginPath();
      if (frame === 'closed') { c.moveTo(cx - rx * 0.8, cy + 2); c.quadraticCurveTo(cx, cy + 10, cx + rx * 0.8, cy + 2); }
      else { c.moveTo(cx - rx * 0.7, cy + 6); c.quadraticCurveTo(cx, cy - 10, cx + rx * 0.7, cy + 6); }
      c.stroke();
      c.restore();
      return;
    }
    const close = LID_CLOSE[frame] ?? 0;
    const edge = y0 + dy + close * ry * 2;
    let lIn = edge, lOut = edge;
    if (frame === 'angry_40') { lIn = edge + 8; lOut = edge - 8; }
    if (frame === 'sad_tilt') { lIn = edge - 8; lOut = edge + 6; }
    const xIn = cx - outer * (rx + 2), xOut = cx + outer * (rx + 2);
    c.beginPath();
    c.moveTo(xIn, y0 + dy - 4);
    c.lineTo(xOut, y0 + dy - 4);
    c.lineTo(xOut, lOut);
    c.lineTo(xIn, lIn);
    c.closePath();
    c.fill();
    c.beginPath();
    c.moveTo(xIn, lIn);
    c.lineTo(xOut, lOut);
    c.stroke();
    c.restore();
  }

  private phBrow(c: CanvasRenderingContext2D, m: RigModule, shape: string, side: 'l' | 'r', dx: number, dy: number) {
    // 在原眉毛位置上盖毛色，再画新眉形（短粗线）
    const b = this.spec.anchors[side === 'l' ? 'BROW_L' : 'BROW_R'].box as Box;
    const [cx, cy] = [m.pivot[0] + dx, m.pivot[1] + dy];
    c.fillStyle = this.P.FUR_BASE;
    c.beginPath();
    c.ellipse((b[0] + b[2]) / 2 + dx, (b[1] + b[3]) / 2 + dy, (b[2] - b[0]) / 2 + 3, (b[3] - b[1]) / 2 + 3, 0, 0, Math.PI * 2);
    c.fill();
    const inner = side === 'l' ? 1 : -1; // 朝鼻子方向
    const yOff = shape === 'up' ? -5 : shape === 'down' ? 3 : 0;
    const innerDy = shape === 'sad' ? -5 : shape === 'angry' ? 5 : 0;
    c.strokeStyle = this.P.BROW; c.lineWidth = 5; c.lineCap = 'round';
    c.beginPath();
    c.moveTo(cx - inner * 11, cy + yOff - (shape === 'sad' ? -2 : 0));
    c.lineTo(cx + inner * 11, cy + yOff + innerDy);
    c.stroke();
  }

  private phMouth(c: CanvasRenderingContext2D, v: string, dx: number, dy: number) {
    const [w, h] = MOUTH_OPEN[v] ?? [10, 6];
    const A = this.spec.anchors;
    const cx = A.MOUTH.center[0] + dx, cy = A.MOUTH.center[1] + dy + 2;
    if (v === 'pout_sad') {
      c.strokeStyle = this.P.NOSE_LINE; c.lineWidth = 2; c.lineCap = 'round';
      c.fillStyle = this.P.FUR_BASE;
      c.fillRect(cx - 14, cy - 5, 28, 10);
      c.beginPath(); c.moveTo(cx - 8, cy + 3); c.quadraticCurveTo(cx, cy - 4, cx + 8, cy + 3); c.stroke();
      return;
    }
    c.fillStyle = '#5A1E2A';
    c.beginPath();
    c.ellipse(cx, cy + h / 2 - 1, w / 2, Math.max(1.5, h / 2), 0, 0, Math.PI * 2);
    c.fill();
    if (h >= 8) {
      c.fillStyle = this.P.NOSE;
      c.beginPath();
      c.ellipse(cx, cy + h - 3, w * 0.28, h * 0.22, 0, 0, Math.PI * 2);
      c.fill();
    }
  }

  private phEyeFx(c: CanvasRenderingContext2D, fx: string, o: DrawOp, t: number) {
    const cx = o.x + o.w / 2, cy = o.y + o.h / 2;
    const pulse = 1 + 0.08 * Math.sin(t / 120);
    if (fx === 'love') {
      c.fillStyle = this.FX.LOVE_HEART_EYE;
      const s = 22 * pulse;
      c.beginPath();
      c.moveTo(cx, cy + s * 0.75);
      c.bezierCurveTo(cx - s * 1.3, cy - s * 0.1, cx - s * 0.6, cy - s * 1.0, cx, cy - s * 0.35);
      c.bezierCurveTo(cx + s * 0.6, cy - s * 1.0, cx + s * 1.3, cy - s * 0.1, cx, cy + s * 0.75);
      c.fill();
    } else {
      c.fillStyle = this.FX.STAR_EYE;
      const r = 16 * pulse, ri = 5 * pulse;
      c.beginPath();
      for (let i = 0; i < 8; i++) {
        const a = (i * Math.PI) / 4 - Math.PI / 2 + t / 1500, rr = i % 2 ? ri : r;
        c.lineTo(cx + Math.cos(a) * rr, cy + Math.sin(a) * rr);
      }
      c.closePath();
      c.fill();
    }
  }

  private phTearPool(c: CanvasRenderingContext2D, o: DrawOp, t: number) {
    c.fillStyle = this.FX.TEAR;
    c.globalAlpha = 0.85;
    const wob = Math.sin(t / 200) * 1.5;
    c.beginPath();
    c.ellipse(o.x + o.w / 2, o.y + o.h - 8, o.w * 0.42 + wob, 7, 0, 0, Math.PI);
    c.fill();
  }

  private phTearDrop(c: CanvasRenderingContext2D, o: DrawOp, t: number) {
    const p = (t % 1200) / 1200;
    const x = o.x + o.w / 2 - 6, y = o.y + 6 + p * 40;
    c.globalAlpha = 1 - p * 0.6;
    c.fillStyle = this.FX.TEAR;
    c.beginPath();
    c.moveTo(x, y - 7);
    c.quadraticCurveTo(x + 6, y + 2, x, y + 6);
    c.quadraticCurveTo(x - 6, y + 2, x, y - 7);
    c.fill();
  }

  private phDizzy(c: CanvasRenderingContext2D, o: DrawOp, t: number) {
    const cx = o.x + o.w / 2, cy = o.y + o.h / 2;
    c.strokeStyle = this.FX.STAR_EYE; c.lineWidth = 2.5;
    for (let i = 0; i < 3; i++) {
      const a = t / 300 + (i * Math.PI * 2) / 3;
      c.beginPath();
      c.arc(cx + Math.cos(a) * 26, cy + Math.sin(a) * 8, 4, 0, Math.PI * 2);
      c.stroke();
    }
  }
}

function clipBox(b: Box): Box {
  return [Math.max(0, b[0]), Math.max(0, b[1]), Math.min(360, b[2]), Math.min(360, b[3])];
}

/** 合并重叠的矩形（简单迭代合并，设备端也会这样做以减少 SPI 窗口切换）。 */
export function mergeRects(rects: Box[]): Box[] {
  const out = rects.map((r) => [...r] as Box);
  let merged = true;
  while (merged) {
    merged = false;
    outer: for (let i = 0; i < out.length; i++) {
      for (let j = i + 1; j < out.length; j++) {
        const a = out[i], b = out[j];
        if (a[0] <= b[2] && b[0] <= a[2] && a[1] <= b[3] && b[1] <= a[3]) {
          out[i] = [Math.min(a[0], b[0]), Math.min(a[1], b[1]), Math.max(a[2], b[2]), Math.max(a[3], b[3])];
          out.splice(j, 1);
          merged = true;
          break outer;
        }
      }
    }
  }
  return out;
}
