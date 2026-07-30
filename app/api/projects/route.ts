// POST = 新建项目。只要一个 kind:画布 or 工作流;名字用默认值(进去再改),没有封面/状态/简介。

import { NextRequest, NextResponse } from "next/server"
import { auth } from "@/lib/auth"
import { prisma } from "@/lib/db"
import { resolveActiveOrganization } from "@/lib/active-org"
import { jsonError } from "@/lib/http"
import { createProjectSchema, defaultProjectName } from "@/lib/projects"

export async function POST(request: NextRequest) {
  const session = await auth.api.getSession({ headers: request.headers })
  if (!session) return jsonError("未登录", 401)

  const parsed = createProjectSchema.safeParse(await request.json().catch(() => ({})))
  if (!parsed.success) {
    return jsonError(parsed.error.issues[0]?.message ?? "参数不合法", 400)
  }
  const { kind } = parsed.data

  const organizationId = await resolveActiveOrganization(
    { userId: session.user.id, activeOrganizationId: session.session.activeOrganizationId },
    prisma,
  )
  if (!organizationId) return jsonError("没有可用的工作区", 403)

  const project = await prisma.project.create({
    data: {
      organizationId,
      name: defaultProjectName(kind),
      kind,
      createdById: session.user.id,
    },
    select: { id: true, name: true, kind: true },
  })

  // 画布形态顺手建一张空画布(1:1);工作流形态的编排产物等那条线开工再说
  if (kind === "canvas") {
    await prisma.canvas.create({
      data: {
        projectId: project.id,
        graph: { nodes: [], edges: [], viewport: { x: 0, y: 0, zoom: 1 } },
      },
    })
  }

  await prisma.auditLog.create({
    data: {
      organizationId,
      actorId: session.user.id,
      action: "project.create",
      targetType: "Project",
      targetId: project.id,
      metadata: { name: project.name, kind },
    },
  })

  return NextResponse.json(project, { status: 201 })
}
