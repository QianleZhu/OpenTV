"use client"

// 制作进度卡片(todo 列表)。
//
// **步骤不是这里写死的** —— 服务端管线开工时先发一个 plan 事件(该视频类型声明的
// steps),这里只负责渲染 + 按 step 事件逐项点亮。将来接 Seedance 视频类型,
// 它声明自己的一份 steps,这张卡片一行不用改。
import { Check, CircleDashed, Loader2, Square, TriangleAlert } from "lucide-react"
import { cn } from "@/lib/utils"

export interface ProductionState {
  /// 服务端 plan 事件给的步骤(带 phase 归属);null = 还没收到计划(刚发起)
  steps: { id: string; label: string; phase?: string }[] | null
  /// 当前激活的步骤 id。按 plan 顺序,它之前的全算完成
  activeId: string | null
  /// 已跑完的阶段(phaseDone 事件累积)—— 分段模式下跨请求标完成靠它
  completedPhases: string[]
  /// 分段模式:这一段做完了,等用户确认后要进的下一段
  awaitingNext: string | null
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
  completedPhases: [],
  awaitingNext: null,
  done: false,
  message: null,
  warnings: [],
  error: null,
}

const PHASE_LABEL: Record<string, string> = {
  characters: "角色定妆",
  render: "生成插画",
  voice: "确认音色并生成配音",
}

export function ProductionCard({
  state,
  running,
  topic,
  onStop,
  onContinue,
}: {
  state: ProductionState
  running: boolean
  topic: string
  onStop: () => void
  /// 分段模式「继续」:发一条聊天消息让 Agent 走 continue_production —— 和打字走同一条路
  onContinue: () => void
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
            // 完成判定:整体完成 / 所在阶段已跑完(跨请求) / 排在当前激活步之前(同请求)
            const phaseDone = step.phase != null && state.completedPhases.includes(step.phase)
            const status = state.done || phaseDone
              ? "done"
              : i < activeIdx
                ? "done"
                : i === activeIdx
                  ? running
                    ? "active"
                    : state.awaitingNext
                      ? "done"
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
      {/* 分段闸门:这一段做完了,等人确认 —— 对话是审核界面,按钮只是「继续」的快捷方式 */}
      {!running && state.awaitingNext && !state.error && (
        <div className="mt-2 border-t border-border/60 pt-2">
          <p className="text-[10px] leading-relaxed text-ink">
            ⏸ 这一段做好了,看右边预览。满意就继续;要改就直接在下面说。
          </p>
          <button
            onClick={onContinue}
            className="mt-1.5 inline-flex items-center gap-1 rounded-md bg-ink px-2.5 py-1.5 text-[11px] font-medium text-paper transition-opacity hover:opacity-90"
          >
            继续:{PHASE_LABEL[state.awaitingNext] ?? state.awaitingNext}
          </button>
        </div>
      )}
    </div>
  )
}
