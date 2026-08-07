// 资料库分类。按**创作者查阅时的心智**分,不是按管线步骤分 ——
// 人翻资料时想的是「我要解决光的问题」,不是「我在管线第几步」。
// (技巧库那边按管线步骤分,见 lib/skills/categories.ts,两套不通用是故意的。)

export const KNOWLEDGE_CATEGORIES = [
  { value: "structure", label: "结构与叙事", hint: "15 秒怎么起承转合" },
  { value: "camera", label: "镜头语言", hint: "景别、机位、运镜、轴线" },
  { value: "light", label: "光与色", hint: "布光语法、影调、色彩" },
  { value: "editing", label: "剪辑与节奏", hint: "接点、匹配剪辑、卡点" },
  { value: "image", label: "画面质感", hint: "反塑料感、材质、参考图" },
  { value: "workflow", label: "工具与实战", hint: "生成模型的脾气与打法" },
  { value: "general", label: "通用", hint: "" },
] as const

export type KnowledgeCategory = (typeof KNOWLEDGE_CATEGORIES)[number]["value"]

export function knowledgeCategoryLabel(value?: string | null): string {
  return KNOWLEDGE_CATEGORIES.find((c) => c.value === value)?.label ?? "通用"
}

export function knowledgeCategoryOrder(value?: string | null): number {
  const i = KNOWLEDGE_CATEGORIES.findIndex((c) => c.value === value)
  return i === -1 ? KNOWLEDGE_CATEGORIES.length : i
}
