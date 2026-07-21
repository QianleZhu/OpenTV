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
    // 微电影:Agent(film 技能包)与哑生产工作流共享的内容合同(TYPE = 此 schema + film 蓝图)。
    // 结构 = 基础设定(角色实体/场景/声音)+ 氛围与画质(全片锁定)+ 分镜组(逐镜结构化脚本 + 定稿视频提示词)。
    // 「视频提示词」是生产直接消费的定稿(由共享头 + 本组分镜 + 衔接汇成一条);媒体字段(视频/成片)创作时留空,由生产写回。
    id: "film",
    name: "微电影",
    icon: "film",
    description: "基础设定 + 氛围画质 + 分镜组(景别/构图/运镜/画面/同期声/衔接)+ 定稿视频提示词",
    // 字段 key 用英文(工作流 selectorPath / extract / {{input.X}} 都走英文,不用中文解析);
    // description 保留中文给创作者看。
    schema: [
      str("title", "片名"),
      str("logline", "一句话故事:主体 + 目标 + 冲突/阻力,一句话说清"),
      // —— 基础设定(全片共享:跨镜一致性的锚)——
      objectList(
        "characters",
        [
          str("name", "名字:写进提示词的称呼,如 巡岸者号 / 渊蜓"),
          str("refTag", "参考图引用:该角色对应的定妆图在提示词里怎么引用——Seedance 写 @图片1,Kling 写 <<<image_1>>>(按所用生视频模型);会原样编入提示词"),
          str("form", "形态细节:材质 / 形状 / 关键辨识特征"),
          str(
            "keyframePrompt",
            "定妆图提示词:定稿『生图』提示词——设计时把造型 + 材质 + 关键辨识特征 + 光影质感 + 镜头汇成一条(照生图手艺规范写,忌塑料/游戏CG),人审后由『定妆生图线』直接消费生成这张定妆图",
          ),
          str("motion", "运动特征:怎么动——速度 / 重量 / 招牌动作"),
          str("sound", "声音特征:它动起来 / 发声的标志性同期音效"),
        ],
        "角色实体:全片共享的角色 / 怪物 / 主体设定(跨镜一致性锚)",
      ),
      str("scene", "场景:全片环境——地点 / 时间 / 天气 / 氛围元素"),
      str("soundPolicy", "声音总则:全片声音策略,如 纯同期SFX、BGM 合成阶段叠加、是否配音"),
      // —— 氛围与画质(全片锁定,保跨镜不色差)——
      str("styleCore", "风格核心:题材美学一句话(如 重型机甲电影、写实科幻史诗)"),
      str("visualBase", "视觉基调:机身 + 镜头 + 帧率(如 IMAX + Panavision C 35mm f/4,24fps)"),
      str("colorGrade", "色彩与影调:调色锚(如 好莱坞青橙低饱和 + 反应堆炽蓝 + 火花暖橙)"),
      str("cameraRules", "运镜通则:全片运镜习惯(含呼吸感句等)"),
      str("negativePrompt", "负面提示词:全片共享负面词(禁塑料感 / 游戏CG / 多余肢体…)"),
      // —— 分镜组(每组 = 一次参考图生视频调用 4-15s)——
      objectList(
        "shotGroups",
        [
          str("section", "段落名:仅用于人查看/区分本组,如 G1 风暴中苏醒(不进提示词)"),
          str("music", "音乐段落:铺垫 / drop / 驱动 / 高潮 / 收束(供 BGM/合成参考,不进 Seedance 提示词)"),
          num("durationSec", "时长秒:本组时长 4-15(编译为 Seedance 时长)"),
          str("continuity", "衔接:承接上一组结尾状态 + 交棒下一组 + 左右站位 / 能量弧线(编译进【衔接】)"),
          objectList(
            "shots",
            [
              str("timecode", "时间码:组内起止 mm:ss-mm:ss,如 00:00-00:03 / 00:03-00:06(相邻首尾相接)"),
              str("shotSize", "景别:大远景 / 全景 / 中景 / 特写 / 微距…"),
              str("composition", "构图:主体位置 / 画面结构 / 前中后景"),
              str("cameraMove", "运镜手法:推 / 拉 / 摇 / 移 / 跟 / 环绕 / 升格… + 方向速度"),
              str("action", "画面内容:这一小段发生什么——主体动作 / 光影 / 细节"),
              str("sound", "同期声:该段的同期特效音"),
            ],
            "分镜:组内逐镜结构化脚本(每条 = 时间码 + 景别/构图/运镜/画面/同期声)。这是唯一真源——生产会把它连同全片共享风格自动编译成定稿视频提示词",
          ),
          // videoPrompt 已移除:不再手填,由 compile_film_prompt 节点在生产时从共享风格 + 本组 shots[] +
          // 衔接 + 声音 + 负面 自动编译。参考图引用写在角色 refTag 里、编入提示词原样下发,故 refImages 冗余已去掉。
          media("video", "video", "本组成片,由生产写回"),
        ],
        "分镜组:每组 = 一次参考图生视频调用(4-15s)",
      ),
      media("finalVideo", "video", "成片:全片成品,由生产写回"),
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
