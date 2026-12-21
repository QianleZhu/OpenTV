import { useEffect } from "react"
import { refresh as refreshStoryboard } from "../nodes/storyboard-store"
import { useCanvasApi } from "../canvas-context"

export type MediaTask = {
  id: string
  requestId: string
  nodeId: string
  type: "image" | "video"
  status: string
  providerTaskId?: string
  stage: string
  error?: string
  result?: { url: string }
}

// 提交前持久化原请求，响应不明时只查回执，刷新不会自动消费积分。
export function useMediaTasks(flush: () => Promise<boolean>) {
  const store = useCanvasApi()
  useEffect(() => {
    const { projectId, userId } = store.getState()
    const url = `/api/projects/${projectId}/canvas/tasks`
    const prefix = `canvas-request:${projectId}:${userId}:`
    let disposed = false
    let timer: ReturnType<typeof setTimeout>
    let revision = 0
    let count = 0
    const waiting: Array<() => void> = []

    // 一张画布共用任务列表，活动任务完成后停止定时刷新。
    async function refresh() {
      const current = ++revision
      clearTimeout(timer)
      try {
        const response = await fetch(url, { cache: "no-store" })
        if (!response.ok) throw new Error()
        const { items } = await response.json() as { items: MediaTask[] }
        if (disposed || current !== revision) return
        const tasks: Record<string, MediaTask> = {}
        const candidates: Record<string, MediaTask[]> = {}
        for (const item of items) {
          tasks[item.nodeId] ??= item
          if ((item.status === "candidate" || item.status === "completed") && item.result?.url) {
            (candidates[item.nodeId] ??= []).push(item)
          }
          localStorage.removeItem(prefix + item.requestId)
        }
        const state = store.getState()
        const changed = new Set<string>()
        for (const task of Object.values(tasks)) {
          const script = state.graph.getNode(task.nodeId)?.data.scriptNodeId
          if (typeof script === "string" && task.status === "completed" && (state.tasks[task.nodeId]?.id !== task.id || state.tasks[task.nodeId]?.status !== "completed")) {
            changed.add(script)
          }
        }
        store.setState({ tasks, candidates })
        for (const script of changed) void refreshStoryboard(script)
        if (!items.some(t => ["queued", "running", "retrying"].includes(t.status))) return
      } catch {
        if (disposed || current !== revision) return
      }
      timer = setTimeout(refresh, 4000)
    }

    // 只限制 HTTP 提交并发，供应商执行由 Worker 负责。
    async function submitMedia(request: { requestId: string; nodeId: string; type: string; params: object }) {
      if (count >= 3) await new Promise<void>(resolve => waiting.push(resolve))
      count++
      try {
        if (disposed || !await flush() || disposed) throw new Error("画布尚未保存，未提交生成")
        const body = JSON.stringify(request)
        const key = prefix + request.requestId
        localStorage.setItem(key, body)
        let response: Response
        try {
          response = await fetch(url, { method: "POST", headers: { "Content-Type": "application/json" },
            body, signal: AbortSignal.timeout(30000) })
          if (response.status >= 500) throw new Error()
        } catch {
          response = await fetch(url + "?requestId=" + encodeURIComponent(request.requestId))
          if (!response.ok) throw new Error("受理状态待确认，请刷新任务列表")
        }
        const result = await response.json()
        localStorage.removeItem(key)
        if (!response.ok) throw new Error(result.error)
        if (!disposed) store.setState(s => ({ tasks: { ...s.tasks, [request.nodeId]: result } }))
      } finally {
        count--
        waiting.shift()?.()
        if (!disposed) void refresh()
      }
    }

    // 断线前没有收到确认的请求逐个查回执，不因最近列表翻页而再次提交。
    async function recoverRequests() {
      for (const key of Object.keys(localStorage).filter(key => key.startsWith(prefix))) {
        try {
          const response = await fetch(url + "?requestId=" + encodeURIComponent(key.slice(prefix.length)))
          if (response.ok) localStorage.removeItem(key)
          else if (response.status === 404) {
            const request = JSON.parse(localStorage.getItem(key) ?? "null")
            if (!request || disposed) continue
            store.setState(s => ({ tasks: { ...s.tasks, [request.nodeId]: {
              id: request.requestId, requestId: request.requestId, nodeId: request.nodeId, type: request.type,
              stage: "unconfirmed", status: "failed", error: "上次请求未受理，请确认后重新生成",
            } } }))
            localStorage.removeItem(key)
          }
        } catch {
          // 网络恢复后继续查原编号。
        }
      }
    }
    // 控制操作后统一回读，避免本地按钮状态覆盖 Worker 的进度。
    async function controlMedia(id: string, action: "cancel" | "resume" | "release") {
      try {
        const response = await fetch(url, { method: "PATCH", body: JSON.stringify({ id, action }) })
        if (!response.ok) throw new Error((await response.json()).error)
      } finally {
        await refresh()
      }
    }
    store.setState({ submitMedia, controlMedia })
    void refresh().then(recoverRequests)
    window.addEventListener("online", recoverRequests)
    window.addEventListener("online", refresh)
    const onTaskEvent = () => void refresh()
    let events: EventSource | undefined
    if (typeof EventSource !== "undefined") {
      events = new EventSource(`/api/projects/${projectId}/canvas/events`)
      events.addEventListener("task.changed", onTaskEvent)
    }
    return () => {
      disposed = true
      clearTimeout(timer)
      events?.close()
      window.removeEventListener("online", refresh)
      window.removeEventListener("online", recoverRequests)
    }
  }, [store, flush])
}
