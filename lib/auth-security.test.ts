import { describe, expect, it } from "vitest"
import {
  bioSchema,
  displayNameSchema,
  isUrlWithinPrefix,
  safeRedirectTarget,
} from "./auth-security"

describe("safeRedirectTarget", () => {
  it("keeps a local application path", () => {
    expect(safeRedirectTarget("/projects/1?tab=chat#latest")).toBe(
      "/projects/1?tab=chat#latest",
    )
  })

  it.each([
    "javascript:alert(1)",
    "https://evil.example/path",
    "//evil.example/path",
    "/\\evil.example/path",
    "/path\nnext",
  ])("rejects an unsafe redirect: %s", (value) => {
    expect(safeRedirectTarget(value)).toBe("/workspace")
  })
})

describe("profile field validation", () => {
  it("trims and validates display names", () => {
    expect(displayNameSchema.parse("  Alice  ")).toBe("Alice")
    expect(() => displayNameSchema.parse("x".repeat(51))).toThrow()
  })

  it("trims and limits bios", () => {
    expect(bioSchema.parse("  hello  ")).toBe("hello")
    expect(() => bioSchema.parse("x".repeat(301))).toThrow()
  })
})

describe("isUrlWithinPrefix", () => {
  const prefix = "https://cdn.test/avatars/u1/"

  it("accepts an object below the exact managed prefix", () => {
    expect(isUrlWithinPrefix(`${prefix}avatar-1.webp`, prefix)).toBe(true)
  })

  it.each([
    "https://evil.test/avatars/u1/avatar.webp",
    "https://cdn.test/avatars/u10/avatar.webp",
    "https://cdn.test/avatars/u1/../u2/avatar.webp",
  ])("rejects an unmanaged object URL: %s", (value) => {
    expect(isUrlWithinPrefix(value, prefix)).toBe(false)
  })
})
