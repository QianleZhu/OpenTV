import { prisma } from "@/lib/db"
import { requireSession } from "@/lib/require-session"
import { resolveWorkflowSelection } from "@/lib/workflow/project-workflows"
import { workflowGraphSchema, type WorkflowGraph } from "@/lib/workflow/graph"
import { buildDefaultGraph } from "@/lib/workflow/default-workflow"
import { WorkflowEditor } from "@/components/project/workflow-editor"

export default async function WorkflowPage({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>
  searchParams: Promise<{ w?: string }>
}) {
  // 访问权已由项目 layout 校验;这里按 ?w 选中工作流(缺省选第一个,无则播种默认)
  const session = await requireSession()
  const { id } = await params
  const { w } = await searchParams

  const { workflows, selected } = await resolveWorkflowSelection(
    { projectId: id, createdById: session.user.id, requestedId: w },
    prisma,
  )

  // 库里的 graph 是 Json 字段,解析兜底:结构不合法时回退种子图
  const parsed = workflowGraphSchema.safeParse(selected.graph)
  const graph: WorkflowGraph = parsed.success ? parsed.data : buildDefaultGraph()

  // 选中工作流最新一次运行(含逐节点状态),刷新后恢复观测/着色
  const latestRun = await prisma.workflowRun.findFirst({
    where: { workflowDefinitionId: selected.id },
    orderBy: { createdAt: "desc" },
    select: {
      id: true,
      status: true,
      progress: true,
      error: true,
      steps: {
        select: { nodeId: true, status: true, input: true, output: true, error: true },
      },
    },
  })

  return (
    <div className="relative min-h-0 flex-1">
      {/* key=工作流 id:切换时整体重挂,画布状态从新图重新初始化 */}
      <WorkflowEditor
        key={selected.id}
        projectId={id}
        workflowId={selected.id}
        workflows={workflows}
        initialGraph={graph}
        initialRun={latestRun}
      />
    </div>
  )
}
