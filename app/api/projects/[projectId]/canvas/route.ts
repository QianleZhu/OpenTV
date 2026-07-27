// 画布持久化端点(项目 1:1)。PUT 保存整张图(节点 / 连线 / 视口)到 Canvas.graph。
// 读取走 server page(app/canvas/[projectId]) 直接查库,故这里只需 PUT。

import { NextRequest, NextResponse } from "next/server"
import { auth } from "@/lib/auth"
import { prisma } from "@/lib/db"
import { findAccessibleProject } from "@/lib/workflow/project-access"

export async function PUT(
  request: NextRequest,
  { params }: { params: Promise<{ projectId: string }> },
) {
  const session = await auth.api.getSession({ headers: request.headers })
  if (!session) return NextResponse.json({ error: "未登录" }, { status: 401 })

  const { projectId } = await params
  const project = await findAccessibleProject(projectId, session.user.id)
  if (!project) return NextResponse.json({ error: "项目不存在或无权访问" }, { status: 404 })

  const body = (await request.json().catch(() => null)) as
    | { graph?: unknown; baseVersion?: string | null }
    | null
  const graph = body?.graph
  if (!graph || typeof graph !== "object") {
    return NextResponse.json({ error: "graph 不合法" }, { status: 400 })
  }

  // 乐观锁:客户端带上「它加载时的版本(updatedAt)」;库里已被别处更新则拒绝,
  // 防止旧页签把后台迁移/其它页签的修改整张盖掉。老客户端不带 baseVersion 时放行(兼容)。
  const existing = await prisma.canvas.findUnique({ where: { projectId }, select: { updatedAt: true } })
  if (existing && body?.baseVersion != null && existing.updatedAt.toISOString() !== body.baseVersion) {
    return NextResponse.json(
      { error: "画布已在其它地方被修改", version: existing.updatedAt.toISOString() },
      { status: 409 },
    )
  }

  const saved = await prisma.canvas.upsert({
    where: { projectId },
    update: { graph },
    create: { projectId, graph },
  })
  return NextResponse.json({ ok: true, version: saved.updatedAt.toISOString() })
}
