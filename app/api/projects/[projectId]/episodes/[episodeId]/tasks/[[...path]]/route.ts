// 从已提交的数据库快照推送任务变化，重连时重新发送当前状态。
import { requireProjectAccess } from "@/lib/projects/access"
import { control, tasks } from "@/lib/workflow/tasks/queue"
import { setTimeout as delay } from "node:timers/promises"

type Context = { params: Promise<{ projectId: string; episodeId: string; path?: string[] }> }

// 查询、订阅及控制统一限定到当前项目、集和发起用户。
async function handle(request: Request, context: Context) {
  const { projectId, episodeId, path = [] } = await context.params
  const gate = await requireProjectAccess(request, projectId)
  if (!gate.ok) return gate.response
  const scope = { projectId, episodeId, userId: gate.session.user.id }
  const [id, action] = path
  if (request.method === "POST") {
    const task = await control(scope, id, action)
    return task ? Response.json(task) : Response.json({ error: "任务不可操作" }, { status: 409 })
  }
  const list = () => tasks.findMany({ where: { ...scope, parentTaskId: null }, orderBy: { createdAt: "desc" }, take: 100 })
  if (!id) return Response.json(await list())
  if (id !== "events") {
    const task = await tasks.findFirst({ where: { ...scope, id } })
    return task ? Response.json(task) : new Response(null, { status: 404 })
  }
  const sent = new Map<string, number>()
  let cancelled = false
  return new Response(new ReadableStream({
    async pull(controller) {
      while (!cancelled && !request.signal.aborted) {
        const rows = await list()
        let data = ""
        for (const task of rows) {
          if (sent.get(task.id) === +task.updatedAt) continue
          sent.set(task.id, +task.updatedAt)
          data += "data: " + JSON.stringify({ ...task, taskId: task.id, taskType: task.type, type: "task." + (task.status === "running" ? "progress" : task.status) }) + "\n\n"
        }
        if (cancelled) return
        controller.enqueue(new TextEncoder().encode(data || ": keepalive\n\n"))
        await delay(1500)
        return
      }
      if (!cancelled) controller.close()
    },
    cancel() { cancelled = true },
  }), { headers: { "Content-Type": "text/event-stream", "Cache-Control": "no-cache", "X-Accel-Buffering": "no" } })
}

export { handle as GET, handle as POST }
