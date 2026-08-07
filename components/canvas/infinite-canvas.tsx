"use client"

import { useCallback, useEffect, useMemo, useRef, useState } from "react"
import Link from "next/link"
import { AnimatePresence, motion } from "motion/react"
import {
  ReactFlow,
  ReactFlowProvider,
  Background,
  BackgroundVariant,
  Controls,
  addEdge,
  SelectionMode,
  useNodesState,
  useEdgesState,
  useReactFlow,
  type Node,
  type Edge,
  type Connection,
} from "@xyflow/react"
import "@xyflow/react/dist/style.css"
import { ArrowLeft, ChevronLeft, ChevronRight, Clock, FolderOpen, Plus, Sparkles, Upload } from "lucide-react"
import { animate, stagger } from "animejs"
import { uid } from "@/lib/uid"
import { CanvasAgentPanel } from "./canvas-agent-panel"
import { AssetLibrary } from "./asset-library"
import { CanvasContext, uploadMedia } from "./canvas-context"
import { nodeTypes, edgeTypes, NODE_CATALOG, NODE_PORTS } from "./nodes/registry"

/// 画布图:节点 / 连线 / 视口。节点 = { id, type, position, data },data 形状由节点 type 决定。
export type CanvasGraph = {
  nodes: unknown[]
  edges: unknown[]
  viewport?: { x: number; y: number; zoom: number }
}

/// Agent 侧栏宽度。下限保证输入框和 chips 还排得开,上限别把画布挤没了
const AGENT_WIDTH_MIN = 320
const AGENT_WIDTH_MAX = 720
const AGENT_WIDTH_DEFAULT = 384
const AGENT_WIDTH_KEY = "opentv.canvas.agentWidth"

const clampAgentWidth = (w: number) => Math.min(AGENT_WIDTH_MAX, Math.max(AGENT_WIDTH_MIN, Math.round(w)))

export function InfiniteCanvas(props: {
  projectId: string
  projectName: string
  initialGraph: CanvasGraph
  graphVersion?: string | null
}) {
  return (
    <ReactFlowProvider>
      <CanvasInner {...props} />
    </ReactFlowProvider>
  )
}

function CanvasInner({
  projectId,
  projectName,
  initialGraph,
  graphVersion,
}: {
  projectId: string
  projectName: string
  initialGraph: CanvasGraph
  graphVersion?: string | null
}) {
  const [nodes, setNodes, onNodesChange] = useNodesState<Node>((initialGraph.nodes as Node[]) ?? [])
  const [edges, setEdges, onEdgesChange] = useEdgesState<Edge>((initialGraph.edges as Edge[]) ?? [])
  const [agentOpen, setAgentOpen] = useState(true)
  // 侧栏宽度:先用默认值渲染,挂载后再读 localStorage —— 服务端没有 window,
  // 直接在 useState 里读会让首屏和客户端不一致(hydration 报错)
  const [agentWidth, setAgentWidth] = useState(AGENT_WIDTH_DEFAULT)
  const [resizing, setResizing] = useState(false)
  useEffect(() => {
    // 异步一跳再 setState:effect 体内同步 setState 有 lint 规则拦(会引发级联渲染)。
    // 不在 useState 初值里读 localStorage —— 那会让服务端渲染出的宽度和客户端不一致
    const t = setTimeout(() => {
      const saved = Number(window.localStorage.getItem(AGENT_WIDTH_KEY))
      if (Number.isFinite(saved) && saved > 0) setAgentWidth(clampAgentWidth(saved))
    }, 0)
    return () => clearTimeout(t)
  }, [])
  useEffect(() => {
    // 拖动过程中不写,松手才存:mousemove 很密,每帧写一次 localStorage 是同步 IO
    if (resizing) return
    window.localStorage.setItem(AGENT_WIDTH_KEY, String(agentWidth))
  }, [resizing, agentWidth])
  const [assetLibOpen, setAssetLibOpen] = useState(false)
  const [addOpen, setAddOpen] = useState(false)
  const [ctxMenu, setCtxMenu] = useState<{ x: number; y: number } | null>(null)
  const [ctxView, setCtxView] = useState<"main" | "nodes">("main")
  const introRef = useRef<HTMLDivElement>(null)
  const addRef = useRef<HTMLDivElement>(null)
  const uploadInputRef = useRef<HTMLInputElement>(null)
  const pendingPosRef = useRef<{ x: number; y: number } | null>(null)
  const rf = useReactFlow()
  const isEmpty = nodes.length === 0

  // 选中的节点 → 传给侧边 Agent 作「节点引用」。**支持多选**(框选 / ⌘ 点选):
  // 跨镜头的活(景别有没有重复、主色一致不一致)必须同时看见几个节点才判得了。
  // 只给 id,快照与画面由 Agent 面板按需序列化 —— 这里不做任何取数。
  const selectedNodeIds = useMemo(
    () => nodes.filter((n) => n.selected).map((n) => n.id),
    [nodes],
  )

  // 空状态入场动效(anime.js v4)
  useEffect(() => {
    if (!isEmpty || !introRef.current) return
    const items = introRef.current.querySelectorAll("[data-intro]")
    animate(items, {
      opacity: [0, 1],
      translateY: [14, 0],
      scale: [0.98, 1],
      delay: stagger(80, { start: 60 }),
      duration: 640,
      ease: "out(3)",
    })
  }, [isEmpty])

  // 添加节点菜单:点击外部关闭
  useEffect(() => {
    if (!addOpen) return
    const onDown = (e: PointerEvent) => {
      if (!addRef.current?.contains(e.target as HTMLElement)) setAddOpen(false)
    }
    window.addEventListener("pointerdown", onDown)
    return () => window.removeEventListener("pointerdown", onDown)
  }, [addOpen])

  // 自动保存:节点 / 连线变化后防抖写回 Canvas.graph(顺带存当前视口);跳过首帧。
  // 乐观锁:带上加载时的版本(updatedAt),库里更新则 409 拒绝——防止开着的旧页签
  // 把后台迁移/其它页签的修改整张盖掉;冲突后本页签停止保存并提示刷新。
  const firstSave = useRef(true)
  const versionRef = useRef<string | null>(graphVersion ?? null)
  const [saveConflict, setSaveConflict] = useState(false)
  useEffect(() => {
    if (firstSave.current) {
      firstSave.current = false
      return
    }
    if (saveConflict) return // 已冲突:停手,等用户刷新
    const t = setTimeout(async () => {
      try {
        const obj = rf.toObject()
        const res = await fetch(`/api/projects/${projectId}/canvas`, {
          method: "PUT",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            graph: { nodes: obj.nodes, edges: obj.edges, viewport: obj.viewport },
            baseVersion: versionRef.current,
          }),
        })
        if (res.status === 409) {
          setSaveConflict(true)
          return
        }
        if (res.ok) {
          const j = (await res.json().catch(() => null)) as { version?: string } | null
          if (j?.version) versionRef.current = j.version
        }
      } catch {
        /* 网络抖动:下次变化再存 */
      }
    }, 800)
    return () => clearTimeout(t)
  }, [nodes, edges, projectId, rf, saveConflict])

  const onConnect = useCallback(
    (c: Connection) => setEdges((eds) => addEdge({ ...c, type: "flow", zIndex: -1 }, eds)),
    [setEdges],
  )

  // 组壳里的子节点拖出壳边界 → 自动脱离父子关系(转为画布绝对坐标),不再被框在组里
  const onNodeDragStop = useCallback(
    (_e: unknown, node: Node) => {
      if (!node.parentId) return
      const parent = rf.getNode(node.parentId)
      if (!parent) return
      const pw = parent.width ?? parent.measured?.width ?? 0
      const ph = parent.height ?? parent.measured?.height ?? 0
      const nw = node.measured?.width ?? 0
      const nh = node.measured?.height ?? 0
      // 以节点中心是否仍在壳内判定
      const cx = node.position.x + nw / 2
      const cy = node.position.y + nh / 2
      if (cx >= 0 && cy >= 0 && cx <= pw && cy <= ph) return
      setNodes((nds) =>
        nds.map((n) =>
          n.id === node.id
            ? {
                ...n,
                parentId: undefined,
                extent: undefined,
                position: { x: parent.position.x + n.position.x, y: parent.position.y + n.position.y },
              }
            : n,
        ),
      )
    },
    [rf, setNodes],
  )

  // 连线类型校验:仅当「源节点的 out 类型」∈「目标节点的 in 类型集合」才允许连接。
  // 拖线时不匹配的端点会被 React Flow 置灰、无法落线。
  const isValidConnection = useCallback(
    (c: Connection | Edge) => {
      if (c.source === c.target) return false
      const srcOut = NODE_PORTS[rf.getNode(c.source)?.type ?? ""]?.out
      const tgtIn = NODE_PORTS[rf.getNode(c.target)?.type ?? ""]?.in ?? []
      return !!srcOut && tgtIn.includes(srcOut)
    },
    [rf],
  )

  const addNode = useCallback(
    (type: string, screen?: { x: number; y: number }) => {
      const cat = NODE_CATALOG.find((c) => c.type === type)
      if (!cat) return
      const position = rf.screenToFlowPosition(
        screen ?? { x: window.innerWidth / 2 - 200, y: window.innerHeight / 2 - 120 },
      )
      const node: Node = { id: uid(), type, position, data: { ...cat.defaultData } }
      // 文本节点可缩放:给个初始尺寸作 NodeResizer 基准(其余节点内容自适应)
      if (type === "text") {
        node.width = 340
        node.height = 260
      }
      setNodes((nds) => [...nds, node])
      setAddOpen(false)
      setCtxMenu(null)
    },
    [rf, setNodes],
  )

  // 右键「上传」:选文件 → 上传 OSS → 按 kind 在该位置建对应媒体节点
  const startUpload = useCallback((screen: { x: number; y: number }) => {
    pendingPosRef.current = screen
    setCtxMenu(null)
    uploadInputRef.current?.click()
  }, [])

  const onUploadFile = useCallback(
    async (file?: File | null) => {
      if (!file) return
      try {
        const r = await uploadMedia(projectId, file)
        const screen = pendingPosRef.current ?? {
          x: window.innerWidth / 2 - 200,
          y: window.innerHeight / 2 - 120,
        }
        const position = rf.screenToFlowPosition(screen)
        setNodes((nds) => [
          ...nds,
          {
            id: uid(),
            type: r.kind,
            position,
            // uploaded: 纯上传的展示节点(非 AI 生成节点),不显示提示词/模型 composer
            data: { title: "", url: r.url, mediaType: r.mediaType, filename: r.filename, uploaded: true },
          },
        ])
      } catch {
        /* 上传失败:节点不创建(节点内上传有错误提示;这里静默) */
      }
    },
    [projectId, rf, setNodes],
  )

  // 「添加节点 / 添加资源」面板(顶栏下拉 + 右键二级复用)。screen = 落点(缺省视口中心)
  const addPanel = (screen?: { x: number; y: number }) => (
    <>
      {NODE_CATALOG.map((c) =>
        c.comingSoon ? (
          <div key={c.type} className="flex w-full cursor-not-allowed items-center gap-2.5 rounded-lg px-2.5 py-2 opacity-50">
            <span className="flex h-7 w-7 items-center justify-center rounded-lg border border-border bg-background text-muted-foreground">
              <c.icon className="h-4 w-4" />
            </span>
            <span className="min-w-0 flex-1">
              <span className="block text-sm font-medium text-ink">{c.label}</span>
              <span className="block truncate text-xs text-muted-foreground">{c.description}</span>
            </span>
            <span className="shrink-0 text-[10px] text-muted-foreground">即将开放</span>
          </div>
        ) : (
          <button
            key={c.type}
            onClick={() => addNode(c.type, screen)}
            className="flex w-full items-center gap-2.5 rounded-lg px-2.5 py-2 text-left transition-colors hover:bg-accent"
          >
            <span className="flex h-7 w-7 items-center justify-center rounded-lg border border-border bg-background text-muted-foreground">
              <c.icon className="h-4 w-4" />
            </span>
            <span className="min-w-0">
              <span className="block text-sm font-medium text-ink">{c.label}</span>
              <span className="block truncate text-xs text-muted-foreground">{c.description}</span>
            </span>
          </button>
        ),
      )}
      <div className="my-1 h-px bg-border" />
      <p className="px-2.5 py-1 text-[11px] tracking-wide text-muted-foreground">添加资源</p>
      <button
        onClick={() => {
          setAddOpen(false)
          startUpload(screen ?? { x: window.innerWidth / 2 - 200, y: window.innerHeight / 2 - 120 })
        }}
        className="flex w-full items-center gap-2.5 rounded-lg px-2.5 py-2 text-left transition-colors hover:bg-accent"
      >
        <span className="flex h-7 w-7 items-center justify-center rounded-lg border border-border bg-background text-muted-foreground">
          <Upload className="h-4 w-4" />
        </span>
        <span className="min-w-0">
          <span className="block text-sm font-medium text-ink">上传</span>
          <span className="block truncate text-xs text-muted-foreground">图片 / 视频 / 音频,自动识别</span>
        </span>
      </button>
      <div className="flex w-full cursor-not-allowed items-center gap-2.5 rounded-lg px-2.5 py-2 opacity-50">
        <span className="flex h-7 w-7 items-center justify-center rounded-lg border border-border bg-background text-muted-foreground">
          <Clock className="h-4 w-4" />
        </span>
        <span className="min-w-0 flex-1">
          <span className="block text-sm font-medium text-ink">从生成历史选择</span>
        </span>
        <span className="shrink-0 text-[10px] text-muted-foreground">即将开放</span>
      </div>
    </>
  )

  return (
    <CanvasContext.Provider value={{ projectId }}>
      <div className="fixed inset-0 flex bg-background">
      {/* 画布主区 */}
      <div className="relative min-w-0 flex-1">
        <ReactFlow
          nodes={nodes}
          edges={edges}
          nodeTypes={nodeTypes}
          edgeTypes={edgeTypes}
          defaultEdgeOptions={{ type: "flow", zIndex: -1 }}
          connectionRadius={34}
          connectionLineStyle={{ stroke: "var(--foreground)", strokeWidth: 1.5 }}
          isValidConnection={isValidConnection}
          onNodeDragStop={onNodeDragStop}
          // Figma 式交互:滚动/双指 = 平移画布(捏合缩放保留),左键拖空白 = 框选,中/右键拖 = 平移
          panOnScroll
          zoomOnScroll={false}
          selectionOnDrag
          panOnDrag={[1, 2]}
          selectionMode={SelectionMode.Partial}
          onNodesChange={onNodesChange}
          onEdgesChange={onEdgesChange}
          onConnect={onConnect}
          onPaneContextMenu={(e) => {
            e.preventDefault()
            setCtxView("main")
            setCtxMenu({ x: e.clientX, y: e.clientY })
          }}
          onPaneClick={() => {
            setCtxMenu(null)
            setAddOpen(false)
          }}
          defaultViewport={initialGraph.viewport ?? { x: 0, y: 0, zoom: 1 }}
          minZoom={0.2}
          maxZoom={2.5}
          proOptions={{ hideAttribution: true }}
          className="!bg-transparent"
        >
          <Background
            id="grid-lines"
            variant={BackgroundVariant.Lines}
            gap={112}
            lineWidth={1}
            color="var(--border)"
            style={{ opacity: 0.5 }}
          />
          <Background id="grid-dots" variant={BackgroundVariant.Dots} gap={28} size={1} color="var(--border)" />
          <Controls
            showInteractive={false}
            position="bottom-right"
            className="!rounded-xl !border !border-border !bg-card/90 !shadow-sm !backdrop-blur-xl [&>button]:!border-border [&>button]:!bg-transparent [&>button:hover]:!bg-accent"
          />
        </ReactFlow>

        {/* 极轻的中心柔光 + 边缘压暗 */}
        <div
          aria-hidden
          className="pointer-events-none absolute inset-0 z-[1]"
          style={{
            background:
              "radial-gradient(ellipse 90% 80% at 50% 42%, transparent 58%, color-mix(in oklch, var(--foreground) 4%, transparent) 100%)",
          }}
        />

        {/* 保存冲突提示:其它页签/后台已改库,本页停止保存 */}
        {saveConflict && (
          <div className="absolute inset-x-0 top-16 z-30 flex justify-center">
            <div className="flex items-center gap-3 rounded-full border border-destructive/40 bg-card px-4 py-2 text-xs text-destructive shadow-md">
              画布已在其它地方被修改,本页已停止保存
              <button
                onClick={() => location.reload()}
                className="rounded-full bg-ink px-3 py-1 font-medium text-paper transition-opacity hover:opacity-90"
              >
                刷新加载最新
              </button>
            </div>
          </div>
        )}

        {/* 顶部浮动栏 */}
        <header className="pointer-events-none absolute inset-x-0 top-0 z-20 flex items-center justify-between px-5 py-4">
          <div className="flex items-center gap-2">
            <div className="pointer-events-auto flex items-center gap-1 rounded-full border border-border bg-card/70 py-1 pl-1 pr-3 shadow-sm ring-1 ring-foreground/[0.02] backdrop-blur-xl">
              <Link
                href="/workspace"
                aria-label="返回工作台"
                className="flex h-7 w-7 items-center justify-center rounded-full text-muted-foreground transition-colors hover:bg-accent hover:text-ink"
              >
                <ArrowLeft className="h-4 w-4" />
              </Link>
              <span className="h-4 w-px bg-border" />
              <span className="h-1.5 w-1.5 rounded-full bg-vermilion" aria-hidden />
              <span className="ml-1.5 max-w-[28vw] truncate text-sm font-medium text-ink">{projectName}</span>
            </div>

            {/* 添加节点 */}
            <div ref={addRef} className="pointer-events-auto relative">
              <button
                onClick={() => setAddOpen((v) => !v)}
                className="flex items-center gap-1.5 rounded-full border border-border bg-card/70 px-3.5 py-2 text-xs font-medium text-ink shadow-sm ring-1 ring-foreground/[0.02] backdrop-blur-xl transition-all hover:border-foreground/20 hover:shadow-md"
              >
                <Plus className="h-3.5 w-3.5" />
                添加节点
              </button>
              {addOpen && (
                <div className="absolute left-0 top-full mt-1.5 w-64 overflow-hidden rounded-xl border border-border bg-card p-1 shadow-lg">
                  {addPanel(undefined)}
                </div>
              )}
            </div>
          </div>

          {!agentOpen && (
            <button
              onClick={() => setAgentOpen(true)}
              className="pointer-events-auto flex items-center gap-1.5 rounded-full border border-border bg-card/70 px-3.5 py-2 text-xs font-medium text-ink shadow-sm ring-1 ring-foreground/[0.02] backdrop-blur-xl transition-all hover:border-foreground/20 hover:shadow-md"
            >
              <Sparkles className="h-3.5 w-3.5 text-vermilion" />
              Agent
            </button>
          )}
        </header>

        {/* 空状态引导 */}
        {isEmpty && (
          <div
            ref={introRef}
            className="pointer-events-none absolute inset-0 z-[2] flex flex-col items-center justify-center px-6 text-center"
          >
            <div data-intro className="relative">
              <div aria-hidden className="absolute inset-0 -z-10 rounded-full bg-vermilion/10 blur-2xl" />
              <div className="flex h-16 w-16 items-center justify-center rounded-2xl border border-border bg-card shadow-sm ring-1 ring-foreground/[0.03]">
                <Plus className="h-7 w-7 text-vermilion" strokeWidth={1.75} />
              </div>
            </div>
            <h2 data-intro className="mt-6 font-heading text-xl font-semibold tracking-tight text-ink">
              空白画布
            </h2>
            <p data-intro className="mt-2 max-w-xs text-sm leading-relaxed text-muted-foreground">
              从一个文本节点开始——放进你的剧本或灵感,后续再连上更多节点。
            </p>
            <button
              data-intro
              onClick={() => addNode("text")}
              className="pointer-events-auto mt-7 inline-flex items-center gap-2 rounded-full bg-ink px-4 py-2 text-sm font-medium text-paper shadow-sm transition-opacity hover:opacity-90"
            >
              <Plus className="h-4 w-4" />
              添加文本节点
            </button>
          </div>
        )}
      </div>

      {/* 右键画布:上下文菜单(一级操作 + 二级「添加节点」) */}
      {ctxMenu && (
        <div
          className="fixed z-40 w-56 overflow-hidden rounded-xl border border-border bg-card p-1 shadow-lg"
          style={{ left: ctxMenu.x, top: ctxMenu.y }}
        >
          {ctxView === "main" ? (
            <>
              <button
                onClick={() => startUpload({ x: ctxMenu.x, y: ctxMenu.y })}
                className="flex w-full items-center rounded-lg px-3 py-2 text-left text-sm text-ink transition-colors hover:bg-accent"
              >
                上传(图片 / 视频 / 音频)
              </button>
              <button disabled className="flex w-full cursor-not-allowed items-center rounded-lg px-3 py-2 text-left text-sm text-muted-foreground/50">
                保存到我的资产
              </button>
              <div className="my-1 h-px bg-border" />
              <button
                onClick={() => setCtxView("nodes")}
                className="flex w-full items-center justify-between rounded-lg px-3 py-2 text-left text-sm text-ink transition-colors hover:bg-accent"
              >
                添加节点
                <ChevronRight className="h-3.5 w-3.5 text-muted-foreground" />
              </button>
              <div className="my-1 h-px bg-border" />
              <button disabled className="flex w-full cursor-not-allowed items-center justify-between rounded-lg px-3 py-2 text-left text-sm text-muted-foreground/50">
                撤销 <span className="text-xs">⌘Z</span>
              </button>
              <button disabled className="flex w-full cursor-not-allowed items-center justify-between rounded-lg px-3 py-2 text-left text-sm text-muted-foreground/50">
                重做 <span className="text-xs">⇧⌘Z</span>
              </button>
              <div className="my-1 h-px bg-border" />
              <button disabled className="flex w-full cursor-not-allowed items-center justify-between rounded-lg px-3 py-2 text-left text-sm text-muted-foreground/50">
                粘贴 <span className="text-xs">⌘V</span>
              </button>
            </>
          ) : (
            <>
              <button
                onClick={() => setCtxView("main")}
                className="mb-0.5 flex w-full items-center gap-1 rounded-lg px-2.5 py-1.5 text-left text-[11px] tracking-wide text-muted-foreground transition-colors hover:text-ink"
              >
                <ChevronLeft className="h-3 w-3" /> 返回
              </button>
              {addPanel({ x: ctxMenu.x, y: ctxMenu.y })}
            </>
          )}
        </div>
      )}

      {/* 右侧可收起、**可拖宽**的 Agent 侧栏。
          宽度记在 localStorage:聊长文和只问一句话需要的宽度完全不同,
          每次进画布都要重新拖一遍太烦 */}
      <AnimatePresence initial={false}>
        {agentOpen && (
          <motion.aside
            key="agent"
            initial={{ width: 0 }}
            // 拖动中不给动画:spring 会追着指针慢半拍,手感发黏
            animate={{ width: agentWidth }}
            exit={{ width: 0 }}
            transition={resizing ? { duration: 0 } : { type: "spring", stiffness: 320, damping: 34 }}
            className="relative h-full shrink-0 overflow-hidden border-l border-border bg-card"
          >
            {/* 拖宽把手:压在左边框上。做宽一点(可点区 8px)但视觉只有 1px 边框 */}
            <div
              onPointerDown={(e) => {
                e.preventDefault()
                e.currentTarget.setPointerCapture(e.pointerId)
                setResizing(true)
              }}
              onPointerMove={(e) => {
                if (!resizing) return
                // 面板贴右边缘:宽度 = 视口右边到指针的距离
                setAgentWidth(clampAgentWidth(window.innerWidth - e.clientX))
              }}
              onPointerUp={(e) => {
                e.currentTarget.releasePointerCapture(e.pointerId)
                setResizing(false)
              }}
              className="absolute inset-y-0 left-0 z-20 w-2 -translate-x-1/2 cursor-col-resize"
              title="拖动调整宽度"
            />
            <div className="absolute inset-y-0 right-0" style={{ width: agentWidth }}>
              <CanvasAgentPanel
                projectId={projectId}
                selectedNodeIds={selectedNodeIds}
                onClose={() => setAgentOpen(false)}
              />
            </div>
          </motion.aside>
        )}
      </AnimatePresence>

      {/* 隐藏的媒体上传入口(右键「上传」触发) */}
      <input
        ref={uploadInputRef}
        type="file"
        accept="image/*,video/*,audio/*"
        className="hidden"
        onChange={(e) => {
          void onUploadFile(e.target.files?.[0])
          e.target.value = ""
        }}
      />

      {/* 左下角:资产库 */}
      <button
        onClick={() => setAssetLibOpen(true)}
        className="fixed bottom-4 left-4 z-30 flex items-center gap-1.5 rounded-full border border-border bg-card/80 px-3.5 py-2 text-sm text-muted-foreground shadow-sm backdrop-blur-xl transition-colors hover:text-ink"
      >
        <FolderOpen className="h-4 w-4" />
        资产库
      </button>
      {assetLibOpen && (
        <AssetLibrary
          projectId={projectId}
          onClose={() => setAssetLibOpen(false)}
          onAdd={(item) => {
            const position = rf.screenToFlowPosition({
              x: window.innerWidth / 2 - 160,
              y: window.innerHeight / 2 - 120,
            })
            setNodes((nds) => [
              ...nds,
              {
                id: uid(),
                type: item.kind,
                position,
                // 从资产库放入 = 展示节点(uploaded,不带生成 composer)
                data: { title: "", url: item.url, uploaded: true },
              },
            ])
            setAssetLibOpen(false)
          }}
        />
      )}
      </div>
    </CanvasContext.Provider>
  )
}
