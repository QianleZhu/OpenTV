// 技巧库单条端点 —— 工作区(组织)级。GET 全文 / PATCH 更新 / DELETE 软删除。

import { NextRequest, NextResponse } from "next/server"
import { auth } from "@/lib/auth"
import { prisma } from "@/lib/db"
import { resolveActiveOrganization } from "@/lib/active-org"
import { getPromptSkill, updatePromptSkill, deletePromptSkill } from "@/lib/skills/store"
import { skillUpdateBody } from "@/lib/skills/validation"

async function activeOrg(request: NextRequest) {
  const session = await auth.api.getSession({ headers: request.headers })
  if (!session) return { error: NextResponse.json({ error: "未登录" }, { status: 401 }) }
  const organizationId = await resolveActiveOrganization(
    { userId: session.user.id, activeOrganizationId: session.session.activeOrganizationId },
    prisma,
  )
  if (!organizationId) return { error: NextResponse.json({ error: "没有可用的工作区" }, { status: 403 }) }
  return { organizationId }
}

export async function GET(
  request: NextRequest,
  { params }: { params: Promise<{ skillId: string }> },
) {
  const { skillId } = await params
  const g = await activeOrg(request)
  if (g.error) return g.error

  const skill = await getPromptSkill(g.organizationId, skillId, prisma)
  if (!skill) return NextResponse.json({ error: "技巧不存在" }, { status: 404 })
  return NextResponse.json({ skill }, { headers: { "Cache-Control": "private, no-store" } })
}

export async function PATCH(
  request: NextRequest,
  { params }: { params: Promise<{ skillId: string }> },
) {
  const { skillId } = await params
  const g = await activeOrg(request)
  if (g.error) return g.error

  const parsed = skillUpdateBody.safeParse(await request.json().catch(() => null))
  if (!parsed.success) {
    return NextResponse.json(
      { error: "参数不合法", details: parsed.error.issues.map((i) => i.message) },
      { status: 422 },
    )
  }

  const updated = await updatePromptSkill(
    { organizationId: g.organizationId, id: skillId, patch: parsed.data },
    prisma,
  )
  if (!updated) return NextResponse.json({ error: "技巧不存在" }, { status: 404 })
  return NextResponse.json({ id: updated.id })
}

export async function DELETE(
  request: NextRequest,
  { params }: { params: Promise<{ skillId: string }> },
) {
  const { skillId } = await params
  const g = await activeOrg(request)
  if (g.error) return g.error

  const deleted = await deletePromptSkill({ organizationId: g.organizationId, id: skillId }, prisma, new Date())
  if (!deleted) return NextResponse.json({ error: "技巧不存在" }, { status: 404 })
  return NextResponse.json({ id: deleted.id })
}
