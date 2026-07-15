import { describe, expect, it } from "vitest"
import {
  activeProvider,
  resolveVoiceId,
  VOICE_REGISTRY,
  voiceOptions,
} from "./voice-registry"

describe("voice registry", () => {
  it("every entry maps to an id for the active provider", () => {
    const provider = activeProvider()
    for (const entry of VOICE_REGISTRY) {
      expect(entry.providers[provider]?.length ?? 0).toBeGreaterThan(0)
    }
  })

  it("produces dropdown options with canonical ids", () => {
    const values = voiceOptions().map((o) => o.value)
    expect(values).toContain("qingnian-male-1")
    expect(values).toContain("laozhe-male-1")
    expect(values.length).toBeGreaterThanOrEqual(4)
  })

  it("resolves canonical ids to provider-specific ids", () => {
    const provider = activeProvider()
    const first = VOICE_REGISTRY[0]
    expect(resolveVoiceId(first.id)).toBe(first.providers[provider])
  })

  it("falls back to the default voice for unknown or empty values", () => {
    const fallback = resolveVoiceId(VOICE_REGISTRY[0].id)
    expect(resolveVoiceId(undefined)).toBe(fallback)
    expect(resolveVoiceId("")).toBe(fallback)
    expect(resolveVoiceId("no-such-voice")).toBe(fallback)
  })
})
