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
    <div className="flex min-h-screen bg-background">
      <ProjectRail id={id} name={project.name} />
      <div className="flex min-w-0 flex-1 flex-col">
        <ProjectMobileTabs id={id} name={project.name} />
        {children}
      </div>
    </div>
  )
}
