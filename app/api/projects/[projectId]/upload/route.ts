// 画布通用媒体上传:图片 / 视频 / 音频 → OSS 公读,返回 { url, mediaType, filename, kind }。
// 前端据 kind 建对应的画布节点(image / video / audio)。

import { randomUUID } from "node:crypto"
import { NextRequest, NextResponse } from "next/server"
import { jsonError } from "@/lib/http"
import { requireProjectAccess } from "@/lib/projects/access"
import { uploadBuffer, uploadStream } from "@/lib/storage"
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

export async function POST(
  request: NextRequest,
  { params }: { params: Promise<{ projectId: string }> },
) {
  const { projectId } = await params
  const gate = await requireProjectAccess(request, projectId)
  if (!gate.ok) return gate.response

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

  const key = storageKeys.projectAsset(projectId, `canvas/${randomUUID()}.${ext}`)
  // 大文件直接读取表单文件流，避免再复制整个视频。
  const options = { contentType: file.type, acl: "public-read" } as const
  const url = file.size > 5 * 1024 * 1024
    ? await uploadStream(key, file.stream(), options)
    : await uploadBuffer(key, new Uint8Array(await file.arrayBuffer()), options)

  return NextResponse.json(
    { url, mediaType: file.type, filename: file.name || `${kind}.${ext}`, kind },
    { status: 201 },
  )
}
