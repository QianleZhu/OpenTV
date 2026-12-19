"use client"

// 画布连线:hover 时线变粗 + 一段流光沿线移动;停留 0.5s 后**在指针处**浮出剪刀,点击删除这根连线。
// 参考 LibTV 连线交互。
//
// 剪刀出现在指针处、随后**钉住不动**:长线的中点常常离手很远,要横穿半张画布去点;
// 但也不能让它一直跟着鼠标——那样越靠近它越躲开,永远点不到。所以「出现时取一次指针位置」。

import { memo, useEffect, useRef, useState, type MouseEvent as ReactMouseEvent } from "react"
import { useCanvasStore } from "../canvas-context"
import { EdgeToolbar, getBezierPath, useReactFlow, useStore, type EdgeProps } from "@xyflow/react"
import { Scissors } from "lucide-react"

export const FlowEdge = memo(function FlowEdge({
  id,
  selected,
  source,
  target,
  sourceX,
  sourceY,
  targetX,
  targetY,
  sourcePosition,
  targetPosition,
}: EdgeProps) {
  const { onEdgesChange } = useCanvasStore(s => s.graph)
  const { screenToFlowPosition } = useReactFlow()
  const [edgePath, labelX, labelY] = getBezierPath({
    sourceX,
    sourceY,
    sourcePosition,
    targetX,
    targetY,
    targetPosition,
  })
  // 悬停状态按**区域各记一份**(线 / 剪刀按钮),hovered = 两者之一。
  //
  // 曾经是一个 hovered + 「剪刀浮出后就不让线负责收起」,理由是「剪刀压在指针上,
  // 线必然收到 leave」—— 这个假设不成立:剪刀钉在它出现那一刻的指针位置,
  // 之后沿线移动(还在线上、不触发 leave)指针就飘离了按钮,于是线被规则挡住不收、
  // 按钮又从没收到过 leave,连线永远卡在高亮态、剪刀也不消失。
  // 两个区域对称地各管自己的进出,就不可能卡住。
  // 选中节点时,它的进线和出线一起高亮 —— 一眼看清「这个节点吃什么、喂给谁」。
  // 用 useStore 取布尔值而不是 useNodes():后者任何节点变化(包括拖动时每一帧)
  // 都会让每根线重渲;选择器返回原始布尔值时只在真的变了才重渲。
  const linked = useStore((s) => {
    const a = s.nodeLookup.get(source)
    const b = s.nodeLookup.get(target)
    return !!(a?.selected || b?.selected)
  })

  const [overLine, setOverLine] = useState(false)
  const [overCut, setOverCut] = useState(false)
  const [hovered, setHovered] = useState(false)
  const [showCut, setShowCut] = useState(false)
  // 剪刀落点(画布坐标)。null = 还没定,用线中点兜底
  const [cutAt, setCutAt] = useState<{ x: number; y: number } | null>(null)
  // 指针位置记在 ref 里而不是 state:mousemove 很密,存 state 会让这根线每像素重渲一次
  const pointer = useRef<{ x: number; y: number } | null>(null)
  // 线中点兜底值也走 ref,免得把 labelX/labelY 写进 effect 依赖——拖动节点时会不停重置计时器
  const mid = useRef({ x: labelX, y: labelY })
  mid.current = { x: labelX, y: labelY }

  const track = (e: ReactMouseEvent) => {
    pointer.current = screenToFlowPosition({ x: e.clientX, y: e.clientY })
  }

  // 离开给 150ms 宽限:从线移到剪刀按钮的那一瞬两边都不在,不宽限会闪断
  useEffect(() => {
    if (overLine || overCut) {
      setHovered(true)
      return
    }
    const t = setTimeout(() => setHovered(false), 150)
    return () => clearTimeout(t)
  }, [overLine, overCut])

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
      {/* 可见线:用墨色(与浅底相反),看得清。hover 或「端点被选中」都变粗 */}
      <path
        d={edgePath}
        fill="none"
        style={{
          stroke: hovered || linked ? "var(--vermilion)" : "var(--foreground)",
          strokeWidth: hovered ? 3 : linked ? 2.5 : 1.5,
          transition: "stroke-width 0.15s, stroke 0.15s",
        }}
      />
      {/* 流光只给 hover:选中态的线可能有好几根,全都跑流光会很吵 */}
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
        onMouseEnter={(e) => {
          track(e)
          setOverLine(true)
        }}
        onMouseMove={track}
        onMouseLeave={() => setOverLine(false)}
      />
      {/* 剪刀:hover 0.5s 后在指针处浮出,点击删线 */}
      {(showCut || selected) && (
        <EdgeToolbar edgeId={id} isVisible
          x={showCut ? cutAt?.x ?? labelX : labelX}
          y={showCut ? cutAt?.y ?? labelY : labelY}>
          <button
            type="button"
            onMouseEnter={() => setOverCut(true)}
            onMouseLeave={() => setOverCut(false)}
            onClick={() => onEdgesChange([{ type: "remove", id }])}
            title="删除连线"
            aria-label="删除连线"
            className="nodrag nopan pointer-events-auto flex h-7 w-7 items-center justify-center rounded-full border border-border bg-card text-muted-foreground shadow-md transition-colors hover:border-destructive/40 hover:text-destructive"
          >
            <Scissors className="h-3.5 w-3.5" />
          </button>
        </EdgeToolbar>
      )}
    </>
  )
})
