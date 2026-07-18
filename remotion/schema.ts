// Remotion 合成的输入契约（单一事实源）。
//
// 说明：这里用项目自带的 zod(v4) 定义 schema，供【渲染服务 lib/video/render.ts】在渲染前
// 校验并补默认值。合成组件只用 `import type { PromoVideoProps }`（类型擦除，运行时不带 zod）。
// 我们【不】把这个 schema 传给 Remotion 的 <Composition schema=...>——那个入口对 zod 版本有耦合，
// 而本项目是 zod v4。校验放在渲染服务侧做，等价且不踩版本坑。
import { z } from "zod"

/// 一个视频片段（一次 Seedance 调用产出的分镜组视频）。
export const clipSchema = z.object({
  /// 片段视频地址（需公开可读，Remotion 无头浏览器会直接抓取）。
  /// 省略则渲染动态占位画面——用于生成前预览整片剪辑结构/时间轴。
  videoSrc: z.string().optional(),
  /// 片段时长（帧数）。= 秒数 × fps。
  durationInFrames: z.number().int().positive(),
  /// 该片段的独立配音/台词音轨（可选）。视频本身建议静音，配音走这条轨。
  audioSrc: z.string().optional(),
  /// 配音音量 0-1
  audioVolume: z.number().min(0).max(1).default(1),
  /// 视频原声音量 0-1（默认 0：只用 TTS 配音，避免模型自带的杂音/BGM）
  videoVolume: z.number().min(0).max(1).default(0),
})

/// 一条字幕（绝对时间轴，单位帧）。
export const captionSchema = z.object({
  text: z.string(),
  /// 从整片第几帧开始显示
  fromFrame: z.number().int().nonnegative(),
  /// 持续多少帧
  durationInFrames: z.number().int().positive(),
})

/// 一张产品信息卡（logo 露出/参数卡/卖点，剪辑师式叠加）。
export const productCardSchema = z.object({
  title: z.string(),
  subtitle: z.string().optional(),
  fromFrame: z.number().int().nonnegative(),
  durationInFrames: z.number().int().positive(),
  /// 出现位置
  position: z.enum(["top", "center", "bottom"]).default("bottom"),
})

/// 九宫格锚点(定位字幕到画面各处)。
export const overlayPositionSchema = z.enum([
  "top-left",
  "top-center",
  "top-right",
  "mid-left",
  "center",
  "mid-right",
  "bottom-left",
  "bottom-center",
  "bottom-right",
])

/// 高级字幕/标题叠加(黑金)。一二级文案 + 分割线 + 定位 + 模板样式。
export const overlaySchema = z.object({
  /// 模板:下三导 / 居中大字卡 / 角标数据卡 / 竖排侧标
  template: z.enum(["lowerThird", "centerTitle", "statCard", "sideLabel"]),
  /// 一级文案(主标题)
  primary: z.string(),
  /// 二级文案(副标题/英文/卖点标签)
  secondary: z.string().optional(),
  /// 定位锚点
  position: overlayPositionSchema.default("bottom-left"),
  /// 绝对时间轴:第几帧出现
  fromFrame: z.number().int().nonnegative(),
  /// 持续帧数
  durationInFrames: z.number().int().positive(),
})

/// 背景音乐轨。
export const musicSchema = z.object({
  src: z.string(),
  volume: z.number().min(0).max(1).default(0.25),
})

/// 整片合成的完整入参。
export const promoVideoSchema = z.object({
  width: z.number().int().positive().default(1080),
  height: z.number().int().positive().default(1920),
  fps: z.number().int().positive().default(30),
  /// 顺序拼接的片段
  clips: z.array(clipSchema).min(1),
  /// 字幕轨（绝对时间轴）
  captions: z.array(captionSchema).default([]),
  /// 产品卡叠加
  productCards: z.array(productCardSchema).default([]),
  /// 高级字幕/标题叠加(黑金,四模板)
  overlays: z.array(overlaySchema).default([]),
  /// 背景音乐（可选）
  music: musicSchema.optional(),
  /// 每个片段开头的淡入过渡帧数（0 = 硬切）。真正的交叉溶解后续用 @remotion/transitions 补。
  transitionFrames: z.number().int().nonnegative().default(0),
  /// 主题强调色（字幕高亮/产品卡描边）
  accentColor: z.string().default("#1447e6"),
})

/// 合成组件消费的、已解析（含默认值）的属性类型。
export type PromoVideoProps = z.infer<typeof promoVideoSchema>
export type Clip = z.infer<typeof clipSchema>
export type Caption = z.infer<typeof captionSchema>
export type ProductCard = z.infer<typeof productCardSchema>
export type Overlay = z.infer<typeof overlaySchema>
export type OverlayPosition = z.infer<typeof overlayPositionSchema>

/// 整片总帧数 = 各片段帧数之和（当前为硬切；加交叉溶解后需减去重叠帧）。
export function totalDurationInFrames(clips: Pick<Clip, "durationInFrames">[]): number {
  return clips.reduce((sum, c) => sum + c.durationInFrames, 0)
}
