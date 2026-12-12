// 可选的自动验收脚本：先 npm run dev，再另开终端运行
//   npx -y playwright@1.56.1 install chromium   （只需一次）
//   node tests/e2e_check.mjs /tmp/paopao_shots
// 会检查：启动无报错、对位测试图层与主形象的差异、全部情绪、14 个事件、口型、正式素材导入校验。
let chromium;
try { ({ chromium } = await import('playwright')); }
catch { const { createRequire } = await import('node:module'); ({ chromium } = createRequire(process.execPath.replace(/bin\/node$/, 'lib/node_modules/'))('playwright')); }
const out = process.argv[2] || '.';
const browser = await chromium.launch({ args: ['--autoplay-policy=no-user-gesture-required'] });
const page = await browser.newPage({ viewport: { width: 1400, height: 1000 } });
const errors = [];
page.on('console', (m) => { if (m.type() === 'error' || m.type() === 'warning') errors.push(m.type() + ': ' + m.text()); });
page.on('pageerror', (e) => errors.push('pageerror: ' + e.message));
await page.goto('http://127.0.0.1:5173/');
await page.waitForFunction(() => window.paopao && window.paopao.app.perf.frames > 20);
await page.screenshot({ path: `${out}/01_master_idle.png` });
const info = await page.evaluate(() => ({ mode: paopao.store.mode, fps: paopao.app.perf.fps, test: paopao.store.readyCount('test'), manifest: paopao.store.manifest.length }));
console.log('启动', JSON.stringify(info));

// 中性对位检查：测试图层叠回去应与主形象一致
async function neutralDiff() {
  return page.evaluate(async () => {
    const { avatar, store, app } = paopao;
    for (const k of Object.keys(avatar.life.enabled)) avatar.life.enabled[k] = false;
    avatar.emotions.stop(avatar.simNow);
    app.setMode('test');
    await new Promise((r) => setTimeout(r, 2500));
    const c = document.createElement('canvas'); c.width = c.height = 360;
    const x = c.getContext('2d'); x.drawImage(store.master, 0, 0, 360, 360);
    x.globalCompositeOperation = 'source-over';
    const m = x.getImageData(0, 0, 360, 360).data;
    const d = paopao.dctx.getImageData(0, 0, 360, 360).data;
    let diff = 0, inside = 0, maxd = 0; const where = {};
    for (let j = 0; j < 360; j++) for (let i = 0; i < 360; i++) {
      if ((i - 179.5) ** 2 + (j - 179.5) ** 2 > 178 * 178) continue;
      inside++;
      const o = (j * 360 + i) * 4;
      const dd = Math.max(Math.abs(m[o] - d[o]), Math.abs(m[o + 1] - d[o + 1]), Math.abs(m[o + 2] - d[o + 2]));
      if (dd > 2) { diff++; const k = `${Math.floor(i / 40) * 40},${Math.floor(j / 40) * 40}`; where[k] = (where[k] || 0) + 1; }
      maxd = Math.max(maxd, dd);
    }
    return { inside, diff, maxd, where, state: { ...avatar.state.num } };
  });
}
const nd = await neutralDiff();
console.log('中性对位：不一致像素', nd.diff, '/', nd.inside, '最大差', nd.maxd, JSON.stringify(nd.where));
await page.screenshot({ path: `${out}/02_test_neutral.png` });

// 全部情绪：master 模式和 test 模式各截一张高峰
const emos = await page.evaluate(() => paopao.avatar.emotions.list.map((e) => e.id));
for (const mode of ['master', 'test']) {
  await page.evaluate((m) => { paopao.app.setMode(m); for (const k of Object.keys(paopao.avatar.life.enabled)) paopao.avatar.life.enabled[k] = true; }, mode);
  for (const id of emos) {
    await page.evaluate((id) => paopao.avatar.playEmotion(id), id);
    await page.waitForTimeout(1300);
    const s = await page.evaluate(() => ({ ph: paopao.avatar.emotions.phase, str: paopao.avatar.state.str, ph2: paopao.renderer.stats.placeholders }));
    await page.locator('#device').screenshot({ path: `${out}/emo_${mode}_${id}.png` });
    if (mode === 'master') console.log(id, s.ph, JSON.stringify(s.str), '占位', s.ph2);
  }
}
// 事件
await page.evaluate(() => { paopao.app.setMode('master'); paopao.avatar.emotions.stop(paopao.avatar.simNow); });
await page.waitForTimeout(1200);
const evs = ['TOUCH_LEFT','TOUCH_RIGHT','TOUCH_BACK','PICK_UP','SHAKE','TILT','VOICE_START','VOICE_END','BATTERY_LOW','CHARGING','CHARGING_END','IDLE_TIMEOUT','SLEEP_TIMEOUT'];
for (const e of evs) { await page.click(`[data-ev="${e}"]`); await page.waitForTimeout(250); }
const log = await page.evaluate(() => paopao.avatar.log.slice(0, 14).map((l) => `${l.name} → ${l.result}`));
console.log('事件日志（新→旧）:\n  ' + log.join('\n  '));
// 优先级拒绝测试：先 SAD(4)，把它改成不可打断，再请求 HAPPY(3)
const rej = await page.evaluate(() => { const a = paopao.avatar; const sad = a.emotions.list.find((e) => e.id === 'EMO_06_SAD'); sad.interruptible = false; a.playEmotion('EMO_06_SAD'); const ok = a.playEmotion('EMO_01_HAPPY'); sad.interruptible = true; return { ok, cur: a.emotions.current.id }; });
console.log('不可打断测试', JSON.stringify(rej));
await page.click('#btn-idle');
// 口型
await page.waitForTimeout(800);
await page.click('#btn-babble');
const vis = {}; const zcrs = [];
for (let i = 0; i < 60; i++) {
  await page.waitForTimeout(50);
  const s = await page.evaluate(() => ({ v: paopao.avatar.state.str.mouth, a: paopao.avatar.lip.out.active, z: paopao.avatar.lip.out.zcr, l: paopao.avatar.lip.out.level, c: paopao.avatar.lip.out.centroid }));
  vis[s.v] = (vis[s.v] || 0) + 1; zcrs.push(s.v + ':' + s.l.toFixed(2) + '/' + s.c.toFixed(0));
  if (i === 20) await page.locator('#device').screenshot({ path: `${out}/lipsync_mid.png` });
}
console.log('口型分布', JSON.stringify(vis), '过零率样本', zcrs.slice(0, 20).join(' '));
// 模拟说话是整句的，长短不定：等它播完再看（最多 15 秒）
await page.waitForFunction(() => !paopao.avatar.lip.out.active, null, { timeout: 15000 });
await page.waitForTimeout(300);
const after = await page.evaluate(() => ({ m: paopao.avatar.state.str.mouth, a: paopao.avatar.lip.out.active, log: paopao.avatar.log.slice(0, 3).map((l) => l.name) }));
console.log('播放结束后', JSON.stringify(after));
// 性能 + 检查视图截图
await page.evaluate(() => { paopao.app.inspector.dirty = true; });
await page.waitForTimeout(500);
const pf = await page.evaluate(() => ({ fps: paopao.app.perf.fps, ms: paopao.app.perf.frameMs, st: paopao.renderer.stats }));
console.log('性能', pf.fps.toFixed(1), 'fps', pf.ms.toFixed(2), 'ms', '脏区', pf.st.dirtyArea, 'SPI40', pf.st.spiMs40.toFixed(1));
await page.screenshot({ path: `${out}/03_full_page.png`, fullPage: true });
// 正式素材导入路径：把测试图层导出成 PNG 再当正式素材导入，外加一个尺寸错误的文件
const imp = await page.evaluate(async () => {
  const { store, app } = paopao;
  const files = [];
  for (const [k, a] of store.test) {
    if (/socket_mask|cheek|whisker|heart/.test(k)) continue;
    const blob = await new Promise((r) => a.img.toBlob(r, 'image/png'));
    files.push(new File([blob], k + '.png', { type: 'image/png' }));
  }
  const bad = document.createElement('canvas'); bad.width = 10; bad.height = 10;
  files.push(new File([await new Promise((r) => bad.toBlob(r))], 'mouth__open.png'));
  files.push(new File([await new Promise((r) => bad.toBlob(r))], 'random_name.png'));
  const msgs = await app.importFiles(files);
  return { n: store.readyCount('formal'), mode: store.mode, bad: msgs.filter((m) => !m.endsWith('已导入')) };
});
console.log('导入', JSON.stringify(imp));
const fd = await page.evaluate(async () => {
  const { avatar, store } = paopao;
  for (const k of Object.keys(avatar.life.enabled)) avatar.life.enabled[k] = false;
  await new Promise((r) => setTimeout(r, 2500));
  const c = document.createElement('canvas'); c.width = c.height = 360;
  const x = c.getContext('2d'); x.drawImage(store.master, 0, 0, 360, 360);
  const m = x.getImageData(0, 0, 360, 360).data, d = paopao.dctx.getImageData(0, 0, 360, 360).data;
  let diff = 0; for (let o = 0; o < m.length; o += 4) if (Math.max(Math.abs(m[o]-d[o]),Math.abs(m[o+1]-d[o+1]),Math.abs(m[o+2]-d[o+2])) > 2) diff++;
  return { diff, stats: paopao.renderer.stats.drawn };
});
console.log('正式模式中性差异像素', JSON.stringify(fd));
await page.evaluate(() => { for (const k of Object.keys(paopao.avatar.life.enabled)) paopao.avatar.life.enabled[k] = true; paopao.app.inspector.dirty = true; });
await page.waitForTimeout(3000);
const pf2 = await page.evaluate(() => paopao.renderer.stats);
console.log('分层模式脏区', pf2.dirty.length, '块', pf2.dirtyArea, 'px SPI40', pf2.spiMs40.toFixed(1), 'ms');
await page.screenshot({ path: `${out}/04_formal_page.png` });
console.log('控制台错误/警告:', errors.length ? errors.join('\n') : '无');
await browser.close();
