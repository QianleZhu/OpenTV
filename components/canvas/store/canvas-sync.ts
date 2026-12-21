import { EditConflict } from "@/lib/canvas/merge-fields"
import { rebase } from "@/lib/canvas/rebase"
import { mergeGraph, type Graph } from "@/lib/canvas/delta"
import { refresh as refreshStoryboard } from "../nodes/storyboard-store"
import type { createCanvasStore } from "./canvas-store"
import { canvasJournal, type Draft } from "./canvas-journal"
import { append, delta, dirty, empty, restored } from "./pending-diff"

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
  const initial = store.getState()
  let confirmed: Graph = { nodes: initial.nodes, edges: initial.edges }
  let local: Timer | undefined
  let idle: Timer | undefined
  let limit: Timer | undefined
  let retry: Timer | undefined
  let attempts = 0
  let stopped = false
  let due = false
  let sending: Promise<boolean> | undefined
  let writing: Promise<void> = Promise.resolve()
  let ack: { id: string; version: string; graph: Graph } | undefined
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
        const draft = await journal.write(store.getState().version, changes, confirmed)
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

  // 与本地写入共用事务顺序，远端数据不增加业务修订号。
  async function reconcile(remote: Graph, version: string, committed: boolean) {
    await persist()
    const previous = store.getState()
    const operation = writing.then(async () => {
      const draft = await journal.reconcile(version, remote, committed)
      const flight = draft.inFlight ? mergeGraph(remote, draft.inFlight) : remote
      const pending = mergeGraph(flight, delta(draft.pending))
      // 事务期间产生的输入仍留在内存，保留远端已修改的其他字段。
      if (dirty(buffer.pending)) {
        const { change } = rebase(previous, delta(buffer.pending), pending)
        buffer.pending = {
          nodes: restored(pending.nodes, change.nodes),
          edges: restored(pending.edges, change.edges),
        }
      }
      const graph = mergeGraph(pending, delta(buffer.pending))
      const state = store.getState()
      const selected = new Set(state.selectedNodeIds)
      const nodes = graph.nodes.map(n => selected.has(n.id) ? { ...n, selected: true } : n)
      confirmed = remote
      store.setState({ nodes, edges: graph.edges, selectedNodeIds: nodes.filter(n => n.selected).map(n => n.id),
        version, saveStatus: "pending" })
      due = true
    })
    writing = operation
    await operation
  }

  // 只有已提交到 IndexedDB 的 inFlight 才能发送。
  async function drain(): Promise<boolean> {
    try {
      let retries = 0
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
            if (response.status === 409 && retries++ < 2) {
              const latest = await response.json().catch(() => null)
              if (latest?.graph && latest.version) {
                try {
                  await reconcile(latest.graph, latest.version, false)
                  continue
                } catch (error) {
                  store.getState().setConflictInfo({
                    id: error instanceof EditConflict ? error.id : undefined,
                    field: error instanceof EditConflict ? error.field : undefined,
                    remoteGraph: latest.graph,
                    remoteVersion: latest.version,
                  })
                  setSaveStatus("conflict")
                  return false
                }
              }
            }
            if (!response.ok) {
              setSaveStatus(response.status === 409 ? "conflict" : response.status === 401 ? "unauthorized" : "blocked")
              return false
            }
            const result = await response.json()
            if (!result.version || result.batchId !== inFlight.batchId) return backoff()
            if (result.latestVersion && result.graph) {
              try {
                await reconcile(result.graph, result.latestVersion, true)
                continue
              } catch (error) {
                store.getState().setConflictInfo({
                  id: error instanceof EditConflict ? error.id : undefined,
                  field: error instanceof EditConflict ? error.field : undefined,
                  remoteGraph: result.graph,
                  remoteVersion: result.latestVersion,
                })
                setSaveStatus("conflict")
                return false
              }
            }
            ack = { id: inFlight.batchId, version: result.version, graph: mergeGraph(confirmed, inFlight) }
          } catch {
            return backoff()
          }
        }
        // 确认落盘失败时保留 ack，下次仅重试本地事务。
        if (stopped) return false
        const draft = await journal.confirm(ack.id, ack.version)
        confirmed = ack.graph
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
      if (state.version && !draft.inFlight && draft.before) {
        try {
          await reconcile(confirmed, state.version, false)
          void flush()
        } catch (error) {
          store.getState().setConflictInfo({
            id: error instanceof EditConflict ? error.id : undefined,
            field: error instanceof EditConflict ? error.field : undefined,
            remoteGraph: confirmed,
            remoteVersion: state.version,
          })
          setSaveStatus("conflict")
        }
        return
      }
      if (state.version && draft.inFlight && draft.flightBase && draft.inFlight.batchId !== state.lastBatchId) {
        // 原批次可能已在更早版本提交，先用原编号查回执。
        setSaveStatus("pending")
        await flush()
        return
      }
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

  let events: EventSource | undefined
  let requested = false
  let checking = false

  // 本地有输入时交给保存流程三方合并，空闲时只更新视图，不产生新 PATCH。
  async function checkRemote() {
    const state = store.getState()
    if (!requested || checking || stopped || state.saveStatus !== "saved" ||
      state.nodes.some(n => n.dragging || n.resizing)) return
    requested = false
    checking = true
    try {
      const response = await fetch(`/api/projects/${projectId}/canvas`, { cache: "no-store" })
      if (!response.ok) return
      const { graph, version } = await response.json() as { graph: Graph; version: string }
      const current = store.getState()
      if (stopped || !graph || !version || (current.version && current.version >= version)) return
      if (current.saveStatus !== "saved" || current.nodes.some(n => n.dragging || n.resizing)) {
        requested = true
        return
      }
      const selected = new Set(current.selectedNodeIds)
      const nodes = graph.nodes.map(n => selected.has(n.id) ? { ...n, selected: true } : n)
      confirmed = graph
      store.setState({ nodes, edges: graph.edges, version, selectedNodeIds: nodes.filter(n => n.selected).map(n => n.id) })
    } catch {
      // 网络恢复时由重新订阅或页面可见事件补查。
    } finally {
      checking = false
      if (requested) void checkRemote()
    }
  }

  // 连续事件合并成一次补查，跨版本只取最新快照。
  function requestCheck() {
    if (document.hidden) return
    requested = true
    void checkRemote()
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
      else if (requested && state.saveStatus === "saved") void checkRemote()
    })
    window.addEventListener("online", resume)
    if (typeof EventSource !== "undefined") {
      events = new EventSource(`/api/projects/${projectId}/canvas/events`)
      events.addEventListener("check", requestCheck)
      events.addEventListener("canvas.changed", requestCheck)
      events.addEventListener("storyboard.changed", event => {
        try {
          const data = JSON.parse((event as MessageEvent).data) as { scriptNodeId?: string }
          if (data.scriptNodeId) void refreshStoryboard(data.scriptNodeId)
        } catch { /* 忽略格式异常的通知 */ }
      })
      document.addEventListener("visibilitychange", requestCheck)
    }
  }

  // 冲突决策：保留本地编辑，按最新远端版本提交当前整图，不丢失用户草稿。
  async function keepLocal() {
    const state = store.getState()
    const current = await fetch(`/api/projects/${projectId}/canvas`, { cache: "no-store" })
    if (!current.ok) return false
    const latest = (await current.json()) as { version?: string | null }
    const localGraph: Graph = { nodes: state.nodes, edges: state.edges }
    const response = await fetch(`/api/projects/${projectId}/canvas`, {
      method: "PUT",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ graph: localGraph, baseVersion: latest.version ?? state.conflictInfo?.remoteVersion ?? null }),
    })
    if (!response.ok) return false
    const saved = (await response.json()) as { version?: string }
    await writing.catch(() => {})
    buffer.pending = empty()
    await journal.clear()
    confirmed = localGraph
    store.setState({ version: saved.version ?? latest.version ?? state.version, saveStatus: "saved", conflictInfo: null })
    return true
  }

  // 冲突决策：采用服务器最新版本，无需整页刷新即可继续编辑。
  async function adoptRemote() {
    const response = await fetch(`/api/projects/${projectId}/canvas`, { cache: "no-store" })
    if (!response.ok) return false
    const latest = (await response.json()) as { graph?: Graph; version?: string | null }
    if (!latest.graph) return false
    await writing.catch(() => {})
    buffer.pending = empty()
    await journal.clear()
    confirmed = latest.graph
    store.setState({
      nodes: latest.graph.nodes,
      edges: latest.graph.edges,
      selectedNodeIds: [],
      version: latest.version ?? null,
      saveStatus: "saved",
      conflictInfo: null,
    })
    return true
  }

  // 退出时尽量提交最后一批本地变更，停止网络调度。
  function stop(discard = false) {
    stopped = true
    unsubscribe()
    events?.close()
    document.removeEventListener("visibilitychange", requestCheck)
    window.removeEventListener("online", resume)
    clearTimeout(retry)
    cancelTimers()
    const finish = discard ? writing.catch(() => {}).then(() => journal.clear()) : persist().catch(() => {})
    return finish.finally(() => {
      release()
      return journal.close()
    })
  }

  return { start, stop, flush, keepLocal, adoptRemote, journal }
}
