import { prisma } from "@/lib/db"
import { requireSession } from "@/lib/require-session"
import { resolveActiveOrganization } from "@/lib/active-org"
import { toProjectStatus, type ProjectSummary } from "@/lib/projects"
import { formatRelativeTime } from "@/lib/utils"
import { WorkspaceView } from "@/components/app/workspace-view"

function greetingFor(name: string, now: Date = new Date()): string {
  const hour = now.getHours()
  const period = hour < 6 ? "夜深了" : hour < 12 ? "早上好" : hour < 18 ? "下午好" : "晚上好"
  return `${period},${name} 👋`
}

export default async function WorkspacePage() {
  const session = await requireSession()

  const organizationId = await resolveActiveOrganization(
    {
      userId: session.user.id,
      activeOrganizationId: session.session.activeOrganizationId,
    },
    prisma,
  )

  const rows = organizationId
    ? await prisma.project.findMany({
        where: { organizationId, deletedAt: null },
        orderBy: { updatedAt: "desc" },
        select: {
          id: true,
          name: true,
          topic: true,
          cover: true,
          status: true,
          styleTags: true,
          updatedAt: true,
        },
      })
    : []

  const projects: ProjectSummary[] = rows.map((row) => ({
    id: row.id,
    name: row.name,
    topic: row.topic,
    cover: row.cover,
    status: toProjectStatus(row.status),
    styleTags: row.styleTags,
    updatedAt: formatRelativeTime(row.updatedAt),
  }))

  return (
    <WorkspaceView
      greeting={greetingFor(session.user.name)}
      projects={projects}
    />
  )
}
