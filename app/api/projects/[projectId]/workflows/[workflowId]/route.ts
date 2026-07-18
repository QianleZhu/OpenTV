import { NextRequest, NextResponse } from "next/server"
import { z } from "zod"
import { auth } from "@/lib/auth"
import { prisma } from "@/lib/db"
import { findAccessibleProject } from "@/lib/workflow/project-access"
import { renameWorkflow, deleteWorkflow } from "@/lib/workflow/project-workflows"

const patchSchema = z.object({ name: z.string().trim().min(1).max(40) })

/// 重命名工作流(校验归属;不属于本项目 → 404)
export async function PATCH(
  request: NextRequest,
  { params }: { params: Promise<{ projectId: string; workflowId: string }> },
) {
  const session = await auth.api.getSession({ headers: request.headers })
  if (!session) return NextResponse.json({ error: "未登录" }, { status: 401 })

  const { projectId, workflowId } = await params
  const project = await findAccessibleProject(projectId, session.user.id)
  if (!project) {
    return NextResponse.json({ error: "项目不存在或无权访问" }, { status: 404 })
  }

  const parsed = patchSchema.safeParse(await request.json().catch(() => ({})))
  if (!parsed.success) {
    return NextResponse.json({ error: "工作流名称不合法(1–40 字)" }, { status: 400 })
  }

  const workflow = await renameWorkflow(
    { projectId, workflowId, name: parsed.data.name },
    prisma,
  )
  if (!workflow) {
    return NextResponse.json({ error: "工作流不存在" }, { status: 404 })
  }
  return NextResponse.json({ workflow })
}

/// 删除工作流(软删,校验归属;不属于本项目 → 404)
export async function DELETE(
  request: NextRequest,
  { params }: { params: Promise<{ projectId: string; workflowId: string }> },
) {
  const session = await auth.api.getSession({ headers: request.headers })
  if (!session) return NextResponse.json({ error: "未登录" }, { status: 401 })

  const { projectId, workflowId } = await params
  const project = await findAccessibleProject(projectId, session.user.id)
  if (!project) {
    return NextResponse.json({ error: "项目不存在或无权访问" }, { status: 404 })
  }

  const deleted = await deleteWorkflow({ projectId, workflowId }, prisma)
  if (!deleted) {
    return NextResponse.json({ error: "工作流不存在" }, { status: 404 })
  }
  return NextResponse.json({ ok: true })
}
