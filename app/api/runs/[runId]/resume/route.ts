import { NextRequest, NextResponse } from "next/server"
import { auth } from "@/lib/auth"
import { prisma } from "@/lib/db"
import { findAccessibleRun } from "@/lib/workflow/run-access"
import { executeRun } from "@/lib/workflow/engine/executor"

/// 断点续跑/失败重跑:引擎会跳过已 succeeded 的 step,只重跑其余节点
export async function POST(
  request: NextRequest,
  { params }: { params: Promise<{ runId: string }> },
) {
  const session = await auth.api.getSession({ headers: request.headers })
  if (!session) {
    return NextResponse.json({ error: "未登录" }, { status: 401 })
  }

  const { runId } = await params
  const run = await findAccessibleRun(runId, session.user.id)
  if (!run) {
    return NextResponse.json({ error: "运行不存在或无权访问" }, { status: 404 })
  }
  if (!["failed", "canceled"].includes(run.status)) {
    return NextResponse.json({ error: "只有失败或已取消的运行可以续跑" }, { status: 409 })
  }

  await prisma.workflowRun.update({
    where: { id: runId },
    data: { status: "queued", error: null, finishedAt: null },
  })

  void executeRun(runId, prisma).catch((error) => {
    console.error(`工作流运行 ${runId} 续跑异常退出:`, error)
  })

  return NextResponse.json({ runId })
}
