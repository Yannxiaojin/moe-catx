# 任务清单：moecat-pairing 蓝牙配网向导（在途）

## 20261202_ble-provisioning 蓝牙配网能力

本需求目标：移动端 Pair1–4 四屏从占位变为实装，配网阶段经标准 BluFi 协议（广播名 `Xiaozhi-Blufi`、ffdhe3072/AES-CTR）直连设备下发 Wi-Fi 凭据，固件零改动。
本需求独立验证：`pnpm test` 全绿 + `npx tsc --noEmit` + `pnpm lint` 通过；四屏导航可达、凭据零明文、阶段事件只认 `wifiOk`、失败可重试、Web 不可用时提示引导，由单测（AC 号）与集成测试（IP-1~IP-4）证明。

### 准备与地基

- [ ] T1 新增 BLE 依赖与文案键集登记（准备）
  - 输入：design.md DEC-1（`react-native-ble-plx` + JS 侧 BluFi 帧）；data-model.md §3 文案键集；现有 `i18n/schema.ts`/`nav/i18n-entries.ts` 结构。
  - 输出：`package.json` 增加 `react-native-ble-plx` 依赖；`src/moecat/pairing/i18n-entries.ts` 导出 `PAIR_TEXT_KEYS`（data-model §3 全部键，**不含 remember**）；`i18n/schema.ts` 并入 `MoeCatTextKey`；`zh.ts`/`en.ts` 补译文。
  - 不变量：文案零字面量（只经键）、零色值；`nav.title.Pair1~4` 既有键不重复登记；Web 构建垫片不破坏。
  - 验收点：↔ AC-1；无新增「记住网络」文案键；验证命令见下。
  - 文件范围：允许 `xiaozhi-esp32-mobile/package.json`、`pnpm-lock.yaml`、`src/moecat/pairing/i18n-entries.ts`、`src/moecat/i18n/schema.ts`、`src/moecat/i18n/locales/{zh,en}.ts`；禁止其它文件。
  - 验证命令：`cd xiaozhi-esp32-mobile && pnpm install --offline || pnpm install && npx tsc --noEmit && pnpm test -- --runTestsByPath __tests__/moecat/i18n.test.ts`
  - 依赖：无

- [ ] T2 定义配网运行时类型（地基）
  - 输入：data-model.md §2 全部结构（ProvisionSession/BleDeviceItem/WifiCredential/ProvStageEvent/FailureReason）。
  - 输出：`src/moecat/pairing/types.ts` 导出全部类型与阶段枚举、失败原因枚举。
  - 不变量：字段与 data-model 逐字一致；`password` 仅在内存、无持久化注解；阶段事件枚举不含自定义命令。
  - 验收点：↔ AC-4/AC-5/AC-11（类型支撑）；验证命令见下。
  - 文件范围：允许 `src/moecat/pairing/types.ts`；禁止其它文件。
  - 验证命令：`npx tsc --noEmit`
  - 依赖：无

### 测试任务（前置，先跑失败）

- [ ] T3 单元测试：配网 API 与 BluFi 帧逻辑（AC-4/AC-5/AC-6/AC-8/AC-10/AC-13）
  - 输入：spec.md 上述 AC 判定句；`pairing/api.ts` 契约（§5.3 五签名）；`ProvStageEvent` 字段。
  - 输出：`__tests__/moecat/pairing-api.test.ts`，测试名带 AC 号：`AC-4` 凭据密文下发（抓桩帧断言无明文）、`AC-5` 阶段单调+重复事件幂等、`AC-6` 仅 wifiOk 判成功、`AC-8` 无原型 JSON 命令字面量（静态扫描）、`AC-10` 权限拒绝提示、`AC-13` 失败重试不复用旧连接。
  - 不变量：用例执行真实代码（不 mock `pairing/api.ts` 自身）；断言到帧/调用次数/阶段值层，不用 isNotNull 浅断言；无真实端口/网络。
  - 验收点：↔ AC-4/AC-5/AC-6/AC-8/AC-10/AC-13；先跑失败（实现前）→ 实现后转通过。
  - 文件范围：允许 `__tests__/moecat/pairing-api.test.ts`；禁止改源码（本任务只写测试）。
  - 验证命令：`pnpm test -- --runTestsByPath __tests__/moecat/pairing-api.test.ts`（实现前 expected FAIL）
  - 依赖：T2（类型）

- [ ] T4 单元测试：四屏组件渲染与交互（AC-1/AC-2/AC-3/AC-7/AC-9/AC-11/AC-12/AC-14）
  - 输入：spec.md UI 功能卡；ui.md §3 四屏控件表与文案键；`helpers/test-utils.ts`。
  - 输出：`__tests__/moecat/pairing-screens.test.tsx`，测试名带 AC 号：`AC-1` 四屏核心控件存在+步骤条、`AC-2` 仅目标设备+连接一次、`AC-3` 表单校验与下一步禁用、`AC-7` Pair4 信息胶囊+开始使用、`AC-9` 空态提示、`AC-11` 三类失败文案、`AC-12` 取消断开回来源、`AC-14` 导航到 DeviceRegister。
  - 不变量：组件测试用 `render`/`textOf`/`findPressable` 工具；BLE 与 api 用桩替身但不桩掉屏组件自身；测试名带 AC 号可 grep。
  - 验收点：↔ AC-1/AC-2/AC-3/AC-7/AC-9/AC-11/AC-12/AC-14；先跑失败 → 实现后转通过。
  - 文件范围：允许 `__tests__/moecat/pairing-screens.test.tsx`；禁止改源码。
  - 验证命令：`pnpm test -- --runTestsByPath __tests__/moecat/pairing-screens.test.tsx`（实现前 expected FAIL）
  - 依赖：T2

- [ ] T5 集成测试：IP-1~IP-4（装配链档）
  - 输入：integration-test.md IP-1~IP-4 链路/真实依赖/断言/装配同构声明。
  - 输出：`__tests__/it/PairProvisionIT.test.tsx`，四条 IT 类/方法（`PairRegistrationIT`/`PairCredentialIT`/`PairProgressIT`/`PairHandoffIT`），断言条数不少于设计；回填 `integration-test.md` 的「测试类」列。
  - 不变量：真实渲染导航装配（IP-1/IP-3/IP-4 不得直喂 props 造通）；注入生产同款 store 注册表与 logger（IP-2）；不连真机/真服务端；无端口。
  - 验收点：↔ IP-1/IP-2/IP-3/IP-4（IT-1~IT-4）；先跑失败 → 实现后转通过。
  - 文件范围：允许 `__tests__/it/PairProvisionIT.test.tsx`、`specs/specs/moecat-pairing/specify/integration-test.md`（仅回填测试类名）；禁止改源码。
  - 验证命令：`pnpm test -- --runTestsByPath __tests__/it/PairProvisionIT.test.tsx`（实现前 expected FAIL）
  - 依赖：T2

### 功能实现

- [ ] T6 实现 BluFi 帧编解码与安全握手（核心）
  - 输入：design.md 结论 1/5、data-model.md §2.4；固件 `board_moe/moe_bluetooth.cc` 的 BluFi 事件链口径（本期不读改固件代码，仅按标准协议实现帧）。
  - 输出：`src/moecat/pairing/ble/blufi.ts`，实现标准 BluFi 帧（控制帧：安全模式、DH 参数、认证、Wi-Fi 模式、SSID/密码、连接状态上报）；`encode`/`decode` + 阶段事件转译（`wifiOk` 仅由 Wi-Fi 连接状态成功上报转译）。
  - 不变量：ffdhe3072 + SHA-256 + AES-CTR 按标准实现，不自研加密；密码在握手前不以明文输出；无原型 JSON 命令。
  - 验收点：↔ AC-4/AC-5/AC-6/AC-8；T3 相关用例转绿。
  - 文件范围：允许 `src/moecat/pairing/ble/blufi.ts`；禁止其它文件。
  - 验证命令：`pnpm test -- --runTestsByPath __tests__/moecat/pairing-api.test.ts && npx tsc --noEmit`
  - 依赖：T2, T3（先红）

- [ ] T7 实现扫描与配网会话（scanner/session）
  - 输入：design.md 结论 1/2/6、data-model §2.1/2.2；`react-native-ble-plx` 扫描 API。
  - 输出：`src/moecat/pairing/ble/scanner.ts`（按 `Xiaozhi-Blufi` 内部过滤、界面传友好名、超时空数组）、`session.ts`（会话生命周期：建立/持有/断开/单次连接幂等）。
  - 不变量：BLE 直连仅配网阶段；退出必断开并停扫描；Web 无原生 BLE 时走提示不降级；重复连接只一次。
  - 验收点：↔ AC-2/AC-9/AC-10/AC-12/AC-13；T3/T4 相关用例转绿。
  - 文件范围：允许 `src/moecat/pairing/ble/scanner.ts`、`src/moecat/pairing/ble/session.ts`；禁止其它文件。
  - 验证命令：`pnpm test -- --runTestsByPath __tests__/moecat/pairing-api.test.ts __tests__/moecat/pairing-screens.test.tsx && npx tsc --noEmit`
  - 依赖：T2, T3, T4（先红）

- [ ] T8 实现配网模块对外签名（api.ts）
  - 输入：ui.md §5.3 五签名；design.md 结论 2/3/7。
  - 输出：`src/moecat/pairing/api.ts` 导出 `scan/connect/configure/cancel/status`（签名逐字按契约）；`close()` 内部用 session 断开；错误统一映射 `FailureReason` 不抛到页面。
  - 不变量：凭据不落本地/日志/状态中心；成功只认 `wifiOk`；不出现原型 JSON 命令；不调用 `fetch`（配对另走服务端注册，api.ts 不含绑定请求）。
  - 验收点：↔ AC-3/AC-4/AC-6/AC-10/AC-11/AC-13/AC-16；T3/T5 相关用例转绿。
  - 文件范围：允许 `src/moecat/pairing/api.ts`；禁止其它文件。
  - 验证命令：`pnpm test -- --runTestsByPath __tests__/moecat/pairing-api.test.ts __tests__/it/PairProvisionIT.test.tsx && npx tsc --noEmit`
  - 依赖：T6, T7

- [ ] T9 实现四屏组件（Pair1~4）
  - 输入：ui.md §3 四屏功能卡、data-model §3 文案键、theme tokens、ScreenShell 由容器统一包裹（屏内不扩头部）。
  - 输出：`src/moecat/pairing/Pair1Screen.tsx`/`Pair2Screen.tsx`/`Pair3Screen.tsx`/`Pair4Screen.tsx`；零色值字面量、文案全走 `useText()`、组件只调 `api.ts`。
  - 不变量：步骤条随屏推进；Pair2 无 remember 控件、密码显隐不改写值；Pair3 四阶段单向、失败分类文案、取消二次确认；Pair4 固件/电量取不到显示「—」；不出现命令发送装置。
  - 验收点：↔ AC-1/AC-2/AC-3/AC-5/AC-7/AC-8/AC-9/AC-11/AC-12/AC-14；T4 相关用例转绿。
  - 文件范围：允许 `src/moecat/pairing/Pair{1,2,3,4}Screen.tsx`；禁止其它文件。
  - 验证命令：`pnpm test -- --runTestsByPath __tests__/moecat/pairing-screens.test.tsx && npx tsc --noEmit && pnpm lint`
  - 依赖：T8, T4（先红）

- [ ] T10 接线导航注册表与域出口
  - 输入：registry.ts 四屏注册项现状（component:null）；ui.md §5.2 登记处契约。
  - 输出：`registry.ts` Pair1~4 的 `component` 改为对应屏组件、`owner` 改为 `20261202_ble-provisioning`；`src/moecat/pairing/index.ts` 导出屏组件与 helper。
  - 不变量：屏 id/kind/tab/header 不变；导航拓扑不变；仅四屏两项字段改动。
  - 验收点：↔ AC-1/AC-14；T4/IP-1 用例转绿。
  - 文件范围：允许 `src/moecat/nav/registry.ts`、`src/moecat/pairing/index.ts`；禁止其它文件。
  - 验证命令：`pnpm test -- --runTestsByPath __tests__/moecat/nav.test.tsx __tests__/it/PairProvisionIT.test.tsx && npx tsc --noEmit`
  - 依赖：T9

### 收尾

- [ ] T11 全量验证与回填证据
  - 输入：全部实现与测试。
  - 输出：`pnpm test` 全绿、`npx tsc --noEmit`、`pnpm lint` 通过；`integration-test.md` 四条 IT 测试类已回填且真实存在；提交说明记录疑点（真机联调列为「本期不做」）。
  - 不变量：覆盖率地板不下降；无跳过/弱化断言；无敏感数据入库。
  - 验收点：↔ 全部 AC + IP-1~IP-4。
  - 文件范围：允许 `specs/specs/moecat-pairing/specify/integration-test.md`（回填）、`loop-state.json`（lastVerify）；禁止改 spec 设计口径。
  - 验证命令：`pnpm test && npx tsc --noEmit && pnpm lint`
  - 依赖：T10

### 阶段 C 补完（AC-15/AC-16 缺口）

- [x] T12 补 AC-15/AC-16 带号测试（阶段 C 发现 missing/P2）
  - 输入：AC-15/AC-16 验证手段；IP-4 现有断言未带 AC 号。
  - 输出：`__tests__/it/PairProvisionIT.test.tsx` 追加两个带号 it：`AC-15 配网组件源码无直接写设备分区 + 服务端帧更新状态`、`AC-16 配网向导无 bind/welcome 命令字面量`。
  - 不变量：不降断言、不改 spec 口径；静态扫描覆盖 `src/moecat/pairing/` 全部 ts/tsx。
  - 验收点：↔ AC-15/AC-16；grep 可定位。
  - 文件范围：允许 `__tests__/it/PairProvisionIT.test.tsx`。
  - 验证命令：`pnpm test -- --runTestsByPath __tests__/it/PairProvisionIT.test.tsx`。
  - 依赖：T5

## 可追溯映射

| AC | 任务 | AC | 任务 |
|---|---|---|---|
| AC-1 | T1/T4/T9/T10 | AC-9 | T4/T7/T9 |
| AC-2 | T4/T7/T9 | AC-10 | T3/T7/T8 |
| AC-3 | T4/T8/T9 | AC-11 | T3/T8/T9 |
| AC-4 | T3/T6/T8 | AC-12 | T4/T7/T9 |
| AC-5 | T3/T6/T9 | AC-13 | T3/T7/T8 |
| AC-6 | T3/T6/T8 | AC-14 | T4/T9/T10 |
| AC-7 | T4/T9 | AC-15 | T5/T12（IP-4 静态断言） |
| AC-8 | T3/T6/T9 | AC-16 | T8/T5/T12（IP-4） |

| 集成点 | 任务 | 测试类 |
|---|---|---|
| IP-1 | T5/T10 | PairRegistrationIT |
| IP-2 | T5/T6/T8 | PairCredentialIT |
| IP-3 | T5/T6/T9 | PairProgressIT |
| IP-4 | T5/T8/T10 | PairHandoffIT |

## 提交边界

- T1（依赖+文案）一个提交；T2（类型）一个提交；T3/T4/T5（测试先红）各一个提交；T6/T7/T8/T9/T10（实现）各一个提交；T11（回填证据）一个提交。全部落需求分支 `xiaozhi-esp32-moecat-pairing`。
- 可并行组：{T1, T2}（文件不重叠）；{T3, T4, T5}（测试文件不重叠，均在 T2 后）；依赖顺序：T1,T2 → T3,T4,T5 → T6,T7 → T8 → T9 → T10 → T11。

## 20261203_pair-align 配网四屏按原型对齐
本需求目标：Pair1~4 按 design/project/Pair1~4.dc.html 全量对齐（AC-17~AC-22）+ 入口接线；BluFi 协议链路与固件零改动
本需求独立验证：cd xiaozhi-esp32-mobile && node_modules/.bin/jest src/moecat/pairing __tests__/it/PairProvisionIT.test.tsx --silent 全绿 + node_modules/.bin/tsc --noEmit 零新增错误 + pnpm web:build 通过

- [x] T13 [P] SPEC 增量实现地基：i18n-entries 新增 7 键 + zh/en 译文 + nav.title.Pair1~4 译文改判；types.ts ProvisionSession 加 ssid；api.ts 新增 scanWifi() 签名、configure() 写会话 ssid
  - 输入: DM-CHA-03 / UI-CHA-03；输出: 键集/类型/模块签名齐备；不变量: 不含密码键、既有 pair.* 键零改动；验收点: ↔ AC-18/AC-20/AC-21；文件范围: 允许 pairing/i18n-entries.ts、types.ts、api.ts、locales/zh.ts、locales/en.ts；禁止改 ble/ 协议文件；验证命令: cd xiaozhi-esp32-mobile && node_modules/.bin/tsc --noEmit
  - 依赖: 无
- [x] T14 [P] 新增 StepIndicator 三段步骤条组件（pairing/StepIndicator.tsx）：三段指示条、当前步点亮；Pair1~3 接入（step=1/2/3）
  - 输入: AC-1/AC-17；输出: 组件 + 三屏接入；不变量: 零色值字面量；验收点: ↔ AC-17（步骤条）；文件范围: 允许 pairing/StepIndicator.tsx、Pair1~3Screen.tsx（接入行）；验证命令: 同上
  - 依赖: 无
- [x] T15 [P] 测试先红：pairing 屏单测按 AC-17~AC-21 新增带 AC 号用例；PairProvisionIT 扩展 AC-22 入口可达 + 断言组⑦~⑫；先跑确认失败〔完工回填 2026-12-03：AC-22 集成测试落新文件 __tests__/it/PairAlignIT.test.tsx（真装配 + sim 通道，与 PairProvisionIT 的 mock 装置隔离），integration-test.md TC-CHA-03 断言组⑦已回填指向该文件〕
  - 输入: AC-17~AC-22；输出: 失败态测试；不变量: 断言到文本/节点/导航层；验收点: ↔ AC-17~22（先红）；文件范围: 允许 src/moecat/pairing/__tests__/、__tests__/it/PairProvisionIT.test.tsx；禁止改生产码；验证命令: cd xiaozhi-esp32-mobile && node_modules/.bin/jest src/moecat/pairing __tests__/it/PairProvisionIT.test.tsx --silent（期望红）
  - 依赖: 无
- [x] T16 Pair1 改版（转绿）：三态状态标题 + 副文案 + found_header 分区 + help 按钮 + Animated 双环脉冲 + SVG 设备图 + 设备卡（rssi→强/弱、bound、独立渐变连接按钮）+ 扫描期防重禁用
  - 输入: T13/T14/T15 地基 + AC-17；输出: Pair1 对齐原型；不变量: 零色值/零文案字面量、上行只经 api.ts；验收点: ↔ AC-17；文件范围: 允许 Pair1Screen.tsx；验证命令: node_modules/.bin/jest src/moecat/pairing/__tests__/ -q
  - 依赖: T13, T14, T15
- [x] T17 Pair2 改版（转绿）：SSID 选择按钮形态（展开手填 + scanWifi 列表）+ 副文案 + 完整双频告警条容器 + 眼睛图标 + 渐变下一步 + 5G 关键词阻断校验
  - 输入: T13 地基 + AC-18；输出: Pair2 对齐原型；不变量: 凭据不落本地（INV-3）、显隐不改写值；验收点: ↔ AC-18；文件范围: 允许 Pair2Screen.tsx；验证命令: 同上
  - 依赖: T13, T14, T15
- [x] T18 Pair3 改版（转绿）：SVG 渐变进度环（dashoffset）+ 中央大百分比 + 阶段徽章三态（✓/进行中…/暗圈数字）+ 失败红条 + 返回 Pair2 按钮
  - 输入: T13 地基 + AC-19；输出: Pair3 对齐原型；不变量: 阶段单向推进、wifiOk 才进 Pair4（AC-6 不变）；验收点: ↔ AC-19；文件范围: 允许 Pair3Screen.tsx；验证命令: 同上
  - 依赖: T13, T14, T15
- [x] T19 Pair4 改版（转绿）：对勾角标 SVG + 设备图 + 三胶囊横排 + Wi-Fi 名读会话 ssid（零硬编码）
  - 输入: T13 地基 + AC-20；输出: Pair4 对齐原型；不变量: 固件/电量「—」占位不变（CHK-3）、目的地 DeviceRegister 不变（AC-14）；验收点: ↔ AC-20；文件范围: 允许 Pair4Screen.tsx；验证命令: 同上
  - 依赖: T13, T15
- [x] T20 入口接线（moecat-home 旁路）：首页添加设备入口 → Pair1；OfflineForm 重新配网 → Pair1（修直跳 Pair2 反向偏差）
  - 输入: AC-22；输出: 两入口可达 Pair1；不变量: moecat-home 其余零改动、不经 Pair2；验收点: ↔ AC-22；文件范围: 允许 moecat/home/OfflineForm.tsx 与首页添加设备入口文件（探查后定）；验证命令: node_modules/.bin/jest __tests__/it/PairProvisionIT.test.tsx -q
  - 依赖: T16
- [x] T21 完工自检：pairing 单测 + PairProvisionIT 全绿、tsc 零新增错误、web:build 通过、全量回归与基线一致；IT 回填证据、loop-state 置交付
  - 输入: T16~T20；输出: 全绿证据；不变量: 不弱化断言；验收点: ↔ AC-17~22 全覆盖；文件范围: 允许 specs/specs/moecat-pairing/{tasks,integration-test,loop-state.json}；验证命令: cd xiaozhi-esp32-mobile && node_modules/.bin/jest src/moecat/pairing __tests__/it/PairProvisionIT.test.tsx --silent && node_modules/.bin/tsc --noEmit && pnpm web:build
  - 依赖: T20

可并行组：{T13, T14, T15} → {T16, T17, T18, T19} → T20 → T21

## 20261209_wifi-scan-list Pair2 手机侧 Wi-Fi 自动扫描列表
本需求目标：Pair2 进屏自动发起手机侧 Wi-Fi 扫描，列表全量呈现（SSID + 信号强/弱 + 加密锁标，含 5GHz 项），点选即锁定、改值只能经列表末尾「添加其它网络」手填；选 5GHz 提示不支持并阻断提交；Web/iOS/权限拒绝/扫描失败降级手填；数据源＝`react-native-wifi-reborn`（真机 Android），BluFi 协议链路/固件/服务端零改动。
本需求独立验证：`cd xiaozhi-esp32-mobile && node_modules/.bin/jest src/moecat/pairing __tests__/it/PairWifiScanIT.test.tsx --silent` 全绿 + `node_modules/.bin/tsc --noEmit` 零新增错误 + `pnpm lint` 通过；真机 Android 扫描实跑列「本期不做」（SKIPPED(env)）。

- [x] T22 [P] 地基：扫描依赖 + 类型 + 文案键
  - 输入：data-model §2.5 `WifiScanItem{ssid,band:'2.4g'|'5g'|'unknown',rssi,secure}`、§2.6 `WifiScanResult{items,available,reason}`；§3 新增 11 键（`pair.wifi.scanning/scan_empty/scan_unavailable/scan_permission/scan_failed/custom_hint/rescan` + `pair.wifi.add_other/band_5g_unsupported/signal_strong/signal_weak`）；design DEC-1 选型 `react-native-wifi-reborn`。
  - 输出：`package.json` 新增 `react-native-wifi-reborn` 依赖并 `pnpm install`；`src/moecat/pairing/types.ts` 追加两结构（rssi/secure 为 `number|null`/`boolean|null` 可空字段，按 DM-CHA-05）；`i18n-entries.ts` 追加 11 键；`locales/zh.ts`/`en.ts` 补译文。
  - 不变量：既有键零改动；文案零字面量；无 DDL/vp-config。
  - 验收点：↔ AC-24~AC-27 的类型/文案支撑；验证命令见下。
  - 文件范围：允许 `xiaozhi-esp32-mobile/package.json`、`pnpm-lock.yaml`、`src/moecat/pairing/types.ts`、`src/moecat/pairing/i18n-entries.ts`、`src/moecat/i18n/locales/{zh,en}.ts`；禁止其它文件。
  - 验证命令：`cd xiaozhi-esp32-mobile && node_modules/.bin/tsc --noEmit`
  - 依赖：无
- [x] T23 [P] 测试先红：扫描适配层与 Pair2 屏单测（AC-24/AC-25/AC-26/AC-27 + AC-18 回归）
  - 输入：spec.md AC-24~AC-27 判定句；integration-test.md IP-6 断言组。
  - 输出：`src/moecat/pairing/__tests__/PairWifiScan.test.tsx`，测试名带 AC 号：`AC-24` 进屏自动扫一次 + 列表渲染 ssid/信号强弱/锁标 + 同名去重 + 2.4G/5G 混合样本均渲染；`AC-25` 点选锁定（无直接手填框）+ 「添加其它网络」展开手填；`AC-26` 能力门关闭/权限拒绝/扫描 reject/空结果四装配降级提示且手填可提交；`AC-27` 选 5G 提示「不支持 5GHz，仅支持 2.4GHz」且下一步禁用 + 手填 5G 关键词阻断不误杀纯 2.4G；`AC-18` 回归（告警条/眼睛/渐变按钮仍在）。
  - 不变量：mock `../api`（对齐既有 PairAlign.test.tsx 约定，不桩掉屏组件自身）；scanWifi 返回 WifiScanResult 结果对象（真实链路与注入钩子同构归 T24 IT）；断言到文本/禁用态/调用次数层。
  - 验收点：↔ AC-18/AC-24~AC-27；先跑失败（实现前）→ 实现后转通过。
  - 文件范围：允许 `src/moecat/pairing/__tests__/PairWifiScan.test.tsx`；禁止改源码。
  - 验证命令：`cd xiaozhi-esp32-mobile && node_modules/.bin/jest src/moecat/pairing/__tests__/PairWifiScan.test.tsx --silent`（实现前 expected FAIL）
  - 依赖：T22
- [x] T24 [P] 测试先红：集成测试 IP-6（装配链档）并回填
  - 输入：integration-test.md IP-6 链路/真实依赖/断言①~④/装配同构声明。
  - 输出：`__tests__/it/PairWifiScanIT.test.tsx` 六条断言（①进屏扫一次+全量渲染+强/弱+锁标+去重 ②点选锁定+添加其它网络手填+configure 密文 ③四类降级装配 ④5G 选中提示阻断+启发式不误杀）；回填 `integration-test.md` IP-6/IT-6「测试类」列。
  - 不变量：真实渲染 Pair2Screen + 真实适配层；能力门/权限经适配层注入点切换；桩 BLE 传输仅替代物理层；无端口、不连真机。
  - 验收点：↔ IP-6/IT-6；先跑失败 → 实现后转通过。
  - 文件范围：允许 `__tests__/it/PairWifiScanIT.test.tsx`、`specs/specs/moecat-pairing/specify/integration-test.md`（仅回填测试类名）；禁止改源码。
  - 验证命令：`cd xiaozhi-esp32-mobile && node_modules/.bin/jest __tests__/it/PairWifiScanIT.test.tsx --silent`（实现前 expected FAIL）
  - 依赖：T22
- [x] T25 实现 Wi-Fi 扫描适配层（wifi/scanner.ts + .web.ts）
  - 输入：design 结论 8/9；data-model §2.5/§2.6；DEC-1/DEC-3。
  - 输出：`src/moecat/pairing/wifi/scanner.ts`（动态加载 `react-native-wifi-reborn`、`Platform.OS==='android'` 能力门、权限缺失/失败映射 `reason`、按 SSID 去重取最强、同一次在途扫描复用 promise 幂等、`__setWifiScanSourceForTest` 注入钩子）；`scanner.web.ts`（固定返回 `{items:[],available:false,reason:'unavailable'}`）。
  - 不变量：频段透传不过滤（CHK-4）；不落盘不上传；Web/iOS 不调用原生模块。
  - 验收点：↔ AC-24/AC-26/AC-27（适配层归一）；T23/T24 相关用例转绿。
  - 文件范围：允许 `src/moecat/pairing/wifi/scanner.ts`、`src/moecat/pairing/wifi/scanner.web.ts`；禁止其它文件。
  - 验证命令：`cd xiaozhi-esp32-mobile && node_modules/.bin/jest src/moecat/pairing __tests__/it/PairWifiScanIT.test.tsx --silent && node_modules/.bin/tsc --noEmit`
  - 依赖：T22, T23, T24（先红）
- [x] T26 实现 api.scanWifi 归一改造
  - 输入：ui.md §5.3 `scanWifi(): Promise<WifiScanResult>` 契约；design 结论 8。
  - 输出：`api.ts` 的 `scanWifi` 改为透传适配层 `WifiScanResult`（不再返回 `string[]`）；测试注入钩子改 `__setWifiScanResultForTest(result)`；`__resetPairingForTest` 清理扫描在途态。
  - 不变量：签名逐字按契约；既有 `scan/connect/configure/cancel/status` 零改动；凭据语义不变。
  - 验收点：↔ AC-24/AC-26（api 层）；T23/T24 用例转绿。
  - 文件范围：允许 `src/moecat/pairing/api.ts`；禁止其它文件。
  - 验证命令：`cd xiaozhi-esp32-mobile && node_modules/.bin/jest src/moecat/pairing __tests__/it/PairWifiScanIT.test.tsx --silent && node_modules/.bin/tsc --noEmit`
  - 依赖：T25
- [x] T27 Pair2 屏改版（转绿）
  - 输入：T22~T26 地基；ui.md UI-C2 表单区/按钮表/四态；AC-18/AC-24~AC-27。
  - 输出：`Pair2Screen.tsx` 改版——进屏自动扫一次（useEffect + 卸载退订）、列表全量渲染（ssid + `signal_strong/weak` + 锁标 icon + 5G 项）、点选即锁定（选中态无直接手填框）、列表末尾「添加其它网络」链接展开手填 TextInput、选中 5G 显示 `band_5g_unsupported` 并禁用下一步、扫描中 `scanning`/空 `scan_empty`/降级 `scan_unavailable/scan_permission/scan_failed` 提示、「重新扫描」按钮（扫描中禁用）；既有 hero/告警条/密码眼睛/渐变按钮零视觉回退。
  - 不变量：零色值/零文案字面量；凭据不落本地（INV-3）；既有 AC-18 控件不删；上行只经 api.ts。
  - 验收点：↔ AC-18/AC-24~AC-27；T23/T24 全部转绿。
  - 文件范围：允许 `src/moecat/pairing/Pair2Screen.tsx`；禁止其它文件。
  - 验证命令：`cd xiaozhi-esp32-mobile && node_modules/.bin/jest src/moecat/pairing --silent && node_modules/.bin/tsc --noEmit && pnpm lint`
  - 依赖：T22~T26
- [x] T28 完工自检与证据回填
  - 输入：全部实现与测试。
  - 输出：`pnpm test` 全绿、`tsc --noEmit`、`pnpm lint` 通过；IT 测试类已回填；loop-state lastVerify 更新；真机实跑登记「本期不做」SKIPPED(env)。
  - 不变量：不弱化断言；无敏感数据入库。
  - 验收点：↔ AC-18/AC-24~AC-27 + IP-6；文件范围：允许 `specs/specs/moecat-pairing/{specify/integration-test.md,loop-state.json}`（回填/lastVerify）；验证命令：`cd xiaozhi-esp32-mobile && node_modules/.bin/jest --silent && node_modules/.bin/tsc --noEmit && pnpm lint`
  - 依赖：T27

可追溯映射（本需求增量）：

| AC | 任务 | 集成点 | 任务 |
|---|---|---|---|
| AC-18（回归） | T23/T27 | IP-6 | T24/T25/T26/T27 |
| AC-24 | T22/T23/T24/T25/T27 | | |
| AC-25 | T23/T24/T27 | | |
| AC-26 | T23/T24/T25/T27 | | |
| AC-27 | T23/T24/T25/T27 | | |

提交边界：T22 一个提交；T23/T24（测试先红）各一个提交；T25/T26/T27 各一个提交；T28 一个提交。全部落分支 `xiaozhi-esp32-moecat-pairing`。
可并行组：{T22, T23, T24}（T23/T24 在 T22 后）；依赖顺序：T22 → {T23, T24} → T25 → T26 → T27 → T28。
执行说明：T23/T24 与 T25~T27 共享 pairing 模块同一逻辑闭环、验证命令同源（jest 同目录），按串行执行并行收益低于集成成本，退串行（implement 并行纪律第 8 条兜底）。

## 20261211_ble-native-link 真机 BLE 通路接线（在途）

本需求目标：把配网链路驱动源从测试注入换成真机可用——能力门/权限接真、真实 BLE 扫描与 GATT 连接、esp_blufi 帧字节域编解码（帧 `TYPE|FC|SEQ|LEN(1B)|DATA|[CRC(2B LE)]`，CRC=CCITT-FALSE poly 0x1021）、ffdhe3072 BigInt DH 握手（psk=SHA-256(share)）+ AES-CTR 加密下发、notify 阶段事件真实驱动、手机 Wi-Fi 列表接真 + 位置服务引导、蓝牙未开引导块（`Linking.openSettings()`）；固件与服务端零改动。四层接线：L1 `ble/native.ts`（新，唯一原生出口，封装 react-native-ble-plx）→ L2 能力门接真 → L3 blufi.ts 字节域（双域共存：字符串域保留供既有 IT）→ L4 api.ts 接真。
本需求独立验证：`cd xiaozhi-esp32-mobile && node_modules/.bin/jest src/moecat/pairing __tests__/it/PairNativeLinkIT.test.tsx --silent` 全绿 + `node_modules/.bin/tsc --noEmit` 零新增错误 + `pnpm lint` 通过；IT-7 真机端到端实跑为手工档（外部依赖不可达时 SKIPPED(env) 登记，不伪造 PASS）。

### 地基

- [ ] T29 地基：文案键 3 个 + 译文
  - 输入：data-model DM-CHA-01（`pair.ble.disabled_hint`/`pair.ble.open_setting`/`pair.wifi.location_off`）；ui.md §7.1/§7.2 引导块口径；既有 `i18n-entries.ts`/`locales/{zh,en}.ts` 结构。
  - 输出：`src/moecat/pairing/i18n-entries.ts` 追加 3 键；`locales/zh.ts`/`en.ts` 补译文（zh：「蓝牙未开启，请先开启手机蓝牙」/「去开启」/「未获取到附近的 Wi-Fi，请检查定位服务是否开启（扫描 Wi-Fi 需要定位权限）」口径按 ui §7；en 同义）。
  - 不变量：既有 `pair.*` 键零改动；文案零字面量（屏只经键）；无 DDL/vp-config。
  - 验收点：↔ AC-35/AC-36 的文案支撑；验证命令见下。
  - 文件范围：允许 `src/moecat/pairing/i18n-entries.ts`、`src/moecat/i18n/locales/{zh,en}.ts`；禁止其它文件。
  - 验证命令：`cd xiaozhi-esp32-mobile && node_modules/.bin/tsc --noEmit && node_modules/.bin/jest __tests__/moecat/i18n.test.ts --silent`
  - 依赖：无

### 测试任务（前置，先跑失败）

- [ ] T30 [P] 测试先红：IT-8 帧编解码/握手向量档（AC-31/AC-32 支撑）
  - 输入：integration-test.md IP-8 断言①~⑤；design §6.1 固件契约事实〔D-CHA-02 源码口径：帧 `TYPE|FC|SEQ|LEN(1B)|DATA|[CRC(2B LE)]` 无 SOF/VER/EOF、CRC=CCITT-FALSE(poly 0x1021) 覆盖 SEQ+LEN+DATA 2B LE、psk=SHA-256(share_key) 32B、IV=SHA-256("blufi_enc"/"blufi_dec"‖share_key)[:16] 域分隔双 CTR 流、ffdhe3072 P、G 标准值〕；data-model `BluFiByteFrame`/`HandshakeContext`。
  - 输出：`__tests__/it/PairNativeLinkIT.test.tsx`（IT-8 向量档 5 个 it）：`向量① encodeFrame 逐字节一致`、`向量② 分包样本重组还原完整帧且 seq 校验生效`、`向量③ (priv,peer_pub) BigInt 模幂与固件回放一致`、`向量④ (share,iv) AES-CTR 密文与向量一致`、`向量⑤ 畸形帧（CRC 错/长度溢出）被拒绝`；同时登记 IT-7 手工档执行说明（见 T36）。
  - 不变量：向量取自固件实现回放（esp_blufi 协议常量 + `moe_bluetooth.cc` 口径），非 JS 侧自造；断言到字节层（逐字节比较），不用浅断言；无端口、不连真机。
  - 验收点：↔ IP-8/IT-8（AC-31/AC-32 支撑）；先跑失败（实现前）→ 实现后转通过。
  - 文件范围：允许 `__tests__/it/PairNativeLinkIT.test.tsx`；禁止改源码。
  - 验证命令：`cd xiaozhi-esp32-mobile && node_modules/.bin/jest __tests__/it/PairNativeLinkIT.test.tsx --silent`（实现前 expected FAIL）
  - 依赖：无
- [ ] T31 [P] 测试先红：原生通路单测（AC-28/AC-29/AC-30/AC-31/AC-35/AC-36 可机判子集）
  - 输入：spec.md 上述 AC 判定句；design §6.2 L1/L2 口径、§6.3 权限降级矩阵；ui.md §7.1/§7.2。
  - 输出：`src/moecat/pairing/__tests__/PairNativeLink.test.tsx`，测试名带 AC 号：`AC-28` 能力门三与（权限+适配器+模块，任一缺失即 false；Web 恒 false 且不触发原生调用）；`AC-29` API 分支权限请求（Android 12+ SCAN/CONNECT、API<31 FINE_LOCATION）+ 拒绝归 `permissionDenied` + 再进可重试；`AC-30` 广播名大小写不敏感过滤 + RSSI 降序 + 超时空列表 + 友好名 `Moe-Cat X`；`AC-31` 重复连接同一设备只建立一次 + 断开归 `deviceDisconnected`；`AC-33` 下发帧为密文形态（抓 L1 写入断言不含明文 SSID/密码，字节域加密帧）+ 每字段一次语义（AC-6）不变；`AC-34` notify 上报驱动阶段事件（注入设备 notify 字节流 → 重组 → `translateStageEvent`）+ 重复事件幂等 + 仅 `wifiOk` 判成功；`AC-35` Wi-Fi 空结果+位置服务关 → `pair.wifi.location_off` 专文案（与普通空态可区分）；`AC-36` 蓝牙未开引导块渲染（提示 + 「去开启」按钮触发 `Linking.openSettings`）+ 开启后引导块消失且重搜可用。
  - 不变量：mock `react-native-ble-plx` 与 `react-native`（Linking）模块，不桩掉 `ble/native.ts`/`ble/scanner.ts`/屏组件自身；断言到调用参数/文案键/能力门返回值层；无真实蓝牙/端口。
  - 验收点：↔ AC-28/AC-29/AC-30/AC-31/AC-35/AC-36；先跑失败 → 实现后转通过。
  - 文件范围：允许 `src/moecat/pairing/__tests__/PairNativeLink.test.tsx`；禁止改源码。
  - 验证命令：`cd xiaozhi-esp32-mobile && node_modules/.bin/jest src/moecat/pairing/__tests__/PairNativeLink.test.tsx --silent`（实现前 expected FAIL）
  - 依赖：T29（文案键）

### 功能实现

- [ ] T32 实现 L1 原生出口 ble/native.ts（核心）
  - 输入：design §6.2 第 1 条；DEC-1（react-native-ble-plx ^3.5.1 已装）；§6.3 权限矩阵；data-model 运行时结构。
  - 输出：`src/moecat/pairing/ble/native.ts`——`permissionState()`/`requestPermissions()`（Android 12+ `BLUETOOTH_SCAN`/`BLUETOOTH_CONNECT`，API<31 `ACCESS_FINE_LOCATION`）、`adapterState()`（蓝牙适配器开/关）、`scanAndWatch()`（RSSI 归集、广播名过滤入参化、超时可控）、`connect(deviceId)` + `discoverServices(0xFFA0)`、`writeCharacteristicWithoutResponse(0xFFA1)`、`monitorCharacteristic(0xFFA2)`（base64→`Uint8Array`）；模块级能力探测（动态 require，Web 恒 `unavailable`；iOS 同构分支返回 unavailable 本期不验收 U-3）。
  - 不变量：唯一原生出口（blufi/api 屏层不得直接 import react-native-ble-plx）；权限请求可重复发起（不永久静默）；Web 不触发任何原生调用。
  - 验收点：↔ AC-28/AC-29/AC-30/AC-31；T31 相关用例转绿。
  - 文件范围：允许 `src/moecat/pairing/ble/native.ts`（新增）；禁止其它文件。
  - 验证命令：`cd xiaozhi-esp32-mobile && node_modules/.bin/jest src/moecat/pairing/__tests__/PairNativeLink.test.tsx --silent && node_modules/.bin/tsc --noEmit`
  - 依赖：T30, T31（先红）
- [ ] T33 实现 L3 blufi.ts 字节域扩展（核心）
  - 输入：design §6.2 第 3 条、§6.1 帧契约〔D-CHA-02 源码口径〕；data-model `BluFiByteFrame`/`HandshakeContext`；IP-8 向量表；CryptoJS 既有依赖（SHA256/AES）。
  - 输出：`blufi.ts` 扩展——`crc16(data): number`（CRC-16/CCITT-FALSE，poly 0x1021、等效 `esp_crc16_be(0,·)`）并纠正既有「CRC8」注释笔误；`encodeFrame(...): BluFiByteFrame`（`TYPE|FC|SEQ|LEN(1B)|DATA|[CRC(2B LE)]`，无 SOF/VER/EOF；CRC 对明文 DATA 先算、附加 DATA 尾，若加密仅加密 DATA）；`BluFiFrameAssembler`（分包重组 + seq 校验 + 畸形帧拒绝）；DH 上下文（ffdhe3072 P/G 常量、BigInt 模幂派生 `HandshakeContext{privateKey,publicKey,sharedKey,psk}`，psk=SHA-256(sharedKey 全量) 32B）；AES-CTR 字节域加解密（WordArray↔Uint8Array 互转）+ SHA-256 密钥/IV 派生（IV=SHA-256("blufi_enc"/"blufi_dec"‖sharedKey)[:16] 域分隔双 CTR 连续流，同方向跨帧推进不重置）。**双域共存**：既有字符串域 `buildFrame`/`setSessionKey` 等导出零改动（既有 IT 契约）。
  - 不变量：不自研加密（CRC/DH 模幂按协议实现，AES/SHA256 用 CryptoJS）；psk/共享密钥仅内存态会话结束即弃、不落日志；密码在握手完成前不以明文出现在任何帧。
  - 验收点：↔ AC-31/AC-32；T30 五个向量 it 转绿。
  - 文件范围：允许 `src/moecat/pairing/ble/blufi.ts`；禁止其它文件。
  - 验证命令：`cd xiaozhi-esp32-mobile && node_modules/.bin/jest __tests__/it/PairNativeLinkIT.test.tsx src/moecat/pairing --silent && node_modules/.bin/tsc --noEmit`
  - 依赖：T30（先红）
- [ ] T34 实现 L2+L4 接线（scanner 能力门 + api 接真）
  - 输入：design §6.2 第 2/4/5 条；§6.3 降级矩阵；既有 `ble/scanner.ts`（`bleAvailable`/`setBleAvailableForTest` 钩子）与 `api.ts`（`setBleTransportForTest`/`receiveStage` 结构）。
  - 输出：`ble/scanner.ts`——`bleAvailable()` 改为 L1 能力三与（权限 + 适配器开启 + 模块可用），`setBleAvailableForTest` 钩子保留（IT 装配档依赖）；`api.ts`——`scan()` 数据源接 L1 真扫描（过滤逻辑/友好名不变）、`connect()` 真连接 + 服务发现（`beginSession` 保持）、`configure()` 的 transport 注入 L1 真实写、notify → `BluFiFrameAssembler` 重组 → `translateStageEvent`（`receiveStage` 幂等保持）；`wifi/scanner.ts`——空结果 + 位置服务关闭时 `reason` 映射位置服务关分支（驱动 AC-35 专文案）。
  - 不变量：`setBleTransportForTest` 等既有测试钩子全部保留（装配档 IT-1~IT-6 不回退）；重复阶段事件幂等（AC-5）与成功判据 `wifiOk`（AC-6）语义不变；凭据不落本地/日志（INV-3）；既有 AC-1~AC-27 用例全绿。
  - 验收点：↔ AC-28/AC-30~AC-34/AC-35；T31 相关用例转绿；既有全量回归零新增失败。
  - 文件范围：允许 `src/moecat/pairing/ble/scanner.ts`、`src/moecat/pairing/api.ts`、`src/moecat/pairing/wifi/scanner.ts`；禁止其它文件。
  - 验证命令：`cd xiaozhi-esp32-mobile && node_modules/.bin/jest src/moecat/pairing __tests__/it/PairNativeLinkIT.test.tsx --silent && node_modules/.bin/tsc --noEmit`
  - 依赖：T32, T33
- [ ] T35 实现 UI 引导块（Pair1 蓝牙未开 + Pair2 位置服务）
  - 输入：ui.md §7.1/§7.2；T29 文案键；AC-36/AC-35。
  - 输出：`Pair1Screen.tsx`——进屏能力门检测：权限已授但蓝牙适配器关 → 搜索按钮区上方就地引导块（`pair.ble.disabled_hint` + 「去开启」`pair.ble.open_setting` 按钮 → `Linking.openSettings()`），不发扫描、不静默空列表；适配器开启（返回 App 重查）后引导块移除恢复既有形态。`Pair2Screen.tsx`——扫描降级提示区新增位置服务关分支（`pair.wifi.location_off`）。
  - 不变量：零色值/零文案字面量；AC-23 视觉结构不受影响（引导块仅新增插入）；既有 AC-17~AC-27 控件零删改；上行只经 api.ts。
  - 验收点：↔ AC-35/AC-36；T31 相关用例转绿。
  - 文件范围：允许 `src/moecat/pairing/Pair1Screen.tsx`、`src/moecat/pairing/Pair2Screen.tsx`；禁止其它文件。
  - 验证命令：`cd xiaozhi-esp32-mobile && node_modules/.bin/jest src/moecat/pairing --silent && node_modules/.bin/tsc --noEmit && pnpm lint`
  - 依赖：T34

### 真机档与收尾

- [ ] T36 IT-7 真机端到端实跑（手工档，外部依赖）
  - 输入：integration-test.md IP-7 断言①~⑤；design §6 四层接线交付物。
  - 输出：打 Android 包（debug/release）经 adb 安装真机（CLT-AL00）+ 固件板（已烧录 BluFi 配网固件）+ 局域网 AP（2.4GHz）实跑——扫描→连接→握手→加密下发→notify 推进至 wifiOk；`adb logcat` + 固件串口日志两侧取证；断言结果登记 `integration-test.md` 测试类落地核对节（PASS 证据或 SKIPPED(env) 原因）。
  - 不变量：真机实跑即生产同构，无拍平；不伪造 PASS；跳过必须登记原因与条件。
  - 验收点：↔ IP-7/IT-7（AC-30~AC-35 端到端）。
  - 文件范围：允许 `specs/specs/moecat-pairing/specify/integration-test.md`（仅登记执行证据）；禁止改源码与 spec 口径。
  - 验证命令：手工档（adb/logcat/串口取证），无 jest 断言；环境不可达时登记 SKIPPED(env)。
  - 依赖：T35；外部依赖（真机/固件板/AP）不可达即按 SKIPPED(env) 处置并继续 T37
- [ ] T37 完工自检与证据回填
  - 输入：全部实现与测试。
  - 输出：`pnpm test` 全绿、`tsc --noEmit`、`pnpm lint` 通过；`integration-test.md` IP-7/IP-8「测试类」列回填 `PairNativeLinkIT` 并登记执行证据；AC-28~AC-36 覆盖 grep 对账（每条 AC ≥1 个带号测试或 IT 断言/手工档登记）；loop-state lastVerify 更新。
  - 不变量：不弱化断言、无跳过/弱化既有用例；无敏感数据入库；既有 AC-1~AC-27 零回退。
  - 验收点：↔ AC-28~AC-36 + IP-7/IP-8。
  - 文件范围：允许 `specs/specs/moecat-pairing/specify/integration-test.md`（回填）、`specs/specs/moecat-pairing/loop-state.json`（lastVerify）；验证命令：`cd xiaozhi-esp32-mobile && node_modules/.bin/jest --silent && node_modules/.bin/tsc --noEmit && pnpm lint`
  - 依赖：T36

可追溯映射（本需求增量）：

| AC | 任务 | 集成点 | 任务 |
|---|---|---|---|
| AC-28 | T30(支撑)/T31/T32/T34 | IP-7 | T36（手工档）/T37 |
| AC-29 | T31/T32 | IP-8 | T30/T33 |
| AC-30 | T31/T32/T34 | | |
| AC-31 | T30/T31/T32/T33/T34 | | |
| AC-32 | T30/T33/T34 | | |
| AC-33 | T31/T33/T34（T36 端到端） | | |
| AC-34 | T31/T34（T36 端到端） | | |
| AC-35 | T31/T34/T35 | | |
| AC-36 | T31/T35 | | |

提交边界：T29 一个提交；T30/T31（测试先红）各一个提交；T32/T33/T34/T35 各一个提交；T36（登记证据）一个提交；T37（回填自检）一个提交。全部落分支 `xiaozhi-esp32-ble-native-link`（worktree `/home/leiyf/esp/xiaozhi-esp32-ble-native-link`）。
可并行组：{T29, T30}（文件不重叠）；依赖顺序：T29 → {T30, T31} → T32 → T33 → T34 → T35 → T36 → T37。
执行说明：T32/T33 文件不重叠可并行，但共享「帧→握手→下发」同一逻辑闭环且验证命令同源（jest 同目录），退串行（implement 并行纪律第 8 条兜底）；T36 依赖真机/固件板/AP 外部环境，不可达时 SKIPPED(env) 登记后继续 T37，不阻塞代码闭环收口。
