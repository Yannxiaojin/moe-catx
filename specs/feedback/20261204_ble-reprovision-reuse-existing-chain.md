# feedback：BLE 断网重配应复用既有配网链路，而非新增独立通道

## 触发场景

需求 `20261204_provision-mode-switch` 阶段 B 实现期发现：`wifi-provisioning` 设计份 F-12 / `board-moe` F-10 预设「独立有界 BLE 重配通道 + 超时定时器 + 角色互斥门控」，但目标固件 `xiaozhi-esp32-embedded2` 的运行态断链已有链路承接：`kNetworkDown` → `app::App::OnEvent` 确定性失败翻译 → `kNetworkConnectFailed` → `AppStateMachine` 迁入 `kProvisioning` → `ProvisionService::Enter()` 开配网入口（BLE 模式下即 BLE 入口）。

## 问题证据

- 运行态无独立 WiFi 重连循环/计数（`main/application.cc:375-394`、`main/state/app_state_machine.cc:306-313`）；5 次重连计数只在 `ProvisionService` 配网态分支（`components/framework/provision/provision_service.cc:388-398`）。
- 新增独立重配定时器会与既有链路双重 `StartBleProvisioning()`（board `MoeBleProvisioning::Start()` 无幂等守卫，`moe_bluetooth.cc:122-140`），并在配网成功 `StopConfigAp` 自伤断线窗口误触发（`provision_service.cc:347-375`）。
- 既有 BluFi 单例按需启停 + `Exit()` 回收已保证「不常驻、不残留广播」，无需新增低占空比常量/角色互斥。

## 处置（本次）

按「规格没写清按最小合理实现继续」实现：重配复用既有链路，AC-41/42/43 由 policy 门控 + Enter/Exit 进出配对兑现；不新增独立通道/定时器/角色。差异已写入三组件 `integration-test.md` 的「实现口径说明」与 tasks 的 `[口径调整]` 备注。

## 回流落点建议（不实时回补，待用户挑选）

- **落点**：`specs/specs/wifi-provisioning/specify/design.md` F-12 段 + `specs/specs/board-moe/specify/design.md` F-10 段（需求本身口径）。
- **建议**：下期触碰该组件 SPEC 时，把 F-12「独立有界通道」改写为「复用既有配网态链路，BLE 模式 Enter 即重配入口，Exit 回收保证不常驻」，F-10 相应删去「角色互斥/低占空比常量」，与固件实际架构对齐。
- **规范启示**：SPEC 设计阶段应先读目标子工程代码现状（尤其状态机/事件链路）再定「新增机制 vs 复用既有」——当前 specify 的「先质疑设计」覆盖了功耗/内存/分层，但未覆盖「是否已有等价链路可复用」，属 design 前置检查项缺口；若确认可进化，落点＝`.codebuddy/skills/specify/SKILL.md` 设计前置门禁（需用户从本 feedback 挑选后按 I-4.4 路由落地）。
