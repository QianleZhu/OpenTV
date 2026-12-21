import { openDB, type DBSchema } from "idb"
import { uid } from "@/lib/uid"
import { baseline, rebase } from "@/lib/canvas/rebase"
import { mergeGraph, type Graph, type Batch } from "@/lib/canvas/delta"
import { append, delta, dirty, empty, restored, type Pending } from "./pending-diff"

export type Draft = { baseVersion: string | null; pending: Pending; inFlight?: Batch; before?: Graph; flightBase?: Graph }
interface Journal extends DBSchema {
  drafts: { key: string; value: Draft }
}

/// 按用户和项目隔离，只在浏览器实际访问时打开数据库。
export function canvasJournal(key: string) {
  const db = openDB<Journal>("opentv-canvas", 1, {
    upgrade(database) { database.createObjectStore("drafts") },
  })

  // 事务完成后才能向网络层公布批次，避免请求发出却没有本地记录。
  async function edit(version: string | null, change: (draft: Draft) => void) {
    const tx = (await db).transaction("drafts", "readwrite")
    const done = tx.done
    try {
      const draft: Draft = await tx.store.get(key) ?? { baseVersion: version, pending: empty() }
      change(draft)
      if (draft.inFlight || dirty(draft.pending)) await tx.store.put(draft, key)
      else await tx.store.delete(key)
      await done
      return draft
    } catch (error) {
      await done.catch(() => {})
      throw error
    }
  }

  return {
    read: async () => (await db).get("drafts", key),
    clear: async () => (await db).delete("drafts", key),
    close: () => db.then(connection => connection.close()).catch(() => {}),
    // 只合并未发送的变化，重试中的请求体保持不变。
    write: (version: string | null, pending: Pending, confirmed: Graph) => edit(version, draft => {
      append(draft.pending, pending)
      // 在途之后的输入相对于已经应用该批次的图。
      const graph = draft.inFlight ? mergeGraph(confirmed, draft.inFlight) : confirmed
      draft.before = baseline(graph, delta(draft.pending))
    }),
    // 原批次已明确失败或收到历史回执，才允许替换请求体并分配新编号。
    reconcile: (version: string, remote: Graph, committed: boolean) => edit(version, draft => {
      let graph = remote
      if (draft.inFlight && !committed) {
        if (!draft.flightBase) throw new Error("缺少在途批次基线")
        const next = rebase(draft.flightBase, draft.inFlight, remote)
        draft.inFlight = { ...next.change, batchId: uid(), baseVersion: version }
        draft.flightBase = baseline(remote, next.change)
        graph = next.graph
      } else {
        delete draft.inFlight
        delete draft.flightBase
      }
      if (dirty(draft.pending)) {
        if (!draft.before) throw new Error("缺少草稿基线")
        const { change } = rebase(draft.before, delta(draft.pending), graph)
        draft.before = baseline(graph, change)
        draft.pending = {
          nodes: restored(graph.nodes, change.nodes),
          edges: restored(graph.edges, change.edges),
        }
      }
      draft.baseVersion = version
    }),
    prepare: (version: string | null) => edit(version, draft => {
      if (draft.inFlight || !dirty(draft.pending)) return
      draft.flightBase = draft.before
      delete draft.before
      draft.inFlight = { batchId: uid(), baseVersion: draft.baseVersion, ...delta(draft.pending) }
      draft.pending = empty()
    }),
    // 只确认本次返回的批次，新编辑保留在 pending。
    confirm: (batchId: string, version: string) => edit(version, draft => {
      if (draft.inFlight?.batchId !== batchId) throw new Error("待确认的画布批次已改变")
      draft.baseVersion = version
      delete draft.flightBase
      delete draft.inFlight
    }),
  }
}
