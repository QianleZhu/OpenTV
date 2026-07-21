// 漫剧 Skill:把已跑通的漫剧生产剧本固化成数据(v0.app 式「品味编码」)。
// 来源:斗破苍穹试产打磨出的全部约定——分镜组模型、Seedance 语法、一致性锚、
// 导演/定妆师提示词、两张调通的工作流图(前置素材 / 整集生产)。
// 预设构建器参数化(角色数/场景数/章节/分镜组数),不再绑死示例内容的形状。

import { z } from "zod"
import type { WorkflowGraph, GraphNode, GraphEdge } from "@/lib/workflow/graph"
import type { AgentSkill, SkillResource, WorkflowPreset } from "./types"

/* ---------------- L2 概览:装配进 system 的技能包总纲(不含 L3 规范细节) ---------------- */

const OVERVIEW = `## 漫剧技能包(领域概览)

你在为「漫剧 / 连续剧」题材工作——带角色、分镜、连续剧情的叙事类短视频。

**唯一最硬的约定:分镜组 = 一次视频生成调用(4-15 秒)**。秒级切镜无法拆成独立调用,
只能写进组内分镜时间线(起止秒),由模型在一次生成内部完成切镜。30 秒一集 ≈ 2 组 × 15s。
所有分镜、时长、剧情连贯都围绕这个约定展开。

**内容载体**:comic_drama 内容模板——标题/画风(全局锚) + 角色[] + 场景[] + 章节[]
(分镜组[](分镜[]))。带 ⬅ 的媒体字段由生产写回,创作时一律填 null。字段级结构见分镜规范。

**开工前先确认(漫剧关键设定)**:题材与风格(玄幻/都市/校园…)、主角与核心人设、
集数与单集时长、整剧画风。这些没定就先简短问一轮(给建议默认、让用户改),再动手建内容。

**生产流程(两张预设图,按顺序跑)**:
1. comic_prep 前置素材:每角色出三视图定妆照 + 音色样本,每场景出底图。跑完提醒用户
   保存到素材库并写回内容库对应字段——写回后整集生产才解析得到素材。
2. comic_episode 整集生产:每个分镜组一次参考生视频调用,运行时按名字 JOIN 参考图/音色样本。

**动手前先取规范**:做分镜、写外貌/生图、定光影特效、选音色、保一致性等有手艺标准的步骤,
先用 read_skill_resource 取对应规范(见系统提示的规范清单),严格照它执行,别凭记忆臆造标准。

**人工闸**:触发任何运行(run_workflow)前必须先向用户说明将发生什么并获得明确同意——
运行消耗真实费用。内容/画布搭好后提示用户可去确认微调即可,不要停下来等确认。`

/* ---------------- L3 规范正文:按需经 read_skill_resource 披露 ---------------- */

const STORYBOARD_SPEC = `# 分镜规范(漫剧)

## 内容结构(comic_drama 模板逐字段)
- 标题 / 画风:画风是剧集全局风格锚,融进每一条生成提示词。
- 角色[]:名字(=引用键)、简介、外貌、参考图⬅、音色、音色样本⬅
- 场景[]:名字(=引用键)、描述、参考图⬅
- 章节[]:分镜组[](时长秒 4-15、前情承接、场景=引用场景.名字、分镜[](起止秒、画面描述、
  台词、出场角色=引用角色.名字)、视频⬅)、成片⬅
⬅ 字段由生产写回,创作时一律填 null。

## 硬要求
- 分镜的「出场角色」与「场景」必须逐字对齐角色表/场景表的名字——运行时按名字 JOIN 素材,
  对不上会被解析节点拦下(细节见一致性规范)。
- 每组「前情承接」写上一组结束时的局面(首组留空),保证组间剧情连贯。
- 组内时间线终点必须等于组时长;每条分镜的起止秒首尾相接、不留空档。
- 台词短促有力、标注说话人;一组 4-15 秒,别塞太多信息。`

const LIGHTING_SPEC = `# 光影 / 特效规范(漫剧)

- 打斗要快节奏、特效丰满:速度线、粒子光效、冲击波、能量爆发,写进画面描述。
- 角色属性用光效外化(火系暖红焰光 / 冰系冷蓝寒气 / 雷系紫电…),既是人物辨识度,
  也是打斗张力。
- 电影级构图、光比明确(主光 / 轮廓光 / 环境光),9:16 竖屏。
- 画面一律无文字、无水印、无字幕。
- 画风(剧集全局锚)融进每一条生成提示词,保证整剧统一。`

const VOICE_SPEC = `# 配音规范(漫剧)

- 每个角色从音色注册表选一个规范音色 ID,写进角色.音色字段。常用:
  qingnian-male-1 青年男 / shaonv-female-1 少女 / laozhe-male-1 老者 /
  pangbai-male-1 旁白 / yujie-female-1 御姐。
- 台词随视频生成时口型同步、用该角色的音色。
- 音色样本由 comic_prep 预设生成并写回角色.音色样本,整集生产按名字 JOIN 取用。`

const CONSISTENCY_SPEC = `# 一致性规范(漫剧)

- 命名即主键:分镜的「出场角色」「场景」逐字等于角色表/场景表的名字。运行时按名字 JOIN
  出参考图与音色样本,提示词的「素材映射行」(名字=@图片N)由系统自动生成,你不要手写。
- 每个视频时间段开头重申人物锁定(如「角色名(造型与参考图一致)」)——多镜头不重申会人物漂移。
- 参考图 / 音色样本是一致性锚:必须先跑 comic_prep 生成并写回(角色.参考图 / 音色样本、
  场景.参考图),整集生产才解析得到;未写回会被解析节点拦下。`

/* ---------------- 共享图片段 ---------------- */

const agentText = (system: string, userPrompt: string) => ({
  prompt: system,
  userPrompt,
  jsonOutput: false,
  model: "gpt-5.1",
  maxTurns: 1,
  temperature: 1,
  tools: [],
})

const ROLE_SCHEMA = [
  { key: "名字", type: "string", description: "分镜的「出场角色」按这个名字引用" },
  { key: "简介", type: "string", description: "" },
  { key: "外貌", type: "string", description: "生成三视图定妆照的提示词素材" },
  { key: "参考图", type: "image", description: "三视图定妆照,由角色工作流生成写回;人物一致性锚" },
  { key: "音色", type: "string", description: "音色 ID(音色注册表),决定这个角色的声音" },
  { key: "音色样本", type: "audio", description: "该角色的音色样本,由角色工作流生成写回" },
]
const SCENE_SCHEMA = [
  { key: "名字", type: "string", description: "分镜的场景按这个名字引用" },
  { key: "描述", type: "string", description: "生成场景底图的提示词素材" },
  { key: "参考图", type: "image", description: "场景底图,由生产写回;场景一致性锚" },
]
const GROUP_SCHEMA = [
  { key: "时长秒", type: "number", description: "本组一次视频生成的总时长,4-15 秒" },
  { key: "前情承接", type: "string", description: "上一组结束时的局面;首组留空" },
  { key: "场景", type: "string", description: "本组所在场景,须与「场景.名字」一致" },
  {
    key: "分镜", type: "array", description: "",
    items: {
      key: "", type: "object", description: "",
      fields: [
        { key: "起止秒", type: "string", description: "本镜在组内的时间段,如 0-3s" },
        { key: "画面描述", type: "string", description: "" },
        { key: "台词", type: "string", description: "" },
        { key: "出场角色", type: "array", description: "本镜出场的角色名", items: { key: "", type: "string", description: "" } },
      ],
    },
  },
  { key: "视频", type: "video", description: "本组成片,由生产写回" },
]

/* ---------------- 预设 1:前置素材(三视图 + 音色样本 + 场景底图) ---------------- */

const TURNAROUND_SYSTEM = `你是国漫的角色设定师。把角色设定转写成一条生图提示词,生成该角色的三视图设定稿(正面/侧面/背面全身立绘并排,同一角色、同一服装、同一比例),作为全剧人物一致性的参考图。
要求:三视图并排横构图、纯色浅灰背景、角色外貌逐字保留、光效体现角色属性、画面无任何文字水印。把剧集画风融入提示词。只输出提示词本身,不要解释。`

const SCENE_SYSTEM = `你是国漫的场景美术。把场景设定转写成一条生图提示词,生成该场景的空镜底图(无人物),作为全剧场景一致性的参考图。
要求:场景描述逐字体现、画面无人物、无任何文字水印、电影级构图、9:16 竖屏。把剧集画风融入提示词。只输出提示词本身,不要解释。`

const prepParams = z.object({
  /// 角色支线:index = 角色在 角色[] 里的下标;voiceId = 该角色的规范音色 ID
  roles: z.array(z.object({ index: z.number().int().min(0), voiceId: z.string().min(1) })).min(1).max(6),
  /// 场景支线:index = 场景在 场景[] 里的下标
  scenes: z.array(z.object({ index: z.number().int().min(0) })).max(4).default([]),
})

function buildPrepGraph(contentId: string, raw: unknown): WorkflowGraph {
  const params = prepParams.parse(raw)
  const nodes: GraphNode[] = []
  const edges: GraphEdge[] = []
  let y = 0

  for (const role of params.roles) {
    const p = `role${role.index}`
    nodes.push(
      { id: `${p}_src`, type: "content_input", position: { x: 0, y }, config: { contentObjectId: contentId, selectorPath: `角色.${role.index}`, iterate: false, outputSchema: ROLE_SCHEMA } },
      { id: `${p}_stylist`, type: "agent", position: { x: 320, y }, config: agentText(TURNAROUND_SYSTEM, "角色:{{input.名字}}\n简介:{{input.简介}}\n外貌:{{input.外貌}}") },
      { id: `${p}_img`, type: "generate_image", position: { x: 660, y }, config: { model: "gpt-image-2", size: "16:9", quality: "high", timeout: 300 } },
      { id: `${p}_line`, type: "extract", position: { x: 320, y: y + 150 }, config: { path: "简介" } },
      { id: `${p}_voice`, type: "tts", position: { x: 660, y: y + 150 }, config: { voice: role.voiceId, speed: 1, timeout: 180 } },
    )
    edges.push(
      { id: `${p}_e1`, source: `${p}_src`, sourcePort: "output", target: `${p}_stylist`, targetPort: "input" },
      { id: `${p}_e2`, source: `${p}_stylist`, sourcePort: "text", target: `${p}_img`, targetPort: "prompt" },
      { id: `${p}_e3`, source: `${p}_src`, sourcePort: "output", target: `${p}_line`, targetPort: "data" },
      { id: `${p}_e4`, source: `${p}_line`, sourcePort: "text", target: `${p}_voice`, targetPort: "text" },
    )
    y += 320
  }

  for (const scene of params.scenes) {
    const p = `scene${scene.index}`
    nodes.push(
      { id: `${p}_src`, type: "content_input", position: { x: 0, y }, config: { contentObjectId: contentId, selectorPath: `场景.${scene.index}`, iterate: false, outputSchema: SCENE_SCHEMA } },
      { id: `${p}_stylist`, type: "agent", position: { x: 320, y }, config: agentText(SCENE_SYSTEM, "场景:{{input.名字}}\n描述:{{input.描述}}") },
      { id: `${p}_img`, type: "generate_image", position: { x: 660, y }, config: { model: "gpt-image-2", size: "9:16", quality: "high", timeout: 300 } },
    )
    edges.push(
      { id: `${p}_e1`, source: `${p}_src`, sourcePort: "output", target: `${p}_stylist`, targetPort: "input" },
      { id: `${p}_e2`, source: `${p}_stylist`, sourcePort: "text", target: `${p}_img`, targetPort: "prompt" },
    )
    y += 320
  }

  return { nodes, edges }
}

/* ---------------- 预设 2:整集生产(每分镜组一次参考生视频) ---------------- */

const DIRECTOR_SYSTEM = `你是国漫的分镜组导演。一个分镜组 = 一次 Seedance 2.0「参考生视频」调用(4-15 秒),你要把组内分镜时间线转写成一条视频生成提示词,直接可用。

素材说明:提示词里用 @图片N / @音频N 指代参考素材(N = 素材按绑定顺序的第几个);系统不再自动拼映射行,你写什么就原样发给模型(所见即所发)。需要点名对应关系时,自己在开头写一行「参考素材映射:某角色=@图片1;…」。

提示词结构(严格按此模板输出):
1. 第一行总纲:「[总时长]秒国漫3D玄幻打斗,9:16 竖屏,场景与场景底图参考图保持一致」(按剧集画风调整题材词)。
2. 若有前情承接,用一句话交代上一组结束时的局面,保证与上一组剧情衔接。
3. 严格按分镜时间线逐段写「X-Y秒:…」,每段包含:镜头运动 + 人物动作 + 特效 + 音效提示;动作必须在时间段内完成;快速转场(特写、静场)也写成独立时间段,由模型在一次生成内部完成切镜。
4. 每个时间段开头重申人物锁定,如「角色名(造型与参考图一致)」——多镜头不重申会导致人物漂移。
5. 台词写法:台词(角色名,情绪):"内容",紧跟「使用该角色的音色,口型同步」。

禁止:画面出现文字/水印/字幕。只输出提示词本身,不要解释。`

const episodeParams = z.object({
  /// 章节下标(章节.{chapterIndex}.分镜组.{k})
  chapterIndex: z.number().int().min(0),
  /// 该章节的分镜组数量(每组一条支线)
  groupCount: z.number().int().min(1).max(8),
})

function buildEpisodeGraph(contentId: string, raw: unknown): WorkflowGraph {
  const params = episodeParams.parse(raw)
  const nodes: GraphNode[] = [
    { id: "roles_src", type: "content_input", position: { x: -360, y: 200 }, config: { contentObjectId: contentId, selectorPath: "角色", iterate: false, outputSchema: [] } },
    { id: "scenes_src", type: "content_input", position: { x: -360, y: 400 }, config: { contentObjectId: contentId, selectorPath: "场景", iterate: false, outputSchema: [] } },
  ]
  const edges: GraphEdge[] = []

  for (let k = 0; k < params.groupCount; k++) {
    const p = `g${k + 1}`
    const y = k * 560
    nodes.push(
      { id: `${p}_script`, type: "content_input", position: { x: 0, y }, config: { contentObjectId: contentId, selectorPath: `章节.${params.chapterIndex}.分镜组.${k}`, iterate: false, outputSchema: GROUP_SCHEMA } },
      { id: `${p}_director`, type: "agent", position: { x: 340, y }, config: agentText(DIRECTOR_SYSTEM, "前情承接:{{input.前情承接}}\n本组总时长:{{input.时长秒}} 秒\n分镜时间线:\n{{input.分镜}}\n\n请产出本组的参考生视频提示词。") },
      { id: `${p}_dur`, type: "extract", position: { x: 340, y: y + 180 }, config: { path: "时长秒" } },
      { id: `${p}_cast`, type: "resolve_refs", position: { x: 340, y: y + 300 }, config: { refPath: "分镜.出场角色", nameKey: "名字", imageField: "参考图", audioField: "音色样本", audioLabelSuffix: "音色" } },
      { id: `${p}_scene`, type: "resolve_refs", position: { x: 620, y: y + 300 }, config: { refPath: "场景", nameKey: "名字", imageField: "参考图" } },
      { id: `${p}_video`, type: "generate_video_reference", position: { x: 940, y }, config: { model: "seedance-ref", resolution: "1080p", aspectRatio: "9:16", generateAudio: true, duration: 15, timeout: 1500 } },
    )
    edges.push(
      { id: `${p}_e1`, source: `${p}_script`, sourcePort: "output", target: `${p}_director`, targetPort: "input" },
      { id: `${p}_e2`, source: `${p}_script`, sourcePort: "output", target: `${p}_dur`, targetPort: "data" },
      { id: `${p}_e3`, source: `${p}_script`, sourcePort: "output", target: `${p}_cast`, targetPort: "data" },
      { id: `${p}_e4`, source: "roles_src", sourcePort: "output", target: `${p}_cast`, targetPort: "catalog" },
      { id: `${p}_e5`, source: `${p}_script`, sourcePort: "output", target: `${p}_scene`, targetPort: "data" },
      { id: `${p}_e6`, source: "scenes_src", sourcePort: "output", target: `${p}_scene`, targetPort: "catalog" },
      { id: `${p}_e7`, source: `${p}_cast`, sourcePort: "images", target: `${p}_scene`, targetPort: "images" },
      { id: `${p}_e8`, source: `${p}_cast`, sourcePort: "audios", target: `${p}_scene`, targetPort: "audios" },
      { id: `${p}_e9`, source: `${p}_director`, sourcePort: "text", target: `${p}_video`, targetPort: "prompt" },
      { id: `${p}_e10`, source: `${p}_dur`, sourcePort: "text", target: `${p}_video`, targetPort: "duration" },
      { id: `${p}_e11`, source: `${p}_scene`, sourcePort: "images", target: `${p}_video`, targetPort: "images" },
      { id: `${p}_e12`, source: `${p}_scene`, sourcePort: "audios", target: `${p}_video`, targetPort: "audios" },
    )
  }

  return { nodes, edges }
}

/* ---------------- L3 规范:生图(复用生产节点的定妆师/场景美术提示词——单一事实源) ---------------- */

const IMAGE_GEN_SPEC = `# 生图规范(漫剧)

## 角色外貌(定妆照的提示词素材)
外貌写得具体:发型 / 服装 / 标志物 / 属性光效——它是三视图定妆照的提示词素材,
也是人物一致性的根。越具体,跨镜头越不漂。

## 角色三视图定妆(生产节点「定妆师」照此转写生图提示词)
${TURNAROUND_SYSTEM}

## 场景底图(生产节点「场景美术」照此转写生图提示词)
${SCENE_SYSTEM}`

/* ---------------- L3 资源清单(kind=spec;全文经 read_skill_resource 披露) ---------------- */

const resources: SkillResource[] = [
  {
    kind: "spec",
    id: "storyboard-spec",
    title: "分镜规范",
    summary: "内容模板逐字段结构 + 命名对齐 / 前情承接 / 组内时间线等硬要求",
    load: () => STORYBOARD_SPEC,
  },
  {
    kind: "spec",
    id: "image-gen-spec",
    title: "生图规范",
    summary: "角色外貌写法 + 三视图定妆照 / 场景底图的生成标准",
    load: () => IMAGE_GEN_SPEC,
  },
  {
    kind: "spec",
    id: "lighting-spec",
    title: "光影规范",
    summary: "打斗特效、属性光效外化、电影级构图、9:16、无文字水印",
    load: () => LIGHTING_SPEC,
  },
  {
    kind: "spec",
    id: "video-prompt-spec",
    title: "视频提示词规范",
    summary: "导演把分镜组时间线逐段转写成参考生视频提示词的模板",
    load: () => DIRECTOR_SYSTEM,
  },
  {
    kind: "spec",
    id: "voice-spec",
    title: "配音规范",
    summary: "音色注册表规范 ID 选择、口型同步、音色样本 JOIN",
    load: () => VOICE_SPEC,
  },
  {
    kind: "spec",
    id: "consistency-spec",
    title: "一致性规范",
    summary: "命名主键 JOIN、每段重申人物锁定、素材写回机制",
    load: () => CONSISTENCY_SPEC,
  },
]

/* ---------------- Skill 导出 ---------------- */

const presets: WorkflowPreset[] = [
  {
    id: "comic_prep",
    name: "前置素材(三视图+音色样本+场景底图)",
    description:
      "一键为每个角色生成三视图定妆照与音色样本、为每个场景生成底图。参数:roles=[{index:角色下标,voiceId:音色注册表规范ID}],scenes=[{index:场景下标}]。跑完提醒用户保存到素材库并写回内容库。",
    paramsSchema: prepParams,
    build: buildPrepGraph,
  },
  {
    id: "comic_episode",
    name: "整集生产(每分镜组一次参考生视频)",
    description:
      "一键生产整章:每个分镜组一条支线(导演转写时间线提示词 → 按名字 JOIN 参考图/音色样本 → 参考生视频)。参数:chapterIndex=章节下标,groupCount=该章分镜组数。前提:角色.参考图/音色样本、场景.参考图 已写回。",
    paramsSchema: episodeParams,
    build: buildEpisodeGraph,
  },
]

export const comicDramaSkill: AgentSkill = {
  id: "comic_drama",
  name: "漫剧 / 连续剧",
  whenToUse: "用户想做漫剧、动画连续剧、玄幻/都市等剧情类短视频、带角色和分镜的叙事内容",
  overview: OVERVIEW,
  resources,
  contentTemplateId: "comic_drama",
  presets,
}
