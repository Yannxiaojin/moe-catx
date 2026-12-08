# data-model.md — devmode 数据模型（公共 · 跨子工程共享一套库口径）

**平台配置口径声明**：本工程全部表为自建表，DDL 只落 `xiaozhi-esp32-server/sql/migrations/` 与 `sql/schema.sql`；**不调用 vp-config**，参考件中「实体/字段的平台配置要素、`idatatype` 码表、字典落库、scode ≤25 平台硬约束」对本项目不适用（scode 口径以服务端 AGENTS.md 的 `t_` 前缀与非保留字规则为准）。本组件**无数据字典**（服务商预设为移动端静态登记，不落库）。

## 数据模型总览

| 编号 | 表 | 用途 | 所属聚合根 |
| --- | --- | --- | --- |
| DM-1 | `t_device_llm_configs` | 每设备一份自定义大模型配置（启用态 / 接口地址 / 模型 / 加密密钥 / 掩码） | devmode |

### DM-1 设备自定义大模型配置表（`t_device_llm_configs`）

- 表用途：按 `user_id + device_id` 唯一存放一份自定义大模型配置；运行时由服务端会话装配读取并覆盖默认模型。
- 所属聚合根：`devmode`；归属校验依赖 `t_devices`（绑定关系），不在本表复制设备台账字段。

**字段清单（逐项给全）**

| 编号 | 字段 | 类型 | 含义·口径 | 必填 | 来源与回写/落点 |
| --- | --- | --- | --- | --- | --- |
| DM-1.F-1 | `id` | INTEGER PRIMARY KEY AUTOINCREMENT | 代理主键，无业务语义 | 是 | 数据库生成 |
| DM-1.F-2 | `user_id` | INTEGER NOT NULL | 配置属主，来自 Bearer 解析的用户标识 | 是 | 保存请求时由服务端身份注入，客户端不可指定 |
| DM-1.F-3 | `device_id` | VARCHAR(64) NOT NULL | 设备标识，与 `t_devices` 的设备标识同口径 | 是 | 保存请求携带，服务端校验当前用户是否绑定该设备 |
| DM-1.F-4 | `enabled` | INTEGER NOT NULL DEFAULT 1 | 开发者模式启用意图：1 启用 / 0 关闭 | 是 | 开关状态，关闭时会话回退默认模型 |
| DM-1.F-5 | `base_url` | VARCHAR(512) NOT NULL DEFAULT '' | 兼容对话接口的根地址 | 是（启用时非空） | 用户填写或预设回填，保存时格式校验 |
| DM-1.F-6 | `model` | VARCHAR(128) NOT NULL DEFAULT '' | 用户指定的模型标识 | 是（启用时非空） | 用户填写，保存时非空校验 |
| DM-1.F-7 | `encrypted_key` | TEXT NOT NULL DEFAULT '' | 密钥密文（`cryptography` AES-GCM 认证加密，随机 nonce 与密文同存，编码后存储）；明文永不落库、不下发 | 是（启用时非空） | 保存时由服务端加密写入；空值表示沿用旧值、不覆盖（CHK-2 已定）；主密钥来自配置 `DEVICE_LLM_ENCRYPTION_KEY`（DEC-3 已定） |
| DM-1.F-8 | `key_mask` | VARCHAR(64) NOT NULL DEFAULT '' | 密钥掩码展示值，仅显示末四位、其余以固定字符遮盖；不可用于调用 | 否 | 加密成功后同步生成，供读取端点回显 |
| DM-1.F-9 | `created_at` | TEXT NOT NULL | 创建时间（UTC ISO-8601） | 是 | 服务端生成 |
| DM-1.F-10 | `updated_at` | TEXT NOT NULL | 最近更新时间（UTC ISO-8601） | 是 | 每次成功保存刷新 |

**索引与约束**

- 唯一约束：`UNIQUE(user_id, device_id)`——每台设备每用户至多一份配置，重复保存走更新语义。
- 索引：`idx_dev_llm_user_device (user_id, device_id)`——支撑会话初始化时按设备快速读取。
- 命名校验：`t_device_llm_configs` 共 20 字符（≤25 服务端 AGENTS.md 要求）；全部字段均非数据库保留字（`key` 已改名为 `encrypted_key` / `key_mask`，避开保留字红线）。
- 外键：本期不加数据库级外键（与既有表风格一致），归属校验在服务端完成。

**迁移与回滚**

- 新增迁移：`sql/migrations/V20261207120000__add_device_llm_configs.sql`（纯 SQL、SQLite 方言、前向-only；含建表、唯一约束与索引）。
- 快照同步：`sql/schema.sql` 手工同步 DM-1 最终态；三处（ORM / 迁移 / 快照）口径一致。
- 回滚：前向-only，不修改已应用迁移；如需撤销另写新迁移删除本表（本期不写）。
- 生命周期（AC-19）：设备解绑时**物理删除**对应 `(user_id, device_id)` 行（含 DM-1.F-7 密文与 DM-1.F-8 掩码），由既有解绑流程在同一事务内执行；不做软删除、不留审计表（2026-12-07 用户纠偏改定，原「解绑即失效」作废）。
- 数据兼容：存量库无本表，迁移首次应用即建表；应用记录由 `core/db_migrate.py` 写入 `schema_migrations`。

**变更记录**

- `DM-CHA-01`（需求→设计，batchId `20261207_devmode-spec-01`）：`20261102_moecat-devmode` 新增 DM-1（启用态 / 地址 / 模型 / 加密密钥 / 掩码五要素，唯一约束按设备隔离，密钥字段名避保留字）（受影响 AC-9, AC-10, AC-11, AC-14）。
- `DM-CHA-02`｜状态 `pending-impl-sync`｜batchId `20261207_devmode-spec-01`｜7a 裁定回流：DM-1.F-7 落定 `cryptography` AES-GCM + 专用主密钥（DEC-1/DEC-3），空值沿用语义（CHK-2）｜对端：`spec.md` F-CHA-02｜关联 AC：AC-6, AC-10, AC-11。
- `DM-CHA-03`｜状态 `pending-impl-sync`｜batchId `20261207_devmode-correction-01`｜用户纠偏回流：DM-1 生命周期改为解绑即物理删除（含密文与掩码），软删除/不删除旧口径作废｜对端：`spec.md` F-CHA-03｜关联 AC：AC-19。
