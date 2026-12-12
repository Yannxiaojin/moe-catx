// 用法及依赖见 README.md。测试以无外放模式打开刚构建好的离线文件。
import assert from 'node:assert/strict';
import { chromium } from 'playwright';

const browser=await chromium.launch({ channel:'chrome', args:['--mute-audio'] });
try {
  const page=await browser.newPage({offline:true});
  const errors=[];
  page.on('pageerror',e=>errors.push(e.message));
  await page.goto(new URL('../dist/Moe-X表情预览.html',import.meta.url).href);
  const start=page.locator('[data-ev="VOICE_START"]');
  const stop=page.locator('[data-ev="VOICE_END"]');
  const idle=async()=>{
    await page.waitForFunction(()=>!window.paopao.avatar.speaking,null,{timeout:7000});
    // AudioBufferSource 的结束回调可能早于 30fps 画面刷新。
    await page.waitForFunction(()=>window.paopao.avatar.state.str.voice==='idle' &&
      window.paopao.avatar.state.str.mouth==='rest_smile',null,{timeout:600});
    assert.equal(await page.locator('#subtitle').innerText(),'');
  };
  await start.waitFor();
  for(const [i,prior] of ['语音聆听','睡觉','爱心眼'].entries()) {
    await page.getByRole('button',{name:prior,exact:true}).click();
    await page.waitForTimeout(i===1?1300:450);
    await page.selectOption('#voice-scene',String(i));
    await start.click();
    const result=await page.evaluate(async()=>{
      const a=window.paopao.avatar, mouths=new Set(), captions=new Set(), phases=new Set();
      let listening=false, paused=false, level=0;
      const start=performance.now();
      while(a.speaking && performance.now()-start<7000) {
        const p=a.voicePhase;
        phases.add(p);
        captions.add(a.caption);
        mouths.add(a.state.str.mouth);
        listening ||= a.emotions.current?.id==='EMO_11_LISTENING';
        paused ||= p==='停顿' && a.state.str.mouth==='rest_smile';
        level=Math.max(level,a.lip.out.level);
        await new Promise(requestAnimationFrame);
      }
      return {mouths:mouths.size,lines:captions.size,phases:[...phases],listening,paused,level};
    });
    assert(!result.listening && result.paused && result.mouths>=6 && result.lines>=2 && result.level>.1);
    assert(result.phases.includes('收尾'));
    await idle();
    console.log(prior,'切入说话，已验证口型、音量、停顿和自动收尾');
  }
  await page.check('#voice-muted');
  await start.click();
  await page.waitForFunction(()=>window.paopao.avatar.state.str.mouth?.startsWith('talk_'));
  await stop.click();
  await idle();
  await start.click();
  await page.locator('#btn-idle').click();
  await idle();
  assert.deepEqual(errors,[]);
} finally {
  await browser.close();
}
