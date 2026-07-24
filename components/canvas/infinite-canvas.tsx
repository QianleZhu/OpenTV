"use client"

import { useEffect, useRef, useState } from "react"
import Link from "next/link"
import { AnimatePresence, motion } from "motion/react"
import {
  ReactFlow,
  ReactFlowProvider,
  Background,
  BackgroundVariant,
  Controls,
  useNodesState,
  useEdgesState,
  type Node,
  type Edge,
} from "@xyflow/react"
import "@xyflow/react/dist/style.css"
import { ArrowLeft, Plus, Sparkles } from "lucide-react"
import { animate, stagger } from "animejs"
import { CanvasAgentPanel } from "./canvas-agent-panel"

/// 画布图(第一步只做空壳:节点/连线/视口)。后续节点体系落地时再细化类型。
export type CanvasGraph = {
  nodes: unknown[]
  edges: unknown[]
  viewport?: { x: number; y: number; zoom: number }
}

export function InfiniteCanvas(props: {
  projectId: string
  projectName: string
  initialGraph: CanvasGraph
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
}: {
  projectId: string
  projectName: string
  initialGraph: CanvasGraph
}) {
  const [nodes, , onNodesChange] = useNodesState<Node>((initialGraph.nodes as Node[]) ?? [])
  const [edges, , onEdgesChange] = useEdgesState<Edge>((initialGraph.edges as Edge[]) ?? [])
  const [agentOpen, setAgentOpen] = useState(true)
  const introRef = useRef<HTMLDivElement>(null)
  const isEmpty = nodes.length === 0

  // 空状态入场:元素依次淡入 + 轻微上移与放大(anime.js v4),克制不花哨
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

  return (
    <div className="fixed inset-0 flex bg-background">
      {/* 画布主区 */}
      <div className="relative min-w-0 flex-1">
        <ReactFlow
          nodes={nodes}
          edges={edges}
          onNodesChange={onNodesChange}
          onEdgesChange={onEdgesChange}
          defaultViewport={initialGraph.viewport ?? { x: 0, y: 0, zoom: 1 }}
          minZoom={0.2}
          maxZoom={2.5}
          proOptions={{ hideAttribution: true }}
          className="!bg-transparent"
        >
          {/* 双层网格:疏朗的细线 + 更密的点阵,营造专业画布的纵深 */}
          <Background
            id="grid-lines"
            variant={BackgroundVariant.Lines}
            gap={112}
            lineWidth={1}
            color="var(--border)"
            style={{ opacity: 0.5 }}
          />
          <Background
            id="grid-dots"
            variant={BackgroundVariant.Dots}
            gap={28}
            size={1}
            color="var(--border)"
          />
          <Controls
            showInteractive={false}
            position="bottom-right"
            className="!rounded-xl !border !border-border !bg-card/90 !shadow-sm !backdrop-blur-xl [&>button]:!border-border [&>button]:!bg-transparent [&>button:hover]:!bg-accent"
          />
        </ReactFlow>

        {/* 极轻的中心柔光 + 边缘压暗,让空旷画布有焦点与深度(不拦事件) */}
        <div
          aria-hidden
          className="pointer-events-none absolute inset-0 z-[1]"
          style={{
            background:
              "radial-gradient(ellipse 90% 80% at 50% 42%, transparent 58%, color-mix(in oklch, var(--foreground) 4%, transparent) 100%)",
          }}
        />

        {/* 顶部浮动栏 */}
        <header className="pointer-events-none absolute inset-x-0 top-0 z-20 flex items-center justify-between px-5 py-4">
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
            <span className="ml-1.5 max-w-[36vw] truncate text-sm font-medium text-ink">
              {projectName}
            </span>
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

        {/* 空状态引导(画布可自由平移缩放,容器不拦事件) */}
        {isEmpty && (
          <div
            ref={introRef}
            className="pointer-events-none absolute inset-0 z-[2] flex flex-col items-center justify-center px-6 text-center"
          >
            <div data-intro className="relative">
              {/* 图标背后的极轻蓝色柔光,吸引视线 */}
              <div
                aria-hidden
                className="absolute inset-0 -z-10 rounded-full bg-vermilion/10 blur-2xl"
              />
              <div className="flex h-16 w-16 items-center justify-center rounded-2xl border border-border bg-card shadow-sm ring-1 ring-foreground/[0.03]">
                <Plus className="h-7 w-7 text-vermilion" strokeWidth={1.75} />
              </div>
            </div>
            <h2
              data-intro
              className="mt-6 font-heading text-xl font-semibold tracking-tight text-ink"
            >
              空白画布
            </h2>
            <p data-intro className="mt-2 max-w-xs text-sm leading-relaxed text-muted-foreground">
              这里是你的创作起点。节点体系正在开发中,很快就能在画布上添加脚本、分镜、视频节点。
            </p>
            <button
              data-intro
              disabled
              className="group pointer-events-auto mt-7 inline-flex items-center gap-2 rounded-full border border-border bg-card px-4 py-2 text-sm text-muted-foreground shadow-sm transition-all"
            >
              <span className="flex h-5 w-5 items-center justify-center rounded-full border border-dashed border-muted-foreground/40">
                <Plus className="h-3 w-3" />
              </span>
              添加节点
              <span className="text-xs text-muted-foreground/60">即将开放</span>
            </button>
          </div>
        )}
      </div>

      {/* 右侧可收起 Agent 侧栏 */}
      <AnimatePresence initial={false}>
        {agentOpen && (
          <motion.aside
            key="agent"
            initial={{ width: 0 }}
            animate={{ width: 384 }}
            exit={{ width: 0 }}
            transition={{ type: "spring", stiffness: 320, damping: 34 }}
            className="relative h-full shrink-0 overflow-hidden border-l border-border bg-card"
          >
            <div className="absolute inset-y-0 right-0 w-[384px]">
              <CanvasAgentPanel projectId={projectId} onClose={() => setAgentOpen(false)} />
            </div>
          </motion.aside>
        )}
      </AnimatePresence>
    </div>
  )
}
