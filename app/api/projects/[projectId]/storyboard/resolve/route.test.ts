import { expect, it, vi } from "vitest"
import { POST } from "./route"

const io = vi.hoisted(() => ({
  getStoryboard: vi.fn(), patchShot: vi.fn(), getTask: vi.fn(), persistVideo: vi.fn(),
}))
vi.mock("@/lib/credentials/route", () => ({ withProjectAi: (handler: unknown) => handler }))
vi.mock("@/lib/ai/providers/registry", () => ({ getConfiguredProvider: () => ({ gateway: () => io }) }))
vi.mock("@/lib/script/store", () => io)
vi.mock("@/lib/script/video", () => io)
vi.mock("@/lib/credits/store", () => ({ refundByTaskId: vi.fn() }))
vi.mock("@/lib/script/asset-image", () => ({ persistToOss: vi.fn() }))

// 旧视频仍在展示时，对账要依据任务编号决定是否转存。
it("重生成完成后保留任务归属并替换旧视频", async () => {
  const shot = { id: "1", videoTaskId: "new", videoGeneratingAt: new Date(0).toISOString(), videoUrl: "old" }
  io.getStoryboard.mockResolvedValue({ shots: [shot] })
  io.getTask.mockResolvedValue({ status: "completed", results: ["raw"] })
  io.persistVideo.mockResolvedValue("saved")
  const request = new Request("http://localhost/", { method: "POST", body: JSON.stringify({ nodeId: "n", id: "1", kind: "video" }) })
  const resolve = POST as unknown as (req: Request, context: { projectId: string }) => Promise<Response>
  expect(await (await resolve(request, { projectId: "p" })).json()).toEqual({ status: "done", url: "saved" })
  expect(io.patchShot).toHaveBeenCalledWith("p", "n", "1", expect.objectContaining({ videoUrl: "saved" }),
    expect.objectContaining({ videoTaskId: "new" }))
})
