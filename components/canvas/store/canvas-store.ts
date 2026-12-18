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
  graphVersion?: string | null
}

type CanvasUI = {
  agentOpen: boolean
  agentWidth: number
  assetLibOpen: boolean
  addOpen: boolean
  ctxMenu: { x: number; y: number } | null
  ctxView: "main" | "nodes"
}

type SaveStatus = "saved" | "pending" | "saving" | "failed" | "conflict"

type CanvasState = {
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
export function createCanvasStore({ projectId, projectName, initialGraph, graphVersion }: CanvasProject) {
  const nodes = (initialGraph.nodes ?? []) as Node[]
  const edges = (initialGraph.edges ?? []) as Edge[]
  const ui: CanvasUI = {
    agentOpen: true, agentWidth: 384, assetLibOpen: false, addOpen: false, ctxMenu: null, ctxView: "main",
  }
  return createStore<CanvasState>()((set, get) => ({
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
        const nodes = applyNodeChanges(changes, state.nodes)
        const keep = changes.every(c => c.type === "position" || c.type === "dimensions")
        return { nodes, selectedNodeIds: keep ? state.selectedNodeIds : selection(nodes, state.selectedNodeIds) }
      }),
      onEdgesChange: changes => set(state => ({ edges: applyEdgeChanges(changes, state.edges) })),
      onConnect: connection => set(state => ({
        edges: addEdge({ ...connection, type: "flow", zIndex: -1 }, state.edges),
      })),
      // 批量建组时保留父子顺序，节点和关联边同时可见。
      insertGraph: (items, links = []) => set(state => {
        const nodes = state.nodes.concat(items)
        return { nodes, edges: links.length ? state.edges.concat(links) : state.edges,
          selectedNodeIds: selection(nodes, state.selectedNodeIds) }
      }),
      // 生成完成时只更新仍存在的节点，保留等待期间的其他编辑。
      updateNodeData: (id, patch) => set(state => {
        const index = state.nodes.findIndex(n => n.id === id)
        if (index < 0) return state
        const nodes = state.nodes.slice()
        const node = nodes[index]
        nodes[index] = { ...node, data: { ...node.data, ...patch } }
        return { nodes }
      }),
      // 业务删除同时清理连线和 Agent 的选择引用。
      removeNode: id => set(state => {
        const nodes = state.nodes.filter(n => n.id !== id)
        return { nodes, selectedNodeIds: selection(nodes, state.selectedNodeIds),
          edges: state.edges.filter(e => e.source !== id && e.target !== id) }
      }),
      // 拖出组壳后由相对位置换算回画布坐标。
      detachNode: (id, position) => set(state => ({
        nodes: state.nodes.map(n => n.id === id ? { ...n, parentId: undefined, extent: undefined, position } : n),
      })),
    },
  }))
}
