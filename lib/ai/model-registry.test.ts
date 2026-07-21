import { describe, expect, it } from "vitest"
import {
  activeProvider,
  chatModelReasoning,
  MODEL_REGISTRY,
  modelOptions,
  resolveChatModel,
  resolveModelId,
  videoModelOptions,
  videoRefSyntax,
  videoDurationRange,
} from "./model-registry"

describe("model registry", () => {
  it("every entry maps to an id for the active provider", () => {
    const provider = activeProvider()
    for (const entry of MODEL_REGISTRY) {
      expect(entry.providers[provider]?.length ?? 0).toBeGreaterThan(0)
    }
  })

  it("produces dropdown options per capability", () => {
    const chat = modelOptions("chat").map((o) => o.value)
    expect(chat).toContain("gpt-5.1")
    expect(chat).toContain("deepseek-v4-flash")
    // 暂时只保留 gpt-image-2(其余生图模型已注释)
    expect(modelOptions("image").map((o) => o.value)).toEqual(["gpt-image-2"])
    expect(modelOptions("video").map((o) => o.value)).toContain("seedance-i2v")
  })

  it("declares chat reasoning capability: DeepSeek/Claude/Gemini-pro 可选,GPT none", () => {
    expect(chatModelReasoning("deepseek-v4-pro")).toBe("optional")
    expect(chatModelReasoning("claude-opus-4-8")).toBe("optional")
    expect(chatModelReasoning("gemini-3.1-pro")).toBe("optional")
    expect(chatModelReasoning("gpt-5.1")).toBe("none")
    expect(chatModelReasoning("gemini-3.5-flash")).toBe("none")
    // 未知/空 → none(不误报开关)
    expect(chatModelReasoning("no-such")).toBe("none")
    expect(chatModelReasoning(undefined)).toBe("none")
  })

  it("resolveChatModel 解析出供应商真实 ID + 模型族(分派 SDK 用)", () => {
    expect(resolveChatModel("gpt-5.1")).toMatchObject({ providerModelId: "gpt-5.1-chat", family: "openai" })
    expect(resolveChatModel("claude-opus-4-8")).toMatchObject({ providerModelId: "claude-opus-4-8", family: "anthropic", reasoning: "optional" })
    expect(resolveChatModel("gemini-3.1-pro")).toMatchObject({ providerModelId: "gemini-3.1-pro-preview", family: "google" })
    // 未知回落默认(第一条 chat 模型)
    expect(resolveChatModel("no-such").providerModelId).toBe("gpt-5.1-chat")
  })

  it("filters video options by sub-kind (i2v vs reference)", () => {
    const i2v = videoModelOptions("i2v").map((o) => o.value)
    expect(i2v).toContain("seedance-i2v")
    expect(i2v).not.toContain("seedance-ref")

    const ref = videoModelOptions("ref").map((o) => o.value)
    expect(ref).toContain("seedance-ref")
    expect(ref).toContain("kling-o3-ref") // Kling O3 也是参考图生视频
    expect(ref).not.toContain("seedance-i2v")
  })

  it("参考图引用语法随模型:Seedance=@图片N,Kling=<<<image_N>>>,未知回落 seedance", () => {
    expect(videoRefSyntax("seedance-ref")).toBe("seedance")
    expect(videoRefSyntax("kling-o3-ref")).toBe("kling")
    expect(videoRefSyntax("no-such")).toBe("seedance")
    expect(videoRefSyntax(undefined)).toBe("seedance")
  })

  it("时长约束随模型:Seedance 4-15,Kling O3 3-10,未知回落 4-15", () => {
    expect(videoDurationRange("seedance-ref")).toEqual([4, 15])
    expect(videoDurationRange("kling-o3-ref")).toEqual([3, 10])
    expect(videoDurationRange("no-such")).toEqual([4, 15])
  })

  it("resolves canonical ids to provider-specific ids", () => {
    expect(resolveModelId("chat", "gpt-5.1")).toBe("gpt-5.1-chat")
    expect(resolveModelId("chat", "gpt-5.6")).toBe("gpt-5.6-sol")
    expect(resolveModelId("image", "gpt-image-2")).toBe("gpt-image-2")
    // 已注释的生图模型回落到默认(gpt-image-2)
    expect(resolveModelId("image", "seedream-4.5")).toBe("gpt-image-2")
    expect(resolveModelId("video", "seedance-i2v")).toBe(
      "seedance-2.0-image-to-video",
    )
    expect(resolveModelId("video", "seedance-ref")).toBe(
      "seedance-2.0-reference-to-video",
    )
    expect(resolveModelId("video", "kling-o3-ref")).toBe(
      "kling-o3-reference-to-video",
    )
  })

  it("falls back to the capability default for unknown or empty values", () => {
    expect(resolveModelId("chat", undefined)).toBe("gpt-5.1-chat")
    expect(resolveModelId("chat", "")).toBe("gpt-5.1-chat")
    expect(resolveModelId("chat", "no-such-model")).toBe("gpt-5.1-chat")
    expect(resolveModelId("image", null)).toBe("gpt-image-2")
  })
})
