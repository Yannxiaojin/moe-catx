// PAOPAO 电脑预览（STEP04）入口：加载数据 → 建立素材库/角色/渲染器 → 主循环。
import { AssetStore, type ManifestFile, type SourceMode } from './engine/assets';
import { Renderer } from './engine/renderer';
import { Avatar } from './engine/state';
import { FaceRig } from './engine/face';
import type { EmotionsFile, EventRule, LifeConfig, Rig, VisualSpec } from './engine/types';
import { drawInspector } from './ui/inspector';
import { buildPanel, type AppCtl } from './ui/panel';
import { setupPreview } from './ui/preview';
import './style.css';
import './local.css';

async function json<T>(url: string): Promise<T> {
  const r = await fetch(url);
  if (!r.ok) throw new Error(`读取 ${url} 失败（${r.status}）`);
  return r.json() as Promise<T>;
}

async function main() {
  const [rig, spec, emo, life, events, manifest] = await Promise.all([
    json<Rig>('data/rig.json'),
    json<VisualSpec>('data/visual_spec.json'),
    json<EmotionsFile>('data/emotions.json'),
    json<LifeConfig>('data/life.json'),
    json<Record<string, EventRule>>('data/events.json'),
    json<{ files: ManifestFile[] }>('data/assets_manifest.json'),
  ]);

  const store = new AssetStore(rig, spec);
  await store.loadMaster('assets/master_360.png');
  await store.loadFormal(manifest.files);
  store.buildTestLayers();
  store.mode = store.readyCount('formal') > 0 ? 'formal' : 'master';

  const avatar = new Avatar(emo, life, events);
  const renderer = new Renderer(store, spec);
  // 母版五官变化素材（paopao/face/build_face.py 生成）
  const face = new FaceRig();
  await face.load('assets/face');
  renderer.face = face;

  const device = document.getElementById('device') as HTMLCanvasElement;
  const dctx = device.getContext('2d', { willReadFrequently: true })!;
  const insp = document.getElementById('inspector') as HTMLCanvasElement;
  const ictx = insp.getContext('2d')!;

  const app: AppCtl = {
    avatar, store, renderer,
    fpsCap: 30,
    zoom: 1,
    underlay: false,
    inspector: { regions: true, pivots: true, dirty: false, dim: false },
    perf: { fps: 0, frameMs: 0, frames: 0 },
    setMode(m: SourceMode) {
      store.mode = m;
      (document.getElementById('sel-mode') as HTMLSelectElement).value = m;
      avatar.addLog('素材', { master: '主形象 + 五官变化', test: '对位测试图层', formal: '正式分层素材' }[m]);
    },
    setZoom(z: number) {
      app.zoom = z;
      // 窄屏（手机）上不超过屏幕宽度，高度跟着宽度走
      device.style.width = `min(${360 * z}px, calc(100vw - 52px))`;
      device.style.height = 'auto';
    },
    async importFiles(files) {
      const msgs: string[] = [];
      for (const f of Array.from(files)) {
        if (!f.name.endsWith('.png')) { msgs.push(`${f.name}：不是 PNG，已跳过`); continue; }
        const bmp = await createImageBitmap(f);
        const err = store.addFormal(f.name, bmp);
        msgs.push(err ?? `${f.name}：已导入`);
      }
      if (store.readyCount('formal') > 0 && store.mode !== 'formal') app.setMode('formal');
      return msgs;
    },
  };
  app.setZoom(1);

  const refresh = buildPanel(document.getElementById('panel')!, app);
  const preview = setupPreview(app);

  // 测试/自动化用的钩子（只读状态 + 少量操作），不影响界面
  (window as unknown as Record<string, unknown>).paopao = { app, avatar, store, renderer, dctx, face };

  let last = performance.now(), nextDraw = 0, fpsT = last, fpsN = 0, panelT = 0;
  function frame(now: number) {
    requestAnimationFrame(frame);
    // 限帧：按固定节拍（每 1000/fpsCap 毫秒）出帧，允许提前约 4ms。
    // 以前用“距上次 ≥ 间隔才画”，60Hz 屏上 rAF 时间戳稍有抖动就会跳过一帧（间隔变 50ms），看起来像掉帧。
    const step = 1000 / app.fpsCap;
    if (now < nextDraw - 4) return;
    nextDraw = now - nextDraw > step ? now + step : nextDraw + step;
    const dt = Math.min(100, now - last);
    last = now;
    const t0 = performance.now();
    avatar.update(dt, now);
    preview();
    renderer.render(dctx, avatar.state, app.underlay);
    drawInspector(ictx, device, renderer, avatar.state, app.inspector);
    app.perf.frameMs = app.perf.frameMs * 0.9 + (performance.now() - t0) * 0.1;
    app.perf.frames++;
    fpsN++;
    if (now - fpsT >= 1000) { app.perf.fps = (fpsN * 1000) / (now - fpsT); fpsN = 0; fpsT = now; }
    if (now - panelT > 150) { refresh(); panelT = now; }
  }
  requestAnimationFrame(frame);
}

main().catch((e) => {
  console.error(e);
  document.getElementById('panel')!.innerHTML = `<p class="err">启动失败：${String(e?.message ?? e)}</p>`;
});
