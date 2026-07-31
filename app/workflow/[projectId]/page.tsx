import { notFound } from "next/navigation"
import { prisma } from "@/lib/db"
import { requireSession } from "@/lib/require-session"
import { findAccessibleProject } from "@/lib/projects/access"
import { WorkflowWorkspace } from "@/components/workflow/workflow-workspace"
import { defaultVideoDoc, parseVideoDoc } from "@/lib/video-dsl/schema"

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

  // parseVideoDoc 顺带做版本迁移(v1 老文档升到 v2);彻底认不出才回落默认样例。
  // 别让一份坏 JSON 把整个页面打成 500 —— 用户至少要能进来看看、重新生成。
  const doc = parseVideoDoc(project.workflow?.doc) ?? defaultVideoDoc()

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
