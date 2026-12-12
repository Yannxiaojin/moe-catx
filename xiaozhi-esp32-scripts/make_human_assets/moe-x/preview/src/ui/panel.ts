// 右侧调试面板。所有按钮都在圆屏之外。
import type { AssetStore, SourceMode } from '../engine/assets';
import { ACTION_CN, type LifeItem } from '../engine/life';
import type { Renderer } from '../engine/renderer';
import type { Avatar } from '../engine/state';
import type { EventName } from '../engine/types';
import { moduleReadiness, type InspectorOptions } from './inspector';
import { scenes } from '../engine/dialogue';

export interface AppCtl {
  avatar: Avatar;
  store: AssetStore;
  renderer: Renderer;
  fpsCap: number;
  zoom: number;
  underlay: boolean;
  inspector: InspectorOptions;
  perf: { fps: number; frameMs: number; frames: number };
  setMode(m: SourceMode): void;
  setZoom(z: number): void;
  importFiles(files: FileList | File[]): Promise<string[]>;
}

type Attrs = Record<string, string | number | boolean | ((e: Event) => void)>;
function h<K extends keyof HTMLElementTagNameMap>(tag: K, attrs: Attrs = {}, ...kids: (Node | string)[]): HTMLElementTagNameMap[K] {
  const el = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs)) {
    if (typeof v === 'function') el.addEventListener(k.replace(/^on/, ''), v as EventListener);
    else if (typeof v === 'boolean') { if (v) el.setAttribute(k, ''); }
    else el.setAttribute(k, String(v));
  }
  kids.forEach((c) => el.append(c));
  return el;
}

const section = (title: string, ...kids: (Node | string)[]) => h('section', { class: 'sec' }, h('h2', {}, title), ...kids);
const checkbox = (label: string, checked: boolean, on: (v: boolean) => void, id?: string) =>
  h('label', { class: 'chk' }, h('input', { type: 'checkbox', checked, onchange: (e: Event) => on((e.target as HTMLInputElement).checked), ...(id ? { id } : {}) }), label);
function select<T extends string | number>(id: string, opts: [T, string][], value: T, on: (v: T) => void) {
  const s = h('select', { id, onchange: (e: Event) => { const raw = (e.target as HTMLSelectElement).value; on((typeof value === 'number' ? Number(raw) : raw) as T); } });
  for (const [v, l] of opts) s.append(h('option', { value: String(v), ...(v === value ? { selected: true } : {}) }, l));
  return s;
}

const EVENT_GROUPS: [string, [EventName, string][]][] = [
  ['电源', [['BATTERY_LOW', '低电量'], ['CHARGING', '开始充电'], ['CHARGING_END', '结束充电']]],
  ['触摸', [['TOUCH_LEFT', '摸左边'], ['TOUCH_RIGHT', '摸右边'], ['TOUCH_BACK', '摸后背']]],
  ['IMU（陀螺仪）', [['PICK_UP', '拿起'], ['SHAKE', '摇晃'], ['TILT', '倾斜']]],
  ['播放', [['AUDIO_PLAYBACK_START', '开始播放'], ['AUDIO_PLAYBACK_END', '播放结束']]],
  ['计时', [['IDLE_TIMEOUT', '空闲超时'], ['SLEEP_TIMEOUT', '睡眠超时']]],
];
const LIFE_ITEMS: [LifeItem, string][] = [
  ['blink', '眨眼'], ['gaze', '视线'], ['head', '头部漂移/歪头'], ['breath', '呼吸'], ['ears', '耳朵抖动'],
  ['paws', '爪子小动作'], ['cheeks', '腮红起伏'], ['heart', '心灯呼吸'], ['whiskers', '胡须摆动'],
];
const PHASE_CN: Record<string, string> = { idle: '待机', enter: '进入', core: '高峰保持', loop: '循环', exit: '退出' };

export function buildPanel(root: HTMLElement, app: AppCtl) {
  const { avatar, store, renderer } = app;
  const $ = (id: string) => document.getElementById(id)!;

  const scene=select('voice-scene',scenes.map((s,i)=>[i,s.name]),0,i=>{avatar.lip.sceneIndex=i});
  scene.setAttribute('aria-label','选择对白');
  const start=h('button',{'data-ev':'VOICE_START',onclick:()=>avatar.fire('VOICE_START')},'开始说话');
  const finish=h('button',{'data-ev':'VOICE_END',onclick:()=>avatar.fire('VOICE_END')},'说完');
  finish.disabled=true;
  const voice=section('语音',
    h('div',{class:'voice-controls'},scene,start,finish,checkbox('静音',avatar.lip.muted,v=>avatar.lip.setMuted(v),'voice-muted')),
    h('div',{class:'bar'},h('i',{id:'voice-progress'})));
  voice.id='voice';
  voice.querySelector('h2')!.append(h('span',{id:'voice-phase'}));
  root.append(voice);

  // —— 状态
  root.append(section('状态',
    h('div', { class: 'row' }, h('span', { class: 'lbl' }, '素材来源'),
      select<SourceMode>('sel-mode', [['master', '主形象 + 五官变化'], ['test', '对位测试图层'], ['formal', '正式分层素材']], store.mode, (m) => app.setMode(m))),
    h('div', { class: 'kv' },
      h('span', {}, '正式素材'), h('b', { id: 'st-formal' }, ''),
      h('span', {}, 'FPS'), h('b', { id: 'st-fps' }, ''),
      h('span', {}, '每帧耗时'), h('b', { id: 'st-ms' }, ''),
      h('span', {}, '当前情绪'), h('b', { id: 'st-emo' }, ''),
      h('span', {}, '阶段'), h('b', { id: 'st-phase' }, ''),
    ),
    h('div', { class: 'row' }, h('span', { class: 'lbl' }, '帧率上限'),
      select('sel-fps', [[15, '15'], [20, '20'], [24, '24'], [30, '30（设备目标）'], [60, '60']], app.fpsCap, (v) => (app.fpsCap = v))),
    h('div', { class: 'row' }, h('span', { class: 'lbl' }, '缩放'),
      select('sel-zoom', [[1, '1×（真实像素）'], [1.5, '1.5×'], [2, '2×']], app.zoom, (v) => app.setZoom(v))),
    h('div', { class: 'row' }, h('span', { class: 'lbl' }, '时间'),
      select('sel-speed', [[1, '正常速度'], [0.5, '0.5× 慢放'], [0.25, '0.25× 慢放'], [0.1, '0.1× 逐段看过渡']], avatar.speed, (v) => (avatar.speed = v))),
    checkbox('主形象模式用母版五官变化', renderer.useFace, (v) => (renderer.useFace = v), 'chk-expr'),
    checkbox('缺素材时画占位示意', renderer.showPlaceholders, (v) => (renderer.showPlaceholders = v), 'chk-ph'),
    checkbox('缺帧时用旋转/平移近似', renderer.allowApprox, (v) => (renderer.allowApprox = v)),
    checkbox('主形象垫底（分层模式下）', app.underlay, (v) => (app.underlay = v), 'chk-underlay'),
  ));

  // —— 情绪
  const emoGrid = h('div', { class: 'grid3' });
  for (const e of avatar.emotions.list) {
    emoGrid.append(h('button', { 'data-emo': e.id, title: `${e.id}  优先级 ${e.priority}  ${e.status}`, onclick: () => avatar.playEmotion(e.id) }, e.name));
  }
  root.append(section(`${avatar.emotions.list.length} 种情绪`,
    emoGrid,
    h('div', { class: 'row' },
      h('button', { id: 'btn-idle', onclick: () => { avatar.lip.stop(); avatar.emotions.stop(avatar.simNow); } }, '回到待机'),
      checkbox('高峰后保持循环', avatar.emotions.holdLoop, (v) => (avatar.emotions.holdLoop = v)),
      checkbox('保持闭眼', renderer.holdClosed, (v) => (renderer.holdClosed = v), 'chk-closed'),
      checkbox('整图不动（只动表情）', renderer.masterStill, (v) => (renderer.masterStill = v), 'chk-still')),
    h('div', { class: 'bar' }, h('i', { id: 'emo-progress' })),
  ));

  // —— 事件
  const evWrap = h('div', {});
  for (const [g, list] of EVENT_GROUPS) {
    const row = h('div', { class: 'evrow' }, h('span', { class: 'lbl' }, g));
    for (const [name, label] of list) {
      row.append(h('button', { 'data-ev': name, title: name, onclick: () => {
        const tx = Number(($('tilt-x') as HTMLInputElement).value), ty = Number(($('tilt-y') as HTMLInputElement).value);
        avatar.fire(name, { x: tx, y: ty });
      } }, label));
    }
    evWrap.append(row);
  }
  const charge = evWrap.querySelector<HTMLButtonElement>('[data-ev="CHARGING"]')!;
  const unplug = evWrap.querySelector<HTMLButtonElement>('[data-ev="CHARGING_END"]')!;
  unplug.disabled = true;
  root.append(section('事件触发',
    evWrap,
    h('div', { class: 'row' }, h('span', { class: 'lbl' }, '倾斜 X'), h('input', { id: 'tilt-x', type: 'range', min: -1, max: 1, step: 0.1, value: 0.6 }),
      h('span', { class: 'lbl' }, 'Y'), h('input', { id: 'tilt-y', type: 'range', min: -1, max: 1, step: 0.1, value: 0 })),
    h('p', { class: 'note' }, '触摸映射是产品设计目标，电极实际位置还没确认，可在 public/data/events.json 里改。'),
    h('ol', { id: 'ev-log', class: 'log' }),
  ));

  // —— 口型
  const fileIn = h('input', { type: 'file', accept: 'audio/*', id: 'audio-file', onchange: async (e: Event) => {
    const inp = e.target as HTMLInputElement, f = inp.files?.[0];
    inp.value = ''; // 清空，再选同一个文件也能播
    if (!f) return;
    try { await avatar.lip.playFile(f); }
    catch { avatar.addLog('音频文件', `${f.name}：无法解码，不是能播放的音频`); }
  } });
  root.append(section('口型同步',
    h('div', { class: 'row' },
      h('button', { id: 'btn-babble', onclick: () => avatar.fire('VOICE_START') }, '播放模拟说话'),
      h('button', { onclick: () => avatar.lip.stop() }, '停止')),
    h('div', { class: 'row' }, h('span', { class: 'lbl' }, '本地音频'), fileIn),
    h('div', { class: 'kv' }, h('span', {}, '包络'), h('div', { class: 'bar' }, h('i', { id: 'lip-level' })), h('span', {}, '口型'), h('b', { id: 'lip-vis' }, ''), h('span', {}, '过零率'), h('b', { id: 'lip-zcr' }, ''), h('span', {}, '频谱重心'), h('b', { id: 'lip-cen' }, '')),
    h('p', { class: 'note' }, '分析的是猫自己正在播放的声音，不是麦克风。张嘴程度看能量包络，扁嘴看过零率，圆嘴看频谱重心，口型最短保持 60ms，播放结束 100ms 内闭嘴。'),
  ));

  // —— 生命动作
  const lifeWrap = h('div', { class: 'grid2' });
  for (const [k, label] of LIFE_ITEMS) lifeWrap.append(checkbox(label, avatar.life.enabled[k], (v) => (avatar.life.enabled[k] = v)));
  root.append(section('自然生命动作',
    lifeWrap,
    h('div', { class: 'row' }, h('button', { id: 'btn-blink', onclick: () => avatar.life.blinkNow(avatar.simNow) }, '立即眨眼'),
      h('span', { class: 'lbl' }, '次要动作'), h('b', { id: 'life-sec' }, ''),
      h('span', { class: 'lbl' }, '精神度'), h('b', { id: 'life-energy' }, '')),
    h('div', { class: 'bar' }, h('i', { id: 'life-energy-bar' })),
    h('ol', { id: 'life-log', class: 'log' }),
    h('p', { class: 'note' }, '次要动作（耳抖、爪动、歪头、张望、慢眨眼、踩奶、放松下沉等）统一排队：同时最多 2 个，不连着做同一个，做过的要冷却。精神度在 0–1 间慢慢变化，精神好时爱张望、扫视多；犯懒时慢眨眼、踩奶、放松。参数在 public/data/life.json。'),
  ));

  // —— 图层
  const layerTable = h('table', { class: 'layers' }, h('tr', {}, h('th', {}, '显示'), h('th', {}, 'z'), h('th', {}, '模块'), h('th', {}, '素材'), h('th', {}, '当前帧')));
  const seen = new Set<string>();
  for (const m of [...store.rig.modules].sort((a, b) => a.z - b.z)) {
    const id = m.name === 'WHISKERS' ? `${m.name}_${m.sublayer}` : m.name;
    if (seen.has(id)) continue;
    seen.add(id);
    layerTable.append(h('tr', {},
      h('td', {}, h('input', { type: 'checkbox', checked: true, onchange: (e: Event) => { if ((e.target as HTMLInputElement).checked) renderer.hidden.delete(id); else renderer.hidden.add(id); } })),
      h('td', {}, String(m.z)), h('td', {}, id), h('td', { id: `ly-ready-${id}` }, ''), h('td', { id: `ly-frame-${id}`, class: 'mono' }, '')));
  }
  root.append(section('图层与锚点',
    h('div', { class: 'grid2' },
      checkbox('区域框', app.inspector.regions, (v) => (app.inspector.regions = v)),
      checkbox('支点与视线', app.inspector.pivots, (v) => (app.inspector.pivots = v)),
      checkbox('脏区（红框）', app.inspector.dirty, (v) => (app.inspector.dirty = v)),
      checkbox('画面变暗', app.inspector.dim, (v) => (app.inspector.dim = v))),
    layerTable,
    h('details', {}, h('summary', {}, '全部通道数值'), h('pre', { id: 'channels', class: 'mono' })),
  ));

  // —— 性能
  root.append(section('性能调试（按设备 RGB565 SPI 估算）',
    h('div', { class: 'kv' },
      h('span', {}, '本帧脏区'), h('b', { id: 'pf-dirty' }, ''),
      h('span', {}, 'SPI 40MHz'), h('b', { id: 'pf-40' }, ''),
      h('span', {}, 'SPI 80MHz'), h('b', { id: 'pf-80' }, ''),
      h('span', {}, '图层'), h('b', { id: 'pf-ops' }, ''),
    ),
    h('p', { class: 'note' }, '只估算传输时间，不含 ESP32-S3 上的合成耗时；STEP09 在真机上实测。整屏 360×360 一帧 = 253KB，40MHz 下约 51ms。'),
  ));

  // —— 素材导入
  const drop = h('div', { id: 'drop', class: 'drop' }, '把透明 PNG 拖到这里（命名 {sprite}__{frame}.png，见资产清单）');
  const multi = h('input', { type: 'file', accept: 'image/png', multiple: true, onchange: async (e: Event) => {
    const fl = (e.target as HTMLInputElement).files;
    if (fl) showImport(await app.importFiles(fl));
  } });
  const importLog = h('ul', { id: 'import-log', class: 'log' });
  const showImport = (msgs: string[]) => { importLog.innerHTML = ''; msgs.forEach((m) => importLog.append(h('li', {}, m))); };
  drop.addEventListener('dragover', (e) => { e.preventDefault(); drop.classList.add('over'); });
  drop.addEventListener('dragleave', () => drop.classList.remove('over'));
  drop.addEventListener('drop', async (e) => {
    e.preventDefault();
    drop.classList.remove('over');
    if (e.dataTransfer?.files) showImport(await app.importFiles(e.dataTransfer.files));
  });
  root.append(section('导入素材', drop, multi, importLog,
    h('p', { class: 'note' }, '长期使用请把 PNG 放进 public/assets/layers/ 再重启 npm run dev，会自动扫描。')));

  // —— 周期刷新读数
  const logEl = $('ev-log');
  avatar.onLog = () => {
    logEl.innerHTML = '';
    for (const l of avatar.log.slice(0, 12)) logEl.append(h('li', {}, h('code', {}, (l.t / 1000).toFixed(1) + 's'), ` ${l.name} → ${l.result}`));
  };

  return function refresh() {
    const st = avatar.state, emo = avatar.emotions, pf = renderer.stats;
    $('st-formal').textContent = `${store.readyCount('formal')} / ${store.manifest.length}`;
    $('st-fps').textContent = app.perf.fps.toFixed(1);
    $('st-ms').textContent = app.perf.frameMs.toFixed(2) + ' ms';
    $('st-emo').textContent = avatar.speaking ? '正在说话' : emo.current ? `${emo.current.name}（${emo.current.status}）` : '待机';
    $('st-phase').textContent = avatar.voicePhase || PHASE_CN[emo.phase];
    start.disabled = scene.disabled = avatar.speaking;
    finish.disabled = !avatar.lip.scene;
    charge.setAttribute('aria-pressed', String(avatar.charging));
    unplug.disabled = !avatar.charging;
    $('voice-phase').textContent = avatar.voicePhase + (avatar.lip.silentFallback ? '（无声预览）' : '');
    $('voice-progress').style.width = avatar.speaking ? Math.min(100,100*avatar.lip.elapsed/avatar.lip.duration)+'%' : '0%';
    ($('emo-progress') as HTMLElement).style.width = `${emo.phaseProgress(avatar.simNow) * 100}%`;
    document.querySelectorAll<HTMLButtonElement>('[data-emo]').forEach((b) => b.classList.toggle('on', b.dataset.emo === emo.current?.id));
    const lip = avatar.lip.out;
    ($('lip-level') as HTMLElement).style.width = `${lip.level * 100}%`;
    $('lip-vis').textContent = lip.active ? lip.viseme : `${st.str.mouth}（未播放）`;
    $('lip-zcr').textContent = lip.zcr.toFixed(3);
    $('lip-cen').textContent = `${lip.centroid.toFixed(0)} Hz`;
    const life = avatar.life;
    $('life-sec').textContent = `${life.activeSecondary} / ${life.cfg.max_concurrent_secondary}` + (life.active.length ? `（${life.active.map((a) => ACTION_CN[a.kind]).join('、')}）` : '');
    $('life-energy').textContent = life.energy.toFixed(2);
    ($('life-energy-bar') as HTMLElement).style.width = `${life.energy * 100}%`;
    const logEl = $('life-log');
    const top = life.events.slice(0, 8).map((e) => `${(e.t / 1000).toFixed(1)}s ${e.label}`).join('\n');
    if (logEl.dataset.v !== top) { logEl.dataset.v = top; logEl.replaceChildren(...life.events.slice(0, 8).map((e) => h('li', {}, `${(e.t / 1000).toFixed(1)}s  ${e.label}`))); }
    for (const m of store.rig.modules) {
      const id = m.name === 'WHISKERS' ? `${m.name}_${m.sublayer}` : m.name;
      const { ready, total } = moduleReadiness(store, m);
      const cell = document.getElementById(`ly-ready-${id}`);
      if (cell) cell.textContent = store.mode === 'master' ? `占位（0/${total}）` : `${ready}/${total}`;
      const ops = renderer.ops.filter((o) => o.id === id);
      const fc = document.getElementById(`ly-frame-${id}`);
      if (fc) fc.textContent = ops.map((o) => `${o.frame}${o.asset && store.mode !== 'master' ? (o.approx ? '≈' : '') : '◌'}`).join(' ');
    }
    const fmt = (v: number | string) => (typeof v === 'number' ? v.toFixed(2) : v);
    $('channels').textContent = [...Object.entries(st.num), ...Object.entries(st.str)].map(([k, v]) => `${k.padEnd(14)} ${fmt(v)}`).join('\n');
    $('pf-dirty').textContent = `${pf.dirty.length} 块，${pf.dirtyArea} px（${((pf.dirtyArea / 129600) * 100).toFixed(1)}% 屏）`;
    $('pf-40').textContent = `${pf.spiMs40.toFixed(1)} ms`;
    $('pf-80').textContent = `${pf.spiMs80.toFixed(1)} ms`;
    $('pf-ops').textContent = `${pf.drawn} 张素材，${pf.approx} 张近似，${pf.placeholders} 个占位`;
  };
}
