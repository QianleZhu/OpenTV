import { randomUUID } from "node:crypto"
import { NextRequest, NextResponse } from "next/server"
import { auth } from "@/lib/auth"
import { prisma } from "@/lib/db"
import { findAccessibleProject } from "@/lib/workflow/project-access"
import { listProjectAssets, createUploadedAsset } from "@/lib/assets/store"
import { uploadBuffer } from "@/lib/storage"
import { storageKeys } from "@/lib/storage/keys"

export const runtime = "nodejs"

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

/// 列出项目下的素材(素材库页面 / 素材节点的 assetRef 选择器)
export async function GET(
  request: NextRequest,
  { params }: { params: Promise<{ projectId: string }> },
) {
  const session = await auth.api.getSession({ headers: request.headers })
  if (!session) return NextResponse.json({ error: "未登录" }, { status: 401 })

  const { projectId } = await params
  const project = await findAccessibleProject(projectId, session.user.id)
  if (!project) {
    return NextResponse.json({ error: "项目不存在或无权访问" }, { status: 404 })
  }

  const items = await listProjectAssets(projectId, prisma)
  return NextResponse.json(
    { items: items.map((i) => ({ ...i, createdAt: i.createdAt.toISOString() })) },
    { headers: { "Cache-Control": "private, no-store" } },
  )
}

/// 上传一个本地文件到素材库(图片/视频/音频)→ 传 OSS(公读)→ 落资产记录(source=upload)。
export async function POST(
  request: NextRequest,
  { params }: { params: Promise<{ projectId: string }> },
) {
  const session = await auth.api.getSession({ headers: request.headers })
  if (!session) return NextResponse.json({ error: "未登录" }, { status: 401 })

  const { projectId } = await params
  const project = await findAccessibleProject(projectId, session.user.id)
  if (!project) return NextResponse.json({ error: "项目不存在或无权访问" }, { status: 404 })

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

  const body = new Uint8Array(await file.arrayBuffer())
  // 与生成产物同池、公读(与现有资产一致;私有+签名 URL 待整体收敛时再改)
  const key = storageKeys.projectAsset(projectId, `upload/${randomUUID()}.${match.ext}`)
  const url = await uploadBuffer(key, body, { contentType: file.type, acl: "public-read" })

  const created = await createUploadedAsset(
    {
      projectId,
      createdById: session.user.id,
      kind: match.kind,
      url,
      storageKey: key,
      mimeType: file.type,
      sizeBytes: file.size,
    },
    prisma,
  )

  // 返回与列表同形的资产对象,便于前端直接插入画廊
  return NextResponse.json(
    { id: created.id, kind: match.kind, url, source: "upload", createdAt: new Date().toISOString() },
    { status: 201 },
  )
}
