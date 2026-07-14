"use client"

// 画布运行控件:运行(带主题弹层)/ 取消 / 重试 / 进度与错误展示。

import { useState } from "react"
import { AnimatePresence, motion } from "motion/react"
import { Loader2, Play, RotateCcw, Square } from "lucide-react"
import { isRunActive, type RunState } from "./use-run-events"

export function RunControls({
  run,
  busy,
  iteratesContent = false,
  onRun,
  onCancel,
  onResume,
}: {
  run: RunState | null
  busy: boolean
  /// 图里有「逐项迭代」的 content_input 时,弹层多一个「第几项」输入,用来跑系列
  iteratesContent?: boolean
  onRun: (topic: string, itemIndex?: number) => void
  onCancel: () => void
  onResume: () => void
}) {
  const [open, setOpen] = useState(false)
  const [topic, setTopic] = useState("")
  const [itemIndex, setItemIndex] = useState("0")
  const active = isRunActive(run?.status)

  const submit = () => {
    const index = iteratesContent ? Math.max(0, Number(itemIndex) || 0) : undefined
    onRun(topic.trim(), index)
    setOpen(false)
  }

  return (
    <div className="relative flex items-center gap-2">
      {!active && (
        <button
          onClick={() => setOpen((v) => !v)}
          disabled={busy}
          className="inline-flex items-center gap-1.5 rounded-full bg-vermilion px-4 py-2 text-sm font-medium text-paper shadow-sm transition-opacity hover:opacity-90 disabled:opacity-50"
        >
          <Play className="h-4 w-4" />
          运行
        </button>
      )}

      {active && (
        <>
          <span className="inline-flex items-center gap-1.5 rounded-full border border-border bg-card px-3 py-1.5 text-xs text-muted-foreground">
            <Loader2 className="h-3.5 w-3.5 animate-spin text-vermilion" />
            执行中 {run?.progress ?? 0}%
          </span>
          <button
            onClick={onCancel}
            disabled={busy}
            className="inline-flex items-center gap-1.5 rounded-full border border-border bg-card px-3 py-1.5 text-xs text-muted-foreground transition-colors hover:text-ink disabled:opacity-50"
          >
            <Square className="h-3 w-3" />
            取消
          </button>
        </>
      )}

      {!active && run?.status === "failed" && (
        <button
          onClick={onResume}
          disabled={busy}
          className="inline-flex items-center gap-1.5 rounded-full border border-destructive/40 bg-destructive/10 px-3 py-1.5 text-xs text-destructive transition-opacity hover:opacity-80 disabled:opacity-50"
          title={run.error ?? undefined}
        >
          <RotateCcw className="h-3 w-3" />
          重试失败节点
        </button>
      )}
      {!active && run?.status === "canceled" && (
        <button
          onClick={onResume}
          disabled={busy}
          className="inline-flex items-center gap-1.5 rounded-full border border-border bg-card px-3 py-1.5 text-xs text-muted-foreground transition-colors hover:text-ink disabled:opacity-50"
        >
          <RotateCcw className="h-3 w-3" />
          继续运行
        </button>
      )}

      <AnimatePresence>
        {open && !active && (
          <motion.div
            initial={{ opacity: 0, y: 6 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: 6 }}
            className="absolute left-0 top-full z-20 mt-2 w-72 rounded-xl border border-border bg-card p-4 shadow-lg"
          >
            <label className="block">
              <span className="mb-2 block text-xs tracking-[0.1em] text-muted-foreground">
                主题 / 输入(可选)
              </span>
              <input
                autoFocus
                value={topic}
                onChange={(e) => setTopic(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === "Enter") submit()
                }}
                placeholder="例如:曹操在赤壁的那一夜"
                className="w-full border-b border-border bg-transparent pb-2 text-sm text-ink outline-none transition-colors placeholder:text-muted-foreground/50 focus:border-vermilion"
              />
            </label>

            {iteratesContent && (
              <label className="mt-4 block">
                <span className="mb-2 block text-xs tracking-[0.1em] text-muted-foreground">
                  内容项序号(第几项,从 0 起)
                </span>
                <input
                  type="number"
                  min={0}
                  value={itemIndex}
                  onChange={(e) => setItemIndex(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === "Enter") submit()
                  }}
                  className="w-full border-b border-border bg-transparent pb-2 text-sm tabular-nums text-ink outline-none transition-colors focus:border-vermilion"
                />
              </label>
            )}

            <div className="mt-4 flex justify-end gap-2">
              <button
                onClick={() => setOpen(false)}
                className="px-3 py-1.5 text-xs text-muted-foreground hover:text-ink"
              >
                取消
              </button>
              <button
                onClick={submit}
                disabled={busy}
                className="rounded-full bg-ink px-4 py-1.5 text-xs font-medium text-paper transition-opacity hover:opacity-90 disabled:opacity-40"
              >
                开始运行
              </button>
            </div>
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  )
}
