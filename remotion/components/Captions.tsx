// 字幕层：按绝对时间轴在画面下方渲染台词/口播字幕。
//
// 注意(CJK)：无头 chromium 通常不自带中文字体，服务器渲染时中文可能变豆腐块。
// 本地(macOS)一般能命中 PingFang。要跨平台稳出中文字幕，后续用 @remotion/google-fonts
// 加载 Noto Sans SC，或把字体文件放 remotion/fonts 里用 FontFace 注入。见 render.ts 的 TODO。
import { AbsoluteFill, interpolate, useCurrentFrame } from "remotion"
import type { Caption } from "../schema"

const CJK_STACK =
  '"PingFang SC", "Noto Sans SC", "Microsoft YaHei", "Hiragino Sans GB", system-ui, sans-serif'

export function Captions({ captions }: { captions: Caption[] }) {
  const frame = useCurrentFrame()

  const active = captions.find(
    (c) => frame >= c.fromFrame && frame < c.fromFrame + c.durationInFrames,
  )
  if (!active) return null

  // 相对该条字幕的进度，做首尾各 6 帧淡入淡出
  const local = frame - active.fromFrame
  const fade = 6
  const opacity = interpolate(
    local,
    [0, fade, active.durationInFrames - fade, active.durationInFrames],
    [0, 1, 1, 0],
    { extrapolateLeft: "clamp", extrapolateRight: "clamp" },
  )

  return (
    <AbsoluteFill
      style={{
        justifyContent: "flex-end",
        alignItems: "center",
        paddingBottom: "8%",
      }}
    >
      <div
        style={{
          maxWidth: "84%",
          textAlign: "center",
          opacity,
          fontFamily: CJK_STACK,
          fontWeight: 700,
          fontSize: 52,
          lineHeight: 1.3,
          color: "#ffffff",
          // 描边 + 阴影，保证任何画面上都清晰可读
          textShadow:
            "0 2px 8px rgba(0,0,0,0.65), 0 0 2px rgba(0,0,0,0.9)",
          WebkitTextStroke: "1.5px rgba(0,0,0,0.55)",
          padding: "0 24px",
        }}
      >
        {active.text}
      </div>
    </AbsoluteFill>
  )
}
