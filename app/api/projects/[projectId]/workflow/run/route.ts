import { NextRequest, NextResponse } from "next/server"
import type { Prisma } from "@prisma/client"
import { z } from "zod"
import { auth } from "@/lib/auth"
import { prisma } from "@/lib/db"
import { validateGraph, workflowGraphSchema } from "@/lib/workflow/graph"
import { findAccessibleProject } from "@/lib/workflow/project-access"
import { resolveWorkflowId } from "@/lib/workflow/project-workflows"
import { executeRun } from "@/lib/workflow/engine/executor"

const runInputSchema = z.object({
  topic: z.string().trim().max(120).optional(),
})

/// 触发一次运行:快照当前图 + 输入参数,进程内异步执行(D3)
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
  const workflow = await prisma.workflowDefinition.findUnique({
    where: { id: workflowId },
    select: { id: true, graph: true },
  })
  if (!workflow) {
    return NextResponse.json({ error: "工作流不存在" }, { status: 404 })
  }

  /* 同一工作流同时只允许一个进行中的 run */
  const active = await prisma.workflowRun.findFirst({
    where: { workflowDefinitionId: workflow.id, status: { in: ["queued", "running"] } },
    select: { id: true },
  })
  if (active) {
    return NextResponse.json(
      { error: "已有正在进行的运行,请先等它结束或取消", runId: active.id },
      { status: 409 },
    )
  }

  /* 快照校验:画布保存时已校验过,这里兜底(手改库等场景) */
  const graph = workflowGraphSchema.safeParse(workflow.graph)
  if (!graph.success) {
    return NextResponse.json({ error: "工作流图结构不合法" }, { status: 422 })
  }
  const validation = validateGraph(graph.data)
  if (!validation.ok) {
    return NextResponse.json(
      { error: "工作流连线校验未通过,请先修复画布", details: validation.errors },
      { status: 422 },
    )
  }

  const run = await prisma.workflowRun.create({
    data: {
      workflowDefinitionId: workflow.id,
      projectId,
      status: "queued",
      inputParams: { topic: parsed.data.topic ?? "" },
      graphSnapshot: graph.data as Prisma.InputJsonValue,
      createdById: session.user.id,
    },
    select: { id: true },
  })

  // 进程内异步执行,不阻塞响应;进度经 SSE 推送,DB 为唯一事实源
  void executeRun(run.id, prisma).catch((error) => {
    console.error(`工作流运行 ${run.id} 异常退出:`, error)
  })

  return NextResponse.json({ runId: run.id }, { status: 201 })
}
