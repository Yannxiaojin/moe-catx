# integration-test.md — devmode 跨单元集成测试设计（公共 · 按子工程分节）

## 分工与边界

- **单元测试**：从 `spec.md` 每条 AC 派生，测试名带 AC 号、`grep 'AC-1'` 可定位；本份不登记、不维护用例清单。
- **本份测什么**：跨单元耦合——移动端请求载荷 ↔ 服务端端点 ↔ 自建表落库 ↔ 掩码回显；服务端配置 ↔ 会话模型覆盖；测试连接端点 ↔ 本地桩兼容接口；迁移脚本 ↔ ORM ↔ 快照三处一致。
- **不测什么**：LLM 产出内容质量 / 界面观感 / 真实第三方服务可用性（归 ⑤ UAT）；单单元分支与边界（归单元测试）；设备端帧行为（本期固件零改动）。
- **谁跑**：③ IMPLEMENT 阶段 B 编码时不跑；阶段 C 交付闸门前实跑一次；④ 审核在主干复核。
- **子工程分节**：`xiaozhi-esp32-server` / `xiaozhi-esp32-mobile` / 跨子工程。

## 集成点矩阵（硬门禁：缺口必须为 0）

| # | 单元 A ↔ 单元 B | 靠什么耦合 | 现状 | IT | 档位 |
| --- | --- | --- | --- | --- | --- |
| IP-1 | 移动端保存/读取请求 ↔ 服务端三端点 ↔ `t_device_llm_configs` | 请求字段 ↔ handler 校验 ↔ DM-1 字段；统一响应体 `{ok,data}` | 未串起来跑过 | IT-1 | 真实链路档 |
| IP-2 | DM-1 配置 ↔ 会话初始化 ↔ LLM 实例替换 | `(user_id,device_id)` 读回 ↔ 临时模型配置 ↔ 出口请求参数 | 无 | IT-2 | 真实链路档 |
| IP-3 | 测试连接端点 ↔ 本地桩兼容接口 ↔ 结果分类 | 目标地址安全校验 ↔ 真实 HTTP 出站 ↔ 耗时/失败码 | 无 | IT-3 | 真实链路档 |
| IP-4 | `sql/migrations/` ↔ `core/user/models.py` ↔ `sql/schema.sql` | 表名/字段/约束/索引三处同口径 | 三份需同步新增 | IT-4 | 结构一致性档（静态断言，非外部契约） |
| IP-5 | 设备解绑流程 ↔ DM-1 配置表 ↔ 会话读取 | 解绑事务内物理删除 `(user_id,device_id)` 行；读取侧回退未配置态 | 无（2026-12-07 纠偏新增） | IT-5 | 真实链路档 |

矩阵缺口：0。

## 集成点详情

### IP-1 移动端请求 → 服务端端点 → 自建表 → 掩码回显 ｜ P0 ｜ `DevModeConfigIT`

- **链路**：`DevModeScreen` 点保存 → `devmode/api.ts` 经 `comm.request` 发 `POST /xiaozhi/device/llm-config` → handler 归属校验 + 加密 → upsert DM-1 → 返回 `{ok,data:{enabled,base_url,model,key_mask}}` → `GET` 回读并回显 ｜ [← 20261102_moecat-devmode]
- **真实依赖**：运行中的真实服务端（aiohttp，动态分配空闲端口，禁占 8000/8003/8013）、**独立干净临时库**（`/tmp/devmode-it-*.db`，禁连 `data/xiaozhi.db`）、真实 JWT 签发与校验、真实 HTTP `fetch`（非桩）。
- **断言**：① 保存响应 `ok=true` 且 `data.key_mask` 只含末四位明文 ② 库中 `encrypted_key` 不含明文、`key_mask` 与响应一致 ③ `GET` 回读地址/模型/掩码与保存时一致 ④ 另一账号读同设备返回 `ok=false` 且库中无新增写入 ⑤ 关闭态保存后再读 `enabled=false` 且其它设备配置不变（5 条）。
- **为什么单元测试抓不到**：端点单测只验请求解析，ORM 单测只验字段映射；只有真实串起「请求→鉴权→加密→落库→回读」才能发现字段错位、掩码误下发、越权漏判。
- **装配同构声明**：断言④⑤跨**权限上下文与用户归属**维度——测试装配须注入与生产同款的 Bearer 中间件与 `t_devices` 绑定关系（双账号样本），不得用单一用户拍平；临时库须先跑真实迁移建表，字段口径与生产一致。
- **档位**：【真实链路档】——断言「服务端应产出掩码 / 应拒绝越权」属外部系统产出义务，禁止用 sim 回环或 `fetch` 桩替代。
- **测试类**：`__tests__/it/DevModeConfigIT.test.tsx::DevModeConfigIT`（移动端侧装配链档，2 用例）+ `tests/test_devmode_integration_it.py::TestIT1SaveReadAndAuth::test_IT_1`（服务端侧真实链路档，T17 回填：原计划路径 `tests/test_devmode_config_it.py` 合并至本文件）。

### IP-2 自建表配置 → 会话初始化 → LLM 出口覆盖 ｜ P0 ｜ `DevModeSessionOverrideIT`

- **链路**：临时库预置 DM-1 启用态配置 → 建立真实设备对话会话（会话上下文携带 `device_id`）→ 会话初始化读配置并解密 → 替换本会话 LLM 实例 → 对话请求出口发往本地桩兼容接口 → 断言请求地址/模型/密钥来源 ｜ [← 20261102_moecat-devmode]
- **真实依赖**：运行中的真实服务端、独立临时库、本地桩兼容接口（真实 HTTP 服务，动态端口）、真实会话装配；**不使用真实第三方 LLM 账号**。
- **断言**：① 启用态出口请求使用配置中的地址与模型标识、密钥头来自解密结果 ② 关闭态出口请求使用服务端默认模型 ③ 密文损坏样本回退默认模型且会话未中断 ④ 其它设备的会话不受本设备配置影响（4 条）。
- **为什么单元测试抓不到**：覆盖钩子单测只能验证「给定配置能替换实例」，无法验证「会话上下文里的 device_id 是否真被查表消费」「回退后会话是否仍活着」这类跨生命周期行为。
- **装配同构声明**：断言④跨**设备归属**维度——测试须用两台设备的真实会话上下文（同一用户），不得把配置直接喂给 LLM 实例；会话装配链（上下文 → 覆盖点 → 出口）不得桩掉中间层。
- **档位**：【真实链路档】——断言「服务端应按设备配置产出请求」属外部系统产出义务。
- **测试类**：`tests/test_devmode_integration_it.py::TestIT2SessionOverride::test_IT_2`（T17 回填：原计划路径 `tests/test_devmode_session_override_it.py` 合并至本文件）。

### IP-3 测试连接端点 → 本地桩兼容接口 → 结果分类 ｜ P1 ｜ `DevModeTestConnectionIT`

- **链路**：`POST /xiaozhi/device/llm-config/test` → 地址安全校验 → 真实 HTTP 出站到本地桩兼容接口 → 桩按样本返回成功/鉴权失败/模型不存在/超时 → 端点返回分类结果 ｜ [← 20261102_moecat-devmode]
- **真实依赖**：运行中的真实服务端、本地桩兼容接口（真实监听、动态端口）、独立临时库（只读归属校验）。
- **断言**：① 成功样本返回 `reachable=true` 与非负整数 `elapsed_ms` ② 鉴权失败/模型不存在/超时三类返回可区分的 `code` ③ 内网地址与非法协议样本出站请求数为 0 且返回 `INVALID_ADDRESS` ④ 测试前后 DM-1 快照逐字段一致（4 条）。
- **为什么单元测试抓不到**：地址校验函数与 HTTP 客户端各自单测全绿，仍可能漏掉「校验在出站之后执行」的顺序错误；只有真实出站计数才能证伪。
- **装配同构声明**：断言③跨**网络目标可达性**维度——桩服务须真实监听动态端口；内网样本用真实内网地址字面量，不以 mock 函数替代校验路径。
- **档位**：【真实链路档】——断言「服务端应拒绝发起请求 / 应返回分类失败码」属外部系统产出义务。
- **测试类**：`tests/test_devmode_integration_it.py::TestIT3TestConnection::test_IT_3`（T17 回填：原计划路径 `tests/test_devmode_test_connection_it.py` 合并至本文件）。

### IP-4 迁移脚本 ↔ ORM ↔ 快照三处一致 ｜ P1 ｜ `DevModeSchemaIT`

- **链路**：`V20261207120000__add_device_llm_configs.sql` 在干净临时库实跑 → ORM 模型对该库读写 → 与 `sql/schema.sql` 的最终态逐字段对照 ｜ [← 20261102_moecat-devmode]
- **真实依赖**：干净临时 SQLite 文件、`python -m core.db_migrate` 真实执行、三份设计契约文本。
- **断言**：① 迁移后表名/字段/类型/唯一约束/索引与 `schema.sql` 逐项一致 ② ORM 写入后可读回、重复 `(user_id,device_id)` 写入触发唯一约束 ③ 字段名无数据库保留字、`t_` 前缀合规 ④ `schema_migrations` 记录该版本（4 条）。
- **为什么单元测试抓不到**：ORM 单测不跑迁移，迁移脚本单测不读 ORM；三处漂移只有实跑对账才发现。
- **装配同构声明**：本 IT 不涉及多租户/容器链，拍平不影响结论；但必须使用真实迁移执行器与真实 SQLite 方言，不以内存假库替代。
- **档位**：结构一致性档（静态 + 真实迁移执行，不声明外部系统契约产出义务）。
- **测试类**：`tests/test_devmode_schema_it.py::test_IT_4_schema_matches_migration_orm_snapshot`、`::test_IT_4_unique_constraint_and_orm_roundtrip`（T17 回填：结构档按函数而非类组织）。

### IP-5 设备解绑 → DM-1 物理删除 → 回退默认模型 ｜ P0 ｜ `DevModeUnbindIT`

- **链路**：设备解绑成功 → 同事务物理删除 `(user_id,device_id)` 的 DM-1 行 → 该设备读取配置返回未配置态 → 会话初始化走默认模型；另一台设备配置逐字段不变 ｜ [← 20261102_moecat-devmode / F-CHA-03]
- **真实依赖**：运行中的真实服务端、独立临时库（先跑全量迁移）、真实设备解绑端点、`t_devices` 双设备绑定样本。
- **断言**：① 解绑后库中该 `(user_id,device_id)` 行不存在（含密文与掩码列）② 该设备读取配置返回未配置态 ③ 该设备新会话出口请求使用默认模型 ④ 另一台设备配置逐字段与解绑前一致 ⑤ 删除失败时解绑主流程仍成功且告警可观测（故障注入）（5 条）。
- **为什么单元测试抓不到**：单测只能验证「删除语句能执行」，无法验证「解绑事务与删除是否同一事务」「删除后会话读取是否真回退默认」这类跨流程行为。
- **装配同构声明**：断言③④跨**设备归属与会话生命周期**维度——测试须用同一用户两台已绑定设备的真实解绑流程与真实会话上下文，不得直接执行 SQL `DELETE` 代替解绑流程。
- **档位**：【真实链路档】——断言「服务端应在解绑时物理删除并回退默认模型」属外部系统产出义务。
- **测试类**：`tests/test_devmode_integration_it.py::TestIT5UnbindPhysicalDelete::test_IT_5`（服务端真实解绑链路）+ `tests/test_devmode_unbind.py::test_AC_19_unbind_physically_deletes_config_and_spares_other_devices`、`::test_AC_19_delete_failure_warns_but_does_not_block_unbind`（故障注入）（T17 回填：原计划路径 `tests/test_devmode_unbind_it.py` 合并至本文件）。

## 本期不做与执行策略

| 不做的场景 | 原因 | 什么条件下做 |
| --- | --- | --- |
| 真实第三方 LLM 账号联调 | 凭据不入仓、成本高且不稳定 | 用户提供专用测试账号并显式授权后，升 IP-3 为真实第三方档 |
| 设备 `llm_changed` 下发与固件热切换 | 用户已裁定固件零改动（INV-5） | 固件具备模型热切换能力且产品要求设备感知时，另立需求 |
| 密钥明文回显与多设备批量配置 | 用户已裁定掩码回显；原型无批量入口 | 需求变更时另立需求 |
| iOS 原生构建验证 | 当前 Linux 环境不可达 | macOS 环境可用时按 mobile AGENTS.md 跑 `pnpm ios` |

- **执行**：服务端 `pytest tests/test_devmode*.py -v`（临时库 + 动态端口；21 用例全绿）；移动端 `pnpm test -- __tests__/devmode/ __tests__/it/DevModeConfigIT.test.tsx`（12 用例全绿）；结构档 `python -m core.db_migrate` + `pytest tests/test_devmode_schema_it.py -v`。
- **端口隔离**：IT 起服务一律动态分配空闲端口，禁占 8000（WS）/ 8003（HTTP）/ 8013（dev）/ 8081（Metro）。
- **数据卫生**：独立临时库 `/tmp/devmode-it-*.db`，测试结束清理；禁读写运行中的 `data/xiaozhi.db`。
- **跳过 ≠ 通过**：外部依赖不可达时如实记 `SKIPPED` 与原因，交付报告写明跳过条数；阶段 C 闸门前必须实跑一次。
- **种子数据**：临时库先跑全量迁移，再注入约定测试用户（双账号）、绑定设备（两台）作为已知基线；脚本幂等可重复。

## 变更记录

- `TC-CHA-01`（需求→设计，batchId `20261207_devmode-spec-01`）：`20261102_moecat-devmode` 新增本份 IP-1~IP-4 / IT-1~IT-4，矩阵缺口 0；三条真实链路档覆盖服务端契约产出义务（受影响 AC-5, AC-6, AC-9~AC-18）。
- `TC-CHA-02`｜状态 `pending-impl-sync`｜batchId `20261207_devmode-spec-01`｜7a 裁定回流：IP-3 断言③落定「公网 HTTPS / loopback HTTP、内网与其它协议拒绝且零出站」（CHK-4）、断言①落定 10 秒超时与非负整数耗时（CHK-6）；IP-1 断言④落定解绑即失效的越权口径（CHK-1）｜对端：`spec.md` F-CHA-02｜关联 AC：AC-15, AC-16, AC-17。
- `TC-CHA-03`｜状态 `pending-impl-sync`｜batchId `20261207_devmode-correction-01`｜用户纠偏回流：矩阵新增 IP-5 / IT-5（解绑物理删除 → 回读未配置 → 会话默认模型 → 其它设备不变），原「解绑即失效」断言作废｜对端：`spec.md` F-CHA-03｜关联 AC：AC-19。
