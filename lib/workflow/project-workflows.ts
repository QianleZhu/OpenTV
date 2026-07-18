// 项目内的多工作流管理:一个 project 可以有多个 workflow,页面按 URL 的 ?w 选中其一。
// 这里是数据访问层(生产传 prisma,测试注入内存假库),路由与页面只调这些函数。

import { buildDefaultGraph, DEFAULT_WORKFLOW_NAME } from "./default-workflow"
import type { WorkflowGraph } from "./graph"

/// 切换器需要的最小工作流信息
export type WorkflowSummary = { id: string; name: string }

/// 选中的工作流(含图,喂给画布)
export type SelectedWorkflow = { id: string; name: string; graph: unknown }

/// 这一层需要的最小数据库接口
export type WorkflowStoreDatabase = {
  workflowDefinition: {
    findMany(args: unknown): Promise<WorkflowSummary[]>
    findFirst(args: unknown): Promise<SelectedWorkflow | { id: string } | null>
    create(args: unknown): Promise<SelectedWorkflow>
    update(args: unknown): Promise<WorkflowSummary>
  }
}

/// 列出项目的所有工作流(按创建时间,老的在前 = 稳定顺序)
export async function listWorkflows(
  projectId: string,
  db: WorkflowStoreDatabase,
): Promise<WorkflowSummary[]> {
  return db.workflowDefinition.findMany({
    where: { projectId, deletedAt: null },
    orderBy: { createdAt: "asc" },
    select: { id: true, name: true },
  })
}

/// 保证项目至少有一个工作流:为空则用种子图创建默认工作流,返回全部清单
async function ensureWorkflows(
  input: { projectId: string; createdById: string },
  db: WorkflowStoreDatabase,
): Promise<WorkflowSummary[]> {
  const existing = await listWorkflows(input.projectId, db)
  if (existing.length > 0) return existing

  const created = await db.workflowDefinition.create({
    data: {
      projectId: input.projectId,
      name: DEFAULT_WORKFLOW_NAME,
      status: "draft",
      graph: buildDefaultGraph(),
      createdById: input.createdById,
    },
    select: { id: true, name: true, graph: true },
  })
  return [{ id: created.id, name: created.name }]
}

/// 页面加载用:确定清单 + 选中项(requestedId 合法则用它,否则用第一个)+ 选中项的图。
export async function resolveWorkflowSelection(
  input: { projectId: string; createdById: string; requestedId?: string },
  db: WorkflowStoreDatabase,
): Promise<{ workflows: WorkflowSummary[]; selected: SelectedWorkflow }> {
  const workflows = await ensureWorkflows(input, db)
  const selectedId =
    input.requestedId && workflows.some((w) => w.id === input.requestedId)
      ? input.requestedId
      : workflows[0].id

  const selected = (await db.workflowDefinition.findFirst({
    where: { id: selectedId, projectId: input.projectId, deletedAt: null },
    select: { id: true, name: true, graph: true },
  })) as SelectedWorkflow | null
  if (!selected) throw new Error("工作流选择解析失败")

  return { workflows, selected }
}

/// 写入/运行类路由用:把请求带来的 workflowId 校验归属;非法或缺省时回退到默认(最早)工作流。
export async function resolveWorkflowId(
  input: { projectId: string; requestedId?: string | null },
  db: WorkflowStoreDatabase,
): Promise<string | null> {
  if (input.requestedId) {
    const found = await db.workflowDefinition.findFirst({
      where: { id: input.requestedId, projectId: input.projectId, deletedAt: null },
      select: { id: true },
    })
    if (found) return found.id
  }
  const fallback = await db.workflowDefinition.findFirst({
    where: { projectId: input.projectId, deletedAt: null },
    orderBy: { createdAt: "asc" },
    select: { id: true },
  })
  return fallback?.id ?? null
}

/// 新建工作流(种子图打底),返回切换器所需信息
export async function createWorkflow(
  input: { projectId: string; createdById: string; name: string; graph?: WorkflowGraph },
  db: WorkflowStoreDatabase,
): Promise<WorkflowSummary> {
  const created = await db.workflowDefinition.create({
    data: {
      projectId: input.projectId,
      name: input.name,
      status: "draft",
      // 传入图(从蓝图实例化)则用它,否则种子默认图(空白新建)
      graph: input.graph ?? buildDefaultGraph(),
      createdById: input.createdById,
    },
    select: { id: true, name: true, graph: true },
  })
  return { id: created.id, name: created.name }
}

/// 重命名:先确认工作流属于该项目,不属于返回 null(路由据此报 404)
export async function renameWorkflow(
  input: { projectId: string; workflowId: string; name: string },
  db: WorkflowStoreDatabase,
): Promise<WorkflowSummary | null> {
  const found = await db.workflowDefinition.findFirst({
    where: { id: input.workflowId, projectId: input.projectId, deletedAt: null },
    select: { id: true },
  })
  if (!found) return null

  return db.workflowDefinition.update({
    where: { id: input.workflowId },
    data: { name: input.name },
    select: { id: true, name: true },
  })
}

/// 软删除:先确认工作流属于该项目,不属于返回 null(路由据此 404)。
/// 置 deletedAt——查询侧一律过滤 deletedAt: null,列表 / 选中都不再出现它。
export async function deleteWorkflow(
  input: { projectId: string; workflowId: string },
  db: WorkflowStoreDatabase,
): Promise<{ id: string } | null> {
  const found = await db.workflowDefinition.findFirst({
    where: { id: input.workflowId, projectId: input.projectId, deletedAt: null },
    select: { id: true },
  })
  if (!found) return null

  await db.workflowDefinition.update({
    where: { id: input.workflowId },
    data: { deletedAt: new Date() },
    select: { id: true },
  })
  return { id: input.workflowId }
}
