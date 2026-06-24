"use client"

import Link from "next/link"
import Image from "next/image"
import { motion } from "motion/react"
import { Film, FileText, MoreHorizontal } from "lucide-react"
import type { Project, ProjectStatus } from "@/lib/app-data"

const statusMeta: Record<ProjectStatus, { label: string; className: string }> = {
  active: { label: "进行中", className: "border-vermilion/40 bg-vermilion/10 text-vermilion" },
  draft: { label: "草稿", className: "border-border bg-muted text-muted-foreground" },
  paused: { label: "已暂停", className: "border-border bg-muted text-muted-foreground" },
}

export function ProjectCard({ project }: { project: Project }) {
  const st = statusMeta[project.status]
  return (
    <motion.div whileHover={{ y: -6 }} transition={{ type: "spring", stiffness: 300, damping: 24 }}>
      <Link
        href={`/projects/${project.id}`}
        className="group block overflow-hidden rounded-2xl border border-border bg-card transition-colors hover:border-vermilion/40"
      >
        <div className="relative aspect-[16/10] overflow-hidden bg-ink">
          <Image
            src={project.cover || "/placeholder.svg"}
            alt={project.name}
            fill
            sizes="(max-width: 768px) 100vw, 33vw"
            className="object-cover opacity-90 transition-transform duration-500 group-hover:scale-105"
          />
          <div className="absolute inset-0 bg-gradient-to-t from-ink/70 via-transparent to-transparent" />
          <span className={`absolute left-3 top-3 rounded-full border px-2.5 py-0.5 text-[11px] backdrop-blur ${st.className}`}>
            {st.label}
          </span>
          <button
            aria-label="更多操作"
            onClick={(e) => e.preventDefault()}
            className="absolute right-3 top-3 flex h-7 w-7 items-center justify-center rounded-full bg-ink/50 text-paper opacity-0 backdrop-blur transition-opacity group-hover:opacity-100"
          >
            <MoreHorizontal className="h-4 w-4" />
          </button>
          <div className="absolute inset-x-0 bottom-0 flex flex-wrap gap-1.5 p-3">
            {project.vibe.map((v) => (
              <span key={v} className="rounded-full bg-paper/15 px-2 py-0.5 text-[10px] text-paper backdrop-blur">
                {v}
              </span>
            ))}
          </div>
        </div>

        <div className="p-4">
          <h3 className="font-heading text-lg font-medium text-ink">{project.name}</h3>
          <p className="mt-1 line-clamp-2 text-sm leading-relaxed text-muted-foreground">{project.topic}</p>
          <div className="mt-3 flex items-center gap-4 text-xs text-muted-foreground">
            <span className="flex items-center gap-1.5">
              <Film className="h-3.5 w-3.5" />
              {project.episodes} 集成片
            </span>
            <span className="flex items-center gap-1.5">
              <FileText className="h-3.5 w-3.5" />
              {project.drafts} 条灵感
            </span>
            <span className="ml-auto">{project.updatedAt}</span>
          </div>
        </div>
      </Link>
    </motion.div>
  )
}
