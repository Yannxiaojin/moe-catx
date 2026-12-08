# xiaozhi-esp32-server-api.md — devmode 服务端接口契约

**基线符合性：通过**——已逐条核对 `xiaozhi-esp32-server/AGENTS.md` 工程特有条款（无 CB 小节，按 I-5 只核对工程特有条款）：Bearer 鉴权中间件、统一响应体 `{ok,data}` / `{ok,code,message}`、自建表 DDL 只落 `sql/`、异步优先、敏感信息不写码、日志 `logger.bind(tag=TAG)`、测试端口与临时库隔离。冻结前复检一次。

**平台配置不适用**：本组件零实体/视图/字典/菜单配置、零 vp-config 调用；`consumer` 标注保留，`readChain` / `entityResolve` 等平台概念对本项目不适用。

## API-0 契约边界

- 对外契约：三条 `/xiaozhi/device/llm-config*` HTTP 端点（读配置 / 保存配置 / 测试连接），消费方为移动端 `devmode` 域。
- 内部实现：会话初始化时的按设备模型覆盖、密钥加解密、目标地址安全校验，均不对外暴露。
- 数据契约：DM-1 `t_device_llm_configs` 为本组件唯一新增表，字段口径见 `data-model.md`；本份只引用不重定义。

## API-1 对外契约

### API-1.1 读取配置

- **用途**：移动端进入 DevMode 屏时读取当前设备的自定义大模型配置，用于回显（密钥只回掩码）。
- **consumer**：`xiaozhi-esp32-mobile` `src/moecat/devmode/api.ts`（经统一请求封装）。
- **路径**：`GET /xiaozhi/device/llm-config?device_id=<设备标识>`。
- **入参**：`device_id`（query，必填，字符串）——目标设备标识；身份由 Bearer 提供，不接受客户端传入用户标识。
- **出参**：成功 `{ok:true,data:{enabled:boolean,base_url:string,model:string,key_mask:string}}`；该设备从未配置时返回全空/关闭态（`enabled=false`，其余空串），不视为错误。
- **错误语义**：`{ok:false,code,message}`——`UNAUTHORIZED`（401，未登录/令牌失效）、`NO_DEVICE`（404，设备不存在或当前用户未绑定）、`INTERNAL`（500，读库失败）。
- **兼容策略**：新增端点，无历史兼容负担；响应体统一 `{ok}` 口径，与 `/xiaozhi/device/*` 既有端点一致。
- **处理逻辑**：① 解析 Bearer 得 `user_id` → ② 查 `t_devices` 确认属主绑定 → ③ 按 `(user_id, device_id)` 读 DM-1 → ④ 映射为回显结构，`key_mask` 直接取 DM-1.F-8，禁返回 DM-1.F-7 → ⑤ 记录只读日志。
- **覆盖 AC**：AC-6 / AC-9 / AC-11 / AC-14。
- **变更记录**：`20261102_moecat-devmode` 新增本端点（受影响 AC-6, AC-9, AC-11, AC-14）。

### API-1.2 保存配置

- **用途**：保存或关闭当前设备的自定义大模型配置；密钥加密落库，读取只回掩码。
- **consumer**：`xiaozhi-esp32-mobile` `src/moecat/devmode/api.ts`。
- **路径**：`POST /xiaozhi/device/llm-config`。
- **入参**（JSON body）：`device_id`（必填）、`enabled`（必填，布尔）、`base_url`（启用时必填，字符串，≤512）、`model`（启用时必填，字符串，≤128）、`key`（选填，空串表示沿用已存密钥；启用且首次配置时必填）。
- **出参**：成功 `{ok:true,data:{enabled,base_url,model,key_mask}}`；`key_mask` 为本次落库后的最新掩码。
- **错误语义**：`UNAUTHORIZED`（401）、`NO_DEVICE`（404，未绑定/不存在）、`FORBIDDEN`（403，非属主）、`INVALID_FIELD`（400，字段空/超长/格式非法）、`ENCRYPTION_UNAVAILABLE`（500，加密主密钥缺失或加密失败，明确报错不静默降级）。
- **兼容策略**：新增端点；重复保存按 `(user_id, device_id)` 唯一约束走更新，不做物理删除。
- **处理逻辑**：① Bearer 解析 + 绑定归属校验 → ② 字段规范化与格式校验（去除首尾空白、长度上限、启用态必填）→ ③ `key` 非空则 AES-GCM 加密并生成掩码，空则保留 DM-1.F-7/F-8 原值 → ④ 事务内 upsert DM-1 并刷新 `updated_at` → ⑤ 返回回显结构（永远不含明文）。
- **覆盖 AC**：AC-2 / AC-5 / AC-9 / AC-10 / AC-11 / AC-14。
- **变更记录**：`20261102_moecat-devmode` 新增本端点（受影响 AC-2, AC-5, AC-9, AC-10, AC-11, AC-14）。

### API-1.3 测试连接

- **用途**：在保存前验证用户填写的接口地址、密钥与模型标识是否可用；服务端代发一次最小兼容对话请求并返回耗时。
- **consumer**：`xiaozhi-esp32-mobile` `src/moecat/devmode/api.ts`。
- **路径**：`POST /xiaozhi/device/llm-config/test`。
- **入参**（JSON body）：`device_id`（必填）、`base_url`（必填）、`model`（必填）、`key`（必填，不接受掩码代替真实密钥）。
- **出参**：成功 `{ok:true,data:{reachable:true,elapsed_ms:非负整数}}`；业务失败 `{ok:false,code,message,data:{reachable:false,reason}}`，`code` 取 `UNREACHABLE` / `AUTH_FAILED` / `MODEL_NOT_FOUND` / `TIMEOUT` / `INVALID_ADDRESS`（地址不被允许，发起前拦截）。
- **错误语义**：`UNAUTHORIZED`（401）、`NO_DEVICE` / `FORBIDDEN`（同 API-1.2）、`INVALID_FIELD`（400）；目标地址非公网 HTTPS、或非 loopback 的 HTTP 时返回 `INVALID_ADDRESS` 且**不发起任何出站请求**。
- **兼容策略**：新增端点；纯验证、零写库、可重复调用。
- **处理逻辑**：① 身份与绑定校验 → ② 目标地址安全校验（仅公网 HTTPS、HTTP 仅 loopback；内网与其它协议拒绝，CHK-4 已定，先于任何网络调用）→ ③ 构造最小兼容对话请求（固定短提示、无音频、无工具、单次请求）→ ④ 计时并分类处理响应/异常/超时（10 秒，CHK-6 已定）→ ⑤ 返回结果，不写 DM-1、不触发会话覆盖。
- **覆盖 AC**：AC-8 / AC-15 / AC-16 / AC-17 / AC-18。
- **变更记录**：`20261102_moecat-devmode` 新增本端点（受影响 AC-8, AC-15, AC-16, AC-17, AC-18）。

## API-2 编排（会话模型覆盖）

- **触发点**：设备对话会话初始化（复用既有私有配置替换点的位置思路，见 `design.md` §1），不进入每请求热路径。
- **编排顺序**：① 由会话上下文取得 `device_id` → ② 按 `(user_id, device_id)` 读 DM-1 → ③ 无配置 / `enabled=0` → 保持服务端默认模型 → ④ `enabled=1` → 解密 DM-1.F-7 得密钥，用 DM-1.F-5/F-6 构造临时模型配置并替换本会话 LLM 实例 → ⑤ 解密失败 / 地址不可达 / 模型非法 → 回退默认模型并记告警，会话继续。
- **副作用边界**：只影响本会话的 LLM 实例；不改全局配置、不改设备台账、不向设备下发任何帧。
- **解绑删除钩子（AC-19）**：设备解绑流程成功提交时，在同一事务内物理删除该 `(user_id, device_id)` 的 DM-1 行（含密文与掩码）；删除失败记告警但不阻断解绑主流程，其它设备配置逐字段不变（2026-12-07 用户纠偏改定）。
- **覆盖 AC**：AC-12 / AC-13 / INV-4 / INV-5。
- **变更记录**：`20261102_moecat-devmode` 新增编排（受影响 AC-12, AC-13）。

## API-3 内部模块与物理落点

| 模块 | 落点 | 职责 |
| --- | --- | --- |
| 端点处理器 | `core/api/devmode_handler.py` | 三端点 handler、统一响应体映射、字段校验、错误码映射 |
| 数据模型 | `core/user/models.py` | DM-1 ORM 定义（`DeviceLlmConfig`） |
| 密钥加解密 | `core/utils/devmode_crypto.py`（新增） | AES-GCM 加解密、掩码生成、主密钥缺失时明确失败 |
| 地址安全校验 | `core/api/devmode_handler.py` 内纯函数 | 协议与目标范围白名单校验，先于出站请求 |
| 会话覆盖钩子 | `core/connection.py` | 会话初始化时按设备读配置并替换 LLM 实例；失败回退默认 + 告警 |
| 路由注册 | `core/http_server.py` | 注册三条路由，纳入既有鉴权中间件 |

- 所有新增 IO 用 `async/await`；密钥与地址只来自配置/请求，不写死在代码中。

## 变更记录

- `API-CHA-01`（需求→设计，batchId `20261207_devmode-spec-01`）：`20261102_moecat-devmode` 新增本份三端点与会话覆盖编排（接口路径按 `/xiaozhi/` 统一口径，原型路径仅作语义参考）（受影响 AC-2, AC-5, AC-6, AC-8, AC-9, AC-10, AC-11, AC-12, AC-13, AC-14, AC-15, AC-16, AC-17, AC-18）。
- `API-CHA-02`｜状态 `pending-impl-sync`｜batchId `20261207_devmode-spec-01`｜7a 裁定回流：端点路径按 `/xiaozhi/` 统一口径（CHK-3）、地址白名单（CHK-4）、10 秒超时（CHK-6）、会话初始化覆盖（DEC-2）、专用密钥（DEC-3）落定｜对端：`spec.md` F-CHA-02｜关联 AC：AC-12, AC-15, AC-16, AC-17。
- `API-CHA-03`｜状态 `pending-impl-sync`｜batchId `20261207_devmode-correction-01`｜用户纠偏回流：API-2 编排补设备解绑成功时同事务物理删除 DM-1 行的钩子，删除失败记告警但不阻断解绑｜对端：`spec.md` F-CHA-03｜关联 AC：AC-19。
