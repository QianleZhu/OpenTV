"use client"

import { memo, useCallback, useMemo, useState } from "react"
import {
  ReactFlow,
  Background,
  BackgroundVariant,
  Controls,
  ControlButton,
  MiniMap,
  Panel,
  ViewportPortal,
  useStore,
  SelectionMode,
  useReactFlow,
  type Node,
  type Edge,
  type Connection,
  type OnMove,
} from "@xyflow/react"
import { Focus, Grid2X2, Map as MapIcon } from "lucide-react"
import { useCanvasStore } from "./canvas-context"
import { nodeTypes, edgeTypes, NODE_PORTS } from "./nodes/registry"

/// 单独订阅缩放比例，避免平移时更新整个画布。
function ZoomLevel() {
  const zoom = useStore(s => Math.round(s.transform[2] * 100))
  const { zoomTo } = useReactFlow()
  return (
    <Panel position="bottom-right" className="!mr-14">
      <button type="button" title="恢复 100% 缩放" onClick={() => void zoomTo(1, { duration: 200 })}
        className="rounded-full border border-border bg-card px-3 py-1 text-xs tabular-nums text-ink shadow-sm">
        {zoom}%
      </button>
    </Panel>
  )
}

/// 视口内标明画布原点，方便从远处回到初始坐标。
function GridOrigin() {
  return (
    <ViewportPortal>
      <span aria-hidden className="pointer-events-none absolute -translate-x-1/2 -translate-y-1/2 text-vermilion">+</span>
    </ViewportPortal>
  )
}

/// 每个缩略节点都会接收这个函数，稳定引用让未变化的节点跳过渲染。
function getMiniMapNodeColor(node: Node) {
  return node.selected ? "var(--vermilion)" : "var(--muted-foreground)"
}

/// 隔离父组件的拖动更新，节点位置和选中状态由 MiniMap 内部订阅。
const CanvasMiniMap = memo(function CanvasMiniMap() {
  const width = useStore(s => Math.min(168, Math.floor(s.width * 0.3)))
  // MiniMap 用数值像素计算 SVG 视口与拖动比例，仅在宽度变化时更新样式。
  const style = useMemo(() => ({ width, height: 108 }), [width])
  if (width <= 0) return null
  return (
    <MiniMap
      pannable zoomable
      position="bottom-right"
      nodeColor={getMiniMapNodeColor}
      nodeBorderRadius={6}
      bgColor="var(--card)"
      maskColor="color-mix(in oklch, var(--background) 68%, transparent)"
      maskStrokeColor="var(--vermilion)"
      maskStrokeWidth={2}
      style={style}
      className="!mr-14 !mb-14 overflow-hidden rounded-xl border border-border shadow-sm"
    />
  )
})

// React Flow 按引用同步配置，拖动期间复用静态属性以减少内部订阅通知。
const defaultEdgeOptions = { type: "flow", zIndex: -1 }
const snapGrid: [number, number] = [28, 28]
const panButtons = [1, 2]
const connectionStyle = { stroke: "var(--foreground)", strokeWidth: 1.5 }
const proOptions = { hideAttribution: true }
const origin = { x: 0, y: 0, zoom: 1 }
const labels = {
  "controls.ariaLabel": "画布导航",
  "controls.zoomIn.ariaLabel": "放大",
  "controls.zoomOut.ariaLabel": "缩小",
  "controls.fitView.ariaLabel": "显示全部节点",
  "controls.interactive.ariaLabel": "切换节点拖动、选择和连线",
  "minimap.ariaLabel": "画布小地图",
}

/// 高频图变化只更新视图，工具栏和 Agent 按各自选择器订阅。
export const CanvasViewport = memo(function CanvasViewport() {
  const [snap, setSnap] = useState(false)
  const nodes = useCanvasStore(s => s.nodes)
  const edges = useCanvasStore(s => s.edges)
  const userId = useCanvasStore(s => s.userId)
  const projectId = useCanvasStore(s => s.projectId)
  const initialViewport = useCanvasStore(s => s.initialViewport)
  const setUI = useCanvasStore(s => s.setUI)
  const { onNodesChange, onEdgesChange, onConnect, detachNode } = useCanvasStore(s => s.graph)
  const rf = useReactFlow()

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
      detachNode(node.id, { x: parent.position.x + node.position.x, y: parent.position.y + node.position.y })
    },
    [rf, detachNode],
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

  // 浏览位置只属于当前用户，不推进项目的共享版本。
  const rememberViewport = useCallback<OnMove>((_, viewport) => {
    try { localStorage.setItem(`canvas-view:${userId}:${projectId}`, JSON.stringify(viewport)) } catch { /* 偏好不可用 */ }
  }, [userId, projectId])
  // 菜单回调无需随节点位置更新。
  const openMenu = useCallback((e: React.MouseEvent | MouseEvent) => {
    e.preventDefault()
    setUI({ ctxView: "main", ctxMenu: { x: e.clientX, y: e.clientY } })
  }, [setUI])
  const closeMenu = useCallback(() => setUI({ ctxMenu: null, addOpen: false }), [setUI])

  return (
    <ReactFlow
      nodes={nodes}
      edges={edges}
      nodeTypes={nodeTypes}
      edgeTypes={edgeTypes}
      defaultEdgeOptions={defaultEdgeOptions}
      snapToGrid={snap}
      snapGrid={snapGrid}
      ariaLabelConfig={labels}
      connectionRadius={34}
      connectionLineStyle={connectionStyle}
      isValidConnection={isValidConnection}
      onNodeDragStop={onNodeDragStop}
      // Figma 式交互:滚动/双指 = 平移画布(捏合缩放保留),左键拖空白 = 框选,中/右键拖 = 平移
      panOnScroll
      zoomOnScroll={false}
      selectionOnDrag
      panOnDrag={panButtons}
      selectionMode={SelectionMode.Partial}
      onNodesChange={onNodesChange}
      onEdgesChange={onEdgesChange}
      onConnect={onConnect}
      onPaneContextMenu={openMenu}
      onPaneClick={closeMenu}
      onMoveEnd={rememberViewport}
      defaultViewport={initialViewport ?? origin}
      minZoom={0.2}
      maxZoom={2.5}
      proOptions={proOptions}
      className="!bg-transparent"
    >
      <CanvasTools snap={snap} setSnap={setSnap} />
    </ReactFlow>
  )
})

// 工具栏只关心选择、吸附和空图状态。
const CanvasTools = memo(function CanvasTools({ snap, setSnap }: {
  snap: boolean
  setSnap: React.Dispatch<React.SetStateAction<boolean>>
}) {
  const [mapOpen, setMapOpen] = useState(true)
  const selected = useCanvasStore(s => s.selectedNodeIds)
  const hasNodes = useCanvasStore(s => s.nodes.length > 0)
  const rf = useReactFlow()
  return (
    <>
      <Background
        id="grid-lines"
        variant={BackgroundVariant.Lines}
        gap={112}
        lineWidth={1}
        color="var(--border)"
        style={{ opacity: 0.5 }}
      />
      <Background id="grid-dots" variant={BackgroundVariant.Dots} gap={28} size={1} color="var(--border)" />
      {snap && <GridOrigin />}
      <ZoomLevel />
      {mapOpen && hasNodes && (
        <CanvasMiniMap />
      )}
      <Controls
        position="bottom-right"
        className="!rounded-xl !border !border-border !bg-card/90 !shadow-sm !backdrop-blur-xl [&>button]:!border-border [&>button]:!bg-transparent [&>button:hover]:!bg-accent"
      >
        <ControlButton title="聚焦选中节点" aria-label="聚焦选中节点" disabled={!selected.length}
          onClick={() => void rf.fitView({ nodes: selected.map(id => ({ id })), duration: 240, padding: 0.2 })}>
          <Focus />
        </ControlButton>
        <ControlButton title="网格吸附" aria-label="网格吸附" aria-pressed={snap}
          onClick={() => setSnap(v => !v)}>
          <Grid2X2 className={snap ? "text-vermilion" : ""} />
        </ControlButton>
        <ControlButton title="小地图" aria-label="小地图" aria-pressed={mapOpen}
          onClick={() => setMapOpen(v => !v)}>
          <MapIcon className={mapOpen ? "text-vermilion" : ""} />
        </ControlButton>
      </Controls>
    </>
  )
})
