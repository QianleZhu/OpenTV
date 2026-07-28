// 技巧分类体系(全局唯一定义):对应创作管线的步骤 + Agent 顾问场景。
// 各入口按场景过滤:脚本节点 SkillPicker 每步只列本步分类(+通用);
// 侧边 Agent「/」引用全量可选但按分类分组;/skills 管理页按分类筛选。

export const SKILL_CATEGORIES = [
  { value: "script", label: "剧本·资产" },
  { value: "shots", label: "分镜" },
  { value: "image", label: "生图" },
  { value: "compose", label: "提示词合成" },
  { value: "agent", label: "创作顾问" },
  { value: "general", label: "通用" },
] as const

export type SkillCategory = (typeof SKILL_CATEGORIES)[number]["value"]

export function skillCategoryLabel(value?: string | null): string {
  return SKILL_CATEGORIES.find((c) => c.value === value)?.label ?? "通用"
}

/// 分类排序权重(菜单/列表按管线顺序展示)
export function skillCategoryOrder(value?: string | null): number {
  const i = SKILL_CATEGORIES.findIndex((c) => c.value === value)
  return i === -1 ? SKILL_CATEGORIES.length : i
}
