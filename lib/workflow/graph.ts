// 工作流图的 JSON 结构与语义校验。
// 画布（手动拖拽）与 Agent（对话搭建）写的是同一张图；两边都必须通过这里的校验。
// 端口类型校验在应用层对着节点目录注册表做，不靠数据库外键。
// 详见 docs/specs/2026-06-29-content-engine-design.md §2.3。

import { z } from "zod"
import {
  canConnect,
  getNodeType,
  isPortVisible,
  resolvePortType,
  type NodeTypeDef,
} from "./node-catalog"

export const graphNodeSchema = z.object({
  id: z.string().min(1),
  type: z.string().min(1),
  config: z.record(z.string(), z.unknown()).optional(),
  position: z.object({ x: z.number(), y: z.number() }).optional(),
})

export const graphEdgeSchema = z.object({
  id: z.string().min(1),
  source: z.string().min(1),
  sourcePort: z.string().min(1),
  target: z.string().min(1),
  targetPort: z.string().min(1),
})

export const workflowGraphSchema = z.object({
  nodes: z.array(graphNodeSchema),
  edges: z.array(graphEdgeSchema),
})

export type GraphNode = z.infer<typeof graphNodeSchema>
export type GraphEdge = z.infer<typeof graphEdgeSchema>
export type WorkflowGraph = z.infer<typeof workflowGraphSchema>

export type GraphValidationResult =
  | { ok: true }
  | { ok: false; errors: string[] }

/// 节点规则：节点类型必须存在于节点目录
function checkNode(node: GraphNode): string | null {
  return getNodeType(node.type)
    ? null
    : `节点 ${node.id} 使用了未知节点类型 "${node.type}"`
}

/// 在已声明的端口列表中找到边引用的端口
function findPort(ports: NodeTypeDef["inputs"], name: string) {
  return ports.find((port) => port.name === name)
}

/// 边规则：两端节点存在 → 两端端口已声明 → 端口类型匹配。
/// 返回第一条违规信息；两端节点类型未知时返回 null（已由节点规则报过）。
function checkEdge(
  edge: GraphEdge,
  nodeById: Map<string, GraphNode>,
): string | null {
  const sourceNode = nodeById.get(edge.source)
  if (!sourceNode) return `连线 ${edge.id} 的源节点 "${edge.source}" 不存在`
  const targetNode = nodeById.get(edge.target)
  if (!targetNode) return `连线 ${edge.id} 的目标节点 "${edge.target}" 不存在`

  const sourceDef = getNodeType(sourceNode.type)
  const targetDef = getNodeType(targetNode.type)
  if (!sourceDef || !targetDef) return null

  const outPort = findPort(sourceDef.outputs, edge.sourcePort)
  if (!outPort) {
    return `连线 ${edge.id} 的源端口 "${edge.sourcePort}" 在节点 ${edge.source} 上不存在`
  }
  const inPort = findPort(targetDef.inputs, edge.targetPort)
  if (!inPort) {
    return `连线 ${edge.id} 的目标端口 "${edge.targetPort}" 在节点 ${edge.target} 上不存在`
  }

  // 端口在当前配置下必须存在(如 Agent 关掉 JSON 后结构化输出端口就不该再有连线)
  if (!isPortVisible(outPort, sourceNode.config)) {
    return `连线 ${edge.id} 的源端口 "${edge.sourcePort}" 在当前配置下不可用`
  }
  if (!isPortVisible(inPort, targetNode.config)) {
    return `连线 ${edge.id} 的目标端口 "${edge.targetPort}" 在当前配置下不可用`
  }

  const outType = resolvePortType(outPort, sourceNode.config)
  const inType = resolvePortType(inPort, targetNode.config)
  return canConnect(outType, inType)
    ? null
    : `连线 ${edge.id} 类型不匹配：${outType} → ${inType}`
}

/// 扇入规则：一个输入端口最多一条入边(输出端口可扇出任意多条,无需限制)
function checkFanIn(edges: GraphEdge[]): string[] {
  const seen = new Map<string, GraphEdge>()
  const errors: string[] = []
  for (const edge of edges) {
    const inputKey = `${edge.target}:${edge.targetPort}`
    const occupied = seen.get(inputKey)
    if (occupied) {
      errors.push(
        `节点 ${edge.target} 的输入端口 "${edge.targetPort}" 已被连线 ${occupied.id} 占用,连线 ${edge.id} 不允许(一个输入只能连一个输出)`,
      )
    } else {
      seen.set(inputKey, edge)
    }
  }
  return errors
}

/// 必填输入未连线检查(独立于 validateGraph)。validateGraph 只管「已有连线合法」,
/// 不管「必要输入是否连上」——所以像图生视频的 prompt 悬空也能过校验、跑起来却是空的。
/// 规则:节点某输入端口 required 且当前 config 下可见,却没有入边 → 悬空。
/// 只在 Agent 搭建 / 触发运行时用(手动画布存草稿允许半成品,不走这里)。
export function findDanglingRequiredInputs(graph: WorkflowGraph): string[] {
  const connected = new Set(graph.edges.map((edge) => `${edge.target}:${edge.targetPort}`))
  const errors: string[] = []
  for (const node of graph.nodes) {
    const def = getNodeType(node.type)
    if (!def) continue
    for (const port of def.inputs) {
      if (!port.required) continue
      if (!isPortVisible(port, node.config)) continue
      if (connected.has(`${node.id}:${port.name}`)) continue
      errors.push(
        `节点 ${node.id}(${def.label}) 的必填输入 "${port.name}" 未连线——该输入没有配置兜底,` +
          `值只能由上游连线提供,请接一个来源(如 agent/script 的文本输出)`,
      )
    }
  }
  return errors
}

/// 某节点的全部传递下游节点 id(不含自身):沿出边 BFS。
/// 人工微调重跑用——当前节点输出变了,所有下游都得重跑。
export function descendantNodeIds(graph: WorkflowGraph, nodeId: string): Set<string> {
  const outgoing = new Map<string, string[]>()
  for (const edge of graph.edges) {
    const list = outgoing.get(edge.source) ?? []
    list.push(edge.target)
    outgoing.set(edge.source, list)
  }
  const result = new Set<string>()
  const queue = [nodeId]
  while (queue.length > 0) {
    const current = queue.shift()!
    for (const next of outgoing.get(current) ?? []) {
      if (next === nodeId || result.has(next)) continue // 防环重复
      result.add(next)
      queue.push(next)
    }
  }
  return result
}

/// 语义校验：逐节点、逐边应用上述规则，汇总全部违规而非遇错即停
export function validateGraph(graph: WorkflowGraph): GraphValidationResult {
  const nodeById = new Map(graph.nodes.map((node) => [node.id, node]))

  const errors = [
    ...graph.nodes.map(checkNode),
    ...graph.edges.map((edge) => checkEdge(edge, nodeById)),
    ...checkFanIn(graph.edges),
  ].filter((error): error is string => error !== null)

  return errors.length === 0 ? { ok: true } : { ok: false, errors }
}
