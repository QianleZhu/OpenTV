import { mergeGraph } from "@/lib/canvas/delta"
import type { createCanvasStore } from "./canvas-store"
import { canvasJournal, type Draft } from "./canvas-journal"
import { append, delta, dirty, empty } from "./pending-diff"

type Store = ReturnType<typeof createCanvasStore>
type Timer = ReturnType<typeof setTimeout>

/// 服务限流时服从 Retry-After，其余临时故障用带抖动的指数退避。
function delay(attempt: number, header?: string | null) {
  if (header) {
    const ms = Number.isFinite(+header) ? Number(header) * 1000 : Date.parse(header) - Date.now()
    if (ms >= 0) return ms
  }
  return Math.min(30000, 2000 * 2 ** attempt) * (0.8 + Math.random() * 0.4)
}

/// 每个项目只运行一个同步器。本地事务独立排队，慢网络不会阻塞后续编辑落盘。
export function createCanvasSync(store: Store) {
  const { userId, projectId, buffer, setSaveStatus } = store.getState()
  const key = JSON.stringify([userId, projectId])
  const journal = canvasJournal(key)
  let local: Timer | undefined
  let idle: Timer | undefined
  let limit: Timer | undefined
  let retry: Timer | undefined
  let attempts = 0
  let stopped = false
  let due = false
  let sending: Promise<boolean> | undefined
  let writing: Promise<void> = Promise.resolve()
  let ack: { id: string; version: string } | undefined
  let unsubscribe = () => {}
  let release = () => {}

  // 两个触发器共用一个提交时刻。
  function cancelTimers() {
    clearTimeout(idle)
    clearTimeout(limit)
    limit = undefined
  }

  // 事务期间的新编辑进入新 Map；失败时按原时间顺序接回。
  function persist() {
    clearTimeout(local)
    local = undefined
    writing = writing.catch(() => {}).then(async () => {
      if (!dirty(buffer.pending)) return
      const changes = buffer.pending
      buffer.pending = empty()
      try {
        const draft = await journal.write(store.getState().version, changes)
        if (!dirty(draft.pending) && !draft.inFlight && !dirty(buffer.pending)) {
          cancelTimers()
          setSaveStatus("saved")
        } else if (store.getState().saveStatus === "localError") {
          // 本地写入恢复后放行云端同步，补上慢事务期间已到期的调度。
          setSaveStatus("pending")
          if (due && !retry) void send()
        }
      } catch (error) {
        buffer.pending = append(changes, buffer.pending)
        setSaveStatus("localError")
        throw error
      }
    })
    return writing
  }

  // 只响应业务动作，选择、测量、面板开关均不触发保存。
  function changed() {
    const status = store.getState().saveStatus
    if (!["blocked", "unauthorized", "conflict", "localError", "failed"].includes(status)) setSaveStatus("pending")
    local ??= setTimeout(() => void persist().catch(() => {}), 200)
    clearTimeout(idle)
    idle = setTimeout(schedule, 800)
    limit ??= setTimeout(schedule, 5000)
  }

  // 有重试等待时，普通编辑不能缩短退避。
  function schedule() {
    cancelTimers()
    due = true
    if (!retry) void send()
  }

  // 发送失败始终保留固定请求体。网络恢复和定时重试共用入口。
  function backoff(header?: string | null) {
    setSaveStatus("failed")
    if (!stopped) retry = setTimeout(resume, delay(attempts++, header))
    return false
  }

  // 只有已提交到 IndexedDB 的 inFlight 才能发送。
  async function drain(): Promise<boolean> {
    try {
      do {
        due = false
        cancelTimers()
        await persist()
        if (stopped) return false
        if (!ack) {
          const { inFlight } = await journal.prepare(store.getState().version)
          if (!inFlight) {
            if (!dirty(buffer.pending) && !limit) setSaveStatus("saved")
            return true
          }
          if (stopped) return false
          setSaveStatus("saving")
          try {
            const response = await fetch(`/api/projects/${projectId}/canvas`, {
              method: "PATCH",
              headers: { "Content-Type": "application/json", "x-canvas-user": userId },
              body: JSON.stringify(inFlight),
              signal: AbortSignal.timeout(30000),
            })
            if (response.status === 429) return backoff(response.headers.get("Retry-After"))
            if (response.status >= 500 || response.status === 408) return backoff()
            if (!response.ok) {
              setSaveStatus(response.status === 409 ? "conflict" : response.status === 401 ? "unauthorized" : "blocked")
              return false
            }
            const result = await response.json()
            if (!result.version || result.batchId !== inFlight.batchId) return backoff()
            ack = { id: inFlight.batchId, version: result.version }
          } catch {
            return backoff()
          }
        }
        // 确认落盘失败时保留 ack，下次仅重试本地事务。
        if (stopped) return false
        const draft = await journal.confirm(ack.id, ack.version)
        // 重试原批会清掉旧计时器，已落盘的下一批仍须续传。
        if (dirty(draft.pending) && !limit) due = true
        const pending = dirty(draft.pending) || dirty(buffer.pending) || Boolean(limit) || due
        setSaveStatus(pending ? "pending" : "saved", ack.version)
        ack = undefined
        attempts = 0
      } while (due && !stopped)
      return true
    } catch {
      setSaveStatus("localError")
      return false
    }
  }

  // 任意数量的同时触发都复用在途 Promise。
  function send() {
    if (sending) return sending
    if (stopped || ["conflict", "blocked", "unauthorized", "readonly", "localError"].includes(store.getState().saveStatus)) {
      return Promise.resolve(false)
    }
    sending = drain().finally(() => { sending = undefined })
    return sending
  }

  // 在线事件只唤醒等待中的网络重试。
  function resume() {
    if (!retry) return
    clearTimeout(retry)
    retry = undefined
    void send()
  }

  // 返回工作区时连同在途期间新增的编辑一起等待。
  async function flush(manual = false) {
    if (manual) {
      clearTimeout(retry)
      retry = undefined
      if (["localError", "blocked", "unauthorized"].includes(store.getState().saveStatus)) setSaveStatus("pending")
    }
    while (!stopped && store.getState().saveStatus !== "saved") {
      if (retry || !(await send())) return false
    }
    return !stopped
  }

  // 检查原批是否已经写入，只有同一基线上的草稿才可继续提交。
  async function restore(draft: Draft) {
    const state = store.getState()
    if (draft.baseVersion !== state.version) {
      if (!state.version || !draft.inFlight || draft.inFlight.batchId !== state.lastBatchId) {
        setSaveStatus("conflict")
        return
      }
      draft = await journal.confirm(draft.inFlight.batchId, state.version)
    }
    if (stopped || (!draft.inFlight && !dirty(draft.pending))) return
    const base = { nodes: state.nodes, edges: state.edges }
    const graph = mergeGraph(draft.inFlight ? mergeGraph(base, draft.inFlight) : base, delta(draft.pending))
    store.setState({ ...graph, selectedNodeIds: graph.nodes.filter(n => n.selected).map(n => n.id), saveStatus: "pending" })
    void flush()
  }

  // 支持 Web Locks 的浏览器中，同一用户的第二个标签页不参与草稿写入。
  async function start() {
    // 严格模式会同步卸载再挂载，已销毁的实例不能占用新实例的锁。
    await Promise.resolve()
    if (stopped) return
    if (navigator.locks) {
      const acquired = await new Promise<boolean>((resolve, reject) => {
        void navigator.locks.request("canvas:" + key, { ifAvailable: true }, lock => {
          resolve(Boolean(lock))
          if (lock && !stopped) return new Promise<void>(done => { release = done })
        }).catch(reject)
      })
      if (!acquired) {
        setSaveStatus("readonly")
        return
      }
    }
    if (stopped) return
    const draft = await journal.read()
    if (stopped) return
    if (draft) await restore(draft)
    if (stopped || store.getState().saveStatus === "conflict") return
    unsubscribe = store.subscribe((state, prev) => {
      if (state.revision !== prev.revision) changed()
    })
    window.addEventListener("online", resume)
  }

  // 退出时尽量提交最后一批本地变更，停止网络调度。
  function stop(discard = false) {
    stopped = true
    unsubscribe()
    window.removeEventListener("online", resume)
    clearTimeout(retry)
    cancelTimers()
    const finish = discard ? writing.catch(() => {}).then(() => journal.clear()) : persist().catch(() => {})
    return finish.finally(() => {
      release()
      return journal.close()
    })
  }

  return { start, stop, flush, journal }
}
