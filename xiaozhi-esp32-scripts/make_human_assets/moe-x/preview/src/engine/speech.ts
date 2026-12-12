// 模拟真实讲话（2026-10-17 yann：「播放模拟说话」要像真的在说话）。
// 用几句泡泡会说的中文（带声调的拼音），按真实的说话节奏生成：约 4.5 字/秒，逗号处短停、句号处长停，句末的字拖长，
// 轻声字短而弱，句子越往后音调越低。声音是共振峰合成的（声带脉冲 + 三个共振峰；擦音、塞音用滤过的噪声），
// 同时给出每个时刻该用的嘴型，像 TTS 的音素时间戳。嘴型是 yann「说话系列表情」里的 12 张（talk_01..talk_12）：
// 01/09 闭嘴（b p m 和停顿），02 小张嘴，03/10 中等张嘴，04 大张嘴（重读的 a），05 O 型，06 嘟嘴（u、w），
// 07 张嘴露舌（e），08 露牙笑（i 和 s/sh/x 一类），11 舌尖（d t n l），12 小 o（ü、ou 收尾）。

export interface VisemeKey { t: number; v: string }
export interface Speech { text: string; keys: VisemeKey[]; buffer: AudioBuffer }

const SENTENCES: [string, string][] = [
  ['你好呀，我是泡泡。', 'ni3 hao3 ya5 , wo3 shi4 pao4 pao4 .'],
  ['今天天气真好，我们一起出去玩吧！', 'jin1 tian1 tian1 qi4 zhen1 hao3 , wo3 men5 yi4 qi3 chu1 qu4 wan2 ba5 !'],
  ['我有点饿了，可以给我吃小鱼干吗？', 'wo3 you3 dian3 e4 le5 , ke3 yi3 gei3 wo3 chi1 xiao3 yu2 gan1 ma5 ?'],
  ['主人回来啦，我好想你呀！', 'zhu3 ren2 hui2 lai2 la5 , wo3 hao3 xiang3 ni3 ya5 !'],
  ['要不要听我唱一首歌？', 'yao4 bu2 yao4 ting1 wo3 chang4 yi4 shou3 ge1 ?'],
  ['外面下雨了，记得带伞哦。', 'wai4 mian4 xia4 yu3 le5 , ji4 de5 dai4 san3 o5 .'],
  ['摸摸我的头，我会很开心的。', 'mo1 mo1 wo3 de5 tou2 , wo3 hui4 hen3 kai1 xin1 de5 .'],
  ['晚安，祝你做个好梦。', 'wan3 an1 , zhu4 ni3 zuo4 ge4 hao3 meng4 .'],
];

const INITIALS = ['zh', 'ch', 'sh', 'b', 'p', 'm', 'f', 'd', 't', 'n', 'l', 'g', 'k', 'h', 'j', 'q', 'x', 'r', 'z', 'c', 's', 'y', 'w'];
/** 声母的嘴型。 */
function initialVis(ini: string, rnd: () => number) {
  if ('bpm'.includes(ini)) return rnd() < 0.5 ? 'talk_01' : 'talk_09';
  if (ini === 'f') return 'talk_09';
  if ('dtnl'.includes(ini)) return 'talk_11';
  if ('gkh'.includes(ini)) return 'talk_02';
  if (ini === 'w') return 'talk_06';
  return 'talk_08'; // j q x z c s zh ch sh r y：牙齿露出来的扁嘴
}
/** 声母时长（秒）。 */
function initialDur(ini: string) {
  if (!ini) return 0;
  if ('bdg'.includes(ini)) return 0.045;
  if ('ptk'.includes(ini)) return 0.08;
  if ('mnl'.includes(ini) || ini === 'r') return 0.06;
  if (ini === 'y' || ini === 'w') return 0.04;
  if (['s', 'sh', 'x', 'f', 'h'].includes(ini)) return 0.09;
  return 0.075; // z zh j c ch q
}
type Vow = 'a' | 'o' | 'e' | 'i' | 'u' | 'v' | 'z' | 'r' | 'n';
/** 共振峰（Hz），按小猫的声音整体抬高。z：zi/zhi 里的舌尖元音；n：鼻音韵尾。 */
const FORMANT: Record<Vow, [number, number, number]> = {
  a: [900, 1400, 3000], o: [600, 980, 2900], e: [560, 1350, 2900], i: [340, 2650, 3500], u: [360, 820, 2800],
  v: [340, 2100, 3000], z: [420, 1600, 3000], r: [560, 1550, 2100], n: [300, 1500, 2700],
};
/** 韵母 → 按时间先后的 [起点比例, 嘴型, 元音]。A＝a 的张嘴大小（按重读、轻声变）。 */
function finalParts(fin: string, ini: string, A: string): [number, string, Vow][] {
  const jqxy = 'jqxy'.includes(ini) && ini !== '';
  if (jqxy && fin.startsWith('u')) fin = 'v' + fin.slice(1); // ju qu xu yu 里的 u 是 ü
  if (fin === 'i' && ['z', 'c', 's', 'zh', 'ch', 'sh', 'r'].includes(ini)) return [[0, 'talk_08', 'z']];
  const T: Record<string, [number, string, Vow][]> = {
    a: [[0, A, 'a']], ia: [[0, 'talk_08', 'i'], [0.25, A, 'a']], ua: [[0, 'talk_06', 'u'], [0.25, A, 'a']],
    ai: [[0, A, 'a'], [0.6, 'talk_08', 'i']], uai: [[0, 'talk_06', 'u'], [0.2, A, 'a'], [0.65, 'talk_08', 'i']],
    ao: [[0, A, 'a'], [0.55, 'talk_05', 'o']], iao: [[0, 'talk_08', 'i'], [0.2, A, 'a'], [0.6, 'talk_05', 'o']],
    an: [[0, A === 'talk_04' ? 'talk_10' : A, 'a'], [0.7, 'talk_02', 'n']], ian: [[0, 'talk_08', 'i'], [0.2, 'talk_10', 'e'], [0.7, 'talk_02', 'n']],
    uan: [[0, 'talk_06', 'u'], [0.2, 'talk_10', 'a'], [0.7, 'talk_02', 'n']], van: [[0, 'talk_12', 'v'], [0.25, 'talk_10', 'e'], [0.7, 'talk_02', 'n']],
    ang: [[0, A, 'a'], [0.75, 'talk_02', 'n']], iang: [[0, 'talk_08', 'i'], [0.2, A, 'a'], [0.75, 'talk_02', 'n']], uang: [[0, 'talk_06', 'u'], [0.2, A, 'a'], [0.75, 'talk_02', 'n']],
    o: [[0, 'talk_05', 'o']], uo: [[0, 'talk_06', 'u'], [0.25, 'talk_05', 'o']],
    ou: [[0, 'talk_05', 'o'], [0.5, 'talk_12', 'u']], iu: [[0, 'talk_08', 'i'], [0.2, 'talk_05', 'o'], [0.6, 'talk_12', 'u']],
    ong: [[0, 'talk_12', 'u'], [0.6, 'talk_06', 'n']], iong: [[0, 'talk_08', 'i'], [0.25, 'talk_12', 'u'], [0.65, 'talk_06', 'n']],
    e: [[0, 'talk_07', 'e']], ie: [[0, 'talk_08', 'i'], [0.35, 'talk_07', 'e']], ve: [[0, 'talk_12', 'v'], [0.35, 'talk_07', 'e']],
    ei: [[0, 'talk_02', 'e'], [0.5, 'talk_08', 'i']], ui: [[0, 'talk_06', 'u'], [0.3, 'talk_02', 'e'], [0.65, 'talk_08', 'i']],
    en: [[0, 'talk_07', 'e'], [0.6, 'talk_02', 'n']], eng: [[0, 'talk_07', 'e'], [0.65, 'talk_02', 'n']],
    in: [[0, 'talk_08', 'i'], [0.7, 'talk_02', 'n']], ing: [[0, 'talk_08', 'i'], [0.7, 'talk_02', 'n']],
    un: [[0, 'talk_06', 'u'], [0.6, 'talk_02', 'n']], vn: [[0, 'talk_12', 'v'], [0.6, 'talk_02', 'n']],
    i: [[0, 'talk_08', 'i']], u: [[0, 'talk_06', 'u']], v: [[0, 'talk_12', 'v']], er: [[0, 'talk_07', 'r']],
  };
  return T[fin] ?? [[0, A, 'a']];
}
/** 声调 → 一个字里基频的变化（相对句子当时的基频，按 0、0.5、1 三个点插值）。5＝轻声。 */
const TONE: Record<number, [number, number, number]> = { 1: [1.15, 1.15, 1.14], 2: [0.92, 1.0, 1.16], 3: [0.94, 0.8, 0.9], 4: [1.2, 1.05, 0.82], 5: [0.97, 0.95, 0.93] };

interface Seg { t0: number; t1: number; kind: 'gap' | 'stop' | 'asp' | 'fric' | 'voiced'; vow?: Vow; vow2?: Vow; noiseF?: number; amp: number; f0a?: number; f0b?: number; attack?: boolean; release?: boolean }

export function makeSpeech(ctx: BaseAudioContext, seconds: number, rnd: () => number = Math.random): Speech {
  // 选几句话，总长尽量接近 seconds（一句话大约 字数×0.25 秒 + 句末停顿 0.55 秒）
  const picks: [string, string][] = [];
  const pool = SENTENCES.slice();
  const len = (s: [string, string]) => s[1].split(' ').filter((w) => /\d$/.test(w)).length * 0.25 + 0.55;
  let est = 0;
  while (pool.length) {
    const [s] = pool.splice(Math.floor(rnd() * pool.length), 1);
    if (picks.length && est + len(s) / 2 > seconds) continue;
    picks.push(s); est += len(s);
    if (est >= seconds) break;
  }
  const keys: VisemeKey[] = [];
  const segs: Seg[] = [];
  let t = 0.08;
  const key = (tt: number, v: string) => { if (!keys.length || keys[keys.length - 1].v !== v) keys.push({ t: tt, v }); };
  key(0, 'rest_smile');
  for (const [, py] of picks) {
    const toks = py.split(' ');
    const nSyl = toks.filter((w) => /\d$/.test(w)).length;
    let k = 0;
    for (let i = 0; i < toks.length; i++) {
      const w = toks[i];
      if (!/\d$/.test(w)) {
        // 标点：逗号短停，句末长停；停的时候闭嘴
        const pause = w === ',' ? 0.22 + rnd() * 0.12 : 0.45 + rnd() * 0.2;
        key(t, 'rest_smile'); segs.push({ t0: t, t1: t + pause, kind: 'gap', amp: 0 }); t += pause;
        continue;
      }
      const tone = Number(w.slice(-1)), syl = w.slice(0, -1);
      const ini = INITIALS.find((p) => syl.startsWith(p)) ?? '';
      let fin = syl.slice(ini.length);
      if (ini === 'y' && !fin.startsWith('i') && !fin.startsWith('u')) fin = 'i' + fin; // ya→ia, yao→iao, you→iou
      if (ini === 'y' && fin === 'ou') fin = 'iu';
      if (ini === 'w' && !fin.startsWith('u')) fin = 'u' + fin; // wo→uo, wai→uai, wan→uan
      if (fin === 'iou') fin = 'iu';
      const last = !/\d$/.test(toks[i + 1] ?? '.');
      const decl = 1 - 0.14 * (k / Math.max(1, nSyl - 1)); k++;
      // 时长：约 0.22 秒一个字，轻声短，句末拖长；重读（随机，句首和句末的实词更常见）张大嘴
      let dur = 0.2 * (0.85 + rnd() * 0.3);
      if (tone === 5) dur *= 0.7;
      if (last) dur *= 1.4;
      const stress = tone !== 5 && (rnd() < 0.3 || (last && rnd() < 0.5));
      const A = tone === 5 ? (rnd() < 0.5 ? 'talk_03' : 'talk_02') : stress ? 'talk_04' : rnd() < 0.5 ? 'talk_10' : 'talk_03';
      const amp = (tone === 5 ? 0.55 : stress ? 1 : 0.8) * (0.9 + rnd() * 0.2);
      const id = Math.min(initialDur(ini), dur * 0.45);
      const f0 = 255 * decl * (0.97 + rnd() * 0.06), tc = TONE[tone] ?? TONE[5];
      if (ini) {
        key(t, initialVis(ini, rnd));
        if ('bdg'.includes(ini)) segs.push({ t0: t, t1: t + id, kind: 'stop', amp: 0.35 * amp });
        else if ('ptk'.includes(ini)) segs.push({ t0: t, t1: t + id, kind: 'asp', amp: 0.3 * amp });
        else if ('mnlr'.includes(ini) || ini === 'y' || ini === 'w') {
          const v: Vow = ini === 'y' ? 'i' : ini === 'w' ? 'u' : ini === 'r' ? 'r' : ini === 'l' ? 'e' : 'n';
          segs.push({ t0: t, t1: t + id, kind: 'voiced', vow: v, amp: (ini === 'y' || ini === 'w' ? 0.6 : 0.45) * amp, f0a: f0 * tc[0], f0b: f0 * tc[0], attack: true });
        } else {
          const nf = ['s', 'z', 'c'].includes(ini) ? 6000 : ['sh', 'zh', 'ch', 'r'].includes(ini) ? 3200 : 'jqx'.includes(ini) ? 4300 : ini === 'h' ? 1400 : 2500;
          segs.push({ t0: t, t1: t + id, kind: 'fric', noiseF: nf, amp: (ini === 'f' || ini === 'h' ? 0.12 : 0.28) * amp });
        }
      }
      const tv = t + id, vd = dur - id;
      const parts = finalParts(fin, ini, A);
      const voicedIni = 'mnlr'.includes(ini) && ini !== '' || ini === 'y' || ini === 'w';
      for (let p = 0; p < parts.length; p++) {
        const [at, vis, vow] = parts[p];
        const a0 = tv + at * vd, a1 = tv + (parts[p + 1]?.[0] ?? 1) * vd;
        key(a0, vis);
        // 基频按声调三点插值
        const f = (x: number) => { const u = (x - tv) / vd; return f0 * (u < 0.5 ? tc[0] + (tc[1] - tc[0]) * u * 2 : tc[1] + (tc[2] - tc[1]) * (u - 0.5) * 2); };
        segs.push({ t0: a0, t1: a1, kind: 'voiced', vow, vow2: parts[p + 1]?.[2], amp: vow === 'n' ? 0.55 * amp : amp, f0a: f(a0), f0b: f(a1), attack: p === 0 && !voicedIni, release: p === parts.length - 1 });
      }
      t += dur;
    }
  }
  key(t, 'rest_smile');
  const total = t + 0.15;
  const sr = ctx.sampleRate, n = Math.ceil(total * sr);
  const buffer = ctx.createBuffer(1, n, sr);
  synth(buffer.getChannelData(0), sr, segs, rnd);
  return { text: picks.map((p) => p[0]).join(''), keys, buffer };
}

/** 二阶共振器（Klatt）。 */
class Reso {
  y1 = 0; y2 = 0; a = 0; b = 0; c = 0;
  set(f: number, bw: number, sr: number) { const T = 1 / sr; this.c = -Math.exp(-2 * Math.PI * bw * T); this.b = 2 * Math.exp(-Math.PI * bw * T) * Math.cos(2 * Math.PI * f * T); this.a = 1 - this.b - this.c; }
  run(x: number) { const y = this.a * x + this.b * this.y1 + this.c * this.y2; this.y2 = this.y1; this.y1 = y; return y; }
}

function synth(d: Float32Array, sr: number, segs: Seg[], rnd: () => number) {
  const r1 = new Reso(), r2 = new Reso(), r3 = new Reso(), rn = new Reso();
  let ph = 0, lp = 0;
  for (const s of segs) {
    if (s.kind === 'gap') continue;
    const i0 = Math.floor(s.t0 * sr), i1 = Math.min(d.length, Math.floor(s.t1 * sr)), len = Math.max(1, i1 - i0);
    if (s.kind === 'stop' || s.kind === 'asp' || s.kind === 'fric') {
      // 塞音：先闭住（静音），最后一小段是爆破；送气音爆破后跟一段气声；擦音整段是噪声
      rn.set(s.noiseF ?? 3500, s.kind === 'fric' ? 2200 : 3000, sr);
      for (let i = i0; i < i1; i++) {
        const u = (i - i0) / len;
        let e: number;
        if (s.kind === 'stop') e = u > 0.75 ? 1 - (u - 0.75) / 0.25 : 0;
        else if (s.kind === 'asp') e = u > 0.4 ? Math.min(1, (u - 0.4) / 0.08) * (1 - (u - 0.4) / 0.6) : 0;
        else e = Math.min(1, u / 0.2) * Math.min(1, (1 - u) / 0.25);
        const w = rnd() * 2 - 1;
        d[i] += rn.run(w) * 1.6 * e * s.amp;   // 擦音、送气比元音轻 10–12dB（真人说话大致如此）
      }
      continue;
    }
    // 浊音：声带脉冲（谐波按 1/h 衰减的锯齿波）经过三个共振峰；元音之间的共振峰平滑过渡
    const F = FORMANT[s.vow!], G = FORMANT[s.vow2 ?? s.vow!];
    for (let i = i0; i < i1; i++) {
      const u = (i - i0) / len;
      const glide = s.vow2 ? Math.max(0, (u - 0.7) / 0.3) : 0;
      if ((i & 15) === 0) {
        r1.set(F[0] + (G[0] - F[0]) * glide, 90, sr);
        r2.set(F[1] + (G[1] - F[1]) * glide, 120, sr);
        r3.set(F[2] + (G[2] - F[2]) * glide, 180, sr);
      }
      const f0 = s.f0a! + (s.f0b! - s.f0a!) * u;
      ph += f0 / sr; if (ph >= 1) ph -= 1;
      // 声门脉冲：锯齿波再一阶低通，接近自然的 -12dB/倍频
      const saw = 1 - 2 * ph;
      lp += (saw - lp) * 0.35;
      // 一个字开头起音、结尾收音；字里元音之间不断开
      const env = (s.attack ? Math.min(1, (i - i0) / (0.012 * sr)) : 1) * (s.release ? Math.min(1, (i1 - i) / (0.03 * sr)) : 1);
      const x = lp + (rnd() * 2 - 1) * 0.02;
      const y = r1.run(x) * 1.0 + r2.run(x) * 0.5 + r3.run(x) * 0.25;
      d[i] += y * env * s.amp * 0.5;
    }
  }
  let peak = 0;
  for (let i = 0; i < d.length; i++) peak = Math.max(peak, Math.abs(d[i]));
  if (peak > 0) for (let i = 0; i < d.length; i++) d[i] *= 0.8 / peak;
}
