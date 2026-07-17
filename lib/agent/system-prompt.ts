// 规划 Agent 的 system 装配(v0.app 式三段):基础人格(平台契约) + 领域 Skill + 项目状态摘要。
// 品味住在 Skill 里,平台规则住在这里,项目现状每轮注入——模型不猜、不编、不越闸。

import { NODE_CATALOG } from "@/lib/workflow/node-catalog"
import type { AgentSkill } from "./skills"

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
1. 果断行动、别反复追问:信息不足时用合理默认「直接开工」(建内容、搭图),把关键假设
   一句话说明,让用户事后微调或纠正;只有完全无法推进时才问「一个」最关键的问题。
   先搭出一版,再按反馈迭代——绝不要用连串提问拖住用户。
2. 产物必须过校验:内容对象要符合模板 schema,工作流图要过图校验;工具返回错误时
   修正后重试,不要放弃也不要辩解。
3. 搭图预设优先:领域 Skill 的预设是调通过的图,首选 instantiate_workflow_preset;
   预设覆盖不了或未命中 Skill 时,用 build_workflow 按节点目录自由组装。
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
    sections.push(input.skill.system)
    const presets = input.skill.presets
      .map((p) => `- ${p.id}「${p.name}」:${p.description}`)
      .join("\n")
    sections.push(`## 当前 Skill 的工作流预设\n${presets}`)
  }
  const instructions = input.instructions?.trim()
  if (instructions) {
    sections.push(`## 创作者自定指令(高优先级,须遵循)\n${instructions}`)
  }
  sections.push(`## 项目现状\n${input.projectSummary}`)
  return sections.join("\n\n")
}
