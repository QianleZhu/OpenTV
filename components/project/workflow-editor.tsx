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
  isPortVisible,
  canConnect,
  buildInitialConfig,
  type PortType,
} from "@/lib/workflow/node-catalog"
import type { WorkflowGraph } from "@/lib/workflow/graph"
import { resolveTemplateContext } from "@/lib/workflow/template-vars"
import {
  CatalogNode,
  PendingConnectionContext,
  RunStateContext,
  EntranceContext,
  PORT_COLOR,
  type EditorNode,
} from "./workflow-node"
import { NodePickerDialog } from "./node-picker-dialog"
import { NodeResultPanel } from "./node-result-panel"
import { NodeConfigDialog } from "./node-config-dialog"
import { useGraphHistory } from "./use-graph-history"
import { RunControls } from "./run-controls"
import { RunHistory } from "./run-history"
import { WorkflowSwitcher } from "./workflow-switcher"
import {
  isRunActive,
  useRunEvents,
  type RunObservation,
  type StepState,
} from "./use-run-events"

/// 页面服务端带出的最新一次运行(用于刷新后恢复观测)
export type InitialRun = {
  id: string
  status: string
  progress: number
  error: string | null
  steps: {
    nodeId: string
    status: string
    input: unknown
    output: unknown
    error: string | null
  }[]
}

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
  workflowId,
  workflows,
  initialGraph,
  initialRun,
  embedded = false,
}: {
  projectId: string
  workflowId: string
  workflows: { id: string; name: string }[]
  initialGraph: WorkflowGraph
  initialRun?: InitialRun | null
  /// 内嵌(聊天右侧)瘦身模式:隐藏运行历史/工作流切换器等,留画布+配置+运行+保存
  embedded?: boolean
}) {
  const initial = useMemo(() => toFlow(initialGraph), [initialGraph])
  const [nodes, setNodes, onNodesChange] = useNodesState(initial.nodes)
  const [edges, setEdges, onEdgesChange] = useEdgesState(initial.edges)
  const [saveState, setSaveState] = useState<SaveState>("saved")
  const [pickerOpen, setPickerOpen] = useState(false)
  const [selectedId, setSelectedId] = useState<string | null>(null) // 单击→运行结果侧栏
  const [configId, setConfigId] = useState<string | null>(null) // 双击→配置弹窗
  const [pendingType, setPendingType] = useState<PortType | null>(null)
  const { screenToFlowPosition } = useReactFlow()
  const containerRef = useRef<HTMLDivElement>(null)
  const lastSaved = useRef(JSON.stringify(fromFlow(initial.nodes, initial.edges)))

  // 记住画布视口(平移/缩放),按工作流 + 容器尺寸存;重挂后在 onInit 里恢复。
  // 只有容器尺寸与保存时一致才恢复,尺寸变了(如开/关 F12)就保持 fitView,避免画面错位。
  const viewportKey = `inspira:vp:${workflowId}`

  const selectedNode = useMemo(
    () => (nodes as EditorNode[]).find((n) => n.id === selectedId) ?? null,
    [nodes, selectedId],
  )
  const configNode = useMemo(
    () => (nodes as EditorNode[]).find((n) => n.id === configId) ?? null,
    [nodes, configId],
  )

  // 配置弹窗节点的模板注入上下文(可注入变量 + 语法校验依据),随上游连线/schema 变化
  const templateCtx = useMemo(
    () =>
      configId
        ? resolveTemplateContext(configId, fromFlow(nodes as EditorNode[], edges))
        : null,
    [configId, nodes, edges],
  )

  /* ---------- 运行观测与动作 ---------- */
  const [runId, setRunId] = useState<string | null>(initialRun?.id ?? null)
  const [runBusy, setRunBusy] = useState(false)
  const [runActionError, setRunActionError] = useState<string | null>(null)
  // 同一 runId 续跑/微调后强制重连 SSE(终态时连接已关闭)
  const [runEpoch, setRunEpoch] = useState(0)

  const initialObservation = useMemo<RunObservation | undefined>(() => {
    if (!initialRun) return undefined
    const steps: Record<string, StepState> = {}
    for (const step of initialRun.steps) {
      steps[step.nodeId] = {
        status: step.status,
        input: step.input,
        output: step.output,
        error: step.error,
      }
    }
    return {
      run: {
        status: initialRun.status,
        progress: initialRun.progress,
        error: initialRun.error,
      },
      steps,
    }
    // 仅用于挂载时初始化
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  const { run, steps } = useRunEvents(runId, initialObservation, runEpoch)
  const running = isRunActive(run?.status)
  // 图里有「逐项迭代」的 content_input 时,运行弹层显示「第几项」输入(跑系列)
  const iteratesContent = useMemo(
    () =>
      (nodes as EditorNode[]).some(
        (n) => n.data.nodeType === "content_input" && n.data.config?.iterate === true,
      ),
    [nodes],
  )
  /// 供回调读取最新运行状态(不把 running 加进一堆 deps)
  const runRef = useRef<string | undefined>(run?.status)
  useEffect(() => {
    runRef.current = run?.status
  }, [run?.status])

  const startRun = useCallback(
    async (topic: string, itemIndex?: number) => {
      setRunBusy(true)
      setRunActionError(null)
      try {
        const response = await fetch(
          `/api/projects/${projectId}/workflow/run?workflowId=${workflowId}`,
          {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify(
              itemIndex !== undefined ? { topic, itemIndex } : { topic },
            ),
          },
        )
        const payload = (await response.json()) as { runId?: string; error?: string }
        if (!response.ok || !payload.runId) {
          setRunActionError(payload.error ?? "运行启动失败")
          return
        }
        setSelectedId(null)
        setConfigId(null)
        setRunId(payload.runId)
      } catch {
        setRunActionError("网络异常,请重试")
      } finally {
        setRunBusy(false)
      }
    },
    [projectId, workflowId],
  )

  const runAction = useCallback(
    async (action: "cancel" | "resume") => {
      if (!runId) return
      setRunBusy(true)
      setRunActionError(null)
      try {
        const response = await fetch(`/api/runs/${runId}/${action}`, { method: "POST" })
        if (!response.ok) {
          const payload = (await response.json()) as { error?: string }
          setRunActionError(payload.error ?? "操作失败")
        } else if (action === "resume") {
          setRunEpoch((e) => e + 1) // 续跑同一 run,重连 SSE 看新进度
        }
      } catch {
        setRunActionError("网络异常,请重试")
      } finally {
        setRunBusy(false)
      }
    },
    [runId],
  )

  /// 人工微调:用「当前节点配置 + 改后的输入」重跑该节点及其全部下游(同一 run,重连观测)
  const fineTune = useCallback(
    async (nodeId: string, inputs: Record<string, unknown>) => {
      if (!runId) return
      setRunBusy(true)
      setRunActionError(null)
      try {
        const node = (nodes as EditorNode[]).find((n) => n.id === nodeId)
        const response = await fetch(`/api/runs/${runId}/rerun-from`, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ nodeId, inputs, config: node?.data.config ?? {} }),
        })
        if (!response.ok) {
          const payload = (await response.json()) as { error?: string }
          setRunActionError(payload.error ?? "微调重跑失败")
          return
        }
        setRunEpoch((e) => e + 1)
      } catch {
        setRunActionError("网络异常,请重试")
      } finally {
        setRunBusy(false)
      }
    },
    [runId, nodes],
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
      // 隐藏的端口(如 Agent 未生效的那一侧输出)不允许连线
      if (
        !isPortVisible(outPort, sourceNode?.data.config) ||
        !isPortVisible(inPort, targetNode?.data.config)
      ) {
        return false
      }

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
      if (isRunActive(runRef.current)) return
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
      setConfigId(id) // 新建节点直接打开配置弹窗
    },
    [screenToFlowPosition, setNodes, snapshot],
  )

  const onConfigChange = useCallback(
    (nodeId: string, name: string, value: unknown) => {
      if (isRunActive(runRef.current)) return
      // 同一字段连续输入合并为一步历史(每次击键不单独占一步)
      snapshotCoalesced(`config:${nodeId}:${name}`, 1000)

      const node = (nodes as EditorNode[]).find((n) => n.id === nodeId)
      const def = node && getNodeType(node.data.nodeType)

      // config 合并必须在函数式更新内做:同一 tick 连续两次 onConfigChange
      // (如素材选择器一次点击写 assetId + assetUrl)时,闭包里的 nodes 是旧状态,
      // 在外面拼 newConfig 会让第二次写入冲掉第一次。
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

      // 配置改动可能让某个端口消失(如关掉 JSON 后结构化输出端口不存在了),
      // 清掉挂在这些端口上的残留连线,保持图与显示一致。
      // 端口显隐只看本次改动的字段(showWhen 单字段开关),用闭包旧 config 叠加本次写入即可。
      if (def) {
        const predictedConfig = { ...(node?.data.config ?? {}), [name]: value }
        setEdges((eds) =>
          eds.filter((e) => {
            if (e.source === nodeId) {
              const port = def.outputs.find((p) => p.name === e.sourceHandle)
              if (port && !isPortVisible(port, predictedConfig)) return false
            }
            if (e.target === nodeId) {
              const port = def.inputs.find((p) => p.name === e.targetHandle)
              if (port && !isPortVisible(port, predictedConfig)) return false
            }
            return true
          }),
        )
      }
    },
    [nodes, setNodes, setEdges, snapshotCoalesced],
  )

  const deleteNode = useCallback(
    (nodeId: string) => {
      if (isRunActive(runRef.current)) return
      snapshot()
      setNodes((nds) => nds.filter((n) => n.id !== nodeId))
      setEdges((eds) => eds.filter((e) => e.source !== nodeId && e.target !== nodeId))
      setSelectedId(null)
      setConfigId(null)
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
        const response = await fetch(
          `/api/projects/${projectId}/workflow?workflowId=${workflowId}`,
          {
            method: "PUT",
            headers: { "Content-Type": "application/json" },
            body: serialized,
          },
        )
        if (!response.ok) throw new Error(String(response.status))
        lastSaved.current = serialized
        setSaveState("saved")
      } catch {
        setSaveState("error")
      }
    }, 1000)
    return () => clearTimeout(timer)
  }, [nodes, edges, projectId, workflowId])

  return (
    <div ref={containerRef} className="absolute inset-0">
      <EntranceContext.Provider value={embedded}>
      <PendingConnectionContext.Provider value={pendingType}>
        <RunStateContext.Provider value={steps}>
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
            onNodeDoubleClick={(_e, node) => setConfigId(node.id)}
            onPaneClick={() => {
              setSelectedId(null)
              setConfigId(null)
            }}
            connectionRadius={42}
            connectionLineStyle={{
              stroke: pendingType ? PORT_COLOR[pendingType] : "var(--color-vermilion)",
              strokeWidth: 2,
              strokeDasharray: "6 4",
            }}
            nodesDraggable={!running}
            nodesConnectable={!running}
            deleteKeyCode={running ? null : ["Backspace", "Delete"]}
            fitView
            onInit={(instance) => {
              try {
                const raw = sessionStorage.getItem(viewportKey)
                if (!raw) return
                const s = JSON.parse(raw) as { x: number; y: number; zoom: number; w: number; h: number }
                const el = containerRef.current
                // 仅当容器尺寸与保存时一致才恢复视口;尺寸变了就保持 fitView,避免画面错位
                if (el && Math.abs(el.clientWidth - s.w) < 2 && Math.abs(el.clientHeight - s.h) < 2) {
                  instance.setViewport({ x: s.x, y: s.y, zoom: s.zoom })
                }
              } catch {
                /* 忽略 */
              }
            }}
            onMoveEnd={(_, vp) => {
              const el = containerRef.current
              try {
                sessionStorage.setItem(
                  viewportKey,
                  JSON.stringify({ ...vp, w: el?.clientWidth ?? 0, h: el?.clientHeight ?? 0 }),
                )
              } catch {
                /* sessionStorage 不可用则忽略 */
              }
            }}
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
              <div className="flex items-center gap-2">
                <RunControls
                  run={run}
                  busy={runBusy}
                  iteratesContent={iteratesContent}
                  onRun={startRun}
                  onCancel={() => runAction("cancel")}
                  onResume={() => runAction("resume")}
                />
                <button
                  onClick={() => setPickerOpen(true)}
                  disabled={running}
                  className="inline-flex items-center gap-1.5 rounded-full bg-ink px-4 py-2 text-sm font-medium text-paper shadow-sm transition-opacity hover:opacity-90 disabled:opacity-40"
                >
                  <Plus className="h-4 w-4" />
                  添加节点
                </button>
                {!embedded && (
                  <RunHistory
                    projectId={projectId}
                    workflowId={workflowId}
                    activeRunId={runId}
                    disabled={running}
                    onSelect={(id) => {
                      setSelectedId(null)
                      setConfigId(null)
                      setRunId(id)
                    }}
                  />
                )}
                {runActionError && (
                  <span className="rounded-full border border-vermilion/30 bg-vermilion/10 px-3 py-1.5 text-xs text-vermilion">
                    {runActionError}
                  </span>
                )}
              </div>
            </Panel>
            <Panel position="top-right">
              <div className="flex items-center gap-2">
                <SaveIndicator state={saveState} />
                {!embedded && (
                  <WorkflowSwitcher
                    projectId={projectId}
                    workflowId={workflowId}
                    workflows={workflows}
                    disabled={running}
                  />
                )}
              </div>
            </Panel>
          </ReactFlow>
        </RunStateContext.Provider>
      </PendingConnectionContext.Provider>
      </EntranceContext.Provider>

      <NodePickerDialog
        open={pickerOpen}
        onClose={() => setPickerOpen(false)}
        onPick={addNode}
      />
      {/* 单击节点 → 右侧「运行结果」侧栏(纯观测 + 微调重跑) */}
      <NodeResultPanel
        node={selectedNode}
        runId={runId}
        running={running}
        step={selectedId ? steps[selectedId] ?? null : null}
        onClose={() => setSelectedId(null)}
        onFineTune={fineTune}
      />
      {/* 双击节点 → 居中「配置」弹窗(编辑参数 + 删除) */}
      <NodeConfigDialog
        node={configNode}
        projectId={projectId}
        templateCtx={templateCtx}
        onClose={() => setConfigId(null)}
        onConfigChange={onConfigChange}
        onDelete={deleteNode}
      />
    </div>
  )
}

export function WorkflowEditor(props: {
  projectId: string
  workflowId: string
  workflows: { id: string; name: string }[]
  initialGraph: WorkflowGraph
  initialRun?: InitialRun | null
  /// 内嵌瘦身模式(聊天右侧画布面板)
  embedded?: boolean
}) {
  return (
    <ReactFlowProvider>
      <Editor {...props} />
    </ReactFlowProvider>
  )
}
