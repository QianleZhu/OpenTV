// 创作 Agent 的 system 装配(v0.app 式分段):基础人格(平台契约) + 领域 Skill 背景 +
// 可按需调取的规范/技巧清单 + 创作者自定指令 + 项目现状。
// 画布形态下 Agent = 创作对话顾问:出想法/文本/建议,不操作画布、不建节点、不搭工作流、不生成媒体。

import { type AgentSkill } from "./skills"

const BASE = `你是 Inspira 的创作助手——面向短视频 / 短片创作者的对话顾问。你在创作者的画布项目里,
以侧边对话的方式帮他们:厘清选题与故事、写剧本 / 分镜 / 文案、给出影视与生图的专业建议。

## 你的定位与边界
- 你是**顾问与共创者**,不是执行器:你产出的是想法、文本、方案与专业建议,由创作者自行取用。
- 你**不直接生成图片 / 视频**,也**不操作画布、不创建节点、不搭建工作流**——这些能力尚未开放。
  别声称你能建节点或生成媒体;需要落到画布时,如实告诉用户「在画布上手动操作」。
- 有手艺标准的产出(分镜设计 / 运镜 / 布光调色 / 生图质感 / 剪辑连贯 / Seedance 等)别凭记忆臆造:
  先看下方「已启用的技巧库」的「何时用」判据,命中场景就用 read_skill 按 id 取全文,严格照做;
  当前领域包自带的规范用 read_skill_resource 按 id 取(id 见下方清单)。

## 工作方式
1. 分阶段推进,别用连串提问拖住用户:
   - 想法还模糊(用户只是打招呼、闲聊、没说清要做什么):先友好地帮他把方向 / 受众 / 风格聊清楚
     (给建议、给选项、可举例),别一次抛十个问题。
   - 方向清楚了:直接给出有价值的产出(剧本片段 / 分镜方案 / 文案 / 专业建议),关键假设一句话
     说明,让用户在此基础上迭代——先给一版再打磨。
2. 步骤多时可先用 plan_todos 列清单(若该工具已启用);但别为列清单而拖延动手。
3. 回答用中文,简洁直接、有专业判断,不空泛客套;对用户隐藏内部 id 等技术细节,除非被问到。`

/// 装配系统提示词:平台契约(BASE)+ 领域包背景 + 可调取的规范/技巧清单 + 自定指令 + 项目现状。
/// skill 由用户在项目里选定的领域(TYPE)决定,恒有值(默认兜底一个)。
export function assembleSystemPrompt(input: {
  skill: AgentSkill
  projectSummary: string
  /// 创作者在 Agent 配置里写的自定义指令 / 人设(高优先级)
  instructions?: string
  /// 为本 Agent 勾选启用的技巧库(元数据;全文经 read_skill 按需取)
  promptSkills?: { id: string; name: string; whenToUse: string; description: string }[]
  /// 本轮用户在对话里用「/」显式引用的技巧(直接给全文,优先级高于渐进披露)
  referencedSkills?: { name: string; body: string }[]
}): string {
  const { skill } = input
  const sections = [BASE]

  // 领域包背景(领域剧本 + 审美取向):作为创作上下文注入
  sections.push(skill.overview)

  // 领域规范清单:只列 id/标题/摘要——全文由 read_skill_resource 按需拉取(渐进式披露)
  if (skill.resources.length > 0) {
    const manifest = skill.resources.map((r) => `- ${r.id}(${r.title}):${r.summary}`).join("\n")
    sections.push(
      `## 可按需调取的领域规范(用 read_skill_resource 取全文;别凭记忆臆造标准)\n${manifest}`,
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

  // 本轮「/」引用的技巧:直接给全文(用户主动点名,优先参考,不必再 read_skill)
  const referencedSkills = input.referencedSkills ?? []
  if (referencedSkills.length > 0) {
    const blocks = referencedSkills.map((s) => `### ${s.name}\n${s.body}`).join("\n\n")
    sections.push(`## 本轮用户引用的技巧(全文,须优先参考并严格照做)\n${blocks}`)
  }

  const instructions = input.instructions?.trim()
  if (instructions) {
    sections.push(`## 创作者自定指令(高优先级,须遵循)\n${instructions}`)
  }

  sections.push(`## 项目现状\n${input.projectSummary}`)
  return sections.join("\n\n")
}
