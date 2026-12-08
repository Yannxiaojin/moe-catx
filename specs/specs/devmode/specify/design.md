# design.md — devmode 总体技术方案主纲

**基线符合性：通过**——已逐条核对 `xiaozhi-esp32-server/AGENTS.md` 与 `xiaozhi-esp32-mobile/AGENTS.md` 的工程特有条款（两工程均无「跨工程基线」小节，按 constitution I-5 只核对工程特有条款、不阻塞、不新建独立宪法文件）。冻结前复检一次。

**平台配置口径声明（工作区红线，强制）**：本工程**不通过 vp-config 定义或读取任何表结构/实体/视图/字典/菜单**；全部表为 `xiaozhi-esp32-server` 自建表（`t_` 前缀、DDL 只落 `sql/migrations/` + `sql/schema.sql`），界面为 RN 自研页面。因此 specify 参考件中「平台配置要素 / appFuncCode / viewCode / 字典明细 / vp-config 前置查询」各块对本项目**不适用**，本组件各设计份按自建表与自研 RN 页面口径落盘。

## SPEC 增量日志

- `D-CHA-01`｜状态 `pending-impl-sync`｜batchId `20261207_devmode-spec-01`｜方向：需求→设计｜变更项：组件新建，落本主纲 + `data-model.md` DM-1 + `xiaozhi-esp32-server-api.md` 三端点 + `xiaozhi-esp32-mobile-ui.md` UI-C1 + `integration-test.md` IP-1~IP-4｜原因：草稿需求升级为真实自定义大模型能力，用户拍板新建跨端组件、按设备生效、Key 加密 + 掩码回显、固件零改动｜对端同步：`spec.md` F-CHA-01｜关联 AC：AC-1~AC-18。

## 1. 技术方案总览与设计思想

- **整体取向**：把「用户自定义大模型」做成**服务端能力 + 移动端配置界面**，设备端零感知。移动端 DevMode 屏只做表单与反馈，所有凭据与模型调用留在服务端；服务端按设备维度保存配置，在会话初始化时把该设备的模型覆盖注入对话链路。
- **为什么按设备而不是全局**：原型契约是 `POST /api/devices/{deviceId}/llm`，且用户对不同设备可能有不同用途；按设备隔离同时天然复用 `t_devices` 绑定关系做归属鉴权，避免引入第二套授权模型（结论：INV-2）。
- **为什么密钥不进设备**：密钥一旦下发到固件就脱离服务端管控（日志、抓包、物理读取均可能泄露）；云端转发模式下设备仍连服务端，服务端代用户调用模型即可，设备没有任何感知密钥的必要（结论：INV-1 / INV-5）。
- **回退优先于报错**：自定义模型是用户自带能力，不可靠是常态。任何配置缺失、地址不可达、模型不存在、密钥解密失败都回退服务端默认模型并记告警，用户会话不中断（结论：INV-4）。
- **复用既有会话钩子**：`core/connection.py` 已有「按设备/客户端从 API 取私有配置并替换 LLM 实例」的既有路径（仅 `read_config_from_api` 开启时生效）。本组件**复用该替换点的设计思路**，新增本地表来源的读取分支，不改写 `llm-provider` 组件的思考参数装配规格（结论：与 `llm-provider` 正交）。
- **平台配置不适用**：见头部声明；本组件零 vp-config 调用、零实体/视图/字典/菜单配置。

### 数据流主干

1. 移动端 DevMode 屏 → 统一请求封装 → `POST /xiaozhi/device/llm-config`（含设备标识、启用意图、地址、模型、密钥）→ 服务端校验归属 → 加密落 `t_device_llm_configs` → 返回掩码。
2. 设备建立对话会话 → 服务端按设备标识读配置 → 启用态构造临时模型覆盖并替换会话 LLM 实例；关闭/非法/不可达 → 默认模型 + 告警。
3. 测试连接 → `POST /xiaozhi/device/llm-config/test` → 服务端安全校验目标地址 → 代发一次最小兼容对话请求 → 返回连通结果与耗时，零写库。
4. 设备解绑 → 复用既有解绑流程，在同一事务内**物理删除**该 `(user_id, device_id)` 的 DM-1 行（含密文与掩码）→ 该设备之后读取视为未配置、会话走默认模型，其它设备不受影响（AC-19，2026-12-07 用户纠偏改定）。

### 控制流与失败传播

- 保存失败（越权 / 未绑定 / 字段非法）→ 移动端停留本屏并呈现服务端原因；不修改本地表单。
- 测试失败（地址不被允许 / 不可达 / 鉴权失败 / 模型不存在 / 超时）→ 分类失败原因回填状态行；不修改已保存配置。
- 会话覆盖失败 → 回退默认模型 + 告警；不向设备传播错误、不中断会话。

## 2. 技术上下文

- **服务端**：Python 3.10 / aiohttp；配置源 `data/.config.yaml` 或 manager-api 远程；ORM 事实源 `core/user/models.py`；迁移为 Flyway 风格纯 SQL（`sql/migrations/V<时间戳>__<描述>.sql`，前向-only）；鉴权 `core/api/auth_middleware.py` 的 Bearer → `request["user_id"]`；日志 `config.logger.setup_logging()` + `logger.bind(tag=TAG)`。
- **移动端**：React Native 0.86 / React 19.2.3 / TypeScript；三端同码；导航唯一注册点 `src/moecat/nav/registry.ts`；网络只在 `src/moecat/comm/`，页面事件直接调统一请求封装；视觉取 `src/moecat/theme/values.ts` 令牌，文案取 `src/moecat/i18n/` 统一入口。
- **存储**：SQLite，新增一张自建表 `t_device_llm_configs`（DM-1）；无其它表变更。
- **加密**：AES-GCM 认证加密，主密钥来自服务端配置/环境变量 `DEVICE_LLM_ENCRYPTION_KEY`、不入库不入仓；随机 nonce 与密文同存（DEC-1 已定：复用 `cryptography` 库；DEC-3 已定：专用密钥、缺失即明确报错）。
- **测试**：服务端 pytest（`tests/`，临时库夹具，禁连 `data/xiaozhi.db`）；移动端 Jest（`__tests__/`，网络桩 `stubFetch`）；集成测试按 `integration-test.md` 的双档口径。
- **性能**：单次测试连接 10 秒超时（CHK-6 已定，返回非负整数毫秒耗时）；配置读取为会话初始化时一次库读，不进入每请求热路径。
- **规模**：单用户设备数不预设上限；每设备至多一份配置。

## 3. Project Structure（源码目录结构）

### 子工程 `xiaozhi-esp32-server`（后端）

```
xiaozhi-esp32-server/
├── core/
│   ├── http_server.py                    # (修改) 注册三条 /xiaozhi/device/llm-config* 路由
│   ├── connection.py                     # (修改) 会话初始化按设备读配置并覆盖 LLM 实例，失败回退默认
│   ├── api/
│   │   └── devmode_handler.py            # (新增) 三端点 handler：读配置 / 保存配置 / 测试连接 + 地址安全校验
│   └── user/
│       ├── models.py                     # (修改) 新增 DeviceLlmConfig ORM 模型 → t_device_llm_configs
│       └── device_handler.py             # (复用) 归属校验复用既有设备台账查询，不复制鉴权逻辑
├── sql/
│   ├── migrations/
│   │   └── V20261207120000__add_device_llm_configs.sql  # (新增) 纯 SQL，前向-only
│   └── schema.sql                        # (修改) 最终态快照同步 DM-1
├── tests/
│   ├── test_devmode_config.py            # (新增) AC-9~AC-14 单测
│   └── test_devmode_test_connection.py   # (新增) AC-15~AC-18 单测
└── (配置文件) 加密主密钥经配置/环境变量注入，不落仓库
```

### 子工程 `xiaozhi-esp32-mobile`（前端）

```
xiaozhi-esp32-mobile/
├── src/moecat/
│   ├── devmode/                          # (新增) UI-C1 独立域
│   │   ├── DevModeScreen.tsx             #   屏组件：开关/预设/三字段/状态/两按钮
│   │   ├── api.ts                        #   三端点请求封装与响应类型（只经 comm.request）
│   │   ├── presets.ts                    #   六个服务商静态预设表
│   │   ├── i18n-entries.ts               #   本域文案键登记处
│   │   └── (用例不落源码目录，见根级 __tests__/devmode/)
│   └── nav/registry.ts                   # (修改) DevMode 行 component: null → DevModeScreen
├── src/moecat/i18n/locales/{zh,en}.ts    # (修改) 登记 devmode.* 文案键译文
├── __tests__/devmode/DevModeScreen.test.tsx  # (新增) AC-1~AC-8 单测（镜像源码树）
└── __tests__/it/DevModeConfigIT.test.tsx # (新增) IT-1 跨端装配链档
```

子工程 ID 三处一致：`xiaozhi-esp32-server` / `xiaozhi-esp32-server-api.md` / 目录 `xiaozhi-esp32-server`；`xiaozhi-esp32-mobile` / `xiaozhi-esp32-mobile-ui.md` / 目录 `xiaozhi-esp32-mobile`。

## 4. 基线符合性门禁

| 工程 | 核对项 | 结论 |
| --- | --- | --- |
| `xiaozhi-esp32-server` | 表名 `t_` 前缀、字段避保留字、DDL 只在 `sql/migrations/` + `schema.sql`、禁代码内 `CREATE TABLE`、异步优先、Bearer 鉴权、敏感信息不写码、日志 `logger.bind(tag=TAG)`、测试端口与临时库隔离 | 通过：DM-1 用 `t_device_llm_configs`，字段均为非保留字，迁移纯 SQL，handler 用 async，Key 只经配置注入 |
| `xiaozhi-esp32-mobile` | 导航唯一注册点、网络只在 `comm/`、页面零色值/文案字面量、令牌与 i18n 单源、`pnpm`/Jest 验证纪律、端口避开 8081 | 通过：只改 `registry.ts` 一行 + 新增 `devmode/` 域，页面经统一请求封装，文案/色值走键与令牌 |
| 工作区规则 | 禁用 vp-config、全自建表、DDL 只落 `sql/` | 通过：零 vp-config 调用、平台配置要素整块不适用 |

冻结后复检一次；违反任一 `MUST` 不得冻结契约。

## 5. 复杂度 / 自研举证表

| 触发项 | 自研还是复用 | 举证 |
| --- | --- | --- |
| 密钥加密 | 复用第三方成熟库 `cryptography` AES-GCM（DEC-1 已定） | 候选 A `cryptography` AES-GCM（认证加密、许可宽松、Python 3.10 兼容、pip 可获取）；候选 B 标准库自研流加密——缺认证标签、易误用，**否决**；结论：基础设施能力不自研 |
| 会话模型覆盖 | 复用既有私有配置替换点思路 | `core/connection.py:987-992` 已有 LLM 实例替换逻辑，本组件只新增本地表来源分支，不重建机制 |
| 设备归属鉴权 | 复用既有设备台账与 Bearer 中间件 | `core/api/auth_middleware.py` 与 `DeviceService.list_devices` 已提供身份与绑定事实，零新授权模型 |
| 移动端网络 | 复用 `moecat-app` 统一请求封装 | 页面不直用 `fetch`，不新增通道 |

## 变更记录

- `20261102_moecat-devmode` 新建本主纲（方案取向：服务端按设备配置 + 云端转发 + 加密掩码 + 固件零改动；基线核对通过；平台配置不适用声明）（受影响 AC-1~AC-18）。
- `D-CHA-02`｜状态 `pending-impl-sync`｜batchId `20261207_devmode-spec-01`｜7a 裁定回流：DEC-1 定 `cryptography` AES-GCM、DEC-2 定会话初始化时覆盖、DEC-3 定专用密钥 `DEVICE_LLM_ENCRYPTION_KEY`、DEC-4 定移动端独立 `devmode` 域；CHK-4 定公网 HTTPS/loopback HTTP 白名单、CHK-6 定 10 秒超时｜对端：`spec.md` F-CHA-02｜关联 AC：AC-12, AC-15, AC-17。
- `D-CHA-03`｜状态 `pending-impl-sync`｜batchId `20261207_devmode-correction-01`｜用户纠偏回流：数据流主干第 4 条补「解绑事务内物理删除 DM-1 行」，原「解绑即失效、不物理删除」作废｜对端：`spec.md` F-CHA-03｜关联 AC：AC-19。
