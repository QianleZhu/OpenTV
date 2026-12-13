// 导出任务固定已保存的剪辑版本，查阅与重试都按节目和集授权。
import "server-only"
import { prisma } from "@/lib/db"
import { readEdit } from "./edit-store"

const summary = {
  id: true, revision: true, status: true, progress: true, storageKey: true, error: true, createdAt: true,
} as const

// 当前已保存版本对得上才排队，把快照和版本一起持久化。
export async function queueExport(projectId: string, episodeId: string, revision: number) {
  const edit = await readEdit(projectId, episodeId)
  if (!edit || edit.revision !== revision) return null
  return prisma.episodeExportJob.create({
    data: { episodeId, revision, snapshot: edit.doc },
    select: summary,
  })
}

// 重新打开剪辑工作区时读取近期的任务。
export async function listExports(projectId: string, episodeId: string) {
  return prisma.episodeExportJob.findMany({
    where: { episodeId, episode: { projectId } }, select: summary, orderBy: { createdAt: "desc" }, take: 20,
  })
}

// 指定 ID 的轮询和下载必须同时匹配节目与集。
export async function readExport(projectId: string, episodeId: string, jobId: string) {
  return prisma.episodeExportJob.findFirst({
    where: { id: jobId, episodeId, episode: { projectId } }, select: summary,
  })
}

// 重试复用原任务的快照，边编辑边重试也不会重新取稿。
export async function retryExport(projectId: string, episodeId: string, jobId: string) {
  return prisma.episodeExportJob.updateMany({
    where: { id: jobId, episodeId, episode: { projectId }, status: "failed" },
    data: { status: "queued", progress: 0, error: null, startedAt: null },
  })
}

// 前端只收到结果状态，私有对象地址经单独的下载鉴权签发。
export function exportStatus({ storageKey, ...job }: NonNullable<Awaited<ReturnType<typeof readExport>>>) {
  return { ...job, downloadable: !!storageKey }
}
