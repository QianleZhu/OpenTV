import { NextRequest, NextResponse } from "next/server"
import type { Prisma } from "@prisma/client"
import { auth } from "@/lib/auth"
import { prisma } from "@/lib/db"
import { validateGraph, workflowGraphSchema } from "@/lib/workflow/graph"
import { findAccessibleProject } from "@/lib/workflow/project-access"
import { resolveWorkflowId } from "@/lib/workflow/project-workflows"

/// 保存指定工作流的图(?workflowId=;缺省回退默认)。
/// 校验链:登录 → 组织成员 → 图结构(400)→ 连线语义(422)
export async function PUT(
  request: NextRequest,
  { params }: { params: Promise<{ projectId: string }> },
) {
  const session = await auth.api.getSession({ headers: request.headers })
  if (!session) {
    return NextResponse.json({ error: "未登录" }, { status: 401 })
  }

  const { projectId } = await params
  const project = await findAccessibleProject(projectId, session.user.id)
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

  const workflowId = await resolveWorkflowId(
    { projectId, requestedId: request.nextUrl.searchParams.get("workflowId") },
    prisma,
  )
  if (!workflowId) {
    return NextResponse.json({ error: "工作流不存在" }, { status: 404 })
  }

  const updated = await prisma.workflowDefinition.update({
    where: { id: workflowId },
    data: {
      graph: parsed.data as Prisma.InputJsonValue,
      version: { increment: 1 },
    },
    select: { id: true, version: true },
  })

  return NextResponse.json({ id: updated.id, version: updated.version })
}
