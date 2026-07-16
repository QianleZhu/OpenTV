// 聊天附件上传:图片 → OSS 公读,返回 {url, mediaType, filename}。
// 前端把它作为 UIMessage 的 file part 发给 Agent(视觉输入:参考图/画风/截图)。
// v1 仅图片;文档类附件(pdf/txt)留知识库切片。

import { randomUUID } from "node:crypto"
import { NextRequest, NextResponse } from "next/server"
import { auth } from "@/lib/auth"
import { findAccessibleProject } from "@/lib/workflow/project-access"
import { uploadBuffer } from "@/lib/storage"
import { storageKeys } from "@/lib/storage/keys"

export const runtime = "nodejs"

const MAX_BYTES = 10 * 1024 * 1024
const EXT_BY_TYPE: Record<string, string> = {
  "image/jpeg": "jpg",
  "image/png": "png",
  "image/webp": "webp",
  "image/gif": "gif",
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
    return jsonError("附件不能超过 10 MB", 413)
  }

  const form = await request.formData().catch(() => null)
  const file = form?.get("file")
  if (!(file instanceof File)) return jsonError("缺少文件", 400)
  const ext = EXT_BY_TYPE[file.type]
  if (!ext) return jsonError("目前只支持图片附件(jpg/png/webp/gif)", 415)
  if (file.size > MAX_BYTES) return jsonError("附件不能超过 10 MB", 413)

  const body = new Uint8Array(await file.arrayBuffer())
  // 聊天附件与生成产物同池(projects/{id}/assets/chat/...),公读供模型与历史回放访问
  const key = storageKeys.projectAsset(projectId, `chat/${randomUUID()}.${ext}`)
  const url = await uploadBuffer(key, body, { contentType: file.type, acl: "public-read" })

  return NextResponse.json(
    { url, mediaType: file.type, filename: file.name || `image.${ext}` },
    { status: 201 },
  )
}
