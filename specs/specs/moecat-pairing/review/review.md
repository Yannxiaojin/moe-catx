# 证据快照 — 20261207_pair1-visual-align（moecat-pairing）

## 任务 → AC → 证据
| 任务 | AC | 证据 |
|---|---|---|
| T24 资源登记 + IT 先红 | AC-23①④ / IP-5 | `src/moecat/assets/registry.entries.ts` 注册 `pair.device`；`__tests__/it/Pair1VisualIT.test.tsx` 3 用例（先红→转绿） |
| T25 单测先红 / T26 实现 | AC-23②③ | `src/moecat/pairing/__tests__/PairAlign.test.tsx` 新增 3 用例（编号卡片 / 四段顺序 / 重搜同行） |
| T26 实现 | AC-23 | `src/moecat/pairing/Pair1Screen.tsx`：实拍设备图 150×150 + 双环脉冲 + 虚线圈、三条编号渐变卡片、布局顺序（图→状态→卡片→搜索行→help）、foundHeader 常驻 count=0 + rescan 同行 |
| T27 完工 | AC-17~23 | pairing 3 套件 20/20 PASS；tsc 零新增（21=21）；CI=true pnpm web:build PASS；全量失败 ⊆ master 基线（零新增回归） |

## 阶段 B 验证记录（2026-12-07）
- 先红：2 套件 6 失败（AC-23 断言红）→ 转绿：17/17 PASS。
- 全量回归：worktree 19 失败 vs master 14 失败——5 个"疑似新增"经单独重跑全部确认为时序抖动（DeviceSwitchPageIT / WatchPrototypeIT / RoleSelectIT 单独跑两边均 PASS；DeviceMaintenanceIT 两边单独跑均 2 failed），零新增回归。
- **SPEC 假设纠正（I-4.4.1）**：SPEC 初稿写"编号卡片复用 pair.step1/2/3"，实际工程键为 `pair.search.hint1/2/3`（序号 UI 层渲染）；实现前已回写 spec/ui/IT/台账，零新增 i18n 键。

## 范围声明
- 纯视觉复刻：四屏状态机、BluFi 协议、配网会话结构、服务端、固件均零改动。
- AC-17「设备图 SVG 复刻」措辞由 AC-23 覆盖（实拍图替代 SVG 圆盘）；AC-17 其余控件齐备断言零回退。
