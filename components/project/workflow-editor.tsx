"use client"

// ComfyUI 式工作流画布:类型化端口连线 + 节点选择器 + 配置抽屉 + 自动保存。
// 连线规则与服务端共用 lib/workflow 的目录与校验(isValidConnection 实时拦截,
// 保存时服务端 validateGraph 兜底)。

import { useCallback, useEffect, useMemo, useRef, useState } from "react"
import {
  ReactFlow,
  ReactFlowProvider,
  Background,
  BackgroundVariant,
  Controls,
  MiniMap,
  Panel,
  addEdge,
  useNodesState,
  useEdgesState,
  useReactFlow,
  type Edge,
  type Connection,
  type IsValidConnection,
  type OnConnectStart,
  type NodeChange,
  type EdgeChange,
} from "@xyflow/react"
import "@xyflow/react/dist/style.css"
import { Check, CloudUpload, CloudAlert, Plus } from "lucide-react"
import {
  getNodeType,
  resolvePortType,
  canConnect,
  buildInitialConfig,
  type PortType,
} from "@/lib/workflow/node-catalog"
import type { WorkflowGraph } from "@/lib/workflow/graph"
import {
  CatalogNode,
  PendingConnectionContext,
  PORT_COLOR,
  type EditorNode,
} from "./workflow-node"
import { NodePickerDialog } from "./node-picker-dialog"
import { NodeConfigDrawer } from "./node-config-drawer"
import { useGraphHistory } from "./use-graph-history"

const nodeTypes = { catalog: CatalogNode }

/* ---------------- graph JSON ↔ React Flow ---------------- */

function edgeColor(sourceNode: EditorNode | undefined, sourcePort: string) {
  const def = sourceNode && getNodeType(sourceNode.data.nodeType)
  const spec = def?.outputs.find((p) => p.name === sourcePort)
  return spec
    ? PORT_COLOR[resolvePortType(spec, sourceNode?.data.config)]
    : "var(--border)"
}

function toFlow(graph: WorkflowGraph): { nodes: EditorNode[]; edges: Edge[] } {
  const nodes: EditorNode[] = graph.nodes.map((n) => ({
    id: n.id,
    type: "catalog",
    position: n.position ?? { x: 0, y: 0 },
    deletable: n.type !== "inspiration_input",
    data: { nodeType: n.type, config: n.config },
  }))
  const byId = new Map(nodes.map((n) => [n.id, n]))
  const edges: Edge[] = graph.edges.map((e) => ({
    id: e.id,
    source: e.source,
    sourceHandle: e.sourcePort,
    target: e.target,
    targetHandle: e.targetPort,
    style: { stroke: edgeColor(byId.get(e.source), e.sourcePort), strokeWidth: 1.8 },
  }))
  return { nodes, edges }
}

function fromFlow(nodes: EditorNode[], edges: Edge[]): WorkflowGraph {
  return {
    nodes: nodes.map((n) => ({
      id: n.id,
      type: n.data.nodeType,
      config: n.data.config,
      position: { x: Math.round(n.position.x), y: Math.round(n.position.y) },
    })),
    edges: edges.map((e) => ({
      id: e.id,
      source: e.source,
      sourcePort: e.sourceHandle ?? "",
      target: e.target,
      targetPort: e.targetHandle ?? "",
    })),
  }
}

/* ---------------- 保存状态 ---------------- */

type SaveState = "saved" | "saving" | "error"

function SaveIndicator({ state }: { state: SaveState }) {
  const meta: Record<SaveState, { icon: React.ReactNode; text: string; cls: string }> = {
    saved: { icon: <Check className="h-3.5 w-3.5" />, text: "已保存", cls: "text-muted-foreground" },
    saving: { icon: <CloudUpload className="h-3.5 w-3.5 animate-pulse" />, text: "保存中…", cls: "text-muted-foreground" },
    error: { icon: <CloudAlert className="h-3.5 w-3.5" />, text: "保存失败,继续编辑将重试", cls: "text-vermilion" },
  }
  const m = meta[state]
  return (
    <span className={`inline-flex items-center gap-1.5 rounded-full border border-border bg-card px-3 py-1.5 text-xs ${m.cls}`}>
      {m.icon}
      {m.text}
    </span>
  )
}

/* ---------------- 编辑器主体 ---------------- */

function Editor({
  projectId,
  initialGraph,
}: {
  projectId: string
  initialGraph: WorkflowGraph
}) {
  const initial = useMemo(() => toFlow(initialGraph), [initialGraph])
  const [nodes, setNodes, onNodesChange] = useNodesState(initial.nodes)
  const [edges, setEdges, onEdgesChange] = useEdgesState(initial.edges)
  const [saveState, setSaveState] = useState<SaveState>("saved")
  const [pickerOpen, setPickerOpen] = useState(false)
  const [selectedId, setSelectedId] = useState<string | null>(null)
  const [pendingType, setPendingType] = useState<PortType | null>(null)
  const { screenToFlowPosition } = useReactFlow()
  const containerRef = useRef<HTMLDivElement>(null)
  const lastSaved = useRef(JSON.stringify(fromFlow(initial.nodes, initial.edges)))

  const selectedNode = useMemo(
    () => (nodes as EditorNode[]).find((n) => n.id === selectedId) ?? null,
    [nodes, selectedId],
  )

  /* ---------- 撤销 / 重做 ---------- */
  const nodesRef = useRef(nodes)
  const edgesRef = useRef(edges)
  useEffect(() => {
    nodesRef.current = nodes
    edgesRef.current = edges
  }, [nodes, edges])

  const getState = useCallback(
    () => ({ nodes: nodesRef.current, edges: edgesRef.current }),
    [],
  )
  const applyState = useCallback(
    (state: { nodes: typeof nodes; edges: Edge[] }) => {
      setNodes(state.nodes)
      setEdges(state.edges)
    },
    [setNodes, setEdges],
  )
  const { snapshot, undo, redo } = useGraphHistory(getState, applyState)

  /// 同一操作源短时间内只拍一张(如删节点会同时触发节点+边的 remove)
  const lastSnap = useRef({ key: "", time: 0 })
  const snapshotCoalesced = useCallback(
    (key: string, windowMs: number) => {
      const now = Date.now()
      if (lastSnap.current.key === key && now - lastSnap.current.time < windowMs) {
        lastSnap.current.time = now
        return
      }
      lastSnap.current = { key, time: now }
      snapshot()
    },
    [snapshot],
  )

  /// 拦截 remove 类变更,在删除前拍快照(覆盖键盘 Delete 删除)
  const handleNodesChange = useCallback(
    (changes: NodeChange<EditorNode>[]) => {
      if (changes.some((c) => c.type === "remove")) snapshotCoalesced("remove", 120)
      onNodesChange(changes)
    },
    [onNodesChange, snapshotCoalesced],
  )
  const handleEdgesChange = useCallback(
    (changes: EdgeChange[]) => {
      if (changes.some((c) => c.type === "remove")) snapshotCoalesced("remove", 120)
      onEdgesChange(changes)
    },
    [onEdgesChange, snapshotCoalesced],
  )

  /* Ctrl/Cmd+Z 撤销,Ctrl/Cmd+Shift+Z 或 Ctrl/Cmd+Y 重做;输入框内不拦截 */
  useEffect(() => {
    function onKeyDown(e: KeyboardEvent) {
      if (!(e.metaKey || e.ctrlKey)) return
      const target = e.target as HTMLElement | null
      if (
        target &&
        (["INPUT", "TEXTAREA", "SELECT"].includes(target.tagName) ||
          target.isContentEditable)
      ) {
        return
      }
      const key = e.key.toLowerCase()
      if (key === "z") {
        e.preventDefault()
        if (e.shiftKey) redo()
        else undo()
      } else if (key === "y") {
        e.preventDefault()
        redo()
      }
    }
    window.addEventListener("keydown", onKeyDown)
    return () => window.removeEventListener("keydown", onKeyDown)
  }, [undo, redo])

  /* 连线校验:类型匹配 + 输入端口未被占用(扇入=1;扇出天然允许) */
  const isValidConnection: IsValidConnection = useCallback(
    (conn) => {
      if (!conn.source || !conn.target || conn.source === conn.target) return false
      const sourceNode = nodes.find((n) => n.id === conn.source)
      const targetNode = nodes.find((n) => n.id === conn.target)
      const sourceDef = sourceNode && getNodeType(sourceNode.data.nodeType)
      const targetDef = targetNode && getNodeType(targetNode.data.nodeType)
      const outPort = sourceDef?.outputs.find((p) => p.name === conn.sourceHandle)
      const inPort = targetDef?.inputs.find((p) => p.name === conn.targetHandle)
      if (!outPort || !inPort) return false

      const outType = resolvePortType(outPort, sourceNode?.data.config)
      const inType = resolvePortType(inPort, targetNode?.data.config)
      if (!canConnect(outType, inType)) return false

      // 一个输入只能连一个输出
      return !edges.some(
        (e) => e.target === conn.target && e.targetHandle === conn.targetHandle,
      )
    },
    [nodes, edges],
  )

  /* 拖线时记录源端口类型 → 节点组件里高亮兼容端口 */
  const onConnectStart: OnConnectStart = useCallback(
    (_event, { nodeId, handleId, handleType }) => {
      if (handleType !== "source" || !nodeId || !handleId) return
      const node = (nodes as EditorNode[]).find((n) => n.id === nodeId)
      const def = node && getNodeType(node.data.nodeType)
      const spec = def?.outputs.find((p) => p.name === handleId)
      setPendingType(spec ? resolvePortType(spec, node?.data.config) : null)
    },
    [nodes],
  )
  const onConnectEnd = useCallback(() => setPendingType(null), [])

  const onConnect = useCallback(
    (conn: Connection) => {
      snapshot()
      const sourceNode = (nodes as EditorNode[]).find((n) => n.id === conn.source)
      setEdges((eds) =>
        addEdge(
          {
            ...conn,
            id: `e-${crypto.randomUUID().slice(0, 8)}`,
            style: {
              stroke: edgeColor(sourceNode, conn.sourceHandle ?? ""),
              strokeWidth: 1.8,
            },
          },
          eds,
        ),
      )
    },
    [nodes, setEdges, snapshot],
  )

  const addNode = useCallback(
    (type: string) => {
      snapshot()
      const rect = containerRef.current?.getBoundingClientRect()
      const center = rect
        ? screenToFlowPosition({
            x: rect.left + rect.width / 2,
            y: rect.top + rect.height / 2,
          })
        : { x: 0, y: 0 }
      const id = `${type}-${crypto.randomUUID().slice(0, 8)}`
      setNodes((nds) => [
        ...nds,
        {
          id,
          type: "catalog",
          position: center,
          data: { nodeType: type, config: buildInitialConfig(type) },
        },
      ])
      setSelectedId(id)
    },
    [screenToFlowPosition, setNodes, snapshot],
  )

  const onConfigChange = useCallback(
    (nodeId: string, name: string, value: unknown) => {
      // 同一字段连续输入合并为一步历史(每次击键不单独占一步)
      snapshotCoalesced(`config:${nodeId}:${name}`, 1000)
      setNodes((nds) =>
        nds.map((n) =>
          n.id === nodeId
            ? {
                ...n,
                data: {
                  ...n.data,
                  config: { ...(n.data.config ?? {}), [name]: value },
                },
              }
            : n,
        ),
      )
    },
    [setNodes, snapshotCoalesced],
  )

  const deleteNode = useCallback(
    (nodeId: string) => {
      snapshot()
      setNodes((nds) => nds.filter((n) => n.id !== nodeId))
      setEdges((eds) => eds.filter((e) => e.source !== nodeId && e.target !== nodeId))
      setSelectedId(null)
    },
    [setNodes, setEdges, snapshot],
  )

  /* 自动保存:1s 防抖,内容没变不发请求 */
  useEffect(() => {
    const graph = fromFlow(nodes as EditorNode[], edges)
    const serialized = JSON.stringify(graph)
    if (serialized === lastSaved.current) return

    const timer = setTimeout(async () => {
      setSaveState("saving")
      try {
        const response = await fetch(`/api/projects/${projectId}/workflow`, {
          method: "PUT",
          headers: { "Content-Type": "application/json" },
          body: serialized,
        })
        if (!response.ok) throw new Error(String(response.status))
        lastSaved.current = serialized
        setSaveState("saved")
      } catch {
        setSaveState("error")
      }
    }, 1000)
    return () => clearTimeout(timer)
  }, [nodes, edges, projectId])

  return (
    <div ref={containerRef} className="absolute inset-0">
      <PendingConnectionContext.Provider value={pendingType}>
        <ReactFlow
          nodes={nodes}
          edges={edges}
          nodeTypes={nodeTypes}
          onNodesChange={handleNodesChange}
          onEdgesChange={handleEdgesChange}
          onConnect={onConnect}
          onConnectStart={onConnectStart}
          onConnectEnd={onConnectEnd}
          onNodeDragStart={() => snapshot()}
          isValidConnection={isValidConnection}
          onNodeClick={(_e, node) => setSelectedId(node.id)}
          onPaneClick={() => setSelectedId(null)}
          connectionRadius={42}
          connectionLineStyle={{
            stroke: pendingType ? PORT_COLOR[pendingType] : "var(--color-vermilion)",
            strokeWidth: 2,
            strokeDasharray: "6 4",
          }}
          deleteKeyCode={["Backspace", "Delete"]}
          fitView
          proOptions={{ hideAttribution: true }}
          className="bg-background"
        >
          <Background variant={BackgroundVariant.Dots} gap={22} size={1.5} color="var(--border)" />
          <Controls showInteractive={false} className="rounded-lg border border-border bg-card shadow-sm" />
          <MiniMap
            className="rounded-lg border border-border"
            maskColor="color-mix(in oklch, var(--background) 70%, transparent)"
            nodeColor="var(--accent)"
          />
          <Panel position="top-left">
            <button
              onClick={() => setPickerOpen(true)}
              className="inline-flex items-center gap-1.5 rounded-full bg-ink px-4 py-2 text-sm font-medium text-paper shadow-sm transition-opacity hover:opacity-90"
            >
              <Plus className="h-4 w-4" />
              添加节点
            </button>
          </Panel>
          <Panel position="top-right">
            <SaveIndicator state={saveState} />
          </Panel>
        </ReactFlow>
      </PendingConnectionContext.Provider>

      <NodePickerDialog
        open={pickerOpen}
        onClose={() => setPickerOpen(false)}
        onPick={addNode}
      />
      <NodeConfigDrawer
        node={selectedNode}
        onClose={() => setSelectedId(null)}
        onConfigChange={onConfigChange}
        onDelete={deleteNode}
      />
    </div>
  )
}

export function WorkflowEditor(props: {
  projectId: string
  initialGraph: WorkflowGraph
}) {
  return (
    <ReactFlowProvider>
      <Editor {...props} />
    </ReactFlowProvider>
  )
}
