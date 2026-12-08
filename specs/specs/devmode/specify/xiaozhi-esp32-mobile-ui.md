# xiaozhi-esp32-mobile-ui.md — devmode 界面设计与模块契约

> 子工程：`xiaozhi-esp32-mobile`；配套：`design.md` / `data-model.md` / `xiaozhi-esp32-server-api.md`。
> 覆盖 AC：AC-1~AC-8（界面与交互）、AC-15~AC-18 的状态消费侧。
> **平台配置不适用**：本工程为 RN 自研页面体系，工作区规则禁用 vp-config；参考件中「一档模板 / appFuncCode → entityId + viewCode / 菜单配置 / 字典落库」各块不适用，开发方式按「自研 RN 页面 + 主题令牌 + 文案键 + 统一请求封装」落盘，并在 UI-C1 §开发方式给出反证。

## 页面功能总览

| 页面ID | 页面 | 类别 / pageName | 动作 | 开发方式 | 前端注册 key | 按钮 | 调用接口 | 回链 |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| UI-C1 | 开发者模式 | `src/moecat/devmode/` / `DevMode` | 修改（占位→真屏） | 自研 RN 页面（DEC-4 域归属） | `registry.ts` 中 `DevMode` 行 `component: null` → `DevModeScreen` | 6 预设 + 开关 + 测试连接 + 保存 | `GET/POST /xiaozhi/device/llm-config`、`POST /xiaozhi/device/llm-config/test` | F-1 / AC-1~AC-8 |

复用不动：`DeviceDetail`（`moecat-device` F-10 / AC-44 的「开发者模式」入口行，本需求不改其界面与逻辑，只替换跳转目标屏的实现）。

## 源码目录结构（落点目录树）

```
src/moecat/
├── devmode/                              # UI-C1 新增独立域
│   ├── DevModeScreen.tsx                 # 屏组件：开关/六预设/三字段/状态行/两按钮
│   ├── api.ts                            # 三端点请求封装（只经 comm.request）+ 响应类型
│   ├── presets.ts                        # 六服务商静态预设表（URL 模板）
│   ├── i18n-entries.ts                   # 本域文案键登记处
│   └── (用例不落源码目录，见根级 __tests__/devmode/)
├── nav/registry.ts                       # (修改) DevMode 行 component 接线
└── i18n/locales/{zh,en}.ts               # (修改) devmode.* 译文落位
__tests__/devmode/DevModeScreen.test.tsx  # AC-1~AC-8 单测（镜像源码树）
__tests__/it/DevModeConfigIT.test.tsx     # IT-1 跨端装配链档
```

## UI-C1 开发者模式（DevMode 屏）

### 页头

页面名：开发者模式；类别目录 `src/moecat/devmode/`；pageName `DevMode`；入口：设备详情「开发者模式」行（`moecat-device` F-10 / AC-44），另由导航注册表 `DevMode` 项承接；回链 F-1 / AC-1~AC-8；动作：将既有占位屏替换为真实屏（`registry.ts` 第 96 行 `component: null` → `DevModeScreen`）。

### 开发方式

本工程为 RN 自研页面体系（`xiaozhi-esp32-mobile/AGENTS.md`「目录结构与分层约定」），**无 VP 低代码一档模板可用**；工作区规则禁用 vp-config，故不存在「一档模板核查 / appFuncCode 绑定」的适用前提——反证依据为该 AGENTS.md 的目录结构节与工作区红线条款。本页采用：自研 RN 函数式组件 + `StyleSheet` 取 `tokens` 令牌 + `t()` 文案键 + `useStore` 本地态 + 事件处理器直接调用统一请求封装（DEC-4 已定：独立 `src/moecat/devmode/` 域，不并入 `device/`）。模板扩展点：无（不使用模板）。

### 寻址与注册

| 项 | 写什么 |
| --- | --- |
| 菜单 | 不适用（子页，非底部导航入口） |
| 功能编号绑定 | 不适用（本工程无 appFuncCode / entityId / viewCode 体系） |
| 前端注册 key | `src/moecat/nav/registry.ts` 中 `DevMode` 行：`titleKey:'nav.title.DevMode'`、`header:'title-back'`、`kind:'sub'`、`tab:'me'`、`owner:'20261102_moecat-devmode'`、`component: DevModeScreen` |

### 核心组件

| 类别 | 组件 | 本页职责 | 绑定入参 / 数据来源 |
| --- | --- | --- | --- |
| ① 布局容器 | `SafeAreaView` + `ScrollView` + 按原型的卡片容器 | 承载 390×844 内容区与分区卡片 | `tokens` 令牌 |
| ② 主数据组件 | `Switch` + 六宫格预设按钮 + 三个 `TextInput` + 状态行 | 配置表单与反馈 | 服务端读取结果（`GET`）+ 本地草稿 |
| ③ 交互控制器 | `DevModeScreen` 内事件处理器 | 开关 / 预设 / 输入 / 测试 / 保存 | 直接调用 `devmode/api.ts`（经 `comm.request`） |
| ④ 弹窗·浮层承载 | 无（错误与状态就地文本呈现） | — | — |

### 表单区

| 字段 | 字段键 | 控件类型 | 必填 | 默认值 | 联动（回链 AC） |
| --- | --- | --- | --- | --- | --- |
| 开发者模式开关 | `enabled` | Switch | 是 | 开 | 关闭 → 表单禁用 + 提交关闭意图（AC-2） |
| 服务商预设 | `preset` | 六宫格按钮 | 否 | DeepSeek | 回填地址、清草稿、状态回未测试（AC-3） |
| API 地址 | `base_url` | TextInput | 是 | 空 / 回显值 | 变更 → 状态回未测试（AC-4） |
| API Key | `key` | TextInput（secure） | 是（首次）/ 空沿用 | 空 / 掩码 | 变更 → 状态回未测试（AC-6） |
| 模型名称 | `model` | TextInput | 是 | 空 / 回显值 | 变更 → 状态回未测试（AC-4） |
| 连接状态 | `status` | 状态文本 + 色点 | — | 未测试 | 随测试/保存结果切换（AC-8） |

### 按钮

| 按钮 | key | 归属 | 显示 / 禁用 / 权限 | 行为 | 目标 | 二次确认 | 成功后 | 失败 | 回链 |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| OpenAI 等六个预设 | `preset.*` | 前端本地（`presets.ts`） | 开关开启时可点 | 前端本地回填 | — | 否 | 地址回填、草稿清空、选中态 | — | AC-3 |
| 测试连接 | `test` | 前端扩展（页面事件） | 三字段非空且开关开启时可点；请求中禁用 | 调接口 | `POST /xiaozhi/device/llm-config/test`（`-api.md` API-1.3） | 否 | 状态切「连接成功 + 耗时」 | 分类失败文案 | AC-4, AC-8, AC-15~17 |
| 保存 | `save` | 前端扩展（页面事件） | 三字段非空且开关开启时可点；请求中禁用 | 调接口 | `POST /xiaozhi/device/llm-config`（`-api.md` API-1.2） | 否 | 状态切「已保存到云端…」 | 停留本屏、呈现服务端原因 | AC-4, AC-5 |

### 交互四态

- 加载：进屏拉取配置期间呈现加载态；失败按默认态呈现，不白屏。
- 空数据：服务端无配置 → 表单空、开关默认开、状态未测试。
- 错误：缺字段 / 保存失败 / 测试分类失败 → 就地状态行文案，不跳转。
- 无权限：不涉及（登录守卫已在主界面前处理）。

### 变更记录

- `UI-CHA-01`（需求→设计，batchId `20261207_devmode-spec-01`）：`20261102_moecat-devmode` 新建 UI-C1（占位屏换真屏，六预设 + 三字段 + 状态行 + 两按钮；密钥掩码回显）（受影响 AC-1, AC-2, AC-3, AC-4, AC-5, AC-6, AC-7, AC-8）。
- `UI-CHA-02`｜状态 `pending-impl-sync`｜batchId `20261207_devmode-spec-01`｜7a 裁定回流：DEC-4 定独立 `src/moecat/devmode/` 域；CHK-2 定掩码留空＝沿用旧密钥；CHK-6 定「连接成功（耗时 {ms} 毫秒）」状态文案｜对端：`spec.md` F-CHA-02｜关联 AC：AC-1, AC-6, AC-8。

## 跨容器参数逐跳清单

| # | 发送方 → 接收方 | 传递方式 | 缺这一跳的后果 | 守护 IT |
| --- | --- | --- | --- | --- |
| 1 | `DeviceDetail` 入口行 → `registry.ts` 的 `DevMode` 注册项 | 导航 `navigateTo('DevMode')` | 目标屏无法打开 | IT-1 |
| 2 | `registry.ts` → `DevModeScreen` | `component` 由占位换真屏（模块导入） | 仍显示占位骨架 | IT-1 |
| 3 | `DevModeScreen` → `devmode/api.ts` → `comm.request` | 页面事件直接调用统一请求封装，携带 `device_id` 等实际参数 | 请求未发出或绕过鉴权头 | IT-1 |
| 4 | 服务端响应 → `DevModeScreen` 状态行 | 统一响应体 `{ok,data}` 消费 + re-render | 回显为空 / 状态不更新 | IT-2 |

## 平台配置对象变更清单

无平台配置变更（本工程禁用 vp-config，全部为自建表与自建 RN 页面）。

## 新增/修改文件目录结构

```
(新增) src/moecat/devmode/DevModeScreen.tsx                    — UI-C1 屏组件
(新增) src/moecat/devmode/api.ts                               — UI-C1 三端点请求封装
(新增) src/moecat/devmode/presets.ts                           — UI-C1 六预设表
(新增) src/moecat/devmode/i18n-entries.ts                      — UI-C1 文案键登记
(新增) __tests__/devmode/DevModeScreen.test.tsx                — UI-C1 AC-1~8 单测（根级镜像源码树）
(修改) src/moecat/nav/registry.ts                              — DevMode 行 component 接线
(修改) src/moecat/i18n/locales/zh.ts / en.ts                   — devmode.* 译文
(新增) __tests__/it/DevModeConfigIT.test.tsx                   — IT-1 装配链档
```

## 模块契约附录

### 契约边界

- 对外契约：屏组件 `DevModeScreen`；请求函数 `getLlmConfig` / `saveLlmConfig` / `testLlmConnection`；静态 `LLM_PRESETS`。
- 网络：只经 `moecat-app` 的 `comm.request`，路径与载荷见 `xiaozhi-esp32-server-api.md` API-1；页面零直用 `fetch`/`WebSocket`。
- 机制只引用不复制：导航注册（`moecat-app` 导航拓扑）、主题令牌、i18n 取用入口、统一响应体。

### 登记处契约

- 屏注册：`src/moecat/nav/registry.ts` `DevMode` 行（owner 沿用 `20261102_moecat-devmode`）。
- 文案键：`src/moecat/devmode/i18n-entries.ts` 声明 `devmode.*` 键集，译文落 `zh.ts` / `en.ts`。
- 状态：本屏表单草稿为页面本地态，不新增状态中心分区、不持久化密钥。

### 模块契约

```ts
// 仅签名，实现归 ③ IMPLEMENT
export function getLlmConfig(deviceId: string): Promise<LlmConfigView>;
export function saveLlmConfig(input: LlmSaveInput): Promise<LlmConfigView>;
export function testLlmConnection(input: LlmTestInput): Promise<LlmTestResult>;
export const LLM_PRESETS: readonly LlmPreset[]; // 6 项
export function DevModeScreen(): React.ReactElement;
```

### 编排

进屏 `getLlmConfig` → 回显（地址/模型/掩码）→ 用户编辑 → 可选 `testLlmConnection` → `saveLlmConfig` → 状态行反馈。失败均就地呈现，不跳转。

### 错误语义

统一响应体 `{ok,code,message,data}`；缺字段在页面本地拦截（零请求）；服务端失败码与文案映射见 `-api.md` API-1 与本文状态行文案表。

### 变更记录

- `20261102_moecat-devmode` 新增模块契约附录（三请求函数 + 六预设 + 屏组件，机制层零改动）（受影响 AC-1, AC-5, AC-8）。

## 文案/资源键集对账表（原型逐元素穷尽）

| 片段类型 | 所属屏 / 控件 | 原型可见文案 | 键 | 键集登记处条目 | 控件→键追溯表行 |
| --- | --- | --- | --- | --- | --- |
| 屏标题 | DevMode / 头部 | 开发者模式 | `nav.title.DevMode` | `nav/i18n-entries.ts`（已登记，复用） | UI-C1 页头 |
| 无障碍标签 | DevMode / 返回按钮 | 返回我的设备 | `devmode.back` | `devmode/i18n-entries.ts` | UI-C1 核心组件① |
| 开关标题 | DevMode / 开关卡 | 开启开发者模式 | `devmode.enable.title` | 同上 | UI-C1 表单区开关 |
| 开关副文 | DevMode / 开关卡 | 自由接入任意 AI 大模型，让小泡泡用它来聊天 | `devmode.enable.subtitle` | 同上 | UI-C1 表单区开关 |
| 分组标题 | DevMode / 预设区 | 快速选择（兼容 OpenAI 接口格式） | `devmode.presets.title` | 同上 | UI-C1 表单区预设 |
| 按钮文案 | DevMode / 预设×6 | OpenAI / DeepSeek / 通义千问 / 豆包 / Kimi / 自定义 | `devmode.preset.openai` / `.deepseek` / `.qwen` / `.doubao` / `.kimi` / `.custom` | 同上 | UI-C1 按钮表预设行 |
| 输入框标签 | DevMode / 地址 | API 地址 | `devmode.field.url` | 同上 | UI-C1 表单区地址 |
| 输入框标签 | DevMode / 密钥 | API Key | `devmode.field.key` | 同上 | UI-C1 表单区密钥 |
| 输入框标签 | DevMode / 模型 | 模型名称 | `devmode.field.model` | 同上 | UI-C1 表单区模型 |
| 输入占位 | DevMode / 地址 | https://…/v1 | `devmode.placeholder.url` | 同上 | UI-C1 表单区地址 |
| 输入占位 | DevMode / 密钥 | sk-… | `devmode.placeholder.key` | 同上 | UI-C1 表单区密钥 |
| 输入占位 | DevMode / 模型 | 填写服务商提供的模型 ID | `devmode.placeholder.model` | 同上 | UI-C1 表单区模型 |
| 说明标题 | DevMode / 云端转发卡 | 云端转发 | `devmode.cloud.title` | 同上 | UI-C1 核心组件① |
| 说明正文 | DevMode / 云端转发卡 | API Key 只保存在云端，不写入设备。小泡泡照常连接云端，由云端调用你选的大模型。 | `devmode.cloud.desc` | 同上 | UI-C1 核心组件① |
| 状态文案 | DevMode / 状态行 | 未测试 | `devmode.status.idle` | 同上 | UI-C1 表单区状态 |
| 状态文案 | DevMode / 状态行 | 正在测试连接… | `devmode.status.testing` | 同上 | UI-C1 表单区状态 |
| 状态文案 | DevMode / 状态行 | 连接成功（耗时 {ms} 毫秒） | `devmode.status.ok` | 同上 | UI-C1 表单区状态 |
| 状态文案 | DevMode / 状态行 | 请填写 API 地址、Key 和模型名称 | `devmode.status.missing` | 同上 | UI-C1 表单区状态 |
| 状态文案 | DevMode / 状态行 | 已保存到云端，小泡泡下次对话即生效 | `devmode.status.saved` | 同上 | UI-C1 表单区状态 |
| 失败文案 | DevMode / 状态行 | 地址不被允许 / 连接失败 / 鉴权失败 / 模型不存在 / 连接超时 / 保存失败 | `devmode.error.{address,unreachable,auth,model,timeout,save}` | 同上 | UI-C1 状态行 |
| 按钮文案 | DevMode / 底部 | 测试连接 / 保存 | `devmode.action.test` / `devmode.action.save` | 同上 | UI-C1 按钮表 |

**三类缺口计数**

| 编号 | 判据 | 计数 |
| --- | --- | --- |
| G1 | 片段无键 | 0 |
| G2 | 键未登记（键集登记处 grep 不到） | 0（本份已声明登记处与全量键，`zh.ts`/`en.ts` 由 ③ IMPLEMENT 按此表落位） |
| G3 | 追溯表未覆盖 | 0 |

键集合差集：对账表键列、登记处、控件→键追溯表三者 `sort -u` 后差集为 0 行。
