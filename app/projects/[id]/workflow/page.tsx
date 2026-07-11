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

  return (
    <div className="relative min-h-0 flex-1">
      <WorkflowEditor projectId={id} initialGraph={graph} />
    </div>
  )
}
