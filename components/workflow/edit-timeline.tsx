"use client"

// 时间标尺和轨道按统一的每帧像素宽度布局。
import { useRef, type PointerEvent } from "react"
import { Clapperboard, ImageIcon, Mic, Music, Subtitles } from "lucide-react"
import { Button } from "@/components/ui/button"
import { cn } from "@/lib/utils"
import { findClip, moveClips, snapFrame, trimClip } from "@/lib/workflow/edit-commands"
import { clipEnd, editDuration, type EditClip, type EditDoc } from "@/lib/workflow/edit-schema"

const LABEL_WIDTH = 118
const trackIcon = { visual: Clapperboard, subtitle: Subtitles, voice: Mic, music: Music }
const colors = {
  visual: "bg-vermilion/10 border-vermilion/25",
  subtitle: "bg-accent border-border",
  voice: "bg-vermilion/10 border-vermilion/20",
  music: "bg-sage/15 border-sage/25",
}

// 时间码的最后一段是当前秒内的帧数。
export function timecode(frame: number, fps: number) {
  return [Math.floor(frame / fps / 3600), Math.floor(frame / fps / 60) % 60, Math.floor(frame / fps) % 60, frame % fps]
    .map((part) => String(part).padStart(2, "0")).join(":")
}

// 给媒体片段显示素材名，初稿占位保留来源信息。
export function clipLabel(clip: EditClip) {
  if (clip.kind === "subtitle") return clip.text || "空字幕"
  if (clip.kind === "image" && !clip.asset) {
    return clip.scene?.headline ? `${clip.scene.headline} · 缺图` : "配图待生成"
  }
  return clip.asset!.name
}

type Props = {
  doc: EditDoc
  shown: EditDoc
  frame: number
  scale: number
  snap: boolean
  selected: Set<string>
  activeTrack: string
  onTrack: (id: string) => void
  onSelect: (ids: Set<string>) => void
  onSeek: (frame: number, final?: boolean) => void
  onDraft: (doc: EditDoc | null) => void
  onCommit: (doc: EditDoc) => void
  onClipContextMenu?: (id: string, x: number, y: number) => void
}

// 捕获指针，让横向多选和跨轨拖动都能沿着同一手势提交。
export function EditTimeline({ doc, shown, frame, scale, snap, selected, activeTrack, onTrack, onSelect, onSeek, onDraft, onCommit, onClipContextMenu }: Props) {
  const area = useRef<HTMLDivElement>(null)
  const rulerDrag = useRef(false)
  const drag = useRef<{
    clip: EditClip; ids: Set<string>; fromX: number; fromY: number; scrollLeft: number
    mode: "move" | "start" | "end"; next: EditDoc; moved: boolean
  } | null>(null)
  const length = Math.max(editDuration(doc), editDuration(shown))
  const width = Math.max(760, length * scale + 100)
  const tick = (scale < 1 ? 4 : scale < 2 ? 2 : 1) * doc.fps
  const count = Math.ceil(width / (tick * scale))

  // 点击或拖动标尺与播放头都按滚动容器内的坐标定位。
  function locate(event: PointerEvent<HTMLElement>, final = false) {
    const scroll = area.current
    if (!scroll) return
    onSeek(Math.round((event.clientX - scroll.getBoundingClientRect().left + scroll.scrollLeft - LABEL_WIDTH) / scale), final)
  }

  // 按修饰键调整多选，选中的主体允许成组平移。
  function start(event: PointerEvent<HTMLDivElement>) {
    if (event.button !== 0) return
    const control = (event.target as HTMLElement).closest<HTMLElement>("[data-edit-clip]")
    const entry = control?.dataset.editClip && findClip(doc, control.dataset.editClip)
    if (!control || !entry) return
    const { clip, track } = entry
    const mode = control.dataset.edge === "start" ? "start" : control.dataset.edge === "end" ? "end" : "move"
    const additive = event.shiftKey || event.ctrlKey || event.metaKey
    const ids = new Set(additive ? selected : selected.has(clip.id) && mode === "move" ? selected : [clip.id])
    if (additive && ids.has(clip.id)) ids.delete(clip.id)
    else ids.add(clip.id)
    onSelect(ids)
    onTrack(track.id)
    if (!ids.has(clip.id)) return
    drag.current = { clip, ids, fromX: event.clientX, fromY: event.clientY, scrollLeft: area.current?.scrollLeft ?? 0, mode, next: doc, moved: false }
    // 捕获交给滚动区域：拖过轨道时，原片段可能已经重新挂载。
    area.current?.setPointerCapture(event.pointerId)
  }

  // 计算当前指针对应的候选稿，不进入撤销栈。
  function move(event: PointerEvent<HTMLDivElement>) {
    if (rulerDrag.current) locate(event)
    const state = drag.current
    if (!state) return
    const dx = event.clientX - state.fromX + (area.current?.scrollLeft ?? 0) - state.scrollLeft
    if (!state.moved && Math.abs(dx) + Math.abs(event.clientY - state.fromY) < 3) return
    state.moved = true
    const rawDelta = Math.round(dx / scale)
    const { clip, ids, mode } = state
    const tolerance = Math.floor(7 / scale)
    const target = document.elementFromPoint(event.clientX, event.clientY)?.closest<HTMLElement>("[data-edit-track]")?.dataset.editTrack
    const anchor = mode === "end" ? clipEnd(clip) : clip.startFrame
    const snapped = (at: number) => snapFrame(doc, at + rawDelta, frame, ids, tolerance) - at
    const offsets = mode === "move" ? [snapped(anchor), snapped(clipEnd(clip))] : [snapped(anchor)]
    const delta = snap ? offsets.filter((value) => value !== rawDelta)
      .sort((a, b) => Math.abs(a - rawDelta) - Math.abs(b - rawDelta))[0] ?? rawDelta : rawDelta
    state.next = mode === "move"
      ? moveClips(doc, ids, delta, target)
      : trimClip(doc, clip.id, mode, anchor + delta)
    onDraft(state.next)
  }

  // 松手时以最终坐标提交一次，指针取消则丢弃候选稿。
  function finish(event: PointerEvent<HTMLDivElement>, cancelled = false) {
    if (rulerDrag.current) {
      rulerDrag.current = false
      if (!cancelled) locate(event, true)
    }
    if (!cancelled && drag.current) move(event)
    const pending = drag.current
    drag.current = null
    onDraft(null)
    if (!cancelled && pending?.moved && pending.next !== doc) onCommit(pending.next)
  }

  // 标尺空白区域和播放头都可以抓取。
  function startRuler(event: PointerEvent<HTMLElement>) {
    if (event.button !== 0) return
    rulerDrag.current = true
    area.current?.setPointerCapture(event.pointerId)
    locate(event)
  }

  return (
    <div ref={area} className="min-h-0 flex-1 overflow-auto bg-accent/35"
      onPointerDown={start} onPointerMove={move} onPointerUp={finishPointer} onPointerCancel={(event) => finish(event, true)}>
      <div className="relative min-h-full min-w-full" style={{ width: LABEL_WIDTH + width }}>
        <div className="sticky top-0 z-20 flex h-8 border-b border-border bg-card text-muted-foreground">
          <span className="sticky left-0 z-10 grid shrink-0 place-content-center border-r border-border bg-card text-[11px]" style={{ width: LABEL_WIDTH }}>轨道</span>
          <div aria-label="时间标尺" onPointerDown={startRuler} className="relative flex-1 cursor-crosshair touch-none select-none font-mono text-[10px]">
            {Array.from({ length: count }, (_, index) => (
              <span key={index} className="pointer-events-none absolute bottom-0 h-5 border-l border-border pl-1" style={{ left: index * tick * scale }}>
                {timecode(index * tick, doc.fps).slice(3, 8)}
              </span>
            ))}
          </div>
        </div>
        {shown.tracks.map((track) => {
          const Icon = trackIcon[track.kind]
          return (
            <div key={track.id} data-edit-track={track.id} className="flex h-[52px] border-b border-border">
              <div className="sticky left-0 z-10 shrink-0 border-r border-border bg-card p-1" style={{ width: LABEL_WIDTH }}>
                <Button variant={activeTrack === track.id ? "secondary" : "ghost"} size="sm" className="h-full w-full justify-start overflow-hidden"
                  aria-pressed={activeTrack === track.id} onClick={() => onTrack(track.id)}>
                  <Icon /><span className="truncate">{track.name}</span>
                </Button>
              </div>
              <div className="relative flex-1" style={{ backgroundImage: "linear-gradient(to right, var(--border) 1px, transparent 1px)", backgroundSize: `${tick * scale}px 100%` }}>
                {track.clips.map((clip) => {
                  const isSelected = selected.has(clip.id)
                  const name = clipLabel(clip)
                  const image = clip.kind === "image" ? clip.asset?.url : undefined
                  return (
                    <div key={clip.id} className={cn("absolute inset-y-1 overflow-hidden rounded-md border bg-card", colors[track.kind],
                      isSelected && "z-[2] border-vermilion ring-1 ring-inset ring-vermilion")}
                      style={{ left: clip.startFrame * scale, width: Math.max(1, clip.durationInFrames * scale) }}>
                      <Button title={name} aria-pressed={isSelected} aria-label={name} variant="ghost" size="xs"
                        className="absolute inset-0 h-full w-full cursor-grab touch-none flex-col items-start justify-start gap-0 overflow-hidden rounded-none px-1.5 hover:bg-vermilion/10"
                        data-edit-clip={clip.id}
                        onContextMenu={(event) => {
                          if (!onClipContextMenu) return
                          event.preventDefault()
                          onSelect(new Set([clip.id]))
                          onTrack(track.id)
                          onClipContextMenu(clip.id, event.clientX, event.clientY)
                        }}
                        onClick={(event) => {
                          if (event.detail === 0) {
                            onSelect(new Set([clip.id]))
                            onTrack(track.id)
                          }
                        }}>
                        <span className="w-full truncate text-left">{name}</span>
                        {image && (
                          // eslint-disable-next-line @next/next/no-img-element
                          <img src={image} alt="" draggable={false} className="min-h-0 w-full flex-1 object-cover object-center" />
                        )}
                        {clip.kind === "image" && !image && <ImageIcon className="text-muted-foreground" />}
                      </Button>
                      {isSelected && (["start", "end"] as const).map((side) => (
                        <Button key={side} variant="ghost" size="xs" aria-label={side === "start" ? "裁剪入点" : "裁剪出点"}
                          className={cn("absolute inset-y-0 h-full w-1 min-w-0 cursor-ew-resize touch-none rounded-none bg-vermilion/45 p-0", side === "start" ? "left-0" : "right-0")}
                          data-edit-clip={clip.id} data-edge={side}
                          onKeyDown={(event) => {
                            if (event.key !== "ArrowLeft" && event.key !== "ArrowRight") return
                            event.preventDefault()
                            const edge = side === "start" ? clip.startFrame : clipEnd(clip)
                            onCommit(trimClip(doc, clip.id, side, edge + (event.key === "ArrowLeft" ? -1 : 1)))
                          }} />
                      ))}
                    </div>
                  )
                })}
              </div>
            </div>
          )
        })}
        <div className="pointer-events-none absolute inset-y-0 z-[21] w-px bg-vermilion" style={{ left: LABEL_WIDTH + frame * scale }}>
          <Button variant="default" size="xs" aria-label="拖动播放头" onPointerDown={startRuler}
            className="pointer-events-auto absolute top-0 -translate-x-1/2 cursor-ew-resize touch-none bg-vermilion font-mono text-[10px]">
            {timecode(frame, doc.fps)}
          </Button>
        </div>
      </div>
    </div>
  )

  // React 的回调只传指针事件。
  function finishPointer(event: PointerEvent<HTMLDivElement>) {
    finish(event)
  }
}
