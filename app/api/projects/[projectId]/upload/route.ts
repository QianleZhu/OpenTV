// 画布通用媒体上传:图片 / 视频 / 音频 → OSS 公读,返回 { url, mediaType, filename, kind }。
// 前端据 kind 建对应的画布节点(image / video / audio)。

import { randomUUID } from "node:crypto"
import { NextRequest, NextResponse } from "next/server"
import { auth } from "@/lib/auth"
import { findAccessibleProject } from "@/lib/workflow/project-access"
import { uploadBuffer } from "@/lib/storage"
import { storageKeys } from "@/lib/storage/keys"

export const runtime = "nodejs"

const MAX_BYTES = 100 * 1024 * 1024 // 100MB(容纳视频)
const EXT_BY_TYPE: Record<string, string> = {
  "image/jpeg": "jpg",
  "image/png": "png",
  "image/webp": "webp",
  "image/gif": "gif",
  "video/mp4": "mp4",
  "video/webm": "webm",
  "video/quicktime": "mov",
  "audio/mpeg": "mp3",
  "audio/wav": "wav",
  "audio/x-wav": "wav",
  "audio/mp4": "m4a",
  "audio/x-m4a": "m4a",
  "audio/ogg": "ogg",
}

function kindOf(type: string): "image" | "video" | "audio" | null {
  if (type.startsWith("image/")) return "image"
  if (type.startsWith("video/")) return "video"
  if (type.startsWith("audio/")) return "audio"
  return null
}

function jsonError(error: string, status: number) {
  return NextResponse.json({ error }, { status })
}

export async function POST(
  request: NextRequest,
  { params }: { params: Promise<{ projectId: string }> },
) {
  const session = await auth.api.getSession({ headers: request.headers })
  if (!session) return jsonError("未登录", 401)

  const { projectId } = await params
  const project = await findAccessibleProject(projectId, session.user.id)
  if (!project) return jsonError("项目不存在或无权访问", 404)

  const contentLength = Number(request.headers.get("content-length"))
  if (Number.isFinite(contentLength) && contentLength > MAX_BYTES + 256 * 1024) {
    return jsonError("文件不能超过 100 MB", 413)
  }

  const form = await request.formData().catch(() => null)
  const file = form?.get("file")
  if (!(file instanceof File)) return jsonError("缺少文件", 400)
  const ext = EXT_BY_TYPE[file.type]
  const kind = kindOf(file.type)
  if (!ext || !kind) return jsonError("不支持的文件类型(仅图片 / 视频 / 音频)", 415)
  if (file.size > MAX_BYTES) return jsonError("文件不能超过 100 MB", 413)

  const body = new Uint8Array(await file.arrayBuffer())
  const key = storageKeys.projectAsset(projectId, `canvas/${randomUUID()}.${ext}`)
  const url = await uploadBuffer(key, body, { contentType: file.type, acl: "public-read" })

  return NextResponse.json(
    { url, mediaType: file.type, filename: file.name || `${kind}.${ext}`, kind },
    { status: 201 },
  )
}
