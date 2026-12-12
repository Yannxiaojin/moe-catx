// 视线各方向的整屏截图（需先 npm run dev）：node tests/gaze_check.mjs <输出目录> [情绪 id，如 EMO_04_STAR]
import { createRequire } from 'node:module';
import fs from 'node:fs';
const { chromium } = createRequire(process.execPath.replace(/bin\/node$/, 'lib/node_modules/'))('playwright');
const D = process.argv[2] ?? 'gaze'; fs.mkdirSync(D, { recursive: true });
const b = await chromium.launch(); const page = await b.newPage({ viewport: { width: 1400, height: 1000 } });
await page.goto('http://127.0.0.1:5173/');
await page.waitForFunction(() => window.paopao && paopao.app.perf.frames > 10 && paopao.face.ready, null, { timeout: 20000 });
const r = await page.evaluate(async (EMO) => {
  const { avatar, renderer, dctx } = paopao;
  for (const k of Object.keys(avatar.life.enabled)) avatar.life.enabled[k] = false;
  avatar.emotions.holdLoop = true; avatar.speed = 0; renderer.showPlaceholders = false;
  const step = (ms) => { avatar.speed = 1; avatar.update(ms, performance.now()); avatar.speed = 0; renderer.render(dctx, avatar.state, false); };
  for (let t = 0; t < 2500; t += 10) step(10);
  const emo = EMO; if (emo) { avatar.playEmotion(emo); for (let t = 0; t < 2600; t += 10) step(10); }
  const out = {};
  for (const [gx, gy] of [[0, 0], [5, 0], [-5, 0], [0, -4], [0, 4], [5, -4], [-5, 4], [5, 4], [-5, -4]]) {
    avatar.state.num['eye.gx'] = gx; avatar.state.num['eye.gy'] = gy;
    renderer.render(dctx, avatar.state, false);
    out[`${gx}_${gy}`] = dctx.canvas.toDataURL('image/png');
  }
  return out;
}, process.argv[3] ?? '');
for (const [k, u] of Object.entries(r)) fs.writeFileSync(`${D}/${k}.png`, Buffer.from(u.split(',')[1], 'base64'));
await b.close();
