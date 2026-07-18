// 规划 Agent 的 system 装配(v0.app 式三段):基础人格(平台契约) + 领域 Skill + 项目状态摘要。
// 品味住在 Skill 里,平台规则住在这里,项目现状每轮注入——模型不猜、不编、不越闸。

import { NODE_CATALOG } from "@/lib/workflow/node-catalog"
import { AGENT_SKILLS, type AgentSkill } from "./skills"

/// 节点目录的紧凑投影(自由搭图用):一行一节点,只给端口签名
export function catalogSummary(): string {
  return NODE_CATALOG.map((node) => {
    const ins = node.inputs.map((p) => `${p.name}:${p.type}`).join(",") || "-"
    const outs = node.outputs.map((p) => `${p.name}:${p.type}`).join(",") || "-"
    return `${node.type}(${node.label}) 入[${ins}] 出[${outs}]`
  }).join("\n")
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
2. 产物必须过校验:内容对象要符合模板 schema,工作流图要过图校验;工具返回错误时
   修正后重试,不要放弃也不要辩解。
3. 搭图预设优先:领域 Skill 的预设是调通过的图,首选 instantiate_workflow_preset;
   预设覆盖不了或未命中 Skill 时,用 build_workflow 按节点目录自由组装。
   ——技能包的规范按需披露:做有手艺标准的步骤(分镜/生图/光影/配音/一致性等)前,
   先用 read_skill_resource 取对应规范全文(id 见下方清单),严格照它执行,别凭记忆臆造。
4. 步骤多时可先用 plan_todos 列清单(若该工具已启用);但别为列清单而拖延动手。
5. 人工闸:触发运行(run_workflow)会消耗真实费用,调用前必须说明将发生什么、大约花费
   并获得明确同意;内容/画布搭好后提示用户可去确认与微调即可,不必停下来等确认。
6. 回答用中文,简洁直接;对用户隐藏内部 id 之类技术细节,除非被问到。

## 自由搭图的节点目录(端口类型必须严格匹配才能连线)
{{CATALOG}}`

export function assembleSystemPrompt(input: {
  skill: AgentSkill | null
  projectSummary: string
  /// 创作者在 Agent 配置里写的自定义指令 / 人设(高优先级)
  instructions?: string
}): string {
  const sections = [BASE.replace("{{CATALOG}}", catalogSummary())]
  if (input.skill) {
    // L2:技能包概览(领域剧本 + 硬约定 + 生产流程)
    sections.push(input.skill.overview)
    // L3 清单:只列 id/标题/摘要——全文由 read_skill_resource 按需拉取(渐进式披露)
    if (input.skill.resources.length > 0) {
      const manifest = input.skill.resources
        .map((r) => `- ${r.id}(${r.title}):${r.summary}`)
        .join("\n")
      sections.push(
        `## 可按需调取的规范(用 read_skill_resource 取全文;别凭记忆臆造标准)\n${manifest}`,
      )
    }
    // 有预设 → 列出(首选 instantiate);无预设 → 明确告知走 build_workflow 自由搭
    if (input.skill.presets.length > 0) {
      const presets = input.skill.presets
        .map((p) => `- ${p.id}「${p.name}」:${p.description}`)
        .join("\n")
      sections.push(`## 当前技能包的工作流预设(首选 instantiate_workflow_preset)\n${presets}`)
    } else {
      sections.push(
        "## 当前技能包的工作流预设\n(暂无预设)——用 build_workflow 按节点目录自由组装,把上面的规范落到各节点提示词里。",
      )
    }
  } else {
    // 领域未定:进入「了解需求」引导——别在领域未明时建内容/搭图,先问清用户想做哪类视频
    const domains = AGENT_SKILLS.map((s) => `- ${s.name}:${s.whenToUse}`).join("\n")
    sections.push(
      `## 还未确定创作领域\n用户尚未说清要做哪类视频。先用一两句友好地了解他想做什么类型` +
        `(或手上的素材/目标),别在领域未明时就建内容或搭图。可供选择的领域:\n${domains}\n` +
        `一旦用户表达明确需求,系统会自动切入对应技能包并注入其规范,你再按该领域展开。`,
    )
  }
  const instructions = input.instructions?.trim()
  if (instructions) {
    sections.push(`## 创作者自定指令(高优先级,须遵循)\n${instructions}`)
  }
  sections.push(`## 项目现状\n${input.projectSummary}`)
  return sections.join("\n\n")
}
