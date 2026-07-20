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

**创作(设计时)vs 生产(运行时)分离——你是设计时大脑**:
- 你把每个分镜组的逐镜脚本(分镜[])+ 组间承接(衔接)+ 全片共享的基础设定/氛围画质,
  汇成每组一条【定稿视频提示词】写进内容库,供人审。
- 生产工作流是哑执行器:直接消费「视频提示词」,**零 agent 节点**。你绝不在生产图里放 agent。

**内容载体**:微电影 内容模板——片名 / 一句话故事 / 基础设定(角色实体[名字·参考图标签·形态·
运动·声音]、场景、声音总则) / 氛围与画质(风格核心·视觉基调·色彩与影调·运镜通则) / 负面提示词 /
分镜组[](段落·音乐·时长秒·参考图·衔接·分镜[](时间码·景别·构图·运镜手法·画面内容·同期声)·视频提示词)。
带写回标记的媒体字段(视频/成片)创作时留 null。

**开工前先确认**:题材/风格、视觉基调(机身+镜头+调色)、角色实体与参考图、分镜组数与音乐弧线、
声音策略。简短问一轮给默认建议,再动手——设定没立住就别拆分镜。

**动手前先取规范**:写分镜提示词、定光影调色声音、保跨组承接与一致性等有手艺标准的步骤,
先用 read_skill_resource 取对应规范(见系统提示的规范清单),严格照它执行,别凭记忆臆造。
(用户在技巧库里为本 Agent 启用的额外 skills,用 read_skill 先看元数据再取全文。)

**搭图**:首选蓝图预设 film_production(定妆图为参考的哑生产线:content_input→extract(视频提示词/
时长)→参考图生视频→拼接合成),参数由内容自动推导。定妆图先在「定妆」步生成→人审→存资产,
再到该图 asset_image 节点绑定;运行前务必绑好,否则参考图生视频缺参考图会报错。

**人工闸**:触发任何运行(run_workflow)前必须先说明将发生什么、大约花费并获得明确同意——
运行消耗真实费用。内容/画布搭好后提示用户去确认微调即可,不要停下来等确认。`

/* ---------------- L3 规范正文 ---------------- */

const STRUCTURE_SPEC = `# 微电影结构规范(分镜组 + 定稿提示词)

## 内容结构(微电影模板)
片名 / 一句话故事 / 基础设定(角色实体[名字·参考图标签·形态·运动·声音]、场景、声音总则) /
氛围与画质(风格核心·视觉基调[机身+镜头+帧率]·色彩与影调·运镜通则) / 负面提示词 /
分镜组[](段落·音乐·时长秒·参考图·衔接·分镜[](时间码·景别·构图·运镜手法·画面内容·同期声)·视频提示词)。

## 分镜组 = 一次参考图生视频调用(4-15s)
每组内用「分镜」逐段写(时间码 mm:ss-mm:ss + 景别/构图/运镜/画面/同期声),相邻分镜首尾相接;
组内多切靠一次调用内的时间线提示词实现(不是跨组剪辑,跨组剪辑在合成节点)。

## 定稿「视频提示词」怎么汇成(设计时你来做,人审后生产直接消费)
一条 = 【共享头:氛围与画质 + 基础设定里本组用到的实体】+【本组分镜时间线(逐段:画面+运镜+景别+光影+同期声)】
+【衔接:承接上一组结尾状态/交棒下一组/固定左右站位/能量弧线】+【负面】。
用 @图片N 引用参考图(生产按 asset 上传顺序自动生成「名字=@图片N」映射行)。

## 一致性三锁
① 参考图(定妆图)全组必带 → 主体一致;② 共享头(机身+调色)每组内联 → 跨镜不色差;③ 衔接 → 动作/方向/能量承接。

## 版权
造型要离具体 IP 足够远(Seedance 按「视觉像不像」判版权,原创名不够)——写特征、不写 IP 名。`

const SHOT_DESIGN_SPEC = `# 镜头设计规范(微电影)

- 景别服务情绪:大远景交代尺度/孤独、中景演动作、特写给情绪与机械/生物细节;按戏切换。
- 运镜有动机:推(靠近情绪)、拉(揭示环境)、跟(伴随动作)、环绕(对峙张力)、升格(卖冲击);别为炫技乱动。
- 轴线(180°)与左右站位:全片固定谁在画左/画右,出入画方向押韵,硬切也连贯。
- 每个分镜标「时间码 + 景别 + 运镜手法」,画面内容写清主体动作、光影、环境与氛围。
- 呼吸感:手持全程保持极其轻微、如呼吸般的镜头浮动,避免僵死 CG 感。`

const LIGHTING_SPEC = `# 光影规范(微电影)

- 单一硬向主光 + 光比(4:1 戏剧 / 8:1 noir)——平光是塑料感头号元凶,一定给方向与光比。
- rim/kicker 逆光把主体从暗背景剥离成 3D(深色底尤其关键)。
- 动机光:光要有来源(反应堆/探照灯/闪电/霓虹/生物荧光),画面才可信。
- 影调即情绪:低调暗部为主=压抑/悬疑,高调=希望;与「视觉基调」统一。`

const COLOR_SPEC = `# 调色 / 色彩规范(微电影)

- 定一套色彩基调(青橙 / 冷调去饱和 / bleach-bypass…),贯穿全片,写进每组共享头保跨镜一致。
- split-toning 精确写:阴影→X、高光→Y(如 阴影青、高光琥珀),比单写色名准。
- 影调曲线:统一黑位/高光/对比,让不同分镜像「同一部片」。
- 材质靠物理:金属=各向异性拉丝+映真实环境(非白斑),湿/半透=次表面散射+菲涅尔;禁塑料死白。`

const SOUND_SPEC = `# 声音设计规范(微电影)

- 分层:同期特效音(空间真实感)+ 可选配音 + BGM(托情绪);合成节点做三层混音。
- 参考图生视频开 generateAudio 拿同期特效音,提示词里明确「仅同期特效音、禁 BGM/配乐」——
  BGM 在合成节点统一叠加(可卡点对齐音乐 drop)。
- 配乐随情绪曲线:铺垫克制、驱动渐强、高潮释放、收束留余韵;适时静默比满配乐更有力。`

/* ---------------- L3 资源清单 ---------------- */

const resources: SkillResource[] = [
  {
    kind: "spec",
    id: "structure-spec",
    title: "微电影结构规范",
    summary: "内容结构 + 分镜组=一次调用 + 定稿视频提示词怎么汇成 + 一致性三锁 + 版权",
    load: () => STRUCTURE_SPEC,
  },
  {
    kind: "spec",
    id: "shot-design-spec",
    title: "镜头设计规范",
    summary: "景别/运镜动机、180°轴线与左右站位、时间码标注、呼吸感",
    load: () => SHOT_DESIGN_SPEC,
  },
  {
    kind: "spec",
    id: "lighting-spec",
    title: "光影规范",
    summary: "单向硬光+光比、rim剥离、动机光、影调即情绪(反塑料)",
    load: () => LIGHTING_SPEC,
  },
  {
    kind: "spec",
    id: "color-spec",
    title: "调色 / 色彩规范",
    summary: "统一色彩基调、split-toning、影调曲线、材质物理(反塑料)",
    load: () => COLOR_SPEC,
  },
  {
    kind: "spec",
    id: "sound-spec",
    title: "声音设计规范",
    summary: "同期声/配音/BGM 三层、Seedance 同期声+禁BGM、配乐随情绪曲线",
    load: () => SOUND_SPEC,
  },
]

/* ---------------- 蓝图预设 film_production:零-agent 哑生产线 ---------------- */
// 消费内容库每个分镜组的定稿「视频提示词」+ 时长,以定妆图(asset_image,需用户绑定)为参考,
// 逐组参考图生视频 → 拼接合成成片。生产图里零 agent 节点(提示词已在内容库定稿并人审)。
// 参数由内容自动推导:分镜组数 + 角色实体(→ 参考图槽,标签=名字,生产据此生成 @图片N 映射)。

/// 分镜组切片的输出结构(content_input.outputSchema):决定下游能取哪些字段
const GROUP_OUT = [
  { key: "段落", type: "string", description: "段落名" },
  { key: "音乐", type: "string", description: "音乐段落" },
  { key: "时长秒", type: "number", description: "本组时长(4-15)" },
  { key: "参考图", type: "string", description: "本组用到的 @图片N" },
  { key: "衔接", type: "string", description: "组间承接" },
  { key: "视频提示词", type: "string", description: "定稿 Seedance 提示词(生产直接消费)" },
]

const filmParams = z.object({
  /// 生产前 N 个分镜组(每组一条支线);聚合上限 9
  groupCount: z.number().int().min(1).max(9).default(1),
  /// 角色实体名(每个 → 一个 asset_image 参考图槽,标签=名字;运行前绑定定妆图)
  entities: z.array(z.string().min(1)).min(1).max(9).default(["主角"]),
  /// 背景音乐 URL(留空则合成时无 BGM,可后续在 compose 节点填)
  bgmUrl: z.string().default(""),
})

function buildFilmGraph(contentId: string, raw: unknown): WorkflowGraph {
  const params = filmParams.parse(raw)
  const nodes: GraphNode[] = []
  const edges: GraphEdge[] = []

  // 参考图(定妆图):每个实体一个 asset_image(assetId 待用户绑定,label=名字)→ 收成 image[]
  nodes.push({ id: "ref_agg", type: "aggregate_image", position: { x: 720, y: 0 }, config: {} })
  params.entities.forEach((label, i) => {
    const id = `ref_${i + 1}`
    nodes.push({ id, type: "asset_image", position: { x: 0, y: i * 160 }, config: { assetId: "", label } })
    edges.push({ id: `ref_e${i + 1}`, source: id, sourcePort: "image", target: "ref_agg", targetPort: `image${i + 1}` })
  })

  // 各分镜组:content_input → extract(视频提示词/时长)→ 参考图生视频 → 预览 + 聚合
  nodes.push({ id: "agg_v", type: "aggregate_video", position: { x: 1800, y: 0 }, config: {} })
  for (let k = 0; k < params.groupCount; k++) {
    const p = `g${k + 1}`
    const y = 320 + k * 420
    nodes.push(
      { id: `${p}_src`, type: "content_input", position: { x: 0, y }, config: { contentObjectId: contentId, selectorPath: `分镜组.${k}`, iterate: false, outputSchema: GROUP_OUT } },
      { id: `${p}_prompt`, type: "extract", position: { x: 360, y }, config: { path: "视频提示词" } },
      { id: `${p}_dur`, type: "extract", position: { x: 360, y: y + 150 }, config: { path: "时长秒" } },
      { id: `${p}_video`, type: "generate_video_reference", position: { x: 1080, y }, config: { model: "seedance-ref", resolution: "1080p", aspectRatio: "16:9", generateAudio: true, duration: 8, timeout: 900 } },
      { id: `${p}_pv`, type: "preview_video", position: { x: 1440, y }, config: {} },
    )
    edges.push(
      { id: `${p}_e1`, source: `${p}_src`, sourcePort: "output", target: `${p}_prompt`, targetPort: "data" },
      { id: `${p}_e2`, source: `${p}_src`, sourcePort: "output", target: `${p}_dur`, targetPort: "data" },
      { id: `${p}_e3`, source: `${p}_prompt`, sourcePort: "text", target: `${p}_video`, targetPort: "prompt" },
      { id: `${p}_e4`, source: `${p}_dur`, sourcePort: "text", target: `${p}_video`, targetPort: "duration" },
      { id: `${p}_e5`, source: "ref_agg", sourcePort: "images", target: `${p}_video`, targetPort: "images" },
      { id: `${p}_e6`, source: `${p}_video`, sourcePort: "video", target: `${p}_pv`, targetPort: "video" },
      { id: `${p}_e7`, source: `${p}_video`, sourcePort: "video", target: "agg_v", targetPort: `video${k + 1}` },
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

const presets: WorkflowPreset[] = [
  {
    id: "film_production",
    name: "微电影 · 哑生产线(参考图生视频 + 合成)",
    description:
      "零 agent 哑生产线:消费内容库每个分镜组的定稿「视频提示词」+ 时长,以定妆图(asset_image 节点需绑定资产)为参考逐组参考图生视频,拼接合成成片。参数由内容自动推导(分镜组数、角色实体→参考图槽)。⚠️ 运行前先在各 asset_image 节点绑定定妆图资产;BGM 可在 compose 节点填 URL。",
    paramsSchema: filmParams,
    build: buildFilmGraph,
    /// 页面「选蓝图 + 选内容」一键建:分镜组数 + 角色实体名从内容自动推导(封顶 9)
    deriveParams(contentData) {
      const d = contentData as { 分镜组?: unknown[]; 角色实体?: { 名字?: unknown }[] } | null
      const groups = Array.isArray(d?.分镜组) ? d!.分镜组.length : 0
      const names = Array.isArray(d?.角色实体)
        ? d!.角色实体
            .map((e) => (e && typeof e.名字 === "string" && e.名字.trim() ? e.名字.trim() : null))
            .filter((n): n is string => n !== null)
        : []
      return {
        groupCount: Math.min(Math.max(groups, 1), 9),
        entities: names.length > 0 ? names.slice(0, 9) : ["主角"],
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
