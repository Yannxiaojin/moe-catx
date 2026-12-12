// STEP05 验收：不开浏览器，按 60 帧/秒把生命引擎跑 5 分钟（多个随机种子），检查
//   1. 任何时刻同时进行的次要动作 ≤ max_concurrent_secondary；
//   2. 所有输出都在 rig.json 的运动范围内；
//   3. 不机械：眨眼间隔不等距、次要动作不连着重复且守冷却、没有“同样动作+同样节奏”的重复片段、头和视线的运动没有周期性；
//   4. 不冷场：每 30 秒里都有眨眼和次要动作；精神度会在懒和机灵之间变化。
// 用法（在 preview 目录）：npm run test:life [-- 输出目录]   （输出 life_sim_report.json 和第一个种子的时间线数据）
import { readFileSync, writeFileSync, mkdirSync } from 'node:fs';
import { LifeEngine } from '../src/engine/life';
import type { LifeConfig } from '../src/engine/types';

const cfg: LifeConfig = JSON.parse(readFileSync('public/data/life.json', 'utf8'));
const out = process.argv[2] ?? 'test-results';
mkdirSync(out, { recursive: true });
const DUR = 300_000, DT = 1000 / 60, SEEDS = Array.from({ length: 20 }, (_, i) => 1001 + i * 7919);
const CHN: Record<string, string[]> = { ear_twitch: ['ears'], listen: ['ears'], paw_fidget: ['paws'], knead: ['paws'], head_tilt: ['tilt'], curious_tilt: ['tilt', 'gaze', 'ears'], look_around: ['gaze', 'head_x'], slow_blink: ['blink', 'head_y'], settle: ['head_y', 'breath'] };
const LIM = { gx: [-5, 5], gy: [-4, 4], htx: [-4, 4], hty: [-3, 4], htilt: [-3, 3], earL: [-8, 8], earR: [-8, 8], breath: [0, 2.2] } as const;

/** 周期性：自相关从 0 滞后开始自然衰减（运动是平滑的），衰减到 0 之后再出现的最高峰才说明“隔一段时间又重来一遍”。 */
function autocorrMax(x: number[], lagHi: number) {
  const n = x.length, m = x.reduce((a, b) => a + b, 0) / n;
  const d = x.map((v) => v - m), v0 = d.reduce((a, b) => a + b * b, 0);
  let best = 0, at = 0, crossed = false;
  for (let lag = 1; lag <= lagHi; lag++) {
    let s = 0;
    for (let i = 0; i + lag < n; i++) s += d[i] * d[i + lag];
    const r = s / v0;
    if (!crossed) { crossed = r <= 0; continue; }
    if (r > best) { best = r; at = lag; }
  }
  return { r: best, lag: at };
}

const results: any[] = [];
let timeline: any = null;
for (const seed of SEEDS) {
  const life = new LifeEngine(cfg, seed);
  const ev: { t: number; kind: string }[] = [];
  life.onEvent = (e) => ev.push({ t: e.t, kind: e.kind });
  life.reset(0);
  let conflicts = 0;
  let maxConc = 0, rangeViol: string[] = [], energyMin = 1, energyMax = 0;
  const motion: number[] = [], samples: any[] = [];
  const concTrace: number[] = [];
  for (let t = 0; t <= DUR; t += DT) {
    life.update(t, {});
    const conc = life.activeSecondary;
    const act = life.active.filter((a) => a.end > t);
    for (let i = 0; i < act.length; i++) for (let j = i + 1; j < act.length; j++) if (CHN[act[i].kind].some((c) => CHN[act[j].kind].includes(c))) conflicts++;
    maxConc = Math.max(maxConc, conc);
    for (const [k, [lo, hi]] of Object.entries(LIM)) {
      const v = (life.out as any)[k];
      if (v < lo - 1e-6 || v > hi + 1e-6) rangeViol.push(`${(t / 1000).toFixed(1)}s ${k}=${v.toFixed(2)}`);
    }
    energyMin = Math.min(energyMin, life.energy); energyMax = Math.max(energyMax, life.energy);
    if (Math.round(t) % 100 < DT) { // 10Hz 采样
      const o = life.out;
      motion.push(o.gx + o.htx * 1.5 + o.htilt);
      concTrace.push(conc);
      if (seed === SEEDS[0]) samples.push({ t: Math.round(t), ...Object.fromEntries(Object.entries(o).map(([k, v]) => [k, +(+v).toFixed(3)])), energy: +life.energy.toFixed(3), conc });
    }
  }
  // 眨眼
  const blinks = ev.filter((e) => e.kind === 'blink' || e.kind === 'double_blink' || e.kind === 'slow_blink').map((e) => e.t);
  const iv = blinks.slice(1).map((t, i) => t - blinks[i]);
  const mean = iv.reduce((a, b) => a + b, 0) / iv.length;
  const cv = Math.sqrt(iv.reduce((a, b) => a + (b - mean) ** 2, 0) / iv.length) / mean;
  // 次要动作
  const kinds = Object.keys(cfg.secondary.actions);
  const sec = ev.filter((e) => kinds.includes(e.kind));
  const backToBack = sec.slice(1).filter((e, i) => e.kind === sec[i].kind).length;
  const cdViol = sec.filter((e, i) => sec.slice(0, i).some((p) => p.kind === e.kind && e.t - p.t < (cfg.secondary.actions as any)[e.kind].cooldown_ms - 1)).length;
  const perKind = Object.fromEntries(kinds.map((k) => [k, sec.filter((e) => e.kind === k).length]));
  // 重复片段：动作种类相同、相邻间隔都在 ±10% 以内的最长片段
  let longestRepeat = 1, repeatEx = '';
  for (let i = 0; i < sec.length; i++) for (let j = i + 1; j < sec.length; j++) {
    let L = 0;
    while (j + L < sec.length && sec[i + L].kind === sec[j + L].kind) {
      if (L > 0) {
        const a = sec[i + L].t - sec[i + L - 1].t, b = sec[j + L].t - sec[j + L - 1].t;
        if (Math.abs(a - b) > 0.1 * Math.max(a, b)) break;
      }
      L++;
    }
    if (L > longestRepeat) { longestRepeat = L; repeatEx = `${(sec[i].t / 1000).toFixed(0)}s 和 ${(sec[j].t / 1000).toFixed(0)}s：` + sec.slice(i, i + L).map((e) => e.kind).join('→'); }
  }
  // 冷场：每个 30 秒窗口
  let quiet = 0;
  for (let w = 0; w < DUR; w += 30_000) {
    if (!blinks.some((t) => t >= w && t < w + 30_000) || !sec.some((e) => e.t >= w && e.t < w + 30_000)) quiet++;
  }
  // 通道冲突：同一部位同时被两个动作占用
  const chanConflict = conflicts;
  const ac = autocorrMax(motion, 600); // 至 60s
  const r = { seed, maxConc, chanConflict, rangeViol: rangeViol.length, rangeEx: rangeViol.slice(0, 3), blinks: blinks.length, blinkPerMin: +(blinks.length / 5).toFixed(1), blinkMinIv: Math.round(Math.min(...iv)), blinkCV: +cv.toFixed(2),
    secondary: sec.length, perKind, backToBack, cooldownViol: cdViol, longestRepeat, repeatEx, quietWindows: quiet, motionAutocorr: +ac.r.toFixed(2), autocorrLagS: ac.lag / 10,
    energy: [+energyMin.toFixed(2), +energyMax.toFixed(2)], timeAt2: +(concTrace.filter((c) => c === 2).length / concTrace.length).toFixed(3) };
  results.push(r);
  if (seed === SEEDS[0]) timeline = { seed, events: ev, samples, cfgActions: kinds };
}

const checks = {
  '同时进行的次要动作 ≤ 2': results.every((r) => r.maxConc <= cfg.max_concurrent_secondary),
  '两个动作不抢同一个部位': results.every((r) => r.chanConflict === 0),
  '输出都在 rig 运动范围内': results.every((r) => r.rangeViol === 0),
  '眨眼间隔不等距（变异系数 ≥ 0.3）': results.every((r) => r.blinkCV >= 0.3),
  '眨眼频率 8–30 次/分': results.every((r) => r.blinkPerMin >= 8 && r.blinkPerMin <= 30),
  '次要动作不连着重复': results.every((r) => r.backToBack === 0),
  '次要动作守冷却': results.every((r) => r.cooldownViol === 0),
  '没有“同动作+同节奏”的重复片段（≥3 个动作）': results.every((r) => r.longestRepeat < 3),
  '头和视线的运动无周期性（60 秒内自相关次峰 < 0.3）': results.every((r) => r.motionAutocorr < 0.3),
  '每 30 秒都有眨眼和次要动作': results.every((r) => r.quietWindows === 0),
  '精神度跨度 ≥ 0.4': results.every((r) => r.energy[1] - r.energy[0] >= 0.4),
  '9 种次要动作都出现过': Object.keys(cfg.secondary.actions).every((k) => results.some((r) => r.perKind[k] > 0)),
};
writeFileSync(`${out}/life_sim_report.json`, JSON.stringify({ duration_s: DUR / 1000, seeds: SEEDS.length, checks, results }, null, 1));
writeFileSync(`${out}/life_timeline_seed${SEEDS[0]}.json`, JSON.stringify(timeline));
for (const [k, v] of Object.entries(checks)) console.log(v ? '通过' : '失败', k);
const agg = (f: (r: any) => number) => [Math.min(...results.map(f)), Math.max(...results.map(f))];
console.log('眨眼/分', agg((r) => r.blinkPerMin), '眨眼CV', agg((r) => r.blinkCV), '次要动作/5分', agg((r) => r.secondary), '最长重复', agg((r) => r.longestRepeat), '自相关', agg((r) => r.motionAutocorr), '2个同时的时间占比', agg((r) => r.timeAt2));
process.exit(Object.values(checks).every(Boolean) ? 0 : 1);
