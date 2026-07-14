import { NextRequest, NextResponse } from "next/server"
import { z } from "zod"
import { auth } from "@/lib/auth"
import { prisma } from "@/lib/db"
import { findAccessibleProject } from "@/lib/workflow/project-access"
import { createWorkflow, listWorkflows } from "@/lib/workflow/project-workflows"

/// 列出项目的所有工作流(供画布右上角切换器)
export async function GET(
  request: NextRequest,
  { params }: { params: Promise<{ projectId: string }> },
) {
  const session = await auth.api.getSession({ headers: request.headers })
  if (!session) return NextResponse.json({ error: "未登录" }, { status: 401 })

  const { projectId } = await params
  const project = await findAccessibleProject(projectId, session.user.id)
  if (!project) {
    return NextResponse.json({ error: "项目不存在或无权访问" }, { status: 404 })
  }

  const workflows = await listWorkflows(projectId, prisma)
  return NextResponse.json(
    { workflows },
    { headers: { "Cache-Control": "private, no-store" } },
  )
}

const createSchema = z.object({ name: z.string().trim().min(1).max(40) })

/// 新建一个工作流(种子图打底);返回新建的 { id, name }
export async function POST(
  request: NextRequest,
  { params }: { params: Promise<{ projectId: string }> },
) {
  const session = await auth.api.getSession({ headers: request.headers })
  if (!session) return NextResponse.json({ error: "未登录" }, { status: 401 })

  const { projectId } = await params
  const project = await findAccessibleProject(projectId, session.user.id)
  if (!project) {
    return NextResponse.json({ error: "项目不存在或无权访问" }, { status: 404 })
  }

  const parsed = createSchema.safeParse(await request.json().catch(() => ({})))
  if (!parsed.success) {
    return NextResponse.json({ error: "工作流名称不合法(1–40 字)" }, { status: 400 })
  }

  const workflow = await createWorkflow(
    { projectId, createdById: session.user.id, name: parsed.data.name },
    prisma,
  )
  return NextResponse.json({ workflow }, { status: 201 })
}
