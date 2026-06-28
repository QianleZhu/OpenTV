"use client"

import { useRef, useState, useCallback, useEffect } from "react"
import { AnimatePresence } from "motion/react"
import {
  Sparkles,
  FileText,
  Image as ImageIcon,
  AudioLines,
  Clapperboard,
  Film,
  Send,
  Loader2,
  CheckCircle2,
  Plus,
  Minus,
  Maximize2,
  Play,
} from "lucide-react"
import { WF_NODES, WF_EDGES, type CanvasNode, type NodeIcon, type RunState } from "@/lib/workflow-data"
import { NodeDetailDrawer } from "./node-detail-drawer"

const NODE_W = 220
const NODE_H = 88

const icons: Record<NodeIcon, React.ComponentType<{ className?: string }>> = {
  Sparkles,
  FileText,
  Image: ImageIcon,
  AudioLines,
  Clapperboard,
  Film,
  Send,
}

const stateDot: Record<RunState, string> = {
  done: "bg-vermilion",
  running: "bg-vermilion",
  queued: "bg-muted-foreground",
  idle: "bg-muted-foreground/50",
}

export function WorkflowCanvas() {
  const [nodes, setNodes] = useState<CanvasNode[]>(WF_NODES)
  const [view, setView] = useState({ x: 40, y: 30, k: 0.9 })
  const [selected, setSelected] = useState<string | null>("image")
  const containerRef = useRef<HTMLDivElement>(null)
  const drag = useRef<
    | { type: "pan"; sx: number; sy: number; ox: number; oy: number }
    | { type: "node"; id: string; sx: number; sy: number; ox: number; oy: number }
    | null
  >(null)
  const moved = useRef(false)
  const kRef = useRef(view.k)

  const onPointerMove = useCallback((e: PointerEvent) => {
    const d = drag.current
    if (!d) return
    moved.current = true
    if (d.type === "pan") {
      setView((v) => ({ ...v, x: d.ox + (e.clientX - d.sx), y: d.oy + (e.clientY - d.sy) }))
    } else {
      setNodes((ns) =>
        ns.map((n) =>
          n.id === d.id
            ? {
                ...n,
                x: d.ox + (e.clientX - d.sx) / kRef.current,
                y: d.oy + (e.clientY - d.sy) / kRef.current,
              }
            : n,
        ),
      )
    }
  }, [])

  // keep latest k without re-binding listeners
  useEffect(() => {
    kRef.current = view.k
  }, [view.k])

  const onPointerUp = useCallback(() => {
    drag.current = null
  }, [])

  useEffect(() => {
    window.addEventListener("pointermove", onPointerMove)
    window.addEventListener("pointerup", onPointerUp)
    return () => {
      window.removeEventListener("pointermove", onPointerMove)
      window.removeEventListener("pointerup", onPointerUp)
    }
  }, [onPointerMove, onPointerUp])

  function startPan(e: React.PointerEvent) {
    if ((e.target as HTMLElement).closest("[data-node]")) return
    moved.current = false
    drag.current = { type: "pan", sx: e.clientX, sy: e.clientY, ox: view.x, oy: view.y }
    setSelected(null)
  }

  function startNodeDrag(e: React.PointerEvent, n: CanvasNode) {
    e.stopPropagation()
    moved.current = false
    drag.current = { type: "node", id: n.id, sx: e.clientX, sy: e.clientY, ox: n.x, oy: n.y }
  }

  function onWheel(e: React.WheelEvent) {
    const rect = containerRef.current?.getBoundingClientRect()
    if (!rect) return
    const px = e.clientX - rect.left
    const py = e.clientY - rect.top
    setView((v) => {
      const k = Math.min(1.8, Math.max(0.4, v.k * (1 - e.deltaY * 0.0012)))
      const wx = (px - v.x) / v.k
      const wy = (py - v.y) / v.k
      return { k, x: px - wx * k, y: py - wy * k }
    })
  }

  function zoomBy(factor: number) {
    setView((v) => {
      const rect = containerRef.current?.getBoundingClientRect()
      const px = rect ? rect.width / 2 : 400
      const py = rect ? rect.height / 2 : 300
      const k = Math.min(1.8, Math.max(0.4, v.k * factor))
      const wx = (px - v.x) / v.k
      const wy = (py - v.y) / v.k
      return { k, x: px - wx * k, y: py - wy * k }
    })
  }

  function fit() {
    setView({ x: 40, y: 30, k: 0.9 })
  }

  const nodeById = (id: string) => nodes.find((n) => n.id === id)!
  const selectedNode = selected ? nodes.find((n) => n.id === selected) : null

  return (
    <div className="relative flex-1 overflow-hidden min-h-[78vh] lg:h-screen lg:min-h-0" style={{ touchAction: "none" }}>
      {/* header overlay */}
      <div className="pointer-events-none absolute left-0 right-0 top-0 z-20 flex items-start justify-between p-4 sm:p-5">
        <div className="pointer-events-auto rounded-xl border border-border bg-card/90 px-4 py-2.5 backdrop-blur">
          <h1 className="font-heading text-base font-medium text-ink">工作流 · EP.07 白帝城托孤</h1>
          <p className="text-xs text-muted-foreground">点开任意节点,看它正在调用什么、想什么、做出了什么</p>
        </div>
        <button className="pointer-events-auto inline-flex items-center gap-2 rounded-full bg-ink px-4 py-2 text-sm font-medium text-paper transition-transform hover:scale-[1.02]">
          <Play className="h-3.5 w-3.5 fill-current" /> 运行
        </button>
      </div>

      {/* canvas */}
      <div
        ref={containerRef}
        onPointerDown={startPan}
        onWheel={onWheel}
        className="dot-grid h-full w-full cursor-grab active:cursor-grabbing"
      >
        <div
          className="absolute left-0 top-0 origin-top-left"
          style={{ transform: `translate(${view.x}px, ${view.y}px) scale(${view.k})` }}
        >
          {/* edges */}
          <svg className="pointer-events-none absolute left-0 top-0 overflow-visible" width={1} height={1}>
            {WF_EDGES.map((edge) => {
              const a = nodeById(edge.from)
              const b = nodeById(edge.to)
              const sx = a.x + NODE_W
              const sy = a.y + NODE_H / 2
              const tx = b.x
              const ty = b.y + NODE_H / 2
              const dx = Math.max(50, (tx - sx) / 2)
              const active = a.state === "done" || a.state === "running"
              const d = `M ${sx} ${sy} C ${sx + dx} ${sy}, ${tx - dx} ${ty}, ${tx} ${ty}`
              return (
                <g key={`${edge.from}-${edge.to}`}>
                  <path d={d} fill="none" stroke="var(--border)" strokeWidth={2} />
                  {active && (
                    <path
                      d={d}
                      fill="none"
                      stroke="var(--vermilion)"
                      strokeWidth={2}
                      strokeDasharray="6 8"
                      className="edge-flow"
                    />
                  )}
                </g>
              )
            })}
          </svg>

          {/* nodes */}
          {nodes.map((n) => {
            const Icon = icons[n.icon]
            const isSel = selected === n.id
            return (
              <div
                key={n.id}
                data-node
                onPointerDown={(e) => startNodeDrag(e, n)}
                onClick={() => {
                  if (!moved.current) setSelected(n.id)
                }}
                style={{ left: n.x, top: n.y, width: NODE_W, height: NODE_H }}
                className={`absolute flex cursor-grab flex-col rounded-2xl border bg-card p-3 shadow-sm transition-shadow active:cursor-grabbing ${
                  isSel ? "border-vermilion ring-2 ring-vermilion/20" : "border-border hover:border-muted-foreground/40"
                }`}
              >
                <div className="flex items-center gap-2.5">
                  <span
                    className={`flex h-9 w-9 shrink-0 items-center justify-center rounded-xl ${
                      n.kind === "Agent" ? "bg-vermilion/10 text-vermilion" : "bg-accent text-ink"
                    }`}
                  >
                    <Icon className="h-[18px] w-[18px]" />
                  </span>
                  <div className="min-w-0 flex-1">
                    <p className="truncate text-sm font-medium text-ink">{n.label}</p>
                    <p className="truncate text-[11px] text-muted-foreground">{n.tool}</p>
                  </div>
                  <NodeStateBadge state={n.state} />
                </div>

                {n.state === "running" && typeof n.progress === "number" && (
                  <div className="mt-auto h-1 overflow-hidden rounded-full bg-muted">
                    <div className="h-full rounded-full bg-vermilion transition-all" style={{ width: `${n.progress}%` }} />
                  </div>
                )}

                {/* ports */}
                {n.id !== "trigger" && (
                  <span className="absolute -left-1.5 top-1/2 h-3 w-3 -translate-y-1/2 rounded-full border-2 border-card bg-muted-foreground" />
                )}
                {n.id !== "final" && (
                  <span
                    className={`absolute -right-1.5 top-1/2 h-3 w-3 -translate-y-1/2 rounded-full border-2 border-card ${
                      n.state === "done" || n.state === "running" ? "bg-vermilion" : "bg-muted-foreground"
                    }`}
                  />
                )}
              </div>
            )
          })}
        </div>
      </div>

      {/* zoom controls */}
      <div className="absolute bottom-4 left-4 z-20 flex items-center gap-1 rounded-xl border border-border bg-card/90 p-1 backdrop-blur sm:bottom-5 sm:left-5">
        <button onClick={() => zoomBy(0.85)} aria-label="缩小" className="flex h-8 w-8 items-center justify-center rounded-lg text-muted-foreground hover:bg-accent hover:text-ink">
          <Minus className="h-4 w-4" />
        </button>
        <span className="w-12 text-center text-xs tabular-nums text-muted-foreground">{Math.round(view.k * 100)}%</span>
        <button onClick={() => zoomBy(1.18)} aria-label="放大" className="flex h-8 w-8 items-center justify-center rounded-lg text-muted-foreground hover:bg-accent hover:text-ink">
          <Plus className="h-4 w-4" />
        </button>
        <div className="mx-0.5 h-5 w-px bg-border" />
        <button onClick={fit} aria-label="复位" className="flex h-8 w-8 items-center justify-center rounded-lg text-muted-foreground hover:bg-accent hover:text-ink">
          <Maximize2 className="h-4 w-4" />
        </button>
      </div>

      {/* legend */}
      <div className="absolute bottom-4 right-4 z-20 hidden items-center gap-3 rounded-xl border border-border bg-card/90 px-3 py-2 text-[11px] text-muted-foreground backdrop-blur sm:flex">
        <span className="flex items-center gap-1.5"><span className="h-2 w-2 rounded-full bg-vermilion/10 ring-1 ring-vermilion" />Agent</span>
        <span className="flex items-center gap-1.5"><span className="h-2 w-2 rounded-full bg-accent ring-1 ring-border" />工具</span>
        <span className="text-muted-foreground/60">滚轮缩放 · 拖拽移动</span>
      </div>

      {/* detail drawer */}
      <AnimatePresence>
        {selectedNode && <NodeDetailDrawer node={selectedNode} onClose={() => setSelected(null)} />}
      </AnimatePresence>
    </div>
  )
}

function NodeStateBadge({ state }: { state: RunState }) {
  if (state === "running")
    return <Loader2 className="h-4 w-4 shrink-0 animate-spin text-vermilion" />
  if (state === "done")
    return <CheckCircle2 className="h-4 w-4 shrink-0 text-vermilion" />
  return (
    <span className={`h-2.5 w-2.5 shrink-0 rounded-full ${stateDot[state]}`} title={state} />
  )
}
