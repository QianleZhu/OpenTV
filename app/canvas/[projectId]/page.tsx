import { notFound } from "next/navigation"
import { prisma } from "@/lib/db"
import { requireSession } from "@/lib/require-session"
import { findAccessibleProject } from "@/lib/projects/access"
import { InfiniteCanvas, type CanvasGraph } from "@/components/canvas/infinite-canvas"

/// 画布形态的全屏工作区:独立于 (app) / projects/[id] 布局——没有侧边栏、没有子页面,
/// 就是一张无限画布。见 docs/specs/2026-07-24-canvas-dual-form-architecture.md。
export default async function CanvasPage({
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
    select: { id: true, name: true, canvas: { select: { graph: true, updatedAt: true, lastBatchId: true } } },
  })
  if (!project) notFound()

  // 画布形态项目应带 canvas;历史/异常缺失时给空图兜底
  const graph =
    (project.canvas?.graph as CanvasGraph | null) ?? {
      nodes: [],
      edges: [],
      viewport: { x: 0, y: 0, zoom: 1 },
    }

  return (
    <InfiniteCanvas
      userId={session.user.id}
      lastBatchId={project.canvas?.lastBatchId ?? null}
      projectId={project.id}
      projectName={project.name}
      initialGraph={graph}
      graphVersion={project.canvas?.updatedAt.toISOString() ?? null}
    />
  )
}
