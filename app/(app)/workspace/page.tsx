"use client"

import { useState } from "react"
import { motion } from "motion/react"
import { Plus, Search } from "lucide-react"
import { PROJECTS, type Project, type ProjectStatus } from "@/lib/app-data"
import { ProjectCard } from "@/components/app/project-card"
import { CreateProjectDialog } from "@/components/app/create-project-dialog"

const filters: { key: ProjectStatus | "all"; label: string }[] = [
  { key: "all", label: "全部" },
  { key: "active", label: "进行中" },
  { key: "draft", label: "草稿" },
  { key: "paused", label: "已暂停" },
]

export default function WorkspacePage() {
  const [projects, setProjects] = useState<Project[]>(PROJECTS)
  const [filter, setFilter] = useState<ProjectStatus | "all">("all")
  const [query, setQuery] = useState("")
  const [open, setOpen] = useState(false)

  const visible = projects.filter(
    (p) =>
      (filter === "all" || p.status === filter) &&
      (query === "" || p.name.includes(query) || p.topic.includes(query)),
  )

  return (
    <div className="mx-auto max-w-6xl">
      {/* header */}
      <div className="flex flex-col gap-1">
        <p className="text-sm text-muted-foreground">下午好,林深 👋</p>
        <div className="flex flex-wrap items-end justify-between gap-4">
          <h2 className="font-heading text-3xl font-medium tracking-tight text-ink">你的创作</h2>
          <div className="flex items-center gap-3">
            <div className="flex items-center gap-2 rounded-full border border-border bg-card px-3.5 py-2 text-sm text-muted-foreground sm:hidden">
              <Search className="h-4 w-4" />
              <input
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                placeholder="搜索"
                className="w-24 bg-transparent outline-none placeholder:text-muted-foreground/70"
              />
            </div>
          </div>
        </div>
      </div>

      {/* stat strip */}
      <div className="mt-6 grid grid-cols-2 gap-3 sm:grid-cols-4">
        {[
          { label: "项目", value: projects.length },
          { label: "进行中", value: projects.filter((p) => p.status === "active").length },
          { label: "已成片", value: projects.reduce((s, p) => s + p.episodes, 0) },
          { label: "待制作灵感", value: projects.reduce((s, p) => s + p.drafts, 0) },
        ].map((s) => (
          <div key={s.label} className="rounded-xl border border-border bg-card px-4 py-3">
            <p className="font-heading text-2xl font-medium text-ink tabular-nums">{s.value}</p>
            <p className="mt-0.5 text-xs text-muted-foreground">{s.label}</p>
          </div>
        ))}
      </div>

      {/* filters */}
      <div className="mt-8 flex items-center gap-2 overflow-x-auto pb-1">
        {filters.map((f) => (
          <button
            key={f.key}
            onClick={() => setFilter(f.key)}
            className={`shrink-0 rounded-full border px-4 py-1.5 text-sm transition-colors ${
              filter === f.key
                ? "border-ink bg-ink text-paper"
                : "border-border bg-card text-muted-foreground hover:text-ink"
            }`}
          >
            {f.label}
          </button>
        ))}
      </div>

      {/* grid */}
      <div className="mt-5 grid grid-cols-1 gap-5 sm:grid-cols-2 lg:grid-cols-3">
        {/* new project tile */}
        <motion.button
          whileHover={{ y: -6 }}
          transition={{ type: "spring", stiffness: 300, damping: 24 }}
          onClick={() => setOpen(true)}
          className="flex min-h-[15rem] flex-col items-center justify-center gap-3 rounded-2xl border border-dashed border-border bg-card/50 text-muted-foreground transition-colors hover:border-vermilion/50 hover:text-ink"
        >
          <span className="flex h-12 w-12 items-center justify-center rounded-full bg-ink text-paper">
            <Plus className="h-5 w-5" />
          </span>
          <span className="font-medium">新建项目</span>
          <span className="px-8 text-center text-xs text-muted-foreground">
            一个想法,就是一个新项目
          </span>
        </motion.button>

        {visible.map((p) => (
          <ProjectCard key={p.id} project={p} />
        ))}
      </div>

      {visible.length === 0 && (
        <p className="mt-12 text-center text-sm text-muted-foreground">没有符合条件的项目。</p>
      )}

      <CreateProjectDialog
        open={open}
        onClose={() => setOpen(false)}
        onCreate={(p) => setProjects((prev) => [p, ...prev])}
      />
    </div>
  )
}
