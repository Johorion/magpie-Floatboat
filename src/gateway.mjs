import { randomUUID } from "node:crypto"
import { KEY_TTL_MS } from "./config.mjs"
import { GATEWAY_BASE, PROVIDER_ID, USER_AGENT } from "./manifest.mjs"
import { fetchNewApiKey } from "./desktop-api.mjs"
import { tokenOf } from "./auth.mjs"
import { emailOfAuth, fbk1Authorization } from "./fbk1.mjs"
import { errorResponse, errorText, jsonResponse, loginExpiredEvidence } from "./http.mjs"

const keyCache = new Map()
const keyInflight = new Map()
const keyGenerations = new Map()

const fbk1Off = new Map()
const FBK1_OFF_MS = 5 * 60_000

const sessionIds = new Map()

function sessionIdOf(auth) {
  const key = cacheKeyOf(auth)
  let id = sessionIds.get(key)
  if (!id) {
    id = randomUUID()
    sessionIds.set(key, id)
  }
  return id
}

function fbk1Allowed(auth) {
  const key = cacheKeyOf(auth)
  const until = fbk1Off.get(key)
  if (!until) return true
  if (until > Date.now()) return false
  fbk1Off.delete(key)
  return true
}

async function discardResponse(res) {
  try {
    await res.body?.cancel()
  } catch {}
}

function cacheKeyOf(auth) {
  return String(auth?.uid || auth?.accountId || "default")
}

function withSignIn(res, value) {
  if (res.headers.get("x-magpie-sign-in")) return res
  const headers = new Headers(res.headers)
  headers.set("x-magpie-sign-in", value)
  return new Response(res.body, { status: res.status, statusText: res.statusText, headers })
}

function rawUpstreamResponse(error) {
  if (!error || typeof error !== "object") return null
  if (!error.status || typeof error.rawText !== "string") return null
  const headers = new Headers(error.headers ?? {})
  headers.delete("content-encoding")
  headers.delete("content-length")
  if (!headers.has("content-type")) headers.set("content-type", "application/json")
  return new Response(error.rawText, { status: error.status, statusText: "", headers })
}

export function errorResponseFromError(error, fallbackStatus = 502) {
  const raw = rawUpstreamResponse(error)
  if (raw) {
    if (error.status === 401 && loginExpiredEvidence(error)) return withSignIn(raw, "expired")
    if (error.status === 402) return withSignIn(raw, "kept")
    return raw
  }
  const status = Number(error?.status) || fallbackStatus
  const type = status === 401 ? "authentication_error" : status === 400 ? "invalid_request_error" : "upstream_error"
  const code = error?.code || (status === 401 ? "sign_in_required" : "upstream_error")
  const headers = {}
  if (status === 401 && loginExpiredEvidence(error)) headers["x-magpie-sign-in"] = "expired"
  if (status === 402) headers["x-magpie-sign-in"] = "kept"
  return errorResponse(status, errorText(error), type, code, headers)
}

async function responseHasLoginExpiredEvidence(res) {
  if (res.status !== 401) return false
  try {
    const text = await res.clone().text()
    if (!text) return false
    let body = text
    try {
      body = JSON.parse(text)
    } catch {}
    return loginExpiredEvidence({ body, message: text, rawText: text })
  } catch {
    return false
  }
}

export function keyFromAuth(auth) {
  const k = auth?.metadata?.newapiKey
  return typeof k === "string" && k.trim() ? k.trim() : ""
}

export function invalidateKey(uid) {
  if (uid) {
    keyCache.delete(String(uid))
    keyInflight.delete(String(uid))
    keyGenerations.set(String(uid), (keyGenerations.get(String(uid)) ?? 0) + 1)
  }
}

export async function ensureNewApiKey(auth, { force = false, signal } = {}) {
  const uid = cacheKeyOf(auth)
  const token = tokenOf(auth)

  if (!force) {
    const hit = keyCache.get(uid)
    if (hit && Date.now() - hit.at < KEY_TTL_MS) return hit.key

    const fromAuth = keyFromAuth(auth)
    if (fromAuth && !token) return fromAuth
    if (fromAuth && !hit) {
      keyCache.set(uid, { key: fromAuth, at: Date.now(), source: "metadata" })
      return fromAuth
    }
    if (fromAuth && hit.source === "metadata") {
      if (hit.key !== fromAuth) {
        keyCache.set(uid, { key: fromAuth, at: Date.now(), source: "metadata" })
        return fromAuth
      }
    }
  }

  if (!token) {
    throw Object.assign(new Error("Floatboat 未登录：拿不到模型网关的 key"), {
      status: 401,
      code: "sign_in_required",
    })
  }

  const running = keyInflight.get(uid)
  if (running) {
    keyCache.delete(uid)
    return running
  }
  const generation = keyGenerations.get(uid) ?? 0
  const task = fetchNewApiKey(token, { signal }).then((key) => {
    if ((keyGenerations.get(uid) ?? 0) === generation) keyCache.set(uid, { key, at: Date.now(), source: "fetched" })
    return key
  })
  keyInflight.set(uid, task)
  try {
    return await task
  } finally {
    if (keyInflight.get(uid) === task) keyInflight.delete(uid)
  }
}

export async function forwardChat({ path, method, body, headers, auth, getAuth, signal, defaultAccept = "text/event-stream" }) {
  const target = `${GATEWAY_BASE}${path}`
  const combined = signal

  let currentAuth = auth
  const isAuthFailure = (r) => r.status === 401

  const send = async (key, { forceFbk1 = false, useFbk1 = true } = {}) => {
    const h = new Headers()
    for (const name of ["accept", "content-type", "anthropic-version", "anthropic-beta"]) {
      const v = headers?.get?.(name)
      if (v) h.set(name, v)
    }
    h.set("accept", h.get("accept") || defaultAccept)
    h.set("content-type", "application/json")
    h.set("user-agent", USER_AGENT)

    const allowFbk1 = useFbk1 && fbk1Allowed(currentAuth)
    const authz = await fbk1Authorization({
      endpoint: GATEWAY_BASE,
      rawApiKey: key,
      email: allowFbk1 ? emailOfAuth(currentAuth) : "",
      sessionId: sessionIdOf(currentAuth),
      fetchImpl: fetch,
      signal: combined,
      force: forceFbk1,
    })
    h.set("authorization", authz.authorization)

    const res = await fetch(target, { method, headers: h, body, signal: combined })
    return { res, authz }
  }

  let key
  try {
    key = await ensureNewApiKey(auth, { signal: combined })
  } catch (e) {
    return errorResponseFromError(e)
  }
  let { res, authz } = await send(key)

  const retryWithBareBearer = async () => {
    if (!isAuthFailure(res) || !authz.usesFbk1) return false
    await discardResponse(res)
    ;({ res, authz } = await send(key, { useFbk1: false }))
    if (isAuthFailure(res)) return false
    fbk1Off.set(cacheKeyOf(currentAuth), Date.now() + FBK1_OFF_MS)
    return true
  }

  if (isAuthFailure(res) && authz.usesFbk1) {
    await discardResponse(res)
    ;({ res, authz } = await send(key, { forceFbk1: true }))
  }

  if (await retryWithBareBearer()) return res

  if (isAuthFailure(res)) {
    await discardResponse(res)
    const fresh = getAuth ? await getAuth().catch(() => null) : null
    const effective = fresh ?? auth
    currentAuth = effective
    invalidateKey(effective?.uid || effective?.accountId || auth?.uid || auth?.accountId)
    try {
      key = await ensureNewApiKey(
        { ...effective, metadata: { ...(effective?.metadata || {}), newapiKey: "" } },
        { force: true, signal: combined },
      )
    } catch (e) {
      return errorResponseFromError(e)
    }
    ;({ res, authz } = await send(key))
    await retryWithBareBearer()
  }

  if (await responseHasLoginExpiredEvidence(res)) return withSignIn(res, "expired")
  if (res.status === 402) return withSignIn(res, "kept")

  return res
}

export function modelsResponse(table) {
  const data = Object.values(table).map((m) => ({
    id: m.id,
    object: "model",
    created: 0,
    owned_by: PROVIDER_ID,
    name: m.name,
  }))
  return jsonResponse({ object: "list", data }, 200, { "content-type": "application/json; charset=utf-8" })
}
