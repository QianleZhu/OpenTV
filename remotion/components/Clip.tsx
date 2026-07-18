// 单个片段：一次 Seedance 调用产出的分镜组视频 + 可选独立配音轨。
// - 有 videoSrc：用 OffthreadVideo（渲染期比 <Video> 更稳、更快）播真视频。
// - 无 videoSrc：渲染动态占位画面——生成前先预览整片剪辑结构/字幕/时间轴，
//   也让本地代理挡外网时 Studio 仍能离线预览。
// - 视频原声默认静音（videoVolume 默认 0），台词走 audioSrc 这条 TTS 配音轨——
//   这样跨片段音色一致、且不带模型自生成的杂音/BGM。
// - transitionFrames>0 时，片段开头做一个淡入（简易过渡；交叉溶解后续用 @remotion/transitions）。
import { AbsoluteFill, Html5Audio, interpolate, OffthreadVideo, useCurrentFrame } from "remotion"
import type { Clip as ClipData } from "../schema"

const CJK_STACK =
  '"PingFang SC", "Noto Sans SC", "Microsoft YaHei", "Hiragino Sans GB", system-ui, sans-serif'

/// 生成前的动态占位：随帧缓慢移动的深色渐变 + "分镜组 N"。
function Placeholder({ index }: { index: number }) {
  const frame = useCurrentFrame()
  const hue = (210 + index * 40 + frame * 0.6) % 360
  return (
    <AbsoluteFill
      style={{
        background: `linear-gradient(135deg, hsl(${hue}, 32%, 14%), hsl(${(hue + 50) % 360}, 38%, 24%))`,
        justifyContent: "center",
        alignItems: "center",
        fontFamily: CJK_STACK,
        color: "rgba(255,255,255,0.9)",
      }}
    >
      <div style={{ fontSize: 72, fontWeight: 800 }}>分镜组 {index + 1}</div>
      <div style={{ fontSize: 30, marginTop: 12, color: "rgba(255,255,255,0.6)" }}>
        预览占位 · 待生成视频
      </div>
    </AbsoluteFill>
  )
}

export function Clip({
  clip,
  index,
  transitionFrames,
}: {
  clip: ClipData
  index: number
  transitionFrames: number
}) {
  const frame = useCurrentFrame()

  const opacity =
    transitionFrames > 0
      ? interpolate(frame, [0, transitionFrames], [0, 1], {
          extrapolateLeft: "clamp",
          extrapolateRight: "clamp",
        })
      : 1

  return (
    <AbsoluteFill style={{ backgroundColor: "#000", opacity }}>
      {clip.videoSrc ? (
        <OffthreadVideo
          src={clip.videoSrc}
          volume={clip.videoVolume}
          style={{ width: "100%", height: "100%", objectFit: "cover" }}
        />
      ) : (
        <Placeholder index={index} />
      )}
      {clip.audioSrc ? <Html5Audio src={clip.audioSrc} volume={clip.audioVolume} /> : null}
    </AbsoluteFill>
  )
}
