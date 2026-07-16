import { afterEach, describe, expect, it, vi } from "vitest"
import { getActiveProvider, getConfiguredProvider } from "./registry"
import { evolinkAdapter } from "./evolink"

afterEach(() => {
  vi.unstubAllEnvs()
  vi.restoreAllMocks()
})

describe("provider registry", () => {
  it("resolves the evolink adapter by default (AI_PROVIDER unset/unknown)", () => {
    vi.stubEnv("AI_PROVIDER", "")
    expect(getActiveProvider()).toBe(evolinkAdapter)
    vi.stubEnv("AI_PROVIDER", "no-such-provider")
    expect(getActiveProvider()).toBe(evolinkAdapter)
  })

  it("getConfiguredProvider returns the adapter only when configured", () => {
    vi.spyOn(evolinkAdapter, "isConfigured").mockReturnValue(true)
    expect(getConfiguredProvider()).toBe(evolinkAdapter)

    vi.spyOn(evolinkAdapter, "isConfigured").mockReturnValue(false)
    expect(getConfiguredProvider()).toBeNull()
  })

  it("evolink adapter exposes both transport surfaces", () => {
    expect(evolinkAdapter.name).toBe("evolink")
    expect(typeof evolinkAdapter.gateway).toBe("function")
    expect(typeof evolinkAdapter.languageModel).toBe("function")
  })
})
