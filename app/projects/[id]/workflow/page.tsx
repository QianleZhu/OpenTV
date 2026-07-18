import { prisma } from "@/lib/db"
import { requireSession } from "@/lib/require-session"
import { resolveWorkflowSelection } from "@/lib/workflow/project-workflows"
import { workflowGraphSchema, type WorkflowGraph } from "@/lib/workflow/graph"
import { buildDefaultGraph } from "@/lib/workflow/default-workflow"
import { WorkflowEditor } from "@/components/project/workflow-editor"
import { WorkflowSwitcher } from "@/components/project/workflow-switcher"

export default async function WorkflowPage({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>
  searchParams: Promise<{ w?: string }>
}) {
  // 访问权已由项目 layout 校验;这里按 ?w 选中工作流(缺省选第一个)
  await requireSession()
  const { id } = await params
  const { w } = await searchParams

  const { workflows, selected } = await resolveWorkflowSelection(
    { projectId: id, requestedId: w },
    prisma,
  )

  // 没有工作流:显示空状态 + 新建入口,不再自动补种「默认工作流」
  if (!selected) {
    return (
      <div className="relative flex min-h-0 flex-1 flex-col items-center justify-center gap-4 px-6 text-center">
        <div>
          <p className="text-sm font-medium text-ink">这个项目还没有工作流</p>
          <p className="mt-1 text-xs text-muted-foreground">
            从蓝图新建一张,或建个空白工作流开始。
          </p>
        </div>
        <WorkflowSwitcher projectId={id} workflowId="" workflows={workflows} disabled={false} />
      </div>
    )
  }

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
