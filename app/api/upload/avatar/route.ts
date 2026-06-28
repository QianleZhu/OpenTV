import { NextRequest, NextResponse } from "next/server"
import {
  AvatarValidationError,
  MAX_AVATAR_BYTES,
  assertAvatarSize,
  createAvatarKey,
  managedAvatarKeyFromUrl,
  processAvatar,
} from "@/lib/avatar"
import { auth } from "@/lib/auth"
import { redisSecondaryStorage } from "@/lib/redis"
import { deleteFile, uploadBuffer } from "@/lib/storage"
import { publicUrl } from "@/lib/storage/url"

export const runtime = "nodejs"

const MAX_MULTIPART_BYTES = MAX_AVATAR_BYTES + 256 * 1024
const ALLOWED_DECLARED_TYPES = new Set([
  "image/jpeg",
  "image/png",
  "image/webp",
])

function jsonError(error: string, status: number) {
  return NextResponse.json({ error }, { status })
}

export async function POST(request: NextRequest) {
  const session = await auth.api.getSession({ headers: request.headers })
  if (!session) return jsonError("未登录", 401)

  const contentLength = Number(request.headers.get("content-length"))
  if (!Number.isFinite(contentLength) || contentLength <= 0) {
    return jsonError("请求缺少有效的文件长度", 411)
  }
  if (contentLength > MAX_MULTIPART_BYTES) {
    return jsonError("图片不能超过 5 MB", 413)
  }

  const uploadCount = await redisSecondaryStorage.increment(
    `avatar-upload:${session.user.id}`,
    60,
  )
  if (uploadCount > 10) {
    return jsonError("头像上传过于频繁，请稍后再试", 429)
  }

  try {
    const formData = await request.formData()
    const file = formData.get("avatar")
    if (!(file instanceof File)) return jsonError("请选择头像文件", 400)
    assertAvatarSize(file.size)
    if (file.type && !ALLOWED_DECLARED_TYPES.has(file.type)) {
      return jsonError("仅支持 JPG、PNG、WebP", 400)
    }

    const normalized = await processAvatar(
      Buffer.from(await file.arrayBuffer()),
    )
    const key = createAvatarKey(session.user.id)
    const imageUrl = await uploadBuffer(key, normalized, {
      contentType: "image/webp",
      acl: "public-read",
      metadata: { owner: session.user.id },
    })

    let updateHeaders: Headers
    try {
      const updateResult = await auth.api.updateUser({
        body: { image: imageUrl },
        headers: request.headers,
        returnHeaders: true,
      })
      updateHeaders = updateResult.headers
    } catch (error) {
      await deleteFile(key).catch(() => undefined)
      throw error
    }

    const oldKey = managedAvatarKeyFromUrl(
      session.user.image,
      session.user.id,
      publicUrl(`avatars/${session.user.id}/`),
    )
    if (oldKey && oldKey !== key) {
      await deleteFile(oldKey).catch((error) => {
        console.error("[avatar] 清理旧头像失败", error)
      })
    }

    return NextResponse.json(
      { imageUrl },
      { headers: updateHeaders },
    )
  } catch (error) {
    if (error instanceof AvatarValidationError) {
      return jsonError(error.message, 400)
    }
    console.error("[avatar] 上传失败", error)
    return jsonError("头像上传失败，请稍后重试", 500)
  }
}
