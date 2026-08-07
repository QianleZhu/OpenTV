import "server-only"

import { prisma } from "@/lib/db"
import { BUILTIN_DOCS } from "./registry"
import type { KnowledgeDocInput } from "./store-types"

// 资料库的读写。**按工作区各存一份**,和技巧库同一套模型(lib/skills/seed-builtin.ts)。
//
// 为什么不是「全局一份、所有人共读」:一旦允许用户编辑内置资料,
// A 工作区改一句 B 工作区就跟着变,不成立。
//
// 幂等靠 (organizationId, builtinKey) 唯一约束,不靠「先查再插」——
// ensureOrgPresets 就是靠后者,并发下把预置内容种了两套。

export type KnowledgeDocView = {
  id: string
  slug: string
  title: string
  summary: string
  category: string
  tags: string[]
  attribution: string
  source: string
  /// 是不是被改过的内置资料(页面上标「已自定义」,并提供恢复默认)
  customized: boolean
  updatedAt: string
}

export type KnowledgeDocDetail = KnowledgeDocView & { body: string }

/// 进程内按工作区记一次,避免并发请求重复打库抢行锁
const seeded = new Map<string, Promise<void>>()

export function ensureBuiltinDocs(organizationId: string, createdById: string): Promise<void> {
  const cached = seeded.get(organizationId)
  if (cached) return cached
  const run = seedFor(organizationId, createdById).catch((e) => {
    seeded.delete(organizationId) // 失败允许重试,否则这个进程永远种不上
    throw e
  })
  seeded.set(organizationId, run)
  return run
}

/// 仅测试用:清掉进程内缓存,让下一次调用真的再跑一轮
export function resetBuiltinSeedCache(): void {
  seeded.clear()
}

async function seedFor(organizationId: string, createdById: string): Promise<void> {
  for (const doc of BUILTIN_DOCS) {
    const meta = {
      title: doc.title,
      summary: doc.summary,
      category: doc.category,
      tags: doc.tags,
      attribution: doc.attribution ?? "",
      sortOrder: doc.sortOrder,
      source: "builtin",
    }
    const existing = await prisma.knowledgeDoc.findUnique({
      where: { organizationId_builtinKey: { organizationId, builtinKey: doc.builtinKey } },
      select: { id: true, customizedAt: true },
    })

    if (!existing) {
      await prisma.knowledgeDoc.create({
        data: { organizationId, createdById, builtinKey: doc.builtinKey, slug: doc.slug, ...meta, body: doc.body },
      })
      continue
    }

    // 用户改过就**一个字都不动** —— 连标题、标签都别改。
    // 他改的可能正是标题;种入时"顺手纠正"一下,等于告诉他改了也没用
    if (existing.customizedAt) continue

    await prisma.knowledgeDoc.update({
      where: { id: existing.id },
      // 没被改过的:跟着代码走,包括恢复被隐藏的(deletedAt)
      data: { ...meta, body: doc.body, deletedAt: null },
    })
  }
}

const toView = (r: {
  id: string
  slug: string
  title: string
  summary: string
  category: string
  tags: string[]
  attribution: string
  source: string
  customizedAt: Date | null
  updatedAt: Date
}): KnowledgeDocView => ({
  id: r.id,
  slug: r.slug,
  title: r.title,
  summary: r.summary,
  category: r.category,
  tags: r.tags,
  attribution: r.attribution,
  source: r.source,
  customized: r.customizedAt !== null,
  updatedAt: r.updatedAt.toISOString(),
})

const VIEW_SELECT = {
  id: true,
  slug: true,
  title: true,
  summary: true,
  category: true,
  tags: true,
  attribution: true,
  source: true,
  customizedAt: true,
  updatedAt: true,
} as const

export async function listKnowledgeDocs(
  organizationId: string,
  createdById: string,
): Promise<KnowledgeDocView[]> {
  await ensureBuiltinDocs(organizationId, createdById)
  const rows = await prisma.knowledgeDoc.findMany({
    where: { organizationId, deletedAt: null },
    orderBy: [{ sortOrder: "asc" }, { createdAt: "asc" }],
    select: VIEW_SELECT,
  })
  return rows.map(toView)
}

export async function getKnowledgeDoc(
  slug: string,
  organizationId: string,
): Promise<KnowledgeDocDetail | null> {
  const row = await prisma.knowledgeDoc.findFirst({
    where: { slug, organizationId, deletedAt: null },
    select: { ...VIEW_SELECT, body: true },
  })
  return row ? { ...toView(row), body: row.body } : null
}

export type { KnowledgeDocInput } from "./store-types"

/// 从标题生成 slug。中文标题生成不出可读 slug,回落到时间戳式的短串 ——
/// slug 只是 URL 标识,不追求好看,但必须唯一且稳定
function slugify(title: string, fallback: string): string {
  const ascii = title
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
  return ascii || fallback
}

export async function createKnowledgeDoc(
  organizationId: string,
  createdById: string,
  input: KnowledgeDocInput,
): Promise<KnowledgeDocDetail> {
  const base = slugify(input.title, `doc-${Date.now().toString(36)}`)
  // 撞名就加后缀。工作区内 slug 唯一,直接插会 P2002
  let slug = base
  for (let i = 2; await prisma.knowledgeDoc.findFirst({ where: { organizationId, slug } }); i++) {
    slug = `${base}-${i}`
  }
  const row = await prisma.knowledgeDoc.create({
    data: {
      organizationId,
      createdById,
      slug,
      title: input.title,
      summary: input.summary,
      category: input.category,
      tags: input.tags,
      body: input.body,
      source: "user",
      // 自建的排在内置之后
      sortOrder: 500,
    },
    select: { ...VIEW_SELECT, body: true },
  })
  return { ...toView(row), body: row.body }
}

export async function updateKnowledgeDoc(
  slug: string,
  organizationId: string,
  input: KnowledgeDocInput,
): Promise<KnowledgeDocDetail | null> {
  const existing = await prisma.knowledgeDoc.findFirst({
    where: { slug, organizationId, deletedAt: null },
    select: { id: true, source: true },
  })
  if (!existing) return null

  const row = await prisma.knowledgeDoc.update({
    where: { id: existing.id },
    data: {
      title: input.title,
      summary: input.summary,
      category: input.category,
      tags: input.tags,
      body: input.body,
      // 内置资料一旦被改,打上标记 —— 之后的部署不再覆盖它
      ...(existing.source === "builtin" ? { customizedAt: new Date() } : {}),
    },
    select: { ...VIEW_SELECT, body: true },
  })
  return { ...toView(row), body: row.body }
}

/// 软删。内置资料删掉后不会在下次种入时复活(种入只处理没被改过的,
/// 而这里会一并打上 customizedAt —— 「我不要这篇」也是一种自定义)
export async function deleteKnowledgeDoc(slug: string, organizationId: string): Promise<boolean> {
  const res = await prisma.knowledgeDoc.updateMany({
    where: { slug, organizationId, deletedAt: null },
    data: { deletedAt: new Date(), customizedAt: new Date() },
  })
  return res.count > 0
}

/// 把内置资料恢复成出厂版本:清掉自定义标记,再种一次。
/// 用户自建的资料没有出厂版本,返回 false
export async function restoreKnowledgeDoc(
  slug: string,
  organizationId: string,
): Promise<KnowledgeDocDetail | null> {
  const existing = await prisma.knowledgeDoc.findFirst({
    where: { slug, organizationId },
    select: { id: true, source: true, builtinKey: true },
  })
  if (!existing || existing.source !== "builtin" || !existing.builtinKey) return null

  const def = BUILTIN_DOCS.find((d) => d.builtinKey === existing.builtinKey)
  if (!def) return null

  const row = await prisma.knowledgeDoc.update({
    where: { id: existing.id },
    data: {
      slug: def.slug,
      title: def.title,
      summary: def.summary,
      category: def.category,
      tags: def.tags,
      body: def.body,
      attribution: def.attribution ?? "",
      sortOrder: def.sortOrder,
      customizedAt: null,
      deletedAt: null,
    },
    select: { ...VIEW_SELECT, body: true },
  })
  return { ...toView(row), body: row.body }
}
