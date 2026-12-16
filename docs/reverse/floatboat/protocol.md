# Floatboat 协议（桌面端 0.8.0）

## 证据来源

| 项 | 值 |
|---|---|
| 下载页 | `https://floatboat.ai/download`（2026-12-13 抓取，列出 0.8.0 的 Windows / macOS / deb） |
| 更新清单 | `https://release.aoe.chat/latest.yml`（`version: 0.8.0`，`releaseDate 2026-12-11T17:01:44Z`） |
| 安装包 | `https://release.aoe.chat/Floatboat-Setup-0.8.0-x64.exe`，390,521,920 字节 |
| SHA256 | `2dd7cde649ce3b0dbb961db7a58e2187c493b916a38262267681cd24c04bc912` |
| SHA512 | `WKW952obwAggkad8p5CnOSKSGbQ8EMHUFCwsemrbinAp03a9QS3FXwBWgIgWNkFH6495Bxec9MAOicy6AKEaBQ==`（与 latest.yml 一致） |
| 解包 | NSIS → `$PLUGINSDIR/app-64.7z` → `resources/app.asar` → `.vite/build/mainRuntime-Dr2FJZSO.js`（22.8 MB） |
| 构建标识 | `resources/evidence/build-identity.json`：`appVersion 0.8.0`、`electronVersion 39.4.0`、`buildSha d0e604e0` |
| 处理方式 | 只下载、解包、静态读取；未安装、未运行安装程序 |

## 域名

| 用途 | 地址 |
|---|---|
| 官网 / 业务后端 | `https://floatboat.ai` |
| 模型网关（New API） | `https://newapi.aoe.chat` |
| 安装包 / 更新 | `https://release.aoe.chat` |
| 归因上报 | `https://attribution.aoe.chat` |

## 登录与续期

| 请求 | 说明 | 0.8.0 状态 |
|---|---|---|
| `GET https://floatboat.ai/desktop-sign-in?state=<uuid>` | 登录页；桌面端正则 `/^\/(?:zh\/)?desktop-sign-in\/?$/` | 不变（反编译实证） |
| 回跳 `aoe://...?code=...&state=...` | 深链；DeepSeek Agent 变体是 `dsagent` | 不变（反编译实证） |
| `POST /api/desktop/auth/exchange {code,state,deviceId,codeVerifier?}` | 换 token；0.8.0 新增可选 PKCE `codeVerifier` | 路径不变，字段扩展 |
| `POST /api/desktop/auth/refresh {refresh_token}` | 续期；返回 `access_token` / `refresh_token` / `expires_in` / `refresh_expires_in` | 实测 2026-12-13 用占位令牌返回 401 `invalid refresh_token`，路径存活 |
| `POST /api/v1/auth/refresh` | 0.8.0 新增的会话层续期，被 `AuthHttpClient` 在 401 时调用 | 直连 `floatboat.ai` 返回 Next 404 页面，域名/前缀与桌面端实际调用不同，未接入 |
| `POST /api/desktop/auth/device-pair/{status,approve,reject}` | 设备配对登录 | 新增；插件不实现 |
| `POST /api/desktop/auth/account-handoff/claim` | 账号移交 | 新增；插件不实现 |

`access_token` 15 分钟有效。本轮实测期间宿主自动续期成功（两个账号的 `expires` 从 14:29/14:31 更新到 14:49/14:41），说明现有 `/api/desktop/auth/refresh` 链路可用。

## 账号与积分

| 请求 | 字段 |
|---|---|
| `GET /api/desktop/user/me`（Bearer access token） | `data.id/name/email/newapiUserId/newapiBanned/accountState/credits/billing`（全量） |
| `GET /api/v1/users/me`（0.8.0 新增） | `data.id/name/email/image/isAdmin/credits`，**没有** `newapiBanned` 与 `billing` |
| `GET /api/v1/me/hosts/`、`/api/v1/me/workspaces/` | 0.8.0 新增资源接口；与模型网关无关 |

积分仍然只有余额：`credits.remainingCredits`，没有总量。桌面端 0.8.0 的 `fetchUserInfo` 读 `/api/v1/users/me`，401 时先试 `/api/v1/auth/refresh`；插件继续用 `/api/desktop/user/me`，因为只有它返回 `newapiBanned` 与 `billing`。套餐名只来自 `billing.membershipLevel`，缺失或未知等级不写 `plan`。

## 网关 key 与鉴权

| 请求 | 说明 |
|---|---|
| `POST /api/desktop/newapi/key` | 换 `sk-` key；0.8.0 仍存在（明文） |
| `POST /api/desktop/key-encryption/public-key` | 取 FBK1 公钥；路径与插件一致（0.8.0 字符串表 `_0x19f2(133)`） |

FBK1 在 0.8.0 中完全未变（反编译实证）：

- HMAC 密钥仍是 `e51eb4f6a98ab2a6b1fbd1b1086f581c3bd85615e07262c13f8c20a544706d5a`（`_0x19f2(197)`）。
- token 仍是 `fbk1.<header>.<encKey>.<iv>.<ciphertext>.<tag>`，60 秒有效。
- payload 仍是 `{ v:1, rawApiKey, sessionId, appVersion, email, iat, exp }`。
- 信封仍是 `A256GCM` + `HMAC-SHA256`，AAD 是 canonical 串。
- 2026-12-13 实测公钥接口 200，`kid=fbk1-prod-20260701`。

0.8.0 网关请求新增头（反编译实证，值未全部解出，插件未接入）：

| 头 | 读取点 |
|---|---|
| `x-floatboat-caller` | `NEWAPI_CALLER_HEADER="x-floatboat-caller"`，`applyNewApiFbk1RequestHeaders` 从请求选项 `caller` 写入 |
| `x-floatboat-llm-request` | `floatboatWorker.js` 的 `CEn()`，值取请求 purpose；代码里出现 `"chat"` / `"compaction"` 比较 |
| `X-Floatboat-Request-Purpose` | `compaction` 请求写 `compaction` |
| `traceparent` / `x-request-id` | 有会话 trace 时写入 |
| `x-floatboat-app-version` | 权益接口 `requestEntitlementBatch` 写入，值为 `0.8.0` |

## 模型网关

| 请求 | 结果（2026-12-13 实测） |
|---|---|
| `GET /v1/models` | 404 `feature_not_supported`（FBK1 与裸 Bearer 都一样） |
| `POST /v1/chat/completions` | 403 `access_denied`（账号 `newapiBanned=true`） |
| `POST /v1/messages` | 403 `access_denied` |
| `POST /v1/embeddings` | 403 `access_denied` |
| `POST /v1/images/generations` | 403 `access_denied` |
| `POST /v1/audio/speech` | 桌面端调用（FBK1）；账号封禁未实测 |
| 无效 key `Bearer sk-invalid…` | 401 `auth_failed`（证明 403 不是鉴权失败，是账号级拒绝） |

原文见 `captures/chat-403-20261213.txt` 与 `captures/invalid-key-401-20261213.txt`。

模型目录仍无接口，见 `capabilities.md`。插件提供 `/v1/chat/completions`、`/v1/images/generations`、`/v1/audio/speech` 与本地 `/v1/models`；`/v1/images/edits` 返回明确 400。

## 错误码

| 上游 | 插件 |
|---|---|
| 401（裸 401） | 重取 key 重试；仍失败原样返回上游 401 状态与正文，**不写** `x-magpie-sign-in`；仅当上游正文含登录失效证据才加 `expired` |
| 402 | 上游 402 状态与正文原样 + `x-magpie-sign-in: kept` |
| 403 `access_denied` | 原样 403（状态码与正文不变） |
| 403 其它正文 | 原样 403（状态码与正文不变） |
| 400 / 404 / 429 / 5xx | 原样状态码与正文；不重试、不改写；429 保留 `Retry-After` |
| key 接口 400 / 403 / 5xx | 原样返回该响应状态与正文，不改写成 401 |

## 本机客户端

`%APPDATA%\floatboat\.floatboat\app.db` 是 SQLCipher。密钥链：`Local State` 的 `os_crypt.encrypted_key` → DPAPI → `db-encryption-key.enc` → SQLCipher key → `user_auth` 表。插件只读，不修改。本机 2026-12-13 未安装桌面端，导入路径本轮未实测。

## 桌面端 0.8.0 新增、插件不接入的能力

| 能力 | 证据 | 不接入理由 |
|---|---|---|
| 设备配对登录 | `/api/desktop/auth/device-pair/*` | 现有浏览器登录与从本机导入已覆盖，未实测 |
| 账号移交 | `/api/desktop/auth/account-handoff/claim` | 与模型调用无关 |
| 工作台 / 工作流市场 | `/api/desktop/workbenches/*`、`/api/desktop/workflows/*` | 与模型调用无关 |
| 决策模型 | `decision` = `jev-latest`、`jev-preview`、`jev-1.13.0`、`typesafe/jev-1.13`；宿主 `/systemone` | 未实测，未接入 |
