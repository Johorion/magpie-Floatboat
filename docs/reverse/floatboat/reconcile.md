# floatboat 额度对账

结论 / 代码落点 / 一致或不一致 / 处理。

| 结论 | 代码落点 | 一致或不一致 | 处理 |
|---|---|---|---|
| 主源是 `GET /api/desktop/user/me` 的 `credits.remainingCredits`（`credits.source = "newapi"`）；`billing` 只给套餐与到期 | `src/desktop-api.mjs#fetchUser`、`src/usage.mjs#buildUsage` | 一致 | 其它接口（`/api/user/get-user-credits` 要会话 cookie、`/v1/dashboard/billing/*` 对 bearer 401/403）只作核对，不并联出窗口 |
| `credits` 里没有 `total` / `limit` / `used` / `quota`，桌面端也只显示一个数字 | `docs/reverse/floatboat/quota.md` | 一致 | 只用余额窗口；不设假总量 |
| 余额为 0 也照样出余额窗口显示 `0` | `src/usage.mjs#buildUsage` | 一致 | 8.2 第 1 行「余额 0 就显示 0」 |
| 接口没给余额（缺失或归一失败）时给「未提供额度数据」文字窗口 | `src/usage.mjs#buildUsage` | 不一致 → 已改 | 旧实现给 `aside: true` + 「上游没有返回余额」；文案不在判定表内，也把文字窗口当成附加窗口 |
| 余额接受字符串与千分位：先剥货币符号、千分位、空白，`k` / `M` 默认 1024 进制；非有限数按缺失 | `src/usage.mjs#creditAmountOf` | 不一致 → 已改 | 旧实现只接受 `number`，`"448"` 会被判成没有余额；`desktop-api` 的 `numberOrNull` 只处理纯数字字符串 |
| `balanceText` 是纯数字文本，整数不带小数，不用 `toLocaleString` | `src/usage.mjs#creditText` | 不一致 → 已改 | 旧实现 `toLocaleString("en-US")` 输出 `12,996`；8.4 第 7 条禁止 |
| 单位词：接口没有 `unit`，`name` 与 `unit` 都用桌面端与文档的「积分」 | `src/usage.mjs#CREDIT_WINDOW_NAME` / `CREDIT_UNIT` | 一致 | 8.1：接口无此字段时按文档原文 |
| 没有总量与已用，不出 `used` / `limit` / `marker` | `src/usage.mjs#buildUsage` | 一致 | 8.2 第 1 行；不伪造进度条 |
| 套餐名只来自 `billing.membershipLevel`；字段缺失或等级未知不写 `plan` | `src/usage.mjs#planNameOf`、`#buildUsage` | 不一致 → 已改 | 旧实现缺省回落 `Free`、仅凭 `hasActiveSubscription` 猜 `Max`，均为编造；改为有 `membershipLevel` 且命中清单才输出 |

## 0.1.17 对账（2026-12-13，桌面端 0.8.0）

| 结论 | 代码落点 | 一致或不一致 | 处理 |
|---|---|---|---|
| 0.8.0 的 chat 目录与 0.7.2 逐项相同（20 id + `auto`，倍率/上下文/别名一致） | `src/models.mjs#SHIPPED_MODELS` | 一致 | 不改 chat 目录 |
| FBK1 密钥、路径、算法、payload 在 0.8.0 未变 | `src/fbk1.mjs`、`src/config.mjs#KEY_ENCRYPTION_SECRET` | 一致 | 不改；实测公钥接口 200，`kid=fbk1-prod-20260701` |
| 网关 base 仍是 `https://newapi.aoe.chat/v1` | `package.json` → `src/manifest.mjs` | 一致 | 不改 |
| 续期仍是 `POST /api/desktop/auth/refresh`，`expires_in` 15 分钟 | `src/desktop-api.mjs#refreshTokens` | 一致 | 不改；实测宿主自动续期成功 |
| `/api/v1/users/me` 是 0.8.0 新用户接口，但没有 `newapiBanned` / `billing` | `src/desktop-api.mjs#fetchUser` | 一致 | 继续用 `/api/desktop/user/me` |
| 无效 key 返 401 `auth_failed`，封禁账号返 403 `access_denied` | `src/gateway.mjs#forwardChat` 的 `isAuthFailure` | 一致 | 只对 401 重取 key；403 不重取 |
| 403 `access_denied` 要可执行说明 | `index.mjs` 的 loader、`src/usage.mjs` | 不一致 → 已改 | 0.1.18 删除 `account_banned` 与 `newapiBanned` 文案；403 正文原样回传 |
| 0.8.0 新增 `x-floatboat-caller` / `x-floatboat-llm-request` / `traceparent` 等头 | 未接入 | 不一致 | 值未全部解出且账号封禁无法验证；写进 `protocol.md`，不臆造 |
| 0.8.0 新增图片 / 语音 / 决策媒体模型 | `src/models.mjs#SHIPPED_MODELS`、`index.mjs` loader | 不一致 → 已改 | 图片 4 + 语音 9 列入目录（34 条）并转发 `/v1/images/generations`、`/v1/audio/speech`；决策 4 条不列；账号封禁，成功路径未实测 |

## 0.1.20 错误与重试对账

| 结论 | 代码落点 | 一致或不一致 | 处理 |
|---|---|---|---|
| 非 2xx 原样透传状态码、正文与必要头 | `src/http.mjs#apiFetch`、`src/gateway.mjs#errorResponseFromError` | 不一致 → 已改 | 旧实现 `apiFetch` 对 5xx 重试且 key 刷新 400/403 改写 401；改为不重试 5xx、保留原始状态/正文/头 |
| 裸 401 不写 `x-magpie-sign-in` | `src/gateway.mjs#forwardChat` | 不一致 → 已改 | 旧实现所有网关 401 写 `expired`；改为仅正文含登录失效证据时写 `expired`，402 写 `kept` |
| 未知 / disabled 模型不本地拒绝 | `index.mjs` loader | 不一致 → 已改 | 删除 `model_requires_subscription` 本地 403，模型交上游判定 |
| 模型能力字段 | `src/models.mjs#modelEntryOf` | 不一致 → 已改 | 补齐 `tool_call`、五模态布尔与 media 输出能力；图片/语音 `limit` 省略 |


## 2026-12-16 真机复核

| 项 | 结果 |
|---|---|
| 账号 | `floatboat`（3380553142@qq.com）与 `floatboat#s6jt4c`：`auth.usage` 均返回 `windows: []`（上游封禁账号不展示积分） |
| 聊天 | 两账号 `POST /v1/chat/completions`（`auto`）403 `access_denied` |
| 图片 | `POST /v1/images/generations`（`gpt-image-2`）403 `access_denied`（端点存在，非 404/405，路由正确） |
| 语音 | `POST /v1/audio/speech`（`eleven_v4`）403 `access_denied`（端点存在，非 404/405，路由正确） |
| 模型字段 | 文本 21 条 `tool_call=true`、`capabilities.toolcall=true`、`rate` 为桌面端倍率、`modalities` 与五模态布尔齐全；图片 4 / 语音 9 输出正确且不写 `limit`；无上游美元成本字段，不写 `cost` |
| 未验证 | 图片/语音成功响应与 `TOOL_CALL_START` 工具调用成功路径（账号封禁 403，无法取得成功证据）；`limit.output=32768` 保守值仍为未实测 |
