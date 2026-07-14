"use client"

import { useState } from "react"
import { motion } from "motion/react"
import { Plus, Search } from "lucide-react"
import type { ProjectStatus, ProjectSummary } from "@/lib/projects"
import { ProjectCard } from "@/components/app/project-card"
import { CreateProjectDialog } from "@/components/app/create-project-dialog"

const filters: { key: ProjectStatus | "all"; label: string }[] = [
  { key: "all", label: "全部" },
  { key: "active", label: "进行中" },
  { key: "draft", label: "草稿" },
  { key: "paused", label: "已暂停" },
]

export function WorkspaceView({
  greeting,
  projects,
}: {
  greeting: string
  projects: ProjectSummary[]
}) {
  const [filter, setFilter] = useState<ProjectStatus | "all">("all")
  const [query, setQuery] = useState("")
  const [open, setOpen] = useState(false)

  const visible = projects.filter(
    (p) =>
      (filter === "all" || p.status === filter) &&
      (query === "" ||
        p.name.includes(query) ||
        (p.topic ?? "").includes(query)),
  )

  return (
    <div className="mx-auto max-w-6xl">
      {/* header */}
      <div className="flex flex-col gap-1">
        <p className="text-sm text-muted-foreground">{greeting}</p>
        <div className="flex flex-wrap items-end justify-between gap-4">
          <h2 className="font-heading text-3xl font-semibold tracking-tight text-ink">你的创作</h2>
          <div className="flex items-center gap-3">
            <div className="flex items-center gap-2 rounded-lg border border-border bg-card px-3.5 py-2 text-sm text-muted-foreground shadow-sm sm:hidden">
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

      {/* stat strip —— 只留能从项目列表真算的两项;集数/灵感数展示待内容引擎接入后再设计 */}
      <div className="mt-6 grid grid-cols-2 gap-3 sm:max-w-xs">
        {[
          { label: "项目", value: projects.length },
          { label: "进行中", value: projects.filter((p) => p.status === "active").length },
        ].map((s) => (
          <div key={s.label} className="rounded-xl border border-border bg-card px-4 py-3 shadow-sm">
            <p className="font-heading text-2xl font-semibold text-ink tabular-nums">{s.value}</p>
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
            className={`shrink-0 rounded-lg border px-3.5 py-1.5 text-sm font-medium transition-colors ${
              filter === f.key
                ? "border-ink bg-ink text-paper"
                : "border-border bg-card text-muted-foreground hover:border-foreground/20 hover:text-ink"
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
          whileHover={{ y: -2 }}
          transition={{ type: "spring", stiffness: 400, damping: 30 }}
          onClick={() => setOpen(true)}
          className="flex min-h-[15rem] flex-col items-center justify-center gap-3 rounded-xl border border-dashed border-border bg-card/40 text-muted-foreground transition-colors hover:border-foreground/25 hover:bg-card hover:text-ink"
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
        <p className="mt-12 text-center text-sm text-muted-foreground">
          {projects.length === 0
            ? "还没有项目——点「新建项目」,从一个想法开始。"
            : "没有符合条件的项目。"}
        </p>
      )}

      <CreateProjectDialog open={open} onClose={() => setOpen(false)} />
    </div>
  )
}
