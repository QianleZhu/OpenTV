import { redis } from "@/lib/redis"
import { requireProjectAccess } from "@/lib/projects/access"
import { canvasChannel } from "@/lib/canvas/events"

// 每条 SSE 连接独立订阅，重连后浏览器重新核对数据库版本。
export async function GET(request: Request, { params }: { params: Promise<{ projectId: string }> }) {
  const { projectId } = await params
  const gate = await requireProjectAccess(request, projectId)
  if (!gate.ok) return gate.response
  const subscriber = redis.duplicate({ lazyConnect: true })
  const encoder = new TextEncoder()
  let timer: ReturnType<typeof setInterval>
  let closed = false

  // 页面退出或代理中断后释放 Redis 订阅。
  function close() {
    closed = true
    clearInterval(timer)
    subscriber.disconnect()
  }

  const stream = new ReadableStream({
    start(controller) {
      request.signal.addEventListener("abort", close, { once: true })
      subscriber.on("message", (_, message) => {
        if (closed) return
        let eventName = "canvas.changed"
        try {
          const parsed = JSON.parse(message) as { domain?: string }
          if (parsed.domain === "storyboard") eventName = "storyboard.changed"
          else if (parsed.domain === "task") eventName = "task.changed"
        } catch { /* 非 JSON 消息仍按画布变更通知 */ }
        controller.enqueue(encoder.encode(`event: ${eventName}\ndata: ${message}\n\n`))
      })
      // Redis 重连时通知浏览器补查可能错过的版本。
      subscriber.on("reconnecting", () => {
        subscriber.once("ready", () => {
          if (!closed) controller.enqueue(encoder.encode("event: check\ndata: {}\n\n"))
        })
      })
      timer = setInterval(() => {
        if (!closed) controller.enqueue(encoder.encode(": ping\n\n"))
      }, 20000)
      void subscriber.subscribe(canvasChannel(projectId)).then(() => {
        if (!closed) controller.enqueue(encoder.encode("event: check\ndata: {}\n\n"))
      }).catch(() => {
        if (!closed) controller.close()
        close()
      })
    },
    cancel: close,
  })
  return new Response(stream, { headers: {
    "Content-Type": "text/event-stream", "Cache-Control": "no-cache, no-transform", "X-Accel-Buffering": "no",
  } })
}
