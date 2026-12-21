import { prisma } from "@/lib/db"
import { requireProjectAccess } from "@/lib/projects/access"
import { taskSummary } from "@/lib/canvas/tasks/store"

type Context = { params: Promise<{ projectId: string; taskId: string }> }

// 查看单个任务阶段、错误、候选以及批量子任务汇总。
export async function GET(request: Request, { params }: Context) {
  const { projectId, taskId } = await params
  const gate = await requireProjectAccess(request, projectId)
  if (!gate.ok) return gate.response
  const where = { projectId, userId: gate.session.user.id }
  const task = await prisma.canvasTask.findFirst({ where: { ...where, id: taskId }, select: taskSummary })
  if (!task) return Response.json({ error: "任务不存在" }, { status: 404 })
  if (task.type === "batch") {
    const items = await prisma.canvasTask.findMany({ where: { ...where, parentTaskId: task.id }, select: taskSummary })
    const counts: Record<string, number> = {}
    for (const item of items) counts[item.status] = (counts[item.status] ?? 0) + 1
    const status = counts.running || counts.queued || counts.retrying ? "running"
      : counts.uncertain || counts.dead_letter ? "uncertain"
        : counts.completed === items.length ? "completed" : "partial"
    return Response.json({ ...task, status, counts, items })
  }
  return Response.json(task)
}
