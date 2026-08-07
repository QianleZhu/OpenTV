// 技巧库(Skills 模块)集合端点 —— 工作区(组织)级。GET 列表(元数据) / POST 新建。
// 技巧库在 workspace 管理,归当前活跃工作区;该工作区下所有项目/画布的 Agent 可启用。
// Agent 另经 read_skill 按 id 取全文。

import { NextRequest, NextResponse } from "next/server"
import { auth } from "@/lib/auth"
import { prisma } from "@/lib/db"
import { resolveActiveOrganization } from "@/lib/active-org"
import { listPromptSkills, createPromptSkill } from "@/lib/skills/store"
import { ensureBuiltinSkills } from "@/lib/skills/seed-builtin"
import { skillCreateBody } from "@/lib/skills/validation"

async function activeOrg(request: NextRequest) {
  const session = await auth.api.getSession({ headers: request.headers })
  if (!session) return { error: NextResponse.json({ error: "未登录" }, { status: 401 }) }
  const organizationId = await resolveActiveOrganization(
    { userId: session.user.id, activeOrganizationId: session.session.activeOrganizationId },
    prisma,
  )
  if (!organizationId) return { error: NextResponse.json({ error: "没有可用的工作区" }, { status: 403 }) }
  return { organizationId, userId: session.user.id }
}

export async function GET(request: NextRequest) {
  const g = await activeOrg(request)
  if (g.error) return g.error
  // 内置技巧随出厂种入(幂等,靠唯一键;进程内还有一层缓存,不会每次请求都打库)
  await ensureBuiltinSkills(g.organizationId, g.userId)
  const skills = await listPromptSkills(g.organizationId, prisma)
  return NextResponse.json({ skills }, { headers: { "Cache-Control": "private, no-store" } })
}

export async function POST(request: NextRequest) {
  const g = await activeOrg(request)
  if (g.error) return g.error

  const parsed = skillCreateBody.safeParse(await request.json().catch(() => null))
  if (!parsed.success) {
    return NextResponse.json(
      { error: "参数不合法", details: parsed.error.issues.map((i) => i.message) },
      { status: 422 },
    )
  }

  const created = await createPromptSkill(
    { organizationId: g.organizationId, createdById: g.userId, ...parsed.data },
    prisma,
  )
  return NextResponse.json({ id: created.id }, { status: 201 })
}
