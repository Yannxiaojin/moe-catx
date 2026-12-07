# 证据快照 — 20261204_home-entry-pairing（moecat-home）

## 任务 → AC → 证据
| 任务 | AC | 证据 |
|---|---|---|
| T32 单测先红 / T34 实现 | AC-6 | `__tests__/moecat/home/HomeScreen.test.tsx` 两用例（虚线卡 + 顶部入口 → Pair1、零请求） |
| T33 IT-6 先红 / T35 回填 | IP-6 / IT-6 | `__tests__/it/MoeCatHomeDeviceEntryIT.test.tsx` 4 用例（空态两处入口 + 非空路径），`integration-test.md` 测试类表已回填 |
| T35 自检 | AC-6/36/37 | tsc 与 master 基线一致（零新增错误）、`pnpm web:build` 通过、全量 jest 失败集合 ⊆ master 基线 |

## 阶段 B 验证记录（2026-12-07）
- 先红：5 套件 6 失败（Pair1 断言红），57 既有通过 → 转绿：5 套件 63/63 passed。
- 全量回归：worktree 12 失败 ⊆ master 基线 14 失败（差 2 条为 master 侧 IT-20.5/20.6 时序抖动，单独重跑确认 master 稳定失败、worktree 未引入）。
- 类型检查：worktree 与 master 均为 21 个存量 `DeviceRecord.status` 错误，零新增；web:build 通过。

## 下游同步（阶段 C 补完）
- T48：`DeviceNavIT`（IP-3 AC1）、`DeviceSwitchPageIT`（IP-7 AC24）、`MeScreen.test.tsx`（AC-11/IT-4）三处空台账期望 DeviceRegister→Pair1，4 套件 16/16 passed。
- T49：`DeviceRegisterRoleIT` 来源样本一改导航直达注册屏（保留返回路径语义），全绿。
