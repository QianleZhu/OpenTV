"use client"

// 画布连线:hover 时线变粗 + 一段流光沿线移动;停留 0.5s 后线中点浮出剪刀,点击删除这根连线。
// 参考 LibTV 连线交互。

import { memo, useEffect, useRef, useState } from "react"
import { EdgeLabelRenderer, getBezierPath, useReactFlow, type EdgeProps } from "@xyflow/react"
import { Scissors } from "lucide-react"

export const FlowEdge = memo(function FlowEdge({
  id,
  sourceX,
  sourceY,
  targetX,
  targetY,
  sourcePosition,
  targetPosition,
}: EdgeProps) {
  const { setEdges } = useReactFlow()
  const [edgePath, labelX, labelY] = getBezierPath({
    sourceX,
    sourceY,
    sourcePosition,
    targetX,
    targetY,
    targetPosition,
  })
  const [hovered, setHovered] = useState(false)
  const [showCut, setShowCut] = useState(false)
  const leaveTimer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined)

  // 进/出用延迟关闭:让鼠标从线移到剪刀按钮时不闪断
  const enter = () => {
    clearTimeout(leaveTimer.current)
    setHovered(true)
  }
  const leave = () => {
    leaveTimer.current = setTimeout(() => setHovered(false), 150)
  }

  // hover 停留 0.5s 后才出剪刀
  useEffect(() => {
    if (!hovered) {
      setShowCut(false)
      return
    }
    const t = setTimeout(() => setShowCut(true), 500)
    return () => clearTimeout(t)
  }, [hovered])

  return (
    <>
      {/* 可见线:用墨色(与浅底相反),看得清;hover 变粗 */}
      <path
        d={edgePath}
        fill="none"
        style={{ stroke: "var(--foreground)", strokeWidth: hovered ? 3 : 1.5, transition: "stroke-width 0.15s" }}
      />
      {/* hover 流光 */}
      {hovered && (
        <path d={edgePath} fill="none" strokeLinecap="round" className="edge-glow" style={{ stroke: "var(--vermilion)", strokeWidth: 3 }} />
      )}
      {/* 透明热区:加宽 hover 命中范围 */}
      <path
        d={edgePath}
        fill="none"
        stroke="transparent"
        strokeWidth={22}
        style={{ cursor: "pointer" }}
        onMouseEnter={enter}
        onMouseLeave={leave}
      />
      {/* 剪刀:hover 0.5s 后浮出,点击删线 */}
      {showCut && (
        <EdgeLabelRenderer>
          <button
            type="button"
            onMouseEnter={enter}
            onMouseLeave={leave}
            onClick={() => setEdges((es) => es.filter((e) => e.id !== id))}
            title="删除连线"
            aria-label="删除连线"
            className="nodrag nopan pointer-events-auto absolute flex h-7 w-7 -translate-x-1/2 -translate-y-1/2 items-center justify-center rounded-full border border-border bg-card text-muted-foreground shadow-md transition-colors hover:border-destructive/40 hover:text-destructive"
            style={{ left: labelX, top: labelY }}
          >
            <Scissors className="h-3.5 w-3.5" />
          </button>
        </EdgeLabelRenderer>
      )}
    </>
  )
})
