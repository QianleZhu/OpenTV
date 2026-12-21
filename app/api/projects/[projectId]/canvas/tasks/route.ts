import { prisma } from "@/lib/db"
import { withProjectAi } from "@/lib/credentials/route"
import { requireProjectAccess } from "@/lib/projects/access"
import { acceptTask, taskRequest, taskSummary } from "@/lib/canvas/tasks/store"

// 仅受理用户明确发出的媒体生成请求。
export const POST = withProjectAi(async (request, { projectId, session }) => {
  const parsed = taskRequest.safeParse(await request.json().catch(() => null))
  if (!parsed.success) return Response.json({ error: "生成参数不完整" }, { status: 400 })
  const task = await acceptTask(projectId, session.user.id, parsed.data)
  if (!task) return Response.json({ error: "目标已变化或已有活动任务，请刷新任务列表" }, { status: 409 })
  return Response.json({ ...task, taskId: task.id }, { status: 202 })
})

// 每张画布只查当前操作者的任务，未确认请求按原编号核对。
export async function GET(request: Request, { params }: { params: Promise<{ projectId: string }> }) {
  const { projectId } = await params
  const gate = await requireProjectAccess(request, projectId)
  if (!gate.ok) return gate.response
  const query = new URL(request.url).searchParams
  const requestId = query.get("requestId")
  const where = { projectId, userId: gate.session.user.id }
  if (requestId) {
    const task = await prisma.canvasTask.findFirst({ where: { ...where, requestId }, select: taskSummary })
    return task ? Response.json(task) : Response.json({ error: "尚未受理" }, { status: 404 })
  }
  const active = await prisma.canvasTask.findMany({ where: { ...where, status: { in: ["queued", "running", "retrying", "uncertain"] } }, select: taskSummary })
  const recent = query.has("active") ? [] : await prisma.canvasTask.findMany({
    where: { ...where, status: { in: ["completed", "failed", "candidate"] } },
    select: taskSummary, orderBy: { createdAt: "desc" }, take: 30,
  })
  return Response.json({ items: [...active, ...recent] })
}
