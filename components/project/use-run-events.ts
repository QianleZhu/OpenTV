"use client"

// 运行进度观测:管理 EventSource 生命周期,把 SSE 快照+增量合并成
// { run, steps } 状态。断线由 EventSource 自动重连,服务端重连必发快照兜底。

import { useEffect, useState } from "react"
import type { NodeActivity } from "@/lib/workflow/node-catalog"

export type RunState = {
  status: string
  progress: number
  error?: string | null
}

export type StepState = {
  status: string
  /// 该节点装配好的输入(用于人工微调:展示 + 改后重跑)
  input?: unknown
  output?: unknown
  error?: string | null
  /// 节点内部循环的活动流(如 Agent 逐步调工具);临时,仅本次 SSE 连接期间累积
  activities?: NodeActivity[]
}

export type RunObservation = {
  run: RunState | null
  steps: Record<string, StepState>
}

const TERMINAL = new Set(["succeeded", "failed", "canceled"])

export function isRunActive(status: string | undefined | null) {
  return status === "queued" || status === "running"
}

export function useRunEvents(
  runId: string | null,
  initial?: RunObservation,
  /// 变化时强制重连(同一 runId 微调/续跑后,其 SSE 已在终态关闭,需重新订阅)
  epoch = 0,
): RunObservation {
  const [observation, setObservation] = useState<RunObservation>(
    initial ?? { run: null, steps: {} },
  )

  // 已结束的运行:服务端给的初始快照即最终态,切 tab 回来不必再开一次 SSE(省掉 events 请求)。
  // 仅首次观测(epoch===0)时跳过;续跑/重跑会 bump epoch,届时需要重新订阅。
  const initialTerminal = !!initial?.run && TERMINAL.has(initial.run.status)

  useEffect(() => {
    if (!runId) return
    if (initialTerminal && epoch === 0) return

    const source = new EventSource(`/api/runs/${runId}/events`)

    source.onmessage = (message) => {
      let event: Record<string, unknown>
      try {
        event = JSON.parse(message.data)
      } catch {
        return
      }

      if (event.type === "snapshot") {
        const run = event.run as RunState
        const steps: Record<string, StepState> = {}
        for (const step of (event.steps ?? []) as Array<
          { nodeId: string } & StepState
        >) {
          steps[step.nodeId] = {
            status: step.status,
            input: step.input,
            output: step.output,
            error: step.error,
          }
        }
        setObservation({ run, steps })
        if (TERMINAL.has(run.status)) source.close()
      } else if (event.type === "step") {
        const nodeId = event.nodeId as string
        const status = event.status as string
        setObservation((prev) => ({
          ...prev,
          steps: {
            ...prev.steps,
            [nodeId]: {
              status,
              input: prev.steps[nodeId]?.input,
              output: event.output ?? prev.steps[nodeId]?.output,
              error: (event.error as string | null) ?? null,
              // 新一轮 running 清空活动流,避免上次运行的残留;其余状态保留已收到的活动
              activities:
                status === "running" ? [] : prev.steps[nodeId]?.activities ?? [],
            },
          },
        }))
      } else if (event.type === "activity") {
        const nodeId = event.nodeId as string
        const activity = event.activity as NodeActivity
        setObservation((prev) => {
          const current = prev.steps[nodeId] ?? { status: "running" }
          return {
            ...prev,
            steps: {
              ...prev.steps,
              [nodeId]: {
                ...current,
                activities: [...(current.activities ?? []), activity],
              },
            },
          }
        })
      } else if (event.type === "run") {
        const status = event.status as string
        setObservation((prev) => ({
          ...prev,
          run: {
            status,
            progress: event.progress as number,
            error: (event.error as string | null) ?? null,
          },
        }))
        if (TERMINAL.has(status)) source.close()
      }
    }

    return () => source.close()
  }, [runId, epoch, initialTerminal])

  return observation
}
