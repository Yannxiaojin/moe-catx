// 情绪控制器：每种情绪 = 进入(enter) → 高峰保持(core) → 循环(loop) → 退出(exit)。
// 数值通道做补间；字符串通道（眼皮形状、眉形、口型、特效）在过渡进行到 40% 时切换。
// 优先级：当前情绪不可打断且新情绪优先级更低时，新请求被拒绝。
import { ease, lerp } from './easing';
import { FACE_CHANNELS, faceTargets } from './face';
import { CHARGE_PERIOD } from './charging';
import type { LifeMask } from './life';
import type { EmotionDef, EmotionsFile, Pose } from './types';

export type Phase = 'idle' | 'enter' | 'core' | 'loop' | 'exit';

const NUM_CHANNELS = ['head.tx', 'head.ty', 'head.tilt', 'ear.l', 'ear.r', 'ear.droop', 'eye.pupil', 'eye.gx', 'eye.gy', 'cheek', 'paw.raise', 'heart', 'body.sink'];
// 五官数值（眼皮高低/倾斜、眉毛、眼睛特效）由字符串通道换算而来，同样补间，所以换表情时五官是慢慢变过去的
const STR_CHANNELS = ['lid.l', 'lid.r', 'brow.l', 'brow.r', 'mouth', 'fx'];
const STR_SWITCH_AT = 0.4;

export class EmotionController {
  current: EmotionDef | null = null;
  phase: Phase = 'idle';
  phaseStart = 0;
  /** 勾选后，有循环动作的情绪在高峰后一直循环，不自动退出（用于预览循环）。 */
  holdLoop = false;
  num: Record<string, number> = {};
  str: Record<string, string> = {};
  log: (msg: string) => void = () => {};

  private from: Record<string, number> = {};
  private to: Record<string, number> = {};
  private strTo: Record<string, string> = {};
  private transDur = 1;
  private easing = 'easeOutCubic';
  /** 循环小动作的时间起点（进入高峰时定下，高峰转循环时不重置，所以不会跳）；loopOn：本情绪已经到过高峰。 */
  private loopT0 = 0;
  private loopOn = false;
  /** 被别的情绪打断时，上一个情绪的循环小动作在新情绪的进入时间里慢慢收回，不一下子弹回去。 */
  private carry: { off: Record<string, number>; t0: number; dur: number } | null = null;

  constructor(public data: EmotionsFile) {
    this.applyPose(data.neutral, true);
  }

  get list() { return this.data.emotions; }

  phaseProgress(now: number) {
    const d = this.phaseDuration();
    return d > 0 ? Math.min(1, (now - this.phaseStart) / d) : 0;
  }

  private phaseDuration() {
    const e = this.current;
    if (this.phase === 'exit') return this.transDur;
    if (!e) return 0;
    if (this.phase === 'enter') return e.enter_ms;
    if (this.phase === 'core') return e.core_ms;
    return 0;
  }

  private fullPose(p: Pose): Pose {
    return { ...this.data.neutral, ...p };
  }

  private applyPose(p: Pose, instant = false) {
    for (const k of NUM_CHANNELS) {
      const v = Number(p[k] ?? this.data.neutral[k] ?? 0);
      this.to[k] = v;
      if (instant) this.num[k] = this.from[k] = v;
    }
    const ft = faceTargets({ ...this.data.neutral, ...p });
    for (const k of FACE_CHANNELS) {
      this.to[k] = ft[k];
      if (instant) this.num[k] = this.from[k] = ft[k];
    }
    for (const k of STR_CHANNELS) {
      const v = String(p[k] ?? this.data.neutral[k] ?? '');
      this.strTo[k] = v;
      if (instant) this.str[k] = v;
    }
  }

  private startTransition(p: Pose, dur: number, easing: string, now: number) {
    this.from = { ...this.num };
    this.applyPose(this.fullPose(p));
    this.transDur = Math.max(1, dur);
    this.easing = easing;
    this.phaseStart = now;
  }

  play(id: string, now: number, force = false): boolean {
    const e = this.data.emotions.find((x) => x.id === id);
    if (!e) return false;
    const cur = this.current;
    if (!force && cur && this.phase !== 'exit' && this.phase !== 'idle' && !cur.interruptible && e.priority < cur.priority) {
      this.log(`拒绝 ${e.name}：当前 ${cur.name} 不可打断且优先级更高`);
      return false;
    }
    const off = this.loopOffsets(now);
    this.carry = Object.keys(off).length ? { off, t0: now, dur: Math.max(1, e.enter_ms) } : null;
    this.current = e;
    this.phase = 'enter';
    this.loopOn = false;
    this.startTransition(e.pose, e.enter_ms, 'easeOutCubic', now);
    return true;
  }

  /** 说话接管前，清除之前的情绪锁；从当前眉眼平滑过渡到对话基准。 */
  releaseForSpeech(now:number, duration:number) {
    this.current = null;
    this.carry = null;
    this.loopOn = false;
    this.phase = 'exit';
    this.startTransition(this.data.neutral, duration, 'easeInOutSine', now);
    Object.assign(this.str, this.strTo);
  }

  stop(now: number) {
    if (!this.current || this.phase === 'idle' || this.phase === 'exit') return;
    this.phase = 'exit';
    this.startTransition(this.data.neutral, this.current.exit_ms, 'easeInOutSine', now);
  }

  update(now: number) {
    const e = this.current;
    // 1) 推进阶段
    if (e && this.phase === 'enter' && now - this.phaseStart >= e.enter_ms) {
      this.phase = e.core_ms > 0 ? 'core' : 'loop';
      this.phaseStart = now;
      this.loopT0 = now;
      this.loopOn = true;
    }
    if (e && this.phase === 'core' && now - this.phaseStart >= e.core_ms) {
      if (this.holdLoop && e.loop !== 'none') { this.phase = 'loop'; this.phaseStart = now; }
      else this.stop(now);
    }
    // 循环中途取消「高峰后保持循环」：结束循环（只管有高峰时长的情绪；睡觉、聆听本来就一直循环，等事件结束）
    if (e && this.phase === 'loop' && e.core_ms > 0 && !this.holdLoop) this.stop(now);
    if (this.phase === 'exit' && now - this.phaseStart >= this.transDur) {
      this.phase = 'idle';
      this.current = null;
    }
    // 2) 补间（enter / exit 时）
    const inTrans = this.phase === 'enter' || this.phase === 'exit';
    const t = inTrans ? Math.min(1, (now - this.phaseStart) / this.transDur) : 1;
    const k = ease(this.easing, t);
    for (const c of NUM_CHANNELS) this.num[c] = lerp(this.from[c] ?? this.to[c], this.to[c], k);
    for (const c of FACE_CHANNELS) this.num[c] = lerp(this.from[c] ?? this.to[c], this.to[c], k);
    if (t >= STR_SWITCH_AT) Object.assign(this.str, this.strTo);
    // HAPPY：先圆眼（睁开）再在高峰变月牙眼 —— 进入阶段保持睁眼
    if (e?.id === 'EMO_01_HAPPY' && this.phase === 'enter') { this.str['lid.l'] = 'open'; this.str['lid.r'] = 'open'; }
  }

  /** 当前情绪的整体权重：进入时 0→1，高峰/循环 1，退出 1→0。 */
  weight(now: number) {
    if (!this.current) return 0;
    const t = Math.min(1, (now - this.phaseStart) / Math.max(1, this.phaseDuration()));
    if (this.phase === 'enter') return ease('easeOutCubic', t);
    if (this.phase === 'exit') return 1 - ease('easeInOutSine', t);
    return this.phase === 'idle' ? 0 : 1;
  }

  /** 循环调制：在高峰/循环阶段叠加的小动作，退出时跟着情绪一起慢慢收回。返回数值偏移。 */
  loopOffsets(now: number): Record<string, number> {
    const e = this.current, out: Record<string, number> = {};
    if (e && this.loopOn && (this.phase === 'core' || this.phase === 'loop' || this.phase === 'exit')) {
      const amp = this.phase === 'exit' ? 1 - ease('easeInOutSine', Math.min(1, (now - this.phaseStart) / this.transDur)) : 1;
      for (const [k, v] of Object.entries(this.loopRaw(e.loop, now - this.loopT0))) out[k] = v * amp;
    }
    if (this.carry) {
      const k = 1 - ease('easeOutCubic', Math.min(1, (now - this.carry.t0) / this.carry.dur));
      if (k <= 0) this.carry = null;
      else for (const [c, v] of Object.entries(this.carry.off)) out[c] = (out[c] ?? 0) + v * k;
    }
    return out;
  }

  private loopRaw(loop: string, t: number): Record<string, number> {
    const s = (p: number) => Math.sin((t / p) * Math.PI * 2);
    switch (loop) {
      case 'bounce': return { 'head.ty': -2 * Math.abs(s(800)) };
      case 'heartbeat': { const b = t % 1000; return { heart: b < 140 ? 0.25 : b > 260 && b < 400 ? 0.18 : 0, 'head.ty': b < 140 ? -0.8 : 0 }; }
      case 'sparkle': return { 'eye.pupil': 1.5 * s(600) };
      case 'sway': return { 'head.tx': 2 * s(1800), 'head.tilt': 1.2 * s(1800) };
      case 'sniff': return { 'head.ty': t % 1600 < 160 ? -1.2 : 0 };
      case 'shiver': return { 'head.tx': 0.8 * s(90) };
      case 'stare': return {};
      case 'nod': { const p = (t % 3200) / 3200; return { 'head.ty': p < 0.5 ? 3 * ease('easeInQuad', p * 2) : 3 * (1 - ease('easeOutBack', (p - 0.5) * 2)) }; }
      case 'slow_breath': return {};
      case 'listen_pulse': return { 'ear.l': 1.5 * s(1400), 'ear.r': -1.5 * s(1400), 'eye.pupil': 0.8 * s(1400) };
      case 'cry': return { 'head.ty': t % 1300 < 200 ? -1 : 0 };
      case 'charging': {
        const wave = Math.sin(Math.PI * t / CHARGE_PERIOD) ** 2;
        return { 'brow.l.dy': -2.6 * wave, 'brow.r.dy': -2.6 * wave, cheek: 0.07 * wave };
      }
      // 眩晕：两颗螺旋眼珠一起慢慢绕小圈，圈的大小在 0.6 秒里从 0 长上来，不跳
      case 'dizzy': { const k = Math.min(1, t / 600), ph = (t / 1700) * Math.PI * 2; return { 'eye.gx': 2 * k * Math.sin(ph), 'eye.gy': 1.2 * k * Math.cos(ph) }; }
      default: return {};
    }
  }

  /** 情绪对生命动作的限制。 */
  lifeMask(): LifeMask {
    const m: LifeMask = {};
    const lids = [this.str['lid.l'], this.str['lid.r']];
    if (lids.some((l) => ['closed', 'crescent_smile', 'wink_arc'].includes(l))) m.noBlink = true;
    const id = this.current?.id;
    if (id === 'EMO_10_SLEEP') Object.assign(m, { noBlink: true, noGaze: true, noSecondary: true, breathPeriodScale: 1.5, breathAmpScale: 1.6 });
    if (id === 'EMO_08_CONFUSED' && this.phase !== 'exit') m.noGaze = true;
    if (id === 'EMO_11_LISTENING') m.noGaze = true;
    if (id === 'EMO_14_DIZZY') m.noGaze = true;
    if (id === 'EMO_15_CHARGING') Object.assign(m, { noGaze: true, noSecondary: true });
    if (id === 'EMO_09_SLEEPY') m.breathPeriodScale = 1.25;
    return m;
  }
}
