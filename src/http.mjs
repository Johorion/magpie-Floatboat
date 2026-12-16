import { CONTROL_TIMEOUT_MS } from "./config.mjs"
import { USER_AGENT, WEB_BASE } from "./manifest.mjs"

const LOGIN_EXPIRED_PATTERN =
  /(?:登录|登陆)(?:已)?(?:失效|过期|超时)|未登录|请重新登录|\bexpired\b|invalid\s+(?:access\s+)?token|token\s+(?:expired|invalid)|unauthori[sz]ed|not\s+(?:signed\s+in|authenticated)|no\s+auth|session\s+expired/i
const QUOTA_PATTERN = /insufficient|quota|credit|balance|欠费|积分|余额|额度|用量耗尽|增购/i
const RATE_LIMIT_PATTERN = /rate[\s_-]?limit|too many requests|429|限流|频率|过于频繁/i
const FORBIDDEN_PATTERN = /forbidden|permission|access denied|无权限|权限不足|禁止/i
const NOT_FOUND_PATTERN = /not found|does not exist|不存在|未找到/i

export class ApiError extends Error {
  constructor(status, code, message, body, meta = {}) {
    super(message)
    this.name = "ApiError"
    this.status = status
    this.code = code
    this.body = body
    this.headers = meta.headers ?? null
    this.rawText = meta.rawText ?? null
  }
}

function messageOfBody(body, fallback) {
  if (!body) return fallback
  if (typeof body === "string") return body.slice(0, 300) || fallback
  const candidates = [
    body.message,
    body.error_description,
    body.error?.message,
    body.data?.message,
    body.data?.error,
    body.msg,
  ]
  for (const c of candidates) {
    if (typeof c === "string" && c.trim()) return c.trim()
  }
  return fallback
}

function sleep(ms) {
  return new Promise((r) => setTimeout(r, ms))
}

export function numberOrNull(v) {
  const n = typeof v === "string" ? Number(v) : v
  return typeof n === "number" && Number.isFinite(n) ? n : null
}

export function jsonResponse(body, status = 200, headers = {}) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "content-type": "application/json", ...headers },
  })
}

export function errorResponse(status, message, type, code, headers = {}) {
  return jsonResponse({ error: { message, type, code } }, status, headers)
}

export function errorText(error) {
  return redact(String(error?.message ?? error))
}

export function redact(text) {
  return String(text ?? "")
    .replace(/sk-[A-Za-z0-9._~-]+/g, "sk-[redacted]")
    .replace(/Bearer\s+[A-Za-z0-9._~+/-]+/gi, "Bearer [redacted]")
    .replace(/eyJ[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+/g, "[jwt]")
    .replace(/aoe:\/\/[^\s"'<>]+/gi, "aoe://[redacted]")
}

export function loginExpiredEvidence(error) {
  const body = error?.body
  const text = [
    error?.message,
    typeof body === "string" ? body : body && typeof body === "object" ? JSON.stringify(body) : "",
    error?.rawText ?? "",
  ].join(" ")
  return LOGIN_EXPIRED_PATTERN.test(text)
}

function businessStatusOf(code, message) {
  if (LOGIN_EXPIRED_PATTERN.test(message)) return 401
  if (RATE_LIMIT_PATTERN.test(message)) return 429
  if (QUOTA_PATTERN.test(message)) return 402
  if (FORBIDDEN_PATTERN.test(message)) return 403
  if (NOT_FOUND_PATTERN.test(message)) return 404
  const numeric = Number(code)
  if (numeric === 401 || numeric === 402 || numeric === 403 || numeric === 404 || numeric === 429) return numeric
  return 502
}

export function timeoutSignal(timeoutMs, signal) {
  const signals = [AbortSignal.timeout(timeoutMs)]
  if (signal) signals.push(signal)
  return signals.length > 1 ? AbortSignal.any(signals) : signals[0]
}

export async function apiFetch(url, o = {}) {
  const {
    method = "GET",
    json,
    headers: extra = {},
    token,
    signal,
    timeoutMs = CONTROL_TIMEOUT_MS,
    retries: rawRetries = 2,
  } = o
  const retries = Math.max(0, Math.trunc(Number(rawRetries)) || 0)

  const headers = {
    accept: "application/json",
    "user-agent": USER_AGENT,
    origin: WEB_BASE,
    referer: `${WEB_BASE}/`,
    ...(json !== undefined ? { "content-type": "application/json" } : {}),
    ...(token ? { authorization: `Bearer ${token}` } : {}),
    ...extra,
  }

  for (let attempt = 0; attempt <= retries; attempt++) {
    try {
      const res = await fetch(url, {
        method,
        headers,
        body: json === undefined ? undefined : JSON.stringify(json),
        signal: timeoutSignal(timeoutMs, signal),
      })

      const text = await res.text()
      let body = null
      if (text) {
        try {
          body = JSON.parse(text)
        } catch {
          body = text
        }
      }
      const meta = { headers: res.headers, rawText: text }

      if (!res.ok) {
        throw new ApiError(
          res.status,
          typeof body === "object" && body ? body.code ?? body.error?.code ?? "upstream_error" : "upstream_error",
          messageOfBody(body, `上游 ${res.status}`),
          body,
          meta,
        )
      }

      if (body && typeof body === "object" && typeof body.code === "number" && body.code !== 0 && body.code !== 200) {
        const message = messageOfBody(body, "上游返回业务错误")
        throw new ApiError(businessStatusOf(body.code, message), String(body.code), message, body, meta)
      }

      return body
    } catch (e) {
      if (e instanceof ApiError) throw e
      if (signal?.aborted) throw signal.reason ?? e
      const code = e?.cause?.code || e?.code || ""
      const retryable = /ECONNRESET|ETIMEDOUT|ENOTFOUND|EAI_AGAIN|ECONNREFUSED|UND_ERR/.test(String(code))
      if (attempt < retries && retryable) {
        await sleep(300 * (attempt + 1))
        continue
      }
      throw new ApiError(0, "network_error", `网络错误：${errorText(e)}`, null)
    }
  }
}

export function deepFind(root, name, depth = 4) {
  if (!root || typeof root !== "object" || depth < 0) return undefined
  if (name in root) return root[name]
  for (const v of Object.values(root)) {
    if (v && typeof v === "object") {
      const hit = deepFind(v, name, depth - 1)
      if (hit !== undefined) return hit
    }
  }
  return undefined
}
