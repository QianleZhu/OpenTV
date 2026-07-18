"use client"

// ComfyUI 式工作流画布:类型化端口连线 + 节点选择器 + 配置抽屉 + 自动保存。
// 连线规则与服务端共用 lib/workflow 的目录与校验(isValidConnection 实时拦截,
// 保存时服务端 validateGraph 兜底)。

import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react"
import {
  ReactFlow,
  ReactFlowProvider,
  Background,
  BackgroundVariant,
  Controls,
  MiniMap,
  Panel,
  addEdge,
  getBezierPath,
  useNodesState,
  useEdgesState,
  useReactFlow,
  type Edge,
  type EdgeProps,
  type Connection,
  type IsValidConnection,
  type OnConnectStart,
  type NodeChange,
  type EdgeChange,
} from "@xyflow/react"
import "@xyflow/react/dist/style.css"
import { gsap } from "gsap"
import { Check, CloudUpload, CloudAlert, Plus, Sparkles } from "lucide-react"
import {
  getNodeType,
  resolvePortType,
  isPortVisible,
  canConnect,
  buildInitialConfig,
  type PortType,
} from "@/lib/workflow/node-catalog"
import type { WorkflowGraph } from "@/lib/workflow/graph"
import { prefersReducedMotion } from "@/lib/utils"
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

/* ---------------- 搭建演出(仅内嵌画布):按拓扑顺序逐节点/逐连线揭示 ----------------
   图由工具一次性产出并已校验(快、稳、不连错);画布只是「按依赖顺序把它演出来」——
   从输入节点开始,一个个冒出,连线随两端落定而画出。观感=实时搭建,底层可靠。 */

const BUILD_NODE_STEP = 0.12 // 相邻节点错峰步进(秒)
const BUILD_EDGE_LEAD = 0.2 // 连线在其较晚一端起画后的提前量(秒)

/// 拓扑分层顺序(Kahn):无入边者先出,同层按位置从左到右、从上到下。
/// 返回 nodeId → 揭示序号(0,1,2…);理论无环(图已校验),万一有环余下者追加末尾。
function buildOrder(graph: WorkflowGraph): Map<string, number> {
  const indeg = new Map<string, number>()
  const adj = new Map<string, string[]>()
  for (const n of graph.nodes) {
    indeg.set(n.id, 0)
    adj.set(n.id, [])
  }
  for (const e of graph.edges) {
    if (!indeg.has(e.source) || !indeg.has(e.target)) continue
    indeg.set(e.target, (indeg.get(e.target) ?? 0) + 1)
    adj.get(e.source)!.push(e.target)
  }
  const pos = new Map(graph.nodes.map((n) => [n.id, n.position ?? { x: 0, y: 0 }]))
  const cmp = (a: string, b: string) => {
    const pa = pos.get(a)!
    const pb = pos.get(b)!
    return pa.x - pb.x || pa.y - pb.y || (a < b ? -1 : 1)
  }
  const order = new Map<string, number>()
  let idx = 0
  let frontier = graph.nodes
    .filter((n) => (indeg.get(n.id) ?? 0) === 0)
    .map((n) => n.id)
    .sort(cmp)
  while (frontier.length) {
    const next: string[] = []
    for (const id of frontier) {
      order.set(id, idx++)
      for (const t of adj.get(id) ?? []) {
        indeg.set(t, (indeg.get(t) ?? 1) - 1)
        if (indeg.get(t) === 0) next.push(t)
      }
    }
    frontier = next.sort(cmp)
  }
  for (const n of graph.nodes) if (!order.has(n.id)) order.set(n.id, idx++)
  return order
}

/// 搭建演出用的自定义连线:挂载时按 data.revealDelay 用 stroke-dashoffset「画」出来。
/// 额外一条透明宽路径保留点击选中区(与 RF 默认交互一致);减少动效时静态显示。
function BuildEdge({
  sourceX,
  sourceY,
  sourcePosition,
  targetX,
  targetY,
  targetPosition,
  style,
  markerEnd,
  data,
}: EdgeProps) {
  const [path] = getBezierPath({
    sourceX,
    sourceY,
    sourcePosition,
    targetX,
    targetY,
    targetPosition,
  })
  const ref = useRef<SVGPathElement>(null)
  useLayoutEffect(() => {
    const el = ref.current
    if (!el || prefersReducedMotion()) return
    const len = el.getTotalLength()
    if (!len) return
    const delay = typeof data?.revealDelay === "number" ? data.revealDelay : 0
    gsap.fromTo(
      el,
      { strokeDasharray: len, strokeDashoffset: len },
      { strokeDashoffset: 0, duration: 0.5, ease: "power2.out", delay, clearProps: "strokeDasharray,strokeDashoffset" },
    )
    // eslint-disable-next-line react-hooks/exhaustive-deps -- 仅挂载画一次
  }, [])
  return (
    <>
      <path d={path} fill="none" stroke="transparent" strokeWidth={18} className="react-flow__edge-interaction" />
      <path ref={ref} d={path} fill="none" className="react-flow__edge-path" style={style} markerEnd={markerEnd} />
    </>
  )
}

const edgeTypes = { build: BuildEdge }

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
  animateBuild = false,
}: {
  projectId: string
  workflowId: string
  workflows: { id: string; name: string }[]
  initialGraph: WorkflowGraph
  initialRun?: InitialRun | null
  /// 内嵌(聊天右侧)瘦身模式:隐藏运行历史/工作流切换器等,留画布+配置+运行+保存
  embedded?: boolean
  /// 是否播放「搭建演出」(仅 Agent 刚搭好那次;重开画布不重放)
  animateBuild?: boolean
}) {
  // 仅在挂载时决定是否演出(刚搭好时);后续 prop 变化不打断进行中的动画
  const [animate] = useState(embedded && animateBuild)
  const initial = useMemo(() => {
    const flow = toFlow(initialGraph)
    if (!animate) return flow
    // 搭建演出:注入错峰(节点拓扑序;连线在两端落定后起画)
    const order = buildOrder(initialGraph)
    const nd = (id: string) => (order.get(id) ?? 0) * BUILD_NODE_STEP
    return {
      nodes: flow.nodes.map((n) => ({ ...n, data: { ...n.data, revealDelay: nd(n.id) } })),
      edges: flow.edges.map((e) => ({
        ...e,
        type: "build",
        data: { revealDelay: Math.max(nd(e.source), nd(e.target)) + BUILD_EDGE_LEAD },
      })),
    }
  }, [initialGraph, animate])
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

  // 搭建演出进行中(仅内嵌画布首挂载、>1 个节点时):底部「正在搭建画布…」提示条。
  // 时长按最晚一个节点/连线的揭示时刻估算,到点撤下。
  const buildDuration = useMemo(() => {
    if (!animate) return 0
    let max = 0
    for (const n of initial.nodes) {
      const d = typeof n.data.revealDelay === "number" ? n.data.revealDelay : 0
      if (d > max) max = d
    }
    return max + 0.34 + 0.5 // + 节点入场 + 连线画出
  }, [animate, initial])
  const [building, setBuilding] = useState(animate && initial.nodes.length > 1)
  useEffect(() => {
    if (!building) return
    const t = setTimeout(() => setBuilding(false), buildDuration * 1000 + 300)
    return () => clearTimeout(t)
  }, [building, buildDuration])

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
      <EntranceContext.Provider value={animate}>
      <PendingConnectionContext.Provider value={pendingType}>
        <RunStateContext.Provider value={steps}>
          <ReactFlow
            nodes={nodes}
            edges={edges}
            nodeTypes={nodeTypes}
            edgeTypes={edgeTypes}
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
            {building && (
              <Panel position="bottom-center">
                <span className="inline-flex items-center gap-2 rounded-full border border-border bg-card/90 px-3.5 py-1.5 text-xs text-muted-foreground shadow-sm backdrop-blur">
                  <Sparkles className="h-3.5 w-3.5 animate-pulse text-vermilion" />
                  正在搭建画布…
                </span>
              </Panel>
            )}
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
  /// 是否播放搭建演出(仅 Agent 刚搭好那次)
  animateBuild?: boolean
}) {
  return (
    <ReactFlowProvider>
      <Editor {...props} />
    </ReactFlowProvider>
  )
}
