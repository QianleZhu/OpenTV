import { randomUUID } from "node:crypto"
import sharp from "sharp"

export const MAX_AVATAR_BYTES = 5 * 1024 * 1024
export const MAX_AVATAR_PIXELS = 16_000_000
export const AVATAR_SIZE = 512

const SUPPORTED_FORMATS = new Set(["jpeg", "png", "webp"])

export class AvatarValidationError extends Error {}

export function assertAvatarSize(size: number) {
  if (!Number.isFinite(size) || size <= 0) {
    throw new AvatarValidationError("请选择有效的图片文件")
  }
  if (size > MAX_AVATAR_BYTES) {
    throw new AvatarValidationError("图片不能超过 5 MB")
  }
}

export async function processAvatar(input: Buffer) {
  assertAvatarSize(input.byteLength)

  try {
    const image = sharp(input, {
      failOn: "warning",
      limitInputPixels: MAX_AVATAR_PIXELS,
      sequentialRead: true,
    })
    const metadata = await image.metadata()
    if (!metadata.format || !SUPPORTED_FORMATS.has(metadata.format)) {
      throw new AvatarValidationError("无法识别图片，仅支持 JPG、PNG、WebP")
    }

    return await image
      .rotate()
      .resize(AVATAR_SIZE, AVATAR_SIZE, {
        fit: "cover",
        position: "centre",
      })
      .webp({ quality: 82, effort: 4 })
      .toBuffer()
  } catch (error) {
    if (error instanceof AvatarValidationError) throw error
    throw new AvatarValidationError("无法识别图片或图片尺寸过大")
  }
}

export function createAvatarKey(userId: string) {
  return `avatars/${userId}/${randomUUID()}.webp`
}

export function managedAvatarKeyFromUrl(
  value: string | null | undefined,
  userId: string,
  publicPrefix: string,
) {
  if (!value) return null

  try {
    const target = new URL(value)
    const prefix = new URL(publicPrefix)
    if (
      target.protocol !== prefix.protocol ||
      target.host !== prefix.host ||
      !target.pathname.startsWith(prefix.pathname)
    ) {
      return null
    }

    const encodedFilename = target.pathname.slice(prefix.pathname.length)
    const filename = decodeURIComponent(encodedFilename)
    if (!filename || filename.includes("/") || filename.includes("\\")) {
      return null
    }
    return `avatars/${userId}/${filename}`
  } catch {
    return null
  }
}
