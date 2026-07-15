import { NextRequest, NextResponse } from "next/server"
import { auth } from "@/lib/auth"
import { prisma } from "@/lib/db"
import { findAccessibleProject } from "@/lib/workflow/project-access"
import { listProjectAssets } from "@/lib/assets/store"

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
