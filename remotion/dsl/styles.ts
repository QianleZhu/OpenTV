// 风格包(StylePack)—— 视觉的全部可变部分集中在这里。
//
// 这是「新增一种视频类型 ≠ 新增一个 Remotion 模板」的关键:结构(段落、时间轴、层级)
// 由解释器统一处理,长相由风格包决定。加一种资讯风/口播风/小红书风,理想情况是
// 往这里加一项,而不是复制一份组件。
//
// 注:创作侧 lib/script/styles/ 也有「风格包」,那是**提示词层**的、给模型看的;
// 这里是**渲染层**的、给像素看的。同一个设计思路,两份独立实现——CLAUDE.md 的
// 「两形态除素材库外不为复用而耦合」在这里同样适用。
import type { StylePack } from "@/lib/video-dsl/schema"

/// 中文字形栈。Noto Sans SC 由 remotion/load-fonts.ts 打包加载(无头 Chrome 不自带中文)。
const CJK = '"Noto Sans SC", "PingFang SC", "Microsoft YaHei", system-ui, sans-serif'

export interface StyleTokens {
  fontFamily: string
  /// 底色
  background: string
  /// 主文字色
  ink: string
  /// 次级文字色
  inkMuted: string
  /// 单一强调色(细线、引号、序号)。克制使用——它是唯一的彩色。
  accent: string
  /// 图片上的压暗蒙版强度 0-1(保证文字可读)
  scrim: number
  /// 标题字号(相对合成高度的比例,这样换画幅不用重调)
  titleScale: number
  bodyScale: number
  /// 安全边距(相对宽度)
  padScale: number
  /// 标题字重与字距
  titleWeight: number
  titleTracking: string
}

export const STYLE_PACKS: Record<StylePack, StyleTokens> = {
  // 资讯 / 新闻风:近黑底 + 白字 + 一条蓝线。严肃、信息密度高、不花哨。
  news: {
    fontFamily: CJK,
    background: "#0B0B0C",
    ink: "#F5F5F4",
    inkMuted: "rgba(245,245,244,0.62)",
    accent: "#1447e6",
    scrim: 0.55,
    titleScale: 0.052,
    bodyScale: 0.024,
    padScale: 0.085,
    titleWeight: 800,
    titleTracking: "-0.02em",
  },
  // 极简风:米白底 + 近黑字。留白大,适合引述、书摘、慢节奏内容。
  minimal: {
    fontFamily: CJK,
    background: "#FAFAF9",
    ink: "#1A1A1A",
    inkMuted: "rgba(26,26,26,0.55)",
    accent: "#1447e6",
    scrim: 0.28,
    titleScale: 0.046,
    bodyScale: 0.022,
    padScale: 0.1,
    titleWeight: 700,
    titleTracking: "-0.015em",
  },
}

export function tokensFor(style: StylePack): StyleTokens {
  return STYLE_PACKS[style] ?? STYLE_PACKS.news
}
