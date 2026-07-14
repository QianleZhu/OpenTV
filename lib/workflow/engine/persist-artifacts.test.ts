import { describe, expect, it, vi } from "vitest"
import {
  persistOutputArtifacts,
  type ArtifactDeps,
} from "./persist-artifacts"

const meta = { projectId: "p1", runId: "r1", nodeId: "image" }

function deps(over: Partial<ArtifactDeps> = {}): ArtifactDeps {
  return {
    fetchImpl: vi.fn(async () => ({
      ok: true,
      status: 200,
      headers: { get: (k: string) => (k === "content-type" ? "image/png" : null) },
      arrayBuffer: async () => new ArrayBuffer(8),
    })),
    upload: vi.fn(async (params: { key: string }) => `https://oss.test/${params.key}`),
    ...over,
  }
}

describe("persistOutputArtifacts", () => {
  it("downloads remote urls and replaces them with OSS urls", async () => {
    const d = deps()
    const outputs = {
      image: { url: "https://tmp.evolink.ai/abc", size: "9:16" },
    }

    const persisted = await persistOutputArtifacts(outputs, meta, d, new Set(["image"]))

    const image = persisted.image as { url: string; sourceUrl: string; size: string }
    expect(image.url).toMatch(/^https:\/\/oss\.test\/projects\/p1\/assets\/runs\/r1\/image\/image-/)
    expect(image.url).toMatch(/\.png$/) // 扩展名来自 content-type
    expect(image.sourceUrl).toBe("https://tmp.evolink.ai/abc")
    expect(image.size).toBe("9:16") // 其余字段保留
  })

  it("leaves local paths, stub urls and plain values untouched", async () => {
    const d = deps()
    const outputs = {
      text: "一段文案",
      image: { url: "/project-covers/deep-sea.png" },
      video: { url: "stub://video/main.mp4" },
    }

    const persisted = await persistOutputArtifacts(
      outputs,
      meta,
      d,
      new Set(["image", "video"]),
    )

    expect(persisted).toEqual(outputs)
    expect(d.fetchImpl).not.toHaveBeenCalled()
  })

  it("skips non-media ports even when they carry a remote url field", async () => {
    // Interface/Agent 的结构化输出可能恰好有个叫 url 的普通字段——不能被当媒体误抓
    const d = deps()
    const outputs = { data: { url: "https://api.example.com/article/42", title: "标题" } }

    const persisted = await persistOutputArtifacts(outputs, meta, d, new Set())

    expect(persisted).toEqual(outputs) // 原样保留,不注入 sourceUrl/storageKey
    expect(d.fetchImpl).not.toHaveBeenCalled()
  })

  it("keeps the original url when download or upload fails", async () => {
    const d = deps({
      fetchImpl: vi.fn(async () => {
        throw new Error("network down")
      }),
    })
    const outputs = { image: { url: "https://tmp.evolink.ai/abc" } }

    const persisted = await persistOutputArtifacts(outputs, meta, d, new Set(["image"]))

    expect((persisted.image as { url: string }).url).toBe("https://tmp.evolink.ai/abc")
  })

  it("derives extension from the url when content-type is missing", async () => {
    const d = deps({
      fetchImpl: vi.fn(async () => ({
        ok: true,
        status: 200,
        headers: { get: () => null },
        arrayBuffer: async () => new ArrayBuffer(4),
      })),
    })
    const outputs = { video: { url: "https://tmp.evolink.ai/clip.mp4?sig=x" } }

    const persisted = await persistOutputArtifacts(outputs, meta, d, new Set(["video"]))

    expect((persisted.video as { url: string }).url).toMatch(/\.mp4$/)
  })

  it("persists multiple artifact ports independently", async () => {
    const d = deps()
    const outputs = {
      video: { url: "https://tmp.evolink.ai/v1" },
      cover: { url: "https://tmp.evolink.ai/c1" },
    }

    const persisted = await persistOutputArtifacts(
      outputs,
      meta,
      d,
      new Set(["video", "cover"]),
    )

    expect((persisted.video as { url: string }).url).toContain("/video-")
    expect((persisted.cover as { url: string }).url).toContain("/cover-")
    expect(d.upload).toHaveBeenCalledTimes(2)
  })
})
