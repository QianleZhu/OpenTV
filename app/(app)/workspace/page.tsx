import { prisma } from "@/lib/db"
import { requireSession } from "@/lib/require-session"
import { resolveActiveOrganization } from "@/lib/active-org"
import type { ProjectKind, ProjectSummary } from "@/lib/projects"
import { formatRelativeTime } from "@/lib/utils"
import { WorkspaceView } from "@/components/app/workspace-view"

function greetingFor(name: string, now: Date = new Date()): string {
  const hour = now.getHours()
  const period = hour < 6 ? "夜深了" : hour < 12 ? "早上好" : hour < 18 ? "下午好" : "晚上好"
  return `${period},${name} 👋`
}

/// 画布与工作流是两条独立的产品线:分开查、分开展示,不混在一个列表里
async function listProjects(
  organizationId: string,
  kind: ProjectKind,
): Promise<ProjectSummary[]> {
  const rows = await prisma.project.findMany({
    where: { organizationId, kind, deletedAt: null },
    orderBy: { updatedAt: "desc" },
    select: { id: true, name: true, updatedAt: true },
  })
  return rows.map((row) => ({
    id: row.id,
    name: row.name,
    kind,
    updatedAt: formatRelativeTime(row.updatedAt),
  }))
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

  const [canvases, workflows] = organizationId
    ? await Promise.all([
        listProjects(organizationId, "canvas"),
        listProjects(organizationId, "workflow"),
      ])
    : [[], []]

  return (
    <WorkspaceView
      greeting={greetingFor(session.user.name)}
      canvases={canvases}
      workflows={workflows}
    />
  )
}
