// Skill 注册表:规划 Agent 的领域剧本库。
// 新 Skill = 一个文件导出 AgentSkill,在这里登记一行(与节点注册表同范式)。

import type { AgentSkill, WorkflowPreset } from "./types"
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

/// 跨技能包按 id 找预设(presetId 全局唯一);实例化时用
export function getPreset(
  presetId: string,
): { skill: AgentSkill; preset: WorkflowPreset } | undefined {
  for (const skill of AGENT_SKILLS) {
    const preset = skill.presets.find((p) => p.id === presetId)
    if (preset) return { skill, preset }
  }
  return undefined
}

export type PagePresetSummary = {
  skillId: string
  skillName: string
  presetId: string
  name: string
  description: string
}

/// 页面「从蓝图新建」可用的蓝图清单:仅含能从内容自动推参(deriveParams)的预设——
/// 这样页面只需「选蓝图 + 选内容」即可实例化,无需填参数。
export function listPagePresets(): PagePresetSummary[] {
  const out: PagePresetSummary[] = []
  for (const skill of AGENT_SKILLS) {
    for (const preset of skill.presets) {
      if (!preset.deriveParams) continue
      out.push({
        skillId: skill.id,
        skillName: skill.name,
        presetId: preset.id,
        name: preset.name,
        description: preset.description,
      })
    }
  }
  return out
}
