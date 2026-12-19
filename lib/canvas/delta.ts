import type { Edge, Node } from "@xyflow/react"

export type Changes<T> = { upsert: T[]; remove: string[]; order?: string[] }
export type Delta = { nodes: Changes<Node>; edges: Changes<Edge> }
export type Batch = Delta & { batchId: string; baseVersion: string | null }
export type Graph = { nodes: Node[]; edges: Edge[] }

/// React Flow 的测量和交互状态只在本页有效。
export function persistent<T extends Node | Edge>(record: T): T {
  const copy = { ...record }
  for (const key of ["selected", "dragging", "resizing", "measured"]) Reflect.deleteProperty(copy, key)
  return copy
}

/// 同 ID 完整替换，Map 保留已有顺序，避免脱组后旧 parentId 残留。
function mergeRecords<T extends Node | Edge>(base: T[], changes: Changes<T>) {
  const records = new Map(base.map(item => [item.id, item]))
  for (const id of changes.remove) records.delete(id)
  for (const item of changes.upsert) records.set(item.id, persistent(item))
  if (!changes.order) return [...records.values()]
  const ordered = new Set(changes.order)
  if (ordered.size !== records.size || [...ordered].some(id => !records.has(id))) throw new Error("画布顺序不完整")
  return Array.from(ordered, id => records.get(id)!)
}

/// 先合并节点再校验连线，允许一批创建整组分镜。
export function mergeGraph(graph: Graph, delta: Delta): Graph {
  const nodes = mergeRecords(graph.nodes, delta.nodes)
  const ids = new Set(nodes.map(n => n.id))
  const connected = (e: Edge) => ids.has(e.source) && ids.has(e.target)
  if (delta.edges.upsert.some(e => !connected(e))) throw new Error("连线端点不存在")
  const edges = mergeRecords(graph.edges.filter(connected), delta.edges)
  return { ...graph, nodes, edges }
}
