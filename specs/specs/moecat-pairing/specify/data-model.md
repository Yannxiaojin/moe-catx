# 数据模型：moecat-pairing（配网向导 · 无持久化）

> 子工程：`xiaozhi-esp32-mobile`。本组件**无数据库表、无服务端表、无字典、无菜单、无本地持久化**。
> 所有配网运行态（会话、扫描结果、进度、失败原因）仅存在于应用内存，随向导结束释放；Wi-Fi 凭据不落本地、不写状态中心分区（INV-3）。
> 本节只定义**运行时结构形状**与文案键集登记，供 `-ui.md` 引用；不定义任何表（无 `DM-n`，因无持久化实体）。

## 1. 结构总览

| 结构 | 形态 | 生命周期 | 落点 | 是否持久化 |
|---|---|---|---|---|
| 配网会话 `ProvisionSession` | 运行期对象 | Pair1 建立 → Pair4/取消结束 | `src/moecat/pairing/types.ts` | 否 |
| 配网发现项 `BleDeviceItem` | 运行期对象 | 单次扫描 | `src/moecat/pairing/types.ts` | 否 |
| Wi-Fi 凭据 `WifiCredential` | 运行期对象（内存，下发后即弃） | 单次下发 | `src/moecat/pairing/types.ts` | 否 |
| 配网阶段事件 `ProvStageEvent` | 运行期对象（标准 BluFi 上报转译） | 单帧 | `src/moecat/pairing/ble/blufi.ts` | 否 |
| 手机侧扫描项 `WifiScanItem` | 运行期对象（手机原生扫描归一） | 单次 Pair2 进屏扫描 | `src/moecat/pairing/types.ts` | 否 |
| 扫描结果包 `WifiScanResult` | 运行期对象（列表 + 可用态 + 失败原因） | 单次扫描 | `src/moecat/pairing/types.ts` | 否 |
| 文案键集 `PAIR_TEXT_KEYS` | 编译期字面量联合 | 模块常量 | `src/moecat/pairing/i18n-entries.ts` | 否 |

> 不新增任何 `DM-n` 表条目：本组件无 DDL、无迁移、无 vp-config 配置对象（移动端非低代码平台页面，配网四屏为 RN 自绘）。

## 2. 运行时结构（字段逐项给全）

### 2.1 配网会话 `ProvisionSession`

| 键 | 类型 | 含义·口径 | 必填 |
|---|---|---|---|
| `stage` | `'idle' \| 'scanning' \| 'deviceConnected' \| 'configuring' \| 'awaitingResult' \| 'success' \| 'failed'` | 会话阶段；迁移路径见 `spec.md` F-1 状态机 | 是 |
| `deviceId` | `string \| null` | 已连接设备标识（扫描列表中的设备 id）；未连接为 null | 是 |
| `failureReason` | `FailureReason \| null` | 最近一次失败原因；成功态为 null | 否 |
| `startedAt` | `number` | 会话建立时间戳（Date.now），用于超时判定 | 是 |
| `ssid` | `string \| null` | 用户在 Pair2 提交的 Wi-Fi 名称（Pair4 成功页展示用；不含密码、非敏感项） | 是 |

### 2.2 配网发现项 `BleDeviceItem`

| 键 | 类型 | 含义·口径 | 必填 |
|---|---|---|---|
| `id` | `string` | 广播设备唯一标识（平台返回） | 是 |
| `name` | `string` | 广播名；**仅展示名称符合本产品配网广播名的设备**（AC-2） | 是 |
| `rssi` | `number` | 信号强度（dBm），用于排序与「信号强/弱」文案 | 是 |
| `bound` | `boolean` | 是否已绑定（广播数据标志位，未绑定才可配网） | 是 |

### 2.3 Wi-Fi 凭据 `WifiCredential`

| 键 | 类型 | 含义·口径 | 必填 |
|---|---|---|---|
| `ssid` | `string` | Wi-Fi 名称；非空、仅 2.4GHz（AC-3） | 是 |
| `password` | `string` | Wi-Fi 密码；非空；**仅在内存中，经标准 BluFi 加密帧下发后立即释放**（AC-4） | 是 |

### 2.4 配网阶段事件 `ProvStageEvent`

| 键 | 类型 | 含义·口径 | 必填 |
|---|---|---|---|
| `stage` | `'bleConnected' \| 'credentialSent' \| 'wifiConnecting' \| 'wifiOk' \| 'wifiFail' \| 'bound'` | 由标准 BluFi 上报转译的阶段；进度环四阶段取前四类映射 | 是 |
| `detail` | `string \| null` | 失败原因详述（仅 `wifiFail` 时非空），映射为 F-2 的可读文案 | 否 |

> 阶段→进度映射：`bleConnected`→阶段1完成、`credentialSent`→阶段2完成、`wifiConnecting`→阶段3进行中、`wifiOk`→阶段3完成+阶段4进行中、`bound`/成功事实→阶段4完成；重复事件不推进（AC-5）。
> **成功判据来源（2026-12-02 裁定）**：`wifiOk` 由标准 BluFi 的 Wi-Fi 连接状态上报（`ESP_BLUFI_EVENT_REPORT_WIFI_CONNECT_STATE` 成功态）转译；凭据写入事件只转译为 `credentialSent`（阶段2），不判成功。
> **Pair4 信息占位（2026-12-02 裁定）**：固件版本与电量取服务端既有推送或广播可选字段，取不到显示「—」，不伪造数值。

### 2.5 手机侧扫描项 `WifiScanItem`（2026-12-09 新增）

| 键 | 类型 | 含义·口径 | 必填 |
|---|---|---|---|
| `ssid` | `string` | 手机扫描到的网络名称；非空；即 UI 列表展示与点选填入的值（AC-24/AC-25） | 是 |
| `band` | `'2.4g' \| '5g' \| 'unknown'` | 扫描源给出的频段；**全量进入 UI 列表（含 `'5g'`）**，`'5g'` 项选中后提示不支持并阻断提交，`'unknown'` 按启发式（AC-27 / U-1） | 是 |
| `rssi` | `number \| null` | 信号强度（dBm）；映射为「强/弱」在列表渲染（CHK-1）；取不到显示「—」占位不伪造 | 是 |
| `secure` | `boolean \| null` | 是否加密；渲染加密锁标（CHK-1），不参与凭据下发语义 | 是 |

### 2.6 扫描结果包 `WifiScanResult`（2026-12-09 新增）

| 键 | 类型 | 含义·口径 | 必填 |
|---|---|---|---|
| `items` | `WifiScanItem[]` | **全量扫描候选列表（含 5GHz 项，按 SSID 去重取最强）**；空数组表示无可见网络或能力不可用 | 是 |
| `available` | `boolean` | 手机侧扫描能力是否可用（原生权限/平台能力门）；false 时 UI 走降级提示（AC-26） | 是 |
| `reason` | `'unavailable' \| 'permissionDenied' \| 'failed' \| null` | 不可用原因：平台能力缺失 / 权限拒绝 / 扫描失败；available=true 时为 null | 否 |

> 扫描结果仅内存态、不写状态中心分区、不落盘、不上传（INV-3 凭据零明文同样适用于扫描项 SSID 的持久化禁令）。

### 2.7 失败原因枚举 `FailureReason`

| 取值 | 含义 | 回链 |
|---|---|---|
| `noDevice` | 扫描超时无目标设备 | AC-9 |
| `permissionDenied` | 蓝牙/位置权限未授予 | AC-10 |
| `authFail` | Wi-Fi 认证失败 | AC-11 |
| `noAp` | 找不到目标网络 | AC-11 |
| `timeout` | 连接超时 | AC-11 |
| `deviceDisconnected` | 设备断开 | AC-12 |
| `cancelled` | 用户取消 | AC-12 |
| `unknown` | 其它（通用提示） | F-2 |

### 2.8 传输域运行时结构（20261211_ble-native-link 新增，D-CHA-02 源码口径）

| 结构 | 字段 | 含义·口径 | 必填 |
|---|---|---|---|
| `BluFiByteFrame` | `bytes: Uint8Array` | 帧字节流（GATT 载荷）：`TYPE(1B)\|FC(1B)\|SEQ(1B)\|LEN(1B)\|DATA\|[CRC(2B LE)]`——**无 SOF/VER/EOF**；`encodeFrame` 编码产物、`BluFiFrameAssembler` 重组产物（D-CHA-02） | 是 |
| `HandshakeContext` | `privateKey: bigint`、`publicKey: Uint8Array(384B)`、`sharedKey: Uint8Array(384B)`、`psk: Uint8Array(32B)` | DH ffdhe3072 派生上下文；`psk = SHA-256(sharedKey 全量)`（AES-256 密钥）；IV 为派生量不落结构：enc=SHA-256("blufi_enc"‖sharedKey)[:16]、dec=SHA-256("blufi_dec"‖sharedKey)[:16]；仅内存态、会话结束即弃，不持久化（D-CHA-02） | 是 |

## 3. 文案键集登记（pair.*）

> 键名规则沿用 `moecat-app` DEC-12：`<域>.<语义>` 点分小写英文；键集为字面量联合，取值表为唯一文案出处。本组件为 `pair.*` 域登记处，取值写入 `zh.ts`/`en.ts`（实现阶段）。

| 键 | 用途 | 回链 AC |
|---|---|---|
| `pair.search.title` / `pair.search.scanning` / `pair.search.empty` / `pair.search.found` / `pair.search.rescan` / `pair.search.hint1~3` / `pair.search.help` | Pair1 屏标题/状态/空态/设备卡/重新搜索/步骤说明/帮助 | AC-1/AC-9 |
| `pair.wifi.title` / `pair.wifi.subtitle` / `pair.wifi.ssid` / `pair.wifi.password` / `pair.wifi.eye` / `pair.wifi.band_hint` / `pair.wifi.band_hint_full` / `pair.wifi.next` | Pair2 屏标题/副文案/字段/显隐无障碍标签/双频提示（短提示 + 完整告警条）/提交；**无「记住网络」键**（2026-12-02 用户裁定取消）；`subtitle`/`eye`/`band_hint_full` 为 `20261203_pair-align`/`20261209_wifi-scan-list` 文案对账回补登记（原表遗漏，实现已使用） | AC-1/AC-3/AC-18 |
| `pair.wifi.scanning` / `pair.wifi.scan_empty` / `pair.wifi.scan_unavailable` / `pair.wifi.scan_permission` / `pair.wifi.scan_failed` / `pair.wifi.custom_hint` / `pair.wifi.rescan` | Pair2 手机侧扫描中 / 空结果 / 能力不可用（Web/iOS）/ 权限拒绝 / 扫描失败 / 自定义输入提示 / 重新扫描按钮（2026-12-09 新增，zh/en） | AC-24/AC-26 |
| `pair.wifi.add_other` / `pair.wifi.band_5g_unsupported` / `pair.wifi.signal_strong` / `pair.wifi.signal_weak` | Pair2 列表末尾「添加其它网络」链接 / 选中 5GHz 时的「不支持 5GHz，仅支持 2.4GHz」提示 / 信号「强」/ 信号「弱」（2026-12-10 CHK-1/4/5 新增，zh/en） | AC-24/AC-25/AC-27 |
| `pair.connect.title` / `pair.connect.stage1~4` / `pair.connect.hint` / `pair.connect.cancel` / `pair.connect.fail.*` | Pair3 屏标题/四阶段/取消/失败原因文案 | AC-1/AC-5/AC-11 |
| `pair.done.title` / `pair.done.subtitle` / `pair.done.wifi` / `pair.done.firmware` / `pair.done.battery` / `pair.done.start` | Pair4 屏成功态 | AC-1/AC-7 |

> `nav.title.Pair1~4` 已由 `moecat-app` 的 NAV 登记处提供（`locales/zh.ts:365-368`），本组件不重复登记，仅复用。

## 变更记录

- `20261202_ble-provisioning` 新建本份（无表声明 + 运行时结构 5 类 + 文案键集登记）。
- `20261202_ble-provisioning/DM-CHA-02`｜状态 `pending-impl-sync`｜batchId `20261202_ble-provisioning-b1`｜方向：用户裁定回流｜变更项：文案键集删除 `pair.wifi.remember`（记住网络取消）；§2.4 补成功事件来源（标准 BluFi Wi-Fi 连接状态上报→wifiOk）与 Pair4 固件/电量占位口径｜原因：用户「记住网络不要了，其它按推荐」｜对端同步：`spec.md`（F-CHA-02）、`design.md`（D-CHA-02）、`xiaozhi-esp32-mobile-ui.md`（UI-CHA-02）｜关联 AC-1/AC-3/AC-5/AC-6/AC-7。

## 变更记录

- `20261203_pair-align/DM-CHA-03`｜状态 `pending-impl-sync`｜batchId `20261203_pair-align-b1`｜方向：需求→数据（AC-20 会话真实 SSID）｜变更项：§2.1 `ProvisionSession` 新增 `ssid: string | null` 字段（configure 写入、Pair4 展示、不含密码）｜对端同步：`spec.md`（F-CHA-03 / AC-20）、`design.md`（D-CHA-03）、`types.ts` 实现同步。
- `20261209_wifi-scan-list/DM-CHA-05`｜状态 `pending-impl-sync`｜batchId `20261209_wifi-scan-list-b1`｜方向：用户裁定回流（CHK-1/4/5）｜变更项：`WifiScanItem` band/rssi/secure 口径改为全量呈现 + 信号/锁标必渲染，`WifiScanResult.items` 改全量含 5G 去重，文案键集新增 `add_other`/`band_5g_unsupported`/`signal_strong`/`signal_weak` 4 键｜对端同步：`spec.md`（F-CHA-07）、`design.md`（D-CHA-05）、`xiaozhi-esp32-mobile-ui.md`（UI-CHA-06）、`integration-test.md`（TC-CHA-06）｜关联 AC-24/AC-25/AC-27。
- `20261211_ble-native-link/DM-CHA-02`｜状态 `pending-impl-sync`｜batchId `20261211_ble-native-link-b1`｜方向：实现期暴露 SPEC 事实错误回流（I-4.4.1）｜变更项：§2.8 落齐 DM-CHA-01 应新增而未落正文的传输域结构，并按源码口径修正——`BluFiByteFrame` 帧描述改为 `TYPE|FC|SEQ|LEN(1B)|DATA|[CRC(2B LE)]`（无 SOF/VER/EOF）；`HandshakeContext.psk` 改 `Uint8Array(32B)`（SHA-256(sharedKey 全量)，AES-256），IV 改「派生量不落结构、enc/dec 域分隔双 CTR 流」｜原因：与 D-CHA-02 同源｜对端同步：`design.md`（D-CHA-02）、`integration-test.md`（TC-CHA-02）、`tasks.md`（T30/T33）｜关联 AC-31/AC-32。
- `20261211_ble-native-link/DM-CHA-01`｜状态 `pending-impl-sync`｜batchId `20261211_ble-native-link-b1`｜方向：新需求（真机 BLE 通路）｜变更项：**零 DDL、零 vp-config**（BLE 配网不落任何表/实体/字典）；§2 新增传输域运行时结构口径——`BluFiByteFrame{bytes: Uint8Array}`（帧字节流，SOF/VER|FC/SEQ/LEN/CRC16/EOF 编解码产物）与 `HandshakeContext{privateKey: bigint, publicKey: Uint8Array(384B), sharedKey: Uint8Array(384B), psk: Uint8Array(16B)}`（DH ffdhe3072 派生上下文，仅内存态、会话结束即弃，不持久化）；文案键集 `pair.*` 新增 3 键（`pair.ble.disabled_hint`/`pair.ble.open_setting`/`pair.wifi.location_off`）｜对端同步：`spec.md`（F-CHA-01 / F-4 / AC-28~36）、`design.md`（D-CHA-01 §6）、`xiaozhi-esp32-mobile-ui.md`（UI-CHA-01）、`integration-test.md`（TC-CHA-01）｜关联 AC-28~AC-36。
- `20261209_wifi-scan-list/DM-CHA-04`｜状态 `pending-impl-sync`｜batchId `20261209_wifi-scan-list-b1`｜方向：需求→数据（手机侧 Wi-Fi 扫描）｜变更项：新增运行时结构 `WifiScanItem`（§2.5）/ `WifiScanResult`（§2.6），无持久化字段/表/字典（仍无 DM-n）；文案键集 `pair.*` 新增扫描中/空/不可用/权限/失败/自定义提示 6 键｜对端同步：`spec.md`（F-CHA-06 / AC-24~AC-27）、`design.md`（D-CHA-04）、`xiaozhi-esp32-mobile-ui.md`（UI-CHA-05）｜关联 AC-24/AC-26。