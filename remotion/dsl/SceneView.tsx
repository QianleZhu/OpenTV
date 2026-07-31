// 单个段落的画面。三种形态(cover / image / quote)共用同一套版式规则,
// 差别只在layout,不在风格——风格全部来自 StyleTokens。
//
// 这里是 useCurrentFrame() 用得最密集的地方:淡入、Ken Burns 推镜、文字微上浮,
// 全都是「给定第 N 帧,算出此刻的值」的纯函数,没有任何「播放动画」的概念。
import { AbsoluteFill, Img, interpolate, staticFile, useCurrentFrame } from "remotion"
import type { TimelineScene } from "@/lib/video-dsl/compile"
import type { StyleTokens } from "./styles"

/// http(s) 的原样用;根相对路径("/x.png")交给 staticFile —— 渲染时页面跑在 Remotion
/// 的产物包里,根路径不指向 Next 的 public,必须显式解析。
function resolveSrc(src: string): string {
  if (/^https?:\/\//i.test(src) || src.startsWith("data:")) return src
  return staticFile(src.replace(/^\//, ""))
}

export function SceneView({
  scene,
  tokens,
  width,
  height,
}: {
  scene: TimelineScene
  tokens: StyleTokens
  width: number
  height: number
}) {
  const frame = useCurrentFrame()
  const { durationInFrames, transitionInFrames } = scene

  // 入场淡入。transitionInFrames=0(硬切/首段)时直接为 1,不做任何过渡。
  const opacity =
    transitionInFrames > 0
      ? interpolate(frame, [0, transitionInFrames], [0, 1], {
          extrapolateLeft: "clamp",
          extrapolateRight: "clamp",
        })
      : 1

  // Ken Burns:整段缓慢推进 6%。幅度刻意做小——推太猛是廉价感的头号来源。
  const zoom = interpolate(frame, [0, durationInFrames], [1, 1.06], {
    extrapolateLeft: "clamp",
    extrapolateRight: "clamp",
  })

  // 文字微上浮 + 淡入,比画面稍慢一点点,形成层次。
  const textRise = interpolate(frame, [0, Math.max(1, Math.round(durationInFrames * 0.12))], [14, 0], {
    extrapolateLeft: "clamp",
    extrapolateRight: "clamp",
  })
  const textOpacity = interpolate(
    frame,
    [0, Math.max(1, Math.round(durationInFrames * 0.14))],
    [0, 1],
    { extrapolateLeft: "clamp", extrapolateRight: "clamp" },
  )

  const pad = width * tokens.padScale
  const titleSize = height * tokens.titleScale
  const bodySize = height * tokens.bodyScale

  const textBlock = (align: "center" | "left") => (
    <div
      style={{
        transform: `translateY(${textRise}px)`,
        opacity: textOpacity,
        textAlign: align,
        display: "flex",
        flexDirection: "column",
        alignItems: align === "center" ? "center" : "flex-start",
        gap: bodySize * 0.7,
        maxWidth: "100%",
      }}
    >
      {/* 强调色只出现在这一条细线上——全片唯一的彩色,克制是高级感的来源 */}
      <div style={{ width: titleSize * 1.1, height: 4, backgroundColor: tokens.accent, borderRadius: 2 }} />
      {scene.title ? (
        <div
          style={{
            fontSize: titleSize,
            fontWeight: tokens.titleWeight,
            letterSpacing: tokens.titleTracking,
            lineHeight: 1.18,
            color: tokens.ink,
          }}
        >
          {scene.title}
        </div>
      ) : null}
      {scene.body ? (
        <div
          style={{
            fontSize: bodySize,
            fontWeight: 400,
            lineHeight: 1.62,
            color: tokens.inkMuted,
          }}
        >
          {scene.body}
        </div>
      ) : null}
    </div>
  )

  return (
    <AbsoluteFill style={{ backgroundColor: tokens.background, opacity, fontFamily: tokens.fontFamily }}>
      {/* 背景图层:满幅 + Ken Burns。cover/quote 若给了图也当背景用。 */}
      {scene.imageUrl ? (
        <AbsoluteFill style={{ overflow: "hidden" }}>
          <Img
            src={resolveSrc(scene.imageUrl)}
            style={{
              width: "100%",
              height: "100%",
              objectFit: "cover",
              transform: `scale(${zoom})`,
              transformOrigin: "center",
            }}
          />
          {/* 压暗蒙版:纯色 + 底部加深,保证任何图上文字都读得清 */}
          <AbsoluteFill style={{ backgroundColor: `rgba(0,0,0,${tokens.scrim})` }} />
          <AbsoluteFill
            style={{
              background: `linear-gradient(to top, rgba(0,0,0,0.75) 0%, rgba(0,0,0,0) 55%)`,
            }}
          />
        </AbsoluteFill>
      ) : null}

      {/* 文字层:cover 居中,其余靠下——图文视频的惯例,视线自然落点 */}
      <AbsoluteFill
        style={{
          padding: pad,
          display: "flex",
          justifyContent: scene.kind === "cover" ? "center" : "flex-end",
          alignItems: scene.kind === "cover" ? "center" : "flex-start",
        }}
      >
        {scene.kind === "quote" ? (
          <div style={{ display: "flex", flexDirection: "column", gap: bodySize * 0.5, width: "100%" }}>
            <div
              style={{
                fontSize: titleSize * 1.8,
                lineHeight: 0.8,
                color: tokens.accent,
                fontWeight: 800,
                opacity: textOpacity,
              }}
            >
              “
            </div>
            {textBlock("left")}
          </div>
        ) : (
          textBlock(scene.kind === "cover" ? "center" : "left")
        )}
      </AbsoluteFill>
    </AbsoluteFill>
  )
}
