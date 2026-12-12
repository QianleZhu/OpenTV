import { describe, expect, it } from "vitest"
import {
  MODEL_REGISTRY,
  activeProvider,
  canonicalFromProviderId,
  chatModelReasoning,
  chatModelVision,
  chatModelWebSearch,
  imageResolutions,
  modelOptions,
  resolveCanonicalModel,
  resolveChatModel,
  resolveImageResolution,
  resolveImageSelection,
  resolveModelId,
  resolveVideoAspectRatio,
  resolveVideoProviderId,
  resolveVideoQuality,
  resolveVideoSelection,
  videoDurationRange,
  videoInputModelOptions,
  videoModelOptions,
  videoNeedsReference,
  videoReferenceLimits,
} from "./model-registry"

describe("模型注册表", () => {
  it("启用的模型都有独立的 Evolink 路由和下拉选项", () => {
    for (const model of MODEL_REGISTRY) {
      const providerId = model.providers[activeProvider()]!
      expect(providerId).toBeTruthy()
      expect(canonicalFromProviderId(model.capability, providerId)).toBe(model.id)
    }
    expect(modelOptions("chat")[0]?.value).toBe("doubao-seed-2-1-lite")
    expect(modelOptions("chat").every(({ value }) => !value.startsWith("claude"))).toBe(true)
    expect(modelOptions("image").map(({ value }) => value)).toEqual(["seedream-5.0-flash", "nano-banana-3"])
    expect(videoModelOptions("i2v")).toEqual([])
    expect(videoModelOptions("ref").map(({ value }) => value)).toEqual([
      "seedance-2.0-mini-ref", "wan-3.0-ref", "seedance-2.5-ref",
    ])
  })

  it("将旧画布和节目中的已选模型映射到对应新模型", () => {
    expect(resolveModelId("chat", "gpt-5.6")).toBe("doubao-seed-2-1-lite")
    expect(resolveChatModel("claude-opus-5")).toMatchObject({ providerModelId: "glm-5.3-flash", family: "openai" })
    expect(resolveChatModel("claude-sonnet-5").providerModelId).toBe("glm-5.3-flash")
    expect(resolveChatModel("deepseek-v4-flash").providerModelId).toBe("deepseek-v4.1-flash")
    expect(resolveChatModel("gemini-3.1-pro")).toMatchObject({ providerModelId: "gemini-3.8-flash", family: "google" })
    expect(resolveModelId("image", "gpt-image-2")).toBe("doubao-seedream-5.0-flash")
    expect(resolveModelId("image", "nano-banana-pro")).toBe("gemini-nano-banana-3")
    expect(resolveModelId("video", "seedance-ref")).toBe("seedance-2.0-mini-reference-to-video")
    expect(resolveModelId("video", "kling-o3-ref")).toBe("wan3.0-reference-video")
    expect(resolveModelId("video", "minimax-h3-ref")).toBe("wan3.0-reference-video")
    expect(resolveCanonicalModel("chat", "未知模型")).toBe("doubao-seed-2-1-lite")
    expect(resolveModelId("image", null)).toBe("doubao-seedream-5.0-flash")
  })

  it("区分图片输入、视频拆解和联网搜索能力", () => {
    expect(chatModelReasoning("deepseek-v4.1-flash")).toBe("optional")
    expect(chatModelVision("deepseek-v4.1-flash")).toBe(true)
    expect(chatModelReasoning("glm-5.3-flash")).toBe("none")
    expect(chatModelReasoning(undefined)).toBe("none")
    expect(videoInputModelOptions().map(({ value }) => value)).toEqual(["gemini-3.8-flash"])
    expect(modelOptions("chat").filter(({ value }) => chatModelWebSearch(value)).map(({ value }) => value))
      .toEqual(["gemini-3.5-flash-lite", "gemini-3.8-flash"])
  })

  it("旧节点的高清需求保留到支持该分辨率的路由", () => {
    expect(resolveVideoSelection("seedance-ref", "1080p")).toBe("wan-3.0-ref")
    expect(resolveVideoSelection("kling-o3-ref", "4k")).toBe("seedance-2.5-ref")
    expect(resolveVideoQuality("wan-3.0-ref", "2k")).toBe("1080p")
    expect(resolveVideoQuality("seedance-2.0-mini-ref", "4k")).toBe("720p")
    expect(resolveVideoAspectRatio("wan-3.0-ref", "21:9")).toBe("16:9")
    expect(resolveImageSelection("gpt-image-2", "4K")).toBe("nano-banana-3")
    expect(resolveImageResolution("seedream-5.0-flash", "4K")).toBe("2K")
    expect(imageResolutions("nano-banana-3")).toContain("8K")
  })

  it("按路由声明视频时长、参考素材和文生视频计费映射", () => {
    expect(videoDurationRange("seedance-2.0-mini-ref")).toEqual([4, 15])
    expect(videoDurationRange("wan-3.0-ref")).toEqual([2, 30])
    expect(videoDurationRange("seedance-2.5-ref")).toEqual([4, 30])
    expect(videoReferenceLimits("seedance-2.0-mini-ref")).toEqual({ images: 9, videos: 3, audio: 3, audioOnly: false })
    expect(videoReferenceLimits("wan-3.0-ref")).toEqual({ images: 10, videos: 5, audio: 5, audioOnly: true })
    expect(videoNeedsReference("wan-3.0-ref")).toBe(true)
    const providerId = resolveVideoProviderId("wan-3.0-ref", "t2v")
    expect(providerId).toBe("wan3.0-text-to-video")
    expect(canonicalFromProviderId("video", providerId)).toBe("wan-3.0-ref")
  })
})
