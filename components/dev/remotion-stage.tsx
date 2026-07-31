"use client"

// Remotion Player 的挂载点。**这个模块绝不能被服务端渲染**——
// PromoVideo → load-fonts 在模块顶层就 new FontFace / 摸 document.fonts,
// SSR 阶段没有 document,import 的瞬间就抛。所以调用方必须用
// dynamic(..., { ssr: false }) 引它,见 remotion-preview.tsx。
//
// 这里也是「同一份组件两种用法」的实证:PromoVideo 一行没改,
// 浏览器里给 <Player> 用,服务端给 renderMedia 用(remotion/render-cli.mjs)。
import { useEffect, useRef, useState } from "react"
import { Player, type PlayerRef } from "@remotion/player"
import { PromoVideo } from "@/remotion/PromoVideo"
import { totalDurationInFrames, type PromoVideoProps } from "@/remotion/schema"

export default function RemotionStage({ inputProps }: { inputProps: PromoVideoProps }) {
  const ref = useRef<PlayerRef>(null)
  const [frame, setFrame] = useState(0)

  const durationInFrames = Math.max(1, totalDurationInFrames(inputProps.clips))

  // 把 Player 的当前帧读出来显示。这是本页最想让人看见的东西:
  // 视频里的「时间」在 Remotion 里就是一个整数帧号,组件里的 useCurrentFrame() 拿到的就是它。
  useEffect(() => {
    const player = ref.current
    if (!player) return
    const onFrame = (e: { detail: { frame: number } }) => setFrame(e.detail.frame)
    player.addEventListener("frameupdate", onFrame)
    return () => player.removeEventListener("frameupdate", onFrame)
  }, [])

  return (
    <div className="flex flex-col gap-3">
      <div className="overflow-hidden rounded-xl border border-border bg-black shadow-sm">
        <Player
          ref={ref}
          component={PromoVideo}
          inputProps={inputProps}
          durationInFrames={durationInFrames}
          fps={inputProps.fps}
          compositionWidth={inputProps.width}
          compositionHeight={inputProps.height}
          controls
          loop
          // Remotion 的授权不是 MIT(个人/≤3 人公司免费,更大的营利组织需买 company license)。
          // 不传这个标志,Player 会在控制台一直警告。传它 = 声明「我知道授权条款」,不是绕过。
          acknowledgeRemotionLicense
          style={{ width: "100%" }}
        />
      </div>

      {/* 帧号实时读数:拖进度条时这里跟着变,组件内部的 useCurrentFrame() 拿到的就是这个数 */}
      <div className="flex flex-wrap items-center gap-x-5 gap-y-1 rounded-lg border border-border bg-card px-3 py-2 font-mono text-xs text-muted-foreground">
        <span>
          当前帧 <span className="text-vermilion font-semibold">{frame}</span> / {durationInFrames}
        </span>
        <span>
          = 第 <span className="text-ink">{(frame / inputProps.fps).toFixed(2)}</span> 秒 / 共{" "}
          {(durationInFrames / inputProps.fps).toFixed(2)} 秒
        </span>
        <span>
          {inputProps.width}×{inputProps.height} @ {inputProps.fps}fps
        </span>
      </div>
    </div>
  )
}
