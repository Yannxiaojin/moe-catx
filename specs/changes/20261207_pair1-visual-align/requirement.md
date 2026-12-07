# 需求规格：Pair1 搜索设备界面按原型复刻（视觉对齐）

## 0. 需求元信息
- 变更来源：用户 2026-12-07 截图反馈「你搜索设备界面没有跟原型一样」；方案预览用户拍板「四项全修」：设备图 + 编号卡片 + 布局顺序 + 重搜同行，全部按 `design/project/Pair1.dc.html` 原型复刻
- 类型：修改已有（关联 `20261203_pair-align`）
- 影响聚合根：仅 `moecat-pairing`（单组件）
- 状态：进行中（SPEC 落盘）
- 分支/变更：需求分支 `xiaozhi-esp32-pair1-visual-align`（worktree `/home/leiyf/esp/xiaozhi-esp32-pair1-visual-align`，仅记录）

## 1. 原始需求
- 用户截图反馈：当前 Pair1（添加设备 → 搜索设备）界面与 `Pair1.dc.html` 原型不一致。
- 用户裁定：「四项全修（推荐）(设备图 + 编号卡片 + 布局顺序 + 重搜同行，全部按 Pair1.dc.html 原型复刻)」

## 2. 原型 vs 当前实现差异（逐项）
| # | 项 | 原型 `Pair1.dc.html` | 当前 `Pair1Screen.tsx` | 修复 |
|---|---|---|---|---|
| 1 | 设备图 | 中央 260×260 容器：实拍设备图 150×150（object-fit cover / object-position 50% 55%）+ 双环脉冲 + 虚线圈，top:122 | SVG 绘制 72×72 蓝牙圆盘，无真实设备图 | 换真实设备图 + 双环 + 虚线圈，尺寸对齐原型 |
| 2 | 步骤说明 | 三条带编号 1/2/3 的渐变卡片（圆角 20、渐变底、边框），top:466 | 三行纯文字（无编号、无卡片） | 改为编号卡片 |
| 3 | 布局顺序 | 图(122) → 状态(398) → 编号卡片(466) → 搜索标题行(640) → help(底部30) | 图 → 状态 → foundRow(重搜) → 设备卡 → help → 纯文字提示 | 重排为原型顺序 |
| 4 | 重新搜索 | 与 `{{foundTitle}}` 同一行右侧（top:640），空态也显示 foundTitle | 空态 foundTitle 为空 View，按钮单独悬浮在提示文字右侧 | foundTitle 常驻 + 按钮同行右侧 |

## 3. 业务影响面
| 对象 | 影响 | 风险 |
|---|---|---|
| `moecat-pairing` Pair1 屏 | 布局重排 + 编号卡片 + 真实设备图 | 中（纯视觉，零协议/状态机改动） |
| `PairAlignIT` / `PairAlign.test` | 断言从"控件存在"扩展到"布局序 + 卡片结构" | 低 |
| i18n | 编号卡片文案复用现有 `pair.search.hint1/2/3` 键集，零新增键 | 低 |
| 资源 | 新增 1 个设备图资源登记项（复用 `src/assets/images/home/expr-device.jpg` 或同类） | 低 |
| 服务端 / 固件 | 零改动 | — |

## 4. 未知项与假设
- U-1：原型 blob 资源 `_blob/dfe72d...` 不可用，工程内 `expr-device.jpg` / `clock-device.jpg` 与原型 preview 同源。假设：用 `expr-device.jpg` 作为 Pair1 设备图，新增资源 id `pair.device`（owner 本需求）；若与 Pair3 图不一致，后续可单独换源。
- U-2：原型空态 foundTitle 写死 "发现 1 台设备"（demo 态），与空态语义矛盾。假设：空态显示"发现 0 台设备"（复用 `pair.search.found_header` 的 `{count}` 插值，count=0），保持"重搜同行"结构且不谎报。
