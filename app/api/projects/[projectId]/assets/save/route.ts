// POST = 从画布节点「保存到我的资产」:媒体已在 OSS,落一条 Asset 记录(幂等)。

import { NextRequest, NextResponse } from "next/server"
import { auth } from "@/lib/auth"
import { prisma } from "@/lib/db"
import { findAccessibleProject } from "@/lib/workflow/project-access"
import { saveNodeAsset } from "@/lib/assets/store"

export const runtime = "nodejs"

export async function POST(
  request: NextRequest,
  { params }: { params: Promise<{ projectId: string }> },
) {
  const session = await auth.api.getSession({ headers: request.headers })
  if (!session) return NextResponse.json({ error: "未登录" }, { status: 401 })

  const { projectId } = await params
  const project = await findAccessibleProject(projectId, session.user.id)
  if (!project) return NextResponse.json({ error: "项目不存在或无权访问" }, { status: 404 })

  const body = (await request.json().catch(() => null)) as
    | { url?: string; kind?: string; mimeType?: string; meta?: unknown }
    | null
  const url = body?.url?.trim()
  const kind = body?.kind?.trim()
  if (!url || !kind) return NextResponse.json({ error: "缺少 url / kind" }, { status: 400 })
  if (!["image", "video", "audio"].includes(kind)) {
    return NextResponse.json({ error: "kind 不合法" }, { status: 400 })
  }

  const { id } = await saveNodeAsset(
    { projectId, createdById: session.user.id, kind, url, mimeType: body?.mimeType, meta: body?.meta },
    prisma,
  )
  return NextResponse.json({ id }, { headers: { "Cache-Control": "no-store" } })
}
