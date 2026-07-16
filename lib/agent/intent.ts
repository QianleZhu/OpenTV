// 意图 → Skill 选择。v1 从简:单 Skill 直通;多 Skill 时用便宜模型做枚举分类
// (classifier 注入,测试用假件;未配置 AI 时回落第一个 Skill,保证无 key 可跑)。

import { AGENT_SKILLS, type AgentSkill } from "./skills"

export type IntentClassifier = (prompt: string) => Promise<string>

export async function pickSkill(
  userMessage: string,
  classify?: IntentClassifier,
): Promise<AgentSkill | null> {
  if (AGENT_SKILLS.length === 0) return null
  if (AGENT_SKILLS.length === 1 || !classify) return AGENT_SKILLS[0]

  const menu = AGENT_SKILLS.map((s) => `${s.id}: ${s.whenToUse}`).join("\n")
  try {
    const answer = await classify(
      `根据用户消息选择最匹配的领域 Skill,只输出 id 本身,不要解释。\n可选:\n${menu}\n用户消息:${userMessage}`,
    )
    const hit = AGENT_SKILLS.find((s) => answer.includes(s.id))
    return hit ?? AGENT_SKILLS[0]
  } catch {
    return AGENT_SKILLS[0]
  }
}
