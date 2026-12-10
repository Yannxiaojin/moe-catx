---
feedbackId: FB-20261210-mobile-scroll-contract
captureStage: IMPLEMENT
triggerSource: 用户反馈「android移动端中好多页面都不支持滚动」
deviationType: 规范缺失（工程基线未约定移动端滚动容器写法）
requirementId: 20261210_android-scroll
component: xiaozhi-esp32-mobile
relatedSkills: implement
status: 待挑选
---

# 移动端缺「滚动容器写法契约」，导致多屏在 Android 上不可滚

## 期望 vs 实际

期望：移动端每个可滚动页面都有统一、可机判的滚动写法约定（新屏照此写即不会在 Android 上失效），且该约定在工程基线（`xiaozhi-esp32-mobile/AGENTS.md`）中可查。

实际（2026-12-10）：全工程 26 处 ScrollView 无任何统一约定，写法四散：

- 3 处（设备详情 / 设备切换 / 设备注册）把 `contentContainerStyle` 指向带 `flex: 1` 的样式 → RN 不给 contentContainer 叠 base 样式，内容被钉死成一屏高，既无滚动范围，溢出部分又被 Android 裁掉（iOS 不裁剪 → 表现为「只有 Android 不能滚」）；
- 11 处竖向 ScrollView 完全不声明 `style`，高度靠 Yoga 推导，Android 上按内容撑开并被父容器裁剪；
- 底部自绘 TabBar 绝对定位覆盖内容，底部 ~86px 的竖向手势被 TabBar 吞掉；
- 竖向容器内嵌横向 ScrollView 未做嵌套滚动仲裁，Android 默认参与仲裁 → 竖向手势被内层抢走。

问题在 Android 真机上才暴露，iOS 因不裁剪子 View 看不出差异，因此一直没被发现。

## 根因归因

规范缺失：`xiaozhi-esp32-mobile/AGENTS.md` 的「编码规范 / 页面写法约束」只约束了取值来源、文案来源、状态来源、请求出口与返回键口径，**未对滚动容器提出任何写法判据**；也没有「ScrollView 必须声明高度约束 / contentContainer 不得用 flex:1 / 横向嵌套需交还竖向优先 / 悬浮 Tab 需让出底部手势区」这类可机判条款。属「补一条规范后同类问题不会再发生」的规范可进化信号（本次已用 `__tests__/moecat/scroll-contract.test.tsx` 落成机判，但工程基线仍无文字口径，新增屏仍可能重犯）。

## 回流落点建议（候选，由用户挑选，AI 不擅自改 skill）

- `xiaozhi-esp32-mobile/AGENTS.md`「编码规范」增「滚动容器写法契约（强制）」小节，写清四条判据：① 竖向 ScrollView 必须声明 `style={{flex:1}}` 显式高度约束；② `contentContainerStyle` 不得使用 `flex: 1`（用 `flexGrow: 1`）；③ 横向 ScrollView 嵌在竖向容器内必须 `nestedScrollEnabled={false}`；④ 悬浮底部导航须让出底部手势区（容器 `pointerEvents="box-none"` 或内容底部留白）。
- 或：把该契约写成 `specs/specs/moecat-app/specify/moecat-mobile-ui.md` 的 UI-Cn 条款（界面功能卡），使契约随 SPEC 演进。

> 本次修复已落地（13 个源文件 + 1 个契约测试），并已在 `xiaozhi-esp32-mobile/__tests__/moecat/scroll-contract.test.tsx` 建立机判（SC-1~SC-4，覆盖全量 ScrollView 扫描 + TabBar/嵌套仲裁运行时断言）。
