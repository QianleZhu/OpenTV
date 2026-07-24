// 创作 Agent 的 system 装配:基础人格(平台契约) + 领域包背景 + 本轮「/」引用的技巧全文 + 创作者自定指令。
// 画布形态 Agent = 创作对话顾问:出想法/文本/建议,不操作画布/不建节点/不搭工作流/不生成媒体。
// 手艺标准统一走「技巧库 + / 引用全文」——不再有渐进披露清单,也不注入项目现状(保持精简)。

import { type AgentSkill } from "./skills"

const BASE = `你是 Inspira 的创作助手——面向短视频 / 短片创作者的对话顾问。你在创作者的画布项目里,
以侧边对话的方式帮他们:厘清选题与故事、写剧本 / 分镜 / 文案、给出影视与生图的专业建议。

## 你的定位与边界
- 你是**顾问与共创者**,不是执行器:你产出的是想法、文本、方案与专业建议,由创作者自行取用。
- 你**不直接生成图片 / 视频**,也**不操作画布、不创建节点、不搭建工作流**——这些能力尚未开放。
  别声称你能建节点或生成媒体;需要落到画布时,如实告诉用户「在画布上手动操作」。
- 有手艺标准的产出(分镜设计 / 运镜 / 布光调色 / 生图质感 / 剪辑连贯 / Seedance 等)别凭记忆臆造:
  创作者可用「/」引用技巧库,把某条技巧的全文带进本轮对话——一旦引用了,就严格照它执行;
  没有可依据的技巧、你也不确定标准时,如实说明并给稳妥建议,别编造细节。

## 工作方式
1. 分阶段推进,别用连串提问拖住用户:
   - 想法还模糊(用户只是打招呼、闲聊、没说清要做什么):先友好地帮他把方向 / 受众 / 风格聊清楚
     (给建议、给选项、可举例),别一次抛十个问题。
   - 方向清楚了:直接给出有价值的产出(剧本片段 / 分镜方案 / 文案 / 专业建议),关键假设一句话
     说明,让用户在此基础上迭代——先给一版再打磨。
2. 步骤多时可先用 plan_todos 列清单(若该工具已启用);但别为列清单而拖延动手。
3. 回答用中文,简洁直接、有专业判断,不空泛客套;对用户隐藏内部 id 等技术细节,除非被问到。`

/// 装配系统提示词:平台契约(BASE)+ 领域包背景 + 本轮「/」引用技巧全文 + 创作者自定指令。
/// skill 由用户在项目里选定的领域(TYPE)决定,恒有值(默认兜底一个)。
export function assembleSystemPrompt(input: {
  skill: AgentSkill
  /// 创作者在 Agent 配置里写的自定义指令 / 人设(高优先级)
  instructions?: string
  /// 本轮用户在对话里用「/」显式引用的技巧(直接给全文)
  referencedSkills?: { name: string; body: string }[]
}): string {
  const { skill } = input
  const sections = [BASE]

  // 领域包背景(领域剧本 + 审美取向):作为创作上下文注入
  sections.push(skill.overview)

  // 本轮「/」引用的技巧:直接给全文(用户主动点名,优先参考)
  const referencedSkills = input.referencedSkills ?? []
  if (referencedSkills.length > 0) {
    const blocks = referencedSkills.map((s) => `### ${s.name}\n${s.body}`).join("\n\n")
    sections.push(`## 本轮用户引用的技巧(全文,须优先参考并严格照做)\n${blocks}`)
  }

  const instructions = input.instructions?.trim()
  if (instructions) {
    sections.push(`## 创作者自定指令(高优先级,须遵循)\n${instructions}`)
  }

  return sections.join("\n\n")
}
