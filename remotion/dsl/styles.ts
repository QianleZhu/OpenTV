// 风格包的**渲染侧**:视觉的全部可变部分集中在这里。
//
// 这是「新增一种视频类型 ≠ 新增一个 Remotion 模板」的关键:结构(幕、时间轴、字幕层)
// 由解释器统一处理,长相由风格包决定。
//
// 与 lib/video-dsl/style-packs.ts(**生成侧**:文案口吻 + 配图方向)用同一个
// StylePack 枚举当钥匙,所以视觉和配图必然配套,不会串味。
import type { StylePack } from "@/lib/video-dsl/schema"

/// 中文字形栈。Noto Sans SC 由 remotion/load-fonts.ts 打包加载(无头 Chrome 不自带中文)。
const CJK = '"Noto Sans SC", "PingFang SC", "Microsoft YaHei", system-ui, sans-serif'

export interface StyleTokens {
  fontFamily: string
  background: string
  ink: string
  inkMuted: string
  /// 单一强调色。克制使用 —— 它是唯一的彩色。
  accent: string

  /* 字幕(这个形式里最主要的视觉元素) */
  /// 字幕字号(占合成高度的比例,换画幅不用重调)
  subtitleScale: number
  /// 字幕描边宽度(占字号的比例)。抖音那种厚描边靠这个,不是靠阴影。
  subtitleStrokeRatio: number
  subtitleColor: string
  subtitleStrokeColor: string
  subtitleWeight: number
  /// 字幕基线离底边的距离(占高度比例)
  subtitleBottomScale: number
  /// 字幕底部是否加一层压暗渐变(图亮时保证可读)
  subtitleScrim: boolean

  /* hook 大字 */
  headlineScale: number
  headlineWeight: number
  headlineTracking: string

  /// 画面整体压暗(0-1)。插画本身够暗时给小值。
  imageDim: number
  /// 安全边距(占宽度比例)
  padScale: number
}

export const STYLE_PACKS: Record<StylePack, StyleTokens> = {
  // 韩漫 / 日漫插画风。目标形态(第二人称代入式连载)用的就是这套:
  // 插画本身是彩色主体,所以 UI 层要极度克制 —— 只有白字 + 厚黑描边,不加任何装饰。
  webtoon: {
    fontFamily: CJK,
    background: "#000000",
    ink: "#FFFFFF",
    inkMuted: "rgba(255,255,255,0.7)",
    accent: "#FFD400",
    subtitleScale: 0.062,
    subtitleStrokeRatio: 0.115,
    subtitleColor: "#FFFFFF",
    subtitleStrokeColor: "#000000",
    subtitleWeight: 900,
    subtitleBottomScale: 0.075,
    subtitleScrim: true,
    headlineScale: 0.115,
    headlineWeight: 900,
    headlineTracking: "-0.01em",
    imageDim: 0,
    padScale: 0.055,
  },
  // 资讯 / 新闻风:近黑底 + 白字 + 一条蓝线。严肃、信息密度高。
  news: {
    fontFamily: CJK,
    background: "#0B0B0C",
    ink: "#F5F5F4",
    inkMuted: "rgba(245,245,244,0.62)",
    accent: "#1447e6",
    subtitleScale: 0.042,
    subtitleStrokeRatio: 0.05,
    subtitleColor: "#F5F5F4",
    subtitleStrokeColor: "rgba(0,0,0,0.9)",
    subtitleWeight: 700,
    subtitleBottomScale: 0.085,
    subtitleScrim: true,
    headlineScale: 0.075,
    headlineWeight: 800,
    headlineTracking: "-0.02em",
    imageDim: 0.35,
    padScale: 0.085,
  },
  // 极简风:米白底 + 近黑字。留白大,慢节奏。
  minimal: {
    fontFamily: CJK,
    background: "#FAFAF9",
    ink: "#1A1A1A",
    inkMuted: "rgba(26,26,26,0.55)",
    accent: "#1447e6",
    subtitleScale: 0.038,
    subtitleStrokeRatio: 0,
    subtitleColor: "#FFFFFF",
    subtitleStrokeColor: "rgba(0,0,0,0.85)",
    subtitleWeight: 600,
    subtitleBottomScale: 0.09,
    subtitleScrim: true,
    headlineScale: 0.068,
    headlineWeight: 700,
    headlineTracking: "-0.015em",
    imageDim: 0.2,
    padScale: 0.1,
  },
}

export function tokensFor(style: StylePack): StyleTokens {
  return STYLE_PACKS[style] ?? STYLE_PACKS.webtoon
}

/// 厚描边。用 paint-order + stroke 而不是叠 4 个 text-shadow ——
/// 后者在大字号 + 厚边时会出现锯齿和缺角,前者是真正的字形描边。
export function strokeStyle(widthPx: number, color: string): React.CSSProperties {
  if (widthPx <= 0) return {}
  return {
    WebkitTextStrokeWidth: `${widthPx}px`,
    WebkitTextStrokeColor: color,
    paintOrder: "stroke fill",
  }
}
