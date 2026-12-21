import { z } from "zod"
import { prisma } from "@/lib/db"
import { requireProjectAccess } from "@/lib/projects/access"
import { controlRun } from "@/lib/agent/runtime/canvas"
import { appendMessage } from "@/lib/chat/store"

type Context = { params: Promise<{ projectId: string }> }
const control = z.object({
  id: z.string().min(1), action: z.enum(["stop", "steer", "followUp"]), text: z.string().trim().default(""),
})

// 重连只恢复操作者本人的运行，心跳中断后允许手动继续。
export async function GET(request: Request, { params }: Context) {
  const { projectId } = await params
  const gate = await requireProjectAccess(request, projectId)
  if (!gate.ok) return gate.response
  const sessionId = new URL(request.url).searchParams.get("sessionId")
  if (!sessionId) return Response.json({ error: "缺少会话" }, { status: 400 })
  const where = { sessionId, userId: gate.session.user.id, session: { projectId } }
  await prisma.canvasAgentRun.updateMany({ where: { ...where, status: "running",
    updatedAt: { lt: new Date(Date.now() - 90000) } }, data: { status: "interrupted" } })
  return Response.json(await prisma.canvasAgentRun.findFirst({ where, orderBy: { createdAt: "desc" },
    select: { id: true, mode: true, scope: true, status: true, pending: true } }))
}

// 控制操作绑定运行 ID，拒绝迟到的插话或跨会话取消。
export async function POST(request: Request, { params }: Context) {
  const { projectId } = await params
  const gate = await requireProjectAccess(request, projectId)
  if (!gate.ok) return gate.response
  const parsed = control.safeParse(await request.json().catch(() => null))
  if (!parsed.success) return Response.json({ error: "控制参数错误" }, { status: 400 })
  const { id, action, text } = parsed.data
  const where = { id, userId: gate.session.user.id, session: { projectId } }
  const run = await prisma.canvasAgentRun.findFirst({ where })
  if (!run) return Response.json({ error: "运行不存在" }, { status: 404 })
  if (action === "stop" && run.status.startsWith("waiting_")) {
    await prisma.canvasAgentRun.updateMany({ where: { ...where, status: run.status }, data: { status: "cancelled" } })
    return Response.json({ ok: true })
  }
  if (run.status !== "running" || (action !== "stop" && !text) || !controlRun(id, action, text)) {
    return Response.json({ error: "运行已结束或中断" }, { status: 409 })
  }
  if (action !== "stop") await appendMessage({ sessionId: run.sessionId, role: "user", content: text }, prisma)
  return Response.json({ ok: true })
}
