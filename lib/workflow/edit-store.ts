// 剪辑稿有独立的原子版本锁，生成管线无需持有它。
import "server-only"
import { prisma } from "@/lib/db"
import { editDocSchema, type EditDoc } from "./edit-schema"
import { initializeEdit } from "./initialize-edit"
import { getEpisode, getOrCreateShow } from "./store"

export type SavedEdit = { doc: EditDoc; revision: number }

// 通过集与节目的关联读取，避免项目成员访问到其他节目的集。
export async function readEdit(projectId: string, episodeId: string): Promise<SavedEdit | null> {
  const row = await prisma.episodeEdit.findFirst({
    where: { episodeId, episode: { projectId } },
    select: { doc: true, revision: true },
  })
  return row ? { revision: row.revision, doc: editDocSchema.parse(row.doc) } : null
}

// 多处首次打开时只有一次插入成功，所有请求再读同一份已保存的稿件。
export async function openEdit(projectId: string, episodeId: string) {
  const existing = await readEdit(projectId, episodeId)
  if (existing) return existing
  const episode = await getEpisode(projectId, episodeId)
  if (!episode?.doc.scenes.length) return null
  const { aspect, style } = await getOrCreateShow(projectId)
  const doc = initializeEdit(episode.doc, { aspect, style })
  await prisma.episodeEdit.createMany({ data: [{ episodeId, doc }], skipDuplicates: true })
  return readEdit(projectId, episodeId)
}

// 版本比较与递增放在同一次写入，另一标签页的同版请求只能收到冲突。
export async function saveEdit(projectId: string, episodeId: string, revision: number, doc: EditDoc) {
  return prisma.episodeEdit.updateMany({
    where: { episodeId, revision, episode: { projectId } },
    data: { doc, revision: { increment: 1 } },
  })
}
