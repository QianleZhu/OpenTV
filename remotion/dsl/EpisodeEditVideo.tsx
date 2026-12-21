// 浏览器预览和 MP4 共用的多轨成片合成。
import "../load-fonts"
import { AbsoluteFill, Html5Audio, Img, OffthreadVideo, Sequence, useCurrentFrame } from "remotion"
import { ASPECT_SIZE } from "@/lib/video-dsl/schema"
import { clipEnd, type EditDoc, type VisualClip } from "@/lib/workflow/edit-schema"
import { resolveSrc, SceneView } from "./SceneView"
import { Subtitle } from "./Subtitle"
import { tokensFor, type StyleTokens } from "./styles"

// 画面从下往上叠，字幕始终在最上面；各条声音独立定时。
export function EpisodeEditVideo({ doc }: { doc: EditDoc }) {
  const size = ASPECT_SIZE[doc.aspect]
  const tokens = tokensFor(doc.style)
  const frame = useCurrentFrame()
  const visual = doc.tracks.filter((track) => track.kind === "visual").reverse()
  const visible = visual.some((track) => track.clips.some((clip) => clip.startFrame <= frame && frame < clipEnd(clip)))
  return (
    <AbsoluteFill style={{ backgroundColor: visible ? tokens.background : "black", overflow: "hidden" }}>
      {visual.flatMap((track) => track.clips.map((clip) => (
        <Sequence key={clip.id} from={clip.startFrame} durationInFrames={clip.durationInFrames} layout="none">
          <Visual clip={clip} tokens={tokens} {...size} />
        </Sequence>
      )))}
      {doc.tracks.flatMap((track) => track.kind === "visual" ? [] : track.clips.map((clip) => (
        <Sequence key={clip.id} from={clip.startFrame} durationInFrames={clip.durationInFrames} layout="none">
          {clip.kind === "subtitle"
            ? <Subtitle text={clip.text} tokens={tokens} {...size} durationInFrames={clip.durationInFrames} />
            : <Html5Audio src={resolveSrc(clip.asset.url)} trimBefore={clip.sourceInFrame} volume={clip.volume} muted={clip.muted} />}
        </Sequence>
      )))}
    </AbsoluteFill>
  )
}

// 初稿画面沿用原幕样式，导入的图像和视频按剪辑稿中的位置绘制。
function Visual({ clip, tokens, width, height }: { clip: VisualClip; tokens: StyleTokens; width: number; height: number }) {
  const rect = clip.transform ?? { x: 0, y: 0, width: 1, height: 1 }
  const mediaStyle = { width: "100%", height: "100%", objectFit: clip.fit ?? "cover" as const }
  return (
    <AbsoluteFill style={{ left: rect.x * width, top: rect.y * height, width: rect.width * width, height: rect.height * height, overflow: "hidden" }}>
      {clip.kind === "video" ? (
        <OffthreadVideo src={resolveSrc(clip.asset.url)} trimBefore={clip.sourceInFrame} volume={clip.volume} muted={clip.muted} style={mediaStyle} />
      ) : clip.scene || !clip.asset ? (
        <SceneView
          scene={{
            id: clip.id, kind: clip.scene?.kind ?? "story", headline: clip.scene?.headline ?? "",
            transitionInFrames: clip.scene?.transitionInFrames ?? 0, fromFrame: 0,
            durationInFrames: clip.scene?.durationInFrames ?? clip.durationInFrames,
            imageUrl: clip.asset?.url, lines: [],
          }}
          offset={clip.scene?.offset} tokens={tokens} width={width * rect.width} height={height * rect.height} strict
        />
      ) : <Img src={resolveSrc(clip.asset.url)} style={mediaStyle} />}
    </AbsoluteFill>
  )
}
