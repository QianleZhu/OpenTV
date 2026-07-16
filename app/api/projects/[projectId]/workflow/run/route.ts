import { NextRequest, NextResponse } from "next/server"
import { z } from "zod"
import { auth } from "@/lib/auth"
import { prisma } from "@/lib/db"
import { findAccessibleProject } from "@/lib/workflow/project-access"
import { resolveWorkflowId } from "@/lib/workflow/project-workflows"
import { triggerWorkflowRun } from "@/lib/workflow/trigger-run"

const runInputSchema = z.object({
  topic: z.string().trim().max(120).optional(),
  /// content_input 迭代数组时,本次运行取第几项(系列生产按集递增)
  itemIndex: z.number().int().min(0).optional(),
})

/// 触发一次运行:鉴权/选流在此,触发逻辑在 lib/workflow/trigger-run(与 Agent 工具共用同一路径)
export async function POST(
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

  const parsed = runInputSchema.safeParse(await request.json().catch(() => ({})))
  if (!parsed.success) {
    return NextResponse.json({ error: "输入参数不合法" }, { status: 400 })
  }

  const workflowId = await resolveWorkflowId(
    { projectId, requestedId: request.nextUrl.searchParams.get("workflowId") },
    prisma,
  )
  if (!workflowId) {
    return NextResponse.json({ error: "工作流不存在" }, { status: 404 })
  }

  const result = await triggerWorkflowRun({
    projectId,
    workflowId,
    createdById: session.user.id,
    topic: parsed.data.topic,
    itemIndex: parsed.data.itemIndex,
  })
  if (!result.ok) {
    return NextResponse.json(
      {
        error: result.error,
        ...(result.details ? { details: result.details } : {}),
        ...(result.runId ? { runId: result.runId } : {}),
      },
      { status: result.status },
    )
  }
  return NextResponse.json({ runId: result.runId }, { status: 201 })
}
