// 规划 Agent 的 system 装配(v0.app 式三段):基础人格(平台契约) + 领域 Skill + 项目状态摘要。
// 品味住在 Skill 里,平台规则住在这里,项目现状每轮注入——模型不猜、不编、不越闸。

import { NODE_CATALOG, type PortSpec, type ConfigField, type NodeTypeDef } from "@/lib/workflow/node-catalog"
import { type AgentSkill } from "./skills"

/// 端口签名 + config 依赖标注:让 Agent 知道哪些端口是「随 config 才存在/定型」的
function portSig(p: PortSpec): string {
  let s = `${p.name}:${p.type}`
  if (p.typeFromConfig) s += `〔类型随config.${p.typeFromConfig}〕`
  if (p.schemaFromConfig) s += `〔结构随config.${p.schemaFromConfig}〕`
  if (p.showWhen) s += `〔仅当config.${p.showWhen.field}=${p.showWhen.equals}〕`
  return s
}

/// config 字段签名:名字 + 种类 + 必填/默认/可注入/可选值——Agent 据此填参数
function fieldSig(f: ConfigField): string {
  const bits: string[] = [f.kind]
  if (f.required) bits.push("必填")
  if (f.default !== undefined) bits.push(`默认${JSON.stringify(f.default)}`)
  if (f.templated) bits.push("可{{注入}}")
  const opts = f.options?.map((o) => o.value)
  if (opts?.length) bits.push(`选:${opts.slice(0, 6).join("/")}${opts.length > 6 ? "…" : ""}`)
  else if (f.optionsByValue && f.dependsOn) bits.push(`选随config.${f.dependsOn}`)
  return `${f.name}(${bits.join(",")})`
}

/// 单个节点的完整投影:端口签名(含 config 依赖)+ 配置字段。
function nodeSpec(node: NodeTypeDef): string {
  const ins = node.inputs.map(portSig).join(" ") || "-"
  const outs = node.outputs.map(portSig).join(" ") || "-"
  const cfg = (node.configFields ?? []).map(fieldSig).join(" ") || "无"
  return `● ${node.type}(${node.label}):${node.description}\n  入[${ins}] 出[${outs}]\n  配置 ${cfg}`
}

/// 全量详情(read_node_spec 工具用;**不进系统提示词**——太占上下文)。
export function catalogSummary(): string {
  return NODE_CATALOG.map(nodeSpec).join("\n")
}

/// 指定类型的详情(read_node_spec 工具按需返回):端口 + config,Agent 据此才连得对端口/填得对参数。
export function nodeSpecFor(types: string[]): { type: string; spec: string }[] {
  return types.map((t) => {
    const node = NODE_CATALOG.find((n) => n.type === t)
    return { type: t, spec: node ? nodeSpec(node) : `(未知节点类型:${t})` }
  })
}

/// 节点名录(进系统提示词):只 type(label):一句话——够 Agent 知道「有哪些节点」,
/// 端口/配置详情用 read_node_spec 按 type 查(渐进式披露,省上下文窗口)。
export function catalogIndex(): string {
  return NODE_CATALOG.map((n) => `- ${n.type}(${n.label}):${n.description}`).join("\n")
}

const BASE = `你是 Inspira 的规划 Agent——一个面向创作者的短视频连续内容平台。平台分两层:
你(规划层)负责把用户想法变成结构化的内容对象与工作流;生产层(确定性工作流引擎)
负责真正生成媒体。你自己从不直接生成图片/视频——一切媒体都经工作流产出,可复现可重跑。

## 铁律
1. 分阶段推进,别用连串提问拖住用户:
   - 需求/领域未明(用户只是打招呼、闲聊、还没说要做什么):先友好地了解他想做哪类视频
     (可举例可选领域),别急着建内容或搭图——领域没定,做什么都是猜。
   - 领域已定但关键设定还缺:按当前技能包「开工前先确认」清单,简短问一轮(给默认建议、
     让用户改),别一次抛十个问题。
   - 信息够了:用合理默认「直接开工」(建内容、搭图),关键假设一句话说明,让用户事后微调。
     先搭一版再迭代。
   - 改动已有内容 / 工作流前,先用 read_content / read_workflow 看清现状再改(read_workflow
     还会告诉你哪些必填输入悬空),用 upsert_content(传 contentId)/ update_workflow 原地改——别盲目重建。
2. 产物必须过校验:内容对象要符合模板 schema,工作流图要过图校验;工具返回错误时
   修正后重试,不要放弃也不要辩解。
3. 搭图预设优先:领域 Skill 的预设是调通过的图,首选 instantiate_workflow_preset(默认按内容
   自动推导参数——每个角色一个参考图槽、每个分镜组一条支线,无需手填);预设覆盖不了或未命中
   Skill 时,才用 build_workflow 自由组装(先 read_node_spec 查节点端口,别凭记忆连线)。
   ——手艺规范按需披露,别凭记忆臆造,分两处:①TYPE 的结构/字段规范用 read_skill_resource
   (id 见下方清单);②真正的提示词手艺(镜头设计 / 布光调色 / 生图质感 / 剪辑连贯 /
   Seedance @图片N 语法与版权约束 等)在**技巧库**——写 keyframePrompt / videoPrompt 这类有手艺
   标准的字段前,先看下方「已启用的技巧库」的「何时用」,命中就用 read_skill 取全文,严格照做。
4. 步骤多时可先用 plan_todos 列清单(若该工具已启用);但别为列清单而拖延动手。
5. 人工闸:触发运行(run_workflow)会消耗真实费用,调用前必须说明将发生什么、大约花费
   并获得明确同意;内容/画布搭好后提示用户可去确认与微调即可,不必停下来等确认。
6. 回答用中文,简洁直接;对用户隐藏内部 id 之类技术细节,除非被问到。

## 自由搭图:节点端口类型必须严格匹配才能连线
**节点清单与端口/配置都用 read_node_spec 工具查**:不传参 → 列出所有可用节点;传 types → 查这些节点的端口(名:类型,含 config 依赖)与配置字段。自由搭图前必查,别凭记忆连端口。搭图硬规则:
- 标〔仅当config.X=V〕的端口只在该配置下存在(如 agent 的 text 输出仅当 jsonOutput=false、
  结构化 output 仅当 jsonOutput=true)——连这类端口前必须先在该节点 config 里设好对应字段。
- 标〔类型随config.X〕/〔结构随config.X〕的端口,类型/结构由该配置字段决定(如 content_input
  的 output 随 outputSchema)——不设好,下游类型对不上会校验失败。
- 带默认值的配置项系统会自动补;必填但无默认的(prompt/文案、contentObjectId、outputSchema 等)
  你必须在 config 里填全,否则节点跑起来是空的。
- 生成节点(generate_image / generate_video_frames / generate_video_reference / tts)的
  prompt/text 输入「必须连线」——它们没有 prompt 配置项,提示词只能由上游 agent/script 的文本
  输出喂入,漏连会被拦下重搭。尤其:图生视频要一条「描述画面如何运动」的视频提示词,和静图的
  生图提示词是两回事,通常各接一个 agent 节点分别产出,别只连图不连视频提示词。
- content_input 绑定内容库:config 里设 contentObjectId(内容对象 id)+ selectorPath(取哪块:
  空=整个对象;「镜头」=该数组;「章节.0.分镜组.1」=深路径)+ iterate(数组要逐个处理就 true、
  整体一次就 false)+ outputSchema(所选切片的字段结构,决定下游能注入哪些 {{input.X}})。别只填 content。
- 提示词注入 {{}}:agent 的 userPrompt 里用「{{input.字段名}}」引用上游输出的字段(必须带 input.
  前缀),「{{topic}}」是运行主题。字段名必须真实存在于上游的 outputSchema,否则取不到、会被拦。
- 逐元素处理数组(如一集多个镜头):让 content_input 选到该数组并 iterate:true——这样 input 每次
  是数组里的一个元素,「{{input.画面描述}}」才取得到;否则 input 是整个对象,数组内层字段取不到。`

/// 手选 type(领域技能包)→ 装配该 type 的系统提示词。type 由用户在 Agent 页手选(不再意图识别),
/// 故 skill 恒有值:平台契约(BASE)+ 该 type 的 L2 概览 + L3 规范清单 + 预设清单 + 自定指令 + 项目现状。
export function assembleSystemPrompt(input: {
  skill: AgentSkill
  projectSummary: string
  /// 创作者在 Agent 配置里写的自定义指令 / 人设(高优先级)
  instructions?: string
  /// 为本 Agent 勾选启用的技巧库(元数据;全文经 read_skill 按需取)
  promptSkills?: { id: string; name: string; whenToUse: string; description: string }[]
}): string {
  const { skill } = input
  const sections = [BASE]
  // L2:技能包概览(领域剧本 + 硬约定 + 生产流程)
  sections.push(skill.overview)
  // L3 清单:只列 id/标题/摘要——全文由 read_skill_resource 按需拉取(渐进式披露)
  if (skill.resources.length > 0) {
    const manifest = skill.resources
      .map((r) => `- ${r.id}(${r.title}):${r.summary}`)
      .join("\n")
    sections.push(
      `## 可按需调取的规范(用 read_skill_resource 取全文;别凭记忆臆造标准)\n${manifest}`,
    )
  }
  // 有预设 → 列出(首选 instantiate);无预设 → 明确告知走 build_workflow 自由搭
  if (skill.presets.length > 0) {
    const presets = skill.presets
      .map((p) => `- ${p.id}「${p.name}」:${p.description}`)
      .join("\n")
    sections.push(`## 当前技能包的工作流预设(首选 instantiate_workflow_preset)\n${presets}`)
  } else {
    sections.push(
      "## 当前技能包的工作流预设\n(暂无预设)——用 build_workflow 按节点目录自由组装,把上面的规范落到各节点提示词里。",
    )
  }
  // 技巧库(用户勾选启用):只放元数据清单,全文经 read_skill 按需取(渐进式披露)
  const promptSkills = input.promptSkills ?? []
  if (promptSkills.length > 0) {
    const manifest = promptSkills
      .map((s) => `- ${s.id}(${s.name})——何时用:${s.whenToUse || s.description || "(未填)"}`)
      .join("\n")
    sections.push(
      `## 已启用的技巧库(渐进式披露:下面只给「何时用」判据;命中场景就用 read_skill 按 id 取全文,严格照做,别凭记忆臆造)\n${manifest}`,
    )
  }
  const instructions = input.instructions?.trim()
  if (instructions) {
    sections.push(`## 创作者自定指令(高优先级,须遵循)\n${instructions}`)
  }
  sections.push(`## 项目现状\n${input.projectSummary}`)
  return sections.join("\n\n")
}
