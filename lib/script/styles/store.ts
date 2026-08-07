// 风格(Style)= 一组技巧的命名捆绑;技巧(PromptSkill)是原子。服务端专用。
// 内置「电影感写实」以 source=preset 幂等种入组织(把 cinematic 手艺+few-shots 拆成 4 条可编辑技巧),
// 之后用户可在技巧库/风格里改。生成时只吃「技巧正文」,风格只是"把技巧填进三步"的捆绑。

import { prisma } from "@/lib/db"
import { cinematicPack } from "./cinematic"
import type { FewShot } from "./types"

export type StyleSummary = {
  id: string
  name: string
  description: string
  source: string
  skills: { script: string[]; shots: string[]; image: string[]; compose: string[] }
}

function fewShotText(examples?: FewShot[]): string {
  if (!examples?.length) return ""
  const body = examples
    .map((e, i) => `示例${i + 1}\n输入:\n${e.input}\n输出:\n${e.output}`)
    .join("\n\n")
  return `\n\n【参考示例(照此格式/具象度/口吻,不要照抄内容)】\n${body}`
}

/// 把 cinematic 风格包拆成 4 条预置技巧(脚本/分镜/生图/合成)——种入时用
export function presetSkillDefs() {
  const p = cinematicPack
  return [
    { key: "script", name: "写实·资产提炼", description: "写实电影基调下提炼人物/场景/道具", category: "script", body: (p.tone ?? "") + fewShotText(p.examples?.assets) },
    { key: "shots", name: "电影分镜·克制手艺", description: "克制分镜:一主核/一主光/真实镜头语言", category: "shots", body: (p.shotCraft ?? "") + fewShotText(p.examples?.shots) },
    { key: "image", name: "反塑料·设定图手艺", description: "写实设定图:物理堆质感、反塑料", category: "image", body: (p.assetImageCraft ?? "") + fewShotText(p.examples?.assetImage) },
    { key: "compose", name: "电影单镜·提示词合成", description: "最终镜头提示词:电影单镜、克制 6 段式", category: "compose", body: (p.composeCraft ?? "") + fewShotText(p.examples?.compose) },
  ]
}

/// 幂等:组织若还没有预置风格,就种入 4 条预置技巧 + 一个「电影感写实」预置风格。
export async function ensureOrgPresets(organizationId: string, createdById: string): Promise<void> {
  const existing = await prisma.style.findFirst({
    where: { organizationId, source: "preset", deletedAt: null },
    orderBy: { createdAt: "asc" },
  })
  if (existing) {
    // 升级兜底:补上没捆 compose 技巧的老预置风格(composeSkillIds 是后加的列)。
    // **「空」和「指向已删的技巧」都要补** —— 只判空的话,悬空引用会一直悬着:
    // 2026-08-07 清理并发种出的重复技巧时,第二个预置风格的引用就这么断了。
    const live = existing.composeSkillIds.length
      ? await prisma.promptSkill.count({
          where: { id: { in: existing.composeSkillIds }, deletedAt: null },
        })
      : 0
    if (live === 0) {
      const compose = await prisma.promptSkill.findFirst({
        where: { organizationId, source: "preset", category: "compose", deletedAt: null },
        orderBy: { createdAt: "asc" },
      })
      if (compose) {
        await prisma.style.update({ where: { id: existing.id }, data: { composeSkillIds: [compose.id] } })
      }
    }
    return
  }
  const created: Record<string, string> = {}
  for (const d of presetSkillDefs()) {
    const skill = await prisma.promptSkill.create({
      data: {
        organizationId,
        createdById,
        name: d.name,
        description: d.description,
        whenToUse: "",
        category: d.category,
        body: d.body,
        source: "preset",
      },
    })
    created[d.key] = skill.id
  }
  await prisma.style.create({
    data: {
      organizationId,
      createdById,
      name: cinematicPack.label,
      description: cinematicPack.description ?? "",
      source: "preset",
      scriptSkillIds: [created.script],
      shotsSkillIds: [created.shots],
      imageSkillIds: [created.image],
      composeSkillIds: [created.compose],
    },
  })
}

export async function listStyles(organizationId: string): Promise<StyleSummary[]> {
  const rows = await prisma.style.findMany({
    where: { organizationId, deletedAt: null },
    orderBy: [{ source: "asc" }, { createdAt: "asc" }], // preset 在前(p<u)
  })
  return rows.map((r) => ({
    id: r.id,
    name: r.name,
    description: r.description,
    source: r.source,
    skills: { script: r.scriptSkillIds, shots: r.shotsSkillIds, image: r.imageSkillIds, compose: r.composeSkillIds },
  }))
}

/// 默认风格(预置优先)的每步技巧 id——节点没选技巧时,生成回落到它。
export async function getDefaultStyleSkillIds(
  organizationId: string,
): Promise<{ script: string[]; shots: string[]; image: string[]; compose: string[] } | null> {
  const row = await prisma.style.findFirst({
    where: { organizationId, deletedAt: null },
    orderBy: [{ source: "asc" }, { createdAt: "asc" }],
  })
  if (!row) return null
  return { script: row.scriptSkillIds, shots: row.shotsSkillIds, image: row.imageSkillIds, compose: row.composeSkillIds }
}
