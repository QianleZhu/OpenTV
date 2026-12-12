import { afterEach, describe, expect, it, vi } from "vitest"

// 模拟上游任务，验证实际提交的模型、时长和素材，不触发付费生成。
const { createVideoTask, pollTask } = vi.hoisted(() => ({
  createVideoTask: vi.fn(async () => "task-1"),
  pollTask: vi.fn(async () => ["https://cdn.example.test/video.mp4"]),
}))

vi.mock("@/lib/ai/providers/registry", () => ({
  getConfiguredProvider: () => ({ gateway: () => ({ createVideoTask, pollTask }) }),
}))

import { generateVideo } from "./video"

afterEach(() => {
  vi.clearAllMocks()
  vi.unstubAllEnvs()
})

describe("视频任务提交", () => {
  it("Wan 3.0 提交 30 秒和 1080p，并保留单独的参考音频", async () => {
    vi.stubEnv("OSS_BUCKET", "")
    const audioUrls = ["https://cdn.example.test/audio.mp3"]

    await generateVideo("project", {
      prompt: "随音乐变换镜头",
      model: "wan-3.0-ref",
      durationSec: 30,
      quality: "1080p",
      audioUrls,
    })

    expect(createVideoTask).toHaveBeenCalledWith(expect.objectContaining({
      model: "wan3.0-reference-video", durationSec: 30, quality: "1080p", audioUrls,
    }))
  })

  it("旧 4K 节点使用 Seedance 2.5，保留输出档位", async () => {
    vi.stubEnv("OSS_BUCKET", "")

    await generateVideo("project", {
      prompt: "向画面中央推进",
      model: "seedance-ref",
      quality: "4k",
      imageUrls: ["https://cdn.example.test/frame.png"],
    })

    expect(createVideoTask).toHaveBeenCalledWith(expect.objectContaining({
      model: "seedance-2.5-reference-to-video", quality: "4k",
    }))
  })

  it("文生模式不发送连线素材，按 Mini 的时长上限提交", async () => {
    vi.stubEnv("OSS_BUCKET", "")

    await generateVideo("project", {
      prompt: "云层慢慢散开",
      mode: "t2v",
      durationSec: 30,
      videoUrls: ["https://cdn.example.test/reference.mp4"],
    })

    expect(createVideoTask).toHaveBeenCalledWith(expect.objectContaining({
      model: "seedance-2.0-mini-text-to-video", durationSec: 15, videoUrls: [],
    }))
  })
})
