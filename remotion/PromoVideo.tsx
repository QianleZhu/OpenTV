// 主合成：把 N 段分镜组视频顺序拼接，叠加字幕层、产品卡层，混入 BGM。
// 这就是"剪辑师"这一层——确定性代码化剪辑，字幕/卡片/转场都由代码精确渲染，
// 而不是让生成模型去烧字幕（会糊、会错字）。
import { AbsoluteFill, Html5Audio, Series } from "remotion"
import type { PromoVideoProps } from "./schema"
import { Clip } from "./components/Clip"
import { Captions } from "./components/Captions"
import { ProductCards } from "./components/ProductCard"

export function PromoVideo({
  clips,
  captions,
  productCards,
  music,
  transitionFrames,
  accentColor,
}: PromoVideoProps) {
  return (
    <AbsoluteFill style={{ backgroundColor: "#000" }}>
      {/* 片段顺序拼接：Series 自动把每段接在上一段之后 */}
      <Series>
        {clips.map((clip, i) => (
          <Series.Sequence key={i} durationInFrames={clip.durationInFrames}>
            <Clip clip={clip} index={i} transitionFrames={transitionFrames} />
          </Series.Sequence>
        ))}
      </Series>

      {/* 字幕层 & 产品卡层：置于根，useCurrentFrame 取整片绝对帧，按绝对时间轴出现 */}
      <Captions captions={captions} />
      <ProductCards cards={productCards} accentColor={accentColor} />

      {/* BGM：整片一条，短于成片则循环 */}
      {music ? <Html5Audio src={music.src} volume={music.volume} loop /> : null}
    </AbsoluteFill>
  )
}
