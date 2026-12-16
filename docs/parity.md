# 与 Floatboat 桌面端 0.8.0 的行为对齐

| 维度 | 桌面端 | 插件 | 差距 | 结论 |
|---|---|---|---|---|
| 会话生命周期 | 每会话一个 `workspaceId`/`sessionId` 元数据 | 无状态转发，`sessionId` 只用于 FBK1 | 上游不按会话计费 | 不适用 |
| 流式中发消息 | 走 agent 队列 | 宿主透传 | 无 | 宿主限制 |
| 会话标题 | 桌面端自己生成 | 不实现 | 无 | 不适用 |
| 历史与上下文 | 按 1M 窗口压缩 | 发全文，超限由上游报错 | 不做本地压缩 | 未对齐（宿主负责） |
| 附件 | 图片 `image_url`，文件走工具 | 图片透传，文件被宿主拍平 | 文件内容到不了上游 | 宿主限制 |
| thinking | 推理模型返回 `reasoning_tokens` | 原样转发事件 | 无 | 已对齐 |
| 模型目录 | 21 文本 + 4 图片 + 9 语音常量 | 34 条内置表 + 运行时 `/v1/models` 刷新 | 上游无目录接口 | 已对齐（同源） |
| 额度 | `credits.remainingCredits` 只有余额，无总量（`quota.md`） | 余额窗口 `积分 448`（`balance` + 纯数字 `balanceText`）；无余额时「未提供额度数据」；`plan` 只取 `membershipLevel` | 桌面端也只显示数字 | 已对齐 |
| 错误与重试 | 401 续期，402 提示充值，403 `access_denied` | 401 重取 key，裸 401 原样无头；402 加 `kept`；403/404/429/5xx 状态、正文与头原样，不重试不改写 | 无 | 已对齐 |
| 账号封禁 | `user/me` 的 `newapiBanned`，网关 403 | 被封账号的额度卡不显示积分窗口；聊天 403 原样显示上游正文 | 无 | 已对齐 |
| 0.8.0 新增请求头 | `x-floatboat-caller` / `x-floatboat-llm-request` / `traceparent` | 未接入 | 补这些头后仍是 403，封禁与请求头无关 | 未对齐（未实测） |
| 工作台媒体模型 | 图片 / 语音 / 决策模型经网关 | 图片 4 + 语音 9 列入目录，转发 `/v1/images/generations` 与 `/v1/audio/speech`；决策未列 | 账号被网关拒绝，成功路径未实测 | 未对齐（未实测） |
| 并发 | 未公开每账号上限 | 不声明 `maxConcurrency` | 无依据，未写，宿主用默认值 | 宿主限制 |
| 未用到的网关方法 | `POST /v1/messages` | 返回 501；`/v1/images/edits` 返回 400 | 只做 OpenAI 协议 | 未对齐（宿主只用 chat） |

## 未实测

- `limit.output`：32,768 为保守值，账号封禁测不到 `completion_tokens`。
- `toolcall`：按桌面端统一工具层推断，2026-12-16 两账号仍 403 `access_denied`，未测到 `TOOL_CALL_START` 成功路径。
- 视觉：按 `textOnlyModels` 判定，未发图片实测。
- 图片 / 语音模型：`/v1/images/generations`、`/v1/audio/speech` 成功路径未实测（2026-12-16 两账号仍 403 `access_denied`；端点路由由单测覆盖）。

## 性能（2026-12-09，本机）

| 段 | 数值 | 来源 |
|---|---|---|
| `config` 钩子（34 条模型建表） | p50 约 0.03 ms（旧 21 条基线 0.031 ms） | 本机 bench，`FloatboatPlugin().config()` |
| 目录命中缓存 | 0 次网络请求 | `tests/models.test.mjs` |
| 额度 60 秒内重复查 | 0 次网络请求 | `fetchUserCached` |
| 聊天链路本地开销 | 仅 FBK1 公钥（缓存）与 key 缓存 | `src/gateway.mjs` |

不可压缩：上游推理时间、网关 RTT。

## 媒体模型（0.1.20 补齐）

- 图片 4 条来自 0.8.0 `DEFAULT_WORKBENCH_MEDIA_MODELS.image`，插件提供 `/v1/images/generations`；上游该路径实测 403 `access_denied`（账号级封禁，不是 404）。
- 语音 9 条来自 `DEFAULT_WORKBENCH_MEDIA_MODELS.speech`，桌面端调用 `POST /v1/audio/speech`；插件转发同名端点。
- 账号封禁导致成功响应未实测；决策模型未列（宿主 `/systemone` 未接）。
