# 需求规格：添加设备入口统一改用新配网界面（Pair1）

## 0. 需求元信息
- 变更来源：用户 2026-12-04「添加设备时界面还是老的，使用新的配网界面来」；方案预览用户拍板「全部新设备入口（推荐）」：虚线卡 + helper 空台账 + `DeviceDetail`/`DeviceSwitch` 的「添加设备」统一到 `Pair1`；`Pair4 → DeviceRegister`（AC-14）保留豁免
- 类型：修改已有（关联需求 `20261203_pair-align` / `20261107_home-device-entry` / `20261107_device_manage`）
- 关联需求：`20261203_pair-align`（把首页右上入口与 OfflineForm 接到了 Pair1，但虚线卡/helper/详情页/切换页漏接线）
- 影响的聚合根 specs 清单：
  - `specs/specs/moecat-home/specify/`（修改，主：F-2/F-11 入口去向、AC-6/AC-36/AC-37、界面设计、集成测试）
  - `specs/specs/moecat-device/specify/`（修改：F-1 分发 helper 空台账分支、F-3 详情页「注册新设备」、F-7 切换页「注册新设备」、AC-1/AC-8/AC-24）
  - `specs/specs/moecat-pairing/specify/`（修改：AC-22 入口可达去枚举补全）
- 状态：进行中（完工后由 implement 阶段 C 更新 `changes.md` 状态为已交付）
- 分支/变更：需求分支 `xiaozhi-esp32-home-entry-pairing`（worktree `/home/leiyf/esp/xiaozhi-esp32-home-entry-pairing`，仅记录）

## 1. 原始需求
- 用户：「添加设备时界面还是老的，使用新的配网界面来。」
- 用户裁定（范围问题回答）：「全部新设备入口（推荐）(虚线卡 + helper 空台账 + DeviceDetail/DeviceSwitch 的"添加设备"统一到 Pair1；保留 Pair4→DeviceRegister（AC-14 豁免）)」

## 2. 业务影响面
| SPEC ID | 受影响对象 | 类型 | 风险 | 说明 |
| --- | --- | --- | --- | --- |
| moecat-home | 首页未绑定引导（顶部右上入口 + 404 虚线添加卡） | 行为修改 | 中 | 空台账入口去向从 `DeviceRegister` 改为 `Pair1` 配网向导；非空台账仍经 helper 分发保持 `DeviceDetail` |
| moecat-device | 入口分发 helper / 详情页「注册新设备」/ 切换页「注册新设备」 | 行为修改 | 中 | helper 空台账分支改 `Pair1`；两处「注册新设备」按钮改跳 `Pair1`；非空分发、注册表单自身零改动 |
| moecat-pairing | AC-22 入口可达性 | 验收口径细化 | 低 | 入口枚举补全为四处；Pair4「开始使用」→ `DeviceRegister`（AC-14）维持不变 |
| 服务端 / 固件 | 无 | — | 无 | 纯移动端导航改动，服务端接口与固件零改动 |

## 3. 未知项与假设
- U-1 原文未定义：空台账时 helper 是否仍需「先拉服务端清单」再判空。假设：保持既有「每次分发先拉服务端真相」语义（空台账 → Pair1），避免离线缓存假空误跳。影响：AC-1；验证方式：helper 单测断言先拉后判。
- U-2 原文未定义：详情页/切换页「注册新设备」按钮的文案键是否改。假设：文案键 `device.detail.add` 不变（仅跳转目标改变），不改 i18n 键集。影响：AC-8/AC-24；验证方式：静态断言文案键不变、导航目标断言改 Pair1。
