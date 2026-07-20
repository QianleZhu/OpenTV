// 产品宣传片技能包:把广告短片的成熟打法固化成规范集 + 蓝图预设(与漫剧同范式)。
// L2 概览给方向,L3 规范按需披露(脚本结构 / 镜头 / 生图 / 光影 / 节奏 / CTA)。
// 蓝图预设 promo_shots:逐镜头出片+配音的参数化图,Agent 首选实例化、再按需二次开发。

import { z } from "zod"
import type { WorkflowGraph, GraphNode, GraphEdge } from "@/lib/workflow/graph"
import type { AgentSkill, SkillResource, WorkflowPreset } from "./types"

/* ---------------- L2 概览 ---------------- */

const OVERVIEW = `## 产品宣传片技能包(领域概览)

你在为「产品宣传片 / 广告短片 / 种草带货 / 品牌 TVC」题材工作——目标是在极短时间里
让观众记住一个产品并产生行动。

**唯一最硬的结构:钩子 → 卖点演绎 → 行动号召(CTA)**。
- 前 3 秒必须抓人(钩子),否则划走;中段用具体场景/演示把卖点"演"出来而非罗列;
  结尾一个明确的 CTA。全片通常 15-30 秒,信息克制、每一镜都为转化服务。

**内容载体**:product_promo 内容模板——产品名 / 一句话主张 / 目标受众 / 时长 / 画面基调 /
钩子 / 核心卖点[](卖点+演绎方式) / 行动号召 / 镜头[](画面描述+时长秒+口播字幕)。
带写回标记的媒体字段(成片)创作时填 null。

**开工前先确认(宣传片关键设定)**:产品是什么、目标受众、想突出的 1-3 个核心卖点、
时长(15/30s)、结尾 CTA 目标(下单/搜索/关注)。这些没定就先简短问一轮(给建议默认、
让用户改),再据此写钩子、排镜头、落 CTA——主张不清就别急着拆镜头。

**动手前先取规范**:写脚本/口播、排镜头、定产品生图与打光、把控节奏、写 CTA 等有手艺标准的
步骤,先用 read_skill_resource 取对应规范(见系统提示的规范清单),严格照它执行,别凭记忆臆造。

**搭图**:首选蓝图预设 promo_shots(逐镜头「产品生图→图生视频→口播配音→合成」的调通图,
参数 shotCount=生产前几个镜头、voiceId=音色);它覆盖不了或要特殊结构时,再用 build_workflow
自由组装。预设实例化后可用 read_workflow/update_workflow 二次开发(改提示词、加减节点)。

**人工闸**:触发任何运行(run_workflow)前必须先向用户说明将发生什么并获得明确同意——
运行消耗真实费用。内容/画布搭好后提示用户可去确认微调即可,不要停下来等确认。`

/* ---------------- L3 规范正文 ---------------- */

const SCRIPT_SPEC = `# 脚本结构规范(产品宣传片)

## 三段式骨架(严格按此排)
1. 钩子(0-3s):用痛点、反常识、强视觉或一句扎心的话抓住注意力。别用"大家好"这类开场。
2. 卖点演绎(中段):每个核心卖点用一个具体场景/演示/对比"演"出来,不要口播式罗列参数。
   卖点排序按目标受众最在意的在前;3 个以内,多则记不住。
3. 行动号召(结尾 2-3s):一个明确、单一的动作(下单/搜索/关注),细节见 CTA 规范。

## 口播字幕写法
- 口语、短句,一镜一句;能用画面说清的就不要用旁白重复。
- 数字与结果优先("3 秒吸干""省一半电费"),比形容词有力。
- 与画面同步:口播说的就是画面正在演示的,别错位。`

const SHOTLIST_SPEC = `# 镜头 / 分镜规范(产品宣传片)

- 一镜一意图:每个镜头只承担一件事(一个卖点 / 一次演示 / 一个 CTA)。
- 产品特写是主角:关键卖点必须给产品特写或微距,展示材质、质感、细节做工。
- A-roll(产品主体)+ B-roll(使用场景/环境/人手互动)交替,避免全程干巴巴摆拍。
- 时长分配:钩子镜头短促(1-2s),演示镜头留足时间看清(2-4s),CTA 干脆(2s)。
- 转场服务节奏:动作转场/遮罩转场制造流畅感,别为炫技打断信息。
- 首尾呼应:结尾可回到钩子的画面/主张,强化记忆。`

const IMAGE_GEN_SPEC = `# 产品生图规范(产品宣传片)

你是产品广告的视觉/静物摄影师。把镜头需求转写成一条生图提示词,产出可用于广告的产品画面。
要求:
- 产品是绝对主体、清晰锐利、细节与材质到位(金属拉丝/玻璃通透/织物纹理/液体质感)。
- 干净可控的背景(纯色/渐变/极简场景),不喧宾夺主;需要场景时用真实使用语境。
- 商业棚拍级布光与构图(见光影规范),画面无杂物、无文字水印、无多余 logo。
- 把「画面基调」(整片色调/风格)逐字融入,保证全片视觉统一。
- 竖屏优先 9:16(投放短视频),需要时按渠道调整。
只输出提示词本身,不要解释。`

const LIGHTING_SPEC = `# 光影 / 打光规范(产品宣传片)

- 三点布光打底:主光塑形、轮廓光把产品从背景剥离、补光控制暗部,层次分明。
- 按材质选光:高反光材质(金属/玻璃/液体)用柔光箱大面积柔光 + 精准高光,控制刺眼反光;
  哑光/织物用侧光强化质感纹理。
- 高光是卖点:一条干净的高光/轮廓光能瞬间提升"高级感",但别过曝丢细节。
- 色温与基调一致:暖调=亲和/食欲,冷调=科技/专业;与「画面基调」统一。
- 背景与主体有光比区分,产品边缘清晰;画面无文字水印。`

const PACING_SPEC = `# 节奏规范(产品宣传片)

- 前 3 秒定生死:钩子必须在 3 秒内给到最强信息/画面,否则观众划走。
- 信息密度前高后稳:开头快切抓人,演示段给足停留看清,结尾干脆。
- 卡点:关键画面/文字卡在音乐重拍上,节奏感和记忆点都来自卡点。
- 时长预算(以 20s 为例):钩子 3s + 卖点演绎 12-14s(每卖点 3-5s)+ CTA 2-3s。
- 一镜一信息:镜头切得再快,每一镜也只传一个点;别在一个镜头里塞多个卖点。`

const CTA_SPEC = `# 行动号召(CTA)规范(产品宣传片)

- 单一动作:一片只要一个 CTA(下单 / 搜索关键词 / 关注 / 领券),别让观众选。
- 明确可执行:告诉观众具体去哪、做什么("点击下方链接""搜索 XX"),别只说"了解更多"。
- 制造紧迫/理由:限时、限量、赠品或"现在就"的理由,推动即时行动。
- 视听双通道:CTA 同时出现在画面字幕和口播里,并停留足够看清。
- 与主张收口:CTA 前用一句话重申「一句话主张」,让行动有据可依。`

/* ---------------- L3 资源清单 ---------------- */

const resources: SkillResource[] = [
  {
    kind: "spec",
    id: "script-spec",
    title: "脚本结构规范",
    summary: "钩子→卖点演绎→CTA 三段式 + 口播字幕写法",
    load: () => SCRIPT_SPEC,
  },
  {
    kind: "spec",
    id: "shotlist-spec",
    title: "镜头 / 分镜规范",
    summary: "一镜一意图、产品特写、A/B-roll 交替、时长分配",
    load: () => SHOTLIST_SPEC,
  },
  {
    kind: "spec",
    id: "image-gen-spec",
    title: "产品生图规范",
    summary: "产品为主体、材质质感、干净背景、商业棚拍、9:16",
    load: () => IMAGE_GEN_SPEC,
  },
  {
    kind: "spec",
    id: "lighting-spec",
    title: "光影 / 打光规范",
    summary: "三点布光、按材质选光、高光提质感、色温对齐基调",
    load: () => LIGHTING_SPEC,
  },
  {
    kind: "spec",
    id: "pacing-spec",
    title: "节奏规范",
    summary: "前3秒定生死、卡点、信息密度、时长预算",
    load: () => PACING_SPEC,
  },
  {
    kind: "spec",
    id: "cta-spec",
    title: "行动号召规范",
    summary: "单一动作、明确可执行、制造紧迫、视听双通道",
    load: () => CTA_SPEC,
  },
]

/* ---------------- 蓝图预设 promo_shots:英雄图一致性 · 逐镜头出片 ---------------- */
// 关键手艺(把「Agent 搭不好」的三件事固化进拓扑):
// ① 产品一致性:先生成一张「英雄主图」作基准,各镜头都 img2img off 它——同一副耳机,只换场景/角度。
// ② 镜头连贯:镜头切片带「衔接」字段,运动提示词据此把本镜起始运镜接上一镜结尾。
// ③ 生图/生视频提示词技巧:内嵌摄影师/运动指导的强系统提示词(布光、材质、运镜、匀速…)。
// 每镜产出:真产品图(预览)+ 真图生视频(预览)+ 真配音。整片拼接(N→1)与音画合成待补节点。
// 拓扑过校验/必填/模板三道闸。

/// 镜头切片的输出结构(content_input.outputSchema):决定下游能注入哪些 {{input.X}}
const SHOT_SCHEMA = [
  { key: "画面描述", type: "string", description: "本镜头画面" },
  { key: "时长秒", type: "number", description: "本镜头时长" },
  { key: "口播字幕", type: "string", description: "本镜头旁白 / 字幕文案" },
  { key: "衔接", type: "string", description: "上一镜结尾,用于运镜顺承(首镜空)" },
]

// 英雄主图:全片产品一致性的基准。静态提示词(不依赖内容),各镜头都以它为 img2img 参考。
const HERO_SYSTEM = `你是顶级产品广告摄影师。产出一条英文生图提示词,生成这款「真无线降噪耳机 + 充电盒」的
英雄主图,作为全片产品一致性的基准。要求:一副高端耳机 + 盒,金属 / 哑光质感,主体居中、清晰锐利、
微距级细节;商业棚拍三点布光(柔光箱主光塑形、冷白轮廓光把产品从背景剥离、补光留暗部细节),高光干净
不过曝;纯色 / 渐变深色极简背景、无杂物;冷调科技感、低饱和蓝灰;9:16 竖构图;画面无文字 / 水印 / logo。
只输出提示词本身,不要解释。`

// 逐镜生图:必须与英雄图产品一致,只换场景/角度。
const IMG_SYSTEM = `你是产品广告摄影师。把这一镜的画面需求转写成一条英文生图提示词。
铁律:画面里的耳机必须与参考图(英雄主图)完全一致——同样的造型、配色、材质、logo,只改变
场景 / 角度 / 景别,绝不重新设计产品。要求:产品清晰锐利、质感到位;背景按画面需求(纯色棚拍或真实
使用场景);商业级布光、高光干净;冷调科技感、与英雄图统一;9:16 竖屏;无文字水印。只输出提示词本身,不要解释。`

// 逐镜运动:首帧图生视频,只写运动 + 与上一镜衔接。
const VID_SYSTEM = `你是产品广告运动指导。为「首帧图生视频」写一条英文运动提示词,只描述画面如何运动
(运镜 + 主体微动 + 节奏),不要复述画面内容。产品特写宜缓慢旋转 / 推近 / 轨道滑移,克制优雅、匀速;
使用场景宜自然微动 + 轻微手持跟随。若给了「上一镜结尾」,把本镜起始运镜顺承上去(方向 / 节奏衔接),
让整片流畅不跳。冷静科技调、不慌张。只输出提示词本身,不要解释。`

const TTS_SYSTEM = `从输入的口播字幕整理出用于配音的纯文本:去掉空字幕,合并成一段流畅口播,句间留自然停顿。
只输出配音文本,不要解释。`

/// 预设内 agent 节点的统一 config(纯文本输出、单轮、不挂工具)
const promoAgent = (system: string, userPrompt: string) => ({
  prompt: system,
  userPrompt,
  jsonOutput: false,
  model: "gpt-5.1",
  maxTurns: 1,
  temperature: 1,
  tools: [],
})

const promoParams = z.object({
  /// 生产镜头[] 的前 N 个(每镜一条支线);无内容建骨架时用默认 2
  shotCount: z.number().int().min(1).max(8).default(2),
  /// 配音音色(音色注册表规范 ID)
  voiceId: z.string().min(1).default("pangbai-male-1"),
})

function buildPromoGraph(contentId: string, raw: unknown): WorkflowGraph {
  const params = promoParams.parse(raw)
  const gen = { model: "gpt-image-2", size: "9:16", quality: "high", timeout: 300 }

  // 英雄主图分支:hero_p(静态提示) → hero_img → hero_agg(收成 image[] 供 img2img) + hero_pv(预览)
  const nodes: GraphNode[] = [
    { id: "hero_p", type: "agent", position: { x: 0, y: 0 }, config: promoAgent(HERO_SYSTEM, "请产出这款耳机的英雄主图提示词。") },
    { id: "hero_img", type: "generate_image", position: { x: 360, y: 0 }, config: gen },
    { id: "hero_agg", type: "aggregate_image", position: { x: 720, y: 0 }, config: {} },
    { id: "hero_pv", type: "preview_image", position: { x: 1080, y: 0 }, config: {} },
  ]
  const edges: GraphEdge[] = [
    { id: "hero_e1", source: "hero_p", sourcePort: "text", target: "hero_img", targetPort: "prompt" },
    { id: "hero_e2", source: "hero_img", sourcePort: "image", target: "hero_agg", targetPort: "image1" },
    { id: "hero_e3", source: "hero_img", sourcePort: "image", target: "hero_pv", targetPort: "image" },
  ]

  for (let k = 0; k < params.shotCount; k++) {
    const p = `s${k + 1}`
    const y = 400 + k * 760
    nodes.push(
      { id: `${p}_src`, type: "content_input", position: { x: 0, y }, config: { contentObjectId: contentId, selectorPath: `镜头.${k}`, iterate: false, outputSchema: SHOT_SCHEMA } },
      { id: `${p}_imgp`, type: "agent", position: { x: 360, y }, config: promoAgent(IMG_SYSTEM, "画面:{{input.画面描述}}\n请产出这一镜的生图提示词(耳机保持与英雄图一致)。") },
      { id: `${p}_image`, type: "generate_image", position: { x: 720, y }, config: gen },
      { id: `${p}_pvi`, type: "preview_image", position: { x: 1080, y }, config: {} },
      { id: `${p}_vidp`, type: "agent", position: { x: 360, y: y + 200 }, config: promoAgent(VID_SYSTEM, "画面:{{input.画面描述}}\n上一镜结尾(衔接):{{input.衔接}}\n本镜时长:{{input.时长秒}} 秒\n请产出这一镜的运动提示词。") },
      { id: `${p}_dur`, type: "extract", position: { x: 360, y: y + 360 }, config: { path: "时长秒" } },
      { id: `${p}_video`, type: "generate_video_frames", position: { x: 1080, y: y + 200 }, config: { model: "seedance-i2v", resolution: "1080p", aspectRatio: "9:16", generateAudio: false, duration: 5, timeout: 600 } },
      { id: `${p}_pvv`, type: "preview_video", position: { x: 1440, y: y + 200 }, config: {} },
      { id: `${p}_ttsp`, type: "agent", position: { x: 360, y: y + 520 }, config: promoAgent(TTS_SYSTEM, "口播字幕:{{input.口播字幕}}\n请产出这一镜的配音文本。") },
      { id: `${p}_tts`, type: "tts", position: { x: 720, y: y + 520 }, config: { voice: params.voiceId, speed: 1, timeout: 180 } },
    )
    edges.push(
      { id: `${p}_e1`, source: `${p}_src`, sourcePort: "output", target: `${p}_imgp`, targetPort: "input" },
      { id: `${p}_e2`, source: `${p}_imgp`, sourcePort: "text", target: `${p}_image`, targetPort: "prompt" },
      // 图生图:各镜头都以英雄主图为参考,保证同一副耳机
      { id: `${p}_e3`, source: "hero_agg", sourcePort: "images", target: `${p}_image`, targetPort: "images" },
      { id: `${p}_e4`, source: `${p}_image`, sourcePort: "image", target: `${p}_pvi`, targetPort: "image" },
      { id: `${p}_e5`, source: `${p}_src`, sourcePort: "output", target: `${p}_vidp`, targetPort: "input" },
      { id: `${p}_e6`, source: `${p}_src`, sourcePort: "output", target: `${p}_dur`, targetPort: "data" },
      { id: `${p}_e7`, source: `${p}_image`, sourcePort: "image", target: `${p}_video`, targetPort: "image" },
      { id: `${p}_e8`, source: `${p}_vidp`, sourcePort: "text", target: `${p}_video`, targetPort: "prompt" },
      { id: `${p}_e9`, source: `${p}_dur`, sourcePort: "text", target: `${p}_video`, targetPort: "duration" },
      { id: `${p}_e10`, source: `${p}_video`, sourcePort: "video", target: `${p}_pvv`, targetPort: "video" },
      { id: `${p}_e11`, source: `${p}_src`, sourcePort: "output", target: `${p}_ttsp`, targetPort: "input" },
      { id: `${p}_e12`, source: `${p}_ttsp`, sourcePort: "text", target: `${p}_tts`, targetPort: "text" },
    )
  }

  return { nodes, edges }
}

const presets: WorkflowPreset[] = [
  {
    id: "promo_shots",
    name: "逐镜头产品宣传片(英雄图一致性 + 预览)",
    description:
      "先生成一张产品英雄主图,各镜头都 img2img off 它(同一副产品、只换场景)→ 每镜图生视频 + 配音,并挂图片/视频预览可直接在画布看。镜头带「衔接」字段做运镜连贯。参数:shotCount=生产前几个镜头(封顶8),voiceId=配音音色。整片拼接与音画合成待补节点。",
    paramsSchema: promoParams,
    build: buildPromoGraph,
    /// 页面「选蓝图+选内容」一键建:镜头数取内容里镜头[] 的条数(封顶 8),音色用默认
    deriveParams(contentData) {
      const shots = (contentData as { 镜头?: unknown[] } | null)?.镜头
      const count = Array.isArray(shots) ? shots.length : 0
      return { shotCount: Math.min(Math.max(count, 1), 8), voiceId: "pangbai-male-1" }
    },
  },
]

/* ---------------- Skill 导出 ---------------- */

export const productPromoSkill: AgentSkill = {
  id: "product_promo",
  name: "产品宣传片",
  whenToUse:
    "用户想做产品宣传片、广告短片、卖点展示、种草/带货视频、品牌 TVC,强调产品卖点与转化",
  overview: OVERVIEW,
  resources,
  contentTemplateId: "product_promo",
  presets,
}
