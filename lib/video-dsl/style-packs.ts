// 风格包的**语义侧**定义:文案口吻 + 配图方向。
//
// 为什么和 remotion/dsl/styles.ts 分开:那边是**渲染**关注点(颜色、字号、蒙版),
// 这边是**生成**关注点(用什么口吻写文案、配图长什么样)。两者用 schema.ts 里同一个
// StylePack 枚举当钥匙,所以「资讯风」的视觉和「资讯风」的配图必然配套,不会串味。
//
// ⚠️ 这个文件是**质量的真正杠杆**。图文视频的画面质量不由模型决定(它只是照着念),
// 而是由这里的提示词决定。反塑料的那套结论固化在这儿,而不是每次靠 Agent 自己想 ——
// 靠 Agent 临场发挥,十次里有八次会写出「电影级、超写实、8k」这种废话词。
import type { StylePack } from "./schema"

export interface StylePackSpec {
  label: string
  /// 一句话说明,给 UI 显示
  hint: string
  /// 写文案时的口吻约束(拼进文案生成的 system)
  tone: string
  /// 配图方向:拼在每段图像提示词**前面**,定调子
  imageDirection: string
}

/// 所有风格包共用的画质底座。
///
/// 这段是从既有结论蒸馏来的(见 .claude/skills 里的生图技巧 + 历次踩坑):
/// 高级感来自**具体的物理事实**(光怎么打、材质怎么反光、景深多少),
/// 不来自形容词。所以这里全是可验证的名词,一个夸赞词都没有。
const PHYSICAL_BASE = [
  "photographic, shot on a full-frame camera with a prime lens",
  "single dominant light source with visible direction, soft falloff into shadow",
  "true material response: fabric shows weave, metal shows brushed anisotropic reflection, skin shows subsurface scattering",
  "shallow depth of field with natural bokeh, subject plane in focus",
  "restrained contrast, retained highlight and shadow detail, subtle film grain",
].join(", ")

/// 明令禁止的词。这些词会把模型推向廉价 3D 渲染的平均值。
///
/// 为什么以否定形式下发而不是干脆不写:模型的训练分布里这些词和「AI 感」强相关,
/// 不显式压住,它会自己加上去。
const BANNED = [
  "no CGI look, no 3D render look, no plastic sheen, no waxy skin",
  "no HDR halos, no oversaturation, no rainbow gradients",
  "no watermark, no text, no logo, no UI elements",
].join(", ")

export const STYLE_PACK_SPECS: Record<StylePack, StylePackSpec> = {
  news: {
    label: "资讯风",
    hint: "近黑底 + 白字 + 一条蓝线。严肃,信息密度高。",
    tone: [
      "口吻:克制、准确、像一个不煽情的记者。",
      "禁止:感叹号堆叠、「震惊」「必看」「深度解析」这类标题党;",
      "禁止:「赋能」「闭环」「抓手」这类空话;",
      "标题要能被一眼读完,一般不超过 16 字。",
    ].join("\n"),
    imageDirection: [
      "editorial documentary photograph, natural available light",
      "muted desaturated palette, cool neutral cast",
      "composed but unposed, journalistic framing",
      PHYSICAL_BASE,
      BANNED,
    ].join(", "),
  },
  minimal: {
    label: "极简风",
    hint: "米白底 + 近黑字。留白大,慢节奏。",
    tone: [
      "口吻:安静、有留白、像一段书摘旁边的注解。",
      "句子短,一句一个意思,不要连续从句。",
      "禁止:营销腔、号召性动词、感叹号。",
      "标题可以是一个词或一个短句。",
    ].join("\n"),
    imageDirection: [
      "minimal still-life photograph, generous negative space",
      "soft diffused daylight from a large window, gentle gradient background",
      "warm off-white and pale grey palette, one muted accent at most",
      PHYSICAL_BASE,
      BANNED,
    ].join(", "),
  },
}

export function stylePackSpec(style: StylePack): StylePackSpec {
  return STYLE_PACK_SPECS[style] ?? STYLE_PACK_SPECS.news
}

/// 把某段的图像描述拼成最终提示词:风格方向在前定调,具体内容在后。
/// 顺序有讲究 —— 多数生图模型对提示词前段更敏感,调子必须先立住。
export function buildImagePrompt(style: StylePack, subject: string): string {
  const spec = stylePackSpec(style)
  return `${spec.imageDirection}. Subject: ${subject.trim()}`
}
