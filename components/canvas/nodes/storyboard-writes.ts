import { useSyncExternalStore } from "react"

type Patch = Record<string, unknown>
type Job = { body: Patch; field?: "shot" | "asset"; id?: string }
type Queue = {
  jobs: Job[]
  sending?: Promise<void>
  timer?: ReturnType<typeof setTimeout>
  failed: boolean
  epoch: number
  projectId: string
  nodeId: string
}
const queues = new Map<string, Queue>()
const listeners = new Set<() => void>()

/// 按项目和脚本隔离，整组生成只等待本脚本的写入。
function getQueue(projectId: string, nodeId: string) {
  const key = JSON.stringify([projectId, nodeId])
  let q = queues.get(key)
  if (!q) {
    q = { jobs: [], failed: false, epoch: 0, projectId, nodeId }
    queues.set(key, q)
  }
  return q
}

/// 轮询开始和完成时比较本地写入代次，避免旧读覆盖乐观编辑。
export function storyboardEpoch(projectId: string, nodeId: string) {
  const q = getQueue(projectId, nodeId)
  return q.jobs.length ? null : q.epoch
}

/// 只通知保存状态订阅者。
function notify() {
  for (const listener of listeners) listener()
}

/// 同一脚本串行提交，失败保留队首以供重试。
function flush(q: Queue): Promise<void> {
  clearTimeout(q.timer)
  if (q.sending) return q.sending
  if (!q.jobs.length) return Promise.resolve()
  q.failed = false
  q.sending = (async () => {
    while (q.jobs.length) {
      const response = await fetch(`/api/projects/${q.projectId}/storyboard`, {
        method: "PATCH", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ nodeId: q.nodeId, ...q.jobs[0].body }),
        signal: AbortSignal.timeout(30000),
      })
      if (!response.ok) throw new Error("分镜保存失败，请重试")
      q.jobs.shift()
      q.epoch++
    }
  })().catch(error => {
    q.failed = true
    throw error
  }).finally(() => {
    q.sending = undefined
    notify()
  })
  return q.sending
}

/// 工作台结构操作立即提交，输入类操作只合并尚未发出的同一条记录。
export function writeStoryboard(projectId: string, nodeId: string, body: Patch, field?: "shot" | "asset") {
  const q = getQueue(projectId, nodeId)
  const id = field ? String(body[field + "Id"]) : undefined
  const last = q.jobs.at(-1)
  if (field && last?.field === field && last.id === id && (!q.sending || q.jobs.length > 1)) {
    last.body[field] = { ...last.body[field] as Patch, ...body[field] as Patch }
  } else {
    q.jobs.push({ body, field, id })
  }
  q.epoch++
  notify()
  if (!field) return flush(q)
  clearTimeout(q.timer)
  q.timer = setTimeout(() => void flush(q).catch(() => {}), 600)
  return Promise.resolve()
}

/// 生成前等待本脚本，离开时等待整个项目。
export async function flushStoryboards(projectId: string, nodeId?: string) {
  const active = [...queues.values()].filter(q => q.projectId === projectId && (!nodeId || q.nodeId === nodeId))
  await Promise.all(active.map(flush))
}

/// 只向工作区暴露当前项目的未确认状态。
export function storyboardStatus(projectId: string) {
  let pending = false
  for (const q of queues.values()) {
    if (q.projectId !== projectId) continue
    if (q.failed) return "failed"
    if (q.jobs.length) pending = true
  }
  return pending ? "pending" : "saved"
}

/// 分镜和图分别保存，在导航前统一检查。
export function useStoryboardStatus(projectId: string) {
  return useSyncExternalStore(cb => {
    listeners.add(cb)
    return () => { listeners.delete(cb) }
  }, () => storyboardStatus(projectId), () => "saved")
}
