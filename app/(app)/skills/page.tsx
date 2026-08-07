import { requireSession } from "@/lib/require-session"
import { resolveActiveOrganization } from "@/lib/active-org"
import { prisma } from "@/lib/db"
import { listPromptSkills } from "@/lib/skills/store"
import { ensureBuiltinSkills } from "@/lib/skills/seed-builtin"
import { SkillsLibrary } from "@/components/app/skills-library"

/// 技巧库(工作区级)管理页:归当前活跃工作区;该工作区下所有画布的 Agent 可在配置中启用这些技巧。
export default async function SkillsPage() {
  const session = await requireSession()
  const organizationId = await resolveActiveOrganization(
    { userId: session.user.id, activeOrganizationId: session.session.activeOrganizationId },
    prisma,
  )
  // 种入必须在**数据真正被读的地方**。这一页是服务端组件、直接查库,从不调
  // GET /api/skills —— 而种入原来只挂在那个路由上,于是新工作区打开这页永远是空的,
  // 除非恰好新建/删除过一条技巧(那时客户端才会去 refresh 一次)。线上就这么空了一轮。
  if (organizationId) await ensureBuiltinSkills(organizationId, session.user.id)
  const rows = organizationId ? await listPromptSkills(organizationId, prisma) : []
  const items = rows.map((s) => ({ ...s, updatedAt: s.updatedAt.toISOString() }))
  return <SkillsLibrary initialItems={items} />
}
