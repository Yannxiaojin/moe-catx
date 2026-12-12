# Moe-X 本地表情预览

本目录从原始压缩包中的 preview 工程独立复制。运行 npm ci 后，npm run dev 可启动本机预览，npm run offline 在 dist 生成可直接打开的 Moe-X表情预览.html。使用 Node.js 22 或更高版本构建可与本次预览环境保持一致。

## 说话与聆听

- 「开始说话」通过 VOICE_START 播放一段所选的中文对白，结束后自动回到待机。「说完」只停止演示对白。「回到待机」也会停止外部音频。
- 「语音聆听」是独立表情。说话时会退出之前的表情，停止轮播。选择其他表情会结束演示。
- 三段中文示例由 macOS 的 Tingting 语音在本地合成。src/engine/dialogue.json 保存 22050 Hz 单声道 PCM 和根据音频估计的字音起点。src/engine/dialogue.ts 将字音对应到原有的 12 张口型图，并设置短语重音、眉眼和视线动作。
- 导入自己的音频仍使用原有的音量与频谱分析。页面不使用麦克风。无 Web Audio 支持时，示例仅显示口型和字幕。

## 充电中

在「电源」一行选择「开始充电」，或在表情列表中选择「充电中」。双眼里四格电池依次点亮，满格后闪电和星光一起亮起。循环只演示正在充电，不读取设备电量。选择「结束充电」或「回到待机」即可退出，也可以直接切换其他表情。

执行 npm run offline 后可使用 node tests/charging_check.mjs 检查低电量切换、双眼动画和充电结束行为，环境要求同下。

## 验证

npm run typecheck 检查类型。npm run test:life 验证待机动作。已安装 Chrome 和 Playwright 的环境中，先执行 npm run offline，再用 node tests/speaking_check.mjs 检查对白、表情切换和停止行为。
