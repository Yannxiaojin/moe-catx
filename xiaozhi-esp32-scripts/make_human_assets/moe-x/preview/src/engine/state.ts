// Avatar：把情绪、生命动作、口型、事件特效合成为每帧的最终状态（AvatarState），渲染器只读这个状态。
// 仿真时钟 simNow 支持慢放（0.25× / 0.5× / 1×），用来逐段检查过渡；音频口型始终按真实时间。
import { EmotionController } from './emotions';
import { clamp } from './easing';
import { LifeEngine } from './life';
import { LipSync } from './lipsync';
import { SpeakingMotion } from './dialogue';
import type { AvatarState, EmotionsFile, EventName, EventRule, LifeConfig } from './types';

export interface LogEntry { t: number; name: string; result: string }

export class Avatar {
  emotions: EmotionController;
  life: LifeEngine;
  lip = new LipSync();
  private speechMotion = new SpeakingMotion();
  private pauseBlink = false;
  get speaking() { return this.lip.out.active; }
  get charging() {
    return this.emotions.current?.id === 'EMO_15_CHARGING' && this.emotions.phase !== 'exit';
  }
  get caption() {
    const { scene, elapsed } = this.lip;
    if (!scene) return '';
    let text=scene.phrases[0].text;
    for (const p of scene.phrases) if (elapsed >= p.start-.09) text=p.text;
    return text;
  }
  get voicePhase() {
    const { scene, elapsed } = this.lip;
    if (!this.speaking) return '';
    if (!scene) return '播放中';
    if (elapsed < scene.phrases[0].start) return '准备开口';
    if (elapsed >= scene.phrases[scene.phrases.length-1].end) return '收尾';
    return scene.phrases.some(p=>elapsed >= p.start && elapsed<p.end) ? '说话中' : '停顿';
  }
  state: AvatarState = { num: {}, str: {}, layers: [] };
  simNow = 0;
  speed = 1;
  log: LogEntry[] = [];
  onLog: () => void = () => {};
  private fxOverride = { fx: 'none', until: 0, start: 0 };
  private fxStart = 0;
  private chargeStart = 0;
  private lastFx = 'none';
  constructor(emo: EmotionsFile, lifeCfg: LifeConfig, public events: Record<string, EventRule>) {
    this.emotions = new EmotionController(emo);
    this.life = new LifeEngine(lifeCfg);
    this.emotions.log = (m) => this.addLog('情绪', m);
    this.lip.onStart = () => {
      this.emotions.releaseForSpeech(this.simNow, 180*this.speed);
      this.pauseBlink = false;
      this.fire('AUDIO_PLAYBACK_START');
    };
    this.lip.onEnd = () => this.fire('AUDIO_PLAYBACK_END');
    this.life.reset(0);
  }

  addLog(name: string, result: string) {
    this.log.unshift({ t: this.simNow, name, result });
    if (this.log.length > 40) this.log.pop();
    this.onLog();
  }

  playEmotion(id: string) {
    const ok = this.emotions.play(id, this.simNow);
    if (ok && this.lip.scene) this.lip.stop();
    const e = this.emotions.list.find((x) => x.id === id);
    if (ok) this.addLog('情绪', `播放 ${e?.name ?? id}`);
    return ok;
  }

  /** 触发事件：按 events.json 的映射执行。tilt 参数只对 TILT 有效（-1..1）。 */
  fire(name: EventName, tilt = { x: 0, y: 0 }) {
    const rule = this.events[name];
    if (!rule) { this.addLog(name, '没有映射'); return; }
    if (name === 'CHARGING' && this.charging) return;
    const now = this.simNow, done: string[] = [];
    if (rule.emotion) {
      if (this.emotions.play(rule.emotion, now, !!rule.force)) {
        if (this.lip.scene) this.lip.stop();
        done.push(`情绪 ${this.emotions.current?.name}`);
      } else done.push('情绪被拒绝');
    }
    switch (rule.action) {
      case 'finish_charging':
        if (this.charging) { this.emotions.stop(now); done.push('结束充电'); }
        break;
      case 'speak':
        if (this.speaking) done.push('继续当前语音');
        else { this.lip.speak(); done.push('开始说话'); }
        break;
      case 'finish_speaking':
        if (this.lip.scene) { this.lip.stop(); done.push('结束说话'); }
        else done.push('没有正在进行的对白');
        break;
      case 'ear_twitch_l': this.life.twitchEar('L', now); done.push('左耳抖动'); break;
      case 'ear_twitch_r': this.life.twitchEar('R', now); done.push('右耳抖动'); break;
      case 'gaze_follow_tilt':
        this.life.tiltGaze = { x: clamp(tilt.x, -1, 1) * 4, y: clamp(tilt.y, -1, 1) * 3, until: now + 1500 };
        done.push(`视线跟随倾斜 (${tilt.x.toFixed(1)}, ${tilt.y.toFixed(1)})`);
        break;
      case 'lipsync_on': done.push(`口型同步接管嘴巴${this.lip.text ? `：${this.lip.text}` : ''}`); break;
      case 'lipsync_off': done.push('100ms 内闭嘴'); break;
    }
    if (rule.fx) { this.fxOverride = { fx: rule.fx, until: now + 2000, start: now }; done.push(`特效 ${rule.fx}`); }
    if (rule.blink) { this.life.blinkNow(now); done.push('眨眼'); }
    this.addLog(name, done.join('，') || '（无动作）');
  }

  update(wallDt: number, wallNow: number) {
    this.simNow += wallDt * this.speed;
    const now = this.simNow;
    const emo = this.emotions;
    emo.update(now);
    this.lip.update(wallDt, wallNow);
    const mask=emo.lifeMask();
    if (this.speaking) mask.noSecondary=true;
    const firstPause=this.lip.scene?.phrases[0].end;
    if (firstPause !== undefined && !this.pauseBlink && this.lip.elapsed>=firstPause) {
      this.pauseBlink=true;
      if (this.lip.elapsed-firstPause < .10 && this.speed===1) this.life.blinkAtPause(now);
    }
    this.life.update(now,mask);

    const L = this.life.out, loop = emo.loopOffsets(now);
    const n = { ...emo.num };
    for (const [k, v] of Object.entries(loop)) n[k] = (n[k] ?? 0) + v;
    const s = { ...emo.str };

    n['head.tx'] += L.htx;
    n['head.ty'] += L.hty;
    n['head.tilt'] += L.htilt;
    n['ear.l'] += L.earL;
    n['ear.r'] += L.earR;
    n['eye.gx'] += L.gx;
    n['eye.gy'] += L.gy;
    n['cheek'] += L.cheek;
    n['heart'] *= L.heart;
    n.blink = L.blink;
    n.breath = L.breath;
    n.whisker = L.whisker;
    n['paw.lift.l'] = L.pawL;
    n['paw.lift.r'] = L.pawR;
    n['paw.knead.l'] = L.pawKneadL;
    n['paw.knead.r'] = L.pawKneadR;
    this.speechMotion.apply(n, this.speaking, this.lip.scene, this.lip.elapsed, this.lip.out.level, wallDt);
    s.voice = this.speaking ? 'speaking' : 'idle';

    // 范围限制（与 rig.json motion 一致）
    n['head.tx'] = clamp(n['head.tx'], -4, 4);
    n['head.ty'] = clamp(n['head.ty'], -3, 4);
    n['head.tilt'] = clamp(n['head.tilt'], -3, 3);
    n['eye.gx'] = clamp(n['eye.gx'], -5, 5);
    n['eye.gy'] = clamp(n['eye.gy'], -4, 4);
    n['eye.pupil'] = clamp(n['eye.pupil'], 30, 42);
    n['ear.l'] = clamp(n['ear.l'], -8, 8);
    n['ear.r'] = clamp(n['ear.r'], -8, 8);
    n['cheek'] = clamp(n['cheek'], 0.6, 1.4);
    n['heart'] = clamp(n['heart'], 0.3, 1.3);

    // 事件特效（如 SHAKE 的晕圈）覆盖 2 秒
    if (now < this.fxOverride.until) s.fx = this.fxOverride.fx;
    if (s.fx !== this.lastFx) { this.fxStart = now; this.lastFx = s.fx; }
    n['fx.t'] = now - this.fxStart;
    // 充电开始和退出时都沿用同一时钟，避免淡出过程中跳回第一格。
    if (!n['fx.charging']) this.chargeStart = now;
    n['charging.t'] = now - this.chargeStart;

    // 口型同步接管嘴巴
    n.lip = this.speaking || (!emo.current && this.lip.driving(wallNow)) ? 1 : 0;
    if (n.lip) s.mouth = this.lip.out.viseme;

    n.t = now;
    this.state = { num: n, str: s, layers: [] };
  }
}
