# Moe-X 泡泡猫表情

双击 [Moe-X表情预览.html](./Moe-X表情预览.html) 可离线查看 15 种表情和三段中文对白。在 GitHub 上请先下载该文件，再用浏览器打开。选择「开始充电」能看到双眼电池逐格点亮，选择「结束充电」回到待机。

![充电中](./Moe-X充电中.png)

本目录收录 2026-12-12 版的表情母版、五官导出脚本、预览源码和离线页面。母版与口型图在 `face/`，运行所需的图层和数据在 `preview/public/`。原包的硬件资料、历史对比图、旧样片和测试输出未纳入。

## 音箱和 App

现有 `paopao` 主题沿用 360 × 360 的 rig/v3 格式。设备保留了兼容用的 `WINK`，所以服务端清单中有 16 个表情 ID。App 读取清单中的中文名称和缩略图，点击「充电中」时发送 `CHARGING`。音箱需要先装有新版资源包才能识别该 ID。

- 两眼共用 11 帧充电图，按约 2.4 秒的周期循环。电池格是动画示意，不表示真实电量。资源包支持按名播放，未改动插拔电源事件、时钟、睡眠模式或表情临时接管时长。
- 预览对白按预设字音切换口型。音箱沿用现有语音能量驱动，在 12 张口型之间切换。说话时隐藏静态嘴型，结束后恢复。聆听和低电量仍可独立调用。
- 表情源、固件出厂槽和服务端分别保存同一份 `emote.bin`。更新 Git 仓库不会向已连接的音箱写入资源。

## 重新生成

以下命令从本目录执行。建议使用 Node.js 22 或更新版本、Python 3。两个浏览器测试使用本机 Chrome。

```sh
cd preview
npm ci
npm run offline
cp dist/Moe-X表情预览.html ../
npm run test:life
node tests/charging_check.mjs
node tests/speaking_check.mjs
node scripts/export-paopao.mjs
cd ../..
```

此时位于 `make_human_assets/`。下列命令更新仓库里的主题源、出厂资源和服务端清单，保留已有的服务端封面。

```sh
data=../../xiaozhi-esp32-server/data
cover=$(mktemp)
cp "$data/xiaozhi/covers/paopao.png" "$cover"
python3 make_human_assets.py --theme paopao --proj ../../xiaozhi-esp32-embedded2 \
  --deploy-server-data "$data" --server-file emote --cover "$cover"
rm "$cover"
cp "$data/xiaozhi/previews/paopao/CHARGING.png" previews/paopao/
(cd human_preview && npm ci && npm run validate && npm run build)
```

需要更新设备端测试参考帧时，从 `make_human_assets/` 执行以下命令。参考帧由主题预览器独立渲染。

```sh
node human_preview/tests/render_offscreen.mjs ../../xiaozhi-esp32-embedded2/test/digital_human/data
python3 tests/make_preview_golden_pack.py
(cd ../../xiaozhi-esp32-embedded2 && bash test/run_all_host_tests.sh digital_human)
```
