// 模拟外部模型，检查依赖结果传递和缺失素材的展示。
import { expect, it, vi } from "vitest"

import { follow } from "./follow"
import { generateVideo } from "@/lib/script/video"
import { streamText } from "ai"

vi.mock("../store", () => ({ getOrCreateShow: async () => ({ aspect: "9:16" }) }))
vi.mock("@/lib/script/video", () => ({ generateVideo: vi.fn(async () => "output.mp4") }))
vi.mock("@/lib/ai/agent-model", () => ({ getAgentModel: vi.fn() }))
vi.mock("ai", () => ({ streamText: vi.fn(() => ({ text: "推荐第 1 张" })) }))
vi.mock("./queue", () => ({ tasks: { findMany: async () => [
  { id: "b", result: { candidates: [{ kind: "image", url: "https://example.org/b.png" }] } },
  { id: "a", result: { candidates: [{ kind: "image", url: "https://example.org/a.png" }] } },
] } }))

const base = { id: "job", projectId: "p", episodeId: "e", userId: "u", providerTaskId: null }

it("图生视频直接使用第一项结果", async () => {
  const result = await follow({ ...base, type: "video", projectId: "p", input: { ids: ["a"], prompt: "推进" } })
  expect(generateVideo).toHaveBeenCalledWith("p", expect.objectContaining({ imageUrls: ["https://example.org/a.png"] }), expect.any(Function), undefined)
  expect(result.candidates[0].url).toBe("output.mp4")
})

it("按用户顺序评选可用候选并列出缺失项", async () => {
  const result = await follow({ ...base, type: "review", input: { ids: ["a", "b", "c"], prompt: "夜晚" } })
  expect(streamText).toHaveBeenCalledTimes(1)
  expect(result.missing).toEqual(["c"])
  expect(result.candidates.map(item => item.url)).toEqual(["https://example.org/a.png", "https://example.org/b.png"])
})
