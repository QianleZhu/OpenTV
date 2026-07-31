// DSL 解释器(L3):把编译好的时间轴渲染成画面。
//
// 它是【通用】的 —— 所有走 DSL 的视频类型共用这一个合成,不为每种类型复制模板。
// 类型之间的差异体现在两处,都不在这里:
//   · 内容怎么来  → 各自的 LangGraph 图(写出 DSL)
//   · 长得像什么  → 风格包(styles.ts + lib/video-dsl/style-packs.ts)
//
// 层级(从下往上):插画 → 字幕 → 配音。
// **字幕是独立一层,不挂在幕里面** —— 因为一张插画配多条字幕,字幕的切换比画面快。
// 编译器已经把字幕排到整片绝对帧上了,这里直接摆。
//
// 同一份组件两种用法:浏览器里给 <Player> 做实时预览,服务端给 renderMedia 出 mp4。
import "../load-fonts" // 副作用:加载 Noto Sans SC —— 无头 Chrome 不带中文字体
import { AbsoluteFill, Html5Audio, Sequence } from "remotion"
import type { Timeline } from "@/lib/video-dsl/compile"
import { SceneView } from "./SceneView"
import { Subtitle } from "./Subtitle"
import { tokensFor } from "./styles"

export function DslVideo({ timeline }: { timeline: Timeline }) {
  const tokens = tokensFor(timeline.style)

  return (
    <AbsoluteFill style={{ backgroundColor: tokens.background }}>
      {/* ── 画面层 ── */}
      {timeline.scenes.map((scene) => (
        // 用绝对定位的 Sequence 而不是 Series:时间轴已经在编译期算好了绝对帧,
        // 这里只做搬运。让 Series 再算一遍等于把时长逻辑分散到两处。
        <Sequence
          key={scene.id}
          from={scene.fromFrame}
          durationInFrames={scene.durationInFrames}
          layout="none"
        >
          <SceneView scene={scene} tokens={tokens} width={timeline.width} height={timeline.height} />
        </Sequence>
      ))}

      {/* ── 字幕层 + 配音 ── */}
      {timeline.scenes.flatMap((scene) =>
        scene.lines.map((line) => (
          <Sequence
            key={line.id}
            from={line.fromFrame}
            durationInFrames={line.durationInFrames}
            layout="none"
          >
            <Subtitle
              text={line.text}
              tokens={tokens}
              width={timeline.width}
              height={timeline.height}
              durationInFrames={line.durationInFrames}
            />
            {/* 配音跟字幕同起同落 —— 时间轴本来就是按音频实测时长排的,
                所以只要放在同一个 Sequence 里,音画天然对齐,不需要额外校准。 */}
            {line.audioUrl ? <Html5Audio src={line.audioUrl} /> : null}
          </Sequence>
        )),
      )}
    </AbsoluteFill>
  )
}
