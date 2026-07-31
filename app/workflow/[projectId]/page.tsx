import { notFound } from "next/navigation"
import { prisma } from "@/lib/db"
import { requireSession } from "@/lib/require-session"
import { findAccessibleProject } from "@/lib/projects/access"
import { WorkflowWorkspace } from "@/components/workflow/workflow-workspace"
import { defaultVideoDoc, videoDocSchema } from "@/lib/video-dsl/schema"

/// 工作流形态的全屏工作区 —— 与 app/canvas/[projectId] 平行,同样刻意放在 (app) 之外
/// (没有侧边栏,整屏都是工作区)。左 Agent 对话 / 右视频预览 + 段落编辑。
/// 见 docs/specs/2026-07-29-production-pipeline-design.md。
export default async function WorkflowPage({
  params,
}: {
  params: Promise<{ projectId: string }>
}) {
  const session = await requireSession()
  const { projectId } = await params

  // 归属校验(用户属项目所在组织)
  const accessible = await findAccessibleProject(projectId, session.user.id)
  if (!accessible) notFound()

  const project = await prisma.project.findUnique({
    where: { id: projectId },
    select: { id: true, name: true, workflow: { select: { doc: true, updatedAt: true } } },
  })
  if (!project) notFound()

  // 库里的文档过一遍 schema:历史文档可能缺字段(schema 演进),解析失败就回落到默认样例,
  // 别让一份坏 JSON 把整个页面打成 500。
  const parsed = videoDocSchema.safeParse(project.workflow?.doc)
  const doc = parsed.success ? parsed.data : defaultVideoDoc()

  return (
    <WorkflowWorkspace
      projectId={project.id}
      projectName={project.name}
      initialDoc={doc}
      // 文档还没存过时为 null —— 首次保存不做乐观锁校验
      initialVersion={project.workflow?.updatedAt.toISOString() ?? null}
    />
  )
}
