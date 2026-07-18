// 内容库模板:每个模板 = 一套预置好的「结构(schema)」+ 显示信息。
// 创作者新建时先选模板,直接得到友好表单,不必自己定义字段(更不必碰 JSON)。
// 底层仍写入 ContentObject.schema/data;kind 记模板 id,仅作来源标识,不再驱动专属渲染。

import type { SchemaFieldRow } from "@/lib/workflow/node-spec"

export type ContentTemplate = {
  /// 模板 id,同时写入 ContentObject.kind(仅标识来源,不做专属渲染)
  id: string
  /// 显示名(创作者可见)
  name: string
  /// 图标键,由选择器映射到 lucide 图标
  icon: string
  /// 一句话说明这个模板适合装什么
  description: string
  /// 预置结构;创作者据此填内容
  schema: SchemaFieldRow[]
}

/// 便捷构造:一个对象元素的数组字段(如「章节」=对象列表)
function objectList(key: string, fields: SchemaFieldRow[], description = ""): SchemaFieldRow {
  return {
    key,
    type: "array",
    description,
    items: { key: "", type: "object", description: "", fields },
  }
}

const str = (key: string, description = ""): SchemaFieldRow => ({ key, type: "string", description })
const num = (key: string, description = ""): SchemaFieldRow => ({ key, type: "number", description })

/// 字符串数组字段(如「出场角色」= 一组角色名)
const strList = (key: string, description = ""): SchemaFieldRow => ({
  key,
  type: "array",
  description,
  items: { key: "", type: "string", description: "" },
})

/// 媒体字段:值 = { url, ... } 对象(与工作流媒体产物同形),通常由生产写回
const media = (
  key: string,
  type: "image" | "audio" | "video",
  description = "",
): SchemaFieldRow => ({ key, type, description })

export const CONTENT_TEMPLATES: ContentTemplate[] = [
  {
    id: "novel",
    name: "小说 / 故事",
    icon: "book",
    description: "标题、简介和一章章正文",
    schema: [
      str("标题"),
      str("简介", "一句话故事梗概"),
      objectList("章节", [str("标题"), str("正文")]),
    ],
  },
  {
    id: "characters",
    name: "角色设定",
    icon: "users",
    description: "一组角色的名字、简介、外貌",
    schema: [objectList("角色", [str("名字"), str("简介"), str("外貌")])],
  },
  {
    id: "product_line",
    name: "产品线",
    icon: "package",
    description: "一系列产品的名字、口味、主色、画面",
    schema: [
      objectList("产品", [
        str("名字"),
        str("口味"),
        str("主色"),
        str("画面", "这个产品的宣传画面"),
      ]),
    ],
  },
  {
    id: "storyboard",
    name: "分镜脚本",
    icon: "clapperboard",
    description: "一镜一镜的画面、时长、台词",
    schema: [
      objectList("镜头", [str("画面描述"), num("时长秒"), str("台词")]),
    ],
  },
  {
    // 漫剧/连续剧:Agent 与工作流共享的「活文档」合同。
    // 核心概念「分镜组」:一组 = 一次视频生成调用(供应商单次 4-15 秒)。秒级/亚秒级切镜
    // 无法拆成独立调用,只能在一次调用内部靠时间线提示词(分镜[起止秒])完成;
    // 组间连贯靠「前情承接」注入提示词;人物/场景一致靠参考图 + 提示词内「名字=图N」映射。
    // 引用关系:分镜.出场角色(名字) → 角色.名字;场景同理。
    // 写回字段(初始空,由生产工作流填):角色.参考图、场景.参考图、分镜组.视频、章节.成片。
    // 详见 docs/specs/2026-07-15-comic-drama-content-model-design.md。
    id: "comic_drama",
    name: "漫剧 / 连续剧",
    icon: "film",
    description: "角色、场景、章节、分镜组,带人物/场景/声音一致性的锚",
    schema: [
      str("标题"),
      str("画风", "全剧统一的视觉风格,注入每个画面提示词"),
      objectList("角色", [
        str("名字", "分镜的「出场角色」按这个名字引用"),
        str("简介"),
        str("外貌", "生成三视图定妆照的提示词素材"),
        media("参考图", "image", "三视图定妆照,由角色工作流生成写回;人物一致性锚"),
        str("音色", "音色 ID(音色注册表),决定这个角色的声音"),
        media("音色样本", "audio", "该角色的音色样本,由角色工作流生成写回;作 @音频N 参考实现声音一致"),
      ]),
      objectList("场景", [
        str("名字", "分镜的场景按这个名字引用"),
        str("描述", "生成场景底图的提示词素材"),
        media("参考图", "image", "场景底图,由生产写回;场景一致性锚"),
      ]),
      objectList("章节", [
        str("标题"),
        str("梗概"),
        objectList("分镜组", [
          num("时长秒", "本组一次视频生成的总时长,4-15 秒"),
          str("前情承接", "上一组结束时的局面,注入提示词保证剧情连贯;首组留空"),
          str("场景", "本组所在场景,须与「场景.名字」一致(一次生成≈一个场景语境)"),
          objectList("分镜", [
            str("起止秒", "本镜在组内的时间段,如 0-3s;亚秒转场写在同一组内"),
            str("画面描述"),
            str("台词"),
            strList("出场角色", "本镜出场的角色名,须与「角色.名字」一致"),
          ]),
          media("视频", "video", "本组成片(一次调用产出),由生产写回"),
        ]),
        media("成片", "video", "整章拼接成片,由生产写回"),
      ]),
    ],
  },
  {
    // 产品宣传片:Agent(product_promo 技能包)与工作流共享的内容合同。
    // 结构围绕「钩子→卖点演绎→行动号召」;镜头是一镜镜头脚本(每镜画面+时长+口播字幕)。
    // 写回字段(初始空,由生产写回):成片。
    id: "product_promo",
    name: "产品宣传片",
    icon: "megaphone",
    description: "产品、受众、钩子、卖点、CTA 与一镜镜头脚本",
    schema: [
      str("产品名"),
      str("一句话主张", "整片要让人记住的核心信息(定位/承诺)"),
      str("目标受众", "这片子拍给谁看,决定语气与卖点排序"),
      num("时长秒", "全片时长;产品宣传片通常 15-30 秒"),
      str("画面基调", "整片统一的视觉风格/色调,注入每个画面提示词"),
      str("钩子", "前 3 秒抓住注意力的画面或话术"),
      objectList("核心卖点", [
        str("卖点", "一个具体的产品优势"),
        str("演绎方式", "怎么把这个卖点拍/说出来(演示、对比、场景…)"),
      ]),
      str("行动号召", "结尾 CTA:让观众去做什么(下单/关注/搜索…)"),
      objectList("镜头", [
        str("画面描述"),
        num("时长秒", "本镜头时长"),
        str("口播字幕", "这个镜头的旁白 / 字幕文案"),
        str("衔接", "上一镜结尾的画面/运镜,用于让本镜运动顺承衔接(首镜留空)"),
      ]),
      media("成片", "video", "全片成品,由生产写回"),
    ],
  },
  {
    // 电影/短片:Agent(film 技能包)与工作流共享的内容合同。
    // 结构 = 三幕(建置/对抗/结局)→ 场景 → 镜头,冲突驱动的叙事骨架。
    // 写回字段(初始空,由生产写回):成片。
    id: "film",
    name: "电影 / 短片",
    icon: "film",
    description: "logline、三幕结构、场景与镜头,叙事短片的骨架",
    schema: [
      str("片名"),
      str("一句话故事", "logline:主角 + 目标 + 阻力,一句话说清"),
      str("主题", "想表达的核心"),
      str("基调", "情绪基调 / 类型(悬疑 / 温情 / 黑色幽默…)"),
      str("视觉风格", "画面基调 / 参考,注入每个镜头提示词"),
      num("时长秒", "短片通常 60-300 秒"),
      objectList("角色", [str("名字"), str("简介"), str("外貌")]),
      objectList("幕", [
        str("名称", "如 第一幕·建置 / 第二幕·对抗 / 第三幕·结局"),
        str("目标", "这一幕要完成的叙事任务"),
        objectList("场景", [
          str("地点"),
          str("时间", "日 / 夜 / 黄昏…"),
          str("剧情", "这场发生了什么"),
          objectList("镜头", [
            str("景别运镜", "如 特写 / 中景 / 推轨 / 手持"),
            str("画面描述"),
            num("时长秒"),
            str("台词"),
          ]),
        ]),
      ]),
      media("成片", "video", "全片成品,由生产写回"),
    ],
  },
  {
    id: "blank",
    name: "空白 / 自定义",
    icon: "file-plus",
    description: "从零开始,自己决定有哪些部分",
    schema: [],
  },
]

export function getTemplate(id: string | null | undefined): ContentTemplate | undefined {
  return id ? CONTENT_TEMPLATES.find((t) => t.id === id) : undefined
}
