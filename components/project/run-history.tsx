"use client"

// 运行历史面板:列出最近的运行,点选后画布切到那次运行的观测
// (详情复用 SSE 快照通道——终态 run 连上即得全量状态,零额外接口)。

import { useCallback, useState } from "react"
import { AnimatePresence, motion } from "motion/react"
import { History, Loader2 } from "lucide-react"
import { formatRelativeTime } from "@/lib/projects"

type RunListItem = {
  id: string
  status: string
  progress: number
  error: string | null
  createdAt: string
  topic: string
}

const STATUS_META: Record<string, { label: string; dot: string }> = {
  queued: { label: "排队中", dot: "bg-muted-foreground" },
  running: { label: "执行中", dot: "bg-vermilion animate-pulse" },
  succeeded: { label: "成功", dot: "bg-[oklch(0.58_0.13_155)]" },
  failed: { label: "失败", dot: "bg-[oklch(0.55_0.2_25)]" },
  canceled: { label: "已取消", dot: "bg-muted-foreground/60" },
}

export function RunHistory({
  projectId,
  workflowId,
  activeRunId,
  disabled,
  onSelect,
}: {
  projectId: string
  workflowId: string
  activeRunId: string | null
  disabled: boolean
  onSelect: (runId: string) => void
}) {
  const [open, setOpen] = useState(false)
  const [loading, setLoading] = useState(false)
  const [runs, setRuns] = useState<RunListItem[]>([])

  const load = useCallback(async () => {
    setLoading(true)
    try {
      const response = await fetch(
        `/api/projects/${projectId}/workflow/runs?workflowId=${workflowId}`,
      )
      if (response.ok) {
        const payload = (await response.json()) as { runs: RunListItem[] }
        setRuns(payload.runs)
      }
    } finally {
      setLoading(false)
    }
  }, [projectId, workflowId])

  return (
    <div className="relative">
      <button
        onClick={() => {
          const next = !open
          setOpen(next)
          if (next) void load()
        }}
        disabled={disabled}
        title="运行历史"
        className="inline-flex items-center gap-1.5 rounded-full border border-border bg-card px-3.5 py-2 text-sm text-muted-foreground shadow-sm transition-colors hover:text-ink disabled:opacity-40"
      >
        <History className="h-4 w-4" />
        历史
      </button>

      <AnimatePresence>
        {open && (
          <motion.div
            initial={{ opacity: 0, y: 6 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: 6 }}
            className="absolute left-0 top-full z-20 mt-2 w-80 rounded-xl border border-border bg-card p-2 shadow-lg"
          >
            <p className="px-2 py-1.5 text-[10px] tracking-wider text-muted-foreground">
              运行历史(选中后画布显示那次运行的结果)
            </p>
            {loading && (
              <p className="flex items-center gap-2 px-2 py-4 text-xs text-muted-foreground">
                <Loader2 className="h-3.5 w-3.5 animate-spin" />
                加载中…
              </p>
            )}
            {!loading && runs.length === 0 && (
              <p className="px-2 py-4 text-center text-xs text-muted-foreground">
                还没有运行记录
              </p>
            )}
            {!loading && (
              <div className="max-h-72 overflow-y-auto">
                {runs.map((run) => {
                  const meta = STATUS_META[run.status] ?? STATUS_META.queued
                  const active = run.id === activeRunId
                  return (
                    <button
                      key={run.id}
                      onClick={() => {
                        onSelect(run.id)
                        setOpen(false)
                      }}
                      className={`flex w-full items-center gap-2.5 rounded-lg px-2.5 py-2 text-left transition-colors ${
                        active ? "bg-accent" : "hover:bg-accent/60"
                      }`}
                    >
                      <span className={`h-2 w-2 shrink-0 rounded-full ${meta.dot}`} />
                      <span className="min-w-0 flex-1">
                        <span className="block truncate text-sm text-ink">{run.topic}</span>
                        <span className="block truncate text-[11px] text-muted-foreground">
                          {meta.label}
                          {run.status === "failed" && run.error ? ` · ${run.error}` : ""}
                        </span>
                      </span>
                      <span className="shrink-0 text-[10px] text-muted-foreground">
                        {formatRelativeTime(new Date(run.createdAt))}
                      </span>
                    </button>
                  )
                })}
              </div>
            )}
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  )
}
