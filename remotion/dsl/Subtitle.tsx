// 字幕层。这个形式里它是**最主要的视觉元素** —— 观众主要在读字幕,插画是背景。
//
// 抖音那种字幕的关键是**厚描边**,不是阴影:白字外面一圈实心黑边,任何背景上都读得清。
// 实现用 -webkit-text-stroke + paint-order: stroke fill(真正的字形描边),
// 而不是叠 4 个 text-shadow —— 后者在大字号厚边时会露出锯齿和缺角。
import { AbsoluteFill, interpolate, useCurrentFrame } from "remotion"
import { strokeStyle, type StyleTokens } from "./styles"

export function Subtitle({
  text,
  tokens,
  width,
  height,
  durationInFrames,
}: {
  text: string
  tokens: StyleTokens
  width: number
  height: number
  durationInFrames: number
}) {
  const frame = useCurrentFrame()

  // 极短的淡入淡出。字幕切换要「利落」——超过 3-4 帧就显得拖沓,
  // 但完全硬切又会闪。3 帧是试出来的折中。
  const fadeFrames = Math.min(3, Math.floor(durationInFrames / 2))
  const opacity =
    fadeFrames > 0
      ? interpolate(
          frame,
          fadeFrames * 2 === durationInFrames
            ? [0, fadeFrames, durationInFrames]
            : [0, fadeFrames, durationInFrames - fadeFrames, durationInFrames],
          fadeFrames * 2 === durationInFrames ? [0, 1, 0] : [0, 1, 1, 0],
          { extrapolateLeft: "clamp", extrapolateRight: "clamp" },
        )
      : 1

  const fontSize = height * tokens.subtitleScale

  return (
    <AbsoluteFill style={{ opacity, fontFamily: tokens.fontFamily }}>
      {/* 底部压暗:图亮的时候光靠描边也会糊,加一层很淡的渐变兜底 */}
      {tokens.subtitleScrim && (
        <AbsoluteFill
          style={{
            background: "linear-gradient(to top, rgba(0,0,0,0.55) 0%, rgba(0,0,0,0) 28%)",
          }}
        />
      )}
      <AbsoluteFill
        style={{
          justifyContent: "flex-end",
          alignItems: "center",
          paddingLeft: width * tokens.padScale,
          paddingRight: width * tokens.padScale,
          paddingBottom: height * tokens.subtitleBottomScale,
        }}
      >
        <div
          style={{
            fontSize,
            fontWeight: tokens.subtitleWeight,
            lineHeight: 1.25,
            textAlign: "center",
            color: tokens.subtitleColor,
            // 描边宽度跟着字号走,换画幅/换风格时比例不变
            ...strokeStyle(fontSize * tokens.subtitleStrokeRatio, tokens.subtitleStrokeColor),
          }}
        >
          {text}
        </div>
      </AbsoluteFill>
    </AbsoluteFill>
  )
}
