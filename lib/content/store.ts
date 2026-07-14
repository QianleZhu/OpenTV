// 内容对象数据访问层(生产传 prisma,测试注入内存假库)。API 与页面只调这些函数。
// 内容 = 一份带声明式 schema 的结构化文档;见 docs/specs/2026-07-14-content-library-design.md。

import type { SchemaFieldRow } from "@/lib/workflow/node-spec"

/// 列表/切换器用的精简信息
export type ContentSummary = {
  id: string
  name: string
  kind: string | null
  updatedAt: Date
}

/// 完整内容对象(含 schema 与 data)
export type ContentObjectFull = {
  id: string
  name: string
  kind: string | null
  description: string | null
  schema: SchemaFieldRow[]
  data: unknown
}

export type ContentStoreDatabase = {
  contentObject: {
    findMany(args: unknown): Promise<ContentSummary[]>
    findFirst(args: unknown): Promise<Record<string, unknown> | null>
    create(args: unknown): Promise<{ id: string }>
    update(args: unknown): Promise<{ id: string }>
  }
}

const SUMMARY_SELECT = { id: true, name: true, kind: true, updatedAt: true }
const FULL_SELECT = {
  id: true,
  name: true,
  kind: true,
  description: true,
  schema: true,
  data: true,
}

/// 列出项目下的内容对象(新的在前)
export function listContentObjects(
  projectId: string,
  db: ContentStoreDatabase,
): Promise<ContentSummary[]> {
  return db.contentObject.findMany({
    where: { projectId, deletedAt: null },
    orderBy: { updatedAt: "desc" },
    select: SUMMARY_SELECT,
  })
}

/// 取单个内容对象(校验归属);不存在返回 null
export async function getContentObject(
  projectId: string,
  id: string,
  db: ContentStoreDatabase,
): Promise<ContentObjectFull | null> {
  const row = await db.contentObject.findFirst({
    where: { id, projectId, deletedAt: null },
    select: FULL_SELECT,
  })
  if (!row) return null
  return {
    id: row.id as string,
    name: row.name as string,
    kind: (row.kind as string | null) ?? null,
    description: (row.description as string | null) ?? null,
    schema: Array.isArray(row.schema) ? (row.schema as SchemaFieldRow[]) : [],
    data: row.data,
  }
}

export type ContentObjectInput = {
  name: string
  kind?: string | null
  description?: string | null
  schema: SchemaFieldRow[]
  data: unknown
}

/// 新建内容对象
export function createContentObject(
  input: { projectId: string; createdById: string } & ContentObjectInput,
  db: ContentStoreDatabase,
): Promise<{ id: string }> {
  return db.contentObject.create({
    data: {
      projectId: input.projectId,
      createdById: input.createdById,
      name: input.name,
      kind: input.kind ?? null,
      description: input.description ?? null,
      schema: input.schema,
      data: input.data,
    },
    select: { id: true },
  })
}

/// 更新内容对象(先校验归属);不属于该项目返回 null
export async function updateContentObject(
  input: { projectId: string; id: string; patch: Partial<ContentObjectInput> },
  db: ContentStoreDatabase,
): Promise<{ id: string } | null> {
  const found = await db.contentObject.findFirst({
    where: { id: input.id, projectId: input.projectId, deletedAt: null },
    select: { id: true },
  })
  if (!found) return null
  return db.contentObject.update({
    where: { id: input.id },
    data: input.patch,
    select: { id: true },
  })
}

/// 软删除(先校验归属);不属于该项目返回 null
export async function deleteContentObject(
  input: { projectId: string; id: string },
  db: ContentStoreDatabase,
  now: Date,
): Promise<{ id: string } | null> {
  const found = await db.contentObject.findFirst({
    where: { id: input.id, projectId: input.projectId, deletedAt: null },
    select: { id: true },
  })
  if (!found) return null
  return db.contentObject.update({
    where: { id: input.id },
    data: { deletedAt: now },
    select: { id: true },
  })
}
