// 模拟存储和生成服务，验证选中片段的实际轨道决定音频模型。
import { NextRequest } from "next/server"
import { expect, it, vi } from "vitest"
import { POST } from "./route"
import { synthesizeMusic, synthesizeVoice } from "@/lib/workflow/speech"

vi.mock("@/lib/workflow/tasks/queue", () => ({
  // 用内存派发连接路由与实际候选处理器。
  submit: async (_scope: unknown, _lane: string, input: import("@/lib/workflow/tasks/candidate").CandidateInput) =>
    (await (await import("@/lib/workflow/tasks/candidate")).generateCandidate("project", input)).candidates,
}))
vi.mock("@/lib/credentials/route", () => ({
  withProjectAi: (handler: (request: NextRequest, args: { projectId: string; session: { user: { id: string } } }) => Promise<Response>) =>
    (request: NextRequest) => handler(request, { projectId: "project", session: { user: { id: "user" } } }),
}))
vi.mock("@/lib/prompts/store", () => ({}))
vi.mock("@/lib/workflow/image", () => ({}))
vi.mock("@/lib/workflow/store", () => ({ getOrCreateShow: async () => ({ narrationVoice: "pangbai-male-1" }) }))
vi.mock("@/lib/workflow/edit-store", () => ({
  readEdit: async () => ({ doc: { tracks: [
    { kind: "music", clips: [{ id: "bg", kind: "audio", startFrame: 30, durationInFrames: 600 }] },
    { kind: "voice", clips: [] },
    { kind: "subtitle", clips: [{ id: "line", kind: "subtitle", text: "这是原文", startFrame: 90, durationInFrames: 45 }] },
  ] } }),
}))
vi.mock("@/lib/workflow/speech", () => ({
  synthesizeMusic: vi.fn(async () => [{ audioUrl: "one", durationSec: 19 }, { audioUrl: "two", durationSec: 22 }]),
  synthesizeVoice: vi.fn(async () => ({ audioUrl: "voice", durationSec: 2 })),
}))

// 使用实际路由格式提交剪辑候选请求。
async function generate(body: object) {
  return POST(new NextRequest("http://localhost/api/projects/project/episodes/episode/edit/candidate", {
    method: "POST", body: JSON.stringify(body),
  }), { params: Promise.resolve({ projectId: "project" }) })
}

it("配乐替换按目标时长生成并保留两个版本的实际帧数", async () => {
  const response = await generate({ clipId: "bg", audioTrack: "voice", prompt: "钢琴" })
  expect(synthesizeMusic).toHaveBeenCalledWith("project", "钢琴", 20)
  expect(await response.json()).toMatchObject([{ audioTrack: "music", sourceFrames: 570 }, { sourceFrames: 660 }])
})

it("空人声轨沿用节目音色", async () => {
  const response = await generate({ audioTrack: "voice", prompt: "你好" })
  expect(synthesizeVoice).toHaveBeenCalledWith("project", "你好", "pangbai-male-1")
  expect(await response.json()).toMatchObject([{ audioTrack: "voice", sourceFrames: 60 }])
})

it("目标已删除时不再提交任务", async () => {
  expect((await generate({ clipId: "missing", prompt: "钢琴" })).status).toBe(404)
})

it("配字幕只朗读已保存原文，时长采用人声实测值", async () => {
  const response = await generate({ clipId: "line", prompt: "请根据字幕配音" })
  expect(synthesizeVoice).toHaveBeenCalledWith("project", "这是原文", "pangbai-male-1")
  expect(await response.json()).toMatchObject([{ clipId: "line", sourceFrames: 60, subtitleText: "这是原文" }])
})
