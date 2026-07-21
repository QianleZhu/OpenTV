// 微电影技能包 = 「微电影」TYPE 的智能侧(设计时大脑):
//   L2 概览(创作 vs 生产分离的领域剧本)+ L3 规范(按需披露)+ 哑生产蓝图预设 film_production。
// 与内容模板 film(微电影 schema)耦合成一个 TYPE:schema 定字段,蓝图消费字段,二者同改。
// v1 蓝图是零-agent 哑生产线:直接消费内容库每组的定稿「视频提示词」,不在生产图里放 agent。

import { z } from "zod"
import type { WorkflowGraph, GraphNode, GraphEdge } from "@/lib/workflow/graph"
import type { AgentSkill, SkillResource, WorkflowPreset } from "./types"

/* ---------------- L2 概览 ---------------- */

const OVERVIEW = `## 微电影技能包(领域概览)

你在为「微电影 / 视听短片」工作——用一组分镜组(每组 = 一次参考图生视频调用)讲一个有张力、
卡音乐弧线的短片,靠镜头语言与情绪打动人。

**分镜组(核心概念,务必吃透)**:一个分镜组 = 一次参考图生视频调用(单次 4-15s)。组内的多次切镜靠
**同一次调用内的时间线提示词**(逐段时间码)实现,**不是**把每个镜头拆成独立调用、也**不是跨组剪辑**
(跨组拼接只发生在最后的合成节点)。所以「拆几个分镜组」= 拆几次生成调用——按音乐弧线与单次 4-15s 上限来分。

**创作(设计时)vs 生产(运行时)分离——你是设计时大脑**:
- 你为每个【角色实体】汇一条【定稿定妆图提示词】(keyframePrompt:造型+材质+关键特征+光影质感+镜头)写进内容库供人审。
- 分镜组你**只写结构化字段**:逐镜 shots[](景别/构图/运镜/画面/同期声)+ 组间 continuity + 每组 durationSec;
  外加全片共享的 styleCore/visualBase/colorGrade/cameraRules/negativePrompt/scene。**绝不要手写 videoPrompt**——
  它由生产线的 compile_film_prompt 节点自动把上述字段编译成一条 Seedance 提示词(所以这些字段个个都被用上)。
- 生产工作流是哑执行器,**零 agent 节点**。你绝不在生产图里放 agent。

**内容载体**:微电影 内容模板(字段 key 英文,值填中文)——title / logline / characters[](name·
refTag·form·keyframePrompt·motion·sound)/ scene / soundPolicy / styleCore·visualBase·colorGrade·
cameraRules / negativePrompt / shotGroups[](section·music·durationSec·continuity·shots[]
(timecode·shotSize·composition·cameraMove·action·sound))。videoPrompt 不填(自动编译);媒体字段(video/finalVideo)留 null。

**开工前先确认**:题材/风格、视觉基调(机身+镜头+调色)、角色实体与参考图、分镜组数与音乐弧线、
声音策略。简短问一轮给默认建议,再动手——设定没立住就别拆分镜。

**动手前先取手艺规范**:镜头设计 / 布光调色 / 剪辑连贯 / 生图质感等具体手艺,**都在技巧库**——
先看系统提示的「已启用的技巧库」清单的「何时用」,命中就用 read_skill 按 id 取全文,严格照做,别凭记忆臆造。
本技能包内置的 read_skill_resource 只留一份「微电影结构规范」(内容合同:schema / 分镜组 / 定稿提示词 / 一致性)。

**搭图 = 两条线协同,顺序不能乱**(都用 instantiate_workflow_preset,参数由内容自动推导):
① 定妆生图线 film_keyframe:逐个角色消费 keyframePrompt → 生图 → 预览。跑完人审:在运行结果里挑
   满意的图「保存到素材库」(必需的人审闸,过了才进下一步)。
② 视频生产线 film_production:把上一步存进素材库的定妆图绑定到各 asset_image 节点 →
   compile_film_prompt(自动把结构化字段编译成定稿提示词+时长)→参考图生视频→拼接合成。运行前务必
   绑好定妆图,否则参考图生视频缺参考图会报错。
别把生图和生视频塞进一张图——定妆图先人审再进生产,是硬闸(创作 vs 生产分离)。

**人工闸**:触发任何运行(run_workflow)前必须先说明将发生什么、大约花费并获得明确同意——
运行消耗真实费用。内容/画布搭好后提示用户去确认微调即可,不要停下来等确认。`

/* ---------------- L3 规范正文 ---------------- */

const STRUCTURE_SPEC = `# 微电影结构规范(分镜组 + 定稿提示词)

## 内容结构(微电影模板;字段 key 英文,工作流路径直接用)
title(片名)/ logline(一句话故事)/ characters[](角色实体:name·refTag·form·keyframePrompt·motion·sound)/
scene(场景)/ soundPolicy(声音总则)/ styleCore·visualBase·colorGrade·cameraRules(氛围与画质)/
negativePrompt(负面词)/ shotGroups[](分镜组:section·music·durationSec·continuity·
  shots[](分镜:timecode·shotSize·composition·cameraMove·action·sound))。
注意:**没有 videoPrompt 字段**——它由生产线自动编译,你只填上面的结构化字段。

## 两条生产线(顺序:先定妆生图、后视频生产)
① film_keyframe(定妆生图线):逐角色消费 keyframePrompt → 生图 → 预览 → 人审挑图存素材库。
② film_production(视频生产线):绑定定妆图 → 逐组参考图生视频 → 合成。定妆图必须先人审通过再进 ②。

## 定稿「定妆图提示词」怎么汇成(keyframePrompt,设计时你来做)
一条 = 【主体造型:材质/结构/关键辨识特征(离 IP 足够远)】+【全片共享的视觉基调/调色(与 visualBase·colorGrade 一致)】
+【光影质感:主光/轮廓光/环境反射/次表面等具体物理事实,忌塑料感/游戏CG】+【镜头:真实机身+镜头焦段】+【负面】。
按技巧库的「生图/画面质感」规范写(read_skill 取全文),别堆「电影级/超写实/8K」这类空词。

## 分镜组 = 一次参考图生视频调用(4-15s)
每组内用「分镜」逐段写(时间码 mm:ss-mm:ss + 景别/构图/运镜/画面/同期声),相邻分镜首尾相接;
组内多切靠一次调用内的时间线提示词实现(不是跨组剪辑,跨组剪辑在合成节点)。

## 视频提示词 = 自动编译(你不手写,只写结构化字段)
生产线的 compile_film_prompt 会把每组编译成:【共享头:visualBase+styleCore+colorGrade+cameraRules+角色(名字·参考图)+scene】
+【时间线:该组 shots[] 逐镜(时间码+画面+景别/构图/运镜+同期声)】+【衔接:continuity】+【声音:soundPolicy】+【负面:negativePrompt】。
所以你的活是**把这些结构化字段写好写准**(尤其 shots[] 与共享风格),编译由机器做,不会漏、不会漂移。
参考图引用写在各角色的 refTag 里(该角色对应哪张定妆图):Seedance 写 @图片N,Kling O3 写 <<<image_N>>>
(按所选生视频模型)。它编译进共享头「铁锚号(参考@图片1)」**原样发给模型**——节点不做运行时拼接,你在节点看到的就是发出的。

## 一致性三锁
① 参考图(定妆图)全组必带 → 主体一致;② 共享头(机身+调色)每组内联 → 跨镜不色差;③ 衔接 → 动作/方向/能量承接。

## 版权
造型要离具体 IP 足够远(Seedance 按「视觉像不像」判版权,原创名不够)——写特征、不写 IP 名。`

/* ---------------- L3 资源清单(只留 TYPE 专属结构规范;镜头/布光/剪辑/生图等手艺在技巧库) ---------------- */

const resources: SkillResource[] = [
  {
    kind: "spec",
    id: "structure-spec",
    title: "微电影结构规范",
    summary: "内容结构 + 分镜组=一次调用 + 定稿视频提示词怎么汇成 + 一致性三锁 + 版权",
    load: () => STRUCTURE_SPEC,
  },
]

/* ---------------- 蓝图预设 film_production:零-agent 哑生产线 ---------------- */
// 取整份内容一次(共享风格 + 全部分镜组),逐组用 compile_film_prompt 把结构化字段**自动编译**成
// 一条定稿 Seedance 提示词 + 时长,以定妆图(asset_image,需用户绑定)为参考逐组参考图生视频 →
// 拼接合成成片。生产图里零 agent 节点。videoPrompt 不再手填——它是编译产物,故图里没有 extract。
// 参数由内容自动推导:分镜组数 + 角色实体(→ 参考图槽,标签=名字,运行前绑定定妆图)。

/// 整份内容的输出结构(content_input.outputSchema,selectorPath 留空=整对象):编译节点据此取字段
const ROOT_OUT = [
  { key: "styleCore", type: "string", description: "风格核心" },
  { key: "visualBase", type: "string", description: "视觉基调" },
  { key: "colorGrade", type: "string", description: "色彩影调" },
  { key: "cameraRules", type: "string", description: "运镜通则" },
  { key: "scene", type: "string", description: "场景" },
  { key: "soundPolicy", type: "string", description: "声音总则" },
  { key: "negativePrompt", type: "string", description: "负面词" },
  { key: "characters", type: "array", description: "角色实体(name·refTag…)" },
  { key: "shotGroups", type: "array", description: "分镜组(shots[]·continuity·durationSec…)" },
]

const filmParams = z.object({
  /// 生产前 N 个分镜组(每组一条支线);聚合上限 9
  groupCount: z.number().int().min(1).max(9).default(1),
  /// 角色实体名(每个 → 一个 asset_image 参考图槽,标签=名字;运行前绑定定妆图)
  entities: z.array(z.string().min(1)).min(1).max(9).default(["主角"]),
  /// 参考图生视频模型:seedance-ref(默认)或 kling-o3-ref。时长约束(4-15 / 3-15)由节点按模型钳制;
  /// 参考图引用语法写在各角色 refTag 里(@图片N / <<<image_N>>>),编译进提示词原样下发。
  videoModel: z.enum(["seedance-ref", "kling-o3-ref"]).default("seedance-ref"),
  /// 背景音乐 URL(留空则合成时无 BGM,可后续在 compose 节点填)
  bgmUrl: z.string().default(""),
})

function buildFilmGraph(contentId: string, raw: unknown): WorkflowGraph {
  const params = filmParams.parse(raw)
  const nodes: GraphNode[] = []
  const edges: GraphEdge[] = []

  // 整份内容只取一次(共享风格 + 全部分镜组);各组的编译节点都从它取数
  nodes.push({ id: "src", type: "content_input", position: { x: 0, y: 0 }, config: { contentObjectId: contentId, selectorPath: "", iterate: false, outputSchema: ROOT_OUT } })

  // 参考图(定妆图):每个实体一个 asset_image(assetId 待用户绑定,label=名字)→ 收成 image[]
  nodes.push({ id: "ref_agg", type: "aggregate_image", position: { x: 720, y: 0 }, config: {} })
  params.entities.forEach((label, i) => {
    const id = `ref_${i + 1}`
    nodes.push({ id, type: "asset_image", position: { x: 0, y: 220 + i * 160 }, config: { assetId: "", label } })
    edges.push({ id: `ref_e${i + 1}`, source: id, sourcePort: "image", target: "ref_agg", targetPort: `image${i + 1}` })
  })

  // 各分镜组:compile_film_prompt(整份内容 → 定稿提示词 + 时长)→ 参考图生视频 → 预览 + 聚合
  nodes.push({ id: "agg_v", type: "aggregate_video", position: { x: 1800, y: 0 }, config: {} })
  for (let k = 0; k < params.groupCount; k++) {
    const p = `g${k + 1}`
    const y = 320 + k * 420
    nodes.push(
      { id: `${p}_c`, type: "compile_film_prompt", position: { x: 360, y }, config: { groupIndex: k } },
      { id: `${p}_video`, type: "generate_video_reference", position: { x: 1080, y }, config: { model: params.videoModel, resolution: "1080p", aspectRatio: "16:9", generateAudio: true, duration: 8, timeout: 900 } },
      { id: `${p}_pv`, type: "preview_video", position: { x: 1440, y }, config: {} },
    )
    edges.push(
      { id: `${p}_e1`, source: "src", sourcePort: "output", target: `${p}_c`, targetPort: "content" },
      { id: `${p}_e2`, source: `${p}_c`, sourcePort: "prompt", target: `${p}_video`, targetPort: "prompt" },
      { id: `${p}_e3`, source: `${p}_c`, sourcePort: "duration", target: `${p}_video`, targetPort: "duration" },
      { id: `${p}_e4`, source: "ref_agg", sourcePort: "images", target: `${p}_video`, targetPort: "images" },
      { id: `${p}_e5`, source: `${p}_video`, sourcePort: "video", target: `${p}_pv`, targetPort: "video" },
      { id: `${p}_e6`, source: `${p}_video`, sourcePort: "video", target: "agg_v", targetPort: `video${k + 1}` },
    )
  }

  // 合成:聚合视频 + BGM → compose → 预览(纯 SFX 片不接字幕/配音)
  nodes.push(
    { id: "compose", type: "compose", position: { x: 2160, y: 0 }, config: { bgmUrl: params.bgmUrl, fps: 30, width: 1920, height: 1080 } },
    { id: "final_pv", type: "preview_video", position: { x: 2520, y: 0 }, config: {} },
  )
  edges.push(
    { id: "cmp_e1", source: "agg_v", sourcePort: "videos", target: "compose", targetPort: "videos" },
    { id: "cmp_e2", source: "compose", sourcePort: "video", target: "final_pv", targetPort: "video" },
  )

  return { nodes, edges }
}

/* ---------------- 蓝图预设 film_keyframe:定妆生图线(先跑,产出定妆图给人审)---------------- */
// 逐个角色消费内容库定稿的「定妆图提示词」(characters[].keyframePrompt)→ 生图 → 预览。
// 跑完人审:在运行结果里挑满意的图「保存到素材库」(source=promoted),再供视频生产线 asset_image 绑定。
// 与生产线拆成两张图是硬闸:定妆图必须先人审通过,才进后续生产(创作 vs 生产分离)。

/// 角色切片的输出结构(content_input.outputSchema):定妆线下游取 keyframePrompt 生图
const CHAR_OUT = [
  { key: "name", type: "string", description: "角色名" },
  { key: "refTag", type: "string", description: "参考图引用(@图片N / Kling <<<image_N>>>)" },
  { key: "form", type: "string", description: "形态细节" },
  { key: "keyframePrompt", type: "string", description: "定稿定妆图提示词(生图直接消费)" },
]

const keyframeParams = z.object({
  /// 生图的前 N 个角色实体(每个 → 一条独立生图支线);上限 9
  characterCount: z.number().int().min(1).max(9).default(1),
  /// 画幅:定妆图多为主体居中,默认方图;可改横/竖
  size: z.enum(["1:1", "16:9", "9:16"]).default("1:1"),
  /// gpt-image-2 质量档位
  quality: z.enum(["low", "medium", "high"]).default("high"),
})

function buildKeyframeGraph(contentId: string, raw: unknown): WorkflowGraph {
  const params = keyframeParams.parse(raw)
  const nodes: GraphNode[] = []
  const edges: GraphEdge[] = []

  // 每个角色一条独立支线:content_input(第 i 个角色)→ extract(定妆图提示词)→ 生图 → 预览
  for (let i = 0; i < params.characterCount; i++) {
    const p = `c${i + 1}`
    const y = i * 320
    nodes.push(
      { id: `${p}_src`, type: "content_input", position: { x: 0, y }, config: { contentObjectId: contentId, selectorPath: `characters.${i}`, iterate: false, outputSchema: CHAR_OUT } },
      { id: `${p}_prompt`, type: "extract", position: { x: 360, y }, config: { path: "keyframePrompt" } },
      { id: `${p}_img`, type: "generate_image", position: { x: 720, y }, config: { model: "gpt-image-2", size: params.size, quality: params.quality, timeout: 300 } },
      { id: `${p}_pv`, type: "preview_image", position: { x: 1080, y }, config: {} },
    )
    edges.push(
      { id: `${p}_e1`, source: `${p}_src`, sourcePort: "output", target: `${p}_prompt`, targetPort: "data" },
      { id: `${p}_e2`, source: `${p}_prompt`, sourcePort: "text", target: `${p}_img`, targetPort: "prompt" },
      { id: `${p}_e3`, source: `${p}_img`, sourcePort: "image", target: `${p}_pv`, targetPort: "image" },
    )
  }

  return { nodes, edges }
}

const presets: WorkflowPreset[] = [
  {
    id: "film_keyframe",
    name: "微电影 · 定妆生图线(逐角色生图 + 预览)",
    description:
      "第一步(先跑这条):逐个角色消费内容库定稿的『定妆图提示词』(keyframePrompt)生图并预览。跑完在运行结果里挑满意的图『保存到素材库』(必需人审闸),再供视频生产线 asset_image 绑定。参数由内容自动推导(角色数)。",
    paramsSchema: keyframeParams,
    build: buildKeyframeGraph,
    /// 页面一键建:角色数从内容 characters[] 自动推导(封顶 9)
    deriveParams(contentData) {
      const d = contentData as { characters?: unknown[] } | null
      const count = Array.isArray(d?.characters) ? d!.characters.length : 0
      return { characterCount: Math.min(Math.max(count, 1), 9), size: "1:1", quality: "high" }
    },
  },
  {
    id: "film_production",
    name: "微电影 · 哑生产线(参考图生视频 + 合成)",
    description:
      "零 agent 哑生产线:逐组用 compile_film_prompt 把内容(共享风格 + 该组分镜/衔接/声音/负面)**自动编译**成定稿提示词 + 时长,以定妆图(asset_image 节点需绑定资产)为参考逐组参考图生视频,拼接合成成片。参数由内容自动推导(分镜组数、角色实体→参考图槽)。生视频模型默认 Seedance 2.0;要用 Kling O3 传 videoModel:\"kling-o3-ref\"(时长 4-15/3-15 由节点按模型钳制;参考图引用写在各角色 refTag 里,按模型写 @图片N / <<<image_N>>>)。⚠️ 运行前先在各 asset_image 节点绑定定妆图资产;BGM 可在 compose 节点填 URL。",
    paramsSchema: filmParams,
    build: buildFilmGraph,
    /// 页面「选蓝图 + 选内容」一键建:分镜组数 + 角色实体名从内容自动推导(封顶 9)
    deriveParams(contentData) {
      const d = contentData as { shotGroups?: unknown[]; characters?: { name?: unknown }[] } | null
      const groups = Array.isArray(d?.shotGroups) ? d!.shotGroups.length : 0
      const names = Array.isArray(d?.characters)
        ? d!.characters
            .map((e) => (e && typeof e.name === "string" && e.name.trim() ? e.name.trim() : null))
            .filter((n): n is string => n !== null)
        : []
      return {
        groupCount: Math.min(Math.max(groups, 1), 9),
        entities: names.length > 0 ? names.slice(0, 9) : ["主角"],
        videoModel: "seedance-ref",
        bgmUrl: "",
      }
    },
  },
]

/* ---------------- Skill 导出 ---------------- */

export const filmSkill: AgentSkill = {
  id: "film",
  name: "微电影",
  whenToUse:
    "用户想做微电影、视听短片、卡音乐的分镜组短片(机甲/怪兽/动作/奇观等),强调分镜组结构、组间承接与跨镜一致性",
  overview: OVERVIEW,
  resources,
  contentTemplateId: "film",
  presets,
}
