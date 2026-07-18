// 自由搭建工作流的确定性布局:把图按拓扑分层排成「从左到右的列」,列内按上游重心排序
// 减少连线交叉。Agent 只负责给出图「结构」(节点 + 连线),坐标一律由此函数生成——
// 避免节点全堆在一起。预设图有手写坐标,不走这里。

import { getNodeType } from "./node-catalog"
import type { WorkflowGraph } from "./graph"

const COL_GAP = 340 // 列间距(x)
const ROW_GAP = 44 // 同列相邻节点的垂直间隙
const HEADER_H = 56 // 节点表头高度
const PORT_ROW_H = 34 // 每个端口行高度
const BODY_PAD = 28 // 节点上下内边距 + 素材预览余量

/// 估算节点高度(用于同列堆叠不重叠):表头 + 端口行 + 内边距。
/// 端口数取静态最大值(高估无害,宁可多留空隙也不重叠)。
function estimateHeight(nodeType: string): number {
  const def = getNodeType(nodeType)
  const rows = def ? Math.max(def.inputs.length, def.outputs.length, 1) : 1
  return HEADER_H + rows * PORT_ROW_H + BODY_PAD
}

/// 按拓扑最长路径分层、列内重心排序,重写所有节点坐标。edges 原样返回。
export function autoLayout(graph: WorkflowGraph): WorkflowGraph {
  const ids = graph.nodes.map((n) => n.id)
  const index = new Map(ids.map((id, i) => [id, i])) // 原始顺序,稳定 tie-break
  const typeOf = new Map(graph.nodes.map((n) => [n.id, n.type]))
  const preds = new Map<string, string[]>(ids.map((id) => [id, []]))
  const adj = new Map<string, string[]>(ids.map((id) => [id, []]))
  const indeg = new Map<string, number>(ids.map((id) => [id, 0]))
  for (const e of graph.edges) {
    if (!preds.has(e.target) || !adj.has(e.source)) continue
    preds.get(e.target)!.push(e.source)
    adj.get(e.source)!.push(e.target)
    indeg.set(e.target, (indeg.get(e.target) ?? 0) + 1)
  }

  // 拓扑最长路径分层:layer[t] = max(layer[t], layer[source] + 1)
  const layer = new Map<string, number>(ids.map((id) => [id, 0]))
  const remaining = new Map(indeg)
  const placed = new Set<string>()
  let frontier = ids.filter((id) => (remaining.get(id) ?? 0) === 0)
  while (frontier.length) {
    const next: string[] = []
    for (const id of frontier) {
      placed.add(id)
      for (const t of adj.get(id) ?? []) {
        layer.set(t, Math.max(layer.get(t) ?? 0, (layer.get(id) ?? 0) + 1))
        remaining.set(t, (remaining.get(t) ?? 1) - 1)
        if (remaining.get(t) === 0) next.push(t)
      }
    }
    frontier = next
  }
  // 理论上图已过校验(DAG);万一有环,未入拓扑者按原序补到末列,不至于崩
  let maxLayer = 0
  for (const l of layer.values()) if (l > maxLayer) maxLayer = l
  for (const id of ids) if (!placed.has(id)) layer.set(id, ++maxLayer)

  // 按层分组
  const byLayer = new Map<number, string[]>()
  for (const id of ids) {
    const l = layer.get(id) ?? 0
    const bucket = byLayer.get(l)
    if (bucket) bucket.push(id)
    else byLayer.set(l, [id])
  }

  const yOf = new Map<string, number>()
  const pos = new Map<string, { x: number; y: number }>()
  const bary = (id: string): number => {
    const ys = (preds.get(id) ?? [])
      .map((p) => yOf.get(p))
      .filter((v): v is number => v !== undefined)
    return ys.length ? ys.reduce((s, v) => s + v, 0) / ys.length : Number.POSITIVE_INFINITY
  }

  for (const l of [...byLayer.keys()].sort((a, b) => a - b)) {
    const group = byLayer.get(l)!
    // 第 0 列按原序;其后按「已放置的上游平均 y」排(重心法,减少连线交叉),无上游者沉底
    group.sort((a, b) =>
      l === 0 ? index.get(a)! - index.get(b)! : bary(a) - bary(b) || index.get(a)! - index.get(b)!,
    )
    let cursor = 0
    for (const id of group) {
      yOf.set(id, cursor)
      pos.set(id, { x: l * COL_GAP, y: cursor })
      cursor += estimateHeight(typeOf.get(id) ?? "") + ROW_GAP
    }
  }

  return {
    nodes: graph.nodes.map((n) => ({ ...n, position: pos.get(n.id) ?? { x: 0, y: 0 } })),
    edges: graph.edges,
  }
}
