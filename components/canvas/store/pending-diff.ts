import type { Edge, Node } from "@xyflow/react"
import { persistent, type Changes, type Delta } from "@/lib/canvas/delta"

type Mutation<T> = { existedBefore: boolean; current: T | null }
type Part<T> = { items: Map<string, Mutation<T>>; order?: string[] }
export type Pending = { nodes: Part<Node>; edges: Part<Edge> }

/// 内存和 IndexedDB 使用相同的可结构化克隆格式。
export function empty(): Pending {
  return { nodes: { items: new Map() }, edges: { items: new Map() } }
}

/// 只遍历受影响的记录，保留首次触碰时的存在状态。
function put<T>(part: Part<T>, id: string, existed: boolean, current: T | null) {
  const existedBefore = part.items.get(id)?.existedBefore ?? existed
  if (!existedBefore && !current) part.items.delete(id)
  else part.items.set(id, { existedBefore, current })
  if (!part.items.size) delete part.order
}

/// 顺序插入或删除后同 ID 重建时，服务端不能只靠 upsert 顺序复原。
export function record<T extends Node | Edge>(part: Part<T>, id: string, existed: boolean, item: T | null, list?: T[], reorder = false) {
  const previous = part.items.get(id)
  put(part, id, existed, item && persistent(item))
  if (list && part.items.size && (part.order || reorder || previous?.current === null)) {
    part.order = list.map(n => n.id)
  }
}

/// 本地事务之间可以抵消，已发往服务端的批次必须单独确认。
function combine<T extends Node | Edge>(base: Part<T>, next: Part<T>) {
  for (const [id, value] of next.items) put(base, id, value.existedBefore, value.current)
  if (next.order && base.items.size) base.order = next.order
  else if (base.order) {
    const ids = new Set(base.order)
    for (const [id, value] of next.items) {
      if (value.current) ids.add(id)
      else ids.delete(id)
    }
    base.order = [...ids]
  }
}

/// 将后发生的变化并入较早批次。
export function append(base: Pending, next: Pending) {
  combine(base.nodes, next.nodes)
  combine(base.edges, next.edges)
  return base
}

/// 仅在构造固定批次时生成传输数组。
function changes<T>(part: Part<T>): Changes<T> {
  const result: Changes<T> = { upsert: [], remove: [], order: part.order }
  for (const [id, value] of part.items) {
    if (value.current) result.upsert.push(value.current)
    else result.remove.push(id)
  }
  return result
}

/// 返回当前批次的节点与边。
export function delta(pending: Pending): Delta {
  return { nodes: changes(pending.nodes), edges: changes(pending.edges) }
}

/// 仅有选中或测量变化时不启动保存。
export function dirty(pending: Pending) {
  return Boolean(pending.nodes.items.size || pending.edges.items.size)
}

// 将重放结果恢复为可继续编辑的草稿，依据新基线判定新增和删除。
export function restored<T extends Node | Edge>(records: T[], change: Changes<T>): Part<T> {
  const existing = new Set(records.map(item => item.id))
  const part: Part<T> = { items: new Map(), order: change.order }
  for (const id of change.remove) put(part, id, true, null)
  for (const item of change.upsert) put(part, item.id, existing.has(item.id), item)
  return part
}
