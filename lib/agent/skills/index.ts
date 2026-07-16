// Skill 注册表:规划 Agent 的领域剧本库。
// 新 Skill = 一个文件导出 AgentSkill,在这里登记一行(与节点注册表同范式)。

import type { AgentSkill } from "./types"
import { comicDramaSkill } from "./comic-drama"

export type { AgentSkill, WorkflowPreset } from "./types"

export const AGENT_SKILLS: AgentSkill[] = [comicDramaSkill]

const byId = new Map(AGENT_SKILLS.map((s) => [s.id, s]))

export function getSkill(id: string): AgentSkill | undefined {
  return byId.get(id)
}
