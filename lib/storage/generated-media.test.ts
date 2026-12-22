import { afterEach, beforeEach, describe, expect, it, vi } from "vitest"
import { generateAssetImage } from "@/lib/script/asset-image"
import { persistVideo } from "@/lib/script/video"
import { generateSceneImage } from "@/lib/workflow/image"

// 只模拟外部 I/O，覆盖供应商任务已完成后 OSS 拒绝公共 ACL 的分支。
const { createImageTask, pollTask, uploadBuffer } = vi.hoisted(() => ({
  createImageTask: vi.fn(async () => "image-task"),
  pollTask: vi.fn(async () => ["https://provider.example.test/result"]),
  uploadBuffer: vi.fn(),
}))

vi.mock("@/lib/ai/providers/registry", () => ({
  getConfiguredProvider: () => ({ gateway: () => ({ createImageTask, pollTask }) }),
}))
vi.mock("@/lib/storage/upload", () => ({ uploadBuffer, uploadStream: uploadBuffer }))

const providerUrl = "https://provider.example.test/result"

beforeEach(() => {
  vi.stubEnv("OSS_BUCKET", "test-bucket")
  vi.stubGlobal("fetch", vi.fn(async () => new Response(new Uint8Array([1]), {
    headers: { "content-type": "image/png" },
  })))
  vi.spyOn(console, "warn").mockImplementation(() => {})
})

afterEach(() => {
  vi.clearAllMocks()
  vi.unstubAllEnvs()
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
})

describe("生成媒体转存", () => {
  it.each([
    ["画布生图", () => generateAssetImage("project", { prompt: "测试图片" })],
    ["工作流生图", () => generateSceneImage("project", { prompt: "测试插画", aspect: "9:16" })],
  ] as const)("%s 在 OSS 拒绝 ACL 时返回已生成图片，且只提交一个任务", async (_label, generate) => {
    uploadBuffer.mockRejectedValueOnce(new Error("Put public object acl is not allowed"))

    await expect(generate()).resolves.toBe(providerUrl)
    expect(createImageTask).toHaveBeenCalledTimes(1)
    expect(uploadBuffer).toHaveBeenCalledTimes(1)
  })

  it("OSS 写入成功后返回持久地址", async () => {
    const storedUrl = "https://storage.example.test/image.png"
    uploadBuffer.mockResolvedValueOnce(storedUrl)

    await expect(generateAssetImage("project", { prompt: "测试图片" })).resolves.toBe(storedUrl)
  })

  it("视频转存遭到相同的异步拒绝时也返回供应商链接", async () => {
    uploadBuffer.mockRejectedValueOnce(new Error("Put public object acl is not allowed"))

    await expect(persistVideo("project", providerUrl)).resolves.toBe(providerUrl)
  })
})
