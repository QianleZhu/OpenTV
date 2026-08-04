// Video DSL —— 生产形态的视频描述语言(语义层 / L1)。
//
// 三层契约里的第一层,见 docs/specs/2026-07-29-production-pipeline-design.md:
//
//   L1  这个文件        语义。Agent 生成、人编辑。**没有帧号、没有渲染器概念**。
//        ↓  compile.ts(需要素材实测信息:配音时长…)
//   L2  绝对时间轴      帧号、层级。确定性产物。
//        ↓  remotion/dsl/
//   L3  渲染器入参      目前是 Remotion;将来可换。
//
// 两条必须守住的纪律(违反了 DSL 就白做):
//   ① **帧号和渲染器组件名不许进这一层。** 时间一律用秒;样式一律用语义名(style 风格包),
//      不写 CSS 值、不写九宫格坐标。这样换渲染器时这一层不用动。
//   ② **每个 scene / line / character 带稳定 id。** 人工微调以「override 补丁」形式挂在
//      id 上,Agent 重新生成后补丁才能重放。创作侧已经交过这个学费(@语义名 vs @图片N)。
//
// ## v2 的结构变化(2026-07-31)
//
// v1 是「一段 = 一张图 + 一个标题」。研究了目标形态(抖音「剧本人生」这类第二人称
// 代入式连载)之后改成:**一张插画覆盖多条字幕**。理由是算出来的——一集 7 分钟约 135 句
// 旁白,若每句配一张图,一集就要 135 张,更新到 47 集的号不可能这么烧。所以必然是
// 一张图配若干句。这个结构差异是根本性的,早改比晚改便宜。
//
// 同时新增 characters:同一个角色一集里出现几十次,**纯文生图做不到形象一致**,
// 必须先生成「定妆图」,后续每张场景图都带它当参考。这不是锦上添花,是能不能看的前提。
import { z } from "zod"
import { uid } from "@/lib/uid"

/// 画幅。
export const aspectSchema = z.enum(["9:16", "16:9", "1:1"])

/// 风格包 id(语义名,不是 CSS)。渲染器和生图各自把它翻译成具体实现。
/// 新增一种视频类型,多数情况下是加一个风格包,而不是加一个新模板。
export const stylePackSchema = z.enum(["webtoon", "news", "minimal"])

/// 段落之间的转场。语义名,具体时长/曲线由渲染器决定。
export const transitionSchema = z.enum(["cut", "fade"])

/// 一条字幕 = 一句旁白。
///
/// 这个形式里字幕文字和旁白文字是同一份(念什么就显示什么),所以只有一个 text 字段。
/// 时长优先用 TTS 返回的实测值;没有配音时由编译器按字数估算。
export const lineSchema = z.object({
  id: z.string().min(1),
  text: z.string(),
  /// TTS 产物(转存到自己 OSS 后的长期 URL)
  audioUrl: z.string().optional(),
  /// 该句配音的**实测**时长(秒)。有它则字幕与配音天然对齐,不需要供应商给时间戳。
  durationSec: z.number().positive().optional(),
})

/// 一个角色。同一集里反复出现,靠定妆图锁住形象。
export const characterSchema = z.object({
  id: z.string().min(1),
  /// 剧本里怎么称呼他(「你」「班主任」「同桌小林」)
  name: z.string(),
  /// 外观描述(生成定妆图用)。只写长相/穿着/气质,不写场景和动作。
  appearance: z.string().default(""),
  /// 定妆图 URL。生成一次,之后所有出场镜头都拿它当参考图。
  sheetUrl: z.string().optional(),
})

/// 一个段落(scene)= **一张插画 + 若干句旁白**。
export const sceneSchema = z.object({
  id: z.string().min(1),

  /// hook = 开场钩子(大字 + 故障效果);story = 正片(插画 + 字幕)
  kind: z.enum(["hook", "story"]),

  /// hook 段的大字文案。story 段不用。
  headline: z.string().default(""),

  /// 画面内容描述(英文,只写「拍什么」)。留着便于重生同一张图。
  imagePrompt: z.string().default(""),

  /// 插画 URL
  imageUrl: z.string().optional(),

  /// 这一幕出现哪些角色 → 决定生图时带哪几张定妆图当参考
  characterIds: z.array(z.string()).default([]),

  /// 这一幕配的旁白句。**段落时长 = 各句时长之和**(所以不用手填时长)。
  lines: z.array(lineSchema).default([]),

  /// 没有 lines 时(纯画面段/hook)的时长兜底
  durationSec: z.number().positive().max(60).default(3),

  transition: transitionSchema.default("fade"),
})

/// 一集的视频文档 = **这一集的内容**。
///
/// ⚠️ 画幅 / 风格包 / 音色 / 角色库**不在这里** —— 它们是节目级设定(ShowSettings),
/// 一档节目几十集共享一份。放进每集会导致:改风格要改 N 次、同一个角色每集重新生成
/// 定妆图(费钱且长得不一样)。这条分界是 2026-07-31 重新分层时定的。
export const videoDocSchema = z.object({
  /// schema 版本。持久化文档会活得比 schema 久,必须能分辨老文档按哪版写的。
  version: z.literal(2).default(2),

  /// 集标题(也冗余在 Episode.title 上,便于列表直接查)
  title: z.string().default(""),

  scenes: z.array(sceneSchema).default([]),
})

/// 节目级设定 —— 一个工作流项目(= 一档节目)一份,所有集共享。
export const showSettingsSchema = z.object({
  /// 视频类型 id(对应代码里的类型注册表)。一个项目锁定一个类型。
  typeId: z.string().default("story"),
  aspect: aspectSchema.default("16:9"),
  style: stylePackSchema.default("webtoon"),
  /// 旁白音色(见 lib/workflow/voices.ts);空 = 默认音色
  voice: z.string().default(""),
  /// 文字模型(规范 ID);空 = 注册表默认。对话与管线共用
  chatModel: z.string().default(""),
  /// 制作时自动 AI 配音;false = 跳过配音步(导出素材包去剪映自己配)
  autoVoiceover: z.boolean().default(true),
  /// 片头钩子模板(如「今天体验的人生副本是」),每集沿用以保持节目辨识度
  hookTemplate: z.string().default(""),
  /// 角色库:跨集复用的定妆图挂在这里
  characters: z.array(characterSchema).default([]),
})

export type Aspect = z.infer<typeof aspectSchema>
export type StylePack = z.infer<typeof stylePackSchema>
export type Transition = z.infer<typeof transitionSchema>
export type Line = z.infer<typeof lineSchema>
export type Character = z.infer<typeof characterSchema>
export type Scene = z.infer<typeof sceneSchema>
export type VideoDoc = z.infer<typeof videoDocSchema>
export type ShowSettings = z.infer<typeof showSettingsSchema>

/// 画幅 → 像素。渲染分辨率是 L2/L3 的事,这里只做一次语义到具体的映射。
export const ASPECT_SIZE: Record<Aspect, { width: number; height: number }> = {
  "9:16": { width: 1080, height: 1920 },
  "16:9": { width: 1920, height: 1080 },
  "1:1": { width: 1080, height: 1080 },
}

/* ── id ── */

/// 走 uid() 而不是 Math.random:任何上下文都能用且不撞。
const shortId = () => uid().slice(0, 8)
export const newSceneId = () => `s-${shortId()}`
export const newLineId = () => `l-${shortId()}`
export const newCharacterId = () => `c-${shortId()}`

/* ── 默认文档 ── */

/// 新建工作流时的起始文档:给一个能立刻看见画面的最小样例,而不是空白。
export function defaultVideoDoc(title = "第 1 集"): VideoDoc {
  return videoDocSchema.parse({
    version: 2,
    title,
    scenes: [
      {
        id: "s-hook",
        kind: "hook",
        headline: "今天体验的人生副本是",
        durationSec: 2.5,
        transition: "cut",
      },
      {
        id: "s-1",
        kind: "story",
        lines: [
          { id: "l-1", text: "在左边告诉 Agent 你想讲什么故事" },
          { id: "l-2", text: "它会写成剧本、配好插画,你在右边随时手改" },
        ],
        transition: "fade",
      },
    ],
  })
}

/* ── 版本迁移 ── */

/// v1 文档结构(已废弃,只用于迁移)。v1 是「一段 = 一张图 + title + body」。
const v1SceneSchema = z.object({
  id: z.string().default(""),
  kind: z.string().default("image"),
  title: z.string().default(""),
  body: z.string().default(""),
  imageUrl: z.string().optional(),
  narration: z.string().optional(),
  durationSec: z.number().default(4),
  transition: transitionSchema.default("fade"),
})

const v1DocSchema = z.object({
  version: z.literal(1),
  title: z.string().default(""),
  aspect: aspectSchema.default("9:16"),
  style: z.string().default("news"),
  scenes: z.array(v1SceneSchema).default([]),
})

/// 把任意版本的存档解析成当前版本。**库里存着的老文档必须还能打开** ——
/// 这正是第一天就加 version 字段的意义(那时加是零成本,现在加要迁移所有历史记录)。
///
/// 解析不出来时返回 null,由调用方决定回落策略(通常是给默认文档,而不是 500)。
export function parseVideoDoc(raw: unknown): VideoDoc | null {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return null
  const version = (raw as { version?: unknown }).version

  if (version === 1) {
    const v1 = v1DocSchema.safeParse(raw)
    return v1.success ? upgradeV1(v1.data) : null
  }

  // ⚠️ 不能只靠 videoDocSchema.safeParse:它每个字段都有默认值,任意对象(甚至 {})
  // 都能被默认值填成一份「空文档」而解析成功——那样垃圾输入会被静默存成空视频,
  // 而不是被拒绝。所以这里先要求它长得像一份文档:版本号对得上、且带 scenes 数组。
  if (version !== undefined && version !== 2) return null
  if (!Array.isArray((raw as { scenes?: unknown }).scenes)) return null

  const current = videoDocSchema.safeParse(raw)
  return current.success ? current.data : null
}

function upgradeV1(doc: z.infer<typeof v1DocSchema>): VideoDoc {
  // v1 里的 aspect/style 属于「节目设定」,不再进文档 —— 迁移时由 SQL 提到 workflow 表上,
  // 这里只留内容。
  return videoDocSchema.parse({
    version: 2,
    title: doc.title,
    scenes: doc.scenes.map((s, i) => ({
      id: s.id || newSceneId(),
      kind: i === 0 && s.kind === "cover" ? ("hook" as const) : ("story" as const),
      headline: s.kind === "cover" ? s.title : "",
      imageUrl: s.imageUrl,
      characterIds: [],
      // v1 的 title/body/narration 合成字幕行:能读懂就行,老文档不追求完美还原
      lines: [s.narration, s.kind === "cover" ? "" : s.title, s.body]
        .map((t) => (t ?? "").trim())
        .filter(Boolean)
        .map((text) => ({ id: newLineId(), text })),
      durationSec: s.durationSec,
      transition: s.transition,
    })),
  })
}
