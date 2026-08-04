"use client"

// 制作进度卡片(todo 列表)。
//
// **步骤不是这里写死的** —— 服务端管线开工时先发一个 plan 事件(该视频类型声明的
// steps),这里只负责渲染 + 按 step 事件逐项点亮。将来接 Seedance 视频类型,
// 它声明自己的一份 steps,这张卡片一行不用改。
import { Check, CircleDashed, Loader2, Square, TriangleAlert } from "lucide-react"
import { cn } from "@/lib/utils"

export interface ProductionState {
  /// 服务端 plan 事件给的步骤;null = 还没收到计划(刚发起)
  steps: { id: string; label: string }[] | null
  /// 当前激活的步骤 id。按 plan 顺序,它之前的全算完成
  activeId: string | null
  /// 全部完成
  done: boolean
  /// 当前步骤下面滚动的细粒度讯息(stage 事件)
  message: string | null
  warnings: string[]
  error: string | null
}

export const initialProduction: ProductionState = {
  steps: null,
  activeId: null,
  done: false,
  message: null,
  warnings: [],
  error: null,
}

export function ProductionCard({
  state,
  running,
  topic,
  onStop,
}: {
  state: ProductionState
  running: boolean
  topic: string
  onStop: () => void
}) {
  const steps = state.steps ?? []
  const activeIdx = state.activeId ? steps.findIndex((s) => s.id === state.activeId) : -1

  return (
    <div className="rounded-xl border border-border bg-paper p-3">
      <div className="mb-2 flex items-center gap-2">
        <span className="min-w-0 flex-1 truncate text-[11px] font-medium text-ink">
          制作中:{topic}
        </span>
        {running && (
          <button
            onClick={onStop}
            title="停止(服务端会把当前这步跑完并保存)"
            className="flex h-5 w-5 shrink-0 items-center justify-center rounded text-muted-foreground transition-colors hover:bg-destructive/10 hover:text-destructive"
          >
            <Square className="h-3 w-3" />
          </button>
        )}
      </div>

      {steps.length === 0 ? (
        <div className="flex items-center gap-2 text-[11px] text-muted-foreground">
          <Loader2 className="h-3 w-3 animate-spin" />
          正在排计划…
        </div>
      ) : (
        <ol className="space-y-1">
          {steps.map((step, i) => {
            const status = state.done
              ? "done"
              : i < activeIdx
                ? "done"
                : i === activeIdx
                  ? running
                    ? "active"
                    : "stopped"
                  : "pending"
            return (
              <li key={step.id} className="flex items-center gap-2 text-[11px]">
                {status === "done" ? (
                  <Check className="h-3 w-3 shrink-0 text-sage" />
                ) : status === "active" ? (
                  <Loader2 className="h-3 w-3 shrink-0 animate-spin text-vermilion" />
                ) : status === "stopped" ? (
                  <TriangleAlert className="h-3 w-3 shrink-0 text-muted-foreground" />
                ) : (
                  <CircleDashed className="h-3 w-3 shrink-0 text-muted-foreground/50" />
                )}
                <span
                  className={cn(
                    status === "done" && "text-muted-foreground line-through decoration-border",
                    status === "active" && "font-medium text-ink",
                    (status === "pending" || status === "stopped") && "text-muted-foreground",
                  )}
                >
                  {step.label}
                </span>
                {/* 当前步骤的细粒度讯息(「正在生成 12 张插画…」) */}
                {status === "active" && state.message && (
                  <span className="min-w-0 flex-1 truncate text-[10px] text-muted-foreground">
                    {state.message}
                  </span>
                )}
              </li>
            )
          })}
        </ol>
      )}

      {state.warnings.length > 0 && (
        <ul className="mt-2 space-y-0.5 border-t border-border/60 pt-1.5">
          {state.warnings.slice(-4).map((w, i) => (
            <li key={i} className="text-[10px] leading-relaxed text-amber-600 dark:text-amber-500">
              {w}
            </li>
          ))}
        </ul>
      )}
      {state.error && (
        <p className="mt-2 border-t border-border/60 pt-1.5 text-[10px] leading-relaxed text-destructive">
          {state.error}
        </p>
      )}
      {state.done && !state.error && (
        <p className="mt-2 border-t border-border/60 pt-1.5 text-[10px] text-sage">
          全部完成 —— 右边可以直接播;哪里不满意继续跟我说。
        </p>
      )}
    </div>
  )
}
