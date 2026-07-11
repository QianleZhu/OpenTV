import { NextRequest, NextResponse } from "next/server"
import type { Prisma } from "@prisma/client"
import { auth } from "@/lib/auth"
import { prisma } from "@/lib/db"
import { validateGraph, workflowGraphSchema } from "@/lib/workflow/graph"

/// 保存项目默认工作流的图。校验链:登录 → 组织成员 → 图结构(400)→ 连线语义(422)
export async function PUT(
  request: NextRequest,
  { params }: { params: Promise<{ projectId: string }> },
) {
  const session = await auth.api.getSession({ headers: request.headers })
  if (!session) {
    return NextResponse.json({ error: "未登录" }, { status: 401 })
  }

  const { projectId } = await params
  const project = await prisma.project.findFirst({
    where: {
      id: projectId,
      deletedAt: null,
      organization: {
        deletedAt: null,
        members: { some: { userId: session.user.id, deletedAt: null } },
      },
    },
    select: { id: true },
  })
  if (!project) {
    return NextResponse.json({ error: "项目不存在或无权访问" }, { status: 404 })
  }

  const parsed = workflowGraphSchema.safeParse(await request.json())
  if (!parsed.success) {
    return NextResponse.json({ error: "图结构不合法" }, { status: 400 })
  }

  const validation = validateGraph(parsed.data)
  if (!validation.ok) {
    return NextResponse.json(
      { error: "连线校验未通过", details: validation.errors },
      { status: 422 },
    )
  }

  const workflow = await prisma.workflowDefinition.findFirst({
    where: { projectId, deletedAt: null },
    orderBy: { createdAt: "asc" },
    select: { id: true },
  })
  if (!workflow) {
    return NextResponse.json({ error: "工作流不存在" }, { status: 404 })
  }

  const updated = await prisma.workflowDefinition.update({
    where: { id: workflow.id },
    data: {
      graph: parsed.data as Prisma.InputJsonValue,
      version: { increment: 1 },
    },
    select: { id: true, version: true },
  })

  return NextResponse.json({ id: updated.id, version: updated.version })
}
