"use client"

// 项目卡片。预览区先用骨架占位——之前那批预置封面是假图,不如老实留白;
// 等项目真有产出物(首帧 / 成片)再拿它当封面。

import Link from "next/link"
import { motion } from "motion/react"
import { LayoutGrid, Workflow } from "lucide-react"
import type { ProjectSummary } from "@/lib/projects"

export function ProjectCard({ project }: { project: ProjectSummary }) {
  const isCanvas = project.kind === "canvas"
  const KindIcon = isCanvas ? LayoutGrid : Workflow
  // 工作流的编排页还没建,点进去没东西——先只让画布可点
  const href = isCanvas ? `/canvas/${project.id}` : undefined

  const card = (
    <div className="group h-full overflow-hidden rounded-xl border border-border bg-card shadow-sm transition-all hover:border-foreground/20 hover:shadow-md">
      {/* 骨架预览:三条灰块,不假装有内容 */}
      <div className="relative aspect-[16/10] overflow-hidden border-b border-border bg-background">
        <div className="absolute inset-0 flex flex-col justify-center gap-2.5 px-5">
          <span className="h-2.5 w-1/3 rounded-full bg-foreground/[0.07]" />
          <span className="h-2.5 w-3/5 rounded-full bg-foreground/[0.05]" />
          <span className="h-2.5 w-1/2 rounded-full bg-foreground/[0.05]" />
        </div>
        <span className="absolute left-3 top-3 inline-flex items-center gap-1.5 rounded-full border border-border bg-card px-2 py-0.5 text-[11px] text-muted-foreground">
          <KindIcon className="h-3 w-3" />
          {isCanvas ? "画布" : "工作流"}
        </span>
      </div>

      <div className="p-4">
        <h3 className="truncate font-heading text-base font-semibold tracking-tight text-ink">
          {project.name}
        </h3>
        <p className="mt-1.5 text-xs text-muted-foreground">{project.updatedAt}</p>
      </div>
    </div>
  )

  return (
    <motion.div whileHover={{ y: -2 }} transition={{ type: "spring", stiffness: 400, damping: 30 }}>
      {href ? (
        <Link href={href} className="block h-full">
          {card}
        </Link>
      ) : (
        <div className="h-full cursor-default">{card}</div>
      )}
    </motion.div>
  )
}
