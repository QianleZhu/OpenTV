"use client"

// 图片标注:全屏,在图片上用多色画笔自由涂画,可撤销/清除,保存时把标注合成进图片。
// 保存 = 原图(自然尺寸)+ 标注笔迹 → 新 PNG blob → 交给 onSave(节点走上传落库)。
// 注:跨域图片合成需 OSS 返回 CORS 头;taint 导致 toBlob 失败时提示。

import { useEffect, useRef, useState } from "react"
import { createPortal } from "react-dom"
import { Loader2, Pen, Redo2, Trash2, Undo2, X } from "lucide-react"
import { cn } from "@/lib/utils"

const COLORS = ["#ef4444", "#f59e0b", "#22c55e", "#3b82f6", "#a855f7", "#ffffff", "#111111"]
type Point = { x: number; y: number }
type Stroke = { color: string; width: number; points: Point[] }

export function ImageAnnotator({
  url,
  onClose,
  onSave,
}: {
  url: string
  onClose: () => void
  onSave: (blob: Blob) => Promise<void>
}) {
  const imgRef = useRef<HTMLImageElement | null>(null)
  const canvasRef = useRef<HTMLCanvasElement | null>(null)
  const drawing = useRef(false)
  const [color, setColor] = useState(COLORS[0])
  const [width, setWidth] = useState(6)
  const [strokes, setStrokes] = useState<Stroke[]>([])
  const [redo, setRedo] = useState<Stroke[]>([])
  const [ready, setReady] = useState(false)
  const [saving, setSaving] = useState(false)
  const [err, setErr] = useState<string | null>(null)

  // 重绘覆盖层(显示尺寸)
  const paint = () => {
    const cv = canvasRef.current
    const ctx = cv?.getContext("2d")
    if (!cv || !ctx) return
    ctx.clearRect(0, 0, cv.width, cv.height)
    ctx.lineCap = "round"
    ctx.lineJoin = "round"
    for (const s of strokes) drawStroke(ctx, s, 1)
  }
  useEffect(paint)

  // 图片载入 → 覆盖层对齐显示尺寸
  const onImgLoad = () => {
    const img = imgRef.current
    const cv = canvasRef.current
    if (!img || !cv) return
    cv.width = img.clientWidth
    cv.height = img.clientHeight
    setReady(true)
    paint()
  }

  const relPoint = (e: React.PointerEvent): Point => {
    const cv = canvasRef.current!
    const r = cv.getBoundingClientRect()
    return { x: e.clientX - r.left, y: e.clientY - r.top }
  }

  const down = (e: React.PointerEvent) => {
    drawing.current = true
    ;(e.target as HTMLElement).setPointerCapture(e.pointerId)
    setRedo([])
    setStrokes((s) => [...s, { color, width, points: [relPoint(e)] }])
  }
  const move = (e: React.PointerEvent) => {
    if (!drawing.current) return
    setStrokes((s) => {
      if (s.length === 0) return s
      const last = s[s.length - 1]
      return [...s.slice(0, -1), { ...last, points: [...last.points, relPoint(e)] }]
    })
  }
  const up = () => {
    drawing.current = false
  }

  const undo = () =>
    setStrokes((s) => {
      if (s.length === 0) return s
      setRedo((r) => [...r, s[s.length - 1]])
      return s.slice(0, -1)
    })
  const redoFn = () =>
    setRedo((r) => {
      if (r.length === 0) return r
      setStrokes((s) => [...s, r[r.length - 1]])
      return r.slice(0, -1)
    })

  const save = async () => {
    const img = imgRef.current
    if (!img || saving) return
    setErr(null)
    setSaving(true)
    try {
      const nw = img.naturalWidth || img.clientWidth
      const nh = img.naturalHeight || img.clientHeight
      const scale = nw / img.clientWidth // 显示 → 自然尺寸
      const out = document.createElement("canvas")
      out.width = nw
      out.height = nh
      const ctx = out.getContext("2d")!
      ctx.drawImage(img, 0, 0, nw, nh)
      ctx.lineCap = "round"
      ctx.lineJoin = "round"
      for (const s of strokes) drawStroke(ctx, s, scale)
      const blob = await new Promise<Blob | null>((resolve, reject) => {
        try {
          out.toBlob((b) => resolve(b), "image/png")
        } catch (e) {
          reject(e) // 跨域 taint
        }
      })
      if (!blob) throw new Error("导出失败")
      await onSave(blob)
      onClose()
    } catch (e) {
      setErr(
        e instanceof DOMException || (e as Error)?.message?.includes("taint")
          ? "图片跨域,无法保存标注(需为 OSS 配置 CORS)"
          : e instanceof Error
            ? e.message
            : "保存失败",
      )
      setSaving(false)
    }
  }

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && onClose()
    window.addEventListener("keydown", onKey)
    return () => window.removeEventListener("keydown", onKey)
  }, [onClose])

  return createPortal(
    <div className="fixed inset-0 z-[90] flex flex-col items-center justify-center bg-foreground/85 p-6">
      {/* 工具栏 */}
      <div className="mb-3 flex items-center gap-2 rounded-2xl border border-border bg-card px-3 py-2 shadow-xl">
        <button onClick={onClose} className="flex items-center gap-1 rounded-lg px-2 py-1.5 text-sm text-ink hover:bg-accent">
          <X className="h-4 w-4" /> 标注
        </button>
        <span className="h-5 w-px bg-border" />
        <span className="flex h-8 w-8 items-center justify-center rounded-lg bg-accent text-ink" title="画笔">
          <Pen className="h-4 w-4" />
        </span>
        {/* 颜色 */}
        <div className="flex items-center gap-1">
          {COLORS.map((c) => (
            <button
              key={c}
              onClick={() => setColor(c)}
              className={cn(
                "h-5 w-5 rounded-full border transition-transform hover:scale-110",
                color === c ? "border-ink ring-2 ring-foreground/20" : "border-border",
              )}
              style={{ backgroundColor: c }}
            />
          ))}
        </div>
        {/* 粗细 */}
        <input
          type="range"
          min={2}
          max={24}
          value={width}
          onChange={(e) => setWidth(Number(e.target.value))}
          className="w-24 accent-vermilion"
          title="笔触粗细"
        />
        <span className="h-5 w-px bg-border" />
        <button onClick={undo} disabled={strokes.length === 0} className="flex h-8 w-8 items-center justify-center rounded-lg text-muted-foreground hover:bg-accent hover:text-ink disabled:opacity-30" title="撤销">
          <Undo2 className="h-4 w-4" />
        </button>
        <button onClick={redoFn} disabled={redo.length === 0} className="flex h-8 w-8 items-center justify-center rounded-lg text-muted-foreground hover:bg-accent hover:text-ink disabled:opacity-30" title="重做">
          <Redo2 className="h-4 w-4" />
        </button>
        <button onClick={() => { setStrokes([]); setRedo([]) }} disabled={strokes.length === 0} className="flex h-8 w-8 items-center justify-center rounded-lg text-destructive hover:bg-destructive/10 disabled:opacity-30" title="清除">
          <Trash2 className="h-4 w-4" />
        </button>
        <span className="h-5 w-px bg-border" />
        <button
          onClick={() => void save()}
          disabled={saving}
          className="flex items-center gap-1.5 rounded-lg bg-ink px-4 py-1.5 text-sm font-medium text-paper hover:opacity-90 disabled:opacity-50"
        >
          {saving ? <Loader2 className="h-4 w-4 animate-spin" /> : null}
          保存
        </button>
      </div>
      {err && <p className="mb-2 rounded-lg bg-destructive px-3 py-1.5 text-xs text-paper">{err}</p>}

      {/* 画布 */}
      <div className="relative max-h-[80vh] max-w-[90vw]">
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img
          ref={imgRef}
          src={url}
          alt=""
          crossOrigin="anonymous"
          onLoad={onImgLoad}
          className="max-h-[80vh] max-w-[90vw] rounded-lg object-contain shadow-2xl"
        />
        <canvas
          ref={canvasRef}
          onPointerDown={down}
          onPointerMove={move}
          onPointerUp={up}
          onPointerLeave={up}
          className={cn("absolute left-0 top-0 touch-none", ready ? "cursor-crosshair" : "pointer-events-none")}
        />
      </div>
    </div>,
    document.body,
  )
}

function drawStroke(ctx: CanvasRenderingContext2D, s: Stroke, scale: number) {
  if (s.points.length === 0) return
  ctx.strokeStyle = s.color
  ctx.lineWidth = s.width * scale
  ctx.beginPath()
  ctx.moveTo(s.points[0].x * scale, s.points[0].y * scale)
  for (const p of s.points.slice(1)) ctx.lineTo(p.x * scale, p.y * scale)
  if (s.points.length === 1) ctx.lineTo(s.points[0].x * scale + 0.1, s.points[0].y * scale) // 单点也可见
  ctx.stroke()
}
