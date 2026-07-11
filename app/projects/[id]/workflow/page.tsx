import { prisma } from "@/lib/db"
import { requireSession } from "@/lib/require-session"
import { getOrCreateDefaultWorkflow } from "@/lib/workflow/default-workflow"
import { workflowGraphSchema, type WorkflowGraph } from "@/lib/workflow/graph"
import { buildDefaultGraph } from "@/lib/workflow/default-workflow"
import { WorkflowEditor } from "@/components/project/workflow-editor"

export default async function WorkflowPage({
  params,
}: {
  params: Promise<{ id: string }>
}) {
  // 访问权已由项目 layout 校验;这里取(或创建)默认工作流
  const session = await requireSession()
  const { id } = await params

  const workflow = await getOrCreateDefaultWorkflow(
    { projectId: id, createdById: session.user.id },
    prisma,
  )

  // 库里的 graph 是 Json 字段,解析兜底:结构不合法时回退种子图
  const parsed = workflowGraphSchema.safeParse(workflow.graph)
  const graph: WorkflowGraph = parsed.success ? parsed.data : buildDefaultGraph()

  // 最新一次运行(含逐节点状态),刷新后恢复观测/着色
  const latestRun = await prisma.workflowRun.findFirst({
    where: { workflowDefinitionId: workflow.id },
    orderBy: { createdAt: "desc" },
    select: {
      id: true,
      status: true,
      progress: true,
      error: true,
      steps: {
        select: { nodeId: true, status: true, output: true, error: true },
      },
    },
  })

  return (
    <div className="relative min-h-0 flex-1">
      <WorkflowEditor projectId={id} initialGraph={graph} initialRun={latestRun} />
    </div>
  )
}
