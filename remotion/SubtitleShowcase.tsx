// 高级字幕(黑金)展示合成:黑金背景上按序演示四个模板 + 同屏多定位。
// 纯代码渲染,不需任何外部素材,可离线出片验证字幕样式与中文字体。
import "./load-fonts" // 副作用:加载 Noto Sans SC
import { AbsoluteFill, interpolate, Sequence, useCurrentFrame } from "remotion"
import type { Overlay } from "./schema"
import { theme } from "./theme"
import { TitleOverlay } from "./components/TitleOverlay"

/// 黑金背景:近黑 + 缓慢游走的金色辉光 + 暗角
function BlackGoldBg() {
  const frame = useCurrentFrame()
  const gx = interpolate(frame % 360, [0, 180, 360], [32, 68, 32])
  return (
    <AbsoluteFill style={{ backgroundColor: theme.ink }}>
      <AbsoluteFill
        style={{
          background: `radial-gradient(55% 55% at ${gx}% 34%, rgba(201,162,75,0.20), rgba(201,162,75,0.04) 45%, transparent 70%)`,
        }}
      />
      <AbsoluteFill style={{ boxShadow: "inset 0 0 320px rgba(0,0,0,0.85)" }} />
    </AbsoluteFill>
  )
}

// 演示时间轴(30fps)。同一时段放两条 = 展示"贴各处"的多定位。
const OVERLAYS: Overlay[] = [
  {
    template: "centerTitle",
    primary: "此刻，属于我们",
    secondary: "YOUTH · VITALITY",
    position: "center",
    fromFrame: 0,
    durationInFrames: 95,
  },
  {
    template: "lowerThird",
    primary: "热爱 从不停歇",
    secondary: "每一次心跳的加速",
    position: "bottom-left",
    fromFrame: 100,
    durationInFrames: 95,
  },
  {
    template: "statCard",
    primary: "0 糖",
    secondary: "冰爽 0 距离",
    position: "top-right",
    fromFrame: 108,
    durationInFrames: 87,
  },
  {
    template: "sideLabel",
    primary: "COCA·COLA × YOUTH",
    position: "mid-left",
    fromFrame: 200,
    durationInFrames: 95,
  },
  {
    template: "lowerThird",
    primary: "自由，是我的节奏",
    secondary: "STREET · SKATE",
    position: "bottom-right",
    fromFrame: 208,
    durationInFrames: 87,
  },
  {
    template: "centerTitle",
    primary: "畅爽此刻 · 年轻不设限",
    secondary: "OPEN THE MOMENT",
    position: "center",
    fromFrame: 300,
    durationInFrames: 100,
  },
]

export function SubtitleShowcase() {
  return (
    <AbsoluteFill>
      <BlackGoldBg />
      {OVERLAYS.map((o, i) => (
        <Sequence key={i} from={o.fromFrame} durationInFrames={o.durationInFrames}>
          <TitleOverlay overlay={o} />
        </Sequence>
      ))}
    </AbsoluteFill>
  )
}
