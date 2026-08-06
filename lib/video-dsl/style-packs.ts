// 风格包的**语义侧**定义:文案口吻 + 配图方向 + 定妆图方向。
//
// 为什么和 remotion/dsl/styles.ts 分开:那边是**渲染**关注点(颜色、字号、描边),
// 这边是**生成**关注点(用什么口吻写文案、配图长什么样)。两者用 schema.ts 里同一个
// StylePack 枚举当钥匙,所以「漫画风」的视觉和「漫画风」的配图必然配套,不会串味。
//
// ⚠️ 这个文件是**质量的真正杠杆**。画面质量不由模型决定(它只是照着念),
// 而是由这里的提示词决定。反塑料的那套结论固化在这儿,而不是每次靠 Agent 自己想 ——
// 靠 Agent 临场发挥,十次里有八次会写出「电影级、超写实、8k」这种废话词。
import type { StylePack } from "./schema"

export interface StylePackSpec {
  label: string
  /// 这个风格用哪个生图模型(模型注册表里的**规范 ID**,不是供应商 ID)。
  ///
  /// 为什么模型选择属于风格包:风格包定义「应该长什么样」,而哪个模型最擅长渲染那种
  /// 长相是同一件事的一部分。漫画风用 Gemini 系(擅长插画/动漫);写实摄影风用
  /// gpt-image-2(指令跟随强)。
  imageModel: string
  /// 一句话说明,给 UI 显示
  hint: string
  /// 写文案时的口吻约束(拼进文案生成的 system)
  tone: string
  /// 配图方向:拼在每段图像提示词**前面**,定调子
  imageDirection: string
  /// 定妆图方向:生成角色设定图时用。要求中性姿势 + 干净背景,便于后续当参考图。
  characterSheetDirection: string
}

/* ── 两套画质底座:照片 / 插画。用错底座比用错形容词严重得多 ── */

/// 摄影底座。高级感来自**具体的物理事实**,不来自形容词 —— 所以全是可验证的名词。
const PHOTO_BASE = [
  "photographic, shot on a full-frame camera with a prime lens",
  "single dominant light source with visible direction, soft falloff into shadow",
  "true material response: fabric shows weave, metal shows brushed anisotropic reflection, skin shows subsurface scattering",
  "shallow depth of field with natural bokeh, subject plane in focus",
  "restrained contrast, retained highlight and shadow detail, subtle film grain",
].join(", ")

/// 插画底座(韩漫 / 日漫)。
///
/// 关键是**不能沿用摄影底座** —— 「次表面散射」「胶片颗粒」会把模型拉向写实照片,
/// 和漫画风背道而驰。这里换成插画语汇:线稿、赛璐璐上色、平光块面。
const ILLUSTRATION_BASE = [
  "korean webtoon illustration, digital painting",
  "clean confident lineart with varied line weight",
  "soft cel shading with a few clear value steps, gentle ambient occlusion in creases",
  "semi-realistic proportions, expressive detailed eyes, simplified nose and mouth",
  "muted pastel palette, warm key light with cool bounce in the shadows",
  "painterly background with soft depth falloff, foreground subject stays crisp",
].join(", ")

/// 通用禁令:这些词/特征会把结果推向廉价 AI 感的平均值。
/// 以否定形式显式下发,而不是干脆不写 —— 不压住,模型会自己加上去。
const BANNED_COMMON = "no watermark, no signature, no text, no logo, no UI elements"

const BANNED_PHOTO = [
  "no CGI look, no 3D render look, no plastic sheen, no waxy skin",
  "no HDR halos, no oversaturation, no rainbow gradients",
  BANNED_COMMON,
].join(", ")

const BANNED_ILLUSTRATION = [
  "not 3D render, not photorealistic, not photograph",
  "no airbrushed plastic skin, no heavy gradient mush, no oversaturated neon",
  "no extra fingers, no deformed hands, no distorted faces",
  BANNED_COMMON,
].join(", ")

export const STYLE_PACK_SPECS: Record<StylePack, StylePackSpec> = {
  webtoon: {
    label: "漫画风",
    // 实测 gpt-image-2 在这个题材上大面积失败(校园/未成年人),而且它的写实倾向
    // 本来也和韩漫风冲突。换 Gemini 系生图,它对插画/动漫风的表现更好。
    imageModel: "nano-banana-pro",
    hint: "韩漫插画 + 厚描边大字幕。第二人称代入式故事。",
    tone: [
      "口吻:**第二人称**,把观众当主角——「你」怎么样,而不是「他」怎么样。",
      "像一个朋友在平静地复述你的一段经历,不煽情、不说教、不喊口号。",
      "**情绪不许直说**:禁「难过/崩溃/孤独/绝望」这类标签词,写具体的物和动作",
      "(「你的筷子停在半空」),让观众自己疼 —— 克制才扎心。",
      "句子要短,一句一个画面感。这些字会被念出来,也会做成字幕,长句既难念也难读。",
      "禁止:书面语腔调(「综上所述」「值得注意的是」);",
      "禁止:营销词和标题党(「震惊」「必看」「深度解析」);",
      "禁止:句尾堆感叹号。",
    ].join("\n"),
    imageDirection: [ILLUSTRATION_BASE, BANNED_ILLUSTRATION].join(", "),
    characterSheetDirection: [
      "character reference sheet, single character, upper body, front facing, neutral expression",
      "plain flat light-grey background, even soft lighting, no props, no scene",
      ILLUSTRATION_BASE,
      BANNED_ILLUSTRATION,
    ].join(", "),
  },

  news: {
    label: "资讯风",
    imageModel: "gpt-image-2",
    hint: "近黑底 + 白字 + 一条蓝线。严肃,信息密度高。",
    tone: [
      "口吻:克制、准确、像一个不煽情的记者。",
      "禁止:感叹号堆叠、「震惊」「必看」「深度解析」这类标题党;",
      "禁止:「赋能」「闭环」「抓手」这类空话;",
      "每句话要能被一眼读完。",
    ].join("\n"),
    imageDirection: [
      "editorial documentary photograph, natural available light",
      "muted desaturated palette, cool neutral cast",
      "composed but unposed, journalistic framing",
      PHOTO_BASE,
      BANNED_PHOTO,
    ].join(", "),
    characterSheetDirection: [
      "environmental portrait, upper body, plain neutral background, even soft lighting",
      PHOTO_BASE,
      BANNED_PHOTO,
    ].join(", "),
  },

  minimal: {
    label: "极简风",
    imageModel: "gpt-image-2",
    hint: "米白底 + 近黑字。留白大,慢节奏。",
    tone: [
      "口吻:安静、有留白、像一段书摘旁边的注解。",
      "句子短,一句一个意思,不要连续从句。",
      "禁止:营销腔、号召性动词、感叹号。",
    ].join("\n"),
    imageDirection: [
      "minimal still-life photograph, generous negative space",
      "soft diffused daylight from a large window, gentle gradient background",
      "warm off-white and pale grey palette, one muted accent at most",
      PHOTO_BASE,
      BANNED_PHOTO,
    ].join(", "),
    characterSheetDirection: [
      "minimal portrait, plain off-white background, soft window light",
      PHOTO_BASE,
      BANNED_PHOTO,
    ].join(", "),
  },
}

export function stylePackSpec(style: StylePack): StylePackSpec {
  return STYLE_PACK_SPECS[style] ?? STYLE_PACK_SPECS.webtoon
}

/// 场景图提示词:风格方向在前定调,具体内容在后。
/// 顺序有讲究 —— 多数生图模型对提示词前段更敏感,调子必须先立住。
///
/// narration = 这一幕的台词原文(中文)。附在最后是**台词↔画面绑定的最后一道保险**:
/// 分镜师的英文描述若漏了台词里的物件/动作,生图模型还能从台词本身把它捡回来
/// (Gemini 系生图读中文语境没问题)。显式声明「不要把字画进图里」,别和 no text 禁令打架。
/// spec 由调用方传入:管线侧用 resolveStylePackSpec(带 /prompts 管理页的覆盖),
/// 纯代码场景才用 stylePackSpec(默认值)。
export function buildImagePrompt(spec: StylePackSpec, subject: string, narration?: string): string {
  const base = `${spec.imageDirection}. Scene: ${subject.trim()}`
  const lines = narration?.trim()
  return lines
    ? `${base}. This illustration accompanies this narration (depict what it describes, do NOT render any text in the image): "${lines}"`
    : base
}

/// 定妆图提示词。生成一次,之后所有出场镜头都拿它当参考图 ——
/// **这是角色一致性的锚**。纯文生图每张脸都会不一样,一集里同一个人出现几十次,
/// 不锁形象整支视频就没法看。
export function buildCharacterSheetPrompt(spec: StylePackSpec, appearance: string): string {
  return `${spec.characterSheetDirection}. Character: ${appearance.trim()}`
}
