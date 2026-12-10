# 交付证据快照：20261210_wheel_gesture（移动端滚轮时间控件手势归属）

> 组件：`moecat-remind`；需求 ID：`20261102_moecat-remind` 第 8 轮缺陷修复（`batchId=20261210_wheel_gesture`）；范围：仅 `xiaozhi-esp32-mobile`（服务端 / 固件零改动）。
> 需求来源：用户 2026-12-10 报「闹钟滑动选择时间控件滑动时总变成滑动外层界面」；根因为 RN 响应器协商「捕获阶段先于冒泡阶段」，祖先 `ScrollView`（编辑页 `keyboardShouldPersistTaps="handled"`）在起始阶段即抢到响应者。

## 1. 批次与范围

- 批：`20261210_wheel_gesture`（frozenAt 2026-12-10；变更记录 F-CHA-09 / D-CHA-08 / UI-CHA-04 / TC-CHA-07）。
- 需求 worktree 分支：`xiaozhi-esp32-moecat-remind-wheel-gesture`（worktree 路径 `/home/leiyf/esp/xiaozhi-esp32/.worktrees/moecat-remind-wheel`；提交链：`a4a2dbb6` SPEC 回流 → `f6378ece` 实现 + 单测 → 交付归档提交）。

## 2. 任务 → AC → 证据（tasks.md T1~T3 全量 [x]）

| 任务 | 回链 AC | 证据 |
| --- | --- | --- |
| T1 滚轮手势独占 + 点按/拖动分流（组件改造） | AC-48 / AC-49 | `src/moecat/remind/wheel/TimeWheelPicker.tsx`：视口挂 `onStartShouldSetResponderCapture`（恒真）抢手势；项由 `Pressable` 改为不参与响应器竞争的 `View`（保留 testID / 选中态 / `onAccessibilityTap`）；项 `onTouchStart` 记录命中序号；释放按位移阈值分流；纯函数 `resolveWheelRelease` |
| T2 单测同步（滚轮单测 + 编辑页单测 + 集成测试调用点） | AC-48 / AC-49（守护 AC-10 / AC-24 / AC-28） | `__tests__/remind/wheel/TimeWheelPicker.test.tsx` 8 用例全绿（新增 4 条带 AC 号用例）；`EditorScreen.test.tsx` / `RemindScreenAssemblyIT.test.tsx` 滚轮调用点改走 `onAccessibilityTap` |
| T3 全量回归 + 证据回填 | AC-48 / AC-49 交付闸门 | `npx jest __tests__/remind --runInBand`：13 套件全绿（含 IT-1~IT-11 档 remind 域用例）；`npx eslint src/moecat/remind __tests__/remind`：0 error（仅既有 warning）；`npx tsc --noEmit`：本次改动相关文件 0 error（仓库既有 21 项基线错误与本需求无关） |

## 3. 完工检查（阶段 C）

1. **AC 全覆盖**：`grep "AC-48\|AC-49" __tests__/remind` 命中 4 条带号测试方法（捕获接管 / 拖动仅回填本列 / 点按命中直接选中 / 纯函数分流与越界夹取）；AC-10 / AC-24 / AC-28 既有断言口径不变、全部仍绿。
2. **集成点全覆盖**：`integration-test.md` 集成点矩阵 IP-1~IP-11 缺口 0 不变（TC-CHA-07 登记：纯组件内行为，无新增 IT）。
3. **交付物齐备**：需求份（spec.md + AC-48/AC-49 + F-CHA-09）、设计份（design.md §3.6 + D-CHA-08）、界面设计（mobile-ui.md UI-C2/UI-C3 + UI-CHA-04）、集成测试设计（TC-CHA-07）、任务清单（T1~T3）、代码与单测、证据快照（本文件）齐备。
4. **一致性**：SPEC 需求/设计 → 实现 → 单测三方一致；取值契约（`HH:MM`、0–23 / 0–59、列间互不影响）、对外请求与响应体、状态分区、文案与令牌键集零变化。

## 4. 缺口四分类

- **missing**：0（AC-48 / AC-49 均有带号测试）。
- **partial**：0。
- **contradicts**：0。
- **unrequested**：0（改动仅落在滚轮组件与其单测 + 既有测试调用点适配；未顺带改其它交互面）。

## 5. 遗留风险与后续

- **真机手势待 UAT 复核**：单测以「模拟手势 + 捕获接管配置」机检，Android / iOS 真机上的实际手感（拖动跟手、惯性边界）需 ⑤ 用户验收测试复核；若真机仍偶发「页面随滚轮滚动」，按 `design.md` §3.6 风险条追加兜底（滚轮交互期间禁用外层滚动）。
- **Web 端待实测**：`react-native-web` 的滚动由浏览器原生处理，若 Web 端仍随页面滚动，需追加同口径兜底（`touch-action` / 外层滚动禁用）。
- **第 7 轮固件批次状态**：其 worktree 与分支已丢失（`loop-state.json` 记 `pendingChangeIds` 仍含 F-CHA-08 / D-CHA-07 / TC-CHA-06），需另建 worktree 续做，与本轮无关。
