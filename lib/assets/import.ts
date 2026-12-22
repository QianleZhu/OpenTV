import { randomUUID } from "node:crypto"
import { NextResponse } from "next/server"
import { prisma } from "@/lib/db"
import { createUploadedAsset } from "@/lib/assets/store"
import { uploadBuffer, uploadStream } from "@/lib/storage"
import { storageKeys } from "@/lib/storage/keys"

/// 上传的本地文件:MIME → {资产类型, 扩展名}。图片/视频/音频三类。
const ACCEPTED: Record<string, { kind: "image" | "video" | "audio"; ext: string }> = {
  "image/jpeg": { kind: "image", ext: "jpg" },
  "image/png": { kind: "image", ext: "png" },
  "image/webp": { kind: "image", ext: "webp" },
  "image/gif": { kind: "image", ext: "gif" },
  "video/mp4": { kind: "video", ext: "mp4" },
  "video/webm": { kind: "video", ext: "webm" },
  "video/quicktime": { kind: "video", ext: "mov" },
  "audio/mpeg": { kind: "audio", ext: "mp3" },
  "audio/wav": { kind: "audio", ext: "wav" },
  "audio/x-wav": { kind: "audio", ext: "wav" },
  "audio/mp4": { kind: "audio", ext: "m4a" },
  "audio/aac": { kind: "audio", ext: "aac" },
  "audio/ogg": { kind: "audio", ext: "ogg" },
}
const MAX_BYTES = 100 * 1024 * 1024 // 100 MB(短片段够用;更大文件后续走预签名直传)

// 登录会话和访问令牌分别鉴权后，复用素材类型检查、上传和记录创建。
export async function importAsset(request: Request, projectId: string, userId: string) {
  // 先按 content-length 粗筛,避免把超大 body 读进内存
  const contentLength = Number(request.headers.get("content-length"))
  if (Number.isFinite(contentLength) && contentLength > MAX_BYTES + 512 * 1024) {
    return NextResponse.json({ error: "文件不能超过 100 MB" }, { status: 413 })
  }

  const form = await request.formData().catch(() => null)
  const file = form?.get("file")
  if (!(file instanceof File)) return NextResponse.json({ error: "缺少文件" }, { status: 400 })

  const match = ACCEPTED[file.type]
  if (!match) {
    return NextResponse.json(
      { error: "不支持的文件类型(仅图片 jpg/png/webp/gif、视频 mp4/webm/mov、音频 mp3/wav/m4a/aac/ogg)" },
      { status: 415 },
    )
  }
  if (file.size > MAX_BYTES) return NextResponse.json({ error: "文件不能超过 100 MB" }, { status: 413 })

  // 与生成产物同池、公读(与现有资产一致;私有+签名 URL 待整体收敛时再改)
  const key = storageKeys.projectAsset(projectId, `upload/${randomUUID()}.${match.ext}`)
  // 大文件直接读取表单文件流，避免再复制整个视频。
  const options = { contentType: file.type, acl: "public-read" } as const
  const url = file.size > 5 * 1024 * 1024
    ? await uploadStream(key, file.stream(), options)
    : await uploadBuffer(key, new Uint8Array(await file.arrayBuffer()), options)

  const created = await createUploadedAsset(
    {
      projectId,
      createdById: userId,
      kind: match.kind,
      url,
      storageKey: key,
      mimeType: file.type,
      sizeBytes: file.size,
      name: file.name,
    },
    prisma,
  )

  // 返回与列表同形的资产对象,便于前端直接插入画廊
  return NextResponse.json(
    { id: created.id, kind: match.kind, url, source: "upload", createdAt: new Date().toISOString() },
    { status: 201 },
  )
}
