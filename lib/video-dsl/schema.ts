// Video DSL —— 生产形态的视频描述语言(语义层 / L1)。
//
// 三层契约里的第一层,见 docs/specs/2026-07-29-production-pipeline-design.md:
//
//   L1  这个文件        语义。Agent 生成、人编辑。**没有帧号、没有渲染器概念**。
//        ↓  compile.ts(需要素材实测信息:配音时长、图片尺寸…)
//   L2  绝对时间轴      帧号、层级。确定性产物。
//        ↓  remotion/dsl/
//   L3  渲染器入参      目前是 Remotion;将来可换。
//
// 两条必须守住的纪律(违反了 DSL 就白做):
//   ① **帧号和渲染器组件名不许进这一层。** 时间一律用秒;样式一律用语义名(style 风格包),
//      不写 CSS 值、不写九宫格坐标。这样换渲染器时这一层不用动。
//   ② **每个 scene 带稳定 id。** 将来人工微调要以「override 补丁」的形式挂在 id 上,
//      Agent 重新生成后补丁才能重放。创作侧已经交过这个学费(@语义名 vs @图片N)。
//
// 为什么用 JSON 而不是 YAML:这份文档存在 Postgres 的 Json 列、由 LangGraph 用
// Output.object + jsonSchema 生成、用 zod 校验——全程不需要额外 parser,而且 schema
// 约束下的模型结构化输出可靠性明显更高。人要读时由控制台渲染,不靠手写。
import { z } from "zod"
import { uid } from "@/lib/uid"

/// 画幅。竖屏是图文/推文视频的主场,横屏留给长内容。
export const aspectSchema = z.enum(["9:16", "16:9", "1:1"])

/// 风格包 id(语义名,不是 CSS)。渲染器负责把它翻译成具体视觉。
/// 新增一种视频类型,多数情况下是加一个风格包,而不是加一个新模板。
export const stylePackSchema = z.enum(["news", "minimal"])

/// 段落之间的转场。语义名,具体时长/曲线由渲染器决定。
export const transitionSchema = z.enum(["cut", "fade"])

/// 一个段落(scene)= 时间的基本单位。
///
/// 设计取舍:narration / subtitle / transition 是 scene 的【属性】,不是并列的 scene。
/// 用户最初的草图把它们并列,但那样有两个问题:一段配音跨越段落边界时归属不清,
/// 而且「这一段多长」就没有单一答案了。作为属性,每个 scene 的时长可独立求解。
export const sceneSchema = z.object({
  /// 稳定 id。**不要用下标**——重新生成后下标会错位,挂在上面的人工修改就全废了。
  id: z.string().min(1),

  /// 段落形态。cover=开场大字卡;image=配图讲述;quote=引述/金句。
  kind: z.enum(["cover", "image", "quote"]),

  /// 主文案(cover 的大标题 / image 的小标题 / quote 的引文)
  title: z.string().default(""),

  /// 辅助文案(副标题 / 出处 / 补充说明)
  body: z.string().default(""),

  /// 配图地址。kind=image 时用;其他形态可选作背景。
  imageUrl: z.string().optional(),

  /// 配音文案。**有它时段落时长由配音音频的实际长度决定**(编译期解析),
  /// 而不是让模型猜——这是 DSL 相对「让模型直接输出帧号」最实在的一个好处。
  narration: z.string().optional(),

  /// 显式时长(秒)。没有配音时必须靠它;有配音时它作为上限/兜底。
  durationSec: z.number().positive().max(60).default(4),

  /// 进入本段的转场
  transition: transitionSchema.default("fade"),
})

/// 整份视频文档。
export const videoDocSchema = z.object({
  /// schema 版本。第一天就带上——这份文档会持久化、会活得比 schema 久,
  /// 以后改结构时必须能分辨老文档是按哪版写的。
  version: z.literal(1).default(1),

  /// 片名(也用作项目内展示)
  title: z.string().default(""),

  aspect: aspectSchema.default("9:16"),

  /// 风格包
  style: stylePackSchema.default("news"),

  /// 有序段落
  scenes: z.array(sceneSchema).default([]),
})

export type Aspect = z.infer<typeof aspectSchema>
export type StylePack = z.infer<typeof stylePackSchema>
export type Transition = z.infer<typeof transitionSchema>
export type Scene = z.infer<typeof sceneSchema>
export type VideoDoc = z.infer<typeof videoDocSchema>

/// 画幅 → 像素。渲染分辨率是 L2/L3 的事,这里只做一次语义到具体的映射。
export const ASPECT_SIZE: Record<Aspect, { width: number; height: number }> = {
  "9:16": { width: 1080, height: 1920 },
  "16:9": { width: 1920, height: 1080 },
  "1:1": { width: 1080, height: 1080 },
}

/// 新建工作流时的起始文档:给一个能立刻看见画面的最小样例,而不是空白。
/// (空白编辑器对新用户是劝退的——画布那边也是给了空状态引导。)
export function defaultVideoDoc(): VideoDoc {
  return videoDocSchema.parse({
    version: 1,
    title: "未命名的视频",
    aspect: "9:16",
    style: "news",
    scenes: [
      {
        id: "s-cover",
        kind: "cover",
        title: "在这里写你的标题",
        body: "副标题 / 一句话说明",
        durationSec: 3,
        transition: "fade",
      },
      {
        id: "s-1",
        kind: "image",
        title: "第一段要点",
        body: "配图 + 一句话。左边让 Agent 帮你写,右边随时手改。",
        durationSec: 4,
        transition: "fade",
      },
    ],
  })
}

/// 生成一个稳定 id。前缀让它在 JSON 里可读(调试时一眼看出是哪种东西)。
/// 走 uid() 而不是 Math.random:同一个理由——它在任何上下文都能用且不撞。
export function newSceneId(): string {
  return `s-${uid().slice(0, 8)}`
}
