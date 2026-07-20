// 提示词技巧库单条端点:GET 全文 / PATCH 更新 / DELETE 软删除。

import { NextRequest, NextResponse } from "next/server"
import { auth } from "@/lib/auth"
import { prisma } from "@/lib/db"
import { findAccessibleProject } from "@/lib/workflow/project-access"
import { getPromptSkill, updatePromptSkill, deletePromptSkill } from "@/lib/skills/store"
import { skillUpdateBody } from "@/lib/skills/validation"

async function guard(request: NextRequest, projectId: string) {
  const session = await auth.api.getSession({ headers: request.headers })
  if (!session) return { error: NextResponse.json({ error: "未登录" }, { status: 401 }) }
  const project = await findAccessibleProject(projectId, session.user.id)
  if (!project) return { error: NextResponse.json({ error: "项目不存在或无权访问" }, { status: 404 }) }
  return { userId: session.user.id }
}

export async function GET(
  request: NextRequest,
  { params }: { params: Promise<{ projectId: string; skillId: string }> },
) {
  const { projectId, skillId } = await params
  const g = await guard(request, projectId)
  if (g.error) return g.error

  const skill = await getPromptSkill(projectId, skillId, prisma)
  if (!skill) return NextResponse.json({ error: "技巧不存在" }, { status: 404 })
  return NextResponse.json({ skill }, { headers: { "Cache-Control": "private, no-store" } })
}

export async function PATCH(
  request: NextRequest,
  { params }: { params: Promise<{ projectId: string; skillId: string }> },
) {
  const { projectId, skillId } = await params
  const g = await guard(request, projectId)
  if (g.error) return g.error

  const parsed = skillUpdateBody.safeParse(await request.json().catch(() => null))
  if (!parsed.success) {
    return NextResponse.json(
      { error: "参数不合法", details: parsed.error.issues.map((i) => i.message) },
      { status: 422 },
    )
  }

  const updated = await updatePromptSkill({ projectId, id: skillId, patch: parsed.data }, prisma)
  if (!updated) return NextResponse.json({ error: "技巧不存在" }, { status: 404 })
  return NextResponse.json({ id: updated.id })
}

export async function DELETE(
  request: NextRequest,
  { params }: { params: Promise<{ projectId: string; skillId: string }> },
) {
  const { projectId, skillId } = await params
  const g = await guard(request, projectId)
  if (g.error) return g.error

  const deleted = await deletePromptSkill({ projectId, id: skillId }, prisma, new Date())
  if (!deleted) return NextResponse.json({ error: "技巧不存在" }, { status: 404 })
  return NextResponse.json({ id: deleted.id })
}
