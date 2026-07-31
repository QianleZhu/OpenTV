// 单幕画面:插画 + Ken Burns。字幕不在这里 —— 它按整片绝对帧独立排布(见 DslVideo)。
//
// 这里是 useCurrentFrame() 用得最密集的地方:淡入、缓慢推镜,
// 都是「给定第 N 帧,算出此刻的值」的纯函数,没有「播放动画」这个概念。
import { AbsoluteFill, Img, interpolate, staticFile, useCurrentFrame } from "remotion"
import type { TimelineScene } from "@/lib/video-dsl/compile"
import { strokeStyle, type StyleTokens } from "./styles"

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

  const opacity =
    transitionInFrames > 0
      ? interpolate(frame, [0, transitionInFrames], [0, 1], {
          extrapolateLeft: "clamp",
          extrapolateRight: "clamp",
        })
      : 1

  // Ken Burns:整幕缓慢推进 5%。幅度刻意做小 —— 推太猛是廉价感的头号来源。
  const zoom = interpolate(frame, [0, durationInFrames], [1, 1.05], {
    extrapolateLeft: "clamp",
    extrapolateRight: "clamp",
  })

  const isHook = scene.kind === "hook"

  return (
    <AbsoluteFill style={{ backgroundColor: tokens.background, opacity, fontFamily: tokens.fontFamily }}>
      {scene.imageUrl ? (
        <AbsoluteFill style={{ overflow: "hidden" }}>
          <Img
            src={resolveSrc(scene.imageUrl)}
            // 生成过程中文档每来一张图就整体重渲,<Img> 的 decode() 会在元素被换掉时
            // 以 EncodingError 拒绝(图本身是好的,只是解码被打断)。
            // maxRetries 让它自己重来;onError 兜住,避免这种瞬时错误把预览打崩。
            maxRetries={2}
            onError={() => {
              /* 预览期的瞬时解码失败,下一帧会重试;真的坏图会显示为空,不该中断整个 Player */
            }}
            style={{
              width: "100%",
              height: "100%",
              objectFit: "cover",
              transform: `scale(${zoom})`,
              transformOrigin: "center",
            }}
          />
          {tokens.imageDim > 0 && (
            <AbsoluteFill style={{ backgroundColor: `rgba(0,0,0,${tokens.imageDim})` }} />
          )}
        </AbsoluteFill>
      ) : (
        // 还没生成图时的占位:不要空白,让人看出「这一幕在等图」而不是「坏了」
        <AbsoluteFill
          style={{
            background: "linear-gradient(160deg, #1b1c1f 0%, #2a2d33 100%)",
            justifyContent: "center",
            alignItems: "center",
            color: "rgba(255,255,255,0.28)",
            fontSize: height * 0.028,
          }}
        >
          配图待生成
        </AbsoluteFill>
      )}

      {/* hook 段的大字:居中,厚描边,压在插画上 */}
      {isHook && scene.headline ? (
        <AbsoluteFill
          style={{
            padding: width * tokens.padScale,
            justifyContent: "center",
            alignItems: "center",
            textAlign: "center",
          }}
        >
          <div
            style={{
              fontSize: height * tokens.headlineScale,
              fontWeight: tokens.headlineWeight,
              letterSpacing: tokens.headlineTracking,
              lineHeight: 1.14,
              color: tokens.subtitleColor,
              ...strokeStyle(
                height * tokens.headlineScale * tokens.subtitleStrokeRatio,
                tokens.subtitleStrokeColor,
              ),
            }}
          >
            {scene.headline}
          </div>
        </AbsoluteFill>
      ) : null}
    </AbsoluteFill>
  )
}
