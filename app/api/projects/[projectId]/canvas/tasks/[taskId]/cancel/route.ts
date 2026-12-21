import { requireProjectAccess } from "@/lib/projects/access"
import { controlTask } from "@/lib/canvas/tasks/store"

type Context = { params: Promise<{ projectId: string; taskId: string }> }

// 停止排队或记录运行中取消意图，已受理的外部订单不保证免扣费。
export async function POST(request: Request, { params }: Context) {
  const { projectId, taskId } = await params
  const gate = await requireProjectAccess(request, projectId)
  if (!gate.ok) return gate.response
  const ok = await controlTask(projectId, gate.session.user.id, taskId, "cancel")
  return ok ? Response.json({ ok: true }) : Response.json({ error: "任务当前不可取消" }, { status: 409 })
}
