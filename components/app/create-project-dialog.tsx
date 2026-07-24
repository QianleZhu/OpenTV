"use client"

import { useState } from "react"
import { useRouter } from "next/navigation"
import { AnimatePresence, motion } from "motion/react"
import { X, Sparkles, ArrowRight, Loader2, Frame, Workflow } from "lucide-react"
import { cn } from "@/lib/utils"

const SUGGESTIONS = [
  "一个美食博主的复仇",
  "AI 帮我重写简历",
  "宇航员的失眠夜",
  "古画里的一天",
]

type ProjectKind = "canvas" | "workflow"

export function CreateProjectDialog({
  open,
  onClose,
}: {
  open: boolean
  onClose: () => void
}) {
  const router = useRouter()
  const [kind, setKind] = useState<ProjectKind>("canvas")
  const [name, setName] = useState("")
  const [topic, setTopic] = useState("")
  const [pending, setPending] = useState(false)
  const [error, setError] = useState<string | null>(null)

  async function submit() {
    if (!name.trim() || pending) return
    setPending(true)
    setError(null)
    try {
      const response = await fetch("/api/projects", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          name: name.trim(),
          topic: topic.trim() || undefined,
          kind,
        }),
      })
      const payload = (await response.json()) as { id?: string; error?: string }
      if (!response.ok || !payload.id) {
        setError(payload.error ?? "创建失败,请稍后重试")
        return
      }
      setName("")
      setTopic("")
      onClose()
      // 画布形态直接进全屏无限画布;workflow 形态(未开放)回旧项目页
      router.push(kind === "canvas" ? `/canvas/${payload.id}` : `/projects/${payload.id}`)
    } catch {
      setError("网络异常,请稍后重试")
    } finally {
      setPending(false)
    }
  }

  return (
    <AnimatePresence>
      {open && (
        <motion.div
          className="fixed inset-0 z-50 flex items-end justify-center bg-ink/40 p-0 backdrop-blur-sm sm:items-center sm:p-6"
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          onClick={onClose}
        >
          <motion.div
            className="w-full max-w-lg overflow-hidden rounded-t-3xl border border-border bg-card sm:rounded-3xl"
            initial={{ y: 40, opacity: 0, scale: 0.98 }}
            animate={{ y: 0, opacity: 1, scale: 1 }}
            exit={{ y: 40, opacity: 0, scale: 0.98 }}
            transition={{ type: "spring", stiffness: 320, damping: 30 }}
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between border-b border-border px-6 py-4">
              <div className="flex items-center gap-2">
                <Sparkles className="h-4 w-4 text-vermilion" />
                <h2 className="font-heading text-lg font-semibold tracking-tight text-ink">新建一个创作</h2>
              </div>
              <button onClick={onClose} aria-label="关闭" className="text-muted-foreground hover:text-ink">
                <X className="h-5 w-5" />
              </button>
            </div>

            <div className="px-6 py-5">
              <div className="mb-6">
                <span className="mb-2.5 block text-xs tracking-[0.15em] text-muted-foreground">选择形态</span>
                <div className="grid grid-cols-2 gap-3">
                  <button
                    type="button"
                    onClick={() => setKind("canvas")}
                    aria-pressed={kind === "canvas"}
                    className={cn(
                      "flex flex-col items-start gap-2.5 rounded-2xl border p-4 text-left transition-all",
                      kind === "canvas"
                        ? "border-vermilion bg-vermilion/[0.04] ring-1 ring-vermilion"
                        : "border-border bg-background hover:border-foreground/20 hover:shadow-sm",
                    )}
                  >
                    <Frame
                      className={cn(
                        "h-5 w-5 transition-colors",
                        kind === "canvas" ? "text-vermilion" : "text-muted-foreground",
                      )}
                    />
                    <div>
                      <div className="text-sm font-medium text-ink">无限画布</div>
                      <div className="mt-0.5 text-xs leading-relaxed text-muted-foreground">
                        在画布上自由编排节点创作
                      </div>
                    </div>
                  </button>

                  <div
                    aria-disabled
                    className="relative flex cursor-not-allowed flex-col items-start gap-2.5 rounded-2xl border border-dashed border-border bg-muted/30 p-4 text-left opacity-60"
                  >
                    <span className="absolute right-2.5 top-2.5 rounded-full bg-muted px-2 py-0.5 text-[10px] tracking-wide text-muted-foreground">
                      即将开放
                    </span>
                    <Workflow className="h-5 w-5 text-muted-foreground" />
                    <div>
                      <div className="text-sm font-medium text-muted-foreground">生产工作流</div>
                      <div className="mt-0.5 text-xs leading-relaxed text-muted-foreground/70">
                        自动化管线批量产出
                      </div>
                    </div>
                  </div>
                </div>
              </div>

              <label className="block">
                <span className="mb-2 block text-xs tracking-[0.15em] text-muted-foreground">起个名字</span>
                <input
                  autoFocus
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  placeholder="例如:三国 · 第一人称"
                  className="w-full border-b border-border bg-transparent pb-2 text-base text-ink outline-none transition-colors placeholder:text-muted-foreground/50 focus:border-vermilion"
                />
              </label>

              <label className="mt-6 block">
                <span className="mb-2 block text-xs tracking-[0.15em] text-muted-foreground">想讲点什么?(可选)</span>
                <textarea
                  value={topic}
                  onChange={(e) => setTopic(e.target.value)}
                  rows={2}
                  placeholder="一句话描述题材方向,后面可以慢慢在画布上展开。"
                  className="w-full resize-none border-b border-border bg-transparent pb-2 text-sm leading-relaxed text-ink outline-none transition-colors placeholder:text-muted-foreground/50 focus:border-vermilion"
                />
              </label>

              <div className="mt-5">
                <p className="mb-2 text-xs text-muted-foreground">没想法?试试这些:</p>
                <div className="flex flex-wrap gap-2">
                  {SUGGESTIONS.map((s) => (
                    <button
                      key={s}
                      onClick={() => setName(s)}
                      className="rounded-full border border-border bg-background px-3 py-1.5 text-xs text-foreground/70 transition-colors hover:border-foreground/20 hover:text-ink"
                    >
                      {s}
                    </button>
                  ))}
                </div>
              </div>

              {error && (
                <p className="mt-4 text-sm text-destructive" role="alert">
                  {error}
                </p>
              )}
            </div>

            <div className="flex items-center justify-end gap-3 border-t border-border px-6 py-4">
              <button onClick={onClose} className="px-4 py-2 text-sm text-muted-foreground hover:text-ink">
                取消
              </button>
              <button
                onClick={submit}
                disabled={!name.trim() || pending}
                className="inline-flex items-center gap-1.5 rounded-full bg-ink px-5 py-2.5 text-sm font-medium text-paper transition-opacity hover:opacity-90 disabled:opacity-40"
              >
                {pending ? (
                  <>
                    创建中
                    <Loader2 className="h-4 w-4 animate-spin" />
                  </>
                ) : (
                  <>
                    创建并进入
                    <ArrowRight className="h-4 w-4" />
                  </>
                )}
              </button>
            </div>
          </motion.div>
        </motion.div>
      )}
    </AnimatePresence>
  )
}
