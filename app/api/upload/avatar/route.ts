import { NextRequest, NextResponse } from "next/server"
import { auth } from "@/lib/auth"
import { getPresignedUploadUrl, storageKeys, publicUrl } from "@/lib/storage"
import { headers } from "next/headers"

const ALLOWED_TYPES = ["image/jpeg", "image/png", "image/webp"]
const MAX_SIZE = 5 * 1024 * 1024 // 5 MB

export async function POST(req: NextRequest) {
  const session = await auth.api.getSession({ headers: await headers() })
  if (!session) return NextResponse.json({ error: "未登录" }, { status: 401 })

  const { contentType, size } = await req.json()

  if (!ALLOWED_TYPES.includes(contentType)) {
    return NextResponse.json({ error: "仅支持 JPG / PNG / WebP" }, { status: 400 })
  }
  if (size > MAX_SIZE) {
    return NextResponse.json({ error: "图片不能超过 5 MB" }, { status: 400 })
  }

  const ext = contentType.split("/")[1].replace("jpeg", "jpg")
  const key = storageKeys.avatar(session.user.id, ext)

  const uploadUrl = await getPresignedUploadUrl(key, {
    contentType,
    acl: "public-read", // 头像公开可读
    expiresIn: 300,     // 5 分钟内完成上传
  })

  return NextResponse.json({ uploadUrl, imageUrl: publicUrl(key) })
}
