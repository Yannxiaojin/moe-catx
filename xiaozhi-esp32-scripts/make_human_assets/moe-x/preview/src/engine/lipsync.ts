// 口型同步：嘴型用 yann「说话系列表情」里的 12 张（talk_01..talk_12，见 speech.ts）。
// 模拟说话（speech.ts 合成的句子）自带每个时刻的嘴型，按音频时钟取，嘴型比声音早 40ms（看起来更同步）；STEP08 的 TTS 音素时间戳也走这条路。
// 播放导入的音频文件时没有时间戳，就分析“猫自己正在播放的声音”（不是麦克风）：能量包络（起 30ms / 落 80ms）定张嘴大小，
// 过零率找擦音（s/sh → 露牙扁嘴），频谱重心找圆唇元音（低沉 → O 型），最短保持 60ms 防抖。
// 播放结束后 100ms 内回到闭嘴。
import { makeSpeech, type VisemeKey } from './speech';
import { dialogueAudio, scenes, type Scene } from './dialogue';

export interface LipSyncOut {
  active: boolean;
  viseme: string;
  level: number; // 0..1 包络
  zcr: number;
  centroid: number; // 频谱重心 Hz
}

export class LipSync {
  ctx: AudioContext | null = null;
  analyser: AnalyserNode | null = null;
  gain: GainNode | null = null;
  src: AudioBufferSourceNode | null = null;
  out: LipSyncOut = { active: false, viseme: 'rest_smile', level: 0, zcr: 0, centroid: 0 };
  muted = false;
  onStart: () => void = () => {};
  onEnd: () => void = () => {};

  private env = 0;
  private buf = new Float32Array(1024);
  private spec = new Float32Array(512);
  /** 判定阈值，可在控制台 paopao.avatar.lip.th 调。 */
  th = { silent: 0.1, fricZcr: 0.2, roundCentroid: 300, roundLevel: 0.3, open: 0.3, wide: 0.6 };
  private lastSwitch = 0;
  private endedAt = -1;
  /** 模拟说话的嘴型时间表和开始播放时的音频时钟；导入的文件没有时间表。 */
  private keys: VisemeKey[] | null = null;
  private startAt = 0;
  scene: Scene | null = null;
  sceneIndex = 0;
  elapsed = 0;
  duration = 0;
  silentFallback = false;
  private startedMs = 0;
  /** 正在说的话（模拟说话时）。 */
  text = '';
  /** 交替用的两张中等张嘴，免得同一张一直重复。 */
  private flip = false;
  /** 每次播放/停止加一：导入的文件还在解码时按了停止或模拟说话，解码完就不再播放。 */
  private req = 0;

  private ensure() {
    if (!this.ctx) {
      this.ctx = new AudioContext();
      this.analyser = this.ctx.createAnalyser();
      this.analyser.fftSize = 1024;
      this.gain = this.ctx.createGain();
      this.analyser.connect(this.gain).connect(this.ctx.destination);
    }
    if (this.ctx.state === 'suspended') void this.ctx.resume().catch(() => {});
    this.gain!.gain.value = this.muted ? 0 : 0.6;
    return this.ctx;
  }

  setMuted(m: boolean) {
    this.muted = m;
    if (this.gain) this.gain.gain.value = m ? 0 : 0.6;
  }

  /** 语音演示和导入音频共用一个播放源。重复点按不会叠音或重新起句。 */
  speak() {
    if (this.out.active) return;
    const scene = scenes[this.sceneIndex];
    try {
      this.playBuffer(dialogueAudio(scene, this.ensure()), scene.keys, scene.text, scene);
    } catch {
      // 不支持 Web Audio 的内嵌浏览器也能按相同的时间轴预览。
      this.stop();
      this.startedMs = performance.now();
      this.duration = atob(scene.pcm).length / (2*22050);
      this.elapsed = 0;
      this.text = scene.text;
      this.scene = scene;
      this.keys = scene.keys;
      this.silentFallback = true;
      this.out.active = true;
      this.onStart();
    }
  }

  /** 模拟真实讲话：随机挑几句泡泡会说的话，合成声音，同时带着每个时刻的嘴型（见 speech.ts）。 */
  playSimulated(seconds = 4) {
    const ctx = this.ensure();
    const sp = makeSpeech(ctx, seconds);
    this.playBuffer(sp.buffer, sp.keys, sp.text);
  }

  /** 解码失败（不是音频文件）时抛出错误，由调用方记到日志里。 */
  async playFile(file: File) {
    const ctx = this.ensure();
    const id = ++this.req;
    const buffer = await ctx.decodeAudioData(await file.arrayBuffer());
    if (id !== this.req) return;
    this.playBuffer(buffer, null, file.name);
  }

  private playBuffer(buffer: AudioBuffer, keys: VisemeKey[] | null = null, text = '', scene: Scene | null = null) {
    this.stop();
    this.scene = scene;
    this.silentFallback = false;
    this.elapsed = 0;
    this.duration = buffer.duration;
    this.startedMs = performance.now();
    this.keys = keys;
    this.text = text;
    const ctx = this.ctx!;
    const s = ctx.createBufferSource();
    s.buffer = buffer;
    s.connect(this.analyser!);
    s.onended = () => {
      if (this.src !== s) return;
      this.finish();
    };
    this.src = s;
    this.out.active = true;
    this.endedAt = -1;
    this.startAt = ctx.currentTime;
    s.start();
    this.onStart();
  }

  private finish() {
    this.src?.disconnect();
    this.src = null;
    this.scene = null;
    this.keys = null;
    this.text = '';
    this.silentFallback = false;
    this.env = 0;
    Object.assign(this.out,{ active:false, viseme:'rest_smile', level:0, zcr:0, centroid:0 });
    this.endedAt = performance.now();
    this.onEnd();
  }

  stop() {
    this.req++;
    if (!this.out.active) return;
    this.src?.stop();
    this.finish();
  }

  /** 每帧调用。dt 毫秒，用真实时间（音频不跟随慢放）。 */
  update(dt: number, wallNow: number) {
    const o = this.out;
    if (o.active) {
      const wall = Math.max(0, (wallNow - this.startedMs) / 1000);
      if (this.scene && !this.silentFallback && this.ctx?.state !== 'running' && wall>.35) {
        const s=this.src;
        this.src=null;
        s?.stop();
        s?.disconnect();
        this.silentFallback=true;
      }
      const ctx=this.ctx;
      this.elapsed = this.silentFallback || !ctx ? wall :
        Math.max(0, ctx.currentTime - this.startAt - (ctx.baseLatency||0) - (ctx.outputLatency||0));
      if (this.silentFallback && wall >= this.duration) { this.finish(); return; }
    }
    let rms = 0, zcr = 0;
    if (this.analyser && o.active) {
      this.analyser.getFloatTimeDomainData(this.buf);
      let crosses = 0;
      for (let k = 0; k < this.buf.length; k++) {
        rms += this.buf[k] * this.buf[k];
        if (k && (this.buf[k] >= 0) !== (this.buf[k - 1] >= 0)) crosses++;
      }
      rms = Math.sqrt(rms / this.buf.length);
      zcr = crosses / this.buf.length;
      // 频谱重心（80Hz–8kHz，按功率加权）
      this.analyser.getFloatFrequencyData(this.spec);
      const binHz = this.ctx!.sampleRate / this.analyser.fftSize;
      let wsum = 0, psum = 0;
      for (let k = Math.ceil(80 / binHz); k < Math.min(this.spec.length, 8000 / binHz); k++) {
        const pw = Math.pow(10, this.spec[k] / 10);
        wsum += pw * k * binHz;
        psum += pw;
      }
      o.centroid = psum > 0 ? wsum / psum : 0;
    }
    const tau = rms > this.env ? 30 : 80;
    this.env += (rms - this.env) * (1 - Math.exp(-dt / tau));
    o.level = Math.min(1, this.env / 0.3);
    o.zcr = zcr;

    let v: string;
    const th = this.th;
    if (o.active && this.keys) {
      // 发音略早于声音，嘴型、字幕和眉眼都以同一个播放时钟为准。
      const tt = this.elapsed + 0.04;
      let k = 0;
      while (k + 1 < this.keys.length && this.keys[k + 1].t <= tt) k++;
      o.viseme = this.keys[k].v;
      this.lastSwitch = wallNow;
      return;
    }
    if (!o.active) v = 'rest_smile';
    else if (o.level < th.silent) v = 'rest_smile';
    else if (zcr > th.fricZcr) v = 'talk_08';
    else if (o.level > th.roundLevel && o.centroid > 0 && o.centroid < th.roundCentroid) v = o.level > th.wide ? 'talk_05' : 'talk_12';
    else if (o.level < th.open) v = 'talk_02';
    else if (o.level < th.wide) v = this.flip ? 'talk_10' : 'talk_03';
    else v = 'talk_04';

    // 播放结束：100ms 内强制闭嘴；播放中：口型最短保持 60ms
    if (!o.active && this.endedAt >= 0 && wallNow - this.endedAt > 100) { o.viseme = 'rest_smile'; return; }
    if (v !== o.viseme && wallNow - this.lastSwitch >= 60) {
      if (v === 'talk_03' || v === 'talk_10') this.flip = !this.flip;
      o.viseme = v;
      this.lastSwitch = wallNow;
    }
  }

  /** 口型是否接管嘴巴：播放中，或刚结束的 100ms 内。 */
  driving(wallNow: number) {
    return this.out.active || (this.endedAt >= 0 && wallNow - this.endedAt <= 100);
  }
}
