import { describe, expect, it } from "vitest"
import {
  activeProvider,
  MODEL_REGISTRY,
  modelOptions,
  resolveModelId,
  videoModelOptions,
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
    expect(modelOptions("image").map((o) => o.value)).toContain("nano-banana-2")
    expect(modelOptions("video").map((o) => o.value)).toContain("seedance-i2v")
  })

  it("filters video options by sub-kind (i2v vs reference)", () => {
    const i2v = videoModelOptions("i2v").map((o) => o.value)
    expect(i2v).toContain("seedance-i2v")
    expect(i2v).not.toContain("seedance-ref")

    const ref = videoModelOptions("ref").map((o) => o.value)
    expect(ref).toContain("seedance-ref")
    expect(ref).not.toContain("seedance-i2v")
  })

  it("resolves canonical ids to provider-specific ids", () => {
    expect(resolveModelId("chat", "gpt-5.1")).toBe("gpt-5.1-chat")
    expect(resolveModelId("chat", "gpt-5.6")).toBe("gpt-5.6-sol")
    expect(resolveModelId("image", "nano-banana-2")).toBe(
      "gemini-3.1-flash-image-preview",
    )
    expect(resolveModelId("video", "seedance-i2v")).toBe(
      "seedance-2.0-image-to-video",
    )
    expect(resolveModelId("video", "seedance-ref")).toBe(
      "seedance-2.0-reference-to-video",
    )
  })

  it("falls back to the capability default for unknown or empty values", () => {
    expect(resolveModelId("chat", undefined)).toBe("gpt-5.1-chat")
    expect(resolveModelId("chat", "")).toBe("gpt-5.1-chat")
    expect(resolveModelId("chat", "no-such-model")).toBe("gpt-5.1-chat")
    expect(resolveModelId("image", null)).toBe("gpt-image-2")
  })
})
