// 提示词技巧库(Skills 模块)数据访问层。生产传 prisma,测试注入内存假库(与 content/store 同范式)。
// 与知识库是两个模块。Agent 按渐进式披露读取:列表给元数据(不含 body),取全文才拉 body。

/// 列表 / Agent 清单用的精简信息(不含正文 body)
export type PromptSkillSummary = {
  id: string
  name: string
  description: string
  /// 何时使用(触发式判据;进 Agent 清单,让它判断该不该 read_skill 取全文)
  whenToUse: string
  category: string
  source: string
  updatedAt: Date
}

/// 完整技巧(含 Markdown 正文 body):编辑页 + Agent read_skill 用
export type PromptSkillFull = PromptSkillSummary & { body: string }

export type PromptSkillDatabase = {
  promptSkill: {
    findMany(args: unknown): Promise<PromptSkillSummary[]>
    findFirst(args: unknown): Promise<Record<string, unknown> | null>
    create(args: unknown): Promise<{ id: string }>
    update(args: unknown): Promise<{ id: string }>
  }
}

const SUMMARY_SELECT = {
  id: true,
  name: true,
  description: true,
  whenToUse: true,
  category: true,
  source: true,
  updatedAt: true,
}
const FULL_SELECT = { ...SUMMARY_SELECT, body: true }

/// 列出项目的技巧(元数据,新的在前);Agent 清单与 Skills 页列表都用它
export function listPromptSkills(
  projectId: string,
  db: PromptSkillDatabase,
): Promise<PromptSkillSummary[]> {
  return db.promptSkill.findMany({
    where: { projectId, deletedAt: null },
    orderBy: { updatedAt: "desc" },
    select: SUMMARY_SELECT,
  })
}

/// 取单个技巧全文(校验归属);不存在返回 null。read_skill 工具 + 编辑页用
export async function getPromptSkill(
  projectId: string,
  id: string,
  db: PromptSkillDatabase,
): Promise<PromptSkillFull | null> {
  const row = await db.promptSkill.findFirst({
    where: { id, projectId, deletedAt: null },
    select: FULL_SELECT,
  })
  if (!row) return null
  return {
    id: row.id as string,
    name: row.name as string,
    description: (row.description as string | null) ?? "",
    whenToUse: (row.whenToUse as string | null) ?? "",
    category: (row.category as string | null) ?? "general",
    source: (row.source as string | null) ?? "user",
    body: (row.body as string | null) ?? "",
    updatedAt: row.updatedAt as Date,
  }
}

export type PromptSkillInput = {
  name: string
  description?: string
  whenToUse?: string
  category?: string
  body: string
  source?: string
}

/// 新建技巧
export function createPromptSkill(
  input: { projectId: string; createdById: string } & PromptSkillInput,
  db: PromptSkillDatabase,
): Promise<{ id: string }> {
  return db.promptSkill.create({
    data: {
      projectId: input.projectId,
      createdById: input.createdById,
      name: input.name,
      description: input.description ?? "",
      whenToUse: input.whenToUse ?? "",
      category: input.category ?? "general",
      body: input.body,
      source: input.source ?? "user",
    },
    select: { id: true },
  })
}

/// 更新技巧(先校验归属);不属于该项目返回 null
export async function updatePromptSkill(
  input: { projectId: string; id: string; patch: Partial<PromptSkillInput> },
  db: PromptSkillDatabase,
): Promise<{ id: string } | null> {
  const found = await db.promptSkill.findFirst({
    where: { id: input.id, projectId: input.projectId, deletedAt: null },
    select: { id: true },
  })
  if (!found) return null
  return db.promptSkill.update({
    where: { id: input.id },
    data: input.patch,
    select: { id: true },
  })
}

/// 软删除(先校验归属);不属于该项目返回 null
export async function deletePromptSkill(
  input: { projectId: string; id: string },
  db: PromptSkillDatabase,
  now: Date,
): Promise<{ id: string } | null> {
  const found = await db.promptSkill.findFirst({
    where: { id: input.id, projectId: input.projectId, deletedAt: null },
    select: { id: true },
  })
  if (!found) return null
  return db.promptSkill.update({
    where: { id: input.id },
    data: { deletedAt: now },
    select: { id: true },
  })
}
