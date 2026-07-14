// 进程内运行事件注册表:引擎每次落库后 emit,SSE 路由 subscribe 后接到响应流。
// 进程内执行(D3)下引擎和 SSE 在同一进程,不需要跨进程发布;
// 将来搬进 worker 时,把这层换成 Redis pub/sub,接口不变。

import type { NodeActivity } from "../node-spec"

export type RunEvent =
  | {
      type: "run"
      status: string
      progress: number
      error?: string | null
    }
  | {
      type: "step"
      nodeId: string
      status: string
      output?: unknown
      error?: string | null
    }
  | {
      // 节点内部循环的一步活动(如 Agent 调了哪个工具);临时事件,不落库
      type: "activity"
      nodeId: string
      activity: NodeActivity
    }

type Listener = (event: RunEvent) => void

const listenersByRun = new Map<string, Set<Listener>>()

export function subscribeRunEvents(runId: string, listener: Listener) {
  let listeners = listenersByRun.get(runId)
  if (!listeners) {
    listeners = new Set()
    listenersByRun.set(runId, listeners)
  }
  listeners.add(listener)

  return () => {
    listeners.delete(listener)
    if (listeners.size === 0) listenersByRun.delete(runId)
  }
}

export function emitRunEvent(runId: string, event: RunEvent) {
  const listeners = listenersByRun.get(runId)
  if (!listeners) return
  for (const listener of listeners) listener(event)
}
