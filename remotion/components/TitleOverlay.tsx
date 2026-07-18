// 高级字幕/标题系统(黑金)。四个可混用模板 + 九宫格定位 + kinetic 动效。
// 每个 overlay 由父级用 <Sequence> 包起来,故这里 useCurrentFrame() 取的是【局部帧】(从 0 起)。
import {
  AbsoluteFill,
  interpolate,
  spring,
  useCurrentFrame,
  useVideoConfig,
} from "remotion"
import type { CSSProperties } from "react"
import type { Overlay, OverlayPosition } from "../schema"
import { SAFE, theme } from "../theme"

/// 九宫格锚点 → AbsoluteFill 的 flex 定位(带广播安全边距)
function anchorStyle(position: OverlayPosition): CSSProperties {
  const vert = position.startsWith("top")
    ? "flex-start"
    : position.startsWith("bottom")
      ? "flex-end"
      : "center"
  const horiz = position.endsWith("left")
    ? "flex-start"
    : position.endsWith("right")
      ? "flex-end"
      : "center"
  // 注意:AbsoluteFill 默认 flex-direction: column,故主轴(justifyContent)是【垂直】、
  // 交叉轴(alignItems)是【水平】。别写反。
  return {
    justifyContent: vert,
    alignItems: horiz,
    padding: `${SAFE.y} ${SAFE.x}`,
  }
}

/// 金色分割线(width/height 由 progress 0-1 控制"划出来")
function goldLine(progress: number, length: number, vertical = false): CSSProperties {
  return {
    width: vertical ? 2 : Math.round(length * progress),
    height: vertical ? Math.round(length * progress) : 2,
    background: theme.goldGradient,
    borderRadius: 2,
  }
}

export function TitleOverlay({ overlay }: { overlay: Overlay }) {
  const frame = useCurrentFrame()
  const { fps } = useVideoConfig()
  const dur = overlay.durationInFrames

  const enter = spring({ frame, fps, config: { damping: 200, mass: 0.7 } })
  const fadeIn = interpolate(frame, [0, 10], [0, 1], {
    extrapolateLeft: "clamp",
    extrapolateRight: "clamp",
  })
  const fadeOut = interpolate(frame, [dur - 12, dur], [1, 0], {
    extrapolateLeft: "clamp",
    extrapolateRight: "clamp",
  })
  const opacity = Math.min(fadeIn, fadeOut)
  const ruleP = interpolate(frame, [6, 22], [0, 1], {
    extrapolateLeft: "clamp",
    extrapolateRight: "clamp",
  })
  const reveal = interpolate(frame, [2, 20], [100, 0], {
    extrapolateLeft: "clamp",
    extrapolateRight: "clamp",
  })

  const { template, primary, secondary } = overlay
  const cjk = theme.fontCJK

  let content: React.ReactNode = null

  if (template === "lowerThird") {
    content = (
      <div
        style={{
          display: "flex",
          alignItems: "stretch",
          gap: 22,
          opacity,
          transform: `translateX(${(1 - enter) * -40}px)`,
        }}
      >
        <div
          style={{
            width: 6,
            borderRadius: 3,
            background: theme.goldGradient,
            transform: `scaleY(${enter})`,
            transformOrigin: "top",
          }}
        />
        <div style={{ display: "flex", flexDirection: "column" }}>
          <div
            style={{
              fontFamily: cjk,
              fontWeight: 900,
              fontSize: 64,
              color: theme.white,
              lineHeight: 1.1,
              letterSpacing: "-0.01em",
              textShadow: "0 2px 14px rgba(0,0,0,0.55)",
            }}
          >
            {primary}
          </div>
          <div style={{ ...goldLine(ruleP, 240), margin: "16px 0" }} />
          {secondary ? (
            <div
              style={{
                fontFamily: cjk,
                fontWeight: 500,
                fontSize: 26,
                color: theme.gold,
                letterSpacing: "0.22em",
              }}
            >
              {secondary}
            </div>
          ) : null}
        </div>
      </div>
    )
  } else if (template === "centerTitle") {
    content = (
      <div
        style={{
          display: "flex",
          flexDirection: "column",
          alignItems: "center",
          gap: 20,
          opacity,
          textAlign: "center",
        }}
      >
        <div style={goldLine(ruleP, 130)} />
        <div
          style={{
            fontFamily: cjk,
            fontWeight: 900,
            fontSize: 96,
            color: theme.white,
            letterSpacing: "0.02em",
            lineHeight: 1.05,
            clipPath: `inset(0 0 ${reveal}% 0)`,
            transform: `translateY(${(1 - enter) * 22}px)`,
            textShadow: "0 2px 20px rgba(0,0,0,0.5)",
          }}
        >
          {primary}
        </div>
        {secondary ? (
          <div
            style={{
              fontFamily: cjk,
              fontWeight: 500,
              fontSize: 30,
              color: theme.gold,
              letterSpacing: "0.4em",
              paddingLeft: "0.4em",
            }}
          >
            {secondary}
          </div>
        ) : null}
        <div style={goldLine(ruleP, 130)} />
      </div>
    )
  } else if (template === "statCard") {
    content = (
      <div
        style={{
          opacity,
          transform: `translateY(${(1 - enter) * 34}px)`,
          background: "rgba(11,11,12,0.72)",
          backdropFilter: "blur(10px)",
          WebkitBackdropFilter: "blur(10px)",
          borderLeft: `3px solid ${theme.gold}`,
          borderRadius: 12,
          padding: "24px 32px",
          boxShadow: "0 12px 44px rgba(0,0,0,0.5)",
          minWidth: 220,
        }}
      >
        <div
          style={{
            fontFamily: cjk,
            fontWeight: 900,
            fontSize: 60,
            color: theme.white,
            lineHeight: 1,
          }}
        >
          {primary}
        </div>
        <div style={{ ...goldLine(ruleP, 110), margin: "14px 0" }} />
        {secondary ? (
          <div
            style={{
              fontFamily: cjk,
              fontWeight: 500,
              fontSize: 24,
              color: theme.muted,
              letterSpacing: "0.18em",
            }}
          >
            {secondary}
          </div>
        ) : null}
      </div>
    )
  } else {
    // sideLabel:竖排侧标
    content = (
      <div
        style={{
          display: "flex",
          alignItems: "center",
          gap: 16,
          opacity,
          transform: `translateY(${(1 - enter) * 20}px)`,
        }}
      >
        <div style={goldLine(ruleP, 150, true)} />
        <div
          style={{
            writingMode: "vertical-rl",
            fontFamily: cjk,
            fontWeight: 600,
            fontSize: 26,
            color: theme.white,
            letterSpacing: "0.3em",
            textShadow: "0 2px 10px rgba(0,0,0,0.5)",
          }}
        >
          {primary}
        </div>
      </div>
    )
  }

  return <AbsoluteFill style={anchorStyle(overlay.position)}>{content}</AbsoluteFill>
}
