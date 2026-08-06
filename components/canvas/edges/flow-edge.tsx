"use client"

// 画布连线:hover 时线变粗 + 一段流光沿线移动;停留 0.5s 后**在指针处**浮出剪刀,点击删除这根连线。
// 参考 LibTV 连线交互。
//
// 剪刀出现在指针处、随后**钉住不动**:长线的中点常常离手很远,要横穿半张画布去点;
// 但也不能让它一直跟着鼠标——那样越靠近它越躲开,永远点不到。所以「出现时取一次指针位置」。

import { memo, useEffect, useRef, useState, type MouseEvent as ReactMouseEvent } from "react"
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
  const { setEdges, screenToFlowPosition } = useReactFlow()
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
  // 剪刀落点(画布坐标)。null = 还没定,用线中点兜底
  const [cutAt, setCutAt] = useState<{ x: number; y: number } | null>(null)
  const leaveTimer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined)
  // 指针位置记在 ref 里而不是 state:mousemove 很密,存 state 会让这根线每像素重渲一次
  const pointer = useRef<{ x: number; y: number } | null>(null)
  // 线中点兜底值也走 ref,免得把 labelX/labelY 写进 effect 依赖——拖动节点时会不停重置计时器
  const mid = useRef({ x: labelX, y: labelY })
  mid.current = { x: labelX, y: labelY }

  const track = (e: ReactMouseEvent) => {
    pointer.current = screenToFlowPosition({ x: e.clientX, y: e.clientY })
  }

  // 进/出用延迟关闭:让鼠标从线移到剪刀按钮时不闪断
  const enter = (e?: ReactMouseEvent) => {
    if (e) track(e)
    clearTimeout(leaveTimer.current)
    setHovered(true)
  }
  const leave = () => {
    leaveTimer.current = setTimeout(() => setHovered(false), 150)
  }

  // hover 停留 0.5s 后才出剪刀,落点取「此刻」的指针位置
  useEffect(() => {
    if (!hovered) {
      setShowCut(false)
      return
    }
    const t = setTimeout(() => {
      setCutAt(pointer.current ?? mid.current)
      setShowCut(true)
    }, 500)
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
        onMouseMove={track}
        // 剪刀已经浮出后,线的 mouseleave 不再负责收起:剪刀就压在指针上,线必然会收到
        // leave,若还照常启动关闭计时器,剪刀会刚出现就被自己关掉。交给按钮自己的 mouseleave
        onMouseLeave={() => {
          if (!showCut) leave()
        }}
      />
      {/* 剪刀:hover 0.5s 后在指针处浮出,点击删线 */}
      {showCut && (
        <EdgeLabelRenderer>
          <button
            type="button"
            onMouseEnter={() => enter()}
            onMouseLeave={leave}
            onClick={() => setEdges((es) => es.filter((e) => e.id !== id))}
            title="删除连线"
            aria-label="删除连线"
            className="nodrag nopan pointer-events-auto absolute flex h-7 w-7 -translate-x-1/2 -translate-y-1/2 items-center justify-center rounded-full border border-border bg-card text-muted-foreground shadow-md transition-colors hover:border-destructive/40 hover:text-destructive"
            style={{ left: cutAt?.x ?? labelX, top: cutAt?.y ?? labelY }}
          >
            <Scissors className="h-3.5 w-3.5" />
          </button>
        </EdgeLabelRenderer>
      )}
    </>
  )
})
