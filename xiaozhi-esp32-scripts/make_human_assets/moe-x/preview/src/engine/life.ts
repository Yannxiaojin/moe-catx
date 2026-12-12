// 待机和自然生命动作（STEP05）。
// 常驻的“主”动作：眨眼、视线扫视和微动、头部漂移、呼吸、腮红/心灯/胡须的缓慢起伏。
// 偶发的“次要”动作：耳抖、爪动、歪头，以及几个小场景（张望、慢眨眼、踩奶……），
// 统一由一个排队器挑选：同一时间最多 max_concurrent_secondary 个，不连续挑同一个，挑过的要冷却。
// “精神度” energy 在 0..1 之间缓慢游走：精神好时扫视多、幅度大、爱张望；犯懒时慢眨眼、踩奶、放松下沉。
// 所有随机数来自一个可设种子的 rng，固件端用同一算法即可复现同一段动作。
import { clamp, ease, lerp, makeRng, Tween } from './easing';
import type { LifeActionKind, LifeConfig } from './types';

export type LifeItem = 'blink' | 'gaze' | 'head' | 'breath' | 'ears' | 'paws' | 'cheeks' | 'heart' | 'whiskers';

/** 情绪对生命动作的限制（由情绪控制器每帧给出）。 */
export interface LifeMask {
  noBlink?: boolean;
  noGaze?: boolean;
  noSecondary?: boolean;
  breathPeriodScale?: number;
  breathAmpScale?: number;
}

/** 生命动作输出：都是叠加量（偏移或倍数）。 */
export interface LifeOut {
  blink: number; // 0 睁开 … 1 闭合
  gx: number; gy: number;
  htx: number; hty: number; htilt: number;
  breath: number; // 0 … 1.2（%）
  earL: number; earR: number;
  pawL: number; pawR: number; // 爪子上抬 px（负数向上）
  pawKneadL: number; pawKneadR: number; // 0 rest / 1 knead_1 / 2 knead_2
  cheek: number; heart: number; whisker: number;
}

export interface LifeEvent { t: number; kind: string; label: string }

/** 次要动作需要哪个开关打开。 */
const GATE: Record<LifeActionKind, LifeItem> = {
  ear_twitch: 'ears', listen: 'ears', paw_fidget: 'paws', knead: 'paws',
  head_tilt: 'head', curious_tilt: 'head', settle: 'head', look_around: 'gaze', slow_blink: 'blink',
};
/** 每个次要动作占用的通道：同一通道同一时间只给一个动作，避免两个动作抢同一个部位（例如两个歪头叠在一起）。 */
const CHANNELS: Record<LifeActionKind, string[]> = {
  ear_twitch: ['ears'], listen: ['ears'], paw_fidget: ['paws'], knead: ['paws'],
  head_tilt: ['tilt'], curious_tilt: ['tilt', 'gaze', 'ears'], look_around: ['gaze', 'head_x'],
  slow_blink: ['blink', 'head_y'], settle: ['head_y', 'breath'],
};
export const ACTION_CN: Record<string, string> = {
  ear_twitch: '耳朵抖一下', paw_fidget: '爪子动一下', head_tilt: '歪头', look_around: '左右张望', curious_tilt: '好奇歪头往上看',
  listen: '两只耳朵先后转', slow_blink: '慢眨眼', knead: '左右踩奶', settle: '放松下沉', blink: '眨眼', double_blink: '连眨两下',
  saccade: '视线扫视', energy: '精神度变化',
};

interface Active { kind: LifeActionKind; end: number }
interface BlinkShape { close_ms: number; hold_ms: number; open_ms: number }

export class LifeEngine {
  enabled: Record<LifeItem, boolean> = { blink: true, gaze: true, head: true, breath: true, ears: true, paws: true, cheeks: true, heart: true, whiskers: true };
  out: LifeOut = { blink: 0, gx: 0, gy: 0, htx: 0, hty: 0, htilt: 0, breath: 0, earL: 0, earR: 0, pawL: 0, pawR: 0, pawKneadL: 0, pawKneadR: 0, cheek: 0, heart: 1, whisker: 0 };
  /** 由 TILT 事件设置的视线偏移（模拟 IMU 倾斜时眼睛跟随）。 */
  tiltGaze = { x: 0, y: 0, until: 0 };
  /** 精神度 0..1。 */
  energy = 0.6;
  /** 正在进行的次要动作。 */
  active: Active[] = [];
  /** 最近的动作记录（新的在前），给面板和测试用。 */
  events: LifeEvent[] = [];
  onEvent: (e: LifeEvent) => void = () => {};
  rng: () => number;

  private nextBlink = 0;
  private lastBlinkAt = -1e9;
  private blinkStart = -1;
  private blinkShape!: BlinkShape;
  private pendingDouble = false;
  /** 眨到一半时情绪要求不眨眼（眨一只眼、睡觉）：从当时的位置睁开，不一下子弹开。 */
  private blinkFade: { v: number; t0: number; dur: number } | null = null;
  private nextSaccade = 0; private nextMicro = 0; private gazeBusyUntil = 0;
  private gx = new Tween(); private gy = new Tween(); private mx = new Tween(); private my = new Tween();
  private bgx = new Tween(); private bgy = new Tween();
  private nextDrift = 0;
  private hx = new Tween(); private hy = new Tween(); private ht = new Tween();
  private bhx = new Tween(); private bhy = new Tween();
  private nextSecondary = 0;
  private lastKind: LifeActionKind | null = null;
  private history: LifeActionKind[] = [];
  private lastAt: Partial<Record<LifeActionKind, number>> = {};
  private nextEnergy = 0; private energyTw = new Tween(0.6);
  private earStart = { L: -1, R: -1 }; private earDir = { L: 1, R: 1 };
  private pawStart = { L: -1, R: -1 };
  private breathPhase = 0; private breathPeriod = 0; private breathAmp = 1; private breathDeepUntil = 0;
  private lastNow = 0;
  private prevInterval: Record<string, number> = {};

  constructor(public cfg: LifeConfig, seed?: number) {
    this.rng = makeRng(seed ?? cfg.seed ?? undefined);
    this.blinkShape = cfg.blink;
  }

  /** 区间内随机；和上一次同类间隔太接近（< 区间宽度 8%）就重抽一次，避免节奏规律。 */
  private pick(name: string, r: [number, number], scale = 1) {
    const span = r[1] - r[0];
    let v = r[0] + this.rng() * span;
    const prev = this.prevInterval[name];
    if (prev !== undefined && Math.abs(v - prev) < span * 0.08) v = r[0] + this.rng() * span;
    this.prevInterval[name] = v;
    return v * scale;
  }
  private r(lo: number, hi: number) { return lo + this.rng() * (hi - lo); }
  private sign() { return this.rng() < 0.5 ? -1 : 1; }

  reset(now: number) {
    const c = this.cfg;
    this.nextBlink = now + this.pick('blink', c.blink.interval_ms);
    this.nextSaccade = now + this.pick('saccade', c.gaze.saccade_interval_ms);
    this.nextMicro = now + this.pick('micro', c.gaze.micro_interval_ms);
    this.nextDrift = now + this.pick('drift', c.head.drift_interval_ms);
    this.nextSecondary = now + this.pick('secondary', c.secondary.interval_ms);
    this.nextEnergy = now + this.pick('energy', c.energy.change_ms);
    this.breathPeriod = c.breath.period_ms;
    this.lastNow = now;
  }

  private log(t: number, kind: string, label = ACTION_CN[kind] ?? kind) {
    const e = { t, kind, label };
    this.events.unshift(e);
    if (this.events.length > 60) this.events.pop();
    this.onEvent(e);
  }

  blinkNow(now: number, shape: BlinkShape = this.cfg.blink) {
    this.blinkStart = now;
    this.blinkShape = shape;
    this.lastBlinkAt = now;
  }

  /** 在换气处安排一次短眨眼，避免与刚发生的自然眨眼重叠。 */
  blinkAtPause(now:number) {
    const c=this.cfg.blink;
    if (!this.enabled.blink || this.blinkStart >= 0 || now-this.lastBlinkAt < c.min_gap_ms) return;
    this.blinkNow(now,{close_ms:72,hold_ms:28,open_ms:132});
    this.nextBlink=now+this.pick('blink',c.interval_ms);
    this.log(now,'blink','说话停顿时眨眼');
  }

  twitchEar(side: 'L' | 'R', now: number) { this.earStart[side] = now; this.earDir[side] = this.sign(); }

  get activeSecondary() { return this.active.filter((a) => a.end > this.lastNow).length; }

  // —— 次要动作排队器
  private chooseSecondary(now: number): LifeActionKind | null {
    const acts = this.cfg.secondary.actions;
    const cands: [LifeActionKind, number][] = [];
    for (const k of Object.keys(acts) as LifeActionKind[]) {
      const a = acts[k];
      if (!this.enabled[GATE[k]] || k === this.lastKind) continue;
      if (now - (this.lastAt[k] ?? -1e9) < a.cooldown_ms) continue;
      if (this.active.some((x) => x.end > now && (x.kind === k || CHANNELS[x.kind].some((ch) => CHANNELS[k].includes(ch))))) continue;
      if (k === 'slow_blink' && this.blinkStart >= 0) continue;
      const aff = a.energy === 'high' ? this.energy : a.energy === 'low' ? 1 - this.energy : 0.5;
      // 避免同样的动作组合：最近 12 次里出现过“上一个 → k”的降权；最近约 5 分钟里出现过“上上个 → 上一个 → k”的大幅降权
      const h = this.history, n = h.length;
      const bi = h.slice(-12).some((x, i, arr) => i > 0 && arr[i - 1] === this.lastKind && x === k);
      const tri = n >= 2 && h.some((x, i) => i >= 2 && x === k && h[i - 1] === h[n - 1] && h[i - 2] === h[n - 2]);
      cands.push([k, a.weight * (0.25 + aff * 1.5) * (bi ? 0.3 : 1) * (tri ? 0.03 : 1)]);
    }
    const sum = cands.reduce((s, [, w]) => s + w, 0);
    if (!sum) return null;
    let x = this.rng() * sum;
    for (const [k, w] of cands) if ((x -= w) <= 0) return k;
    return cands[cands.length - 1][0];
  }

  private startSecondary(kind: LifeActionKind, now: number) {
    const c = this.cfg;
    let dur = 0;
    const later = (dt: number, fn: (t: number) => void) => this.timers.push({ at: now + dt, fn });
    switch (kind) {
      case 'ear_twitch': this.twitchEar(this.rng() < 0.5 ? 'L' : 'R', now); dur = c.ears.twitch_ms * 2; break;
      case 'paw_fidget': this.pawStart[this.rng() < 0.5 ? 'L' : 'R'] = now; dur = c.paws.fidget_ms * 2; break;
      case 'head_tilt': {
        const hold = this.pick('tilt', c.head.tilt_hold_ms);
        this.ht.set(this.sign() * c.head.tilt_deg * this.r(0.6, 1), now, 600);
        later(600 + hold, (t) => this.ht.set(0, t, 600));
        dur = hold + 1200; break;
      }
      case 'look_around': {
        const s = this.sign(), h1 = this.r(600, 1000), h2 = this.r(600, 1000), X = c.gaze.range_px.x;
        this.gazeBusyUntil = now + 150 + h1 + 150 + h2 + 300;
        this.gx.set(0, now, 150, 'easeOutCubic'); this.gy.set(0, now, 150, 'easeOutCubic');
        this.bgx.set(s * X, now, 150, 'easeOutCubic'); this.bhx.set(s * 1, now, 600);
        later(150 + h1, (t) => { this.bgx.set(-s * X, t, 180, 'easeOutCubic'); this.bhx.set(-s * 1, t, 600); });
        later(150 + h1 + 150 + h2, (t) => { this.bgx.set(0, t, 200, 'easeOutCubic'); this.bhx.set(0, t, 600); });
        dur = 150 + h1 + 150 + h2 + 600; break;
      }
      case 'curious_tilt': {
        const s = this.sign(), hold = this.r(1200, 2000);
        this.ht.set(s * c.head.tilt_deg, now, 500);
        this.gy.set(0, now, 200, 'easeOutCubic');
        this.bgy.set(-c.gaze.range_px.y * 0.8, now, 200, 'easeOutCubic');
        this.gazeBusyUntil = now + 500 + hold;
        this.twitchEar(s < 0 ? 'L' : 'R', now + 150);
        later(500 + hold, (t) => { this.ht.set(0, t, 600); this.bgy.set(0, t, 300); });
        dur = 500 + hold + 600; break;
      }
      case 'listen': {
        const first = this.rng() < 0.5 ? 'L' : 'R';
        this.twitchEar(first, now);
        later(350, (t) => this.twitchEar(first === 'L' ? 'R' : 'L', t));
        dur = 350 + c.ears.twitch_ms * 2; break;
      }
      case 'slow_blink': {
        const sh = c.blink.slow;
        this.blinkNow(now, sh);
        this.pendingDouble = false;
        this.nextBlink = Math.max(this.nextBlink, now + sh.close_ms + sh.hold_ms + sh.open_ms + c.blink.min_gap_ms);
        this.bhy.set(0.8, now, sh.close_ms + 100);
        later(sh.close_ms + sh.hold_ms, (t) => this.bhy.set(0, t, sh.open_ms + 200));
        dur = sh.close_ms + sh.hold_ms + sh.open_ms; break;
      }
      case 'knead': {
        const first = this.rng() < 0.5 ? 'L' : 'R', other = first === 'L' ? 'R' : 'L';
        this.pawStart[first] = now;
        later(450, (t) => (this.pawStart[other] = t));
        later(900, (t) => (this.pawStart[first] = t));
        dur = 900 + c.paws.fidget_ms * 2; break;
      }
      case 'settle': {
        const hold = this.breathPeriod * 2;
        this.bhy.set(1.5, now, 1200);
        this.breathDeepUntil = now + 1200 + hold;
        later(1200 + hold, (t) => this.bhy.set(0, t, 1500));
        this.energyTw.set(Math.max(this.cfg.energy.range[0], this.energy - 0.15), now, 3000);
        dur = 1200 + hold + 1500; break;
      }
    }
    this.active.push({ kind, end: now + dur });
    this.lastKind = kind;
    this.history.push(kind);
    if (this.history.length > 80) this.history.shift();
    this.lastAt[kind] = now;
    this.log(now, kind);
  }

  update(now: number, mask: LifeMask) {
    const c = this.cfg, o = this.out, en = this.enabled;
    const dt = Math.max(0, now - this.lastNow);
    this.lastNow = now;
    this.runTimers(now);
    this.active = this.active.filter((a) => a.end > now);

    // 精神度：缓慢随机游走
    if (now >= this.nextEnergy) {
      this.energyTw.set(this.r(c.energy.range[0], c.energy.range[1]), now, c.energy.blend_ms);
      this.nextEnergy = now + this.pick('energy', c.energy.change_ms);
      this.log(now, 'energy', `精神度 → ${this.energyTw.to.toFixed(2)}`);
    }
    this.energy = this.energyTw.update(now);
    const E = this.energy;

    // 眨眼：close(easeInQuad) → hold → open(easeOutCubic)；最短间隔 min_gap_ms
    if (en.blink && !mask.noBlink && now >= this.nextBlink && this.blinkStart < 0) {
      if (now - this.lastBlinkAt >= c.blink.min_gap_ms) {
        this.pendingDouble = this.rng() < c.blink.double_blink_chance;
        this.blinkNow(now);
        this.log(now, this.pendingDouble ? 'double_blink' : 'blink');
      }
      this.nextBlink = now + this.pick('blink', c.blink.interval_ms);
    }
    o.blink = 0;
    if (this.blinkStart >= 0) {
      const t = now - this.blinkStart, b = this.blinkShape;
      if (t < 0) o.blink = 0;
      else if (t < b.close_ms) o.blink = ease('easeInQuad', t / b.close_ms);
      else if (t < b.close_ms + b.hold_ms) o.blink = 1;
      else if (t < b.close_ms + b.hold_ms + b.open_ms) o.blink = 1 - ease('easeOutCubic', (t - b.close_ms - b.hold_ms) / b.open_ms);
      else {
        this.blinkStart = -1;
        if (this.pendingDouble) { this.pendingDouble = false; this.blinkShape = c.blink; this.blinkStart = now + 60; this.lastBlinkAt = now + 60; }
      }
      if (mask.noBlink) { this.blinkFade = { v: o.blink, t0: now, dur: b.open_ms }; this.blinkStart = -1; this.pendingDouble = false; }
    }
    if (this.blinkFade) {
      const f = this.blinkFade, u = (now - f.t0) / f.dur;
      if (u >= 1) this.blinkFade = null;
      else o.blink = Math.max(o.blink, f.v * (1 - ease('easeOutCubic', u)));
    }

    // 视线：扫视 + 注视期间的微动。精神好时扫得更勤、更远。大幅扫视后有一定几率顺带眨眼（真实的猫和人都这样）。
    const gazeOn = en.gaze && !mask.noGaze;
    if (gazeOn && now >= this.nextSaccade && now >= this.gazeBusyUntil) {
      const back = this.rng() < c.gaze.return_to_center_chance;
      const amp = lerp(0.55, 1.1, E);
      const tx = back ? 0 : this.r(-1, 1) * c.gaze.range_px.x * amp, ty = back ? 0 : this.r(-1, 1) * c.gaze.range_px.y * amp;
      const jump = Math.hypot(tx - this.gx.to, ty - this.gy.to);
      this.gx.set(tx, now, c.gaze.saccade_ms, 'easeOutCubic');
      this.gy.set(ty, now, c.gaze.saccade_ms, 'easeOutCubic');
      this.nextSaccade = now + this.pick('saccade', c.gaze.saccade_interval_ms, lerp(1.5, 0.75, E));
      if (jump > c.gaze.range_px.x * 0.9 && en.blink && !mask.noBlink && this.blinkStart < 0 && now - this.lastBlinkAt >= c.blink.min_gap_ms && this.rng() < c.blink.after_saccade_chance) {
        this.blinkNow(now + 40);
        this.log(now, 'blink', '扫视后顺带眨眼');
      }
    }
    if (gazeOn && now >= this.nextMicro) {
      this.mx.set(this.r(-1, 1) * c.gaze.micro_px, now, 60);
      this.my.set(this.r(-1, 1) * c.gaze.micro_px, now, 60);
      this.nextMicro = now + this.pick('micro', c.gaze.micro_interval_ms);
    }
    if (!gazeOn) {
      for (const tw of [this.gx, this.gy, this.mx, this.my, this.bgx, this.bgy]) if (tw.to !== 0) tw.set(0, now, 250);
    }
    o.gx = this.gx.update(now) + this.mx.update(now) + this.bgx.update(now);
    o.gy = this.gy.update(now) + this.my.update(now) + this.bgy.update(now);
    if (now < this.tiltGaze.until) { o.gx += this.tiltGaze.x; o.gy += this.tiltGaze.y; }
    o.gx = clamp(o.gx, -5, 5); o.gy = clamp(o.gy, -4, 4); // rig.json 的视线范围

    // 头部漂移：幅度随精神度变化
    if (en.head && now >= this.nextDrift) {
      const d = this.pick('driftDur', c.head.drift_ms), amp = lerp(0.6, 1, E);
      this.hx.set(this.r(-1, 1) * c.head.range_px.x * amp, now, d);
      this.hy.set(this.r(-1, 1) * c.head.range_px.y * amp, now, d);
      this.nextDrift = now + this.pick('drift', c.head.drift_interval_ms);
    }
    if (!en.head) for (const tw of [this.hx, this.hy, this.ht, this.bhx, this.bhy]) if (tw.to !== 0) tw.set(0, now, 600);

    // 次要动作排队
    if (!mask.noSecondary && now >= this.nextSecondary) {
      if (this.active.length < c.max_concurrent_secondary) {
        const k = this.chooseSecondary(now);
        if (k) this.startSecondary(k, now);
        this.nextSecondary = now + this.pick('secondary', c.secondary.interval_ms, lerp(1.3, 0.8, E));
      } else this.nextSecondary = now + 500; // 名额满了，稍后再试
    }

    o.htx = this.hx.update(now) + this.bhx.update(now);
    o.hty = this.hy.update(now) + this.bhy.update(now);
    o.htilt = this.ht.update(now);

    // 呼吸：每一口气的周期和深浅都有小幅随机；“放松下沉”时更深。情绪可改周期/幅度（睡觉更慢更深）。
    if (en.breath) {
      const period = this.breathPeriod * (mask.breathPeriodScale ?? 1);
      const p = this.breathPhase + dt / period;
      if (p >= 1) {
        const j = c.breath.jitter;
        this.breathPeriod = c.breath.period_ms * this.r(1 - j, 1 + j);
        this.breathAmp = this.r(1 - j, 1 + j) * (now < this.breathDeepUntil ? 1.35 : 1);
      }
      this.breathPhase = p % 1;
      const amp = c.breath.amplitude_pct * this.breathAmp * (mask.breathAmpScale ?? 1);
      o.breath = amp * (0.5 - 0.5 * Math.cos(this.breathPhase * Math.PI * 2));
    } else o.breath = lerp(o.breath, 0, 0.2);

    o.earL = this.earPulse('L', now);
    o.earR = this.earPulse('R', now);
    [o.pawL, o.pawKneadL] = this.pawPulse('L', now);
    [o.pawR, o.pawKneadR] = this.pawPulse('R', now);

    // 腮红、心灯、胡须：两个周期比为黄金比的正弦相加，永远不会精确重复
    const wave = (period: number) => 0.7 * Math.sin((now / period) * Math.PI * 2) + 0.3 * Math.sin((now / (period * 1.618)) * Math.PI * 2 + 1.3);
    o.cheek = en.cheeks ? c.cheeks.amplitude * wave(c.cheeks.period_ms) : 0;
    o.heart = en.heart ? lerp(c.heart.min, c.heart.max, 0.5 + 0.5 * wave(c.heart.period_ms)) : 1;
    o.whisker = en.whiskers ? c.whiskers.amplitude_deg * wave(c.whiskers.period_ms) : 0;
  }

  private earPulse(side: 'L' | 'R', now: number) {
    const s = this.earStart[side];
    if (s < 0 || now < s) return 0;
    const t = (now - s) / this.cfg.ears.twitch_ms;
    if (t >= 2) { this.earStart[side] = -1; return 0; }
    const k = t < 1 ? ease('easeOutBack', t) : 1 - ease('easeInOutSine', t - 1);
    return k * this.cfg.ears.twitch_deg * this.earDir[side];
  }

  private pawPulse(side: 'L' | 'R', now: number): [number, number] {
    const s = this.pawStart[side];
    if (s < 0 || now < s) return [0, 0];
    const t = (now - s) / this.cfg.paws.fidget_ms;
    if (t >= 2) { this.pawStart[side] = -1; return [0, 0]; }
    const k = t < 1 ? ease('easeOutCubic', t) : 1 - ease('easeInOutSine', t - 1);
    return [-k * this.cfg.paws.fidget_px, t < 0.66 ? 1 : t < 1.33 ? 2 : 1];
  }

  // 简单的仿真定时器（跟随仿真时钟，慢放时也正确）
  timers: { at: number; fn: (now: number) => void }[] = [];
  private runTimers(now: number) {
    const due = this.timers.filter((t) => t.at <= now);
    this.timers = this.timers.filter((t) => t.at > now);
    due.forEach((t) => t.fn(now));
  }
}
