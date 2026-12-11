#!/usr/bin/env node
/**
 * Android 端静态图密度修正注入器（幂等）。
 *
 * 为什么需要它：本工程的 android/ 原生工程**不入版本控制**（.gitignore 排除整个 android 目录），
 * 而 RN 工具链把 JS 静态图固定打在 drawable-mdpi（1x）→ 高密度屏回退 mdpi 后，
 * BitmapDrawable 固有尺寸被算成极小值，Image 的 resizeMode="cover" 裁切后只剩图片局部
 * （现象：首页 hero 丢了小泡泡猫，Web 端正常）。修复点必须在原生工程侧，
 * 故用本脚本把修正逻辑幂等地注入 android/app/build.gradle：
 *   复制一份无密度限定（nodpi）的静态图变体 → 系统不再按密度缩放，裁切语义与 Web 端一致。
 *
 * 触发时机：pnpm install 的 postinstall（原生工程重新生成后自动补回），或手动
 *   pnpm android:patch-assets
 *
 * 行为约定：
 *   - android/app/build.gradle 不存在（原生工程未生成）→ 打印提示并成功退出，不阻塞安装；
 *   - 已含标记（CopyReactAssetsToNodpi）→ 跳过（幂等，可重复执行）；
 *   - 找不到锚点 "dependencies {" → 报错退出（原生工程结构变了，需人工介入，避免静默回归）。
 */
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const HERE = dirname(fileURLToPath(import.meta.url));
const ROOT = join(HERE, '..');
const GRADLE_FILE = join(ROOT, 'android', 'app', 'build.gradle');
const TEMPLATE_FILE = join(HERE, 'templates', 'android-nodpi-assets.gradle.txt');
const MARKER = 'CopyReactAssetsToNodpi';
const ANCHOR = 'dependencies {';

if (!existsSync(GRADLE_FILE)) {
    console.log('[patch-android-nodpi-assets] 未找到 android/app/build.gradle（原生工程未生成），跳过注入');
    process.exit(0);
}

const source = readFileSync(GRADLE_FILE, 'utf8');

if (source.includes(MARKER)) {
    console.log('[patch-android-nodpi-assets] 已包含 nodpi 静态图修正，跳过注入');
    process.exit(0);
}

const anchorIndex = source.indexOf(ANCHOR);
if (anchorIndex < 0) {
    console.error(
        `[patch-android-nodpi-assets] 未找到锚点 "${ANCHOR}"，无法安全注入；` +
            '请人工检查 android/app/build.gradle 并加入 scripts/templates/android-nodpi-assets.gradle.txt 的内容',
    );
    process.exit(1);
}

const block = readFileSync(TEMPLATE_FILE, 'utf8').trimEnd();
const patched = `${source.slice(0, anchorIndex)}${block}\n\n${source.slice(anchorIndex)}`;
writeFileSync(GRADLE_FILE, patched, 'utf8');
console.log('[patch-android-nodpi-assets] 已向 android/app/build.gradle 注入 nodpi 静态图修正');
