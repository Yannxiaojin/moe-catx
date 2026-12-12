# 20261211_ble-native-link · 原始需求

## 需求元信息

| 项 | 值 |
|---|---|
| 需求 ID | 20261211_ble-native-link |
| 状态 | 进行中（SPEC） |
| 提出日期 | 2026-12-11 |
| 影响的聚合根 | `moecat-pairing`（修改既有，单组件增量） |
| 目标分支 | `xiaozhi-esp32-ble-native-link`（新 worktree，基于 master 72ae8633） |
| 关联需求 | 前置：`20261202_ble-provisioning`（逻辑层/UI/测试装配已交付）、`20261203_pair-align`（四屏对齐已交付）、`20261209_wifi-scan-list`（Wi-Fi 扫描适配层已交付） |
| 子工程 | 仅移动端（xiaozhi-esp32-mobile）；固件与服务端零改动 |

## 原始需求

用户反馈（2026-12-10 真机验证时）：「添加设备时，搜索不到 moe 机的 ble 蓝牙，但在手机自带的蓝牙上是可以搜索到 xiaozhi-blufi 的。」

AI 诊断结论：`moecat-pairing` 现状只交付了配网**逻辑层**（BluFi 帧对象构造/会话/阶段事件）、**UI 层**（Pair1–4 四屏）与**测试装配**（注入式扫描源/传输层）；真机 BLE **原生通路**（Android 运行时权限、BLE 扫描、GATT 连接与服务发现、帧读写与 notify、DH 加密握手）从未实现——能力门 `bleAvailable()` 在真机恒为 `false`，扫描恒返回空列表。设备侧广播正常（系统蓝牙可见 `Xiaozhi-Blufi`），固件 esp_blufi 实现完整。

用户拍板（2026-12-11）：走 **B 完整闭环**——扫描 + 连接 + BluFi GATT 读写/notify + 加密握手全接真，端到端配网可用；Wi-Fi 列表接真纳入本期；**本期不做**：设备绑定同步服务端（归 `moecat-device`）、iOS 端验证（Android 先行）。

前置收口（同日已完成）：主工作区在途改动已提交（383071d0）；`20261209_wifi-scan-list` merge 收口完成（b218867d + 72ae8633 测试补漏）、归档三件套完成、worktree 已清理。

## 业务影响面

- **移动端**（`xiaozhi-esp32-mobile`）：`src/moecat/pairing/` 全链路接真——能力门、扫描源、连接与服务发现、传输层（write/notify）、BluFi 帧字节序列化（SOF/seq/CRC8/分包）、DH 密钥交换与密钥派生、AES 加密；Android 权限请求与蓝牙适配器状态检测；`react-native-ble-plx`（已装）与 `react-native-wifi-reborn`（已装）接线。
- **固件**（`xiaozhi-esp32-embedded2`）：零改动（`components/board_moe/moe_bluetooth.cc` esp_blufi 标准实现已就绪，广播名 `Xiaozhi-Blufi`）。
- **服务端**（`xiaozhi-esp32-server`）：零改动。

## 未知项与假设

- **U-1**：假设固件 BluFi 安全协商遵循 esp_blufi 标准协议（negotiate vector + IV + SHA256 完整性校验）——设计期读 `moe_bluetooth.cc` 与 `BlufiSecurity` 实现核实；若与标准不一致，回流 CHK。
- **U-2**：假设 JS `BigInt` 可承载固件 DH 参数位宽（`DH_PARAM_LEN_MAX` 上限内，预计 ffdhe3072 或以下）——设计期核实后定稿；超宽则立 DEC 换方案。
- **U-3**：iOS 端本期限 Android，能力分支留接口不实装（升级条件：iOS 真机验收需求）。
- **U-4**：假设 `react-native-wifi-reborn` 在目标 Android 版本上可用（`20261209_wifi-scan-list` 已选型，真机未实跑）——实现期真机验证；不可用则降级手填（既有 AC-26 语义）。
