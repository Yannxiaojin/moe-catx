# 跨单元集成测试设计：moecat-pairing

> 组件：`moecat-pairing`；需求：`20261202_ble-provisioning`。本份是跨单元集成测试设计，是 ③ IMPLEMENT 写集成测试的唯一输入；单元测试从 `spec.md` 的 AC 派生（测试名带 AC 号、`grep` 可定位），本份不登记单测。

## 分工与边界

- **单元测试**：从 `spec.md` 每条 AC 派生，测试名带 AC 号，本份不维护清单。
- **本份测什么**：配网模块与导航/状态中心/i18n 的跨单元耦合——四屏接线owner、扫描→连接→下发→进度→完成的数据流、BLE 会话生命周期、失败传播、阶段事件字段契约。
- **不测什么**：BluFi 协议栈自身的加密正确性（板级已实现，固件侧既有测试）/ 界面观感（归 ⑤ UAT）/ 单函数分支（归单测）。**例外**：`20261207_pair1-visual-align` 的 AC-23 为「结构可机判」（渲染树顺序 / 资源 id / 编号卡片数 / 同行布局），不涉颜色观感，由 IP-5 承接。
- **谁跑**：③ IMPLEMENT 阶段 B 不跑；阶段 C 交付闸门前跑一次（`*IT` Jest）。
- **子工程分节**：`xiaozhi-esp32-mobile`（主责）/ 跨子工程（board-moe 复用核对）。

## 集成点矩阵（硬门禁：缺口必须为 0）

| # | 单元 A ↔ 单元 B | 靠什么耦合 | 现状 | IT | 档位 |
|---|---|---|---|---|---|
| IP-1 | `registry.ts` 屏接线 ↔ 四屏组件 ↔ 导航栈 | 屏 id / component / owner 三项注册字段 | 未接（component:null） | IT-1 | 装配链档（sim） |
| IP-2 | Pair2 表单 ↔ `pairing/api.configure` ↔ BluFi 下发 | ssid/password 字段 + 凭据不落本地 | 无 | IT-2 | 装配链档（桩 BLE 传输） |
| IP-3 | BluFi 阶段事件 ↔ `pairing/api.status` ↔ Pair3 进度环 | ProvStageEvent.stage 字段 + 重复事件幂等 | 无 | IT-3 | 装配链档（桩阶段事件） |
| IP-4 | Pair4 完成 ↔ 会话关闭 ↔ 设备绑定入口 | 会话释放 + 导航目标 + 设备事实来源 | 无 | IT-4 | 装配链档（真实导航装配） |
| IP-5 | Pair1 屏组件 ↔ 资源注册表 `pair.device` ↔ i18n `pair.search.hint1/2/3` ↔ 布局顺序 | 渲染树元素序 + 资源 id + 编号卡片数 + 同行布局（AC-23） | 已实现（`20261207_pair1-visual-align`，IT-5 PASS 2026-12-07） | IT-5（`Pair1VisualIT`） | 装配链档（sim，结构机判） |
| IP-6 | Pair2 进屏 ↔ `wifi/scanner.ts` 手机扫描适配 ↔ `WifiScanResult` ↔ 列表/降级提示 ↔ `api.configure(ssid,pwd)` | 归一结果对象（items/available/reason，全量含 5GHz）+ SSID 显式参数 + 点选锁定/「添加其它网络」手填 | 已实现（`20261209_wifi-scan-list`，IT-6 PASS 2026-12-10，`__tests__/it/PairWifiScanIT.test.tsx`） | IT-6（`PairWifiScanIT`） | 装配链档（桩扫描源 + 桩 BLE 传输）；真机 Android 实跑见「本期不做」 |
| IP-7 | 真机 App ↔ 固件 BluFi（扫描/连接/握手/下发/notify 端到端） | GATT 0xFFA0/FFA1/FFA2 + esp_blufi 帧协议 + DH 密钥派生（AC-30~AC-34） | 未接（本期 F-4 实现对象） | IT-7（手工档）→ 落地登记见「测试类落地核对」（SKIPPED(env)） | 真实链路档（真机 + 固件实跑，手工 + logcat 断言） |
| IP-8 | `blufi.ts` 字节域编解码 ↔ esp_blufi 固件帧格式 | 帧字节序列化/分包重组/CRC16/DH 派生/AES-CTR 向量一致性（AC-31/AC-32 支撑） | 未接（本期新增） | IT-8 → `__tests__/it/PairNativeLinkIT.test.tsx`（5 it 全绿） | 向量档（固定测试向量机判，向量取自固件实现回放） |

> 缺口计数：**0**（八个集成点均有 IT 承接；IP-7/IP-8 由 `20261211_ble-native-link` 新增——原「真机握手实跑」升级条件本期触发转为 IP-7 真实链路档）。凡断言「服务端应返回 X」「设备应回某指令」的外部产出义务 IT 须升真实链路档——IP-7 即本期升档项（真机 + 固件实跑）。

### IP-1 屏注册接线 ｜ P1 ｜ `PairRegistrationIT`

- 链路：`registry.ts` 注册项 → `navigateTo('Pair1'~'Pair4')` → 对应屏组件挂载 ｜ [← 20261202_ble-provisioning]
- 真实依赖：真实 `MOECAT_SCREENS` 注册表 + 真实导航装配（sim 通道即可，不依赖网络）。
- 断言：① 四屏 `component` 非 null ② 四屏 `owner` = `20261202_ble-provisioning` ③ 从添加设备入口导航可达 Pair1 ④ Pair1「连接」→ Pair2 可达（4 条）。
- 为什么单元测试抓不到：单测只看屏组件自身渲染，注册表的 `component` 字段是否正确接线、导航压栈是否可达，只有真实装配才能验证。
- 装配同构声明：断言③「从入口可达」跨**导航容器装配链**维度——测试须渲染真实导航壳（`MoeCatApp`/stack）而非直接喂屏组件 props；否则 owner/component 接错也全绿。
- 档位：装配链档（sim 回环）。

### IP-2 凭据下发与零明文 ｜ P1 ｜ `PairCredentialIT`

- 链路：Pair2 表单 → `api.configure(ssid,pwd)` → 标准 BluFi 下发 → 会话 `configuring` ｜ [← 20261202_ble-provisioning]
- 真实依赖：真实 `pairing/api.ts` 模块 + 桩 BLE 传输（捕获下发帧，不连真机）。
- 断言：① 凭据经安全帧下发（桩捕获帧为密文，非明文密码）② 会话进入 `configuring` ③ 凭据未写入任何状态中心分区 ④ 凭据未写入日志（4 条）。
- 为什么单元测试抓不到：密码是否跨越「表单→模块→传输」三层泄露，只有串起三层并抓取传输层帧才能验证；单看表单或单看模块各自绿。
- 装配同构声明：断言③④跨**状态中心与日志命名空间**——测试须注入与生产同款 store 注册表与 logger，不得用空 store 拍平（否则「写错分区」抓不到）。
- 档位：装配链档（桩 BLE 传输）。

### IP-3 阶段事件到进度环 ｜ P1 ｜ `PairProgressIT`

- 链路：BluFi 阶段事件 → `api.status(listener)` → Pair3 进度环 + 失败文案 ｜ [← 20261202_ble-provisioning]
- 真实依赖：真实 `pairing/api.ts` 订阅机制 + 桩阶段事件流（含成功序列与三类失败）。
- 断言：① 注入 `bleConnected/credentialSent/wifiConnecting/wifiOk` 序列进度达 100% ② 重复 `wifiOk` 不重复推进 ③ 仅 `wifiOk` 事实触发进 Pair4，前置事件停留 Pair3（`wifiOk` 来源 = 标准 BluFi 的 Wi-Fi 连接状态上报；仅有 `credentialSent` 不得判成功）④ 三类失败事件呈现可区分文案（4 条）。
- 为什么单元测试抓不到：进度环是事件订阅消费方，事件形状与订阅退订的正确性只有事件流串起来才暴露。
- 装配同构声明：断言③跨**屏导航装配链**——测试须渲染真实 Pair3 屏幕并接真实导航，不得直接把进度值喂给环组件。
- 档位：装配链档（桩阶段事件）。

### IP-4 完成到绑定衔接 ｜ P1 ｜ `PairHandoffIT`

- 链路：Pair4「开始使用」→ `api.close()` 断开 BLE → 导航到 `DeviceRegister` → 设备事实仍来自服务端推送 ｜ [← 20261202_ble-provisioning]
- 真实依赖：真实导航装配 + 桩 BLE 会话（断言断开调用）+ 桩服务端推送帧。
- 断言：① BLE 断开调用 1 次 ② 当前屏为 `DeviceRegister` ③ 配网组件源码无直接写设备状态分区（静态断言）④ 注入服务端 state 帧后设备状态更新（4 条）。
- 为什么单元测试抓不到：「关闭会话」「导航」「设备事实来源」三件事的先后顺序与副作用，只有串起来才验证。
- 装配同构声明：断言④跨**状态中心分区**维度——测试须注入与生产同款 `device` 分区注册（owner=服务端帧消费方），不得桩掉。
- 档位：装配链档（真实导航装配 + 桩帧）。

### IP-6 手机侧扫描适配链 ｜ P1 ｜ `PairWifiScanIT`（`20261209_wifi-scan-list` 新增）

- 链路：Pair2 进屏 → `wifi/scanner.ts`（能力门 + 权限 + 频段透传 + SSID 去重 + 幂等）→ `WifiScanResult` → Pair2 列表/降级提示/5GHz 选中提示 → 点选锁定或「添加其它网络」手填 `ssid` → `api.configure(ssid,pwd)` ｜ [← 20261209_wifi-scan-list]
- 真实依赖：真实 `Pair2Screen` + 真实 `pairing/api.ts` + 真实扫描适配模块；扫描源用注入钩子提供 2.4G/5G 混合样本与失败/权限拒绝/能力关闭四类装配，桩 BLE 传输捕获下发帧（不连真机）。
- 断言（AC-24~AC-27 / CHK-1/4/5）：① 进屏调用扫描恰 1 次、列表项文本＝注入样本（**2.4G 与 5G 混合样本两类项均渲染**）、rssi/secure 样本分别渲染「强/弱」与锁标、同名 SSID 去重取最强 ② 点选 2.4G 项后 ssid = 点选值且选中态锁定（无直接可编辑手填框）；点「添加其它网络」展开手填后 ssid = 手填值；两路密码参数一致且帧为密文 ③ 能力门关闭 / 权限拒绝 / 扫描 reject / 空结果四种装配分别渲染可区分的降级提示且「添加其它网络」+ 手填 + 下一步仍可完成一次提交 ④ 点选 `band='5g'` 项出现「不支持 5GHz」提示且下一步禁用；无频段样本含「5G」字样时下一步禁用、纯 2.4G 名称不误杀（6 条）。
- 为什么单元测试抓不到：扫描源 → 适配层归一 → UI 消费 → 提交参数四段各自单测可绿，但「进屏是否真触发一次」「归一后的 available/reason 是否驱动了正确降级提示」「点选值与手填值是否走同一提交链路且不被覆盖」只有真实装配串起来才暴露。
- 装配同构声明：断言②③跨**屏装配链 + 扫描能力门 + 权限上下文**维度——测试须真渲染 `Pair2Screen` 并经真实适配层取结果，能力门/权限状态通过适配层的注入点切换（与生产同构：生产由平台能力 + 系统权限决定），不得由测试直接把 ssid props 喂给屏幕或桩掉适配层；BLE 下发用桩传输仅替代物理 BLE，帧构造仍走真实 `configure`。
- 档位：装配链档（桩扫描源 + 桩 BLE 传输）。**真机 Android 扫描实跑属外部系统产出义务，不在本装配链档断言**；见「本期不做」升级条件。

## 本期不做与执行策略

| 不做的场景 | 原因 | 什么条件下做 |
|---|---|---|
| ~~真机 BLE ↔ 固件 BluFi 握手实跑（真实链路档）~~ → **本期执行（IP-7/IT-7）**：`20261211_ble-native-link` 触发原升级条件，真机 + 固件实跑端到端配网 | — | — |
| Web 端 Web Bluetooth 实验实现 | 依赖 DEC-2 裁定；默认策略为提示引导原生端 | DEC-2 选「Web 实现」时补 IP-1 Web 档 |
| 服务端注册/绑定真实接口联调 | 契约既有且不变（`moecat-device` 已覆盖） | 绑定流程变更时升级 IP-4 |
| 真机 Android 手机 Wi-Fi 扫描实跑（真实链路档） | 原生工程已生成、依赖已装；并入 IT-7 端到端一并实跑（AC-35） | IT-7 执行时同步覆盖 |
| iOS 端 BLE 能力实装与验收 | 用户拍板本期 Android 先行（U-3） | iOS 真机验收需求立项时 |

### IP-7 真机 BLE 端到端（AC-30~AC-34）｜ P1 ｜ IT-7（手工档）

- **链路**：真机 App（release 包）↔ Moe 机固件（esp_blufi）——搜索（广播名过滤 + 友好名）→ GATT 连接与服务发现 → 安全模式协商 → DH 参数交换与密钥派生 → 加密凭据下发 → notify 阶段事件推进至 wifiOk/wifiFail。
- **真实依赖**：真机 Android（CLT-AL00）、固件板（已烧录 BluFi 配网固件）、局域网 AP（2.4GHz）；`adb logcat` + 固件串口日志两侧取证。
- **断言**：① 设备出现在列表且名显 `Moe-Cat X`（AC-30）；② 连接成功且阶段事件按 `bleConnected→credentialSent→wifiConnecting→wifiOk` 顺序各出现一次（AC-31/AC-34，幂等）；③ 固件日志确认收到正确 SSID/密码且凭据帧为密文（AC-32/AC-33）；④ 断网场景出现 `wifiFail` 归 F-2 提示；⑤ 权限拒绝/蓝牙未开/位置服务关三场景各自命中引导或降级（AC-29/AC-36/AC-35）。
- **为什么单元测试抓不到**：GATT 时序、MTU 分包、notify 通知时机与密钥派生互通性只有真实双端才能暴露——桩装配用注入帧，无法验证固件与 JS 两侧编解码逐字节一致。
- **装配同构声明**：真机实跑即生产同构（release 包 + 真实固件），无拍平。

### IP-8 帧编解码与握手向量（AC-31/AC-32 支撑）｜ P1 ｜ IT-8（向量档，`PairNativeLinkIT` 内）

- **链路**：`blufi.ts` 字节域 `encodeFrame`/`BluFiFrameAssembler`/CRC16/DH 派生/AES-CTR ↔ 固件帧格式逐字节一致。
- **真实依赖**：固定向量表（源＝固件实现回放：`moe_bluetooth.cc` security 回调 + IDF `blufi_prf.c`/`esp_rom_crc.c`/`blufi_int.h` 协议常量——帧格式 `TYPE|FC|SEQ|LEN(1B)|DATA|[CRC(2B LE)]`（无 SOF/VER/EOF）、CRC=CCITT-FALSE(poly 0x1021) 覆盖 SEQ+LEN+DATA、psk=SHA-256(share_key) 32B、IV=SHA-256("blufi_enc"/"blufi_dec"‖share_key)[:16] 域分隔双 CTR 流、P/G 取 RFC ffdhe3072 标准值）。
- **断言**：① 同一控制帧的编码字节与向量逐字节一致；② 分包样本重组还原完整帧且 seq 校验生效；③ 同一对 (priv, peer_pub) 的 BigInt 模幂结果与向量一致；④ 同一 (psk, iv) 的 AES-CTR 密文与向量一致；⑤ 畸形帧（CRC 错/长度溢出）被拒绝。
- **为什么单元测试抓不到**：单测可断言各函数，但「与固件逐字节互通」这一耦合契约需要以固件回放向量为准的向量档固定，防两侧各自自洽却互不相认。
- **装配同构声明**：向量直接取自固件实现回放（对固件源码逐段核实后用独立实现（Python/手工）重放生成，非 JS 侧自造），同构成立。

- **执行**：IT 一律 `*IT` 后缀（Jest `__tests__/it/`），③ IMPLEMENT 阶段 C 交付闸门前实跑一次。
- **跳过 ≠ 通过**：外部依赖不可达时跳过并登记原因；交付报告写明跳过条数。
- **端口隔离**：本组件不起服务、不监听端口；桩 BLE 传输与桩帧均为内存态，不涉及端口。
- **数据卫生**：无数据库、无持久化；测试产生的内存会话在 `afterEach` 清理；不写运行中的 `data/xiaozhi.db`。

## 测试类落地核对（阶段 C）

- IP-1 `PairRegistrationIT` / IP-2 `PairCredentialIT` / IP-3 `PairProgressIT` / IP-4 `PairHandoffIT`：均位于 `__tests__/it/PairProvisionIT.test.tsx`，7 个 it 全绿（含 AC-15/AC-16 补测）；小节标题即测试类名，无需另设「待回填」列。
- 执行证据：`pnpm test -- --runTestsByPath __tests__/it/PairProvisionIT.test.tsx` → 7 passed。
- 〔20261203_pair-align 完工回填〕AC-17~AC-21 单测落 `src/moecat/pairing/__tests__/PairAlign.test.tsx`（14 用例全绿）；AC-22 集成测试落新文件 `__tests__/it/PairAlignIT.test.tsx`（3 个 it 全绿：真装配 it-utils 链 + sim 通道，未扩展 PairProvisionIT——后者装置为 mock 装配，与本轮「入口可达」真链路语义隔离，断言组⑦~⑫落地该文件）。执行证据：`npx jest src/moecat/pairing __tests__/it/PairAlignIT.test.tsx --silent` → 全绿；全量回归 4 失败套件与基线（stash 对比）完全一致，零新增失败。

### IP-7 真机 BLE 端到端（AC-30~AC-34）｜ P1 ｜ IT-7（手工档，`20261211_ble-native-link` 执行登记）

- **执行状态：SKIPPED(env)**——真机环境不可达：`adb devices` 无设备连接（执行时点：2026-12-11，实现分支 `xiaozhi-esp32-ble-native-link`，工作区 `/home/leiyf/esp/xiaozhi-esp32-ble-native-link`），固件板/局域网 AP 亦未接入本执行环境。
- **跳过原因与重跑条件**：外部依赖（真机 Android CLT-AL00 + 已烧录 BluFi 配网固件的 Moe 板 + 2.4GHz AP）须同时在线方可实跑；接入后按 IP-7 断言①~⑤手工执行（扫描→连接→握手→加密下发→notify 推进），`adb logcat` + 固件串口日志两侧取证后回填本节（PASS 证据或失败归因）。
- **不伪造声明**：未执行即不登记 PASS；AC-30~AC-34 的可机判子集已由 IT-8 向量档（AC-31/AC-32 互通性）与 `PairNativeLink` 带号单测（AC-28~31/33/34/35/36 行为）覆盖，真机实跑缺口仅剩「GATT 时序/MTU 分包/notify 时机」三项，须在真机接入后补档。
- **IT-8 执行证据**：`__tests__/it/PairNativeLinkIT.test.tsx`（T30 先红 → T33 转绿）——`npx jest __tests__/it/PairNativeLinkIT.test.tsx` → **5 passed**（向量① encodeFrame 逐字节 / ② FRAG 逐片 remain 头重组+seq 校验 / ③ ffdhe3072 模幂+双侧一致性 / ④ SHA-256 域分隔派生+AES-256-CTR 连续流 / ⑤ 畸形帧拒绝）；配对域全量 `npx jest src/moecat/pairing __tests__/it/PairNativeLinkIT.test.tsx --silent` → 41 passed。
- **AC 对账**：AC-28~AC-36 每条 ≥1 带号测试（`PairNativeLink.test.tsx` 8 用例 + `PairNativeLinkIT` 向量档；AC-31 双覆盖）。

### IP-5 Pair1 视觉结构（AC-23）｜ P2 ｜ `Pair1VisualIT`（`20261207_pair1-visual-align` 新增）

- 链路：Pair1 屏组件 ↔ 资源注册表 `asset('pair.device')` ↔ i18n `pair.search.hint1/2/3` 与 `pair.search.found_header` ↔ 渲染树布局顺序。
- 真实依赖：真实 `Pair1Screen` + 真实 `asset`/`i18n` 注册表（sim 通道即可，不依赖 BLE 真机）。
- 断言（结构机判，不涉颜色观感）：① 渲染树中设备图节点 `testID=pair-device-image` 存在且 source = `asset('pair.device')` ② 双环 Animated 节点 + 虚线圈节点存在 ③ 编号步骤卡片三张（`testID=pair-step-card-1/2/3`）且文案取 `pair.search.hint1/2/3` ④ 四段顺序 = 设备图 → 状态标题 → 步骤卡片 → 搜索标题行 → help（按渲染树 findAll 索引断言）⑤ 搜索标题（`pair.search.found_header` 插值 count=0 → 「发现 0 台设备」）与「重新搜索」按钮同处 `foundRow` 容器、空态标题仍呈现（`pair-device-image` 之后、help 之前）。
- 为什么单元测试抓不到：单测只看单元素存在；四段相对顺序、资源 id 是否真接注册表、空态标题是否被空 View 替换，只在真实装配渲染树中暴露。
- 装配同构声明：真渲染 `Pair1Screen`（可嵌 `ScreenShell` 或裸渲染，屏内结构不变），资源/i18n 用真实注册表，不桩 `asset()`；BLE 扫描用 sim 桩返回空列表。
- 档位：装配链档（sim，结构机判）。

## 变更记录

- `20261211_ble-native-link/TC-CHA-02`｜状态 `pending-impl-sync`｜batchId `20261211_ble-native-link-b1`｜方向：实现期暴露 SPEC 事实错误回流（I-4.4.1）｜变更项：IP-8 真实依赖与装配同构声明按源码核实纠偏——向量口径改为帧 `TYPE|FC|SEQ|LEN(1B)|DATA|[CRC(2B LE)]`（无 SOF/VER/EOF）、CRC=CCITT-FALSE 覆盖 SEQ+LEN+DATA、psk=SHA-256(share_key) 32B、IV=SHA-256(domain‖share_key)[:16] 域分隔双 CTR 流；断言④ (share,iv) 改 (psk,iv)｜原因：与 D-CHA-02 同源（文档记忆转写未源码核实）｜对端同步：`design.md`（D-CHA-02）、`data-model.md`（DM-CHA-02）、`tasks.md`（T30/T33）｜关联 AC-31/AC-32。
- `20261211_ble-native-link/TC-CHA-01`｜状态 `pending-impl-sync`｜batchId `20261211_ble-native-link-b1`｜方向：新需求（B 完整闭环）｜变更项：矩阵新增 IP-7（真机端到端真实链路档，原「本期不做」升级条件触发）与 IP-8（帧编解码/握手向量档）；本期不做表真机握手行转执行；IT-7 手工档 + IT-8 向量档定义｜对端同步：`spec.md`（F-CHA-01 / AC-28~AC-36）、`design.md`（D-CHA-01）｜关联 AC-28~AC-36。

- `20261209_wifi-scan-list/TC-CHA-06`｜状态 `pending-impl-sync`｜batchId `20261209_wifi-scan-list-b1`｜方向：用户裁定回流（CHK-1/4/5）｜变更项：IP-6/IT-6 断言①改为 2.4G+5G 混合样本均渲染 + rssi/secure 渲染强/弱与锁标 + 同名去重；断言②改为点选锁定 + 「添加其它网络」手填；断言③手填入口改名；断言④改为点选 5G 项提示并阻断（原「5G 过滤不渲染」作废）｜对端同步：`spec.md`（F-CHA-07）、`design.md`（D-CHA-05）、`data-model.md`（DM-CHA-05）、`xiaozhi-esp32-mobile-ui.md`（UI-CHA-06）｜关联 AC-24/AC-25/AC-27。
- `20261209_wifi-scan-list/TC-CHA-05`｜状态 `pending-impl-sync`｜batchId `20261209_wifi-scan-list-b1`｜方向：需求→测试（AC-24~AC-27 手机侧扫描）｜变更项：新增 IP-6 + IT-6（`PairWifiScanIT`）——进屏自动扫描一次 / 2.4G 过滤与 5G 阻断 / 点选与手填同源提交 / 四类降级提示与手填不阻断；矩阵 5→6 集成点、缺口仍 0；「本期不做」补真机 Android 扫描实跑升级条件｜对端同步：`spec.md`（F-CHA-06 / AC-24~AC-27）、`design.md`（D-CHA-04）、`xiaozhi-esp32-mobile-ui.md`（UI-CHA-05）｜关联 AC-24~AC-27。

- `20261207_pair1-visual-align/TC-CHA-04`｜状态 `impl-synced`｜batchId `20261207_pair1-visual-align-b1`｜方向：需求→测试（AC-23 结构可机判）｜变更项：新增 IP-5 + IT-5（`Pair1VisualIT`）——设备图资源 id / 双环+虚线圈 / 三张编号卡片 / 四段顺序 / 重搜同行与空态标题机判；「不测什么」补例外说明（界面观感归 UAT，但 AC-23 结构可机判由本点承接）；矩阵 4→5 集成点、缺口仍 0｜对端同步：`spec.md`（F-CHA-05 / AC-23）、`xiaozhi-esp32-mobile-ui.md`（UI-CHA-04）、`checklist.md` 本需求分节、`loop-state.json`｜关联 AC-23。

- `20261202_ble-provisioning/TC-CHA-02`｜状态 `pending-impl-sync`｜batchId `20261202_ble-provisioning-b1`｜方向：用户裁定回流（CHK-1 成功判据来源）｜变更项：IP-3 断言③补注「`wifiOk` 来源 = 标准 BluFi Wi-Fi 连接状态上报；仅 `credentialSent` 不得判成功」｜原因：用户「其它按推荐」｜对端同步：`spec.md`（F-CHA-02）、`design.md`（D-CHA-02）、`data-model.md`（DM-CHA-02）｜关联 AC-5/AC-6。

- `20261203_pair-align/TC-CHA-03`｜状态 `impl-synced`｜batchId `20261203_pair-align-b1`｜方向：需求→测试（AC-17~AC-22）｜变更项：`PairProvisionIT` 扩展断言组——⑦入口可达（首页添加设备入口/OfflineForm 重新配网 → 当前屏 Pair1，禁止直跳 Pair2）⑧Pair1 三态标题+foundHeader 分区+help 按钮+防重禁用 ⑨Pair2 SSID 选择按钮形态+5G SSID 阻断+完整双频文案 ⑩Pair3 SVG 环 dashoffset 推进+失败返回 Pair2 ⑪Pair4 会话真实 SSID（configure 注入）+横排胶囊 ⑫外壳标题四键译文｜对端同步：`spec.md`（F-CHA-03）｜完工回填：⑦~⑫实际落新文件 `__tests__/it/PairAlignIT.test.tsx`（真装配隔离），⑧~⑪单测落 `src/moecat/pairing/__tests__/PairAlign.test.tsx`，全绿证据见「测试类落地核对」节。