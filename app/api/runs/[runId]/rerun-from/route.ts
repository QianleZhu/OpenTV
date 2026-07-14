import { NextRequest, NextResponse } from "next/server"
import type { Prisma } from "@prisma/client"
import { z } from "zod"
import { auth } from "@/lib/auth"
import { prisma } from "@/lib/db"
import { findAccessibleRun } from "@/lib/workflow/run-access"
import { descendantNodeIds, validateGraph, workflowGraphSchema } from "@/lib/workflow/graph"
import { executeRun } from "@/lib/workflow/engine/executor"

const body = z.object({
  nodeId: z.string().min(1),
  /// 该节点被人工改过的输入(按端口名);装配输入时覆盖上游产物
  inputs: z.record(z.string(), z.unknown()),
  /// 该节点微调后的配置(如图片比例/分辨率);写进本次运行的图快照后重跑
  config: z.record(z.string(), z.unknown()).optional(),
})

/// 人工微调重跑:用改后的输入替换某节点的输入,重跑「该节点 + 其全部下游」。
/// 上游 succeeded 的步骤复用缓存(产物不变),被重置的步骤重新执行。
export async function POST(
  request: NextRequest,
  { params }: { params: Promise<{ runId: string }> },
) {
  const session = await auth.api.getSession({ headers: request.headers })
  if (!session) return NextResponse.json({ error: "未登录" }, { status: 401 })

  const { runId } = await params
  const access = await findAccessibleRun(runId, session.user.id)
  if (!access) return NextResponse.json({ error: "运行不存在或无权访问" }, { status: 404 })
  if (!["succeeded", "failed", "canceled"].includes(access.status)) {
    return NextResponse.json({ error: "运行进行中,无法微调,请先等它结束" }, { status: 409 })
  }

  const parsed = body.safeParse(await request.json().catch(() => ({})))
  if (!parsed.success) return NextResponse.json({ error: "参数不合法" }, { status: 400 })

  const run = await prisma.workflowRun.findUnique({
    where: { id: runId },
    select: { graphSnapshot: true, nodeOverrides: true },
  })
  if (!run) return NextResponse.json({ error: "运行不存在" }, { status: 404 })

  const graph = workflowGraphSchema.safeParse(run.graphSnapshot)
  if (!graph.success) return NextResponse.json({ error: "图快照不合法" }, { status: 422 })
  if (!graph.data.nodes.some((n) => n.id === parsed.data.nodeId)) {
    return NextResponse.json({ error: "节点不在该运行的图中" }, { status: 404 })
  }

  // 微调节点配置:写进本次运行的图快照(只影响本 run,定义不变),重跑用新配置。校验兜底。
  let snapshot = graph.data
  if (parsed.data.config) {
    const cfg = parsed.data.config
    snapshot = {
      ...graph.data,
      nodes: graph.data.nodes.map((n) =>
        n.id === parsed.data.nodeId ? { ...n, config: cfg } : n,
      ),
    }
    const validation = validateGraph(snapshot)
    if (!validation.ok) {
      return NextResponse.json(
        { error: "改后的配置使连线不合法,请检查画布", details: validation.errors },
        { status: 422 },
      )
    }
  }

  // 当前节点 + 全部传递下游:重置这些步骤,其余(上游)复用缓存
  const resetIds = [parsed.data.nodeId, ...descendantNodeIds(snapshot, parsed.data.nodeId)]
  const existing =
    run.nodeOverrides && typeof run.nodeOverrides === "object"
      ? (run.nodeOverrides as Record<string, unknown>)
      : {}
  const nodeOverrides = { ...existing, [parsed.data.nodeId]: parsed.data.inputs }

  await prisma.runStep.deleteMany({ where: { runId, nodeId: { in: resetIds } } })
  await prisma.workflowRun.update({
    where: { id: runId },
    data: {
      graphSnapshot: snapshot as Prisma.InputJsonValue,
      nodeOverrides: nodeOverrides as Prisma.InputJsonValue,
      status: "queued",
      error: null,
      finishedAt: null,
    },
  })

  void executeRun(runId, prisma).catch((error) => {
    console.error(`工作流运行 ${runId} 微调重跑异常退出:`, error)
  })

  return NextResponse.json({ runId, reran: resetIds })
}
