import sharp from "sharp"
import { describe, expect, it } from "vitest"
import {
  MAX_AVATAR_BYTES,
  assertAvatarSize,
  createAvatarKey,
  managedAvatarKeyFromUrl,
  processAvatar,
} from "./avatar"

describe("processAvatar", () => {
  it("normalizes images to a metadata-free square WebP", async () => {
    const source = await sharp({
      create: {
        width: 800,
        height: 400,
        channels: 4,
        background: { r: 219, g: 70, b: 28, alpha: 1 },
      },
    })
      .png()
      .withMetadata({ orientation: 6 })
      .toBuffer()

    const output = await processAvatar(source)
    const metadata = await sharp(output).metadata()

    expect(metadata.format).toBe("webp")
    expect(metadata.width).toBe(512)
    expect(metadata.height).toBe(512)
    expect(metadata.exif).toBeUndefined()
    expect(metadata.icc).toBeUndefined()
  })

  it("rejects data that is not a supported image", async () => {
    await expect(processAvatar(Buffer.from("not an image"))).rejects.toThrow(
      "无法识别",
    )
  })
})

describe("avatar upload limits", () => {
  it("rejects files above five megabytes", () => {
    expect(() => assertAvatarSize(MAX_AVATAR_BYTES + 1)).toThrow("5 MB")
  })

  it("accepts a non-empty file within the limit", () => {
    expect(() => assertAvatarSize(1024)).not.toThrow()
  })
})

describe("avatar object keys", () => {
  it("creates unique, versioned WebP keys", () => {
    const first = createAvatarKey("user-1")
    const second = createAvatarKey("user-1")

    expect(first).toMatch(/^avatars\/user-1\/[a-f0-9-]+\.webp$/)
    expect(second).not.toBe(first)
  })

  it("extracts only an object below the same user's managed prefix", () => {
    const prefix = "https://cdn.example/avatars/user-1/"
    expect(
      managedAvatarKeyFromUrl(`${prefix}version.webp`, "user-1", prefix),
    ).toBe("avatars/user-1/version.webp")
    expect(
      managedAvatarKeyFromUrl(
        "https://cdn.example/avatars/user-2/version.webp",
        "user-1",
        prefix,
      ),
    ).toBeNull()
    expect(
      managedAvatarKeyFromUrl(
        "https://evil.example/avatars/user-1/version.webp",
        "user-1",
        prefix,
      ),
    ).toBeNull()
  })
})
