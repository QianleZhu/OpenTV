"use client"

// 右侧预览区:Remotion Player + 时间轴读数 + 段落条。
//
// 「逐渐成片」的实现方式:文档一变 → 重新编译出时间轴 → Player 作为 props 收到新值 →
// 立刻重渲。不需要重新导出 mp4,所以改一个字的反馈是毫秒级的(导出是分钟级)。
import { useEffect, useMemo, useRef, useState } from "react"
import dynamic from "next/dynamic"
import { compile, timelineLineCount, timelineSeconds, type TimelineScene } from "@/lib/video-dsl/compile"
import { ASPECT_SIZE, type ShowSettings, type VideoDoc } from "@/lib/video-dsl/schema"
import { cn } from "@/lib/utils"

/// 段落条上的短标签:hook 用大字,story 用第一句旁白。
const sceneLabel = (s: TimelineScene) =>
  s.kind === "hook" ? s.headline || "开场" : s.lines[0]?.text || "(空)"

const VideoPlayerStage = dynamic(() => import("./video-player-stage"), {
  ssr: false,
  loading: () => (
    <div className="flex h-full w-full items-center justify-center text-xs text-muted-foreground">
      正在加载预览…
    </div>
  ),
})

export function VideoPreview({
  doc,
  show,
  selectedSceneId,
  onSelectScene,
}: {
  doc: VideoDoc
  /// 画幅和风格包来自**节目设定**(整档共享),不在单集文档里
  show: ShowSettings
  selectedSceneId: string | null
  onSelectScene: (id: string) => void
}) {
  const [frame, setFrame] = useState(0)

  // 量出可用区域,按画幅比例算出播放器的实际像素尺寸。
  // 用 JS 量而不是纯 CSS:aspect-ratio + max-width/max-height 这组合在
  // 「宽高都受限、且子元素要 100%」的场景下没有确定解,浏览器会算成 0。
  const boxRef = useRef<HTMLDivElement>(null)
  const [avail, setAvail] = useState({ w: 0, h: 0 })
  useEffect(() => {
    const el = boxRef.current
    if (!el) return
    const ro = new ResizeObserver(([entry]) => {
      const r = entry.contentRect
      setAvail({ w: r.width, h: r.height })
    })
    ro.observe(el)
    return () => ro.disconnect()
  }, [])

  // 编译是纯函数,所以这里可以放心 memo:同一份文档永远得到同一条时间轴,
  // 也保证「预览看到的」和「将来导出的」必然一致。
  const timeline = useMemo(
    () => compile(doc, { aspect: show.aspect, style: show.style }),
    [doc, show.aspect, show.style],
  )
  const { width, height } = ASPECT_SIZE[show.aspect]

  // 等比缩放塞进可用区域(contain)。留 8px 余量,免得贴边被圆角/边框切掉。
  const fitted = useMemo(() => {
    const availW = Math.max(0, avail.w - 8)
    const availH = Math.max(0, avail.h - 8)
    if (availW <= 0 || availH <= 0) return { w: 0, h: 0 }
    const scale = Math.min(availW / width, availH / height)
    return { w: Math.floor(width * scale), h: Math.floor(height * scale) }
  }, [avail, width, height])

  const playingId = useMemo(() => {
    const hit = timeline.scenes.find(
      (s) => frame >= s.fromFrame && frame < s.fromFrame + s.durationInFrames,
    )
    return hit?.id ?? null
  }, [timeline, frame])

  return (
    <div className="flex h-full min-h-0 flex-col gap-3">
      {/* 播放器:按画幅比例居中。
          尺寸**必须算出来给死值** —— 之前只给了 aspectRatio + max-*,容器没有确定尺寸,
          而里面的 Player 是 width/height:100%,两边互相等对方 → 整个塌成 0 高(白屏)。 */}
      <div ref={boxRef} className="relative min-h-0 flex-1">
        <div
          className="absolute left-1/2 top-1/2 -translate-x-1/2 -translate-y-1/2 overflow-hidden rounded-xl border border-border bg-black shadow-sm"
          style={{ width: fitted.w, height: fitted.h }}
        >
          {timeline.scenes.length > 0 ? (
            <VideoPlayerStage timeline={timeline} onFrame={setFrame} />
          ) : (
            <div className="flex h-full w-full items-center justify-center px-8 text-center text-xs leading-relaxed text-white/50">
              还没有段落。
              <br />
              让左边的 Agent 帮你写,或点下面的「加一段」。
            </div>
          )}
        </div>
      </div>

      {/* 时间轴读数 */}
      <div className="flex flex-wrap items-center gap-x-4 gap-y-1 rounded-lg border border-border bg-card px-3 py-2 font-mono text-[11px] text-muted-foreground">
        <span>
          第 <span className="font-semibold text-vermilion">{(frame / timeline.fps).toFixed(2)}</span> s
          / 共 {timelineSeconds(timeline).toFixed(2)} s
        </span>
        <span>
          帧 {frame} / {timeline.durationInFrames}
        </span>
        <span>
          {width}×{height} @ {timeline.fps}fps
        </span>
        <span>
          {timeline.scenes.length} 幕 / {timelineLineCount(timeline)} 句
        </span>
      </div>

      {/* 段落条:按时长占比排布,点一下选中该段去编辑。正在播的那段高亮。 */}
      {timeline.scenes.length > 0 && (
        <div className="flex gap-1">
          {timeline.scenes.map((s) => (
            <button
              key={s.id}
              onClick={() => onSelectScene(s.id)}
              title={sceneLabel(s)}
              style={{ flexGrow: s.durationInFrames, flexBasis: 0 }}
              className={cn(
                "group relative h-9 min-w-0 overflow-hidden rounded-md border px-2 text-left text-[10px] transition-colors",
                s.id === selectedSceneId
                  ? "border-vermilion bg-vermilion/10 text-vermilion"
                  : "border-border bg-card text-muted-foreground hover:border-foreground/20 hover:text-ink",
              )}
            >
              <span className="block truncate leading-9">{sceneLabel(s)}</span>
              {/* 正在播放的进度条 */}
              {s.id === playingId && (
                <span
                  aria-hidden
                  className="absolute inset-x-0 bottom-0 h-0.5 bg-vermilion"
                  style={{
                    transform: `scaleX(${Math.min(1, (frame - s.fromFrame) / s.durationInFrames)})`,
                    transformOrigin: "left",
                  }}
                />
              )}
            </button>
          ))}
        </div>
      )}
    </div>
  )
}
