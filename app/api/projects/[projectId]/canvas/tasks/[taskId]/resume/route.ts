import { requireProjectAccess } from "@/lib/projects/access"
import { controlTask } from "@/lib/canvas/tasks/store"

type Context = { params: Promise<{ projectId: string; taskId: string }> }

// 从已记录阶段恢复原单（保留供应商任务号与临时地址，不重复扣费）。
export async function POST(request: Request, { params }: Context) {
  const { projectId, taskId } = await params
  const gate = await requireProjectAccess(request, projectId)
  if (!gate.ok) return gate.response
  const ok = await controlTask(projectId, gate.session.user.id, taskId, "resume")
  return ok ? Response.json({ ok: true }) : Response.json({ error: "任务当前不可恢复" }, { status: 409 })
}
