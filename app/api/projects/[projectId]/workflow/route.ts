import { NextRequest, NextResponse } from "next/server"
import type { Prisma } from "@prisma/client"
import { auth } from "@/lib/auth"
import { prisma } from "@/lib/db"
import { validateGraph, workflowGraphSchema } from "@/lib/workflow/graph"
import { buildDefaultGraph } from "@/lib/workflow/default-workflow"
import { findAccessibleProject } from "@/lib/workflow/project-access"
import { resolveWorkflowId, resolveWorkflowSelection } from "@/lib/workflow/project-workflows"

/// 供聊天页右侧内嵌画布拉取:选中工作流的图 + 清单 + 最新一次运行(?w=;缺省选第一个)。
/// 与 /workflow 服务端页同一套数据(resolveWorkflowSelection + 最新 run),客户端可直接喂 WorkflowEditor。
export async function GET(
  request: NextRequest,
  { params }: { params: Promise<{ projectId: string }> },
) {
  const session = await auth.api.getSession({ headers: request.headers })
  if (!session) return NextResponse.json({ error: "未登录" }, { status: 401 })

  const { projectId } = await params
  const project = await findAccessibleProject(projectId, session.user.id)
  if (!project) return NextResponse.json({ error: "项目不存在或无权访问" }, { status: 404 })

  const { workflows, selected } = await resolveWorkflowSelection(
    {
      projectId,
      requestedId: request.nextUrl.searchParams.get("w") ?? undefined,
    },
    prisma,
  )

  // 没有工作流(或指定的已删):返回空形状,消费端据 workflowId=null 显示占位
  if (!selected) {
    return NextResponse.json(
      { workflowId: null, workflows, graph: null, initialRun: null },
      { headers: { "Cache-Control": "private, no-store" } },
    )
  }

  // 库里 graph 是 Json,解析兜底:不合法回退种子图(与页面一致)
  const parsed = workflowGraphSchema.safeParse(selected.graph)
  const graph = parsed.success ? parsed.data : buildDefaultGraph()

  // 选中工作流最新一次运行(逐节点状态),供刷新后恢复观测/着色
  const initialRun = await prisma.workflowRun.findFirst({
    where: { workflowDefinitionId: selected.id },
    orderBy: { createdAt: "desc" },
    select: {
      id: true,
      status: true,
      progress: true,
      error: true,
      steps: { select: { nodeId: true, status: true, input: true, output: true, error: true } },
    },
  })

  return NextResponse.json(
    { workflowId: selected.id, workflows, graph, initialRun },
    { headers: { "Cache-Control": "private, no-store" } },
  )
}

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
