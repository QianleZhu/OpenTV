// 黑金主题 tokens（高级字幕/成片统一视觉）。
// 白字 + 单一金色 accent，深近黑底,克制、premium。
export const theme = {
  ink: "#0B0B0C", // 近黑
  white: "#FFFFFF",
  softWhite: "#F5F4F1",
  gold: "#C9A24B", // 主 accent 金
  goldLight: "#E8CE8F",
  goldDeep: "#9A7B34",
  // 金色渐变（文字/线条/竖条用,比纯色更有质感）
  goldGradient: "linear-gradient(120deg, #E8CE8F 0%, #C9A24B 46%, #9A7B34 100%)",
  muted: "rgba(255,255,255,0.62)",
  // 字体:中文用打包进来的 Noto Sans SC(可变字重),Latin/数字回落系统无衬线
  fontCJK: '"Noto Sans SC", "PingFang SC", "Microsoft YaHei", system-ui, sans-serif',
} as const

// 16:9 广播安全边距（字幕不贴边）
export const SAFE = { x: "7%", y: "9%" } as const
