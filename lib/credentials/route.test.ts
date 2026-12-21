// 模拟供应商 HTTP 和钱包数据库，验证项目生成的正常入口。

import { NextRequest } from "next/server"
import { afterEach, describe, expect, it, vi } from "vitest"
import { POST as image } from "@/app/api/projects/[projectId]/generate/image/route"
import { POST as video } from "@/app/api/projects/[projectId]/generate/video/route"
import { chargeForImage, chargeForVideo } from "@/lib/credits/store"
import { resolvePlatformCredentials } from "./platform"

vi.mock("@/lib/projects/access", () => ({
  requireProjectAccess: async () => ({ ok: true, project: { organizationId: "org-1" }, session: { user: { id: "user-1" } } }),
}))
vi.mock("./platform", () => ({
  resolvePlatformCredentials: vi.fn(),
}))
vi.mock("@/lib/credits/store", () => ({
  chargeForImage: vi.fn(),
  chargeForVideo: vi.fn(),
  refundByTaskId: vi.fn(),
}))

/// 构造画布节点使用的生成请求。
function generationRequest(kind: string, data: object) {
  return new NextRequest(`http://localhost/api/projects/project-1/generate/${kind}`, {
    method: "POST",
    body: JSON.stringify({ prompt: "落日远景", ...data }),
  })
}

const context = { params: Promise.resolve({ projectId: "project-1" }) }

afterEach(() => {
  vi.unstubAllGlobals()
  vi.unstubAllEnvs()
  vi.restoreAllMocks()
  vi.resetAllMocks()
})

describe("项目生成与站内积分", () => {
  it("先提交真实网关请求，再结算；站内结算报错仍然返回图片", async () => {
    vi.mocked(resolvePlatformCredentials).mockResolvedValue({ apiKey: "sk-image-test", baseUrl: "https://ai.test" })
    vi.stubEnv("OSS_BUCKET", "")
    vi.spyOn(console, "error").mockImplementation(() => {})
    vi.mocked(chargeForImage).mockRejectedValue(new Error("站内钱包无法结算"))
    const fetch = vi.fn(async (url: string) => {
      if (url === "https://ai.test/v1/images/generations") {
        expect(chargeForImage).not.toHaveBeenCalled()
        return Response.json({ id: "image-1" })
      }
      expect(url).toBe("https://ai.test/v1/tasks/image-1")
      return Response.json({ status: "completed", results: ["https://ai.test/image.png"] })
    })
    vi.stubGlobal("fetch", fetch)

    const result = await image(generationRequest("image", {}), context)

    expect(result.status).toBe(200)
    expect(await result.json()).toEqual({ url: "https://ai.test/image.png" })
    expect(chargeForImage).toHaveBeenCalledOnce()
    expect(chargeForImage).toHaveBeenCalledWith(expect.objectContaining({ taskId: "image-1", userId: "user-1" }))
  })

  it("供应商拒绝视频生成时保留供应商错误，并跳过站内扣费", async () => {
    vi.mocked(resolvePlatformCredentials).mockResolvedValue({ apiKey: "sk-video-test", baseUrl: "https://ai.test" })
    vi.spyOn(console, "error").mockImplementation(() => {})
    const fetch = vi.fn(async () => Response.json({ error: { message: "服务商密钥额度已用完" } }, { status: 402 }))
    vi.stubGlobal("fetch", fetch)

    const result = await video(generationRequest("video", { mode: "t2v" }), context)

    expect(await result.json()).toEqual({ error: "服务商密钥额度已用完" })
    expect(fetch).toHaveBeenCalledOnce()
    expect(fetch.mock.calls[0]).toEqual(["https://ai.test/v1/videos/generations", expect.anything()])
    expect(chargeForVideo).not.toHaveBeenCalled()
  })
})
