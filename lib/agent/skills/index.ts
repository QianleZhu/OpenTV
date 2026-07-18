// Skill 注册表:规划 Agent 的领域剧本库。
// 新 Skill = 一个文件导出 AgentSkill,在这里登记一行(与节点注册表同范式)。

import type { AgentSkill } from "./types"
import { comicDramaSkill } from "./comic-drama"
import { productPromoSkill } from "./product-promo"
import { filmSkill } from "./film"

export type { AgentSkill, SkillResource, WorkflowPreset } from "./types"

// 顺序有意义:第 0 个是意图分类失败/无法判定时的默认兜底(选更成熟的漫剧)
export const AGENT_SKILLS: AgentSkill[] = [comicDramaSkill, productPromoSkill, filmSkill]

const byId = new Map(AGENT_SKILLS.map((s) => [s.id, s]))

export function getSkill(id: string): AgentSkill | undefined {
  return byId.get(id)
}
