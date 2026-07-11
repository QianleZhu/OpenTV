import { describe, expect, it, vi } from "vitest"
import { createRealExecutors } from "./real-executors"
import type { AiGateway } from "@/lib/ai/gateway"

function fakeGateway(over: Partial<AiGateway> = {}): AiGateway {
  return {
    chatComplete: vi.fn(async () => "生成的文案"),
    createImageTask: vi.fn(async () => "task-1"),
    pollTask: vi.fn(async () => ["https://cdn.evolink.ai/img-1"]),
    ...over,
  }
}

describe("script real executor", () => {
  it("passes configured model through and omits default temperature", async () => {
    const chatComplete = vi.fn(
      async (params: { model?: string; temperature?: number }) => {
        expect(params.model).toBe("gpt-5.6-sol")
        expect(params.temperature).toBeUndefined() // 温度=1(默认)不传
        return "文案"
      },
    )
    const executors = createRealExecutors(fakeGateway({ chatComplete }))
    await executors.script!({
      inputs: { spec: { topic: "x" } },
      config: { model: "gpt-5.6-sol", temperature: 1 },
      inputParams: {},
    })
    expect(chatComplete).toHaveBeenCalledTimes(1)
  })

  it("passes a non-default temperature through", async () => {
    const chatComplete = vi.fn(
      async (params: { model?: string; temperature?: number }) => {
        expect(params.model).toBeUndefined() // 留空回落客户端默认
        expect(params.temperature).toBe(0.7)
        return "文案"
      },
    )
    const executors = createRealExecutors(fakeGateway({ chatComplete }))
    await executors.script!({
      inputs: { spec: { topic: "x" } },
      config: { model: "", temperature: 0.7 },
      inputParams: {},
    })
    expect(chatComplete).toHaveBeenCalledTimes(1)
  })

  it("builds a prompt from spec and style, returns the text port", async () => {
    const chatComplete = vi.fn(
      async (params: { messages: { role: string; content: string }[] }) => {
        const user = params.messages.find((m) => m.role === "user")
        expect(user?.content).toContain("赤壁之战")
        expect(user?.content).toContain("谋士视角")
        expect(user?.content).toContain("解说")
        return "真实文案内容"
      },
    )
    const executors = createRealExecutors(fakeGateway({ chatComplete }))

    const output = await executors.script!({
      inputs: { spec: { topic: "赤壁之战", angle: "谋士视角" } },
      config: { style: "commentary" },
      inputParams: {},
    })
    expect(output.text).toBe("真实文案内容")
  })
})

describe("generate_image real executor", () => {
  it("maps config to API params and returns the image port", async () => {
    const createImageTask = vi.fn(
      async (params: { prompt: string; model?: string; size?: string; quality?: string }) => {
        expect(params.prompt).toBe("一段画面描述")
        expect(params.model).toBe("gpt-image-2")
        expect(params.size).toBe("16:9")
        expect(params.quality).toBe("high")
        return "task-9"
      },
    )
    const pollTask = vi.fn(async (taskId: string) => {
      expect(taskId).toBe("task-9")
      return ["https://cdn.evolink.ai/out.png"]
    })
    const executors = createRealExecutors(fakeGateway({ createImageTask, pollTask }))

    const output = await executors.generate_image!({
      inputs: { prompt: "一段画面描述" },
      config: { size: "16:9", quality: "high" },
      inputParams: {},
    })
    expect(output.image).toMatchObject({
      url: "https://cdn.evolink.ai/out.png",
      size: "16:9",
      model: "gpt-image-2",
    })
  })

  it("passes model and model-specific quality straight through", async () => {
    const createImageTask = vi.fn(
      async (params: { model?: string; quality?: string }) => {
        expect(params.model).toBe("gemini-3.1-flash-image-preview")
        expect(params.quality).toBe("2K") // 联动字段给的模型合法档位,原样透传
        return "task-2"
      },
    )
    const executors = createRealExecutors(fakeGateway({ createImageTask }))

    const output = await executors.generate_image!({
      inputs: { prompt: "画面" },
      config: { model: "gemini-3.1-flash-image-preview", quality: "2K" },
      inputParams: {},
    })
    expect(output.image).toMatchObject({ model: "gemini-3.1-flash-image-preview" })
  })

  it("drops legacy/invalid quality and size instead of sending them", async () => {
    // 旧版画布存的 quality:"standard" / size:"720x1280" 已不在目录合法值里
    const createImageTask = vi.fn(
      async (params: { quality?: string; size?: string }) => {
        expect(params.quality).toBeUndefined()
        expect(params.size).toBeUndefined()
        return "task-3"
      },
    )
    const executors = createRealExecutors(fakeGateway({ createImageTask }))

    await executors.generate_image!({
      inputs: { prompt: "画面" },
      config: { model: "gpt-image-2", quality: "standard", size: "720x1280" },
      inputParams: {},
    })
    expect(createImageTask).toHaveBeenCalledTimes(1)
  })

  it("rejects when the prompt input is missing", async () => {
    const executors = createRealExecutors(fakeGateway())
    await expect(
      executors.generate_image!({ inputs: {}, config: {}, inputParams: {} }),
    ).rejects.toThrow("画面描述")
  })
})
