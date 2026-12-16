import test from "node:test"
import assert from "node:assert/strict"
import {
  SHIPPED_MODELS,
  catalogTableOf,
  disabledModelIds,
  loadModelTable,
  resetCatalogCache,
  resolveModelId,
  shippedModelTable,
} from "../src/models.mjs"
import { json, withStubFetch } from "./helpers.mjs"

const MODALITIES = ["text", "image", "audio", "video", "pdf"]

test("内置目录是桌面端 0.8.0 的 21 个文本 + 4 个图片 + 9 个语音模型，id 唯一", () => {
  const ids = SHIPPED_MODELS.map((model) => model.id)
  assert.equal(ids.length, 34)
  assert.equal(new Set(ids).size, 34)
  assert.ok(ids.includes("deepseek-flash"))
  assert.ok(ids.includes("claude-sonnet-5-5"))
  assert.ok(ids.includes("gemini-3.1-pro-preview"))
  assert.ok(ids.includes("gpt-image-2"))
  assert.ok(ids.includes("eleven_v4_turbo"))
  assert.ok(ids.includes("chirp-3-hd"))
  assert.ok(!ids.includes("lite"), "lite 不是上游模型 id，只是别名")
})

test("每个条目都有完整 Model 形状，文本模型限额大于 0", () => {
  const table = shippedModelTable()
  assert.equal(Object.keys(table).length, SHIPPED_MODELS.length)
  for (const [id, model] of Object.entries(table)) {
    assert.equal(model.id, id)
    assert.equal(model.api?.id, id)
    assert.match(String(model.api?.npm), /^@ai-sdk\//)
    assert.equal(typeof model.capabilities.toolcall, "boolean")
    assert.equal(typeof model.capabilities.temperature, "boolean")
    assert.equal(typeof model.capabilities.interleaved, "boolean")
    assert.equal(model.attachment, model.capabilities.attachment)
    assert.equal(model.reasoning, model.capabilities.reasoning)
    assert.equal(model.tool_call, model.capabilities.toolcall)
    const text = model.capabilities.output.text
    if (text) {
      assert.ok(model.limit.context > 0, `${id}.limit.context`)
      assert.ok(model.limit.output > 0, `${id}.limit.output`)
      assert.equal(typeof model.rate, "number", `${id}.rate 来自桌面端倍率表`)
    } else {
      assert.equal(model.limit, undefined, `${id} 不输出文本，limit 省略`)
    }
    for (const modality of MODALITIES) {
      assert.equal(typeof model.capabilities.input[modality], "boolean", `${id}.capabilities.input.${modality}`)
      assert.equal(typeof model.capabilities.output[modality], "boolean", `${id}.capabilities.output.${modality}`)
    }
  }
})

test("图片与语音模型来自桌面端 0.8.0 媒体常量表，输出类型与宿主路由一致", () => {
  const table = shippedModelTable()
  for (const id of ["gpt-image-2-plus", "gpt-image-2.5-sunburst", "gpt-image-2", "gpt-image-2.5-flare"]) {
    const model = table[id]
    assert.equal(model.capabilities.output.image, true, id)
    assert.equal(model.capabilities.output.text, false, id)
    assert.deepEqual(model.modalities.output, ["image"], id)
    assert.equal(model.capabilities.toolcall, false, id)
  }
  for (const id of [
    "eleven_v4_turbo",
    "eleven_flash_v2_5",
    "chirp-3-hd",
    "eleven_v4",
    "eleven_turbo_v2_5",
    "eleven_turbo_v2",
    "eleven_flash_v2",
    "eleven_multilingual_v2",
    "eleven_v3",
  ]) {
    const model = table[id]
    assert.equal(model.capabilities.output.audio, true, id)
    assert.equal(model.capabilities.output.text, false, id)
    assert.deepEqual(model.modalities.output, ["audio"], id)
    assert.equal(model.capabilities.toolcall, false, id)
  }
  assert.equal(table["jev-latest"], undefined, "决策模型未接入，不列入目录")
})

test("名称取桌面端官方显示名，倍率取桌面端倍率表", () => {
  const table = shippedModelTable()
  assert.equal(table["deepseek-flash"].name, "DeepSeek-v4.1-flash")
  assert.equal(table["claude-sonnet-5-5"].name, "Claude-sonnet-5.5")
  assert.equal(table["gemini-3.1-pro-preview"].name, "Gemini-3.1-pro")
  assert.equal(table["doubao-seed-evolving"].name, "Doubao-Seed-Evolving")
  assert.equal(table["gpt-6.2-astra"].rate, 3.2)
  assert.equal(table["claude-fable-5"].rate, 4)
  assert.equal(table["gemini-3.1-pro-preview"].rate, 0.8)
})

test("视觉按桌面端 textOnlyModels：DeepSeek 三款不看图", () => {
  const table = shippedModelTable()
  for (const id of ["deepseek-v4-pro", "deepseek-flash", "auto"]) {
    assert.equal(table[id].capabilities.input.image, false, id)
    assert.deepEqual(table[id].modalities.input, ["text"], id)
  }
  assert.equal(table["gemini-4-neon"].capabilities.input.image, true)
  assert.deepEqual(table["gemini-4-neon"].modalities.input, ["text", "image"])
})

test("实测 Pro 专属的四个模型标 disabled，其余不标", () => {
  const disabled = disabledModelIds()
  assert.deepEqual(
    [...disabled].sort(),
    ["claude-sonnet-5-5", "gemini-4-argon", "gemini-4-hydrogen", "gpt-6-astra"].sort(),
  )
  for (const id of disabled) assert.equal(shippedModelTable()[id].disabled, true)
  assert.equal(shippedModelTable()["gemini-4-neon"].disabled, undefined)
})

test("别名收敛到上游 id", () => {
  assert.equal(resolveModelId("lite"), "auto")
  assert.equal(resolveModelId("DeepSeek-v4.1-flash"), "deepseek-flash")
  assert.equal(resolveModelId("deepseek-v4-flash"), "deepseek-flash")
  assert.equal(resolveModelId("claude-sonnet-5.5"), "claude-sonnet-5-5")
  assert.equal(resolveModelId("gemini-3.1-pro"), "gemini-3.1-pro-preview")
  assert.equal(resolveModelId("unknown-model"), "unknown-model")
  assert.equal(resolveModelId(undefined), "auto")
})

test("上游目录合并：返回的 id 全部列出，内置表补齐", () => {
  const table = catalogTableOf(["deepseek-flash", "brand-new-model"])
  assert.ok(table["deepseek-flash"])
  assert.equal(table["brand-new-model"].id, "brand-new-model")
  assert.equal(table["brand-new-model"].name, "brand-new-model")
  assert.ok(table["gpt-6.2-sol"], "内置模型不能在合并后消失")
})

test("上游目录不可用时明确报错并回退内置表", async () => {
  resetCatalogCache()
  const result = await withStubFetch(
    () => json({ error: { message: "This feature is not supported.", code: "feature_not_supported" } }, 404),
    () => loadModelTable({ authorization: "Bearer sk-x", now: 1000 }),
  )
  assert.equal(result.fellBack, true)
  assert.match(result.reason, /HTTP 404/)
  assert.match(result.reason, /feature_not_supported/)
  assert.ok(result.table["deepseek-flash"], "回退表仍然是完整目录")
  resetCatalogCache()
})

test("上游目录可用时用上游 id 建表，失败与成功都走缓存", async () => {
  resetCatalogCache()
  let hits = 0
  const first = await withStubFetch(
    () => {
      hits++
      return json({ object: "list", data: [{ id: "deepseek-flash" }, { id: "grok-4.7" }] })
    },
    () => loadModelTable({ authorization: "Bearer sk-x", now: 2000 }),
  )
  assert.equal(first.fellBack, false)
  assert.equal(hits, 1)
  const second = await withStubFetch(
    () => {
      hits++
      return json({ object: "list", data: [] })
    },
    () => loadModelTable({ authorization: "Bearer sk-x", now: 2000 + 5_000 }),
  )
  assert.equal(hits, 1, "10 分钟内命中缓存，不再请求上游")
  assert.equal(second.fellBack, false)
  assert.ok(second.table["grok-4.7"])
  resetCatalogCache()
})

test("缓存过期后重新拉取", async () => {
  resetCatalogCache()
  let hits = 0
  const handler = () => {
    hits++
    return json({ object: "list", data: [{ id: "deepseek-flash" }] })
  }
  await withStubFetch(handler, () => loadModelTable({ authorization: "Bearer sk-x", now: 3000 }))
  await withStubFetch(handler, () => loadModelTable({ authorization: "Bearer sk-x", now: 3000 + 11 * 60_000 }))
  assert.equal(hits, 2)
  resetCatalogCache()
})

test("没有凭据时不发请求，直接失败", async () => {
  resetCatalogCache()
  const result = await withStubFetch(
    () => {
      throw new Error("不应该发请求")
    },
    () => loadModelTable({}),
  )
  assert.equal(result.fellBack, true)
  assert.match(result.reason, /凭据/)
  resetCatalogCache()
})
