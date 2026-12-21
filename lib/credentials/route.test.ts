// 模拟供应商 HTTP，验证项目 AI 路由解析平台密钥并透传网关结果与错误。

import { NextRequest } from "next/server"
import { afterEach, describe, expect, it, vi } from "vitest"
import { POST as image } from "@/app/api/projects/[projectId]/generate/image/route"
import { POST as video } from "@/app/api/projects/[projectId]/generate/video/route"
import { resolvePlatformCredentials } from "./platform"

vi.mock("@/lib/projects/access", () => ({
  requireProjectAccess: async () => ({ ok: true, project: { organizationId: "org-1" }, session: { user: { id: "user-1" } } }),
}))
vi.mock("./platform", () => ({
  resolvePlatformCredentials: vi.fn(),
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

describe("项目 AI 网关路由", () => {
  it("使用平台密钥提交图片生成并返回生成结果", async () => {
    vi.mocked(resolvePlatformCredentials).mockResolvedValue({ apiKey: "sk-image-test", baseUrl: "https://ai.test" })
    vi.stubEnv("OSS_BUCKET", "")
    const fetch = vi.fn(async (url: string) => {
      if (url === "https://ai.test/v1/images/generations") {
        return Response.json({ id: "image-1" })
      }
      expect(url).toBe("https://ai.test/v1/tasks/image-1")
      return Response.json({ status: "completed", results: ["https://ai.test/image.png"] })
    })
    vi.stubGlobal("fetch", fetch)

    const result = await image(generationRequest("image", {}), context)

    expect(result.status).toBe(200)
    expect(await result.json()).toEqual({ url: "https://ai.test/image.png" })
  })

  it("供应商拒绝视频生成时原样透传供应商错误信息", async () => {
    vi.mocked(resolvePlatformCredentials).mockResolvedValue({ apiKey: "sk-video-test", baseUrl: "https://ai.test" })
    vi.spyOn(console, "error").mockImplementation(() => {})
    const fetch = vi.fn(async () => Response.json({ error: { message: "服务商密钥额度已用完" } }, { status: 402 }))
    vi.stubGlobal("fetch", fetch)

    const result = await video(generationRequest("video", { mode: "t2v" }), context)

    expect(await result.json()).toEqual({ error: "服务商密钥额度已用完" })
    expect(fetch).toHaveBeenCalledOnce()
    expect(fetch.mock.calls[0]).toEqual(["https://ai.test/v1/videos/generations", expect.anything()])
  })
})
