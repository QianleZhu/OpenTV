// 主合成:把 N 段分镜组视频顺序拼接,叠加高级字幕(黑金)、产品卡,混入 BGM。
// 这就是"剪辑师"这一层——确定性代码化剪辑,字幕/卡片/转场都由代码精确渲染,
// 而不是让生成模型去烧字幕(会糊、会错字)。
import "./load-fonts" // 副作用:加载 Noto Sans SC(中文字幕)
import { AbsoluteFill, Html5Audio, Sequence, Series } from "remotion"
import type { PromoVideoProps } from "./schema"
import { Clip } from "./components/Clip"
import { Captions } from "./components/Captions"
import { ProductCards } from "./components/ProductCard"
import { TitleOverlay } from "./components/TitleOverlay"

export function PromoVideo({
  clips,
  captions,
  overlays,
  productCards,
  music,
  transitionFrames,
  accentColor,
}: PromoVideoProps) {
  return (
    <AbsoluteFill style={{ backgroundColor: "#000" }}>
      {/* 片段顺序拼接:Series 自动把每段接在上一段之后 */}
      <Series>
        {clips.map((clip, i) => (
          <Series.Sequence key={i} durationInFrames={clip.durationInFrames}>
            <Clip clip={clip} index={i} transitionFrames={transitionFrames} />
          </Series.Sequence>
        ))}
      </Series>

      {/* 高级字幕/标题层(黑金):每条按绝对时间轴用 Sequence 定位,内部取局部帧 */}
      {overlays.map((o, i) => (
        <Sequence key={`ov-${i}`} from={o.fromFrame} durationInFrames={o.durationInFrames}>
          <TitleOverlay overlay={o} />
        </Sequence>
      ))}

      {/* 兼容:简单字幕层(如仍在用) */}
      <Captions captions={captions} />
      {/* 产品卡层 */}
      <ProductCards cards={productCards} accentColor={accentColor} />

      {/* BGM:整片一条,短于成片则循环 */}
      {music ? <Html5Audio src={music.src} volume={music.volume} loop /> : null}
    </AbsoluteFill>
  )
}
