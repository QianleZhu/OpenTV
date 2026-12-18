"use client"

// Player 只挂在浏览器，和时间轴共享整数帧位置。
import { Player, type PlayerRef } from "@remotion/player"
import { useEffect, useMemo, type RefObject } from "react"
import { ASPECT_SIZE } from "@/lib/video-dsl/schema"
import { editDuration, type EditDoc } from "@/lib/workflow/edit-schema"
import { EpisodeEditVideo } from "@/remotion/dsl/EpisodeEditVideo"

// 播放时把 Player 事件转给时间轴，属性变更时继续使用同一个播放器。
export default function EditPlayer({ doc, playerRef, onFrame, onPlay, initialFrame }: {
  doc: EditDoc
  playerRef: RefObject<PlayerRef | null>
  onFrame: (frame: number) => void
  onPlay: (playing: boolean) => void
  initialFrame: number
}) {
  const size = ASPECT_SIZE[doc.aspect]
  // 播放头逐帧回传时复用合成入参，避免重置 Remotion 的播放计时，导致音频回跳。
  const inputProps = useMemo(() => ({ doc }), [doc])
  useEffect(() => {
    const player = playerRef.current
    if (!player) return
    const frame = (e: { detail: { frame: number } }) => onFrame(e.detail.frame)
    const play = () => onPlay(true)
    const stop = () => onPlay(false)
    player.addEventListener("frameupdate", frame)
    player.addEventListener("play", play)
    player.addEventListener("pause", stop)
    player.addEventListener("ended", stop)
    return () => {
      player.removeEventListener("frameupdate", frame)
      player.removeEventListener("play", play)
      player.removeEventListener("pause", stop)
      player.removeEventListener("ended", stop)
    }
  }, [playerRef, onFrame, onPlay])

  return (
    <Player ref={playerRef} component={EpisodeEditVideo} inputProps={inputProps}
      fps={doc.fps} durationInFrames={editDuration(doc)}
      initialFrame={Math.min(initialFrame, editDuration(doc) - 1)}
      compositionWidth={size.width} compositionHeight={size.height}
      errorFallback={({ error }) => <p role="alert" className="bg-accent p-3 text-xs text-destructive">预览失败：{error.message}</p>}
      acknowledgeRemotionLicense style={{ width: "100%", height: "100%" }}
    />
  )
}
