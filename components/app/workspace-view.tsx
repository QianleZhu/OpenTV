"use client"

// 工作台:画布与工作流两个独立模块。
// 新建不弹表单——点一下就建好并进去(名字默认「未命名的画布 / 未命名的工作流」,在里面改)。

import { useState } from "react"
import { useRouter } from "next/navigation"
import { motion } from "motion/react"
import { Loader2, Plus } from "lucide-react"
import type { ProjectKind, ProjectSummary } from "@/lib/projects"
import { ProjectCard } from "@/components/app/project-card"
import { useToast } from "@/components/ui/toast"

export function WorkspaceView({
  greeting,
  canvases,
  workflows,
}: {
  greeting: string
  canvases: ProjectSummary[]
  workflows: ProjectSummary[]
}) {
  const router = useRouter()
  const toast = useToast()
  /// 正在创建的那一种(按钮转圈 + 防重复点击)
  const [creating, setCreating] = useState<ProjectKind | null>(null)

  async function create(kind: ProjectKind) {
    if (creating) return
    setCreating(kind)
    try {
      const res = await fetch("/api/projects", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ kind }),
      })
      const data = (await res.json().catch(() => null)) as { id?: string; error?: string } | null
      if (!res.ok || !data?.id) throw new Error(data?.error || "创建失败")
      if (kind === "canvas") {
        router.push(`/canvas/${data.id}`)
      } else {
        // 工作流的编排页还没建,先让它出现在列表里
        toast("已创建工作流", "info", { description: "工作流的编排页还在建,先占个位" })
        router.refresh()
      }
    } catch (e) {
      toast(e instanceof Error ? e.message : "创建失败,请重试", "error")
    } finally {
      setCreating(null)
    }
  }

  return (
    <div className="mx-auto max-w-6xl">
      <div className="flex flex-col gap-1">
        <p className="text-sm text-muted-foreground">{greeting}</p>
        <h2 className="font-heading text-3xl font-semibold tracking-tight text-ink">你的创作</h2>
      </div>

      <Module
        title="画布"
        description="一块无限画布配一个 Agent:写剧本、排分镜、生图生片,慢工出精品。"
        projects={canvases}
        creating={creating === "canvas"}
        onCreate={() => void create("canvas")}
        createLabel="新建画布"
      />

      <Module
        title="工作流"
        description="定好一条流水线,让它按节奏自动出片、持续更新。"
        projects={workflows}
        creating={creating === "workflow"}
        onCreate={() => void create("workflow")}
        createLabel="新建工作流"
      />
    </div>
  )
}

function Module({
  title,
  description,
  projects,
  creating,
  onCreate,
  createLabel,
}: {
  title: string
  description: string
  projects: ProjectSummary[]
  creating: boolean
  onCreate: () => void
  createLabel: string
}) {
  return (
    <section className="mt-10">
      <div>
        <h3 className="font-heading text-xl font-semibold tracking-tight text-ink">
          {title}
          <span className="ml-2 align-middle text-sm font-normal text-muted-foreground tabular-nums">
            {projects.length}
          </span>
        </h3>
        <p className="mt-1 text-sm text-muted-foreground">{description}</p>
      </div>

      <div className="mt-4 grid grid-cols-1 gap-5 sm:grid-cols-2 lg:grid-cols-3">
        <motion.button
          whileHover={{ y: -2 }}
          transition={{ type: "spring", stiffness: 400, damping: 30 }}
          onClick={onCreate}
          disabled={creating}
          className="flex min-h-[13rem] flex-col items-center justify-center gap-3 rounded-xl border border-dashed border-border bg-card/40 text-muted-foreground transition-colors hover:border-foreground/25 hover:bg-card hover:text-ink disabled:opacity-60"
        >
          <span className="flex h-11 w-11 items-center justify-center rounded-full bg-ink text-paper">
            {creating ? <Loader2 className="h-5 w-5 animate-spin" /> : <Plus className="h-5 w-5" />}
          </span>
          <span className="font-medium">{creating ? "创建中…" : createLabel}</span>
        </motion.button>

        {projects.map((project) => (
          <ProjectCard key={project.id} project={project} />
        ))}
      </div>
    </section>
  )
}
