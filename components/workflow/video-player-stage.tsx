"use client"

// Remotion Player 的挂载点。**绝不能被服务端渲染** —— DslVideo → load-fonts 在模块顶层
// 就 new FontFace / 摸 document.fonts,SSR 阶段 import 的瞬间就抛。
// 所以调用方必须 dynamic(..., { ssr: false }),见 video-preview.tsx。
import { useEffect, useRef, useState } from "react"
import { Player, type PlayerRef } from "@remotion/player"
import { DslVideo } from "@/remotion/dsl/DslVideo"
import type { Timeline } from "@/lib/video-dsl/compile"

export default function VideoPlayerStage({
  timeline,
  onFrame,
}: {
  timeline: Timeline
  /// 把当前帧抛给上层 —— 用来高亮「现在播到哪一段」
  onFrame?: (frame: number) => void
}) {
  const ref = useRef<PlayerRef>(null)
  const [ready, setReady] = useState(false)

  useEffect(() => {
    const player = ref.current
    if (!player) return
    setReady(true)
    if (!onFrame) return
    const handler = (e: { detail: { frame: number } }) => onFrame(e.detail.frame)
    player.addEventListener("frameupdate", handler)
    return () => player.removeEventListener("frameupdate", handler)
  }, [onFrame])

  return (
    <Player
      ref={ref}
      component={DslVideo}
      inputProps={{ timeline }}
      durationInFrames={timeline.durationInFrames}
      fps={timeline.fps}
      compositionWidth={timeline.width}
      compositionHeight={timeline.height}
      controls
      loop
      // Remotion 授权不是 MIT(个人/≤3 人公司免费,更大营利组织需 company license)。
      // 不传这个标志控制台会一直警告;传它 = 声明知悉条款,不是绕过。
      acknowledgeRemotionLicense
      style={{ width: "100%", height: "100%", opacity: ready ? 1 : 0, transition: "opacity 150ms" }}
    />
  )
}
