// 1) 把 STEP02 / STEP03 的数据文件同步到 public/，保证预览工程和规范用的是同一份数据。
//    预览工程放在 paopao/preview/ 下时，自动从 ../step02 和 ../step03 读取；找不到就保留 public/ 里已有的副本。
// 2) 扫描 public/assets/layers/，按 STEP03 资产清单生成 public/data/assets_manifest.json（哪些素材已到位）。
import { copyFileSync, existsSync, readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const pairs = [
  ['../step02/visual_spec.json', 'public/data/visual_spec.json', true],
  ['../step03/rig.json', 'public/data/rig.json', true],
  ['../step02/master_360.png', 'public/assets/master_360.png', true],
  ['../step03/资产制作清单.csv', 'public/data/asset_list.csv', true],
];
for (const [from, to, required] of pairs) {
  const src = join(root, from);
  const dst = join(root, to);
  if (existsSync(src)) {
    copyFileSync(src, dst);
    console.log(`[sync-data] ${from} → ${to}`);
  } else if (existsSync(dst)) {
    console.log(`[sync-data] 未找到 ${from}，继续使用已有的 ${to}`);
  } else if (required) {
    console.error(`[sync-data] 缺少 ${from}，也没有 ${to}，预览无法启动`);
    process.exit(1);
  }
}

// 资产清单：模块,文件名,源尺寸_1440,运行尺寸_360,导出格式,加载,优先级,状态
const csv = readFileSync(join(root, 'public/data/asset_list.csv'), 'utf8').replace(/^﻿/, '');
const rows = csv.trim().split(/\r?\n/).slice(1).map((l) => l.split(','));
const layerDir = join(root, 'public/assets/layers');
const present = new Set(existsSync(layerDir) ? readdirSync(layerDir).filter((f) => f.endsWith('.png')) : []);
const files = rows.map(([module, file, , size, , load, priority]) => {
  const [sprite, frame] = file.replace(/\.png$/, '').split('__');
  const [w, h] = size.split('×').map(Number);
  return { module, file, sprite, frame, w, h, load, priority, present: present.has(file) };
});
const unknown = [...present].filter((f) => !files.some((x) => x.file === f));
writeFileSync(join(root, 'public/data/assets_manifest.json'), JSON.stringify({ files, unknown }, null, 1));
const ready = files.filter((f) => f.present).length;
console.log(`[sync-data] 正式素材 ${ready}/${files.length} 已放入 public/assets/layers/`);
if (unknown.length) console.warn(`[sync-data] 以下文件不在资产清单里，会被忽略：${unknown.join(', ')}`);
