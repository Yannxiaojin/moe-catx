// 母版五官变化检查（需先 npm run dev）：node tests/face_check.mjs [输出目录]
// 1) 全部表情稳定后 + 闭眼，拼成 emotions.png；
//    另存每张 360×360 帧到 frames_360/；
// 2) 几组表情过渡，按进入时长 0/20/40/60/100% 取帧，拼成 transitions.png；
// 3) 身体不动：所有情绪的进入、高峰、退出过程，每 20ms 一帧，和母版比较“脸部以外”的像素，必须完全一致。
import { createRequire } from 'node:module';
import fs from 'node:fs';
const { chromium } = createRequire(process.execPath.replace(/bin\/node$/, 'lib/node_modules/'))('playwright');
const out = process.argv[2] ?? 'test-results/face';
fs.mkdirSync(out, { recursive: true });
const b = await chromium.launch(); const page = await b.newPage({ viewport: { width: 1400, height: 1000 } });
const errs = []; page.on('pageerror', (e) => errs.push(String(e))); page.on('console', (m) => m.type() === 'error' && errs.push(m.text()));
await page.goto('http://127.0.0.1:5173/');
await page.waitForFunction(() => window.paopao && paopao.app.perf.frames > 10 && paopao.face.ready, null, { timeout: 20000 });
const res = await page.evaluate(async () => {
  const { avatar, renderer, dctx, face } = paopao;
  for (const k of Object.keys(avatar.life.enabled)) avatar.life.enabled[k] = false;
  avatar.emotions.holdLoop = true; avatar.speed = 0;
  renderer.showPlaceholders = false; // 心灯明暗、晕圈等占位示意不算五官，检查时关掉
  const step = (ms) => { avatar.speed = 1; avatar.update(ms, performance.now()); avatar.speed = 0; renderer.render(dctx, avatar.state, false); };
  const settle = (ms) => { for (let t = 0; t < ms; t += 10) step(10); };
  const E = (id) => avatar.emotions.list.find((e) => e.id === id);
  const name = (id) => (id ? E(id).name : '母版');
  // 脸部范围：眼睛、眉毛（含移动余量）、嘴、腮红、眼泪
  const M = face.meta, zone = new Uint8Array(360 * 360);
  const rect = (x, y, w, h, pad = 0) => { for (let yy = Math.max(0, Math.floor(y - pad)); yy < Math.min(360, Math.ceil(y + h + pad)); yy++) for (let xx = Math.max(0, Math.floor(x - pad)); xx < Math.min(360, Math.ceil(x + w + pad)); xx++) zone[yy * 360 + xx] = 1; };
  for (const e of Object.values(M.eyes)) { for (const im of [e.bg, e.lash, e.arc]) rect(im.x, im.y, im.w, im.h, 12); rect(e.x0 - 8, e.B[0], e.U.length + 16, 40); }
  for (const br of Object.values(M.brows)) rect(br.x, br.y, br.w, br.h, 9);
  // 表情图里取的眉毛（生气的倒八字眉比母版眉毛低很多）也算脸，连同母版眉毛移过去、转过去扫过的范围
  for (const fx of Object.values(M.brow_fx ?? {})) for (const [s, br] of Object.entries(fx)) {
    const m = M.brows[s], x0 = Math.min(m.x, br.x), y0 = Math.min(m.y, br.y);
    rect(x0, y0, Math.max(m.x + m.w, br.x + br.w) - x0, Math.max(m.y + m.h, br.y + br.h) - y0, 9);
  }
  for (const m of Object.values(M.mouths)) rect(m.x, m.y, m.w, m.h, 1);
  for (const s of ['l', 'r']) { const [cx, cy] = M.cheeks[s]; rect(cx - M.cheeks.radius, cy - M.cheeks.radius, 2 * M.cheeks.radius, 2 * M.cheeks.radius); }
  avatar.emotions.stop(avatar.simNow); settle(2500);
  const ref = dctx.getImageData(0, 0, 360, 360).data.slice();
  const outside = () => { const d = dctx.getImageData(0, 0, 360, 360).data; let n = 0; for (let i = 0; i < zone.length; i++) { if (zone[i]) continue; const j = i * 4; if (Math.abs(d[j] - ref[j]) > 2 || Math.abs(d[j + 1] - ref[j + 1]) > 2 || Math.abs(d[j + 2] - ref[j + 2]) > 2) n++; } return n; };
  const still = [];
  for (const e of avatar.emotions.list) {
    avatar.emotions.stop(avatar.simNow); settle(2500);
    avatar.playEmotion(e.id);
    let worst = 0, frames = 0;
    for (let t = 0; t < e.enter_ms + 1500; t += 20) { settle(20); worst = Math.max(worst, outside()); frames++; }
    avatar.emotions.stop(avatar.simNow);
    for (let t = 0; t < e.exit_ms + 200; t += 20) { settle(20); worst = Math.max(worst, outside()); frames++; }
    still.push({ emotion: e.name, frames, changedPixelsOutsideFace: worst });
  }
  // 全部表情
  const shots = [];
  const url = () => dctx.canvas.toDataURL('image/png');
  avatar.emotions.stop(avatar.simNow); settle(2500);
  shots.push(['母版', url()]); renderer.holdClosed = true; renderer.render(dctx, avatar.state, false); shots.push(['母版·闭眼', url()]); renderer.holdClosed = false;
  for (const e of avatar.emotions.list) {
    avatar.emotions.stop(avatar.simNow); settle(2500); avatar.playEmotion(e.id); settle(e.loop === 'none' ? e.enter_ms + e.core_ms / 2 : 2600); // 没有循环的情绪（眨眼）高峰过后会自己退出，取高峰中间
    shots.push([e.name, url()]); renderer.holdClosed = true; renderer.render(dctx, avatar.state, false); shots.push([e.name + '·闭眼', url()]); renderer.holdClosed = false;
  }
  // 过渡
  const trans = [];
  for (const [from, to] of [[null, 'EMO_01_HAPPY'], [null, 'EMO_07_ANGRY'], ['EMO_07_ANGRY', 'EMO_06_SAD'], [null, 'EMO_09_SLEEPY'], [null, 'EMO_03_LOVE'], [null, 'EMO_14_DIZZY'], ['EMO_12_LOW_BATTERY', null], ['EMO_12_LOW_BATTERY', 'EMO_15_CHARGING'], ['EMO_15_CHARGING', null]]) {
    avatar.emotions.stop(avatar.simNow); settle(2500);
    if (from) { avatar.playEmotion(from); settle(2600); }
    const dur = to ? E(to).enter_ms : E(from).exit_ms;
    if (to) avatar.playEmotion(to); else avatar.emotions.stop(avatar.simNow);
    const frames = [url()]; let t = 0;
    for (const f of [0.2, 0.4, 0.6, 1.0]) { settle(dur * f - t); t = dur * f; frames.push(url()); }
    trans.push([`${name(from)} → ${name(to)}（${dur}ms）`, frames]);
  }
  renderer.showPlaceholders = true;
  return { still, shots, trans };
});
// 拼图（浏览器里画，避免依赖 Python）
const sheet = async (title, rows, cols, crop) => page.evaluate(async ({ rows, cols, crop }) => {
  const C = 220, H = Math.round(C * crop[3] / crop[2]), L = 26;
  const n = rows.length, nr = Math.ceil(n / cols);
  const c = document.createElement('canvas'); c.width = C * cols; c.height = (H + L) * nr; const x = c.getContext('2d');
  x.fillStyle = '#111'; x.fillRect(0, 0, c.width, c.height); x.font = '15px sans-serif';
  for (let i = 0; i < n; i++) {
    const [label, u] = rows[i]; const img = new Image(); img.src = u; await img.decode();
    const X = (i % cols) * C, Y = Math.floor(i / cols) * (H + L);
    x.fillStyle = '#ddd'; if (label) x.fillText(label, X + 6, Y + 18);
    x.drawImage(img, crop[0], crop[1], crop[2], crop[3], X + 2, Y + L, C - 4, H - 4);
  }
  return c.toDataURL('image/png');
}, { rows, cols, crop });
const save = (f, u) => fs.writeFileSync(`${out}/${f}`, Buffer.from(u.split(',')[1], 'base64'));
save('emotions.png', await sheet('12', res.shots, 4, [0, 0, 360, 360]));
// 单张 360×360 帧（设备可直接用的静态图：每种表情睁眼 + 闭眼）
fs.mkdirSync(`${out}/frames_360`, { recursive: true });
res.shots.forEach(([n, u], i) => save(`frames_360/${String(i).padStart(2, '0')}_${n.replace('·', '_')}.png`, u));
save('transitions.png', await sheet('t', res.trans.flatMap(([n, fr]) => fr.map((u, j) => [j === 0 ? n : '', u])), 5, [50, 70, 260, 220]));
fs.writeFileSync(`${out}/body_still.json`, JSON.stringify(res.still, null, 1));
console.log('身体不动检查（脸部以外和母版不同的像素，取每种情绪全过程的最大值）:');
for (const s of res.still) console.log(`  ${s.emotion}: ${s.changedPixelsOutsideFace}（${s.frames} 帧）`);
console.log('控制台错误:', errs.length ? errs : '无');
await b.close();
