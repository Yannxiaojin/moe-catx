// 缓动曲线：名字与 rig.json 中的 *_ease 字段一致，固件端会用同样的公式。

export type EasingName = 'linear' | 'easeInQuad' | 'easeOutCubic' | 'easeInOutSine' | 'easeOutBack';

const c1 = 1.70158;
const c3 = c1 + 1;

export const easings: Record<EasingName, (t: number) => number> = {
  linear: (t) => t,
  easeInQuad: (t) => t * t,
  easeOutCubic: (t) => 1 - Math.pow(1 - t, 3),
  easeInOutSine: (t) => -(Math.cos(Math.PI * t) - 1) / 2,
  easeOutBack: (t) => 1 + c3 * Math.pow(t - 1, 3) + c1 * Math.pow(t - 1, 2),
};

export function ease(name: string | undefined, t: number): number {
  const f = easings[(name as EasingName) ?? 'linear'] ?? easings.linear;
  return f(Math.min(1, Math.max(0, t)));
}

export const lerp = (a: number, b: number, t: number) => a + (b - a) * t;
export const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v));
export const rand = (lo: number, hi: number) => lo + Math.random() * (hi - lo);
export const randRange = (r: [number, number]) => rand(r[0], r[1]);

/** 单个数值的补间。 */
export class Tween {
  from = 0;
  to = 0;
  start = 0;
  dur = 0;
  easing = 'easeInOutSine';
  value = 0;

  constructor(v = 0) {
    this.from = this.to = this.value = v;
  }

  set(to: number, now: number, dur: number, easing = 'easeInOutSine') {
    this.from = this.value;
    this.to = to;
    this.start = now;
    this.dur = Math.max(1, dur);
    this.easing = easing;
  }

  update(now: number) {
    const t = this.dur > 0 ? (now - this.start) / this.dur : 1; // 未设置过的补间 dur=0，直接给终值（避免 0/0）
    this.value = t >= 1 ? this.to : lerp(this.from, this.to, ease(this.easing, t));
    return this.value;
  }

  get done() {
    return this.value === this.to;
  }
}

/** 可复现的伪随机数（mulberry32）。固件端用同一算法，给同一个种子就能复现同一段待机动作。 */
export function makeRng(seed = (Math.random() * 2 ** 32) >>> 0): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
