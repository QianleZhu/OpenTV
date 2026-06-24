"use client"

import NextImage from "next/image"
import { motion } from "motion/react"
import { X, Loader2, Brain, Play, CheckCircle2, Clock, Circle } from "lucide-react"
import type { CanvasNode, RunState } from "@/lib/workflow-data"

const stateMeta: Record<RunState, { label: string; icon: React.ComponentType<{ className?: string }>; cls: string }> = {
  done: { label: "已完成", icon: CheckCircle2, cls: "text-vermilion" },
  running: { label: "执行中", icon: Loader2, cls: "text-vermilion" },
  queued: { label: "排队中", icon: Clock, cls: "text-muted-foreground" },
  idle: { label: "等待上游", icon: Circle, cls: "text-muted-foreground" },
}

export function NodeDetailDrawer({ node, onClose }: { node: CanvasNode; onClose: () => void }) {
  const sm = stateMeta[node.state]
  const StateIcon = sm.icon

  return (
    <motion.div
      initial={{ x: 360, opacity: 0 }}
      animate={{ x: 0, opacity: 1 }}
      exit={{ x: 360, opacity: 0 }}
      transition={{ type: "spring", stiffness: 320, damping: 34 }}
      className="absolute right-0 top-0 z-30 flex h-full w-[340px] flex-col border-l border-border bg-card/95 backdrop-blur-md"
    >
      <div className="flex items-center justify-between border-b border-border px-5 py-4">
        <div className="flex items-center gap-2">
          <h3 className="font-heading text-base font-medium text-ink">{node.label}</h3>
          <span
            className={`rounded-full border px-2 py-0.5 text-[10px] ${
              node.kind === "Agent"
                ? "border-vermilion/40 bg-vermilion/5 text-vermilion"
                : "border-border bg-muted text-muted-foreground"
            }`}
          >
            {node.kind === "Agent" ? "Agent · 会思考" : node.kind === "触发" ? "触发" : "工具 · 确定执行"}
          </span>
        </div>
        <button onClick={onClose} aria-label="关闭" className="text-muted-foreground hover:text-ink">
          <X className="h-4 w-4" />
        </button>
      </div>

      <div className="flex-1 overflow-y-auto p-5">
        {/* state */}
        <div className={`flex items-center gap-1.5 text-sm ${sm.cls}`}>
          <StateIcon className={`h-4 w-4 ${node.state === "running" ? "animate-spin" : ""}`} />
          {sm.label}
          {node.state === "running" && typeof node.progress === "number" && (
            <span className="ml-auto font-mono text-xs tabular-nums">{node.progress}%</span>
          )}
        </div>
        {node.state === "running" && typeof node.progress === "number" && (
          <div className="mt-2 h-1.5 overflow-hidden rounded-full bg-muted">
            <motion.div
              className="h-full rounded-full bg-vermilion"
              initial={{ width: 0 }}
              animate={{ width: `${node.progress}%` }}
              transition={{ duration: 0.8 }}
            />
          </div>
        )}

        {/* calling + upstream */}
        <div className="mt-5 space-y-2.5">
          <span className="inline-flex items-center gap-1.5 rounded-full bg-ink px-2.5 py-1 text-[11px] font-medium text-paper">
            {node.state === "running" ? <Loader2 className="h-3 w-3 animate-spin" /> : null}
            {node.tool}
          </span>
          {node.upstream && (
            <p className="text-[11px] text-muted-foreground">用到了:{node.upstream}</p>
          )}
          <div className="flex gap-2 rounded-xl border border-border bg-background/60 p-3">
            <Brain className="mt-0.5 h-4 w-4 shrink-0 text-vermilion" />
            <p className="text-xs leading-relaxed text-foreground/80">{node.thinking}</p>
          </div>
        </div>

        {/* images */}
        {node.images && (
          <div className="mt-5">
            <p className="mb-2 text-[11px] uppercase tracking-wider text-muted-foreground">生成的画面</p>
            <div className="grid grid-cols-3 gap-2">
              {node.images.map((src, i) => (
                <motion.div
                  key={src}
                  initial={{ opacity: 0, scale: 0.9 }}
                  animate={{ opacity: 1, scale: 1 }}
                  transition={{ delay: i * 0.1 }}
                  className="relative aspect-[9/16] overflow-hidden rounded-lg border border-border"
                >
                  <NextImage src={src || "/placeholder.svg"} alt={`镜头 ${i + 1}`} fill sizes="100px" className="object-cover" />
                </motion.div>
              ))}
            </div>
          </div>
        )}

        {/* video */}
        {node.video && (
          <div className="group relative mt-5 aspect-[9/16] max-h-64 overflow-hidden rounded-xl border border-border">
            <NextImage src={node.video || "/placeholder.svg"} alt="成片预览" fill sizes="300px" className="object-cover" />
            <div className="absolute inset-0 bg-gradient-to-t from-ink/70 to-transparent" />
            <span className="absolute left-1/2 top-1/2 flex h-11 w-11 -translate-x-1/2 -translate-y-1/2 items-center justify-center rounded-full bg-paper/90 text-ink">
              <Play className="h-5 w-5 translate-x-0.5 fill-current" />
            </span>
          </div>
        )}

        {/* output */}
        <dl className="mt-5 space-y-3 border-t border-border pt-4">
          {node.output.map((o) => (
            <div key={o.label} className="grid grid-cols-[64px_1fr] gap-3">
              <dt className="text-[11px] uppercase tracking-wider text-muted-foreground">{o.label}</dt>
              <dd className="text-sm leading-relaxed text-foreground/90">{o.value}</dd>
            </div>
          ))}
        </dl>
      </div>
    </motion.div>
  )
}
