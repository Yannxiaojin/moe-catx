# 证据快照 — 20261204_home-entry-pairing（moecat-device）

## 任务 → AC → 证据
| 任务 | AC | 证据 |
|---|---|---|
| T42 / T45 | AC-1 | `src/moecat/device/__tests__/DeviceNav.test.tsx` 两处空分支期望 Pair1（先红→转绿），非空路径与「每次先拉取」断言零改动 |
| T43 / T46 | AC-24 | `DeviceSwitch.test.tsx` + `__tests__/it/DeviceSwitchPageIT.test.tsx` 切换页按钮目标 Pair1 |
| T44 / T46 | AC-8 | `DeviceDetail.test.tsx` 空态兜底按钮 Pair1；**`useEffect` 空台账自动跳 `DeviceRegister`（AC-9 解绑兜底）本轮零改动** |
| T47 | AC-1/8/24 | 定向单测 + DeviceNavIT 全绿、tsc 零新增 |
| T48/T49 补完 | IP-3/IP-7/IT-4/IP-8 | 下游 IT 断言同步 Pair1，4 套件 16/16 passed |

## 范围澄清（用户未点名行为零改动）
- `DeviceDetailScreen.tsx` 的 `useEffect` 空台账自动跳 `DeviceRegister`（AC-9 解绑唯一设备兜底）不在用户拍板四处入口范围内，保持原样。
- Pair4「开始使用」→ `DeviceRegister`（AC-14）豁免保留（归 moecat-pairing）。

## 验证记录（2026-12-07）
- 定向 5 套件 63/63 passed（先红 6 失败 → 转绿）。
- 全量 jest 失败集合 ⊆ master 基线，零新增回归；tsc 与 master 一致（零新增）。
