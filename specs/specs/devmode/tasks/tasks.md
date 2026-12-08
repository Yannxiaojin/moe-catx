# 任务清单：devmode 开发者模式 · 自定义大模型（在途）

## 20261102_moecat-devmode 开发者模式 · 自定义大模型

本需求目标：移动端 DevMode 屏按原型实装（开关 / 6 预设 / 三字段 / 测试连接 / 保存反馈），服务端按设备加密存储配置、掩码回显、会话按配置覆盖默认模型，解绑时物理删除配置，固件零改动。

本需求独立验证：服务端 `pytest tests/test_devmode*.py -v` 全绿（含 IT-1~5 真实链路）；移动端 `pnpm test -- devmode` + `pnpm exec tsc --noEmit` 全绿；AC-1~19 逐条 `grep` 命中带号测试；`integration-test.md` IP-1~5 均回填测试类且缺口 0。

### 准备 · 地基（阻塞性前置）

- [x] T1 [P] 测试：DM-1 schema 一致性 IT-4（先写、确认失败）
  - 输入: `data-model.md` DM-1 字段/约束/索引清单与迁移文件名；干净临时库 `/tmp/devmode-it-*.db`
  - 输出: `xiaozhi-esp32-server/tests/test_devmode_schema_it.py`（类 `DevModeSchemaIT`，方法带 `IT-4` 标记），断言迁移后表名/字段/类型/唯一约束/索引与 `schema.sql` 逐项一致、ORM 写入可读回、重复 `(user_id,device_id)` 触发唯一约束、字段名非保留字且 `t_` 前缀、`schema_migrations` 记录该版本
  - 不变量: 禁读写 `data/xiaozhi.db`；临时库跑前建、跑后删；不占用 8000/8003/8013
  - 验收点: ↔ IP-4 / IT-4 / DM-1；**先跑失败**（表与 ORM 模型尚未存在）
  - 文件范围: 允许 `tests/test_devmode_schema_it.py`；禁止业务源码与 `integration-test.md`
  - 验证命令: `cd xiaozhi-esp32-server && pytest tests/test_devmode_schema_it.py -v`（预期红）
  - 依赖: 无

- [x] T2 实现：DM-1 迁移脚本 + ORM 模型 + 最终态快照
  - 输入: DM-1.F-1~F-10 原文——`id INTEGER PRIMARY KEY AUTOINCREMENT`、`user_id INTEGER NOT NULL`、`device_id VARCHAR(64) NOT NULL`、`enabled INTEGER NOT NULL DEFAULT 1`、`base_url VARCHAR(512) NOT NULL DEFAULT ''`、`model VARCHAR(128) NOT NULL DEFAULT ''`、`encrypted_key TEXT NOT NULL DEFAULT ''`、`key_mask VARCHAR(64) NOT NULL DEFAULT ''`、`created_at TEXT NOT NULL`、`updated_at TEXT NOT NULL`；`UNIQUE(user_id,device_id)`；`idx_dev_llm_user_device (user_id, device_id)`；表名 `t_device_llm_configs`（20 字符 ≤25）；`key` 为保留字故改名 `encrypted_key` / `key_mask`
  - 输出: `sql/migrations/V20261207120000__add_device_llm_configs.sql`（纯 SQLite SQL、前向-only）、`sql/schema.sql` 同步、`core/user/models.py` 新增 `DeviceLlmConfig` ORM
  - 不变量: 禁在 Python 代码内 `CREATE TABLE` / `ALTER TABLE`、禁 `create_all`、禁 vp-config；三处口径逐字段一致；不改已应用迁移
  - 验收点: ↔ DM-1 / AC-10 / AC-14 / IT-4；T1 用例转绿
  - 文件范围: 允许上述三文件；禁止其它
  - 验证命令: `pytest tests/test_devmode_schema_it.py -v` + `python -m core.db_migrate` 对临时库实跑
  - 依赖: T1

- [x] T3 [P] 测试：密钥加密与掩码单测（先写、确认失败）
  - 输入: DEC-1（AES-GCM）/ DEC-3（专用主密钥）/ CHK-2（掩码留空沿用）
  - 输出: `xiaozhi-esp32-server/tests/test_devmode_config.py` 中 `it('AC-10 …')` / `it('AC-11 …')` 对应 pytest 方法（名带 `AC-10` / `AC-11`），断言密文不含明文、随机 nonce 不同密文不同、解密往返还原、掩码仅显示末四位、主密钥缺失时明确失败不静默降级
  - 不变量: 主密钥经环境变量注入（测试用临时值），禁硬编码；用例名带 AC 号
  - 验收点: ↔ AC-10 / AC-11；**先跑失败**（加密工具未存在）
  - 文件范围: 允许 `tests/test_devmode_config.py`；禁止业务源码
  - 验证命令: `pytest tests/test_devmode_config.py -k "AC-10 or AC-11" -v`（预期红）
  - 依赖: 无

- [x] T4 实现：密钥加密工具 + 依赖登记
  - 输入: `cryptography` AES-GCM；主密钥环境变量 `DEVICE_LLM_ENCRYPTION_KEY`；随机 nonce 与密文同存
  - 输出: `core/utils/devmode_crypto.py`（`encrypt_key` / `decrypt_key` / `mask_key`）、`requirements.txt` 新增 `cryptography` 并注版本与用途
  - 不变量: 主密钥缺失即明确报错；明文不写日志、不入库、不返回；掩码只显示末四位、其余固定字符遮盖；禁自研流加密
  - 验收点: ↔ AC-10 / AC-11 / DEC-1 / DEC-3；T3 用例转绿
  - 文件范围: 允许 `core/utils/devmode_crypto.py`、`requirements.txt`；禁止其它
  - 验证命令: `pytest tests/test_devmode_config.py -k "AC-10 or AC-11" -v`
  - 依赖: T3

### 功能 · 服务端（接口契约先行）

- [x] T5 [P] 测试：三端点 handler 单测（先写、确认失败；实现落点合并为 `tests/test_devmode_handler.py`，一处集中覆盖三端点）
  - 输入: `xiaozhi-esp32-server-api.md` API-1.1/1.2/1.3 入出参与错误码；CHK-3 路径、CHK-4 地址白名单、CHK-6 超时
  - 输出: `tests/test_devmode_config.py`（AC-9/14/18）、`tests/test_devmode_test_connection.py`（AC-15/16/17）；断言越权零写入、字段超长/非法返回明确失败、掩码回读、测试零写库、鉴权失败/模型不存在/超时三类可区分、内网与非法协议零出站、超时10秒
  - 不变量: 临时库 + 动态端口；禁连 `data/xiaozhi.db`；禁占 8000/8003/8013；不触真实第三方 LLM
  - 验收点: ↔ AC-9, AC-14, AC-15, AC-16, AC-17, AC-18；**先跑失败**
  - 文件范围: 允许 `tests/test_devmode_config.py`、`tests/test_devmode_test_connection.py`；禁止业务源码
  - 验证命令: `pytest tests/test_devmode_config.py tests/test_devmode_test_connection.py -v`（预期红）
  - 依赖: 无

- [x] T6 实现：三端点 handler + 地址安全校验 + 路由注册
  - 输入: API-1 三端点契约与处理逻辑（五段）；统一响应体 `{ok,data}` / `{ok,code,message}`；Bearer → `request["user_id"]`
  - 输出: `core/api/devmode_handler.py`（GET/POST 配置、POST 测试连接、地址安全纯函数）、`core/http_server.py` 注册三路由并纳入既有鉴权中间件
  - 不变量: 归属校验先于任何读写；地址校验先于任何出站（公网 HTTPS / loopback HTTP，其它拒绝）；密钥为空沿用旧密文；测试端点零写库；异步 IO；`logger.bind(tag=TAG)`
  - 验收点: ↔ AC-2, AC-5, AC-9, AC-10, AC-11, AC-14, AC-15, AC-16, AC-17, AC-18；T5 用例转绿
  - 文件范围: 允许 `core/api/devmode_handler.py`、`core/http_server.py`；禁止其它
  - 验证命令: `pytest tests/test_devmode_config.py tests/test_devmode_test_connection.py -v`
  - 依赖: T5, T4, T2

- [x] T7 [P] 测试：解绑物理删除单测（先写、确认失败）
  - 输入: AC-19 / API-2 解绑删除钩子 / IP-5
  - 输出: `tests/test_devmode_unbind.py`，方法名带 `AC-19`；断言解绑后库中该 `(user_id,device_id)` 行不存在（含密文与掩码）、其它设备逐字段不变、删除失败记告警但不阻断解绑主流程
  - 不变量: 临时库；真实解绑流程入口，禁直接 SQL `DELETE` 代替
  - 验收点: ↔ AC-19；**先跑失败**
  - 文件范围: 允许 `tests/test_devmode_unbind.py`；禁止业务源码
  - 验证命令: `pytest tests/test_devmode_unbind.py -v`（预期红）
  - 依赖: 无

- [x] T8 实现：设备解绑时同事务物理删除配置
  - 输入: 既有设备解绑流程 `core/user/device_handler.py`；DM-1 行按 `(user_id,device_id)` 删除
  - 输出: 在解绑成功事务内追加配置行物理删除；删除失败记告警但不回滚解绑主流程
  - 不变量: 与解绑主流程同事务边界；不软删、不留审计；其它设备配置逐字段不变；不改解绑接口对外契约
  - 验收点: ↔ AC-19 / API-2 解绑删除钩子；T7 用例转绿
  - 文件范围: 允许 `core/user/device_handler.py`；禁止其它
  - 验证命令: `pytest tests/test_devmode_unbind.py -v`
  - 依赖: T7, T2

- [x] T9 [P] 测试：会话按设备覆盖模型单测（先写、确认失败）
  - 输入: AC-12 / AC-13 / API-2 编排顺序；DEC-2 会话初始化覆盖
  - 输出: `tests/test_devmode_session_override.py`，方法名带 `AC-12` / `AC-13`；断言启用态出口用配置地址/模型/解密密钥、关闭态用默认模型、密文损坏与地址不可达与模型非法三类回退默认且会话未中断、其它设备会话不受影响
  - 不变量: 本地桩兼容接口（动态端口），禁真实第三方账号；不进入每请求热路径
  - 验收点: ↔ AC-12, AC-13；**先跑失败**
  - 文件范围: 允许 `tests/test_devmode_session_override.py`；禁止业务源码
  - 验证命令: `pytest tests/test_devmode_session_override.py -v`（预期红）
  - 依赖: 无

- [x] T10 实现：会话初始化按设备读取配置并覆盖 LLM 实例
  - 输入: `core/connection.py` 既有私有配置替换点思路；DM-1 读路径；DEC-2
  - 输出: 会话初始化新增本地表来源分支，按 `(user_id,device_id)` 读配置，启用态解密并替换本会话 LLM 实例，关闭/未配置/异常回退默认 + 告警
  - 不变量: 只影响本会话；不改全局配置、不改设备台账、不下发设备帧；解密失败不抛未处理异常；不中断对话
  - 验收点: ↔ AC-12, AC-13 / INV-4 / INV-5；T9 用例转绿
  - 文件范围: 允许 `core/connection.py`；禁止其它
  - 验证命令: `pytest tests/test_devmode_session_override.py -v`
  - 依赖: T9, T4, T2

- [x] T11 集成测试：服务端 IT-1 / IT-2 / IT-3 / IT-5 真实链路（四处合并为 `tests/test_devmode_integration_it.py`，真实 aiohttp 动态端口 + 真实 JWT + 干净临时库）
  - 输入: `integration-test.md` IP-1/2/3/5 四行断言 + 装配同构声明
  - 输出: `tests/test_devmode_config_it.py`（IT-1：请求→鉴权→加密→落库→掩码回读→双账号越权→关闭态；装配含双账号真实绑定）、`tests/test_devmode_session_override_it.py`（IT-2：两台设备真实会话）、`tests/test_devmode_test_connection_it.py`（IT-3：本地桩 HTTP + 出站计数 + 库快照）、`tests/test_devmode_unbind_it.py`（IT-5：真实解绑→物理删除→回读未配置→默认模型→其它设备不变→故障注入）
  - 不变量: 真实 aiohttp 服务 + 动态端口 + 干净临时库；禁占 8000/8003/8013；测试类命名 `*IT`；断言条数不少于设计；装配不许拍平多设备/双账号维度
  - 验收点: ↔ IP-1 / IT-1, IP-2 / IT-2, IP-3 / IT-3, IP-5 / IT-5；单测全绿后才跑
  - 文件范围: 允许四个 `tests/test_devmode*_it.py`；禁止业务源码与 `integration-test.md`（回填统一在 T17）
  - 验证命令: `pytest tests/test_devmode_config_it.py tests/test_devmode_session_override_it.py tests/test_devmode_test_connection_it.py tests/test_devmode_unbind_it.py -v`
  - 依赖: T2, T4, T6, T8, T10

### 功能 · 移动端（基于冻结契约，可与服务端并行）

- [x] T12 [P] 测试：移动端基础设施单测（先写、确认失败；网络桩采用工程 sim 通道而非 stubFetch）
  - 输入: `xiaozhi-esp32-mobile-ui.md` 六预设表与文案键集、`AC-3` / `AC-5` / `AC-7`
  - 输出: `__tests__/devmode/api.test.ts`（名带 `AC-5`，三端点载荷与统一响应体消费）、`__tests__/devmode/presets.test.ts`（名带 `AC-3`，六预设 URL 回填与自定义清空）、`__tests__/devmode/static-scan.test.ts`（名带 `AC-7`，文案/色值字面量零命中与键登记对账）
  - 不变量: 用例落根级 `__tests__/devmode/`，源码目录内不放用例；网络桩 `stubFetch`；禁直连真实服务
  - 验收点: ↔ AC-3, AC-5, AC-7；**先跑失败**
  - 文件范围: 允许 `__tests__/devmode/api.test.ts`、`presets.test.ts`、`static-scan.test.ts`；禁止业务源码
  - 验证命令: `cd xiaozhi-esp32-mobile && pnpm test -- __tests__/devmode/api.test.ts __tests__/devmode/presets.test.ts __tests__/devmode/static-scan.test.ts`（预期红）
  - 依赖: 无

- [x] T13 实现：文案键登记 + 六预设表 + 三端点请求封装
  - 输入: `xiaozhi-esp32-mobile-ui.md` 文案键集对账表（G1~G3=0）；`-api.md` API-1 三端点；`comm.request` 统一出口
  - 输出: `src/moecat/devmode/i18n-entries.ts`、`presets.ts`、`api.ts`（`getLlmConfig` / `saveLlmConfig` / `testLlmConnection`）、`src/moecat/i18n/locales/zh.ts` 与 `en.ts` 新增 `devmode.*` 译文
  - 不变量: 页面零色值/文案字面量；只经 `comm.request`；密钥明文不持久化、不写日志；六预设静态登记不落服务端字典
  - 验收点: ↔ AC-3, AC-5, AC-7, INV-3；T12 用例转绿
  - 文件范围: 允许上述五文件；禁止 `registry.ts` 与屏组件
  - 验证命令: `pnpm test -- __tests__/devmode/api.test.ts __tests__/devmode/presets.test.ts __tests__/devmode/static-scan.test.ts` + `pnpm exec tsc --noEmit`
  - 依赖: T12

- [x] T14 [P] 测试：DevMode 屏渲染与交互单测（先写、确认失败）
  - 输入: `spec.md` F-1 / AC-1, AC-2, AC-4, AC-6, AC-8；UI-C1 元素表
  - 输出: `__tests__/devmode/DevModeScreen.test.tsx`，方法名分别带 `AC-1`（控件数量与文案、导航序列）、`AC-2`（开关禁用与关闭意图）、`AC-4`（三字段空零请求）、`AC-6`（掩码回显与留空沿用）、`AC-8`（状态序列与按钮禁用）
  - 不变量: 断言到值/元素结构层，不只断键存在；渲染真实 `DevModeScreen`，禁直喂 props 打通链路
  - 验收点: ↔ AC-1, AC-2, AC-4, AC-6, AC-8；**先跑失败**
  - 文件范围: 允许 `__tests__/devmode/DevModeScreen.test.tsx`；禁止业务源码
  - 验证命令: `pnpm test -- __tests__/devmode/DevModeScreen.test.tsx`（预期红）
  - 依赖: 无

- [x] T15 实现：DevModeScreen 屏组件 + 导航注册表接线
  - 输入: UI-C1 表单区/按钮/交互四态；`registry.ts` 第 96 行 `DevMode` 项 `component: null`
  - 输出: `src/moecat/devmode/DevModeScreen.tsx`（开关 / 六预设 / 三字段 / 状态行 / 两按钮 / 加载与错误态）、`src/moecat/nav/registry.ts` 该项 `component: DevModeScreen`
  - 不变量: 只改 `registry.ts` 一行；零色值/文案字面量；零设备直连；密钥不本地持久化；连续提交按钮禁用
  - 验收点: ↔ AC-1, AC-2, AC-4, AC-5, AC-6, AC-7, AC-8；T14 用例转绿
  - 文件范围: 允许 `src/moecat/devmode/DevModeScreen.tsx`、`src/moecat/nav/registry.ts`；禁止其它
  - 验证命令: `pnpm test -- __tests__/devmode/DevModeScreen.test.tsx` + `pnpm exec tsc --noEmit` + `pnpm web:build`
  - 依赖: T14, T13

- [x] T16 集成测试：移动端 IT-1 跨端装配链档（2 用例全绿）
  - 输入: `integration-test.md` IP-1 跨容器参数逐跳清单四条断言 + 装配同构声明
  - 输出: `__tests__/it/DevModeConfigIT.test.tsx`（类 `DevModeConfigIT`），真实渲染 `DeviceDetail` 入口 → `registry.ts` → `DevModeScreen` → `devmode/api.ts` → `comm.request` 五跳，断言导航目标、占位替换、请求载荷含 `device_id`、响应回填状态行；禁直喂 props
  - 不变量: 网络桩只替 `comm.request` 下游，不替中间容器；端口避开 8081；用例落 `__tests__/it/`
  - 验收点: ↔ IP-1 / IT-1；单测全绿后才跑
  - 文件范围: 允许 `__tests__/it/DevModeConfigIT.test.tsx`；禁止业务源码与 `integration-test.md`
  - 验证命令: `pnpm test -- __tests__/it/DevModeConfigIT.test.tsx`
  - 依赖: T13, T15

### 收尾

- [x] T17 完工核验：AC/IT 对账 + 回填测试类 + 五件套一致性（AC-1~19 全命中、IT-1~5 类名已回填、服务端 21/移动端 12 全绿、tsc 无 devmode 错误、web:build 通过）
  - 输入: `spec.md` 全量 AC-1~19、`integration-test.md` IP-1~5 与 IT-1~5、各组件 `specify/` 设计份、本 tasks 分节勾选与任务证据
  - 输出: 回填 `integration-test.md` 五个 IT 小节的实际测试类名；AC 按号 `grep 'AC-n'` 对账（带号测试存在）；缺口四分类发现清单（如有则追加补完任务回 B）；`tasks/tasks.md` 本分节全部勾 `[x]`
  - 不变量: 不轻信勾选、以代码为准；不静默降断言、不删测试；测试类找不到计 `missing`；`specify/checklist.md` 应保持已删除
  - 验收点: ↔ AC-1~19 全覆盖、IP-1~5 缺口 0、IT-1~5 全部定位到测试类
  - 文件范围: 允许 `specify/integration-test.md`、`tasks/tasks.md`；禁止需求份/设计份口径改动（如需改回 SPEC）
  - 验证命令: `grep -r 'AC-[0-9]' xiaozhi-esp32-server/tests xiaozhi-esp32-mobile/__tests__ | sort -u` + `pytest tests/test_devmode*.py -v` + `pnpm test -- devmode`
  - 依赖: T11, T16

可并行组（阶段 B 按 ≤3 并发派发）：{T1, T3, T5}、{T7, T9, T12}、{T14}；跨工程服务端组 {T1,T3,T5,T7,T9} 与移动端组 {T12,T14} 文件不重叠，可并行推进。

依赖顺序：T1→T2；T3→T4；T5→T6（T6 另依赖 T4,T2）；T7→T8；T9→T10（T10 另依赖 T4,T2）；T2,T4,T6,T8,T10→T11；T12→T13；T14→T15（T15 另依赖 T13）；T13,T15→T16；T11,T16→T17。

首批最小可交付集：{T1,T2,T3,T4}（数据地基，独立验证 IT-4 + 加密单测转绿）；随后 {T5,T6,T9,T10,T11}（服务端可用）与 {T12,T13,T14,T15,T16}（移动端可用）并行；{T7,T8,T17} 收口。
