# Floatboat 模型目录（桌面端 0.8.0）

## 结论

上游没有可用的模型目录接口。目录以桌面端安装包里的官方常量表为准。

| 候选来源 | 结果 | 证据等级 | 证据 |
|---|---|---|---|
| `GET /v1/models` | 404 `feature_not_supported` | 抓包实证 | `captures/models-404.txt` |
| `GET /api/models`（New API） | 需 New API 会话 access token；`sk-` key 回「access token 无效」 | 抓包实证 | `captures/newapi-models-401.txt` |
| `GET /api/pricing` | nginx 404 | 抓包实证 | `captures/pricing-404.txt` |
| `POST /api/config/get-configs` | 只有下载地址与活动配置，无模型目录 | 抓包实证 | `captures/config-keys.txt` |
| 桌面端常量表 | 21 条 chat，含倍率与上下文 | 反编译实证 | 0.8.0 `mainRuntime-Dr2FJZSO.js` 的 `DEFAULT_MODEL_MULTIPLIERS` / `DEFAULT_MODEL_CONTEXT_WINDOWS` / `DEFAULT_MODEL_ALIASES` / `textOnlyModels` |
| 桌面端媒体常量表 | 图片 4、语音 9、决策 4 | 反编译实证 | 0.8.0 `DEFAULT_WORKBENCH_MEDIA_MODELS` |

桌面端把这些常量当默认值，可被 feature flag 的 `agent-routing-policy` 覆盖。该远端配置没有对客户端开放的 HTTP 入口（`captures/config-keys.txt`）。

## 0.8.0 复核（2026-12-13）

0.8.0 的 chat 常量表与 0.7.2 完全一致：20 个上游 id 与倍率、上下文 1,000,000、别名表逐项相同。

`DEFAULT_WORKBENCH_MEDIA_MODELS` 分组：

| 类型 | 模型 id | 说明 |
|---|---|---|
| image | `gpt-image-2-plus`、`gpt-image-2.5-sunburst`、`gpt-image-2`、`gpt-image-2.5-flare` | 桌面端经 Responses 的 `image_generation` 工具调用；插件转发 `/v1/images/generations` |
| speech | `eleven_v4_turbo`、`eleven_flash_v2_5`、`chirp-3-hd`、`eleven_v4`、`eleven_turbo_v2_5`、`eleven_turbo_v2`、`eleven_flash_v2`、`eleven_multilingual_v2`、`eleven_v3` | 桌面端调用 `POST /v1/audio/speech`，FBK1 鉴权；插件转发同名端点 |
| decision | `jev-latest`、`jev-preview`、`jev-1.13.0`、`typesafe/jev-1.13` | 桌面端决策模型；宿主 `/systemone` 未实现，不列入目录 |

图片与语音已列入 `provider.models`，但两个账号都被上游封禁，能力未实测：2026-12-16 复测 `/v1/images/generations`（`gpt-image-2`）与 `/v1/audio/speech`（`eleven_v4`）均返回 403 `access_denied`（`reconcile.md` 2026-12-16 节）。图片模型上游路由存在（返回 403 而非 404/405）；语音端点来自桌面端调用与 `endpoints.json`。

## 对账

上游总数：34
内置目录条数：34
禁用条数：4

34 = 21 文本 + 4 图片 + 9 语音。

| # | 上游 id | 显示名 | 倍率 | 上下文 | 视觉 | 状态 |
|---|---|---|---|---|---|---|
| 1 | auto | Auto | 0.1 | 1M | 否 | 可用 |
| 2 | deepseek-flash | DeepSeek-v4.1-flash | 0.1 | 1M | 否 | 可用 |
| 3 | deepseek-v4-pro | DeepSeek-v4-pro | 0.3 | 1M | 否 | 可用 |
| 4 | gemini-3.8-flash | Gemini-3.8-flash | 0.25 | 1M | 是 | 可用 |
| 5 | gemini-3.1-pro-preview | Gemini-3.1-pro | 0.8 | 1M | 是 | 可用 |
| 6 | gemini-4-hydrogen | Gemini-4-hydrogen | 0.6 | 1M | 是 | 需 Pro |
| 7 | gemini-4-argon | Gemini-4-argon | 0.8 | 1M | 是 | 需 Pro |
| 8 | gemini-4-neon | Gemini-4-neon | 1 | 1M | 是 | 可用 |
| 9 | gemini-4-carbon | Gemini-4-carbon | 1.5 | 1M | 是 | 可用 |
| 10 | gpt-6.2-sol | GPT-6.2-sol | 0.8 | 1M | 是 | 可用 |
| 11 | gpt-6.1-sol | GPT-6.1-sol | 0.8 | 1M | 是 | 可用 |
| 12 | gpt-6.2-astra | GPT-6.2-astra | 3.2 | 1M | 是 | 可用 |
| 13 | gpt-6-astra | GPT-6-astra | 4 | 1M | 是 | 需 Pro |
| 14 | claude-fable-5 | Claude-fable-5 | 4 | 1M | 是 | 可用 |
| 15 | claude-opus-5-5 | Claude-opus-5.5 | 1.6 | 1M | 是 | 可用 |
| 16 | claude-sonnet-5-5 | Claude-sonnet-5.5 | 0.8 | 1M | 是 | 需 Pro |
| 17 | claude-opus-4-6 | Claude-opus-4.6 | 2 | 1M | 是 | 可用 |
| 18 | kimi-k3 | Kimi-k3 | 1 | 1M | 是 | 可用 |
| 19 | doubao-seed-evolving | Doubao-Seed-Evolving | 1 | 1M | 是 | 可用 |
| 20 | grok-4.6 | Grok-4.6 | 0.7 | 1M | 是 | 可用 |
| 21 | grok-4.7 | Grok-4.7 | 0.7 | 1M | 是 | 可用 |

图片 4 条 `gpt-image-2*` 与语音 9 条 `eleven_*`/`chirp-3-hd` 的名称取原生 id，不编造显示名。

排除项：决策模型 4 条（宿主 `/systemone` 未接）。本地模型：无。

## 名称

显示名取 `DEFAULT_MODEL_ALIASES`，与桌面端模型选择器一致。`deepseek-flash` 的显示名是 `DeepSeek-v4.1-flash`，id 不是 `deepseek-v4.1-flash`。媒体模型无别名证据，名称用 id。

旧 id 映射写进 `MODEL_ALIASES`：`lite`/`default` → `auto`，`deepseek-v4.1-flash`/`deepseek-v4-flash` → `deepseek-flash`，`claude-sonnet-5.5` → `claude-sonnet-5-5`，`claude-opus-5.5` → `claude-opus-5-5`，`claude-opus-4.6` → `claude-opus-4-6`，`gemini-3.1-pro` → `gemini-3.1-pro-preview`。

## 上下文与输出

- 上下文：桌面端 `DEFAULT_MODEL_CONTEXT_WINDOWS` 对 21 条文本全部给 1,000,000。没有多档，取该值。
- 输出：文本模型声明为 32,768。**未实测**：两个账号都被上游标记 `newapiBanned`，`POST /v1/chat/completions` 一律 403 `access_denied`（`captures/chat-403.txt`），拿不到 `usage.completion_tokens`。桌面端只为 `claude-fable-5` / `claude-opus-4-6` 预留 128K 输出上下文，未写成 `limit.output`。
- 图片与语音模型省略 `limit`：宿主不读图片/视频模型 `limit`，语音模型可省略。

## 能力

- 视觉：按桌面端 `textOnlyModels`。该表列出 `deepseek-v4-pro`、`deepseek-flash`、`auto`，其余文本判为支持图片输入。**未实测**（账号被封，发不了图片请求）。
- 工具：文本模型全部填 `toolcall: true`，依据是桌面端所有文本模型经同一工具层调用（`nativeCapabilities` / 工具目录快照）。**未实测** `TOOL_CALL_START`。图片与语音模型 `toolcall: false`、`temperature: false`。
- 输出模态：图片 `output.image=true`、`output.text=false`、`modalities.output=["image"]`；语音 `output.audio=true`、`output.text=false`、`modalities.output=["audio"]`。
- 附件：宿主 Chat 协议把文件拍平成占位文本，插件不声称支持。

## 需 Pro 的四个模型

`gemini-4-hydrogen`、`gemini-4-argon`、`gpt-6-astra`、`claude-sonnet-5-5`。实测证据：2026-11-20 free 账号各返 200，正文是 `exclusive to Pro`（`docs/live-findings.md` 三节）。插件标 `disabled: true`；请求由上游判定，不在本地拦截。

## 运行时刷新

`provider.models` 先按登录账号打 `GET /v1/models`。上游给列表就按上游 id 建表，未收录的 id 也列出（名称=id）。成功缓存 10 分钟。

失败时抛错，宿主日志出现 `provider.models: 上游模型目录不可用：HTTP 404 …`，模型由 `config` 返回的内置目录提供。

不要改回设 `Symbol.for("magpie.fellBack")`：实测宿主在 `fellBack` 为真时保留旧列表，即使插件已经换成新目录。2026-12-09 从 13 条升到 21 条时，#13 一直不刷新，就是这个标记造成的（`captures/models-404.txt`）。
