import { z } from "zod"
import { acceptStory, storyBatch, storyImpact } from "@/lib/canvas/tasks/story"
import { prisma } from "@/lib/db"
import { withProjectAi } from "@/lib/credentials/route"
import { requireProjectAccess } from "@/lib/projects/access"
import { controlTask, acceptTask, taskRequest, taskSummary } from "@/lib/canvas/tasks/store"

// 仅受理用户明确发出的媒体生成请求。
export const POST = withProjectAi(async (request, { projectId, session }) => {
  const parsed = taskRequest.or(storyBatch).safeParse(await request.json().catch(() => null))
  if (!parsed.success) return Response.json({ error: "生成参数不完整" }, { status: 400 })
  let task
  try {
    task = parsed.data.type === "storyboard"
      ? await acceptStory(projectId, session.user.id, parsed.data)
      : await acceptTask(projectId, session.user.id, parsed.data)
  } catch (error) {
    return Response.json({ error: error instanceof Error ? error.message : "分镜受理失败" }, { status: 400 })
  }
  if (!task) return Response.json({ error: "目标已变化或已有活动任务，请刷新任务列表" }, { status: 409 })
  return Response.json({ ...task, taskId: task.id }, { status: 202 })
})

// 每张画布只查当前操作者的任务，未确认请求按原编号核对。
export async function GET(request: Request, { params }: { params: Promise<{ projectId: string }> }) {
  const { projectId } = await params
  const gate = await requireProjectAccess(request, projectId)
  if (!gate.ok) return gate.response
  const query = new URL(request.url).searchParams
  const group = query.get("impact")
  if (group) {
    try {
      const changes = await storyImpact(projectId, group)
      return Response.json(changes.map(({ id, number, reason, missing }) => ({ id, number, reason, missing: !!missing })))
    } catch (error) {
      return Response.json({ error: error instanceof Error ? error.message : "无法预览" }, { status: 400 })
    }
  }
  const requestId = query.get("requestId")
  const where = { projectId, userId: gate.session.user.id }
  if (requestId) {
    const task = await prisma.canvasTask.findFirst({ where: { ...where, requestId }, select: taskSummary })
    if (task?.type === "batch") {
      const items = await prisma.canvasTask.findMany({ where: { ...where, parentTaskId: task.id }, select: taskSummary })
      // 以子任务为准，读取进度时无需并发写父行。
      const counts: Record<string, number> = {}
      for (const item of items) counts[item.status] = (counts[item.status] ?? 0) + 1
      const status = counts.running || counts.queued || counts.retrying ? "running"
        : counts.uncertain ? "uncertain" : counts.completed === items.length ? "completed" : "partial"
      return Response.json({ ...task, status, counts, items })
    }
    return task ? Response.json(task) : Response.json({ error: "尚未受理" }, { status: 404 })
  }
  const active = await prisma.canvasTask.findMany({
    where: { ...where, status: { in: ["queued", "running", "retrying", "uncertain", "dead_letter"] } },
    select: taskSummary,
  })
  const recent = query.has("active") ? [] : await prisma.canvasTask.findMany({
    where: { ...where, status: { in: ["completed", "failed", "candidate", "cancelled"] } },
    select: taskSummary, orderBy: { createdAt: "desc" }, take: 50,
  })
  return Response.json({ items: [...active, ...recent] })
}

// 仅任务发起人可变更执行状态，过期按钮不能取消已经开始的任务。
export async function PATCH(request: Request, { params }: { params: Promise<{ projectId: string }> }) {
  const { projectId } = await params
  const gate = await requireProjectAccess(request, projectId)
  if (!gate.ok) return gate.response
  const parsed = z.object({ id: z.string().min(1), action: z.enum(["cancel", "release", "resume"]) })
    .safeParse(await request.json().catch(() => null))
  if (!parsed.success) return Response.json({ error: "请选择有效操作" }, { status: 400 })
  const changed = await controlTask(projectId, gate.session.user.id, parsed.data.id, parsed.data.action)
  return changed ? Response.json({ ok: true }) : Response.json({ error: "任务状态已变化" }, { status: 409 })
}
