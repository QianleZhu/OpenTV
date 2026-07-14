import { NextRequest } from "next/server"
import { auth } from "@/lib/auth"
import { prisma } from "@/lib/db"
import { findAccessibleRun } from "@/lib/workflow/run-access"
import { subscribeRunEvents } from "@/lib/workflow/engine/events"

export const dynamic = "force-dynamic"

const TERMINAL = new Set(["succeeded", "failed", "canceled"])

/// SSE 进度流(D4):连上先发全量快照,再发增量;断线重连必发快照兜底,不丢事件
export async function GET(
  request: NextRequest,
  { params }: { params: Promise<{ runId: string }> },
) {
  const session = await auth.api.getSession({ headers: request.headers })
  if (!session) {
    return new Response("未登录", { status: 401 })
  }

  const { runId } = await params
  const run = await findAccessibleRun(runId, session.user.id)
  if (!run) {
    return new Response("运行不存在或无权访问", { status: 404 })
  }

  const steps = await prisma.runStep.findMany({
    where: { runId },
    select: { nodeId: true, status: true, input: true, output: true, error: true },
  })

  const encoder = new TextEncoder()
  const stream = new ReadableStream({
    start(controller) {
      let closed = false
      const send = (payload: unknown) => {
        if (closed) return
        try {
          controller.enqueue(encoder.encode(`data: ${JSON.stringify(payload)}\n\n`))
        } catch {
          cleanup()
        }
      }

      const heartbeat = setInterval(() => {
        if (closed) return
        try {
          controller.enqueue(encoder.encode(`: ping\n\n`))
        } catch {
          cleanup()
        }
      }, 15000)

      let unsubscribe = () => {}
      function cleanup() {
        if (closed) return
        closed = true
        unsubscribe()
        clearInterval(heartbeat)
        try {
          controller.close()
        } catch {
          /* 已关闭 */
        }
      }

      /* 快照先行 */
      send({
        type: "snapshot",
        run: { status: run.status, progress: run.progress, error: run.error },
        steps,
      })
      if (TERMINAL.has(run.status)) {
        cleanup()
        return
      }

      /* 增量订阅;run 终态后关流 */
      unsubscribe = subscribeRunEvents(runId, (event) => {
        send(event)
        if (event.type === "run" && TERMINAL.has(event.status)) cleanup()
      })
      request.signal.addEventListener("abort", cleanup)
    },
  })

  return new Response(stream, {
    headers: {
      "Content-Type": "text/event-stream",
      "Cache-Control": "no-cache, no-transform",
      Connection: "keep-alive",
    },
  })
}
