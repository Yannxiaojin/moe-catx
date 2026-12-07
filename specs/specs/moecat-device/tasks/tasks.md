# moecat-device · 任务清单（tasks.md）

> 组件：moecat-device；当前在途需求：`20261202_device-info-align`（我的设备界面按原型补齐信息展示）。
> 六要素：输入 / 输出 / 不变量 / 验收点(回链 AC) / 文件范围 / 验证命令。
> 事实源：`specify/spec.md` F-10 / AC-42~AC-48 + `specify/integration-test.md` IP-19/IT-19；契约已冻结于批次 `20261202_device-info-align-02`。
> **范围边界**：仅 mobile 子工程展示层；server / embedded2 / 协议 / DB 零改动、零 DDL、零 vp-config。
> **跨工程基线**：mobile `AGENTS.md` 无「跨工程基线」小节，按 I-5 只核对工程特有条款；红线见各任务「不变量」（零色值字面量、零文案字面量、页面事件直调语义函数、端口隔离）。

## 20261202_device-info-align 我的设备界面按原型补齐信息展示
本需求目标：详情屏按原型补齐设备卡（头像/在线/电量条/充电状态词）/ OTA 信息卡 / 七行信息卡 / 保留解绑，充电文本仅状态词无容量
本需求独立验证：`pnpm jest __tests__/device __tests__/it/DeviceInfoDisplayIT.test.tsx -q` 全绿 + `npx tsc --noEmit` 零新增错误 + `pnpm web:build` 通过

- [x] T25 [P] 新增文案键（zh/en）与 `device.detail.*` 键集登记：battery.unknown / charging（仅「充电中」）/ not_charging（仅「未充电」）/ ota.title / ota.desc / ota.notice / info.name / info.btname（蓝牙名称；键名避让 IP-8 蓝牙禁词红线）/ info.wifi / info.model / info.firmware / info.id / devmode / unknown
  - 输入: UI-CHA-05/07 文案键清单（充电文本无容量）；输出: i18n schema 键集 + zh/en 两译文齐备；不变量: 零文案字面量落页面、既有 device.* 键零改动、zh/en 键集一一对应；验收点: ↔ AC-42（充电文本无容量）、AC-48（零文案字面量）；文件范围: 允许 `xiaozhi-esp32-mobile/src/moecat/device/i18n-entries.ts`、`src/moecat/i18n/schema.ts`、`src/moecat/i18n/locales/zh.ts`、`src/moecat/i18n/locales/en.ts`；禁止改其它组件 i18n；验证命令: `cd xiaozhi-esp32-mobile && npx tsc --noEmit`
  - 依赖: 无
- [x] T26 [P] 新增 `device.info.avatar` 头像资源登记：复制原型 `ai-hero.jpg` 为移动端资源并在 `assets/registry.entries.ts` 用 ESM import 登记（owner=20261202_device-info-align）
  - 输入: DEC-2 裁定（专属登记项，不复用 home.hero）；输出: 资源文件 + 一条 registerAsset 登记行；不变量: 零硬编码图片路径、复用既有 ESM import 口径、不触碰 home/ai 资源登记行；验收点: ↔ AC-43（资源登记项存在）；文件范围: 允许 `xiaozhi-esp32-mobile/src/assets/images/device/`（新增图片）、`src/moecat/assets/registry.entries.ts`（追加一行）；禁止改其它登记行；验证命令: `cd xiaozhi-esp32-mobile && npx tsc --noEmit`
  - 依赖: 无
- [x] T27 单元测试先红：按 AC-42~AC-48 在 `src/moecat/device/__tests__/` 对应用例文件新增带 AC 号的测试方法（测试名含 `AC-42`…`AC-48`），覆盖电量/在线/充电字段与边界、头像登记、七行行序、OTA 版本与无升级按钮、无恢复出厂、既有交互零回退、零字面量；先跑确认失败
  - 输入: F-10 AC 判定句 + IT-19 断言分组；输出: 失败态单测（红）；不变量: 断言到文本值/行序/节点数层，不用浅断言；一条用例一个失败原因；测试名带 AC 号可 grep；验收点: ↔ AC-42~AC-48（先红）；文件范围: 允许 `xiaozhi-esp32-mobile/src/moecat/device/__tests__/DeviceDetail.test.tsx`（新增或扩展）、`__tests__/` 镜像目录；禁止改生产码；验证命令: `cd xiaozhi-esp32-mobile && pnpm jest src/moecat/device/__tests__/DeviceDetail.test.tsx -q`（期望红）
  - 依赖: 无（TDD 先红，与 T25/T26 文件不重叠）
- [x] T28 IT-19 集成测试先红：`__tests__/it/DeviceInfoDisplayIT.test.tsx` 六组断言（经 Comm(sim) 真推送帧注入分区 → DeviceDetail 渲染），覆盖分区字段到达/未知态/七行双源拼接/OTA 无升级按钮/无恢复出厂/既有交互零回退；先跑确认失败
  - 输入: integration-test.md IP-19/IT-19 断言；输出: 失败态 IT（红）；不变量: 真装配 Store→Comm(sim)→Navigator→DeviceDetailScreen，帧经真实通道注入、不直写分区、不桩掉 store；验收点: ↔ IP-19 / IT-19（先红）；文件范围: 允许 `xiaozhi-esp32-mobile/__tests__/it/DeviceInfoDisplayIT.test.tsx`；禁止改生产码与既有 IT；验证命令: `cd xiaozhi-esp32-mobile && pnpm jest __tests__/it/DeviceInfoDisplayIT.test.tsx -q`（期望红）
  - 依赖: 无（TDD 先红）
- [x] T29 实现 `DeviceDetailScreen.tsx` 四块展示（转绿）：设备卡（头像 Image + 名称 + 在线徽标 + 电量进度条/百分比 + 充电文本仅状态词）、OTA 信息卡（版本/说明/提示，无升级按钮）、七行信息卡（名称/蓝牙/Wi-Fi/型号/固件/ID/开发者模式→DevMode）、底部解绑保留；读取机制层 `device` 分区既有字段（online/battery/charging/model/version/mac）只读、零新增字段、零请求
  - 输入: T25 文案键 + T26 头像资源 + F-10 设计；输出: 按原型补齐的详情屏；不变量: 既有切换按钮/名称编辑/解绑/唤醒词角色只读零回退（AC-47）；充电文本仅「充电中/未充电」无容量（AC-42）；蓝牙/Wi-Fi 无数据源显示未知态不写死演示值（AC-44）；零色值字面量、零文案字面量；本组件对 `device` 分区写入数 0；验收点: ↔ AC-42~AC-48 + IT-19（六组断言转绿）；文件范围: 允许 `xiaozhi-esp32-mobile/src/moecat/device/DeviceDetailScreen.tsx`；禁止改其它屏/机制层/服务端；验证命令: `cd xiaozhi-esp32-mobile && pnpm jest src/moecat/device/__tests__/DeviceDetail.test.tsx __tests__/it/DeviceInfoDisplayIT.test.tsx -q && npx tsc --noEmit && pnpm web:build`
  - 依赖: T25, T26, T27, T28
- [x] T30 回填 IT-19 测试类 + 完工自检：在 `integration-test.md` IT-19 回填实际测试类路径，跑 device 单测 + IT 全绿、`npx tsc --noEmit` 与 `pnpm web:build` 通过，阶段 C 证据快照落 review/
  - 输入: T29 实现 + T27/T28 测试；输出: 全绿证据 + IT 回填 + 变更桥状态 done；不变量: 既有 IT 零回归、不弱化断言、测试类真实存在；验收点: ↔ IP-19/IT-19 + AC-42~48 全覆盖；文件范围: 允许 `specs/specs/moecat-device/specify/integration-test.md`、`specs/specs/moecat-device/review/`；禁止改 spec 契约正文；验证命令: `cd xiaozhi-esp32-mobile && pnpm jest __tests__ -q && npx tsc --noEmit && pnpm web:build`
  - 依赖: T29

可并行组：{T25, T26, T27, T28}（文件范围互不重叠）；依赖顺序：T25, T26, T27, T28 → T29 → T30
批次排布：批1 = T25/T26/T27/T28 并行（地基 + 测试先红）→ 批2 = T29 实现转绿 → 批3 = T30 回填与自检

## 20261202_device-info-align 第二轮（原型全保真 + 升级/恢复出厂，batchId -03）
本需求目标：详情屏第二版 + App 侧两链路 + 服务端三接口/命令下发/版本落库。
本需求独立验证：jest + IT-19/IT-20 + server pytest 全绿、tsc 与 web build 通过。
- [x] T31 [P] 单测先红：AC-44/45/46/49~55 派生（名带 AC 号）落 `xiaozhi-esp32-mobile/src/moecat/device/__tests__/`；验收点↔AC-44~55；文件范围仅该目录；验证命令 jest 定向（失败）。
- [x] T32 [P] IT-20 先红：`__tests__/it/DeviceMaintenanceIT.test.tsx`（≥15 断言，真装配 sim 通道+分区）；验收点↔IP-20/IT-20；验证命令 jest 定向（失败）。
- [x] T33 [P] 文案键：`src/moecat/device/i18n-entries.ts`+`locales/{zh,en}.ts` 补第二轮 10 键、退役废止键；验收点↔AC-48；验证命令 tsc+grep。
- [x] T34 接口封装：`src/moecat/device/api.ts` 新增 `getDeviceFirmware/triggerDeviceUpgrade/factoryResetDevice`（统一响应体，S-4.1~3）；验收点↔AC-52/53/55；验证命令 jest+tsc。
- [x] T35 详情屏第二版 UI：`DeviceDetailScreen.tsx` 信息卡六行+次要分组+OTA 立即升级按钮（无新版禁用）+底部并列恢复出厂/解绑+名称行箭头+Wi-Fi 更换占位；硬件卡/卡头/蓝牙行/角色编辑图标零节点；验收点↔AC-44/45/46/49/50/51；依赖 T33；验证命令 jest+tsc+build。
- [x] T36 维护交互：升级触发→进行态→订阅 `device` 分区 upgrade 字段终态（success 重查/failed 回弹）+10 分钟兜底；恢复出厂二次确认→恰一次调用→受理提示；验收点↔AC-52~55；依赖 T34/T35/moecat-app/T47；验证命令 jest+IT-20。
- [x] T37 回填 IT-20 类名+完工自检：单测+IT 全绿、tsc+web build；依赖 T31~T36；验证命令全量。
- [x] T38 [P] 服务端迁移地基：`sql/migrations/V20261203100000__add_devices_model_firmware_version.sql`（两可空 ALTER）+`sql/schema.sql`+`core/user/models.py` Device 两列；禁 Python 手工 DDL/create_all；验收点↔DM-1；文件范围仅三文件；验证命令迁移 pytest 临时库。
- [x] T39 [P] 服务端单测先红：`tests/test_device_maintenance.py`（S-4.1~3 响应体/错误码/归属/下发/转发+OTA POST 落库，名带 AC 号）先跑失败；验收点↔AC-52/53/55；验证命令 pytest 临时库+空闲端口。
- [x] T40 服务端实现：`core/user/device_maintenance_handler.py`+`core/http_server.py` 路由（含 OPTIONS）+`core/api/ota_handler.py` 落库+future/timeout 下发+上行帧转 App `ota` 推送；验收点↔API-CHA-09；依赖 T38/T39；验证命令 pytest 定向。
- [x] T41 服务端回填+全绿：pytest 全量+生产路由表回归断言；依赖 T40；验证命令 pytest。
依赖顺序：T31/T32/T33/T38/T39→T34/T35→T36→T37；T38/T39→T40→T41。可并行组：{T31,T32,T33,T38,T39}。

## 20261204_device-detail-align 设备详情屏按原型第二轮对齐
本需求目标：⑤ 验收四点纠偏——信息卡行样式逐元素对齐原型（AC-56）、Wi-Fi「更换」真接线 Pair2（AC-50）、删次要分组三行（AC-31/32/51 废止）、设备卡电量条/充电文案样式对齐（AC-42 改写）；服务端/协议/DB 零改动
本需求独立验证：cd xiaozhi-esp32-mobile && npx jest src/moecat/device __tests__/it/DeviceInfoDisplayIT.test.tsx --silent 全绿 + npx tsc --noEmit 零新增 + pnpm web:build 通过

- [x] T22 SPEC 回流地基：requirement.md + spec.md（F-CHA-10/F-10 v3/AC 改写与废止/AC-56/P-8/SC-1）+ ui.md（UI-CHA-10 + 键集增删）+ design.md（D-CHA-11）+ integration-test.md（TC-CHA-10/IT-19 九组断言）+ loop-state + changes.md 台账行
  - 输入: 用户四点纠偏 + DeviceInfo.dc.html 原型取证；输出: 五份增量齐备；不变量: 蓝牙名称行删除维持、唤醒词/角色设置能力归 AI 页签不受影响、无容量（CHK-5）维持；验收点: ↔ F-CHA-10；文件范围: 仅 specs/；验证命令: grep AC-56 specs/specs/moecat-device/specify/spec.md
  - 依赖: 无
- [x] T23 删次要分组卡：DeviceDetailScreen 移除唤醒词/角色/状态三行与分组容器（AC-49 断言节点数 0）；退役键 device.detail.wake_word/device.detail.status（zh/en/i18n-entries 同步），role.entry.label 不动
  - 输入: T22 + AC-49/AC-51 废止；输出: 详情屏只留信息卡六行 + 各块；不变量: 名称编辑/切换/解绑三交互零回退（AC-47）；验收点: ↔ AC-49；文件范围: DeviceDetailScreen.tsx、locales、i18n-entries.ts；验证命令: npx jest src/moecat/device --silent
  - 依赖: T22
- [x] T24 Wi-Fi 行真接线 + 行样式改版：Wi-Fi 行点击 → navigateTo('Pair2')、值取 currentSsid()（null→未知态）、行尾「更换」accent 小字（新键 device.detail.wifi.change，退役 change_todo）；信息卡行样式对齐原型（行高 46/分隔线/常规字重/Fredoka 值字体，AC-56）；设备卡电量条 6px 渐变（CardGradient + tokens.home.batteryFill）/百分比 Fredoka 600/充电文案独立行 12px（AC-42）
  - 输入: T22 + AC-50/AC-56/AC-42；输出: 对齐原型 DeviceInfo.dc.html；不变量: 零色值字面量（全取 tokens）、Wi-Fi 值不写死演示值、点击导航零请求；验收点: ↔ AC-50/AC-56/AC-42；文件范围: DeviceDetailScreen.tsx、locales、i18n-entries.ts；验证命令: npx jest src/moecat/device --silent
  - 依赖: T23
- [x] T25 测试更新与全量回归：DeviceInfoDisplayIT 断言改写为第三版 9 组（含 AC-49 节点数 0/AC-50 Pair2 跳转/AC-56 样式机判）；DeviceDetail 单测随删行与键退役同步改写；旧断言扫描修复；全量回归与基线对比零新增失败 + tsc 零新增 + web:build；tasks 勾选/IT 回填/loop-state 置交付
  - 输入: T23/T24；输出: 全绿证据；不变量: 不弱化断言；验收点: ↔ AC-42~AC-50/AC-56 全覆盖；文件范围: __tests__/it/DeviceInfoDisplayIT.test.tsx、src/moecat/device/__tests__/、specs 回填；验证命令: cd xiaozhi-esp32-mobile && npx jest src/moecat/device __tests__/it/DeviceInfoDisplayIT.test.tsx --silent && npx tsc --noEmit && pnpm web:build
  - 依赖: T24
## 20261204_home-entry-pairing 新设备入口统一 Pair1
本需求目标：helper 空台账分支与详情页/切换页「注册新设备」入口目标由 DeviceRegister 改为 Pair1；非空分发路径零改动
本需求独立验证：`cd xiaozhi-esp32-mobile && node_modules/.bin/jest src/moecat/device/__tests__/DeviceNav.test.tsx src/moecat/device/__tests__/DeviceSwitch.test.tsx src/moecat/device/__tests__/DeviceDetail.test.tsx __tests__/it/DeviceNavIT.test.tsx -q && node_modules/.bin/tsc --noEmit` 全绿

- [x] T42 [P] 单测先红：AC-1 空台账分发目标改 `Pair1`——`src/moecat/device/__tests__/DeviceNav.test.tsx` 两处「拉取成功空列表」「拉取失败+镜像空」期望由 DeviceRegister 改 Pair1；保留非空两态断言零改动
  - 输入: spec.md AC-1 / integration-test.md 单元测试落点注记；输出: 失败态单测（红）；不变量: 不改生产码、每次先拉取与非空 DeviceDetail 断言零改动、测试名带 AC-1；验收点: ↔ AC-1（先红）；文件范围: 允许 `xiaozhi-esp32-mobile/src/moecat/device/__tests__/DeviceNav.test.tsx`；禁止改生产码；验证命令: `cd xiaozhi-esp32-mobile && node_modules/.bin/jest src/moecat/device/__tests__/DeviceNav.test.tsx -q`（期望红）
  - 依赖: 无
- [x] T43 [P] 单测先红：AC-24 切换页「注册新设备」目标改 `Pair1`——`src/moecat/device/__tests__/DeviceSwitch.test.tsx` 的 AC-24 用例期望由 DeviceRegister 改 Pair1
  - 输入: spec.md AC-24；输出: 失败态单测（红）；不变量: 不改生产码、文案键 device.detail.add 复用不变；验收点: ↔ AC-24（先红）；文件范围: 允许 `xiaozhi-esp32-mobile/src/moecat/device/__tests__/DeviceSwitch.test.tsx`；禁止改生产码；验证命令: `cd xiaozhi-esp32-mobile && node_modules/.bin/jest src/moecat/device/__tests__/DeviceSwitch.test.tsx -q`（期望红）
  - 依赖: 无
- [x] T44 [P] 单测先红：AC-8 详情页空态兜底「注册新设备」目标改 `Pair1`——`src/moecat/device/__tests__/DeviceDetail.test.tsx` 增/改带 AC-8 号的按压断言（testID `device-detail-empty-register` → Pair1）；详情态无常驻按钮断言零改动
  - 输入: spec.md AC-8；输出: 失败态单测（红）；不变量: 不改生产码、2026-11-18 详情态移除常驻按钮断言不回退；验收点: ↔ AC-8（先红）；文件范围: 允许 `xiaozhi-esp32-mobile/src/moecat/device/__tests__/DeviceDetail.test.tsx`；禁止改生产码；验证命令: `cd xiaozhi-esp32-mobile && node_modules/.bin/jest src/moecat/device/__tests__/DeviceDetail.test.tsx -q`（期望红）
  - 依赖: 无
- [x] T45 实现 helper 空分支转绿：`src/moecat/device/nav.ts` 空台账分发目标 `DeviceRegister` → `Pair1`，同步文件头注释；非空分支与「每次先拉取」零改动
  - 输入: T42 红用例 + AC-1；输出: helper 空分支进 Pair1；不变量: 每次先 `syncDevicesFromServer()` 拉取不回退、拉取失败按镜像空口径也进 Pair1、非空仍 DeviceDetail；验收点: ↔ AC-1；文件范围: 允许 `xiaozhi-esp32-mobile/src/moecat/device/nav.ts`；禁止改其它文件；验证命令: `cd xiaozhi-esp32-mobile && node_modules/.bin/jest src/moecat/device/__tests__/DeviceNav.test.tsx -q`
  - 依赖: T42
- [x] T46 实现详情页/切换页按钮转绿：`DeviceDetailScreen.tsx`（空态兜底按钮 `device-detail-empty-register`）与 `DeviceSwitchScreen.tsx`（`device-switch-register`）目标由 `DeviceRegister` 改 `Pair1`
  - 输入: T43/T44 红用例 + AC-8/AC-24；输出: 两处「注册新设备」按钮进 Pair1；不变量: 文案键 `device.detail.add` 零改动、零色值/文案字面量、详情态无常驻按钮零回退、**`useEffect` 空台账自动跳 `DeviceRegister`（解绑唯一设备兜底，AC-9）不在本需求范围、零改动**；验收点: ↔ AC-8, AC-24；文件范围: 允许 `xiaozhi-esp32-mobile/src/moecat/device/DeviceDetailScreen.tsx`、`DeviceSwitchScreen.tsx`；禁止改其它行为；验证命令: `cd xiaozhi-esp32-mobile && node_modules/.bin/jest src/moecat/device/__tests__/DeviceSwitch.test.tsx src/moecat/device/__tests__/DeviceDetail.test.tsx -q`
  - 依赖: T43, T44
- [x] T47 完工自检：device 定向单测 + DeviceNavIT + tsc 全绿，确认 IT 落点零新增（纯导航改写沿用 DeviceNavIT），变更桥状态同步
  - 输入: T45/T46 实现；输出: 全绿证据；不变量: 既有 IT 零回归、不弱化断言；验收点: ↔ AC-1/AC-8/AC-24 全覆盖；文件范围: 允许 `specs/specs/moecat-device/specify/integration-test.md`（回填注记）；禁止改 spec 契约正文；验证命令: `cd xiaozhi-esp32-mobile && node_modules/.bin/jest src/moecat/device/__tests__ __tests__/it/DeviceNavIT.test.tsx -q && node_modules/.bin/tsc --noEmit`
  - 依赖: T45, T46
依赖顺序：T42/T43/T44 → T45/T46 → T47。可并行组：{T42, T43, T44}。

## 20261204_home-entry-pairing 补完（阶段 C 发现：下游 IT 断言同步）
- [x] T48 下游 IT 断言同步：T45/T46 改了 helper 空分支与切换页按钮目标后，既有 IT 仍断言 DeviceRegister 导致 3 处回归——`__tests__/it/DeviceNavIT.test.tsx`（IP-3 AC1 空台账）、`__tests__/it/DeviceSwitchPageIT.test.tsx`（IP-7 AC24）、`__tests__/me/MeScreen.test.tsx`（AC-11/IT-4 空台账设备入口行）期望改 Pair1；非空路径断言零改动
  - 输入: 全量 jest 与 master 基线 diff 定位的 3 处回归；输出: 3 处 IT 断言同步 Pair1；不变量: 不弱化断言、非空台账 DeviceDetail 断言零改动、MeScreen 的 navSpy 调用次数断言零改动；验收点: ↔ AC-1/AC-24 + IP-3/IP-7/IT-4；文件范围: 允许 `xiaozhi-esp32-mobile/__tests__/it/DeviceNavIT.test.tsx`、`__tests__/it/DeviceSwitchPageIT.test.tsx`、`__tests__/me/MeScreen.test.tsx`；禁止改生产码；验证命令: `cd xiaozhi-esp32-mobile && node_modules/.bin/jest __tests__/it/DeviceNavIT.test.tsx __tests__/it/DeviceSwitchPageIT.test.tsx __tests__/me/MeScreen.test.tsx --silent`
  - 依赖: T45, T46
- [x] T49 补完：DeviceRegisterRoleIT 来源样本一适配——切换页「注册新设备」按钮已改 Pair1（由 DeviceSwitchPageIT 单独验入口目标），本 IT 验证的是「注册成功 goBack 回来源屏」，来源样本一改由切换页栈上 navigateTo('DeviceRegister') 直达注册屏，保留「详情→切换页→注册屏→回切换页」返回路径语义
  - 输入: 全量回归发现的 AC20 用例失败（入口目标改 Pair1 后该 helper 无法直达注册屏）；输出: helper 改导航直达，返回路径断言零改动；不变量: 不弱化 AC-20 断言、不改生产码；验收点: ↔ AC-20 + IP-8；文件范围: 允许 `xiaozhi-esp32-mobile/__tests__/it/DeviceRegisterRoleIT.test.tsx`；禁止改生产码；验证命令: `cd xiaozhi-esp32-mobile && node_modules/.bin/jest __tests__/it/DeviceRegisterRoleIT.test.tsx --silent`
  - 依赖: T46
