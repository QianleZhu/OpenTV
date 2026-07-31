// DSL 解释器(L3):把编译好的时间轴渲染成画面。
//
// 它是【通用】的——所有走 DSL 的视频类型共用这一个合成,不为每种类型复制模板。
// 类型之间的差异体现在两处,都不在这里:
//   · 内容怎么来  → 各自的 LangGraph 图(写出 DSL)
//   · 长得像什么  → 风格包(styles.ts)
//
// 同一份组件两种用法:浏览器里给 <Player> 做实时预览,服务端给 renderMedia 出 mp4。
// 见 docs/specs/2026-07-29-production-pipeline-design.md §5。
import "../load-fonts" // 副作用:加载 Noto Sans SC —— 无头 Chrome 不带中文字体
import { AbsoluteFill, Sequence } from "remotion"
import type { Timeline } from "@/lib/video-dsl/compile"
import { SceneView } from "./SceneView"
import { tokensFor } from "./styles"

export function DslVideo({ timeline }: { timeline: Timeline }) {
  const tokens = tokensFor(timeline.style)

  return (
    <AbsoluteFill style={{ backgroundColor: tokens.background }}>
      {timeline.scenes.map((scene) => (
        // 用绝对定位的 Sequence(而不是 Series):时间轴已经在编译期算好了绝对帧,
        // 这里只做搬运。让 Series 再算一遍等于把时长逻辑分散到两处。
        <Sequence
          key={scene.id}
          from={scene.fromFrame}
          durationInFrames={scene.durationInFrames}
          // Remotion 默认给 Sequence 套一层 AbsoluteFill;这里已经自己铺满了,关掉省一层
          layout="none"
        >
          <SceneView
            scene={scene}
            tokens={tokens}
            width={timeline.width}
            height={timeline.height}
          />
        </Sequence>
      ))}
    </AbsoluteFill>
  )
}
