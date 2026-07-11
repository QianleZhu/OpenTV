import { NextRequest, NextResponse } from "next/server"
import { auth } from "@/lib/auth"
import { prisma } from "@/lib/db"
import { findAccessibleRun } from "@/lib/workflow/run-access"
import { emitRunEvent } from "@/lib/workflow/engine/events"

/// 取消运行:置 canceled,引擎在波次间读到后中止;立即 emit 让画布马上反馈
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
  if (!["queued", "running"].includes(run.status)) {
    return NextResponse.json({ error: "运行已结束,无法取消" }, { status: 409 })
  }

  await prisma.workflowRun.update({
    where: { id: runId },
    data: { status: "canceled", finishedAt: new Date() },
  })
  emitRunEvent(runId, { type: "run", status: "canceled", progress: run.progress })

  return NextResponse.json({ ok: true })
}
