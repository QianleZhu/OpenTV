import { NextRequest, NextResponse } from "next/server"
import { auth } from "@/lib/auth"
import { prisma } from "@/lib/db"
import { findAccessibleProject } from "@/lib/workflow/project-access"
import { resolveWorkflowId } from "@/lib/workflow/project-workflows"

/// 指定工作流的运行历史(?workflowId=;缺省回退默认)。最近 20 条,新的在前。
export async function GET(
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

  const workflowId = await resolveWorkflowId(
    { projectId, requestedId: request.nextUrl.searchParams.get("workflowId") },
    prisma,
  )
  if (!workflowId) {
    return NextResponse.json({ runs: [] }, { headers: { "Cache-Control": "private, no-store" } })
  }

  const rows = await prisma.workflowRun.findMany({
    where: { workflowDefinitionId: workflowId },
    orderBy: { createdAt: "desc" },
    take: 20,
    select: {
      id: true,
      status: true,
      progress: true,
      error: true,
      createdAt: true,
      inputParams: true,
    },
  })

  const runs = rows.map((row) => ({
    id: row.id,
    status: row.status,
    progress: row.progress,
    error: row.error,
    createdAt: row.createdAt.toISOString(),
    topic:
      (row.inputParams as { topic?: string } | null)?.topic || "未命名主题",
  }))

  return NextResponse.json(
    { runs },
    { headers: { "Cache-Control": "private, no-store" } },
  )
}
