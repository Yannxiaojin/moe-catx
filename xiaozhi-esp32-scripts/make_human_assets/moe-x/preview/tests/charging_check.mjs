// npm run offline 后执行 node tests/charging_check.mjs，依赖同 speaking_check.mjs。
import assert from 'node:assert/strict';
import { chromium } from 'playwright';

const browser = await chromium.launch({ channel: 'chrome', args: ['--mute-audio'] });
try {
  const page = await browser.newPage({ offline: true });
  const errors = [];
  page.on('pageerror', e => errors.push(e.message));
  await page.goto(new URL('../dist/Moe-X表情预览.html', import.meta.url).href);
  await page.waitForFunction(() => window.paopao?.face.ready && window.paopao.app.perf.frames > 1);

  const charging = 'EMO_15_CHARGING';
  const happy = 'EMO_01_HAPPY';
  const event = name => page.locator(`[data-ev="${name}"]`);
  const emotion = id => page.locator(`[data-emo="${id}"]`);
  const waitFor = (id, phase) => page.waitForFunction(([id, phase]) => {
    const e = window.paopao.avatar.emotions;
    return (e.current?.id ?? null) === id && e.phase === phase;
  }, [id, phase], { timeout: 4000 });

  // 固定整图并关闭自然眨眼和扫视，避免把待机动作误判为眼内充电动画。
  await page.check('#chk-still');
  await page.getByText('检查视图与调试设置', {exact:true}).click();
  for (const name of ['眨眼', '视线']) {
    await page.getByRole('checkbox', { name, exact: true }).uncheck();
  }
  await page.getByText('检查视图与调试设置', {exact:true}).click();
  assert.equal(await emotion(charging).innerText(), '充电中');
  assert.equal(await emotion(happy).innerText(), '开心笑');
  await event('BATTERY_LOW').click();
  await waitFor('EMO_12_LOW_BATTERY', 'core');
  await event('CHARGING').click();
  await waitFor(charging, 'loop');
  assert.equal(await page.evaluate(() => window.paopao.avatar.state.str.fx), 'charging');

  // 进入循环后分两段取样。逐眼比较 40×40 像素，排除只在刚切入时闪一下的情况。
  const changes = await page.evaluate(async id => {
    const { avatar, face, dctx } = window.paopao;
    const readEye = side => {
      const [x, y] = face.meta.eyes[side].iris_c;
      return dctx.getImageData(Math.round(x) - 20, Math.round(y) - 20, 40, 40).data;
    };
    const sides = ['l', 'r'];
    const results = [];
    for (let part = 0; part < 2; part++) {
      const baseline = sides.map(readEye);
      const peak = [0, 0];
      const start = avatar.simNow, deadline = performance.now() + 6000;
      while (avatar.simNow - start < 1700) {
        await new Promise(resolve => setTimeout(resolve, 110));
        if (performance.now() > deadline) throw Error('充电时预览时钟停止');
        if (avatar.emotions.current?.id !== id || avatar.emotions.phase !== 'loop') {
          throw Error('未结束充电就退出了循环');
        }
        sides.forEach((side, i) => {
          const a = baseline[i], b = readEye(side);
          let pixels = 0;
          for (let j = 0; j < a.length; j += 4) {
            if (Math.max(Math.abs(a[j] - b[j]), Math.abs(a[j+1] - b[j+1]),
              Math.abs(a[j+2] - b[j+2])) >= 20) pixels++;
          }
          peak[i] = Math.max(peak[i], pixels);
        });
      }
      results.push(peak);
    }
    return results;
  }, charging);
  for (const [i, [left, right]] of changes.entries()) {
    assert(left >= 20 && right >= 20, `第 ${i+1} 段充电动画变化不足，左眼 ${left}，右眼 ${right} 像素`);
  }
  console.log('低电量切入持续充电，两段采样的左右眼变化像素数', changes);
  await event('CHARGING_END').click();
  await waitFor(null, 'idle');
  await emotion(charging).click();
  await waitFor(charging, 'loop');
  await page.click('#btn-idle');
  await waitFor(null, 'idle');

  // 在开心笑期间收到结束充电事件，也不能打断开心笑。
  await emotion(happy).click();
  await waitFor(happy, 'core');
  assert(await event('CHARGING_END').isDisabled());
  await page.evaluate(() => window.paopao.avatar.fire('CHARGING_END'));
  await waitFor(happy, 'core');
  assert.equal(await page.evaluate(() => window.paopao.avatar.state.str.fx), 'happy');
  await waitFor(null, 'idle');
  assert.deepEqual(errors, []);
  console.log('已验证结束充电、直接选择充电中、回到待机和开心笑独立播放');
} finally {
  await browser.close();
}
