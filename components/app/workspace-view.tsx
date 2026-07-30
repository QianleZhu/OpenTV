"use client"

// 工作台:一个「新建项目」入口(弹窗里选画布/工作流),列表按 tab 分类看。
// 「全部」按更新时间倒序混排,卡片自己带形态标签;画布/工作流各是一份独立列表。

import { useState } from "react"
import { Plus } from "lucide-react"
import type { ProjectKind, ProjectSummary } from "@/lib/projects"
import { ProjectCard } from "@/components/app/project-card"
import { CreateProjectDialog } from "@/components/app/create-project-dialog"

type Tab = "all" | ProjectKind

export function WorkspaceView({
  greeting,
  projects,
}: {
  greeting: string
  /// 已按更新时间倒序;各 tab 只是它的子集
  projects: ProjectSummary[]
}) {
  const [tab, setTab] = useState<Tab>("all")
  const [dialogOpen, setDialogOpen] = useState(false)

  const canvases = projects.filter((p) => p.kind === "canvas")
  const workflows = projects.filter((p) => p.kind === "workflow")
  const visible = tab === "all" ? projects : tab === "canvas" ? canvases : workflows

  const tabs: { key: Tab; label: string; count: number }[] = [
    { key: "all", label: "全部", count: projects.length },
    { key: "canvas", label: "画布", count: canvases.length },
    { key: "workflow", label: "工作流", count: workflows.length },
  ]

  return (
    <div className="mx-auto max-w-6xl">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div className="flex flex-col gap-1">
          <p className="text-sm text-muted-foreground">{greeting}</p>
          <h2 className="font-heading text-3xl font-semibold tracking-tight text-ink">你的创作</h2>
        </div>
        <button
          onClick={() => setDialogOpen(true)}
          className="inline-flex items-center gap-1.5 rounded-lg bg-ink px-4 py-2.5 text-sm font-medium text-paper shadow-sm transition-opacity hover:opacity-90"
        >
          <Plus className="h-4 w-4" />
          新建项目
        </button>
      </div>

      {/* tab 分类 */}
      <div className="mt-8 flex items-center gap-2 overflow-x-auto pb-1">
        {tabs.map((t) => (
          <button
            key={t.key}
            onClick={() => setTab(t.key)}
            className={`shrink-0 rounded-lg border px-3.5 py-1.5 text-sm font-medium transition-colors ${
              tab === t.key
                ? "border-ink bg-ink text-paper"
                : "border-border bg-card text-muted-foreground hover:border-foreground/20 hover:text-ink"
            }`}
          >
            {t.label}
            <span className="ml-1.5 text-xs tabular-nums opacity-70">{t.count}</span>
          </button>
        ))}
      </div>

      <div className="mt-5 grid grid-cols-1 gap-5 sm:grid-cols-2 lg:grid-cols-3">
        {visible.map((project) => (
          <ProjectCard key={project.id} project={project} />
        ))}
      </div>

      {visible.length === 0 && (
        <div className="mt-16 flex flex-col items-center gap-4 text-center">
          <p className="text-sm text-muted-foreground">
            {projects.length === 0
              ? "还没有项目——点「新建项目」,从一个想法开始。"
              : tab === "canvas"
                ? "还没有画布。"
                : "还没有工作流。"}
          </p>
          <button
            onClick={() => setDialogOpen(true)}
            className="inline-flex items-center gap-1.5 rounded-lg border border-border bg-card px-4 py-2 text-sm font-medium text-ink transition-colors hover:border-foreground/25"
          >
            <Plus className="h-4 w-4" />
            新建项目
          </button>
        </div>
      )}

      <CreateProjectDialog open={dialogOpen} onClose={() => setDialogOpen(false)} />
    </div>
  )
}
