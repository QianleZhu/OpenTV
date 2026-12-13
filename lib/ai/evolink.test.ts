import { describe, expect, it, vi } from "vitest"
import { createEvolinkClient, type EvolinkFetch } from "./evolink"

function jsonResponse(body: unknown, status = 200) {
  return {
    ok: status >= 200 && status < 300,
    status,
    json: async () => body,
  }
}

function client(fetchImpl: EvolinkFetch) {
  return createEvolinkClient({
    apiKey: "sk-test",
    baseUrl: "https://api.test",
    chatBaseUrl: "https://direct.test",
    chatModel: "gpt-5.1",
    fetchImpl,
    pollIntervalMs: 0,
  })
}

describe("chatComplete", () => {
  it("posts OpenAI-format messages and returns assistant text", async () => {
    const fetchImpl = vi.fn(async (url: string, init?: RequestInit) => {
      expect(url).toBe("https://direct.test/v1/chat/completions") // 文本走 chat 基址
      expect(init?.headers).toMatchObject({
        Authorization: "Bearer sk-test",
      })
      const body = JSON.parse(String(init?.body))
      expect(body.model).toBe("gpt-5.1")
      expect(body.messages[0].role).toBe("system")
      return jsonResponse({
        choices: [{ message: { role: "assistant", content: "写好的文案" } }],
      })
    })

    const text = await client(fetchImpl).chatComplete({
      messages: [
        { role: "system", content: "你是文案写手" },
        { role: "user", content: "写一段" },
      ],
    })
    expect(text).toBe("写好的文案")
  })

  it("throws with the provider error message on failure", async () => {
    const fetchImpl = vi.fn(async () =>
      jsonResponse(
        { error: { code: "insufficient_quota", message: "Insufficient quota." } },
        402,
      ),
    )
    await expect(
      client(fetchImpl).chatComplete({ messages: [{ role: "user", content: "x" }] }),
    ).rejects.toThrow("Insufficient quota.")
  })
})

describe("getCredits", () => {
  it("使用当前密钥实时查询，并保留账户余额与密钥限额的原值", async () => {
    const fetchImpl = vi.fn(async () => jsonResponse({
      success: true,
      data: {
        user: { remaining_credits: 1095.3996 },
        token: { remaining_credits: 0, unlimited_credits: false },
      },
    }))
    await expect(client(fetchImpl).getCredits()).resolves.toEqual({ accountRemaining: 1095.3996, keyRemaining: 0 })
    expect(fetchImpl).toHaveBeenCalledWith("https://api.test/v1/credits", expect.objectContaining({
      cache: "no-store",
      headers: expect.objectContaining({ Authorization: "Bearer sk-test" }),
    }))
  })

  it("保留密钥无限额状态，缺少账户余额时报告查询失败", async () => {
    const fetchImpl = vi.fn()
      .mockResolvedValueOnce(jsonResponse({ success: true, data: {
        user: { remaining_credits: 0 },
        token: { unlimited_credits: true },
      } }))
      .mockResolvedValueOnce(jsonResponse({ success: true, data: { token: { unlimited_credits: true } } }))
    const api = client(fetchImpl)
    await expect(api.getCredits()).resolves.toEqual({ accountRemaining: 0, keyRemaining: null })
    await expect(api.getCredits()).rejects.toThrow("余额数据不完整")
  })
})

describe("createImageTask", () => {
  it("submits generation params and returns the task id", async () => {
    const fetchImpl = vi.fn(async (url: string, init?: RequestInit) => {
      expect(url).toBe("https://api.test/v1/images/generations")
      const body = JSON.parse(String(init?.body))
      expect(body).toMatchObject({
        model: "doubao-seedream-5.0-flash",
        prompt: "一只在下棋的猫",
        size: "720x1280",
        quality: "2K",
      })
      return jsonResponse({ id: "task-1", status: "pending" })
    })

    const taskId = await client(fetchImpl).createImageTask({
      prompt: "一只在下棋的猫",
      size: "720x1280",
      resolution: "2K",
    })
    expect(taskId).toBe("task-1")
  })
})

// 校验纯音乐请求不携带歌词，短片按供应商最小时长生成。
it("提交纯音乐任务", async () => {
  const fetchImpl = vi.fn(async (_url: string, init?: RequestInit) => {
    expect(JSON.parse(String(init?.body))).toEqual({
      model: "evolink-ai-music-v6-beta", custom_mode: true, instrumental: true,
      style: "钢琴", title: "节目配乐", duration: 10,
    })
    return jsonResponse({ id: "music" })
  })
  expect(await client(fetchImpl).createMusicTask("钢琴", 4)).toBe("music")
})

describe("createSpeechTask", () => {
  it("submits TTS params to the audio endpoint", async () => {
    const fetchImpl = vi.fn(async (url: string, init?: RequestInit) => {
      expect(url).toBe("https://api.test/v1/audios/generations")
      const body = JSON.parse(String(init?.body))
      expect(body).toMatchObject({
        model: "seed-audio-1.5",
        prompt: expect.stringContaining("“要合成的文案”"),
        speech_rate: 20,
        format: "mp3",
      })
      return jsonResponse({ id: "task-a1", status: "pending" })
    })

    const taskId = await client(fetchImpl).createSpeechTask({
      prompt: "要合成的文案",
      speechRate: 1.2,
      voice: "沉稳男声",
    })
    expect(taskId).toBe("task-a1")
  })

  it("omits audio_references from the body when no voice given (provider default)", async () => {
    const fetchImpl = vi.fn(async (_url: string, init?: RequestInit) => {
      const body = JSON.parse(String(init?.body))
      expect("audio_references" in body).toBe(false)
      expect("voice" in body).toBe(false)
      return jsonResponse({ id: "task-a2", status: "pending" })
    })
    await client(fetchImpl).createSpeechTask({ prompt: "文案" })
    expect(fetchImpl).toHaveBeenCalledTimes(1)
  })
})

describe("createVideoTask", () => {
  it("submits image-to-video params to the video endpoint", async () => {
    const fetchImpl = vi.fn(async (url: string, init?: RequestInit) => {
      expect(url).toBe("https://api.test/v1/videos/generations")
      const body = JSON.parse(String(init?.body))
      expect(body).toMatchObject({
        model: "seedance-2.0-mini-reference-to-video",
        prompt: "镜头缓慢推进",
        image_urls: ["https://oss.test/frame.png"],
        duration: 8,
        aspect_ratio: "adaptive",
      })
      return jsonResponse({ id: "task-v1", status: "pending" })
    })

    const taskId = await client(fetchImpl).createVideoTask({
      prompt: "镜头缓慢推进",
      imageUrls: ["https://oss.test/frame.png"],
      durationSec: 8,
      aspectRatio: "adaptive",
    })
    expect(taskId).toBe("task-v1")
  })
})

describe("pollTask", () => {
  it("polls until completed and returns results", async () => {
    const states = [
      { id: "t1", status: "pending", progress: 0 },
      { id: "t1", status: "processing", progress: 50 },
      { id: "t1", status: "completed", progress: 100, results: ["https://cdn/img.png"] },
    ]
    let call = 0
    const fetchImpl = vi.fn(async (url: string) => {
      expect(url).toBe("https://api.test/v1/tasks/t1")
      return jsonResponse(states[Math.min(call++, states.length - 1)])
    })

    const results = await client(fetchImpl).pollTask("t1", { timeoutMs: 5000 })
    expect(results).toEqual(["https://cdn/img.png"])
    expect(fetchImpl).toHaveBeenCalledTimes(3)
  })

  it("throws the task error message when the task fails", async () => {
    const fetchImpl = vi.fn(async () =>
      jsonResponse({
        id: "t1",
        status: "failed",
        error: { message: "Blocked by safety filters." },
      }),
    )
    await expect(client(fetchImpl).pollTask("t1", { timeoutMs: 5000 })).rejects.toThrow(
      "Blocked by safety filters.",
    )
  })

  it("throws when polling exceeds the timeout", async () => {
    const fetchImpl = vi.fn(async () =>
      jsonResponse({ id: "t1", status: "processing", progress: 10 }),
    )
    await expect(client(fetchImpl).pollTask("t1", { timeoutMs: 1 })).rejects.toThrow(
      "超时",
    )
  })
})

describe("createEvolinkClient", () => {
  it("requires an api key and points the user at the settings page", () => {
    // key 现在来自组织的配置表(不再是 .env),所以报错要指路到设置页
    expect(() =>
      createEvolinkClient({ apiKey: "", fetchImpl: vi.fn() as unknown as EvolinkFetch }),
    ).toThrow("设置 → AI 服务")
  })

  it("falls back to defaults when baseUrl/chatModel are empty strings (.env placeholders)", async () => {
    const fetchImpl = vi.fn(async (url: string, init?: RequestInit) => {
      // 默认模型的 Chat Completions 使用文档中的网关基址
      expect(url).toBe("https://api.evolink.ai/v1/chat/completions")
      expect(JSON.parse(String(init?.body)).model).toBe("doubao-seed-2-1-lite")
      return jsonResponse({
        choices: [{ message: { role: "assistant", content: "ok" } }],
      })
    })
    const c = createEvolinkClient({
      apiKey: "sk-test",
      baseUrl: "",
      chatBaseUrl: "",
      chatModel: "",
      fetchImpl,
    })
    await c.chatComplete({ messages: [{ role: "user", content: "x" }] })
    expect(fetchImpl).toHaveBeenCalledTimes(1)
  })

  it("keeps image/task endpoints on the api base url by default", async () => {
    const fetchImpl = vi.fn(async (url: string) => {
      expect(url).toBe("https://api.evolink.ai/v1/images/generations")
      return jsonResponse({ id: "task-1", status: "pending" })
    })
    const c = createEvolinkClient({ apiKey: "sk-test", fetchImpl })
    await c.createImageTask({ prompt: "x" })
    expect(fetchImpl).toHaveBeenCalledTimes(1)
  })
})
