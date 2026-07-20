import { prisma } from "@/lib/db"
import { requireSession } from "@/lib/require-session"
import { listPromptSkills } from "@/lib/skills/store"
import { SkillsLibrary } from "@/components/project/skills-library"

export default async function SkillsPage({
  params,
}: {
  params: Promise<{ id: string }>
}) {
  await requireSession()
  const { id } = await params

  const items = await listPromptSkills(id, prisma)

  return (
    <div className="min-h-0 flex-1 overflow-y-auto">
      <SkillsLibrary
        projectId={id}
        initialItems={items.map((i) => ({ ...i, updatedAt: i.updatedAt.toISOString() }))}
      />
    </div>
  )
}
