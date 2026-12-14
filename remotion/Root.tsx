// Remotion 合成注册表。时长/尺寸/帧率由 calculateMetadata 从 inputProps 推导，
// 所以渲染服务只需传 props，无需自己算总时长。
import { useRenderFont } from "./load-fonts"
import { Composition } from "remotion"
import { PromoVideo } from "./PromoVideo"
import { SubtitleShowcase } from "./SubtitleShowcase"
import { totalDurationInFrames, type PromoVideoProps } from "./schema"
import { DslVideo } from "./dsl/DslVideo"
import { compile } from "@/lib/video-dsl/compile"
import { ASPECT_SIZE, defaultVideoDoc } from "@/lib/video-dsl/schema"
import { initializeEdit } from "@/lib/workflow/initialize-edit"
import { editDuration } from "@/lib/workflow/edit-schema"
import { EpisodeEditVideo } from "./dsl/EpisodeEditVideo"

// 仅用于 Remotion Studio 预览的示例入参（真实渲染由 lib/video/render.ts 传入）。
// 故意【不】填 videoSrc：片段走动态占位画面，这样在本地代理挡外网时也能离线预览
// 剪辑结构 / 字幕 / 产品卡 / 时间轴。要预览真视频，把 videoSrc 换成可访问的 URL。
const defaultProps: PromoVideoProps = {
  width: 1080,
  height: 1920,
  fps: 30,
  clips: [
    { durationInFrames: 120, videoVolume: 0, audioVolume: 1 },
    { durationInFrames: 120, videoVolume: 0, audioVolume: 1 },
  ],
  captions: [
    { text: "冰爽一刻，从这里开始", fromFrame: 10, durationInFrames: 100 },
    { text: "分享快乐，分享此刻", fromFrame: 130, durationInFrames: 100 },
  ],
  productCards: [
    {
      title: "冰镇 · 0 距离",
      subtitle: "经典配方 / 无糖可选",
      fromFrame: 150,
      durationInFrames: 80,
      position: "bottom",
    },
  ],
  overlays: [
    {
      template: "lowerThird",
      primary: "冰爽一刻",
      secondary: "CLASSIC COLA",
      position: "bottom-left",
      fromFrame: 12,
      durationInFrames: 110,
    },
  ],
  transitionFrames: 12,
  accentColor: "#1447e6",
}

export function RemotionRoot() {
  useRenderFont()
  return (
    <>
      <Composition
        id="PromoVideo"
        component={PromoVideo}
        defaultProps={defaultProps}
        // 静态兜底（类型要求）；实际值由 calculateMetadata 覆盖
        durationInFrames={240}
        fps={30}
        width={1080}
        height={1920}
        calculateMetadata={({ props }) => ({
          durationInFrames: Math.max(1, totalDurationInFrames(props.clips)),
          width: props.width,
          height: props.height,
          fps: props.fps,
        })}
      />
      {/* 成片使用与浏览器预览相同的轨道合成。 */}
      <Composition
        id="EpisodeEditVideo"
        component={EpisodeEditVideo}
        defaultProps={{ doc: initializeEdit(defaultVideoDoc(), { aspect: "16:9", style: "webtoon" }) }}
        durationInFrames={1}
        fps={30}
        width={1920}
        height={1080}
        calculateMetadata={({ props }) => ({
          ...ASPECT_SIZE[props.doc.aspect],
          durationInFrames: editDuration(props.doc),
          fps: props.doc.fps,
        })}
      />
      {/* DSL 解释器:生产形态的通用合成。所有走 Video DSL 的视频类型都用它,
          不为每种类型复制模板(类型差异在 LangGraph 图和风格包里,不在这)。
          尺寸/时长全部由编译出的时间轴决定,所以 calculateMetadata 里再编译一次。 */}
      <Composition
        id="DslVideo"
        component={DslVideo}
        defaultProps={{ timeline: compile(defaultVideoDoc(), { aspect: "16:9", style: "webtoon" }) }}
        // 静态兜底(类型要求);真实值由 calculateMetadata 覆盖
        durationInFrames={210}
        fps={30}
        width={1080}
        height={1920}
        calculateMetadata={({ props }) => ({
          durationInFrames: props.timeline.durationInFrames,
          fps: props.timeline.fps,
          width: props.timeline.width,
          height: props.timeline.height,
        })}
      />

      {/* 高级字幕(黑金)展示合成:16:9,纯代码渲染可离线预览字幕样式 */}
      <Composition
        id="SubtitleShowcase"
        component={SubtitleShowcase}
        durationInFrames={400}
        fps={30}
        width={1920}
        height={1080}
      />
    </>
  )
}
