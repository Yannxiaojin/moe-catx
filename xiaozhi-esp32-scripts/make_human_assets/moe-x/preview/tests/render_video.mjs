// 逐帧渲染：仿真时钟每帧精确前进 1000/FPS 毫秒，主形象和对位图层用同一份状态各画一张，保证视频没有掉帧
// 用法（先 npm run dev，再在 preview 目录）：mkdir -p frames && node tests/render_video.mjs 30 40；然后用 ffmpeg 把 frames/m_*.png（主形象）和 t_*.png（对位图层）按 30 帧合成视频
import { createRequire } from 'node:module';
import { writeFileSync } from 'node:fs';
const { chromium } = createRequire(process.execPath.replace(/bin\/node$/, 'lib/node_modules/'))('playwright');
const FPS = +process.argv[2], SECS = +process.argv[3];
const b = await chromium.launch(); const page = await b.newPage({ viewport: { width: 1400, height: 1000 } });
await page.goto('http://127.0.0.1:5173/');
await page.waitForFunction(() => window.paopao && paopao.app.perf.frames > 10 && paopao.face.ready);
await page.evaluate(() => {
  const { avatar, renderer, store } = paopao;
  window.__upd = avatar.update.bind(avatar); window.__rnd = renderer.render.bind(renderer);
  avatar.update = () => {}; renderer.render = () => {};
  store.mode = 'master';
  window.__c = [0, 1].map(() => { const c = document.createElement('canvas'); c.width = c.height = 360; return c; });
  window.__t = performance.now();
});
const N = FPS * SECS, B = 30;
for (let i = 0; i < N; i += B) {
  const imgs = await page.evaluate(({ n, dt }) => {
    const { store } = paopao, out = [];
    for (let k = 0; k < n; k++) {
      window.__t += dt; window.__upd(dt, window.__t);
      const st = paopao.avatar.state;
      store.mode = 'master'; window.__rnd(window.__c[0].getContext('2d'), st, false);
      store.mode = 'test'; window.__rnd(window.__c[1].getContext('2d'), st, false);
      store.mode = 'master';
      out.push(window.__c.map((c) => c.toDataURL('image/png').slice(22)));
    }
    return out;
  }, { n: Math.min(B, N - i), dt: 1000 / FPS });
  imgs.forEach(([a, c], k) => { writeFileSync(`frames/m_${String(i + k).padStart(5, '0')}.png`, Buffer.from(a, 'base64')); writeFileSync(`frames/t_${String(i + k).padStart(5, '0')}.png`, Buffer.from(c, 'base64')); });
}
const ev = await page.evaluate(() => paopao.avatar.life.events.map((e) => `${(e.t / 1000).toFixed(1)} ${e.label}`).reverse());
console.log(ev.join(';'));
await b.close();
