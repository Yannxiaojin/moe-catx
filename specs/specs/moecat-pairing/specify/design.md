# 设计主纲：moecat-pairing（蓝牙配网向导 · 移动端）

> 组件：`moecat-pairing`；需求：`20261202_ble-provisioning`；子工程：`xiaozhi-esp32-mobile`（主责）、`xiaozhi-esp32-embedded2`（只读复用 BluFi，本期零改动）。
> 基线符合性：**通过**（逐条核对 `xiaozhi-esp32-mobile/AGENTS.md` 与其 docs；本组件无「跨工程基线」`CB-n` 条目，按 constitution I-5 只核对工程特有条款——主题令牌零字面量、文案键单源、状态中心单一真源、网络出口唯一、页面对通信零感知的例外仅限配网专用 BLE 通道，均在本份显式声明）；冻结后复检。
> 本份是方案之纲（结论 + 理由），接口/数据/界面/集成点分别下沉到 `data-model.md`、`xiaozhi-esp32-mobile-ui.md`、`integration-test.md`，本份只引用不重复定义。

## SPEC 增量日志

- `20261209_wifi-scan-list/D-CHA-04`｜状态 `pending-impl-sync`｜batchId `20261209_wifi-scan-list-b1`｜方向：需求→设计（用户截图纠偏：Pair2 手机侧 Wi-Fi 自动扫描列表）｜变更项：新增结论 8（扫描数据源＝手机原生扫描，非设备侧 BluFi；进屏自动扫、点选+手填并存；Web/iOS 降级手填）、结论 9（5GHz 频段过滤取扫描源频段 + 启发式兜底）；技术上下文加「Wi-Fi 扫描库/权限」「Android 原生工程」两行；Project Structure 增 `wifi/` 适配层 + 原生配置落点；复杂度表加第三方扫描库选型行｜原因：用户「自动扫描并列出当前手机所有 wifi…支持选择，同时支持自定义输入」，用户拍板真机 Android + 原生库手机扫描、Web/iOS 降级手填；根因 `api.scanWifi()` 仅测试注入无真实扫描｜契约影响：BluFi 帧/握手/阶段事件/成功判据/会话结构/固件/服务端零改动；仅 mobile 侧新增扫描适配层与依赖｜对端同步：`spec.md`（F-CHA-06 / AC-24~AC-27）、`data-model.md`（DM-CHA-04）、`xiaozhi-esp32-mobile-ui.md`（UI-CHA-05）、`integration-test.md`（TC-CHA-05）｜关联 AC-24~AC-27。
- `20261202_ble-provisioning` [需求→设计]｜状态 `pending-impl-sync`｜batchId `20261202_ble-provisioning-b1`｜方向：新需求｜变更项：技术方案总览 / 技术上下文 / Project Structure / 基线门禁 / 复杂度表｜原因：新建组件首轮设计｜对端同步：`spec.md`（F-CHA 初版）、`xiaozhi-esp32-mobile-ui.md`、`integration-test.md`｜关联 AC-1~AC-16。

## 1. 技术方案总览与设计思想

### 结论 1：界面照原型、协议照标准，两条线严格分离
四屏（Pair1~4）的布局、步骤条、脉冲动画、进度环、成功胶囊**按原型逐屏复刻**（RN 化，不套手机外框）；传输层**不按原型**——原型里的自定义 GATT UUID 与 `wifi_config`/`bind`/`welcome` JSON 命令是演示装置，一律不上线。线路协议采用标准 Espressif BluFi：广播名 `Xiaozhi-Blufi`、NimBLE GATT 由 `esp_blufi` 组件标准提供、ffdhe3072 + SHA-256 + AES-CTR 安全握手、凭据经标准 `ESP_BLUFI_EVENT_RECV_STA_SSID/PASSWD` 事件下发。理由：固件侧 `20261103_moe-bluetooth` 已实现该协议并接入统一凭据出口，复用可做到固件零改动、且密码不经明文（原型未加密，直接采用等于引入安全风险）。

### 结论 2：BLE 直连只在配网阶段开一个受控例外，到期必回收
`moecat-app` 的 INV-10 禁止移动端与设备直连。本需求不推翻该红线，只在配网向导存续期开专用 BLE 通道：进入 Pair1 时建立、扫描/连接/下发/等待结果期间持有、成功进 Pair4 或失败/取消时断开。配网会话关闭后，设备事实仍只由服务端 WebSocket 推送写入 `device` 分区（INV-3 不变）。理由：BLE 是物理直连，服务端无法代理手机蓝牙；把例外限于配网阶段可使红线的其余部分（聊天、睡眠、表情、设备状态）零影响。

### 结论 3：配网成功判据 = 设备连上 Wi-Fi 的事实，不是凭据写入
Pair3 不因凭据写入成功就跳成功页；只消费标准 BluFi 上报的 Wi-Fi 连接状态（成功/失败原因），成功才进 Pair4、失败就地呈现原因。固件侧该事件链已由 `ConnectWifi()` → kNetworkUp → kProvisionOk 闭环提供，界面侧只做订阅与呈现。

### 结论 4：绑定沿用既有服务端注册，不新增设备侧直连协议
原型的 `bind`/`welcome` JSON 命令是演示语义，本期不做；Pair4「开始使用」关闭配网会话后进入 `moecat-device` 的注册/绑定入口，走既有服务端接口。理由：绑定涉及账号归属与服务端台账，设备侧直连绑定会绕过服务端形成第二真源。

### 结论 5：第三方选型已定稿（2026-12-02 用户「其它按推荐」）
- **DEC-1 = 候选 A**：采用 `react-native-ble-plx` + JS 侧按标准 BluFi 协议实现帧编解码与安全握手（ffdhe3072/SHA-256/AES-CTR）。理由：三端同代码、不引入原生工程改动；握手逐帧对齐固件既有实现并真机联调验证（真机联调列本期不做，升级条件见 integration-test.md）。
- **DEC-2 = 候选 A**：Web 端 Pair1 显示不可用提示并引导使用手机端，不实现 Web Bluetooth。理由：Web Bluetooth 对 BluFi 自定义帧与加密握手支持不成熟，先保证原生端可靠。
- **DEC-3 = 候选 A**：四屏全部自绘 RN 组件（逐屏复刻原型），不套一档表单模板。理由：动画/进度环无模板扩展点，逐屏自绘与原型对齐成本最低。
- 上述三项已按用户裁定回流本份、`xiaozhi-esp32-mobile-ui.md`、`data-model.md` 与 `checklist.md`（确认项删除），不再是待拍板项。

### 结论 6：界面友好名与协议广播名分离（2026-12-02 CHK-4）
界面设备卡显示原型文案「Moe-Cat X」，内部扫描过滤按真实广播名 `Xiaozhi-Blufi`；两者映射在点按「连接」时按设备 id 传递，不在界面展示协议名。理由：界面按原型、协议按标准两条线分离（结论 1）。

### 结论 7：成功事件来源与占位口径（2026-12-02 CHK-1/CHK-3）
- 成功判据来源 = 标准 BluFi 的 Wi-Fi 连接状态上报（`ESP_BLUFI_EVENT_REPORT_WIFI_CONNECT_STATE` 成功态）→ 转译为 `ProvStageEvent.stage='wifiOk'`；凭据写入事件只推进阶段 2。
- Pair4 固件版本与电量取自服务端既有设备推送或扫描广播可选字段，取不到显示「—」占位、不伪造数值。

### 结论 8（2026-12-09）：SSID 候选来源＝手机原生扫描，非设备侧 BluFi 扫描
- **数据源**：Pair2 进屏即通过手机原生 Wi-Fi 扫描 API 拉取当前可见网络（真机 Android），经 `pairing/wifi/` 适配层归一为 `WifiScanItem[]` 供 UI 渲染；不再从设备侧 BluFi 列表取候选（既有 `api.scanWifi()` 的测试注入来源退役为仅在无原生能力时的回退保留，不作为生产数据源）。理由：用户要「当前手机所有 wifi」的手机系统式体验；设备侧 BluFi 扫描的是设备周边网络、且当前实现无真实扫描请求。
- **选型**：第三方库 `react-native-wifi-reborn`（DEC-4，候选对比见 `checklist.md`），Android 需位置/附近设备权限，Web/iOS 无对应能力。理由：维护活跃、RN 跨平台 API 统一、真机 Android 可拿到 SSID + 频段/信号。
- **降级**：Web / iOS / 权限拒绝 / 扫描失败时，适配层返回空列表 + 显式不可用标识，Pair2 就地呈现提示，「添加其它网络」手填入口与提交链路保持可用（AC-26）。理由：不让扫描失败阻断配网主流程（F-2 只管设备/BLE/Wi-Fi 连接失败，不吞并扫描失败）。
- **并发/幂等**：进屏触发一次扫描；重复进屏或手动刷新由适配层防重（同一次在途扫描复用 promise）；点选后 SSID 锁定不可直接改，如需更换必须经列表末尾「添加其它网络」入口手填（AC-25 / CHK-5）。理由：点选即锁定避免手填与点选值互相覆盖的歧义，「添加其它网络」是唯一改值通路。
- **列表呈现口径**：扫描结果全量呈现（含 5GHz 项），每项 SSID + 信号强度（`rssi`→强/弱）+ 加密锁标（`secure`）；按 SSID 去重取最强（CHK-1/CHK-3）。理由：用户要「手机连 Wi-Fi 那效果」的完整列表视觉，5G 项可见但选中后提示不支持（CHK-4）。
- **零改动面**：BluFi 帧/握手/阶段事件/成功判据、配网会话结构、固件、服务端、DDL/vp-config 全部零改动；仅 SSID 取值来源变化。

### 结论 9（2026-12-10 修订，CHK-4）：5GHz 全量呈现 + 点选提示阻断
- 扫描结果**不做 5GHz 过滤**，全量进入 UI 列表（含 `band='5g'` 项）；选中 5GHz 项时在 SSID 区提示「不支持 5GHz，仅支持 2.4GHz」并禁用下一步（AC-27）。理由：用户裁定「扫描全量输入，但用户如果选择 5G 的，提示不支持 5G」——保留 5G 项可见可点选，用提示代替隐藏。
- 无频段信息项与手填 SSID 沿用 AC-18 启发式（含 5G 关键词阻断提交，U-1）；两种拦截（频段字段 / 名称启发式）在提交判据（`valid`）处并存。理由：避免把无频段信息的纯 2.4G 名称误杀。
- 适配层只负责归一（`band` 字段透传）与去重，不再做频段过滤；UI 层按 `band` 渲染 5G 选中态提示。理由：让「可见但不可提交」的交互由 UI 直控，与用户裁定一致。

## 2. 技术上下文

| 项 | 取值 |
|---|---|
| 子工程 | `xiaozhi-esp32-mobile`（React Native 0.86 / React 19.2.3 / TypeScript / 三端同代码） |
| 固件复用 | `xiaozhi-esp32-embedded2/components/board_moe/moe_bluetooth.{h,cc}`（Espressif BluFi + NimBLE，广播名 `Xiaozhi-Blufi`）；本期零改动 |
| 配网协议 | 标准 Espressif BluFi（二进制帧）；ffdhe3072 + SHA-256 + AES-CTR 安全握手（板级已实现） |
| BLE 库 | `react-native-ble-plx` + JS 侧标准 BluFi 帧/握手实现（DEC-1 定稿） |
| Wi-Fi 扫描库 | `react-native-wifi-reborn`（DEC-4 候选对比；真机 Android 手机侧扫描；Web/iOS 降级手填） |
| Android 原生工程 | 当前检出未生成 `android/`；扫描权限声明与依赖链接随实现期生成原生工程落地（U-4 条件项） |
| Web 端 | BLE 不可用提示 + 引导手机端（DEC-2）；Wi-Fi 扫描能力门关闭、降级手填（AC-26） |
| 存储 | 无新增表/字段/字典/菜单（见 `data-model.md`）；配网会话仅内存态 |
| 测试 | Jest（`__tests__/`），单测从 AC 派生、集成点见 `integration-test.md` |
| 基线 | `mobile/AGENTS.md`：主题令牌零字面量、文案键单源、状态中心单一真源、页面对通信零感知（本需求仅配网通道例外） |

## 3. Project Structure（源码目录落点）

```
xiaozhi-esp32-mobile/
├── src/moecat/pairing/                    # 新增：本组件域目录
│   ├── index.ts                           #   域出口（屏组件 + helper 重导出）
│   ├── types.ts                           #   配网会话/阶段/发现项/失败原因类型
│   ├── ble/
│   │   ├── blufi.ts                       #   标准 BluFi 帧编解码 + 安全握手（DEC-1 定落点）
│   │   ├── scanner.ts                     #   广播名过滤 + 扫描会话
│   │   └── session.ts                     #   配网会话生命周期（建立/持有/断开）
│   ├── api.ts                             #   配网模块对外签名（scan/connect/configure/cancel/status + scanWifi 归一）
│   ├── wifi/
│   │   ├── scanner.ts                     #   (新增) 手机侧 Wi-Fi 扫描适配层：三方库调用 + 权限门 + 频段透传 + SSID 去重 + 幂等
│   │   └── scanner.web.ts                 #   (新增) Web 能力门降级实现（返回空 + unavailable，手填仍可用）
│   ├── i18n-entries.ts                    #   文案键登记处（pair.*）
│   ├── Pair1Screen.tsx                    #   UI-C1 搜索设备
│   ├── Pair2Screen.tsx                    #   UI-C2 连接 Wi-Fi
│   ├── Pair3Screen.tsx                    #   UI-C3 连接中
│   └── Pair4Screen.tsx                    #   UI-C4 配网完成
├── src/moecat/nav/registry.ts             # 修改：四屏 component 接线 + owner 改判
├── src/moecat/i18n/schema.ts              # 修改：并入 PAIR_TEXT_KEYS
├── src/moecat/i18n/locales/{zh,en}.ts     # 修改：pair.* 译文（含新增扫描提示键）
├── package.json                           # 修改：新增 react-native-wifi-reborn 依赖
├── android/                               # 生成：原生工程（含 Wi-Fi 扫描权限声明，U-4 条件项）
└── __tests__/it/
    ├── PairProvisionIT.test.tsx           # 既有：集成测试（IP-1~IP-4）
    └── PairWifiScanIT.test.tsx            # (新增) 扫描适配链集成测试（IP-6）
```

> 目录结构遵循 `mobile/AGENTS.md` 的 `src/moecat/<域>/` 同构惯例（与 `auth`/`device`/`sleep` 等域一致），不自造新层级。

## 4. 基线符合性门禁

- `xiaozhi-esp32-mobile/AGENTS.md` 工程特有条款：RN 0.86 / 三端同代码 / 主题令牌零色值字面量 / 文案键单源 / 状态中心单一真源 / 网络出口唯一 / 页面对通信零感知——本设计四屏只调 `pairing/api.ts`（不经 `fetch`/`WebSocket`），BLE 直连只在配网阶段例外且显式声明，符合。
- `wifi-provisioning` 既有组件的非目标「蓝牙配网」随本需求升级：本组件独立承接，不改其清单（其范围边界仍成立，真实 BLE 归本组件）。
- 未选中本组件时其它屏零影响（四屏接线仅 owner 改判，机制层不改）。

## 5. 复杂度 / 自研举证表

| 项 | 触发 | 举证 |
|---|---|---|
| 标准 BluFi 帧编解码 | 涉及加密握手，属基础设施 | 复用 Espressif 标准协议，不自研加密；JS 侧按公开协议实现帧编解码（DEC-1 定选型） |
| BLE 库 | 基础设施 | ≥2 候选对比见 DEC-1，交用户拍板 |
| Wi-Fi 扫描库 | 基础设施 | 第三方优先（I-8.2），≥2 候选对比见 DEC-4，用户已拍板「原生库手机扫描」；不自研原生模块 |
| Web/iOS 扫描能力 | 平台能力边界 | DEC-5 定降级策略（手填 + 明确提示），不引入 Web Bluetooth / iOS 受限模拟 |
| Android 原生工程 | 环境依赖 | 当前未生成，U-4 条件项；实现期生成并配权限，不可达时真机 IT 标 SKIPPED(env) |

## 6. 真机 BLE 通路接线增量（20261211_ble-native-link）

**目标**：把「测试装配才能跑」的配网链路换成真机可跑（F-4 / AC-28~AC-36）。固件与服务端零改动；协议语义（INV-1~5、阶段事件、成功判据）不变，只换驱动源。

### 6.1 固件契约事实（〔D-CHA-02〕已对 `moe_bluetooth.cc` + IDF `blufi_prf.c`/`esp_rom_crc.c` **逐段源码核实**，U-1/U-2 收敛）

- 固件为 **IDF 官方 esp_blufi 框架（NimBLE 路径）** + 自定义 security 回调（negotiate/encrypt/decrypt/checksum）。
- GATT：esp_blufi 标准服务——服务 `0xFFA0`；写特征 `0xFFA1`（手机→设备，write-without-response）；notify 特征 `0xFFA2`（设备→手机）。
- 帧格式（GATT 在线字节，源＝IDF `struct blufi_hdr{type,fc,seq,data_len}` + `esp_blufi_send_encap` 原样 notify/send，**无 SOF、无 VER、无 EOF**）：

  `TYPE(1B) | FC(1B) | SEQ(1B) | LEN(1B ≤255) | DATA(LEN B) | [CRC(2B LE) 仅 FC.CHECK 时]`

  - `TYPE = BLUFI_BUILD_TYPE(type,subtype) = (type&0x03) | (subtype<<2)`（如 SET_SEC_MODE→0x04、DATA_NEG→0x01、STA_SSID→0x09、STA_PASSWD→0x0D）；
  - `FC`：bit0=ENC、bit1=CHECK、bit2=DIR_E2P（手机→固件为 0）、bit3=REQ_ACK、bit4=FRAG；
  - **LEN 为单字节**（≤255，超长由 FRAG 分片承接）——既有字符串域 IT 所用「SOF/VER|FC/LEN 2B/EOF」口径系凭文档记忆转写、与实际 GATT 载荷不符，本期纠偏（字符串域保留不动，仅字节域按本契约）。
- 校验与加密顺序（源＝`blufi_prf.c` 发送/接收路径）：**CRC 先算（对明文 DATA）→ 附加 DATA 尾 → 若加密则仅加密 DATA（LEN 字节），CRC 字段不加密**；接收侧先解密 DATA 再验 CRC。CRC = `esp_crc16_be(0, &seq, len+2)`（源＝`moe_bluetooth.cc::_crc_checksum`）——`esp_crc16_be` 初值 0 等效内部 0xFFFF，即 **CRC-16/CCITT-FALSE（poly 0x1021）**；覆盖范围 = `SEQ(1B)+LEN(1B)+DATA(NB)`（即从 SEQ 起 len+2 字节）；CRC 字段 **2B 小端**。
- DH：**ffdhe3072**（自公钥/共享密钥各 384B，`DH_PARAM_LEN_MAX 1024B`）——JS `BigInt` 可承载（DEC-2 选纯 JS 成立，U-2 关闭）。
- 协商帧序（固件 `kDhNegotiateDataHandler`，均为 DATA_NEG 帧 `type=0x01`）：先安全模式控制帧 `TYPE=0x04, DATA=[0x01]`（安全模式=1）→ `[0x00]+参数长度(2B **大端**)` → `[0x01]+P(384B)+G+手机公钥(384B)`；固件 `psa_raw_key_agreement` 算共享密钥 → **AES 密钥 = SHA-256(share_key 全量) 32B（AES-256-CTR）**（源＝`psa_hash_compute(PSA_ALG_SHA_256, share_key, share_len,…)` + `PSK_LEN=32`；原「MD5(share[:16])→psk 16B」系凭记忆转写，纠偏）。
- IV 口径（源＝`setup_cipher` 域分隔实现，已按约定精读 psa_cipher 段落定稿）：**两条会话级连续 CTR 流**——固件→手机方向 IV = `SHA-256("blufi_enc"‖share_key)[:16]`，手机→固件方向 IV = `SHA-256("blufi_dec"‖share_key)[:16]`；`psa_cipher_update` 跨帧推进 counter（帧头 iv8 形参被固件显式忽略 `(void)iv8`）。JS 侧复刻：手机发送帧用 dec 流（连续推进），手机解密固件帧用 enc 流（连续推进），同方向跨帧不得重置。
- 广播名 `Xiaozhi-Blufi` 与 JS 过滤口径一致（系统蓝牙 UI 显示小写为转写，过滤做大小写不敏感兜底，AC-30）。

### 6.2 分层接线（四层，单向依赖）

1. **L1 `ble/native.ts`（新文件，唯一原生出口）**：封装 `react-native-ble-plx`（DEC-1）——运行时权限分支请求（CHK-1）、适配器 `state()`、`scanAndWatch`（RSSI 归集）、`connect+discoverServices(0xFFA0)`、`writeCharacteristicWithoutResponseForDevice(0xFFA1)`、`monitorCharacteristicForDevice(0xFFA2)`（base64→`Uint8Array`，DEC-4）；Web 恒 `unavailable`；iOS 分支留接口返回 unavailable（U-3）。
2. **L2 能力门接真**：`scanner.ts` 的 `bleAvailable()` 改为 L1 能力三与（权限 + 适配器 + 模块可用）；`setBleAvailableForTest` 钩子保留（IT 装配档依赖）。
3. **L3 协议层**：`blufi.ts` 扩展（DEC-3 不拆新文件）——`encodeFrame(): Uint8Array`（帧字节序列化含 CRC16）、`BluFiFrameAssembler`（分包重组 + seq 校验）、DH 上下文（BigInt 模幂）与 MD5 密钥派生、AES-CTR 字节域加解密（CryptoJS WordArray↔Uint8Array 互转）。**双域共存**：既有字符串域 `buildFrame` 保留（装配链档 IT 的既有断言契约），字节域为真机契约——装配档与真机档两条 IT 各自断言（IP-8 向量档防假绿）。
4. **L4 api.ts 接真**：`scan()` 数据源接 L1 真扫描（`scanDevices` 过滤逻辑不变）；`connect()` 真连接 + 服务发现（`beginSession` 保持）；`configure()` 语义保持，`transport.write` 注入 L1 真实写；notify → 帧重组 → `translateStageEvent`（`receiveStage` 幂等保持）。
5. **Wi-Fi**：native 分支已接 `react-native-wifi-reborn`（`20261209_wifi-scan-list` 交付）；本期补 CHK-3 位置服务引导（空结果 + 位置服务关 → 专文案）。

### 6.3 权限与降级矩阵

| 场景 | 行为 | AC |
|---|---|---|
| Android 12+ 未授权 | 请求 `BLUETOOTH_SCAN/CONNECT` | AC-29 |
| API<31 未授权 | 请求 `ACCESS_FINE_LOCATION` | AC-29（CHK-1） |
| 权限拒绝 | `permissionDenied` 归 F-2；再进可重试 | AC-29 |
| 蓝牙未开 | 引导提示 + `Linking.openSettings()`（零原生改动，修正 CHK-4 推荐为 settings 页跳转） | AC-36 |
| Wi-Fi 空结果 + 位置服务关 | `pair.wifi.location_off` 引导 | AC-35（CHK-3） |
| Web | 恒 unavailable（既有） | AC-28 |

### 6.4 改动文件清单（实现期范围）

新增：`src/moecat/pairing/ble/native.ts`。修改：`ble/scanner.ts`、`ble/blufi.ts`、`pairing/api.ts`、`Pair1Screen.tsx`（蓝牙未开引导）、`Pair2Screen.tsx`（位置服务提示）、`pairing/i18n-entries.ts`、`locales/{zh,en}.ts`；测试：`__tests__/` 新增帧向量与握手向量单测 + `__tests__/it/PairNativeLinkIT.test.tsx`。`AndroidManifest.xml` 零改动（合并 manifest 已含全部蓝牙权限）。

## 变更记录

- `20261211_ble-native-link/D-CHA-02`｜状态 `pending-impl-sync`｜batchId `20261211_ble-native-link-b1`｜方向：实现期暴露 SPEC 事实错误回流（I-4.4.1）｜变更项：§6.1 三处契约纠偏——① 帧格式改为 GATT 在线实际字节 `TYPE|FC|SEQ|LEN(1B)|DATA|[CRC(2B LE)]`（无 SOF/VER/EOF、LEN 单字节）；② CRC 纠为 `esp_crc16_be(0,·)`（≡ CRC-16/CCITT-FALSE，poly 0x1021，覆盖 SEQ+LEN+DATA，2B LE，先算 CRC 后加密且 CRC 不加密）；③ 密钥派生纠为 SHA-256(share_key 全量)→psk 32B（AES-256），IV 纠为 SHA-256("blufi_enc"/"blufi_dec"‖share_key)[:16] 域分隔双 CTR 连续流｜原因：原口径凭官方文档记忆转写、未经源码逐段核实；已对 `moe_bluetooth.cc` + IDF `blufi_prf.c`/`esp_rom_crc.c`/`blufi_int.h` 核实纠偏｜对端同步：`data-model.md`（DM-CHA-02）、`integration-test.md`（TC-CHA-02）、`tasks.md`（T30/T33）、`loop-state.json`｜关联 AC-31/AC-32。
- `20261211_ble-native-link/D-CHA-01`｜状态 `pending-impl-sync`｜batchId `20261211_ble-native-link-b1`｜方向：新需求（B 完整闭环）｜变更项：新增 §6（固件契约事实核实 / 四层接线 / 权限降级矩阵 / 改动文件清单）；U-1/U-2 收敛关闭（esp_blufi 标准 + ffdhe3072 BigInt 可承载）；CRC8 笔误纠 CRC16-CCITT(init 0x55AA)；CHK-4 推荐修正为 `Linking.openSettings`（零原生）｜对端同步：`spec.md`（F-CHA-01 / F-4 / AC-28~36）、`data-model.md`（DM-CHA-01）、`xiaozhi-esp32-mobile-ui.md`（UI-CHA-01）、`integration-test.md`（TC-CHA-01）｜关联 AC-28~AC-36。
- `20261209_wifi-scan-list/D-CHA-05`｜状态 `pending-impl-sync`｜batchId `20261209_wifi-scan-list-b1`｜方向：用户裁定回流（CHK-1/4/5）｜变更项：结论 8 降级/幂等/列表口径改写（添加其它网络手填、点选锁定、信号+锁标、SSID 去重）、结论 9 从「5GHz 过滤」改为「全量呈现 + 点选 5G 提示阻断」、目录树 scanner 职责改频段透传+去重｜对端同步：`spec.md`（F-CHA-07 / AC-18/AC-24~AC-27）、`data-model.md`（DM-CHA-05）、`xiaozhi-esp32-mobile-ui.md`（UI-CHA-06）、`integration-test.md`（TC-CHA-06）｜关联 AC-18/AC-24~AC-27。
- `20261209_wifi-scan-list/D-CHA-04`｜状态 `pending-impl-sync`｜batchId `20261209_wifi-scan-list-b1`｜方向：需求→设计｜变更项：新增结论 8（手机原生扫描数据源 / 第三方选型 / 降级 / 幂等 / 零改动面）、结论 9（5GHz 频段过滤 + 启发式兜底），技术上下文、目录树、复杂度表同步｜对端同步：`spec.md`（F-CHA-06 / AC-24~AC-27）、`data-model.md`（DM-CHA-04）、`xiaozhi-esp32-mobile-ui.md`（UI-CHA-05）、`integration-test.md`（TC-CHA-05）｜关联 AC-24~AC-27。
- `20261202_ble-provisioning` 新建本份（方案之纲 5 条结论 + 技术上下文 + Project Structure + 基线门禁 + 复杂度表）。
- `20261202_ble-provisioning/D-CHA-02`｜状态 `pending-impl-sync`｜batchId `20261202_ble-provisioning-b1`｜方向：用户裁定回流（DEC-1/2/3 + CHK-1/3/4/5）｜变更项：结论 5 改写为定稿（BLE 库选 A、Web 选 A、四屏自绘选 A）、新增结论 6（友好名 vs 广播名映射）、结论 7（成功事件来源 + 占位口径）、技术上下文两行由 NEEDS CLARIFICATION 改定稿值｜原因：用户「记住网络不要了，其它按推荐」｜对端同步：`spec.md`（F-CHA-02）、`data-model.md`（DM-CHA-02）、`xiaozhi-esp32-mobile-ui.md`（UI-CHA-02）、`integration-test.md`（TC-CHA-02）｜关联 AC-1/AC-2/AC-5/AC-6/AC-7。

- `20261203_pair-align/D-CHA-03`｜状态 `pending-impl-sync`｜batchId `20261203_pair-align-b1`｜方向：需求→设计（AC-17~AC-22 界面对齐原型）｜变更项：①新增 `StepIndicator` 三段步骤条组件（Pair1~3 传 step）；②Pair1 脉冲动画用 RN Animated 双环 + SVG 设备图复刻（无登记位图，U-2）；③Pair2 SSID 选择按钮形态（展开手填 + `api.scanWifi` 设备扫描列表，U-3）+ 2.4GHz 启发式校验（SSID 含 5G 关键词阻断，U-1）+ 告警条容器；④Pair3 SVG 渐变进度环（react-native-svg，strokeDashoffset）+ 阶段徽章三态 + 失败「返回 Pair2」；⑤Pair4 会话 `ssid` 展示 + 对勾角标 SVG + 胶囊横排；⑥`nav.title.Pair1~4` 译文改判（添加设备/连接 Wi-Fi/正在连接/连接成功）；⑦`api.scanWifi` 新签名（走既有 ble 传输）；协议链路（帧/握手/阶段事件）零改动、固件零改动（INV-4）｜对端同步：`spec.md`（F-CHA-03）、`data-model.md`（DM-CHA-03）、`xiaozhi-esp32-mobile-ui.md`（UI-CHA-03）、`integration-test.md`（TC-CHA-03）。