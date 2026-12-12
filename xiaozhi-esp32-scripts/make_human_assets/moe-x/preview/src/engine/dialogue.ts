import clips from './dialogue.json';
import type { VisemeKey } from './speech';
import { clamp, ease } from './easing';

// 每组对应一个汉字，组内由声母过渡到韵母。数字对应原图集里的 talk_01 … talk_12。
// PCM 为 22.05 kHz 单声道，时间是从音轨起点算起的秒数。分句独立，停顿时不保持上一个韵母。
const scripts = [
  { name: '你回来啦', poses: [
    [[11,8], [6,8], [11,4,8], [11,3,2]],
    [[6,5], [2,3,2], [8,10,8], [2,3,8], [8,10,8], [8,4,2]],
    [[11,8], [8,2], [1,7], [8,2], [5,12], [6,8], [11,3,8], [11,7,2]],
  ] },
  { name: '窗外的小鸟', poses: [
    [[8,12,6]], [[11,8], [11,8,2]],
    [[8,6,4,2], [6,3,8], [2,4,5], [8,10,2], [8,5,12], [8,2],
     [8,3,5], [11,4,5], [8,3,8], [8,4,2], [2,7,2]],
  ] },
  { name: '今天过得怎么样', poses: [
    [[8,2], [11,10,2], [6,5], [11,7], [8,2], [9,7], [8,3,2]],
    [[8,3,5], [1,6], [8,4,5], [2,7,2], [6,5], [8,6,5], [8,5], [8,3,2]],
  ] },
];

export const scenes = scripts.map((script, i) => {
  const { phrases, pcm } = clips[i];
  const keys: VisemeKey[] = [{ t: 0, v: 'rest_smile' }];
  for (const [j, phrase] of phrases.entries()) {
    const poses = script.poses[j];
    if (phrase.syllables.length !== poses.length) throw Error('对白和口型数量不符：' + phrase.text);
    for (const [k, t] of phrase.syllables.entries()) {
      const duration = (phrase.syllables[k+1] ?? phrase.end) - t;
      const sequence = poses[k];
      // 快速连读保留主要元音，避免 30fps 时出现一闪而过的中间帧。
      const steps = duration < .18 && sequence.length > 2 ? sequence.slice(0,2) : sequence;
      steps.forEach((v, p) => {
        const at = p === 0 ? 0 : p === 1 ? Math.min(.075, duration * (steps.length === 2 ? .42 : .32)) : duration * p / steps.length;
        const pose = 'talk_' + String(v).padStart(2,'0');
        if (pose !== keys[keys.length-1].v) keys.push({t:t+at, v:pose});
      });
    }
    keys.push({ t:phrase.end + .035, v:'rest_smile' });
  }
  return {name:script.name, phrases, keys, pcm, text:phrases.map(p=>p.text).join('')};
});
export type Scene = typeof scenes[number];

export function dialogueAudio(scene: Scene, ctx: BaseAudioContext) {
  const raw = atob(scene.pcm);
  const samples = new Int16Array(Uint8Array.from(raw, c => c.charCodeAt(0)).buffer);
  const buffer = ctx.createBuffer(1, samples.length, 22050);
  const channel = buffer.getChannelData(0);
  for (let i=0;i<samples.length;i++) channel[i] = samples[i]/32768;
  return buffer;
}

// 眉眼按短语而非每个口型变化。语气词、疑问句尾与视线偏移分别有自己的起落时间。
export class SpeakingMotion {
  private focus = 0;
  private lift = 0;
  private glance = 0;
  private smile = 0;

  apply(n:Record<string,number>, active:boolean, scene: Scene | null, t:number, level:number, dt:number) {
    const smooth = (prev:number, target:number, tau:number) => prev + (target-prev) * (1-Math.exp(-dt/tau));
    const ramp = (start:number, end:number) => ease('easeInOutSine',(t-start)/(end-start));
    let lift=0, glance=0, smile=0;
    if (active) {
      lift = Math.min(1,level*2)*.35;
      smile = .25;
      if (scene) {
        for (const p of scene.phrases) {
          const accent = ramp(p.start-.19,p.start+.05)-ramp(p.start+.05,p.start+.44);
          const ending = ramp(p.end-.42,p.end-.06)-ramp(p.end,p.end+.26);
          lift += .68*accent + (p.text.endsWith('？') ? .97 : .12)*ending;
          smile += (p.text.endsWith('！') ? .9 : .3)*ending;
        }
        // 想事情时眼神略微向侧上方移动，提到窗外时看向另一侧，然后重新对视。
        if (scene === scenes[0]) glance=3.1*(ramp(1.78,2.01)-ramp(2.84,3.06));
        if (scene === scenes[1]) glance=-3.8*(ramp(1.26,1.47)-ramp(2.45,2.71));
      }
    }
    this.focus = smooth(this.focus,active?1:0,120);
    this.lift = smooth(this.lift,clamp(lift,0,1.2),85);
    this.glance = smooth(this.glance,glance,50);
    this.smile = smooth(this.smile,smile,115);
    if (this.focus < .001 && !active) return;
    const f=this.focus, a=this.lift;
    n['eye.gx']=n['eye.gx']*(1-.78*f)+this.glance;
    n['eye.gy']=n['eye.gy']*(1-.78*f)-.49*Math.abs(this.glance)+.6*this.smile;
    n['eye.pupil'] += .6*f + .9*a;
    n['cheek'] += .14*this.smile;
    n['head.ty'] += .9*this.smile - 1.25*a;
    n['head.tilt'] += this.glance*.42;
    for(const side of ['l','r']){
      n['brow.'+side+'.dy'] -= .65*f + (side==='l'?3.3:2.55)*a;
      n['brow.'+side+'.rot'] -= 2.4*a;
      n['lid.'+side+'.b'] += .07*this.smile;
    }
  }
}
