import { prisma } from "@/lib/db"
import { requireSession } from "@/lib/require-session"
import { resolveActiveOrganization } from "@/lib/active-org"
import { isProjectKind, type ProjectSummary } from "@/lib/projects"
import { formatRelativeTime } from "@/lib/utils"
import { WorkspaceView } from "@/components/app/workspace-view"

function greetingFor(name: string, now: Date = new Date()): string {
  const hour = now.getHours()
  const period = hour < 6 ? "夜深了" : hour < 12 ? "早上好" : hour < 18 ? "下午好" : "晚上好"
  return `${period},${name} 👋`
}

/// 一次查完按更新时间倒序:这样「全部」tab 的混排顺序是全局正确的,
/// 画布/工作流两个 tab 只是它的子集(前端过滤,不用为每个 tab 再跑一次查询)。
async function listProjects(organizationId: string): Promise<ProjectSummary[]> {
  const rows = await prisma.project.findMany({
    where: { organizationId, deletedAt: null },
    orderBy: { updatedAt: "desc" },
    select: { id: true, name: true, kind: true, updatedAt: true },
  })
  return rows.map((row) => ({
    id: row.id,
    name: row.name,
    kind: isProjectKind(row.kind) ? row.kind : "canvas",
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

  const projects = organizationId ? await listProjects(organizationId) : []

  return <WorkspaceView greeting={greetingFor(session.user.name)} projects={projects} />
}
