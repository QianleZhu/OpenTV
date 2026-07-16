// 项目状态摘要:每轮对话注入 system,让 Agent 知道项目里已有什么(不猜、不重复创建)。
// 一次并行查询,紧凑文本输出。

export type ProjectSummaryDatabase = {
  contentObject: {
    findMany(args: unknown): Promise<{ id: string; name: string; kind: string | null }[]>
  }
  workflowDefinition: {
    findMany(args: unknown): Promise<{ id: string; name: string }[]>
  }
  asset: {
    count(args: unknown): Promise<number>
  }
}

export async function buildProjectSummary(
  projectId: string,
  db: ProjectSummaryDatabase,
): Promise<string> {
  const [contents, workflows, assetCount] = await Promise.all([
    db.contentObject.findMany({
      where: { projectId, deletedAt: null },
      orderBy: { updatedAt: "desc" },
      take: 20,
      select: { id: true, name: true, kind: true },
    }),
    db.workflowDefinition.findMany({
      where: { projectId, deletedAt: null },
      orderBy: { updatedAt: "desc" },
      take: 20,
      select: { id: true, name: true },
    }),
    db.asset.count({ where: { projectId, deletedAt: null } }),
  ])

  const contentLines =
    contents.length > 0
      ? contents.map((c) => `- ${c.name}(id=${c.id}${c.kind ? `,模板=${c.kind}` : ""})`).join("\n")
      : "(空)"
  const workflowLines =
    workflows.length > 0 ? workflows.map((w) => `- ${w.name}(id=${w.id})`).join("\n") : "(空)"

  return `内容库:\n${contentLines}\n工作流:\n${workflowLines}\n素材库:${assetCount} 件`
}
