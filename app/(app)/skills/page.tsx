import { requireSession } from "@/lib/require-session"
import { resolveActiveOrganization } from "@/lib/active-org"
import { prisma } from "@/lib/db"
import { listPromptSkills } from "@/lib/skills/store"
import { SkillsLibrary } from "@/components/app/skills-library"

/// 技巧库(工作区级)管理页:归当前活跃工作区;该工作区下所有画布的 Agent 可在配置中启用这些技巧。
export default async function SkillsPage() {
  const session = await requireSession()
  const organizationId = await resolveActiveOrganization(
    { userId: session.user.id, activeOrganizationId: session.session.activeOrganizationId },
    prisma,
  )
  const rows = organizationId ? await listPromptSkills(organizationId, prisma) : []
  const items = rows.map((s) => ({ ...s, updatedAt: s.updatedAt.toISOString() }))
  return <SkillsLibrary initialItems={items} />
}
