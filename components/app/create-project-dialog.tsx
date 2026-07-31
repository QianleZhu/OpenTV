"use client"

// 新建项目:一个入口、两条路——左边画布(创作),右边工作流(量产)。
// 选完立刻创建,不问名字(默认「未命名的画布 / 未命名的工作流」,进去再改)。

import { useEffect, useState } from "react"
import { useRouter } from "next/navigation"
import { motion, AnimatePresence } from "motion/react"
import { LayoutGrid, Loader2, Workflow, X } from "lucide-react"
import type { ProjectKind } from "@/lib/projects"
import { useToast } from "@/components/ui/toast"

const OPTIONS: {
  kind: ProjectKind
  icon: typeof LayoutGrid
  title: string
  desc: string
  points: string[]
}[] = [
  {
    kind: "canvas",
    icon: LayoutGrid,
    title: "画布",
    desc: "慢工出精品",
    points: ["无限画布 + 节点", "Agent 陪你写剧本、排分镜", "每一步都能改"],
  },
  {
    kind: "workflow",
    icon: Workflow,
    title: "工作流",
    desc: "无人值守跑量产",
    points: ["定好一条流水线", "按节奏自动出片", "持续更新不用盯"],
  },
]

export function CreateProjectDialog({
  open,
  onClose,
}: {
  open: boolean
  onClose: () => void
}) {
  const router = useRouter()
  const toast = useToast()
  const [creating, setCreating] = useState<ProjectKind | null>(null)

  useEffect(() => {
    if (!open) return
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && onClose()
    window.addEventListener("keydown", onKey)
    return () => window.removeEventListener("keydown", onKey)
  }, [open, onClose])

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
      // toast 挂在根布局,跳页之后这条提示仍然在(不会被卸载掉)
      if (kind === "canvas") {
        toast("已创建画布", "success", { description: "名字可以在卡片的「···」里改" })
        router.push(`/canvas/${data.id}`)
      } else {
        toast("已创建工作流", "success", { description: "左边让 Agent 写脚本,右边随时手改" })
        router.push(`/workflow/${data.id}`)
      }
    } catch (e) {
      const what = kind === "canvas" ? "画布" : "工作流"
      toast(`创建${what}失败`, "error", {
        description: e instanceof Error ? e.message : "请稍后重试",
      })
    } finally {
      setCreating(null)
    }
  }

  return (
    <AnimatePresence>
      {open && (
        <motion.div
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          transition={{ duration: 0.18 }}
          className="fixed inset-0 z-50 flex items-center justify-center bg-ink/40 p-4 backdrop-blur-sm"
          onClick={onClose}
          role="dialog"
          aria-modal
          aria-label="新建项目"
        >
          <motion.div
            initial={{ opacity: 0, y: 12, scale: 0.98 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={{ opacity: 0, y: 8, scale: 0.98 }}
            transition={{ duration: 0.22, ease: [0.16, 1, 0.3, 1] }}
            onClick={(e) => e.stopPropagation()}
            className="relative w-full max-w-2xl rounded-2xl border border-border bg-card p-7 shadow-2xl"
          >
            <button
              onClick={onClose}
              aria-label="关闭"
              className="absolute right-4 top-4 rounded-md p-1.5 text-muted-foreground transition-colors hover:bg-foreground/[0.04] hover:text-ink"
            >
              <X className="h-4 w-4" />
            </button>

            <h2 className="font-heading text-xl font-semibold tracking-tight text-ink">新建项目</h2>
            <p className="mt-1 text-sm text-muted-foreground">
              先选一条路。名字待会儿在里面改,现在不用想。
            </p>

            <div className="mt-6 grid gap-4 sm:grid-cols-2">
              {OPTIONS.map((option) => {
                const busy = creating === option.kind
                return (
                  <button
                    key={option.kind}
                    onClick={() => void create(option.kind)}
                    disabled={!!creating}
                    className="group flex flex-col items-start rounded-xl border border-border bg-background p-5 text-left transition-all hover:border-vermilion/50 hover:bg-card hover:shadow-md disabled:opacity-60"
                  >
                    <span className="flex h-10 w-10 items-center justify-center rounded-lg bg-ink text-paper transition-colors group-hover:bg-vermilion">
                      {busy ? (
                        <Loader2 className="h-5 w-5 animate-spin" />
                      ) : (
                        <option.icon className="h-5 w-5" />
                      )}
                    </span>
                    <span className="mt-3.5 font-heading text-base font-semibold tracking-tight text-ink">
                      {option.title}
                    </span>
                    <span className="mt-0.5 text-xs text-muted-foreground">{option.desc}</span>
                    <ul className="mt-3 flex flex-col gap-1.5">
                      {option.points.map((point) => (
                        <li key={point} className="flex items-start gap-1.5 text-xs text-muted-foreground">
                          <span className="mt-1.5 h-1 w-1 shrink-0 rounded-full bg-vermilion" />
                          {point}
                        </li>
                      ))}
                    </ul>
                    <span className="mt-4 text-xs font-medium text-ink">
                      {busy ? "创建中…" : `新建${option.title} →`}
                    </span>
                  </button>
                )
              })}
            </div>
          </motion.div>
        </motion.div>
      )}
    </AnimatePresence>
  )
}
