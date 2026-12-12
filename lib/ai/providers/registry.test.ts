import { afterEach, describe, expect, it, vi } from "vitest"
import { generateText, Output } from "ai"
import { z } from "zod"
import { runWithAiCredentials } from "../credentials"
import { resolveChatModel } from "../model-registry"
import { getActiveProvider, getConfiguredProvider } from "./registry"
import { evolinkAdapter } from "./evolink"

afterEach(() => {
  vi.unstubAllEnvs()
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
})

// 注:这两个函数返回的是**套了计费装饰器的副本**,不是 evolinkAdapter 本体,
// 所以断言认 name 而不是对象引用(引用相等在这里没有意义,套壳是有意为之)。
describe("provider registry", () => {
  it("resolves the evolink adapter by default (AI_PROVIDER unset/unknown)", () => {
    vi.stubEnv("AI_PROVIDER", "")
    expect(getActiveProvider().name).toBe(evolinkAdapter.name)
    vi.stubEnv("AI_PROVIDER", "no-such-provider")
    expect(getActiveProvider().name).toBe(evolinkAdapter.name)
  })

  it("getConfiguredProvider returns the adapter only when configured", () => {
    vi.spyOn(evolinkAdapter, "isConfigured").mockReturnValue(true)
    expect(getConfiguredProvider()?.name).toBe(evolinkAdapter.name)

    vi.spyOn(evolinkAdapter, "isConfigured").mockReturnValue(false)
    expect(getConfiguredProvider()).toBeNull()
  })

  it("拿到的网关是计费版 —— 装饰器必须真的套上了,否则新调用点会静默不计费", () => {
    vi.spyOn(evolinkAdapter, "isConfigured").mockReturnValue(true)
    // 只比函数引用,不真的调用:gateway() 会去取请求级凭证,单测里没有那个上下文
    expect(getConfiguredProvider()!.gateway).not.toBe(evolinkAdapter.gateway)
  })

  it("evolink adapter exposes both transport surfaces", () => {
    expect(evolinkAdapter.name).toBe("evolink")
    expect(typeof evolinkAdapter.gateway).toBe("function")
    expect(typeof evolinkAdapter.languageModel).toBe("function")
  })

  it("旧 Claude 配置在 GLM 生成结构化结果时发送 JSON 对象模式", async () => {
    const fetch = vi.fn(async (_url: URL, init?: RequestInit) => {
      const body = JSON.parse(String(init?.body))
      expect(body.model).toBe("glm-5.3-flash")
      expect(body.response_format).toEqual({ type: "json_object" })
      expect(body.messages[0].content).toContain('"title"')
      return Response.json({
        choices: [{ index: 0, message: { role: "assistant", content: '{"title":"分镜"}' }, finish_reason: "stop" }],
      })
    })
    vi.stubGlobal("fetch", fetch)
    const model = runWithAiCredentials({ apiKey: "sk-test" }, () =>
      evolinkAdapter.languageModel(resolveChatModel("claude-opus-5")),
    )

    const result = await generateText({
      model,
      prompt: "写一个标题",
      output: Output.object({ schema: z.object({ title: z.string() }) }),
    })

    expect(result.output).toEqual({ title: "分镜" })
    expect(fetch).toHaveBeenCalledOnce()
  })
})
