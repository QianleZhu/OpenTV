"use client"

// 运行进度观测:管理 EventSource 生命周期,把 SSE 快照+增量合并成
// { run, steps } 状态。断线由 EventSource 自动重连,服务端重连必发快照兜底。

import { useEffect, useState } from "react"

export type RunState = {
  status: string
  progress: number
  error?: string | null
}

export type StepState = {
  status: string
  output?: unknown
  error?: string | null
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
): RunObservation {
  const [observation, setObservation] = useState<RunObservation>(
    initial ?? { run: null, steps: {} },
  )

  useEffect(() => {
    if (!runId) return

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
            output: step.output,
            error: step.error,
          }
        }
        setObservation({ run, steps })
        if (TERMINAL.has(run.status)) source.close()
      } else if (event.type === "step") {
        const nodeId = event.nodeId as string
        setObservation((prev) => ({
          ...prev,
          steps: {
            ...prev.steps,
            [nodeId]: {
              status: event.status as string,
              output: event.output ?? prev.steps[nodeId]?.output,
              error: (event.error as string | null) ?? null,
            },
          },
        }))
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
  }, [runId])

  return observation
}
