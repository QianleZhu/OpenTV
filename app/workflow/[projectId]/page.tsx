import { notFound } from "next/navigation"
import { prisma } from "@/lib/db"
import { requireSession } from "@/lib/require-session"
import { findAccessibleProject } from "@/lib/projects/access"
import { WorkflowWorkspace } from "@/components/workflow/workflow-workspace"
import { createEpisode, getOrCreateShow, listEpisodes, getEpisode } from "@/lib/workflow/store"
import { listEpisodeMessages } from "@/lib/workflow/messages"

/// 工作流形态的全屏工作区 —— 与 app/canvas/[projectId] 平行,同样刻意放在 (app) 之外
/// (没有侧边栏,整屏都是工作区)。
///
/// 一个工作流项目 = **一档节目**,里面有多集。左侧集列表 =「会话列表」——
/// 切换会话就是切换集数,不另做一层 session 概念。
/// 见 docs/specs/2026-07-29-production-pipeline-design.md。
export default async function WorkflowPage({
  params,
  searchParams,
}: {
  params: Promise<{ projectId: string }>
  searchParams: Promise<{ ep?: string }>
}) {
  const session = await requireSession()
  const { projectId } = await params
  const { ep } = await searchParams

  // 归属校验(用户属项目所在组织)
  const accessible = await findAccessibleProject(projectId, session.user.id)
  if (!accessible) notFound()

  const project = await prisma.project.findUnique({
    where: { id: projectId },
    select: { id: true, name: true },
  })
  if (!project) notFound()

  const show = await getOrCreateShow(projectId)
  let episodes = await listEpisodes(projectId)

  // 新建的节目还没有集 —— 直接建第 1 集,别让人对着空页面发愣
  if (episodes.length === 0) {
    await createEpisode(projectId)
    episodes = await listEpisodes(projectId)
  }

  // ?ep= 指定哪一集;缺省/无效回落到第一集
  const currentId = episodes.some((e) => e.id === ep) ? ep! : episodes[0].id
  const episode = await getEpisode(projectId, currentId)
  if (!episode) notFound()

  const [messages, existingEdit] = await Promise.all([
    listEpisodeMessages(currentId),
    prisma.episodeEdit.findUnique({ where: { episodeId: currentId }, select: { episodeId: true } }),
  ])

  return (
    <WorkflowWorkspace
      key={currentId}
      projectId={project.id}
      projectName={project.name}
      show={show}
      episodes={episodes}
      episode={episode}
      initialMessages={messages}
      hasEdit={!!existingEdit}
    />
  )
}
