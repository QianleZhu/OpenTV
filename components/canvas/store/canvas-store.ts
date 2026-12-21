import type { MediaTask } from "./use-media-tasks"
import { empty, record } from "./pending-diff"
import { createStore } from "zustand/vanilla"
import { addEdge, applyNodeChanges, applyEdgeChanges, type Node, type Edge, type Connection, type NodeChange, type EdgeChange } from "@xyflow/react"

/// 服务端提供初始图，后续编辑只读取当前项目的 Store。
export type CanvasGraph = {
  nodes: unknown[]
  edges: unknown[]
  viewport?: { x: number; y: number; zoom: number }
}

export type CanvasProject = {
  projectId: string
  projectName: string
  initialGraph: CanvasGraph
  userId: string
  lastBatchId?: string | null
  graphVersion?: string | null
}

type CanvasUI = {
  editId?: string
  agentOpen: boolean
  agentWidth: number
  assetLibOpen: boolean
  addOpen: boolean
  ctxMenu: { x: number; y: number } | null
  ctxView: "main" | "nodes"
}

export type SaveStatus = "localError" | "unauthorized" | "blocked" | "readonly" | "saved" | "pending" | "saving" | "failed" | "conflict"

export type ConflictInfo = {
  id?: string
  field?: string
  remoteVersion?: string
  remoteGraph?: { nodes: Node[]; edges: Edge[] }
}

type CanvasState = {
  tasks: Record<string, MediaTask>
  candidates: Record<string, MediaTask[]>
  controlMedia?: (id: string, action: "cancel" | "resume" | "release") => Promise<void>
  submitMedia?: (request: { requestId: string; nodeId: string; type: string; params: object }) => Promise<void>
  userId: string
  lastBatchId: string | null
  revision: number
  buffer: { pending: ReturnType<typeof empty> }
  conflictInfo: ConflictInfo | null
  setConflictInfo: (info: ConflictInfo | null) => void

  projectId: string
  projectName: string
  initialViewport: CanvasGraph["viewport"]
  nodes: Node[]
  edges: Edge[]
  selectedNodeIds: string[]
  ui: CanvasUI
  version: string | null
  saveStatus: SaveStatus
  setUI: (patch: Partial<CanvasUI>) => void
  setSaveStatus: (status: SaveStatus, version?: string) => void
  graph: {
    getNode: (id: string) => Node | undefined
    getNodes: () => Node[]
    getEdges: () => Edge[]
    onNodesChange: (changes: NodeChange[]) => void
    onEdgesChange: (changes: EdgeChange[]) => void
    onConnect: (connection: Connection) => void
    insertGraph: (items: Node | Node[], links?: Edge[]) => void
    updateNodeData: (id: string, patch: Record<string, unknown>) => void
    removeNode: (id: string) => void
    detachNode: (id: string, position: Node["position"]) => void
  }
}

/// 只在选择或结构变化时派生引用，避免拖动触发 Agent 面板更新。
function selection(nodes: Node[], previous: string[] = []) {
  const ids = nodes.filter(n => n.selected).map(n => n.id)
  return ids.length === previous.length && ids.every((id, i) => id === previous[i]) ? previous : ids
}

/// 每个画布拥有独立图、面板和保存进度。动作引用在实例存续期间保持稳定。
export function createCanvasStore({ projectId, projectName, initialGraph, graphVersion, userId, lastBatchId }: CanvasProject) {
  const nodes = (initialGraph.nodes ?? []) as Node[]
  const edges = (initialGraph.edges ?? []) as Edge[]
  const ui: CanvasUI = {
    agentOpen: true, agentWidth: 384, assetLibOpen: false, addOpen: false, ctxMenu: null, ctxView: "main",
  }
  // 私有批次只由业务写入和持久化调度器操作，视图不订阅 Map。
  const buffer = { pending: empty() }
  return createStore<CanvasState>()((set, get) => ({
    tasks: {}, candidates: {}, userId, lastBatchId: lastBatchId ?? null, revision: 0, buffer, conflictInfo: null,
    setConflictInfo: conflictInfo => set({ conflictInfo }),
    projectId, projectName, initialViewport: initialGraph.viewport,
    nodes, edges, selectedNodeIds: selection(nodes),
    ui, version: graphVersion ?? null, saveStatus: "saved",
    // 面板之间的联动在一次更新中完成。
    setUI: patch => set(state => ({ ui: { ...state.ui, ...patch } })),
    setSaveStatus: (saveStatus, version) => set(state => ({ saveStatus, version: version ?? state.version })),
    graph: {
      // 命令执行时读取最新图，避免异步回调捕获过期数组。
      getNode: id => get().nodes.find(n => n.id === id),
      getNodes: () => get().nodes,
      getEdges: () => get().edges,
      // React Flow 的交互变化仅在此应用一次。
      onNodesChange: changes => set(state => {
        // 单节点拖动只复制数组和目标节点，松手仍走完整的增量记录流程。
        const change = changes[0]
        if (changes.length === 1 && change.type === "position" && change.dragging) {
          const index = state.nodes.findIndex(node => node.id === change.id)
          if (index < 0) return state
          const node = state.nodes[index]
          const position = change.position ?? node.position
          if (node.dragging && node.position.x === position.x && node.position.y === position.y) return state
          const nodes = state.nodes.slice()
          nodes[index] = { ...node, position, dragging: true }
          return { nodes }
        }
        const nodes = applyNodeChanges(changes, state.nodes)
        const touched = new Set<string>()
        const structure = changes.some(c => c.type === "remove" || c.type === "add" || c.type === "replace")
        const resizing = changes.some(c => c.type === "dimensions" && c.resizing)
        const removed = new Set<string>()
        for (const c of changes) {
          if (c.type === "select" || resizing) continue
          if (c.type === "position" && c.dragging) continue
          if (c.type === "dimensions" && c.resizing !== false && !c.setAttributes) continue
          if (c.type === "remove") removed.add(c.id)
          touched.add(c.type === "add" ? c.item.id : c.id)
        }
        if (touched.size) {
          const before = new Set(state.nodes.map(n => n.id))
          const byId = new Map(nodes.map(n => [n.id, n]))
          const reorder = changes.some(c => c.type === "add" && c.index != null)
          for (const id of touched) record(buffer.pending.nodes, id, before.has(id), byId.get(id) ?? null, structure ? nodes : undefined, reorder)
        }
        // 删除事件可能来自键盘，保证相连的边也进入同一批。
        const edges = removed.size ? state.edges.filter(edge => {
          if (!removed.has(edge.source) && !removed.has(edge.target)) return true
          record(buffer.pending.edges, edge.id, true, null)
          return false
        }) : state.edges
        if (removed.size && buffer.pending.edges.order) buffer.pending.edges.order = edges.map(e => e.id)
        const keep = !structure && !changes.some(c => c.type === "select")
        return { nodes, edges, revision: state.revision + Number(touched.size > 0),
          selectedNodeIds: keep ? state.selectedNodeIds : selection(nodes, state.selectedNodeIds) }
      }),
      onEdgesChange: changes => set(state => {
        const edges = applyEdgeChanges(changes, state.edges)
        const mutations = changes.filter(c => c.type !== "select")
        for (const c of mutations) {
          const id = c.type === "add" ? c.item.id : c.id
          record(buffer.pending.edges, id, state.edges.some(e => e.id === id),
            edges.find(e => e.id === id) ?? null, edges, c.type === "add" && c.index != null)
        }
        return { edges, revision: state.revision + Number(mutations.length > 0) }
      }),
      onConnect: connection => set(state => {
        const edges = addEdge({ ...connection, type: "flow", zIndex: -1 }, state.edges)
        if (edges.length === state.edges.length) return state
        const edge = edges[edges.length - 1]
        record(buffer.pending.edges, edge.id, false, edge, edges)
        return { edges, revision: state.revision + 1 }
      }),
      // 批量建组时保留父子顺序，节点和关联边同时可见。
      insertGraph: (items, links = []) => set(state => {
        const nodes = state.nodes.concat(items)
        const edges = links.length ? state.edges.concat(links) : state.edges
        for (const n of Array.isArray(items) ? items : [items]) record(buffer.pending.nodes, n.id, false, n, nodes)
        for (const e of links) record(buffer.pending.edges, e.id, false, e, edges)
        return { nodes, edges, revision: state.revision + 1,
          selectedNodeIds: selection(nodes, state.selectedNodeIds) }
      }),
      // 生成完成时只更新仍存在的节点，保留等待期间的其他编辑。
      updateNodeData: (id, patch) => set(state => {
        const index = state.nodes.findIndex(n => n.id === id)
        if (index < 0) return state
        const nodes = state.nodes.slice()
        const node = nodes[index]
        nodes[index] = { ...node, data: { ...node.data, ...patch } }
        record(buffer.pending.nodes, id, true, nodes[index])
        return { nodes, revision: state.revision + 1 }
      }),
      // 业务删除同时清理连线和 Agent 的选择引用。
      removeNode: id => get().graph.onNodesChange([{ type: "remove", id }]),
      // 将脱组后的绝对坐标与父组解绑一起提交。
      detachNode: (id, position) => {
        const node = get().graph.getNode(id)
        if (node) get().graph.onNodesChange([{ type: "replace", id,
          item: { ...node, parentId: undefined, extent: undefined, position } }])
      },
    },
  }))
}
