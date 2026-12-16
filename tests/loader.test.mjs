import test from "node:test"
import assert from "node:assert/strict"
import { FloatboatPlugin } from "../index.mjs"
import { json, sseResponse, withStubFetch } from "./helpers.mjs"

test("聊天请求被改写成上游 id，并带上 sk- key", async () => {
  const plugin = await FloatboatPlugin({}, {})
  const auth = { access: "tok", uid: "u", accountId: "t", metadata: { newapiKey: "sk-abc" } }
  const loader = await plugin.auth.loader(async () => auth, {})

  await withStubFetch(
    () => sseResponse(),
    async (calls) => {
      const res = await loader.fetch("https://newapi.aoe.chat/v1/chat/completions", {
        method: "POST",
        headers: { "content-type": "application/json", accept: "text/event-stream" },
        body: JSON.stringify({ model: "deepseek-v4.1-flash", messages: [{ role: "user", content: "hi" }], stream: true }),
      })
      assert.equal(res.status, 200)
      assert.match(await res.text(), /data: \[DONE\]/)

      assert.equal(calls.length, 1)
      assert.equal(calls[0].url, "https://newapi.aoe.chat/v1/chat/completions")
      assert.equal(calls[0].init.headers.get("authorization"), "Bearer sk-abc")
      const sent = JSON.parse(calls[0].init.body)
      assert.equal(sent.model, "deepseek-flash")
      assert.equal(sent.stream, true)
      assert.match(sent.prompt_cache_key, /^fbc-[0-9a-f]{24}$/)
    },
  )
})

test("网关 401 时会重取 key 并重试一次，仍失败则裸 401 不带 sign-in 头", async () => {
  const plugin = await FloatboatPlugin({}, {})
  const auth = { access: "tok", uid: "u-retry", accountId: "t", metadata: { newapiKey: "sk-stale" } }
  const loader = await plugin.auth.loader(async () => auth, {})

  const payload = JSON.stringify({ error: { message: "Authentication failed." } })
  let gatewayHits = 0
  await withStubFetch(
    (url) => {
      if (url.includes("newapi.aoe.chat")) {
        gatewayHits++
        return new Response(payload, { status: 401 })
      }
      if (url.includes("/api/desktop/newapi/key")) {
        return new Response(JSON.stringify({ api_key: "sk-fresh" }), { status: 200 })
      }
      return new Response("{}", { status: 200 })
    },
    async (calls) => {
      const res = await loader.fetch("https://newapi.aoe.chat/v1/chat/completions", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ model: "lite", messages: [] }),
      })
      assert.equal(res.status, 401)
      assert.equal(res.headers.get("x-magpie-sign-in"), null)
      assert.equal(await res.text(), payload)
      assert.equal(gatewayHits, 2)
      const authz = calls.filter((c) => c.url.includes("newapi.aoe.chat")).map((c) => c.init.headers.get("authorization"))
      assert.deepEqual(authz, ["Bearer sk-stale", "Bearer sk-fresh"])
    },
  )
})

test("baseURL 被宿主重复拼 /v1 也能收敛", async () => {
  const plugin = await FloatboatPlugin({}, {})
  const auth = { access: "tok", uid: "u2", metadata: { newapiKey: "sk-x" } }
  const loader = await plugin.auth.loader(async () => auth, {})
  await withStubFetch(
    () => sseResponse(),
    async (calls) => {
      const res = await loader.fetch("https://newapi.aoe.chat/v1/v1/chat/completions", {
        method: "POST",
        body: JSON.stringify({ model: "lite", messages: [] }),
      })
      assert.equal(res.status, 200)
      assert.equal(calls[0].url, "https://newapi.aoe.chat/v1/chat/completions")
    },
  )
})

test("model 不需要改写时 body 原样透传，不重新序列化", async () => {
  const plugin = await FloatboatPlugin({}, {})
  const auth = { access: "tok", uid: "u3", metadata: { newapiKey: "sk-x" } }
  const loader = await plugin.auth.loader(async () => auth, {})
  const rawBody = '{ "model": "auto" }'
  await withStubFetch(
    () => sseResponse(),
    async (calls) => {
      await loader.fetch("https://newapi.aoe.chat/v1/chat/completions", { method: "POST", body: rawBody })
      assert.equal(calls[0].init.body, rawBody)
    },
  )
})

test("401 重取后的新 key 留在内存缓存，后续请求不再重取", async () => {
  const plugin = await FloatboatPlugin({}, {})
  const auth = { access: "tok", uid: "u-cache", metadata: { newapiKey: "sk-stale" } }
  const loader = await plugin.auth.loader(async () => auth, {})
  let gatewayHits = 0
  let keyHits = 0

  await withStubFetch(
    (url, init) => {
      if (url.includes("newapi.aoe.chat")) {
        gatewayHits++
        const authz = init.headers.get("authorization")
        if (authz === "Bearer sk-stale") return new Response(JSON.stringify({ error: { message: "bad key" } }), { status: 401 })
        return sseResponse()
      }
      if (url.includes("/api/desktop/newapi/key")) {
        keyHits++
        return json({ api_key: "sk-fresh" })
      }
      return json({})
    },
    async (calls) => {
      const first = await loader.fetch("https://newapi.aoe.chat/v1/chat/completions", {
        method: "POST",
        body: JSON.stringify({ model: "lite", messages: [] }),
      })
      assert.equal(first.status, 200)
      const second = await loader.fetch("https://newapi.aoe.chat/v1/chat/completions", {
        method: "POST",
        body: JSON.stringify({ model: "lite", messages: [] }),
      })
      assert.equal(second.status, 200)
      assert.equal(keyHits, 1)
      const authz = calls
        .filter((call) => call.url.includes("newapi.aoe.chat"))
        .map((call) => call.init.headers.get("authorization"))
      assert.deepEqual(authz, ["Bearer sk-stale", "Bearer sk-fresh", "Bearer sk-fresh"])
      assert.equal(gatewayHits, 3)
    },
  )
})

test("客户端自带 prompt_cache_key 时不覆盖", async () => {
  const plugin = await FloatboatPlugin({}, {})
  const auth = { access: "tok", uid: "u-cache-own", metadata: { newapiKey: "sk-x" } }
  const loader = await plugin.auth.loader(async () => auth, {})
  await withStubFetch(
    () => sseResponse(),
    async (calls) => {
      await loader.fetch("https://newapi.aoe.chat/v1/chat/completions", {
        method: "POST",
        body: JSON.stringify({
          model: "lite",
          messages: [{ role: "user", content: "hi" }],
          prompt_cache_key: "client-own",
        }),
      })
      const sent = JSON.parse(calls[0].init.body)
      assert.equal(sent.prompt_cache_key, "client-own")
    },
  )
})

test("重取 key 也 401 时仍带 x-magpie-sign-in", async () => {
  const plugin = await FloatboatPlugin({}, {})
  const auth = { access: "tok", uid: "u-key-401", metadata: { newapiKey: "sk-stale" } }
  const loader = await plugin.auth.loader(async () => auth, {})
  await withStubFetch(
    (url) => {
      if (url.includes("newapi.aoe.chat")) return json({ error: { message: "bad key" } }, 401)
      if (url.includes("/api/desktop/newapi/key")) return json({ error: { message: "expired" } }, 401)
      return json({})
    },
    async () => {
      const res = await loader.fetch("https://newapi.aoe.chat/v1/chat/completions", {
        method: "POST",
        body: JSON.stringify({ model: "lite", messages: [{ role: "user", content: "hi" }] }),
      })
      assert.equal(res.status, 401)
      assert.equal(res.headers.get("x-magpie-sign-in"), "expired")
    },
  )
})

test("重取 key 遇到 503 不误报登录过期", async () => {
  const plugin = await FloatboatPlugin({}, {})
  const auth = { access: "tok", uid: "u-key-503", metadata: { newapiKey: "sk-stale" } }
  const loader = await plugin.auth.loader(async () => auth, {})
  await withStubFetch(
    (url) => {
      if (url.includes("newapi.aoe.chat")) return json({ error: { message: "bad key" } }, 401)
      if (url.includes("/api/desktop/newapi/key")) return json({ error: { message: "temporarily unavailable" } }, 503)
      return json({})
    },
    async () => {
      const res = await loader.fetch("https://newapi.aoe.chat/v1/chat/completions", {
        method: "POST",
        body: JSON.stringify({ model: "lite", messages: [] }),
      })
      assert.equal(res.status, 503)
      assert.equal(res.headers.get("x-magpie-sign-in"), null)
      assert.deepEqual(await res.json(), { error: { message: "temporarily unavailable" } })
    },
  )
})

test("402 原样回传上游正文，补 kept，不自己重试", async () => {
  const plugin = await FloatboatPlugin({}, {})
  const auth = { access: "tok", uid: "u-402", metadata: { newapiKey: "sk-x" } }
  const loader = await plugin.auth.loader(async () => auth, {})
  const payload = JSON.stringify({ error: { message: "credits_exhausted" } })
  let hits = 0
  await withStubFetch(
    () => {
      hits++
      return new Response(payload, { status: 402 })
    },
    async () => {
      const res = await loader.fetch("https://newapi.aoe.chat/v1/chat/completions", {
        method: "POST",
        body: JSON.stringify({ model: "deepseek-v4.1-flash", messages: [{ role: "user", content: "hi" }] }),
      })
      assert.equal(res.status, 402)
      assert.equal(res.headers.get("x-magpie-sign-in"), "kept")
      assert.equal(await res.text(), payload)
      assert.equal(hits, 1)
    },
  )
})

test("getAuth 抛错时返回 401 Response，而不是让 loader.fetch 拒绝", async () => {
  const plugin = await FloatboatPlugin({}, {})
  const loader = await plugin.auth.loader(async () => {
    throw new Error("storage down")
  }, {})
  let hits = 0

  await withStubFetch(
    () => {
      hits++
      return json({})
    },
    async () => {
      const res = await loader.fetch("https://newapi.aoe.chat/v1/chat/completions", {
        method: "POST",
        body: JSON.stringify({ model: "lite", messages: [] }),
      })
      assert.equal(res.status, 401)
      assert.equal(res.headers.get("x-magpie-sign-in"), "expired")
      const body = await res.json()
      assert.equal(body.error.code, "sign_in_required")
      assert.equal(hits, 0)
    },
  )
})

test("usage 成功路径返回真实余额，不触发签到或换 key", async () => {
  const plugin = await FloatboatPlugin({}, {})
  await withStubFetch(
    (url) => {
      assert.match(url, /\/api\/desktop\/user\/me$/)
      return json({ code: 0, data: { user: { id: "u1", email: "u@example.com" }, credits: { remainingCredits: 321 } } })
    },
    async (calls) => {
      const result = await plugin.auth.usage(async () => ({ access: "tok", uid: "u1" }), "floatboat", {})
      assert.equal(result.windows.length, 1)
      assert.deepEqual(result.windows[0], { name: "积分", balance: 321, unit: "积分", balanceText: "321" })
      assert.equal(result.error, undefined)
      assert.equal(calls.length, 1)
    },
  )
})

test("usage：getAuth 抛错时返回错误卡片，而不是抛异常", async () => {
  const plugin = await FloatboatPlugin({}, {})
  const usage = await plugin.auth.usage(async () => {
    throw new Error("storage down")
  }, "floatboat", {})
  assert.equal(usage.signIn, "expired")
  assert.match(usage.error, /登录状态不可用/)
  assert.deepEqual(usage.windows, [])
})

test("网关 403 access_denied 原样回传状态码与正文", async () => {
  const plugin = await FloatboatPlugin({}, {})
  const auth = { access: "tok-banned-a", uid: "u-banned-a", accountId: "tester-a", metadata: { newapiKey: "sk-banned-a" } }
  const loader = await plugin.auth.loader(async () => auth, {})
  const payload = JSON.stringify({ error: { message: "Access denied.", type: "permission_error", param: "", code: "access_denied" } })
  await withStubFetch(
    () => new Response(payload, { status: 403 }),
    async (calls) => {
      const res = await loader.fetch("https://newapi.aoe.chat/v1/chat/completions", {
        method: "POST",
        body: JSON.stringify({ model: "auto", messages: [{ role: "user", content: "hi" }] }),
      })
      assert.equal(res.status, 403)
      assert.equal(await res.text(), payload)
      assert.equal(calls.filter((c) => c.url.includes("chat/completions")).length, 1, "403 不是鉴权失败，不应重取 key 重试")
      assert.equal(calls.filter((c) => c.url.includes("/api/desktop/user/me")).length, 0, "403 不应额外查账号资料")
    },
  )
})

test("网关 403 非 access_denied 时原样回传状态码与正文", async () => {
  const plugin = await FloatboatPlugin({}, {})
  const auth = { access: "tok-other-403", uid: "u-other-403", accountId: "tester-b", metadata: { newapiKey: "sk-other-403" } }
  const loader = await plugin.auth.loader(async () => auth, {})
  const payload = JSON.stringify({ error: { message: "quota policy rejected", code: "policy_denied" } })
  await withStubFetch(
    () => new Response(payload, { status: 403 }),
    async () => {
      const res = await loader.fetch("https://newapi.aoe.chat/v1/chat/completions", {
        method: "POST",
        body: JSON.stringify({ model: "auto", messages: [] }),
      })
      assert.equal(res.status, 403)
      assert.equal(await res.text(), payload)
    },
  )
})

test("429 / 404 / 5xx 原样回传状态码、正文与 Retry-After，不本地重试", async () => {
  const plugin = await FloatboatPlugin({}, {})
  const auth = { access: "tok-pass", uid: "u-pass", accountId: "tester-pass", metadata: { newapiKey: "sk-pass" } }
  const loader = await plugin.auth.loader(async () => auth, {})
  for (const [status, headers, message] of [
    [429, { "retry-after": "17" }, "rate limited"],
    [404, {}, "not found"],
    [500, {}, "server error"],
    [503, {}, "unavailable"],
  ]) {
    const payload = JSON.stringify({ error: { message } })
    let hits = 0
    await withStubFetch(
      () => {
        hits++
        return new Response(payload, { status, headers })
      },
      async () => {
        const res = await loader.fetch("https://newapi.aoe.chat/v1/chat/completions", {
          method: "POST",
          body: JSON.stringify({ model: "auto", messages: [] }),
        })
        assert.equal(res.status, status)
        assert.equal(await res.text(), payload)
        assert.equal(res.headers.get("retry-after"), headers["retry-after"] ?? null)
        assert.equal(res.headers.get("x-magpie-sign-in"), null)
        assert.equal(hits, 1)
      },
    )
  }
})

test("重取 key 遇到 400/403 保持原状态与正文，不改写 401", async () => {
  for (const status of [400, 403]) {
    const plugin = await FloatboatPlugin({}, {})
    const auth = { access: "tok-key", uid: `u-key-${status}`, accountId: "tester-key", metadata: { newapiKey: "sk-stale" } }
    const loader = await plugin.auth.loader(async () => auth, {})
    const payload = JSON.stringify({ error: { message: "key refresh rejected" } })
    await withStubFetch(
      (url) => {
        if (url.includes("newapi.aoe.chat")) return json({ error: { message: "bad key" } }, 401)
        if (url.includes("/api/desktop/newapi/key")) return new Response(payload, { status })
        return json({})
      },
      async () => {
        const res = await loader.fetch("https://newapi.aoe.chat/v1/chat/completions", {
          method: "POST",
          body: JSON.stringify({ model: "auto", messages: [] }),
        })
        assert.equal(res.status, status)
        assert.equal(res.headers.get("x-magpie-sign-in"), null)
        assert.equal(await res.text(), payload)
      },
    )
  }
})

test("图片生成与语音转发到网关对应端点，未知模型也交上游", async () => {
  const plugin = await FloatboatPlugin({}, {})
  const auth = { access: "tok-media", uid: "u-media", accountId: "tester-media", metadata: { newapiKey: "sk-media" } }
  const loader = await plugin.auth.loader(async () => auth, {})
  await withStubFetch(
    (url) => {
      if (url.endsWith("/images/generations")) {
        return json({ created: 1, data: [{ url: "https://example.invalid/a.png" }] })
      }
      if (url.endsWith("/audio/speech")) {
        return new Response(new Uint8Array([1, 2, 3]), { status: 200, headers: { "content-type": "audio/mpeg" } })
      }
      return json({})
    },
    async (calls) => {
      const image = await loader.fetch("https://newapi.aoe.chat/v1/images/generations", {
        method: "POST",
        body: JSON.stringify({ model: "gpt-image-2", prompt: "a cat" }),
      })
      assert.equal(image.status, 200)
      assert.equal((await image.json()).data[0].url, "https://example.invalid/a.png")
      const speech = await loader.fetch("https://newapi.aoe.chat/v1/audio/speech", {
        method: "POST",
        body: JSON.stringify({ model: "eleven_v4_turbo", input: "hi", voice: "alloy" }),
      })
      assert.equal(speech.status, 200)
      assert.equal(speech.headers.get("content-type"), "audio/mpeg")
      assert.deepEqual([...new Uint8Array(await speech.arrayBuffer())], [1, 2, 3])
      const unknown = await loader.fetch("https://newapi.aoe.chat/v1/images/generations", {
        method: "POST",
        body: JSON.stringify({ model: "brand-new-image", prompt: "x" }),
      })
      assert.equal(unknown.status, 200)
      assert.equal(calls[0].url, "https://newapi.aoe.chat/v1/images/generations")
      assert.equal(calls[1].url, "https://newapi.aoe.chat/v1/audio/speech")
      assert.equal(JSON.parse(calls[2].init.body).model, "brand-new-image")
    },
  )
  const edits = await loader.fetch("https://newapi.aoe.chat/v1/images/edits", {
    method: "POST",
    body: JSON.stringify({ model: "gpt-image-2" }),
  })
  assert.equal(edits.status, 400)
})

test("图片与语音上游 5xx 原样回传状态码与正文", async () => {
  const plugin = await FloatboatPlugin({}, {})
  const auth = { access: "tok-media-err", uid: "u-media-err", metadata: { newapiKey: "sk-media-err" } }
  const loader = await plugin.auth.loader(async () => auth, {})
  for (const path of ["/v1/images/generations", "/v1/audio/speech"]) {
    const payload = JSON.stringify({ error: { message: "upstream down" } })
    let hits = 0
    await withStubFetch(
      () => {
        hits++
        return new Response(payload, { status: 502 })
      },
      async () => {
        const res = await loader.fetch(`https://newapi.aoe.chat${path}`, {
          method: "POST",
          body: JSON.stringify({ model: path.includes("images") ? "gpt-image-2" : "chirp-3-hd" }),
        })
        assert.equal(res.status, 502)
        assert.equal(await res.text(), payload)
        assert.equal(hits, 1)
      },
    )
  }
})
