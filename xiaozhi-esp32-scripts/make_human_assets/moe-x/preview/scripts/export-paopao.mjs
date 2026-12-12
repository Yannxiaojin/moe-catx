// 保留原始五官像素。双眼共用同一份充电帧，避免在设备上重复存储。
import assert from 'node:assert/strict';
import { copyFileSync, readFileSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { createCanvas } from '@napi-rs/canvas';
import { buildSync } from 'esbuild';

const root = new URL('../', import.meta.url);
const dest = new URL('../../themes/paopao/', root);
const read = url => JSON.parse(readFileSync(url, 'utf8'));
const theme = read(new URL('theme.json', dest));
const source = new URL('public/assets/face/', root);
const meta = read(new URL('face.json', source));
const speech = theme.parts.find(p => p.id === 'speech_mouth');
for (const [name, frame] of Object.entries(speech.frames)) {
  const {file, x, y, w, h} = meta.mouths[name];
  assert.equal(frame.image, 'assets/face/' + file);
  assert.deepEqual(frame.place, [x,y,w,h]);
  copyFileSync(new URL(file, source), new URL(frame.image, dest));
}

// 复用预览的绘制函数。帧名标明在源动画中的采样时刻（毫秒）。
const code = buildSync({
  entryPoints: [fileURLToPath(new URL('src/engine/charging.ts', root))],
  bundle: true, write: false, format: 'esm',
}).outputFiles[0].text;
const {drawChargingEye, CHARGE_PERIOD} = await import('data:text/javascript,' + encodeURIComponent(code));
const eyes = ['l','r'].map(side => theme.parts.find(p => p.id === 'charge_' + side));
assert.deepEqual(eyes[0].frames, eyes[1].frames);
assert.equal(theme.behaviors.find(b => b.id === 'charge_cycle').dur_ms, CHARGE_PERIOD);
for (const [key, file] of Object.entries(eyes[0].frames)) {
  const ms = Number(key.slice(3));
  assert(ms >= 0 && ms < CHARGE_PERIOD);
  const canvas = createCanvas(56, 56);
  drawChargingEye(canvas.getContext('2d'), 28, 28, 28, 1, ms);
  writeFileSync(new URL(file, dest), canvas.toBuffer('image/png'));
}
console.log('已导出', Object.keys(speech.frames).length, '张口型和', Object.keys(eyes[0].frames).length, '张充电帧');
