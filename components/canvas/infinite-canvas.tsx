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

  // 空状态入场:元素依次淡入上移(anime.js v4)
  useEffect(() => {
    if (!isEmpty || !introRef.current) return
    const items = introRef.current.querySelectorAll("[data-intro]")
    animate(items, {
      opacity: [0, 1],
      translateY: [18, 0],
      delay: stagger(90),
      duration: 700,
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
          <Background variant={BackgroundVariant.Dots} gap={24} size={1.5} color="var(--border)" />
          <Controls showInteractive={false} position="bottom-right" />
        </ReactFlow>

        {/* 顶部极简栏 */}
        <header className="pointer-events-none absolute inset-x-0 top-0 z-10 flex items-center justify-between px-5 py-4">
          <div className="pointer-events-auto flex items-center gap-2.5 rounded-full border border-border bg-card/80 px-3 py-2 shadow-sm backdrop-blur">
            <Link
              href="/workspace"
              aria-label="返回工作台"
              className="flex h-6 w-6 items-center justify-center rounded-full text-muted-foreground transition-colors hover:text-ink"
            >
              <ArrowLeft className="h-4 w-4" />
            </Link>
            <span className="max-w-[40vw] truncate text-sm font-medium text-ink">{projectName}</span>
          </div>

          {!agentOpen && (
            <button
              onClick={() => setAgentOpen(true)}
              className="pointer-events-auto flex items-center gap-1.5 rounded-full border border-border bg-card/80 px-3 py-2 text-xs font-medium text-ink shadow-sm backdrop-blur transition-colors hover:border-foreground/20"
            >
              <Sparkles className="h-3.5 w-3.5 text-vermilion" />
              Agent
            </button>
          )}
        </header>

        {/* 空状态引导(画布本身可自由平移缩放,容器不拦事件) */}
        {isEmpty && (
          <div
            ref={introRef}
            className="pointer-events-none absolute inset-0 z-0 flex flex-col items-center justify-center px-6 text-center"
          >
            <div
              data-intro
              className="flex h-16 w-16 items-center justify-center rounded-2xl border border-border bg-card shadow-sm"
            >
              <Plus className="h-7 w-7 text-vermilion" />
            </div>
            <h2 data-intro className="mt-5 font-heading text-xl font-semibold tracking-tight text-ink">
              空白画布
            </h2>
            <p data-intro className="mt-2 max-w-xs text-sm leading-relaxed text-muted-foreground">
              这里是你的创作起点。节点体系正在开发中,很快就能在画布上添加脚本、分镜、视频节点。
            </p>
            <button
              data-intro
              disabled
              className="pointer-events-auto mt-6 inline-flex items-center gap-1.5 rounded-full border border-dashed border-border bg-card px-4 py-2 text-sm text-muted-foreground opacity-70"
            >
              <Plus className="h-4 w-4" /> 添加节点(即将开放)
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
            animate={{ width: 380 }}
            exit={{ width: 0 }}
            transition={{ type: "spring", stiffness: 320, damping: 34 }}
            className="relative h-full shrink-0 overflow-hidden border-l border-border bg-card"
          >
            <div className="absolute inset-y-0 right-0 w-[380px]">
              <CanvasAgentPanel onClose={() => setAgentOpen(false)} />
            </div>
          </motion.aside>
        )}
      </AnimatePresence>
    </div>
  )
}
