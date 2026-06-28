import type { ReactNode } from "react"
import { ProjectRail } from "@/components/project/project-rail"
import { ProjectMobileTabs } from "@/components/project/project-mobile-tabs"
import { getProject } from "@/lib/project-data"
import { requireSession } from "@/lib/require-session"

export default async function ProjectLayout({
  children,
  params,
}: {
  children: ReactNode
  params: Promise<{ id: string }>
}) {
  await requireSession()
  const { id } = await params
  const project = getProject(id)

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
