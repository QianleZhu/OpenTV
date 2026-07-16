import type { ReactNode } from "react"
import { notFound } from "next/navigation"
import { ProjectRail } from "@/components/project/project-rail"
import { ProjectMobileTabs } from "@/components/project/project-mobile-tabs"
import { prisma } from "@/lib/db"
import { requireSession } from "@/lib/require-session"

export default async function ProjectLayout({
  children,
  params,
}: {
  children: ReactNode
  params: Promise<{ id: string }>
}) {
  const session = await requireSession()
  const { id } = await params

  // 项目必须存在,且当前用户是其所属组织的成员
  const project = await prisma.project.findFirst({
    where: {
      id,
      deletedAt: null,
      organization: {
        deletedAt: null,
        members: { some: { userId: session.user.id, deletedAt: null } },
      },
    },
    select: { id: true, name: true },
  })
  if (!project) notFound()

  return (
    // 定高一屏 + overflow-hidden:整页不滚动,滚动交给内容列/各页面内部(根因:原 min-h-screen
    // 会随内容长高,子级 min-h-0 flex-1 找不到高度边界 → 整页滚)。
    <div className="flex h-[100dvh] overflow-hidden bg-background">
      <ProjectRail id={id} name={project.name} />
      {/* 内容列自身可滚:普通页(首页/MCP/团队等长内容)在列内滚动;chat/workflow 这类
          flex-1 min-h-0 的页占满一屏、在各自内部滚动。min-h-0 让列能正确收缩不撑破一屏。 */}
      <div className="flex min-h-0 min-w-0 flex-1 flex-col overflow-y-auto">
        <ProjectMobileTabs id={id} name={project.name} />
        {children}
      </div>
    </div>
  )
}
